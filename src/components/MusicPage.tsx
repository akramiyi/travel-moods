import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Track } from '../types';
import { TRACK_LIST } from '../data/cyberData';
import { xaliPlaylist } from '../data/xaliPlaylist';
import {
  fetchMusicTracks,
  searchMusicTracks,
  fetchCatalogAlbums,
  fetchCatalogArtists,
  fetchCollectionDetails,
  fetchArtistDetails,
  CatalogAlbum,
  CatalogArtist,
  ArtistProfileData,
  CollectionDetailsData,
} from '../utils/musicApi';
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
  User,
  ArrowLeft,
  ListPlus,
  Trash2,
  Home,
  Library,
  Plus,
  Music,
  Users,
} from 'lucide-react';
import {
  User as SupabaseUser,
  CustomPlaylist,
  fetchLikedSongsFromDb,
  fetchUserPlaylistsFromDb,
  createPlaylistInDb,
  deletePlaylistInDb,
  addTrackToPlaylistInDb,
} from '../utils/supabaseClient';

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
  user?: SupabaseUser | null;
  onPlayQueue: (tracks: Track[], index: number, label: string) => void;
}

export const MusicPage: React.FC<MusicPageProps> = ({
  currentTrackId,
  isPlaying,
  user,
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

  const [topAlbums, setTopAlbums] = useState<CatalogAlbum[]>([]);
  const [topArtists, setTopArtists] = useState<CatalogArtist[]>([]);
  const [selectedArtist, setSelectedArtist] = useState<ArtistProfileData | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<CollectionDetailsData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_search_history');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [likedSongs, setLikedSongs] = useState<Track[]>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_liked_songs');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncLikes = () => {
      try {
        const raw = localStorage.getItem('travel_moods_liked_songs');
        setLikedSongs(raw ? JSON.parse(raw) : []);
      } catch {
        // Ignore
      }
    };
    window.addEventListener('travel-moods-likes-updated', syncLikes);
    return () => window.removeEventListener('travel-moods-likes-updated', syncLikes);
  }, []);

  const [customPlaylists, setCustomPlaylists] = useState<CustomPlaylist[]>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_custom_playlists');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [playlistToast, setPlaylistToast] = useState<string | null>(null);
  const [bottomNav, setBottomNav] = useState<'home' | 'search' | 'library'>('home');
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [showNamePrompt, setShowNamePrompt] = useState(false);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const activeCustomPlaylist = useMemo(
    () => customPlaylists.find((p) => p.id === activePlaylistId) || null,
    [customPlaylists, activePlaylistId]
  );

  const handleAddTrackToPlaylist = async (playlistId: string, track: Track) => {
    if (user) await addTrackToPlaylistInDb(user.id, playlistId, track);
    setCustomPlaylists((prev) => {
      const next = prev.map((pl) =>
        pl.id === playlistId && !pl.tracks.some((t) => t.id === track.id)
          ? { ...pl, tracks: [...pl.tracks, track] }
          : pl
      );
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    setPlaylistToast(`Added "${track.title}"`);
    window.setTimeout(() => setPlaylistToast(null), 1800);
  };

  useEffect(() => {
    if (!user) return;
    fetchLikedSongsFromDb(user.id).then((dbLikes) => {
      if (dbLikes.length > 0) setLikedSongs(dbLikes);
    });
    fetchUserPlaylistsFromDb(user.id).then((dbPlaylists) => {
      setCustomPlaylists(dbPlaylists);
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(dbPlaylists));
      } catch {
        // Ignore
      }
    });
  }, [user]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    setNewPlaylistName('');

    let created: CustomPlaylist | null = null;
    if (user) {
      created = await createPlaylistInDb(user.id, name);
    }
    if (!created) {
      created = { id: `pl-${Date.now()}`, name, tracks: [] };
    }
    setCustomPlaylists((prev) => {
      const next = [created!, ...prev];
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleDeletePlaylist = async (plId: string) => {
    if (user) await deletePlaylistInDb(user.id, plId);
    setCustomPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== plId);
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleSaveTrackToFirstPlaylist = async (track: Track) => {
    let target = customPlaylists[0];
    if (!target) {
      target = user
        ? (await createPlaylistInDb(user.id, 'My Favorites')) || {
            id: `pl-${Date.now()}`,
            name: 'My Favorites',
            tracks: [],
          }
        : { id: `pl-${Date.now()}`, name: 'My Favorites', tracks: [] };
      setCustomPlaylists((prev) => [target!, ...prev]);
    }
    if (user) await addTrackToPlaylistInDb(user.id, target.id, track);
    setCustomPlaylists((prev) => {
      const next = prev.map((pl) =>
        pl.id === target!.id && !pl.tracks.some((t) => t.id === track.id)
          ? { ...pl, tracks: [...pl.tracks, track] }
          : pl
      );
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    setPlaylistToast(`Added "${track.title}" to ${target.name}`);
    window.setTimeout(() => setPlaylistToast(null), 2200);
  };

  useEffect(() => {
    Promise.all([fetchCatalogAlbums('hindi top', 8), fetchCatalogArtists('hindi', 12)]).then(
      ([albs, arts]) => {
        setTopAlbums(albs);
        const withPhotos = arts.filter((a) => a.coverUrl && !a.coverUrl.includes('ui-avatars.com'));
        setTopArtists((withPhotos.length >= 4 ? withPhotos : arts).slice(0, 8));
      }
    );
  }, []);

  const openArtistProfile = async (artistId: string) => {
    setDetailLoading(true);
    setSelectedCollection(null);
    const data = await fetchArtistDetails(artistId);
    setSelectedArtist(data);
    setDetailLoading(false);
  };

  const openAlbumDetails = async (albumId: string) => {
    setDetailLoading(true);
    setSelectedArtist(null);
    const data = await fetchCollectionDetails('album', albumId);
    setSelectedCollection(data);
    setDetailLoading(false);
  };

  const normalizeTrackKey = (t: Track) =>
    t.title
      .replace(/\s*\(From\s+.*?\)/gi, '')
      .replace(/\s*\([^)]*(remix|lofi|lo-fi|slowed|reverb|unplugged|cover|version|mashup)[^)]*\)/gi, '')
      .replace(/\s*\[.*?\]/g, '')
      .replace(/\b(remix|lofi|lo-fi|slowed|reverb|unplugged|mashup)\b/gi, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  const loadInitialMusic = useCallback(async (tag: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const q = tag === 'all' ? 'hindi hits' : `hindi ${tag}`;
      const res = await searchMusicTracks(q, 20);
      const seen = new Set<string>();
      const unique = res.tracks.filter((t) => {
        const key = normalizeTrackKey(t);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      setApiTracks(unique);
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

  const runSearch = useCallback(async (q: string, saveHistory: boolean = false) => {
    setActiveQuery(q);
    if (!q) {
      setSearchResults(null);
      return;
    }

    if (saveHistory) {
      setSearchHistory((prev) => {
        const updated = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 6);
        try {
          localStorage.setItem('travel_moods_search_history', JSON.stringify(updated));
        } catch {
          // Ignore
        }
        return updated;
      });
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
        const key = normalizeTrackKey(item);
        if (!seen.has(key)) {
          seen.add(key);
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
    runSearch(searchInput.trim(), true);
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
        tag: 'CHILL MIX',
        title: 'Hindi Chill Songs',
        subtitle: 'Non-stop background audio',
        gradient: 'from-emerald-900/90 via-teal-900/70 to-slate-900',
        label: 'bgradio',
      },
      {
        id: 'ms-retro',
        tag: '90s GOLD',
        title: 'Bollywood Retro Hits',
        subtitle: 'Evergreen road trip hits',
        gradient: 'from-rose-900/90 via-red-900/70 to-slate-900',
        label: 'default',
      },
      {
        id: 'ms-xali',
        tag: 'CURATED',
        title: 'Hindi Midnight Songs',
        subtitle: 'Late night romantic & lofi',
        gradient: 'from-indigo-900/90 via-purple-900/70 to-slate-900',
        label: 'xali',
      },
      {
        id: 'ms-monsoon',
        tag: 'MONSOON',
        title: 'Hindi Rain Songs',
        subtitle: 'Best monsoon classics',
        gradient: 'from-cyan-900/90 via-sky-900/70 to-slate-900',
        label: 'Monsoon Vibes',
      },
    ],
    []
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
    <div
      ref={scrollContainerRef}
      className="fixed inset-x-0 top-14 sm:top-16 bottom-0 [@media(max-height:500px)]:top-12 z-20 bg-gradient-to-b from-slate-950 via-[#09090f] to-black overflow-y-auto"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-5 sm:pt-7 pb-44 sm:pb-36 space-y-8">
        {/* Home Header & Moods/Genres Filter Chips */}
        <div className="space-y-4">
          {/* Moods & Genres Filter Chips */}
          {!activeQuery && (
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { id: 'all', label: 'All' },
                { id: 'romance', label: 'Romance' },
                { id: 'party', label: 'Party' },
                { id: 'lofi', label: 'Lo-Fi' },
                { id: 'sad', label: 'Sad' },
                { id: 'workout', label: 'Workout' },
                { id: 'retro', label: 'Retro' },
              ].map((chip) => (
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

          {/* Recent Search History */}
          {!activeQuery && searchHistory.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono text-slate-400">Recent:</span>
              {searchHistory.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setSearchInput(term);
                    runSearch(term);
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-slate-300 cursor-pointer"
                >
                  {term}
                </button>
              ))}
            </div>
          )}

          {/* Custom Playlists Section (Synced with Supabase when signed in) */}
          {!activeQuery && (
            <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <ListPlus className="w-4 h-4 text-cyan-400" />
                  <span>My Playlists ({customPlaylists.length})</span>
                </p>
                <form onSubmit={handleCreatePlaylist} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="New playlist name..."
                    className="px-2.5 py-1 rounded-full bg-black/40 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 w-36 sm:w-44"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-full bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold cursor-pointer"
                  >
                    Create
                  </button>
                </form>
              </div>

              {playlistToast && (
                <p className="text-[11px] font-mono text-emerald-300">{playlistToast}</p>
              )}

              {customPlaylists.length > 0 && (
                <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                  {customPlaylists.map((pl) => (
                    <div
                      key={pl.id}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/40 border border-white/10 shrink-0"
                    >
                      <button
                        type="button"
                        disabled={pl.tracks.length === 0}
                        onClick={() => onPlayQueue(pl.tracks, 0, pl.name)}
                        className="text-left cursor-pointer disabled:opacity-50"
                      >
                        <p className="text-xs font-bold text-white">{pl.name}</p>
                        <p className="text-[10px] font-mono text-slate-400">
                          {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePlaylist(pl.id)}
                        aria-label={`Delete ${pl.name}`}
                        className="p-1 rounded-full text-slate-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Liked Songs Quick Row */}
          {!activeQuery && likedSongs.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-emerald-950/35 border border-emerald-500/25 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-300">Liked Songs ({likedSongs.length})</p>
                <p className="text-[11px] text-slate-300 truncate">
                  {likedSongs.map((t) => t.title).slice(0, 3).join(' • ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPlayQueue(likedSongs, 0, 'Liked Songs')}
                className="px-3.5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold shrink-0 cursor-pointer"
              >
                Play Liked
              </button>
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
                      <span
                        role="button"
                        tabIndex={0}
                        title="Add to My Playlist"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSaveTrackToFirstPlaylist(t);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            handleSaveTrackToFirstPlaylist(t);
                          }
                        }}
                        className="p-1.5 rounded-full text-slate-400 hover:text-cyan-300 hover:bg-white/10 shrink-0"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </span>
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
                onClick={async () => {
                  try {
                    const res = await searchMusicTracks(pl.title, 12);
                    if (res.tracks.length > 0) {
                      onPlayQueue(res.tracks, 0, pl.label);
                    }
                  } catch {
                    // Do not fall back to freetouse/local tracks
                  }
                }}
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
                      <span
                        role="button"
                        tabIndex={0}
                        title="Add to My Playlist"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSaveTrackToFirstPlaylist(t);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            handleSaveTrackToFirstPlaylist(t);
                          }
                        }}
                        className="p-1.5 rounded-full text-slate-400 hover:text-cyan-300 hover:bg-white/10 shrink-0"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </span>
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
          ) : topAlbums.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {topAlbums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => openAlbumDetails(alb.id)}
                  className="p-3 rounded-2xl bg-white/5 border border-white/10 hover:border-white/30 text-left transition-all group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-2.5 bg-slate-800">
                    <img
                      src={alb.coverUrl || '/pwa-512x512.png'}
                      alt={alb.name}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-red-500 text-white flex items-center justify-center shadow-lg opacity-95 group-hover:scale-110 transition-transform">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-cyan-300 uppercase">{alb.year || 'Album'}</span>
                  <h3 className="font-bold text-xs sm:text-sm text-white line-clamp-2 whitespace-normal">{alb.name}</h3>
                  <p className="text-[11px] text-slate-400 truncate">{alb.artist}</p>
                </button>
              ))}
            </div>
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

        {/* 5. Top Artists */}
        {topArtists.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <User className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg sm:text-xl font-bold text-white">Top Artists</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              {topArtists.map((art) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => openArtistProfile(art.id)}
                  className="p-2.5 rounded-2xl bg-white/5 border border-white/10 hover:border-white/30 text-center transition-all group cursor-pointer"
                >
                  <img
                    src={
                      art.coverUrl ||
                      `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=random&size=256`
                    }
                    alt={art.name}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=random&size=256`;
                    }}
                    className="w-16 h-16 sm:w-20 sm:h-20 mx-auto rounded-full object-cover mb-2 group-hover:scale-105 transition-transform"
                  />
                  <p className="text-xs font-semibold text-white truncate">{art.name}</p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 6. Radio & Charts */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Radio &amp; Charts</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { title: 'Hindi Radio', query: 'hindi radio hits', gradient: 'from-amber-900/80 to-slate-900' },
              { title: 'Top 50 Bollywood', query: 'top 50 bollywood', gradient: 'from-rose-900/80 to-slate-900' },
              { title: 'Viral Charts', query: 'viral hindi hits', gradient: 'from-violet-900/80 to-slate-900' },
            ].map((ch) => (
              <button
                key={ch.title}
                type="button"
                onClick={async () => {
                  const res = await searchMusicTracks(ch.query, 15);
                  if (res.tracks.length > 0) onPlayQueue(res.tracks, 0, ch.title);
                }}
                className={`p-4 rounded-2xl bg-gradient-to-r ${ch.gradient} border border-white/15 hover:border-white/35 flex items-center justify-between text-left cursor-pointer transition-all`}
              >
                <div>
                  <span className="text-[10px] font-mono text-white/70 uppercase">LIVE STATION</span>
                  <h3 className="font-bold text-sm sm:text-base text-white">{ch.title}</h3>
                </div>
                <span className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Artist Profile / Album Details Modal */}
        {(detailLoading || selectedArtist || selectedCollection) && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-2xl max-h-[80vh] overflow-y-auto rounded-2xl bg-slate-900 border border-white/15 p-5 space-y-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedArtist(null);
                  setSelectedCollection(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              {detailLoading ? (
                <div className="py-10 text-center text-sm text-slate-400">Loading details...</div>
              ) : selectedCollection ? (
                <>
                  <div className="flex items-center gap-4">
                    <img
                      src={selectedCollection.coverUrl || '/pwa-512x512.png'}
                      alt={selectedCollection.name}
                      className="w-20 h-20 rounded-xl object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-bold text-white truncate">{selectedCollection.name}</h3>
                      <p className="text-xs text-slate-400">{selectedCollection.tracks.length} tracks</p>
                      {selectedCollection.tracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onPlayQueue(selectedCollection.tracks, 0, selectedCollection.name);
                            setSelectedCollection(null);
                          }}
                          className="mt-2 px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Play All
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {selectedCollection.tracks.map((t, idx) => (
                      <button
                        key={`${t.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          onPlayQueue(selectedCollection.tracks, idx, selectedCollection.name);
                          setSelectedCollection(null);
                        }}
                        className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left cursor-pointer"
                      >
                        <img src={t.coverUrl || '/pwa-512x512.png'} alt={t.title} className="w-10 h-10 rounded-lg object-cover" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                          <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400">{t.duration}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : selectedArtist ? (
                <>
                  <div className="flex items-center gap-4">
                    <img
                      src={
                        selectedArtist.coverUrl ||
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedArtist.name)}&background=random&size=256`
                      }
                      alt={selectedArtist.name}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedArtist.name)}&background=random&size=256`;
                      }}
                      className="w-20 h-20 rounded-full object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-bold text-white truncate">{selectedArtist.name}</h3>
                      {selectedArtist.topSongs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onPlayQueue(selectedArtist.topSongs, 0, selectedArtist.name);
                            setSelectedArtist(null);
                          }}
                          className="mt-2 px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Play Top Songs
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {selectedArtist.topSongs.map((t, idx) => (
                      <button
                        key={`${t.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          onPlayQueue(selectedArtist.topSongs, idx, selectedArtist.name);
                          setSelectedArtist(null);
                        }}
                        className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left cursor-pointer"
                      >
                        <img src={t.coverUrl || '/pwa-512x512.png'} alt={t.title} className="w-10 h-10 rounded-lg object-cover" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                          <p className="text-[11px] text-slate-400 truncate">{t.album}</p>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400">{t.duration}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        )}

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

      {/* Spotify-Style Dedicated Search Tab Overlay */}
      {bottomNav === 'search' && !activeCustomPlaylist && (
        <div className="fixed inset-x-0 top-14 sm:top-16 bottom-14 z-30 bg-[#121212] overflow-y-auto px-4 sm:px-8 py-5 pb-32">
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="flex items-center gap-3">
              {user?.user_metadata?.avatar_url && (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Profile"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover"
                />
              )}
              <h2 className="text-2xl font-black text-white">Search</h2>
            </div>

            <form onSubmit={handleSearch} className="relative">
              <Search className="w-5 h-5 text-black/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                id="music-page-search"
                name="musicSearch"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="What do you want to listen to?"
                className="w-full bg-white text-black placeholder:text-neutral-600 font-semibold rounded-xl pl-11 pr-10 py-3 text-sm focus:outline-none shadow-lg"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={clearSearch}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-black/60 hover:text-black cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>

            {activeQuery ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">
                    Results for &ldquo;{activeQuery}&rdquo;
                  </h3>
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="text-xs font-mono text-emerald-400 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                {isSearching ? (
                  renderSkeletonGrid(6)
                ) : searchResults && searchResults.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {searchResults.map((t, idx) => (
                      <button
                        key={`sr-${t.id}-${idx}`}
                        type="button"
                        onClick={() => onPlayQueue(searchResults, idx, `Search: ${activeQuery}`)}
                        className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <img
                          src={t.coverUrl || '/pwa-512x512.png'}
                          alt={t.title}
                          className="w-11 h-11 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-bold text-white truncate">{t.title}</p>
                          <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                        </div>
                        <Play className="w-4 h-4 text-white/70 shrink-0" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No songs found matching &ldquo;{activeQuery}&rdquo;.
                  </p>
                )}
              </div>
            ) : (
              <>
                {searchHistory.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-mono text-slate-400">Recent:</span>
                    {searchHistory.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setSearchInput(term);
                          runSearch(term);
                        }}
                        className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] text-white cursor-pointer"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                )}

                {/* Browse Categories Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { title: 'Music', query: 'hindi hits', color: 'from-pink-600 to-rose-700' },
                    { title: 'Bollywood', query: 'bollywood hits', color: 'from-teal-700 to-emerald-800' },
                    { title: 'Romance', query: 'hindi romance', color: 'from-blue-700 to-indigo-800' },
                    { title: 'Party', query: 'hindi party', color: 'from-purple-600 to-fuchsia-700' },
                    { title: 'Home of I-Pop', query: 'hindi lofi', color: 'from-sky-800 to-blue-950' },
                    { title: 'Made For You', query: 'arijit singh', color: 'from-violet-600 to-purple-800' },
                  ].map((cat) => (
                    <button
                      key={cat.title}
                      type="button"
                      onClick={() => {
                        setSearchInput(cat.query);
                        runSearch(cat.query);
                      }}
                      className={`h-24 rounded-xl bg-gradient-to-br ${cat.color} p-3.5 text-left relative overflow-hidden cursor-pointer hover:brightness-110 transition-all`}
                    >
                      <span className="text-sm sm:text-base font-extrabold text-white relative z-10">
                        {cat.title}
                      </span>
                      <span className="absolute -right-2 -bottom-2 w-14 h-14 rounded-lg bg-white/20 rotate-[22deg]" />
                    </button>
                  ))}
                </div>

                {/* Discover Something New */}
                <div className="space-y-3 pt-1">
                  <h3 className="text-base font-bold text-white">Discover something new</h3>
                  <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                    {[
                      { tag: '#south asian sufi', query: 'hindi sufi', gradient: 'from-stone-800 to-neutral-950' },
                      { tag: '#hindi pop', query: 'hindi pop', gradient: 'from-rose-900 to-slate-950' },
                      { tag: '#road trip', query: 'hindi road trip', gradient: 'from-amber-900 to-stone-950' },
                      { tag: '#retro gold', query: '90s bollywood', gradient: 'from-indigo-900 to-slate-950' },
                    ].map((card) => (
                      <button
                        key={card.tag}
                        type="button"
                        onClick={async () => {
                          const res = await searchMusicTracks(card.query, 12);
                          if (res.tracks.length > 0) {
                            onPlayQueue(res.tracks, 0, card.tag);
                          }
                        }}
                        className={`w-36 h-48 shrink-0 rounded-2xl bg-gradient-to-b ${card.gradient} border border-white/10 p-3 flex flex-col justify-end text-left cursor-pointer hover:border-white/30 transition-all`}
                      >
                        <span className="text-xs font-bold text-white">{card.tag}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Your Library View Overlay */}
      {bottomNav === 'library' && !activeCustomPlaylist && (
        <div className="fixed inset-x-0 top-14 sm:top-16 bottom-14 z-30 bg-slate-950/95 backdrop-blur-xl overflow-y-auto px-4 sm:px-8 py-5 space-y-5">
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black text-white">Your Library</h2>
              <button
                type="button"
                onClick={() => {
                  setNewPlaylistName(`My playlist #${customPlaylists.length + 1}`);
                  setShowNamePrompt(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Playlist</span>
              </button>
            </div>

            {likedSongs.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayQueue(likedSongs, 0, 'Liked Songs')}
                className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-indigo-900/70 to-emerald-900/60 border border-white/15 flex items-center justify-between text-left cursor-pointer"
              >
                <div>
                  <p className="text-sm font-bold text-white">Liked Songs</p>
                  <p className="text-xs text-white/70">{likedSongs.length} songs</p>
                </div>
                <span className="w-9 h-9 rounded-full bg-emerald-500 text-black flex items-center justify-center">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </button>
            )}

            <div className="space-y-2">
              {customPlaylists.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No playlists yet. Tap Create below to make your first playlist!
                </p>
              ) : (
                customPlaylists.map((pl) => (
                  <div
                    key={pl.id}
                    className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => setActivePlaylistId(pl.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                        <Music className="w-5 h-5 text-slate-300" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{pl.name}</p>
                        <p className="text-xs text-slate-400">
                          Playlist • {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePlaylist(pl.id)}
                      className="p-2 rounded-full text-slate-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pic-4 Style Custom Playlist Detail View */}
      {activeCustomPlaylist && (
        <div className="fixed inset-x-0 top-14 sm:top-16 bottom-14 z-30 bg-gradient-to-b from-slate-900 via-slate-950 to-black overflow-y-auto px-4 sm:px-8 py-5 pb-32">
          <div className="max-w-3xl mx-auto space-y-5">
            <button
              type="button"
              onClick={() => setActivePlaylistId(null)}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-4">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                <Music className="w-9 h-9 text-slate-400" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <h2 className="text-2xl font-black text-white truncate">{activeCustomPlaylist.name}</h2>
                <div className="flex items-center gap-2">
                  {user?.user_metadata?.avatar_url && (
                    <img
                      src={user.user_metadata.avatar_url}
                      alt="Owner"
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded-full object-cover"
                    />
                  )}
                  <span className="text-xs text-slate-300 font-semibold">
                    {user?.user_metadata?.full_name || user?.email || 'Travel Moods Listener'}
                  </span>
                </div>
                {activeCustomPlaylist.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayQueue(activeCustomPlaylist.tracks, 0, activeCustomPlaylist.name)}
                    className="px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer"
                  >
                    Play All ({activeCustomPlaylist.tracks.length})
                  </button>
                )}
              </div>
            </div>

            {activeCustomPlaylist.tracks.length > 0 && (
              <div className="space-y-1.5">
                {activeCustomPlaylist.tracks.map((t, idx) => (
                  <button
                    key={`${t.id}-${idx}`}
                    type="button"
                    onClick={() => onPlayQueue(activeCustomPlaylist.tracks, idx, activeCustomPlaylist.name)}
                    className="w-full p-2.5 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
                  >
                    <img src={t.coverUrl || '/pwa-512x512.png'} alt={t.title} className="w-10 h-10 rounded-lg object-cover" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              <h3 className="text-sm font-bold text-white">Recommended Songs</h3>
              <div className="space-y-1.5">
                {popularSongs.slice(0, 8).map((t) => (
                  <div
                    key={`rec-${t.id}`}
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-3"
                  >
                    <img src={t.coverUrl || '/pwa-512x512.png'} alt={t.title} className="w-10 h-10 rounded-lg object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">{t.artist}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddTrackToPlaylist(activeCustomPlaylist.id, t)}
                      className="p-2 rounded-full border border-white/25 text-white hover:bg-white hover:text-black transition-colors cursor-pointer shrink-0"
                      title="Add to playlist"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pic-2 Style Create Bottom Sheet */}
      {showCreateSheet && (
        <div
          onClick={() => setShowCreateSheet(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end justify-center pb-16 px-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#242424] border border-white/10 p-4 space-y-3 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => {
                setShowCreateSheet(false);
                setNewPlaylistName(`My playlist #${customPlaylists.length + 1}`);
                setShowNamePrompt(true);
              }}
              className="w-full flex items-center gap-3.5 p-2 rounded-xl hover:bg-white/10 text-left cursor-pointer"
            >
              <span className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                <Music className="w-5 h-5 text-white" />
              </span>
              <div>
                <p className="text-sm font-bold text-white">Playlist</p>
                <p className="text-xs text-slate-400">Create a playlist with songs</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCreateSheet(false);
                setNewPlaylistName(`Collab Mix #${customPlaylists.length + 1}`);
                setShowNamePrompt(true);
              }}
              className="w-full flex items-center gap-3.5 p-2 rounded-xl hover:bg-white/10 text-left cursor-pointer"
            >
              <span className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5 text-white" />
              </span>
              <div>
                <p className="text-sm font-bold text-white">Collaborative playlist</p>
                <p className="text-xs text-slate-400">Create a playlist together with friends</p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Pic-3 Style "Give your playlist a name" Modal */}
      {showNamePrompt && (
        <div
          onClick={() => setShowNamePrompt(false)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-6"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const name = newPlaylistName.trim();
              if (!name) return;
              setShowNamePrompt(false);
              setNewPlaylistName('');
              let created: CustomPlaylist | null = null;
              if (user) created = await createPlaylistInDb(user.id, name);
              if (!created) created = { id: `pl-${Date.now()}`, name, tracks: [] };
              setCustomPlaylists((prev) => {
                const next = [created!, ...prev];
                try {
                  localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
                } catch {
                  // Ignore
                }
                return next;
              });
              setActivePlaylistId(created.id);
            }}
            className="w-full max-w-sm text-center space-y-6"
          >
            <h3 className="text-xl font-bold text-white">Give your playlist a name</h3>
            <input
              type="text"
              autoFocus
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              className="w-full bg-transparent border-b-2 border-white/40 focus:border-white text-center text-2xl font-bold text-white py-2 focus:outline-none"
            />
            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => setShowNamePrompt(false)}
                className="px-6 py-2.5 rounded-full border border-white/30 text-sm font-bold text-white hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-7 py-2.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-sm font-bold cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Spotify-Style Fixed Bottom Navigation Bar (Home | Search | Your Library | Create) */}
      <nav
        aria-label="Music navigation"
        className="fixed bottom-0 inset-x-0 z-40 h-14 bg-black/95 backdrop-blur-xl border-t border-white/10 flex items-center justify-around text-[11px] font-medium"
      >
        <button
          type="button"
          onClick={() => {
            setBottomNav('home');
            setActivePlaylistId(null);
            setShowCreateSheet(false);
            scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            bottomNav === 'home' && !activeCustomPlaylist ? 'text-white' : 'text-slate-400'
          }`}
        >
          <Home className="w-5 h-5" />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setBottomNav('search');
            setActivePlaylistId(null);
            setShowCreateSheet(false);
            scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            window.setTimeout(() => searchInputRef.current?.focus(), 120);
          }}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            bottomNav === 'search' ? 'text-white' : 'text-slate-400'
          }`}
        >
          <Search className="w-5 h-5" />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setBottomNav('library');
            setActivePlaylistId(null);
            setShowCreateSheet(false);
          }}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            bottomNav === 'library' || activeCustomPlaylist ? 'text-white' : 'text-slate-400'
          }`}
        >
          <Library className="w-5 h-5" />
          <span>Your Library</span>
        </button>

        <button
          type="button"
          onClick={() => setShowCreateSheet((p) => !p)}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            showCreateSheet ? 'text-white' : 'text-slate-400'
          }`}
        >
          {showCreateSheet ? <X className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
          <span>{showCreateSheet ? 'Close' : 'Create'}</span>
        </button>
      </nav>
    </div>
  );
};
