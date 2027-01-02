import type { Track } from '../types';
import {
  downloadTrackOfflineNative,
  getOfflineTracksNative,
  isNativeQueueAvailable,
  readCachedOfflineTracks,
  resolveApiUrl,
} from './capacitorAudio';
import { seedClientCacheEntry } from './clientCache';
import { fetchWithResilience } from './networkManager';

export const MAX_BULK_OFFLINE_TRACKS = 50;
const RESOLVE_BATCH_SIZE = 8;

export interface BulkOfflineProgressState {
  active: boolean;
  paused: boolean;
  label: string;
  total: number;
  completed: number;
  skipped: number;
  failed: number;
  currentTitle: string;
  errorMsg: string | null;
}

const initialQueueState: BulkOfflineProgressState = {
  active: false,
  paused: false,
  label: '',
  total: 0,
  completed: 0,
  skipped: 0,
  failed: 0,
  currentTitle: '',
  errorMsg: null,
};

let queueState: BulkOfflineProgressState = { ...initialQueueState };
let cancelRequested = false;
let pauseRequested = false;
let runningPromise: Promise<void> | null = null;
const listeners = new Set<(s: BulkOfflineProgressState) => void>();

function notifyListeners() {
  const snapshot = { ...queueState };
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getBulkOfflineQueueState(): BulkOfflineProgressState {
  return { ...queueState };
}

export function subscribeBulkOfflineQueue(
  cb: (s: BulkOfflineProgressState) => void
): () => void {
  listeners.add(cb);
  cb(getBulkOfflineQueueState());
  return () => listeners.delete(cb);
}

export function pauseBulkOfflineQueue(): void {
  if (!queueState.active) return;
  pauseRequested = true;
  queueState = { ...queueState, paused: true };
  notifyListeners();
}

export function resumeBulkOfflineQueue(): void {
  if (!queueState.active) return;
  pauseRequested = false;
  queueState = { ...queueState, paused: false };
  notifyListeners();
}

export function cancelBulkOfflineQueue(): void {
  cancelRequested = true;
  pauseRequested = false;
  if (!queueState.active) return;
  queueState = {
    ...queueState,
    active: false,
    paused: false,
    currentTitle: 'Cancelled',
  };
  notifyListeners();
}

function getTrackStableId(tr: Track): string {
  return String(tr.track_id || (tr.id !== 'placeholder' ? tr.id : '') || '').trim();
}

function parseDurationSec(raw?: string): number {
  if (!raw || raw === '0:00') return -1;
  const parts = raw.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return -1;
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  return -1;
}

/**
 * Resolves playable audio URLs for up to N tracks in API batches of 8 (/api/music/resolve?ids=...)
 * cutting Worker invocations & JioSaavn subrequests by up to 8x.
 */
export async function resolveTracksAudioBatch(tracks: Track[]): Promise<Map<string, Track>> {
  const resolvedMap = new Map<string, Track>();
  const unresolved: Track[] = [];

  for (const t of tracks) {
    if (!t || t.id === 'placeholder') continue;
    const tid = getTrackStableId(t);
    if (!tid) continue;
    if (t.rawAudioUrl && !t.rawAudioUrl.startsWith('/api/')) {
      resolvedMap.set(tid, t);
    } else if (/^(?:xali|custom|itunes|jam)-/i.test(tid) && (t.stream_url || t.audioUrl)) {
      resolvedMap.set(tid, t);
    } else {
      unresolved.push(t);
    }
  }

  for (let i = 0; i < unresolved.length; i += RESOLVE_BATCH_SIZE) {
    if (cancelRequested) break;
    const chunk = unresolved.slice(i, i + RESOLVE_BATCH_SIZE);
    const ids = chunk.map((t) => getTrackStableId(t)).filter(Boolean);
    if (ids.length === 0) continue;
    try {
      const res = await fetchWithResilience(
        resolveApiUrl(`/api/music/resolve?ids=${encodeURIComponent(ids.join(','))}`),
        undefined,
        { timeoutMs: 9000, retries: 1, trackLatency: false }
      );
      if (res.ok) {
        const data = await res.json();
        const map = (data?.tracks || {}) as Record<string, Track | null>;
        for (const [sid, tr] of Object.entries(map)) {
          if (tr && (tr.rawAudioUrl || tr.audioUrl)) {
            resolvedMap.set(sid, tr);
            seedClientCacheEntry<Track | null>({
              endpoint: 'resolve',
              params: { id: sid },
              value: tr,
              ttlMs: 5 * 60 * 1000,
              staleTtlMs: 5 * 60 * 1000,
              tags: ['resolve', `resolve:${sid}`],
              checkAudioExpiry: true,
            });
          }
        }
      }
    } catch {
      // Skip transient batch failure; remaining tracks fall back individually if available
    }
  }

  return resolvedMap;
}

/**
 * Generates a lightweight ~5-15KB .m3u playlist file playable in VLC/Kodi.
 * Resolves temporary CDN stream links in batches of 8 with zero server audio proxy traffic.
 */
export async function exportPlaylistM3uFile(
  playlistName: string,
  tracks: Track[],
  username?: string
): Promise<{ ok: boolean; count: number; resolvedCount: number }> {
  const capped = (tracks || []).filter((t) => t && t.id !== 'placeholder').slice(0, MAX_BULK_OFFLINE_TRACKS);
  if (capped.length === 0) return { ok: false, count: 0, resolvedCount: 0 };

  const resolvedMap = await resolveTracksAudioBatch(capped);
  const lines: string[] = [
    '#EXTM3U',
    `#PLAYLIST:${playlistName.replace(/[\r\n]+/g, ' ').trim()}`,
    `# Exported from Travel Moods${username ? ` (@${username.replace(/^@/, '')})` : ''}`,
    '# NOTE: Temporary stream links typically expire in 1-3 hours. Open promptly in VLC/Kodi.',
  ];

  let resolvedCount = 0;
  for (const t of capped) {
    const tid = getTrackStableId(t);
    const enriched = resolvedMap.get(tid) || t;
    const rawUrl = enriched.rawAudioUrl || enriched.stream_url || enriched.audioUrl || '';
    const dur = parseDurationSec(t.duration);
    const cleanArtist = (t.artist || 'Unknown Artist').replace(/[\r\n]+/g, ' ').trim();
    const cleanTitle = (t.title || 'Track').replace(/[\r\n]+/g, ' ').trim();
    const finalUrl = rawUrl
      ? resolveApiUrl(rawUrl)
      : resolveApiUrl(`/music?song=${encodeURIComponent(tid || t.id)}`);
    if (rawUrl) resolvedCount += 1;
    lines.push(`#EXTINF:${dur},${cleanArtist} - ${cleanTitle}`);
    lines.push(finalUrl);
  }

  const content = `${lines.join('\n')}\n`;
  const slug =
    playlistName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'playlist';
  const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `${slug}-travel-moods.m3u`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
  return { ok: true, count: capped.length, resolvedCount };
}

/**
 * APK-only sequential OfflineAudioStore bulk download queue:
 * - Caps at 50 tracks per tap
 * - Skips tracks already stored offline
 * - Batch-resolves stream URLs in chunks of 8
 * - Downloads strictly 1-by-1 natively via OfflineAudioStore (direct CDN, 0 Cloudflare stream proxy)
 */
export async function startBulkOfflineDownload(
  label: string,
  rawTracks: Track[]
): Promise<{ started: boolean; reason?: string; cappedFrom?: number; alreadySaved?: number }> {
  if (!isNativeQueueAvailable()) {
    return { started: false, reason: 'Offline bulk download is available in the Travel Moods Android APK.' };
  }
  if (runningPromise && queueState.active) {
    return { started: false, reason: 'An offline download queue is already in progress.' };
  }

  const valid = (rawTracks || []).filter((t) => Boolean(t && t.id !== 'placeholder' && getTrackStableId(t)));
  if (valid.length === 0) {
    return { started: false, reason: 'No downloadable tracks in this list.' };
  }

  const cappedFrom = valid.length > MAX_BULK_OFFLINE_TRACKS ? valid.length : undefined;
  const candidateSlice = valid.slice(0, MAX_BULK_OFFLINE_TRACKS);

  const existingList = await getOfflineTracksNative().catch(() => readCachedOfflineTracks());
  const existingIds = new Set<string>();
  for (const item of existingList) {
    if (item.trackId) existingIds.add(item.trackId);
    if (item.id) existingIds.add(item.id);
  }

  const pending: Track[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const tr of candidateSlice) {
    const tid = getTrackStableId(tr);
    if (!tid || seen.has(tid)) continue;
    seen.add(tid);
    if (existingIds.has(tid)) {
      skipped += 1;
      continue;
    }
    pending.push(tr);
  }

  if (pending.length === 0) {
    return { started: false, alreadySaved: skipped, reason: 'All songs are already saved offline!' };
  }

  cancelRequested = false;
  pauseRequested = false;
  queueState = {
    active: true,
    paused: false,
    label,
    total: pending.length,
    completed: 0,
    skipped,
    failed: 0,
    currentTitle: 'Preparing batch URLs…',
    errorMsg: null,
  };
  notifyListeners();

  runningPromise = (async () => {
    try {
      const resolvedMap = await resolveTracksAudioBatch(pending);

      for (const tr of pending) {
        if (cancelRequested) break;
        while (pauseRequested && !cancelRequested) {
          await new Promise((r) => setTimeout(r, 350));
        }
        if (cancelRequested) break;

        const tid = getTrackStableId(tr);
        queueState = { ...queueState, currentTitle: tr.title };
        notifyListeners();

        let sourceTrack = resolvedMap.get(tid) || tr;
        let dlUrl = sourceTrack.rawAudioUrl || sourceTrack.stream_url || '';
        if (!dlUrl && sourceTrack.audioUrl && !sourceTrack.audioUrl.includes('/api/music/stream')) {
          dlUrl = sourceTrack.audioUrl;
        }
        if (!dlUrl) {
          try {
            const singleRes = await fetchWithResilience(
              resolveApiUrl(`/api/music/resolve?id=${encodeURIComponent(tid)}`),
              undefined,
              { timeoutMs: 8000, retries: 1, trackLatency: false }
            );
            if (singleRes.ok) {
              const singleData = await singleRes.json();
              const resolvedTr = singleData?.track as Track | undefined;
              if (resolvedTr) {
                sourceTrack = resolvedTr;
                dlUrl = resolvedTr.rawAudioUrl || resolvedTr.stream_url || resolvedTr.audioUrl || '';
              }
            }
          } catch {
            // Count as failed below
          }
        }

        if (!dlUrl) {
          queueState = { ...queueState, failed: queueState.failed + 1 };
          notifyListeners();
          continue;
        }

        try {
          await downloadTrackOfflineNative({
            trackId: tid,
            url: dlUrl,
            title: tr.title,
            artist: tr.artist,
            album: tr.album,
            artworkUrl: tr.coverUrl,
            duration: tr.duration,
          });
          queueState = { ...queueState, completed: queueState.completed + 1 };
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('travel-moods-offline-updated'));
          }
        } catch {
          queueState = { ...queueState, failed: queueState.failed + 1 };
        }
        notifyListeners();
      }
    } finally {
      queueState = {
        ...queueState,
        active: false,
        paused: false,
        currentTitle: cancelRequested
          ? 'Cancelled'
          : `Done: ${queueState.completed}/${queueState.total} saved`,
      };
      notifyListeners();
      runningPromise = null;
    }
  })();

  return { started: true, cappedFrom, alreadySaved: skipped };
}
