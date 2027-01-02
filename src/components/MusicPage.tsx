import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import { getThumbCoverUrl, handleThumbFallbackError } from '../utils/imageUrl';
import { Track } from '../types';

const FadePosterImg: React.FC<
  React.ImgHTMLAttributes<HTMLImageElement> & { wrapperClassName?: string }
> = ({ className = '', wrapperClassName = '', onLoad, onError, src, alt, ...rest }) => {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const el = imgRef.current;
    if (!src || (el && el.complete && el.naturalWidth > 0)) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  return (
    <span className={`block w-full h-full relative tm-shimmer-bg ${wrapperClassName}`}>
      <img
        ref={imgRef}
        src={src || '/pwa-512x512.png'}
        alt={alt}
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={(e) => {
          setLoaded(true);
          onError?.(e);
        }}
        className={`relative z-[1] transition-opacity duration-300 ease-out ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
        {...rest}
      />
    </span>
  );
};
import { TRACK_LIST } from '../data/cyberData';
import { xaliPlaylist } from '../data/xaliPlaylist';
import {
  fetchMusicTracks,
  searchMusicTracks,
  fetchCatalogAlbums,
  fetchCatalogArtists,
  fetchCollectionDetails,
  fetchArtistDetails,
  fetchPersonalizedRecommendations,
  resolveTrackAudioCached,
  warmPopularClientCaches,
  preWarmTracksAudio,
  CatalogAlbum,
  CatalogArtist,
  CatalogPlaylist,
  ArtistProfileData,
  CollectionDetailsData,
  SearchArtistItem,
} from '../utils/musicApi';
import {
  buildLocalSearchSuggestions,
  buildPersonalizedTrackKey,
  rankSearchResultsPersonalized,
  type RecentSearchEntry,
  type TopSearchEntity,
} from '../utils/searchRanking';
import { estimateUtf8Bytes, idbGet, idbSet } from '../utils/idbStorage';
import {
  Search,
  X,
  Play,
  Pause,
  Disc,
  Shuffle,
  BadgeCheck,
  Sparkles,
  Flame,
  Clock,
  Album,
  RefreshCw,
  Radio,
  User,
  ArrowLeft,
  ArrowUpLeft,
  ListPlus,
  Trash2,
  Home,
  Plus,
  Music,
  Users,
  Heart,
  Maximize2,
  Minimize2,
  Scan,
  ListMusic,
  FileText,
  ChevronLeft,
  ChevronRight,
  Pin,
  PanelLeftClose,
  PanelLeftOpen,
  Share2,
  Share,
  Copy,
  Pencil,
  Lock,
  Globe,
  Check,
  PanelRightClose,
  PanelRightOpen,
  MoreHorizontal,
  ExternalLink,
  ArrowDownCircle,
  Mic,
  Bell,
  Download,
  Upload,
  UserPlus,
  UserCheck,
  Headphones,
  Camera,
  Volume2,
  ArrowUpDown,
  LayoutGrid,
  List,
  History,
  SlidersHorizontal,
  Cookie,
  Shield,
} from 'lucide-react';
import {
  SpotifyHomeIcon,
  SpotifySearchIcon,
  SpotifyLibraryIcon,
  SpotifyUnlimitedIcon,
  SpotifyCreateIcon,
} from './SpotifyNavIcons';
import {
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  isNativeCapacitor,
  isNativeQueueAvailable,
  resolveApiUrl,
  startNativeVoiceSearch,
  readCachedOfflineTracks,
  getOfflineTracksNative,
  removeOfflineTrackNative,
  checkBatteryOptimizationIgnored,
  requestUnrestrictedBattery,
  checkDataSaverEnabled,
  openDataSaverSettings,
  getNativeQueueState,
  type NativeQueuePlaybackState,
  type NativeOfflineTrackItem,
} from '../utils/capacitorAudio';
import {
  getClientCacheStats,
  runApkCacheSelfTest,
  type CacheVerifyReport,
} from '../utils/clientCache';
import {
  isAndroidNativeApp,
  getInstalledAppInfo,
  getCurrentWebBundleMeta,
  checkAndDownloadOtaUpdate,
  applyOtaUpdateRestart,
  checkForNativeApkUpdate,
  startNativeApkDownloadAndInstall,
  InstalledAppInfo,
  ApkUpdateStatus,
} from '../utils/appUpdater';
import { romanizeLyricsText } from '../utils/romanizeLyrics';
import {
  downloadPlaylistJsonFile,
  parsePlaylistImportInput,
  resolveImportedQueries,
} from '../utils/playlistTransfer';
import {
  cancelBulkOfflineQueue,
  exportPlaylistM3uFile,
  getBulkOfflineQueueState,
  pauseBulkOfflineQueue,
  resumeBulkOfflineQueue,
  startBulkOfflineDownload,
  subscribeBulkOfflineQueue,
  type BulkOfflineProgressState,
} from '../utils/offlineBatchQueue';
import {
  User as SupabaseUser,
  CustomPlaylist,
  UserPreferences,
  FollowedArtistItem,
  fetchLikedSongsFromDb,
  fetchUserPlaylistsFromDb,
  createPlaylistInDb,
  deletePlaylistInDb,
  addTrackToPlaylistInDb,
  updatePlaylistDetailsInDb,
  removeTrackFromPlaylistInDb,
  upsertLikedSongInDb,
  removeLikedSongFromDb,
  getDisplayUsername,
  getOrCreateUsername,
  isAdminEmail,
  fetchAdminUsersStatus,
  AdminUserStatusItem,
  ADMIN_ACTIVITY_SQL,
  PUBLIC_SOCIAL_SQL,
  PublicProfileData,
  FriendFeedItem,
  fetchPublicProfileByUsername,
  followUserInDb,
  unfollowUserInDb,
  getFollowedUserHandles,
  fetchFriendsListeningFeed,
  readLocalPreferences,
  readLocalFollowedArtists,
  writeLocalFollowedArtists,
  fetchUserPreferencesFromDb,
  fetchFollowedArtistsFromDb,
  followArtistInDb,
  unfollowArtistInDb,
  isArtistFollowedInDb,
} from '../utils/supabaseClient';
import { ONBOARDING_LANGUAGES, ONBOARDING_MOODS } from '../data/curatedArtists';
import {
  clearRecommendationCache,
  getArtistFeedbackMaps,
  scoreTrackWithFeedback,
} from '../utils/recommendationFeedback';
import {
  useCoverPalette,
  extractCoverPalette,
  buildSeedPalette,
  getCachedCoverPalette,
  DEFAULT_HOME_AMBIENT_HEX,
  DEFAULT_LIKED_PALETTE,
} from '../utils/coverColor';
const OnboardingModal = React.lazy(() =>
  import('./OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
import {
  buildPlaylistShareUrl,
  buildSongShareUrl,
  openWhatsAppShare,
  copyShareLink,
  nativeShare,
} from '../utils/shareUtils';
import { fetchLyricsCached } from '../utils/lyricsCache';
import {
  useNetworkStatus,
  getNetworkState,
  setDuoStripActive,
} from '../utils/networkManager';
import { CanvasVideoArt } from './CanvasVideoArt';
import { MiniMarqueeText } from './MiniMarqueeText';
import { ArtistLinks, registerKnownArtistRefs, slugifyArtistName } from './ArtistLinks';
import { ProfileDrawer, ProfileDrawerRoute } from './ProfileDrawer';
import { DuoChip } from './DuoChip';
import { DuoReactionsOverlay } from './DuoReactionsOverlay';
import { useDuoSession } from '../hooks/useDuoSession';
const DuoSheetModal = React.lazy(() =>
  import('./DuoSheetModal').then((m) => ({ default: m.DuoSheetModal }))
);
const AdminDuoSection = React.lazy(() =>
  import('./AdminDuoSection').then((m) => ({ default: m.AdminDuoSection }))
);
const AdminCacheStatsCard = React.lazy(() =>
  import('./AdminCacheStatsCard').then((m) => ({ default: m.AdminCacheStatsCard }))
);
const ProfileViewsSuite = React.lazy(() =>
  import('./ProfileViews').then((m) => ({ default: m.ProfileViewsSuite }))
);

const formatCompactCount = (val?: string | number): string => {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString('en-US');
};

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

const HOME_FEED_CACHE_PREFIX = 'tm_home_feed_cache_v1_';

interface CachedHomeFeed {
  apiTracks?: Track[];
  topAlbums?: CatalogAlbum[];
  followedArtistsTracks?: Track[];
  madeForYouTracks?: Track[];
  provider?: string;
  updatedAt: number;
}

function readCachedHomeFeed(tag: string = 'all'): CachedHomeFeed | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${HOME_FEED_CACHE_PREFIX}${tag}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedHomeFeed;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedHomeFeed(tag: string, patch: Partial<CachedHomeFeed>): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const prev = readCachedHomeFeed(tag) || { updatedAt: now };
  const next: CachedHomeFeed = {
    ...prev,
    ...patch,
    updatedAt: now,
  };
  const serialized = JSON.stringify(next);
  try {
    // Keep lightweight 'all' summary in localStorage for synchronous 0ms first paint;
    // store full multi-vibe feeds in async IndexedDB (no 5MB origin cap).
    if (tag === 'all' || serialized.length <= 60 * 1024) {
      localStorage.setItem(`${HOME_FEED_CACHE_PREFIX}${tag}`, serialized);
    }
  } catch {
    // Ignore storage quota errors
  }
  void idbSet({
    key: `tm_home_feed_idb_v1:${tag}`,
    value: next,
    createdAt: now,
    expiresAt: now + 12 * 60 * 60 * 1000,
    staleUntil: now + 7 * 24 * 60 * 60 * 1000,
    tags: ['home-feed', `home-feed:${tag}`],
    endpoint: 'home-feed',
    size: estimateUtf8Bytes(serialized),
    lastAccessedAt: now,
  });
}

interface MusicPageProps {
  currentTrackId?: string;
  activeTrack?: Track;
  upcomingQueue?: Track[];
  isPlaying: boolean;
  isNowPlayingOpen?: boolean;
  isAuthModalOpen?: boolean;
  user?: SupabaseUser | null;
  menuAction?: {
    type:
      | 'profile'
      | 'stats'
      | 'recents'
      | 'updates'
      | 'settings'
      | 'liked'
      | 'admin'
      | 'tools'
      | 'taste'
      | 'moods';
    nonce: number;
  } | null;
  onTabChange?: (tab: 'moods' | 'music') => void;
  onMobileHeaderHiddenChange?: (hidden: boolean) => void;
  isProfileDrawerOpen?: boolean;
  onProfileDrawerOpenChange?: (open: boolean) => void;
  onOpenAuth?: (mode?: 'signin' | 'signup', forceForm?: boolean) => void;
  onOpenNowPlaying?: () => void;
  onRequireAuth?: (msg?: string, mode?: 'signin' | 'signup') => void;
  onPlayQueue: (
    tracks: Track[],
    index: number,
    label: string,
    options?: { artistScope?: string }
  ) => void;
}

export const MusicPage: React.FC<MusicPageProps> = ({
  currentTrackId,
  activeTrack,
  upcomingQueue = [],
  isPlaying,
  isNowPlayingOpen = false,
  isAuthModalOpen = false,
  user,
  menuAction,
  onTabChange,
  onMobileHeaderHiddenChange,
  isProfileDrawerOpen,
  onProfileDrawerOpenChange,
  onOpenAuth,
  onOpenNowPlaying,
  onRequireAuth,
  onPlayQueue,
}) => {
  const networkStatus = useNetworkStatus();
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [selectedVibe, setSelectedVibe] = useState('all');

  const [apiTracks, setApiTracks] = useState<Track[]>(
    () => readCachedHomeFeed('all')?.apiTracks || []
  );
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [provider, setProvider] = useState(
    () => readCachedHomeFeed('all')?.provider || 'freetouse'
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !(readCachedHomeFeed('all')?.apiTracks?.length)
  );
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFeedRefreshing, setIsFeedRefreshing] = useState(false);

  const [popularLimit, setPopularLimit] = useState(8);
  const [recentLimit, setRecentLimit] = useState(8);

  const [topAlbums, setTopAlbums] = useState<CatalogAlbum[]>(
    () => readCachedHomeFeed('all')?.topAlbums || []
  );
  const [topArtists, setTopArtists] = useState<CatalogArtist[]>([]);
  const [likedArtists, setLikedArtists] = useState<CatalogArtist[]>(() => readLocalFollowedArtists());
  const [userPreferences, setUserPreferences] = useState<UserPreferences>(() => readLocalPreferences());
  const [tasteLoadedForUserId, setTasteLoadedForUserId] = useState<string | null>(null);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [onboardingMode, setOnboardingMode] = useState<'onboarding' | 'edit'>('onboarding');
  const [followedArtistsTracks, setFollowedArtistsTracks] = useState<Track[]>(
    () => readCachedHomeFeed('all')?.followedArtistsTracks || []
  );
  const [madeForYouTracks, setMadeForYouTracks] = useState<Track[]>(
    () => readCachedHomeFeed('all')?.madeForYouTracks || []
  );
  const [personalizedLoading, setPersonalizedLoading] = useState(false);
  const onboardingDismissedSessionRef = React.useRef<string | null>(null);
  const [artistSearchQuery, setArtistSearchQuery] = useState('');
  const [artistSearchResults, setArtistSearchResults] = useState<CatalogArtist[]>([]);
  const [artistSearching, setArtistSearching] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<ArtistProfileData | null>(null);
  const [artistVisibleCount, setArtistVisibleCount] = useState(10);
  const [artistLoadingMore, setArtistLoadingMore] = useState(false);
  const [artistHasMore, setArtistHasMore] = useState(true);
  const artistSearchPageRef = React.useRef(1);
  const [artistScrollTop, setArtistScrollTop] = useState(0);
  const [discographyFilter, setDiscographyFilter] = useState<'popular' | 'albums' | 'singles'>('popular');
  const [showAllDiscography, setShowAllDiscography] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showArtistMoreMenu, setShowArtistMoreMenu] = useState(false);
  const [artistIsShuffled, setArtistIsShuffled] = useState(false);
  const detailScrollRef = React.useRef<HTMLDivElement | null>(null);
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
  const [searchArtists, setSearchArtists] = useState<SearchArtistItem[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<CatalogAlbum[]>([]);
  const [searchPlaylists, setSearchPlaylists] = useState<CatalogPlaylist[]>([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [isMobileSearchFocused, setIsMobileSearchFocused] = useState(false);
  const [searchFilter, setSearchFilter] = useState<'all' | 'songs' | 'albums' | 'artists' | 'playlists'>('all');
  const [dropdownActiveIdx, setDropdownActiveIdx] = useState(-1);
  const searchContainerRef = React.useRef<HTMLFormElement | null>(null);
  const searchAbortRef = React.useRef<AbortController | null>(null);
  const [recentSearchItems, setRecentSearchItems] = useState<RecentSearchEntry[]>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_recent_searches_v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacyRaw = localStorage.getItem('travel_moods_search_history');
      const legacy: string[] = legacyRaw ? JSON.parse(legacyRaw) : [];
      return Array.isArray(legacy)
        ? legacy.slice(0, 6).map((term) => ({
            id: `query::${term.toLowerCase()}`,
            type: 'query' as const,
            title: term,
            subtitle: 'Recent search',
            query: term,
          }))
        : [];
    } catch {
      return [];
    }
  });

  const saveRecentSearchItem = useCallback((entry: RecentSearchEntry) => {
    setRecentSearchItems((prev) => {
      const next = [entry, ...prev.filter((x) => x.id !== entry.id)].slice(0, 12);
      try {
        localStorage.setItem('travel_moods_recent_searches_v2', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const removeRecentSearchItem = useCallback((id: string) => {
    setRecentSearchItems((prev) => {
      const next = prev.filter((x) => x.id !== id);
      try {
        localStorage.setItem('travel_moods_recent_searches_v2', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const clearAllRecentSearches = useCallback(() => {
    setRecentSearchItems([]);
    setSearchHistory([]);
    try {
      localStorage.removeItem('travel_moods_recent_searches_v2');
      localStorage.removeItem('travel_moods_search_history');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const handleGlobalShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        const el = document.getElementById('tm-search-input') as HTMLInputElement | null;
        if (el) {
          el.focus();
          el.select();
          setShowSearchDropdown(true);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, []);

  useEffect(() => {
    if (!showSearchDropdown) return;
    const handleOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSearchDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showSearchDropdown]);
  const [likedSongs, setLikedSongs] = useState<Track[]>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_liked_songs');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [playedHistory, setPlayedHistory] = useState<Array<Track & { playedAt?: string }>>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_recent_played');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [playCounts, setPlayCounts] = useState<
    Record<string, { track: Track; count: number; lastAt: number }>
  >(() => {
    try {
      const raw = localStorage.getItem('travel_moods_play_counts');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [feedbackTick, setFeedbackTick] = useState(0);

  useEffect(() => {
    const onFeedback = () => setFeedbackTick((v) => v + 1);
    window.addEventListener('travel-moods-feedback-updated', onFeedback);
    return () => window.removeEventListener('travel-moods-feedback-updated', onFeedback);
  }, []);

  useEffect(() => {
    if (!activeTrack || activeTrack.id === 'placeholder') return;
    const key = activeTrack.track_id || activeTrack.id;
    const now = Date.now();
    setPlayedHistory((prev) => {
      const filtered = prev.filter((t) => (t.track_id || t.id) !== key);
      const next = [{ ...activeTrack, playedAt: new Date(now).toISOString() }, ...filtered].slice(0, 50);
      try {
        localStorage.setItem('travel_moods_recent_played', JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    setPlayCounts((prev) => {
      const existing = prev[key];
      const nextEntry = {
        track: activeTrack,
        count: (existing?.count || 0) + 1,
        lastAt: now,
      };
      const merged: Record<string, { track: Track; count: number; lastAt: number }> = {
        ...prev,
        [key]: nextEntry,
      };
      const entries = Object.entries(merged) as Array<
        [string, { track: Track; count: number; lastAt: number }]
      >;
      entries.sort((a, b) => b[1].lastAt - a[1].lastAt);
      const pruned = Object.fromEntries(entries.slice(0, 80));
      try {
        localStorage.setItem('travel_moods_play_counts', JSON.stringify(pruned));
      } catch {
        // Ignore
      }
      return pruned;
    });
  }, [activeTrack?.id, activeTrack?.track_id]);

  useEffect(() => {
    const syncLikes = () => {
      try {
        const raw = localStorage.getItem('travel_moods_liked_songs');
        setLikedSongs(raw ? JSON.parse(raw) : []);
      } catch {
        // Ignore
      }
    };
    const syncPlaylists = (e: Event) => {
      try {
        const raw = localStorage.getItem('travel_moods_custom_playlists');
        if (raw) setCustomPlaylists(JSON.parse(raw));
      } catch {
        // Ignore
      }
      const openPlaylistId = (e as CustomEvent<{ openPlaylistId?: string }>)?.detail?.openPlaylistId;
      if (openPlaylistId) {
        setSelectedArtist(null);
        setSelectedCollection(null);
        setSharedPlaylistView(null);
        setShowLikedView(false);
        setShowProfileView(false);
        setShowAdminUsersView(false);
        setExpandedShelf(null);
        setActivePlaylistId(openPlaylistId);
      }
    };
    window.addEventListener('travel-moods-likes-updated', syncLikes);
    window.addEventListener('travel-moods-playlists-updated', syncPlaylists);
    const syncRecents = () => {
      try {
        const raw = localStorage.getItem('travel_moods_recent_played');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setPlayedHistory(parsed);
        }
      } catch {
        // Ignore
      }
    };
    window.addEventListener('travel-moods-recents-updated', syncRecents);
    return () => {
      window.removeEventListener('travel-moods-likes-updated', syncLikes);
      window.removeEventListener('travel-moods-playlists-updated', syncPlaylists);
      window.removeEventListener('travel-moods-recents-updated', syncRecents);
    };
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
  const [pressedNavTab, setPressedNavTab] = useState<
    'home' | 'search' | 'library' | 'unlimited' | 'create' | null
  >(null);
  const navTapTimerRef = React.useRef<number | null>(null);
  const triggerNavTapGlow = useCallback(
    (tab: 'home' | 'search' | 'library' | 'unlimited' | 'create') => {
      if (navTapTimerRef.current) {
        window.clearTimeout(navTapTimerRef.current);
      }
      setPressedNavTab(tab);
      navTapTimerRef.current = window.setTimeout(() => {
        setPressedNavTab(null);
        navTapTimerRef.current = null;
      }, 180);
    },
    []
  );
  useEffect(() => {
    return () => {
      if (navTapTimerRef.current) {
        window.clearTimeout(navTapTimerRef.current);
      }
    };
  }, []);
  const [showToolsView, setShowToolsView] = useState(false);
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(null);
  const [dataSaverActive, setDataSaverActive] = useState<boolean>(false);
  const [apkUpdateInfo, setApkUpdateInfo] = useState<{
    checking: boolean;
    publishedAt?: string;
    sizeMb?: string;
    downloadUrl?: string;
    updateAvailable?: boolean;
    installedLabel?: string;
    remoteLabel?: string;
    requiresReinstall?: boolean;
    installProgress?: number | null;
    statusMessage?: string;
    error?: string;
  }>({ checking: false });
  const [otaUpdateInfo, setOtaUpdateInfo] = useState<{
    checking: boolean;
    progress?: number | null;
    status?: string;
    currentBundleId?: string;
    readyBundleId?: string;
    message?: string;
  }>({ checking: false });
  const [installedAppMeta, setInstalledAppMeta] = useState<InstalledAppInfo | null>(null);
  const [diagNativeState, setDiagNativeState] = useState<NativeQueuePlaybackState | null>(null);
  const [diagCacheStats, setDiagCacheStats] = useState<ReturnType<typeof getClientCacheStats> | null>(null);
  const [diagReport, setDiagReport] = useState<CacheVerifyReport | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);

  const refreshDiagnosticsPanel = useCallback(async () => {
    setDiagCacheStats(getClientCacheStats());
    if (isNativeQueueAvailable()) {
      const st = await getNativeQueueState().catch(() => null);
      if (st) setDiagNativeState(st);
    }
  }, []);

  useEffect(() => {
    if (!showToolsView) return;
    getCurrentWebBundleMeta().then((meta) => {
      setOtaUpdateInfo((prev) => ({ ...prev, currentBundleId: meta.activeBundleId }));
    });
    if (isAndroidNativeApp()) {
      getInstalledAppInfo().then((info) => {
        if (info) setInstalledAppMeta(info);
      });
    }
    void refreshDiagnosticsPanel();
  }, [showToolsView, refreshDiagnosticsPanel]);
  const [webCacheEstimateMb, setWebCacheEstimateMb] = useState<string | null>(null);
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [showNamePrompt, setShowNamePrompt] = useState(false);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showNotificationsPopover, setShowNotificationsPopover] = useState(false);
  const [isDesktopRightViewport, setIsDesktopRightViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const [isXlViewport, setIsXlViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1280px)').matches : true
  );
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('travel_moods_left_width_v2'));
      return Number.isFinite(v) && v >= 240 && v <= 420 ? v : 300;
    } catch {
      return 300;
    }
  });
  const [libraryExpanded, setLibraryExpanded] = useState(false);
  const effectiveLeftSidebarWidth = sidebarCollapsed
    ? 72
    : libraryExpanded
    ? 460
    : leftSidebarWidth;
  const [rightSidebarWidth, setRightSidebarWidth] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem('travel_moods_right_width');
      if (!raw) return null;
      const v = Number(raw);
      return Number.isFinite(v) && v >= 240 && v <= 420 ? v : null;
    } catch {
      return null;
    }
  });
  const effectiveRightSidebarWidth = rightSidebarWidth ?? 280;
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);

  const startPanelResize = useCallback((side: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault();
    setResizingSide(side);
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const onMove = (ev: MouseEvent) => {
      if (side === 'left') {
        const raw = ev.clientX - 8;
        if (raw < 130) {
          setSidebarCollapsed(true);
          setLibraryExpanded(false);
        } else {
          setSidebarCollapsed(false);
          setLibraryExpanded(false);
          const clamped = Math.max(240, Math.min(420, raw));
          setLeftSidebarWidth(clamped);
          try {
            localStorage.setItem('travel_moods_left_width_v2', String(clamped));
          } catch {
            // Ignore
          }
        }
      } else {
        const raw = window.innerWidth - ev.clientX - 8;
        const clamped = Math.max(240, Math.min(420, raw));
        setRightSidebarWidth(clamped);
        try {
          localStorage.setItem('travel_moods_right_width', String(clamped));
        } catch {
          // Ignore
        }
      }
    };

    const onUp = () => {
      setResizingSide(null);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);
  const [libraryFilter, setLibraryFilter] = useState<
    'all' | 'playlists' | 'artists' | 'albums' | 'downloaded'
  >('all');
  const [librarySortBy, setLibrarySortBy] = useState<
    'recents' | 'recently_added' | 'alphabetical' | 'creator'
  >('recents');
  const [libraryViewMode, setLibraryViewMode] = useState<
    'compact-list' | 'list' | 'compact-grid' | 'grid'
  >('list');
  const [showLibrarySortSheet, setShowLibrarySortSheet] = useState(false);
  const [showDesktopSortMenu, setShowDesktopSortMenu] = useState(false);
  const desktopSortMenuRef = React.useRef<HTMLDivElement | null>(null);
  const desktopLibSearchInputRef = React.useRef<HTMLInputElement | null>(null);
  const [librarySearchOpen, setLibrarySearchOpen] = useState(false);
  const [librarySearchText, setLibrarySearchText] = useState('');

  useEffect(() => {
    if (!showDesktopSortMenu) return;
    const onDocDown = (e: MouseEvent) => {
      if (desktopSortMenuRef.current && !desktopSortMenuRef.current.contains(e.target as Node)) {
        setShowDesktopSortMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDesktopSortMenu(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showDesktopSortMenu]);
  const [showLikedView, setShowLikedView] = useState(false);
  const [showDownloadedView, setShowDownloadedView] = useState(false);
  const [offlineTracks, setOfflineTracks] = useState<NativeOfflineTrackItem[]>(() =>
    readCachedOfflineTracks()
  );
  const [romanizeLyrics, setRomanizeLyrics] = useState<boolean>(() => {
    try {
      return localStorage.getItem('travel_moods_romanize_lyrics') === 'true';
    } catch {
      return false;
    }
  });
  const npvScrollRef = React.useRef<HTMLElement | null>(null);
  const fsActiveLyricRef = React.useRef<HTMLButtonElement | null>(null);
  const [npvScrolled, setNpvScrolled] = useState(false);
  const [inlineLyricsExpanded, setInlineLyricsExpanded] = useState(false);
  const [showFullScreenLyrics, setShowFullScreenLyrics] = useState(false);
  const [showFullScreenQueue, setShowFullScreenQueue] = useState(false);

  useEffect(() => {
    setNpvScrolled(false);
    if (npvScrollRef.current) {
      npvScrollRef.current.scrollTop = 0;
    }
  }, [activeTrack?.id]);

  useEffect(() => {
    if (!showFullScreenLyrics) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowFullScreenLyrics(false);
        setShowFullScreenQueue(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showFullScreenLyrics]);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importPlaylistName, setImportPlaylistName] = useState('');
  const [importRawText, setImportRawText] = useState('');
  const [importingPlaylist, setImportingPlaylist] = useState(false);
  const [importStatusMsg, setImportStatusMsg] = useState<string | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfileData | null>(null);
  const [publicProfileLoading, setPublicProfileLoading] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState<string | null>(null);
  const [followedHandles, setFollowedHandles] = useState<Array<{ userId: string; username: string }>>([]);
  const [friendsFeed, setFriendsFeed] = useState<FriendFeedItem[]>([]);
  const [friendLookupInput, setFriendLookupInput] = useState('');
  const [showSocialSql, setShowSocialSql] = useState(false);
  const [showProfileView, setShowProfileView] = useState(false);
  const [profileSubView, setProfileSubView] = useState<'stats' | 'updates' | 'settings' | null>(null);
  const [isProfileClosing, setIsProfileClosing] = useState(false);
  const profileCloseTimerRef = React.useRef<number | null>(null);
  const [isExpandedShelfClosing, setIsExpandedShelfClosing] = useState(false);
  const expandedCloseTimerRef = React.useRef<number | null>(null);
  const [localProfileDrawerOpen, setLocalProfileDrawerOpen] = useState(false);
  const showProfileDrawer =
    typeof isProfileDrawerOpen === 'boolean' ? isProfileDrawerOpen : localProfileDrawerOpen;
  const setShowProfileDrawer = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showProfileDrawer) : next;
      if (onProfileDrawerOpenChange) {
        onProfileDrawerOpenChange(resolved);
      } else {
        setLocalProfileDrawerOpen(resolved);
      }
    },
    [onProfileDrawerOpenChange, showProfileDrawer]
  );
  const [profileDisplayName, setProfileDisplayName] = useState<string>(
    () => user?.user_metadata?.full_name || ''
  );
  const [showAdminUsersView, setShowAdminUsersView] = useState(false);
  const [adminUsers, setAdminUsers] = useState<AdminUserStatusItem[]>([]);
  const [adminUsersLoading, setAdminUsersLoading] = useState(false);
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const [adminFilter, setAdminFilter] = useState<'all' | 'live' | 'active'>('all');
  const [selectedAdminUserId, setSelectedAdminUserId] = useState<string | null>(null);
  const [adminNeedsSql, setAdminNeedsSql] = useState(false);
  const [adminErrorDetail, setAdminErrorDetail] = useState<string | null>(null);
  const [adminSqlCopied, setAdminSqlCopied] = useState(false);
  const [expandedShelf, setExpandedShelf] = useState<
    'popular' | 'albums' | 'artists' | 'recent' | 'recommended' | 'liked-albums' | null
  >(null);
  const [hoveredQuickPickAmbient, setHoveredQuickPickAmbient] = useState<string | null>(null);
  const [quickPickPalettes, setQuickPickPalettes] = useState<Record<string, string>>({});
  const [showEditPlaylistModal, setShowEditPlaylistModal] = useState(false);
  const [editPlName, setEditPlName] = useState('');
  const [editPlDesc, setEditPlDesc] = useState('');
  const [editPlCover, setEditPlCover] = useState('');
  const [editPlPrivate, setEditPlPrivate] = useState(false);
  const [showAddToPlaylist, setShowAddToPlaylist] = useState(false);
  const [addSearchQuery, setAddSearchQuery] = useState('');
  const [addSearchResults, setAddSearchResults] = useState<Track[]>([]);
  const [isAddSearching, setIsAddSearching] = useState(false);
  const [addRecLimit, setAddRecLimit] = useState(8);
  const [extraRecSongs, setExtraRecSongs] = useState<Track[]>([]);
  const [loadingMoreRecs, setLoadingMoreRecs] = useState(false);
  const RIGHT_PANEL_SEEN_KEY = 'travel_moods_right_panel_seen';
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(RIGHT_PANEL_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const userClosedRightSidebarRef = React.useRef(false);
  const prevIsPlayingForRightRef = React.useRef(isPlaying);
  const prevTrackIdForRightRef = React.useRef<string | undefined>(undefined);

  const openRightSidebar = useCallback(() => {
    userClosedRightSidebarRef.current = false;
    setRightSidebarCollapsed(false);
    try {
      localStorage.setItem(RIGHT_PANEL_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    const validTrack = Boolean(activeTrack?.id && activeTrack.id !== 'placeholder');
    const startedPlaying = !prevIsPlayingForRightRef.current && isPlaying;
    const switchedTrackWhilePlaying =
      isPlaying && validTrack && prevTrackIdForRightRef.current !== activeTrack?.id;
    const restoredTrackOnOpen =
      validTrack &&
      prevTrackIdForRightRef.current !== activeTrack?.id &&
      !userClosedRightSidebarRef.current;

    prevIsPlayingForRightRef.current = isPlaying;
    prevTrackIdForRightRef.current = activeTrack?.id;

    if (startedPlaying || switchedTrackWhilePlaying || restoredTrackOnOpen) {
      openRightSidebar();
    }
  }, [isPlaying, activeTrack?.id, openRightSidebar]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqLg = window.matchMedia('(min-width: 1024px)');
    const mqXl = window.matchMedia('(min-width: 1280px)');
    const onChange = () => {
      setIsDesktopRightViewport(mqLg.matches);
      setIsXlViewport(mqXl.matches);
    };
    onChange();
    mqLg.addEventListener?.('change', onChange);
    mqXl.addEventListener?.('change', onChange);
    return () => {
      mqLg.removeEventListener?.('change', onChange);
      mqXl.removeEventListener?.('change', onChange);
    };
  }, []);

  const [cookieNoticeDismissed, setCookieNoticeDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tm_cookie_notice_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [legalModalTab, setLegalModalTab] = useState<'partners' | 'cookies' | null>(null);
  const [analyticsStorageEnabled, setAnalyticsStorageEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tm_pref_analytics_storage') !== '0';
    } catch {
      return true;
    }
  });
  const [personalizationStorageEnabled, setPersonalizationStorageEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tm_pref_personalization_storage') !== '0';
    } catch {
      return true;
    }
  });

  const dismissCookieBanner = useCallback(() => {
    setCookieNoticeDismissed(true);
    try {
      localStorage.setItem('tm_cookie_notice_dismissed', '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const rightCoverPalette = useCoverPalette(
    activeTrack?.id && activeTrack.id !== 'placeholder' ? activeTrack.coverUrl : undefined,
    activeTrack ? `${activeTrack.title || ''}-${activeTrack.artist || ''}` : 'travel-moods'
  );
  const artistCoverPalette = useCoverPalette(
    selectedArtist?.coverUrl || selectedCollection?.coverUrl || undefined,
    selectedArtist?.name || selectedCollection?.name || 'artist-view'
  );

  const hasActiveTrack = Boolean(activeTrack && activeTrack.id !== 'placeholder');
  const showCookieBanner = !isNativeCapacitor() && !cookieNoticeDismissed;
  const showLoggedOutPreview = !user && !hasActiveTrack && !showCookieBanner;
  const hasBottomBanner = showCookieBanner || showLoggedOutPreview;
  const desktopOverlayPosClass = `${
    rightSidebarCollapsed
      ? 'lg:right-[var(--tm-right,44px)]'
      : 'lg:right-[var(--tm-right,348px)]'
  } ${
    hasActiveTrack && showCookieBanner
      ? 'lg:bottom-[142px]'
      : hasActiveTrack
      ? 'lg:bottom-[72px]'
      : hasBottomBanner
      ? 'lg:bottom-[76px]'
      : 'lg:bottom-2'
  }`;

  useEffect(() => {
    const leftPx = effectiveLeftSidebarWidth + 16;
    const rightPx = showAddToPlaylist
      ? 296
      : !rightSidebarCollapsed && (hasActiveTrack || isDesktopRightViewport)
      ? effectiveRightSidebarWidth + 16
      : 44;
    document.documentElement.style.setProperty('--tm-left', `${leftPx}px`);
    document.documentElement.style.setProperty('--tm-right', `${rightPx}px`);
  }, [
    effectiveLeftSidebarWidth,
    rightSidebarCollapsed,
    effectiveRightSidebarWidth,
    showAddToPlaylist,
    hasActiveTrack,
    isDesktopRightViewport,
  ]);
  const [savingPlaylistDetails, setSavingPlaylistDetails] = useState(false);
  const [openTrackMenuId, setOpenTrackMenuId] = useState<string | null>(null);
  const [openNpvMenu, setOpenNpvMenu] = useState<string | null>(null);
  useEffect(() => {
    if (!openTrackMenuId && !showArtistMoreMenu && !showAboutModal) return;
    const close = () => {
      setOpenTrackMenuId(null);
      setShowArtistMoreMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        setShowAboutModal(false);
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openTrackMenuId, showArtistMoreMenu, showAboutModal]);
  useEffect(() => {
    if (!openNpvMenu) return;
    const close = () => setOpenNpvMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openNpvMenu]);
  const [rightLyricsLines, setRightLyricsLines] = useState<string[]>([]);
  const [rightSyncedLyrics, setRightSyncedLyrics] = useState<Array<{ time: number; text: string }>>([]);
  const [playbackTime, setPlaybackTime] = useState<number>(0);
  const fsLastScrolledIdxRef = React.useRef(-2);
  useEffect(() => {
    if (!showFullScreenLyrics) {
      fsLastScrolledIdxRef.current = -2;
      return;
    }
    let activeIdx = -1;
    for (let idx = 0; idx < rightSyncedLyrics.length; idx++) {
      if (rightSyncedLyrics[idx].time <= playbackTime + 0.35) {
        activeIdx = idx;
      } else {
        break;
      }
    }
    if (fsLastScrolledIdxRef.current !== activeIdx && fsActiveLyricRef.current) {
      fsLastScrolledIdxRef.current = activeIdx;
      fsActiveLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [showFullScreenLyrics, playbackTime, rightSyncedLyrics]);
  const [username, setUsername] = useState<string>(() => getDisplayUsername(user));
  const [showDuoSheet, setShowDuoSheet] = useState(false);
  const openDuoSheetStable = useCallback(() => setShowDuoSheet(true), []);
  const duo = useDuoSession({
    user,
    displayName: profileDisplayName || username || 'Listener',
    activeTrack,
    isSheetOpen: showDuoSheet,
    onOpenSheet: openDuoSheetStable,
    onRequireAuth: (msg) => onRequireAuth?.(msg, 'signin'),
  });
  const [sharedPlaylistView, setSharedPlaylistView] = useState<{
    name: string;
    by: string;
    tracks: Track[];
    loading: boolean;
  } | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mobileChipsScrollRef = React.useRef<HTMLDivElement | null>(null);
  const mobileChipsHintPlayedRef = React.useRef(false);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const desktopSearchInputRef = React.useRef<HTMLInputElement | null>(null);
  const searchSeqRef = React.useRef(0);
  const skipNextUrlPushRef = React.useRef(false);
  const routeReadyRef = React.useRef(false);

  // Sync browser URL bar with current Spotify-style view (/playlist/:id, /collection/tracks, /album/:id, /artist/:id, /recents, /search/:q, /music)
  useEffect(() => {
    if (typeof window === 'undefined' || !routeReadyRef.current) return;
    if (
      window.location.search.includes('song=') ||
      window.location.search.includes('playlist=') ||
      window.location.search.includes('code=') ||
      window.location.search.includes('error=') ||
      window.location.search.includes('error_code=') ||
      window.location.hash.includes('access_token=')
    ) {
      return;
    }
    if (window.location.pathname.toLowerCase().startsWith('/moods')) {
      return;
    }

    let targetPath = '/music';
    if (activePlaylistId) {
      targetPath = `/playlist/${encodeURIComponent(activePlaylistId)}`;
    } else if (showLikedView) {
      targetPath = '/collection/tracks';
    } else if (showDownloadedView) {
      targetPath = '/collection/downloaded';
    } else if (publicProfile) {
      targetPath = `/@${encodeURIComponent(publicProfile.username)}`;
    } else if (selectedCollection) {
      targetPath = `/album/${encodeURIComponent(selectedCollection.id)}`;
    } else if (selectedArtist) {
      targetPath = `/artist/${encodeURIComponent(selectedArtist.id)}`;
    } else if (expandedShelf === 'recent') {
      targetPath = '/profile/recents';
    } else if (profileSubView === 'stats') {
      targetPath = '/profile/stats';
    } else if (profileSubView === 'updates') {
      targetPath = '/profile/updates';
    } else if (profileSubView === 'settings') {
      targetPath = '/profile/settings';
    } else if (showProfileView) {
      targetPath = '/profile';
    } else if (showToolsView) {
      targetPath = '/tools';
    } else if (showAdminUsersView) {
      targetPath = '/admin/users';
    } else if (activeQuery) {
      targetPath = `/search/${encodeURIComponent(activeQuery)}`;
    } else if (bottomNav === 'search') {
      targetPath = '/search';
    } else if (bottomNav === 'library') {
      targetPath = '/collection';
    }

    if (skipNextUrlPushRef.current) {
      skipNextUrlPushRef.current = false;
      return;
    }

    if (!isNativeCapacitor() && window.location.pathname !== targetPath) {
      window.history.pushState({ tmMusicRoute: true }, '', targetPath);
    }
  }, [
    activePlaylistId,
    showLikedView,
    showDownloadedView,
    publicProfile?.username,
    selectedCollection?.id,
    selectedArtist?.id,
    expandedShelf,
    showProfileView,
    profileSubView,
    showToolsView,
    showAdminUsersView,
    activeQuery,
    bottomNav,
  ]);

  // Handle initial deep route & browser Back/Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyRouteFromLocation = (isPopState: boolean) => {
      const path = window.location.pathname;
      const lower = path.toLowerCase();
      if (lower.startsWith('/moods')) return;
      if (isPopState) {
        skipNextUrlPushRef.current = true;
      }

      if (lower.startsWith('/playlist/')) {
        const rawId = decodeURIComponent(path.slice('/playlist/'.length)).split('/')[0];
        if (rawId) {
          setShowLikedView(false);
          setSelectedArtist(null);
          setSelectedCollection(null);
          setExpandedShelf(null);
          setShowProfileView(false);
          setProfileSubView(null);
          setActivePlaylistId(rawId);
        }
      } else if (lower === '/collection/tracks') {
        setActivePlaylistId(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setShowProfileView(false);
        setProfileSubView(null);
        setShowLikedView(true);
      } else if (lower === '/collection/downloaded') {
        setActivePlaylistId(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowLikedView(false);
        setPublicProfile(null);
        setShowProfileView(false);
        setProfileSubView(null);
        setShowDownloadedView(true);
      } else if (lower.startsWith('/@')) {
        const handle = decodeURIComponent(path.slice(2)).split('/')[0];
        if (handle) {
          setActivePlaylistId(null);
          setShowLikedView(false);
          setShowDownloadedView(false);
          setSelectedArtist(null);
          setSelectedCollection(null);
          setExpandedShelf(null);
          setShowProfileView(false);
          setProfileSubView(null);
          setPublicProfileLoading(true);
          fetchPublicProfileByUsername(handle)
            .then((data) => {
              setPublicProfile(data);
              setPublicProfileError(data ? null : `Profile @${handle} not found.`);
            })
            .catch(() => setPublicProfileError(`Could not load @${handle}.`))
            .finally(() => setPublicProfileLoading(false));
        }
      } else if (lower === '/recents' || lower === '/profile/recents') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setShowProfileView(false);
        setProfileSubView(null);
        setExpandedShelf('recent');
      } else if (lower === '/profile/stats') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowProfileView(false);
        setProfileSubView('stats');
      } else if (lower === '/profile/updates') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowProfileView(false);
        setProfileSubView('updates');
      } else if (lower === '/profile/settings') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowProfileView(false);
        setProfileSubView('settings');
      } else if (lower === '/profile') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setProfileSubView(null);
        setShowProfileView(true);
      } else if (lower.startsWith('/album/')) {
        const albId = decodeURIComponent(path.slice('/album/'.length)).split('/')[0];
        if (albId) openAlbumDetails(albId);
      } else if (lower.startsWith('/artist/')) {
        const artId = decodeURIComponent(path.slice('/artist/'.length)).split('/')[0];
        if (artId) openArtistProfile(artId);
      } else if (lower.startsWith('/search/')) {
        const q = decodeURIComponent(path.slice('/search/'.length));
        if (q) {
          setSearchInput(q);
          setActiveQuery(q);
          runSearch(q, false);
        }
      } else if (lower === '/search') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowProfileView(false);
        setProfileSubView(null);
        setShowAdminUsersView(false);
        setSearchInput('');
        setActiveQuery('');
        setSearchResults(null);
        setBottomNav('search');
      } else if (lower === '/collection') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowProfileView(false);
        setProfileSubView(null);
        setShowAdminUsersView(false);
        setBottomNav('library');
      } else if (lower === '/tools' || lower === '/premium') {
        setActivePlaylistId(null);
        setShowLikedView(false);
        setShowDownloadedView(false);
        setPublicProfile(null);
        setSelectedArtist(null);
        setSelectedCollection(null);
        setExpandedShelf(null);
        setShowProfileView(false);
        setProfileSubView(null);
        setShowAdminUsersView(false);
        setShowToolsView(true);
      } else if (lower === '/music' || lower === '/') {
        if (isPopState) {
          setActivePlaylistId(null);
          setShowLikedView(false);
          setShowDownloadedView(false);
          setPublicProfile(null);
          setSelectedArtist(null);
          setSelectedCollection(null);
          setExpandedShelf(null);
          setShowProfileView(false);
          setProfileSubView(null);
          setShowAdminUsersView(false);
          setSearchInput('');
          setActiveQuery('');
          setSearchResults(null);
          setBottomNav('home');
        }
      }
    };

    applyRouteFromLocation(false);
    routeReadyRef.current = true;
    const onPop = () => applyRouteFromLocation(true);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!user) {
      setUsername('');
      setProfileDisplayName('');
      return;
    }
    setProfileDisplayName(user.user_metadata?.full_name || '');
    const cached = getDisplayUsername(user);
    if (cached) {
      setUsername(cached);
    } else {
      getOrCreateUsername(user).then((u) => setUsername(u));
    }
  }, [user]);

  useEffect(() => {
    const onProfileUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ fullName?: string; username?: string }>).detail;
      if (detail?.fullName) setProfileDisplayName(detail.fullName);
      if (detail?.username) setUsername(detail.username);
    };
    window.addEventListener('travel-moods-profile-updated', onProfileUpdated);
    return () => window.removeEventListener('travel-moods-profile-updated', onProfileUpdated);
  }, []);

  useEffect(() => {
    if (!showProfileDrawer || !user) return;
    getOrCreateUsername(user).then((u) => {
      if (u) setUsername(u);
    });
    fetchUserPlaylistsFromDb(user.id)
      .then((dbPlaylists) => {
        if (!Array.isArray(dbPlaylists) || dbPlaylists.length === 0) return;
        setCustomPlaylists((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const pl of dbPlaylists) byId.set(pl.id, pl);
          return Array.from(byId.values());
        });
      })
      .catch(() => {});
    void fetchUserPreferencesFromDb(user.id);
  }, [showProfileDrawer, user]);

  const loadAdminUsers = useCallback(async () => {
    if (!user || !isAdminEmail(user.email)) return;
    setAdminUsersLoading(true);
    try {
      const res = await fetchAdminUsersStatus(user);
      setAdminUsers(res.users);
      setAdminNeedsSql(res.needsActivityTableSql);
      setAdminErrorDetail(res.errorDetail || null);
    } finally {
      setAdminUsersLoading(false);
    }
  }, [user]);

  const clearSlideExitTimers = useCallback(() => {
    if (profileCloseTimerRef.current) {
      window.clearTimeout(profileCloseTimerRef.current);
      profileCloseTimerRef.current = null;
    }
    if (expandedCloseTimerRef.current) {
      window.clearTimeout(expandedCloseTimerRef.current);
      expandedCloseTimerRef.current = null;
    }
    setIsProfileClosing(false);
    setIsExpandedShelfClosing(false);
  }, []);

  useEffect(() => clearSlideExitTimers, [clearSlideExitTimers]);

  const closeProfileWithSlide = useCallback(() => {
    if (profileCloseTimerRef.current) {
      window.clearTimeout(profileCloseTimerRef.current);
    }
    setIsProfileClosing(true);
    profileCloseTimerRef.current = window.setTimeout(() => {
      setShowProfileView(false);
      setProfileSubView(null);
      setIsProfileClosing(false);
      profileCloseTimerRef.current = null;
    }, 220);
  }, []);

  const closeExpandedShelfWithSlide = useCallback(() => {
    if (expandedCloseTimerRef.current) {
      window.clearTimeout(expandedCloseTimerRef.current);
    }
    setIsExpandedShelfClosing(true);
    expandedCloseTimerRef.current = window.setTimeout(() => {
      setExpandedShelf(null);
      setIsExpandedShelfClosing(false);
      expandedCloseTimerRef.current = null;
    }, 220);
  }, []);

  const closeAllSubViews = useCallback(() => {
    clearSlideExitTimers();
    setActivePlaylistId(null);
    setSelectedArtist(null);
    setSelectedCollection(null);
    setShowAboutModal(false);
    setShowArtistMoreMenu(false);
    setSharedPlaylistView(null);
    setShowLikedView(false);
    setShowDownloadedView(false);
    setPublicProfile(null);
    setPublicProfileError(null);
    setPublicProfileLoading(false);
    setDetailLoading(false);
    setShowProfileView(false);
    setProfileSubView(null);
    setShowToolsView(false);
    setShowAdminUsersView(false);
    setExpandedShelf(null);
    setShowCreateSheet(false);
    setShowLibrarySortSheet(false);
    setShowDesktopSortMenu(false);
    setShowSearchDropdown(false);
  }, [clearSlideExitTimers]);

  useEffect(() => {
    if (!menuAction) return;
    closeAllSubViews();
    if (menuAction.type === 'profile') setShowProfileView(true);
    else if (menuAction.type === 'stats') setProfileSubView('stats');
    else if (menuAction.type === 'recents') setExpandedShelf('recent');
    else if (menuAction.type === 'updates') setProfileSubView('updates');
    else if (menuAction.type === 'settings') setProfileSubView('settings');
    else if (menuAction.type === 'liked') setShowLikedView(true);
    else if (menuAction.type === 'tools') setShowToolsView(true);
    else if (menuAction.type === 'taste') {
      setOnboardingMode('edit');
      setShowOnboardingModal(true);
    } else if (menuAction.type === 'admin' && isAdminEmail(user?.email)) {
      setShowAdminUsersView(true);
      loadAdminUsers();
    }
  }, [menuAction, user?.email, loadAdminUsers, closeAllSubViews]);

  useEffect(() => {
    if (!showToolsView) return;
    if (isNativeCapacitor()) {
      checkBatteryOptimizationIgnored().then(setBatteryUnrestricted).catch(() => {});
      checkDataSaverEnabled().then(setDataSaverActive).catch(() => {});
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          if (typeof est.usage === 'number') {
            setWebCacheEstimateMb((est.usage / (1024 * 1024)).toFixed(2));
          }
        })
        .catch(() => {});
    }
  }, [showToolsView]);

  useEffect(() => {
    const syncOffline = () => setOfflineTracks(readCachedOfflineTracks());
    const syncRom = () => {
      try {
        setRomanizeLyrics(localStorage.getItem('travel_moods_romanize_lyrics') === 'true');
      } catch {
        // Ignore
      }
    };
    window.addEventListener('travel-moods-offline-updated', syncOffline);
    window.addEventListener('travel-moods-romanize-updated', syncRom);
    if (isNativeQueueAvailable()) {
      getOfflineTracksNative().then((list) => setOfflineTracks(list));
    }
    return () => {
      window.removeEventListener('travel-moods-offline-updated', syncOffline);
      window.removeEventListener('travel-moods-romanize-updated', syncRom);
    };
  }, []);

  const refreshFriendsFeed = useCallback(async () => {
    const [follows, feed] = await Promise.all([
      getFollowedUserHandles(user?.id),
      fetchFriendsListeningFeed(user?.id),
    ]);
    setFollowedHandles(follows);
    setFriendsFeed(feed);
  }, [user?.id]);

  useEffect(() => {
    void refreshFriendsFeed();
  }, [refreshFriendsFeed]);

  const openPublicProfile = useCallback(async (handle: string) => {
    const clean = handle.replace(/^@/, '').trim();
    if (!clean) return;
    closeAllSubViews();
    setPublicProfileLoading(true);
    setPublicProfileError(null);
    try {
      const data = await fetchPublicProfileByUsername(clean);
      setPublicProfile(data);
      if (!data) setPublicProfileError(`Profile @${clean} not found.`);
    } catch {
      setPublicProfile(null);
      setPublicProfileError(`Could not load @${clean}.`);
    } finally {
      setPublicProfileLoading(false);
    }
  }, [closeAllSubViews]);

  const toggleFollowPublicUser = async (profile: PublicProfileData) => {
    if (!requireAuth('Please sign in to follow listeners.')) return;
    const isAlready = followedHandles.some(
      (f) => f.userId === profile.userId || f.username.toLowerCase() === profile.username.toLowerCase()
    );
    if (isAlready) {
      await unfollowUserInDb(user?.id, profile.userId, profile.username);
      setPublicProfile((p) =>
        p && p.userId === profile.userId
          ? { ...p, followersCount: Math.max(0, p.followersCount - 1) }
          : p
      );
    } else {
      await followUserInDb(user?.id, profile.userId, profile.username);
      setPublicProfile((p) =>
        p && p.userId === profile.userId ? { ...p, followersCount: p.followersCount + 1 } : p
      );
    }
    await refreshFriendsFeed();
  };

  const toggleRomanizeLyrics = () => {
    const next = !romanizeLyrics;
    setRomanizeLyrics(next);
    try {
      localStorage.setItem('travel_moods_romanize_lyrics', String(next));
      window.dispatchEvent(new CustomEvent('travel-moods-romanize-updated'));
    } catch {
      // Ignore
    }
  };

  // Deep-link Share Handler (?song=... or ?playlist=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const sharedSongId = params.get('song');
    const sharedTitle = params.get('title') || '';
    const sharedArtist = params.get('artist') || '';
    const sharedPlaylistName = params.get('playlist');
    const sharedBy = params.get('by') || 'traveler';
    const sharedIds = params.get('ids');
    const sharedTitles = params.get('q');

    if (sharedSongId || sharedTitle) {
      const query = [sharedTitle, sharedArtist].filter(Boolean).join(' ') || sharedSongId || '';
      searchMusicTracks(query, 8)
        .then((res) => {
          const match =
            res.tracks.find((t) => (t.track_id || t.id) === sharedSongId) || res.tracks[0];
          if (match) {
            onPlayQueue([match], 0, sharedBy ? `Shared by @${sharedBy}` : 'Shared Song');
          }
        })
        .catch(() => {})
        .finally(() => {
          window.history.replaceState({}, '', '/music');
        });
      return;
    }

    if (sharedPlaylistName) {
      setSharedPlaylistView({
        name: sharedPlaylistName,
        by: sharedBy,
        tracks: [],
        loading: true,
      });

      const hydratePlaylist = async () => {
        const collected: Track[] = [];
        const idList = (sharedIds || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 15);
        if (idList.length > 0) {
          const resolved = await Promise.all(
            idList.map(async (id) => {
              try {
                const track = await resolveTrackAudioCached({ id });
                if (track) return track;
                return null;
              } catch {
                return null;
              }
            })
          );
          for (const t of resolved) {
            if (t) collected.push(t);
          }
        }

        if (collected.length === 0 && sharedTitles) {
          const titleList = sharedTitles.split('|').map((s) => s.trim()).filter(Boolean).slice(0, 5);
          for (const q of titleList) {
            try {
              const res = await searchMusicTracks(q, 1);
              if (res.tracks[0]) collected.push(res.tracks[0]);
            } catch {
              // Ignore
            }
          }
        }

        setSharedPlaylistView({
          name: sharedPlaylistName,
          by: sharedBy,
          tracks: collected,
          loading: false,
        });
        window.history.replaceState({}, '', '/music');
      };

      hydratePlaylist();
    }
  }, []);

  useEffect(() => {
    const onTime = (e: Event) => {
      const sec = Number((e as CustomEvent<number>).detail);
      if (Number.isFinite(sec) && sec >= 0) {
        setPlaybackTime(sec);
      }
    };
    window.addEventListener('travel-moods-playback-time', onTime);
    return () => window.removeEventListener('travel-moods-playback-time', onTime);
  }, []);

  useEffect(() => {
    if (!activeTrack || activeTrack.id === 'placeholder') {
      setRightLyricsLines([]);
      setRightSyncedLyrics([]);
      setPlaybackTime(0);
      return;
    }
    setPlaybackTime(0);
    let cancelled = false;
    fetchLyricsCached(activeTrack.title || '', activeTrack.artist || '')
      .then((data) => {
        if (cancelled || !data) return;
        const parsedSynced: Array<{ time: number; text: string }> = [];
        if (data.syncedLyrics) {
          for (const line of String(data.syncedLyrics).split('\n')) {
            const match = line.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/);
            if (match) {
              const mins = parseInt(match[1], 10);
              const secs = parseInt(match[2], 10);
              const msStr = (match[3] || '0').padEnd(3, '0').slice(0, 3);
              const ms = parseInt(msStr, 10);
              const text = match[4].trim();
              if (text) {
                parsedSynced.push({ time: mins * 60 + secs + ms / 1000, text });
              }
            }
          }
          parsedSynced.sort((a, b) => a.time - b.time);
        }
        setRightSyncedLyrics(parsedSynced);

        const raw = data.syncedLyrics || data.plainLyrics || '';
        const cleaned = String(raw)
          .split('\n')
          .map((l: string) => l.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim())
          .filter(Boolean);
        setRightLyricsLines(cleaned);
      })
      .catch(() => {
        if (!cancelled) {
          setRightLyricsLines([]);
          setRightSyncedLyrics([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTrack?.id, activeTrack?.title, activeTrack?.artist]);

  const activeCustomPlaylist = useMemo(
    () => customPlaylists.find((p) => p.id === activePlaylistId) || null,
    [customPlaylists, activePlaylistId]
  );

  const hasMobileSubView = Boolean(
    activeCustomPlaylist ||
      showLikedView ||
      showDownloadedView ||
      showProfileView ||
      profileSubView ||
      showToolsView ||
      publicProfile ||
      publicProfileError ||
      selectedArtist ||
      selectedCollection ||
      expandedShelf ||
      showAdminUsersView ||
      sharedPlaylistView
  );

  useEffect(() => {
    onMobileHeaderHiddenChange?.(bottomNav !== 'home' || hasMobileSubView);
    return () => onMobileHeaderHiddenChange?.(false);
  }, [bottomNav, hasMobileSubView, onMobileHeaderHiddenChange]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const canSwipeDrawer =
      !hasMobileSubView &&
      !showCreateSheet &&
      !showImportModal &&
      !showNamePrompt &&
      !showOnboardingModal &&
      !legalModalTab;
    document.documentElement.dataset.tmCanSwipeDrawer = canSwipeDrawer ? 'true' : 'false';
    return () => {
      delete document.documentElement.dataset.tmCanSwipeDrawer;
    };
  }, [
    hasMobileSubView,
    showCreateSheet,
    showImportModal,
    showNamePrompt,
    showOnboardingModal,
    legalModalTab,
  ]);

  const bottomBannerStatus = networkStatus.bannerStatus;
  const [offlineFlashBlue, setOfflineFlashBlue] = useState(false);

  useEffect(() => {
    if (bottomBannerStatus !== 'offline') {
      setOfflineFlashBlue(false);
      return;
    }
    // Spotify 2-stage offline indicator: bright #0D71E9 blue highlight (~1.6s) -> smooth fade to black
    setOfflineFlashBlue(true);
    const timer = window.setTimeout(() => {
      setOfflineFlashBlue(false);
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [bottomBannerStatus]);

  const [duoStripTick, setDuoStripTick] = useState(0);
  useEffect(() => {
    if (!duo.session) return;
    const id = window.setInterval(() => {
      setDuoStripTick((t) => (t + 1) % 1000);
    }, 10_000);
    return () => window.clearInterval(id);
  }, [duo.session]);

  const showDuoBottomStrip = Boolean(duo.session) && bottomBannerStatus !== 'offline';
  const duoStripInfo = useMemo(() => {
    if (!duo.session) return null;
    const partner = (duo.partnerMember?.display_name || 'Partner').trim().split(/\s+/)[0] || 'Partner';
    const isSlow =
      duo.connectionState === 'reconnecting' ||
      (duo.rttMs !== null && duo.rttMs > 450) ||
      bottomBannerStatus === 'slow';
    if (duo.pendingSendCount > 0) {
      return {
        tone: 'amber' as const,
        text: `Weak network • ${duo.pendingSendCount} msg queued, auto-retrying…`,
      };
    }
    if (isSlow) {
      return {
        tone: 'amber' as const,
        text: `Low connectivity with ${partner}${duo.rttMs ? ` (${duo.rttMs}ms)` : ''} • Syncing…`,
      };
    }
    if (duo.partnerPresence?.isBuffering) {
      return { tone: 'amber' as const, text: `${partner} is buffering… • In session` };
    }
    if (duo.partnerPresence?.isTyping) {
      return { tone: 'pink' as const, text: `${partner} is typing in Duo chat…` };
    }
    if (!duo.partnerPresence) {
      return { tone: 'amber' as const, text: `In session • Waiting for ${partner} to come online` };
    }
    const candidates: Array<{ tone: 'live' | 'amber' | 'pink'; text: string }> = [];
    if (duo.lastPartnerActivity && Date.now() - duo.lastPartnerActivity.ts < 60_000) {
      candidates.push({ tone: duo.lastPartnerActivity.tone, text: duo.lastPartnerActivity.text });
    }
    candidates.push({
      tone: 'live',
      text: `In session with ${partner} • Live${duo.rttMs !== null ? ` (${duo.rttMs}ms)` : ''}`,
    });
    if (activeTrack && activeTrack.id !== 'placeholder') {
      candidates.push({
        tone: 'pink',
        text: `Listening together: "${activeTrack.title}"`,
      });
    }
    return candidates[duoStripTick % candidates.length];
  }, [duo.session, duo.partnerMember, duo.connectionState, duo.rttMs, duo.pendingSendCount, duo.partnerPresence, duo.lastPartnerActivity, activeTrack, bottomBannerStatus, duoStripTick]);

  useEffect(() => {
    setDuoStripActive(showDuoBottomStrip);
    return () => setDuoStripActive(false);
  }, [showDuoBottomStrip]);

  // APK-only Spotify-style attention peek: slide chips bar left to end, pause briefly, then slide back to start
  useEffect(() => {
    if (!isNativeCapacitor() || activeQuery || mobileChipsHintPlayedRef.current) return;
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let rafId = 0;
    let cancelled = false;
    let pauseTimer = 0;
    let elRef: HTMLDivElement | null = null;
    const stop = () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (pauseTimer) window.clearTimeout(pauseTimer);
    };

    const startTimer = window.setTimeout(() => {
      const el = mobileChipsScrollRef.current;
      if (!el || cancelled || mobileChipsHintPlayedRef.current) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll <= 12 || el.scrollLeft > 4) return;
      mobileChipsHintPlayedRef.current = true;
      elRef = el;
      el.addEventListener('touchstart', stop, { passive: true, once: true });
      el.addEventListener('pointerdown', stop, { passive: true, once: true });
      el.addEventListener('wheel', stop, { passive: true, once: true });

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateTo = (from: number, to: number, durationMs: number, done?: () => void) => {
        const startedAt = performance.now();
        const step = (now: number) => {
          if (cancelled) return;
          const p = Math.min(1, (now - startedAt) / durationMs);
          el.scrollLeft = from + (to - from) * easeInOutCubic(p);
          if (p < 1) {
            rafId = window.requestAnimationFrame(step);
          } else if (done) {
            done();
          }
        };
        rafId = window.requestAnimationFrame(step);
      };

      animateTo(0, maxScroll, 950, () => {
        pauseTimer = window.setTimeout(() => {
          animateTo(el.scrollLeft, 0, 850);
        }, 380);
      });
    }, 750);

    return () => {
      window.clearTimeout(startTimer);
      stop();
      if (elRef) {
        elRef.removeEventListener('touchstart', stop);
        elRef.removeEventListener('pointerdown', stop);
        elRef.removeEventListener('wheel', stop);
      }
    };
  }, [activeQuery]);

  const requireAuth = useCallback(
    (msg = 'Please sign up or sign in first.', mode: 'signin' | 'signup' = 'signin') => {
      if (user) return true;
      onRequireAuth?.(msg, mode);
      return false;
    },
    [user, onRequireAuth]
  );

  const handleAddTrackToPlaylist = async (playlistId: string, track: Track) => {
    if (!requireAuth('Please sign up or sign in to add songs to a playlist.')) return;
    const trackWithDate = { ...track, addedAt: new Date().toISOString() } as Track & { addedAt?: string };
    await addTrackToPlaylistInDb(user!.id, playlistId, trackWithDate);
    setCustomPlaylists((prev) => {
      const next = prev.map((pl) =>
        pl.id === playlistId && !pl.tracks.some((t) => t.id === track.id)
          ? { ...pl, tracks: [...pl.tracks, trackWithDate] }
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
      if (dbLikes.length > 0) {
        setLikedSongs(dbLikes);
        try {
          localStorage.setItem('travel_moods_liked_songs', JSON.stringify(dbLikes));
          window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
        } catch {
          // Ignore
        }
      }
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

  useEffect(() => {
    const q = addSearchQuery.trim();
    if (!showAddToPlaylist || !q) {
      setAddSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setIsAddSearching(true);
      try {
        const res = await searchMusicTracks(q, 12);
        setAddSearchResults(res.tracks);
      } catch {
        setAddSearchResults([]);
      } finally {
        setIsAddSearching(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [addSearchQuery, showAddToPlaylist]);

  const parseDurationToSeconds = (dur?: string): number => {
    if (!dur) return 0;
    const parts = dur.split(':').map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  };

  const formatPlaylistStats = (tracks: Track[]): string => {
    let totalSec = 0;
    let knownCount = 0;
    for (const t of tracks) {
      const sec = parseDurationToSeconds(t.duration);
      if (sec > 0) {
        totalSec += sec;
        knownCount += 1;
      }
    }
    const countLabel = `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}`;
    if (knownCount === 0 || totalSec <= 0) return countLabel;
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const durStr = hrs > 0 ? `${hrs} hr ${mins} min` : `${mins} min ${secs} sec`;
    if (knownCount < tracks.length) return `${countLabel}, ${durStr}+`;
    return `${countLabel}, ${durStr}`;
  };

  // Automatically hydrate any legacy saved playlist/liked tracks whose stored duration is null or 0:00
  const hydratedDurationIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    const targets: Track[] = [];
    if (activeCustomPlaylist) targets.push(...activeCustomPlaylist.tracks);
    if (showLikedView) targets.push(...likedSongs);
    const missing = targets.filter((t) => {
      const tid = t.track_id || t.id;
      return Boolean(tid) && (!t.duration || t.duration === '0:00') && !hydratedDurationIdsRef.current.has(tid);
    });
    if (missing.length === 0) return;

    let cancelled = false;
    const uniqueMissing = Array.from(new Map(missing.map((t) => [t.track_id || t.id, t])).values()).slice(0, 12);
    for (const t of uniqueMissing) hydratedDurationIdsRef.current.add(t.track_id || t.id);

    Promise.all(
      uniqueMissing.map(async (t) => {
        const tid = t.track_id || t.id;
        try {
          const track = await resolveTrackAudioCached({ id: tid });
          const dur = String(track?.duration || '').trim();
          return dur && dur !== '0:00' ? { tid, dur } : null;
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const durMap = new Map<string, string>();
      for (const r of results) {
        if (r) durMap.set(r.tid, r.dur);
      }
      if (durMap.size === 0) return;
      setCustomPlaylists((prev) => {
        let changed = false;
        const next = prev.map((pl) => ({
          ...pl,
          tracks: pl.tracks.map((tr) => {
            const k = tr.track_id || tr.id;
            const d = durMap.get(k);
            if (d && (!tr.duration || tr.duration === '0:00')) {
              changed = true;
              return { ...tr, duration: d };
            }
            return tr;
          }),
        }));
        if (changed) {
          try {
            localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
          } catch {
            // Ignore
          }
        }
        return changed ? next : prev;
      });
      setLikedSongs((prev) => {
        let changed = false;
        const next = prev.map((tr) => {
          const k = tr.track_id || tr.id;
          const d = durMap.get(k);
          if (d && (!tr.duration || tr.duration === '0:00')) {
            changed = true;
            return { ...tr, duration: d };
          }
          return tr;
        });
        if (changed) {
          try {
            localStorage.setItem('travel_moods_liked_songs', JSON.stringify(next));
          } catch {
            // Ignore
          }
        }
        return changed ? next : prev;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [activeCustomPlaylist?.id, showLikedView]);

  const formatRelativeDateAdded = (rawDate?: string): string => {
    if (!rawDate) return 'Today';
    const ts = Date.parse(rawDate);
    if (Number.isNaN(ts)) return rawDate;
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const isSameTrack = (a: Track, b: Track) =>
    a.id === b.id || Boolean(a.track_id && b.track_id && a.track_id === b.track_id);

  const toggleLikeFromRow = (track: Track) => {
    if (!requireAuth('Please sign up or sign in to like songs.')) return;
    if (likedSongs.some((t) => isSameTrack(t, track))) {
      window.dispatchEvent(new CustomEvent('travel-moods-open-save-picker', { detail: { track } }));
      return;
    }
    setLikedSongs((prev) => {
      const exists = prev.some((t) => isSameTrack(t, track));
      const next = exists ? prev.filter((t) => !isSameTrack(t, track)) : [track, ...prev];
      if (exists) removeLikedSongFromDb(user!.id, track.id);
      else upsertLikedSongInDb(user!.id, track);
      const isMobileViewport = (typeof window !== 'undefined' && window.innerWidth < 768) || isNativeCapacitor();
      try {
        localStorage.setItem('travel_moods_liked_songs', JSON.stringify(next));
        queueMicrotask(() => {
          window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
          if (isMobileViewport && !exists) {
            window.dispatchEvent(new CustomEvent('travel-moods-open-save-picker', { detail: { track } }));
          } else if (!isMobileViewport) {
            window.dispatchEvent(
              new CustomEvent('travel-moods-like-toast', { detail: { track, added: !exists } })
            );
          }
        });
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const [bulkOfflineState, setBulkOfflineState] = useState<BulkOfflineProgressState>(() =>
    getBulkOfflineQueueState()
  );
  useEffect(() => subscribeBulkOfflineQueue(setBulkOfflineState), []);

  const handleBulkOfflineDownload = useCallback(async (label: string, tracks: Track[]) => {
    const res = await startBulkOfflineDownload(label, tracks);
    if (!res.started) {
      setPlaylistToast(res.reason || 'Could not start offline download');
      window.setTimeout(() => setPlaylistToast(null), 2600);
      return;
    }
    const notes: string[] = [];
    if (res.cappedFrom) notes.push(`queued first 50 of ${res.cappedFrom}`);
    if (res.alreadySaved) notes.push(`skipped ${res.alreadySaved} already offline`);
    setPlaylistToast(
      notes.length > 0
        ? `Offline download started (${notes.join(', ')})`
        : `Downloading "${label}" offline…`
    );
    window.setTimeout(() => setPlaylistToast(null), 3200);
  }, []);

  const handleExportM3u = useCallback(async (name: string, tracks: Track[], by?: string) => {
    setPlaylistToast('Preparing .m3u playlist…');
    const res = await exportPlaylistM3uFile(name, tracks, by);
    setPlaylistToast(
      res.ok
        ? `Exported ${res.count} songs (.m3u)! Note: stream links expire in 1–3h.`
        : 'Nothing to export'
    );
    window.setTimeout(() => setPlaylistToast(null), 3400);
  }, []);

  const handleRemoveTrackFromPlaylist = async (playlistId: string, trackId: string) => {
    if (!requireAuth('Please sign up or sign in to edit playlists.')) return;
    await removeTrackFromPlaylistInDb(user!.id, playlistId, trackId);
    setCustomPlaylists((prev) => {
      const next = prev.map((pl) =>
        pl.id === playlistId ? { ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) } : pl
      );
      try {
        localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const openEditDetailsForPlaylist = (pl: CustomPlaylist) => {
    setEditPlName(pl.name);
    setEditPlDesc(pl.description || '');
    setEditPlCover(pl.coverUrl || '');
    setEditPlPrivate(Boolean(pl.isPrivate));
    setShowEditPlaylistModal(true);
  };

  const handleSavePlaylistDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomPlaylist) return;
    if (!requireAuth('Please sign up or sign in to edit playlists.')) return;
    const trimmedName = editPlName.trim() || activeCustomPlaylist.name;
    setSavingPlaylistDetails(true);
    try {
      const savedCover = await updatePlaylistDetailsInDb(user!.id, activeCustomPlaylist.id, {
        name: trimmedName,
        description: editPlDesc.trim(),
        coverUrl: editPlCover || undefined,
        isPrivate: editPlPrivate,
      });
      setCustomPlaylists((prev) => {
        const next = prev.map((pl) =>
          pl.id === activeCustomPlaylist.id
            ? {
                ...pl,
                name: trimmedName,
                description: editPlDesc.trim(),
                coverUrl: savedCover || editPlCover || undefined,
                isPrivate: editPlPrivate,
              }
            : pl
        );
        try {
          localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
      setShowEditPlaylistModal(false);
      setPlaylistToast('Playlist details saved!');
      window.setTimeout(() => setPlaylistToast(null), 1800);
    } finally {
      setSavingPlaylistDetails(false);
    }
  };

  const handlePlaylistCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 200;
        const scale = Math.min(maxSide / img.width, maxSide / img.height, 1);
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setEditPlCover(canvas.toDataURL('image/jpeg', 0.72));
        }
      };
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireAuth('Please sign up or sign in to create a playlist.')) return;
    const name = newPlaylistName.trim();
    if (!name) return;
    setNewPlaylistName('');

    let created: CustomPlaylist | null = await createPlaylistInDb(user!.id, name);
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
    if (!requireAuth('Please sign up or sign in to manage playlists.')) return;
    await deletePlaylistInDb(user!.id, plId);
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
    if (!requireAuth('Please sign up or sign in to save songs to a playlist.')) return;
    let target = customPlaylists[0];
    if (!target) {
      target = (await createPlaylistInDb(user!.id, 'My Favorites')) || {
        id: `pl-${Date.now()}`,
        name: 'My Favorites',
        tracks: [],
      };
      setCustomPlaylists((prev) => [target!, ...prev]);
    }
    await addTrackToPlaylistInDb(user!.id, target.id, track);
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
    writeLocalFollowedArtists(
      likedArtists.map((a) => ({
        id: a.id,
        name: a.name,
        coverUrl: a.coverUrl || '',
        role: a.role || 'Artist',
      }))
    );
  }, [likedArtists]);

  const likedArtistIdSet = useMemo(
    () => new Set(likedArtists.map((a) => a.id)),
    [likedArtists]
  );

  const toggleLikeArtist = useCallback(
    (art: CatalogArtist) => {
      if (!requireAuth('Please sign in to follow artists.')) return;
      const isAlready = likedArtistIdSet.has(art.id);
      const nextItem: FollowedArtistItem = {
        id: art.id,
        name: art.name,
        coverUrl: art.coverUrl || '',
        role: art.role || 'Artist',
      };
      setLikedArtists((prev) => {
        const next = isAlready
          ? prev.filter((a) => a.id !== art.id)
          : [art, ...prev.filter((a) => a.id !== art.id)];
        writeLocalFollowedArtists(
          next.map((a) => ({
            id: a.id,
            name: a.name,
            coverUrl: a.coverUrl || '',
            role: a.role || 'Artist',
          }))
        );
        return next;
      });
      clearRecommendationCache();
      if (user?.id) {
        if (isAlready) {
          void unfollowArtistInDb(user.id, art.id);
        } else {
          void followArtistInDb(user.id, nextItem);
        }
      }
      setPlaylistToast(
        isAlready ? `Unfollowed ${art.name}` : `Following ${art.name}`
      );
      window.setTimeout(() => setPlaylistToast(null), 2000);
    },
    [likedArtistIdSet, requireAuth, user?.id]
  );

  useEffect(() => {
    if (expandedShelf !== 'artists') return;
    const q = artistSearchQuery.trim();
    if (!q) {
      setArtistSearchResults([]);
      setArtistSearching(false);
      return;
    }
    setArtistSearching(true);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchCatalogArtists(q, 15);
        if (cancelled) return;
        const ql = q.toLowerCase();
        const curatedMatches = topArtists.filter((a) => a.name.toLowerCase().includes(ql));
        const seen = new Set<string>();
        const combined: CatalogArtist[] = [];
        for (const item of [...curatedMatches, ...res]) {
          if (!item?.id || seen.has(item.id)) continue;
          seen.add(item.id);
          combined.push(item);
        }
        setArtistSearchResults(combined);
      } catch {
        if (!cancelled) setArtistSearchResults([]);
      } finally {
        if (!cancelled) setArtistSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [artistSearchQuery, expandedShelf, topArtists]);

  useEffect(() => {
    const CURATED_ARTISTS: CatalogArtist[] = [
      {
        id: '1335467',
        name: 'Alan Walker',
        coverUrl: 'https://c.saavncdn.com/artists/Alan_Walker_003_20231116095443_500x500.jpg',
        role: 'Artist',
      },
      {
        id: '459320',
        name: 'Arijit Singh',
        coverUrl: 'https://c.saavncdn.com/artists/Arijit_Singh_004_20241118063717_500x500.jpg',
        role: 'Artist',
      },
      {
        id: 'atif-aslam',
        name: 'Atif Aslam',
        coverUrl: 'https://cdn-images.dzcdn.net/images/artist/0ea90444148fff9c11d77f06a344724e/500x500-000000-80-0-0.jpg',
        role: 'Artist',
      },
      {
        id: 'rahat-fateh-ali-khan',
        name: 'Rahat Fateh Ali Khan',
        coverUrl: 'https://cdn-images.dzcdn.net/images/artist/8263c6e6e75baf8387ad258459021f78/500x500-000000-80-0-0.jpg',
        role: 'Artist',
      },
      {
        id: '455130',
        name: 'Shreya Ghoshal',
        coverUrl: 'https://c.saavncdn.com/artists/Shreya_Ghoshal_007_20241101074144_500x500.jpg',
        role: 'Artist',
      },
    ];
    setTopArtists(CURATED_ARTISTS);
    registerKnownArtistRefs(CURATED_ARTISTS);
    fetchCatalogAlbums('hindi top', 8).then((albs) => {
      if (albs.length > 0) {
        setTopAlbums(albs);
        writeCachedHomeFeed('all', { topAlbums: albs });
      }
    });
  }, []);

  const openArtistProfile = async (artistIdOrSlug: string, fallbackName?: string) => {
    const rawKey = decodeURIComponent(String(artistIdOrSlug || '')).trim();
    if (!rawKey && !fallbackName) return;
    closeAllSubViews();
    setDetailLoading(true);
    setArtistVisibleCount(5);
    setArtistHasMore(true);
    setDiscographyFilter('popular');
    setShowAllDiscography(false);
    setShowAboutModal(false);
    setShowArtistMoreMenu(false);
    setArtistIsShuffled(false);
    setArtistScrollTop(0);
    if (detailScrollRef.current) detailScrollRef.current.scrollTop = 0;
    artistSearchPageRef.current = 0;

    const lookupHint = (fallbackName || rawKey.replace(/-/g, ' ')).trim();
    const combinedKnown = [...topArtists, ...likedArtists];
    const directKnown = combinedKnown.find(
      (a) =>
        a.id === rawKey ||
        (lookupHint && a.name.trim().toLowerCase() === lookupHint.toLowerCase())
    );
    const resolvedId = directKnown?.id || rawKey;

    let data: ArtistProfileData | null = null;
    if (resolvedId) {
      data = await fetchArtistDetails(resolvedId).catch(() => null);
    }

    const isMissingOrEmpty =
      !data ||
      ((!data.topSongs || data.topSongs.length === 0) &&
        (!data.name || data.name === 'Artist'));

    if (isMissingOrEmpty && lookupHint) {
      const catalogHits = await fetchCatalogArtists(lookupHint, 6).catch(
        () => [] as CatalogArtist[]
      );
      const lowerHint = lookupHint.toLowerCase();
      const bestHit =
        catalogHits.find((a) => a.name.trim().toLowerCase() === lowerHint) ||
        catalogHits[0];
      if (bestHit?.id && bestHit.id !== resolvedId) {
        data = await fetchArtistDetails(bestHit.id).catch(() => null);
      }
      if (!data || !data.topSongs || data.topSongs.length === 0) {
        const sr = await searchMusicTracks(lookupHint, 15).catch(() => ({
          tracks: [] as Track[],
          albums: [] as CatalogAlbum[],
          artists: [] as SearchArtistItem[],
        }));
        const matchedTracks = sr.tracks.filter((tr) =>
          (tr.artist || '').toLowerCase().includes(lowerHint)
        );
        const fallbackTracks =
          matchedTracks.length > 0 ? matchedTracks : sr.tracks.slice(0, 10);
        const cover =
          bestHit?.coverUrl ||
          sr.artists?.[0]?.coverUrl ||
          fallbackTracks[0]?.coverUrl ||
          '';
        data = {
          id: bestHit?.id || resolvedId || slugifyArtistName(lookupHint),
          name: bestHit?.name || sr.artists?.[0]?.name || lookupHint,
          coverUrl: cover,
          topSongs: fallbackTracks,
          topAlbums: sr.albums?.slice(0, 8) || [],
        };
      }
    }

    if (data) {
      registerKnownArtistRefs([
        { id: data.id, name: data.name },
        ...(data.topSongs || []).flatMap((t) => t.artistRefs || []),
      ]);
    }
    if (user?.id && data?.id) {
      await isArtistFollowedInDb(user.id, data.id).catch(() => false);
      setLikedArtists(readLocalFollowedArtists());
    }
    setSelectedArtist(data);
    setDetailLoading(false);
    if (data?.topSongs?.length) {
      preWarmTracksAudio(data.topSongs, 6);
    }
  };

  const openArtistProfileRef = React.useRef(openArtistProfile);
  openArtistProfileRef.current = openArtistProfile;

  const openArtistProfileFromLink = useCallback(
    (artistName: string, artistId?: string) => {
      void openArtistProfileRef.current(artistId || artistName, artistName);
    },
    []
  );

  useEffect(() => {
    const onOpenArtist = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; name?: string }>).detail;
      const target = detail?.id || detail?.name;
      if (!target) return;
      void openArtistProfileRef.current(target, detail?.name);
    };
    window.addEventListener('travel-moods-open-artist', onOpenArtist);
    return () => window.removeEventListener('travel-moods-open-artist', onOpenArtist);
  }, []);

  useEffect(() => {
    const syncFollowed = () => setLikedArtists(readLocalFollowedArtists());
    window.addEventListener('travel-moods-followed-artists-updated', syncFollowed);
    return () => window.removeEventListener('travel-moods-followed-artists-updated', syncFollowed);
  }, []);

  const handleLoadMoreArtistSongs = async () => {
    if (!selectedArtist || artistLoadingMore) return;
    if (selectedArtist.topSongs.length >= artistVisibleCount + 5) {
      setArtistVisibleCount((c) => c + 5);
      return;
    }
    setArtistLoadingMore(true);
    try {
      const existingKeys = new Set(
        selectedArtist.topSongs.map((t) => t.track_id || t.id)
      );
      const existingTitles = new Set(selectedArtist.topSongs.map((t) => normalizeTrackKey(t)));
      const artistLower = (selectedArtist.name || '').trim().toLowerCase();
      const isSpecialArtist = artistLower === 'atif aslam' || artistLower === 'rahat fateh ali khan';
      const collected: Track[] = [];
      let exhausted = false;

      for (let attempt = 0; attempt < 4 && collected.length < 10 && artistSearchPageRef.current < 15; attempt++) {
        artistSearchPageRef.current += 1;
        const page = artistSearchPageRef.current;
        const res = await searchMusicTracks(selectedArtist.name, 25, page);
        if (!res.tracks || res.tracks.length === 0) {
          exhausted = true;
          break;
        }
        for (const t of res.tracks) {
          const trackArtist = (t.artist || '').toLowerCase();
          const metaText = `${t.title || ''} ${t.artist || ''} ${t.album || ''}`.toLowerCase();
          if (isSpecialArtist) {
            if (
              /dhun|swaminarayan|calming cadence|\(irn\)|laundry|cubing|wedding crashers|autumn song|dreamy dynamics|atif siddiqi|aslams cat|atif aslam songs/i.test(metaText)
            ) {
              continue;
            }
          } else if (artistLower && artistLower !== 'artist') {
            if (!trackArtist.includes(artistLower)) continue;
          }
          const key = t.track_id || t.id;
          const tKey = normalizeTrackKey(t);
          if (!key || existingKeys.has(key) || existingTitles.has(tKey)) continue;
          existingKeys.add(key);
          existingTitles.add(tKey);
          collected.push(t);
        }
      }

      if (collected.length > 0) {
        setSelectedArtist((prev) =>
          prev ? { ...prev, topSongs: [...prev.topSongs, ...collected] } : prev
        );
        setArtistVisibleCount((c) => c + 10);
      } else if (selectedArtist.topSongs.length > artistVisibleCount) {
        setArtistVisibleCount(selectedArtist.topSongs.length);
      }
      if (exhausted || artistSearchPageRef.current >= 15) {
        setArtistHasMore(false);
      }
    } catch {
      setArtistHasMore(false);
    } finally {
      setArtistLoadingMore(false);
    }
  };

  const openAlbumDetails = async (
    collectionId: string,
    collectionType: 'album' | 'playlist' = 'album'
  ) => {
    closeAllSubViews();
    setDetailLoading(true);
    setArtistScrollTop(0);
    if (detailScrollRef.current) detailScrollRef.current.scrollTop = 0;
    const data = await fetchCollectionDetails(collectionType, collectionId);
    setSelectedCollection(data);
    setDetailLoading(false);
    if (data?.tracks?.length) {
      preWarmTracksAudio(data.tracks, 6);
    }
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

  const HOME_VARIANT_BLOCK_RE =
    /(?:\b(?:remix|re[\s-]?mix|lofi|lo[\s-]?fi|slowed(?:\s*\+\s*reverb)?|reverb|unplugged|version|female[\s-]?version|male[\s-]?version|mashup|cover|instrumental|sped[\s-]?up|8d|dj[\s-]?mix|karaoke|tribute|ringtone|reprise|background\s*score|bgm|theme)\b)/i;

  const isTrackAllowedByLanguages = useCallback((t: Track, langs: string[]): boolean => {
    if (!langs || langs.length === 0) return true;
    const allowed = new Set(langs.map((l) => l.toLowerCase()));
    if (allowed.has('hindi')) allowed.add('urdu');
    const lang = String(t.language || '').trim().toLowerCase();
    if (!lang || lang === 'unknown') return true;
    return allowed.has(lang);
  }, []);

  const lastShelfSignatureRef = React.useRef<string>('');
  const refreshPersonalizedShelves = useCallback(
    async (
      prefs: UserPreferences,
      artists: CatalogArtist[],
      force = false,
      signedIn = Boolean(user?.id)
    ) => {
      const prefLangs =
        prefs.preferredLanguages && prefs.preferredLanguages.length > 0
          ? prefs.preferredLanguages
          : ['hindi', 'english'];
      const prefMoods = prefs.preferredMoods || [];
      const artistNames = artists.map((a) => a.name).filter(Boolean);

      const sig = JSON.stringify({
        signedIn,
        langs: prefLangs,
        moods: prefMoods,
        artists: artistNames,
        done: Boolean(prefs.onboardingCompleted),
      });
      if (!force && lastShelfSignatureRef.current === sig) return;
      lastShelfSignatureRef.current = sig;

      if (artistNames.length === 0) {
        setFollowedArtistsTracks([]);
      }
      if (artistNames.length === 0 && !signedIn && prefMoods.length === 0) {
        setMadeForYouTracks([]);
        return;
      }

      setPersonalizedLoading(true);
      try {
        const artistBatchesPromise =
          artistNames.length > 0
            ? Promise.all(
                artistNames.slice(0, 4).map(async (artName) => {
                  const res = await searchMusicTracks(artName, 8).catch(() => ({ tracks: [] }));
                  const artLower = artName.toLowerCase();
                  return (res.tracks || []).filter(
                    (tr) =>
                      tr?.title &&
                      !HOME_VARIANT_BLOCK_RE.test(tr.title) &&
                      (tr.artist || '').toLowerCase().includes(artLower)
                  );
                })
              )
            : Promise.resolve([]);

        const madeForYouPromise =
          signedIn || artistNames.length > 0 || prefMoods.length > 0 || prefs.onboardingCompleted
            ? fetchPersonalizedRecommendations({
                userId: user?.id,
                followedArtists: artistNames,
                preferredLanguages: prefLangs,
                preferredMoods: prefMoods,
                limit: 12,
                onRevalidate: (freshMade) => {
                  const cleanFresh = (freshMade || []).filter(
                    (t) =>
                      t?.title &&
                      !HOME_VARIANT_BLOCK_RE.test(t.title) &&
                      isTrackAllowedByLanguages(t, prefLangs)
                  );
                  if (cleanFresh.length > 0) {
                    setMadeForYouTracks(cleanFresh);
                    writeCachedHomeFeed('all', { madeForYouTracks: cleanFresh });
                  }
                },
              })
            : Promise.resolve([]);

        const [artistBatches, madeTracks] = await Promise.all([
          artistBatchesPromise,
          madeForYouPromise,
        ]);

        // Round-robin interleave tracks from followed artists so each artist gets visibility
        const interleaved: Track[] = [];
        const seenArtistTrackIds = new Set<string>();
        const seenArtistTitles = new Set<string>();
        let round = 0;
        while (interleaved.length < 14 && round < 10) {
          let progressed = false;
          for (const batch of artistBatches) {
            if (round < batch.length) {
              const cand = batch[round];
              const cid = cand.track_id || cand.id;
              const tkey = normalizeTrackKey(cand);
              if (
                cid &&
                !seenArtistTrackIds.has(cid) &&
                !seenArtistTitles.has(tkey) &&
                isTrackAllowedByLanguages(cand, prefLangs)
              ) {
                seenArtistTrackIds.add(cid);
                seenArtistTitles.add(tkey);
                interleaved.push(cand);
                progressed = true;
                if (interleaved.length >= 14) break;
              }
            }
          }
          if (!progressed && artistBatches.every((b) => round >= b.length)) break;
          round++;
        }

        // If strict language filter left empty when user followed an English/Punjabi artist, keep clean artist tracks
        if (interleaved.length === 0 && artistBatches.some((b) => b.length > 0)) {
          for (const batch of artistBatches) {
            for (const cand of batch.slice(0, 3)) {
              const cid = cand.track_id || cand.id;
              if (cid && !seenArtistTrackIds.has(cid)) {
                seenArtistTrackIds.add(cid);
                interleaved.push(cand);
              }
            }
          }
        }

        const cleanMade = (madeTracks || []).filter(
          (t) =>
            t?.title &&
            !HOME_VARIANT_BLOCK_RE.test(t.title) &&
            isTrackAllowedByLanguages(t, prefLangs)
        );
        setFollowedArtistsTracks(interleaved);
        setMadeForYouTracks(cleanMade);
        writeCachedHomeFeed('all', {
          followedArtistsTracks: interleaved,
          madeForYouTracks: cleanMade,
        });
        preWarmTracksAudio([...cleanMade.slice(0, 3), ...interleaved.slice(0, 3)], 6);
      } catch {
        // Non-fatal
      } finally {
        setPersonalizedLoading(false);
      }
    },
    [user?.id, isTrackAllowedByLanguages]
  );

  const preferredLanguagesKey = (userPreferences.preferredLanguages || []).join('|');
  const lastFeedFetchAtRef = React.useRef<number>(0);
  const bootBackoffTimerRef = React.useRef<number | null>(null);
  const bootBackoffAttemptRef = React.useRef<number>(0);

  const loadInitialMusic = useCallback(
    async (tag: string, overrideLangs?: string[], opts?: { silent?: boolean }) => {
      if (bootBackoffTimerRef.current) {
        window.clearTimeout(bootBackoffTimerRef.current);
        bootBackoffTimerRef.current = null;
      }

      let cachedFeed = readCachedHomeFeed(tag);
      if (!cachedFeed?.apiTracks?.length) {
        const idbFeed = await idbGet<CachedHomeFeed>(`tm_home_feed_idb_v1:${tag}`).catch(() => null);
        if (idbFeed?.value) {
          cachedFeed = idbFeed.value;
          if (tag === 'all') {
            if (cachedFeed.topAlbums?.length) setTopAlbums(cachedFeed.topAlbums);
            if (cachedFeed.followedArtistsTracks?.length) setFollowedArtistsTracks(cachedFeed.followedArtistsTracks);
            if (cachedFeed.madeForYouTracks?.length) setMadeForYouTracks(cachedFeed.madeForYouTracks);
          }
        }
      }
      const hasCachedTracks = Boolean(cachedFeed?.apiTracks && cachedFeed.apiTracks.length > 0);
      if (hasCachedTracks && !opts?.silent) {
        setApiTracks(cachedFeed!.apiTracks!);
        if (cachedFeed!.provider) setProvider(cachedFeed!.provider);
        setIsLoading(false);
      } else if (!opts?.silent && apiTracks.length === 0) {
        setIsLoading(true);
      }

      if (opts?.silent) {
        setIsFeedRefreshing(true);
      }
      setErrorMsg(null);

      try {
        const net = getNetworkState();
        if (!net.connected) {
          if (!hasCachedTracks && apiTracks.length === 0) {
            setErrorMsg(null);
          }
          return;
        }

        const langs =
          overrideLangs && overrideLangs.length > 0
            ? overrideLangs
            : preferredLanguagesKey
              ? preferredLanguagesKey.split('|').filter(Boolean)
              : ['hindi', 'english'];
        const primaryLang = langs[0] || 'hindi';
        const tagTerm = tag === 'lofi' ? 'chill acoustic' : tag;
        const q = tag === 'all' ? `${primaryLang} hits` : `${primaryLang} ${tagTerm}`;
        const res = await searchMusicTracks(q, 20, 1, {
          throwOnNetworkError: true,
          timeoutMs: 12000,
          retries: 2,
        });
        const seen = new Set<string>();
        const unique = res.tracks.filter((t) => {
          if (HOME_VARIANT_BLOCK_RE.test(t.title)) return false;
          if (!isTrackAllowedByLanguages(t, langs)) return false;
          const key = normalizeTrackKey(t);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (unique.length > 0) {
          setApiTracks(unique);
          setProvider(res.provider);
          lastFeedFetchAtRef.current = Date.now();
          bootBackoffAttemptRef.current = 0;
          writeCachedHomeFeed(tag, { apiTracks: unique, provider: res.provider });
          preWarmTracksAudio(unique, 6);
        }
      } catch {
        const netNow = getNetworkState();
        if (netNow.connected) {
          setErrorMsg('Could not load live catalog tracks. Showing cached songs.');
          const attempt = bootBackoffAttemptRef.current;
          if (attempt < 3) {
            bootBackoffAttemptRef.current = attempt + 1;
            const delayMs = 1000 * Math.pow(2, attempt); // 1s, 2s, 4s
            bootBackoffTimerRef.current = window.setTimeout(() => {
              void loadInitialMusic(tag, overrideLangs, { silent: true });
            }, delayMs);
          }
        }
      } finally {
        setIsLoading(false);
        setIsFeedRefreshing(false);
      }
    },
    [preferredLanguagesKey, isTrackAllowedByLanguages, apiTracks.length]
  );

  useEffect(() => {
    return () => {
      if (bootBackoffTimerRef.current) {
        window.clearTimeout(bootBackoffTimerRef.current);
      }
    };
  }, []);

  const refreshHomeFeed = useCallback(
    async (opts?: { silent?: boolean; force?: boolean }) => {
      const primaryLang =
        (userPreferences.preferredLanguages || [])[0] || 'hindi';
      await Promise.all([
        loadInitialMusic(selectedVibe, undefined, { silent: opts?.silent ?? true }),
        refreshPersonalizedShelves(userPreferences, likedArtists, opts?.force ?? true),
        fetchCatalogAlbums(`${primaryLang} top`, 8).then((albs) => {
          if (albs.length > 0) {
            setTopAlbums(albs);
            writeCachedHomeFeed('all', { topAlbums: albs });
          }
        }),
      ]);
    },
    [loadInitialMusic, refreshPersonalizedShelves, selectedVibe, userPreferences, likedArtists]
  );

  useEffect(() => {
    loadInitialMusic(selectedVibe);
    warmPopularClientCaches((userPreferences.preferredLanguages || [])[0] || 'hindi');
  }, [selectedVibe, loadInitialMusic]);

  useEffect(() => {
    const onNetRestored = () => {
      bootBackoffAttemptRef.current = 0;
      void refreshHomeFeed({ silent: apiTracks.length > 0, force: true });
    };
    const onAppResume = () => {
      if (getNetworkState().connected) {
        const isStale = Date.now() - lastFeedFetchAtRef.current > 30_000;
        if (isStale || errorMsg || apiTracks.length === 0) {
          void refreshHomeFeed({ silent: true, force: isStale });
        }
      }
      if (isNativeQueueAvailable()) {
        void getOfflineTracksNative().then((list) => setOfflineTracks(list)).catch(() => {});
      }
    };
    window.addEventListener('travel-moods-network-restored', onNetRestored);
    window.addEventListener('travel-moods-app-resume', onAppResume);
    return () => {
      window.removeEventListener('travel-moods-network-restored', onNetRestored);
      window.removeEventListener('travel-moods-app-resume', onAppResume);
    };
  }, [refreshHomeFeed, apiTracks.length, errorMsg]);

  useEffect(() => {
    const uid = user?.id;
    if (!uid) {
      onboardingDismissedSessionRef.current = null;
      setTasteLoadedForUserId(null);
      const localPrefs = readLocalPreferences();
      const localArtists = readLocalFollowedArtists();
      setUserPreferences(localPrefs);
      setLikedArtists(localArtists);
      setShowOnboardingModal(false);
      if (localArtists.length === 0) {
        setFollowedArtistsTracks([]);
        setMadeForYouTracks([]);
      }
      return;
    }

    let cancelled = false;
    Promise.all([fetchUserPreferencesFromDb(uid), fetchFollowedArtistsFromDb(uid)]).then(
      ([dbPrefs, dbArtists]) => {
        if (cancelled) return;
        const cleanPrefs: UserPreferences = {
          preferredLanguages: dbPrefs.preferredLanguages,
          preferredMoods: dbPrefs.preferredMoods,
          onboardingCompleted: dbPrefs.onboardingCompleted,
          updatedAt: dbPrefs.updatedAt,
        };
        setUserPreferences(cleanPrefs);
        setLikedArtists(dbArtists);
        setTasteLoadedForUserId(uid);
        void refreshPersonalizedShelves(cleanPrefs, dbArtists);
        const primaryLang = cleanPrefs.preferredLanguages[0] || 'hindi';
        fetchCatalogAlbums(`${primaryLang} top`, 8).then((albs) => {
          if (!cancelled && albs.length > 0) setTopAlbums(albs);
        });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [user?.id, refreshPersonalizedShelves]);

  useEffect(() => {
    if (!user?.id || tasteLoadedForUserId !== user.id) return;
    if (isAuthModalOpen) return;
    if (
      !userPreferences.onboardingCompleted &&
      onboardingDismissedSessionRef.current !== user.id
    ) {
      setOnboardingMode('onboarding');
      setShowOnboardingModal(true);
    }
  }, [
    user?.id,
    tasteLoadedForUserId,
    userPreferences.onboardingCompleted,
    isAuthModalOpen,
  ]);

  useEffect(() => {
    if (user?.id && tasteLoadedForUserId !== user.id) return;
    void refreshPersonalizedShelves(userPreferences, likedArtists);
  }, [user?.id, tasteLoadedForUserId, userPreferences, likedArtists, refreshPersonalizedShelves]);

  const runSearch = useCallback(async (q: string, saveHistory: boolean = false) => {
    const reqSeq = ++searchSeqRef.current;
    searchAbortRef.current?.abort();
    setActiveQuery(q);
    if (!q) {
      searchAbortRef.current = null;
      setSearchResults(null);
      setSearchArtists([]);
      setSearchAlbums([]);
      setSearchPlaylists([]);
      setIsSearching(false);
      return;
    }

    if (saveHistory) {
      setSearchHistory((prev) => {
        const updated = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 8);
        try {
          localStorage.setItem('travel_moods_search_history', JSON.stringify(updated));
        } catch {
          // Ignore
        }
        return updated;
      });
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    searchAbortRef.current = controller;
    setIsSearching(true);
    setErrorMsg(null);
    closeAllSubViews();
    try {
      const res = await searchMusicTracks(q, 20, 1, { signal: controller?.signal });
      if (searchSeqRef.current !== reqSeq || controller?.signal.aborted) return;
      setSearchArtists(Array.isArray(res.artists) ? res.artists : []);
      setSearchAlbums(Array.isArray(res.albums) ? res.albums : []);
      setSearchPlaylists(Array.isArray(res.playlists) ? res.playlists : []);
      const localMatches = [...TRACK_LIST, ...xaliSeedTracks].filter((t) =>
        `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q.toLowerCase())
      );
      const seen = new Set<string>();
      const merged: Track[] = [];
      for (const item of [...res.tracks, ...localMatches]) {
        const primaryArtist = (item.artist || '').split(',')[0]?.trim().toLowerCase() || '';
        const key = `${normalizeTrackKey(item)}::${primaryArtist}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      setSearchResults(merged);
      if (merged.length > 0) {
        preWarmTracksAudio(merged, 6);
      }
      if (saveHistory) {
        if (merged.length > 0 && merged[0].title.toLowerCase().includes(q.toLowerCase())) {
          const top = merged[0];
          saveRecentSearchItem({
            id: `song::${top.track_id || top.id}`,
            type: 'song',
            title: top.title,
            subtitle: `Song • ${top.artist}`,
            coverUrl: top.coverUrl,
            track: top,
          });
        } else {
          saveRecentSearchItem({
            id: `query::${q.toLowerCase()}`,
            type: 'query',
            title: q,
            subtitle: 'Recent search',
            query: q,
          });
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (searchSeqRef.current !== reqSeq) return;
      const localMatches = [...TRACK_LIST, ...xaliSeedTracks].filter((t) =>
        `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q.toLowerCase())
      );
      setSearchResults(localMatches);
      setSearchArtists([]);
      setSearchAlbums([]);
      setSearchPlaylists([]);
    } finally {
      if (searchSeqRef.current === reqSeq && !controller?.signal.aborted) {
        setIsSearching(false);
      }
    }
  }, [saveRecentSearchItem, closeAllSubViews]);

  useEffect(() => {
    const q = searchInput.trim();
    if (!q) {
      searchSeqRef.current += 1;
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      setActiveQuery('');
      setSearchResults(null);
      setSearchArtists([]);
      setSearchAlbums([]);
      setSearchPlaylists([]);
      setIsSearching(false);
      return;
    }
    const debounceMs = networkStatus.isSlow ? 320 : 180;
    const timer = window.setTimeout(() => {
      runSearch(q);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [searchInput, networkStatus.isSlow, runSearch]);

  const handleVoiceSearch = async () => {
    if (isListeningVoice) return;
    setIsListeningVoice(true);
    try {
      if (isNativeQueueAvailable()) {
        const transcript = await startNativeVoiceSearch();
        if (transcript) {
          setSearchInput(transcript);
          setShowSearchDropdown(false);
          runSearch(transcript, true);
        }
        setIsListeningVoice(false);
        return;
      }

      const SpeechRec =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRec) {
        setPlaylistToast('Voice search is unavailable in this browser');
        window.setTimeout(() => setPlaylistToast(null), 2600);
        setIsListeningVoice(false);
        return;
      }

      const recognition = new SpeechRec();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript?.trim() || '';
        if (transcript) {
          setSearchInput(transcript);
          setShowSearchDropdown(false);
          runSearch(transcript, true);
        }
      };
      recognition.onerror = () => {
        setPlaylistToast('Could not hear speech cleanly — try again');
        window.setTimeout(() => setPlaylistToast(null), 2200);
      };
      recognition.onend = () => {
        setIsListeningVoice(false);
      };
      recognition.start();
    } catch {
      setIsListeningVoice(false);
      setPlaylistToast('Microphone permission required for Voice Search');
      window.setTimeout(() => setPlaylistToast(null), 2500);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setShowSearchDropdown(false);
    if (activeQuery === q && searchResults !== null) {
      setActivePlaylistId(null);
      setShowLikedView(false);
      setShowProfileView(false);
      setShowAdminUsersView(false);
      setExpandedShelf(null);
      setSelectedArtist(null);
      setSelectedCollection(null);
      setSharedPlaylistView(null);
      setSearchHistory((prev) => {
        const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 8);
        try {
          localStorage.setItem('travel_moods_search_history', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      saveRecentSearchItem({
        id: `query::${q.toLowerCase()}`,
        type: 'query',
        title: q,
        subtitle: 'Recent search',
        query: q,
      });
      return;
    }
    setIsMobileSearchFocused(false);
    searchInputRef.current?.blur();
    runSearch(q, true);
  };

  const clearSearch = useCallback(() => {
    searchSeqRef.current += 1;
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setSearchInput('');
    setActiveQuery('');
    setSearchResults(null);
    setSearchArtists([]);
    setSearchAlbums([]);
    setSearchPlaylists([]);
    setIsSearching(false);
    setShowSearchDropdown(false);
    searchInputRef.current?.blur();
  }, []);

  const personalizedSearch = useMemo(() => {
    const q = (activeQuery || searchInput).trim();
    const likedIds = new Set<string>();
    const likedKeys = new Set<string>();
    for (const t of likedSongs) {
      if (t.id) likedIds.add(t.id);
      if (t.track_id) likedIds.add(t.track_id);
      likedKeys.add(buildPersonalizedTrackKey(t));
    }
    const recentIds = new Set<string>();
    for (const t of playedHistory) {
      if (t.id) recentIds.add(t.id);
      if (t.track_id) recentIds.add(t.track_id);
    }
    const likedArtistSet = new Set<string>(
      likedArtists.map((a) => String(a?.name || '').trim().toLowerCase()).filter(Boolean)
    );
    return rankSearchResultsPersonalized(
      q,
      {
        tracks: searchResults || [],
        artists: searchArtists,
        albums: searchAlbums,
        playlists: searchPlaylists,
      },
      {
        likedSongIds: likedIds,
        likedTrackKeys: likedKeys,
        likedArtistNames: likedArtistSet,
        recentTrackIds: recentIds,
        preferredLanguages: userPreferences.preferredLanguages || [],
      }
    );
  }, [
    activeQuery,
    searchInput,
    searchResults,
    searchArtists,
    searchAlbums,
    searchPlaylists,
    likedSongs,
    likedArtists,
    playedHistory,
    userPreferences.preferredLanguages,
  ]);

  const localSuggestions = useMemo(() => {
    const q = searchInput.trim();
    if (!q) return { queries: [], instantTracks: [], instantArtists: [] };
    return buildLocalSearchSuggestions(q, {
      recentItems: recentSearchItems,
      searchHistory,
      likedSongs,
      playedHistory,
      likedArtists,
      offlineTracks,
      apiTracks: personalizedSearch.tracks,
      maxSuggestions: 5,
    });
  }, [
    searchInput,
    recentSearchItems,
    searchHistory,
    likedSongs,
    playedHistory,
    likedArtists,
    offlineTracks,
    personalizedSearch.tracks,
  ]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const hideDock = bottomNav === 'search' && isMobileSearchFocused && !hasMobileSubView;
    if (hideDock) {
      document.documentElement.dataset.tmSearchFocused = '1';
    } else {
      delete document.documentElement.dataset.tmSearchFocused;
    }
    return () => {
      delete document.documentElement.dataset.tmSearchFocused;
    };
  }, [bottomNav, isMobileSearchFocused, hasMobileSubView]);

  useEffect(() => {
    if (bottomNav !== 'search' && isMobileSearchFocused) {
      setIsMobileSearchFocused(false);
    }
  }, [bottomNav, isMobileSearchFocused]);

  const handleGoHome = useCallback(() => {
    const wasAlreadyHome =
      bottomNav === 'home' &&
      !hasMobileSubView &&
      !activeQuery &&
      !showCreateSheet;

    closeAllSubViews();
    clearSearch();
    setShowImportModal(false);
    setShowNamePrompt(false);
    setBottomNav('home');
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const resetScroll = () => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    resetScroll();
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(resetScroll);
    }
    if (wasAlreadyHome) {
      void refreshHomeFeed({ silent: true, force: true });
    } else if (Date.now() - lastFeedFetchAtRef.current > 45_000 || errorMsg) {
      void refreshHomeFeed({ silent: true, force: false });
    }
  }, [
    bottomNav,
    hasMobileSubView,
    activeQuery,
    showCreateSheet,
    closeAllSubViews,
    clearSearch,
    errorMsg,
    refreshHomeFeed,
  ]);

  useEffect(() => {
    const onAndroidBackPage = (e: Event) => {
      if (showDuoSheet) {
        setShowDuoSheet(false);
        e.preventDefault();
        return;
      }
      if (showProfileDrawer) {
        setShowProfileDrawer(false);
        e.preventDefault();
        return;
      }
      if (legalModalTab) {
        setLegalModalTab(null);
        e.preventDefault();
        return;
      }
      if (showEditPlaylistModal) {
        setShowEditPlaylistModal(false);
        e.preventDefault();
        return;
      }
      if (showImportModal) {
        setShowImportModal(false);
        e.preventDefault();
        return;
      }
      if (showNamePrompt) {
        setShowNamePrompt(false);
        e.preventDefault();
        return;
      }
      if (showOnboardingModal) {
        setShowOnboardingModal(false);
        e.preventDefault();
        return;
      }
      if (showAddToPlaylist) {
        setShowAddToPlaylist(false);
        e.preventDefault();
        return;
      }
      if (showAboutModal) {
        setShowAboutModal(false);
        e.preventDefault();
        return;
      }
      if (showArtistMoreMenu) {
        setShowArtistMoreMenu(false);
        e.preventDefault();
        return;
      }
      if (showFullScreenLyrics) {
        setShowFullScreenLyrics(false);
        setShowFullScreenQueue(false);
        e.preventDefault();
        return;
      }
      if (showLibrarySortSheet) {
        setShowLibrarySortSheet(false);
        e.preventDefault();
        return;
      }
      if (showCreateSheet) {
        setShowCreateSheet(false);
        e.preventDefault();
        return;
      }
      if (hasMobileSubView) {
        if (expandedShelf) {
          closeExpandedShelfWithSlide();
        } else if (showProfileView || profileSubView) {
          closeProfileWithSlide();
        } else {
          closeAllSubViews();
        }
        e.preventDefault();
        return;
      }
      if (bottomNav === 'search' && isMobileSearchFocused) {
        setIsMobileSearchFocused(false);
        searchInputRef.current?.blur();
        e.preventDefault();
        return;
      }
      if (activeQuery) {
        clearSearch();
        e.preventDefault();
        return;
      }
      if (bottomNav !== 'home') {
        handleGoHome();
        e.preventDefault();
      }
    };
    window.addEventListener('travel-moods-close-page-view', onAndroidBackPage);
    return () => window.removeEventListener('travel-moods-close-page-view', onAndroidBackPage);
  }, [
    showDuoSheet,
    legalModalTab,
    showProfileDrawer,
    showEditPlaylistModal,
    showImportModal,
    showNamePrompt,
    showOnboardingModal,
    showAddToPlaylist,
    showAboutModal,
    showArtistMoreMenu,
    showFullScreenLyrics,
    showLibrarySortSheet,
    showCreateSheet,
    hasMobileSubView,
    expandedShelf,
    showProfileView,
    profileSubView,
    isMobileSearchFocused,
    activeQuery,
    bottomNav,
    setShowProfileDrawer,
    closeProfileWithSlide,
    closeExpandedShelfWithSlide,
    closeAllSubViews,
    clearSearch,
    handleGoHome,
  ]);

  const renderMobileAvatarButton = () => (
    <button
      type="button"
      onClick={() => setShowProfileDrawer(true)}
      aria-label={user ? 'Open profile drawer' : 'Open account drawer'}
      className="w-8 h-8 rounded-full overflow-hidden shrink-0 bg-[#1f1f1f] flex items-center justify-center cursor-pointer active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
    >
      {user?.user_metadata?.avatar_url ? (
        <img
          src={user.user_metadata.avatar_url}
          alt="Profile"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      ) : user ? (
        <span className="w-full h-full bg-[#1ed760] text-black font-black text-xs flex items-center justify-center">
          {(user.email || 'U')[0].toUpperCase()}
        </span>
      ) : (
        <User className="w-4 h-4 text-white/80" />
      )}
    </button>
  );

  const renderMobileStatusBarScrim = (edgeClass = '-mx-4 sm:-mx-8') => (
    <div
      aria-hidden="true"
      className={`lg:hidden sticky top-0 z-40 h-[var(--tm-safe-top)] -mb-[var(--tm-safe-top)] ${edgeClass} pointer-events-none`}
    >
      <div className="h-[var(--tm-safe-top)] w-full bg-[#121212]" />
      <div className="h-3 w-full bg-gradient-to-b from-[#121212]/90 to-transparent" />
    </div>
  );

  const popularSongs = useMemo(() => {
    if (apiTracks.length > 0) return apiTracks;
    return TRACK_LIST;
  }, [apiTracks]);

  const recentSongs = useMemo(() => {
    const seen = new Set<string>();
    const combined: Track[] = [];
    const pushUnique = (list: Track[]) => {
      for (const t of list) {
        const key = (t.track_id || t.id || '').toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        combined.push(t);
      }
    };
    pushUnique(playedHistory);
    if (apiTracks.length > 8) {
      pushUnique(apiTracks.slice(8));
    } else if (playedHistory.length === 0) {
      pushUnique(xaliSeedTracks);
    }
    return combined;
  }, [playedHistory, apiTracks]);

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

  const feedbackMaps = useMemo(() => getArtistFeedbackMaps(), [feedbackTick, likedSongs.length, playedHistory.length]);

  const recommendedForTodayTracks = useMemo(() => {
    const recentArtistWeights = new Map<string, number>();
    for (const t of [...playedHistory.slice(0, 12), ...likedSongs.slice(0, 12)]) {
      const primary = (t.artist || '').split(',')[0]?.trim().toLowerCase();
      if (primary) {
        recentArtistWeights.set(primary, (recentArtistWeights.get(primary) || 0) + 1);
      }
    }

    const prefLangs =
      userPreferences.preferredLanguages.length > 0
        ? userPreferences.preferredLanguages
        : ['hindi', 'english'];

    const pool = [
      ...madeForYouTracks,
      ...followedArtistsTracks,
      ...apiTracks,
      ...TRACK_LIST,
    ];

    const seenKeys = new Set<string>();
    const scored: Array<{ track: Track; score: number }> = [];
    for (let i = 0; i < pool.length; i++) {
      const tr = pool[i];
      if (!tr?.title || HOME_VARIANT_BLOCK_RE.test(tr.title)) continue;
      if (!isTrackAllowedByLanguages(tr, prefLangs)) continue;
      const key = normalizeTrackKey(tr);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      const primary = (tr.artist || '').split(',')[0]?.trim().toLowerCase() || '';
      const fb = scoreTrackWithFeedback(tr, feedbackMaps.likeCountsByArtist, feedbackMaps.skipCountsByArtist);
      const recentBoost = recentArtistWeights.has(primary)
        ? Math.min(0.6, (recentArtistWeights.get(primary) || 0) * 0.16)
        : 0;
      const isAlreadyTopPlayed =
        playedHistory.length > 0 &&
        (playedHistory[0].track_id || playedHistory[0].id) === (tr.track_id || tr.id);
      const recencyPenalty = isAlreadyTopPlayed ? -0.15 : 0;
      scored.push({
        track: tr,
        score: fb + recentBoost + recencyPenalty - i * 0.002,
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map((item) => item.track).slice(0, 14);
  }, [
    madeForYouTracks,
    followedArtistsTracks,
    apiTracks,
    playedHistory,
    likedSongs,
    feedbackMaps,
    userPreferences.preferredLanguages,
    isTrackAllowedByLanguages,
  ]);

  useEffect(() => {
    registerKnownArtistRefs([
      ...topArtists,
      ...likedArtists,
      ...apiTracks.flatMap((t) => t.artistRefs || []),
      ...recommendedForTodayTracks.flatMap((t) => t.artistRefs || []),
      ...followedArtistsTracks.flatMap((t) => t.artistRefs || []),
      ...madeForYouTracks.flatMap((t) => t.artistRefs || []),
      ...(searchResults || []).flatMap((t) => t.artistRefs || []),
      ...searchArtists,
    ]);
  }, [
    topArtists,
    likedArtists,
    apiTracks,
    recommendedForTodayTracks,
    followedArtistsTracks,
    madeForYouTracks,
    searchResults,
    searchArtists,
  ]);

  const albumsFeaturingLikedSongs = useMemo(() => {
    const albumIdLookup = new Map<string, string>();
    for (const alb of topAlbums) {
      const clean = (alb.name || '')
        .replace(/\s*\([^)]*\)/g, '')
        .trim()
        .toLowerCase();
      if (clean) albumIdLookup.set(clean, alb.id);
    }

    const groups = new Map<
      string,
      {
        id?: string;
        name: string;
        artist: string;
        coverUrl: string;
        year: string;
        tracks: Track[];
        score: number;
      }
    >();

    const addCandidate = (track: Track, weight: number, explicitAlbumId?: string) => {
      const rawAlb = (track.album || '').trim();
      if (
        !rawAlb ||
        /^(single|unknown|travel moods hits|x@li playlist|playlist)$/i.test(rawAlb)
      ) {
        return;
      }
      const normKey = rawAlb.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
      if (!normKey) return;
      const matchedId = explicitAlbumId || albumIdLookup.get(normKey);
      const existing = groups.get(normKey);
      if (existing) {
        existing.score += weight;
        if (!existing.tracks.some((x) => (x.track_id || x.id) === (track.track_id || track.id))) {
          existing.tracks.push(track);
        }
        if (!existing.id && matchedId) existing.id = matchedId;
      } else {
        groups.set(normKey, {
          id: matchedId,
          name: rawAlb,
          artist: track.artist || 'Various Artists',
          coverUrl: track.coverUrl || '/pwa-512x512.png',
          year: track.year || '',
          tracks: [track],
          score: weight,
        });
      }
    };

    for (const t of likedSongs) addCandidate(t, 4);
    for (const t of playedHistory) addCandidate(t, 2);
    for (const t of followedArtistsTracks) addCandidate(t, 1.5);
    for (const t of recommendedForTodayTracks) addCandidate(t, 0.8);
    for (const t of popularSongs) addCandidate(t, 0.4);

    for (const alb of topAlbums) {
      const normKey = (alb.name || '').replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
      if (!normKey) continue;
      if (!groups.has(normKey)) {
        const albTrack = popularSongs.find(
          (p) => (p.album || '').trim().toLowerCase() === normKey
        );
        groups.set(normKey, {
          id: alb.id,
          name: alb.name,
          artist: alb.artist || 'Various Artists',
          coverUrl: alb.coverUrl || albTrack?.coverUrl || '/pwa-512x512.png',
          year: alb.year || '',
          tracks: albTrack ? [albTrack] : [],
          score: 0.25,
        });
      } else {
        const existing = groups.get(normKey)!;
        if (!existing.id) existing.id = alb.id;
      }
    }

    return Array.from(groups.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);
  }, [likedSongs, playedHistory, followedArtistsTracks, recommendedForTodayTracks, popularSongs, topAlbums]);

  type QuickPickItem = {
    id: string;
    kind: 'liked' | 'playlist' | 'artist' | 'track' | 'album' | 'mix';
    title: string;
    coverUrl?: string;
    gradient?: string;
    track?: Track;
    artist?: CatalogArtist;
    playlist?: CustomPlaylist;
    album?: { id?: string; name: string; tracks: Track[] };
    query?: string;
    ambientColor: string;
  };

  const quickPickItems = useMemo<QuickPickItem[]>(() => {
    const items: QuickPickItem[] = [];
    const usedKeys = new Set<string>();
    const normalizePickTitle = (title: string) =>
      title
        .replace(/\s*\([^)]*\)/g, '')
        .replace(/\s*\[[^\]]*\]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const pushItem = (item: QuickPickItem) => {
      if (items.length >= 8) return;
      const cleanTitle = item.title.trim().toLowerCase();
      const baseTitle = normalizePickTitle(item.title);
      const trackId = item.track ? (item.track.track_id || item.track.id || '').toLowerCase() : '';
      if (
        !cleanTitle ||
        usedKeys.has(cleanTitle) ||
        (baseTitle && usedKeys.has(`base:${baseTitle}`)) ||
        (trackId && usedKeys.has(`tid:${trackId}`)) ||
        usedKeys.has(item.id)
      ) {
        return;
      }
      usedKeys.add(cleanTitle);
      if (baseTitle) usedKeys.add(`base:${baseTitle}`);
      if (trackId) usedKeys.add(`tid:${trackId}`);
      usedKeys.add(item.id);
      items.push(item);
    };

    if (user || likedSongs.length > 0) {
      pushItem({
        id: 'qp-liked-songs',
        kind: 'liked',
        title: 'Liked Songs',
        gradient: 'from-[#450af5] via-[#6e46f5] to-[#c4efd9]',
        ambientColor: DEFAULT_LIKED_PALETTE.primaryHex,
      });
    }

    // Ranked frequent/recent tracks (penalizing heavily skipped artists)
    const countEntries = Object.values(playCounts) as Array<{
      track: Track;
      count: number;
      lastAt: number;
    }>;
    const frequentCandidates = countEntries
      .map((entry) => {
        const fb = scoreTrackWithFeedback(
          entry.track,
          feedbackMaps.likeCountsByArtist,
          feedbackMaps.skipCountsByArtist
        );
        const recencyHrs = Math.max(0, (Date.now() - entry.lastAt) / 3600000);
        const recencyBoost = 1 / (1 + recencyHrs / 12);
        return {
          track: entry.track,
          rank: entry.count * 1.3 + recencyBoost * 2 + fb,
        };
      })
      .filter((x) => x.track?.title && !HOME_VARIANT_BLOCK_RE.test(x.track.title) && x.rank > -0.6)
      .sort((a, b) => b.rank - a.rank);

    const recentMerged = [...frequentCandidates.map((x) => x.track), ...playedHistory];
    let addedTracks = 0;
    for (const tr of recentMerged) {
      if (addedTracks >= 3 || items.length >= 8) break;
      if (!tr?.title || tr.id === 'placeholder') continue;
      const cachedPal = getCachedCoverPalette(tr.coverUrl);
      pushItem({
        id: `qp-trk-${tr.track_id || tr.id}`,
        kind: 'track',
        title: tr.title,
        coverUrl: tr.coverUrl || '/pwa-512x512.png',
        track: tr,
        ambientColor: (cachedPal || buildSeedPalette(tr.title)).primaryHex,
      });
      addedTracks++;
    }

    for (const art of likedArtists.slice(0, 2)) {
      if (items.length >= 8) break;
      const cover =
        art.coverUrl && !art.coverUrl.includes('artist-default-')
          ? art.coverUrl
          : `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=1f1f1f&color=fff&size=128`;
      const cachedPal = getCachedCoverPalette(cover);
      pushItem({
        id: `qp-art-${art.id}`,
        kind: 'artist',
        title: art.name,
        coverUrl: cover,
        artist: art,
        ambientColor: (cachedPal || buildSeedPalette(art.name)).primaryHex,
      });
    }

    for (const pl of customPlaylists.slice(0, 2)) {
      if (items.length >= 8) break;
      const cover = pl.coverUrl || pl.tracks[0]?.coverUrl || '/pwa-512x512.png';
      const cachedPal = getCachedCoverPalette(cover);
      pushItem({
        id: `qp-pl-${pl.id}`,
        kind: 'playlist',
        title: pl.name,
        coverUrl: cover,
        playlist: pl,
        ambientColor: (cachedPal || buildSeedPalette(pl.name)).primaryHex,
      });
    }

    for (const alb of albumsFeaturingLikedSongs.slice(0, 2)) {
      if (items.length >= 8) break;
      const cachedPal = getCachedCoverPalette(alb.coverUrl);
      pushItem({
        id: `qp-alb-${alb.name.toLowerCase()}`,
        kind: 'album',
        title: alb.name,
        coverUrl: alb.coverUrl,
        album: { id: alb.id, name: alb.name, tracks: alb.tracks },
        ambientColor: (cachedPal || buildSeedPalette(alb.name)).primaryHex,
      });
    }

    for (const tr of [...recommendedForTodayTracks, ...popularSongs]) {
      if (items.length >= 8) break;
      if (!tr?.title || HOME_VARIANT_BLOCK_RE.test(tr.title)) continue;
      const cachedPal = getCachedCoverPalette(tr.coverUrl);
      pushItem({
        id: `qp-fill-${tr.track_id || tr.id}`,
        kind: 'track',
        title: tr.title,
        coverUrl: tr.coverUrl || '/pwa-512x512.png',
        track: tr,
        ambientColor: (cachedPal || buildSeedPalette(tr.title)).primaryHex,
      });
    }

    for (const art of topArtists) {
      if (items.length >= 8) break;
      const cachedPal = getCachedCoverPalette(art.coverUrl);
      pushItem({
        id: `qp-topart-${art.id}`,
        kind: 'artist',
        title: art.name,
        coverUrl: art.coverUrl,
        artist: art,
        ambientColor: (cachedPal || buildSeedPalette(art.name)).primaryHex,
      });
    }

    for (const alb of topAlbums) {
      if (items.length >= 8) break;
      const cachedPal = getCachedCoverPalette(alb.coverUrl);
      pushItem({
        id: `qp-topalb-${alb.id}`,
        kind: 'album',
        title: alb.name,
        coverUrl: alb.coverUrl,
        album: { id: alb.id, name: alb.name, tracks: [] },
        ambientColor: (cachedPal || buildSeedPalette(alb.name)).primaryHex,
      });
    }

    for (const tr of apiTracks) {
      if (items.length >= 8) break;
      if (!tr?.title || HOME_VARIANT_BLOCK_RE.test(tr.title)) continue;
      const cachedPal = getCachedCoverPalette(tr.coverUrl);
      pushItem({
        id: `qp-api-${tr.track_id || tr.id}`,
        kind: 'track',
        title: tr.title,
        coverUrl: tr.coverUrl || '/pwa-512x512.png',
        track: tr,
        ambientColor: (cachedPal || buildSeedPalette(tr.title)).primaryHex,
      });
    }

    for (const mix of featuredPlaylists) {
      if (items.length >= 8) break;
      pushItem({
        id: `qp-mix-${mix.id}`,
        kind: 'mix',
        title: mix.title,
        gradient: mix.gradient,
        query: mix.title,
        ambientColor: buildSeedPalette(mix.title).primaryHex,
      });
    }

    const fallbackTrendingMixes = [
      { id: 'qp-fb-top', title: 'Trending India Top Hits', gradient: 'from-emerald-800 via-teal-900 to-zinc-900', query: 'Hindi top hits' },
      { id: 'qp-fb-arijit', title: 'Arijit Singh Classics', gradient: 'from-sky-900 via-blue-950 to-zinc-900', query: 'Arijit Singh' },
      { id: 'qp-fb-lofi', title: 'Midnight Lo-Fi Mix', gradient: 'from-indigo-900 via-purple-950 to-zinc-900', query: 'Hindi lofi chill' },
      { id: 'qp-fb-party', title: 'Bollywood Party Mix', gradient: 'from-fuchsia-900 via-rose-950 to-zinc-900', query: 'Bollywood party hits' },
      { id: 'qp-fb-romance', title: 'Romantic Duets', gradient: 'from-rose-800 via-red-950 to-zinc-900', query: 'Hindi romantic hits' },
      { id: 'qp-fb-punjabi', title: 'Punjabi Pop & Bass', gradient: 'from-amber-800 via-orange-950 to-zinc-900', query: 'Diljit Dosanjh Punjabi hits' },
      { id: 'qp-fb-rahman', title: 'A.R. Rahman Essentials', gradient: 'from-teal-800 via-emerald-950 to-zinc-900', query: 'A.R. Rahman hits' },
      { id: 'qp-fb-workout', title: 'High Energy Workout', gradient: 'from-orange-800 via-red-950 to-zinc-900', query: 'Bollywood workout gym hits' },
    ];
    for (const fb of fallbackTrendingMixes) {
      if (items.length >= 8) break;
      pushItem({
        id: fb.id,
        kind: 'mix',
        title: fb.title,
        gradient: fb.gradient,
        query: fb.query,
        ambientColor: buildSeedPalette(fb.title).primaryHex,
      });
    }

    return items.slice(0, 8);
  }, [
    user,
    likedSongs.length,
    playCounts,
    playedHistory,
    likedArtists,
    customPlaylists,
    albumsFeaturingLikedSongs,
    recommendedForTodayTracks,
    popularSongs,
    apiTracks,
    topAlbums,
    topArtists,
    featuredPlaylists,
    feedbackMaps,
  ]);

  useEffect(() => {
    const idleTracks = quickPickItems
      .map((item) => item.track)
      .filter((t): t is Track => Boolean(t && t.id && t.id !== 'placeholder'));
    if (idleTracks.length > 0) {
      preWarmTracksAudio(idleTracks, 6);
    }

    let cancelled = false;
    for (const item of quickPickItems) {
      if (item.kind === 'liked' || !item.coverUrl || quickPickPalettes[item.id]) continue;
      extractCoverPalette(item.coverUrl, item.title).then((pal) => {
        if (cancelled) return;
        setQuickPickPalettes((prev) =>
          prev[item.id] === pal.primaryHex ? prev : { ...prev, [item.id]: pal.primaryHex }
        );
      });
    }
    return () => {
      cancelled = true;
    };
  }, [quickPickItems]);

  const activeAmbientGlow = hoveredQuickPickAmbient || DEFAULT_HOME_AMBIENT_HEX;

  type LibEntry = {
    key: string;
    kind: 'liked' | 'downloaded' | 'playlist' | 'artist' | 'album';
    title: string;
    subtitle: string;
    creator: string;
    pinned?: boolean;
    active?: boolean;
    coverUrl?: string;
    collageUrls?: string[];
    onTap: () => void;
    onDelete?: () => void;
  };

  const libraryOwnerName =
    user?.user_metadata?.full_name || (username ? `@${username}` : 'Travel Moods');

  const sortedLibraryEntries = (() => {
    const rawEntries: LibEntry[] = [];
    if (libraryFilter === 'all' || libraryFilter === 'playlists') {
      if (user || likedSongs.length > 0) {
        rawEntries.push({
          key: 'lib-liked',
          kind: 'liked',
          title: 'Liked Songs',
          subtitle: `Playlist • ${likedSongs.length} ${likedSongs.length === 1 ? 'song' : 'songs'}`,
          creator: libraryOwnerName,
          pinned: true,
          active: showLikedView,
          onTap: () => {
            if (!requireAuth('Please sign up or sign in to view Liked Songs.')) return;
            clearSearch();
            setSelectedArtist(null);
            setSelectedCollection(null);
            setActivePlaylistId(null);
            setExpandedShelf(null);
            setShowDownloadedView(false);
            setPublicProfile(null);
            setShowLikedView(true);
          },
        });
      }
    }
    if (
      libraryFilter === 'downloaded' ||
      ((libraryFilter === 'all' || libraryFilter === 'playlists') && offlineTracks.length > 0)
    ) {
      rawEntries.push({
        key: 'lib-downloaded',
        kind: 'downloaded',
        title: 'Downloaded Songs',
        subtitle: `Offline • ${offlineTracks.length} ${offlineTracks.length === 1 ? 'song' : 'songs'}`,
        creator: 'Saved on device',
        pinned: true,
        active: showDownloadedView,
        onTap: () => {
          clearSearch();
          setSelectedArtist(null);
          setSelectedCollection(null);
          setActivePlaylistId(null);
          setExpandedShelf(null);
          setShowLikedView(false);
          setShowProfileView(false);
          setPublicProfile(null);
          setShowDownloadedView(true);
        },
      });
    }
    if (user && (libraryFilter === 'all' || libraryFilter === 'playlists')) {
      const orderedPls =
        librarySortBy === 'recently_added' ? [...customPlaylists].reverse() : customPlaylists;
      for (const pl of orderedPls) {
        const trackUrls = pl.tracks.map((t) => t.coverUrl).filter((u): u is string => Boolean(u));
        rawEntries.push({
          key: `lib-pl-${pl.id}`,
          kind: 'playlist',
          title: pl.name,
          subtitle: `Playlist • ${libraryOwnerName} • ${pl.tracks.length} ${pl.tracks.length === 1 ? 'song' : 'songs'}`,
          creator: libraryOwnerName,
          active: activePlaylistId === pl.id,
          coverUrl: pl.coverUrl || trackUrls[0],
          collageUrls: !pl.coverUrl && trackUrls.length >= 4 ? trackUrls.slice(0, 4) : undefined,
          onTap: () => {
            clearSearch();
            setShowLikedView(false);
            setShowDownloadedView(false);
            setExpandedShelf(null);
            setSelectedArtist(null);
            setSelectedCollection(null);
            setPublicProfile(null);
            setActivePlaylistId(pl.id);
          },
          onDelete: () => handleDeletePlaylist(pl.id),
        });
      }
    }
    if (libraryFilter === 'all' || libraryFilter === 'artists') {
      const artistSource =
        likedArtists.length > 0 ? likedArtists : libraryFilter === 'artists' ? topArtists : [];
      const orderedArtists =
        librarySortBy === 'recently_added' ? [...artistSource].reverse() : artistSource;
      for (const art of orderedArtists) {
        rawEntries.push({
          key: `lib-art-${art.id}`,
          kind: 'artist',
          title: art.name,
          subtitle: 'Artist',
          creator: art.name,
          active: selectedArtist?.id === art.id,
          coverUrl: art.coverUrl,
          onTap: () => {
            clearSearch();
            setShowLikedView(false);
            setShowDownloadedView(false);
            setActivePlaylistId(null);
            setExpandedShelf(null);
            setPublicProfile(null);
            openArtistProfile(art.id);
          },
        });
      }
    }
    if (libraryFilter === 'albums') {
      const orderedAlbums = librarySortBy === 'recently_added' ? [...topAlbums].reverse() : topAlbums;
      for (const alb of orderedAlbums) {
        rawEntries.push({
          key: `lib-alb-${alb.id}`,
          kind: 'album',
          title: alb.name,
          subtitle: `Album • ${alb.artist || 'Various Artists'}`,
          creator: alb.artist || 'Various Artists',
          active: selectedCollection?.id === alb.id,
          coverUrl: alb.coverUrl,
          onTap: () => {
            clearSearch();
            setShowLikedView(false);
            setShowDownloadedView(false);
            setActivePlaylistId(null);
            setExpandedShelf(null);
            setPublicProfile(null);
            openAlbumDetails(alb.id);
          },
        });
      }
    }

    const qLower = librarySearchText.trim().toLowerCase();
    const filtered = qLower
      ? rawEntries.filter(
          (item) =>
            item.title.toLowerCase().includes(qLower) ||
            item.subtitle.toLowerCase().includes(qLower) ||
            item.creator.toLowerCase().includes(qLower)
        )
      : rawEntries;

    return [...filtered].sort((a, b) => {
      if (librarySortBy === 'alphabetical') return a.title.localeCompare(b.title);
      if (librarySortBy === 'creator') {
        return a.creator.localeCompare(b.creator) || a.title.localeCompare(b.title);
      }
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return 0;
    });
  })();

  const librarySortLabelMap: Record<typeof librarySortBy, string> = {
    recents: 'Recents',
    recently_added: 'Recently Added',
    alphabetical: 'Alphabetical',
    creator: 'Creator',
  };

  const renderLibEntryThumb = (item: LibEntry, sizeClass: string, iconSizeClass = 'w-5 h-5') => {
    if (item.kind === 'liked') {
      return (
        <div
          className={`${sizeClass} rounded bg-gradient-to-br from-[#450af5] via-[#6e55f7] to-[#c4efd9] flex items-center justify-center shrink-0 shadow-md`}
        >
          <Heart className={`${iconSizeClass} text-white fill-white`} />
        </div>
      );
    }
    if (item.kind === 'downloaded') {
      return (
        <div
          className={`${sizeClass} rounded bg-gradient-to-br from-[#006450] to-[#0c8a66] flex items-center justify-center shrink-0 shadow-md`}
        >
          <Download className={`${iconSizeClass} text-white`} />
        </div>
      );
    }
    if (item.collageUrls && item.collageUrls.length >= 4) {
      return (
        <div
          className={`${sizeClass} rounded overflow-hidden grid grid-cols-2 grid-rows-2 shrink-0 bg-[#282828]`}
        >
          {item.collageUrls.map((u, i) => (
            <img key={i} src={u} alt="" loading="lazy" className="w-full h-full object-cover" />
          ))}
        </div>
      );
    }
    if (item.coverUrl) {
      return (
        <img
          src={item.coverUrl}
          alt={item.title}
          loading="lazy"
          className={`${sizeClass} ${
            item.kind === 'artist' ? 'rounded-full' : 'rounded'
          } object-cover shrink-0 bg-[#282828]`}
        />
      );
    }
    return (
      <div
        className={`${sizeClass} ${
          item.kind === 'artist' ? 'rounded-full' : 'rounded'
        } bg-[#282828] flex items-center justify-center shrink-0`}
      >
        <Music className={`${iconSizeClass} text-[#b3b3b3]`} />
      </div>
    );
  };

  const renderSkeletonGrid = (
    count: number,
    variant: 'cards' | 'rows' | 'grid' = 'cards'
  ) => {
    if (variant === 'rows') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {Array.from({ length: count }).map((_, i) => (
            <div
              key={i}
              className="p-2.5 rounded-lg bg-[#181818] flex items-center gap-3"
            >
              <div className="w-12 h-12 rounded-md tm-shimmer-bg shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 rounded tm-shimmer-bg w-3/4" />
                <div className="h-2.5 rounded tm-shimmer-bg w-1/2" />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (variant === 'grid') {
      return (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
          {Array.from({ length: count }).map((_, i) => (
            <div
              key={i}
              className="h-12 sm:h-14 rounded-[4px] bg-white/[0.06] flex items-center gap-2.5 overflow-hidden pr-3"
            >
              <div className="w-12 h-12 sm:w-14 sm:h-14 tm-shimmer-bg shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 rounded tm-shimmer-bg w-4/5" />
                <div className="h-2.5 rounded tm-shimmer-bg w-1/2" />
              </div>
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
        {Array.from({ length: count }).map((_, i) => (
          <div
            key={i}
            className="w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 space-y-2.5"
          >
            <div className="w-full aspect-square rounded-md tm-shimmer-bg" />
            <div className="space-y-1.5">
              <div className="h-3.5 rounded tm-shimmer-bg w-4/5" />
              <div className="h-3 rounded tm-shimmer-bg w-3/5" />
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <>
      {/* Spotify-Style Desktop Global Top Nav Bar (64px, #000000) */}
      <header className="hidden lg:flex fixed top-0 inset-x-0 z-30 h-16 bg-black px-6 items-center justify-between gap-4 text-white">
        {/* Left: Minimal Brand Emblem + Moods | Music Switcher */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleGoHome}
            className="w-8 h-8 rounded-full bg-[#1ed760] text-black flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 transition-transform"
            title="Travel Moods"
            aria-label="Travel Moods Home"
          >
            <svg className="w-[18px] h-[18px]" viewBox="32 30 44 44" fill="currentColor" aria-hidden="true">
              <rect x="37.6" y="51" width="7.6" height="19" rx="2.6" />
              <rect x="50.2" y="34" width="7.6" height="36" rx="2.6" />
              <rect x="62.8" y="43" width="7.6" height="27" rx="2.6" />
            </svg>
          </button>
          <div className="flex items-center bg-[#1f1f1f] p-0.5 rounded-full">
            <button
              type="button"
              onClick={() => onTabChange?.('moods')}
              className="px-3 py-1 rounded-full text-xs font-bold text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
            >
              Moods
            </button>
            <button
              type="button"
              onClick={() => onTabChange?.('music')}
              className="px-3 py-1 rounded-full text-xs font-bold bg-white text-black cursor-pointer"
            >
              Music
            </button>
          </div>
        </div>

        {/* Center: 48px Home Button + 474px Clean Search Pill */}
        <div className="flex items-center gap-2 flex-1 max-w-[530px] justify-center">
          <button
            type="button"
            aria-label="Home"
            onClick={handleGoHome}
            className="w-12 h-12 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            title="Home"
          >
            <Home className="w-5 h-5 text-white" />
          </button>

          <form ref={searchContainerRef} onSubmit={handleSearch} className="relative flex-1 max-w-[474px] w-full">
            <Search className="w-5 h-5 text-[#b3b3b3] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={desktopSearchInputRef}
              id="tm-search-input"
              name="search"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={searchInput}
              onFocus={() => setShowSearchDropdown(true)}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setDropdownActiveIdx(-1);
                setShowSearchDropdown(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setShowSearchDropdown(false);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setShowSearchDropdown(true);
                  const maxIdx = Math.min(8, (searchResults?.length || 0) + 2);
                  setDropdownActiveIdx((prev) => (prev < maxIdx ? prev + 1 : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const maxIdx = Math.min(8, (searchResults?.length || 0) + 2);
                  setDropdownActiveIdx((prev) => (prev > 0 ? prev - 1 : maxIdx));
                }
              }}
              placeholder="What do you want to play?"
              className="w-full h-12 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] focus:bg-[#242424] border border-transparent focus:border-white/40 pl-12 pr-20 text-sm text-white placeholder:text-[#b3b3b3] focus:outline-none transition-colors"
            />
            {!searchInput ? (
              <div className="flex items-center gap-1 absolute right-3 top-1/2 -translate-y-1/2">
                <button
                  type="button"
                  onClick={handleVoiceSearch}
                  aria-label="Voice search"
                  title="Voice Search"
                  className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                    isListeningVoice
                      ? 'bg-[#1ed760] text-black animate-pulse'
                      : 'text-[#b3b3b3] hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 absolute right-3 top-1/2 -translate-y-1/2">
                <button
                  type="button"
                  onClick={handleVoiceSearch}
                  aria-label="Voice search"
                  title="Voice Search"
                  className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                    isListeningVoice
                      ? 'bg-[#1ed760] text-black animate-pulse'
                      : 'text-[#b3b3b3] hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    clearSearch();
                    setDropdownActiveIdx(-1);
                    setShowSearchDropdown(true);
                  }}
                  className="p-1 text-[#b3b3b3] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Spotify-Style Solid Opaque Search Dropdown */}
            {showSearchDropdown && (
              <div
                data-testid="tm-search-dropdown"
                className="absolute left-0 right-0 top-[calc(100%+8px)] bg-[#242424] rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.88)] border border-white/10 z-50 overflow-hidden"
              >
                {!searchInput.trim() ? (
                  <div className="p-2">
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-sm font-bold text-white">Recent searches</span>
                    </div>
                    {recentSearchItems.length > 0 ? (
                      <div className="max-h-[380px] overflow-y-auto space-y-0.5">
                        {recentSearchItems.map((entry) => (
                          <div
                            key={entry.id}
                            onClick={() => {
                              setShowSearchDropdown(false);
                              if (entry.type === 'song' && entry.track) {
                                saveRecentSearchItem(entry);
                                onPlayQueue([entry.track], 0, 'Recent search');
                              } else if (entry.type === 'artist' && entry.artistId) {
                                saveRecentSearchItem(entry);
                                openArtistProfile(entry.artistId);
                              } else if (entry.type === 'album' && entry.albumId) {
                                saveRecentSearchItem(entry);
                                openAlbumDetails(entry.albumId, 'album');
                              } else if (entry.type === 'playlist' && entry.playlistId) {
                                saveRecentSearchItem(entry);
                                openAlbumDetails(entry.playlistId, 'playlist');
                              } else if (entry.query || entry.title) {
                                const term = entry.query || entry.title;
                                setSearchInput(term);
                                runSearch(term, true);
                              }
                            }}
                            className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-[#333333] cursor-pointer group transition-colors"
                          >
                            {entry.type === 'query' ? (
                              <div className="w-11 h-11 rounded-full bg-[#333333] flex items-center justify-center shrink-0">
                                <Search className="w-4 h-4 text-[#b3b3b3]" />
                              </div>
                            ) : (
                              <div
                                className={`relative w-11 h-11 overflow-hidden shrink-0 bg-[#333333] ${
                                  entry.type === 'artist' ? 'rounded-full' : 'rounded-md'
                                }`}
                              >
                                <img
                                  src={getThumbCoverUrl(entry.coverUrl, '150x150') || '/pwa-512x512.png'}
                                  alt={entry.title}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => handleThumbFallbackError(e, entry.coverUrl)}
                                  className="w-full h-full object-cover"
                                />
                                {entry.type === 'song' && (
                                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                    <Play className="w-4 h-4 text-white fill-current" />
                                  </div>
                                )}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white truncate">{entry.title}</p>
                              <p className="text-xs text-[#b3b3b3] truncate">{entry.subtitle}</p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove ${entry.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeRecentSearchItem(entry.id);
                              }}
                              className="p-1.5 rounded-full text-[#b3b3b3] hover:text-white hover:bg-white/10 opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                        <div className="px-3 pt-3 pb-1.5">
                          <button
                            type="button"
                            onClick={clearAllRecentSearches}
                            className="px-4 py-1.5 rounded-full border border-[#727272] hover:border-white hover:scale-[1.02] text-xs font-bold text-white cursor-pointer transition-all"
                          >
                            Clear recent searches
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="px-3 py-6 text-xs text-[#b3b3b3] text-center">
                        Search for songs, artists, or albums.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-2 max-h-[460px] overflow-y-auto space-y-0.5">
                    {/* Spotify Keyboard Hint Bar */}
                    <div className="hidden sm:flex items-center justify-between px-3 py-1.5 text-[11px] text-[#b3b3b3] border-b border-white/10 mb-1">
                      <span className="flex items-center gap-1.5">
                        <kbd className="px-1.5 py-0.5 rounded bg-[#333333] text-white font-mono text-[10px]">↑</kbd>
                        <kbd className="px-1.5 py-0.5 rounded bg-[#333333] text-white font-mono text-[10px]">↓</kbd>
                        <span>Navigate</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <kbd className="px-1.5 py-0.5 rounded bg-[#333333] text-white font-mono text-[10px]">Enter</kbd>
                        <span>Search</span>
                      </span>
                    </div>

                    {/* Public @username profile jump shortcut */}
                    {searchInput.trim().startsWith('@') && searchInput.trim().length >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowSearchDropdown(false);
                          openPublicProfile(searchInput.trim());
                        }}
                        className="w-full flex items-center gap-3 px-3 py-2 rounded-lg bg-[#1ed760]/15 hover:bg-[#1ed760]/25 text-left cursor-pointer transition-colors mb-1"
                      >
                        <UserPlus className="w-4 h-4 text-[#1ed760] shrink-0" />
                        <span className="text-sm font-semibold text-white truncate">
                          View public profile {searchInput.trim()}
                        </span>
                      </button>
                    )}

                    {/* Bold-Prefixed Autocomplete Query Suggestions */}
                    {localSuggestions.queries.slice(0, 4).map((suggObj, sIdx) => {
                      const sugg = suggObj.query;
                      return (
                        <button
                          key={`sugg-${sIdx}-${sugg}`}
                          type="button"
                          onClick={() => {
                            setSearchInput(sugg);
                            setShowSearchDropdown(false);
                            runSearch(sugg, true);
                          }}
                          className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left cursor-pointer transition-colors ${
                            dropdownActiveIdx === sIdx ? 'bg-[#333333]' : 'hover:bg-[#333333]'
                          }`}
                        >
                          <Search className="w-4 h-4 text-[#b3b3b3] shrink-0" />
                          <span className="text-sm text-[#d4d4d4] truncate">
                            {suggObj.prefixLen > 0 ? (
                              <>
                                <strong className="font-bold text-white">{sugg.slice(0, suggObj.prefixLen)}</strong>
                                {sugg.slice(suggObj.prefixLen)}
                              </>
                            ) : (
                              sugg
                            )}
                          </span>
                        </button>
                      );
                    })}

                    {/* Matching Artists */}
                    {personalizedSearch.artists.slice(0, 2).map((art) => (
                      <div
                        key={`dd-art-${art.id}`}
                        onClick={() => {
                          saveRecentSearchItem({
                            id: `artist::${art.id}`,
                            type: 'artist',
                            title: art.name,
                            subtitle: 'Artist',
                            coverUrl: art.coverUrl,
                            artistId: art.id,
                          });
                          setShowSearchDropdown(false);
                          openArtistProfile(art.id);
                        }}
                        className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-[#333333] cursor-pointer transition-colors"
                      >
                        <img
                          src={art.coverUrl || '/pwa-512x512.png'}
                          alt={art.name}
                          className="w-11 h-11 rounded-full object-cover shrink-0 bg-[#333333]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-white truncate flex items-center gap-1">
                            <span className="truncate">{art.name}</span>
                            <BadgeCheck className="w-3.5 h-3.5 text-[#3d91f4] shrink-0" />
                          </p>
                          <p className="text-xs text-[#b3b3b3] truncate">Artist</p>
                        </div>
                      </div>
                    ))}

                    {/* Matching Movies & Albums */}
                    {(() => {
                      const qLow = searchInput.trim().toLowerCase();
                      const matchedAlbs =
                        personalizedSearch.albums.length > 0
                          ? personalizedSearch.albums.slice(0, 3)
                          : topAlbums
                              .filter((a) => `${a.name} ${a.subtitle || a.artist || ''}`.toLowerCase().includes(qLow))
                              .slice(0, 2);
                      return matchedAlbs.map((alb) => {
                        const subText =
                          (alb as { subtitle?: string; artist?: string }).artist ||
                          (alb as { subtitle?: string }).subtitle ||
                          alb.year ||
                          '';
                        return (
                          <div
                            key={`dd-alb-${alb.id}`}
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `album::${alb.id}`,
                                type: 'album',
                                title: alb.name,
                                subtitle: `Album • ${subText || 'Album'}`,
                                coverUrl: alb.coverUrl,
                                albumId: alb.id,
                              });
                              setShowSearchDropdown(false);
                              openAlbumDetails(alb.id, 'album');
                            }}
                            className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-[#333333] cursor-pointer transition-colors"
                          >
                            <img
                              src={alb.coverUrl || '/pwa-512x512.png'}
                              alt={alb.name}
                              className="w-11 h-11 rounded-md object-cover shrink-0 bg-[#333333]"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white truncate">{alb.name}</p>
                              <p className="text-xs text-[#b3b3b3] truncate">
                                Movie / Album{subText ? ` • ${subText}` : ''}
                              </p>
                            </div>
                          </div>
                        );
                      });
                    })()}

                    {/* Live Matching Songs with + / green Check */}
                    {isSearching && personalizedSearch.tracks.length === 0 ? (
                      <div className="space-y-1.5 px-3 py-2">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-md tm-shimmer-bg shrink-0" />
                            <div className="flex-1 space-y-1.5">
                              <div className="h-3.5 w-2/3 rounded tm-shimmer-bg" />
                              <div className="h-3 w-1/2 rounded tm-shimmer-bg" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : personalizedSearch.tracks.length > 0 ? (
                      personalizedSearch.tracks.slice(0, 6).map((t) => {
                        const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                        const isCurrent = currentTrackId === t.id;
                        return (
                          <div
                            key={`dd-song-${t.id}`}
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `song::${t.track_id || t.id}`,
                                type: 'song',
                                title: t.title,
                                subtitle: `Song • ${t.artist}`,
                                coverUrl: t.coverUrl,
                                track: t,
                              });
                              setShowSearchDropdown(false);
                              onPlayQueue([t], 0, `Search: ${searchInput.trim()}`);
                            }}
                            className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-[#333333] cursor-pointer group transition-colors"
                          >
                            <div className="relative w-11 h-11 rounded-md overflow-hidden shrink-0 bg-[#333333]">
                              <img
                                src={t.coverUrl || '/pwa-512x512.png'}
                                alt={t.title}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Play className="w-4 h-4 text-white fill-current" />
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className={`text-sm font-semibold truncate ${isCurrent ? 'text-[#1ed760]' : 'text-white'}`}>
                                {t.title}
                              </p>
                              <p className="text-xs text-[#b3b3b3] truncate">
                                Song •{' '}
                                <ArtistLinks
                                  artist={t.artist}
                                  artistRefs={t.artistRefs}
                                  onOpenArtist={openArtistProfileFromLink}
                                  onAfterNavigate={() => setShowSearchDropdown(false)}
                                />
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={isLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLikeFromRow(t);
                              }}
                              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform hover:scale-105 ${
                                isLiked
                                  ? 'bg-[#1ed760] text-black'
                                  : 'border border-[#b3b3b3] text-[#b3b3b3] hover:border-white hover:text-white'
                              }`}
                            >
                              {isLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        );
                      })
                    ) : (
                      <p className="px-3 py-4 text-xs text-[#b3b3b3] text-center">
                        No matches for &ldquo;{searchInput.trim()}&rdquo;
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </form>
        </div>

        {/* Right: Unlimited pill + Install App + Bell + Compact 32px Profile Avatar */}
        <div className="flex items-center gap-2.5 shrink-0 relative">
          <button
            type="button"
            onClick={() => {
              closeAllSubViews();
              setShowToolsView(true);
            }}
            className="hidden xl:inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-white hover:bg-neutral-100 hover:scale-105 text-black text-xs font-bold cursor-pointer transition-all"
            title="Unlimited Features & Tools"
          >
            <span>Unlimited</span>
          </button>
          {!isNativeCapacitor() && (
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden xl:inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-bold text-[#b3b3b3] hover:text-white hover:scale-105 transition-all"
              title="Install Android App via GitHub Releases"
            >
              <ArrowDownCircle className="w-4 h-4" />
              <span>Install App</span>
            </a>
          )}
          <div className="relative">
            <button
              type="button"
              aria-label="What's new"
              onClick={() => setShowNotificationsPopover((prev) => !prev)}
              className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                showNotificationsPopover
                  ? 'bg-[#2a2a2a] text-white'
                  : 'hover:bg-[#1f1f1f] text-[#b3b3b3] hover:text-white'
              }`}
              title="What's new"
            >
              <Bell className="w-4 h-4" />
            </button>
            {showNotificationsPopover && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-10 w-72 rounded-xl bg-[#242424] border border-white/10 shadow-2xl p-3 space-y-2.5 z-50 text-white"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Updates &amp; Activity</span>
                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setShowNotificationsPopover(false)}
                    className="p-1 rounded-full hover:bg-white/10 text-[#b3b3b3] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotificationsPopover(false);
                      closeAllSubViews();
                      setExpandedShelf('recent');
                    }}
                    className="w-full p-2 rounded-lg bg-white/5 hover:bg-white/10 text-left cursor-pointer transition-colors"
                  >
                    <p className="font-semibold text-white">Listening History</p>
                    <p className="text-[11px] text-[#b3b3b3]">
                      {recentSongs.length} recently played tracks synced
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotificationsPopover(false);
                      closeAllSubViews();
                      setShowToolsView(true);
                    }}
                    className="w-full p-2 rounded-lg bg-white/5 hover:bg-white/10 text-left cursor-pointer transition-colors"
                  >
                    <p className="font-semibold text-white">App Tools, EQ &amp; Updates</p>
                    <p className="text-[11px] text-[#b3b3b3]">
                      Manage cache, battery settings &amp; APK/OTA updates
                    </p>
                  </button>
                </div>
              </div>
            )}
          </div>
          {user && rightSidebarCollapsed && hasActiveTrack && (
            <button
              type="button"
              aria-label="Open Now Playing panel"
              onClick={openRightSidebar}
              className="hidden lg:flex w-8 h-8 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] items-center justify-center text-[#b3b3b3] hover:text-white cursor-pointer"
              title="Show Now Playing View"
            >
              <PanelRightOpen className="w-4 h-4" />
            </button>
          )}
          {user ? (
            <button
              type="button"
              onClick={() => onOpenAuth?.('signin')}
              aria-label={user.email || 'Account'}
              className="w-10 h-10 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] flex items-center justify-center cursor-pointer transition-colors shrink-0"
              title={user.user_metadata?.full_name || user.email || 'Account'}
            >
              {user.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Profile"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-[#1ed760] text-black flex items-center justify-center text-xs font-bold">
                  {(user.email || 'U')[0].toUpperCase()}
                </span>
              )}
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth?.('signup')}
                className="px-2 py-1.5 text-sm font-bold text-[#b3b3b3] hover:text-white hover:scale-105 cursor-pointer transition-all"
              >
                Sign up
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth?.('signin')}
                className="px-7 py-2 rounded-full bg-white hover:bg-neutral-100 hover:scale-105 text-black text-sm font-bold cursor-pointer transition-transform"
              >
                Log in
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Desktop 3-Column Shell (#000000 outer frame, 8px panel gaps, resizable 300px | 1fr | 280px) */}
      <div
        style={
          {
            '--tm-left': `${effectiveLeftSidebarWidth + 16}px`,
            '--tm-right':
              !rightSidebarCollapsed && (hasActiveTrack || isDesktopRightViewport)
                ? `${effectiveRightSidebarWidth + 16}px`
                : '44px',
          } as React.CSSProperties
        }
        className={`lg:fixed lg:top-16 lg:inset-x-0 lg:bottom-0 lg:overflow-hidden lg:bg-black lg:p-2 lg:flex lg:gap-2 ${
          hasActiveTrack || hasBottomBanner ? 'lg:pb-[76px]' : 'lg:pb-2'
        }`}
      >
        {/* Left "Your Library" Sidebar (300px default, 72px collapsed, 460px expanded, #121212 rounded-lg overflow-hidden) */}
        <aside
          style={{ width: effectiveLeftSidebarWidth }}
          className={`hidden lg:flex shrink-0 h-full bg-[#121212] rounded-lg flex-col overflow-hidden text-white ${
            resizingSide === 'left' ? '' : 'transition-[width] duration-200'
          }`}
        >
          {/* Header Row: Collapse/Icon + Your Library + Create Pill + Expand */}
          <div
            className={`h-14 shrink-0 flex items-center ${
              sidebarCollapsed ? 'px-3 justify-center' : 'px-4 justify-between gap-2'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) {
                  setSidebarCollapsed(false);
                } else {
                  setSidebarCollapsed(true);
                  setLibraryExpanded(false);
                }
              }}
              className="flex items-center gap-2.5 min-w-0 text-[#b3b3b3] hover:text-white transition-colors cursor-pointer group/libhdr"
              title={sidebarCollapsed ? 'Expand Your Library' : 'Collapse Your Library'}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-5 h-5" />
              ) : (
                <>
                  <PanelLeftClose className="w-4 h-4 shrink-0 text-[#b3b3b3] group-hover/libhdr:text-white transition-colors" />
                  <span className="text-[15px] font-bold text-white whitespace-nowrap">
                    Your Library
                  </span>
                </>
              )}
            </button>
            {!sidebarCollapsed && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label="Create playlist"
                  onClick={() => {
                    if (!requireAuth('Please sign up or sign in to create a playlist.', 'signup')) return;
                    setShowCreateSheet(true);
                  }}
                  className="px-3.5 h-8 rounded-full bg-[#1f1f1f] hover:bg-[#2a2a2a] flex items-center gap-1.5 text-[13px] font-bold text-white whitespace-nowrap cursor-pointer transition-colors"
                  title="Create playlist or import"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Create</span>
                </button>
                <button
                  type="button"
                  aria-label={libraryExpanded ? 'Shrink Your Library' : 'Expand Your Library'}
                  onClick={() => setLibraryExpanded((prev) => !prev)}
                  className={`w-8 h-8 rounded-full hover:bg-[#1f1f1f] flex items-center justify-center cursor-pointer transition-colors ${
                    libraryExpanded ? 'text-[#1ed760]' : 'text-[#b3b3b3] hover:text-white'
                  }`}
                  title={libraryExpanded ? 'Show less' : 'Show more'}
                >
                  {libraryExpanded ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Filter Pills Row: [✕] + Active White Pill OR [Playlists] [Artists] [Albums] */}
          {!sidebarCollapsed && (
            <div className="px-3 pb-2 shrink-0 flex items-center gap-2 overflow-x-auto no-scrollbar">
              {libraryFilter !== 'all' ? (
                <>
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => setLibraryFilter('all')}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-[#b3b3b3] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    title="Clear filter"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLibraryFilter('all')}
                    className="h-8 px-3 rounded-full text-[13px] font-semibold bg-white text-black shrink-0 cursor-pointer flex items-center capitalize"
                  >
                    {libraryFilter}
                  </button>
                </>
              ) : (
                (
                  [
                    { id: 'playlists', label: 'Playlists' },
                    { id: 'artists', label: 'Artists' },
                    { id: 'albums', label: 'Albums' },
                    ...(offlineTracks.length > 0
                      ? [{ id: 'downloaded' as const, label: 'Downloaded' }]
                      : []),
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setLibraryFilter(chip.id)}
                    className="h-8 px-3 rounded-full text-[13px] font-normal bg-white/10 hover:bg-white/[0.18] text-white shrink-0 cursor-pointer transition-colors flex items-center whitespace-nowrap"
                  >
                    {chip.label}
                  </button>
                ))
              )}
            </div>
          )}

          {/* Sub-Toolbar: Search 🔍 + Recents ☰ Sort & View-As Menu (Pic 3 & Pic 4) */}
          {!sidebarCollapsed && (
            <div className="px-3 pb-1.5 shrink-0 flex items-center justify-between gap-2 relative">
              {librarySearchOpen ? (
                <div className="flex-1 min-w-0 relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-[#b3b3b3] absolute left-2.5 pointer-events-none" />
                  <input
                    ref={desktopLibSearchInputRef}
                    type="text"
                    value={librarySearchText}
                    onChange={(e) => setLibrarySearchText(e.target.value)}
                    placeholder="Search in Your Library"
                    className="w-full h-8 rounded bg-[#242424] text-xs text-white placeholder:text-[#b3b3b3] pl-8 pr-7 focus:outline-none focus:ring-1 focus:ring-white/25"
                  />
                  <button
                    type="button"
                    aria-label="Close library search"
                    onClick={() => {
                      setLibrarySearchText('');
                      setLibrarySearchOpen(false);
                    }}
                    className="absolute right-1.5 p-1 text-[#b3b3b3] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label="Search in Your Library"
                  onClick={() => {
                    setLibrarySearchOpen(true);
                    window.requestAnimationFrame(() => desktopLibSearchInputRef.current?.focus());
                  }}
                  className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-[#b3b3b3] hover:text-white cursor-pointer transition-colors shrink-0"
                  title="Search in Your Library"
                >
                  <Search className="w-4 h-4" />
                </button>
              )}

              <div ref={desktopSortMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={showDesktopSortMenu}
                  aria-label="Sort by and view options"
                  onClick={() => setShowDesktopSortMenu((prev) => !prev)}
                  className="flex items-center gap-1.5 px-1.5 py-1 rounded text-[13px] font-medium text-[#b3b3b3] hover:text-white hover:scale-[1.02] cursor-pointer transition-all"
                >
                  <span>{librarySortLabelMap[librarySortBy]}</span>
                  <List className="w-4 h-4" />
                </button>

                {showDesktopSortMenu && (
                  <div
                    role="menu"
                    className="absolute right-0 top-9 z-50 w-[216px] p-2 rounded-lg bg-[#1f1f1f] border border-white/10 shadow-[0_12px_32px_rgba(0,0,0,0.75)] text-left"
                  >
                    <p className="px-3 py-1.5 text-xs font-semibold text-[#b3b3b3]">Sort by</p>
                    <div className="space-y-0.5">
                      {(
                        [
                          { id: 'recents', label: 'Recents' },
                          { id: 'recently_added', label: 'Recently Added' },
                          { id: 'alphabetical', label: 'Alphabetical' },
                          ...(libraryFilter !== 'artists'
                            ? [{ id: 'creator' as const, label: 'Creator' }]
                            : []),
                        ] as const
                      ).map((opt) => {
                        const selected = librarySortBy === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setLibrarySortBy(opt.id);
                              setShowDesktopSortMenu(false);
                            }}
                            className="w-full h-8 px-3 rounded-md hover:bg-[#2a2a2a] flex items-center justify-between gap-2 text-sm cursor-pointer transition-colors"
                          >
                            <span className={selected ? 'text-[#1ed760] font-semibold' : 'text-white'}>
                              {opt.label}
                            </span>
                            {selected && <Check className="w-4 h-4 text-[#1ed760] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-1.5 pt-2 border-t border-white/10">
                      <p className="px-3 py-1 text-xs font-semibold text-[#b3b3b3]">View as</p>
                      <div className="grid grid-cols-4 gap-1 px-1 pt-1">
                        <button
                          type="button"
                          aria-label="Compact list"
                          title="Compact list"
                          onClick={() => {
                            setLibraryViewMode('compact-list');
                            setShowDesktopSortMenu(false);
                          }}
                          className={`h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                            libraryViewMode === 'compact-list'
                              ? 'bg-[#2a2a2a] text-[#1ed760]'
                              : 'text-[#b3b3b3] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <svg viewBox="0 0 16 16" className="w-4 h-4 fill-current" aria-hidden="true">
                            <path d="M1 2.75A.75.75 0 0 1 1.75 2h12.5a.75.75 0 0 1 0 1.5H1.75A.75.75 0 0 1 1 2.75zm0 5A.75.75 0 0 1 1.75 7h12.5a.75.75 0 0 1 0 1.5H1.75A.75.75 0 0 1 1 7.75zM1.75 12a.75.75 0 0 0 0 1.5h12.5a.75.75 0 0 0 0-1.5H1.75z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          aria-label="Default list"
                          title="Default list"
                          onClick={() => {
                            setLibraryViewMode('list');
                            setShowDesktopSortMenu(false);
                          }}
                          className={`h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                            libraryViewMode === 'list'
                              ? 'bg-[#2a2a2a] text-[#1ed760]'
                              : 'text-[#b3b3b3] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <List className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Compact grid"
                          title="Compact grid"
                          onClick={() => {
                            setLibraryViewMode('compact-grid');
                            setShowDesktopSortMenu(false);
                          }}
                          className={`h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                            libraryViewMode === 'compact-grid'
                              ? 'bg-[#2a2a2a] text-[#1ed760]'
                              : 'text-[#b3b3b3] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <svg viewBox="0 0 16 16" className="w-4 h-4 fill-current" aria-hidden="true">
                            <path d="M1 1h3.5v3.5H1V1zm5.25 0h3.5v3.5h-3.5V1zM11.5 1H15v3.5h-3.5V1zM1 6.25h3.5v3.5H1v-3.5zm5.25 0h3.5v3.5h-3.5v-3.5zm5.25 0H15v3.5h-3.5v-3.5zM1 11.5h3.5V15H1v-3.5zm5.25 0h3.5V15h-3.5v-3.5zm5.25 0H15V15h-3.5v-3.5z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          aria-label="Default grid"
                          title="Default grid"
                          onClick={() => {
                            setLibraryViewMode('grid');
                            setShowDesktopSortMenu(false);
                          }}
                          className={`h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                            libraryViewMode === 'grid'
                              ? 'bg-[#2a2a2a] text-[#1ed760]'
                              : 'text-[#b3b3b3] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <LayoutGrid className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Library Body */}
          <div
            className={`flex-1 overflow-y-auto px-2 pb-3 npv-scrollbar ${
              !user && libraryFilter === 'all' ? 'flex flex-col justify-between gap-4' : 'space-y-0.5'
            }`}
          >
            <div>
              {sortedLibraryEntries.length > 0 && (
                sidebarCollapsed ? (
                  <div className="space-y-1.5 flex flex-col items-center pt-1">
                    {sortedLibraryEntries.map((item) => (
                      <button
                        key={`sidecol-${item.key}`}
                        type="button"
                        onClick={item.onTap}
                        title={item.title}
                        className={`w-12 h-12 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                          item.active ? 'ring-2 ring-[#1ed760]' : 'hover:opacity-85'
                        }`}
                      >
                        {renderLibEntryThumb(item, 'w-12 h-12')}
                      </button>
                    ))}
                  </div>
                ) : libraryViewMode === 'compact-list' ? (
                  <div className="space-y-0.5">
                    {sortedLibraryEntries.map((item) => (
                      <div
                        key={`dside-${item.key}`}
                        className={`w-full h-8 px-2 rounded flex items-center justify-between gap-2 group transition-colors ${
                          item.active ? 'bg-[#242424]' : 'hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={item.onTap}
                          className="min-w-0 flex-1 flex items-center gap-1.5 text-left cursor-pointer"
                        >
                          {item.pinned && (
                            <Pin className="w-3 h-3 text-[#1ed760] fill-current shrink-0 rotate-45" />
                          )}
                          <span className="text-[13px] font-medium text-white truncate">
                            {item.title}
                          </span>
                          {libraryFilter !== 'artists' && (
                            <span className="text-[11px] text-[#b3b3b3] truncate shrink-0">
                              • {item.kind === 'artist' ? 'Artist' : item.kind === 'album' ? 'Album' : 'Playlist'}
                            </span>
                          )}
                        </button>
                        {item.onDelete && (
                          <button
                            type="button"
                            aria-label={`Delete ${item.title}`}
                            onClick={item.onDelete}
                            className="p-1 text-[#b3b3b3] hover:text-red-400 opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : libraryViewMode === 'compact-grid' ? (
                  <div
                    className={`grid gap-2 px-1 pt-1 ${
                      libraryExpanded ? 'grid-cols-4' : 'grid-cols-3'
                    }`}
                  >
                    {sortedLibraryEntries.map((item) => (
                      <button
                        key={`dside-${item.key}`}
                        type="button"
                        onClick={item.onTap}
                        title={item.title}
                        className={`p-1 rounded-md cursor-pointer transition-colors group ${
                          item.active ? 'bg-[#242424]' : 'hover:bg-[#1f1f1f]'
                        }`}
                      >
                        {renderLibEntryThumb(item, 'w-full aspect-square')}
                      </button>
                    ))}
                  </div>
                ) : libraryViewMode === 'grid' ? (
                  <div
                    className={`grid gap-2 px-1 pt-1 ${
                      libraryExpanded ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {sortedLibraryEntries.map((item) => (
                      <button
                        key={`dside-${item.key}`}
                        type="button"
                        onClick={item.onTap}
                        className={`p-2 rounded-lg text-left space-y-1.5 cursor-pointer transition-colors ${
                          item.active ? 'bg-[#242424]' : 'hover:bg-[#1f1f1f]'
                        }`}
                      >
                        {renderLibEntryThumb(item, 'w-full aspect-square', 'w-7 h-7')}
                        <p className="text-[13px] font-semibold text-white truncate">{item.title}</p>
                        {libraryFilter !== 'artists' && (
                          <p className="text-[11px] text-[#b3b3b3] truncate flex items-center gap-1">
                            {item.pinned && (
                              <Pin className="w-3 h-3 text-[#1ed760] fill-current shrink-0 rotate-45" />
                            )}
                            <span className="truncate">{item.subtitle}</span>
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {sortedLibraryEntries.map((item) => (
                      <div
                        key={`dside-${item.key}`}
                        className={`w-full h-16 px-2 rounded-md flex items-center gap-3 group transition-colors ${
                          item.active ? 'bg-[#242424]' : 'hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={item.onTap}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          title={item.title}
                        >
                          {renderLibEntryThumb(item, 'w-12 h-12')}
                          <div className="min-w-0 flex-1">
                            <p className="text-[15px] font-semibold text-white truncate">
                              {item.title}
                            </p>
                            {libraryFilter !== 'artists' && (
                              <p className="text-[13px] text-[#b3b3b3] truncate flex items-center gap-1 mt-0.5">
                                {item.pinned && (
                                  <Pin className="w-3 h-3 text-[#1ed760] fill-current shrink-0 rotate-45" />
                                )}
                                <span className="truncate">{item.subtitle}</span>
                              </p>
                            )}
                          </div>
                        </button>
                        {item.onDelete && (
                          <button
                            type="button"
                            aria-label={`Delete ${item.title}`}
                            onClick={item.onDelete}
                            className="p-1.5 rounded-full text-[#b3b3b3] hover:text-red-400 opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )
              )}

              {sortedLibraryEntries.length === 0 && librarySearchText.trim() && !sidebarCollapsed && (
                <p className="px-3 py-6 text-xs text-[#b3b3b3] text-center">
                  No matches for &ldquo;{librarySearchText.trim()}&rdquo;
                </p>
              )}

              {!user && libraryFilter === 'all' && !sidebarCollapsed && !librarySearchText.trim() && (
                <div className="space-y-3 pt-2">
                  <div className="mx-1 p-4 rounded-lg bg-[#1f1f1f] space-y-2.5">
                    <p className="text-sm font-bold text-white">Create your first playlist</p>
                    <p className="text-xs text-[#b3b3b3]">It&apos;s easy, we&apos;ll help you</p>
                    <button
                      type="button"
                      onClick={() => onRequireAuth?.('Please sign up or sign in to create playlists.', 'signup')}
                      className="px-4 py-1.5 rounded-full bg-white hover:scale-105 text-black text-xs font-bold cursor-pointer transition-transform"
                    >
                      Create playlist
                    </button>
                  </div>

                  <div className="mx-1 p-4 rounded-lg bg-[#1f1f1f] space-y-2.5">
                    <p className="text-sm font-bold text-white">Let&apos;s find some playlists to follow</p>
                    <p className="text-xs text-[#b3b3b3]">We&apos;ll keep you updated on new releases</p>
                    <button
                      type="button"
                      onClick={() => {
                        clearSearch();
                        closeAllSubViews();
                        setExpandedShelf('albums');
                      }}
                      className="px-4 py-1.5 rounded-full bg-white hover:scale-105 text-black text-xs font-bold cursor-pointer transition-transform"
                    >
                      Browse playlists
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!user && !sidebarCollapsed && (
              <div className="px-3 pt-2 pb-1 space-y-3.5 text-[11px] text-[#b3b3b3]">
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 leading-relaxed">
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('partners')}
                    className="hover:text-white cursor-pointer"
                  >
                    Our Partners
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('cookies')}
                    className="hover:text-white cursor-pointer"
                  >
                    Cookies
                  </button>
                  <a
                    href="/privacy"
                    onClick={(e) => {
                      e.preventDefault();
                      window.dispatchEvent(
                        new CustomEvent('travel-moods-open-legal-page', { detail: 'privacy' })
                      );
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    Privacy Policy
                  </a>
                  <a
                    href="/terms"
                    onClick={(e) => {
                      e.preventDefault();
                      window.dispatchEvent(
                        new CustomEvent('travel-moods-open-legal-page', { detail: 'terms' })
                      );
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    Terms
                  </a>
                  <a
                    href="/dmca"
                    onClick={(e) => {
                      e.preventDefault();
                      window.dispatchEvent(
                        new CustomEvent('travel-moods-open-legal-page', { detail: 'dmca' })
                      );
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    DMCA
                  </a>
                  <a
                    href="/status"
                    onClick={(e) => {
                      e.preventDefault();
                      window.dispatchEvent(
                        new CustomEvent('travel-moods-open-legal-page', { detail: 'status' })
                      );
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    Status
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      closeAllSubViews();
                      setShowToolsView(true);
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    Tools &amp; EQ
                  </button>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-white"
                  >
                    GitHub
                  </a>
                  {!isNativeCapacitor() && (
                    <a
                      href={GITHUB_RELEASES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-white"
                    >
                      Android APK
                    </a>
                  )}
                  <span className="text-[#8f8f8f]">Travel Moods Player</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextLang = selectedVibe === 'all' ? 'retro' : 'all';
                    setSelectedVibe(nextLang);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#727272] hover:border-white hover:scale-105 text-xs font-bold text-white cursor-pointer transition-all"
                  title="Language"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>English</span>
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Spotify-Style Left Resizable Divider */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Your Library sidebar"
          onMouseDown={(e) => startPanelResize('left', e)}
          onDoubleClick={() => {
            setSidebarCollapsed(false);
            setLibraryExpanded(false);
            setLeftSidebarWidth(300);
            try {
              localStorage.setItem('travel_moods_left_width_v2', '300');
            } catch {
              // Ignore
            }
          }}
          className="hidden lg:flex w-2 -mx-1 z-20 cursor-col-resize items-center justify-center group select-none shrink-0"
          title="Drag to resize (double-click to reset)"
        >
          <div
            className={`w-[1px] h-full rounded-full transition-colors ${
              resizingSide === 'left' ? 'bg-white' : 'bg-transparent group-hover:bg-white/45'
            }`}
          />
        </div>

        {/* Center Main Feed Panel (#121212) */}
        <div className="contents lg:relative lg:flex lg:flex-1 lg:min-w-0 lg:h-full lg:rounded-lg lg:bg-[#121212] lg:overflow-hidden lg:flex-col">
        <div
          ref={scrollContainerRef}
          className={`fixed inset-x-0 top-0 bottom-0 z-20 lg:z-auto lg:relative lg:pt-0 lg:flex-1 lg:min-h-0 bg-[#121212] overflow-y-auto overflow-x-hidden no-scrollbar lg:scrollbar-auto ${
            activeQuery
              ? 'pt-[max(0.55rem,var(--tm-safe-top))] [@media(max-height:500px)]:pt-[max(0.35rem,var(--tm-safe-top))]'
              : 'pt-0'
          }`}
        >
          {activeQuery && renderMobileStatusBarScrim('')}
          {/* Mobile Home Sticky Header (Pinned Left Avatar + Spotify Left Fade + Scrollable Green Chips) */}
          {!activeQuery && (
            <div className="flex lg:hidden sticky top-0 z-30 bg-[#121212] pt-[calc(max(8px,var(--tm-safe-top))+4px)] [@media(max-height:500px)]:pt-[max(4px,var(--tm-safe-top))] pb-1.5 pl-3.5 pr-1 items-center gap-1">
              <div className="shrink-0 z-20">{renderMobileAvatarButton()}</div>
              <div className="relative flex-1 min-w-0 flex items-center">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-0 bottom-0 w-3 z-10 bg-gradient-to-r from-[#121212] to-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 top-0 bottom-0 w-3.5 z-10 bg-gradient-to-l from-[#121212] to-transparent"
                />
                <div
                  ref={mobileChipsScrollRef}
                  data-tm-chips-scroll="true"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap pl-1.5 pr-3.5 py-2.5 -my-2"
                >
                  <button
                    key="mob-chip-all"
                    type="button"
                    onClick={() => setSelectedVibe('all')}
                    className={`h-8 px-3.5 rounded-full text-[13px] shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95 [-webkit-tap-highlight-color:transparent] ${
                      selectedVibe === 'all'
                        ? 'bg-[#1ed760] text-black font-bold'
                        : 'bg-[#232323] text-white font-medium hover:bg-[#2a2a2a]'
                    }`}
                  >
                    All
                  </button>
                  <DuoChip
                    variant="mobile"
                    isActive={Boolean(duo.session)}
                    isConnected={duo.connectionState === 'connected'}
                    partnerName={duo.partnerMember?.display_name}
                    unreadCount={duo.unreadCount}
                    onClick={() => setShowDuoSheet(true)}
                  />
                  {[
                    { id: 'romance', label: 'Romance' },
                    { id: 'party', label: 'Party' },
                    { id: 'lofi', label: 'Lo-Fi' },
                    { id: 'sad', label: 'Sad' },
                    { id: 'workout', label: 'Workout' },
                    { id: 'retro', label: 'Retro' },
                  ].map((chip) => (
                    <button
                      key={`mob-chip-${chip.id}`}
                      type="button"
                      onClick={() => setSelectedVibe(chip.id)}
                      className={`h-8 px-3.5 rounded-full text-[13px] shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95 [-webkit-tap-highlight-color:transparent] ${
                        selectedVibe === chip.id
                          ? 'bg-[#1ed760] text-black font-bold'
                          : 'bg-[#232323] text-white font-medium hover:bg-[#2a2a2a]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {/* Spotify-Style Ambient Top Backdrop (muted charcoal at rest -> smooth 1s ease color fade on Quick-Pick hover) */}
          <div
            data-tm-home-ambient="true"
            aria-hidden="true"
            style={{
              backgroundColor: activeAmbientGlow,
              transition: 'background-color 1s ease',
            }}
            className="pointer-events-none absolute inset-x-0 top-0 h-[256px]"
          >
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(0, 0, 0, 0.6) 0%, #121212 100%)',
              }}
            />
          </div>
          <div
            className={`relative z-10 max-w-[1600px] mx-auto px-3.5 sm:px-6 lg:px-10 pt-1.5 lg:pt-4 ${
              hasBottomBanner ? 'pb-[calc(var(--tm-content-pb)+68px)]' : 'pb-[var(--tm-content-pb)]'
            } lg:pb-10 ${
              showLikedView ||
              showDownloadedView ||
              Boolean(publicProfile) ||
              publicProfileLoading ||
              Boolean(publicProfileError) ||
              showProfileView ||
              Boolean(profileSubView) ||
              showAdminUsersView ||
              expandedShelf ||
              activeCustomPlaylist ||
              sharedPlaylistView ||
              selectedArtist ||
              selectedCollection
                ? 'lg:hidden'
                : ''
            }`}
          >
        {/* Home Header: Desktop Filter Chips (kept outside space-y-5 so mobile adds zero top phantom gap) */}
        {!activeQuery && (
          <div className="hidden lg:flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap pt-2.5 pb-1.5 -mt-1.5 lg:mb-4">
            <button
              key="desk-chip-all"
              type="button"
              onClick={() => setSelectedVibe('all')}
              className={`h-8 px-3 rounded-full text-sm shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer ${
                selectedVibe === 'all'
                  ? 'bg-white text-black font-semibold'
                  : 'bg-white/10 text-white font-normal hover:bg-white/[0.18]'
              }`}
            >
              All
            </button>
            <DuoChip
              variant="desktop"
              isActive={Boolean(duo.session)}
              isConnected={duo.connectionState === 'connected'}
              partnerName={duo.partnerMember?.display_name}
              unreadCount={duo.unreadCount}
              onClick={() => setShowDuoSheet(true)}
            />
            {[
              { id: 'romance', label: 'Romance' },
              { id: 'party', label: 'Party' },
              { id: 'lofi', label: 'Lo-Fi' },
              { id: 'sad', label: 'Sad' },
              { id: 'workout', label: 'Workout' },
              { id: 'retro', label: 'Retro' },
            ].map((chip) => (
              <button
                key={`desk-chip-${chip.id}`}
                type="button"
                onClick={() => setSelectedVibe(chip.id)}
                className={`h-8 px-3 rounded-full text-sm shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer ${
                  selectedVibe === chip.id
                    ? 'bg-white text-black font-semibold'
                    : 'bg-white/10 text-white font-normal hover:bg-white/[0.18]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {errorMsg && networkStatus.connected && (
          <div className="mb-4 p-3 rounded-xl bg-amber-950/50 border border-amber-500/35 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => {
                bootBackoffAttemptRef.current = 0;
                void loadInitialMusic(selectedVibe, undefined, { silent: apiTracks.length > 0 });
              }}
              className="flex items-center gap-1 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${isFeedRefreshing ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Spotify-Style Search Results View (when active on Home) */}
        {activeQuery && bottomNav === 'home' && (
          <section className="space-y-6 pb-8">
            {/* Filter Pills + Clear */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                {(['all', 'songs', 'albums', 'artists', 'playlists'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSearchFilter(tab)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                      searchFilter === tab
                        ? 'bg-white text-black font-bold'
                        : 'bg-[#2a2a2a] text-white hover:bg-[#333333]'
                    }`}
                  >
                    {tab === 'all'
                      ? 'All'
                      : tab === 'songs'
                        ? 'Songs'
                        : tab === 'albums'
                          ? 'Movies & Albums'
                          : tab === 'playlists'
                            ? 'Playlists'
                            : 'Artists'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={clearSearch}
                className="text-xs font-semibold text-[#b3b3b3] hover:text-white cursor-pointer"
              >
                Clear search
              </button>
            </div>

            {isSearching && (!personalizedSearch.tracks.length && !personalizedSearch.artists.length) ? (
              renderSkeletonGrid(8, 'rows')
            ) : personalizedSearch.tracks.length > 0 || personalizedSearch.artists.length > 0 || personalizedSearch.albums.length > 0 || personalizedSearch.playlists.length > 0 ? (
              <div className="space-y-7">
                {/* Top Result + Songs Split (Spotify 'All' View) */}
                {searchFilter === 'all' && personalizedSearch.tracks.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Top Result Hero Card (Dynamic: Artist / Song / Album / Playlist) */}
                    <div className="lg:col-span-5 space-y-3">
                      <h2 className="text-xl font-bold text-white tracking-tight">Top result</h2>
                      {(() => {
                        const topEnt: TopSearchEntity | null =
                          personalizedSearch.topEntity ||
                          (personalizedSearch.tracks[0]
                            ? { kind: 'song', track: personalizedSearch.tracks[0], score: 100 }
                            : null);
                        if (!topEnt) return null;
                        if (topEnt.kind === 'artist') {
                          const art = topEnt.artist;
                          return (
                            <div
                              onClick={() => {
                                saveRecentSearchItem({
                                  id: `artist::${art.id}`,
                                  type: 'artist',
                                  title: art.name,
                                  subtitle: 'Artist',
                                  coverUrl: art.coverUrl,
                                  artistId: art.id,
                                });
                                openArtistProfile(art.id);
                              }}
                              className="relative p-5 rounded-xl bg-[#181818] hover:bg-[#282828] transition-colors cursor-pointer group space-y-4"
                            >
                              <img
                                src={art.coverUrl || '/pwa-512x512.png'}
                                alt={art.name}
                                className="w-24 h-24 rounded-full object-cover shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
                              />
                              <div className="min-w-0 pr-14">
                                <h3 className="text-2xl sm:text-3xl font-black truncate text-white flex items-center gap-2">
                                  <span className="truncate">{art.name}</span>
                                  <BadgeCheck className="w-6 h-6 text-[#3d91f4] shrink-0" />
                                </h3>
                                <p className="text-xs sm:text-sm text-[#b3b3b3] mt-1">
                                  <span className="text-white/90 font-medium">Artist</span>
                                </p>
                              </div>
                              <span className="absolute bottom-5 right-5 w-12 h-12 rounded-full bg-[#1ed760] hover:scale-105 text-black flex items-center justify-center shadow-xl transition-transform">
                                <Play className="w-5 h-5 fill-current ml-0.5" />
                              </span>
                            </div>
                          );
                        }
                        if (topEnt.kind === 'album') {
                          const alb = topEnt.album;
                          return (
                            <div
                              onClick={() => {
                                saveRecentSearchItem({
                                  id: `album::${alb.id}`,
                                  type: 'album',
                                  title: alb.name,
                                  subtitle: `Album • ${alb.artist || 'Album'}`,
                                  coverUrl: alb.coverUrl,
                                  albumId: alb.id,
                                });
                                openAlbumDetails(alb.id, 'album');
                              }}
                              className="relative p-5 rounded-xl bg-[#181818] hover:bg-[#282828] transition-colors cursor-pointer group space-y-4"
                            >
                              <img
                                src={alb.coverUrl || '/pwa-512x512.png'}
                                alt={alb.name}
                                className="w-24 h-24 rounded-lg object-cover shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
                              />
                              <div className="min-w-0 pr-14">
                                <h3 className="text-2xl sm:text-3xl font-black truncate text-white">{alb.name}</h3>
                                <p className="text-xs sm:text-sm text-[#b3b3b3] mt-1 truncate">
                                  <span className="text-white/90 font-medium">Album</span> • {alb.artist || alb.year}
                                </p>
                              </div>
                              <span className="absolute bottom-5 right-5 w-12 h-12 rounded-full bg-[#1ed760] hover:scale-105 text-black flex items-center justify-center shadow-xl transition-transform">
                                <Play className="w-5 h-5 fill-current ml-0.5" />
                              </span>
                            </div>
                          );
                        }
                        if (topEnt.kind === 'playlist') {
                          const pl = topEnt.playlist;
                          return (
                            <div
                              onClick={() => {
                                saveRecentSearchItem({
                                  id: `playlist::${pl.id}`,
                                  type: 'playlist',
                                  title: pl.name,
                                  subtitle: pl.subtitle || 'Playlist',
                                  coverUrl: pl.coverUrl,
                                  playlistId: pl.id,
                                });
                                openAlbumDetails(pl.id, 'playlist');
                              }}
                              className="relative p-5 rounded-xl bg-[#181818] hover:bg-[#282828] transition-colors cursor-pointer group space-y-4"
                            >
                              <img
                                src={pl.coverUrl || '/pwa-512x512.png'}
                                alt={pl.name}
                                className="w-24 h-24 rounded-lg object-cover shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
                              />
                              <div className="min-w-0 pr-14">
                                <h3 className="text-2xl sm:text-3xl font-black truncate text-white">{pl.name}</h3>
                                <p className="text-xs sm:text-sm text-[#b3b3b3] mt-1 truncate">
                                  <span className="text-white/90 font-medium">Playlist</span> • {pl.subtitle}
                                </p>
                              </div>
                              <span className="absolute bottom-5 right-5 w-12 h-12 rounded-full bg-[#1ed760] hover:scale-105 text-black flex items-center justify-center shadow-xl transition-transform">
                                <Play className="w-5 h-5 fill-current ml-0.5" />
                              </span>
                            </div>
                          );
                        }
                        const top = topEnt.track;
                        const isTopActive = currentTrackId === top.id;
                        const isTopLiked = likedSongs.some((x) => isSameTrack(x, top));
                        return (
                          <div
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `song::${top.track_id || top.id}`,
                                type: 'song',
                                title: top.title,
                                subtitle: `Song • ${top.artist}`,
                                coverUrl: top.coverUrl,
                                track: top,
                              });
                              onPlayQueue([top], 0, `Search: ${activeQuery}`);
                            }}
                            className="relative p-5 rounded-xl bg-[#181818] hover:bg-[#282828] transition-colors cursor-pointer group space-y-4"
                          >
                            <img
                              src={top.coverUrl || '/pwa-512x512.png'}
                              alt={top.title}
                              className="w-24 h-24 rounded-lg object-cover shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
                            />
                            <div className="min-w-0 pr-14">
                              <h3 className={`text-2xl sm:text-3xl font-black truncate ${isTopActive ? 'text-[#1ed760]' : 'text-white'}`}>
                                {top.title}
                              </h3>
                              <p className="text-xs sm:text-sm text-[#b3b3b3] mt-1 truncate">
                                <span className="text-white/90 font-medium">Song</span> •{' '}
                                <ArtistLinks
                                  artist={top.artist}
                                  artistRefs={top.artistRefs}
                                  onOpenArtist={openArtistProfileFromLink}
                                />
                              </p>
                            </div>
                            <div className="absolute bottom-5 right-5 flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={isTopLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLikeFromRow(top);
                                }}
                                className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                                  isTopLiked
                                    ? 'bg-[#1ed760] text-black'
                                    : 'border border-[#b3b3b3] text-[#b3b3b3] hover:border-white hover:text-white opacity-0 group-hover:opacity-100'
                                }`}
                              >
                                {isTopLiked ? <Check className="w-4 h-4 stroke-[3]" /> : <Plus className="w-4 h-4" />}
                              </button>
                              <span className="w-12 h-12 rounded-full bg-[#1ed760] hover:scale-105 text-black flex items-center justify-center shadow-xl transition-transform">
                                <Play className="w-5 h-5 fill-current ml-0.5" />
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Top 4 Songs List */}
                    <div className="lg:col-span-7 space-y-3">
                      <h2 className="text-xl font-bold text-white tracking-tight">Songs</h2>
                      <div className="space-y-1">
                        {personalizedSearch.tracks.slice(0, 4).map((t, idx) => {
                          const isActive = currentTrackId === t.id;
                          const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                          return (
                            <div
                              key={`top-song-${t.id}-${idx}`}
                              onClick={() => onPlayQueue([t], 0, `Search: ${activeQuery}`)}
                              className="flex items-center gap-3 px-2.5 py-2 rounded-lg hover:bg-white/10 cursor-pointer group transition-colors"
                            >
                              <div className="relative w-10 h-10 rounded overflow-hidden shrink-0 bg-[#282828]">
                                <img src={t.coverUrl || '/pwa-512x512.png'} alt={t.title} className="w-full h-full object-cover" />
                                <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                  <Play className="w-4 h-4 text-white fill-current" />
                                </div>
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                                  {t.title}
                                </p>
                                <p className="text-xs text-[#b3b3b3] truncate">
                                  <ArtistLinks
                                    artist={t.artist}
                                    artistRefs={t.artistRefs}
                                    onOpenArtist={openArtistProfileFromLink}
                                  />
                                </p>
                              </div>
                              <button
                                type="button"
                                aria-label={isLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLikeFromRow(t);
                                }}
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-opacity ${
                                  isLiked
                                    ? 'bg-[#1ed760] text-black opacity-100'
                                    : 'border border-[#b3b3b3] text-[#b3b3b3] hover:border-white hover:text-white opacity-0 group-hover:opacity-100'
                                }`}
                              >
                                {isLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                              </button>
                              <span className="text-xs text-[#b3b3b3] tabular-nums w-10 text-right shrink-0">
                                {t.duration && t.duration !== '0:00' ? t.duration : '--:--'}
                              </span>
                              <button
                                type="button"
                                title="Add to My Playlist"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSaveTrackToFirstPlaylist(t);
                                }}
                                className="p-1.5 rounded-full text-[#b3b3b3] hover:text-white opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
                              >
                                <ListPlus className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Movies & Albums Section */}
                {(searchFilter === 'all' || searchFilter === 'albums') && personalizedSearch.albums.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xl font-bold text-white tracking-tight">Movies &amp; Albums</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      {personalizedSearch.albums.map((alb) => (
                        <div
                          key={`sr-alb-${alb.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => openAlbumDetails(alb.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openAlbumDetails(alb.id);
                            }
                          }}
                          className="p-3 rounded-lg bg-[#181818] hover:bg-[#282828] text-left transition-colors group cursor-pointer"
                        >
                          <div className="relative w-full aspect-square rounded-md overflow-hidden mb-3 bg-[#282828] shadow-lg">
                            <img
                              src={alb.coverUrl || '/pwa-512x512.png'}
                              alt={alb.name}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-white truncate">{alb.name}</p>
                          <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                            {alb.year ? `${alb.year} • ` : ''}
                            {alb.artist ? (
                              <ArtistLinks
                                artist={alb.artist}
                                onOpenArtist={openArtistProfileFromLink}
                              />
                            ) : (
                              'Album'
                            )}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Playlists Section */}
                {(searchFilter === 'all' || searchFilter === 'playlists') && personalizedSearch.playlists.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xl font-bold text-white tracking-tight">Playlists</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      {personalizedSearch.playlists.map((pl) => (
                        <button
                          key={`sr-pl-${pl.id}`}
                          type="button"
                          onClick={() => openAlbumDetails(pl.id, 'playlist')}
                          className="p-3 rounded-lg bg-[#181818] hover:bg-[#282828] text-left transition-colors group cursor-pointer"
                        >
                          <div className="relative w-full aspect-square rounded-md overflow-hidden mb-3 bg-[#282828] shadow-lg">
                            <img
                              src={pl.coverUrl || '/pwa-512x512.png'}
                              alt={pl.name}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                          <p className="text-xs text-[#b3b3b3] truncate mt-0.5">{pl.subtitle || 'Playlist'}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Artists Section */}
                {(searchFilter === 'all' || searchFilter === 'artists') && personalizedSearch.artists.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xl font-bold text-white tracking-tight">Artists</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      {personalizedSearch.artists.map((art) => (
                        <button
                          key={`sr-art-${art.id}`}
                          type="button"
                          onClick={() => openArtistProfile(art.id)}
                          className="p-3 rounded-lg bg-[#181818] hover:bg-[#282828] text-left transition-colors group cursor-pointer"
                        >
                          <div className="relative w-full aspect-square rounded-full overflow-hidden mb-3 bg-[#282828] shadow-lg">
                            <img
                              src={art.coverUrl || '/pwa-512x512.png'}
                              alt={art.name}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-white truncate">{art.name}</p>
                          <p className="text-xs text-[#b3b3b3] truncate mt-0.5">Artist</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Full Songs List */}
                {(searchFilter === 'all' || searchFilter === 'songs') && personalizedSearch.tracks.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xl font-bold text-white tracking-tight">
                      {searchFilter === 'songs' ? 'Songs' : 'More songs'}
                    </h2>
                    <div className="space-y-1">
                      {(searchFilter === 'songs' ? personalizedSearch.tracks : personalizedSearch.tracks.slice(4)).map((t, rawIdx) => {
                        const idx = searchFilter === 'songs' ? rawIdx : rawIdx + 4;
                        const isActive = currentTrackId === t.id;
                        const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                        return (
                          <div
                            key={`sr-song-${t.id}-${idx}`}
                            onClick={() => onPlayQueue([t], 0, `Search: ${activeQuery}`)}
                            className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/10 cursor-pointer group transition-colors"
                          >
                            <span className="w-5 text-xs text-[#b3b3b3] tabular-nums text-center hidden sm:inline">
                              {idx + 1}
                            </span>
                            <div className="relative w-10 h-10 rounded overflow-hidden shrink-0 bg-[#282828]">
                              <img src={t.coverUrl || '/pwa-512x512.png'} alt={t.title} className="w-full h-full object-cover" />
                              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Play className="w-4 h-4 text-white fill-current" />
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                                {t.title}
                              </p>
                              <p className="text-xs text-[#b3b3b3] truncate">
                                <ArtistLinks
                                  artist={t.artist}
                                  artistRefs={t.artistRefs}
                                  onOpenArtist={openArtistProfileFromLink}
                                />{' '}
                                {t.album ? `• ${t.album}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={isLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLikeFromRow(t);
                              }}
                              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-opacity ${
                                isLiked
                                  ? 'bg-[#1ed760] text-black opacity-100'
                                  : 'border border-[#b3b3b3] text-[#b3b3b3] hover:border-white hover:text-white opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              {isLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                            </button>
                            <span className="text-xs text-[#b3b3b3] tabular-nums w-10 text-right shrink-0">
                              {t.duration && t.duration !== '0:00' ? t.duration : '--:--'}
                            </span>
                            <button
                              type="button"
                              title="Add to My Playlist"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSaveTrackToFirstPlaylist(t);
                              }}
                              className="p-1.5 rounded-full text-[#b3b3b3] hover:text-white opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
                            >
                              <ListPlus className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#b3b3b3] py-12 text-center">
                No results found for &ldquo;{activeQuery}&rdquo;.
              </p>
            )}
          </section>
        )}

        {!activeQuery && (() => {
          const handleQuickPickPlay = async (item: QuickPickItem) => {
            if (item.kind === 'liked') {
              if (likedSongs.length > 0) {
                onPlayQueue(likedSongs, 0, 'Liked Songs');
              } else if (popularSongs.length > 0) {
                onPlayQueue(popularSongs, 0, 'Liked Songs');
              }
              return;
            }
            if (item.kind === 'track' && item.track) {
              const pool = [item.track, ...recommendedForTodayTracks.filter((x) => x.id !== item.track!.id)];
              onPlayQueue(pool, 0, 'Quick Picks');
              return;
            }
            if (item.kind === 'playlist' && item.playlist) {
              if (item.playlist.tracks.length > 0) {
                onPlayQueue(item.playlist.tracks, 0, item.playlist.name);
              } else {
                closeAllSubViews();
                setActivePlaylistId(item.playlist.id);
              }
              return;
            }
            if (item.kind === 'artist' && item.artist) {
              const artistLower = item.artist.name.toLowerCase();
              const localArtistTracks = [...followedArtistsTracks, ...popularSongs].filter((t) =>
                (t.artist || '').toLowerCase().includes(artistLower)
              );
              if (localArtistTracks.length > 0) {
                onPlayQueue(localArtistTracks, 0, item.artist.name, {
                  artistScope: item.artist.name,
                });
                return;
              }
              const res = await searchMusicTracks(item.artist.name, 15).catch(() => ({ tracks: [] }));
              if (res.tracks.length > 0) {
                onPlayQueue(res.tracks, 0, item.artist.name, { artistScope: item.artist.name });
              }
              return;
            }
            if (item.kind === 'album' && item.album) {
              if (item.album.tracks.length > 0) {
                onPlayQueue(item.album.tracks, 0, item.album.name);
                return;
              }
              if (item.album.id) {
                openAlbumDetails(item.album.id);
              }
              return;
            }
            if (item.kind === 'mix' && item.query) {
              const res = await searchMusicTracks(item.query, 12).catch(() => ({ tracks: [] }));
              if (res.tracks.length > 0) {
                onPlayQueue(res.tracks, 0, item.title);
              }
            }
          };

          const handleQuickPickOpen = (item: QuickPickItem) => {
            if (item.kind === 'liked') {
              closeAllSubViews();
              setShowLikedView(true);
              return;
            }
            if (item.kind === 'playlist' && item.playlist) {
              closeAllSubViews();
              setActivePlaylistId(item.playlist.id);
              return;
            }
            if (item.kind === 'artist' && item.artist) {
              openArtistProfile(item.artist.id);
              return;
            }
            if (item.kind === 'album' && item.album) {
              if (item.album.id) {
                openAlbumDetails(item.album.id);
                return;
              }
              void handleQuickPickPlay(item);
              return;
            }
            void handleQuickPickPlay(item);
          };

          const quickPicksSection = (
            <section
              key="sec-quick"
              aria-label="Quick picks"
              onMouseLeave={() => setHoveredQuickPickAmbient(null)}
              className="pb-0.5"
            >
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
                {quickPickItems.map((item) => {
                  const isActivePick =
                    item.kind === 'track' && item.track && currentTrackId === item.track.id;
                  const itemAmbient = quickPickPalettes[item.id] || item.ambientColor;
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onMouseEnter={() => setHoveredQuickPickAmbient(itemAmbient)}
                      onFocus={() => setHoveredQuickPickAmbient(itemAmbient)}
                      onClick={() => handleQuickPickOpen(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleQuickPickOpen(item);
                        }
                      }}
                      className="h-12 rounded-[4px] overflow-hidden bg-white/[0.07] hover:bg-white/[0.12] hover:scale-[1.02] active:scale-[0.99] flex items-center gap-2.5 sm:gap-3 text-left transition-all duration-200 group cursor-pointer relative pr-2"
                    >
                      <div
                        className={`w-12 h-12 shrink-0 overflow-hidden flex items-center justify-center ${
                          item.gradient ? `bg-gradient-to-br ${item.gradient}` : 'bg-[#282828]'
                        }`}
                      >
                        {item.kind === 'liked' ? (
                          <Heart className="w-5 h-5 text-white fill-white drop-shadow" />
                        ) : item.coverUrl ? (
                          <img
                            src={getThumbCoverUrl(item.coverUrl, '150x150')}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            onError={(e) => handleThumbFallbackError(e, item.coverUrl)}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Music className="w-5 h-5 text-white/90" />
                        )}
                      </div>
                      <span className="text-[13px] font-semibold text-white line-clamp-2 leading-tight flex-1 min-w-0 pr-0 sm:pr-7">
                        {item.title}
                      </span>
                      <button
                        type="button"
                        aria-label={`Play ${item.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isActivePick && isPlaying) {
                            window.dispatchEvent(new CustomEvent('travel-moods-toggle-play'));
                          } else {
                            void handleQuickPickPlay(item);
                          }
                        }}
                        className={`hidden sm:flex w-8 h-8 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] hover:scale-[1.04] active:scale-95 text-black items-center justify-center shadow-[0_8px_8px_rgba(0,0,0,0.3)] transition-all duration-300 ease-out hover:duration-[50ms] shrink-0 absolute right-2 ${
                          isActivePick
                            ? 'opacity-100 scale-100'
                            : 'opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 group-focus-within:opacity-100 group-focus-within:scale-100'
                        }`}
                      >
                        {isActivePick && isPlaying ? (
                          <Pause className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );

          const recommendedForTodaySection = (
            <section key="sec-recommended-today" className="space-y-3">
              <div className="flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <p className="lg:hidden text-[11px] font-medium text-[#b3b3b3] truncate">
                    Inspired by your recent activity
                  </p>
                  <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
                    Recommended for today
                  </h2>
                </div>
                {recommendedForTodayTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedShelf('recommended')}
                    className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0 pb-0.5"
                  >
                    Show all
                  </button>
                )}
              </div>

              {isLoading && recommendedForTodayTracks.length === 0 ? (
                renderSkeletonGrid(4)
              ) : (
                <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                  {recommendedForTodayTracks.slice(0, 10).map((t, idx) => {
                    const isActive = currentTrackId === t.id;
                    return (
                      <div
                        key={`rec-today-${t.id}-${idx}`}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          onPlayQueue(recommendedForTodayTracks, idx, 'Recommended for today')
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPlayQueue(recommendedForTodayTracks, idx, 'Recommended for today');
                          }
                        }}
                        className={`w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2 rounded-lg text-left transition-colors group cursor-pointer ${
                          isActive ? 'sm:bg-[#1c251e] sm:ring-1 sm:ring-[#1ed760]/45' : 'sm:hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                          <FadePosterImg
                            src={t.coverUrl || '/pwa-512x512.png'}
                            alt={t.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isActive && (
                            <Volume2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" aria-label="Playing" />
                          )}
                          <h3 className="font-bold text-sm text-white truncate flex-1">{t.title}</h3>
                        </div>
                        <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                          />
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );

          const albumsFeaturingLikedSection = albumsFeaturingLikedSongs.length > 0 ? (
            <section key="sec-liked-albums" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
                  Albums featuring songs you like
                </h2>
                <button
                  type="button"
                  onClick={() => setExpandedShelf('liked-albums')}
                  className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0"
                >
                  Show all
                </button>
              </div>
              <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                {albumsFeaturingLikedSongs.map((alb) => (
                  <div
                    key={`liked-alb-${alb.id || alb.name}`}
                    role="button"
                    tabIndex={0}
                    onClick={async () => {
                      if (alb.id) {
                        openAlbumDetails(alb.id);
                        return;
                      }
                      const res = await searchMusicTracks(alb.name, 6).catch(() => ({
                        albums: [] as CatalogAlbum[],
                      }));
                      if (res.albums && res.albums[0]?.id) {
                        openAlbumDetails(res.albums[0].id);
                        return;
                      }
                      if (alb.tracks.length > 0) {
                        onPlayQueue(alb.tracks, 0, alb.name);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.currentTarget.click();
                      }
                    }}
                    className="w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg sm:hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                  >
                    <div className="relative w-full aspect-square rounded-md overflow-hidden mb-2.5 bg-[#282828] shadow-lg">
                      <img
                        src={alb.coverUrl || '/pwa-512x512.png'}
                        alt={alb.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-white truncate">{alb.name}</h3>
                    <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                      {alb.year ? `${alb.year} • ` : ''}
                      {alb.artist ? (
                        <ArtistLinks
                          artist={alb.artist}
                          onOpenArtist={openArtistProfileFromLink}
                        />
                      ) : null}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ) : null;

          const trendingSongsSection = (
            <section key="sec-trending" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">Trending songs</h2>
                {popularSongs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedShelf('popular')}
                    className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0"
                  >
                    Show all
                  </button>
                )}
              </div>

              {isLoading ? (
                renderSkeletonGrid(8)
              ) : (
                <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                  {popularSongs.slice(0, popularLimit).map((t, idx) => {
                    const isActive = currentTrackId === t.id;
                    return (
                      <div
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          onPlayQueue(popularSongs, idx, apiTracks.length > 0 ? 'bgradio' : 'Trending Songs')
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPlayQueue(popularSongs, idx, apiTracks.length > 0 ? 'bgradio' : 'Trending Songs');
                          }
                        }}
                        className={`w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg transition-colors group cursor-pointer ${
                          isActive ? 'sm:bg-[#1c251e] sm:ring-1 sm:ring-[#1ed760]/45' : 'sm:hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                          <FadePosterImg
                            src={t.coverUrl}
                            alt={t.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isActive && (
                            <Volume2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" aria-label="Playing" />
                          )}
                          <h3 className="font-bold text-sm text-white truncate flex-1">
                            {t.title}
                          </h3>
                        </div>
                        <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                          />
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );

          const popularArtistsSection = topArtists.length > 0 ? (
            <section key="sec-artists" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">Popular artists</h2>
                <button
                  type="button"
                  onClick={() => setExpandedShelf('artists')}
                  className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0"
                >
                  Show all
                </button>
              </div>
              <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                {topArtists.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => openArtistProfile(art.id)}
                    className="w-[132px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg sm:hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                  >
                    <div className="relative w-full aspect-square mb-2.5">
                      <div className="w-full h-full rounded-full overflow-hidden bg-[#282828] shadow-lg">
                        <img
                          src={
                            art.coverUrl && !art.coverUrl.includes('artist-default-')
                              ? art.coverUrl
                              : `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=random&size=256`
                          }
                          alt={art.name}
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=random&size=256`;
                          }}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span className="absolute bottom-1 right-1 z-10 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                    <p className="text-sm font-bold text-white truncate">{art.name}</p>
                    <p className="text-xs text-[#b3b3b3] truncate mt-0.5">Artist</p>
                  </button>
                ))}
              </div>
            </section>
          ) : null;

          const fromArtistsYouFollowSection = followedArtistsTracks.length > 0 ? (
            <section key="sec-followed-artists" className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
                    From artists you follow
                  </h2>
                  <p className="text-xs text-[#b3b3b3] truncate">
                    {likedArtists.slice(0, 3).map((a) => a.name).join(', ')}
                  </p>
                </div>
                {likedArtists.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedShelf('artists')}
                    className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0"
                  >
                    Artists
                  </button>
                )}
              </div>
              <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                {followedArtistsTracks.map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <div
                      key={`fol-art-trk-${t.id}-${idx}`}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        onPlayQueue(followedArtistsTracks, idx, 'From artists you follow')
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPlayQueue(followedArtistsTracks, idx, 'From artists you follow');
                        }
                      }}
                      className={`w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg text-left transition-colors group cursor-pointer ${
                        isActive ? 'sm:bg-[#1c251e] sm:ring-1 sm:ring-[#1ed760]/45' : 'sm:hover:bg-[#1f1f1f]'
                      }`}
                    >
                      <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                        <img
                          src={t.coverUrl || '/pwa-512x512.png'}
                          alt={t.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isActive && (
                          <Volume2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" aria-label="Playing" />
                        )}
                        <h3 className="font-bold text-sm text-white truncate flex-1">{t.title}</h3>
                      </div>
                      <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                        <ArtistLinks
                          artist={t.artist}
                          artistRefs={t.artistRefs}
                          onOpenArtist={openArtistProfileFromLink}
                        />
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null;

          const madeForYouSection = (madeForYouTracks.length > 0 || personalizedLoading) ? (
            <section key="sec-made-for-you" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
                    Made for you
                  </h2>
                  <p className="text-xs text-[#b3b3b3] truncate">
                    {[
                      ...userPreferences.preferredLanguages.slice(0, 2).map((l) => l.charAt(0).toUpperCase() + l.slice(1)),
                      ...userPreferences.preferredMoods.slice(0, 2).map((m) => m.charAt(0).toUpperCase() + m.slice(1)),
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'Personalized mix'}
                  </p>
                </div>
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setOnboardingMode('edit');
                      setShowOnboardingModal(true);
                    }}
                    className="text-xs font-bold text-[#1ed760] hover:underline cursor-pointer shrink-0"
                  >
                    Edit taste
                  </button>
                )}
              </div>
              {personalizedLoading && madeForYouTracks.length === 0 ? (
                renderSkeletonGrid(6)
              ) : (
                <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                  {madeForYouTracks.map((t, idx) => {
                    const isActive = currentTrackId === t.id;
                    return (
                      <div
                        key={`mfy-trk-${t.id}-${idx}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => onPlayQueue(madeForYouTracks, idx, 'Made for you')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPlayQueue(madeForYouTracks, idx, 'Made for you');
                          }
                        }}
                        className={`w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg text-left transition-colors group cursor-pointer ${
                          isActive ? 'sm:bg-[#1c251e] sm:ring-1 sm:ring-[#1ed760]/45' : 'sm:hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                          <FadePosterImg
                            src={t.coverUrl || '/pwa-512x512.png'}
                            alt={t.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isActive && (
                            <Volume2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" aria-label="Playing" />
                          )}
                          <h3 className="font-bold text-sm text-white truncate flex-1">{t.title}</h3>
                        </div>
                        <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                          />
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null;

          const hasFrequentRecents = playedHistory.length >= 4;

          const albumsAndCollectionsSection = (
            <section key="sec-albums-collections" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
                  Albums &amp; Collections
                </h2>
                {(topAlbums.length > 0 || albumGrid.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setExpandedShelf('albums')}
                    className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0"
                  >
                    Show all
                  </button>
                )}
              </div>

              {isLoading ? (
                renderSkeletonGrid(4)
              ) : topAlbums.length > 0 ? (
                <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                  {topAlbums.map((alb) => (
                    <div
                      key={alb.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openAlbumDetails(alb.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openAlbumDetails(alb.id);
                        }
                      }}
                      className="w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg sm:hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                    >
                      <div className="relative w-full aspect-square rounded-md overflow-hidden mb-2.5 bg-[#282828] shadow-lg">
                        <FadePosterImg
                          src={alb.coverUrl || '/pwa-512x512.png'}
                          alt={alb.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                      <h3 className="font-bold text-sm text-white truncate">{alb.name}</h3>
                      <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                        {alb.year ? `${alb.year} • ` : ''}
                        {alb.artist ? (
                          <ArtistLinks
                            artist={alb.artist}
                            onOpenArtist={openArtistProfileFromLink}
                          />
                        ) : null}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                  {albumGrid.map((alb) => (
                    <button
                      key={alb.name}
                      type="button"
                      onClick={() => onPlayQueue(alb.tracks, 0, alb.name)}
                      className="w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg sm:hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                    >
                      <div className="relative w-full aspect-square rounded-md overflow-hidden mb-2.5 bg-[#282828] shadow-lg">
                        <img
                          src={alb.coverUrl}
                          alt={alb.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                      <h3 className="font-bold text-sm text-white truncate">{alb.name}</h3>
                      <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                        {alb.tracks.length} {alb.tracks.length === 1 ? 'track' : 'tracks'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          );

          const radioAndChartsSection = (
            <section key="sec-radio-charts" className="space-y-3">
              <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">Radio &amp; Charts</h2>
              <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                {[
                  { title: 'Hindi Radio', subtitle: 'Non-stop Bollywood hits', query: 'hindi radio hits', gradient: 'from-amber-700 to-slate-900' },
                  { title: 'Top 50 Bollywood', subtitle: 'Daily chart toppers', query: 'top 50 bollywood', gradient: 'from-rose-700 to-slate-900' },
                  { title: 'Viral Charts', subtitle: 'Trending across India', query: 'viral hindi hits', gradient: 'from-violet-700 to-slate-900' },
                ].map((ch) => (
                  <button
                    key={ch.title}
                    type="button"
                    onClick={async () => {
                      const res = await searchMusicTracks(ch.query, 15);
                      if (res.tracks.length > 0) onPlayQueue(res.tracks, 0, ch.title);
                    }}
                    className="w-[144px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg sm:hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                  >
                    <div
                      className={`relative w-full aspect-square rounded-md bg-gradient-to-br ${ch.gradient} mb-2.5 shadow-lg flex flex-col items-center justify-center p-3`}
                    >
                      <Radio className="w-9 h-9 text-white/90 mb-1" />
                      <span className="text-[10px] font-bold tracking-widest uppercase text-white/80">
                        LIVE RADIO
                      </span>
                      <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-white truncate">{ch.title}</h3>
                    <p className="text-xs text-[#b3b3b3] truncate mt-0.5">{ch.subtitle}</p>
                  </button>
                ))}
              </div>
            </section>
          );

          const recentSongsSection = (
            <section key="sec-recent-songs" className="space-y-3 pb-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">Recent Songs</h2>
                {recentSongs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedShelf('recent')}
                    className="text-xs font-bold uppercase tracking-wider text-[#b3b3b3] hover:text-white hover:underline cursor-pointer shrink-0"
                  >
                    Show all
                  </button>
                )}
              </div>

              {isLoading ? (
                renderSkeletonGrid(8)
              ) : (
                <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0 pb-2">
                  {recentSongs.slice(0, recentLimit).map((t, idx) => {
                    const isActive = currentTrackId === t.id;
                    return (
                      <div
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          onPlayQueue(recentSongs, idx, 'Recent Songs')
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPlayQueue(recentSongs, idx, 'Recent Songs');
                          }
                        }}
                        className={`w-[116px] sm:min-w-[160px] sm:w-[170px] shrink-0 p-0 sm:p-2.5 rounded-lg text-left transition-colors group cursor-pointer ${
                          isActive ? 'sm:bg-[#1c251e] sm:ring-1 sm:ring-[#1ed760]/45' : 'sm:hover:bg-[#1f1f1f]'
                        }`}
                      >
                        <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                          <img
                            src={t.coverUrl}
                            alt={t.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isActive && (
                            <Volume2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" aria-label="Playing" />
                          )}
                          <h3 className="font-bold text-sm text-white truncate flex-1">
                            {t.title}
                          </h3>
                        </div>
                        <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                          />
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );

          return (
          <div className="space-y-5">
        {/* Row 2: 2x4 Dynamic Quick-Picks Grid */}
        {quickPicksSection}

        {/* Centered Offline Empty State (Spotify Style when connected === false) */}
        {!networkStatus.connected && (
          <section
            role="status"
            data-tm-offline-card="true"
            className="px-4 py-6 sm:py-8 flex flex-col items-center justify-center text-center space-y-2.5"
          >
            <h3 className="text-[22px] sm:text-[24px] leading-tight font-bold text-[#FFFFFF] tracking-tight">
              While you&apos;re offline
            </h3>
            <p className="text-[13px] sm:text-sm text-[#B3B3B3] max-w-xs leading-relaxed">
              Your downloaded songs will appear here. Download music to listen offline.
              {offlineTracks.length > 0
                ? ` (${offlineTracks.length} ${offlineTracks.length === 1 ? 'song' : 'songs'} ready)`
                : ''}
            </p>
            <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  closeAllSubViews();
                  setShowDownloadedView(true);
                }}
                className="px-5 py-2 rounded-full bg-[#FFFFFF] hover:scale-[1.03] active:scale-95 text-[#000000] text-xs font-bold cursor-pointer transition-transform"
              >
                Go to Downloaded
              </button>
              <button
                type="button"
                onClick={() => void refreshHomeFeed({ silent: false, force: true })}
                className="px-4 py-2 rounded-full border border-white/25 hover:border-white text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Browse Online
              </button>
            </div>
          </section>
        )}

        {/* Dynamic First & Subsequent Activity Shelves */}
        {(hasFrequentRecents || likedSongs.length > 0 || playedHistory.length >= 2) ? (
          <>
            {recommendedForTodaySection}
            {albumsFeaturingLikedSection}
            {fromArtistsYouFollowSection}
            {madeForYouSection}
            {hasFrequentRecents && recentSongsSection}
            {trendingSongsSection}
            {popularArtistsSection}
            {albumsAndCollectionsSection}
            {radioAndChartsSection}
            {!hasFrequentRecents && recentSongsSection}
          </>
        ) : (
          <>
            {madeForYouSection}
            {recommendedForTodaySection}
            {albumsFeaturingLikedSection}
            {fromArtistsYouFollowSection}
            {trendingSongsSection}
            {popularArtistsSection}
            {albumsAndCollectionsSection}
            {radioAndChartsSection}
            {recentSongsSection}
          </>
        )}
          </div>
          );
        })()}

        <footer className="mt-8 pt-5 border-t border-white/10 pb-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs text-[#b3b3b3]">
          <div className="space-y-0.5">
            <p className="font-bold text-white">Travel Moods — Personal Music Player</p>
            <p className="text-[11px] text-[#8f8f8f]">
              Personal web &amp; Android audio streaming player project.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setLegalModalTab('partners')}
              className="text-white/80 hover:text-white underline underline-offset-4 cursor-pointer transition-colors"
            >
              Our Partners
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('cookies')}
              className="text-white/80 hover:text-white underline underline-offset-4 cursor-pointer transition-colors"
            >
              Cookie Policy
            </button>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'privacy' })
                );
              }}
              className="text-white/80 hover:text-white underline underline-offset-4 transition-colors"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'terms' })
                );
              }}
              className="text-white/80 hover:text-white underline underline-offset-4 transition-colors"
            >
              Terms
            </a>
            <a
              href="/dmca"
              onClick={(e) => {
                e.preventDefault();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'dmca' })
                );
              }}
              className="text-white/80 hover:text-white underline underline-offset-4 transition-colors"
            >
              DMCA
            </a>
            <a
              href="/status"
              onClick={(e) => {
                e.preventDefault();
                window.dispatchEvent(
                  new CustomEvent('travel-moods-open-legal-page', { detail: 'status' })
                );
              }}
              className="text-white/80 hover:text-white underline underline-offset-4 transition-colors"
            >
              Status
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-white/85 hover:text-white underline underline-offset-4 transition-colors"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#1ed760] hover:underline underline-offset-4 font-semibold transition-colors"
            >
              <span>Get Android App (GitHub)</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </footer>
      </div>
    </div>
    </div>

        {/* Right Sidebar (Now Playing View OR Logged-Out/Empty "Find something to play" Card) */}
        {(hasActiveTrack || isDesktopRightViewport) && (
          rightSidebarCollapsed ? (
            <div className="hidden lg:flex relative z-30 group shrink-0 items-center justify-center">
              <button
                type="button"
                aria-label="Show Now Playing view"
                onClick={openRightSidebar}
                className="w-7 h-full rounded-lg bg-[#121212]/90 hover:bg-[#1f1f1f] flex items-center justify-center text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
                title="Show Now Playing view"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span
                role="tooltip"
                className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-9 top-1/2 -translate-y-1/2 z-40 px-3 py-1.5 rounded-md bg-[#282828] text-white text-xs font-bold whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.65)] border border-white/10"
              >
                Show Now Playing view
              </span>
            </div>
          ) : !hasActiveTrack ? (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize side panel"
                onMouseDown={(e) => startPanelResize('right', e)}
                onDoubleClick={() => {
                  setRightSidebarWidth(null);
                  try {
                    localStorage.removeItem('travel_moods_right_width');
                  } catch {
                    // Ignore
                  }
                }}
                className="hidden lg:flex w-2 -mx-1 z-20 cursor-col-resize items-center justify-center group select-none shrink-0"
                title="Drag to resize (double-click to reset)"
              >
                <div
                  className={`w-[1px] h-full rounded-full transition-colors ${
                    resizingSide === 'right' ? 'bg-white' : 'bg-transparent group-hover:bg-white/45'
                  }`}
                />
              </div>
              <aside
                style={{ width: effectiveRightSidebarWidth }}
                className={`hidden lg:flex shrink-0 h-full bg-[#121212] rounded-lg overflow-hidden flex-col justify-between p-4 text-white relative ${
                  resizingSide === 'right' ? '' : 'transition-[width] duration-150'
                }`}
              >
                <div className="flex justify-end">
                  <button
                    type="button"
                    aria-label="Collapse side panel"
                    onClick={() => {
                      userClosedRightSidebarRef.current = true;
                      setRightSidebarCollapsed(true);
                    }}
                    className="p-1.5 rounded-full hover:bg-white/10 text-[#b3b3b3] hover:text-white cursor-pointer transition-colors"
                    title="Hide side panel"
                  >
                    <PanelRightClose className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-col items-center justify-center text-center px-3 py-8 space-y-4 my-auto">
                  <p className="text-lg font-extrabold text-white tracking-tight">
                    Find something to play
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                        desktopSearchInputRef.current?.focus();
                        setShowSearchDropdown(true);
                      } else {
                        closeAllSubViews();
                        setBottomNav('search');
                      }
                    }}
                    className="px-6 py-2.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] hover:scale-105 active:scale-95 text-black text-sm font-bold cursor-pointer transition-all shadow-lg"
                  >
                    Search
                  </button>
                </div>

                <div />
              </aside>
            </>
          ) : (
          <>
          {/* Spotify-Style Right Resizable Divider */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Now Playing sidebar"
            onMouseDown={(e) => startPanelResize('right', e)}
            onDoubleClick={() => {
                  setRightSidebarWidth(null);
                  try {
                    localStorage.removeItem('travel_moods_right_width');
                  } catch {
                    // Ignore
                  }
                }}
            className="hidden lg:flex w-2 -mx-1 z-20 cursor-col-resize items-center justify-center group select-none shrink-0"
            title="Drag to resize (double-click to reset)"
          >
            <div
              className={`w-[1px] h-full rounded-full transition-colors ${
                resizingSide === 'right' ? 'bg-white' : 'bg-transparent group-hover:bg-white/45'
              }`}
            />
          </div>
          <aside
            data-npv-root="true"
            style={{
              width: effectiveRightSidebarWidth,
              backgroundColor: '#121212',
              fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
            }}
            className={`hidden lg:flex shrink-0 h-full bg-[#121212] rounded-lg overflow-hidden flex-col text-white group/sidebar ${
              resizingSide === 'right' ? '' : 'transition-[width] duration-150'
            }`}
          >
            <div
              ref={npvScrollRef}
              onScroll={(e) => {
                const scrolled = e.currentTarget.scrollTop > 18;
                setNpvScrolled((prev) => (prev === scrolled ? prev : scrolled));
              }}
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden npv-scrollbar flex flex-col"
            >
            {/* Sticky Top Header Bar (transparent scrim over hero at scroll=0, opaque #121212 when scrolled) */}
            <div
              data-npv-header="true"
              className={`sticky top-0 z-30 h-12 px-3.5 shrink-0 flex items-center justify-between gap-2 transition-colors duration-200 ${
                npvScrolled
                  ? 'bg-[#121212] border-b border-white/[0.06] shadow-[0_6px_16px_rgba(0,0,0,0.55)]'
                  : 'bg-gradient-to-b from-black/75 via-black/40 to-transparent'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="relative group/hidebtn shrink-0">
                  <button
                    type="button"
                    aria-label="Hide Now Playing view"
                    onClick={() => {
                      userClosedRightSidebarRef.current = true;
                      setRightSidebarCollapsed(true);
                    }}
                    className={`rounded-full bg-transparent text-white/85 hover:text-white hover:scale-[1.04] cursor-pointer shrink-0 flex items-center justify-center transition-all duration-150 ease-out hover:duration-[50ms] ${
                      npvScrolled
                        ? 'w-7 h-7 translate-x-0 opacity-100'
                        : 'w-0 -translate-x-full overflow-hidden opacity-0 group-hover/sidebar:w-7 group-hover/sidebar:h-7 group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100 group-hover/sidebar:delay-100 focus-visible:w-7 focus-visible:h-7 focus-visible:translate-x-0 focus-visible:opacity-100'
                    }`}
                  >
                    <PanelRightClose className="w-4 h-4" />
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover/hidebtn:opacity-100 transition-opacity duration-200 absolute top-full mt-1.5 left-0 z-50 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10"
                  >
                    Hide Now Playing view
                  </span>
                </div>
                <p className="text-sm font-bold text-white truncate drop-shadow">
                  {activeTrack.album && activeTrack.album !== 'Single'
                    ? activeTrack.album
                    : 'Now Playing'}
                </p>
              </div>
              <div
                className={`relative flex items-center gap-1 shrink-0 transition-opacity duration-150 ease-out ${
                  npvScrolled || openNpvMenu === 'header'
                    ? 'opacity-100 pointer-events-auto'
                    : 'opacity-0 pointer-events-none group-hover/sidebar:opacity-100 group-hover/sidebar:pointer-events-auto group-hover/sidebar:delay-150 focus-within:opacity-100 focus-within:pointer-events-auto'
                }`}
              >
                <div className="relative group/morebtn">
                  <button
                    type="button"
                    aria-label="More options"
                    aria-expanded={openNpvMenu === 'header'}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenNpvMenu((prev) => (prev === 'header' ? null : 'header'));
                    }}
                    className="w-8 h-8 rounded-full bg-transparent text-white/90 hover:text-white hover:scale-[1.04] active:scale-95 flex items-center justify-center cursor-pointer transition-[color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)]"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover/morebtn:opacity-100 transition-opacity duration-200 absolute top-full mt-1.5 right-0 z-50 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10"
                  >
                    More
                  </span>
                </div>
                <div className="relative group/expandbtn">
                  <button
                    type="button"
                    aria-label="Expand Now Playing view"
                    onClick={() => onOpenNowPlaying?.()}
                    className="w-8 h-8 rounded-full bg-transparent text-white/90 hover:text-white hover:scale-[1.04] active:scale-95 flex items-center justify-center cursor-pointer shrink-0 transition-[color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)]"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover/expandbtn:opacity-100 transition-opacity duration-200 absolute top-full mt-1.5 right-0 z-50 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10"
                  >
                    Expand Now Playing view
                  </span>
                </div>

                {openNpvMenu === 'header' && (
                  <div
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-10 z-50 w-52 p-1 rounded-md bg-[#282828] border border-white/10 shadow-[0_16px_32px_rgba(0,0,0,0.7)] text-xs text-white"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenNpvMenu(null);
                        toggleLikeFromRow(activeTrack);
                      }}
                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      {likedSongs.some((t) => t.id === activeTrack.id) ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#1ed760]" />
                          <span>Remove from Liked Songs</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Save to Liked Songs</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenNpvMenu(null);
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(window.location.href).catch(() => {});
                          setPlaylistToast('Song link copied!');
                          window.setTimeout(() => setPlaylistToast(null), 2000);
                        }
                      }}
                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <Share className="w-3.5 h-3.5" />
                      <span>Copy song link</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenNpvMenu(null);
                        onOpenNowPlaying?.();
                      }}
                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Expand Now Playing view</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Full-Bleed Spotify Now Playing Hero Stage (sits behind translucent sticky top header at scroll=0; click opens Cinema/Expanded view) */}
            <div
              data-npv-artwork="true"
              className="-mt-12 relative w-full aspect-[280/345] min-h-[330px] shrink-0 overflow-hidden bg-[#121212] group cursor-pointer"
              onClick={() => onOpenNowPlaying?.()}
              role="button"
              tabIndex={0}
              aria-label={`Open expanded Now Playing view for ${activeTrack.title}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenNowPlaying?.();
                }
              }}
            >
              <div className="w-full h-full brightness-[0.80] group-hover:brightness-100 transition-all duration-300">
                <CanvasVideoArt
                  track={activeTrack}
                  isVisible={!rightSidebarCollapsed && isDesktopRightViewport && !isNowPlayingOpen}
                  isPlaying={isPlaying}
                  alt={activeTrack.title}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-all duration-300"
                />
              </div>

              {/* Atmospheric Dark Veil & Bottom Blend Gradient (smoothly fades into #121212 below hero) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-black/20 group-hover:bg-black/0 transition-all duration-300"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#121212] via-[#121212]/60 to-transparent"
              />
            </div>

            {/* Track Title, Artist, Hover-Share & Liked Row in Normal Scroll Flow Below Hero */}
            <div
              data-npv-title-row="true"
              className="px-4 pt-1 pb-2 flex items-center justify-between gap-2.5 shrink-0 group/titlerow"
            >
              <div className="min-w-0 flex-1 overflow-hidden">
                <MiniMarqueeText
                  as="h3"
                  text={activeTrack.title}
                  trackKey={`npv-${activeTrack.id}-title`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  title={activeTrack.title}
                  className="text-[22px] font-black text-[#FFFFFF] leading-tight tracking-tight"
                />
                <MiniMarqueeText
                  as="p"
                  text={activeTrack.artist}
                  trackKey={`npv-${activeTrack.id}-artist`}
                  isPlaying={isPlaying}
                  alwaysScroll
                  title={activeTrack.artist}
                  className="text-[13px] font-medium text-[#B3B3B3] mt-0.5"
                >
                  <ArtistLinks
                    artist={activeTrack.artist}
                    artistRefs={activeTrack.artistRefs}
                    onOpenArtist={openArtistProfileFromLink}
                  />
                </MiniMarqueeText>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="relative group/sharebtn">
                  <button
                    type="button"
                    aria-label="Copy link to song"
                    onClick={() => {
                      const shareText = `🎧 Listening to "${activeTrack.title}" by ${activeTrack.artist} on Travel Moods`;
                      if (navigator.share) {
                        navigator.share({ title: activeTrack.title, text: shareText, url: window.location.href }).catch(() => {});
                      } else if (navigator.clipboard) {
                        navigator.clipboard.writeText(`${shareText} — ${window.location.href}`).catch(() => {});
                        setPlaylistToast('Song link copied!');
                        window.setTimeout(() => setPlaylistToast(null), 2000);
                      }
                    }}
                    className="w-0 overflow-hidden opacity-0 group-hover/sidebar:w-6 group-hover/sidebar:opacity-100 group-hover/titlerow:w-6 group-hover/titlerow:opacity-100 focus-visible:w-6 focus-visible:opacity-100 flex items-center justify-center text-white/85 hover:text-white hover:scale-[1.04] transition-all duration-300 ease-out hover:duration-[50ms] cursor-pointer"
                  >
                    <Share className="w-[18px] h-[18px]" />
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover/sharebtn:opacity-100 transition-opacity duration-200 absolute -top-9 right-0 z-50 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10"
                  >
                    Copy link to song
                  </span>
                </div>
                <div className="relative group/npvlike">
                  <button
                    type="button"
                    aria-label={likedSongs.some((t) => t.id === activeTrack.id) ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                    onClick={() => toggleLikeFromRow(activeTrack)}
                    className={`w-[22px] h-[22px] rounded-full flex items-center justify-center cursor-pointer transition-[color,transform,background-color,border-color] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] hover:scale-[1.04] active:scale-95 ${
                      likedSongs.some((t) => t.id === activeTrack.id)
                        ? 'bg-[#1ED760] text-black'
                        : 'border-[1.75px] border-white/90 text-white hover:border-white'
                    }`}
                  >
                    {likedSongs.some((t) => t.id === activeTrack.id) ? (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    ) : (
                      <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
                    )}
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover/npvlike:opacity-100 transition-opacity duration-200 absolute -top-9 right-0 z-50 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10"
                  >
                    {likedSongs.some((t) => t.id === activeTrack.id) ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                  </span>
                </div>
              </div>
            </div>

            {/* Cards Stack Below Title Row */}
            <div className="px-4 pt-1 pb-4 space-y-3">
              {/* Adaptive Dark-Gradient Lyrics Preview / Inline Expanded Lyrics Card */}
              <div
                data-npv-lyrics="true"
                style={{
                  background: `linear-gradient(155deg, ${rightCoverPalette.lyricsBg} 0%, rgba(18, 22, 34, 0.96) 100%)`,
                }}
                className="relative shrink-0 rounded-[8px] p-4 pb-12 space-y-3 transition-[background] duration-500 border border-white/[0.05] shadow-lg group/lyrics"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-bold text-white">
                    {inlineLyricsExpanded ? 'Lyrics' : 'Lyrics preview'}
                  </span>
                  {inlineLyricsExpanded && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={toggleRomanizeLyrics}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition-colors ${
                          romanizeLyrics
                            ? 'bg-[#1ED760] text-black'
                            : 'bg-white/10 hover:bg-white/20 text-white/85'
                        }`}
                        title="Transliterate Hindi lyrics to Hinglish"
                      >
                        {romanizeLyrics ? 'Hinglish' : 'Ab'}
                      </button>
                      <div className="relative group/fsbtn">
                        <button
                          type="button"
                          aria-label="Enter full screen"
                          onClick={() => setShowFullScreenLyrics(true)}
                          className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center text-white/85 hover:text-white transition-colors cursor-pointer"
                        >
                          <Scan className="w-4 h-4" />
                        </button>
                        <span
                          role="tooltip"
                          className="pointer-events-none opacity-0 group-hover/fsbtn:opacity-100 transition-opacity duration-150 absolute -top-9 right-0 z-40 px-2.5 py-1 rounded bg-[#282828] text-white text-xs font-bold whitespace-nowrap shadow-xl border border-white/10"
                        >
                          Enter full screen
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Expand Now Playing"
                        onClick={() => onOpenNowPlaying?.()}
                        className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center text-white/85 hover:text-white transition-colors cursor-pointer"
                        title="Expand Now Playing"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {rightSyncedLyrics.length > 0 ? (
                  (() => {
                    let activeIdx = -1;
                    for (let idx = 0; idx < rightSyncedLyrics.length; idx++) {
                      if (rightSyncedLyrics[idx].time <= playbackTime + 0.35) {
                        activeIdx = idx;
                      } else {
                        break;
                      }
                    }
                    const start = inlineLyricsExpanded
                      ? 0
                      : Math.max(
                          0,
                          Math.min(
                            activeIdx <= 0 ? 0 : activeIdx - 1,
                            Math.max(0, rightSyncedLyrics.length - 4)
                          )
                        );
                    const visible = inlineLyricsExpanded
                      ? rightSyncedLyrics
                      : rightSyncedLyrics.slice(start, start + 4);
                    return (
                      <div
                        className={
                          inlineLyricsExpanded
                            ? 'max-h-[290px] overflow-y-auto npv-scrollbar space-y-2 pr-1'
                            : 'space-y-1.5'
                        }
                      >
                        {visible.map((line, i) => {
                          const globalIdx = start + i;
                          const isActive = globalIdx === activeIdx || (activeIdx === -1 && i === 0);
                          const isPast = activeIdx >= 0 && globalIdx < activeIdx;
                          return (
                            <button
                              key={`${line.time}-${globalIdx}`}
                              type="button"
                              onClick={() =>
                                window.dispatchEvent(new CustomEvent('travel-moods-seek-to', { detail: line.time }))
                              }
                              className={`block w-full text-left leading-snug transition-colors cursor-pointer ${
                                isActive
                                  ? 'text-base font-bold text-[#FFFFFF]'
                                  : isPast
                                  ? 'text-[15px] font-bold text-[#B3B3B3]/55 hover:text-white'
                                  : 'text-[15px] font-bold text-[#B3B3B3]/80 hover:text-white'
                              }`}
                            >
                              {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()
                ) : rightLyricsLines.length > 0 ? (
                  <div
                    className={
                      inlineLyricsExpanded
                        ? 'max-h-[290px] overflow-y-auto npv-scrollbar space-y-2 pr-1'
                        : 'space-y-1.5'
                    }
                  >
                    {(inlineLyricsExpanded ? rightLyricsLines : rightLyricsLines.slice(0, 4)).map(
                      (line, i) => (
                        <p
                          key={i}
                          className={`leading-snug ${
                            i === 0 ? 'text-base font-bold text-[#FFFFFF]' : 'text-[15px] font-bold text-[#B3B3B3]/75'
                          }`}
                        >
                          {romanizeLyrics ? romanizeLyricsText(line) : line}
                        </p>
                      )
                    )}
                  </div>
                ) : (
                  <p className="text-sm font-bold text-[#B3B3B3] leading-relaxed line-clamp-4">
                    {activeTrack.lyricsSnippet || 'Hover & click "Show more" to view full lyrics.'}
                  </p>
                )}

                {/* Bottom-Right White Pill Toggle: Show more (hover-only in preview) / Show less (always visible when expanded) */}
                <button
                  type="button"
                  onClick={() => setInlineLyricsExpanded((prev) => !prev)}
                  className={`absolute bottom-3.5 right-3.5 z-10 px-4 py-1.5 rounded-full bg-white hover:scale-105 active:scale-95 text-black text-xs font-extrabold shadow-[0_6px_18px_rgba(0,0,0,0.55)] cursor-pointer transition-all duration-200 ${
                    inlineLyricsExpanded
                      ? 'opacity-100 translate-y-0'
                      : 'opacity-0 translate-y-1 group-hover/lyrics:opacity-100 group-hover/lyrics:translate-y-0 focus-visible:opacity-100 focus-visible:translate-y-0'
                  }`}
                >
                  {inlineLyricsExpanded ? 'Show less' : 'Show more'}
                </button>
              </div>

            {/* About the Artist Card (Photo + Name + Interactive Follow Toggle) */}
            {(() => {
              const primaryArtist = activeTrack.artist.split(',')[0]?.trim() || activeTrack.artist;
              const matchedArtist = topArtists.find(
                (a) => a.name.toLowerCase() === primaryArtist.toLowerCase()
              );
              const followedByName = likedArtists.find(
                (a) => a.name.toLowerCase() === primaryArtist.toLowerCase()
              );
              const resolvedArtistId =
                matchedArtist?.id ||
                followedByName?.id ||
                primaryArtist
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '');
              const isFollowingPrimary =
                likedArtistIdSet.has(resolvedArtistId) || Boolean(followedByName);
              const artistBanner =
                matchedArtist?.coverUrl || followedByName?.coverUrl || activeTrack.coverUrl;
              const creditsList = activeTrack.artist
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(0, 4);
              const activeUpcoming = upcomingQueue.filter((t) => t.id !== activeTrack.id);
              const nextQueuePool =
                activeUpcoming.length > 0
                  ? activeUpcoming
                  : [...recommendedForTodayTracks, ...popularSongs, ...recentSongs].filter(
                      (t) => t.id !== activeTrack.id
                    );
              const nextInQueueList = nextQueuePool.slice(0, 4);

              const handleOpenPrimaryArtist = async () => {
                if (matchedArtist) {
                  openArtistProfile(matchedArtist.id, matchedArtist.name);
                  return;
                }
                await openArtistProfile(resolvedArtistId, primaryArtist);
              };

              const handleFollowPrimary = async () => {
                let target: CatalogArtist = {
                  id: resolvedArtistId,
                  name: primaryArtist,
                  coverUrl: artistBanner,
                  role: 'Artist',
                };
                if (!matchedArtist && !followedByName) {
                  const res = await searchMusicTracks(primaryArtist, 4).catch(() => ({
                    artists: [] as SearchArtistItem[],
                  }));
                  const hit = res.artists?.[0];
                  if (hit?.id) {
                    target = {
                      id: hit.id,
                      name: hit.name || primaryArtist,
                      coverUrl: hit.coverUrl || artistBanner,
                      role: 'Artist',
                    };
                  }
                }
                toggleLikeArtist(target);
              };

              return (
                <>
                  <div className="shrink-0 rounded-[8px] bg-[#1F1F1F] overflow-hidden">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleOpenPrimaryArtist()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenPrimaryArtist();
                        }
                      }}
                      className="relative h-36 w-full bg-[#282828] cursor-pointer group/artist"
                    >
                      <img
                        src={artistBanner}
                        alt={primaryArtist}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover/artist:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/45 p-3.5">
                        <p className="text-xs font-bold text-white drop-shadow">About the artist</p>
                      </div>
                    </div>
                    <div className="p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <ArtistLinks
                          artist={primaryArtist}
                          artistRefs={
                            matchedArtist?.id
                              ? [
                                  { id: matchedArtist.id, name: primaryArtist },
                                  ...(activeTrack.artistRefs || []),
                                ]
                              : activeTrack.artistRefs
                          }
                          onOpenArtist={openArtistProfileFromLink}
                          className="text-sm font-bold text-white truncate min-w-0 block"
                        />
                        <button
                          type="button"
                          onClick={() => void handleFollowPrimary()}
                          className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer transition-all ${
                            isFollowingPrimary
                              ? 'border border-[#1ED760] text-[#1ED760] hover:bg-[#1ED760]/10'
                              : 'border border-white/35 hover:border-white text-white hover:scale-105'
                          }`}
                        >
                          {isFollowingPrimary ? (
                            <>
                              <Check className="w-3 h-3 stroke-[2.5]" />
                              <span>Following</span>
                            </>
                          ) : (
                            <span>Follow</span>
                          )}
                        </button>
                      </div>
                      <p className="text-xs text-[#B3B3B3] leading-relaxed line-clamp-3">
                        {activeTrack.album && activeTrack.album !== 'Single'
                          ? `Featured on ${activeTrack.album}. Streaming ad-free in high quality on Travel Moods.`
                          : 'Streaming ad-free in high quality on Travel Moods.'}
                      </p>
                    </div>
                  </div>

                  {/* Next in Queue Card (Upcoming Tracks List) */}
                  {nextInQueueList.length > 0 && (
                    <div
                      data-npv-queue="true"
                      className="shrink-0 rounded-[8px] bg-[#1F1F1F] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-white">Next in queue</p>
                        <span className="text-[11px] font-semibold text-[#B3B3B3]">
                          {nextQueuePool.length} upcoming
                        </span>
                      </div>
                      <div className="space-y-1">
                        {nextInQueueList.map((queuedTrack, qIdx) => {
                          const qMenuKey = `q-${queuedTrack.track_id || queuedTrack.id}-${qIdx}`;
                          const isQMenuOpen = openNpvMenu === qMenuKey;
                          const isQLiked = likedSongs.some((t) => isSameTrack(t, queuedTrack));
                          const playQueued = () => {
                            if (activeUpcoming.length > 0) {
                              window.dispatchEvent(
                                new CustomEvent('travel-moods-jump-queue-track', {
                                  detail: queuedTrack,
                                })
                              );
                            } else {
                              onPlayQueue(
                                nextQueuePool,
                                qIdx,
                                queuedTrack.audioUrl ? 'bgradio' : 'xali'
                              );
                            }
                          };
                          return (
                            <div
                              key={`npv-${qMenuKey}`}
                              className="relative flex items-center gap-1 p-1.5 -mx-1.5 rounded-md hover:bg-white/[0.14] transition-colors duration-150 group/qitem"
                            >
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={playQueued}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    playQueued();
                                  }
                                }}
                                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <div className="relative w-10 h-10 rounded overflow-hidden shrink-0 bg-[#282828]">
                                  <img
                                    src={queuedTrack.coverUrl || '/pwa-512x512.png'}
                                    alt={queuedTrack.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  <div className="absolute inset-0 bg-black/55 opacity-0 group-hover/qitem:opacity-100 flex items-center justify-center transition-opacity duration-150">
                                    <Play className="w-3.5 h-3.5 text-white fill-current ml-0.5" />
                                  </div>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-white truncate">
                                    {queuedTrack.title}
                                  </p>
                                  <p className="text-[11px] text-[#B3B3B3] truncate">
                                    <ArtistLinks
                                      artist={queuedTrack.artist}
                                      artistRefs={queuedTrack.artistRefs}
                                      onOpenArtist={openArtistProfileFromLink}
                                    />
                                  </p>
                                </div>
                              </div>

                              <div className="relative group/qmore shrink-0">
                                <button
                                  type="button"
                                  aria-label={`More options for ${queuedTrack.title}`}
                                  aria-expanded={isQMenuOpen}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenNpvMenu((prev) => (prev === qMenuKey ? null : qMenuKey));
                                  }}
                                  className={`w-7 h-7 rounded-full flex items-center justify-center text-[#b3b3b3] hover:text-white hover:scale-[1.04] active:scale-95 transition-[opacity,color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] cursor-pointer ${
                                    isQMenuOpen
                                      ? 'opacity-100 text-white'
                                      : 'opacity-0 group-hover/qitem:opacity-100 focus-visible:opacity-100'
                                  }`}
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                                <span
                                  role="tooltip"
                                  className="pointer-events-none opacity-0 group-hover/qmore:opacity-100 transition-opacity duration-200 absolute -top-8 right-0 z-50 px-2 py-0.5 rounded bg-[#282828] text-white text-[11px] font-semibold whitespace-nowrap shadow-xl border border-white/10"
                                >
                                  More
                                </span>
                              </div>

                              {isQMenuOpen && (
                                <div
                                  role="menu"
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-1 bottom-full mb-1 z-50 w-48 p-1 rounded-md bg-[#282828] border border-white/10 shadow-[0_16px_32px_rgba(0,0,0,0.75)] text-xs text-white"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenNpvMenu(null);
                                      playQueued();
                                    }}
                                    className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2 text-left cursor-pointer"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>Play now</span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenNpvMenu(null);
                                      toggleLikeFromRow(queuedTrack);
                                    }}
                                    className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2 text-left cursor-pointer"
                                  >
                                    {isQLiked ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-[#1ed760]" />
                                        <span>Remove from Liked</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>Add to Liked Songs</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Credits Card */}
                  {creditsList.length > 0 && (
                    <div
                      data-npv-credits="true"
                      className="shrink-0 rounded-[8px] bg-[#1F1F1F] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-white">Credits</p>
                        <span className="text-[11px] font-semibold text-[#B3B3B3]">
                          Contributors
                        </span>
                      </div>
                      <div className="space-y-2">
                        {creditsList.map((artistName, i) => (
                          <div
                            key={`${artistName}-${i}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">
                                <ArtistLinks
                                  artist={artistName}
                                  artistRefs={activeTrack.artistRefs}
                                  onOpenArtist={openArtistProfileFromLink}
                                />
                              </p>
                              <p className="text-[11px] text-[#B3B3B3]">
                                {i === 0 ? 'Main Artist' : 'Featured Artist'}
                              </p>
                            </div>
                          </div>
                        ))}
                        {activeTrack.album && activeTrack.album !== 'Single' && (
                          <div className="pt-1 border-t border-white/10">
                            <p className="text-xs font-bold text-white truncate">
                              {activeTrack.album}
                            </p>
                            <p className="text-[11px] text-[#B3B3B3]">
                              Album / Soundtrack{activeTrack.year ? ` • ${activeTrack.year}` : ''}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
            </div>
            </div>
          </aside>
          </>
          )
        )}
      </div>

      {/* Spotify-Style Dedicated Search Tab Overlay (4 Screens: Landing -> Recents -> Live Typing -> Results) */}
      {bottomNav === 'search' && !activeCustomPlaylist && (
        <div
          data-tm-search-overlay="true"
          className={`lg:hidden fixed inset-0 z-30 bg-[#121212] overflow-y-auto px-4 sm:px-8 ${
            isMobileSearchFocused ? 'pb-6' : 'pb-[var(--tm-content-pb)]'
          }`}
        >
          <div className="max-w-4xl mx-auto space-y-3.5">
            {/* Screen 1 Header (Landing) vs Screen 2/3/4 Spotify Focused Header */}
            <div className="sticky top-0 z-30 bg-[#121212] -mx-4 sm:-mx-8 px-4 sm:px-8 pt-[calc(max(8px,var(--tm-safe-top))+4px)] pb-2.5 space-y-3 border-b border-white/[0.04]">
              {!isMobileSearchFocused && !activeQuery ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {renderMobileAvatarButton()}
                      <h2 className="text-[22px] font-black text-white tracking-tight truncate">Search</h2>
                    </div>
                    <button
                      type="button"
                      onClick={handleVoiceSearch}
                      aria-label="Voice search"
                      title="Voice search"
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent] ${
                        isListeningVoice ? 'bg-[#1ed760] text-black animate-pulse' : 'hover:bg-white/10 text-white'
                      }`}
                    >
                      <Mic className="w-5 h-5 stroke-[1.9]" />
                    </button>
                  </div>
                  <button
                    type="button"
                    data-tm-search-trigger="true"
                    onClick={() => {
                      setIsMobileSearchFocused(true);
                      window.requestAnimationFrame(() => searchInputRef.current?.focus());
                    }}
                    className="w-full bg-white text-neutral-700 font-semibold rounded-lg pl-3.5 pr-4 py-3 text-sm flex items-center gap-3 shadow-lg text-left cursor-pointer active:scale-[0.995] transition-transform"
                  >
                    <Search className="w-5 h-5 text-black/80 shrink-0" />
                    <span className="truncate">What do you want to listen to?</span>
                  </button>
                </>
              ) : (
                <div className="space-y-2.5">
                  <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Exit search"
                      onClick={() => {
                        if (isMobileSearchFocused && !activeQuery) {
                          setIsMobileSearchFocused(false);
                          setSearchInput('');
                          searchInputRef.current?.blur();
                        } else if (isMobileSearchFocused && activeQuery) {
                          setIsMobileSearchFocused(false);
                          searchInputRef.current?.blur();
                        } else {
                          clearSearch();
                          setIsMobileSearchFocused(false);
                        }
                      }}
                      className="w-9 h-9 rounded-full hover:bg-white/10 text-white flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="relative flex-1 min-w-0">
                      <input
                        ref={searchInputRef}
                        id="music-page-search"
                        name="musicSearch"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        value={searchInput}
                        onFocus={() => setIsMobileSearchFocused(true)}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="What do you want to listen to?"
                        className="w-full bg-[#282828] text-white placeholder:text-[#b3b3b3] font-medium rounded-full pl-4 pr-10 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-white/25"
                      />
                      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {searchInput ? (
                          <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => {
                              clearSearch();
                              setIsMobileSearchFocused(true);
                              window.requestAnimationFrame(() => searchInputRef.current?.focus());
                            }}
                            className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleVoiceSearch}
                            aria-label="Voice search"
                            className={`p-1.5 rounded-full cursor-pointer ${
                              isListeningVoice ? 'bg-[#1ed760] text-black animate-pulse' : 'text-[#b3b3b3] hover:text-white'
                            }`}
                          >
                            <Mic className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </form>

                  {/* Filter Chips in Screen 4 (Submitted Results) */}
                  {!isMobileSearchFocused && activeQuery && (
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                      {(['all', 'songs', 'artists', 'albums', 'playlists'] as const).map((tab) => (
                        <button
                          key={`mob-sf-${tab}`}
                          type="button"
                          onClick={() => setSearchFilter(tab)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                            searchFilter === tab
                              ? 'bg-[#1ed760] text-black font-bold'
                              : 'bg-[#2a2a2a] text-white hover:bg-[#333333]'
                          }`}
                        >
                          {tab === 'all'
                            ? 'All'
                            : tab === 'songs'
                              ? 'Songs'
                              : tab === 'artists'
                                ? 'Artists'
                                : tab === 'albums'
                                  ? 'Albums'
                                  : 'Playlists'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* SCREEN 2: Focused Search + Empty Query => Spotify Recents List */}
            {isMobileSearchFocused && !searchInput.trim() ? (
              <div className="space-y-2 pt-1" data-tm-search-recents="true">
                {recentSearchItems.length > 0 ? (
                  <>
                    <h3 className="text-base font-bold text-white px-0.5 pb-1">Recents</h3>
                    <div className="space-y-1">
                      {recentSearchItems.slice(0, 12).map((entry) => {
                        const isEntryLiked = entry.type === 'song' && entry.track
                          ? likedSongs.some((x) => isSameTrack(x, entry.track!))
                          : false;
                        return (
                          <div
                            key={`mob-rec-${entry.id}`}
                            onClick={() => {
                              setIsMobileSearchFocused(false);
                              searchInputRef.current?.blur();
                              if (entry.type === 'song' && entry.track) {
                                saveRecentSearchItem(entry);
                                onPlayQueue([entry.track], 0, 'Recent search');
                              } else if (entry.type === 'artist' && entry.artistId) {
                                saveRecentSearchItem(entry);
                                openArtistProfile(entry.artistId);
                              } else if (entry.type === 'album' && entry.albumId) {
                                saveRecentSearchItem(entry);
                                openAlbumDetails(entry.albumId, 'album');
                              } else if (entry.type === 'playlist' && entry.playlistId) {
                                saveRecentSearchItem(entry);
                                openAlbumDetails(entry.playlistId, 'playlist');
                              } else if (entry.query || entry.title) {
                                const term = entry.query || entry.title;
                                setSearchInput(term);
                                runSearch(term, true);
                              }
                            }}
                            className="flex items-center gap-3 py-2 px-1 rounded-lg active:bg-white/10 cursor-pointer"
                          >
                            {entry.type === 'query' ? (
                              <div className="w-12 h-12 rounded-full bg-[#242424] flex items-center justify-center shrink-0">
                                <Search className="w-5 h-5 text-[#b3b3b3]" />
                              </div>
                            ) : (
                              <img
                                src={getThumbCoverUrl(entry.coverUrl, '150x150') || '/pwa-512x512.png'}
                                alt={entry.title}
                                referrerPolicy="no-referrer"
                                onError={(e) => handleThumbFallbackError(e, entry.coverUrl)}
                                className={`w-12 h-12 object-cover shrink-0 bg-[#282828] ${
                                  entry.type === 'artist' ? 'rounded-full' : 'rounded-md'
                                }`}
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white truncate flex items-center gap-1">
                                <span className="truncate">{entry.title}</span>
                                {entry.type === 'artist' && (
                                  <BadgeCheck className="w-3.5 h-3.5 text-[#3d91f4] shrink-0" />
                                )}
                              </p>
                              <p className="text-xs text-[#b3b3b3] truncate">{entry.subtitle}</p>
                            </div>
                            {entry.type === 'song' && entry.track && (
                              <button
                                type="button"
                                aria-label={isEntryLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLikeFromRow(entry.track!);
                                }}
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                                  isEntryLiked
                                    ? 'bg-[#1ed760] text-black'
                                    : 'border border-[#b3b3b3] text-[#b3b3b3]'
                                }`}
                              >
                                {isEntryLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Remove ${entry.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeRecentSearchItem(entry.id);
                              }}
                              className="p-2 text-[#b3b3b3] hover:text-white cursor-pointer shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-3 pb-4">
                      <button
                        type="button"
                        onClick={clearAllRecentSearches}
                        className="px-4 py-1.5 rounded-full border border-[#727272] hover:border-white text-xs font-bold text-white cursor-pointer transition-colors"
                      >
                        Clear recent searches
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="py-16 px-4 text-center space-y-1.5">
                    <p className="text-base font-bold text-white">Play what you love</p>
                    <p className="text-xs text-[#b3b3b3]">
                      Search for artists, songs, albums, and playlists.
                    </p>
                  </div>
                )}
              </div>
            ) : isMobileSearchFocused && searchInput.trim() ? (
              /* SCREEN 3: Live Typing => 0ms Prefix Autocomplete + Instant Top Entities */
              <div className="space-y-1.5 pt-0.5" data-tm-search-typeahead="true">
                {localSuggestions.queries.map((sugg, idx) => (
                  <div
                    key={`mob-sugg-${idx}-${sugg.query}`}
                    className="flex items-center gap-2 py-2 px-1 rounded-lg active:bg-white/10"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput(sugg.query);
                        setIsMobileSearchFocused(false);
                        searchInputRef.current?.blur();
                        runSearch(sugg.query, true);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-full bg-[#242424] flex items-center justify-center shrink-0">
                        <Search className="w-4 h-4 text-[#b3b3b3]" />
                      </div>
                      <span className="text-sm text-[#b3b3b3] truncate">
                        {sugg.prefixLen > 0 ? (
                          <>
                            <strong className="font-bold text-white">
                              {sugg.query.slice(0, sugg.prefixLen)}
                            </strong>
                            {sugg.query.slice(sugg.prefixLen)}
                          </>
                        ) : (
                          <span className="text-white font-medium">{sugg.query}</span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Fill search with ${sugg.query}`}
                      onClick={() => {
                        setSearchInput(sugg.query);
                        searchInputRef.current?.focus();
                      }}
                      className="p-2 text-[#b3b3b3] hover:text-white cursor-pointer shrink-0"
                    >
                      <ArrowUpLeft className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                {/* Instant + Live Artists */}
                {(personalizedSearch.artists.length > 0 ? personalizedSearch.artists : localSuggestions.instantArtists)
                  .slice(0, 2)
                  .map((art) => (
                    <div
                      key={`mob-ta-art-${art.id}`}
                      onClick={() => {
                        saveRecentSearchItem({
                          id: `artist::${art.id}`,
                          type: 'artist',
                          title: art.name,
                          subtitle: 'Artist',
                          coverUrl: art.coverUrl,
                          artistId: art.id,
                        });
                        setIsMobileSearchFocused(false);
                        searchInputRef.current?.blur();
                        openArtistProfile(art.id);
                      }}
                      className="flex items-center gap-3 py-2 px-1 rounded-lg active:bg-white/10 cursor-pointer"
                    >
                      <img
                        src={getThumbCoverUrl(art.coverUrl, '150x150') || '/pwa-512x512.png'}
                        alt={art.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => handleThumbFallbackError(e, art.coverUrl)}
                        className="w-12 h-12 rounded-full object-cover shrink-0 bg-[#282828]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate flex items-center gap-1">
                          <span className="truncate">{art.name}</span>
                          <BadgeCheck className="w-3.5 h-3.5 text-[#3d91f4] shrink-0" />
                        </p>
                        <p className="text-xs text-[#b3b3b3] truncate">Artist</p>
                      </div>
                    </div>
                  ))}

                {/* Live Playlists & Albums Preview */}
                {personalizedSearch.playlists.slice(0, 2).map((pl) => (
                  <div
                    key={`mob-ta-pl-${pl.id}`}
                    onClick={() => {
                      saveRecentSearchItem({
                        id: `playlist::${pl.id}`,
                        type: 'playlist',
                        title: pl.name,
                        subtitle: pl.subtitle || 'Playlist',
                        coverUrl: pl.coverUrl,
                        playlistId: pl.id,
                      });
                      setIsMobileSearchFocused(false);
                      searchInputRef.current?.blur();
                      openAlbumDetails(pl.id, 'playlist');
                    }}
                    className="flex items-center gap-3 py-2 px-1 rounded-lg active:bg-white/10 cursor-pointer"
                  >
                    <img
                      src={getThumbCoverUrl(pl.coverUrl, '150x150') || '/pwa-512x512.png'}
                      alt={pl.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => handleThumbFallbackError(e, pl.coverUrl)}
                      className="w-12 h-12 rounded-md object-cover shrink-0 bg-[#282828]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                      <p className="text-xs text-[#b3b3b3] truncate">Playlist • {pl.subtitle}</p>
                    </div>
                  </div>
                ))}

                {/* Merged 0ms Local + Live Songs Preview */}
                {(() => {
                  const combinedSongs: Track[] = [];
                  const seenKeys = new Set<string>();
                  for (const tr of [...personalizedSearch.tracks, ...localSuggestions.instantTracks]) {
                    const k = buildPersonalizedTrackKey(tr);
                    if (!seenKeys.has(k)) {
                      seenKeys.add(k);
                      combinedSongs.push(tr);
                    }
                    if (combinedSongs.length >= 6) break;
                  }
                  return combinedSongs.map((t) => {
                    const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                    const isActive = currentTrackId === t.id;
                    return (
                      <div
                        key={`mob-ta-song-${t.id}`}
                        onClick={() => {
                          saveRecentSearchItem({
                            id: `song::${t.track_id || t.id}`,
                            type: 'song',
                            title: t.title,
                            subtitle: `Song • ${t.artist}`,
                            coverUrl: t.coverUrl,
                            track: t,
                          });
                          setIsMobileSearchFocused(false);
                          searchInputRef.current?.blur();
                          onPlayQueue([t], 0, `Search: ${searchInput.trim()}`);
                        }}
                        className="flex items-center gap-3 py-2 px-1 rounded-lg active:bg-white/10 cursor-pointer"
                      >
                        <img
                          src={getThumbCoverUrl(t.coverUrl, '150x150') || '/pwa-512x512.png'}
                          alt={t.title}
                          referrerPolicy="no-referrer"
                          onError={(e) => handleThumbFallbackError(e, t.coverUrl)}
                          className="w-12 h-12 rounded-md object-cover shrink-0 bg-[#282828]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                            {t.title}
                          </p>
                          <p className="text-xs text-[#b3b3b3] truncate">
                            Song • {t.artist}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={isLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLikeFromRow(t);
                          }}
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                            isLiked ? 'bg-[#1ed760] text-black' : 'border border-[#b3b3b3] text-[#b3b3b3]'
                          }`}
                        >
                          {isLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    );
                  });
                })()}

                {isSearching && (
                  <div className="space-y-2 pt-1">
                    {[0, 1].map((i) => (
                      <div key={i} className="flex items-center gap-3 px-1">
                        <div className="w-12 h-12 rounded-md tm-shimmer-bg shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-3.5 w-2/3 rounded tm-shimmer-bg" />
                          <div className="h-3 w-1/2 rounded tm-shimmer-bg" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : activeQuery ? (
              /* SCREEN 4: Submitted Results + Filter Chips + Hero Top Result */
              <div className="space-y-4">
                {isSearching && !personalizedSearch.tracks.length && !personalizedSearch.artists.length ? (
                  renderSkeletonGrid(6, 'rows')
                ) : personalizedSearch.tracks.length > 0 ||
                  personalizedSearch.albums.length > 0 ||
                  personalizedSearch.artists.length > 0 ||
                  personalizedSearch.playlists.length > 0 ? (
                  <div className="space-y-5">
                    {/* Hero Top Result Card on 'All' tab */}
                    {searchFilter === 'all' && personalizedSearch.topEntity && (() => {
                      const topEnt = personalizedSearch.topEntity;
                      if (topEnt.kind === 'artist') {
                        const art = topEnt.artist;
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `artist::${art.id}`,
                                type: 'artist',
                                title: art.name,
                                subtitle: 'Artist',
                                coverUrl: art.coverUrl,
                                artistId: art.id,
                              });
                              openArtistProfile(art.id);
                            }}
                            className="w-full p-3.5 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] flex items-center gap-3.5 text-left cursor-pointer"
                          >
                            <img
                              src={getThumbCoverUrl(art.coverUrl, '150x150') || '/pwa-512x512.png'}
                              alt={art.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleThumbFallbackError(e, art.coverUrl)}
                              className="w-16 h-16 rounded-full object-cover shrink-0 bg-[#282828]"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">Top result</span>
                              <p className="text-base font-black text-white truncate flex items-center gap-1.5">
                                <span className="truncate">{art.name}</span>
                                <BadgeCheck className="w-4 h-4 text-[#3d91f4] shrink-0" />
                              </p>
                              <p className="text-xs text-[#b3b3b3]">Artist</p>
                            </div>
                          </button>
                        );
                      }
                      if (topEnt.kind === 'song') {
                        const trk = topEnt.track;
                        const isTopLiked = likedSongs.some((x) => isSameTrack(x, trk));
                        return (
                          <div
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `song::${trk.track_id || trk.id}`,
                                type: 'song',
                                title: trk.title,
                                subtitle: `Song • ${trk.artist}`,
                                coverUrl: trk.coverUrl,
                                track: trk,
                              });
                              onPlayQueue([trk], 0, `Search: ${activeQuery}`);
                            }}
                            className="p-3.5 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] flex items-center gap-3.5 text-left cursor-pointer"
                          >
                            <img
                              src={getThumbCoverUrl(trk.coverUrl, '150x150') || '/pwa-512x512.png'}
                              alt={trk.title}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleThumbFallbackError(e, trk.coverUrl)}
                              className="w-16 h-16 rounded-lg object-cover shrink-0 bg-[#282828]"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">Top result</span>
                              <p className="text-base font-black text-white truncate">{trk.title}</p>
                              <p className="text-xs text-[#b3b3b3] truncate">Song • {trk.artist}</p>
                            </div>
                            <button
                              type="button"
                              aria-label={isTopLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLikeFromRow(trk);
                              }}
                              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                                isTopLiked ? 'bg-[#1ed760] text-black' : 'border border-[#b3b3b3] text-[#b3b3b3]'
                              }`}
                            >
                              {isTopLiked ? <Check className="w-4 h-4 stroke-[3]" /> : <Plus className="w-4 h-4" />}
                            </button>
                          </div>
                        );
                      }
                      if (topEnt.kind === 'album') {
                        const alb = topEnt.album;
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `album::${alb.id}`,
                                type: 'album',
                                title: alb.name,
                                subtitle: `Album • ${alb.artist || alb.year || 'Album'}`,
                                coverUrl: alb.coverUrl,
                                albumId: alb.id,
                              });
                              openAlbumDetails(alb.id, 'album');
                            }}
                            className="w-full p-3.5 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] flex items-center gap-3.5 text-left cursor-pointer"
                          >
                            <img
                              src={getThumbCoverUrl(alb.coverUrl, '150x150') || '/pwa-512x512.png'}
                              alt={alb.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleThumbFallbackError(e, alb.coverUrl)}
                              className="w-16 h-16 rounded-lg object-cover shrink-0 bg-[#282828]"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">Top result</span>
                              <p className="text-base font-black text-white truncate">{alb.name}</p>
                              <p className="text-xs text-[#b3b3b3] truncate">Album • {alb.artist || alb.year}</p>
                            </div>
                          </button>
                        );
                      }
                      if (topEnt.kind === 'playlist') {
                        const pl = topEnt.playlist;
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              saveRecentSearchItem({
                                id: `playlist::${pl.id}`,
                                type: 'playlist',
                                title: pl.name,
                                subtitle: pl.subtitle || 'Playlist',
                                coverUrl: pl.coverUrl,
                                playlistId: pl.id,
                              });
                              openAlbumDetails(pl.id, 'playlist');
                            }}
                            className="w-full p-3.5 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] flex items-center gap-3.5 text-left cursor-pointer"
                          >
                            <img
                              src={getThumbCoverUrl(pl.coverUrl, '150x150') || '/pwa-512x512.png'}
                              alt={pl.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleThumbFallbackError(e, pl.coverUrl)}
                              className="w-16 h-16 rounded-lg object-cover shrink-0 bg-[#282828]"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">Top result</span>
                              <p className="text-base font-black text-white truncate">{pl.name}</p>
                              <p className="text-xs text-[#b3b3b3] truncate">Playlist • {pl.subtitle}</p>
                            </div>
                          </button>
                        );
                      }
                      return null;
                    })()}

                    {(searchFilter === 'all' || searchFilter === 'songs') && personalizedSearch.tracks.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-white/60">Songs</h4>
                        <div className="space-y-1">
                          {(searchFilter === 'songs' ? personalizedSearch.tracks : personalizedSearch.tracks.slice(0, 12)).map((t, idx) => {
                            const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                            const isActive = currentTrackId === t.id;
                            return (
                              <div
                                key={`sr-${t.id}-${idx}`}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  saveRecentSearchItem({
                                    id: `song::${t.track_id || t.id}`,
                                    type: 'song',
                                    title: t.title,
                                    subtitle: `Song • ${t.artist}`,
                                    coverUrl: t.coverUrl,
                                    track: t,
                                  });
                                  onPlayQueue([t], 0, `Search: ${activeQuery}`);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    saveRecentSearchItem({
                                      id: `song::${t.track_id || t.id}`,
                                      type: 'song',
                                      title: t.title,
                                      subtitle: `Song • ${t.artist}`,
                                      coverUrl: t.coverUrl,
                                      track: t,
                                    });
                                    onPlayQueue([t], 0, `Search: ${activeQuery}`);
                                  }
                                }}
                                className="py-2 px-1 rounded-xl hover:bg-white/5 flex items-center gap-3 text-left cursor-pointer"
                              >
                                <img
                                  src={getThumbCoverUrl(t.coverUrl, '150x150') || '/pwa-512x512.png'}
                                  alt={t.title}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => handleThumbFallbackError(e, t.coverUrl)}
                                  className="w-12 h-12 rounded-md object-cover shrink-0 bg-[#282828]"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                                    {t.title}
                                  </p>
                                  <p className="text-xs text-[#b3b3b3] truncate">
                                    Song •{' '}
                                    <ArtistLinks
                                      artist={t.artist}
                                      artistRefs={t.artistRefs}
                                      onOpenArtist={openArtistProfileFromLink}
                                    />
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  aria-label={isLiked ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleLikeFromRow(t);
                                  }}
                                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                                    isLiked ? 'bg-[#1ed760] text-black' : 'border border-[#b3b3b3] text-[#b3b3b3]'
                                  }`}
                                >
                                  {isLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(searchFilter === 'all' || searchFilter === 'artists') && personalizedSearch.artists.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-white/60">Artists</h4>
                        <div className={searchFilter === 'artists' ? 'space-y-1.5' : 'flex gap-3 overflow-x-auto pb-1 scrollbar-hide'}>
                          {personalizedSearch.artists.map((art) => (
                            <button
                              key={`mob-sr-art-${art.id}`}
                              type="button"
                              onClick={() => {
                                saveRecentSearchItem({
                                  id: `artist::${art.id}`,
                                  type: 'artist',
                                  title: art.name,
                                  subtitle: 'Artist',
                                  coverUrl: art.coverUrl,
                                  artistId: art.id,
                                });
                                openArtistProfile(art.id);
                              }}
                              className={
                                searchFilter === 'artists'
                                  ? 'w-full flex items-center gap-3 py-1.5 px-1 text-left cursor-pointer'
                                  : 'flex flex-col items-center w-20 shrink-0 cursor-pointer'
                              }
                            >
                              <img
                                src={getThumbCoverUrl(art.coverUrl, '150x150') || '/pwa-512x512.png'}
                                alt={art.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => handleThumbFallbackError(e, art.coverUrl)}
                                className={
                                  searchFilter === 'artists'
                                    ? 'w-12 h-12 rounded-full object-cover bg-[#282828] shrink-0'
                                    : 'w-16 h-16 rounded-full object-cover bg-[#282828]'
                                }
                              />
                              <p
                                className={
                                  searchFilter === 'artists'
                                    ? 'text-sm font-semibold text-white truncate flex items-center gap-1'
                                    : 'text-[11px] font-semibold text-white truncate w-full text-center mt-1.5'
                                }
                              >
                                <span className="truncate">{art.name}</span>
                                {searchFilter === 'artists' && <BadgeCheck className="w-3.5 h-3.5 text-[#3d91f4] shrink-0" />}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {(searchFilter === 'all' || searchFilter === 'albums') && personalizedSearch.albums.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-white/60">
                          Movies &amp; Albums
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {personalizedSearch.albums.slice(0, searchFilter === 'albums' ? 12 : 6).map((alb) => (
                            <button
                              key={`mob-sr-alb-${alb.id}`}
                              type="button"
                              onClick={() => {
                                saveRecentSearchItem({
                                  id: `album::${alb.id}`,
                                  type: 'album',
                                  title: alb.name,
                                  subtitle: `Album • ${alb.artist || alb.year || 'Album'}`,
                                  coverUrl: alb.coverUrl,
                                  albumId: alb.id,
                                });
                                openAlbumDetails(alb.id, 'album');
                              }}
                              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
                            >
                              <img
                                src={getThumbCoverUrl(alb.coverUrl, '150x150') || '/pwa-512x512.png'}
                                alt={alb.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => handleThumbFallbackError(e, alb.coverUrl)}
                                className="w-12 h-12 rounded-md object-cover shrink-0 bg-[#282828]"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-bold text-white truncate">{alb.name}</p>
                                <p className="text-xs text-[#b3b3b3] truncate">
                                  Album{alb.artist ? ` • ${alb.artist}` : alb.year ? ` • ${alb.year}` : ''}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {(searchFilter === 'all' || searchFilter === 'playlists') && personalizedSearch.playlists.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-white/60">Playlists</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {personalizedSearch.playlists.slice(0, 6).map((pl) => (
                            <button
                              key={`mob-sr-pl-${pl.id}`}
                              type="button"
                              onClick={() => {
                                saveRecentSearchItem({
                                  id: `playlist::${pl.id}`,
                                  type: 'playlist',
                                  title: pl.name,
                                  subtitle: pl.subtitle || 'Playlist',
                                  coverUrl: pl.coverUrl,
                                  playlistId: pl.id,
                                });
                                openAlbumDetails(pl.id, 'playlist');
                              }}
                              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
                            >
                              <img
                                src={getThumbCoverUrl(pl.coverUrl, '150x150') || '/pwa-512x512.png'}
                                alt={pl.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => handleThumbFallbackError(e, pl.coverUrl)}
                                className="w-12 h-12 rounded-md object-cover shrink-0 bg-[#282828]"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-bold text-white truncate">{pl.name}</p>
                                <p className="text-xs text-[#b3b3b3] truncate">Playlist • {pl.subtitle}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    No results found matching &ldquo;{activeQuery}&rdquo;.
                  </p>
                )}
              </div>
            ) : (
              /* SCREEN 1 BODY: Recent summary (if any) + Browse all + Discover something new */
              <>
                {recentSearchItems.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-white">Recent searches</span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileSearchFocused(true);
                          window.requestAnimationFrame(() => searchInputRef.current?.focus());
                        }}
                        className="text-xs font-semibold text-[#b3b3b3] hover:text-white cursor-pointer"
                      >
                        See all
                      </button>
                    </div>
                    <div className="space-y-1">
                      {recentSearchItems.slice(0, 5).map((entry) => (
                        <div
                          key={`mob-${entry.id}`}
                          onClick={() => {
                            if (entry.type === 'song' && entry.track) {
                              saveRecentSearchItem(entry);
                              onPlayQueue([entry.track], 0, 'Recent search');
                            } else if (entry.type === 'artist' && entry.artistId) {
                              saveRecentSearchItem(entry);
                              openArtistProfile(entry.artistId);
                            } else if (entry.type === 'album' && entry.albumId) {
                              saveRecentSearchItem(entry);
                              openAlbumDetails(entry.albumId, 'album');
                            } else if (entry.type === 'playlist' && entry.playlistId) {
                              saveRecentSearchItem(entry);
                              openAlbumDetails(entry.playlistId, 'playlist');
                            } else if (entry.query || entry.title) {
                              const term = entry.query || entry.title;
                              setSearchInput(term);
                              runSearch(term, true);
                            }
                          }}
                          className="flex items-center gap-3 p-2 rounded-lg bg-[#1f1f1f] hover:bg-[#2a2a2a] cursor-pointer"
                        >
                          {entry.type === 'query' ? (
                            <div className="w-10 h-10 rounded-full bg-[#2a2a2a] flex items-center justify-center shrink-0">
                              <Search className="w-4 h-4 text-[#b3b3b3]" />
                            </div>
                          ) : (
                            <img
                              src={getThumbCoverUrl(entry.coverUrl, '150x150') || '/pwa-512x512.png'}
                              alt={entry.title}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleThumbFallbackError(e, entry.coverUrl)}
                              className={`w-10 h-10 object-cover shrink-0 ${
                                entry.type === 'artist' ? 'rounded-full' : 'rounded-md'
                              }`}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-white truncate">{entry.title}</p>
                            <p className="text-[11px] text-[#b3b3b3] truncate">{entry.subtitle}</p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${entry.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentSearchItem(entry.id);
                            }}
                            className="p-1 text-[#b3b3b3] hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={clearAllRecentSearches}
                          className="px-4 py-1.5 rounded-full border border-[#727272] hover:border-white text-xs font-bold text-white cursor-pointer transition-colors"
                        >
                          Clear recent searches
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Browse Categories Grid */}
                <div className="space-y-3">
                  <h3 className="text-base font-bold text-white">Browse all</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      {
                        title: 'Music',
                        query: 'hindi hits',
                        color: 'from-[#e1118c] to-[#b90b6d]',
                        imageUrl:
                          'https://c.saavncdn.com/450/Gehra-Hua-From-Dhurandhar-Hindi-2025-20251205154217-500x500.jpg',
                      },
                      {
                        title: 'Bollywood',
                        query: 'bollywood hits',
                        color: 'from-[#006450] to-[#004538]',
                        imageUrl:
                          'https://c.saavncdn.com/179/World-Music-Day-Best-Of-Bollywood-Hits-Hindi-2026-20260622111029-500x500.jpg',
                      },
                      {
                        title: 'Romance',
                        query: 'hindi romance',
                        color: 'from-[#2751d8] to-[#19308d]',
                        imageUrl:
                          'https://c.saavncdn.com/199/Shah-Rukh-Khan-Romance-Rhythm-Hindi-2025-20251114171238-500x500.jpg',
                      },
                      {
                        title: 'Party',
                        query: 'hindi party',
                        color: 'from-[#8d00d4] to-[#65009f]',
                        imageUrl:
                          'https://c.saavncdn.com/652/Nora-s-Global-Grooves-Hindi-2025-20250207121050-500x500.jpg',
                      },
                      {
                        title: 'Home of I-Pop',
                        query: 'hindi lofi',
                        color: 'from-[#10467a] to-[#092847]',
                        imageUrl:
                          'https://c.saavncdn.com/259/Tum-Mile-Lofi-Flip--Hindi-2021-20210730210034-500x500.jpg',
                      },
                      {
                        title: 'Made For You',
                        query: 'arijit singh',
                        color: 'from-[#7b3fb3] to-[#4c2473]',
                        imageUrl:
                          'https://c.saavncdn.com/840/Best-Of-Arijit-Singh-Collection-Of-Romantic-Songs-Hindi-2025-20251203161112-500x500.jpg',
                      },
                    ].map((cat, idx) => (
                      <button
                        key={cat.title}
                        type="button"
                        onClick={() => {
                          setSearchInput(cat.query);
                          runSearch(cat.query);
                        }}
                        className={`h-24 rounded-xl bg-gradient-to-br ${cat.color} p-3.5 text-left relative overflow-hidden cursor-pointer hover:brightness-110 active:scale-[0.98] transition-all`}
                      >
                        <span className="text-[15px] sm:text-base font-extrabold text-white relative z-10 block pr-12 leading-tight drop-shadow-sm">
                          {cat.title}
                        </span>
                        <img
                          src={cat.imageUrl}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src =
                              popularSongs[idx % Math.max(1, popularSongs.length)]?.coverUrl ||
                              '/pwa-512x512.png';
                          }}
                          className="absolute -right-2 -bottom-1.5 w-[66px] h-[66px] rounded-md object-cover shadow-[0_6px_16px_rgba(0,0,0,0.45)] rotate-[24deg] border border-white/15 pointer-events-none select-none"
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Discover Something New */}
                <div className="space-y-3 pt-1">
                  <h3 className="text-base font-bold text-white">Discover something new</h3>
                  <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                    {[
                      {
                        tag: '#south asian sufi',
                        query: 'hindi sufi',
                        imageUrl:
                          'https://c.saavncdn.com/351/Sufi-Gold-Hindi-2018-20180425-500x500.jpg',
                      },
                      {
                        tag: '#hindi pop',
                        query: 'hindi pop',
                        imageUrl:
                          'https://c.saavncdn.com/001/Rocky-Aur-Rani-Kii-Prem-Kahaani-Hindi-2023-20250130073112-500x500.jpg',
                      },
                      {
                        tag: '#road trip',
                        query: 'hindi road trip',
                        imageUrl:
                          'https://c.saavncdn.com/833/Road-Trip-Hits-Hindi-2025-20250903113400-500x500.jpg',
                      },
                      {
                        tag: '#retro gold',
                        query: '90s bollywood',
                        imageUrl:
                          'https://c.saavncdn.com/474/Main-Khiladi-Tu-Anari-Original-Motion-Picture-Soundtrack-Hindi-1994-20250912131553-500x500.jpg',
                      },
                    ].map((card, idx) => (
                      <button
                        key={card.tag}
                        type="button"
                        onClick={async () => {
                          const res = await searchMusicTracks(card.query, 12);
                          if (res.tracks.length > 0) {
                            onPlayQueue(res.tracks, 0, card.tag);
                          }
                        }}
                        className="w-[122px] sm:w-[136px] h-[180px] sm:h-[200px] shrink-0 rounded-2xl overflow-hidden relative bg-[#1c1c1c] border border-white/10 p-3 flex flex-col justify-end text-left cursor-pointer hover:border-white/30 active:scale-[0.98] transition-all"
                      >
                        <img
                          src={card.imageUrl}
                          alt={card.tag}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src =
                              popularSongs[(idx + 2) % Math.max(1, popularSongs.length)]?.coverUrl ||
                              '/pwa-512x512.png';
                          }}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent pointer-events-none"
                        />
                        <span className="text-xs font-bold text-white relative z-10 leading-snug drop-shadow">
                          {card.tag}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Spotify-Style Your Library View Overlay */}
      {bottomNav === 'library' && !activeCustomPlaylist && (
        <div className="lg:hidden fixed inset-0 z-30 bg-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-content-pb)]">
          <div className="max-w-4xl mx-auto space-y-3.5">
            <div className="sticky top-0 z-30 bg-[#121212] -mx-4 sm:-mx-8 px-4 sm:px-8 pt-[calc(max(8px,var(--tm-safe-top))+4px)] pb-2.5 space-y-3 border-b border-white/[0.04]">
              {/* Top Header Row: Avatar + Title + Recents / Search / Create(+) */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  {renderMobileAvatarButton()}
                  <h2 className="text-[22px] font-black text-white tracking-tight truncate">
                    Your Library
                  </h2>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExpandedShelf('recent')}
                    aria-label="Recently played"
                    title="Recently played"
                    className="w-9 h-9 rounded-full hover:bg-white/10 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                  >
                    <History className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLibrarySearchOpen((prev) => {
                        if (prev) setLibrarySearchText('');
                        return !prev;
                      });
                    }}
                    aria-label="Search in Your Library"
                    title="Search in Your Library"
                    className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-colors [-webkit-tap-highlight-color:transparent] ${
                      librarySearchOpen ? 'bg-white/15 text-[#1ed760]' : 'hover:bg-white/10 text-white'
                    }`}
                  >
                    <Search className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateSheet((p) => !p)}
                    aria-label="Create playlist"
                    title="Create playlist"
                    className="w-9 h-9 rounded-full hover:bg-white/10 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
                  >
                    <Plus className="w-6 h-6" />
                  </button>
                </div>
              </div>

              {librarySearchOpen && (
                <div className="relative">
                  <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={librarySearchText}
                    onChange={(e) => setLibrarySearchText(e.target.value)}
                    placeholder="Find in Your Library..."
                    className="w-full rounded-lg bg-[#242424] text-sm text-white placeholder:text-[#b3b3b3] pl-9 pr-9 py-2.5 focus:outline-none focus:ring-1 focus:ring-white/30"
                  />
                  {librarySearchText && (
                    <button
                      type="button"
                      onClick={() => setLibrarySearchText('')}
                      aria-label="Clear library search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#b3b3b3] hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {/* Spotify Library Filter Pills */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {libraryFilter !== 'all' ? (
                  <>
                    <button
                      type="button"
                      aria-label="Reset filter"
                      onClick={() => setLibraryFilter('all')}
                      className="w-8 h-8 rounded-full bg-[#242424] hover:bg-[#333333] text-white flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLibraryFilter('all')}
                      className="px-3.5 py-1.5 rounded-full text-xs bg-white text-black font-bold shrink-0 capitalize cursor-pointer [-webkit-tap-highlight-color:transparent]"
                    >
                      {libraryFilter}
                    </button>
                  </>
                ) : (
                  (
                    [
                      { id: 'playlists', label: 'Playlists' },
                      { id: 'albums', label: 'Albums' },
                      { id: 'artists', label: 'Artists' },
                      { id: 'downloaded', label: 'Downloaded' },
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setLibraryFilter(chip.id)}
                      className="px-3.5 py-1.5 rounded-full text-xs shrink-0 transition-colors cursor-pointer [-webkit-tap-highlight-color:transparent] bg-[#232323] text-white font-normal hover:bg-[#2a2a2a]"
                    >
                      {chip.label}
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Sort Trigger + Grid/List Toggle Row */}
            <div className="flex items-center justify-between pt-0.5">
              <button
                type="button"
                onClick={() => setShowLibrarySortSheet(true)}
                className="inline-flex items-center gap-1.5 py-1 pr-2 text-xs font-bold text-white cursor-pointer active:opacity-80 [-webkit-tap-highlight-color:transparent]"
              >
                <ArrowUpDown className="w-4 h-4" />
                <span>{librarySortLabelMap[librarySortBy]}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setLibraryViewMode((m) =>
                    m === 'list' || m === 'compact-list' ? 'grid' : 'list'
                  )
                }
                aria-label={
                  libraryViewMode === 'list' || libraryViewMode === 'compact-list'
                    ? 'Switch to grid view'
                    : 'Switch to list view'
                }
                className="p-1.5 text-white hover:text-white/80 cursor-pointer active:scale-95 transition-transform [-webkit-tap-highlight-color:transparent]"
              >
                {libraryViewMode === 'list' || libraryViewMode === 'compact-list' ? (
                  <LayoutGrid className="w-5 h-5" />
                ) : (
                  <List className="w-5 h-5" />
                )}
              </button>
            </div>

            {/* Library Items: List or Grid */}
            {sortedLibraryEntries.length === 0 ? (
              <p className="text-xs text-[#b3b3b3] py-10 text-center">
                No matching items in Your Library yet.
              </p>
            ) : libraryViewMode === 'grid' || libraryViewMode === 'compact-grid' ? (
              <div
                className={`grid gap-3.5 ${
                  libraryViewMode === 'compact-grid' ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'
                }`}
              >
                {sortedLibraryEntries.map((item) => (
                  <div
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    onClick={item.onTap}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        item.onTap();
                      }
                    }}
                    className="text-left space-y-2 cursor-pointer group"
                  >
                    {renderLibEntryThumb(item, 'w-full aspect-square', 'w-6 h-6')}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                      {libraryFilter !== 'artists' && (
                        <p className="text-xs text-[#b3b3b3] truncate flex items-center gap-1 mt-0.5">
                          {item.pinned && (
                            <Pin className="w-3 h-3 text-[#1ed760] fill-current shrink-0 rotate-45" />
                          )}
                          <span className="truncate">{item.subtitle}</span>
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {sortedLibraryEntries.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-2 group">
                    <button
                      type="button"
                      onClick={item.onTap}
                      className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer active:opacity-80 [-webkit-tap-highlight-color:transparent]"
                    >
                      {renderLibEntryThumb(item, 'w-16 h-16', 'w-6 h-6')}
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-white truncate">{item.title}</p>
                        {libraryFilter !== 'artists' && (
                          <p className="text-xs text-[#b3b3b3] truncate flex items-center gap-1 mt-0.5">
                            {item.pinned && (
                              <Pin className="w-3 h-3 text-[#1ed760] fill-current shrink-0 rotate-45" />
                            )}
                            <span className="truncate">{item.subtitle}</span>
                          </p>
                        )}
                      </div>
                    </button>
                    {item.onDelete && (
                      <button
                        type="button"
                        onClick={item.onDelete}
                        aria-label={`Delete ${item.title}`}
                        className="p-2 rounded-full text-[#7a7a7a] hover:text-red-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

              {!user && (
                <div className="p-4 rounded-2xl bg-[#1a1a1a] border border-white/10 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white">Sync playlists &amp; likes</p>
                    <p className="text-[11px] text-[#b3b3b3] truncate">
                      Sign in to save your custom playlists
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRequireAuth?.('Please sign up or sign in to access Your Library.')}
                    className="px-4 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              )}
            </div>
          </div>
      )}

      {/* Travel Moods Unlimited • Features & Tools View (Linked from Profile Menu) */}
      {showToolsView && !activeCustomPlaylist && (() => {
        const offlineBytes = offlineTracks.reduce((sum, t) => sum + (Number(t.fileSize) || 0), 0);
        const offlineMb = (offlineBytes / (1024 * 1024)).toFixed(1);
        const handleClearCache = async () => {
          try {
            const toDelete: string[] = [];
            for (let i = 0; i < window.localStorage.length; i++) {
              const k = window.localStorage.key(i);
              if (
                k &&
                (k.startsWith('travel_moods_lyrics_') ||
                  k.startsWith('travel_moods_rec_') ||
                  k.startsWith('travel_moods_canvas_'))
              ) {
                toDelete.push(k);
              }
            }
            toDelete.forEach((k) => window.localStorage.removeItem(k));
            if (typeof caches !== 'undefined') {
              const keys = await caches.keys();
              await Promise.all(keys.map((k) => caches.delete(k)));
            }
            if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
              const est = await navigator.storage.estimate();
              if (typeof est.usage === 'number') {
                setWebCacheEstimateMb((est.usage / (1024 * 1024)).toFixed(2));
              }
            }
            setPlaylistToast('Cache cleared cleanly!');
          } catch {
            setPlaylistToast('Could not clear some cache entries');
          }
          window.setTimeout(() => setPlaylistToast(null), 2400);
        };

        const handleClearDownloads = async () => {
          if (offlineTracks.length === 0) return;
          for (const t of offlineTracks) {
            await removeOfflineTrackNative(t.trackId);
          }
          setOfflineTracks(await getOfflineTracksNative().catch(() => []));
          setPlaylistToast('All offline downloads removed');
          window.setTimeout(() => setPlaylistToast(null), 2400);
        };

        const handleCheckApkUpdates = async () => {
          setApkUpdateInfo((prev) => ({ ...prev, checking: true, error: undefined, statusMessage: undefined }));
          try {
            if (isAndroidNativeApp()) {
              const nativeRes: ApkUpdateStatus | null = await checkForNativeApkUpdate();
              if (nativeRes) {
                setApkUpdateInfo({
                  checking: false,
                  updateAvailable: nativeRes.updateAvailable,
                  installedLabel: `v${nativeRes.installedVersionName} (build ${nativeRes.installedVersionCode}, ${
                    nativeRes.isDebugBuild ? 'debug' : 'release'
                  })`,
                  remoteLabel:
                    nativeRes.remoteVersionCode > 0
                      ? `v${nativeRes.remoteVersionName} (build ${nativeRes.remoteVersionCode}, ${nativeRes.remoteSignedMode})`
                      : 'Latest Release',
                  requiresReinstall: nativeRes.requiresReinstall,
                  publishedAt: nativeRes.publishedAt
                    ? new Date(nativeRes.publishedAt).toLocaleString()
                    : 'Latest available',
                  sizeMb: nativeRes.sizeBytes
                    ? (nativeRes.sizeBytes / (1024 * 1024)).toFixed(1)
                    : undefined,
                  downloadUrl: nativeRes.downloadUrl || GITHUB_RELEASES_URL,
                  statusMessage: nativeRes.updateAvailable
                    ? 'New APK update available!'
                    : 'Your APK is already on the latest build.',
                });
                return;
              }
            }
            const res = await fetch('https://api.github.com/repos/akramiyi/travel-moods/releases/latest');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const apkAsset = Array.isArray(data?.assets)
              ? data.assets.find((a: any) => String(a?.name || '').endsWith('.apk'))
              : null;
            setApkUpdateInfo({
              checking: false,
              publishedAt: apkAsset?.updated_at
                ? new Date(apkAsset.updated_at).toLocaleString()
                : data?.published_at
                ? new Date(data.published_at).toLocaleString()
                : 'Latest available',
              sizeMb: apkAsset?.size ? (apkAsset.size / (1024 * 1024)).toFixed(1) : undefined,
              downloadUrl: apkAsset?.browser_download_url || GITHUB_RELEASES_URL,
            });
          } catch {
            setApkUpdateInfo({
              checking: false,
              error: 'Could not reach GitHub Releases API right now.',
              downloadUrl: GITHUB_RELEASES_URL,
            });
          }
        };

        const handleInstallApkUpdate = async () => {
          const targetUrl = apkUpdateInfo.downloadUrl || GITHUB_RELEASES_URL;
          setApkUpdateInfo((prev) => ({ ...prev, installProgress: 0, error: undefined, statusMessage: 'Starting APK download...' }));
          const res = await startNativeApkDownloadAndInstall(targetUrl, (ev) => {
            if (ev.status === 'downloading') {
              setApkUpdateInfo((prev) => ({ ...prev, installProgress: ev.percent }));
            } else if (ev.status === 'installing') {
              setApkUpdateInfo((prev) => ({
                ...prev,
                installProgress: null,
                statusMessage: 'Opening Android installer...',
              }));
            } else {
              setApkUpdateInfo((prev) => ({
                ...prev,
                installProgress: null,
                error: ev.message || 'APK download failed',
              }));
            }
          });
          if (res.status === 'permission_required') {
            setApkUpdateInfo((prev) => ({
              ...prev,
              installProgress: null,
              statusMessage: res.message,
            }));
          } else if (res.status === 'error') {
            setApkUpdateInfo((prev) => ({
              ...prev,
              installProgress: null,
              error: res.message,
            }));
          }
        };

        const handleCheckOtaUpdates = async () => {
          setOtaUpdateInfo((prev) => ({ ...prev, checking: true, progress: null, message: undefined }));
          const res = await checkAndDownloadOtaUpdate((pct) => {
            setOtaUpdateInfo((prev) => ({ ...prev, progress: pct }));
          });
          setOtaUpdateInfo({
            checking: false,
            progress: null,
            status: res.status,
            currentBundleId: res.currentBundleId,
            readyBundleId: res.status === 'ready' ? res.manifest?.bundleId : undefined,
            message: res.message,
          });
        };

        return (
          <div
            className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#2a1f45] via-[#121212] via-35% to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
          >
            {renderMobileStatusBarScrim()}
            <div className="max-w-3xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setShowToolsView(false)}
                    className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer shrink-0"
                    aria-label="Back"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-5 h-5 text-[#1ed760] shrink-0" />
                    <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight truncate">
                      Features &amp; Tools
                    </h2>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white/10 text-white text-[10px] font-bold tracking-wider uppercase shrink-0">
                  100% Free
                </span>
              </div>

              <div className="rounded-2xl bg-gradient-to-br from-[#342357] via-[#1b1929] to-[#171717] border border-white/15 p-5 space-y-3 shadow-2xl">
                <span className="inline-block px-2.5 py-1 rounded-full bg-[#1ed760] text-black text-[10px] font-black uppercase tracking-wider">
                  Travel Moods Premium
                </span>
                <h3 className="text-2xl font-black text-white leading-tight">
                  Everything Unlocked Free
                </h3>
                <p className="text-xs text-white/80 leading-relaxed">
                  Ad-free 320kbps HD audio, offline APK downloads, native Equalizer, synced lyrics, and Canvas visuals — personal music player with zero subscriptions.
                </p>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowToolsView(false);
                      setShowDownloadedView(true);
                    }}
                    className="px-4 py-2 rounded-full bg-white hover:bg-white/90 text-black text-xs font-bold cursor-pointer active:scale-95 transition-transform"
                  >
                    Offline Library ({offlineTracks.length})
                  </button>
                  <a
                    href={GITHUB_RELEASES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Get Android App (GitHub)</span>
                  </a>
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-sm font-bold text-white px-0.5">Included Audio Features</h4>
                {[
                  {
                    title: 'Ad-Free 320kbps Direct Audio',
                    desc: 'Stream directly from CDN with zero ads and zero server buffering',
                    icon: Headphones,
                  },
                  {
                    title: 'Offline Listening',
                    desc: 'Download tracks directly on Android APK for playback anywhere',
                    icon: Download,
                  },
                  {
                    title: 'Equalizer, Crossfade & Sleep Timer',
                    desc: 'Flat, Road Bass, Vocal & Night Chill hardware presets + auto fade',
                    icon: Sparkles,
                  },
                  {
                    title: 'Canvas Loops & Synced Lyrics',
                    desc: 'Visual Now Playing loops with real-time & Hinglish lyrics',
                    icon: Disc,
                  },
                ].map((perk) => {
                  const PerkIcon = perk.icon;
                  return (
                    <div
                      key={perk.title}
                      className="p-3.5 rounded-xl bg-[#1a1a1a] border border-white/[0.07] flex items-center gap-3.5"
                    >
                      <span className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center shrink-0">
                        <PerkIcon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white">{perk.title}</p>
                        <p className="text-xs text-[#b3b3b3] leading-snug">{perk.desc}</p>
                      </div>
                      <Check className="w-4 h-4 text-[#1ed760] shrink-0" />
                    </div>
                  );
                })}
              </div>

              {/* Practical System & App Tools */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-white px-0.5">System &amp; Maintenance Tools</h4>

                {/* a) Offline Storage Manager */}
                <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">Offline Storage Manager</p>
                      <p className="text-xs text-[#b3b3b3]">
                        {offlineTracks.length} offline tracks ({offlineMb} MB)
                        {webCacheEstimateMb ? ` • App cache ~${webCacheEstimateMb} MB` : ''}
                      </p>
                    </div>
                    <Download className="w-5 h-5 text-[#1ed760] shrink-0" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowToolsView(false);
                        setShowDownloadedView(true);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Manage Offline Tracks
                    </button>
                    <button
                      type="button"
                      onClick={handleClearCache}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Clear Cache
                    </button>
                    {offlineTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearDownloads}
                        className="px-3.5 py-1.5 rounded-full bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-semibold cursor-pointer"
                      >
                        Clear All Downloads
                      </button>
                    )}
                  </div>
                </div>

                {/* b) Battery Optimization / Autostart Helper */}
                <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">Battery Optimization &amp; Autostart</p>
                      <p className="text-xs text-[#b3b3b3]">
                        {isNativeCapacitor()
                          ? batteryUnrestricted
                            ? 'Battery status: Unrestricted ✓'
                            : 'Allow Unrestricted battery so lock-screen playback never stops'
                          : 'System battery & data settings available in Android APK'}
                        {dataSaverActive ? ' • Data Saver ON' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!isNativeCapacitor()) {
                          setPlaylistToast('Battery settings open in Android APK');
                          window.setTimeout(() => setPlaylistToast(null), 2200);
                          return;
                        }
                        await requestUnrestrictedBattery();
                        const ignored = await checkBatteryOptimizationIgnored().catch(() => false);
                        setBatteryUnrestricted(ignored);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold cursor-pointer"
                    >
                      Battery Unrestricted Settings
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!isNativeCapacitor()) {
                          setPlaylistToast('Data Saver shortcut available in Android APK');
                          window.setTimeout(() => setPlaylistToast(null), 2200);
                          return;
                        }
                        await openDataSaverSettings();
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Data Saver Settings
                    </button>
                  </div>
                </div>

                {/* Cache, Network & Playback Diagnostics (L1-L9 + ExoPlayer Buffer) */}
                <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">Cache, Network &amp; Playback Diagnostics</p>
                      <p className="text-xs text-[#b3b3b3]">
                        Verify L1–L9 cache layers &amp; ExoPlayer network buffer directly on this device
                      </p>
                    </div>
                    <RefreshCw
                      className={`w-4 h-4 text-[#1ed760] shrink-0 ${diagRunning ? 'animate-spin' : ''}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-black/40 rounded-lg p-2.5 border border-white/5">
                    <div>
                      <span className="text-[#8e8e8e]">L3 Entries:</span>{' '}
                      <span className="text-white font-semibold">
                        {diagCacheStats ? `${diagCacheStats.persistedEntries}/${diagCacheStats.maxEntries}` : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8e8e8e]">L3 Hits / SWR:</span>{' '}
                      <span className="text-[#1ed760] font-semibold">
                        {diagCacheStats ? `${diagCacheStats.hits} / ${diagCacheStats.staleHits}` : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8e8e8e]">Edge Cache:</span>{' '}
                      <span className="text-white font-semibold">
                        {diagCacheStats?.lastServerSample?.xCacheStatus || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8e8e8e]">Network:</span>{' '}
                      <span className="text-white font-semibold">
                        {networkStatus.connected ? networkStatus.connectionType : 'offline'}
                        {networkStatus.lastLatencyMs !== null ? ` (${networkStatus.lastLatencyMs}ms)` : ''}
                      </span>
                    </div>
                    {isNativeQueueAvailable() && (
                      <>
                        <div>
                          <span className="text-[#8e8e8e]">ExoPlayer:</span>{' '}
                          <span className="text-white font-semibold">
                            {diagNativeState?.playbackState || 'IDLE'} •{' '}
                            {diagNativeState?.bufferAheadSec !== undefined
                              ? `${diagNativeState.bufferAheadSec.toFixed(0)}s buf`
                              : '0s buf'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#8e8e8e]">Audio Cache / Focus:</span>{' '}
                          <span className="text-white font-semibold">
                            {diagNativeState?.diskCacheBytes
                              ? `${(diagNativeState.diskCacheBytes / (1024 * 1024)).toFixed(1)}MB`
                              : '0MB'}{' '}
                            • {diagNativeState?.audioFocusLossReason || 'none'}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={diagRunning}
                      onClick={async () => {
                        setDiagRunning(true);
                        try {
                          const rep = await runApkCacheSelfTest(resolveApiUrl);
                          setDiagReport(rep);
                          await refreshDiagnosticsPanel();
                        } finally {
                          setDiagRunning(false);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {diagRunning ? 'Running L1–L9 Check...' : 'Verify L1–L9 Cache in APK'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void refreshDiagnosticsPanel()}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Refresh Status
                    </button>
                  </div>
                  {diagReport && (
                    <div className="space-y-1.5 pt-1 border-t border-white/10">
                      <p className="text-xs font-bold text-[#1ed760]">
                        Verified {diagReport.passedCount}/{diagReport.totalCount} layers
                      </p>
                      {diagReport.results.map((r) => (
                        <div key={r.layer} className="text-[11px] leading-snug">
                          <span className={r.passed ? 'text-[#1ed760] font-bold' : 'text-red-400 font-bold'}>
                            {r.passed ? 'PASS' : 'FAIL'}
                          </span>{' '}
                          <span className="text-white font-semibold">{r.layer}:</span>{' '}
                          <span className="text-[#b3b3b3]">{r.detail}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* c) Check for Web OTA & Native APK Updates */}
                {isAndroidNativeApp() && (
                  <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-white">Check for Web Updates (OTA)</p>
                        <p className="text-xs text-[#b3b3b3]">
                          Instant UI &amp; player updates without reinstalling APK
                          {otaUpdateInfo.currentBundleId ? ` • Bundle ${otaUpdateInfo.currentBundleId}` : ''}
                        </p>
                      </div>
                      <RefreshCw className={`w-4 h-4 text-[#b3b3b3] ${otaUpdateInfo.checking ? 'animate-spin' : ''}`} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCheckOtaUpdates}
                        disabled={otaUpdateInfo.checking}
                        className="px-3.5 py-1.5 rounded-full bg-white text-black hover:bg-white/90 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {otaUpdateInfo.checking
                          ? otaUpdateInfo.progress !== null && otaUpdateInfo.progress !== undefined
                            ? `Downloading ${otaUpdateInfo.progress}%`
                            : 'Checking...'
                          : 'Check Web Updates'}
                      </button>
                      {otaUpdateInfo.readyBundleId && (
                        <button
                          type="button"
                          onClick={() => void applyOtaUpdateRestart()}
                          className="px-3.5 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold cursor-pointer"
                        >
                          Restart to Apply Update
                        </button>
                      )}
                    </div>
                    {otaUpdateInfo.message && (
                      <p className={`text-xs font-mono ${otaUpdateInfo.status === 'error' ? 'text-amber-300' : 'text-[#1ed760]'}`}>
                        {otaUpdateInfo.message}
                      </p>
                    )}
                  </div>
                )}

                <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">Check for APK Updates</p>
                      <p className="text-xs text-[#b3b3b3]">
                        {installedAppMeta
                          ? `Installed: v${installedAppMeta.versionName} (build ${installedAppMeta.versionCode}, ${
                              installedAppMeta.isDebugBuild ? 'debug' : 'release'
                            })`
                          : 'Fetch latest Android build status from GitHub Releases'}
                      </p>
                    </div>
                    <RefreshCw className={`w-4 h-4 text-[#b3b3b3] ${apkUpdateInfo.checking ? 'animate-spin' : ''}`} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCheckApkUpdates}
                      disabled={apkUpdateInfo.checking}
                      className="px-3.5 py-1.5 rounded-full bg-white text-black hover:bg-white/90 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {apkUpdateInfo.checking ? 'Checking...' : 'Check for Updates'}
                    </button>
                    {isAndroidNativeApp() && apkUpdateInfo.updateAvailable && (
                      <button
                        type="button"
                        onClick={handleInstallApkUpdate}
                        disabled={apkUpdateInfo.installProgress !== null && apkUpdateInfo.installProgress !== undefined}
                        className="px-3.5 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {apkUpdateInfo.installProgress !== null && apkUpdateInfo.installProgress !== undefined
                          ? `Downloading ${apkUpdateInfo.installProgress}%`
                          : 'Download & Install Update'}
                      </button>
                    )}
                    <a
                      href={apkUpdateInfo.downloadUrl || GITHUB_RELEASES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open GitHub Releases</span>
                    </a>
                  </div>
                  {apkUpdateInfo.remoteLabel && (
                    <p className="text-xs text-white/80 font-mono">
                      Latest: {apkUpdateInfo.remoteLabel}
                    </p>
                  )}
                  {apkUpdateInfo.requiresReinstall && apkUpdateInfo.updateAvailable && (
                    <p className="text-xs text-amber-300">
                      Note: Switching from debug build to release-signed build requires uninstalling the old debug APK one last time if Android warns of a signature mismatch.
                    </p>
                  )}
                  {apkUpdateInfo.statusMessage && (
                    <p className="text-xs text-[#1ed760] font-mono">{apkUpdateInfo.statusMessage}</p>
                  )}
                  {apkUpdateInfo.publishedAt && (
                    <p className="text-xs text-[#1ed760] font-mono">
                      Published: {apkUpdateInfo.publishedAt}
                      {apkUpdateInfo.sizeMb ? ` (${apkUpdateInfo.sizeMb} MB)` : ''}
                    </p>
                  )}
                  {apkUpdateInfo.error && (
                    <p className="text-xs text-amber-300">{apkUpdateInfo.error}</p>
                  )}
                </div>

                {/* d) Background Playback & Troubleshooting Guide */}
                <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 space-y-2">
                  <p className="text-sm font-bold text-white">Background Playback Troubleshooting</p>
                  <ul className="text-xs text-[#b3b3b3] space-y-1.5 leading-relaxed">
                    <li>• Set Android Battery usage to <span className="text-white font-semibold">Unrestricted</span> above.</li>
                    <li>• On Realme/ColorOS/MIUI, enable <span className="text-white font-semibold">Allow Background Activity / Auto-launch</span> in App Info.</li>
                    <li>• Keep Android <span className="text-white font-semibold">Data Saver OFF</span> so 10+ queued tracks pre-resolve seamlessly.</li>
                    <li>• Calls pause audio automatically &amp; resume when ended; other media apps pause until resumed manually.</li>
                  </ul>
                </div>

                {/* e) GitHub Repo / About / Contact */}
                <div className="p-4 rounded-xl bg-[#1a1a1a] border border-white/10 flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-sm font-bold text-white">Travel Moods — Personal Music Player</p>
                    <p className="text-xs text-[#b3b3b3]">Open-source project • Feedback &amp; bug reports on GitHub</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={GITHUB_REPO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
                    >
                      GitHub Repo
                    </a>
                    <a
                      href={`${GITHUB_REPO_URL}/issues`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
                    >
                      Contact / Issues
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Inline Artist Profile (Spotify Parity) / Album Details View inside Center Panel */}
      {(detailLoading || selectedArtist || selectedCollection) && (
        <div
          ref={detailScrollRef}
          onScroll={(e) => setArtistScrollTop(e.currentTarget.scrollTop)}
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] overflow-y-auto overflow-x-hidden pb-[var(--tm-overlay-pb)] lg:pb-12 ${
            selectedCollection || detailLoading
              ? 'px-4 sm:px-6 bg-gradient-to-b from-[#1a3338] via-[#121212] to-[#121212]'
              : ''
          }`}
        >
          {(detailLoading || selectedCollection) && renderMobileStatusBarScrim('-mx-4 sm:-mx-6')}
          {detailLoading ? (
            <div className="max-w-3xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
              <button
                type="button"
                onClick={() => {
                  setSelectedArtist(null);
                  setSelectedCollection(null);
                  setDetailLoading(false);
                }}
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-sm text-[#b3b3b3]">
                <div className="w-10 h-10 rounded-full border-2 border-[#1ed760] border-t-transparent animate-spin" />
                <span>Loading artist &amp; tracks...</span>
              </div>
            </div>
          ) : selectedCollection ? (
            <div className="max-w-4xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
              <button
                type="button"
                onClick={() => {
                  setSelectedArtist(null);
                  setSelectedCollection(null);
                }}
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <div className="flex items-end gap-5">
                <img
                  src={selectedCollection.coverUrl || '/pwa-512x512.png'}
                  alt={selectedCollection.name}
                  className="w-28 h-28 sm:w-40 sm:h-40 rounded-lg object-cover shadow-2xl shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                    {selectedCollection.type === 'playlist' ? 'Playlist' : 'Album'}
                  </span>
                  <h3 className="text-2xl sm:text-4xl font-black text-white truncate">
                    {selectedCollection.name}
                  </h3>
                  {selectedCollection.description && (
                    <p className="text-xs text-white/75 line-clamp-2">{selectedCollection.description}</p>
                  )}
                  <p className="text-xs text-[#b3b3b3]">{formatPlaylistStats(selectedCollection.tracks)}</p>
                  {selectedCollection.tracks.length > 0 && (
                    <div className="flex items-center gap-2.5 flex-wrap pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onPlayQueue(selectedCollection.tracks, 0, selectedCollection.name);
                          setSelectedCollection(null);
                        }}
                        className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#1ed760] hover:bg-[#3be477] hover:scale-[1.04] active:scale-95 text-black flex items-center justify-center shadow-xl cursor-pointer transition-all duration-[50ms]"
                        aria-label={`Play ${selectedCollection.name}`}
                        title="Play All"
                      >
                        <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />
                      </button>
                      {isNativeQueueAvailable() && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleBulkOfflineDownload(
                              selectedCollection.name,
                              selectedCollection.tracks
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                          title="Download up to 50 songs for offline APK playback"
                        >
                          <ArrowDownCircle className="w-4 h-4 text-[#1ed760]" />
                          <span>Download Offline</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void handleExportM3u(selectedCollection.name, selectedCollection.tracks)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                        title="Export temporary .m3u playlist (VLC/Kodi)"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export .m3u</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                {selectedCollection.tracks.map((t, idx) => (
                  <div
                    key={`${t.id}-${idx}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onPlayQueue(selectedCollection.tracks, idx, selectedCollection.name);
                      setSelectedCollection(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onPlayQueue(selectedCollection.tracks, idx, selectedCollection.name);
                        setSelectedCollection(null);
                      }
                    }}
                    className="w-full flex items-center gap-3 p-2.5 rounded-md hover:bg-white/10 text-left cursor-pointer"
                  >
                    <span className="w-5 text-xs font-mono text-[#b3b3b3] text-right">{idx + 1}</span>
                    <img
                      src={t.coverUrl || '/pwa-512x512.png'}
                      alt={t.title}
                      className="w-10 h-10 rounded object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                      <p className="text-xs text-[#b3b3b3] truncate">
                        <ArtistLinks
                          artist={t.artist}
                          artistRefs={t.artistRefs}
                          onOpenArtist={openArtistProfileFromLink}
                          onAfterNavigate={() => setSelectedCollection(null)}
                        />
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[#b3b3b3]">{t.duration}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : selectedArtist ? (() => {
            const artistAvatar =
              selectedArtist.coverUrl ||
              `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedArtist.name)}&background=282828&color=fff&size=512`;
            const isFollowing = likedArtistIdSet.has(selectedArtist.id);
            const isPlayingThisArtist =
              isPlaying &&
              selectedArtist.topSongs.some((s) => s.id === currentTrackId || (s.track_id && s.track_id === currentTrackId));
            const fanCountNum = Number(selectedArtist.fanCount || 0) || 0;
            const followerNum = Number(selectedArtist.followerCount || 0) || 0;
            const heroStatText =
              fanCountNum > 0
                ? `${formatCompactCount(fanCountNum)} listeners${followerNum > 0 && followerNum !== fanCountNum ? ` • ${formatCompactCount(followerNum)} followers` : ''}`
                : followerNum > 0
                ? `${formatCompactCount(followerNum)} followers`
                : '';
            const showStickyHeader = artistScrollTop > 230;
            const heroLeadRelease =
              selectedArtist.latestRelease?.[0] ||
              selectedArtist.topAlbums?.[0] ||
              selectedArtist.singles?.[0] ||
              null;
            const previewThumb =
              heroLeadRelease?.coverUrl || selectedArtist.topSongs?.[0]?.coverUrl || artistAvatar;

            // Discography items by selected filter tab
            const popularReleasesPool: CatalogAlbum[] = [];
            const seenRelIds = new Set<string>();
            for (const item of [
              ...(selectedArtist.latestRelease || []),
              ...(selectedArtist.topAlbums || []),
              ...(selectedArtist.singles || []),
            ]) {
              if (!item?.id || seenRelIds.has(item.id)) continue;
              seenRelIds.add(item.id);
              popularReleasesPool.push(item);
            }
            const discographyItems =
              discographyFilter === 'albums'
                ? selectedArtist.topAlbums || []
                : discographyFilter === 'singles'
                ? [...(selectedArtist.singles || []), ...(selectedArtist.latestRelease || [])].filter(
                    (x, i, a) => x?.id && a.findIndex((y) => y.id === x.id) === i
                  )
                : popularReleasesPool;

            const hasRawBio = Boolean(
              selectedArtist.bio &&
                selectedArtist.bio.trim() &&
                !/^Artist\s*•/i.test(selectedArtist.bio.trim())
            );
            const fallbackSummary =
              selectedArtist.topSongs.length > 0
                ? `${selectedArtist.name} on Travel Moods — featuring ${selectedArtist.topSongs
                    .slice(0, 3)
                    .map((s) => `"${s.title}"`)
                    .join(', ')}${selectedArtist.topAlbums?.length ? ` across ${selectedArtist.topAlbums.length}+ albums and releases.` : '.'}`
                : `Discover top tracks and albums by ${selectedArtist.name} on Travel Moods.`;
            const bioDisplay = hasRawBio ? selectedArtist.bio!.trim() : fallbackSummary;

            const handlePlayTopOrPause = () => {
              if (selectedArtist.topSongs.length === 0) return;
              if (isPlayingThisArtist) {
                window.dispatchEvent(new CustomEvent('travel-moods-toggle-play'));
                return;
              }
              setArtistIsShuffled(false);
              onPlayQueue(selectedArtist.topSongs, 0, selectedArtist.name, {
                artistScope: selectedArtist.name,
              });
            };

            const handlePlayShuffledArtist = () => {
              if (selectedArtist.topSongs.length === 0) return;
              const copy = [...selectedArtist.topSongs];
              for (let i = copy.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [copy[i], copy[j]] = [copy[j], copy[i]];
              }
              setArtistIsShuffled(true);
              onPlayQueue(copy, 0, `${selectedArtist.name} Mix`, {
                artistScope: selectedArtist.name,
              });
            };

            return (
              <div className="relative min-h-full text-white">
                {/* Sticky Compact Spotify Header when Scrolled Past Hero (Safe-area aware on Android) */}
                <div
                  data-artist-sticky-header="true"
                  style={{
                    backgroundColor: artistCoverPalette.ambientHex || '#18181b',
                    backgroundImage: 'linear-gradient(rgba(18,18,18,0.88), rgba(18,18,18,0.88))',
                  }}
                  className={`sticky top-0 z-40 min-h-[calc(60px+var(--tm-safe-top))] lg:min-h-16 lg:h-16 -mb-[calc(60px+var(--tm-safe-top))] lg:-mb-16 pt-[calc(max(8px,var(--tm-safe-top))+6px)] pb-2.5 lg:py-0 px-4 sm:px-6 flex items-center gap-3.5 transition-opacity duration-200 ${
                    showStickyHeader
                      ? 'opacity-100 pointer-events-auto shadow-[0_8px_24px_rgba(0,0,0,0.55)]'
                      : 'opacity-0 pointer-events-none'
                  }`}
                >
                  <button
                    type="button"
                    aria-label="Back"
                    onClick={() => {
                      setSelectedArtist(null);
                      setSelectedCollection(null);
                    }}
                    className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/75 text-white flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  {selectedArtist.topSongs.length > 0 && (
                    <button
                      type="button"
                      aria-label={isPlayingThisArtist ? `Pause ${selectedArtist.name}` : `Play ${selectedArtist.name}`}
                      onClick={handlePlayTopOrPause}
                      className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#1ed760] hover:bg-[#3be477] hover:scale-[1.04] active:scale-95 text-black flex items-center justify-center shadow-lg shrink-0 cursor-pointer transition-all duration-[50ms]"
                    >
                      {isPlayingThisArtist ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>
                  )}
                  <h2 className="text-xl sm:text-2xl font-bold text-white truncate">
                    {selectedArtist.name}
                  </h2>
                </div>

                {/* Full-Bleed Edge-to-Edge Spotify Hero Banner */}
                <div
                  data-artist-hero="true"
                  style={{ backgroundColor: artistCoverPalette.ambientHex || '#282828' }}
                  className="relative w-full min-h-[300px] sm:min-h-[330px] md:h-[360px] overflow-hidden flex flex-col justify-between"
                >
                  {/* Atmospheric Blur Fill + Full-Bleed Portrait */}
                  <img
                    src={artistAvatar}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl scale-125 brightness-[0.5] saturate-150 pointer-events-none select-none"
                  />
                  <img
                    src={artistAvatar}
                    alt={selectedArtist.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedArtist.name)}&background=282828&color=fff&size=512`;
                    }}
                    className="absolute inset-0 w-full h-full object-cover object-[50%_22%] pointer-events-none select-none"
                  />
                  {/* Dual Scrim Gradients for Crisp Text Contrast */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/20"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/55 via-black/15 to-transparent"
                  />

                  {/* Top Back Navigation Control */}
                  <div className="relative z-10 px-4 sm:px-6 pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-4 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedArtist(null);
                        setSelectedCollection(null);
                      }}
                      className="w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Back"
                      title="Back"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Hero Bottom-Left Stack (Artist Name -> Verified Badge -> Stats) */}
                  <div className="relative z-10 px-4 sm:px-6 pb-5 sm:pb-6 pt-10 space-y-2">
                    <h1
                      data-artist-title="true"
                      className="text-[42px] sm:text-6xl xl:text-[82px] font-black tracking-tight leading-[1.02] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.6)] line-clamp-2"
                    >
                      {selectedArtist.name}
                    </h1>
                    <div className="flex items-center gap-1.5 text-sm sm:text-base font-medium text-white">
                      <BadgeCheck className="w-5 h-5 sm:w-6 sm:h-6 text-[#1ed760] fill-[#1ed760]/20 shrink-0" />
                      <span>Verified Artist</span>
                    </div>
                    {heroStatText && (
                      <p className="text-sm sm:text-base text-white/90 font-normal">
                        {heroStatText}
                      </p>
                    )}
                  </div>
                </div>

                {/* Adaptive Dominant Color Wash Behind Action Bar + Top of Popular */}
                <div className="relative">
                  <div
                    aria-hidden="true"
                    style={{
                      background: `linear-gradient(180deg, ${artistCoverPalette.ambientHex || '#2a2a2e'} 0%, #121212 100%)`,
                    }}
                    className="pointer-events-none absolute inset-x-0 top-0 h-[232px] opacity-65"
                  />

                  <div className="relative z-10 px-4 sm:px-6 space-y-8 pb-10">
                    {/* Spotify Action Bar (Play 56px | Preview Card | Shuffle | Follow/Following | ...) */}
                    <div
                      data-artist-action-bar="true"
                      className="pt-5 sm:pt-6 flex items-center gap-4 sm:gap-5 flex-wrap"
                    >
                      {selectedArtist.topSongs.length > 0 && (
                        <button
                          type="button"
                          aria-label={isPlayingThisArtist ? `Pause ${selectedArtist.name}` : `Play ${selectedArtist.name}`}
                          onClick={handlePlayTopOrPause}
                          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#1ed760] hover:bg-[#3be477] hover:scale-[1.04] active:scale-95 text-black flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.45)] cursor-pointer transition-[transform,background-color] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] shrink-0"
                        >
                          {isPlayingThisArtist ? (
                            <Pause className="w-6 h-6 fill-current" />
                          ) : (
                            <Play className="w-6 h-6 fill-current ml-0.5" />
                          )}
                        </button>
                      )}

                      {selectedArtist.topSongs.length > 0 && (
                        <button
                          type="button"
                          title={`Explore ${selectedArtist.name}`}
                          aria-label={`Explore ${selectedArtist.name}`}
                          onClick={() => {
                            if (isPlayingThisArtist && onOpenNowPlaying) {
                              onOpenNowPlaying();
                            } else {
                              handlePlayTopOrPause();
                            }
                          }}
                          className="relative w-[38px] h-[48px] rounded-[6px] p-[3px] border border-white/35 hover:border-white hover:scale-[1.04] bg-black/40 cursor-pointer transition-all duration-150 shrink-0 group/prev"
                        >
                          <img
                            src={previewThumb}
                            alt=""
                            className="w-full h-full rounded-[3px] object-cover group-hover/prev:brightness-110"
                          />
                        </button>
                      )}

                      {selectedArtist.topSongs.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Shuffle ${selectedArtist.name}`}
                          title="Shuffle play"
                          onClick={handlePlayShuffledArtist}
                          className={`relative w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-[color,transform] duration-150 hover:duration-[50ms] hover:scale-[1.04] ${
                            artistIsShuffled ? 'text-[#1ed760]' : 'text-[#b3b3b3] hover:text-white'
                          }`}
                        >
                          <Shuffle className="w-5 h-5" />
                          {artistIsShuffled && (
                            <span className="absolute -bottom-0.5 w-1 h-1 rounded-full bg-[#1ed760]" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          toggleLikeArtist({
                            id: selectedArtist.id,
                            name: selectedArtist.name,
                            coverUrl: selectedArtist.coverUrl,
                            role: 'Artist',
                          })
                        }
                        className={`h-8 px-4 rounded-full text-xs sm:text-sm font-bold border transition-[color,border-color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] hover:scale-[1.04] active:scale-95 cursor-pointer ${
                          isFollowing
                            ? 'border-white/75 text-white hover:border-white'
                            : 'border-[#7c7c7c] text-white hover:border-white'
                        }`}
                      >
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          aria-label={`More options for ${selectedArtist.name}`}
                          aria-expanded={showArtistMoreMenu}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowArtistMoreMenu((v) => !v);
                          }}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-[#b3b3b3] hover:text-white hover:scale-[1.04] transition-[color,transform] duration-150 hover:duration-[50ms] cursor-pointer"
                          title="More options"
                        >
                          <MoreHorizontal className="w-5 h-5" />
                        </button>

                        {showArtistMoreMenu && (
                          <div
                            role="menu"
                            onClick={(e) => e.stopPropagation()}
                            className="absolute left-0 top-10 z-50 w-52 rounded-lg bg-[#282828] border border-white/10 shadow-2xl p-1 text-white text-xs"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setShowArtistMoreMenu(false);
                                toggleLikeArtist({
                                  id: selectedArtist.id,
                                  name: selectedArtist.name,
                                  coverUrl: selectedArtist.coverUrl,
                                  role: 'Artist',
                                });
                              }}
                              className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                            >
                              {isFollowing ? <Check className="w-3.5 h-3.5 text-[#1ed760]" /> : <Plus className="w-3.5 h-3.5" />}
                              <span>{isFollowing ? 'Unfollow artist' : 'Follow artist'}</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={async () => {
                                setShowArtistMoreMenu(false);
                                const res = await searchMusicTracks(selectedArtist.name, 15).catch(() => ({ tracks: [] as Track[] }));
                                if (res.tracks.length > 0) {
                                  onPlayQueue(res.tracks, 0, `${selectedArtist.name} Radio`);
                                } else if (selectedArtist.topSongs.length > 0) {
                                  handlePlayShuffledArtist();
                                }
                              }}
                              className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                            >
                              <Radio className="w-3.5 h-3.5" />
                              <span>Go to artist radio</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={async () => {
                                setShowArtistMoreMenu(false);
                                const artistUrl = `${window.location.origin}/artist/${encodeURIComponent(selectedArtist.id)}`;
                                const ok = await copyShareLink(artistUrl);
                                setPlaylistToast(ok ? 'Artist link copied!' : 'Copy failed');
                                window.setTimeout(() => setPlaylistToast(null), 1800);
                              }}
                              className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy link to artist</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setShowArtistMoreMenu(false);
                                const artistUrl = `${window.location.origin}/artist/${encodeURIComponent(selectedArtist.id)}`;
                                openWhatsAppShare(`🎧 Listen to ${selectedArtist.name} on Travel Moods!`, artistUrl);
                              }}
                              className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer text-[#25D366]"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share on WhatsApp</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Section 1: Popular + Artist Pick (Responsive 2-Column on Wide Viewports) */}
                    <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_343px] gap-8 items-start">
                      {/* Popular Top Tracks */}
                      <div className="space-y-3 min-w-0">
                        <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">Popular</h2>
                        <div className="space-y-0.5">
                          {selectedArtist.topSongs.slice(0, artistVisibleCount).map((t, idx) => {
                            const isActive = currentTrackId === t.id;
                            const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                            const artMenuKey = `art-${t.track_id || t.id}-${idx}`;
                            const isMenuOpen = openTrackMenuId === artMenuKey;
                            const playRow = () => {
                              onPlayQueue(selectedArtist.topSongs, idx, selectedArtist.name, {
                                artistScope: selectedArtist.name,
                              });
                            };
                            return (
                              <div
                                key={`${t.id}-${idx}`}
                                role="button"
                                tabIndex={0}
                                onClick={playRow}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    playRow();
                                  }
                                }}
                                className={`relative w-full h-14 grid grid-cols-[24px_40px_minmax(0,1fr)_auto] sm:grid-cols-[24px_40px_minmax(0,1fr)_120px_132px] items-center gap-3.5 px-3 rounded-[4px] hover:bg-white/10 text-left cursor-pointer transition-colors group/artrow ${
                                  isActive ? 'bg-white/10' : ''
                                }`}
                              >
                                <div className="w-6 flex items-center justify-center shrink-0">
                                  <span
                                    className={`text-sm font-medium tabular-nums group-hover/artrow:hidden ${
                                      isActive ? 'text-[#1ed760]' : 'text-[#b3b3b3]'
                                    }`}
                                  >
                                    {idx + 1}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={isActive && isPlaying ? `Pause ${t.title}` : `Play ${t.title}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (isActive) {
                                        window.dispatchEvent(new CustomEvent('travel-moods-toggle-play'));
                                      } else {
                                        playRow();
                                      }
                                    }}
                                    className="hidden group-hover/artrow:flex items-center justify-center text-white cursor-pointer"
                                  >
                                    {isActive && isPlaying ? (
                                      <Pause className="w-3.5 h-3.5 fill-current" />
                                    ) : (
                                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                                    )}
                                  </button>
                                </div>

                                <img
                                  src={t.coverUrl || '/pwa-512x512.png'}
                                  alt={t.title}
                                  className="w-10 h-10 rounded-[4px] object-cover bg-[#282828] shrink-0"
                                />

                                <div className="min-w-0">
                                  <p
                                    className={`text-sm sm:text-[15px] font-semibold truncate ${
                                      isActive ? 'text-[#1ed760]' : 'text-white'
                                    }`}
                                  >
                                    {t.title}
                                  </p>
                                  <p className="text-xs sm:text-[13px] text-[#b3b3b3] truncate">
                                    <ArtistLinks
                                      artist={t.artist || selectedArtist.name}
                                      artistRefs={t.artistRefs}
                                      onOpenArtist={openArtistProfileFromLink}
                                    />
                                    {t.playCount && t.playCount > 0 ? (
                                      <span className="sm:hidden"> • {formatCompactCount(t.playCount)}</span>
                                    ) : null}
                                  </p>
                                </div>

                                <span className="hidden sm:block text-right text-sm text-[#b3b3b3] tabular-nums truncate">
                                  {t.playCount && t.playCount > 0 ? t.playCount.toLocaleString('en-US') : ''}
                                </span>

                                <div className="flex items-center justify-end gap-2.5 shrink-0">
                                  <button
                                    type="button"
                                    aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleLikeFromRow(t);
                                    }}
                                    className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-[opacity,color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] hover:scale-[1.04] active:scale-95 ${
                                      isLiked
                                        ? 'bg-[#1ed760] text-black opacity-100'
                                        : 'border border-white/40 text-[#b3b3b3] hover:text-white hover:border-white opacity-0 group-hover/artrow:opacity-100 focus-visible:opacity-100'
                                    }`}
                                    title={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                                  >
                                    {isLiked ? (
                                      <Check className="w-3 h-3 stroke-[3]" />
                                    ) : (
                                      <Plus className="w-3 h-3" />
                                    )}
                                  </button>

                                  <span className="hidden sm:inline text-[13px] text-[#b3b3b3] tabular-nums w-10 text-right">
                                    {t.duration && t.duration !== '0:00' ? t.duration : '--:--'}
                                  </span>

                                  <button
                                    type="button"
                                    aria-label={`More options for ${t.title}`}
                                    aria-expanded={isMenuOpen}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenTrackMenuId(isMenuOpen ? null : artMenuKey);
                                    }}
                                    className={`p-1 rounded-full text-[#b3b3b3] hover:text-white hover:scale-[1.04] cursor-pointer transition-[opacity,color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] ${
                                      isMenuOpen
                                        ? 'opacity-100 text-white'
                                        : 'opacity-70 sm:opacity-0 group-hover/artrow:opacity-100 focus-visible:opacity-100'
                                    }`}
                                    title="More options"
                                  >
                                    <MoreHorizontal className="w-4 h-4" />
                                  </button>
                                </div>

                                {isMenuOpen && (
                                  <div
                                    role="menu"
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute right-3 top-11 z-50 w-52 rounded-lg bg-[#282828] border border-white/10 shadow-2xl p-1 text-white text-xs"
                                  >
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenTrackMenuId(null);
                                        toggleLikeFromRow(t);
                                      }}
                                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                                    >
                                      <Heart className={`w-3.5 h-3.5 ${isLiked ? 'text-[#1ed760] fill-current' : ''}`} />
                                      <span>{isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenTrackMenuId(null);
                                        handleSaveTrackToFirstPlaylist(t);
                                      }}
                                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                                    >
                                      <ListPlus className="w-3.5 h-3.5" />
                                      <span>Add to My Playlist</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={async () => {
                                        setOpenTrackMenuId(null);
                                        const res = await searchMusicTracks(t.artist || t.title, 12);
                                        if (res.tracks.length > 0) {
                                          onPlayQueue(res.tracks, 0, `${t.title} Radio`);
                                        }
                                      }}
                                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                                    >
                                      <Radio className="w-3.5 h-3.5" />
                                      <span>Go to song radio</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={async () => {
                                        setOpenTrackMenuId(null);
                                        const ok = await copyShareLink(buildSongShareUrl(t, username || undefined));
                                        setPlaylistToast(ok ? 'Song link copied!' : 'Copy failed');
                                        window.setTimeout(() => setPlaylistToast(null), 1800);
                                      }}
                                      className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy song link</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {((artistHasMore && selectedArtist.topSongs.length > 0) || artistVisibleCount > 5) && (
                          <div className="flex items-center justify-center sm:justify-start gap-4 px-3 pt-2.5">
                            {artistHasMore && selectedArtist.topSongs.length > 0 && (
                              <button
                                type="button"
                                onClick={handleLoadMoreArtistSongs}
                                disabled={artistLoadingMore}
                                className="rounded-full border border-white/30 hover:border-white px-5 py-1.5 sm:border-0 sm:px-0 sm:py-0 text-xs sm:text-sm font-bold text-white sm:text-[#b3b3b3] sm:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {artistLoadingMore ? 'Loading...' : 'See more'}
                              </button>
                            )}
                            {artistVisibleCount > 5 && (
                              <button
                                type="button"
                                onClick={() => setArtistVisibleCount(5)}
                                className="rounded-full border border-white/25 hover:border-white px-5 py-1.5 sm:border-0 sm:px-0 sm:py-0 text-xs sm:text-sm font-bold text-[#b3b3b3] hover:text-white transition-colors cursor-pointer"
                              >
                                Show less
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Artist Pick Spotlight Card (Side-by-side on 2xl, cleanly stacked otherwise) */}
                      {(heroLeadRelease || selectedArtist.topSongs[0]) && (
                        <div className="space-y-3">
                          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                            Artist pick
                          </h2>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (heroLeadRelease?.id) {
                                openAlbumDetails(heroLeadRelease.id, 'album');
                              } else {
                                handlePlayTopOrPause();
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                e.currentTarget.click();
                              }
                            }}
                            className="relative w-full max-w-[343px] h-[230px] rounded-lg overflow-hidden bg-[#181818] shadow-xl group/pick cursor-pointer"
                          >
                            <img
                              src={previewThumb}
                              alt={heroLeadRelease?.name || selectedArtist.topSongs[0]?.title || selectedArtist.name}
                              className="absolute inset-0 w-full h-full object-cover group-hover/pick:scale-[1.03] transition-transform duration-300"
                            />
                            <div
                              aria-hidden="true"
                              className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/25"
                            />
                            <div className="relative z-10 h-full p-4 flex flex-col justify-between">
                              <div className="inline-flex items-center gap-2 self-start bg-white text-black px-2.5 py-1 rounded-full shadow-md max-w-full">
                                <img
                                  src={artistAvatar}
                                  alt=""
                                  className="w-5 h-5 rounded-full object-cover shrink-0"
                                />
                                <span className="text-xs font-bold truncate">
                                  {heroLeadRelease ? 'Latest release' : 'Top track on Travel Moods'}
                                </span>
                              </div>
                              <div className="flex items-end gap-3">
                                <img
                                  src={previewThumb}
                                  alt=""
                                  className="w-14 h-14 rounded object-cover shadow-lg shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-white truncate">
                                    {heroLeadRelease?.name || selectedArtist.topSongs[0]?.title}
                                  </p>
                                  <p className="text-xs text-white/80 truncate mt-0.5">
                                    {heroLeadRelease
                                      ? `${heroLeadRelease.year ? `${heroLeadRelease.year} • ` : ''}${heroLeadRelease.type || 'Album'}`
                                      : 'Popular track'}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Section 2: Discography (Popular releases / Albums / Singles and EPs) */}
                    {popularReleasesPool.length > 0 && (
                      <section aria-label="Discography" className="space-y-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                            Discography
                          </h2>
                          {discographyItems.length > 4 && (
                            <button
                              type="button"
                              onClick={() => setShowAllDiscography((v) => !v)}
                              className="text-xs sm:text-sm font-bold text-[#b3b3b3] hover:text-white hover:underline cursor-pointer"
                            >
                              {showAllDiscography ? 'Show less' : 'Show all'}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {(
                            [
                              { id: 'popular', label: 'Popular releases' },
                              { id: 'albums', label: 'Albums' },
                              { id: 'singles', label: 'Singles and EPs' },
                            ] as const
                          ).map((tab) => {
                            const active = discographyFilter === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setDiscographyFilter(tab.id)}
                                className={`h-8 px-3.5 rounded-full text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-white text-black'
                                    : 'bg-white/[0.08] text-white hover:bg-white/[0.16]'
                                }`}
                              >
                                {tab.label}
                              </button>
                            );
                          })}
                        </div>

                        {discographyItems.length === 0 ? (
                          <p className="text-xs text-[#b3b3b3] py-4">
                            No {discographyFilter === 'albums' ? 'albums' : 'singles'} listed for {selectedArtist.name}.
                          </p>
                        ) : (
                          <div
                            className={
                              showAllDiscography
                                ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4'
                                : 'flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1'
                            }
                          >
                            {(showAllDiscography ? discographyItems : discographyItems.slice(0, 12)).map((rel) => (
                              <div
                                key={`art-rel-${discographyFilter}-${rel.id}`}
                                role="button"
                                tabIndex={0}
                                onClick={() => openAlbumDetails(rel.id, 'album')}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openAlbumDetails(rel.id, 'album');
                                  }
                                }}
                                className={`${
                                  showAllDiscography ? 'w-full' : 'w-[144px] sm:min-w-[164px] sm:w-[172px] shrink-0'
                                } p-2.5 rounded-lg bg-[#181818] sm:bg-transparent hover:bg-[#1f1f1f] text-left cursor-pointer transition-colors group/disc`}
                              >
                                <div className="relative w-full aspect-square rounded-md overflow-hidden mb-2.5 bg-[#282828] shadow-lg">
                                  <img
                                    src={rel.coverUrl || '/pwa-512x512.png'}
                                    alt={rel.name}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                  <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover/disc:opacity-100 group-hover/disc:translate-y-0 transition-all duration-150">
                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                  </span>
                                </div>
                                <p className="text-sm font-semibold text-white truncate">{rel.name}</p>
                                <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                                  {rel.year ? `${rel.year} • ` : ''}
                                  {rel.type || 'Album'}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    )}

                    {/* Section 3: Featuring [Artist] Playlists */}
                    {selectedArtist.featuredPlaylists && selectedArtist.featuredPlaylists.length > 0 && (
                      <section aria-label={`Featuring ${selectedArtist.name}`} className="space-y-3.5">
                        <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                          Featuring {selectedArtist.name}
                        </h2>
                        <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1">
                          {selectedArtist.featuredPlaylists.slice(0, 10).map((pl) => (
                            <div
                              key={`art-pl-${pl.id}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => openAlbumDetails(pl.id, 'playlist')}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openAlbumDetails(pl.id, 'playlist');
                                }
                              }}
                              className="w-[144px] sm:min-w-[164px] sm:w-[172px] shrink-0 p-2.5 rounded-lg bg-[#181818] sm:bg-transparent hover:bg-[#1f1f1f] text-left cursor-pointer transition-colors group/pl"
                            >
                              <div className="relative w-full aspect-square rounded-md overflow-hidden mb-2.5 bg-[#282828] shadow-lg">
                                <img
                                  src={pl.coverUrl || '/pwa-512x512.png'}
                                  alt={pl.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover/pl:opacity-100 group-hover/pl:translate-y-0 transition-all duration-150">
                                  <Play className="w-4 h-4 fill-current ml-0.5" />
                                </span>
                              </div>
                              <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                              <p className="text-xs text-[#b3b3b3] line-clamp-2 mt-0.5">
                                {pl.subtitle || `Featuring ${selectedArtist.name}`}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Section 4: Fans also like (Circular Artist Cards) */}
                    {selectedArtist.similarArtists && selectedArtist.similarArtists.length > 0 && (
                      <section aria-label="Fans also like" className="space-y-3.5">
                        <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                          Fans also like
                        </h2>
                        <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1">
                          {selectedArtist.similarArtists.slice(0, 10).map((sim) => (
                            <div
                              key={`art-sim-${sim.id}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => openArtistProfile(sim.id, sim.name)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openArtistProfile(sim.id, sim.name);
                                }
                              }}
                              className="w-[136px] sm:min-w-[160px] sm:w-[168px] shrink-0 p-2.5 rounded-lg hover:bg-[#1f1f1f] text-left cursor-pointer transition-colors group/sim"
                            >
                              <div className="relative w-full aspect-square mb-2.5">
                                <div className="w-full h-full rounded-full overflow-hidden bg-[#282828] shadow-lg">
                                  <img
                                    src={
                                      sim.coverUrl ||
                                      `https://ui-avatars.com/api/?name=${encodeURIComponent(sim.name)}&background=282828&color=fff&size=256`
                                    }
                                    alt={sim.name}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <span className="absolute bottom-1 right-1 z-10 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover/sim:opacity-100 group-hover/sim:translate-y-0 transition-all duration-150">
                                  <Play className="w-4 h-4 fill-current ml-0.5" />
                                </span>
                              </div>
                              <p className="text-sm font-semibold text-white truncate">{sim.name}</p>
                              <p className="text-xs text-[#b3b3b3] truncate mt-0.5">Artist</p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Section 5: About Artist Card (Full-width Photo Card + Click to Open About Modal) */}
                    <section aria-label="About" className="space-y-3.5">
                      <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">About</h2>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setShowAboutModal(true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setShowAboutModal(true);
                          }
                        }}
                        className="relative w-full min-h-[290px] sm:h-[420px] rounded-lg overflow-hidden bg-[#282828] cursor-pointer group/about shadow-2xl"
                      >
                        <img
                          src={artistAvatar}
                          alt={selectedArtist.name}
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover object-[50%_20%] group-hover/about:scale-[1.01] transition-transform duration-300"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/15"
                        />
                        <div className="relative z-10 h-full p-5 sm:p-9 flex flex-col justify-end max-w-2xl">
                          {(fanCountNum > 0 || followerNum > 0) && (
                            <p className="text-sm sm:text-base font-bold text-white">
                              {fanCountNum > 0
                                ? `${fanCountNum.toLocaleString('en-US')} listeners`
                                : `${followerNum.toLocaleString('en-US')} followers`}
                              {fanCountNum > 0 && followerNum > 0 && followerNum !== fanCountNum
                                ? ` • ${formatCompactCount(followerNum)} followers`
                                : ''}
                            </p>
                          )}
                          <p className="text-xs sm:text-sm text-white/90 leading-relaxed line-clamp-3 mt-2">
                            {bioDisplay}
                          </p>
                        </div>
                      </div>
                    </section>
                  </div>
                </div>

                {/* About [Artist] Detail Modal */}
                {showAboutModal && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`About ${selectedArtist.name}`}
                    onClick={() => setShowAboutModal(false)}
                    className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-2xl max-h-[80vh] rounded-lg bg-[#121212] border border-white/10 text-white shadow-2xl overflow-y-auto"
                    >
                      <div className="relative h-56 sm:h-72 w-full bg-[#282828]">
                        <img
                          src={artistAvatar}
                          alt={selectedArtist.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-[50%_20%]"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#121212] via-black/30 to-transparent" />
                        <button
                          type="button"
                          aria-label="Close About dialog"
                          onClick={() => setShowAboutModal(false)}
                          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/65 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="p-6 space-y-5">
                        <div>
                          <h3 className="text-2xl sm:text-3xl font-black text-white">
                            {selectedArtist.name}
                          </h3>
                          <div className="flex items-center gap-4 flex-wrap mt-2">
                            {fanCountNum > 0 && (
                              <div>
                                <p className="text-xl font-bold text-white tabular-nums">
                                  {fanCountNum.toLocaleString('en-US')}
                                </p>
                                <p className="text-xs text-[#b3b3b3]">Listeners</p>
                              </div>
                            )}
                            {followerNum > 0 && (
                              <div>
                                <p className="text-xl font-bold text-white tabular-nums">
                                  {followerNum.toLocaleString('en-US')}
                                </p>
                                <p className="text-xs text-[#b3b3b3]">Followers</p>
                              </div>
                            )}
                          </div>
                        </div>
                        <p className="text-sm text-[#e0e0e0] leading-relaxed whitespace-pre-line">
                          {bioDisplay}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })() : null}
        </div>
      )}

      {/* Admin-Only Status of All Users Dashboard (Visible ONLY to meakramiyi@gmail.com) */}
      {showAdminUsersView && user && isAdminEmail(user.email) && !activeCustomPlaylist && (
        <div
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#133828] via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim()}
          <div className="max-w-4xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowAdminUsersView(false)}
                  className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-black text-white">Status of All Users</h2>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-[#1ed760]/20 text-[#1ed760] border border-[#1ed760]/30">
                      Admin
                    </span>
                  </div>
                  <p className="text-xs text-[#b3b3b3]">Only visible to {user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadAdminUsers}
                disabled={adminUsersLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${adminUsersLoading ? 'animate-spin' : ''}`} />
                <span>{adminUsersLoading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>

            {/* Summary Stats */}
            {(() => {
              const nowMs = Date.now();
              const isLiveNow = (u: AdminUserStatusItem) =>
                u.is_playing && u.updated_at && nowMs - new Date(u.updated_at).getTime() < 5 * 60 * 1000;
              const liveCount = adminUsers.filter(isLiveNow).length;
              const withMusicCount = adminUsers.filter((u) => Boolean(u.current_track)).length;
              const q = adminSearchQuery.trim().toLowerCase();
              const filtered = adminUsers.filter((u) => {
                if (adminFilter === 'live' && !isLiveNow(u)) return false;
                if (adminFilter === 'active' && !u.current_track) return false;
                if (!q) return true;
                return (
                  u.username.toLowerCase().includes(q) ||
                  (u.full_name || '').toLowerCase().includes(q) ||
                  (u.email || '').toLowerCase().includes(q) ||
                  (u.current_track?.title || '').toLowerCase().includes(q) ||
                  (u.current_track?.artist || '').toLowerCase().includes(q)
                );
              });

              return (
                <>
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                    <div className="rounded-xl bg-black/35 border border-white/10 p-3 sm:p-4">
                      <p className="text-[11px] font-semibold text-[#b3b3b3]">Registered Users</p>
                      <p className="text-xl sm:text-2xl font-black text-white mt-1">{adminUsers.length}</p>
                    </div>
                    <div className="rounded-xl bg-black/35 border border-white/10 p-3 sm:p-4">
                      <p className="text-[11px] font-semibold text-[#b3b3b3]">Listening Now</p>
                      <p className="text-xl sm:text-2xl font-black text-[#1ed760] mt-1">{liveCount}</p>
                    </div>
                    <div className="rounded-xl bg-black/35 border border-white/10 p-3 sm:p-4">
                      <p className="text-[11px] font-semibold text-[#b3b3b3]">With Play History</p>
                      <p className="text-xl sm:text-2xl font-black text-white mt-1">{withMusicCount}</p>
                    </div>
                  </div>

                  {adminNeedsSql && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs font-bold text-amber-300">
                          Live music tracking table (`user_activity`) is not created in Supabase yet.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(ADMIN_ACTIVITY_SQL).catch(() => {});
                            setAdminSqlCopied(true);
                            window.setTimeout(() => setAdminSqlCopied(false), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400 text-black text-[11px] font-bold cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{adminSqlCopied ? 'SQL Copied!' : 'Copy Setup SQL'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-amber-100/80">
                        {adminErrorDetail
                          ? `Supabase returned: ${adminErrorDetail}. Run the updated Setup SQL (with GRANTs) in Supabase SQL Editor.`
                          : 'Paste this SQL in Supabase SQL Editor to see live playing song, email, playlists, and recent history for every user.'}
                      </p>
                    </div>
                  )}

                  {/* Search & Filter */}
                  <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={adminSearchQuery}
                        onChange={(e) => setAdminSearchQuery(e.target.value)}
                        placeholder="Search by @username, name, email, or song..."
                        className="w-full bg-[#1f1f1f] text-white placeholder:text-[#8c8c8c] text-sm rounded-full pl-10 pr-4 py-2.5 border border-white/10 focus:outline-none focus:border-white/30"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'live', label: 'Live Now' },
                        { id: 'active', label: 'Has Song' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAdminFilter(tab.id as 'all' | 'live' | 'active')}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                            adminFilter === tab.id
                              ? 'bg-white text-black'
                              : 'bg-[#1f1f1f] text-white/80 hover:bg-[#2a2a2a]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Suspense fallback={null}>
                    <AdminCacheStatsCard />
                    <AdminDuoSection />
                  </Suspense>

                  {/* Users List */}
                  <div className="space-y-2.5">
                    {adminUsersLoading && adminUsers.length === 0 ? (
                      <div className="py-12 text-center text-sm text-[#b3b3b3]">Loading registered users...</div>
                    ) : filtered.length === 0 ? (
                      <div className="py-12 text-center text-sm text-[#b3b3b3]">No matching users found.</div>
                    ) : (
                      filtered.map((u) => {
                        const live = isLiveNow(u);
                        const isExpanded = selectedAdminUserId === u.user_id;
                        const mins = Math.floor((u.position_sec || 0) / 60);
                        const secs = Math.floor((u.position_sec || 0) % 60);
                        const posStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
                        return (
                          <div
                            key={u.user_id}
                            className="rounded-xl bg-[#181818] border border-white/10 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedAdminUserId((prev) => (prev === u.user_id ? null : u.user_id))
                              }
                              className="w-full p-3.5 flex items-center gap-3 text-left hover:bg-white/5 transition-colors cursor-pointer"
                            >
                              {u.avatar_url ? (
                                <img
                                  src={u.avatar_url}
                                  alt={u.username}
                                  referrerPolicy="no-referrer"
                                  className="w-11 h-11 rounded-full object-cover shrink-0 bg-[#282828]"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-full bg-[#1ed760] text-black font-black text-base flex items-center justify-center shrink-0">
                                  {(u.full_name || u.username || 'U')[0].toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-bold text-white truncate">
                                    {u.full_name || `@${u.username}`}
                                  </span>
                                  <span className="text-xs font-mono text-[#1ed760]">@{u.username}</span>
                                  {live ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1ed760]/20 text-[#1ed760] text-[10px] font-bold">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#1ed760] animate-pulse" />
                                      Playing Now
                                    </span>
                                  ) : u.current_track ? (
                                    <span className="px-2 py-0.5 rounded-full bg-white/10 text-[#b3b3b3] text-[10px] font-semibold">
                                      Last Played
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-white/5 text-[#7a7a7a] text-[10px]">
                                      Idle
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                                  {u.current_track
                                    ? `🎵 ${u.current_track.title} — ${u.current_track.artist}`
                                    : u.email || `User ID: ${u.user_id.slice(0, 8)}...`}
                                </p>
                              </div>
                              <ChevronRight
                                className={`w-4 h-4 text-[#b3b3b3] shrink-0 transition-transform ${
                                  isExpanded ? 'rotate-90' : ''
                                }`}
                              />
                            </button>

                            {isExpanded && (
                              <div className="px-4 pb-4 pt-2 border-t border-white/10 bg-black/25 space-y-3.5">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                  <div className="space-y-1">
                                    <p className="text-[#b3b3b3]">
                                      <span className="text-white/60">Email:</span>{' '}
                                      <span className="text-white font-medium">{u.email || 'Not synced yet'}</span>
                                    </p>
                                    <p className="text-[#b3b3b3]">
                                      <span className="text-white/60">User ID:</span>{' '}
                                      <span className="font-mono text-white/80">{u.user_id}</span>
                                    </p>
                                    <p className="text-[#b3b3b3]">
                                      <span className="text-white/60">Last Active:</span>{' '}
                                      <span className="text-white">
                                        {u.updated_at ? new Date(u.updated_at).toLocaleString() : 'Unknown'}
                                      </span>
                                    </p>
                                  </div>
                                  <div className="space-y-1">
                                    <p className="text-[#b3b3b3]">
                                      <span className="text-white/60">Liked Songs:</span>{' '}
                                      <span className="text-white font-bold">{u.liked_count}</span>
                                    </p>
                                    <p className="text-[#b3b3b3]">
                                      <span className="text-white/60">Playlists ({u.playlist_count}):</span>{' '}
                                      <span className="text-white">
                                        {u.playlist_names.length > 0 ? u.playlist_names.join(', ') : 'None'}
                                      </span>
                                    </p>
                                  </div>
                                </div>

                                {u.current_track && (
                                  <div className="rounded-lg bg-[#1f1f1f] p-3 flex items-center gap-3">
                                    <img
                                      src={u.current_track.coverUrl || '/pwa-512x512.png'}
                                      alt={u.current_track.title}
                                      className="w-14 h-14 rounded-md object-cover shrink-0 bg-[#282828]"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">
                                        {live ? 'Currently Playing' : 'Last Played Song'} • {posStr} / {u.current_track.duration || '0:00'}
                                      </p>
                                      <p className="text-sm font-bold text-white truncate">{u.current_track.title}</p>
                                      <p className="text-xs text-[#b3b3b3] truncate">
                                        {u.current_track.artist}
                                        {u.current_track.album ? ` • ${u.current_track.album}` : ''}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => onPlayQueue([u.current_track!], 0, 'bgradio')}
                                      className="px-3 py-1.5 rounded-full bg-[#1ed760] text-black text-xs font-bold shrink-0 cursor-pointer hover:scale-105 transition-transform"
                                    >
                                      Play
                                    </button>
                                  </div>
                                )}

                                {u.recent_tracks.length > 0 && (
                                  <div className="space-y-1.5">
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#b3b3b3]">
                                      Recent Songs ({u.recent_tracks.length})
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                      {u.recent_tracks.map((rt, rIdx) => (
                                        <div
                                          key={`${rt.id}-${rIdx}`}
                                          role="button"
                                          tabIndex={0}
                                          onClick={() => onPlayQueue(u.recent_tracks, rIdx, 'bgradio')}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                              e.preventDefault();
                                              onPlayQueue(u.recent_tracks, rIdx, 'bgradio');
                                            }
                                          }}
                                          className="flex items-center gap-2.5 p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-left cursor-pointer"
                                        >
                                          <img
                                            src={rt.coverUrl || '/pwa-512x512.png'}
                                            alt={rt.title}
                                            className="w-8 h-8 rounded object-cover shrink-0"
                                          />
                                          <div className="min-w-0 flex-1">
                                            <p className="text-xs font-semibold text-white truncate">{rt.title}</p>
                                            <p className="text-[10px] text-[#b3b3b3] truncate">
                                              <ArtistLinks
                                                artist={rt.artist}
                                                artistRefs={rt.artistRefs}
                                                onOpenArtist={openArtistProfileFromLink}
                                                onAfterNavigate={() => setShowAdminUsersView(false)}
                                              />
                                            </p>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Desktop Classic User Profile Inline View (Desktop Only) */}
      {showProfileView && user && !activeCustomPlaylist && (
        <div
          className={`hidden lg:block fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#2b3a42] via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          <div className="max-w-4xl mx-auto pt-5 space-y-6">
            <button
              type="button"
              onClick={() => setShowProfileView(false)}
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex items-end gap-5">
              {user.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Profile"
                  referrerPolicy="no-referrer"
                  className="w-28 h-28 sm:w-36 sm:h-36 rounded-full object-cover shadow-2xl shrink-0"
                />
              ) : (
                <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full bg-[#1ed760] text-black flex items-center justify-center text-4xl font-black shadow-2xl shrink-0">
                  {(user.email || 'U')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                  Profile
                </span>
                <h2 className="text-3xl sm:text-5xl font-black text-white truncate">
                  {profileDisplayName || user.user_metadata?.full_name || 'Travel Moods Listener'}
                </h2>
                <p className="text-xs sm:text-sm text-[#b3b3b3]">
                  <span className="text-[#1ed760] font-mono">@{username || 'listener'}</span> •{' '}
                  {customPlaylists.length} {customPlaylists.length === 1 ? 'Playlist' : 'Playlists'} •{' '}
                  {likedSongs.length} Liked {likedSongs.length === 1 ? 'Song' : 'Songs'}
                </p>
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {username && (
                    <>
                      <button
                        type="button"
                        onClick={() => openPublicProfile(username)}
                        className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                      >
                        Open /@{username}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const url = `${window.location.origin}/@${encodeURIComponent(username)}`;
                          const ok = await copyShareLink(url);
                          setPlaylistToast(ok ? 'Public profile link copied!' : 'Copy failed');
                          window.setTimeout(() => setPlaylistToast(null), 2000);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#1ed760]/20 hover:bg-[#1ed760]/30 text-[#1ed760] text-xs font-semibold cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Copy Profile Link</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setOnboardingMode('edit');
                      setShowOnboardingModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#1ed760]" />
                    <span>Edit Music Taste</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-lg font-bold text-white">Your Playlists</h3>
              {customPlaylists.length === 0 ? (
                <p className="text-xs text-[#b3b3b3]">No playlists created yet.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                  {customPlaylists.map((pl) => (
                    <button
                      key={`prof-desk-pl-${pl.id}`}
                      type="button"
                      onClick={() => {
                        setShowProfileView(false);
                        setActivePlaylistId(pl.id);
                      }}
                      className="p-3 rounded-lg bg-[#181818] hover:bg-[#242424] text-left transition-colors cursor-pointer"
                    >
                      <div className="w-full aspect-square rounded-md bg-[#282828] flex items-center justify-center mb-2.5 overflow-hidden">
                        {pl.coverUrl ? (
                          <img src={pl.coverUrl} alt={pl.name} className="w-full h-full object-cover" />
                        ) : (
                          <Music className="w-10 h-10 text-[#b3b3b3]" />
                        )}
                      </div>
                      <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                      <p className="text-xs text-[#b3b3b3] truncate">
                        By @{username || 'listener'} • {pl.tracks.length} songs
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile-Only Spotify-Style User Profile, Listening Stats, Updates & Settings Views */}
      {(showProfileView || profileSubView) && !activeCustomPlaylist && (
        <Suspense fallback={null}>
        <ProfileViewsSuite
          activeSubView={profileSubView || 'profile'}
          user={user}
          username={username}
          customPlaylists={customPlaylists}
          likedSongs={likedSongs}
          likedArtists={likedArtists}
          playedHistory={playedHistory}
          friendsFeed={friendsFeed}
          followedHandles={followedHandles}
          artistAvatarLookup={
            new Map(
              topArtists.map((a) => [
                a.name.trim().toLowerCase(),
                { id: a.id, coverUrl: a.coverUrl },
              ])
            )
          }
          userPreferences={userPreferences}
          onboardingLanguages={ONBOARDING_LANGUAGES}
          onboardingMoods={ONBOARDING_MOODS}
          offlineTracksCount={offlineTracks.length}
          offlineStorageMb={(
            offlineTracks.reduce((sum, t) => sum + (Number(t.fileSize) || 0), 0) /
            (1024 * 1024)
          ).toFixed(1)}
          romanizeLyrics={romanizeLyrics}
          onToggleRomanizeLyrics={toggleRomanizeLyrics}
          desktopOverlayPosClass={desktopOverlayPosClass}
          renderMobileStatusBarScrim={renderMobileStatusBarScrim}
          isClosing={isProfileClosing}
          onClose={closeProfileWithSlide}
          onNavigateSubView={(view) => {
            clearSlideExitTimers();
            closeAllSubViews();
            if (view === 'recents') {
              setExpandedShelf('recent');
            } else if (view === 'tools') {
              setShowToolsView(true);
            } else if (view === 'profile') {
              setShowProfileView(true);
            } else {
              setProfileSubView(view);
            }
          }}
          onOpenPlaylistDetails={(playlistId) => {
            setShowProfileView(false);
            setProfileSubView(null);
            setActivePlaylistId(playlistId);
          }}
          onOpenArtistProfile={(artistIdOrSlug, fallbackName) => {
            setShowProfileView(false);
            setProfileSubView(null);
            void openArtistProfile(artistIdOrSlug, fallbackName);
          }}
          onOpenPublicProfile={openPublicProfile}
          onPlayQueue={(tracks, index, label) => onPlayQueue(tracks, index, label)}
          onOpenAuth={(mode, forceForm) => onOpenAuth?.(mode, forceForm)}
          onOpenTasteEditor={() => {
            setOnboardingMode('edit');
            setShowOnboardingModal(true);
          }}
          onOpenDownloadedView={() => {
            closeAllSubViews();
            setShowDownloadedView(true);
          }}
          onOpenLegalModal={(tab) => setLegalModalTab(tab)}
          onOpenMoodsTab={() => onTabChange?.('moods')}
          onToast={(msg) => {
            setPlaylistToast(msg);
            window.setTimeout(() => setPlaylistToast(null), 2400);
          }}
          onUsernameUpdated={(nextU) => setUsername(nextU)}
          onOpenArtistFromLink={openArtistProfileFromLink}
          onCreatePlaylistPrompt={() => {
            if (!requireAuth('Please sign in to create playlists.')) return;
            setNewPlaylistName(`My playlist #${customPlaylists.length + 1}`);
            setShowNamePrompt(true);
          }}
        />
        </Suspense>
      )}

      {/* Public Profile View (/@username) & Follow / Public Playlists */}
      {(publicProfileLoading || publicProfile || publicProfileError) && !activeCustomPlaylist && (
        <div
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#1f3b3d] via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim()}
          <div className="max-w-4xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-6">
            <button
              type="button"
              onClick={() => {
                setPublicProfile(null);
                setPublicProfileError(null);
              }}
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            {publicProfileLoading ? (
              <div className="py-16 text-center text-sm text-[#b3b3b3]">Loading listener profile...</div>
            ) : publicProfileError || !publicProfile ? (
              <div className="p-8 rounded-xl bg-white/5 border border-white/10 text-center space-y-2">
                <p className="text-sm font-bold text-white">{publicProfileError || 'Profile not found'}</p>
                <p className="text-xs text-[#b3b3b3]">Make sure this listener has created playlists or enabled activity sync.</p>
              </div>
            ) : (
              <>
                <div className="flex items-end gap-5 flex-wrap">
                  {publicProfile.avatarUrl ? (
                    <img
                      src={publicProfile.avatarUrl}
                      alt={publicProfile.username}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 sm:w-32 sm:h-32 rounded-full object-cover shadow-2xl shrink-0"
                    />
                  ) : (
                    <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-full bg-[#1ed760] text-black flex items-center justify-center text-3xl font-black shadow-2xl shrink-0">
                      {publicProfile.username[0]?.toUpperCase() || 'U'}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                      Public Profile
                    </span>
                    <h2 className="text-2xl sm:text-4xl font-black text-white truncate">
                      {publicProfile.fullName || `@${publicProfile.username}`}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#b3b3b3]">
                      <span className="text-[#1ed760] font-mono">@{publicProfile.username}</span> •{' '}
                      {publicProfile.followersCount} followers • {publicProfile.followingCount} following • {publicProfile.playlists.length} public playlists
                    </p>
                    <div className="flex items-center gap-2.5 pt-1">
                      {(() => {
                        const isFollowing = followedHandles.some(
                          (f) =>
                            f.userId === publicProfile.userId ||
                            f.username.toLowerCase() === publicProfile.username.toLowerCase()
                        );
                        return (
                          <button
                            type="button"
                            onClick={() => toggleFollowPublicUser(publicProfile)}
                            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                              isFollowing
                                ? 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
                                : 'bg-[#1ed760] hover:brightness-110 text-black'
                            }`}
                          >
                            {isFollowing ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Following</span>
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Follow</span>
                              </>
                            )}
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={async () => {
                          const url = `${window.location.origin}/@${encodeURIComponent(publicProfile.username)}`;
                          const ok = await copyShareLink(url);
                          setPlaylistToast(ok ? 'Profile link copied!' : 'Copy failed');
                          window.setTimeout(() => setPlaylistToast(null), 2000);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>
                </div>

                {publicProfile.currentTrack && (
                  <div className="p-4 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono uppercase text-[#1ed760]">
                        {publicProfile.isPlaying ? 'Listening Now' : 'Recently Played'}
                      </p>
                      <p className="text-sm font-bold text-white truncate">
                        {publicProfile.currentTrack.title}
                      </p>
                      <p className="text-xs text-[#b3b3b3] truncate">
                        <ArtistLinks
                          artist={publicProfile.currentTrack.artist}
                          artistRefs={publicProfile.currentTrack.artistRefs}
                          onOpenArtist={openArtistProfileFromLink}
                          onAfterNavigate={() => setPublicProfile(null)}
                        />
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onPlayQueue([publicProfile.currentTrack!], 0, `@${publicProfile.username} track`)
                      }
                      className="w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                  </div>
                )}

                <div className="space-y-3">
                  <h3 className="text-lg font-bold text-white">Public Playlists</h3>
                  {publicProfile.playlists.length === 0 ? (
                    <p className="text-xs text-[#b3b3b3]">No public playlists shared yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                      {publicProfile.playlists.map((pl) => (
                        <button
                          key={`pub-pl-${pl.id}`}
                          type="button"
                          onClick={() => {
                            setPublicProfile(null);
                            setSharedPlaylistView({
                              name: pl.name,
                              by: publicProfile.username,
                              tracks: pl.tracks,
                              loading: false,
                            });
                          }}
                          className="p-3 rounded-lg bg-[#181818] hover:bg-[#242424] text-left transition-colors cursor-pointer"
                        >
                          <div className="w-full aspect-square rounded-md bg-[#282828] flex items-center justify-center mb-2.5 overflow-hidden">
                            {pl.coverUrl ? (
                              <img src={pl.coverUrl} alt={pl.name} className="w-full h-full object-cover" />
                            ) : pl.tracks[0]?.coverUrl ? (
                              <img src={pl.tracks[0].coverUrl} alt={pl.name} className="w-full h-full object-cover" />
                            ) : (
                              <Music className="w-10 h-10 text-[#b3b3b3]" />
                            )}
                          </div>
                          <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                          <p className="text-xs text-[#b3b3b3] truncate">
                            {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Offline Downloaded Songs View */}
      {showDownloadedView && !activeCustomPlaylist && (
        <div
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-emerald-950 via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim()}
          <div className="max-w-4xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-6">
            <button
              type="button"
              onClick={() => setShowDownloadedView(false)}
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex items-end gap-5">
              <div className="w-28 h-28 sm:w-40 sm:h-40 rounded-lg bg-gradient-to-br from-emerald-600 to-teal-900 flex items-center justify-center shrink-0 shadow-2xl">
                <Download className="w-12 h-12 sm:w-16 sm:h-16 text-white" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                  Offline Library
                </span>
                <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
                  Downloaded
                </h2>
                <p className="text-xs sm:text-sm text-[#b3b3b3]">
                  Saved on device • {offlineTracks.length} {offlineTracks.length === 1 ? 'song' : 'songs'}
                </p>
              </div>
            </div>

            {offlineTracks.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const qTracks: Track[] = offlineTracks.map((ot) => ({
                      id: `saavn-${ot.trackId || ot.id}`,
                      track_id: ot.trackId || ot.id,
                      youtubeId: '',
                      title: ot.title,
                      artist: ot.artist,
                      album: ot.album || 'Downloaded',
                      year: '2026',
                      duration: ot.duration || '0:00',
                      coverUrl: ot.artworkUrl || '/pwa-512x512.png',
                      audioUrl: ot.fileUri,
                      rawAudioUrl: ot.fileUri,
                    }));
                    onPlayQueue(qTracks, 0, 'Downloaded');
                  }}
                  className="w-12 h-12 rounded-full bg-[#1ed760] hover:scale-105 text-black flex items-center justify-center shadow-xl cursor-pointer transition-transform"
                  title="Play Downloaded Songs"
                >
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                </button>
              </div>
            )}

            {offlineTracks.length === 0 ? (
              <div className="p-8 rounded-xl bg-white/5 border border-white/10 text-center space-y-2">
                <p className="text-sm font-bold text-white">No offline downloads yet</p>
                <p className="text-xs text-[#b3b3b3]">
                  {isNativeQueueAvailable()
                    ? 'Tap the Download icon in Now Playing to save any track for offline playback.'
                    : 'Offline device storage is active in the Android APK. Open any track on Android to save it offline.'}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {(() => {
                  const qTracks: Track[] = offlineTracks.map((ot) => ({
                    id: `saavn-${ot.trackId || ot.id}`,
                    track_id: ot.trackId || ot.id,
                    youtubeId: '',
                    title: ot.title,
                    artist: ot.artist,
                    album: ot.album || 'Downloaded',
                    year: '2026',
                    duration: ot.duration || '0:00',
                    coverUrl: ot.artworkUrl || '/pwa-512x512.png',
                    audioUrl: ot.fileUri,
                    rawAudioUrl: ot.fileUri,
                  }));
                  return offlineTracks.map((ot, idx) => {
                    const isActive = currentTrackId === `saavn-${ot.trackId || ot.id}`;
                    return (
                      <div
                        key={`off-${ot.trackId || ot.id}-${idx}`}
                        className={`flex items-center gap-3 p-2.5 rounded-md hover:bg-white/10 transition-colors ${
                          isActive ? 'bg-white/10' : ''
                        }`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => onPlayQueue(qTracks, idx, 'Downloaded')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onPlayQueue(qTracks, idx, 'Downloaded');
                            }
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span className="w-6 text-xs font-mono text-[#b3b3b3] text-right shrink-0">
                            {idx + 1}
                          </span>
                          <img
                            src={ot.artworkUrl || '/pwa-512x512.png'}
                            alt={ot.title}
                            className="w-11 h-11 rounded object-cover shrink-0 bg-[#282828]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                              {ot.title}
                            </p>
                            <p className="text-xs text-[#b3b3b3] truncate">
                              <ArtistLinks
                                artist={ot.artist}
                                onOpenArtist={openArtistProfileFromLink}
                                onAfterNavigate={() => setShowDownloadedView(false)}
                              />
                              {ot.fileSize ? ` • ${(ot.fileSize / (1024 * 1024)).toFixed(1)} MB` : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${ot.title} offline download`}
                          onClick={() => removeOfflineTrackNative(ot.trackId || ot.id)}
                          className="p-2 rounded-full text-[#b3b3b3] hover:text-red-400 cursor-pointer shrink-0"
                          title="Delete offline file"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Spotify-Style Liked Songs Inline Center View */}
      {showLikedView && !activeCustomPlaylist && (
        <div
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#3b208c] via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim()}
          <div className="max-w-4xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-6">
            <button
              type="button"
              onClick={() => setShowLikedView(false)}
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex items-end gap-5">
              <div className="w-28 h-28 sm:w-40 sm:h-40 rounded-lg bg-gradient-to-br from-[#450af5] to-[#c4efd9] flex items-center justify-center shrink-0 shadow-2xl">
                <Heart className="w-12 h-12 sm:w-16 sm:h-16 text-white fill-current" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                  Playlist
                </span>
                <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
                  Liked Songs
                </h2>
                <p className="text-xs sm:text-sm text-[#b3b3b3]">
                  {user?.user_metadata?.full_name || 'Your Library'} • {formatPlaylistStats(likedSongs)}
                </p>
              </div>
            </div>

            {likedSongs.length > 0 && (
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => onPlayQueue(likedSongs, 0, 'Liked Songs')}
                  className="w-12 h-12 rounded-full bg-[#1ed760] hover:scale-105 text-black flex items-center justify-center shadow-xl cursor-pointer transition-transform"
                  title="Play Liked Songs"
                >
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                </button>
                {isNativeQueueAvailable() && (
                  <button
                    type="button"
                    onClick={() => void handleBulkOfflineDownload('Liked Songs', likedSongs)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                    title="Download up to 50 liked songs for offline APK playback"
                  >
                    <ArrowDownCircle className="w-4 h-4 text-[#1ed760]" />
                    <span>Download Offline</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleExportM3u('Liked Songs', likedSongs, username || undefined)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                  title="Export temporary .m3u playlist (1-3h links)"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export .m3u</span>
                </button>
              </div>
            )}

            {likedSongs.length === 0 ? (
              <div className="p-8 rounded-xl bg-white/5 border border-white/10 text-center space-y-2">
                <p className="text-sm font-bold text-white">Songs you like will appear here</p>
                <p className="text-xs text-[#b3b3b3]">
                  Save songs by tapping the + icon while listening.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {likedSongs.map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <div
                      key={`liked-${t.id}-${idx}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onPlayQueue(likedSongs, idx, 'Liked Songs')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPlayQueue(likedSongs, idx, 'Liked Songs');
                        }
                      }}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-md hover:bg-white/10 text-left cursor-pointer transition-colors ${
                        isActive ? 'bg-white/10' : ''
                      }`}
                    >
                      <span className="w-6 text-xs font-mono text-[#b3b3b3] text-right shrink-0">
                        {idx + 1}
                      </span>
                      <img
                        src={t.coverUrl || '/pwa-512x512.png'}
                        alt={t.title}
                        className="w-11 h-11 rounded object-cover shrink-0 bg-[#282828]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                          {t.title}
                        </p>
                        <p className="text-xs text-[#b3b3b3] truncate">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                            onAfterNavigate={() => setShowLikedView(false)}
                          />
                        </p>
                      </div>
                      <span className="text-xs font-mono text-[#b3b3b3] shrink-0">
                        {t.duration || ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Spotify-Style "Show all" Expanded Grid View */}
      {expandedShelf && !activeCustomPlaylist && !showLikedView && (
        <div
          key={`exp-shelf-${expandedShelf}`}
          className={`${
            isExpandedShelfClosing ? 'tm-mobile-page-exit' : 'tm-mobile-page-enter'
          } fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#1a2a2c] via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-6 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim('-mx-4 sm:-mx-6')}
          <div className="max-w-5xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={closeExpandedShelfWithSlide}
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer"
                aria-label="Back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                {expandedShelf === 'popular'
                  ? 'Trending songs'
                  : expandedShelf === 'albums'
                  ? 'Albums & Collections'
                  : expandedShelf === 'artists'
                  ? 'Popular artists'
                  : expandedShelf === 'recommended'
                  ? 'Recommended for today'
                  : expandedShelf === 'liked-albums'
                  ? 'Albums featuring songs you like'
                  : 'Recents'}
              </h2>
            </div>

            {expandedShelf === 'recommended' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {recommendedForTodayTracks.map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <div
                      key={`exp-rec-${t.id}-${idx}`}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        onPlayQueue(recommendedForTodayTracks, idx, 'Recommended for today')
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPlayQueue(recommendedForTodayTracks, idx, 'Recommended for today');
                        }
                      }}
                      className={`p-3 rounded-lg text-left transition-colors group cursor-pointer ${
                        isActive ? 'bg-[#1c251e] ring-1 ring-[#1ed760]/45' : 'hover:bg-[#1f1f1f]'
                      }`}
                    >
                      <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                        <img src={t.coverUrl} alt={t.title} loading="lazy" className="w-full h-full object-cover" />
                        <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                      <h3 className="font-semibold text-sm text-white truncate">{t.title}</h3>
                      <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                        <ArtistLinks
                          artist={t.artist}
                          artistRefs={t.artistRefs}
                          onOpenArtist={openArtistProfileFromLink}
                          onAfterNavigate={() => setExpandedShelf(null)}
                        />
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {expandedShelf === 'liked-albums' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {albumsFeaturingLikedSongs.map((alb) => (
                  <div
                    key={`exp-la-${alb.id || alb.name}`}
                    role="button"
                    tabIndex={0}
                    onClick={async () => {
                      setExpandedShelf(null);
                      if (alb.id) {
                        openAlbumDetails(alb.id);
                        return;
                      }
                      const res = await searchMusicTracks(alb.name, 6).catch(() => ({
                        albums: [] as CatalogAlbum[],
                      }));
                      if (res.albums && res.albums[0]?.id) {
                        openAlbumDetails(res.albums[0].id);
                        return;
                      }
                      if (alb.tracks.length > 0) {
                        onPlayQueue(alb.tracks, 0, alb.name);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.currentTarget.click();
                      }
                    }}
                    className="p-3 rounded-lg hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                  >
                    <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                      <img src={alb.coverUrl} alt={alb.name} loading="lazy" className="w-full h-full object-cover" />
                      <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                    <h3 className="font-semibold text-sm text-white truncate">{alb.name}</h3>
                    <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                      {alb.artist ? (
                        <ArtistLinks
                          artist={alb.artist}
                          onOpenArtist={openArtistProfileFromLink}
                          onAfterNavigate={() => setExpandedShelf(null)}
                        />
                      ) : null}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {expandedShelf === 'popular' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {popularSongs.map((t, idx) => {
                  const isActive = currentTrackId === t.id;
                  return (
                    <div
                      key={`exp-pop-${t.id}-${idx}`}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        onPlayQueue(popularSongs, idx, apiTracks.length > 0 ? 'bgradio' : 'Trending Songs')
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPlayQueue(popularSongs, idx, apiTracks.length > 0 ? 'bgradio' : 'Trending Songs');
                        }
                      }}
                      className={`p-3 rounded-lg text-left transition-colors group cursor-pointer ${
                        isActive ? 'bg-[#1c251e] ring-1 ring-[#1ed760]/45' : 'hover:bg-[#1f1f1f]'
                      }`}
                    >
                      <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                        <img src={t.coverUrl} alt={t.title} loading="lazy" className="w-full h-full object-cover" />
                        <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isActive && (
                          <Volume2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" aria-label="Playing" />
                        )}
                        <h3 className="font-semibold text-sm text-white truncate flex-1">
                          {t.title}
                        </h3>
                      </div>
                      <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                        <ArtistLinks
                          artist={t.artist}
                          artistRefs={t.artistRefs}
                          onOpenArtist={openArtistProfileFromLink}
                          onAfterNavigate={() => setExpandedShelf(null)}
                        />
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {expandedShelf === 'albums' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {topAlbums.length > 0
                  ? topAlbums.map((alb) => (
                      <div
                        key={`exp-alb-${alb.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setExpandedShelf(null);
                          openAlbumDetails(alb.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedShelf(null);
                            openAlbumDetails(alb.id);
                          }
                        }}
                        className="p-3 rounded-lg hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                      >
                        <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                          <img
                            src={alb.coverUrl || '/pwa-512x512.png'}
                            alt={alb.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 group-hover:opacity-100 transition-opacity">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        <h3 className="font-semibold text-sm text-white truncate">{alb.name}</h3>
                        <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                          {alb.artist ? (
                            <ArtistLinks
                              artist={alb.artist}
                              onOpenArtist={openArtistProfileFromLink}
                              onAfterNavigate={() => setExpandedShelf(null)}
                            />
                          ) : null}
                        </p>
                      </div>
                    ))
                  : albumGrid.map((alb) => (
                      <button
                        key={`exp-ag-${alb.name}`}
                        type="button"
                        onClick={() => onPlayQueue(alb.tracks, 0, alb.name)}
                        className="p-3 rounded-lg hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer"
                      >
                        <div className="relative w-full aspect-square rounded-md overflow-hidden bg-[#282828] mb-2.5 shadow-lg">
                          <img src={alb.coverUrl} alt={alb.name} loading="lazy" className="w-full h-full object-cover" />
                        </div>
                        <h3 className="font-semibold text-sm text-white truncate">{alb.name}</h3>
                        <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                          {alb.tracks.length} {alb.tracks.length === 1 ? 'track' : 'tracks'}
                        </p>
                      </button>
                    ))}
              </div>
            )}

            {expandedShelf === 'artists' && (() => {
              const displayArtists = artistSearchQuery.trim()
                ? artistSearchResults
                : [
                    ...topArtists,
                    ...likedArtists.filter((la) => !topArtists.some((ta) => ta.id === la.id)),
                  ];
              return (
                <div className="space-y-4">
                  <div className="relative max-w-md">
                    <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={artistSearchQuery}
                      onChange={(e) => setArtistSearchQuery(e.target.value)}
                      placeholder="Search any artist by name (e.g. Jubin Nautiyal, Sonu Nigam)..."
                      className="w-full pl-10 pr-9 py-2.5 rounded-full bg-[#242424] border border-white/10 focus:border-white/40 outline-none text-sm text-white placeholder-[#8e8e8e]"
                    />
                    {artistSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setArtistSearchQuery('')}
                        aria-label="Clear artist search"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#b3b3b3] hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {artistSearching ? (
                    <p className="text-xs text-[#b3b3b3]">Searching artists...</p>
                  ) : displayArtists.length === 0 ? (
                    <p className="text-sm text-[#b3b3b3]">No matching artists found.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                      {displayArtists.map((art) => {
                        const isArtLiked = likedArtistIdSet.has(art.id);
                        return (
                          <div
                            key={`exp-art-${art.id}`}
                            onClick={() => {
                              setExpandedShelf(null);
                              openArtistProfile(art.id);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setExpandedShelf(null);
                                openArtistProfile(art.id);
                              }
                            }}
                            className="p-3 rounded-lg hover:bg-[#1f1f1f] text-left transition-colors group cursor-pointer relative"
                          >
                            <div className="relative w-full aspect-square mb-2.5">
                              <div className="w-full h-full rounded-full overflow-hidden bg-[#282828] shadow-lg">
                                <img
                                  src={
                                    art.coverUrl && !art.coverUrl.includes('artist-default-')
                                      ? art.coverUrl
                                      : `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=random&size=256`
                                  }
                                  alt={art.name}
                                  onError={(e) => {
                                    e.currentTarget.onerror = null;
                                    e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(art.name)}&background=random&size=256`;
                                  }}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLikeArtist(art);
                                }}
                                aria-label={isArtLiked ? `Unfollow ${art.name}` : `Follow ${art.name}`}
                                title={isArtLiked ? 'Following (click to unfollow)' : 'Follow Artist'}
                                className={`absolute top-1 right-1 z-10 w-7 h-7 rounded-full flex items-center justify-center shadow-lg transition-all cursor-pointer ${
                                  isArtLiked
                                    ? 'bg-[#1ed760] text-black scale-100'
                                    : 'bg-black/80 text-white/90 hover:bg-black hover:text-white border border-white/25'
                                }`}
                              >
                                {isArtLiked ? (
                                  <Check className="w-4 h-4 stroke-[2.5]" />
                                ) : (
                                  <Plus className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <p className="text-sm font-semibold text-white truncate">{art.name}</p>
                              {isArtLiked && (
                                <Check className="w-3.5 h-3.5 text-[#1ed760] shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-[#b3b3b3] truncate mt-0.5">Artist</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {expandedShelf === 'recent' && (() => {
              const now = new Date();
              const todayKey = now.toDateString();
              const yest = new Date(now);
              yest.setDate(now.getDate() - 1);
              const yesterdayKey = yest.toDateString();

              const groups: Array<{ label: string; items: Array<{ track: Track & { playedAt?: string }; idx: number }> }> = [];
              const groupMap = new Map<string, Array<{ track: Track & { playedAt?: string }; idx: number }>>();

              recentSongs.forEach((t, idx) => {
                const rawDate = (t as Track & { playedAt?: string }).playedAt;
                const d = rawDate ? new Date(rawDate) : now;
                const validDate = Number.isNaN(d.getTime()) ? now : d;
                const ds = validDate.toDateString();
                const label =
                  ds === todayKey
                    ? 'Today'
                    : ds === yesterdayKey
                    ? 'Yesterday'
                    : validDate
                        .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
                        .replace(',', '');
                if (!groupMap.has(label)) {
                  const arr: Array<{ track: Track & { playedAt?: string }; idx: number }> = [];
                  groupMap.set(label, arr);
                  groups.push({ label, items: arr });
                }
                groupMap.get(label)!.push({ track: t, idx });
              });

              return (
                <div className="max-w-3xl space-y-5">
                  <div className="flex items-center gap-2 px-1">
                    <span className="h-8 px-3.5 rounded-full bg-[#242424] text-white text-xs font-semibold inline-flex items-center">
                      Music
                    </span>
                    <span className="text-xs text-[#b3b3b3]">
                      {recentSongs.length} {recentSongs.length === 1 ? 'track' : 'tracks'}
                    </span>
                  </div>
                  {groups.length === 0 ? (
                    <p className="text-sm text-[#b3b3b3] py-10">No recently played songs yet.</p>
                  ) : (
                    groups.map((grp) => (
                      <div key={grp.label} className="space-y-1.5">
                        <h3 className="text-base sm:text-lg font-bold text-white px-2 pb-1">
                          {grp.label}
                        </h3>
                        <div className="space-y-0.5">
                          {grp.items.map(({ track: t, idx }) => {
                            const isActive = currentTrackId === t.id;
                            const isLiked = likedSongs.some((x) => x.id === t.id);
                            const timeLabel = t.playedAt
                              ? new Date(t.playedAt).toLocaleTimeString([], {
                                  hour: 'numeric',
                                  minute: '2-digit',
                                  hour12: true,
                                }).toLowerCase()
                              : '';
                            return (
                              <div
                                key={`rec-row-${t.id}-${idx}`}
                                className="flex items-center gap-3.5 px-2.5 py-2 rounded-md hover:bg-[#1f1f1f] transition-colors group"
                              >
                                <button
                                  type="button"
                                  onClick={() => onPlayQueue(recentSongs, idx, 'Recent Songs')}
                                  className="relative w-12 h-12 rounded overflow-hidden bg-[#282828] shrink-0 cursor-pointer"
                                  aria-label={`Play ${t.title}`}
                                >
                                  <img
                                    src={t.coverUrl || '/pwa-512x512.png'}
                                    alt={t.title}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                  <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                    <Play className="w-5 h-5 text-white fill-current" />
                                  </span>
                                </button>

                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => onPlayQueue(recentSongs, idx, 'Recent Songs')}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      onPlayQueue(recentSongs, idx, 'Recent Songs');
                                    }
                                  }}
                                  className="min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <p className={`text-sm font-semibold truncate ${isActive ? 'text-[#1ed760]' : 'text-white'}`}>
                                    {t.title}
                                  </p>
                                  <p className="text-xs text-[#b3b3b3] truncate mt-0.5">
                                    Song •{' '}
                                    <ArtistLinks
                                      artist={t.artist}
                                      artistRefs={t.artistRefs}
                                      onOpenArtist={openArtistProfileFromLink}
                                      onAfterNavigate={() => setExpandedShelf(null)}
                                    />
                                    {timeLabel ? ` • ${timeLabel}` : ''}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleLikeFromRow(t);
                                    }}
                                    title={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                                    aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-opacity ${
                                      isLiked
                                        ? 'bg-[#1ed760] text-black opacity-100'
                                        : 'border border-white/30 text-white opacity-0 group-hover:opacity-100'
                                    }`}
                                  >
                                    {isLiked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Plus className="w-3.5 h-3.5" />}
                                  </button>
                                  <span className="text-xs font-mono text-[#b3b3b3] w-10 text-right hidden sm:inline">
                                    {t.duration}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Shared Playlist Deep-Link View */}
      {sharedPlaylistView && !activeCustomPlaylist && (
        <div
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#1e3a4a] via-[#121212] to-[#121212] overflow-y-auto px-4 sm:px-8 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim()}
          <div className="max-w-3xl mx-auto pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
            <button
              type="button"
              onClick={() => setSharedPlaylistView(null)}
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex items-end gap-4">
              <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-lg bg-gradient-to-br from-emerald-600 to-cyan-800 flex items-center justify-center shrink-0 shadow-2xl">
                <Music className="w-10 h-10 text-white" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  Shared Playlist
                </span>
                <h2 className="text-2xl sm:text-4xl font-black text-white truncate">
                  {sharedPlaylistView.name}
                </h2>
                <p className="text-xs text-[#b3b3b3]">
                  Shared by <span className="text-white font-mono">@{sharedPlaylistView.by}</span> •{' '}
                  {formatPlaylistStats(sharedPlaylistView.tracks)}
                </p>
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  {sharedPlaylistView.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPlayQueue(sharedPlaylistView.tracks, 0, sharedPlaylistView.name)
                      }
                      className="px-4 py-1.5 rounded-full bg-[#1ed760] hover:scale-105 text-black text-xs font-bold cursor-pointer transition-transform"
                    >
                      Play All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      if (!requireAuth('Please sign up or sign in to save this playlist.')) return;
                      const created = await createPlaylistInDb(user!.id, sharedPlaylistView.name);
                      if (created) {
                        for (const t of sharedPlaylistView.tracks) {
                          await addTrackToPlaylistInDb(user!.id, created.id, t);
                        }
                        created.tracks = sharedPlaylistView.tracks;
                        setCustomPlaylists((prev) => [created, ...prev]);
                        setSharedPlaylistView(null);
                        setActivePlaylistId(created.id);
                      }
                    }}
                    className="px-4 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                  >
                    Save to My Library
                  </button>
                  {sharedPlaylistView.tracks.length > 0 && isNativeQueueAvailable() && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleBulkOfflineDownload(
                          sharedPlaylistView.name,
                          sharedPlaylistView.tracks
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                    >
                      <ArrowDownCircle className="w-3.5 h-3.5 text-[#1ed760]" />
                      <span>Download Offline</span>
                    </button>
                  )}
                  {sharedPlaylistView.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleExportM3u(
                          sharedPlaylistView.name,
                          sharedPlaylistView.tracks,
                          sharedPlaylistView.by
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export .m3u</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {sharedPlaylistView.loading ? (
              <div className="py-12 text-center text-sm text-[#b3b3b3]">
                Loading shared playlist tracks...
              </div>
            ) : sharedPlaylistView.tracks.length === 0 ? (
              <div className="p-6 rounded-xl bg-white/5 border border-white/10 text-center text-xs text-[#b3b3b3]">
                This shared playlist has no tracks yet.
              </div>
            ) : (
              <div className="space-y-1">
                {sharedPlaylistView.tracks.map((t, idx) => (
                  <div
                    key={`sh-${t.id}-${idx}`}
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      onPlayQueue(sharedPlaylistView.tracks, idx, sharedPlaylistView.name)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onPlayQueue(sharedPlaylistView.tracks, idx, sharedPlaylistView.name);
                      }
                    }}
                    className="w-full flex items-center gap-3 p-2.5 rounded-md hover:bg-white/10 text-left cursor-pointer"
                  >
                    <span className="w-5 text-xs font-mono text-[#b3b3b3] text-right">
                      {idx + 1}
                    </span>
                    <img
                      src={t.coverUrl || '/pwa-512x512.png'}
                      alt={t.title}
                      className="w-10 h-10 rounded object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                      <p className="text-xs text-[#b3b3b3] truncate">
                        <ArtistLinks
                          artist={t.artist}
                          artistRefs={t.artistRefs}
                          onOpenArtist={openArtistProfileFromLink}
                          onAfterNavigate={() => setSharedPlaylistView(null)}
                        />
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pic-1 Spotify Playlist Detail View (Full-width Center Panel Proportions) */}
      {activeCustomPlaylist && (
        <div
          className={`tm-mobile-page-enter fixed inset-x-0 top-0 bottom-[var(--tm-overlay-bottom)] z-[35] lg:left-[var(--tm-left,296px)] lg:top-16 lg:rounded-lg ${desktopOverlayPosClass} bg-[#121212] bg-gradient-to-b from-[#175c67] via-[#121212] via-35% to-[#121212] overflow-y-auto px-4 sm:px-6 pb-[var(--tm-overlay-pb)] lg:pb-10`}
        >
          {renderMobileStatusBarScrim('-mx-4 sm:-mx-6')}
          <div className="w-full pt-[max(1rem,calc(var(--tm-safe-top)+8px))] lg:pt-5 space-y-5">
            <div className="flex items-end gap-4 sm:gap-6 pt-1">
              {/* 192x192px Spotify Cover with auto 2x2 collage or custom photo */}
              <button
                type="button"
                onClick={() => openEditDetailsForPlaylist(activeCustomPlaylist)}
                className="relative w-28 h-28 sm:w-48 sm:h-48 rounded-md bg-[#282828] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.65)] group cursor-pointer"
                title="Choose photo"
              >
                {activeCustomPlaylist.coverUrl ? (
                  <img
                    src={activeCustomPlaylist.coverUrl}
                    alt={activeCustomPlaylist.name}
                    className="w-full h-full object-cover"
                  />
                ) : activeCustomPlaylist.tracks.length >= 4 ? (
                  <div className="w-full h-full grid grid-cols-2 grid-rows-2">
                    {activeCustomPlaylist.tracks.slice(0, 4).map((tr, i) => (
                      <img
                        key={`collage-${i}`}
                        src={tr.coverUrl || '/pwa-512x512.png'}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ))}
                  </div>
                ) : activeCustomPlaylist.tracks[0]?.coverUrl ? (
                  <img
                    src={activeCustomPlaylist.tracks[0].coverUrl}
                    alt={activeCustomPlaylist.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music className="w-14 h-14 text-[#7f7f7f]" />
                )}
                <div className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center gap-1.5 transition-opacity">
                  <Pencil className="w-7 h-7 text-white" />
                  <span className="text-xs font-bold text-white">Choose photo</span>
                </div>
              </button>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlaylistId(null);
                      setShowAddToPlaylist(false);
                    }}
                    className="p-1.5 rounded-full bg-black/35 hover:bg-black/60 text-white cursor-pointer"
                    title="Back"
                    aria-label="Back"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-semibold text-white/90 flex items-center gap-1">
                    {activeCustomPlaylist.isPrivate ? (
                      <>
                        <Lock className="w-3 h-3" />
                        <span>Private Playlist</span>
                      </>
                    ) : (
                      <span>Public Playlist</span>
                    )}
                  </span>
                </div>
                <h2
                  onClick={() => openEditDetailsForPlaylist(activeCustomPlaylist)}
                  className="text-3xl sm:text-5xl lg:text-6xl font-black text-white truncate tracking-tight leading-tight pb-1 cursor-pointer hover:underline"
                >
                  {activeCustomPlaylist.name}
                </h2>
                {activeCustomPlaylist.description && (
                  <p className="text-xs text-white/80 line-clamp-2">
                    {activeCustomPlaylist.description}
                  </p>
                )}
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {user?.user_metadata?.avatar_url && (
                    <img
                      src={user.user_metadata.avatar_url}
                      alt="Owner"
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  )}
                  <span className="text-xs sm:text-sm text-white font-bold">
                    {user?.user_metadata?.full_name || 'Travel Moods Listener'}
                  </span>
                  {username && (
                    <span className="text-xs font-mono text-[#1ed760]">@{username}</span>
                  )}
                  <span className="text-xs sm:text-sm text-white/75">
                    • {formatPlaylistStats(activeCustomPlaylist.tracks)}
                  </span>
                </div>
              </div>
            </div>

            {/* Pic-1 Primary Action Row: Big Green Play Circle + WhatsApp + Copy Link */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-4 flex-wrap">
                {activeCustomPlaylist.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayQueue(activeCustomPlaylist.tracks, 0, activeCustomPlaylist.name)}
                    className="w-14 h-14 rounded-full bg-[#1ed760] hover:scale-105 active:scale-95 text-black flex items-center justify-center shadow-xl cursor-pointer transition-transform"
                    title={`Play ${activeCustomPlaylist.name}`}
                  >
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const url = buildPlaylistShareUrl(activeCustomPlaylist, username || undefined);
                    openWhatsAppShare(
                      `🎧 Check out my playlist "${activeCustomPlaylist.name}" on Travel Moods!`,
                      url
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#25D366] hover:brightness-110 text-black text-xs font-bold cursor-pointer"
                  title="Share on WhatsApp"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const url = buildPlaylistShareUrl(activeCustomPlaylist, username || undefined);
                    const ok = await copyShareLink(url);
                    setPlaylistToast(ok ? 'Playlist link copied!' : 'Copy failed');
                    window.setTimeout(() => setPlaylistToast(null), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                  title="Copy Playlist Link"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadPlaylistJsonFile(activeCustomPlaylist, username || undefined);
                    setPlaylistToast('Exported playlist JSON!');
                    window.setTimeout(() => setPlaylistToast(null), 2200);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                  title="Export Playlist JSON"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export JSON</span>
                </button>
                {activeCustomPlaylist.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleExportM3u(
                        activeCustomPlaylist.name,
                        activeCustomPlaylist.tracks,
                        username || undefined
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                    title="Export lightweight .m3u playlist (temporary stream URLs)"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export .m3u</span>
                  </button>
                )}
                {activeCustomPlaylist.tracks.length > 0 && isNativeQueueAvailable() && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleBulkOfflineDownload(
                        activeCustomPlaylist.name,
                        activeCustomPlaylist.tracks
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                    title="Download up to 50 songs offline via OfflineAudioStore"
                  >
                    <ArrowDownCircle className="w-3.5 h-3.5 text-[#1ed760]" />
                    <span>Download Offline</span>
                  </button>
                )}
              </div>

              {/* Pic-1 Secondary Pill Row: + Add | Name and details */}
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowAddToPlaylist((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    showAddToPlaylist
                      ? 'bg-white text-black'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditDetailsForPlaylist(activeCustomPlaylist)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>Name and details</span>
                </button>
              </div>

              {playlistToast && (
                <p className="text-xs font-mono text-emerald-300">{playlistToast}</p>
              )}
            </div>

            {activeCustomPlaylist.tracks.length > 0 && (
              <div className="space-y-1">
                {/* Pic-2 Spotify Table Header (# | Title | Album | Date added | Clock) */}
                <div className="grid grid-cols-[24px_minmax(0,1fr)_96px] sm:grid-cols-[28px_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_96px] items-center gap-3 px-3 py-2 border-b border-white/10 text-xs font-medium text-[#b3b3b3]">
                  <span className="text-center">#</span>
                  <span>Title</span>
                  <span className="hidden sm:block truncate">Album</span>
                  <span className="hidden sm:block truncate">Date added</span>
                  <span className="flex items-center justify-end pr-7">
                    <Clock className="w-4 h-4" />
                  </span>
                </div>

                {activeCustomPlaylist.tracks.map((t, idx) => {
                  const isLiked = likedSongs.some((x) => isSameTrack(x, t));
                  const isMenuOpen = openTrackMenuId === `${t.id}-${idx}`;
                  return (
                    <div
                      key={`${t.id}-${idx}`}
                      className="relative grid grid-cols-[24px_minmax(0,1fr)_96px] sm:grid-cols-[28px_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_96px] items-center gap-3 px-3 py-2 rounded-md hover:bg-white/10 group transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayQueue(activeCustomPlaylist.tracks, idx, activeCustomPlaylist.name)}
                        className="flex items-center justify-center text-xs font-mono text-[#b3b3b3] group-hover:text-white cursor-pointer"
                        title="Play"
                      >
                        <span className="group-hover:hidden">{idx + 1}</span>
                        <Play className="w-3.5 h-3.5 fill-current hidden group-hover:block text-white" />
                      </button>

                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onPlayQueue(activeCustomPlaylist.tracks, idx, activeCustomPlaylist.name)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPlayQueue(activeCustomPlaylist.tracks, idx, activeCustomPlaylist.name);
                          }
                        }}
                        className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                      >
                        <img
                          src={t.coverUrl || '/pwa-512x512.png'}
                          alt={t.title}
                          className="w-10 h-10 rounded object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                          <p className="text-xs text-[#b3b3b3] truncate">
                            <ArtistLinks
                              artist={t.artist}
                              artistRefs={t.artistRefs}
                              onOpenArtist={openArtistProfileFromLink}
                              onAfterNavigate={() => setActivePlaylistId(null)}
                            />
                          </p>
                        </div>
                      </div>

                      <span className="hidden sm:block text-xs text-[#b3b3b3] truncate">
                        {t.album || 'Single'}
                      </span>

                      <span className="hidden sm:block text-xs text-[#b3b3b3] truncate">
                        {formatRelativeDateAdded((t as any).addedAt)}
                      </span>

                      <div className="flex items-center justify-end gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleLikeFromRow(t)}
                          aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-[opacity,color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)] hover:scale-[1.04] opacity-0 group-hover:opacity-100 ${
                            isLiked
                              ? 'bg-[#1ed760] text-black'
                              : 'border border-white/40 text-[#b3b3b3] hover:text-white hover:border-white'
                          }`}
                          title={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                        >
                          {isLiked ? <Check className="w-3 h-3 stroke-[3]" /> : <Plus className="w-3 h-3" />}
                        </button>
                        <span className="text-xs font-mono text-[#b3b3b3] w-9 text-right tabular-nums">
                          {t.duration && t.duration !== '0:00' ? t.duration : '--:--'}
                        </span>
                        <button
                          type="button"
                          aria-label="More options"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenTrackMenuId(isMenuOpen ? null : `${t.id}-${idx}`);
                          }}
                          className="p-1 rounded-full text-[#b3b3b3] hover:text-white hover:scale-[1.04] opacity-70 sm:opacity-0 group-hover:opacity-100 cursor-pointer transition-[opacity,color,transform] duration-150 hover:duration-[50ms] ease-[cubic-bezier(0.3,0,0,1)]"
                          title="More"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Pic-4 Style Track Context Menu (...) */}
                      {isMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-3 top-11 z-50 w-56 rounded-lg bg-[#282828] border border-white/10 shadow-2xl p-1 text-white text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenTrackMenuId(null);
                              handleRemoveTrackFromPlaylist(activeCustomPlaylist.id, t.id);
                            }}
                            className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer text-red-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove from this playlist</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenTrackMenuId(null);
                              toggleLikeFromRow(t);
                            }}
                            className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'text-[#1ed760] fill-current' : ''}`} />
                            <span>{isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setOpenTrackMenuId(null);
                              const res = await searchMusicTracks(t.artist || t.title, 12);
                              if (res.tracks.length > 0) {
                                onPlayQueue(res.tracks, 0, `${t.title} Radio`);
                              }
                            }}
                            className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            <Radio className="w-3.5 h-3.5" />
                            <span>Go to song radio</span>
                          </button>
                          <div className="my-1 border-t border-white/10" />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenTrackMenuId(null);
                              openWhatsAppShare(
                                `🎵 Listen to "${t.title}" by ${t.artist} on Travel Moods!`,
                                buildSongShareUrl(t, username || undefined)
                              );
                            }}
                            className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer text-[#25D366]"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Share on WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setOpenTrackMenuId(null);
                              const ok = await copyShareLink(buildSongShareUrl(t, username || undefined));
                              setPlaylistToast(ok ? 'Song link copied!' : 'Copy failed');
                              window.setTimeout(() => setPlaylistToast(null), 1800);
                            }}
                            className="w-full px-3 py-2 rounded hover:bg-white/10 flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy song link</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Recommended Songs + Refresh (8 fresh non-duplicate songs) */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-white">Recommended Songs</h3>
                  <p className="text-xs text-[#b3b3b3]">Fresh suggestions not yet in this playlist</p>
                </div>
                <button
                  type="button"
                  disabled={loadingMoreRecs}
                  onClick={async () => {
                    setLoadingMoreRecs(true);
                    try {
                      const queries = [
                        'arijit singh hits',
                        'romantic bollywood',
                        'lofi hindi',
                        'party hits hindi',
                        'jubin nautiyal',
                        'shreya ghoshal',
                        'pritam hits',
                        '90s bollywood',
                      ];
                      const q = queries[Math.floor(Math.random() * queries.length)];
                      const res = await searchMusicTracks(q, 20);
                      const fresh = res.tracks.filter(
                        (t) =>
                          !activeCustomPlaylist.tracks.some((x) => isSameTrack(x, t)) &&
                          !extraRecSongs.some((x) => isSameTrack(x, t))
                      );
                      setExtraRecSongs(
                        fresh.length > 0
                          ? fresh.slice(0, 8)
                          : res.tracks
                              .filter((t) => !activeCustomPlaylist.tracks.some((x) => isSameTrack(x, t)))
                              .slice(0, 8)
                      );
                    } catch {
                      // Ignore
                    } finally {
                      setLoadingMoreRecs(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingMoreRecs ? 'animate-spin' : ''}`} />
                  <span>{loadingMoreRecs ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>
              <div className="space-y-1.5">
                {(extraRecSongs.length > 0 ? extraRecSongs : [...popularSongs, ...recentSongs])
                  .filter(
                    (t, i, arr) =>
                      arr.findIndex((x) => isSameTrack(x, t)) === i &&
                      !activeCustomPlaylist.tracks.some((x) => isSameTrack(x, t))
                  )
                  .slice(0, 8)
                  .map((t) => (
                    <div
                      key={`rec-${t.id}`}
                      className="p-2 rounded-lg hover:bg-white/10 flex items-center gap-3 transition-colors"
                    >
                      <img
                        src={t.coverUrl || '/pwa-512x512.png'}
                        alt={t.title}
                        className="w-10 h-10 rounded object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                        <p className="text-xs text-[#b3b3b3] truncate">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                            onAfterNavigate={() => setActivePlaylistId(null)}
                          />
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddTrackToPlaylist(activeCustomPlaylist.id, t)}
                        className="px-3.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1 border border-white/30 text-white hover:border-white hover:scale-105"
                        title="Add to playlist"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pic-4 Style "Add to playlist" Side / Overlay Panel */}
      {activeCustomPlaylist && showAddToPlaylist && (
        <aside
          className={`fixed z-40 bg-[#121212] border border-white/10 text-white flex flex-col overflow-hidden shadow-2xl inset-x-3 top-20 bottom-20 rounded-xl xl:inset-x-auto xl:right-2 xl:top-16 xl:w-[280px] xl:rounded-lg ${
            hasActiveTrack ? 'xl:bottom-[72px]' : showLoggedOutPreview ? 'xl:bottom-[76px]' : 'xl:bottom-2'
          }`}
        >
          <div className="p-4 pb-3 flex items-center justify-between border-b border-white/10">
            <h3 className="text-sm font-bold text-white">Add to playlist</h3>
            <button
              type="button"
              aria-label="Close Add to playlist"
              onClick={() => setShowAddToPlaylist(false)}
              className="p-1 rounded-full text-[#b3b3b3] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 space-y-2.5 border-b border-white/10">
            <div className="relative">
              <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={addSearchQuery}
                onChange={(e) => setAddSearchQuery(e.target.value)}
                placeholder="Search songs to add..."
                className="w-full h-9 rounded-full bg-[#242424] pl-9 pr-8 text-xs text-white placeholder:text-[#b3b3b3] focus:outline-none focus:ring-1 focus:ring-white/40"
              />
              {addSearchQuery && (
                <button
                  type="button"
                  onClick={() => setAddSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#b3b3b3] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-white text-black text-xs font-bold">
                Suggested songs
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {isAddSearching ? (
              <div className="py-8 text-center text-xs text-[#b3b3b3]">Searching...</div>
            ) : (
              (addSearchQuery.trim()
                ? addSearchResults
                : [...popularSongs, ...extraRecSongs].filter(
                    (t, i, arr) => arr.findIndex((x) => x.id === t.id) === i
                  )
              )
                .slice(0, addSearchQuery.trim() ? 12 : addRecLimit)
                .map((t) => {
                  const alreadyAdded = activeCustomPlaylist.tracks.some((x) => x.id === t.id);
                  return (
                    <div
                      key={`addpanel-${t.id}`}
                      className="p-2 rounded-md hover:bg-[#1f1f1f] flex items-center gap-2.5"
                    >
                      <img
                        src={t.coverUrl || '/pwa-512x512.png'}
                        alt={t.title}
                        className="w-10 h-10 rounded object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                        <p className="text-[11px] text-[#b3b3b3] truncate">
                          <ArtistLinks
                            artist={t.artist}
                            artistRefs={t.artistRefs}
                            onOpenArtist={openArtistProfileFromLink}
                            onAfterNavigate={() => {
                              setShowAddToPlaylist(false);
                              setActivePlaylistId(null);
                            }}
                          />
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddTrackToPlaylist(activeCustomPlaylist.id, t)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                          alreadyAdded
                            ? 'bg-[#1ed760] text-black'
                            : 'border border-white/30 text-[#b3b3b3] hover:text-white hover:border-white'
                        }`}
                        title={alreadyAdded ? 'Added' : 'Add to playlist'}
                      >
                        {alreadyAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })
            )}

            {!addSearchQuery.trim() && (
              <div className="p-2 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMoreRecs}
                  onClick={async () => {
                    setAddRecLimit((prev) => prev + 8);
                    setLoadingMoreRecs(true);
                    try {
                      const queries = ['hindi hits', 'lofi bollywood', 'arijit singh', 'new hindi songs'];
                      const q = queries[Math.floor(Math.random() * queries.length)];
                      const res = await searchMusicTracks(q, 10);
                      if (res.tracks.length > 0) setExtraRecSongs((prev) => [...prev, ...res.tracks]);
                    } catch {
                      // Ignore
                    } finally {
                      setLoadingMoreRecs(false);
                    }
                  }}
                  className="w-full py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {loadingMoreRecs ? 'Loading...' : 'Load more'}
                </button>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Pic-3 Style "Edit details" Modal */}
      {showEditPlaylistModal && activeCustomPlaylist && (
        <div
          onClick={() => setShowEditPlaylistModal(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSavePlaylistDetails}
            className="w-full max-w-md rounded-xl bg-[#282828] border border-white/10 p-5 text-white shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Edit details</h3>
              <button
                type="button"
                aria-label="Close edit details"
                onClick={() => setShowEditPlaylistModal(false)}
                className="p-1 rounded-full text-[#b3b3b3] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-4">
              <label className="relative w-32 h-32 rounded-md bg-[#3e3e3e] flex flex-col items-center justify-center shrink-0 overflow-hidden cursor-pointer group shadow-lg">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePlaylistCoverUpload}
                  className="hidden"
                />
                {editPlCover ? (
                  <img src={editPlCover} alt="Playlist cover" className="w-full h-full object-cover" />
                ) : (
                  <>
                    <Pencil className="w-7 h-7 text-white mb-1" />
                    <span className="text-xs font-semibold text-white">Choose photo</span>
                  </>
                )}
              </label>

              <div className="flex-1 space-y-3 min-w-0">
                <input
                  type="text"
                  value={editPlName}
                  onChange={(e) => setEditPlName(e.target.value)}
                  placeholder="Playlist name"
                  className="w-full px-3 py-2 rounded bg-[#3e3e3e] border border-transparent focus:border-white/40 text-sm font-semibold text-white focus:outline-none"
                />
                <textarea
                  value={editPlDesc}
                  onChange={(e) => setEditPlDesc(e.target.value)}
                  placeholder="Add an optional description"
                  rows={3}
                  className="w-full px-3 py-2 rounded bg-[#3e3e3e] border border-transparent focus:border-white/40 text-xs text-white placeholder:text-[#b3b3b3] focus:outline-none resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setEditPlPrivate((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-white/25 hover:border-white text-xs font-bold text-white cursor-pointer"
              >
                {editPlPrivate ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{editPlPrivate ? 'Make public' : 'Make private'}</span>
              </button>

              <button
                type="submit"
                disabled={savingPlaylistDetails}
                className="px-6 py-2 rounded-full bg-white hover:scale-105 text-black text-sm font-bold cursor-pointer transition-transform disabled:opacity-60"
              >
                {savingPlaylistDetails ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Spotify-Style Sort By Bottom Sheet (Your Library) */}
      {showLibrarySortSheet && (
        <div
          onClick={() => setShowLibrarySortSheet(false)}
          className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-[2px] flex items-end justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-2xl bg-[#242424] border-t border-white/10 pt-3 pb-[calc(var(--tm-safe-bottom)+18px)] px-5 space-y-4 shadow-[0_-16px_48px_rgba(0,0,0,0.85)]"
          >
            <div className="w-10 h-1 rounded-full bg-white/30 mx-auto" />
            <h3 className="text-base font-bold text-white text-center">Sort by</h3>
            <div className="space-y-1">
              {(
                [
                  { id: 'recents', label: 'Recents' },
                  { id: 'recently_added', label: 'Recently added' },
                  { id: 'alphabetical', label: 'Alphabetical' },
                  { id: 'creator', label: 'Creator' },
                ] as const
              ).map((opt) => {
                const selected = librarySortBy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setLibrarySortBy(opt.id);
                      setShowLibrarySortSheet(false);
                    }}
                    className="w-full flex items-center justify-between py-3 px-1 rounded-lg hover:bg-white/5 text-left cursor-pointer [-webkit-tap-highlight-color:transparent]"
                  >
                    <span
                      className={`text-[15px] font-semibold ${
                        selected ? 'text-[#1ed760]' : 'text-white'
                      }`}
                    >
                      {opt.label}
                    </span>
                    {selected && <Check className="w-5 h-5 text-[#1ed760] shrink-0" strokeWidth={2.6} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Spotify-Style Create Bottom Sheet */}
      {showCreateSheet && (
        <div
          onClick={() => setShowCreateSheet(false)}
          className="fixed inset-0 z-[48] lg:z-[60] bg-black/70 backdrop-blur-[3px] flex flex-col justify-end items-center pb-[calc(var(--tm-nav-h)+var(--tm-safe-bottom)+12px)] lg:pb-8 px-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3"
          >
            <div className="rounded-t-2xl rounded-b-2xl bg-[#282828] border border-white/[0.08] p-4 space-y-2 shadow-[0_20px_60px_rgba(0,0,0,0.85)]">
              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  if (!requireAuth('Please sign up or sign in to create a playlist.')) return;
                  setNewPlaylistName(`My playlist #${customPlaylists.length + 1}`);
                  setShowNamePrompt(true);
                }}
                className="w-full flex items-center gap-3.5 p-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left cursor-pointer transition-colors [-webkit-tap-highlight-color:transparent]"
              >
                <span className="w-12 h-12 rounded-full bg-[#3e3e3e] flex items-center justify-center shrink-0">
                  <Music className="w-5 h-5 text-white" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold text-white leading-snug">Playlist</p>
                  <p className="text-xs text-[#b3b3b3]">Create a playlist with songs</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  if (!requireAuth('Please sign up or sign in to create a playlist.')) return;
                  setNewPlaylistName(`Collab Mix #${customPlaylists.length + 1}`);
                  setShowNamePrompt(true);
                }}
                className="w-full flex items-center gap-3.5 p-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left cursor-pointer transition-colors [-webkit-tap-highlight-color:transparent]"
              >
                <span className="w-12 h-12 rounded-full bg-[#3e3e3e] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5 text-white" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold text-white leading-snug">Collaborative playlist</p>
                  <p className="text-xs text-[#b3b3b3]">Create a playlist together with friends</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  if (!requireAuth('Please sign up or sign in to import playlists.')) return;
                  setImportPlaylistName('');
                  setImportRawText('');
                  setImportStatusMsg(null);
                  setShowImportModal(true);
                }}
                className="w-full flex items-center gap-3.5 p-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left cursor-pointer transition-colors [-webkit-tap-highlight-color:transparent]"
              >
                <span className="w-12 h-12 rounded-full bg-[#3e3e3e] flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5 text-white" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold text-white leading-snug">Blend / Import playlist</p>
                  <p className="text-xs text-[#b3b3b3]">Combine or import Travel Moods JSON &amp; song lists</p>
                </div>
              </button>
            </div>

            <div className="hidden lg:flex justify-end pr-1">
              <button
                type="button"
                aria-label="Close create sheet"
                onClick={() => setShowCreateSheet(false)}
                className="w-12 h-12 rounded-full bg-white text-black shadow-2xl flex items-center justify-center cursor-pointer active:scale-95 transition-transform duration-150 [-webkit-tap-highlight-color:transparent]"
              >
                <X className="w-6 h-6 stroke-[2.3]" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Playlist JSON / Song List Import Modal */}
      {showImportModal && (
        <div
          onClick={() => setShowImportModal(false)}
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!requireAuth('Please sign up or sign in to import playlists.')) return;
              if (!importRawText.trim() || importingPlaylist) return;
              setImportingPlaylist(true);
              setImportStatusMsg('Parsing & resolving tracks...');
              try {
                const parsed = parsePlaylistImportInput(
                  importRawText,
                  importPlaylistName.trim() || 'Imported Mix'
                );
                const finalName = importPlaylistName.trim() || parsed.name;
                const { resolved, unresolved } =
                  parsed.textQueries.length > 0
                    ? await resolveImportedQueries(parsed.textQueries)
                    : { resolved: [], unresolved: [] };
                const combined = [...parsed.tracks, ...resolved];
                if (combined.length === 0) {
                  setImportStatusMsg('No playable tracks found in input.');
                  setImportingPlaylist(false);
                  return;
                }
                let created: CustomPlaylist | null = await createPlaylistInDb(user!.id, finalName);
                if (!created) {
                  created = { id: `pl-${Date.now()}`, name: finalName, description: parsed.description, tracks: [] };
                }
                created.tracks = combined;
                for (const trk of combined) {
                  void addTrackToPlaylistInDb(user!.id, created.id, trk);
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
                setShowImportModal(false);
                setActivePlaylistId(created.id);
                const msg =
                  unresolved.length > 0
                    ? `Imported ${combined.length} tracks (${unresolved.length} unmatched)`
                    : `Imported ${combined.length} tracks into "${finalName}"!`;
                setPlaylistToast(msg);
                window.setTimeout(() => setPlaylistToast(null), 3200);
              } catch {
                setImportStatusMsg('Import failed — check JSON format or song titles.');
              } finally {
                setImportingPlaylist(false);
              }
            }}
            className="w-full max-w-md rounded-2xl bg-[#181818] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Import Playlist</h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1.5 rounded-full hover:bg-white/10 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={importPlaylistName}
                onChange={(e) => setImportPlaylistName(e.target.value)}
                placeholder="Playlist name (optional for JSON)"
                className="w-full rounded-lg bg-[#242424] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#1ed760]"
              />
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Load .json or .txt file</span>
                <input
                  type="file"
                  accept=".json,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setImportRawText(text);
                    if (!importPlaylistName) {
                      setImportPlaylistName(file.name.replace(/\.(json|txt)$/i, ''));
                    }
                  }}
                />
              </label>
              <textarea
                rows={6}
                value={importRawText}
                onChange={(e) => setImportRawText(e.target.value)}
                placeholder={"Paste exported Travel Moods JSON OR one song per line:\nKesariya - Arijit Singh\nTum Hi Ho\nApna Bana Le"}
                className="w-full rounded-lg bg-[#242424] border border-white/15 p-3 text-xs font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-[#1ed760]"
              />
            </div>
            {importStatusMsg && (
              <p className="text-xs font-mono text-emerald-300">{importStatusMsg}</p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-full border border-white/20 text-xs font-bold text-white hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importingPlaylist || !importRawText.trim()}
                className="px-5 py-2 rounded-full bg-[#1ed760] hover:brightness-110 disabled:opacity-50 text-black text-xs font-bold cursor-pointer"
              >
                {importingPlaylist ? 'Importing...' : 'Import'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pic-3 Style "Give your playlist a name" Modal */}
      {showNamePrompt && (
        <div
          onClick={() => setShowNamePrompt(false)}
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex items-center justify-center p-6"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!requireAuth('Please sign up or sign in to create a playlist.')) return;
              const name = newPlaylistName.trim();
              if (!name) return;
              setShowNamePrompt(false);
              setNewPlaylistName('');
              let created: CustomPlaylist | null = await createPlaylistInDb(user!.id, name);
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

      {user && showOnboardingModal && (
        <Suspense fallback={null}>
        <OnboardingModal
          isOpen={showOnboardingModal}
          userId={user.id}
          mode={onboardingMode}
          initialPreferences={userPreferences}
          initialFollowedArtists={likedArtists.map((a) => ({
            id: a.id,
            name: a.name,
            coverUrl: a.coverUrl || '',
            role: a.role || 'Artist',
          }))}
          onClose={() => {
            if (onboardingMode === 'onboarding' && user?.id) {
              onboardingDismissedSessionRef.current = user.id;
            }
            setShowOnboardingModal(false);
          }}
          onComplete={({ preferences, followedArtists }) => {
            setUserPreferences(preferences);
            setLikedArtists(followedArtists);
            setShowOnboardingModal(false);
            window.dispatchEvent(new CustomEvent('travel-moods-onboarding-updated'));
            void loadInitialMusic(selectedVibe, preferences.preferredLanguages);
            void refreshPersonalizedShelves(preferences, followedArtists, true, true);
            const primaryLang = preferences.preferredLanguages[0] || 'hindi';
            fetchCatalogAlbums(`${primaryLang} top`, 8, { forceFresh: true }).then((albs) => {
              if (albs.length > 0) setTopAlbums(albs);
            });
            setPlaylistToast('Your music taste has been personalized!');
            window.setTimeout(() => setPlaylistToast(null), 2400);
          }}
        />
        </Suspense>
      )}

      {/* Spotify-Style White Bottom Cookie Notice Bar (First Visit, Before Preview Banner) */}
      {showCookieBanner && (
        <div
          role="region"
          aria-label="Cookie notice"
          className={`fixed inset-x-0 z-50 bg-white text-[#121212] border-t border-black/10 shadow-[0_-8px_30px_rgba(0,0,0,0.45)] px-4 sm:px-6 py-3 sm:py-3.5 ${
            hasActiveTrack
              ? 'bottom-[calc(var(--tm-nav-h)+var(--tm-safe-bottom)+64px)] lg:bottom-[76px]'
              : 'bottom-[calc(var(--tm-nav-h)+var(--tm-safe-bottom))] lg:bottom-0'
          }`}
        >
          <div className="max-w-[1600px] mx-auto flex items-start sm:items-center justify-between gap-4">
            <p className="text-[12px] sm:text-[13px] leading-snug text-[#1f1f1f]">
              We and{' '}
              <button
                type="button"
                onClick={() => setLegalModalTab('partners')}
                className="font-bold text-black underline underline-offset-2 hover:text-[#1aa34a] cursor-pointer"
              >
                our partners
              </button>{' '}
              use cookies and browser storage to personalize your experience, keep your library and playback queue working, and improve app reliability. By using our website and services, you agree to our use of cookies as described in our{' '}
              <button
                type="button"
                onClick={() => setLegalModalTab('cookies')}
                className="font-bold text-black underline underline-offset-2 hover:text-[#1aa34a] cursor-pointer"
              >
                Cookie Policy.
              </button>
            </p>
            <button
              type="button"
              aria-label="Close cookie banner"
              onClick={dismissCookieBanner}
              className="w-8 h-8 -mr-1 rounded-full flex items-center justify-center text-[#3f3f3f] hover:text-black hover:bg-black/10 shrink-0 cursor-pointer transition-colors"
              title="Close cookie notice"
            >
              <X className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>
        </div>
      )}

      {/* Working "Our Partners" & "Cookie Policy" Modal */}
      {legalModalTab && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={legalModalTab === 'partners' ? 'Service Partners' : 'Cookie Policy'}
          onClick={() => setLegalModalTab(null)}
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#181818] border border-white/10 text-white shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#1ed760]/15 text-[#1ed760] flex items-center justify-center shrink-0">
                  {legalModalTab === 'partners' ? (
                    <Shield className="w-4 h-4" />
                  ) : (
                    <Cookie className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white leading-tight">
                    {legalModalTab === 'partners'
                      ? 'Service & Streaming Partners'
                      : 'Cookie & Storage Policy'}
                  </h3>
                  <p className="text-xs text-[#b3b3b3]">Travel Moods — Personal Music Player</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setLegalModalTab(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-[#b3b3b3] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 flex items-center gap-2 border-b border-white/10 pb-3">
              <button
                type="button"
                onClick={() => setLegalModalTab('cookies')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                  legalModalTab === 'cookies'
                    ? 'bg-[#1ed760] text-black'
                    : 'bg-[#242424] text-[#b3b3b3] hover:text-white'
                }`}
              >
                Cookie Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalModalTab('partners')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                  legalModalTab === 'partners'
                    ? 'bg-[#1ed760] text-black'
                    : 'bg-[#242424] text-[#b3b3b3] hover:text-white'
                }`}
              >
                Our Partners
              </button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto text-sm text-[#d4d4d4]">
              {legalModalTab === 'cookies' ? (
                <>
                  <p className="text-xs text-[#b3b3b3] leading-relaxed">
                    Travel Moods uses browser cookies and local storage strictly to power audio playback, account sessions, offline caching, and your taste preferences. No third-party ad networks are used.
                  </p>
                  <div className="rounded-xl bg-[#222222] p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white text-xs sm:text-sm">
                        Strictly Necessary Storage
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#1ed760]/15 text-[#1ed760] text-[10px] font-bold">
                        Always Active
                      </span>
                    </div>
                    <p className="text-xs text-[#a7a7a7] leading-relaxed">
                      Maintains optional Supabase authentication sessions, active playback queue, volume/repeat mode, and cookie notice state.
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#222222] p-3.5 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-bold text-white text-xs sm:text-sm">
                        Personalization &amp; Listening Taste
                      </p>
                      <p className="text-xs text-[#a7a7a7] leading-relaxed">
                        Saves preferred languages, moods, followed artists, and recently played tracks locally for better recommendations.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={personalizationStorageEnabled}
                      aria-label="Toggle personalization storage"
                      onClick={() => {
                        const next = !personalizationStorageEnabled;
                        setPersonalizationStorageEnabled(next);
                        try {
                          localStorage.setItem('tm_pref_personalization_storage', next ? '1' : '0');
                        } catch {
                          // Ignore
                        }
                      }}
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
                        personalizationStorageEnabled ? 'bg-[#1ed760]' : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          personalizationStorageEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="rounded-xl bg-[#222222] p-3.5 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-bold text-white text-xs sm:text-sm">
                        Performance &amp; Catalog Caching
                      </p>
                      <p className="text-xs text-[#a7a7a7] leading-relaxed">
                        Temporarily caches recommendations, canvas video URLs, and lyrics so transitions stay fast and reliable.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={analyticsStorageEnabled}
                      aria-label="Toggle performance caching"
                      onClick={() => {
                        const next = !analyticsStorageEnabled;
                        setAnalyticsStorageEnabled(next);
                        try {
                          localStorage.setItem('tm_pref_analytics_storage', next ? '1' : '0');
                        } catch {
                          // Ignore
                        }
                      }}
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
                        analyticsStorageEnabled ? 'bg-[#1ed760]' : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          analyticsStorageEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-[#b3b3b3] leading-relaxed">
                    Travel Moods connects only to the services required for audio streaming, lyrics, optional cloud sync, and hosting:
                  </p>
                  {[
                    {
                      name: 'JioSaavn Audio & Cover CDN',
                      domain: 'aac.saavncdn.com / c.saavncdn.com',
                      desc: 'Delivers 320kbps audio streams, HD artwork, search catalog, and artist metadata.',
                    },
                    {
                      name: 'Supabase Authentication & Database',
                      domain: 'supabase.co',
                      desc: 'Handles optional user login/OAuth sessions, saved playlists, public profiles, and artist follows.',
                    },
                    {
                      name: 'LRCLIB Synced Lyrics',
                      domain: 'lrclib.net',
                      desc: 'Provides time-synced LRC and plain song lyrics for Now Playing view.',
                    },
                    {
                      name: 'iTunes Visual Metadata Lookup',
                      domain: 'itunes.apple.com',
                      desc: 'Optional fallback lookup for looping track preview visuals when available.',
                    },
                    {
                      name: 'Cloudflare Pages & GitHub',
                      domain: 'github.com/akramiyi/travel-moods',
                      desc: 'Hosts web application assets, serverless /api/music routes, and Android APK releases.',
                    },
                  ].map((partner) => (
                    <div
                      key={partner.name}
                      className="rounded-xl bg-[#222222] p-3.5 space-y-1 border border-white/5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-white text-xs sm:text-sm">{partner.name}</p>
                        <span className="text-[11px] font-mono text-[#1ed760] truncate">
                          {partner.domain}
                        </span>
                      </div>
                      <p className="text-xs text-[#a7a7a7] leading-relaxed">{partner.desc}</p>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-white/10 bg-[#141414] flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLegalModalTab(null)}
                className="px-4 py-2 rounded-full border border-white/20 hover:border-white text-xs font-bold text-white cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setPersonalizationStorageEnabled(true);
                  setAnalyticsStorageEnabled(true);
                  try {
                    localStorage.setItem('tm_pref_personalization_storage', '1');
                    localStorage.setItem('tm_pref_analytics_storage', '1');
                  } catch {
                    // Ignore
                  }
                  dismissCookieBanner();
                  setLegalModalTab(null);
                }}
                className="px-5 py-2 rounded-full bg-[#1ed760] hover:brightness-110 text-black text-xs font-bold cursor-pointer"
              >
                Accept &amp; Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spotify-Style Sticky Preview Banner (Logged-Out Users Only, When No Track Active & Cookie Notice Closed) */}
      {showLoggedOutPreview && (
        <>
          <div
            role="region"
            aria-label="Preview of Travel Moods"
            className="hidden lg:flex fixed bottom-2 inset-x-2 z-40 h-[66px] rounded-md px-6 items-center justify-between gap-4 bg-gradient-to-r from-[#af2896] via-[#6c5ce7] to-[#509bf5] shadow-[0_10px_32px_rgba(0,0,0,0.65)] text-white"
          >
            <div className="min-w-0">
              <p className="text-sm font-extrabold leading-tight">Preview of Travel Moods</p>
              <p className="text-xs sm:text-sm font-medium text-white/95 truncate">
                Sign up to get unlimited ad-free 320kbps songs, offline downloads &amp; synced lyrics. No credit card needed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth?.('signup')}
              className="px-7 py-2.5 rounded-full bg-white hover:scale-105 active:scale-95 text-black text-sm font-bold shrink-0 cursor-pointer transition-transform shadow-md"
            >
              Sign up for free
            </button>
          </div>

          <div
            role="region"
            aria-label="Preview of Travel Moods"
            className="lg:hidden fixed inset-x-2 bottom-[calc(var(--tm-nav-h)+var(--tm-net-banner-h,0px)+var(--tm-safe-bottom)+6px)] z-40 rounded-lg px-3.5 py-2 flex items-center justify-between gap-3 bg-gradient-to-r from-[#af2896] via-[#6c5ce7] to-[#509bf5] shadow-2xl text-white"
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold leading-tight truncate">
                Preview of Travel Moods
              </p>
              <p className="text-[11px] text-white/90 line-clamp-1">
                Sign up to get unlimited ad-free 320kbps songs, offline downloads &amp; synced lyrics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth?.('signup')}
              className="px-3.5 py-1.5 rounded-full bg-white active:scale-95 text-black text-xs font-bold shrink-0 cursor-pointer transition-transform"
            >
              Sign up for free
            </button>
          </div>
        </>
      )}

      {/* Spotify-Style Fixed 5-Tab Bottom Navigation Bar (Mobile Only — Solid Opaque Dock, Zero Accidental Opacity) */}
      {(() => {
        const isHomeActive = bottomNav === 'home' && !hasMobileSubView && !activeQuery && !showCreateSheet;
        const isSearchActive = bottomNav === 'search' && !hasMobileSubView && !showCreateSheet;
        const isLibraryActive =
          ((bottomNav === 'library' && !hasMobileSubView) ||
            Boolean(activeCustomPlaylist || showLikedView || showDownloadedView)) &&
          !showCreateSheet;
        const isToolsActive =
          showToolsView && !activeCustomPlaylist && !showLikedView && !showDownloadedView && !showCreateSheet;

        const tabBtnClass = (active: boolean) =>
          `relative group/navtab min-h-[48px] flex flex-col [@media(max-height:500px)]:flex-row items-center justify-center gap-1 [@media(max-height:500px)]:gap-1.5 px-0.5 py-1.5 cursor-pointer touch-manipulation active:scale-95 transition-[transform,color] duration-150 [-webkit-tap-highlight-color:transparent] focus:outline-none focus-visible:outline-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
            active ? 'text-[#FFFFFF]' : 'text-[#B3B3B3] hover:text-[#FFFFFF]'
          }`;
        const labelClass = (active: boolean) =>
          `text-[10.5px] sm:text-[11px] leading-none tracking-[-0.015em] whitespace-nowrap transition-colors duration-200 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] ${
            active ? 'font-bold text-[#FFFFFF]' : 'font-medium text-[#B3B3B3]'
          }`;
        const iconSizeClass =
          'w-6 h-6 [@media(max-height:500px)]:w-5 [@media(max-height:500px)]:h-5 shrink-0 transition-all duration-200';
        const renderNavIconWrap = (
          tabId: 'home' | 'search' | 'library' | 'unlimited' | 'create',
          iconEl: React.ReactNode
        ) => (
          <span className="relative inline-flex items-center justify-center w-9 h-7 [@media(max-height:500px)]:w-7 [@media(max-height:500px)]:h-6 shrink-0 pointer-events-none">
            <span
              className={`relative z-10 inline-flex items-center justify-center transition-[transform,opacity] duration-150 group-active/navtab:scale-95 group-active/navtab:opacity-60 ${
                pressedNavTab === tabId ? 'tm-nav-icon-tap' : ''
              }`}
            >
              {iconEl}
            </span>
          </span>
        );

        return (
          <>
            {(bottomBannerStatus === 'offline' || (bottomBannerStatus === 'slow' && !showDuoBottomStrip)) && (
              <div
                role="status"
                aria-live="polite"
                data-tm-network-banner={bottomBannerStatus}
                data-tm-offline-phase={
                  bottomBannerStatus === 'offline'
                    ? offlineFlashBlue
                      ? 'alert-blue'
                      : 'settled'
                    : 'none'
                }
                className={`hidden lg:flex fixed inset-x-0 z-[65] h-[22px] ${
                  hasActiveTrack
                    ? 'lg:bottom-[72px]'
                    : hasBottomBanner
                      ? 'lg:bottom-[76px]'
                      : 'lg:bottom-0'
                } ${
                  bottomBannerStatus === 'offline' && offlineFlashBlue
                    ? 'bg-[#0D71E9] border-t border-white/15'
                    : 'bg-[#000000]/95 backdrop-blur-md border-t border-white/[0.08]'
                } transition-colors duration-500 ease-out items-center justify-center px-3`}
              >
                <span className="text-[11px] font-semibold text-[#FFFFFF] leading-none tracking-tight">
                  {bottomBannerStatus === 'offline' ? "You're offline" : 'Slow connection'}
                </span>
              </div>
            )}
            {showDuoBottomStrip && duoStripInfo && (
              <button
                type="button"
                data-tm-duo-bottom-strip="true"
                onClick={() => setShowDuoSheet(true)}
                className={`hidden lg:flex fixed inset-x-0 z-[65] h-[22px] cursor-pointer ${
                  hasActiveTrack
                    ? 'lg:bottom-[72px]'
                    : hasBottomBanner
                      ? 'lg:bottom-[76px]'
                      : 'lg:bottom-0'
                } ${
                  duoStripInfo.tone === 'amber'
                    ? 'bg-amber-600/95 border-t border-amber-300/30'
                    : duoStripInfo.tone === 'pink'
                      ? 'bg-[#3d1730]/95 border-t border-pink-400/30'
                      : 'bg-[#0e3b25]/95 border-t border-[#1ed760]/30'
                } transition-colors duration-500 ease-out items-center justify-center gap-1.5 px-3`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    duoStripInfo.tone === 'amber' ? 'bg-amber-200 animate-pulse' : 'bg-[#1ed760]'
                  }`}
                />
                <span className="text-[11px] font-semibold text-white leading-none tracking-tight truncate max-w-[90vw]">
                  {duoStripInfo.text}
                </span>
              </button>
            )}
            <div
              aria-hidden="true"
              data-tm-dock-backdrop="true"
              className={`lg:hidden fixed inset-x-0 bottom-0 z-[38] pointer-events-none bg-gradient-to-t from-black via-black/85 to-transparent ${
                hasActiveTrack || showLoggedOutPreview
                  ? 'h-[calc(var(--tm-mini-h)+var(--tm-nav-h)+var(--tm-net-banner-h,0px)+var(--tm-safe-bottom)+24px)]'
                  : 'h-[calc(var(--tm-nav-h)+var(--tm-net-banner-h,0px)+var(--tm-safe-bottom)+24px)]'
              }`}
            />
            <nav
              aria-label="Music navigation"
              data-tm-bottom-nav="true"
              className={`lg:hidden fixed bottom-0 inset-x-0 z-50 h-auto bg-transparent flex flex-col select-none ${
                bottomBannerStatus === 'none' && !showDuoBottomStrip ? 'pb-[var(--tm-safe-bottom)]' : ''
              }`}
            >
              <div className="h-[var(--tm-nav-h)] [@media(max-height:500px)]:h-[48px] w-full pl-[var(--tm-safe-left)] pr-[var(--tm-safe-right)] grid grid-cols-5 items-stretch">
                <button
                  type="button"
                  aria-current={isHomeActive ? 'page' : undefined}
                  onClick={() => {
                    triggerNavTapGlow('home');
                    handleGoHome();
                  }}
                  className={tabBtnClass(isHomeActive)}
                >
                  {renderNavIconWrap(
                    'home',
                    <SpotifyHomeIcon active={isHomeActive} className={iconSizeClass} />
                  )}
                  <span className={labelClass(isHomeActive)}>Home</span>
                </button>

                <button
                  type="button"
                  aria-current={isSearchActive ? 'page' : undefined}
                  onClick={() => {
                    triggerNavTapGlow('search');
                    if (isSearchActive) {
                      if (activeQuery) clearSearch();
                      window.setTimeout(() => searchInputRef.current?.focus(), 120);
                    } else {
                      closeAllSubViews();
                      setBottomNav('search');
                    }
                  }}
                  className={tabBtnClass(isSearchActive)}
                >
                  {renderNavIconWrap(
                    'search',
                    <SpotifySearchIcon active={isSearchActive} className={iconSizeClass} />
                  )}
                  <span className={labelClass(isSearchActive)}>Search</span>
                </button>

                <button
                  type="button"
                  aria-current={isLibraryActive ? 'page' : undefined}
                  onClick={() => {
                    triggerNavTapGlow('library');
                    closeAllSubViews();
                    setBottomNav('library');
                  }}
                  className={tabBtnClass(isLibraryActive)}
                >
                  {renderNavIconWrap(
                    'library',
                    <SpotifyLibraryIcon active={isLibraryActive} className={iconSizeClass} />
                  )}
                  <span className={labelClass(isLibraryActive)}>Your Library</span>
                </button>

                <button
                  type="button"
                  aria-current={isToolsActive ? 'page' : undefined}
                  onClick={() => {
                    triggerNavTapGlow('unlimited');
                    closeAllSubViews();
                    setShowToolsView(true);
                  }}
                  className={tabBtnClass(isToolsActive)}
                >
                  {renderNavIconWrap(
                    'unlimited',
                    <SpotifyUnlimitedIcon active={isToolsActive} className={iconSizeClass} />
                  )}
                  <span className={labelClass(isToolsActive)}>Premium</span>
                </button>

                <button
                  type="button"
                  aria-label={showCreateSheet ? 'Close create sheet' : 'Create'}
                  aria-expanded={showCreateSheet}
                  onClick={() => {
                    triggerNavTapGlow('create');
                    setShowCreateSheet((prev) => !prev);
                  }}
                  className={tabBtnClass(false)}
                >
                  {showCreateSheet ? (
                    <span className="w-11 h-11 rounded-full bg-[#FFFFFF] text-[#000000] shadow-2xl flex items-center justify-center transition-transform duration-150">
                      <X className="w-6 h-6 stroke-[2.3]" />
                    </span>
                  ) : (
                    <>
                      {renderNavIconWrap(
                        'create',
                        <SpotifyCreateIcon className={iconSizeClass} />
                      )}
                      <span className={labelClass(false)}>Create</span>
                    </>
                  )}
                </button>
              </div>

              {bottomBannerStatus === 'offline' || (bottomBannerStatus === 'slow' && !showDuoBottomStrip) ? (
                <div
                  role="status"
                  aria-live="polite"
                  data-tm-network-banner={bottomBannerStatus}
                  data-tm-offline-phase={
                    bottomBannerStatus === 'offline'
                      ? offlineFlashBlue
                        ? 'alert-blue'
                        : 'settled'
                      : 'none'
                  }
                  className={`w-full pl-[var(--tm-safe-left)] pr-[var(--tm-safe-right)] pb-[var(--tm-safe-bottom)] transition-colors duration-500 ease-out ${
                    bottomBannerStatus === 'offline' && offlineFlashBlue
                      ? 'bg-[#0D71E9]'
                      : 'bg-[#000000]'
                  }`}
                >
                  <div className="h-[22px] w-full flex items-center justify-center px-3">
                    <span className="text-[11px] font-semibold text-[#FFFFFF] leading-none tracking-tight">
                      {bottomBannerStatus === 'offline' ? "You're offline" : 'Slow connection'}
                    </span>
                  </div>
                </div>
              ) : showDuoBottomStrip && duoStripInfo ? (
                <button
                  type="button"
                  role="status"
                  aria-live="polite"
                  data-tm-duo-bottom-strip="true"
                  onClick={() => setShowDuoSheet(true)}
                  className={`w-full pl-[var(--tm-safe-left)] pr-[var(--tm-safe-right)] pb-[var(--tm-safe-bottom)] transition-colors duration-500 ease-out cursor-pointer ${
                    duoStripInfo.tone === 'amber'
                      ? 'bg-amber-600'
                      : duoStripInfo.tone === 'pink'
                        ? 'bg-[#3d1730]'
                        : 'bg-[#0e3b25]'
                  }`}
                >
                  <div className="h-[22px] w-full flex items-center justify-center gap-1.5 px-3">
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        duoStripInfo.tone === 'amber' ? 'bg-amber-200 animate-pulse' : 'bg-[#1ed760]'
                      }`}
                    />
                    <span className="text-[11px] font-semibold text-white leading-none tracking-tight truncate">
                      {duoStripInfo.text}
                    </span>
                  </div>
                </button>
              ) : null}
            </nav>
          </>
        );
      })()}

      {/* Spotify-Style Adaptive Full-Screen Synced Lyrics View (triggered from "Enter full screen") */}
      {showFullScreenLyrics && hasActiveTrack && activeTrack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full screen lyrics"
          data-npv-fullscreen-lyrics="true"
          style={{
            background: `linear-gradient(180deg, ${rightCoverPalette.lyricsBg} 0%, ${rightCoverPalette.ambientHex} 62%, #0e1326 100%)`,
            fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          }}
          className="fixed inset-0 z-[85] flex flex-col text-white select-none animate-fade-in"
        >
          {/* Top Bar: Track/Album Left + Canvas/Queue/Lyrics/Hinglish/More/Exit Right */}
          <div className="h-16 px-5 sm:px-10 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={activeTrack.coverUrl || '/pwa-512x512.png'}
                alt={activeTrack.title}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded object-cover shadow-md shrink-0 bg-[#1f1f1f]"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">
                  {activeTrack.album && activeTrack.album !== 'Single'
                    ? activeTrack.album
                    : activeTrack.title}
                </p>
                <p className="text-xs text-white/70 truncate">
                  {activeTrack.title} •{' '}
                  <ArtistLinks
                    artist={activeTrack.artist}
                    artistRefs={activeTrack.artistRefs}
                    onOpenArtist={openArtistProfileFromLink}
                    onAfterNavigate={() => {
                      setShowFullScreenLyrics(false);
                      setShowFullScreenQueue(false);
                    }}
                  />
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
              <button
                type="button"
                aria-label="Canvas & Artwork View"
                onClick={() => {
                  setShowFullScreenLyrics(false);
                  setShowFullScreenQueue(false);
                  onOpenNowPlaying?.();
                }}
                className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
                title="Canvas & Artwork View"
              >
                <Disc className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                aria-label="Toggle queue"
                onClick={() => setShowFullScreenQueue((prev) => !prev)}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  showFullScreenQueue
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/15 text-white/80 hover:text-white'
                }`}
                title="Queue"
              >
                <ListMusic className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                aria-label="Lyrics active"
                className="w-9 h-9 rounded-full bg-white/20 text-white flex items-center justify-center cursor-default"
                title="Synced Lyrics"
              >
                <FileText className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={toggleRomanizeLyrics}
                className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                  romanizeLyrics
                    ? 'bg-[#1ED760] text-black'
                    : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
                title="Transliterate Hindi lyrics to Hinglish"
              >
                {romanizeLyrics ? 'Hinglish' : 'Ab'}
              </button>
              <button
                type="button"
                aria-label="More options"
                onClick={() => {
                  setShowFullScreenLyrics(false);
                  setShowFullScreenQueue(false);
                  onOpenNowPlaying?.();
                }}
                className="w-9 h-9 rounded-full hover:bg-white/15 hidden sm:flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
                title="More player options"
              >
                <MoreHorizontal className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                aria-label="Exit full screen"
                onClick={() => {
                  setShowFullScreenLyrics(false);
                  setShowFullScreenQueue(false);
                }}
                className="w-9 h-9 rounded-full bg-black/25 hover:bg-black/45 flex items-center justify-center text-white transition-colors cursor-pointer ml-1"
                title="Exit full screen (Esc)"
              >
                <Minimize2 className="w-[18px] h-[18px]" />
              </button>

              {showFullScreenQueue && (
                <div className="absolute right-0 top-12 w-72 max-h-80 overflow-y-auto npv-scrollbar rounded-xl bg-[#181818]/95 backdrop-blur-xl border border-white/15 shadow-2xl p-3 space-y-2 z-50">
                  <p className="text-xs font-bold text-white px-1">Up next in queue</p>
                  {(upcomingQueue.length > 0 ? upcomingQueue : recommendedForTodayTracks)
                    .filter((t) => t.id !== activeTrack.id)
                    .slice(0, 8)
                    .map((qt, qi) => (
                      <div
                        key={`fsq-${qt.track_id || qt.id}-${qi}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (upcomingQueue.length > 0) {
                            window.dispatchEvent(
                              new CustomEvent('travel-moods-jump-queue-track', { detail: qt })
                            );
                          } else {
                            onPlayQueue(recommendedForTodayTracks, qi, 'Up Next');
                          }
                          setShowFullScreenQueue(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.currentTarget.click();
                          }
                        }}
                        className="w-full flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-white/10 text-left cursor-pointer transition-colors"
                      >
                        <img
                          src={qt.coverUrl || '/pwa-512x512.png'}
                          alt={qt.title}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded object-cover shrink-0 bg-[#282828]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white truncate">{qt.title}</p>
                          <p className="text-[11px] text-[#B3B3B3] truncate">
                            <ArtistLinks
                              artist={qt.artist}
                              artistRefs={qt.artistRefs}
                              onOpenArtist={openArtistProfileFromLink}
                              onAfterNavigate={() => {
                                setShowFullScreenLyrics(false);
                                setShowFullScreenQueue(false);
                              }}
                            />
                          </p>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* Center Large Synced Lyrics Container */}
          <div className="flex-1 overflow-y-auto npv-scrollbar px-6 sm:px-20 md:px-36 py-8 sm:py-12">
            <div className="max-w-3xl mx-auto space-y-5 sm:space-y-6 pb-20">
              {rightSyncedLyrics.length > 0 ? (
                (() => {
                  let activeIdx = -1;
                  for (let idx = 0; idx < rightSyncedLyrics.length; idx++) {
                    if (rightSyncedLyrics[idx].time <= playbackTime + 0.35) {
                      activeIdx = idx;
                    } else {
                      break;
                    }
                  }
                  return rightSyncedLyrics.map((line, i) => {
                    const isActive = i === activeIdx || (activeIdx === -1 && i === 0);
                    const isPast = activeIdx >= 0 && i < activeIdx;
                    return (
                      <button
                        key={`fs-lyric-${line.time}-${i}`}
                        ref={isActive ? fsActiveLyricRef : undefined}
                        type="button"
                        onClick={() =>
                          window.dispatchEvent(
                            new CustomEvent('travel-moods-seek-to', { detail: line.time })
                          )
                        }
                        className={`block w-full text-left transition-all duration-300 cursor-pointer ${
                          isActive
                            ? 'text-3xl sm:text-[40px] font-black leading-[1.2] text-[#FFFFFF] drop-shadow'
                            : isPast
                            ? 'text-2xl sm:text-[32px] font-extrabold leading-[1.28] text-white/35 hover:text-white/75'
                            : 'text-2xl sm:text-[32px] font-extrabold leading-[1.28] text-white/60 hover:text-white/90'
                        }`}
                      >
                        {romanizeLyrics ? romanizeLyricsText(line.text) : line.text}
                      </button>
                    );
                  });
                })()
              ) : rightLyricsLines.length > 0 ? (
                rightLyricsLines.map((line, i) => (
                  <p
                    key={`fs-plain-${i}`}
                    className={`text-left leading-[1.28] ${
                      i === 0
                        ? 'text-3xl sm:text-[38px] font-black text-[#FFFFFF]'
                        : 'text-2xl sm:text-[32px] font-extrabold text-white/65'
                    }`}
                  >
                    {romanizeLyrics ? romanizeLyricsText(line) : line}
                  </p>
                ))
              ) : (
                <p className="text-2xl sm:text-3xl font-bold text-white/75 text-center py-20">
                  {activeTrack.lyricsSnippet || 'No synced lyrics available for this song yet.'}
                </p>
              )}
            </div>
          </div>

          {/* Slim Bottom Transport Bar inside Full-Screen View */}
          <div className="px-6 py-3 bg-black/25 backdrop-blur-md border-t border-white/10 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#1ED760] shrink-0" />
              <p className="text-xs font-semibold text-white/85 truncate">
                {activeTrack.title} —{' '}
                <ArtistLinks
                  artist={activeTrack.artist}
                  artistRefs={activeTrack.artistRefs}
                  onOpenArtist={openArtistProfileFromLink}
                  onAfterNavigate={() => {
                    setShowFullScreenLyrics(false);
                    setShowFullScreenQueue(false);
                  }}
                />
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={() => window.dispatchEvent(new CustomEvent('travel-moods-toggle-play'))}
                className="w-9 h-9 rounded-full bg-white text-black hover:scale-105 flex items-center justify-center shadow-lg cursor-pointer transition-transform"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowFullScreenLyrics(false);
                  setShowFullScreenQueue(false);
                }}
                className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white cursor-pointer transition-colors"
              >
                Exit full screen
              </button>
            </div>
          </div>
        </div>
      )}
      {bulkOfflineState.active && (
        <div
          data-tm-bulk-offline-progress="true"
          className="fixed left-3 right-3 sm:left-auto sm:right-6 sm:w-80 bottom-[calc(var(--tm-mini-bottom)+var(--tm-mini-h)+10px)] lg:bottom-[86px] z-[78] rounded-xl bg-[#181818]/95 backdrop-blur-md border border-[#1ed760]/40 p-3 shadow-2xl text-white space-y-2"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[#1ed760] truncate">
                {bulkOfflineState.paused ? 'Paused' : 'Offline Sync'}: {bulkOfflineState.completed}/{bulkOfflineState.total}
                {bulkOfflineState.skipped > 0 ? ` (${bulkOfflineState.skipped} skipped)` : ''}
              </p>
              <p className="text-[11px] text-[#b3b3b3] truncate">{bulkOfflineState.currentTitle}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  bulkOfflineState.paused ? resumeBulkOfflineQueue() : pauseBulkOfflineQueue()
                }
                className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold cursor-pointer"
              >
                {bulkOfflineState.paused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                aria-label="Cancel offline queue"
                onClick={cancelBulkOfflineQueue}
                className="p-1 rounded-full bg-white/10 hover:bg-rose-500/30 text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-[#1ed760] transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    ((bulkOfflineState.completed + bulkOfflineState.failed) /
                      Math.max(1, bulkOfflineState.total)) *
                      100
                  )
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      <DuoReactionsOverlay
        reactions={duo.reactions}
        noteBanner={duo.activeNoteBanner}
        onDismissNote={duo.dismissNoteBanner}
      />

      {showDuoSheet && (
        <Suspense fallback={null}>
          <DuoSheetModal
            isOpen={showDuoSheet}
            onClose={() => setShowDuoSheet(false)}
            currentUserId={user?.id}
            myDisplayName={profileDisplayName || username || 'You'}
            activeTrack={activeTrack}
            session={duo.session}
            partnerMember={duo.partnerMember}
            isHost={duo.isHost}
            messages={duo.messages}
            partnerPresence={duo.partnerPresence}
            connectionState={duo.connectionState}
            safetyCode={duo.safetyCode}
            e2eeReady={duo.e2eeReady}
            busy={duo.busy}
            errorMsg={duo.errorMsg}
            pendingCode={duo.pendingCode}
            driftMs={duo.driftMs}
            waitForPartner={duo.waitForPartner}
            onToggleWaitForPartner={duo.setWaitForPartner}
            onClearError={() => duo.setErrorMsg(null)}
            onStartSession={duo.startSession}
            onJoinSession={duo.joinSession}
            onLeaveSession={duo.leaveSession}
            onEndSession={duo.endSession}
            onSendMessage={duo.sendMessage}
            onRetryMessage={duo.retryMessage}
            onSendVoiceNote={duo.sendVoiceNote}
            onLoadVoiceUrl={duo.loadVoiceBlobUrl}
            onTyping={duo.sendTyping}
            onSendReaction={duo.sendReaction}
            onReplay15s={duo.replayLast15s}
            onSetControlMode={duo.setControlMode}
            onRegenerateCode={duo.regenerateCode}
            onReportMessage={duo.reportMessage}
          />
        </Suspense>
      )}

      {/* Spotify-Style Left Slide-in Profile Drawer */}
      <ProfileDrawer
        isOpen={showProfileDrawer}
        onClose={() => setShowProfileDrawer(false)}
        user={user}
        username={username}
        displayName={profileDisplayName}
        hasUpdatesBadge={friendsFeed.some((f) => Boolean(f.currentTrack))}
        activeRoute={
          (showProfileView
            ? 'profile'
            : profileSubView === 'stats'
            ? 'stats'
            : expandedShelf === 'recent'
            ? 'recents'
            : profileSubView === 'updates'
            ? 'updates'
            : profileSubView === 'settings'
            ? 'settings'
            : showAdminUsersView
            ? 'admin'
            : null) as ProfileDrawerRoute | null
        }
        onNavigate={(route) => {
          closeAllSubViews();
          if (route === 'profile') setShowProfileView(true);
          else if (route === 'stats') setProfileSubView('stats');
          else if (route === 'recents') setExpandedShelf('recent');
          else if (route === 'updates') setProfileSubView('updates');
          else if (route === 'settings') setProfileSubView('settings');
          else if (route === 'admin' && isAdminEmail(user?.email)) {
            setShowAdminUsersView(true);
            loadAdminUsers();
          }
        }}
        onAddAccount={() => {
          onOpenAuth?.('signin', Boolean(user));
        }}
      />
    </>
  );
};
