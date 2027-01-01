// src/utils/musicApi.ts
// Unified API fetcher for the dedicated Music tab (/api/music/tracks & /api/music/search)

import { Track } from '../types';
import { SEARCH_TRACKS } from '../data/searchTracks';
import { resolveApiUrl, STREAM_PROXY_URL } from './capacitorAudio';
import { getCachedAuthUserSync } from './supabaseClient';
import { fetchWithResilience } from './networkManager';
import {
  cacheFetch,
  clearClientCacheEntry,
  getCachedClientEntrySync,
  invalidateClientCacheByTags,
  recordServerCacheHeaders,
  seedClientCacheEntry,
} from './clientCache';
import {
  getArtistFeedbackMaps,
  getBanditAndAffinityPayload,
  getCachedRecommendations,
  getLikedArtistsFromLibrary,
  getLikedGenresFromLibrary,
  getRecentHistory,
  getUserTasteFromStorage,
  reRankRecommendations,
  setCachedRecommendations,
} from './recommendationFeedback';

const CLIENT_SEARCH_TTL_MS = 8 * 60 * 1000;
const CLIENT_CATALOG_TTL_MS = 10 * 60 * 1000;
const CLIENT_TRACKS_TTL_MS = 10 * 60 * 1000;
const CLIENT_RESOLVE_TTL_MS = 5 * 60 * 1000;
const CLIENT_RECO_TTL_MS = 5 * 60 * 1000;

export interface SearchArtistItem {
  id: string;
  name: string;
  coverUrl: string;
  role: string;
}

export interface MusicFetchResult {
  tracks: Track[];
  artists?: SearchArtistItem[];
  albums?: CatalogAlbum[];
  playlists?: CatalogPlaylist[];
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
  language?: string;
  forceFresh?: boolean;
  onRevalidate?: (result: MusicFetchResult) => void;
}): Promise<MusicFetchResult> {
  const limit = options?.limit ?? 16;
  const offset = options?.offset ?? 0;
  const tag = options?.tag ?? 'all';
  const language = (options?.language || '').trim().toLowerCase();

  return cacheFetch<MusicFetchResult>({
    endpoint: 'tracks',
    params: { tag, language: language || undefined, limit, offset },
    ttlMs: CLIENT_TRACKS_TTL_MS,
    staleTtlMs: CLIENT_TRACKS_TTL_MS * 2,
    tags: ['tracks', `tracks:${tag.toLowerCase()}`, ...(language ? [`tracks:${language}`] : [])],
    forceFresh: options?.forceFresh,
    onRevalidate: options?.onRevalidate,
    shouldCache: (r) => Array.isArray(r?.tracks) && r.tracks.length > 0,
    fetcher: async () => {
      const url = `/api/music/tracks?limit=${limit}&offset=${offset}&tag=${encodeURIComponent(tag)}${
        language ? `&language=${encodeURIComponent(language)}` : ''
      }`;
      const res = await fetchWithResilience(resolveApiUrl(url), undefined, {
        timeoutMs: 12000,
        retries: 2,
      });
      recordServerCacheHeaders('tracks', res);
      if (!res.ok) {
        throw new Error(`Tracks request failed (${res.status})`);
      }
      const data = await res.json();
      return {
        tracks: Array.isArray(data?.tracks) ? data.tracks : [],
        provider: data?.provider || 'freetouse',
        hasJamendoKey: Boolean(data?.hasJamendoKey),
      };
    },
  });
}

