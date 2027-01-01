import base from "./playwright.driver-bank.config";

/** Logos from Dominion showing in Roam Fleet (docs/plans/dominion-logos.md). Nothing is saved. Driver: playwright.company-logos-driver.config.ts */
export default { ...base, testMatch: /company-logos-fleet\.spec\.ts/, outputDir: "test-results/company-logos" };
