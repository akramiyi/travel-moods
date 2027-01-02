// api/_lib/edgeHandlers.ts
// Unified Web-Standard Request -> Response handlers for Cloudflare Pages Functions, Workers, and Edge runtimes.
import {
  getCatalogTracks,
  searchCatalogTracks,
  resolveBackgroundAudioForTrack,
  fetchSyncedLyrics,
  isAllowedAudioHost,
} from './musicService.js';
import {
  decodeHtml,
  formatSec,
  searchSongsDirect,
  searchArtistsDirect,
  searchAlbumsDirect,
  searchPlaylistsDirect,
  resolveSongByIdDirect,
  resolveSongsBatchDirect,
  getAlbumByIdDirect,
  getPlaylistByIdDirect,
  getArtistByIdDirect,
  getSuggestionsDirect,
  fetchJioSaavnSongDetailsDirect,
  jiosaavnCircuitBreaker,
  ALAN_WALKER_TOP_SONGS,
} from './jiosaavnDirect.js';
import {
  RequestValidationError,
  constantTimeEqual,
  logEdgeError,
  readBoundedJsonBody,
  validateClampedInt,
  validateSafeIdParam,
  validateStringArray,
  validateTextParam,
} from '../../lib/validation.js';
import { fetchPinterestBoardImages } from './pinterest.js';
import { generateMoodPlaylist } from './moodPlaylist.js';
import { resolveCanvasVideo } from './canvasService.js';
import { handleTelegramWebhookRequest } from './telegramWebhook.js';
import { generateRecommendations } from '../music/recommendationEngine.js';
import {
  buildRecoSnapshotTarget,
  computeTasteSignature,
  filterSnapshotTracks,
  isValidD1Binding,
  lookupRecoSnapshot,
  upsertRecoSnapshot,
  type D1DatabaseLike,
  type RecoSnapshotPayload,
} from './d1RecoStore.js';
import {
  buildEdgeCacheRequest,
  buildServerCacheKey,
  getCacheConfig,
  isAudioExpiryValid,
  matchEdgeCache,
  normalizeParamsString,
  parseAudioUrlExpiryMs,
  purgeEdgeCacheByTags,
  putEdgeCache,
  serverLruCache,
  type CacheStatusLabel,
} from '../../lib/cache.js';
import { sharedSingleflight } from '../../lib/singleflight.js';

export type EdgeEnv = Record<string, any> & {
  RECO_DB?: D1DatabaseLike;
};
export type WaitUntilFn = (promise: Promise<unknown>) => void;

const ADMIN_EMAIL = 'meakramiyi@gmail.com';
let isolateWarmed = false;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization, x-admin-token',
  'Access-Control-Expose-Headers':
    'Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Cache, X-Cache-Status, X-Cache-Singleflight, X-Circuit-Breaker, X-Reco-Source, X-Reco-D1',
};

const MOOD_RATE_WINDOW_MS = 5 * 60 * 1000;
const MOOD_RATE_MAX_REQ = 15;
const MOOD_USER_RATE_MAX_REQ = 8;
const ADMIN_RATE_WINDOW_MS = 60 * 1000;
const ADMIN_RATE_MAX_REQ = 10;
const moodRateBuckets = new Map<string, { count: number; resetAt: number }>();
const moodUserRateBuckets = new Map<string, { count: number; resetAt: number }>();
const adminRateBuckets = new Map<string, { count: number; resetAt: number }>();
const tgWebhookBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0] ||
    'unknown'
  ).trim();
}

function checkBucketRateLimit(
  buckets: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxReq: number,
  windowMs: number,
  now = Date.now()
): boolean {
  for (const [k, v] of buckets.entries()) {
    if (now > v.resetAt) buckets.delete(k);
  }
  while (buckets.size > 400) {
    const oldest = buckets.keys().next().value;
    if (!oldest) break;
    buckets.delete(oldest);
  }
  const bucket = buckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxReq) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAllowedMoodOrigin(req: Request, env: EdgeEnv): string | null {
  const rawOrigin = (req.headers.get('origin') || '').trim();
  let candidate = rawOrigin;
  if (!candidate) {
    const referer = (req.headers.get('referer') || '').trim();
    if (referer) {
      try {
        candidate = new URL(referer).origin;
      } catch {
        candidate = '';
      }
    }
  }
  if (!candidate) return null;
  let host = '';
  let protocol = '';
  try {
    const parsed = new URL(candidate);
    host = parsed.hostname.toLowerCase();
    protocol = parsed.protocol.toLowerCase();
  } catch {
    return null;
  }

  const extraOrigins = (getEnv(env, 'ALLOWED_APP_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (extraOrigins.includes(candidate.toLowerCase()) || extraOrigins.includes(host)) {
    return candidate;
  }

  if (
    protocol === 'https:' &&
    (host === 'travelmoods.sbs' ||
      host === 'www.travelmoods.sbs' ||
      host === 'travel-moods.pages.dev' ||
      host.endsWith('.travel-moods.pages.dev') ||
      host === 'localhost')
  ) {
    return candidate;
  }
  if (protocol === 'capacitor:' && host === 'localhost') {
    return candidate;
  }
  if (protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
    return candidate;
  }
  return null;
}

function applyScopedCors(res: Response, req: Request, env: EdgeEnv): Response {
  const rawOrigin = (req.headers.get('origin') || '').trim();
  if (!rawOrigin) {
    return res;
  }
  const allowedOrigin = getAllowedMoodOrigin(req, env);
  const headers = new Headers(res.headers);
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
  } else {
    headers.delete('Access-Control-Allow-Origin');
  }
  const existingVary = headers.get('Vary');
  if (!existingVary) {
    headers.set('Vary', 'Origin');
  } else if (!existingVary.toLowerCase().includes('origin')) {
    headers.set('Vary', `${existingVary}, Origin`);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function checkMoodPlaylistRateLimit(req: Request, userId?: string, now = Date.now()): boolean {
  const ipOk = checkBucketRateLimit(
    moodRateBuckets,
    getClientIp(req),
    MOOD_RATE_MAX_REQ,
    MOOD_RATE_WINDOW_MS,
    now
  );
  if (!ipOk) return false;
  if (userId) {
    return checkBucketRateLimit(
      moodUserRateBuckets,
      `u:${userId}`,
      MOOD_USER_RATE_MAX_REQ,
      MOOD_RATE_WINDOW_MS,
      now
    );
  }
  return true;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, ...(extraHeaders || {}) },
  });
}

function scheduleBackground(waitUntil: WaitUntilFn | undefined, task: Promise<unknown>): void {
  const safe = task.catch(() => undefined);
  if (typeof waitUntil === 'function') {
    try {
      waitUntil(safe);
      return;
    } catch {
      // Fall through to detached execution
    }
  }
  void safe;
}

function extractPayloadAudioExpiry(payload: any): number | undefined {
  const track = payload?.track;
  if (!track || typeof track !== 'object') return undefined;
  return parseAudioUrlExpiryMs(track.rawAudioUrl || track.audioUrl);
}

interface CachedGetOptions<T> {
  req: Request;
  env: EdgeEnv;
  waitUntil?: WaitUntilFn;
  endpoint: 'search' | 'resolve' | 'catalog' | 'tracks' | 'lyrics' | 'canvas';
  params: Record<string, string | number | boolean | undefined | null>;
  baseTtlSec: number;
  queryHint?: string;
  tags: string[];
  checkAudioExpiry?: boolean;
  forceRefresh?: boolean;
  shouldCache?: (payload: T) => boolean;
  getTtlOverrideSec?: (payload: T, defaultTtlSec: number) => number;
  fetcher: () => Promise<T>;
}

