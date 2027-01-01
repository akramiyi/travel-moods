import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { TRACK_LIST } from '../data/cyberData';
import { MiniMarqueeText } from './MiniMarqueeText';
import { ArtistLinks } from './ArtistLinks';
import { useCoverPalette } from '../utils/coverColor';
import {
  buildProxyStreamUrl,
  fetchSongSuggestions,
  getCachedTrackAudioSync,
  invalidateTrackResolveCache,
  resolveTrackAudioCached,
  preWarmTracksAudio,
  searchMusicTracks,
} from '../utils/musicApi';
import { warmCanvasMedia } from '../utils/canvasCache';
import { fetchWithResilience } from '../utils/networkManager';
import {
  recordArtistLike,
  recordExplicitLikeFeedback,
  recordPlaybackOutcome,
  recordRecentPlayback,
  reRankPendingTracks,
  getUserTasteFromStorage,
} from '../utils/recommendationFeedback';
import { AudioOutputIcon } from './AudioOutputIcon';
import { getThumbCoverUrl, handleThumbFallbackError } from '../utils/imageUrl';
const AudioOutputSheet = React.lazy(() =>
  import('./AudioOutputSheet').then((m) => ({ default: m.AudioOutputSheet }))
);
const QueueBottomSheet = React.lazy(() =>
  import('./QueueBottomSheet').then((m) => ({ default: m.QueueBottomSheet }))
);
const SleepTimerSheet = React.lazy(() =>
  import('./SleepTimerSheet').then((m) => ({ default: m.SleepTimerSheet }))
);
import { useAudioOutputDevice } from '../utils/audioOutput';
import { triggerHaptic } from '../utils/haptics';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Disc,
  ListMusic,
  X,
  Shuffle,
  Repeat,
  Repeat1,
  Timer,
  Minimize2,
  Maximize2,
  Sparkles,
  Eye,
  Sun,
  Loader2,
  Info,
  SlidersHorizontal,
  FileText,
  Radio,
  Compass,
  Download,
  ListPlus,
  Plus,
  Check,
  Heart,
  Volume2,
  VolumeX,
  PictureInPicture2,
  Bluetooth,
  Headphones,
} from 'lucide-react';
import { retroAudio } from '../utils/audio';
import {
  isIOSBrowser,
  createSilentAudioUrl,
  ensurePlaybackAudioSession,
  updateMediaSessionMetadata,
  updateMediaSessionPlaybackState,
  updateMediaSessionPosition,
  registerMediaSessionHandlers,
  AudioEqualizer,
  EQ_PRESETS,
  EqPresetKey,
} from '../utils/backgroundAudio';
import {
  isNativeCapacitor,
  isNativeAudioPluginAvailable,
  isNativeQueueAvailable,
  ensureNativeQueueListeners,
  configureNativeAudio,
  resolveApiUrl,
  startNativeQueue,
  appendNativeQueueItems,
  replaceUpcomingNativeQueue,
  nativeQueuePlay,
  nativeQueuePause,
  nativeQueueNext,
  nativeQueuePrev,
  nativeQueuePlayIfQueued,
  nativeQueueSeek,
  nativeQueueSetScrubbing,
  nativeQueueSetVolume,
  nativeQueueSetRate,
  nativeQueueSetRepeatMode,
  nativeQueueSetEqualizerPreset,
  nativeQueueSetCrossfade,
  nativeQueueSetPauseAtEndOfTrack,
  nativeQueueSetTasteProfile,
  nativeQueueSetLikedTrackIds,
  addNativeLikeToggleListener,
  updateNativePendingQueue,
  NativeTasteProfile,
  getOfflineTracksNative,
  readCachedOfflineTracks,
  addNativeDownloadProgressListener,
  triggerTrackDownload,
  nativeQueueStop,
  getNativeQueueState,
  checkBatteryOptimizationIgnored,
  requestUnrestrictedBattery,
  checkDataSaverEnabled,
  openDataSaverSettings,
  playNativeCapTrack,
  pauseNativeCapAudio,
  resumeNativeCapAudio,
  stopNativeCapAudio,
  seekNativeCapAudio,
  getNativeCapPosition,
  setNativeCapVolume,
  setNativeCapRate,
  syncCapMediaMetadata,
  syncCapMediaPlaybackState,
  syncCapMediaPosition,
  registerCapMediaHandlers,
  type NativeQueueTrackItem,
  type PendingQueueTrackItem,
} from '../utils/capacitorAudio';
import { xaliPlaylist } from '../data/xaliPlaylist';
const MoodMixSelector = React.lazy(() =>
  import('./MoodMixSelector').then((m) => ({ default: m.MoodMixSelector }))
);
const BackgroundRadioTab = React.lazy(() =>
  import('./BackgroundRadioTab').then((m) => ({ default: m.BackgroundRadioTab }))
);
const LyricsModal = React.lazy(() =>
  import('./LyricsModal').then((m) => ({ default: m.LyricsModal }))
);
const ExploreSection = React.lazy(() =>
  import('./ExploreSection').then((m) => ({ default: m.ExploreSection }))
);
const NowPlayingModal = React.lazy(() =>
  import('./NowPlayingModal').then((m) => ({ default: m.NowPlayingModal }))
);
const SaveToPlaylistModal = React.lazy(() =>
  import('./SaveToPlaylistModal').then((m) => ({ default: m.SaveToPlaylistModal }))
);
import { ScrubSeekSlider } from './ScrubSeekSlider';
import { Track } from '../types';
import {
  User,
  fetchLikedSongsFromDb,
  upsertLikedSongInDb,
  removeLikedSongFromDb,
  syncUserActivityInDb,
} from '../utils/supabaseClient';

const xaliTracks: Track[] = xaliPlaylist.map((t: any, idx: number) => ({
  id: `xali-${idx}`,
  youtubeId: t.id,
  stream_url: t.stream_url,
  rawAudioUrl: t.stream_url,
  audioUrl: t.stream_url || undefined,
  title: t.title,
  artist: t.artist,
  album: 'x@li Playlist',
  year: '2026',
  duration: '0:00',
  coverUrl: `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`,
  lyricsSnippet: '',
}));

const AuroraBackground = React.memo(() => (
  <div className="fixed inset-0 overflow-hidden pointer-events-none z-[-1]">
    <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-red-900/10 blur-[60px] animate-aurora" />
    <div
      className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-purple-900/10 blur-[70px] animate-aurora"
      style={{ animationDelay: '-5s' }}
    />
    <div
      className="absolute top-[40%] left-[30%] w-[30%] h-[30%] rounded-full bg-indigo-900/10 blur-[60px] animate-aurora"
      style={{ animationDelay: '-10s' }}
    />
  </div>
));

const MagicDust = React.memo(({ isPlaying }: { isPlaying: boolean }) => {
  if (!isPlaying) return null;
  const particles = Array.from({ length: 12 });
  return (
    <div className="absolute bottom-full left-0 right-0 h-24 pointer-events-none overflow-hidden">
      {particles.map((_, i) => {
        const left = (i * 8.3 + 4) % 96;
        const duration = 2.2 + (i % 4) * 0.6;
        const delay = (i % 5) * 0.4;
        const size = 2 + (i % 3);
        return (
          <div
            key={i}
            className="absolute bottom-0 bg-red-400 rounded-full animate-float-up blur-[1px]"
            style={{
              left: `${left}%`,
              width: `${size}px`,
              height: `${size}px`,
              animationDuration: `${duration}s`,
              animationDelay: `${delay}s`,
              boxShadow: '0 0 8px rgba(248,113,113,0.8)',
            }}
          />
        );
      })}
    </div>
  );
});

interface ExternalPlayRequest {
  tracks: Track[];
  index: number;
  label: string;
  artistScope?: string;
  nonce: number;
}

interface MusicPlayerProps {
  onTrackChange?: (index: number) => void;
  onActiveTrackChange?: (track: Track | undefined) => void;
  onUpcomingQueueChange?: (tracks: Track[]) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  onSongEnded?: () => void;
  onDrawerOpenChange?: (isOpen: boolean) => void;
  isMusicPage?: boolean;
  externalPlayRequest?: ExternalPlayRequest | null;
  isContainMode?: boolean;
  onToggleFitMode?: () => void;
  isZenMode?: boolean;
  onToggleZenMode?: () => void;
  user?: User | null;
  onRequireAuth?: (msg?: string) => void;
  openNowPlayingNonce?: number;
  onNowPlayingOpenChange?: (isOpen: boolean) => void;
}

const SLEEP_OPTIONS = [0, 15, 30, 45, 60];

const PLACEHOLDER_TRACK: Track = {
  id: 'placeholder',
  youtubeId: '',
  title: 'Koi gaana select karein',
  artist: 'Travel Moods',
  album: 'Travel Moods',
  year: '',
  duration: '0:00',
  coverUrl: '/pwa-512x512.png',
  lyricsSnippet: '',
};

