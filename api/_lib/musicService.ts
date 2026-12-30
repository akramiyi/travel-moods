// api/_lib/musicService.ts
// Official music catalog, 30s preview lookup, byte-range stream validation, and LRCLIB synced lyrics.

import { serverLruCache } from '../../lib/cache.js';
import { logEdgeError } from '../../lib/validation.js';

export interface MusicCatalogTrack {
  id: string;
  youtubeId: string;
  audioUrl: string;
  rawAudioUrl: string;
  title: string;
  artist: string;
  album: string;
  year: string;
  duration: string;
  durationSeconds: number;
  coverUrl: string;
  source: 'jamendo' | 'freetouse' | 'itunes-preview';
  isPreview?: boolean;
}

const SERVICE_CACHE_PREFIX = 'tm:v1:svc:';
const CATALOG_TTL = 5 * 60 * 1000; // 5 minutes
const SEARCH_TTL = 2 * 60 * 1000; // 2 minutes

function getCachedServiceValue<T>(key: string): T | null {
  const hit = serverLruCache.getEntry(`${SERVICE_CACHE_PREFIX}${key}`);
  return hit && hit.state === 'FRESH' ? (hit.entry.value as T) : null;
}

function setCachedServiceValue(
  key: string,
  value: unknown,
  opts: { ttlMs: number; endpoint: string; tags: string[] }
): void {
  serverLruCache.set(`${SERVICE_CACHE_PREFIX}${key}`, value, {
    ttlMs: opts.ttlMs,
    staleTtlMs: opts.ttlMs * 2,
    endpoint: opts.endpoint,
    tags: opts.tags,
  });
}

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function wrapStreamUrl(rawUrl: string): string {
  return `/api/music/stream?url=${encodeURIComponent(rawUrl)}`;
}

const BUILTIN_AUDIO_HOSTS = [
  'jamendo.com',
  'freetouse.com',
  'audio-ssl.itunes.apple.com',
  'video-ssl.itunes.apple.com',
  'mzstatic.com',
  'saavncdn.com',
  'canvaz.scdn.co',
];

function isPrivateOrUnsafeHost(host: string): boolean {
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('[') ||
    host.includes(':')
  ) {
    return true;
  }
  // Block raw IPv4 addresses (prevents 127.0.0.1, 169.254.x, 10.x, 192.168.x, etc.)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return true;
  }
  return false;
}

function getConfiguredAudioHosts(extraHosts?: string): string[] {
  const raw =
    extraHosts ||
    (typeof process !== 'undefined' ? process.env?.ALLOWED_AUDIO_HOSTS || '' : '');
  if (!raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) =>
      entry
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^\*\./, '')
        .replace(/\/.*$/, '')
    )
    .filter((domain) => domain.length > 0 && domain.includes('.') && !isPrivateOrUnsafeHost(domain));
}

export function isAllowedAudioHost(targetUrl: string, extraHosts?: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrUnsafeHost(host)) return false;

    const allowedDomains = [...BUILTIN_AUDIO_HOSTS, ...getConfiguredAudioHosts(extraHosts)];
    return allowedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export async function fetchJamendoTracks(options: {
  clientId?: string;
  limit?: number;
  offset?: number;
  query?: string;
  tag?: string;
}): Promise<MusicCatalogTrack[]> {
  const clientId = options.clientId?.trim();
  if (!clientId) return [];

  const limit = Math.min(Math.max(options.limit || 12, 1), 30);
  const offset = Math.max(options.offset || 0, 0);

  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: String(limit),
    offset: String(offset),
    audioformat: 'mp32',
    order: options.query ? 'relevance' : 'popularity_total',
    include: 'musicinfo',
  });

  if (options.query) params.set('search', options.query);
  if (options.tag && options.tag !== 'all') params.set('fuzzytags', options.tag);

  const url = `https://api.jamendo.com/v3.0/tracks/?${params.toString()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Jamendo API error: ${res.status}`);
  }

  const json = await res.json();
  const results = Array.isArray(json?.results) ? json.results : [];

  return results
    .filter((t: any) => t?.audio)
    .map((t: any) => {
      const dur = Number(t.duration) || 0;
      return {
        id: `jamendo-${t.id}`,
        youtubeId: '',
        rawAudioUrl: t.audio,
        audioUrl: wrapStreamUrl(t.audio),
        title: t.name || 'Untitled Track',
        artist: t.artist_name || 'Jamendo Artist',
        album: t.album_name || 'Jamendo',
        year: (t.releasedate || '').slice(0, 4) || 'CC',
        duration: formatSeconds(dur),
        durationSeconds: dur,
        coverUrl: t.album_image || t.image || '/pwa-512x512.png',
        source: 'jamendo' as const,
      };
    });
}

