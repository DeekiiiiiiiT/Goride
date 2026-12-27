import base from "./playwright.fleet-fuel-check.config";

/** Clutter text and header alerts on five Fleet screens, phone + tablet + desktop. Nothing here saves. Run: pnpm check:fleet-declutter */
export default {
  ...base,
  testMatch: /fleet-(declutter|car-circle|bank-keep)\.spec\.ts/,
  outputDir: "test-results/fleet-declutter",
  fullyParallel: true,
  workers: 4,
  projects: [
    { name: "phone", use: { viewport: { width: 393, height: 852 } } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
};
