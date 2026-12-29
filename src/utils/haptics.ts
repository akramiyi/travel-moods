import { isNativeQueueAvailable, triggerNativeHaptic } from './capacitorAudio';

export type HapticStyle = 'light' | 'medium' | 'confirm';

/**
 * Triggers a crisp Spotify-like tactile buzz on button taps (+ / check / like).
 * Uses Android View.performHapticFeedback natively (no extra permission required)
 * and falls back to navigator.vibrate on supported mobile browsers.
 */
export function triggerHaptic(style: HapticStyle = 'light'): void {
  try {
    if (isNativeQueueAvailable()) {
      triggerNativeHaptic(style);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const pattern = style === 'confirm' ? [12, 24, 14] : style === 'medium' ? 16 : 10;
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported environments
  }
}
