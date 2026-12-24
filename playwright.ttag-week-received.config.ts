import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/** A pulled T-Tag week on Upload inputs (test copy only). Run: pnpm check:ttag-week-received */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /ttag-week-received\.spec\.ts/,
  outputDir: "test-results/ttag-week-received",
  globalSetup: "./e2e/fleetTestcopySignIn.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.FLEET_URL || testcopyUrl("fleet", "localhost"),
    storageState: "test-results/.fleet-testcopy-owner.json",
    actionTimeout: 20_000,
    screenshot: "only-on-failure",
    trace: "off",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
