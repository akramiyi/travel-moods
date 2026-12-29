// api/_lib/canvasService.ts
// Looping Canvas / music-video resolver with strict title+artist matching & bounded LRU TTL cache.

import {
  normalizeCanvasText,
  isValidHttpsVideoUrl,
  isValidAppleMusicVideoPageUrl,
  extractMobile720UrlFromHtml,
  lookupItunesMusicVideoDetailed,
} from './canvasMatcher.js';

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
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2200) : null;
  try {
    const url = `${JIOSAAVN_API}?__call=song.getDetails&pids=${encodeURIComponent(
      id
    )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
    const res = await fetch(url, {
      headers: COMMON_HEADERS,
      ...(controller ? { signal: controller.signal } : {}),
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
  } finally {
    if (timer !== null) clearTimeout(timer);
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
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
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
      ...(controller ? { signal: controller.signal } : {}),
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
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
  return null;
}

export async function resolveMobile720FromApplePage(trackViewUrl?: string): Promise<string | null> {
  const safePageUrl = isValidAppleMusicVideoPageUrl(trackViewUrl);
  if (!safePageUrl) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2400) : null;
  try {
    const res = await fetch(safePageUrl, {
      headers: {
        Accept: 'text/html',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
      },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return null;
    const html = await res.text();
    return extractMobile720UrlFromHtml(html);
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function resolveCanvasVideo(options: {
  trackId?: string;
  title?: string;
  artist?: string;
  canvasApiBase?: string;
  trackViewUrl?: string;
}): Promise<CanvasResolveResult> {
  const trackId = (options.trackId || '').trim();
  const title = (options.title || '').trim();
  const artist = (options.artist || '').trim();
  const canvasApiBase = (options.canvasApiBase || '').trim();
  const trackViewUrl = (options.trackViewUrl || '').trim();

  if (!trackId && !title && !trackViewUrl) {
    return { canvasUrl: null, source: null };
  }

  const key = `${trackId}|${normalizeCanvasText(title)}|${normalizeCanvasText(artist)}|${trackViewUrl}`;
  const cached = getCached(key);
  if (cached) return cached;

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const task = (async (): Promise<CanvasResolveResult> => {
    if (trackViewUrl) {
      const mobile720 = await resolveMobile720FromApplePage(trackViewUrl);
      if (mobile720) {
        const result = { canvasUrl: mobile720, source: 'itunes-music-video-720w' };
        setCached(key, result);
        return result;
      }
    }

    if (trackId) {
      const jioVideo = await resolveFromJioSaavnMoreInfo(trackId);
      if (jioVideo) {
        const result = { canvasUrl: jioVideo, source: 'jiosaavn-video' };
        setCached(key, result);
        return result;
      }
    }

    if (canvasApiBase) {
      const customCanvas = await resolveFromCanvasApiBase(canvasApiBase, trackId, title, artist);
      if (customCanvas) {
        const result = { canvasUrl: customCanvas, source: 'canvas-api' };
        setCached(key, result);
        return result;
      }
    }

    if (title) {
      const itunesMatch = await lookupItunesMusicVideoDetailed(title, artist, 2200);
      if (itunesMatch) {
        const mobile720 = itunesMatch.trackViewUrl
          ? await resolveMobile720FromApplePage(itunesMatch.trackViewUrl)
          : null;
        const result = {
          canvasUrl: mobile720 || itunesMatch.previewUrl,
          source: mobile720 ? 'itunes-music-video-720w' : 'itunes-music-video',
        };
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
