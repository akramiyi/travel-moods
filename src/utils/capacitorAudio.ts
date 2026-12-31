import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { NativeAudio } from '@capgo/capacitor-native-audio';
import { MediaSession } from '@capgo/capacitor-media-session';

export const DEFAULT_APP_ORIGIN =
  (import.meta.env.VITE_APP_URL as string | undefined)?.trim().replace(/\/+$/, '') ||
  'https://travelmoods.sbs';

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';

export const STREAM_PROXY_URL =
  (import.meta.env.VITE_STREAM_PROXY_URL as string | undefined) || '';

export const GITHUB_REPO_URL = 'https://github.com/akramiyi/travel-moods';

export const GITHUB_RELEASES_URL =
  'https://github.com/akramiyi/travel-moods/releases/latest';

export interface NativeQueueTrackItem {
  id: string;
  trackId?: string;
  url: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
}

export interface PendingQueueTrackItem {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
}

export interface NativeQueuePlaybackState {
  index: number;
  trackId: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  currentTime: number;
  bufferedSec?: number;
  bufferAheadSec?: number;
  duration: number;
  playbackState?: string;
  diskCacheBytes?: number;
  networkConnected?: boolean;
  isPlaying: boolean;
  queueSize: number;
  pauseReason: string;
  audioFocusLossReason?: string;
}

export interface NativeOfflineTrackItem {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  duration?: string;
  filePath?: string;
  fileUri?: string;
  fileSize?: number;
  downloadedAt?: number;
}

export interface DownloadProgressEvent {
  trackId: string;
  percent: number;
  status: 'downloading' | 'completed' | 'error';
  message?: string;
  track?: NativeOfflineTrackItem;
}

