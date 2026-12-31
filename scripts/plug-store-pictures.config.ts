import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "../e2e/testcopySlot";
/** Play Store pictures of Roam Plug with sample places and fares. How: see the top of plug-store-pictures.pics.ts. */
export default defineConfig({ testDir: ".", testMatch: "plug-store-pictures.pics.ts", outputDir: "../test-results/plug-pictures", timeout: 60_000, workers: 1, reporter: "list", use: { actionTimeout: 9_000, baseURL: testcopyUrl("plug"), serviceWorkers: "block", colorScheme: "light", hasTouch: true, timezoneId: "America/Jamaica", locale: "en-US" } });
