import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });

const PORT = 4173;
/** Set E2E_BASE_URL to run the same suite against a deployed preview. */
const DEPLOYED_URL = process.env.E2E_BASE_URL?.replace(/\/+$/, '');
const BASE_URL = DEPLOYED_URL || `http://127.0.0.1:${PORT}`;
/** Written by global setup when a preview sits behind Vercel protection. */
const BYPASS_STATE = process.env.E2E_BYPASS_SECRET ? './.auth/vercel-bypass.json' : undefined;

/**
 * Navigation suite for the member area.
 *
 * `npm run e2e` builds the app, serves the production bundle, then runs the
 * same tests on desktop Chrome and on Android/iPhone viewports.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    // The service worker would serve a stale shell between tests.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    storageState: BYPASS_STATE,
  },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 14'] } },
  ],
  // A deployed preview is already serving, so nothing local is started.
  webServer: DEPLOYED_URL
    ? undefined
    : {
        command: `npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 90_000,
      },
});