interface NativeQueuePluginInterface {
  setQueue(opts: {
    items: NativeQueueTrackItem[];
    pendingTracks?: PendingQueueTrackItem[];
    apiBaseUrl?: string;
    preferredLanguages?: string[];
    preferredMoods?: string[];
    followedArtists?: string[];
    strictArtist?: string;
    startIndex?: number;
    resumeAtSec?: number;
    autoplay?: boolean;
    volume?: number;
  }): Promise<void>;
  updatePendingQueue(opts: {
    pendingTracks: PendingQueueTrackItem[];
    apiBaseUrl?: string;
    preferredLanguages?: string[];
    preferredMoods?: string[];
    followedArtists?: string[];
    strictArtist?: string;
    clear?: boolean;
  }): Promise<void>;
  setTasteProfile(opts: {
    preferredLanguages?: string[];
    preferredMoods?: string[];
    followedArtists?: string[];
    strictArtist?: string;
  }): Promise<void>;
  setLikedTrackIds(opts: { trackIds: string[] }): Promise<void>;
  addQueueItems(opts: { items: NativeQueueTrackItem[] }): Promise<void>;
  replaceUpcomingItems(opts: {
    items: NativeQueueTrackItem[];
    pendingTracks?: PendingQueueTrackItem[];
    apiBaseUrl?: string;
    preferredLanguages?: string[];
    preferredMoods?: string[];
    followedArtists?: string[];
    strictArtist?: string;
  }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  next(): Promise<{ moved: boolean }>;
  prev(): Promise<{ moved: boolean }>;
  playIndex(opts: { index: number }): Promise<void>;
  playIfQueued(opts: { trackId: string; volume?: number; resumeAtSec?: number }): Promise<{ jumped: boolean }>;
  seekTo(opts: { time: number }): Promise<{ ok: boolean }>;
  setScrubbing(opts: { enabled: boolean }): Promise<void>;
  setVolume(opts: { volume: number }): Promise<void>;
  setRate(opts: { rate: number }): Promise<void>;
  setRepeatMode(opts: { mode: 'off' | 'all' | 'one' }): Promise<void>;
  setPauseAtEndOfTrack(opts: { enabled: boolean }): Promise<void>;
  setEqualizerPreset(opts: { preset: string }): Promise<{ preset: string }>;
  setCrossfade(opts: { enabled: boolean; durationMs?: number }): Promise<{ enabled: boolean; durationMs: number }>;
  downloadTrackOffline(opts: {
    trackId: string;
    url: string;
    title?: string;
    artist?: string;
    album?: string;
    artworkUrl?: string;
    duration?: string;
  }): Promise<{ ok: boolean; track?: NativeOfflineTrackItem }>;
  getOfflineTracks(): Promise<{ tracks: NativeOfflineTrackItem[] }>;
  removeOfflineTrack(opts: { trackId: string }): Promise<{ removed: boolean }>;
  startVoiceSearch(): Promise<{ transcript: string }>;
  stop(): Promise<void>;
  getPlaybackState(): Promise<NativeQueuePlaybackState>;
  isBatteryOptimizationIgnored(): Promise<{ ignored: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<{ opened: boolean; alreadyIgnored?: boolean }>;
  getDataSaverStatus(): Promise<{ enabled: boolean; status: number }>;
  openDataSaverSettings(): Promise<{ opened: boolean }>;
  getAudioOutputDevice(): Promise<{ name: string; type: 'bluetooth' | 'wired' | 'speaker'; isExternal: boolean }>;
  openAudioOutputSettings(): Promise<{ opened: boolean }>;
  triggerHaptic(opts?: { style?: 'light' | 'medium' | 'confirm' }): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'trackChange',
    cb: (ev: {
      index: number;
      trackId: string;
      title: string;
      artist: string;
      album?: string;
      artworkUrl?: string;
      reason: number;
    }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'stateChange',
    cb: (ev: {
      isPlaying: boolean;
      state: 'playing' | 'paused';
      reason: string;
      audioFocusLossReason?: string;
    }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'queueEnded',
    cb: (ev: { index: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'trackError',
    cb: (ev: {
      index?: number;
      trackId?: string;
      message: string;
      errorCodeName?: string;
      handledNatively?: boolean;
    }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'downloadProgress',
    cb: (ev: DownloadProgressEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'queueToppedUp',
    cb: (ev: { count: number; trackIds?: string[] }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'audioOutputChanged',
    cb: (ev: { name: string; type: 'bluetooth' | 'wired' | 'speaker'; isExternal: boolean }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'nativeLikeToggle',
    cb: (ev: { trackId: string; liked: boolean }) => void
  ): Promise<PluginListenerHandle>;
}

const NativeQueue = registerPlugin<NativeQueuePluginInterface>('NativeQueue');

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeQueueAvailable(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('NativeQueue')
    );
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
  // When NativeQueue (Media3 MediaSessionService) is available, it owns OS MediaSession notifications natively.
  if (isNativeQueueAvailable() || !isNativeMediaSessionAvailable()) return;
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
  if (isNativeQueueAvailable() || !isNativeMediaSessionAvailable()) return;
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
  if (isNativeQueueAvailable() || !isNativeMediaSessionAvailable()) return;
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
  if (isNativeQueueAvailable() || !isNativeMediaSessionAvailable()) return;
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
    MediaSession.setActionHandler({ action: 'seekbackward' }, (d: any) => {
      const offset = typeof d?.seekTime === 'number' && d.seekTime > 0 ? d.seekTime : 10;
      handlers.onSeekBy?.(-offset);
    });
    MediaSession.setActionHandler({ action: 'seekforward' }, (d: any) => {
      const offset = typeof d?.seekTime === 'number' && d.seekTime > 0 ? d.seekTime : 10;
      handlers.onSeekBy?.(offset);
    });
  } catch {
    // Ignore
  }
}

function getNativeApiBaseOrigin(): string {
  const configuredBase = API_BASE_URL.trim().replace(/\/+$/, '');
  if (
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().endsWith('.pages.dev')
  ) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return (configuredBase || DEFAULT_APP_ORIGIN).replace(/\/+$/, '');
}

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const configuredBase = API_BASE_URL.trim().replace(/\/+$/, '');
  if (isNativeCapacitor()) {
    if (path.startsWith('/')) {
      return `${getNativeApiBaseOrigin()}${path}`;
    }
    return path;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    // Keep same-origin /api requests on localhost, Cloudflare Pages previews, or matching origin
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.pages.dev') ||
      window.location.origin === configuredBase
    ) {
      return path;
    }
  }
  if (configuredBase && path.startsWith('/')) {
    return `${configuredBase}${path}`;
  }
  return path;
}

// ============================================================================
// NativeQueue (Media3 ExoPlayer + MediaSessionService + PARTIAL_WAKE_LOCK)
// ============================================================================
let nqListenersAttached = false;
let nqTrackHandle: PluginListenerHandle | null = null;
let nqStateHandle: PluginListenerHandle | null = null;
let nqEndedHandle: PluginListenerHandle | null = null;
let nqErrorHandle: PluginListenerHandle | null = null;
let nqToppedUpHandle: PluginListenerHandle | null = null;

type NativeQueueCallbacks = {
  onTrackChange?: (ev: {
    index: number;
    trackId: string;
    title: string;
    artist: string;
    album?: string;
    artworkUrl?: string;
    reason: number;
  }) => void;
  onStateChange?: (ev: {
    isPlaying: boolean;
    state: 'playing' | 'paused';
    reason: string;
    audioFocusLossReason?: string;
  }) => void;
  onQueueEnded?: (ev: { index: number }) => void;
  onTrackError?: (ev: {
    index?: number;
    trackId?: string;
    message: string;
    errorCodeName?: string;
    handledNatively?: boolean;
  }) => void;
  onQueueToppedUp?: (ev: { count: number; trackIds?: string[] }) => void;
};

const nqCallbacks: NativeQueueCallbacks = {};

export async function ensureNativeQueueListeners(callbacks: NativeQueueCallbacks): Promise<void> {
  nqCallbacks.onTrackChange = callbacks.onTrackChange;
  nqCallbacks.onStateChange = callbacks.onStateChange;
  nqCallbacks.onQueueEnded = callbacks.onQueueEnded;
  nqCallbacks.onTrackError = callbacks.onTrackError;
  nqCallbacks.onQueueToppedUp = callbacks.onQueueToppedUp;

  if (!isNativeQueueAvailable() || nqListenersAttached) return;
  nqListenersAttached = true;

  nqTrackHandle = await NativeQueue.addListener('trackChange', (ev) => {
    nqCallbacks.onTrackChange?.(ev);
  });
  nqStateHandle = await NativeQueue.addListener('stateChange', (ev) => {
    nqCallbacks.onStateChange?.(ev);
  });
  nqEndedHandle = await NativeQueue.addListener('queueEnded', (ev) => {
    nqCallbacks.onQueueEnded?.(ev);
  });
  nqErrorHandle = await NativeQueue.addListener('trackError', (ev) => {
    nqCallbacks.onTrackError?.(ev);
  });
  nqToppedUpHandle = await NativeQueue.addListener('queueToppedUp', (ev) => {
    nqCallbacks.onQueueToppedUp?.(ev);
  });
}

export interface NativeTasteProfile {
  preferredLanguages?: string[];
  preferredMoods?: string[];
  followedArtists?: string[];
  strictArtist?: string;
}

export async function startNativeQueue(params: {
  items: NativeQueueTrackItem[];
  pendingTracks?: PendingQueueTrackItem[];
  tasteProfile?: NativeTasteProfile;
  startIndex?: number;
  resumeAtSec?: number;
  autoplay?: boolean;
  volume?: number;
  callbacks: NativeQueueCallbacks;
}): Promise<boolean> {
  if (!isNativeQueueAvailable() || params.items.length === 0) return false;
  // Stop legacy single-track NativeAudio only if it was actually active (avoids redundant async bridge turn)
  if (currentAssetId) {
    await stopNativeCapAudio().catch(() => {});
  }
  if (nqListenersAttached) {
    nqCallbacks.onTrackChange = params.callbacks.onTrackChange;
    nqCallbacks.onStateChange = params.callbacks.onStateChange;
    nqCallbacks.onQueueEnded = params.callbacks.onQueueEnded;
    nqCallbacks.onTrackError = params.callbacks.onTrackError;
    nqCallbacks.onQueueToppedUp = params.callbacks.onQueueToppedUp;
  } else {
    await ensureNativeQueueListeners(params.callbacks);
  }
  const normalized = params.items.map((item) => ({
    ...item,
    trackId: item.trackId || item.id,
    url: resolveApiUrl(item.url),
  }));
  const baseOrigin = getNativeApiBaseOrigin();
  await NativeQueue.setQueue({
    items: normalized,
    pendingTracks: params.pendingTracks,
    apiBaseUrl: baseOrigin,
    preferredLanguages: params.tasteProfile?.preferredLanguages,
    preferredMoods: params.tasteProfile?.preferredMoods,
    followedArtists: params.tasteProfile?.followedArtists,
    strictArtist: params.tasteProfile?.strictArtist ?? '',
    startIndex: params.startIndex ?? 0,
    resumeAtSec: params.resumeAtSec ?? 0,
    autoplay: params.autoplay ?? true,
    volume: params.volume ?? 1.0,
  });
  return true;
}

export async function updateNativePendingQueue(
  pendingTracks: PendingQueueTrackItem[],
  clear = false,
  tasteProfile?: NativeTasteProfile
): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  const baseOrigin = getNativeApiBaseOrigin();
  try {
    await NativeQueue.updatePendingQueue({
      pendingTracks,
      apiBaseUrl: baseOrigin,
      preferredLanguages: tasteProfile?.preferredLanguages,
      preferredMoods: tasteProfile?.preferredMoods,
      followedArtists: tasteProfile?.followedArtists,
      strictArtist: tasteProfile?.strictArtist ?? '',
      clear,
    });
  } catch {
    // Ignore
  }
}

export async function appendNativeQueueItems(items: NativeQueueTrackItem[]): Promise<void> {
  if (!isNativeQueueAvailable() || items.length === 0) return;
  try {
    await NativeQueue.addQueueItems({
      items: items.map((item) => ({ ...item, trackId: item.trackId || item.id, url: resolveApiUrl(item.url) })),
    });
  } catch {
    // Ignore
  }
}

export async function replaceUpcomingNativeQueue(
  items: NativeQueueTrackItem[],
  pendingTracks?: PendingQueueTrackItem[],
  tasteProfile?: NativeTasteProfile
): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  const baseOrigin = getNativeApiBaseOrigin();
  try {
    await NativeQueue.replaceUpcomingItems({
      items: items.map((item) => ({ ...item, trackId: item.trackId || item.id, url: resolveApiUrl(item.url) })),
      pendingTracks,
      apiBaseUrl: baseOrigin,
      preferredLanguages: tasteProfile?.preferredLanguages,
      preferredMoods: tasteProfile?.preferredMoods,
      followedArtists: tasteProfile?.followedArtists,
      strictArtist: tasteProfile?.strictArtist ?? '',
    });
  } catch {
    // Ignore
  }
}

export async function nativeQueueSetTasteProfile(tasteProfile: NativeTasteProfile): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  try {
    await NativeQueue.setTasteProfile({
      preferredLanguages: tasteProfile.preferredLanguages || [],
      preferredMoods: tasteProfile.preferredMoods || [],
      followedArtists: tasteProfile.followedArtists || [],
      strictArtist: tasteProfile.strictArtist ?? '',
    });
  } catch {
    // Ignore
  }
}

export async function nativeQueueSetLikedTrackIds(trackIds: string[]): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  try {
    await NativeQueue.setLikedTrackIds({ trackIds });
  } catch {
    // Ignore
  }
}

export function addNativeLikeToggleListener(
  cb: (ev: { trackId: string; liked: boolean }) => void
): Promise<PluginListenerHandle> | null {
  if (!isNativeQueueAvailable()) return null;
  return NativeQueue.addListener('nativeLikeToggle', cb);
}

export async function nativeQueuePlay(): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.play().catch(() => {});
}