async function serveCachedGet<T>(opts: CachedGetOptions<T>): Promise<Response> {
  const config = getCacheConfig(opts.env);
  const url = new URL(opts.req.url);
  const bypassRead =
    !config.enabled ||
    url.searchParams.get('nocache') === '1' ||
    opts.forceRefresh === true;

  if (!config.enabled || url.searchParams.get('nocache') === '1') {
    const payload = await opts.fetcher();
    return jsonResponse(payload, 200, {
      'X-Cache': 'MISS',
      'X-Cache-Status': 'BYPASS',
      'X-Circuit-Breaker': jiosaavnCircuitBreaker.getState(),
      'Cache-Control': 'no-store',
    });
  }

  const normParams = normalizeParamsString(opts.params);
  const cacheKey = buildServerCacheKey(opts.endpoint, opts.params);
  const edgeReq = buildEdgeCacheRequest(url.origin, opts.endpoint, normParams);

  const computeAndStore = async (): Promise<{ payload: T; ttlSec: number }> => {
    const payload = await opts.fetcher();
    const adaptiveTtl = serverLruCache.computeAdaptiveTtlSec(
      opts.endpoint,
      opts.baseTtlSec,
      cacheKey,
      opts.queryHint || ''
    );
    const finalTtl = opts.getTtlOverrideSec
      ? Math.max(30, opts.getTtlOverrideSec(payload, adaptiveTtl))
      : adaptiveTtl;
    const okToCache = opts.shouldCache ? opts.shouldCache(payload) : true;

    if (okToCache) {
      const now = Date.now();
      const ttlMs = finalTtl * 1000;
      const audioExpiresAt = opts.checkAudioExpiry ? extractPayloadAudioExpiry(payload) : undefined;
      serverLruCache.set(cacheKey, payload, {
        ttlMs,
        staleTtlMs: ttlMs * 2,
        tags: opts.tags,
        endpoint: opts.endpoint,
        audioExpiresAt,
        now,
      });
      scheduleBackground(
        opts.waitUntil,
        putEdgeCache(edgeReq, payload, {
          createdAt: now,
          expiresAt: now + ttlMs,
          staleUntil: now + ttlMs * 2,
          ttlSec: finalTtl,
          tags: opts.tags,
          audioExpiresAt,
        })
      );
    }

    return { payload, ttlSec: finalTtl };
  };

  const triggerBackgroundRevalidate = () => {
    scheduleBackground(
      opts.waitUntil,
      sharedSingleflight.run(`swr:${cacheKey}`, () => computeAndStore())
    );
  };

  if (!bypassRead) {
    // L1: Per-isolate In-Memory LRU check
    const l1 = serverLruCache.getEntry(cacheKey);
    if (l1) {
      const entry = l1.entry;
      const audioExp = opts.checkAudioExpiry
        ? entry.audioExpiresAt ?? extractPayloadAudioExpiry(entry.value)
        : undefined;
      if (opts.checkAudioExpiry && audioExp !== undefined) {
        const valid = isAudioExpiryValid(audioExp);
        serverLruCache.recordExpiryGuardResult(valid);
        if (!valid) {
          serverLruCache.delete(cacheKey);
        } else {
          if (l1.state === 'STALE') triggerBackgroundRevalidate();
          const xCache = l1.state === 'STALE' ? 'STALE' : 'HIT';
          const statusLabel: CacheStatusLabel =
            l1.state === 'STALE' ? 'REVALIDATING' : 'HIT-EXPIRY-GUARD';
          const maxAge = Math.max(10, Math.round(entry.ttlMs / 1000));
          return jsonResponse(entry.value, 200, {
            'X-Cache': xCache,
            'X-Cache-Status': statusLabel,
            'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=${maxAge}`,
          });
        }
      } else {
        if (l1.state === 'STALE') triggerBackgroundRevalidate();
        const xCache = l1.state === 'STALE' ? 'STALE' : 'HIT';
        const statusLabel: CacheStatusLabel = l1.state === 'STALE' ? 'REVALIDATING' : 'L1-HIT';
        const maxAge = Math.max(10, Math.round(entry.ttlMs / 1000));
        return jsonResponse(entry.value, 200, {
          'X-Cache': xCache,
          'X-Cache-Status': statusLabel,
          'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=${maxAge}`,
        });
      }
    }

    // L2: Cloudflare Edge Cache API fallback
    const l2 = await matchEdgeCache<T>(edgeReq);
    if (l2) {
      const audioExp = opts.checkAudioExpiry
        ? l2.audioExpiresAt ?? extractPayloadAudioExpiry(l2.value)
        : undefined;
      let expiryValid = true;
      if (opts.checkAudioExpiry && audioExp !== undefined) {
        expiryValid = isAudioExpiryValid(audioExp);
        serverLruCache.recordExpiryGuardResult(expiryValid);
      }

      if (expiryValid) {
        serverLruCache.recordL2Hit();
        serverLruCache.set(cacheKey, l2.value, {
          ttlMs: l2.ttlMs,
          staleTtlMs: Math.max(l2.ttlMs, l2.staleUntil - l2.createdAt),
          tags: l2.tags.length > 0 ? l2.tags : opts.tags,
          endpoint: opts.endpoint,
          audioExpiresAt: audioExp,
          now: l2.createdAt,
        });
        if (l2.state === 'STALE') triggerBackgroundRevalidate();
        const maxAge = Math.max(10, Math.round(l2.ttlMs / 1000));
        const statusLabel: CacheStatusLabel =
          l2.state === 'STALE'
            ? 'REVALIDATING'
            : opts.checkAudioExpiry && audioExp !== undefined
            ? 'HIT-EXPIRY-GUARD'
            : 'L2-HIT';
        return jsonResponse(l2.value, 200, {
          'X-Cache': l2.state === 'STALE' ? 'STALE' : 'HIT',
          'X-Cache-Status': statusLabel,
          'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=${maxAge}`,
        });
      }
    }
  }

  // L5: Singleflight request coalescing on upstream miss / expiry guard miss
  serverLruCache.recordMiss();
  try {
    const sf = await sharedSingleflight.do(cacheKey, computeAndStore);
    const { payload, ttlSec } = sf.value;
    const cached = opts.shouldCache ? opts.shouldCache(payload) : true;
    return jsonResponse(payload, 200, {
      'X-Cache': 'MISS',
      'X-Cache-Status': opts.forceRefresh ? 'BYPASS' : 'MISS',
      'X-Cache-Singleflight': sf.coalesced ? 'COALESCED' : 'LEADER',
      'X-Circuit-Breaker': jiosaavnCircuitBreaker.getState(),
      'Cache-Control': cached
        ? `public, max-age=${ttlSec}, stale-while-revalidate=${ttlSec}`
        : 'no-store',
    });
  } catch (err) {
    logEdgeError(opts.endpoint, 'serveCachedGet', err, { cacheKey });
    throw err;
  }
}

