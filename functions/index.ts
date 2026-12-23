// Temporary root (/) workaround handler for Cloudflare Pages:
// Preserves query/hash params and directs visitors cleanly to /music with a manual fallback button.
export async function onRequest(context: { request: Request }): Promise<Response> {
  const url = new URL(context.request.url);
  const target = `/music${url.search}`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="refresh" content="0;url=${target.replace(/"/g, '&quot;')}" />
    <title>Travel Moods — Continue to Music</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #0a0a0a;
        color: #ffffff;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        padding: 24px;
      }
      .card {
        max-width: 400px;
        width: 100%;
        background: #141414;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 20px;
        padding: 28px 24px;
        text-align: center;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7);
      }
      h1 {
        margin: 0 0 8px;
        font-size: 22px;
        font-weight: 800;
      }
      p {
        margin: 0 0 22px;
        font-size: 13px;
        line-height: 1.5;
        color: #b3b3b3;
      }
      a.btn {
        display: inline-block;
        padding: 12px 26px;
        border-radius: 9999px;
        background: #1ed760;
        color: #000000;
        font-size: 14px;
        font-weight: 800;
        text-decoration: none;
      }
    </style>
    <script>
      (function () {
        var next = '/music' + window.location.search + window.location.hash;
        window.location.replace(next);
      })();
    </script>
  </head>
  <body>
    <main class="card">
      <h1>Travel Moods</h1>
      <p>Personal Music Player — redirecting you to the player.</p>
      <a class="btn" href="${target.replace(/"/g, '&quot;')}">Continue to Music</a>
    </main>
  </body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
