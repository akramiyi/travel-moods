import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import dotenv from 'dotenv';
import { VitePWA } from 'vite-plugin-pwa';

// Load .env.local for local development API keys
dotenv.config({ path: '.env.local' });

import { generateMoodPlaylist } from './api/_lib/moodPlaylist.js';
import { fetchPinterestBoardImages } from './api/_lib/pinterest.js';
import {
  getCatalogTracks,
  searchCatalogTracks,
  resolveBackgroundAudioForTrack,
  fetchSyncedLyrics,
} from './api/_lib/musicService.js';
import { resolveCanvasVideo } from './api/_lib/canvasService.js';
import { proxyAudioStream } from './api/_lib/streamProxy.js';

// Custom plugin to mimic Vercel's API routes locally
const vercelApiPlugin = () => ({
  name: 'vercel-api-plugin',
  configureServer(server: any) {
    server.middlewares.use(async (req: any, res: any, next: any) => {
      const reqUrl = req.url || '';

      if (reqUrl.startsWith('/api/pinterest-board')) {
        try {
          const urlObj = new URL(reqUrl, 'http://localhost');
          const boardUrl = urlObj.searchParams.get('boardUrl') || undefined;
          const images = await fetchPinterestBoardImages(boardUrl);
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify({ images, count: images.length }));
        } catch (e: any) {
          console.error('[Pinterest API Plugin Error]', e);
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e.message, images: [] }));
        }
        return;
      }

      if (reqUrl.startsWith('/api/music/tracks')) {
        try {
          const urlObj = new URL(reqUrl, 'http://localhost');
          const limit = parseInt(urlObj.searchParams.get('limit') || '15', 10) || 15;
          const offset = parseInt(urlObj.searchParams.get('offset') || '0', 10) || 0;
          const tag = urlObj.searchParams.get('tag') || 'all';
          const payload = await getCatalogTracks({
            jamendoClientId: process.env.JAMENDO_CLIENT_ID,
            limit,
            offset,
            tag,
          });
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify(payload));
        } catch (e: any) {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e.message, tracks: [] }));
        }
        return;
      }

      if (reqUrl.startsWith('/api/music/search')) {
        try {
          const urlObj = new URL(reqUrl, 'http://localhost');
          const query = urlObj.searchParams.get('q') || '';
          const limit = parseInt(urlObj.searchParams.get('limit') || '15', 10) || 15;
          const payload = await searchCatalogTracks({
            jamendoClientId: process.env.JAMENDO_CLIENT_ID,
            query,
            limit,
          });
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify(payload));
        } catch (e: any) {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e.message, tracks: [] }));
        }
        return;
      }

      if (reqUrl.startsWith('/api/music/resolve')) {
        try {
          const urlObj = new URL(reqUrl, 'http://localhost');
          const title = urlObj.searchParams.get('title') || '';
          const artist = urlObj.searchParams.get('artist') || '';
          const track = await resolveBackgroundAudioForTrack({
            jamendoClientId: process.env.JAMENDO_CLIENT_ID,
            title,
            artist,
          });
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify({ track }));
        } catch (e: any) {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e.message, track: null }));
        }
        return;
      }

      if (reqUrl.startsWith('/api/music/stream')) {
        const urlObj = new URL(reqUrl, 'http://localhost');
        const rawUrl = urlObj.searchParams.get('url') || undefined;
        const rangeHeader =
          typeof req.headers?.range === 'string' ? req.headers.range : undefined;
        await proxyAudioStream(rawUrl, rangeHeader, res);
        return;
      }

      if (reqUrl.startsWith('/api/music/lyrics')) {
        try {
          const urlObj = new URL(reqUrl, 'http://localhost');
          const title = urlObj.searchParams.get('title') || '';
          const artist = urlObj.searchParams.get('artist') || '';
          const lyrics = await fetchSyncedLyrics(title, artist);
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify(lyrics));
        } catch {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 500;
          res.end(JSON.stringify({ syncedLyrics: null, plainLyrics: null }));
        }
        return;
      }

      if (reqUrl.startsWith('/api/music/canvas')) {
        try {
          const urlObj = new URL(reqUrl, 'http://localhost');
          const trackId = urlObj.searchParams.get('trackId') || urlObj.searchParams.get('id') || '';
          const title = urlObj.searchParams.get('title') || '';
          const artist = urlObj.searchParams.get('artist') || '';
          const result = await resolveCanvasVideo({
            trackId,
            title,
            artist,
            canvasApiBase: process.env.CANVAS_API_BASE,
          });
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify(result));
        } catch {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify({ canvasUrl: null, source: null }));
        }
        return;
      }

      if (reqUrl === '/api/mood-playlist' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk: any) => {
          body += chunk.toString();
        });
        req.on('end', async () => {
          try {
            const data = JSON.parse(body);
            const { mood, place } = data;

            const geminiKey = process.env.GEMINI_API_KEY;
            const youtubeKey = process.env.YOUTUBE_API_KEY;

            const tracks = await generateMoodPlaylist(mood, place, geminiKey, youtubeKey);

            res.statusCode = 200;
            res.end(JSON.stringify({ tracks }));
          } catch (e: any) {
            console.error('[API Plugin Error]', e);
            if (
              e.message.includes('Server misconfiguration') ||
              e.message.includes('Missing mood parameter')
            ) {
              res.statusCode = 400;
            } else if (e.message.includes('No tracks found')) {
              res.statusCode = 404;
            } else {
              res.statusCode = 500;
            }
            res.end(JSON.stringify({ error: e.message }));
          }
        });
        return;
      }
      next();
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
        registerType: 'prompt',
        includeAssets: ['favicon.ico', 'pwa-192x192.png', 'pwa-512x512.png'],
        workbox: {
          skipWaiting: false,
          clientsClaim: false,
          cleanupOutdatedCaches: true,
          navigateFallbackDenylist: [/^\/api\//, /\.html$/],
        },
        manifest: {
          name: 'Travel Moods — Personal Music Player',
          short_name: 'Travel Moods',
          description: 'Travel Moods — Personal Music Player',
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
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
