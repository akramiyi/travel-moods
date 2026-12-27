// api/_lib/edgeHandlers.ts
// Unified Web-Standard Request -> Response handlers for Cloudflare Pages Functions, Workers, and Edge runtimes.
import {
  getCatalogTracks,
  resolveBackgroundAudioForTrack,
  fetchSyncedLyrics,
  isAllowedAudioHost,
} from './musicService.js';
import {
  decodeHtml,
  formatSec,
  searchSongsDirect,
  searchArtistsDirect,
  searchAlbumsDirect,
  searchPlaylistsDirect,
  resolveSongByIdDirect,
  getAlbumByIdDirect,
  getPlaylistByIdDirect,
  getArtistByIdDirect,
  getSuggestionsDirect,
  ALAN_WALKER_TOP_SONGS,
} from './jiosaavnDirect.js';
import { fetchPinterestBoardImages } from './pinterest.js';
import { generateMoodPlaylist } from './moodPlaylist.js';
import { resolveCanvasVideo } from './canvasService.js';
import { generateRecommendations } from '../music/recommendationEngine.js';

export type EdgeEnv = Record<string, string | undefined>;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

function getEnv(env: EdgeEnv, key: string): string {
  return (
    env?.[key] ||
    (typeof process !== 'undefined' ? process.env?.[key] : undefined) ||
    ''
  ).trim();
}

function normalizeBaseTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePrimaryArtist(artist: string): string {
  return (artist || '').split(',')[0]?.trim().toLowerCase() || '';
}

