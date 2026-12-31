import React, { useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play, Shuffle, Sparkles, Timer } from 'lucide-react';
import { Track } from '../types';
import { triggerHaptic } from '../utils/haptics';

interface QueueBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrack: Track;
  playlist: Track[];
  currentTrackIndex: number;
  playlistName: string;
  isPlaying: boolean;
  isBuffering: boolean;
  isShuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  sleepTimerDisplay: string;
  onTogglePlay: () => void;
  onSelectTrack: (playlistIndex: number) => void;
  onMoveTrack?: (fromPlaylistIndex: number, toPlaylistIndex: number) => void;
  onToggleShuffle: () => void;
  onOpenSleepTimer: () => void;
}

interface UpcomingQueueItem {
  track: Track;
  playlistIndex: number;
}

function formatQueueContext(playlistName: string, currentTrack: Track): string {
  const raw = (playlistName || '').trim();
  if (!raw || raw === 'default') return 'Travel Moods Radio';
  if (raw === 'xali') return 'Travel Moods Mix';
  if (raw === 'bgradio') return 'BG Radio';
  const album = (currentTrack?.album || '').trim();
  if (album && album.toLowerCase() === raw.toLowerCase()) {
    return `"${album}" in Album`;
  }
  return raw;
}

export const QueueBottomSheet: React.FC<QueueBottomSheetProps> = ({
  isOpen,
  onClose,
  currentTrack,
  playlist,
  currentTrackIndex,
  playlistName,
  isPlaying,
  isBuffering,
  isShuffle,
  repeatMode,
  sleepTimerDisplay,
  onTogglePlay,
  onSelectTrack,
  onMoveTrack,
  onToggleShuffle,
  onOpenSleepTimer,
}) => {
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const rowDragRef = useRef<{
    active: boolean;
    lastPlaylistIndex: number;
    lastY: number;
  }>({ active: false, lastPlaylistIndex: -1, lastY: 0 });
  const [draggingPlaylistIndex, setDraggingPlaylistIndex] = useState<number | null>(null);

  const upcomingItems = useMemo<UpcomingQueueItem[]>(() => {
    if (!Array.isArray(playlist) || playlist.length === 0) return [];
    const safeIdx =
      currentTrackIndex >= 0 && currentTrackIndex < playlist.length ? currentTrackIndex : 0;
    const after: UpcomingQueueItem[] = [];
    for (let i = safeIdx + 1; i < playlist.length; i++) {
      const t = playlist[i];
      if (t && t.id !== 'placeholder' && t.id !== currentTrack?.id) {
        after.push({ track: t, playlistIndex: i });
      }
    }
    if (repeatMode === 'all' || isShuffle) {
      for (let i = 0; i < safeIdx; i++) {
        const t = playlist[i];
        if (t && t.id !== 'placeholder' && t.id !== currentTrack?.id) {
          after.push({ track: t, playlistIndex: i });
        }
      }
    }
    return after;
  }, [playlist, currentTrackIndex, currentTrack?.id, repeatMode, isShuffle]);

  if (!isOpen) return null;

  const dismiss = () => {
    setDragY(0);
    startYRef.current = null;
    setDraggingPlaylistIndex(null);
    onClose();
  };

  const contextLabel = formatQueueContext(playlistName, currentTrack);

  return (
    <div
      data-no-sheet-drag
      data-tm-queue-backdrop="true"
      onClick={dismiss}
      className="fixed inset-0 z-[215] bg-black/65 flex flex-col justify-end md:justify-center items-center animate-tm-backdrop-fade"
    >
      <div
        data-tm-queue-sheet="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
          transition: dragY > 0 ? 'none' : undefined,
        }}
        className="w-full max-w-lg md:max-w-md h-[86vh] md:h-[78vh] max-h-[88vh] rounded-t-[20px] md:rounded-2xl bg-[#121212] text-white shadow-2xl flex flex-col overflow-hidden animate-tm-saved-sheet-up"
      >
        {/* Drag handle pill (drag down to dismiss) */}
        <div
          onTouchStart={(e) => {
            startYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (startYRef.current === null) return;
            const dy = (e.touches[0]?.clientY ?? startYRef.current) - startYRef.current;
            if (dy > 0) setDragY(Math.min(300, dy));
          }}
          onTouchEnd={() => {
            if (dragY > 75) dismiss();
            else {
              setDragY(0);
              startYRef.current = null;
            }
          }}
          className="md:hidden w-full pt-2.5 pb-1 flex justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
        >
          <span className="w-9 h-1 rounded-full bg-white/30" />
        </div>

        {/* Header + Now Playing Summary Row (Exact Spotify Pic 3) */}
        <div className="px-4 pt-2 pb-3 shrink-0">
          <h2 className="text-[22px] font-bold text-white tracking-tight leading-tight">Queue</h2>
          <p className="text-[13px] text-[#b3b3b3] mt-1 truncate">
            Playing <span className="text-white/95 font-medium">{contextLabel}</span>
          </p>

          {currentTrack && currentTrack.id !== 'placeholder' && (
            <div className="mt-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <img
                  src={currentTrack.coverUrl || '/pwa-512x512.png'}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = '/pwa-512x512.png';
                  }}
                  className="w-11 h-11 rounded-[4px] object-cover shrink-0 bg-[#282828]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-[#1ed760] truncate leading-snug">
                    {currentTrack.title}
                  </p>
                  <p className="text-[13px] text-[#b3b3b3] truncate leading-snug mt-0.5">
                    {currentTrack.artist}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onTogglePlay();
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shrink-0 hover:scale-105 active:scale-95 transition-transform shadow cursor-pointer"
              >
                {isBuffering && isPlaying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
            </div>
          )}

          <div className="mt-4 flex items-center gap-1.5 text-[13px] font-medium text-[#b3b3b3]">
            {isShuffle && <Shuffle className="w-3.5 h-3.5 text-white/80 shrink-0" />}
            <span>{isShuffle ? 'Shuffling from:' : 'Next in queue:'}</span>
          </div>
        </div>

        {/* Scrollable Upcoming Tracks List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-2 space-y-1 no-scrollbar">
          {upcomingItems.length > 0 ? (
            upcomingItems.map((entry, idx) => {
              const trk = entry.track;
              const isReco = Boolean(trk.sourceChannel);
              const isRowDragging = draggingPlaylistIndex === entry.playlistIndex;
              const nextEntry = upcomingItems[idx + 1];
              const prevEntry = upcomingItems[idx - 1];

              return (
                <div
                  key={`${trk.id}-${entry.playlistIndex}`}
                  data-tm-queue-row="true"
                  className={`flex items-center justify-between gap-3 py-1.5 rounded-lg transition-colors ${
                    isRowDragging ? 'bg-white/10' : 'active:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onSelectTrack(entry.playlistIndex);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <img
                      src={trk.coverUrl || '/pwa-512x512.png'}
                      alt={trk.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = '/pwa-512x512.png';
                      }}
                      className="w-11 h-11 rounded-[4px] object-cover shrink-0 bg-[#282828]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-medium text-white truncate leading-snug">
                        {trk.title}
                      </p>
                      <div className="flex items-center gap-1.5 text-[13px] text-[#b3b3b3] truncate leading-snug mt-0.5">
                        {isReco && (
                          <span
                            aria-hidden="true"
                            className="w-[14px] h-[14px] rounded-[3px] bg-[#1ed760] text-black inline-flex items-center justify-center shrink-0"
                          >
                            <Sparkles className="w-2.5 h-2.5 fill-current" strokeWidth={2.2} />
                          </span>
                        )}
                        <span className="truncate">{trk.artist}</span>
                      </div>
                    </div>
                  </button>

                  {onMoveTrack && (
                    <button
                      type="button"
                      aria-label={`Reorder ${trk.title}`}
                      onTouchStart={(e) => {
                        e.stopPropagation();
                        const y = e.touches[0]?.clientY;
                        if (typeof y !== 'number') return;
                        rowDragRef.current = {
                          active: true,
                          lastPlaylistIndex: entry.playlistIndex,
                          lastY: y,
                        };
                        setDraggingPlaylistIndex(entry.playlistIndex);
                      }}
                      onTouchMove={(e) => {
                        if (!rowDragRef.current.active) return;
                        const y = e.touches[0]?.clientY;
                        if (typeof y !== 'number') return;
                        const dy = y - rowDragRef.current.lastY;
                        if (dy > 42 && nextEntry) {
                          triggerHaptic('light');
                          onMoveTrack(rowDragRef.current.lastPlaylistIndex, nextEntry.playlistIndex);
                          rowDragRef.current.lastPlaylistIndex = nextEntry.playlistIndex;
                          rowDragRef.current.lastY = y;
                          setDraggingPlaylistIndex(nextEntry.playlistIndex);
                        } else if (dy < -42 && prevEntry) {
                          triggerHaptic('light');
                          onMoveTrack(rowDragRef.current.lastPlaylistIndex, prevEntry.playlistIndex);
                          rowDragRef.current.lastPlaylistIndex = prevEntry.playlistIndex;
                          rowDragRef.current.lastY = y;
                          setDraggingPlaylistIndex(prevEntry.playlistIndex);
                        }
                      }}
                      onTouchEnd={() => {
                        rowDragRef.current.active = false;
                        setDraggingPlaylistIndex(null);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (prevEntry) {
                          triggerHaptic('light');
                          onMoveTrack(entry.playlistIndex, prevEntry.playlistIndex);
                        }
                      }}
                      className="p-2 -mr-1 text-[#727272] hover:text-white touch-none cursor-grab active:cursor-grabbing shrink-0"
                      title="Drag or tap to move up"
                    >
                      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                        <line x1="4" y1="7" x2="20" y2="7" />
                        <line x1="4" y1="12" x2="20" y2="12" />
                        <line x1="4" y1="17" x2="20" y2="17" />
                      </svg>
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="py-10 text-center text-[13px] text-[#b3b3b3]">
              No upcoming tracks yet. Recommendations load automatically as you listen.
            </p>
          )}
        </div>

        {/* Bottom Sticky Action Footer: Shuffle | Timer (Exact Spotify Pic 3) */}
        <div className="px-4 pt-2.5 pb-[max(1rem,var(--tm-safe-bottom))] bg-[#121212] border-t border-white/[0.06] shrink-0">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              data-tm-queue-shuffle="true"
              onClick={() => {
                triggerHaptic('light');
                onToggleShuffle();
              }}
              className="rounded-xl bg-[#262626] hover:bg-[#303030] active:scale-[0.98] transition-all py-3 flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <Shuffle className={`w-5 h-5 ${isShuffle ? 'text-[#1ed760]' : 'text-white'}`} />
              <span className={`text-[12px] font-semibold ${isShuffle ? 'text-[#1ed760]' : 'text-white'}`}>
                Shuffle
              </span>
            </button>

            <button
              type="button"
              data-tm-queue-timer="true"
              onClick={() => {
                triggerHaptic('light');
                onOpenSleepTimer();
              }}
              className="rounded-xl bg-[#262626] hover:bg-[#303030] active:scale-[0.98] transition-all py-3 flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <Timer className={`w-5 h-5 ${sleepTimerDisplay ? 'text-[#1ed760]' : 'text-white'}`} />
              <span
                className={`text-[12px] font-semibold ${
                  sleepTimerDisplay ? 'text-[#1ed760]' : 'text-white'
                }`}
              >
                {sleepTimerDisplay || 'Timer'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
