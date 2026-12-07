/** The live C-HR / Roomy cases through the edge copy (same fixtures as the package's vitest). */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { gearboxOf, placeRow, tickNote, tickVersions, tickWholeBook, withoutFigureWords } from "./manual_placement.ts";
import {
  CHR_ALL,
  CHR_BOOKS,
  CHR_FUEL,
  CHR_HYBRID_18_IDS,
  CHR_TURBO_IDS,
  CROWN,
  CROWN_CODES_ONLY,
  CROWN_FAMILY_ONLY,
  CROWN_FCEV_BOOK,
  CROWN_HEV_BOOK,
  CROWN_IDS,
  CROWN_PHEV_BOOK,
  CROWN_PHEV_NO_CODES,
  HIACE,
  HIACE_BOOK,
  PIXIS_VAN_2011_BOOK,
  PIXIS_VAN_2011_CARS,
  PIXIS_VAN_2011_IDS,
  PIXIS_VAN_2021_CARS,
  PIXIS_VAN_2021_IDS,
  PIXIS_VAN_BOOK,
  PIXIS_VAN_CARS,
  PIXIS_VAN_IDS,
  PROBOX,
  PROBOX_BOOK,
  PROBOX_PETROL_IDS,
  ROOMY,
} from "../../../packages/vehicle-catalog-core/src/manualPlacement.fixtures.ts";

Deno.test("hybrid book: no 1.2 turbo car; PCU on the hybrids", () => {
  assertEquals(tickVersions(null, CHR_ALL, CHR_BOOKS.hybridJp).ids, CHR_HYBRID_18_IDS);
  assertEquals(tickVersions("Power control unit", CHR_ALL, CHR_BOOKS.hybridJp).ids, CHR_HYBRID_18_IDS);
});

Deno.test("engine not answered: nothing ticked, asks", () => {
  assertEquals(tickVersions(null, CHR_ALL, CHR_BOOKS.notAnswered).ask, "engine");
  assertEquals(tickWholeBook(CHR_ALL, CHR_BOOKS.notAnswered).ids, []);
});

Deno.test("1.2 turbo books: the turbos; Automatic transmission = the CVT cars", () => {
  assertEquals(tickVersions(null, CHR_ALL, CHR_BOOKS.turboJp2019).ids, CHR_TURBO_IDS);
  assertEquals(tickVersions("Automatic transmission", CHR_ALL, CHR_BOOKS.turboJp2017).ids, ["ngx10-3ba", "ngx10-cba", "ngx50"]);
});

Deno.test("US 2.0 book: the 2.0 only", () => {
  assertEquals(placeRow({ kind: "fluid", key: "brake_fluid", appliesTo: null, value: {} }, CHR_ALL, CHR_BOOKS.usTwoLitre).ids, ["zgx10"]);
});

Deno.test("Step 5b item 4: an equipment word is an option on every car; only part / figure words still wait", () => {
  // Step 5b item 4 reverses the old answer for a word that names an OPTION of the car: "with the electric parking
  // brake" is kept as that option on every car the book covers (the value never becomes a car's plain figure), so it is
  // no longer a wait (docs/manuals-self-running-audit.md §5 "Step 5b", items 3-4).
  const equipment = tickVersions("with the electric parking brake", ROOMY, { engineCodes: [] });
  assertEquals(equipment.ids.length, ROOMY.length);
  assertEquals(equipment.resolved, true);
  // A remark left with nothing but a part / figure word still proves no car: that one keeps waiting.
  assertEquals(tickVersions("Rear", ROOMY, { engineCodes: [] }).ids, []);
  assertEquals(tickVersions("Rear", ROOMY, { engineCodes: [] }).ask, "remark");
  // Batch C3: "without the thing" is the book's labelled option on every car it covers.
  assertEquals(tickVersions("without the electric parking brake", ROOMY, { engineCodes: [] }).ids.length, ROOMY.length);
});

Deno.test("BU-ENG-21: the Probox CNG note goes on the CNG van only (NCP52V)", () => {
  // The books print ガソリン車 and ＣＮＧ車 side by side (PDF p. 331 / 351 / 339) and NCP52V · 1NZ-FNE（1.5L CNG）
  // in their 型式 table. The stored note the reader wrote is "CNG vehicles".
  for (const note of ["CNG vehicles", "ＣＮＧ車", "CNG車", "圧縮天然ガス", "1NZ-FNE（1.5L CNG）"]) {
    assertEquals(tickVersions(note, PROBOX, PROBOX_BOOK).ids, ["ncp52v"], note);
  }
  // The other line of the same table is for the petrol vans, never the CNG van.
  assertEquals(tickVersions("Gasoline vehicles", PROBOX, PROBOX_BOOK).ids, PROBOX_PETROL_IDS);
});

