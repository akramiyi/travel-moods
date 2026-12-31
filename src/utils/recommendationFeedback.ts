import { Track } from '../types';
import {
  RECO_CHANNELS,
  applyBoundedBanditReward,
  classifyPlaybackOutcome,
  computeTransitionMomentumBoost,
  decayBanditArm,
  getDurationBucket,
  getYearBucket,
  inferTrackMoodShared,
  sampleChannelWeights,
  selectWithMmrAndClusters,
  type BanditArmState,
  type ChannelBanditMap,
  type PlaybackOutcomeKind,
  type RecoChannel,
} from '../../lib/recoMath';

export const SKIP_COUNT_KEY = 'user_skip_count_by_artist';
export const LIKE_COUNT_KEY = 'user_like_count_by_artist';
const RECENT_TRACKS_KEY = 'travel_moods_recent_tracks';
const FEEDBACK_VERSION_KEY = 'tm_reco_feedback_version';
const BANDIT_STORAGE_KEY = 'tm_reco_bandit_v1';
const TRACK_AFFINITY_KEY = 'tm_track_affinity_v1';
const MOOD_AFFINITY_KEY = 'tm_mood_affinity_v1';
const MOOD_TRANSITIONS_KEY = 'tm_mood_transitions_v1';
const RECENT_MOODS_KEY = 'tm_recent_moods_v1';

const MAX_TRACK_AFFINITY_ENTRIES = 250;
const MAX_MOOD_TRANSITION_ENTRIES = 64;
const MAX_RECENT_MOODS = 30;
const AFFINITY_HALF_LIFE_MS = 21 * 24 * 60 * 60 * 1000;

export interface TrackAffinityEntry {
  score: number;
  repeats: number;
  quickSkips: number;
  completes: number;
  updatedAt: number;
}

export interface MoodAffinityEntry {
  score: number;
  updatedAt: number;
}

export interface MoodTransitionEntry {
  score: number;
  updatedAt: number;
}

export interface PlaybackOutcomeInput {
  track: Track;
  listenedSec: number;
  durationSec: number;
  naturalEnd?: boolean;
  sessionKey?: string;
}

const sessionRepeatCounts = new Map<string, number>();
let lastRecordedPlayKey = '';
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

function emitFeedbackUpdated(shouldBump = true): void {
  if (shouldBump) {
    bumpFeedbackVersion();
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('travel-moods-feedback-updated'));
    }
  } catch {
    // Ignore
  }
}

