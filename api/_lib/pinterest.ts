// api/_lib/pinterest.ts
// Helper to fetch public Pinterest board images via RSS feed without API key

let cache: { url: string; images: string[]; expiry: number } | null = null;
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

function normalizeRssUrl(rawUrl: string): string {
  let cleanUrl = rawUrl.trim().replace(/\/?(\?.*)?$/, '');
  if (!cleanUrl.endsWith('.rss')) {
    cleanUrl = `${cleanUrl}.rss`;
  }
  return cleanUrl;
}

function extractPinImages(xmlText: string): string[] {
  const regex = /https:\/\/i\.pinimg\.com\/(?:236x|474x|564x|736x|originals)\/[^\s"'&<]+/g;
  const rawMatches = xmlText.match(regex) || [];

  return Array.from(
    new Set(
      rawMatches.map((img) =>
        img.replace(/\/(?:236x|474x|564x)\//, '/736x/')
      )
    )
  );
}

export async function fetchPinterestBoardImages(boardUrl?: string): Promise<string[]> {
  const envBoardUrl = typeof process !== 'undefined' ? process.env?.PINTEREST_BOARD_URL : undefined;
  const targetUrl =
    boardUrl ||
    envBoardUrl ||
    '[APNA_PINTEREST_BOARD_URL_YAHAN_DALEIN]';

  if (!targetUrl || targetUrl.includes('[APNA_PINTEREST_BOARD_URL_YAHAN_DALEIN]')) {
    return [];
  }

  const rssUrl = normalizeRssUrl(targetUrl);

  // Return cached result if valid for the same board URL
  if (cache && cache.url === rssUrl && cache.expiry > Date.now()) {
    return cache.images;
  }

  // Try original host first, then www.pinterest.com fallback (handles regional subdomain quirks)
  const candidateUrls = Array.from(
    new Set([
      rssUrl,
      rssUrl.replace(/^https?:\/\/[a-z]{2}\.pinterest\.com/i, 'https://www.pinterest.com'),
    ])
  );

  for (const candidate of candidateUrls) {
    try {
      const response = await fetch(candidate, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'application/rss+xml, application/xml, text/xml, */*',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) continue;

      const xmlText = await response.text();
      const images = extractPinImages(xmlText);

      if (images.length > 0) {
        cache = {
          url: rssUrl,
          images,
          expiry: Date.now() + CACHE_TTL,
        };
        return images;
      }
    } catch {
      // Try next candidate URL or fall through cleanly
    }
  }

  return [];
}
