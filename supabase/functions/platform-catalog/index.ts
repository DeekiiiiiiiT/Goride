import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { cors } from "https://deno.land/x/hono@v4.3.11/middleware.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { PRIVATE_LIST_CACHE, STABLE_GET_CACHE } from "../_shared/cacheControl.ts";
import { registerGeoRoutes } from "./geoRoutes.ts";
import { assertRateLimit } from "../_shared/rateLimit.ts";
import { clientIp } from "../_shared/clientIp.ts";
import { bodyLimit, JSON_MOST } from "../_shared/bodyLimit.ts";
import { publicError } from "../_shared/publicError.ts";
import { consumerStamp } from "./consumerStamp.ts";
import { requirePlatformAdmin } from "../_shared/platformAdmin.ts";
import { registerCategoryRoutes } from "./categoryRoutes.ts";
import { registerStockRoutes } from "./stockRoutes.ts";
import { registerMechanicsRoutes } from "./mechanicsRoutes.ts";
import { registerUsedRoutes } from "./usedRoutes.ts";
import { registerCountryRoutes } from "./countryRoutes.ts";
import { registerNearbyRoutes } from "./nearbyRoutes.ts";
import { registerMasterRoutes, registerTollRateRoutes } from "./masterRoutes.ts";
import { registerPartSourcingRoutes } from "../_fleet-server/part_sourcing_routes.ts";
import { registerPendingVehicleCatalogRoutes } from "../_fleet-server/pending_vehicle_catalog_routes.ts";
import { registerPendingPartsCatalogRoutes } from "../_fleet-server/pending_parts_catalog_routes.ts";
import { registerCatalogResearchRoutes } from "../_fleet-server/catalog_research_routes.ts";
import { registerPlugWaitingRoutes } from "../_fleet-server/plug_waiting_routes.ts";
import { registerCarJobRoutes } from "../_fleet-server/car_job_routes.ts";
import { registerFleetWaitingRoutes } from "../_fleet-server/fleet_car_answers.ts";
import { afterFleetCarMatch, readFleetCar, saveFleetCarMatch } from "../_fleet-server/pending_catalog_link.ts";
import { pushToPlug } from "../_shared/plugPush.ts";
import { tellCarsReady } from "../explorer/car_ready.ts";
import { isR2ExplorerPhotosEnabled, signExplorerPhotoUrl } from "../explorer/explorer_photo_storage.ts";
import { deleteFreshFiles } from "../_shared/filesToDelete.ts";
import { tellPlugUser } from "../explorer/tell_plug.ts";
import { registerResearchEngineRoutes } from "../_fleet-server/research_engine_routes.ts";
import { productionPictureDeps, registerResearchSavedPageRoutes } from "../_fleet-server/research_saved_page_routes.ts";
import { registerSavedPagePartTypeRoutes } from "../_fleet-server/saved_page_part_type_routes.ts";
import { registerSavedPagePartNamesRoutes } from "../_fleet-server/saved_page_part_names_routes.ts";
import { registerSavedPageRowAnswerRoutes } from "../_fleet-server/saved_page_row_answer_routes.ts";
import { readSortWithGemini } from "../_fleet-server/saved_page_sort_ai.ts";
import { registerPartPictureInternalRoutes } from "../_fleet-server/part_picture_routes.ts";
import { registerPartPictureAdminRoutes } from "../_fleet-server/part_picture_admin_routes.ts";
import { registerPartDrawingRoutes } from "../_fleet-server/part_drawing_routes.ts";
import { registerCatalogueSectionRoutes } from "../_fleet-server/catalogue_section_routes.ts";
import { withPrivacyGuard } from "../_fleet-server/research_privacy.ts";
import { registerVehicleLedgerRoutes } from "../_fleet-server/vehicle_ledger_routes.ts";
import { registerVehicleQualityRoutes } from "../_fleet-server/vehicle_quality_routes.ts";
import { registerVehicleCatalogWriteRoutes } from "../_fleet-server/vehicle_catalog_write_routes.ts";
import { withErrorReports } from "../_shared/reportServerError.ts";

const app = new Hono().basePath("/platform-catalog");

app.use("*", cors());

