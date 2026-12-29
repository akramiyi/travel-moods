// api/_lib/edgeHandlers.ts
// Unified Web-Standard Request -> Response handlers for Cloudflare Pages Functions, Workers, and Edge runtimes.
import {
  getCatalogTracks,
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
  getAlbumByIdDirect,
  getPlaylistByIdDirect,
  getArtistByIdDirect,
  getSuggestionsDirect,
  ALAN_WALKER_TOP_SONGS,
} from './jiosaavnDirect.js';
import { fetchPinterestBoardImages } from './pinterest.js';
import { generateMoodPlaylist } from './moodPlaylist.js';
import { resolveCanvasVideo } from './canvasService.js';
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
    'Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Cache, X-Cache-Status, X-Cache-Singleflight, X-Reco-Source, X-Reco-D1',
};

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
  const sf = await sharedSingleflight.do(cacheKey, computeAndStore);
  const { payload, ttlSec } = sf.value;
  const cached = opts.shouldCache ? opts.shouldCache(payload) : true;
  return jsonResponse(payload, 200, {
    'X-Cache': 'MISS',
    'X-Cache-Status': opts.forceRefresh ? 'BYPASS' : 'MISS',
    'X-Cache-Singleflight': sf.coalesced ? 'COALESCED' : 'LEADER',
    'Cache-Control': cached
      ? `public, max-age=${ttlSec}, stale-while-revalidate=${ttlSec}`
      : 'no-store',
  });
}

async function verifyAdminRequest(
  req: Request,
  env: EdgeEnv
): Promise<{ ok: boolean; via?: 'token' | 'supabase-jwt'; status: number; reason: string }> {
  const config = getCacheConfig(env);
  const adminTokenHeader = (req.headers.get('x-admin-token') || '').trim();
  const authHeader = (req.headers.get('authorization') || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  if (config.adminToken && (adminTokenHeader === config.adminToken || bearer === config.adminToken)) {
    return { ok: true, via: 'token', status: 200, reason: 'ok' };
  }

  if (bearer && bearer.split('.').length === 3) {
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
        const email = String(user?.email || '').trim().toLowerCase();
        if (email === ADMIN_EMAIL) {
          return { ok: true, via: 'supabase-jwt', status: 200, reason: 'ok' };
        }
        return { ok: false, status: 403, reason: 'Forbidden: admin account required' };
      }
    } catch {
      return { ok: false, status: 403, reason: 'Unable to verify admin session' };
    }
  }

  return {
    ok: false,
    status: adminTokenHeader || bearer ? 403 : 401,
    reason: adminTokenHeader || bearer ? 'Forbidden' : 'Unauthorized',
  };
}

