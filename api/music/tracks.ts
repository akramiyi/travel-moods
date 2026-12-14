import { getCatalogTracks } from '../_lib/musicService.js';

const DEFAULT_TRENDING_API_BASE = 'https://saavn-api-alpha.vercel.app/api/search/songs';

function decodeHtmlEntities(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function formatDuration(seconds: unknown): string {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return '';
  const mins = Math.floor(num / 60);
  const secs = Math.floor(num % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const limit = parseInt(String(req.query?.limit || '15'), 10) || 15;
    const offset = parseInt(String(req.query?.offset || '0'), 10) || 0;
    const tag = String(req.query?.tag || 'all').toLowerCase();

    if (tag === 'trending' || tag === 'new-releases' || tag === 'new_releases') {
      const query = tag === 'trending' ? 'trending' : 'new releases';
      const apiBase = (process.env.MUSIC_SEARCH_API_BASE || DEFAULT_TRENDING_API_BASE).replace(/\/+$/, '');
      try {
        const upstreamRes = await fetch(
          `${apiBase}?query=${encodeURIComponent(query)}&limit=${limit}`,
          { headers: { Accept: 'application/json' } }
        );
        if (upstreamRes.ok) {
          const data = await upstreamRes.json();
          const results = Array.isArray(data?.data?.results)
            ? data.data.results
            : Array.isArray(data?.results)
            ? data.results
            : [];

          if (results.length > 0) {
            console.log('[Music Tracks] Raw item sample:', JSON.stringify(results[0]).slice(0, 400));
            const tracks = results.map((item: any) => {
              const rawId =
                item?.id ||
                item?.songid ||
                item?.songId ||
                item?.track_id ||
                (typeof item?.perma_url === 'string' ? item.perma_url.split('/').filter(Boolean).pop() : '') ||
                (typeof item?.url === 'string' ? item.url.split('/').filter(Boolean).pop() : '') ||
                '';
              const songId = String(rawId);
              const images = Array.isArray(item?.image) ? item.image : [];
              const coverUrl =
                images[images.length - 1]?.url ||
                images[images.length - 1]?.link ||
                (typeof item?.image === 'string' ? item.image : '');
              const primaryArtist =
                item?.artists?.primary?.map((a: any) => a?.name).filter(Boolean).join(', ') ||
                item?.primaryArtists ||
                item?.artist ||
                'Unknown Artist';

              const downloads = Array.isArray(item?.downloadUrl) ? item.downloadUrl : [];
              const bestDownload = downloads.length > 0 ? downloads[downloads.length - 1] : null;
              const rawStreamUrl =
                (typeof item?.stream_url === 'string' && item.stream_url) ||
                bestDownload?.url ||
                bestDownload?.link ||
                (typeof item?.downloadUrl === 'string' ? item.downloadUrl : '') ||
                '';

              return {
                id: songId,
                track_id: songId,
                youtubeId: songId,
                title: decodeHtmlEntities(item?.title || item?.song || item?.name || 'Unknown Track'),
                artist: decodeHtmlEntities(primaryArtist),
                album: decodeHtmlEntities(item?.album?.name || item?.album || 'Single'),
                year: item?.year ? String(item.year) : '',
                duration: formatDuration(item?.duration),
                coverUrl,
                stream_url: rawStreamUrl,
                audioUrl: rawStreamUrl ? `/api/music/stream?url=${encodeURIComponent(rawStreamUrl)}` : '',
                lyricsSnippet: '',
              };
            });

            return res.status(200).json({
              tracks,
              provider: 'saavn-alpha',
              hasJamendoKey: Boolean(process.env.JAMENDO_CLIENT_ID),
            });
          }
        }
      } catch (err: any) {
        console.warn('[Music Tracks] Upstream fetch failed:', err?.message || err);
      }

      return res.status(200).json({
        tracks: [],
        provider: 'none',
        hasJamendoKey: Boolean(process.env.JAMENDO_CLIENT_ID),
      });
    }

    const payload = await getCatalogTracks({
      jamendoClientId: process.env.JAMENDO_CLIENT_ID,
      limit,
      offset,
      tag,
    });

    return res.status(200).json(payload);
  } catch (error: any) {
    console.error('[Music Tracks API Error]', error);
    return res.status(500).json({
      error: 'Failed to load music tracks',
      details: error?.message,
      tracks: [],
    });
  }
}
