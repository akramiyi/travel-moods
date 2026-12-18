// api/music/stream.ts
// Vercel Edge streaming proxy: avoids the 60s Node Serverless truncation limit and handles HTTP 206 byte ranges + HEAD cleanly for ExoPlayer.
import { isAllowedAudioHost } from '../_lib/musicService.js';

export const config = {
  runtime: 'edge',
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

function jsonError(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonError({ error: 'Method Not Allowed' }, 405);
  }

  const reqUrl = new URL(req.url);
  const rawUrl = reqUrl.searchParams.get('url') || undefined;
  if (!rawUrl || !isAllowedAudioHost(rawUrl)) {
    return jsonError({ error: 'Invalid or disallowed audio stream URL.' }, 400);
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
    let upstreamRes = await fetch(rawUrl, {
      method: req.method,
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: req.signal,
    });

    // If upstream CDN blocks HEAD or omits Content-Length on HEAD, probe with GET Range: bytes=0-0
    let probedTotalLength: string | null = null;
    if (
      req.method === 'HEAD' &&
      ((!upstreamRes.ok && upstreamRes.status !== 206) || !upstreamRes.headers.get('content-length'))
    ) {
      const probeRes = await fetch(rawUrl, {
        method: 'GET',
        headers: { ...upstreamHeaders, Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: req.signal,
      });
      if (probeRes.ok || probeRes.status === 206) {
        const cr = probeRes.headers.get('content-range');
        if (cr && cr.includes('/')) {
          const total = cr.split('/')[1]?.trim();
          if (total && total !== '*') probedTotalLength = total;
        }
        if (!probedTotalLength) {
          probedTotalLength = probeRes.headers.get('content-length');
        }
        await probeRes.body?.cancel().catch(() => {});
        upstreamRes = probeRes;
      }
    }

    if (upstreamRes.status === 416) {
      return new Response(null, {
        status: 416,
        headers: {
          ...CORS_HEADERS,
          'Content-Range': upstreamRes.headers.get('content-range') || 'bytes */*',
        },
      });
    }

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return jsonError(
        { error: `Upstream audio status ${upstreamRes.status}` },
        upstreamRes.status >= 400 && upstreamRes.status < 500 ? upstreamRes.status : 502
      );
    }

    if (upstreamRes.url && !isAllowedAudioHost(upstreamRes.url)) {
      return jsonError({ error: 'Redirected host is not allowed.' }, 403);
    }

    const headers = new Headers(CORS_HEADERS);
    headers.set('Content-Type', upstreamRes.headers.get('content-type') || 'audio/mp4');
    headers.set('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
    headers.set('Cache-Control', 'public, max-age=300');

    const contentLength =
      req.method === 'HEAD' && probedTotalLength
        ? probedTotalLength
        : upstreamRes.headers.get('content-length');
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentLength) headers.set('Content-Length', contentLength);
    if (req.method !== 'HEAD' && contentRange) headers.set('Content-Range', contentRange);

    return new Response(req.method === 'HEAD' ? null : upstreamRes.body, {
      status: req.method === 'HEAD' ? 200 : upstreamRes.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return new Response(null, { status: 499, headers: CORS_HEADERS });
    }
    return jsonError({ error: 'Audio stream failed', details: err?.message }, 502);
  }
}
