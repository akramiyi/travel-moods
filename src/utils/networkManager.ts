import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network, type ConnectionStatus, type ConnectionType } from '@capacitor/network';

export type NetworkBannerStatus = 'none' | 'offline' | 'slow';

export interface AppNetworkState {
  connected: boolean;
  connectionType: ConnectionType;
  isSlow: boolean;
  bannerStatus: NetworkBannerStatus;
  lastLatencyMs: number | null;
  lastUpdatedAt: number;
}

interface NavigatorNetworkInfo {
  effectiveType?: string;
  downlink?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getEffectiveSlowFromNavigator(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as unknown as { connection?: NavigatorNetworkInfo; mozConnection?: NavigatorNetworkInfo; webkitConnection?: NavigatorNetworkInfo }).connection
    || (navigator as unknown as { mozConnection?: NavigatorNetworkInfo }).mozConnection
    || (navigator as unknown as { webkitConnection?: NavigatorNetworkInfo }).webkitConnection;
  const eff = String(conn?.effectiveType || '').toLowerCase();
  return eff === 'slow-2g' || eff === '2g';
}

function getInitialConnected(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

let state: AppNetworkState = {
  connected: getInitialConnected(),
  connectionType: getInitialConnected() ? 'unknown' : 'none',
  isSlow: getEffectiveSlowFromNavigator(),
  bannerStatus: !getInitialConnected()
    ? 'offline'
    : getEffectiveSlowFromNavigator()
      ? 'slow'
      : 'none',
  lastLatencyMs: null,
  lastUpdatedAt: Date.now(),
};

let latencySlowFlag = false;
let duoStripActive = false;
let initialized = false;
const listeners = new Set<(next: AppNetworkState) => void>();
const slowTimers = new Map<number, number>();
let reqSeq = 0;

function computeBannerStatus(connected: boolean, isSlow: boolean): NetworkBannerStatus {
  if (!connected) return 'offline';
  if (isSlow) return 'slow';
  return 'none';
}

function syncCssNetworkBannerHeight(bannerStatus: NetworkBannerStatus): void {
  if (typeof document === 'undefined') return;
  const nextHeight = bannerStatus === 'none' && !duoStripActive ? '0px' : '22px';
  document.documentElement.style.setProperty('--tm-net-banner-h', nextHeight);
}

export function setDuoStripActive(active: boolean): void {
  if (duoStripActive === active) return;
  duoStripActive = active;
  syncCssNetworkBannerHeight(state.bannerStatus);
}

function emitState(partial: Partial<AppNetworkState>) {
  const connected = partial.connected ?? state.connected;
  const connectionType = partial.connectionType ?? state.connectionType;
  const effSlow = connected && getEffectiveSlowFromNavigator();
  const isSlow = connected && (effSlow || latencySlowFlag);
  const bannerStatus = computeBannerStatus(connected, isSlow);

  if (
    connected === state.connected &&
    connectionType === state.connectionType &&
    isSlow === state.isSlow &&
    bannerStatus === state.bannerStatus &&
    (partial.lastLatencyMs === undefined || partial.lastLatencyMs === state.lastLatencyMs)
  ) {
    return;
  }

  state = {
    connected,
    connectionType,
    isSlow,
    bannerStatus,
    lastLatencyMs: partial.lastLatencyMs !== undefined ? partial.lastLatencyMs : state.lastLatencyMs,
    lastUpdatedAt: Date.now(),
  };
  syncCssNetworkBannerHeight(bannerStatus);
  for (const cb of listeners) {
    try {
      cb(state);
    } catch {
      // Ignore subscriber errors
    }
  }
}

function applyNativeConnectionStatus(status: ConnectionStatus) {
  const connected = Boolean(status?.connected);
  const connectionType: ConnectionType = connected ? status.connectionType || 'unknown' : 'none';
  if (!connected) {
    latencySlowFlag = false;
  } else if (connectionType === 'wifi') {
    latencySlowFlag = false;
  }
  emitState({ connected, connectionType });
}

export function initNetworkMonitor(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  syncCssNetworkBannerHeight(state.bannerStatus);

  const hasNativeNetwork = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Network');

  if (hasNativeNetwork) {
    void Network.getStatus()
      .then((status) => applyNativeConnectionStatus(status))
      .catch(() => {});

    void Network.addListener('networkStatusChange', (status) => {
      const wasConnected = state.connected;
      applyNativeConnectionStatus(status);
      if (!wasConnected && status.connected) {
        window.dispatchEvent(new CustomEvent('travel-moods-network-restored'));
      }
    }).catch(() => {});

    const nudgeNativeStatus = () => {
      void refreshNetworkStatus();
    };
    window.addEventListener('online', nudgeNativeStatus);
    window.addEventListener('offline', nudgeNativeStatus);
  } else {
    const syncWebOnline = () => {
      const wasConnected = state.connected;
      const onLine = getInitialConnected();
      if (!onLine) latencySlowFlag = false;
      emitState({
        connected: onLine,
        connectionType: onLine ? 'unknown' : 'none',
      });
      if (!wasConnected && onLine) {
        window.dispatchEvent(new CustomEvent('travel-moods-network-restored'));
      }
    };
    window.addEventListener('online', syncWebOnline);
    window.addEventListener('offline', syncWebOnline);
  }

  const navConn = (navigator as unknown as { connection?: NavigatorNetworkInfo }).connection;
  if (navConn && typeof navConn.addEventListener === 'function') {
    navConn.addEventListener('change', () => {
      if (!getEffectiveSlowFromNavigator() && slowTimers.size === 0) {
        latencySlowFlag = false;
      }
      emitState({});
    });
  }
}

export async function refreshNetworkStatus(): Promise<AppNetworkState> {
  initNetworkMonitor();
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Network')) {
    try {
      const wasConnected = state.connected;
      const status = await Network.getStatus();
      applyNativeConnectionStatus(status);
      if (!wasConnected && status.connected) {
        window.dispatchEvent(new CustomEvent('travel-moods-network-restored'));
      }
    } catch {
      // Ignore query failure
    }
  } else if (typeof navigator !== 'undefined') {
    const wasConnected = state.connected;
    const onLine = getInitialConnected();
    if (!onLine) latencySlowFlag = false;
    emitState({ connected: onLine, connectionType: onLine ? state.connectionType : 'none' });
    if (!wasConnected && onLine) {
      window.dispatchEvent(new CustomEvent('travel-moods-network-restored'));
    }
  }
  return state;
}

