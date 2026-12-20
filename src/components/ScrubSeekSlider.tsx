import React, { useRef, useState } from 'react';

interface ScrubSeekSliderProps {
  progress: number;
  className?: string;
  ariaLabel?: string;
  onScrubStart?: () => void;
  onScrubPreviewPct?: (pct: number | null) => void;
  onSeekCommitPct: (pct: number) => void;
  onScrubEnd?: () => void;
}

export const ScrubSeekSlider: React.FC<ScrubSeekSliderProps> = ({
  progress,
  className = '',
  ariaLabel = 'Seek track progress',
  onScrubStart,
  onScrubPreviewPct,
  onSeekCommitPct,
  onScrubEnd,
}) => {
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubPct, setScrubPct] = useState<number | null>(null);
  const scrubbingRef = useRef(false);
  const latestPctRef = useRef<number | null>(null);

  const safeProgress = Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0;
  const displayPct = isScrubbing && scrubPct !== null ? scrubPct : safeProgress;

  const beginScrub = () => {
    if (scrubbingRef.current) return;
    scrubbingRef.current = true;
    latestPctRef.current = safeProgress;
    setIsScrubbing(true);
    onScrubStart?.();
  };

  const commitScrub = () => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    const target = latestPctRef.current;
    latestPctRef.current = null;
    setIsScrubbing(false);
    setScrubPct(null);
    onScrubPreviewPct?.(null);
    if (target !== null && Number.isFinite(target)) {
      onSeekCommitPct(target);
    }
    onScrubEnd?.();
  };

  const cancelScrub = () => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    latestPctRef.current = null;
    setIsScrubbing(false);
    setScrubPct(null);
    onScrubPreviewPct?.(null);
    onScrubEnd?.();
  };

  return (
    <input
      type="range"
      aria-label={ariaLabel}
      min={0}
      max={100}
      step={0.1}
      value={displayPct}
      onPointerDown={beginScrub}
      onTouchStart={beginScrub}
      onChange={(e) => {
        const val = parseFloat(e.target.value);
        if (!Number.isFinite(val)) return;
        if (scrubbingRef.current) {
          latestPctRef.current = val;
          setScrubPct(val);
          onScrubPreviewPct?.(val);
        } else {
          onSeekCommitPct(val);
        }
      }}
      onPointerUp={commitScrub}
      onTouchEnd={commitScrub}
      onTouchCancel={cancelScrub}
      onBlur={commitScrub}
      className={className}
    />
  );
};
