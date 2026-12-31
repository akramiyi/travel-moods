import React, { useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { triggerHaptic } from '../utils/haptics';

interface SleepTimerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  sleepTimerDisplay: string;
  onSelectTimer: (minutes: number) => void;
}

const SLEEP_OPTIONS = [
  { label: '5 minutes', mins: 5 },
  { label: '10 minutes', mins: 10 },
  { label: '15 minutes', mins: 15 },
  { label: '30 minutes', mins: 30 },
  { label: '45 minutes', mins: 45 },
  { label: '1 hour', mins: 60 },
  { label: 'End of track', mins: -1 },
] as const;

export const SleepTimerSheet: React.FC<SleepTimerSheetProps> = ({
  isOpen,
  onClose,
  sleepTimerDisplay,
  onSelectTimer,
}) => {
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);

  if (!isOpen) return null;

  const dismiss = () => {
    setDragY(0);
    startYRef.current = null;
    onClose();
  };

  return (
    <div
      data-no-sheet-drag
      data-tm-sleep-sheet-backdrop="true"
      onClick={dismiss}
      className="fixed inset-0 z-[230] bg-black/65 flex flex-col justify-end md:justify-center items-center animate-tm-backdrop-fade"
    >
      <div
        data-tm-sleep-sheet="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
          transition: dragY > 0 ? 'none' : undefined,
        }}
        className="w-full max-w-lg md:max-w-sm rounded-t-[20px] md:rounded-2xl bg-[#1f1f1f] text-white shadow-2xl overflow-hidden pb-[max(1.25rem,var(--tm-safe-bottom))] animate-tm-saved-sheet-up"
      >
        <div
          onTouchStart={(e) => {
            startYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (startYRef.current === null) return;
            const dy = (e.touches[0]?.clientY ?? startYRef.current) - startYRef.current;
            if (dy > 0) setDragY(Math.min(240, dy));
          }}
          onTouchEnd={() => {
            if (dragY > 65) dismiss();
            else {
              setDragY(0);
              startYRef.current = null;
            }
          }}
          className="md:hidden w-full pt-2.5 pb-1 flex justify-center touch-none cursor-grab active:cursor-grabbing"
        >
          <span className="w-9 h-1 rounded-full bg-white/30" />
        </div>

        <div className="px-5 pt-2 pb-3.5 border-b border-white/[0.08]">
          <h3 className="text-[15px] font-bold text-white text-center">Sleep timer</h3>
        </div>

        <div className="py-1.5">
          {SLEEP_OPTIONS.map((opt) => {
            const isEndSelected = opt.mins === -1 && sleepTimerDisplay === 'End';
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onSelectTimer(opt.mins);
                  dismiss();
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
                onSelectTimer(0);
                dismiss();
              }}
              className="w-full px-5 py-3.5 text-left text-[15px] font-semibold text-[#1ed760] hover:bg-white/[0.07] active:bg-white/10 transition-colors cursor-pointer border-t border-white/[0.06] mt-1"
            >
              Turn off timer ({sleepTimerDisplay === 'End' ? 'End of track' : sleepTimerDisplay})
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