export async function searchMusicTracks(
  query: string,
  limit: number = 16,
  page: number = 1,
  options?: {
    throwOnNetworkError?: boolean;
    retries?: number;
    timeoutMs?: number;
    forceFresh?: boolean;
    signal?: AbortSignal;
    onRevalidate?: (result: MusicFetchResult) => void;
  }
): Promise<MusicFetchResult> {
  const trimmed = query.trim();
  const qLower = trimmed.toLowerCase();
  const safePage = Math.max(1, Math.floor(page));

  if (!trimmed) {
    return { tracks: [], provider: 'none', hasJamendoKey: false };
  }

  return cacheFetch<MusicFetchResult>({
    endpoint: 'search',
    params: { q: trimmed, limit, page: safePage },
    ttlMs: CLIENT_SEARCH_TTL_MS,
    staleTtlMs: CLIENT_SEARCH_TTL_MS * 2,
    tags: ['search', `search:${qLower}`],
    forceFresh: options?.forceFresh,
    onRevalidate: options?.onRevalidate,
    shouldCache: (r) =>
      r.provider !== 'local' &&
      (r.tracks.length > 0 ||
        (r.artists?.length || 0) > 0 ||
        (r.albums?.length || 0) > 0 ||
        (r.playlists?.length || 0) > 0),
    fetcher: async () => {
      let networkFailure: unknown = null;
      try {
        const res = await fetchWithResilience(
          resolveApiUrl(
            `/api/music/search?q=${encodeURIComponent(trimmed)}&limit=${limit}&page=${safePage}`
          ),
          undefined,
          {
            timeoutMs: options?.timeoutMs ?? 12000,
            retries: options?.retries ?? 2,
            signal: options?.signal,
          }
        );
        recordServerCacheHeaders('search', res);
        if (res.ok) {
          const data = await res.json();
          const tracks: Track[] = Array.isArray(data?.tracks) ? data.tracks : [];
          const artists: SearchArtistItem[] = Array.isArray(data?.artists) ? data.artists : [];
          const albums: CatalogAlbum[] = Array.isArray(data?.albums) ? data.albums : [];
          const playlists: CatalogPlaylist[] = Array.isArray(data?.playlists) ? data.playlists : [];
          if (tracks.length > 0 || artists.length > 0 || albums.length > 0 || playlists.length > 0) {
            return {
              tracks,
              artists,
              albums,
              playlists,
              provider: data?.provider || 'jiosaavn-mirror',
              hasJamendoKey: Boolean(data?.hasJamendoKey),
            };
          }
        } else {
          networkFailure = new Error(`Search failed (${res.status})`);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          throw err;
        }
        networkFailure = err;
      }

      if (options?.throwOnNetworkError && networkFailure) {
        throw networkFailure;
      }

      if (safePage === 1 && qLower) {
        const localMatches: Track[] = SEARCH_TRACKS.filter(
          (t) =>
            t.title.toLowerCase().includes(qLower) || t.artist.toLowerCase().includes(qLower)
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
    },
  });
}

export interface CatalogAlbum {
  id: string;
  name: string;
  artist: string;
  year: string;
  coverUrl: string;
  type?: string;
  songCount?: number;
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
  bio?: string;
  fanCount?: number;
  followerCount?: string | number;
  isVerified?: boolean;
  topSongs: Track[];
  topAlbums: CatalogAlbum[];
  singles?: CatalogAlbum[];
  latestRelease?: CatalogAlbum[];
  featuredPlaylists?: CatalogPlaylist[];
  similarArtists?: CatalogArtist[];
}

export interface CollectionDetailsData {
  id: string;
  type?: 'album' | 'playlist';
  name: string;
  description: string;
  coverUrl: string;
  tracks: Track[];
}

export async function fetchCatalogAlbums(
  q: string = 'hindi top',
  limit: number = 12,
  options?: { forceFresh?: boolean; onRevalidate?: (items: CatalogAlbum[]) => void }
): Promise<CatalogAlbum[]> {
  return cacheFetch<CatalogAlbum[]>({
    endpoint: 'catalog',
    params: { type: 'albums', q, limit },
    ttlMs: CLIENT_CATALOG_TTL_MS,
    staleTtlMs: CLIENT_CATALOG_TTL_MS * 2,
    tags: ['catalog', 'catalog:albums', `catalog:albums:${q.toLowerCase()}`],
    forceFresh: options?.forceFresh,
    onRevalidate: options?.onRevalidate,
    shouldCache: (items) => Array.isArray(items) && items.length > 0,
    fetcher: async () => {
      try {
        const res = await fetchWithResilience(
          resolveApiUrl(`/api/music/catalog?type=albums&q=${encodeURIComponent(q)}&limit=${limit}`),
          undefined,
          { timeoutMs: 12000, retries: 2 }
        );
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.items) ? data.items : [];
      } catch {
        return [];
      }
    },
  });
}

export async function fetchCatalogPlaylists(
  q: string = 'hindi top',
  limit: number = 12,
  options?: { forceFresh?: boolean; onRevalidate?: (items: CatalogPlaylist[]) => void }
): Promise<CatalogPlaylist[]> {
  return cacheFetch<CatalogPlaylist[]>({
    endpoint: 'catalog',
    params: { type: 'playlists', q, limit },
    ttlMs: CLIENT_CATALOG_TTL_MS,
    staleTtlMs: CLIENT_CATALOG_TTL_MS * 2,
    tags: ['catalog', 'catalog:playlists', `catalog:playlists:${q.toLowerCase()}`],
    forceFresh: options?.forceFresh,
    onRevalidate: options?.onRevalidate,
    shouldCache: (items) => Array.isArray(items) && items.length > 0,
    fetcher: async () => {
      try {
        const res = await fetchWithResilience(
          resolveApiUrl(`/api/music/catalog?type=playlists&q=${encodeURIComponent(q)}&limit=${limit}`),
          undefined,
          { timeoutMs: 12000, retries: 2 }
        );
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.items) ? data.items : [];
      } catch {
        return [];
      }
    },
  });
}