async function verifySupabaseJwtUser(
  bearer: string,
  env: EdgeEnv
): Promise<{ ok: boolean; email: string; id: string }> {
  if (!bearer || bearer.split('.').length !== 3) {
    return { ok: false, email: '', id: '' };
  }
  const sbUrl = (
    getEnv(env, 'SUPABASE_URL') ||
    getEnv(env, 'VITE_SUPABASE_URL') ||
    'https://tfykgzrycygmtlxezmjv.supabase.co'
  ).replace(/\/+$/, '');
  const sbKey = getEnv(env, 'SUPABASE_ANON_KEY') || getEnv(env, 'VITE_SUPABASE_ANON_KEY');
  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${bearer}` };
    if (sbKey) headers.apikey = sbKey;
    const res = await fetch(`${sbUrl}/auth/v1/user`, {
      headers,
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const user: any = await res.json();
      const id = String(user?.id || '').trim();
      const email = String(user?.email || '').trim().toLowerCase();
      return { ok: Boolean(id || email), email, id };
    }
  } catch (err) {
    logEdgeError('auth', 'verifySupabaseJwtUser', err);
  }
  return { ok: false, email: '', id: '' };
}

async function verifyAdminRequest(
  req: Request,
  env: EdgeEnv
): Promise<{ ok: boolean; via?: 'token' | 'supabase-jwt'; status: number; reason: string }> {
  if (!checkBucketRateLimit(adminRateBuckets, getClientIp(req), ADMIN_RATE_MAX_REQ, ADMIN_RATE_WINDOW_MS)) {
    return {
      ok: false,
      status: 429,
      reason: 'Too many admin requests. Please retry after 60 seconds.',
    };
  }
  const config = getCacheConfig(env);
  const adminTokenHeader = (req.headers.get('x-admin-token') || '').trim();
  const authHeader = (req.headers.get('authorization') || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  if (
    config.adminToken &&
    (constantTimeEqual(adminTokenHeader, config.adminToken) ||
      constantTimeEqual(bearer, config.adminToken))
  ) {
    return { ok: true, via: 'token', status: 200, reason: 'ok' };
  }

  if (bearer && bearer.split('.').length === 3) {
    const verified = await verifySupabaseJwtUser(bearer, env);
    if (verified.ok) {
      if (verified.email === ADMIN_EMAIL) {
        return { ok: true, via: 'supabase-jwt', status: 200, reason: 'ok' };
      }
      return { ok: false, status: 403, reason: 'Forbidden: admin account required' };
    }
    return { ok: false, status: 401, reason: 'Unauthorized: invalid or expired bearer token' };
  }

  return {
    ok: false,
    status: 401,
    reason: adminTokenHeader || bearer ? 'Unauthorized: invalid credentials' : 'Unauthorized',
  };
}

function warmIsolatePopularCaches(origin: string, env: EdgeEnv, waitUntil?: WaitUntilFn): void {
  if (isolateWarmed) return;
  const config = getCacheConfig(env);
  if (!config.enabled) return;
  isolateWarmed = true;

  const base = origin && origin.startsWith('http') ? origin : 'https://travelmoods.sbs';
  const warmSequence = async () => {
    try {
      // Let primary user request run first, then stagger warming sequentially to avoid JioSaavn 429 bursts
      await sleepMs(350);
      if (jiosaavnCircuitBreaker.getState() === 'OPEN') return;
      await handleTracksRequest(
        new Request(`${base}/api/music/tracks?tag=trending&language=hindi&limit=12`, { method: 'GET' }),
        env,
        waitUntil
      ).catch((err) => logEdgeError('warmIsolate', 'trending', err));

      await sleepMs(1200);
      if (jiosaavnCircuitBreaker.getState() === 'OPEN') return;
      await handleCatalogRequest(
        new Request(`${base}/api/music/catalog?type=albums&q=hindi%20top&limit=8`, { method: 'GET' }),
        env,
        waitUntil
      ).catch((err) => logEdgeError('warmIsolate', 'albums', err));

      await sleepMs(1200);
      if (jiosaavnCircuitBreaker.getState() === 'OPEN') return;
      await handleCatalogRequest(
        new Request(`${base}/api/music/catalog?type=artists&q=hindi%20popular&limit=8`, { method: 'GET' }),
        env,
        waitUntil
      ).catch((err) => logEdgeError('warmIsolate', 'artists', err));
    } catch (err) {
      logEdgeError('warmIsolate', 'sequence', err);
    }
  };
  scheduleBackground(waitUntil, warmSequence());
}

function getEnv(env: EdgeEnv, key: string): string {
  const raw = env?.[key] ?? (typeof process !== 'undefined' ? process.env?.[key] : undefined);
  return typeof raw === 'string' ? raw.trim() : '';
}

function normalizeBaseTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePrimaryArtist(artist: string): string {
  return (artist || '').split(',')[0]?.trim().toLowerCase() || '';
}

function scoreTrackRelevance(tr: any, query: string): number {
  const q = query.trim().toLowerCase();
  const baseTitle = normalizeBaseTitle(tr.title || '');
  const fullTitle = (tr.title || '').toLowerCase();
  const qTokens = q.split(/\s+/).filter(Boolean);
  const artist = (tr.artist || '').toLowerCase();
  const altQ = q.replace(/\btum\s+hi\b/gi, 'tu hi');

  let score = 0;
  if (baseTitle === q || (altQ !== q && baseTitle === altQ)) score += 120;
  else if (baseTitle.startsWith(q) || (altQ !== q && baseTitle.startsWith(altQ))) score += 90;
  else if (baseTitle.includes(q) || (altQ !== q && baseTitle.includes(altQ))) score += 65;
  else if (qTokens.length > 0 && qTokens.every((tok) => fullTitle.includes(tok) || artist.includes(tok))) score += 45;
  else if (qTokens.length > 0) {
    const matched = qTokens.filter((tok) => fullTitle.includes(tok) || artist.includes(tok)).length;
    score += Math.round((matched / qTokens.length) * 30);
  }

  const queryWantsVariant = /\b(lofi|lo-fi|slowed|reverb|mashup|remix|instrumental|karaoke|cover|8d|ringtone|tribute|unplugged)\b/i.test(q);
  if (/\(from\s+["']/i.test(tr.title || '')) score += 15;
  if (tr.language === 'hindi') score += 8;
  if (!queryWantsVariant && /\b(lofi|lo-fi|slowed|reverb|mashup|remix|instrumental|karaoke|cover|8d|ringtone|tribute)\b/i.test(tr.title || '')) {
    score -= 22;
  }
  const plays = Number(tr.playCount || 0) || 0;
  if (plays > 0) score += Math.min(48, Math.log10(plays + 10) * 6);
  return score;
}

function mapThirdPartySong(item: any) {
  const songId = String(item?.id || item?.songId || item?.track_id || '');
  const images = Array.isArray(item?.image) ? item.image : [];
  const coverUrl =
    images[images.length - 1]?.url ||
    images[images.length - 1]?.link ||
    (typeof item?.image === 'string' ? item.image : '');
  const primaryArtist =
    item?.artists?.primary?.map((a: any) => a?.name).filter(Boolean).join(', ') ||
    item?.primaryArtists ||
    item?.artist ||
    'Unknown Artist';
  const downloads = Array.isArray(item?.downloadUrl) ? item.downloadUrl : [];
  const bestDownload = downloads.length > 0 ? downloads[downloads.length - 1] : null;
  const rawStreamUrl =
    (typeof item?.stream_url === 'string' && item.stream_url) ||
    bestDownload?.url ||
    bestDownload?.link ||
    (typeof item?.downloadUrl === 'string' ? item.downloadUrl : '') ||
    '';

  const primaryArtistsRaw = Array.isArray(item?.artists?.primary)
    ? item.artists.primary
    : Array.isArray(item?.more_info?.artistMap?.primary_artists)
    ? item.more_info.artistMap.primary_artists
    : [];
  const artistRefs = primaryArtistsRaw
    .filter((a: any) => a?.id && a?.name)
    .slice(0, 6)
    .map((a: any) => ({ id: String(a.id), name: decodeHtml(a.name) }));

  return {
    id: songId,
    track_id: songId,
    youtubeId: songId,
    title: decodeHtml(item?.title || item?.song || item?.name || 'Unknown Track'),
    artist: decodeHtml(primaryArtist),
    ...(artistRefs.length > 0 ? { artistRefs } : {}),
    album: decodeHtml(item?.album?.name || item?.album || 'Single'),
    year: item?.year ? String(item.year) : '',
    duration: formatSec(item?.duration),
    coverUrl,
    rawAudioUrl: rawStreamUrl,
    stream_url: rawStreamUrl,
    audioUrl: rawStreamUrl || '',
    lyricsSnippet: '',
    playCount: Number(item?.playCount || 0) || 0,
    language: String(item?.language || '').toLowerCase(),
  };
}

export async function handleSearchRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const query = validateTextParam(url.searchParams.get('q'), {
    field: 'q',
    required: false,
    maxLen: 120,
  });
  const limit = validateClampedInt(url.searchParams.get('limit'), {
    field: 'limit',
    min: 1,
    max: 35,
    fallback: 15,
  });
  const page = validateClampedInt(url.searchParams.get('page'), {
    field: 'page',
    min: 1,
    max: 20,
    fallback: 1,
  });
  if (!query) return jsonResponse({ tracks: [], artists: [], albums: [], provider: 'none' });

  const config = getCacheConfig(env);
  return serveCachedGet({
    req,
    env,
    waitUntil,
    endpoint: 'search',
    params: { q: query, limit, page },
    baseTtlSec: config.ttlSearchSec,
    queryHint: query,
    tags: ['search', `search:${query.toLowerCase()}`],
    shouldCache: (p: any) =>
      Boolean(
        p &&
          !p.error &&
          !p.degradedFallback &&
          ((Array.isArray(p.tracks) && p.tracks.length > 0) ||
            (Array.isArray(p.artists) && p.artists.length > 0) ||
            (Array.isArray(p.albums) && p.albums.length > 0) ||
            (Array.isArray(p.playlists) && p.playlists.length > 0))
      ),
    fetcher: async () => {
      const customBase = getEnv(env, 'SAAVN_API_BASE') || getEnv(env, 'MUSIC_SEARCH_API_BASE');
      let tracks: any[] = [];
      let artists: any[] = [];
      let albums: any[] = [];
      let playlists: any[] = [];
      let provider = 'jiosaavn-direct';
      let degradedFallback = false;

      if (customBase) {
        const cleanBase = customBase.replace(/\/+$/, '').replace(/\/search\/songs$/i, '');
        const timedMirrorFetch = async (mirrorUrl: string, ms = 4200): Promise<Response> => {
          const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const t = ac ? setTimeout(() => ac.abort(), ms) : null;
          try {
            return await fetch(mirrorUrl, {
              headers: { Accept: 'application/json' },
              ...(ac ? { signal: ac.signal } : {}),
            });
          } finally {
            if (t) clearTimeout(t);
          }
        };
        try {
          const [sRes, aRes, alRes, plRes] = await Promise.all([
            timedMirrorFetch(`${cleanBase}/search/songs?query=${encodeURIComponent(query)}&page=${page}&limit=${Math.min(40, limit * 2)}`),
            page === 1
              ? timedMirrorFetch(`${cleanBase}/search/artists?query=${encodeURIComponent(query)}&limit=3`).catch(() => null)
              : Promise.resolve(null),
            page === 1
              ? timedMirrorFetch(`${cleanBase}/search/albums?query=${encodeURIComponent(query)}&limit=10`).catch(() => null)
              : Promise.resolve(null),
            page === 1
              ? timedMirrorFetch(`${cleanBase}/search/playlists?query=${encodeURIComponent(query)}&limit=6`).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (sRes.ok) {
            const d: any = await sRes.json();
            const raw = Array.isArray(d?.data?.results) ? d.data.results : [];
            if (raw.length > 0) {
              tracks = raw.map(mapThirdPartySong);
              provider = 'saavn-mirror';
            }
          }
          if (aRes && aRes.ok) {
            const ad: any = await aRes.json();
            const rawArt = Array.isArray(ad?.data?.results) ? ad.data.results : [];
            artists = rawArt.slice(0, 3).map((a: any) => {
              const imgs = Array.isArray(a?.image) ? a.image : [];
              return {
                id: String(a.id),
                name: decodeHtml(a.name),
                coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
                role: 'Artist',
              };
            });
          }
          if (alRes && alRes.ok) {
            const ald: any = await alRes.json();
            const rawAl = Array.isArray(ald?.data?.results) ? ald.data.results : [];
            albums = rawAl.map((a: any) => {
              const imgs = Array.isArray(a?.image) ? a.image : [];
              return {
                id: String(a?.id || ''),
                name: decodeHtml(a?.name || a?.title || 'Album'),
                artist: decodeHtml(
                  a?.artists?.primary?.map((x: any) => x?.name).filter(Boolean).join(', ') || 'Various Artists'
                ),
                year: a?.year ? String(a.year) : '',
                coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
              };
            });
          }
          if (plRes && plRes.ok) {
            const pld: any = await plRes.json();
            const rawPl = Array.isArray(pld?.data?.results) ? pld.data.results : [];
            playlists = rawPl
              .filter((p: any) => p?.id && (p?.name || p?.title))
              .slice(0, 6)
              .map((p: any) => {
                const imgs = Array.isArray(p?.image) ? p.image : [];
                return {
                  id: String(p.id),
                  name: decodeHtml(p.name || p.title || 'Playlist'),
                  subtitle: p?.songCount ? `${p.songCount} songs` : 'Playlist',
                  coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
                };
              });
          }
        } catch (err) {
          logEdgeError('search', 'mirrorFetch', err, { query });
        }
      }

      if (tracks.length === 0 && jiosaavnCircuitBreaker.getState() !== 'OPEN') {
        try {
          const [directTracks, directArtists, directAlbums, directPlaylists] = await Promise.all([
            searchSongsDirect(query, limit, page),
            artists.length > 0 || page > 1 ? Promise.resolve(artists) : searchArtistsDirect(query, 4),
            albums.length > 0 || page > 1 ? Promise.resolve(albums) : searchAlbumsDirect(query, 10),
            playlists.length > 0 || page > 1 ? Promise.resolve(playlists) : searchPlaylistsDirect(query, 6),
          ]);
          tracks = directTracks;
          artists = directArtists;
          albums = directAlbums;
          playlists = directPlaylists;

          if (page === 1 && /\btum\s+hi\b/i.test(query) && jiosaavnCircuitBreaker.getState() !== 'OPEN') {
            const hasHindi = tracks.some((t) => t.language === 'hindi');
            if (!hasHindi) {
              const altTracks = await searchSongsDirect(query.replace(/\btum\s+hi\b/gi, 'tu hi'), 15, 1);
              if (altTracks.length > 0) tracks = [...altTracks, ...tracks];
            }
          }

          if (page === 1 && /\b(alan\s+walker|faded|on\s+my\s+way|headlights|the\s+spectre|darkside|sing\s+me\s+to\s+sleep)\b/i.test(query)) {
            tracks = [...ALAN_WALKER_TOP_SONGS, ...tracks];
          }
        } catch (err) {
          logEdgeError('search', 'directSearch', err, { query });
        }
      }

      // Open-circuit fallback -> Jamendo / FreeToUse catalog so search responds fast instead of timing out
      if (tracks.length === 0 && jiosaavnCircuitBreaker.getState() === 'OPEN') {
        degradedFallback = true;
        try {
          const fallback = await searchCatalogTracks({
            jamendoClientId: getEnv(env, 'JAMENDO_CLIENT_ID'),
            query,
            limit,
          });
          if (fallback.tracks.length > 0) {
            tracks = fallback.tracks;
            provider = `fallback-${fallback.provider}`;
          }
        } catch (err) {
          logEdgeError('search', 'openCircuitFallback', err, { query });
        }
      }

      // Filter obvious devotional/junk mismatches when specifically searching Atif Aslam or Rahat Fateh Ali Khan
      if (/^atif\s+aslam$/i.test(query) || /^rahat\s+fateh\s+ali\s+khan$/i.test(query)) {
        tracks = tracks.filter(
          (t) => !/dhun|swaminarayan|calming cadence|\(irn\)|laundry|cubing|wedding crashers|autumn song|dreamy dynamics|atif siddiqi|aslams cat|atif aslam songs/i.test(`${t.title || ''} ${t.artist || ''}`)
        );
      }

      const byId = new Set<string>();
      const best = new Map<string, any>();
      for (const tr of tracks) {
        if (!tr.id || byId.has(tr.id)) continue;
        byId.add(tr.id);
        const baseTitle = normalizeBaseTitle(tr.title || '');
        const hasVariant = /\(([^)]*(reprise|remix|lofi|lo-fi|slowed|unplugged|mashup|sped up|instrumental)[^)]*)\)/i.test(tr.title || '');
        const key = `${baseTitle}${hasVariant ? `::${String(tr.title).toLowerCase()}` : ''}::${normalizePrimaryArtist(tr.artist)}`;
        const prev = best.get(key);
        if (!prev || (tr.playCount || 0) > (prev.playCount || 0)) best.set(key, tr);
      }

      const ranked = Array.from(best.values())
        .sort((a, b) => scoreTrackRelevance(b, query) - scoreTrackRelevance(a, query))
        .slice(0, limit);

      // Deduplicate albums by normalized name + primary artist so movie results stay crisp
      const seenAlbIds = new Set<string>();
      const seenAlbKeys = new Set<string>();
      const cleanAlbums = albums
        .filter((al) => {
          if (!al?.id || !al?.name || seenAlbIds.has(al.id)) return false;
          const k = `${al.name.toLowerCase().trim()}::${(al.artist || '').split(',')[0]?.toLowerCase().trim()}`;
          if (seenAlbKeys.has(k)) return false;
          seenAlbIds.add(al.id);
          seenAlbKeys.add(k);
          return true;
        })
        .slice(0, 8);

      const seenPlIds = new Set<string>();
      const cleanPlaylists = playlists
        .filter((pl) => {
          if (!pl?.id || !pl?.name || seenPlIds.has(pl.id)) return false;
          seenPlIds.add(pl.id);
          return true;
        })
        .slice(0, 6);

      return {
        tracks: ranked,
        artists,
        albums: cleanAlbums,
        playlists: cleanPlaylists,
        page,
        provider,
        ...(degradedFallback ? { degradedFallback: true } : {}),
        hasJamendoKey: Boolean(getEnv(env, 'JAMENDO_CLIENT_ID')),
      };
    },
  });
}

export async function handleResolveRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const idsParam = validateTextParam(url.searchParams.get('ids'), {
    field: 'ids',
    maxLen: 300,
  });
  if (idsParam) {
    const requestedIds = Array.from(
      new Set(
        idsParam
          .split(',')
          .map((s) => validateSafeIdParam(s, { field: 'ids', maxLen: 80 }))
          .filter((s) => s.length > 0 && !s.startsWith('placeholder'))
      )
    ).slice(0, 8);
    if (requestedIds.length === 0) {
      return jsonResponse({ tracks: {} }, 200);
    }
    const config = getCacheConfig(env);
    const tracksMap: Record<string, any> = {};
    const unresolvedIds: string[] = [];

    for (const sid of requestedIds) {
      const singleKey = buildServerCacheKey('resolve', { id: sid });
      const l1 = serverLruCache.getEntry(singleKey);
      const l1Track = (l1?.entry?.value as any)?.track;
      if (l1 && l1Track && (l1Track.rawAudioUrl || l1Track.audioUrl)) {
        const exp = extractPayloadAudioExpiry(l1.entry.value);
        if (isAudioExpiryValid(exp)) {
          tracksMap[sid] = l1Track;
          continue;
        }
      }
      unresolvedIds.push(sid);
    }

    if (unresolvedIds.length > 0) {
      const sfKey = `resolve-batch:${unresolvedIds.slice().sort().join(',')}`;
      const sf = await sharedSingleflight.do(sfKey, () => resolveSongsBatchDirect(unresolvedIds));
      const fetchedMap = sf.value || {};
      const now = Date.now();
      const ttlSec = config.ttlResolveSec;
      const ttlMs = ttlSec * 1000;
      for (const [sid, track] of Object.entries(fetchedMap)) {
        if (!track || (!(track as any).rawAudioUrl && !(track as any).audioUrl)) continue;
        tracksMap[sid] = track;
        const singlePayload = { track };
        const singleKey = buildServerCacheKey('resolve', { id: sid });
        const audioExpiresAt = extractPayloadAudioExpiry(singlePayload);
        const tags = ['resolve', `resolve:${sid}`];
        if (config.enabled) {
          serverLruCache.set(singleKey, singlePayload, {
            ttlMs,
            staleTtlMs: ttlMs * 2,
            tags,
            endpoint: 'resolve',
            audioExpiresAt,
            now,
          });
          const edgeReq = buildEdgeCacheRequest(url.origin, 'resolve', normalizeParamsString({ id: sid }));
          scheduleBackground(
            waitUntil,
            putEdgeCache(edgeReq, singlePayload, {
              createdAt: now,
              expiresAt: now + ttlMs,
              staleUntil: now + ttlMs * 2,
              ttlSec,
              tags,
              audioExpiresAt,
            })
          );
        }
      }
    }

    const batchMaxAge = Math.max(60, config.ttlResolveSec);
    return jsonResponse(
      { tracks: tracksMap },
      200,
      {
        'X-Cache': unresolvedIds.length === 0 ? 'HIT' : 'MISS',
        'X-Cache-Status': unresolvedIds.length === 0 ? 'L1-HIT' : 'MISS',
        'Cache-Control': `public, max-age=${batchMaxAge}, stale-while-revalidate=${batchMaxAge}`,
      }
    );
  }

  const id = validateSafeIdParam(url.searchParams.get('id') || url.searchParams.get('trackId'), {
    field: 'id',
    maxLen: 80,
  });
  const title = validateTextParam(url.searchParams.get('title'), {
    field: 'title',
    maxLen: 160,
  });
  const artist = validateTextParam(url.searchParams.get('artist'), {
    field: 'artist',
    maxLen: 160,
  });
  const forceRefresh = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';

  if (!id && !title) {
    return jsonResponse({ error: 'Missing id or title parameter', track: null }, 400);
  }

  const config = getCacheConfig(env);
  const tags = ['resolve', ...(id ? [`resolve:${id}`] : []), ...(title ? [`resolve-title:${title.toLowerCase()}`] : [])];

  return serveCachedGet({
    req,
    env,
    waitUntil,
    endpoint: 'resolve',
    params: { id: id || undefined, title: id ? undefined : title, artist: id ? undefined : artist },
    baseTtlSec: config.ttlResolveSec,
    queryHint: `${id} ${title}`.trim(),
    tags,
    checkAudioExpiry: true,
    forceRefresh,
    shouldCache: (p: any) =>
      Boolean(p?.track && !p?.fallback && (p.track.rawAudioUrl || p.track.audioUrl)),
    fetcher: async () => {
      if (id) {
        const customBase = getEnv(env, 'MUSIC_RESOLVE_API_BASE') || getEnv(env, 'SAAVN_API_BASE');
        if (customBase) {
          const clean = customBase.replace(/\/+$/, '').replace(/\/songs$/i, '') + '/songs';
          try {
            const res = await fetch(`${clean}?ids=${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } });
            if (res.ok) {
              const d: any = await res.json();
              const item = Array.isArray(d?.data) ? d.data[0] : d?.data || d;
              const dl = Array.isArray(item?.downloadUrl) ? item.downloadUrl : [];
              const best = dl[dl.length - 1];
              const rawAudioUrl = item?.stream_url || best?.url || best?.link || '';
              if (rawAudioUrl) {
                const imgs = Array.isArray(item?.image) ? item.image : [];
                return {
                  track: {
                    id: item?.id || id,
                    title: decodeHtml(item?.name || item?.title || title || 'Unknown Track'),
                    artist: decodeHtml(item?.artists?.primary?.[0]?.name || item?.primaryArtists || artist || 'Unknown Artist'),
                    album: decodeHtml(item?.album?.name || item?.album || ''),
                    duration: formatSec(item?.duration),
                    coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
                    rawAudioUrl,
                    audioUrl: rawAudioUrl,
                    source: 'third-party',
                  },
                };
              }
            }
          } catch (err) {
            logEdgeError('resolve', 'mirrorFetch', err, { id });
          }
        }

        if (jiosaavnCircuitBreaker.getState() !== 'OPEN') {
          const directTrack = await resolveSongByIdDirect(id, title, artist);
          if (directTrack) {
            return { track: directTrack };
          }
        }
        if (!title) {
          return { track: null, fallback: true, error: 'Resolve failed' };
        }
      }

      const track = await resolveBackgroundAudioForTrack({
        jamendoClientId: getEnv(env, 'JAMENDO_CLIENT_ID'),
        title,
        artist,
      });
      return { track };
    },
  });
}

