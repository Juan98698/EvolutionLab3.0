/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { visualizer } from 'rollup-plugin-visualizer';
import { fileURLToPath } from 'node:url';
import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import foodSearch from './api/food-search';
import foodLabel from './api/food-label.ts';
import provisionUser from './api/provision-user.ts';
import { loadEnv, type Manifest, type Plugin } from 'vite';
import type { ManifestTransform } from 'workbox-build';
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

function foodApiDevPlugin(): Plugin {
  return {
    name: 'food-api-dev-plugin',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir, ['GEMINI_', 'VITE_SUPABASE_', 'SUPABASE_']);
      for (const [key, value] of Object.entries(env)) process.env[key] ??= value;
      const handlers = {
        '/api/food-search': foodSearch,
        '/api/food-label': foodLabel,
        '/api/provision-user': provisionUser,
      };
      for (const [path, handler] of Object.entries(handlers)) server.middlewares.use(path, async (req, res) => {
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
        let body: unknown;
        if (path !== '/api/food-search' && req.method === 'POST') {
          const isFoodLabel = path === '/api/food-label';
          const maxBytes = isFoodLabel ? 3_600_000 : 8192;
          const chunks: Buffer[] = [];
          let size = 0;
          try {
            for await (const chunk of req) {
              const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              size += bytes.length;
              if (size > maxBytes) {
                response.status(413).json({
                  error: isFoodLabel ? 'La foto supera el límite de tamaño.' : 'La solicitud supera el límite de tamaño.',
                });
                return;
              }
              chunks.push(bytes);
            }
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            response.status(400).json({ error: 'La solicitud no contiene un JSON válido.' });
            return;
          }
        }
        await handler({ method: req.method, headers: req.headers, query, body }, response);
      });
    },
  };
}

function offlinePrecache(): { plugin: Plugin; transform: ManifestTransform } {
  let manifestPath: string;
  return {
    plugin: {
      name: 'evolutionlab-offline-precache',
      configResolved(config) {
        manifestPath = resolve(config.root, config.build.outDir, '.vite/manifest.json');
      },
    },
    transform(entries) {
      const manifest: Manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const files = new Set(['index.html', 'boot-guard.js']);
      const visited = new Set<string>();
      const include = (key: string) => {
        if (visited.has(key)) return;
        visited.add(key);
        const chunk = manifest[key];
        if (!chunk) throw new Error(`Offline entry missing from Vite manifest: ${key}`);
        files.add(chunk.file);
        chunk.css?.forEach(file => files.add(file));
        chunk.assets?.forEach(file => files.add(file));
        chunk.imports?.forEach(include);
      };
      [
        'index.html',
        'src/components/auth/Login.tsx',
        'src/components/dashboard/AthleteDashboard.tsx',
        'src/components/dashboard/PreWorkoutPrompt.tsx',
        'src/components/dashboard/SessionPreview.tsx',
        'src/components/dashboard/ActiveSession.tsx',
        'src/components/dashboard/WorkoutSupersetDialog.tsx',
        'src/components/dashboard/SessionComplete.tsx',
        // The trainer home links to locally saved diet drafts.
        'src/components/trainer/TrainerDashboard.tsx',
      ].forEach(include);

      const filtered = entries.filter(entry => files.delete(entry.url));
      if (files.size) throw new Error(`Required offline assets missing from Workbox: ${[...files].join(', ')}`);
      return { manifest: filtered };
    },
  };
}

const precache = offlinePrecache();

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
    foodApiDevPlugin(),
    foodOcrModelPlugin(),
    precache.plugin,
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
        globPatterns: ['index.html', 'boot-guard.js', 'assets/**/*'],
        globIgnores: ['**/tesseract-core*.js', '**/ocr/**'],
        manifestTransforms: [precache.transform],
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
            urlPattern: /\/assets\/(?:foodBarcodeCamera[^/]*\.js|foodLabel(?:Ocr|Lighting|Canvas|GridGeometry|CellImage)[^/]*\.js|tesseract-core[^/]*\.js|worker\.min[^/]*\.js|ocr\/[^/]+\/spa\.traineddata\.gz)$/i,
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
            urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/assets\/[^/]+-[\w-]{8}\.(?:js|css|woff2)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'on-demand-chunks-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 días
              },
              cacheableResponse: {
                statuses: [200]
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
    manifest: true,
    target: ['es2020', 'safari16'],
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'vendor-react', test: /node_modules[\\/](?:react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  }
});
