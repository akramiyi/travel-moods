import React, { useState, useEffect, useCallback } from 'react';
import { Track } from '../types';
import { Search, Disc, Radio, RefreshCw, X, ChevronDown } from 'lucide-react';

const VIBE_TAGS = [
  { id: 'all', label: 'All' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'travel', label: 'Travel' },
  { id: 'chill', label: 'Chill' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'acoustic', label: 'Acoustic' },
];

interface BackgroundRadioTabProps {
  currentTrackId?: string;
  isPlaying: boolean;
  onSelectTrack: (track: Track, list: Track[], index: number) => void;
  activeTrackRef?: React.RefObject<HTMLDivElement | null>;
}

export const BackgroundRadioTab: React.FC<BackgroundRadioTabProps> = ({
  currentTrackId,
  isPlaying,
  onSelectTrack,
  activeTrackRef,
}) => {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [provider, setProvider] = useState<string>('freetouse');
  const [hasJamendoKey, setHasJamendoKey] = useState<boolean>(false);
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [activeQuery, setActiveQuery] = useState<string>('');
  const [offset, setOffset] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCatalog = useCallback(
    async (opts: { tag: string; query: string; nextOffset: number; append: boolean }) => {
      if (opts.append) setIsLoadingMore(true);
      else setIsLoading(true);
      setErrorMsg(null);

      try {
        const url = opts.query
          ? `/api/music/search?q=${encodeURIComponent(opts.query)}&limit=12`
          : `/api/music/tracks?limit=12&offset=${opts.nextOffset}&tag=${encodeURIComponent(opts.tag)}`;

        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Failed (${res.status})`);
        }

        const data = await res.json();
        const incoming: Track[] = Array.isArray(data.tracks) ? data.tracks : [];
        setProvider(data.provider || 'freetouse');
        setHasJamendoKey(Boolean(data.hasJamendoKey));

        if (opts.append) {
          setTracks((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...incoming.filter((t) => !seen.has(t.id))];
          });
        } else {
          setTracks(incoming);
        }

        setOffset(opts.nextOffset + incoming.length);
        setHasMore(!opts.query && incoming.length >= 12);
      } catch {
        setErrorMsg('Could not load background audio tracks. Check connection & retry.');
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    loadCatalog({ tag: selectedTag, query: activeQuery, nextOffset: 0, append: false });
  }, [selectedTag, activeQuery, loadCatalog]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  return (
    <div className="space-y-2.5">
      {/* Info Banner */}
      <div className="px-2.5 py-2 rounded-xl bg-emerald-950/50 border border-emerald-500/30 flex items-center justify-between gap-2 text-[11px] text-emerald-100">
        <div className="flex items-center gap-1.5 min-w-0">
          <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">
            Lock-Screen &amp; Minimize Ready MP3s ({provider === 'jamendo' ? 'Jamendo' : 'FreeToUse'})
          </span>
        </div>
        {!hasJamendoKey && (
          <span className="text-[10px] font-mono text-emerald-300/80 shrink-0">Free MP3</span>
        )}
      </div>

      {/* Search Form */}
      <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <label htmlFor="bg-radio-search" className="sr-only">
            Search background audio tracks
          </label>
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="bg-radio-search"
            name="bgQuery"
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search lofi, chill, acoustic, travel..."
            className="w-full bg-black/45 border border-white/15 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-white/45 focus:outline-none focus:border-emerald-400 transition-colors"
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchInput('');
                setActiveQuery('');
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="px-3 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
        >
          Go
        </button>
      </form>

      {/* Vibe Chips */}
      {!activeQuery && (
        <div className="flex flex-wrap gap-1">
          {VIBE_TAGS.map((tag) => (
            <button
              key={tag.id}
              type="button"
              onClick={() => setSelectedTag(tag.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-mono transition-colors cursor-pointer ${
                selectedTag === tag.id
                  ? 'bg-emerald-500 text-black font-bold'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              {tag.label}
            </button>
          ))}
        </div>
      )}

      {/* Skeleton Loader */}
      {isLoading && (
        <div className="space-y-1.5">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="p-2.5 rounded-xl bg-slate-900/60 border border-white/10 flex items-center gap-2.5 animate-pulse"
            >
              <div className="w-8 h-8 rounded-lg bg-white/10 shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 bg-white/15 rounded w-3/4" />
                <div className="h-2.5 bg-white/10 rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error & Retry */}
      {!isLoading && errorMsg && (
        <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-100 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() =>
              loadCatalog({ tag: selectedTag, query: activeQuery, nextOffset: 0, append: false })
            }
            className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Track Results */}
      {!isLoading && !errorMsg && tracks.length === 0 && (
        <p className="text-center text-xs text-slate-400 py-4 font-mono">
          No background tracks matched. Try another keyword.
        </p>
      )}

      {!isLoading && tracks.length > 0 && (
        <div className="space-y-1.5 pb-1">
          {tracks.map((t, idx) => {
            const isActive = currentTrackId === t.id;
            return (
              <div
                key={t.id}
                ref={isActive ? activeTrackRef : null}
                role="button"
                tabIndex={0}
                onClick={() => onSelectTrack(t, tracks, idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTrack(t, tracks, idx);
                  }
                }}
                className={`p-2 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all ${
                  isActive
                    ? 'bg-emerald-950/80 border-emerald-400 text-white'
                    : 'bg-slate-900/60 border-white/10 text-slate-200 hover:bg-slate-800/80'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={t.coverUrl}
                    alt={t.title}
                    loading="lazy"
                    className="w-8 h-8 rounded-lg object-cover shrink-0 bg-slate-800"
                  />
                  <div className="min-w-0">
                    <h4 className="font-semibold text-xs truncate">{t.title}</h4>
                    <p className="text-[11px] text-slate-400 font-mono truncate">
                      {t.artist} • {t.duration}
                    </p>
                  </div>
                </div>
                {isActive && (
                  <Disc
                    className={`w-4 h-4 text-emerald-400 shrink-0 ${
                      isPlaying ? 'animate-spin' : ''
                    }`}
                  />
                )}
              </div>
            );
          })}

          {hasMore && (
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() =>
                loadCatalog({
                  tag: selectedTag,
                  query: activeQuery,
                  nextOffset: offset,
                  append: true,
                })
              }
              className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-mono text-slate-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>{isLoadingMore ? 'Loading...' : 'Load More MP3 Tracks'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
