// lib/cache.ts
// Multi-layer Edge + In-Memory LRU cache with SWR (L4), Expiry Guard (L6),
// Tag-Based Invalidation (L8), Adaptive TTL (L9), and Monitoring (L10/L11).

export type CacheStatusLabel =
  | 'L1-HIT'
  | 'L2-HIT'
  | 'HIT-EXPIRY-GUARD'
  | 'STALE'
  | 'REVALIDATING'
  | 'MISS'
  | 'BYPASS';

export interface LRUEntry<T> {
  key: string;
  value: T;
  createdAt: number;
  expiresAt: number;
  staleUntil: number;
  ttlMs: number;
  hits: number;
  tags: string[];
  endpoint: string;
  audioExpiresAt?: number;
}

export interface CacheStatsSnapshot {
  size: number;
  maxEntries: number;
  hits: number;
  staleHits: number;
  misses: number;
  evictions: number;
  expirations: number;
  invalidations: number;
  l2Hits: number;
  expiryGuardMisses: number;
  expiryGuardHits: number;
  hitRate: number;
  topKeys: Array<{ key: string; hits: number; endpoint: string; ttlSec: number }>;
}

export interface CacheConfig {
  enabled: boolean;
  ttlSearchSec: number;
  ttlResolveSec: number;
  ttlCatalogSec: number;
  ttlTracksSec: number;
  ttlLyricsSec: number;
  ttlCanvasSec: number;
  adminToken: string;
}

const CASE_SENSITIVE_PARAMS = new Set(['id', 'trackid', 'albumid', 'playlistid', 'artistid']);
const EXPIRY_GUARD_MARGIN_MS = 60_000;
const CLEANUP_INTERVAL_MS = 60_000;

const POPULAR_QUERY_HINTS = [
  'trending',
  'hindi',
  'english',
  'arijit',
  'shreya',
  'pritam',
  'rahman',
  'diljit',
  'atif',
  'jubin',
  'vishal',
  'romantic',
  'romance',
  'party',
  'lofi',
  'lo-fi',
  'sad',
  'workout',
  'sufi',
  'retro',
  'bollywood',
  'punjabi',
  'top',
  'hits',
  'latest',
];

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function getCacheConfig(env: Record<string, string | undefined> = {}): CacheConfig {
  const read = (k: string): string | undefined => {
    const val = env?.[k] ?? (typeof process !== 'undefined' ? process.env?.[k] : undefined);
    return typeof val === 'string' && val.trim() ? val.trim() : undefined;
  };
  const enabledRaw = (read('CACHE_ENABLED') || 'true').toLowerCase();
  const enabled = enabledRaw !== 'false' && enabledRaw !== '0' && enabledRaw !== 'off';
  return {
    enabled,
    ttlSearchSec: parsePositiveInt(read('CACHE_TTL_SEARCH'), 600),
    ttlResolveSec: parsePositiveInt(read('CACHE_TTL_RESOLVE'), 300),
    ttlCatalogSec: parsePositiveInt(read('CACHE_TTL_CATALOG'), 900),
    ttlTracksSec: parsePositiveInt(read('CACHE_TTL_TRACKS'), 900),
    ttlLyricsSec: parsePositiveInt(read('CACHE_TTL_LYRICS'), 21600),
    ttlCanvasSec: parsePositiveInt(read('CACHE_TTL_CANVAS'), 86400),
    adminToken: read('CACHE_ADMIN_TOKEN') || '',
  };
}

/**
 * Produces canonical key segments while preserving case-sensitive media IDs
 * (JioSaavn song/album/artist IDs like `EbFWakDs` are case-sensitive).
 */
export function normalizeParamsString(
  params: Record<string, string | number | boolean | undefined | null>
): string {
  const entries: Array<[string, string]> = [];
  for (const [rawKey, rawVal] of Object.entries(params)) {
    if (rawVal === undefined || rawVal === null) continue;
    const key = rawKey.trim().toLowerCase();
    if (!key) continue;
    const strVal = String(rawVal).trim();
    if (!strVal) continue;
    const normalizedVal = CASE_SENSITIVE_PARAMS.has(key) ? strVal : strVal.toLowerCase();
    entries.push([key, normalizedVal]);
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  return new URLSearchParams(entries).toString();
}

export function buildServerCacheKey(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined | null>
): string {
  const norm = normalizeParamsString(params);
  return `tm:v1:${endpoint.toLowerCase().trim()}:${norm || 'default'}`;
}

/** Parses `Expires` / `exp` / `expires` query timestamps (Unix s or ms) from a CDN URL if present. */
export function parseAudioUrlExpiryMs(rawUrl?: string | null): number | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  try {
    const parsed = new URL(rawUrl);
    for (const [k, v] of parsed.searchParams.entries()) {
      const low = k.toLowerCase();
      if (low === 'expires' || low === 'exp' || low === 'x-expires' || low === 'expire') {
        const num = Number(v);
        if (Number.isFinite(num) && num > 1_000_000_000) {
          return num < 10_000_000_000 ? num * 1000 : num;
        }
      }
    }
  } catch {
    // Ignore malformed URLs
  }
  return undefined;
}

