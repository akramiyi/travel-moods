import { resolveBackgroundAudioForTrack } from '../_lib/musicService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const title = String(req.query?.title || '');
    const artist = String(req.query?.artist || '');

    if (!title.trim()) {
      return res.status(400).json({ error: 'Missing title parameter', track: null });
    }

    const track = await resolveBackgroundAudioForTrack({
      jamendoClientId: process.env.JAMENDO_CLIENT_ID,
      title,
      artist,
    });

    return res.status(200).json({ track });
  } catch (error: any) {
    console.error('[Music Resolve API Error]', error);
    return res.status(500).json({ error: 'Failed to resolve audio stream', track: null });
  }
}
