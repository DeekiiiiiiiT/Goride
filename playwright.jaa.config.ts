import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion JAA list + the JAA price in Roam Plug, on the local TEST COPY (fake data) only. JAA's page is a pretend one
 * on this computer (e2e/jaaTestcopy.ts, port 54990); the real one is never called.
 *
 *   pnpm testcopy --slot=b --built --only=dominion,plug   (once)
 *   $env:TESTCOPY_SLOT = "b"
 *   pnpm check:jaa                → "N passed / M failed", phone 393×852, tablet 820×1180, desktop 1440×900
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-jaa\.spec\.ts/,
  outputDir: "test-results/jaa",
  globalSetup: "./e2e/dominionTestcopySignIn.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.DOMINION_URL || testcopyUrl("dominion"),
    storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
    actionTimeout: 12_000,
    screenshot: "only-on-failure",
    trace: "off",
    serviceWorkers: "block",
    acceptDownloads: true,
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
