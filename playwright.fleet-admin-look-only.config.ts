import { defineConfig } from '@playwright/test';
import { testcopyUrl } from './e2e/testcopySlot';

/**
 * Look-only staff in Roam Fleet Admin, on the local TEST COPY: no working change button, and the server refuses.
 *   pnpm testcopy --slot=b --built --only=fleet     (once)
 *   $env:TESTCOPY_SLOT = "b"; node node_modules/@playwright/test/cli.js test -c playwright.fleet-admin-look-only.config.ts
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /fleet-admin-look-only\.spec\.ts/,
  outputDir: 'test-results/fleet-admin-look-only',
  workers: 3,
  fullyParallel: true,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: process.env.FLEET_URL || testcopyUrl('fleet'), actionTimeout: 15_000, serviceWorkers: 'block' },
});
