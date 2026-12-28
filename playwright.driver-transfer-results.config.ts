import { defineConfig } from "@playwright/test";
import base from "./playwright.driver-bank.config";

/** The bank against driver payments (docs/plans/driver-transfer-results.md). Each size has its own driver, so all three run at once. */
export default defineConfig({ ...base, testMatch: /driver-transfer-results\.spec\.ts/, outputDir: "test-results/driver-transfer-results", timeout: 90_000 });
