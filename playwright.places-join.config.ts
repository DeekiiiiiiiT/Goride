import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Two places joined into one, on the local TEST COPY (fake data) only.
 *   pnpm testcopy --slot=a --built --only=plug   (once)
 *   npx playwright test -c playwright.places-join.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /places-join\.spec\.ts/,
  outputDir: "test-results/places-join",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: testcopyUrl("plug"), viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, serviceWorkers: "block", timezoneId: "America/Jamaica" },
});