// Staff pages upload maps and manuals; each of those routes checks who it is first and has its own limit.
app.use("*", bodyLimit((path) => (/\/(admin|geo|internal)\//.test(path) ? null : JSON_MOST)));

const CATALOG_APPS = new Set(["plug", "fleet", "driver", "rides", "rush", "haul", "enterprise"]);

const stampConsumer = consumerStamp(async (app, now, before) => {
  const { error } = await admin()
    .from("fleet_catalog_consumers")
    .update({ last_sync_at: now, last_error: null })
    .eq("app_key", app)
    .or(`last_sync_at.is.null,last_sync_at.lt.${before},last_error.not.is.null`);
  if (error) throw new Error(error.message);
});

app.use("*", async (c, next) => {
  if (c.req.method !== "GET" || c.req.path.includes("/admin/")) return next();
  const limited = await assertRateLimit(c, `catalog:${clientIp(c.req.raw.headers)}`, { max: 120, windowMs: 60_000 });
  if (limited) return limited;
  await next();
  const status = c.res?.status ?? 200;
  if (status >= 400) return;
  const appKey = (c.req.header("x-roam-app") || "").trim().toLowerCase();
  if (!CATALOG_APPS.has(appKey)) return;
  await stampConsumer(appKey);
});

function admin() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase is not configured");
  return createClient(url, key);
}

function fail(err: unknown, fallback: string) {
  const { body } = publicError("platform-catalog", err, fallback);
  return Response.json(body, { status: 500 });
}

/** Places change when a store turns its shop off, which must show within a minute: no old answer while a new one loads. */
function cachedMinute(body: unknown) {
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=30" } });
}

function cached(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": STABLE_GET_CACHE,
    },
  });
}

app.get("/health", () => cached({ service: "platform-catalog", status: "ok" }));

const PRIVATE_FIELDS = new Set([
  "organization_id",
  "organizationId",
  "orgId",
  "org_id",
  "customer_id",
  "customerId",
  "customer_name",
  "customerName",
  "payload_json",
]);

function publicStation(row: {
  id: string;
  name: string | null;
  payload_json: unknown;
  parish?: string | null;
  phone?: string | null;
  website?: string | null;
  amenities?: string[] | null;
  lat?: number | null;
  lng?: number | null;
  brand?: string | null;
  address?: string | null;
  pcode?: string | null;
}) {
  const payload = publicValue(row.payload_json || {}) as Record<string, unknown>;
  const location = payload.location && typeof payload.location === "object"
    ? payload.location as { lat?: unknown; lng?: unknown }
    : null;
  const contact = payload.contactInfo && typeof payload.contactInfo === "object" && !Array.isArray(payload.contactInfo)
    ? { ...(payload.contactInfo as Record<string, unknown>) }
    : {};
  if (row.phone) contact.phone = row.phone;
  if (row.website) contact.website = row.website;
  return {
    ...payload,
    id: row.id,
    name: row.name ?? payload.name ?? null,
    brand: row.brand ?? payload.brand ?? null,
    address: row.address ?? payload.address ?? null,
    pcode: row.pcode ?? payload.pcode ?? null,
    parish: row.parish || payload.parish || null,
    lat: row.lat ?? payload.lat ?? location?.lat ?? null,
    lng: row.lng ?? payload.lng ?? location?.lng ?? null,
    location,
    contactInfo: Object.keys(contact).length ? contact : payload.contactInfo ?? null,
    amenities: row.amenities?.length ? row.amenities : payload.amenities ?? null,
    prices: payload.prices ?? null,
    price_updated_at: payload.priceUpdatedAt ?? payload.price_updated_at ?? null,
    capabilities: payload.capabilities ?? null,
  };
}

function publicValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => publicValue(item));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_FIELDS.has(key)) continue;
    out[key] = publicValue(item);
  }
  return out;
}

async function overlayPrices<T extends { id?: string; prices?: unknown; price_updated_at?: unknown }>(
  sb: ReturnType<typeof admin>,
  stations: T[],
): Promise<T[]> {
  const ids = stations.map((row) => String(row.id || "")).filter(Boolean);
  if (!ids.length) return stations;
  const { data, error } = await sb.schema("places").from("public_place").select("id, prices, price_updated_at").in("id", ids);
  if (error || !data) return stations;
  const byId = new Map(data.map((row) => [String(row.id), row]));
  return stations.map((station) => {
    const card = byId.get(String(station.id));
    const prices = card?.prices;
    if (!prices || typeof prices !== "object" || Array.isArray(prices) || Object.keys(prices as object).length === 0) {
      return station;
    }
    return { ...station, prices, price_updated_at: card.price_updated_at || station.price_updated_at };
  });
}

