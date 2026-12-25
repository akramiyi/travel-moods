// src/utils/backgroundAudio.ts
// Helpers for Media Session lock-screen controls, silent audio focus anchor,
// and Screen Wake Lock to prevent auto-sleep during Road Trip Radio playback.

import { Track } from '../types';

/**
 * Generates a valid 1-second silent PCM WAV Blob URL.
 * A genuine silent audio track keeps the browser's first-party MediaSession
 * active and enables lock-screen / Bluetooth playback controls.
 */
export function createSilentAudioUrl(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate; // 1 second
  const dataSize = numSamples;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // Byte rate
  view.setUint16(32, 1, true); // Block align
  view.setUint16(34, 8, true); // 8-bit unsigned PCM
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  // 128 is silence in 8-bit unsigned PCM
  for (let i = 0; i < dataSize; i++) {
    view.setUint8(44 + i, 128);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

export function updateMediaSessionMetadata(track: Track | undefined) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !track) {
    return;
  }

  try {
    const artworkList: MediaImage[] = [];
    if (track.coverUrl && !track.coverUrl.includes('pwa-')) {
      const highResCover = track.coverUrl.replace(/-\d+x\d+\./, '-500x500.');
      artworkList.push(
        { src: highResCover, sizes: '512x512' },
        { src: track.coverUrl, sizes: '192x192' }
      );
    } else {
      artworkList.push(
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }
      );
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Travel Moods',
      artist: track.artist || 'Road Trip Radio',
      album: track.album || 'Travel Moods • @akramiyi',
      artwork: artworkList,
    });
  } catch {
    // Ignore unsupported MediaMetadata errors
  }
}

export function isIOSBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

let sharedActiveAudioCtx: AudioContext | null = null;

export function ensurePlaybackAudioSession() {
  if (typeof navigator === 'undefined') return;
  try {
    const nav = navigator as unknown as { audioSession?: { type: string } };
    if (nav?.audioSession) {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // Ignore on browsers without AudioSession API
  }
  try {
    if (sharedActiveAudioCtx && sharedActiveAudioCtx.state === 'suspended') {
      sharedActiveAudioCtx.resume().catch(() => {});
    }
  } catch {
    // Ignore
  }
}

export function updateMediaSessionPlaybackState(state: 'playing' | 'paused' | 'none') {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    // Ignore
  }
}

export function updateMediaSessionPosition(
  duration: number,
  position: number,
  playbackRate = 1.0
) {
  if (
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    typeof navigator.mediaSession.setPositionState !== 'function'
  ) {
    return;
  }
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position) || position < 0) return;
  const safePos = Math.max(0, Math.min(position, duration));
  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1.0;

  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: safeRate,
      position: safePos,
    });
  } catch {
    // Ignore invalid position state errors on older browsers
  }
}

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekTo: (seconds: number) => void;
  onSeekBy: (deltaSeconds: number) => void;
  onEnterPictureInPicture?: (automatic: boolean) => void;
}

export function registerMediaSessionHandlers(handlers: MediaSessionHandlers) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return () => {};

  const ms = navigator.mediaSession;
  // Separate play/pause handlers (no shared toggle), plus seekbackward/seekforward & seekto
  const actions: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ['play', () => handlers.onPlay()],
    ['pause', () => handlers.onPause()],
    ['previoustrack', () => handlers.onPrev()],
    ['nexttrack', () => handlers.onNext()],
    [
      'seekbackward',
      (details) => {
        const offset =
          typeof details?.seekOffset === 'number' &&
          Number.isFinite(details.seekOffset) &&
          details.seekOffset > 0
            ? details.seekOffset
            : 10;
        handlers.onSeekBy(-offset);
      },
    ],
    [
      'seekforward',
      (details) => {
        const offset =
          typeof details?.seekOffset === 'number' &&
          Number.isFinite(details.seekOffset) &&
          details.seekOffset > 0
            ? details.seekOffset
            : 10;
        handlers.onSeekBy(offset);
      },
    ],
    [
      'seekto',
      (details) => {
        if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
          handlers.onSeekTo(details.seekTime);
        }
      },
    ],
    ...(handlers.onEnterPictureInPicture
      ? ([
          [
            'enterpictureinpicture' as MediaSessionAction,
            ((details?: MediaSessionActionDetails & { automatic?: boolean }) => {
              handlers.onEnterPictureInPicture?.(Boolean(details?.automatic));
            }) as MediaSessionActionHandler,
          ],
        ] as Array<[MediaSessionAction, MediaSessionActionHandler]>)
      : []),
  ];

  for (const [action, fn] of actions) {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      // Action not supported in this browser (e.g., seekto on iOS Safari)
    }
  }

  return () => {
    for (const [action] of actions) {
      try {
        ms.setActionHandler(action, null);
      } catch {
        // Ignore
      }
    }
  };
}

export type EqPresetKey = 'flat' | 'bass' | 'vocal' | 'chill';

export const EQ_PRESETS: Record<EqPresetKey, { label: string; gains: [number, number, number] }> = {
  flat: { label: 'Flat', gains: [0, 0, 0] },
  bass: { label: 'Road Bass', gains: [6, 1, 2] },
  vocal: { label: 'Vocal', gains: [-2, 5, 3] },
  chill: { label: 'Night Chill', gains: [3, -2, -3] },
};

/**
 * Manages a 3-band Web Audio API Equalizer attached to an HTMLAudioElement.
 * Relies on same-origin audio streams (/api/music/stream) so AudioContext never taints.
 */
export class AudioEqualizer {
  private ctx: AudioContext | null = null;
  private attachedEl: HTMLAudioElement | null = null;
  private lowFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private highFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private preset: EqPresetKey = 'flat';

  attach(audioEl: HTMLAudioElement | null) {
    if (!audioEl || this.attachedEl === audioEl) {
      this.resume();
      return;
    }

    // Mobile browsers (Android & iOS) throttle Web Audio AudioContext when screen is locked,
    // causing background freeze and "tic-tic" underruns if <audio> is routed through createMediaElementSource.
    // Bypass Web Audio graph on mobile so <audio> outputs directly through hardware OS audio pipeline.
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent || '';
      const isMobile =
        /Android|iPad|iPhone|iPod/.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isMobile) return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = this.ctx || new AudioCtx();
      this.ctx = ctx;
      sharedActiveAudioCtx = ctx;

      const source = ctx.createMediaElementSource(audioEl);
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 120;

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1000;
      mid.Q.value = 1;

      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 8000;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.8;

      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(analyser);
      analyser.connect(ctx.destination);

      this.attachedEl = audioEl;
      this.lowFilter = low;
      this.midFilter = mid;
      this.highFilter = high;
      this.analyser = analyser;
      this.setPreset(this.preset);
      this.resume();
    } catch {
      // Fallback cleanly to un-equalized HTMLAudioElement playback
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setPreset(key: EqPresetKey) {
    this.preset = key;
    const [low, mid, high] = EQ_PRESETS[key].gains;
    if (this.lowFilter) this.lowFilter.gain.value = low;
    if (this.midFilter) this.midFilter.gain.value = mid;
    if (this.highFilter) this.highFilter.gain.value = high;
  }

  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }
}
