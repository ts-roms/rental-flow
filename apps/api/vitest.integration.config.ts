import { defineConfig } from 'vitest/config';
import { swcPlugin } from './vitest.config.js';

// Integration tests talk to the real PostgreSQL and Redis from `pnpm infra:up`.
export default defineConfig({
  plugins: [swcPlugin],
  test: {
    environment: 'node',
    env: {
      LOG_LEVEL: 'silent',
      // The stand-in gateway, so webhooks and online payments can be exercised.
      PAYMENT_PROVIDER: 'sandbox',
      PAYMENT_WEBHOOK_SECRET: 'integration-test-webhook-secret-0123456789',
    },
    include: ['test/**/*.integration.spec.ts'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
    fileParallelism: false,
  },
});
