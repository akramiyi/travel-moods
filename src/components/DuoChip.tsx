import React from 'react';
import { Heart } from 'lucide-react';

interface DuoChipProps {
  isActive?: boolean;
  isConnected?: boolean;
  partnerName?: string | null;
  unreadCount?: number;
  variant?: 'mobile' | 'desktop';
  onClick: () => void;
}

export const DuoChip: React.FC<DuoChipProps> = ({
  isActive = false,
  isConnected = false,
  partnerName,
  unreadCount = 0,
  variant = 'mobile',
  onClick,
}) => {
  const heightCls = variant === 'desktop' ? 'h-8 text-sm px-3' : 'h-8 text-[13px] px-3';
  const idleCls = isActive
    ? variant === 'desktop'
      ? 'bg-gradient-to-r from-[#ff4d8d]/25 to-[#1ed760]/25 text-white border border-[#ff4d8d]/55 font-semibold'
      : 'bg-gradient-to-r from-[#ff4d8d]/25 to-[#1ed760]/25 text-white border border-[#ff4d8d]/55 font-bold'
    : 'bg-[#232323] text-white border border-pink-400/25 hover:bg-[#2c2530] font-semibold';

  const shortPartner = (partnerName || '').trim().split(/\s+/)[0] || '';

  return (
    <button
      type="button"
      data-tm-duo-chip="true"
      aria-label={
        isActive && partnerName
          ? `Listening with ${partnerName}`
          : 'Boyfriend and Girlfriend Duo Listen Together'
      }
      onClick={onClick}
      className={`${heightCls} rounded-full shrink-0 inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors relative [-webkit-tap-highlight-color:transparent] ${idleCls}`}
    >
      <span className="relative inline-flex items-center justify-center shrink-0">
        <Heart
          className={`w-3.5 h-3.5 shrink-0 ${
            isActive
              ? isConnected
                ? 'text-[#ff5c93] fill-[#ff5c93] tm-duo-heart-beat'
                : 'text-[#ff5c93] fill-[#ff5c93]'
              : 'text-[#ff6ea0]'
          }`}
          strokeWidth={2.2}
        />
        {isActive && isConnected && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible">
            <Heart className="absolute -top-0.5 left-0 w-2 h-2 text-[#ff5c93] fill-[#ff5c93] tm-duo-mini-heart-a" />
            <Heart className="absolute -top-0.5 left-1 w-[7px] h-[7px] text-[#ff8ab4] fill-[#ff8ab4] tm-duo-mini-heart-b" />
            <Heart className="absolute -top-0.5 left-0.5 w-[7px] h-[7px] text-[#ffb3cf] fill-[#ffb3cf] tm-duo-mini-heart-c" />
          </span>
        )}
      </span>
      {isActive && shortPartner ? (
        <span className="max-w-[92px] truncate leading-5 whitespace-nowrap">
          {shortPartner}
        </span>
      ) : (
        <span className="relative h-5 w-[66px] overflow-hidden inline-block text-center leading-5 select-none">
          <span className="tm-duo-ticker-track">
            <span className="h-5 leading-5 block whitespace-nowrap">Boyfriend</span>
            <span className="h-5 leading-5 block whitespace-nowrap text-[#ff8ab4]">Girlfriend</span>
            <span className="h-5 leading-5 block whitespace-nowrap" aria-hidden="true">Boyfriend</span>
          </span>
        </span>
      )}
      {isActive && (
        <span
          aria-hidden="true"
          className={`w-2 h-2 rounded-full shrink-0 ${
            isConnected ? 'bg-[#1ed760]' : 'bg-amber-400'
          }`}
        />
      )}
      {unreadCount > 0 && (
        <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#ff4d8d] text-white text-[10px] font-bold inline-flex items-center justify-center leading-none">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
};
