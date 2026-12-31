// api/music/recommendationEngine.ts
// Hybrid 6-channel (5 core + Discovery) Spotify-style recommendation engine v2:
// time-decayed feedback, context-aware time-of-day mood, collab boost, discovery channel,
// stronger duration/variant/album-diversity filtering, and round-robin interleaving.

import {
  decodeHtml,
  formatSec,
  upgradeImage,
  searchSongsDirect,
  getSuggestionsDirect,
  searchPlaylistsDirect,
  getPlaylistByIdDirect,
  fetchJioSaavnSongDetailsDirect,
} from '../_lib/jiosaavnDirect.js';
import { logEdgeError } from '../../lib/validation.js';
import {
  type BanditArmState,
  type RecoChannel,
  buildDynamicRoundRobinSequence,
  clampNumber,
  computeTransitionMomentumBoost,
  getDurationBucket,
  getYearBucket,
  inferTrackMoodShared,
  sampleChannelWeights,
  selectWithMmrAndClusters,
} from '../../lib/recoMath.js';

export type RecommendationChannel = RecoChannel;

export interface RecommendationTrack {
  id: string;
  track_id: string;
  youtubeId: string;
  title: string;
  artist: string;
  album: string;
  year: string;
  duration: string;
  coverUrl: string;
  rawAudioUrl: string;
  stream_url: string;
  audioUrl: string;
  lyricsSnippet: string;
  playCount?: number;
  language?: string;
  sourceChannel?: RecommendationChannel;
  sourceMood?: string;
}

export interface FeedbackEntryInput {
  count: number;
  updatedAt: number;
}

export interface RecommendationRequestInput {
  trackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  language?: string;
  genre?: string;
  mood?: string;
  localHour?: number;
  recentIds?: string[];
  recentTitles?: string[];
  likeCountsByArtist?: Record<string, number | FeedbackEntryInput>;
  skipCountsByArtist?: Record<string, number | FeedbackEntryInput>;
  channelBandit?: Partial<Record<RecommendationChannel, Partial<BanditArmState>>>;
  trackAffinityById?: Record<string, number>;
  moodAffinityByName?: Record<string, number>;
  moodTransitions?: Record<string, number>;
  recentMoods?: string[];
  likedGenres?: string[];
  likedArtists?: string[];
  followedArtists?: string[];
  preferredLanguages?: string[];
  preferredMoods?: string[];
  strictArtist?: string;
  limit?: number;
}

export interface RecommendationResponsePayload {
  tracks: Array<Omit<RecommendationTrack, 'playCount'>>;
  meta: {
    channels: Record<RecommendationChannel, number>;
    channelWeights?: Record<RecommendationChannel, number>;
    language: string;
    year: string;
    mood: string;
    contextMood: string;
    filteredOutCount: number;
  };
}

const DEFAULT_CHANNEL_WEIGHTS: Record<RecommendationChannel, number> = {
  A: 0.4, // Same Artist
  B: 0.25, // Co-occurrence / Similar tracks
  C: 0.2, // Genre / Mood / Context Language
  D: 0.1, // Trending / Popular
  E: 0.05, // Metadata Similar (Year + Language)
  F: 0.08, // Discovery (Fresh / Underrated tracks)
};

const CHANNEL_ORDER: RecommendationChannel[] = ['A', 'B', 'C', 'D', 'E', 'F'];

const VARIANT_BLOCKLIST_RE =
  /(?:\b(?:remix|re[\s-]?mix|lofi|lo[\s-]?fi|slowed(?:\s*\+\s*reverb)?|reverb|unplugged|version|female[\s-]?version|male[\s-]?version|mashup|cover|instrumental|sped[\s-]?up|8d|dj[\s-]?mix|jhankar(?:\s*beats?)?|karaoke|tribute|ringtone|reprise|prelude|reply|vocals?\s*only|a\s*capella|acapella|piano\s*cover|flute\s*cover|dialog(?:ue)?|background\s*score|bgm|theme)\b|-\s*(?:female|male|reply)\s*$|\(\s*(?:female|male|reply)\s*\))/i;

const KIDS_NURSERY_RE =
  /(?:\b(?:nursery|rhymes?|looloo|chuchu|cocomelon|machli\s+jal|chidiya\s+rani|twinkle\s+twinkle|johny\s+johny|baa\s+baa|alphabet\s+song|balgeet|poems?\s+for\s+kids|kids\s+song|when\s+you\s+are\s+happy|body\s+parts|nani\s+teri\s+morni|lakdi\s+ki\s+kathi)\b)/i;

const DEVOTIONAL_NOISE_RE =
  /(?:\b(?:aarti|chalisa|mantra|stuti|stotra|bhajan|kirtan|mangal\s+murti|gauri\s+sut|gayatri|ganpati\s+bappa|hanuman\s+chalisa)\b)/i;

const SPAM_ARTIST_OR_TITLE_RE =
  /(?:\b(?:echo\s*verse|hitzone|lofi\s*zone|chillhop\s*sleep)\b|\|)/i;

const GENERIC_SPAM_TITLES = new Set(['latest', 'mouse', '2020 vision', 'songs', 'song', 'track']);

function isLowQualityRecoTrack(
  item: { title?: string; artist?: string; album?: string },
  allowDevotional: boolean
): boolean {
  const title = decodeHtml(item.title || '');
  const artist = decodeHtml(item.artist || '');
  const album = decodeHtml(item.album || '');
  const combined = `${title} ${artist} ${album}`;
  if (KIDS_NURSERY_RE.test(combined)) return true;
  if (SPAM_ARTIST_OR_TITLE_RE.test(title) || SPAM_ARTIST_OR_TITLE_RE.test(artist)) return true;
  const normTitle = title.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (GENERIC_SPAM_TITLES.has(normTitle)) return true;
  if (!allowDevotional && DEVOTIONAL_NOISE_RE.test(combined)) return true;
  return false;
}

const GENERIC_ARTIST_TOKENS = new Set([
  '',
  'unknown artist',
  'various artists',
  'unknown',
  'na',
]);

