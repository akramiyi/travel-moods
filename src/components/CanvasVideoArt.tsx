import React, { useEffect, useRef, useState } from 'react';
import { Track } from '../types';
import { fetchCanvasCached } from '../utils/canvasCache';
import { buildProxyStreamUrl } from '../utils/musicApi';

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

export const CanvasVideoArt: React.FC<CanvasVideoArtProps> = ({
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
  const [usedProxy, setUsedProxy] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const effectiveTrackId = track.track_id || track.id;
  const coverSrc = track.coverUrl || '/pwa-512x512.png';

  useEffect(() => {
    setCanvasUrl(null);
    setUsedProxy(false);
    setVideoFailed(false);
    setVideoReady(false);

    if (!isVisible || !track.id || track.id === 'placeholder') {
      return;
    }

    let active = true;
    fetchCanvasCached(effectiveTrackId, track.title, track.artist).then((resolved) => {
      if (!active) return;
      setCanvasUrl(resolved);
    });

    return () => {
      active = false;
    };
  }, [isVisible, track.id, effectiveTrackId, track.title, track.artist]);

  const activeVideoSrc =
    isVisible && canvasUrl && !videoFailed
      ? usedProxy
        ? buildProxyStreamUrl(canvasUrl) || null
        : canvasUrl
      : null;

  useEffect(() => {
    onVideoReadyChange?.(Boolean(isVisible && activeVideoSrc && videoReady && !videoFailed));
  }, [isVisible, activeVideoSrc, videoReady, videoFailed, onVideoReadyChange]);

  const syncPlayback = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    el.defaultMuted = true;
    const isPageVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
    if (isVisible && isPlaying && isPageVisible) {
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
    } else {
      try {
        el.pause();
      } catch {
        // Ignore
      }
    }
  };

  useEffect(() => {
    syncPlayback();
  }, [isVisible, isPlaying, activeVideoSrc]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => syncPlayback();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isVisible, isPlaying, activeVideoSrc]);

  // Explicitly release decoded video buffer on unmount/source change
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
          key={`${track.id}:${activeVideoSrc}`}
          src={activeVideoSrc}
          poster={showFallbackImg ? coverSrc : undefined}
          autoPlay={isPlaying}
          loop
          muted
          playsInline
          preload="metadata"
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          onClick={onClick}
          onLoadedData={() => {
            setVideoReady(true);
            syncPlayback();
          }}
          onCanPlay={syncPlayback}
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
          className={`absolute inset-0 ${className} transition-opacity duration-300 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
};
