import { defineConfig } from '@playwright/test';

/**
 * Roam Driver's maps on the local TEST COPY. Scenarios: docs/plans/plug-own-map.md §10.
 *
 *   node scripts/street-map-refresh.mjs                       (once: makes the map files)
 *   pnpm testcopy --slot=c --built --only=driver              (once)
 *   $env:TESTCOPY_SLOT = "c"; node node_modules/@playwright/test/cli.js test -c playwright.drivermap.config.ts
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: 'test-results/drivermap',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    actionTimeout: 15_000,
    screenshot: 'only-on-failure',
    permissions: ['geolocation'],
    geolocation: { latitude: 18.4712, longitude: -77.9188 },
    timezoneId: 'America/Jamaica',
    // The checks hand the page over with the live site's rules on it; without this the browser then keeps it from the test copy on this computer.
    launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests'] },
  },
  projects: [
    { name: 'setup', testMatch: 'driver-offline/auth.setup.ts', grep: /test driver/ },
    {
      name: 'phone',
      testMatch: 'drivermap.spec.ts',
      dependencies: ['setup'],
      use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', storageState: 'test-results/driver-offline/.auth/driver.json' },
    },
  ],
});
