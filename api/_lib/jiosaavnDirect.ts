// api/_lib/jiosaavnDirect.ts
// Zero-dependency Web-Standard JioSaavn client for Cloudflare Workers/Pages, Vercel Edge, and Node.

import { jiosaavnCircuitBreaker } from '../../lib/circuitBreaker.js';
import { serverLruCache } from '../../lib/cache.js';
import { logEdgeError } from '../../lib/validation.js';

export { jiosaavnCircuitBreaker };

const ENC_CACHE_PREFIX = 'tm:v1:jio:enc:';
const ENC_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedSongEncEntry {
  id: string;
  enc: string;
  is320: string | boolean;
  title: string;
  artist: string;
  album: string;
  duration: string;
  coverUrl: string;
}

function rememberSongEnc(item: any): void {
  const id = String(item?.id || '').trim();
  const enc = String(item?.more_info?.encrypted_media_url || item?.encrypted_media_url || '').trim();
  if (!id || !enc) return;
  const entry: CachedSongEncEntry = {
    id,
    enc,
    is320: item?.more_info?.['320kbps'] ?? item?.['320kbps'] ?? false,
    title: decodeHtml(item?.title || item?.song || ''),
    artist: pickArtistNames(item),
    album: decodeHtml(item?.more_info?.album || item?.album || ''),
    duration: formatSec(item?.more_info?.duration || item?.duration),
    coverUrl: upgradeImage(item?.image),
  };
  serverLruCache.set(`${ENC_CACHE_PREFIX}${id}`, entry, {
    ttlMs: ENC_CACHE_TTL_MS,
    staleTtlMs: ENC_CACHE_TTL_MS,
    endpoint: 'jio-enc',
    tags: ['jio-enc', `resolve:${id}`],
  });
}

function getRememberedSongEnc(id: string): CachedSongEncEntry | null {
  const hit = serverLruCache.getEntry(`${ENC_CACHE_PREFIX}${id.trim()}`);
  return hit && hit.state === 'FRESH' ? (hit.entry.value as CachedSongEncEntry) : null;
}

const JIOSAAVN_API = 'https://www.jiosaavn.com/api.php';
const COMMON_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Referer: 'https://www.jiosaavn.com/',
  Accept: 'application/json',
};

export function decodeHtml(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/â€™|â€˜/g, "'")
    .replace(/â€“|â€”/g, '-')
    .replace(/â€¢/g, '•')
    .replace(/â€¦/g, '...')
    .replace(/â€œ|â€\u009d|â€/g, '"')
    .replace(/Â\s?/g, ' ');
}

export function upgradeImage(img: unknown): string {
  if (typeof img !== 'string') return '';
  return img.replace(/([_-])(?:50x50|150x150)(\.[a-z0-9]+)$/i, '$1500x500$2');
}

