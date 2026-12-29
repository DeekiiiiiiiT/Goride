import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerTaxonomyRoutes } from "./taxonomy_admin.ts";
import { countryAt, NO_COUNTRY } from "../_shared/country.ts";
import { customerKeys, type FuelCan } from "./fuel_guard.ts";
import { dominionCan } from "../../../packages/auth-client/src/dominionPermissions.ts";

type Owner = { id: string };
type Ctx = { req: { header: (name: string) => string | undefined; query: (name: string) => string | undefined; param: (name: string) => string; json: () => Promise<Record<string, unknown>> } };

const PAGE = 50;
const PCODE = /^[A-Z]{2}[A-Z0-9]{1,8}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISSUES = new Set(["duplicate", "no_brand", "parish_mismatch", "pin_unchecked", "company_name", "not_verified", "needs_fixing", "live_price"]);
/** "Needs fixing" on the Stations page: any master-data problem (not just "not verified yet"). */
const NEEDS_FIXING = "possible_duplicate.eq.true,no_brand.eq.true,parish_text_mismatch.eq.true,pin_unchecked.eq.true,company_style_name.eq.true";
const PINS = new Set(["unchecked", "confirmed", "offset"]);
const SOURCES = new Set(["fleet", "plug", "manual", "import"]);
const SORTS = new Set(["issue_count", "name", "updated_at", "parish_name", "status", "brand_name", "geofence_m", "price_e10_87", "pin_state"]);

export type StationListQuery = {
  page: number;
  q: string;
  status: string;
  pcode: string;
  brand: string;
  pin: string;
  source: string;
  issue: string;
  sort: string;
  dir: "asc" | "desc";
};

export function parseStationListQuery(input: {
  page?: string | null;
  q?: string | null;
  status?: string | null;
  pcode?: string | null;
  brand?: string | null;
  pin?: string | null;
  source?: string | null;
  issue?: string | null;
  sort?: string | null;
  dir?: string | null;
}): { ok: true; value: StationListQuery } | { ok: false; error: string } {
  const pcode = String(input.pcode || "").trim();
  if (pcode && !PCODE.test(pcode)) return { ok: false, error: "Parish code must look like JM01" };
  const brand = String(input.brand || "").trim();
  if (brand && brand !== "none" && !UUID.test(brand)) return { ok: false, error: "Brand must be a UUID or none" };
  const pin = String(input.pin || "").trim();
  if (pin && !PINS.has(pin)) return { ok: false, error: "Unknown pin state" };
  const source = String(input.source || "").trim();
  if (source && !SOURCES.has(source)) return { ok: false, error: "Unknown source" };
  const issue = String(input.issue || "").trim();
  if (issue && !ISSUES.has(issue)) return { ok: false, error: "Unknown issue" };
  const sort = String(input.sort || "issue_count").trim() || "issue_count";
  if (!SORTS.has(sort)) return { ok: false, error: "Unknown sort" };
  const dirRaw = String(input.dir || "").trim();
  const dir = dirRaw === "asc" || dirRaw === "desc" ? dirRaw : (sort === "name" || sort === "parish_name" || sort === "brand_name" ? "asc" : "desc");
  return {
    ok: true,
    value: {
      page: Math.max(1, Number(input.page || 1) || 1),
      q: String(input.q || "").trim(),
      status: String(input.status || "").trim(),
      pcode,
      brand,
      pin,
      source,
      issue,
      sort,
      dir,
    },
  };
}

export function placePatchFromBody(body: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if ("placeType" in body || "place_type" in body) {
    patch.place_type = String(body.placeType ?? body.place_type ?? "").trim() || null;
  }
  if ("name" in body) patch.name = String(body.name ?? "").trim() || null;
  if ("lat" in body) patch.lat = body.lat == null || body.lat === "" ? null : Number(body.lat);
  if ("lng" in body) patch.lng = body.lng == null || body.lng === "" ? null : Number(body.lng);
  if ("address" in body) patch.address = body.address ? String(body.address) : null;
  if ("parish" in body) patch.parish = body.parish ? String(body.parish) : null;
  if ("phone" in body) patch.phone = body.phone ? String(body.phone) : null;
  if ("website" in body) patch.website = body.website ? String(body.website) : null;
  if ("brandId" in body || "brand_id" in body) {
    const raw = "brandId" in body ? body.brandId : body.brand_id;
    patch.brand_id = raw ? String(raw) : null;
  }
  if ("geofenceM" in body || "geofence_m" in body) {
    const raw = "geofenceM" in body ? body.geofenceM : body.geofence_m;
    patch.geofence_m = raw == null || raw === "" ? null : Number(raw);
  }
  if ("attributes" in body) patch.attributes = (body.attributes as Record<string, unknown>) || {};
  if ("pinState" in body || "pin_state" in body) {
    const raw = String(("pinState" in body ? body.pinState : body.pin_state) || "");
    patch.pin_state = raw === "offset" || raw === "confirmed" ? raw : "unchecked";
  }
  if ("plusCode" in body || "plus_code" in body) {
    const raw = "plusCode" in body ? body.plusCode : body.plus_code;
    patch.plus_code = raw ? String(raw) : null;
  }
  if ("status" in body) patch.status = body.status ? String(body.status) : null;
  if ("verifiedAt" in body || "verified_at" in body) {
    const raw = "verifiedAt" in body ? body.verifiedAt : body.verified_at;
    patch.verified_at = raw ? String(raw) : null;
  }
  return patch;
}

export const TYPE_PROFILE_CONFLICT = "Changing a gas station to another type moves it out of fuel matching. Change these one at a time.";

/** Why this pin can't be used, or null when it is in a country Roam covers. */
async function pinOutsideMessage(sb: SupabaseClient, lat: unknown, lng: unknown): Promise<string | null> {
  return (await countryAt(sb, lat, lng)) ? null : NO_COUNTRY;
}

export function matchProfileConflict(fromProfile: string, toProfile: string) {
  if (fromProfile && toProfile && fromProfile !== toProfile) return TYPE_PROFILE_CONFLICT;
  return null;
}

/** A pin nobody checked is fine: the place still goes on Roam Plug. A gas station has its own, stricter gate (places.verify_station). */
export function staticMissing(row: Record<string, unknown>): string[] {
  const missing: string[] = [];
  if (!row.place_type) missing.push("Type");
  if (!String(row.name || "").trim()) missing.push("Name");
  if (!row.country) missing.push("Pin");
  return missing;
}

