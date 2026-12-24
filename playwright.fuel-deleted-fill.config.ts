import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/** The fuel week a deleted fill used to block (test copy only). */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /fuel-deleted-fill-week\.spec\.ts/,
  outputDir: "test-results/fuel-deleted-fill",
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
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
