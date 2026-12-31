import { defineConfig } from "@playwright/test";
import base from "./playwright.fleet-vehicles-check.config";

/** A car Roam doesn't have, seen from Fleet: waiting, sent back, not sent (docs/plans/dominion-pending-catalog.md, step 1) on the test copy. */
export default defineConfig({
  ...base,
  testMatch: /fleet-car-request\.spec\.ts/,
  outputDir: "test-results/fleet-car-request",
  timeout: 60_000,
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
