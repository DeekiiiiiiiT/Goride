import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/** Driver bank payments: Bank & Cards, Driver Settlements, Week step 7, driver profile (test copy only). */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /driver-(bank-payments|pay-notices)\.spec\.ts/,
  outputDir: "test-results/driver-bank",
  globalSetup: "./e2e/fleetTestcopySignIn.ts",
  fullyParallel: false,
  // Each screen size has its own driver and bank account. Both files use those same drivers, so run one
  // file at a time (pnpm check:driver-bank does): two saves for one driver at once are refused.
  workers: 3,
  retries: 0,
  timeout: 150_000,
  expect: { timeout: 20_000 },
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
