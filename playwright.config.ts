import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8787',
    channel: 'chrome',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/db-reset.mjs database/e2e.sqlite && node apps/api/src/node-server.ts',
    url: 'http://127.0.0.1:8787/api/health',
    reuseExistingServer: false,
    env: {
      PORT: '8787',
      DATABASE_PATH: 'database/e2e.sqlite',
    },
  },
});