export function getNetworkState(): AppNetworkState {
  initNetworkMonitor();
  return state;
}

export function useNetworkStatus(): AppNetworkState {
  const [snap, setSnap] = useState<AppNetworkState>(() => getNetworkState());

  useEffect(() => {
    initNetworkMonitor();
    setSnap(getNetworkState());
    const onUpdate = (next: AppNetworkState) => setSnap(next);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return snap;
}

export interface ResilientFetchOptions {
  timeoutMs?: number;
  retries?: number;
  trackLatency?: boolean;
  signal?: AbortSignal;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

const CUSTOM_API_PREFIX = 'https://travelmoods.sbs/api/';
const PAGES_API_FALLBACK_PREFIX = 'https://travel-moods.pages.dev/api/';
let nativeApiFallbackUntil = 0;

function getNativePagesFallbackUrl(input: RequestInfo | URL): string | null {
  try {
    if (!Capacitor.isNativePlatform()) return null;
  } catch {
    return null;
  }
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (raw.startsWith(CUSTOM_API_PREFIX)) {
    return PAGES_API_FALLBACK_PREFIX + raw.slice(CUSTOM_API_PREFIX.length);
  }
  return null;
}

/**
 * Fetches with bounded timeout (default 12s), exponential backoff retries (1s, 2s, 4s),
 * automatic fallback to Cloudflare Pages if native APK hits stale/parked custom-domain DNS,
 * and real latency tracking (> 8000ms triggers Slow connection banner when connected).
 */
export async function fetchWithResilience(
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: ResilientFetchOptions
): Promise<Response> {
  initNetworkMonitor();
  const timeoutMs = Math.max(4000, options?.timeoutMs ?? 12000);
  const retries = Math.max(0, options?.retries ?? 2);
  const trackLatency = options?.trackLatency !== false;
  const externalSignal = options?.signal;
  const fallbackUrl = getNativePagesFallbackUrl(input);

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (externalSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const requestId = ++reqSeq;
    const startedAt = Date.now();
    const attemptController = new AbortController();
    const timeoutId = window.setTimeout(() => {
      attemptController.abort();
    }, timeoutMs);

    const onExternalAbort = () => attemptController.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    let slowTimer: number | null = null;
    if (trackLatency) {
      slowTimer = window.setTimeout(() => {
        if (state.connected) {
          latencySlowFlag = true;
          emitState({});
        }
      }, 8000);
      slowTimers.set(requestId, slowTimer);
    }

    const useStickyFallback = Boolean(fallbackUrl && Date.now() < nativeApiFallbackUntil);
    const primaryTarget: RequestInfo | URL = useStickyFallback && fallbackUrl ? fallbackUrl : input;

    try {
      let response = await fetch(primaryTarget, {
        ...init,
        signal: attemptController.signal,
      });

      // Hostinger parked HTML (or 404/5xx during DNS propagation) -> fall back transparently to *.pages.dev
      const ct = (response.headers.get('content-type') || '').toLowerCase();
      if (
        fallbackUrl &&
        primaryTarget === input &&
        (ct.includes('text/html') || response.status === 404 || response.status >= 500)
      ) {
        try {
          const fbRes = await fetch(fallbackUrl, {
            ...init,
            signal: attemptController.signal,
          });
          const fbCt = (fbRes.headers.get('content-type') || '').toLowerCase();
          if (!fbCt.includes('text/html') && fbRes.status < 500) {
            nativeApiFallbackUntil = Date.now() + 60_000;
            response = fbRes;
          }
        } catch {
          // Keep original response if fallback also failed
        }
      }

      const elapsed = Date.now() - startedAt;
      if (slowTimer !== null) {
        window.clearTimeout(slowTimer);
        slowTimers.delete(requestId);
      }

      if (trackLatency) {
        if (elapsed > 8000 && state.connected) {
          latencySlowFlag = true;
        } else if (elapsed < 4000 && slowTimers.size === 0) {
          latencySlowFlag = false;
        }
        emitState({ lastLatencyMs: elapsed });
      }

      // Retry transient 5xx / 408 / 429 responses
      const retryableHttp = response.status >= 500 || response.status === 408 || response.status === 429;
      if (!retryableHttp || attempt >= retries) {
        return response;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (err) {
      if (fallbackUrl && primaryTarget === input && !externalSignal?.aborted) {
        try {
          const fbRes = await fetch(fallbackUrl, {
            ...init,
            signal: attemptController.signal,
          });
          const fbCt = (fbRes.headers.get('content-type') || '').toLowerCase();
          if (!fbCt.includes('text/html')) {
            nativeApiFallbackUntil = Date.now() + 60_000;
            if (slowTimer !== null) {
              window.clearTimeout(slowTimer);
              slowTimers.delete(requestId);
            }
            emitState({ lastLatencyMs: Date.now() - startedAt });
            if (fbRes.status < 500 || attempt >= retries) {
              return fbRes;
            }
          }
        } catch {
          // Fall through to standard retry handling
        }
      }
      const elapsed = Date.now() - startedAt;
      if (slowTimer !== null) {
        window.clearTimeout(slowTimer);
        slowTimers.delete(requestId);
      }

      if (externalSignal?.aborted) {
        throw err;
      }

      lastError = err;
      if (trackLatency && elapsed >= 8000 && state.connected) {
        latencySlowFlag = true;
        emitState({ lastLatencyMs: elapsed });
      }

      if (attempt >= retries) {
        break;
      }

      // Re-verify real connectivity before sleeping for exponential backoff
      const liveNet = await refreshNetworkStatus();
      if (!liveNet.connected) {
        break;
      }
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }

    const backoffMs = 1000 * Math.pow(2, attempt); // 1s, 2s, 4s...
    await sleepWithAbort(backoffMs, externalSignal);
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}
