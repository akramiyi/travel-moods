// api/music/recommendationEngine.ts
// Hybrid 5-channel Spotify-style music recommendation engine with strict variant filtering,
// implicit artist feedback scoring, max-2 consecutive artist diversity, and round-robin interleaving.

import {
  decodeHtml,
  formatSec,
  upgradeImage,
  searchSongsDirect,
  getSuggestionsDirect,
  searchPlaylistsDirect,
  getPlaylistByIdDirect,
} from '../_lib/jiosaavnDirect.js';

export type RecommendationChannel = 'A' | 'B' | 'C' | 'D' | 'E';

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

export interface RecommendationRequestInput {
  trackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  language?: string;
  genre?: string;
  mood?: string;
  recentIds?: string[];
  recentTitles?: string[];
  likeCountsByArtist?: Record<string, number>;
  skipCountsByArtist?: Record<string, number>;
  likedGenres?: string[];
  limit?: number;
}

export interface RecommendationResponsePayload {
  tracks: Array<Omit<RecommendationTrack, 'playCount'>>;
  meta: {
    channels: Record<RecommendationChannel, number>;
    language: string;
    year: string;
    mood: string;
    filteredOutCount: number;
  };
}

const CHANNEL_WEIGHTS: Record<RecommendationChannel, number> = {
  A: 0.4, // Same Artist
  B: 0.25, // Co-occurrence / Similar tracks
  C: 0.2, // Genre / Mood / Language
  D: 0.1, // Trending / Popular
  E: 0.05, // Metadata Similar (Year + Language)
};

const CHANNEL_ORDER: RecommendationChannel[] = ['A', 'B', 'C', 'D', 'E'];
const WEIGHTED_ROUND_ROBIN_SEQUENCE: RecommendationChannel[] = ['A', 'B', 'C', 'A', 'B', 'D', 'C', 'E'];

