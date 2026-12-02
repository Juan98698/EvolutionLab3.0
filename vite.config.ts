/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { visualizer } from 'rollup-plugin-visualizer';
import { fileURLToPath } from 'node:url';
import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import foodSearch from './api/food-search';
import type { Plugin } from 'vite';
import type { VercelResponse } from './api/_lib/types';
import { FOOD_OCR_LANGUAGE_DIRECTORY } from './src/lib/foodOcrAssets';

function foodOcrModelPlugin(): Plugin {
  const trainedFile = createRequire(import.meta.url).resolve('@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz');
  const route = `${FOOD_OCR_LANGUAGE_DIRECTORY}/spa.traineddata.gz`;
  return {
    name: 'food-ocr-model',
    configureServer(server) {
      server.middlewares.use(route, (_request, response) => {
        response.setHeader('Content-Type', 'application/gzip');
        createReadStream(trainedFile).pipe(response);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: route.slice(1), source: readFileSync(trainedFile) });
    },
  };
}

function foodSearchDevPlugin(): Plugin {
  return {
    name: 'food-search-dev-plugin',
    configureServer(server) {
      server.middlewares.use('/api/food-search', async (req, res) => {
        const parameters = new URL(req.url ?? '/', 'http://localhost').searchParams;
        const query = Object.fromEntries([...new Set(parameters.keys())].map(key => {
          const values = parameters.getAll(key);
          return [key, values.length === 1 ? values[0] : values];
        }));
        const response: VercelResponse = {
          setHeader: (name, value) => { res.setHeader(name, value); },
          status: code => { res.statusCode = code; return response; },
          end: () => { res.end(); return response; },
          json: data => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
            return response;
          },
        };
        await foodSearch({ method: req.method, headers: req.headers, query, body: undefined }, response);
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: process.env.EVOLUTION_E2E === '1' ? [{ find: /(?:\.\.\/)*lib\/supabaseClient$|^\.\/supabaseClient$/, replacement: fileURLToPath(new URL('./e2e/support/supabaseClient.ts', import.meta.url)) }] : [],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-dom/client',
      'react-router-dom',
      '@sentry/react',
      '@supabase/supabase-js'
    ],
  },
  plugins: [
    react(),
    {
      name: 'evolutionlab-deployment',
      transformIndexHtml() {
        const deployment = process.env.VERCEL_DEPLOYMENT_ID;
        if (!deployment) return [];
        // The precached HTML identifies the deployment even when a rebuild
        // of the same commit produces identical JS and CSS chunks.
        return [{ tag: 'meta', attrs: { name: 'evolution-deployment', content: deployment }, injectTo: 'head' }];
      },
    },
    foodSearchDevPlugin(),
    foodOcrModelPlugin(),
    // Solo se activa con `ANALYZE=true npm run build` -- no corre en builds normales
    // ni en CI, y no afecta el bundle final (solo genera un reporte HTML aparte).
    process.env.ANALYZE && visualizer({
      filename: 'dist/stats.html',
      open: false,
      gzipSize: true,
      brotliSize: true,
      template: 'treemap'
    }),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      // NO usar includeAssets — los iconos y fondo ya están cubiertos por globPatterns.
      // Duplicarlos causa entradas precache duplicadas con revisiones conflictivas
      // que corrompen la caché del SW en dispositivos móviles.
      manifest: {
        name: 'Evolution Lab',
        short_name: 'Evolution Lab',
        description: 'Plataforma inteligente de entrenamiento y sobrecarga progresiva',
        theme_color: '#101916',
        background_color: '#101916',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: 'brand/orbita-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'brand/orbita-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'brand/orbita-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },

      workbox: {
        // Importar el script de push para que el SW maneje eventos push y notificationclick
        importScripts: ['sw-push.js'],
        // Solo pre-cachear los bundles generados por Vite (JS, CSS, HTML).
        // Los iconos y fondo se cargan bajo demanda, no necesitan precache.
        globPatterns: ['**/*.{js,css,html,woff2}'],
        // Excluir del precache los chunks pesados y de uso minoritario: jsPDF +
        // html2canvas (~590KB, solo se usan al exportar un reporte PDF, función
        // premium) y AdminDashboard (~39KB, solo lo usa el admin). Se siguen
        // cacheando bajo demanda vía runtimeCaching más abajo, así que la
        // experiencia offline no cambia — solo dejan de descargarse para TODOS
        // los usuarios apenas instalan la PWA.
        globIgnores: ['**/jspdf*.js', '**/html2canvas*.js', '**/AdminDashboard*.js', '**/nutritionPdf*.js', '**/NutritionReportPDF*.js',
          '**/foodBarcodeCamera*.js', '**/foodLabelOcr*.js', '**/tesseract-core*.js', '**/worker.min*.js', 'stats.html'],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,

        // CRÍTICO: Excluir TODAS las URLs de Supabase del NavigationRoute.
        // Sin esto, el SW intercepta redirects de auth y devuelve index.html cacheado
        // en vez de permitir que Supabase procese la autenticación, causando que
        // tras varios refrescos la sesión se corrompa y el usuario sea expulsado.
        navigateFallbackDenylist: [/^\/api/, /supabase\.co/i],

        runtimeCaching: [
          {
            urlPattern: /\/assets\/(?:foodBarcodeCamera[^/]*\.js|foodLabelOcr[^/]*\.js|tesseract-core[^/]*\.js|worker\.min[^/]*\.js|ocr\/[^/]+\/spa\.traineddata\.gz)$/i,
            handler: 'CacheFirst',
            options: { cacheName: 'food-label-reader-cache', expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
          {
            // CRÍTICO: Forzar que TODA solicitud a la API REST y Auth de Supabase
            // vaya SIEMPRE directo a la red, sin que el SW la toque jamás.
            // Esta es la regla más importante de toda la configuración.
            urlPattern: /.*\.supabase\.co\/(?:rest|auth|realtime)\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            // Caché de Google Fonts (recursos estáticos de CDN)
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365 // 1 año
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          },
          {
            // Caché de archivos públicos de Supabase Storage (GIFs y fotos de ejercicios)
            // Estos son archivos estáticos públicos, seguros de cachear.
            urlPattern: /.*\.supabase\.co\/storage\/v1\/object\/public\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'supabase-storage-cache',
              expiration: {
                maxEntries: 150,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 días
              },
              cacheableResponse: {
                statuses: [200]
              }
            }
          },
          {
            // Caché de imágenes y GIFs externos genéricos
            urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)(?:\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'external-media-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 días
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          },
          {
            // Los chunks excluidos del precache (jsPDF, html2canvas, AdminDashboard)
            // se cachean recién cuando alguien los usa de verdad, no en el install.
            urlPattern: /\/(jspdf|html2canvas|AdminDashboard|nutritionPdf|NutritionReportPDF)[^/]*\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'on-demand-chunks-cache',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 días
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ],
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'api/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['**/e2e/**', '**/node_modules/**', '**/dist/**', '**/.vercel/**'],
    setupFiles: ['./src/test-setup.ts']
  },
  build: {
    target: ['es2020', 'safari16'],
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'vendor-sentry', test: /node_modules[\\/]@sentry[\\/]/ },
            { name: 'vendor-react', test: /node_modules[\\/](?:react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  }
});
