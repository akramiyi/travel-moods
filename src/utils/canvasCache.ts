import { resolveApiUrl } from './capacitorAudio';

interface CachedCanvasEntry {
  url: string | null;
  expiry: number;
}

const MAX_CACHE_ENTRIES = 150;
const HIT_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 2 * 60 * 1000;

const canvasMemoryCache = new Map<string, CachedCanvasEntry>();
const inFlightRequests = new Map<string, Promise<string | null>>();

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

  const promise = fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const canvasUrl =
        typeof data?.canvasUrl === 'string' && data.canvasUrl.trim().startsWith('https://')
          ? data.canvasUrl.trim()
          : null;
      setCachedUrl(key, canvasUrl);
      return canvasUrl;
    })
    .catch(() => null)
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}
