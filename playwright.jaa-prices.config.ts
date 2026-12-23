import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * "Get prices from JAA": the browser extension (apps/jaa-prices-extension) with Dominion on the local TEST COPY and a
 * pretend JAA site. The real JAA is never called.
 *
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:jaa-prices
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-jaa-pull\.spec\.ts/,
  outputDir: "test-results/jaa-prices",
  globalSetup: "./e2e/dominionTestcopySignIn.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("dominion"), storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`, screenshot: "off", trace: "off" },
});
