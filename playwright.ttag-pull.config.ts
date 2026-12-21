import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * T-Tag pull scenarios against the local test copy and the fake T-Tag site.
 * Screenshots and traces stay outside the repo.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /ttagPullScenarios\.spec\.ts/,
  outputDir: join(tmpdir(), "ttag-pull-playwright-results"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["line"]],
  use: {
    baseURL: "http://127.0.0.1:5181",
    actionTimeout: 20_000,
    screenshot: "only-on-failure",
    trace: "off",
  },
});
