/** Parts by catalogue section: the placing rules (plan §5), the main-page checks and who may write (plan §11). */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  buildCar,
  buildSection,
  type CarCatalogue,
  type CarPart,
  codeAndName,
  joinDates,
  linkIsMakers,
  looksLikeMainPage,
  nameKey,
  type PageRead,
  placeParts,
  type Section,
  sectionFromLink,
  sentenceCase,
} from "./catalogue_section_core.ts";
import { CATALOGUE_PREFIX, checkMainPageCar, pictureType, readMainPageBody, registerCatalogueSectionRoutes } from "./catalogue_section_routes.ts";
import { privateFiles } from "../_shared/objectStorage/privateFiles.ts";

const AMA = "https://www.amayama.com/en/genuine-catalogs/epc/toyota-japan/tank-roomy/m900a/1";
const section = (number: string | null, name: string, chapter: Section["chapter"], order = Number(number)): Section => ({
  id: number ?? name, number, name, chapter, sort_order: order, needs_answer: number === null,
});
const part = (number: string, over: Partial<CarPart> = {}): CarPart => ({
  partId: number, name: "Shock absorber", number, brand: "Toyota", kind: "oem", tier: 1, position: null, side: null, componentId: "shock",
  evidenceUrl: null, matchStatus: "live", decision: "confirmed", fitSource: "listed", via: "direct", groupId: null, yearFrom: null, yearTo: null, ...over,
});
const row = (number: string, line: string, over: Partial<PageRead["rows"][number]> = {}) => ({
  number, line, lineNo: 1, group: "saved", reason: null, dates: "11.2016 - 09.2020", partType: null, place: null, ...over,
});
const read = (link: string, grade: string, rows: PageRead["rows"], over: Partial<PageRead> = {}): PageRead => ({
  id: `${link}-${grade}`, url: `${AMA}/${link}`, site: "amayama.com", at: "2026-12-01", grade, rows, drawings: [], ...over,
});
const car = (over: Partial<CarCatalogue>): CarCatalogue => ({
  maker: "toyota", parts: [], reads: [], links: [], places: [], pages: [],
  sections: [section("4803", "Front spring", "chassis"), section("4705", "Disc brake", "chassis"), section("8401", "Switch", "electrical")],
  ...over,
});
const link = (page: string, id: string, drawing: CarCatalogue["links"][number]["drawing"] = null) => ({
  page_id: page, section_id: id, source_url: `https://x.test/${id}`, drawing_ref: null, saved_ref: null, drawing,
});
const page = (id: string, exact: boolean) => ({ id, site: exact ? "yoshiparts.com" : "amayama.com", grade: "M900A-AGBGE", source_url: AMA, exact_frame: exact, updated_at: "" });

Deno.test("names and links: one name however it is written, and the section number in a link", () => {
  assertEquals(nameKey("Cylinder Head & Gasket"), nameKey("Cylinder head and gasket"));
  assertEquals(sentenceCase("Caution Plate & Name Plate (Engine)"), "Caution plate & name plate (engine)");
  assertEquals(sentenceCase("ABS actuator"), "ABS actuator");
  assertEquals(sectionFromLink(`${AMA}/chassis/4803?frame_no=x`), "4803");
  assertEquals(sectionFromLink(`${AMA}/engine/maintenance_parts/`), "maintenance_parts");
  assertEquals(sectionFromLink(AMA), null);
  assertEquals(codeAndName("48510U - ABSORBER ASSY, FRONT RH"), { code: "48510U", name: "ABSORBER ASSY, FRONT RH" });
});

Deno.test("rule 5: the owner's choice wins, then the page, then the one section of the same type and place", () => {
  const c = car({
    parts: [
      part("48510-B1", { position: "front", evidenceUrl: `${AMA}/chassis/4803` }),
      part("KYB-1", { position: "front", brand: "KYB", tier: 4 }),
      part("48530-B1", { position: "rear" }),
      part("84100-B1", { componentId: "pad" }),
      part("OIL-1", { componentId: null }),
    ],
    reads: [read("electric/8401", "M900A-AGBVE", [row("84100-B1", "84250 - SWITCH")])],
    places: [{ number_norm: "84100B1", brand_norm: "toyota", position: "", side: "", section_id: "4705" }],
  });
  assertEquals(placeParts(c).map((r) => r.sections), [["4803"], ["4803"], [], ["4705"], []]);
  const built = buildCar(c);
  assertEquals(built.counts, { parts: 5, placed: 3, unplaced: 2 });
  assertEquals(built.unplaced.map((p) => p.number), ["OIL-1", "48530-B1"].sort((a, b) => (a === "OIL-1" ? 1 : 0) - (b === "OIL-1" ? 1 : 0)));
});