export async function nativeQueuePause(): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.pause().catch(() => {});
}

export async function nativeQueueNext(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.next();
    return Boolean(res?.moved);
  } catch {
    return false;
  }
}

export async function nativeQueuePrev(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.prev();
    return Boolean(res?.moved);
  } catch {
    return false;
  }
}

export async function nativeQueuePlayIndex(index: number): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.playIndex({ index }).catch(() => {});
}

export async function nativeQueuePlayIfQueued(params: {
  trackId: string;
  volume?: number;
  resumeAtSec?: number;
}): Promise<boolean> {
  if (!isNativeQueueAvailable() || !params.trackId) return false;
  try {
    const res = await NativeQueue.playIfQueued(params);
    return Boolean(res?.jumped);
  } catch {
    return false;
  }
}

export async function nativeQueueSeek(timeSec: number): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.seekTo({ time: timeSec });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function nativeQueueSetScrubbing(enabled: boolean): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setScrubbing({ enabled }).catch(() => {});
}

export async function nativeQueueSetVolume(volume: number): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setVolume({ volume }).catch(() => {});
}

export async function nativeQueueSetRate(rate: number): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setRate({ rate }).catch(() => {});
}

export async function nativeQueueSetRepeatMode(mode: 'off' | 'all' | 'one'): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setRepeatMode({ mode }).catch(() => {});
}

