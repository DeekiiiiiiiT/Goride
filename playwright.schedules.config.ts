import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion Service schedules, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=c --built --only=dominion   (once)
 *   $env:TESTCOPY_SLOT = "c"; npx playwright test -c playwright.schedules.config.ts
 *   $env:SCHEDULES_WRITES = "1"; then the same line again, for the checks that change the fake data
 */
const writes = process.env.SCHEDULES_WRITES === "1";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-schedules.*\.spec\.ts/,
  outputDir: `test-results/schedules${writes ? "-writes" : ""}`,
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/dominionSchedulesFixture.ts"],
  fullyParallel: !writes,
  // Checks that only read run side by side. The ones that change the fake data run alone, one at a time.
  workers: writes ? 1 : 3,
  grep: writes ? /@writes/ : undefined,
  grepInvert: writes ? undefined : /@writes/,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"),
    storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
    actionTimeout: 12_000,
    screenshot: "only-on-failure",
    trace: "off",
    serviceWorkers: "block",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
