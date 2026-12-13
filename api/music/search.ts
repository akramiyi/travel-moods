import { searchCatalogTracks } from '../_lib/musicService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const query = String(req.query?.q || '');
    const limit = parseInt(String(req.query?.limit || '15'), 10) || 15;

    const payload = await searchCatalogTracks({
      jamendoClientId: process.env.JAMENDO_CLIENT_ID,
      query,
      limit,
    });

    return res.status(200).json(payload);
  } catch (error: any) {
    console.error('[Music Search API Error]', error);
    return res.status(500).json({
      error: 'Failed to search tracks',
      details: error?.message,
      tracks: [],
    });
  }
}
