import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Tag page (Tag Inventory → open a tag) checks on the local TEST COPY (fake data), phone + desktop.
 *
 *   pnpm testcopy --built --only=fleet      (once; Fleet on 5181)
 *   node node_modules/@playwright/test/cli.js test -c playwright.fleet-tag-detail-check.config.ts
 */
const baseURL = process.env.FLEET_URL || testcopyUrl("fleet", "localhost");

export default defineConfig({
  testDir: "./e2e",
  testMatch: /fleet-tag-detail-scenarios\.spec\.ts/,
  outputDir: "test-results/tag-detail-check",
  globalSetup: "./e2e/fleetTestcopySignIn.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    storageState: "test-results/.fleet-testcopy-owner.json",
    actionTimeout: 20_000,
    screenshot: "only-on-failure",
    trace: "off",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