export async function fetchCatalogArtists(
  q: string = 'arijit',
  limit: number = 12,
  options?: { forceFresh?: boolean; onRevalidate?: (items: CatalogArtist[]) => void }
): Promise<CatalogArtist[]> {
  return cacheFetch<CatalogArtist[]>({
    endpoint: 'catalog',
    params: { type: 'artists', q, limit },
    ttlMs: CLIENT_CATALOG_TTL_MS,
    staleTtlMs: CLIENT_CATALOG_TTL_MS * 2,
    tags: ['catalog', 'catalog:artists', `catalog:artists:${q.toLowerCase()}`],
    forceFresh: options?.forceFresh,
    onRevalidate: options?.onRevalidate,
    shouldCache: (items) => Array.isArray(items) && items.length > 0,
    fetcher: async () => {
      try {
        const res = await fetchWithResilience(
          resolveApiUrl(`/api/music/catalog?type=artists&q=${encodeURIComponent(q)}&limit=${limit}`),
          undefined,
          { timeoutMs: 12000, retries: 2 }
        );
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.items) ? data.items : [];
      } catch {
        return [];
      }
    },
  });
}

export async function fetchCollectionDetails(
  type: 'album' | 'playlist',
  id: string
): Promise<CollectionDetailsData | null> {
  if (!id.trim()) return null;
  return cacheFetch<CollectionDetailsData | null>({
    endpoint: 'catalog',
    params: { type, id },
    ttlMs: CLIENT_CATALOG_TTL_MS,
    staleTtlMs: CLIENT_CATALOG_TTL_MS * 2,
    tags: ['catalog', `catalog:${type}`, `catalog:${type}:${id}`],
    shouldCache: (col) => Boolean(col && col.tracks && col.tracks.length > 0),
    fetcher: async () => {
      try {
        const res = await fetchWithResilience(
          resolveApiUrl(`/api/music/catalog?type=${type}&id=${encodeURIComponent(id)}`),
          undefined,
          { timeoutMs: 14000, retries: 2 }
        );
        if (!res.ok) return null;
        const raw = await res.json();
        const meta = raw?.details || raw;
        const tracks: Track[] = Array.isArray(raw?.tracks) ? raw.tracks : [];
        return {
          id: String(meta?.id || id),
          type: (meta?.type === 'playlist' ? 'playlist' : type) as 'album' | 'playlist',
          name: String(meta?.name || meta?.title || 'Collection'),
          description: String(meta?.subtitle || meta?.description || ''),
          coverUrl: String(meta?.coverUrl || tracks[0]?.coverUrl || ''),
          tracks,
        };
      } catch {
        return null;
      }
    },
  });
}

