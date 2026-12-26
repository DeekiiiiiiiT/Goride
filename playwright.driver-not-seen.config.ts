import { defineConfig } from "@playwright/test";
import base from "./playwright.driver-bank.config";

/** "Not seen in the bank" (F9). The list is the whole company's, so the sizes run one after another. */
export default defineConfig({
  ...base,
  testMatch: /driver-not-seen\.spec\.ts/,
  outputDir: "test-results/driver-not-seen",
  workers: 1,
  timeout: 90_000,
});