export function normalizeBaseTitle(title: string): string {
  return decodeHtml(title || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArtistKey(name: string): string {
  return decodeHtml(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtists(artist: string): string[] {
  return decodeHtml(artist || '')
    .split(/[,&/]/)
    .map((part) => normalizeArtistKey(part))
    .filter((key) => key.length >= 2 && !GENERIC_ARTIST_TOKENS.has(key));
}

export function getPrimaryArtistKey(artist: string): string {
  const parts = splitArtists(artist);
  return parts[0] || 'unknown';
}

export function parseDurationToSeconds(dur: unknown): number {
  if (typeof dur === 'number' && Number.isFinite(dur)) return dur;
  const s = String(dur || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s) || 0;
  const parts = s.split(':').map((p) => Number(p));
  if (parts.length === 2 && parts.every(Number.isFinite)) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function getContextMoodForHour(hourInput?: number): string {
  const hour =
    typeof hourInput === 'number' && Number.isFinite(hourInput) && hourInput >= 0 && hourInput <= 23
      ? Math.floor(hourInput)
      : new Date().getHours();

  if (hour >= 5 && hour < 12) return 'workout';
  if (hour >= 12 && hour < 17) return 'upbeat';
  if (hour >= 17 && hour < 22) return 'romantic';
  return 'soulful';
}

export function inferTrackMood(title: string, artist: string, album = '', explicitMood = ''): string {
  return inferTrackMoodShared(title, artist, album, explicitMood);
}

function isRealJioSaavnId(trackId: string): boolean {
  const id = trackId.trim();
  return Boolean(
    id &&
      id !== 'placeholder' &&
      !id.startsWith('xali-') &&
      !id.startsWith('jam-') &&
      !id.startsWith('jamendo-') &&
      !id.startsWith('ftu-') &&
      !id.startsWith('itunes-') &&
      !id.startsWith('custom-')
  );
}

interface HydratedSeedMeta {
  title: string;
  artist: string;
  singers: string[];
  collabArtists: string[];
  album: string;
  year: string;
  language: string;
}

async function hydrateSeedMetadata(
  trackId: string,
  fallbackTitle: string,
  fallbackArtist: string,
  fallbackAlbum: string,
  fallbackYear: string,
  fallbackLanguage: string
): Promise<HydratedSeedMeta> {
  const base: HydratedSeedMeta = {
    title: fallbackTitle,
    artist: fallbackArtist,
    singers: [],
    collabArtists: [],
    album: fallbackAlbum,
    year: fallbackYear,
    language: fallbackLanguage.toLowerCase(),
  };

  if (!isRealJioSaavnId(trackId)) return base;

  try {
    const data = await fetchJioSaavnSongDetailsDirect<any>(trackId, 3500);
    if (!data) return base;
    const item = Array.isArray(data?.songs) ? data.songs[0] : data?.[trackId];
    if (!item) return base;

    const mi = item.more_info || {};
    const artistList: any[] = Array.isArray(mi?.artistMap?.artists) ? mi.artistMap.artists : [];
    const singers = artistList
      .filter((a) => String(a?.role || '').toLowerCase() === 'singer' && a?.name)
      .map((a) => decodeHtml(a.name))
      .filter(Boolean);
    const featured = Array.isArray(mi?.artistMap?.featured_artists)
      ? mi.artistMap.featured_artists.map((a: any) => decodeHtml(a?.name)).filter(Boolean)
      : [];
    const primaryNames: string[] = Array.isArray(mi?.artistMap?.primary_artists)
      ? mi.artistMap.primary_artists.map((a: any) => decodeHtml(a?.name)).filter(Boolean)
      : [];

    const pickedTitle = decodeHtml(item?.title || item?.song || '') || base.title;
    const pickedArtist = primaryNames.join(', ') || singers.join(', ') || base.artist;
    const pickedLanguage = String(item?.language || mi?.language || base.language || 'hindi')
      .trim()
      .toLowerCase();
    const pickedYear = String(item?.year || mi?.year || base.year || '').trim();
    const pickedAlbum = decodeHtml(mi?.album || item?.album || '') || base.album;
    const collabSet = new Set<string>([...singers, ...featured, ...primaryNames]);

    return {
      title: pickedTitle,
      artist: pickedArtist,
      singers: singers.length > 0 ? singers : primaryNames,
      collabArtists: Array.from(collabSet),
      album: pickedAlbum,
      year: pickedYear,
      language: pickedLanguage || 'hindi',
    };
  } catch (err) {
    logEdgeError('recommendationEngine', 'hydrateSeedMetadata', err, { trackId });
    return base;
  }
}

interface CandidateRecord {
  track: RecommendationTrack;
  baseTitle: string;
  albumKey: string;
  primaryArtistKey: string;
  languageKey: string;
  inferredMood: string;
  yearBucket: string;
  durBucket: string;
  channels: Set<RecommendationChannel>;
  bestChannel: RecommendationChannel;
  bestChannelWeight: number;
  weightedScore: number;
  finalScore: number;
}

function resolveDecayedWeight(raw: number | FeedbackEntryInput | undefined, nowMs: number): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  if (raw && typeof raw === 'object') {
    const count = Number(raw.count || 0) || 0;
    const updatedAt = Number(raw.updatedAt || nowMs) || nowMs;
    const daysSince = Math.max(0, (nowMs - updatedAt) / (24 * 60 * 60 * 1000));
    return count * Math.exp(-daysSince / 30);
  }
  return 0;
}

function getFeedbackDelta(
  artist: string,
  likeCountsByArtist: Record<string, number>,
  skipCountsByArtist: Record<string, number>
): number {
  const keys = splitArtists(artist);
  if (keys.length === 0) return 0;

  let maxLike = 0;
  let maxSkip = 0;
  for (const key of keys) {
    const likes = Number(likeCountsByArtist[key] || 0) || 0;
    const skips = Number(skipCountsByArtist[key] || 0) || 0;
    if (likes > maxLike) maxLike = likes;
    if (skips > maxSkip) maxSkip = skips;
  }
  return maxLike * 0.1 - maxSkip * 0.2;
}

function mapRawPlaylistTrack(item: any): RecommendationTrack {
  const id = String(item?.id || item?.track_id || '');
  return {
    id,
    track_id: id,
    youtubeId: id,
    title: decodeHtml(item?.title || item?.song || 'Unknown Track'),
    artist: decodeHtml(item?.artist || item?.primary_artists || item?.subtitle || 'Unknown Artist'),
    album: decodeHtml(item?.album || 'Single'),
    year: item?.year ? String(item.year) : '',
    duration: typeof item?.duration === 'string' ? item.duration : formatSec(item?.duration),
    coverUrl: upgradeImage(item?.coverUrl || item?.image),
    rawAudioUrl: '',
    stream_url: '',
    audioUrl: '',
    lyricsSnippet: '',
    playCount: Number(item?.playCount || item?.play_count || 0) || 0,
    language: String(item?.language || '').toLowerCase(),
  };
}

export async function generateRecommendations(
  input: RecommendationRequestInput
): Promise<RecommendationResponsePayload> {
  const rawTrackId = (input.trackId || '').trim();
  const rawTitle = (input.title || '').trim();
  const rawArtist = (input.artist || '').trim();
  const strictArtist = decodeHtml(String(input.strictArtist || '')).trim();
  const limit = Math.min(Math.max(Number(input.limit) || 12, 1), 25);

  if (strictArtist) {
    const targetKey = normalizeArtistKey(strictArtist);
    const recentIdSet = new Set(
      (input.recentIds || []).map((id) => String(id || '').trim()).filter(Boolean)
    );
    if (rawTrackId) recentIdSet.add(rawTrackId);
    const recentTitleSet = new Set(
      (input.recentTitles || []).map((t) => normalizeBaseTitle(t)).filter(Boolean)
    );
    const curBase = normalizeBaseTitle(rawTitle);
    if (curBase) recentTitleSet.add(curBase);

    const pages = await Promise.all([1, 2, 3, 4].map((p) => searchSongsDirect(strictArtist, 25, p).catch(() => [])));
    const strictTracks: RecommendationTrack[] = [];
    const seenStrictIds = new Set<string>();
    const seenStrictTitles = new Set<string>();
    for (const item of pages.flat()) {
      if (!item?.id || !item?.title || seenStrictIds.has(item.id) || recentIdSet.has(item.id)) continue;
      if (/dhun|swaminarayan|calming cadence|\(irn\)|laundry|cubing|wedding crashers|autumn song|dreamy dynamics|atif siddiqi|aslams cat|atif aslam songs/i.test(`${item.title} ${item.artist}`)) {
        continue;
      }
      if (VARIANT_BLOCKLIST_RE.test(item.title)) continue;
      const arts = splitArtists(item.artist || '');
      if (!arts.some((a) => a === targetKey || a.includes(targetKey))) continue;
      const base = normalizeBaseTitle(item.title);
      if (!base || recentTitleSet.has(base) || seenStrictTitles.has(base)) continue;
      seenStrictIds.add(item.id);
      seenStrictTitles.add(base);
      strictTracks.push({
        ...item,
        sourceChannel: 'A',
        sourceMood: inferTrackMood(item.title, item.artist, item.album),
      });
      if (strictTracks.length >= limit) break;
    }
    if (strictTracks.length > 0) {
      return {
        tracks: strictTracks.map(({ playCount: _pc, ...clean }) => clean),
        meta: {
          channels: { A: strictTracks.length, B: 0, C: 0, D: 0, E: 0, F: 0 },
          channelWeights: { ...DEFAULT_CHANNEL_WEIGHTS },
          language: 'artist',
          year: '',
          mood: 'artist',
          contextMood: getContextMoodForHour(input.localHour),
          filteredOutCount: 0,
        },
      };
    }
  }

  const preferredLanguages = Array.isArray(input.preferredLanguages)
    ? Array.from(
        new Set(
          input.preferredLanguages
            .map((l) => decodeHtml(String(l || '')).trim().toLowerCase())
            .filter(Boolean)
        )
      )
    : [];
  const preferredMoods = Array.isArray(input.preferredMoods)
    ? Array.from(
        new Set(
          input.preferredMoods
            .map((m) => decodeHtml(String(m || '')).trim().toLowerCase())
            .filter(Boolean)
        )
      )
    : [];
  const followedArtistsList = Array.isArray(input.followedArtists)
    ? Array.from(
        new Set(
          input.followedArtists
            .map((a) => decodeHtml(String(a || '')).trim())
            .filter((a) => a.length >= 2 && !GENERIC_ARTIST_TOKENS.has(normalizeArtistKey(a)))
        )
      )
    : [];
  const followedArtistsSet = new Set<string>(
    followedArtistsList.map((a) => normalizeArtistKey(a)).filter(Boolean)
  );

  if (
    !rawTrackId &&
    !rawTitle &&
    followedArtistsList.length === 0 &&
    preferredLanguages.length === 0 &&
    preferredMoods.length === 0
  ) {
    return {
      tracks: [],
      meta: {
        channels: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 },
        language: 'hindi',
        year: '',
        mood: 'popular',
        contextMood: getContextMoodForHour(input.localHour),
        filteredOutCount: 0,
      },
    };
  }

  const seed = await hydrateSeedMetadata(
    rawTrackId,
    rawTitle,
    rawArtist,
    (input.album || '').trim(),
    (input.year || '').trim(),
    (input.language || '').trim()
  );

  const allowedLangSet = new Set<string>(preferredLanguages);
  if (allowedLangSet.size === 0) {
    if (seed.language && seed.language !== 'unknown') {
      allowedLangSet.add(seed.language);
    } else {
      allowedLangSet.add('hindi');
      allowedLangSet.add('english');
    }
  }
  if (allowedLangSet.has('hindi')) allowedLangSet.add('urdu');

  const isTrackLanguageAllowed = (trackLangRaw: string | undefined, candArtists: string[]): boolean => {
    if (allowedLangSet.size === 0) return true;
    const lang = String(trackLangRaw || '').trim().toLowerCase();
    if (!lang || lang === 'unknown') {
      return candArtists.some((a) => followedArtistsSet.has(a)) || allowedLangSet.size > 0;
    }
    return allowedLangSet.has(lang);
  };

  const primaryPrefLang =
    preferredLanguages.length > 0
      ? seed.language && allowedLangSet.has(seed.language)
        ? seed.language
        : preferredLanguages[0]
      : seed.language || 'hindi';
  const language = primaryPrefLang || 'hindi';
  const secondaryPrefLang =
    preferredLanguages.find((l) => l !== language) || '';

  const currentYear = new Date().getFullYear();
  const yearNum = parseInt(seed.year, 10);
  const validYear =
    Number.isFinite(yearNum) && yearNum >= 1950 && yearNum <= currentYear + 1 ? String(yearNum) : '';
  const moodAffinityMap =
    input.moodAffinityByName && typeof input.moodAffinityByName === 'object'
      ? input.moodAffinityByName
      : {};
  const rawRecentMoods = Array.isArray(input.recentMoods)
    ? input.recentMoods.map((m) => String(m || '').trim().toLowerCase()).filter(Boolean)
    : [];

  let dominantAffinityMood = '';
  let bestAffScore = 0.8;
  for (const [mKey, mVal] of Object.entries(moodAffinityMap)) {
    const num = Number(mVal) || 0;
    const normM = mKey.trim().toLowerCase();
    if (normM && normM !== 'popular' && num > bestAffScore) {
      bestAffScore = num;
      dominantAffinityMood = normM;
    }
  }

  const recentMoodCounts = new Map<string, number>();
  for (const rm of rawRecentMoods) {
    if (!rm || rm === 'popular') continue;
    if ((Number(moodAffinityMap[rm]) || 0) <= -1.0) continue;
    recentMoodCounts.set(rm, (recentMoodCounts.get(rm) || 0) + 1);
  }
  let dominantRecentMood = '';
  let bestRecentCnt = 0;
  for (const [rm, cnt] of recentMoodCounts.entries()) {
    if (cnt > bestRecentCnt) {
      bestRecentCnt = cnt;
      dominantRecentMood = rm;
    }
  }

  const transitionTargetMoods = Object.entries(input.moodTransitions || {})
    .filter(([, w]) => (Number(w) || 0) > 0.3)
    .sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))
    .map(([edge]) => String(edge.split('>')[1] || '').trim().toLowerCase())
    .filter((m) => m && m !== 'popular' && (Number(moodAffinityMap[m]) || 0) > -1.0);

  const fallbackPrefMood =
    preferredMoods[0] || dominantAffinityMood || dominantRecentMood || transitionTargetMoods[0] || '';
  const mood =
    rawTrackId || rawTitle
      ? inferTrackMood(seed.title, seed.artist, seed.album, input.mood || input.genre || fallbackPrefMood)
      : input.mood || input.genre || fallbackPrefMood || 'popular';
  const contextMood = getContextMoodForHour(input.localHour);
  const sessionTargetMoods = Array.from(
    new Set([
      ...(mood && mood !== 'popular' ? [mood] : []),
      ...preferredMoods,
      ...Array.from(recentMoodCounts.keys()),
      ...transitionTargetMoods,
    ])
  ).filter((m) => m && m !== 'popular' && (Number(moodAffinityMap[m]) || 0) > -1.0);
  const allowDevotional = [
    mood,
    input.genre || '',
    ...preferredMoods,
    ...(Array.isArray(input.likedGenres) ? input.likedGenres : []),
  ].some((g) => /devotional|bhajan|sufi/.test(String(g || '').toLowerCase()));

  const nowMs = Date.now();
  const normalizedLikeMap: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.likeCountsByArtist || {})) {
    const nk = normalizeArtistKey(k);
    const val = resolveDecayedWeight(v, nowMs);
    if (nk && val > 0) normalizedLikeMap[nk] = val;
  }
  const normalizedSkipMap: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.skipCountsByArtist || {})) {
    const nk = normalizeArtistKey(k);
    const val = resolveDecayedWeight(v, nowMs);
    if (nk && val > 0) normalizedSkipMap[nk] = val;
  }

  const likedGenres = Array.from(
    new Set([
      ...(Array.isArray(input.likedGenres)
        ? input.likedGenres.map((g) => g.trim().toLowerCase()).filter(Boolean)
        : []),
      ...preferredMoods,
    ])
  );
  const likedArtistsSet = new Set<string>([
    ...Object.keys(normalizedLikeMap).filter((k) => normalizedLikeMap[k] >= 0.5),
    ...(Array.isArray(input.likedArtists) ? input.likedArtists.map(normalizeArtistKey) : []),
    ...followedArtistsSet,
    ...seed.collabArtists.map(normalizeArtistKey),
  ]);
  likedArtistsSet.delete('');

  const rawArtistList = (seed.singers.length > 0 ? seed.singers : seed.artist.split(','))
    .map((a) => decodeHtml(a).trim())
    .filter((a) => a && !GENERIC_ARTIST_TOKENS.has(normalizeArtistKey(a)));
  const primarySinger = rawArtistList[0] || followedArtistsList[0] || '';
  const secondaryArtist =
    rawArtistList.find((a) => a.toLowerCase() !== primarySinger.toLowerCase()) ||
    followedArtistsList.find((a) => a.toLowerCase() !== primarySinger.toLowerCase()) ||
    '';
  const extraFollowedArtists = followedArtistsList
    .filter(
      (a) =>
        normalizeArtistKey(a) !== normalizeArtistKey(primarySinger) &&
        normalizeArtistKey(a) !== normalizeArtistKey(secondaryArtist)
    )
    .slice(0, 2);

  const recentIdSet = new Set(
    (input.recentIds || []).map((id) => String(id || '').trim()).filter(Boolean).slice(-10)
  );
  if (rawTrackId) recentIdSet.add(rawTrackId);

  const recentTitleSet = new Set(
    (input.recentTitles || []).map((t) => normalizeBaseTitle(t)).filter(Boolean).slice(-10)
  );
  const currentBaseTitle = normalizeBaseTitle(seed.title);
  if (currentBaseTitle) recentTitleSet.add(currentBaseTitle);

  const topLikedGenre = likedGenres.find((g) => g !== language && g !== mood) || '';
  const batchMoodHints = new WeakMap<object, string>();
  const tagBatchMood = (items: RecommendationTrack[], bMood?: string): RecommendationTrack[] => {
    if (bMood && bMood !== 'popular') {
      for (const it of items) {
        if (it && typeof it === 'object') batchMoodHints.set(it, bMood);
      }
    }
    return items;
  };
  const toMoodSearchQuery = (lang: string, m: string): string => {
    const cleanM = (m || '').trim().toLowerCase();
    const isHindi = lang === 'hindi' || lang === 'urdu';
    if (cleanM === 'sad') return isHindi ? 'bollywood sad songs' : `${lang} sad songs`;
    if (cleanM === 'party' || cleanM === 'energetic') {
      return isHindi ? 'bollywood dance party songs' : `${lang} party dance songs`;
    }
    if (cleanM === 'romantic') return isHindi ? 'hindi love romantic songs' : `${lang} romantic songs`;
    if (cleanM === 'lofi') return `${lang} chill calm songs`;
    if (cleanM === 'sufi') return `sufi ${lang} songs`;
    if (!cleanM || cleanM === 'popular') return isHindi ? 'top hindi songs' : `best ${lang} songs`;
    return `${lang} ${cleanM} songs`;
  };

  // 6-Channel parallel recall (Channels A..E + F Discovery)
  const [chARes, chBRes, chCRes, chDRes, chERes, chFRes] = await Promise.allSettled([
    // Channel A (0.40): Same Artist + Followed Artists top tracks
    (async (): Promise<RecommendationTrack[]> => {
      if (!primarySinger && followedArtistsList.length === 0) return [];
      const [firstBatch, secondBatch, ...followedBatches] = await Promise.all([
        primarySinger ? searchSongsDirect(primarySinger, 14) : Promise.resolve([]),
        secondaryArtist ? searchSongsDirect(secondaryArtist, 8) : Promise.resolve([]),
        ...extraFollowedArtists.map((fa) => searchSongsDirect(fa, 8)),
      ]);
      const allowedArtistKeys = new Set<string>(followedArtistsSet);
      if (primarySinger) allowedArtistKeys.add(normalizeArtistKey(primarySinger));
      if (secondaryArtist) allowedArtistKeys.add(normalizeArtistKey(secondaryArtist));
      return [...firstBatch, ...secondBatch, ...followedBatches.flat()].filter((tr) => {
        const arts = splitArtists(tr.artist || '');
        return arts.some((a) =>
          Array.from(allowedArtistKeys).some((ak) => ak && (a === ak || a.includes(ak)))
        );
      });
    })(),

    // Channel B (0.25): JioSaavn suggestions + Playlist co-occurrence fallback
    (async (): Promise<RecommendationTrack[]> => {
      const suggestions = isRealJioSaavnId(rawTrackId)
        ? await getSuggestionsDirect(rawTrackId, 16).catch(() => [])
        : [];
      if (suggestions.length >= 6) return suggestions;

      const secondaryTarget = sessionTargetMoods[1];
      if (!rawTitle && !primarySinger && secondaryTarget) {
        const [plA, plB] = await Promise.all([
          searchPlaylistsDirect(`${language} ${sessionTargetMoods[0]} hits`, 1).catch(() => []),
          searchPlaylistsDirect(`${language} ${secondaryTarget} hits`, 1).catch(() => []),
        ]);
        const [detA, detB] = await Promise.all([
          plA[0]?.id ? getPlaylistByIdDirect(plA[0].id).catch(() => null) : Promise.resolve(null),
          plB[0]?.id ? getPlaylistByIdDirect(plB[0].id).catch(() => null) : Promise.resolve(null),
        ]);
        const tracksA = Array.isArray(detA?.tracks)
          ? tagBatchMood(detA.tracks.slice(0, 10).map(mapRawPlaylistTrack), sessionTargetMoods[0])
          : [];
        const tracksB = Array.isArray(detB?.tracks)
          ? tagBatchMood(detB.tracks.slice(0, 10).map(mapRawPlaylistTrack), secondaryTarget)
          : [];
        const interleaved: RecommendationTrack[] = [];
        for (let i = 0; i < Math.max(tracksA.length, tracksB.length); i++) {
          if (i < tracksA.length) interleaved.push(tracksA[i]);
          if (i < tracksB.length) interleaved.push(tracksB[i]);
        }
        return [...suggestions, ...interleaved];
      }

      const fallbackMoodLabel =
        sessionTargetMoods[0] || (mood && mood !== 'popular' ? mood : 'romantic');
      const seedPenalized = getFeedbackDelta(seed.artist, normalizedLikeMap, normalizedSkipMap) < -0.25;
      const playlistQuery =
        !seedPenalized && (currentBaseTitle || seed.title)
          ? `${currentBaseTitle || seed.title} ${primarySinger}`.trim()
          : `${language} ${fallbackMoodLabel} hits`.trim();
      const playlists = await searchPlaylistsDirect(playlistQuery, 2).catch(() => []);
      const plDetails = await Promise.all(
        playlists
          .slice(0, 2)
          .filter((pl) => Boolean(pl?.id))
          .map((pl) => getPlaylistByIdDirect(pl.id).catch(() => null))
      );
      const coTracks: RecommendationTrack[] = [];
      for (const details of plDetails) {
        if (details && Array.isArray(details.tracks)) {
          for (const t of details.tracks.slice(0, 12)) {
            coTracks.push(mapRawPlaylistTrack(t));
          }
        }
      }
      return tagBatchMood([...suggestions, ...coTracks], sessionTargetMoods[0] || mood);
    })(),

    // Channel C (0.20): Preferred Language + Track Mood + Session Moods + Context Mood
    (async (): Promise<RecommendationTrack[]> => {
      const primaryMood = sessionTargetMoods[0] || mood;
      const secondaryMood = sessionTargetMoods[1] || '';
      const moodQuery = toMoodSearchQuery(language, primaryMood);
      const secondaryMoodQuery = secondaryMood ? toMoodSearchQuery(language, secondaryMood) : '';
      const contextQuery =
        sessionTargetMoods.length === 0 ? toMoodSearchQuery(language, contextMood) : '';
      const secondaryLangQuery = secondaryPrefLang
        ? toMoodSearchQuery(secondaryPrefLang, primaryMood)
        : '';

      const [moodTracks, secondaryMoodTracks, contextTracks, likedGenreTracks, secondaryLangTracks] =
        await Promise.all([
          searchSongsDirect(moodQuery, 14),
          secondaryMoodQuery && secondaryMoodQuery !== moodQuery
            ? searchSongsDirect(secondaryMoodQuery, 12)
            : Promise.resolve([]),
          contextQuery && contextQuery !== moodQuery && contextQuery !== secondaryMoodQuery
            ? searchSongsDirect(contextQuery, 10)
            : Promise.resolve([]),
          topLikedGenre && topLikedGenre !== primaryMood && topLikedGenre !== secondaryMood
            ? searchSongsDirect(toMoodSearchQuery(language, topLikedGenre), 8)
            : Promise.resolve([]),
          secondaryLangQuery ? searchSongsDirect(secondaryLangQuery, 10) : Promise.resolve([]),
        ]);
      return [
        ...tagBatchMood(moodTracks, primaryMood),
        ...tagBatchMood(secondaryMoodTracks, secondaryMood),
        ...tagBatchMood(contextTracks, contextMood),
        ...tagBatchMood(likedGenreTracks, topLikedGenre),
        ...tagBatchMood(secondaryLangTracks, primaryMood),
      ];
    })(),

    // Channel D (0.10): Language-based Hit Songs (free of kids nursery rhymes)
    (async (): Promise<RecommendationTrack[]> => {
      const hitMood = sessionTargetMoods[0] || (mood !== 'popular' ? mood : '');
      const q =
        language === 'hindi'
          ? 'top hindi songs'
          : hitMood
          ? toMoodSearchQuery(language, hitMood)
          : `best ${language} songs`;
      const items = await searchSongsDirect(q, 14).catch(() => []);
      return tagBatchMood(items, hitMood);
    })(),

    // Channel E (0.05): Metadata Similar (Same Year + Language)
    searchSongsDirect(
      validYear
        ? `${validYear} ${language} film songs`
        : language === 'hindi'
        ? 'top bollywood superhits'
        : `top ${language} superhits`,
      14
    ),

    // Channel F (0.08): Discovery (Mood-aligned indie gems without blocklist keywords or spam)
    (async (): Promise<RecommendationTrack[]> => {
      const discMood = sessionTargetMoods[0] || (mood !== 'popular' ? mood : 'romantic');
      const discQuery =
        language === 'hindi'
          ? `indie hindi ${discMood} songs`
          : `indie ${language} ${discMood} songs`;
      const freshHits = await searchSongsDirect(discQuery, 14).catch(() => []);
      const filteredFresh = freshHits.filter((tr) => {
        const y = parseInt(tr.year || '0', 10);
        const plays = Number(tr.playCount || 0) || 0;
        const isFreshYear = !y || y >= currentYear - 4;
        const isRealQualityUnderrated =
          plays === 0 || (plays >= 25_000 && plays < 15_000_000);
        return isFreshYear && isRealQualityUnderrated;
      });
      return tagBatchMood(
        filteredFresh.length > 0 ? filteredFresh : freshHits,
        discMood === 'acoustic' ? 'soulful' : discMood
      );
    })(),
  ]);

  const rawByChannel: Record<RecommendationChannel, RecommendationTrack[]> = {
    A: chARes.status === 'fulfilled' ? chARes.value : [],
    B: chBRes.status === 'fulfilled' ? chBRes.value : [],
    C: chCRes.status === 'fulfilled' ? chCRes.value : [],
    D: chDRes.status === 'fulfilled' ? chDRes.value : [],
    E: chERes.status === 'fulfilled' ? chERes.value : [],
    F: chFRes.status === 'fulfilled' ? chFRes.value : [],
  };

  // Discover co-artists appearing alongside seed artist in Channel A collabs
  const dynamicCollabArtists = new Set<string>(likedArtistsSet);
  for (const item of rawByChannel.A) {
    for (const art of splitArtists(item.artist || '')) {
      dynamicCollabArtists.add(art);
    }
  }

  const candidatesByBaseKey = new Map<string, CandidateRecord>();
  const seenIds = new Set<string>();
  let filteredOutCount = 0;

  // Dynamic Thompson Sampling channel weights & interleaving sequence (fallback cleanly to default priors)
  const activeChannelWeights =
    input.channelBandit && Object.keys(input.channelBandit).length > 0
      ? sampleChannelWeights(input.channelBandit)
      : { ...DEFAULT_CHANNEL_WEIGHTS };
  const dynamicInterleaveSeq = buildDynamicRoundRobinSequence(activeChannelWeights);

  for (const ch of CHANNEL_ORDER) {
    const items = rawByChannel[ch];
    const chWeight = activeChannelWeights[ch] ?? DEFAULT_CHANNEL_WEIGHTS[ch];

    for (let rankIdx = 0; rankIdx < items.length; rankIdx++) {
      const item = items[rankIdx];
      if (!item?.id || !item?.title) continue;

      if (recentIdSet.has(item.id) || (item.track_id && recentIdSet.has(item.track_id))) {
        filteredOutCount++;
        continue;
      }

      if (VARIANT_BLOCKLIST_RE.test(item.title) || isLowQualityRecoTrack(item, allowDevotional)) {
        filteredOutCount++;
        continue;
      }

      const itemArtistKeys = splitArtists(item.artist || '');
      if (!isTrackLanguageAllowed(item.language, itemArtistKeys)) {
        filteredOutCount++;
        continue;
      }

      // Duration filter: exclude ultra-short snippets (<45s) or >10min megamixes/jukeboxes
      const durSec = parseDurationToSeconds(item.duration);
      if (durSec > 0 && (durSec < 45 || durSec > 600)) {
        filteredOutCount++;
        continue;
      }

      const baseTitle = normalizeBaseTitle(item.title);
      if (!baseTitle) continue;

      if (
        recentTitleSet.has(baseTitle) ||
        (currentBaseTitle &&
          currentBaseTitle.length >= 4 &&
          (baseTitle.includes(currentBaseTitle) || currentBaseTitle.includes(baseTitle)))
      ) {
        filteredOutCount++;
        continue;
      }

      const primaryArt = getPrimaryArtistKey(item.artist);
      const albumKey = normalizeBaseTitle(item.album || 'single') || 'single';
      const baseMood = inferTrackMood(item.title, item.artist, item.album);
      const hintMood = batchMoodHints.get(item);
      const inferredMood =
        baseMood === 'popular' && hintMood && hintMood !== 'popular' ? hintMood : baseMood;
      const dedupKey = `${baseTitle}::${primaryArt}`;
      const posScore = chWeight * Math.max(0.55, 1 - rankIdx * 0.025);

      const existing = candidatesByBaseKey.get(dedupKey);
      if (existing) {
        if (!existing.channels.has(ch)) {
          existing.channels.add(ch);
          existing.weightedScore += posScore + 0.06;
          if (chWeight > existing.bestChannelWeight) {
            existing.bestChannel = ch;
            existing.bestChannelWeight = chWeight;
            existing.track.sourceChannel = ch;
          }
        }
        continue;
      }

      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);

      candidatesByBaseKey.set(dedupKey, {
        track: {
          ...item,
          id: item.id,
          track_id: item.track_id || item.id,
          youtubeId: item.youtubeId || item.id,
          sourceChannel: ch,
          sourceMood: inferredMood,
        },
        baseTitle,
        albumKey,
        primaryArtistKey: primaryArt,
        languageKey: String(item.language || language || 'hindi').trim().toLowerCase() || 'hindi',
        inferredMood,
        yearBucket: getYearBucket(item.year),
        durBucket: getDurationBucket(durSec),
        channels: new Set<RecommendationChannel>([ch]),
        bestChannel: ch,
        bestChannelWeight: chWeight,
        weightedScore: posScore,
        finalScore: posScore,
      });
    }
  }

  const positiveBuckets: Record<RecommendationChannel, CandidateRecord[]> = {
    A: [],
    B: [],
    C: [],
    D: [],
    E: [],
    F: [],
  };
  const negativeTail: CandidateRecord[] = [];
  const trackAffinityMap =
    input.trackAffinityById && typeof input.trackAffinityById === 'object' ? input.trackAffinityById : {};
  const recentMoodList =
    rawRecentMoods.length > 0 ? rawRecentMoods : mood ? [mood] : [];

  for (const cand of candidatesByBaseKey.values()) {
    const feedbackDelta = getFeedbackDelta(cand.track.artist, normalizedLikeMap, normalizedSkipMap);
    const tid = cand.track.track_id || cand.track.id;
    const rawTrackAff = Number(trackAffinityMap[tid] || trackAffinityMap[cand.track.id] || 0) || 0;
    const trackAffDelta = clampNumber(rawTrackAff * 0.25, -0.55, 0.45);
    const rawMoodAff = Number(moodAffinityMap[cand.inferredMood] || 0) || 0;
    const moodAffDelta = clampNumber(rawMoodAff * 0.22, -0.65, 0.5);
    const transitionDelta = clampNumber(
      computeTransitionMomentumBoost(recentMoodList, cand.inferredMood, input.moodTransitions) * 1.5,
      -0.28,
      0.34
    );

    let score = cand.weightedScore + feedbackDelta + trackAffDelta + moodAffDelta + transitionDelta;

    const candLang = cand.languageKey;
    const candMood = cand.inferredMood;
    const candArtists = splitArtists(cand.track.artist || '');

    // Channel A / User Taste boost: +0.2 bonus for followed artists
    if (
      candArtists.some((a) =>
        Array.from(followedArtistsSet).some((fa) => fa && (a === fa || a.includes(fa)))
      )
    ) {
      score += 0.2;
    }

    if (
      likedGenres.length > 0 &&
      (likedGenres.includes(candLang) || likedGenres.includes(candMood))
    ) {
      score += 0.1;
    }
    if (preferredMoods.includes(candMood)) {
      score += 0.16;
    }
    if (sessionTargetMoods.includes(candMood) && candMood !== 'popular') {
      score += candMood === mood ? 0.18 : 0.15;
    } else if (candMood === mood && mood !== 'popular') {
      score += 0.18;
    } else if (sessionTargetMoods.length > 0 && candMood === 'popular') {
      score -= 0.08;
    } else if (
      sessionTargetMoods.length > 0 &&
      candMood !== 'popular' &&
      !sessionTargetMoods.includes(candMood) &&
      rawMoodAff <= 0
    ) {
      score -= 0.16;
    }
    if (candMood === contextMood && sessionTargetMoods.length === 0) {
      score += 0.05;
    }

    // Collab / Co-Artist Boost: +0.1 if track is a collaboration involving a liked/followed/collab artist
    if (candArtists.length >= 2 && candArtists.some((a) => dynamicCollabArtists.has(a))) {
      score += 0.1;
    }

    cand.finalScore = score;
    if (cand.finalScore < 0 || feedbackDelta < 0 || trackAffDelta <= -0.25 || rawMoodAff <= -1.0) {
      negativeTail.push(cand);
    } else {
      positiveBuckets[cand.bestChannel].push(cand);
    }
  }

  for (const ch of CHANNEL_ORDER) {
    positiveBuckets[ch].sort((a, b) => b.finalScore - a.finalScore);
  }
  negativeTail.sort((a, b) => b.finalScore - a.finalScore);

  // First stage: dynamic Bandit round-robin selects a rich diverse candidate pool across channels (~1.6x limit),
  // preserving proportional channel exploration while avoiding bucket starvation.
  const prePoolLimit = Math.min(candidatesByBaseKey.size, Math.max(limit * 2, limit + 12));
  const interleavedPool: CandidateRecord[] = [];
  const cursors: Record<RecommendationChannel, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
  const preSeen = new Set<string>();
  let safetyIterations = 0;

  while (interleavedPool.length < prePoolLimit && safetyIterations < 90) {
    safetyIterations++;
    let progressed = false;
    for (const ch of dynamicInterleaveSeq) {
      const bucket = positiveBuckets[ch];
      while (cursors[ch] < bucket.length) {
        const cand = bucket[cursors[ch]++];
        const key = `${cand.baseTitle}::${cand.primaryArtistKey}`;
        if (preSeen.has(key)) continue;
        preSeen.add(key);
        interleavedPool.push(cand);
        progressed = true;
        break;
      }
      if (interleavedPool.length >= prePoolLimit) break;
    }
    if (!progressed && CHANNEL_ORDER.every((ch) => cursors[ch] >= positiveBuckets[ch].length)) {
      break;
    }
  }

  // Second stage (Phase 2): Multi-Cluster Taste Guard + MMR Diversity over positive candidates first;
  // only backfill from negativeTail if positive pool cannot satisfy limit.
  const positiveOrdered = selectWithMmrAndClusters(
    interleavedPool.map((cand, poolIdx) => ({
      item: cand,
      // Combine Bandit rank position lightly with relevance score so dynamic channel quotas still steer top slots
      baseScore: cand.finalScore + Math.max(0, (prePoolLimit - poolIdx) * 0.008),
      clusterKey: `${cand.languageKey}:${cand.inferredMood}`,
      features: {
        baseTitle: cand.baseTitle,
        primaryArtist: cand.primaryArtistKey,
        albumKey: cand.albumKey,
        language: cand.languageKey,
        mood: cand.inferredMood,
        yearBucket: cand.yearBucket,
        durBucket: cand.durBucket,
      },
    })),
    limit,
    { mmrLambda: 0.72, enforceUniqueAlbum: true }
  );

  const finalOrdered: CandidateRecord[] = [...positiveOrdered];
  if (finalOrdered.length < limit) {
    const pickedKeys = new Set(finalOrdered.map((c) => `${c.baseTitle}::${c.primaryArtistKey}`));
    for (const cand of negativeTail) {
      if (finalOrdered.length >= limit) break;
      const key = `${cand.baseTitle}::${cand.primaryArtistKey}`;
      if (pickedKeys.has(key)) continue;
      pickedKeys.add(key);
      finalOrdered.push(cand);
    }
  }

  return {
    tracks: finalOrdered.slice(0, limit).map(({ track: { playCount: _pc, ...clean } }) => clean),
    meta: {
      channels: {
        A: rawByChannel.A.length,
        B: rawByChannel.B.length,
        C: rawByChannel.C.length,
        D: rawByChannel.D.length,
        E: rawByChannel.E.length,
        F: rawByChannel.F.length,
      },
      channelWeights: activeChannelWeights,
      language,
      year: validYear,
      mood,
      contextMood,
      filteredOutCount,
    },
  };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    let body: any = {};
    if (req.method === 'POST') {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    }

    const q = req.query || {};
    const parseCsv = (val: unknown): string[] =>
      typeof val === 'string'
        ? val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : Array.isArray(val)
        ? val.map(String)
        : [];

    const payload = await generateRecommendations({
      trackId: String(body.trackId || body.id || q.trackId || q.id || ''),
      title: String(body.title || q.title || ''),
      artist: String(body.artist || q.artist || ''),
      album: String(body.album || q.album || ''),
      year: String(body.year || q.year || ''),
      language: String(body.language || q.language || ''),
      genre: String(body.genre || q.genre || ''),
      mood: String(body.mood || q.mood || ''),
      localHour:
        body.localHour !== undefined
          ? Number(body.localHour)
          : q.localHour !== undefined
          ? Number(q.localHour)
          : undefined,
      recentIds: Array.isArray(body.recentIds) ? body.recentIds : parseCsv(q.recentIds),
      recentTitles: Array.isArray(body.recentTitles) ? body.recentTitles : parseCsv(q.recentTitles),
      likeCountsByArtist:
        body.likeCountsByArtist && typeof body.likeCountsByArtist === 'object'
          ? body.likeCountsByArtist
          : {},
      skipCountsByArtist:
        body.skipCountsByArtist && typeof body.skipCountsByArtist === 'object'
          ? body.skipCountsByArtist
          : {},
      channelBandit:
        body.channelBandit && typeof body.channelBandit === 'object' ? body.channelBandit : undefined,
      trackAffinityById:
        body.trackAffinityById && typeof body.trackAffinityById === 'object'
          ? body.trackAffinityById
          : undefined,
      moodAffinityByName:
        body.moodAffinityByName && typeof body.moodAffinityByName === 'object'
          ? body.moodAffinityByName
          : undefined,
      moodTransitions:
        body.moodTransitions && typeof body.moodTransitions === 'object'
          ? body.moodTransitions
          : undefined,
      recentMoods: Array.isArray(body.recentMoods) ? body.recentMoods : parseCsv(q.recentMoods),
      likedGenres: Array.isArray(body.likedGenres) ? body.likedGenres : parseCsv(q.likedGenres),
      likedArtists: Array.isArray(body.likedArtists) ? body.likedArtists : parseCsv(q.likedArtists),
      followedArtists: Array.isArray(body.followedArtists)
        ? body.followedArtists
        : parseCsv(q.followedArtists),
      preferredLanguages: Array.isArray(body.preferredLanguages)
        ? body.preferredLanguages
        : parseCsv(q.preferredLanguages),
      preferredMoods: Array.isArray(body.preferredMoods)
        ? body.preferredMoods
        : parseCsv(q.preferredMoods),
      strictArtist: String(body.strictArtist || q.strictArtist || ''),
      limit: Number(body.limit || q.limit || 12) || 12,
    });

    return res.status(200).json(payload);
  } catch (error: any) {
    console.error('[Recommendation Engine API Error]', error);
    return res.status(200).json({ tracks: [], meta: null });
  }
}