export function csvField(value: unknown) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function registerHttpStatus(message: string): 400 | 403 | 404 | 409 | 500 {
  if (/only the owner/i.test(message)) return 403;
  if (/not found/i.test(message)) return 404;
  if (/moves it out of fuel|in use|already exists/i.test(message)) return 409;
  if (/required|outside jamaica|isn't in a country|unknown|choose|must look|nothing to change|parish code|bad /i.test(message)) return 400;
  return 500;
}

function ownerRefusal(err: unknown, fallback: string): { message: string; status: 400 | 403 | 404 | 409 | 500 } {
  // The database keeps a Plug Partners shop's facts for its store, and says so in plain words.
  const kept = err as { code?: string; message?: string } | null;
  if (kept?.code === "PT409" && kept.message) return { message: kept.message, status: 409 };
  const message = err instanceof Error ? err.message : fallback;
  const tagged = err as { status?: number };
  if (tagged?.status === 400 || tagged?.status === 403 || tagged?.status === 404 || tagged?.status === 409 || tagged?.status === 500) {
    return { message, status: tagged.status };
  }
  return { message, status: registerHttpStatus(message) };
}

function httpError(c: { json: (body: unknown, status?: number) => Response }, err: unknown, fallback: string) {
  const refused = ownerRefusal(err, fallback);
  return c.json({ error: refused.message }, refused.status);
}

type FlagRow = {
  status?: string | null;
  brand_id?: string | null;
  brand_name?: string | null;
  price_e10_87?: number | null;
  parish_text_mismatch?: boolean | null;
  pin_state?: string | null;
  company_style_name?: boolean | null;
  possible_duplicate?: boolean | null;
  possible_duplicate_ids?: string[] | null;
  pcode1?: string | null;
  parish_name?: string | null;
};

export function summarizeStationFlags(rows: FlagRow[]) {
  const issues = {
    duplicate: 0,
    no_brand: 0,
    parish_mismatch: 0,
    pin_unchecked: 0,
    company_name: 0,
    not_verified: 0,
  };
  let verified = 0;
  let needsFixing = 0;
  let pending = 0;
  let priced = 0;
  const parishes = new Map<string, string>();
  const brands = new Map<string, string>();
  for (const row of rows) {
    if (row.status === "verified") verified += 1;
    if (row.status === "pending") pending += 1;
    if (row.price_e10_87 != null) priced += 1;
    if (row.possible_duplicate || (row.possible_duplicate_ids || []).length) issues.duplicate += 1;
    if (!row.brand_id) issues.no_brand += 1;
    if (row.parish_text_mismatch) issues.parish_mismatch += 1;
    if (row.pin_state === "unchecked") issues.pin_unchecked += 1;
    if (row.company_style_name) issues.company_name += 1;
    if (row.status !== "verified") issues.not_verified += 1;
    if (row.possible_duplicate || !row.brand_id || row.parish_text_mismatch || row.pin_state === "unchecked" || row.company_style_name) needsFixing += 1;
    if (row.pcode1 && row.parish_name) parishes.set(row.pcode1, row.parish_name);
    if (row.brand_id && row.brand_name) brands.set(row.brand_id, row.brand_name);
  }
  return {
    summary: {
      total: rows.length,
      verified,
      pending,
      priced,
      needs_fixing: needsFixing,
      issues,
    },
    parishes: [...parishes.entries()].map(([pcode, name]) => ({ pcode, name })).sort((a, b) => a.name.localeCompare(b.name)),
    brands: [...brands.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function places(sb: SupabaseClient) {
  return sb.schema("places");
}

export function reviewChipForPlace(row: {
  status?: string | null;
  origin_app?: string | null;
  legacy_payload?: unknown;
}): string {
  if (row.status === "learnt") return "learnt";
  const legacy = row.legacy_payload && typeof row.legacy_payload === "object" && !Array.isArray(row.legacy_payload)
    ? row.legacy_payload as Record<string, unknown>
    : {};
  if (row.status === "pending" && String(legacy.dataSource || "") === "import") return "import";
  if (row.origin_app === "roam_plug" && row.status === "pending") return "plug";
  return "hand";
}

export const PLACE_EVIDENCE_COLUMNS = "id, note, origin_app, accuracy_m, created_at";
export const PLACE_PRICE_COLUMNS = "grade, price_per_litre, observed_at, confidence, report_count, petrojam_week, valid_until, outdated";

export function evidenceTitle(note: unknown): string {
  const text = String(note || "").trim();
  return text || "Evidence";
}

async function missingChecklist(sb: SupabaseClient, row: Record<string, unknown>): Promise<string[]> {
  const missing = staticMissing(row);
  const nearby = await duplicateHits(sb, Number(row.lat), Number(row.lng), String(row.place_type || ""), row.brand_id ? String(row.brand_id) : null, String(row.id || ""));
  if (nearby.length) missing.push("Open duplicate");
  if (!row.brand_id) {
    const { data: kind, error } = await places(sb).from("place_type").select("needs_brand,brand_label").eq("slug", String(row.place_type || "")).maybeSingle();
    if (error) throw error;
    if (kind?.needs_brand) missing.push(kind.brand_label || "Brand");
  }
  return missing;
}

/** The same place, already here: same kind, inside its circle, and the same brand. Another brand is another place; with no brand it may be the same. */
async function duplicateHits(sb: SupabaseClient, lat: number, lng: number, placeType: string, brandId: string | null, exceptId: string) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !placeType) return [];
  const { data, error } = await places(sb).rpc("same_place", { p_lat: lat, p_lng: lng, p_type: placeType, p_brand: brandId || null, p_except: exceptId || null });
  if (error) throw error;
  return (data || []) as Array<Record<string, unknown>>;
}

/** What a form says about where a place is and what is at it (places.save_links). Null when it says nothing. */
export function readLinks(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const links: Record<string, unknown> = {};
  if ("at" in body) links.at = body.at ? String(body.at) : null;
  for (const key of ["not_at", "here", "not_here", "another", "no"]) {
    if (Array.isArray(body[key]) && (body[key] as unknown[]).length) links[key] = (body[key] as unknown[]).slice(0, 50).map(String);
  }
  if (Array.isArray(body.new) && body.new.length) {
    links.new = (body.new as Array<Record<string, unknown>>).slice(0, 20).map((row) => ({ id: String(row.id || ""), place_type: String(row.place_type || ""), brand_id: row.brand_id ? String(row.brand_id) : null, name: row.name ? String(row.name).slice(0, 200) : null }));
  }
  if (body.lead) links.lead = String(body.lead);
  return Object.keys(links).length ? links : null;
}

type ReadGuard = (c: any) => Promise<Owner | Response>;

export function registerPlaceAdmin(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    /** Places categories only (registerTaxonomyRoutes); every station route uses `can`. */
    requireOwner: (c: any) => Promise<Owner>;
    requirePlatformAdmin: ReadGuard;
    /** Database role + Dominion right, or a 403 (fuel_guard.ts, plan §4). */
    can: FuelCan;
  },
) {
  async function allowRead(c: any): Promise<Response | null> {
    const who = await deps.can(c, "fuel.view");
    return who instanceof Response ? who : null;
  }

  registerTaxonomyRoutes(app, deps);

  app.get("/admin/register/nearby", async (c) => {
    try {
      const denied = await allowRead(c);
      if (denied) return denied;
      const lat = Number(c.req.query("lat"));
      const lng = Number(c.req.query("lng"));
      const placeType = String(c.req.query("type") || "");
      const exceptId = String(c.req.query("except") || "");
      // The place being checked has a brand, and another brand next to it is another place.
      const { data: own, error: ownError } = exceptId ? await places(deps.admin()).from("place").select("brand_id").eq("id", exceptId).maybeSingle() : { data: null, error: null };
      if (ownError) throw ownError;
      const hits = await duplicateHits(deps.admin(), lat, lng, placeType, own?.brand_id || null, exceptId);
      return c.json({ duplicates: hits });
    } catch (err) {
      return httpError(c, err, "Could not check duplicates");
    }
  });

  /** What is at this spot: its parish, a copy of the same type inside the circle, and other places close by. */
  app.get("/admin/register/spot", async (c) => {
    try {
      const denied = await allowRead(c);
      if (denied) return denied;
      const lat = Number(c.req.query("lat"));
      const lng = Number(c.req.query("lng"));
      const exceptId = String(c.req.query("except") || "");
      const sb = deps.admin();
      if (!(await countryAt(sb, c.req.query("lat"), c.req.query("lng")))) return c.json({ parish: null, duplicates: [], nearby: [], hosts: [], guests: [] });
      const type = String(c.req.query("type") || ""), circle = Number(c.req.query("circle")) || null;
      const [parish, near, duplicates, hosts, guests] = await Promise.all([
        places(sb).rpc("parish_name_at", { p_lat: lat, p_lng: lng }),
        places(sb).rpc("nearby", { p_lat: lat, p_lng: lng, p_radius_m: 1000, p_statuses: ["verified", "pending", "learnt"] }),
        duplicateHits(sb, lat, lng, type, c.req.query("brand") || null, exceptId),
        places(sb).rpc("hosts_at", { p_lat: lat, p_lng: lng, p_type: type, p_except: exceptId || null }),
        places(sb).rpc("guests_at", { p_lat: lat, p_lng: lng, p_type: type, p_circle: circle, p_except: exceptId || null }),
      ]);
      if (hosts.error) throw hosts.error;
      if (guests.error) throw guests.error;
      if (near.error) throw near.error;
      const nearby = ((near.data || []) as Array<Record<string, unknown>>)
        .filter((hit) => String(hit.id) !== exceptId)
        .sort((a, b) => Number(a.distance_m) - Number(b.distance_m))
        .slice(0, 12);
      return c.json({ parish: parish.error ? null : parish.data, duplicates, nearby, hosts: hosts.data || [], guests: guests.data || [] });
    } catch (err) {
      return httpError(c, err, "Could not check this spot");
    }
  });

  app.get("/admin/register/export", async (c) => {
    try {
      const denied = await allowRead(c);
      if (denied) return denied;
      const parsed = parsePlaceListQuery(readListInput(c));
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const listed = await loadPlaceRegister(deps.admin(), { ...parsed.value, page: 1 }, true);
      const header = ["name", "brand", "place type", "address", "town", "parish", "lat", "lng", "status", "phone"];
      const lines = [header.join(",")];
      for (const row of listed.rows) {
        lines.push([
          csvField(row.name),
          csvField(row.brand_name),
          csvField(row.place_type),
          csvField(row.address),
          csvField(row.town_name),
          csvField(row.parish_name),
          csvField(row.lat),
          csvField(row.lng),
          csvField(row.status),
          csvField(row.phone),
        ].join(","));
      }
      return new Response(lines.join("\n"), {
        headers: { "Content-Type": "text/csv; charset=utf-8" },
      });
    } catch (err) {
      return httpError(c, err, "Could not export places");
    }
  });

  app.get("/admin/register", async (c) => {
    try {
      const denied = await allowRead(c);
      if (denied) return denied;
      const placeTypeEarly = String(c.req.query("type") || "");
      if (placeTypeEarly === "gas_station" && c.req.query("list") !== "places") {
        const parsed = parseStationListQuery({
          page: c.req.query("page"),
          q: c.req.query("q"),
          status: c.req.query("status"),
          pcode: c.req.query("pcode"),
          brand: c.req.query("brand"),
          pin: c.req.query("pin"),
          source: c.req.query("source"),
          issue: c.req.query("issue"),
          sort: c.req.query("sort"),
          dir: c.req.query("dir"),
        });
        if (!parsed.ok) return c.json({ error: parsed.error }, 400);
        const listed = await loadGasStations(deps.admin(), parsed.value);
        return c.json(listed);
      }
      const parsed = parsePlaceListQuery(readListInput(c));
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const listed = await loadPlaceRegister(deps.admin(), parsed.value, false);
      return c.json(listed);
    } catch (err) {
      return httpError(c, err, "Could not load places");
    }
  });

  app.get("/admin/register/:id", async (c) => {
    try {
      const denied = await allowRead(c);
      if (denied) return denied;
      const sb = deps.admin();
      const id = c.req.param("id");
      const { data, error } = await places(sb).from("place").select(`
        id, name, place_type, brand_id, operator, lat, lng, plus_code, pcode, address, parish, phone, website,
        attributes, status, pin_state, geofence_m, origin_app, verified_at, updated_at, country, checked_at, hidden_at, hidden_why, source:source_id ( name ),
        brand:brand_id ( name, slug, logo_url ),
        place_facility ( id, facility_type, label, attributes ),
        place_alias ( id, kind, raw_value, normalized_value, lat, lng )
      `).eq("id", id).maybeSingle();
      if (error) throw error;
      if (!data) return c.json({ error: "Place not found" }, 404);
      const [evidenceResult, historyResult, pricesResult, publicResult, listedResult, linksResult, askedResult] = await Promise.all([
        places(sb).from("place_evidence").select(PLACE_EVIDENCE_COLUMNS).eq("place_id", id).order("created_at", { ascending: false }).limit(20),
        sb.rpc("fleet_place_changes", { p_record: id, p_limit: 20 }),
        places(sb).from("price_current").select(PLACE_PRICE_COLUMNS).eq("place_id", id),
        places(sb).from("public_place").select("id").eq("id", id).maybeSingle(),
        places(sb).from("place_list_row").select("id,name,place_type,type_label,match_profile,town_name,parish_name,status,pin_state,geofence_display,source,pin_unchecked,hidden,no_brand,no_phone,parish_text_mismatch,outside_jamaica").eq("id", id).maybeSingle(),
        places(sb).rpc("place_links", { p_id: id }),
        places(sb).rpc("asked_here", { p_id: id }),
      ]);
      if (linksResult.error) throw linksResult.error;
      if (askedResult.error) throw askedResult.error;
      if (evidenceResult.error) throw evidenceResult.error;
      if (pricesResult.error) throw pricesResult.error;
      if (publicResult.error) throw publicResult.error;
      const wholesale = await places(sb).rpc("wholesale_on", { p_grade: "e10_87", p_on: new Date().toISOString().slice(0, 10) });
      return c.json({
        place: data,
        evidence: evidenceResult.data || [],
        history: historyResult.error ? [] : (historyResult.data || []),
        prices: pricesResult.data || [],
        wholesaleE10: wholesale.error ? null : wholesale.data,
        public: Boolean(publicResult.data),
        listed: listedResult.error ? null : listedResult.data,
        links: linksResult.data,
        asked: askedResult.data || [],
      });
    } catch (err) {
      return httpError(c, err, "Could not load place");
    }
  });

  /** Where a place is, what is at it, and what somebody said is there. For Review, before the place is opened. */
  app.get("/admin/register/:id/links", async (c) => {
    try {
      const denied = await allowRead(c);
      if (denied) return denied;
      const db = places(deps.admin());
      const [links, asked] = await Promise.all([db.rpc("place_links", { p_id: c.req.param("id") }), db.rpc("asked_here", { p_id: c.req.param("id") })]);
      if (links.error) throw links.error;
      if (asked.error) throw asked.error;
      return c.json({ links: links.data, asked: asked.data || [] });
    } catch (err) {
      return httpError(c, err, "Could not load what is here");
    }
  });

  app.post("/admin/register", async (c) => {
    try {
      const owner = await deps.can(c, "stations.edit");
      if (owner instanceof Response) return owner;
      const body = await c.req.json();
      const saved = await savePlace(deps.admin(), owner.id, null, body);
      return c.json(saved);
    } catch (err) {
      const refused = ownerRefusal(err, "Could not save place");
      return c.json({ error: refused.message }, refused.status);
    }
  });

  app.patch("/admin/register/:id", async (c) => {
    try {
      const owner = await deps.can(c, "stations.edit");
      if (owner instanceof Response) return owner;
      const body = await c.req.json();
      const saved = await savePlace(deps.admin(), owner.id, c.req.param("id"), body);
      return c.json(saved);
    } catch (err) {
      const refused = ownerRefusal(err, "Could not save place");
      return c.json({ error: refused.message }, refused.status);
    }
  });

  /** Off Roam Plug for now, or back on it. */
  app.post("/admin/register/:id/hide", async (c) => {
    try {
      const who = await deps.can(c, "stations.edit");
      if (who instanceof Response) return who;
      const body = await c.req.json();
      const { error } = await places(deps.admin()).rpc("hide_place", { p_id: c.req.param("id"), p_hide: body.hide === true, p_actor: who.id });
      if (error) throw error;
      return c.json({ ok: true });
    } catch (err) {
      return httpError(c, err, "Could not save that");
    }
  });

  app.post("/admin/register/:id/verify", async (c) => {
    try {
      const owner = await deps.can(c, "stations.verify");
      if (owner instanceof Response) return owner;
      const body = await c.req.json().catch(() => ({}));
      const reason = String((body as Record<string, unknown>).reason || "").trim() || "Verified";
      const missing = await verifyPlace(deps.admin(), c.req.param("id"), owner.id, reason);
      if (missing.length) return c.json({ ok: false, missing }, 400);
      return c.json({ ok: true });
    } catch (err) {
      return httpError(c, err, "Could not verify");
    }
  });

  app.post("/admin/register/:id/merge", async (c) => {
    try {
      const owner = await deps.can(c, "stations.edit");
      if (owner instanceof Response) return owner;
      const body = await c.req.json();
      const current = c.req.param("id");
      const keep = String(body.keep || current);
      const drop = String(body.drop || "");
      const reason = String(body.reason || "").trim();
      if (!drop || keep === drop) return c.json({ error: "Choose two different places" }, 400);
      if (!reason) return c.json({ error: "A reason is required" }, 400);
      const { error } = await places(deps.admin()).rpc("merge_place", {
        p_keep: keep,
        p_drop: drop,
        p_reason: reason,
        p_actor: owner.id,
      });
      if (error) throw error;
      return c.json({ ok: true, keep });
    } catch (err) {
      return httpError(c, err, "Could not merge places");
    }
  });

  app.post("/admin/register/bulk", async (c) => {
    try {
      const owner = await deps.can(c, "stations.edit");
      if (owner instanceof Response) return owner;
      const body = await c.req.json();
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
      const action = String(body.action || "");
      const reason = String(body.reason || "").trim();
      const sb = deps.admin();
      if (!ids.length) return c.json({ error: "Choose at least one place" }, 400);
      if (!reason) return c.json({ error: "A reason is required" }, 400);
      if (action === "verify" && !dominionCan(owner.role, "stations.verify")) return c.json({ error: "Your role can't do this." }, 403);
      if (action === "type" && body.placeType) {
        await assertBulkType(sb, ids, String(body.placeType));
        for (const id of ids) {
          const current = await placeSnapshot(sb, id);
          await applyRegisterUpdate(sb, id, { place_type: String(body.placeType), name: current.name }, null, owner.id, reason);
          await refreshPlace(sb, id);
        }
      } else if (action === "add-facility" && body.facility) {
        const { data: kind, error: kindError } = await places(sb).from("facility_type").select("label,own_type").eq("slug", String(body.facility)).maybeSingle();
        if (kindError) throw kindError;
        if (kind?.own_type) return c.json({ error: `${kind.label} is a place of its own. Add it on each place.` }, 400);
        for (const id of ids) {
          const current = await placeSnapshot(sb, id);
          const facilities = current.facilities.filter((row) => row.facility_type !== String(body.facility));
          facilities.push({ facility_type: String(body.facility), label: null, attributes: {} });
          await applyRegisterUpdate(sb, id, { name: current.name }, facilities, owner.id, reason);
          await refreshPlace(sb, id);
        }
      } else if (action === "remove-facility" && body.facility) {
        for (const id of ids) {
          const current = await placeSnapshot(sb, id);
          const facilities = current.facilities.filter((row) => row.facility_type !== String(body.facility));
          await applyRegisterUpdate(sb, id, { name: current.name }, facilities, owner.id, reason);
          await refreshPlace(sb, id);
        }
      } else if (action === "set_brand") {
        for (const id of ids) {
          await applyRegisterUpdate(sb, id, { brand_id: body.brandId ? String(body.brandId) : null }, null, owner.id, reason);
          await refreshPlace(sb, id);
        }
      } else if (action === "pin_confirmed") {
        for (const id of ids) {
          await applyRegisterUpdate(sb, id, { pin_state: "confirmed" }, null, owner.id, reason);
          await refreshPlace(sb, id);
        }
      } else if (action === "duplicate_of") {
        if (!body.duplicateOf) return c.json({ error: "Choose the station to keep" }, 400);
        // A duplicate is a merge: aliases, facilities, price reports and checks move to the kept station (Rule 5).
        for (const id of ids) {
          if (id === String(body.duplicateOf)) continue;
          const { error } = await places(sb).rpc("merge_place", { p_keep: String(body.duplicateOf), p_drop: id, p_reason: reason, p_actor: owner.id });
          if (error) throw error;
        }
      } else if (action === "verify") {
        const blocked: string[] = [];
        const why: Record<string, string[]> = {};
        for (const id of ids) {
          const missing = await verifyPlace(sb, id, owner.id, reason).catch((err) => [err instanceof Error ? err.message : "Could not verify"]);
          if (missing.length) {
            blocked.push(id);
            why[id] = missing;
          }
        }
        return c.json({ ok: true, blocked, why });
      } else {
        return c.json({ error: "That bulk action is not available" }, 400);
      }
      return c.json({ ok: true });
    } catch (err) {
      return httpError(c, err, "Could not update places");
    }
  });

  /** Adds a list to "To visit". It never makes a place (docs/plans/places-architecture.md §7). */
  app.post("/admin/register/import", async (c) => {
    try {
      const owner = await deps.can(c, "fuel.settings");
      if (owner instanceof Response) return owner;
      const body = await c.req.json();
      const rows = Array.isArray(body.rows) ? body.rows as Array<Record<string, unknown>> : [];
      const dryRun = body.dry_run === true || body.dryRun === true;
      const sb = deps.admin();
      if (rows.length > 2000) return c.json({ error: "Up to 2,000 rows at a time" }, 400);
      const checked = await checkImportRows(sb, rows);
      const errorCount = checked.filter((row) => row.errors.length).length;
      if (dryRun || errorCount) return c.json({ rows: checked, errorCount, saved: 0 });
      const { data, error } = await places(sb).rpc("add_leads", { p_source: body.source || {}, p_rows: checked.map((row) => ({ ref: row.ref, place_type: row.placeType, brand_id: row.brandId, name: row.name, address: row.address, lat: row.lat, lng: row.lng })), p_actor: owner.id });
      if (error) throw error;
      return c.json({ rows: checked, errorCount: 0, saved: data.saved, had: data.had });
    } catch (err) {
      const refused = ownerRefusal(err, "Could not import");
      return c.json({ error: refused.message }, refused.status);
    }
  });

  app.get("/admin/review", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const chip = String(c.req.query("chip") || "");
      const sb = deps.admin();
      const items: Array<Record<string, unknown>> = [];
      if (!chip || chip === "plug" || chip === "learnt" || chip === "import" || chip === "hand") {
        let query = places(sb).from("place").select("id,name,place_type,lat,lng,status,origin_app,legacy_payload,created_at").in("status", ["pending", "learnt"]).order("created_at", { ascending: false }).limit(200);
        if (chip === "plug") query = query.eq("origin_app", "roam_plug").eq("status", "pending");
        if (chip === "learnt") query = query.eq("status", "learnt");
        if (chip === "import") query = query.eq("status", "pending").filter("legacy_payload->>dataSource", "eq", "import");
        const { data, error } = await query;
        if (error) throw error;
        for (const row of data || []) {
          const kind = reviewChipForPlace(row);
          if (chip && kind !== chip) continue;
          items.push({ id: row.id, chip: kind, title: row.name, placeId: row.id, lat: row.lat, lng: row.lng, placeType: row.place_type, createdAt: row.created_at });
        }
      }
      if (!chip || chip === "hand" || chip === "facility" || chip === "evidence") {
        const { data, error } = await places(sb).from("place_change_proposal").select("id,place_id,kind,payload,created_at").eq("status", "pending").order("created_at").limit(100);
        if (error) throw error;
        for (const row of data || []) {
          const kind = row.kind === "facility_add" || row.kind === "facility_remove" ? "facility" : "hand";
          if (chip && chip !== kind && chip !== "evidence") continue;
          if (chip === "evidence") continue;
          const payload = (row.payload || {}) as { name?: string; lat?: number; lng?: number };
          items.push({ id: row.id, chip: kind, title: payload.name || row.kind, placeId: row.place_id, lat: payload.lat, lng: payload.lng, proposal: true, kind: row.kind, createdAt: row.created_at });
        }
      }
      if (chip === "price") {
        const { data, error } = await places(sb).from("price_report_check").select("source, report_id, reasons, detail, checked_at").eq("status", "review").order("checked_at", { ascending: true }).limit(50);
        if (error) throw error;
        for (const row of data || []) {
          const detail = (row.detail || {}) as { place_name?: string; grade?: string; price?: number; place_id?: string };
          const price = detail.price != null ? `J$${Number(detail.price).toFixed(2)}` : "Price";
          items.push({
            id: row.report_id,
            chip: "price",
            title: `${detail.place_name || "Station"} · ${detail.grade || "grade"} · ${price}`,
            placeId: detail.place_id || "",
            href: "/?page=fuel-price-engine",
            external: true,
            reasons: row.reasons,
            createdAt: row.checked_at,
          });
        }
      }
      if (!chip || chip === "evidence") {
        const { data, error } = await places(sb).from("place_evidence").select("id, place_id, note, origin_app, accuracy_m, created_at").order("created_at", { ascending: false }).limit(50);
        if (error) throw error;
        for (const row of data || []) {
          items.push({ id: row.id, chip: "evidence", title: evidenceTitle(row.note), placeId: row.place_id, originApp: row.origin_app, accuracyM: row.accuracy_m, proposal: false, createdAt: row.created_at });
        }
      }
      // Fuel fills needing a hand check live in Station checks now; this list never carries a customer's fill (Rule 8).
      if (customerKeys(items).length > 0) return c.json({ error: "Could not load review" }, 500);
      return c.json({ items });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not load review" }, 400);
    }
  });

}