export async function nativeQueueSetEqualizerPreset(preset: string): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setEqualizerPreset({ preset }).catch(() => {});
}

export async function nativeQueueSetCrossfade(enabled: boolean, durationMs = 3000): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setCrossfade({ enabled, durationMs }).catch(() => {});
}

export async function nativeQueueSetPauseAtEndOfTrack(enabled: boolean): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.setPauseAtEndOfTrack({ enabled }).catch(() => {});
}

const OFFLINE_CACHE_KEY = 'travel_moods_offline_tracks';

export function readCachedOfflineTracks(): NativeOfflineTrackItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedOfflineTracks(items: NativeOfflineTrackItem[]): void {
  try {
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('travel-moods-offline-updated'));
  } catch {
    // Ignore
  }
}

export async function getOfflineTracksNative(): Promise<NativeOfflineTrackItem[]> {
  if (!isNativeQueueAvailable()) {
    return readCachedOfflineTracks();
  }
  try {
    const res = await NativeQueue.getOfflineTracks();
    const list = Array.isArray(res?.tracks) ? res.tracks : [];
    writeCachedOfflineTracks(list);
    return list;
  } catch {
    return readCachedOfflineTracks();
  }
}

export async function downloadTrackOfflineNative(opts: {
  trackId: string;
  url: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  duration?: string;
}): Promise<NativeOfflineTrackItem | null> {
  if (!isNativeQueueAvailable()) return null;
  const res = await NativeQueue.downloadTrackOffline({
    ...opts,
    url: resolveApiUrl(opts.url),
  });
  if (res?.track) {
    const prev = readCachedOfflineTracks().filter((t) => t.trackId !== res.track!.trackId);
    writeCachedOfflineTracks([res.track, ...prev]);
    return res.track;
  }
  return null;
}

