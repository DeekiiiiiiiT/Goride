import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Rental checks on the local TEST COPY (fake data). No AI, no cost: run it as often as you like.
 *
 *   pnpm testcopy                       (once, starts the test copy; Fleet on 5181)
 *   pnpm check:rental                   scenarios on phone, tablet and desktop
 *   pnpm check:rental:side-by-side      app vs the drawings → playwright-report/rental-side-by-side/index.html
 */
const phone = { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

export default defineConfig({
  testDir: "./e2e",
  testMatch: /fleet-rental-(scenarios|roles|side-by-side)\.spec\.ts/,
  outputDir: "test-results/rental-check",
  globalSetup: "./e2e/fleetRentalSignIn.ts",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: process.env.FLEET_URL || testcopyUrl("fleet", "localhost"), storageState: "test-results/.rental-owner.json", actionTimeout: 15_000, screenshot: "only-on-failure", timezoneId: "America/Jamaica", locale: "en-US" },
  projects: [
    { name: "phone", use: phone },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
