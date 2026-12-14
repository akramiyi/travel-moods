const DEFAULT_SAAVN_BASE = 'https://saavn-api-alpha.vercel.app/api';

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

function pickImage(imageField: any): string {
  if (typeof imageField === 'string') return imageField;
  if (Array.isArray(imageField) && imageField.length > 0) {
    const last = imageField[imageField.length - 1];
    return last?.url || last?.link || '';
  }
  return '';
}

function mapSong(item: any) {
  const songId = String(item?.id || item?.songId || item?.track_id || '');
  const downloads = Array.isArray(item?.downloadUrl) ? item.downloadUrl : [];
  const bestDownload = downloads.length > 0 ? downloads[downloads.length - 1] : null;
  const rawStreamUrl =
    (typeof item?.stream_url === 'string' && item.stream_url) ||
    bestDownload?.url ||
    bestDownload?.link ||
    '';
  const primaryArtist =
    item?.artists?.primary?.map((a: any) => a?.name).filter(Boolean).join(', ') ||
    item?.primaryArtists ||
    item?.artist ||
    'Unknown Artist';

  return {
    id: songId,
    track_id: songId,
    youtubeId: songId,
    title: decodeHtmlEntities(item?.title || item?.song || item?.name || 'Unknown Track'),
    artist: decodeHtmlEntities(primaryArtist),
    album: decodeHtmlEntities(item?.album?.name || item?.album || 'Single'),
    year: item?.year ? String(item.year) : '',
    duration: formatDuration(item?.duration),
    coverUrl: pickImage(item?.image),
    stream_url: rawStreamUrl,
    audioUrl: rawStreamUrl ? `/api/music/stream?url=${encodeURIComponent(rawStreamUrl)}` : '',
    lyricsSnippet: '',
  };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const type = String(req.query?.type || '').trim();
  const q = String(req.query?.q || 'top').trim();
  const id = String(req.query?.id || '').trim();
  const limit = parseInt(String(req.query?.limit || '12'), 10) || 12;

  const base = (process.env.SAAVN_API_BASE || DEFAULT_SAAVN_BASE).replace(/\/+$/, '');

  try {
    let url = '';
    if (type === 'albums') {
      url = `${base}/search/albums?query=${encodeURIComponent(q)}&limit=${limit}`;
    } else if (type === 'playlists') {
      url = `${base}/search/playlists?query=${encodeURIComponent(q)}&limit=${limit}`;
    } else if (type === 'artists') {
      url = `${base}/search/artists?query=${encodeURIComponent(q)}&limit=${limit}`;
    } else if (type === 'album' && id) {
      url = `${base}/albums?id=${encodeURIComponent(id)}`;
    } else if (type === 'playlist' && id) {
      url = `${base}/playlists?id=${encodeURIComponent(id)}`;
    } else if (type === 'artist' && id) {
      url = `${base}/artists?id=${encodeURIComponent(id)}`;
    } else if (type === 'suggestions' && id) {
      url = `${base}/songs/${encodeURIComponent(id)}/suggestions?limit=${limit}`;
    } else {
      return res.status(400).json({ error: 'Invalid catalog type or missing id' });
    }

    const upstreamRes = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!upstreamRes.ok) {
      return res.status(200).json({ items: [], tracks: [] });
    }

    const data = await upstreamRes.json();
    const payload = data?.data || data;

    if (type === 'albums') {
      const results = Array.isArray(payload?.results) ? payload.results : [];
      const items = results.map((a: any) => ({
        id: String(a?.id || ''),
        name: decodeHtmlEntities(a?.name || a?.title || 'Unknown Album'),
        artist: decodeHtmlEntities(
          a?.artists?.primary?.map((x: any) => x?.name).filter(Boolean).join(', ') || 'Various Artists'
        ),
        year: a?.year ? String(a.year) : '',
        coverUrl: pickImage(a?.image),
      }));
      return res.status(200).json({ items });
    }

    if (type === 'playlists') {
      const results = Array.isArray(payload?.results) ? payload.results : [];
      const items = results.map((p: any) => ({
        id: String(p?.id || ''),
        name: decodeHtmlEntities(p?.name || p?.title || 'Playlist'),
        subtitle: p?.songCount ? `${p.songCount} songs` : 'Curated Playlist',
        coverUrl: pickImage(p?.image),
      }));
      return res.status(200).json({ items });
    }

    if (type === 'artists') {
      const results = Array.isArray(payload?.results) ? payload.results : [];
      const items = results.map((ar: any) => {
        const name = decodeHtmlEntities(ar?.name || 'Artist');
        const rawImg = pickImage(ar?.image);
        const coverUrl =
          rawImg && !rawImg.includes('artist-default')
            ? rawImg
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random&size=256`;
        return {
          id: String(ar?.id || ''),
          name,
          role: decodeHtmlEntities(ar?.role || 'Artist'),
          coverUrl,
        };
      });
      return res.status(200).json({ items });
    }

    if (type === 'album' || type === 'playlist') {
      const songs = Array.isArray(payload?.songs) ? payload.songs : [];
      return res.status(200).json({
        id: String(payload?.id || id),
        name: decodeHtmlEntities(payload?.name || payload?.title || ''),
        description: decodeHtmlEntities(payload?.description || ''),
        coverUrl: pickImage(payload?.image),
        tracks: songs.map(mapSong),
      });
    }

    if (type === 'artist') {
      const topSongs = Array.isArray(payload?.topSongs) ? payload.topSongs : [];
      const topAlbums = Array.isArray(payload?.topAlbums) ? payload.topAlbums : [];
      const name = decodeHtmlEntities(payload?.name || 'Artist');
      const rawImg = pickImage(payload?.image);
      const coverUrl =
        rawImg && !rawImg.includes('artist-default')
          ? rawImg
          : `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random&size=256`;
      return res.status(200).json({
        id: String(payload?.id || id),
        name,
        coverUrl,
        followerCount: payload?.followerCount || '',
        topSongs: topSongs.map(mapSong),
        topAlbums: topAlbums.map((a: any) => ({
          id: String(a?.id || ''),
          name: decodeHtmlEntities(a?.name || a?.title || 'Album'),
          year: a?.year ? String(a.year) : '',
          coverUrl: pickImage(a?.image),
        })),
      });
    }

    if (type === 'suggestions') {
      const list = Array.isArray(payload) ? payload : Array.isArray(payload?.results) ? payload.results : [];
      return res.status(200).json({ tracks: list.map(mapSong) });
    }

    return res.status(200).json({ items: [], tracks: [] });
  } catch (err: any) {
    console.warn('[Catalog API Error]', err?.message || err);
    return res.status(200).json({ items: [], tracks: [] });
  }
}
