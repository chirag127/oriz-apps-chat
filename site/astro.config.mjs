// @ts-check
import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { AstroPWAIntegration as VitePWA } from '@vite-pwa/astro'

// Served under oriz.in/apps/chat/. Manifest icon paths must start with the base, or vite-pwa resolves them from the drive root.
const base = '/apps/chat'

export default defineConfig({
  site: 'https://oriz.in',
  base,
  output: 'static',
  integrations: [
    react(),
    sitemap(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'robots.txt', 'icons/icon.svg'],
      manifest: {
        name: 'oriz Chat',
        short_name: 'Chat',
        id: `${base}/`,
        start_url: `${base}/`,
        scope: `${base}/`,
        display: 'standalone',
        orientation: 'any',
        lang: 'en',
        dir: 'ltr',
        categories: ['productivity'],
        description:
          'Free multi-turn AI chat in your browser — model picker, markdown, presets, history, export. 100% client-side.',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: `${base}/icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-256.png`, sizes: '256x256', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-384.png`, sizes: '384x384', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${base}/icons/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: `${base}/icons/icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        screenshots: [
          {
            src: `${base}/screenshots/desktop.png`,
            sizes: '1280x800',
            type: 'image/png',
            form_factor: 'wide',
            label: 'oriz Chat on desktop',
          },
          {
            src: `${base}/screenshots/mobile.png`,
            sizes: '390x844',
            type: 'image/png',
            label: 'oriz Chat on mobile',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,css,js,svg,png,ico,txt,webmanifest,woff,woff2}'],
        // The in-browser model runtime is about 6 MiB. Load it only when a visitor uses it, never precache it.
        globIgnores: ['**/_astro/lib.*.js', '**/_astro/llm.worker-*.js'],
        navigateFallback: `${base}/`,
        // muse and persona are separate builds under the same base. Do not answer their pages with the chat shell.
        navigateFallbackDenylist: [/^\/apps\/chat\/(muse|persona)\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/([a-z0-9-]+\.)?(pollinations\.ai|deepinfra\.com|puter\.com|g4f\.dev)\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'oriz-chat-ai',
              networkTimeoutSeconds: 20,
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
})
