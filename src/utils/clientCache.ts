// src/utils/clientCache.ts
// Client L3/L3+/L4/L5/L6/L8 cache wrapper:
// - L3: In-memory fast RAM map (`memStore`)
// - L3+: Async IndexedDB (`travel-moods-cache-v1`, 500MB+ budget, no 100KB/50-entry cap) with localStorage fallback
// - L4: Stale-While-Revalidate with silent background refresh callback (`onRevalidate`)
// - L5: Client Singleflight request coalescing
// - L6: Audio URL `Expires` timestamp guard (60s margin)
// - L8: Tag-based invalidation on feedback / onboarding / resolve error events

import { Capacitor } from '@capacitor/core';
import {
  isAudioExpiryValid,
  matchesTagPattern,
  normalizeParamsString,
  parseAudioUrlExpiryMs,
} from '../../lib/cache';
import { Singleflight } from '../../lib/singleflight';
import {
  estimateUtf8Bytes,
  idbDelete,
  idbDeleteWhere,
  idbGet,
  idbGetAllRecent,
  idbGetStats,
  idbSet,
  idbTouch,
  isIndexedDbAvailable,
} from './idbStorage';

const KEY_PREFIX = 'tm_cache_v1:';
const INDEX_KEY = 'tm_cache_v1:__index__';
const MAX_LEGACY_ENTRIES = 50;
const MAX_LEGACY_ENTRY_BYTES = 100 * 1024; // Fallback cap only when IndexedDB is unavailable

let lastKnownIdbStats = {
  available: isIndexedDbAvailable(),
  count: 0,
  totalBytes: 0,
};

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

export interface ServerCacheHeaderSample {
  endpoint: string;
  xCache: string;
  xCacheStatus: string;
  singleflight: string;
  cacheControl: string;
  at: number;
}

const recentServerHeaders: ServerCacheHeaderSample[] = [];

