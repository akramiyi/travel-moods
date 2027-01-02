import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { initNetworkMonitor, refreshNetworkStatus } from './utils/networkManager';
import { Navbar } from './components/Navbar';
import { MusicPlayer } from './components/MusicPlayer';
import { MusicPage } from './components/MusicPage';
const InstallPrompt = React.lazy(() =>
  import('./components/InstallPrompt').then((m) => ({ default: m.InstallPrompt }))
);
const AuthModal = React.lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
import {
  DEFAULT_APP_ORIGIN,
  GITHUB_REPO_URL,
  isNativeCapacitor,
  isNativeQueueAvailable,
  getOfflineTracksNative,
} from './utils/capacitorAudio';
import {
  isAndroidNativeApp,
  notifyOtaReadyOnBoot,
  getInstalledAppInfo,
  fetchLatestOtaManifest,
  checkAndDownloadOtaUpdate,
  applyOtaUpdateRestart,
  checkForNativeApkUpdate,
  startNativeApkDownloadAndInstall,
  ApkUpdateStatus,
  OtaManifest,
} from './utils/appUpdater';
import {
  supabase,
  User,
  getOrCreateUsername,
  getCachedAuthUserSync,
  cacheAuthUserSync,
  consumeOAuthCallbackError,
  fetchUserPreferencesFromDb,
  fetchFollowedArtistsFromDb,
  rehydrateUserDataFromSupabase,
} from './utils/supabaseClient';
import { Track } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { LegalPageKind } from './components/LegalPagesView';
const LegalPagesView = React.lazy(() =>
  import('./components/LegalPagesView').then((m) => ({ default: m.LegalPagesView }))
);
import mobileBg4 from './assets/images/mobile_bg_4.jpg';

// Pinterest Board URL for dynamic aesthetic wallpapers
const PINTEREST_BOARD_URL = 'https://in.pinterest.com/meakramiyi/travel-moods/';

const WALLPAPER_ORIGIN = Capacitor.isNativePlatform()
  ? DEFAULT_APP_ORIGIN.replace(/\/+$/, '')
  : '';

const CDN_WALLPAPER_FILES = [
  'travel_jeep_mountain_1786438872225.jpg',
  'mobile_bg_1.jpg', 'mobile_bg_2.jpg', 'mobile_bg_3.jpg', 'mobile_bg_5.jpg',
  'mobile_bg_6.jpg', 'mobile_bg_7.jpg', 'mobile_bg_8.jpg', 'mobile_bg_9.jpg',
  'mobile_bg_10.jpg', 'mobile_bg_11.jpg', 'mobile_bg_12.jpg', 'mobile_bg_13.jpg',
  'mobile_bg_14.jpg', 'mobile_bg_15.jpg', 'mobile_bg_16.jpg', 'mobile_bg_17.jpg',
  'mobile_bg_18.jpg', 'mobile_bg_19.jpg', 'mobile_bg_20.jpg',
];

// Fallback images (instant offline bundled default + CDN travel wallpapers so OTA/APK updates stay small & fast)
const FALLBACK_WALLPAPERS: string[] = [
  mobileBg4,
  ...CDN_WALLPAPER_FILES.map((name) => `${WALLPAPER_ORIGIN}/wallpapers/${name}`),
];

function getTabFromPath(): 'moods' | 'music' {
  if (typeof window === 'undefined') return 'music';
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/moods')) return 'moods';
  return 'music';
}

function getLegalPageFromPath(): LegalPageKind | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  if (path === '/privacy') return 'privacy';
  if (path === '/terms') return 'terms';
  if (path === '/dmca') return 'dmca';
  if (path === '/status') return 'status';
  return null;
}

