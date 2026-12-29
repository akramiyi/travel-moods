import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { resolveApiUrl } from './capacitorAudio';
import { fetchWithResilience } from './networkManager';
import { estimateUtf8Bytes, idbGet, idbSet, idbTouch } from './idbStorage';
import {
  extractMobile720UrlFromHtml,
  lookupItunesMusicVideoDetailed,
} from '../../api/_lib/canvasMatcher.js';

interface CachedCanvasEntry {
  url: string | null;
  expiry: number;
}

const MAX_CACHE_ENTRIES = 150;
const HIT_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 2 * 60 * 1000;
const MAX_BLOB_ENTRIES = 5;
const MAX_BLOB_BYTES = 28 * 1024 * 1024;
const CANVAS_MEDIA_CACHE_NAME = 'tm-canvas-media-v1';
const MAX_PERSISTENT_MEDIA_ENTRIES = 14;

const canvasMemoryCache = new Map<string, CachedCanvasEntry>();
const inFlightRequests = new Map<string, Promise<string | null>>();
const canvasBlobCache = new Map<string, string>();
const inFlightBlobRequests = new Map<string, Promise<{ src: string; isBlob: boolean }>>();
const activeBlobPins = new Map<string, number>();

async function readPersistentCanvasBlob(videoUrl: string): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(CANVAS_MEDIA_CACHE_NAME);
    const match = await cache.match(videoUrl);
    if (!match) return null;
    const rawBlob = await match.blob();
    if (rawBlob.size < 8192 || rawBlob.size > MAX_BLOB_BYTES) {
      await cache.delete(videoUrl).catch(() => {});
      return null;
    }
    return rawBlob.type === 'video/mp4' ? rawBlob : new Blob([rawBlob], { type: 'video/mp4' });
  } catch {
    return null;
  }
}

async function writePersistentCanvasBlob(videoUrl: string, mp4Blob: Blob): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(CANVAS_MEDIA_CACHE_NAME);
    await cache.put(
      videoUrl,
      new Response(mp4Blob, {
        headers: {
          'Content-Type': 'video/mp4',
          'Cache-Control': 'public, max-age=2592000',
        },
      })
    );
    const keys = await cache.keys();
    if (keys.length > MAX_PERSISTENT_MEDIA_ENTRIES) {
      const overflow = keys.length - MAX_PERSISTENT_MEDIA_ENTRIES;
      for (let i = 0; i < overflow; i++) {
        await cache.delete(keys[i]).catch(() => {});
      }
    }
  } catch {
    // Ignore storage quota or Cache API restrictions
  }
}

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
  videoUrl: string,
  options?: { delayUncachedMs?: number }
): Promise<{ src: string; isBlob: boolean }> {
  const clean = (videoUrl || '').trim();
  if (!clean) return Promise.resolve({ src: '', isBlob: false });

  const cachedBlob = getCachedCanvasBlobUrl(clean);
  if (cachedBlob) return Promise.resolve({ src: cachedBlob, isBlob: true });

  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve({ src: clean, isBlob: false });
  }

  const existing = inFlightBlobRequests.get(clean);
  if (existing) return existing;

  const task = (async (): Promise<{ src: string; isBlob: boolean }> => {
    // 1. Check persistent Cache API first (<15ms local flash hit across cold restarts, works even with Data Saver)
    const persistedBlob = await readPersistentCanvasBlob(clean);
    if (persistedBlob) {
      const blobUrl = URL.createObjectURL(persistedBlob);
      storeBlobUrl(clean, blobUrl);
      return { src: blobUrl, isBlob: true };
    }

    if (isDataSaverActive()) {
      return { src: clean, isBlob: false };
    }

    // 2. Yield briefly on uncached tracks so audio stream finishes its fast-start buffer first
    const delayMs = options?.delayUncachedMs ?? 0;
    if (delayMs > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
      const raceHit = getCachedCanvasBlobUrl(clean) || (await readPersistentCanvasBlob(clean));
      if (raceHit instanceof Blob) {
        const blobUrl = URL.createObjectURL(raceHit);
        storeBlobUrl(clean, blobUrl);
        return { src: blobUrl, isBlob: true };
      }
      if (typeof raceHit === 'string') {
        return { src: raceHit, isBlob: true };
      }
    }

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
      void writePersistentCanvasBlob(clean, mp4Blob);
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
  const idbKey = `tm_canvas_v1:${key}`;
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
    // Persistent L3+ IndexedDB lookup so Canvas URLs survive cold restarts & work offline
    try {
      const persisted = await idbGet<string | null>(idbKey);
      if (persisted && persisted.expiresAt > Date.now()) {
        setCachedUrl(key, persisted.value);
        void idbTouch(idbKey);
        return persisted.value;
      }
    } catch {
      // Ignore IDB lookup errors
    }

    let canvasUrl: string | null = null;

    // 1. Primary: backend /api/music/canvas (JioSaavn more_info + optional CANVAS_API_BASE + server iTunes)
    try {
      const res = await fetchWithResilience(url, undefined, {
        retries: 1,
        timeoutMs: 8000,
        trackLatency: false,
      });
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
    // then resolve lightweight 720w (~6MB) stream from music.apple.com before falling back to 1920w.
    if (!canvasUrl && cleanTitle) {
      const itunesHit = await lookupItunesMusicVideoDetailed(cleanTitle, cleanArtist, 4500);
      if (itunesHit) {
        let mobile720Url: string | null = null;
        if (itunesHit.trackViewUrl) {
          if (Capacitor.isNativePlatform()) {
            try {
              const nativePageRes = await CapacitorHttp.get({
                url: itunesHit.trackViewUrl,
                headers: {
                  Accept: 'text/html',
                  'User-Agent':
                    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
                },
                connectTimeout: 2800,
                readTimeout: 2800,
              });
              if (typeof nativePageRes?.data === 'string') {
                mobile720Url = extractMobile720UrlFromHtml(nativePageRes.data);
              }
            } catch {
              // Fall through cleanly
            }
          } else {
            try {
              const tvParams = new URLSearchParams();
              tvParams.set('tv', itunesHit.trackViewUrl);
              if (cleanId) tvParams.set('trackId', cleanId);
              if (cleanTitle) tvParams.set('title', cleanTitle);
              if (cleanArtist) tvParams.set('artist', cleanArtist);
              const tvRes = await fetchWithResilience(
                resolveApiUrl(`/api/music/canvas?${tvParams.toString()}`),
                undefined,
                { retries: 1, timeoutMs: 4000, trackLatency: false }
              );
              if (tvRes.ok) {
                const tvData = await tvRes.json();
                if (typeof tvData?.canvasUrl === 'string' && tvData.canvasUrl.startsWith('https://')) {
                  mobile720Url = tvData.canvasUrl;
                }
              }
            } catch {
              // Fall through cleanly
            }
          }
        }
        canvasUrl = mobile720Url || itunesHit.previewUrl;
      }
    }

    setCachedUrl(key, canvasUrl);
    const now = Date.now();
    const ttlMs = canvasUrl ? 24 * 60 * 60 * 1000 : MISS_TTL_MS;
    void idbSet({
      key: idbKey,
      value: canvasUrl,
      createdAt: now,
      expiresAt: now + ttlMs,
      staleUntil: now + ttlMs * 2,
      tags: ['canvas', ...(cleanId ? [`canvas:${cleanId}`] : [])],
      endpoint: 'canvas',
      size: estimateUtf8Bytes(canvasUrl),
      lastAccessedAt: now,
    });
    return canvasUrl;
  })()
    .catch(() => null)
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}
