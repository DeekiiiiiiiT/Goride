import { stationChecksConfig } from "./playwright.station-checks.config";

/**
 * Dominion Fuel S2 — the server rules (one guard, one verify gate, no customer data), on the local TEST COPY.
 *
 *   pnpm testcopy --slot=b --built --only=admin    (once)
 *   $env:TESTCOPY_SLOT = "b"
 *   pnpm check:fuel-server-rules                    → "N passed / M failed"
 */
const base = stationChecksConfig("dominion");
export default {
  ...base,
  testMatch: /dominion-fuel-server-rules\.spec\.ts/,
  outputDir: "test-results/fuel-server-rules",
  projects: (base.projects || []).filter((p) => p.name === "desktop"),
};
