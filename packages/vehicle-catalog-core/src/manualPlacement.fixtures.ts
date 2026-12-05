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

/**
 * The 2021-12 Pixis Van generation, as the book's 車両仕様 table prints it (PDF p.407, printed p.403) and as the live
 * catalogue holds it after `docs/manuals_pixis_van_four_cars_LIVE_apply.sql` (BU-ENG-37): S700M (2WD, rear drive) and
 * S710M (4WD), each with a `KF-VE` car and a `KF-VET` turbo one — four cars, never two with the engine family `KF`.
 */
export const PIXIS_VAN_CARS = [
  { id: "s700m-kfve", label: "Pixis Van · 2021– · S700M · KF-VE", engineCode: "KF-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", market: "JP", yearFrom: 2021 },
  { id: "s700m-kfvet", label: "Pixis Van · 2021– · S700M · KF-VET Turbo", engineCode: "KF-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", market: "JP", yearFrom: 2021 },
  { id: "s710m-kfve", label: "Pixis Van · 2021– · S710M · KF-VE", engineCode: "KF-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", market: "JP", yearFrom: 2021 },
  { id: "s710m-kfvet", label: "Pixis Van · 2021– · S710M · KF-VET Turbo", engineCode: "KF-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", market: "JP", yearFrom: 2021 },
];
export const PIXIS_VAN_BOOK = { engineCodes: ["KF-VE", "KF-VET"], market: "JP", marketGate: true };
export const PIXIS_VAN_IDS = {
  nonTurbo: ["s700m-kfve", "s710m-kfve"],
  turbo: ["s700m-kfvet", "s710m-kfvet"],
  s700m: ["s700m-kfve", "s700m-kfvet"],
  s710m: ["s710m-kfve", "s710m-kfvet"],
};

/**
 * The 2011-12 … 2021-11 Pixis Van generation with the gearboxes and drives its own service-data pages print
 * (BU-ENG-38; pdf.js + apps/admin/public/pdfjs-cmaps, 30 Nov 2026). The 2011 book's p.255 prints `M/T車` (`2WD 約1.1`,
 * `4WD 約1.95（トランスファ含む）`) and `A/T車` (`約1.7（ドレーン）、約4.6（全容量）`), p.256 prints the coolant for
 * `ターボ車以外` / `ターボ車` × `M/T車` / `A/T車`, and p.144 prints `4速オートマチック` while p.139 has the five shift
 * positions — so 5MT and 4AT, 2WD (rear drive) and 4WD, non-turbo and turbo: eight cars.
 */
export const PIXIS_VAN_2011_CARS = [
  { id: "na-5mt-2wd", label: "Pixis Van · 2011–2021 · KF · 5MT · 2WD", engineCode: "KF", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "5MT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "na-4at-2wd", label: "Pixis Van · 2011–2021 · KF · 4AT · 2WD", engineCode: "KF", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "4AT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "na-5mt-4wd", label: "Pixis Van · 2011–2021 · KF · 5MT · 4WD", engineCode: "KF", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "5MT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "na-4at-4wd", label: "Pixis Van · 2011–2021 · KF · 4AT · 4WD", engineCode: "KF", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "4AT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "tb-5mt-2wd", label: "Pixis Van · 2011–2021 · KF Turbo · 5MT · 2WD", engineCode: "KF", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "5MT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "tb-4at-2wd", label: "Pixis Van · 2011–2021 · KF Turbo · 4AT · 2WD", engineCode: "KF", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "4AT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "tb-5mt-4wd", label: "Pixis Van · 2011–2021 · KF Turbo · 5MT · 4WD", engineCode: "KF", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "5MT", market: "JP", yearFrom: 2011, yearTo: 2021 },
  { id: "tb-4at-4wd", label: "Pixis Van · 2011–2021 · KF Turbo · 4AT · 4WD", engineCode: "KF", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "4AT", market: "JP", yearFrom: 2011, yearTo: 2021 },
];
export const PIXIS_VAN_2011_BOOK = { engineCodes: ["KF"], market: "JP", marketGate: true };
export const PIXIS_VAN_2011_IDS = {
  nonTurbo: ["na-5mt-2wd", "na-4at-2wd", "na-5mt-4wd", "na-4at-4wd"],
  turbo: ["tb-5mt-2wd", "tb-4at-2wd", "tb-5mt-4wd", "tb-4at-4wd"],
  manual: ["na-5mt-2wd", "na-5mt-4wd", "tb-5mt-2wd", "tb-5mt-4wd"],
  automatic: ["na-4at-2wd", "na-4at-4wd", "tb-4at-2wd", "tb-4at-4wd"],
  twoWheelDrive: ["na-5mt-2wd", "na-4at-2wd", "tb-5mt-2wd", "tb-4at-2wd"],
  fourWheelDrive: ["na-5mt-4wd", "na-4at-4wd", "tb-5mt-4wd", "tb-4at-4wd"],
};

