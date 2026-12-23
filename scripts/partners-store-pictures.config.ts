import { defineConfig } from "@playwright/test";
/** Play Store pictures of the app with a made-up store. How: see the top of partners-store-pictures.pics.ts. */
export default defineConfig({ testDir: ".", testMatch: "partners-store-pictures.pics.ts", outputDir: "../test-results/partners-pictures", timeout: 90_000, workers: 2, reporter: "list" });
