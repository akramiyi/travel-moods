// src/utils/musicApi.ts
// Unified API fetcher for the dedicated Music tab (/api/music/tracks & /api/music/search)

import { Track } from '../types';
import { SEARCH_TRACKS } from '../data/searchTracks';
import { resolveApiUrl, STREAM_PROXY_URL } from './capacitorAudio';

export interface SearchArtistItem {
  id: string;
  name: string;
  coverUrl: string;
  role: string;
}

export interface MusicFetchResult {
  tracks: Track[];
  artists?: SearchArtistItem[];
  provider: string;
  hasJamendoKey: boolean;
}

/**
 * Encodes a track's direct stream_url and routes it through our same-origin
 * /api/music/stream proxy so HTML5 <audio> & MediaSession lock-screen controls work.
 */
export function buildProxyStreamUrl(streamUrl?: string): string | undefined {
  const trimmed = streamUrl?.trim();
  if (!trimmed) return undefined;
  const proxyBase = STREAM_PROXY_URL.trim().replace(/\/+$/, '');
  if (proxyBase) {
    return `${proxyBase}?url=${encodeURIComponent(trimmed)}`;
  }
  return resolveApiUrl(`/api/music/stream?url=${encodeURIComponent(trimmed)}`);
}

export async function fetchMusicTracks(options?: {
  limit?: number;
  offset?: number;
  tag?: string;
}): Promise<MusicFetchResult> {
  const limit = options?.limit ?? 16;
  const offset = options?.offset ?? 0;
  const tag = options?.tag ?? 'all';

  const res = await fetch(
    resolveApiUrl(`/api/music/tracks?limit=${limit}&offset=${offset}&tag=${encodeURIComponent(tag)}`)
  );
  if (!res.ok) {
    throw new Error(`Tracks request failed (${res.status})`);
  }
  const data = await res.json();
  return {
    tracks: Array.isArray(data?.tracks) ? data.tracks : [],
    provider: data?.provider || 'freetouse',
    hasJamendoKey: Boolean(data?.hasJamendoKey),
  };
}

export async function searchMusicTracks(query: string, limit: number = 16): Promise<MusicFetchResult> {
  const trimmed = query.trim();
  const qLower = trimmed.toLowerCase();

  try {
    const res = await fetch(
      resolveApiUrl(`/api/music/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`)
    );
    if (res.ok) {
      const data = await res.json();
      const tracks: Track[] = Array.isArray(data?.tracks) ? data.tracks : [];
      const artists: SearchArtistItem[] = Array.isArray(data?.artists) ? data.artists : [];
      if (tracks.length > 0 || artists.length > 0) {
        return {
          tracks,
          artists,
          provider: data?.provider || 'jiosaavn-mirror',
          hasJamendoKey: Boolean(data?.hasJamendoKey),
        };
      }
    }
  } catch {
    // Fall back to local SEARCH_TRACKS below
  }

  if (qLower) {
    const localMatches: Track[] = SEARCH_TRACKS.filter(
      (t) => t.title.toLowerCase().includes(qLower) || t.artist.toLowerCase().includes(qLower)
    )
      .slice(0, limit)
      .map((t) => ({
        id: t.id,
        track_id: t.track_id,
        youtubeId: t.id,
        title: t.title,
        artist: t.artist,
        album: 'Travel Moods',
        year: '',
        duration: '',
        coverUrl: t.artwork,
        stream_url: t.stream_url,
        audioUrl: buildProxyStreamUrl(t.stream_url),
        lyricsSnippet: '',
      }));

    if (localMatches.length > 0) {
      return {
        tracks: localMatches,
        provider: 'local',
        hasJamendoKey: false,
      };
    }
  }

  return {
    tracks: [],
    provider: 'local',
    hasJamendoKey: false,
  };
}

export interface CatalogAlbum {
  id: string;
  name: string;
  artist: string;
  year: string;
  coverUrl: string;
}

export interface CatalogPlaylist {
  id: string;
  name: string;
  subtitle: string;
  coverUrl: string;
}

export interface CatalogArtist {
  id: string;
  name: string;
  role: string;
  coverUrl: string;
}

export interface ArtistProfileData {
  id: string;
  name: string;
  coverUrl: string;
  followerCount?: string | number;
  topSongs: Track[];
  topAlbums: CatalogAlbum[];
}

export interface CollectionDetailsData {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  tracks: Track[];
}

