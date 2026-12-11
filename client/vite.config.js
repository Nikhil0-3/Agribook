import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_NAME } from './src/lib/brand.ts';

function htmlTitlePlugin() {
  return {
    name: 'agribook-html-title',
    transformIndexHtml(html) {
      return html.replace(/<title>.*?<\/title>/, `<title>${APP_NAME}</title>`);
    }
  };
}

export default defineConfig({
  plugins: [
    htmlTitlePlugin(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      workbox: {
        cacheId: 'agribook-v6',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        importScripts: ['/push-sw.js'],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: ['**/brand/logo-source.png', '**/assets/LazyChart-*.js'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/assets/LazyChart-'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'lazy-chart-runtime-v1',
              expiration: {
                maxEntries: 5,
                maxAgeSeconds: 30 * 24 * 60 * 60
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: ({ url }) =>
              (url.pathname.startsWith('/api/v1/cycles') || url.pathname.startsWith('/api/v1/crops')) &&
              !url.pathname.includes('/ledger') &&
              !url.pathname.includes('/pnl') &&
              !url.pathname.includes('/orchard-summary'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cycles-cache-v4',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 24 * 60 * 60
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/v1/expenses'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-expenses-cache-v4',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 24 * 60 * 60
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/v1/attendance'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-attendance-cache-v4',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 24 * 60 * 60
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/v1/market'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-market-cache-v4',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 24 * 60 * 60
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      },
      manifest: {
        name: APP_NAME,
        short_name: 'AgriBook',
        description: 'Farm accounting, partnerships, labour wages, and market intelligence',
        theme_color: '#1F5B3A',
        background_color: '#FAF8F3',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        lang: 'mr-IN',
        dir: 'ltr',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: '/icons/apple-touch-icon-180.png',
            sizes: '180x180',
            type: 'image/png',
            purpose: 'any'
          }
        ]
      }
    })
  ],
    server: {
    port: 5173,
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': 'http://localhost:3000',
      '/uploads': 'http://localhost:3000'
    }
  },

  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-query': ['@tanstack/react-query', '@tanstack/react-query-persist-client', 'zustand'],
          'vendor-i18n': ['i18next', 'react-i18next']
        }
      }
    }
  }
});
