import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Roam Fleet's maps on the local TEST COPY. Scenarios: docs/plans/plug-own-map.md §9.
 *
 *   node scripts/street-map-refresh.mjs                       (once: makes the map files)
 *   pnpm testcopy --slot=c --built --only=fleet               (once)
 *   $env:TESTCOPY_SLOT = "c"; node node_modules/@playwright/test/cli.js test -c playwright.fleetmap.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "fleetmap.spec.ts",
  outputDir: "test-results/fleetmap",
  globalSetup: "./e2e/fleetTestcopySignIn.ts",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("fleet", "localhost"), storageState: "test-results/.fleet-testcopy-owner.json", timezoneId: "America/Jamaica", actionTimeout: 15_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block",
    // The checks hand the page over with the live site's rules on it; without this the browser then keeps it from the test copy on this computer.
    launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"] } },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