export async function fetchCatalogAlbums(q: string = 'hindi top', limit: number = 12): Promise<CatalogAlbum[]> {
  try {
    const res = await fetch(resolveApiUrl(`/api/music/catalog?type=albums&q=${encodeURIComponent(q)}&limit=${limit}`));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function fetchCatalogPlaylists(q: string = 'hindi top', limit: number = 12): Promise<CatalogPlaylist[]> {
  try {
    const res = await fetch(resolveApiUrl(`/api/music/catalog?type=playlists&q=${encodeURIComponent(q)}&limit=${limit}`));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function fetchCatalogArtists(q: string = 'arijit', limit: number = 12): Promise<CatalogArtist[]> {
  try {
    const res = await fetch(resolveApiUrl(`/api/music/catalog?type=artists&q=${encodeURIComponent(q)}&limit=${limit}`));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function fetchCollectionDetails(type: 'album' | 'playlist', id: string): Promise<CollectionDetailsData | null> {
  try {
    const res = await fetch(resolveApiUrl(`/api/music/catalog?type=${type}&id=${encodeURIComponent(id)}`));
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchArtistDetails(id: string): Promise<ArtistProfileData | null> {
  try {
    const res = await fetch(resolveApiUrl(`/api/music/catalog?type=artist&id=${encodeURIComponent(id)}`));
    if (!res.ok) return null;
    const raw = await res.json();
    const meta = raw?.artist || raw;
    if (!meta || (!meta.id && !meta.name && !Array.isArray(raw?.topSongs))) return null;
    return {
      id: String(meta.id || id),
      name: String(meta.name || 'Artist'),
      coverUrl: String(meta.coverUrl || ''),
      followerCount: meta.followerCount,
      topSongs: Array.isArray(raw?.topSongs) ? raw.topSongs : [],
      topAlbums: Array.isArray(raw?.topAlbums) ? raw.topAlbums : [],
    };
  } catch {
    return null;
  }
}

const REMIX_BLOCKLIST_RE =
  /\b(remix|lofi|lo-fi|slowed|reverb|unplugged|version|mashup|cover|instrumental)\b/i;

function normalizeBaseTitle(title: string): string {
  return title
    .replace(/\s*\(From\s+.*?\)/gi, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(REMIX_BLOCKLIST_RE, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function inferMoodQuery(title: string, artist: string): string {
  const text = `${title} ${artist}`.toLowerCase();
  if (/pyar|ishq|dil|mohabbat|tum|sanam|kalyani|apna|raabta|kesariya/.test(text)) {
    return 'hindi romantic hits';
  }
  if (/party|nach|dance|dj|club|patola|badtameez/.test(text)) {
    return 'hindi party hits';
  }
  if (/sad|dard|tanhai|judai|bewafa|aansu|channa/.test(text)) {
    return 'hindi sad songs';
  }
  if (/safar|rahi|drive|highway|raat|midnight/.test(text)) {
    return 'hindi road trip songs';
  }
  return 'hindi trending hits';
}

function getLikedArtistHint(excludeArtist: string): string {
  try {
    const raw = localStorage.getItem('travel_moods_liked_songs');
    if (!raw) return '';
    const liked: Track[] = JSON.parse(raw);
    if (!Array.isArray(liked) || liked.length === 0) return '';
    for (const item of liked) {
      const art = (item?.artist || '').split(',')[0].trim();
      if (art && art.toLowerCase() !== excludeArtist.toLowerCase()) {
        return art;
      }
    }
    return (liked[0]?.artist || '').split(',')[0].trim();
  } catch {
    return '';
  }
}

export async function fetchSongSuggestions(
  trackId: string,
  limit: number = 8,
  currentTitle: string = '',
  currentArtist: string = ''
): Promise<Track[]> {
  const baseCurrent = normalizeBaseTitle(currentTitle);
  const seenTitles = new Set<string>();
  if (baseCurrent) seenTitles.add(baseCurrent);
  const artistCounts = new Map<string, number>();

  const primaryArtist = (currentArtist || '').split(',')[0].trim();
  const moodQuery = inferMoodQuery(currentTitle, currentArtist);
  const likedArtist = getLikedArtistHint(primaryArtist);

  const acceptTrack = (t: Track): boolean => {
    if (!t?.track_id || !t?.title) return false;
    // Strictly exclude remix/lofi/slowed/unplugged/version variants
    if (REMIX_BLOCKLIST_RE.test(t.title)) return false;

    const base = normalizeBaseTitle(t.title);
    if (!base || seenTitles.has(base)) return false;
    if (baseCurrent && (base.includes(baseCurrent) || baseCurrent.includes(base))) return false;

    // Diversity rule: max 2 songs per primary artist
    const artistKey = (t.artist || 'unknown').split(',')[0].toLowerCase().trim();
    const count = artistCounts.get(artistKey) || 0;
    if (count >= 2) return false;

    seenTitles.add(base);
    artistCounts.set(artistKey, count + 1);
    return true;
  };

  const fetchSuggestionsBucket = async (): Promise<Track[]> => {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/music/catalog?type=suggestions&id=${encodeURIComponent(trackId)}&limit=${limit + 8}`)
      );
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data?.tracks) ? data.tracks : [];
    } catch {
      return [];
    }
  };

  const fetchSearchBucket = async (q: string, n: number): Promise<Track[]> => {
    if (!q) return [];
    try {
      const res = await searchMusicTracks(q, n);
      return res.tracks;
    } catch {
      return [];
    }
  };

  const [suggList, artistList, moodList, likedList] = await Promise.all([
    fetchSuggestionsBucket(),
    fetchSearchBucket(primaryArtist, 10),
    fetchSearchBucket(moodQuery, 10),
    fetchSearchBucket(likedArtist, 8),
  ]);

  // Interleave across buckets for maximum variety
  const buckets = [suggList, moodList, artistList, likedList].filter((b) => b.length > 0);
  const result: Track[] = [];
  let round = 0;

  while (result.length < limit && round < 15) {
    let addedInRound = false;
    for (const bucket of buckets) {
      if (round < bucket.length) {
        const candidate = bucket[round];
        if (acceptTrack(candidate)) {
          result.push(candidate);
          addedInRound = true;
          if (result.length >= limit) break;
        }
      }
    }
    if (!addedInRound && buckets.every((b) => round >= b.length)) break;
    round++;
  }

  return result;
}
