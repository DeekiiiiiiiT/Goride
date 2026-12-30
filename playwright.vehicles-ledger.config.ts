import base from "./playwright.dominion-vehicles-check.config";

/** All the Vehicles modules on one ledger (docs/plans/vehicles-one-ledger.md). TEST COPY only; the made-up cars are removed at the end. */
export default {
  ...base,
  testMatch: /dominion-vehicles-ledger\.spec\.ts/,
  outputDir: "test-results/vehicles-ledger",
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 } } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
};
