import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { NativeAudio } from '@capgo/capacitor-native-audio';
import { MediaSession } from '@capgo/capacitor-media-session';

export const DEFAULT_APP_ORIGIN =
  (import.meta.env.VITE_APP_URL as string | undefined) || 'https://travel-moods.pages.dev';

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';

export const STREAM_PROXY_URL =
  (import.meta.env.VITE_STREAM_PROXY_URL as string | undefined) || '';

export const ANDROID_APK_URL =
  import.meta.env.VITE_ANDROID_APK_URL ||
  'https://github.com/akramiyi/travel-moods/releases/latest/download/travel-moods.apk';

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAudioPluginAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeAudio');
  } catch {
    return false;
  }
}

export function isNativeMediaSessionAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MediaSession');
  } catch {
    return false;
  }
}

export async function syncCapMediaMetadata(params: {
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
}): Promise<void> {
  if (!isNativeMediaSessionAvailable()) return;
  try {
    await MediaSession.setMetadata({
      title: params.title || 'Travel Moods',
      artist: params.artist || 'Travel Moods',
      album: params.album || 'Travel Moods',
      artwork: params.coverUrl
        ? [{ src: params.coverUrl, sizes: '512x512', type: 'image/png' }]
        : undefined,
    });
  } catch {
    // Ignore
  }
}

export async function syncCapMediaPlaybackState(state: 'playing' | 'paused' | 'none'): Promise<void> {
  if (!isNativeMediaSessionAvailable()) return;
  try {
    await MediaSession.setPlaybackState({ playbackState: state });
  } catch {
    // Ignore
  }
}

export async function syncCapMediaPosition(
  duration: number,
  position: number,
  playbackRate = 1
): Promise<void> {
  if (!isNativeMediaSessionAvailable()) return;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position) || position < 0) return;
  try {
    await MediaSession.setPositionState({
      duration,
      position: Math.min(position, duration),
      playbackRate: playbackRate || 1,
    });
  } catch {
    // Ignore
  }
}

export function registerCapMediaHandlers(handlers: {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekTo?: (sec: number) => void;
  onSeekBy?: (delta: number) => void;
}): void {
  if (!isNativeMediaSessionAvailable()) return;
  try {
    MediaSession.setActionHandler({ action: 'play' }, () => handlers.onPlay());
    MediaSession.setActionHandler({ action: 'pause' }, () => handlers.onPause());
    MediaSession.setActionHandler({ action: 'nexttrack' }, () => handlers.onNext());
    MediaSession.setActionHandler({ action: 'previoustrack' }, () => handlers.onPrev());
    MediaSession.setActionHandler({ action: 'seekto' }, (d) => {
      if (typeof d?.seekTime === 'number' && handlers.onSeekTo) {
        handlers.onSeekTo(d.seekTime);
      }
    });
    MediaSession.setActionHandler({ action: 'seekbackward' }, () => handlers.onSeekBy?.(-10));
    MediaSession.setActionHandler({ action: 'seekforward' }, () => handlers.onSeekBy?.(10));
  } catch {
    // Ignore
  }
}

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const configuredBase = API_BASE_URL.trim().replace(/\/+$/, '');
  if (configuredBase && path.startsWith('/')) {
    return `${configuredBase}${path}`;
  }
  if (isNativeCapacitor() && path.startsWith('/')) {
    return `${DEFAULT_APP_ORIGIN.replace(/\/+$/, '')}${path}`;
  }
  return path;
}

let configured = false;
let currentAssetId: string | null = null;
let listenersAttached = false;
let completeHandle: PluginListenerHandle | null = null;
let timeHandle: PluginListenerHandle | null = null;
let stateHandle: PluginListenerHandle | null = null;

type NativeCallbacks = {
  onComplete?: () => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlaybackState?: (state: 'playing' | 'paused' | 'stopped', reason?: string) => void;
};

const activeCallbacks: NativeCallbacks = {};

