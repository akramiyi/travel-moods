import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Track } from '../types';
import {
  beginCanvasStreamLease,
  fetchCanvasBlobUrl,
  fetchCanvasCached,
  getCachedCanvasBlobUrl,
  getCachedCanvasUrlSync,
  pinCanvasBlobUrl,
  readPersistentCanvasBlobUrl,
} from '../utils/canvasCache';
import { buildProxyStreamUrl } from '../utils/musicApi';

const TRANSPARENT_POSTER_GIF =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface CanvasVideoArtProps {
  track: Track;
  isVisible: boolean;
  isPlaying?: boolean;
  /** When false (Spotify default), Canvas continues looping while visible even when audio is paused. */
  pauseWhenAudioPaused?: boolean;
  alt?: string;
  className?: string;
  showFallbackImg?: boolean;
  onClick?: () => void;
  onVideoReadyChange?: (ready: boolean) => void;
}

const CanvasVideoArtInner: React.FC<CanvasVideoArtProps> = ({
  track,
  isVisible,
  isPlaying = true,
  pauseWhenAudioPaused = false,
  alt,
  className = 'w-full h-full object-cover',
  showFallbackImg = true,
  onClick,
  onVideoReadyChange,
}) => {
  const effectiveTrackId = track.track_id || track.id;
  const coverSrc = track.coverUrl || '/pwa-512x512.png';

  const initialSyncUrl =
    isVisible && track.id && track.id !== 'placeholder'
      ? getCachedCanvasUrlSync(effectiveTrackId, track.title, track.artist) || null
      : null;
  const initialSyncBlob = initialSyncUrl ? getCachedCanvasBlobUrl(initialSyncUrl) : null;

  const [canvasUrl, setCanvasUrl] = useState<string | null>(initialSyncUrl);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(initialSyncBlob || initialSyncUrl);
  const [pendingBlobSrc, setPendingBlobSrc] = useState<string | null>(null);
  const [isBlobBacked, setIsBlobBacked] = useState<boolean>(Boolean(initialSyncBlob));
  const [usedProxy, setUsedProxy] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const shouldPlay = isVisible && (!pauseWhenAudioPaused || Boolean(isPlaying));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onVideoReadyRef = useRef(onVideoReadyChange);
  const shouldPlayRef = useRef(shouldPlay);
  const framePaintedRef = useRef(false);

  useEffect(() => {
    onVideoReadyRef.current = onVideoReadyChange;
  }, [onVideoReadyChange]);

  useEffect(() => {
    shouldPlayRef.current = shouldPlay;
  }, [shouldPlay]);

  const lastActiveVideoKeyRef = useRef<string>('');
  const lastResolvedSrcRef = useRef<string | null>(null);
  const streamLeaseRef = useRef<(() => void) | null>(null);
  const bgBlobWarmStartedRef = useRef<boolean>(false);

  // Resolve Canvas URL + stream immediately while pre-buffering local MP4 Blob for glitch-free 60fps loops
  useEffect(() => {
    if (!isVisible || !track.id || track.id === 'placeholder') {
      lastActiveVideoKeyRef.current = '';
      lastResolvedSrcRef.current = null;
      streamLeaseRef.current?.();
      streamLeaseRef.current = null;
      bgBlobWarmStartedRef.current = false;
      setCanvasUrl(null);
      setResolvedSrc(null);
      setPendingBlobSrc(null);
      setIsBlobBacked(false);
      setUsedProxy(false);
      setVideoFailed(false);
      setVideoReady(false);
      framePaintedRef.current = false;
      return;
    }

    const activeTrackKey = `${track.id}::${effectiveTrackId || ''}`;
    const syncUrl = getCachedCanvasUrlSync(effectiveTrackId, track.title, track.artist) || null;
    const syncBlob = syncUrl ? getCachedCanvasBlobUrl(syncUrl) : null;
    const nextImmediateSrc = syncBlob || syncUrl;

    // Prevent metadata updates on the same playing track from wiping the active video back to the poster
    if (
      lastActiveVideoKeyRef.current === activeTrackKey &&
      lastResolvedSrcRef.current &&
      (!nextImmediateSrc || nextImmediateSrc === lastResolvedSrcRef.current)
    ) {
      return;
    }

    lastActiveVideoKeyRef.current = activeTrackKey;
    lastResolvedSrcRef.current = nextImmediateSrc;
    streamLeaseRef.current?.();
    streamLeaseRef.current = null;
    bgBlobWarmStartedRef.current = false;

    setCanvasUrl(syncUrl);
    setResolvedSrc(nextImmediateSrc);
    setPendingBlobSrc(null);
    setIsBlobBacked(Boolean(syncBlob));
    setUsedProxy(false);
    setVideoFailed(false);
    setVideoReady(false);
    framePaintedRef.current = false;

    let active = true;
    let retryTimer: number | null = null;

    const attachMediaForUrl = async (resolved: string) => {
      if (!active || !resolved) return;
      setCanvasUrl(resolved);

      const immediateBlob = getCachedCanvasBlobUrl(resolved);
      if (immediateBlob) {
        lastResolvedSrcRef.current = immediateBlob;
        setResolvedSrc(immediateBlob);
        setPendingBlobSrc(null);
        setIsBlobBacked(true);
        return;
      }

      const persistedBlob = await readPersistentCanvasBlobUrl(resolved);
      if (!active) return;
      if (persistedBlob) {
        lastResolvedSrcRef.current = persistedBlob;
        setResolvedSrc(persistedBlob);
        setPendingBlobSrc(null);
        setIsBlobBacked(true);
        return;
      }

      // Hold exclusive remote stream lease while <video> buffers so background warmers never compete
      streamLeaseRef.current?.();
      streamLeaseRef.current = beginCanvasStreamLease(resolved);
      lastResolvedSrcRef.current = resolved;
      setResolvedSrc(resolved);
      setIsBlobBacked(false);
    };

    const resolveCanvasWithRetry = async (attempt: number) => {
      const resolved = await fetchCanvasCached(effectiveTrackId, track.title, track.artist);
      if (!active) return;
      if (resolved) {
        void attachMediaForUrl(resolved);
        return;
      }
      if (attempt < 1) {
        retryTimer = window.setTimeout(() => {
          if (active) void resolveCanvasWithRetry(attempt + 1);
        }, 2500);
      }
    };

    if (syncUrl && !syncBlob) {
      void attachMediaForUrl(syncUrl);
    } else if (!syncUrl) {
      void resolveCanvasWithRetry(0);
    }

    return () => {
      active = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      streamLeaseRef.current?.();
      streamLeaseRef.current = null;
    };
  }, [isVisible, track.id, effectiveTrackId, track.title, track.artist]);

  const activeVideoSrc =
    isVisible && resolvedSrc && !videoFailed
      ? usedProxy && canvasUrl
        ? buildProxyStreamUrl(canvasUrl) || null
        : resolvedSrc
      : null;

  useEffect(() => {
    const activePinSrc = isBlobBacked ? activeVideoSrc : pendingBlobSrc;
    if (!activePinSrc || !activePinSrc.startsWith('blob:')) return;
    return pinCanvasBlobUrl(activePinSrc);
  }, [isBlobBacked, activeVideoSrc, pendingBlobSrc]);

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
    if (shouldPlayRef.current && isPageVisible) {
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
  }, [shouldPlay, activeVideoSrc, syncPlayback]);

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
  }, [track.id]);

  const persistCanvasOnceBuffered = useCallback(
    (el: HTMLVideoElement) => {
      if (isBlobBacked || !canvasUrl || bgBlobWarmStartedRef.current) return;
      if (el.duration > 0 && el.buffered.length > 0) {
        const bufEnd = el.buffered.end(el.buffered.length - 1);
        if (bufEnd >= el.duration - 0.75) {
          streamLeaseRef.current?.();
          streamLeaseRef.current = null;
          bgBlobWarmStartedRef.current = true;
          void fetchCanvasBlobUrl(canvasUrl, { allowWhileStreaming: true });
        }
      }
    },
    [isBlobBacked, canvasUrl]
  );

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
          key={track.id}
          src={activeVideoSrc}
          poster={showFallbackImg ? coverSrc : TRANSPARENT_POSTER_GIF}
          autoPlay={shouldPlay}
          loop={!pendingBlobSrc || isBlobBacked}
          muted
          playsInline
          preload="auto"
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          onClick={onClick}
          onLoadedData={() => {
            const el = videoRef.current;
            syncPlayback();
            if (el && el.videoWidth > 0 && (!el.paused || isBlobBacked)) {
              markReadyAfterFrame(el);
            }
          }}
          onCanPlay={() => {
            const el = videoRef.current;
            if (!el) return;
            syncPlayback();
            if (!el.paused || framePaintedRef.current || isBlobBacked) {
              markReadyAfterFrame(el);
            }
          }}
          onCanPlayThrough={() => {
            const el = videoRef.current;
            if (!el) return;
            syncPlayback();
            if (!el.paused || framePaintedRef.current || isBlobBacked) {
              markReadyAfterFrame(el);
            }
            persistCanvasOnceBuffered(el);
          }}
          onProgress={() => {
            const el = videoRef.current;
            if (el) persistCanvasOnceBuffered(el);
          }}
          onEnded={() => {
            if (pendingBlobSrc && !isBlobBacked) {
              setResolvedSrc(pendingBlobSrc);
              setPendingBlobSrc(null);
              setIsBlobBacked(true);
            }
          }}
          onSeeked={() => {
            const el = videoRef.current;
            if (el && (isBlobBacked || el.readyState >= 2)) {
              markReadyAfterFrame(el);
            }
          }}
          onPlaying={() => {
            const el = videoRef.current;
            if (el) markReadyAfterFrame(el);
          }}
          onWaiting={() => {
            // Keep the last painted video frame visible during transient buffering or loop seeks;
            // never flip videoReady back to false and flash the static poster mid-playback.
          }}
          onError={() => {
            if (!usedProxy && canvasUrl) {
              const proxied = buildProxyStreamUrl(canvasUrl);
              if (proxied && proxied !== activeVideoSrc) {
                lastResolvedSrcRef.current = proxied;
                setUsedProxy(true);
                return;
              }
            }
            setVideoReady(false);
            setVideoFailed(true);
          }}
          className={`pointer-events-none absolute inset-0 ${className} transition-opacity duration-200 ${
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
    Boolean(prev.pauseWhenAudioPaused) === Boolean(next.pauseWhenAudioPaused) &&
    (!next.pauseWhenAudioPaused || prev.isPlaying === next.isPlaying) &&
    prev.showFallbackImg === next.showFallbackImg &&
    prev.className === next.className
);
