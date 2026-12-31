import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Disc,
  Download,
  ExternalLink,
  Film,
  HardDrive,
  Headphones,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Music,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  Sparkles,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import { Track } from '../types';
import {
  CustomPlaylist,
  FollowedArtistItem,
  FriendFeedItem,
  OwnProfileSnapshot,
  PUBLIC_SOCIAL_SQL,
  User,
  UserPreferences,
  checkUsernameAvailable,
  fetchOwnProfileSnapshot,
  readCanvasEnabled,
  readPrivateSession,
  signOutUser,
  updateOwnDisplayProfile,
  writeCanvasEnabled,
  writePrivateSession,
} from '../utils/supabaseClient';
import {
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  isNativeCapacitor,
  checkBatteryOptimizationIgnored,
  openDataSaverSettings,
  requestUnrestrictedBattery,
} from '../utils/capacitorAudio';
import { isAndroidNativeApp } from '../utils/appUpdater';
import { copyShareLink } from '../utils/shareUtils';
import { ArtistLinks } from './ArtistLinks';

export type ProfileSubViewType = 'profile' | 'stats' | 'updates' | 'settings';

export interface ProfileArtistSummary {
  id: string;
  name: string;
  coverUrl: string;
  playCount: number;
}

function parseDurationSeconds(dur?: string): number {
  if (!dur) return 210;
  const parts = dur
    .split(':')
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 210;
}

function buildPlaylistCollage(pl: CustomPlaylist): string[] {
  const covers: string[] = [];
  const seen = new Set<string>();
  for (const t of pl.tracks || []) {
    const src = (t?.coverUrl || '').trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    covers.push(src);
    if (covers.length >= 4) break;
  }
  return covers;
}

interface EditProfileModalProps {
  isOpen: boolean;
  isClosing?: boolean;
  onClose: () => void;
  user: User;
  initialFullName: string;
  initialUsername: string;
  onSaved: (updated: { fullName: string; username: string }) => void;
  onOpenTasteEditor: () => void;
}

