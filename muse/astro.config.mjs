// @ts-check
import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwind from '@tailwindcss/vite'
import { AstroPWAIntegration as AstroPWA } from '@vite-pwa/astro'

// Served under oriz.in/apps/chat/muse/. The chat build copies this output next to its own pages.
const base = '/apps/chat/muse'

export default defineConfig({
  site: 'https://oriz.in',
  base,
  outDir: '../site/dist/muse',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    react(),
    sitemap(),
    AstroPWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'oriz Muse',
        short_name: 'Muse',
        id: `${base}/`,
        start_url: `${base}/`,
        scope: `${base}/`,
        display: 'standalone',
        orientation: 'any',
        lang: 'en',
        dir: 'ltr',
        description: 'A romantic writing atelier in your browser — generate stories, poems, lyrics, blogs & essays, continue drafts, restyle prose. 100% client-side, no signup.',
        categories: ['productivity'],
        background_color: '#ffffff',
        theme_color: '#171717',
        icons: [
          { src: `${base}/icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-256.png`, sizes: '256x256', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-384.png`, sizes: '384x384', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: `${base}/icons/icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        screenshots: [
          { src: `${base}/screenshots/desktop.png`, sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: 'oriz Muse — desktop' },
          { src: `${base}/screenshots/mobile.png`, sizes: '390x844', type: 'image/png', label: 'oriz Muse — mobile' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff,woff2}'],
        navigateFallback: `${base}/`,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/([a-z0-9-]+\.)?pollinations\.ai\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ai-pollinations',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/([a-z0-9-]+\.)?g4f\.(dev|icu)\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ai-g4f',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  vite: {
    plugins: [tailwind()],
  },
})
