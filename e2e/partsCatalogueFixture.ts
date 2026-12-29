import type { Page } from "@playwright/test";
import { sql, sqlFile } from "./placesChecks";

/** Made-up catalogue pages in the two sites' own shape, and one made-up section page already read. Never the real pages. */
export const ROOMY = "a7e5ca70-0000-4000-8000-000000000001";
export const CAR_URL = `/?page=parts-catalog&fp=car&make=Toyota&model=Roomy&car=${ROOMY}`;
const AMA = "https://www.amayama.com/en/genuine-catalogs/epc/toyota-japan/tank-roomy/m900a/1";
const YOSHI = "https://yoshiparts.com/parts/car/toyota";
export type Fake = { number: string; name: string; chapter: "engine" | "chassis" | "body" | "electric" };
const rows = (chapter: Fake["chapter"], list: string[]) => list.map((x) => ({ number: x.slice(0, 4), name: x.slice(5), chapter }));
export const SECTIONS: Fake[] = [
  ...rows("engine", ["1101 Partial engine assembly", "1103 Cylinder head", "1501 Engine oil pump", "1502 Oil filter", "1601 Water pump", "1701 Manifold", "1703 Air cleaner"]),
  ...rows("chassis", ["3201 Brake band & multiple disc clutch", "4603 Rear drum brake shoe", "4702 Brake master cylinder", "4705 Front disc brake caliper & dust cover", "4803 Front spring & shock absorber", "4804 Rear spring & shock absorber"]),
  ...rows("body", ["5101 Suspension crossmember & under cover", "5201 Front bumper & bumper stay", "5301 Radiator grille", "6101 Side member", "6701 Front door panel & glass", "7101 Seat & seat track"]),
  ...rows("electric", ["8101 Headlamp", "8201 Wiring & clamp", "8401 Switch & relay & computer", "8501 Windshield washer", "8601 Antenna", "8801 Heating & air conditioning"]),
];

/** As a browser saves it: "=" and every letter outside plain English as =XX. */
const quoted = (s: string) => s.replace(/[=\u0080-\uffff]/g, (c) => [...Buffer.from(c, "utf8")].map((b) => `=${b.toString(16).toUpperCase().padStart(2, "0")}`).join(""));

function mhtml(url: string, html: string, images: Array<{ src: string; b64: string }>) {
  const b = "----e2e----";
  const text = [
    "From: <Saved by Blink>", `Snapshot-Content-Location: ${url}`, "MIME-Version: 1.0", `Content-Type: multipart/related;\r\n\tboundary="${b}"`, "", "",
    `--${b}`, "Content-Type: text/html", "Content-Transfer-Encoding: quoted-printable", `Content-Location: ${url}`, "", quoted(html),
    ...images.flatMap((i) => [`--${b}`, "Content-Type: image/png", "Content-Transfer-Encoding: base64", `Content-Location: ${i.src}`, "", i.b64]),
    `--${b}--`, "",
  ].join("\r\n");
  return { name: "e2e-page.mhtml", mimeType: "multipart/related", buffer: Buffer.from(text, "utf8") };
}

/** One small line drawing per word, so every section has its own picture. */
async function draw(page: Page, words: string[]): Promise<string[]> {
  return page.evaluate((list) => list.map((w, i) => {
    const c = document.createElement("canvas");
    c.width = 320; c.height = 240;
    const x = c.getContext("2d")!;
    x.fillStyle = "#fff"; x.fillRect(0, 0, 320, 240);
    x.strokeStyle = "#333"; x.lineWidth = 3;
    for (let k = 0; k < 4; k++) { x.beginPath(); x.arc(70 + k * 60, 110, 16 + ((i + k) % 5) * 6, 0, 7); x.stroke(); }
    x.fillStyle = "#333"; x.font = "20px sans-serif"; x.fillText(w, 20, 220);
    return c.toDataURL("image/png").split(",")[1];
  }), words);
}

