// api/_lib/canvasMatcher.ts
// Shared zero-dependency strict title+artist matcher & iTunes Music Video lookup helper
// safe to run in browsers, Node, Vercel Edge, and Cloudflare Workers.

export function decodeHtmlEntities(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function stripCanvasTitleNoise(value: string): string {
  return decodeHtmlEntities(value || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s*\|\s*.*$/g, ' ')
    .replace(
      /\s+[-–—]\s*(?:from\b|feat\.?|ft\.?|remix|reprise|unplugged|acoustic|lo-?fi|slowed|reverb|trending|version|title track|soundtrack|motion picture|original|official|video|audio|lyrical|full\s+song|female|male|duet).*$/i,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCanvasText(value: string): string {
  return stripCanvasTitleNoise(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidAppleMusicVideoPageUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://music.apple.com/')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'music.apple.com') return null;
    if (!parsed.pathname.includes('/music-video/')) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function extractMobile720UrlFromHtml(html: string): string | null {
  if (!html) return null;
  const matches = html.match(/https:\/\/[^"'\s\\<>]+\.(?:720w|640w|480w)\.h264[^"'\s\\<>]*\.(?:m4v|mp4)/gi);
  if (!matches || matches.length === 0) return null;
  const preferred =
    matches.find((u) => /\.720w\./i.test(u)) ||
    matches.find((u) => /\.640w\./i.test(u)) ||
    matches[0];
  return isValidHttpsVideoUrl(preferred, true);
}

export function isLightweightCanvasUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (/\.(?:720w|640w|480w|360p)\b/i.test(url)) return true;
  if (!/video-ssl\.itunes\.apple\.com/i.test(url)) return true;
  return false;
}

export interface ItunesVideoMatchResult {
  previewUrl: string;
  trackViewUrl?: string;
}

export function isValidHttpsVideoUrl(url: unknown, requireVideoExt = false): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return null;
  if (/\.(mp3|m4a|aac|ogg|opus|wav|flac)(\?|$)/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (requireVideoExt && !/\.(mp4|m4v|webm|mov)(\?|$)/i.test(parsed.pathname)) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function scoreItunesVideoMatch(
  item: any,
  targetBaseTitle: string,
  targetArtists: string[]
): number {
  const candTitleRaw = String(item?.trackName || '');
  const candBaseTitle = normalizeCanvasText(candTitleRaw);
  const candArtistNorm = normalizeCanvasText(String(item?.artistName || ''));
  if (!candBaseTitle) return 0;

  let titleScore = 0;
  if (candBaseTitle === targetBaseTitle) {
    titleScore = 100;
  } else if (
    targetBaseTitle.length >= 4 &&
    (candBaseTitle.startsWith(`${targetBaseTitle} `) || targetBaseTitle.startsWith(`${candBaseTitle} `))
  ) {
    titleScore = 70;
  }
  if (titleScore === 0) return 0;

  const rawLower = candTitleRaw.toLowerCase();
  if (
    !targetBaseTitle.includes('mix') &&
    !targetBaseTitle.includes('remix') &&
    /\b(remix|dance mix|karaoke|instrumental|cover|tribute|slowed|8d)\b/i.test(rawLower)
  ) {
    titleScore -= 25;
  }

  let artistMatched = targetArtists.length === 0;
  if (targetArtists.length > 0 && candArtistNorm) {
    const compactCandArtist = candArtistNorm.replace(/\s+/g, '');
    for (const art of targetArtists) {
      const compactArt = art.replace(/\s+/g, '');
      if (
        (art.length >= 3 && (candArtistNorm.includes(art) || art.includes(candArtistNorm))) ||
        (compactArt.length >= 4 &&
          (compactCandArtist.includes(compactArt) || compactArt.includes(compactCandArtist)))
      ) {
        artistMatched = true;
        titleScore += 30;
        break;
      }
    }
  }

  return artistMatched ? titleScore : 0;
}

function fetchItunesJsonp(url: string, timeoutMs: number): Promise<any> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      resolve(null);
      return;
    }
    const cbName = `__tmItunes_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const script = document.createElement('script');
    let settled = false;
    const cleanup = (timedOut = false) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const win = window as unknown as Record<string, unknown>;
      if (timedOut) {
        // Leave a harmless no-op stub briefly so late iTunes responses don't throw ReferenceError
        win[cbName] = () => {};
        window.setTimeout(() => {
          try {
            delete win[cbName];
          } catch {
            win[cbName] = undefined;
          }
        }, 15000);
      } else {
        try {
          delete win[cbName];
        } catch {
          win[cbName] = undefined;
        }
      }
      script.remove();
    };
    const timer = window.setTimeout(() => {
      cleanup(true);
      resolve(null);
    }, timeoutMs);
    (window as any)[cbName] = (payload: any) => {
      cleanup();
      resolve(payload);
    };
    script.async = true;
    script.onerror = () => {
      cleanup();
      resolve(null);
    };
    script.src = `${url}&callback=${encodeURIComponent(cbName)}`;
    (document.head || document.body || document.documentElement).appendChild(script);
  });
}

export async function lookupItunesMusicVideoDetailed(
  title: string,
  artist: string,
  timeoutMs = 4500
): Promise<ItunesVideoMatchResult | null> {
  const cleanTitle = stripCanvasTitleNoise(title);
  const cleanArtist = decodeHtmlEntities(artist).trim();
  const targetBaseTitle = normalizeCanvasText(title);
  if (!targetBaseTitle) return null;

  const targetArtists = cleanArtist
    .split(/[,&/]/)
    .map((a) => normalizeCanvasText(a))
    .filter((a) => a.length >= 2 && a !== 'unknown artist' && a !== 'various artists');

  const artistHint = targetArtists.slice(0, 2).join(' ').trim();
  const hintQuery = `${cleanTitle || targetBaseTitle} ${artistHint}`.trim();
  const titleOnlyQuery = (cleanTitle || targetBaseTitle).trim();
  const isBrowserRuntime = typeof document !== 'undefined' && typeof window !== 'undefined';
  const searchTerms =
    artistHint && titleOnlyQuery !== hintQuery
      ? [
          { term: hintQuery, country: 'IN' },
          { term: titleOnlyQuery, country: 'IN' },
          ...(isBrowserRuntime ? [] : [{ term: hintQuery, country: 'US' }]),
        ]
      : [
          { term: hintQuery, country: 'IN' },
          ...(isBrowserRuntime ? [] : [{ term: hintQuery, country: 'US' }]),
        ];

  const queryOne = async (term: string, country: string): Promise<ItunesVideoMatchResult | null> => {
    const controller =
      !isBrowserRuntime && typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
        term
      )}&entity=musicVideo&country=${country}&limit=6`;
      let data: any = null;
      if (isBrowserRuntime) {
        data = await fetchItunesJsonp(url, timeoutMs);
      } else {
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!res.ok) return null;
        data = await res.json();
      }
      const results = Array.isArray(data?.results) ? data.results : [];

      let bestMatch: ItunesVideoMatchResult | null = null;
      let bestScore = 0;

      for (const item of results) {
        const preview = isValidHttpsVideoUrl(item?.previewUrl, true);
        if (!preview) continue;
        const score = scoreItunesVideoMatch(item, targetBaseTitle, targetArtists);
        if (score >= 95 && score > bestScore) {
          bestScore = score;
          bestMatch = {
            previewUrl: preview,
            trackViewUrl: isValidAppleMusicVideoPageUrl(item?.trackViewUrl) || undefined,
          };
        }
      }
      return bestMatch;
    } catch {
      return null;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };

  if (isBrowserRuntime) {
    if (searchTerms.length === 1) {
      return queryOne(searchTerms[0].term, searchTerms[0].country);
    }
    // Fire all search term JSONP queries in parallel, preferring artist+title match cleanly
    const results = await Promise.all(searchTerms.map((s) => queryOne(s.term, s.country)));
    return results.find((h) => Boolean(h)) || null;
  }

  const hits = await Promise.all(searchTerms.map((s) => queryOne(s.term, s.country)));
  return hits.find((h) => Boolean(h)) || null;
}

export async function lookupItunesMusicVideo(
  title: string,
  artist: string,
  timeoutMs = 4500
): Promise<string | null> {
  const hit = await lookupItunesMusicVideoDetailed(title, artist, timeoutMs);
  return hit?.previewUrl || null;
}
