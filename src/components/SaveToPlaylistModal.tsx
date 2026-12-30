import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Plus,
  Check,
  Heart,
  Pin,
  Music,
  ArrowUpDown,
  X,
} from 'lucide-react';
import { Track } from '../types';
import {
  User,
  CustomPlaylist,
  fetchUserPlaylistsFromDb,
  createPlaylistInDb,
  addTrackToPlaylistInDb,
  removeTrackFromPlaylistInDb,
  upsertLikedSongInDb,
  removeLikedSongFromDb,
} from '../utils/supabaseClient';
import { triggerHaptic } from '../utils/haptics';

interface SaveToPlaylistModalProps {
  track: Track | null;
  isOpen: boolean;
  onClose: () => void;
  user: User | null | undefined;
  likedSongs: Track[];
  onLikedChange: (nextLiked: Track[]) => void;
  onRequireAuth?: (msg?: string) => void;
  onShowToast?: (message: string, track?: Track, added?: boolean, onUndo?: () => void) => void;
}

const isSameTrack = (a: Track, b: Track) =>
  a.id === b.id || Boolean(a.track_id && b.track_id && a.track_id === b.track_id);

export const SaveToPlaylistModal: React.FC<SaveToPlaylistModalProps> = ({
  track,
  isOpen,
  onClose,
  user,
  likedSongs,
  onLikedChange,
  onRequireAuth,
  onShowToast,
}) => {
  const [playlists, setPlaylists] = useState<CustomPlaylist[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortAZ, setSortAZ] = useState(false);
  const [draftLiked, setDraftLiked] = useState(false);
  const [draftPlaylistIds, setDraftPlaylistIds] = useState<Set<string>>(new Set());
  const [creatingNew, setCreatingNew] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [saving, setSaving] = useState(false);
  const newPlInputRef = useRef<HTMLInputElement | null>(null);

  // Mobile draggable sheet state: half (~56vh) <-> full (100dvh)
  const [isExpanded, setIsExpanded] = useState(false);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen || !track) return;
    setSearchQuery('');
    setCreatingNew(false);
    setNewPlName('');
    setIsExpanded(false);
    setDragDeltaY(0);

    const initialLiked = likedSongs.some((t) => isSameTrack(t, track));
    setDraftLiked(initialLiked);

    let localPls: CustomPlaylist[] = [];
    try {
      const raw = localStorage.getItem('travel_moods_custom_playlists');
      if (raw) localPls = JSON.parse(raw);
    } catch {
      localPls = [];
    }
    setPlaylists(localPls);
    setDraftPlaylistIds(
      new Set(
        localPls
          .filter((pl) => pl.tracks.some((t) => isSameTrack(t, track)))
          .map((pl) => pl.id)
      )
    );

    if (user) {
      fetchUserPlaylistsFromDb(user.id).then((dbPls) => {
        if (dbPls && dbPls.length > 0) {
          setPlaylists(dbPls);
          try {
            localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(dbPls));
          } catch {
            // Ignore
          }
          setDraftPlaylistIds(
            new Set(
              dbPls
                .filter((pl) => pl.tracks.some((t) => isSameTrack(t, track)))
                .map((pl) => pl.id)
            )
          );
        }
      });
    }
  }, [isOpen, track?.id, user]);

  const filteredPlaylists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = playlists.filter((pl) =>
      q ? pl.name.toLowerCase().includes(q) : true
    );
    if (sortAZ) {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [playlists, searchQuery, sortAZ]);

  if (!isOpen || !track) return null;

  const initialLiked = likedSongs.some((t) => isSameTrack(t, track));
  const initialPlIds = new Set(
    playlists
      .filter((pl) => pl.tracks.some((t) => isSameTrack(t, track)))
      .map((pl) => pl.id)
  );
  const hasChanges =
    draftLiked !== initialLiked ||
    draftPlaylistIds.size !== initialPlIds.size ||
    Array.from(draftPlaylistIds).some((id) => !initialPlIds.has(id));

  const togglePlaylistDraft = (plId: string) => {
    setDraftPlaylistIds((prev) => {
      const next = new Set(prev);
      if (next.has(plId)) next.delete(plId);
      else next.add(plId);
      return next;
    });
  };

  const handleDesktopAutoCreatePlaylist = async () => {
    if (!user || !track || saving) {
      if (!user) onRequireAuth?.('Please sign up or sign in to create playlists.');
      return;
    }
    setSaving(true);
    try {
      const autoName = track.title?.trim() || `My Playlist #${playlists.length + 1}`;
      const created = await createPlaylistInDb(user.id, autoName);
      if (!created) return;
      await addTrackToPlaylistInDb(user.id, created.id, track);
      const withTrack: CustomPlaylist = { ...created, tracks: [track] };
      const nextPlaylists = [withTrack, ...playlists];
      setPlaylists(nextPlaylists);
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(nextPlaylists));
        window.dispatchEvent(
          new CustomEvent('travel-moods-playlists-updated', { detail: { openPlaylistId: created.id } })
        );
      } catch {
        // Ignore
      }
      onShowToast?.(`Added to ${autoName}`, track, true);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleMobileCreateNamedPlaylist = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !track || saving) {
      if (!user) onRequireAuth?.('Please sign up or sign in to create playlists.');
      return;
    }
    setSaving(true);
    try {
      const name = newPlName.trim() || track.title?.trim() || `My Playlist #${playlists.length + 1}`;
      const created = await createPlaylistInDb(user.id, name);
      if (!created) return;
      await addTrackToPlaylistInDb(user.id, created.id, track);
      const withTrack: CustomPlaylist = { ...created, tracks: [track] };
      const nextPlaylists = [withTrack, ...playlists];
      setPlaylists(nextPlaylists);
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(nextPlaylists));
        window.dispatchEvent(
          new CustomEvent('travel-moods-playlists-updated', { detail: { openPlaylistId: created.id } })
        );
      } catch {
        // Ignore
      }
      setCreatingNew(false);
      onShowToast?.(`Added to ${name}.`, track, true);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  // Mobile half-sheet: tapping Liked Songs or any playlist immediately saves/removes without needing Done
  const handleInstantToggleLiked = async () => {
    if (!user || !track) {
      if (!user) onRequireAuth?.('Please sign up or sign in to like songs.');
      return;
    }
    const currentlyLiked = likedSongs.some((t) => isSameTrack(t, track));
    triggerHaptic(currentlyLiked ? 'light' : 'confirm');
    const nextLiked = currentlyLiked
      ? likedSongs.filter((t) => !isSameTrack(t, track))
      : [track, ...likedSongs];
    setDraftLiked(!currentlyLiked);
    if (currentlyLiked) {
      await removeLikedSongFromDb(user.id, track.id);
    } else {
      await upsertLikedSongInDb(user.id, track);
    }
    try {
      localStorage.setItem('travel_moods_liked_songs', JSON.stringify(nextLiked));
    } catch {
      // Ignore
    }
    onLikedChange(nextLiked);
    window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
    onShowToast?.(
      !currentlyLiked ? 'Added to Liked Songs.' : 'Removed from Liked Songs.',
      track,
      !currentlyLiked,
      () => {
        window.dispatchEvent(
          new CustomEvent('travel-moods-undo-like', { detail: { track, restoreLiked: currentlyLiked } })
        );
      }
    );
  };

  const handleInstantTogglePlaylist = async (pl: CustomPlaylist) => {
    if (!user || !track) {
      if (!user) onRequireAuth?.('Please sign up or sign in to edit playlists.');
      return;
    }
    const wasIn = pl.tracks.some((t) => isSameTrack(t, track));
    triggerHaptic(wasIn ? 'light' : 'confirm');
    const applyPlaylistState = async (remove: boolean) => {
      setDraftPlaylistIds((prev) => {
        const next = new Set(prev);
        if (remove) next.delete(pl.id);
        else next.add(pl.id);
        return next;
      });
      if (remove) {
        await removeTrackFromPlaylistInDb(user.id, pl.id, track.id);
      } else {
        await addTrackToPlaylistInDb(user.id, pl.id, track);
      }
      setPlaylists((curr) => {
        const updated = curr.map((item) =>
          item.id === pl.id
            ? {
                ...item,
                tracks: remove
                  ? item.tracks.filter((t) => !isSameTrack(t, track))
                  : item.tracks.some((t) => isSameTrack(t, track))
                  ? item.tracks
                  : [...item.tracks, track],
              }
            : item
        );
        try {
          localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(updated));
          window.dispatchEvent(new CustomEvent('travel-moods-playlists-updated'));
        } catch {
          // Ignore
        }
        return updated;
      });
    };
    await applyPlaylistState(wasIn);
    onShowToast?.(
      wasIn ? `Removed from ${pl.name}.` : `Added to ${pl.name}.`,
      track,
      !wasIn,
      () => {
        triggerHaptic('light');
        void applyPlaylistState(!wasIn);
      }
    );
  };

  const handleDone = async () => {
    if (!user) {
      onRequireAuth?.('Please sign up or sign in to save songs.');
      return;
    }
    setSaving(true);
    try {
      // 1. Apply Liked Songs change
      if (draftLiked !== initialLiked) {
        const nextLiked = draftLiked
          ? [track, ...likedSongs.filter((t) => !isSameTrack(t, track))]
          : likedSongs.filter((t) => !isSameTrack(t, track));
        if (draftLiked) {
          await upsertLikedSongInDb(user.id, track);
        } else {
          await removeLikedSongFromDb(user.id, track.id);
        }
        try {
          localStorage.setItem('travel_moods_liked_songs', JSON.stringify(nextLiked));
        } catch {
          // Ignore
        }
        onLikedChange(nextLiked);
        window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
      }

      // 2. Apply Custom Playlists changes
      let playlistsChanged = false;
      const updatedPlaylists = await Promise.all(
        playlists.map(async (pl) => {
          const wasIn = pl.tracks.some((t) => isSameTrack(t, track));
          const shouldBeIn = draftPlaylistIds.has(pl.id);
          if (wasIn === shouldBeIn) return pl;
          playlistsChanged = true;
          if (shouldBeIn) {
            await addTrackToPlaylistInDb(user.id, pl.id, track);
            return { ...pl, tracks: [...pl.tracks, track] };
          } else {
            await removeTrackFromPlaylistInDb(user.id, pl.id, track.id);
            return {
              ...pl,
              tracks: pl.tracks.filter((t) => !isSameTrack(t, track)),
            };
          }
        })
      );

      if (playlistsChanged) {
        setPlaylists(updatedPlaylists);
        try {
          localStorage.setItem(
            'travel_moods_custom_playlists',
            JSON.stringify(updatedPlaylists)
          );
          window.dispatchEvent(new CustomEvent('travel-moods-playlists-updated'));
        } catch {
          // Ignore
        }
      }

      if (draftLiked !== initialLiked) {
        onShowToast?.('', track, draftLiked);
      } else if (playlistsChanged) {
        onShowToast?.('Saved playlist changes.', track, true);
      }
    } finally {
      setSaving(false);
      onClose();
    }
  };

  const renderPlaylistThumb = (pl: CustomPlaylist) => {
    if (pl.coverUrl) {
      return (
        <img
          src={pl.coverUrl}
          alt={pl.name}
          className="w-10 h-10 rounded object-cover shrink-0 bg-[#282828]"
        />
      );
    }
    if (pl.tracks[0]?.coverUrl) {
      return (
        <img
          src={pl.tracks[0].coverUrl}
          alt={pl.name}
          className="w-10 h-10 rounded object-cover shrink-0 bg-[#282828]"
        />
      );
    }
    return (
      <div className="w-10 h-10 rounded bg-[#282828] flex items-center justify-center shrink-0 text-[#b3b3b3]">
        <Music className="w-4 h-4" />
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[115] bg-black/60 md:bg-transparent flex items-end md:items-end justify-center md:justify-end md:pr-[18vw] md:pb-24 animate-tm-backdrop-fade"
      onClick={onClose}
    >
      {/* Desktop Popover (Exact Spotify Style & Position) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="hidden md:flex flex-col w-[300px] max-h-[68vh] rounded-lg bg-[#282828] border border-white/5 shadow-[0_16px_48px_rgba(0,0,0,0.75)] text-white overflow-hidden"
      >
        <div className="px-3.5 pt-3.5 pb-2 space-y-2.5 border-b border-white/10">
          <h3 className="text-[11px] font-bold text-[#b3b3b3]">Add to playlist</h3>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#b3b3b3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find a playlist"
              className="w-full bg-[#3e3e3e] text-white placeholder:text-[#b3b3b3] text-xs rounded pl-8 pr-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-white/25"
            />
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleDesktopAutoCreatePlaylist}
            className="w-full flex items-center gap-2.5 py-1 text-left text-[13px] font-semibold text-white hover:text-white/90 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4 text-[#b3b3b3]" />
            <span>{saving ? 'Creating...' : 'New playlist'}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {/* Liked Songs Row */}
          <button
            type="button"
            onClick={() => setDraftLiked((p) => !p)}
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded hover:bg-white/10 text-left cursor-pointer transition-colors"
          >
            <div className="w-8 h-8 rounded bg-gradient-to-br from-[#450af5] to-[#c4efd9] flex items-center justify-center shrink-0 text-white">
              <Heart className="w-3.5 h-3.5 fill-current" />
            </div>
            <p className="text-[13px] font-medium text-white truncate flex-1">Liked Songs</p>
            <Pin className="w-3.5 h-3.5 text-[#1ed760] shrink-0 rotate-45" />
            <span
              className={`w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                draftLiked
                  ? 'bg-[#1ed760] text-black'
                  : 'border border-white/40 text-transparent'
              }`}
            >
              <Check className="w-3 h-3 stroke-[3]" />
            </span>
          </button>

          {/* Custom Playlists */}
          {filteredPlaylists.map((pl) => {
            const checked = draftPlaylistIds.has(pl.id);
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => togglePlaylistDraft(pl.id)}
                className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded hover:bg-white/10 text-left cursor-pointer transition-colors"
              >
                {pl.coverUrl || pl.tracks[0]?.coverUrl ? (
                  <img
                    src={pl.coverUrl || pl.tracks[0]?.coverUrl}
                    alt={pl.name}
                    className="w-8 h-8 rounded object-cover shrink-0 bg-[#282828]"
                  />
                ) : (
                  <div className="w-8 h-8 rounded bg-[#333333] flex items-center justify-center shrink-0 text-[#b3b3b3]">
                    <Music className="w-3.5 h-3.5" />
                  </div>
                )}
                <p className="text-[13px] font-medium text-white truncate flex-1">{pl.name}</p>
                <span
                  className={`w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? 'bg-[#1ed760] text-black'
                      : 'border border-white/40 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-3.5 py-2.5 border-t border-white/10 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-full text-xs font-bold text-white/90 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          {hasChanges && (
            <button
              type="button"
              disabled={saving}
              onClick={handleDone}
              className="px-4 py-1 rounded-full text-xs font-bold bg-white text-black hover:scale-105 cursor-pointer transition-transform"
            >
              {saving ? 'Saving...' : 'Done'}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Draggable Bottom Sheet -> Full-Screen (Spotify Pic 4 compact 34-45dvh height) */}
      <div
        data-tm-saved-sheet="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: dragDeltaY !== 0 ? `translateY(${dragDeltaY}px)` : undefined,
        }}
        className={`md:hidden w-full bg-[#1f1f1f] text-white flex flex-col overflow-hidden shadow-2xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isExpanded
            ? 'h-[100dvh] rounded-none pt-[max(0.75rem,env(safe-area-inset-top))]'
            : 'h-auto min-h-[34dvh] max-h-[45dvh] rounded-t-2xl pb-[max(0.5rem,env(safe-area-inset-bottom))] animate-tm-saved-sheet-up'
        }`}
      >
        {/* Top Drag Handle Pill (Hold & Drag UP -> Full-Screen, Drag DOWN -> Collapse/Close) */}
        <div
          role="button"
          tabIndex={0}
          aria-label={isExpanded ? 'Collapse playlist sheet' : 'Expand playlist sheet'}
          onTouchStart={(e) => {
            dragStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (dragStartYRef.current === null) return;
            const curY = e.touches[0]?.clientY ?? dragStartYRef.current;
            const delta = curY - dragStartYRef.current;
            if (!isExpanded && delta < 0) {
              setDragDeltaY(Math.max(-140, delta * 0.45));
            } else if (delta > 0) {
              setDragDeltaY(Math.min(180, delta * 0.6));
            }
          }}
          onTouchEnd={() => {
            if (dragDeltaY < -35) {
              setIsExpanded(true);
            } else if (dragDeltaY > 45) {
              if (isExpanded) setIsExpanded(false);
              else onClose();
            }
            setDragDeltaY(0);
            dragStartYRef.current = null;
          }}
          onClick={() => setIsExpanded((p) => !p)}
          className="w-full pt-2.5 pb-2 flex justify-center cursor-grab active:cursor-grabbing shrink-0 touch-none"
        >
          <span className="w-10 h-1 rounded-full bg-white/35" />
        </div>

        {/* Full-screen top bar (Cancel / Done) */}
        {isExpanded && (
          <div className="px-4 pb-2 flex items-center justify-between text-sm font-bold shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="text-white/85 hover:text-white cursor-pointer py-1"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleDone}
              className="text-white hover:text-[#1ed760] cursor-pointer py-1"
            >
              {saving ? 'Saving...' : 'Done'}
            </button>
          </div>
        )}

        {/* Sheet Header: Saved in + New playlist */}
        <div className="px-4 pb-3 flex items-center justify-between shrink-0">
          <h3 className="text-base font-black text-white">Saved in</h3>
          <button
            type="button"
            onClick={() => {
              setNewPlName(track.title || '');
              setCreatingNew(true);
              window.setTimeout(() => {
                newPlInputRef.current?.focus();
                newPlInputRef.current?.select();
              }, 30);
            }}
            className="text-xs font-bold text-[#1ed760] cursor-pointer"
          >
            New playlist
          </button>
        </div>

        {/* Mobile Full-Screen "Give your playlist a name" Modal (Pic 3) */}
        {creatingNew && (
          <form
            onSubmit={handleMobileCreateNamedPlaylist}
            className="fixed inset-0 z-[130] bg-gradient-to-b from-[#4a4a4a] via-[#2b2b2b] to-[#1a1a1a] flex flex-col items-center justify-center px-8 pt-[max(1rem,var(--tm-safe-top))] pb-[max(1rem,var(--tm-safe-bottom))] gap-8"
          >
            <h3 className="text-xl font-black text-white text-center">
              Give your playlist a name
            </h3>
            <input
              ref={newPlInputRef}
              type="text"
              autoFocus
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              placeholder={track.title || 'My Playlist'}
              className="w-full max-w-xs bg-transparent border-b border-white/40 focus:border-white text-center text-2xl font-black text-white pb-2 focus:outline-none selection:bg-white/30"
            />
            <div className="flex items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => setCreatingNew(false)}
                className="px-7 py-2.5 rounded-full border border-white/35 text-sm font-bold text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-7 py-2.5 rounded-full bg-[#1ed760] text-black text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        )}

        {/* Scrollable Playlists Content */}
        <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-2.5">
          {/* Liked Songs Row */}
          <button
            type="button"
            onClick={() => {
              if (isExpanded) setDraftLiked((p) => !p);
              else handleInstantToggleLiked();
            }}
            className="w-full flex items-center gap-3 py-1.5 text-left cursor-pointer"
          >
            <div className="w-12 h-12 rounded bg-gradient-to-br from-[#450af5] to-[#c4efd9] flex items-center justify-center shrink-0 text-white">
              <Heart className="w-5 h-5 fill-current" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white truncate">Liked Songs</p>
              <p className="text-xs text-[#b3b3b3]">{likedSongs.length} songs</p>
            </div>
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                draftLiked
                  ? 'bg-[#1ed760] text-black'
                  : 'border border-white/40 text-white'
              }`}
            >
              {draftLiked ? (
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
            </span>
          </button>

          {/* Search & Sort row (shown when expanded or >3 playlists) */}
          {(isExpanded || playlists.length > 3) && (
            <div className="flex items-center gap-2 pt-1 pb-1">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Find playlist"
                  className="w-full bg-[#2e2e2e] text-white placeholder:text-[#b3b3b3] text-xs rounded-md pl-9 pr-3 py-2 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setSortAZ((p) => !p)}
                className={`px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  sortAZ ? 'bg-white text-black' : 'bg-[#2e2e2e] text-white'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>Sort</span>
              </button>
            </div>
          )}

          {/* Custom Playlists */}
          {filteredPlaylists.map((pl) => {
            const checked = draftPlaylistIds.has(pl.id);
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  if (isExpanded) togglePlaylistDraft(pl.id);
                  else handleInstantTogglePlaylist(pl);
                }}
                className="w-full flex items-center gap-3 py-1.5 text-left cursor-pointer"
              >
                <div className="w-12 h-12 rounded overflow-hidden bg-[#282828] flex items-center justify-center shrink-0">
                  {pl.coverUrl || pl.tracks[0]?.coverUrl ? (
                    <img
                      src={pl.coverUrl || pl.tracks[0]?.coverUrl}
                      alt={pl.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-5 h-5 text-[#b3b3b3]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-white truncate">{pl.name}</p>
                  <p className="text-xs text-[#b3b3b3]">
                    {pl.tracks.length === 0
                      ? 'Empty'
                      : pl.tracks.length === 1
                      ? '1 song'
                      : `${pl.tracks.length} songs`}
                  </p>
                </div>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? 'bg-[#1ed760] text-black'
                      : 'border border-white/40 text-white'
                  }`}
                >
                  {checked ? (
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>
            );
          })}

          {isExpanded && (
            <button
              type="button"
              onClick={() => {
                setNewPlName(track.title || '');
                setCreatingNew(true);
                window.setTimeout(() => {
                  newPlInputRef.current?.focus();
                  newPlInputRef.current?.select();
                }, 30);
              }}
              className="w-full flex items-center gap-3 py-2 text-left cursor-pointer"
            >
              <div className="w-12 h-12 rounded bg-[#282828] flex items-center justify-center shrink-0 text-white">
                <Plus className="w-5 h-5" />
              </div>
              <span className="text-sm font-bold text-white">New playlist</span>
            </button>
          )}
        </div>

        {/* Bottom Green Done Pill (Mobile — ONLY shown when dragged up to Full-Screen!) */}
        {isExpanded && (
          <div className="px-4 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] bg-[#181818] border-t border-white/10 flex items-center justify-center shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={handleDone}
              className="px-8 py-2.5 rounded-full bg-[#1ed760] text-black text-sm font-bold cursor-pointer active:scale-95 transition-transform"
            >
              {saving ? 'Saving...' : 'Done'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
