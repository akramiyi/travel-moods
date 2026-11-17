import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { MusicPlayer } from './components/MusicPlayer';
import { InstallPrompt } from './components/InstallPrompt';
import travelHeroImage from './assets/images/travel_jeep_mountain_1786438872225.jpg';
import mobileBg1 from './assets/images/mobile_bg_1.jpg';
import mobileBg2 from './assets/images/mobile_bg_2.jpg';
import mobileBg3 from './assets/images/mobile_bg_3.jpg';
import mobileBg4 from './assets/images/mobile_bg_4.jpg';
import mobileBg5 from './assets/images/mobile_bg_5.jpg';
import mobileBg6 from './assets/images/mobile_bg_6.jpg';
import mobileBg7 from './assets/images/mobile_bg_7.jpg';
import mobileBg8 from './assets/images/mobile_bg_8.jpg';
import mobileBg9 from './assets/images/mobile_bg_9.jpg';
import mobileBg10 from './assets/images/mobile_bg_10.jpg';
import mobileBg11 from './assets/images/mobile_bg_11.jpg';
import mobileBg12 from './assets/images/mobile_bg_12.jpg';
import mobileBg13 from './assets/images/mobile_bg_13.jpg';
import mobileBg14 from './assets/images/mobile_bg_14.jpg';
import mobileBg15 from './assets/images/mobile_bg_15.jpg';
import mobileBg16 from './assets/images/mobile_bg_16.jpg';
import mobileBg17 from './assets/images/mobile_bg_17.jpg';
import mobileBg18 from './assets/images/mobile_bg_18.jpg';
import mobileBg19 from './assets/images/mobile_bg_19.jpg';
import mobileBg20 from './assets/images/mobile_bg_20.jpg';

// Pinterest Board URL for dynamic aesthetic wallpapers
const PINTEREST_BOARD_URL = "https://in.pinterest.com/meakramiyi/travel-moods/";

// Fallback images (local aesthetic travel wallpapers so the app never breaks)
const FALLBACK_WALLPAPERS: string[] = [
  travelHeroImage,
  mobileBg1, mobileBg2, mobileBg3, mobileBg4, mobileBg5,
  mobileBg6, mobileBg7, mobileBg8, mobileBg9, mobileBg10,
  mobileBg11, mobileBg12, mobileBg13, mobileBg14, mobileBg15,
  mobileBg16, mobileBg17, mobileBg18, mobileBg19, mobileBg20
];