export async function handleCatalogRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const type = validateTextParam(url.searchParams.get('type'), {
    field: 'type',
    required: true,
    maxLen: 24,
  }).toLowerCase();
  const q =
    validateTextParam(url.searchParams.get('q') ?? 'top', {
      field: 'q',
      maxLen: 120,
    }) || 'top';
  const id = validateSafeIdParam(url.searchParams.get('id'), {
    field: 'id',
    maxLen: 80,
  });
  const limit = validateClampedInt(url.searchParams.get('limit'), {
    field: 'limit',
    min: 1,
    max: 35,
    fallback: 12,
  });

  const validListType = type === 'albums' || type === 'playlists' || type === 'artists';
  const validDetailType = (type === 'album' || type === 'playlist' || type === 'artist' || type === 'suggestions') && Boolean(id);
  if (!validListType && !validDetailType) {
    return jsonResponse({ error: 'Invalid catalog type or missing id' }, 400);
  }

  const config = getCacheConfig(env);
  const tags = [
    'catalog',
    `catalog:${type}`,
    ...(id ? [`catalog:${type}:${id}`] : []),
    ...(validListType ? [`catalog:${type}:${q.toLowerCase()}`] : []),
  ];

  return serveCachedGet({
    req,
    env,
    waitUntil,
    endpoint: 'catalog',
    params: validListType ? { type, q, limit } : { type, id, limit },
    baseTtlSec: config.ttlCatalogSec,
    queryHint: validListType ? q : `${type} ${id}`,
    tags,
    shouldCache: (p: any) =>
      Boolean(
        p &&
          !p.error &&
          ((Array.isArray(p.items) && p.items.length > 0) ||
            (Array.isArray(p.tracks) && p.tracks.length > 0) ||
            (Array.isArray(p.topSongs) && p.topSongs.length > 0) ||
            Boolean(p.details?.id) ||
            Boolean(p.id))
      ),
    fetcher: async () => {
      const customBase = getEnv(env, 'SAAVN_API_BASE').replace(/\/+$/, '');
      if (customBase) {
        try {
          let targetUrl = '';
          if (type === 'albums') targetUrl = `${customBase}/search/albums?query=${encodeURIComponent(q)}&limit=${limit}`;
          else if (type === 'playlists') targetUrl = `${customBase}/search/playlists?query=${encodeURIComponent(q)}&limit=${limit}`;
          else if (type === 'artists') targetUrl = `${customBase}/search/artists?query=${encodeURIComponent(q)}&limit=${limit}`;
          else if (type === 'album' && id) targetUrl = `${customBase}/albums?id=${encodeURIComponent(id)}`;
          else if (type === 'playlist' && id) targetUrl = `${customBase}/playlists?id=${encodeURIComponent(id)}`;
          else if (type === 'artist' && id) targetUrl = `${customBase}/artists?id=${encodeURIComponent(id)}`;
          else if (type === 'suggestions' && id) targetUrl = `${customBase}/songs/${encodeURIComponent(id)}/suggestions?limit=${limit}`;

          if (targetUrl) {
            const res = await fetch(targetUrl, { headers: { Accept: 'application/json' } });
            if (res.ok) {
              const d: any = await res.json();
              const p = d?.data || d;
              if (type === 'albums') {
                return {
                  items: (Array.isArray(p?.results) ? p.results : []).map((a: any) => ({
                    id: String(a?.id || ''),
                    name: decodeHtml(a?.name || a?.title || 'Album'),
                    artist: decodeHtml(a?.artists?.primary?.map((x: any) => x?.name).filter(Boolean).join(', ') || 'Various Artists'),
                    year: a?.year ? String(a.year) : '',
                    coverUrl: Array.isArray(a?.image) ? a.image[a.image.length - 1]?.url || '' : '',
                  })),
                };
              }
              if (type === 'playlists') {
                return {
                  items: (Array.isArray(p?.results) ? p.results : []).map((pl: any) => ({
                    id: String(pl?.id || ''),
                    name: decodeHtml(pl?.name || pl?.title || 'Playlist'),
                    subtitle: pl?.songCount ? `${pl.songCount} songs` : 'Curated Playlist',
                    coverUrl: Array.isArray(pl?.image) ? pl.image[pl.image.length - 1]?.url || '' : '',
                  })),
                };
              }
              if (type === 'artists') {
                return {
                  items: (Array.isArray(p?.results) ? p.results : []).map((ar: any) => ({
                    id: String(ar?.id || ''),
                    name: decodeHtml(ar?.name || 'Artist'),
                    role: ar?.role || 'Artist',
                    coverUrl: Array.isArray(ar?.image) ? ar.image[ar.image.length - 1]?.url || '' : '',
                  })),
                };
              }
              if (type === 'album' || type === 'playlist') {
                return {
                  details: {
                    id: String(p?.id || id),
                    type,
                    name: decodeHtml(p?.name || p?.title || ''),
                    subtitle: decodeHtml(p?.description || ''),
                    year: p?.year ? String(p.year) : '',
                    coverUrl: Array.isArray(p?.image) ? p.image[p.image.length - 1]?.url || '' : '',
                  },
                  tracks: (Array.isArray(p?.songs) ? p.songs : []).map(mapThirdPartySong),
                };
              }
              if (type === 'artist') {
                return {
                  id: String(p?.id || id),
                  name: decodeHtml(p?.name || 'Artist'),
                  bio: decodeHtml(p?.bio?.[0]?.text || ''),
                  fanCount: Number(p?.fanCount || 0) || 0,
                  followerCount: Number(p?.followerCount || 0) || 0,
                  isVerified: Boolean(p?.isVerified),
                  coverUrl: Array.isArray(p?.image) ? p.image[p.image.length - 1]?.url || '' : '',
                  topSongs: (Array.isArray(p?.topSongs) ? p.topSongs : []).map(mapThirdPartySong),
                  topAlbums: (Array.isArray(p?.topAlbums) ? p.topAlbums : []).map((a: any) => ({
                    id: String(a?.id || ''),
                    name: decodeHtml(a?.name || a?.title || 'Album'),
                    artist: decodeHtml(p?.name || ''),
                    year: a?.year ? String(a.year) : '',
                    coverUrl: Array.isArray(a?.image) ? a.image[a.image.length - 1]?.url || '' : '',
                  })),
                  singles: (Array.isArray(p?.singles) ? p.singles : []).map((a: any) => ({
                    id: String(a?.id || ''),
                    name: decodeHtml(a?.name || a?.title || 'Single'),
                    artist: decodeHtml(p?.name || ''),
                    year: a?.year ? String(a.year) : '',
                    coverUrl: Array.isArray(a?.image) ? a.image[a.image.length - 1]?.url || '' : '',
                    type: 'Single',
                  })),
                  latestRelease: [],
                  featuredPlaylists: [],
                  similarArtists: [],
                };
              }
              if (type === 'suggestions') {
                return {
                  tracks: (Array.isArray(p) ? p : Array.isArray(p?.results) ? p.results : []).map(mapThirdPartySong),
                };
              }
            }
          }
        } catch (err) {
          logEdgeError('catalog', 'mirrorFetch', err, { type, q, id });
        }
      }

      try {
        if (jiosaavnCircuitBreaker.getState() === 'OPEN') {
          return { items: [], tracks: [], circuitOpen: true };
        }
        if (type === 'albums') return { items: await searchAlbumsDirect(q, limit) };
        if (type === 'playlists') return { items: await searchPlaylistsDirect(q, limit) };
        if (type === 'artists') return { items: await searchArtistsDirect(q, limit) };
        if (type === 'album' && id) return (await getAlbumByIdDirect(id)) || { items: [], tracks: [] };
        if (type === 'playlist' && id) return (await getPlaylistByIdDirect(id)) || { items: [], tracks: [] };
        if (type === 'artist' && id) return (await getArtistByIdDirect(id)) || { items: [], tracks: [] };
        if (type === 'suggestions' && id) return { tracks: await getSuggestionsDirect(id, limit) };
        return { items: [], tracks: [] };
      } catch (err) {
        logEdgeError('catalog', 'directCatalog', err, { type, q, id });
        return { items: [], tracks: [] };
      }
    },
  });
}

