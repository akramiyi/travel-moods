// src/utils/musicApi.ts
// Unified API fetcher for the dedicated Music tab (/api/music/tracks & /api/music/search)

import { Track } from '../types';

export interface MusicFetchResult {
  tracks: Track[];
  provider: string;
  hasJamendoKey: boolean;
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
  const res = await fetch(
    `/api/music/search?q=${encodeURIComponent(query.trim())}&limit=${limit}`
  );
  if (!res.ok) {
    throw new Error(`Search request failed (${res.status})`);
  }
  const data = await res.json();
  return {
    tracks: Array.isArray(data?.tracks) ? data.tracks : [],
    provider: data?.provider || 'freetouse',
    hasJamendoKey: Boolean(data?.hasJamendoKey),
  };
}