// JAA's published prices, only where one is filling a gap now (places.jaa_price_state decides). Never mixed into
// `prices`: older copies of Plug would show them as our own. If this fails, stations load without them.
async function addJaaPrices<T extends { id?: string }>(
  sb: ReturnType<typeof admin>,
  stations: T[],
): Promise<(T & { jaa_prices: unknown })[]> {
  const ids = stations.map((row) => String(row.id || "")).filter(Boolean);
  let gaps: Record<string, unknown> = {};
  if (ids.length) {
    try {
      const { data, error } = await sb.schema("places").rpc("jaa_gap_prices", { p_place_ids: ids });
      if (error) console.error("jaa prices", error.message);
      else gaps = (data ?? {}) as Record<string, unknown>;
    } catch (err) {
      console.error("jaa prices", err instanceof Error ? err.message : err);
    }
  }
  return stations.map((station) => ({ ...station, jaa_prices: gaps[String(station.id)] ?? {} }));
}

async function listStations(c: { req: { query: (name: string) => string | undefined } }) {
  try {
    const sb = admin();
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 100) || 100, 1), 500);
    const offset = Math.max(Number(c.req.query("offset") ?? 0) || 0, 0);
    const { data, error } = await sb
      .from("fleet_stations")
      .select("id,name,brand,address,pcode,parish,phone,website,amenities,lat,lng,payload_json")
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const stations = await addJaaPrices(sb, await overlayPrices(sb, (data || []).map((row) => publicStation(row))));
    return cached({ stations, limit, offset });
  } catch (err) {
    return fail(err, "Could not load stations");
  }
}

app.get("/stations", listStations);
// Plug reads /v1/stations. This alias has to ship with the function or the map comes back empty.
app.get("/v1/stations", listStations);

app.get("/stations/:id", async (c) => {
  try {
    const sb = admin();
    const { data, error } = await sb.from("fleet_stations").select("id,name,brand,address,pcode,parish,phone,website,amenities,lat,lng,payload_json").eq("id", c.req.param("id")).maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ error: "Station not found" }, { status: 404 });
    const [station] = await addJaaPrices(sb, await overlayPrices(sb, [publicStation(data)]));
    return cached({ station });
  } catch (err) {
    return fail(err, "Could not load station");
  }
});

app.get("/places", async (c) => {
  try {
    const sb = admin();
    let query = sb.schema("places").from("public_place").select("id,name,brand,kind,lat,lng,pcode,details,place_type").neq("place_type", "gas_station");
    const kind = c.req.query("kind");
    const pcode = c.req.query("pcode");
    if (kind) query = query.eq("kind", kind);
    const category = c.req.query("category");
    if (category) query = query.eq("category_code", category);
    if (pcode) query = query.eq("pcode", pcode);
    const { data, error } = await query;
    if (error) throw error;
    return cachedMinute({ places: data || [] });
  } catch (err) {
    return fail(err, "Could not load places");
  }
});

app.get("/places/taxonomy", async (c) => {
  try {
    const sb = admin();
    const { data, error } = await sb.schema("places").rpc("taxonomy");
    if (error) throw error;
    return cached(data || {});
  } catch (err) {
    return fail(err, "Could not load categories");
  }
});

app.get("/places/search", async (c) => {
  try {
    const sb = admin();
    const facility = String(c.req.query("facility") || "").trim();
    const lat = Number(c.req.query("lat"));
    const lng = Number(c.req.query("lng"));
    if (!facility || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return Response.json({ error: "A facility and a pin are required" }, { status: 400 });
    }
    const { data, error } = await sb.schema("places").rpc("search_facility", {
      p_facility_type: facility,
      p_lat: lat,
      p_lng: lng,
      p_radius_m: Number(c.req.query("radius") || 8000),
    });
    if (error) throw error;
    return cached({ results: data || [] });
  } catch (err) {
    return fail(err, "Could not search facilities");
  }
});

