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
} from '../_lib/jiosaavnDirect.js';

export type RecommendationChannel = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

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
    language: string;
    year: string;
    mood: string;
    contextMood: string;
    filteredOutCount: number;
  };
}

const CHANNEL_WEIGHTS: Record<RecommendationChannel, number> = {
  A: 0.4, // Same Artist
  B: 0.25, // Co-occurrence / Similar tracks
  C: 0.2, // Genre / Mood / Context Language
  D: 0.1, // Trending / Popular
  E: 0.05, // Metadata Similar (Year + Language)
  F: 0.08, // Discovery (Fresh / Underrated tracks)
};

const CHANNEL_ORDER: RecommendationChannel[] = ['A', 'B', 'C', 'D', 'E', 'F'];
const WEIGHTED_ROUND_ROBIN_SEQUENCE: RecommendationChannel[] = [
  'A', 'B', 'C', 'A', 'B', 'D', 'C', 'F', 'E',
];

const VARIANT_BLOCKLIST_RE =
  /(?:\b(?:remix|re[\s-]?mix|lofi|lo[\s-]?fi|slowed(?:\s*\+\s*reverb)?|reverb|unplugged|version|female[\s-]?version|male[\s-]?version|mashup|cover|instrumental|sped[\s-]?up|8d|dj[\s-]?mix|karaoke|tribute|ringtone|reprise|background\s*score|bgm|theme)\b|-\s*(?:female|male)\s*$|\(\s*(?:female|male)\s*\))/i;

const GENERIC_ARTIST_TOKENS = new Set([
  '',
  'unknown artist',
  'various artists',
  'unknown',
  'na',
]);

