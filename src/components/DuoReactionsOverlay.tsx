import React from 'react';
import type { FloatingDuoReaction } from '../hooks/useDuoSession';

export const DuoReactionsOverlay: React.FC<{
  reactions: FloatingDuoReaction[];
  noteBanner?: { senderName: string; text: string; nonce: number } | null;
  onDismissNote?: () => void;
}> = ({ reactions, noteBanner, onDismissNote }) => {
  return (
    <>
      {noteBanner && (
        <div
          key={noteBanner.nonce}
          role="status"
          className="fixed top-[max(4rem,calc(var(--tm-safe-top)+52px))] left-1/2 -translate-x-1/2 z-[130] max-w-[92vw] px-4 py-2 rounded-full bg-[#1f1622] border border-pink-400/45 shadow-2xl flex items-center gap-2 text-xs text-white animate-tm-toast-top"
        >
          <span className="font-bold text-[#ff8ab4] shrink-0">{noteBanner.senderName}:</span>
          <span className="truncate max-w-[230px]">{noteBanner.text}</span>
          {onDismissNote && (
            <button
              type="button"
              onClick={onDismissNote}
              className="text-white/60 hover:text-white pl-1 cursor-pointer"
              aria-label="Dismiss note"
            >
              ×
            </button>
          )}
        </div>
      )}

      {reactions.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-28 right-5 z-[190] w-20 h-60 overflow-visible"
        >
          {reactions.map((r) => (
            <span
              key={r.id}
              style={{ ['--tm-drift-x' as string]: `${r.driftX}px` }}
              className="absolute bottom-0 right-4 text-3xl animate-tm-duo-float drop-shadow-lg select-none"
            >
              {r.emoji}
            </span>
          ))}
        </div>
      )}
    </>
  );
};
