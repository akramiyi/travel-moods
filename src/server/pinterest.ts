// src/server/pinterest.ts
// Helper to fetch public Pinterest board images via RSS feed without API key

let cache: { images: string[]; expiry: number } | null = null;
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

export async function fetchPinterestBoardImages(boardUrl?: string): Promise<string[]> {
  const targetUrl =
    boardUrl ||
    process.env.PINTEREST_BOARD_URL ||
    '[APNA_PINTEREST_BOARD_URL_YAHAN_DALEIN]';

  if (!targetUrl || targetUrl.includes('[APNA_PINTEREST_BOARD_URL_YAHAN_DALEIN]')) {
    return [];
  }

  // Return cached result if valid
  if (cache && cache.expiry > Date.now()) {
    return cache.images;
  }

  // Format URL to .rss
  let cleanUrl = targetUrl.trim().replace(/\/?(\?.*)?$/, '');
  if (!cleanUrl.endsWith('.rss')) {
    cleanUrl = `${cleanUrl}.rss`;
  }

  const response = await fetch(cleanUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch Pinterest board. Status: ${response.status}`);
  }

  const xmlText = await response.text();
  const regex = /https:\/\/i\.pinimg\.com\/236x\/[^\s"'&<]+/g;
  const rawMatches = xmlText.match(regex) || [];

  // Convert 236x thumbnail to 736x HD wallpaper resolution
  const images = Array.from(
    new Set(rawMatches.map((img) => img.replace('/236x/', '/736x/')))
  );

  if (images.length > 0) {
    cache = {
      images,
      expiry: Date.now() + CACHE_TTL,
    };
  }

  return images;
}
