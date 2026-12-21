import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Pull from Advance Fleet Card: scenarios 1–49 against the local test copy (5181 + local functions on
 * 54321), the fake JAA site on http://127.0.0.1:5186 and the dev staff extension built into
 * apps/roam-staff-extension/dist/dev. Screenshots and traces stay in TEMP, never in the repo.
 *
 * Run: pnpm check:jaa-pull   (builds the dev extension first, then runs this config)
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /jaaPull.*\.spec\.ts/,
  outputDir: join(tmpdir(), "jaa-pull-playwright-results"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: [["line"]],
  use: {
    baseURL: testcopyUrl("fleet"),
    actionTimeout: 20_000,
    screenshot: "only-on-failure",
    trace: "off",
  },
  webServer: {
    command: "node apps/roam-staff-extension/test-site/server.mjs",
    url: "http://127.0.0.1:5186/__ctl",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
