import { defineConfig } from "@playwright/test";
process.env.PLUG_PHONE = "1";
/** Every Roam Plug scenario, in the "Roam Plug TEST" app on a real phone over USB. How: see the top of e2e/plugPhone.ts. */
export default defineConfig({ testDir: "../e2e", testMatch: ["plugstock-*.spec.ts", "plugroad-*.spec.ts", "plugphone-*.spec.ts"], outputDir: "../test-results/plug-real-phone", timeout: 90_000, workers: 1, retries: 0, reporter: "list", expect: { timeout: 10_000 }, projects: [{ name: "phone" }] });