export const MusicPlayer: React.FC<MusicPlayerProps> = ({
  onTrackChange,
  onActiveTrackChange,
  onUpcomingQueueChange,
  onPlayStateChange,
  onSongEnded,
  onDrawerOpenChange,
  isMusicPage = false,
  externalPlayRequest,
  isContainMode,
  onToggleFitMode,
  isZenMode,
  onToggleZenMode,
  user,
  onRequireAuth,
  openNowPlayingNonce,
  onNowPlayingOpenChange,
}) => {
  const [restoredState] = useState<{
    playlist: Track[];
    index: number;
    playlistName: string;
    savedTime: number;
    savedDuration: number;
    userPaused: boolean;
  } | null>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_last_played_state');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.playlist) && parsed.playlist.length > 0) {
        const idx = typeof parsed.index === 'number' && parsed.index >= 0 && parsed.index < parsed.playlist.length ? parsed.index : 0;
        const t = parsed.playlist[idx];
        if (t && t.id !== 'placeholder') {
          const savedTime = typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime) && parsed.currentTime > 0 ? parsed.currentTime : 0;
          const savedDuration = typeof parsed.duration === 'number' && Number.isFinite(parsed.duration) && parsed.duration > 0 ? parsed.duration : 0;
          const userPaused = typeof parsed.userPaused === 'boolean' ? parsed.userPaused : true;
          return {
            playlist: parsed.playlist,
            index: idx,
            playlistName: parsed.playlistName || 'bgradio',
            savedTime,
            savedDuration,
            userPaused,
          };
        }
      }
    } catch {
      // Ignore
    }
    return null;
  });

  const [currentPlaylist, setCurrentPlaylist] = useState<Track[]>(
    () => restoredState?.playlist || TRACK_LIST
  );
  const [currentPlaylistName, setCurrentPlaylistName] = useState<string>(
    () => restoredState?.playlistName || 'default'
  );
  const [drawerTab, setDrawerTab] = useState<'default' | 'xali' | 'bgradio' | 'aimix'>('default');
  const [xaliBgMode, setXaliBgMode] = useState<boolean>(false);
  const [customMixTracks, setCustomMixTracks] = useState<Track[]>([]);
  const [customMixLabel, setCustomMixLabel] = useState<string>('');
  const [customQueue, setCustomQueue] = useState<Track[]>([]);
  const [showMyQueue, setShowMyQueue] = useState<boolean>(false);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(
    () => restoredState?.index ?? 0
  );
  const [activeAudioOverride, setActiveAudioOverride] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(true);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('all');
  const [progress, setProgress] = useState<number>(() =>
    restoredState?.savedTime && restoredState?.savedDuration
      ? Math.min(100, (restoredState.savedTime / restoredState.savedDuration) * 100)
      : 0
  );
  const [showTracklist, setShowTracklist] = useState<boolean>(false);
  const [showExplore, setShowExplore] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(() => restoredState?.savedTime ?? 0);
  const [duration, setDuration] = useState<number>(() => restoredState?.savedDuration ?? 0);

  // Sleep Timer, EQ, Lyrics & Info Modals
  const [sleepTimer, setSleepTimer] = useState<number | null>(null);
  const [sleepTimerDisplay, setSleepTimerDisplay] = useState<string>('');
  const [showSleepMenu, setShowSleepMenu] = useState<boolean>(false);
  const [eqPreset, setEqPreset] = useState<EqPresetKey>('flat');
  const eqPresetRef = useRef<EqPresetKey>('flat');
  const [showEqMenu, setShowEqMenu] = useState<boolean>(false);
  const [showLyrics, setShowLyrics] = useState<boolean>(false);
  const [showNowPlaying, setShowNowPlaying] = useState<boolean>(false);

  useEffect(() => {
    onNowPlayingOpenChange?.(showNowPlaying);
  }, [showNowPlaying, onNowPlayingOpenChange]);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [crossfadeEnabled, setCrossfadeEnabled] = useState<boolean>(false);
  const crossfadeEnabledRef = useRef<boolean>(false);

  useEffect(() => {
    crossfadeEnabledRef.current = crossfadeEnabled;
    if (isNativeQueueAvailable()) {
      nativeQueueSetCrossfade(crossfadeEnabled, 3000);
    }
  }, [crossfadeEnabled]);

  useEffect(() => {
    if (isNativeQueueAvailable()) {
      void getOfflineTracksNative();
    }
  }, []);
  const [likedSongs, setLikedSongs] = useState<Track[]>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_liked_songs');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [bgStatusBanner, setBgStatusBanner] = useState<string | null>(null);
  const [showBatteryPrompt, setShowBatteryPrompt] = useState<boolean>(false);
  const [showDataSaverBanner, setShowDataSaverBanner] = useState<boolean>(false);
  const [likeToast, setLikeToast] = useState<{
    track: Track;
    added: boolean;
    message?: string;
    onUndo?: () => void;
    nonce: number;
  } | null>(null);
  const [savePickerTrack, setSavePickerTrack] = useState<Track | null>(null);
  const [showAudioOutputSheet, setShowAudioOutputSheet] = useState(false);
  const [showSpotifyQueue, setShowSpotifyQueue] = useState(false);
  const [showSleepSheet, setShowSleepSheet] = useState(false);
  const audioOutput = useAudioOutputDevice();
  const [showRecoBanner, setShowRecoBanner] = useState(false);
  const recoBannerTimerRef = useRef<number | null>(null);
  const recommendedTrackIdsRef = useRef<Set<string>>(new Set());
  const lastRecoBannerKeyRef = useRef<string>('');
  const [offlineSavedIds, setOfflineSavedIds] = useState<Set<string>>(
    () => new Set(readCachedOfflineTracks().map((t) => t.trackId || t.id))
  );
  const [isDownloadingTrack, setIsDownloadingTrack] = useState(false);
  const [downloadProgressPct, setDownloadProgressPct] = useState<number | null>(null);
  const likeToastTimerRef = useRef<number | null>(null);
  const bgBannerTimerRef = useRef<number | null>(null);

  const likedSongsRef = useRef<Track[]>(likedSongs);
  likedSongsRef.current = likedSongs;
  const userRef = useRef(user);
  userRef.current = user;

  const collectLikedTrackIds = useCallback((tracks: Track[]): string[] => {
    const out = new Set<string>();
    for (const t of tracks) {
      if (t.track_id && t.track_id.trim()) out.add(t.track_id.trim());
      if (t.id && t.id.trim()) out.add(t.id.trim());
    }
    return Array.from(out);
  }, []);

  useEffect(() => {
    if (!isNativeQueueAvailable()) return;
    void nativeQueueSetLikedTrackIds(collectLikedTrackIds(likedSongs));
  }, [likedSongs, collectLikedTrackIds]);

  useEffect(() => {
    const handlePromise = addNativeLikeToggleListener((ev) => {
      if (!ev?.trackId) return;
      const list = currentPlaylistRef.current || [];
      const curListTrack = list[currentTrackIndexRef.current];
      const cand =
        (curListTrack && (curListTrack.track_id === ev.trackId || curListTrack.id === ev.trackId)
          ? curListTrack
          : null) ||
        list.find((t) => t.track_id === ev.trackId || t.id === ev.trackId) ||
        likedSongsRef.current.find((t) => t.track_id === ev.trackId || t.id === ev.trackId);
      if (!cand) return;
      if (!userRef.current) {
        // Revert optimistic native icon if guest user hasn't signed in yet
        void nativeQueueSetLikedTrackIds(collectLikedTrackIds(likedSongsRef.current));
      }
      toggleLikeTrackRef.current?.(cand, ev.liked);
    });
    return () => {
      void handlePromise?.then((h) => h.remove()).catch(() => {});
    };
  }, [collectLikedTrackIds]);

  const flashBgStatusBanner = useCallback((message: string, durationMs = 2600) => {
    setBgStatusBanner(message);
    if (bgBannerTimerRef.current) window.clearTimeout(bgBannerTimerRef.current);
    bgBannerTimerRef.current = window.setTimeout(() => {
      setBgStatusBanner((cur) => (cur === message ? null : cur));
    }, durationMs);
  }, []);

  useEffect(() => {
    const syncLikes = () => {
      try {
        const raw = localStorage.getItem('travel_moods_liked_songs');
        setLikedSongs(raw ? JSON.parse(raw) : []);
      } catch {
        // Ignore
      }
    };
    const handleToast = (e: Event) => {
      const isMobileOrNative =
        isNativeCapacitor() || (typeof window !== 'undefined' && window.innerWidth < 768);
      if (isMobileOrNative) return;
      const detail = (e as CustomEvent<{ track: Track; added: boolean; message?: string; onUndo?: () => void }>).detail;
      if (!detail?.track) return;
      if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
      setLikeToast({
        track: detail.track,
        added: detail.added,
        message: detail.message,
        onUndo: detail.onUndo,
        nonce: Date.now(),
      });
      likeToastTimerRef.current = window.setTimeout(() => {
        setLikeToast(null);
      }, 4200);
    };
    const handleUndoLike = (e: Event) => {
      const detail = (e as CustomEvent<{ track: Track; restoreLiked: boolean }>).detail;
      if (!detail?.track) return;
      triggerHaptic('light');
      toggleLikeTrackRef.current?.(detail.track, detail.restoreLiked);
    };
    const handleOpenPicker = (e: Event) => {
      const detail = (e as CustomEvent<{ track: Track }>).detail;
      if (detail?.track) {
        setSavePickerTrack(detail.track);
      }
    };
    const syncOffline = () => {
      setOfflineSavedIds(new Set(readCachedOfflineTracks().map((t) => t.trackId || t.id)));
    };
    syncOffline();
    window.addEventListener('travel-moods-likes-updated', syncLikes);
    window.addEventListener('travel-moods-like-toast', handleToast);
    window.addEventListener('travel-moods-undo-like', handleUndoLike);
    window.addEventListener('travel-moods-open-save-picker', handleOpenPicker);
    window.addEventListener('travel-moods-offline-updated', syncOffline);
    return () => {
      window.removeEventListener('travel-moods-likes-updated', syncLikes);
      window.removeEventListener('travel-moods-like-toast', handleToast);
      window.removeEventListener('travel-moods-undo-like', handleUndoLike);
      window.removeEventListener('travel-moods-open-save-picker', handleOpenPicker);
      window.removeEventListener('travel-moods-offline-updated', syncOffline);
      if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
      if (bgBannerTimerRef.current) window.clearTimeout(bgBannerTimerRef.current);
      if (recoBannerTimerRef.current) window.clearTimeout(recoBannerTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    fetchLikedSongsFromDb(user.id).then((dbLikes) => {
      if (dbLikes.length === 0) return;
      setLikedSongs((prev) => {
        const seen = new Set(dbLikes.map((t) => t.id));
        const merged = [...dbLikes, ...prev.filter((t) => !seen.has(t.id))];
        try {
          localStorage.setItem('travel_moods_liked_songs', JSON.stringify(merged));
          window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
        } catch {
          // Ignore
        }
        return merged;
      });
    });
  }, [user]);

  useEffect(() => {
    if (openNowPlayingNonce && openNowPlayingNonce > 0) {
      setShowNowPlaying(true);
    }
  }, [openNowPlayingNonce]);

  // Persist last played track & queue so closing/refreshing keeps the player bar & Right Sidebar ready
  useEffect(() => {
    const t = activeAudioOverride || currentPlaylist[currentTrackIndex];
    if (!t || t.id === 'placeholder') return;
    onActiveTrackChange?.(t);
    try {
      const idx = currentPlaylist.findIndex((x) => x.id === t.id);
      const playlistToSave = idx >= 0 ? currentPlaylist.slice(0, 20) : [t, ...currentPlaylist.slice(0, 19)];
      const savedIdx = idx >= 0 && idx < 20 ? idx : 0;
      localStorage.setItem(
        'travel_moods_last_played_state',
        JSON.stringify({
          playlist: playlistToSave,
          index: savedIdx,
          playlistName: currentPlaylistName,
          currentTime: Math.floor(currentTimeRef.current || 0),
          duration: Math.floor(durationRef.current || 0),
          userPaused: userPausedRef.current,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [activeAudioOverride, currentPlaylist, currentTrackIndex, currentPlaylistName, onActiveTrackChange]);

  const toggleLikeTrackRef = useRef<((track: Track, forceTargetLiked?: boolean) => void) | null>(null);

  const toggleLikeTrack = useCallback(
    (track: Track, forceToggleOrTarget: boolean = false) => {
      if (!track || track.id === 'placeholder') return;
      if (!user) {
        onRequireAuth?.('Please sign up or sign in to like songs.');
        return;
      }
      const isMatch = (a: Track, b: Track) =>
        a.id === b.id || Boolean(a.track_id && b.track_id && a.track_id === b.track_id);

      const currentlyLiked = likedSongs.some((t) => isMatch(t, track));
      // Spotify behavior: tapping already-liked green check opens "Saved in" bottom sheet, vibrates crisply
      if (!forceToggleOrTarget && currentlyLiked) {
        triggerHaptic('light');
        setSavePickerTrack(track);
        return;
      }

      triggerHaptic(currentlyLiked ? 'light' : 'confirm');

      const isMobileViewport =
        (typeof window !== 'undefined' && window.innerWidth < 768) || isNativeCapacitor();
      if (!forceToggleOrTarget && !currentlyLiked && isMobileViewport) {
        setSavePickerTrack(track);
      }

      setLikedSongs((prev) => {
        const exists = prev.some((t) => isMatch(t, track));
        const next = exists ? prev.filter((t) => !isMatch(t, track)) : [track, ...prev];
        if (exists) {
          removeLikedSongFromDb(user.id, track.id);
          recordExplicitLikeFeedback(track, false);
        } else {
          upsertLikedSongInDb(user.id, track);
          recordExplicitLikeFeedback(track, true);
        }
        try {
          localStorage.setItem('travel_moods_liked_songs', JSON.stringify(next));
          queueMicrotask(() => {
            window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
            window.dispatchEvent(
              new CustomEvent('travel-moods-player-duo-event', {
                detail: { kind: 'like_toggle', track, liked: !exists },
              })
            );
            if (!exists) {
              reRankUpcomingQueueRef.current();
            }
            if (!isMobileViewport) {
              window.dispatchEvent(
                new CustomEvent('travel-moods-like-toast', { detail: { track, added: !exists } })
              );
            }
          });
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [user, onRequireAuth, likedSongs]
  );

  // Apply partner's mutual like/unlike in active Duo session (zero echo loop)
  useEffect(() => {
    const onRemoteLike = (e: Event) => {
      const detail = (e as CustomEvent<{ track?: Track; liked?: boolean }>).detail;
      if (!detail?.track || typeof detail.liked !== 'boolean') return;
      const trk = detail.track;
      const wantLiked = detail.liked;
      const isMatch = (a: Track, b: Track) =>
        a.id === b.id || Boolean(a.track_id && b.track_id && a.track_id === b.track_id);

      setLikedSongs((prev) => {
        const exists = prev.some((t) => isMatch(t, trk));
        if (wantLiked && exists) return prev;
        if (!wantLiked && !exists) return prev;
        const next = wantLiked ? [trk, ...prev] : prev.filter((t) => !isMatch(t, trk));
        if (user?.id) {
          if (wantLiked) upsertLikedSongInDb(user.id, trk);
          else removeLikedSongFromDb(user.id, trk.id);
        }
        try {
          localStorage.setItem('travel_moods_liked_songs', JSON.stringify(next));
          queueMicrotask(() => {
            window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
          });
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    };
    window.addEventListener('travel-moods-duo-remote-like', onRemoteLike);
    return () => window.removeEventListener('travel-moods-duo-remote-like', onRemoteLike);
  }, [user?.id]);

  toggleLikeTrackRef.current = (trk: Track, restoreLiked?: boolean) => {
    const isMatch = (a: Track, b: Track) =>
      a.id === b.id || Boolean(a.track_id && b.track_id && a.track_id === b.track_id);
    if (typeof restoreLiked === 'boolean') {
      const currentlyLiked = likedSongs.some((t) => isMatch(t, trk));
      if (currentlyLiked !== restoreLiked) {
        toggleLikeTrack(trk, true);
      }
      return;
    }
    toggleLikeTrack(trk, true);
  };

  // Background & Screen Wake Lock States
  const [keepScreenAwake, setKeepScreenAwake] = useState<boolean>(true);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [showBgInfo, setShowBgInfo] = useState<boolean>(false);

  useEffect(() => {
    const onCloseTopModal = (e: Event) => {
      if (savePickerTrack) {
        setSavePickerTrack(null);
        e.preventDefault();
        return;
      }
      if (showSleepSheet) {
        setShowSleepSheet(false);
        e.preventDefault();
        return;
      }
      if (showAudioOutputSheet) {
        setShowAudioOutputSheet(false);
        e.preventDefault();
        return;
      }
      if (showSpotifyQueue) {
        setShowSpotifyQueue(false);
        e.preventDefault();
        return;
      }
      if (showSleepMenu) {
        setShowSleepMenu(false);
        e.preventDefault();
        return;
      }
      if (showEqMenu) {
        setShowEqMenu(false);
        e.preventDefault();
        return;
      }
      if (showBgInfo) {
        setShowBgInfo(false);
        e.preventDefault();
        return;
      }
      if (showLyrics) {
        setShowLyrics(false);
        e.preventDefault();
        return;
      }
      if (showNowPlaying) {
        const subEv = new CustomEvent('travel-moods-close-np-submodal', { cancelable: true });
        window.dispatchEvent(subEv);
        if (!subEv.defaultPrevented) {
          setShowNowPlaying(false);
        }
        e.preventDefault();
      }
    };
    window.addEventListener('travel-moods-close-top-modal', onCloseTopModal);
    return () => window.removeEventListener('travel-moods-close-top-modal', onCloseTopModal);
  }, [
    savePickerTrack,
    showSleepSheet,
    showAudioOutputSheet,
    showSpotifyQueue,
    showSleepMenu,
    showEqMenu,
    showBgInfo,
    showLyrics,
    showNowPlaying,
  ]);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const volumeRef = useRef<number>(1);
  const isMutedRef = useRef<boolean>(false);

  const applyVolume = useCallback((nextVol: number, muted: boolean) => {
    volumeRef.current = nextVol;
    isMutedRef.current = muted;
    setVolume(nextVol);
    setIsMuted(muted);
    if (nativeQueueActiveRef.current) {
      nativeQueueSetVolume(muted ? 0 : nextVol);
    } else if (nativeCapActiveRef.current) {
      setNativeCapVolume(muted ? 0 : nextVol);
    }
    if (nativeAudioRef.current) {
      nativeAudioRef.current.volume = muted ? 0 : nextVol;
    }
  }, []);

  // Gentle ducking when recording/playing Duo E2EE voice clip notes
  const duoPreDuckVolRef = useRef<number | null>(null);
  useEffect(() => {
    const onDuck = (e: Event) => {
      const duck = Boolean((e as CustomEvent<{ duck?: boolean }>).detail?.duck);
      if (duck) {
        if (duoPreDuckVolRef.current === null) duoPreDuckVolRef.current = volumeRef.current;
        const lowered = Math.min(volumeRef.current, 0.22);
        if (nativeQueueActiveRef.current) nativeQueueSetVolume(isMutedRef.current ? 0 : lowered);
        else if (nativeCapActiveRef.current) setNativeCapVolume(isMutedRef.current ? 0 : lowered);
        if (nativeAudioRef.current) nativeAudioRef.current.volume = isMutedRef.current ? 0 : lowered;
      } else if (duoPreDuckVolRef.current !== null) {
        const restore = duoPreDuckVolRef.current;
        duoPreDuckVolRef.current = null;
        if (nativeQueueActiveRef.current) nativeQueueSetVolume(isMutedRef.current ? 0 : restore);
        else if (nativeCapActiveRef.current) setNativeCapVolume(isMutedRef.current ? 0 : restore);
        if (nativeAudioRef.current) nativeAudioRef.current.volume = isMutedRef.current ? 0 : restore;
      }
    };
    window.addEventListener('travel-moods-duo-audio-duck', onDuck);
    return () => window.removeEventListener('travel-moods-duo-audio-duck', onDuck);
  }, []);

  useEffect(() => {
    if (nativeQueueActiveRef.current) {
      nativeQueueSetRate(playbackSpeed);
    } else if (nativeCapActiveRef.current) {
      setNativeCapRate(playbackSpeed);
    }
    if (nativeAudioRef.current) {
      nativeAudioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  const nativeAudioRef = useRef<HTMLAudioElement | null>(null);
  const silentAudioRef = useRef<HTMLAudioElement | null>(null);
  const silentAudioUrlRef = useRef<string | null>(null);
  const mediaSessionInitializedRef = useRef<boolean>(false);
  const mediaSessionCleanupRef = useRef<(() => void) | null>(null);
  const equalizerRef = useRef<AudioEqualizer>(new AudioEqualizer());
  const wakeLockRef = useRef<any>(null);
  const activeTrackRowRef = useRef<HTMLDivElement | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const pipAutoOpenedRef = useRef<boolean>(false);
  const openMiniPlayerRef = useRef<(automatic?: boolean) => void>(() => {});
  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null);
  const [pipHoverPct, setPipHoverPct] = useState<number | null>(null);

  const progressIntervalRef = useRef<number | null>(null);
  const sleepTimerIntervalRef = useRef<number | null>(null);
  const sleepFadeOrigVolRef = useRef<number | null>(null);
  const sleepAtEndOfTrackRef = useRef<boolean>(false);
  const reRankUpcomingQueueRef = useRef<() => void>(() => {});
  const onSongEndedRef = useRef<any>(onSongEnded);
  const onTrackChangeRef = useRef<any>(onTrackChange);
  const onPlayStateChangeRef = useRef<any>(onPlayStateChange);
  const currentTrackIndexRef = useRef(currentTrackIndex);
  const currentPlaylistRef = useRef(currentPlaylist);
  const currentPlaylistNameRef = useRef(currentPlaylistName);
  const xaliBgModeRef = useRef(xaliBgMode);
  const isShuffleRef = useRef(isShuffle);
  const repeatModeRef = useRef(repeatMode);
  const isPlayingRef = useRef(isPlaying);
  const userPausedRef = useRef(true);
  const userPlayIntentRef = useRef<{ intent: 'playing' | 'paused'; setAt: number } | null>(null);
  const resolvingTrackIdRef = useRef<string | null>(null);
  const pendingNativeSwitchRef = useRef<{ trackId: string; setAt: number } | null>(null);
  const nativeQueuePollEpochRef = useRef<number>(0);
  const beginNativeTrackIntent = useCallback((trackId?: string | null) => {
    nativeQueuePollEpochRef.current += 1;
    const cleaned = trackId ? String(trackId).replace(/^jiosaavn-/, '').trim() : '';
    pendingNativeSwitchRef.current = cleaned ? { trackId: cleaned, setAt: Date.now() } : null;
  }, []);
  const setPlayingStateSynced = useCallback((nextPlaying: boolean) => {
    isPlayingRef.current = nextPlaying;
    setIsPlaying(nextPlaying);
  }, []);
  const pausedWhileHiddenRef = useRef(false);
  const trackSwitchTimeRef = useRef<number>(0);
  const playSessionSeqRef = useRef<number>(1);
  const flushedSessionSeqRef = useRef<number>(0);
  const activeTelemetryTrackRef = useRef<Track | null>(null);
  const parseTelemetryDurationSec = (raw?: string | number): number => {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
    const s = String(raw || '').trim();
    if (!s) return 0;
    if (s.includes(':')) {
      const p = s.split(':').map((n) => Number(n));
      if (p.length === 2 && p.every(Number.isFinite)) return p[0] * 60 + p[1];
    }
    return Number(s) || 0;
  };
  const flushActiveTrackOutcome = useCallback((naturalEnd: boolean, explicitTrack?: Track) => {
    const seq = playSessionSeqRef.current;
    if (seq <= flushedSessionSeqRef.current) return null;
    const trk =
      explicitTrack ||
      activeTelemetryTrackRef.current ||
      currentPlaylistRef.current?.[currentTrackIndexRef.current];
    if (!trk || trk.id === 'placeholder') return null;

    const rawPos = Number(currentTimeRef.current) || 0;
    const wallElapsed =
      trackSwitchTimeRef.current > 0
        ? Math.max(0, (Date.now() - trackSwitchTimeRef.current) / 1000)
        : 0;
    if (!naturalEnd && rawPos <= 0 && trackSwitchTimeRef.current <= 0) {
      return null;
    }
    const durationSec = Math.max(
      Number(durationRef.current) || 0,
      parseTelemetryDurationSec(trk.duration)
    );
    const listenedSec = naturalEnd
      ? Math.max(rawPos, durationSec || wallElapsed, 1)
      : rawPos > 0
      ? rawPos
      : Math.min(7, wallElapsed);

    flushedSessionSeqRef.current = seq;
    return recordPlaybackOutcome({
      track: trk,
      listenedSec,
      durationSec,
      naturalEnd,
      sessionKey: `${trk.track_id || trk.id}:${seq}`,
    });
  }, []);
  const resolveTokenRef = useRef<number>(0);
  const retryCountRef = useRef<number>(0);
  const streamExpiredRetriedRef = useRef<boolean>(false);
  const streamSameUrlRetriedRef = useRef<boolean>(false);
  const handleKeyDownRef = useRef<any>(null);
  const handleNextRef = useRef<() => void>(() => {});
  const goToTrackRef = useRef<(direction: 'next' | 'prev' | number, autoplay?: boolean) => void>(() => {});
  const handlePrevRef = useRef<() => void>(() => {});
  const handleMediaPlayRef = useRef<() => void>(() => {});
  const handleMediaPauseRef = useRef<() => void>(() => {});
  const handleTogglePlayRef = useRef<() => void>(() => {});
  const handleSeekSecondsRef = useRef<(sec: number) => void>(() => {});
  const handleTrackCompletedRef = useRef<() => void>(() => {});
  const playTrackItemRef = useRef<(track: Track, label: string, autoplay: boolean) => void>(() => {});
  const nativeCapActiveRef = useRef<boolean>(false);
  const nativeCapFailedRef = useRef<boolean>(false);
  const nativeQueueActiveRef = useRef<boolean>(false);
  const nativeQueueFailedRef = useRef<boolean>(false);
  const nativeQueueSessionTokenRef = useRef<number>(0);
  const nativeQueueRetriedTrackRef = useRef<Set<string>>(new Set());
  const nativeQueueLoadedIdsRef = useRef<Set<string>>(new Set());
  const lastSeekAtRef = useRef<number>(0);
  const nativeSeekTimerRef = useRef<number | null>(null);
  const isSeekingRef = useRef<boolean>(false);
  const isScrubbingRef = useRef<boolean>(false);
  const pendingSeekTargetRef = useRef<{ sec: number; setAt: number } | null>(null);
  const seekingTimeoutRef = useRef<number | null>(null);
  const audioFocusLossReasonRef = useRef<'none' | 'transient' | 'duck' | 'permanent'>('none');
  const lastDirectAudioUrlRef = useRef<string>('');
  const directProxyFallbackTriedRef = useRef<boolean>(false);
  const [miniScrubPreviewPct, setMiniScrubPreviewPct] = useState<number | null>(null);

  const markSeekingActive = useCallback(() => {
    lastSeekAtRef.current = Date.now();
    isSeekingRef.current = true;
    if (seekingTimeoutRef.current) window.clearTimeout(seekingTimeoutRef.current);
    seekingTimeoutRef.current = window.setTimeout(() => {
      isSeekingRef.current = false;
    }, 2500);
  }, []);

  const shouldDeferProgressSync = useCallback((reportedSec: number): boolean => {
    if (isScrubbingRef.current) return true;
    const pending = pendingSeekTargetRef.current;
    if (!pending) return false;
    const elapsed = Date.now() - pending.setAt;
    if (elapsed > 1800 || Math.abs(reportedSec - pending.sec) <= 2.5) {
      pendingSeekTargetRef.current = null;
      return false;
    }
    return true;
  }, []);

  const handleScrubStart = useCallback(() => {
    isScrubbingRef.current = true;
    markSeekingActive();
    if (nativeQueueActiveRef.current) {
      void nativeQueueSetScrubbing(true);
    }
  }, [markSeekingActive]);

  const handleScrubEnd = useCallback(() => {
    isScrubbingRef.current = false;
    if (nativeQueueActiveRef.current) {
      void nativeQueueSetScrubbing(false);
    }
  }, []);
  const resolvedUrlCacheRef = useRef<Map<string, { audioUrl: string; rawAudioUrl?: string; coverUrl?: string; fetchedAt: number }>>(new Map());
  const nextTrackPreResolvedRef = useRef<{ trackId: string; audioUrl: string; rawAudioUrl?: string; coverUrl?: string; resolvedAt: number } | null>(null);
  const plannedNextIdxRef = useRef<number | null>(null);
  const preResolvedForTrackRef = useRef<string | null>(null);
  const preResolveInFlightRef = useRef<boolean>(false);
  const artistScopeRef = useRef<string | null>(null);
  const artistQueuePageRef = useRef<number>(0);
  const lastAudioUrlRef = useRef<string>('');
  const lastWatchdogPosRef = useRef<{ time: number; wallAt: number }>({ time: 0, wallAt: 0 });
  const lastStallRecoveryAtRef = useRef<number>(0);
  const playHistoryRef = useRef<number[]>([]);
  const currentTimeRef = useRef<number>(restoredState?.savedTime ?? 0);
  const durationRef = useRef<number>(restoredState?.savedDuration ?? 0);
  const pendingResumeRef = useRef<{ trackId: string; time: number } | null>(
    restoredState?.savedTime && restoredState.playlist[restoredState.index]?.id
      ? { trackId: restoredState.playlist[restoredState.index].id, time: restoredState.savedTime }
      : null
  );
  const lastSavedPosAtRef = useRef<number>(0);
  const miniSwipeRef = useRef<{ startX: number; startY: number; lastX: number; swiped: boolean } | null>(null);
  const lastMiniSwipeAtRef = useRef<number>(0);
  const [miniSwipeOffset, setMiniSwipeOffset] = useState(0);

  const baseTrack = currentPlaylist[currentTrackIndex] || currentPlaylist[0] || PLACEHOLDER_TRACK;
  const currentTrack = activeAudioOverride || baseTrack;
  const miniCoverPalette = useCoverPalette(
    currentTrack?.id && currentTrack.id !== 'placeholder' ? currentTrack.coverUrl : undefined,
    currentTrack ? `${currentTrack.title || ''}-${currentTrack.artist || ''}` : 'travel-moods'
  );
  const darkMiniPlayerBg = (() => {
    if (miniCoverPalette.ambientHex.toLowerCase() === '#2f3644') {
      return 'rgb(24, 24, 24)';
    }
    const clean = /^#?[0-9a-f]{6}$/i.test(miniCoverPalette.primaryHex)
      ? miniCoverPalette.primaryHex.replace('#', '')
      : '181818';
    const clampCh = (v: number) => Math.max(18, Math.min(62, Math.round(v)));
    // Mix 18% of cover primary into solid #121212 (82% darkened, 100% opaque, zero bleed-through)
    const r = clampCh(18 + (parseInt(clean.slice(0, 2), 16) - 18) * 0.18);
    const g = clampCh(18 + (parseInt(clean.slice(2, 4), 16) - 18) * 0.18);
    const b = clampCh(18 + (parseInt(clean.slice(4, 6), 16) - 18) * 0.18);
    return `rgb(${r}, ${g}, ${b})`;
  })();
  const isNativeAudioTrack = Boolean(currentTrack?.audioUrl || currentTrack?.stream_url);

  useEffect(() => {
    const tid = currentTrack?.track_id || currentTrack?.id;
    if (!tid || tid === 'placeholder') {
      setShowRecoBanner(false);
      return;
    }
    const bannerKey = `${tid}:${currentTrackIndex}`;
    const isReco =
      recommendedTrackIdsRef.current.has(tid) ||
      /\b(recommended|made for you|discover|radio|autoplay|similar)\b/i.test(currentPlaylistName || '');
    if (isReco && lastRecoBannerKeyRef.current !== bannerKey) {
      lastRecoBannerKeyRef.current = bannerKey;
      if (recoBannerTimerRef.current) window.clearTimeout(recoBannerTimerRef.current);
      const raf = window.requestAnimationFrame(() => {
        setShowRecoBanner(true);
      });
      recoBannerTimerRef.current = window.setTimeout(() => {
        setShowRecoBanner(false);
      }, 4500);
      return () => window.cancelAnimationFrame(raf);
    }
    if (!isReco) {
      setShowRecoBanner(false);
    }
  }, [currentTrack?.track_id, currentTrack?.id, currentTrackIndex, currentPlaylistName]);

  useEffect(() => {
    currentTrackIndexRef.current = currentTrackIndex;
  }, [currentTrackIndex]);

  useEffect(() => {
    currentPlaylistRef.current = currentPlaylist;
  }, [currentPlaylist]);

  useEffect(() => {
    currentPlaylistNameRef.current = currentPlaylistName;
  }, [currentPlaylistName]);

  useEffect(() => {
    xaliBgModeRef.current = xaliBgMode;
  }, [xaliBgMode]);

  useEffect(() => {
    isShuffleRef.current = isShuffle;
    plannedNextIdxRef.current = null;
    preResolvedForTrackRef.current = null;
  }, [isShuffle]);

  useEffect(() => {
    repeatModeRef.current = repeatMode;
    if (nativeQueueActiveRef.current) {
      nativeQueueSetRepeatMode(repeatMode === 'one' ? 'one' : 'off');
    }
  }, [repeatMode]);

  // Android APK: periodic battery optimization & Data Saver guard + 1-tap prompt
  useEffect(() => {
    if (!isNativeQueueAvailable()) return;
    let cancelled = false;
    const syncPowerAndDataGuards = () => {
      checkBatteryOptimizationIgnored().then((ignored) => {
        if (cancelled) return;
        setShowBatteryPrompt(!ignored);
        if (!ignored) {
          try {
            if (localStorage.getItem('travel_moods_battery_auto_prompted') !== '1') {
              localStorage.setItem('travel_moods_battery_auto_prompted', '1');
              window.setTimeout(() => {
                if (!cancelled) requestUnrestrictedBattery();
              }, 1500);
            }
          } catch {
            // Ignore storage errors
          }
        }
      });
      checkDataSaverEnabled().then((enabled) => {
        if (!cancelled) setShowDataSaverBanner(enabled);
      });
    };
    syncPowerAndDataGuards();
    const periodicTimer = window.setInterval(syncPowerAndDataGuards, 60000);
    const handleVisibilityRecheck = () => {
      if (document.visibilityState === 'visible') {
        syncPowerAndDataGuards();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityRecheck);
    return () => {
      cancelled = true;
      window.clearInterval(periodicTimer);
      document.removeEventListener('visibilitychange', handleVisibilityRecheck);
    };
  }, []);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    onSongEndedRef.current = onSongEnded;
  }, [onSongEnded]);

  useEffect(() => {
    onTrackChangeRef.current = onTrackChange;
  }, [onTrackChange]);

  useEffect(() => {
    onPlayStateChangeRef.current = onPlayStateChange;
  }, [onPlayStateChange]);

  useEffect(() => {
    if (onDrawerOpenChange) {
      onDrawerOpenChange(showTracklist || showExplore);
    }
  }, [showTracklist, showExplore, onDrawerOpenChange]);

  useEffect(() => {
    if (onTrackChangeRef.current) {
      onTrackChangeRef.current(currentTrackIndex);
    }
  }, [currentTrackIndex]);

  useEffect(() => {
    if (onPlayStateChangeRef.current) {
      onPlayStateChangeRef.current(isPlaying);
    }
  }, [isPlaying]);

  // Cold-start pre-warm: resolve restored track + next track immediately so initial Mini-Player Play is instant
  useEffect(() => {
    if (!restoredState?.playlist?.length) return;
    const list = restoredState.playlist;
    const first = list[restoredState.index];
    const second = list.length > 1 ? list[(restoredState.index + 1) % list.length] : undefined;
    const toWarm = [first, second].filter(
      (t): t is Track => Boolean(t && t.id && t.id !== 'placeholder')
    );
    if (toWarm.length > 0) {
      preWarmTracksAudio(toWarm, 2);
    }
  }, []);

  // Proactive Canvas pre-warm whenever active/next track changes (even while NowPlayingModal is closed)
  useEffect(() => {
    if (!currentTrack?.id || currentTrack.id === 'placeholder') return;
    try {
      const enabled = localStorage.getItem('tm_canvas_enabled');
      if (enabled === '0' || enabled === 'false') return;
    } catch {
      // Ignore storage read errors
    }
    const curTid = currentTrack.track_id || currentTrack.id;
    const curTitle = currentTrack.title;
    const curArtist = currentTrack.artist;
    const tCur = window.setTimeout(() => {
      void warmCanvasMedia(curTid, curTitle, curArtist, { delayUncachedMs: 4500 });
    }, 180);

    const list = currentPlaylist || [];
    const nextIdx =
      list.length > 1 ? (currentTrackIndex + 1) % list.length : -1;
    const nextCand = nextIdx >= 0 ? list[nextIdx] : undefined;
    let tNext: number | null = null;
    if (nextCand?.id && nextCand.id !== 'placeholder' && nextCand.id !== currentTrack.id) {
      const nextTid = nextCand.track_id || nextCand.id;
      const nextTitle = nextCand.title;
      const nextArtist = nextCand.artist;
      tNext = window.setTimeout(() => {
        void warmCanvasMedia(nextTid, nextTitle, nextArtist, { urlOnly: true });
      }, 1100);
    }
    return () => {
      window.clearTimeout(tCur);
      if (tNext !== null) window.clearTimeout(tNext);
    };
  }, [
    currentTrack?.id,
    currentTrack?.track_id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrackIndex,
    currentPlaylist,
  ]);

  // Sync external play requests triggered from the dedicated Music tab (keep Shuffle ON by default unless user toggled off)
  useEffect(() => {
    if (!externalPlayRequest) return;
    const { tracks, index, label, artistScope } = externalPlayRequest;
    handlePlaylistSwitch(
      label,
      Array.isArray(tracks) && tracks.length > 0 ? tracks : undefined,
      index,
      artistScope
    );
  }, [externalPlayRequest?.nonce]);

  // Auto-scroll to active track whenever drawer opens or track switches
  useEffect(() => {
    if (showTracklist && activeTrackRowRef.current) {
      const timer = window.setTimeout(() => {
        activeTrackRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [showTracklist, currentTrackIndex, drawerTab]);

  // Clean up lazily created silent audio keep-alive anchor (only used on web/iOS fallback, never on NativeQueue APK)
  useEffect(() => {
    return () => {
      if (silentAudioRef.current) {
        try {
          silentAudioRef.current.pause();
          silentAudioRef.current.src = '';
        } catch {
          // Ignore
        }
        silentAudioRef.current = null;
      }
      if (silentAudioUrlRef.current) {
        try {
          URL.revokeObjectURL(silentAudioUrlRef.current);
        } catch {
          // Ignore
        }
        silentAudioUrlRef.current = null;
      }
    };
  }, []);

  const syncSilentKeepAlive = useCallback((shouldPlay: boolean) => {
    if (isNativeQueueAvailable()) {
      silentAudioRef.current?.pause();
      return;
    }
    if (!shouldPlay) {
      silentAudioRef.current?.pause();
      return;
    }
    if (!silentAudioRef.current) {
      const url = createSilentAudioUrl();
      silentAudioUrlRef.current = url;
      const audio = new Audio();
      audio.preload = 'none';
      audio.loop = true;
      audio.volume = 0.01;
      audio.setAttribute('playsinline', 'true');
      audio.src = url;
      silentAudioRef.current = audio;
    }
    const sa = silentAudioRef.current;
    if (!sa) return;
    sa.play().catch(() => {
      // Autoplay restriction until user gesture
    });
  }, []);

  // Screen Wake Lock Management
  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // Ignore
      }
      wakeLockRef.current = null;
    }
    setWakeLockActive(false);
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !('wakeLock' in navigator) ||
      document.visibilityState !== 'visible'
    ) {
      return;
    }
    try {
      if (wakeLockRef.current) return;
      const sentinel = await (navigator as any).wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  useEffect(() => {
    if (isPlaying && keepScreenAwake) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
  }, [isPlaying, keepScreenAwake, requestWakeLock, releaseWakeLock]);

  useEffect(() => {
    return () => {
      releaseWakeLock();
    };
  }, [releaseWakeLock]);

  // Sync MediaSession metadata (skip before user gesture for iOS Safari, and skip browser MediaSession on APK when NativeQueueService owns it)
  const lastRecordedRecentIdRef = useRef<string | null>(null);
  const lastReportedActiveKeyRef = useRef<string>('');
  useEffect(() => {
    if (!isNativeQueueAvailable() && mediaSessionInitializedRef.current) {
      updateMediaSessionMetadata(currentTrack);
    }
    if (currentTrack && currentTrack.id !== 'placeholder' && mediaSessionInitializedRef.current) {
      syncCapMediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        coverUrl: currentTrack.coverUrl,
      });
    }
    const nextTrack = currentTrack && currentTrack.id !== 'placeholder' ? currentTrack : undefined;
    const activeKey = nextTrack
      ? `${nextTrack.id}::${nextTrack.track_id || ''}::${nextTrack.audioUrl || ''}::${nextTrack.coverUrl || ''}`
      : 'none';
    if (lastReportedActiveKeyRef.current !== activeKey) {
      lastReportedActiveKeyRef.current = activeKey;
      onActiveTrackChange?.(nextTrack);
    }
  }, [currentTrack, onActiveTrackChange]);

  const lastUpcomingKeyRef = useRef<string>('');
  useEffect(() => {
    if (!onUpcomingQueueChange) return;
    const list = currentPlaylist || [];
    const idx = currentTrackIndex;
    const active = list[idx];
    let nextTracks: Track[] = [];
    if (list.length > 1) {
      const tail = list.slice(idx + 1);
      const prefix = idx > 0 && (repeatMode === 'all' || isShuffle) ? list.slice(0, idx) : [];
      nextTracks = [...tail, ...prefix].filter(
        (t) => t && t.id !== 'placeholder' && t.id !== active?.id
      );
      const planned = plannedNextIdxRef.current;
      if (
        isShuffle &&
        typeof planned === 'number' &&
        planned >= 0 &&
        planned < list.length &&
        planned !== idx &&
        list[planned]
      ) {
        const plannedTrack = list[planned];
        nextTracks = [plannedTrack, ...nextTracks.filter((t) => t.id !== plannedTrack.id)];
      }
    }
    const upcomingKey = nextTracks.map((t) => t.id).join(',');
    if (lastUpcomingKeyRef.current !== upcomingKey) {
      lastUpcomingKeyRef.current = upcomingKey;
      onUpcomingQueueChange(nextTracks);
    }
    const warmCandidates = [currentPlaylist[currentTrackIndex], nextTracks[0]].filter(
      (t): t is Track => Boolean(t && t.id && t.id !== 'placeholder')
    );
    if (warmCandidates.length > 0) {
      preWarmTracksAudio(warmCandidates, 2);
    }
  }, [currentPlaylist, currentTrackIndex, isShuffle, repeatMode, onUpcomingQueueChange]);

  useEffect(() => {
    if (isPlaying && currentTrack && currentTrack.id !== 'placeholder') {
      if (!activeTelemetryTrackRef.current) {
        activeTelemetryTrackRef.current = currentTrack;
      }
      if (trackSwitchTimeRef.current <= 0) {
        trackSwitchTimeRef.current = Date.now();
      }
      const tid = currentTrack.track_id || currentTrack.id;
      if (lastRecordedRecentIdRef.current !== tid) {
        lastRecordedRecentIdRef.current = tid;
        recordRecentPlayback(currentTrack);
      }
    }
  }, [isPlaying, currentTrack]);

  // Sync MediaSession playback state cleanly (unaffected by activity debounce)
  useEffect(() => {
    // Never emit 'paused' during track transitions/ended/buffering unless user explicitly paused (or placeholder idle)
    const effectivePlaybackState =
      isPlaying || isBuffering || !userPausedRef.current
        ? currentTrack && currentTrack.id !== 'placeholder'
          ? 'playing'
          : 'none'
        : 'paused';
    const iosKeepAliveNeeded =
      isIOSBrowser() && (isPlaying || isBuffering || (!userPausedRef.current && Boolean(currentTrack && currentTrack.id !== 'placeholder')));
    if (!isNativeQueueAvailable()) {
      if (mediaSessionInitializedRef.current) {
        updateMediaSessionPlaybackState(effectivePlaybackState);
        syncCapMediaPlaybackState(effectivePlaybackState);
      }
      // Keep silent audio alive during playback on iOS PWA (prevents suspend) and for non-native YouTube tracks
      syncSilentKeepAlive((isPlaying && !isNativeAudioTrack) || (iosKeepAliveNeeded && !isNativeAudioPluginAvailable()));
    } else {
      syncSilentKeepAlive(false);
    }
  }, [isPlaying, isBuffering, isNativeAudioTrack, syncSilentKeepAlive, currentTrack?.id]);

  // Debounced & throttled cloud user activity sync for Admin & Friends feed
  const lastActivitySyncRef = useRef<number>(0);
  const activitySyncTimerRef = useRef<number | null>(null);
  const lastSyncedSignatureRef = useRef<string>('');
  const lastSyncedTrackIdRef = useRef<string>('');
  const activityTrackRef = useRef(currentTrack);
  activityTrackRef.current = currentTrack;
  const activityUserRef = useRef(user);
  activityUserRef.current = user;

  useEffect(() => {
    const activeUser = activityUserRef.current;
    const trackSnapshot = activityTrackRef.current;
    if (!activeUser || !trackSnapshot || trackSnapshot.id === 'placeholder') {
      if (activitySyncTimerRef.current) {
        window.clearTimeout(activitySyncTimerRef.current);
        activitySyncTimerRef.current = null;
      }
      return;
    }

    const syncSignature = `${activeUser.id}:${trackSnapshot.id}:${isPlaying ? 1 : 0}`;
    if (syncSignature === lastSyncedSignatureRef.current) return;

    if (activitySyncTimerRef.current) {
      window.clearTimeout(activitySyncTimerRef.current);
      activitySyncTimerRef.current = null;
    }

    const trackChanged = lastSyncedTrackIdRef.current !== trackSnapshot.id;
    const elapsedSinceLast = Date.now() - lastActivitySyncRef.current;
    // Debounce rapid skips / pause-resume bursts; enforce >=4s spacing on same-track toggles
    const delayMs = trackChanged ? 1500 : Math.max(1500, 4000 - elapsedSinceLast);

    activitySyncTimerRef.current = window.setTimeout(() => {
      activitySyncTimerRef.current = null;
      const latestUser = activityUserRef.current;
      const latestTrack = activityTrackRef.current;
      if (!latestUser || !latestTrack || latestTrack.id === 'placeholder') return;

      lastSyncedSignatureRef.current = `${latestUser.id}:${latestTrack.id}:${isPlaying ? 1 : 0}`;
      lastActivitySyncRef.current = Date.now();

      let recentList: Track[] | undefined;
      if (lastSyncedTrackIdRef.current !== latestTrack.id) {
        try {
          const raw = localStorage.getItem('travel_moods_recent_played');
          if (raw) recentList = JSON.parse(raw);
        } catch {
          // Ignore
        }
      }
      lastSyncedTrackIdRef.current = latestTrack.id;
      void syncUserActivityInDb(latestUser, {
        currentTrack: latestTrack,
        isPlaying,
        positionSec: currentTimeRef.current || 0,
        ...(recentList ? { recentTracks: recentList } : {}),
      });
    }, delayMs);

    return () => {
      if (activitySyncTimerRef.current) {
        window.clearTimeout(activitySyncTimerRef.current);
        activitySyncTimerRef.current = null;
      }
    };
  }, [user?.id, currentTrack?.id, isPlaying]);

  const savePlaybackPosition = useCallback((time: number, total: number) => {
    currentTimeRef.current = time;
    if (Number.isFinite(total) && total > 0) {
      durationRef.current = total;
    }
    try {
      const raw = localStorage.getItem('travel_moods_last_played_state');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.playlist)) return;
      parsed.currentTime = Math.max(0, Math.floor(time));
      if (Number.isFinite(total) && total > 0) {
        parsed.duration = Math.floor(total);
      }
      parsed.userPaused = userPausedRef.current;
      localStorage.setItem('travel_moods_last_played_state', JSON.stringify(parsed));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const hasBufferedAhead = (na: HTMLAudioElement, minSec = 1.0): boolean => {
    try {
      const cur = na.currentTime || 0;
      for (let i = 0; i < na.buffered.length; i++) {
        if (na.buffered.start(i) <= cur + 0.5 && na.buffered.end(i) - cur >= minSec) {
          return true;
        }
      }
    } catch {
      // Ignore
    }
    return false;
  };

  const maybeAttachEq = useCallback((na: HTMLAudioElement) => {
    if (isNativeQueueAvailable()) return;
    if (eqPresetRef.current !== 'flat' && typeof document !== 'undefined' && document.visibilityState === 'visible') {
      equalizerRef.current.attach(na);
    }
  }, []);

  const recoverStalledStream = useCallback((forceReload = false) => {
    const na = nativeAudioRef.current;
    if (!na || !isPlayingRef.current || userPausedRef.current) return;
    const now = Date.now();
    if (now - lastStallRecoveryAtRef.current < 6000) return;
    lastStallRecoveryAtRef.current = now;

    ensurePlaybackAudioSession();
    syncSilentKeepAlive(isIOSBrowser() && !isNativeAudioPluginAvailable() && !isNativeQueueAvailable());
    updateMediaSessionPlaybackState('playing');

    const url = lastAudioUrlRef.current || na.src;
    const lastKnownTime = currentTimeRef.current || na.currentTime || 0;

    // Never reload src or disturb an already-buffered stream — only call play() if paused
    if ((!forceReload || hasBufferedAhead(na, 1.0)) && url && na.src === url) {
      if (na.paused) {
        maybeAttachEq(na);
        na.play().catch(() => {});
      }
      return;
    }

    if (url) {
      trackSwitchTimeRef.current = now;
      na.volume = isMutedRef.current ? 0 : volumeRef.current;
      na.src = url;
      na.playbackRate = playbackSpeed;
      if (lastKnownTime > 0.5) {
        const restorePos = () => {
          if (Number.isFinite(na.duration) && na.duration > 0) {
            na.currentTime = Math.min(lastKnownTime, Math.max(0, na.duration - 1));
          }
        };
        na.addEventListener('loadedmetadata', restorePos, { once: true });
      }
      maybeAttachEq(na);
      na.play().catch(() => {});
    }
  }, [maybeAttachEq, playbackSpeed, syncSilentKeepAlive]);

  const resolveTrackForNativeQueue = useCallback(
    async (trk: Track, forceFresh = false): Promise<NativeQueueTrackItem | null> => {
      if (!trk?.track_id) return null;
      if (isNativeQueueAvailable()) {
        const offline = readCachedOfflineTracks().find(
          (o) => o.trackId === trk.track_id || o.id === trk.track_id
        );
        if (offline?.fileUri) {
          return {
            id: trk.track_id,
            url: offline.fileUri,
            title: trk.title || offline.title || 'Travel Moods',
            artist: trk.artist || offline.artist || 'Travel Moods',
            album: trk.album || offline.album || 'Travel Moods',
            artworkUrl: offline.artworkUrl || trk.coverUrl,
          };
        }
      }
      if (!forceFresh) {
        const cached = resolvedUrlCacheRef.current.get(trk.track_id);
        if (cached && Date.now() - cached.fetchedAt < 8 * 60 * 1000 && (cached.rawAudioUrl || cached.audioUrl)) {
          return {
            id: trk.track_id,
            url: cached.rawAudioUrl || cached.audioUrl,
            title: trk.title || 'Travel Moods',
            artist: trk.artist || 'Travel Moods',
            album: trk.album || 'Travel Moods',
            artworkUrl: cached.coverUrl || trk.coverUrl,
          };
        }
      }
      try {
        const trackData = await resolveTrackAudioCached({
          id: trk.track_id,
          timeoutMs: 12000,
          retries: 2,
        });
        const raw = trackData?.rawAudioUrl || trackData?.audioUrl || '';
        if (!raw) return null;
        const entry = {
          audioUrl: trackData?.audioUrl || raw,
          rawAudioUrl: raw,
          coverUrl: trackData?.coverUrl || trk.coverUrl,
          fetchedAt: Date.now(),
        };
        resolvedUrlCacheRef.current.set(trk.track_id, entry);
        return {
          id: trk.track_id,
          url: raw,
          title: trk.title || trackData?.title || 'Travel Moods',
          artist: trk.artist || trackData?.artist || 'Travel Moods',
          album: trk.album || 'Travel Moods',
          artworkUrl: entry.coverUrl,
        };
      } catch {
        return null;
      }
    },
    []
  );

  const buildPendingNativeList = useCallback((fromIndex: number): PendingQueueTrackItem[] => {
    const list = currentPlaylistRef.current || [];
    if (list.length <= 1) return [];
    const ordered: PendingQueueTrackItem[] = [];
    const seen = new Set<number>([fromIndex]);
    const pushTrack = (trk: Track | undefined) => {
      if (!trk?.track_id) return;
      ordered.push({
        id: trk.track_id,
        trackId: trk.track_id,
        title: trk.title || 'Travel Moods',
        artist: trk.artist || 'Travel Moods',
        album: trk.album || 'Travel Moods',
        artworkUrl: trk.coverUrl,
      });
    };
    if (isShuffleRef.current) {
      const remaining: number[] = [];
      for (let i = 0; i < list.length; i++) {
        if (!seen.has(i) && list[i]?.track_id) remaining.push(i);
      }
      for (let i = remaining.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = remaining[i];
        remaining[i] = remaining[j];
        remaining[j] = tmp;
      }
      for (const idx of remaining.slice(0, 20)) pushTrack(list[idx]);
    } else {
      for (let offset = 1; offset <= Math.min(20, list.length - 1); offset++) {
        const nextIdx = (fromIndex + offset) % list.length;
        if (!seen.has(nextIdx)) {
          seen.add(nextIdx);
          pushTrack(list[nextIdx]);
        }
      }
    }
    return ordered;
  }, []);

  const getNativeTasteWithArtist = useCallback((): NativeTasteProfile => {
    const base = getUserTasteFromStorage();
    return {
      ...base,
      strictArtist: artistScopeRef.current || '',
    };
  }, []);

  const fetchAndAppendRecommendations = useCallback(
    async (active: Track | undefined, count = 8): Promise<Track[]> => {
      if (!active?.track_id) return currentPlaylistRef.current || [];
      const cur = currentPlaylistRef.current || [];
      const existingIds = new Set(cur.map((t) => t.track_id || t.id));
      const cleanTitleKey = (title: string) =>
        (title || '')
          .toLowerCase()
          .replace(/\([^)]*\)/g, '')
          .replace(/\[[^\]]*\]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      const existingTitles = new Set(cur.map((t) => cleanTitleKey(t.title)).filter(Boolean));
      const scopedArtist = (artistScopeRef.current || '').trim();

      try {
        let candidates: Track[] = [];
        if (scopedArtist) {
          const artistLower = scopedArtist.toLowerCase();
          const isSpecial = artistLower === 'atif aslam' || artistLower === 'rahat fateh ali khan';
          const collected: Track[] = [];
          for (let attempt = 0; attempt < 3 && collected.length < count && artistQueuePageRef.current < 16; attempt++) {
            artistQueuePageRef.current += 1;
            const res = await searchMusicTracks(scopedArtist, 25, artistQueuePageRef.current);
            if (!res.tracks || res.tracks.length === 0) break;
            for (const item of res.tracks) {
              const id = item.track_id || item.id;
              const tKey = cleanTitleKey(item.title);
              if (!id || existingIds.has(id) || (tKey && existingTitles.has(tKey))) continue;
              if (/\b(remix|lofi|lo[\s-]?fi|slowed|reverb|8d|dj[\s-]?mix|karaoke|tribute|sped[\s-]?up|ringtone|bgm|theme)\b/i.test(item.title || '')) {
                continue;
              }
              const trkArtist = (item.artist || '').toLowerCase();
              const meta = `${item.title || ''} ${item.artist || ''} ${item.album || ''}`.toLowerCase();
              if (isSpecial) {
                if (
                  /dhun|swaminarayan|calming cadence|\(irn\)|laundry|cubing|wedding crashers|autumn song|dreamy dynamics|atif siddiqi|aslams cat|atif aslam songs/i.test(meta)
                ) {
                  continue;
                }
              } else if (!trkArtist.includes(artistLower)) {
                continue;
              }
              existingIds.add(id);
              if (tKey) existingTitles.add(tKey);
              collected.push(item);
              if (collected.length >= count) break;
            }
          }
          if (collected.length < Math.min(4, count)) {
            const extra = await fetchSongSuggestions(
              active.track_id,
              Math.max(count, 12),
              active.title,
              scopedArtist,
              { album: active.album, year: active.year, language: active.language, strictArtist: scopedArtist }
            );
            for (const item of extra) {
              const id = item.track_id || item.id;
              const tKey = cleanTitleKey(item.title);
              if (!id || existingIds.has(id) || (tKey && existingTitles.has(tKey))) continue;
              existingIds.add(id);
              if (tKey) existingTitles.add(tKey);
              collected.push(item);
            }
          }
          candidates = collected;
        } else {
          const suggestions = await fetchSongSuggestions(
            active.track_id,
            count,
            active.title,
            active.artist,
            { album: active.album, year: active.year, language: active.language }
          );
          candidates = suggestions.filter((s) => {
            const id = s.track_id || s.id;
            return Boolean(id && !existingIds.has(id));
          });
        }

        if (candidates.length > 0) {
          const latestCur = currentPlaylistRef.current || [];
          const latestIds = new Set(latestCur.map((t) => t.track_id || t.id));
          const fresh = candidates.filter((s) => s.track_id && !latestIds.has(s.track_id || s.id));
          if (fresh.length > 0) {
            for (const f of fresh) {
              const fid = f.track_id || f.id;
              if (fid) recommendedTrackIdsRef.current.add(fid);
            }
            const updated = [...latestCur, ...fresh];
            setCurrentPlaylist(updated);
            currentPlaylistRef.current = updated;
            if (nativeQueueActiveRef.current) {
              void updateNativePendingQueue(
                buildPendingNativeList(currentTrackIndexRef.current),
                false,
                getNativeTasteWithArtist()
              );
            }
            return updated;
          }
        }
      } catch {
        // Ignore background suggestion error
      }
      return currentPlaylistRef.current || [];
    },
    [buildPendingNativeList, getNativeTasteWithArtist]
  );

  const initRecoHydratedForRef = useRef<string>('');
  useEffect(() => {
    const first = currentPlaylist?.[0];
    if (
      currentPlaylist.length === 1 &&
      first?.track_id &&
      initRecoHydratedForRef.current !== first.track_id
    ) {
      initRecoHydratedForRef.current = first.track_id;
      void fetchAndAppendRecommendations(first, 8);
    }
  }, [currentPlaylist, fetchAndAppendRecommendations]);

  const enqueueNextTracksIncrementally = useCallback(
    async (fromIndex: number, sessionToken: number, replaceTail = false, depth = 3) => {
      if (!isNativeQueueAvailable() || !nativeQueueActiveRef.current) return;
      let list = currentPlaylistRef.current || [];
      if (list.length === 0) return;

      const active = list[fromIndex];
      if (fromIndex >= list.length - 3 && active?.track_id) {
        const updated = await fetchAndAppendRecommendations(active, 10);
        if (nativeQueueSessionTokenRef.current !== sessionToken) return;
        list = updated;
      }

      const candidateTracks: Track[] = [];
      const pickedIndices = new Set<number>([fromIndex]);
      if (isShuffleRef.current && list.length > 1) {
        let attempts = 0;
        while (candidateTracks.length < depth && pickedIndices.size < list.length && attempts < depth * 6) {
          attempts++;
          const rIdx = Math.floor(Math.random() * list.length);
          if (!pickedIndices.has(rIdx) && list[rIdx]?.track_id) {
            pickedIndices.add(rIdx);
            candidateTracks.push(list[rIdx]);
          }
        }
      } else {
        for (let offset = 1; offset <= depth; offset++) {
          const nextIdx = fromIndex + offset;
          if (nextIdx < list.length && list[nextIdx]?.track_id) {
            candidateTracks.push(list[nextIdx]);
          } else if (repeatModeRef.current === 'all' && list.length > 1) {
            const wrappedIdx = nextIdx % list.length;
            if (!pickedIndices.has(wrappedIdx) && list[wrappedIdx]?.track_id) {
              pickedIndices.add(wrappedIdx);
              candidateTracks.push(list[wrappedIdx]);
            }
          }
        }
      }

      if (candidateTracks.length === 0) return;
      const resolved = await Promise.all(candidateTracks.map((trk) => resolveTrackForNativeQueue(trk)));
      if (nativeQueueSessionTokenRef.current !== sessionToken || !nativeQueueActiveRef.current) return;
      const validItems = resolved.filter((x): x is NativeQueueTrackItem => Boolean(x && x.url));
      if (validItems.length === 0) return;

      if (replaceTail) {
        const curTid = active?.track_id || active?.id || '';
        nativeQueueLoadedIdsRef.current = new Set([
          ...(curTid ? [curTid] : []),
          ...validItems.map((x) => x.trackId || x.id),
        ]);
        await replaceUpcomingNativeQueue(
          validItems,
          buildPendingNativeList(fromIndex),
          getNativeTasteWithArtist()
        );
      } else {
        for (const item of validItems) {
          nativeQueueLoadedIdsRef.current.add(item.trackId || item.id);
        }
        await appendNativeQueueItems(validItems);
      }
    },
    [resolveTrackForNativeQueue, buildPendingNativeList, getNativeTasteWithArtist]
  );

  useEffect(() => {
    const syncNativeTaste = () => {
      if (isNativeQueueAvailable()) {
        void nativeQueueSetTasteProfile(getNativeTasteWithArtist());
      }
    };
    syncNativeTaste();
    window.addEventListener('tm-taste-updated', syncNativeTaste);
    return () => {
      window.removeEventListener('tm-taste-updated', syncNativeTaste);
    };
  }, [getNativeTasteWithArtist]);

  useEffect(() => {
    if (nativeQueueActiveRef.current) {
      enqueueNextTracksIncrementally(currentTrackIndexRef.current, nativeQueueSessionTokenRef.current, true);
    }
  }, [isShuffle, enqueueNextTracksIncrementally]);

  const reRankUpcomingQueue = useCallback(() => {
    const list = currentPlaylistRef.current;
    const idx = currentTrackIndexRef.current;
    if (!Array.isArray(list) || idx < 0 || idx >= list.length - 2) return;
    const head = list.slice(0, idx + 1);
    const rerankedTail = reRankPendingTracks(list.slice(idx + 1));
    const nextList = [...head, ...rerankedTail];
    currentPlaylistRef.current = nextList;
    setCurrentPlaylist(nextList);
    if (nativeQueueActiveRef.current) {
      void enqueueNextTracksIncrementally(idx, nativeQueueSessionTokenRef.current, true);
    }
  }, [enqueueNextTracksIncrementally]);

  const handleMoveQueueTrack = useCallback(
    (fromIdx: number, toIdx: number) => {
      const list = [...(currentPlaylistRef.current || [])];
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= list.length ||
        toIdx >= list.length ||
        fromIdx === toIdx
      ) {
        return;
      }
      const activeIdx = currentTrackIndexRef.current;
      if (fromIdx === activeIdx || toIdx === activeIdx) return;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      let nextActiveIdx = activeIdx;
      if (fromIdx < activeIdx && toIdx >= activeIdx) nextActiveIdx -= 1;
      else if (fromIdx > activeIdx && toIdx <= activeIdx) nextActiveIdx += 1;

      currentPlaylistRef.current = list;
      setCurrentPlaylist(list);
      currentTrackIndexRef.current = nextActiveIdx;
      setCurrentTrackIndex(nextActiveIdx);

      if (nativeQueueActiveRef.current) {
        void enqueueNextTracksIncrementally(nextActiveIdx, nativeQueueSessionTokenRef.current, true);
      }
    },
    [enqueueNextTracksIncrementally]
  );

  useEffect(() => {
    reRankUpcomingQueueRef.current = reRankUpcomingQueue;
  }, [reRankUpcomingQueue]);

  const syncOrAppendNativeTrackToJs = useCallback(
    (meta: { trackId: string; title?: string; artist?: string; album?: string; artworkUrl?: string }): number => {
      if (!meta.trackId) return -1;
      const list = currentPlaylistRef.current || [];
      let matchedIdx = list.findIndex((t) => t.track_id === meta.trackId || t.id === meta.trackId);
      if (matchedIdx < 0) {
        const adoptedTrack: Track = {
          id: meta.trackId,
          track_id: meta.trackId,
          youtubeId: '',
          title: meta.title || 'Travel Moods',
          artist: meta.artist || 'Travel Moods',
          album: meta.album || 'Travel Moods',
          year: '',
          duration: '0:00',
          coverUrl: meta.artworkUrl || '/pwa-512x512.png',
          lyricsSnippet: '',
        };
        const updated = [...list, adoptedTrack];
        currentPlaylistRef.current = updated;
        setCurrentPlaylist(updated);
        matchedIdx = updated.length - 1;
      }
      return matchedIdx;
    },
    []
  );

  const buildNativeQueueCallbacks = useCallback(
    (fallbackTrackId = '') => ({
      onTrackChange: (ev: {
        index: number;
        trackId: string;
        title: string;
        artist: string;
        album?: string;
        artworkUrl?: string;
        reason: number;
      }) => {
        if (!nativeQueueActiveRef.current) return;
        const pendingSwitch = pendingNativeSwitchRef.current;
        if (pendingSwitch && Date.now() - pendingSwitch.setAt < 10000) {
          if (ev.trackId !== pendingSwitch.trackId) {
            // Ignore stale ExoPlayer transition events from the outgoing track while switching
            return;
          }
          pendingNativeSwitchRef.current = null;
        }
        if (resolvingTrackIdRef.current && ev.trackId !== resolvingTrackIdRef.current) {
          return;
        }
        const list = currentPlaylistRef.current;
        const curItem = list[currentTrackIndexRef.current];
        if (curItem && (curItem.track_id === ev.trackId || curItem.id === ev.trackId)) {
          return;
        }
        const outgoingTrack = curItem || activeTelemetryTrackRef.current || undefined;
        const isNaturalNativeEnd = ev.reason === 1 || ev.reason === 0;
        const nativeOutcome = flushActiveTrackOutcome(isNaturalNativeEnd, outgoingTrack);

        const matchedIdx = syncOrAppendNativeTrackToJs({
          trackId: ev.trackId,
          title: ev.title,
          artist: ev.artist,
          album: ev.album,
          artworkUrl: ev.artworkUrl,
        });
        if (matchedIdx >= 0) {
          const matched = currentPlaylistRef.current[matchedIdx];
          playHistoryRef.current = [...playHistoryRef.current.slice(-49), currentTrackIndexRef.current];
          currentTrackIndexRef.current = matchedIdx;
          setCurrentTrackIndex(matchedIdx);
          currentTimeRef.current = 0;
          let parsedMatchedDur = 0;
          if (matched.duration && matched.duration.includes(':')) {
            const p = matched.duration.split(':').map(Number);
            if (p.length === 2 && !Number.isNaN(p[0]) && !Number.isNaN(p[1])) {
              parsedMatchedDur = p[0] * 60 + p[1];
            }
          }
          durationRef.current = parsedMatchedDur;
          setDuration(parsedMatchedDur);
          setCurrentTime(0);
          setProgress(0);
          playSessionSeqRef.current += 1;
          activeTelemetryTrackRef.current = matched;
          trackSwitchTimeRef.current = Date.now();
          if (ev.reason === 2 && nativeOutcome?.outcome === 'quick_skip') {
            reRankUpcomingQueue();
          }
          const cached = matched.track_id ? resolvedUrlCacheRef.current.get(matched.track_id) : undefined;
          if (cached?.audioUrl) {
            setActiveAudioOverride({
              ...matched,
              audioUrl: cached.audioUrl,
              rawAudioUrl: cached.rawAudioUrl,
              coverUrl: cached.coverUrl || matched.coverUrl,
            });
          } else {
            setActiveAudioOverride(matched);
          }
          if (onTrackChangeRef.current) onTrackChangeRef.current(matchedIdx, matched);
          enqueueNextTracksIncrementally(matchedIdx, nativeQueueSessionTokenRef.current, false);
        }
      },
      onStateChange: (ev: {
        isPlaying: boolean;
        state: 'playing' | 'paused';
        reason: string;
        audioFocusLossReason?: string;
      }) => {
        if (!nativeQueueActiveRef.current) return;
        const { isPlaying: nextPlaying, reason, audioFocusLossReason } = ev;
        const pendingIntent = userPlayIntentRef.current;
        const inIntentGrace = Boolean(pendingIntent && Date.now() - pendingIntent.setAt < 1000);
        if (
          audioFocusLossReason === 'transient' ||
          audioFocusLossReason === 'duck' ||
          audioFocusLossReason === 'permanent' ||
          audioFocusLossReason === 'none'
        ) {
          audioFocusLossReasonRef.current = audioFocusLossReason;
        }
        if (reason === 'buffering' || reason === 'transition') {
          if (userPausedRef.current || (pendingIntent?.intent === 'paused' && inIntentGrace)) {
            return;
          }
          setPlayingStateSynced(true);
          return;
        }
        if (reason === 'audioFocusDuck' || audioFocusLossReason === 'duck') {
          audioFocusLossReasonRef.current = 'duck';
          return;
        }
        if (reason === 'audioFocusLossTransient' || audioFocusLossReason === 'transient') {
          audioFocusLossReasonRef.current = 'transient';
          setPlayingStateSynced(false);
          return;
        }
        if (reason === 'sleepEndOfTrack') {
          sleepAtEndOfTrackRef.current = false;
          setSleepTimer(null);
          setSleepTimerDisplay('');
          userPausedRef.current = true;
          isPlayingRef.current = false;
          userPlayIntentRef.current = null;
          setPlayingStateSynced(false);
          restorePostSleepVolume(sleepFadeOrigVolRef.current);
          return;
        }
        if (reason === 'audioFocusLoss' || reason === 'becomingNoisy' || audioFocusLossReason === 'permanent') {
          audioFocusLossReasonRef.current = reason === 'becomingNoisy' ? 'none' : 'permanent';
          if (reason === 'audioFocusLoss' || reason === 'becomingNoisy') userPausedRef.current = true;
          userPlayIntentRef.current = null;
          setPlayingStateSynced(false);
          return;
        }
        if (reason === 'audioFocusGain') {
          audioFocusLossReasonRef.current = 'none';
          if (!userPausedRef.current && !(pendingIntent?.intent === 'paused' && inIntentGrace)) {
            setPlayingStateSynced(nextPlaying);
          }
          return;
        }
        if (!nextPlaying) {
          if (isSeekingRef.current) return;
          if (pendingIntent?.intent === 'playing' && inIntentGrace) {
            return;
          }
          if (!userPausedRef.current && audioFocusLossReasonRef.current === 'none') {
            return;
          }
          if (reason === 'user' || reason === 'remotePause') {
            userPausedRef.current = true;
          }
          setPlayingStateSynced(false);
        } else {
          if (pendingIntent?.intent === 'paused' && inIntentGrace && reason !== 'user') {
            return;
          }
          audioFocusLossReasonRef.current = 'none';
          userPausedRef.current = false;
          setPlayingStateSynced(true);
        }
      },
      onQueueEnded: () => {
        if (!nativeQueueActiveRef.current) return;
        handleTrackCompletedRef.current();
      },
      onQueueToppedUp: (ev: { count: number; trackIds?: string[] }) => {
        if (!Array.isArray(ev?.trackIds)) return;
        for (const tid of ev.trackIds) {
          if (tid) {
            recommendedTrackIdsRef.current.add(tid);
            nativeQueueLoadedIdsRef.current.add(tid);
          }
        }
      },
      onTrackError: async (ev: {
        index?: number;
        trackId?: string;
        message: string;
        errorCodeName?: string;
        handledNatively?: boolean;
      }) => {
        if (!nativeQueueActiveRef.current) return;
        const failedId = ev.trackId || fallbackTrackId || '';
        console.warn('[NativeQueue trackError]', failedId, ev.errorCodeName, ev.message);
        if (ev.handledNatively) {
          // Service already skipped natively to curIdx + 1; trackChange will sync UI cleanly
          return;
        }
        const tokenAtError = nativeQueueSessionTokenRef.current;
        if (failedId && !nativeQueueRetriedTrackRef.current.has(failedId)) {
          nativeQueueRetriedTrackRef.current.add(failedId);
          const target =
            currentPlaylistRef.current.find((t) => t.track_id === failedId || t.id === failedId) ||
            currentPlaylistRef.current[currentTrackIndexRef.current];
          if (target) {
            const fresh = await resolveTrackForNativeQueue(target, true);
            if (fresh?.url && nativeQueueSessionTokenRef.current === tokenAtError) {
              playTrackItemRef.current(
                { ...target, audioUrl: fresh.url, rawAudioUrl: fresh.url },
                currentPlaylistNameRef.current,
                true
              );
              return;
            }
          }
        }
        handleTrackCompletedRef.current();
      },
    }),
    [enqueueNextTracksIncrementally, resolveTrackForNativeQueue, syncOrAppendNativeTrackToJs]
  );

  const startNativeAudio = useCallback(
    (audioUrl: string, autoplay: boolean, resumeAt = 0, rawUrl?: string, trackOverride?: Track) => {
      const playlist = currentPlaylistRef.current || [];
      const fallbackActive = playlist[currentTrackIndexRef.current];
      const active = trackOverride || fallbackActive;
      if (trackOverride) {
        const overrideId = trackOverride.track_id || trackOverride.id;
        if (overrideId) {
          const matchedIdx = playlist.findIndex(
            (t) => t.track_id === overrideId || t.id === overrideId
          );
          if (matchedIdx >= 0 && matchedIdx !== currentTrackIndexRef.current) {
            currentTrackIndexRef.current = matchedIdx;
            setCurrentTrackIndex(matchedIdx);
          }
        }
      }
    const directCandidate =
      rawUrl ||
      active?.rawAudioUrl ||
      (active?.stream_url && /^https?:\/\//i.test(active.stream_url) ? active.stream_url : '') ||
      (/^https?:\/\//i.test(audioUrl) && !audioUrl.includes('/api/music/stream') ? audioUrl : '');
    lastDirectAudioUrlRef.current = directCandidate;
    directProxyFallbackTriedRef.current = false;

    const startHtml5Audio = (forceProxy = false) => {
      nativeQueueActiveRef.current = false;
      nativeQueueLoadedIdsRef.current.clear();
      nativeQueueStop();
      stopNativeCapAudio();
      const na = nativeAudioRef.current;
      if (!na) return;
      ensurePlaybackAudioSession();
      syncSilentKeepAlive(isIOSBrowser() && autoplay);
      // Use direct CDN URL by default (0 server bandwidth); proxy only if non-flat Web Audio EQ is active or direct failed
      const useProxy = forceProxy || eqPresetRef.current !== 'flat';
      const chosenUrl =
        useProxy && directCandidate
          ? buildProxyStreamUrl(directCandidate) || resolveApiUrl(audioUrl)
          : directCandidate || resolveApiUrl(audioUrl);
      const resolvedHtmlUrl = resolveApiUrl(chosenUrl);
      lastAudioUrlRef.current = resolvedHtmlUrl;
      lastWatchdogPosRef.current = { time: resumeAt || 0, wallAt: Date.now() };
      na.volume = isMutedRef.current ? 0 : volumeRef.current;
      na.src = resolvedHtmlUrl;
      na.playbackRate = playbackSpeed;
      const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      if (!autoplay && userPausedRef.current && !isHidden) {
        na.pause();
        na.load();
      }
      if (resumeAt > 0) {
        const applyResume = () => {
          if (Number.isFinite(na.duration) && na.duration > 0) {
            const target = Math.min(resumeAt, Math.max(0, na.duration - 1));
            na.currentTime = target;
            currentTimeRef.current = target;
            durationRef.current = na.duration;
            setCurrentTime(target);
            setDuration(na.duration);
            setProgress((target / na.duration) * 100);
          }
        };
        na.addEventListener('loadedmetadata', applyResume, { once: true });
      }
      if (autoplay) {
        userPausedRef.current = false;
        trackSwitchTimeRef.current = Date.now();
        updateMediaSessionPlaybackState('playing');
        setIsBuffering(true);
        setIsPlaying(true);
        maybeAttachEq(na);
        na.play().catch((err) => {
          if (err?.name === 'AbortError') return;
          if (err?.name === 'NotAllowedError') {
            userPausedRef.current = true;
            isPlayingRef.current = false;
            setIsBuffering(false);
            setIsPlaying(false);
            updateMediaSessionPlaybackState('paused');
            setBgStatusBanner('Tap Play once to enable synced audio in browser');
            return;
          }
          console.warn('[Native Audio Play Error]', err);
          if (!userPausedRef.current) {
            window.setTimeout(() => {
              if (!userPausedRef.current && nativeAudioRef.current && nativeAudioRef.current.src === resolvedHtmlUrl) {
                ensurePlaybackAudioSession();
                updateMediaSessionPlaybackState('playing');
                nativeAudioRef.current.play().catch(() => {
                  setIsBuffering(false);
                  setIsPlaying(false);
                });
              } else {
                setIsBuffering(false);
              }
            }, 180);
            return;
          }
          setIsBuffering(false);
          setIsPlaying(false);
        });
      } else {
        setIsPlaying(false);
        setIsBuffering(false);
      }
    };

    if (active?.duration && active.duration.includes(':')) {
      const parts = active.duration.split(':').map(Number);
      if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
        const parsedDur = parts[0] * 60 + parts[1];
        if (parsedDur > 0) {
          durationRef.current = parsedDur;
          setDuration(parsedDur);
        }
      }
    }

    if (isNativeQueueAvailable() && !nativeQueueFailedRef.current && active?.track_id) {
      beginNativeTrackIntent(active.track_id);
      const wasNativeQueueActive = nativeQueueActiveRef.current;
      stopNativeCapAudio();
      if (nativeAudioRef.current && !nativeAudioRef.current.paused) {
        nativeAudioRef.current.pause();
      }
      const nativeUrl = directCandidate || resolveApiUrl(audioUrl);
      const sessionToken = ++nativeQueueSessionTokenRef.current;
      nativeQueueRetriedTrackRef.current.clear();
      lastAudioUrlRef.current = nativeUrl;
      userPausedRef.current = !autoplay;
      isPlayingRef.current = autoplay;
      trackSwitchTimeRef.current = Date.now();
      nativeQueueActiveRef.current = true;
      nativeCapActiveRef.current = false;
      setIsBuffering(false);
      setIsPlaying(autoplay);

      const firstItem: NativeQueueTrackItem = {
        id: active.track_id,
        trackId: active.track_id,
        url: nativeUrl,
        title: active.title || 'Travel Moods',
        artist: active.artist || 'Travel Moods',
        album: active.album || 'Travel Moods',
        artworkUrl: active.coverUrl,
      };

      const runFullNativeQueueSet = () => {
        const initialItems: NativeQueueTrackItem[] = [firstItem];
        const curList = currentPlaylistRef.current || [];
        const offlineList = readCachedOfflineTracks();
        for (let offset = 1; offset <= 2; offset++) {
          const nextIdx = currentTrackIndexRef.current + offset;
          if (nextIdx >= curList.length) break;
          const nt = curList[nextIdx];
          if (!nt?.track_id || nt.track_id === active.track_id) continue;
          const off = offlineList.find((o) => o.trackId === nt.track_id || o.id === nt.track_id);
          const memEntry = resolvedUrlCacheRef.current.get(nt.track_id);
          const syncEntry = !memEntry ? getCachedTrackAudioSync(nt.track_id) : null;
          const syncUrl =
            off?.fileUri ||
            memEntry?.rawAudioUrl ||
            memEntry?.audioUrl ||
            syncEntry?.rawAudioUrl ||
            syncEntry?.audioUrl ||
            '';
          if (syncUrl) {
            initialItems.push({
              id: nt.track_id,
              trackId: nt.track_id,
              url: syncUrl,
              title: nt.title || 'Travel Moods',
              artist: nt.artist || 'Travel Moods',
              album: nt.album || 'Travel Moods',
              artworkUrl: off?.artworkUrl || memEntry?.coverUrl || syncEntry?.coverUrl || nt.coverUrl,
            });
          }
        }
        nativeQueueLoadedIdsRef.current = new Set(initialItems.map((x) => x.trackId || x.id));

        startNativeQueue({
          items: initialItems,
          pendingTracks: buildPendingNativeList(currentTrackIndexRef.current),
          tasteProfile: getNativeTasteWithArtist(),
          startIndex: 0,
          resumeAtSec: resumeAt,
          autoplay,
          volume: isMutedRef.current ? 0 : volumeRef.current,
          callbacks: buildNativeQueueCallbacks(active.track_id),
        })
          .then((started) => {
            if (!started) {
              nativeQueueActiveRef.current = false;
              nativeQueueFailedRef.current = true;
              startHtml5Audio(false);
              return;
            }
            nativeQueueSetRate(playbackSpeed);
            nativeQueueSetRepeatMode(repeatModeRef.current === 'one' ? 'one' : 'off');
            nativeQueueSetEqualizerPreset(eqPresetRef.current);
            nativeQueueSetCrossfade(crossfadeEnabledRef.current, 3000);
            if (nativeQueueSessionTokenRef.current === sessionToken) {
              enqueueNextTracksIncrementally(currentTrackIndexRef.current, sessionToken, false, 3).then(() => {
                window.setTimeout(() => {
                  if (nativeQueueSessionTokenRef.current === sessionToken && nativeQueueActiveRef.current) {
                    enqueueNextTracksIncrementally(currentTrackIndexRef.current, sessionToken, false, 6);
                  }
                }, 1500);
              });
            }
          })
          .catch((err) => {
            console.warn('[NativeQueue start error, falling back]', err);
            nativeQueueActiveRef.current = false;
            nativeQueueFailedRef.current = true;
            startHtml5Audio(false);
          });
      };

      // Instant in-queue jump when the selected song is already buffered inside ExoPlayer
      if (
        wasNativeQueueActive &&
        !resumeAt &&
        autoplay &&
        nativeQueueLoadedIdsRef.current.has(active.track_id)
      ) {
        nativeQueuePlayIfQueued({
          trackId: active.track_id,
          volume: isMutedRef.current ? 0 : volumeRef.current,
        }).then((jumped) => {
          if (nativeQueueSessionTokenRef.current !== sessionToken) return;
          if (jumped) {
            nativeQueueSetRate(playbackSpeed);
            nativeQueueSetRepeatMode(repeatModeRef.current === 'one' ? 'one' : 'off');
            enqueueNextTracksIncrementally(currentTrackIndexRef.current, sessionToken, true, 3);
            return;
          }
          runFullNativeQueueSet();
        });
        return;
      }

      runFullNativeQueueSet();
      return;
    }

    if (isNativeAudioPluginAvailable() && !nativeCapFailedRef.current) {
      // Stop NativeQueue cleanly before falling back to single-track NativeAudio so two engines never play together
      nativeQueueActiveRef.current = false;
      nativeQueueStop();
      // Ensure HTML5 <audio> fallback element is silent before NativeAudio starts
      if (nativeAudioRef.current && !nativeAudioRef.current.paused) {
        nativeAudioRef.current.pause();
      }
      const nativeUrl = directCandidate || resolveApiUrl(audioUrl);
      lastAudioUrlRef.current = nativeUrl;
      userPausedRef.current = !autoplay;
      isPlayingRef.current = autoplay;
      trackSwitchTimeRef.current = Date.now();
      nativeCapActiveRef.current = true;
      setIsBuffering(false);
      setIsPlaying(autoplay);
      playNativeCapTrack({
        assetId: active?.track_id || active?.id || 'track',
        url: nativeUrl,
        title: active?.title || 'Travel Moods',
        artist: active?.artist || 'Travel Moods',
        album: active?.album || 'Travel Moods',
        artworkUrl: active?.coverUrl,
        volume: isMutedRef.current ? 0 : volumeRef.current,
        resumeAt,
        autoplay,
        onComplete: () => handleTrackCompletedRef.current(),
        onLoadFailed: (reason) => {
          console.warn('[NativeAudio Fallback]', reason);
          nativeCapActiveRef.current = false;
          startHtml5Audio(false);
        },
        onTimeUpdate: (cur, dur) => {
          if (dur > 0) durationRef.current = dur;
          if (!shouldDeferProgressSync(cur)) {
            currentTimeRef.current = cur;
            if (document.visibilityState === 'visible') {
              setCurrentTime(cur);
              if (dur > 0) {
                setDuration(dur);
                setProgress((cur / dur) * 100);
              }
            }
          }
          if (Date.now() - lastSavedPosAtRef.current >= 2500) {
            lastSavedPosAtRef.current = Date.now();
            savePlaybackPosition(cur, dur);
          }
        },
        onPlaybackState: (st, reason) => {
          if (reason === 'audioFocusLossTransient') {
            audioFocusLossReasonRef.current = 'transient';
            isPlayingRef.current = false;
            setIsPlaying(false);
            syncCapMediaPlaybackState('paused');
            return;
          }
          if (reason === 'audioFocusLoss') {
            audioFocusLossReasonRef.current = 'permanent';
            userPausedRef.current = true;
            isPlayingRef.current = false;
            setIsPlaying(false);
            syncCapMediaPlaybackState('paused');
            return;
          }
          if (reason === 'audioFocusGain') {
            audioFocusLossReasonRef.current = 'none';
            if (!userPausedRef.current) {
              isPlayingRef.current = true;
              setIsPlaying(true);
              syncCapMediaPlaybackState('playing');
            }
            return;
          }
          if (st === 'paused' || st === 'stopped') {
            if (isSeekingRef.current) return;
            const isExplicitPause =
              userPausedRef.current ||
              audioFocusLossReasonRef.current !== 'none' ||
              reason === 'pause' ||
              reason === 'remotePause' ||
              reason === 'stop';
            if (!isExplicitPause && isPlayingRef.current) {
              // Lock-screen ghost pause (no focus loss, no user action) -> resume cleanly
              resumeNativeCapAudio();
              syncCapMediaPlaybackState('playing');
              return;
            }
            if (reason === 'pause' || reason === 'remotePause') {
              userPausedRef.current = true;
            }
            isPlayingRef.current = false;
            setIsPlaying(false);
            syncCapMediaPlaybackState(st === 'stopped' ? 'none' : 'paused');
          } else if (st === 'playing') {
            audioFocusLossReasonRef.current = 'none';
            userPausedRef.current = false;
            isPlayingRef.current = true;
            setIsPlaying(true);
            syncCapMediaPlaybackState('playing');
          }
        },
      }).catch((err) => {
        console.warn('[Capacitor NativeAudio error, falling back to HTML5 audio]', err);
        nativeCapActiveRef.current = false;
        nativeCapFailedRef.current = true;
        startHtml5Audio(false);
      });
      return;
    }

    nativeCapActiveRef.current = false;
    startHtml5Audio(false);
  }, [beginNativeTrackIntent, maybeAttachEq, playbackSpeed, savePlaybackPosition, syncSilentKeepAlive]);

  const playTrackItem = useCallback(
    async (
      targetTrack: Track,
      playlistName: string,
      autoplay: boolean,
      onMiss?: () => void
    ) => {
      const token = ++resolveTokenRef.current;
      setBgStatusBanner(null);
      streamExpiredRetriedRef.current = false;
      streamSameUrlRetriedRef.current = false;
      const resumeAt =
        pendingResumeRef.current && pendingResumeRef.current.trackId === targetTrack?.id
          ? pendingResumeRef.current.time
          : 0;
      if (resumeAt > 0) {
        pendingResumeRef.current = null;
      }

      // 1. Derive track_id safely (and still allow title/artist or stream_url fallback for legacy Recent items)
      const effectiveTrackId =
        targetTrack?.track_id ||
        (targetTrack?.id && !['placeholder', '1', '2', '3'].includes(targetTrack.id)
          ? targetTrack.id.replace(/^jiosaavn-/, '')
          : '');
      const normalizedTarget: Track = effectiveTrackId && effectiveTrackId !== targetTrack?.track_id
        ? { ...targetTrack, track_id: effectiveTrackId }
        : targetTrack;

      if (
        !normalizedTarget ||
        normalizedTarget.id === 'placeholder' ||
        (!effectiveTrackId && !normalizedTarget.stream_url && !normalizedTarget.audioUrl && !normalizedTarget.title)
      ) {
        if (!autoplay && nativeAudioRef.current) nativeAudioRef.current.pause();
        if (onMiss && retryCountRef.current < 5) {
          retryCountRef.current += 1;
          setBgStatusBanner(`Skipping "${targetTrack?.title || 'track'}" (unavailable)...`);
          onMiss();
          return;
        }
        resolvingTrackIdRef.current = null;
        setIsBuffering(false);
        if (!autoplay) setPlayingStateSynced(false);
        return;
      }

      // 1b. Play directly from verified offline download cache when available on Android APK
      if (effectiveTrackId && isNativeQueueAvailable()) {
        const offline = readCachedOfflineTracks().find(
          (o) => o.trackId === effectiveTrackId || o.id === effectiveTrackId
        );
        if (offline?.fileUri) {
          retryCountRef.current = 0;
          resolvingTrackIdRef.current = null;
          const offlineTrack: Track = {
            ...normalizedTarget,
            audioUrl: offline.fileUri,
            rawAudioUrl: offline.fileUri,
            coverUrl: offline.artworkUrl || normalizedTarget.coverUrl,
          };
          setActiveAudioOverride(offlineTrack);
          startNativeAudio(offline.fileUri, autoplay && !userPausedRef.current, resumeAt, offline.fileUri, offlineTrack);
          return;
        }
      }

      // 2. Resolve fresh audioUrl via /api/music/resolve?id=<track_id> (use pre-resolved cache FIRST for zero-gap lock-screen transition!)
      if (effectiveTrackId) {
        const cached = resolvedUrlCacheRef.current.get(effectiveTrackId);
        const freshCached = cached && Date.now() - cached.fetchedAt < 8 * 60 * 1000 ? cached : undefined;
        const pre = nextTrackPreResolvedRef.current;
        const freshPre =
          pre && pre.trackId === effectiveTrackId && Date.now() - pre.resolvedAt < 8 * 60 * 1000
            ? pre
            : undefined;
        if (pre && Date.now() - pre.resolvedAt >= 8 * 60 * 1000) {
          nextTrackPreResolvedRef.current = null;
        }
        const syncCacheHit = getCachedTrackAudioSync(effectiveTrackId);
        const syncPre =
          syncCacheHit && (syncCacheHit.rawAudioUrl || syncCacheHit.audioUrl)
            ? {
                audioUrl: (syncCacheHit.audioUrl || syncCacheHit.rawAudioUrl) as string,
                rawAudioUrl: syncCacheHit.rawAudioUrl || syncCacheHit.audioUrl,
                coverUrl: syncCacheHit.coverUrl,
              }
            : undefined;
        if (syncPre && !freshCached) {
          resolvedUrlCacheRef.current.set(effectiveTrackId, {
            ...syncPre,
            fetchedAt: Date.now(),
          });
        }
        const directPre = freshPre || freshCached || syncPre;
        if (directPre?.audioUrl) {
          retryCountRef.current = 0;
          resolvingTrackIdRef.current = null;
          const resolvedTrack: Track = {
            ...normalizedTarget,
            audioUrl: directPre.audioUrl,
            rawAudioUrl: directPre.rawAudioUrl,
            coverUrl: directPre.coverUrl || normalizedTarget.coverUrl,
          };
          setActiveAudioOverride(resolvedTrack);
          startNativeAudio(
            resolvedTrack.audioUrl!,
            autoplay && !userPausedRef.current,
            resumeAt,
            resolvedTrack.rawAudioUrl,
            resolvedTrack
          );
          return;
        }
        if (!autoplay && userPausedRef.current && document.visibilityState !== 'hidden' && nativeAudioRef.current) {
          nativeAudioRef.current.pause();
        }
        if (autoplay && !userPausedRef.current) {
          syncSilentKeepAlive(isIOSBrowser());
          if (mediaSessionInitializedRef.current) {
            updateMediaSessionPlaybackState('playing');
          }
          ensurePlaybackAudioSession();
        }
        resolvingTrackIdRef.current = normalizedTarget.id || effectiveTrackId;
        setIsBuffering(autoplay && !userPausedRef.current);
        setPlayingStateSynced(autoplay && !userPausedRef.current);

        try {
          const trackData = await resolveTrackAudioCached({
            id: effectiveTrackId,
            timeoutMs: 12000,
            retries: 2,
          });
          if (token !== resolveTokenRef.current) return;

          if (trackData?.audioUrl) {
            retryCountRef.current = 0;
            resolvingTrackIdRef.current = null;
            resolvedUrlCacheRef.current.set(effectiveTrackId, {
              audioUrl: trackData.audioUrl,
              rawAudioUrl: trackData.rawAudioUrl,
              coverUrl: trackData.coverUrl,
              fetchedAt: Date.now(),
            });
            const resolvedTrack: Track = {
              ...normalizedTarget,
              duration:
                normalizedTarget.duration && normalizedTarget.duration !== '0:00'
                  ? normalizedTarget.duration
                  : trackData.duration || normalizedTarget.duration,
              audioUrl: trackData.audioUrl,
              rawAudioUrl: trackData.rawAudioUrl,
              coverUrl: trackData.coverUrl || normalizedTarget.coverUrl,
            };
            setActiveAudioOverride(resolvedTrack);
            startNativeAudio(
              resolvedTrack.audioUrl!,
              autoplay && !userPausedRef.current,
              resumeAt,
              resolvedTrack.rawAudioUrl,
              resolvedTrack
            );
            return;
          }
        } catch {
          // Fall through to stream_url / title fallback
        }
        resolvingTrackIdRef.current = null;
        if (token !== resolveTokenRef.current) return;
      }

      // 2. Direct stream_url (encoded & routed via /api/music/stream?url=...) or pre-resolved audioUrl
      const directUrl = buildProxyStreamUrl(normalizedTarget.stream_url) || normalizedTarget.audioUrl;

      if (directUrl) {
        resolvingTrackIdRef.current = null;
        setActiveAudioOverride(normalizedTarget);
        retryCountRef.current = 0;
        startNativeAudio(directUrl, autoplay && !userPausedRef.current, resumeAt, undefined, normalizedTarget);
        return;
      }

      // 2. Resolve track via /api/music/resolve (Jamendo API -> fallback 30s official iTunes preview)
      if (!autoplay && nativeAudioRef.current) nativeAudioRef.current.pause();
      if (autoplay && !userPausedRef.current) {
        updateMediaSessionPlaybackState('playing');
        ensurePlaybackAudioSession();
      }

      resolvingTrackIdRef.current = normalizedTarget.id || normalizedTarget.title || null;
      setIsBuffering(autoplay && !userPausedRef.current);
      setPlayingStateSynced(autoplay && !userPausedRef.current);

      try {
        const trackData = await resolveTrackAudioCached({
          title: normalizedTarget.title,
          artist: normalizedTarget.artist,
          timeoutMs: 12000,
          retries: 2,
        });
        if (token !== resolveTokenRef.current) return;

        if (trackData?.audioUrl) {
          retryCountRef.current = 0;
          resolvingTrackIdRef.current = null;
          const resolvedTrack: Track = {
            ...normalizedTarget,
            track_id: normalizedTarget.track_id || (trackData as Track)?.track_id || (trackData as Track)?.id,
            audioUrl: trackData.audioUrl,
            rawAudioUrl: trackData.rawAudioUrl,
            source: trackData.source,
            isPreview: trackData.isPreview,
            coverUrl: trackData.coverUrl || normalizedTarget.coverUrl,
          };
          setActiveAudioOverride(resolvedTrack);
          setBgStatusBanner(
            resolvedTrack.isPreview
              ? 'Playing 30s Lock-Screen Preview (iTunes)'
              : 'Playing Full Lock-Screen Audio (Jamendo)'
          );
          startNativeAudio(resolvedTrack.audioUrl!, autoplay && !userPausedRef.current, 0, resolvedTrack.rawAudioUrl, resolvedTrack);
          return;
        }
      } catch {
        // Resolve error handled below
      }
      resolvingTrackIdRef.current = null;

      if (token !== resolveTokenRef.current) return;
      setActiveAudioOverride(null);

      // Not found -> skip if within cap, else stop cleanly
      if (onMiss && retryCountRef.current < 5) {
        retryCountRef.current += 1;
        setBgStatusBanner(`Skipping "${normalizedTarget.title}" (no stream found)...`);
        onMiss();
        return;
      }
      pendingNativeSwitchRef.current = null;
      setBgStatusBanner('No stream found for this track.');
      setIsBuffering(false);
      setPlayingStateSynced(false);
    },
    [startNativeAudio]
  );

  playTrackItemRef.current = (trk: Track, label: string, auto: boolean) => {
    playTrackItem(trk, label, auto);
  };

  const startupSyncedRef = useRef<boolean>(false);
  useEffect(() => {
    if (startupSyncedRef.current) return;
    startupSyncedRef.current = true;
    // Never auto-start playback on cold app/page launch (prevents unexpected auto-play when opening APK).
    // Only sync UI if NativeQueueService is ALREADY actively playing in the background (e.g. reopened from notification).
    if (isNativeQueueAvailable()) {
      getNativeQueueState().then((st) => {
        if (!st || !st.isPlaying || !st.trackId) return;
        nativeQueueActiveRef.current = true;
        userPausedRef.current = false;
        isPlayingRef.current = true;
        lastAudioUrlRef.current = st.trackId;
        ensureNativeQueueListeners(buildNativeQueueCallbacks(st.trackId));
        setIsPlaying(true);
        const list = currentPlaylistRef.current;
        const matchedIdx = list.findIndex((t) => t.track_id === st.trackId || t.id === st.trackId);
        if (matchedIdx >= 0) {
          currentTrackIndexRef.current = matchedIdx;
          setCurrentTrackIndex(matchedIdx);
          setActiveAudioOverride(list[matchedIdx]);
        }
        currentTimeRef.current = st.currentTime;
        setCurrentTime(st.currentTime);
        if (st.duration > 0) {
          durationRef.current = st.duration;
          setDuration(st.duration);
          setProgress((st.currentTime / st.duration) * 100);
        }
      });
    }
  }, [buildNativeQueueCallbacks]);

  const goToTrack = useCallback(
    (direction: 'next' | 'prev' | number, autoplay: boolean = true) => {
      flushActiveTrackOutcome(false);
      pendingResumeRef.current = null;
      currentTimeRef.current = 0;
      durationRef.current = 0;
      setProgress(0);
      setCurrentTime(0);
      setDuration(0);

      const playlist = currentPlaylistRef.current || TRACK_LIST;
      if (!playlist || playlist.length === 0) return;

      let nextIdx: number;
      const currentIdx = currentTrackIndexRef.current;

      if (direction === 'next') {
        if (playlist.length > 1) {
          playHistoryRef.current = [...playHistoryRef.current.slice(-49), currentIdx];
        }
        const planned = plannedNextIdxRef.current;
        if (
          typeof planned === 'number' &&
          planned >= 0 &&
          planned < playlist.length &&
          (playlist.length === 1 || planned !== currentIdx)
        ) {
          nextIdx = planned;
        } else if (isShuffleRef.current && playlist.length > 1) {
          do {
            nextIdx = Math.floor(Math.random() * playlist.length);
          } while (nextIdx === currentIdx);
        } else {
          nextIdx = (currentIdx + 1) % playlist.length;
        }
        plannedNextIdxRef.current = null;
      } else if (direction === 'prev') {
        plannedNextIdxRef.current = null;
        const popped = playHistoryRef.current.pop();
        if (typeof popped === 'number' && popped >= 0 && popped < playlist.length) {
          nextIdx = popped;
        } else {
          nextIdx = (currentIdx - 1 + playlist.length) % playlist.length;
        }
      } else {
        plannedNextIdxRef.current = null;
        nextIdx = typeof direction === 'number' ? direction : 0;
        if (nextIdx !== currentIdx && playlist.length > 1) {
          playHistoryRef.current = [...playHistoryRef.current.slice(-49), currentIdx];
        }
      }

      if (autoplay) {
        syncSilentKeepAlive(isIOSBrowser() && !isNativeAudioPluginAvailable() && !isNativeQueueAvailable());
      }

      setCurrentTrackIndex(nextIdx);
      currentTrackIndexRef.current = nextIdx;

      const nextTrack = playlist[nextIdx];
      playSessionSeqRef.current += 1;
      activeTelemetryTrackRef.current = nextTrack || null;
      beginNativeTrackIntent(nextTrack?.track_id || nextTrack?.id);
      userPausedRef.current = !autoplay;
      userPlayIntentRef.current = { intent: autoplay ? 'playing' : 'paused', setAt: Date.now() };
      trackSwitchTimeRef.current = Date.now();

      playTrackItem(nextTrack, currentPlaylistNameRef.current, autoplay, () => {
        const list = currentPlaylistRef.current;
        const idx = currentTrackIndexRef.current;
        const active = list[idx];
        if (idx >= list.length - 1 && active?.track_id) {
          fetchAndAppendRecommendations(active, 8).then(() => goToTrack('next', true));
          return;
        }
        goToTrack('next', true);
      });
    },
    [playTrackItem, fetchAndAppendRecommendations, flushActiveTrackOutcome]
  );

  const preResolveUpcomingTrack = useCallback(async () => {
    if (preResolveInFlightRef.current) return;
    let list = currentPlaylistRef.current || [];
    const idx = currentTrackIndexRef.current;
    const active = list[idx];
    if (!active) return;

    preResolveInFlightRef.current = true;
    try {
      // If on or near the last track in queue, pre-fetch recommendations early so pre-resolve & ended use continuous next track
      if (idx >= list.length - 3 && active.track_id) {
        list = await fetchAndAppendRecommendations(active, 10);
      }

      if (list.length === 0) return;

      let targetIdx = plannedNextIdxRef.current;
      if (
        typeof targetIdx !== 'number' ||
        targetIdx < 0 ||
        targetIdx >= list.length ||
        (list.length > 1 && targetIdx === idx)
      ) {
        if (isShuffleRef.current && list.length > 1) {
          do {
            targetIdx = Math.floor(Math.random() * list.length);
          } while (targetIdx === idx);
        } else {
          targetIdx = (idx + 1) % list.length;
        }
        plannedNextIdxRef.current = targetIdx;
      }

      const nextCandidate = list[targetIdx];
      if (!nextCandidate?.track_id) return;

      const existing = resolvedUrlCacheRef.current.get(nextCandidate.track_id);
      if (existing?.audioUrl && Date.now() - existing.fetchedAt < 8 * 60 * 1000) {
        nextTrackPreResolvedRef.current = {
          trackId: nextCandidate.track_id,
          ...existing,
          resolvedAt: existing.fetchedAt,
        };
        preResolvedForTrackRef.current = active.id;
        return;
      }

      const trackData = await resolveTrackAudioCached({
        id: nextCandidate.track_id,
        timeoutMs: 12000,
        retries: 1,
      });
      if (trackData?.audioUrl) {
        const nowTs = Date.now();
        const entry = {
          audioUrl: trackData.audioUrl as string,
          rawAudioUrl: trackData.rawAudioUrl as string | undefined,
          coverUrl: trackData.coverUrl as string | undefined,
          fetchedAt: nowTs,
        };
        resolvedUrlCacheRef.current.set(nextCandidate.track_id, entry);
        nextTrackPreResolvedRef.current = { trackId: nextCandidate.track_id, ...entry, resolvedAt: nowTs };
        preResolvedForTrackRef.current = active.id;
      }
    } catch {
      // Ignore pre-resolve error; runtime fallback in playTrackItem handles it
    } finally {
      preResolveInFlightRef.current = false;
    }
  }, []);

  const handleTrackCompleted = useCallback(() => {
    const now = Date.now();
    // Guard against premature ExoPlayer/<audio> 'complete'/'ended' fired while seeking or right after seek
    if (
      (isSeekingRef.current || now - lastSeekAtRef.current < 2500) &&
      durationRef.current > 15 &&
      currentTimeRef.current < durationRef.current - 5
    ) {
      console.warn('[Playback] Ignoring premature ended/complete during/after seek');
      if (nativeQueueActiveRef.current) {
        nativeQueueSeek(currentTimeRef.current);
        nativeQueuePlay();
      } else if (nativeCapActiveRef.current) {
        seekNativeCapAudio(currentTimeRef.current, durationRef.current);
        resumeNativeCapAudio();
      } else if (nativeAudioRef.current) {
        nativeAudioRef.current.currentTime = currentTimeRef.current;
        nativeAudioRef.current.play().catch(() => {});
      }
      return;
    }

    syncSilentKeepAlive(isIOSBrowser() && !isNativeAudioPluginAvailable() && !isNativeQueueAvailable());
    if (repeatModeRef.current === 'one') {
      const repeatedTrack = activeAudioOverride || currentPlaylistRef.current?.[currentTrackIndexRef.current];
      flushActiveTrackOutcome(true, repeatedTrack);
      playSessionSeqRef.current += 1;
      activeTelemetryTrackRef.current = repeatedTrack || null;
      if (nativeQueueActiveRef.current) {
        userPausedRef.current = false;
        trackSwitchTimeRef.current = now;
        nativeQueueSeek(0);
        nativeQueuePlay();
        setIsPlaying(true);
        return;
      }
      if (nativeCapActiveRef.current) {
        userPausedRef.current = false;
        trackSwitchTimeRef.current = now;
        seekNativeCapAudio(0);
        resumeNativeCapAudio();
        setIsPlaying(true);
        return;
      }
      if (isNativeAudioTrack && nativeAudioRef.current) {
        userPausedRef.current = false;
        trackSwitchTimeRef.current = Date.now();
        ensurePlaybackAudioSession();
        updateMediaSessionPlaybackState('playing');
        nativeAudioRef.current.currentTime = 0;
        nativeAudioRef.current.play().catch(() => {});
        setIsPlaying(true);
      }
      return;
    }

    if (sleepAtEndOfTrackRef.current) {
      sleepAtEndOfTrackRef.current = false;
      setSleepTimer(null);
      setSleepTimerDisplay('');
      userPausedRef.current = true;
      isPlayingRef.current = false;
      userPlayIntentRef.current = { intent: 'paused', setAt: Date.now() };
      if (nativeQueueActiveRef.current) {
        nativeQueuePause();
        void nativeQueueSetPauseAtEndOfTrack(false);
      }
      if (nativeCapActiveRef.current) {
        stopNativeCapAudio();
      }
      if (nativeAudioRef.current) nativeAudioRef.current.pause();
      if (!isNativeQueueAvailable()) {
        syncCapMediaPlaybackState('paused');
        updateMediaSessionPlaybackState('paused');
      }
      setIsPlaying(false);
      restorePostSleepVolume(sleepFadeOrigVolRef.current);
      return;
    }

    // Strict rule: keep playbackState = 'playing' & never pause during track transition on ended
    flushActiveTrackOutcome(
      true,
      activeAudioOverride || currentPlaylistRef.current?.[currentTrackIndexRef.current]
    );
    userPausedRef.current = false;
    userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
    trackSwitchTimeRef.current = Date.now();
    ensurePlaybackAudioSession();
    updateMediaSessionPlaybackState('playing');
    setIsPlaying(true);

    if (onSongEndedRef.current) {
      onSongEndedRef.current();
    }
    const list = currentPlaylistRef.current;
    const idx = currentTrackIndexRef.current;
    const active = list[idx];
    if (idx >= list.length - 1 && active?.track_id && repeatModeRef.current !== 'one') {
      fetchAndAppendRecommendations(active, 10).then(() => goToTrack('next', true));
      return;
    }
    if (list.length > 1) {
      if (idx >= list.length - 4 && active?.track_id) {
        fetchAndAppendRecommendations(active, 10);
      }
      goToTrack('next', true);
      return;
    }
    if (idx >= list.length - 1 && active?.track_id) {
      fetchAndAppendRecommendations(active, 10).then(() => goToTrack('next', true));
      return;
    }
    goToTrack('next', true);
  }, [goToTrack, isNativeAudioTrack, syncSilentKeepAlive, fetchAndAppendRecommendations, activeAudioOverride]);

  // Visibility & Focus handler: NEVER pause audio when tab hides or phone locks; only throttle/save position
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (nativeAudioRef.current && nativeAudioRef.current.src) {
          savePlaybackPosition(nativeAudioRef.current.currentTime || 0, nativeAudioRef.current.duration || 0);
        }
        if (isPlayingRef.current && !userPausedRef.current) {
          pausedWhileHiddenRef.current = true;
        }
      } else if (document.visibilityState === 'visible') {
        if (pipAutoOpenedRef.current && pipWindowRef.current && !pipWindowRef.current.closed) {
          try {
            pipWindowRef.current.close();
          } catch {
            // Ignore close failure
          }
          pipAutoOpenedRef.current = false;
        }
        if (nativeQueueActiveRef.current) {
          const pollEpoch = nativeQueuePollEpochRef.current;
          getNativeQueueState().then((st) => {
            if (!st || !nativeQueueActiveRef.current) return;
            if (pollEpoch !== nativeQueuePollEpochRef.current) return;
            const pending = pendingNativeSwitchRef.current;
            if (pending && Date.now() - pending.setAt < 12000) {
              if (st.trackId === pending.trackId) {
                pendingNativeSwitchRef.current = null;
              } else {
                return;
              }
            }
            if (resolvingTrackIdRef.current) return;
            if (st.trackId) {
              const matchedIdx = syncOrAppendNativeTrackToJs({
                trackId: st.trackId,
                title: st.title,
                artist: st.artist,
                album: st.album,
                artworkUrl: st.artworkUrl,
              });
              if (matchedIdx >= 0 && matchedIdx !== currentTrackIndexRef.current) {
                currentTrackIndexRef.current = matchedIdx;
                setCurrentTrackIndex(matchedIdx);
                const matched = currentPlaylistRef.current[matchedIdx];
                setActiveAudioOverride(matched);
                if (onTrackChangeRef.current) onTrackChangeRef.current(matchedIdx, matched);
                enqueueNextTracksIncrementally(matchedIdx, nativeQueueSessionTokenRef.current, false);
              }
            }
            currentTimeRef.current = st.currentTime;
            if (st.duration > 0) {
              durationRef.current = st.duration;
            }
            if (!shouldDeferProgressSync(st.currentTime)) {
              setCurrentTime(st.currentTime);
              if (st.duration > 0) {
                setDuration(st.duration);
                setProgress((st.currentTime / st.duration) * 100);
              }
            }
            const recentIntent = userPlayIntentRef.current;
            if (!recentIntent || Date.now() - recentIntent.setAt >= 1200) {
              userPausedRef.current = !st.isPlaying;
              setPlayingStateSynced(st.isPlaying);
            }
          });
        }
        if (!nativeQueueActiveRef.current) {
          if (isPlayingRef.current && keepScreenAwake) {
            requestWakeLock();
          }
          if (isPlayingRef.current && !userPausedRef.current && nativeAudioRef.current) {
            pausedWhileHiddenRef.current = false;
            if (nativeAudioRef.current.paused) {
              ensurePlaybackAudioSession();
              equalizerRef.current.resume();
              nativeAudioRef.current.play().catch(() => {});
            }
          }
        }
      }
    };

    const handlePageHide = () => {
      if (nativeAudioRef.current && nativeAudioRef.current.src) {
        savePlaybackPosition(nativeAudioRef.current.currentTime || 0, nativeAudioRef.current.duration || 0);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [keepScreenAwake, requestWakeLock, savePlaybackPosition]);

  // Poll progress (throttled when hidden/locked so background playback never stutters)
  useEffect(() => {
    if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);

    if (isPlaying && isNativeAudioTrack) {
      const startTimer = () => {
        if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);
        const isHidden = document.visibilityState === 'hidden';
        const pollMs = isHidden ? 1500 : showNowPlaying || showLyrics ? 250 : 500;
        progressIntervalRef.current = window.setInterval(() => {
          if (nativeQueueActiveRef.current) {
            if (document.visibilityState === 'hidden') return;
            const pollEpoch = nativeQueuePollEpochRef.current;
            getNativeQueueState().then((st) => {
              if (!st || !nativeQueueActiveRef.current) return;
              if (pollEpoch !== nativeQueuePollEpochRef.current) return;
              const pending = pendingNativeSwitchRef.current;
              if (pending) {
                if (Date.now() - pending.setAt >= 12000) {
                  pendingNativeSwitchRef.current = null;
                } else if (st.trackId === pending.trackId) {
                  pendingNativeSwitchRef.current = null;
                } else {
                  // Outgoing track is still playing while new track resolves / queues; never revert UI/index back
                  return;
                }
              }
              if (resolvingTrackIdRef.current) return;
              const nowTs = Date.now();
              if (st.duration > 0) {
                durationRef.current = st.duration;
              }
              if (st.trackId) {
                const curList = currentPlaylistRef.current;
                const activeItem = curList[currentTrackIndexRef.current];
                if (!activeItem || (activeItem.track_id !== st.trackId && activeItem.id !== st.trackId)) {
                  const matchedIdx = syncOrAppendNativeTrackToJs({
                    trackId: st.trackId,
                    title: st.title,
                    artist: st.artist,
                    album: st.album,
                    artworkUrl: st.artworkUrl,
                  });
                  if (matchedIdx >= 0) {
                    const matched = currentPlaylistRef.current[matchedIdx];
                    currentTrackIndexRef.current = matchedIdx;
                    setCurrentTrackIndex(matchedIdx);
                    setActiveAudioOverride(matched);
                    enqueueNextTracksIncrementally(matchedIdx, nativeQueueSessionTokenRef.current, false);
                  }
                }
              }
              if (shouldDeferProgressSync(st.currentTime)) {
                return;
              }
              currentTimeRef.current = st.currentTime;
              if (nowTs - lastSavedPosAtRef.current >= 2500) {
                lastSavedPosAtRef.current = nowTs;
                savePlaybackPosition(st.currentTime, st.duration);
              }
              if (document.visibilityState === 'visible') {
                setCurrentTime(st.currentTime);
                window.dispatchEvent(new CustomEvent('travel-moods-playback-time', { detail: st.currentTime }));
                if (st.duration > 0) {
                  setDuration(st.duration);
                  setProgress((st.currentTime / st.duration) * 100);
                }
              }
            });
            return;
          }
          if (nativeCapActiveRef.current) {
            getNativeCapPosition().then((pos) => {
              if (!pos) return;
              const nowTs = Date.now();
              if (pos.duration > 0) {
                durationRef.current = pos.duration;
                updateMediaSessionPosition(pos.duration, pos.currentTime);
                syncCapMediaPosition(pos.duration, pos.currentTime, playbackSpeed);
                const activeTrackItem = currentPlaylistRef.current[currentTrackIndexRef.current];
                if (
                  activeTrackItem &&
                  preResolvedForTrackRef.current !== activeTrackItem.id &&
                  (pos.currentTime / pos.duration >= 0.7 || pos.currentTime >= 5)
                ) {
                  preResolveUpcomingTrack();
                }
              }
              if (shouldDeferProgressSync(pos.currentTime)) {
                return;
              }
              currentTimeRef.current = pos.currentTime;
              if (nowTs - lastSavedPosAtRef.current >= 2500) {
                lastSavedPosAtRef.current = nowTs;
                savePlaybackPosition(pos.currentTime, pos.duration);
              }
              if (document.visibilityState === 'visible') {
                setCurrentTime(pos.currentTime);
                window.dispatchEvent(new CustomEvent('travel-moods-playback-time', { detail: pos.currentTime }));
                if (pos.duration > 0) {
                  setDuration(pos.duration);
                  setProgress((pos.currentTime / pos.duration) * 100);
                }
              }
            });
            return;
          }
          if (nativeAudioRef.current) {
            const na = nativeAudioRef.current;
            const current = na.currentTime || 0;
            const total = na.duration || 0;
            const now = Date.now();
            if (current - lastWatchdogPosRef.current.time >= 0.25 || current < lastWatchdogPosRef.current.time) {
              lastWatchdogPosRef.current = { time: current, wallAt: now };
            } else if (
              isPlayingRef.current &&
              !userPausedRef.current &&
              !na.ended &&
              now - trackSwitchTimeRef.current >= 3500 &&
              now - lastWatchdogPosRef.current.wallAt >= 2800
            ) {
              // Silent stall watchdog: silently recover without ever sending 'paused' or setIsPlaying(false)
              ensurePlaybackAudioSession();
              if (na.paused) {
                recoverStalledStream(false);
              } else if (
                !hasBufferedAhead(na, 0.5) ||
                na.readyState < 2 ||
                na.networkState === 3 ||
                now - lastWatchdogPosRef.current.wallAt >= 4500
              ) {
                recoverStalledStream(true);
              }
            }
            currentTimeRef.current = current;
            if (Number.isFinite(total) && total > 0) {
              durationRef.current = total;
              updateMediaSessionPosition(total, current);
              syncCapMediaPosition(total, current, playbackSpeed);
              const activeTrackItem = currentPlaylistRef.current[currentTrackIndexRef.current];
              // Pre-resolve upcoming track at >= 5s or >= 70% completion while active
              if (
                activeTrackItem &&
                preResolvedForTrackRef.current !== activeTrackItem.id &&
                (current / total >= 0.7 || current >= 5)
              ) {
                preResolveUpcomingTrack();
              }
            }
            if (now - lastSavedPosAtRef.current >= 2500) {
              lastSavedPosAtRef.current = now;
              savePlaybackPosition(current, total);
            }
            if (
              crossfadeEnabledRef.current &&
              !sleepFadeOrigVolRef.current &&
              !isMutedRef.current &&
              Number.isFinite(total) &&
              total > 15 &&
              repeatModeRef.current !== 'one'
            ) {
              const rem = total - current;
              if (rem > 0 && rem <= 2.5) {
                na.volume = Math.max(0.15, Math.min(1, volumeRef.current * (rem / 2.5)));
              } else if (current < 1.5) {
                na.volume = Math.max(0.25, Math.min(volumeRef.current, volumeRef.current * ((current + 0.3) / 1.5)));
              } else if (Math.abs(na.volume - volumeRef.current) > 0.02) {
                na.volume = volumeRef.current;
              }
            }
            // Skip React UI state re-renders while screen is locked / tab is hidden or during scrub
            if (document.visibilityState === 'visible' && !shouldDeferProgressSync(current)) {
              setCurrentTime(current);
              window.dispatchEvent(new CustomEvent('travel-moods-playback-time', { detail: current }));
              if (Number.isFinite(total) && total > 0) {
                setDuration(total);
                setProgress((current / total) * 100);
              }
            }
          }
        }, pollMs);
      };

      startTimer();
      const onVis = () => startTimer();
      document.addEventListener('visibilitychange', onVis);
      return () => {
        document.removeEventListener('visibilitychange', onVis);
        if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);
      };
    }

    return () => {
      if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);
    };
  }, [isPlaying, isNativeAudioTrack, savePlaybackPosition, showNowPlaying, showLyrics, preResolveUpcomingTrack, recoverStalledStream, syncOrAppendNativeTrackToJs]);

  // Continuous 250ms setPositionState updater for iOS/Web MediaSession scrubber sync
  useEffect(() => {
    if (!isPlaying || isNativeQueueAvailable()) return;
    const syncPosition = () => {
      if (!mediaSessionInitializedRef.current) return;
      const na = nativeAudioRef.current;
      const dur =
        isNativeAudioTrack && !nativeCapActiveRef.current && na && Number.isFinite(na.duration) && na.duration > 0
          ? na.duration
          : durationRef.current;
      const pos =
        isNativeAudioTrack && !nativeCapActiveRef.current && na && Number.isFinite(na.currentTime)
          ? na.currentTime
          : currentTimeRef.current;
      if (Number.isFinite(dur) && dur > 0 && Number.isFinite(pos) && pos >= 0) {
        updateMediaSessionPosition(dur, pos, 1.0);
        syncCapMediaPosition(dur, pos, 1.0);
      }
    };
    syncPosition();
    const id = window.setInterval(syncPosition, 250);
    return () => window.clearInterval(id);
  }, [isPlaying, isNativeAudioTrack]);

  // Sleep Timer Logic (with 20s gradual fade-out before pausing)
  const setOutputVolumeTransient = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    if (nativeQueueActiveRef.current) {
      nativeQueueSetVolume(clamped);
    } else if (nativeCapActiveRef.current) {
      setNativeCapVolume(clamped);
    }
    if (nativeAudioRef.current) {
      nativeAudioRef.current.volume = clamped;
    }
  }, []);

  const restorePostSleepVolume = useCallback(
    (origVol: number | null) => {
      if (origVol === null) return;
      sleepFadeOrigVolRef.current = null;
      const target = isMutedRef.current ? 0 : origVol;
      volumeRef.current = origVol;
      setVolume(origVol);
      window.setTimeout(() => {
        if (!isPlayingRef.current || sleepTimer === null) {
          setOutputVolumeTransient(target);
        }
      }, 300);
    },
    [setOutputVolumeTransient, sleepTimer]
  );

  const startSleepTimer = (minutes: number) => {
    if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
    setShowSleepMenu(false);
    if (minutes === 0) {
      sleepAtEndOfTrackRef.current = false;
      void nativeQueueSetPauseAtEndOfTrack(false);
      if (sleepFadeOrigVolRef.current !== null) {
        const orig = sleepFadeOrigVolRef.current;
        sleepFadeOrigVolRef.current = null;
        applyVolume(orig, isMutedRef.current);
      }
      setSleepTimer(null);
      setSleepTimerDisplay('');
      return;
    }
    if (minutes < 0) {
      if (sleepFadeOrigVolRef.current !== null) {
        const orig = sleepFadeOrigVolRef.current;
        sleepFadeOrigVolRef.current = null;
        applyVolume(orig, isMutedRef.current);
      }
      sleepAtEndOfTrackRef.current = true;
      void nativeQueueSetPauseAtEndOfTrack(true);
      setSleepTimer(null);
      setSleepTimerDisplay('End');
      return;
    }
    sleepAtEndOfTrackRef.current = false;
    void nativeQueueSetPauseAtEndOfTrack(false);
    sleepFadeOrigVolRef.current = null;
    setSleepTimer(Date.now() + minutes * 60000);
  };

  useEffect(() => {
    if (!sleepTimer) {
      if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
      return;
    }

    const FADE_WINDOW_MS = 20000;
    const tick = () => {
      const remaining = sleepTimer - Date.now();
      if (remaining <= 0) {
        userPausedRef.current = true;
        isPlayingRef.current = false;
        if (nativeQueueActiveRef.current) {
          nativeQueueStop();
        }
        if (nativeCapActiveRef.current) {
          stopNativeCapAudio();
        }
        if (nativeAudioRef.current) nativeAudioRef.current.pause();
        if (!isNativeQueueAvailable()) {
          syncCapMediaPlaybackState('none');
          updateMediaSessionPlaybackState('none');
        }
        setIsPlaying(false);
        setSleepTimer(null);
        setSleepTimerDisplay('');
        restorePostSleepVolume(sleepFadeOrigVolRef.current);
        if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
      } else {
        if (remaining <= FADE_WINDOW_MS && !isMutedRef.current) {
          if (sleepFadeOrigVolRef.current === null) {
            sleepFadeOrigVolRef.current = volumeRef.current;
          }
          const orig = sleepFadeOrigVolRef.current;
          const ratio = Math.max(0.02, remaining / FADE_WINDOW_MS);
          setOutputVolumeTransient(orig * ratio);
        }
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        setSleepTimerDisplay(`${mins}:${secs < 10 ? '0' : ''}${secs}`);
      }
    };

    tick();
    sleepTimerIntervalRef.current = window.setInterval(tick, 500);

    return () => {
      if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
    };
  }, [sleepTimer, restorePostSleepVolume, setOutputVolumeTransient]);

  const activateMediaSessionOnUserGesture = useCallback(() => {
    const nativeQueueOwnsPlayback = isNativeQueueAvailable();
    if (!nativeQueueOwnsPlayback) {
      ensurePlaybackAudioSession();
    }
    if (isIOSBrowser() && !nativeQueueOwnsPlayback && !isNativeAudioPluginAvailable() && !userPausedRef.current) {
      syncSilentKeepAlive(true);
    }
    if (mediaSessionInitializedRef.current) return;
    mediaSessionInitializedRef.current = true;
    // Never initialize legacy NativeAudio or Capacitor MediaSession plugins when NativeQueue
    // owns ExoPlayer playback; competing plugins fight over AudioFocus & MediaSession.
    if (!nativeQueueOwnsPlayback) {
      if (isNativeAudioPluginAvailable()) {
        configureNativeAudio();
      }
      registerCapMediaHandlers({
        onPlay: () => handleMediaPlayRef.current(),
        onPause: () => handleMediaPauseRef.current(),
        onNext: () => handleNextRef.current(),
        onPrev: () => handlePrevRef.current(),
        onSeekTo: (sec) => handleSeekSecondsRef.current(sec),
        onSeekBy: (delta) => {
          const cur = currentTimeRef.current || nativeAudioRef.current?.currentTime || 0;
          handleSeekSecondsRef.current(cur + delta);
        },
      });
    }
    mediaSessionCleanupRef.current = registerMediaSessionHandlers({
      onPlay: () => handleMediaPlayRef.current(),
      onPause: () => handleMediaPauseRef.current(),
      onNext: () => handleNextRef.current(),
      onPrev: () => handlePrevRef.current(),
      onSeekTo: (sec) => handleSeekSecondsRef.current(sec),
      onSeekBy: (delta) => {
        const cur = currentTimeRef.current || nativeAudioRef.current?.currentTime || 0;
        handleSeekSecondsRef.current(cur + delta);
      },
      onEnterPictureInPicture: (automatic) => openMiniPlayerRef.current(automatic),
    });
    const active = currentPlaylistRef.current?.[currentTrackIndexRef.current];
    if (active && active.id !== 'placeholder' && !isNativeQueueAvailable()) {
      updateMediaSessionMetadata(active);
      updateMediaSessionPlaybackState(isPlayingRef.current ? 'playing' : 'paused');
    }
  }, [syncSilentKeepAlive]);

  const handlePlaylistSwitch = (
    playlistName: string,
    customTracks?: Track[],
    startIdx: number = 0,
    artistScope?: string,
    autoPlay: boolean = true
  ) => {
    flushActiveTrackOutcome(
      false,
      activeAudioOverride || currentPlaylistRef.current?.[currentTrackIndexRef.current]
    );
    activateMediaSessionOnUserGesture();
    artistScopeRef.current = artistScope ? artistScope.trim() : null;
    artistQueuePageRef.current = 0;
    pendingResumeRef.current = null;
    plannedNextIdxRef.current = null;
    preResolvedForTrackRef.current = null;
    currentTimeRef.current = 0;
    durationRef.current = 0;
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);
    userPausedRef.current = !autoPlay;
    userPlayIntentRef.current = { intent: autoPlay ? 'playing' : 'paused', setAt: Date.now() };
    playSessionSeqRef.current += 1;
    trackSwitchTimeRef.current = Date.now();

    const targetList = customTracks
      ? customTracks
      : playlistName === 'xali'
      ? xaliTracks
      : TRACK_LIST;

    if (customTracks && playlistName !== 'bgradio') {
      setCustomMixTracks(customTracks);
      setCustomMixLabel(playlistName);
    }

    setCurrentPlaylistName(playlistName);
    currentPlaylistNameRef.current = playlistName;
    setCurrentPlaylist(targetList);
    currentPlaylistRef.current = targetList;
    setCurrentTrackIndex(startIdx);
    currentTrackIndexRef.current = startIdx;

    const first = targetList[startIdx];
    activeTelemetryTrackRef.current = first || null;
    beginNativeTrackIntent(first?.track_id || first?.id);
    const isRecommendedPlaylist = /\b(recommended|made for you|discover|radio|autoplay|similar)\b/i.test(playlistName || '');
    for (const item of targetList) {
      const tid = item?.track_id || item?.id;
      if (!tid) continue;
      if (isRecommendedPlaylist) recommendedTrackIdsRef.current.add(tid);
      else recommendedTrackIdsRef.current.delete(tid);
    }
    if (first) {
      playTrackItem(first, playlistName, autoPlay, () => goToTrack('next', true));
      if (
        (startIdx >= targetList.length - 3 ||
          (artistScopeRef.current && targetList.length <= 15)) &&
        first.track_id
      ) {
        void fetchAndAppendRecommendations(first, 10);
      }
    }
  };

  const handlePlayPause = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (!isNativeQueueAvailable()) retroAudio.playKeyClick();
      activateMediaSessionOnUserGesture();

      // If xali BG mode is toggled on and no native audio is loaded yet
      if (
        !isNativeAudioTrack &&
        currentPlaylistNameRef.current === 'xali' &&
        xaliBgModeRef.current
      ) {
        userPausedRef.current = false;
        const track = currentPlaylistRef.current[currentTrackIndexRef.current];
        if (track) {
          playTrackItem(track, 'xali', true, () => goToTrack('next', true));
        }
        return;
      }

      if (resolvingTrackIdRef.current && isPlayingRef.current) {
        userPausedRef.current = true;
        userPlayIntentRef.current = { intent: 'paused', setAt: Date.now() };
        setPlayingStateSynced(false);
        setIsBuffering(false);
        if (nativeQueueActiveRef.current) nativeQueuePause();
        if (nativeCapActiveRef.current) pauseNativeCapAudio();
        if (nativeAudioRef.current) nativeAudioRef.current.pause();
        return;
      }

      if (nativeQueueActiveRef.current) {
        if (!lastAudioUrlRef.current) {
          userPausedRef.current = false;
          userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
          if (currentTrack) {
            playTrackItem(currentTrack, currentPlaylistNameRef.current, true);
          }
          return;
        }
        if (isPlayingRef.current) {
          userPausedRef.current = true;
          userPlayIntentRef.current = { intent: 'paused', setAt: Date.now() };
          setPlayingStateSynced(false);
          nativeQueuePause();
          savePlaybackPosition(currentTimeRef.current || 0, durationRef.current || 0);
        } else {
          userPausedRef.current = false;
          userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
          setPlayingStateSynced(true);
          nativeQueuePlay();
        }
        return;
      }

      if (nativeCapActiveRef.current) {
        if (!lastAudioUrlRef.current) {
          userPausedRef.current = false;
          userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
          if (currentTrack) {
            playTrackItem(currentTrack, currentPlaylistNameRef.current, true);
          }
          return;
        }
        if (isPlayingRef.current) {
          userPausedRef.current = true;
          userPlayIntentRef.current = { intent: 'paused', setAt: Date.now() };
          setPlayingStateSynced(false);
          pauseNativeCapAudio();
          savePlaybackPosition(currentTimeRef.current || 0, durationRef.current || 0);
        } else {
          userPausedRef.current = false;
          userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
          setPlayingStateSynced(true);
          resumeNativeCapAudio();
        }
        return;
      }

      if (isNativeAudioTrack && nativeAudioRef.current) {
        const na = nativeAudioRef.current;
        if (!na.src || na.src === window.location.href) {
          userPausedRef.current = false;
          userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
          if (currentTrack) {
            playTrackItem(currentTrack, currentPlaylistNameRef.current, true);
          }
          return;
        }
        if (na.paused) {
          userPausedRef.current = false;
          userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
          ensurePlaybackAudioSession();
          updateMediaSessionPlaybackState('playing');
          maybeAttachEq(na);
          na.play().catch(() => {});
          setPlayingStateSynced(true);
        } else {
          userPausedRef.current = true;
          userPlayIntentRef.current = { intent: 'paused', setAt: Date.now() };
          na.pause();
          savePlaybackPosition(na.currentTime || 0, na.duration || 0);
          setPlayingStateSynced(false);
          updateMediaSessionPlaybackState('paused');
        }
        return;
      }

      // No audio source loaded yet -> resolve & start current track
      if (currentTrack) {
        userPausedRef.current = false;
        userPlayIntentRef.current = { intent: 'playing', setAt: Date.now() };
        playTrackItem(currentTrack, currentPlaylistName, true);
      }
    },
    [isNativeAudioTrack, syncSilentKeepAlive, playTrackItem, goToTrack]
  );

  const handleNext = useCallback(
    async (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (!isNativeQueueAvailable()) retroAudio.playKeyClick();
      const list = currentPlaylistRef.current || [];
      const idx = currentTrackIndexRef.current;
      const active = activeAudioOverride || list[idx];
      const nextOutcome = flushActiveTrackOutcome(false, active);
      if (nextOutcome?.outcome === 'quick_skip') {
        reRankUpcomingQueue();
      }

      activateMediaSessionOnUserGesture();
      if (!isNativeAudioTrack || isIOSBrowser()) syncSilentKeepAlive(true);
      if (nativeQueueActiveRef.current) {
        userPausedRef.current = false;
        const moved = await nativeQueueNext();
        if (moved) return;
      }

      const seedTrack = list[idx];
      if (idx >= list.length - 1 && seedTrack?.track_id) {
        await fetchAndAppendRecommendations(seedTrack, 10);
      } else if (idx >= list.length - 3 && seedTrack?.track_id) {
        void fetchAndAppendRecommendations(seedTrack, 10);
      }
      goToTrack('next', true);
    },
    [
      goToTrack,
      syncSilentKeepAlive,
      isNativeAudioTrack,
      fetchAndAppendRecommendations,
      activeAudioOverride,
      reRankUpcomingQueue,
      flushActiveTrackOutcome,
    ]
  );

  const handlePrev = useCallback(
    async (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (!isNativeQueueAvailable()) retroAudio.playKeyClick();
      const list = currentPlaylistRef.current || [];
      const idx = currentTrackIndexRef.current;
      const active = activeAudioOverride || list[idx];
      flushActiveTrackOutcome(false, active);
      activateMediaSessionOnUserGesture();
      if (!isNativeAudioTrack || isIOSBrowser()) syncSilentKeepAlive(true);
      if (nativeQueueActiveRef.current) {
        userPausedRef.current = false;
        const moved = await nativeQueuePrev();
        if (moved) return;
      }
      goToTrack('prev', true);
    },
    [goToTrack, syncSilentKeepAlive, isNativeAudioTrack, activateMediaSessionOnUserGesture, activeAudioOverride, flushActiveTrackOutcome]
  );

  const handleSelectTrack = (idx: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!isNativeQueueAvailable()) retroAudio.playKeyClick();
    activateMediaSessionOnUserGesture();
    if (!isNativeAudioTrack || isIOSBrowser()) syncSilentKeepAlive(true);
    goToTrack(idx, true);
  };

  const duoSuppressSeekEmitRef = useRef<boolean>(false);
  const duoSuppressEventsUntilRef = useRef<number>(0);
  const handleSeekSeconds = useCallback(
    (seconds: number) => {
      markSeekingActive();
      if (
        !duoSuppressSeekEmitRef.current &&
        Date.now() >= duoSuppressEventsUntilRef.current &&
        Number.isFinite(seconds) &&
        seconds >= 0 &&
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(
          new CustomEvent('travel-moods-player-duo-event', {
            detail: { kind: 'seek', isPlaying: isPlayingRef.current, positionMs: Math.round(seconds * 1000) },
          })
        );
      }
      activateMediaSessionOnUserGesture();
      ensurePlaybackAudioSession();
      if (nativeQueueActiveRef.current) {
        const total = durationRef.current || 0;
        if (!lastAudioUrlRef.current) {
          const safeStart = Number.isFinite(seconds) && total > 0 ? Math.max(0, Math.min(seconds, total - 0.5)) : 0;
          const target = activeAudioOverride || currentPlaylist[currentTrackIndex];
          if (target) {
            pendingResumeRef.current = { trackId: target.id, time: safeStart };
            userPausedRef.current = false;
            playTrackItem(target, currentPlaylistNameRef.current, true);
          }
          return;
        }
        if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(seconds)) {
          userPausedRef.current = false;
          isPlayingRef.current = true;
          nativeQueuePlay();
          setIsPlaying(true);
          return;
        }
        const clamped = Math.max(0, Math.min(seconds, Math.max(0, total - 0.5)));
        pendingSeekTargetRef.current = { sec: clamped, setAt: Date.now() };
        currentTimeRef.current = clamped;
        userPausedRef.current = false;
        isPlayingRef.current = true;
        setIsPlaying(true);
        setCurrentTime(clamped);
        setProgress((clamped / total) * 100);
        savePlaybackPosition(clamped, total);
        if (nativeSeekTimerRef.current) window.clearTimeout(nativeSeekTimerRef.current);
        nativeSeekTimerRef.current = window.setTimeout(async () => {
          markSeekingActive();
          const ok = await nativeQueueSeek(clamped);
          if (!ok) {
            pendingSeekTargetRef.current = null;
            const active = activeAudioOverride || currentPlaylistRef.current[currentTrackIndexRef.current];
            if (active) {
              pendingResumeRef.current = { trackId: active.id, time: 0 };
              playTrackItem(active, currentPlaylistNameRef.current, true);
            }
            return;
          }
          userPausedRef.current = false;
          isPlayingRef.current = true;
          setIsPlaying(true);
        }, 40);
        return;
      }
      if (nativeCapActiveRef.current) {
        const total = durationRef.current || 0;
        if (!lastAudioUrlRef.current) {
          const safeStart = Number.isFinite(seconds) && total > 0 ? Math.max(0, Math.min(seconds, total - 0.5)) : 0;
          const target = activeAudioOverride || currentPlaylist[currentTrackIndex];
          if (target) {
            pendingResumeRef.current = { trackId: target.id, time: safeStart };
            userPausedRef.current = false;
            playTrackItem(target, currentPlaylistNameRef.current, true);
          }
          return;
        }
        // Strictly block seek if duration is 0 or NaN (prevents ExoPlayer out-of-range crash)
        if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(seconds)) {
          userPausedRef.current = false;
          isPlayingRef.current = true;
          resumeNativeCapAudio();
          setIsPlaying(true);
          return;
        }
        const clamped = Math.max(0, Math.min(seconds, Math.max(0, total - 0.5)));
        currentTimeRef.current = clamped;
        userPausedRef.current = false;
        isPlayingRef.current = true;
        setIsPlaying(true);
        setCurrentTime(clamped);
        setProgress((clamped / total) * 100);
        savePlaybackPosition(clamped, total);
        updateMediaSessionPlaybackState('playing');
        updateMediaSessionPosition(total, clamped, 1.0);
        syncCapMediaPlaybackState('playing');
        syncCapMediaPosition(total, clamped, 1.0);
        if (nativeSeekTimerRef.current) window.clearTimeout(nativeSeekTimerRef.current);
        nativeSeekTimerRef.current = window.setTimeout(async () => {
          markSeekingActive();
          const ok = await seekNativeCapAudio(clamped, total);
          if (!ok) {
            // Seek failed in native plugin -> cleanly recover at 0 on current track (never skip or crash)
            const active = activeAudioOverride || currentPlaylistRef.current[currentTrackIndexRef.current];
            if (active) {
              pendingResumeRef.current = { trackId: active.id, time: 0 };
              playTrackItem(active, currentPlaylistNameRef.current, true);
            }
            return;
          }
          userPausedRef.current = false;
          isPlayingRef.current = true;
          resumeNativeCapAudio();
          setIsPlaying(true);
          updateMediaSessionPlaybackState('playing');
          updateMediaSessionPosition(total, clamped, 1.0);
          syncCapMediaPlaybackState('playing');
          syncCapMediaPosition(total, clamped, 1.0);
        }, 120);
        return;
      }
      if (isNativeAudioTrack && nativeAudioRef.current) {
        const na = nativeAudioRef.current;
        if (!na.src || na.src === window.location.href) {
          const total = durationRef.current || 0;
          const clamped = total > 0 && Number.isFinite(seconds) ? Math.max(0, Math.min(seconds, total - 0.5)) : 0;
          currentTimeRef.current = clamped;
          setCurrentTime(clamped);
          if (total > 0) setProgress((clamped / total) * 100);
          const active = activeAudioOverride || currentPlaylist[currentTrackIndex];
          if (active) {
            pendingResumeRef.current = { trackId: active.id, time: clamped };
            savePlaybackPosition(clamped, total);
            userPausedRef.current = false;
            playTrackItem(active, currentPlaylistNameRef.current, true);
          }
          return;
        }
        const total = Number.isFinite(na.duration) && na.duration > 0 ? na.duration : durationRef.current || 0;
        if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(seconds)) {
          userPausedRef.current = false;
          isPlayingRef.current = true;
          ensurePlaybackAudioSession();
          updateMediaSessionPlaybackState('playing');
          if (na.paused) na.play().catch(() => {});
          setIsPlaying(true);
          return;
        }
        const clamped = Math.max(0, Math.min(seconds, Math.max(0, total - 0.5)));
        pendingSeekTargetRef.current = { sec: clamped, setAt: Date.now() };
        na.currentTime = clamped;
        currentTimeRef.current = clamped;
        userPausedRef.current = false;
        isPlayingRef.current = true;
        setCurrentTime(clamped);
        setProgress((clamped / total) * 100);
        savePlaybackPosition(clamped, total);
        ensurePlaybackAudioSession();
        maybeAttachEq(na);
        if (na.paused) {
          na.play().catch(() => {});
        }
        setIsPlaying(true);
        // Force playbackState='playing' & update setPositionState immediately after seek
        updateMediaSessionPlaybackState('playing');
        updateMediaSessionPosition(total, clamped, 1.0);
        syncCapMediaPlaybackState('playing');
        syncCapMediaPosition(total, clamped, 1.0);
      }
    },
    [isNativeAudioTrack, activeAudioOverride, currentPlaylist, currentTrackIndex, savePlaybackPosition, markSeekingActive, maybeAttachEq, activateMediaSessionOnUserGesture]
  );

  const handleSeek = (newPct: number) => {
    setProgress(newPct);
    let total = nativeAudioRef.current?.duration || durationRef.current || duration || 0;
    if (total <= 0 && currentTrack?.duration && currentTrack.duration.includes(':')) {
      const parts = currentTrack.duration.split(':').map(Number);
      if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
        total = parts[0] * 60 + parts[1];
      }
    }
    if (total > 0) {
      handleSeekSeconds((newPct / 100) * total);
    } else if (currentTrack) {
      userPausedRef.current = false;
      playTrackItem(currentTrack, currentPlaylistNameRef.current, true);
    }
  };

  handleNextRef.current = () => handleNext();
  goToTrackRef.current = (direction, autoplay = true) => goToTrack(direction, autoplay);
  handlePrevRef.current = () => handlePrev();
  handleSeekSecondsRef.current = (sec: number) => handleSeekSeconds(sec);
  handleTrackCompletedRef.current = () => handleTrackCompleted();
  handleMediaPlayRef.current = () => {
    userPausedRef.current = false;
    activateMediaSessionOnUserGesture();
    if (nativeQueueActiveRef.current) {
      isPlayingRef.current = true;
      nativeQueuePlay();
      setIsPlaying(true);
      return;
    }
    ensurePlaybackAudioSession();
    if (isIOSBrowser() && !isNativeAudioPluginAvailable()) {
      syncSilentKeepAlive(true);
    }
    if (nativeCapActiveRef.current) {
      isPlayingRef.current = true;
      resumeNativeCapAudio();
      setIsPlaying(true);
      updateMediaSessionPlaybackState('playing');
      syncCapMediaPlaybackState('playing');
      return;
    }
    const na = nativeAudioRef.current;
    if (na && na.src && na.src !== window.location.href) {
      maybeAttachEq(na);
      na.play().catch(() => {});
      setIsPlaying(true);
      updateMediaSessionPlaybackState('playing');
      syncCapMediaPlaybackState('playing');
    } else {
      const active = activeAudioOverride || currentPlaylistRef.current[currentTrackIndexRef.current];
      if (active) {
        playTrackItem(active, currentPlaylistNameRef.current, true, () => handleNextRef.current());
      }
    }
  };
  handleMediaPauseRef.current = () => {
    userPausedRef.current = true;
    isPlayingRef.current = false;
    if (nativeQueueActiveRef.current) {
      nativeQueuePause();
      savePlaybackPosition(currentTimeRef.current || 0, durationRef.current || 0);
    }
    if (nativeCapActiveRef.current) {
      pauseNativeCapAudio();
      savePlaybackPosition(currentTimeRef.current || 0, durationRef.current || 0);
    }
    if (nativeAudioRef.current) {
      nativeAudioRef.current.pause();
      savePlaybackPosition(nativeAudioRef.current.currentTime || 0, nativeAudioRef.current.duration || 0);
    }
    if (silentAudioRef.current) {
      silentAudioRef.current.pause();
    }
    setIsPlaying(false);
    if (!isNativeQueueAvailable()) {
      updateMediaSessionPlaybackState('paused');
      syncCapMediaPlaybackState('paused');
    }
  };

  // Initialize OS/Browser MediaSession strictly AFTER first user gesture (required by iOS Safari & prevents cold-start takeover)
  useEffect(() => {
    const onFirstUserGesture = () => {
      activateMediaSessionOnUserGesture();
    };
    window.addEventListener('pointerdown', onFirstUserGesture, { once: true, capture: true, passive: true });
    window.addEventListener('touchstart', onFirstUserGesture, { once: true, capture: true, passive: true });
    window.addEventListener('keydown', onFirstUserGesture, { once: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstUserGesture, { capture: true });
      window.removeEventListener('touchstart', onFirstUserGesture, { capture: true });
      window.removeEventListener('keydown', onFirstUserGesture, { capture: true });
      mediaSessionCleanupRef.current?.();
      mediaSessionCleanupRef.current = null;
    };
  }, [activateMediaSessionOnUserGesture]);

  // Keyboard shortcuts
  handleTogglePlayRef.current = () => handlePlayPause();
  handleKeyDownRef.current = (e: KeyboardEvent) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')) return;
    switch (e.code) {
      case 'Space':
        e.preventDefault();
        handlePlayPause();
        break;
      case 'ArrowRight':
        e.preventDefault();
        handleNext();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        handlePrev();
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (nativeAudioRef.current) {
          nativeAudioRef.current.volume = Math.min(1, nativeAudioRef.current.volume + 0.1);
        }
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (nativeAudioRef.current) {
          nativeAudioRef.current.volume = Math.max(0, nativeAudioRef.current.volume - 0.1);
        }
        break;
    }
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (handleKeyDownRef.current) handleKeyDownRef.current(e);
    };
    const seekHandler = (e: Event) => {
      const sec = Number((e as CustomEvent<number>).detail);
      if (Number.isFinite(sec) && sec >= 0) {
        handleSeekSecondsRef.current(sec);
      }
    };
    const jumpQueueHandler = (e: Event) => {
      const target = (e as CustomEvent<Track>).detail;
      if (!target) return;
      const list = currentPlaylistRef.current || [];
      const curIdx = currentTrackIndexRef.current;
      const afterIdx = list.findIndex(
        (t, i) => i > curIdx && (t.id === target.id || (target.track_id && t.track_id === target.track_id))
      );
      const anyIdx =
        afterIdx >= 0
          ? afterIdx
          : list.findIndex(
              (t, i) =>
                i !== curIdx &&
                (t.id === target.id || (target.track_id && t.track_id === target.track_id))
            );
      if (anyIdx === curIdx + 1) {
        void handleNextRef.current();
      } else if (anyIdx >= 0) {
        goToTrackRef.current(anyIdx, true);
      }
    };
    const togglePlayHandler = () => {
      handleTogglePlayRef.current();
    };
    window.addEventListener('keydown', handler);
    window.addEventListener('travel-moods-seek-to', seekHandler);
    window.addEventListener('travel-moods-jump-queue-track', jumpQueueHandler);
    window.addEventListener('travel-moods-toggle-play', togglePlayHandler);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('travel-moods-seek-to', seekHandler);
      window.removeEventListener('travel-moods-jump-queue-track', jumpQueueHandler);
      window.removeEventListener('travel-moods-toggle-play', togglePlayHandler);
    };
  }, []);

  // Duo Listen Together: emit state changes & apply remote playback/rate/seek commands
  const handlePlaylistSwitchRef = useRef(handlePlaylistSwitch);
  handlePlaylistSwitchRef.current = handlePlaylistSwitch;
  const duoCurrentTrackRef = useRef<Track | undefined>(currentTrack);
  duoCurrentTrackRef.current = currentTrack;
  const duoPlaybackSpeedRef = useRef<number>(playbackSpeed);
  duoPlaybackSpeedRef.current = playbackSpeed;
  const duoPrevTrackIdRef = useRef<string>('');
  const duoPrevPlayingRef = useRef<boolean | null>(null);
  const duoPrevBufRef = useRef<boolean>(false);

  const duoLastRemoteTrackIdRef = useRef<string>('');
  useEffect(() => {
    const id = currentTrack?.id || '';
    if (!id || id === 'placeholder' || id === duoPrevTrackIdRef.current) return;
    duoPrevTrackIdRef.current = id;
    if (duoLastRemoteTrackIdRef.current === id && Date.now() < duoSuppressEventsUntilRef.current) {
      return;
    }
    duoLastRemoteTrackIdRef.current = '';
    const intendedPlaying = !userPausedRef.current;
    window.dispatchEvent(
      new CustomEvent('travel-moods-player-duo-event', {
        detail: {
          kind: 'track',
          track: currentTrack,
          isPlaying: intendedPlaying,
          positionMs: Math.round((currentTimeRef.current || 0) * 1000),
        },
      })
    );
  }, [currentTrack]);

  useEffect(() => {
    if (duoPrevPlayingRef.current === isPlaying) return;
    duoPrevPlayingRef.current = isPlaying;
    if (Date.now() < duoSuppressEventsUntilRef.current) return;
    // CRITICAL: Never broadcast fake 'pause' when playback briefly dips during buffering, seeking, or track loading
    if (!isPlaying && !userPausedRef.current) return;
    window.dispatchEvent(
      new CustomEvent('travel-moods-player-duo-event', {
        detail: {
          kind: isPlaying ? 'play' : 'pause',
          track: duoCurrentTrackRef.current,
          isPlaying,
          positionMs: Math.round((currentTimeRef.current || 0) * 1000),
        },
      })
    );
  }, [isPlaying]);

  useEffect(() => {
    if (duoPrevBufRef.current === isBuffering) return;
    duoPrevBufRef.current = isBuffering;
    window.dispatchEvent(
      new CustomEvent('travel-moods-player-duo-event', {
        detail: { kind: 'buffering', isBuffering },
      })
    );
  }, [isBuffering]);

  useEffect(() => {
    if (!isPlaying || isBuffering) return;
    const t = window.setInterval(() => {
      window.dispatchEvent(
        new CustomEvent('travel-moods-player-duo-event', {
          detail: {
            kind: 'position_tick',
            track: duoCurrentTrackRef.current,
            isPlaying: isPlayingRef.current,
            positionMs: Math.round((currentTimeRef.current || 0) * 1000),
          },
        })
      );
    }, 3000);
    return () => window.clearInterval(t);
  }, [isPlaying, isBuffering]);

  useEffect(() => {
    const onDuoSyncReq = () => {
      const trk = duoCurrentTrackRef.current;
      if (!trk || trk.id === 'placeholder') return;
      window.dispatchEvent(
        new CustomEvent('travel-moods-player-duo-event', {
          detail: {
            kind: 'sync_snapshot',
            track: trk,
            isPlaying: isPlayingRef.current,
            positionMs: Math.round((currentTimeRef.current || 0) * 1000),
          },
        })
      );
    };
    window.addEventListener('travel-moods-duo-sync-request', onDuoSyncReq);
    return () => window.removeEventListener('travel-moods-duo-sync-request', onDuoSyncReq);
  }, []);

  useEffect(() => {
    const onDuoRemoteCmd = (e: Event) => {
      const cmd = (e as CustomEvent<{
        kind: 'play_track' | 'play' | 'pause' | 'seek' | 'rate';
        track?: {
          id: string;
          track_id?: string;
          title: string;
          artist: string;
          coverUrl: string;
          duration?: string;
          album?: string;
        } | null;
        positionMs?: number;
        isPlaying?: boolean;
        rate?: number;
      }>).detail;
      if (!cmd) return;

      if (cmd.kind === 'rate' && typeof cmd.rate === 'number') {
        const targetRate =
          cmd.rate === 1 ? duoPlaybackSpeedRef.current || 1 : Math.max(0.95, Math.min(1.05, cmd.rate));
        if (nativeQueueActiveRef.current) nativeQueueSetRate(targetRate);
        if (nativeAudioRef.current) nativeAudioRef.current.playbackRate = targetRate;
        return;
      }

      if (cmd.kind === 'seek' && typeof cmd.positionMs === 'number') {
        duoSuppressSeekEmitRef.current = true;
        duoSuppressEventsUntilRef.current = Date.now() + 1800;
        try {
          handleSeekSecondsRef.current(Math.max(0, cmd.positionMs / 1000));
        } finally {
          window.setTimeout(() => {
            duoSuppressSeekEmitRef.current = false;
          }, 50);
        }
        return;
      }

      if (cmd.kind === 'play' || cmd.kind === 'pause') {
        const wantPlay = cmd.kind === 'play';
        duoSuppressEventsUntilRef.current = Date.now() + 1500;
        userPausedRef.current = !wantPlay;
        userPlayIntentRef.current = { intent: wantPlay ? 'playing' : 'paused', setAt: Date.now() };
        // Ensure native/HTML5 audio explicitly matches desired play/pause even right after a paused track load
        if (resolvingTrackIdRef.current) {
          setPlayingStateSynced(wantPlay);
          return;
        }
        if (wantPlay) {
          if (nativeQueueActiveRef.current && lastAudioUrlRef.current) {
            nativeQueuePlay();
            setPlayingStateSynced(true);
            return;
          }
          if (nativeAudioRef.current && nativeAudioRef.current.src && nativeAudioRef.current.paused) {
            nativeAudioRef.current.play().catch(() => {});
            setPlayingStateSynced(true);
            return;
          }
        }
        if (isPlayingRef.current !== wantPlay) {
          handleTogglePlayRef.current();
        }
        return;
      }

      if (cmd.kind === 'play_track' && cmd.track) {
        duoSuppressEventsUntilRef.current = Date.now() + 3500;
        duoLastRemoteTrackIdRef.current = cmd.track.id;
        const fullTrack: Track = {
          id: cmd.track.id,
          track_id: cmd.track.track_id || cmd.track.id,
          youtubeId: cmd.track.track_id || cmd.track.id,
          title: cmd.track.title,
          artist: cmd.track.artist,
          album: cmd.track.album || '',
          year: '',
          duration: cmd.track.duration || '0:00',
          coverUrl: cmd.track.coverUrl || '/pwa-512x512.png',
          rawAudioUrl: '',
          stream_url: '',
          audioUrl: '',
          lyricsSnippet: '',
        };
        if (typeof cmd.positionMs === 'number' && cmd.positionMs > 1500) {
          pendingResumeRef.current = { trackId: fullTrack.id, time: cmd.positionMs / 1000 };
        }
        const wantAutoPlay = cmd.isPlaying !== false;
        userPausedRef.current = !wantAutoPlay;
        userPlayIntentRef.current = { intent: wantAutoPlay ? 'playing' : 'paused', setAt: Date.now() };
        duoPrevTrackIdRef.current = fullTrack.id;
        duoPrevPlayingRef.current = wantAutoPlay;
        handlePlaylistSwitchRef.current('Duo Sync', [fullTrack], 0, undefined, wantAutoPlay);
      }
    };
    window.addEventListener('travel-moods-duo-remote-cmd', onDuoRemoteCmd);
    return () => window.removeEventListener('travel-moods-duo-remote-cmd', onDuoRemoteCmd);
  }, []);

  const formatTime = (timeInSeconds: number) => {
    if (!Number.isFinite(timeInSeconds) || timeInSeconds < 0) return '0:00';
    const mins = Math.floor(timeInSeconds / 60);
    const secs = Math.floor(timeInSeconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleTabSwitch = (tab: 'default' | 'xali' | 'bgradio' | 'aimix') => {
    setDrawerTab(tab);
    if (tab === 'default' && currentPlaylistName !== 'default') {
      handlePlaylistSwitch('default');
    } else if (tab === 'xali' && currentPlaylistName !== 'xali') {
      handlePlaylistSwitch('xali');
    }
  };

  const handleToggleXaliBgMode = () => {
    const next = !xaliBgMode;
    setXaliBgMode(next);
    xaliBgModeRef.current = next;
    setBgStatusBanner(null);

    if (currentPlaylistNameRef.current === 'xali' && baseTrack) {
      playTrackItem(baseTrack, 'xali', isPlaying || next, () => goToTrack('next', true));
    }
  };

  const handleCycleRepeat = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextMode = repeatMode === 'all' ? 'one' : repeatMode === 'one' ? 'off' : 'all';
    if (nextMode === 'one' && currentTrack && currentTrack.id !== 'placeholder') {
      recordArtistLike(currentTrack);
    }
    setRepeatMode(nextMode);
  };

  const handleSelectEq = (key: EqPresetKey) => {
    eqPresetRef.current = key;
    setEqPreset(key);
    if (isNativeQueueAvailable()) {
      nativeQueueSetEqualizerPreset(key);
    }
    if (key !== 'flat' && nativeAudioRef.current) {
      equalizerRef.current.attach(nativeAudioRef.current);
    }
    equalizerRef.current.setPreset(key);
    setShowEqMenu(false);
  };

  const isDocPipSupported =
    typeof window !== 'undefined' &&
    'documentPictureInPicture' in window &&
    !isNativeQueueAvailable();

  const closeDocumentMiniPlayer = useCallback(() => {
    pipAutoOpenedRef.current = false;
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.close();
      } catch {
        // Ignore close errors
      }
    }
    pipWindowRef.current = null;
    setPipContainer(null);
  }, []);

  const openDocumentMiniPlayer = useCallback(async (automatic = false) => {
    if (typeof window === 'undefined' || isNativeQueueAvailable()) return;
    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          window?: Window | null;
          requestWindow: (opts?: { width?: number; height?: number; disallowReturnToOpener?: boolean }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;
    if (!docPip) return;

    const active = currentPlaylistRef.current?.[currentTrackIndexRef.current];
    if (!active || active.id === 'placeholder') return;

    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.focus();
      } catch {
        // Ignore focus error
      }
      return;
    }

    try {
      const pipWin = await docPip.requestWindow({
        width: 320,
        height: 396,
        disallowReturnToOpener: false,
      });
      pipWindowRef.current = pipWin;
      pipAutoOpenedRef.current = automatic;

      pipWin.document.title = `${active.title || 'Travel Moods'} • Travel Moods`;
      pipWin.document.body.innerHTML = '';
      pipWin.document.head.innerHTML = '';

      const styleEl = pipWin.document.createElement('style');
      styleEl.textContent = `
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html, body {
          width: 100%;
          height: 100%;
          background: #121212;
          color: #ffffff;
          overflow: hidden;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          user-select: none;
          -webkit-font-smoothing: antialiased;
        }
        /* Helper utilities used inside MiniMarqueeText */
        .invisible { visibility: hidden; }
        .absolute { position: absolute; }
        .whitespace-nowrap { white-space: nowrap; }
        .pointer-events-none { pointer-events: none; }
        .block { display: block; }
        .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        @keyframes spotify-bounce-marquee {
          0%, 16% { transform: translateX(0px); }
          45%, 62% { transform: translateX(var(--marquee-shift, 0px)); }
          90%, 100% { transform: translateX(0px); }
        }
        .spotify-mini-marquee-wrap {
          position: relative;
          overflow: hidden;
          width: 100%;
        }
        .spotify-mini-marquee-wrap.is-scrolling {
          mask-image: linear-gradient(90deg, transparent 0%, #000 4%, #000 94%, transparent 100%);
          -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 4%, #000 94%, transparent 100%);
        }
        .spotify-mini-marquee-track {
          display: inline-block;
          white-space: nowrap;
          will-change: transform;
          animation: spotify-bounce-marquee var(--marquee-duration, 9s) ease-in-out infinite;
        }

        .tm-pip-shell {
          width: 100vw;
          height: 100vh;
          display: flex;
          flex-direction: column;
          background: #121212;
          overflow: hidden;
        }
        .tm-pip-stage {
          position: relative;
          flex: 1 1 auto;
          min-height: 0;
          width: 100%;
          background: #181818;
          overflow: hidden;
        }
        .tm-pip-art {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          transition: filter 0.22s ease;
        }
        .tm-pip-shell:hover .tm-pip-art {
          filter: brightness(0.68);
        }
        .tm-pip-overlay {
          position: absolute;
          inset: 0;
          background: linear-gradient(
            to top,
            rgba(18, 18, 18, 0.7) 0%,
            rgba(0, 0, 0, 0) 28%,
            rgba(0, 0, 0, 0) 100%
          );
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 10px 12px 6px;
          transition: background 0.18s ease;
        }
        .tm-pip-shell:hover .tm-pip-overlay {
          background: linear-gradient(
            to top,
            rgba(18, 18, 18, 0.96) 0%,
            rgba(0, 0, 0, 0.42) 34%,
            rgba(0, 0, 0, 0.16) 72%,
            rgba(0, 0, 0, 0.28) 100%
          );
        }
        .tm-pip-spacer {
          height: 18px;
        }
        .tm-pip-controls {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 4px;
          padding: 0 2px;
          opacity: 0;
          pointer-events: none;
          transform: translateY(4px);
          transition: opacity 0.18s ease, transform 0.18s ease;
        }
        .tm-pip-shell:hover .tm-pip-controls,
        .tm-pip-controls:has(:focus-visible) {
          opacity: 1;
          pointer-events: auto;
          transform: translateY(0);
        }
        .tm-pip-btn {
          position: relative;
          border: none;
          background: transparent;
          color: rgba(255, 255, 255, 0.9);
          width: 30px;
          height: 30px;
          border-radius: 9999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          flex-shrink: 0;
          transition: transform 0.12s ease, color 0.15s ease, background 0.15s ease;
        }
        .tm-pip-btn svg {
          width: 17px;
          height: 17px;
        }
        .tm-pip-btn:hover {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.14);
          transform: scale(1.08);
        }
        .tm-pip-btn.is-active {
          color: #1ed760;
        }
        .tm-pip-active-dot {
          position: absolute;
          bottom: 1px;
          left: 50%;
          transform: translateX(-50%);
          width: 4px;
          height: 4px;
          border-radius: 9999px;
          background: #1ed760;
        }
        .tm-pip-play {
          width: 44px;
          height: 44px;
          background: #ffffff;
          color: #000000;
          box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
        }
        .tm-pip-play svg {
          width: 21px;
          height: 21px;
        }
        .tm-pip-play:hover {
          background: #f2f2f2;
          color: #000000;
          transform: scale(1.07);
        }
        .tm-pip-seek-block {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .tm-pip-times {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 11px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          color: rgba(255, 255, 255, 0.85);
          text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8);
          opacity: 0;
          transition: opacity 0.18s ease;
        }
        .tm-pip-shell:hover .tm-pip-times {
          opacity: 1;
        }
        .tm-pip-progress-wrap {
          position: relative;
          width: 100%;
          height: 14px;
          display: flex;
          align-items: center;
          cursor: pointer;
        }
        .tm-pip-progress-track {
          position: relative;
          width: 100%;
          height: 4px;
          border-radius: 9999px;
          background: rgba(255, 255, 255, 0.28);
          transition: height 0.15s ease;
        }
        .tm-pip-progress-wrap:hover .tm-pip-progress-track {
          height: 5px;
        }
        .tm-pip-progress-fill {
          position: relative;
          height: 100%;
          background: #1ed760;
          border-radius: 9999px;
          transition: width 0.15s linear;
        }
        .tm-pip-thumb {
          position: absolute;
          right: -5px;
          top: 50%;
          transform: translateY(-50%) scale(0.8);
          width: 11px;
          height: 11px;
          border-radius: 9999px;
          background: #ffffff;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.65);
          opacity: 0;
          transition: opacity 0.15s ease, transform 0.15s ease;
        }
        .tm-pip-progress-wrap:hover .tm-pip-thumb,
        .tm-pip-shell:hover .tm-pip-thumb {
          opacity: 1;
          transform: translateY(-50%) scale(1);
        }
        .tm-pip-hover-tip {
          position: absolute;
          bottom: 18px;
          transform: translateX(-50%);
          padding: 3px 7px;
          border-radius: 5px;
          background: #282828;
          color: #ffffff;
          font-size: 11px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6);
          pointer-events: none;
          white-space: nowrap;
        }
        .tm-pip-footer {
          flex-shrink: 0;
          background: #121212;
          padding: 10px 14px 12px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          border-top: 1px solid rgba(255, 255, 255, 0.06);
        }
        .tm-pip-meta {
          min-width: 0;
          flex: 1;
          overflow: hidden;
        }
        .tm-pip-title {
          font-size: 15px;
          font-weight: 800;
          line-height: 1.25;
          color: #ffffff;
        }
        .tm-pip-artist {
          font-size: 12px;
          font-weight: 500;
          color: #b3b3b3;
          margin-top: 2px;
        }
        .tm-pip-like {
          width: 28px;
          height: 28px;
          border-radius: 9999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          cursor: pointer;
          border: 1.8px solid rgba(255, 255, 255, 0.72);
          background: transparent;
          color: #ffffff;
          transition: transform 0.12s ease, border-color 0.15s ease, background 0.15s ease;
        }
        .tm-pip-like svg {
          width: 15px;
          height: 15px;
        }
        .tm-pip-like:hover {
          border-color: #ffffff;
          transform: scale(1.07);
        }
        .tm-pip-like.is-liked {
          border-color: #1ed760;
          background: #1ed760;
          color: #000000;
        }
      `;
      pipWin.document.head.appendChild(styleEl);

      const mountNode = pipWin.document.createElement('div');
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      pipWin.document.body.appendChild(mountNode);
      setPipContainer(mountNode);

      const handlePipKeyDown = (ev: KeyboardEvent) => {
        if (ev.code === 'Space') {
          ev.preventDefault();
          if (isPlayingRef.current) {
            handleMediaPauseRef.current();
          } else {
            handleMediaPlayRef.current();
          }
        } else if (ev.code === 'ArrowRight') {
          ev.preventDefault();
          handleNextRef.current();
        } else if (ev.code === 'ArrowLeft') {
          ev.preventDefault();
          handlePrevRef.current();
        }
      };
      pipWin.document.addEventListener('keydown', handlePipKeyDown);

      const handlePipClosed = () => {
        pipWin.document.removeEventListener('keydown', handlePipKeyDown);
        pipWindowRef.current = null;
        pipAutoOpenedRef.current = false;
        setPipContainer(null);
      };
      pipWin.addEventListener('pagehide', handlePipClosed, { once: true });
      pipWin.addEventListener('unload', handlePipClosed, { once: true });
    } catch {
      pipAutoOpenedRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!pipContainer) return;
    const id = window.setInterval(() => {
      if (!pipWindowRef.current || pipWindowRef.current.closed) {
        pipWindowRef.current = null;
        pipAutoOpenedRef.current = false;
        setPipContainer(null);
      }
    }, 600);
    return () => window.clearInterval(id);
  }, [pipContainer]);

  const toggleDocumentMiniPlayer = useCallback(() => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      closeDocumentMiniPlayer();
    } else {
      void openDocumentMiniPlayer(false);
    }
  }, [closeDocumentMiniPlayer, openDocumentMiniPlayer]);

  useEffect(() => {
    openMiniPlayerRef.current = (automatic = false) => {
      void openDocumentMiniPlayer(automatic);
    };
  }, [openDocumentMiniPlayer]);

  useEffect(() => {
    if (pipWindowRef.current && !pipWindowRef.current.closed && currentTrack?.id !== 'placeholder') {
      pipWindowRef.current.document.title = `${currentTrack.title || 'Travel Moods'} • Travel Moods`;
    }
  }, [currentTrack?.id, currentTrack?.title]);

  useEffect(() => {
    return () => {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        try {
          pipWindowRef.current.close();
        } catch {
          // Ignore unmount close errors
        }
      }
      pipWindowRef.current = null;
    };
  }, []);

  const currentOfflineKey =
    currentTrack?.track_id ||
    (currentTrack?.id && currentTrack.id !== 'placeholder' ? currentTrack.id : '');
  const isCurrentDownloadedOffline = Boolean(
    currentOfflineKey && offlineSavedIds.has(currentOfflineKey)
  );
  const downloadableBarUrl = currentTrack?.rawAudioUrl || currentTrack?.audioUrl;
  const barDownloadDisabled =
    isDownloadingTrack || (!downloadableBarUrl && !isCurrentDownloadedOffline);

  useEffect(() => {
    if (!currentOfflineKey || !isNativeQueueAvailable()) {
      setDownloadProgressPct(null);
      return;
    }
    const handlePromise = addNativeDownloadProgressListener((ev) => {
      if (ev.trackId === currentOfflineKey) {
        if (ev.status === 'downloading') {
          setDownloadProgressPct(ev.percent);
        } else {
          setDownloadProgressPct(null);
        }
      }
    });
    return () => {
      handlePromise.then((h) => h?.remove()).catch(() => {});
    };
  }, [currentOfflineKey]);

  const handleBarDownload = useCallback(async () => {
    if (!currentTrack || currentTrack.id === 'placeholder' || isDownloadingTrack) return;
    if (!downloadableBarUrl && !isCurrentDownloadedOffline) return;

    setIsDownloadingTrack(true);
    if (isNativeQueueAvailable() && currentOfflineKey && !isCurrentDownloadedOffline) {
      setDownloadProgressPct(0);
      flashBgStatusBanner('Downloading for offline playback...', 8000);
    } else if (!isCurrentDownloadedOffline) {
      flashBgStatusBanner('Preparing download...', 15000);
    }

    try {
      const result = await triggerTrackDownload({
        id: currentTrack.id,
        trackId: currentTrack.track_id,
        rawAudioUrl: currentTrack.rawAudioUrl,
        audioUrl: currentTrack.audioUrl,
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artworkUrl: currentTrack.coverUrl,
        duration: currentTrack.duration,
      });
      flashBgStatusBanner(result.message);
    } catch {
      flashBgStatusBanner(isNativeQueueAvailable() ? 'Offline download failed' : 'Download failed');
    } finally {
      setIsDownloadingTrack(false);
      setDownloadProgressPct(null);
    }
  }, [
    currentTrack,
    isDownloadingTrack,
    downloadableBarUrl,
    isCurrentDownloadedOffline,
    currentOfflineKey,
    flashBgStatusBanner,
  ]);

  const renderBarDownloadButton = (variant: 'capsule' | 'desktop' | 'mini') => {
    const isOffline = isCurrentDownloadedOffline;
    const isBusy = isDownloadingTrack || downloadProgressPct !== null;
    const label = variant === 'desktop' ? 'Download track' : 'Download current track';
    const title = isOffline
      ? 'Saved offline (tap to remove)'
      : isNativeQueueAvailable()
      ? 'Save for offline playback'
      : variant === 'desktop'
      ? 'Download'
      : 'Download Track';
    const className =
      variant === 'desktop'
        ? `p-2 rounded-full disabled:opacity-40 cursor-pointer transition-colors inline-flex items-center gap-1 ${
            isOffline ? 'text-[#1ed760] hover:brightness-110' : 'text-[#b3b3b3] hover:text-white'
          }`
        : variant === 'mini'
        ? `w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer touch-manipulation transition-colors disabled:opacity-40 ${
            isOffline ? 'text-[#1ed760] hover:bg-white/10' : 'text-white hover:bg-white/10'
          }`
        : `p-2 rounded-full transition-colors cursor-pointer touch-manipulation disabled:opacity-40 ${
            isOffline ? 'text-[#1ed760] hover:bg-white/10' : 'text-white/80 hover:text-white hover:bg-white/10'
          }`;

    return (
      <button
        type="button"
        aria-label={label}
        disabled={barDownloadDisabled}
        onClick={(e) => {
          e.stopPropagation();
          void handleBarDownload();
        }}
        className={className}
        title={title}
      >
        {isBusy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : isOffline ? (
          <Check className="w-4 h-4" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        {variant === 'desktop' && downloadProgressPct !== null && (
          <span className="text-[10px] font-mono">{downloadProgressPct}%</span>
        )}
      </button>
    );
  };

  const displayedDuration =
    duration > 0
      ? formatTime(duration)
      : isBuffering
      ? '--:--'
      : currentTrack?.duration && currentTrack.duration !== '0:00'
      ? currentTrack.duration
      : '--:--';

  const displayedDrawerTracks =
    drawerTab === 'default'
      ? TRACK_LIST
      : drawerTab === 'xali'
      ? xaliTracks
      : customMixTracks;

  return (
    <>
      {!isMusicPage && <AuroraBackground />}

      {/* Native HTML5 Audio Engine (same-origin /api/music/stream -> 100% lock-screen & minimize background play!) */}
      <audio
        ref={nativeAudioRef}
        preload={isNativeQueueAvailable() ? 'none' : 'auto'}
        playsInline
        onLoadedMetadata={() => {
          const d = nativeAudioRef.current?.duration || 0;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onCanPlay={() => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          setIsBuffering(false);
        }}
        onPlay={() => {
          ensurePlaybackAudioSession();
        }}
        onPlaying={() => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          if (nativeAudioRef.current) {
            nativeAudioRef.current.volume = isMutedRef.current ? 0 : volumeRef.current;
            lastWatchdogPosRef.current = {
              time: nativeAudioRef.current.currentTime || 0,
              wallAt: Date.now(),
            };
          }
          ensurePlaybackAudioSession();
          if (mediaSessionInitializedRef.current) {
            updateMediaSessionMetadata(activeAudioOverride || currentPlaylistRef.current[currentTrackIndexRef.current]);
            updateMediaSessionPlaybackState('playing');
          }
          syncSilentKeepAlive(isIOSBrowser() && !isNativeAudioPluginAvailable());
          setPlayingStateSynced(true);
          setIsBuffering(false);
          pausedWhileHiddenRef.current = false;
          streamSameUrlRetriedRef.current = false;
          streamExpiredRetriedRef.current = false;

          // Pre-resolve upcoming track 5s after playback starts (and again at 70% if needed)
          const activeItem = currentPlaylistRef.current[currentTrackIndexRef.current];
          if (activeItem && preResolvedForTrackRef.current !== activeItem.id) {
            preResolveUpcomingTrack();
          }
        }}
        onWaiting={() => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          if (!userPausedRef.current && isPlayingRef.current) {
            setIsBuffering(true);
          }
        }}
        onStalled={() => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          const na = nativeAudioRef.current;
          if (!na || !isPlayingRef.current || userPausedRef.current) return;
          if (na.paused) {
            recoverStalledStream(false);
          } else if (!hasBufferedAhead(na, 0.5)) {
            recoverStalledStream(true);
          }
        }}
        onPause={() => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          setIsBuffering(false);
          // Strict rule: never emit 'paused' automatically on track end/switch/background glitch; only when user explicitly paused
          if (!userPausedRef.current) return;
          setPlayingStateSynced(false);
          updateMediaSessionPlaybackState('paused');
        }}
        onEnded={() => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          setIsBuffering(false);
          handleTrackCompleted();
        }}
        onError={async () => {
          if (nativeCapActiveRef.current || nativeQueueActiveRef.current) return;
          if (isSeekingRef.current && lastAudioUrlRef.current) {
            recoverStalledStream(true);
            return;
          }
          // Strict rule: keep only single native stream active, keep session 'playing', never pause while recovering/advancing
          syncSilentKeepAlive(isIOSBrowser() && !isNativeAudioPluginAvailable() && !isNativeQueueAvailable());
          userPausedRef.current = false;
          trackSwitchTimeRef.current = Date.now();
          ensurePlaybackAudioSession();
          updateMediaSessionPlaybackState('playing');

          // Emergency fallback: if direct CDN playback failed in browser, retry via stream proxy once
          if (lastDirectAudioUrlRef.current && !directProxyFallbackTriedRef.current) {
            directProxyFallbackTriedRef.current = true;
            const proxied = buildProxyStreamUrl(lastDirectAudioUrlRef.current);
            if (proxied && proxied !== lastAudioUrlRef.current && nativeAudioRef.current) {
              lastAudioUrlRef.current = proxied;
              nativeAudioRef.current.src = proxied;
              nativeAudioRef.current.play().catch(() => {});
              return;
            }
          }

          // 1st retry: re-assign current stream URL cleanly (e.g. after network switch)
          if (lastAudioUrlRef.current && !streamSameUrlRetriedRef.current) {
            streamSameUrlRetriedRef.current = true;
            lastStallRecoveryAtRef.current = 0;
            recoverStalledStream(true);
            return;
          }

          // 2nd retry: invalidate stale/expired resolve cache & re-resolve fresh stream URL without pausing session

          if (!currentTrack?.stream_url && !streamExpiredRetriedRef.current && (currentTrack?.track_id || currentTrack?.title)) {
            streamExpiredRetriedRef.current = true;
            if (currentTrack.track_id) {
              resolvedUrlCacheRef.current.delete(currentTrack.track_id);
            }
            invalidateTrackResolveCache(currentTrack.track_id, currentTrack.title, currentTrack.artist);
            try {
              const freshTrack = await resolveTrackAudioCached({
                id: currentTrack.track_id || undefined,
                title: currentTrack.track_id ? undefined : currentTrack.title,
                artist: currentTrack.track_id ? undefined : currentTrack.artist,
                forceFresh: true,
                timeoutMs: 12000,
                retries: 2,
              });
              if (freshTrack?.audioUrl) {
                if (currentTrack.track_id) {
                  resolvedUrlCacheRef.current.set(currentTrack.track_id, {
                    audioUrl: freshTrack.audioUrl,
                    rawAudioUrl: freshTrack.rawAudioUrl,
                    coverUrl: freshTrack.coverUrl,
                    fetchedAt: Date.now(),
                  });
                }
                startNativeAudio(freshTrack.audioUrl, true, 0, freshTrack.rawAudioUrl);
                return;
              }
            } catch {
              // Fall through to auto-skip
            }
          }
          console.warn('[Native Audio] Stream unavailable or expired, skipping track.');
          setIsBuffering(false);
          const list = currentPlaylistRef.current;
          const idx = currentTrackIndexRef.current;
          const active = list[idx];
          if (idx >= list.length - 1 && active?.track_id) {
            fetchAndAppendRecommendations(active, 8).then(() => goToTrack('next', true));
            return;
          }
          goToTrack('next', true);
        }}
        className="hidden"
      />

      {/* Unified Viewport-Bounded Bottom Flex Stack (ZERO overlap across all screen sizes!) */}
      <div className={`fixed inset-x-0 bottom-0 top-[var(--tm-mobile-header-h)] sm:top-16 [@media(max-height:500px)]:top-[var(--tm-mobile-header-h)] z-40 pointer-events-none flex flex-col justify-end items-center px-2 sm:px-6 gap-1.5 sm:gap-2 ${isMusicPage ? 'pb-[calc(var(--tm-mini-bottom)+var(--tm-mini-h)+12px)] lg:pb-[84px]' : 'pb-[max(0.5rem,var(--tm-safe-bottom))] sm:pb-5 [@media(max-height:500px)]:pb-1.5'}`}>
        {/* 0. Explore View */}
        {showExplore && (
          <Suspense fallback={null}>
            <ExploreSection
              isOpen={showExplore}
              onClose={() => setShowExplore(false)}
              currentTrackId={currentTrack?.id}
              isPlaying={isPlaying}
              onPlayTrack={(tracks, idx, label) => {
                handlePlaylistSwitch(label, label === 'default' || label === 'xali' ? undefined : tracks, idx);
              }}
            />
          </Suspense>
        )}

        {/* 1. Playlist Drawer */}
        {showTracklist && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex-1 min-h-0 w-full flex flex-col justify-end items-center sm:items-end pointer-events-none"
          >
            <div className="pointer-events-auto max-h-full w-full sm:w-[420px] bg-slate-950/92 border border-white/15 rounded-2xl p-3 sm:p-4 shadow-2xl backdrop-blur-2xl flex flex-col overflow-hidden">
              {/* Drawer Header */}
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10 shrink-0 gap-2">
                <div className="flex items-center gap-2 text-red-400 font-mono font-bold text-xs sm:text-sm min-w-0">
                  <ListMusic className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {drawerTab === 'bgradio'
                      ? 'BG Radio (MP3 Stream)'
                      : drawerTab === 'aimix' && customMixLabel
                      ? `${customMixLabel} (${customMixTracks.length})`
                      : `Playlist (${displayedDrawerTracks.length})`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowMyQueue((prev) => !prev)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono border transition-colors cursor-pointer ${
                      showMyQueue
                        ? 'bg-red-500/20 border-red-400/40 text-red-300'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    My Queue ({customQueue.length})
                  </button>
                  {sleepTimerDisplay && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-mono">
                      {sleepTimerDisplay}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Close playlist"
                    onClick={() => setShowTracklist(false)}
                    className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 4 Clean Tabs: Retro | x@li | BG MP3 | AI Mood */}
              <div className="py-2 grid grid-cols-4 gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleTabSwitch('default')}
                  className={`py-1.5 px-1 rounded-lg text-[10px] min-[370px]:text-[11px] font-mono border transition-all cursor-pointer truncate ${
                    drawerTab === 'default'
                      ? 'bg-red-950/90 border-red-500 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Retro<span className="hidden min-[370px]:inline"> ({TRACK_LIST.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTabSwitch('xali')}
                  className={`py-1.5 px-1 rounded-lg text-[10px] min-[370px]:text-[11px] font-mono border transition-all cursor-pointer truncate ${
                    drawerTab === 'xali'
                      ? 'bg-red-950/90 border-red-500 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  x@li<span className="hidden min-[370px]:inline"> ({xaliTracks.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTabSwitch('bgradio')}
                  className={`py-1.5 px-1 rounded-lg text-[10px] min-[370px]:text-[11px] font-mono border transition-all cursor-pointer flex items-center justify-center gap-1 truncate ${
                    drawerTab === 'bgradio'
                      ? 'bg-emerald-950/90 border-emerald-400 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Radio className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>BG MP3</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTabSwitch('aimix')}
                  className={`py-1.5 px-1 rounded-lg text-[10px] min-[370px]:text-[11px] font-mono border transition-all cursor-pointer flex items-center justify-center gap-1 truncate ${
                    drawerTab === 'aimix'
                      ? 'bg-red-950/90 border-red-500 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-red-400 shrink-0" />
                  <span>AI Mood</span>
                </button>
              </div>

              {/* x@li Audio Source Toggle (YouTube Full vs Jamendo/30s BG Mode) */}
              {drawerTab === 'xali' && (
                <div className="mb-2 px-2.5 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-white truncate">
                      x@li Audio Source
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">
                      {xaliBgMode
                        ? 'Jamendo / 30s Preview (Plays on Lock Screen)'
                        : 'Full Hindi Songs (YouTube Embed)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={xaliBgMode}
                    onClick={handleToggleXaliBgMode}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold border transition-colors cursor-pointer shrink-0 ${
                      xaliBgMode
                        ? 'bg-emerald-500 text-black border-emerald-400'
                        : 'bg-white/10 text-slate-200 border-white/15 hover:bg-white/20'
                    }`}
                  >
                    {xaliBgMode ? 'BG On' : 'Full YT'}
                  </button>
                </div>
              )}

              {/* Drawer Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2">
                {drawerTab === 'bgradio' && (
                  <Suspense fallback={null}>
                    <BackgroundRadioTab
                      currentTrackId={currentTrack?.id}
                      isPlaying={isPlaying}
                      activeTrackRef={activeTrackRowRef}
                      onSelectTrack={(_track, list, idx) => {
                        handlePlaylistSwitch('bgradio', list, idx);
                      }}
                    />
                  </Suspense>
                )}

                {drawerTab === 'aimix' && (
                  <Suspense fallback={null}>
                    <MoodMixSelector
                      onPlaylistGenerated={(tracks, moodName) => {
                        handlePlaylistSwitch(moodName, tracks);
                      }}
                    />
                  </Suspense>
                )}

                {drawerTab !== 'bgradio' &&
                  (displayedDrawerTracks.length > 0 ? (
                    <div className="space-y-1.5 pb-1">
                      {displayedDrawerTracks.map((t, idx) => {
                        const isThisActive =
                          (drawerTab === 'default' &&
                            currentPlaylistName === 'default' &&
                            idx === currentTrackIndex) ||
                          (drawerTab === 'xali' &&
                            currentPlaylistName === 'xali' &&
                            idx === currentTrackIndex) ||
                          (drawerTab === 'aimix' &&
                            currentPlaylistName !== 'default' &&
                            currentPlaylistName !== 'xali' &&
                            currentPlaylistName !== 'bgradio' &&
                            idx === currentTrackIndex);

                        return (
                          <div
                            key={t.id}
                            ref={isThisActive ? activeTrackRowRef : null}
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              if (drawerTab === 'aimix' && currentPlaylistName !== customMixLabel) {
                                handlePlaylistSwitch(customMixLabel, customMixTracks, idx);
                              } else {
                                handleSelectTrack(idx, e);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectTrack(idx);
                              }
                            }}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all ${
                              isThisActive
                                ? 'bg-red-950/85 border-red-500 text-white'
                                : 'bg-slate-900/60 border-white/10 text-slate-200 hover:bg-slate-800/80'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono text-xs text-slate-400 min-w-[22px] text-right shrink-0">
                                {idx + 1}.
                              </span>
                              <div className="min-w-0">
                                <h4 className="font-semibold text-xs truncate">{t.title}</h4>
                                <p className="text-[11px] text-slate-400 font-mono truncate">
                                  <ArtistLinks artist={t.artist} artistRefs={t.artistRefs} />
                                </p>
                              </div>
                            </div>
                            {isThisActive && (
                              <Disc
                                className={`w-4 h-4 text-red-400 shrink-0 ${
                                  isPlaying ? 'animate-spin' : ''
                                }`}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    drawerTab === 'aimix' && (
                      <p className="text-center text-xs text-slate-400 py-3 font-mono">
                        Pick a mood above to generate a custom road trip mix.
                      </p>
                    )
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* 2. Sleep Timer Quick Popover */}
        {showSleepMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto shrink-0 bg-slate-950/95 border border-white/15 rounded-2xl p-3 shadow-2xl backdrop-blur-2xl flex flex-col gap-2 w-[260px]"
          >
            <div className="flex items-center justify-between text-xs font-mono text-slate-200">
              <span className="flex items-center gap-1.5 font-semibold">
                <Timer className="w-3.5 h-3.5 text-amber-400" />
                Sleep Timer
              </span>
              <button
                type="button"
                aria-label="Close sleep timer"
                onClick={() => setShowSleepMenu(false)}
                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SLEEP_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => startSleepTimer(mins)}
                  className={`px-2.5 py-1 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                    mins === 0 && !sleepTimer
                      ? 'bg-white/20 text-white'
                      : 'bg-white/10 hover:bg-amber-500/30 text-slate-200'
                  }`}
                >
                  {mins === 0 ? 'Off' : `${mins}m`}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 3. Web Audio Equalizer Popover */}
        {showEqMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto shrink-0 bg-slate-950/95 border border-white/15 rounded-2xl p-3 shadow-2xl backdrop-blur-2xl flex flex-col gap-2 w-[270px]"
          >
            <div className="flex items-center justify-between text-xs font-mono text-slate-200">
              <span className="flex items-center gap-1.5 font-semibold">
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                Audio Equalizer
              </span>
              <button
                type="button"
                aria-label="Close equalizer"
                onClick={() => setShowEqMenu(false)}
                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {!isNativeAudioTrack && !isNativeQueueAvailable() && (
              <p className="text-[10px] text-amber-300/90 leading-snug">
                EQ applies to BG MP3 &amp; Jamendo/Preview tracks (same-origin stream).
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(EQ_PRESETS) as EqPresetKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectEq(key)}
                  className={`px-2.5 py-1 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                    eqPreset === key
                      ? 'bg-emerald-500 text-black font-bold'
                      : 'bg-white/10 hover:bg-white/20 text-slate-200'
                  }`}
                >
                  {EQ_PRESETS[key].label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 4. Bottom Dock: Status Banner + Badges + Music Player */}
        <div
          className="pointer-events-none shrink-0 w-full max-w-3xl flex flex-col gap-1.5 sm:gap-2"
        >
          {bgStatusBanner && (
            <div className="pointer-events-auto self-center px-3 py-1 rounded-full bg-emerald-950/85 border border-emerald-400/40 text-emerald-200 text-[10px] sm:text-xs font-mono backdrop-blur-md shadow-md">
              {bgStatusBanner}
            </div>
          )}

          {/* Top Pills: Brand, Online, Explore, Wake Lock, Fit/Fill, Zen (Hidden on dedicated Music tab) */}
          {!isMusicPage && (
            <div onClick={(e) => e.stopPropagation()} className="pointer-events-auto flex justify-center items-center flex-wrap gap-1 sm:gap-1.5">
            <div className="flex items-center gap-1 bg-cyan-950/75 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border border-cyan-500/35 shadow-md text-[10px] sm:text-xs font-mono">
              <Sparkles className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-cyan-400 animate-pulse shrink-0" />
              <span className="font-bold text-cyan-200 tracking-wide">@akramiyi</span>
            </div>

            <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border border-white/15 shadow-md text-[10px] sm:text-xs font-mono">
              <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-slate-200 font-medium whitespace-nowrap">37 online</span>
            </div>

            {/* Explore Mode Pill */}
            <button
              type="button"
              onClick={() => {
                setShowExplore((prev) => !prev);
                setShowTracklist(false);
              }}
              aria-pressed={showExplore}
              className={`flex items-center gap-1 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border shadow-md text-[10px] sm:text-xs font-mono transition-all cursor-pointer touch-manipulation ${
                showExplore
                  ? 'bg-red-500/30 border-red-400/60 text-white'
                  : 'bg-black/60 hover:bg-black/80 border-white/15 text-slate-200 hover:text-white'
              }`}
              title="Explore Popular Songs, Playlists & Albums"
            >
              <Compass className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-red-400 shrink-0" />
              <span>Explore</span>
            </button>

            {/* Awake (Screen Wake Lock) + Background Info */}
            <div className="flex items-center bg-black/60 backdrop-blur-md rounded-full border border-white/15 shadow-md overflow-hidden">
              <button
                type="button"
                onClick={() => setKeepScreenAwake((prev) => !prev)}
                aria-pressed={keepScreenAwake}
                className={`flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10px] sm:text-xs font-mono transition-colors cursor-pointer touch-manipulation ${
                  keepScreenAwake ? 'text-amber-300 bg-amber-500/15' : 'text-slate-400 hover:text-white'
                }`}
                title={
                  keepScreenAwake
                    ? 'Awake On: Prevents screen from auto-sleeping while playing'
                    : 'Awake Off: Screen may auto-lock on timeout'
                }
              >
                <Sun className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
                <span>{keepScreenAwake ? 'Awake' : 'Sleep'}</span>
              </button>
              <button
                type="button"
                aria-label="Background playback info"
                onClick={() => setShowBgInfo(true)}
                className="px-1.5 py-0.5 sm:py-1 text-slate-300 hover:text-white hover:bg-white/10 border-l border-white/10 cursor-pointer touch-manipulation"
                title="Background & lock-screen playback guide"
              >
                <Info className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              </button>
            </div>

            {onToggleFitMode && (
              <button
                type="button"
                onClick={onToggleFitMode}
                aria-pressed={isContainMode}
                className="flex items-center gap-1 bg-black/60 hover:bg-black/80 active:scale-95 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border border-white/15 shadow-md text-[10px] sm:text-xs font-mono text-slate-200 hover:text-white transition-all cursor-pointer touch-manipulation"
                title={isContainMode ? 'Switch to Fill Screen' : 'Switch to Fit Full Image'}
              >
                {isContainMode ? (
                  <>
                    <Maximize2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-red-400 shrink-0" />
                    <span>Fit</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-cyan-400 shrink-0" />
                    <span>Fill</span>
                  </>
                )}
              </button>
            )}

            {onToggleZenMode && (
              <button
                type="button"
                onClick={onToggleZenMode}
                aria-pressed={isZenMode}
                className={`flex items-center gap-1 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border shadow-md text-[10px] sm:text-xs font-mono transition-all cursor-pointer touch-manipulation ${
                  isZenMode
                    ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                    : 'bg-black/60 hover:bg-black/80 border-white/15 text-slate-200 hover:text-white'
                }`}
                title={isZenMode ? 'Show Headers' : 'Zen Mode (Hide Headers)'}
              >
                <Eye className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-400 shrink-0" />
                <span>{isZenMode ? 'Zen On' : 'Zen'}</span>
              </button>
            )}
            </div>
          )}

          {/* Responsive Music Dock (Moods tab capsule) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto bg-gradient-to-r from-[#3f3129]/95 to-[#88352e]/95 backdrop-blur-xl border border-white/15 rounded-3xl sm:rounded-full [@media(max-height:500px)]:rounded-full p-2.5 sm:px-3.5 sm:py-2.5 [@media(max-height:500px)]:py-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.65)] text-white w-full flex-col sm:flex-row [@media(max-height:500px)]:flex-row sm:items-center [@media(max-height:500px)]:items-center gap-2 sm:gap-3 ${
              isMusicPage ? 'hidden' : 'flex'
            }`}
          >
            {/* Top Row (Mobile) / Left+Center (Desktop) */}
            <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
              {/* Interactive Vinyl Disc Button */}
              <button
                type="button"
                aria-label="Open Now Playing"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowNowPlaying(true);
                }}
                className="relative flex-shrink-0 w-11 h-11 sm:w-14 sm:h-14 [@media(max-height:500px)]:w-10 [@media(max-height:500px)]:h-10 rounded-full overflow-hidden border-2 sm:border-[3px] border-[#5b4a40] cursor-pointer shadow-lg group touch-manipulation"
              >
                {isPlaying && (
                  <div
                    className="absolute inset-0 rounded-full border-2 border-red-400 animate-ping opacity-40 pointer-events-none"
                    style={{ animationDuration: '2s' }}
                  />
                )}
                <img
                  src={getThumbCoverUrl(currentTrack.coverUrl, '150x150')}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => handleThumbFallbackError(e, currentTrack.coverUrl)}
                  className={`w-full h-full object-cover ${
                    isPlaying ? 'animate-[spin_6s_linear_infinite]' : ''
                  }`}
                />
                <div className="absolute inset-0 bg-black/25 group-hover:bg-black/45 flex items-center justify-center transition-colors">
                  <Disc className="w-5 h-5 text-white/85" />
                </div>
              </button>

              {/* Title + Artist + Desktop Seekbar */}
              <div className="flex-1 flex flex-col justify-center min-w-0">
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Open Now Playing"
                  className="relative text-left w-full cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowExplore(false);
                    setShowTracklist(false);
                    setShowNowPlaying(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setShowExplore(false);
                      setShowTracklist(false);
                      setShowNowPlaying(true);
                    }
                  }}
                  title="Open Now Playing"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="font-bold text-sm sm:text-base truncate text-white tracking-wide leading-tight">
                      {currentTrack.title}
                    </h3>
                  </div>
                  <p className="text-[11px] sm:text-xs text-white/75 truncate leading-snug">
                    <ArtistLinks
                      artist={currentTrack.artist}
                      artistRefs={currentTrack.artistRefs}
                      onAfterNavigate={() => {
                        setShowExplore(false);
                        setShowTracklist(false);
                      }}
                    />
                  </p>
                </div>

                {/* Desktop / Landscape inline seekbar */}
                <div className="hidden sm:flex [@media(max-height:500px)]:flex flex-col gap-0.5 mt-1">
                  <div className="relative w-full flex items-center h-3.5 cursor-pointer group">
                    <ScrubSeekSlider
                      progress={progress}
                      onScrubStart={handleScrubStart}
                      onScrubPreviewPct={setMiniScrubPreviewPct}
                      onSeekCommitPct={handleSeek}
                      onScrubEnd={handleScrubEnd}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 touch-manipulation"
                    />
                    <div className="w-full bg-black/25 h-1.5 rounded-full overflow-hidden relative pointer-events-none">
                      <div
                        className="bg-white/90 h-full rounded-full transition-all duration-150"
                        style={{ width: `${miniScrubPreviewPct ?? progress}%` }}
                      />
                    </div>
                    <div
                      className="absolute w-3 h-3 bg-white rounded-full shadow-md pointer-events-none transition-transform group-hover:scale-125"
                      style={{ left: `calc(${miniScrubPreviewPct ?? progress}% - 6px)` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-white/70 select-none">
                    <span>
                      {formatTime(
                        miniScrubPreviewPct !== null && duration > 0
                          ? (miniScrubPreviewPct / 100) * duration
                          : currentTime
                      )}{' '}
                      / {displayedDuration}
                    </span>
                    {sleepTimerDisplay && (
                      <span className="text-amber-300">Sleep {sleepTimerDisplay}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Mobile-only Lyrics + Quick Playlist Buttons on top right */}
              <div className="sm:hidden [@media(max-height:500px)]:hidden flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  aria-label="Add current track to queue"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!currentTrack || currentTrack.id === 'placeholder') return;
                    setCustomQueue((prev) =>
                      prev.some((t) => t.id === currentTrack.id) ? prev : [...prev, currentTrack]
                    );
                    setBgStatusBanner(`Added "${currentTrack.title}" to My Queue`);
                  }}
                  className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer touch-manipulation"
                  title="Add to Queue"
                >
                  <ListPlus className="w-4 h-4" />
                </button>
                {renderBarDownloadButton('capsule')}
              </div>
            </div>

            {/* Mobile Portrait Seekbar Row */}
            <div className="sm:hidden [@media(max-height:500px)]:hidden flex items-center gap-2.5 px-1">
              <span className="text-[10px] font-mono text-white/75 tabular-nums shrink-0">
                {formatTime(
                  miniScrubPreviewPct !== null && duration > 0
                    ? (miniScrubPreviewPct / 100) * duration
                    : currentTime
                )}
              </span>
              <div className="relative flex-1 flex items-center h-5 cursor-pointer group">
                <ScrubSeekSlider
                  progress={progress}
                  onScrubStart={handleScrubStart}
                  onScrubPreviewPct={setMiniScrubPreviewPct}
                  onSeekCommitPct={handleSeek}
                  onScrubEnd={handleScrubEnd}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 touch-none"
                />
                <div className="w-full bg-black/30 h-1.5 rounded-full overflow-hidden relative pointer-events-none">
                  <div
                    className="bg-white/95 h-full rounded-full transition-all duration-150"
                    style={{ width: `${miniScrubPreviewPct ?? progress}%` }}
                  />
                </div>
                <div
                  className="absolute w-3.5 h-3.5 bg-white rounded-full shadow-md pointer-events-none"
                  style={{ left: `calc(${miniScrubPreviewPct ?? progress}% - 7px)` }}
                />
              </div>
              <span className="text-[10px] font-mono text-white/75 tabular-nums shrink-0">
                {displayedDuration}
              </span>
            </div>

            {/* Controls Row */}
            <div className="flex items-center justify-between sm:justify-end [@media(max-height:500px)]:justify-end gap-0.5 sm:gap-1 flex-shrink-0 px-1 sm:px-0">
              {/* Shuffle */}
              <button
                type="button"
                aria-label={isShuffle ? 'Shuffle: On' : 'Shuffle: Off'}
                aria-pressed={isShuffle}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsShuffle(!isShuffle);
                }}
                className={`sm:order-4 p-2 rounded-full transition-all active:scale-90 flex items-center justify-center cursor-pointer touch-manipulation ${
                  isShuffle
                    ? 'bg-white/25 text-white ring-1 ring-white/35'
                    : 'text-white/50 hover:text-white hover:bg-white/10'
                }`}
                title={isShuffle ? 'Shuffle: On' : 'Shuffle: Off'}
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label="Previous song"
                onClick={handlePrev}
                className="sm:order-1 p-2 rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-transform active:scale-90 flex items-center justify-center cursor-pointer touch-manipulation"
                title="Previous Song"
              >
                <SkipBack className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
              </button>

              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={handlePlayPause}
                className="sm:order-2 w-10 h-10 sm:w-11 sm:h-11 [@media(max-height:500px)]:w-9 [@media(max-height:500px)]:h-9 rounded-full bg-white text-black flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-transform shrink-0 cursor-pointer touch-manipulation"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isBuffering && isPlaying ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                aria-label="Next song"
                onClick={handleNext}
                className="sm:order-3 p-2 rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-transform active:scale-90 flex items-center justify-center cursor-pointer touch-manipulation"
                title="Next Song"
              >
                <SkipForward className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
              </button>

              {/* Repeat Mode */}
              <button
                type="button"
                aria-label={`Repeat: ${repeatMode}`}
                onClick={handleCycleRepeat}
                className={`sm:order-5 p-2 rounded-full transition-all active:scale-90 flex items-center justify-center cursor-pointer touch-manipulation ${
                  repeatMode !== 'off'
                    ? 'bg-white/20 text-white'
                    : 'text-white/50 hover:text-white hover:bg-white/10'
                }`}
                title={`Repeat: ${repeatMode}`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>

              {/* Sleep Timer Button */}
              <button
                type="button"
                aria-label="Sleep timer"
                aria-expanded={showSleepMenu}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowEqMenu(false);
                  setShowSleepMenu((prev) => !prev);
                }}
                className={`sm:order-7 p-2 rounded-full transition-all active:scale-90 flex items-center gap-1 cursor-pointer touch-manipulation ${
                  sleepTimer
                    ? 'bg-amber-500/25 text-amber-300 ring-1 ring-amber-400/40'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
                title={sleepTimerDisplay ? `Sleep Timer: ${sleepTimerDisplay}` : 'Sleep Timer'}
              >
                <Timer className="w-4 h-4" />
                {sleepTimerDisplay && (
                  <span className="sm:hidden text-[10px] font-mono">{sleepTimerDisplay}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Spotify-Style Desktop Bottom Player Bar (72px, #000000) */}
      {isMusicPage && currentTrack.id !== 'placeholder' && (
        <div
          data-tm-bottom-bar="true"
          onClick={(e) => e.stopPropagation()}
          className="hidden lg:flex fixed bottom-0 inset-x-0 z-40 h-[72px] bg-black px-4 items-center justify-between gap-4 text-white"
        >
          {/* Left 30%: Square 56px Cover + Title/Artist + Like */}
          <div className="w-[30%] min-w-[180px] flex items-center gap-3">
            <button
              type="button"
              aria-label="Open Now Playing"
              onClick={() => setShowNowPlaying(true)}
              className="w-14 h-14 rounded overflow-hidden shrink-0 bg-[#1f1f1f] cursor-pointer hover:opacity-90 transition-opacity"
            >
              <img
                src={getThumbCoverUrl(currentTrack.coverUrl, '150x150')}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                onError={(e) => handleThumbFallbackError(e, currentTrack.coverUrl)}
                className="w-full h-full object-cover"
              />
            </button>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setShowNowPlaying(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setShowNowPlaying(true);
                }
              }}
              className="min-w-0 flex-1 overflow-hidden text-left cursor-pointer"
            >
              <MiniMarqueeText
                as="p"
                text={currentTrack.title}
                trackKey={`desktop-${currentTrack.id}-title`}
                isPlaying={isPlaying}
                alwaysScroll
                title={currentTrack.title}
                className="text-[13px] font-semibold text-white hover:underline"
              />
              <MiniMarqueeText
                as="p"
                text={currentTrack.artist}
                trackKey={`desktop-${currentTrack.id}-artist`}
                isPlaying={isPlaying}
                alwaysScroll
                title={currentTrack.artist}
                className="text-[11px] text-[#b3b3b3] mt-0.5"
              >
                <ArtistLinks
                  artist={currentTrack.artist}
                  artistRefs={currentTrack.artistRefs}
                />
              </MiniMarqueeText>
            </div>
            <div className="relative group/likebtn shrink-0">
              <button
                type="button"
                aria-label={likedSongs.some((t) => t.id === currentTrack.id) ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                onClick={() => toggleLikeTrack(currentTrack)}
                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-[color,transform,background-color,border-color] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] hover:scale-[1.04] active:scale-95 ${
                  likedSongs.some((t) => t.id === currentTrack.id)
                    ? 'bg-[#1ed760] text-black'
                    : 'border-[1.75px] border-[#b3b3b3] text-[#b3b3b3] hover:text-white hover:border-white'
                }`}
              >
                {likedSongs.some((t) => t.id === currentTrack.id) ? (
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                ) : (
                  <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
                )}
              </button>
              <span
                role="tooltip"
                className="pointer-events-none opacity-0 group-hover/likebtn:opacity-100 transition-opacity duration-200 absolute -top-9 left-1/2 -translate-x-1/2 z-50 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10"
              >
                {likedSongs.some((t) => t.id === currentTrack.id) ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
              </span>
            </div>
          </div>

          {/* Center Controls + max-w-[722px] Seekbar */}
          <div className="w-full max-w-[722px] flex-1 flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-4">
              <button
                type="button"
                aria-label={isShuffle ? 'Shuffle: On' : 'Shuffle: Off'}
                onClick={() => setIsShuffle(!isShuffle)}
                className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                  isShuffle ? 'text-[#1ed760]' : 'text-[#b3b3b3] hover:text-white'
                }`}
                title="Shuffle"
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Previous song"
                onClick={handlePrev}
                className="p-1.5 text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
                title="Previous"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={handlePlayPause}
                className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isBuffering && isPlaying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                aria-label="Next song"
                onClick={handleNext}
                className="p-1.5 text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
                title="Next"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                aria-label={`Repeat: ${repeatMode}`}
                onClick={handleCycleRepeat}
                className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                  repeatMode !== 'off' ? 'text-[#1ed760]' : 'text-[#b3b3b3] hover:text-white'
                }`}
                title={`Repeat: ${repeatMode}`}
              >
                {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
            </div>
            <div className="w-full flex items-center gap-2">
              <span className="text-[11px] text-[#b3b3b3] tabular-nums w-9 text-right">
                {formatTime(
                  miniScrubPreviewPct !== null && duration > 0
                    ? (miniScrubPreviewPct / 100) * duration
                    : currentTime
                )}
              </span>
              <div className="relative flex-1 flex items-center h-3 group cursor-pointer">
                <ScrubSeekSlider
                  progress={progress}
                  onScrubStart={handleScrubStart}
                  onScrubPreviewPct={setMiniScrubPreviewPct}
                  onSeekCommitPct={handleSeek}
                  onScrubEnd={handleScrubEnd}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <div className="w-full h-1 bg-white/20 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white group-hover:bg-[#1ed760] rounded-full transition-colors"
                    style={{ width: `${miniScrubPreviewPct ?? progress}%` }}
                  />
                </div>
                <span
                  aria-hidden="true"
                  className="pointer-events-none w-3 h-3 rounded-full bg-white shadow-md opacity-0 group-hover:opacity-100 transition-opacity -translate-x-1/2 absolute top-1/2 -translate-y-1/2"
                  style={{ left: `${Math.max(0, Math.min(100, miniScrubPreviewPct ?? progress))}%` }}
                />
              </div>
              <span className="text-[11px] text-[#b3b3b3] tabular-nums w-9">
                {displayedDuration}
              </span>
            </div>
          </div>

          {/* Right 30%: Queue, Sleep Timer, Download, Volume, PiP, Fullscreen */}
          <div className="w-[30%] min-w-[180px] flex items-center justify-end gap-2">
            <button
              type="button"
              aria-label="Toggle queue"
              onClick={() => {
                if (isMusicPage) {
                  setShowSpotifyQueue((prev) => !prev);
                } else {
                  setShowTracklist((prev) => !prev);
                }
              }}
              className={`p-2 rounded-full cursor-pointer transition-colors ${
                (isMusicPage ? showSpotifyQueue : showTracklist)
                  ? 'text-[#1ed760]'
                  : 'text-[#b3b3b3] hover:text-white'
              }`}
              title="Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Sleep timer"
              onClick={() => {
                if (isMusicPage) {
                  setShowSleepSheet((prev) => !prev);
                } else {
                  setShowSleepMenu((prev) => !prev);
                }
              }}
              className={`p-2 rounded-full cursor-pointer transition-colors ${
                sleepTimer ? 'text-[#1ed760]' : 'text-[#b3b3b3] hover:text-white'
              }`}
              title={sleepTimerDisplay ? `Sleep Timer: ${sleepTimerDisplay}` : 'Sleep Timer'}
            >
              <Timer className="w-4 h-4" />
            </button>
            {renderBarDownloadButton('desktop')}

            {/* Spotify-Style Mute + Volume Slider */}
            <div className="flex items-center gap-1.5 group">
              <button
                type="button"
                aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                onClick={() => applyVolume(volume || 0.7, !isMuted)}
                className="p-1.5 text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
                title={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <div className="relative w-[93px] h-3 flex items-center cursor-pointer">
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.02}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    applyVolume(v, v === 0);
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <div className="w-full h-1 bg-white/20 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white group-hover:bg-[#1ed760] rounded-full transition-colors"
                    style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                  />
                </div>
                <span
                  aria-hidden="true"
                  className="pointer-events-none w-2.5 h-2.5 rounded-full bg-white shadow opacity-0 group-hover:opacity-100 transition-opacity -translate-x-1/2 absolute top-1/2 -translate-y-1/2"
                  style={{ left: `${(isMuted ? 0 : volume) * 100}%` }}
                />
              </div>
            </div>

            {isDocPipSupported && (
              <button
                type="button"
                aria-label={pipContainer ? 'Close Miniplayer' : 'Open Miniplayer'}
                onClick={toggleDocumentMiniPlayer}
                className={`p-2 rounded-full cursor-pointer transition-colors ${
                  pipContainer ? 'text-[#1ed760]' : 'text-[#b3b3b3] hover:text-white'
                }`}
                title="Miniplayer (stays on top when switching tabs)"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              aria-label="Open full-screen player"
              onClick={() => setShowNowPlaying(true)}
              className="p-2 rounded-full text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
              title="Full-Screen Now Playing"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Spotify-Style Mobile Mini-Player Bar + Slide-Up "Recommended for you" Auto Banner (Pic 3) */}
      {isMusicPage && currentTrack.id !== 'placeholder' && (
          <>
          <div
            data-tm-reco-banner="true"
            aria-hidden={!showRecoBanner}
            className="lg:hidden fixed left-[max(0.5rem,var(--tm-safe-left))] right-[max(0.5rem,var(--tm-safe-right))] bottom-[calc(var(--tm-mini-bottom)+var(--tm-mini-h)-4px)] z-[39] pointer-events-none overflow-hidden"
          >
            <div
              style={{
                backgroundColor: darkMiniPlayerBg,
                transform: showRecoBanner ? 'translate3d(0, 0, 0)' : 'translate3d(0, 105%, 0)',
              }}
              className="w-full px-3 pt-1.5 pb-2 rounded-t-md border-t border-x border-white/10 text-[11px] font-medium text-white/95 shadow-[0_-6px_16px_rgba(0,0,0,0.45)] transition-transform duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform flex items-center justify-between"
            >
              <span className="truncate">Recommended for you</span>
            </div>
          </div>
          <div
            data-tm-mini-player="true"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
            const touch = e.touches[0];
            if (!touch) return;
            miniSwipeRef.current = {
              startX: touch.clientX,
              startY: touch.clientY,
              lastX: touch.clientX,
              swiped: false,
            };
          }}
          onTouchMove={(e) => {
            const state = miniSwipeRef.current;
            const touch = e.touches[0];
            if (!state || !touch) return;
            state.lastX = touch.clientX;
            const dx = touch.clientX - state.startX;
            const dy = touch.clientY - state.startY;
            if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
              state.swiped = true;
              setMiniSwipeOffset(Math.max(-72, Math.min(72, dx * 0.45)));
            }
          }}
          onTouchEnd={() => {
            const state = miniSwipeRef.current;
            setMiniSwipeOffset(0);
            if (!state) return;
            const dx = state.lastX - state.startX;
            if (state.swiped && Math.abs(dx) >= 45) {
              lastMiniSwipeAtRef.current = Date.now();
              if (dx < 0) {
                handleNext();
              } else {
                handlePrev();
              }
            }
            miniSwipeRef.current = null;
          }}
          onTouchCancel={() => {
            setMiniSwipeOffset(0);
            miniSwipeRef.current = null;
          }}
          style={{ backgroundColor: darkMiniPlayerBg }}
          className="lg:hidden fixed left-[max(0.5rem,var(--tm-safe-left))] right-[max(0.5rem,var(--tm-safe-right))] bottom-[var(--tm-mini-bottom)] z-40 h-[var(--tm-mini-h)] rounded-md bg-[#181818] opacity-100 px-2.5 flex items-center gap-2 shadow-[0_6px_18px_rgba(0,0,0,0.78)] overflow-hidden text-white touch-pan-y transition-colors duration-500"
        >
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (Date.now() - lastMiniSwipeAtRef.current < 300) return;
              setShowNowPlaying(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setShowNowPlaying(true);
              }
            }}
            className="flex items-center gap-2.5 flex-1 min-w-0 h-full text-left cursor-pointer"
          >
            <img
              src={getThumbCoverUrl(currentTrack.coverUrl, '150x150')}
              alt={currentTrack.title}
              referrerPolicy="no-referrer"
              onError={(e) => handleThumbFallbackError(e, currentTrack.coverUrl)}
              className="w-10 h-10 rounded-md object-cover shrink-0 bg-[#1f1f1f]"
            />
            <div className="min-w-0 flex-1 overflow-hidden [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]">
              <div
                className="min-w-0 w-full"
                style={{
                  transform: miniSwipeOffset ? `translateX(${miniSwipeOffset}px)` : 'translateX(0px)',
                  opacity: miniSwipeOffset ? Math.max(0.35, 1 - Math.abs(miniSwipeOffset) / 95) : 1,
                  transition: miniSwipeOffset ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
                }}
              >
                <MiniMarqueeText
                  text={audioOutput.isExternal ? `${currentTrack.title} \u2022 ${currentTrack.artist}` : currentTrack.title}
                  trackKey={`${currentTrack.id}-title`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  className="text-[13px] font-bold text-white leading-tight"
                />
                {audioOutput.isExternal ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('light');
                      setShowAudioOutputSheet(true);
                    }}
                    className="flex items-center gap-1 text-[11px] font-medium text-[#1ed760] leading-tight mt-0.5 truncate max-w-full cursor-pointer"
                  >
                    {audioOutput.type === 'bluetooth' ? (
                      <Bluetooth className="w-3 h-3 shrink-0" />
                    ) : (
                      <Headphones className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">{audioOutput.name}</span>
                  </button>
                ) : (
                  <MiniMarqueeText
                    text={currentTrack.artist}
                    trackKey={`${currentTrack.id}-artist`}
                    isPlaying={isPlaying}
                    alwaysScroll
                    className="text-[11px] text-[#B3B3B3] leading-tight mt-0.5"
                  >
                    <ArtistLinks
                      artist={currentTrack.artist}
                      artistRefs={currentTrack.artistRefs}
                    />
                  </MiniMarqueeText>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label={audioOutput.isExternal ? `Playing on ${audioOutput.name}` : 'Connect to a device'}
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              setShowAudioOutputSheet(true);
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer touch-manipulation text-white/85 hover:bg-white/10"
          >
            <AudioOutputIcon device={audioOutput} className="w-5 h-5" />
          </button>

          <button
            type="button"
            aria-label={likedSongs.some((t) => t.id === currentTrack.id) ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
            onClick={() => toggleLikeTrack(currentTrack)}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer touch-manipulation active:scale-95 transition-transform ${
              likedSongs.some((t) => t.id === currentTrack.id)
                ? 'bg-[#1ed760] text-black'
                : 'border border-white/75 text-white'
            }`}
          >
            {likedSongs.some((t) => t.id === currentTrack.id) ? (
              <Check className="w-4 h-4 stroke-[3]" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={handlePlayPause}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 cursor-pointer touch-manipulation hover:bg-white/10"
          >
            {isBuffering && isPlaying ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current" />
            )}
          </button>

          {/* Thin 2px bottom progress bar inset cleanly like Spotify mobile */}
          <div className="absolute bottom-0 inset-x-2.5 h-[2px] rounded-full bg-white/25 overflow-hidden pointer-events-none">
            <div className="h-full bg-white rounded-full transition-all duration-150" style={{ width: `${progress}%` }} />
          </div>
          </div>
          </>
      )}

      {/* Synced Lyrics Modal */}
      {showLyrics && (
        <Suspense fallback={null}>
          <LyricsModal
            isOpen={showLyrics}
            onClose={() => setShowLyrics(false)}
            title={currentTrack.title}
            artist={currentTrack.artist}
            currentTime={currentTime}
            onSeekTo={handleSeekSeconds}
          />
        </Suspense>
      )}

      {/* Mobile Lock-Screen / Background Playback Info Modal */}
      {showBgInfo && (
        <div
          onClick={() => setShowBgInfo(false)}
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-950/95 border border-white/15 rounded-2xl p-4 sm:p-5 max-w-md w-full shadow-2xl text-slate-200 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Sun className="w-4 h-4 text-amber-400" />
                Background & Screen Lock Playback
              </h3>
              <button
                type="button"
                aria-label="Close background info"
                onClick={() => setShowBgInfo(false)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2 leading-relaxed text-slate-300">
              <p>
                <strong className="text-emerald-300">1. True Lock-Screen &amp; Minimize Play (BG MP3 Tab):</strong>{' '}
                Open the <span className="text-emerald-300 font-semibold">BG MP3</span> tab or toggle{' '}
                <span className="text-emerald-300 font-semibold">BG On</span> inside{' '}
                <span className="text-white font-semibold">x@li</span> to stream via native HTML5 Audio
                (`/api/music/stream`) — keeps playing non-stop when minimized or phone locked!
              </p>
              <p>
                <strong className="text-white">2. Road Trip Awake Mode:</strong> Keep{' '}
                <span className="text-amber-300 font-semibold">Awake</span> ON during full YouTube
                playback so your screen won&apos;t auto-sleep ({wakeLockActive ? 'currently active' : 'activates when playing'}).
              </p>
              <p>
                <strong className="text-white">3. Lock-Screen Media Controls:</strong> Title, artist,
                cover art, Play/Pause, and Next/Prev controls appear on your lock screen &amp; Bluetooth
                devices via Media Session.
              </p>
            </div>
          </div>
        </div>
      )}
      {/* Android APK: Persistent Data Saver & One-Tap Unrestricted Battery Guards */}
      {showDataSaverBanner && (
        <div
          className={`fixed ${
            isMusicPage
              ? showBatteryPrompt
                ? 'bottom-[calc(var(--tm-mini-bottom)+var(--tm-mini-h)+78px)] lg:bottom-[152px]'
                : 'bottom-[calc(var(--tm-mini-bottom)+var(--tm-mini-h)+10px)] lg:bottom-[86px]'
              : showBatteryPrompt
              ? 'bottom-[calc(var(--tm-safe-bottom)+148px)]'
              : 'bottom-[calc(var(--tm-safe-bottom)+80px)]'
          } left-1/2 -translate-x-1/2 z-[116] w-[92vw] max-w-md bg-[#2a1515] border border-amber-400/50 rounded-xl px-3.5 py-2.5 shadow-2xl flex items-center justify-between gap-2.5 text-white`}
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-amber-300 truncate">
              Data Saver ON — background playback ke liye disable karein.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openDataSaverSettings()}
            className="px-3 py-1 rounded-full bg-amber-400 text-black text-xs font-bold shrink-0 cursor-pointer"
          >
            Fix
          </button>
          <button
            type="button"
            aria-label="Dismiss data saver warning"
            onClick={() => setShowDataSaverBanner(false)}
            className="p-1 text-white/70 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Android APK: One-Tap Unrestricted Battery Prompt */}
      {showBatteryPrompt && (
        <div
          className={`fixed ${
            isMusicPage
              ? 'bottom-[calc(var(--tm-mini-bottom)+var(--tm-mini-h)+10px)] lg:bottom-[86px]'
              : 'bottom-[calc(var(--tm-safe-bottom)+80px)]'
          } left-1/2 -translate-x-1/2 z-[115] w-[92vw] max-w-md bg-[#181818] border border-[#1ed760]/40 rounded-xl px-3.5 py-2.5 shadow-2xl flex items-center justify-between gap-2.5 text-white`}
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#1ed760] truncate">
              Lock-Screen Playback Guard
            </p>
            <p className="text-[11px] text-[#d4d4d4] leading-snug">
              Tap Allow for Unrestricted Battery so music plays non-stop when locked.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              requestUnrestrictedBattery();
            }}
            className="px-3 py-1.5 rounded-full bg-[#1ed760] text-black text-xs font-bold shrink-0 cursor-pointer"
          >
            Allow
          </button>
          <button
            type="button"
            aria-label="Dismiss battery prompt"
            onClick={() => setShowBatteryPrompt(false)}
            className="p-1 text-[#a3a3a3] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Desktop-Only Floating Liked Songs Toast (suppressed on Mobile / Android APK so only "Saved in" sheet slides up) */}
      {likeToast && !isNativeCapacitor() && (
        <div
          key={likeToast.nonce}
          role="status"
          aria-live="polite"
          data-tm-like-toast="true"
          className="hidden md:flex fixed left-1/2 -translate-x-1/2 z-[260] items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-white text-black shadow-[0_12px_36px_rgba(0,0,0,0.65)] w-auto max-w-[94vw] bottom-[86px] animate-tm-toast-up"
        >
          <span
            className={`w-6 h-6 rounded flex items-center justify-center shrink-0 ${
              likeToast.added
                ? 'bg-gradient-to-br from-[#450af5] to-[#8e8ee5] text-white'
                : 'bg-neutral-200 text-neutral-700'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${likeToast.added ? 'fill-current' : ''}`} />
          </span>
          <span className="text-[13px] font-semibold text-black whitespace-nowrap truncate flex-1 min-w-0">
            {likeToast.message || (likeToast.added ? 'Added to Liked Songs.' : 'Removed from Liked Songs.')}
          </span>
          {!likeToast.message && likeToast.added && !savePickerTrack && (
            <button
              type="button"
              onClick={() => {
                const target = likeToast.track;
                triggerHaptic('light');
                if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
                setLikeToast(null);
                setSavePickerTrack(target);
              }}
              className="text-[13px] font-bold text-[#15803d] hover:text-[#166534] hover:underline cursor-pointer shrink-0 pl-0.5"
            >
              Change
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const target = likeToast.track;
              const customUndo = likeToast.onUndo;
              triggerHaptic('light');
              if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
              setLikeToast(null);
              if (customUndo) {
                customUndo();
              } else {
                toggleLikeTrack(target, true);
              }
            }}
            className="text-[13px] font-bold text-black/80 hover:text-black hover:underline cursor-pointer shrink-0 pl-0.5"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => {
              if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
              setLikeToast(null);
            }}
            className="w-6 h-6 -mr-1 rounded-full flex items-center justify-center text-black/60 hover:text-black hover:bg-black/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5 stroke-[2.5]" />
          </button>
        </div>
      )}

      {Boolean(savePickerTrack) && (
        <Suspense fallback={null}>
          <SaveToPlaylistModal
            track={savePickerTrack}
            isOpen={Boolean(savePickerTrack)}
            onClose={() => setSavePickerTrack(null)}
            user={user}
            likedSongs={likedSongs}
            onLikedChange={setLikedSongs}
            onRequireAuth={onRequireAuth}
            onShowToast={(msg, trk, added, onUndo) => {
              if (!trk) return;
              const isMobileOrNative =
                isNativeCapacitor() || (typeof window !== 'undefined' && window.innerWidth < 768);
              if (isMobileOrNative) return;
              if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
              setLikeToast({
                track: trk,
                added: Boolean(added),
                message: msg || undefined,
                onUndo,
                nonce: Date.now(),
              });
              likeToastTimerRef.current = window.setTimeout(() => setLikeToast(null), 4200);
            }}
          />
        </Suspense>
      )}

      {showSpotifyQueue && (
        <Suspense fallback={null}>
          <QueueBottomSheet
            isOpen={showSpotifyQueue}
            onClose={() => setShowSpotifyQueue(false)}
            currentTrack={currentTrack}
            playlist={currentPlaylist}
            currentTrackIndex={currentTrackIndex}
            playlistName={currentPlaylistName}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            isShuffle={isShuffle}
            repeatMode={repeatMode}
            sleepTimerDisplay={sleepTimerDisplay}
            onTogglePlay={() => handlePlayPause()}
            onSelectTrack={(idx) => handleSelectTrack(idx)}
            onMoveTrack={handleMoveQueueTrack}
            onToggleShuffle={() => setIsShuffle((p) => !p)}
            onOpenSleepTimer={() => setShowSleepSheet(true)}
          />
        </Suspense>
      )}

      {showAudioOutputSheet && (
        <Suspense fallback={null}>
          <AudioOutputSheet
            isOpen={showAudioOutputSheet}
            onClose={() => setShowAudioOutputSheet(false)}
            device={audioOutput}
            currentTrack={currentTrack}
            eqPresetLabel={EQ_PRESETS[eqPreset]?.label}
            volume={volume}
            isMuted={isMuted}
            onChangeVolume={(val) => applyVolume(val, val <= 0)}
            onToggleMute={() => applyVolume(volume > 0 ? volume : 1, !isMuted)}
          />
        </Suspense>
      )}

      {showSleepSheet && (
        <Suspense fallback={null}>
          <SleepTimerSheet
            isOpen={showSleepSheet}
            onClose={() => setShowSleepSheet(false)}
            sleepTimerDisplay={sleepTimerDisplay}
            onSelectTimer={(mins) => startSleepTimer(mins)}
          />
        </Suspense>
      )}

      {showNowPlaying && (
        <Suspense fallback={null}>
          <NowPlayingModal
        isOpen={showNowPlaying}
        onClose={() => setShowNowPlaying(false)}
        track={currentTrack}
        prevTrack={(() => {
          const hist = playHistoryRef.current;
          if (hist.length > 0) {
            const candidate = currentPlaylist[hist[hist.length - 1]];
            if (candidate && candidate.id !== 'placeholder' && candidate.id !== currentTrack.id) {
              return candidate;
            }
          }
          if (currentPlaylist.length > 1) {
            const pIdx = (currentTrackIndex - 1 + currentPlaylist.length) % currentPlaylist.length;
            const candidate = currentPlaylist[pIdx];
            if (candidate && candidate.id !== 'placeholder' && candidate.id !== currentTrack.id) {
              return candidate;
            }
          }
          return null;
        })()}
        nextTrack={(() => {
          if (currentPlaylist.length <= 1) return null;
          const planned = plannedNextIdxRef.current;
          if (
            isShuffle &&
            typeof planned === 'number' &&
            planned >= 0 &&
            planned < currentPlaylist.length &&
            planned !== currentTrackIndex
          ) {
            const candidate = currentPlaylist[planned];
            if (candidate && candidate.id !== 'placeholder' && candidate.id !== currentTrack.id) {
              return candidate;
            }
          }
          const nIdx = (currentTrackIndex + 1) % currentPlaylist.length;
          const candidate = currentPlaylist[nIdx];
          if (candidate && candidate.id !== 'placeholder' && candidate.id !== currentTrack.id) {
            return candidate;
          }
          return null;
        })()}
        user={user}
        onRequireAuth={onRequireAuth}
        onPlayTracks={(tracks, index, label) => handlePlaylistSwitch(label, tracks, index)}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        currentTime={currentTime}
        duration={duration}
        progress={progress}
        isShuffle={isShuffle}
        repeatMode={repeatMode}
        playbackSpeed={playbackSpeed}
        crossfadeEnabled={crossfadeEnabled}
        eqPreset={eqPreset}
        sleepTimerDisplay={sleepTimerDisplay}
        isLiked={likedSongs.some((t) => t.id === currentTrack.id)}
        equalizer={equalizerRef.current}
        onTogglePlay={() => handlePlayPause()}
        onNext={() => handleNext()}
        onPrev={() => handlePrev()}
        onSeekPct={handleSeek}
        onScrubStart={handleScrubStart}
        onScrubEnd={handleScrubEnd}
        onSeekSeconds={handleSeekSeconds}
        onToggleShuffle={() => setIsShuffle((p) => !p)}
        onCycleRepeat={() => handleCycleRepeat()}
        onChangeSpeed={(spd) => {
          setPlaybackSpeed(spd);
          if (nativeAudioRef.current) nativeAudioRef.current.playbackRate = spd;
        }}
        onToggleCrossfade={() => setCrossfadeEnabled((p) => !p)}
        onChangeEq={handleSelectEq}
        onSetSleepTimer={(mins) => startSleepTimer(mins)}
        onToggleLike={toggleLikeTrack}
        onOpenQueue={() => {
          const list = currentPlaylistRef.current || [];
          const idx = currentTrackIndexRef.current;
          const active = activeAudioOverride || list[idx];
          if (list.length - idx <= 3 && active?.track_id) {
            void fetchAndAppendRecommendations(active, 10);
          }
          setShowSpotifyQueue(true);
        }}
        onOpenSleepTimer={() => setShowSleepSheet(true)}
        audioOutput={audioOutput}
        onOpenAudioOutput={() => setShowAudioOutputSheet(true)}
          />
        </Suspense>
      )}
      {pipContainer &&
        currentTrack.id !== 'placeholder' &&
        createPortal(
          <div className={`tm-pip-shell ${isPlaying ? '' : 'is-paused'}`}>
            <div className="tm-pip-stage">
              <img
                src={currentTrack.coverUrl || '/pwa-512x512.png'}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/pwa-512x512.png';
                }}
                className="tm-pip-art"
              />
              <div className="tm-pip-overlay">
                <div className="tm-pip-spacer" />

                <div className="tm-pip-controls">
                  <button
                    type="button"
                    aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                    onClick={() => applyVolume(volume || 0.7, !isMuted)}
                    className="tm-pip-btn"
                    title={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                  >
                    {isMuted || volume === 0 ? <VolumeX /> : <Volume2 />}
                  </button>

                  <button
                    type="button"
                    aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
                    onClick={() => setIsShuffle((prev) => !prev)}
                    className={`tm-pip-btn ${isShuffle ? 'is-active' : ''}`}
                    title={isShuffle ? 'Shuffle On' : 'Shuffle Off'}
                  >
                    <Shuffle />
                    {isShuffle && <span className="tm-pip-active-dot" />}
                  </button>

                  <button
                    type="button"
                    aria-label="Previous song"
                    onClick={() => void handlePrev()}
                    className="tm-pip-btn"
                    title="Previous"
                  >
                    <SkipBack style={{ fill: 'currentColor' }} />
                  </button>

                  <button
                    type="button"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    onClick={() => handlePlayPause()}
                    className="tm-pip-btn tm-pip-play"
                    title={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? (
                      <Pause style={{ fill: 'currentColor' }} />
                    ) : (
                      <Play style={{ fill: 'currentColor', marginLeft: '2px' }} />
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="Next song"
                    onClick={() => void handleNext()}
                    className="tm-pip-btn"
                    title="Next"
                  >
                    <SkipForward style={{ fill: 'currentColor' }} />
                  </button>

                  <button
                    type="button"
                    aria-label={`Repeat: ${repeatMode}`}
                    onClick={() => handleCycleRepeat()}
                    className={`tm-pip-btn ${repeatMode !== 'off' ? 'is-active' : ''}`}
                    title={`Repeat: ${repeatMode}`}
                  >
                    {repeatMode === 'one' ? <Repeat1 /> : <Repeat />}
                    {repeatMode !== 'off' && <span className="tm-pip-active-dot" />}
                  </button>

                  <button
                    type="button"
                    aria-label="Return to full player"
                    onClick={() => {
                      closeDocumentMiniPlayer();
                      try {
                        window.focus();
                      } catch {
                        // Ignore focus error
                      }
                    }}
                    className="tm-pip-btn"
                    title="Back to full player"
                  >
                    <Maximize2 />
                  </button>
                </div>

                <div className="tm-pip-seek-block">
                  <div className="tm-pip-times">
                    <span>{formatTime(currentTime || 0)}</span>
                    <span>{formatTime(duration || 0)}</span>
                  </div>
                  <div
                    className="tm-pip-progress-wrap"
                    onMouseMove={(ev) => {
                      const rect = ev.currentTarget.getBoundingClientRect();
                      if (!rect.width) return;
                      const pct = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
                      setPipHoverPct(pct);
                    }}
                    onMouseLeave={() => setPipHoverPct(null)}
                    onClick={(ev) => {
                      const rect = ev.currentTarget.getBoundingClientRect();
                      if (!rect.width || !durationRef.current || !Number.isFinite(durationRef.current)) return;
                      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                      handleSeekSeconds(ratio * durationRef.current);
                    }}
                  >
                    {pipHoverPct !== null && Number.isFinite(duration) && duration > 0 && (
                      <div
                        className="tm-pip-hover-tip"
                        style={{ left: `${Math.max(8, Math.min(92, pipHoverPct))}%` }}
                      >
                        {formatTime((pipHoverPct / 100) * duration)}
                      </div>
                    )}
                    <div className="tm-pip-progress-track">
                      <div
                        className="tm-pip-progress-fill"
                        style={{ width: `${Math.max(0, Math.min(100, progress || 0))}%` }}
                      >
                        <span className="tm-pip-thumb" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="tm-pip-footer">
              <div className="tm-pip-meta">
                <MiniMarqueeText
                  text={currentTrack.title}
                  trackKey={`pip-${currentTrack.id}-title`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  className="tm-pip-title"
                />
                <MiniMarqueeText
                  text={currentTrack.artist}
                  trackKey={`pip-${currentTrack.id}-artist`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  className="tm-pip-artist"
                />
              </div>
              <button
                type="button"
                aria-label={
                  likedSongs.some((t) => t.id === currentTrack.id)
                    ? 'Remove from Liked Songs'
                    : 'Save to Liked Songs'
                }
                onClick={() => toggleLikeTrack(currentTrack)}
                className={`tm-pip-like ${
                  likedSongs.some((t) => t.id === currentTrack.id) ? 'is-liked' : ''
                }`}
                title={
                  likedSongs.some((t) => t.id === currentTrack.id)
                    ? 'Saved in Liked Songs'
                    : 'Save to Liked Songs'
                }
              >
                {likedSongs.some((t) => t.id === currentTrack.id) ? (
                  <Check style={{ strokeWidth: 3 }} />
                ) : (
                  <Plus />
                )}
              </button>
            </div>
          </div>,
          pipContainer
        )}
    </>
  );
};
