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

if (typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SplashScreen')) {
  let splashHidden = false;
  const hideSplashSafely = () => {
    if (splashHidden) return;
    splashHidden = true;
    void SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
  };
  const fallbackTimer = window.setTimeout(hideSplashSafely, 3000);
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      window.clearTimeout(fallbackTimer);
      hideSplashSafely();
    });
  });
}
