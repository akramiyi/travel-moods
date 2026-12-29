import { resolveCanvasVideo } from '../_lib/canvasService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const trackId = String(req.query?.trackId || req.query?.id || '');
    const title = String(req.query?.title || '');
    const artist = String(req.query?.artist || '');
    const trackViewUrl = String(req.query?.tv || '');

    const result = await resolveCanvasVideo({
      trackId,
      title,
      artist,
      trackViewUrl: trackViewUrl || undefined,
      canvasApiBase: process.env.CANVAS_API_BASE,
    });
    return res.status(200).json(result);
  } catch (error: any) {
    console.error('[Canvas API Error]', error);
    return res.status(200).json({ canvasUrl: null, source: null });
  }
}
