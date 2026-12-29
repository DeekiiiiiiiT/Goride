/**
 * Dominion parts by catalogue section (docs/plans/parts-catalogue-layout.md §7). Staff read; only the owner writes.
 * The browser unpacks a catalogue's main page and sends its facts and drawings. What it sends is unproven, so it only
 * ever makes section names and pictures: it never adds a part and never changes Confirmed / Needs checking (rule 7).
 * Drawings are private: Dominion only, never in a Roam Fleet or Roam Plug answer.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assertCatalogGovernResponse, assertCatalogStaffReadResponse, catalogActorId } from "./catalog_access.ts";
import { isProven, readProvenGroups } from "./proven_listings.ts";
import { requireAuth } from "./rbac_middleware.ts";
import { periodsOnLine, versionCodeOnLine } from "./research_browser_check.ts";
import { siteDomain } from "./research_page_reader.ts";
import { versionDatesFit } from "./saved_page_proof.ts";
import { imageExtension, imageSize } from "./saved_page_text.ts";
import { type PrivateFiles, privateFiles } from "../_shared/objectStorage/privateFiles.ts";
import {
  buildCar,
  buildSection,
  type CarCatalogue,
  CATALOGUE_SITES,
  CHAPTER_KEYS,
  type ChapterKey,
  type DrawingPick,
  nameKey,
  normBrand,
  normNumber,
  type OwnerPlace,
  placeParts,
  type Section,
  type SectionLink,
  sentenceCase,
} from "./catalogue_section_core.ts";

export const CATALOGUE_PREFIX = "/make-server-37f42386/admin/catalogue";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SECTIONS = 400;
const MAX_NAME = 120;
const MAX_DRAWINGS_A_CALL = 20;
const MAX_DRAWING_BYTES = 1024 * 1024;
const DRAWING_CACHE = "private, max-age=86400, immutable";
const PAGE_COLUMNS = "id, vehicle_catalog_id, site, grade, source_url, exact_frame, updated_at";

type Deps = { files?: PrivateFiles | null };
type RouteApp = { get: Function; post: Function };

export type MainPageSection = { number: string | null; name: string; chapter: ChapterKey | null; url: string; drawing: string | null };
type Refusal = { error: string; code: string };

/** https, on this site, without the frame number a link can carry. Null when it is anything else. */
function cleanLink(value: unknown, site: string): string | null {
  try {
    const u = new URL(String(value ?? ""));
    if (u.protocol !== "https:" || siteDomain(u.hostname) !== site || u.username) return null;
    return `${u.origin}${u.pathname}`.slice(0, 600);
  } catch {
    return null;
  }
}

export function readMainPageBody(body: Record<string, unknown>):
  | { ok: true; carId: string; site: string; url: string; heading: string; fingerprint: string; sections: MainPageSection[] }
  | { ok: false; refusal: Refusal } {
  const no = (error: string, code: string) => ({ ok: false as const, refusal: { error, code } });
  const carId = String(body.carId ?? "");
  if (!UUID.test(carId)) return no("Choose a car", "BAD_CAR");
  let site = "";
  try {
    site = siteDomain(new URL(String(body.url ?? "")).hostname);
  } catch { /* refused just below */ }
  const reader = CATALOGUE_SITES[site];
  if (!reader) return no("This site's main page can't be read yet", "NO_READER");
  const url = cleanLink(body.url, site);
  if (!url) return no("The page's link isn't a web address Roam can use", "BAD_LINK");
  const fingerprint = String(body.fingerprint ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) return no("The page couldn't be read. Try again.", "BAD_PAGE");
  const raw = Array.isArray(body.sections) ? body.sections as Array<Record<string, unknown>> : [];
  if (!raw.length || raw.length > MAX_SECTIONS) return no("No catalogue sections were found on this page", "NO_SECTIONS");
  const sections: MainPageSection[] = [];
  const seen = new Set<string>();
  for (const s of raw) {
    const name = String(s?.name ?? "").replace(/\s+/g, " ").trim();
    const number = s?.number == null || s.number === "" ? null : String(s.number);
    const chapter = CHAPTER_KEYS.find((c) => c === s?.chapter) ?? null;
    const link = cleanLink(s?.url, site);
    if (!name || name.length > MAX_NAME || !nameKey(name) || !link) return no("A section on this page couldn't be read", "BAD_SECTION");
    if (reader.numbers ? !number || !/^[A-Za-z0-9_-]{2,20}$/.test(number) || !chapter : number) {
      return no("A section on this page couldn't be read", "BAD_SECTION");
    }
    const key = number ?? nameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const drawing = s?.drawing ? String(s.drawing).slice(0, 400) : null;
    sections.push({ number, name: sentenceCase(name), chapter, url: link, drawing });
  }
  return { ok: true, carId, site, url, heading: String(body.heading ?? "").slice(0, 6000), fingerprint, sections };
}

