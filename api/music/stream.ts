// api/music/stream.ts
import { proxyAudioStream } from '../_lib/streamProxy.js';

export const config = {
  maxDuration: 60, // Vercel serverless function timeout
};

export default async function handler(req: any, res: any) {
  // Sirf GET aur HEAD requests allow karein
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  // URL query parameter se stream link nikaalein
  const rawUrl = typeof req.query?.url === 'string' ? req.query.url : undefined;

  // Browser ke Range header ko nikaalein (seeking ke liye zaroori)
  const rangeHeader =
    typeof req.headers?.range === 'string' ? req.headers.range : undefined;

  // Request ko shared proxy helper ko pass kar dein
  await proxyAudioStream(rawUrl, rangeHeader, res);
}