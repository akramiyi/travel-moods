import { Track } from '../types';

export const SKIP_COUNT_KEY = 'user_skip_count_by_artist';
export const LIKE_COUNT_KEY = 'user_like_count_by_artist';
const RECENT_TRACKS_KEY = 'travel_moods_recent_tracks';
const FEEDBACK_VERSION_KEY = 'tm_reco_feedback_version';
const CACHE_KEY_PREFIX = 'tm_reco_cache_';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const GENERIC_ARTISTS = new Set(['unknown artist', 'various artists', 'unknown', 'na', '']);

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeArtistFeedbackKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitTrackArtistKeys(artist: string): string[] {
  const keys = (artist || '')
    .split(/[,&/]/)
    .map((p) => normalizeArtistFeedbackKey(p))
    .filter((k) => k.length >= 2 && !GENERIC_ARTISTS.has(k));
  return Array.from(new Set(keys)).slice(0, 3);
}

function getFeedbackVersion(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    return Number(localStorage.getItem(FEEDBACK_VERSION_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

function bumpFeedbackVersion(): number {
  const next = getFeedbackVersion() + 1;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FEEDBACK_VERSION_KEY, String(next));
    }
  } catch {
    // Ignore
  }
  return next;
}

function incrementArtistCount(storageKey: string, track?: Track): void {
  if (!track?.artist) return;
  const keys = splitTrackArtistKeys(track.artist);
  if (keys.length === 0) return;
  const map = safeReadJson<Record<string, number>>(storageKey, {});
  const current = typeof map === 'object' && map ? { ...map } : {};
  for (const k of keys) {
    current[k] = (Number(current[k] || 0) || 0) + 1;
  }
  safeWriteJson(storageKey, current);
  bumpFeedbackVersion();
}

export function recordArtistSkip(track?: Track): void {
  incrementArtistCount(SKIP_COUNT_KEY, track);
}

export function recordArtistLike(track?: Track): void {
  incrementArtistCount(LIKE_COUNT_KEY, track);
}

export function getArtistFeedbackMaps(): {
  likeCountsByArtist: Record<string, number>;
  skipCountsByArtist: Record<string, number>;
} {
  const likeRaw = safeReadJson<Record<string, number>>(LIKE_COUNT_KEY, {});
  const skipRaw = safeReadJson<Record<string, number>>(SKIP_COUNT_KEY, {});
  return {
    likeCountsByArtist: typeof likeRaw === 'object' && likeRaw ? likeRaw : {},
    skipCountsByArtist: typeof skipRaw === 'object' && skipRaw ? skipRaw : {},
  };
}

interface RecentEntry {
  id: string;
  title: string;
}

export function recordRecentPlayback(track?: Track): void {
  if (!track || track.id === 'placeholder') return;
  const id = String(track.track_id || track.id || '').trim();
  const title = String(track.title || '').trim();
  if (!id && !title) return;

  const list = safeReadJson<RecentEntry[]>(RECENT_TRACKS_KEY, []);
  const filtered = (Array.isArray(list) ? list : []).filter(
    (x) => x && x.id !== id && x.title?.toLowerCase() !== title.toLowerCase()
  );
  const updated = [{ id, title }, ...filtered].slice(0, 10);
  safeWriteJson(RECENT_TRACKS_KEY, updated);
}

export function getRecentHistory(): { recentIds: string[]; recentTitles: string[] } {
  const list = safeReadJson<RecentEntry[]>(RECENT_TRACKS_KEY, []);
  const safe = Array.isArray(list) ? list.slice(0, 10) : [];
  return {
    recentIds: safe.map((x) => x?.id).filter(Boolean) as string[],
    recentTitles: safe.map((x) => x?.title).filter(Boolean) as string[],
  };
}

export function getLikedGenresFromLibrary(): string[] {
  const liked = safeReadJson<Track[]>('travel_moods_liked_songs', []);
  if (!Array.isArray(liked) || liked.length === 0) return [];

  const counts = new Map<string, number>();
  const bump = (label: string) => {
    const clean = label.trim().toLowerCase();
    if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
  };

  for (const t of liked.slice(0, 25)) {
    if (t?.language) bump(t.language);
    const txt = `${t?.title || ''} ${t?.artist || ''} ${t?.album || ''}`.toLowerCase();
    if (/\b(kesariya|tum|pyar|ishq|dil|mohabbat|apna|raabta|satranga|tujh|rab|kalank|love)\b/.test(txt)) {
      bump('romantic');
    }
    if (/\b(channa|mereya|judai|bewafa|tanhai|dard|aansu|sad|hamdard)\b/.test(txt)) {
      bump('sad');
    }
    if (/\b(kun|faya|sufi|qalandar|maula|noor|mangal)\b/.test(txt)) {
      bump('soulful');
    }
    if (/\b(ilahi|roobaroo|safar|rahi|drive|highway|travel)\b/.test(txt)) {
      bump('road trip');
    }
    if (/\b(party|nach|dance|dj|club|patola|badtameez)\b/.test(txt)) {
      bump('party');
    }
    if (/\b(faded|spectre|darkside|ignite|alone|walker|edm|electronic)\b/.test(txt)) {
      bump('electronic');
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k]) => k);
}

interface CachedRecoRecord {
  tracks: Track[];
  cachedAt: number;
  feedbackVersion: number;
}

function getRecoCacheKey(trackId: string): string {
  return `${CACHE_KEY_PREFIX}${encodeURIComponent(trackId.trim())}`;
}

export function getCachedRecommendations(trackId: string): Track[] | null {
  const cleanId = (trackId || '').trim();
  if (!cleanId) return null;

  const key = getRecoCacheKey(cleanId);
  const record = safeReadJson<CachedRecoRecord | null>(key, null);
  if (!record || !Array.isArray(record.tracks) || record.tracks.length === 0) {
    return null;
  }

  const expired = Date.now() - Number(record.cachedAt || 0) > CACHE_TTL_MS;
  const feedbackChanged = Number(record.feedbackVersion ?? -1) !== getFeedbackVersion();
  if (expired || feedbackChanged) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    return null;
  }

  return record.tracks;
}

export function setCachedRecommendations(trackId: string, tracks: Track[]): void {
  const cleanId = (trackId || '').trim();
  if (!cleanId || !Array.isArray(tracks) || tracks.length === 0) return;

  // Sweep expired recommendation cache keys to keep localStorage bounded
  try {
    if (typeof localStorage !== 'undefined') {
      const now = Date.now();
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_KEY_PREFIX)) {
          const item = safeReadJson<CachedRecoRecord | null>(k, null);
          if (!item || now - Number(item.cachedAt || 0) > CACHE_TTL_MS) {
            localStorage.removeItem(k);
          }
        }
      }
    }
  } catch {
    // Ignore
  }

  safeWriteJson(getRecoCacheKey(cleanId), {
    tracks,
    cachedAt: Date.now(),
    feedbackVersion: getFeedbackVersion(),
  } satisfies CachedRecoRecord);
}