/**
 * The one way a place becomes verified (Rule 4, finding 6). A gas station goes through
 * places.verify_station (name, brand, pin inside the country, pin checked, no duplicate nearby).
 * Other places keep the register checklist. Returns what is missing; empty means verified.
 */
export async function verifyPlace(sb: SupabaseClient, id: string, actor: string | null, reason: string): Promise<string[]> {
  const { data: row, error } = await places(sb).from("place").select("id,name,place_type,brand_id,lat,lng,country,status,pin_state").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!row) {
    const err = new Error("Place not found") as Error & { status: number };
    err.status = 404;
    throw err;
  }
  if (row.place_type === "gas_station") {
    const { data, error: gateError } = await places(sb).rpc("verify_station", { p_place_id: id, p_actor: actor, p_reason: reason });
    if (gateError) throw gateError;
    const result = (data || {}) as { ok?: boolean; missing?: string[] };
    return result.ok ? [] : (result.missing?.length ? result.missing : ["Could not verify"]);
  }
  const missing = await missingChecklist(sb, row);
  if (missing.length) return missing;
  await applyRegisterUpdate(sb, id, { status: "verified", verified_at: new Date().toISOString(), verified_by: actor }, null, actor, reason);
  await refreshPlace(sb, id);
  return [];
}

/** What was added at a live place goes live with it: an ATM at a market. One that isn't ready (no bank) waits, as it would on its own. */
export async function showNew(sb: SupabaseClient, hostId: string, links: Record<string, unknown> | null, actor: string | null) {
  const added = (links?.new || []) as Array<{ id: string }>;
  if (!added.length) return;
  const { data: host, error } = await places(sb).from("place").select("status").eq("id", hostId).maybeSingle();
  if (error) throw error;
  if (host?.status !== "verified") return;
  for (const { id } of added) await verifyPlace(sb, id, actor, "Shown on Roam Plug");
}

