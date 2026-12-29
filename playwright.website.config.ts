import { defineConfig } from "@playwright/test";
import { TESTCOPY_API } from "./e2e/testcopySlot";
import { websiteEnv } from "./e2e/websiteEnv";

/**
 * roamplug.app, every scenario (docs/plans/plug-website.md §11 and §13). Builds the website and serves it as the host does.
 *   node node_modules/@playwright/test/cli.js test -c playwright.website.config.ts          with stand-in answers (also on GitHub)
 *   WEBSITE_LIVE=1 TESTCOPY_SLOT=b node … test -c playwright.website.config.ts              against the test copy: real password, routes and contacts
 */
const live = process.env.WEBSITE_LIVE === "1", port = live ? 3019 : 3018, out = `build-standin-web-${port}`, url = `http://localhost:${port}`;
export default defineConfig({
  testDir: "./e2e", testMatch: live ? /website-live\.spec\.ts/ : /website-pages\.spec\.ts/, outputDir: `test-results/website-${port}`,
  fullyParallel: true, workers: process.env.CI ? 2 : 6, timeout: 60_000, expect: { timeout: 8_000 }, reporter: [["list"]],
  use: { launchOptions: { args: process.platform === "win32" ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : [] }, baseURL: url, actionTimeout: 8_000, serviceWorkers: "block", screenshot: "only-on-failure" },
  webServer: {
    command: `pnpm --filter @roam/plug exec vite build --config vite.web.config.ts --outDir ${out} --emptyOutDir && pnpm --filter @roam/plug exec vite preview --config vite.web.config.ts --outDir ${out} --port ${port} --strictPort`,
    url, reuseExistingServer: false, timeout: 120_000, env: live ? websiteEnv(TESTCOPY_API) : { VITE_SUPABASE_URL: "https://example.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "ci-placeholder-publishable-key", PLUG_ROUTES_FILE: "../../e2e/fixtures/website-routes.json" },
  },
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36" } },
    ...(live ? [] : [
      { name: "iphone", use: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" } },
      { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36" } },
      { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    ]),
  ],
});