export async function handleTracksRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const limit = validateClampedInt(url.searchParams.get('limit'), {
    field: 'limit',
    min: 1,
    max: 35,
    fallback: 15,
  });
  const offset = validateClampedInt(url.searchParams.get('offset'), {
    field: 'offset',
    min: 0,
    max: 500,
    fallback: 0,
  });
  const tag =
    validateTextParam(url.searchParams.get('tag') ?? 'all', {
      field: 'tag',
      maxLen: 40,
    }).toLowerCase() || 'all';
  const languageParam = validateTextParam(url.searchParams.get('language'), {
    field: 'language',
    maxLen: 40,
  }).toLowerCase();
  const config = getCacheConfig(env);

  return serveCachedGet({
    req,
    env,
    waitUntil,
    endpoint: 'tracks',
    params: { tag, language: languageParam || undefined, limit, offset },
    baseTtlSec: config.ttlTracksSec,
    queryHint: `${tag} ${languageParam}`.trim(),
    tags: ['tracks', `tracks:${tag}`, ...(languageParam ? [`tracks:${languageParam}`] : [])],
    shouldCache: (p: any) => Boolean(p && Array.isArray(p.tracks) && p.tracks.length > 0 && !p.degradedFallback),
    fetcher: async () => {
      if (tag === 'trending' || tag === 'new-releases' || tag === 'new_releases') {
        if (jiosaavnCircuitBreaker.getState() !== 'OPEN') {
          try {
            const lang = languageParam || 'hindi';
            const query = tag === 'trending' ? `trending ${lang}` : `new releases ${lang}`;
            const rawTracks = await searchSongsDirect(query, limit);
            if (rawTracks.length > 0) {
              return {
                tracks: rawTracks.slice(0, limit).map(({ language: _lg, ...rest }) => rest),
                provider: 'jiosaavn-direct',
                hasJamendoKey: Boolean(getEnv(env, 'JAMENDO_CLIENT_ID')),
              };
            }
          } catch (err) {
            logEdgeError('tracks', 'directTrending', err, { tag, languageParam });
          }
        }
        const fallback = await getCatalogTracks({
          jamendoClientId: getEnv(env, 'JAMENDO_CLIENT_ID'),
          limit,
          offset,
          tag: 'all',
        });
        return { ...fallback, degradedFallback: true };
      }

      return getCatalogTracks({
        jamendoClientId: getEnv(env, 'JAMENDO_CLIENT_ID'),
        limit,
        offset,
        tag,
      });
    },
  });
}