function warmIsolatePopularCaches(origin: string, env: EdgeEnv, waitUntil?: WaitUntilFn): void {
  if (isolateWarmed) return;
  const config = getCacheConfig(env);
  if (!config.enabled) return;
  isolateWarmed = true;

  const base = origin && origin.startsWith('http') ? origin : 'https://travelmoods.sbs';
  const warmTasks = Promise.allSettled([
    handleTracksRequest(
      new Request(`${base}/api/music/tracks?tag=trending&language=hindi&limit=12`, { method: 'GET' }),
      env,
      waitUntil
    ),
    handleCatalogRequest(
      new Request(`${base}/api/music/catalog?type=albums&q=hindi%20top&limit=8`, { method: 'GET' }),
      env,
      waitUntil
    ),
    handleCatalogRequest(
      new Request(`${base}/api/music/catalog?type=artists&q=hindi%20popular&limit=8`, { method: 'GET' }),
      env,
      waitUntil
    ),
  ]);
  scheduleBackground(waitUntil, warmTasks);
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

  if (/\(from\s+["']/i.test(tr.title || '')) score += 15;
  if (tr.language === 'hindi') score += 8;
  if (/\b(lofi|lo-fi|slowed|reverb|mashup|remix|instrumental|karaoke|cover|8d|ringtone|tribute)\b/i.test(tr.title || '')) {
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
  const query = (url.searchParams.get('q') || '').trim();
  const limit = parseInt(url.searchParams.get('limit') || '15', 10) || 15;
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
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
          ((Array.isArray(p.tracks) && p.tracks.length > 0) ||
            (Array.isArray(p.artists) && p.artists.length > 0) ||
            (Array.isArray(p.albums) && p.albums.length > 0))
      ),
    fetcher: async () => {
      const customBase = getEnv(env, 'SAAVN_API_BASE') || getEnv(env, 'MUSIC_SEARCH_API_BASE');
      let tracks: any[] = [];
      let artists: any[] = [];
      let albums: any[] = [];
      let provider = 'jiosaavn-direct';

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
          const [sRes, aRes, alRes] = await Promise.all([
            timedMirrorFetch(`${cleanBase}/search/songs?query=${encodeURIComponent(query)}&page=${page}&limit=${Math.min(40, limit * 2)}`),
            page === 1
              ? timedMirrorFetch(`${cleanBase}/search/artists?query=${encodeURIComponent(query)}&limit=3`).catch(() => null)
              : Promise.resolve(null),
            page === 1
              ? timedMirrorFetch(`${cleanBase}/search/albums?query=${encodeURIComponent(query)}&limit=10`).catch(() => null)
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
        } catch {
          // Fall back to direct JioSaavn below
        }
      }

      if (tracks.length === 0) {
        try {
          const [directTracks, directArtists, directAlbums] = await Promise.all([
            searchSongsDirect(query, limit, page),
            artists.length > 0 || page > 1 ? Promise.resolve(artists) : searchArtistsDirect(query, 4),
            albums.length > 0 || page > 1 ? Promise.resolve(albums) : searchAlbumsDirect(query, 10),
          ]);
          tracks = directTracks;
          artists = directArtists;
          albums = directAlbums;

          if (page === 1 && /\btum\s+hi\b/i.test(query)) {
            const hasHindi = tracks.some((t) => t.language === 'hindi');
            if (!hasHindi) {
              const altTracks = await searchSongsDirect(query.replace(/\btum\s+hi\b/gi, 'tu hi'), 15, 1);
              if (altTracks.length > 0) tracks = [...altTracks, ...tracks];
            }
          }

          if (page === 1 && /\b(alan\s+walker|faded|on\s+my\s+way|headlights|the\s+spectre|darkside|sing\s+me\s+to\s+sleep)\b/i.test(query)) {
            tracks = [...ALAN_WALKER_TOP_SONGS, ...tracks];
          }
        } catch {
          // Ignore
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

      return {
        tracks: ranked,
        artists,
        albums: cleanAlbums,
        page,
        provider,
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
  const id = (url.searchParams.get('id') || url.searchParams.get('trackId') || '').trim();
  const title = (url.searchParams.get('title') || '').trim();
  const artist = (url.searchParams.get('artist') || '').trim();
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
          } catch {
            // Fall through to JioSaavn direct
          }
        }

        const directTrack = await resolveSongByIdDirect(id, title, artist);
        if (directTrack) {
          return { track: directTrack };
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
  const type = (url.searchParams.get('type') || '').trim().toLowerCase();
  const q = (url.searchParams.get('q') || 'top').trim();
  const id = (url.searchParams.get('id') || '').trim();
  const limit = parseInt(url.searchParams.get('limit') || '12', 10) || 12;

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
        } catch {
          // Fall back to JioSaavn direct below
        }
      }

      try {
        if (type === 'albums') return { items: await searchAlbumsDirect(q, limit) };
        if (type === 'playlists') return { items: await searchPlaylistsDirect(q, limit) };
        if (type === 'artists') return { items: await searchArtistsDirect(q, limit) };
        if (type === 'album' && id) return (await getAlbumByIdDirect(id)) || { items: [], tracks: [] };
        if (type === 'playlist' && id) return (await getPlaylistByIdDirect(id)) || { items: [], tracks: [] };
        if (type === 'artist' && id) return (await getArtistByIdDirect(id)) || { items: [], tracks: [] };
        if (type === 'suggestions' && id) return { tracks: await getSuggestionsDirect(id, limit) };
        return { items: [], tracks: [] };
      } catch {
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
  const limit = parseInt(url.searchParams.get('limit') || '15', 10) || 15;
  const offset = parseInt(url.searchParams.get('offset') || '0', 10) || 0;
  const tag = (url.searchParams.get('tag') || 'all').toLowerCase();
  const languageParam = (url.searchParams.get('language') || '').trim().toLowerCase();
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
    shouldCache: (p: any) => Boolean(p && Array.isArray(p.tracks) && p.tracks.length > 0),
    fetcher: async () => {
      if (tag === 'trending' || tag === 'new-releases' || tag === 'new_releases') {
        const lang = languageParam || 'hindi';
        const query = tag === 'trending' ? `trending ${lang}` : `new releases ${lang}`;
        const rawTracks = await searchSongsDirect(query, limit);
        return {
          tracks: rawTracks.slice(0, limit).map(({ language: _lg, ...rest }) => rest),
          provider: 'jiosaavn-direct',
          hasJamendoKey: Boolean(getEnv(env, 'JAMENDO_CLIENT_ID')),
        };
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
  const title = url.searchParams.get('title') || '';
  const artist = url.searchParams.get('artist') || '';
  if (!title.trim()) return jsonResponse({ error: 'Missing title parameter' }, 400);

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
  const trackId = (url.searchParams.get('trackId') || url.searchParams.get('id') || '').trim();
  const title = (url.searchParams.get('title') || '').trim();
  const artist = (url.searchParams.get('artist') || '').trim();
  const tv = (url.searchParams.get('tv') || '').trim();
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
      shouldCache: () => true,
      getTtlOverrideSec: (p: any, defaultTtl) => (p?.canvasUrl ? defaultTtl : 120),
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
            setTimeout(() => resolve({ canvasUrl: null, source: null }), 4500)
          ),
        ]),
    });
  } catch {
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
    let body: any = {};
    if (req.method === 'POST') {
      try {
        body = await req.json();
      } catch {
        body = {};
      }
    }

    const parseCsv = (val: string | null): string[] =>
      val
        ? val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    const limit = Math.min(Math.max(Number(body?.limit || url.searchParams.get('limit') || 12) || 12, 1), 25);
    const snapshotComputeLimit = Math.max(limit, 18);
    const forceFresh =
      body?.forceFresh === true ||
      url.searchParams.get('force') === '1' ||
      url.searchParams.get('refresh') === '1';

    const userId = String(
      body?.userId || body?.user_id || url.searchParams.get('userId') || ''
    ).trim();
    const recentIds = Array.isArray(body?.recentIds)
      ? body.recentIds
      : parseCsv(url.searchParams.get('recentIds'));
    const recentTitles = Array.isArray(body?.recentTitles)
      ? body.recentTitles
      : parseCsv(url.searchParams.get('recentTitles'));

    const recoInput = {
      trackId: String(body?.trackId || body?.id || url.searchParams.get('trackId') || url.searchParams.get('id') || ''),
      title: String(body?.title || url.searchParams.get('title') || ''),
      artist: String(body?.artist || url.searchParams.get('artist') || ''),
      album: String(body?.album || url.searchParams.get('album') || ''),
      year: String(body?.year || url.searchParams.get('year') || ''),
      language: String(body?.language || url.searchParams.get('language') || ''),
      genre: String(body?.genre || url.searchParams.get('genre') || ''),
      mood: String(body?.mood || url.searchParams.get('mood') || ''),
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
      likedGenres: Array.isArray(body?.likedGenres) ? body.likedGenres : parseCsv(url.searchParams.get('likedGenres')),
      likedArtists: Array.isArray(body?.likedArtists) ? body.likedArtists : parseCsv(url.searchParams.get('likedArtists')),
      followedArtists: Array.isArray(body?.followedArtists)
        ? body.followedArtists
        : parseCsv(url.searchParams.get('followedArtists')),
      preferredLanguages: Array.isArray(body?.preferredLanguages)
        ? body.preferredLanguages
        : parseCsv(url.searchParams.get('preferredLanguages')),
      preferredMoods: Array.isArray(body?.preferredMoods)
        ? body.preferredMoods
        : parseCsv(url.searchParams.get('preferredMoods')),
      strictArtist: String(body?.strictArtist || url.searchParams.get('strictArtist') || ''),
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
        const res = await upsertRecoSnapshot(db, {
          cacheKey: target.cacheKey,
          sharedSigKey: target.sharedSigKey,
          userId: target.userId,
          mode: target.mode,
          tasteSignature,
          payload: computed,
        });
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
          limit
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
            'Cache-Control': 'no-store',
          }
        );
      }
    }

    const sf = await sharedSingleflight.do(
      `${forceFresh ? 'fresh:' : ''}d1:${target.cacheKey}`,
      computeAndPersistSnapshot
    );
    const tracks = filterSnapshotTracks(sf.value?.payload?.tracks || [], recentIds, recentTitles, limit);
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
        'Cache-Control': 'no-store',
      }
    );
  } catch {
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
    const boardUrl = url.searchParams.get('boardUrl') || getEnv(env, 'PINTEREST_BOARD_URL') || undefined;
    const images = await fetchPinterestBoardImages(boardUrl);
    return jsonResponse({ images, count: images.length });
  } catch (e: any) {
    return jsonResponse({ error: e?.message || 'Failed', images: [] }, 500);
  }
}

