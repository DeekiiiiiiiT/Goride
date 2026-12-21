import { defineConfig } from "@playwright/test";
import { TESTCOPY_SLOT, testcopyUrl } from "./e2e/testcopySlot";

/**
 * Dominion Fuel S1 — Station checks, on the local TEST COPY (fake data). Puts the fake held fills back before each scenario.
 *
 *   pnpm testcopy [--slot=b --built]     (once; slot a = Dominion 5180, b = 5190, c = 5200)
 *   $env:TESTCOPY_SLOT = "b"           to run the checks on slot b
 *   pnpm check:station-checks            Dominion scenarios, phone + desktop → "N passed / M failed"
 *   pnpm check:station-checks:fleet      Fleet held-fill scenarios (Fleet on 5181; playwright.station-checks.fleet.config.ts)
 *
 * Another copy: DOMINION_URL / FLEET_URL (a test-copy build only, never live).
 */
export function stationChecksConfig(app: "dominion" | "fleet") {
  const fleet = app === "fleet";
  const baseURL = fleet
    ? process.env.FLEET_URL || testcopyUrl("fleet", "localhost")
    : process.env.DOMINION_URL || testcopyUrl("dominion");

  return defineConfig({
    testDir: "./e2e",
    testMatch: fleet
      ? /fleet-station-checks\.spec\.ts/
      : /dominion-station-checks\.spec\.ts/,
    outputDir: "test-results/station-checks",
    globalSetup: fleet
      ? "./e2e/fleetTestcopySignIn.ts"
      : "./e2e/dominionTestcopySignIn.ts",
    fullyParallel: false,
    workers: 1,
    retries: 0,
    timeout: 120_000,
    expect: { timeout: 15_000 },
    reporter: [["list"]],
    use: {
      baseURL,
      storageState: fleet
        ? `test-results/.fleet-testcopy-owner-${TESTCOPY_SLOT}.json`
        : `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`,
      actionTimeout: 20_000,
      screenshot: "only-on-failure",
      trace: "off",
      serviceWorkers: "block",
    },
    projects: [
      {
        name: "phone",
        use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 },
      },
      { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    ],
  });
}

export default stationChecksConfig(
  process.env.STATION_CHECKS_APP === "fleet" ? "fleet" : "dominion",
);
