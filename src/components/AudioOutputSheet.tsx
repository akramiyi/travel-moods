import React from 'react';
import { Headphones, Smartphone, Bluetooth, Settings, Volume2, VolumeX, X } from 'lucide-react';
import { isNativeQueueAvailable } from '../utils/capacitorAudio';
import { openSystemAudioOutputPicker, type AudioOutputDeviceInfo } from '../utils/audioOutput';

interface AudioOutputSheetProps {
  isOpen: boolean;
  onClose: () => void;
  device: AudioOutputDeviceInfo;
  volume: number;
  isMuted: boolean;
  onChangeVolume: (val: number) => void;
  onToggleMute: () => void;
}

export const AudioOutputIcon: React.FC<{ device: AudioOutputDeviceInfo; className?: string }> = ({
  device,
  className = 'w-5 h-5',
}) => {
  if (device.isExternal) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`${className} text-[#1ed760]`}
        aria-hidden="true"
      >
        <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
        <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="5" width="9" height="14" rx="1.8" />
      <rect x="13" y="3" width="9" height="18" rx="1.8" />
      <circle cx="17.5" cy="14" r="2.2" />
      <circle cx="17.5" cy="8" r="0.8" fill="currentColor" />
    </svg>
  );
};

export const AudioOutputSheet: React.FC<AudioOutputSheetProps> = ({
  isOpen,
  onClose,
  device,
  volume,
  isMuted,
  onChangeVolume,
  onToggleMute,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[220] bg-black/70 flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-sm bg-[#1f1f1f] text-white rounded-t-2xl md:rounded-2xl border border-white/10 shadow-2xl overflow-hidden animate-tm-saved-sheet-up"
      >
        <div className="md:hidden w-full pt-2.5 pb-1 flex justify-center">
          <span className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        <div className="px-5 pt-3 pb-3.5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-2.5">
            {device.isExternal ? (
              <Headphones className="w-5 h-5 text-[#1ed760]" />
            ) : (
              <Smartphone className="w-5 h-5 text-[#1ed760]" />
            )}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/60">
                Current output
              </p>
              <h3 className="text-base font-bold text-[#1ed760] leading-tight">
                {device.name}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audio output sheet"
            className="p-1.5 rounded-full text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="rounded-xl bg-white/[0.06] border border-white/10 px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {device.type === 'bluetooth' ? (
                <Bluetooth className="w-5 h-5 text-[#1ed760] shrink-0" />
              ) : device.type === 'wired' ? (
                <Headphones className="w-5 h-5 text-[#1ed760] shrink-0" />
              ) : (
                <Smartphone className="w-5 h-5 text-[#1ed760] shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{device.name}</p>
                <p className="text-xs text-[#1ed760]">
                  {device.type === 'bluetooth'
                    ? 'Listening via Bluetooth'
                    : device.type === 'wired'
                    ? 'Listening via wired headphones'
                    : 'Playing on device speaker'}
                </p>
              </div>
            </div>
            <span className="w-2.5 h-2.5 rounded-full bg-[#1ed760] shadow-[0_0_8px_#1ed760] shrink-0" />
          </div>

          <div className="flex items-center gap-3 px-1">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="text-white/80 hover:text-white cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-5 h-5" />
              ) : (
                <Volume2 className="w-5 h-5" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={isMuted ? 0 : volume}
              onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
              aria-label="Playback volume"
              className="w-full accent-[#1ed760] h-1.5 cursor-pointer"
            />
          </div>

          {isNativeQueueAvailable() && (
            <button
              type="button"
              onClick={() => {
                void openSystemAudioOutputPicker();
                onClose();
              }}
              className="w-full py-2.5 px-4 rounded-full bg-white text-black font-bold text-sm flex items-center justify-center gap-2 hover:brightness-95 active:scale-[0.98] transition-all cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              Switch Bluetooth / Audio Device
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
