import base from "./playwright.dominion-vehicles-check.config";

/**
 * Dominion → Logos (docs/plans/dominion-logos.md). TEST COPY only: made-up companies, one set for each screen size, removed
 * at the end, so the three sizes run side by side.
 *   $env:TESTCOPY_SLOT = "a"; node node_modules/@playwright/test/cli.js test -c playwright.dominion-logos.config.ts
 * PICTURES=<folder outside the repo> also saves a picture of each screen there.
 */
export default {
  ...base,
  globalSetup: "./e2e/dominionLogosSignIn.ts",
  testMatch: /dominion-logos\.spec\.ts/,
  outputDir: "test-results/dominion-logos",
  workers: 3,
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
};