Deno.test("rule 5.3: a type in two sections places nothing, and a front page never claims a rear row", () => {
  const two = car({
    parts: [part("A1", { evidenceUrl: `${AMA}/chassis/4803` }), part("A2", { evidenceUrl: `${AMA}/chassis/4705` }), part("A3")],
  });
  assertEquals(placeParts(two)[2].sections, []);
  const axle = car({
    parts: [part("B1", { position: "front" }), part("B1", { position: "rear" })],
    reads: [read("chassis/4803", "g", [row("B1", "", { place: "front left" })])],
  });
  assertEquals(placeParts(axle).map((r) => r.sections), [["4803"], []]);
  assertEquals(buildCar(axle).counts, { parts: 1, placed: 0, unplaced: 1 });
});

Deno.test("a sister car's page of another maker never places a part by its section number", () => {
  const daihatsu = AMA.replace("toyota-japan", "daihatsu-japan");
  const c = car({ parts: [part("S1", { evidenceUrl: `${daihatsu}/chassis/4803` }), part("S2", { componentId: "pad", evidenceUrl: `${AMA}/chassis/4705` })] });
  assertEquals(placeParts(c).map((r) => r.sections), [[], ["4705"]]);
  assert(linkIsMakers("https://www.amayama.com/en/genuine-catalogs/epc/land-rover-europe/x/engine/1", "Land Rover"));
  assert(!linkIsMakers(daihatsu, "Toyota"));
  assert(linkIsMakers("https://elsewhere.test/chassis/4803", "Toyota"));
});

Deno.test("rule 6: the same number of two brands is two parts; one number in two places is one", () => {
  const c = car({
    parts: [
      part("C1", { side: "left", evidenceUrl: `${AMA}/chassis/4803` }), part("C-1", { side: "right", evidenceUrl: `${AMA}/chassis/4803` }),
      part("C1", { brand: "Daihatsu", decision: "pending", evidenceUrl: `${AMA}/chassis/4803` }),
    ],
  });
  const card = buildCar(c).sections[0];
  assertEquals([card.parts, card.checking], [2, 1]);
});

Deno.test("rule 4: not listed for this version, unless it holds a part or no exact page is on file", () => {
  const links = [link("a", "4803"), link("a", "4705"), link("a", "8401")];
  const withoutExact = buildCar(car({ pages: [page("a", false)], links }));
  assert(withoutExact.sections.every((s) => s.listed));
  const exact = buildCar(car({
    pages: [page("y", true), page("a", false)], links: [link("y", "4803"), ...links], parts: [part("D1", { evidenceUrl: `${AMA}/chassis/4705` })],
  }));
  assertEquals(exact.sections.map((s) => [s.number, s.listed]), [["4705", true], ["4803", true], ["8401", false]]);
});

Deno.test("rule 12: the full drawing beats the icon; the section page's own drawings show once it is read", () => {
  const icon = { r2_key: "icon", width: 157, height: 114, site: "amayama.com" };
  const full = { r2_key: "full", width: 1592, height: 1099, site: "yoshiparts.com" };
  const base = { pages: [page("a", false), page("y", true)], links: [link("a", "4803", icon), link("y", "4803", full)] };
  assertEquals(buildCar(car(base)).sections[0].drawing?.key, "full");
  const own = car({ ...base, reads: [read("chassis/4803", "g", [], { drawings: [{ id: "1", key: "own1", width: 900, height: 700 }, { id: "2", key: "own2", width: 900, height: 700 }] })] });
  assertEquals(buildSection(own, "4803")!.drawings.map((d) => d.key), ["own1", "own2"]);
  assertEquals(buildCar(own).sections[0].drawing?.key, "full");
});

