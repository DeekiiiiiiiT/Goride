import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Roam Plug on the local TEST COPY (fake data). Each test makes its own stores, parts and car.
 *
 *   pnpm testcopy --slot=b --built --only=plug,partners     (once)
 *   $env:TESTCOPY_SLOT = "b"; npx playwright test -c playwright.plugstock.config.ts
 *
 * Scenarios: docs/plans/plug-store-stock.md §9. The database's side: supabase/tests/plug_store_stock_checks.sql.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["plugstock-*.spec.ts", "plugroad-*.spec.ts", "plugapp-*.spec.ts"],
  outputDir: "test-results/plugstock",
  fullyParallel: true,
  workers: 5,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("plug"), actionTimeout: 6_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: "small", use: { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, grep: /look/ },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true }, grep: /look/ },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } }, grep: /look/ },
  ],
});
