import { defineConfig } from "@playwright/test";
/** Roam Driver TEST on a real phone over USB. First: node scripts/driver-phone-build.mjs --install, and keep node scripts/driver-phone-relay.mjs running. */
export default defineConfig({ testDir: "../e2e", testMatch: "driverphone-*.check.ts", outputDir: "../test-results/driver-real-phone", timeout: 170_000, workers: 1, reporter: "list", expect: { timeout: 12_000 } });
