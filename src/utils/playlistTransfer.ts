import { Track } from '../types';
import { CustomPlaylist } from './supabaseClient';
import { searchMusicTracks } from './musicApi';

export interface ExportedPlaylistPayload {
  version: number;
  app: string;
  exportedAt: string;
  name: string;
  description?: string;
  owner?: string;
  tracks: Track[];
}

export function buildPlaylistExportJson(
  playlist: CustomPlaylist,
  ownerUsername?: string
): string {
  const payload: ExportedPlaylistPayload = {
    version: 1,
    app: 'Travel Moods',
    exportedAt: new Date().toISOString(),
    name: playlist.name,
    description: playlist.description || '',
    owner: ownerUsername || undefined,
    tracks: Array.isArray(playlist.tracks) ? playlist.tracks : [],
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadPlaylistJsonFile(
  playlist: CustomPlaylist,
  ownerUsername?: string
): void {
  const json = buildPlaylistExportJson(playlist, ownerUsername);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const slug =
    (playlist.name || 'playlist')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'playlist';
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}-travel-moods.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ParsedPlaylistImport {
  name: string;
  description: string;
  tracks: Track[];
  textQueries: string[];
}

function normalizeImportedTrack(raw: unknown, idx: number): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const title = typeof o.title === 'string' ? o.title.trim() : '';
  const artist = typeof o.artist === 'string' ? o.artist.trim() : 'Unknown Artist';
  const trackId =
    (typeof o.track_id === 'string' && o.track_id.trim()) ||
    (typeof o.id === 'string' && o.id.replace(/^saavn-/, '').trim()) ||
    '';
  if (!title || !trackId) return null;

  return {
    id: (typeof o.id === 'string' && o.id.trim()) || `saavn-${trackId || idx}`,
    track_id: trackId,
    youtubeId: '',
    title,
    artist,
    album: typeof o.album === 'string' ? o.album : 'Travel Moods',
    year: typeof o.year === 'string' ? o.year : '2026',
    language: typeof o.language === 'string' ? o.language : undefined,
    duration: typeof o.duration === 'string' ? o.duration : '0:00',
    coverUrl: typeof o.coverUrl === 'string' ? o.coverUrl : '',
    audioUrl: typeof o.audioUrl === 'string' ? o.audioUrl : undefined,
    rawAudioUrl: typeof o.rawAudioUrl === 'string' ? o.rawAudioUrl : undefined,
  };
}

export function parsePlaylistImportInput(
  rawInput: string,
  fallbackName = 'Imported Mix'
): ParsedPlaylistImport {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { name: fallbackName, description: '', tracks: [], textQueries: [] };
  }

  // 1. Try JSON import first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawTracks = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.tracks)
        ? parsed.tracks
        : Array.isArray(parsed?.songs)
        ? parsed.songs
        : [];
      const tracks: Track[] = [];
      const textQueries: string[] = [];
      rawTracks.forEach((item: unknown, idx: number) => {
        const normalized = normalizeImportedTrack(item, idx);
        if (normalized) {
          tracks.push(normalized);
        } else if (typeof item === 'string' && item.trim()) {
          textQueries.push(item.trim());
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const qTitle = typeof obj.title === 'string' ? obj.title.trim() : '';
          const qArtist = typeof obj.artist === 'string' ? obj.artist.trim() : '';
          if (qTitle) textQueries.push(qArtist ? `${qTitle} ${qArtist}` : qTitle);
        }
      });

      return {
        name:
          (!Array.isArray(parsed) && typeof parsed?.name === 'string' && parsed.name.trim()) ||
          fallbackName,
        description:
          (!Array.isArray(parsed) && typeof parsed?.description === 'string' && parsed.description) ||
          '',
        tracks,
        textQueries: textQueries.slice(0, 30),
      };
    } catch {
      // Fall through to plain-text line parsing
    }
  }

  // 2. Plain text lines: "1. Kesariya - Arijit Singh" or "Tum Hi Ho"
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:\d+[.):-]?|[-*•])\s*/, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => line.length >= 2);

  return {
    name: fallbackName,
    description: lines.length > 0 ? `Imported ${lines.length} requested tracks` : '',
    tracks: [],
    textQueries: Array.from(new Set(lines)).slice(0, 30),
  };
}

export async function resolveImportedQueries(queries: string[]): Promise<{
  resolved: Track[];
  unresolved: string[];
}> {
  const resolved: Track[] = [];
  const unresolved: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < queries.length; i += 3) {
    const batch = queries.slice(i, i + 3);
    const hits = await Promise.all(
      batch.map(async (q) => {
        try {
          const res = await searchMusicTracks(q, 3);
          return { q, hit: res.tracks[0] || null };
        } catch {
          return { q, hit: null };
        }
      })
    );
    for (const { q, hit } of hits) {
      if (hit && !seen.has(hit.id)) {
        seen.add(hit.id);
        resolved.push(hit);
      } else if (!hit) {
        unresolved.push(q);
      }
    }
  }

  return { resolved, unresolved };
}
