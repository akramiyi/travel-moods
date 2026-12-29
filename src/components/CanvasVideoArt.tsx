import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Track } from '../types';
import {
  fetchCanvasBlobUrl,
  fetchCanvasCached,
  getCachedCanvasBlobUrl,
  pinCanvasBlobUrl,
} from '../utils/canvasCache';
import { isLightweightCanvasUrl } from '../../api/_lib/canvasMatcher.js';
import { buildProxyStreamUrl } from '../utils/musicApi';

const TRANSPARENT_POSTER_GIF =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface CanvasVideoArtProps {
  track: Track;
  isVisible: boolean;
  isPlaying: boolean;
  alt?: string;
  className?: string;
  showFallbackImg?: boolean;
  onClick?: () => void;
  onVideoReadyChange?: (ready: boolean) => void;
}

const CanvasVideoArtInner: React.FC<CanvasVideoArtProps> = ({
  track,
  isVisible,
  isPlaying,
  alt,
  className = 'w-full h-full object-cover',
  showFallbackImg = true,
  onClick,
  onVideoReadyChange,
}) => {
  const [canvasUrl, setCanvasUrl] = useState<string | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [isBlobBacked, setIsBlobBacked] = useState(false);
  const [usedProxy, setUsedProxy] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onVideoReadyRef = useRef(onVideoReadyChange);
  const isPlayingRef = useRef(isPlaying);
  const isVisibleRef = useRef(isVisible);
  const framePaintedRef = useRef(false);

  useEffect(() => {
    onVideoReadyRef.current = onVideoReadyChange;
  }, [onVideoReadyChange]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isVisibleRef.current = isVisible;
  }, [isVisible]);

  const effectiveTrackId = track.track_id || track.id;
  const coverSrc = track.coverUrl || '/pwa-512x512.png';

  // Resolve Canvas URL + pre-buffer into local RAM Blob URL so WebView plays at locked 60fps
  useEffect(() => {
    setCanvasUrl(null);
    setResolvedSrc(null);
    setIsBlobBacked(false);
    setUsedProxy(false);
    setVideoFailed(false);
    setVideoReady(false);
    framePaintedRef.current = false;

    if (!isVisible || !track.id || track.id === 'placeholder') {
      return;
    }

    let active = true;
    fetchCanvasCached(effectiveTrackId, track.title, track.artist).then(async (resolved) => {
      if (!active || !resolved) return;
      setCanvasUrl(resolved);

      const immediateBlob = getCachedCanvasBlobUrl(resolved);
      if (immediateBlob) {
        setResolvedSrc(immediateBlob);
        setIsBlobBacked(true);
        return;
      }

      // Lightweight 720w (~6MB, ~1.6Mbps) / third-party Canvas clips stream smoothly in ~2-4s without
      // waiting for full download; heavy 1920w (~18MB, ~4.9Mbps) pre-buffer to RAM Blob to avoid CDN stalls.
      if (isLightweightCanvasUrl(resolved)) {
        setResolvedSrc(resolved);
        setIsBlobBacked(false);
        return;
      }

      // Single-stream download into RAM Blob prevents throttled CDN stutter ("atak-atak")
      const media = await fetchCanvasBlobUrl(resolved);
      if (!active || !media.src) return;
      setResolvedSrc(media.src);
      setIsBlobBacked(media.isBlob);
    });

    return () => {
      active = false;
    };
  }, [isVisible, track.id, effectiveTrackId, track.title, track.artist]);

  const activeVideoSrc =
    isVisible && resolvedSrc && !videoFailed
      ? usedProxy && canvasUrl
        ? buildProxyStreamUrl(canvasUrl) || null
        : resolvedSrc
      : null;

  useEffect(() => {
    if (!isBlobBacked || !activeVideoSrc) return;
    return pinCanvasBlobUrl(activeVideoSrc);
  }, [isBlobBacked, activeVideoSrc]);

  useEffect(() => {
    onVideoReadyRef.current?.(Boolean(isVisible && activeVideoSrc && videoReady && !videoFailed));
  }, [isVisible, activeVideoSrc, videoReady, videoFailed]);

  const markReadyAfterFrame = useCallback((el: HTMLVideoElement) => {
    if (!el || el.videoWidth <= 0) return;
    const reveal = () => {
      framePaintedRef.current = true;
      setVideoReady(true);
    };
    const rVfc = (
      el as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      }
    ).requestVideoFrameCallback;

    if (typeof rVfc === 'function' && !el.paused) {
      try {
        rVfc.call(el, () => {
          if (videoRef.current === el) reveal();
        });
        return;
      } catch {
        // Fallback below
      }
    }
    reveal();
  }, []);

  const syncPlayback = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    el.defaultMuted = true;
    const isPageVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
    if (isVisibleRef.current && isPlayingRef.current && isPageVisible) {
      if (!el.paused) return;
      try {
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Silently ignore WebView autoplay restrictions
          });
        }
      } catch {
        // Ignore synchronous play failures
      }
    } else if (!el.paused) {
      try {
        el.pause();
      } catch {
        // Ignore
      }
    }
  }, []);

  useEffect(() => {
    syncPlayback();
  }, [isVisible, isPlaying, activeVideoSrc, syncPlayback]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => syncPlayback();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [syncPlayback]);

  // Release decoded video buffer cleanly when switching tracks or unmounting
  useEffect(() => {
    const el = videoRef.current;
    return () => {
      if (!el) return;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // Ignore
      }
    };
  }, [activeVideoSrc, track.id]);

  return (
    <div className="relative w-full h-full">
      {showFallbackImg && (
        <img
          src={coverSrc}
          alt={alt || track.title}
          referrerPolicy="no-referrer"
          onClick={onClick}
          className={className}
        />
      )}
      {activeVideoSrc && (
        <video
          ref={videoRef}
          data-tm-canvas-video="true"
          key={`${track.id}:${activeVideoSrc}`}
          src={activeVideoSrc}
          poster={showFallbackImg ? coverSrc : TRANSPARENT_POSTER_GIF}
          autoPlay={isPlaying}
          loop
          muted
          playsInline
          preload="auto"
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          onClick={onClick}
          style={{
            transform: showFallbackImg
              ? 'translate3d(0, 0, 0)'
              : 'translate3d(0, 0, 0) scale(1.16)',
            WebkitTransform: showFallbackImg
              ? 'translate3d(0, 0, 0)'
              : 'translate3d(0, 0, 0) scale(1.16)',
            willChange: 'transform',
          }}
          onCanPlayThrough={() => {
            const el = videoRef.current;
            if (!el) return;
            syncPlayback();
            if (el.paused && !framePaintedRef.current) {
              // Decode frame 1 silently even if track starts paused so user never sees a blank canvas box
              if (el.currentTime < 0.05) {
                try {
                  el.currentTime = 0.08;
                } catch {
                  // Ignore
                }
              }
            }
            if (!el.paused || framePaintedRef.current) {
              markReadyAfterFrame(el);
            }
          }}
          onSeeked={() => {
            const el = videoRef.current;
            if (el && (isBlobBacked || el.readyState >= 3)) {
              markReadyAfterFrame(el);
            }
          }}
          onPlaying={() => {
            const el = videoRef.current;
            if (el) markReadyAfterFrame(el);
          }}
          onWaiting={() => {
            // If progressive remote fallback ever stalls mid-playback, hide cleanly behind poster until recovered
            if (!isBlobBacked) {
              setVideoReady(false);
            }
          }}
          onError={() => {
            setVideoReady(false);
            if (!usedProxy && canvasUrl) {
              const proxied = buildProxyStreamUrl(canvasUrl);
              if (proxied && proxied !== activeVideoSrc) {
                setUsedProxy(true);
                return;
              }
            }
            setVideoFailed(true);
          }}
          className={`pointer-events-none absolute inset-0 ${className} transition-opacity duration-300 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
};

export const CanvasVideoArt = React.memo(
  CanvasVideoArtInner,
  (prev, next) =>
    prev.track.id === next.track.id &&
    prev.track.track_id === next.track.track_id &&
    prev.track.coverUrl === next.track.coverUrl &&
    prev.isVisible === next.isVisible &&
    prev.isPlaying === next.isPlaying &&
    prev.showFallbackImg === next.showFallbackImg &&
    prev.className === next.className
);
