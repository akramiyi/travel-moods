import type { Track } from '../types';
import type { CatalogAlbum, CatalogArtist, CatalogPlaylist, SearchArtistItem } from './musicApi';

export interface RecentSearchEntry {
  id: string;
  type: 'song' | 'artist' | 'album' | 'playlist' | 'query';
  title: string;
  subtitle: string;
  coverUrl?: string;
  track?: Track;
  artistId?: string;
  albumId?: string;
  playlistId?: string;
  query?: string;
}

export interface SearchSuggestionLine {
  query: string;
  prefixLen: number;
  source: 'history' | 'liked' | 'recent' | 'popular';
}

export type TopSearchEntity =
  | { kind: 'artist'; artist: SearchArtistItem; score: number }
  | { kind: 'song'; track: Track; score: number }
  | { kind: 'album'; album: CatalogAlbum; score: number }
  | { kind: 'playlist'; playlist: CatalogPlaylist; score: number };

export interface PersonalizedSearchContext {
  likedSongIds?: Set<string>;
  likedTrackKeys?: Set<string>;
  likedArtistNames?: Set<string>;
  recentTrackIds?: Set<string>;
  preferredLanguages?: string[];
}

const POPULAR_QUERY_SUGGESTIONS = [
  'arijit singh',
  'arijit singh romantic',
  'atif aslam',
  'alan walker faded',
  'shreya ghoshal',
  'karan aujla',
  'diljit dosanjh',
  'pritam hits',
  'emraan hashmi hits',
  'saiyaara',
  'hindi lofi',
  'hindi party',
  '90s bollywood',
  'hindi road trip',
  'punjabi hits',
  'taylor swift love story',
];

const VARIANT_WORDS_RE =
  /\b(lofi|lo-fi|slowed|reverb|mashup|remix|instrumental|karaoke|cover|8d|ringtone|tribute|unplugged)\b/i;

export function normalizeSearchText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Early-exiting Levenshtein distance up to `maxEdits` (zero allocation beyond 2 small arrays).
 * Returns maxEdits + 1 if distance exceeds threshold.
 */
export function boundedEditDistance(a: string, b: string, maxEdits = 2): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxEdits) return maxEdits + 1;
  if (m === 0) return Math.min(n, maxEdits + 1);
  if (n === 0) return Math.min(m, maxEdits + 1);

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxEdits) return maxEdits + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function isCloseTypoToken(qTok: string, targetTok: string): boolean {
  if (!qTok || !targetTok || qTok.length < 3) return false;
  if (targetTok.startsWith(qTok)) return true;
  const maxEdits = qTok.length >= 7 ? 2 : 1;
  if (qTok.length < 4 && maxEdits > 0) {
    return boundedEditDistance(qTok, targetTok.slice(0, qTok.length), 1) <= 1;
  }
  return boundedEditDistance(qTok, targetTok, maxEdits) <= maxEdits;
}

export function scoreTextMatch(query: string, primaryText: string, secondaryText = ''): number {
  const qNorm = normalizeSearchText(query);
  const pNorm = normalizeSearchText(primaryText);
  const sNorm = normalizeSearchText(secondaryText);
  if (!qNorm) return 0;

  let score = 0;
  if (pNorm === qNorm) score += 130;
  else if (pNorm.startsWith(qNorm)) score += 96;
  else if (pNorm.includes(qNorm)) score += 68;
  else if (sNorm === qNorm) score += 75;
  else if (sNorm.startsWith(qNorm)) score += 55;

  const qTokens = qNorm.split(' ').filter(Boolean);
  const targetTokens = `${pNorm} ${sNorm}`.trim().split(' ').filter(Boolean);
  if (qTokens.length > 0 && targetTokens.length > 0) {
    let exactOrPrefixHits = 0;
    let fuzzyHits = 0;
    for (const qt of qTokens) {
      if (targetTokens.some((tt) => tt === qt || tt.startsWith(qt) || tt.includes(qt))) {
        exactOrPrefixHits += 1;
      } else if (targetTokens.some((tt) => isCloseTypoToken(qt, tt))) {
        fuzzyHits += 1;
      }
    }
    if (exactOrPrefixHits === qTokens.length && score < 68) {
      score += 48;
    } else if (exactOrPrefixHits + fuzzyHits === qTokens.length && score < 68) {
      score += 36;
    } else {
      score += Math.round(((exactOrPrefixHits * 1.0 + fuzzyHits * 0.65) / qTokens.length) * 30);
    }
  }
  return score;
}

export function buildPersonalizedTrackKey(t: Pick<Track, 'title' | 'artist'>): string {
  const title = normalizeSearchText(t.title || '');
  const primaryArtist = (t.artist || '').split(',')[0]?.trim().toLowerCase() || '';
  return `${title}::${primaryArtist}`;
}

