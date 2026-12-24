import { defineConfig } from "@playwright/test";

/**
 * Gas cards kept up to date from JAA, on the local TEST COPY (fake data) with a pretend JAA. The real JAA is never called.
 *
 *   pnpm testcopy --slot=b --built --only=fleet   (once)
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:gas-cards
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /gas-card-(updates|screens)\.spec\.ts/,
  outputDir: "test-results/gas-cards",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { screenshot: "off", trace: "off" },
});