export async function handleLyricsRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const title = validateTextParam(url.searchParams.get('title'), {
    field: 'title',
    required: true,
    maxLen: 160,
  });
  const artist = validateTextParam(url.searchParams.get('artist'), {
    field: 'artist',
    maxLen: 160,
  });

  const config = getCacheConfig(env);
  return serveCachedGet({
    req,
    env,
    waitUntil,
    endpoint: 'lyrics',
    params: { title, artist: artist || undefined },
    baseTtlSec: config.ttlLyricsSec,
    queryHint: `${title} ${artist}`.trim(),
    tags: ['lyrics', `lyrics:${title.trim().toLowerCase()}`],
    shouldCache: () => true,
    getTtlOverrideSec: (p: any, defaultTtl) => (p?.syncedLyrics || p?.plainLyrics ? defaultTtl : 120),
    fetcher: () => fetchSyncedLyrics(title, artist),
  });
}

export async function handleCanvasRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const trackId = validateSafeIdParam(url.searchParams.get('trackId') || url.searchParams.get('id'), {
    field: 'trackId',
    maxLen: 80,
  });
  const title = validateTextParam(url.searchParams.get('title'), {
    field: 'title',
    maxLen: 160,
  });
  const artist = validateTextParam(url.searchParams.get('artist'), {
    field: 'artist',
    maxLen: 160,
  });
  const tv = validateTextParam(url.searchParams.get('tv'), {
    field: 'tv',
    maxLen: 500,
  });
  if (tv && !/^https:\/\//i.test(tv)) {
    return jsonResponse({ error: 'Parameter "tv" must be an https URL.' }, 400);
  }
  const config = getCacheConfig(env);

  try {
    return await serveCachedGet({
      req,
      env,
      waitUntil,
      endpoint: 'canvas',
      params: {
        trackId: trackId || undefined,
        title: title || undefined,
        artist: artist || undefined,
        tv: tv || undefined,
      },
      baseTtlSec: config.ttlCanvasSec,
      queryHint: `${title} ${artist}`.trim(),
      tags: ['canvas', ...(trackId ? [`canvas:${trackId}`] : [])],
      // Never cache negative { canvasUrl: null } misses in L1/L2 edge caches
      shouldCache: (p: any) => Boolean(p?.canvasUrl && typeof p.canvasUrl === 'string'),
      fetcher: async () =>
        Promise.race([
          resolveCanvasVideo({
            trackId,
            title,
            artist,
            trackViewUrl: tv || undefined,
            canvasApiBase: getEnv(env, 'CANVAS_API_BASE'),
          }),
          new Promise<{ canvasUrl: null; source: null }>((resolve) =>
            setTimeout(() => resolve({ canvasUrl: null, source: null }), 4800)
          ),
        ]),
    });
  } catch (err) {
    logEdgeError('canvas', 'handleCanvasRequest', err, { trackId, title });
    return jsonResponse({ canvasUrl: null, source: null }, 200);
  }
}

export async function handleRecommendationsRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  try {
    const url = new URL(req.url);
    const body = req.method === 'POST' ? await readBoundedJsonBody(req, 32_768) : {};

    const parseCsv = (val: string | null): string[] =>
      val
        ? val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 30)
        : [];

    const limit = validateClampedInt(body?.limit ?? url.searchParams.get('limit'), {
      field: 'limit',
      min: 1,
      max: 35,
      fallback: 12,
    });
    const effectiveLimit = Math.min(limit, 25);
    const snapshotComputeLimit = Math.max(effectiveLimit, 18);
    const forceFresh =
      body?.forceFresh === true ||
      url.searchParams.get('force') === '1' ||
      url.searchParams.get('refresh') === '1';

    const userId = validateSafeIdParam(
      body?.userId || body?.user_id || url.searchParams.get('userId'),
      { field: 'userId', maxLen: 80 }
    );
    const recentIds =
      body?.recentIds !== undefined
        ? validateStringArray(body.recentIds, 'recentIds', 30, 80)
        : parseCsv(url.searchParams.get('recentIds'));
    const recentTitles =
      body?.recentTitles !== undefined
        ? validateStringArray(body.recentTitles, 'recentTitles', 30, 120)
        : parseCsv(url.searchParams.get('recentTitles'));

    const recoInput = {
      trackId: validateSafeIdParam(
        body?.trackId || body?.id || url.searchParams.get('trackId') || url.searchParams.get('id'),
        { field: 'trackId', maxLen: 80 }
      ),
      title: validateTextParam(body?.title || url.searchParams.get('title'), {
        field: 'title',
        maxLen: 160,
      }),
      artist: validateTextParam(body?.artist || url.searchParams.get('artist'), {
        field: 'artist',
        maxLen: 160,
      }),
      album: validateTextParam(body?.album || url.searchParams.get('album'), {
        field: 'album',
        maxLen: 160,
      }),
      year: validateTextParam(body?.year || url.searchParams.get('year'), {
        field: 'year',
        maxLen: 16,
      }),
      language: validateTextParam(body?.language || url.searchParams.get('language'), {
        field: 'language',
        maxLen: 40,
      }),
      genre: validateTextParam(body?.genre || url.searchParams.get('genre'), {
        field: 'genre',
        maxLen: 40,
      }),
      mood: validateTextParam(body?.mood || url.searchParams.get('mood'), {
        field: 'mood',
        maxLen: 40,
      }),
      localHour:
        body?.localHour !== undefined
          ? Number(body.localHour)
          : url.searchParams.get('localHour') !== null
          ? Number(url.searchParams.get('localHour'))
          : undefined,
      recentIds,
      recentTitles,
      likeCountsByArtist:
        body?.likeCountsByArtist && typeof body.likeCountsByArtist === 'object'
          ? body.likeCountsByArtist
          : {},
      skipCountsByArtist:
        body?.skipCountsByArtist && typeof body.skipCountsByArtist === 'object'
          ? body.skipCountsByArtist
          : {},
      channelBandit:
        body?.channelBandit && typeof body.channelBandit === 'object'
          ? body.channelBandit
          : undefined,
      trackAffinityById:
        body?.trackAffinityById && typeof body.trackAffinityById === 'object'
          ? body.trackAffinityById
          : undefined,
      moodAffinityByName:
        body?.moodAffinityByName && typeof body.moodAffinityByName === 'object'
          ? body.moodAffinityByName
          : undefined,
      moodTransitions:
        body?.moodTransitions && typeof body.moodTransitions === 'object'
          ? body.moodTransitions
          : undefined,
      recentMoods:
        body?.recentMoods !== undefined
          ? validateStringArray(body.recentMoods, 'recentMoods', 12, 40)
          : parseCsv(url.searchParams.get('recentMoods')),
      likedGenres:
        body?.likedGenres !== undefined
          ? validateStringArray(body.likedGenres, 'likedGenres', 30, 40)
          : parseCsv(url.searchParams.get('likedGenres')),
      likedArtists:
        body?.likedArtists !== undefined
          ? validateStringArray(body.likedArtists, 'likedArtists', 30, 80)
          : parseCsv(url.searchParams.get('likedArtists')),
      followedArtists:
        body?.followedArtists !== undefined
          ? validateStringArray(body.followedArtists, 'followedArtists', 30, 80)
          : parseCsv(url.searchParams.get('followedArtists')),
      preferredLanguages:
        body?.preferredLanguages !== undefined
          ? validateStringArray(body.preferredLanguages, 'preferredLanguages', 30, 40)
          : parseCsv(url.searchParams.get('preferredLanguages')),
      preferredMoods:
        body?.preferredMoods !== undefined
          ? validateStringArray(body.preferredMoods, 'preferredMoods', 30, 40)
          : parseCsv(url.searchParams.get('preferredMoods')),
      strictArtist: validateTextParam(
        body?.strictArtist || url.searchParams.get('strictArtist'),
        { field: 'strictArtist', maxLen: 120 }
      ),
      limit: snapshotComputeLimit,
    };

    const db = env?.RECO_DB;
    const tasteSignature = computeTasteSignature(recoInput);
    const target = buildRecoSnapshotTarget({
      userId,
      trackId: recoInput.trackId,
      strictArtist: recoInput.strictArtist,
      language: recoInput.language,
      preferredLanguages: recoInput.preferredLanguages,
      tasteSignature,
    });

    const computeAndPersistSnapshot = async (): Promise<{
      payload: RecoSnapshotPayload;
      d1State: string;
    }> => {
      // Compute rich 18-track pool with user's taste without stripping every current session song too aggressively
      const computed = (await generateRecommendations({
        ...recoInput,
        recentIds: target.mode === 'home' ? [] : recentIds,
        recentTitles: target.mode === 'home' ? [] : recentTitles,
        limit: snapshotComputeLimit,
      })) as unknown as RecoSnapshotPayload;

      let d1State = isValidD1Binding(db) ? 'skipped-empty' : db ? 'invalid-binding' : 'no-binding';
      if (Array.isArray(computed?.tracks) && computed.tracks.length > 0) {
        const res = await upsertRecoSnapshot(
          db,
          {
            cacheKey: target.cacheKey,
            sharedSigKey: target.sharedSigKey,
            userId: target.userId,
            mode: target.mode,
            tasteSignature,
            payload: computed,
          },
          Date.now(),
          (task) => scheduleBackground(waitUntil, task)
        );
        d1State = res.d1State;
      }
      return { payload: computed, d1State };
    };

    if (!forceFresh) {
      const hit = await lookupRecoSnapshot(db, {
        cacheKey: target.cacheKey,
        sharedSigKey: target.sharedSigKey,
        mode: target.mode,
        tasteSignature,
      });

      if (hit) {
        if (hit.shouldBackgroundRefresh) {
          scheduleBackground(
            waitUntil,
            sharedSingleflight.run(`d1-swr:${target.cacheKey}`, computeAndPersistSnapshot)
          );
        }
        const filteredTracks = filterSnapshotTracks(
          hit.payload.tracks,
          recentIds,
          recentTitles,
          effectiveLimit
        );
        return jsonResponse(
          {
            tracks: filteredTracks,
            meta: hit.payload.meta || null,
          },
          200,
          {
            'X-Cache': hit.shouldBackgroundRefresh ? 'STALE' : 'HIT',
            'X-Cache-Status': hit.shouldBackgroundRefresh
              ? 'REVALIDATING'
              : hit.source === 'd1-snapshot'
              ? 'L2-HIT'
              : 'L1-HIT',
            'X-Reco-Source': hit.source,
            'X-Reco-D1': hit.source === 'd1-snapshot' ? 'hit' : isValidD1Binding(db) ? 'l1-warm' : 'no-binding',
            'X-Circuit-Breaker': jiosaavnCircuitBreaker.getState(),
            'Cache-Control': 'no-store',
          }
        );
      }
    }

    const sf = await sharedSingleflight.do(
      `${forceFresh ? 'fresh:' : ''}d1:${target.cacheKey}`,
      computeAndPersistSnapshot
    );
    const tracks = filterSnapshotTracks(sf.value?.payload?.tracks || [], recentIds, recentTitles, effectiveLimit);
    return jsonResponse(
      {
        tracks,
        meta: sf.value?.payload?.meta || null,
      },
      200,
      {
        'X-Cache': 'MISS',
        'X-Cache-Status': forceFresh ? 'BYPASS' : 'MISS',
        'X-Reco-Source': sf.value?.d1State === 'written' ? 'live-to-d1' : 'live-engine',
        'X-Reco-D1': sf.value?.d1State || 'unknown',
        'X-Cache-Singleflight': sf.coalesced ? 'COALESCED' : 'LEADER',
        'X-Circuit-Breaker': jiosaavnCircuitBreaker.getState(),
        'Cache-Control': 'no-store',
      }
    );
  } catch (err) {
    if (err instanceof RequestValidationError) throw err;
    logEdgeError('recommendations', 'handleRecommendationsRequest', err);
    return jsonResponse({ tracks: [], meta: null }, 200);
  }
}

