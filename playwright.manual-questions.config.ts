import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion → Manuals → Questions, and ranges, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=b --built --only=admin   (once)
 *   npx playwright test -c playwright.manual-questions.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-manual-questions\.spec\.ts/,
  outputDir: "test-results/manual-questions",
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/twoCarBookletsFixture.ts"],
  // They add and remove the same test cars, so one at a time.
  workers: 1,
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
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
  ],
});
