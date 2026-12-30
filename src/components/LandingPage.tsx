import React from 'react';
import { Capacitor } from '@capacitor/core';
import { Radio, Music2, Sparkles, ArrowRight, Headphones, Compass } from 'lucide-react';
import fallbackHeroImage from '../assets/images/mobile_bg_4.jpg';
import { DEFAULT_APP_ORIGIN } from '../utils/capacitorAudio';

const HERO_WALLPAPER_URL = Capacitor.isNativePlatform()
  ? `${DEFAULT_APP_ORIGIN.replace(/\/+$/, '')}/wallpapers/travel_jeep_mountain_1786438872225.jpg`
  : '/wallpapers/travel_jeep_mountain_1786438872225.jpg';

interface LandingPageProps {
  onSelectMode: (mode: 'moods' | 'music') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onSelectMode }) => {
  return (
    <div className="relative min-h-dvh w-full bg-black text-white overflow-y-auto flex flex-col items-center justify-center px-4 py-10 sm:py-16">
      {/* Cinematic Backdrop */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <img
          src={HERO_WALLPAPER_URL}
          onError={(e) => {
            const img = e.currentTarget;
            if (img.dataset.fallbackApplied) return;
            img.dataset.fallbackApplied = '1';
            img.src = fallbackHeroImage;
          }}
          alt="Travel Moods Road Trip Backdrop"
          className="w-full h-full object-cover object-center scale-105 filter brightness-50 blur-[2px]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/55 to-black/90" />
      </div>

      {/* Main Content */}
      <div className="relative z-10 w-full max-w-4xl mx-auto flex flex-col items-center text-center space-y-6 sm:space-y-8">
        {/* Top Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-xs font-mono text-cyan-200 shadow-lg">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
          <span>TRAVEL MOODS • @akramiyi</span>
        </div>

        {/* Hero Title */}
        <div className="space-y-2">
          <h1 className="text-4xl sm:text-6xl font-black tracking-tight font-['Poppins',sans-serif] leading-tight">
            <span className="text-white">सफर</span>{' '}
            <span className="text-red-500">ट्रैवल मूड्स</span>
          </h1>
          <p className="text-xs sm:text-base text-slate-300 max-w-xl mx-auto">
            Choose your vibe — enjoy scenic Road Trip Radio with dynamic wallpapers or dive into
            full-screen Music streaming &amp; playlists.
          </p>
        </div>

        {/* Two Big Attractive Mode Cards */}
        <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 pt-2">
          {/* Card 1: Moods */}
          <button
            type="button"
            onClick={() => onSelectMode('moods')}
            className="group relative text-left p-6 sm:p-7 rounded-3xl bg-gradient-to-br from-[#4a2b25]/85 via-slate-950/85 to-black/90 border border-red-500/35 hover:border-red-400 backdrop-blur-xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] hover:shadow-[0_20px_60px_rgba(239,68,68,0.25)] transition-all duration-300 hover:-translate-y-1 cursor-pointer overflow-hidden"
          >
            <div className="flex items-center justify-between mb-5">
              <div className="w-12 h-12 rounded-2xl bg-red-500/20 border border-red-400/40 flex items-center justify-center text-red-400 group-hover:scale-110 transition-transform">
                <Radio className="w-6 h-6" />
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-1 rounded-full bg-red-500/20 text-red-200 border border-red-400/30">
                <Compass className="w-3 h-3" />
                /moods
              </span>
            </div>

            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Moods</h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
              Cinematic travel wallpapers, 90s Bollywood retro classics, AI Mood Mix, Sleep Timer
              &amp; Road Trip Awake mode.
            </p>

            <div className="mt-6 inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-red-400 group-hover:text-red-300">
              <span>Open Road Trip Radio</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* Card 2: Music */}
          <button
            type="button"
            onClick={() => onSelectMode('music')}
            className="group relative text-left p-6 sm:p-7 rounded-3xl bg-gradient-to-br from-emerald-950/80 via-slate-950/85 to-black/90 border border-emerald-400/35 hover:border-emerald-300 backdrop-blur-xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] hover:shadow-[0_20px_60px_rgba(16,185,129,0.25)] transition-all duration-300 hover:-translate-y-1 cursor-pointer overflow-hidden"
          >
            <div className="flex items-center justify-between mb-5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 group-hover:scale-110 transition-transform">
                <Music2 className="w-6 h-6" />
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                <Headphones className="w-3 h-3" />
                /music
              </span>
            </div>

            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Music</h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
              Full-screen Travel Moods Music player with global search, popular songs, albums, 3-band EQ
              &amp; synced lyrics.
            </p>

            <div className="mt-6 inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-400 group-hover:text-emerald-300">
              <span>Open Music Player</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
