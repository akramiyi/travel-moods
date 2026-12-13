import { generateMoodPlaylist } from './_lib/moodPlaylist.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  let bodyObj: any = req.body;
  if (typeof bodyObj === 'string') {
    try {
      bodyObj = JSON.parse(bodyObj);
    } catch {
      bodyObj = {};
    }
  }

  const { mood, place } = bodyObj || {};

  try {
    const geminiKey = process.env.GEMINI_API_KEY;
    const youtubeKey = process.env.YOUTUBE_API_KEY;

    const tracks = await generateMoodPlaylist(mood, place, geminiKey, youtubeKey);
    return res.status(200).json({ tracks });
  } catch (error: any) {
    const msg = error?.message || 'Failed to generate Mood Mix.';
    if (msg.includes('Server misconfiguration')) {
      return res.status(503).json({
        error: msg,
        code: 'MISSING_API_KEYS',
      });
    }
    if (msg.includes('Missing mood parameter')) {
      return res.status(400).json({ error: msg, code: 'BAD_REQUEST' });
    }
    if (msg.includes('No tracks found')) {
      return res.status(404).json({ error: msg, code: 'NO_TRACKS' });
    }
    console.error('[Mood Mix Error]', error);
    return res.status(500).json({ error: 'Failed to generate Mood Mix.', details: msg });
  }
}