Deno.test("BU-ENG-21: a fuel word with no matching car stays waiting, never every car", () => {
  // The 2013 book's saved engine answer is 1NZ-FE + 2NZ-FE, so its CNG van is another engine: no car, a reason.
  const t = tickVersions("CNG vehicles", PROBOX, { engineCodes: ["1NZ-FE", "2NZ-FE"], market: "JP", marketGate: true });
  assertEquals(t.ids, []);
  assertEquals(t.resolved, false);
  assertEquals(t.refused?.includes("ncp52v"), true);
  assertEquals(typeof tickNote(t, "CNG vehicles"), "string");
  // A petrol note in a diesel-only scope is no car either.
  const dieselOnly = HIACE.filter((c) => c.id !== "trh200v");
  const p = tickVersions("Gasoline vehicles", dieselOnly, HIACE_BOOK);
  assertEquals(p.ids, []);
  assertEquals(typeof tickNote(p, "Gasoline vehicles"), "string");
});

Deno.test("BU-ENG-21: diesel and petrol notes on the HiAce go on their own engines", () => {
  assertEquals(tickVersions("Diesel vehicles, 2WD", HIACE, HIACE_BOOK).ids, ["kdh201v", "gdh201v"]);
  assertEquals(tickVersions("Diesel vehicles", HIACE, HIACE_BOOK).ids, ["kdh201v", "gdh201v"]);
  assertEquals(tickVersions("Diesel", HIACE, HIACE_BOOK).ids, ["kdh201v", "gdh201v"]);
  assertEquals(tickVersions("Gasoline vehicles, 2WD", HIACE, HIACE_BOOK).ids, ["trh200v"]);
  assertEquals(tickVersions("ガソリン車", HIACE, HIACE_BOOK).ids, ["trh200v"]);
});

