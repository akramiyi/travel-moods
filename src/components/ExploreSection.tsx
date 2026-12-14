import React, { useState, useEffect, useMemo } from 'react';
import { Track } from '../types';
import { TRACK_LIST } from '../data/cyberData';
import { xaliPlaylist } from '../data/xaliPlaylist';
import { SEARCH_TRACKS } from '../data/searchTracks';
import { Play, Disc, Search, X, Sparkles, Compass, Album, ListMusic, Radio } from 'lucide-react';

const xaliMapped: Track[] = xaliPlaylist.map((t: any, idx: number) => ({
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

const CATEGORY_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'retro', label: '90s Retro' },
  { id: 'romance', label: 'Romance' },
  { id: 'roadtrip', label: 'Road Trip' },
  { id: 'bgmp3', label: 'BG MP3' },
];

interface ExploreSectionProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrackId?: string;
  isPlaying: boolean;
  onPlayTrack: (tracks: Track[], index: number, label: string) => void;
}

export const ExploreSection: React.FC<ExploreSectionProps> = ({
  isOpen,
  onClose,
  currentTrackId,
  isPlaying,
  onPlayTrack,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [popularLimit, setPopularLimit] = useState(8);
  const [recentLimit, setRecentLimit] = useState(8);
  const [bgTracks, setBgTracks] = useState<Track[]>([]);
  const [popularTracks, setPopularTracks] = useState<Track[]>([]);
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [newReleaseTracks, setNewReleaseTracks] = useState<Track[]>([]);
  const [bgLoading, setBgLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || bgTracks.length > 0) return;
    let isMounted = true;
    setBgLoading(true);
    const localFallback: Track[] = SEARCH_TRACKS.map((t) => ({
      id: t.id,
      track_id: t.track_id,
      youtubeId: t.id,
      title: t.title,
      artist: t.artist,
      album: 'Travel Moods',
      year: '',
      duration: '',
      coverUrl: t.artwork,
      stream_url: t.stream_url,
      audioUrl: t.stream_url ? `/api/music/stream?url=${encodeURIComponent(t.stream_url)}` : undefined,
      lyricsSnippet: '',
    }));

    Promise.all([
      fetch('/api/music/tracks?limit=12&offset=0&tag=all').then((r) => (r.ok ? r.json() : { tracks: [] })),
      fetch('/api/music/search?q=popular&limit=12').then((r) => (r.ok ? r.json() : { tracks: [] })),
      fetch('/api/music/tracks?limit=10&offset=0&tag=trending').then((r) => (r.ok ? r.json() : { tracks: [] })),
      fetch('/api/music/tracks?limit=10&offset=0&tag=new-releases').then((r) => (r.ok ? r.json() : { tracks: [] })),
    ])
      .then(([allData, popularData, trendingData, newData]) => {
        if (!isMounted) return;
        if (Array.isArray(allData?.tracks)) setBgTracks(allData.tracks);
        if (Array.isArray(popularData?.tracks) && popularData.tracks.length > 0) {
          setPopularTracks(popularData.tracks);
        }
        setTrendingTracks(
          Array.isArray(trendingData?.tracks) && trendingData.tracks.length > 0
            ? trendingData.tracks
            : localFallback
        );
        setNewReleaseTracks(
          Array.isArray(newData?.tracks) && newData.tracks.length > 0
            ? newData.tracks
            : localFallback
        );
      })
      .catch(() => {
        if (!isMounted) return;
        setTrendingTracks(localFallback);
        setNewReleaseTracks(localFallback);
      })
      .finally(() => {
        if (isMounted) setBgLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [isOpen, bgTracks.length]);

  const filteredPopular = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      selectedCategory === 'bgmp3'
        ? bgTracks
        : popularTracks.length > 0
        ? popularTracks
        : TRACK_LIST;
    return base.filter((t) => {
      const hay = `${t.title} ${t.artist} ${t.album} ${t.year}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      if (selectedCategory === 'retro') return t.year === 'Retro' || t.album.includes('Hits');
      if (selectedCategory === 'romance') return /pyar|mohabbat|dil|ishq|sanam|tum/i.test(hay);
      if (selectedCategory === 'roadtrip') return /rahi|safar|hawa|barsaat|chaand/i.test(hay);
      return true;
    });
  }, [searchQuery, selectedCategory, bgTracks, popularTracks]);

  const filteredRecent = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = selectedCategory === 'bgmp3' ? bgTracks : xaliMapped;
    return pool.filter((t) => {
      if (!q) return true;
      return `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q);
    });
  }, [searchQuery, selectedCategory, bgTracks]);

  const featuredPlaylists = useMemo(
    () => [
      {
        id: 'fp-retro',
        tag: 'RETRO GOLD',
        title: '90s Bollywood Highway',
        count: TRACK_LIST.length,
        gradient: 'from-rose-900/80 to-amber-900/60',
        tracks: TRACK_LIST,
        label: 'default',
      },
      {
        id: 'fp-xali',
        tag: 'CURATED MIX',
        title: 'x@li Midnight Drive',
        count: xaliMapped.length,
        gradient: 'from-indigo-900/80 to-purple-900/60',
        tracks: xaliMapped,
        label: 'xali',
      },
      {
        id: 'fp-bg',
        tag: 'LOCK-SCREEN READY',
        title: 'Background MP3 Radio',
        count: bgTracks.length || 12,
        gradient: 'from-emerald-900/80 to-teal-900/60',
        tracks: bgTracks,
        label: 'bgradio',
      },
      {
        id: 'fp-monsoon',
        tag: 'MONSOON VIBES',
        title: 'Rain & Romantic Classics',
        count: TRACK_LIST.filter((t) =>
          /barsaat|rimjhim|bheegi|pyar|dil/i.test(t.title)
        ).length,
        gradient: 'from-cyan-900/80 to-slate-900/70',
        tracks: TRACK_LIST.filter((t) =>
          /barsaat|rimjhim|bheegi|pyar|dil/i.test(t.title)
        ),
        label: 'Monsoon Classics',
      },
    ],
    [bgTracks]
  );

  const albumCards = useMemo(() => {
    const groups = new Map<string, Track[]>();
    for (const track of TRACK_LIST) {
      const name = track.album || 'Travel Moods Hits';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(track);
    }
    return Array.from(groups.entries())
      .map(([name, tracks]) => ({
        name,
        tracks,
        artist: tracks[0]?.artist || 'Various Artists',
        coverUrl: tracks[0]?.coverUrl || '/pwa-512x512.png',
        year: tracks[0]?.year || 'Retro',
      }))
      .slice(0, 8);
  }, []);

  if (!isOpen) return null;

  return (
    <section
      aria-label="Explore Music"
      onClick={(e) => e.stopPropagation()}
      className="flex-1 min-h-0 w-full flex justify-center pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-5xl h-full bg-slate-950/92 border border-white/15 rounded-2xl shadow-2xl backdrop-blur-2xl flex flex-col overflow-hidden">
        {/* Explore Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Compass className="w-5 h-5 text-red-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Discover Travel &amp; Retro Music
              </h2>
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                Popular classics, x@li curated tracks, featured playlists &amp; background MP3s
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close explore view"
            onClick={onClose}
            className="p-2 rounded-full bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Category Chips */}
        <div className="px-4 sm:px-6 py-3 border-b border-white/10 flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0 bg-black/25">
          <div className="relative flex-1">
            <label htmlFor="explore-search-input" className="sr-only">
              Search songs, artists, or albums
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="explore-search-input"
              name="exploreSearch"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search songs, artists, albums..."
              className="w-full bg-black/50 border border-white/15 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-white/45 focus:outline-none focus:border-red-400 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear explore search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORY_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setSelectedCategory(chip.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-mono whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategory === chip.id
                    ? 'bg-red-500 text-white font-semibold'
                    : 'bg-white/10 text-slate-300 hover:bg-white/20'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-7">
          {/* 0. Trending Now & New Releases */}
          {[
            { title: 'Trending Now', items: trendingTracks, label: 'trending' },
            { title: 'New Releases', items: newReleaseTracks, label: 'new-releases' },
          ].map((row) => (
            <div key={row.label}>
              <div className="flex items-center gap-2 mb-3">
                <Disc className="w-4 h-4 text-red-400" />
                <h3 className="text-sm sm:text-base font-bold text-white">{row.title}</h3>
              </div>
              {bgLoading && row.items.length === 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="rounded-xl bg-white/5 border border-white/10 p-2.5 animate-pulse">
                      <div className="aspect-square rounded-lg bg-white/10 mb-2" />
                      <div className="h-3 bg-white/10 rounded w-3/4 mb-1.5" />
                      <div className="h-2.5 bg-white/10 rounded w-1/2" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                  {row.items.map((t, idx) => (
                    <button
                      key={`${row.label}-${t.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        onPlayTrack(row.items, idx, row.label);
                        onClose();
                      }}
                      className="w-36 sm:w-40 shrink-0 text-left rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 p-2.5 transition-colors cursor-pointer group"
                    >
                      <div className="relative aspect-square rounded-lg overflow-hidden bg-slate-900 mb-2">
                        <img
                          src={t.coverUrl || '/pwa-512x512.png'}
                          alt={t.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-6 h-6 text-white fill-current" />
                        </div>
                      </div>
                      <p className="text-xs font-semibold text-white line-clamp-2 whitespace-normal">{t.title}</p>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">{t.artist}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}

          {/* 1. Featured Playlists Grid */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm sm:text-base font-bold text-white">Featured Playlists</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {featuredPlaylists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  disabled={pl.tracks.length === 0}
                  onClick={async () => {
                    try {
                      const res = await fetch(
                        `/api/music/search?q=${encodeURIComponent(pl.title)}&limit=12`
                      );
                      if (res.ok) {
                        const data = await res.json();
                        if (Array.isArray(data?.tracks) && data.tracks.length > 0) {
                          onPlayTrack(data.tracks, 0, pl.label);
                          onClose();
                          return;
                        }
                      }
                    } catch {
                      // Fall back to local playlist tracks below
                    }
                    if (pl.tracks.length > 0) {
                      onPlayTrack(pl.tracks, 0, pl.label);
                      onClose();
                    }
                  }}
                  className={`text-left p-3.5 rounded-2xl bg-gradient-to-br ${pl.gradient} border border-white/15 hover:border-white/35 transition-all group cursor-pointer disabled:opacity-50`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-black/40 text-white/90">
                      {pl.tag}
                    </span>
                    <span className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center opacity-85 group-hover:scale-110 transition-transform">
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </span>
                  </div>
                  <h4 className="font-bold text-sm text-white truncate">{pl.title}</h4>
                  <p className="text-xs text-white/75 font-mono mt-0.5">{pl.count} tracks</p>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Popular Songs List */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-red-400" />
                <h3 className="text-sm sm:text-base font-bold text-white">Popular Songs</h3>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                Showing {Math.min(popularLimit, filteredPopular.length)} of {filteredPopular.length}
              </span>
            </div>

            {selectedCategory === 'bgmp3' && bgLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-14 rounded-xl bg-white/5 border border-white/10 animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {filteredPopular.slice(0, popularLimit).map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onPlayTrack(
                          filteredPopular,
                          idx,
                          selectedCategory === 'bgmp3' ? 'bgradio' : 'default'
                        )
                      }
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-all group cursor-pointer ${
                        isActive
                          ? 'bg-red-950/80 border-red-500 text-white'
                          : 'bg-slate-900/65 border-white/10 text-slate-200 hover:bg-slate-800/80'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-slate-800">
                          <img
                            src={t.coverUrl}
                            alt={t.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Play className="w-4 h-4 text-white fill-current" />
                          </div>
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-semibold text-xs truncate">{t.title}</h4>
                          <p className="text-[11px] text-slate-400 truncate">
                            {t.artist} {t.duration && t.duration !== '0:00' ? `• ${t.duration}` : ''}
                          </p>
                        </div>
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
            )}

            {popularLimit < filteredPopular.length && (
              <button
                type="button"
                onClick={() => setPopularLimit((prev) => prev + 8)}
                className="mt-3 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono text-white transition-colors cursor-pointer"
              >
                Load More Popular Songs
              </button>
            )}
          </div>

          {/* 3. Iconic Albums Grid */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Album className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm sm:text-base font-bold text-white">Iconic Albums &amp; Mixes</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {albumCards.map((alb) => (
                <button
                  key={alb.name}
                  type="button"
                  onClick={() => onPlayTrack(alb.tracks, 0, alb.name)}
                  className="p-2.5 rounded-2xl bg-slate-900/70 border border-white/10 hover:border-white/30 text-left transition-all group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-2 bg-slate-800">
                    <img
                      src={alb.coverUrl}
                      alt={alb.name}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-red-500 text-white flex items-center justify-center shadow-lg opacity-90 group-hover:scale-110 transition-transform">
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-cyan-300 uppercase">{alb.year}</span>
                  <h4 className="font-bold text-xs text-white truncate">{alb.name}</h4>
                  <p className="text-[11px] text-slate-400 truncate">
                    {alb.tracks.length} {alb.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* 4. Recent Songs List */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm sm:text-base font-bold text-white">Recent Songs</h3>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                Showing {Math.min(recentLimit, filteredRecent.length)} of {filteredRecent.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {filteredRecent.slice(0, recentLimit).map((t, idx) => {
                const isActive = currentTrackId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      onPlayTrack(
                        filteredRecent,
                        idx,
                        selectedCategory === 'bgmp3' ? 'bgradio' : 'xali'
                      )
                    }
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-all group cursor-pointer ${
                      isActive
                        ? 'bg-emerald-950/80 border-emerald-400 text-white'
                        : 'bg-slate-900/65 border-white/10 text-slate-200 hover:bg-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={t.coverUrl}
                        alt={t.title}
                        loading="lazy"
                        className="w-9 h-9 rounded-lg object-cover shrink-0 bg-slate-800"
                      />
                      <div className="min-w-0">
                        <h4 className="font-semibold text-xs truncate">{t.title}</h4>
                        <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                      </div>
                    </div>
                    <Play className="w-3.5 h-3.5 text-slate-400 group-hover:text-white shrink-0" />
                  </button>
                );
              })}
            </div>

            {recentLimit < filteredRecent.length && (
              <button
                type="button"
                onClick={() => setRecentLimit((prev) => prev + 8)}
                className="mt-3 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono text-white transition-colors cursor-pointer"
              >
                Load More Recent Songs
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
