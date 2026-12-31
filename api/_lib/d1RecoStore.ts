// api/_lib/d1RecoStore.ts
// Cloudflare D1 + L1 LRU snapshot store for precomputed recommendation responses.
// Keeps recommendation lookups <100ms while preserving distinct caches for Home, Track Radio, and Strict Artist.

import { serverLruCache } from '../../lib/cache.js';
import { logEdgeError } from '../../lib/validation.js';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch?<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]>;
}

export function isValidD1Binding(db: unknown): db is D1DatabaseLike {
  return Boolean(db && typeof (db as D1DatabaseLike).prepare === 'function');
}

export const RECO_SNAPSHOT_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const RECO_SWR_RATIO = 0.8; // Trigger background refresh at 80% of TTL (~9.6h)
export const RECO_CLEANUP_PROBABILITY = 0.05; // 5% opportunistic expired-row purge per write

export async function pruneExpiredRecoSnapshots(
  db: D1DatabaseLike | undefined,
  now = Date.now(),
  limit = 250
): Promise<number> {
  if (!isValidD1Binding(db)) return 0;
  try {
    const schemaErr = await ensureD1Schema(db);
    if (schemaErr) return 0;
    const boundedLimit = Math.max(10, Math.min(500, Math.floor(limit)));
    const res = await db
      .prepare(
        'DELETE FROM user_recommendation_snapshots WHERE cache_key IN (SELECT cache_key FROM user_recommendation_snapshots WHERE expires_at < ? LIMIT ?)'
      )
      .bind(now, boundedLimit)
      .run();
    const changes = Number((res?.meta as Record<string, unknown> | undefined)?.changes || 0);
    return Number.isFinite(changes) ? changes : 0;
  } catch (err) {
    logEdgeError('d1RecoStore', 'pruneExpiredRecoSnapshots', err);
    return 0;
  }
}

export type RecoMode = 'home' | 'track' | 'artist';

export interface RecoSnapshotTrack {
  id: string;
  track_id?: string;
  title: string;
  artist?: string;
  [key: string]: unknown;
}

export interface RecoSnapshotPayload {
  tracks: RecoSnapshotTrack[];
  meta: Record<string, unknown> | null;
}

interface D1SnapshotRow {
  cache_key: string;
  user_id: string;
  mode: string;
  snapshot_json: string;
  generated_at: number;
  expires_at: number;
  taste_signature: string;
}

export interface RecoSnapshotLookupResult {
  payload: RecoSnapshotPayload;
  generatedAt: number;
  expiresAt: number;
  tasteSignature: string;
  shouldBackgroundRefresh: boolean;
  source: 'd1-snapshot' | 'l1-snapshot';
  matchedKey: string;
}

let schemaReadyPromise: Promise<string | null> | null = null;
let schemaInitialized = false;

async function ensureD1Schema(db: D1DatabaseLike): Promise<string | null> {
  if (schemaInitialized) return null;
  if (schemaReadyPromise) return schemaReadyPromise;

  const createTableSql = `CREATE TABLE IF NOT EXISTS user_recommendation_snapshots (
    cache_key TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'home',
    snapshot_json TEXT NOT NULL,
    generated_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    taste_signature TEXT NOT NULL DEFAULT ''
  )`;

  schemaReadyPromise = (async (): Promise<string | null> => {
    try {
      await db.prepare(createTableSql).run();

      // Verify all required columns exist; avoid PRAGMA/sqlite_master restrictions in D1
      try {
        await db
          .prepare(
            'SELECT cache_key, user_id, mode, snapshot_json, generated_at, expires_at, taste_signature FROM user_recommendation_snapshots LIMIT 1'
          )
          .first();
      } catch {
        // Legacy incompatible table exists under `user_recommendation_snapshots`; archive & recreate
        await db.prepare('DROP TABLE IF EXISTS user_recommendation_snapshots_legacy').run().catch(() => undefined);
        await db
          .prepare('ALTER TABLE user_recommendation_snapshots RENAME TO user_recommendation_snapshots_legacy')
          .run();
        await db.prepare(createTableSql).run();
      }

      const indexSqls = [
        'CREATE INDEX IF NOT EXISTS idx_reco_expires ON user_recommendation_snapshots(expires_at)',
        'CREATE INDEX IF NOT EXISTS idx_reco_user ON user_recommendation_snapshots(user_id)',
        'CREATE INDEX IF NOT EXISTS idx_reco_sig ON user_recommendation_snapshots(taste_signature)',
      ];
      for (const sql of indexSqls) {
        await db.prepare(sql).run();
      }
      schemaInitialized = true;
      return null;
    } catch (err: any) {
      schemaReadyPromise = null;
      return String(err?.message || 'schema-err').slice(0, 120);
    }
  })();

  return schemaReadyPromise;
}