export async function fetchFreeToUseTracks(options: {
  limit?: number;
  offset?: number;
  query?: string;
}): Promise<MusicCatalogTrack[]> {
  const limit = Math.min(Math.max(options.limit || 12, 1), 30);
  const offset = Math.max(options.offset || 0, 0);

  const endpoint = options.query
    ? `https://api.freetouse.com/v3/music/tracks/search?query=${encodeURIComponent(
        options.query
      )}&limit=${limit}&offset=${offset}&order=plays&sort=desc`
    : `https://api.freetouse.com/v3/music/tracks/all?limit=${limit}&offset=${offset}&order=plays&sort=desc`;

  const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`FreeToUse API error: ${res.status}`);
  }

  const json = await res.json();
  const list = Array.isArray(json?.data) ? json.data : [];

  return list
    .filter((t: any) => t?.files?.mp3)
    .map((t: any) => {
      const dur = Number(t.duration) || 0;
      const artistName =
        t.artists?.[0]?.[1]?.name || t.record_label || 'Free To Use Artist';
      const categoryName = t.categories?.[0]?.[1]?.name || t.genre || 'Road Trip MP3';
      return {
        id: `ftu-${t.id}`,
        youtubeId: '',
        rawAudioUrl: t.files.mp3,
        audioUrl: wrapStreamUrl(t.files.mp3),
        title: t.title || 'Untitled Track',
        artist: artistName,
        album: categoryName,
        year: (t.release_date || '').slice(0, 4) || '2026',
        duration: formatSeconds(dur),
        durationSeconds: dur,
        coverUrl:
          t.thumbnails?.md || t.thumbnails?.lg || t.thumbnails?.sm || '/pwa-512x512.png',
        source: 'freetouse' as const,
      };
    });
}

export async function getCatalogTracks(options: {
  jamendoClientId?: string;
  limit?: number;
  offset?: number;
  tag?: string;
}): Promise<{ tracks: MusicCatalogTrack[]; provider: string; hasJamendoKey: boolean }> {
  const hasJamendoKey = Boolean(options.jamendoClientId?.trim());
  const limit = Math.min(Math.max(options.limit || 12, 1), 30);
  const offset = Math.max(options.offset || 0, 0);
  const tag = options.tag?.trim().toLowerCase() || 'all';
  const cacheKey = `catalog:${hasJamendoKey ? 'j' : 'f'}:${tag}:${limit}:${offset}`;

  const cached = getCachedServiceValue<{ tracks: MusicCatalogTrack[]; provider: string; hasJamendoKey: boolean }>(cacheKey);
  if (cached) {
    return cached;
  }

  let tracks: MusicCatalogTrack[] = [];
  let provider = 'freetouse';

  if (hasJamendoKey) {
    try {
      tracks = await fetchJamendoTracks({
        clientId: options.jamendoClientId,
        limit,
        offset,
        tag,
      });
      if (tracks.length > 0) provider = 'jamendo';
    } catch (err) {
      logEdgeError('musicService', 'getCatalogTracks:jamendo', err);
    }
  }

  if (tracks.length === 0) {
    tracks = await fetchFreeToUseTracks({
      limit,
      offset,
      query: tag !== 'all' ? tag : undefined,
    });
    provider = 'freetouse';
  }

  const payload = { tracks, provider, hasJamendoKey };
  setCachedServiceValue(cacheKey, payload, { ttlMs: CATALOG_TTL, endpoint: 'service-catalog', tags: [`catalog:${tag}`] });
  return payload;
}

export async function searchCatalogTracks(options: {
  jamendoClientId?: string;
  query: string;
  limit?: number;
}): Promise<{ tracks: MusicCatalogTrack[]; provider: string; hasJamendoKey: boolean }> {
  const hasJamendoKey = Boolean(options.jamendoClientId?.trim());
  const q = options.query.trim();
  const limit = Math.min(Math.max(options.limit || 15, 1), 30);

  if (!q) {
    return getCatalogTracks({ jamendoClientId: options.jamendoClientId, limit, offset: 0 });
  }

  const cacheKey = `search:${hasJamendoKey ? 'j' : 'f'}:${q.toLowerCase()}:${limit}`;
  const cached = getCachedServiceValue<{ tracks: MusicCatalogTrack[]; provider: string; hasJamendoKey: boolean }>(cacheKey);
  if (cached) {
    return cached;
  }

  let tracks: MusicCatalogTrack[] = [];
  let provider = 'freetouse';

  if (hasJamendoKey) {
    try {
      tracks = await fetchJamendoTracks({
        clientId: options.jamendoClientId,
        query: q,
        limit,
      });
      if (tracks.length > 0) provider = 'jamendo';
    } catch (err) {
      logEdgeError('musicService', 'searchCatalogTracks:jamendo', err);
    }
  }

  if (tracks.length === 0) {
    tracks = await fetchFreeToUseTracks({ query: q, limit });
    provider = 'freetouse';
  }

  const payload = { tracks, provider, hasJamendoKey };
  setCachedServiceValue(cacheKey, payload, { ttlMs: SEARCH_TTL, endpoint: 'service-search', tags: ['search'] });
  return payload;
}

