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

export function normalizeCanvasText(value: string): string {
  return decodeHtmlEntities(value || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

export async function lookupItunesMusicVideo(
  title: string,
  artist: string,
  timeoutMs = 4500
): Promise<string | null> {
  const cleanTitle = decodeHtmlEntities(title)
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanArtist = decodeHtmlEntities(artist).trim();
  const targetBaseTitle = normalizeCanvasText(title);
  if (!targetBaseTitle) return null;

  const targetArtists = cleanArtist
    .split(/[,&/]/)
    .map((a) => normalizeCanvasText(a))
    .filter((a) => a.length >= 3 && a !== 'unknown artist' && a !== 'various artists');

  const artistHint = targetArtists.slice(0, 2).join(' ').trim();
  const hintQuery = `${cleanTitle || targetBaseTitle} ${artistHint}`.trim();
  const titleOnlyQuery = (cleanTitle || targetBaseTitle).trim();
  const searchTerms =
    artistHint && titleOnlyQuery !== hintQuery
      ? [
          { term: hintQuery, country: 'IN' },
          { term: titleOnlyQuery, country: 'IN' },
          { term: hintQuery, country: 'US' },
        ]
      : [
          { term: hintQuery, country: 'IN' },
          { term: hintQuery, country: 'US' },
        ];

  for (const { term, country } of searchTerms) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
        term
      )}&entity=musicVideo&country=${country}&limit=6`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) continue;
      const data: any = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];

      let bestUrl: string | null = null;
      let bestScore = 0;

      for (const item of results) {
        const preview = isValidHttpsVideoUrl(item?.previewUrl, true);
        if (!preview) continue;
        const score = scoreItunesVideoMatch(item, targetBaseTitle, targetArtists);
        if (score >= 95 && score > bestScore) {
          bestScore = score;
          bestUrl = preview;
        }
      }
      if (bestUrl) return bestUrl;
    } catch {
      // Try next region/query cleanly
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }
  return null;
}
