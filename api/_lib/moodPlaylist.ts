import { GoogleGenAI } from '@google/genai';
import { serverLruCache } from '../../lib/cache.js';
import { logEdgeError } from '../../lib/validation.js';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export async function generateMoodPlaylist(
  mood: string,
  place: string | undefined,
  geminiKey: string | undefined,
  youtubeKey: string | undefined
) {
  if (!mood) {
    throw new Error('Missing mood parameter.');
  }

  const cacheKey = `tm:v1:svc:mood:${place ? `${mood.toLowerCase()}-${place.toLowerCase()}` : mood.toLowerCase()}`;

  // 1. Check Shared Cache
  const cached = serverLruCache.getEntry(cacheKey);
  if (cached && cached.state === 'FRESH') {
    return cached.entry.value;
  }

  const cleanGeminiKey = geminiKey?.trim();
  const cleanYoutubeKey = youtubeKey?.trim();

  if (!cleanYoutubeKey) {
    throw new Error('Server misconfiguration: Missing API keys.');
  }

  // 2. Gemini Query Generation (falls back cleanly to direct query if Gemini fails)
  let searchQuery = place ? `${mood} ${place} road trip songs` : `${mood} Bollywood road trip songs`;

  if (cleanGeminiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: cleanGeminiKey });

      let prompt = `I want to search YouTube for a playlist of songs that fit the mood: "${mood}". `;
      if (place) {
        prompt += `The vibe should also match the location: "${place}". `;
      }
      prompt += `Provide ONLY a single, highly effective YouTube search query string (e.g. "nostalgic 90s Bollywood road trip songs slow tempo"). Do not include quotes, explanations, or video IDs. Keep it under 50 characters.`;

      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini timeout')), 8000)
        ),
      ]);

      const generated = response.text?.trim().replace(/"/g, '');
      if (generated) {
        searchQuery = generated.slice(0, 80);
      }
    } catch (geminiErr: any) {
      logEdgeError('mood-playlist', 'gemini', geminiErr);
    }
  }

  // 3. YouTube Data API Call
  const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=15&q=${encodeURIComponent(searchQuery)}&type=video&videoEmbeddable=true&key=${cleanYoutubeKey}`;

  const ytRes = await fetch(ytUrl, { signal: AbortSignal.timeout(8000) });
  if (!ytRes.ok) {
    const errText = await ytRes.text();
    throw new Error(`YouTube API error: ${ytRes.status} ${errText}`);
  }

  const ytData = await ytRes.json();

  // 4. Normalize to Track[]
  const tracks = (ytData.items || []).map((item: any, index: number) => ({
    id: `mood-${index}-${item.id.videoId}`,
    youtubeId: item.id.videoId,
    // Decode HTML entities commonly found in YouTube titles
    title: item.snippet.title
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&'),
    artist: item.snippet.channelTitle,
    album: `${mood} Mix`,
    year: item.snippet.publishedAt.substring(0, 4),
    duration: '0:00',
    coverUrl: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url,
    lyricsSnippet: '',
  }));

  if (tracks.length === 0) {
    throw new Error('No tracks found for this mood.');
  }

  // 5. Update Shared Cache
  serverLruCache.set(cacheKey, tracks, {
    ttlMs: CACHE_TTL_MS,
    staleTtlMs: CACHE_TTL_MS,
    endpoint: 'service-mood',
    tags: ['mood'],
  });

  return tracks;
}