export async function fetchArtistDetails(id: string): Promise<ArtistProfileData | null> {
  if (!id.trim()) return null;
  return cacheFetch<ArtistProfileData | null>({
    endpoint: 'catalog',
    params: { type: 'artist', id },
    ttlMs: CLIENT_CATALOG_TTL_MS,
    staleTtlMs: CLIENT_CATALOG_TTL_MS * 2,
    tags: ['catalog', 'catalog:artist', `catalog:artist:${id}`],
    shouldCache: (art) => Boolean(art && (art.topSongs.length > 0 || art.topAlbums.length > 0)),
    fetcher: async () => {
      try {
        const res = await fetchWithResilience(
          resolveApiUrl(`/api/music/catalog?type=artist&id=${encodeURIComponent(id)}`),
          undefined,
          { timeoutMs: 14000, retries: 2 }
        );
        if (!res.ok) return null;
        const raw = await res.json();
        const meta = raw?.artist || raw;
        if (!meta || (!meta.id && !meta.name && !Array.isArray(raw?.topSongs))) return null;
        return {
          id: String(meta.id || id),
          name: String(meta.name || 'Artist'),
          coverUrl: String(meta.coverUrl || ''),
          bio: typeof meta.bio === 'string' ? meta.bio : undefined,
          fanCount: Number(meta.fanCount || 0) || undefined,
          followerCount: meta.followerCount,
          isVerified: Boolean(meta.isVerified ?? true),
          topSongs: Array.isArray(raw?.topSongs) ? raw.topSongs : [],
          topAlbums: Array.isArray(raw?.topAlbums) ? raw.topAlbums : [],
          singles: Array.isArray(raw?.singles) ? raw.singles : [],
          latestRelease: Array.isArray(raw?.latestRelease) ? raw.latestRelease : [],
          featuredPlaylists: Array.isArray(raw?.featuredPlaylists) ? raw.featuredPlaylists : [],
          similarArtists: Array.isArray(raw?.similarArtists) ? raw.similarArtists : [],
        };
      } catch {
        return null;
      }
    },
  });
}

export function getCachedTrackAudioSync(id?: string): Track | null {
  const cleanId = (id || '').trim();
  if (!cleanId) return null;
  const hit = getCachedClientEntrySync<Track | null>('resolve', { id: cleanId }, true);
  return hit && (hit.rawAudioUrl || hit.audioUrl) ? hit : null;
}

export async function resolveTrackAudioCached(options: {
  id?: string;
  title?: string;
  artist?: string;
  forceFresh?: boolean;
  timeoutMs?: number;
  retries?: number;
}): Promise<Track | null> {
  const id = (options.id || '').trim();
  const title = (options.title || '').trim();
  const artist = (options.artist || '').trim();
  if (!id && !title) return null;

  const params = id ? { id } : { title, artist: artist || undefined };
  const tags = [
    'resolve',
    ...(id ? [`resolve:${id}`] : []),
    ...(title ? [`resolve-title:${title.toLowerCase()}`] : []),
  ];

  return cacheFetch<Track | null>({
    endpoint: 'resolve',
    params,
    ttlMs: CLIENT_RESOLVE_TTL_MS,
    staleTtlMs: CLIENT_RESOLVE_TTL_MS,
    tags,
    checkAudioExpiry: true,
    forceFresh: options.forceFresh,
    shouldCache: (t) => Boolean(t && (t.rawAudioUrl || t.audioUrl)),
    fetcher: async () => {
      const qs = new URLSearchParams();
      if (id) qs.set('id', id);
      if (title) qs.set('title', title);
      if (artist) qs.set('artist', artist);
      if (options.forceFresh) qs.set('force', '1');

      const res = await fetchWithResilience(
        resolveApiUrl(`/api/music/resolve?${qs.toString()}`),
        undefined,
        {
          timeoutMs: options.timeoutMs ?? 12000,
          retries: options.retries ?? 2,
        }
      );
      recordServerCacheHeaders('resolve', res);
      if (!res.ok) return null;
      const data = await res.json();
      return (data?.track as Track | null) || null;
    },
  });
}