Deno.test("BU-ENG-21: a hybrid book's ガソリン line keeps its hybrid car", () => {
  // 2ZR-FXE（1.8L ガソリン）: the hybrid's engine is petrol, so the fuel word includes the hybrid car (ZYX11).
  assertEquals(tickVersions("2ZR-FXE（1.8L ガソリン）", CHR_FUEL, { engineCodes: ["2ZR-FXE", "8NR-FTS"], market: "JP", marketGate: true }).ids, ["zyx11"]);
  // BU-ENG-48 (Claude's check): `ガソリン車` is the petrol CAR; with only the hybrid in scope it waits, never on the hybrid.
  assertEquals(tickVersions("ガソリン車", CHR_FUEL, { engineCodes: ["2ZR-FXE"], market: "JP", marketGate: true }).ids, []);
  // A book written for petrol and hybrid alike (BU-ENG-05's both-fuel note) is every car it covers, never none.
  assertEquals(
    tickVersions("ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids,
    ["zyx11", "ngx10"],
  );
  // "Hybrid system" is a part of the car, not a fuel: the part rule still ticks the hybrid car.
  assertEquals(tickVersions("Hybrid system", CHR_FUEL, { engineCodes: [], market: "JP", marketGate: true }).ids, ["zyx11"]);
});

Deno.test("BU-ENG-36: a bare 2WD figure goes on a rear-drive (FR) van too; FF/front-drive still never does", () => {
  const vans = [
    { id: "s700m", label: "Pixis Van S700M", engineCode: "KF", drivetrain: "FR", market: "JP" },
    { id: "s710m", label: "Pixis Van S710M", engineCode: "KF", drivetrain: "4WD", market: "JP" },
  ];
  const book = { engineCodes: ["KF"], market: "JP", marketGate: true };
  assertEquals(tickVersions("2WD", vans, book).ids, ["s700m"]);
  assertEquals(tickVersions("4WD", vans, book).ids, ["s710m"]);
  const front = tickVersions("FF", vans, book);
  assertEquals(front.ids, []);
  assertEquals(front.resolved, false);
});

Deno.test("BU-ENG-37: the 2021-12 Pixis Van's four cars — a KF-VET figure ticks only the turbo cars", () => {
  // The book prints four rows: S700M KF-VE, S700M KF-VET, S710M KF-VE, S710M KF-VET (PDF p.407, printed p.403).
  assertEquals(tickVersions("KF-VET", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.turbo);
  assertEquals(tickVersions("KF-VE", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.nonTurbo);
  // The fuel word the row prints sits beside the engine code: the code still decides.
  assertEquals(tickVersions("KF-VET（ガソリン）", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.turbo);
  // The code matches whole: neither code from a later book ticks the older car whose engine is `KF`.
  const kfOnly = [{ id: "kf", label: "Pixis Van 2011", engineCode: "KF", drivetrain: "FR", market: "JP" }];
  assertEquals(tickVersions("KF-VET", kfOnly, PIXIS_VAN_BOOK).ids, []);
  assertEquals(tickVersions("KF-VE", kfOnly, PIXIS_VAN_BOOK).ids, []);
});

Deno.test("BU-ENG-37: ターボ車 / ターボ車以外 pick the turbo and non-turbo cars; 2WD / 4WD pick their model code", () => {
  assertEquals(tickVersions("ターボ車", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.turbo);
  assertEquals(tickVersions("ターボ車以外", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.nonTurbo);
  assertEquals(tickVersions("2WD 車（後輪駆動）", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.s700m);
  assertEquals(tickVersions("4WD 車（4 輪駆動）", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_IDS.s710m);
});

Deno.test("BU-ENG-37 check: a drive word plus turbo / engine words ticks only the car both name", () => {
  const vans = [
    { id: "s700m-ve", label: "S700M", engineCode: "KF-VE", drivetrain: "FR", market: "JP" },
    { id: "s700m-vet", label: "S700M", engineCode: "KF-VET", engineType: "Turbo", drivetrain: "FR", market: "JP" },
    { id: "s710m-ve", label: "S710M", engineCode: "KF-VE", drivetrain: "4WD", market: "JP" },
    { id: "s710m-vet", label: "S710M", engineCode: "KF-VET", engineType: "Turbo", drivetrain: "4WD", market: "JP" },
  ];
  const book = { engineCodes: ["KF-VE", "KF-VET"], market: "JP", marketGate: true };
  assertEquals(tickVersions("2WD車（ターボ車）", vans, book).ids, ["s700m-vet"]);
  assertEquals(tickVersions("4WD車 ターボ車以外", vans, book).ids, ["s710m-ve"]);
  assertEquals(tickVersions("2WD車 KF-VET", vans, book).ids, ["s700m-vet"]);
  assertEquals(tickVersions("2WD turbo", vans, book).ids, ["s700m-vet"]);
  assertEquals(tickVersions("4WD車", vans, book).ids, ["s710m-ve", "s710m-vet"]);
});

// ---------------------------------------------------------------------------
// BU-ENG-38 (30 Nov 2026): the Pixis Van cars carry the gearboxes and drives their own pages print, the books'
// remarks name them, a differential remark names a differential, and the words that describe a figure never stop a
// placement. Every remark below is one the live books produced (read-only, 30 Nov).
// ---------------------------------------------------------------------------

Deno.test("BU-ENG-38 (a): a gearbox remark ticks the cars that gearbox and its other words name", () => {
  // The 2011-12 … 2021-11 generation: 5MT / 4AT, 2WD (rear drive) / 4WD, non-turbo / turbo.
  assertEquals(tickVersions("Turbo, A/T", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, ["tb-4at-2wd", "tb-4at-4wd"]);
  assertEquals(tickVersions("Except turbo, M/T", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, ["na-5mt-2wd", "na-5mt-4wd"]);
  assertEquals(tickVersions("Automatic transmission, 4WD", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, ["na-4at-4wd", "tb-4at-4wd"]);
  assertEquals(tickVersions("M/T, 2WD", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, ["na-5mt-2wd", "tb-5mt-2wd"]);
  // The reader dropped the slash on four rows ("Except turbo, AT"): the upper-case token is still the gearbox.
  assertEquals(tickVersions("Except turbo, AT", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, ["na-4at-2wd", "na-4at-4wd"]);
  assertEquals(tickVersions("Except turbo, MT", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, ["na-5mt-2wd", "na-5mt-4wd"]);
  // The 2021-12 generation: CVT / 5MT beside the four 車両仕様 rows.
  assertEquals(tickVersions("Turbo, A/T", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_2021_IDS.turboAutomatic);
  assertEquals(tickVersions("Except turbo, M/T", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_2021_IDS.nonTurboManual);
  assertEquals(tickVersions("Automatic transmission, 4WD", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids, PIXIS_VAN_2021_IDS.fourWheelAutomatic);
  // The live remark uses the book's own table wording (p.404, printed p.400): マニュアルトランスミッション＆トランスファー.
  assertEquals(tickVersions("Manual transmission, 2WD", PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK).ids, ["s700m-kfve-5mt", "s700m-kfvet-5mt"]);
});

Deno.test("BU-ENG-38 (a): A/T, M/T, A車 and M車 are the book's gearbox words; T車 and T/M name none Roam can prove", () => {
  assertEquals(gearboxOf("a t"), "automatic");
  assertEquals(gearboxOf("m t"), "manual");
  assertEquals(tickVersions("A車", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, PIXIS_VAN_2011_IDS.automatic);
  assertEquals(tickVersions("M車", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, PIXIS_VAN_2011_IDS.manual);
  // Step 5b item 3 reverses the 4c answer: an option word is an option on ANY key, so "with rear heater" beside a
  // gearbox word is the manual cars' rear-heater figure (kept as that option), not a wait.
  assertEquals(tickVersions("M車, with rear heater", PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK).ids, PIXIS_VAN_2011_IDS.manual);
  // Step 5b item 4: `T車` / `T/M` name no gearbox Roam can prove, and they are not a word the catalogue records either,
  // so the figure is kept as an option of every car instead of waiting — an option (never the car's plain figure), which
  // is exactly what the audit's "a word no rule reads is an option, not a wait" asks for. The book still has no gearbox
  // for that figure, and nothing is guessed about one.
  for (const note of ["T車", "T/M"]) {
    const t = tickVersions(note, PIXIS_VAN_2011_CARS, PIXIS_VAN_2011_BOOK);
    assertEquals(t.ids.length, PIXIS_VAN_2011_CARS.length, note);
    assertEquals(t.resolved, true, note);
  }
});

Deno.test("BU-ENG-38 (b): a gearbox remark on a scope with no gearbox on record is a missing vehicle", () => {
  assertEquals(tickVersions("A/T", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).missing, "AUTOMATIC GEARBOX");
  assertEquals(tickVersions("M/T", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).missing, "MANUAL GEARBOX");
  assertEquals(tickVersions("CVT", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).missing, "CVT");
  assertEquals(tickVersions("A/T", PIXIS_VAN_CARS, PIXIS_VAN_BOOK).ids, []);
  const note = tickNote(tickVersions("Automatic transmission", PIXIS_VAN_CARS, PIXIS_VAN_BOOK), "Automatic transmission");
  assertEquals(/AUTOMATIC GEARBOX/.test(String(note)), true);
  // A half-recorded scope still asks; every car on record without it is still a missing version.
  const mixed = [{ id: "mt", label: "5MT car", engineCode: "KF", transmission: "5MT", market: "JP" }, { id: "none", label: "no gearbox", engineCode: "KF", market: "JP" }];
  assertEquals(tickVersions("A/T", mixed, { market: "JP", marketGate: true }).ask, "remark");
  assertEquals(tickVersions("CVT", [PIXIS_VAN_2021_CARS[0], PIXIS_VAN_2021_CARS[1]], PIXIS_VAN_BOOK).ids, ["s700m-kfve-cvt"]);
  assertEquals(tickVersions("Automatic transmission", [{ ...PIXIS_VAN_2021_CARS[1] }], PIXIS_VAN_BOOK).missing, "AUTOMATIC GEARBOX");
});

Deno.test("BU-ENG-38 (c): on a differential key, Front / Rear name the differential, not the car", () => {
  const cars = [
    { id: "ff", label: "FF car", engineCode: "1KR-FE", drivetrain: "FF", market: "JP" },
    { id: "fr", label: "FR car", engineCode: "1KR-FE", drivetrain: "FR", market: "JP" },
    { id: "4wd", label: "4WD car", engineCode: "1KR-FE", drivetrain: "4WD", market: "JP" },
  ];
  const book = { market: "JP", marketGate: true };
  const diff = (scope: typeof cars, appliesTo: string) =>
    placeRow({ kind: "fluid", key: "differential_oil_capacity_l", appliesTo, value: { value: "1.1", unit: "L" } }, scope, book).ids;
  assertEquals(diff(cars, "Rear"), ["fr", "4wd"]);
  // Step 4c / C4c-4: a front differential has its own key now, so it is kept and placed on the front-drive and 4WD
  // cars instead of waiting (live: the HiAce 2017 book's "Front, 4WD" 1.3 L against "Rear, 4WD" 3.4 L).
  assertEquals(diff(cars, "Front"), ["ff", "4wd"]);
  assertEquals(diff(cars, "Front (4WD vehicles)"), ["4wd"]);
  assertEquals(diff(cars, "4WD, front"), ["4wd"]);
  const ff4wd = cars.filter((c) => c.id !== "fr");
  assertEquals(diff(ff4wd, "Rear"), ["4wd"]);
  // Only a differential key reads the word: another key keeps the ordinary rule.
  assertEquals(placeRow({ kind: "fluid", key: "brake_fluid", appliesTo: "Rear", value: {} }, cars, book).ids, []);
});

Deno.test("BU-ENG-38 (d): drain still places; total capacity and an option word wait (S1/S2)", () => {
  const place = (appliesTo: string | null, key = "coolant_capacity_l") =>
    placeRow({ kind: "fluid", key, appliesTo, value: { value: "5.8", unit: "L" } }, PIXIS_VAN_2021_CARS, PIXIS_VAN_BOOK);
  const plain = place(null).ids;
  assertEquals(plain.length, 8);
  // `drain` is the capacity the key holds, and the coverage / qualifier words narrow nothing: those place.
  for (const note of ["drain", "including transfer", "including transmission", "Except above"]) {
    assertEquals(place(note).ids, plain, note);
    assertEquals(tickNote(place(note), note), null, note);
  }
  // BU-ENG-75/76 (3 Dec 2026): the four words the old list threw away are kept, and each one names a quantity or an
  // option of the car. Step 5b item 3: an option word is an option on any key, so "with rear heater" and
  // "cold-weather specification" are kept as that option on every car instead of waiting; "without rear heater" is
  // the opposite figure and which cars lack it is not proved, so it still waits (rule 1: the car is unclear).
  for (const note of ["total capacity"]) {
    const t = place(note);
    assertEquals(t.ids, [], note);
    assertEquals(t.resolved, false, note);
    assertEquals(t.ask, "remark", note);
    assertEquals(tickNote(t, note) != null, true, note);
  }
  // Batch C3: "without rear heater" is the book's labelled option on every car too.
  for (const note of ["with rear heater", "cold-weather specification", "without rear heater"]) {
    const t = place(note);
    assertEquals(t.ids, plain, note);
    assertEquals(t.condition != null || tickNote(t, note) == null, true, note);
  }
  // The drain figure places; the total-capacity figure of the same part waits (S2).
  assertEquals(place("A/T, 2WD (drain)").ids, ["s700m-kfve-cvt", "s700m-kfvet-cvt"]);
  assertEquals(place("A/T, 2WD (total capacity)").ids, []);
  assertEquals(place("M/T, 4WD (including transfer)", "transmission_fluid_capacity_l").ids, ["s710m-kfve-5mt", "s710m-kfvet-5mt"]);
  // S1: the remark keeps the option word, so the check screen shows it on the row.
  assertEquals(withoutFigureWords("Manual transmission, with rear heater").includes("with rear heater"), true);
  // An EV transaxle remark is a part of the car, so the BEV book's fluid goes on its only car.
  const bev = [{ id: "s781m", label: "Pixis Van (BEV) S781M", engineCode: "1CG", fuelType: "Electric", fuelCategory: "Electric", drivetrain: "FR", market: "JP" }];
  const bevBook = { engineCodes: ["1CG"], market: "JP", marketGate: true };
  assertEquals(placeRow({ kind: "fluid", key: "transmission_fluid", appliesTo: "eAxle (EV transaxle)", value: { value: "e-Transaxle Fluid TE" } }, bev, bevBook).ids, ["s781m"]);
  assertEquals(placeRow({ kind: "fluid", key: "transmission_fluid_capacity_l", appliesTo: "eAxle (EV transaxle)", value: { value: "3.7", unit: "L" } }, bev, bevBook).ids, ["s781m"]);
});

// BU-ENG-39: the body the page prints decides the car, never the other body (Lite Ace / Town Ace).
Deno.test("BU-ENG-39: a truck figure ticks the trucks only, a van figure the vans only", () => {
  const cars = [
    { id: "lite-van-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "2WD", market: "JP" },
    { id: "lite-van-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "4WD", market: "JP" },
    { id: "towa-van-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "2WD", market: "JP" },
    { id: "towa-van-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Van", drivetrain: "4WD", market: "JP" },
    { id: "lite-truck-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "2WD", market: "JP" },
    { id: "lite-truck-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "4WD", market: "JP" },
    { id: "towa-truck-2wd", label: "2008–2020 · 2WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "2WD", market: "JP" },
    { id: "towa-truck-4wd", label: "2008–2020 · 4WD · 3SZ-VE", engineCode: "3SZ-VE", bodyType: "Truck", drivetrain: "4WD", market: "JP" },
  ];
  const book = { engineCodes: ["3SZ-VE"], market: "JP", marketGate: true };
  const VAN = ["lite-van-2wd", "lite-van-4wd", "towa-van-2wd", "towa-van-4wd"];
  const TRUCK = ["lite-truck-2wd", "lite-truck-4wd", "towa-truck-2wd", "towa-truck-4wd"];
  assertEquals(tickVersions("Van, full load", cars, book).ids, VAN);
  assertEquals(tickVersions("Truck, light load", cars, book).ids, TRUCK);
  assertEquals(tickVersions("バン", cars, book).ids, VAN);
  assertEquals(tickVersions("トラック", cars, book).ids, TRUCK);
  assertEquals(tickVersions("Truck, 4WD", cars, book).ids, ["lite-truck-4wd", "towa-truck-4wd"]);
  assertEquals(tickVersions("Van, 2WD", cars, book).ids, ["lite-van-2wd", "towa-van-2wd"]);
  for (const note of ["Truck, full load", "Truck, light load", "トラック", "Truck, 4WD"]) {
    assertEquals(tickVersions(note, cars, book).ids.some((id: string) => VAN.includes(id)), false, note);
  }
  // A tyre row that names a body is placed by it, not the whole book.
  const tyre = (appliesTo: string) => placeRow({ kind: "tyre", key: "front", appliesTo, value: { value: "220", unit: "kPa" } }, cars, book).ids;
  assertEquals(tyre("Truck, full load"), TRUCK);
  assertEquals(tyre("Van, light load"), VAN);
  assertEquals(tyre("165R13 8PR"), [...VAN, ...TRUCK]);
  // A body the book's cars do not have asks the owner; it is never guessed.
  assertEquals(tickVersions("Bus", cars, book).ids, []);
  assertEquals(tickVersions("Bus", cars, book).ask, "remark");
});

// BU-ENG-41: the book's own powertrain and the 型式 codes it prints decide which cars a value reaches.
const CROWN_ALL = [...CROWN];
const CROWN_BOOK_WHOLE = { engineCodes: [] };

Deno.test("BU-ENG-41 (e): a PHEV book never ticks an HEV car on the same engine", () => {
  assertEquals(tickVersions(null, CROWN_ALL, CROWN_PHEV_BOOK).ids, CROWN_IDS.phev);
  assertEquals(tickVersions(null, CROWN_ALL, CROWN_HEV_BOOK).ids, CROWN_IDS.hev);
  assertEquals(tickVersions(null, CROWN_ALL, CROWN_FCEV_BOOK).ids, CROWN_IDS.fcev);
  // The Prius pair on M20A-FXS is the same trap: the plug-in book fills the plug-in car only.
  assertEquals(tickVersions(null, CROWN_ALL, { engineCodes: ["M20A-FXS"], market: "JP", marketGate: true, powertrain: "phev" }).ids, ["prius-phev"]);
});

Deno.test("BU-ENG-41 (e): a book's printed 型式 codes and its families decide the cars", () => {
  assertEquals(tickVersions(null, CROWN_ALL, CROWN_PHEV_NO_CODES).ids, CROWN_IDS.phev);
  assertEquals(tickVersions(null, CROWN_ALL, CROWN_CODES_ONLY).ids, CROWN_IDS.phev);
  assertEquals(tickVersions(null, CROWN_ALL, CROWN_FAMILY_ONLY).ids, ["crown-hev", "crown-phev"]);
});

Deno.test("BU-ENG-41 (e): inverter / PCU go on every electric drive, never on a petrol or mild-hybrid car", () => {
  assertEquals(tickVersions("Inverter", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.electricDrive);
  assertEquals(tickVersions("Power control unit", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.electricDrive);
  assertEquals(tickVersions("リヤ電動モーター", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.electricDrive);
  assertEquals(tickVersions("Inverter", CROWN_ALL, CROWN_PHEV_BOOK).ids, CROWN_IDS.phev);
  const mhev = [{ id: "mhev", label: "1.5 Mild Hybrid", engineType: "Mild Hybrid", fuelType: "Petrol", fuelCategory: "Gas", powertrain: "mhev", market: "JP" }];
  assertEquals(tickVersions("Inverter", mhev, CROWN_BOOK_WHOLE).missing, "ELECTRIC DRIVE");
});

Deno.test("BU-ENG-41 (e): an FC stack ticks a fuel-cell car only; a plug-in word a plug-in hybrid only", () => {
  assertEquals(tickVersions("FC stack", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.fcev);
  assertEquals(tickVersions("FC スタック", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.fcev);
  assertEquals(tickVersions("plug-in hybrid vehicles", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.plugin);
  assertEquals(tickVersions("プラグインハイブリッド車", CROWN_ALL, CROWN_BOOK_WHOLE).ids, CROWN_IDS.plugin);
});

// BU-ENG-49: the Raize book's own transmission page prints two gearbox parts — `オートマチックトランスミッション`
// (the petrol cars' `トヨタ純正 CVT フルード FE` 6.0 L) and `ハイブリッドトランスミッション` (the hybrid transaxle's
// `トヨタ純正オートフルード WS` 3.78 L), PDF p.610 / printed p.606. The reader writes them in English as
// "Automatic transmission" / "CVT" and "Hybrid transmission" / "Hybrid transaxle".
const RAIZE_CARS = [
  { id: "a201a", label: "Raize · A201A · WA-VE · FF", engineCode: "WA-VE", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "FF", transmission: "CVT", market: "JP" },
  { id: "a202a", label: "Raize · A202A · WA-VEX · FF · hybrid", engineCode: "WA-VEX", engineType: "Hybrid", fuelType: "Hybrid(petrol)", fuelCategory: "Hybrid", drivetrain: "FF", transmission: "eCVT", market: "JP", powertrain: "hev" },
  { id: "a210a", label: "Raize · A210A · 1KR-VET · 4WD", engineCode: "1KR-VET", engineType: "Turbo", fuelType: "Petrol", fuelCategory: "Gas", drivetrain: "4WD", transmission: "CVT", market: "JP" },
];
const RAIZE_BOOK = { engineCodes: ["WA-VE", "WA-VEX", "1KR-VET"], market: "JP", marketGate: true };

Deno.test("BU-ENG-49: the petrol CVT fluid never ticks the hybrid, the hybrid transaxle's never a petrol car", () => {
  assertEquals(tickVersions("オートマチックトランスミッション", RAIZE_CARS, RAIZE_BOOK).ids, ["a201a", "a210a"]);
  assertEquals(tickVersions("Automatic transmission", RAIZE_CARS, RAIZE_BOOK).ids, ["a201a", "a210a"]);
  assertEquals(tickVersions("CVT", RAIZE_CARS, RAIZE_BOOK).ids, ["a201a", "a210a"]);
  assertEquals(tickVersions("ハイブリッドトランスミッション", RAIZE_CARS, RAIZE_BOOK).ids, ["a202a"]);
  assertEquals(tickVersions("Hybrid transaxle", RAIZE_CARS, RAIZE_BOOK).ids, ["a202a"]);
  assertEquals(tickVersions("Hybrid transmission", RAIZE_CARS, RAIZE_BOOK).ids, ["a202a"]);
  // A scope of nothing but the e-CVT hybrid keeps its own gearbox: there the only non-manual is the hybrid's.
  assertEquals(tickVersions("Automatic transmission", [RAIZE_CARS[1]], RAIZE_BOOK).ids, ["a202a"]);
});

// BU-ENG-55 / 56: the reader's short section labels in a book that holds both kinds of car, and a no-remark row whose
// key the same book prints again under an engine or gearbox heading (the live 2022+ Raize rows).
Deno.test("BU-ENG-55: `Hybrid, …` / bare `Gasoline` are the section labels in a mixed book", () => {
  assertEquals(tickVersions("Hybrid, gasoline engine", RAIZE_CARS, RAIZE_BOOK).ids, ["a202a"]);
  assertEquals(tickVersions("Hybrid, power control unit", RAIZE_CARS, RAIZE_BOOK).ids, ["a202a"]);
  assertEquals(tickVersions("Gasoline", RAIZE_CARS, RAIZE_BOOK).ids, ["a201a", "a210a"]);
  // An engine part is not a label: `Gasoline engine` keeps today's reading.
  assertEquals(tickVersions("Gasoline engine", RAIZE_CARS, RAIZE_BOOK).ids, ["a201a", "a202a", "a210a"]);
  // A hybrid-only scope keeps today's reading (the C-HR's ガソリン line).
  assertEquals(tickVersions("Gasoline", [RAIZE_CARS[1]], RAIZE_BOOK).ids, ["a202a"]);
});

Deno.test("BU-ENG-52 / 56: a no-remark row whose key the book prints again under a heading waits", () => {
  const row = (key: string, appliesTo: string | null, value: unknown = { value: "1" }) => ({ kind: "fluid", key, appliesTo, value });
  const oil = [
    row("engine_oil_grade", "WA-VE、WA-VEX", { value: "SP 0W-16" }),
    row("engine_oil_grade", "1KR-VET", { value: "0W-20" }),
  ];
  const tick = placeRow(row("engine_oil_grade", null, { value: "0W-16" }), RAIZE_CARS, RAIZE_BOOK, oil);
  assertEquals(tick.ids, []);
  assertEquals(tick.ask, "split");
  assertEquals((tickNote(tick, null) ?? "").includes("cannot tell"), true);
  // With no sibling rows in hand the old reading stands.
  assertEquals(placeRow(row("engine_oil_grade", null, { value: "0W-16" }), RAIZE_CARS, RAIZE_BOOK).ids, ["a201a", "a202a", "a210a"]);
  const fluid = [
    row("transmission_fluid_capacity_l", "Automatic transmission"),
    row("transmission_fluid_capacity_l", "Hybrid transmission"),
  ];
  assertEquals(placeRow(row("transmission_fluid_capacity_l", null, { unit: "L", value: "3.7" }), RAIZE_CARS, RAIZE_BOOK, fluid).ask, "split");
  // A sibling that names neither an engine nor a gearbox does not hold the blank row.
  assertEquals(
    placeRow(row("engine_oil_capacity_l", null), RAIZE_CARS, RAIZE_BOOK, [row("engine_oil_capacity_l", "Standard tyre")]).ids,
    ["a201a", "a202a", "a210a"],
  );
});

// R8-05b (docs/manuals-self-running-audit.md §4 "R8-05 planned"): a book whose specifications pages each name their own
// grade's engine. The owner's 3-GK Honda Fit book heads its pages `仕様：13G` (排気量 1,317, p279–281), `仕様：15X`
// (1,496, p282–283) and `仕様：RS` (1,496, p284–285); the catalogue's GK3 is 1,317 cc and its GK5 is 1,496 cc. The map is
// made in Dominion (identifyFile.ts `pageEngineCcMap`); this is what the shared rule does with it. Facts only.
Deno.test("R8-05b: a page that names its grade's engine narrows the cars by engine size", () => {
  const car = (id: string, cc: number | null, engineCode: string) => ({
    id,
    label: id,
    engineCode,
    engineType: "Petrol",
    engine_displacement_cc: cc,
    fuelType: "Petrol",
    fuelCategory: "Gas",
    market: "JP",
  });
  const GK3 = car("gk3", 1317, "L13B");
  const GK5 = car("gk5", 1496, "L15B");
  // The book's own `{ pdf page → cc }`: 13G on p279–281, 15X / RS on p282–285.
  const MAP = { 279: 1317, 280: 1317, 281: 1317, 282: 1496, 283: 1496, 284: 1496, 285: 1496 };
  const book = (map: unknown = MAP) => ({ engineCodes: [], marketGate: false, pageEngineCc: map }) as never;
  const place = (row: Record<string, unknown>, cars = [GK3, GK5], b = book()) => placeRow(row as never, cars as never, b);
  const oil = (evidencePage: number | null, cars = [GK3, GK5]) =>
    place({ kind: "fluid", key: "engine_oil_capacity_l", appliesTo: null, value: { value: "3.6", unit: "L" }, evidencePage }, cars);

  // 仕様：13G, p280: the oil figure is the 1.3 car's only.
  assertEquals(oil(280).ids, ["gk3"]);
  assertEquals(oil(280).resolved, true);
  // 仕様：RS, p284: the RS's tyres are not the 13G's — a tyre takes the whole book, so only the page can tell them apart.
  const tyre = place({ kind: "tyre", key: "front", appliesTo: "185/60R15 84H", value: { size: "185/60R15", pressure_kpa: 230 }, evidencePage: 284 });
  assertEquals(tyre.ids, ["gk5"]);
  assertEquals(tyre.resolved, true);
  // A bulb is narrowed the same way: every kind of value follows its page's engine.
  assertEquals(place({ kind: "bulb", key: "headlamp", appliesTo: null, value: { bulb_ref: "H4", wattage_w: "60/55" }, evidencePage: 284 }).ids, ["gk5"]);

  // A car the catalogue gives no size is never ticked by such a page (fail closed).
  const noSize = car("gk-nosize", null, "L13B");
  assertEquals(oil(280, [GK3, noSize]).ids, ["gk3"]);
  // A page with no size changes nothing: both cars, as before.
  assertEquals(oil(300, [GK3, noSize]).ids, ["gk3", "gk-nosize"]);

  // A Toyota-style book prints no 仕様：<grade> page, so its map is empty and placement is exactly as before.
  const toyotaTyre = { kind: "tyre", key: "front", appliesTo: "215/60R17 96H", value: { size: "215/60R17", pressure_kpa: 230 }, evidencePage: 467 };
  assertEquals(place(toyotaTyre, [GK3, GK5], book(null)).ids, ["gk3", "gk5"]);
  assertEquals(place(toyotaTyre, [GK3, GK5], book(undefined)).ids, ["gk3", "gk5"]);

  // A page whose engine no car of this book has waits, and says which engine it is for.
  const alone = place({ kind: "tyre", key: "front", appliesTo: "185/60R15 84H", value: { size: "185/60R15" }, evidencePage: 284 }, [GK3]);
  assertEquals(alone.ids, []);
  assertEquals(alone.resolved, false);
  assertEquals((alone.note ?? "").includes("1496 cc"), true);
});

Deno.test("Batch C1: the book's own frame words on the cars place a frame figure on that frame only", async () => {
  const { bookDetailNarrow, tickVersions: tick } = await import("./manual_placement.ts");
  const base = { engineCode: "3GD-FTV", fuelType: "Diesel", fuelCategory: "Diesel", drivetrain: "2WD", transmission: "AT", market: "JP", yearFrom: 2025 };
  const coaster = [
    { id: "gdb100", label: "GDB100", ...base, bookDetails: ["bus", "short frame"] },
    { id: "gdb110", label: "GDB110", ...base, bookDetails: ["bus", "long frame"] },
    { id: "gdb120", label: "GDB120", ...base, bookDetails: ["bus", "super long frame"] },
  ];
  const book = { engineCodes: ["3GD-FTV"], market: "JP", marketGate: true };
  assertEquals(tick("Short frame vehicle", coaster, book).ids, ["gdb100"]);
  assertEquals(tick("Long frame vehicle", coaster, book).ids, ["gdb110"]);
  // The longest phrase wins: "super long frame" is never read as "long frame".
  assertEquals(tick("Super long frame", coaster, book).ids, ["gdb120"]);
  assertEquals(bookDetailNarrow("super long frame", coaster).matched, ["super long frame"]);
  // Words no car carries change nothing.
  assertEquals(bookDetailNarrow("with rear heater", coaster).matched, []);
  // "Long frame / super long frame": either frame (each car carries one of the two).
  assertEquals(tick("Long frame / super long frame, preschool bus", coaster, book).ids.includes("gdb100"), false);
  assertEquals(bookDetailNarrow("long frame super long frame preschool bus", coaster).cars.map((c) => c.id), ["gdb110", "gdb120"]);
  // "bus" is on every car: it tells none apart.
  assertEquals(bookDetailNarrow("bus", coaster).cars.length, 3);
});
