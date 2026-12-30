import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Roam Plug's map background on the local TEST COPY. Scenarios: docs/plans/plug-own-map.md §6.
 *
 *   node scripts/street-map-refresh.mjs                       (once: makes the map files)
 *   pnpm testcopy --slot=b --built --only=plug              (once)
 *   $env:TESTCOPY_SLOT = "b"; node node_modules/@playwright/test/cli.js test -c playwright.plugmap.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "plugmap.spec.ts",
  outputDir: "test-results/plugmap",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("plug"), actionTimeout: 6_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: "small", use: { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, grep: /look/ },
  ],
});