app.get("/places/:id", async (c) => {
  try {
    const sb = admin();
    // Joined with another place since: the one that was kept.
    const live = await sb.schema("places").rpc("live_id", { p_id: c.req.param("id") });
    if (live.error) throw live.error;
    const { data, error } = await sb.schema("places").from("public_place")
      .select("id,name,brand,kind,lat,lng,pcode,details,address,place_type,group_code,category_code,facilities,facility_types,plus_code")
      .eq("id", live.data).maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ error: "Place not found" }, { status: 404 });
    return cachedMinute({ place: data });
  } catch (err) {
    return fail(err, "Could not load place");
  }
});

app.get("/geo/parishes", async (c) => {
  try {
    const sb = admin();
    let query = sb.schema("geo").from("boundaries").select("pcode,name,admin_level,parent_pcode").eq("status", "active").order("name");
    const level = c.req.query("level");
    if (level) query = query.eq("admin_level", Number(level));
    const parent = c.req.query("parent");
    if (parent) query = query.eq("parent_pcode", parent);
    const { data, error } = await query;
    if (error) throw error;
    return cached({ areas: data || [] });
  } catch (err) {
    return fail(err, "Could not load parishes");
  }
});

app.get("/tolls", async (c) => {
  try {
    const sb = admin();
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 100) || 100, 1), 500);
    const offset = Math.max(Number(c.req.query("offset") ?? 0) || 0, 0);
    const { data, error } = await sb.schema("places").from("place")
      .select("id,name,parish,attributes,legacy_payload")
      .eq("place_type", "toll_plaza")
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const plazas = (data || []).map((row) => {
      const attrs = (row.attributes || {}) as Record<string, unknown>;
      const legacy = (row.legacy_payload || {}) as Record<string, unknown>;
      const payload = publicValue({ ...legacy, ...attrs }) as Record<string, unknown>;
      return {
        ...payload,
        id: row.id,
        name: row.name,
        highway: attrs.highway || legacy.highway || payload.highway || null,
        direction: attrs.direction || legacy.direction || payload.direction || null,
        parish: row.parish || payload.parish || null,
        prices: payload.prices || payload.rates || null,
      };
    });
    return cached({ plazas, limit, offset });
  } catch (err) {
    return fail(err, "Could not load tolls");
  }
});

app.get("/schedules", async (c) => {
  try {
    const variant = c.req.query("variant");
    if (!variant) return Response.json({ error: "Choose a vehicle first" }, { status: 400 });
    const sb = admin();
    const { data, error } = await sb.rpc("schedule_for_variant", {
      p_catalog_id: variant,
      p_vehicle_year: c.req.query("year") ? Number(c.req.query("year")) : null,
    });
    if (error) throw error;
    const rows = (data || []) as { template_scope?: string }[];
    const general = rows.length === 0 || rows.every((row) => row.template_scope === "global");
    return cached({ tasks: rows, generalSchedule: general });
  } catch (err) {
    return fail(err, "Could not load schedule");
  }
});

app.get("/parts", async (c) => {
  try {
    const variant = c.req.query("variant");
    if (!variant) return Response.json({ error: "Choose a vehicle first" }, { status: 400 });
    const sb = admin();
    const { data, error } = await sb.rpc("parts_for_vehicle", {
      p_catalog_id: variant,
      p_component_id: null,
      p_vehicle_year: c.req.query("year") ? Number(c.req.query("year")) : null,
    });
    if (error) throw error;
    // On the car's list, but not proved for this car yet: it says to ask, never that it fits.
    const { data: proved, error: provedError } = await sb.schema("partners").rpc("plug_sure_parts", { p_car: variant, p_year: c.req.query("year") ? Number(c.req.query("year")) : null, p_label: c.req.query("label") === "1" });
    if (provedError) throw provedError;
    const sure = new Set((proved || []) as string[]);
    const rows = ((data || []) as { category_id?: string | null; part_id: string; match_status?: string | null }[]).map((row) => (row.match_status === "live" && !sure.has(row.part_id) ? { ...row, match_status: "needs_checking" } : row));
    // Which area of the car each part is in: brakes, filters and so on. A failed look only loses the word.
    const ids = [...new Set(rows.map((row) => row.category_id).filter(Boolean))];
    const areas = ids.length ? await sb.from("part_category").select("id,slug").in("id", ids) : { data: [] };
    const slug = new Map(((areas.data || []) as { id: string; slug: string }[]).map((row) => [row.id, row.slug]));
    const parts = rows.map((row) => ({ ...row, category: slug.get(row.category_id || "") ?? null }));
    return cached({ parts, comingSoon: parts.length === 0 });
  } catch (err) {
    return fail(err, "Could not load parts");
  }
});

