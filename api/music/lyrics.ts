import { fetchSyncedLyrics } from '../_lib/musicService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const title = String(req.query?.title || '');
    const artist = String(req.query?.artist || '');

    if (!title.trim()) {
      return res.status(400).json({ error: 'Missing title parameter' });
    }

    const lyrics = await fetchSyncedLyrics(title, artist);
    return res.status(200).json(lyrics);
  } catch (error: any) {
    console.error('[Lyrics API Error]', error);
    return res.status(500).json({ syncedLyrics: null, plainLyrics: null });
  }
}
