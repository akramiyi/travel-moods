import React, { useState, useEffect, useRef, useCallback } from 'react';
import { TRACK_LIST } from '../data/cyberData';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Disc,
  ListMusic,
  X,
  Shuffle,
  Timer,
  Minimize2,
  Maximize2,
  Sparkles,
  Eye,
  Sun,
  Loader2,
  Info,
} from 'lucide-react';
import { retroAudio } from '../utils/audio';
import {
  createSilentAudioUrl,
  updateMediaSessionMetadata,
  updateMediaSessionPlaybackState,
  updateMediaSessionPosition,
  registerMediaSessionHandlers,
} from '../utils/backgroundAudio';
import { xaliPlaylist } from '../data/xaliPlaylist';
import { MoodMixSelector } from './MoodMixSelector';
import { Track } from '../types';

const xaliTracks: Track[] = xaliPlaylist.map((t: any, idx: number) => ({
  id: `xali-${idx}`,
  youtubeId: t.id,
  title: t.title,
  artist: t.artist,
  album: 'x@li Playlist',
  year: '2026',
  duration: '0:00',
  coverUrl: `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`,
  lyricsSnippet: '',
}));

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
  }
}

const AuroraBackground = () => (
  <div className="fixed inset-0 overflow-hidden pointer-events-none z-[-1]">
    <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-red-900/10 blur-[100px] animate-aurora" />
    <div
      className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-purple-900/10 blur-[120px] animate-aurora"
      style={{ animationDelay: '-5s' }}
    />
    <div
      className="absolute top-[40%] left-[30%] w-[30%] h-[30%] rounded-full bg-indigo-900/10 blur-[90px] animate-aurora"
      style={{ animationDelay: '-10s' }}
    />
  </div>
);

const MagicDust = ({ isPlaying }: { isPlaying: boolean }) => {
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
};

interface MusicPlayerProps {
  onTrackChange?: (index: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  onSongEnded?: () => void;
  onDrawerOpenChange?: (isOpen: boolean) => void;
  isContainMode?: boolean;
  onToggleFitMode?: () => void;
  isZenMode?: boolean;
  onToggleZenMode?: () => void;
}

const SLEEP_OPTIONS = [0, 15, 30, 45, 60];

export const MusicPlayer: React.FC<MusicPlayerProps> = ({
  onTrackChange,
  onPlayStateChange,
  onSongEnded,
  onDrawerOpenChange,
  isContainMode,
  onToggleFitMode,
  isZenMode,
  onToggleZenMode,
}) => {
  const [currentPlaylist, setCurrentPlaylist] = useState<Track[]>(TRACK_LIST);
  const [currentPlaylistName, setCurrentPlaylistName] = useState<'default' | 'xali' | string>('default');
  const [drawerTab, setDrawerTab] = useState<'default' | 'xali' | 'aimix'>('default');
  const [customMixTracks, setCustomMixTracks] = useState<Track[]>([]);
  const [customMixLabel, setCustomMixLabel] = useState<string>('');
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isShuffle, setIsShuffle] = useState(true);
  const [progress, setProgress] = useState(0);
  const [showTracklist, setShowTracklist] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Sleep Timer States
  const [sleepTimer, setSleepTimer] = useState<number | null>(null);
  const [sleepTimerDisplay, setSleepTimerDisplay] = useState('');
  const [showSleepMenu, setShowSleepMenu] = useState(false);

  // Background & Screen Wake Lock States
  const [keepScreenAwake, setKeepScreenAwake] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [showBgInfo, setShowBgInfo] = useState(false);

  const playerRef = useRef<any>(null);
  const nativeAudioRef = useRef<HTMLAudioElement | null>(null);
  const silentAudioRef = useRef<HTMLAudioElement | null>(null);
  const silentAudioUrlRef = useRef<string | null>(null);
  const wakeLockRef = useRef<any>(null);
  const activeTrackRowRef = useRef<HTMLDivElement | null>(null);

