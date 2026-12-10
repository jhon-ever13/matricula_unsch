import { defineConfig } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 8787);
const baseURL = `http://127.0.0.1:${port}`;
const dbPath = `database/e2e-${port}.sqlite`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL,
    channel: 'chrome',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node scripts/db-reset.mjs ${dbPath} && node apps/api/src/node-server.ts`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    env: {
      PORT: String(port),
      DATABASE_PATH: dbPath,
    },
  },
});
