import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion "Add car documents": booklets that name two cars, or none, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=a --built --only=admin   (once)
 *   npx playwright test -c playwright.two-car-booklets.config.ts
 * HONDA_BOOKLETS_DIR = the folder with Honda's MLA-G000_web / G001 / H000_web / H001.pdf (default ~/.roam-testcopy/honda-booklets).
 * TANK_ROOMY_PDF = Toyota's maintenancelist_2006_tank_roomy_passenger.pdf, saved on this computer (not in the repo).
 * NISSAN_BOOKS_DIR = the folder with real Nissan owner's manuals (default ~/.roam-testcopy/nissan-books).
 * CHR_PDF = Toyota's maintenancelist_2006_c-hr_passenger.pdf, kept the same way.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-(two-car-booklets|many-model-booklets|chr-booklet|hand-picked-cars)\.spec\.ts/,
  outputDir: "test-results/two-car-booklets",
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/twoCarBookletsFixture.ts"],
  // They add and remove the same booklet, so one at a time.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"),
    storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
    actionTimeout: 12_000,
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
  ],
});
