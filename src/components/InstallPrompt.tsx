import React, { useState, useEffect } from 'react';
import { Download, X } from 'lucide-react';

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
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();

      if (localStorage.getItem('pwa-prompt-dismissed') === 'true') {
        return;
      }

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

  if (!isVisible) return null;

  return (
    <div className="fixed top-14 sm:top-3 left-1/2 -translate-x-1/2 z-50 w-[92%] sm:w-auto max-w-sm pointer-events-auto">
      <div className="bg-slate-950/90 backdrop-blur-xl border border-cyan-500/35 rounded-full px-3 py-1.5 flex items-center justify-between gap-2 shadow-[0_8px_30px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-2 min-w-0">
          <Download className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-slate-100 font-medium text-xs sm:text-sm truncate">
            Install Travel Moods?
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleInstallClick}
            className="bg-[#d4f82a] hover:bg-[#bce019] text-black px-3 py-1 rounded-full text-xs font-bold tracking-wider transition-colors cursor-pointer"
          >
            INSTALL
          </button>

          <button
            type="button"
            aria-label="Dismiss install prompt"
            onClick={() => {
              setIsVisible(false);
              localStorage.setItem('pwa-prompt-dismissed', 'true');
            }}
            className="p-1.5 text-slate-300 hover:text-white transition-colors rounded-full hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