/**
 * The 2021-12 → Pixis Van generation with the gearboxes its maintenance-data pages print (BU-ENG-38): p.404 / p.402
 * print `トランスミッション（オートマチックトランスミッション）` on `トヨタ純正 CVT フルード FE` (2WD 5.12, 4WD 5.76),
 * `トランスファー（オートマチックトランスミッション車の 4WD 車）` 0.7, and `マニュアルトランスミッション＆トランスファー`
 * 2WD 1.1 / 4WD 1.95; p.171 prints `5 速から R へ…` for the manual. So CVT and 5MT, beside the four 車両仕様 rows.
 */
export const PIXIS_VAN_2021_CARS = [
  { id: "s700m-kfve-cvt", label: "Pixis Van · 2021– · S700M · KF-VE · CVT", engineCode: "KF-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "CVT", market: "JP", yearFrom: 2021 },
  { id: "s700m-kfve-5mt", label: "Pixis Van · 2021– · S700M · KF-VE · 5MT", engineCode: "KF-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "5MT", market: "JP", yearFrom: 2021 },
  { id: "s700m-kfvet-cvt", label: "Pixis Van · 2021– · S700M · KF-VET Turbo · CVT", engineCode: "KF-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "CVT", market: "JP", yearFrom: 2021 },
  { id: "s700m-kfvet-5mt", label: "Pixis Van · 2021– · S700M · KF-VET Turbo · 5MT", engineCode: "KF-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FR", transmission: "5MT", market: "JP", yearFrom: 2021 },
  { id: "s710m-kfve-cvt", label: "Pixis Van · 2021– · S710M · KF-VE · CVT", engineCode: "KF-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP", yearFrom: 2021 },
  { id: "s710m-kfve-5mt", label: "Pixis Van · 2021– · S710M · KF-VE · 5MT", engineCode: "KF-VE", engineType: null, fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "5MT", market: "JP", yearFrom: 2021 },
  { id: "s710m-kfvet-cvt", label: "Pixis Van · 2021– · S710M · KF-VET Turbo · CVT", engineCode: "KF-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP", yearFrom: 2021 },
  { id: "s710m-kfvet-5mt", label: "Pixis Van · 2021– · S710M · KF-VET Turbo · 5MT", engineCode: "KF-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "5MT", market: "JP", yearFrom: 2021 },
];
export const PIXIS_VAN_2021_IDS = {
  turboAutomatic: ["s700m-kfvet-cvt", "s710m-kfvet-cvt"],
  nonTurboManual: ["s700m-kfve-5mt", "s710m-kfve-5mt"],
  fourWheelAutomatic: ["s710m-kfve-cvt", "s710m-kfvet-cvt"],
  turbo: ["s700m-kfvet-cvt", "s700m-kfvet-5mt", "s710m-kfvet-cvt", "s710m-kfvet-5mt"],
  nonTurbo: ["s700m-kfve-cvt", "s700m-kfve-5mt", "s710m-kfve-cvt", "s710m-kfve-5mt"],
};

/**
 * The Crown line and the Prius as the catalogue derives them (BU-ENG-41). The two Crown books are the owner's own:
 *
 * - `CROWN-PHEV_OM_JP_M30J51V_1_2511.pdf` PDF p.640 prints `名称 型式 エンジン 電動機型式（フロント リヤ） 駆動方式 /
 *   CROWN AZSH39W A25A-FXS（2.5L ガソリン） 5NM 4NM 4WD（4 輪駆動）`, and its contents (p.3) names
 *   `プラグインハイブリッドシステム` — a phev.
 * - `CROWN-SEDAN-FCEV_OM_JP_M30K79V_1_2609.pdf` PDF p.542 prints `名称 型式 電動機型式 駆動方式 / CROWN KZSM30 3KM
 *   後輪駆動`, and p.540 prints `圧縮水素ガス 142.2L` and `FC スタック 16.4` — an fcev.
 *
 * The HEV Crown on the same `A25A-FXS` is the car a book must never reach by its engine alone; the Prius pair is the
 * same trap on `M20A-FXS`. `powertrain` is the catalogue's derived column and `modelCode` is the car's 型式 code.
 */
export const CROWN = [
  { id: "crown-hev", label: "Crown · 2022– · TZSH35 · Hybrid", model: "Crown", modelCode: "TZSH35", platformId: "fam-crown", engineCode: "A25A-FXS", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", powertrain: "hev", drivetrain: "4WD", transmission: "eCVT", market: "JP", yearFrom: 2022 },
  { id: "crown-phev", label: "Crown · 2023– · AZSH39W · Plug-in Hybrid", model: "Crown", modelCode: "AZSH39W", platformId: "fam-crown", engineCode: "A25A-FXS", engineType: "Plug-in Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", powertrain: "phev", drivetrain: "4WD", transmission: "eCVT", market: "JP", yearFrom: 2023 },
  { id: "crown-fcev", label: "Crown · 2024– · KZSM30 · Fuel Cell", model: "Crown", modelCode: "KZSM30", platformId: "fam-crown-fcev", engineCode: "3KM", engineType: "Fuel Cell", fuelType: "Hydrogen", fuelCategory: "Hydrogen", powertrain: "fcev", drivetrain: "FR", market: "JP", yearFrom: 2024 },
  { id: "crown-ice", label: "Crown · 2022– · TZSH35 · Petrol", model: "Crown", modelCode: "TZSH36", platformId: "fam-crown", engineCode: "A25A-FKS", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", powertrain: "ice", drivetrain: "4WD", transmission: "8AT", market: "JP", yearFrom: 2022 },
  { id: "prius-hev", label: "Prius · 2023– · MXWH60 · Hybrid", model: "Prius", modelCode: "MXWH60", platformId: "fam-prius", engineCode: "M20A-FXS", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", powertrain: "hev", drivetrain: "2WD", transmission: "eCVT", market: "JP", yearFrom: 2023 },
  { id: "prius-phev", label: "Prius · 2023– · MXWH62 · Plug-in Hybrid", model: "Prius", modelCode: "MXWH62", platformId: "fam-prius", engineCode: "M20A-FXS", engineType: "Plug-in Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", powertrain: "phev", drivetrain: "2WD", transmission: "eCVT", market: "JP", yearFrom: 2023 },
];

/** The PHEV Crown's book: `プラグインハイブリッドシステム` (p.3), `A25A-FXS` and `AZSH39W` (p.640). */
export const CROWN_PHEV_BOOK = { engineCodes: ["A25A-FXS"], market: "JP", marketGate: true, powertrain: "phev", modelCodes: ["AZSH39W"], families: ["fam-crown"] };

/** The FCEV Crown's book: `FC システム` (p.3), `圧縮水素ガス` (p.540), `KZSM30` `3KM` (p.542). */
export const CROWN_FCEV_BOOK = { engineCodes: ["3KM"], market: "JP", marketGate: true, powertrain: "fcev", modelCodes: ["KZSM30"], families: ["fam-crown-fcev"] };

/** The HEV Crown's book: `ハイブリッドシステム`, `TZSH35`. */
export const CROWN_HEV_BOOK = { engineCodes: ["A25A-FXS"], market: "JP", marketGate: true, powertrain: "hev", modelCodes: ["TZSH35"], families: ["fam-crown"] };

/** A book that proves its powertrain and no 型式 table: the powertrain alone decides. */
export const CROWN_PHEV_NO_CODES = { engineCodes: ["A25A-FXS"], market: "JP", marketGate: true, powertrain: "phev" };

/** A book that prints 型式 codes and proves no powertrain: the codes alone decide. */
export const CROWN_CODES_ONLY = { engineCodes: ["A25A-FXS"], market: "JP", marketGate: true, modelCodes: ["AZSH39W"] };

/** A book linked to the Crown family and printing a code no car carries: the family decides. */
export const CROWN_FAMILY_ONLY = { engineCodes: ["A25A-FXS"], market: "JP", marketGate: true, modelCodes: ["ZZZ999"], families: ["fam-crown"] };

/** Every car with an electric drive, and the petrol ones a plug-in / FC figure must never reach. */
export const CROWN_IDS = {
  phev: ["crown-phev"],
  hev: ["crown-hev"],
  fcev: ["crown-fcev"],
  ice: ["crown-ice"],
  electricDrive: ["crown-hev", "crown-phev", "crown-fcev", "prius-hev", "prius-phev"],
  plugin: ["crown-phev", "prius-phev"],
};
