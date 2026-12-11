import { readFile } from 'node:fs/promises';
import { build, createServer, preview } from 'vite';
process.env.EVOLUTION_E2E = '1';

if (process.argv.includes('--pwa')) {
  const config = { build: { outDir: 'scratch/e2e-pwa', emptyOutDir: true } };
  process.env.VERCEL_DEPLOYMENT_ID = 'e2e-release-one';
  await build(config);
  const updateDir = 'scratch/e2e-pwa-update';
  process.env.VERCEL_DEPLOYMENT_ID = 'e2e-release-two';
  await build({ build: { ...config.build, outDir: updateDir } });
  const updatedFiles = new Map(await Promise.all(['index.html', 'sw.js'].map(async file =>
    [`/${file}`, await readFile(`${updateDir}/${file}`)],
  )));
  const server = await preview({
    ...config,
    preview: { host: '127.0.0.1', port: 5186, strictPort: true },
    plugins: [{
      name: 'e2e-pwa-release',
      configurePreviewServer(previewServer) {
        let updated = false;
        previewServer.middlewares.use((request, response, next) => {
          const path = new URL(request.url ?? '/', 'http://localhost').pathname;
          if (path === '/api/e2e-release' && ['POST', 'DELETE'].includes(request.method)) {
            updated = request.method === 'POST';
            response.writeHead(204).end();
            return;
          }
          // Only the HTML and its precache revision change between the two builds.
          const body = updated && updatedFiles.get(path);
          if (!body) return next();
          response.writeHead(200, {
            'Cache-Control': 'no-store',
            'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/html',
          }).end(body);
        });
      },
    }],
  });
  server.printUrls();
} else {
  const server = await createServer({ cacheDir: 'node_modules/.vite-e2e', server: { host: '127.0.0.1', port: 5185, strictPort: true } });
  await server.listen();
  server.printUrls();
}
