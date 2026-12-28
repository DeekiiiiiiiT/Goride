import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion's vault sign-in and Home on the local TEST COPY (fake data), phone + tablet + desktop.
 *   pnpm check:dominion-vault            (DOMINION_URL=http://127.0.0.1:3002 for another test-copy build, never live)
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-vault-(door|home|real)\.spec\.ts/,
  outputDir: process.env.VAULT_OUT || "test-results/dominion-vault",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: [["list"]],
  use: { channel: "chromium", baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"), actionTimeout: 8_000, screenshot: "only-on-failure", trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
