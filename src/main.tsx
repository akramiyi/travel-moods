import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import App from './App.tsx';
import './index.css';

// Service Worker updates apply cleanly on next fresh launch — NEVER force-reload an active music session on unlock!
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistration().catch(() => {});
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
