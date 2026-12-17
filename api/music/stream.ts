// api/music/stream.ts
// Vercel Edge streaming proxy: avoids the 60s Node Serverless truncation limit and handles HTTP 206 byte ranges cleanly.
import { isAllowedAudioHost } from '../_lib/musicService.js';

export const config = {
  runtime: 'edge',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const reqUrl = new URL(req.url);
  const rawUrl = reqUrl.searchParams.get('url') || undefined;
  if (!rawUrl || !isAllowedAudioHost(rawUrl)) {
    return new Response(JSON.stringify({ error: 'Invalid or disallowed audio stream URL.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Referer: 'https://www.jiosaavn.com/',
    Accept: '*/*',
  };
  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    upstreamHeaders['Range'] = rangeHeader;
  }

  try {
    const upstreamRes = await fetch(rawUrl, {
      method: req.method,
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: req.signal,
    });

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return new Response(
        JSON.stringify({ error: `Upstream audio status ${upstreamRes.status}` }),
        {
          status: upstreamRes.status || 502,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    if (upstreamRes.url && !isAllowedAudioHost(upstreamRes.url)) {
      return new Response(JSON.stringify({ error: 'Redirected host is not allowed.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const headers = new Headers();
    headers.set('Content-Type', upstreamRes.headers.get('content-type') || 'audio/mp4');
    headers.set('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
    headers.set('Cache-Control', 'public, max-age=300');
    const contentLength = upstreamRes.headers.get('content-length');
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentLength) headers.set('Content-Length', contentLength);
    if (contentRange) headers.set('Content-Range', contentRange);

    return new Response(req.method === 'HEAD' ? null : upstreamRes.body, {
      status: upstreamRes.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return new Response(null, { status: 499 });
    }
    return new Response(
      JSON.stringify({ error: 'Audio stream failed', details: err?.message }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
