import base from "./playwright.fleet-fuel-check.config";

/** A saved split no week is charged with, and trips picked fill to fill. Test copy only. `pnpm check:fuel-split-unused` */
export default {
  ...base,
  testMatch: /fuel-(split-unused|fill-span-trips|finalize-driver-half)\.spec\.ts/,
  outputDir: "test-results/fuel-split-unused",
  projects: [
    { name: "phone", testMatch: /fuel-split-unused/, use: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 } },
    { name: "tablet", testMatch: /fuel-split-unused/, use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
};
