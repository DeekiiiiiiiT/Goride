import { defineConfig } from "@playwright/test";

/**
 * Uber corrections to older trips, on the local TEST COPY (fake data): the real Import page, the real server.
 *
 *   pnpm testcopy --slot=b --built --only=fleet              (once)
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:uber-corrections    → "N passed / M failed"
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /uber-corrections\.spec\.ts/,
  outputDir: "test-results/uber-corrections",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: { actionTimeout: 15_000, screenshot: "off", trace: "off", viewport: { width: 1440, height: 900 } },
});
