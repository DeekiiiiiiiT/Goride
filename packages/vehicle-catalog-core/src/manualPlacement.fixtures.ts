/**
 * Live cases (29 Nov 2026) for the placement rule: the nine Toyota C-HR catalogue versions and the Roomy.
 * One fixture file, two runners: vitest (manualPlacement.test.ts) and Deno (_fleet-server/manual_placement.test.ts).
 * No imports, so Deno can read it straight from the package.
 */

export const CHR = {
  MAXH10: { id: "maxh10", label: "2019-2023 · 2WD · Hybrid 2.0", engineCode: "M20A-FXS", engineType: "Hybrid (2.0L)", drivetrain: "2WD", transmission: "eCVT", yearFrom: 2019, yearTo: 2023 },
  NGX10_3BA: { id: "ngx10-3ba", label: "2019-2023 · 2WD · Turbo", engineCode: "8NR-FTS", engineType: "Turbo", drivetrain: "2WD", transmission: "CVT", yearFrom: 2019, yearTo: 2023 },
  NGX10_CBA: { id: "ngx10-cba", label: "2016-2019 · 2WD · Turbo", engineCode: "8NR-FTS", engineType: "Turbo", drivetrain: "2WD", transmission: "CVT", yearFrom: 2016, yearTo: 2019 },
  NGX10_MT: { id: "ngx10-mt", label: "2016-2023 · 2WD · Turbo · MT", engineCode: "8NR-FTS", engineType: "Turbo", drivetrain: "2WD", transmission: "MT", yearFrom: 2016, yearTo: 2023 },
  NGX50: { id: "ngx50", label: "2016-2019 · 4WD · Turbo", engineCode: "8NR-FTS", engineType: "Turbo", drivetrain: "4WD", transmission: "CVT", yearFrom: 2016, yearTo: 2019 },
  ZGX10: { id: "zgx10", label: "2016-2022 · 2WD · 2.0", engineCode: "3ZR-FAE", engineType: null, drivetrain: "2WD", transmission: "CVT", yearFrom: 2016, yearTo: 2022 },
  ZYX10: { id: "zyx10", label: "2016-2019 · 2WD · Hybrid", engineCode: "2ZR-FXE", engineType: "Hybrid", drivetrain: "2WD", transmission: "eCVT", yearFrom: 2016, yearTo: 2019 },
  ZYX11: { id: "zyx11", label: "2019-2023 · 2WD · Hybrid", engineCode: "2ZR-FXE", engineType: "Hybrid", drivetrain: "2WD", transmission: "eCVT", yearFrom: 2019, yearTo: 2023 },
  ZYX20: { id: "zyx20", label: "2023- · 2WD · Hybrid", engineCode: "2ZR-FXE", engineType: "Hybrid", drivetrain: "2WD", transmission: "eCVT", yearFrom: 2023, yearTo: null },
} as const;

export const CHR_ALL = Object.values(CHR);
export const CHR_TURBO_IDS = ["ngx10-3ba", "ngx10-cba", "ngx10-mt", "ngx50"];
export const CHR_HYBRID_18_IDS = ["zyx10", "zyx11", "zyx20"];

/** The five C-HR books with the engine the owner will confirm for each (review §15 step 8). */
export const CHR_BOOKS = {
  hybridJp: { engineCodes: ["2ZR-FXE"] },
  turboJp2017: { engineCodes: ["8NR-FTS"] },
  turboJp2019: { engineCodes: ["8NR-FTS"] },
  usTwoLitre: { engineCodes: ["3ZR-FAE"] },
  european: { engineCodes: ["8NR-FTS"] },
  notAnswered: {},
} as const;

export const ROOMY = [
  { id: "fe-2wd", label: "2020- · 2WD · 1KR-FE", engineCode: "1KR-FE", engineType: "Petrol", drivetrain: "2WD", transmission: "CVT" },
  { id: "fe-4wd", label: "2020- · 4WD · 1KR-FE", engineCode: "1KR-FE", engineType: "Petrol", drivetrain: "4WD", transmission: "CVT" },
  { id: "vet-2wd", label: "2020- · 2WD · 1KR-VET turbo", engineCode: "1KR-VET", engineType: "Turbo", drivetrain: "2WD", transmission: "CVT" },
];
