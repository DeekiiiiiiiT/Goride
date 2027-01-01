import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * A mechanic in a second country, on the local TEST COPY. On its own and one at a time: a second live country changes what other checks see.
 *   $env:TESTCOPY_SLOT = "a"; node node_modules/@playwright/test/cli.js test -c playwright.mechanics-country.config.ts
 */
export default defineConfig({
  testDir: "./e2e", testMatch: "mechanics-country.spec.ts", outputDir: "test-results/mechanics-country", workers: 1, retries: 0, timeout: 60_000, expect: { timeout: 7_000 }, reporter: [["list"]],
  use: { baseURL: testcopyUrl("plug"), actionTimeout: 6_000, screenshot: "only-on-failure", serviceWorkers: "block", viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
});
