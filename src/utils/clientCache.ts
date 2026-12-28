// src/utils/clientCache.ts
// Client L3/L4/L5/L6/L8 cache wrapper:
// - L3: Memory + sessionStorage + localStorage hybrid (<= 100 KB/entry, 50-entry LRU limit)
// - L4: Stale-While-Revalidate with silent background refresh callback (`onRevalidate`)
// - L5: Client Singleflight request coalescing
// - L6: Audio URL `Expires` timestamp guard (60s margin)
// - L8: Tag-based invalidation on feedback / onboarding / resolve error events

import {
  isAudioExpiryValid,
  matchesTagPattern,
  normalizeParamsString,
  parseAudioUrlExpiryMs,
} from '../../lib/cache';
import { Singleflight } from '../../lib/singleflight';

const KEY_PREFIX = 'tm_cache_v1:';
const INDEX_KEY = 'tm_cache_v1:__index__';
const MAX_CLIENT_ENTRIES = 50;
const MAX_ENTRY_BYTES = 100 * 1024; // 100 KB

export interface ClientCacheEntry<T> {
  key: string;
  value: T;
  createdAt: number;
  expiresAt: number;
  staleUntil: number;
  tags: string[];
  endpoint: string;
  audioExpiresAt?: number;
}

interface ClientIndexRecord {
  key: string;
  lastAccessedAt: number;
  expiresAt: number;
  staleUntil: number;
  sizeBytes: number;
  tags: string[];
  endpoint: string;
}

export interface CacheFetchOptions<T> {
  endpoint: string;
  params?: Record<string, string | number | boolean | undefined | null>;
  ttlMs: number;
  staleTtlMs?: number;
  tags?: string[];
  checkAudioExpiry?: boolean;
  forceFresh?: boolean;
  shouldCache?: (value: T) => boolean;
  onRevalidate?: (freshValue: T) => void;
  fetcher: () => Promise<T>;
}

const memStore = new Map<string, ClientCacheEntry<unknown>>();
const clientSingleflight = new Singleflight();

let clientStats = {
  hits: 0,
  staleHits: 0,
  misses: 0,
  evictions: 0,
  invalidations: 0,
  skippedOversize: 0,
};

function devLog(message: string, detail?: Record<string, unknown>): void {
  try {
    if ((import.meta as any)?.env?.DEV) {
      console.debug(`[ClientCache] ${message}`, detail || '');
    }
  } catch {
    // Ignore outside Vite runtime
  }
}

export function buildClientCacheKey(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined | null> = {}
): string {
  const norm = normalizeParamsString(params);
  return `${KEY_PREFIX}${endpoint.toLowerCase().trim()}:${norm || 'default'}`;
}

