// api/_lib/canvasService.ts
// Looping Canvas / music-video resolver with strict title+artist matching & bounded LRU TTL cache.

import { decodeHtml } from './jiosaavnDirect.js';

const JIOSAAVN_API = 'https://www.jiosaavn.com/api.php';
const COMMON_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Referer: 'https://www.jiosaavn.com/',
  Accept: 'application/json',
};

export interface CanvasResolveResult {
  canvasUrl: string | null;
  source: string | null;
}

interface CacheEntry {
  data: CanvasResolveResult;
  expiry: number;
}

const MAX_CACHE_ENTRIES = 200;
const HIT_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 2 * 60 * 1000;

const canvasCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<CanvasResolveResult>>();

function getCached(key: string): CanvasResolveResult | undefined {
  const hit = canvasCache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiry) {
    canvasCache.delete(key);
    return undefined;
  }
  // Touch entry for LRU order
  canvasCache.delete(key);
  canvasCache.set(key, hit);
  return hit.data;
}

function setCached(key: string, data: CanvasResolveResult) {
  const ttl = data.canvasUrl ? HIT_TTL_MS : MISS_TTL_MS;
  if (canvasCache.has(key)) canvasCache.delete(key);
  while (canvasCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = canvasCache.keys().next().value;
    if (oldestKey === undefined) break;
    canvasCache.delete(oldestKey);
  }
  canvasCache.set(key, { data, expiry: Date.now() + ttl });
}

