import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion Pending catalog, one job per car (docs/plans/dominion-pending-catalog.md), on the local TEST COPY (fake data). No AI, no cost.
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:pending
 * Each screen size makes and removes its own cars (e2e/carJobsFixture.ts), so the three run at the same time.
 * PICTURES=<folder outside the repo> also saves a picture of each screen there.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-pending-scenarios\.spec\.ts/,
  outputDir: "test-results/pending-check",
  globalSetup: "./e2e/dominionTestcopySignIn.ts",
  fullyParallel: false,
  workers: 3,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"),
    storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
    actionTimeout: 12_000,
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
