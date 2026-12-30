import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion's and Roam Plug Partners' maps on the local TEST COPY. Scenarios: docs/plans/plug-own-map.md §11.
 *
 *   node scripts/street-map-refresh.mjs                            (once: makes the map files)
 *   pnpm testcopy --slot=c --built --only=dominion,partners        (once)
 *   $env:TESTCOPY_SLOT = "c"; node node_modules/@playwright/test/cli.js test -c playwright.dominionmap.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "dominionmap.spec.ts",
  outputDir: "test-results/dominionmap",
  globalSetup: ["./e2e/dominionTestcopySignIn.ts", "./e2e/dominionPlacesFixture.ts"],
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: testcopyUrl("dominion"),
    storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    serviceWorkers: "block",
    // The checks hand the page over with the live site's rules on it; without this the browser then keeps it from the test copy on this computer.
    launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"] },
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
