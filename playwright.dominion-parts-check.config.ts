import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion Parts database checks on the local TEST COPY (fake data). No AI, no cost: run it as often as you like.
 * Nothing is saved, except by parts-sections: it sets up the fake Roomy's sections and puts the car back at the end.
 *
 *   pnpm testcopy                          (once, starts the test copy; Dominion on 5180)
 *   pnpm check:parts                       scenarios, phone + desktop  → "N passed / M failed"
 *
 * Another Dominion copy: set DOMINION_URL, e.g. DOMINION_URL=http://127.0.0.1:3002 (a test-copy build only, never live).
 */
const baseURL = process.env.DOMINION_URL || testcopyUrl("dominion");

export default defineConfig({
  testDir: "./e2e",
  testMatch: /dominion-(parts-scenarios|parts-sections|shop-requests|swaps|partner-shops)\.spec\.ts/,
  outputDir: "test-results/parts-check",
  globalSetup: "./e2e/dominionTestcopySignIn.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    storageState: "test-results/.dominion-testcopy-owner.json",
    actionTimeout: 20_000,
    screenshot: "only-on-failure",
    trace: "off",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "tablet", testMatch: /dominion-parts-sections\.spec\.ts/, use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