export function rankSearchResultsPersonalized(
  query: string,
  input: {
    tracks: Track[];
    artists: SearchArtistItem[];
    albums: CatalogAlbum[];
    playlists: CatalogPlaylist[];
  },
  ctx: PersonalizedSearchContext
): {
  tracks: Track[];
  artists: SearchArtistItem[];
  albums: CatalogAlbum[];
  playlists: CatalogPlaylist[];
  topEntity: TopSearchEntity | null;
} {
  const qNorm = normalizeSearchText(query);
  const queryWantsVariant = VARIANT_WORDS_RE.test(query);
  const prefLangSet = new Set((ctx.preferredLanguages || []).map((l) => l.toLowerCase()));
  if (prefLangSet.has('hindi')) prefLangSet.add('urdu');

  const scoreTrack = (t: Track): number => {
    let s = scoreTextMatch(query, t.title || '', t.artist || '');
    if (/\(from\s+["']/i.test(t.title || '')) s += 10;
    if (!queryWantsVariant && VARIANT_WORDS_RE.test(t.title || '')) {
      s -= 20;
    } else if (queryWantsVariant) {
      const qVars = query.toLowerCase().match(new RegExp(VARIANT_WORDS_RE.source, 'gi')) || [];
      const rawTitleLow = (t.title || '').toLowerCase();
      if (qVars.some((vw) => rawTitleLow.includes(vw))) {
        s += 55;
      }
    }

    const plays = Number(t.playCount || 0) || 0;
    if (plays > 0) s += Math.min(40, Math.log10(plays + 10) * 5.2);

    const trackKey = buildPersonalizedTrackKey(t);
    const idCandidates = [t.id, t.track_id].filter(Boolean) as string[];
    if (idCandidates.some((id) => ctx.likedSongIds?.has(id)) || ctx.likedTrackKeys?.has(trackKey)) {
      s += 30;
    }
    if (idCandidates.some((id) => ctx.recentTrackIds?.has(id))) {
      s += 18;
    }

    const artistParts = (t.artist || '')
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean);
    if (artistParts.some((a) => ctx.likedArtistNames?.has(a))) {
      s += 34;
    }

    const lang = (t.language || '').trim().toLowerCase();
    if (lang && prefLangSet.size > 0 && prefLangSet.has(lang)) {
      s += 12;
    }
    return s;
  };

  const scoredTracks = input.tracks.map((track, idx) => ({
    track,
    idx,
    score: scoreTrack(track),
  }));
  scoredTracks.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const scoredArtists = input.artists.map((artist, idx) => {
    let s = scoreTextMatch(query, artist.name);
    if (ctx.likedArtistNames?.has(artist.name.trim().toLowerCase())) s += 42;
    if (idx === 0) s += 8;
    return { artist, idx, score: s };
  });
  scoredArtists.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const scoredAlbums = input.albums.map((album, idx) => {
    let s = scoreTextMatch(query, album.name, album.artist || '');
    const primaryArt = (album.artist || '').split(',')[0]?.trim().toLowerCase() || '';
    if (primaryArt && ctx.likedArtistNames?.has(primaryArt)) s += 18;
    return { album, idx, score: s };
  });
  scoredAlbums.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const scoredPlaylists = input.playlists.map((playlist, idx) => ({
    playlist,
    idx,
    score: scoreTextMatch(query, playlist.name, playlist.subtitle || ''),
  }));
  scoredPlaylists.sort((a, b) => b.score - a.score || a.idx - b.idx);

  // Mixed-entity Top Result selector (Spotify style: exact/strong artist beats track; exact song beats loose artist)
  let topEntity: TopSearchEntity | null = null;
  if (qNorm) {
    const candidates: TopSearchEntity[] = [];
    const topArtist = scoredArtists[0];
    if (topArtist && topArtist.score >= 75) {
      const aNorm = normalizeSearchText(topArtist.artist.name);
      const exactBonus = aNorm === qNorm ? 45 : aNorm.startsWith(qNorm) ? 24 : 0;
      candidates.push({ kind: 'artist', artist: topArtist.artist, score: topArtist.score + exactBonus });
    }
    const topTrack = scoredTracks[0];
    if (topTrack && topTrack.score >= 60) {
      candidates.push({ kind: 'song', track: topTrack.track, score: topTrack.score });
    }
    const topAlbum = scoredAlbums[0];
    if (topAlbum && topAlbum.score >= 85) {
      candidates.push({ kind: 'album', album: topAlbum.album, score: topAlbum.score });
    }
    const topPlaylist = scoredPlaylists[0];
    if (topPlaylist && topPlaylist.score >= 90) {
      candidates.push({ kind: 'playlist', playlist: topPlaylist.playlist, score: topPlaylist.score });
    }
    candidates.sort((a, b) => b.score - a.score);
    topEntity = candidates[0] || null;
  }

  return {
    tracks: scoredTracks.map((x) => x.track),
    artists: scoredArtists.map((x) => x.artist),
    albums: scoredAlbums.map((x) => x.album),
    playlists: scoredPlaylists.map((x) => x.playlist),
    topEntity,
  };
}

export function buildLocalSearchSuggestions(
  rawQuery: string,
  sources: {
    recentItems?: RecentSearchEntry[];
    searchHistory?: string[];
    likedSongs?: Track[];
    playedHistory?: Track[];
    likedArtists?: CatalogArtist[];
    offlineTracks?: Array<{ title: string; artist: string }>;
    apiTracks?: Track[];
    maxSuggestions?: number;
  }
): {
  queries: SearchSuggestionLine[];
  instantTracks: Track[];
  instantArtists: SearchArtistItem[];
} {
  const qTrim = rawQuery.trim();
  const qNorm = normalizeSearchText(qTrim);
  const maxSuggestions = sources.maxSuggestions ?? 5;
  if (!qNorm) {
    return { queries: [], instantTracks: [], instantArtists: [] };
  }

  const seenQueries = new Set<string>();
  const scoredQueries: Array<SearchSuggestionLine & { rank: number }> = [];

  const considerQuery = (candidate: string, source: SearchSuggestionLine['source'], baseRank: number) => {
    const clean = candidate.replace(/\s*\(from\s+[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
    const norm = clean.toLowerCase();
    if (!clean || clean.length < 2 || seenQueries.has(norm)) return;
    const lowerClean = clean.toLowerCase();
    const qLower = qTrim.toLowerCase();
    const startsWith = lowerClean.startsWith(qLower);
    const includes = lowerClean.includes(qLower);
    const matchScore = scoreTextMatch(qTrim, clean);
    if (!startsWith && !includes && matchScore < 34) return;
    seenQueries.add(norm);
    scoredQueries.push({
      query: clean,
      prefixLen: startsWith ? qTrim.length : 0,
      source,
      rank: baseRank + (startsWith ? 90 : includes ? 50 : matchScore),
    });
  };

  for (const r of sources.recentItems || []) {
    considerQuery(r.query || r.title, 'recent', 60);
  }
  for (const h of sources.searchHistory || []) {
    considerQuery(h, 'history', 55);
  }
  for (const a of sources.likedArtists || []) {
    considerQuery(a.name, 'liked', 48);
  }
  for (const t of sources.likedSongs || []) {
    considerQuery(t.title, 'liked', 45);
    const firstArt = (t.artist || '').split(',')[0]?.trim();
    if (firstArt) considerQuery(firstArt, 'liked', 36);
  }
  for (const t of sources.playedHistory || []) {
    considerQuery(t.title, 'recent', 30);
  }
  for (const o of sources.offlineTracks || []) {
    considerQuery(o.title, 'recent', 34);
  }
  for (const t of sources.apiTracks || []) {
    considerQuery(t.title, 'popular', 24);
  }
  for (const p of POPULAR_QUERY_SUGGESTIONS) {
    considerQuery(p, 'popular', 22);
  }

  scoredQueries.sort((a, b) => b.rank - a.rank || a.query.length - b.query.length);

  // Instant 0ms local tracks from liked / offline / recent history
  const trackPool: Track[] = [
    ...(sources.likedSongs || []),
    ...(sources.playedHistory || []),
  ];
  const seenTrackKeys = new Set<string>();
  const matchedTracks: Array<{ track: Track; score: number }> = [];
  for (const tr of trackPool) {
    const k = buildPersonalizedTrackKey(tr);
    if (seenTrackKeys.has(k)) continue;
    const sc = scoreTextMatch(qTrim, tr.title || '', tr.artist || '');
    if (sc >= 45) {
      seenTrackKeys.add(k);
      matchedTracks.push({ track: tr, score: sc });
    }
  }
  matchedTracks.sort((a, b) => b.score - a.score);

  const instantArtists: SearchArtistItem[] = [];
  const seenArt = new Set<string>();
  for (const a of sources.likedArtists || []) {
    const k = a.name.trim().toLowerCase();
    if (seenArt.has(k)) continue;
    if (scoreTextMatch(qTrim, a.name) >= 48) {
      seenArt.add(k);
      instantArtists.push({
        id: a.id,
        name: a.name,
        coverUrl: a.coverUrl,
        role: a.role || 'Artist',
      });
    }
  }

  return {
    queries: scoredQueries.slice(0, maxSuggestions).map(({ query, prefixLen, source }) => ({
      query,
      prefixLen,
      source,
    })),
    instantTracks: matchedTracks.slice(0, 6).map((x) => x.track),
    instantArtists: instantArtists.slice(0, 4),
  };
}
