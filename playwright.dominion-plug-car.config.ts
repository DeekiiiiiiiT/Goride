import { defineConfig } from "@playwright/test";
import base from "./playwright.dominion-pending-check.config";

/** Dominion's "Which car is this?" (docs/plans/plug-vehicle-verify.md §7) on the test copy: phone, tablet, desktop, and dark. Every car and person is made up for the run. */
export default defineConfig({
  ...base,
  testMatch: /dominion-plug-car\.spec\.ts/,
  outputDir: "test-results/plug-car",
  workers: 1,
  timeout: 60_000,
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
