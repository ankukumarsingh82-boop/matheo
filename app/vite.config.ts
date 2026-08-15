import fs from 'fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { VitePWA } from 'vite-plugin-pwa';

const appPackage = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as {
  version?: string;
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');

  return {
  define: {
    __APP_VERSION__: JSON.stringify(appPackage.version ?? '0.0.0'),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      workbox: {
        // Required with injectRegister: false — otherwise new SW can sit in "waiting"
        // and Safari keeps serving a stale precached shell (Private Browsing has no SW).
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Always fetch fresh HTML so new deploys are not hidden behind precache.
        globPatterns: ['**/*.{js,css,ico,svg,woff,woff2,ttf,webmanifest}'],
        globIgnores: ['**/matheo-logo.png', '**/auth-study-photo.png'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        navigationPreload: true,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'vedora-pages',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 },
            },
          },
        ],
      },
      manifest: {
        id: '/app',
        name: 'Vedora',
        short_name: 'Vedora',
        description: 'Adaptive NCERT math practice, notes, mocks, and solver workflows.',
        theme_color: '#0f6353',
        background_color: '#faf7f0',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/app',
        scope: '/',
        icons: [
          {
            src: '/pwa-icon.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    port: Number(env.VITE_DEV_PORT) || 5173,
    strictPort: true,
    host: true,
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok.io'],
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        timeout: 600_000,
        proxyTimeout: 600_000,
        configure(proxy) {
          proxy.on('error', (_err, _req, res) => {
            const socket = res as { writeHead?: (code: number, headers: Record<string, string>) => void; headersSent?: boolean; end?: (body: string) => void };
            if (!socket.writeHead || socket.headersSent) return;
            socket.writeHead(502, { 'Content-Type': 'application/json' });
            socket.end(JSON.stringify({
              error: {
                message: 'Could not reach the worksheet API. Make sure the backend is running on port 4000, then retry.',
              },
            }));
          });
        },
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // 큰 의존성은 별도 chunk 로 분리 — 모바일 첫 진입 부담 완화 + 캐시 hit 향상.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/[\\/]node_modules[\\/](react|react-dom|react-router-dom)[\\/]/.test(id)) return 'vendor-react';
          if (id.includes('/node_modules/@tanstack/react-query/')) return 'vendor-query';
          if (id.includes('/node_modules/recharts/')) return 'vendor-charts';
          if (id.includes('/node_modules/lucide-react/')) return 'vendor-icons';
          if (id.includes('/node_modules/@sentry/react/')) return 'vendor-sentry';
        },
      },
    },
  },
};
});
