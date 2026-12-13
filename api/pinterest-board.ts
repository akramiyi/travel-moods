import { fetchPinterestBoardImages } from './_lib/pinterest.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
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

  const boardUrl =
    (bodyObj && bodyObj.boardUrl) ||
    req.query?.boardUrl ||
    process.env.PINTEREST_BOARD_URL ||
    '[APNA_PINTEREST_BOARD_URL_YAHAN_DALEIN]';

  try {
    const images = await fetchPinterestBoardImages(boardUrl);
    return res.status(200).json({ images, count: images.length });
  } catch (error: any) {
    console.error('[Pinterest Board API Error]', error);
    return res.status(200).json({
      images: [],
      count: 0,
      fallback: true,
      message: error?.message || 'Using fallback wallpapers',
    });
  }
}
