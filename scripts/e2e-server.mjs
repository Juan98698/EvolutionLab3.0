import { build, createServer, preview } from 'vite';
process.env.EVOLUTION_E2E = '1';

if (process.argv.includes('--pwa')) {
  const config = { build: { outDir: 'scratch/e2e-pwa', emptyOutDir: true } };
  await build(config);
  const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 5186, strictPort: true } });
  server.printUrls();
} else {
  const server = await createServer({ cacheDir: 'node_modules/.vite-e2e', server: { host: '127.0.0.1', port: 5185, strictPort: true } });
  await server.listen();
  server.printUrls();
}
