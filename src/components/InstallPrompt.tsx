import React, { useState, useEffect } from 'react';
import { Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { GITHUB_RELEASES_URL, GITHUB_REPO_URL, isNativeCapacitor } from '../utils/capacitorAudio';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: Array<string>;
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export const InstallPrompt: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (isNativeCapacitor()) return;
    if (localStorage.getItem('pwa-prompt-dismissed') === 'true') return;

    const isMobile = typeof window !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true);

    if (isMobile && !isStandalone) {
      setIsVisible(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (localStorage.getItem('pwa-prompt-dismissed') === 'true') return;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setIsVisible(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsVisible(false);
    }
    setDeferredPrompt(null);
  };

  if (!isVisible || isNativeCapacitor()) return null;

  return (
    <div className="fixed top-14 sm:top-3 left-1/2 -translate-x-1/2 z-50 w-[94%] sm:w-auto max-w-md pointer-events-auto">
      <div className="bg-[#181818]/95 backdrop-blur-xl border border-white/15 rounded-2xl px-3.5 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.85)] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-4 h-4 text-[#1ed760] shrink-0" />
            <span className="text-white font-bold text-xs sm:text-sm truncate">
              Get Travel Moods App
            </span>
          </div>
          <button
            type="button"
            aria-label="Dismiss install prompt"
            onClick={() => {
              setIsVisible(false);
              localStorage.setItem('pwa-prompt-dismissed', 'true');
            }}
            className="p-1 text-[#b3b3b3] hover:text-white transition-colors rounded-full hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {deferredPrompt && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="flex items-center gap-1.5 bg-white hover:bg-neutral-200 text-black px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install Web App</span>
            </button>
          )}
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 bg-[#1ed760] hover:bg-[#1fdf64] text-black px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer"
            title="Get Android App (GitHub)"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Get Android App (GitHub)</span>
          </a>
        </div>

        <p className="text-[10px] text-[#b3b3b3] flex items-center justify-between gap-2">
          <span>Travel Moods — Personal Music Player</span>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/85 hover:text-white underline underline-offset-2 shrink-0"
          >
            GitHub
          </a>
        </p>
      </div>
    </div>
  );
};
