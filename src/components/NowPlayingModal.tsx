import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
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
  Heart,
  Sparkles,
  Loader2,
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
import { CanvasVideoArt } from './CanvasVideoArt';
import { romanizeLyricsText } from '../utils/romanizeLyrics';
import { ScrubSeekSlider } from './ScrubSeekSlider';
import { ArtistLinks } from './ArtistLinks';
import { MiniMarqueeText } from './MiniMarqueeText';
import { useCoverPalette } from '../utils/coverColor';

interface SyncedLine {
  time: number;
  text: string;
}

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

interface NowPlayingModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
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
}

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  isOpen,
  onClose,
  track,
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
  equalizer,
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
}) => {
  const coverPalette = useCoverPalette(
    track.id && track.id !== 'placeholder' ? track.coverUrl : undefined,
    `${track.title || ''}-${track.artist || ''}`
  );
  const [syncedLines, setSyncedLines] = useState<SyncedLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [showFullLyrics, setShowFullLyrics] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [romanizeLyrics, setRomanizeLyrics] = useState<boolean>(() => {
    try {
      return localStorage.getItem('travel_moods_romanize_lyrics') === 'true';
    } catch {
      return false;
    }
  });
  const [showSleepOptions, setShowSleepOptions] = useState(false);
  const [showEqOptions, setShowEqOptions] = useState(false);
  const [downloadProgressPct, setDownloadProgressPct] = useState<number | null>(null);
  const [isDownloadingTrack, setIsDownloadingTrack] = useState(false);
  const [offlineSavedIds, setOfflineSavedIds] = useState<Set<string>>(
    () => new Set(readCachedOfflineTracks().map((t) => t.trackId || t.id))
  );
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [showShareOptions, setShowShareOptions] = useState(false);
  const [scrubPreviewPct, setScrubPreviewPct] = useState<number | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    setSyncedLines([]);
    setPlainLyrics(null);
    if (!track.title || track.id === 'placeholder') return;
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
  }, [track.id, track.title, track.artist]);

  const activeLineIdx = syncedLines.reduce((acc, line, idx) => {
    return line.time <= currentTime ? idx : acc;
  }, -1);

  useEffect(() => {
    const container = lyricsContainerRef.current;
    const activeEl = activeLineRef.current;
    if (container && activeEl) {
      const targetTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [activeLineIdx]);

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
    syncOffline();
    window.addEventListener('travel-moods-offline-updated', syncOffline);
    window.addEventListener('travel-moods-romanize-updated', syncRomanize);
    const offlineKey = track.track_id || (track.id !== 'placeholder' ? track.id : '');
    let handlePromise = addNativeDownloadProgressListener((ev) => {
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
      handlePromise.then((h) => h?.remove()).catch(() => {});
    };
  }, [track.track_id, track.id]);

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

  const handleShare = async () => {
    setShowShareOptions((prev) => !prev);
  };

  const offlineLookupKey = track.track_id || (track.id !== 'placeholder' ? track.id : '');
  const isTrackDownloadedOffline = Boolean(
    offlineLookupKey && offlineSavedIds.has(offlineLookupKey)
  );
  const downloadableUrl = track.rawAudioUrl || track.audioUrl;

  const handleDownload = async () => {
    if ((!downloadableUrl && !isTrackDownloadedOffline) || isDownloadingTrack) return;

    setIsDownloadingTrack(true);
    if (isNativeQueueAvailable() && offlineLookupKey && !isTrackDownloadedOffline) {
      setDownloadProgressPct(0);
      setShareToast('Downloading for offline playback...');
    } else if (!isTrackDownloadedOffline) {
      setShareToast('Preparing download...');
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
      setShareToast(result.message);
    } catch {
      setShareToast(isNativeQueueAvailable() ? 'Offline download failed' : 'Download failed');
    } finally {
      setIsDownloadingTrack(false);
      setDownloadProgressPct(null);
      window.setTimeout(() => setShareToast(null), 2500);
    }
  };

  const speeds = [0.5, 1, 1.5, 2];

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-none text-white transition-colors duration-700"
      style={{
        background: `linear-gradient(180deg, ${coverPalette.primaryHex} 0%, ${coverPalette.ambientHex} 42%, #0a0d14 100%)`,
      }}
    >
      <div className="max-w-lg mx-auto min-h-[100dvh] flex flex-col justify-between px-5 pt-[max(1rem,var(--tm-safe-top))] pb-[max(1.5rem,var(--tm-safe-bottom))] gap-3 sm:gap-4">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Now Playing"
            className="p-2 rounded-full bg-black/25 hover:bg-black/45 transition-colors cursor-pointer"
          >
            <ChevronDown className="w-6 h-6" />
          </button>
          <div className="text-center min-w-0 flex-1">
            <p className="text-[10px] font-mono uppercase tracking-widest text-white/70">
              Playing from Album
            </p>
            <p className="text-xs font-bold truncate">{track.album || 'Travel Moods'}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenQueue();
            }}
            aria-label="Open Queue"
            className="p-2 rounded-full bg-black/25 hover:bg-black/45 transition-colors cursor-pointer"
            title="Queue"
          >
            <ListMusic className="w-5 h-5" />
          </button>
        </div>

        {/* Centered Album Art (Swipe Left/Right to Change Song) */}
        <div
          className="flex flex-col items-center justify-center flex-1 my-auto py-1"
          onTouchStart={(e) => {
            touchStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartXRef.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
            const deltaX = endX - touchStartXRef.current;
            touchStartXRef.current = null;
            if (deltaX < -50) onNext();
            else if (deltaX > 50) onPrev();
          }}
        >
          <div className="relative flex items-center justify-center w-[min(82vw,340px)] h-[min(82vw,340px)] sm:w-[340px] sm:h-[340px] [@media(max-height:720px)]:w-[min(66vw,250px)] [@media(max-height:720px)]:h-[min(66vw,250px)]">
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous song"
              className="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white/90 hover:text-white flex items-center justify-center transition-all cursor-pointer backdrop-blur-sm"
              title="Previous Song"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="w-full h-full rounded-2xl overflow-hidden shadow-2xl border border-white/15 bg-black/30 select-none">
              <CanvasVideoArt
                track={track}
                isVisible={isOpen}
                isPlaying={isPlaying}
                alt={track.title}
                className="w-full h-full object-cover"
              />
            </div>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next song"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white/90 hover:text-white flex items-center justify-center transition-all cursor-pointer backdrop-blur-sm"
              title="Next Song"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Video-Style Smooth Vertical Sliding Lyrics Carousel (Always shown below Poster) */}
          {syncedLines.length > 0 && (
            <div className="mt-3 w-full h-[108px] overflow-hidden relative px-4">
              <div
                className="will-change-transform transition-transform duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  transform: `translateY(${(1 - (activeLineIdx < 0 ? 0 : activeLineIdx + 1)) * 36}px)`,
                }}
              >
                <div
                  className={`h-[36px] w-full flex items-center justify-center text-center transition-all duration-[750ms] ${
                    activeLineIdx < 0
                      ? 'opacity-100 scale-[1.04] text-sm sm:text-base font-bold text-white/90 tracking-widest'
                      : 'opacity-40 scale-95 text-xs text-white/70'
                  }`}
                >
                  <span>♪ • • • ♪</span>
                </div>
                {syncedLines.map((line, idx) => {
                  const visualIndex = idx + 1;
                  const activeVisual = activeLineIdx < 0 ? 0 : activeLineIdx + 1;
                  const isActive = visualIndex === activeVisual;
                  const isNear = Math.abs(visualIndex - activeVisual) === 1;
                  return (
                    <button
                      key={`${line.time}-${idx}`}
                      type="button"
                      onClick={() => onSeekSeconds(line.time)}
                      className={`h-[36px] w-full flex items-center justify-center text-center transition-all duration-[750ms] cursor-pointer ${
                        isActive
                          ? 'opacity-100 scale-[1.04] text-sm sm:text-base font-extrabold text-white drop-shadow-md'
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
          )}
        </div>

        {/* Title, Artist & Like Button */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 overflow-hidden">
            <MiniMarqueeText
              as="h2"
              text={track.title}
              trackKey={`npm-${track.id}-title`}
              isPlaying={isPlaying}
              alwaysScroll
              title={track.title}
              className="text-xl sm:text-2xl font-black text-white leading-tight"
            />
            <MiniMarqueeText
              as="p"
              text={track.artist}
              trackKey={`npm-${track.id}-artist`}
              isPlaying={isPlaying}
              alwaysScroll
              title={track.artist}
              className="text-sm text-white/80 mt-0.5"
            >
              <ArtistLinks
                artist={track.artist}
                artistRefs={track.artistRefs}
                onAfterNavigate={onClose}
              />
            </MiniMarqueeText>
          </div>
          <button
            type="button"
            onClick={() => onToggleLike(track)}
            aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
              isLiked
                ? 'bg-emerald-500 text-black shadow-lg'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {isLiked ? <Check className="w-5 h-5 stroke-[3]" /> : <Heart className="w-5 h-5" />}
          </button>
        </div>

        {/* Seekable Progress Bar (Scrub-Preview while dragging, Commit on release to prevent ExoPlayer bounce) */}
        <div className="space-y-1.5">
          {(() => {
            const displayCurrent =
              scrubPreviewPct !== null && duration > 0
                ? (scrubPreviewPct / 100) * duration
                : currentTime;
            return (
              <>
                <ScrubSeekSlider
                  progress={progress}
                  onScrubStart={onScrubStart}
                  onScrubPreviewPct={setScrubPreviewPct}
                  onSeekCommitPct={onSeekPct}
                  onScrubEnd={onScrubEnd}
                  className="w-full accent-white cursor-pointer h-1.5 touch-none"
                />
                <div className="flex justify-between text-[11px] font-mono text-white/70">
                  <span>{formatClock(displayCurrent)}</span>
                  <span>{formatClock(duration)}</span>
                </div>
              </>
            );
          })()}
        </div>

        {/* Primary Controls */}
        <div className="flex items-center justify-between px-2">
          <button
            type="button"
            onClick={onToggleShuffle}
            className={`p-2 rounded-full cursor-pointer ${isShuffle ? 'text-emerald-400' : 'text-white/75 hover:text-white'}`}
            title="Shuffle"
          >
            <Shuffle className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onPrev}
            className="p-2 rounded-full text-white hover:scale-110 transition-transform cursor-pointer"
            title="Previous"
          >
            <SkipBack className="w-7 h-7 fill-current" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white text-black flex items-center justify-center shadow-xl hover:scale-105 transition-transform cursor-pointer"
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
            className="p-2 rounded-full text-white hover:scale-110 transition-transform cursor-pointer"
            title="Next"
          >
            <SkipForward className="w-7 h-7 fill-current" />
          </button>
          <button
            type="button"
            onClick={onCycleRepeat}
            className={`p-2 rounded-full cursor-pointer ${repeatMode !== 'off' ? 'text-emerald-400' : 'text-white/75 hover:text-white'}`}
            title={`Repeat: ${repeatMode}`}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
          </button>
        </div>

        {showShareOptions && (
          <div className="flex items-center justify-center gap-2 flex-wrap p-2 rounded-2xl bg-black/65 border border-white/15">
            <button
              type="button"
              onClick={() => {
                const { shareText, shareUrl } = getSongSharePayload();
                openWhatsAppShare(shareText, shareUrl);
                setShareToast('Opened WhatsApp share');
                window.setTimeout(() => setShareToast(null), 2000);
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
                setShareToast(ok ? 'Link copied!' : 'Copy failed');
                window.setTimeout(() => setShareToast(null), 2000);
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
                  await nativeShare(track.title, shareText, shareUrl);
                }}
                className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
              >
                More
              </button>
            )}
          </div>
        )}

        {/* Utility Row: Speed, Crossfade, EQ, Sleep Timer, Lyrics, Download, Share */}
        <div className="flex items-center justify-between flex-nowrap gap-1 pt-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              const nextIdx = (speeds.indexOf(playbackSpeed) + 1) % speeds.length;
              onChangeSpeed(speeds[nextIdx]);
            }}
            className="px-2 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-mono cursor-pointer shrink-0"
          >
            {playbackSpeed}x
          </button>
          <button
            type="button"
            onClick={onToggleCrossfade}
            aria-label="Toggle Crossfade"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-mono cursor-pointer transition-colors shrink-0 ${
              crossfadeEnabled
                ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/40'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={crossfadeEnabled ? 'Crossfade ON (3s)' : 'Crossfade OFF'}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{crossfadeEnabled ? 'Fade ON' : 'Fade'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSleepOptions(false);
              setShowEqOptions((p) => !p);
            }}
            aria-label="Equalizer"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-mono cursor-pointer transition-colors shrink-0 ${
              eqPreset !== 'flat' || showEqOptions
                ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/40'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Equalizer Presets"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{eqPreset !== 'flat' ? EQ_PRESETS[eqPreset].label.split(' ')[0] : 'EQ'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowEqOptions(false);
              setShowSleepOptions((p) => !p);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-mono cursor-pointer shrink-0"
          >
            <Timer className="w-3.5 h-3.5 shrink-0" />
            <span>{sleepTimerDisplay || 'Timer'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowLyrics((p) => !p)}
            aria-label="Toggle Lyrics Preview"
            className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
              showLyrics
                ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/40'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={showLyrics ? 'Hide Lyrics Preview' : 'Show Lyrics Preview'}
          >
            <FileText className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={isDownloadingTrack || (!downloadableUrl && !isTrackDownloadedOffline)}
            onClick={handleDownload}
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors cursor-pointer disabled:opacity-40 shrink-0 ${
              isTrackDownloadedOffline
                ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/40'
                : 'bg-white/10 hover:bg-white/20 text-white'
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
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isTrackDownloadedOffline ? (
              <Check className="w-4 h-4" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {downloadProgressPct !== null && (
              <span className="text-[10px] font-mono">{downloadProgressPct}%</span>
            )}
          </button>
          <button
            type="button"
            onClick={handleShare}
            className={`p-1.5 rounded-full cursor-pointer transition-colors shrink-0 ${
              showShareOptions ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 hover:bg-white/20'
            }`}
            title="Share"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>

        {shareToast && (
          <p className="text-center text-xs font-mono text-emerald-300">{shareToast}</p>
        )}

        {showSleepOptions && (
          <div className="flex items-center justify-center gap-2 flex-wrap p-3 rounded-2xl bg-black/40 border border-white/10">
            {[
              { label: 'Off', mins: 0 },
              { label: '15 min', mins: 15 },
              { label: '30 min', mins: 30 },
              { label: '1 hour', mins: 60 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => {
                  onSetSleepTimer(opt.mins);
                  setShowSleepOptions(false);
                }}
                className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono cursor-pointer"
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {showEqOptions && (
          <div className="flex items-center justify-center gap-2 flex-wrap p-3 rounded-2xl bg-black/40 border border-white/10">
            {(Object.keys(EQ_PRESETS) as EqPresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  onChangeEq(key);
                  setShowEqOptions(false);
                }}
                className={`px-3 py-1 rounded-full text-xs font-mono cursor-pointer ${
                  eqPreset === key ? 'bg-white text-black font-bold' : 'bg-white/10 text-white'
                }`}
              >
                {EQ_PRESETS[key].label}
              </button>
            ))}
          </div>
        )}

        {/* Adaptive Cover-Colored Spotify Lyrics Preview / Expand Card */}
        {(showLyrics || syncedLines.length > 0 || Boolean(plainLyrics) || lyricsLoading) && (
          <div
            onClick={() => {
              if (!showLyrics) setShowLyrics(true);
            }}
            style={{ backgroundColor: coverPalette.lyricsBg }}
            className={`rounded-2xl border border-white/15 p-4 space-y-3 shadow-xl transition-colors duration-500 ${
              !showLyrics ? 'cursor-pointer hover:brightness-110' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-white/90" />
                <span className="text-xs font-bold tracking-wide text-white">
                  Lyrics preview
                </span>
              </div>
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={toggleRomanizeLyrics}
                  className={`text-xs font-bold px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                    romanizeLyrics
                      ? 'bg-white text-black'
                      : 'bg-black/25 hover:bg-black/40 text-white'
                  }`}
                  title="Romanize Hindi/Devanagari lyrics to Hinglish"
                >
                  Ab
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!showLyrics) {
                      setShowLyrics(true);
                      setShowFullLyrics(true);
                    } else {
                      setShowFullLyrics((p) => !p);
                    }
                  }}
                  className="text-xs font-bold px-3 py-1 rounded-full bg-white text-black hover:scale-105 cursor-pointer transition-transform"
                >
                  {showFullLyrics ? 'Compact' : 'Show lyrics'}
                </button>
              </div>
            </div>

            {showLyrics && (
              lyricsLoading ? (
                <p className="text-xs text-white/75 py-4 text-center">Loading synced lyrics...</p>
              ) : syncedLines.length > 0 ? (
                <div
                  ref={lyricsContainerRef}
                  className={`relative space-y-2.5 overflow-y-auto overflow-x-hidden no-scrollbar pr-1 ${
                    showFullLyrics
                      ? 'fixed inset-0 z-50 bg-black/65 backdrop-blur-xl p-6 pt-16 pb-20 text-center'
                      : 'max-h-56'
                  }`}
                >
                  {showFullLyrics && (
                    <button
                      type="button"
                      onClick={() => setShowFullLyrics(false)}
                      className="fixed top-4 right-4 z-50 px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer shadow-lg"
                    >
                      Close
                    </button>
                  )}
                  {syncedLines.map((line, idx) => {
                    const isActive = idx === activeLineIdx;
                    const dist = activeLineIdx >= 0 ? Math.abs(idx - activeLineIdx) : 2;
                    const opacityClass = isActive
                      ? 'opacity-100 scale-[1.04]'
                      : dist === 1
                      ? 'opacity-70 hover:opacity-95'
                      : 'opacity-40 hover:opacity-75';
                    return (
                      <button
                        key={`${line.time}-${idx}`}
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        onClick={() => onSeekSeconds(line.time)}
                        className={`block w-full text-left origin-left transition-all duration-500 ease-out cursor-pointer ${opacityClass} ${
                          isActive
                            ? showFullLyrics
                              ? 'text-2xl sm:text-3xl font-black text-white'
                              : 'text-lg sm:text-xl font-bold text-white'
                            : showFullLyrics
                            ? 'text-base sm:text-lg text-white/80'
                            : 'text-sm text-white/80'
                        }`}
                      >
                        {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                      </button>
                    );
                  })}
                </div>
              ) : plainLyrics ? (
                <pre
                  className={`whitespace-pre-wrap font-sans text-sm text-white/85 overflow-y-auto ${
                    showFullLyrics ? 'max-h-96' : 'max-h-48'
                  }`}
                >
                  {romanizeLyrics ? romanizeLyricsText(plainLyrics) : plainLyrics}
                </pre>
              ) : (
                <p className="text-xs text-white/70 py-3 text-center">
                  No synced lyrics available for this track.
                </p>
              )
            )}

            {!showLyrics && (
              <div className="space-y-1">
                {lyricsLoading ? (
                  <p className="text-xs text-white/75">Loading lyrics...</p>
                ) : syncedLines.length > 0 ? (
                  (() => {
                    const startIdx = Math.max(0, activeLineIdx >= 0 ? activeLineIdx : 0);
                    return syncedLines.slice(startIdx, startIdx + 2).map((line, i) => (
                      <p
                        key={`preview-${line.time}-${i}`}
                        className={`truncate leading-snug ${
                          i === 0 ? 'text-sm sm:text-base font-bold text-white' : 'text-xs sm:text-sm font-medium text-white/75'
                        }`}
                      >
                        {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                      </p>
                    ));
                  })()
                ) : plainLyrics ? (
                  <p className="text-sm font-semibold text-white line-clamp-2">
                    {romanizeLyrics ? romanizeLyricsText(plainLyrics) : plainLyrics}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
