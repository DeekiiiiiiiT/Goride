import { defineConfig } from '@playwright/test';

/**
 * Coming back into the phone apps from Google, Apple and email links, on the local TEST COPY.
 *
 *   pnpm testcopy --slot=b --built --only=fleet,driver,plug     (once)
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:phone-signin
 *
 * Partners' own checks for this are e2e/partners-app.spec.ts (a2, a3, a4).
 */
export default defineConfig({
  testDir: './e2e/phone-signin',
  fullyParallel: true,
  workers: 6,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 12_000 },
  reporter: [['list']],
  outputDir: 'test-results/phone-signin',
  use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, actionTimeout: 10_000, screenshot: 'only-on-failure', serviceWorkers: 'block' },
});
