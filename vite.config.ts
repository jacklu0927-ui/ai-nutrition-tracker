import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [react(), tailwind(), VitePWA({
    registerType: 'prompt',
    manifest: {
      id: './', name: 'AI 飲食管理', short_name: '飲食管理', lang: 'zh-Hant-TW',
      display: 'standalone', scope: './', start_url: './',
      theme_color: '#f4f7f4', background_color: '#f4f7f4',
      icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      clientsClaim: true,
      globPatterns: ['**/*.{html,js,css,svg,png}'],
      navigateFallback: 'index.html',
    },
  })],
})
