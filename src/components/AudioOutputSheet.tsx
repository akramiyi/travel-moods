import React, { useRef, useState } from 'react';
import { Headphones, Smartphone, Bluetooth, Volume2, VolumeX } from 'lucide-react';
import { Track } from '../types';
import { isNativeQueueAvailable } from '../utils/capacitorAudio';
import { openSystemAudioOutputPicker, type AudioOutputDeviceInfo } from '../utils/audioOutput';
import { triggerHaptic } from '../utils/haptics';

interface AudioOutputSheetProps {
  isOpen: boolean;
  onClose: () => void;
  device: AudioOutputDeviceInfo;
  currentTrack?: Track;
  eqPresetLabel?: string;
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
    return <Headphones className={`${className} text-[#1ed760]`} strokeWidth={2.2} aria-hidden="true" />;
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
  currentTrack,
  eqPresetLabel,
  volume,
  isMuted,
  onChangeVolume,
  onToggleMute,
}) => {
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const [webBtHint, setWebBtHint] = useState<string | null>(null);

  if (!isOpen) return null;

  const dismiss = () => {
    setDragY(0);
    setWebBtHint(null);
    startYRef.current = null;
    onClose();
  };

  const badgeText = !eqPresetLabel || eqPresetLabel.toLowerCase() === 'flat' ? 'Normal' : eqPresetLabel;
  const activeSubtitle =
    currentTrack && currentTrack.id !== 'placeholder'
      ? `${currentTrack.title} \u2013 ${currentTrack.artist}`
      : device.isExternal
      ? `Connected to ${device.name}`
      : 'Ready to play';

  const handleFindBluetooth = async () => {
    triggerHaptic('light');
    if (isNativeQueueAvailable()) {
      await openSystemAudioOutputPicker();
      dismiss();
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
        await navigator.mediaDevices.enumerateDevices();
      }
    } catch {
      // Ignore permission restriction
    }
    setWebBtHint('Connect Bluetooth headphones in your device settings to switch output.');
  };

  return (
    <div
      data-no-sheet-drag
      data-tm-connect-backdrop="true"
      onClick={dismiss}
      className="fixed inset-0 z-[220] bg-black/65 flex flex-col justify-end md:justify-center items-center animate-tm-backdrop-fade"
    >
      <div
        data-tm-connect-sheet="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
          transition: dragY > 0 ? 'none' : undefined,
        }}
        className="w-full max-w-lg md:max-w-sm min-h-[58vh] md:min-h-[400px] bg-[#191919] text-white rounded-t-[20px] md:rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-tm-saved-sheet-up pb-[max(1.25rem,var(--tm-safe-bottom))]"
      >
        {/* Drag handle pill */}
        <div
          onTouchStart={(e) => {
            startYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (startYRef.current === null) return;
            const dy = (e.touches[0]?.clientY ?? startYRef.current) - startYRef.current;
            if (dy > 0) setDragY(Math.min(260, dy));
          }}
          onTouchEnd={() => {
            if (dragY > 65) dismiss();
            else {
              setDragY(0);
              startYRef.current = null;
            }
          }}
          className="md:hidden w-full pt-2.5 pb-1 flex justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
        >
          <span className="w-9 h-1 rounded-full bg-white/30" />
        </div>

        {/* Connect Title (Exact Spotify Pic 4) */}
        <div className="px-5 pt-2 pb-3.5 shrink-0">
          <h3 className="text-[21px] font-bold text-white tracking-tight">Connect</h3>
        </div>

        {/* Active Output Card (Exact Spotify Pic 4) */}
        <div className="px-4 flex-1 flex flex-col">
          <div className="rounded-xl bg-[#282828] px-4 py-4 flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-[20px] font-bold text-white leading-tight truncate">
                  {device.name}
                </span>
                <span className="px-2 py-0.5 rounded bg-white/10 text-[11px] font-semibold text-white/85 shrink-0">
                  {badgeText}
                </span>
              </div>
              <p className="text-[13px] font-medium text-[#1ed760] truncate mt-1.5">
                {activeSubtitle}
              </p>
            </div>

            <div className="shrink-0 text-[#1ed760]">
              {device.isExternal ? (
                <Headphones className="w-7 h-7" strokeWidth={2.1} aria-hidden="true" />
              ) : (
                <Smartphone className="w-7 h-7" strokeWidth={2.1} aria-hidden="true" />
              )}
            </div>
          </div>

          <p className="px-1 mt-3.5 text-[13px] text-[#b3b3b3]">
            {device.isExternal
              ? `Connected via ${device.type === 'bluetooth' ? 'Bluetooth audio' : 'Wired audio'}`
              : 'No devices found on this network'}
          </p>

          {webBtHint && (
            <p className="px-1 mt-2 text-[12px] text-[#1ed760]">{webBtHint}</p>
          )}

          {/* Desktop web volume slider kept neatly hidden on mobile UI */}
          <div className="hidden md:flex items-center gap-3 px-1 mt-auto pt-4">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="text-white/80 hover:text-white cursor-pointer"
            >
              {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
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
        </div>

        {/* Bottom Pinned Find Bluetooth Devices Card (Exact Spotify Pic 4) */}
        <div className="px-4 pt-4 shrink-0">
          <button
            type="button"
            data-tm-connect-find-bt="true"
            onClick={() => {
              void handleFindBluetooth();
            }}
            className="w-full rounded-xl bg-[#282828] hover:bg-[#323232] active:scale-[0.99] transition-all py-3.5 flex flex-col items-center justify-center gap-1.5 cursor-pointer"
          >
            <Bluetooth className="w-5 h-5 text-white" strokeWidth={2.1} />
            <span className="text-[12px] font-semibold text-white">Find Bluetooth devices</span>
          </button>
        </div>
      </div>
    </div>
  );
};