function isNativeAppRuntime(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function devLog(message: string, detail?: Record<string, unknown>): void {
  try {
    const dev = Boolean((import.meta as any)?.env?.DEV);
    if (dev || isNativeAppRuntime()) {
      console.info(`[TM-Cache] ${message}`, detail ? JSON.stringify(detail) : '');
    }
  } catch {
    // Ignore outside Vite/browser runtime
  }
}

export function recordServerCacheHeaders(endpoint: string, res: Response | null | undefined): void {
  if (!res || !res.headers) return;
  try {
    const xCache = res.headers.get('X-Cache') || '';
    const xCacheStatus = res.headers.get('X-Cache-Status') || '';
    const singleflight = res.headers.get('X-Cache-Singleflight') || '';
    const cacheControl = res.headers.get('Cache-Control') || '';
    if (!xCache && !xCacheStatus && !singleflight) return;
    recentServerHeaders.unshift({
      endpoint,
      xCache: xCache || 'UNKNOWN',
      xCacheStatus: xCacheStatus || 'UNKNOWN',
      singleflight,
      cacheControl,
      at: Date.now(),
    });
    if (recentServerHeaders.length > 12) recentServerHeaders.length = 12;
    devLog(`Server ${endpoint}`, { xCache, xCacheStatus, singleflight, cacheControl });
  } catch {
    // Ignore header inspection errors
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
  if (keys.length + reserveSlots <= MAX_LEGACY_ENTRIES) return;
  keys.sort((a, b) => (index[a]?.lastAccessedAt || 0) - (index[b]?.lastAccessedAt || 0));
  const toRemoveCount = keys.length + reserveSlots - MAX_LEGACY_ENTRIES;
  for (let i = 0; i < toRemoveCount; i++) {
    const k = keys[i];
    deleteFromWebStorage(k, index);
    clientStats.evictions++;
  }
}

function byteSizeUtf8(text: string): number {
  return estimateUtf8Bytes(text);
}

async function readStoredEntryAsync<T>(key: string): Promise<ClientCacheEntry<T> | null> {
  const mem = memStore.get(key) as ClientCacheEntry<T> | undefined;
  if (mem) return mem;

  // Primary L3+: IndexedDB (500MB+ async persistent storage, holds >100KB artist/album payloads)
  if (isIndexedDbAvailable()) {
    try {
      const idbRec = await idbGet<T>(key);
      if (idbRec) {
        const entry: ClientCacheEntry<T> = {
          key: idbRec.key,
          value: idbRec.value,
          createdAt: idbRec.createdAt,
          expiresAt: idbRec.expiresAt,
          staleUntil: idbRec.staleUntil,
          tags: idbRec.tags || [],
          endpoint: idbRec.endpoint || 'generic',
          audioExpiresAt: idbRec.audioExpiresAt,
        };
        memStore.set(key, entry);
        return entry;
      }
    } catch {
      // Fall through cleanly to web storage fallback
    }
  }

  for (const kind of ['session', 'local'] as const) {
    const store = getStorage(kind);
    if (!store) continue;
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as ClientCacheEntry<T>;
      if (parsed && parsed.key === key && 'value' in parsed) {
        memStore.set(key, parsed);
        // Upgrade legacy localStorage entry into IndexedDB asynchronously
        if (isIndexedDbAvailable()) {
          const now = Date.now();
          void idbSet({
            ...parsed,
            size: byteSizeUtf8(raw),
            lastAccessedAt: now,
          });
        }
        return parsed;
      }
    } catch {
      store.removeItem(key);
    }
  }
  return null;
}

async function writeStoredEntryAsync<T>(entry: ClientCacheEntry<T>): Promise<void> {
  memStore.set(entry.key, entry);
  const now = Date.now();
  const serialized = JSON.stringify(entry);
  const sizeBytes = byteSizeUtf8(serialized);

  // Store every valid payload in IndexedDB (even >100KB artist profiles & 50-track albums)
  if (isIndexedDbAvailable()) {
    const ok = await idbSet({
      key: entry.key,
      value: entry.value,
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
      staleUntil: entry.staleUntil,
      tags: entry.tags,
      endpoint: entry.endpoint,
      audioExpiresAt: entry.audioExpiresAt,
      size: sizeBytes,
      lastAccessedAt: now,
    });
    if (ok) {
      lastKnownIdbStats = {
        available: true,
        count: Math.max(lastKnownIdbStats.count, memStore.size),
        totalBytes: lastKnownIdbStats.totalBytes + sizeBytes,
      };
      return;
    }
  }

  // Fallback when IndexedDB is unavailable/blocked
  if (sizeBytes > MAX_LEGACY_ENTRY_BYTES) {
    clientStats.skippedOversize++;
    devLog(`Skipped fallback localStorage (>100KB: ${(sizeBytes / 1024).toFixed(1)}KB)`, {
      key: entry.key,
    });
    return;
  }

  try {
    getStorage('session')?.setItem(entry.key, serialized);
  } catch {
    // SessionStorage full; localStorage fallback continues
  }

  const ls = getStorage('local');
  if (!ls) return;

  const index = readIndex();
  evictLruIfNeeded(entry.key, index, 1);

  try {
    ls.setItem(entry.key, serialized);
  } catch {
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
    lastAccessedAt: now,
    expiresAt: entry.expiresAt,
    staleUntil: entry.staleUntil,
    sizeBytes,
    tags: entry.tags,
    endpoint: entry.endpoint,
  };
  writeIndex(index);
}

function touchAccess(key: string): void {
  if (isIndexedDbAvailable()) {
    void idbTouch(key);
    return;
  }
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

export function getCachedClientEntrySync<T>(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined | null> = {},
  checkAudioExpiry = false
): T | null {
  const key = buildClientCacheKey(endpoint, params);
  const cached = memStore.get(key) as ClientCacheEntry<T> | undefined;
  if (!cached) return null;
  const now = Date.now();
  const offline = isBrowserOffline();
  if (!offline && now > cached.staleUntil) {
    return null;
  }
  if (checkAudioExpiry) {
    const audioExp = cached.audioExpiresAt ?? extractClientAudioExpiry(cached.value);
    if (!isAudioExpiryValid(audioExp, now)) {
      return null;
    }
  }
  return cached.value;
}

export function seedClientCacheEntry<T>(options: {
  endpoint: string;
  params?: Record<string, string | number | boolean | undefined | null>;
  value: T;
  ttlMs: number;
  staleTtlMs?: number;
  tags?: string[];
  checkAudioExpiry?: boolean;
}): void {
  const key = buildClientCacheKey(options.endpoint, options.params || {});
  const now = Date.now();
  const ttlMs = Math.max(1000, options.ttlMs);
  const staleTtlMs = Math.max(ttlMs, options.staleTtlMs ?? ttlMs * 2);
  const tags = Array.from(new Set(options.tags || [options.endpoint.toLowerCase()]));
  const audioExpiresAt = options.checkAudioExpiry ? extractClientAudioExpiry(options.value) : undefined;
  const entry: ClientCacheEntry<T> = {
    key,
    value: options.value,
    createdAt: now,
    expiresAt: now + ttlMs,
    staleUntil: now + staleTtlMs,
    tags,
    endpoint: options.endpoint,
    audioExpiresAt,
  };
  memStore.set(key, entry);
  void writeStoredEntryAsync(entry);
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
      await writeStoredEntryAsync({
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
    const cached = await readStoredEntryAsync<T>(key);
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
        memStore.delete(key);
        void idbDelete(key);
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

  if (isIndexedDbAvailable()) {
    void idbDeleteWhere((rec) =>
      selectors.some(
        (sel) =>
          matchesTagPattern(rec.tags || [], sel) ||
          rec.key.toLowerCase().includes(sel.replace(/:\*$/, ''))
      )
    );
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
  if (isIndexedDbAvailable()) {
    void idbDelete(key);
  }
  const index = readIndex();
  deleteFromWebStorage(key, index);
  writeIndex(index);
}

export function getClientCacheStats() {
  const index = readIndex();
  if (isIndexedDbAvailable()) {
    void idbGetStats().then((st) => {
      lastKnownIdbStats = st;
    });
  }
  return {
    ...clientStats,
    memoryEntries: memStore.size,
    persistedEntries: isIndexedDbAvailable()
      ? Math.max(lastKnownIdbStats.count, Object.keys(index).length)
      : Object.keys(index).length,
    maxEntries: isIndexedDbAvailable() ? 5000 : MAX_LEGACY_ENTRIES,
    indexedDbAvailable: lastKnownIdbStats.available,
    indexedDbBytes: lastKnownIdbStats.totalBytes,
    singleflight: clientSingleflight.getStats(),
    lastServerSample: recentServerHeaders[0] || null,
    recentServerSamples: recentServerHeaders.slice(0, 6),
  };
}

let idbHydrated = false;
export async function hydrateClientCacheFromIdb(): Promise<number> {
  if (idbHydrated || !isIndexedDbAvailable()) return 0;
  idbHydrated = true;
  try {
    const records = await idbGetAllRecent<unknown>(60);
    let loaded = 0;
    for (const rec of records) {
      if (!rec?.key || !rec.key.startsWith(KEY_PREFIX)) continue;
      if (!memStore.has(rec.key)) {
        memStore.set(rec.key, {
          key: rec.key,
          value: rec.value,
          createdAt: rec.createdAt,
          expiresAt: rec.expiresAt,
          staleUntil: rec.staleUntil,
          tags: rec.tags || [],
          endpoint: rec.endpoint || 'generic',
          audioExpiresAt: rec.audioExpiresAt,
        });
        loaded++;
      }
    }
    const stats = await idbGetStats();
    lastKnownIdbStats = stats;
    return loaded;
  } catch {
    return 0;
  }
}

export interface CacheVerifyStepResult {
  layer: string;
  passed: boolean;
  detail: string;
}

export interface CacheVerifyReport {
  passedCount: number;
  totalCount: number;
  ranAt: number;
  results: CacheVerifyStepResult[];
}

export async function runApkCacheSelfTest(
  resolveUrl: (path: string) => string
): Promise<CacheVerifyReport> {
  const results: CacheVerifyStepResult[] = [];
  const tag = 'apkdiag';

  // 1. Server L1/L2/L7/L9 check against live Cloudflare edge
  try {
    const tUrl = resolveUrl('/api/music/tracks?tag=trending&language=hindi&limit=12');
    const warmRes = await fetch(tUrl, { cache: 'no-store' });
    recordServerCacheHeaders('diag-tracks', warmRes);
    const warmStatus = warmRes.headers.get('X-Cache-Status') || warmRes.headers.get('X-Cache') || 'NONE';

    const sUrl = resolveUrl('/api/music/search?q=arijit&limit=4&page=1');
    const s1 = await fetch(sUrl, { cache: 'no-store' });
    recordServerCacheHeaders('diag-search-1', s1);
    const s2 = await fetch(sUrl, { cache: 'no-store' });
    recordServerCacheHeaders('diag-search-2', s2);
    const s2Cache = s2.headers.get('X-Cache') || '';
    const s2Status = s2.headers.get('X-Cache-Status') || '';
    const s2Cc = s2.headers.get('Cache-Control') || '';
    const edgeOk = s1.ok && s2.ok && (s2Cache === 'HIT' || warmStatus.includes('HIT'));
    results.push({
      layer: 'L1/L2/L7/L9 Edge Hit + Adaptive TTL',
      passed: edgeOk,
      detail: `tracks=${warmStatus}, search2=${s2Status || s2Cache} (${s2Cc || 'ok'})`,
    });
  } catch (err: any) {
    results.push({
      layer: 'L1/L2/L7/L9 Edge Hit + Adaptive TTL',
      passed: false,
      detail: err?.message || 'Edge probe failed',
    });
  }

  // 2. Client L3+ IndexedDB Cache Hit + Large Payload Support (>100KB)
  try {
    const diagId = `apk-${Date.now()}`;
    let fetchCalls = 0;
    const t0 = performance.now();
    await cacheFetch({
      endpoint: 'search',
      params: { q: `${tag}-${diagId}`, limit: 1 },
      ttlMs: 60000,
      tags: ['search', `search:${tag}`],
      fetcher: async () => {
        fetchCalls++;
        return { ok: true, id: diagId };
      },
    });
    const tHit0 = performance.now();
    const second = await cacheFetch<{ ok: boolean; id: string }>({
      endpoint: 'search',
      params: { q: `${tag}-${diagId}`, limit: 1 },
      ttlMs: 60000,
      tags: ['search', `search:${tag}`],
      fetcher: async () => {
        fetchCalls++;
        return { ok: false, id: 'unexpected' };
      },
    });
    const hitMs = Math.max(0, performance.now() - tHit0).toFixed(2);
    // Test storing >100KB payload (large artist/album catalog) in IndexedDB without memory cache
    await cacheFetch({
      endpoint: 'catalog',
      params: { q: `big-${diagId}` },
      ttlMs: 60000,
      tags: [`search:${tag}`],
      fetcher: async () => ({ big: 'x'.repeat(120 * 1024), marker: diagId }),
    });
    const bigKey = buildClientCacheKey('catalog', { q: `big-${diagId}` });
    const bigInIdb = isIndexedDbAvailable() ? await idbGet<{ marker?: string }>(bigKey) : null;
    const idbStatsNow = await idbGetStats();
    const l3Ok =
      fetchCalls === 1 &&
      second.id === diagId &&
      (!isIndexedDbAvailable() || bigInIdb?.value?.marker === diagId);
    results.push({
      layer: 'L3+ IndexedDB (>100KB Support)',
      passed: l3Ok,
      detail: `fetches=${fetchCalls} (hit=${hitMs}ms, init=${Math.round(performance.now() - t0)}ms, idbEntries=${idbStatsNow.count}, idbKB=${Math.round(idbStatsNow.totalBytes / 1024)})`,
    });
    invalidateClientCacheByTags([`search:${tag}`]);
  } catch (err: any) {
    results.push({
      layer: 'L3+ IndexedDB (>100KB Support)',
      passed: false,
      detail: err?.message || 'L3+ test failed',
    });
  }

  // 3. L4 Stale-While-Revalidate (SWR)
  try {
    const swrKey = buildClientCacheKey('catalog', { q: 'apk-swr-check' });
    const now = Date.now();
    await writeStoredEntryAsync({
      key: swrKey,
      value: { ver: 'stale' },
      createdAt: now - 5000,
      expiresAt: now - 1000,
      staleUntil: now + 60000,
      tags: ['catalog'],
      endpoint: 'catalog',
    });
    let revalidatedVer = '';
    const immediate = await cacheFetch<{ ver: string }>({
      endpoint: 'catalog',
      params: { q: 'apk-swr-check' },
      ttlMs: 60000,
      onRevalidate: (fresh) => {
        revalidatedVer = fresh.ver;
      },
      fetcher: async () => ({ ver: 'fresh' }),
    });
    await new Promise((r) => setTimeout(r, 40));
    clearClientCacheEntry('catalog', { q: 'apk-swr-check' });
    const swrOk = immediate.ver === 'stale' && revalidatedVer === 'fresh';
    results.push({
      layer: 'L4 SWR Background Revalidate',
      passed: swrOk,
      detail: `immediate=${immediate.ver}, revalidated=${revalidatedVer || 'none'}`,
    });
  } catch (err: any) {
    results.push({
      layer: 'L4 SWR Background Revalidate',
      passed: false,
      detail: err?.message || 'SWR test failed',
    });
  }

  // 4. L5 Singleflight (5 parallel calls -> 1 fetch)
  try {
    const qKey = `apk-sf-${Date.now()}`;
    let count = 0;
    await Promise.all(
      Array.from({ length: 5 }, () =>
        cacheFetch({
          endpoint: 'search',
          params: { q: qKey },
          ttlMs: 60000,
          fetcher: async () => {
            count++;
            await new Promise((r) => setTimeout(r, 25));
            return { ok: true };
          },
        })
      )
    );
    clearClientCacheEntry('search', { q: qKey });
    results.push({
      layer: 'L5 Singleflight Coalescing (5x)',
      passed: count === 1,
      detail: `5 parallel calls -> ${count} upstream execution`,
    });
  } catch (err: any) {
    results.push({
      layer: 'L5 Singleflight Coalescing (5x)',
      passed: false,
      detail: err?.message || 'Singleflight failed',
    });
  }

  // 5. L6 Resolve Smart Expiry Guard
  try {
    const expSoon = Math.floor(Date.now() / 1000) + 15;
    const expKey = buildClientCacheKey('resolve', { id: 'ApkExpCheck' });
    await writeStoredEntryAsync({
      key: expKey,
      value: { id: 'ApkExpCheck', rawAudioUrl: `https://cdn.example/s.mp4?Expires=${expSoon}` },
      createdAt: Date.now(),
      expiresAt: Date.now() + 300000,
      staleUntil: Date.now() + 600000,
      tags: ['resolve'],
      endpoint: 'resolve',
      audioExpiresAt: expSoon * 1000,
    });
    let reFetched = false;
    const res = await cacheFetch<{ id: string; rawAudioUrl: string }>({
      endpoint: 'resolve',
      params: { id: 'ApkExpCheck' },
      ttlMs: 300000,
      checkAudioExpiry: true,
      fetcher: async () => {
        reFetched = true;
        return { id: 'ApkExpCheck', rawAudioUrl: 'https://cdn.example/fresh.mp4' };
      },
    });
    clearClientCacheEntry('resolve', { id: 'ApkExpCheck' });
    const l6Ok = reFetched && res.rawAudioUrl.endsWith('fresh.mp4');
    results.push({
      layer: 'L6 Resolve Expiry Guard (<60s)',
      passed: l6Ok,
      detail: l6Ok ? 'Rejected <60s URL & re-resolved fresh' : 'Expiry guard did not trigger',
    });
  } catch (err: any) {
    results.push({
      layer: 'L6 Resolve Expiry Guard (<60s)',
      passed: false,
      detail: err?.message || 'Expiry guard failed',
    });
  }

  // 6. L8 Tag Invalidation Event (feedback updated)
  try {
    let recoFetches = 0;
    await cacheFetch({
      endpoint: 'recommendations',
      params: { langs: 'apk-diag' },
      ttlMs: 60000,
      tags: ['recommendations:personalized', 'taste:personalized'],
      fetcher: async () => [{ id: 'v1' }],
    });
    window.dispatchEvent(new CustomEvent('travel-moods-feedback-updated'));
    await cacheFetch({
      endpoint: 'recommendations',
      params: { langs: 'apk-diag' },
      ttlMs: 60000,
      tags: ['recommendations:personalized', 'taste:personalized'],
      fetcher: async () => {
        recoFetches++;
        return [{ id: 'v2' }];
      },
    });
    clearClientCacheEntry('recommendations', { langs: 'apk-diag' });
    results.push({
      layer: 'L8 Event Tag Invalidation',
      passed: recoFetches === 1,
      detail: recoFetches === 1 ? 'feedback event purged recommendation cache' : 'Not purged',
    });
  } catch (err: any) {
    results.push({
      layer: 'L8 Event Tag Invalidation',
      passed: false,
      detail: err?.message || 'Invalidation failed',
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const report: CacheVerifyReport = {
    passedCount,
    totalCount: results.length,
    ranAt: Date.now(),
    results,
  };
  console.info(
    `[TM-Cache-Verify] ${passedCount}/${results.length} passed`,
    JSON.stringify(results)
  );
  return report;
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
if (typeof window !== 'undefined') {
  void hydrateClientCacheFromIdb();
}