function incrementArtistCount(
  storageKey: string,
  track?: Track,
  delta = 1,
  notify = true
): void {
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
      count: Number((decayedPrev + delta).toFixed(4)),
      updatedAt: now,
    };
  }
  safeWriteJson(storageKey, next);
  if (notify) {
    emitFeedbackUpdated(true);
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
  return reRankRecommendations(upcoming, {
    preserveOrderBias: 0.012,
    mmrLambda: 0.76,
    deterministic: true,
  });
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
  const updated = [{ id, title }, ...filtered].slice(0, 25);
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

// ============================================================================
// Phase 1 + Phase 2: Granular Telemetry, Decayed Beta Bandit, Affinity,
// Transition Momentum, and Live Sub-Millisecond Client MMR Overlay
// ============================================================================

const BASELINE_CHANNEL_WEIGHTS: Record<RecoChannel, number> = sampleChannelWeights(
  undefined,
  () => 0.5,
  0
);

function isValidRecoChannel(value: unknown): value is RecoChannel {
  return value === 'A' || value === 'B' || value === 'C' || value === 'D' || value === 'E' || value === 'F';
}

function clampScalar(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function computeScalarDecay(score: number, updatedAt: number, now = Date.now()): number {
  if (!Number.isFinite(score) || score === 0) return 0;
  const ageMs = Math.max(0, now - (Number(updatedAt) || now));
  return Number((score * Math.exp(-ageMs / AFFINITY_HALF_LIFE_MS)).toFixed(4));
}

function pruneMapByUpdatedAt<T extends { updatedAt: number }>(
  map: Record<string, T>,
  maxEntries: number
): Record<string, T> {
  const entries = Object.entries(map);
  if (entries.length <= maxEntries) return map;
  entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
  const kept: Record<string, T> = {};
  for (const [k, v] of entries.slice(0, maxEntries)) {
    kept[k] = v;
  }
  return kept;
}

function resolveTrackAffinityKey(track: Track): string {
  const id = String(track.track_id || track.id || '').trim();
  if (id && id !== 'placeholder') return id;
  const titleKey = normalizeArtistFeedbackKey(track.title || '');
  const artistKey = splitTrackArtistKeys(track.artist || '')[0] || normalizeArtistFeedbackKey(track.artist || '');
  return titleKey ? `${titleKey}::${artistKey}` : '';
}

function resolveTrackMoodKey(track: Track): string {
  return inferTrackMoodShared(
    track.title || '',
    track.artist || '',
    track.album || '',
    track.sourceMood
  ).toLowerCase();
}

function normalizeBaseTitleForMmr(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(lofi|lo-fi|reverb|slowed|remix|acoustic|unplugged|live|version|remastered)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTrackDurationSec(raw?: string | number): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (s.includes(':')) {
    const parts = s.split(':').map((p) => Number(p.trim()));
    if (parts.length === 2 && parts.every(Number.isFinite)) {
      return parts[0] * 60 + parts[1];
    }
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : 0;
}

export function getChannelBanditState(now = Date.now()): Partial<ChannelBanditMap> {
  const raw = safeReadJson<Record<string, Partial<BanditArmState>>>(BANDIT_STORAGE_KEY, {});
  const out: Partial<ChannelBanditMap> = {};
  for (const ch of RECO_CHANNELS) {
    if (raw && raw[ch]) {
      out[ch] = decayBanditArm(ch, raw[ch], now);
    }
  }
  return out;
}

function readDecayedScalarMap<T extends { score: number; updatedAt: number }>(
  storageKey: string,
  now = Date.now()
): Record<string, number> {
  const raw = safeReadJson<Record<string, T>>(storageKey, {});
  const out: Record<string, number> = {};
  for (const [k, entry] of Object.entries(raw || {})) {
    if (!entry || typeof entry !== 'object') continue;
    const val = computeScalarDecay(entry.score, entry.updatedAt, now);
    if (Math.abs(val) > 0.005) {
      out[k] = val;
    }
  }
  return out;
}

export function getRecentMoodsList(): string[] {
  const raw = safeReadJson<string[]>(RECENT_MOODS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .map((m) => String(m || '').trim().toLowerCase())
    .filter(Boolean)
    .slice(0, MAX_RECENT_MOODS);
}

function updateStoredTrackAffinity(
  trackKey: string,
  deltaScore: number,
  counters: { complete?: boolean; quickSkip?: boolean; repeat?: boolean },
  now = Date.now()
): void {
  if (!trackKey) return;
  const raw = safeReadJson<Record<string, TrackAffinityEntry>>(TRACK_AFFINITY_KEY, {});
  const next: Record<string, TrackAffinityEntry> = typeof raw === 'object' && raw ? { ...raw } : {};
  const existing = next[trackKey];
  const prevScore = existing ? computeScalarDecay(existing.score, existing.updatedAt, now) : 0;
  next[trackKey] = {
    score: Number(clampScalar(prevScore + deltaScore, -3.0, 6.0).toFixed(4)),
    repeats: (existing?.repeats || 0) + (counters.repeat ? 1 : 0),
    quickSkips: (existing?.quickSkips || 0) + (counters.quickSkip ? 1 : 0),
    completes: (existing?.completes || 0) + (counters.complete ? 1 : 0),
    updatedAt: now,
  };
  safeWriteJson(TRACK_AFFINITY_KEY, pruneMapByUpdatedAt(next, MAX_TRACK_AFFINITY_ENTRIES));
}

function updateStoredMoodAffinity(mood: string, deltaScore: number, now = Date.now()): void {
  if (!mood) return;
  const raw = safeReadJson<Record<string, MoodAffinityEntry>>(MOOD_AFFINITY_KEY, {});
  const next: Record<string, MoodAffinityEntry> = typeof raw === 'object' && raw ? { ...raw } : {};
  const existing = next[mood];
  const prevScore = existing ? computeScalarDecay(existing.score, existing.updatedAt, now) : 0;
  next[mood] = {
    score: Number(clampScalar(prevScore + deltaScore, -2.5, 4.0).toFixed(4)),
    updatedAt: now,
  };
  safeWriteJson(MOOD_AFFINITY_KEY, pruneMapByUpdatedAt(next, 24));
}

function updateMoodTransitionAndRecent(
  curMood: string,
  outcome: PlaybackOutcomeKind,
  boundedReward: number,
  now = Date.now()
): void {
  if (!curMood) return;
  const recent = getRecentMoodsList();
  const prevMood = recent[0];

  if (prevMood) {
    const edgeKey = `${prevMood}>${curMood}`;
    const rawEdges = safeReadJson<Record<string, MoodTransitionEntry>>(MOOD_TRANSITIONS_KEY, {});
    const nextEdges: Record<string, MoodTransitionEntry> =
      typeof rawEdges === 'object' && rawEdges ? { ...rawEdges } : {};
    const existingEdge = nextEdges[edgeKey];
    const prevWeight = existingEdge
      ? computeScalarDecay(existingEdge.score, existingEdge.updatedAt, now)
      : 0;
    const edgeDelta =
      outcome === 'complete' || outcome === 'engaged'
        ? (boundedReward - 0.4) * 0.65
        : outcome === 'quick_skip'
        ? -0.22
        : 0;
    if (edgeDelta !== 0) {
      nextEdges[edgeKey] = {
        score: Number(clampScalar(prevWeight + edgeDelta, -1.5, 3.5).toFixed(4)),
        updatedAt: now,
      };
      safeWriteJson(
        MOOD_TRANSITIONS_KEY,
        pruneMapByUpdatedAt(nextEdges, MAX_MOOD_TRANSITION_ENTRIES)
      );
    }
  }

  // Only advance the session mood anchor when the user stayed past quick-skip threshold
  if (outcome === 'complete' || outcome === 'engaged') {
    const updatedRecent = [curMood, ...recent].slice(0, MAX_RECENT_MOODS);
    safeWriteJson(RECENT_MOODS_KEY, updatedRecent);
  }
}

export function recordPlaybackOutcome(
  input: PlaybackOutcomeInput
): { outcome: PlaybackOutcomeKind; completionRatio: number; boundedReward: number } | null {
  const track = input?.track;
  if (!track || track.id === 'placeholder') return null;

  const trackKey = resolveTrackAffinityKey(track);
  if (!trackKey) return null;

  if (input.sessionKey) {
    if (input.sessionKey === lastRecordedPlayKey) return null;
    lastRecordedPlayKey = input.sessionKey;
  }

  const now = Date.now();
  const classification = classifyPlaybackOutcome({
    listenedSec: input.listenedSec,
    durationSec: input.durationSec,
    naturalEnd: input.naturalEnd,
  });
  const { outcome, boundedReward } = classification;
  const curMood = resolveTrackMoodKey(track);

  const prevRepeats = sessionRepeatCounts.get(trackKey) || 0;
  let isRepeat = false;
  if (outcome === 'complete' || outcome === 'engaged') {
    isRepeat = prevRepeats >= 1;
    sessionRepeatCounts.set(trackKey, prevRepeats + 1);
  }

  // Track affinity update with bounded repeat bonus
  const repeatBonus = isRepeat ? Math.min(0.45, prevRepeats * 0.15) : 0;
  let trackDelta = 0;
  if (outcome === 'complete') trackDelta = 0.65 + repeatBonus;
  else if (outcome === 'engaged') trackDelta = 0.25 + repeatBonus * 0.5;
  else if (outcome === 'partial_skip') trackDelta = -0.15;
  else trackDelta = -0.65;

  updateStoredTrackAffinity(
    trackKey,
    trackDelta,
    {
      complete: outcome === 'complete',
      quickSkip: outcome === 'quick_skip',
      repeat: isRepeat,
    },
    now
  );

  // Mood affinity update (centered around 0.45 neutral completion)
  updateStoredMoodAffinity(curMood, (boundedReward - 0.45) * 0.8, now);

  // Session transition momentum + newest-first mood history
  updateMoodTransitionAndRecent(curMood, outcome, boundedReward, now);

  // Attributed Bandit arm update only when sourceChannel is known
  if (isValidRecoChannel(track.sourceChannel)) {
    const bandit = getChannelBanditState(now);
    const weight = isRepeat ? Math.min(1.5, 1.0 + prevRepeats * 0.15) : 1.0;
    bandit[track.sourceChannel] = applyBoundedBanditReward(
      track.sourceChannel,
      bandit[track.sourceChannel],
      boundedReward,
      weight,
      now
    );
    safeWriteJson(BANDIT_STORAGE_KEY, bandit);
  }

  // Sync artist skip/like maps cleanly on strong signals without duplicate events
  if (outcome === 'quick_skip') {
    incrementArtistCount(SKIP_COUNT_KEY, track, 1, false);
  } else if (outcome === 'complete' && isRepeat) {
    incrementArtistCount(LIKE_COUNT_KEY, track, 0.5, false);
  }

  emitFeedbackUpdated(true);
  return classification;
}

export function recordExplicitLikeFeedback(track: Track | undefined, added: boolean): void {
  if (!track || track.id === 'placeholder') return;
  const trackKey = resolveTrackAffinityKey(track);
  const now = Date.now();
  const mood = resolveTrackMoodKey(track);

  if (added) {
    updateStoredTrackAffinity(trackKey, 1.2, { complete: true }, now);
    updateStoredMoodAffinity(mood, 0.55, now);
    if (isValidRecoChannel(track.sourceChannel)) {
      const bandit = getChannelBanditState(now);
      bandit[track.sourceChannel] = applyBoundedBanditReward(
        track.sourceChannel,
        bandit[track.sourceChannel],
        1.0,
        1.0,
        now
      );
      safeWriteJson(BANDIT_STORAGE_KEY, bandit);
    }
    incrementArtistCount(LIKE_COUNT_KEY, track, 1, false);
  } else {
    updateStoredTrackAffinity(trackKey, -0.8, { quickSkip: true }, now);
    updateStoredMoodAffinity(mood, -0.25, now);
  }

  emitFeedbackUpdated(true);
}

function topDecayedEntries(map: Record<string, number>, maxEntries: number): Record<string, number> {
  const sorted = Object.entries(map)
    .filter(([, v]) => Number.isFinite(v) && Math.abs(v) > 0.005)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, maxEntries);
  const out: Record<string, number> = {};
  for (const [k, v] of sorted) {
    out[k] = Number(v.toFixed(3));
  }
  return out;
}

export function getBanditAndAffinityPayload(now = Date.now()): {
  channelBandit: Partial<ChannelBanditMap>;
  trackAffinityById: Record<string, number>;
  moodAffinityByName: Record<string, number>;
  moodTransitions: Record<string, number>;
  recentMoods: string[];
} {
  return {
    channelBandit: getChannelBanditState(now),
    trackAffinityById: topDecayedEntries(
      readDecayedScalarMap<TrackAffinityEntry>(TRACK_AFFINITY_KEY, now),
      40
    ),
    moodAffinityByName: topDecayedEntries(
      readDecayedScalarMap<MoodAffinityEntry>(MOOD_AFFINITY_KEY, now),
      15
    ),
    moodTransitions: topDecayedEntries(
      readDecayedScalarMap<MoodTransitionEntry>(MOOD_TRANSITIONS_KEY, now),
      20
    ),
    recentMoods: getRecentMoodsList().slice(0, 12),
  };
}

function getDeterministicChannelWeights(
  channelBandit: Partial<ChannelBanditMap>,
  now = Date.now()
): Record<RecoChannel, number> {
  const raw = {} as Record<RecoChannel, number>;
  let total = 0;
  for (const ch of RECO_CHANNELS) {
    const arm = decayBanditArm(ch, channelBandit[ch], now);
    const mean = clampScalar(arm.alpha / Math.max(0.2, arm.alpha + arm.beta), 0.04, 0.85);
    raw[ch] = mean;
    total += mean;
  }
  const factor = total > 0 ? 1.08 / total : 1;
  const normalized = {} as Record<RecoChannel, number>;
  for (const ch of RECO_CHANNELS) {
    normalized[ch] = Number((raw[ch] * factor).toFixed(4));
  }
  return normalized;
}

export interface ClientReRankOptions {
  anchorMood?: string;
  anchorLanguage?: string;
  limit?: number;
  mmrLambda?: number;
  preserveOrderBias?: number;
  deterministic?: boolean;
}

/**
 * Sub-millisecond client-side re-ranking overlay for D1/IndexedDB snapshots
 * and upcoming queue ordering using Bandit weights, track/mood affinity,
 * session transition momentum, artist feedback, and Multi-Cluster MMR.
 */
export function reRankRecommendations(
  tracks: Track[],
  opts?: ClientReRankOptions
): Track[] {
  if (!Array.isArray(tracks) || tracks.length <= 1) return tracks;

  const now = Date.now();
  const channelBandit = getChannelBanditState(now);
  const channelWeights =
    opts?.deterministic === false
      ? sampleChannelWeights(channelBandit, Math.random, now)
      : getDeterministicChannelWeights(channelBandit, now);

  const { likeCountsByArtist, skipCountsByArtist } = getArtistFeedbackMaps();
  const trackAffinity = readDecayedScalarMap<TrackAffinityEntry>(TRACK_AFFINITY_KEY, now);
  const moodAffinity = readDecayedScalarMap<MoodAffinityEntry>(MOOD_AFFINITY_KEY, now);
  const moodTransitions = readDecayedScalarMap<MoodTransitionEntry>(MOOD_TRANSITIONS_KEY, now);
  const storedRecentMoods = getRecentMoodsList();
  const normalizedAnchorMood = String(opts?.anchorMood || '').trim().toLowerCase();
  const recentMoods = normalizedAnchorMood
    ? [normalizedAnchorMood, ...storedRecentMoods]
    : storedRecentMoods;
  const orderBiasStep = opts?.preserveOrderBias ?? 0.008;

  const candidates = tracks.map((trk, idx) => {
    const trackKey = resolveTrackAffinityKey(trk);
    const mood = resolveTrackMoodKey(trk);
    const artistScore = scoreTrackWithFeedback(trk, likeCountsByArtist, skipCountsByArtist);
    const tAff = clampScalar(Number(trackAffinity[trackKey] || 0) * 0.35, -1.1, 1.5);
    const mAff = clampScalar(Number(moodAffinity[mood] || 0) * 0.28, -0.7, 1.0);
    const transBoost = computeTransitionMomentumBoost(recentMoods, mood, moodTransitions);
    const banditDelta = isValidRecoChannel(trk.sourceChannel)
      ? (channelWeights[trk.sourceChannel] - BASELINE_CHANNEL_WEIGHTS[trk.sourceChannel]) * 1.6
      : 0;
    const anchorMoodBoost = normalizedAnchorMood && mood === normalizedAnchorMood ? 0.12 : 0;
    const baseScore =
      artistScore + tAff + mAff + transBoost + banditDelta + anchorMoodBoost - idx * orderBiasStep;

    const primaryArtist =
      splitTrackArtistKeys(trk.artist || '')[0] ||
      normalizeArtistFeedbackKey(trk.artist || '') ||
      'unknown';
    const albumKey = normalizeArtistFeedbackKey(trk.album || '') || 'single';
    const language = String(trk.language || opts?.anchorLanguage || 'hindi').trim().toLowerCase();

    return {
      item: trk,
      baseScore,
      clusterKey: `${language}::${mood}`,
      features: {
        baseTitle: normalizeBaseTitleForMmr(trk.title || ''),
        primaryArtist,
        albumKey,
        language,
        mood,
        yearBucket: getYearBucket(trk.year),
        durBucket: getDurationBucket(parseTrackDurationSec(trk.duration)),
      },
    };
  });

  return selectWithMmrAndClusters(candidates, opts?.limit ?? tracks.length, {
    mmrLambda: opts?.mmrLambda ?? 0.72,
    enforceUniqueAlbum: true,
  });
}