export async function resolveBackgroundAudioForTrack(options: {
  jamendoClientId?: string;
  title: string;
  artist?: string;
}): Promise<MusicCatalogTrack | null> {
  const title = options.title.trim();
  const artist = (options.artist || '').trim();
  if (!title) return null;

  const cacheKey = `resolve:${options.jamendoClientId ? 'j' : 'n'}:${title.toLowerCase()}:${artist.toLowerCase()}`;
  const cached = getCachedServiceValue<MusicCatalogTrack>(cacheKey);
  if (cached) {
    return cached;
  }

  // 1. Try Jamendo API first (full-length track if matched)
  if (options.jamendoClientId?.trim()) {
    try {
      const jamendoMatches = await fetchJamendoTracks({
        clientId: options.jamendoClientId,
        query: `${title} ${artist}`.trim(),
        limit: 1,
      });
      if (jamendoMatches.length > 0) {
        setCachedServiceValue(cacheKey, jamendoMatches[0], { ttlMs: CATALOG_TTL, endpoint: 'service-resolve', tags: ['resolve'] });
        return jamendoMatches[0];
      }
    } catch (err) {
      logEdgeError('musicService', 'resolveBackground:jamendo', err);
    }
  }

  // 2. Fallback to official iTunes Search API 30-second preview
  const cleanTitle = title.replace(/\(.*?\)|\[.*?\]|Full.*|Lyrical.*|Video.*|4K.*/gi, '').trim();
  const term = `${cleanTitle || title} ${artist}`.trim();
  const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
    term
  )}&entity=song&limit=1`;

  try {
    const res = await fetch(itunesUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const json = await res.json();
      const item = json?.results?.[0];
      if (item?.previewUrl) {
        const resolved: MusicCatalogTrack = {
          id: `itunes-${item.trackId}`,
          youtubeId: '',
          rawAudioUrl: item.previewUrl,
          audioUrl: wrapStreamUrl(item.previewUrl),
          title: item.trackName || title,
          artist: item.artistName || artist,
          album: item.collectionName || '30s Official Preview',
          year: (item.releaseDate || '').slice(0, 4) || '',
          duration: '0:30',
          durationSeconds: 30,
          coverUrl: (item.artworkUrl100 || '').replace('100x100bb', '500x500bb') || '/pwa-512x512.png',
          source: 'itunes-preview',
          isPreview: true,
        };
        setCachedServiceValue(cacheKey, resolved, { ttlMs: CATALOG_TTL, endpoint: 'service-resolve', tags: ['resolve'] });
        return resolved;
      }
    }
  } catch (err) {
    logEdgeError('musicService', 'resolveBackground:itunes', err);
  }

  return null;
}

export async function fetchSyncedLyrics(title: string, artist?: string) {
  const cleanTitle = title
    .replace(/\(.*?\)|\[.*?\]|Full Video.*|Full Audio.*|Lyrical.*|4K.*|HD.*/gi, '')
    .replace(/[❤️🎶✨]/g, '')
    .trim();
  const cleanArtist = (artist || '').split(',')[0].split('&')[0].trim();

  if (!cleanTitle) {
    return { syncedLyrics: null, plainLyrics: null };
  }

  const cacheKey = `lyrics:${cleanTitle.toLowerCase()}:${cleanArtist.toLowerCase()}`;
  const cached = getCachedServiceValue<{ trackName?: string; artistName?: string; syncedLyrics: string | null; plainLyrics: string | null }>(cacheKey);
  if (cached) {
    return cached;
  }

  // 1. Exact match via LRCLIB /api/get
  try {
    const getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(
      cleanTitle
    )}&artist_name=${encodeURIComponent(cleanArtist)}`;
    const res = await fetch(getUrl, {
      headers: { 'User-Agent': 'TravelMoods/1.0 (https://travelmoods.sbs)' },
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.syncedLyrics || data?.plainLyrics) {
        const result = {
          trackName: data.trackName || cleanTitle,
          artistName: data.artistName || cleanArtist,
          syncedLyrics: data.syncedLyrics || null,
          plainLyrics: data.plainLyrics || null,
        };
        setCachedServiceValue(cacheKey, result, { ttlMs: CATALOG_TTL, endpoint: 'service-lyrics', tags: ['lyrics'] });
        return result;
      }
    }
  } catch (err) {
    logEdgeError('musicService', 'fetchSyncedLyrics:get', err);
  }

  // 2. Fuzzy search via LRCLIB /api/search
  try {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(
      `${cleanTitle} ${cleanArtist}`.trim()
    )}`;
    const res = await fetch(searchUrl, {
      headers: { 'User-Agent': 'TravelMoods/1.0 (https://travelmoods.sbs)' },
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list) && list.length > 0) {
        const best = list.find((item: any) => item.syncedLyrics) || list[0];
        if (best?.syncedLyrics || best?.plainLyrics) {
          const result = {
            trackName: best.trackName || cleanTitle,
            artistName: best.artistName || cleanArtist,
            syncedLyrics: best.syncedLyrics || null,
            plainLyrics: best.plainLyrics || null,
          };
          setCachedServiceValue(cacheKey, result, { ttlMs: CATALOG_TTL, endpoint: 'service-lyrics', tags: ['lyrics'] });
          return result;
        }
      }
    }
  } catch (err) {
    logEdgeError('musicService', 'fetchSyncedLyrics:search', err);
  }

  return { syncedLyrics: null, plainLyrics: null };
}