async function applyRegisterUpdate(
  sb: SupabaseClient,
  id: string,
  patch: Record<string, unknown>,
  facilities: unknown[] | null,
  actor: string | null,
  reason: string | null,
  extra?: { addAlias?: Record<string, unknown> | null; removeAlias?: string | null },
) {
  const { error } = await places(sb).rpc("save_register_update", {
    p_id: id,
    p_patch: patch,
    p_facilities: facilities,
    p_actor: actor,
    p_reason: reason,
    p_add_alias: extra?.addAlias || null,
    p_remove_alias: extra?.removeAlias || null,
  });
  if (error) throw error;
}

async function savePlace(sb: SupabaseClient, ownerId: string | null, id: string | null, body: Record<string, unknown>) {
  const reason = body.reason ? String(body.reason) : null;
  if (id && body.duplicateOf) {
    // A duplicate is a merge (Rule 5): everything moves to the kept place.
    if (String(body.duplicateOf) === id) {
      const err = new Error("Choose a different place to keep") as Error & { status: number };
      err.status = 400;
      throw err;
    }
    const { error } = await places(sb).rpc("merge_place", { p_keep: String(body.duplicateOf), p_drop: id, p_reason: reason || "Duplicate", p_actor: ownerId });
    if (error) throw error;
    return { id, ok: true };
  }
  if (id) {
    if ("lat" in body || "lng" in body) {
      const { data: currentPin } = await places(sb).from("place").select("lat,lng").eq("id", id).maybeSingle();
      const lat = "lat" in body ? body.lat : currentPin?.lat;
      const lng = "lng" in body ? body.lng : currentPin?.lng;
      const moved = await pinOutsideMessage(sb, lat, lng);
      if (moved) {
        const err = new Error(moved) as Error & { status: number };
        err.status = 400;
        throw err;
      }
    }
    const patch = placePatchFromBody(body);
    // Choosing "Verified" runs the one verify gate after the other changes are saved; it never sets it directly.
    const wantsVerify = patch.status === "verified";
    if (wantsVerify) delete patch.status;
    if (patch.verified_at) delete patch.verified_at;
    if (patch.status === "duplicate" || patch.duplicate_of) {
      const err = new Error("Use Merge for a duplicate: it moves prices and checks to the kept place.") as Error & { status: number };
      err.status = 400;
      throw err;
    }
    const facilities = Array.isArray(body.facilities) ? body.facilities : null;
    const addAlias = body.addAlias && typeof body.addAlias === "object" ? body.addAlias as Record<string, unknown> : null;
    const removeAlias = body.removeAliasId ? String(body.removeAliasId) : null;
    const verifyAsked = body.verify === true || wantsVerify;
    const links = readLinks(body.links);
    const nothingElse = !Object.keys(patch).length && facilities == null && !addAlias && !removeAlias && !links;
    if (nothingElse && !verifyAsked) {
      throw new Error("Nothing to change");
    }
    const onlyVerify = nothingElse && verifyAsked;
    if (!onlyVerify && links) {
      const { error } = await places(sb).rpc("save_place", { p_id: id, p_patch: patch, p_facilities: facilities, p_links: links, p_actor: ownerId, p_reason: reason, p_add_alias: addAlias, p_remove_alias: removeAlias });
      if (error) throw error;
    } else if (!onlyVerify) await applyRegisterUpdate(sb, id, patch, facilities, ownerId, reason, { addAlias, removeAlias });
    if (verifyAsked) {
      const missing = await verifyPlace(sb, id, ownerId, reason || "Verified");
      if (missing.length) return { id, ok: false, missing };
    }
    await showNew(sb, id, links, ownerId);
    return { id, ok: true };
  }
  const placeType = String(body.placeType || body.place_type || "").trim();
  const name = String(body.name || "").trim();
  const outside = await pinOutsideMessage(sb, body.lat, body.lng);
  if (!placeType || !name) throw new Error("Type, name, and pin are required");
  if (outside) {
    const err = new Error(outside) as Error & { status: number };
    err.status = 400;
    throw err;
  }
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const row = {
    place_type: placeType,
    name,
    lat,
    lng,
    address: body.address ? String(body.address) : null,
    phone: body.phone ? String(body.phone) : null,
    website: body.website ? String(body.website) : null,
    brand_id: body.brandId || null,
    geofence_m: body.geofenceM == null || body.geofenceM === "" ? null : Number(body.geofenceM),
    attributes: (body.attributes as Record<string, unknown>) || {},
    pin_state: body.pinState === "offset" || body.pinState === "confirmed" ? body.pinState : "unchecked",
  };
  // The form makes the id, so a save sent again after a lost signal adds nothing twice.
  const placeId = typeof body.id === "string" && UUID.test(body.id) ? body.id.toLowerCase() : crypto.randomUUID();
  const added = await places(sb).rpc("add_place", { p_id: placeId, p_row: row, p_facilities: Array.isArray(body.facilities) ? body.facilities : null, p_links: readLinks(body.links), p_actor: ownerId, p_reason: reason || "Created" });
  if (added.error) throw added.error;
  if (added.data === false) {
    // It was saved before and the answer got lost. What the form says now is what counts.
    const { data: there, error: thereError } = await places(sb).from("place").select("status,place_type,name,lat,lng,address,phone,website,brand_id,geofence_m,attributes,pin_state").eq("id", placeId).single();
    if (thereError) throw thereError;
    const now = row as Record<string, unknown>, had = there as Record<string, unknown>;
    const patch = Object.fromEntries(Object.keys(now).filter((key) => key !== "pin_state" && JSON.stringify(now[key] ?? null) !== JSON.stringify(had[key] ?? null)).map((key) => [key, now[key]]));
    if (now.pin_state === "confirmed") patch.pin_state = "confirmed";
    const { lead: _answered, ...links } = readLinks(body.links) || {};
    if (had.status === "pending" || had.status === "verified") {
      const again = await places(sb).rpc("save_place", { p_id: placeId, p_patch: patch, p_facilities: Array.isArray(body.facilities) ? body.facilities : null, p_links: links, p_actor: ownerId, p_reason: reason || "Created" });
      if (again.error) throw again.error;
    }
  }
  if (body.verify === true) {
    const missing = await verifyPlace(sb, placeId, ownerId, reason || "Verified");
    if (missing.length) return { id: placeId, ok: false, missing };
    await showNew(sb, placeId, readLinks(body.links), ownerId);
  }
  return { id: placeId, ok: true };
}

