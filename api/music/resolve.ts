import { resolveBackgroundAudioForTrack } from '../_lib/musicService.js';

const DEFAULT_RESOLVE_API_BASE = 'https://saavn-api-alpha.vercel.app/api/songs';

function pickAudioUrlFromThirdParty(payload: any): string | null {
  const item = Array.isArray(payload?.data) ? payload.data[0] : payload?.data || payload;
  if (!item) return null;

  if (typeof item.stream_url === 'string' && item.stream_url.startsWith('http')) {
    return item.stream_url;
  }
  if (typeof item.media_url === 'string' && item.media_url.startsWith('http')) {
    return item.media_url;
  }
  if (typeof item.url === 'string' && item.url.startsWith('http') && /\.(mp3|mp4|m4a|aac)/i.test(item.url)) {
    return item.url;
  }

  const downloads = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
  if (downloads.length > 0) {
    // Prefer highest bitrate (last entry in standard saavn.dev response, e.g. 320kbps)
    const best = downloads[downloads.length - 1];
    const link = best?.url || best?.link;
    if (typeof link === 'string' && link.startsWith('http')) {
      return link;
    }
  }

  return null;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const id = String(req.query?.id || req.query?.trackId || '').trim();
    const title = String(req.query?.title || '').trim();
    const artist = String(req.query?.artist || '').trim();

    // 1. Resolve by track.id via generic third-party endpoint (configurable via MUSIC_RESOLVE_API_BASE)
    if (id) {
      const apiBase = (process.env.MUSIC_RESOLVE_API_BASE || DEFAULT_RESOLVE_API_BASE).replace(/\/+$/, '');
      try {
        const candidateUrls = [
          `${apiBase}?id=${encodeURIComponent(id)}`,
          `${apiBase}/${encodeURIComponent(id)}`,
          `${apiBase}?ids=${encodeURIComponent(id)}`,
        ];

        let upstreamRes: Response | null = null;
        for (const url of candidateUrls) {
          const resAttempt = await fetch(url, { headers: { Accept: 'application/json' } });
          upstreamRes = resAttempt;
          if (resAttempt.ok) break;
        }

        if (upstreamRes && upstreamRes.ok) {
          const data = await upstreamRes.json();
          const rawAudioUrl = pickAudioUrlFromThirdParty(data);
          if (rawAudioUrl) {
            const item = Array.isArray(data?.data) ? data.data[0] : data?.data || data;
            const images = Array.isArray(item?.image) ? item.image : [];
            const coverUrl = images[images.length - 1]?.url || images[images.length - 1]?.link || '';

            return res.status(200).json({
              track: {
                id: item?.id || id,
                title: item?.name || item?.title || title || 'Unknown Track',
                artist: item?.artists?.primary?.[0]?.name || item?.primaryArtists || artist || 'Unknown Artist',
                coverUrl,
                rawAudioUrl,
                audioUrl: `/api/music/stream?url=${encodeURIComponent(rawAudioUrl)}`,
                source: 'third-party',
              },
            });
          }
          console.warn('[Music Resolve] Upstream OK but no audio URL found for id:', id);
        } else {
          const errText = await upstreamRes.text().catch(() => '');
          console.warn('[Music Resolve] Upstream non-OK:', upstreamRes.status, errText.slice(0, 200));
        }
      } catch (upstreamErr: any) {
        console.error('[Music Resolve] Upstream fetch failed:', upstreamErr?.message || upstreamErr);
      }

      if (!title) {
        return res.status(200).json({ track: null, fallback: true, error: 'Upstream resolve failed; use stream_url fallback' });
      }
    }

    // 2. Fallback: resolve by title + artist (Jamendo / iTunes preview)
    if (!title) {
      return res.status(400).json({ error: 'Missing id or title parameter', track: null });
    }

    const track = await resolveBackgroundAudioForTrack({
      jamendoClientId: process.env.JAMENDO_CLIENT_ID,
      title,
      artist,
    });

    return res.status(200).json({ track });
  } catch (error: any) {
    console.error('[Music Resolve API Error]', error);
    return res.status(500).json({ error: 'Failed to resolve audio stream', track: null });
  }
}
