import { defineConfig } from "@playwright/test";
/** The "Plug Partners TEST" app on a real phone over USB. How: see the top of partners-real-phone.check.ts. */
export default defineConfig({ testDir: ".", testMatch: "partners-real-phone.check.ts", outputDir: "../test-results/partners-real-phone", timeout: 60_000, workers: 1, reporter: "list", expect: { timeout: 10_000 } });
