import { proxyAudioStream } from '../_lib/streamProxy.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const rawUrl = typeof req.query?.url === 'string' ? req.query.url : undefined;
  const rangeHeader =
    typeof req.headers?.range === 'string' ? req.headers.range : undefined;

  await proxyAudioStream(rawUrl, rangeHeader, res);
}