export function isAudioExpiryValid(
  audioExpiresAt: number | undefined,
  now = Date.now(),
  marginMs = EXPIRY_GUARD_MARGIN_MS
): boolean {
  if (!audioExpiresAt) return true;
  return now < audioExpiresAt - marginMs;
}

export function matchesTagPattern(entryTags: string[], selector: string): boolean {
  const target = selector.trim().toLowerCase();
  if (!target) return false;
  if (target === '*' || target === 'all') return true;
  const isPrefix = target.endsWith(':*');
  const prefix = isPrefix ? target.slice(0, -1) : target;
  return entryTags.some((rawTag) => {
    const tag = rawTag.toLowerCase();
    return isPrefix ? tag.startsWith(prefix) || tag === prefix.slice(0, -1) : tag === target || tag.startsWith(`${target}:`);
  });
}

export class LRUCache<T = unknown> {
  private readonly store = new Map<string, LRUEntry<T>>();
  private readonly popularityHits = new Map<string, number>();
  private readonly maxEntries: number;
  private lastCleanupAt = 0;

  private hits = 0;
  private staleHits = 0;
  private misses = 0;
  private evictions = 0;
  private expirations = 0;
  private invalidations = 0;
  private l2Hits = 0;
  private expiryGuardHits = 0;
  private expiryGuardMisses = 0;