function getStorage(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function readIndex(): Record<string, ClientIndexRecord> {
  const ls = getStorage('local');
  if (!ls) return {};
  try {
    const raw = ls.getItem(INDEX_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeIndex(index: Record<string, ClientIndexRecord>): void {
  const ls = getStorage('local');
  if (!ls) return;
  try {
    ls.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {
    // Ignore storage write quota errors on index
  }
}

function deleteFromWebStorage(key: string, index?: Record<string, ClientIndexRecord>): void {
  memStore.delete(key);
  try {
    getStorage('session')?.removeItem(key);
  } catch {
    // Ignore
  }
  try {
    getStorage('local')?.removeItem(key);
  } catch {
    // Ignore
  }
  if (index) {
    delete index[key];
  }
}

function evictLruIfNeeded(incomingKey: string, index: Record<string, ClientIndexRecord>, reserveSlots = 1): void {
  const keys = Object.keys(index).filter((k) => k !== incomingKey);
  if (keys.length + reserveSlots <= MAX_CLIENT_ENTRIES) return;
  keys.sort((a, b) => (index[a]?.lastAccessedAt || 0) - (index[b]?.lastAccessedAt || 0));
  const toRemoveCount = keys.length + reserveSlots - MAX_CLIENT_ENTRIES;
  for (let i = 0; i < toRemoveCount; i++) {
    const k = keys[i];
    deleteFromWebStorage(k, index);
    clientStats.evictions++;
  }
}

function byteSizeUtf8(text: string): number {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length * 2;
  }
}

function readStoredEntry<T>(key: string): ClientCacheEntry<T> | null {
  const mem = memStore.get(key) as ClientCacheEntry<T> | undefined;
  if (mem) return mem;

  for (const kind of ['session', 'local'] as const) {
    const store = getStorage(kind);
    if (!store) continue;
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as ClientCacheEntry<T>;
      if (parsed && parsed.key === key && 'value' in parsed) {
        memStore.set(key, parsed);
        if (kind === 'local') {
          try {
            getStorage('session')?.setItem(key, raw);
          } catch {
            // Ignore session quota errors
          }
        }
        return parsed;
      }
    } catch {
      store.removeItem(key);
    }
  }
  return null;
}

function writeStoredEntry<T>(entry: ClientCacheEntry<T>): void {
  memStore.set(entry.key, entry);
  const serialized = JSON.stringify(entry);
  const sizeBytes = byteSizeUtf8(serialized);

  if (sizeBytes > MAX_ENTRY_BYTES) {
    clientStats.skippedOversize++;
    devLog(`Skipped persistent cache (>100KB: ${(sizeBytes / 1024).toFixed(1)}KB)`, {
      key: entry.key,
    });
    return;
  }

  try {
    getStorage('session')?.setItem(entry.key, serialized);
  } catch {
    // SessionStorage full; localStorage still persists
  }

  const ls = getStorage('local');
  if (!ls) return;

  const index = readIndex();
  evictLruIfNeeded(entry.key, index, 1);

  try {
    ls.setItem(entry.key, serialized);
  } catch {
    // QuotaExceededError recovery: evict oldest 10 entries and retry once
    evictLruIfNeeded(entry.key, index, 11);
    writeIndex(index);
    try {
      ls.setItem(entry.key, serialized);
    } catch {
      return;
    }
  }

  index[entry.key] = {
    key: entry.key,
    lastAccessedAt: Date.now(),
    expiresAt: entry.expiresAt,
    staleUntil: entry.staleUntil,
    sizeBytes,
    tags: entry.tags,
    endpoint: entry.endpoint,
  };
  writeIndex(index);
}

function touchAccess(key: string): void {
  const ls = getStorage('local');
  if (!ls) return;
  const index = readIndex();
  if (index[key]) {
    index[key].lastAccessedAt = Date.now();
    writeIndex(index);
  }
}

function extractClientAudioExpiry(payload: unknown): number | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const obj = payload as Record<string, any>;
  const track = obj.track && typeof obj.track === 'object' ? obj.track : obj;
  return parseAudioUrlExpiryMs(track?.rawAudioUrl || track?.audioUrl);
}

function isBrowserOffline(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  } catch {
    return false;
  }
}

export async function cacheFetch<T>(options: CacheFetchOptions<T>): Promise<T> {
  const key = buildClientCacheKey(options.endpoint, options.params || {});
  const ttlMs = Math.max(1000, options.ttlMs);
  const staleTtlMs = Math.max(ttlMs, options.staleTtlMs ?? ttlMs * 2);
  const tags = Array.from(new Set(options.tags || [options.endpoint.toLowerCase()]));
  const offline = isBrowserOffline();

  const fetchAndStore = async (): Promise<T> => {
    const fresh = await options.fetcher();
    const ok = options.shouldCache ? options.shouldCache(fresh) : true;
    if (ok) {
      const now = Date.now();
      const audioExpiresAt = options.checkAudioExpiry ? extractClientAudioExpiry(fresh) : undefined;
      writeStoredEntry({
        key,
        value: fresh,
        createdAt: now,
        expiresAt: now + ttlMs,
        staleUntil: now + staleTtlMs,
        tags,
        endpoint: options.endpoint,
        audioExpiresAt,
      });
    }
    return fresh;
  };

  if (!options.forceFresh || offline) {
    const cached = readStoredEntry<T>(key);
    if (cached) {
      const now = Date.now();
      const audioExp = options.checkAudioExpiry
        ? cached.audioExpiresAt ?? extractClientAudioExpiry(cached.value)
        : undefined;
      const expiryOk =
        !options.checkAudioExpiry || audioExp === undefined || isAudioExpiryValid(audioExp, now);

      if (offline && expiryOk) {
        clientStats.hits++;
        touchAccess(key);
        devLog('Offline hit', { key });
        return cached.value;
      }

      if (!expiryOk) {
        devLog('Expiry guard miss on client', { key });
        const idx = readIndex();
        deleteFromWebStorage(key, idx);
        writeIndex(idx);
      } else if (now <= cached.expiresAt) {
        clientStats.hits++;
        touchAccess(key);
        devLog('Fresh hit', { key });
        return cached.value;
      } else if (now <= cached.staleUntil) {
        clientStats.staleHits++;
        touchAccess(key);
        devLog('Stale hit -> SWR revalidating', { key });
        void clientSingleflight
          .run(`swr:${key}`, fetchAndStore)
          .then((fresh) => {
            try {
              options.onRevalidate?.(fresh);
            } catch {
              // Ignore caller callback errors
            }
          })
          .catch(() => undefined);
        return cached.value;
      } else if (offline) {
        // Offline with stale-beyond-window data: better than hard failure
        clientStats.hits++;
        return cached.value;
      }
    }
  }

  clientStats.misses++;
  const sfKey = options.forceFresh ? `fresh:${key}` : key;
  const sf = await clientSingleflight.do(sfKey, fetchAndStore);
  devLog(sf.coalesced ? 'Coalesced miss' : 'Network miss', { key });
  return sf.value;
}

export function invalidateClientCacheByTags(tags: string[]): number {
  const selectors = tags.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (selectors.length === 0) return 0;

  let removed = 0;
  for (const [key, entry] of memStore.entries()) {
    if (selectors.some((sel) => matchesTagPattern(entry.tags, sel) || key.includes(sel.replace(/:\*$/, '')))) {
      memStore.delete(key);
      removed++;
    }
  }

  const index = readIndex();
  const keys = Object.keys(index);
  for (const key of keys) {
    const rec = index[key];
    if (
      selectors.some(
        (sel) =>
          matchesTagPattern(rec?.tags || [], sel) ||
          key.toLowerCase().includes(sel.replace(/:\*$/, ''))
      )
    ) {
      deleteFromWebStorage(key, index);
      removed++;
    }
  }
  writeIndex(index);

  // Sweep sessionStorage / localStorage fallback keys matching tm_cache_v1:* prefixes cleanly
  for (const kind of ['session', 'local'] as const) {
    const store = getStorage(kind);
    if (!store) continue;
    try {
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (!k || !k.startsWith(KEY_PREFIX) || k === INDEX_KEY) continue;
        if (selectors.some((sel) => sel === '*' || k.toLowerCase().includes(sel.replace(/:\*$/, '')))) {
          store.removeItem(k);
        }
      }
    } catch {
      // Ignore storage iteration failures
    }
  }

  clientStats.invalidations += removed;
  devLog(`Invalidated ${removed} entries`, { tags: selectors });
  return removed;
}

export function clearClientCacheEntry(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined | null> = {}
): void {
  const key = buildClientCacheKey(endpoint, params);
  const index = readIndex();
  deleteFromWebStorage(key, index);
  writeIndex(index);
}

export function getClientCacheStats() {
  const index = readIndex();
  return {
    ...clientStats,
    memoryEntries: memStore.size,
    persistedEntries: Object.keys(index).length,
    singleflight: clientSingleflight.getStats(),
  };
}

let listenersAttached = false;
function ensureInvalidationListeners(): void {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  window.addEventListener('travel-moods-feedback-updated', () => {
    invalidateClientCacheByTags(['recommendations:*', 'taste:*']);
  });

  window.addEventListener('travel-moods-onboarding-updated', () => {
    invalidateClientCacheByTags([
      'recommendations:*',
      'taste:*',
      'catalog:artists:*',
      'catalog:albums:*',
      'tracks:*',
    ]);
  });
}

ensureInvalidationListeners();
