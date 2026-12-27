import React, { useEffect, useState } from 'react';
import type { TrackArtistRef } from '../types';
import { isNativeCapacitor } from '../utils/capacitorAudio';

const DESKTOP_LINK_MQ = '(min-width: 1024px) and (hover: hover) and (pointer: fine)';

function isDesktopArtistLinksAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitor()) return false;
  if (typeof window.matchMedia !== 'function') return window.innerWidth >= 1024;
  return window.matchMedia(DESKTOP_LINK_MQ).matches;
}

function useDesktopArtistLinksEnabled(): boolean {
  const [enabled, setEnabled] = useState<boolean>(isDesktopArtistLinksAllowed);

  useEffect(() => {
    if (typeof window === 'undefined' || isNativeCapacitor() || typeof window.matchMedia !== 'function') {
      setEnabled(false);
      return;
    }
    const mq = window.matchMedia(DESKTOP_LINK_MQ);
    const update = () => setEnabled(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  return enabled;
}

const KNOWN_ARTIST_IDS = new Map<string, string>([
  ['alan walker', '1335467'],
  ['arijit singh', '459320'],
  ['atif aslam', 'atif-aslam'],
  ['rahat fateh ali khan', 'rahat-fateh-ali-khan'],
  ['shreya ghoshal', '455130'],
]);

const NON_CLICKABLE_LABELS = new Set([
  'unknown artist',
  'various artists',
  'saved on device',
  'live radio',
  'album',
]);

/** Convert an artist name into a URL-safe fallback slug when no direct catalog ID is known. */
export function slugifyArtistName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || encodeURIComponent(name.trim());
}

/** Record known artist ID/name pairs so subsequent renders link directly to the catalog ID. */
export function registerKnownArtistRefs(refs?: Array<TrackArtistRef | { id?: string; name?: string }>) {
  if (!Array.isArray(refs)) return;
  for (const r of refs) {
    const id = String(r?.id || '').trim();
    const name = String(r?.name || '').trim().toLowerCase();
    if (id && name && !NON_CLICKABLE_LABELS.has(name)) {
      KNOWN_ARTIST_IDS.set(name, id);
    }
  }
}

export function resolveArtistHrefId(
  name: string,
  artistRefs?: TrackArtistRef[],
  extraKnown?: Array<{ id: string; name: string }>
): { id?: string; hrefSegment: string } {
  const clean = name.trim().toLowerCase();
  const refMatch = artistRefs?.find((r) => r.name.trim().toLowerCase() === clean);
  if (refMatch?.id) {
    return { id: refMatch.id, hrefSegment: refMatch.id };
  }
  const extraMatch = extraKnown?.find((r) => r.name.trim().toLowerCase() === clean);
  if (extraMatch?.id) {
    return { id: extraMatch.id, hrefSegment: extraMatch.id };
  }
  const cached = KNOWN_ARTIST_IDS.get(clean);
  if (cached) {
    return { id: cached, hrefSegment: cached };
  }
  return { id: undefined, hrefSegment: slugifyArtistName(name) };
}

export interface ArtistLinksProps {
  artist?: string;
  artistRefs?: TrackArtistRef[];
  knownArtists?: Array<{ id: string; name: string }>;
  onOpenArtist?: (artistName: string, artistId?: string) => void;
  onAfterNavigate?: () => void;
  className?: string;
  linkClassName?: string;
  maxArtists?: number;
  separator?: string;
}

/**
 * Renders comma-separated artist names as native `<a href="/artist/...">` links
 * so desktop browsers display native hover link previews and clicking opens the artist profile
 * without triggering parent song-card playback.
 */
export const ArtistLinks: React.FC<ArtistLinksProps> = ({
  artist,
  artistRefs,
  knownArtists,
  onOpenArtist,
  onAfterNavigate,
  className = '',
  linkClassName = 'hover:underline hover:text-white transition-colors duration-150 cursor-pointer relative z-10',
  maxArtists = 6,
  separator = ', ',
}) => {
  const desktopLinksEnabled = useDesktopArtistLinksEnabled();
  const raw = (artist || '').trim();
  if (!raw) return null;

  if (!desktopLinksEnabled || NON_CLICKABLE_LABELS.has(raw.toLowerCase())) {
    return <span className={className}>{raw}</span>;
  }

  const names = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxArtists);

  if (names.length === 0) {
    return <span className={className}>{raw}</span>;
  }

  const triggerOpen = (name: string, id?: string) => {
    if (onOpenArtist) {
      onOpenArtist(name, id);
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('travel-moods-open-artist', { detail: { id, name } })
      );
    }
    onAfterNavigate?.();
  };

  return (
    <span className={className}>
      {names.map((name, idx) => {
        const lower = name.toLowerCase();
        if (NON_CLICKABLE_LABELS.has(lower)) {
          return (
            <React.Fragment key={`${name}-${idx}`}>
              {idx > 0 ? separator : null}
              <span>{name}</span>
            </React.Fragment>
          );
        }
        const { id, hrefSegment } = resolveArtistHrefId(name, artistRefs, knownArtists);
        return (
          <React.Fragment key={`${name}-${idx}`}>
            {idx > 0 ? separator : null}
            <a
              href={`/artist/${encodeURIComponent(hrefSegment)}`}
              title={`View ${name}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                  e.stopPropagation();
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
                triggerOpen(name, id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                }
              }}
              className={linkClassName}
            >
              {name}
            </a>
          </React.Fragment>
        );
      })}
    </span>
  );
};
