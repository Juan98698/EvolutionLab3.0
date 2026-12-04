import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'pwa-offline.spec.ts',
  timeout: 90000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5186' },
  projects: [
    { name: 'desktop-chromium', use: devices['Desktop Chrome'] },
    { name: 'mobile-chromium', use: devices['Pixel 5'] },
  ],
  webServer: {
    command: 'node scripts/e2e-server.mjs --pwa',
    url: 'http://127.0.0.1:5186',
    timeout: 120000,
  },
});
