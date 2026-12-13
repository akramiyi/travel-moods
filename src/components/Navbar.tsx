import React, { useState, useEffect } from 'react';
import { ExternalLink } from 'lucide-react';

interface NavbarProps {
  isHidden?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ isHidden = false }) => {
  const [timeFull, setTimeFull] = useState('');
  const [timeShort, setTimeShort] = useState('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeFull(
        now
          .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })
          .toLowerCase()
      );
      setTimeShort(
        now
          .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
          .toLowerCase()
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header
      aria-hidden={isHidden}
      className={`fixed top-0 left-0 right-0 z-40 px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 text-white font-sans bg-gradient-to-b from-black/70 via-black/30 to-transparent transition-opacity duration-500 ${
        isHidden ? 'opacity-0 pointer-events-none invisible' : 'opacity-100 pointer-events-auto visible'
      }`}
    >
      {/* Top Left: Live Clock */}
      <div className="flex items-center gap-2 bg-black/50 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/15 shadow-md">
        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
        <span className="sm:hidden font-mono text-xs font-semibold text-white tracking-wide whitespace-nowrap">
          {timeShort || '12:00 pm'}
        </span>
        <span className="hidden sm:inline font-mono text-xs sm:text-sm font-semibold text-white tracking-wider whitespace-nowrap">
          {timeFull || '12:00:00 pm'}
        </span>
      </div>

      {/* Top Right: Spotify & YT Music High-Contrast Links */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 text-xs font-medium shrink-0">
        <a
          href="https://open.spotify.com/playlist/2AVjI8Z57bqMJVtU3V9X1Q"
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={isHidden ? -1 : 0}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-black/60 hover:bg-emerald-950/90 text-white border border-emerald-400/40 backdrop-blur-md transition-all hover:scale-105 shadow-md"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
          <span className="font-semibold text-[11px] sm:text-xs">Spotify</span>
          <ExternalLink className="w-3 h-3 text-emerald-300" />
        </a>

        <a
          href="https://music.youtube.com/playlist?list=PLeatb7hupNV_AWUl_7ttbsKeCQh8tF5N4"
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={isHidden ? -1 : 0}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-black/60 hover:bg-red-950/90 text-white border border-red-400/40 backdrop-blur-md transition-all hover:scale-105 shadow-md"
        >
          <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
          <span className="font-semibold text-[11px] sm:text-xs">YT Music</span>
          <ExternalLink className="w-3 h-3 text-red-300" />
        </a>
      </div>
    </header>
  );
};