function normalizeText(value: string): string {
  return decodeHtml(value || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAudioOnlyUrl(url: string): boolean {
  return /\.(mp3|m4a|aac|ogg|opus|wav|flac)(\?|$)/i.test(url);
}

function isValidHttpsVideoUrl(url: unknown, requireVideoExt = false): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return null;
  if (isAudioOnlyUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (requireVideoExt && !/\.(mp4|m4v|webm|mov)(\?|$)/i.test(parsed.pathname)) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

async function resolveFromJioSaavnMoreInfo(trackId: string): Promise<string | null> {
  const id = trackId.trim();
  if (
    !id ||
    id === 'placeholder' ||
    id.startsWith('itunes-') ||
    id.startsWith('jam-') ||
    id.startsWith('custom-') ||
    id.startsWith('xali-')
  ) {
    return null;
  }
  try {
    const url = `${JIOSAAVN_API}?__call=song.getDetails&pids=${encodeURIComponent(
      id
    )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
    const res = await fetch(url, {
      headers: COMMON_HEADERS,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const item = Array.isArray(data?.songs) ? data.songs[0] : data?.[id];
    if (!item) return null;

    const mi = item.more_info || {};
    const rawCandidates = [
      mi.canvas_url,
      mi.canvasUrl,
      mi.video_url,
      mi.videoUrl,
      mi.video_preview,
      mi.videoPreview,
      mi.shortie,
      item.video_url,
      item.canvas_url,
    ];
    for (const cand of rawCandidates) {
      if (typeof cand === 'string') {
        const valid = isValidHttpsVideoUrl(cand, true);
        if (valid) return valid;
      } else if (cand && typeof cand === 'object') {
        const nested = isValidHttpsVideoUrl(cand.url || cand.video_url || cand.src, true);
        if (nested) return nested;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return null;
}

async function resolveFromCanvasApiBase(
  canvasApiBase: string,
  trackId: string,
  title: string,
  artist: string
): Promise<string | null> {
  const base = canvasApiBase.trim();
  if (!base) return null;
  try {
    const target = new URL(base);
    if (target.pathname === '' || target.pathname === '/') {
      target.pathname = '/canvas';
    }
    if (trackId) target.searchParams.set('trackId', trackId);
    if (title) target.searchParams.set('title', title);
    if (artist) target.searchParams.set('artist', artist);

    const res = await fetch(target.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const candidates = [
      data?.canvasUrl,
      data?.canvas_url,
      data?.videoUrl,
      data?.video_url,
      data?.url,
      data?.data?.canvasUrl,
      data?.data?.canvas_url,
      Array.isArray(data?.canvases) ? data.canvases[0]?.canvasUrl : undefined,
      Array.isArray(data?.canvases) ? data.canvases[0]?.url : undefined,
    ];
    for (const cand of candidates) {
      const valid = isValidHttpsVideoUrl(cand, false);
      if (valid) return valid;
    }
  } catch {
    // Non-fatal fallback
  }
  return null;
}

function scoreItunesVideoMatch(
  item: any,
  targetBaseTitle: string,
  targetArtists: string[]
): number {
  const candTitleRaw = String(item?.trackName || '');
  const candBaseTitle = normalizeText(candTitleRaw);
  const candArtistNorm = normalizeText(String(item?.artistName || ''));
  if (!candBaseTitle) return 0;

  let titleScore = 0;
  if (candBaseTitle === targetBaseTitle) {
    titleScore = 100;
  } else if (
    targetBaseTitle.length >= 4 &&
    (candBaseTitle.startsWith(`${targetBaseTitle} `) || targetBaseTitle.startsWith(`${candBaseTitle} `))
  ) {
    titleScore = 70;
  }
  if (titleScore === 0) return 0;

  // Reject live/remix/karaoke mismatches unless target explicitly asks for them
  const rawLower = candTitleRaw.toLowerCase();
  if (
    !targetBaseTitle.includes('mix') &&
    !targetBaseTitle.includes('remix') &&
    /\b(remix|dance mix|karaoke|instrumental|cover|tribute|slowed|8d)\b/i.test(rawLower)
  ) {
    titleScore -= 25;
  }

  let artistMatched = targetArtists.length === 0;
  if (targetArtists.length > 0 && candArtistNorm) {
    for (const art of targetArtists) {
      if (art.length >= 3 && (candArtistNorm.includes(art) || art.includes(candArtistNorm))) {
        artistMatched = true;
        titleScore += 30;
        break;
      }
    }
  }

  return artistMatched ? titleScore : 0;
}

async function resolveFromItunesMusicVideo(title: string, artist: string): Promise<string | null> {
  const cleanTitle = decodeHtml(title).trim();
  const cleanArtist = decodeHtml(artist).trim();
  const targetBaseTitle = normalizeText(cleanTitle);
  if (!targetBaseTitle) return null;

  const targetArtists = cleanArtist
    .split(/[,&/]/)
    .map((a) => normalizeText(a))
    .filter((a) => a.length >= 3 && a !== 'unknown artist' && a !== 'various artists');

  const primaryArtist = targetArtists[0] || '';
  const query = `${cleanTitle} ${primaryArtist}`.trim();

  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      query
    )}&entity=musicVideo&limit=6`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];

    let bestUrl: string | null = null;
    let bestScore = 0;

    for (const item of results) {
      const preview = isValidHttpsVideoUrl(item?.previewUrl, true);
      if (!preview) continue;
      const score = scoreItunesVideoMatch(item, targetBaseTitle, targetArtists);
      if (score >= 95 && score > bestScore) {
        bestScore = score;
        bestUrl = preview;
      }
    }
    return bestUrl;
  } catch {
    return null;
  }
}

export async function resolveCanvasVideo(options: {
  trackId?: string;
  title?: string;
  artist?: string;
  canvasApiBase?: string;
}): Promise<CanvasResolveResult> {
  const trackId = (options.trackId || '').trim();
  const title = (options.title || '').trim();
  const artist = (options.artist || '').trim();
  const canvasApiBase = (options.canvasApiBase || '').trim();

  if (!trackId && !title) {
    return { canvasUrl: null, source: null };
  }

  const key = `${trackId}|${normalizeText(title)}|${normalizeText(artist)}`;
  const cached = getCached(key);
  if (cached) return cached;

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const task = (async (): Promise<CanvasResolveResult> => {
    // 1. JioSaavn direct song details more_info video fields
    if (trackId) {
      const jioVideo = await resolveFromJioSaavnMoreInfo(trackId);
      if (jioVideo) {
        const result = { canvasUrl: jioVideo, source: 'jiosaavn-video' };
        setCached(key, result);
        return result;
      }
    }

    // 2. Configurable CANVAS_API_BASE (e.g. Spotify Canvas resolver returning canvaz.scdn.co)
    if (canvasApiBase) {
      const customCanvas = await resolveFromCanvasApiBase(canvasApiBase, trackId, title, artist);
      if (customCanvas) {
        const result = { canvasUrl: customCanvas, source: 'canvas-api' };
        setCached(key, result);
        return result;
      }
    }

    // 3. Official Apple iTunes Music Video preview fallback with strict title+artist check
    if (title) {
      const itunesVideo = await resolveFromItunesMusicVideo(title, artist);
      if (itunesVideo) {
        const result = { canvasUrl: itunesVideo, source: 'itunes-music-video' };
        setCached(key, result);
        return result;
      }
    }

    const empty = { canvasUrl: null, source: null };
    setCached(key, empty);
    return empty;
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, task);
  return task;
}
