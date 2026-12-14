import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Track } from '../types';
import { TRACK_LIST } from '../data/cyberData';
import { xaliPlaylist } from '../data/xaliPlaylist';
import { fetchMusicTracks, searchMusicTracks } from '../utils/musicApi';
import {
  Search,
  X,
  Play,
  Disc,
  Sparkles,
  Flame,
  Clock,
  Album,
  RefreshCw,
  Radio,
} from 'lucide-react';

const xaliSeedTracks: Track[] = xaliPlaylist.map((t: any, idx: number) => ({
  id: `xali-${idx}`,
  youtubeId: t.id,
  stream_url: t.stream_url,
  audioUrl: t.stream_url ? `/api/music/stream?url=${encodeURIComponent(t.stream_url)}` : undefined,
  title: t.title,
  artist: t.artist,
  album: 'x@li Playlist',
  year: '2026',
  duration: '0:00',
  coverUrl: `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`,
  lyricsSnippet: '',
  source: t.stream_url ? undefined : 'youtube',
}));

const VIBE_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'chill', label: 'Lo-Fi Chill' },
  { id: 'travel', label: 'Road Trip' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'acoustic', label: 'Acoustic' },
  { id: 'electronic', label: 'Electronic' },
];

interface MusicPageProps {
  currentTrackId?: string;
  isPlaying: boolean;
  onPlayQueue: (tracks: Track[], index: number, label: string) => void;
}