Deno.test("section page: codes, page order, another grade's number beside ours, and what was not kept", () => {
  const c = car({
    parts: [
      part("48520-B1", { position: "front", side: "left", evidenceUrl: `${AMA}/chassis/4803` }),
      part("48510-B1", { position: "front", side: "right", evidenceUrl: `${AMA}/chassis/4803` }),
      part("48609-B1", { position: "front", componentId: "mount", name: "Strut mount", evidenceUrl: `${AMA}/chassis/4803` }),
    ],
    reads: [
      read("chassis/4803", "M900A-AGBGE", [
        row("48609-B1", "48609 - SUPPORT", { lineNo: 3 }),
        row("48510-B1", "48510U - ABSORBER", { lineNo: 9 }),
        row("48520-B9", "48520G - ABSORBER", { lineNo: 12, group: "not_saved", reason: "Roam already has a different number here (48520-B1)" }),
        row("90105-1", "90105 - BOLT, FLANGE", { lineNo: 20, group: "not_roam_type" }),
      ]),
      read("chassis/4803", "M900A-AGBVE", [row("48520-B1", "48520G - ABSORBER", { lineNo: 12 }), row("48510-B1", "48510U - ABSORBER", { lineNo: 9 })]),
    ],
  });
  const s = buildSection(c, "4803")!;
  assertEquals(s.parts.map((p) => [p.name, p.codes]), [["Strut mount", ["48609"]], ["Shock absorber", ["48510U"]], ["Shock absorber", ["48520G"]]]);
  const left = s.parts[2].numbers[0];
  assertEquals([left.grade, left.others], ["AGBVE", [{ grade: "AGBGE", number: "48520-B9" }]]);
  assertEquals(s.parts[1].numbers[0].grade, null);
  assertEquals(s.notKept, [{ code: "90105", name: "Bolt, flange", number: "90105-1" }]);
  assertEquals(buildSection(c, "nope"), null);
  const both = car({ parts: ["left", "right"].map((side) => part("E1", { side, position: "front", evidenceUrl: `${AMA}/chassis/4803` })) });
  const one = buildSection(both, "4803")!.parts;
  assertEquals([one.length, one[0].side, one[0].numbers.length], [1, "both", 1]);
  // Another brand of it listed with no side joins that row; it never makes a second "Front" one.
  const noSide = car({ parts: [...both.parts, part("K1", { brand: "KYB", position: "front", evidenceUrl: `${AMA}/chassis/4803` })] });
  const joined = buildSection(noSide, "4803")!.parts;
  assertEquals([joined.length, joined[0].side, joined[0].numbers.length], [1, "both", 2]);
});

const HEADING_A = "Toyota Tank/Roomy, M900A-AGBGE 11.2016 - 09.2020 Engine: 1KRFE Grade: G Frame/VIN: M900A-0344862 Manufactured: 2019.06";
const HEADING_Y = "Toyota Tank/Roomy M900A Parts VIN M900A-0344862 Modification M900A-AGBGE Prod Date 06.2019 Engine 1KRFE Production Dates Nov 2016 – Sep 2020";
const ROOMY = {
  id: "x", make: "Toyota", model: "Roomy", chassis_code: "M900A", engine_code: "1KR-FE",
  production_start_year: 2016, production_start_month: 11, production_end_year: 2020, production_end_month: 8,
};

Deno.test("rule 9: right frame, engine, maker and dates; the grade may differ", () => {
  assertEquals(checkMainPageCar(ROOMY, HEADING_A), { ok: true, grade: "M900A-AGBGE" });
  assertEquals(checkMainPageCar(ROOMY, HEADING_Y), { ok: true, grade: "M900A-AGBGE" });
  assert(!checkMainPageCar(ROOMY, HEADING_A.replaceAll("M900A", "M910A")).ok, "another frame");
  assert(!checkMainPageCar(ROOMY, HEADING_A.replace("Toyota", "Honda")).ok, "another maker");
  assert(!checkMainPageCar(ROOMY, HEADING_A.replace("1KRFE", "1KRVET")).ok, "another engine");
  assert(!checkMainPageCar(ROOMY, HEADING_A.replace("11.2016 - 09.2020", "09.2020 - 12.2024")).ok, "another build");
});

