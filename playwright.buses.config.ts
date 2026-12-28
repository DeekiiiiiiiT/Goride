import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion → Routes → Buses, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=a --built --only=dominion,plug   (once)
 *   npx playwright test -c playwright.buses.config.ts
 * There is one bus company, so the tests run one after another and each starts with it freshly loaded. The server: scripts/bus-api-checks.mjs
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominionbuses-.*\.spec\.ts/,
  outputDir: "test-results/buses",
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/dominionRoadsSetup.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"), storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`, actionTimeout: 10_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } }, grep: /look/ },
  ],
});
