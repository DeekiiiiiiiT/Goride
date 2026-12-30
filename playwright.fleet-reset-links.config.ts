import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/** Reset emails for Roam Fleet, on the local TEST COPY. Run: pnpm check:reset-links */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /fleet-reset-links\.spec\.ts/,
  outputDir: "test-results/reset-links",
  workers: 4,
  fullyParallel: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("fleet", "localhost"), actionTimeout: 15_000, screenshot: "only-on-failure", trace: "off" },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