  const progressIntervalRef = useRef<number | null>(null);
  const sleepTimerIntervalRef = useRef<number | null>(null);
  const onStateChangeRef = useRef<any>(null);
  const onSongEndedRef = useRef<any>(onSongEnded);
  const onTrackChangeRef = useRef<any>(onTrackChange);
  const onPlayStateChangeRef = useRef<any>(onPlayStateChange);
  const currentTrackIndexRef = useRef(currentTrackIndex);
  const currentPlaylistRef = useRef(currentPlaylist);
  const isShuffleRef = useRef(isShuffle);
  const isPlayingRef = useRef(isPlaying);
  const userPausedRef = useRef(true);
  const pausedWhileHiddenRef = useRef(false);
  const trackSwitchTimeRef = useRef<number>(0);
  const handleKeyDownRef = useRef<any>(null);

  const currentTrack = currentPlaylist[currentTrackIndex] || currentPlaylist[0];
  const isNativeAudioTrack = Boolean(currentTrack?.audioUrl);

  useEffect(() => {
    currentTrackIndexRef.current = currentTrackIndex;
  }, [currentTrackIndex]);

  useEffect(() => {
    currentPlaylistRef.current = currentPlaylist;
  }, [currentPlaylist]);

  useEffect(() => {
    isShuffleRef.current = isShuffle;
  }, [isShuffle]);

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
      onDrawerOpenChange(showTracklist);
    }
  }, [showTracklist, onDrawerOpenChange]);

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

  // Auto-scroll to active track whenever drawer opens or track switches
  useEffect(() => {
    if (showTracklist && activeTrackRowRef.current) {
      const timer = window.setTimeout(() => {
        activeTrackRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [showTracklist, currentTrackIndex, drawerTab]);

  // Initialize silent audio keep-alive anchor
  useEffect(() => {
    const url = createSilentAudioUrl();
    silentAudioUrlRef.current = url;
    const audio = new Audio(url);
    audio.loop = true;
    audio.volume = 0.01;
    audio.setAttribute('playsinline', 'true');
    silentAudioRef.current = audio;

    return () => {
      audio.pause();
      audio.src = '';
      if (silentAudioUrlRef.current) {
        URL.revokeObjectURL(silentAudioUrlRef.current);
      }
    };
  }, []);

  const syncSilentKeepAlive = useCallback((shouldPlay: boolean) => {
    const sa = silentAudioRef.current;
    if (!sa) return;
    if (shouldPlay) {
      sa.play().catch(() => {
        // Autoplay restriction until user gesture
      });
    } else {
      sa.pause();
    }
  }, []);

  // Screen Wake Lock Management (prevents phone screen auto-sleep while listening)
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

  // Sync MediaSession metadata when track changes
  useEffect(() => {
    updateMediaSessionMetadata(currentTrack);
  }, [currentTrack]);

  // Sync MediaSession playback state
  useEffect(() => {
    updateMediaSessionPlaybackState(isPlaying ? 'playing' : 'paused');
    syncSilentKeepAlive(isPlaying);
  }, [isPlaying, syncSilentKeepAlive]);

  const goToTrack = useCallback((direction: 'next' | 'prev' | number, autoplay: boolean = true) => {
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);

    const playlist = currentPlaylistRef.current || TRACK_LIST;
    if (!playlist || playlist.length === 0) return;

    let nextIdx: number;
    const currentIdx = currentTrackIndexRef.current;

    if (direction === 'next') {
      if (isShuffleRef.current && playlist.length > 1) {
        do {
          nextIdx = Math.floor(Math.random() * playlist.length);
        } while (nextIdx === currentIdx);
      } else {
        nextIdx = (currentIdx + 1) % playlist.length;
      }
    } else if (direction === 'prev') {
      nextIdx = (currentIdx - 1 + playlist.length) % playlist.length;
    } else {
      nextIdx = typeof direction === 'number' ? direction : 0;
    }

    setCurrentTrackIndex(nextIdx);
    currentTrackIndexRef.current = nextIdx;

    const nextTrack = playlist[nextIdx];
    userPausedRef.current = !autoplay;
    trackSwitchTimeRef.current = Date.now();

    // Native HTML5 <audio> track path (100% lock-screen background compatible)
    if (nextTrack?.audioUrl) {
      const yt = playerRef.current;
      if (yt && typeof yt.pauseVideo === 'function') {
        try {
          yt.pauseVideo();
        } catch {
          // Ignore
        }
      }
      const na = nativeAudioRef.current;
      if (na) {
        na.src = nextTrack.audioUrl;
        if (autoplay) {
          setIsBuffering(true);
          setIsPlaying(true);
          na.play().catch(() => setIsPlaying(false));
        } else {
          setIsPlaying(false);
        }
      }
      return;
    }

    // YouTube IFrame track path
    if (nativeAudioRef.current) {
      nativeAudioRef.current.pause();
    }

    const p = playerRef.current;
    if (p && nextTrack?.youtubeId) {
      try {
        if (autoplay) {
          setIsBuffering(true);
          if (typeof p.loadVideoById === 'function') {
            p.loadVideoById(nextTrack.youtubeId);
          }
          setIsPlaying(true);
        } else {
          if (typeof p.cueVideoById === 'function') {
            p.cueVideoById(nextTrack.youtubeId);
          }
          setIsPlaying(false);
          setIsBuffering(false);
        }
      } catch (err) {
        console.error('[YouTube Playback Error]', err);
      }
    }
  }, []);

  // YouTube player state change listener
  onStateChangeRef.current = (e: any) => {
    const YTState = window.YT?.PlayerState;
    if (e.data === (YTState?.PLAYING ?? 1)) {
      setIsPlaying(true);
      setIsBuffering(false);
      pausedWhileHiddenRef.current = false;
      const p = playerRef.current;
      if (p?.getDuration) {
        const d = p.getDuration();
        if (d > 0) setDuration(d);
      }
    } else if (e.data === (YTState?.BUFFERING ?? 3)) {
      setIsBuffering(true);
    } else if (e.data === (YTState?.PAUSED ?? 2)) {
      // Ignore transient PAUSED emitted immediately during loadVideoById track switching
      if (!userPausedRef.current && Date.now() - trackSwitchTimeRef.current < 1800) {
        return;
      }
      setIsBuffering(false);
      // If browser/screen lock forced pause while page is hidden and user didn't pause
      if (document.visibilityState === 'hidden' && !userPausedRef.current) {
        pausedWhileHiddenRef.current = true;
      }
      setIsPlaying(false);
    } else if (e.data === (YTState?.ENDED ?? 0)) {
      setIsBuffering(false);
      if (onSongEndedRef.current) {
        onSongEndedRef.current();
      }
      goToTrack('next', true);
    }
  };

  // Visibility & Focus handler: re-acquire Wake Lock and auto-resume if screen lock interrupted playback
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (isPlayingRef.current && !userPausedRef.current) {
          pausedWhileHiddenRef.current = true;
        }
      } else if (document.visibilityState === 'visible') {
        if (isPlayingRef.current && keepScreenAwake) {
          requestWakeLock();
        }
        // Auto-resume if screen lock paused YouTube while user hadn't paused
        if (pausedWhileHiddenRef.current && !userPausedRef.current) {
          pausedWhileHiddenRef.current = false;
          if (isNativeAudioTrack && nativeAudioRef.current) {
            nativeAudioRef.current.play().catch(() => {});
          } else if (playerRef.current?.playVideo) {
            const state = playerRef.current.getPlayerState?.();
            if (state !== 1 && state !== 3) {
              playerRef.current.playVideo();
              setIsPlaying(true);
            }
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [keepScreenAwake, requestWakeLock, isNativeAudioTrack]);

  // Initialize YouTube Iframe Player
  useEffect(() => {
    function createPlayer() {
      if (playerRef.current) return;
      playerRef.current = new window.YT.Player('hidden-yt-player', {
        videoId: currentPlaylist[0].youtubeId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          showinfo: 0,
          iv_load_policy: 3,
        },
        events: {
          onReady: (e: any) => {
            e.target.setVolume(100);
            setPlayerReady(true);
          },
          onStateChange: (e: any) => {
            if (onStateChangeRef.current) {
              onStateChangeRef.current(e);
            }
          },
          onError: (e: any) => {
            console.warn('[YouTube Player] Track unavailable/unembeddable, skipping:', e.data);
            setIsBuffering(false);
            goToTrack('next', true);
          },
        },
      });
    }

    if (window.YT && window.YT.Player) {
      createPlayer();
    } else {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.body.appendChild(tag);
      window.onYouTubeIframeAPIReady = createPlayer;
    }

    return () => {
      if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);
    };
  }, [goToTrack]);

  // Poll progress and sync MediaSession position state
  useEffect(() => {
    if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);

    if (isPlaying && (playerReady || isNativeAudioTrack)) {
      progressIntervalRef.current = window.setInterval(() => {
        if (isNativeAudioTrack && nativeAudioRef.current) {
          const na = nativeAudioRef.current;
          const current = na.currentTime || 0;
          const total = na.duration || 0;
          setCurrentTime(current);
          if (Number.isFinite(total) && total > 0) {
            setDuration(total);
            setProgress((current / total) * 100);
            updateMediaSessionPosition(total, current);
          }
          return;
        }

        const p = playerRef.current;
        if (p?.getCurrentTime && p?.getDuration) {
          const current = p.getCurrentTime();
          const total = p.getDuration();
          setCurrentTime(current);
          if (total > 0) {
            setDuration(total);
            setProgress((current / total) * 100);
            updateMediaSessionPosition(total, current);
          }
        }
      }, 300);
    }

    return () => {
      if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);
    };
  }, [isPlaying, playerReady, isNativeAudioTrack]);

  // Sleep Timer Logic
  const startSleepTimer = (minutes: number) => {
    if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
    setShowSleepMenu(false);
    if (minutes === 0) {
      setSleepTimer(null);
      setSleepTimerDisplay('');
      return;
    }
    setSleepTimer(Date.now() + minutes * 60000);
  };

  useEffect(() => {
    if (!sleepTimer) {
      if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
      return;
    }

    const tick = () => {
      const remaining = sleepTimer - Date.now();
      if (remaining <= 0) {
        userPausedRef.current = true;
        if (nativeAudioRef.current) nativeAudioRef.current.pause();
        if (playerRef.current?.pauseVideo) playerRef.current.pauseVideo();
        setIsPlaying(false);
        setSleepTimer(null);
        setSleepTimerDisplay('');
        if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
      } else {
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        setSleepTimerDisplay(`${mins}:${secs < 10 ? '0' : ''}${secs}`);
      }
    };

    tick();
    sleepTimerIntervalRef.current = window.setInterval(tick, 1000);

    return () => {
      if (sleepTimerIntervalRef.current) window.clearInterval(sleepTimerIntervalRef.current);
    };
  }, [sleepTimer]);

  const handlePlaylistSwitch = (playlistName: string, customTracks?: Track[]) => {
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);
    userPausedRef.current = false;
    trackSwitchTimeRef.current = Date.now();

    if (customTracks) {
      setCurrentPlaylistName(playlistName);
      setCustomMixTracks(customTracks);
      setCustomMixLabel(playlistName);
      setCurrentPlaylist(customTracks);
      currentPlaylistRef.current = customTracks;
      setCurrentTrackIndex(0);
      currentTrackIndexRef.current = 0;

      const p = playerRef.current;
      if (p && typeof p.loadVideoById === 'function' && customTracks[0]?.youtubeId) {
        setIsBuffering(true);
        p.loadVideoById(customTracks[0].youtubeId);
        setIsPlaying(true);
      }
      return;
    }

    setCurrentPlaylistName(playlistName);
    const newPlaylist = playlistName === 'xali' ? xaliTracks : TRACK_LIST;
    setCurrentPlaylist(newPlaylist);
    currentPlaylistRef.current = newPlaylist;
    setCurrentTrackIndex(0);
    currentTrackIndexRef.current = 0;

    const p = playerRef.current;
    if (p && typeof p.loadVideoById === 'function' && newPlaylist[0]?.youtubeId) {
      setIsBuffering(true);
      p.loadVideoById(newPlaylist[0].youtubeId);
      setIsPlaying(true);
    }
  };

  const handlePlayPause = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      retroAudio.playKeyClick();

      if (isNativeAudioTrack && nativeAudioRef.current) {
        const na = nativeAudioRef.current;
        if (na.paused) {
          userPausedRef.current = false;
          na.play().catch(() => {});
          setIsPlaying(true);
        } else {
          userPausedRef.current = true;
          na.pause();
          setIsPlaying(false);
        }
        return;
      }

      const p = playerRef.current;
      if (p) {
        try {
          const state = typeof p.getPlayerState === 'function' ? p.getPlayerState() : -1;
          if (state === 1 || state === 3) {
            userPausedRef.current = true;
            p.pauseVideo();
            setIsPlaying(false);
            setIsBuffering(false);
          } else {
            userPausedRef.current = false;
            setIsBuffering(true);
            p.playVideo();
            setIsPlaying(true);
            syncSilentKeepAlive(true);
          }
        } catch {
          if (isPlayingRef.current && typeof p.pauseVideo === 'function') {
            userPausedRef.current = true;
            p.pauseVideo();
            setIsPlaying(false);
          } else if (typeof p.playVideo === 'function') {
            userPausedRef.current = false;
            p.playVideo();
            setIsPlaying(true);
            syncSilentKeepAlive(true);
          }
        }
      }
    },
    [isNativeAudioTrack, syncSilentKeepAlive]
  );

  const handleNext = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      retroAudio.playKeyClick();
      syncSilentKeepAlive(true);
      goToTrack('next', true);
    },
    [goToTrack, syncSilentKeepAlive]
  );

  const handlePrev = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      retroAudio.playKeyClick();
      syncSilentKeepAlive(true);
      goToTrack('prev', true);
    },
    [goToTrack, syncSilentKeepAlive]
  );

  const handleSelectTrack = (idx: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    retroAudio.playKeyClick();
    syncSilentKeepAlive(true);
    goToTrack(idx, true);
  };

  const handleSeekSeconds = useCallback(
    (seconds: number) => {
      if (isNativeAudioTrack && nativeAudioRef.current) {
        const na = nativeAudioRef.current;
        const clamped = Math.max(0, Math.min(seconds, na.duration || seconds));
        na.currentTime = clamped;
        setCurrentTime(clamped);
        if (na.duration > 0) setProgress((clamped / na.duration) * 100);
        return;
      }
      const p = playerRef.current;
      if (p && typeof p.seekTo === 'function') {
        const total = duration || p.getDuration?.() || 0;
        const clamped = total > 0 ? Math.max(0, Math.min(seconds, total)) : Math.max(0, seconds);
        p.seekTo(clamped, true);
        setCurrentTime(clamped);
        if (total > 0) setProgress((clamped / total) * 100);
      }
    },
    [duration, isNativeAudioTrack]
  );

  const handleSeek = (newPct: number) => {
    setProgress(newPct);
    const total = duration || playerRef.current?.getDuration?.() || 0;
    if (total > 0) {
      handleSeekSeconds((newPct / 100) * total);
    }
  };

  // Register Lock Screen / Hardware Media Controls
  useEffect(() => {
    return registerMediaSessionHandlers({
      onPlay: () => {
        userPausedRef.current = false;
        if (isNativeAudioTrack && nativeAudioRef.current) {
          nativeAudioRef.current.play().catch(() => {});
          setIsPlaying(true);
        } else if (playerRef.current?.playVideo) {
          playerRef.current.playVideo();
          setIsPlaying(true);
          syncSilentKeepAlive(true);
        }
      },
      onPause: () => {
        userPausedRef.current = true;
        if (isNativeAudioTrack && nativeAudioRef.current) {
          nativeAudioRef.current.pause();
        } else if (playerRef.current?.pauseVideo) {
          playerRef.current.pauseVideo();
        }
        setIsPlaying(false);
      },
      onNext: () => handleNext(),
      onPrev: () => handlePrev(),
      onSeekTo: (sec) => handleSeekSeconds(sec),
      onSeekBy: (delta) => handleSeekSeconds(currentTime + delta),
    });
  }, [handleNext, handlePrev, handleSeekSeconds, currentTime, isNativeAudioTrack, syncSilentKeepAlive]);

  // Keyboard shortcuts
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
        if (playerRef.current?.getVolume) {
          playerRef.current.setVolume(Math.min(100, playerRef.current.getVolume() + 10));
        }
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (playerRef.current?.getVolume) {
          playerRef.current.setVolume(Math.max(0, playerRef.current.getVolume() - 10));
        }
        break;
    }
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (handleKeyDownRef.current) handleKeyDownRef.current(e);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const formatTime = (timeInSeconds: number) => {
    if (!Number.isFinite(timeInSeconds) || timeInSeconds < 0) return '0:00';
    const mins = Math.floor(timeInSeconds / 60);
    const secs = Math.floor(timeInSeconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleTabSwitch = (tab: 'default' | 'xali' | 'aimix') => {
    setDrawerTab(tab);
    if (tab === 'default' && currentPlaylistName !== 'default') {
      handlePlaylistSwitch('default');
    } else if (tab === 'xali' && currentPlaylistName !== 'xali') {
      handlePlaylistSwitch('xali');
    }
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
      <AuroraBackground />

      {/* Native Audio Engine (for direct audioUrl tracks) */}
      <audio
        ref={nativeAudioRef}
        playsInline
        onEnded={() => {
          if (onSongEndedRef.current) onSongEndedRef.current();
          goToTrack('next', true);
        }}
        onPlaying={() => {
          setIsPlaying(true);
          setIsBuffering(false);
        }}
        onPause={() => setIsPlaying(false)}
        className="hidden"
      />

      {/* Invisible YouTube Player Container */}
      <div className="fixed -left-[9999px] -top-[9999px] w-1 h-1 opacity-0 pointer-events-none z-0">
        <div id="hidden-yt-player"></div>
      </div>

      {/* Unified Viewport-Bounded Bottom Flex Stack (Guarantees ZERO overlap across all screen sizes!) */}
      <div className="fixed inset-x-0 bottom-0 top-14 sm:top-16 [@media(max-height:500px)]:top-12 z-40 pointer-events-none flex flex-col justify-end items-center px-2 sm:px-6 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-5 [@media(max-height:500px)]:pb-1.5 gap-1.5 sm:gap-2">
        {/* 1. Playlist Drawer (Flex-bounded above Sleep Popover, Badges, and Music Dock) */}
        {showTracklist && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex-1 min-h-0 w-full flex flex-col justify-end items-center sm:items-end pointer-events-none"
          >
            <div className="pointer-events-auto max-h-full w-full sm:w-[400px] bg-slate-950/92 border border-white/15 rounded-2xl p-3 sm:p-4 shadow-2xl backdrop-blur-2xl flex flex-col overflow-hidden">
              {/* Drawer Header */}
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10 shrink-0 gap-2">
                <div className="flex items-center gap-2 text-red-400 font-mono font-bold text-xs sm:text-sm min-w-0">
                  <ListMusic className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {drawerTab === 'aimix' && customMixLabel
                      ? `${customMixLabel} (${customMixTracks.length})`
                      : `Playlist (${displayedDrawerTracks.length})`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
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

              {/* 3 Clean Tabs: Retro | x@li | AI Mood */}
              <div className="py-2 grid grid-cols-3 gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleTabSwitch('default')}
                  className={`py-1.5 px-2 rounded-lg text-xs font-mono border transition-all cursor-pointer truncate ${
                    drawerTab === 'default'
                      ? 'bg-red-950/90 border-red-500 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Retro ({TRACK_LIST.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleTabSwitch('xali')}
                  className={`py-1.5 px-2 rounded-lg text-xs font-mono border transition-all cursor-pointer truncate ${
                    drawerTab === 'xali'
                      ? 'bg-red-950/90 border-red-500 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  x@li ({xaliTracks.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleTabSwitch('aimix')}
                  className={`py-1.5 px-2 rounded-lg text-xs font-mono border transition-all cursor-pointer flex items-center justify-center gap-1 truncate ${
                    drawerTab === 'aimix'
                      ? 'bg-red-950/90 border-red-500 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-red-400 shrink-0" />
                  <span>AI Mood</span>
                </button>
              </div>

              {/* Drawer Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2">
                {drawerTab === 'aimix' && (
                  <MoodMixSelector
                    onPlaylistGenerated={(tracks, moodName) => {
                      handlePlaylistSwitch(moodName, tracks);
                    }}
                  />
                )}

                {displayedDrawerTracks.length > 0 ? (
                  <div className="space-y-1.5 pb-1">
                    {displayedDrawerTracks.map((t, idx) => {
                      const isThisActive =
                        (drawerTab === 'default' && currentPlaylistName === 'default' && idx === currentTrackIndex) ||
                        (drawerTab === 'xali' && currentPlaylistName === 'xali' && idx === currentTrackIndex) ||
                        (drawerTab === 'aimix' &&
                          currentPlaylistName !== 'default' &&
                          currentPlaylistName !== 'xali' &&
                          idx === currentTrackIndex);

                      return (
                        <div
                          key={t.id}
                          ref={isThisActive ? activeTrackRowRef : null}
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            if (drawerTab === 'aimix' && currentPlaylistName !== customMixLabel) {
                              handlePlaylistSwitch(customMixLabel, customMixTracks);
                              setTimeout(() => handleSelectTrack(idx, e), 20);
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
                              <p className="text-[11px] text-slate-400 font-mono truncate">{t.artist}</p>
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
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. Sleep Timer Quick Popover (Sits cleanly above Badges & Music Dock) */}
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

        {/* 3. Bottom Dock: Badges + Music Player */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto shrink-0 w-full max-w-2xl flex flex-col gap-1.5 sm:gap-2"
        >
        {/* Top Pills: Brand, Online, Wake Lock, Fit/Fill, Zen */}
        <div className="flex justify-center items-center flex-wrap gap-1 sm:gap-1.5">
          <div className="flex items-center gap-1 bg-cyan-950/75 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border border-cyan-500/35 shadow-md text-[10px] sm:text-xs font-mono">
            <Sparkles className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-cyan-400 animate-pulse shrink-0" />
            <span className="font-bold text-cyan-200 tracking-wide">@akramiyi</span>
          </div>

          <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border border-white/15 shadow-md text-[10px] sm:text-xs font-mono">
            <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="text-slate-200 font-medium whitespace-nowrap">37 online</span>
          </div>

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

        {/* Responsive Music Dock: 2-tier spacious card on portrait mobile, single capsule on desktop/landscape */}
        <div className="bg-gradient-to-r from-[#3f3129]/95 to-[#88352e]/95 backdrop-blur-xl border border-white/15 rounded-3xl sm:rounded-full [@media(max-height:500px)]:rounded-full p-2.5 sm:px-3.5 sm:py-2.5 [@media(max-height:500px)]:py-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.65)] text-white w-full flex flex-col sm:flex-row [@media(max-height:500px)]:flex-row sm:items-center [@media(max-height:500px)]:items-center gap-2 sm:gap-4">
          {/* Top Row (Mobile) / Left+Center (Desktop) */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 flex-1 min-w-0">
            {/* Interactive Vinyl Disc Button */}
            <button
              type="button"
              aria-label="Toggle playlist drawer"
              onClick={(e) => {
                e.stopPropagation();
                setShowTracklist(!showTracklist);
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
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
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
              <div className="relative">
                <MagicDust isPlaying={isPlaying} />
                <h3 className="font-bold text-sm sm:text-base truncate text-white tracking-wide leading-tight">
                  {currentTrack.title}
                </h3>
                <p className="text-[11px] sm:text-xs text-white/75 truncate leading-snug">
                  {currentTrack.artist}
                </p>
              </div>

              {/* Desktop / Landscape inline seekbar */}
              <div className="hidden sm:flex [@media(max-height:500px)]:flex flex-col gap-0.5 mt-1">
                <div className="relative w-full flex items-center h-3.5 cursor-pointer group">
                  <input
                    type="range"
                    aria-label="Seek track progress"
                    min={0}
                    max={100}
                    step={0.1}
                    value={progress}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 touch-manipulation"
                  />
                  <div className="w-full bg-black/25 h-1.5 rounded-full overflow-hidden relative pointer-events-none">
                    <div
                      className="bg-white/90 h-full rounded-full transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div
                    className="absolute w-3 h-3 bg-white rounded-full shadow-md pointer-events-none transition-transform group-hover:scale-125"
                    style={{ left: `calc(${progress}% - 6px)` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-white/70 select-none">
                  <span>
                    {formatTime(currentTime)} / {displayedDuration}
                  </span>
                  {sleepTimerDisplay && (
                    <span className="text-amber-300">Sleep {sleepTimerDisplay}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile-only Quick Playlist Button on top right of card */}
            <button
              type="button"
              aria-label="Toggle playlist"
              onClick={(e) => {
                e.stopPropagation();
                setShowTracklist(!showTracklist);
              }}
              className={`sm:hidden [@media(max-height:500px)]:hidden p-2 rounded-full transition-colors cursor-pointer touch-manipulation shrink-0 ${
                showTracklist
                  ? 'bg-white/20 text-white'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
              title="Playlist & AI Mood Mix"
            >
              <ListMusic className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile Portrait Seekbar Row */}
          <div className="sm:hidden [@media(max-height:500px)]:hidden flex items-center gap-2.5 px-1">
            <span className="text-[10px] font-mono text-white/75 tabular-nums shrink-0">
              {formatTime(currentTime)}
            </span>
            <div className="relative flex-1 flex items-center h-5 cursor-pointer group">
              <input
                type="range"
                aria-label="Seek track progress"
                min={0}
                max={100}
                step={0.1}
                value={progress}
                onChange={(e) => handleSeek(parseFloat(e.target.value))}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 touch-manipulation"
              />
              <div className="w-full bg-black/30 h-1.5 rounded-full overflow-hidden relative pointer-events-none">
                <div
                  className="bg-white/95 h-full rounded-full transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div
                className="absolute w-3.5 h-3.5 bg-white rounded-full shadow-md pointer-events-none"
                style={{ left: `calc(${progress}% - 7px)` }}
              />
            </div>
            <span className="text-[10px] font-mono text-white/75 tabular-nums shrink-0">
              {displayedDuration}
            </span>
          </div>

          {/* Controls Row (Balanced across bottom on mobile, right-aligned on desktop) */}
          <div className="flex items-center justify-between sm:justify-end [@media(max-height:500px)]:justify-end gap-1 sm:gap-1.5 flex-shrink-0 px-2 sm:px-0">
            {/* Shuffle (Visible on ALL screen sizes!) */}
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
              className="sm:order-1 p-2.5 sm:p-2 rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-transform active:scale-90 flex items-center justify-center cursor-pointer touch-manipulation"
              title="Previous Song"
            >
              <SkipBack className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
            </button>

            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={handlePlayPause}
              className="sm:order-2 w-11 h-11 sm:w-12 sm:h-12 [@media(max-height:500px)]:w-9 [@media(max-height:500px)]:h-9 rounded-full bg-white text-black flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-transform shrink-0 cursor-pointer touch-manipulation"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering && isPlaying ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
              ) : (
                <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              aria-label="Next song"
              onClick={handleNext}
              className="sm:order-3 p-2.5 sm:p-2 rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-transform active:scale-90 flex items-center justify-center cursor-pointer touch-manipulation"
              title="Next Song"
            >
              <SkipForward className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
            </button>

            {/* Sleep Timer Button */}
            <button
              type="button"
              aria-label="Sleep timer"
              aria-expanded={showSleepMenu}
              onClick={(e) => {
                e.stopPropagation();
                setShowSleepMenu((prev) => !prev);
              }}
              className={`sm:order-5 p-2 rounded-full transition-all active:scale-90 flex items-center gap-1 cursor-pointer touch-manipulation ${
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

            {/* Desktop & Landscape Playlist Toggle Button */}
            <button
              type="button"
              aria-label="Toggle playlist"
              aria-expanded={showTracklist}
              onClick={(e) => {
                e.stopPropagation();
                setShowTracklist(!showTracklist);
              }}
              className={`hidden sm:flex [@media(max-height:500px)]:flex sm:order-6 p-2 rounded-full transition-all active:scale-90 items-center justify-center cursor-pointer touch-manipulation ${
                showTracklist
                  ? 'bg-white/25 text-white ring-1 ring-white/35'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
              title="Playlist & AI Mood Mix"
            >
              <ListMusic className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>
        </div>
      </div>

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
                <strong className="text-white">1. Road Trip Awake Mode:</strong> Keep{' '}
                <span className="text-amber-300 font-semibold">Awake</span> ON so your phone does
                not auto-sleep or lock during drives ({wakeLockActive ? 'currently active' : 'activates when playing'}).
              </p>
              <p>
                <strong className="text-white">2. Lock-Screen Controls:</strong> Song info, album
                cover, and Play/Pause/Skip controls appear on your lock screen &amp; Bluetooth
                devices via Media Session.
              </p>
              <p>
                <strong className="text-white">3. Locked-Screen Background Note:</strong> Mobile
                Chrome &amp; Safari pause embedded YouTube players when you press the hardware power
                button. For locked-pocket YouTube playback, open this site in{' '}
                <span className="text-cyan-300 font-semibold">Brave</span>,{' '}
                <span className="text-cyan-300 font-semibold">Samsung Internet</span> (Background
                play ON), or enable Chrome <span className="text-cyan-300 font-semibold">Desktop site</span>.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
