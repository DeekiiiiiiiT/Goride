import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Roam Plug: removing a vehicle keeps its history. On the local TEST COPY (fake data); each test makes its own people.
 *
 *   pnpm testcopy --slot=a --built --only=plug     (once)
 *   npx playwright test -c playwright.plug-remove-vehicle.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "plug-remove-vehicle.check.ts",
  outputDir: "test-results/plug-remove-vehicle",
  workers: 2,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("plug"), actionTimeout: 8_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block", viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true },
});