const PLACE_SORTS = new Set(["name", "place_type", "status", "updated_at", "parish_name", "facility_count"]);
/** Same rule as the "Need attention" number. A pin nobody checked has its own list. */
const ATTENTION = "hidden.eq.true,no_brand.eq.true,no_phone.eq.true,parish_text_mismatch.eq.true,outside_jamaica.eq.true";
const PLACE_ISSUES = new Set(["attention", "hidden", "pin_unchecked", "verified_pin_unchecked", "no_brand", "no_phone", "parish_mismatch", "outside_jamaica", "area_parish_only", "duplicate", "company_name", "not_verified"]);

function readListInput(c: { req: { query: (name: string) => string | undefined } }) {
  return {
    page: c.req.query("page"),
    q: c.req.query("q"),
    status: c.req.query("status"),
    pcode: c.req.query("pcode"),
    brand: c.req.query("brand"),
    pin: c.req.query("pin"),
    source: c.req.query("source"),
    issue: c.req.query("issue"),
    sort: c.req.query("sort"),
    dir: c.req.query("dir"),
    group: c.req.query("group"),
    category: c.req.query("category"),
    type: c.req.query("type"),
    parish: c.req.query("parish"),
  };
}

export function parsePlaceListQuery(input: {
  page?: string | null;
  q?: string | null;
  status?: string | null;
  pcode?: string | null;
  brand?: string | null;
  pin?: string | null;
  source?: string | null;
  issue?: string | null;
  sort?: string | null;
  dir?: string | null;
  group?: string | null;
  category?: string | null;
  type?: string | null;
  parish?: string | null;
}): { ok: true; value: StationListQuery & { group: string; category: string; type: string; parish: string } } | { ok: false; error: string } {
  const parsed = parseStationListQuery({ ...input, sort: input.sort === "type" ? "name" : input.sort === "updated" ? "updated_at" : input.sort });
  if (!parsed.ok && input.sort && !PLACE_SORTS.has(input.sort === "type" ? "place_type" : input.sort === "updated" ? "updated_at" : input.sort)) {
    return parsed;
  }
  const pcode = String(input.pcode || "").trim();
  if (pcode && !PCODE.test(pcode)) return { ok: false, error: "Parish code must look like JM01" };
  const brand = String(input.brand || "").trim();
  if (brand && brand !== "none" && !UUID.test(brand)) return { ok: false, error: "Brand must be a UUID or none" };
  const pin = String(input.pin || "").trim();
  if (pin && pin !== "checked" && !PINS.has(pin)) return { ok: false, error: "Unknown pin state" };
  const source = String(input.source || "").trim();
  if (source && !SOURCES.has(source)) return { ok: false, error: "Unknown source" };
  const issue = String(input.issue || "").trim();
  if (issue && !PLACE_ISSUES.has(issue) && !ISSUES.has(issue)) return { ok: false, error: "Unknown issue" };
  const rawSort = String(input.sort || "name").trim() || "name";
  const sort = rawSort === "type" ? "place_type" : rawSort === "updated" ? "updated_at" : rawSort;
  if (!PLACE_SORTS.has(sort)) return { ok: false, error: "Unknown sort" };
  const dirRaw = String(input.dir || "").trim();
  const dir = dirRaw === "asc" || dirRaw === "desc" ? dirRaw : "asc";
  return {
    ok: true,
    value: {
      page: Math.max(1, Number(input.page || 1) || 1),
      q: String(input.q || "").trim(),
      status: String(input.status || "").trim(),
      pcode,
      brand,
      pin,
      source,
      issue,
      sort,
      dir,
      group: String(input.group || "").trim(),
      category: String(input.category || "").trim(),
      type: String(input.type || "").trim(),
      parish: String(input.parish || "").trim(),
    },
  };
}

