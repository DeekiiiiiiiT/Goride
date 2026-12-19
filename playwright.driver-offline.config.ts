import { defineConfig, devices } from '@playwright/test';

/**
 * Roam Driver offline checks (docs/driver-offline-plan.md, P0.1–P1.4) on the LOCAL test copy.
 *
 * Start the test copy first (it is never started, reset or restarted from here):
 *   pnpm testcopy --built --only=fleet,driver
 * Then:
 *   pnpm test:e2e:driver-offline            (all)
 *   pnpm test:e2e:driver-offline -g "P1.4"  (one step)
 *
 * Playwright plays the network: no signal, slow, lost replies and fake photo uploads
 * (the test copy has no photo storage). Logins come from %USERPROFILE%\.roam-testcopy\logins.json.
 * Never point this at live: the support code refuses any Supabase that isn't 127.0.0.1.
 */
const phone = { ...devices['Pixel 7'], viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 };

export default defineConfig({
  testDir: './e2e/driver-offline',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-driver-offline' }]],
  outputDir: 'test-results/driver-offline',
  use: {
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    screenshot: 'on',
    trace: 'retain-on-failure',
    // Phone camera "takes" a photo through the normal file picker.
    permissions: ['geolocation'],
    geolocation: { latitude: 18.0179, longitude: -76.8099 },
    timezoneId: 'America/Jamaica',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'driver-offline',
      testMatch: /\.spec\.ts$/,
      dependencies: ['setup'],
      use: { ...phone, browserName: 'chromium', storageState: 'test-results/driver-offline/.auth/driver.json' },
    },
  ],
});