type CarRow = {
  id: string;
  make: string | null;
  model: string | null;
  chassis_code: string | null;
  engine_code: string | null;
  production_start_year: number | null;
  production_start_month: number | null;
  production_end_year: number | null;
  production_end_month: number | null;
};

const CAR_COLUMNS =
  "id, make, model, chassis_code, engine_code, production_start_year, production_start_month, production_end_year, production_end_month";

/** Rule 9: the frame code, the engine and dates that hold the car's whole build. The grade may differ. */
export function checkMainPageCar(car: CarRow, heading: string): { ok: true; grade: string } | { ok: false; detail: string } {
  const grade = versionCodeOnLine(heading, car.chassis_code);
  const frame = car.chassis_code ?? "?";
  if (!grade) return { ok: false, detail: `This car is ${frame}. The page doesn't show that frame.` };
  if (!heading.toLowerCase().includes(String(car.make ?? "").trim().toLowerCase())) {
    return { ok: false, detail: `This car is a ${car.make}. The page is for another maker.` };
  }
  const engine = normNumber(car.engine_code);
  if (engine && !heading.toUpperCase().split(/[^A-Z0-9-]+/).some((w) => normNumber(w) === engine)) {
    return { ok: false, detail: `This car's engine is ${car.engine_code}. The page shows another engine.` };
  }
  const build = {
    startYear: car.production_start_year,
    startMonth: car.production_start_month,
    endYear: car.production_end_year,
    endMonth: car.production_end_month,
  };
  if (!versionDatesFit(periodsOnLine(heading), build)) {
    return { ok: false, detail: "The page's build dates don't cover this car's build dates." };
  }
  return { ok: true, grade };
}

const must = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

const SECTION_COLUMNS = "id, number, name, chapter, sort_order, needs_answer";

/** Everything the section pages are built from, for one car. */
export async function loadCarCatalogue(supabase: SupabaseClient, car: { id: string; make: string | null }): Promise<CarCatalogue> {
  const maker = normBrand(car.make);
  const [parts, reads, sections, links, pages, places, proven] = await Promise.all([
    supabase.rpc("catalogue_car_parts", { p_car: car.id }),
    supabase.rpc("catalogue_car_pages_read", { p_car: car.id }),
    supabase.from("catalogue_section").select(SECTION_COLUMNS).eq("maker_norm", maker).limit(1000),
    supabase.from("car_catalogue_section")
      .select("page_id, section_id, source_url, drawing_ref, saved_ref, drawing:catalogue_drawing ( r2_key, width, height, site )")
      .eq("vehicle_catalog_id", car.id).order("sort_order").limit(1000),
    supabase.from("car_catalogue_page").select(PAGE_COLUMNS).eq("vehicle_catalog_id", car.id).order("exact_frame", { ascending: false }).order("created_at"),
    supabase.from("car_part_place").select("number_norm, brand_norm, position, side, section_id").eq("vehicle_catalog_id", car.id).limit(1000),
    readProvenGroups(supabase, car.id),
  ]);
  const pageRows = must(pages) as CarCatalogue["pages"];
  // The page made for this exact car leads, so its drawing is the one on the card.
  const rank = new Map(pageRows.map((p, i) => [p.id, i]));
  const linkRows = (must(links) as unknown as SectionLink[]).sort((a, b) => (rank.get(a.page_id) ?? 99) - (rank.get(b.page_id) ?? 99));
  return {
    maker,
    parts: (must(parts) as CarCatalogue["parts"]).map((p) => ({ ...p, proven: isProven(p, maker, proven) })),
    reads: must(reads) as CarCatalogue["reads"],
    sections: must(sections) as Section[],
    links: linkRows,
    pages: pageRows,
    places: must(places) as OwnerPlace[],
  };
}

