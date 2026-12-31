import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import App from './App.tsx';
import './index.css';
import { installGlobalErrorReporting } from './utils/errorReporting';

installGlobalErrorReporting();

if (typeof document !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
  document.documentElement.dataset.nativeAndroid = '1';
}

// Never run PWA Service Worker inside native Capacitor WebView (prevents Workbox autoUpdate reloads);
// keep standard PWA SW registration for web browsers.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (Capacitor.isNativePlatform()) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    });
  }
}

// Block two-finger pinch-to-zoom on mobile browsers (Android Chrome & iOS Safari)
if (typeof document !== 'undefined') {
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    },
    { passive: false }
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

const dismissLaunchSplash = () => {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('tm-launch-splash');
  if (!el || el.dataset.dismissing === '1') return;
  el.dataset.dismissing = '1';

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!reduced && !el.classList.contains('tm-splash-play')) {
    el.classList.add('tm-splash-play');
    (window as any).__tmLaunchStartAt =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  const startedAt =
    typeof window !== 'undefined' && typeof (window as any).__tmLaunchStartAt === 'number'
      ? (window as any).__tmLaunchStartAt
      : 0;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const minAnimationMs = reduced ? 0 : 720;
  const remainingMs = startedAt > 0 ? Math.max(0, minAnimationMs - (now - startedAt)) : minAnimationMs;

  window.setTimeout(() => {
    try {
      window.sessionStorage?.setItem('tm_splash_played', '1');
    } catch {
      // Ignore storage failures
    }
    el.classList.add('tm-splash-hide');
    window.setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 200);
  }, remainingMs);
};

if (typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SplashScreen')) {
  let splashHidden = false;
  const hideSplashSafely = () => {
    if (splashHidden) return;
    splashHidden = true;
    void SplashScreen.hide({ fadeOutDuration: 0 })
      .catch(() => {})
      .finally(() => {
        window.requestAnimationFrame(() => {
          dismissLaunchSplash();
        });
      });
  };
  const fallbackTimer = window.setTimeout(hideSplashSafely, 3000);
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      window.clearTimeout(fallbackTimer);
      hideSplashSafely();
    });
  });
} else if (typeof window !== 'undefined') {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      dismissLaunchSplash();
    });
  });
}
