import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/** Joining a fleet's office and Roam Fleet Admin, on the local TEST COPY. Run: pnpm check:invites */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /fleet-invites-scenarios\.spec\.ts/,
  outputDir: "test-results/invites-check",
  workers: 1,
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
