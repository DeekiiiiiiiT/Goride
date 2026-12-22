import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Roam Plug Partners, every scenario, on the local TEST COPY (fake data). Each test makes its own
 * store and people, so they run side by side and the fake stores stay as they were.
 *
 *   pnpm testcopy --slot=c --built --only=partners     (once)
 *   $env:TESTCOPY_SLOT = "c"; pnpm check:partners      (one size: --project=phone)
 *
 * The plan's done tests: docs/plans/plug-partners-auto-parts.md §11. The server side of them is
 * scripts/partners-api-checks.mjs.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "partners-*.spec.ts",
  outputDir: "test-results/partners",
  fullyParallel: true,
  workers: 5,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  reporter: [["list"]],
  use: { baseURL: process.env.PARTNERS_URL || testcopyUrl("partners"), actionTimeout: 6_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block", acceptDownloads: true },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