export async function handleStreamRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'GET' && req.method !== 'HEAD') return jsonResponse({ error: 'Method Not Allowed' }, 405);

  const reqUrl = new URL(req.url);
  const rawUrl = reqUrl.searchParams.get('url') || undefined;
  const extraHosts = getEnv(env, 'ALLOWED_AUDIO_HOSTS');
  if (!rawUrl || !isAllowedAudioHost(rawUrl, extraHosts)) {
    return jsonResponse({ error: 'Invalid or disallowed audio stream URL.' }, 400);
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Referer: 'https://www.jiosaavn.com/',
    Accept: '*/*',
  };
  const rangeHeader = req.headers.get('range');
  if (rangeHeader) upstreamHeaders['Range'] = rangeHeader;

  try {
    let upstreamRes = await fetch(rawUrl, {
      method: req.method,
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: req.signal,
    });

    let probedTotalLength: string | null = null;
    if (
      req.method === 'HEAD' &&
      ((!upstreamRes.ok && upstreamRes.status !== 206) || !upstreamRes.headers.get('content-length'))
    ) {
      const probeRes = await fetch(rawUrl, {
        method: 'GET',
        headers: { ...upstreamHeaders, Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: req.signal,
      });
      if (probeRes.ok || probeRes.status === 206) {
        const cr = probeRes.headers.get('content-range');
        if (cr && cr.includes('/')) {
          const total = cr.split('/')[1]?.trim();
          if (total && total !== '*') probedTotalLength = total;
        }
        if (!probedTotalLength) probedTotalLength = probeRes.headers.get('content-length');
        await probeRes.body?.cancel().catch(() => {});
        upstreamRes = probeRes;
      }
    }

    if (upstreamRes.status === 416) {
      return new Response(null, {
        status: 416,
        headers: { ...CORS_HEADERS, 'Content-Range': upstreamRes.headers.get('content-range') || 'bytes */*' },
      });
    }
    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return jsonResponse({ error: `Upstream audio status ${upstreamRes.status}` }, 502);
    }
    if (upstreamRes.url && !isAllowedAudioHost(upstreamRes.url, extraHosts)) {
      return jsonResponse({ error: 'Redirected host is not allowed.' }, 403);
    }

    const headers = new Headers(CORS_HEADERS);
    headers.set('Content-Type', upstreamRes.headers.get('content-type') || 'audio/mp4');
    headers.set('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
    headers.set('Cache-Control', 'public, max-age=300');
    const contentLength =
      req.method === 'HEAD' && probedTotalLength ? probedTotalLength : upstreamRes.headers.get('content-length');
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentLength) headers.set('Content-Length', contentLength);
    if (req.method !== 'HEAD' && contentRange) headers.set('Content-Range', contentRange);

    return new Response(req.method === 'HEAD' ? null : upstreamRes.body, {
      status: req.method === 'HEAD' ? 200 : upstreamRes.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return new Response(null, { status: 499, headers: CORS_HEADERS });
    return jsonResponse({ error: 'Audio stream failed', details: err?.message }, 502);
  }
}

export async function handlePinterestRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  try {
    const url = new URL(req.url);
    const rawBoard = url.searchParams.get('boardUrl');
    const boardUrl = rawBoard
      ? validateTextParam(rawBoard, { field: 'boardUrl', maxLen: 240 })
      : getEnv(env, 'PINTEREST_BOARD_URL') || undefined;
    const images = await fetchPinterestBoardImages(boardUrl);
    return jsonResponse({ images, count: images.length });
  } catch (e: any) {
    if (e instanceof RequestValidationError) throw e;
    logEdgeError('pinterest-board', 'handlePinterestRequest', e);
    return jsonResponse({ error: e?.message || 'Failed', images: [] }, 500);
  }
}

export async function handleMoodPlaylistRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  const allowedOrigin = getAllowedMoodOrigin(req, env);
  if (req.method === 'OPTIONS') {
    if (!allowedOrigin) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_HEADERS,
        'Access-Control-Allow-Origin': allowedOrigin,
        Vary: 'Origin',
      },
    });
  }
  if (req.method !== 'POST') return jsonResponse({ error: 'Method Not Allowed' }, 405);

  const authHeader = (req.headers.get('authorization') || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const config = getCacheConfig(env);
  const adminTokenHeader = (req.headers.get('x-admin-token') || '').trim();
  const isAdminBypass = Boolean(
    config.adminToken &&
      (constantTimeEqual(adminTokenHeader, config.adminToken) ||
        constantTimeEqual(bearer, config.adminToken))
  );

  // Reject untrusted origins before reading body or invoking Supabase/Gemini
  if (!allowedOrigin && !isAdminBypass) {
    return jsonResponse({ error: 'Origin not allowed for mood playlist generation' }, 403);
  }

  // Enforce bounded JSON payload size (413) before upstream auth/AI calls
  const body = await readBoundedJsonBody(req, 2048);

  let verifiedUser = { ok: false, email: '', id: '' };
  if (bearer && !isAdminBypass) {
    verifiedUser = await verifySupabaseJwtUser(bearer, env);
    if (!verifiedUser.ok) {
      return jsonResponse({ error: 'Invalid authentication token' }, 401);
    }
  }

  const requireAuth = getEnv(env, 'MOOD_PLAYLIST_REQUIRE_AUTH') !== 'false';
  if (requireAuth && !verifiedUser.ok && !isAdminBypass) {
    return jsonResponse({ error: 'Sign in required to generate AI mood playlists' }, 401);
  }

  if (!isAdminBypass && !checkMoodPlaylistRateLimit(req, verifiedUser.id || undefined)) {
    return jsonResponse(
      { error: 'Too many mood requests. Please wait a moment.' },
      429,
      { 'Retry-After': '300' }
    );
  }

  const mood = validateTextParam(body?.mood, { field: 'mood', required: true, maxLen: 40 });
  const place = validateTextParam(body?.place, { field: 'place', maxLen: 80 });

  try {
    const result = await generateMoodPlaylist(
      mood,
      place || undefined,
      getEnv(env, 'GEMINI_API_KEY'),
      getEnv(env, 'YOUTUBE_API_KEY')
    );
    return jsonResponse(result, 200, {
      ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin, Vary: 'Origin' } : {}),
      'Cache-Control': 'no-store',
    });
  } catch (e: any) {
    logEdgeError('mood-playlist', 'handleMoodPlaylistRequest', e, { mood });
    const msg = e?.message || 'Failed to generate mood playlist';
    const status = msg.includes('Server misconfiguration') || msg.includes('Missing mood') ? 400 : 500;
    return jsonResponse({ error: msg }, status);
  }
}