/** Amayama's main page: numbers, chapters, drawings. `frame` and `dates` make it a page for another car. */
export async function amayamaPage(page: Page, o: { frame?: string; pictures?: boolean; sections?: Fake[]; brokenFirst?: boolean } = {}) {
  const list = o.sections ?? SECTIONS;
  /** With `brokenFirst` the first drawing is new and isn't a picture at all. */
  const src = (s: Fake) => `https://img.test/${o.brokenFirst && s === list[0] ? "broken-" : ""}${s.number}.png`;
  const card = (s: Fake) => `<div class="epcVariation__schema"><div><a href="${AMA}/${s.chapter}/${s.number}"><img src="${src(s)}"></a></div><div><a href="${AMA}/${s.chapter}/${s.number}">${s.number} - ${s.name}</a></div></div>`;
  const html = `<html><head><title>Toyota Tank/Roomy ${o.frame ?? "M900A"}-AGBGE, 11.2016 - 09.2020</title></head><body><div class="epcVariation__details">${o.frame ?? "M900A"}-AGBGE Engine: 1KRFE</div><div>${list.map(card).join("")}</div></body></html>`;
  const pics = o.pictures === false ? [] : await draw(page, list.map((s) => `A ${s.number}`));
  return mhtml(AMA, html, pics.map((b64, i) => ({ src: src(list[i]), b64: o.brokenFirst && i === 0 ? Buffer.from("not a picture").toString("base64") : b64 })));
}

/** YoshiParts' main page: names only, for this exact frame. It leaves the last section out and adds one name of its own. */
export async function yoshiPage(page: Page) {
  const names = [...SECTIONS.slice(0, -1).map((s) => s.name), "Caution plate for testing"];
  const card = (name: string, i: number) => `<div class="clickable-card"><div><img src="https://epc.test/${i}.png"></div><div><a href="${YOSHI}/products/roomy/x/${i}_1">${name}</a><div>(1611- )</div></div></div>`;
  const html = `<html><head><title>Toyota Roomy</title></head><body><h1>Toyota Tank/Roomy M900A</h1><p>Modification M900A-AGBGE Engine 1KRFE Production Dates Nov 2016 – Sep 2020</p><div>${names.map(card).join("")}</div></body></html>`;
  const pics = await draw(page, names.map((n) => `Y ${n}`.slice(0, 26)));
  return mhtml(`${YOSHI}/diagrams/roomy/x`, html, pics.map((b64, i) => ({ src: `https://epc.test/${i}.png`, b64 })));
}

/** Takes the car back to "no sections yet". Only the test copy's own fake rows. */
export function clearCatalogue() {
  sqlFile(`begin;
delete from public.research_saved_page where file_name like 'e2e-%';
delete from public.car_part_place where vehicle_catalog_id = '${ROOMY}';
delete from public.car_catalogue_page where vehicle_catalog_id = '${ROOMY}';
delete from public.catalogue_section s where not exists (select 1 from public.car_catalogue_section c where c.section_id = s.id);
delete from public.catalogue_section_alias where name_key like 'caution plate for testing%';
commit;`);
}

/** The brakes page (4705), already read: two of the car's part numbers, one of another version, one not kept, two drawings. */
export function readBrakesPage() {
  const row = (lineNo: number, code: string, name: string, number: string, more = "") =>
    `{"number":"${number}","groupLine":"${code} - ${name}","lineNo":${lineNo},"group":"saved","dates":"11.2016 - 09.2020"${more}}`;
  const result = `{"rows":[${[
    row(1, "04465", "PAD KIT, DISC BRAKE, FRONT", "TC-04465-B1010", ',"place":"front"'),
    row(2, "43512", "DISC, FRONT", "TC-43512-B1070", ',"place":"front"'),
    row(3, "47750", "CYLINDER ASSY, DISC BRAKE, FRONT RH", "TC-47730-B1111"),
    row(4, "90105", "BOLT", "TC-90105-12001"),
  ].join(",")}]}`;
  sqlFile(`begin;
delete from public.research_saved_page where file_name = 'e2e-brakes.mhtml';
with p as (insert into public.research_saved_page (vehicle_catalog_id, domain, source_url, file_name, line_count, status, result, uploaded_by, grade)
  values ('${ROOMY}', 'amayama.com', '${AMA}/chassis/4705', 'e2e-brakes.mhtml', 4, 'done', '${result}'::jsonb, (select id from auth.users where email = 'testdominion-owner@local.test'), 'M900A-AGBGE') returning id)
insert into public.research_saved_page_diagram (saved_page_id, r2_key, content_type, width, height, sha256)
select p.id, d.r2_key, d.content_type, 640, 480, 'e2e' || row_number() over () from p, (select r2_key, content_type from public.catalogue_drawing order by created_at limit 2) d;
commit;`);
}
export const sectionId = (number: string) => sql(`select id from public.catalogue_section where maker_norm = 'toyota' and number = '${number}'`);