export async function configureNativeAudio(): Promise<void> {
  if (!isNativeCapacitor() || configured) return;
  configured = true;
  try {
    await NativeAudio.setDebugMode({ enabled: true }).catch(() => {});
    await NativeAudio.configure({
      focus: true,
      background: true,
      backgroundPlayback: true,
      showNotification: true,
      progressInterval: 0.5,
      seekBackwardSeconds: 10,
      seekForwardSeconds: 10,
    });
  } catch (err) {
    console.warn('[Capacitor NativeAudio] configure failed:', err);
  }
}

async function ensureListeners(): Promise<void> {
  if (!isNativeCapacitor() || listenersAttached) return;
  listenersAttached = true;

  completeHandle = await NativeAudio.addListener('complete', (ev) => {
    if (!currentAssetId || ev.assetId === currentAssetId) {
      activeCallbacks.onComplete?.();
    }
  });

  timeHandle = await NativeAudio.addListener('currentTime', async (ev) => {
    if (!currentAssetId || ev.assetId !== currentAssetId) return;
    let total = 0;
    try {
      const dur = await NativeAudio.getDuration({ assetId: currentAssetId });
      total = Number(dur?.duration || 0);
    } catch {
      // Ignore duration lookup failure
    }
    activeCallbacks.onTimeUpdate?.(Number(ev.currentTime || 0), total);
  });

  stateHandle = await NativeAudio.addListener('playbackState', (ev) => {
    if (!currentAssetId || ev.assetId !== currentAssetId) return;
    const resolved = ev.state || (ev.isPlaying ? 'playing' : 'paused');
    activeCallbacks.onPlaybackState?.(resolved, ev.reason);
  });
}

export async function getNativeCapPosition(): Promise<{ currentTime: number; duration: number } | null> {
  if (!isNativeCapacitor() || !currentAssetId) return null;
  try {
    const [curRes, durRes] = await Promise.all([
      NativeAudio.getCurrentTime({ assetId: currentAssetId }).catch(() => ({ currentTime: 0 })),
      NativeAudio.getDuration({ assetId: currentAssetId }).catch(() => ({ duration: 0 })),
    ]);
    return {
      currentTime: Number(curRes?.currentTime || 0),
      duration: Number(durRes?.duration || 0),
    };
  } catch {
    return null;
  }
}

export async function playNativeCapTrack(params: {
  assetId: string;
  url: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  volume?: number;
  resumeAt?: number;
  autoplay?: boolean;
  onComplete?: () => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlaybackState?: (state: 'playing' | 'paused' | 'stopped', reason?: string) => void;
  onLoadFailed?: (reason: string) => void;
}): Promise<boolean> {
  if (!isNativeCapacitor()) return false;

  activeCallbacks.onComplete = params.onComplete;
  activeCallbacks.onTimeUpdate = params.onTimeUpdate;
  activeCallbacks.onPlaybackState = params.onPlaybackState;

  await configureNativeAudio();
  await ensureListeners();

  const nextId = `tm_${params.assetId}_${Date.now()}`;
  const prevId = currentAssetId;
  currentAssetId = nextId;

  if (prevId) {
    try {
      await NativeAudio.stop({ assetId: prevId, deactivateAudioSession: false });
    } catch {
      // Ignore
    }
    try {
      await NativeAudio.unload({ assetId: prevId });
    } catch {
      // Ignore
    }
  }

  // Abort if user switched tracks while stopping previous track
  if (currentAssetId !== nextId) return false;

  const vol = Math.max(0, Math.min(1.0, params.volume ?? 1.0));
  const resolvedUrl = resolveApiUrl(params.url);

  await NativeAudio.preload({
    assetId: nextId,
    assetPath: resolvedUrl,
    isUrl: true,
    volume: vol,
    notificationMetadata: {
      title: params.title,
      artist: params.artist,
      album: params.album || 'Travel Moods',
      artworkUrl: params.artworkUrl,
    },
  });

  // If user tapped another track while preloading, unload this stale asset and exit
  if (currentAssetId !== nextId) {
    NativeAudio.unload({ assetId: nextId }).catch(() => {});
    return false;
  }

  if (params.autoplay !== false) {
    await NativeAudio.play({
      assetId: nextId,
      time: params.resumeAt && params.resumeAt > 0 ? params.resumeAt : undefined,
      volume: vol,
    });
    // Fetch duration right after play starts, and verify ExoPlayer actually started advancing
    window.setTimeout(async () => {
      const pos = await getNativeCapPosition();
      if (pos && currentAssetId === nextId) {
        activeCallbacks.onTimeUpdate?.(pos.currentTime, pos.duration);
      }
    }, 500);

    window.setTimeout(async () => {
      if (currentAssetId !== nextId) return;
      try {
        const [pos, stateRes] = await Promise.all([
          getNativeCapPosition(),
          NativeAudio.getPlaybackState({ assetId: nextId }).catch(() => null),
        ]);
        const cur = pos?.currentTime || 0;
        const dur = pos?.duration || 0;
        if (cur <= 0.05 && dur <= 0 && !stateRes?.isPlaying) {
          console.warn('[Capacitor NativeAudio] Stream stuck at 0:00 after 4.5s, falling back to HTML5 audio');
          try {
            await NativeAudio.stop({ assetId: nextId });
            await NativeAudio.unload({ assetId: nextId });
          } catch {
            // Ignore
          }
          params.onLoadFailed?.('ExoPlayer stream stuck at 0:00');
        }
      } catch {
        // Ignore check error
      }
    }, 4500);
  }
  return true;
}