export async function handleHealthRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }
  const startedAt = Date.now();
  const url = new URL(req.url);
  const deep = url.searchParams.get('deep') === '1';
  const db = env?.RECO_DB;
  const d1Bound = isValidD1Binding(db);
  const breakerStats = jiosaavnCircuitBreaker.getStats();
  const stats = serverLruCache.getStats();
  const config = getCacheConfig(env);

  let deepChecks: Record<string, unknown> | undefined;
  if (deep && req.method === 'GET') {
    const [d1Probe, jioProbe] = await Promise.allSettled([
      d1Bound
        ? (async () => {
            const t0 = Date.now();
            await db!.prepare('SELECT 1 AS ok').first();
            return { ok: true, latencyMs: Date.now() - t0 };
          })()
        : Promise.resolve({ ok: false, reason: 'unbound' }),
      (async () => {
        const t0 = Date.now();
        const data = await fetchJioSaavnSongDetailsDirect<any>('WsHtbZuu', 2500);
        return {
          ok: Boolean(data),
          latencyMs: Date.now() - t0,
          circuitState: jiosaavnCircuitBreaker.getState(),
        };
      })(),
    ]);
    deepChecks = {
      d1: d1Probe.status === 'fulfilled' ? d1Probe.value : { ok: false },
      jiosaavn: jioProbe.status === 'fulfilled' ? jioProbe.value : { ok: false },
    };
  }

  const body = {
    status: breakerStats.state === 'OPEN' ? 'degraded' : 'ok',
    timestamp: new Date().toISOString(),
    runtime: typeof (globalThis as any).WebSocketPair !== 'undefined' ? 'cloudflare-edge' : 'node',
    latencyMs: Math.max(0, Date.now() - startedAt),
    d1Bound,
    services: {
      d1: d1Bound ? 'bound' : 'unbound',
      jiosaavn: breakerStats.state.toLowerCase(),
      cache: config.enabled ? 'enabled' : 'disabled',
    },
    circuitBreaker: breakerStats,
    cacheStats: {
      size: stats.size,
      maxEntries: stats.maxEntries,
      hitRate: stats.hitRate,
      hits: stats.hits,
      l2Hits: stats.l2Hits,
      staleHits: stats.staleHits,
      misses: stats.misses,
    },
    ...(deepChecks ? { deepChecks } : {}),
  };

  if (req.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' },
    });
  }
  return jsonResponse(body, 200, { 'Cache-Control': 'no-store' });
}

export async function handleCacheStatsRequest(
  req: Request,
  env: EdgeEnv = {}
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const auth = await verifyAdminRequest(req, env);
  if (!auth.ok) {
    return jsonResponse(
      { error: auth.reason },
      auth.status,
      auth.status === 429 ? { 'Retry-After': '60' } : undefined
    );
  }

  const config = getCacheConfig(env);
  return jsonResponse(
    {
      cacheEnabled: config.enabled,
      authVia: auth.via,
      stats: serverLruCache.getStats(),
      singleflight: sharedSingleflight.getStats(),
      circuitBreaker: jiosaavnCircuitBreaker.getStats(),
      config: {
        ttlSearchSec: config.ttlSearchSec,
        ttlResolveSec: config.ttlResolveSec,
        ttlCatalogSec: config.ttlCatalogSec,
        ttlTracksSec: config.ttlTracksSec,
        ttlLyricsSec: config.ttlLyricsSec,
        ttlCanvasSec: config.ttlCanvasSec,
      },
    },
    200,
    { 'Cache-Control': 'no-store' }
  );
}

export async function handleCacheInvalidateRequest(
  req: Request,
  env: EdgeEnv = {}
): Promise<Response> {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }
  const auth = await verifyAdminRequest(req, env);
  if (!auth.ok) {
    return jsonResponse(
      { error: auth.reason },
      auth.status,
      auth.status === 429 ? { 'Retry-After': '60' } : undefined
    );
  }

  const url = new URL(req.url);
  const tagsParam = url.searchParams.get('tags') || '';
  let tags: string[] = tagsParam
    ? tagsParam
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];

  if (req.method === 'POST') {
    try {
      const body: any = await req.json();
      if (Array.isArray(body?.tags)) {
        tags.push(...body.tags.map((t: unknown) => String(t).trim()).filter(Boolean));
      } else if (typeof body?.tags === 'string') {
        tags.push(
          ...body.tags
            .split(',')
            .map((t: string) => t.trim())
            .filter(Boolean)
        );
      }
    } catch {
      // Optional JSON body
    }
  }

  tags = Array.from(new Set(tags));
  if (tags.length === 0) tags = ['*'];

  const { removedKeys } = serverLruCache.invalidateByTags(tags);
  const edgePurged = await purgeEdgeCacheByTags(tags);
  return jsonResponse(
    {
      ok: true,
      tags,
      invalidated: removedKeys.length,
      removedKeys,
      edgePurged,
    },
    200,
    { 'Cache-Control': 'no-store' }
  );
}

export async function routeApiRequest(
  req: Request,
  env: EdgeEnv = {},
  waitUntil?: WaitUntilFn
): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname.replace(/\/+$/, '');

  const respond = (res: Response) => applyScopedCors(res, req, env);

  if (req.method === 'OPTIONS') {
    if (pathname === '/api/mood-playlist') {
      return respond(await handleMoodPlaylistRequest(req, env));
    }
    return respond(new Response(null, { status: 204, headers: CORS_HEADERS }));
  }

  try {
    if (pathname === '/api/health') return respond(await handleHealthRequest(req, env));
    if (pathname === '/api/music/cache-stats') return respond(await handleCacheStatsRequest(req, env));
    if (pathname === '/api/music/cache-invalidate') return respond(await handleCacheInvalidateRequest(req, env));

    // L7: Warm essential home shelves once per cold worker isolate (sequentially throttled via waitUntil)
    if (req.method === 'GET' && pathname.startsWith('/api/music/')) {
      warmIsolatePopularCaches(url.origin, env, waitUntil);
    }

    if (pathname === '/api/music/search') return respond(await handleSearchRequest(req, env, waitUntil));
    if (pathname === '/api/music/resolve') return respond(await handleResolveRequest(req, env, waitUntil));
    if (pathname === '/api/music/catalog') return respond(await handleCatalogRequest(req, env, waitUntil));
    if (pathname === '/api/music/tracks') return respond(await handleTracksRequest(req, env, waitUntil));
    if (pathname === '/api/music/lyrics') return respond(await handleLyricsRequest(req, env, waitUntil));
    if (pathname === '/api/music/canvas') return respond(await handleCanvasRequest(req, env, waitUntil));
    if (pathname === '/api/music/recommendations' || pathname === '/api/music/recommendationEngine') {
      return respond(await handleRecommendationsRequest(req, env, waitUntil));
    }
    if (pathname === '/api/music/stream') return respond(await handleStreamRequest(req, env));
    if (pathname === '/api/pinterest-board') return respond(await handlePinterestRequest(req, env));
    if (pathname === '/api/mood-playlist') return respond(await handleMoodPlaylistRequest(req, env));
    if (pathname === '/api/telegram-webhook') {
      return await handleTelegramWebhookRequest(req, env, {
        runDeepHealth: async (origin) => {
          const res = await handleHealthRequest(new Request(`${origin}/api/health?deep=1`, { method: 'GET' }), env);
          return res.json();
        },
        runSearchSanity: async (origin, query) => {
          const res = await handleSearchRequest(
            new Request(`${origin}/api/music/search?q=${encodeURIComponent(query)}&limit=3&page=1`, { method: 'GET' }),
            env,
            waitUntil
          );
          return res.json();
        },
        checkRateLimit: (key, maxReq, windowMs) => checkBucketRateLimit(tgWebhookBuckets, key, maxReq, windowMs),
        getEnv: (key) => getEnv(env, key),
      });
    }
    return respond(jsonResponse({ error: 'API route not found' }, 404));
  } catch (err) {
    if (err instanceof RequestValidationError) {
      return respond(
        jsonResponse(
          { error: err.message, code: err.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_REQUEST' },
          err.status
        )
      );
    }
    logEdgeError('api', pathname || 'route', err);
    return respond(jsonResponse({ error: 'Internal Server Error' }, 500));
  }
}
