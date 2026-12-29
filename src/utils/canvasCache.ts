import { resolveApiUrl } from './capacitorAudio';
import { lookupItunesMusicVideo } from '../../api/_lib/canvasMatcher.js';

interface CachedCanvasEntry {
  url: string | null;
  expiry: number;
}

const MAX_CACHE_ENTRIES = 150;
const HIT_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 2 * 60 * 1000;
const MAX_BLOB_ENTRIES = 5;
const MAX_BLOB_BYTES = 28 * 1024 * 1024;

const canvasMemoryCache = new Map<string, CachedCanvasEntry>();
const inFlightRequests = new Map<string, Promise<string | null>>();
const canvasBlobCache = new Map<string, string>();
const inFlightBlobRequests = new Map<string, Promise<{ src: string; isBlob: boolean }>>();
const activeBlobPins = new Map<string, number>();

export function pinCanvasBlobUrl(src: string | null | undefined): () => void {
  if (!src || !src.startsWith('blob:')) return () => {};
  activeBlobPins.set(src, (activeBlobPins.get(src) || 0) + 1);
  return () => {
    const next = (activeBlobPins.get(src) || 0) - 1;
    if (next <= 0) activeBlobPins.delete(src);
    else activeBlobPins.set(src, next);
  };
}

export function getCachedCanvasBlobUrl(videoUrl: string | null | undefined): string | null {
  if (!videoUrl) return null;
  const hit = canvasBlobCache.get(videoUrl);
  if (!hit) return null;
  canvasBlobCache.delete(videoUrl);
  canvasBlobCache.set(videoUrl, hit);
  return hit;
}

function storeBlobUrl(videoUrl: string, blobUrl: string) {
  if (canvasBlobCache.has(videoUrl)) canvasBlobCache.delete(videoUrl);
  canvasBlobCache.set(videoUrl, blobUrl);
  if (canvasBlobCache.size > MAX_BLOB_ENTRIES) {
    for (const [oldUrl, oldBlob] of canvasBlobCache.entries()) {
      if (canvasBlobCache.size <= MAX_BLOB_ENTRIES) break;
      if (oldUrl === videoUrl || (activeBlobPins.get(oldBlob) || 0) > 0) continue;
      canvasBlobCache.delete(oldUrl);
      try {
        URL.revokeObjectURL(oldBlob);
      } catch {
        // Ignore
      }
    }
  }
}

function isDataSaverActive(): boolean {
  try {
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
    return Boolean(nav?.connection?.saveData);
  } catch {
    return false;
  }
}

export function fetchCanvasBlobUrl(
  videoUrl: string
): Promise<{ src: string; isBlob: boolean }> {
  const clean = (videoUrl || '').trim();
  if (!clean) return Promise.resolve({ src: '', isBlob: false });

  const cachedBlob = getCachedCanvasBlobUrl(clean);
  if (cachedBlob) return Promise.resolve({ src: cachedBlob, isBlob: true });

  if (isDataSaverActive() || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve({ src: clean, isBlob: false });
  }

  const existing = inFlightBlobRequests.get(clean);
  if (existing) return existing;

  const task = (async (): Promise<{ src: string; isBlob: boolean }> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 90000) : null;
    try {
      const res = await fetch(clean, {
        mode: 'cors',
        credentials: 'omit',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return { src: clean, isBlob: false };
      const lenHeader = Number(res.headers.get('content-length') || 0);
      if (lenHeader > MAX_BLOB_BYTES) {
        return { src: clean, isBlob: false };
      }
      const rawBlob = await res.blob();
      if (rawBlob.size < 8192 || rawBlob.size > MAX_BLOB_BYTES) {
        return { src: clean, isBlob: false };
      }
      // Normalize video/x-m4v -> video/mp4 so Chromium hardware MediaCodec decodes natively in memory
      const mp4Blob =
        rawBlob.type === 'video/mp4' ? rawBlob : new Blob([rawBlob], { type: 'video/mp4' });
      const blobUrl = URL.createObjectURL(mp4Blob);
      storeBlobUrl(clean, blobUrl);
      return { src: blobUrl, isBlob: true };
    } catch {
      return { src: clean, isBlob: false };
    } finally {
      if (timer !== null) window.clearTimeout(timer);
      inFlightBlobRequests.delete(clean);
    }
  })();

  inFlightBlobRequests.set(clean, task);
  return task;
}

export async function warmCanvasMedia(
  trackId: string | undefined,
  title: string,
  artist: string
): Promise<void> {
  const url = await fetchCanvasCached(trackId, title, artist);
  if (!url) return;
  await fetchCanvasBlobUrl(url);
}

function getCachedUrl(key: string): string | null | undefined {
  const hit = canvasMemoryCache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiry) {
    canvasMemoryCache.delete(key);
    return undefined;
  }
  canvasMemoryCache.delete(key);
  canvasMemoryCache.set(key, hit);
  return hit.url;
}

function setCachedUrl(key: string, url: string | null) {
  const ttl = url ? HIT_TTL_MS : MISS_TTL_MS;
  if (canvasMemoryCache.has(key)) canvasMemoryCache.delete(key);
  while (canvasMemoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = canvasMemoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    canvasMemoryCache.delete(oldestKey);
  }
  canvasMemoryCache.set(key, { url, expiry: Date.now() + ttl });
}

export function fetchCanvasCached(
  trackId: string | undefined,
  title: string,
  artist: string
): Promise<string | null> {
  const cleanId = (trackId || '').trim();
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  if (!cleanId && !cleanTitle) return Promise.resolve(null);

  const key = `${cleanId}|${cleanTitle.toLowerCase()}|${cleanArtist.toLowerCase()}`;
  const cached = getCachedUrl(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const params = new URLSearchParams();
  if (cleanId) params.set('trackId', cleanId);
  if (cleanTitle) params.set('title', cleanTitle);
  if (cleanArtist) params.set('artist', cleanArtist);

  const url = resolveApiUrl(`/api/music/canvas?${params.toString()}`);

  const promise = (async (): Promise<string | null> => {
    let canvasUrl: string | null = null;

    // 1. Primary: backend /api/music/canvas (JioSaavn more_info + optional CANVAS_API_BASE + server iTunes)
    try {
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.canvasUrl === 'string' && data.canvasUrl.trim().startsWith('https://')) {
          canvasUrl = data.canvasUrl.trim();
        }
      }
    } catch {
      // Fall through cleanly to direct client fallback
    }

    // 2. Client fallback: official iTunes Music Video API (CORS Access-Control-Allow-Origin: *),
    // needed on Cloudflare Workers where Apple blocks datacenter egress IPs.
    if (!canvasUrl && cleanTitle) {
      canvasUrl = await lookupItunesMusicVideo(cleanTitle, cleanArtist, 4500);
    }

    setCachedUrl(key, canvasUrl);
    return canvasUrl;
  })()
    .catch(() => null)
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}