const CATALOG_COLUMNS = "id,make,model,trim_series,catalog_trim,chassis_code,engine_code,production_start_year,production_end_year";

app.get("/vehicle-catalog", async (c) => {
  try {
    const sb = admin();
    const id = (c.req.query("id") || "").trim();
    if (id) {
      const { data, error } = await sb.from("vehicle_catalog").select(CATALOG_COLUMNS).eq("id", id).maybeSingle();
      if (error) throw error;
      return cached({ vehicles: data ? [data] : [] });
    }
    const q = (c.req.query("q") || "").replace(/[^a-zA-Z0-9 ]/g, "").trim();
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 40) || 40, 1), 500);
    const offset = Math.max(Number(c.req.query("offset") ?? 0) || 0, 0);
    let query = sb.from("vehicle_catalog_live").select(CATALOG_COLUMNS).order("make").range(offset, offset + limit - 1);
    if (q) query = query.or(`make.ilike.%${q}%,model.ilike.%${q}%`);
    const { data, error } = await query;
    if (error) throw error;
    return cached({ vehicles: data || [], limit, offset });
  } catch (err) {
    return fail(err, "Could not load catalog");
  }
});

// Which shops have a part. The answers have their own limit and are kept for a shorter time.
registerStockRoutes(app, {
  // deno-lint-ignore no-explicit-any
  rpc: (fn, args) => (admin() as any).schema("partners").rpc(fn, args),
  salt: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
});
registerMechanicsRoutes(app, {
  // deno-lint-ignore no-explicit-any
  rpc: (fn, args) => (admin() as any).schema("partners").rpc(fn, args),
  salt: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
});
registerUsedRoutes(app, {
  // deno-lint-ignore no-explicit-any
  limit: (fn, args) => (admin() as any).schema("partners").rpc(fn, args),
  // deno-lint-ignore no-explicit-any
  count: (fn, args) => (admin() as any).schema("explorer").rpc(fn, args),
  salt: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
});
registerCountryRoutes(app, admin);
registerNearbyRoutes(app, {
  // deno-lint-ignore no-explicit-any
  rpc: (schema, fn, args) => (admin() as any).schema(schema).rpc(fn, args),
  jaa: async (rows) => {
    const priced = new Map((await addJaaPrices(admin(), rows.filter((row) => row.type === "gas_station"))).map((row) => [row.id, row.jaa_prices]));
    return rows.map((row) => priced.has(row.id) ? { ...row, jaa_prices: priced.get(row.id) } : row);
  },
  salt: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
});
registerGeoRoutes(app);
registerMasterRoutes(app);
registerTollRateRoutes(app);
registerCategoryRoutes(app);
try {
  const writer = admin();
  registerPartSourcingRoutes(app, writer);
  // RE-23: research + pending routes never return who asked, when, or what they typed.
  registerPendingVehicleCatalogRoutes(withPrivacyGuard(app), writer);
  registerPendingPartsCatalogRoutes(withPrivacyGuard(app, ["notes"]), writer);
  registerCatalogResearchRoutes(withPrivacyGuard(app), writer);
  registerResearchEngineRoutes(withPrivacyGuard(app), writer);
  registerPlugWaitingRoutes(withPrivacyGuard(app), writer, (sb) => tellCarsReady(sb, tellPlugUser(pushToPlug)), { on: () => isR2ExplorerPhotosEnabled(), link: (path) => signExplorerPhotoUrl(path), tidy: (sb) => deleteFreshFiles(sb) });
  // Pending catalog: one job per car.
  registerCarJobRoutes(withPrivacyGuard(app), writer);
  registerFleetWaitingRoutes(withPrivacyGuard(app), writer, { read: readFleetCar, save: saveFleetCarMatch, after: (c, id, car, catalogId) => afterFleetCarMatch(writer, c, id, car, catalogId) });
  registerResearchSavedPageRoutes(withPrivacyGuard(app), writer, { sortAi: readSortWithGemini });
  // R5 / R6 / R11: add the part type a saved page suggested, dismiss a phrase, and the hidden list.
  registerSavedPagePartTypeRoutes(withPrivacyGuard(app), writer);
  // R4: the "Sorted by Roam" review list; track / don't track.
  registerSavedPagePartNamesRoutes(withPrivacyGuard(app), writer, { pictures: productionPictureDeps() });
  // Answers teach Roam: answer a question card, the "Learned from you" list, Undo.
  registerSavedPageRowAnswerRoutes(withPrivacyGuard(app), writer);
  // The part-picture worker's door: cron relay only, X-Fleet-Cron-Secret (see part_picture_routes.ts).
  registerPartPictureInternalRoutes(app, writer);
  // Dominion part pictures (§3.5): staff read; owner for the templates, the bulk remake and the settings.
  registerPartPictureAdminRoutes(app, writer);
  // Catalogue drawings on the Dominion part page: staff only, never sent to Fleet or Plug.
  registerPartDrawingRoutes(app, writer);
  // Parts by the maker's own catalogue sections: staff read, owner writes. Dominion only.
  registerCatalogueSectionRoutes(app, writer);
  // One list of cars with a manual, one set of counts, cars that are in twice. Dominion only.
  registerVehicleLedgerRoutes(app, writer);
  registerVehicleQualityRoutes(app, writer);
  registerVehicleCatalogWriteRoutes(app, writer);
} catch (err) {
  console.error("catalog master writes not mounted", err instanceof Error ? err.message : err);
}