Deno.test("main page body: https on a site with a reader, real sections only, frame numbers never kept", () => {
  const good = {
    carId: "a7e5ca70-0000-4000-8000-000000000001", url: `${AMA}?frame_no=M900A-1`, heading: HEADING_A, fingerprint: "a".repeat(64),
    sections: [{ number: "1104", name: "Cylinder head", chapter: "engine", url: `${AMA}/engine/1104?frame_no=M900A-1`, drawing: "a.png" }],
  };
  const read = readMainPageBody(good);
  assert(read.ok);
  assertEquals([read.site, read.url, read.sections[0].url], ["amayama.com", AMA, `${AMA}/engine/1104`]);
  const code = (over: Record<string, unknown>) => { const r = readMainPageBody({ ...good, ...over }); return r.ok ? "ok" : r.refusal.code; };
  assertEquals(code({ url: "https://partsouq.com/x" }), "NO_READER");
  assertEquals(code({ url: AMA.replace("https", "http") }), "BAD_LINK");
  assertEquals(code({ sections: [] }), "NO_SECTIONS");
  assertEquals(code({ sections: Array(401).fill(good.sections[0]) }), "NO_SECTIONS");
  assertEquals(code({ sections: [{ ...good.sections[0], url: "https://evil.test/1104" }] }), "BAD_SECTION");
  assertEquals(code({ sections: [{ ...good.sections[0], name: "x".repeat(121) }] }), "BAD_SECTION");
  assertEquals(code({ sections: [{ ...good.sections[0], number: null }] }), "BAD_SECTION");
  assertEquals(code({ carId: "1" }), "BAD_CAR");
});

Deno.test("a main page is stopped before the AI reads; a section page is not", () => {
  const links = Array.from({ length: 25 }, (_, i) => `<a href=3D"${AMA}/engine/${1100 + i}?frame_no=3Dx">`).join("=\r\n");
  const bytes = new TextEncoder().encode(links);
  assert(looksLikeMainPage(bytes, "amayama.com", AMA));
  assert(!looksLikeMainPage(bytes, "amayama.com", `${AMA}/engine/1104`));
  assert(!looksLikeMainPage(bytes, "partsouq.com", AMA));
});

