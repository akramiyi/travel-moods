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

const activeRemoteStreams = new Map<string, number>();

export function beginCanvasStreamLease(videoUrl: string | null | undefined): () => void {
  const clean = (videoUrl || '').trim();
  if (!clean) return () => {};
  activeRemoteStreams.set(clean, (activeRemoteStreams.get(clean) || 0) + 1);
  return () => {
    const next = (activeRemoteStreams.get(clean) || 0) - 1;
    if (next <= 0) activeRemoteStreams.delete(clean);
    else activeRemoteStreams.set(clean, next);
  };
}

export function hasActiveCanvasStream(): boolean {
  return activeRemoteStreams.size > 0;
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

export async function readPersistentCanvasBlobUrl(
  videoUrl: string | null | undefined
): Promise<string | null> {
  const clean = (videoUrl || '').trim();
  if (!clean) return null;
  const memHit = getCachedCanvasBlobUrl(clean);
  if (memHit) return memHit;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const persistedBlob = await readPersistentCanvasBlob(clean);
  if (!persistedBlob) return null;
  const blobUrl = URL.createObjectURL(persistedBlob);
  storeBlobUrl(clean, blobUrl);
  return blobUrl;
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
  options?: { delayUncachedMs?: number; allowWhileStreaming?: boolean }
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

    if (hasActiveCanvasStream() && !options?.allowWhileStreaming) {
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
      if (hasActiveCanvasStream() && !options?.allowWhileStreaming) {
        return { src: clean, isBlob: false };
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
  artist: string,
  options?: { urlOnly?: boolean; delayUncachedMs?: number }
): Promise<void> {
  const url = await fetchCanvasCached(trackId, title, artist);
  if (!url || options?.urlOnly) return;
  await fetchCanvasBlobUrl(url, { delayUncachedMs: options?.delayUncachedMs ?? 4500 });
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

function buildCanvasCacheKey(trackId: string | undefined, title: string, artist: string): string {
  const cleanId = (trackId || '').trim();
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  return `${cleanId}|${cleanTitle.toLowerCase()}|${cleanArtist.toLowerCase()}`;
}

export function getCachedCanvasUrlSync(
  trackId: string | undefined,
  title: string,
  artist: string
): string | null | undefined {
  const cleanId = (trackId || '').trim();
  const cleanTitle = (title || '').trim();
  if (!cleanId && !cleanTitle) return null;
  return getCachedUrl(buildCanvasCacheKey(cleanId, cleanTitle, artist));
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

  const key = buildCanvasCacheKey(cleanId, cleanTitle, cleanArtist);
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

  const resolve720FromTrackView = async (trackViewUrl: string): Promise<string | null> => {
    if (Capacitor.isNativePlatform()) {
      try {
        const nativePageRes = await CapacitorHttp.get({
          url: trackViewUrl,
          headers: {
            Accept: 'text/html',
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
          },
          connectTimeout: 2000,
          readTimeout: 2000,
        });
        if (typeof nativePageRes?.data === 'string') {
          return extractMobile720UrlFromHtml(nativePageRes.data);
        }
      } catch {
        // Fall through cleanly
      }
      return null;
    }
    try {
      const tvParams = new URLSearchParams();
      tvParams.set('tv', trackViewUrl);
      if (cleanId) tvParams.set('trackId', cleanId);
      if (cleanTitle) tvParams.set('title', cleanTitle);
      if (cleanArtist) tvParams.set('artist', cleanArtist);
      const tvRes = await fetchWithResilience(
        resolveApiUrl(`/api/music/canvas?${tvParams.toString()}`),
        undefined,
        { retries: 0, timeoutMs: 2500, trackLatency: false }
      );
      if (tvRes.ok) {
        const tvData = await tvRes.json();
        if (typeof tvData?.canvasUrl === 'string' && tvData.canvasUrl.startsWith('https://')) {
          return tvData.canvasUrl;
        }
      }
    } catch {
      // Fall through cleanly
    }
    return null;
  };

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

    // Run backend /api/music/canvas and client-side iTunes Music Video lookup IN PARALLEL
    // so Apple datacenter blocks never add sequential waterfall delay before starting video.
    const serverPromise = (async (): Promise<string | null> => {
      try {
        const res = await fetchWithResilience(url, undefined, {
          retries: 0,
          timeoutMs: 5200,
          trackLatency: false,
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.canvasUrl === 'string' && data.canvasUrl.trim().startsWith('https://')) {
            return data.canvasUrl.trim();
          }
        }
      } catch {
        // Ignore server miss
      }
      return null;
    })();

    const clientItunesPromise = cleanTitle
      ? lookupItunesMusicVideoDetailed(cleanTitle, cleanArtist, 6500)
      : Promise.resolve(null);

    // Wait for first non-null URL quickly without stalling behind whichever source returns null
    const racedUrl = await new Promise<string | null>((resolve) => {
      let settled = false;
      let pending = 2;
      const doneOne = (val: string | null) => {
        pending -= 1;
        if (settled) return;
        if (val) {
          settled = true;
          resolve(val);
        } else if (pending <= 0) {
          settled = true;
          resolve(null);
        }
      };

      void serverPromise.then(doneOne);
      void clientItunesPromise.then(async (hit) => {
        if (!hit) {
          doneOne(null);
          return;
        }
        // Try fast 720w upgrade within 1800ms; if slower, return previewUrl right away so video starts fast
        if (hit.trackViewUrl) {
          const mobile720Promise = resolve720FromTrackView(hit.trackViewUrl);
          const bounded720 = await Promise.race([
            mobile720Promise,
            new Promise<null>((r) => window.setTimeout(() => r(null), 1800)),
          ]);
          if (bounded720) {
            doneOne(bounded720);
            return;
          }
          void mobile720Promise.then((late720) => {
            if (!late720) return;
            setCachedUrl(key, late720);
            const nowTs = Date.now();
            const ttl = 24 * 60 * 60 * 1000;
            void idbSet({
              key: idbKey,
              value: late720,
              createdAt: nowTs,
              expiresAt: nowTs + ttl,
              staleUntil: nowTs + ttl * 2,
              tags: ['canvas', ...(cleanId ? [`canvas:${cleanId}`] : [])],
              endpoint: 'canvas',
              size: estimateUtf8Bytes(late720),
              lastAccessedAt: nowTs,
            });
          });
        }
        doneOne(hit.previewUrl);
      });
    });

    canvasUrl = racedUrl;

    if (canvasUrl) {
      setCachedUrl(key, canvasUrl);
    }
    const now = Date.now();
    // Do not poison in-memory or IndexedDB caches with transient null misses.
    const ttlMs = canvasUrl ? 24 * 60 * 60 * 1000 : 1;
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
