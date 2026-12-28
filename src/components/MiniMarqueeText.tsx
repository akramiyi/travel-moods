import React, { useEffect, useRef, useState } from 'react';

interface MiniMarqueeTextProps {
  text: string;
  children?: React.ReactNode;
  trackKey: string;
  isPlaying: boolean;
  alwaysScroll?: boolean;
  as?: 'div' | 'h3' | 'p';
  title?: string;
  className?: string;
}

/** Smoothly bounces horizontally overflowing track titles or artist lines when needed. */
export const MiniMarqueeText: React.FC<MiniMarqueeTextProps> = React.memo(
  ({
    text,
    children,
    trackKey,
    isPlaying,
    alwaysScroll = true,
    as: Tag = 'div',
    title,
    className = '',
  }) => {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const measureRef = useRef<HTMLSpanElement | null>(null);
    const [overflowPx, setOverflowPx] = useState(0);

    useEffect(() => {
      let alive = true;
      const check = () => {
        if (!alive) return;
        const wrap = wrapRef.current;
        const measure = measureRef.current;
        if (!wrap || !measure) return;
        const w = Math.max(measure.offsetWidth, Math.ceil(measure.getBoundingClientRect().width));
        const c = Math.max(wrap.clientWidth, Math.floor(wrap.getBoundingClientRect().width));
        setOverflowPx(c > 0 && w > c + 1 ? w - c + 8 : 0);
      };
      check();
      const rafId = window.requestAnimationFrame(check);
      const tId = window.setTimeout(check, 120);
      window.addEventListener('resize', check);
      try {
        void (document as any).fonts?.ready?.then?.(check);
      } catch {
        // Ignore font-loading API errors
      }
      const ro =
        typeof ResizeObserver !== 'undefined' && wrapRef.current
          ? new ResizeObserver(check)
          : null;
      if (ro && wrapRef.current) ro.observe(wrapRef.current);
      return () => {
        alive = false;
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(tId);
        window.removeEventListener('resize', check);
        ro?.disconnect();
      };
    }, [text]);

    const shouldScroll = (alwaysScroll || isPlaying) && overflowPx > 0;
    const durationSec = Math.max(7, Math.min(18, Number(((overflowPx * 2) / 36 + 4).toFixed(1))));

    return (
      <Tag
        ref={wrapRef as React.RefObject<never>}
        title={title}
        className={`spotify-mini-marquee-wrap block ${shouldScroll ? 'is-scrolling' : ''} ${className}`}
      >
        <span
          ref={measureRef}
          aria-hidden="true"
          className="invisible absolute whitespace-nowrap pointer-events-none"
        >
          {text}
        </span>
        {shouldScroll ? (
          <span
            key={`${trackKey}-${text}`}
            className="spotify-mini-marquee-track"
            style={
              {
                '--marquee-shift': `-${overflowPx}px`,
                '--marquee-duration': `${durationSec}s`,
              } as React.CSSProperties
            }
          >
            {children ?? text}
          </span>
        ) : (
          <span className="block truncate">{children ?? text}</span>
        )}
      </Tag>
    );
  }
);
