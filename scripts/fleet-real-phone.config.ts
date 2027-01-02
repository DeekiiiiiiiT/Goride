import { defineConfig } from "@playwright/test";
/** Roam Fleet TEST on a real phone over USB. How: e2e/fleetphone-plan.check.ts. */
export default defineConfig({ testDir: "../e2e", testMatch: "fleetphone-*.check.ts", outputDir: "../test-results/fleet-real-phone", timeout: 170_000, workers: 1, reporter: "list", expect: { timeout: 15_000 } });
