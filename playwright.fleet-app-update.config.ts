import { defineConfig } from '@playwright/test';
import { testcopyUrl } from './e2e/testcopySlot';

/**
 * "A new version is ready" in the installed Roam Fleet app, on the local TEST COPY, with a pretend Google Play.
 *   pnpm testcopy --slot=b --built --only=fleet     (once)
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:fleet-app-update
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /fleet-app-update\.spec\.ts/,
  outputDir: 'test-results/fleet-app-update',
  globalSetup: './e2e/fleetTestcopySignIn.ts',
  workers: 3,
  fullyParallel: true,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    // 127.0.0.1, not localhost: the pretend phone lets only the test copy's own addresses through.
    baseURL: process.env.FLEET_URL || testcopyUrl('fleet'),
    storageState: 'test-results/.fleet-app-update-owner.json',
    viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
    actionTimeout: 15_000, screenshot: 'only-on-failure', serviceWorkers: 'block',
  },
});