Deno.test("pictures are known by their first bytes; local storage only takes a local address", () => {
  assertEquals(pictureType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assertEquals(pictureType(new TextEncoder().encode("<svg onload=1>")), null);
  let threw = false;
  try { privateFiles((n) => (n === "CATALOGUE_LOCAL_FILES" ? "https://evil.test" : undefined)); } catch { threw = true; }
  assert(threw);
  assertEquals(privateFiles(() => undefined), null);
});

Deno.test("the link to a drawing stays the same for half an hour, so the browser keeps its copy", async () => {
  const env: Record<string, string> = { R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "b", R2_SECRET_ACCESS_KEY: "c" };
  const f = privateFiles((n) => env[n])!;
  const first = await f.link("catalogue-drawings/x.png");
  await new Promise((r) => setTimeout(r, 1100));
  assertEquals(await f.link("catalogue-drawings/x.png"), first);
});

type Handler = (c: unknown) => Promise<Response>;
function ctx(role: string) {
  const userId = "11111111-1111-4111-8111-111111111111";
  return {
    get: (key: string) => key !== "rbacUser" || !role ? undefined
      : { userId, id: userId, email: "s@test", resolvedRole: role, rawRole: role, organizationId: null, mfaVerified: true, aal: "aal2" },
    json: (body: unknown, status?: number) => new Response(JSON.stringify(body), { status: status ?? 200 }),
    req: {
      raw: new Request("http://test"),
      header: (n: string) => (n.toLowerCase() === "authorization" ? `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y` : ""),
      query: () => "", param: () => "", json: async () => ({}), formData: async () => new FormData(),
    },
  };
}

Deno.test("staff read, only the owner writes: support and analyst are refused on every write route", async () => {
  const posts: Array<[string, Handler]> = [];
  const gets: Array<[string, Handler]> = [];
  registerCatalogueSectionRoutes({
    get: (p: string, ...h: Handler[]) => gets.push([p, h[h.length - 1]]),
    post: (p: string, ...h: Handler[]) => posts.push([p, h[h.length - 1]]),
  }, {} as SupabaseClient, { files: null });
  assertEquals([posts.length, gets.length], [4, 2]);
  assert([...posts, ...gets].every(([p]) => p.startsWith(CATALOGUE_PREFIX)));
  for (const [p, h] of posts) {
    for (const role of ["platform_support", "platform_analyst", "fleet_owner", ""]) {
      const status = (await h(ctx(role))).status;
      assert(status === 401 || status === 403, `${role || "signed out"} on ${p}: ${status}`);
    }
    assert(![401, 403].includes((await h(ctx("platform_owner"))).status), p);
  }
  for (const [p, h] of gets) {
    assertEquals((await h(ctx("platform_analyst"))).status, 404, p);
    assert([401, 403].includes((await h(ctx("fleet_owner"))).status), p);
  }
});

Deno.test("this car's own grade never gets an 'another version' note: the old number is listed as not kept", () => {
  const rows = [
    row("04491-B1032", "04491 - PAD KIT", { lineNo: 1, group: "not_saved", reason: "Roam already has a different number here (04465-B1320)" }),
    row("04491-B1190", "04491 - PAD KIT", { lineNo: 2, group: "already" }),
  ];
  const at = (grade: string, pages: CarCatalogue["pages"]) =>
    buildSection(car({
      pages,
      parts: ["04465-B1320", "04491-B1190"].map((n) => part(n, { componentId: "pads", position: "front" })),
      reads: [read("chassis/4705", grade, rows)],
    }), "4705")!;
  const own = at("M900A-AGBGE", [page("y", true), page("a", false)]);
  assertEquals(own.parts.flatMap((p) => p.numbers.flatMap((n) => n.others as unknown[])), []);
  assertEquals(own.notKept.map((n) => n.number), ["04491-B1032"]);
  const other = at("M900A-AGBVE", [page("y", true)]);
  assertEquals(other.parts.flatMap((p) => p.numbers.flatMap((n) => n.others as unknown[])), [{ grade: "AGBVE", number: "04491-B1032" }]);
});

Deno.test("a part proven by the maker's page is not waiting for a check, even before the owner approves it", () => {
  const at = (over: Partial<CarPart>) =>
    buildSection(car({ parts: [part("A1", { decision: "pending", evidenceUrl: `${AMA}/chassis/4803`, ...over })] }), "4803")!.parts[0].numbers[0].checking;
  assertEquals([at({}), at({ proven: true }), at({ proven: true, matchStatus: "needs_checking" })], [true, false, true]);
});

Deno.test("a number's dates: rows that touch are one stretch, a gap shows both", () => {
  assertEquals(joinDates(["11.2016 – 01.2019", "01.2019 – 09.2020"]), "11.2016 – 09.2020");
  assertEquals(joinDates(["03.2019 – 09.2020", "11.2016 – 02.2019"]), "11.2016 – 09.2020");
  assertEquals(joinDates(["11.2016 – 09.2020", "11.2016 – 11.2018"]), "11.2016 – 09.2020");
  assertEquals(joinDates(["12.2018 – 09.2020", "11.2016 – 10.2017"]), "11.2016 – 10.2017, 12.2018 – 09.2020");
  assertEquals(joinDates(["11.2016 - 08.2020", "09.2020 – now"]), "11.2016 – now");
  assertEquals(joinDates([null, "", "2016 on", "2016 on"]), "2016 on");
  assertEquals(joinDates([]), null);
  const c = car({
    parts: [part("P1", { evidenceUrl: `${AMA}/chassis/4803` })],
    reads: [read("chassis/4803", "g", [row("P1", "04491 - PAD", { dates: "11.2016 – 01.2019" }), row("P1", "04491 - PAD", { dates: "01.2019 – 09.2020" })])],
  });
  assertEquals(buildSection(c, "4803")!.parts[0].numbers[0].dates, "11.2016 – 09.2020");
});

Deno.test("the car's version, and a section whose pages are all for another one says so", () => {
  const pages = [page("y", true), page("a", false)];
  const drawn = (id: string) => [{ id, key: id, width: 640, height: 480 }];
  const at = (reads: PageRead[], p = pages) => buildSection(car({ pages: p, reads }), "4803")!;
  const other = read("chassis/4803", "M900A-AGBVE", [], { drawings: drawn("other") });
  const own = read("chassis/4803", "M900A-AGBGE", [], { drawings: drawn("own") });
  assertEquals(buildCar(car({ pages })).version, "M900A-AGBGE");
  assertEquals(buildCar(car({ pages: [page("a", false), { ...page("b", false), grade: "M900A-AGBVE" }] })).version, null);
  assertEquals(at([other]).otherVersion, { page: "AGBVE", car: "AGBGE" });
  assertEquals([at([other]).drawings[0].key, at([other]).drawings[0].grade], ["other", "AGBVE"]);
  // The car's own page clears it and its drawing leads, whichever was added last.
  assertEquals([at([other, own]).otherVersion, at([other, own]).drawings[0].key], [null, "own"]);
  assertEquals([at([]).otherVersion, at([other], []).otherVersion], [null, null]);
  assertEquals(at([{ ...other, grade: null }]).otherVersion, null);
});
