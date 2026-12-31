// api/_lib/canvasService.ts
// Looping Canvas / music-video resolver with strict title+artist matching & bounded LRU TTL cache.

import {
  normalizeCanvasText,
  isValidHttpsVideoUrl,
  isValidAppleMusicVideoPageUrl,
  extractMobile720UrlFromHtml,
  lookupItunesMusicVideoDetailed,
} from './canvasMatcher.js';
import { serverLruCache } from '../../lib/cache.js';
import { sharedSingleflight } from '../../lib/singleflight.js';
import { logEdgeError } from '../../lib/validation.js';
import { fetchJioSaavnSongDetailsDirect } from './jiosaavnDirect.js';

export interface CanvasResolveResult {
  canvasUrl: string | null;
  source: string | null;
}

const HIT_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 2 * 60 * 1000;
const CANVAS_CACHE_PREFIX = 'tm:v1:svc:canvas:';

function getCached(key: string): CanvasResolveResult | undefined {
  const hit = serverLruCache.getEntry(`${CANVAS_CACHE_PREFIX}${key}`);
  if (hit && hit.state === 'FRESH') {
    return hit.entry.value as CanvasResolveResult;
  }
  return undefined;
}

function setCached(key: string, data: CanvasResolveResult) {
  const ttlMs = data.canvasUrl ? HIT_TTL_MS : MISS_TTL_MS;
  serverLruCache.set(`${CANVAS_CACHE_PREFIX}${key}`, data, {
    ttlMs,
    staleTtlMs: ttlMs * 2,
    endpoint: 'service-canvas',
    tags: ['canvas'],
  });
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
    const data = await fetchJioSaavnSongDetailsDirect<any>(id, 2200);
    if (!data) return null;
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
  } catch (err) {
    logEdgeError('canvasService', 'resolveFromJioSaavnMoreInfo', err);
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
  } catch (err) {
    logEdgeError('canvasService', 'resolveFromCanvasApiBase', err);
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
  } catch (err) {
    logEdgeError('canvasService', 'resolveMobile720FromApplePage', err);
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

  return sharedSingleflight.run(`svc:canvas:${key}`, async () => {
    const cachedAgain = getCached(key);
    if (cachedAgain) return cachedAgain;

    if (trackViewUrl) {
      const mobile720 = await resolveMobile720FromApplePage(trackViewUrl);
      if (mobile720) {
        const result = { canvasUrl: mobile720, source: 'itunes-music-video-720w' };
        setCached(key, result);
        return result;
      }
    }

    // Run JioSaavn more_info, optional Canvas API, and iTunes lookup in parallel (eliminates sequential waterfall)
    const [jioRes, customRes, itunesRes] = await Promise.all([
      trackId ? resolveFromJioSaavnMoreInfo(trackId) : Promise.resolve(null),
      canvasApiBase
        ? resolveFromCanvasApiBase(canvasApiBase, trackId, title, artist)
        : Promise.resolve(null),
      title ? lookupItunesMusicVideoDetailed(title, artist, 3000) : Promise.resolve(null),
    ]);

    if (jioRes) {
      const result = { canvasUrl: jioRes, source: 'jiosaavn-video' };
      setCached(key, result);
      return result;
    }

    if (customRes) {
      const result = { canvasUrl: customRes, source: 'canvas-api' };
      setCached(key, result);
      return result;
    }

    if (itunesRes) {
      const mobile720 = itunesRes.trackViewUrl
        ? await Promise.race([
            resolveMobile720FromApplePage(itunesRes.trackViewUrl),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1800)),
          ])
        : null;
      const result = {
        canvasUrl: mobile720 || itunesRes.previewUrl,
        source: mobile720 ? 'itunes-music-video-720w' : 'itunes-music-video',
      };
      setCached(key, result);
      return result;
    }

    // Do not poison L1 cache with transient { canvasUrl: null } misses
    return { canvasUrl: null, source: null };
  });
}
