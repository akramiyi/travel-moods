import { Track } from '../types';

export const SKIP_COUNT_KEY = 'user_skip_count_by_artist';
export const LIKE_COUNT_KEY = 'user_like_count_by_artist';
const RECENT_TRACKS_KEY = 'travel_moods_recent_tracks';
const FEEDBACK_VERSION_KEY = 'tm_reco_feedback_version';
const CACHE_KEY_PREFIX = 'tm_reco_cache_';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DECAY_HALF_SCALE_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const GENERIC_ARTISTS = new Set(['unknown artist', 'various artists', 'unknown', 'na', '']);

export interface FeedbackEntry {
  count: number;
  updatedAt: number;
}

type StoredFeedbackMap = Record<string, number | FeedbackEntry>;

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
  return Array.from(new Set(keys)).slice(0, 4);
}

export function computeDecayedWeight(raw: number | FeedbackEntry | undefined, now = Date.now()): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  }
  if (raw && typeof raw === 'object') {
    const count = Number(raw.count || 0) || 0;
    const updatedAt = Number(raw.updatedAt || now) || now;
    const daysSince = Math.max(0, (now - updatedAt) / MS_PER_DAY);
    return Number((count * Math.exp(-daysSince / DECAY_HALF_SCALE_DAYS)).toFixed(4));
  }
  return 0;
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
  const now = Date.now();
  const raw = safeReadJson<StoredFeedbackMap>(storageKey, {});
  const next: StoredFeedbackMap = typeof raw === 'object' && raw ? { ...raw } : {};

  for (const k of keys) {
    const existing = next[k];
    const decayedPrev = computeDecayedWeight(existing, now);
    next[k] = {
      count: Number((decayedPrev + 1).toFixed(4)),
      updatedAt: now,
    };
  }
  safeWriteJson(storageKey, next);
  bumpFeedbackVersion();
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('travel-moods-feedback-updated'));
    }
  } catch {
    // Ignore
  }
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
  const now = Date.now();
  const rawLike = safeReadJson<StoredFeedbackMap>(LIKE_COUNT_KEY, {});
  const rawSkip = safeReadJson<StoredFeedbackMap>(SKIP_COUNT_KEY, {});

  const likeCountsByArtist: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawLike || {})) {
    const w = computeDecayedWeight(v, now);
    if (w > 0.001) likeCountsByArtist[k] = w;
  }

  const skipCountsByArtist: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawSkip || {})) {
    const w = computeDecayedWeight(v, now);
    if (w > 0.001) skipCountsByArtist[k] = w;
  }

  return { likeCountsByArtist, skipCountsByArtist };
}

export function scoreTrackWithFeedback(
  track: Track,
  likeCountsByArtist: Record<string, number>,
  skipCountsByArtist: Record<string, number>
): number {
  const keys = splitTrackArtistKeys(track.artist || '');
  let maxLike = 0;
  let maxSkip = 0;
  for (const k of keys) {
    const lw = Number(likeCountsByArtist[k] || 0) || 0;
    const sw = Number(skipCountsByArtist[k] || 0) || 0;
    if (lw > maxLike) maxLike = lw;
    if (sw > maxSkip) maxSkip = sw;
  }
  return maxLike * 0.1 - maxSkip * 0.2;
}

export function reRankPendingTracks(upcoming: Track[]): Track[] {
  if (!Array.isArray(upcoming) || upcoming.length <= 1) return upcoming;
  const { likeCountsByArtist, skipCountsByArtist } = getArtistFeedbackMaps();

  const scored = upcoming.map((trk, originalIdx) => ({
    track: trk,
    primaryArtist: splitTrackArtistKeys(trk.artist || '')[0] || 'unknown',
    score: scoreTrackWithFeedback(trk, likeCountsByArtist, skipCountsByArtist) - originalIdx * 0.005,
  }));

  scored.sort((a, b) => b.score - a.score);

  // Preserve max-2 consecutive artist limit while applying live re-rank
  const out: Track[] = [];
  const deferred: typeof scored = [];
  for (const item of scored) {
    const len = out.length;
    if (
      len >= 2 &&
      (splitTrackArtistKeys(out[len - 1].artist)[0] || 'unknown') === item.primaryArtist &&
      (splitTrackArtistKeys(out[len - 2].artist)[0] || 'unknown') === item.primaryArtist
    ) {
      deferred.push(item);
    } else {
      out.push(item.track);
    }
  }
  for (const item of deferred) {
    out.push(item.track);
  }
  return out;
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
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('travel-moods-feedback-updated'));
    }
  } catch {
    // Ignore
  }
}

export function getRecentHistory(): { recentIds: string[]; recentTitles: string[] } {
  const list = safeReadJson<RecentEntry[]>(RECENT_TRACKS_KEY, []);
  const safe = Array.isArray(list) ? list.slice(0, 10) : [];
  return {
    recentIds: safe.map((x) => x?.id).filter(Boolean) as string[],
    recentTitles: safe.map((x) => x?.title).filter(Boolean) as string[],
  };
}

export function getLikedArtistsFromLibrary(): string[] {
  const artists = new Set<string>();
  const followed = safeReadJson<Array<{ name?: string }>>('travel_moods_liked_artists', []);
  if (Array.isArray(followed)) {
    for (const a of followed) {
      if (a?.name) artists.add(normalizeArtistFeedbackKey(a.name));
    }
  }
  const liked = safeReadJson<Track[]>('travel_moods_liked_songs', []);
  if (Array.isArray(liked)) {
    for (const t of liked.slice(0, 20)) {
      for (const k of splitTrackArtistKeys(t?.artist || '')) {
        artists.add(k);
      }
    }
  }
  return Array.from(artists).filter(Boolean).slice(0, 12);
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

export function clearRecommendationCache(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_KEY_PREFIX)) {
        localStorage.removeItem(k);
      }
    }
    bumpFeedbackVersion();
  } catch {
    // Ignore
  }
}

export function getUserTasteFromStorage(): {
  followedArtists: string[];
  preferredLanguages: string[];
  preferredMoods: string[];
} {
  const followedRaw = safeReadJson<Array<{ id?: string; name?: string }>>(
    'tm_followed_artists',
    safeReadJson<Array<{ id?: string; name?: string }>>('travel_moods_liked_artists', [])
  );
  const followedArtists = Array.from(
    new Set(
      (Array.isArray(followedRaw) ? followedRaw : [])
        .map((a) => normalizeArtistFeedbackKey(a?.name || ''))
        .filter(Boolean)
    )
  ).slice(0, 20);

  const langsRaw = safeReadJson<string[]>('tm_preferred_languages', ['hindi', 'english']);
  const preferredLanguages = Array.from(
    new Set(
      (Array.isArray(langsRaw) && langsRaw.length > 0 ? langsRaw : ['hindi', 'english'])
        .map((l) => String(l || '').trim().toLowerCase())
        .filter(Boolean)
    )
  ).slice(0, 10);

  const moodsRaw = safeReadJson<string[]>('tm_preferred_moods', []);
  const preferredMoods = Array.from(
    new Set(
      (Array.isArray(moodsRaw) ? moodsRaw : [])
        .map((m) => String(m || '').trim().toLowerCase())
        .filter(Boolean)
    )
  ).slice(0, 10);

  return { followedArtists, preferredLanguages, preferredMoods };
}

export function setCachedRecommendations(trackId: string, tracks: Track[]): void {
  const cleanId = (trackId || '').trim();
  if (!cleanId || !Array.isArray(tracks) || tracks.length === 0) return;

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
