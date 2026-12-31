import type { SyntheticEvent } from 'react';

export type ThumbSize = '150x150' | '500x500';

const SAAVN_CDN_HOST_RE = /(^|\.)saavncdn\.com$/i;
const SAAVN_500_DIM_RE = /([-_])500x500(?=\.(?:jpe?g|png|webp)$)/i;

/**
 * Downscales JioSaavn CDN artwork from 500x500 to 150x150 for compact UI slots
 * (40-56px). Leaves non-Saavn URLs and Track.coverUrl objects untouched so
 * Now Playing, MediaSession, lock-screen art, and large cards stay HD.
 */
export function getThumbCoverUrl(url?: string | null, size: ThumbSize = '150x150'): string {
  if (!url) return '';
  if (size === '500x500') return url;

  try {
    const parsed = new URL(url);
    if (!SAAVN_CDN_HOST_RE.test(parsed.hostname)) return url;
    if (!SAAVN_500_DIM_RE.test(parsed.pathname)) return url;
    parsed.pathname = parsed.pathname.replace(SAAVN_500_DIM_RE, `$1${size}`);
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Falls back from a rewritten 150x150 URL to the original 500x500 URL once,
 * and then to the local PWA icon if both fail (no retry loop).
 */
export function handleThumbFallbackError(
  e: SyntheticEvent<HTMLImageElement>,
  originalUrl?: string | null,
  finalFallback = '/pwa-512x512.png'
): void {
  const img = e.currentTarget;
  if (!img.dataset.thumbFallback && originalUrl && img.src !== originalUrl) {
    img.dataset.thumbFallback = '1';
    img.src = originalUrl;
    return;
  }
  if (img.dataset.thumbFallback !== 'final') {
    img.dataset.thumbFallback = 'final';
    img.onerror = null;
    img.src = finalFallback;
  }
}