type PlaceListFilters = StationListQuery & { group: string; category: string; type: string; parish: string };

async function loadPlaceRegister(sb: SupabaseClient, filters: PlaceListFilters, allRows: boolean) {
  const db = places(sb);
  let query = db.from("place_list_row").select("*", { count: "exact" });
  if (filters.type) query = query.eq("place_type", filters.type);
  if (filters.category) query = query.eq("category_code", filters.category);
  if (filters.group) query = query.eq("group_code", filters.group);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.pcode) query = query.eq("pcode1", filters.pcode);
  if (filters.parish) query = query.ilike("parish_name", filters.parish);
  if (filters.brand === "none") query = query.is("brand_id", null);
  else if (filters.brand) query = query.eq("brand_id", filters.brand);
  if (filters.pin === "checked") query = query.eq("pin_state", "confirmed");
  else if (filters.pin === "unchecked") query = query.eq("pin_unchecked", true);
  else if (filters.pin) query = query.eq("pin_state", filters.pin);
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.issue === "attention") query = query.or(ATTENTION);
  if (filters.issue === "hidden") query = query.eq("hidden", true);
  if (filters.issue === "pin_unchecked") query = query.eq("pin_unchecked", true);
  if (filters.issue === "verified_pin_unchecked") query = query.eq("verified_pin_unchecked", true);
  if (filters.issue === "no_brand") query = query.eq("no_brand", true);
  if (filters.issue === "area_parish_only") query = query.eq("area_parish_only", true);
  if (filters.issue === "no_phone") query = query.eq("no_phone", true);
  if (filters.issue === "parish_mismatch") query = query.eq("parish_text_mismatch", true);
  if (filters.issue === "outside_jamaica") query = query.eq("outside_jamaica", true);
  if (filters.q) {
    const { data: aliasHits } = await db.from("place_alias").select("place_id").ilike("normalized_value", `%${filters.q.toLowerCase()}%`).limit(50);
    const ids = (aliasHits || []).map((row) => row.place_id).filter(Boolean);
    // Quoted, so a comma or bracket in a name is searched for and never read as part of the query.
    const like = `"%${filters.q.replace(/["\\]/g, "")}%"`;
    const parts = ["name", "address", "plus_code", "brand_name", "parish_name", "phone"].map((column) => `${column}.ilike.${like}`);
    if (ids.length) parts.push(`id.in.(${ids.join(",")})`);
    query = query.or(parts.join(","));
  }
  const ascending = filters.dir === "asc";
  let ordered = query.order(filters.sort, { ascending });
  if (filters.sort !== "name") ordered = ordered.order("name", { ascending: true });
  const listed = allRows ? await ordered.range(0, 4999) : await ordered.range((filters.page - 1) * PAGE, filters.page * PAGE - 1);
  if (listed.error) throw listed.error;
  const summaryQuery = await db.from("place_list_row").select("place_type,type_label,status,pin_unchecked,hidden,no_brand,no_phone,parish_text_mismatch,outside_jamaica");
  if (summaryQuery.error) throw summaryQuery.error;
  const summaryRows = (summaryQuery.data || []) as Array<Record<string, unknown>>;
  let verified = 0;
  let pending = 0;
  let onPlug = 0;
  let unchecked = 0;
  let needAttention = 0;
  const types = new Map<string, { type: string; label: string; count: number }>();
  for (const row of summaryRows) {
    const type = types.get(String(row.place_type)) || { type: String(row.place_type), label: String(row.type_label || row.place_type), count: 0 };
    type.count += 1;
    types.set(type.type, type);
    if (row.status === "verified") verified += 1;
    if (row.status === "pending") pending += 1;
    if (row.status === "verified" && !row.hidden) onPlug += 1;
    if (row.pin_unchecked) unchecked += 1;
    if (row.hidden || row.no_brand || row.no_phone || row.parish_text_mismatch || row.outside_jamaica) needAttention += 1;
  }
  return {
    rows: listed.data || [],
    total: listed.count || 0,
    page: filters.page,
    summary: {
      total: summaryRows.length,
      verified,
      pending,
      pinsChecked: summaryRows.length - unchecked,
      unchecked,
      onPlug,
      needAttention,
      byType: [...types.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    },
  };
}