function AppContent() {
  const [activeTab, setActiveTab] = useState<'moods' | 'music'>(getTabFromPath);
  const [legalPage, setLegalPage] = useState<LegalPageKind | null>(getLegalPageFromPath);
  const [wallpapers, setWallpapers] = useState<string[]>(FALLBACK_WALLPAPERS);
  const wallpapersRef = useRef<string[]>(wallpapers);
  const pinterestLoadedRef = useRef(false);
  const [currentBgIndex, setCurrentBgIndex] = useState(0);
  const [prevBgIndex, setPrevBgIndex] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeTrack, setActiveTrack] = useState<Track | undefined>(undefined);
  const [upcomingQueue, setUpcomingQueue] = useState<Track[]>([]);
  const [externalPlayRequest, setExternalPlayRequest] = useState<{
    tracks: Track[];
    index: number;
    label: string;
    artistScope?: string;
    nonce: number;
  } | null>(null);
  const [isContainMode, setIsContainMode] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const [user, setUser] = useState<User | null>(() => getCachedAuthUserSync());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authForceForm, setAuthForceForm] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [openNowPlayingNonce, setOpenNowPlayingNonce] = useState(0);
  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState(false);
  const [hideMusicMobileHeader, setHideMusicMobileHeader] = useState(false);
  const [menuAction, setMenuAction] = useState<{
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
  } | null>(null);
  const [otaBannerManifest, setOtaBannerManifest] = useState<OtaManifest | null>(null);
  const [otaDownloadProgress, setOtaDownloadProgress] = useState<number | null>(null);
  const [apkBannerInfo, setApkBannerInfo] = useState<ApkUpdateStatus | null>(null);
  const [apkInstallProgress, setApkInstallProgress] = useState<number | null>(null);
  const [updateBannerMsg, setUpdateBannerMsg] = useState<string | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  useEffect(() => {
    initNetworkMonitor();
    if (isNativeQueueAvailable()) {
      void getOfflineTracksNative().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!isAndroidNativeApp()) return;
    let cancelled = false;
    const runBootUpdateCheck = async () => {
      // Check boot readiness, APK manifest, and OTA manifest in parallel so nothing blocks behind GitHub latency
      const [, appInfo, apkStatus, otaManifest] = await Promise.all([
        notifyOtaReadyOnBoot(),
        getInstalledAppInfo(),
        checkForNativeApkUpdate(),
        fetchLatestOtaManifest(),
      ]);
      if (cancelled) return;

      const needsNativeApk = Boolean(
        apkStatus?.updateAvailable && apkStatus.nativeUpdateRequired !== false
      );
      if (needsNativeApk && apkStatus) {
        setApkBannerInfo(apkStatus);
        // Do not download OTA in background when a full APK install is already required
        return;
      }

      if (!otaManifest) return;
      const otaRes = await checkAndDownloadOtaUpdate(
        (pct) => {
          if (!cancelled) setOtaDownloadProgress(pct);
        },
        { appInfo, manifest: otaManifest }
      );
      if (!cancelled) {
        setOtaDownloadProgress(null);
        if (otaRes.status === 'ready' && otaRes.manifest) {
          setOtaBannerManifest(otaRes.manifest);
        }
      }
    };
    const timer = window.setTimeout(() => {
      void runBootUpdateCheck();
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const openAuthWithNotice = (
    msg?: string,
    mode: 'signin' | 'signup' = 'signin',
    forceForm = false
  ) => {
    setAuthModalMode(mode);
    setAuthForceForm(forceForm);
    setAuthNotice(msg || null);
    setShowAuthModal(true);
  };

  const syncedUsernameForIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let resolvedInitial = false;
    const syncUser = (u: User | null, fromEvent?: string) => {
      // Never clear cached user prematurely before initial getSession confirms signed out, unless explicit SIGNED_OUT
      if (!u && !resolvedInitial && fromEvent !== 'SIGNED_OUT') return;
      cacheAuthUserSync(u);
      setUser(u);
      if (u && syncedUsernameForIdRef.current !== u.id) {
        syncedUsernameForIdRef.current = u.id;
        getOrCreateUsername(u);
        void fetchUserPreferencesFromDb(u.id);
        void fetchFollowedArtistsFromDb(u.id);
        void rehydrateUserDataFromSupabase(u.id);
      } else if (!u) {
        syncedUsernameForIdRef.current = null;
      }
    };
    const cachedAtMount = getCachedAuthUserSync();
    if (cachedAtMount) {
      syncedUsernameForIdRef.current = cachedAtMount.id;
      getOrCreateUsername(cachedAtMount);
      void fetchUserPreferencesFromDb(cachedAtMount.id);
      void fetchFollowedArtistsFromDb(cachedAtMount.id);
      void rehydrateUserDataFromSupabase(cachedAtMount.id);
    }
    const oauthErrMsg = consumeOAuthCallbackError();
    supabase.auth.getSession().then(({ data }) => {
      resolvedInitial = true;
      const sessionUser = data.session?.user ?? null;
      syncUser(sessionUser);
      if (oauthErrMsg && !sessionUser) {
        openAuthWithNotice(oauthErrMsg);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        resolvedInitial = true;
      }
      syncUser(session?.user ?? null, event);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  const [isProfileDrawerClosing, setIsProfileDrawerClosing] = useState(false);
  const profileDrawerCloseTimerRef = useRef<number | null>(null);
  const isProfileDrawerOpenRef = useRef(false);
  const handleProfileDrawerOpenChange = useCallback((open: boolean) => {
    if (profileDrawerCloseTimerRef.current) {
      window.clearTimeout(profileDrawerCloseTimerRef.current);
      profileDrawerCloseTimerRef.current = null;
    }
    isProfileDrawerOpenRef.current = open;
    setIsProfileDrawerOpen((prev) => {
      if (!open && prev) {
        setIsProfileDrawerClosing(true);
        profileDrawerCloseTimerRef.current = window.setTimeout(() => {
          setIsProfileDrawerClosing(false);
          profileDrawerCloseTimerRef.current = null;
        }, 300);
      } else if (open) {
        setIsProfileDrawerClosing(false);
      }
      return open;
    });
  }, []);
  useEffect(() => {
    isProfileDrawerOpenRef.current = isProfileDrawerOpen;
  }, [isProfileDrawerOpen]);
  useEffect(() => {
    return () => {
      if (profileDrawerCloseTimerRef.current) {
        window.clearTimeout(profileDrawerCloseTimerRef.current);
      }
    };
  }, []);
  const [showExitToast, setShowExitToast] = useState(false);
  const isInitialMount = useRef(true);
  const lastChangeTime = useRef<number>(0);
  const playNonceCounterRef = useRef<number>(1);
  const lastBackPressAtRef = useRef<number>(0);
  const exitToastTimerRef = useRef<number | null>(null);
  const showAuthModalRef = useRef(showAuthModal);
  const activeTabRef = useRef(activeTab);
  const isNowPlayingOpenRef = useRef(isNowPlayingOpen);
  const legalPageRef = useRef(legalPage);

  useEffect(() => {
    showAuthModalRef.current = showAuthModal;
  }, [showAuthModal]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    isNowPlayingOpenRef.current = isNowPlayingOpen;
  }, [isNowPlayingOpen]);

  useEffect(() => {
    legalPageRef.current = legalPage;
  }, [legalPage]);

  // Spotify-style interactive thumb-swipe gesture (< lg):
  // - Swipe right from Home/Search/Library root to drag-open drawer & push shell with finger
  // - Swipe left anywhere while drawer is open to drag-close back smoothly
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let mode: 'idle' | 'pending' | 'dragging' = 'idle';
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTime = 0;
    let velocityX = 0;
    let startedOpen = false;
    let currentOffset = 0;
    let drawerWidth = 300;
    let rafId: number | null = null;
    let releaseTimer: number | null = null;

    const getElements = () => ({
      shell: document.querySelector<HTMLElement>('[data-tm-mobile-shell="true"]'),
      drawer: document.querySelector<HTMLElement>('[data-tm-profile-drawer="true"]'),
      overlay: document.querySelector<HTMLElement>('[data-tm-profile-drawer-overlay="true"]'),
    });

    const clearInlineDragStyles = () => {
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      const { shell, drawer, overlay } = getElements();
      for (const el of [shell, drawer, overlay]) {
        if (!el) continue;
        el.removeAttribute('data-drawer-dragging');
        el.style.transform = '';
        el.style.opacity = '';
        el.style.visibility = '';
        el.style.pointerEvents = '';
      }
    };

    const applyDragFrame = (offsetPx: number) => {
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      const clamped = Math.max(0, Math.min(drawerWidth, offsetPx));
      const { shell, drawer, overlay } = getElements();
      if (shell) {
        shell.setAttribute('data-drawer-dragging', 'true');
        shell.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
      }
      if (drawer) {
        drawer.setAttribute('data-drawer-dragging', 'true');
        drawer.style.visibility = 'visible';
        drawer.style.transform = `translate3d(${(clamped - drawerWidth).toFixed(1)}px, 0, 0)`;
      }
      if (overlay) {
        overlay.setAttribute('data-drawer-dragging', 'true');
        overlay.style.visibility = 'visible';
        overlay.style.pointerEvents = 'auto';
        overlay.style.opacity = `${Math.max(0, Math.min(1, clamped / Math.max(1, drawerWidth))).toFixed(3)}`;
      }
    };

    const hasBlockingHScrollAtStart = (target: EventTarget | null, x: number): boolean => {
      if (x <= 34) return false; // Left-edge bezel swipe always opens drawer
      let el = target as HTMLElement | null;
      while (el && el !== document.body) {
        if (
          el.dataset.tmMiniPlayer === 'true' ||
          el.getAttribute('role') === 'slider' ||
          el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA'
        ) {
          return true;
        }
        if (el.scrollWidth > el.clientWidth + 6 && el.scrollLeft > 4) {
          return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= 1024 || e.touches.length !== 1) return;
      if (activeTabRef.current !== 'music' || isNowPlayingOpenRef.current || showAuthModalRef.current) {
        return;
      }
      const openNow = isProfileDrawerOpenRef.current;
      if (!openNow && document.documentElement.dataset.tmCanSwipeDrawer === 'false') {
        return;
      }
      const touch = e.touches[0];
      if (!openNow && hasBlockingHScrollAtStart(e.target, touch.clientX)) {
        return;
      }
      if (releaseTimer !== null) {
        clearInlineDragStyles();
      }
      drawerWidth = Math.min(window.innerWidth * 0.82, 340);
      mode = 'pending';
      startX = touch.clientX;
      startY = touch.clientY;
      lastX = touch.clientX;
      lastTime = e.timeStamp || Date.now();
      velocityX = 0;
      startedOpen = openNow;
      currentOffset = openNow ? drawerWidth : 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (mode === 'idle' || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (mode === 'pending') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        const validDir = startedOpen ? dx < -4 : dx > 4;
        if (!validDir || Math.abs(dx) <= Math.abs(dy) * 1.15) {
          mode = 'idle';
          return;
        }
        mode = 'dragging';
      }

      if (mode === 'dragging') {
        const now = e.timeStamp || Date.now();
        const dt = Math.max(1, now - lastTime);
        velocityX = (touch.clientX - lastX) / dt;
        lastX = touch.clientX;
        lastTime = now;
        currentOffset = Math.max(0, Math.min(drawerWidth, (startedOpen ? drawerWidth : 0) + dx));
        if (e.cancelable) e.preventDefault();
        if (rafId === null) {
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            applyDragFrame(currentOffset);
          });
        }
      }
    };

    const onTouchEnd = () => {
      if (mode !== 'dragging') {
        mode = 'idle';
        return;
      }
      mode = 'idle';
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      const fraction = currentOffset / Math.max(1, drawerWidth);
      const shouldOpen = startedOpen
        ? !(velocityX < -0.35 || fraction < 0.72)
        : velocityX > 0.35 || fraction > 0.32;

      const { shell, drawer, overlay } = getElements();
      for (const el of [shell, drawer, overlay]) {
        el?.removeAttribute('data-drawer-dragging');
      }
      if (shell) {
        void shell.offsetWidth;
        shell.style.transform = shouldOpen ? `translate3d(${drawerWidth.toFixed(1)}px, 0, 0)` : 'translate3d(0px, 0, 0)';
      }
      if (drawer) {
        drawer.style.visibility = 'visible';
        drawer.style.transform = shouldOpen ? 'translate3d(0px, 0, 0)' : 'translate3d(-100%, 0, 0)';
      }
      if (overlay) {
        overlay.style.visibility = 'visible';
        overlay.style.pointerEvents = shouldOpen ? 'auto' : 'none';
        overlay.style.opacity = shouldOpen ? '1' : '0';
      }
      handleProfileDrawerOpenChange(shouldOpen);
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null;
        clearInlineDragStyles();
      }, 300);
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      clearInlineDragStyles();
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [handleProfileDrawerOpenChange]);

  useEffect(() => {
    if (isNativeCapacitor()) return;
    if (typeof window !== 'undefined' && !window.history.state?.tmGuard) {
      window.history.pushState(
        { ...(window.history.state || {}), tmGuard: true },
        '',
        window.location.pathname + window.location.search
      );
    }

    const handlePopState = () => {
      setActiveTab(getTabFromPath());
      setLegalPage(getLegalPageFromPath());
      const p = window.location.pathname.toLowerCase();
      const isRoot = p === '/' || p === '/music' || p === '/moods';
      if (!isRoot) {
        return;
      }
      const now = Date.now();
      if (now - lastBackPressAtRef.current < 2000) {
        setShowExitToast(false);
        return;
      }
      lastBackPressAtRef.current = now;
      setShowExitToast(true);
      if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
      exitToastTimerRef.current = window.setTimeout(() => {
        setShowExitToast(false);
      }, 2000);
      window.history.pushState(
        { tmGuard: true },
        '',
        window.location.pathname + window.location.search
      );
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
    };
  }, []);

  const handleTabChange = useCallback((tab: 'moods' | 'music') => {
    setLegalPage(null);
    setActiveTab(tab);
    if (tab !== 'music') setHideMusicMobileHeader(false);
    const targetPath = tab === 'music' ? '/music' : '/moods';
    if (!isNativeCapacitor() && typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ tmGuard: true }, '', targetPath);
    }
  }, []);

  const openLegalPage = useCallback((kind: LegalPageKind) => {
    setLegalPage(kind);
    const targetPath = `/${kind}`;
    if (!isNativeCapacitor() && typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ tmGuard: true }, '', targetPath);
    }
  }, []);

  const closeLegalPage = useCallback(() => {
    setLegalPage(null);
    const targetPath = activeTab === 'moods' ? '/moods' : '/music';
    if (!isNativeCapacitor() && typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ tmGuard: true }, '', targetPath);
    }
  }, [activeTab]);

  useEffect(() => {
    const onOpenLegal = (e: Event) => {
      const detail = (e as CustomEvent<LegalPageKind>).detail;
      if (detail === 'privacy' || detail === 'terms' || detail === 'dmca' || detail === 'status') {
        openLegalPage(detail);
      }
    };
    window.addEventListener('travel-moods-open-legal-page', onOpenLegal);
    return () => window.removeEventListener('travel-moods-open-legal-page', onOpenLegal);
  }, [openLegalPage]);

  // Revalidate feed and network cleanly when resuming from background without reloading the page
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let backgroundedAt = 0;

    const handleResume = () => {
      const now = Date.now();
      const backgroundDurationMs = backgroundedAt > 0 ? now - backgroundedAt : 0;
      backgroundedAt = 0;
      void refreshNetworkStatus();
      if (supabase) {
        void supabase.auth.getSession().then(({ data }) => {
          const sessionUser = data.session?.user ?? null;
          if (sessionUser) {
            cacheAuthUserSync(sessionUser);
            setUser((prev) => (prev?.id === sessionUser.id ? prev : sessionUser));
          }
        }).catch(() => {});
      }
      window.dispatchEvent(
        new CustomEvent('travel-moods-app-resume', { detail: { backgroundDurationMs } })
      );
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        backgroundedAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        handleResume();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    let active = true;
    let subPromise: Promise<{ remove: () => Promise<void> }> | null = null;
    if (isNativeCapacitor() && Capacitor.isPluginAvailable('App')) {
      subPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (!active) return;
        if (!isActive) {
          backgroundedAt = Date.now();
        } else {
          handleResume();
        }
      });
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (subPromise) {
        void subPromise.then((h) => h.remove()).catch(() => {});
      }
    };
  }, []);

  // Native Android Back button: close top modal/overlay first, then minimize task cleanly (no Activity destroy/reload!)
  useEffect(() => {
    if (!isNativeCapacitor() || !Capacitor.isPluginAvailable('App')) return;
    let active = true;
    const subPromise = CapApp.addListener('backButton', () => {
      if (!active) return;
      if (showAuthModalRef.current) {
        setShowAuthModal(false);
        setAuthNotice(null);
        return;
      }
      const modalEv = new CustomEvent('travel-moods-close-top-modal', { cancelable: true });
      window.dispatchEvent(modalEv);
      if (modalEv.defaultPrevented) return;

      if (legalPageRef.current) {
        closeLegalPage();
        return;
      }

      const pageEv = new CustomEvent('travel-moods-close-page-view', { cancelable: true });
      window.dispatchEvent(pageEv);
      if (pageEv.defaultPrevented) return;

      if (activeTabRef.current === 'moods') {
        handleTabChange('music');
        return;
      }
      void CapApp.minimizeApp();
    });
    return () => {
      active = false;
      void subPromise.then((h) => h.remove()).catch(() => {});
    };
  }, [handleTabChange, closeLegalPage]);

  useEffect(() => {
    const onOpenArtist = (e: Event) => {
      if (activeTab === 'music') return;
      const detail = (e as CustomEvent<{ id?: string; name?: string }>).detail;
      const slug = detail?.name
        ? detail.name
            .toLowerCase()
            .trim()
            .replace(/&/g, 'and')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
        : '';
      const target = detail?.id || slug;
      if (!target) return;
      const nextPath = `/artist/${encodeURIComponent(target)}`;
      if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
        window.history.pushState({ tmGuard: true }, '', nextPath);
      }
      setActiveTab('music');
    };
    window.addEventListener('travel-moods-open-artist', onOpenArtist);
    return () => window.removeEventListener('travel-moods-open-artist', onOpenArtist);
  }, [activeTab]);

  useEffect(() => {
    wallpapersRef.current = wallpapers;
  }, [wallpapers]);

  // Fetch Pinterest images only when Moods tab is active
  useEffect(() => {
    if (activeTab !== 'moods' || pinterestLoadedRef.current) return;
    pinterestLoadedRef.current = true;
    let isMounted = true;
    const fetchPinterestWallpapers = async () => {
      try {
        const response = await fetch(
          `/api/pinterest-board?boardUrl=${encodeURIComponent(PINTEREST_BOARD_URL)}`
        );
        if (response.ok) {
          const data = await response.json();
          if (isMounted && data.images && Array.isArray(data.images) && data.images.length > 0) {
            const combinedList =
              data.images.length >= 10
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
  }, [activeTab]);

  // Preload next wallpaper only while Moods tab is active
  useEffect(() => {
    if (activeTab !== 'moods' || wallpapers.length <= 1) return;
    const nextIdx = (currentBgIndex + 1) % wallpapers.length;
    const preloadImg = new Image();
    preloadImg.referrerPolicy = 'no-referrer';
    preloadImg.src = wallpapers[nextIdx];
  }, [activeTab, currentBgIndex, wallpapers]);

  // changeBackgroundImage called on song end, track skip, or background tap
  const changeBackgroundImage = useCallback(() => {
    const now = Date.now();
    if (now - lastChangeTime.current < 300) return;
    lastChangeTime.current = now;

    const list = wallpapersRef.current;
    if (!list || list.length <= 1) return;

    setCurrentBgIndex((prevIndex) => {
      setPrevBgIndex(prevIndex);
      const nextIndex = (prevIndex + 1) % list.length;
      const nextImage = list[nextIndex];

      if (nextImage && typeof document !== 'undefined') {
        document.body.style.transition = 'background-image 1s ease-in-out';
        document.body.style.backgroundImage = `url("${nextImage}")`;
      }

      return nextIndex;
    });
  }, []);

  const handleTrackChange = useCallback(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    changeBackgroundImage();
  }, [changeBackgroundImage]);

  const currentWallpaper = wallpapers[currentBgIndex] || FALLBACK_WALLPAPERS[0];
  const prevWallpaper = prevBgIndex !== null ? wallpapers[prevBgIndex] : null;
  const hideBrandBadge =
    (activeTab === 'moods' && isZenMode) ||
    isDrawerOpen ||
    activeTab === 'music';

  return (
    <div className="relative min-h-dvh bg-black text-white font-sans selection:bg-red-500 selection:text-white overflow-hidden">
      <div
        data-tm-mobile-shell="true"
        data-drawer-open={isProfileDrawerOpen ? 'true' : 'false'}
        data-drawer-closing={isProfileDrawerClosing ? 'true' : 'false'}
        className="tm-mobile-shell lg:contents"
      >
        {/* Tap-to-close dim scrim over pushed-right mobile shell when Profile Drawer is open */}
        <div
          aria-hidden={!isProfileDrawerOpen}
          data-tm-profile-drawer-overlay="true"
          onClick={() => handleProfileDrawerOpenChange(false)}
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
          className={`lg:hidden fixed inset-0 z-[72] transition-opacity duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isProfileDrawerOpen
              ? 'opacity-100 pointer-events-auto visible'
              : 'opacity-0 pointer-events-none invisible'
          }`}
        />
      {/* Full-Screen Smart Adaptive Background (Moods Tab) */}
      {activeTab === 'moods' && (
        <div
          onClick={changeBackgroundImage}
          className="fixed inset-0 z-0 bg-black overflow-hidden cursor-pointer select-none"
        >
          <img
            src={currentWallpaper}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 w-full h-full object-cover filter blur-3xl scale-110 transition-opacity duration-1000 ${
              isContainMode ? 'opacity-65 brightness-90' : 'opacity-40 brightness-75'
            }`}
          />

          {prevWallpaper && (
            <img
              src={prevWallpaper}
              alt="Previous Wallpaper"
              referrerPolicy="no-referrer"
              className={`absolute inset-0 w-full h-full object-center filter brightness-95 ${
                isContainMode ? 'object-contain p-3 sm:p-10' : 'object-cover'
              }`}
            />
          )}

          <img
            key={currentWallpaper}
            src={currentWallpaper}
            alt="Aesthetic Travel Moods Atmosphere"
            referrerPolicy="no-referrer"
            onError={(e) => {
              const img = e.currentTarget;
              if (img.dataset.fallbackApplied) return;
              img.dataset.fallbackApplied = '1';
              img.src = mobileBg4;
            }}
            className={`absolute inset-0 w-full h-full object-center filter brightness-95 animate-fade-in transition-all duration-700 ${
              isContainMode ? 'object-contain p-3 sm:p-10 drop-shadow-2xl' : 'object-cover'
            }`}
          />

          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/40 pointer-events-none" />
        </div>
      )}

      {/* Standalone Legal Pages (/privacy, /terms, /dmca) */}
      {legalPage && (
        <div className="fixed inset-0 z-[80] overflow-y-auto bg-[#0a0a0a]">
          <Suspense fallback={null}>
            <LegalPagesView
              page={legalPage}
              onSelectPage={openLegalPage}
              onBackToApp={closeLegalPage}
            />
          </Suspense>
        </div>
      )}

      {/* Top Header Navbar (Moods tab only on mobile so Music tab renders Spotify's clean top avatar + chips row) */}
      <Navbar
        isHidden={activeTab === 'music' || (activeTab === 'moods' && isZenMode) || (activeTab === 'music' && hideMusicMobileHeader)}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        user={user}
        onOpenAuth={() => openAuthWithNotice()}
      />

      {showAuthModal && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={showAuthModal}
            onClose={() => {
              setShowAuthModal(false);
              setAuthForceForm(false);
              setAuthNotice(null);
            }}
            user={user}
            initialMode={authModalMode}
            forceAuthForm={authForceForm}
            notice={authNotice}
            onNavigateMenu={(type) => {
              if (type === 'moods') {
                handleTabChange('moods');
                return;
              }
              setActiveTab('music');
              setMenuAction({ type, nonce: Date.now() });
            }}
          />
        </Suspense>
      )}

      {/* Dedicated Full-Screen Music Page (Travel Moods Music) */}
      {activeTab === 'music' && (
        <MusicPage
          currentTrackId={activeTrack?.id}
          activeTrack={activeTrack}
          upcomingQueue={upcomingQueue}
          isPlaying={isPlaying}
          isNowPlayingOpen={isNowPlayingOpen}
          user={user}
          menuAction={menuAction}
          onTabChange={setActiveTab}
          onMobileHeaderHiddenChange={setHideMusicMobileHeader}
          isProfileDrawerOpen={isProfileDrawerOpen}
          onProfileDrawerOpenChange={handleProfileDrawerOpenChange}
          onOpenAuth={(mode, forceForm) => openAuthWithNotice(undefined, mode || 'signin', Boolean(forceForm))}
          onOpenNowPlaying={() => setOpenNowPlayingNonce((n) => n + 1)}
          onRequireAuth={(msg, mode) => openAuthWithNotice(msg, mode || 'signin', false)}
          isAuthModalOpen={showAuthModal}
          onPlayQueue={(tracks, index, label, options) => {
            playNonceCounterRef.current += 1;
            setExternalPlayRequest({
              tracks,
              index,
              label,
              artistScope: options?.artistScope,
              nonce: Date.now() * 1000 + (playNonceCounterRef.current % 1000),
            });
          }}
        />
      )}

      {/* Sleek Floating Brand Header (Moods Tab Only) */}
      <div
        aria-hidden={hideBrandBadge}
        className={`fixed top-14 sm:top-16 right-3 sm:right-6 z-30 transition-all duration-300 ${
          hideBrandBadge
            ? 'opacity-0 pointer-events-none invisible -translate-y-1'
            : 'opacity-100 pointer-events-auto visible translate-y-0'
        }`}
      >
        <div className="flex flex-col items-end bg-black/50 hover:bg-black/70 backdrop-blur-md px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl border border-white/15 shadow-2xl transition-all duration-300">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <h1
              className="text-base sm:text-2xl md:text-3xl font-black tracking-tight text-white font-['Poppins',sans-serif] leading-none drop-shadow-md"
              style={
                isPlaying
                  ? { animation: 'textBeatPulse 2s ease-in-out infinite alternate' }
                  : { filter: 'drop-shadow(0 2px 10px rgba(0,0,0,0.8))' }
              }
            >
              सफर
            </h1>
            <span className="text-red-500 font-black text-xs sm:text-base">•</span>
            <h2
              className="text-base sm:text-2xl md:text-3xl font-black tracking-tight text-red-500 font-['Poppins',sans-serif] leading-none drop-shadow-md"
              style={
                isPlaying
                  ? { animation: 'textBeatPulseRed 2s ease-in-out infinite alternate' }
                  : { filter: 'drop-shadow(0 2px 10px rgba(220,38,38,0.8))' }
              }
            >
              ट्रैवल मूड्स
            </h2>
          </div>
          <p className="mt-0.5 sm:mt-1 text-[8px] sm:text-[10px] font-mono text-slate-200 tracking-wider uppercase flex items-center gap-1.5">
            <span>Travel Moods — Personal Music Player</span>
            <span>•</span>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-300 hover:text-white underline underline-offset-2"
            >
              GitHub
            </a>
          </p>
        </div>
      </div>

      {/* Persistent Bottom Music Player (Works seamlessly across Moods & Music tabs!) */}
      <MusicPlayer
        isMusicPage={activeTab === 'music'}
        user={user}
        onRequireAuth={openAuthWithNotice}
        openNowPlayingNonce={openNowPlayingNonce}
        onNowPlayingOpenChange={setIsNowPlayingOpen}
        externalPlayRequest={externalPlayRequest}
        onTrackChange={handleTrackChange}
        onActiveTrackChange={setActiveTrack}
        onUpcomingQueueChange={setUpcomingQueue}
        onPlayStateChange={(playing) => setIsPlaying(playing)}
        onSongEnded={changeBackgroundImage}
        onDrawerOpenChange={setIsDrawerOpen}
        isContainMode={isContainMode}
        onToggleFitMode={() => setIsContainMode((prev) => !prev)}
        isZenMode={isZenMode}
        onToggleZenMode={() => setIsZenMode((prev) => !prev)}
      />
      </div>

      {/* In-App APK / OTA Update Top Banner (Android APK Only) */}
      {!updateBannerDismissed &&
        (apkBannerInfo?.updateAvailable || otaBannerManifest || otaDownloadProgress !== null) && (
        <div className="fixed top-[max(0.5rem,var(--tm-safe-top))] left-1/2 -translate-x-1/2 z-[115] w-[calc(100%-1.5rem)] max-w-md rounded-xl bg-[#181818]/95 backdrop-blur-md border border-[#1ed760]/45 px-3.5 py-2.5 shadow-2xl flex items-center justify-between gap-2.5 text-white">
          <div className="min-w-0 flex-1">
            {apkBannerInfo?.updateAvailable ? (
              <>
                <p className="text-xs font-bold text-white truncate">
                  {apkInstallProgress !== null
                    ? `Downloading APK update... ${apkInstallProgress}%`
                    : `App Update Ready (${apkBannerInfo.remoteVersionName})`}
                </p>
                <p className="text-[11px] text-[#b3b3b3] truncate">
                  {updateBannerMsg ||
                    (apkBannerInfo.requiresReinstall
                      ? 'New release-signed build (install once cleanly)'
                      : 'Tap Install to update directly without uninstalling')}
                </p>
              </>
            ) : otaBannerManifest ? (
              <>
                <p className="text-xs font-bold text-white truncate">
                  Web Update Ready ({otaBannerManifest?.commitSha || otaBannerManifest?.bundleId})
                </p>
                <p className="text-[11px] text-[#b3b3b3] truncate">
                  Restart app to apply latest fixes &amp; UI
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-bold text-white truncate">
                  Downloading app update... {otaDownloadProgress}%
                </p>
                <div className="mt-1 h-1 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-[#1ed760] transition-all duration-150"
                    style={{ width: `${Math.max(4, otaDownloadProgress || 0)}%` }}
                  />
                </div>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {apkBannerInfo?.updateAvailable ? (
              <button
                type="button"
                disabled={apkInstallProgress !== null}
                onClick={async () => {
                  setUpdateBannerMsg(null);
                  setApkInstallProgress(0);
                  const res = await startNativeApkDownloadAndInstall(
                    apkBannerInfo.downloadUrl,
                    (ev) => {
                      if (ev.status === 'downloading') {
                        setApkInstallProgress(ev.percent);
                      } else if (ev.status === 'installing') {
                        setApkInstallProgress(null);
                        setUpdateBannerMsg('Opening Android installer...');
                      } else {
                        setApkInstallProgress(null);
                        if (ev.message) setUpdateBannerMsg(ev.message);
                      }
                    }
                  );
                  if (res.status === 'permission_required') {
                    setApkInstallProgress(null);
                    setUpdateBannerMsg(res.message || 'Allow Install unknown apps in Settings');
                  } else if (res.status === 'error') {
                    setApkInstallProgress(null);
                    setUpdateBannerMsg(res.message || 'Update failed');
                  }
                }}
                className="px-3 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {apkInstallProgress !== null ? `${apkInstallProgress}%` : 'Install'}
              </button>
            ) : otaBannerManifest ? (
              <button
                type="button"
                onClick={() => void applyOtaUpdateRestart()}
                className="px-3 py-1.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-xs font-bold cursor-pointer"
              >
                Restart
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss update banner"
              onClick={() => setUpdateBannerDismissed(true)}
              className="px-2 py-1 text-xs text-[#b3b3b3] hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* PWA Install Prompt */}
      <Suspense fallback={null}>
        <InstallPrompt />
      </Suspense>
      {showExitToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-black/90 text-white text-xs font-semibold border border-white/15 shadow-2xl pointer-events-none">
          Press back again to exit
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
