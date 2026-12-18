import type { EdgeEnv } from './edgeHandlers.js';

export async function runEdgeHandlerInNode(
  req: any,
  res: any,
  fn: (request: Request, env: EdgeEnv) => Promise<Response>
) {
  try {
    const proto = req.headers?.['x-forwarded-proto'] || 'https';
    const host = req.headers?.host || 'localhost';
    const rawUrl = String(req.url || '/');
    const fullUrl = rawUrl.startsWith('http') ? rawUrl : `${proto}://${host}${rawUrl}`;

    const headers = new Headers();
    if (req.headers) {
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }
    }

    const request = new Request(fullUrl, {
      method: req.method || 'GET',
      headers,
    });
    const env: EdgeEnv = typeof process !== 'undefined' ? (process.env as EdgeEnv) : {};
    const response = await fn(request, env);

    response.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'transfer-encoding') {
        res.setHeader(key, value);
      }
    });
    const text = await response.text();
    return res.status(response.status).send(text);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
