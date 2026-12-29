import { resolveApiUrl } from './capacitorAudio';
import { cacheFetch, recordServerCacheHeaders } from './clientCache';
import { fetchWithResilience } from './networkManager';

export interface CachedLyricsPayload {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const CLIENT_LYRICS_TTL_MS = 60 * 60 * 1000; // 1 hour

export function fetchLyricsCached(
  title: string,
  artist: string
): Promise<CachedLyricsPayload | null> {
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  if (!cleanTitle) return Promise.resolve(null);

  return cacheFetch<CachedLyricsPayload | null>({
    endpoint: 'lyrics',
    params: { title: cleanTitle, artist: cleanArtist || undefined },
    ttlMs: CLIENT_LYRICS_TTL_MS,
    staleTtlMs: CLIENT_LYRICS_TTL_MS * 2,
    tags: ['lyrics', `lyrics:${cleanTitle.toLowerCase()}`],
    shouldCache: (p) => Boolean(p && (p.syncedLyrics || p.plainLyrics)),
    fetcher: async () => {
      const url = resolveApiUrl(
        `/api/music/lyrics?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(
          cleanArtist
        )}`
      );
      try {
        const res = await fetchWithResilience(url, undefined, {
          retries: 1,
          timeoutMs: 8000,
          trackLatency: false,
        });
        recordServerCacheHeaders('lyrics', res);
        if (!res.ok) return null;
        return (await res.json()) as CachedLyricsPayload | null;
      } catch {
        return null;
      }
    },
  });
}
