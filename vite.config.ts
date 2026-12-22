import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: '/Kapi-HTTPS-PwA/',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icon.svg',
          'icon-maskable.svg',
          'apple-touch-icon.png',
          'pwa-192.png',
          'pwa-512.png',
          'pwa-maskable-512.png',
        ],
        manifest: {
          id: '/',
          name: 'KapiKluska WMS',
          short_name: 'KapiKluska',
          description: 'System magazynowy offline-first: Paczki (T1/MRN) i Global (Gate CFS).',
          lang: 'pl',
          theme_color: '#0B0E12',
          background_color: '#0B0E12',
          display: 'standalone',
          start_url: '/Kapi-HTTPS-PwA/',
          scope: '/Kapi-HTTPS-PwA/',
          orientation: 'portrait-primary',
          icons: [
            {
              src: '/Kapi-HTTPS-PwA/pwa-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/Kapi-HTTPS-PwA/pwa-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/Kapi-HTTPS-PwA/pwa-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/__\//],
          globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,gz}'],
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'sync-tesseract-and-assets',
        buildStart(): void {
          const rootDir = import.meta.dirname;
          const publicDir = path.resolve(rootDir, 'public/tesseract');
          fs.mkdirSync(publicDir, { recursive: true });
          const pairs: Array<[string, string]> = [
            ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
            ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
            ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
            ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'],
            ['node_modules/tesseract.js-core/tesseract-core.wasm.js', 'tesseract-core.wasm.js'],
            ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
          ];
          for (const [srcRel, dstName] of pairs) {
            const src = path.resolve(rootDir, srcRel);
            const dst = path.join(publicDir, dstName);
            if (!fs.existsSync(src)) continue;
            const srcStat = fs.statSync(src);
            if (fs.existsSync(dst)) {
              const dstStat = fs.statSync(dst);
              if (dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) continue;
            }
            fs.copyFileSync(src, dst);
          }
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const rootDir = import.meta.dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 950,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) return 'vendor-react';
            if (id.includes('/lucide-react/')) return 'vendor-lucide';
            if (id.includes('/dexie/')) return 'vendor-dexie';
            if (id.includes('/tesseract.js/')) return 'vendor-tesseract';
            if (id.includes('/fflate/')) return 'vendor-fflate';
            if (id.includes('/@firebase/') || id.includes('/firebase/')) return 'vendor-firebase';
            if (id.includes('/@zxing/')) return 'vendor-zxing';
            if (id.includes('/bwip-js/')) return 'vendor-bwip';
            if (id.includes('/chart.js/')) return 'vendor-chart';
            if (id.includes('/jsbarcode/') || id.includes('/qrcode/')) return 'vendor-codes';
            return 'vendor';
          },
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
