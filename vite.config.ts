import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative Pfade: läuft unter github.io/<repo>/ und später auch in Capacitor.
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Dart Scorer',
        short_name: 'Darts',
        description: 'Dart-Zähler mit Checkout-Vorschlägen und Kameraerkennung',
        lang: 'de',
        display: 'standalone',
        start_url: './',
        scope: './',
        background_color: '#14181c',
        theme_color: '#14181c',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
