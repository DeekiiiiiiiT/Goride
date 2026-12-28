import { defineConfig } from "@playwright/test";

/**
 * AI allowance (docs/plans/ai-allowance.md) on the local TEST COPY (fake data): Dominion's Allowances tab, Fleet's
 * line and notices, and the real server refusing, waiting and carrying on.
 *
 *   $env:TESTCOPY_REAL_KEYS = "1"; pnpm testcopy --slot=c --built --only=dominion,fleet    (once)
 *   $env:TESTCOPY_SLOT = "c"; pnpm check:ai-allowance                                       → "N passed / M failed"
 * It reads two photos with real AI (well under one US cent).
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /ai-allowance\.spec\.ts/,
  outputDir: "test-results/ai-allowance",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { actionTimeout: 15_000, screenshot: "only-on-failure", trace: "off" },
  projects: [
    { name: "server", grep: /@server/ },
    { name: "phone", grepInvert: /@server/, use: { viewport: { width: 393, height: 852 } } },
    { name: "tablet", grepInvert: /@server/, use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", grepInvert: /@server/, use: { viewport: { width: 1440, height: 900 } } },
  ],
});