async function placeSnapshot(sb: SupabaseClient, id: string) {
  const db = places(sb);
  const place = await db.from("place").select("id,name,place_type").eq("id", id).maybeSingle();
  if (place.error) throw place.error;
  if (!place.data) throw new Error("Place not found");
  const facilities = await db.from("place_facility").select("facility_type,label,attributes").eq("place_id", id);
  if (facilities.error) throw facilities.error;
  return {
    name: place.data.name,
    place_type: place.data.place_type,
    facilities: (facilities.data || []) as Array<{ facility_type: string; label: string | null; attributes: Record<string, unknown> }>,
  };
}

async function assertBulkType(sb: SupabaseClient, ids: string[], nextType: string) {
  const db = places(sb);
  const next = await db.from("place_type").select("slug,match_profile").eq("slug", nextType).maybeSingle();
  if (next.error) throw next.error;
  if (!next.data) throw new Error(`Unknown place type ${nextType}`);
  const rows = await db.from("place").select("id,place_type").in("id", ids);
  if (rows.error) throw rows.error;
  const slugs = [...new Set((rows.data || []).map((row) => String(row.place_type || "")).filter(Boolean))];
  const types = slugs.length
    ? await db.from("place_type").select("slug,match_profile").in("slug", slugs)
    : { data: [], error: null };
  if (types.error) throw types.error;
  const profile = new Map((types.data || []).map((row) => [row.slug, row.match_profile]));
  for (const row of rows.data || []) {
    const conflict = matchProfileConflict(String(profile.get(row.place_type) || ""), String(next.data.match_profile || ""));
    if (conflict) {
      const err = new Error(conflict) as Error & { status: number };
      err.status = 409;
      throw err;
    }
  }
}