  constructor(maxEntries = 300) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  /**
   * Cloudflare-safe lazy cleanup (avoids global-scope setInterval).
   * Purges entries whose full SWR window (`staleUntil`) has elapsed every >= 60s.
   */
  pruneExpired(now = Date.now(), force = false): number {
    if (!force && now - this.lastCleanupAt < CLEANUP_INTERVAL_MS) return 0;
    this.lastCleanupAt = now;
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.staleUntil) {
        this.store.delete(key);
        this.expirations++;
        removed++;
      }
    }
    return removed;
  }

  getEntry(key: string, now = Date.now()): { entry: LRUEntry<T>; state: 'FRESH' | 'STALE' } | null {
    this.pruneExpired(now);
    const hit = this.store.get(key);
    if (!hit) {
      return null;
    }

    if (now > hit.staleUntil) {
      this.store.delete(key);
      this.expirations++;
      return null;
    }

    // Touch LRU position and increment hit counters
    this.store.delete(key);
    hit.hits += 1;
    this.store.set(key, hit);
    this.popularityHits.set(key, (this.popularityHits.get(key) || 0) + 1);
    while (this.popularityHits.size > 1000) {
      const oldest = this.popularityHits.keys().next().value;
      if (oldest === undefined) break;
      this.popularityHits.delete(oldest);
    }

    if (now <= hit.expiresAt) {
      this.hits++;
      return { entry: hit, state: 'FRESH' };
    }

    this.staleHits++;
    return { entry: hit, state: 'STALE' };
  }

  set(
    key: string,
    value: T,
    options: {
      ttlMs: number;
      staleTtlMs?: number;
      tags?: string[];
      endpoint?: string;
      audioExpiresAt?: number;
      now?: number;
    }
  ): LRUEntry<T> {
    const now = options.now ?? Date.now();
    this.pruneExpired(now);

    if (this.store.has(key)) {
      this.store.delete(key);
    }
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
      this.evictions++;
    }

    const existingPopularity = this.popularityHits.get(key) || 0;
    const ttlMs = Math.max(1000, options.ttlMs);
    const staleTtlMs = Math.max(ttlMs, options.staleTtlMs ?? ttlMs * 2);

    const entry: LRUEntry<T> = {
      key,
      value,
      createdAt: now,
      expiresAt: now + ttlMs,
      staleUntil: now + staleTtlMs,
      ttlMs,
      hits: existingPopularity,
      tags: Array.isArray(options.tags) ? Array.from(new Set(options.tags)) : [],
      endpoint: options.endpoint || 'generic',
      audioExpiresAt: options.audioExpiresAt,
    };

    this.store.set(key, entry);
    return entry;
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  recordMiss(): void {
    this.misses++;
  }

  recordL2Hit(): void {
    this.l2Hits++;
  }

  recordExpiryGuardResult(valid: boolean): void {
    if (valid) this.expiryGuardHits++;
    else this.expiryGuardMisses++;
  }

  getPopularityHits(key: string): number {
    return Math.max(this.store.get(key)?.hits || 0, this.popularityHits.get(key) || 0);
  }

  computeAdaptiveTtlSec(endpoint: string, baseTtlSec: number, cacheKey: string, queryHint = ''): number {
    const ep = endpoint.toLowerCase();
    // Apply popularity adaptive scaling on search, catalog, tracks; keep resolve/lyrics/canvas predictable unless very hot.
    const hits = this.getPopularityHits(cacheKey);
    const q = queryHint.trim().toLowerCase();
    const isCuratedPopular =
      Boolean(q) && POPULAR_QUERY_HINTS.some((hint) => q.includes(hint));

    if (hits > 5 || (isCuratedPopular && (ep === 'search' || ep === 'catalog' || ep === 'tracks'))) {
      return Math.round(baseTtlSec * 2);
    }
    if ((ep === 'search' || ep === 'catalog') && hits === 0 && !isCuratedPopular) {
      return Math.max(60, Math.round(baseTtlSec * 0.5));
    }
    return baseTtlSec;
  }

  invalidateByTags(tags: string[]): { removedKeys: string[] } {
    const cleanSelectors = tags.map((t) => t.trim()).filter(Boolean);
    if (cleanSelectors.length === 0) return { removedKeys: [] };
    const removedKeys: string[] = [];
    for (const [key, entry] of this.store.entries()) {
      if (cleanSelectors.some((sel) => matchesTagPattern(entry.tags, sel))) {
        this.store.delete(key);
        removedKeys.push(key);
      }
    }
    this.invalidations += removedKeys.length;
    return { removedKeys };
  }

  clear(): number {
    const n = this.store.size;
    this.store.clear();
    this.invalidations += n;
    return n;
  }

  getStats(): CacheStatsSnapshot {
    this.pruneExpired();
    const totalLookups = this.hits + this.staleHits + this.l2Hits + this.misses;
    const hitCount = this.hits + this.staleHits + this.l2Hits;
    const topKeys = Array.from(this.store.values())
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 12)
      .map((e) => ({
        key: e.key,
        hits: e.hits,
        endpoint: e.endpoint,
        ttlSec: Math.round(e.ttlMs / 1000),
      }));

    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      staleHits: this.staleHits,
      misses: this.misses,
      evictions: this.evictions,
      expirations: this.expirations,
      invalidations: this.invalidations,
      l2Hits: this.l2Hits,
      expiryGuardHits: this.expiryGuardHits,
      expiryGuardMisses: this.expiryGuardMisses,
      hitRate: totalLookups > 0 ? Number(((hitCount / totalLookups) * 100).toFixed(2)) : 0,
      topKeys,
    };
  }
}

export const serverLruCache = new LRUCache<unknown>(300);

// Tracks Edge Cache API URLs per tag so surgical tag purging can delete matching L2 entries too.
const edgeUrlsByTag = new Map<string, Set<string>>();

export function trackEdgeUrlTags(edgeUrl: string, tags: string[]): void {
  for (const tag of tags) {
    const clean = tag.trim().toLowerCase();
    if (!clean) continue;
    let set = edgeUrlsByTag.get(clean);
    if (!set) {
      set = new Set();
      edgeUrlsByTag.set(clean, set);
    }
    set.add(edgeUrl);
    if (set.size > 150) {
      const oldest = set.values().next().value;
      if (oldest) set.delete(oldest);
    }
  }
  while (edgeUrlsByTag.size > 400) {
    const oldestTag = edgeUrlsByTag.keys().next().value;
    if (!oldestTag) break;
    edgeUrlsByTag.delete(oldestTag);
  }
}

