/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// '/' locally; '/sante/' for the GitHub Pages guest demo (set VITE_BASE in the build).
const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  base,
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      // API_PROXY lets scripts/demo-recorder.mjs sit in between to capture guest-demo data.
      '/api': process.env.API_PROXY ?? 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
      '/socket.io': { target: 'http://localhost:4000', ws: true },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Long-lived vendor chunks so app deploys do not invalidate the heavy libraries.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom', 'react-redux', '@reduxjs/toolkit'],
          mui: ['@mui/material', '@emotion/react', '@emotion/styled'],
          charts: ['recharts'],
          maps: ['leaflet', 'react-leaflet'],
          motion: ['framer-motion'],
          i18n: ['i18next', 'react-i18next'],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/*.svg', 'offline.html'],
      manifest: {
        name: 'SANTHE – Gadag quick commerce',
        short_name: 'SANTHE',
        description: 'Groceries and daily essentials from SANTHE stores and trusted Gadag shops, delivered fast.',
        lang: 'en-IN',
        theme_color: '#1F5D3A',
        background_color: '#FBF6EC',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        categories: ['shopping', 'food'],
        icons: [
          { src: `${base}icons/icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: `${base}icons/maskable.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'My orders', url: `${base}orders` },
          { name: 'Delivery partner', url: `${base}delivery` },
          { name: 'Shop dashboard', url: `${base}retailer` },
        ],
      },
      workbox: {
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/^\/api/, /^\/uploads/, /^\/socket\.io/],
        importScripts: [`${base}push-sw.js`],
        runtimeCaching: [
          {
            // Only non-personal catalogue reads are cached (never /catalog/home or /catalog/me, which carry
            // per-user data), and the network is always tried first so prices stay current.
            urlPattern: ({ url }) =>
              /^\/api\/v1\/catalog\/(categories|brands|products|shops|search)/.test(url.pathname),
            handler: 'NetworkFirst',
            options: { cacheName: 'catalog', networkTimeoutSeconds: 4, expiration: { maxEntries: 200, maxAgeSeconds: 3600 } },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/uploads'),
            handler: 'CacheFirst',
            options: { cacheName: 'images', expiration: { maxEntries: 400, maxAgeSeconds: 7 * 86400 } },
          },
          {
            // Product photos (Pexels CDN during development).
            urlPattern: ({ url }) => url.hostname === 'images.pexels.com',
            handler: 'CacheFirst',
            options: { cacheName: 'product-photos', expiration: { maxEntries: 400, maxAgeSeconds: 30 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url }) => url.hostname.endsWith('tile.openstreetmap.org'),
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 300, maxAgeSeconds: 7 * 86400 } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  test: { environment: 'jsdom', globals: true, setupFiles: ['src/test/setup.ts'], css: false },
});
