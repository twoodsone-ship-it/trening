import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'IronForge: Умная Прогрессия',
        short_name: 'IronForge',
        description: 'PWA-трекер тренировок с умной двойной прогрессией нагрузок',
        theme_color: '#101012',
        background_color: '#101012',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === 'raw.githubusercontent.com' && url.pathname.includes('/media/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ironforge-exercise-media',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 140, maxAgeSeconds: 60 * 60 * 24 * 180 }
            }
          },
          {
            urlPattern: ({ url }) => url.hostname === 'media1.tenor.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'ironforge-exercise-media',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 140, maxAgeSeconds: 60 * 60 * 24 * 180 }
            }
          }
        ]
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
          }
          if (id.includes('src/data/exerciseCatalog')) return 'exercise-catalog';
        }
      }
    }
  }
});
