import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Borders of small communities (docs/plans/small-community-borders.md), on the local TEST COPY only.
 *   pnpm testcopy --slot=b --built --only=dominion,plug   (once)
 *   $env:TESTCOPY_SLOT = "b"; npx playwright test -c playwright.small-borders.config.ts
 * Each screen size has its own made-up places, so the three run side by side.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-small-borders\.spec\.ts/,
  outputDir: "test-results/small-borders",
  globalSetup: "./e2e/dominionSmallFixture.ts",
  fullyParallel: false,
  workers: 3,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("dominion"), storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`, actionTimeout: 12_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
