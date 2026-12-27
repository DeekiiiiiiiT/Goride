import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Roam Plug Admin on the local TEST COPY (fake data). Each test makes its own staff and stores.
 *
 *   pnpm testcopy --slot=b --built --only=plug,partners     (once)
 *   $env:TESTCOPY_SLOT = "b"; npx playwright test -c playwright.plugadmin.config.ts
 *
 * Scenarios: docs/plans/plug-admin.md §10. The server's side: scripts/plug-admin-api-checks.mjs.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "plugadmin-*.spec.ts",
  outputDir: "test-results/plugadmin",
  fullyParallel: true,
  workers: 5,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("plug"), actionTimeout: 6_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block", acceptDownloads: true },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: "small", use: { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, grep: /every page/ },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true }, grep: /every page|@tablet/ },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
