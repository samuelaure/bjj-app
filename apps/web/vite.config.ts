import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Updates apply on next load without asking: reception staff should never see a "new
      // version available" prompt they don't understand.
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png', 'theme-init.js'],
      manifest: {
        // Placeholder name until the gym's branding is decided (open decision, plan §7).
        name: 'BJJ Academia',
        short_name: 'BJJ',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#1b1a17',
        theme_color: '#1b1a17',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Never cache API responses in the service worker: they are per-user and per-gym, and a
        // cached response could show one user's data after another logs in on the same tablet.
        // Offline check-in (Release 2) will use an explicit IndexedDB queue, not HTTP caching.
        navigateFallbackDenylist: [/^\/api\//],
        // The app's font ships with it (self-hosted Archivo), so it works offline on the mat.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    port: 5173,
    // Same-origin in dev too, so the cookie and Origin check behave exactly as in production.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