export const MusicPage: React.FC<MusicPageProps> = ({
  currentTrackId,
  isPlaying,
  onPlayQueue,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [selectedVibe, setSelectedVibe] = useState('all');

  const [apiTracks, setApiTracks] = useState<Track[]>([]);
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [provider, setProvider] = useState('freetouse');
  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [popularLimit, setPopularLimit] = useState(8);
  const [recentLimit, setRecentLimit] = useState(8);

  const loadInitialMusic = useCallback(async (tag: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchMusicTracks({ limit: 24, offset: 0, tag });
      setApiTracks(res.tracks);
      setProvider(res.provider);
    } catch {
      setErrorMsg('Could not load live catalog tracks. Showing curated local collection.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialMusic(selectedVibe);
  }, [selectedVibe, loadInitialMusic]);

  const runSearch = useCallback(async (q: string) => {
    setActiveQuery(q);
    if (!q) {
      setSearchResults(null);
      return;
    }

    setIsSearching(true);
    setErrorMsg(null);
    try {
      const res = await searchMusicTracks(q, 20);
      const localMatches = [...TRACK_LIST, ...xaliSeedTracks].filter((t) =>
        `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q.toLowerCase())
      );
      const seen = new Set<string>();
      const merged: Track[] = [];
      for (const item of [...res.tracks, ...localMatches]) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
      setSearchResults(merged);
    } catch {
      const localMatches = [...TRACK_LIST, ...xaliSeedTracks].filter((t) =>
        `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q.toLowerCase())
      );
      setSearchResults(localMatches);
    } finally {
      setIsSearching(false);
    }
  }, []);

  useEffect(() => {
    const q = searchInput.trim();
    if (!q) {
      setActiveQuery('');
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      runSearch(q);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, runSearch]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(searchInput.trim());
  };

  const clearSearch = () => {
    setSearchInput('');
    setActiveQuery('');
    setSearchResults(null);
  };

  const popularSongs = useMemo(() => {
    if (apiTracks.length > 0) return apiTracks;
    return TRACK_LIST;
  }, [apiTracks]);

  const recentSongs = useMemo(() => {
    if (apiTracks.length > 8) {
      return [...apiTracks.slice(8), ...xaliSeedTracks.slice(0, 16)];
    }
    return xaliSeedTracks;
  }, [apiTracks]);

  const featuredPlaylists = useMemo(
    () => [
      {
        id: 'ms-top-bg',
        tag: provider === 'jamendo' ? 'JAMENDO HD' : 'FREE MP3',
        title: 'Lock-Screen Chill Mix',
        subtitle: 'Non-stop background audio',
        tracks: apiTracks.length > 0 ? apiTracks : TRACK_LIST,
        gradient: 'from-emerald-900/90 via-teal-900/70 to-slate-900',
        label: 'bgradio',
      },
      {
        id: 'ms-retro',
        tag: '90s GOLD',
        title: 'Trending Bollywood Retro',
        subtitle: 'Evergreen road trip hits',
        tracks: TRACK_LIST,
        gradient: 'from-rose-900/90 via-red-900/70 to-slate-900',
        label: 'default',
      },
      {
        id: 'ms-xali',
        tag: 'CURATED',
        title: 'x@li Midnight Drive',
        subtitle: 'Late night romantic & lofi',
        tracks: xaliSeedTracks,
        gradient: 'from-indigo-900/90 via-purple-900/70 to-slate-900',
        label: 'xali',
      },
      {
        id: 'ms-monsoon',
        tag: 'MONSOON',
        title: 'Rainy Highway Vibes',
        subtitle: 'Best monsoon classics',
        tracks: TRACK_LIST.filter((t) =>
          /barsaat|rimjhim|bheegi|pyar|dil/i.test(t.title)
        ),
        gradient: 'from-cyan-900/90 via-sky-900/70 to-slate-900',
        label: 'Monsoon Vibes',
      },
    ],
    [apiTracks, provider]
  );

  const albumGrid = useMemo(() => {
    const groups = new Map<string, Track[]>();
    for (const track of [...apiTracks, ...TRACK_LIST]) {
      const alb = track.album || 'Travel Moods Hits';
      if (!groups.has(alb)) groups.set(alb, []);
      groups.get(alb)!.push(track);
    }
    return Array.from(groups.entries())
      .map(([name, tracks]) => ({
        name,
        tracks,
        coverUrl: tracks[0]?.coverUrl || '/pwa-512x512.png',
        artist: tracks[0]?.artist || 'Various Artists',
        year: tracks[0]?.year || '2026',
      }))
      .slice(0, 8);
  }, [apiTracks]);

  const renderSkeletonGrid = (count: number) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3 animate-pulse"
        >
          <div className="w-12 h-12 rounded-xl bg-white/10 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 bg-white/15 rounded w-3/4" />
            <div className="h-2.5 bg-white/10 rounded w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="fixed inset-x-0 top-14 sm:top-16 bottom-[148px] sm:bottom-[92px] [@media(max-height:500px)]:top-12 [@media(max-height:500px)]:bottom-[74px] z-20 bg-gradient-to-b from-slate-950 via-[#09090f] to-black overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-5 sm:py-7 space-y-8">
        {/* Hero & Global Search Bar */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 border border-red-400/30 text-red-300 text-[11px] font-mono mb-2">
                <Radio className="w-3 h-3 animate-pulse" />
                MELODYSPHERE • TRAVEL MOODS MUSIC
              </span>
              <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Discover Amazing Music
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Stream full-length background MP3s, curated playlists, albums &amp; retro classics
              </p>
            </div>
          </div>

          {/* Big Global Search Bar */}
          <form onSubmit={handleSearch} className="relative flex items-center gap-2">
            <div className="relative flex-1">
              <label htmlFor="music-page-search" className="sr-only">
                Search for any song, artist, or vibe
              </label>
              <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="music-page-search"
                name="musicSearch"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search songs, artists, lofi, road trip, Bollywood..."
                className="w-full bg-white/5 hover:bg-white/8 focus:bg-white/10 border border-white/15 focus:border-red-400 rounded-2xl pl-12 pr-10 py-3.5 text-sm text-white placeholder-slate-400 focus:outline-none transition-all shadow-lg"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={clearSearch}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="px-5 py-3.5 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition-colors shadow-lg cursor-pointer shrink-0"
            >
              Search
            </button>
          </form>

          {/* Vibe Filter Chips */}
          {!activeQuery && (
            <div className="flex items-center gap-2 flex-wrap">
              {VIBE_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSelectedVibe(chip.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-mono transition-all cursor-pointer ${
                    selectedVibe === chip.id
                      ? 'bg-white text-black font-bold shadow-md'
                      : 'bg-white/8 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/35 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => loadInitialMusic(selectedVibe)}
                className="flex items-center gap-1 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          )}
        </div>

        {/* Search Results Section (when active) */}
        {activeQuery && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                Search Results for &ldquo;{activeQuery}&rdquo;
              </h2>
              <button
                type="button"
                onClick={clearSearch}
                className="text-xs font-mono text-red-400 hover:text-red-300 cursor-pointer"
              >
                Clear Search
              </button>
            </div>

            {isSearching ? (
              renderSkeletonGrid(8)
            ) : searchResults && searchResults.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {searchResults.map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayQueue(searchResults, idx, `Search: ${activeQuery}`)}
                      className={`p-3 rounded-2xl border flex items-center gap-3 text-left transition-all group cursor-pointer ${
                        isActive
                          ? 'bg-red-950/75 border-red-500 text-white'
                          : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
                      }`}
                    >
                      <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-800">
                        <img src={t.coverUrl} alt={t.title} className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 text-white fill-current" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-xs sm:text-sm line-clamp-2 whitespace-normal">{t.title}</h3>
                        <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                      </div>
                      {isActive && (
                        <Disc
                          className={`w-4 h-4 text-red-400 shrink-0 ${
                            isPlaying ? 'animate-spin' : ''
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-400 py-6 text-center font-mono">
                No songs found matching &ldquo;{activeQuery}&rdquo;.
              </p>
            )}
          </section>
        )}

        {/* 1. Featured Playlists Grid */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Featured Playlists</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {featuredPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={pl.tracks.length === 0}
                onClick={() => onPlayQueue(pl.tracks, 0, pl.label)}
                className={`p-4 rounded-2xl bg-gradient-to-br ${pl.gradient} border border-white/15 hover:border-white/35 text-left transition-all group cursor-pointer shadow-lg`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-black/45 text-white/90">
                    {pl.tag}
                  </span>
                  <span className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </span>
                </div>
                <h3 className="font-bold text-base text-white truncate">{pl.title}</h3>
                <p className="text-xs text-white/70 truncate mt-0.5">{pl.subtitle}</p>
                <p className="text-[11px] font-mono text-white/60 mt-2">
                  {pl.tracks.length} tracks
                </p>
              </button>
            ))}
          </div>
        </section>

        {/* 2. Popular Songs Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-red-400" />
              <h2 className="text-lg sm:text-xl font-bold text-white">Popular Songs</h2>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Showing {Math.min(popularLimit, popularSongs.length)} of {popularSongs.length}
            </span>
          </div>

          {isLoading ? (
            renderSkeletonGrid(8)
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {popularSongs.slice(0, popularLimit).map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onPlayQueue(popularSongs, idx, apiTracks.length > 0 ? 'bgradio' : 'default')
                      }
                      className={`p-3 rounded-2xl border flex items-center gap-3 text-left transition-all group cursor-pointer ${
                        isActive
                          ? 'bg-red-950/75 border-red-500 text-white'
                          : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
                      }`}
                    >
                      <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-800">
                        <img
                          src={t.coverUrl}
                          alt={t.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 text-white fill-current" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-xs sm:text-sm line-clamp-2 whitespace-normal">{t.title}</h3>
                        <p className="text-[11px] text-slate-400 truncate">
                          {t.artist} {t.duration && t.duration !== '0:00' ? `• ${t.duration}` : ''}
                        </p>
                      </div>
                      {isActive && (
                        <Disc
                          className={`w-4 h-4 text-red-400 shrink-0 ${
                            isPlaying ? 'animate-spin' : ''
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {popularLimit < popularSongs.length && (
                <button
                  type="button"
                  onClick={() => setPopularLimit((prev) => prev + 8)}
                  className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono text-white transition-colors cursor-pointer"
                >
                  Load More Popular Songs
                </button>
              )}
            </>
          )}
        </section>

        {/* 3. Albums Grid */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Album className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Albums &amp; Collections</h2>
          </div>

          {isLoading ? (
            renderSkeletonGrid(4)
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {albumGrid.map((alb) => (
                <button
                  key={alb.name}
                  type="button"
                  onClick={() => onPlayQueue(alb.tracks, 0, alb.name)}
                  className="p-3 rounded-2xl bg-white/5 border border-white/10 hover:border-white/30 text-left transition-all group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-2.5 bg-slate-800">
                    <img
                      src={alb.coverUrl}
                      alt={alb.name}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-red-500 text-white flex items-center justify-center shadow-lg opacity-95 group-hover:scale-110 transition-transform">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-cyan-300 uppercase">{alb.year}</span>
                  <h3 className="font-bold text-xs sm:text-sm text-white truncate">{alb.name}</h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    {alb.tracks.length} {alb.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 4. Recent Songs Grid */}
        <section className="space-y-3 pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg sm:text-xl font-bold text-white">Recent Songs</h2>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Showing {Math.min(recentLimit, recentSongs.length)} of {recentSongs.length}
            </span>
          </div>

          {isLoading ? (
            renderSkeletonGrid(8)
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {recentSongs.slice(0, recentLimit).map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onPlayQueue(
                          recentSongs,
                          idx,
                          t.audioUrl ? 'bgradio' : 'xali'
                        )
                      }
                      className={`p-3 rounded-2xl border flex items-center gap-3 text-left transition-all group cursor-pointer ${
                        isActive
                          ? 'bg-emerald-950/75 border-emerald-400 text-white'
                          : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
                      }`}
                    >
                      <div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 bg-slate-800">
                        <img
                          src={t.coverUrl}
                          alt={t.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 text-white fill-current" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-xs sm:text-sm line-clamp-2 whitespace-normal">{t.title}</h3>
                        <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {recentLimit < recentSongs.length && (
                <button
                  type="button"
                  onClick={() => setRecentLimit((prev) => prev + 8)}
                  className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono text-white transition-colors cursor-pointer"
                >
                  Load More Recent Songs
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
