import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { Readable } from 'node:stream';
import { defineConfig } from 'vite';
import dotenv from 'dotenv';
import { VitePWA } from 'vite-plugin-pwa';

// Load .env.local for local development API keys
dotenv.config({ path: '.env.local' });

import { routeApiRequest } from './api/_lib/edgeHandlers.js';

// Unified dev middleware delegating /api/* to the same handler as Cloudflare Pages Functions
const vercelApiPlugin = () => ({
  name: 'vercel-api-plugin',
  configureServer(server: any) {
    server.middlewares.use(async (req: any, res: any, next: any) => {
      const reqUrl = req.url || '';
      const urlPath = reqUrl.split('?')[0];
      if (
        !urlPath.startsWith('/api/') ||
        urlPath.startsWith('/api/_lib/') ||
        /\.(ts|tsx|js|mjs|jsx|css|map)$/.test(urlPath)
      ) {
        return next();
      }

      try {
        const method = String(req.method || 'GET').toUpperCase();
        let bodyBytes: Buffer | undefined;
        if (method !== 'GET' && method !== 'HEAD') {
          const chunks: Buffer[] = [];
          await new Promise<void>((resolve, reject) => {
            req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
            req.on('end', () => resolve());
            req.on('error', reject);
          });
          if (chunks.length > 0) bodyBytes = Buffer.concat(chunks);
        }

        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers || {})) {
          if (typeof v === 'string') headers.set(k, v);
          else if (Array.isArray(v)) headers.set(k, v.join(', '));
        }

        const webReq = new Request(`http://localhost:3000${reqUrl}`, {
          method,
          headers,
          ...(bodyBytes ? { body: new Uint8Array(bodyBytes) } : {}),
        });

        const webRes = await routeApiRequest(
          webReq,
          process.env as Record<string, string | undefined>
        );

        res.statusCode = webRes.status;
        webRes.headers.forEach((value, key) => {
          res.setHeader(key, value);
        });

        if (!webRes.body || method === 'HEAD') {
          res.end();
          return;
        }

        const nodeStream = Readable.fromWeb(webRes.body as any);
        nodeStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        nodeStream.pipe(res);
      } catch (e: any) {
        console.error('[Dev API Plugin Error]', e);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: e?.message || 'Dev API error' }));
        }
      }
    });
  },
});

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      vercelApiPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: null,
        includeAssets: ['favicon.ico', 'pwa-192x192.png', 'pwa-512x512.png'],
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globIgnores: ['updates/**', 'ota-bundle.json'],
          navigateFallbackDenylist: [/^\/api\//, /^\/updates\//, /^\/assets\//, /\.html$/],
        },
        manifest: {
          id: '/music',
          name: 'Travel Moods — Personal Music Player',
          short_name: 'Travel Moods',
          description: 'Travel Moods — Personal Music Player',
          start_url: '/music',
          scope: '/',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (!normalized.includes('/node_modules/')) return undefined;
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)) {
              return 'react-vendor';
            }
            if (normalized.includes('/node_modules/@supabase/')) {
              return 'supabase-vendor';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'icons-vendor';
            }
            if (
              normalized.includes('/node_modules/@capacitor/') ||
              normalized.includes('/node_modules/@capawesome/') ||
              normalized.includes('/node_modules/@capgo/')
            ) {
              return 'capacitor-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
