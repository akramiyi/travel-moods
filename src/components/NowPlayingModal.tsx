import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Timer,
  Share2,
  ListMusic,
  Download,
  SlidersHorizontal,
  Check,
  Plus,
  Sparkles,
  Loader2,
  MoreVertical,
  Languages,
  BadgeCheck,
  Gauge,
  UserRound,
  Film,
  X,
} from 'lucide-react';
import { Track } from '../types';
import { AudioEqualizer, EQ_PRESETS, EqPresetKey } from '../utils/backgroundAudio';
import {
  isNativeQueueAvailable,
  readCachedOfflineTracks,
  addNativeDownloadProgressListener,
  triggerTrackDownload,
} from '../utils/capacitorAudio';
import { buildSongShareUrl, openWhatsAppShare, copyShareLink, nativeShare } from '../utils/shareUtils';
import { fetchLyricsCached } from '../utils/lyricsCache';
import {
  fetchArtistDetails,
  fetchCatalogArtists,
  searchMusicTracks,
  fetchSongSuggestions,
  type ArtistProfileData,
} from '../utils/musicApi';
import {
  type User as SupabaseUser,
  readLocalFollowedArtists,
  followArtistInDb,
  unfollowArtistInDb,
} from '../utils/supabaseClient';
import { clearRecommendationCache } from '../utils/recommendationFeedback';
import { CanvasVideoArt } from './CanvasVideoArt';
import { warmCanvasMedia } from '../utils/canvasCache';
import { romanizeLyricsText } from '../utils/romanizeLyrics';
import { ScrubSeekSlider } from './ScrubSeekSlider';
import { ArtistLinks } from './ArtistLinks';
import { MiniMarqueeText } from './MiniMarqueeText';
import { useCoverPalette } from '../utils/coverColor';
import { AudioOutputIcon } from './AudioOutputSheet';
import type { AudioOutputDeviceInfo } from '../utils/audioOutput';
import { triggerHaptic } from '../utils/haptics';

interface SyncedLine {
  time: number;
  text: string;
}

const modalArtistCache = new Map<string, ArtistProfileData>();

