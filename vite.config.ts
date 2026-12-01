import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['workflow-logo.svg'],
      manifest: {
        name: 'WorkFlow',
        short_name: 'WorkFlow',
        description: 'Registra ore, pause, straordinari e compensi.',
        theme_color: '#0d1722',
        background_color: '#070d14',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: 'workflow-logo.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
          },
          {
            src: 'workflow-logo.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Registra attività',
            short_name: 'Registra',
            url: '/?tab=reg',
            icons: [{ src: 'workflow-logo.svg', sizes: '192x192', type: 'image/svg+xml' }],
          },
          {
            name: 'Report da inviare',
            short_name: 'Report',
            url: '/?tab=rep',
            icons: [{ src: 'workflow-logo.svg', sizes: '192x192', type: 'image/svg+xml' }],
          },
          {
            name: 'Pagamenti',
            short_name: 'Pagamenti',
            url: '/?tab=payments',
            icons: [{ src: 'workflow-logo.svg', sizes: '192x192', type: 'image/svg+xml' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-api-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 7, // 7 giorni
              },
              networkTimeoutSeconds: 3,
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@supabase')) return 'vendor-supabase'
          if (id.includes('dexie')) return 'vendor-dexie'
          if (id.includes('lucide-react')) return 'vendor-icons'
          if (id.includes('react-dom') || id.includes(`${'/'}react${'/'}`) || id.includes(`${'\\'}react${'\\'}`)) return 'vendor-react'
          if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts'
          return undefined
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})