const JIOSAAVN_API = 'https://www.jiosaavn.com/api.php';
const COMMON_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Referer: 'https://www.jiosaavn.com/',
  Accept: 'application/json',
};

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
  const explicit = (explicitMood || '').trim().toLowerCase();
  if (explicit) return explicit;
  const text = `${title} ${artist} ${album}`.toLowerCase();
  if (/\b(kesariya|tum|pyar|ishq|dil|mohabbat|apna|raabta|shayad|satranga|tujh|rab|kalank|love|romance|humsafar)\b/.test(text)) {
    return 'romantic';
  }
  if (/\b(channa|mereya|judai|bewafa|tanhai|dard|aansu|agar tum|sad|tadap|hamdard)\b/.test(text)) {
    return 'sad';
  }
  if (/\b(kun|faya|sufi|qalandar|maula|noor|mangal|qawwali|devotional|ramayana)\b/.test(text)) {
    return 'soulful';
  }
  if (/\b(ilahi|roobaroo|safar|rahi|drive|highway|yeh jawaani|travel|road|patakha)\b/.test(text)) {
    return 'road trip';
  }
  if (/\b(party|nach|dance|dj|club|patola|badtameez|hookah|kar gayi|workout|energy)\b/.test(text)) {
    return 'party';
  }
  if (/\b(faded|spectre|darkside|ignite|alone|walker|edm|electronic|on my way)\b/.test(text)) {
    return 'electronic';
  }
  return 'popular';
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
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
    try {
      const url = `${JIOSAAVN_API}?__call=song.getDetails&pids=${encodeURIComponent(
        trackId
      )}&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
      const res = await fetch(url, {
        headers: COMMON_HEADERS,
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return base;
      const data: any = await res.json();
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
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  } catch {
    return base;
  }
}

interface CandidateRecord {
  track: RecommendationTrack;
  baseTitle: string;
  albumKey: string;
  primaryArtistKey: string;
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
      strictTracks.push(item);
      if (strictTracks.length >= limit) break;
    }
    if (strictTracks.length > 0) {
      return {
        tracks: strictTracks.map(({ playCount: _pc, ...clean }) => clean),
        meta: {
          channels: { A: strictTracks.length, B: 0, C: 0, D: 0, E: 0, F: 0 },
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
  const fallbackPrefMood = preferredMoods[0] || '';
  const mood =
    rawTrackId || rawTitle
      ? inferTrackMood(seed.title, seed.artist, seed.album, input.mood || input.genre || fallbackPrefMood)
      : input.mood || input.genre || fallbackPrefMood || 'popular';
  const contextMood = getContextMoodForHour(input.localHour);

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

      const playlistQuery =
        `${currentBaseTitle || seed.title} ${primarySinger}`.trim() ||
        `${language} ${preferredMoods[0] || 'top'} playlist`.trim();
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
      return [...suggestions, ...coTracks];
    })(),

    // Channel C (0.20): Preferred Language + Track Mood + Preferred Moods + Context Mood
    (async (): Promise<RecommendationTrack[]> => {
      const toMoodSearchTerm = (m: string) =>
        m === 'lofi' ? 'chill acoustic calm' : m === 'sufi' ? 'sufi devotional' : m;
      const moodTerm = toMoodSearchTerm(mood);
      const moodQuery = `${language} ${moodTerm} songs`.trim();
      const contextQuery = `${language} ${toMoodSearchTerm(contextMood)} songs`.trim();
      const prefMoodQueries = preferredMoods
        .slice(0, 2)
        .map((pm) => `${language} ${toMoodSearchTerm(pm)} songs`.trim())
        .filter((q) => q !== moodQuery && q !== contextQuery);
      const secondaryLangQuery = secondaryPrefLang
        ? `${secondaryPrefLang} ${toMoodSearchTerm(preferredMoods[0] || mood)} songs`.trim()
        : '';

      const [moodTracks, contextTracks, likedGenreTracks, ...prefMoodBatches] = await Promise.all([
        searchSongsDirect(moodQuery, 12),
        contextQuery !== moodQuery ? searchSongsDirect(contextQuery, 10) : Promise.resolve([]),
        topLikedGenre ? searchSongsDirect(`${language} ${topLikedGenre} hits`, 8) : Promise.resolve([]),
        ...prefMoodQueries.map((pq) => searchSongsDirect(pq, 10)),
        secondaryLangQuery ? searchSongsDirect(secondaryLangQuery, 10) : Promise.resolve([]),
      ]);
      return [...moodTracks, ...contextTracks, ...likedGenreTracks, ...prefMoodBatches.flat()];
    })(),

    // Channel D (0.10): Language-based Trending
    searchSongsDirect(`trending ${language} songs`, 14),

    // Channel E (0.05): Metadata Similar (Same Year + Language)
    searchSongsDirect(
      validYear ? `${validYear} ${language} songs` : `top ${language} superhits`,
      14
    ),

    // Channel F (0.08): Discovery (Fresh releases / underrated low-saturation tracks)
    (async (): Promise<RecommendationTrack[]> => {
      const freshHits = await searchSongsDirect(`latest ${language} ${currentYear}`, 16).catch(() => []);
      const recentFresh = freshHits.filter((tr) => {
        const y = parseInt(tr.year || '0', 10);
        const plays = Number(tr.playCount || 0) || 0;
        const isFreshYear = !y || y >= currentYear - 2;
        const isUnderrated = plays === 0 || plays < 15_000_000;
        return isFreshYear && isUnderrated;
      });
      return recentFresh.length > 0 ? recentFresh : freshHits;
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

  for (const ch of CHANNEL_ORDER) {
    const items = rawByChannel[ch];
    const chWeight = CHANNEL_WEIGHTS[ch];

    for (let rankIdx = 0; rankIdx < items.length; rankIdx++) {
      const item = items[rankIdx];
      if (!item?.id || !item?.title) continue;

      if (recentIdSet.has(item.id) || (item.track_id && recentIdSet.has(item.track_id))) {
        filteredOutCount++;
        continue;
      }

      if (VARIANT_BLOCKLIST_RE.test(item.title)) {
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
        },
        baseTitle,
        albumKey,
        primaryArtistKey: primaryArt,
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

  for (const cand of candidatesByBaseKey.values()) {
    const feedbackDelta = getFeedbackDelta(cand.track.artist, normalizedLikeMap, normalizedSkipMap);
    let score = cand.weightedScore + feedbackDelta;

    const candLang = (cand.track.language || '').toLowerCase();
    const candMood = inferTrackMood(cand.track.title, cand.track.artist, cand.track.album);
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
      score += 0.08;
    }
    if (preferredMoods.includes(candMood)) {
      score += 0.1;
    }
    if (candMood === contextMood) {
      score += 0.05;
    }

    // Collab / Co-Artist Boost: +0.1 if track is a collaboration involving a liked/followed/collab artist
    if (candArtists.length >= 2 && candArtists.some((a) => dynamicCollabArtists.has(a))) {
      score += 0.1;
    }

    cand.finalScore = score;
    if (cand.finalScore < 0 || feedbackDelta < 0) {
      negativeTail.push(cand);
    } else {
      positiveBuckets[cand.bestChannel].push(cand);
    }
  }

  for (const ch of CHANNEL_ORDER) {
    positiveBuckets[ch].sort((a, b) => b.finalScore - a.finalScore);
  }
  negativeTail.sort((a, b) => b.finalScore - a.finalScore);

  const finalOrdered: CandidateRecord[] = [];
  const emittedTitles = new Set<string>();
  const emittedAlbums = new Set<string>();
  const deferred: CandidateRecord[] = [];

  const tryEmit = (cand: CandidateRecord, enforceAlbumCap = true): boolean => {
    if (emittedTitles.has(cand.baseTitle)) return false;
    if (
      enforceAlbumCap &&
      cand.albumKey !== 'single' &&
      cand.albumKey.length >= 3 &&
      emittedAlbums.has(cand.albumKey)
    ) {
      return false;
    }
    const len = finalOrdered.length;
    if (
      len >= 2 &&
      finalOrdered[len - 1].primaryArtistKey === cand.primaryArtistKey &&
      finalOrdered[len - 2].primaryArtistKey === cand.primaryArtistKey
    ) {
      return false;
    }
    finalOrdered.push(cand);
    emittedTitles.add(cand.baseTitle);
    if (cand.albumKey !== 'single') emittedAlbums.add(cand.albumKey);
    return true;
  };

  const cursors: Record<RecommendationChannel, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
  let safetyIterations = 0;

  while (finalOrdered.length < limit && safetyIterations < 90) {
    safetyIterations++;
    let progressed = false;

    for (let i = 0; i < deferred.length; ) {
      if (tryEmit(deferred[i], true)) {
        deferred.splice(i, 1);
        progressed = true;
        if (finalOrdered.length >= limit) break;
      } else {
        i++;
      }
    }
    if (finalOrdered.length >= limit) break;

    for (const ch of WEIGHTED_ROUND_ROBIN_SEQUENCE) {
      const bucket = positiveBuckets[ch];
      while (cursors[ch] < bucket.length) {
        const cand = bucket[cursors[ch]++];
        if (tryEmit(cand, true)) {
          progressed = true;
          break;
        } else if (!emittedTitles.has(cand.baseTitle)) {
          deferred.push(cand);
        }
      }
      if (finalOrdered.length >= limit) break;
    }

    if (!progressed && CHANNEL_ORDER.every((ch) => cursors[ch] >= positiveBuckets[ch].length)) {
      break;
    }
  }

  for (const cand of [...deferred, ...negativeTail]) {
    if (finalOrdered.length >= limit) break;
    tryEmit(cand, true);
  }
  if (finalOrdered.length < limit) {
    for (const cand of [...deferred, ...negativeTail]) {
      if (finalOrdered.length >= limit) break;
      tryEmit(cand, false);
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
