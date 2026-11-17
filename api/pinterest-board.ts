import { fetchPinterestBoardImages } from '../src/server/pinterest';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const boardUrl =
    (req.body && req.body.boardUrl) ||
    req.query?.boardUrl ||
    process.env.PINTEREST_BOARD_URL ||
    '[APNA_PINTEREST_BOARD_URL_YAHAN_DALEIN]';

  try {
    const images = await fetchPinterestBoardImages(boardUrl);
    return res.status(200).json({ images, count: images.length });
  } catch (error: any) {
    console.error('[Pinterest Board API Error]', error);
    return res.status(500).json({
      error: 'Failed to fetch Pinterest board images',
      details: error.message,
      images: [],
    });
  }
}