function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normalizeTokenList(list: unknown, limit = 15): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean)
    )
  )
    .sort()
    .slice(0, limit);
}

export function computeTasteSignature(input: {
  preferredLanguages?: string[];
  preferredMoods?: string[];
  followedArtists?: string[];
  likedArtists?: string[];
  likedGenres?: string[];
  likeCountsByArtist?: Record<string, number>;
  skipCountsByArtist?: Record<string, number>;
  moodAffinityByName?: Record<string, number>;
  channelBandit?: Partial<Record<string, { alpha?: number; beta?: number } | undefined>>;
  language?: string;
  mood?: string;
}): string {
  const langs = normalizeTokenList(
    input.preferredLanguages?.length
      ? input.preferredLanguages
      : input.language
      ? [input.language]
      : ['hindi', 'english'],
    8
  );
  const moods = normalizeTokenList(
    input.preferredMoods?.length ? input.preferredMoods : input.mood ? [input.mood] : [],
    8
  );
  const artists = normalizeTokenList(
    [...(input.followedArtists || []), ...(input.likedArtists || [])],
    16
  );
  const genres = normalizeTokenList(input.likedGenres, 6);

  const likeTop = Object.entries(input.likeCountsByArtist || {})
    .filter(([, v]) => Number(v) > 0.2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k]) => k.trim().toLowerCase())
    .filter(Boolean)
    .sort();

  const skipTop = Object.entries(input.skipCountsByArtist || {})
    .filter(([, v]) => Number(v) > 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k]) => k.trim().toLowerCase())
    .filter(Boolean)
    .sort();

  const moodTop = Object.entries(input.moodAffinityByName || {})
    .filter(([, v]) => Math.abs(Number(v) || 0) >= 0.8)
    .sort((a, b) => Math.abs(Number(b[1]) || 0) - Math.abs(Number(a[1]) || 0))
    .slice(0, 4)
    .map(([k, v]) => `${k.trim().toLowerCase()}:${Number(v) > 0 ? '+' : '-'}`)
    .sort();

  let dominantBandit = '';
  let bestMean = 0;
  for (const [ch, arm] of Object.entries(input.channelBandit || {})) {
    const a = Number(arm?.alpha || 0);
    const b = Number(arm?.beta || 0);
    if (a + b <= 0) continue;
    const mean = a / (a + b);
    if (mean > bestMean) {
      bestMean = mean;
      dominantBandit = ch;
    }
  }

  const canonical = JSON.stringify({
    v: 'v2',
    langs,
    moods,
    artists,
    genres,
    likeTop,
    skipTop,
    moodTop,
    dominantBandit,
  });
  return fnv1aHex(canonical);
}

export function buildRecoSnapshotTarget(input: {
  userId?: string;
  trackId?: string;
  strictArtist?: string;
  language?: string;
  preferredLanguages?: string[];
  tasteSignature: string;
}): { cacheKey: string; sharedSigKey?: string; mode: RecoMode; userId: string } {
  const userId = String(input.userId || '').trim();
  const trackId = String(input.trackId || '').trim();
  const strictArtist = String(input.strictArtist || '').trim().toLowerCase();
  const primaryLang = String(
    input.preferredLanguages?.[0] || input.language || 'hindi'
  )
    .trim()
    .toLowerCase();

  if (strictArtist) {
    return {
      mode: 'artist',
      userId,
      cacheKey: `artist:${strictArtist}:${primaryLang}`,
    };
  }

  if (trackId) {
    return {
      mode: 'track',
      userId,
      cacheKey: `track:${trackId}:${primaryLang}`,
    };
  }

  const sharedSigKey = `home:sig:${input.tasteSignature}`;
  return {
    mode: 'home',
    userId,
    cacheKey: userId ? `home:u:${userId}` : sharedSigKey,
    sharedSigKey,
  };
}

