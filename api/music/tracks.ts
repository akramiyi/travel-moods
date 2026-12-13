import { getCatalogTracks } from '../_lib/musicService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const limit = parseInt(String(req.query?.limit || '15'), 10) || 15;
    const offset = parseInt(String(req.query?.offset || '0'), 10) || 0;
    const tag = String(req.query?.tag || 'all');

    const payload = await getCatalogTracks({
      jamendoClientId: process.env.JAMENDO_CLIENT_ID,
      limit,
      offset,
      tag,
    });

    return res.status(200).json(payload);
  } catch (error: any) {
    console.error('[Music Tracks API Error]', error);
    return res.status(500).json({
      error: 'Failed to load music tracks',
      details: error?.message,
      tracks: [],
    });
  }
}