export function registerCatalogueSectionRoutes(app: RouteApp, supabase: SupabaseClient, deps: Deps = {}): void {
  let made: PrivateFiles | null | undefined = deps.files;
  const files = () => (made === undefined ? (made = privateFiles()) : made);

  const carRow = async (id: string): Promise<CarRow | null> =>
    UUID.test(id) ? must(await supabase.from("vehicle_catalog").select(CAR_COLUMNS).eq("id", id).maybeSingle()) as CarRow | null : null;
  const drawingOut = async (d: DrawingPick | null) => {
    if (!d) return null;
    const store = files();
    return { url: store ? await store.link(d.key) : null, width: d.width, height: d.height, site: d.site, grade: d.grade };
  };
  const run = (what: string, message: string, fn: (c: Context) => Promise<Response>) => async (c: Context) => {
    try {
      return await fn(c);
    } catch (e) {
      console.error(`catalogue ${what} failed`, e);
      return c.json({ error: message, code: "FAILED" }, 500);
    }
  };
  const notFound = (c: Context) => c.json({ error: "Not found", code: "NOT_FOUND" }, 404);

  app.get(`${CATALOGUE_PREFIX}/cars/:carId`, requireAuth(), run("car read", "Couldn't load the sections", async (c) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    const car = await carRow(c.req.param("carId") ?? "");
    if (!car) return notFound(c);
    const built = buildCar(await loadCarCatalogue(supabase, car));
    if (!built.pages.length) return c.json({ ready: false, version: null, sections: [], unplaced: [], names: [], pages: [], counts: built.counts });
    return c.json({
      ...built,
      ready: true,
      sections: await Promise.all(built.sections.map(async (s) => ({ ...s, drawing: await drawingOut(s.drawing) }))),
    });
  }));

  app.get(`${CATALOGUE_PREFIX}/cars/:carId/sections/:id`, requireAuth(), run("section read", "Couldn't load this section", async (c) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    const car = await carRow(c.req.param("carId") ?? "");
    if (!car) return notFound(c);
    const built = buildSection(await loadCarCatalogue(supabase, car), c.req.param("id") ?? "");
    if (!built) return notFound(c);
    return c.json({ ...built, drawings: await Promise.all(built.drawings.map(drawingOut)) });
  }));

  app.post(`${CATALOGUE_PREFIX}/main-pages`, requireAuth(), run("main page", "The page couldn't be saved. Try again.", async (c) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const actor = catalogActorId(c);
    if (!actor) return c.json({ error: "Sign in again" }, 401);
    const read = readMainPageBody(await c.req.json().catch(() => ({})) ?? {});
    if (!read.ok) return c.json(read.refusal, 400);
    const car = await carRow(read.carId);
    if (!car) return c.json({ error: "That car isn't on file", code: "BAD_CAR" }, 404);
    if (!car.production_start_year) return c.json({ error: "This car has no build dates yet", code: "NO_BUILD_DATES" }, 422);
    const fit = checkMainPageCar(car, read.heading);
    if (!fit.ok) return c.json({ error: "This page is for a different car", detail: fit.detail, code: "WRONG_CAR" }, 422);

    const saved = must(await supabase.rpc("catalogue_save_main_page", {
      p_car: car.id,
      p_maker: normBrand(car.make),
      p_site: read.site,
      p_grade: fit.grade,
      p_url: read.url,
      p_fingerprint: read.fingerprint,
      p_exact: CATALOGUE_SITES[read.site].exact,
      p_sections: read.sections.map((s, i) => ({
        number: s.number,
        name: s.name,
        nameKey: nameKey(s.name),
        chapter: s.chapter,
        sort: s.number && /^\d+$/.test(s.number) ? Number(s.number) : 100_000 + i,
        url: s.url,
        drawingRef: s.drawing,
      })),
      p_actor: actor,
    })) as { code?: string; pageId?: string; added?: number };
    if (saved.code === "needs_numbers") {
      return c.json({ error: "Add the Amayama page first", detail: "This site doesn't show the section numbers. Amayama's page does.", code: "NEEDS_NUMBERS" }, 409);
    }
    const built = buildCar(await loadCarCatalogue(supabase, car));
    const page = built.pages.find((p) => p.id === saved.pageId);
    const waiting = must(await supabase.from("car_catalogue_section").select("drawing_ref, saved_ref").eq("page_id", saved.pageId).not("drawing_ref", "is", null)) as Array<{ drawing_ref: string; saved_ref: string | null }>;
    return c.json({
      pageId: saved.pageId,
      added: saved.added,
      onPage: read.sections.length,
      listed: built.sections.filter((s) => s.listed).length,
      notListed: built.sections.filter((s) => !s.listed).length,
      onCar: page?.sections ?? 0,
      counts: built.counts,
      names: built.names,
      wanted: files() ? [...new Set(waiting.filter((w) => w.drawing_ref !== w.saved_ref).map((w) => w.drawing_ref))] : [],
    });
  }));

  app.post(`${CATALOGUE_PREFIX}/main-pages/:id/drawings`, requireAuth(), run("drawings", "The drawings couldn't be saved. Try again.", async (c) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const id = c.req.param("id") ?? "";
    if (!UUID.test(id)) return notFound(c);
    const store = files();
    if (!store) return c.json({ error: "Drawings can't be saved right now", code: "NO_STORAGE" }, 503);
    const form = await c.req.formData().catch(() => null);
    const sent = (form?.getAll("file") ?? []).filter((f): f is File => f instanceof File);
    const refs = (form?.getAll("ref") ?? []).map(String);
    if (!sent.length || sent.length !== refs.length || sent.length > MAX_DRAWINGS_A_CALL) {
      return c.json({ error: `Send 1 to ${MAX_DRAWINGS_A_CALL} drawings`, code: "BAD_COUNT" }, 400);
    }
    if (!must(await supabase.from("car_catalogue_page").select("id").eq("id", id).maybeSingle())) return notFound(c);
    const links = must(await supabase.from("car_catalogue_section").select("drawing_ref").eq("page_id", id).not("drawing_ref", "is", null)) as Array<{ drawing_ref: string }>;
    const asked = new Set(links.map((l) => l.drawing_ref));
    const refused: string[] = [];
    await Promise.all(sent.map(async (file, i) => {
      const ref = refs[i];
      if (!asked.has(ref) || file.size > MAX_DRAWING_BYTES) return void refused.push(ref);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = pictureType(bytes);
      const size = imageSize(bytes);
      if (!type || size.width < 1 || size.height < 1) return void refused.push(ref);
      const sha = await sha256(bytes);
      const key = `catalogue-drawings/${sha}.${imageExtension(type)}`;
      await store.client.put("private", key, bytes, type, DRAWING_CACHE);
      must(await supabase.rpc("catalogue_link_drawing", {
        p_page: id, p_ref: ref, p_sha: sha, p_key: key, p_type: type, p_width: size.width, p_height: size.height,
      }));
    }));
    // A drawing that can never be taken is not waited for, or "still to save" would stay for good. One saved before stays.
    const never = refused.filter((r) => asked.has(r));
    if (never.length) must(await supabase.from("car_catalogue_section").update({ drawing_ref: null }).eq("page_id", id).in("drawing_ref", never));
    return c.json({ saved: sent.length - refused.length, refused });
  }));

  app.post(`${CATALOGUE_PREFIX}/main-pages/:id/names`, requireAuth(), run("name answer", "That couldn't be saved. Try again.", async (c) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const id = c.req.param("id") ?? "";
    const body = await c.req.json().catch(() => ({})) as { sectionId?: string; sameAs?: string | null };
    if (!UUID.test(id) || !UUID.test(String(body?.sectionId ?? "")) || (body.sameAs && !UUID.test(body.sameAs))) return notFound(c);
    const link = must(await supabase.from("car_catalogue_section").select("section_id").eq("page_id", id).eq("section_id", body.sectionId!).maybeSingle());
    if (!link) return notFound(c);
    const done = must(await supabase.rpc("catalogue_answer_name", { p_section: body.sectionId, p_same_as: body.sameAs ?? null }));
    if (!done) return c.json({ error: "Choose a section of the same maker", code: "BAD_SECTION" }, 422);
    return c.json({ ok: true });
  }));

  app.post(`${CATALOGUE_PREFIX}/placements`, requireAuth(), run("placement", "Nothing was moved. Try again.", async (c) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const actor = catalogActorId(c);
    if (!actor) return c.json({ error: "Sign in again" }, 401);
    const body = await c.req.json().catch(() => ({})) as { carId?: string; sectionId?: string; parts?: Array<Record<string, unknown>> };
    const wanted = Array.isArray(body?.parts) ? body.parts : [];
    if (!wanted.length || wanted.length > 100) return c.json({ error: "Choose 1 to 100 parts", code: "BAD_COUNT" }, 400);
    const car = await carRow(String(body.carId ?? ""));
    if (!car) return notFound(c);
    const catalogue = await loadCarCatalogue(supabase, car);
    if (!buildCar(catalogue).sections.some((s) => s.id === body.sectionId)) {
      return c.json({ error: "That section isn't on this car", code: "BAD_SECTION" }, 422);
    }
    const key = (p: { number?: unknown; brand?: unknown; position?: unknown; side?: unknown }) =>
      [normNumber(String(p?.number ?? "")), normBrand(p?.brand == null ? "" : String(p.brand)), String(p?.position ?? ""), String(p?.side ?? "")].join("|");
    const onCar = new Set(placeParts(catalogue).map((r) => key(r.part)));
    const keys = [...new Set(wanted.map(key))];
    if (keys.some((k) => !onCar.has(k))) return c.json({ error: "One of those parts isn't on this car any more. Refresh the page.", code: "NOT_ON_CAR" }, 422);
    must(await supabase.from("car_part_place").upsert(
      keys.map((k) => {
        const [number_norm, brand_norm, position, side] = k.split("|");
        return { vehicle_catalog_id: car.id, number_norm, brand_norm, position, side, section_id: body.sectionId, placed_by: actor, placed_at: new Date().toISOString() };
      }),
      { onConflict: "vehicle_catalog_id,number_norm,brand_norm,position,side" },
    ));
    return c.json({ placed: keys.length });
  }));
}

/** What the picture really is, by its first bytes. Never by its name or what the sender says. */
export function pictureType(b: Uint8Array): string | null {
  const at = (i: number, ...x: number[]) => x.every((v, n) => b[i + n] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