export async function removeOfflineTrackNative(trackId: string): Promise<boolean> {
  if (!trackId) return false;
  let removed = false;
  if (isNativeQueueAvailable()) {
    try {
      const res = await NativeQueue.removeOfflineTrack({ trackId });
      removed = Boolean(res?.removed);
    } catch {
      removed = false;
    }
  }
  const prev = readCachedOfflineTracks();
  const next = prev.filter((t) => t.trackId !== trackId && t.id !== trackId);
  if (next.length !== prev.length || removed) {
    writeCachedOfflineTracks(next);
  }
  return removed || next.length !== prev.length;
}

export async function addNativeDownloadProgressListener(
  cb: (ev: DownloadProgressEvent) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeQueueAvailable()) return null;
  try {
    return await NativeQueue.addListener('downloadProgress', cb);
  } catch {
    return null;
  }
}

export async function startNativeVoiceSearch(): Promise<string> {
  if (!isNativeQueueAvailable()) return '';
  const res = await NativeQueue.startVoiceSearch();
  return typeof res?.transcript === 'string' ? res.transcript.trim() : '';
}

export async function nativeQueueStop(): Promise<void> {
  if (!isNativeQueueAvailable()) return;
  await NativeQueue.stop().catch(() => {});
}

export async function getNativeQueueState(): Promise<NativeQueuePlaybackState | null> {
  if (!isNativeQueueAvailable()) return null;
  try {
    return await NativeQueue.getPlaybackState();
  } catch {
    return null;
  }
}

export async function checkBatteryOptimizationIgnored(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return true;
  try {
    const res = await NativeQueue.isBatteryOptimizationIgnored();
    return Boolean(res?.ignored);
  } catch {
    return true;
  }
}

export async function requestUnrestrictedBattery(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.requestIgnoreBatteryOptimizations();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function checkDataSaverEnabled(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.getDataSaverStatus();
    return Boolean(res?.enabled);
  } catch {
    return false;
  }
}

