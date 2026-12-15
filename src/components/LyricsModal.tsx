import React, { useState, useEffect, useRef } from 'react';
import { X, Music2, Loader2, Radio } from 'lucide-react';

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
    if (text) {
      lines.push({ time, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

interface LyricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  artist: string;
  currentTime: number;
  onSeekTo?: (seconds: number) => void;
}

export const LyricsModal: React.FC<LyricsModalProps> = ({
  isOpen,
  onClose,
  title,
  artist,
  currentTime,
  onSeekTo,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [syncedLines, setSyncedLines] = useState<SyncedLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen || !title) return;
    let isMounted = true;

    const loadLyrics = async () => {
      setIsLoading(true);
      setErrorMsg(null);
      setSyncedLines([]);
      setPlainLyrics(null);

      try {
        const res = await fetch(
          `/api/music/lyrics?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`
        );
        if (!res.ok) throw new Error('Lyrics request failed');
        const data = await res.json();
        if (!isMounted) return;

        if (data.syncedLyrics) {
          setSyncedLines(parseLrc(data.syncedLyrics));
        }
        if (data.plainLyrics) {
          setPlainLyrics(data.plainLyrics);
        }
        if (!data.syncedLyrics && !data.plainLyrics) {
          setErrorMsg('No synced or plain lyrics found for this track.');
        }
      } catch {
        if (isMounted) setErrorMsg('Could not load lyrics right now.');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadLyrics();
    return () => {
      isMounted = false;
    };
  }, [isOpen, title, artist]);

  // Determine current active line index
  let activeIdx = -1;
  for (let i = 0; i < syncedLines.length; i++) {
    if (currentTime >= syncedLines[i].time) {
      activeIdx = i;
    } else {
      break;
    }
  }

  useEffect(() => {
    if (isOpen && activeIdx >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [isOpen, activeIdx]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-950/95 border border-white/15 rounded-2xl w-full max-w-lg max-h-[80dvh] flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Music2 className="w-4 h-4 text-red-400 shrink-0" />
              <h3 className="text-sm font-bold text-white truncate">{title}</h3>
              {syncedLines.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-mono shrink-0">
                  <Radio className="w-2.5 h-2.5 animate-pulse" />
                  LIVE SYNC
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5">{artist}</p>
          </div>
          <button
            type="button"
            aria-label="Close lyrics"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-2">
          {isLoading && (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-300 text-xs font-mono">
              <Loader2 className="w-5 h-5 text-red-400 animate-spin" />
              <span>Fetching synced lyrics...</span>
            </div>
          )}

          {!isLoading && errorMsg && (
            <div className="text-center py-10 text-xs text-slate-400 font-mono">{errorMsg}</div>
          )}

          {!isLoading && syncedLines.length > 0 && (
            <div className="space-y-2.5 text-center">
              {syncedLines.map((line, i) => {
                const isActive = i === activeIdx;
                const dist = activeIdx >= 0 ? Math.abs(i - activeIdx) : 2;
                const opacityClass = isActive
                  ? 'opacity-100 scale-[1.04] bg-white/10'
                  : dist === 1
                  ? 'opacity-65 hover:opacity-90'
                  : 'opacity-35 hover:opacity-75';
                return (
                  <button
                    key={`${line.time}-${i}`}
                    ref={isActive ? activeLineRef : null}
                    type="button"
                    onClick={() => onSeekTo?.(line.time)}
                    className={`w-full py-1 px-2 rounded-lg transition-all duration-500 ease-out cursor-pointer block text-center ${opacityClass} ${
                      isActive
                        ? 'text-white font-bold text-base sm:text-lg'
                        : 'text-slate-200 text-xs sm:text-sm'
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          )}

          {!isLoading && syncedLines.length === 0 && plainLyrics && (
            <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-200 leading-relaxed text-center">
              {plainLyrics}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
