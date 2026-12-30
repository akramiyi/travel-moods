const PRIMARY_HOST = 'travelmoods.sbs';
const PRIMARY_ORIGIN = `https://${PRIMARY_HOST}`;
const PROBE_TTL_MS = 60_000;

let probeCache: { live: boolean; checkedAt: number } | null = null;

async function isCustomDomainLiveOnCloudflare(): Promise<boolean> {
  const now = Date.now();
  if (probeCache && now - probeCache.checkedAt < PROBE_TTL_MS) {
    return probeCache.live;
  }
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 1400) : null;
    try {
      // Hostinger parking also returns 200 text/plain on /robots.txt, so verify our bundled JSON on Cloudflare Pages
      const res = await fetch(`${PRIMARY_ORIGIN}/ota-bundle.json`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TravelMoods-DomainProbe/1.0',
        },
        ...(controller ? { signal: controller.signal } : {}),
      });
      const server = (res.headers.get('server') || '').toLowerCase();
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      let hasBundleId = false;
      if (res.ok && ct.includes('application/json')) {
        const json = (await res.json().catch(() => null)) as { bundleId?: unknown } | null;
        hasBundleId =
          typeof json?.bundleId === 'string' && json.bundleId.startsWith('tm-');
      }
      const isCloudflareApp = res.ok && !server.includes('hcdn') && hasBundleId;
      probeCache = { live: isCloudflareApp, checkedAt: now };
      return isCloudflareApp;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    probeCache = { live: false, checkedAt: now };
    return false;
  }
}

function shouldRedirectLegacyPageRequest(req: Request, url: URL): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  // www.travelmoods.sbs canonical 301 is handled at Edge by Cloudflare Zone Redirect Rule.
  // Keep middleware strictly for travel-moods.pages.dev HTML navigation until Bulk Redirects (B2) is configured.
  const host = url.hostname.toLowerCase();
  if (host !== 'travel-moods.pages.dev') {
    return false;
  }
  if (url.searchParams.get('noredirect') === '1') return false;

  const p = url.pathname;
  // Never break existing installed APK/PWA OTA manifests, API calls, or static asset fetches
  if (
    p.startsWith('/api/') ||
    p.startsWith('/updates/') ||
    p.startsWith('/assets/') ||
    p.startsWith('/__tm_edge_cache/')
  ) {
    return false;
  }
  if (
    /\.(js|mjs|css|map|json|webmanifest|xml|txt|png|jpg|jpeg|webp|svg|ico|woff2?|mp4|m4v|mp3)$/i.test(
      p
    )
  ) {
    return false;
  }
  return true;
}

export async function onRequest(context: {
  request: Request;
  env?: Record<string, string | undefined>;
  next: () => Promise<Response>;
}): Promise<Response> {
  const url = new URL(context.request.url);
  if (!shouldRedirectLegacyPageRequest(context.request, url)) {
    return context.next();
  }

  if (context.env?.DISABLE_DOMAIN_REDIRECT === '1') {
    return context.next();
  }

  const forceRedirect = context.env?.FORCE_DOMAIN_REDIRECT === '1';
  const live = forceRedirect || (await isCustomDomainLiveOnCloudflare());
  if (!live) {
    return context.next();
  }

  const destPath = url.pathname === '/' ? '/music' : url.pathname;
  const target = `${PRIMARY_ORIGIN}${destPath}${url.search}`;
  return new Response(null, {
    status: 301,
    headers: {
      Location: target,
      'Cache-Control': 'no-store',
    },
  });
}