function scoreTrackRelevance(tr: any, query: string): number {
  const q = query.trim().toLowerCase();
  const baseTitle = normalizeBaseTitle(tr.title || '');
  const fullTitle = (tr.title || '').toLowerCase();
  const qTokens = q.split(/\s+/).filter(Boolean);
  const artist = (tr.artist || '').toLowerCase();
  const altQ = q.replace(/\btum\s+hi\b/gi, 'tu hi');

  let score = 0;
  if (baseTitle === q || (altQ !== q && baseTitle === altQ)) score += 120;
  else if (baseTitle.startsWith(q) || (altQ !== q && baseTitle.startsWith(altQ))) score += 90;
  else if (baseTitle.includes(q) || (altQ !== q && baseTitle.includes(altQ))) score += 65;
  else if (qTokens.length > 0 && qTokens.every((tok) => fullTitle.includes(tok) || artist.includes(tok))) score += 45;
  else if (qTokens.length > 0) {
    const matched = qTokens.filter((tok) => fullTitle.includes(tok) || artist.includes(tok)).length;
    score += Math.round((matched / qTokens.length) * 30);
  }

  if (/\(from\s+["']/i.test(tr.title || '')) score += 15;
  if (tr.language === 'hindi') score += 8;
  if (/\b(lofi|lo-fi|slowed|reverb|mashup|remix|instrumental|karaoke|cover|8d|ringtone|tribute)\b/i.test(tr.title || '')) {
    score -= 22;
  }
  const plays = Number(tr.playCount || 0) || 0;
  if (plays > 0) score += Math.min(48, Math.log10(plays + 10) * 6);
  return score;
}

function mapThirdPartySong(item: any) {
  const songId = String(item?.id || item?.songId || item?.track_id || '');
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

  const primaryArtistsRaw = Array.isArray(item?.artists?.primary)
    ? item.artists.primary
    : Array.isArray(item?.more_info?.artistMap?.primary_artists)
    ? item.more_info.artistMap.primary_artists
    : [];
  const artistRefs = primaryArtistsRaw
    .filter((a: any) => a?.id && a?.name)
    .slice(0, 6)
    .map((a: any) => ({ id: String(a.id), name: decodeHtml(a.name) }));

  return {
    id: songId,
    track_id: songId,
    youtubeId: songId,
    title: decodeHtml(item?.title || item?.song || item?.name || 'Unknown Track'),
    artist: decodeHtml(primaryArtist),
    ...(artistRefs.length > 0 ? { artistRefs } : {}),
    album: decodeHtml(item?.album?.name || item?.album || 'Single'),
    year: item?.year ? String(item.year) : '',
    duration: formatSec(item?.duration),
    coverUrl,
    rawAudioUrl: rawStreamUrl,
    stream_url: rawStreamUrl,
    audioUrl: rawStreamUrl || '',
    lyricsSnippet: '',
    playCount: Number(item?.playCount || 0) || 0,
    language: String(item?.language || '').toLowerCase(),
  };
}

export async function handleSearchRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const query = (url.searchParams.get('q') || '').trim();
  const limit = parseInt(url.searchParams.get('limit') || '15', 10) || 15;
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  if (!query) return jsonResponse({ tracks: [], artists: [], albums: [], provider: 'none' });

  const customBase = getEnv(env, 'SAAVN_API_BASE') || getEnv(env, 'MUSIC_SEARCH_API_BASE');
  let tracks: any[] = [];
  let artists: any[] = [];
  let albums: any[] = [];
  let provider = 'jiosaavn-direct';

  if (customBase) {
    const cleanBase = customBase.replace(/\/+$/, '').replace(/\/search\/songs$/i, '');
    try {
      const [sRes, aRes, alRes] = await Promise.all([
        fetch(`${cleanBase}/search/songs?query=${encodeURIComponent(query)}&page=${page}&limit=${Math.min(40, limit * 2)}`, {
          headers: { Accept: 'application/json' },
        }),
        page === 1
          ? fetch(`${cleanBase}/search/artists?query=${encodeURIComponent(query)}&limit=3`, {
              headers: { Accept: 'application/json' },
            }).catch(() => null)
          : Promise.resolve(null),
        page === 1
          ? fetch(`${cleanBase}/search/albums?query=${encodeURIComponent(query)}&limit=10`, {
              headers: { Accept: 'application/json' },
            }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (sRes.ok) {
        const d: any = await sRes.json();
        const raw = Array.isArray(d?.data?.results) ? d.data.results : [];
        if (raw.length > 0) {
          tracks = raw.map(mapThirdPartySong);
          provider = 'saavn-mirror';
        }
      }
      if (aRes && aRes.ok) {
        const ad: any = await aRes.json();
        const rawArt = Array.isArray(ad?.data?.results) ? ad.data.results : [];
        artists = rawArt.slice(0, 3).map((a: any) => {
          const imgs = Array.isArray(a?.image) ? a.image : [];
          return {
            id: String(a.id),
            name: decodeHtml(a.name),
            coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
            role: 'Artist',
          };
        });
      }
      if (alRes && alRes.ok) {
        const ald: any = await alRes.json();
        const rawAl = Array.isArray(ald?.data?.results) ? ald.data.results : [];
        albums = rawAl.map((a: any) => {
          const imgs = Array.isArray(a?.image) ? a.image : [];
          return {
            id: String(a?.id || ''),
            name: decodeHtml(a?.name || a?.title || 'Album'),
            artist: decodeHtml(
              a?.artists?.primary?.map((x: any) => x?.name).filter(Boolean).join(', ') || 'Various Artists'
            ),
            year: a?.year ? String(a.year) : '',
            coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
          };
        });
      }
    } catch {
      // Fall back to direct JioSaavn below
    }
  }

  if (tracks.length === 0) {
    try {
      const [directTracks, directArtists, directAlbums] = await Promise.all([
        searchSongsDirect(query, limit, page),
        artists.length > 0 || page > 1 ? Promise.resolve(artists) : searchArtistsDirect(query, 4),
        albums.length > 0 || page > 1 ? Promise.resolve(albums) : searchAlbumsDirect(query, 10),
      ]);
      tracks = directTracks;
      artists = directArtists;
      albums = directAlbums;

      if (page === 1 && /\btum\s+hi\b/i.test(query)) {
        const hasHindi = tracks.some((t) => t.language === 'hindi');
        if (!hasHindi) {
          const altTracks = await searchSongsDirect(query.replace(/\btum\s+hi\b/gi, 'tu hi'), 15, 1);
          if (altTracks.length > 0) tracks = [...altTracks, ...tracks];
        }
      }

      if (page === 1 && /\b(alan\s+walker|faded|on\s+my\s+way|headlights|the\s+spectre|darkside|sing\s+me\s+to\s+sleep)\b/i.test(query)) {
        tracks = [...ALAN_WALKER_TOP_SONGS, ...tracks];
      }
    } catch {
      // Ignore
    }
  }

  // Filter obvious devotional/junk mismatches when specifically searching Atif Aslam or Rahat Fateh Ali Khan
  if (/^atif\s+aslam$/i.test(query) || /^rahat\s+fateh\s+ali\s+khan$/i.test(query)) {
    tracks = tracks.filter(
      (t) => !/dhun|swaminarayan|calming cadence|\(irn\)|laundry|cubing|wedding crashers|autumn song|dreamy dynamics|atif siddiqi|aslams cat|atif aslam songs/i.test(`${t.title || ''} ${t.artist || ''}`)
    );
  }

  const byId = new Set<string>();
  const best = new Map<string, any>();
  for (const tr of tracks) {
    if (!tr.id || byId.has(tr.id)) continue;
    byId.add(tr.id);
    const baseTitle = normalizeBaseTitle(tr.title || '');
    const hasVariant = /\(([^)]*(reprise|remix|lofi|lo-fi|slowed|unplugged|mashup|sped up|instrumental)[^)]*)\)/i.test(tr.title || '');
    const key = `${baseTitle}${hasVariant ? `::${String(tr.title).toLowerCase()}` : ''}::${normalizePrimaryArtist(tr.artist)}`;
    const prev = best.get(key);
    if (!prev || (tr.playCount || 0) > (prev.playCount || 0)) best.set(key, tr);
  }

  const ranked = Array.from(best.values())
    .sort((a, b) => scoreTrackRelevance(b, query) - scoreTrackRelevance(a, query))
    .slice(0, limit);

  // Deduplicate albums by normalized name + primary artist so movie results stay crisp
  const seenAlbIds = new Set<string>();
  const seenAlbKeys = new Set<string>();
  const cleanAlbums = albums
    .filter((al) => {
      if (!al?.id || !al?.name || seenAlbIds.has(al.id)) return false;
      const k = `${al.name.toLowerCase().trim()}::${(al.artist || '').split(',')[0]?.toLowerCase().trim()}`;
      if (seenAlbKeys.has(k)) return false;
      seenAlbIds.add(al.id);
      seenAlbKeys.add(k);
      return true;
    })
    .slice(0, 8);

  return jsonResponse({
    tracks: ranked,
    artists,
    albums: cleanAlbums,
    page,
    provider,
    hasJamendoKey: Boolean(getEnv(env, 'JAMENDO_CLIENT_ID')),
  });
}

export async function handleResolveRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const id = (url.searchParams.get('id') || url.searchParams.get('trackId') || '').trim();
  const title = (url.searchParams.get('title') || '').trim();
  const artist = (url.searchParams.get('artist') || '').trim();

  if (id) {
    const customBase = getEnv(env, 'MUSIC_RESOLVE_API_BASE') || getEnv(env, 'SAAVN_API_BASE');
    if (customBase) {
      const clean = customBase.replace(/\/+$/, '').replace(/\/songs$/i, '') + '/songs';
      try {
        const res = await fetch(`${clean}?ids=${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const d: any = await res.json();
          const item = Array.isArray(d?.data) ? d.data[0] : d?.data || d;
          const dl = Array.isArray(item?.downloadUrl) ? item.downloadUrl : [];
          const best = dl[dl.length - 1];
          const rawAudioUrl = item?.stream_url || best?.url || best?.link || '';
          if (rawAudioUrl) {
            const imgs = Array.isArray(item?.image) ? item.image : [];
            return jsonResponse({
              track: {
                id: item?.id || id,
                title: decodeHtml(item?.name || item?.title || title || 'Unknown Track'),
                artist: decodeHtml(item?.artists?.primary?.[0]?.name || item?.primaryArtists || artist || 'Unknown Artist'),
                album: decodeHtml(item?.album?.name || item?.album || ''),
                duration: formatSec(item?.duration),
                coverUrl: imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '',
                rawAudioUrl,
                audioUrl: rawAudioUrl,
                source: 'third-party',
              },
            });
          }
        }
      } catch {
        // Fall through to JioSaavn direct
      }
    }

    const directTrack = await resolveSongByIdDirect(id, title, artist);
    if (directTrack) {
      return jsonResponse({ track: directTrack });
    }
    if (!title) {
      return jsonResponse({ track: null, fallback: true, error: 'Resolve failed' });
    }
  }

  if (!title) return jsonResponse({ error: 'Missing id or title parameter', track: null }, 400);
  const track = await resolveBackgroundAudioForTrack({
    jamendoClientId: getEnv(env, 'JAMENDO_CLIENT_ID'),
    title,
    artist,
  });
  return jsonResponse({ track });
}

export async function handleCatalogRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const type = (url.searchParams.get('type') || '').trim();
  const q = (url.searchParams.get('q') || 'top').trim();
  const id = (url.searchParams.get('id') || '').trim();
  const limit = parseInt(url.searchParams.get('limit') || '12', 10) || 12;

  const customBase = getEnv(env, 'SAAVN_API_BASE').replace(/\/+$/, '');
  if (customBase) {
    try {
      let targetUrl = '';
      if (type === 'albums') targetUrl = `${customBase}/search/albums?query=${encodeURIComponent(q)}&limit=${limit}`;
      else if (type === 'playlists') targetUrl = `${customBase}/search/playlists?query=${encodeURIComponent(q)}&limit=${limit}`;
      else if (type === 'artists') targetUrl = `${customBase}/search/artists?query=${encodeURIComponent(q)}&limit=${limit}`;
      else if (type === 'album' && id) targetUrl = `${customBase}/albums?id=${encodeURIComponent(id)}`;
      else if (type === 'playlist' && id) targetUrl = `${customBase}/playlists?id=${encodeURIComponent(id)}`;
      else if (type === 'artist' && id) targetUrl = `${customBase}/artists?id=${encodeURIComponent(id)}`;
      else if (type === 'suggestions' && id) targetUrl = `${customBase}/songs/${encodeURIComponent(id)}/suggestions?limit=${limit}`;

      if (targetUrl) {
        const res = await fetch(targetUrl, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const d: any = await res.json();
          const p = d?.data || d;
          if (type === 'albums') {
            return jsonResponse({
              items: (Array.isArray(p?.results) ? p.results : []).map((a: any) => ({
                id: String(a?.id || ''),
                name: decodeHtml(a?.name || a?.title || 'Album'),
                artist: decodeHtml(a?.artists?.primary?.map((x: any) => x?.name).filter(Boolean).join(', ') || 'Various Artists'),
                year: a?.year ? String(a.year) : '',
                coverUrl: Array.isArray(a?.image) ? a.image[a.image.length - 1]?.url || '' : '',
              })),
            });
          }
          if (type === 'playlists') {
            return jsonResponse({
              items: (Array.isArray(p?.results) ? p.results : []).map((pl: any) => ({
                id: String(pl?.id || ''),
                name: decodeHtml(pl?.name || pl?.title || 'Playlist'),
                subtitle: pl?.songCount ? `${pl.songCount} songs` : 'Curated Playlist',
                coverUrl: Array.isArray(pl?.image) ? pl.image[pl.image.length - 1]?.url || '' : '',
              })),
            });
          }
          if (type === 'artists') {
            return jsonResponse({
              items: (Array.isArray(p?.results) ? p.results : []).map((ar: any) => ({
                id: String(ar?.id || ''),
                name: decodeHtml(ar?.name || 'Artist'),
                role: ar?.role || 'Artist',
                coverUrl: Array.isArray(ar?.image) ? ar.image[ar.image.length - 1]?.url || '' : '',
              })),
            });
          }
          if (type === 'album' || type === 'playlist') {
            return jsonResponse({
              details: {
                id: String(p?.id || id),
                type,
                name: decodeHtml(p?.name || p?.title || ''),
                subtitle: decodeHtml(p?.description || ''),
                year: p?.year ? String(p.year) : '',
                coverUrl: Array.isArray(p?.image) ? p.image[p.image.length - 1]?.url || '' : '',
              },
              tracks: (Array.isArray(p?.songs) ? p.songs : []).map(mapThirdPartySong),
            });
          }
          if (type === 'artist') {
            return jsonResponse({
              id: String(p?.id || id),
              name: decodeHtml(p?.name || 'Artist'),
              bio: decodeHtml(p?.bio?.[0]?.text || ''),
              fanCount: Number(p?.fanCount || 0) || 0,
              followerCount: Number(p?.followerCount || 0) || 0,
              isVerified: Boolean(p?.isVerified),
              coverUrl: Array.isArray(p?.image) ? p.image[p.image.length - 1]?.url || '' : '',
              topSongs: (Array.isArray(p?.topSongs) ? p.topSongs : []).map(mapThirdPartySong),
              topAlbums: (Array.isArray(p?.topAlbums) ? p.topAlbums : []).map((a: any) => ({
                id: String(a?.id || ''),
                name: decodeHtml(a?.name || a?.title || 'Album'),
                artist: decodeHtml(p?.name || ''),
                year: a?.year ? String(a.year) : '',
                coverUrl: Array.isArray(a?.image) ? a.image[a.image.length - 1]?.url || '' : '',
              })),
              singles: (Array.isArray(p?.singles) ? p.singles : []).map((a: any) => ({
                id: String(a?.id || ''),
                name: decodeHtml(a?.name || a?.title || 'Single'),
                artist: decodeHtml(p?.name || ''),
                year: a?.year ? String(a.year) : '',
                coverUrl: Array.isArray(a?.image) ? a.image[a.image.length - 1]?.url || '' : '',
                type: 'Single',
              })),
              latestRelease: [],
              featuredPlaylists: [],
              similarArtists: [],
            });
          }
          if (type === 'suggestions') {
            return jsonResponse({
              tracks: (Array.isArray(p) ? p : Array.isArray(p?.results) ? p.results : []).map(mapThirdPartySong),
            });
          }
        }
      }
    } catch {
      // Fall back to JioSaavn direct below
    }
  }

  try {
    if (type === 'albums') return jsonResponse({ items: await searchAlbumsDirect(q, limit) });
    if (type === 'playlists') return jsonResponse({ items: await searchPlaylistsDirect(q, limit) });
    if (type === 'artists') return jsonResponse({ items: await searchArtistsDirect(q, limit) });
    if (type === 'album' && id) return jsonResponse((await getAlbumByIdDirect(id)) || { items: [], tracks: [] });
    if (type === 'playlist' && id) return jsonResponse((await getPlaylistByIdDirect(id)) || { items: [], tracks: [] });
    if (type === 'artist' && id) return jsonResponse((await getArtistByIdDirect(id)) || { items: [], tracks: [] });
    if (type === 'suggestions' && id) return jsonResponse({ tracks: await getSuggestionsDirect(id, limit) });
    return jsonResponse({ error: 'Invalid catalog type or missing id' }, 400);
  } catch {
    return jsonResponse({ items: [], tracks: [] });
  }
}

export async function handleTracksRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const limit = parseInt(url.searchParams.get('limit') || '15', 10) || 15;
  const offset = parseInt(url.searchParams.get('offset') || '0', 10) || 0;
  const tag = (url.searchParams.get('tag') || 'all').toLowerCase();
  const languageParam = (url.searchParams.get('language') || '').trim().toLowerCase();

  if (tag === 'trending' || tag === 'new-releases' || tag === 'new_releases') {
    const lang = languageParam || 'hindi';
    const query = tag === 'trending' ? `trending ${lang}` : `new releases ${lang}`;
    const rawTracks = await searchSongsDirect(query, limit);
    return jsonResponse({
      tracks: rawTracks.slice(0, limit).map(({ language: _lg, ...rest }) => rest),
      provider: 'jiosaavn-direct',
      hasJamendoKey: Boolean(getEnv(env, 'JAMENDO_CLIENT_ID')),
    });
  }

  const payload = await getCatalogTracks({
    jamendoClientId: getEnv(env, 'JAMENDO_CLIENT_ID'),
    limit,
    offset,
    tag,
  });
  return jsonResponse(payload);
}

export async function handleLyricsRequest(req: Request): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  const url = new URL(req.url);
  const title = url.searchParams.get('title') || '';
  const artist = url.searchParams.get('artist') || '';
  if (!title.trim()) return jsonResponse({ error: 'Missing title parameter' }, 400);
  const lyrics = await fetchSyncedLyrics(title, artist);
  return jsonResponse(lyrics);
}

export async function handleCanvasRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  try {
    const url = new URL(req.url);
    const trackId = url.searchParams.get('trackId') || url.searchParams.get('id') || '';
    const title = url.searchParams.get('title') || '';
    const artist = url.searchParams.get('artist') || '';
    const result = await Promise.race([
      resolveCanvasVideo({
        trackId,
        title,
        artist,
        canvasApiBase: getEnv(env, 'CANVAS_API_BASE'),
      }),
      new Promise<{ canvasUrl: null; source: null }>((resolve) =>
        setTimeout(() => resolve({ canvasUrl: null, source: null }), 4500)
      ),
    ]);
    return jsonResponse(result, 200);
  } catch {
    return jsonResponse({ canvasUrl: null, source: null }, 200);
  }
}

export async function handleRecommendationsRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  try {
    const url = new URL(req.url);
    let body: any = {};
    if (req.method === 'POST') {
      try {
        body = await req.json();
      } catch {
        body = {};
      }
    }

    const parseCsv = (val: string | null): string[] =>
      val
        ? val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    const payload = await generateRecommendations({
      trackId: String(body?.trackId || body?.id || url.searchParams.get('trackId') || url.searchParams.get('id') || ''),
      title: String(body?.title || url.searchParams.get('title') || ''),
      artist: String(body?.artist || url.searchParams.get('artist') || ''),
      album: String(body?.album || url.searchParams.get('album') || ''),
      year: String(body?.year || url.searchParams.get('year') || ''),
      language: String(body?.language || url.searchParams.get('language') || ''),
      genre: String(body?.genre || url.searchParams.get('genre') || ''),
      mood: String(body?.mood || url.searchParams.get('mood') || ''),
      localHour:
        body?.localHour !== undefined
          ? Number(body.localHour)
          : url.searchParams.get('localHour') !== null
          ? Number(url.searchParams.get('localHour'))
          : undefined,
      recentIds: Array.isArray(body?.recentIds) ? body.recentIds : parseCsv(url.searchParams.get('recentIds')),
      recentTitles: Array.isArray(body?.recentTitles) ? body.recentTitles : parseCsv(url.searchParams.get('recentTitles')),
      likeCountsByArtist:
        body?.likeCountsByArtist && typeof body.likeCountsByArtist === 'object'
          ? body.likeCountsByArtist
          : {},
      skipCountsByArtist:
        body?.skipCountsByArtist && typeof body.skipCountsByArtist === 'object'
          ? body.skipCountsByArtist
          : {},
      likedGenres: Array.isArray(body?.likedGenres) ? body.likedGenres : parseCsv(url.searchParams.get('likedGenres')),
      likedArtists: Array.isArray(body?.likedArtists) ? body.likedArtists : parseCsv(url.searchParams.get('likedArtists')),
      followedArtists: Array.isArray(body?.followedArtists)
        ? body.followedArtists
        : parseCsv(url.searchParams.get('followedArtists')),
      preferredLanguages: Array.isArray(body?.preferredLanguages)
        ? body.preferredLanguages
        : parseCsv(url.searchParams.get('preferredLanguages')),
      preferredMoods: Array.isArray(body?.preferredMoods)
        ? body.preferredMoods
        : parseCsv(url.searchParams.get('preferredMoods')),
      strictArtist: String(body?.strictArtist || url.searchParams.get('strictArtist') || ''),
      limit: Number(body?.limit || url.searchParams.get('limit') || 12) || 12,
    });

    return jsonResponse(payload, 200);
  } catch {
    return jsonResponse({ tracks: [], meta: null }, 200);
  }
}

export async function handleStreamRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'GET' && req.method !== 'HEAD') return jsonResponse({ error: 'Method Not Allowed' }, 405);

  const reqUrl = new URL(req.url);
  const rawUrl = reqUrl.searchParams.get('url') || undefined;
  const extraHosts = getEnv(env, 'ALLOWED_AUDIO_HOSTS');
  if (!rawUrl || !isAllowedAudioHost(rawUrl, extraHosts)) {
    return jsonResponse({ error: 'Invalid or disallowed audio stream URL.' }, 400);
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Referer: 'https://www.jiosaavn.com/',
    Accept: '*/*',
  };
  const rangeHeader = req.headers.get('range');
  if (rangeHeader) upstreamHeaders['Range'] = rangeHeader;

  try {
    let upstreamRes = await fetch(rawUrl, {
      method: req.method,
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: req.signal,
    });

    let probedTotalLength: string | null = null;
    if (
      req.method === 'HEAD' &&
      ((!upstreamRes.ok && upstreamRes.status !== 206) || !upstreamRes.headers.get('content-length'))
    ) {
      const probeRes = await fetch(rawUrl, {
        method: 'GET',
        headers: { ...upstreamHeaders, Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: req.signal,
      });
      if (probeRes.ok || probeRes.status === 206) {
        const cr = probeRes.headers.get('content-range');
        if (cr && cr.includes('/')) {
          const total = cr.split('/')[1]?.trim();
          if (total && total !== '*') probedTotalLength = total;
        }
        if (!probedTotalLength) probedTotalLength = probeRes.headers.get('content-length');
        await probeRes.body?.cancel().catch(() => {});
        upstreamRes = probeRes;
      }
    }

    if (upstreamRes.status === 416) {
      return new Response(null, {
        status: 416,
        headers: { ...CORS_HEADERS, 'Content-Range': upstreamRes.headers.get('content-range') || 'bytes */*' },
      });
    }
    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return jsonResponse({ error: `Upstream audio status ${upstreamRes.status}` }, 502);
    }
    if (upstreamRes.url && !isAllowedAudioHost(upstreamRes.url, extraHosts)) {
      return jsonResponse({ error: 'Redirected host is not allowed.' }, 403);
    }

    const headers = new Headers(CORS_HEADERS);
    headers.set('Content-Type', upstreamRes.headers.get('content-type') || 'audio/mp4');
    headers.set('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
    headers.set('Cache-Control', 'public, max-age=300');
    const contentLength =
      req.method === 'HEAD' && probedTotalLength ? probedTotalLength : upstreamRes.headers.get('content-length');
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentLength) headers.set('Content-Length', contentLength);
    if (req.method !== 'HEAD' && contentRange) headers.set('Content-Range', contentRange);

    return new Response(req.method === 'HEAD' ? null : upstreamRes.body, {
      status: req.method === 'HEAD' ? 200 : upstreamRes.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return new Response(null, { status: 499, headers: CORS_HEADERS });
    return jsonResponse({ error: 'Audio stream failed', details: err?.message }, 502);
  }
}

export async function handlePinterestRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  try {
    const url = new URL(req.url);
    const boardUrl = url.searchParams.get('boardUrl') || getEnv(env, 'PINTEREST_BOARD_URL') || undefined;
    const images = await fetchPinterestBoardImages(boardUrl);
    return jsonResponse({ images, count: images.length });
  } catch (e: any) {
    return jsonResponse({ error: e?.message || 'Failed', images: [] }, 500);
  }
}

export async function handleMoodPlaylistRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method Not Allowed' }, 405);
  try {
    const body: any = await req.json();
    const result = await generateMoodPlaylist(
      body?.mood,
      body?.place,
      getEnv(env, 'GEMINI_API_KEY'),
      getEnv(env, 'YOUTUBE_API_KEY')
    );
    return jsonResponse(result);
  } catch (e: any) {
    const msg = e?.message || 'Failed to generate mood playlist';
    const status = msg.includes('Server misconfiguration') || msg.includes('Missing mood') ? 400 : 500;
    return jsonResponse({ error: msg }, status);
  }
}

export async function routeApiRequest(req: Request, env: EdgeEnv = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  const pathname = new URL(req.url).pathname.replace(/\/+$/, '');
  if (pathname === '/api/music/search') return handleSearchRequest(req, env);
  if (pathname === '/api/music/resolve') return handleResolveRequest(req, env);
  if (pathname === '/api/music/catalog') return handleCatalogRequest(req, env);
  if (pathname === '/api/music/tracks') return handleTracksRequest(req, env);
  if (pathname === '/api/music/lyrics') return handleLyricsRequest(req);
  if (pathname === '/api/music/canvas') return handleCanvasRequest(req, env);
  if (pathname === '/api/music/recommendations' || pathname === '/api/music/recommendationEngine') {
    return handleRecommendationsRequest(req);
  }
  if (pathname === '/api/music/stream') return handleStreamRequest(req, env);
  if (pathname === '/api/pinterest-board') return handlePinterestRequest(req, env);
  if (pathname === '/api/mood-playlist') return handleMoodPlaylistRequest(req, env);
  return jsonResponse({ error: 'API route not found' }, 404);
}