const VARIANT_BLOCKLIST_RE =
  /\b(remix|re[\s-]?mix|lofi|lo[\s-]?fi|slowed|reverb|unplugged|version|mashup|cover|instrumental|sped[\s-]?up|8d|karaoke|ringtone|reprise|background\s*score|bgm)\b/i;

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
  if (/\b(party|nach|dance|dj|club|patola|badtameez|hookah|kar gayi)\b/.test(text)) {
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
      const primaryNames: string[] = Array.isArray(mi?.artistMap?.primary_artists)
        ? mi.artistMap.primary_artists.map((a: any) => decodeHtml(a?.name)).filter(Boolean)
        : [];

      const pickedTitle = decodeHtml(item?.title || item?.song || '') || base.title;
      const pickedArtist =
        primaryNames.join(', ') || singers.join(', ') || base.artist;
      const pickedLanguage = String(item?.language || mi?.language || base.language || 'hindi')
        .trim()
        .toLowerCase();
      const pickedYear = String(item?.year || mi?.year || base.year || '').trim();
      const pickedAlbum = decodeHtml(mi?.album || item?.album || '') || base.album;

      return {
        title: pickedTitle,
        artist: pickedArtist,
        singers: singers.length > 0 ? singers : primaryNames,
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
  primaryArtistKey: string;
  channels: Set<RecommendationChannel>;
  bestChannel: RecommendationChannel;
  bestChannelWeight: number;
  weightedScore: number;
  finalScore: number;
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
  // Exact formula requested: score += (likeCount * 0.1) - (skipCount * 0.2)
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
  const limit = Math.min(Math.max(Number(input.limit) || 12, 1), 25);

  if (!rawTrackId && !rawTitle) {
    return {
      tracks: [],
      meta: {
        channels: { A: 0, B: 0, C: 0, D: 0, E: 0 },
        language: 'hindi',
        year: '',
        mood: 'popular',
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

  const language = seed.language || 'hindi';
  const yearNum = parseInt(seed.year, 10);
  const validYear = Number.isFinite(yearNum) && yearNum >= 1950 && yearNum <= 2035 ? String(yearNum) : '';
  const mood = inferTrackMood(seed.title, seed.artist, seed.album, input.mood || input.genre || '');

  const normalizedLikeMap: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.likeCountsByArtist || {})) {
    const nk = normalizeArtistKey(k);
    if (nk && Number.isFinite(Number(v))) normalizedLikeMap[nk] = Number(v);
  }
  const normalizedSkipMap: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.skipCountsByArtist || {})) {
    const nk = normalizeArtistKey(k);
    if (nk && Number.isFinite(Number(v))) normalizedSkipMap[nk] = Number(v);
  }

  const likedGenres = Array.isArray(input.likedGenres)
    ? input.likedGenres.map((g) => g.trim().toLowerCase()).filter(Boolean)
    : [];

  // Choose top singer (prefer actual vocalist from song.getDetails when present, else primary artist)
  const rawArtistList = (seed.singers.length > 0 ? seed.singers : seed.artist.split(','))
    .map((a) => decodeHtml(a).trim())
    .filter((a) => a && !GENERIC_ARTIST_TOKENS.has(normalizeArtistKey(a)));
  const primarySinger = rawArtistList[0] || '';
  const secondaryArtist =
    rawArtistList.find((a) => a.toLowerCase() !== primarySinger.toLowerCase()) || '';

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

  // 5-Channel parallel recall
  const [chARes, chBRes, chCRes, chDRes, chERes] = await Promise.allSettled([
    // Channel A (0.40): Same Artist top tracks
    (async (): Promise<RecommendationTrack[]> => {
      if (!primarySinger) return [];
      const [firstBatch, secondBatch] = await Promise.all([
        searchSongsDirect(primarySinger, 16),
        secondaryArtist ? searchSongsDirect(secondaryArtist, 8) : Promise.resolve([]),
      ]);
      const pKey = normalizeArtistKey(primarySinger);
      const sKey = normalizeArtistKey(secondaryArtist);
      const combined = [...firstBatch, ...secondBatch];
      // Prioritize tracks actually featuring the artist
      return combined.filter((tr) => {
        const arts = splitArtists(tr.artist || '');
        return arts.some((a) => a === pKey || a.includes(pKey) || (sKey && (a === sKey || a.includes(sKey))));
      });
    })(),

    // Channel B (0.25): JioSaavn suggestions + Playlist co-occurrence fallback
    (async (): Promise<RecommendationTrack[]> => {
      const suggestions = isRealJioSaavnId(rawTrackId)
        ? await getSuggestionsDirect(rawTrackId, 16).catch(() => [])
        : [];
      if (suggestions.length >= 6) return suggestions;

      // Playlist co-occurrence lookup when reco.getreco is sparse
      const playlistQuery = `${currentBaseTitle || seed.title} ${primarySinger}`.trim();
      const playlists = await searchPlaylistsDirect(playlistQuery, 2).catch(() => []);
      const coTracks: RecommendationTrack[] = [];
      for (const pl of playlists.slice(0, 2)) {
        if (!pl?.id) continue;
        const details = await getPlaylistByIdDirect(pl.id).catch(() => null);
        if (details && Array.isArray(details.tracks)) {
          for (const t of details.tracks.slice(0, 12)) {
            coTracks.push(mapRawPlaylistTrack(t));
          }
        }
      }
      return [...suggestions, ...coTracks];
    })(),

    // Channel C (0.20): Genre / Mood / Language
    (async (): Promise<RecommendationTrack[]> => {
      const moodQuery = `${language} ${mood} songs`.trim();
      const [moodTracks, likedGenreTracks] = await Promise.all([
        searchSongsDirect(moodQuery, 14),
        topLikedGenre ? searchSongsDirect(`${language} ${topLikedGenre} hits`, 8) : Promise.resolve([]),
      ]);
      return [...moodTracks, ...likedGenreTracks];
    })(),

    // Channel D (0.10): Language-based Trending / Popular fallback & diversity
    searchSongsDirect(`trending ${language} songs`, 14),

    // Channel E (0.05): Metadata Similar (Same Year + Language)
    searchSongsDirect(
      validYear ? `${validYear} ${language} songs` : `top ${language} superhits`,
      14
    ),
  ]);

  const rawByChannel: Record<RecommendationChannel, RecommendationTrack[]> = {
    A: chARes.status === 'fulfilled' ? chARes.value : [],
    B: chBRes.status === 'fulfilled' ? chBRes.value : [],
    C: chCRes.status === 'fulfilled' ? chCRes.value : [],
    D: chDRes.status === 'fulfilled' ? chDRes.value : [],
    E: chERes.status === 'fulfilled' ? chERes.value : [],
  };

  const candidatesByBaseKey = new Map<string, CandidateRecord>();
  const seenIds = new Set<string>();
  let filteredOutCount = 0;

  for (const ch of CHANNEL_ORDER) {
    const items = rawByChannel[ch];
    const chWeight = CHANNEL_WEIGHTS[ch];

    for (let rankIdx = 0; rankIdx < items.length; rankIdx++) {
      const item = items[rankIdx];
      if (!item?.id || !item?.title) continue;

      // Exclude current track & recently played (last 10)
      if (recentIdSet.has(item.id) || (item.track_id && recentIdSet.has(item.track_id))) {
        filteredOutCount++;
        continue;
      }

      // Strict title filter for remixes, lofi, slowed, reverb, unplugged, version, mashup, cover, instrumental
      if (VARIANT_BLOCKLIST_RE.test(item.title)) {
        filteredOutCount++;
        continue;
      }

      const baseTitle = normalizeBaseTitle(item.title);
      if (!baseTitle) continue;

      // Exclude same normalized title as current or recent 10 tracks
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
      const dedupKey = `${baseTitle}::${primaryArt}`;
      const posScore = chWeight * Math.max(0.55, 1 - rankIdx * 0.025);

      const existing = candidatesByBaseKey.get(dedupKey);
      if (existing) {
        if (!existing.channels.has(ch)) {
          existing.channels.add(ch);
          existing.weightedScore += posScore + 0.06; // Multi-channel agreement bonus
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
        primaryArtistKey: primaryArt,
        channels: new Set<RecommendationChannel>([ch]),
        bestChannel: ch,
        bestChannelWeight: chWeight,
        weightedScore: posScore,
        finalScore: posScore,
      });
    }
  }

  // Apply implicit artist feedback (likes/repeats vs quick skips) & liked genre/language bonus
  const positiveBuckets: Record<RecommendationChannel, CandidateRecord[]> = {
    A: [],
    B: [],
    C: [],
    D: [],
    E: [],
  };
  const negativeTail: CandidateRecord[] = [];

  for (const cand of candidatesByBaseKey.values()) {
    const feedbackDelta = getFeedbackDelta(cand.track.artist, normalizedLikeMap, normalizedSkipMap);
    let score = cand.weightedScore + feedbackDelta;

    const candLang = (cand.track.language || '').toLowerCase();
    const candMood = inferTrackMood(cand.track.title, cand.track.artist, cand.track.album);
    if (likedGenres.length > 0 && (likedGenres.includes(candLang) || likedGenres.includes(candMood))) {
      score += 0.08;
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

  // Round-robin interleave across A->B->C->D->E while allowing at most 2 consecutive tracks per artist
  const finalOrdered: CandidateRecord[] = [];
  const emittedTitles = new Set<string>();
  const deferred: CandidateRecord[] = [];

  const canEmitWithoutStreakViolation = (cand: CandidateRecord): boolean => {
    const len = finalOrdered.length;
    if (len < 2) return true;
    const prev1 = finalOrdered[len - 1].primaryArtistKey;
    const prev2 = finalOrdered[len - 2].primaryArtistKey;
    return !(prev1 === cand.primaryArtistKey && prev2 === cand.primaryArtistKey);
  };

  const tryEmit = (cand: CandidateRecord): boolean => {
    if (emittedTitles.has(cand.baseTitle)) return false;
    if (!canEmitWithoutStreakViolation(cand)) return false;
    finalOrdered.push(cand);
    emittedTitles.add(cand.baseTitle);
    return true;
  };

  const cursors: Record<RecommendationChannel, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  let safetyIterations = 0;

  while (finalOrdered.length < limit && safetyIterations < 80) {
    safetyIterations++;
    let progressed = false;

    // Drain any deferred candidates first once artist streak clears
    for (let i = 0; i < deferred.length; ) {
      if (tryEmit(deferred[i])) {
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
        if (tryEmit(cand)) {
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

  // Fill remaining slots cleanly from deferred / penalized tail (still preserving max-2 consecutive rule)
  for (const cand of [...deferred, ...negativeTail]) {
    if (finalOrdered.length >= limit) break;
    tryEmit(cand);
  }

  // Last-resort pass only if playlist still short and relaxing consecutive rule is unavoidable
  if (finalOrdered.length < limit) {
    for (const cand of [...deferred, ...negativeTail]) {
      if (finalOrdered.length >= limit) break;
      if (!emittedTitles.has(cand.baseTitle)) {
        finalOrdered.push(cand);
        emittedTitles.add(cand.baseTitle);
      }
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
      },
      language,
      year: validYear,
      mood,
      filteredOutCount,
    },
  };
}

// Vercel / Node Serverless HTTP handler for /api/music/recommendationEngine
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
      limit: Number(body.limit || q.limit || 12) || 12,
    });

    return res.status(200).json(payload);
  } catch (error: any) {
    console.error('[Recommendation Engine API Error]', error);
    return res.status(200).json({ tracks: [], meta: null });
  }
}
