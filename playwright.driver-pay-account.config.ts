import base from "./playwright.driver-bank.config";

/** The account drivers pay into and the week they pay for: one per company, so the screen sizes go one after the other. */
export default { ...base, testMatch: /driver-pay-(account|week|to)\.spec\.ts/, outputDir: "test-results/driver-pay-account", workers: 1 };