function parseLrc(lrcText: string): SyncedLine[] {
  const lines: SyncedLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;
  for (const raw of lrcText.split('\n')) {
    const match = regex.exec(raw.trim());
    if (!match) continue;
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const msStr = (match[3] || '0').padEnd(3, '0').slice(0, 3);
    const time = mins * 60 + secs + parseInt(msStr, 10) / 1000;
    const text = match[4]?.trim();
    if (text) lines.push({ time, text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatCompactListeners(raw?: string | number): string {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString('en-US');
}

function slugArtistId(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'artist'
  );
}

interface NowPlayingModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
  prevTrack?: Track | null;
  nextTrack?: Track | null;
  user?: SupabaseUser | null;
  onRequireAuth?: (msg?: string) => void;
  onPlayTracks?: (tracks: Track[], index: number, label: string) => void;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  progress: number;
  isShuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  playbackSpeed: number;
  crossfadeEnabled: boolean;
  eqPreset: EqPresetKey;
  sleepTimerDisplay: string;
  isLiked: boolean;
  equalizer: AudioEqualizer;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekPct: (pct: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onSeekSeconds: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onChangeSpeed: (speed: number) => void;
  onToggleCrossfade: () => void;
  onChangeEq: (preset: EqPresetKey) => void;
  onSetSleepTimer: (minutes: number) => void;
  onToggleLike: (track: Track) => void;
  onOpenQueue: () => void;
  audioOutput?: AudioOutputDeviceInfo;
  onOpenAudioOutput?: () => void;
}

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  isOpen,
  onClose,
  track,
  prevTrack = null,
  nextTrack = null,
  user,
  onRequireAuth,
  onPlayTracks,
  isPlaying,
  isBuffering,
  currentTime,
  duration,
  progress,
  isShuffle,
  repeatMode,
  playbackSpeed,
  crossfadeEnabled,
  eqPreset,
  sleepTimerDisplay,
  isLiked,
  onTogglePlay,
  onNext,
  onPrev,
  onSeekPct,
  onScrubStart,
  onScrubEnd,
  onSeekSeconds,
  onToggleShuffle,
  onCycleRepeat,
  onChangeSpeed,
  onToggleCrossfade,
  onChangeEq,
  onSetSleepTimer,
  onToggleLike,
  onOpenQueue,
  audioOutput = { name: 'This phone', type: 'speaker', isExternal: false },
  onOpenAudioOutput,
}) => {
  const [sheetHasEntered, setSheetHasEntered] = useState(false);
  const coverPalette = useCoverPalette(
    track.id && track.id !== 'placeholder' ? track.coverUrl : undefined,
    `${track.title || ''}-${track.artist || ''}`
  );
  const [syncedLines, setSyncedLines] = useState<SyncedLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [showFullLyrics, setShowFullLyrics] = useState(false);
  const [canvasEnabled, setCanvasEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('tm_canvas_enabled');
      return raw !== '0' && raw !== 'false';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const syncCanvas = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') {
        setCanvasEnabled(detail);
        return;
      }
      try {
        const raw = localStorage.getItem('tm_canvas_enabled');
        setCanvasEnabled(raw !== '0' && raw !== 'false');
      } catch {
        // Ignore
      }
    };
    window.addEventListener('travel-moods-canvas-updated', syncCanvas);
    return () => window.removeEventListener('travel-moods-canvas-updated', syncCanvas);
  }, []);
  const [isCanvasVideoReady, setIsCanvasVideoReady] = useState(false);
  const handleCanvasReadyChange = useCallback((ready: boolean) => {
    setIsCanvasVideoReady(ready);
  }, []);

  // Pre-warm current & next track Canvas metadata URLs cleanly without stealing active <video> stream bandwidth
  useEffect(() => {
    if (!canvasEnabled || !isOpen || !track?.id || track.id === 'placeholder') return;
    const activeTimer = window.setTimeout(() => {
      void warmCanvasMedia(track.track_id || track.id, track.title, track.artist, { urlOnly: true });
    }, 150);
    let nextTimer: number | null = null;
    if (nextTrack?.id && nextTrack.id !== 'placeholder') {
      nextTimer = window.setTimeout(() => {
        void warmCanvasMedia(nextTrack.track_id || nextTrack.id, nextTrack.title, nextTrack.artist, { urlOnly: true });
      }, 1400);
    }
    return () => {
      window.clearTimeout(activeTimer);
      if (nextTimer !== null) window.clearTimeout(nextTimer);
    };
  }, [
    canvasEnabled,
    isOpen,
    track?.id,
    track?.track_id,
    track?.title,
    track?.artist,
    nextTrack?.id,
    nextTrack?.track_id,
    nextTrack?.title,
    nextTrack?.artist,
  ]);
  const [romanizeLyrics, setRomanizeLyrics] = useState<boolean>(() => {
    try {
      return localStorage.getItem('travel_moods_romanize_lyrics') === 'true';
    } catch {
      return false;
    }
  });
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showSleepOptions, setShowSleepOptions] = useState(false);
  const [sleepSheetDragY, setSleepSheetDragY] = useState(0);
  const sleepTouchStartYRef = useRef<number | null>(null);
  const [showEqOptions, setShowEqOptions] = useState(false);
  const [showShareOptions, setShowShareOptions] = useState(false);
  const [showAllCredits, setShowAllCredits] = useState(false);
  const [expandBio, setExpandBio] = useState(false);
  const [downloadProgressPct, setDownloadProgressPct] = useState<number | null>(null);
  const [isDownloadingTrack, setIsDownloadingTrack] = useState(false);
  const [offlineSavedIds, setOfflineSavedIds] = useState<Set<string>>(
    () => new Set(readCachedOfflineTracks().map((t) => t.trackId || t.id))
  );
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [scrubPreviewPct, setScrubPreviewPct] = useState<number | null>(null);
  const [isScrolledPastHero, setIsScrolledPastHero] = useState(false);
  const [artistProfile, setArtistProfile] = useState<ArtistProfileData | null>(null);
  const [followedIds, setFollowedIds] = useState<Set<string>>(
    () => new Set(readLocalFollowedArtists().map((a) => a.id))
  );

  // Pull-down sheet gesture state
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const [sheetAnimState, setSheetAnimState] = useState<'entering' | 'idle' | 'closing'>('idle');

  // Horizontal poster carousel swipe state
  const [posterDragX, setPosterDragX] = useState(0);
  const [posterAnimating, setPosterAnimating] = useState(false);
  const [posterSuppressAnim, setPosterSuppressAnim] = useState(false);
  const [posterWidth, setPosterWidth] = useState(340);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const headerDragZoneRef = useRef<HTMLDivElement | null>(null);
  const posterStageRef = useRef<HTMLDivElement | null>(null);
  const fullLyricsRef = useRef<HTMLDivElement | null>(null);
  const activeFullLineRef = useRef<HTMLButtonElement | null>(null);
  const closeTimeoutRef = useRef<number | null>(null);
  const posterResetTimeoutRef = useRef<number | null>(null);

  const gestureRef = useRef<{
    mode: 'none' | 'dismiss' | 'poster' | 'scroll';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startTime: number;
    startedInHeader: boolean;
    startedInPoster: boolean;
    lastDragY: number;
    lastPosterDx: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    startedInHeader: false,
    startedInPoster: false,
    lastDragY: 0,
    lastPosterDx: 0,
  });

  const primaryArtistName = (track.artist || '').split(',')[0]?.trim() || track.artist || 'Artist';
  const matchedArtistRef = track.artistRefs?.find(
    (r) => r.name.trim().toLowerCase() === primaryArtistName.toLowerCase()
  );

  // Clean slide-up entrance & reset when opening
  useEffect(() => {
    if (!isOpen) {
      setShowMoreSheet(false);
      setShowSleepOptions(false);
      setShowEqOptions(false);
      setShowShareOptions(false);
      setShowFullLyrics(false);
      setIsCanvasVideoReady(false);
      setSheetDragY(0);
      setIsDraggingSheet(false);
      setSheetAnimState('idle');
      setSheetHasEntered(false);
      setPosterDragX(0);
      setPosterAnimating(false);
      setIsScrolledPastHero(false);
      return;
    }
    setSheetDragY(0);
    setSheetAnimState('idle');
    setSheetHasEntered(false);
    if (sheetRef.current) sheetRef.current.scrollTop = 0;
    const enterTimer = window.setTimeout(() => {
      setSheetHasEntered(true);
    }, 340);
    return () => window.clearTimeout(enterTimer);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) window.clearTimeout(closeTimeoutRef.current);
      if (posterResetTimeoutRef.current) window.clearTimeout(posterResetTimeoutRef.current);
    };
  }, []);

  // Measure artwork viewport width accurately for slide stride
  useEffect(() => {
    if (!isOpen) return;
    const measure = () => {
      const w = posterStageRef.current?.clientWidth;
      if (w && w > 120) setPosterWidth(w);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [isOpen, isCanvasVideoReady, canvasEnabled]);

  // Reset poster carousel smoothly whenever track changes
  useEffect(() => {
    if (posterResetTimeoutRef.current) window.clearTimeout(posterResetTimeoutRef.current);
    setPosterSuppressAnim(true);
    setPosterAnimating(false);
    setPosterDragX(0);
    setShowAllCredits(false);
    setExpandBio(false);
    setIsCanvasVideoReady(false);
    const raf = window.requestAnimationFrame(() => {
      setPosterSuppressAnim(false);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [track.id]);

  // Fetch synced + plain lyrics for active track
  useEffect(() => {
    setSyncedLines([]);
    setPlainLyrics(null);
    if (!isOpen || !track.title || track.id === 'placeholder') return;
    let active = true;
    setLyricsLoading(true);

    fetchLyricsCached(track.title, track.artist)
      .then((data) => {
        if (!active || !data) return;
        if (data.syncedLyrics) setSyncedLines(parseLrc(data.syncedLyrics));
        if (data.plainLyrics) setPlainLyrics(data.plainLyrics);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLyricsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, track.id, track.title, track.artist]);

  // Fetch cached artist profile details (for About the artist & Explore sections)
  useEffect(() => {
    if (!isOpen || !track.id || track.id === 'placeholder') return;
    const cacheKey = matchedArtistRef?.id || primaryArtistName.toLowerCase();
    const cached = modalArtistCache.get(cacheKey);
    if (cached) {
      setArtistProfile(cached);
      return;
    }

    let cancelled = false;
    const hydrate = async () => {
      try {
        let profile: ArtistProfileData | null = null;
        if (matchedArtistRef?.id) {
          profile = await fetchArtistDetails(matchedArtistRef.id);
        }
        if (!profile && primaryArtistName) {
          const hits = await fetchCatalogArtists(primaryArtistName, 4);
          const best =
            hits.find((a) => a.name.trim().toLowerCase() === primaryArtistName.toLowerCase()) ||
            hits[0];
          if (best?.id) {
            profile = await fetchArtistDetails(best.id);
            if (profile && !profile.coverUrl && best.coverUrl) {
              profile.coverUrl = best.coverUrl;
            }
          }
        }
        if (!cancelled && profile) {
          modalArtistCache.set(cacheKey, profile);
          modalArtistCache.set(profile.name.toLowerCase(), profile);
          setArtistProfile(profile);
        } else if (!cancelled) {
          setArtistProfile(null);
        }
      } catch {
        if (!cancelled) setArtistProfile(null);
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isOpen, track.id, primaryArtistName, matchedArtistRef?.id]);

  const activeLineIdx = syncedLines.reduce((acc, line, idx) => {
    return line.time <= currentTime ? idx : acc;
  }, -1);

  useEffect(() => {
    const container = fullLyricsRef.current;
    const activeEl = activeFullLineRef.current;
    if (showFullLyrics && container && activeEl) {
      const targetTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [activeLineIdx, showFullLyrics]);

  useEffect(() => {
    const syncRomanize = () => {
      try {
        setRomanizeLyrics(localStorage.getItem('travel_moods_romanize_lyrics') === 'true');
      } catch {
        // Ignore
      }
    };
    const syncOffline = () => {
      setOfflineSavedIds(new Set(readCachedOfflineTracks().map((t) => t.trackId || t.id)));
    };
    const syncFollowed = () => {
      setFollowedIds(new Set(readLocalFollowedArtists().map((a) => a.id)));
    };
    syncOffline();
    syncFollowed();
    window.addEventListener('travel-moods-offline-updated', syncOffline);
    window.addEventListener('travel-moods-romanize-updated', syncRomanize);
    window.addEventListener('travel-moods-followed-artists-updated', syncFollowed);
    const offlineKey = track.track_id || (track.id !== 'placeholder' ? track.id : '');
    const handlePromise = addNativeDownloadProgressListener((ev) => {
      if (offlineKey && ev.trackId === offlineKey) {
        if (ev.status === 'downloading') {
          setDownloadProgressPct(ev.percent);
        } else {
          setDownloadProgressPct(null);
        }
      }
    });
    return () => {
      window.removeEventListener('travel-moods-offline-updated', syncOffline);
      window.removeEventListener('travel-moods-romanize-updated', syncRomanize);
      window.removeEventListener('travel-moods-followed-artists-updated', syncFollowed);
      handlePromise.then((h) => h?.remove()).catch(() => {});
    };
  }, [track.track_id, track.id]);

  const animateCloseDown = useCallback(() => {
    if (sheetAnimState === 'closing') return;
    setSheetAnimState('closing');
    setIsDraggingSheet(false);
    setSheetDragY(window.innerHeight || 900);
    if (closeTimeoutRef.current) window.clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = window.setTimeout(() => {
      onClose();
    }, 220);
  }, [onClose, sheetAnimState]);

  // Native non-passive touch gestures: Pull-down dismiss + smooth 3-slide poster swipe
  useEffect(() => {
    const el = sheetRef.current;
    if (!isOpen || !el) return;

    const slideGap = 20;
    const stride = posterWidth + slideGap;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-sheet-drag]')) return;
      const t = e.touches[0];
      const inHeader = Boolean(headerDragZoneRef.current?.contains(target));
      const inPoster = Boolean(posterStageRef.current?.contains(target));
      gestureRef.current = {
        mode: 'none',
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastY: t.clientY,
        startTime: Date.now(),
        startedInHeader: inHeader,
        startedInPoster: inPoster,
        lastDragY: 0,
        lastPosterDx: 0,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!e.touches[0] || gestureRef.current.startTime === 0) return;
      const t = e.touches[0];
      const dx = t.clientX - g.startX;
      const dy = t.clientY - g.startY;
      g.lastX = t.clientX;
      g.lastY = t.clientY;

      if (g.mode === 'none') {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (g.startedInPoster && Math.abs(dx) > Math.abs(dy) * 1.1) {
          g.mode = 'poster';
          setPosterAnimating(false);
        } else if (dy > 0 && (el.scrollTop <= 2 || g.startedInHeader) && Math.abs(dy) >= Math.abs(dx)) {
          g.mode = 'dismiss';
          setIsDraggingSheet(true);
        } else {
          g.mode = 'scroll';
        }
      }

      if (g.mode === 'poster') {
        e.preventDefault();
        let resistedDx = dx;
        if ((dx < 0 && !nextTrack) || (dx > 0 && !prevTrack)) {
          resistedDx = dx * 0.25;
        }
        g.lastPosterDx = resistedDx;
        setPosterDragX(resistedDx);
      } else if (g.mode === 'dismiss') {
        e.preventDefault();
        const clampedY = Math.max(0, dy);
        g.lastDragY = clampedY;
        setSheetDragY(clampedY);
      }
    };

    const onTouchEnd = () => {
      const g = gestureRef.current;
      if (g.startTime === 0) return;
      const elapsed = Math.max(16, Date.now() - g.startTime);

      if (g.mode === 'dismiss') {
        const velY = g.lastDragY / elapsed;
        if (g.lastDragY > 110 || velY > 0.55) {
          animateCloseDown();
        } else {
          setIsDraggingSheet(false);
          setSheetDragY(0);
        }
      } else if (g.mode === 'poster') {
        const vx = g.lastPosterDx / elapsed;
        const goNext = (g.lastPosterDx < -58 || (g.lastPosterDx < -24 && vx < -0.4)) && Boolean(nextTrack);
        const goPrev = (g.lastPosterDx > 58 || (g.lastPosterDx > 24 && vx > 0.4)) && Boolean(prevTrack);

        setPosterAnimating(true);
        if (goNext) {
          setPosterDragX(-stride);
          if (posterResetTimeoutRef.current) window.clearTimeout(posterResetTimeoutRef.current);
          posterResetTimeoutRef.current = window.setTimeout(() => {
            onNext();
          }, 190);
        } else if (goPrev) {
          setPosterDragX(stride);
          if (posterResetTimeoutRef.current) window.clearTimeout(posterResetTimeoutRef.current);
          posterResetTimeoutRef.current = window.setTimeout(() => {
            onPrev();
          }, 190);
        } else {
          setPosterDragX(0);
        }
      }

      gestureRef.current.mode = 'none';
      gestureRef.current.startTime = 0;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isOpen, posterWidth, nextTrack, prevTrack, onNext, onPrev, animateCloseDown]);

  const toggleRomanizeLyrics = () => {
    const next = !romanizeLyrics;
    setRomanizeLyrics(next);
    try {
      localStorage.setItem('travel_moods_romanize_lyrics', String(next));
      window.dispatchEvent(new CustomEvent('travel-moods-romanize-updated'));
    } catch {
      // Ignore
    }
  };

  if (!isOpen) return null;

  const getSongSharePayload = () => {
    const shareText = `🎵 Listening to "${track.title}" by ${track.artist} on Travel Moods`;
    const shareUrl = buildSongShareUrl(track);
    return { shareText, shareUrl };
  };

  const offlineLookupKey = track.track_id || (track.id !== 'placeholder' ? track.id : '');
  const isTrackDownloadedOffline = Boolean(
    offlineLookupKey && offlineSavedIds.has(offlineLookupKey)
  );
  const downloadableUrl = track.rawAudioUrl || track.audioUrl;

  const flashToast = (msg: string) => {
    setShareToast(msg);
    window.setTimeout(() => setShareToast(null), 2400);
  };

  const handleDownload = async () => {
    if ((!downloadableUrl && !isTrackDownloadedOffline) || isDownloadingTrack) return;
    setIsDownloadingTrack(true);
    if (isNativeQueueAvailable() && offlineLookupKey && !isTrackDownloadedOffline) {
      setDownloadProgressPct(0);
      flashToast('Downloading for offline playback...');
    } else if (!isTrackDownloadedOffline) {
      flashToast('Preparing download...');
    }
    try {
      const result = await triggerTrackDownload({
        id: track.id,
        trackId: track.track_id,
        rawAudioUrl: track.rawAudioUrl,
        audioUrl: track.audioUrl,
        title: track.title,
        artist: track.artist,
        album: track.album,
        artworkUrl: track.coverUrl,
        duration: track.duration,
      });
      flashToast(result.message);
    } catch {
      flashToast(isNativeQueueAvailable() ? 'Offline download failed' : 'Download failed');
    } finally {
      setIsDownloadingTrack(false);
      setDownloadProgressPct(null);
    }
  };

  const handleOpenArtistPage = (artistName: string, artistId?: string) => {
    animateCloseDown();
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('travel-moods-open-artist', {
          detail: { id: artistId || slugArtistId(artistName), name: artistName },
        })
      );
    }, 180);
  };

  const isArtistFollowed = (artistName: string, artistId?: string): boolean => {
    const resolvedId = artistId || slugArtistId(artistName);
    if (followedIds.has(resolvedId)) return true;
    const local = readLocalFollowedArtists();
    return local.some(
      (a) => a.id === resolvedId || a.name.trim().toLowerCase() === artistName.trim().toLowerCase()
    );
  };

  const handleToggleFollowArtist = async (artistName: string, explicitId?: string, explicitImg?: string) => {
    if (!user) {
      onRequireAuth?.('Please sign in to follow artists.');
      return;
    }
    let resolvedId = explicitId || slugArtistId(artistName);
    let resolvedCover = explicitImg || track.coverUrl || '';

    if (!explicitId) {
      const hits = await fetchCatalogArtists(artistName, 4).catch(() => []);
      const match =
        hits.find((a) => a.name.trim().toLowerCase() === artistName.trim().toLowerCase()) || hits[0];
      if (match?.id) {
        resolvedId = match.id;
        resolvedCover = match.coverUrl || resolvedCover;
      }
    }

    const currentlyFollowed = isArtistFollowed(artistName, resolvedId);
    if (currentlyFollowed) {
      await unfollowArtistInDb(user.id, resolvedId);
      flashToast(`Unfollowed ${artistName}`);
    } else {
      await followArtistInDb(user.id, {
        id: resolvedId,
        name: artistName,
        coverUrl: resolvedCover,
        role: 'Artist',
      });
      flashToast(`Following ${artistName}`);
    }
    clearRecommendationCache();
    setFollowedIds(new Set(readLocalFollowedArtists().map((a) => a.id)));
    window.dispatchEvent(new CustomEvent('travel-moods-followed-artists-updated'));
  };

  const handleExploreTilePlay = async (mode: 'artist' | 'similar-artist' | 'similar-track') => {
    if (mode === 'artist') {
      if (artistProfile?.topSongs && artistProfile.topSongs.length > 0 && onPlayTracks) {
        onPlayTracks(artistProfile.topSongs, 0, `Songs by ${primaryArtistName}`);
        flashToast(`Playing ${primaryArtistName} mix`);
        return;
      }
      handleOpenArtistPage(primaryArtistName, artistProfile?.id || matchedArtistRef?.id);
      return;
    }

    if (mode === 'similar-artist') {
      const res = await searchMusicTracks(`${primaryArtistName} hits`, 12).catch(() => ({ tracks: [] }));
      if (res.tracks.length > 0 && onPlayTracks) {
        onPlayTracks(res.tracks, 0, `Similar to ${primaryArtistName}`);
        flashToast(`Playing similar to ${primaryArtistName}`);
        return;
      }
    }

    const tid = track.track_id || track.id;
    const suggestions = await fetchSongSuggestions(tid, 12, track.title, track.artist).catch(() => []);
    if (suggestions.length > 0 && onPlayTracks) {
      onPlayTracks(suggestions, 0, `Similar to ${track.title}`);
      flashToast(`Playing similar to ${track.title}`);
      return;
    }
    handleOpenArtistPage(primaryArtistName, artistProfile?.id || matchedArtistRef?.id);
  };

  const speeds = [0.5, 1, 1.5, 2];
  const activeLyricText =
    syncedLines.length > 0
      ? syncedLines[activeLineIdx >= 0 ? activeLineIdx : 0]?.text || ''
      : plainLyrics?.split('\n').map((l) => l.trim()).find(Boolean) || '';
  const displayLyricLine = activeLyricText
    ? romanizeLyrics
      ? romanizeLyricsText(activeLyricText)
      : activeLyricText
    : '';

  const artistNames = (track.artist || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const creditsRows = (showAllCredits ? artistNames : artistNames.slice(0, 3)).map((name, idx) => {
    const refMatch = track.artistRefs?.find(
      (r) => r.name.trim().toLowerCase() === name.toLowerCase()
    );
    return {
      name,
      id: refMatch?.id || (idx === 0 ? artistProfile?.id : undefined),
      role: idx === 0 ? 'Main Artist' : 'Featured Artist',
      cover: idx === 0 ? artistProfile?.coverUrl || track.coverUrl : track.coverUrl,
    };
  });

  const slideGap = 20;
  const stride = posterWidth + slideGap;
  const carouselOffsetX = -stride + posterDragX;
  const artistBannerUrl = artistProfile?.coverUrl || track.coverUrl || '/pwa-512x512.png';
  const monthlyListeners = formatCompactListeners(artistProfile?.fanCount);
  const exploreCards = [
    {
      key: 'artist',
      label: `Songs by ${primaryArtistName}`,
      image: artistBannerUrl,
    },
    {
      key: 'similar-artist',
      label: `Similar to ${primaryArtistName}`,
      image:
        artistProfile?.topAlbums?.[0]?.coverUrl ||
        artistProfile?.topSongs?.[1]?.coverUrl ||
        nextTrack?.coverUrl ||
        track.coverUrl ||
        '/pwa-512x512.png',
    },
    {
      key: 'similar-track',
      label: `Similar to ${track.title}`,
      image: nextTrack?.coverUrl || prevTrack?.coverUrl || track.coverUrl || '/pwa-512x512.png',
    },
  ] as const;

  const rawBio = (artistProfile?.bio || '').trim();
  const cleanArtistBio =
    rawBio && !/^artist\s*[•·-]\s*[\d,.]+\s*listeners$/i.test(rawBio)
      ? rawBio
      : `${primaryArtistName} is featured on "${track.album || track.title}". Listen to top songs, playlists, and curated mixes ad-free on Travel Moods.`;

  const showFullScreenCanvas = Boolean(isOpen && canvasEnabled && isCanvasVideoReady);
  const displayScrubCurrent =
    scrubPreviewPct !== null && duration > 0 ? (scrubPreviewPct / 100) * duration : currentTime;

  const isSheetTransformed = sheetAnimState !== 'idle' || sheetDragY > 0;
  const sheetTranslate =
    sheetDragY > 0
      ? `translateY(${sheetDragY}px)`
      : undefined;

  return (
    <div
      ref={sheetRef}
      data-tm-now-playing="true"
      onScroll={(e) => setIsScrolledPastHero(e.currentTarget.scrollTop > 260)}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && !sheetHasEntered) {
          setSheetHasEntered(true);
        }
      }}
      className={`fixed inset-0 z-50 overflow-y-auto overflow-x-hidden overscroll-none text-white no-scrollbar ${
        !sheetHasEntered && sheetDragY === 0 && sheetAnimState !== 'closing'
          ? 'animate-tm-nowplaying-up'
          : ''
      }`}
      style={{
        background: `linear-gradient(180deg, ${coverPalette.primaryHex} 0%, ${coverPalette.ambientHex} 38%, #121212 64%, #0b0b0b 100%)`,
        transform: sheetTranslate,
        borderTopLeftRadius: sheetDragY > 0 ? '20px' : '0px',
        borderTopRightRadius: sheetDragY > 0 ? '20px' : '0px',
        transition: isDraggingSheet
          ? 'none'
          : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), background 600ms ease',
        willChange: isSheetTransformed || !sheetHasEntered ? 'transform' : 'auto',
      }}
    >
      {/* Top Android Status Bar Scrim when scrolled */}
      <div
        aria-hidden="true"
        className="lg:hidden sticky top-0 inset-x-0 z-20 h-[var(--tm-safe-top)] -mb-[var(--tm-safe-top)] bg-gradient-to-b from-black/80 via-black/45 to-transparent pointer-events-none"
      />

      {/* Sticky Scrolled Top Transport Bar (Exact Spotify Pics 5 & 6 when scrolling Lyrics/About/Credits) */}
      <div
        data-no-sheet-drag
        style={{ backgroundColor: coverPalette.ambientHex }}
        className={`fixed top-0 inset-x-0 z-30 transition-all duration-200 ${
          isScrolledPastHero
            ? 'opacity-100 translate-y-0 pointer-events-auto shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
            : 'opacity-0 -translate-y-3 pointer-events-none'
        }`}
      >
        <div className="max-w-lg mx-auto px-4 pt-[calc(max(10px,var(--tm-safe-top))+10px)] pb-2.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={animateCloseDown}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <MiniMarqueeText
              text={track.title}
              trackKey={`npm-sticky-${track.id}-title`}
              isPlaying={isPlaying}
              alwaysScroll
              className="text-[14px] font-bold text-white leading-tight"
            />
            <MiniMarqueeText
              as="p"
              text={track.artist}
              trackKey={`npm-sticky-${track.id}-artist`}
              isPlaying={isPlaying}
              alwaysScroll
              className="text-[12px] text-white/75 leading-tight mt-0.5"
            />
          </button>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onToggleLike(track)}
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                isLiked
                  ? 'bg-[#1ed760] text-black'
                  : 'border-[1.8px] border-white/80 text-white hover:bg-white/10'
              }`}
            >
              {isLiked ? <Check className="w-4 h-4 stroke-[3]" /> : <Plus className="w-4 h-4 stroke-[2.2]" />}
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="p-1.5 text-white cursor-pointer active:scale-95 transition-transform"
            >
              {isBuffering ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current" />
              )}
            </button>
          </div>
        </div>
        <div className="h-[2px] w-full bg-white/15 overflow-hidden">
          <div
            className="h-full bg-white transition-all duration-150"
            style={{ width: `${Math.max(0, Math.min(100, progress || 0))}%` }}
          />
        </div>
      </div>

      {/* Upper Now Playing Hero (Full-Bleed Spotify Canvas Video Stage when available, or Classic Poster Carousel) */}
      <div className="relative w-full overflow-hidden">
        {isOpen && canvasEnabled && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-200 ${
              showFullScreenCanvas ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <CanvasVideoArt
              track={track}
              isVisible={isOpen && canvasEnabled}
              isPlaying={isPlaying}
              showFallbackImg={false}
              onVideoReadyChange={handleCanvasReadyChange}
              className="w-full h-full object-cover object-center"
            />
            <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/55 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[48%] bg-gradient-to-t from-[#121212] via-[#121212]/60 to-transparent" />
          </div>
        )}

        <div className="relative z-10 max-w-lg mx-auto px-5 pt-[calc(max(10px,var(--tm-safe-top))+8px)] pb-2 flex flex-col min-h-[calc(100dvh-64px)] justify-between gap-1.5">
          {/* Top Bar (Pull down anywhere here or at scrollTop=0 to dismiss) */}
          <div
            ref={headerDragZoneRef}
            className="flex items-center justify-between gap-3 py-1"
          >
            <button
              type="button"
              onClick={animateCloseDown}
              aria-label="Close Now Playing"
              className="p-2 -ml-2 rounded-full hover:bg-white/10 transition-colors cursor-pointer text-white"
            >
              <ChevronDown className="w-6 h-6" />
            </button>
            <div className="text-center min-w-0 flex-1 select-none">
              <p className="text-[11px] font-medium tracking-wide text-white/75 truncate">
                Playing from Album
              </p>
              <p className="text-xs font-bold text-white truncate">
                {track.album || 'Travel Moods'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowMoreSheet(true)}
              aria-label="More options"
              className="p-2 -mr-2 rounded-full hover:bg-white/10 transition-colors cursor-pointer text-white"
              title="More options (EQ, Speed, Crossfade, Download)"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          </div>

          {/* Middle Stage: Swipeable Square Poster Carousel OR Full-Screen Canvas Open Window */}
          <div
            ref={posterStageRef}
            className={
              showFullScreenCanvas
                ? 'relative w-full flex-1 min-h-[26dvh] select-none touch-pan-y flex items-center justify-center animate-tm-np-poster-rise'
                : 'relative w-full max-w-[min(100%,35dvh)] sm:max-w-[min(100%,38dvh)] mx-auto my-auto overflow-hidden rounded-xl select-none touch-pan-y animate-tm-np-poster-rise'
            }
          >
            {showFullScreenCanvas ? (
              <div
                aria-hidden="true"
                className="w-full h-full"
                style={{
                  transform: `translate3d(${posterDragX * 0.28}px, 0, 0)`,
                  opacity: posterDragX !== 0 ? Math.max(0.55, 1 - Math.abs(posterDragX) / 280) : 1,
                  transition: posterAnimating ? 'transform 210ms ease-out, opacity 210ms ease-out' : 'none',
                }}
              />
            ) : (
              <div
                className="flex items-center"
                style={{
                  gap: `${slideGap}px`,
                  width: `${stride * 3}px`,
                  transform: `translate3d(${carouselOffsetX}px, 0, 0)`,
                  transition: posterSuppressAnim
                    ? 'none'
                    : posterAnimating
                    ? 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'none',
                  willChange: 'transform',
                }}
              >
                {/* Slide 0: Previous Track Poster */}
                <div
                  style={{ width: `${posterWidth}px`, height: `${posterWidth}px` }}
                  className="shrink-0 rounded-xl overflow-hidden shadow-2xl bg-[#181818]"
                >
                  {prevTrack ? (
                    <img
                      src={prevTrack.coverUrl || '/pwa-512x512.png'}
                      alt={prevTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-white/5" />
                  )}
                </div>

                {/* Slide 1: Active Track Poster */}
                <div
                  style={{ width: `${posterWidth}px`, height: `${posterWidth}px` }}
                  className="shrink-0 rounded-xl overflow-hidden shadow-[0_18px_45px_rgba(0,0,0,0.55)] bg-black/30"
                >
                  <img
                    src={track.coverUrl || '/pwa-512x512.png'}
                    alt={track.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = '/pwa-512x512.png';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>

                {/* Slide 2: Next Track Poster */}
                <div
                  style={{ width: `${posterWidth}px`, height: `${posterWidth}px` }}
                  className="shrink-0 rounded-xl overflow-hidden shadow-2xl bg-[#181818]"
                >
                  {nextTrack ? (
                    <img
                      src={nextTrack.coverUrl || '/pwa-512x512.png'}
                      alt={nextTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-white/5" />
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3.5">
            {/* Video-Style Smooth 3-Line Vertical Sliding Lyrics Carousel (Prev / Active / Next) */}
            {syncedLines.length > 0 ? (
              <div className="w-full h-[108px] overflow-hidden relative px-2">
                <div
                  className="will-change-transform transition-transform duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    transform: `translate3d(0, ${(1 - (activeLineIdx < 0 ? 0 : activeLineIdx + 1)) * 36}px, 0)`,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowFullLyrics(true)}
                    className={`h-[36px] w-full flex items-center justify-center text-center transition-all duration-[750ms] cursor-pointer ${
                      activeLineIdx < 0
                        ? 'opacity-100 scale-[1.04] text-sm sm:text-base font-bold text-white/95 tracking-widest'
                        : 'opacity-40 scale-95 text-xs text-white/70'
                    }`}
                  >
                    <span>♪ • • • ♪</span>
                  </button>
                  {syncedLines.map((line, idx) => {
                    const visualIndex = idx + 1;
                    const activeVisual = activeLineIdx < 0 ? 0 : activeLineIdx + 1;
                    const isActive = visualIndex === activeVisual;
                    const isNear = Math.abs(visualIndex - activeVisual) === 1;
                    return (
                      <button
                        key={`np-teaser-${line.time}-${idx}`}
                        type="button"
                        onClick={() => {
                          if (isActive) setShowFullLyrics(true);
                          else onSeekSeconds(line.time);
                        }}
                        className={`h-[36px] w-full flex items-center justify-center text-center transition-all duration-[750ms] cursor-pointer ${
                          isActive
                            ? 'opacity-100 scale-[1.04] text-sm sm:text-base font-extrabold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]'
                            : isNear
                            ? 'opacity-45 scale-95 text-xs sm:text-sm font-medium text-white/90'
                            : 'opacity-0 scale-90 text-xs text-white/70 pointer-events-none'
                        }`}
                      >
                        <span className="truncate max-w-full px-2">
                          {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              displayLyricLine && (
                <button
                  type="button"
                  onClick={() => setShowFullLyrics(true)}
                  className="w-full text-center pt-0.5 cursor-pointer group"
                >
                  <p className="text-[14px] sm:text-[15px] font-bold text-white truncate transition-opacity duration-300 group-hover:opacity-85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
                    {displayLyricLine}
                  </p>
                </button>
              )
            )}

            {/* Title, Artist & Circular + / Check Button (Shows 44px Mini Cover Badge beside Title when Canvas is full-screen, matching Spotify Pic 2) */}
            <div className="flex items-center justify-between gap-3 pt-0.5">
              {showFullScreenCanvas && (
                <img
                  src={track.coverUrl || '/pwa-512x512.png'}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = '/pwa-512x512.png';
                  }}
                  className="w-11 h-11 rounded-md object-cover shadow-lg border border-white/10 shrink-0"
                />
              )}
              <div className="min-w-0 flex-1 overflow-hidden">
                <MiniMarqueeText
                  as="h2"
                  text={track.title}
                  trackKey={`npm-${track.id}-title`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  title={track.title}
                  className="text-[22px] sm:text-2xl font-bold text-white leading-tight tracking-tight"
                />
                <MiniMarqueeText
                  as="p"
                  text={track.artist}
                  trackKey={`npm-${track.id}-artist`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  title={track.artist}
                  className="text-[15px] text-white/75 mt-0.5"
                >
                  <ArtistLinks
                    artist={track.artist}
                    artistRefs={track.artistRefs}
                    onAfterNavigate={animateCloseDown}
                  />
                </MiniMarqueeText>
              </div>
              <button
                type="button"
                onClick={() => onToggleLike(track)}
                aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 ${
                  isLiked
                    ? 'bg-[#1ed760] text-black shadow-lg'
                    : 'border-[1.8px] border-white/80 text-white hover:border-white hover:bg-white/10'
                }`}
              >
                {isLiked ? <Check className="w-5 h-5 stroke-[3]" /> : <Plus className="w-5 h-5 stroke-[2.2]" />}
              </button>
            </div>

            {/* Seekbar (Scrub-Preview while dragging, Commit on release to prevent ExoPlayer bounce) */}
            <div data-no-sheet-drag className="space-y-1">
              <ScrubSeekSlider
                progress={progress}
                onScrubStart={onScrubStart}
                onScrubPreviewPct={setScrubPreviewPct}
                onSeekCommitPct={onSeekPct}
                onScrubEnd={onScrubEnd}
                className="w-full accent-white cursor-pointer h-1.5 touch-none"
              />
              <div className="flex justify-between text-[11px] font-medium tabular-nums text-white/70">
                <span>{formatClock(displayScrubCurrent)}</span>
                <span>{formatClock(duration)}</span>
              </div>
            </div>

            {/* Primary Transport Row (Exact Spotify Pic 3: Shuffle | Prev | Play/Pause | Next | Sleep Timer) */}
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Shuffle"
                className={`relative p-2 rounded-full cursor-pointer transition-colors ${
                  isShuffle ? 'text-[#1ed760]' : 'text-white/85 hover:text-white'
                }`}
                title="Shuffle"
              >
                <Shuffle className="w-6 h-6" />
                {isShuffle && (
                  <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#1ed760]" />
                )}
              </button>
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous"
                className="p-2 rounded-full text-white active:scale-90 transition-transform cursor-pointer"
                title="Previous"
              >
                <SkipBack className="w-8 h-8 fill-current" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isBuffering ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-7 h-7 fill-current" />
                ) : (
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next"
                className="p-2 rounded-full text-white active:scale-90 transition-transform cursor-pointer"
                title="Next"
              >
                <SkipForward className="w-8 h-8 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => setShowSleepOptions((p) => !p)}
                aria-label="Sleep Timer"
                className={`relative p-2 rounded-full cursor-pointer transition-colors ${
                  sleepTimerDisplay ? 'text-[#1ed760]' : 'text-white/85 hover:text-white'
                }`}
                title={sleepTimerDisplay ? `Sleep timer: ${sleepTimerDisplay}` : 'Sleep timer'}
              >
                <Timer className="w-6 h-6" />
                {sleepTimerDisplay && (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[9px] font-bold text-[#1ed760] whitespace-nowrap">
                    {sleepTimerDisplay}
                  </span>
                )}
              </button>
            </div>

            {/* Minimal Bottom Accessory Row (Spotify Pic 1 & Pic 2: Left Connected Device / Speaker | Right Download + Share + Queue) */}
            <div className="flex items-center justify-between px-1 pt-0.5 gap-3">
              <button
                type="button"
                data-tm-np-audio-output="true"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenAudioOutput?.();
                }}
                aria-label={audioOutput.isExternal ? `Playing on ${audioOutput.name}` : 'Connect to a device'}
                className="inline-flex items-center gap-2 py-1 pr-2 rounded-full cursor-pointer transition-colors text-white/85 hover:text-white flex-1 min-w-0"
              >
                <AudioOutputIcon device={audioOutput} className="w-[18px] h-[18px] shrink-0" />
                {audioOutput.isExternal && (
                  <span className="text-[12.5px] font-medium text-[#1ed760] truncate">
                    {audioOutput.name}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-3.5 shrink-0">
                <button
                  type="button"
                  disabled={isDownloadingTrack || (!downloadableUrl && !isTrackDownloadedOffline)}
                  onClick={handleDownload}
                  aria-label={isTrackDownloadedOffline ? 'Saved offline' : 'Download'}
                  className={`inline-flex items-center gap-1 p-1.5 rounded-full cursor-pointer transition-colors disabled:opacity-40 ${
                    isTrackDownloadedOffline ? 'text-[#1ed760]' : 'text-white/80 hover:text-white'
                  }`}
                  title={
                    isTrackDownloadedOffline
                      ? 'Saved offline (tap to remove)'
                      : isNativeQueueAvailable()
                      ? 'Save for offline playback'
                      : 'Download'
                  }
                >
                  {isDownloadingTrack || downloadProgressPct !== null ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : isTrackDownloadedOffline ? (
                    <Check className="w-5 h-5 stroke-[2.6]" />
                  ) : (
                    <Download className="w-5 h-5" />
                  )}
                  {downloadProgressPct !== null && (
                    <span className="text-[11px] font-mono">{downloadProgressPct}%</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowShareOptions((p) => !p)}
                  aria-label="Share"
                  className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                    showShareOptions ? 'text-[#1ed760]' : 'text-white/80 hover:text-white'
                  }`}
                  title="Share"
                >
                  <Share2 className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenQueue();
                  }}
                  aria-label="Open Queue"
                  className="p-1.5 rounded-full text-white/80 hover:text-white cursor-pointer transition-colors"
                  title="Go to Queue"
                >
                  <ListMusic className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Transient Share / Timer / FX Drawers when explicitly tapped */}
            {shareToast && (
              <p className="text-center text-xs font-medium text-[#1ed760]">{shareToast}</p>
            )}

            {showShareOptions && !showFullLyrics && (
              <div className="flex items-center justify-center gap-2 flex-wrap p-2.5 rounded-2xl bg-black/55 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    const { shareText, shareUrl } = getSongSharePayload();
                    openWhatsAppShare(shareText, shareUrl);
                    setShowShareOptions(false);
                    flashToast('Opened WhatsApp share');
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-[#25D366] hover:brightness-110 text-black text-xs font-bold cursor-pointer"
                >
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const { shareUrl } = getSongSharePayload();
                    const ok = await copyShareLink(shareUrl);
                    setShowShareOptions(false);
                    flashToast(ok ? 'Link copied!' : 'Copy failed');
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                >
                  Copy Link
                </button>
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const { shareText, shareUrl } = getSongSharePayload();
                      setShowShareOptions(false);
                      await nativeShare(track.title, shareText, shareUrl);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                  >
                    More
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-5 mt-0 pb-[max(2.25rem,var(--tm-safe-bottom))] space-y-5">

        {/* Scrollable Spotify Card 1: Adaptive Cover-Colored Lyrics Preview (Peeks cleanly at bottom of 100dvh, Pics 1 & 2) */}
        {(syncedLines.length > 0 || Boolean(plainLyrics) || lyricsLoading) && (
          <section
            data-tm-np-lyrics-peek="true"
            style={{ backgroundColor: coverPalette.lyricsBg }}
            className="rounded-2xl px-4 pt-3.5 pb-5 sm:p-5 space-y-5 shadow-xl transition-colors duration-500 animate-tm-np-lyrics-peek-rise"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-white">Lyrics preview</h3>
              <button
                type="button"
                onClick={toggleRomanizeLyrics}
                aria-label="Romanize lyrics"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  romanizeLyrics
                    ? 'bg-white text-black'
                    : 'bg-black/25 hover:bg-black/40 text-white'
                }`}
                title="Romanize Hindi/Devanagari lyrics to Hinglish"
              >
                <Languages className="w-4 h-4" />
              </button>
            </div>

            {lyricsLoading ? (
              <p className="text-sm text-white/70 py-4">Loading synced lyrics...</p>
            ) : syncedLines.length > 0 ? (
              <div
                onClick={() => setShowFullLyrics(true)}
                className="space-y-2.5 cursor-pointer"
              >
                {(() => {
                  const baseIdx = Math.max(0, activeLineIdx >= 0 ? activeLineIdx : 0);
                  const sliceStart = Math.max(0, baseIdx - 1);
                  return syncedLines.slice(sliceStart, sliceStart + 5).map((line, i) => {
                    const globalIdx = sliceStart + i;
                    const isHighlighted =
                      globalIdx <= (activeLineIdx >= 0 ? activeLineIdx : 0);
                    return (
                      <p
                        key={`np-lyr-${line.time}-${globalIdx}`}
                        className={`text-[17px] leading-[1.32] font-extrabold transition-colors duration-300 ${
                          isHighlighted ? 'text-white' : 'text-white/55'
                        }`}
                      >
                        {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                      </p>
                    );
                  });
                })()}
              </div>
            ) : plainLyrics ? (
              <div
                onClick={() => setShowFullLyrics(true)}
                className="space-y-2 cursor-pointer"
              >
                {plainLyrics
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .slice(0, 5)
                  .map((line, idx) => (
                    <p
                      key={`np-plain-${idx}`}
                      className={`text-[17px] leading-[1.32] font-extrabold ${
                        idx < 2 ? 'text-white' : 'text-white/60'
                      }`}
                    >
                      {romanizeLyrics ? romanizeLyricsText(line) : line}
                    </p>
                  ))}
              </div>
            ) : null}

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowFullLyrics(true)}
                className="px-4 py-1.5 rounded-full bg-white hover:scale-105 active:scale-95 text-black text-xs font-bold cursor-pointer transition-transform shadow"
              >
                Show lyrics
              </button>
            </div>
          </section>
        )}

        {/* Scrollable Spotify Card 2: About the artist (Pic 5) */}
        <section className="rounded-2xl bg-[#1f1f1f] overflow-hidden shadow-xl">
          <div
            role="button"
            tabIndex={0}
            onClick={() =>
              handleOpenArtistPage(primaryArtistName, artistProfile?.id || matchedArtistRef?.id)
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleOpenArtistPage(primaryArtistName, artistProfile?.id || matchedArtistRef?.id);
              }
            }}
            className="relative h-56 w-full bg-[#282828] overflow-hidden cursor-pointer group"
          >
            <img
              src={artistBannerUrl}
              alt={primaryArtistName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-[50%_20%] group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/75 p-4 flex flex-col justify-between">
              <h3 className="text-[15px] font-bold text-white drop-shadow">About the artist</h3>
            </div>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  handleOpenArtistPage(primaryArtistName, artistProfile?.id || matchedArtistRef?.id)
                }
                className="min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-lg font-bold text-white truncate">
                    {artistProfile?.name || primaryArtistName}
                  </span>
                  <BadgeCheck className="w-4 h-4 text-[#1ed760] shrink-0" />
                </div>
                <p className="text-xs text-[#b3b3b3] mt-0.5">
                  {monthlyListeners
                    ? `${monthlyListeners} monthly listeners`
                    : 'Verified Artist • Travel Moods'}
                </p>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleToggleFollowArtist(
                    primaryArtistName,
                    artistProfile?.id || matchedArtistRef?.id,
                    artistBannerUrl
                  )
                }
                className={`px-4 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer transition-all ${
                  isArtistFollowed(primaryArtistName, artistProfile?.id || matchedArtistRef?.id)
                    ? 'border border-[#1ed760] text-[#1ed760] hover:bg-[#1ed760]/10'
                    : 'border border-white/40 hover:border-white text-white'
                }`}
              >
                {isArtistFollowed(primaryArtistName, artistProfile?.id || matchedArtistRef?.id)
                  ? 'Following'
                  : 'Follow'}
              </button>
            </div>

            <div className="text-xs text-[#b3b3b3] leading-relaxed">
              <p className={expandBio ? '' : 'line-clamp-3'}>
                {cleanArtistBio}
              </p>
              <button
                type="button"
                onClick={() => setExpandBio((p) => !p)}
                className="mt-1 text-white font-bold cursor-pointer"
              >
                {expandBio ? 'show less' : 'see more'}
              </button>
            </div>
          </div>
        </section>

        {/* Scrollable Spotify Card 3: Credits (Pics 5 & 6) */}
        {creditsRows.length > 0 && (
          <section className="rounded-2xl bg-[#1f1f1f] p-4 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-white">Credits</h3>
              {artistNames.length > 3 && (
                <button
                  type="button"
                  onClick={() => setShowAllCredits((p) => !p)}
                  className="text-xs font-bold text-[#1ed760] cursor-pointer"
                >
                  {showAllCredits ? 'Show less' : 'Show all'}
                </button>
              )}
            </div>

            <div className="space-y-3.5">
              {creditsRows.map((row, idx) => {
                const followed = isArtistFollowed(row.name, row.id);
                return (
                  <div key={`cred-${row.name}-${idx}`} className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => handleOpenArtistPage(row.name, row.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-sm font-bold text-white truncate">{row.name}</p>
                      <p className="text-xs text-[#b3b3b3] truncate">{row.role}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleFollowArtist(row.name, row.id, row.cover)}
                      className={`px-4 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer transition-all ${
                        followed
                          ? 'border border-[#1ed760] text-[#1ed760] hover:bg-[#1ed760]/10'
                          : 'border border-white/40 hover:border-white text-white'
                      }`}
                    >
                      {followed ? 'Following' : 'Follow'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Scrollable Spotify Card 4: Explore [Artist] (Pic 6) */}
        <section className="rounded-2xl bg-[#1f1f1f] p-4 space-y-3 shadow-xl">
          <h3 className="text-[15px] font-bold text-white">Explore {primaryArtistName}</h3>
          <div className="grid grid-cols-3 gap-2.5">
            {exploreCards.map((card) => (
              <button
                key={card.key}
                type="button"
                onClick={() => void handleExploreTilePlay(card.key)}
                className="relative aspect-[3/4] rounded-xl overflow-hidden bg-[#282828] text-left cursor-pointer group active:scale-[0.98] transition-transform"
              >
                <img
                  src={card.image}
                  alt={card.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent p-2.5 flex items-end">
                  <p className="text-[11px] font-bold text-white leading-tight line-clamp-2 drop-shadow">
                    {card.label}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Immersive Full-Screen Synced Lyrics Viewer (Exact Spotify Pic 3 on tapping Show lyrics / See more) */}
      {showFullLyrics && (
        <div
          data-no-sheet-drag
          style={{ backgroundColor: coverPalette.lyricsBg }}
          className="fixed inset-0 z-[70] flex flex-col text-white"
        >
          <div className="px-4 pt-[calc(max(8px,var(--tm-safe-top))+6px)] pb-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/25 to-transparent shrink-0">
            <button
              type="button"
              onClick={() => setShowFullLyrics(false)}
              aria-label="Close full lyrics"
              className="p-2 -ml-1 rounded-full hover:bg-white/10 text-white cursor-pointer"
            >
              <ChevronDown className="w-6 h-6" />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="text-[15px] font-bold text-white truncate">{track.title}</p>
              <p className="text-xs font-medium text-white/75 truncate">{track.artist}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleRomanizeLyrics}
                aria-label="Romanize lyrics"
                title="Romanize Hindi/Devanagari lyrics to Hinglish"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  romanizeLyrics ? 'bg-white text-black' : 'hover:bg-white/10 text-white'
                }`}
              >
                <Languages className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowMoreSheet(true)}
                aria-label="More options"
                className="w-9 h-9 rounded-full hover:bg-white/10 text-white flex items-center justify-center cursor-pointer"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            ref={fullLyricsRef}
            className="flex-1 overflow-y-auto px-6 py-4 space-y-4 no-scrollbar"
          >
            {syncedLines.length > 0 ? (
              syncedLines.map((line, idx) => {
                const isActive = idx === activeLineIdx || (activeLineIdx < 0 && idx === 0);
                return (
                  <button
                    key={`fl-${line.time}-${idx}`}
                    ref={isActive ? activeFullLineRef : null}
                    type="button"
                    onClick={() => onSeekSeconds(line.time)}
                    className={`block w-full text-left text-[22px] sm:text-[24px] leading-[1.35] font-extrabold tracking-[-0.01em] transition-colors duration-300 cursor-pointer ${
                      isActive
                        ? 'text-white'
                        : idx < activeLineIdx
                        ? 'text-white/85'
                        : 'text-white/45 hover:text-white/80'
                    }`}
                  >
                    {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                  </button>
                );
              })
            ) : plainLyrics ? (
              plainLyrics
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .map((line, idx) => (
                  <p
                    key={`fl-plain-${idx}`}
                    className="text-[22px] sm:text-[24px] leading-[1.36] font-extrabold tracking-[-0.01em] text-white/95"
                  >
                    {romanizeLyrics ? romanizeLyricsText(line) : line}
                  </p>
                ))
            ) : (
              <p className="text-lg font-bold text-white/70 py-8 text-center">
                No lyrics available for this track.
              </p>
            )}
          </div>

          <div className="px-5 pt-3 pb-[max(1.25rem,var(--tm-safe-bottom))] bg-gradient-to-t from-black/45 via-black/20 to-transparent space-y-3 shrink-0">
            <div className="space-y-1">
              <ScrubSeekSlider
                progress={progress}
                onScrubStart={onScrubStart}
                onScrubPreviewPct={setScrubPreviewPct}
                onSeekCommitPct={onSeekPct}
                onScrubEnd={onScrubEnd}
                className="w-full accent-white cursor-pointer h-1.5 touch-none"
              />
              <div className="flex justify-between text-[11px] font-medium tabular-nums text-white/75">
                <span>{formatClock(displayScrubCurrent)}</span>
                <span>{formatClock(duration)}</span>
              </div>
            </div>

            <div className="relative flex items-center justify-center pt-0.5">
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center shadow-xl cursor-pointer hover:scale-105 active:scale-95 transition-transform"
              >
                {isBuffering ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-6 h-6 fill-current" />
                ) : (
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowShareOptions((p) => !p)}
                aria-label="Share song"
                className={`absolute right-0 p-2 rounded-full cursor-pointer transition-colors ${
                  showShareOptions ? 'text-[#1ed760]' : 'text-white/85 hover:text-white'
                }`}
                title="Share"
              >
                <Share2 className="w-5 h-5" />
              </button>
            </div>
          </div>

          {showShareOptions && (
            <div
              onClick={() => setShowShareOptions(false)}
              className="fixed inset-0 z-[90] bg-black/65 backdrop-blur-[2px] flex flex-col justify-end"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg mx-auto rounded-t-3xl bg-[#212121] border-t border-white/10 p-5 pb-[max(1.5rem,var(--tm-safe-bottom))] space-y-3 shadow-2xl"
              >
                <p className="text-sm font-bold text-white text-center">Share &ldquo;{track.title}&rdquo;</p>
                <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const { shareText, shareUrl } = getSongSharePayload();
                      openWhatsAppShare(shareText, shareUrl);
                      setShowShareOptions(false);
                      flashToast('Opened WhatsApp share');
                    }}
                    className="px-4 py-2 rounded-full bg-[#25D366] text-black text-xs font-bold cursor-pointer"
                  >
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const { shareUrl } = getSongSharePayload();
                      const ok = await copyShareLink(shareUrl);
                      setShowShareOptions(false);
                      flashToast(ok ? 'Link copied!' : 'Copy failed');
                    }}
                    className="px-4 py-2 rounded-full bg-white/15 text-white text-xs font-bold cursor-pointer"
                  >
                    Copy Link
                  </button>
                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const { shareText, shareUrl } = getSongSharePayload();
                        setShowShareOptions(false);
                        await nativeShare(track.title, shareText, shareUrl);
                      }}
                      className="px-4 py-2 rounded-full bg-white/15 text-white text-xs font-bold cursor-pointer"
                    >
                      More
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clean Three-Dot More Options Bottom Sheet (Keeps Repeat, EQ, Crossfade, Speed, Canvas, Download, View Artist accessible without cluttering the screen) */}
      {showMoreSheet && (
        <div
          data-no-sheet-drag
          onClick={() => setShowMoreSheet(false)}
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-[2px] flex flex-col justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg mx-auto rounded-t-3xl bg-[#212121] border-t border-white/10 p-5 pb-[max(1.5rem,var(--tm-safe-bottom))] space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={track.coverUrl || '/pwa-512x512.png'}
                  alt={track.title}
                  className="w-11 h-11 rounded object-cover shrink-0 bg-[#282828]"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{track.title}</p>
                  <p className="text-xs text-[#b3b3b3] truncate">{track.artist}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreSheet(false)}
                aria-label="Close options"
                className="p-2 rounded-full hover:bg-white/10 text-[#b3b3b3] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5 text-sm">
              <button
                type="button"
                onClick={onCycleRepeat}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-5 h-5 text-[#1ed760]" />
                  ) : (
                    <Repeat className={`w-5 h-5 ${repeatMode !== 'off' ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
                  )}
                  <span className="font-semibold">Repeat Mode</span>
                </span>
                <span className="text-xs font-mono text-[#1ed760] uppercase">{repeatMode}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowEqOptions((p) => !p)}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <SlidersHorizontal className={`w-5 h-5 ${eqPreset !== 'flat' ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
                  <span className="font-semibold">Equalizer</span>
                </span>
                <span className="text-xs font-mono text-[#b3b3b3]">{EQ_PRESETS[eqPreset].label}</span>
              </button>

              {showEqOptions && (
                <div className="flex items-center gap-2 flex-wrap px-3 py-2">
                  {(Object.keys(EQ_PRESETS) as EqPresetKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onChangeEq(key)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                        eqPreset === key ? 'bg-[#1ed760] text-black' : 'bg-white/10 text-white'
                      }`}
                    >
                      {EQ_PRESETS[key].label}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setCanvasEnabled((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem('tm_canvas_enabled', next ? '1' : '0');
                      window.dispatchEvent(new CustomEvent('travel-moods-canvas-updated', { detail: next }));
                    } catch {
                      // Ignore
                    }
                    return next;
                  });
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Film className={`w-5 h-5 ${canvasEnabled ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
                  <span className="font-semibold">Canvas Video Loops</span>
                </span>
                <span className={`text-xs font-mono ${canvasEnabled ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`}>
                  {canvasEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleCrossfade}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Sparkles className={`w-5 h-5 ${crossfadeEnabled ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
                  <span className="font-semibold">Crossfade (3s)</span>
                </span>
                <span className={`text-xs font-mono ${crossfadeEnabled ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`}>
                  {crossfadeEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextIdx = (speeds.indexOf(playbackSpeed) + 1) % speeds.length;
                  onChangeSpeed(speeds[nextIdx]);
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Gauge className="w-5 h-5 text-[#b3b3b3]" />
                  <span className="font-semibold">Playback Speed</span>
                </span>
                <span className="text-xs font-mono text-white">{playbackSpeed}x</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreSheet(false);
                  void handleDownload();
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Download className={`w-5 h-5 ${isTrackDownloadedOffline ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
                  <span className="font-semibold">
                    {isTrackDownloadedOffline ? 'Saved Offline (Remove)' : 'Save Offline / Download'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreSheet(false);
                  handleOpenArtistPage(primaryArtistName, artistProfile?.id || matchedArtistRef?.id);
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <UserRound className="w-5 h-5 text-[#b3b3b3]" />
                  <span className="font-semibold">Go to Artist ({primaryArtistName})</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spotify-Style Slide-Up Sleep Timer Bottom Sheet (Pic 2) */}
      {showSleepOptions && (
        <div
          data-no-sheet-drag
          data-tm-sleep-sheet-backdrop="true"
          onClick={() => {
            setShowSleepOptions(false);
            setSleepSheetDragY(0);
          }}
          className="fixed inset-0 z-[95] bg-black/65 flex flex-col justify-end items-center animate-tm-backdrop-fade"
        >
          <div
            data-tm-sleep-sheet="true"
            onClick={(e) => e.stopPropagation()}
            style={{
              transform: sleepSheetDragY > 0 ? `translate3d(0, ${sleepSheetDragY}px, 0)` : undefined,
              transition: sleepSheetDragY > 0 ? 'none' : undefined,
            }}
            className="w-full max-w-lg rounded-t-2xl bg-[#1f1f1f] text-white shadow-2xl overflow-hidden pb-[max(1.25rem,var(--tm-safe-bottom))] animate-tm-saved-sheet-up"
          >
            {/* Drag handle pill (drag down to dismiss) */}
            <div
              onTouchStart={(e) => {
                sleepTouchStartYRef.current = e.touches[0]?.clientY ?? null;
              }}
              onTouchMove={(e) => {
                if (sleepTouchStartYRef.current === null) return;
                const dy = (e.touches[0]?.clientY ?? sleepTouchStartYRef.current) - sleepTouchStartYRef.current;
                if (dy > 0) setSleepSheetDragY(Math.min(240, dy));
              }}
              onTouchEnd={() => {
                if (sleepSheetDragY > 65) {
                  setShowSleepOptions(false);
                }
                setSleepSheetDragY(0);
                sleepTouchStartYRef.current = null;
              }}
              className="w-full pt-2.5 pb-1 flex justify-center touch-none cursor-grab active:cursor-grabbing"
            >
              <span className="w-9 h-1 rounded-full bg-white/30" />
            </div>

            <div className="px-5 pt-2 pb-3.5 border-b border-white/[0.08]">
              <h3 className="text-[15px] font-bold text-white text-center">Sleep timer</h3>
            </div>

            <div className="py-1.5">
              {[
                { label: '5 minutes', mins: 5 },
                { label: '10 minutes', mins: 10 },
                { label: '15 minutes', mins: 15 },
                { label: '30 minutes', mins: 30 },
                { label: '45 minutes', mins: 45 },
                { label: '1 hour', mins: 60 },
                { label: 'End of track', mins: -1 },
              ].map((opt) => {
                const isEndSelected = opt.mins === -1 && sleepTimerDisplay === 'End';
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onSetSleepTimer(opt.mins);
                      setShowSleepOptions(false);
                      setSleepSheetDragY(0);
                    }}
                    className={`w-full px-5 py-3.5 text-left text-[15px] font-medium flex items-center justify-between hover:bg-white/[0.07] active:bg-white/10 transition-colors cursor-pointer ${
                      isEndSelected ? 'text-[#1ed760]' : 'text-white'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {isEndSelected && <Check className="w-4 h-4 text-[#1ed760]" />}
                  </button>
                );
              })}

              {Boolean(sleepTimerDisplay) && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onSetSleepTimer(0);
                    setShowSleepOptions(false);
                    setSleepSheetDragY(0);
                  }}
                  className="w-full px-5 py-3.5 text-left text-[15px] font-semibold text-[#1ed760] hover:bg-white/[0.07] active:bg-white/10 transition-colors cursor-pointer border-t border-white/[0.06] mt-1"
                >
                  Turn off timer ({sleepTimerDisplay === 'End' ? 'End of track' : sleepTimerDisplay})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
