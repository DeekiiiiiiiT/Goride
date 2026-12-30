import base from "./playwright.dominion-vehicles-check.config";

/**
 * Dominion → Vehicles → Platforms (docs/plans/platforms-redesign.md). TEST COPY only: made-up cars, removed at the end.
 *   $env:TESTCOPY_SLOT = "c"; pnpm exec playwright test -c playwright.platforms.config.ts
 * PICTURES=<folder outside the repo> also saves a picture of each screen there.
 */
export default {
  ...base,
  testMatch: /platforms-scenarios\.spec\.ts/,
  outputDir: "test-results/platforms",
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
};
