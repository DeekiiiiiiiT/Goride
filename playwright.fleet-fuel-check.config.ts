import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Fuel checks on the local TEST COPY (fake data). No AI, no cost: run it as often as you like.
 *
 *   pnpm testcopy                                  (once, starts the test copy; Fleet on 5181)
 *   pnpm check:fuel                                 scenarios, phone + desktop  → "N passed / M failed"
 *   pnpm check:fuel:side-by-side                    app vs Stitch pictures      → playwright-report/fuel-side-by-side/index.html
 *
 * Another Fleet copy: set FLEET_URL, e.g. FLEET_URL=http://localhost:3004 (a test-copy build only, never live).
 */
const baseURL = process.env.FLEET_URL || testcopyUrl("fleet", "localhost");

export default defineConfig({
  testDir: "./e2e",
  testMatch: /fleet-fuel-(scenarios|side-by-side|unlinked-charge|choose-station)\.spec\.ts/,
  outputDir: "test-results/fuel-check",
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
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