export async function openDataSaverSettings(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.openDataSaverSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

// ============================================================================
// Legacy single-track NativeAudio fallback (@capgo/capacitor-native-audio)
// ============================================================================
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
    await syncCapMediaPlaybackState('playing');
    await syncCapMediaPosition(total, safeTime, 1.0);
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

export interface TrackDownloadResult {
  action: 'downloaded_offline' | 'removed_offline' | 'browser_downloaded' | 'opened_external';
  message: string;
}

function sanitizeDownloadFilename(title?: string, ext = 'mp4'): string {
  const clean = (title || 'track')
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${clean || 'track'}.${ext}`;
}

/** Downloads (or toggles offline copy on APK) using OfflineAudioStore on Android or CORS/proxy Blob download on Web. */
export async function triggerTrackDownload(opts: {
  id?: string;
  trackId?: string;
  rawAudioUrl?: string;
  audioUrl?: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  duration?: string;
}): Promise<TrackDownloadResult> {
  const offlineKey = (opts.trackId || (opts.id && opts.id !== 'placeholder' ? opts.id : '') || '').trim();
  const isOfflineSaved = Boolean(
    offlineKey &&
      readCachedOfflineTracks().some((o) => o.trackId === offlineKey || o.id === offlineKey)
  );
  const dlUrl = opts.rawAudioUrl || opts.audioUrl || '';

  if (isNativeQueueAvailable() && offlineKey) {
    if (isOfflineSaved) {
      const removed = await removeOfflineTrackNative(offlineKey);
      return {
        action: 'removed_offline',
        message: removed ? 'Removed offline download' : 'Could not remove offline file',
      };
    }
    if (!dlUrl) {
      throw new Error('Audio stream URL is unavailable for download.');
    }
    await downloadTrackOfflineNative({
      trackId: offlineKey,
      url: dlUrl,
      title: opts.title,
      artist: opts.artist,
      album: opts.album,
      artworkUrl: opts.artworkUrl,
      duration: opts.duration,
    });
    return {
      action: 'downloaded_offline',
      message: 'Saved for offline playback ✓',
    };
  }

  if (!dlUrl) {
    throw new Error('Audio stream URL is unavailable for download.');
  }

  const resolved = resolveApiUrl(dlUrl);
  if (isNativeCapacitor()) {
    try {
      await Browser.open({ url: resolved });
    } catch {
      window.open(resolved, '_blank', 'noopener,noreferrer');
    }
    return {
      action: 'opened_external',
      message: 'Opened download in browser',
    };
  }

  const candidates = [resolved];
  if (/^https?:\/\//i.test(resolved) && !resolved.includes('/api/music/stream')) {
    candidates.push(resolveApiUrl(`/api/music/stream?url=${encodeURIComponent(resolved)}`));
  }

  let lastError: unknown = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      if (!blob || blob.size <= 0) {
        throw new Error('Empty audio response');
      }
      const contentType = (res.headers.get('content-type') || blob.type || '').toLowerCase();
      const ext =
        contentType.includes('mpeg') || contentType.includes('mp3') || /\.mp3(\?|$)/i.test(url)
          ? 'mp3'
          : 'mp4';
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = sanitizeDownloadFilename(opts.title, ext);
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      return {
        action: 'browser_downloaded',
        message: 'Download started ✓',
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Download failed');
}

export async function cleanupNativeCapListeners(): Promise<void> {
  await completeHandle?.remove();
  await timeHandle?.remove();
  await stateHandle?.remove();
  completeHandle = null;
  timeHandle = null;
  stateHandle = null;
  listenersAttached = false;
  await nqTrackHandle?.remove();
  await nqStateHandle?.remove();
  await nqEndedHandle?.remove();
  await nqErrorHandle?.remove();
  await nqToppedUpHandle?.remove();
  nqTrackHandle = null;
  nqStateHandle = null;
  nqEndedHandle = null;
  nqErrorHandle = null;
  nqToppedUpHandle = null;
  nqListenersAttached = false;
}

export interface NativeAudioOutputInfo {
  name: string;
  type: 'bluetooth' | 'wired' | 'speaker';
  isExternal: boolean;
}

export async function getNativeAudioOutputDevice(): Promise<NativeAudioOutputInfo | null> {
  if (!isNativeQueueAvailable()) return null;
  try {
    return await NativeQueue.getAudioOutputDevice();
  } catch {
    return null;
  }
}

export async function openNativeAudioOutputSettings(): Promise<boolean> {
  if (!isNativeQueueAvailable()) return false;
  try {
    const res = await NativeQueue.openAudioOutputSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export function addNativeAudioOutputListener(
  cb: (info: NativeAudioOutputInfo) => void
): Promise<PluginListenerHandle> | null {
  if (!isNativeQueueAvailable()) return null;
  return NativeQueue.addListener('audioOutputChanged', cb);
}

export function triggerNativeHaptic(style: 'light' | 'medium' | 'confirm' = 'light'): void {
  if (!isNativeQueueAvailable()) return;
  NativeQueue.triggerHaptic({ style }).catch(() => {});
}
