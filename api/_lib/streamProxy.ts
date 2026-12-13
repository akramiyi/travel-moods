// api/_lib/streamProxy.ts
// Shared SSRF-safe HTTP 206 Partial Content byte-range streaming proxy helper.

import { Readable } from 'node:stream';
import { isAllowedAudioHost } from './musicService.js';

export async function proxyAudioStream(
  rawUrl: string | undefined,
  rangeHeader: string | undefined,
  res: any
) {
  if (!rawUrl || !isAllowedAudioHost(rawUrl)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Invalid or disallowed audio stream URL.' }));
    return;
  }

  const controller = new AbortController();
  const handleClose = () => controller.abort();
  if (typeof res.on === 'function') {
    res.on('close', handleClose);
  }

  try {
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Referer': 'https://www.jiosaavn.com/',
      'Accept': '*/*',
    };
    if (rangeHeader) {
      upstreamHeaders['Range'] = rangeHeader;
    }

    const upstreamRes = await fetch(rawUrl, {
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      res.statusCode = upstreamRes.status || 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Upstream audio status ${upstreamRes.status}` }));
      return;
    }

    // Verify final redirected URL is also on an allowed audio host
    if (upstreamRes.url && !isAllowedAudioHost(upstreamRes.url)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Redirected host is not allowed.' }));
      return;
    }

    const contentType = upstreamRes.headers.get('content-type') || 'audio/mpeg';
    const contentLength = upstreamRes.headers.get('content-length');
    const contentRange = upstreamRes.headers.get('content-range');
    const acceptRanges = upstreamRes.headers.get('accept-ranges') || 'bytes';

    res.statusCode = upstreamRes.status === 206 ? 206 : 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', acceptRanges);
    res.setHeader('Cache-Control', 'public, max-age=300');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstreamRes.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstreamRes.body as any);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Audio stream failed', details: err?.message }));
    }
  }
}