export function buildEdgeCacheRequest(origin: string, endpoint: string, normalizedParams: string): Request {
  const safeOrigin = origin && origin.startsWith('http') ? origin : 'https://travel-moods.pages.dev';
  const url = `${safeOrigin}/__tm_edge_cache/v1/${encodeURIComponent(endpoint)}${
    normalizedParams ? `?${normalizedParams}` : ''
  }`;
  return new Request(url, { method: 'GET' });
}

function getEdgeCacheStorage(): Cache | null {
  try {
    const c = (globalThis as any)?.caches?.default as Cache | undefined;
    if (c && typeof c.match === 'function' && typeof c.put === 'function') {
      return c;
    }
  } catch {
    // Shared/local runtimes without Cloudflare Cache API fall back to L1 cleanly.
  }
  return null;
}

export interface EdgeCacheMatch<T> {
  value: T;
  createdAt: number;
  expiresAt: number;
  staleUntil: number;
  ttlMs: number;
  tags: string[];
  audioExpiresAt?: number;
  state: 'FRESH' | 'STALE';
}

export async function matchEdgeCache<T>(
  edgeReq: Request,
  now = Date.now()
): Promise<EdgeCacheMatch<T> | null> {
  const cache = getEdgeCacheStorage();
  if (!cache) return null;
  try {
    const hit = await cache.match(edgeReq);
    if (!hit) return null;
    const expiresAt = Number(hit.headers.get('X-Cache-Expires-At') || 0);
    const staleUntil = Number(hit.headers.get('X-Cache-Stale-Until') || expiresAt);
    const createdAt = Number(hit.headers.get('X-Cache-Created-At') || now);
    const ttlMs = Number(hit.headers.get('X-Cache-TTL-Ms') || Math.max(1000, expiresAt - createdAt));
    const audioExpiresRaw = hit.headers.get('X-Audio-Expires-At');
    const audioExpiresAt = audioExpiresRaw ? Number(audioExpiresRaw) : undefined;
    const tagsRaw = hit.headers.get('X-Cache-Tags') || '';
    const tags = tagsRaw ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean) : [];

    if (!expiresAt || now > staleUntil) {
      return null;
    }

    const value = (await hit.json()) as T;
    return {
      value,
      createdAt,
      expiresAt,
      staleUntil,
      ttlMs,
      tags,
      audioExpiresAt: Number.isFinite(audioExpiresAt) ? audioExpiresAt : undefined,
      state: now <= expiresAt ? 'FRESH' : 'STALE',
    };
  } catch {
    return null;
  }
}

export async function putEdgeCache(
  edgeReq: Request,
  payload: unknown,
  meta: {
    createdAt: number;
    expiresAt: number;
    staleUntil: number;
    ttlSec: number;
    tags: string[];
    audioExpiresAt?: number;
  }
): Promise<void> {
  const cache = getEdgeCacheStorage();
  if (!cache) return;
  try {
    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${meta.ttlSec}, stale-while-revalidate=${meta.ttlSec}`,
      'X-Cache-Created-At': String(meta.createdAt),
      'X-Cache-Expires-At': String(meta.expiresAt),
      'X-Cache-Stale-Until': String(meta.staleUntil),
      'X-Cache-TTL-Ms': String(meta.ttlSec * 1000),
      'X-Cache-Tags': meta.tags.join(','),
    });
    if (meta.audioExpiresAt) {
      headers.set('X-Audio-Expires-At', String(meta.audioExpiresAt));
    }
    const res = new Response(JSON.stringify(payload), { status: 200, headers });
    await cache.put(edgeReq, res);
    trackEdgeUrlTags(edgeReq.url, meta.tags);
  } catch {
    // Graceful no-op on *.pages.dev or environments without Cache API persistence
  }
}

export async function purgeEdgeCacheByTags(tags: string[]): Promise<number> {
  const cache = getEdgeCacheStorage();
  if (!cache) return 0;
  const selectors = tags.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (selectors.length === 0) return 0;

  const urlsToDelete = new Set<string>();
  for (const [tag, urls] of edgeUrlsByTag.entries()) {
    if (selectors.some((sel) => matchesTagPattern([tag], sel))) {
      for (const u of urls) urlsToDelete.add(u);
      edgeUrlsByTag.delete(tag);
    }
  }

  let deleted = 0;
  for (const u of urlsToDelete) {
    try {
      const ok = await cache.delete(new Request(u, { method: 'GET' }));
      if (ok) deleted++;
    } catch {
      // Ignore delete failures
    }
  }
  return deleted;
}