export async function handleMoodPlaylistRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  try {
    const body: any = await req.json();
    const result = await generateMoodPlaylist(
      body?.mood,
      body?.place,
      getEnv(env, 'GEMINI_API_KEY'),
      getEnv(env, 'YOUTUBE_API_KEY')
    );
    return jsonResponse(result);
  } catch (e: any) {
    const msg = e?.message || 'Failed to generate mood playlist';
    const status = msg.includes('Server misconfiguration') || msg.includes('Missing mood') ? 400 : 500;
    return jsonResponse({ error: msg }, status);
  }
}

export async function handleCacheStatsRequest(
  req: Request,
  env: EdgeEnv = {}
): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const auth = await verifyAdminRequest(req, env);
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);

  const config = getCacheConfig(env);
  return jsonResponse(
    {
      cacheEnabled: config.enabled,
      authVia: auth.via,
      stats: serverLruCache.getStats(),
      singleflight: sharedSingleflight.getStats(),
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
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);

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
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  const url = new URL(req.url);
  const pathname = url.pathname.replace(/\/+$/, '');

  if (pathname === '/api/music/cache-stats') return handleCacheStatsRequest(req, env);
  if (pathname === '/api/music/cache-invalidate') return handleCacheInvalidateRequest(req, env);

  // L7: Warm essential home shelves once per cold worker isolate (non-blocking via waitUntil)
  if (req.method === 'GET' && pathname.startsWith('/api/music/')) {
    warmIsolatePopularCaches(url.origin, env, waitUntil);
  }

  if (pathname === '/api/music/search') return handleSearchRequest(req, env, waitUntil);
  if (pathname === '/api/music/resolve') return handleResolveRequest(req, env, waitUntil);
  if (pathname === '/api/music/catalog') return handleCatalogRequest(req, env, waitUntil);
  if (pathname === '/api/music/tracks') return handleTracksRequest(req, env, waitUntil);
  if (pathname === '/api/music/lyrics') return handleLyricsRequest(req, env, waitUntil);
  if (pathname === '/api/music/canvas') return handleCanvasRequest(req, env, waitUntil);
  if (pathname === '/api/music/recommendations' || pathname === '/api/music/recommendationEngine') {
    return handleRecommendationsRequest(req, env, waitUntil);
  }
  if (pathname === '/api/music/stream') return handleStreamRequest(req, env);
  if (pathname === '/api/pinterest-board') return handlePinterestRequest(req, env);
  if (pathname === '/api/mood-playlist') return handleMoodPlaylistRequest(req, env);
  return jsonResponse({ error: 'API route not found' }, 404);
}