export default function App() {
  const [wallpapers, setWallpapers] = useState<string[]>(FALLBACK_WALLPAPERS);
  const wallpapersRef = useRef<string[]>(wallpapers);
  const [currentBgIndex, setCurrentBgIndex] = useState(0);
  const [prevBgIndex, setPrevBgIndex] = useState<number | null>(null);
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isContainMode, setIsContainMode] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const isInitialMount = useRef(true);
  const lastChangeTime = useRef<number>(0);

  useEffect(() => {
    wallpapersRef.current = wallpapers;
  }, [wallpapers]);

  // Fetch Pinterest images once when app loads and store in array
  useEffect(() => {
    let isMounted = true;
    const fetchPinterestWallpapers = async () => {
      try {
        const response = await fetch(
          `/api/pinterest-board?boardUrl=${encodeURIComponent(PINTEREST_BOARD_URL)}`
        );
        if (response.ok) {
          const data = await response.json();
          if (isMounted && data.images && Array.isArray(data.images) && data.images.length > 0) {
            // Put user's Pinterest pins first, and supplement with fallbacks if there are only a few pins
            const combinedList = data.images.length >= 10
              ? data.images
              : [...data.images, ...FALLBACK_WALLPAPERS];
            setWallpapers(combinedList);
          }
        }
      } catch (err) {
        console.warn('[Pinterest Wallpapers] Using fallback wallpapers:', err);
      }
    };

    fetchPinterestWallpapers();

    return () => {
      isMounted = false;
    };
  }, []);

  // changeBackgroundImage function called when song ends, on next/prev, or on background tap
  const changeBackgroundImage = useCallback(() => {
    const now = Date.now();
    // Debounce rapid calls within 300ms
    if (now - lastChangeTime.current < 300) return;
    lastChangeTime.current = now;

    const list = wallpapersRef.current;
    if (!list || list.length <= 1) return;

    setCurrentBgIndex((prevIndex) => {
      setPrevBgIndex(prevIndex);
      const nextIndex = (prevIndex + 1) % list.length;
      const nextImage = list[nextIndex];

      // Update document.body style with smooth CSS transition
      if (nextImage && typeof document !== 'undefined') {
        document.body.style.transition = 'background-image 1s ease-in-out';
        document.body.style.backgroundImage = `url("${nextImage}")`;
      }

      return nextIndex;
    });
  }, []);

  // Handler for track change (clicking Next, Previous, or selecting song)
  const handleTrackChange = useCallback((idx: number) => {
    setCurrentTrackIndex(idx);
    // Skip wallpaper change on initial mount
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    changeBackgroundImage();
  }, [changeBackgroundImage]);

  const currentWallpaper = wallpapers[currentBgIndex] || FALLBACK_WALLPAPERS[0];
  const prevWallpaper = prevBgIndex !== null ? wallpapers[prevBgIndex] : null;

  return (
    <div className="relative min-h-screen bg-black text-white font-sans selection:bg-red-500 selection:text-white overflow-hidden">
      {/* Full-Screen Smart Adaptive Background with Dual-Layer Aura & 1s Smooth Cross-Fade */}
      <div 
        onClick={changeBackgroundImage}
        className="fixed inset-0 z-0 bg-black overflow-hidden cursor-pointer select-none"
      >
        {/* 1. Ambient Backdrop Glow: Fills 100% of widescreen with matching colors (No black bars!) */}
        <img
          src={currentWallpaper}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover filter blur-3xl scale-110 opacity-40 brightness-75 transition-opacity duration-1000"
        />

        {/* 2. Previous Wallpaper Layer: Stays underneath during 1s cross-fade */}
        {prevWallpaper && (
          <img
            src={prevWallpaper}
            alt="Previous Wallpaper"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 w-full h-full ${
              isContainMode ? 'object-contain' : 'object-cover'
            } object-center filter brightness-95`}
          />
        )}

        {/* 3. Current Wallpaper Layer: Smooth 1s fade-in with Smart Fill/Fit Mode */}
        <img
          key={currentWallpaper}
          src={currentWallpaper}
          alt="Aesthetic Travel Moods Atmosphere"
          referrerPolicy="no-referrer"
          onError={(e) => {
            (e.target as HTMLImageElement).src = travelHeroImage;
          }}
          className={`absolute inset-0 w-full h-full ${
            isContainMode ? 'object-contain' : 'object-cover'
          } object-center filter brightness-95 animate-fade-in transition-all duration-700`}
        />

        {/* 4. Subtle Cinematic Vignette Overlay (Leaves image center bright and clear) */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/40 pointer-events-none" />
      </div>

      {/* Top Header Navbar */}
      <div className={`transition-opacity duration-500 ${isZenMode ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        <Navbar />
      </div>

      {/* Sleek Floating Brand Header (Smart Responsive: Never covers character faces or artwork center) */}
      <div className={`fixed top-14 sm:top-18 right-3 sm:right-8 z-30 pointer-events-auto transition-all duration-500 ${isZenMode ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        <div className="flex flex-col items-end bg-black/45 hover:bg-black/65 backdrop-blur-md px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl border border-white/10 shadow-2xl transition-all duration-300">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <h1
              className="text-lg sm:text-2xl md:text-3xl font-black tracking-tight text-white font-['Poppins',sans-serif] leading-none drop-shadow-md"
              style={isPlaying ? {
                animation: 'textBeatPulse 2s ease-in-out infinite alternate',
              } : {
                filter: 'drop-shadow(0 2px 10px rgba(0,0,0,0.8))',
              }}
            >
              सफर
            </h1>
            <span className="text-red-500 font-black text-sm sm:text-base">•</span>
            <h2
              className="text-lg sm:text-2xl md:text-3xl font-black tracking-tight text-red-500 font-['Poppins',sans-serif] leading-none drop-shadow-md"
              style={isPlaying ? {
                animation: 'textBeatPulseRed 2s ease-in-out infinite alternate',
              } : {
                filter: 'drop-shadow(0 2px 10px rgba(220,38,38,0.8))',
              }}
            >
              ट्रैवल मूड्स
            </h2>
          </div>
          <p className="mt-1 text-[9px] sm:text-[11px] font-mono text-slate-300 tracking-widest uppercase">
            TRAVEL MOODS • ROAD TRIP RADIO
          </p>
        </div>
      </div>

      {/* Floating Glassmorphism Music Player with Smart Controls */}
      <MusicPlayer
        onTrackChange={handleTrackChange}
        onPlayStateChange={(playing) => setIsPlaying(playing)}
        onSongEnded={changeBackgroundImage}
        isContainMode={isContainMode}
        onToggleFitMode={() => setIsContainMode(prev => !prev)}
        isZenMode={isZenMode}
        onToggleZenMode={() => setIsZenMode(prev => !prev)}
      />

      {/* PWA Install Prompt */}
      <InstallPrompt />
    </div>
  );
}