export function invalidateTrackResolveCache(id?: string, title?: string, artist?: string): void {
  const cleanId = (id || '').trim();
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  if (cleanId) {
    clearClientCacheEntry('resolve', { id: cleanId });
    invalidateClientCacheByTags([`resolve:${cleanId}`]);
  }
  if (cleanTitle) {
    clearClientCacheEntry('resolve', { title: cleanTitle, artist: cleanArtist || undefined });
    invalidateClientCacheByTags([`resolve-title:${cleanTitle.toLowerCase()}`]);
  }
}

const REMIX_BLOCKLIST_RE =
  /(?:\b(?:remix|re[\s-]?mix|lofi|lo[\s-]?fi|slowed(?:\s*\+\s*reverb)?|reverb|unplugged|version|female[\s-]?version|male[\s-]?version|mashup|cover|instrumental|sped[\s-]?up|8d|dj[\s-]?mix|karaoke|tribute|ringtone|reprise|background\s*score|bgm|theme)\b|-\s*(?:female|male)\s*$|\(\s*(?:female|male)\s*\))/i;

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

async function fetchLegacySearchSuggestions(
  trackId: string,
  limit: number,
  currentTitle: string,
  currentArtist: string
): Promise<Track[]> {
  const baseCurrent = normalizeBaseTitle(currentTitle);
  const { recentIds, recentTitles } = getRecentHistory();
  const seenIds = new Set<string>(recentIds);
  if (trackId) seenIds.add(trackId);
  const seenTitles = new Set<string>(recentTitles.map((t) => normalizeBaseTitle(t)).filter(Boolean));
  if (baseCurrent) seenTitles.add(baseCurrent);
  const artistCounts = new Map<string, number>();

  const primaryArtist = (currentArtist || '').split(',')[0].trim();
  const moodQuery = inferMoodQuery(currentTitle, currentArtist);
  const likedArtist = getLikedArtistHint(primaryArtist);

  const acceptTrack = (t: Track): boolean => {
    const tid = t?.track_id || t?.id;
    if (!tid || !t?.title || seenIds.has(tid)) return false;
    if (REMIX_BLOCKLIST_RE.test(t.title)) return false;

    const base = normalizeBaseTitle(t.title);
    if (!base || seenTitles.has(base)) return false;
    if (baseCurrent && (base.includes(baseCurrent) || baseCurrent.includes(base))) return false;

    const artistKey = (t.artist || 'unknown').split(',')[0].toLowerCase().trim();
    const count = artistCounts.get(artistKey) || 0;
    if (count >= 2) return false;

    seenIds.add(tid);
    seenTitles.add(base);
    artistCounts.set(artistKey, count + 1);
    return true;
  };

  const fetchSuggestionsBucket = async (): Promise<Track[]> => {
    try {
      const res = await fetchWithResilience(
        resolveApiUrl(`/api/music/catalog?type=suggestions&id=${encodeURIComponent(trackId)}&limit=${limit + 8}`),
        undefined,
        { timeoutMs: 12000, retries: 1 }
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

const inFlightRecommendationRequests = new Map<string, Promise<Track[]>>();

export async function fetchSongSuggestions(
  trackId: string,
  limit: number = 8,
  currentTitle: string = '',
  currentArtist: string = '',
  metadata?: { album?: string; year?: string; language?: string; strictArtist?: string }
): Promise<Track[]> {
  const cleanId = (trackId || '').trim();
  const strictArtist = (metadata?.strictArtist || '').trim();
  const desiredLimit = Math.max(limit, 8);
  const cacheKey = strictArtist ? `${cleanId || 'artist'}:strict:${strictArtist.toLowerCase()}` : cleanId;

  if (cacheKey) {
    const cached = getCachedRecommendations(cacheKey);
    if (cached && cached.length > 0) {
      const { recentIds, recentTitles } = getRecentHistory();
      const recentIdSet = new Set(recentIds);
      const recentTitleSet = new Set(recentTitles.map((t) => normalizeBaseTitle(t)));
      const filtered = cached.filter((t) => {
        const tid = t.track_id || t.id;
        return !recentIdSet.has(tid) && !recentTitleSet.has(normalizeBaseTitle(t.title));
      });
      if (filtered.length > 0) {
        return reRankRecommendations(filtered, {
          anchorLanguage: metadata?.language,
          limit,
          mmrLambda: 0.72,
        }).slice(0, limit);
      }
    }

    const inFlight = inFlightRecommendationRequests.get(cacheKey);
    if (inFlight) {
      const res = await inFlight;
      return res.slice(0, limit);
    }
  }

  const task = (async (): Promise<Track[]> => {
    const { recentIds, recentTitles } = getRecentHistory();
    const { likeCountsByArtist, skipCountsByArtist } = getArtistFeedbackMaps();
    const likedGenres = getLikedGenresFromLibrary();
    const likedArtists = getLikedArtistsFromLibrary();
    const { followedArtists, preferredLanguages, preferredMoods } = getUserTasteFromStorage();
    const banditPayload = getBanditAndAffinityPayload();

    // Primary: 6-channel hybrid recommendation engine v2 API
    try {
      const res = await fetchWithResilience(
        resolveApiUrl('/api/music/recommendations'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: getCachedAuthUserSync()?.id || undefined,
            trackId: cleanId,
            title: currentTitle,
            artist: currentArtist,
            album: metadata?.album || '',
            year: metadata?.year || '',
            language: metadata?.language || '',
            localHour: new Date().getHours(),
            recentIds: recentIds.slice(0, 30),
            recentTitles: recentTitles.slice(0, 30),
            likeCountsByArtist,
            skipCountsByArtist,
            ...banditPayload,
            likedGenres: likedGenres.slice(0, 30),
            likedArtists: likedArtists.slice(0, 30),
            followedArtists: followedArtists.slice(0, 30),
            preferredLanguages: preferredLanguages.slice(0, 30),
            preferredMoods: preferredMoods.slice(0, 30),
            ...(strictArtist ? { strictArtist } : {}),
            limit: desiredLimit,
          }),
        },
        { timeoutMs: 14000, retries: 2 }
      );
      if (res.ok) {
        const data = await res.json();
        const engineTracks: Track[] = Array.isArray(data?.tracks) ? data.tracks : [];
        if (engineTracks.length > 0) {
          if (cacheKey) setCachedRecommendations(cacheKey, engineTracks);
          return reRankRecommendations(engineTracks, {
            anchorLanguage: metadata?.language,
            limit: desiredLimit,
            mmrLambda: 0.72,
          });
        }
      }
    } catch {
      // Fall back cleanly to search-based suggestions below
    }

    // Fallback: existing keyword/search-based suggestions only when engine returns empty
    if (strictArtist) {
      const strictRes = await searchMusicTracks(strictArtist, desiredLimit + 8, 1);
      if (strictRes.tracks.length > 0) {
        return strictRes.tracks.slice(0, desiredLimit);
      }
    }
    const legacyTracks = await fetchLegacySearchSuggestions(
      cleanId,
      desiredLimit,
      currentTitle,
      currentArtist
    );
    if (cacheKey && legacyTracks.length > 0) {
      setCachedRecommendations(cacheKey, legacyTracks);
    }
    return legacyTracks;
  })().finally(() => {
    if (cacheKey) inFlightRecommendationRequests.delete(cacheKey);
  });

  if (cacheKey) {
    inFlightRecommendationRequests.set(cacheKey, task);
  }

  const finalTracks = await task;
  return finalTracks.slice(0, limit);
}

export async function fetchPersonalizedRecommendations(params: {
  userId?: string;
  followedArtists?: string[];
  preferredLanguages?: string[];
  preferredMoods?: string[];
  limit?: number;
  forceFresh?: boolean;
  onRevalidate?: (tracks: Track[]) => void;
}): Promise<Track[]> {
  const { recentIds, recentTitles } = getRecentHistory();
  const { likeCountsByArtist, skipCountsByArtist } = getArtistFeedbackMaps();
  const likedGenres = getLikedGenresFromLibrary();
  const likedArtists = getLikedArtistsFromLibrary();
  const fallbackTaste = getUserTasteFromStorage();
  const effectiveUserId = (params.userId || getCachedAuthUserSync()?.id || '').trim() || undefined;

  const followedArtists =
    params.followedArtists && params.followedArtists.length > 0
      ? params.followedArtists
      : fallbackTaste.followedArtists;
  const preferredLanguages =
    params.preferredLanguages && params.preferredLanguages.length > 0
      ? params.preferredLanguages
      : fallbackTaste.preferredLanguages;
  const preferredMoods =
    params.preferredMoods && params.preferredMoods.length > 0
      ? params.preferredMoods
      : fallbackTaste.preferredMoods;
  const limit = params.limit || 12;
  const overlayOpts = {
    anchorMood: preferredMoods[0] || '',
    anchorLanguage: preferredLanguages[0] || 'hindi',
    limit,
    mmrLambda: 0.72,
  };

  const rawTracks = await cacheFetch<Track[]>({
    endpoint: 'recommendations',
    params: {
      uid: effectiveUserId,
      langs: preferredLanguages.join(','),
      moods: preferredMoods.join(','),
      artists: followedArtists.slice(0, 6).join(','),
      limit,
    },
    ttlMs: CLIENT_RECO_TTL_MS,
    staleTtlMs: 12 * 60 * 60 * 1000, // 12h IndexedDB offline/SWR retention aligned with D1 TTL
    tags: ['recommendations:personalized', 'taste:personalized'],
    forceFresh: params.forceFresh,
    onRevalidate: params.onRevalidate
      ? (freshTracks) => params.onRevalidate?.(reRankRecommendations(freshTracks, overlayOpts))
      : undefined,
    shouldCache: (tracks) => Array.isArray(tracks) && tracks.length > 0,
    fetcher: async () => {
      try {
        const banditPayload = getBanditAndAffinityPayload();
        const res = await fetchWithResilience(
          resolveApiUrl('/api/music/recommendations'),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: effectiveUserId,
              language: preferredLanguages[0] || 'hindi',
              mood: preferredMoods[0] || '',
              localHour: new Date().getHours(),
              recentIds: recentIds.slice(0, 30),
              recentTitles: recentTitles.slice(0, 30),
              likeCountsByArtist,
              skipCountsByArtist,
              ...banditPayload,
              likedGenres: likedGenres.slice(0, 30),
              likedArtists: likedArtists.slice(0, 30),
              followedArtists: followedArtists.slice(0, 30),
              preferredLanguages: preferredLanguages.slice(0, 30),
              preferredMoods: preferredMoods.slice(0, 30),
              ...(params.forceFresh ? { forceFresh: true } : {}),
              limit,
            }),
          },
          { timeoutMs: 14000, retries: 2 }
        );
        recordServerCacheHeaders('recommendations', res);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.tracks) ? data.tracks : [];
      } catch {
        return [];
      }
    },
  });

  return reRankRecommendations(rawTracks, overlayOpts);
}