function normalizeTrackBaseTitle(title: string): string {
  return (title || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterSnapshotTracks<T extends RecoSnapshotTrack>(
  tracks: T[],
  recentIds: string[] = [],
  recentTitles: string[] = [],
  limit = 12
): T[] {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const recIdSet = new Set(recentIds.map((x) => String(x || '').trim()).filter(Boolean));
  const recTitleSet = new Set(
    recentTitles.map((t) => normalizeTrackBaseTitle(t)).filter(Boolean)
  );

  const filtered = tracks.filter((t) => {
    const id = String(t?.track_id || t?.id || '').trim();
    const titleKey = normalizeTrackBaseTitle(String(t?.title || ''));
    if (id && recIdSet.has(id)) return false;
    if (titleKey && recTitleSet.has(titleKey)) return false;
    return true;
  });

  // Preserve requested count cleanly; backfill from tail only if aggressive recent history left <4 songs
  if (filtered.length >= Math.min(limit, 4)) {
    return filtered.slice(0, limit);
  }
  const seen = new Set(filtered.map((t) => String(t?.track_id || t?.id || t?.title)));
  const combined = [...filtered];
  for (const t of tracks) {
    if (combined.length >= limit) break;
    const key = String(t?.track_id || t?.id || t?.title);
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(t);
    }
  }
  return combined.slice(0, limit);
}

function l1SnapshotKey(cacheKey: string): string {
  return `tm:v1:reco-snap:${cacheKey}`;
}

export async function lookupRecoSnapshot(
  db: D1DatabaseLike | undefined,
  params: {
    cacheKey: string;
    sharedSigKey?: string;
    mode: RecoMode;
    tasteSignature: string;
  },
  now = Date.now()
): Promise<RecoSnapshotLookupResult | null> {
  const candidates =
    params.sharedSigKey && params.sharedSigKey !== params.cacheKey
      ? [params.cacheKey, params.sharedSigKey]
      : [params.cacheKey];

  // 1. Check fast per-isolate L1 LRU cache first (0ms)
  for (const key of candidates) {
    const l1 = serverLruCache.getEntry(l1SnapshotKey(key), now);
    if (!l1) continue;
    const val = l1.entry.value as {
      payload: RecoSnapshotPayload;
      generatedAt: number;
      expiresAt: number;
      tasteSignature: string;
    };
    if (!val?.payload?.tracks?.length) continue;
    if (params.mode === 'home' && val.tasteSignature !== params.tasteSignature) continue;
    if (val.expiresAt <= now) continue;

    const swrAt = val.generatedAt + Math.floor(RECO_SNAPSHOT_TTL_MS * RECO_SWR_RATIO);
    return {
      payload: val.payload,
      generatedAt: val.generatedAt,
      expiresAt: val.expiresAt,
      tasteSignature: val.tasteSignature,
      shouldBackgroundRefresh: now >= swrAt,
      source: 'l1-snapshot',
      matchedKey: key,
    };
  }

  // 2. Check Cloudflare D1 binding
  if (!isValidD1Binding(db)) return null;
  try {
    const schemaErr = await ensureD1Schema(db);
    if (schemaErr) return null;
    for (const key of candidates) {
      const row = await db
        .prepare(
          'SELECT cache_key, user_id, mode, snapshot_json, generated_at, expires_at, taste_signature FROM user_recommendation_snapshots WHERE cache_key = ? LIMIT 1'
        )
        .bind(key)
        .first<D1SnapshotRow>();

      if (!row || !row.snapshot_json) continue;
      if (Number(row.expires_at) <= now) continue;
      if (params.mode === 'home' && row.taste_signature !== params.tasteSignature) continue;

      const parsed = JSON.parse(row.snapshot_json) as RecoSnapshotPayload;
      if (!parsed || !Array.isArray(parsed.tracks) || parsed.tracks.length === 0) continue;

      const generatedAt = Number(row.generated_at) || now;
      const expiresAt = Number(row.expires_at) || generatedAt + RECO_SNAPSHOT_TTL_MS;
      const swrAt = generatedAt + Math.floor((expiresAt - generatedAt) * RECO_SWR_RATIO);

      // Warm L1 LRU with D1 hit so subsequent hits in this isolate cost 0 D1 reads
      serverLruCache.set(
        l1SnapshotKey(key),
        {
          payload: parsed,
          generatedAt,
          expiresAt,
          tasteSignature: row.taste_signature || params.tasteSignature,
        },
        {
          ttlMs: Math.max(1000, expiresAt - now),
          staleTtlMs: Math.max(1000, expiresAt - now),
          endpoint: 'recommendations',
          tags: ['recommendations', `reco:${params.mode}`],
          now,
        }
      );

      return {
        payload: parsed,
        generatedAt,
        expiresAt,
        tasteSignature: row.taste_signature || params.tasteSignature,
        shouldBackgroundRefresh: now >= swrAt,
        source: 'd1-snapshot',
        matchedKey: key,
      };
    }
  } catch (err) {
    logEdgeError('d1RecoStore', 'lookupRecoSnapshot', err, { cacheKey: params.cacheKey });
  }
  return null;
}

export async function upsertRecoSnapshot(
  db: D1DatabaseLike | undefined,
  params: {
    cacheKey: string;
    sharedSigKey?: string;
    userId: string;
    mode: RecoMode;
    tasteSignature: string;
    payload: RecoSnapshotPayload;
  },
  now = Date.now(),
  scheduleBackgroundTask?: (task: Promise<unknown>) => void
): Promise<{ d1State: string }> {
  if (!params.payload?.tracks?.length) return { d1State: 'empty-payload' };
  const generatedAt = now;
  const expiresAt = now + RECO_SNAPSHOT_TTL_MS;
  const trimmedPayload: RecoSnapshotPayload = {
    tracks: params.payload.tracks.slice(0, 18),
    meta: params.payload.meta || null,
  };

  const l1Value = {
    payload: trimmedPayload,
    generatedAt,
    expiresAt,
    tasteSignature: params.tasteSignature,
  };

  serverLruCache.set(l1SnapshotKey(params.cacheKey), l1Value, {
    ttlMs: RECO_SNAPSHOT_TTL_MS,
    staleTtlMs: RECO_SNAPSHOT_TTL_MS,
    endpoint: 'recommendations',
    tags: ['recommendations', `reco:${params.mode}`],
    now,
  });

  if (params.sharedSigKey && params.sharedSigKey !== params.cacheKey) {
    serverLruCache.set(l1SnapshotKey(params.sharedSigKey), l1Value, {
      ttlMs: RECO_SNAPSHOT_TTL_MS,
      staleTtlMs: RECO_SNAPSHOT_TTL_MS,
      endpoint: 'recommendations',
      tags: ['recommendations', `reco:${params.mode}`],
      now,
    });
  }

  if (!db) return { d1State: 'no-binding' };
  if (!isValidD1Binding(db)) return { d1State: 'invalid-binding' };
  try {
    const schemaErr = await ensureD1Schema(db);
    if (schemaErr) return { d1State: `schema-err:${schemaErr}` };
    const jsonText = JSON.stringify(trimmedPayload);
    const upsertSql = `
      INSERT INTO user_recommendation_snapshots (
        cache_key, user_id, mode, snapshot_json, generated_at, expires_at, taste_signature
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET
        user_id = excluded.user_id,
        mode = excluded.mode,
        snapshot_json = excluded.snapshot_json,
        generated_at = excluded.generated_at,
        expires_at = excluded.expires_at,
        taste_signature = excluded.taste_signature
    `;

    const writes = [
      db
        .prepare(upsertSql)
        .bind(
          params.cacheKey,
          params.userId,
          params.mode,
          jsonText,
          generatedAt,
          expiresAt,
          params.tasteSignature
        ),
    ];

    if (params.sharedSigKey && params.sharedSigKey !== params.cacheKey) {
      writes.push(
        db
          .prepare(upsertSql)
          .bind(
            params.sharedSigKey,
            '',
            params.mode,
            jsonText,
            generatedAt,
            expiresAt,
            params.tasteSignature
          )
      );
    }

    if (typeof db.batch === 'function') {
      await db.batch(writes);
    } else {
      for (const w of writes) await w.run();
    }

    if (Math.random() < RECO_CLEANUP_PROBABILITY) {
      const cleanupTask = pruneExpiredRecoSnapshots(db, now).catch(() => 0);
      if (typeof scheduleBackgroundTask === 'function') {
        scheduleBackgroundTask(cleanupTask);
      }
    }

    return { d1State: 'written' };
  } catch (err: any) {
    logEdgeError('d1RecoStore', 'upsertRecoSnapshot', err, { cacheKey: params.cacheKey });
    return { d1State: `write-err:${String(err?.message || 'unknown').slice(0, 100)}` };
  }
}
