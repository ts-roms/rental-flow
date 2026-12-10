import { defineConfig, devices } from '@playwright/test';
import { API_ORIGIN, WEB_ORIGIN } from './support/urls.js';

const API_READY_URL = `${API_ORIGIN}/health/ready`;

/**
 * End-to-end tests drive the real web app in Chromium against the locally
 * running stack: `pnpm dev` (API, web, worker) on top of `pnpm infra:up`
 * (PostgreSQL, Redis, object storage, Mailpit).
 *
 * The journeys are ordered and share one database, so there is one worker and
 * the spec files run in name order.
 */
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Next.js compiles each page the first time it is opened in development.
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: WEB_ORIGIN,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    // The seeded default: tenants work in Asia/Manila, and `datetime-local`
    // fields on the staff screens are read in the browser's own time zone.
    timezoneId: 'Asia/Manila',
    locale: 'en-US',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // The root `pnpm dev` starts the API, the web app, and the worker. The API
    // is the last to answer, so it is the one waited for here; global-setup.ts
    // then waits for the web app as well.
    command: 'pnpm dev',
    cwd: '../..',
    url: API_READY_URL,
    reuseExistingServer: true,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