let recoRefreshDebounceTimer: number | null = null;
function scheduleBackgroundD1RecoRefresh(delayMs: number): void {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (recoRefreshDebounceTimer !== null) {
    window.clearTimeout(recoRefreshDebounceTimer);
  }
  recoRefreshDebounceTimer = window.setTimeout(() => {
    recoRefreshDebounceTimer = null;
    void fetchPersonalizedRecommendations({ forceFresh: true, limit: 12 }).catch(() => {});
  }, delayMs);
}

let recoEventsWired = false;
if (typeof window !== 'undefined' && !recoEventsWired) {
  recoEventsWired = true;
  window.addEventListener('travel-moods-feedback-updated', () => {
    // Client overlay (reRankRecommendations) applies Bandit + skip/like penalties in <1ms;
    // coalesce D1 background snapshot refreshes cleanly to preserve Worker quota.
    scheduleBackgroundD1RecoRefresh(12000);
  });
  window.addEventListener('travel-moods-onboarding-updated', () => {
    scheduleBackgroundD1RecoRefresh(600);
  });
}

let clientBootWarmed = false;
export function warmPopularClientCaches(language: string = 'hindi'): void {
  if (clientBootWarmed || typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  clientBootWarmed = true;

  const lang = (language || 'hindi').trim().toLowerCase() || 'hindi';
  const runWarm = () => {
    void Promise.allSettled([
      fetchMusicTracks({ tag: 'trending', language: lang, limit: 12 }),
      fetchCatalogAlbums(`${lang} top`, 8),
      fetchCatalogArtists(`${lang} popular`, 8),
    ]);
  };

  if (typeof (window as any).requestIdleCallback === 'function') {
    (window as any).requestIdleCallback(runWarm, { timeout: 2500 });
  } else {
    window.setTimeout(runWarm, 1200);
  }
}

const preWarmedTrackIds = new Set<string>();
const inFlightBatchWarmIds = new Set<string>();

export function preWarmTracksAudio(tracks: Track[], maxCount = 6): void {
  if (typeof window === 'undefined' || !Array.isArray(tracks) || tracks.length === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const candidates = tracks
    .filter((t) => {
      if (!t || t.id === 'placeholder') return false;
      const tid = String(t.track_id || t.id || '').trim();
      if (!tid || inFlightBatchWarmIds.has(tid)) return false;
      if ((t.audioUrl || '').startsWith('file://') || (t.rawAudioUrl || '').startsWith('file://')) {
        return false;
      }
      if (getCachedTrackAudioSync(tid)) {
        preWarmedTrackIds.add(tid);
        return false;
      }
      return !preWarmedTrackIds.has(tid);
    })
    .slice(0, maxCount);

  if (candidates.length === 0) return;
  const candidateIds: string[] = [];
  const nonIdCandidates: Track[] = [];
  for (const t of candidates) {
    const tid = String(t.track_id || t.id || '').trim();
    if (!tid) continue;
    if (/^(?:xali|custom|itunes|jam)-/i.test(tid) && t.title) {
      nonIdCandidates.push(t);
      preWarmedTrackIds.add(tid);
    } else {
      candidateIds.push(tid);
      inFlightBatchWarmIds.add(tid);
    }
  }

  const runWarm = async () => {
    if (candidateIds.length > 0) {
      try {
        if (candidateIds.length === 1) {
          const single = await resolveTrackAudioCached({
            id: candidateIds[0],
            timeoutMs: 6000,
            retries: 0,
          });
          if (single) preWarmedTrackIds.add(candidateIds[0]);
        } else {
          const res = await fetchWithResilience(
            resolveApiUrl(`/api/music/resolve?ids=${encodeURIComponent(candidateIds.join(','))}`),
            undefined,
            { timeoutMs: 6500, retries: 0, trackLatency: false }
          );
          if (res.ok) {
            const data = await res.json();
            const map = data?.tracks;
            if (map && typeof map === 'object') {
              for (const [sid, tr] of Object.entries(map)) {
                const trackObj = tr as Track | null;
                if (trackObj && (trackObj.rawAudioUrl || trackObj.audioUrl)) {
                  preWarmedTrackIds.add(sid);
                  seedClientCacheEntry<Track | null>({
                    endpoint: 'resolve',
                    params: { id: sid },
                    value: trackObj,
                    ttlMs: CLIENT_RESOLVE_TTL_MS,
                    staleTtlMs: CLIENT_RESOLVE_TTL_MS,
                    tags: ['resolve', `resolve:${sid}`],
                    checkAudioExpiry: true,
                  });
                }
              }
            }
          }
        }
      } catch {
        // Ignore non-fatal warm error
      } finally {
        for (const tid of candidateIds) inFlightBatchWarmIds.delete(tid);
      }
    }

    if (nonIdCandidates.length > 0) {
      void Promise.allSettled(
        nonIdCandidates.map((t) =>
          resolveTrackAudioCached({
            id: t.track_id || t.id,
            title: t.title,
            artist: t.artist,
            timeoutMs: 6000,
            retries: 0,
          })
        )
      );
    }
  };

  // Fire right away on microtask so search/album/artist rows resolve before user taps
  queueMicrotask(() => {
    void runWarm();
  });
}
