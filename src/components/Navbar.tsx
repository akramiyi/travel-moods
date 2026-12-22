import React, { useState, useEffect } from 'react';
import { ExternalLink, Radio, Music2, User as UserIcon } from 'lucide-react';
import { GITHUB_RELEASES_URL, isNativeCapacitor } from '../utils/capacitorAudio';
import type { User } from '../utils/supabaseClient';

interface NavbarProps {
  isHidden?: boolean;
  activeTab: 'moods' | 'music';
  onTabChange: (tab: 'moods' | 'music') => void;
  user?: User | null;
  onOpenAuth?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  isHidden = false,
  activeTab,
  onTabChange,
  user,
  onOpenAuth,
}) => {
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
      className={`fixed top-0 left-0 right-0 z-40 pl-[max(0.625rem,var(--tm-safe-left))] pr-[max(0.625rem,var(--tm-safe-right))] sm:pl-[max(1.5rem,var(--tm-safe-left))] sm:pr-[max(1.5rem,var(--tm-safe-right))] pt-[max(0.65rem,var(--tm-safe-top))] [@media(max-height:500px)]:pt-[max(0.35rem,var(--tm-safe-top))] pb-2.5 [@media(max-height:500px)]:pb-1.5 flex items-center justify-between gap-1.5 sm:gap-3 text-white font-sans ${
        activeTab === 'music'
          ? 'lg:hidden bg-[#0c0e0e]/88 backdrop-blur-xl pointer-events-none transition-opacity duration-100 '
          : 'bg-gradient-to-b from-slate-950/65 via-slate-950/25 to-transparent backdrop-blur-sm transition-opacity duration-500 '
      }${
        isHidden ? 'opacity-0 pointer-events-none invisible' : activeTab === 'music' ? 'opacity-100 visible' : 'opacity-100 pointer-events-auto visible'
      }`}
    >
      {/* Top Left: Live Clock (Moods Tab Only) */}
      {activeTab === 'moods' && (
        <div className="flex items-center gap-1.5 sm:gap-2 bg-black/55 backdrop-blur-md px-2.5 sm:px-3 py-1.5 rounded-full border border-white/15 shadow-md shrink-0">
          <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
          <span className="sm:hidden font-mono text-[10px] font-semibold text-white tracking-tight whitespace-nowrap">
            {timeShort || '12:00 pm'}
          </span>
          <span className="hidden sm:inline font-mono text-xs sm:text-sm font-semibold text-white tracking-wider whitespace-nowrap">
            {timeFull || '12:00:00 pm'}
          </span>
        </div>
      )}

      {/* Top Center: Moods | Music Section Switcher */}
      <nav
        aria-label="Primary sections"
        role="tablist"
        className="pointer-events-auto flex items-center bg-black/70 backdrop-blur-xl p-1 rounded-full border border-white/15 shadow-lg shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'moods'}
          tabIndex={isHidden ? -1 : 0}
          onClick={() => onTabChange('moods')}
          className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1 rounded-full text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'moods'
              ? 'bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.5)]'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Radio className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span>Moods</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'music'}
          tabIndex={isHidden ? -1 : 0}
          onClick={() => onTabChange('music')}
          className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1 rounded-full text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'music'
              ? 'bg-white text-black shadow-md'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Music2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span>Music</span>
        </button>
      </nav>

      {/* Top Right: Spotify & YT Music High-Contrast Links (Moods Tab Only) */}
      {activeTab === 'moods' ? (
        <div className="flex items-center gap-1 sm:gap-2 text-xs font-medium shrink-0">
          {!isNativeCapacitor() && (
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={isHidden ? -1 : 0}
              className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black font-bold transition-all hover:scale-105 shadow-md"
              title="Get Android App (GitHub)"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden text-[11px]">Get App</span>
              <span className="hidden sm:inline text-xs">Get Android App (GitHub)</span>
            </a>
          )}
          <a
            href="https://open.spotify.com/playlist/2AVjI8Z57bqMJVtU3V9X1Q"
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={isHidden ? -1 : 0}
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-full bg-black/60 hover:bg-emerald-950/90 text-white border border-emerald-400/40 backdrop-blur-md transition-all hover:scale-105 shadow-md"
            title="Open Spotify Playlist"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="hidden min-[420px]:inline font-semibold text-[11px] sm:text-xs">Spotify</span>
            <span className="min-[420px]:hidden font-semibold text-[10px]">SP</span>
            <ExternalLink className="hidden sm:inline w-3 h-3 text-emerald-300" />
          </a>

          <a
            href="https://music.youtube.com/playlist?list=PLeatb7hupNV_AWUl_7ttbsKeCQh8tF5N4"
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={isHidden ? -1 : 0}
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-full bg-black/60 hover:bg-red-950/90 text-white border border-red-400/40 backdrop-blur-md transition-all hover:scale-105 shadow-md"
            title="Open YouTube Music Playlist"
          >
            <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
            <span className="hidden min-[420px]:inline font-semibold text-[11px] sm:text-xs">YT Music</span>
            <span className="min-[420px]:hidden font-semibold text-[10px]">YT</span>
            <ExternalLink className="hidden sm:inline w-3 h-3 text-red-300" />
          </a>
        </div>
      ) : (
        <div className="pointer-events-auto flex items-center justify-end gap-1.5 shrink-0">
          {!isNativeCapacitor() && (
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={isHidden ? -1 : 0}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black font-bold text-[11px] shadow-md transition-transform hover:scale-105"
              title="Get Android App (GitHub)"
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span className="hidden min-[400px]:inline">Get Android App (GitHub)</span>
              <span className="min-[400px]:hidden">Get App</span>
            </a>
          )}
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              tabIndex={isHidden ? -1 : 0}
              className={`flex items-center gap-2 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] text-white transition-all cursor-pointer shadow-md text-xs font-bold ${
                user ? 'p-1 pr-3' : 'px-3 py-1.5'
              }`}
              title={user ? user.email || 'Account' : 'Sign In'}
            >
              {user?.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Profile"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
              ) : user ? (
                <span className="w-7 h-7 rounded-full bg-[#1ed760] text-black font-black text-xs flex items-center justify-center shrink-0">
                  {(user.email || 'U')[0].toUpperCase()}
                </span>
              ) : (
                <UserIcon className="w-4 h-4 text-[#1ed760] shrink-0" />
              )}
              <span className="truncate max-w-[96px]">
                {user ? user.user_metadata?.full_name?.split(' ')[0] || 'Account' : 'Sign In'}
              </span>
            </button>
          )}
        </div>
      )}
    </header>
  );
};
