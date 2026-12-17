import { resolveApiUrl } from './capacitorAudio';

export interface CachedLyricsPayload {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const lyricsMemoryCache = new Map<string, CachedLyricsPayload | null>();
const inFlightRequests = new Map<string, Promise<CachedLyricsPayload | null>>();

export function fetchLyricsCached(
  title: string,
  artist: string
): Promise<CachedLyricsPayload | null> {
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  if (!cleanTitle) return Promise.resolve(null);

  const key = `${cleanTitle.toLowerCase()}|${cleanArtist.toLowerCase()}`;
  if (lyricsMemoryCache.has(key)) {
    return Promise.resolve(lyricsMemoryCache.get(key) ?? null);
  }
  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const url = resolveApiUrl(
    `/api/music/lyrics?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(
      cleanArtist
    )}`
  );

  const promise = fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const payload = data as CachedLyricsPayload | null;
      lyricsMemoryCache.set(key, payload);
      return payload;
    })
    .catch(() => null)
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}