const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  initialFullName,
  initialUsername,
  onSaved,
  onOpenTasteEditor,
}) => {
  const [fullNameDraft, setFullNameDraft] = useState(initialFullName);
  const [usernameDraft, setUsernameDraft] = useState(initialUsername);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [handleStatus, setHandleStatus] = useState<{
    checking: boolean;
    available: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFullNameDraft(initialFullName);
      setUsernameDraft(initialUsername);
      setErrorMsg(null);
      setHandleStatus(null);
    }
  }, [isOpen, initialFullName, initialUsername]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = usernameDraft.trim();
    if (!trimmed || trimmed.toLowerCase() === initialUsername.toLowerCase()) {
      setHandleStatus(null);
      return;
    }
    setHandleStatus({ checking: true, available: true, message: 'Checking availability...' });
    const timer = window.setTimeout(async () => {
      const res = await checkUsernameAvailable(trimmed, user.id);
      setHandleStatus({
        checking: false,
        available: res.available,
        message: res.available
          ? `@${res.normalized} is available`
          : res.reason || `@${res.normalized} is unavailable`,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [usernameDraft, isOpen, initialUsername, user.id]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (handleStatus && !handleStatus.available) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await updateOwnDisplayProfile(user, {
        fullName: fullNameDraft.trim() || initialFullName,
        username: usernameDraft.trim() || initialUsername,
      });
      onSaved(res);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save profile changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[105] bg-black/75 flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit profile"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#1e1e1e] border border-white/10 p-5 sm:p-6 text-white shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">Edit profile</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile"
            className="p-1.5 rounded-full hover:bg-white/10 text-[#b3b3b3] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center gap-4">
            {user.user_metadata?.avatar_url ? (
              <img
                src={user.user_metadata.avatar_url}
                alt="Profile avatar"
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover shrink-0 bg-[#282828]"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[#1ed760] text-black font-black text-2xl flex items-center justify-center shrink-0">
                {(fullNameDraft || user.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <label htmlFor="tm-edit-display-name" className="block text-xs font-semibold text-[#b3b3b3]">
                Display name
              </label>
              <input
                id="tm-edit-display-name"
                type="text"
                maxLength={50}
                value={fullNameDraft}
                onChange={(e) => setFullNameDraft(e.target.value)}
                placeholder="Your name"
                className="w-full px-3 py-2 rounded-lg bg-[#121212] border border-white/15 focus:border-white text-sm text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tm-edit-username" className="block text-xs font-semibold text-[#b3b3b3]">
              Handle (@username)
            </label>
            <input
              id="tm-edit-username"
              type="text"
              autoComplete="off"
              maxLength={30}
              value={usernameDraft}
              onChange={(e) => setUsernameDraft(e.target.value)}
              placeholder="username"
              className="w-full px-3 py-2 rounded-lg bg-[#121212] border border-white/15 focus:border-[#1ed760] text-sm font-mono text-white focus:outline-none"
            />
            {handleStatus && (
              <p
                className={`text-[11px] font-mono ${
                  handleStatus.checking
                    ? 'text-[#b3b3b3]'
                    : handleStatus.available
                    ? 'text-[#1ed760]'
                    : 'text-red-400'
                }`}
              >
                {handleStatus.message}
              </p>
            )}
          </div>

          {errorMsg && <p className="text-xs text-red-400 font-medium">{errorMsg}</p>}

          <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTasteEditor();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#1ed760] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Edit Music Taste</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-2 rounded-full text-xs font-bold text-[#b3b3b3] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(handleStatus && (handleStatus.checking || !handleStatus.available))}
                className="px-5 py-2 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ProfileSuiteProps {
  activeSubView: ProfileSubViewType;
  user: User | null | undefined;
  username: string;
  customPlaylists: CustomPlaylist[];
  likedSongs: Track[];
  likedArtists: FollowedArtistItem[];
  playedHistory: Array<Track & { playedAt?: string }>;
  friendsFeed: FriendFeedItem[];
  followedHandles: Array<{ userId: string; username: string }>;
  artistAvatarLookup: Map<string, { id: string; coverUrl: string }>;
  userPreferences: UserPreferences;
  onboardingLanguages: Array<{ id: string; label: string }>;
  onboardingMoods: Array<{ id: string; label: string }>;
  offlineTracksCount: number;
  offlineStorageMb: string;
  romanizeLyrics: boolean;
  onToggleRomanizeLyrics: () => void;
  desktopOverlayPosClass: string;
  renderMobileStatusBarScrim: (edgeClass?: string) => React.ReactNode;
  isClosing?: boolean;
  onClose: () => void;
  onNavigateSubView: (view: ProfileSubViewType | 'recents' | 'tools') => void;
  onOpenPlaylistDetails: (playlistId: string) => void;
  onOpenArtistProfile: (artistIdOrSlug: string, fallbackName?: string) => void;
  onOpenPublicProfile: (handle: string) => void;
  onPlayQueue: (tracks: Track[], index: number, label: string) => void;
  onOpenAuth: (mode?: 'signin' | 'signup', forceForm?: boolean) => void;
  onOpenTasteEditor: () => void;
  onOpenDownloadedView: () => void;
  onOpenLegalModal: (tab: 'partners' | 'cookies') => void;
  onOpenMoodsTab?: () => void;
  onToast: (msg: string) => void;
  onUsernameUpdated?: (nextUsername: string) => void;
  onOpenArtistFromLink: (artistId: string, artistName: string) => void;
  onCreatePlaylistPrompt: () => void;
}

export const ProfileViewsSuite: React.FC<ProfileSuiteProps> = ({
  activeSubView,
  user,
  username,
  customPlaylists,
  likedSongs,
  likedArtists,
  playedHistory,
  friendsFeed,
  followedHandles,
  artistAvatarLookup,
  userPreferences,
  onboardingLanguages,
  onboardingMoods,
  offlineTracksCount,
  offlineStorageMb,
  romanizeLyrics,
  onToggleRomanizeLyrics,
  desktopOverlayPosClass,
  renderMobileStatusBarScrim,
  isClosing = false,
  onClose,
  onNavigateSubView,
  onOpenPlaylistDetails,
  onOpenArtistProfile,
  onOpenPublicProfile,
  onPlayQueue,
  onOpenAuth,
  onOpenTasteEditor,
  onOpenDownloadedView,
  onOpenLegalModal,
  onOpenMoodsTab,
  onToast,
  onUsernameUpdated,
  onOpenArtistFromLink,
  onCreatePlaylistPrompt,
}) => {
  const [snapshot, setSnapshot] = useState<OwnProfileSnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [showAllPlaylists, setShowAllPlaylists] = useState(false);
  const [showAllRecentArtists, setShowAllRecentArtists] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [friendLookupInput, setFriendLookupInput] = useState('');
  const [showSocialSql, setShowSocialSql] = useState(false);
  const [settingsSearchOpen, setSettingsSearchOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [privateSession, setPrivateSession] = useState<boolean>(() => readPrivateSession());
  const [canvasEnabled, setCanvasEnabled] = useState<boolean>(() => readCanvasEnabled());
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [displayNameOverride, setDisplayNameOverride] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    if (!user?.id) {
      setSnapshot(null);
      setSnapshotError(null);
      return;
    }
    setLoadingSnapshot(true);
    setSnapshotError(null);
    const res = await fetchOwnProfileSnapshot(user);
    setSnapshot(res.data);
    setSnapshotError(res.error);
    setLoadingSnapshot(false);
  }, [user]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot, activeSubView]);

  useEffect(() => {
    if (activeSubView === 'settings' && isNativeCapacitor()) {
      checkBatteryOptimizationIgnored().then(setBatteryUnrestricted).catch(() => {});
    }
  }, [activeSubView]);

  useEffect(() => {
    const onCanvasEvt = () => setCanvasEnabled(readCanvasEnabled());
    const onPrivEvt = () => setPrivateSession(readPrivateSession());
    window.addEventListener('travel-moods-canvas-updated', onCanvasEvt);
    window.addEventListener('travel-moods-private-session-updated', onPrivEvt);
    return () => {
      window.removeEventListener('travel-moods-canvas-updated', onCanvasEvt);
      window.removeEventListener('travel-moods-private-session-updated', onPrivEvt);
    };
  }, []);

  const effectiveUsername = snapshot?.username || username || 'listener';
  const effectiveDisplayName =
    displayNameOverride ||
    snapshot?.fullName ||
    user?.user_metadata?.full_name ||
    (effectiveUsername ? `@${effectiveUsername}` : 'Travel Moods Listener');
  const avatarUrl = snapshot?.avatarUrl || user?.user_metadata?.avatar_url || null;
  const followersCount = snapshot?.followersCount ?? 0;
  const followingCount = Math.max(snapshot?.followingCount ?? 0, followedHandles.length);

  // Merge DB public playlists with local public playlists so newly created items appear right away
  const publicPlaylists = useMemo(() => {
    const byId = new Map<string, CustomPlaylist>();
    for (const pl of snapshot?.publicPlaylists || []) {
      byId.set(pl.id, pl);
    }
    for (const pl of customPlaylists) {
      if (!pl.isPrivate && !byId.has(pl.id)) {
        byId.set(pl.id, pl);
      }
    }
    return Array.from(byId.values());
  }, [snapshot?.publicPlaylists, customPlaylists]);

  // Combined recent activity tracks (Supabase user_activity + local playedHistory)
  const combinedRecentTracks = useMemo(() => {
    const merged: Array<Track & { playedAt?: string }> = [];
    const seen = new Set<string>();
    const addTrack = (t?: Track & { playedAt?: string }) => {
      if (!t || !t.id || t.id === 'placeholder') return;
      const key = (t.track_id || t.id).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(t);
    };
    if (snapshot?.currentTrack) addTrack(snapshot.currentTrack);
    for (const t of playedHistory) addTrack(t);
    for (const t of snapshot?.recentActivityTracks || []) addTrack(t);
    return merged;
  }, [snapshot?.currentTrack, snapshot?.recentActivityTracks, playedHistory]);

  // Recently played artists extracted from user_activity + playedHistory + followed/catalog artwork lookup
  const recentArtists = useMemo<ProfileArtistSummary[]>(() => {
    const map = new Map<string, ProfileArtistSummary>();
    const likedArtistImg = new Map<string, { id: string; coverUrl: string }>();
    for (const a of likedArtists) {
      if (a.name) {
        likedArtistImg.set(a.name.trim().toLowerCase(), { id: a.id, coverUrl: a.coverUrl });
      }
    }

    const ingestTrack = (t: Track) => {
      const names = (t.artist || '')
        .split(/[,&/]/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && !/^various artists$/i.test(s));
      const refs = Array.isArray(t.artistRefs) ? t.artistRefs : [];
      names.forEach((name, idx) => {
        const key = name.toLowerCase();
        const refMatch = refs.find((r) => r.name?.toLowerCase() === key) || refs[idx];
        const known = artistAvatarLookup.get(key) || likedArtistImg.get(key);
        const existing = map.get(key);
        if (existing) {
          existing.playCount += 1;
          if (!existing.coverUrl && (known?.coverUrl || t.coverUrl)) {
            existing.coverUrl = known?.coverUrl || t.coverUrl || '';
          }
          return;
        }
        map.set(key, {
          id: refMatch?.id || known?.id || name,
          name,
          coverUrl: known?.coverUrl || t.coverUrl || '',
          playCount: 1,
        });
      });
    };

    combinedRecentTracks.forEach(ingestTrack);
    if (map.size === 0) {
      for (const a of likedArtists) {
        map.set(a.name.toLowerCase(), {
          id: a.id,
          name: a.name,
          coverUrl: a.coverUrl,
          playCount: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [combinedRecentTracks, artistAvatarLookup, likedArtists]);

  // Listening stats derived from activity + recent plays
  const listeningStats = useMemo(() => {
    const totalSec = combinedRecentTracks.reduce((sum, t) => sum + parseDurationSeconds(t.duration), 0);
    const totalMinutes = Math.max(0, Math.round(totalSec / 60));
    const topArtist =
      recentArtists.length > 0
        ? [...recentArtists].sort((a, b) => b.playCount - a.playCount)[0]
        : null;
    const topSong = combinedRecentTracks[0] || likedSongs[0] || null;
    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - 6);
    const fmt = (d: Date) =>
      d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const weekRange = `${fmt(weekStart)} – ${fmt(now)}`;
    return {
      totalMinutes,
      tracksPlayedCount: combinedRecentTracks.length,
      topArtist,
      topSong,
      weekRange,
    };
  }, [combinedRecentTracks, recentArtists, likedSongs]);

  const shellClass = `lg:hidden fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] bg-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] text-white ${
    isClosing ? 'tm-mobile-page-exit' : 'tm-mobile-page-enter'
  }`;

  // ===========================================================================
  // 1. VIEW PROFILE PAGE (/profile)
  // ===========================================================================
  if (activeSubView === 'profile') {
    const displayedPlaylists = showAllPlaylists ? publicPlaylists : publicPlaylists.slice(0, 6);
    const displayedArtists = showAllRecentArtists ? recentArtists : recentArtists.slice(0, 10);

    return (
      <div
        key={`pv-shell-${activeSubView}`}
        className={`${shellClass} bg-gradient-to-b from-[#1b5e3a] via-[#13291e] via-30% to-[#121212]`}
      >
        {renderMobileStatusBarScrim()}
        <div className="max-w-4xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-6">
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="p-2 rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              {user && effectiveUsername && (
                <button
                  type="button"
                  onClick={async () => {
                    const url = `${window.location.origin}/@${encodeURIComponent(effectiveUsername)}`;
                    const ok = await copyShareLink(url);
                    onToast(ok ? 'Profile link copied!' : 'Copy failed');
                  }}
                  aria-label="Share profile link"
                  title="Copy profile link"
                  className="p-2 rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateSubView('settings')}
                aria-label="Settings and privacy"
                title="Settings and privacy"
                className="p-2 rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!user ? (
            <div className="rounded-2xl bg-[#181818]/90 border border-white/10 p-6 text-center space-y-4">
              <div className="w-20 h-20 rounded-full bg-[#282828] mx-auto flex items-center justify-center">
                <UserIcon className="w-10 h-10 text-white/70" />
              </div>
              <div className="space-y-1">
                <h2 className="text-2xl font-bold text-white">Guest Listener</h2>
                <p className="text-sm text-[#b3b3b3]">
                  Sign in to sync your profile, playlists, followers, and listening stats across devices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenAuth('signin', false)}
                className="px-6 py-2.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-sm font-bold cursor-pointer"
              >
                Log in / Sign up free
              </button>
            </div>
          ) : (
            <>
              {/* Profile Hero Header */}
              <div className="space-y-4">
                <div className="flex items-center gap-4 sm:gap-5">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={effectiveDisplayName}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover shadow-2xl shrink-0 bg-[#282828]"
                    />
                  ) : (
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-[#1ed760] text-black flex items-center justify-center text-3xl font-black shadow-2xl shrink-0">
                      {(effectiveDisplayName || user.email || 'U')[0].toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="text-2xl sm:text-4xl font-bold text-white truncate tracking-tight">
                      {effectiveDisplayName}
                    </h2>
                    <p className="text-sm text-[#b3b3b3] font-mono truncate">
                      @{effectiveUsername}
                    </p>
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm pt-0.5">
                      <span className="font-bold text-white">{followersCount}</span>
                      <span className="text-[#b3b3b3]">followers</span>
                      <span className="text-[#b3b3b3]">•</span>
                      <span className="font-bold text-white">{followingCount}</span>
                      <span className="text-[#b3b3b3]">following</span>
                    </div>
                  </div>
                </div>

                {/* Action Pills: Edit Profile + Open Public Profile + Stats */}
                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowEditProfile(true)}
                    className="px-4 py-1.5 rounded-full border border-white/35 hover:border-white text-white text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer"
                  >
                    Edit Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateSubView('stats')}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-all duration-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <BarChart2 className="w-3.5 h-3.5 text-[#1ed760]" />
                    <span>Listening stats</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPublicProfile(effectiveUsername)}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-all duration-200 cursor-pointer"
                  >
                    Open /@{effectiveUsername}
                  </button>
                </div>

                {snapshotError && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-between gap-2 text-xs">
                    <span className="text-amber-200 truncate">
                      Sync note: {snapshotError} (showing cached data)
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadSnapshot()}
                      className="px-2.5 py-1 rounded-full bg-white/15 text-white font-semibold shrink-0 cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>

              {/* Public Playlists Section (2-Column Grid) */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-white">Public Playlists</h3>
                  {publicPlaylists.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPlaylists((p) => !p)}
                      className="text-xs font-bold text-[#b3b3b3] hover:text-white cursor-pointer"
                    >
                      {showAllPlaylists ? 'Show less' : 'Show all'}
                    </button>
                  )}
                </div>

                {loadingSnapshot && publicPlaylists.length === 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                    {[0, 1, 2, 3].map((idx) => (
                      <div
                        key={`pl-skel-${idx}`}
                        className="p-3 rounded-xl bg-[#181818] space-y-2.5"
                      >
                        <div className="w-full aspect-square rounded-lg tm-shimmer-bg" />
                        <div className="h-3.5 w-3/4 rounded tm-shimmer-bg" />
                        <div className="h-3 w-1/2 rounded tm-shimmer-bg" />
                      </div>
                    ))}
                  </div>
                ) : publicPlaylists.length === 0 ? (
                  <div className="p-5 rounded-xl bg-[#181818] border border-white/[0.06] flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-sm font-bold text-white">No public playlists yet</p>
                      <p className="text-xs text-[#b3b3b3]">
                        Create a playlist to showcase it on your profile.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onCreatePlaylistPrompt();
                      }}
                      className="px-4 py-2 rounded-full bg-white text-black text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create playlist</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                    {displayedPlaylists.map((pl) => {
                      const collage = buildPlaylistCollage(pl);
                      return (
                        <button
                          key={`prof-pub-pl-${pl.id}`}
                          type="button"
                          onClick={() => onOpenPlaylistDetails(pl.id)}
                          className="p-3 rounded-xl bg-[#181818] hover:bg-[#242424] text-left transition-all duration-200 cursor-pointer group"
                        >
                          <div className="w-full aspect-square rounded-lg bg-[#282828] mb-2.5 overflow-hidden flex items-center justify-center">
                            {pl.coverUrl ? (
                              <img
                                src={pl.coverUrl}
                                alt={pl.name}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                              />
                            ) : collage.length >= 4 ? (
                              <div className="w-full h-full grid grid-cols-2 grid-rows-2">
                                {collage.slice(0, 4).map((src, i) => (
                                  <img
                                    key={`${pl.id}-c-${i}`}
                                    src={src}
                                    alt=""
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ))}
                              </div>
                            ) : collage[0] ? (
                              <img
                                src={collage[0]}
                                alt={pl.name}
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music className="w-10 h-10 text-[#b3b3b3]" />
                            )}
                          </div>
                          <p className="text-sm font-bold text-white truncate">{pl.name}</p>
                          <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                            {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Recently Played Artists */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-white">Recently played artists</h3>
                  {recentArtists.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRecentArtists((p) => !p)}
                      className="text-xs font-bold text-[#b3b3b3] hover:text-white cursor-pointer"
                    >
                      {showAllRecentArtists ? 'Show less' : 'See all'}
                    </button>
                  )}
                </div>

                {loadingSnapshot && recentArtists.length === 0 ? (
                  <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div key={`art-skel-${idx}`} className="w-16 shrink-0 flex flex-col items-center gap-2">
                        <div className="w-12 h-12 rounded-full tm-shimmer-bg" />
                        <div className="h-2.5 w-12 rounded tm-shimmer-bg" />
                      </div>
                    ))}
                  </div>
                ) : recentArtists.length === 0 ? (
                  <p className="text-xs text-[#b3b3b3]">
                    Play any track to populate your recently played artists here.
                  </p>
                ) : (
                  <div
                    className={
                      showAllRecentArtists
                        ? 'grid grid-cols-4 sm:grid-cols-6 gap-4'
                        : 'flex gap-4 overflow-x-auto no-scrollbar pb-1'
                    }
                  >
                    {displayedArtists.map((art) => (
                      <button
                        key={`rec-art-${art.name.toLowerCase()}`}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenArtistProfile(art.id, art.name);
                        }}
                        className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] text-center group cursor-pointer"
                      >
                        <div className="w-12 h-12 rounded-full overflow-hidden bg-[#282828] ring-1 ring-white/10 group-hover:ring-white/40 transition-all">
                          {art.coverUrl ? (
                            <img
                              src={art.coverUrl}
                              alt={art.name}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-sm font-bold text-[#1ed760]">
                              {art.name[0]?.toUpperCase() || 'A'}
                            </div>
                          )}
                        </div>
                        <span className="text-xs font-medium text-white truncate w-full group-hover:underline">
                          {art.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Music Taste Pills */}
              {(userPreferences.preferredLanguages.length > 0 ||
                userPreferences.preferredMoods.length > 0 ||
                likedArtists.length > 0) && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">Your Music Taste</h3>
                    <button
                      type="button"
                      onClick={onOpenTasteEditor}
                      className="text-xs font-semibold text-[#1ed760] hover:underline cursor-pointer"
                    >
                      Edit taste
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {userPreferences.preferredLanguages.map((lang) => (
                      <span
                        key={`pv-lang-${lang}`}
                        className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold text-white/90"
                      >
                        {onboardingLanguages.find((o) => o.id === lang)?.label || lang}
                      </span>
                    ))}
                    {userPreferences.preferredMoods.map((mood) => (
                      <span
                        key={`pv-mood-${mood}`}
                        className="px-2.5 py-1 rounded-full bg-[#1ed760]/15 text-[11px] font-semibold text-[#1ed760]"
                      >
                        {onboardingMoods.find((o) => o.id === mood)?.label || mood}
                      </span>
                    ))}
                    {likedArtists.length > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-white/5 text-[11px] font-mono text-[#b3b3b3]">
                        {likedArtists.length} followed artist{likedArtists.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                </section>
              )}

              {/* Friends Activity & @username Finder */}
              <section className="p-4 rounded-xl bg-[#181818] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Headphones className="w-4 h-4 text-[#1ed760]" />
                    <h3 className="text-sm font-bold text-white">Friends Activity</h3>
                    <span className="text-[11px] font-mono text-[#b3b3b3]">
                      {followedHandles.length} following
                    </span>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!friendLookupInput.trim()) return;
                      const h = friendLookupInput.trim();
                      setFriendLookupInput('');
                      onOpenPublicProfile(h);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={friendLookupInput}
                      onChange={(e) => setFriendLookupInput(e.target.value)}
                      placeholder="Find @username..."
                      className="h-8 px-3 rounded-full bg-black/50 border border-white/15 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#1ed760]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded-full bg-[#1ed760] text-black text-xs font-bold cursor-pointer"
                    >
                      Find
                    </button>
                  </form>
                </div>

                {friendsFeed.length === 0 ? (
                  <p className="text-xs text-[#b3b3b3]">
                    Follow listeners via their <span className="font-mono text-white">/@username</span> link to see what they are listening to.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {friendsFeed.map((fr) => (
                      <div
                        key={`pv-friend-${fr.userId}`}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-black/35 hover:bg-black/50"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenPublicProfile(fr.username)}
                          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-full bg-[#282828] flex items-center justify-center overflow-hidden shrink-0">
                            {fr.avatarUrl ? (
                              <img src={fr.avatarUrl} alt={fr.username} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-xs font-bold text-[#1ed760]">
                                {fr.username[0]?.toUpperCase() || 'U'}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {fr.fullName || `@${fr.username}`}{' '}
                              {fr.isPlaying && (
                                <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-[#1ed760]" />
                              )}
                            </p>
                            <p className="text-[11px] text-[#b3b3b3] truncate">
                              {fr.currentTrack
                                ? `${fr.currentTrack.title} • ${fr.currentTrack.artist}`
                                : `@${fr.username}`}
                            </p>
                          </div>
                        </button>
                        {fr.currentTrack && (
                          <button
                            type="button"
                            onClick={() => onPlayQueue([fr.currentTrack!], 0, `@${fr.username} listening`)}
                            className="w-8 h-8 rounded-full bg-[#1ed760] text-black flex items-center justify-center shrink-0 cursor-pointer"
                            title={`Play ${fr.currentTrack.title}`}
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    onClick={() => setShowSocialSql((p) => !p)}
                    className="text-[11px] font-mono text-white/50 hover:text-white cursor-pointer"
                  >
                    {showSocialSql ? 'Hide Supabase Social SQL' : 'Supabase Follow SQL setup'}
                  </button>
                  {showSocialSql && (
                    <pre className="mt-2 p-2.5 rounded-lg bg-black/70 text-[10px] font-mono text-emerald-300 overflow-x-auto select-all">
                      {PUBLIC_SOCIAL_SQL}
                    </pre>
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        {user && (
          <EditProfileModal
            isOpen={showEditProfile}
            onClose={() => setShowEditProfile(false)}
            user={user}
            initialFullName={effectiveDisplayName}
            initialUsername={effectiveUsername}
            onSaved={(updated) => {
              setDisplayNameOverride(updated.fullName);
              onUsernameUpdated?.(updated.username);
              void loadSnapshot();
              onToast('Profile updated!');
            }}
            onOpenTasteEditor={onOpenTasteEditor}
          />
        )}
      </div>
    );
  }

  // ===========================================================================
  // 2. LISTENING STATS PAGE (/profile/stats)
  // ===========================================================================
  if (activeSubView === 'stats') {
    return (
      <div key={`pv-shell-${activeSubView}`} className={shellClass}>
        {renderMobileStatusBarScrim()}
        <div className="max-w-3xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-xl sm:text-2xl font-bold text-white truncate">
                Listening stats
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              aria-label="Refresh stats"
              className="p-2 rounded-full hover:bg-white/10 text-[#b3b3b3] hover:text-white cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingSnapshot ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="space-y-1">
            <h3 className="text-lg font-bold text-white">This week</h3>
            <p className="text-xs text-[#b3b3b3]">{listeningStats.weekRange}</p>
          </div>

          {loadingSnapshot && combinedRecentTracks.length === 0 ? (
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={`stats-skel-${idx}`}
                  className="h-36 rounded-xl tm-shimmer-bg p-4"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {/* Left Column: Minutes Listened + Top Song */}
              <div className="space-y-3">
                <div className="rounded-xl bg-[#1f1f1f] border border-white/[0.06] p-4 space-y-1.5">
                  <p className="text-xs font-medium text-[#b3b3b3]">Minutes listened</p>
                  <p className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                    {listeningStats.totalMinutes}
                  </p>
                  <p className="text-[11px] text-[#1ed760] font-semibold">
                    {listeningStats.tracksPlayedCount} songs • {likedSongs.length} liked
                  </p>
                </div>

                {listeningStats.topSong ? (
                  <button
                    type="button"
                    onClick={() => onPlayQueue([listeningStats.topSong!], 0, 'Listening Stats')}
                    className="w-full rounded-xl bg-[#1f1f1f] hover:bg-[#282828] border border-white/[0.06] p-4 text-left space-y-2.5 transition-all duration-200 cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#b3b3b3]">Top song</span>
                      <ChevronRight className="w-4 h-4 text-[#b3b3b3] group-hover:text-white" />
                    </div>
                    <p className="text-sm sm:text-base font-bold text-white line-clamp-2 leading-snug">
                      {listeningStats.topSong.title}
                    </p>
                    <div className="w-full aspect-square rounded-lg overflow-hidden bg-[#282828]">
                      <img
                        src={listeningStats.topSong.coverUrl || '/pwa-512x512.png'}
                        alt={listeningStats.topSong.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </button>
                ) : (
                  <div className="rounded-xl bg-[#1f1f1f] border border-white/[0.06] p-4 text-xs text-[#b3b3b3]">
                    Play songs to see your top track here.
                  </div>
                )}
              </div>

              {/* Right Column: Top Artist + Library Totals */}
              <div className="space-y-3">
                {listeningStats.topArtist ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenArtistProfile(
                        listeningStats.topArtist!.id,
                        listeningStats.topArtist!.name
                      );
                    }}
                    className="w-full rounded-xl bg-[#1f1f1f] hover:bg-[#282828] border border-white/[0.06] p-4 text-left space-y-3 transition-all duration-200 cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#b3b3b3]">Top artist</span>
                      <ChevronRight className="w-4 h-4 text-[#b3b3b3] group-hover:text-white" />
                    </div>
                    <p className="text-base sm:text-lg font-bold text-white truncate">
                      {listeningStats.topArtist.name}
                    </p>
                    <div className="w-28 h-28 sm:w-32 sm:h-32 mx-auto rounded-full overflow-hidden bg-[#282828] shadow-lg">
                      {listeningStats.topArtist.coverUrl ? (
                        <img
                          src={listeningStats.topArtist.coverUrl}
                          alt={listeningStats.topArtist.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-3xl font-black text-[#1ed760]">
                          {listeningStats.topArtist.name[0]?.toUpperCase() || 'A'}
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-[#b3b3b3] text-center">
                      {listeningStats.topArtist.playCount}{' '}
                      {listeningStats.topArtist.playCount === 1 ? 'play' : 'plays'} synced
                    </p>
                  </button>
                ) : (
                  <div className="rounded-xl bg-[#1f1f1f] border border-white/[0.06] p-4 text-xs text-[#b3b3b3]">
                    Listen to music to unlock your Top Artist card.
                  </div>
                )}

                <div className="rounded-xl bg-[#1f1f1f] border border-white/[0.06] p-4 space-y-2">
                  <p className="text-xs font-medium text-[#b3b3b3]">Library overview</p>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-white/80">Public Playlists</span>
                    <span className="text-sm font-bold text-white">{publicPlaylists.length}</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-white/80">Followed Artists</span>
                    <span className="text-sm font-bold text-white">{likedArtists.length}</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-white/80">Offline Saved</span>
                    <span className="text-sm font-bold text-white">{offlineTracksCount}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Top Artists Ranking */}
          {recentArtists.length > 0 && (
            <section className="space-y-3 pt-1">
              <h3 className="text-base font-bold text-white">Most played artists</h3>
              <div className="space-y-1.5">
                {[...recentArtists]
                  .sort((a, b) => b.playCount - a.playCount)
                  .slice(0, 6)
                  .map((art, idx) => (
                    <button
                      key={`stat-art-${art.name.toLowerCase()}`}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenArtistProfile(art.id, art.name);
                      }}
                      className="w-full p-2.5 rounded-xl bg-[#181818] hover:bg-[#242424] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-5 text-xs font-mono text-[#b3b3b3] text-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-[#282828] shrink-0">
                          {art.coverUrl ? (
                            <img src={art.coverUrl} alt={art.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-bold text-[#1ed760]">
                              {art.name[0]?.toUpperCase() || 'A'}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{art.name}</p>
                          <p className="text-xs text-[#b3b3b3]">
                            {art.playCount} {art.playCount === 1 ? 'track' : 'tracks'} played
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#b3b3b3] shrink-0" />
                    </button>
                  ))}
              </div>
            </section>
          )}

          {/* Recent Plays Snapshot */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Recent listening history</h3>
              <button
                type="button"
                onClick={() => onNavigateSubView('recents')}
                className="text-xs font-bold text-[#1ed760] hover:underline cursor-pointer"
              >
                Open Recents
              </button>
            </div>
            {combinedRecentTracks.length === 0 ? (
              <p className="text-xs text-[#b3b3b3]">
                No listening history recorded yet. Start playing a track to track stats live.
              </p>
            ) : (
              <div className="space-y-1">
                {combinedRecentTracks.slice(0, 6).map((t, idx) => (
                  <div
                    key={`stats-tr-${t.id}-${idx}`}
                    onClick={() => onPlayQueue(combinedRecentTracks, idx, 'Recent Plays')}
                    className="p-2 rounded-lg hover:bg-[#1f1f1f] flex items-center gap-3 cursor-pointer"
                  >
                    <img
                      src={t.coverUrl || '/pwa-512x512.png'}
                      alt={t.title}
                      className="w-10 h-10 rounded object-cover bg-[#282828] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                      <p className="text-xs text-[#b3b3b3] truncate">
                        <ArtistLinks
                          artist={t.artist}
                          artistRefs={t.artistRefs}
                          onOpenArtist={onOpenArtistFromLink}
                          onAfterNavigate={onClose}
                        />
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[#b3b3b3] shrink-0">{t.duration || ''}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // 3. YOUR UPDATES VIEW (/profile/updates)
  // ===========================================================================
  if (activeSubView === 'updates') {
    const activeFriends = friendsFeed.filter((f) => f.currentTrack);
    const hasFeed = activeFriends.length > 0;

    return (
      <div key={`pv-shell-${activeSubView}`} className={shellClass}>
        {renderMobileStatusBarScrim()}
        <div className="max-w-3xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 min-h-[75vh] flex flex-col">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-xl sm:text-2xl font-bold text-white truncate">Your Updates</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSubView('tools')}
              className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
            >
              App Updates
            </button>
          </div>

          {!hasFeed ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-16 space-y-4">
              <CheckCircle2 className="w-12 h-12 text-white stroke-[1.8]" />
              <div className="space-y-2 max-w-sm">
                <h3 className="text-xl font-bold text-white">You&apos;re all caught up</h3>
                <p className="text-sm text-[#b3b3b3] leading-relaxed">
                  Watch this space for news on your followers, playlists, events and more.
                </p>
                <p className="text-xs text-[#b3b3b3] pt-1">
                  Check your{' '}
                  <button
                    type="button"
                    onClick={() => onNavigateSubView('recents')}
                    className="text-white underline underline-offset-2 cursor-pointer"
                  >
                    Recent plays
                  </button>{' '}
                  or{' '}
                  <button
                    type="button"
                    onClick={() => onNavigateSubView('stats')}
                    className="text-white underline underline-offset-2 cursor-pointer"
                  >
                    Listening stats
                  </button>
                  .
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              <h3 className="text-sm font-bold text-[#b3b3b3] uppercase tracking-wider">
                Friends &amp; Following Activity
              </h3>
              <div className="space-y-2">
                {activeFriends.map((fr) => (
                  <div
                    key={`upd-fr-${fr.userId}`}
                    className="p-3 rounded-xl bg-[#181818] hover:bg-[#222222] flex items-center justify-between gap-3 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPublicProfile(fr.username)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-full bg-[#282828] overflow-hidden shrink-0 flex items-center justify-center">
                        {fr.avatarUrl ? (
                          <img src={fr.avatarUrl} alt={fr.username} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-sm font-bold text-[#1ed760]">
                            {fr.username[0]?.toUpperCase() || 'U'}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {fr.fullName || `@${fr.username}`}
                        </p>
                        <p className="text-xs text-[#b3b3b3] truncate">
                          {fr.isPlaying ? 'Listening now: ' : 'Recently played: '}
                          {fr.currentTrack?.title} • {fr.currentTrack?.artist}
                        </p>
                      </div>
                    </button>
                    {fr.currentTrack && (
                      <button
                        type="button"
                        onClick={() => onPlayQueue([fr.currentTrack!], 0, `@${fr.username} activity`)}
                        className="w-9 h-9 rounded-full bg-[#1ed760] text-black flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // 4. SETTINGS AND PRIVACY VIEW (/profile/settings)
  // ===========================================================================
  const handleClearCacheInline = async () => {
    setClearingCache(true);
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (
          k &&
          (k.startsWith('travel_moods_lyrics_') ||
            k.startsWith('travel_moods_rec_') ||
            k.startsWith('travel_moods_canvas_') ||
            k.startsWith('tm_cache_v1:'))
        ) {
          keysToDelete.push(k);
        }
      }
      keysToDelete.forEach((k) => window.localStorage.removeItem(k));
      if (typeof caches !== 'undefined') {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map((k) => caches.delete(k)));
      }
      onToast('App cache cleared cleanly!');
    } catch {
      onToast('Could not clear some cache entries');
    } finally {
      setClearingCache(false);
    }
  };

  const settingSections = [
    {
      id: 'account',
      icon: UserIcon,
      title: 'Account',
      subtitle: user ? `@${effectiveUsername} • ${user.email || 'Synced account'}` : 'Sign in • Create free account',
      onClick: () => {
        if (user) setShowEditProfile(true);
        else onOpenAuth('signin', false);
      },
    },
    {
      id: 'content',
      icon: Disc,
      title: 'Content and display',
      subtitle: `Canvas: ${canvasEnabled ? 'ON' : 'OFF'} • Languages & Music Taste`,
      onClick: () => onOpenTasteEditor(),
    },
    {
      id: 'privacy',
      icon: Lock,
      title: 'Privacy and social',
      subtitle: `Private session: ${privateSession ? 'On' : 'Off'} • Public playlists: ${publicPlaylists.length}`,
      onClick: () => {
        const next = !privateSession;
        setPrivateSession(next);
        writePrivateSession(next);
        onToast(next ? 'Private session enabled' : 'Private session turned off');
      },
    },
    {
      id: 'playback',
      icon: Headphones,
      title: 'Playback & Equalizer',
      subtitle: `320kbps AAC • Hinglish Lyrics: ${romanizeLyrics ? 'ON' : 'OFF'} • Crossfade`,
      onClick: () => onNavigateSubView('tools'),
    },
    {
      id: 'updates',
      icon: Megaphone,
      title: 'Notifications & Updates',
      subtitle: 'Web OTA & APK release update checker',
      onClick: () => onNavigateSubView('tools'),
    },
    {
      id: 'data',
      icon: Download,
      title: 'Data-saving and offline',
      subtitle: `${offlineTracksCount} offline tracks (${offlineStorageMb} MB) • Clear cache`,
      onClick: () => onOpenDownloadedView(),
    },
    {
      id: 'about',
      icon: Sparkles,
      title: 'About & Privacy policy',
      subtitle: 'Travel Moods open-source player • Terms & Cookies',
      onClick: () => onOpenLegalModal('partners'),
    },
  ];

  const q = settingsQuery.trim().toLowerCase();
  const visibleSettings = q
    ? settingSections.filter(
        (s) => s.title.toLowerCase().includes(q) || s.subtitle.toLowerCase().includes(q)
      )
    : settingSections;

  return (
    <div key={`pv-shell-${activeSubView}`} className={shellClass}>
      {renderMobileStatusBarScrim()}
      <div className="max-w-3xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
        {/* Top Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">Settings</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setSettingsSearchOpen((p) => !p);
              if (settingsSearchOpen) setSettingsQuery('');
            }}
            aria-label="Search settings"
            className="p-2 rounded-full hover:bg-white/10 text-white cursor-pointer"
          >
            <Search className="w-5 h-5" />
          </button>
        </div>

        {settingsSearchOpen && (
          <div className="relative">
            <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              placeholder="Search settings..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#1f1f1f] border border-white/10 text-sm text-white placeholder:text-[#8e8e8e] focus:outline-none focus:border-white/30"
            />
          </div>
        )}

        {/* Quick 2-Card Spotify Top Controls: Data Saver + Private Session */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={async () => {
              if (isNativeCapacitor()) {
                await openDataSaverSettings();
              } else {
                onNavigateSubView('tools');
              }
            }}
            className="p-3.5 rounded-xl bg-[#1f1f1f] hover:bg-[#282828] border border-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-center transition-colors cursor-pointer"
          >
            <BarChart2 className="w-5 h-5 text-white" />
            <span className="text-sm font-bold text-white">Data Saver mode</span>
            <span className="text-xs text-[#b3b3b3]">
              {isNativeCapacitor() ? 'Android settings' : 'Automatic'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !privateSession;
              setPrivateSession(next);
              writePrivateSession(next);
              onToast(next ? 'Private session active' : 'Private session off');
            }}
            className={`p-3.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 text-center transition-colors cursor-pointer ${
              privateSession
                ? 'bg-[#1ed760]/15 border-[#1ed760]/50'
                : 'bg-[#1f1f1f] hover:bg-[#282828] border-white/[0.06]'
            }`}
          >
            {privateSession ? (
              <WifiOff className="w-5 h-5 text-[#1ed760]" />
            ) : (
              <Clock className="w-5 h-5 text-white" />
            )}
            <span className="text-sm font-bold text-white">Private session</span>
            <span className={`text-xs ${privateSession ? 'text-[#1ed760] font-semibold' : 'text-[#b3b3b3]'}`}>
              {privateSession ? 'On' : 'Off'}
            </span>
          </button>
        </div>

        {/* Account Tier Banner */}
        <div className="flex items-center justify-between gap-3 py-1">
          <span className="text-sm font-bold text-white">Free account</span>
          <button
            type="button"
            onClick={() => onNavigateSubView('tools')}
            className="px-4 py-2 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold cursor-pointer transition-colors"
          >
            Features &amp; Tools
          </button>
        </div>

        {/* Categorized Settings Rows */}
        <div className="space-y-1">
          {visibleSettings.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="w-full py-3 px-2 rounded-xl hover:bg-white/10 flex items-center gap-4 text-left transition-all duration-200 cursor-pointer"
              >
                <Icon className="w-6 h-6 text-[#b3b3b3] shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-white truncate">{item.title}</p>
                  <p className="text-xs text-[#b3b3b3] truncate mt-0.5">{item.subtitle}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8e8e8e] shrink-0" />
              </button>
            );
          })}
        </div>

        {/* Quick Toggles & Storage Controls */}
        <div className="rounded-xl bg-[#181818] border border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Film className={`w-5 h-5 shrink-0 ${canvasEnabled ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Canvas Video Loops</p>
                <p className="text-xs text-[#b3b3b3] truncate">Short visual loops while playing tracks</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !canvasEnabled;
                setCanvasEnabled(next);
                writeCanvasEnabled(next);
                onToast(next ? 'Canvas enabled' : 'Canvas disabled');
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer shrink-0 ${
                canvasEnabled ? 'bg-[#1ed760] text-black' : 'bg-white/10 text-white'
              }`}
            >
              {canvasEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
            <div className="flex items-center gap-3 min-w-0">
              <Check className={`w-5 h-5 shrink-0 ${romanizeLyrics ? 'text-[#1ed760]' : 'text-[#b3b3b3]'}`} />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Hinglish Lyrics (Ab)</p>
                <p className="text-xs text-[#b3b3b3] truncate">Transliterate Devanagari lyrics automatically</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleRomanizeLyrics}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer shrink-0 ${
                romanizeLyrics ? 'bg-[#1ed760] text-black' : 'bg-white/10 text-white'
              }`}
            >
              {romanizeLyrics ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06] flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <HardDrive className="w-5 h-5 text-[#1ed760] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Cache &amp; Storage</p>
                <p className="text-xs text-[#b3b3b3]">
                  {offlineTracksCount} offline ({offlineStorageMb} MB)
                  {isAndroidNativeApp()
                    ? ` • Battery ${batteryUnrestricted ? 'Unrestricted ✓' : 'Standard'}`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isNativeCapacitor() && (
                <button
                  type="button"
                  onClick={async () => {
                    await requestUnrestrictedBattery();
                    const ok = await checkBatteryOptimizationIgnored().catch(() => false);
                    setBatteryUnrestricted(ok);
                  }}
                  className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                >
                  Battery
                </button>
              )}
              <button
                type="button"
                disabled={clearingCache}
                onClick={handleClearCacheInline}
                className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {clearingCache ? 'Clearing...' : 'Clear Cache'}
              </button>
            </div>
          </div>
        </div>

        {/* Footer Links & Logout */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-3 text-xs text-[#b3b3b3]">
            {onOpenMoodsTab && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMoodsTab();
                }}
                className="hover:text-white underline cursor-pointer"
              >
                Moods Wallpapers
              </button>
            )}
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onClose();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'privacy' })
                );
              }}
              className="hover:text-white underline"
            >
              Privacy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onClose();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'terms' })
                );
              }}
              className="hover:text-white underline"
            >
              Terms
            </a>
            <a
              href="/dmca"
              onClick={(e) => {
                e.preventDefault();
                onClose();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'dmca' })
                );
              }}
              className="hover:text-white underline"
            >
              DMCA
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-white underline"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white underline"
            >
              APK Releases
            </a>
          </div>

          {user && (
            <button
              type="button"
              onClick={async () => {
                await signOutUser();
                onClose();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-red-500/20 text-white hover:text-red-300 text-xs font-bold cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </button>
          )}
        </div>
      </div>

      {user && (
        <EditProfileModal
          isOpen={showEditProfile}
          onClose={() => setShowEditProfile(false)}
          user={user}
          initialFullName={effectiveDisplayName}
          initialUsername={effectiveUsername}
          onSaved={(updated) => {
            setDisplayNameOverride(updated.fullName);
            onUsernameUpdated?.(updated.username);
            void loadSnapshot();
            onToast('Profile updated!');
          }}
          onOpenTasteEditor={onOpenTasteEditor}
        />
      )}
    </div>
  );
};
