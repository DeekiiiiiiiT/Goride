import { defineConfig } from "@playwright/test";
import base from "./playwright.dominion-plug-car.config";

/** Dominion's "Which car is this?" for a Fleet car (docs/plans/dominion-pending-catalog.md, step 1) on the test copy. Every car is made up for the run. */
export default defineConfig({ ...base, testMatch: /dominion-fleet-car\.spec\.ts/, outputDir: "test-results/dominion-fleet-car" });