async function refreshPlace(sb: SupabaseClient, id: string) {
  const { error } = await places(sb).rpc("refresh_public_place", { p_place_id: id });
  if (error) throw error;
}

/** A list is only somewhere to look, so a rough pin or none is fine. A wrong one is still said. */
async function checkImportRows(sb: SupabaseClient, rows: Array<Record<string, unknown>>) {
  const db = places(sb);
  const [types, brands] = await Promise.all([db.from("place_type").select("slug,label").eq("active", true), db.from("brand").select("id,slug,name,aliases").eq("active", true)]);
  if (types.error) throw types.error;
  if (brands.error) throw brands.error;
  const word = (value: unknown) => String(value ?? "").trim().toLowerCase();
  const kinds = new Map((types.data || []).flatMap((row) => [[word(row.slug), row.slug], [word(row.label), row.slug]] as [string, string][]));
  const makers = new Map((brands.data || []).flatMap((row) => [row.slug, row.name, ...(row.aliases || [])].map((name) => [word(name), row.id] as [string, string])));
  const seen = new Set<string>();
  return await Promise.all(rows.map(async (row, index) => {
    const errors: string[] = [];
    const typed = String(row.placeType || row.place_type || "").trim();
    const placeType = kinds.get(word(typed)) || "";
    if (!placeType) errors.push(typed ? `Unknown place type ${typed}` : "Place type is required");
    const name = String(row.name || "").trim(), address = String(row.address || "").trim(), brand = String(row.brand || "").trim();
    if (!name && !address && !brand) errors.push("Needs a name or an address");
    const brandId = brand ? makers.get(word(brand)) || null : null;
    if (brand && !brandId) errors.push(`${brand} isn't in Brands yet`);
    const pinned = String(row.lat ?? "").trim() !== "" || String(row.lng ?? "").trim() !== "";
    const lat = pinned ? Number(row.lat) : null, lng = pinned ? Number(row.lng) : null;
    if (pinned && !(Math.abs(lat!) <= 90 && Math.abs(lng!) <= 180 && String(row.lat ?? "").trim() !== "" && String(row.lng ?? "").trim() !== "")) errors.push("Check the pin");
    const ref = String(row.ref || "").trim() || null;
    const key = ref || [placeType, brandId, word(name), word(address), lat?.toFixed(4), lng?.toFixed(4)].join("|");
    const twice = !errors.length && seen.has(key);
    seen.add(key);
    return { row: index + 1, name: name || address || brand, placeType: placeType || typed, brandId, ref, lat: errors.length ? null : lat, lng: errors.length ? null : lng, address: address || null, parish: address || null, duplicates: twice ? [{ name }] : [], errors };
  }));
}

async function loadGasStations(sb: SupabaseClient, filters: StationListQuery) {
  const db = places(sb);
  let query = db.from("station_list_row").select("*", { count: "exact" });
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.pcode) query = query.eq("pcode1", filters.pcode);
  if (filters.brand === "none") query = query.is("brand_id", null);
  else if (filters.brand) query = query.eq("brand_id", filters.brand);
  if (filters.pin) query = query.eq("pin_state", filters.pin);
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.issue === "duplicate") query = query.eq("possible_duplicate", true);
  if (filters.issue === "no_brand") query = query.eq("no_brand", true);
  if (filters.issue === "parish_mismatch") query = query.eq("parish_text_mismatch", true);
  if (filters.issue === "pin_unchecked") query = query.eq("pin_unchecked", true);
  if (filters.issue === "company_name") query = query.eq("company_style_name", true);
  if (filters.issue === "not_verified") query = query.eq("not_verified", true);
  if (filters.issue === "needs_fixing") query = query.or(NEEDS_FIXING);
  if (filters.issue === "live_price") query = query.not("price_e10_87", "is", null);
  if (filters.q) {
    const { data: aliasHits } = await db.from("place_alias").select("place_id").ilike("normalized_value", `%${filters.q.toLowerCase()}%`).limit(50);
    const ids = (aliasHits || []).map((row) => row.place_id).filter(Boolean);
    const parts = [
      `name.ilike.%${filters.q}%`,
      `address.ilike.%${filters.q}%`,
      `plus_code.ilike.%${filters.q}%`,
      `brand_name.ilike.%${filters.q}%`,
      `parish_name.ilike.%${filters.q}%`,
    ];
    if (ids.length) parts.push(`id.in.(${ids.join(",")})`);
    query = query.or(parts.join(","));
  }
  const from = (filters.page - 1) * PAGE;
  const ascending = filters.dir === "asc";
  let ordered = query.order(filters.sort, { ascending });
  if (filters.sort !== "name") ordered = ordered.order("name", { ascending: true });
  const listed = await ordered.range(from, from + PAGE - 1);
  if (listed.error) throw listed.error;
  const summaryQuery = await db.from("station_list_row").select("status,brand_id,brand_name,price_e10_87,parish_text_mismatch,pin_state,company_style_name,possible_duplicate,possible_duplicate_ids,pcode1,parish_name");
  if (summaryQuery.error) throw summaryQuery.error;
  const fills = await sb.rpc("fleet_station_fill_summary");
  const fillById = new Map<string, { fill_count: number; last_fill_at: string | null }>();
  if (!fills.error) {
    for (const row of (fills.data || []) as Array<{ station_id?: string; fill_count?: number; last_fill_at?: string | null }>) {
      if (row.station_id) fillById.set(row.station_id, { fill_count: Number(row.fill_count || 0), last_fill_at: row.last_fill_at || null });
    }
  }
  // Each listed station's open Station check and how many fills and reports wait in it (plan §5.2).
  const listedIds = ((listed.data || []) as Array<{ id: string }>).map((r) => String(r.id));
  const checkByPlace = new Map<string, { id: string; waiting: number }>();
  if (listedIds.length) {
    const open = await db.from("station_check").select("id, place_id").eq("status", "open").in("place_id", listedIds);
    const checks = (open.data || []) as Array<{ id: string; place_id: string }>;
    if (checks.length) {
      const items = await db.from("station_check_item").select("check_id").in("check_id", checks.map((x) => x.id)).is("released_at", null).is("withdrawn_at", null);
      const waiting = new Map<string, number>();
      for (const it of (items.data || []) as Array<{ check_id: string }>) waiting.set(it.check_id, (waiting.get(it.check_id) || 0) + 1);
      for (const ch of checks) checkByPlace.set(ch.place_id, { id: ch.id, waiting: waiting.get(ch.id) || 0 });
    }
  }
  const rows = ((listed.data || []) as Array<Record<string, unknown>>).map((row) => {
    const fill = fillById.get(String(row.id));
    return { ...row, fill_count: fill?.fill_count ?? 0, last_fill_at: fill?.last_fill_at ?? null, open_check: checkByPlace.get(String(row.id)) ?? null };
  });
  const rolled = summarizeStationFlags((summaryQuery.data || []) as FlagRow[]);
  // Every active brand (not only the ones in use), so pickers offer "Independent" too (plan §5.4, R6.3).
  const allBrands = await db.from("brand").select("id, name").eq("active", true).order("name");
  if (!allBrands.error && allBrands.data?.length) rolled.brands = allBrands.data as { id: string; name: string }[];
  return { rows, total: listed.count || 0, page: filters.page, ...rolled };
}
