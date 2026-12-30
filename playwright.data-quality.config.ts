import base from "./playwright.platforms.config";

/**
 * Dominion → Vehicles → Data quality (docs/plans/data-quality-redesign.md). TEST COPY only: made-up cars and parts, removed at the end.
 *   $env:TESTCOPY_SLOT = "c"; pnpm exec playwright test -c playwright.data-quality.config.ts
 * PICTURES=<folder outside the repo> also saves a picture of each screen there.
 */
export default { ...base, testMatch: /data-quality-scenarios\.spec\.ts/, outputDir: "test-results/data-quality" };
