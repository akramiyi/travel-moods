// src/utils/musicApi.ts
// Unified API fetcher for the dedicated Music tab (/api/music/tracks & /api/music/search)

import { Track } from '../types';
import { SEARCH_TRACKS } from '../data/searchTracks';

export interface MusicFetchResult {
  tracks: Track[];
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
  return `/api/music/stream?url=${encodeURIComponent(trimmed)}`;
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
    `/api/music/tracks?limit=${limit}&offset=${offset}&tag=${encodeURIComponent(tag)}`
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
      `/api/music/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`
    );
    if (res.ok) {
      const data = await res.json();
      const tracks: Track[] = Array.isArray(data?.tracks) ? data.tracks : [];
      if (tracks.length > 0) {
        return {
          tracks,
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
    const res = await fetch(`/api/music/catalog?type=albums&q=${encodeURIComponent(q)}&limit=${limit}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function fetchCatalogPlaylists(q: string = 'hindi top', limit: number = 12): Promise<CatalogPlaylist[]> {
  try {
    const res = await fetch(`/api/music/catalog?type=playlists&q=${encodeURIComponent(q)}&limit=${limit}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function fetchCatalogArtists(q: string = 'arijit', limit: number = 12): Promise<CatalogArtist[]> {
  try {
    const res = await fetch(`/api/music/catalog?type=artists&q=${encodeURIComponent(q)}&limit=${limit}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function fetchCollectionDetails(type: 'album' | 'playlist', id: string): Promise<CollectionDetailsData | null> {
  try {
    const res = await fetch(`/api/music/catalog?type=${type}&id=${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchArtistDetails(id: string): Promise<ArtistProfileData | null> {
  try {
    const res = await fetch(`/api/music/catalog?type=artist&id=${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchSongSuggestions(trackId: string, limit: number = 8): Promise<Track[]> {
  try {
    const res = await fetch(`/api/music/catalog?type=suggestions&id=${encodeURIComponent(trackId)}&limit=${limit}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.tracks) ? data.tracks : [];
  } catch {
    return [];
  }
}