export function formatSec(sec: unknown): string {
  const num = Number(sec);
  if (!Number.isFinite(num) || num <= 0) return '';
  const mins = Math.floor(num / 60);
  const secs = Math.floor(num % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function pickArtistNames(item: any): string {
  const primary = item?.more_info?.artistMap?.primary_artists;
  if (Array.isArray(primary) && primary.length > 0) {
    return decodeHtml(primary.map((a: any) => a?.name).filter(Boolean).join(', '));
  }
  const all = item?.more_info?.artistMap?.artists;
  if (Array.isArray(all) && all.length > 0) {
    return decodeHtml(
      all
        .slice(0, 3)
        .map((a: any) => a?.name)
        .filter(Boolean)
        .join(', ')
    );
  }
  if (typeof item?.subtitle === 'string' && item.subtitle.includes(' - ')) {
    return decodeHtml(item.subtitle.split(' - ')[0].trim());
  }
  return decodeHtml(item?.more_info?.music || item?.primary_artists || item?.singers || 'Unknown Artist');
}

export async function generateDirectAudioUrl(encryptedMediaUrl?: string, is320?: string | boolean): Promise<string | null> {
  if (!encryptedMediaUrl) return null;
  const bitrates = is320 === 'true' || is320 === true ? ['320', '160'] : ['160', '320'];
  for (const br of bitrates) {
    try {
      const url = `${JIOSAAVN_API}?__call=song.generateAuthToken&url=${encodeURIComponent(
        encryptedMediaUrl
      )}&bitrate=${br}&api_version=4&_format=json&ctx=web6dot0&_marker=0`;
      const result = await fetchJioSaavnJson<any>(url, { stage: 'generateAuthToken' });
      if (result.circuitOpen) return null;
      if (!result.ok || !result.data) continue;
      const authUrl = String(result.data?.auth_url || '');
      if (authUrl.startsWith('http')) {
        const parsed = new URL(authUrl);
        return `https://aac.saavncdn.com${parsed.pathname}`;
      }
    } catch (err) {
      logEdgeError('jiosaavn', 'generateDirectAudioUrl', err);
    }
  }
  return null;
}

function pickArtistRefs(item: any): Array<{ id: string; name: string }> {
  const primary = item?.more_info?.artistMap?.primary_artists;
  const fallback = item?.more_info?.artistMap?.artists;
  const list = Array.isArray(primary) && primary.length > 0 ? primary : Array.isArray(fallback) ? fallback : [];
  const seen = new Set<string>();
  const refs: Array<{ id: string; name: string }> = [];
  for (const a of list) {
    const id = String(a?.id || '').trim();
    const name = decodeHtml(a?.name || '').trim();
    const low = name.toLowerCase();
    if (!id || !name || seen.has(low)) continue;
    seen.add(low);
    refs.push({ id, name });
    if (refs.length >= 6) break;
  }
  return refs;
}

function mapDirectSong(item: any, resolvedUrl?: string) {
  rememberSongEnc(item);
  const id = String(item?.id || '');
  const stream = resolvedUrl || '';
  const artistRefs = pickArtistRefs(item);
  const rawPlayCount = String(
    item?.play_count ?? item?.more_info?.play_count ?? item?.playCount ?? '0'
  ).replace(/,/g, '');
  return {
    id,
    track_id: id,
    youtubeId: id,
    title: decodeHtml(item?.title || item?.song || 'Unknown Track'),
    artist: pickArtistNames(item),
    ...(artistRefs.length > 0 ? { artistRefs } : {}),
    album: decodeHtml(item?.more_info?.album || item?.album || 'Single'),
    year: item?.year ? String(item.year) : '',
    duration: formatSec(item?.more_info?.duration || item?.duration),
    coverUrl: upgradeImage(item?.image),
    rawAudioUrl: stream,
    stream_url: stream,
    audioUrl: stream || '',
    lyricsSnippet: '',
    playCount: Number(rawPlayCount) || 0,
    language: String(item?.language || '').toLowerCase(),
  };
}

export async function searchSongsDirect(query: string, limit = 20, page = 1) {
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const perPage = Math.min(40, Math.max(limit * 2, 24));
  const url = `${JIOSAAVN_API}?__call=search.getResults&p=${safePage}&q=${encodeURIComponent(
    query
  )}&n=${perPage}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
  const result = await fetchJioSaavnJson<any>(url, { stage: 'searchSongsDirect' });
  if (!result.ok || !result.data) return [];
  const list = Array.isArray(result.data?.results) ? result.data.results : [];
  return list.map((item: any) => mapDirectSong(item));
}

export async function searchArtistsDirect(query: string, limit = 4) {
  const url = `${JIOSAAVN_API}?__call=search.getArtistResults&q=${encodeURIComponent(
    query
  )}&n=${Math.max(limit * 2, 8)}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
  const result = await fetchJioSaavnJson<any>(url, { stage: 'searchArtistsDirect' });
  if (!result.ok || !result.data) return [];
  const list = Array.isArray(result.data?.results) ? result.data.results : [];
  return list
    .filter((a: any) => a?.id && a?.name && !String(a?.image || '').includes('artist-default-'))
    .slice(0, limit)
    .map((a: any) => ({
      id: String(a.id),
      name: decodeHtml(a.name),
      coverUrl: upgradeImage(a.image),
      role: 'Artist',
    }));
}

export async function searchAlbumsDirect(query: string, limit = 12) {
  const url = `${JIOSAAVN_API}?__call=search.getAlbumResults&q=${encodeURIComponent(
    query
  )}&n=${limit}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
  const result = await fetchJioSaavnJson<any>(url, { stage: 'searchAlbumsDirect' });
  if (!result.ok || !result.data) return [];
  const list = Array.isArray(result.data?.results) ? result.data.results : [];
  return list.map((a: any) => ({
    id: String(a?.id || ''),
    name: decodeHtml(a?.title || a?.name || 'Unknown Album'),
    artist: decodeHtml(a?.more_info?.music || a?.subtitle || 'Various Artists'),
    year: a?.year ? String(a.year) : '',
    coverUrl: upgradeImage(a?.image),
  }));
}

export async function searchPlaylistsDirect(query: string, limit = 12) {
  const url = `${JIOSAAVN_API}?__call=search.getPlaylistResults&q=${encodeURIComponent(
    query
  )}&n=${limit}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
  const result = await fetchJioSaavnJson<any>(url, { stage: 'searchPlaylistsDirect' });
  if (!result.ok || !result.data) return [];
  const list = Array.isArray(result.data?.results) ? result.data.results : [];
  return list.map((p: any) => ({
    id: String(p?.id || ''),
    name: decodeHtml(p?.title || p?.name || 'Playlist'),
    subtitle: p?.more_info?.song_count ? `${p.more_info.song_count} songs` : 'Curated Playlist',
    coverUrl: upgradeImage(p?.image),
  }));
}

export async function resolveSongByIdDirect(id: string, fallbackTitle?: string, fallbackArtist?: string) {
  const cachedEnc = getRememberedSongEnc(id);
  if (cachedEnc?.enc) {
    const fastUrl = await generateDirectAudioUrl(cachedEnc.enc, cachedEnc.is320);
    if (fastUrl) {
      return {
        id: cachedEnc.id || id,
        title: cachedEnc.title || fallbackTitle || 'Unknown Track',
        artist: cachedEnc.artist || fallbackArtist || 'Unknown Artist',
        album: cachedEnc.album || '',
        duration: cachedEnc.duration || '',
        coverUrl: cachedEnc.coverUrl || '',
        rawAudioUrl: fastUrl,
        audioUrl: fastUrl,
        source: 'jiosaavn-direct',
      };
    }
  }

  const data = await fetchJioSaavnSongDetailsDirect(id, 4200);
  if (!data) return null;
  const item = Array.isArray(data?.songs) ? data.songs[0] : data?.[id];
  if (!item) return null;
  rememberSongEnc(item);
  const enc = item?.more_info?.encrypted_media_url || item?.encrypted_media_url;
  const rawAudioUrl = await generateDirectAudioUrl(enc, item?.more_info?.['320kbps'] || item?.['320kbps']);
  if (!rawAudioUrl) return null;
  return {
    id: String(item?.id || id),
    title: decodeHtml(item?.title || item?.song || fallbackTitle || 'Unknown Track'),
    artist: pickArtistNames(item) || fallbackArtist || 'Unknown Artist',
    album: decodeHtml(item?.more_info?.album || item?.album || ''),
    duration: formatSec(item?.more_info?.duration || item?.duration),
    coverUrl: upgradeImage(item?.image),
    rawAudioUrl,
    audioUrl: rawAudioUrl,
    source: 'jiosaavn-direct',
  };
}

export async function resolveSongsBatchDirect(ids: string[]): Promise<Record<string, any>> {
  const cleanIds = Array.from(new Set(ids.map((s) => s.trim()).filter(Boolean))).slice(0, 8);
  const resolvedMap: Record<string, any> = {};
  if (cleanIds.length === 0) return resolvedMap;

  const entryById = new Map<string, CachedSongEncEntry>();
  const missingIds: string[] = [];
  for (const id of cleanIds) {
    const cached = getRememberedSongEnc(id);
    if (cached?.enc) {
      entryById.set(id, cached);
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length > 0 && jiosaavnCircuitBreaker.getState() !== 'OPEN') {
    const batchData = await fetchJioSaavnSongDetailsDirect<any>(missingIds.join(','), 4200);
    const songs = Array.isArray(batchData?.songs)
      ? batchData.songs
      : missingIds.map((mid) => batchData?.[mid]).filter(Boolean);
    for (const item of songs) {
      rememberSongEnc(item);
      const sid = String(item?.id || '').trim();
      const enc = String(item?.more_info?.encrypted_media_url || item?.encrypted_media_url || '').trim();
      if (sid && enc) {
        entryById.set(sid, {
          id: sid,
          enc,
          is320: item?.more_info?.['320kbps'] ?? item?.['320kbps'] ?? false,
          title: decodeHtml(item?.title || item?.song || 'Unknown Track'),
          artist: pickArtistNames(item) || 'Unknown Artist',
          album: decodeHtml(item?.more_info?.album || item?.album || ''),
          duration: formatSec(item?.more_info?.duration || item?.duration),
          coverUrl: upgradeImage(item?.image),
        });
      }
    }
  }

  await Promise.all(
    Array.from(entryById.entries()).map(async ([sid, entry]) => {
      const rawAudioUrl = await generateDirectAudioUrl(entry.enc, entry.is320);
      if (!rawAudioUrl) return;
      resolvedMap[sid] = {
        id: entry.id || sid,
        title: entry.title || 'Unknown Track',
        artist: entry.artist || 'Unknown Artist',
        album: entry.album || '',
        duration: entry.duration || '',
        coverUrl: entry.coverUrl || '',
        rawAudioUrl,
        audioUrl: rawAudioUrl,
        source: 'jiosaavn-direct',
      };
    })
  );

  return resolvedMap;
}

export async function getAlbumByIdDirect(id: string) {
  const url = `${JIOSAAVN_API}?__call=content.getAlbumDetails&albumid=${encodeURIComponent(
    id
  )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
  const result = await fetchJioSaavnJson<any>(url, { stage: 'getAlbumByIdDirect' });
  if (!result.ok || !result.data) return null;
  const data = result.data;
  const rawSongs = Array.isArray(data?.list) ? data.list : [];
  return {
    details: {
      id: String(data?.id || id),
      type: 'album' as const,
      name: decodeHtml(data?.title || data?.name || 'Album'),
      subtitle: decodeHtml(data?.subtitle || ''),
      year: data?.year ? String(data.year) : '',
      coverUrl: upgradeImage(data?.image),
    },
    tracks: rawSongs.map((s: any) => mapDirectSong(s)),
  };
}

export async function getPlaylistByIdDirect(id: string) {
  const url = `${JIOSAAVN_API}?__call=playlist.getDetails&listid=${encodeURIComponent(
    id
  )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
  const result = await fetchJioSaavnJson<any>(url, { stage: 'getPlaylistByIdDirect' });
  if (!result.ok || !result.data) return null;
  const data = result.data;
  const rawSongs = Array.isArray(data?.list) ? data.list : [];
  return {
    details: {
      id: String(data?.id || id),
      type: 'playlist' as const,
      name: decodeHtml(data?.title || data?.name || 'Playlist'),
      subtitle: data?.list_count ? `${data.list_count} songs` : decodeHtml(data?.subtitle || ''),
      year: '',
      coverUrl: upgradeImage(data?.image),
    },
    tracks: rawSongs.map((s: any) => mapDirectSong(s)),
  };
}

export async function fetchJioSaavnJson<T = any>(
  url: string,
  opts: { timeoutMs?: number; retries?: number; stage?: string } = {}
): Promise<{ ok: boolean; data: T | null; status: number; circuitOpen: boolean }> {
  const timeoutMs = opts.timeoutMs ?? 4200;
  const maxRetries = opts.retries ?? 1;
  const stage = opts.stage || 'fetch';

  if (!jiosaavnCircuitBreaker.canExecute()) {
    return { ok: false, data: null, status: 503, circuitOpen: true };
  }

  // Strictly run a single probe in HALF_OPEN mode (no retry loops when probing recovery)
  const effectiveRetries = jiosaavnCircuitBreaker.getState() === 'HALF_OPEN' ? 0 : maxRetries;

  for (let attempt = 0; attempt <= effectiveRetries; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        headers: COMMON_HEADERS,
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (res.status === 429 || res.status >= 500) {
        jiosaavnCircuitBreaker.recordFailure(`http_${res.status}`);
        logEdgeError('jiosaavn', stage, `Upstream returned HTTP ${res.status}`, { attempt });
        if (attempt === effectiveRetries || !jiosaavnCircuitBreaker.canExecute()) {
          return { ok: false, data: null, status: res.status, circuitOpen: jiosaavnCircuitBreaker.getState() === 'OPEN' };
        }
        continue;
      }

      if (!res.ok) {
        return { ok: false, data: null, status: res.status, circuitOpen: false };
      }

      const text = await res.text();
      try {
        const parsed = JSON.parse(text) as T;
        jiosaavnCircuitBreaker.recordSuccess();
        return { ok: true, data: parsed, status: res.status, circuitOpen: false };
      } catch (parseErr) {
        jiosaavnCircuitBreaker.recordFailure('invalid_json');
        logEdgeError('jiosaavn', `${stage}:parse`, parseErr, { preview: text.slice(0, 80) });
        return { ok: false, data: null, status: 502, circuitOpen: jiosaavnCircuitBreaker.getState() === 'OPEN' };
      }
    } catch (err) {
      jiosaavnCircuitBreaker.recordFailure(err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'network_error');
      logEdgeError('jiosaavn', stage, err, { attempt });
      if (attempt === effectiveRetries || !jiosaavnCircuitBreaker.canExecute()) {
        return { ok: false, data: null, status: 504, circuitOpen: jiosaavnCircuitBreaker.getState() === 'OPEN' };
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return { ok: false, data: null, status: 504, circuitOpen: jiosaavnCircuitBreaker.getState() === 'OPEN' };
}

export async function fetchJioSaavnSongDetailsDirect<T = any>(
  pidsCsv: string,
  timeoutMs = 3800
): Promise<T | null> {
  const cleanPids = String(pidsCsv || '').trim();
  if (!cleanPids) return null;
  const url = `${JIOSAAVN_API}?__call=song.getDetails&pids=${encodeURIComponent(
    cleanPids
  )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
  const result = await fetchJioSaavnJson<T>(url, {
    timeoutMs,
    retries: 0,
    stage: 'song.getDetails',
  });
  return result.ok ? result.data : null;
}

export const ALAN_WALKER_TOP_SONGS = [
  {
    id: 'WsHtbZuu',
    track_id: 'WsHtbZuu',
    youtubeId: 'WsHtbZuu',
    title: 'Faded',
    artist: 'Alan Walker',
    album: 'Different World',
    year: '2018',
    duration: '3:32',
    coverUrl: 'https://c.saavncdn.com/562/Different-World-English-2018-20181130144209-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 137271947,
    language: 'english',
  },
  {
    id: 'BPQTGcTh',
    track_id: 'BPQTGcTh',
    youtubeId: 'BPQTGcTh',
    title: 'On My Way',
    artist: 'Alan Walker, Sabrina Carpenter, Farruko',
    album: 'World Of Walker',
    year: '2021',
    duration: '3:19',
    coverUrl: 'https://c.saavncdn.com/935/World-Of-Walker-Unknown-2021-20211126205629-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 130140742,
    language: 'english',
  },
  {
    id: 'rE_g9GJw',
    track_id: 'rE_g9GJw',
    youtubeId: 'rE_g9GJw',
    title: 'Alone',
    artist: 'Alan Walker',
    album: 'Different World',
    year: '2018',
    duration: '2:39',
    coverUrl: 'https://c.saavncdn.com/562/Different-World-English-2018-20181130144209-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 61623472,
    language: 'english',
  },
  {
    id: 'Rl5YltJX',
    track_id: 'Rl5YltJX',
    youtubeId: 'Rl5YltJX',
    title: 'Headlights (feat. KIDDO)',
    artist: 'Alok, Alan Walker',
    album: 'Headlights (feat. KIDDO)',
    year: '2022',
    duration: '2:38',
    coverUrl: 'https://c.saavncdn.com/723/Headlights-feat-KIDDO--English-2022-20220215120150-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 14107598,
    language: 'english',
  },
  {
    id: 'QW2Cc9f_',
    track_id: 'QW2Cc9f_',
    youtubeId: 'QW2Cc9f_',
    title: 'Ignite',
    artist: 'Alan Walker, Julie Bergan, K-391',
    album: 'Ignite',
    year: '2018',
    duration: '3:30',
    coverUrl: 'https://c.saavncdn.com/014/Ignite-English-2018-20261216182846-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 36055939,
    language: 'english',
  },
  {
    id: 'UT7zhBDm',
    track_id: 'UT7zhBDm',
    youtubeId: 'UT7zhBDm',
    title: 'The Spectre',
    artist: 'Alan Walker',
    album: 'The Spectre',
    year: '2017',
    duration: '3:13',
    coverUrl: 'https://c.saavncdn.com/532/The-Spectre-English-2017-20170831185520-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 29587483,
    language: 'english',
  },
  {
    id: '_4uRqIo1',
    track_id: '_4uRqIo1',
    youtubeId: '_4uRqIo1',
    title: 'Darkside',
    artist: 'Alan Walker, Au/Ra, Tomine Harket',
    album: 'Different World',
    year: '2018',
    duration: '3:31',
    coverUrl: 'https://c.saavncdn.com/562/Different-World-English-2018-20181130144209-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 24046229,
    language: 'english',
  },
  {
    id: '8aB7Di4v',
    track_id: '8aB7Di4v',
    youtubeId: '8aB7Di4v',
    title: 'Alone, Pt. II',
    artist: 'Alan Walker, Ava Max',
    album: 'World Of Walker',
    year: '2021',
    duration: '2:59',
    coverUrl: 'https://c.saavncdn.com/935/World-Of-Walker-Unknown-2021-20211126205629-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 23080948,
    language: 'english',
  },
  {
    id: 'Zke0yHKg',
    track_id: 'Zke0yHKg',
    youtubeId: 'Zke0yHKg',
    title: 'Sing Me to Sleep',
    artist: 'Alan Walker',
    album: 'Different World',
    year: '2018',
    duration: '3:10',
    coverUrl: 'https://c.saavncdn.com/562/Different-World-English-2018-20181130144209-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 14429694,
    language: 'english',
  },
  {
    id: '1c-VGSyw',
    track_id: '1c-VGSyw',
    youtubeId: '1c-VGSyw',
    title: 'Lily',
    artist: 'Alan Walker, K-391, Emelie Hollow',
    album: 'Different World',
    year: '2018',
    duration: '3:15',
    coverUrl: 'https://c.saavncdn.com/562/Different-World-English-2018-20181130144209-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 9114339,
    language: 'english',
  },
];

const ATIF_ASLAM_IMAGE =
  'https://cdn-images.dzcdn.net/images/artist/0ea90444148fff9c11d77f06a344724e/500x500-000000-80-0-0.jpg';
const RAHAT_FATEH_IMAGE =
  'https://cdn-images.dzcdn.net/images/artist/8263c6e6e75baf8387ad258459021f78/500x500-000000-80-0-0.jpg';

const ATIF_ASLAM_FALLBACK_SONGS = [
  {
    id: 'W4TvfxU4',
    track_id: 'W4TvfxU4',
    youtubeId: 'W4TvfxU4',
    title: 'KINARAY',
    artist: 'Atif Aslam',
    album: 'KINARAY',
    year: '2025',
    duration: '5:42',
    coverUrl: 'https://c.saavncdn.com/335/KINARAY-Urdu-2025-20260822132521-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 1500000,
    language: 'hindi',
  },
  {
    id: 'RvUDTgxf',
    track_id: 'RvUDTgxf',
    youtubeId: 'RvUDTgxf',
    title: "O'Meri Laila - Radio Version",
    artist: 'Atif Aslam, Joi Barua',
    album: 'Laila Majnu',
    year: '2018',
    duration: '3:11',
    coverUrl: 'https://c.saavncdn.com/334/Laila-Majnu-Hindi-2018-20190506111426-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 12000000,
    language: 'hindi',
  },
  {
    id: '0SHkdyAs',
    track_id: '0SHkdyAs',
    youtubeId: '0SHkdyAs',
    title: 'Tere Sang Yaara',
    artist: 'Atif Aslam, Arko, Manoj Muntashir',
    album: 'Rustom',
    year: '2016',
    duration: '4:46',
    coverUrl: 'https://c.saavncdn.com/232/Next-On-Repeat-Hindi-2026-20260818072141-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 45000000,
    language: 'hindi',
  },
  {
    id: 'MpNsN4UT',
    track_id: 'MpNsN4UT',
    youtubeId: 'MpNsN4UT',
    title: 'Tu Jaane Na (Reprise)',
    artist: 'Pritam, Soham (Atif Aslam Classic)',
    album: 'Ajab Prem Ki Ghazab Kahani',
    year: '2009',
    duration: '5:33',
    coverUrl: 'https://c.saavncdn.com/792/Ajab-Prem-Ki-Ghazab-Kahani-Hindi-2009-20261215223720-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 28000000,
    language: 'hindi',
  },
  {
    id: '9_-n9cPL',
    track_id: '9_-n9cPL',
    youtubeId: '9_-n9cPL',
    title: 'Main Rang Sharbaton Ka (Reprise)',
    artist: 'Arijit Singh, Pritam',
    album: 'Phata Poster Nikhla Hero',
    year: '2013',
    duration: '4:37',
    coverUrl: 'https://c.saavncdn.com/330/Phata-Poster-Nikhla-Hero-Hindi-2013-20261223163733-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 31000000,
    language: 'hindi',
  },
  {
    id: '7a2O2B4f',
    track_id: '7a2O2B4f',
    youtubeId: '7a2O2B4f',
    title: 'Dil Diyan Gallan (Unplugged)',
    artist: 'Vishal & Shekhar, Neha Bhasin, Irshad Kamil',
    album: 'Tiger Zinda Hai',
    year: '2017',
    duration: '4:03',
    coverUrl: 'https://c.saavncdn.com/351/Tiger-Zinda-Hai-Hindi-2017-20171212-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 26000000,
    language: 'hindi',
  },
  {
    id: 'injzG32Z',
    track_id: 'injzG32Z',
    youtubeId: 'injzG32Z',
    title: 'Baarish',
    artist: 'Ash King, Shashaa Tirupati',
    album: 'Half Girlfriend',
    year: '2017',
    duration: '4:36',
    coverUrl: 'https://c.saavncdn.com/441/Half-Girlfriend-Hindi-2017-20180622-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 29000000,
    language: 'hindi',
  },
  {
    id: 'UgcyvkXR',
    track_id: 'UgcyvkXR',
    youtubeId: 'UgcyvkXR',
    title: 'Musafir Reprise',
    artist: 'Palash Muchhal',
    album: 'Sweetiee Weds NRI',
    year: '2017',
    duration: '5:15',
    coverUrl: 'https://c.saavncdn.com/047/Sweetiee-Weds-NRI-Full-Hindi-2017-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 18000000,
    language: 'hindi',
  },
  {
    id: 'tabtXrhO',
    track_id: 'tabtXrhO',
    youtubeId: 'tabtXrhO',
    title: 'Khair Mangda',
    artist: 'Sachin-Jigar',
    album: 'Dil Ki Khamoshi',
    year: '2026',
    duration: '4:17',
    coverUrl: 'https://c.saavncdn.com/555/Dil-Ki-Khamoshi-Hindi-2026-20261127143022-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 9500000,
    language: 'hindi',
  },
  {
    id: '2lrs4rN1',
    track_id: '2lrs4rN1',
    youtubeId: '2lrs4rN1',
    title: 'Atif Aslam Mashup 2',
    artist: 'Atif Aslam, Alka Yagnik',
    album: 'Atif Aslam Mashup 2',
    year: '2026',
    duration: '3:13',
    coverUrl: 'https://c.saavncdn.com/716/Atif-Aslam-Mashup-2-Hindi-2026-20261029134253-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 6000000,
    language: 'hindi',
  },
  {
    id: 'QXjANDa5',
    track_id: 'QXjANDa5',
    youtubeId: 'QXjANDa5',
    title: 'Atif Aslam Mashup',
    artist: 'Atif Aslam, Jasmeet Jamrai',
    album: 'Atif Aslam Mashup',
    year: '2023',
    duration: '5:11',
    coverUrl: 'https://c.saavncdn.com/224/Atif-Aslam-Mashup-Hindi-2023-20240408232921-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 4500000,
    language: 'hindi',
  },
];

const RAHAT_FATEH_ALI_KHAN_FALLBACK_SONGS = [
  {
    id: 'FN7RvfQc',
    track_id: 'FN7RvfQc',
    youtubeId: 'FN7RvfQc',
    title: 'Mast Qalandar',
    artist: 'Sami Yusuf, Rahat Fateh Ali Khan',
    album: 'Mast Qalandar',
    year: '2020',
    duration: '4:21',
    coverUrl: 'https://c.saavncdn.com/491/Mast-Qalandar-Punjabi-2020-20200818145823-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 2500000,
    language: 'hindi',
  },
  {
    id: 'M7hU37Gx',
    track_id: 'M7hU37Gx',
    youtubeId: 'M7hU37Gx',
    title: 'Meri Sajna Re (feat. Rahat Fateh Ali Khan)',
    artist: 'Azaan Sami Khan, Rahat Fateh Ali Khan',
    album: 'Main Tera',
    year: '2021',
    duration: '3:45',
    coverUrl: 'https://c.saavncdn.com/189/Main-Tera-Urdu-2022-20250721082734-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 1200000,
    language: 'urdu',
  },
  {
    id: 'xe58uAYu',
    track_id: 'xe58uAYu',
    youtubeId: 'xe58uAYu',
    title: 'Leh Gaya Haaseh',
    artist: 'Tarli Digital, Rahat Fateh Ali Khan',
    album: 'DigiTaal',
    year: '2012',
    duration: '5:03',
    coverUrl: 'https://c.saavncdn.com/633/DigiTaal-Punjabi-2012-20191011092814-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 900000,
    language: 'punjabi',
  },
  {
    id: 'KePsgczH',
    track_id: 'KePsgczH',
    youtubeId: 'KePsgczH',
    title: 'Teri Ore (From "Singh Is Kinng")',
    artist: 'Shreya Ghoshal, Pritam, Rahat Fateh Ali Khan',
    album: 'Singh Is Kinng',
    year: '2008',
    duration: '5:38',
    coverUrl: 'https://c.saavncdn.com/257/Shaadi-Romance-Hits-Hindi-2026-20261123171408-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 22000000,
    language: 'hindi',
  },
  {
    id: 'A95NQvij',
    track_id: 'A95NQvij',
    youtubeId: 'A95NQvij',
    title: 'Dagabaaz Re (From "Dabangg 2")',
    artist: 'Shreya Ghoshal, Sajid-Wajid, Rahat Fateh Ali Khan',
    album: 'Dabangg 2',
    year: '2012',
    duration: '4:47',
    coverUrl: 'https://c.saavncdn.com/463/Sonakshi-Sinha-Hit-Parade-Hindi-2025-20251203161453-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 19000000,
    language: 'hindi',
  },
  {
    id: 'txuUN8Iv',
    track_id: 'txuUN8Iv',
    youtubeId: 'txuUN8Iv',
    title: 'Noor E Khuda',
    artist: 'Shankar Mahadevan, Adnan Sami, Shreya Ghoshal',
    album: 'My Name Is Khan',
    year: '2010',
    duration: '6:39',
    coverUrl: 'https://c.saavncdn.com/825/My-Name-Is-Khan-Hindi-2017-20260120201421-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 15000000,
    language: 'hindi',
  },
  {
    id: 'cjIf5Peb',
    track_id: 'cjIf5Peb',
    youtubeId: 'cjIf5Peb',
    title: 'Bol Na Halke Halke',
    artist: 'Yashlok Yadav, Shrimani',
    album: 'Bol Na Halke Halke',
    year: '2025',
    duration: '4:03',
    coverUrl: 'https://c.saavncdn.com/374/Bol-Na-Halke-Halke-Hindi-2025-20251110094809-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 4000000,
    language: 'hindi',
  },
  {
    id: 'pkOwb63c',
    track_id: 'pkOwb63c',
    youtubeId: 'pkOwb63c',
    title: 'Tere Mast Mast Do Nain',
    artist: 'Crazy Rambler',
    album: 'Tere Mast Mast Do Nain',
    year: '2024',
    duration: '3:21',
    coverUrl: 'https://c.saavncdn.com/168/Tere-Mast-Mast-Do-Nain-Hindi-2024-20260427181418-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 3200000,
    language: 'hindi',
  },
  {
    id: 'mCC0tseW',
    track_id: 'mCC0tseW',
    youtubeId: 'mCC0tseW',
    title: 'Afreen Afreen',
    artist: 'Nauman Shafi',
    album: 'Afreen Afreen',
    year: '2022',
    duration: '4:25',
    coverUrl: 'https://c.saavncdn.com/728/Afreen-Afreen-Urdu-2022-20220802031813-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 2800000,
    language: 'urdu',
  },
  {
    id: 'AuUXmqkg',
    track_id: 'AuUXmqkg',
    youtubeId: 'AuUXmqkg',
    title: 'Zaroori Tha',
    artist: 'Digbijoy Acharjee',
    album: 'Zaroori Tha',
    year: '2025',
    duration: '3:16',
    coverUrl: 'https://c.saavncdn.com/174/Zaroori-Tha-Hindi-2025-20250615053342-500x500.jpg',
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: 2100000,
    language: 'hindi',
  },
];

function isGenuineArtistTrack(song: any, exactArtistName: string): boolean {
  const artistStr = String(song?.artist || '').toLowerCase();
  const titleStr = String(song?.title || '').toLowerCase();
  const target = exactArtistName.toLowerCase();
  if (/dhun|swaminarayan|calming cadence|\(irn\)|laundry|cubing|wedding crashers|autumn song|dreamy dynamics|atif siddiqi|aslams cat|atif aslam songs/i.test(`${titleStr} ${artistStr}`)) {
    return false;
  }
  const tokens = artistStr
    .split(/[,&/]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return tokens.some((tok) => tok === target || (target === 'atif aslam' && tok === 'aslam atif' && !/dhun/i.test(titleStr)));
}

const ARTIST_REMIX_FILTER_RE =
  /\b(?:remix|re[\s-]?mix|lofi|lo[\s-]?fi|slowed(?:\s*\+\s*reverb)?|reverb|mashup|8d|dj[\s-]?mix|karaoke|ringtone|sped[\s-]?up)\b/i;

function parseArtistBio(rawBio: unknown, fallbackSubtitle: unknown): string {
  const cleanHtml = (s: string) =>
    decodeHtml(s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  if (Array.isArray(rawBio)) {
    const joined = rawBio
      .map((entry: any) => cleanHtml(String(entry?.text || '')))
      .filter(Boolean)
      .join(' ');
    if (joined) return joined;
  }
  if (typeof rawBio === 'string') {
    const trimmed = rawBio.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const joined = parsed
            .map((entry: any) => cleanHtml(String(entry?.text || '')))
            .filter(Boolean)
            .join(' ');
          if (joined) return joined;
        }
      } catch {
        // Fall through
      }
    } else if (trimmed && trimmed !== '[]') {
      return cleanHtml(trimmed);
    }
  }
  return cleanHtml(String(fallbackSubtitle || ''));
}

function mapArtistReleaseItem(a: any, fallbackArtist: string, defaultType = 'Album') {
  return {
    id: String(a?.id || ''),
    name: decodeHtml(a?.title || a?.name || 'Release'),
    artist: decodeHtml(a?.more_info?.music || a?.subtitle || fallbackArtist),
    year: a?.year ? String(a.year) : '',
    coverUrl: upgradeImage(a?.image),
    type: defaultType,
    songCount: Number(a?.more_info?.song_count || a?.list_count || 0) || undefined,
  };
}

function mapArtistPlaylistItem(pl: any) {
  const songCount = Number(pl?.more_info?.song_count || pl?.list_count || 0) || 0;
  return {
    id: String(pl?.id || ''),
    name: decodeHtml(pl?.title || pl?.name || 'Playlist'),
    subtitle: decodeHtml(pl?.subtitle || '') || (songCount > 0 ? `${songCount} songs` : 'Curated Playlist'),
    coverUrl: upgradeImage(pl?.image),
  };
}

async function hydrateArtistSongsAndCoArtists(
  songs: any[],
  artistId: string,
  artistName: string
): Promise<{ songs: any[]; fallbackSimilarArtists: any[] }> {
  const cleanArtistLower = artistName.trim().toLowerCase();
  const topIds = songs
    .slice(0, 15)
    .map((s) => String(s?.id || '').trim())
    .filter(Boolean);

  const detailById = new Map<string, any>();
  const coArtistMap = new Map<string, { id: string; name: string; role: string; coverUrl: string; score: number }>();

  if (topIds.length > 0) {
    try {
      const sdData = await fetchJioSaavnSongDetailsDirect<any>(topIds.join(','), 3800);
      if (sdData) {
        const list = Array.isArray(sdData?.songs) ? sdData.songs : [];
        for (const item of list) {
          const itemId = String(item?.id || '').trim();
          if (itemId) detailById.set(itemId, item);

          const primary = Array.isArray(item?.more_info?.artistMap?.primary_artists)
            ? item.more_info.artistMap.primary_artists
            : [];
          const singers = Array.isArray(item?.more_info?.artistMap?.artists)
            ? item.more_info.artistMap.artists
            : [];
          for (const co of [...primary, ...singers]) {
            const coId = String(co?.id || '').trim();
            const coName = decodeHtml(co?.name || '').trim();
            const coLow = coName.toLowerCase();
            const coImg = upgradeImage(co?.image);
            if (
              !coId ||
              !coName ||
              !coImg ||
              coId === artistId ||
              coLow === cleanArtistLower ||
              coLow === 'various artists' ||
              coLow === 'unknown artist'
            ) {
              continue;
            }
            const existing = coArtistMap.get(coId);
            if (existing) {
              existing.score += 1;
            } else {
              coArtistMap.set(coId, {
                id: coId,
                name: coName,
                role: 'Artist',
                coverUrl: coImg,
                score: 1,
              });
            }
          }
        }
      }
    } catch {
      // Keep original song list cleanly
    }
  }

  const hydrated = songs.map((s) => {
    const det = detailById.get(String(s?.id || '').trim());
    if (!det) return s;
    const rawPc = String(det?.play_count ?? det?.more_info?.play_count ?? '0').replace(/,/g, '');
    const detPc = Number(rawPc) || 0;
    const refs = pickArtistRefs(det);
    return {
      ...s,
      playCount: detPc > (s?.playCount || 0) ? detPc : s?.playCount || 0,
      ...(refs.length > 0 ? { artistRefs: refs } : {}),
    };
  });

  const fallbackSimilarArtists = Array.from(coArtistMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ score: _sc, ...rest }) => rest);

  return { songs: hydrated, fallbackSimilarArtists };
}

export async function getArtistByIdDirect(id: string) {
  const lowerId = id.trim().toLowerCase();
  if (lowerId === 'atif-aslam' || lowerId === '459633' || lowerId === 'rahat-fateh-ali-khan') {
    const isAtif = lowerId === 'atif-aslam' || lowerId === '459633';
    const artistName = isAtif ? 'Atif Aslam' : 'Rahat Fateh Ali Khan';
    const seedSongs = isAtif ? ATIF_ASLAM_FALLBACK_SONGS : RAHAT_FATEH_ALI_KHAN_FALLBACK_SONGS;
    let searchHits: any[] = [];
    let albHits: any[] = [];
    let plHits: any[] = [];
    try {
      const [p1, p2, albs, pls] = await Promise.all([
        searchSongsDirect(artistName, 30, 1),
        searchSongsDirect(artistName, 30, 2),
        searchAlbumsDirect(artistName, 8),
        searchPlaylistsDirect(artistName, 6),
      ]);
      albHits = albs;
      plHits = pls;
      searchHits = [...p1, ...p2]
        .filter((s: any) => isGenuineArtistTrack(s, artistName))
        .map((s: any) =>
          isAtif && String(s.artist || '').toLowerCase() === 'aslam atif'
            ? { ...s, artist: 'Atif Aslam' }
            : s
        );
    } catch {
      // Keep curated playable hits
    }
    const seenIds = new Set<string>();
    const rawMerged = [...seedSongs, ...searchHits].filter((s) => {
      if (!s?.id || seenIds.has(s.id)) return false;
      seenIds.add(s.id);
      return true;
    });
    const { songs: hydratedSongs, fallbackSimilarArtists } = await hydrateArtistSongsAndCoArtists(
      rawMerged,
      lowerId,
      artistName
    );
    const originalsFirst = [
      ...hydratedSongs.filter((s) => !ARTIST_REMIX_FILTER_RE.test(`${s.title || ''} ${s.album || ''}`)),
      ...hydratedSongs.filter((s) => ARTIST_REMIX_FILTER_RE.test(`${s.title || ''} ${s.album || ''}`)),
    ];
    return {
      id: lowerId,
      name: artistName,
      bio: `${artistName} verified catalog of top tracks, soundtrack collaborations, and live classics on Travel Moods.`,
      fanCount: isAtif ? 8500000 : 6200000,
      followerCount: isAtif ? 18500000 : 12400000,
      isVerified: true,
      coverUrl: isAtif ? ATIF_ASLAM_IMAGE : RAHAT_FATEH_IMAGE,
      topSongs: originalsFirst,
      topAlbums: albHits.map((a) => ({ ...a, type: 'Album' })),
      singles: [],
      latestRelease: albHits.slice(0, 2).map((a) => ({ ...a, type: 'Release' })),
      featuredPlaylists: plHits,
      similarArtists: fallbackSimilarArtists,
    };
  }

  const url = `${JIOSAAVN_API}?__call=artist.getArtistPageDetails&artistId=${encodeURIComponent(
    id
  )}&n_song=50&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
  const result = await fetchJioSaavnJson<any>(url, {
    timeoutMs: 5000,
    retries: 0,
    stage: 'artist.getArtistPageDetails',
  });
  if (!result.ok || !result.data) return null;
  const data = result.data;
  const resolvedArtistId = String(data?.artistId || id);
  const artistName = decodeHtml(data?.name || 'Artist');
  const rawTopSongs = Array.isArray(data?.topSongs) ? data.topSongs : [];
  const topAlbums = Array.isArray(data?.topAlbums) ? data.topAlbums : [];
  const rawSingles = Array.isArray(data?.singles) ? data.singles : [];
  const rawLatest = Array.isArray(data?.latest_release) ? data.latest_release : [];
  const rawPlaylists = [
    ...(Array.isArray(data?.dedicated_artist_playlist) ? data.dedicated_artist_playlist : []),
    ...(Array.isArray(data?.featured_artist_playlist) ? data.featured_artist_playlist : []),
  ];
  const rawSimilarArtists = Array.isArray(data?.similarArtists) ? data.similarArtists : [];

  let mergedSongs = rawTopSongs.map((s: any) => mapDirectSong(s));

  const isAlanWalker =
    resolvedArtistId === '1335467' || artistName.toLowerCase() === 'alan walker';
  if (isAlanWalker) {
    const seenIds = new Set(ALAN_WALKER_TOP_SONGS.map((s) => s.id));
    const extras = mergedSongs.filter((s: any) => !seenIds.has(s.id));
    mergedSongs = [...ALAN_WALKER_TOP_SONGS, ...extras];
  } else if (mergedSongs.length < 15 && artistName && artistName !== 'Artist') {
    try {
      const [p1, p2] = await Promise.all([
        searchSongsDirect(artistName, 25, 1),
        searchSongsDirect(artistName, 25, 2),
      ]);
      const artistLower = artistName.toLowerCase();
      const seenIds = new Set(mergedSongs.map((s: any) => s.id));
      const matching = [...p1, ...p2]
        .filter((s: any) => !seenIds.has(s.id) && (s.artist || '').toLowerCase().includes(artistLower))
        .sort((a: any, b: any) => (b.playCount || 0) - (a.playCount || 0));
      mergedSongs = [...mergedSongs, ...matching].slice(0, 40);
    } catch {
      // Keep original topSongs
    }
  }

  const { songs: hydratedSongs, fallbackSimilarArtists } = await hydrateArtistSongsAndCoArtists(
    mergedSongs,
    resolvedArtistId,
    artistName
  );

  const orderedSongs = isAlanWalker
    ? hydratedSongs
    : [
        ...hydratedSongs.filter((s) => !ARTIST_REMIX_FILTER_RE.test(`${s.title || ''} ${s.album || ''}`)),
        ...hydratedSongs.filter((s) => ARTIST_REMIX_FILTER_RE.test(`${s.title || ''} ${s.album || ''}`)),
      ];

  const mappedAlbums = topAlbums
    .filter((a: any) => a?.id)
    .map((a: any) => mapArtistReleaseItem(a, artistName, 'Album'));
  const mappedSingles = rawSingles
    .filter((a: any) => a?.id)
    .map((a: any) => mapArtistReleaseItem(a, artistName, 'Single'));
  const mappedLatest = rawLatest
    .filter((a: any) => a?.id)
    .map((a: any) => mapArtistReleaseItem(a, artistName, Number(a?.more_info?.song_count || 0) > 1 ? 'EP' : 'Single'));

  const seenPlIds = new Set<string>();
  const mappedPlaylists = rawPlaylists
    .map(mapArtistPlaylistItem)
    .filter((pl) => {
      if (!pl.id || seenPlIds.has(pl.id)) return false;
      seenPlIds.add(pl.id);
      return true;
    })
    .slice(0, 12);

  const explicitSimilar = rawSimilarArtists
    .filter((a: any) => a?.id && a?.name && upgradeImage(a?.image_url || a?.image))
    .map((a: any) => ({
      id: String(a.id),
      name: decodeHtml(a.name),
      role: 'Artist',
      coverUrl: upgradeImage(a.image_url || a.image),
    }));

  return {
    id: resolvedArtistId,
    name: artistName,
    bio: parseArtistBio(data?.bio, data?.subtitle),
    fanCount: Number(data?.fan_count || 0) || 0,
    followerCount: Number(data?.follower_count || 0) || 0,
    isVerified: Boolean(data?.isVerified),
    coverUrl: upgradeImage(data?.image),
    topSongs: orderedSongs,
    topAlbums: mappedAlbums,
    singles: mappedSingles,
    latestRelease: mappedLatest,
    featuredPlaylists: mappedPlaylists,
    similarArtists: explicitSimilar.length > 0 ? explicitSimilar : fallbackSimilarArtists,
  };
}

export async function getSuggestionsDirect(id: string, limit = 10) {
  try {
    const url = `${JIOSAAVN_API}?__call=reco.getreco&pid=${encodeURIComponent(
      id
    )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
    const result = await fetchJioSaavnJson<any>(url, {
      timeoutMs: 4500,
      retries: 0,
      stage: 'reco.getreco',
    });
    if (!result.ok || !result.data) return [];
    const list = Array.isArray(result.data) ? result.data : [];
    return list.slice(0, limit).map((s: any) => mapDirectSong(s));
  } catch (err) {
    logEdgeError('jiosaavn', 'getSuggestionsDirect', err);
    return [];
  }
}
