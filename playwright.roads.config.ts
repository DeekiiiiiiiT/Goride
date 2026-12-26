import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion → Places and Maps → Routes and Countries, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=a --built --only=dominion,plug   (once)
 *   npx playwright test -c playwright.roads.config.ts
 * Each test makes its own towns, stands and routes, so they run side by side. The database's side: supabase/tests/dominion_routes_checks.sql
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominionroads-.*\.spec\.ts/,
  outputDir: "test-results/roads",
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/dominionRoadsSetup.ts"],
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"), storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`, actionTimeout: 10_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } }, grep: /look/ },
  ],
});
