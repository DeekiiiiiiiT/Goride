import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/** Signing up for Roam Fleet and picking what you run, on the local TEST COPY. Run: pnpm check:fleet-signup */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /fleet-signup-kind\.spec\.ts/,
  outputDir: "test-results/fleet-signup",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: testcopyUrl("fleet", "localhost"),
    viewport: { width: 393, height: 852 },
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
});
