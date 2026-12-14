import { searchCatalogTracks } from '../_lib/musicService.js';

const DEFAULT_SEARCH_API_BASE = 'https://jiosaavn-api-ts.vercel.app/api/search/songs';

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
    const query = String(req.query?.q || '').trim();
    const limit = parseInt(String(req.query?.limit || '15'), 10) || 15;

    if (query) {
      const apiBase = (process.env.MUSIC_SEARCH_API_BASE || DEFAULT_SEARCH_API_BASE).replace(/\/+$/, '');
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
            const tracks = results.map((item: any) => {
              const images = Array.isArray(item?.image) ? item.image : [];
              const coverUrl = images[images.length - 1]?.url || images[images.length - 1]?.link || '';
              const primaryArtist =
                item?.artists?.primary?.map((a: any) => a?.name).filter(Boolean).join(', ') ||
                item?.primaryArtists ||
                'Unknown Artist';

              return {
                id: String(item?.id || ''),
                track_id: String(item?.id || ''),
                youtubeId: String(item?.id || ''),
                title: item?.name || item?.title || 'Unknown Track',
                artist: primaryArtist,
                album: item?.album?.name || 'Single',
                year: item?.year ? String(item.year) : '',
                duration: formatDuration(item?.duration),
                coverUrl,
                lyricsSnippet: '',
              };
            });

            return res.status(200).json({
              tracks,
              provider: 'jiosaavn-mirror',
              hasJamendoKey: Boolean(process.env.JAMENDO_CLIENT_ID),
            });
          }
        } else {
          console.warn('[Music Search] Upstream non-OK:', upstreamRes.status);
        }
      } catch (upstreamErr: any) {
        console.error('[Music Search] Upstream fetch failed:', upstreamErr?.message || upstreamErr);
      }
    }

    const payload = await searchCatalogTracks({
      jamendoClientId: process.env.JAMENDO_CLIENT_ID,
      query,
      limit,
    });

    return res.status(200).json(payload);
  } catch (error: any) {
    console.error('[Music Search API Error]', error);
    return res.status(500).json({
      error: 'Failed to search tracks',
      details: error?.message,
      tracks: [],
    });
  }
}
