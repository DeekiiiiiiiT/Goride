import { defineConfig } from "@playwright/test";
import { testcopyUrl } from "./e2e/testcopySlot";

/**
 * Packages (docs/plans/fleet-packages.md). TEST COPY only: made-up companies, everything put back at the end.
 *   pnpm exec playwright test -c playwright.fleet-packages.config.ts
 */
const sizes = [
  { name: "phone", use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true } },
  { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
  { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
];
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results/fleet-packages",
  use: { baseURL: testcopyUrl("fleet", "localhost"), contextOptions: { reducedMotion: "reduce" }, trace: "off", screenshot: "off", video: "off" },
  projects: [
    { name: "driver", testMatch: /fleet-packages-driver\.spec\.ts/ },
    { name: "server", testMatch: /fleet-packages-server\.spec\.ts/ },
    { name: "trial-server", testMatch: /fleet-packages-trial-server\.spec\.ts/ },
    { name: "bills-server", testMatch: /fleet-packages-bills-server\.spec\.ts/ },
    ...sizes.map((s) => ({ ...s, name: `bills-${s.name}`, testMatch: /fleet-packages-bills\.spec\.ts/ })),
    ...sizes.map((s) => ({ ...s, name: `trial-${s.name}`, testMatch: /fleet-packages-trial\.spec\.ts/ })),
    ...sizes.map((s) => ({ ...s, testMatch: /fleet-packages-screens\.spec\.ts/ })),
    ...sizes.map((s) => ({ ...s, name: `company-${s.name}`, testMatch: /fleet-packages-company\.spec\.ts/ })),
  ],
});
