import { Track } from '../types';
import { DEFAULT_APP_ORIGIN } from './capacitorAudio';

function getCanonicalShareOrigin(): string {
  if (
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    !window.location.hostname.includes('localhost') &&
    !window.location.hostname.endsWith('.pages.dev')
  ) {
    return window.location.origin;
  }
  return DEFAULT_APP_ORIGIN.replace(/\/+$/, '');
}

export function buildSongShareUrl(track: Track, username?: string): string {
  const origin = getCanonicalShareOrigin();
  const params = new URLSearchParams();
  params.set('song', track.track_id || track.id);
  if (track.title) params.set('title', track.title);
  if (track.artist) params.set('artist', track.artist);
  if (username) params.set('by', username);
  return `${origin}/music?${params.toString()}`;
}

export function buildPlaylistShareUrl(
  playlist: { name: string; tracks: Track[] },
  username?: string
): string {
  const origin = getCanonicalShareOrigin();
  const params = new URLSearchParams();
  params.set('playlist', playlist.name);
  if (username) params.set('by', username);
  const ids = playlist.tracks
    .map((t) => t.track_id || t.id)
    .filter(Boolean)
    .slice(0, 25);
  if (ids.length > 0) {
    params.set('ids', ids.join(','));
  }
  const titles = playlist.tracks
    .map((t) => t.title)
    .filter(Boolean)
    .slice(0, 5);
  if (titles.length > 0) {
    params.set('q', titles.join('|'));
  }
  return `${origin}/music?${params.toString()}`;
}

export function openWhatsAppShare(text: string, url: string) {
  const full = `${text}\n${url}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(full)}`, '_blank', 'noopener,noreferrer');
}

export async function copyShareLink(url: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fallback below
  }
  return false;
}

export async function nativeShare(title: string, text: string, url: string): Promise<boolean> {
  if (!navigator.share) return false;
  try {
    await navigator.share({ title, text, url });
    return true;
  } catch {
    return false;
  }
}