export async function stopNativeCapAudio(): Promise<void> {
  if (!isNativeCapacitor() || !currentAssetId) return;
  const id = currentAssetId;
  currentAssetId = null;
  try {
    await NativeAudio.stop({ assetId: id, deactivateAudioSession: true });
  } catch {
    // Ignore
  }
  try {
    await NativeAudio.unload({ assetId: id });
  } catch {
    // Ignore
  }
  await syncCapMediaPlaybackState('none');
}

export async function pauseNativeCapAudio(): Promise<void> {
  if (!isNativeCapacitor() || !currentAssetId) return;
  try {
    await NativeAudio.pause({ assetId: currentAssetId });
  } catch {
    // Ignore
  }
}

export async function resumeNativeCapAudio(): Promise<void> {
  if (!isNativeCapacitor() || !currentAssetId) return;
  try {
    await NativeAudio.resume({ assetId: currentAssetId });
  } catch {
    // Ignore
  }
}

export async function seekNativeCapAudio(timeSec: number, durationSec?: number): Promise<boolean> {
  if (!isNativeCapacitor() || !currentAssetId) return false;
  let total = Number(durationSec || 0);
  if (!Number.isFinite(total) || total <= 0) {
    try {
      const durRes = await NativeAudio.getDuration({ assetId: currentAssetId });
      total = Number(durRes?.duration || 0);
    } catch {
      return false;
    }
  }
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(timeSec)) {
    return false;
  }
  const safeTime = Math.max(0, Math.min(timeSec, Math.max(0, total - 0.5)));
  try {
    await NativeAudio.setCurrentTime({ assetId: currentAssetId, time: safeTime });
    return true;
  } catch (err) {
    console.warn('[Capacitor NativeAudio] seek failed:', err);
    return false;
  }
}

export async function setNativeCapVolume(volume: number): Promise<void> {
  if (!isNativeCapacitor() || !currentAssetId) return;
  try {
    await NativeAudio.setVolume({
      assetId: currentAssetId,
      volume: Math.max(0, Math.min(1.0, volume)),
    });
  } catch {
    // Ignore
  }
}

export async function setNativeCapRate(rate: number): Promise<void> {
  if (!isNativeCapacitor() || !currentAssetId) return;
  try {
    await NativeAudio.setRate({ assetId: currentAssetId, rate });
  } catch {
    // Ignore
  }
}

export async function cleanupNativeCapListeners(): Promise<void> {
  await completeHandle?.remove();
  await timeHandle?.remove();
  await stateHandle?.remove();
  completeHandle = null;
  timeHandle = null;
  stateHandle = null;
  listenersAttached = false;
}
