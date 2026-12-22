import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion Fuel S3 — Fuel home + Stations (list, filters, Select mode, station sheet, Verify, Merge, Add, Data fixes),
 * on the local TEST COPY (fake data) only. Puts the fake "TC S3" stations back before each scenario.
 *
 *   pnpm testcopy --slot=b --built         (once)
 *   $env:TESTCOPY_SLOT = "b"
 *   pnpm check:fuel-stations                → "N passed / M failed", phone 393×852, tablet 820×1180, desktop 1440×900
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-fuel-stations\.spec\.ts/,
  outputDir: "test-results/fuel-stations",
  globalSetup: "./e2e/dominionTestcopySignIn.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"),
    storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
    actionTimeout: 20_000,
    screenshot: "only-on-failure",
    trace: "off",
    serviceWorkers: "block",
    acceptDownloads: true,
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
