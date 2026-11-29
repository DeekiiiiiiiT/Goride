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

/**
 * The Probox 1st generation, as the catalogue holds it (29 Nov 2026): NCP52V is the CNG van (1NZ-FNE), the other
 * five are petrol. The 2010 / 2012 / 2013 books print ガソリン車 and ＣＮＧ車 side by side (PDF p. 331 / 351 / 339) and
 * their 型式 table prints NCP52V · 1NZ-FNE（1.5L CNG）.
 */
export const PROBOX = [
  { id: "ncp50v", label: "2002–2014 · 2WD · 2NZ-FE", engineCode: "2NZ-FE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "4AT / MT", market: "JP", yearFrom: 2002, yearTo: 2014, monthFrom: 7, monthTo: 8 },
  { id: "ncp51v", label: "2002–2014 · 2WD · 1NZ-FE", engineCode: "1NZ-FE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "4AT / MT", market: "JP", yearFrom: 2002, yearTo: 2014, monthFrom: 7, monthTo: 8 },
  { id: "ncp52v", label: "2002–2014 · 2WD · 1NZ-FNE", engineCode: "1NZ-FNE", fuelType: "CNG", fuelCategory: "CNG", drivetrain: "2WD", transmission: null, market: "JP", yearFrom: 2002, yearTo: 2014, monthFrom: 7, monthTo: 8 },
  { id: "ncp55v", label: "2002–2014 · 4WD · 1NZ-FE", engineCode: "1NZ-FE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "4AT", market: "JP", yearFrom: 2002, yearTo: 2014, monthFrom: 7, monthTo: 8 },
  { id: "ncp58g", label: "2002–2014 · 2WD · 1NZ-FE", engineCode: "1NZ-FE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: null, market: "JP", yearFrom: 2002, yearTo: 2014, monthFrom: 7, monthTo: 8 },
  { id: "ncp59g", label: "2002–2014 · 4WD · 1NZ-FE", engineCode: "1NZ-FE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: null, market: "JP", yearFrom: 2002, yearTo: 2014, monthFrom: 7, monthTo: 8 },
];
export const PROBOX_PETROL_IDS = ["ncp50v", "ncp51v", "ncp55v", "ncp58g", "ncp59g"];
/** The 2010 / 2012 books' engine answer (1NZ-FNE printed, BU-ENG-18); the 2013 book's saved answer lacks it. */
export const PROBOX_BOOK = { engineCodes: ["1NZ-FE", "2NZ-FE", "1NZ-FNE"], market: "JP", marketGate: true };

/** The HiAce the 12 books cover: KDH201V / GDH201V diesel (1KD-FTV / 1GD-FTV), TRH200V petrol (1TR-FE). */
export const HIACE = [
  { id: "kdh201v", label: "2004- · 2WD · diesel", engineCode: "1KD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", drivetrain: "2WD", transmission: "4AT", market: "JP" },
  { id: "gdh201v", label: "2017- · 2WD · diesel", engineCode: "1GD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", drivetrain: "2WD", transmission: "6AT", market: "JP" },
  { id: "trh200v", label: "2004- · 2WD · petrol", engineCode: "1TR-FE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "4AT", market: "JP" },
];
export const HIACE_BOOK = { engineCodes: ["1KD-FTV", "1GD-FTV", "1TR-FE"], market: "JP", marketGate: true };

/** The C-HR hybrid's engine is petrol (2ZR-FXE): its book prints ガソリン, but the car itself is a hybrid. */
export const CHR_FUEL = [
  { id: "zyx11", label: "2019–2023 · 2WD · Hybrid", engineCode: "2ZR-FXE", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "2WD", transmission: "eCVT", market: "JP", yearFrom: 2019, yearTo: 2023 },
  { id: "ngx10", label: "2019–2023 · 2WD · Turbo", engineCode: "8NR-FTS", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "2WD", transmission: "CVT", market: "JP", yearFrom: 2019, yearTo: 2023 },
];