app.get("/v1/changes", async (c) => {
  try {
    const since = c.req.query("since");
    let query = admin()
      .from("fleet_master_changes")
      .select("id,dataset,record_id,action,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (since) query = query.gt("created_at", since);
    const { data, error } = await query;
    if (error) throw error;
    return cached({ changes: data || [] });
  } catch (err) {
    return fail(err, "Could not load changes");
  }
});

app.get("/admin/changes", async (c) => {
  const auth = await requirePlatformAdmin(c);
  if (auth instanceof Response) return auth;
  try {
    const { data, error } = await admin()
      .from("fleet_master_changes")
      .select("id,dataset,record_id,action,actor,reason,created_at")
      .order("created_at", { ascending: false })
      .limit(12);
    if (error) throw error;
    return new Response(JSON.stringify({ changes: data || [] }), {
      headers: { "Content-Type": "application/json", "Cache-Control": PRIVATE_LIST_CACHE },
    });
  } catch (err) {
    return fail(err, "Could not load changes");
  }
});

app.get("/admin/consumers", async (c) => {
  const auth = await requirePlatformAdmin(c);
  if (auth instanceof Response) return auth;
  try {
    const { data, error } = await admin()
      .from("fleet_catalog_consumers")
      .select("app_key,name,site,admin_url,datasets,last_sync_at,last_error")
      .order("name");
    if (error) throw error;
    return cached({ consumers: data || [] });
  } catch (err) {
    return fail(err, "Could not load apps");
  }
});

app.get("/admin/quality", async (c) => {
  const auth = await requirePlatformAdmin(c);
  if (auth instanceof Response) return auth;
  try {
    const { data, error } = await admin()
      .from("fleet_dataset_quality")
      .select("dataset,score,failing,checked_at,note");
    if (error) throw error;
    return cached({ scores: data || [] });
  } catch (err) {
    return fail(err, "Could not load quality");
  }
});

app.all("/admin/*", async (c) => {
  const path = new URL(c.req.url).pathname;
  const moved = path.includes("/admin/part-")
    || path.includes("/admin/vehicle-catalog")
    || path.includes("/admin/catalog-gate");
  if (!moved) return c.json({ error: "Not found" }, 404);
  const url = new URL(c.req.url);
  const marker = "/platform-catalog/";
  const at = url.pathname.indexOf(marker);
  if (at < 0) return c.json({ error: "Not found" }, 404);
  url.pathname = `${url.pathname.slice(0, at)}/platform-catalog/make-server-37f42386/${url.pathname.slice(at + marker.length)}`;
  return app.fetch(new Request(url, c.req.raw));
});

app.all("/v1/*", async (c) => {
  const url = new URL(c.req.url);
  const marker = "/platform-catalog/v1/";
  const at = url.pathname.indexOf(marker);
  if (at < 0) return Response.json({ error: "Not found" }, { status: 404 });
  url.pathname = `${url.pathname.slice(0, at)}/platform-catalog/${url.pathname.slice(at + marker.length)}`;
  return app.fetch(new Request(url, c.req.raw));
});

Deno.serve(withErrorReports("platform-catalog", (req) => app.fetch(req)));
