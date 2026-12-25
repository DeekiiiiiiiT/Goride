import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion Places and Maps, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=c --built --only=dominion   (once)
 *   $env:TESTCOPY_SLOT = "c"; npx playwright test -c playwright.places.config.ts
 *   $env:PLACES_WRITES = "1"; then the same line again, for the checks that change the fake data
 */
const writes = process.env.PLACES_WRITES === "1";
const CHANGES = /@writes|dominion-categories/;

export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-(categories|places-.*)\.spec\.ts/,
  outputDir: "test-results/places",
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/dominionPlacesFixture.ts"],
  fullyParallel: false,
  // Checks that only read run side by side. The ones that change the fake data run alone, one at a time.
  workers: writes ? 1 : 3,
  grep: writes ? CHANGES : undefined,
  grepInvert: writes ? undefined : CHANGES,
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
