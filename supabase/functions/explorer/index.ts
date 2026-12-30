import { Hono } from "npm:hono@4.3.11";
import { cors } from "npm:hono@4.3.11/cors";
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
import { assessFillPlausibility } from "../../../packages/fuel-core/src/fillPlausibility.ts";
import { dataUrlFromFile } from "../_shared/odometerVision.ts";
import {
  contributorLevel,
  hashExplorerUser,
  fillCare,
  mayJoinPlug,
  planPlugFill,
  placeTypeForKind,
  suggestReview,
  validatePlaceDraft,
  writesTouchFleetMoney,
  PLUG_FLAGS,
  sectionEnabled,
} from "../_shared/plugCore.ts";
import { priceStatusFor, resolvePlugGrade } from "../_shared/priceEngineMath.ts";
import { requirePlatformAdmin } from "../_shared/platformAdmin.ts";
import { registerPlaceAdmin, verifyPlace } from "./place_admin.ts";
import { registerLeads } from "./leads_admin.ts";
import { registerPlacesCoverage, registerPlacesReview } from "./places_review_admin.ts";
import { livePlaceId } from "./live_place.ts";
import { registerRoutesAdmin, Say } from "./routes_admin.ts";
import { registerTaAdmin } from "./ta_admin.ts";
import { registerBusAdmin } from "./bus_admin.ts";
import { registerCountriesAdmin } from "./countries_admin.ts";
import { photoFiles } from "../partners/photos.ts";
import { R2Client, r2ConfigFromEnv } from "../_shared/objectStorage/r2Client.ts";
import { publicMediaUrl } from "../_shared/objectStorage/index.ts";
import { sendMail } from "../partners/email.ts";
import { attachStationToolsRoutes } from "./station_tools_admin.ts";
import { dbRole, fuelCanFrom } from "./fuel_guard.ts";
import { nearbyFuelPlaces } from "../_fleet-server/fuel_places_near.ts";
import { plugFillStation, type PlugLastSpot } from "./plug_fill_station.ts";
import { cleanJpeg, readOpening, registerPlugThings } from "./plug_things.ts";
import { countryAt, NO_COUNTRY } from "../_shared/country.ts";
import { NOT_YOURS, ownVehicle, removeVehicle, splitVehicles } from "./garage_vehicle.ts";
import { isId, registerMyVehicle, type Tell, tellService } from "./my_vehicle.ts";
import { registerMyAccount } from "./my_account.ts";
import { registerHolds } from "./holds.ts";
import { refuseSuspended, suspendedWhy } from "./suspended.ts";
import { registerPlugAdmin } from "./plug_admin.ts";
import { refuseSwitchedOff } from "./switched_off.ts";
import { pushToPlug } from "../_shared/plugPush.ts";
import { registerPhones } from "./phones.ts";
import { plugReader } from "./vehicle_papers.ts";
import { registerPumpPhoto } from "./pump_photo.ts";
import { ProviderBlockedError } from "../_fleet-server/api_usage_logger.ts";
import { canReadOdometer, readOdometerPhoto } from "../_fleet-server/odometer_photo_read.ts";
import { blockedReply } from "../_fleet-server/ai_allowance.ts";
import { buildProductionDocumentReadDeps } from "../_fleet-server/vehicle_document_read_runtime.ts";
import { attachStationCheckRoutes } from "./station_checks_admin.ts";
import { fetchUserRoleNames } from "../_shared/rbacQuery.ts";
import { logAdminAction } from "../_shared/auditLog.ts";
import { signFileLink } from "../_shared/objectStorage/fileLink.ts";
import { registerPriceEngineAdmin } from "./price_engine_admin.ts";
import { registerGasCardProgramsAdmin } from "./gas_card_programs_admin.ts";
import { registerJaaAdmin } from "./jaa_admin.ts";
import { authorizeCronOrServiceRole } from "../_shared/authorizeCronOrServiceRole.ts";
import { isLocalSupabaseStack, serviceKey } from "../_shared/serviceKey.ts";
import { deleteOwnAccount } from "../_shared/accountDeletion.ts";
import {
  buildExplorerPhotoKey,
  EXPLORER_PHOTO_CONTENT_TYPE,
  isExplorerPhotoOnR2,
  isR2ExplorerPhotosEnabled,
  putExplorerPhoto,
  removeExplorerPhotos,
  signExplorerPhotoUrl,
} from "./explorer_photo_storage.ts";

const app = new Hono().basePath("/explorer");
app.use("*", cors());
app.use("*", refuseSuspended(admin));
app.use("*", refuseSwitchedOff((userId, flag) => allow(admin(), userId, flag)));
app.use("/jobs/*", async (c, next) => {
  await next();
  // How it went, for Roam Plug Admin's Health page. A refused call says nothing.
  if (c.res.status === 200 || c.res.status >= 500) await admin().schema("partners").rpc("job_note", { p_job: `plug-${c.req.path.split("/").pop()}`, p_ok: c.res.status === 200 });
});

function admin(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) throw new Error("Supabase is not configured");
  return createClient(url, key);
}

async function userFrom(c: { req: { header: (name: string) => string | undefined } }): Promise<User> {
  const header = c.req.header("Authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Sign in required");
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) throw new Error("Sign in required");
  return data.user;
}

function roleOf(user: User): string {
  const appMeta = user.app_metadata || {};
  const explicit = appMeta.role;
  if (typeof explicit === "string" && explicit.trim()) return explicit.trim();
  const roles = appMeta.roles;
  if (Array.isArray(roles)) {
    const first = roles.find((role) => typeof role === "string" && role.trim());
    if (typeof first === "string") return first.trim();
  }
  return "";
}

function userPepper(): string {
  const pepper = Deno.env.get("PLUG_USER_HASH_PEPPER")?.trim() || "";
  if (!pepper) throw new Error("PLUG_USER_HASH_PEPPER is not set");
  return pepper;
}

const PLUG_REFUSAL = "This account can't use Plug yet";

async function hasPlugMembership(userId: string): Promise<boolean> {
  const sb = admin();
  const { data, error } = await sb.schema("explorer").from("profile").select("user_id").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return Boolean(data?.user_id);
}

async function requireExplorer(c: { req: { header: (name: string) => string | undefined } }): Promise<User> {
  const user = await userFrom(c);
  const role = roleOf(user);
  if (role === "explorer_user" || role === "platform_owner") return user;
  if (await hasPlugMembership(user.id)) return user;
  throw new Error(PLUG_REFUSAL);
}

async function requireOwner(c: { req: { header: (name: string) => string | undefined } }): Promise<User> {
  const user = await userFrom(c);
  if (roleOf(user) !== "platform_owner") throw new Error("Only the owner can review places");
  return user;
}

async function ensureProfile(sb: SupabaseClient, user: User): Promise<string | null> {
  const meta = user.user_metadata || {};
  const googleName = typeof meta.full_name === "string" ? meta.full_name.trim() : typeof meta.name === "string" ? meta.name.trim() : "";
  const metaName = typeof meta.display_name === "string" ? meta.display_name.trim() : "";
  const seed = metaName || googleName || null;
  const { error: upsertError } = await sb.schema("explorer").from("profile").upsert({
    user_id: user.id,
    phone: user.phone || null,
    email: user.email || null,
  }, { onConflict: "user_id" });
  if (upsertError) throw upsertError;
  if (seed) {
    const { error: seedError } = await sb.schema("explorer").from("profile").update({ display_name: seed }).eq("user_id", user.id).is("display_name", null);
    if (seedError) throw seedError;
  }
  const { data, error } = await sb.schema("explorer").from("profile").select("display_name").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  const saved = typeof data?.display_name === "string" ? data.display_name.trim() : "";
  return saved || null;
}

async function allow(sb: SupabaseClient, userId: string, flag: string): Promise<boolean> {
  const { data: globalFlag, error } = await sb.from("platform_feature_flags").select("enabled").eq("name", flag).maybeSingle();
  if (error) throw error;
  if (globalFlag?.enabled) return true;
  const { data: row } = await sb.schema("explorer").from("flag_allowlist").select("user_id").eq("flag_name", flag).eq("user_id", userId).maybeSingle();
  return sectionEnabled(flag as typeof PLUG_FLAGS[number], Boolean(globalFlag?.enabled), Boolean(row));
}

type FillCare = { kmPerLitre: number | null; dueOn: string | null; status: string; pace: number | null };

async function careFor(sb: SupabaseClient, userId: string, vehicleId: string, litres: number | null): Promise<FillCare> {
  const [{ data: readings }, { data: services }] = await Promise.all([
    sb.schema("explorer").from("odometer_reading").select("reading, recorded_at").eq("user_id", userId).eq("vehicle_id", vehicleId).order("recorded_at"),
    sb.schema("explorer").from("service_log").select("done_on, odometer").eq("user_id", userId).eq("vehicle_id", vehicleId).order("done_on", { ascending: false }).limit(1),
  ]);
  const lastService = services?.[0] as { done_on?: string; odometer?: number | null } | undefined;
  return fillCare({
    readings: (readings || []).map((row: { reading: number; recorded_at: string }) => ({ at: row.recorded_at, km: Number(row.reading) })),
    litres,
    lastServiceOn: lastService?.done_on || null,
    lastServiceKm: lastService?.odometer == null ? null : Number(lastService.odometer),
    now: new Date().toISOString(),
  });
}

/** One alert, in the app and on the phone, unless the person turned that kind off. */
const notifyPlugUser: Tell = async (sb, userId, title, body, about) => {
  const wanted = `alert_${about.kind}`;
  const { data: who, error: whoError } = await sb.schema("explorer").from("profile").select(`${wanted},suspended_at`).eq("user_id", userId).maybeSingle();
  if (whoError) throw whoError;
  if (!who || (who as unknown as { suspended_at: string | null }).suspended_at) return;
  if ((!about.asked && (who as unknown as Record<string, boolean>)[wanted] === false)) return;
  const { error: keepError } = await sb.schema("explorer").from("notification").insert({ user_id: userId, title, body, kind: about.kind, link: about.link });
  if (keepError) throw keepError;
  await pushToPlug(sb, userId, { title, body, link: about.link });
};

async function hitLimit(sb: SupabaseClient, userId: string, action: string, max: number): Promise<boolean> {
  const windowStart = new Date();
  windowStart.setMinutes(0, 0, 0);
  const key = { user_id: userId, action, window_start: windowStart.toISOString() };
  const { data } = await sb.schema("explorer").from("write_window").select("hits").match(key).maybeSingle();
  const hits = Number(data?.hits || 0) + 1;
  if (hits > max) return false;
  await sb.schema("explorer").from("write_window").upsert({ ...key, hits });
  return true;
}

app.get("/places/taxonomy", async (c) => {
  try {
    const sb = admin();
    const { data, error } = await sb.schema("places").rpc("taxonomy");
    if (error) throw error;
    return c.json(data || {});
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load categories" }, 400);
  }
});

app.get("/health", (c) => c.json({ service: "explorer", status: "ok" }));

app.post("/join", async (c) => {
  try {
    const user = await userFrom(c);
    if (!mayJoinPlug(roleOf(user))) return c.json({ error: PLUG_REFUSAL }, 403);
    const sb = admin();
    const displayName = await ensureProfile(sb, user);
    return c.json({ ok: true, displayName, suspended: await suspendedWhy(sb, user.id) });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not open Roam Plug" }, 400);
  }
});

app.post("/odometer-scan", async (c) => {
  try {
    const user = await requireExplorer(c);
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return c.json({ error: "File upload required" }, 400);
    // Refuse before any paid read. A missing key must not count as a scan.
    if (file.size > 5 * 1024 * 1024) return c.json({ error: "That photo is too large. Type the reading." }, 413);
    if (!canReadOdometer()) return c.json({ error: "Odometer reading is not available right now" }, 503);
    const sb = admin();
    await ensureProfile(sb, user);
    if (!(await hitLimit(sb, user.id, "scan", 30))) return c.json({ error: "Too many scans this hour" }, 429);
    return c.json(await readOdometerPhoto(await dataUrlFromFile(file), { route: "explorer/odometer-scan", for: "plug", userId: user.id }));
  } catch (err) {
    if (err instanceof ProviderBlockedError) return blockedReply(c, err, "plug");
    return c.json({ error: err instanceof Error ? err.message : "Could not read the odometer" }, 400);
  }
});

app.get("/flags", async (c) => {
  try {
    const sb = admin();
    const header = c.req.header("Authorization") || "";
    let userId = "";
    if (header) {
      try {
        userId = (await userFrom(c)).id;
      } catch {
        userId = "";
      }
    }
    const flags: Record<string, boolean> = {};
    for (const flag of PLUG_FLAGS) {
      if (userId) {
        flags[flag] = await allow(sb, userId, flag);
      } else {
        const { data: globalFlag } = await sb.from("platform_feature_flags").select("enabled").eq("name", flag).maybeSingle();
        flags[flag] = Boolean(globalFlag?.enabled);
      }
    }
    return c.json({ flags });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load flags" }, 400);
  }
});

app.get("/care", async (c) => {
  try {
    const user = await requireExplorer(c);
    const vehicleId = c.req.query("vehicleId") || "";
    const sb = admin();
    if (!(await ownVehicle(sb, user.id, vehicleId))) return c.json(NOT_YOURS, 404);
    const { data: lastFill } = await sb.schema("explorer").from("fuel_log").select("litres").eq("user_id", user.id).eq("vehicle_id", vehicleId).order("created_at", { ascending: false }).limit(1);
    const litres = lastFill?.[0]?.litres == null ? null : Number(lastFill[0].litres);
    return c.json(await careFor(sb, user.id, vehicleId, litres));
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load service" }, 400);
  }
});

app.get("/push/public-key", async (c) => {
  try {
    await requireExplorer(c);
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() || "";
    if (!publicKey) return c.json({ error: "Push is not set up yet. The inbox still works." }, 404);
    return c.json({ publicKey });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load push" }, 401);
  }
});

app.post("/push-subscriptions", async (c) => {
  try {
    const user = await requireExplorer(c);
    const body = await c.req.json();
    if (!body.endpoint || !body.p256dh || !body.auth) return c.json({ error: "That push subscription is incomplete" }, 400);
    const sb = admin();
    await ensureProfile(sb, user);
    const { error } = await sb.schema("explorer").from("push_subscription").upsert({
      user_id: user.id,
      endpoint: String(body.endpoint),
      p256dh: String(body.p256dh),
      auth: String(body.auth),
    }, { onConflict: "user_id,endpoint" });
    if (error) throw error;
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not save push" }, 400);
  }
});

app.post("/profile", async (c) => {
  try {
    const user = await requireExplorer(c);
    const body = await c.req.json();
    const sb = admin();
    await sb.schema("explorer").from("profile").upsert({
      user_id: user.id,
      display_name: body.displayName || user.user_metadata?.full_name || user.user_metadata?.name || null,
      phone: user.phone || body.phone || null,
      email: user.email || null,
      parish_pcode: body.parishPcode || null,
      consent_at: body.consent ? new Date().toISOString() : null,
    });
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not save profile" }, 400);
  }
});

app.get("/garage", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    const { data, error } = await sb.schema("explorer").from("user_vehicle").select("*").eq("user_id", user.id).is("removed_at", null).order("created_at");
    if (error) throw error;
    return c.json({ vehicles: data || [] });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load garage" }, 400);
  }
});

app.post("/fuel-logs", async (c) => {
  try {
    const user = await requireExplorer(c);
    const body = await c.req.json();
    const sb = admin();
    await ensureProfile(sb, user);
    if (!(await hitLimit(sb, user.id, "fuel", 30))) return c.json({ error: "Too many fuel logs this hour" }, 429);

    const vehicle = await ownVehicle(sb, user.id, body.vehicleId);
    if (!vehicle) return c.json(NOT_YOURS, 404);
    // Sent before, and the phone never heard back: it counts once.
    if (typeof body.clientId === "string") {
      const { data: had, error: hadError } = await sb.schema("explorer").from("fuel_log").select("id,created_at,station_id,odometer").match({ user_id: user.id, client_id: body.clientId }).maybeSingle();
      if (hadError) throw hadError;
      if (had) return c.json({ id: had.id, createdAt: had.created_at, stationId: had.station_id, odometer: Number(had.odometer), again: true });
    }
    // Filled with no signal, sent later: it keeps the time it happened, up to a week back.
    const said = Date.parse(String(body.filledAt || "")), nowMs = Date.now();
    const filledAt = new Date(Number.isFinite(said) && said < nowMs && said > nowMs - 7 * 86_400_000 ? said : nowMs).toISOString();

    const { data: last } = await sb.schema("explorer").from("odometer_reading").select("reading").eq("vehicle_id", body.vehicleId).lt("recorded_at", filledAt).order("recorded_at", { ascending: false }).limit(1);
    const { data: after } = await sb.schema("explorer").from("odometer_reading").select("reading").eq("vehicle_id", body.vehicleId).gt("recorded_at", filledAt).order("recorded_at").limit(1);
    const previous = Number(last?.[0]?.reading);
    const issues = assessFillPlausibility({
      amount: Number(body.amount),
      liters: Number(body.litres),
      odometer: Number(body.odometer),
      previousOdometer: Number.isFinite(previous) ? previous : null,
      nextOdometer: after?.[0] ? Number(after[0].reading) : null,
      confirmed: Boolean(body.confirmed),
    });
    const blocking = issues.filter((issue) => issue.severity === "block" || (issue.severity === "confirm" && !body.confirmed));
    if (blocking.length) return c.json({ error: blocking[0]!.message, issues }, 422);

    const { data: prior } = await sb.schema("explorer").from("fuel_log").select("lat,lng,created_at").eq("user_id", user.id).not("lat", "is", null).lt("created_at", filledAt).order("created_at", { ascending: false }).limit(1);
    const spot = await plugFillStation(body, filledAt, (prior?.[0] as PlugLastSpot | undefined) || null, nearbyFuelPlaces);
    // What the person picked is a note on their own log. Only a station Roam is sure of makes a price count.
    const pickedId = typeof body.stationId === "string" && body.stationId ? await livePlaceId(sb, body.stationId.slice(0, 80)) : null;
    const { data: picked, error: pickedError } = pickedId
      ? await sb.schema("places").from("public_place").select("id,name").eq("id", pickedId).or("place_type.eq.gas_station,facility_types.cs.{fuel_pump}").maybeSingle()
      : { data: null, error: null };
    if (pickedError) throw pickedError;
    const sure = "station" in spot && body.stationNone !== true && (!pickedId || pickedId === spot.station.id) ? spot : null;
    const station: { id: string; name: string | null } | null = sure?.station || picked || null;
    const stationId = station?.id || null;
    const pricePer = Number(body.litres) > 0 ? Number(body.amount) / Number(body.litres) : 0;
    const touched = writesTouchFleetMoney(planPlugFill({ sure: Boolean(sure), priced: pricePer > 0 }).map((write) => write.table));
    if (touched.length) throw new Error("Plug fill tried to touch fleet money");

    const { data: drives, error: drivesError } = await sb.schema("explorer").rpc("drives_for_fleet", { p_user: user.id });
    if (drivesError) throw drivesError;
    const userHash = await hashExplorerUser(user.id, userPepper());
    const clientId = String(body.clientId || crypto.randomUUID());
    const { data: log, error: logError } = await sb.schema("explorer").from("fuel_log").insert({
      user_id: user.id,
      vehicle_id: body.vehicleId,
      litres: body.litres,
      amount: body.amount,
      price_per_litre: pricePer,
      grade: body.grade || null,
      odometer: body.odometer,
      lat: sure?.point.lat ?? null,
      lng: sure?.point.lng ?? null,
      accuracy_m: sure?.point.accuracy ?? null,
      mock_location: "why" in spot && spot.why === "mock",
      station_id: stationId,
      station_from: sure ? "roam" : picked ? "person" : null,
      client_id: clientId,
      created_at: filledAt,
    }).select("id, created_at").single();
    if (logError) throw logError;
    // Kept apart for 30 days. Losing them never costs the person the fill.
    if (spot.log) {
      const { error } = await sb.schema("explorer").from("fuel_gps").insert({ fuel_log_id: log.id, user_id: user.id, lat: spot.point?.lat ?? null, lng: spot.point?.lng ?? null, accuracy_m: spot.point?.accuracy ?? null, why: "why" in spot ? spot.why : null, readings: spot.log });
      if (error) console.error("[explorer] fuel gps", error.message);
    }

    await sb.schema("explorer").from("odometer_reading").insert({
      user_id: user.id,
      vehicle_id: body.vehicleId,
      reading: body.odometer,
      source: "fuel",
      reference_id: log.id,
      recorded_at: filledAt,
    });
    if (sure) {
      const { error: evidenceError } = await sb.schema("places").from("place_evidence").insert({
        place_id: sure.station.id,
        user_hash: userHash,
        origin_app: "roam_plug",
        lat: sure.point.lat,
        lng: sure.point.lng,
        accuracy_m: sure.point.accuracy,
        mock_location: false,
      });
      if (evidenceError) throw evidenceError;
    }
    let priceStatus: "checking" | "published" | "review" = "checking";
    if (sure && pricePer > 0) {
      const locked = await lockedVehicleGrade(sb, vehicle.catalog_variant_id);
      const gradeChoice = resolvePlugGrade(locked, body.grade ? String(body.grade) : null);
      const { data: report, error: priceError } = await sb.schema("places").from("plug_price_report").insert({
        fuel_log_id: log.id,
        reporter_hash: userHash,
        catalog_variant_id: vehicle.catalog_variant_id || null,
        place_id: sure.station.id,
        grade: gradeChoice.grade,
        grade_source: gradeChoice.source,
        litres: Number(body.litres),
        amount: Number(body.amount),
        gps_accuracy_m: sure.point.accuracy,
        mock_location: false,
        station_match: "auto",
        also_fleet: drives === true,
        reported_at: log.created_at,
      }).select("id").single();
      if (priceError) throw priceError;
      const { data: check } = await sb.schema("places").from("price_report_check").select("status").eq("source", "plug").eq("report_id", report.id).maybeSingle();
      priceStatus = priceStatusFor(check?.status);
      // One person's price waits for a second person's.
      if (priceStatus === "published") {
        const { data: counts, error: countsError } = await sb.schema("places").rpc("price_report_counts", { p_source: "plug", p_id: report.id });
        if (countsError) throw countsError;
        if (counts !== true) priceStatus = "checking";
      }
    }
    const care = await careFor(sb, user.id, body.vehicleId, Number(body.litres));
    let due: Awaited<ReturnType<typeof tellService>> = null;
    try { due = await tellService(sb, notifyPlugUser, body.vehicleId, new Date().toISOString().slice(0, 10)); } catch (err) { console.error("[explorer] service alert", (err as { message?: string })?.message || "failed"); }
    return c.json({
      id: log.id,
      createdAt: log.created_at,
      stationId,
      priceStatus,
      odometer: Number(body.odometer),
      kmPerLitre: care.kmPerLitre,
      previousOdometer: Number.isFinite(previous) ? previous : null,
      station: station?.name || null,
      nextService: due ? { code: due.code, every: due.km, name: due.name, leftKm: due.leftKm, dueOn: due.dueOn, state: due.state } : null,
      nextServiceOn: due?.dueOn ?? care.dueOn,
      serviceStatus: care.status,
      priceUpdated: priceStatus === "published",
      locationUsed: Boolean(sure),
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not save fuel log" }, 400);
  }
});

function jpegBytes(value: unknown): { bytes: Uint8Array } | { error: string } | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return { error: "That photo could not be saved." };
  const cleaned = value.replace(/^data:image\/jpeg;base64,/, "").replace(/\s/g, "");
  if (cleaned.length > 2_000_000) return { error: "That photo is too large." };
  let bin = "";
  try {
    bin = atob(cleaned);
  } catch {
    return { error: "That photo could not be saved." };
  }
  if (bin.length > 1_500_000) return { error: "That photo is too large." };
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // The phone already leaves out where and when a photo was taken. Never trust that.
  const clean = cleanJpeg(bytes);
  return clean ? { bytes: clean } : { error: "That photo could not be saved." };
}

const ONE_BY_ONE = new Set(["taxi_stand", "bus_stop", "bus_terminal"]);
app.post("/pins", async (c) => {
  try {
    const user = await requireExplorer(c);
    const body = await c.req.json();
    const sb = admin();
    // The new app sends the kind of place itself. Older copies send one of eight kinds.
    let placeType: string | null = null;
    if (typeof body.placeType === "string") {
      const { data: known, error } = await sb.schema("places").from("place_type").select("slug").eq("slug", body.placeType).eq("active", true).maybeSingle();
      if (error) throw error;
      placeType = known?.slug ?? null;
      if (!placeType) return c.json({ error: "Choose a place type." }, 422);
    }
    const draft = validatePlaceDraft({ name: body.name, kind: placeType ? "mechanic" : body.kind });
    if (!draft.ok) return c.json({ error: draft.error }, 422);
    await ensureProfile(sb, user);
    const sentKey = typeof body.key === "string" && /^[0-9a-f-]{36}$/i.test(body.key) ? body.key : null;
    if (sentKey) {
      const { data: had, error } = await sb.schema("explorer").from("pin_receipt").select("place_id").match({ user_id: user.id, sent_key: sentKey }).maybeSingle();
      if (error) throw error;
      if (had) return c.json({ placeId: had.place_id, status: "pending" });
    }
    if (!(await hitLimit(sb, user.id, "pin", 20))) return c.json({ error: "Too many pins this hour" }, 429);
    const accuracy = Number(body.accuracyM);
    if (!(accuracy > 0) || accuracy > 100) return c.json({ error: "GPS is not accurate enough to pin this place" }, 422);
    const photo = jpegBytes(body.photo);
    if (photo && "error" in photo) return c.json({ error: photo.error }, 422);
    const userHash = await hashExplorerUser(user.id, userPepper());
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const services = Array.isArray(body.services) ? body.services.map((item: unknown) => String(item).slice(0, 40)).slice(0, 20) : [];
    const hours = typeof body.hours === "string" ? body.hours.slice(0, 80) : null;
    const opening = readOpening(body.opening);
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;
    const phone = typeof body.phone === "string" ? body.phone.slice(0, 40) : null;
    const brand = (placeType ? placeType === "gas_station" : draft.kind === "fuel") && typeof body.brand === "string" ? body.brand.slice(0, 80) : null;
    if (body.mockLocation) {
      await sb.schema("places").from("place_evidence").insert({
        user_hash: userHash,
        origin_app: "roam_plug",
        lat,
        lng,
        accuracy_m: accuracy,
        mock_location: true,
        note: "Held for review",
      });
      return c.json({ status: "held", suggestion: "Held for review", photo: false });
    }
    if (!(await countryAt(sb, lat, lng))) return c.json({ error: NO_COUNTRY }, 422);
    placeType ??= placeTypeForKind(draft.kind);
    if (!placeType) return c.json({ error: "Choose a place type." }, 422);
    let brandId: string | null = null;
    {
      const { data: brands, error: brandError } = await sb.schema("places").from("brand").select("id,name,aliases,place_types").eq("active", true);
      if (brandError) throw brandError;
      if (brand) {
        const match = (brands || []).find((item: { name?: string; aliases?: string[] }) => {
          const wanted = brand.toLowerCase();
          return item.name?.toLowerCase() === wanted || (item.aliases || []).some((alias) => alias.toLowerCase() === wanted);
        });
        brandId = match?.id || null;
      } else {
        // "NCB ATM": the brand is in the name.
        const said = ` ${draft.name.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
        const match = (brands || []).filter((item: { place_types?: string[] }) => (item.place_types || []).includes(placeType!)).find((item: { name: string; aliases?: string[] }) => [item.name, ...(item.aliases || [])].some((name) => said.includes(` ${name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `)));
        brandId = match?.id || null;
      }
    }
    const { data: kindRow, error: kindError } = await sb.schema("places").from("place_type").select("needs_brand").eq("slug", placeType).maybeSingle();
    if (kindError) throw kindError;
    // Taxi and bus stands sit close together: another one is never the same one just because it is near. Staff decide.
    // Nor is a machine whose bank nobody said: two banks' machines stand side by side.
    const alone = ONE_BY_ONE.has(placeType) || (kindRow?.needs_brand && !brandId);
    const { data: same, error: sameError } = alone ? { data: [], error: null } : await sb.schema("places").rpc("same_place", { p_lat: lat, p_lng: lng, p_type: placeType, p_brand: brandId, p_except: null, p_statuses: ["verified"] });
    if (sameError) throw sameError;
    let placeId = (same || [])[0]?.id as string | undefined;
    if (!placeId) {
      const { data: parish } = await sb.schema("places").rpc("parish_pcode", { lat, lng });
      const { data: created, error } = await sb.schema("places").from("place").insert({
        name: draft.name,
        brand_id: brandId,
        place_type: placeType,
        lat,
        lng,
        pcode: typeof parish === "string" ? parish : null,
        status: "pending",
        pin_state: "unchecked",
        origin_app: "roam_plug",
        attributes: { services, hours, phone, ...(opening ? { opening } : {}), ...(brand && !brandId ? { brand_text: brand } : {}) },
      }).select("id").single();
      if (error) throw error;
      placeId = created.id;
      const { data: typeRow } = await sb.schema("places").from("place_type").select("default_facilities").eq("slug", placeType).maybeSingle();
      // What the person ticked, when the new app asked them. Otherwise what this kind of place usually has.
      const { data: ticked } = body.placeType && services.length ? await sb.schema("places").from("facility_type").select("slug").in("slug", services) : { data: null };
      const facilities: string[] = body.placeType ? (ticked || []).map((row) => row.slug) : Array.isArray(typeRow?.default_facilities) ? typeRow.default_facilities : [];
      if (facilities.length) {
        const { error: facilityError } = await sb.schema("places").from("place_facility").insert(
          facilities.map((facility: string) => ({
            place_id: placeId,
            facility_type: facility,
            source: "plug_proposal",
            attributes: {},
          })),
        );
        if (facilityError) throw facilityError;
      }
    }
    let photoPath: string | null = null;
    if (photo && "bytes" in photo) {
      // Cloudflare R2 (roam-private/explorer/<user>/<uuid>.jpg) when the switch is on. Same
      // answer as before: the stored photo path, or null when the upload failed.
      if (isR2ExplorerPhotosEnabled()) {
        const key = buildExplorerPhotoKey(user.id);
        try {
          await putExplorerPhoto(key, photo.bytes, EXPLORER_PHOTO_CONTENT_TYPE);
          photoPath = key;
        } catch (uploadError) {
          console.warn("[explorer] R2 photo upload failed:", uploadError instanceof Error ? uploadError.message : uploadError);
          photoPath = null;
        }
      } else {
        // The old Supabase bucket was deleted (M7, Dec 2026): no photo without R2.
        console.warn("[explorer] photo skipped: R2 file storage is not configured");
        photoPath = null;
      }
    }
    await sb.schema("places").from("place_evidence").insert({
      place_id: placeId,
      user_hash: userHash,
      origin_app: "roam_plug",
      lat,
      lng,
      accuracy_m: accuracy,
      mock_location: false,
      photo_path: photoPath,
      note: null,
    });
    const { count } = await sb.schema("places").from("place_evidence").select("user_hash", { count: "exact", head: true }).eq("place_id", placeId);
    const suggestion = suggestReview({
      distinctUsers: count || 1,
      bestAccuracyM: accuracy,
      nearbyVerifiedName: (same || [])[0]?.name || null,
    });
    await sb.schema("places").from("place_change_proposal").insert({
      place_id: placeId,
      kind: (same || [])[0] ? "merge" : "new",
      payload: {
        name: draft.name,
        kind: body.placeType ? placeType : draft.kind,
        lat,
        lng,
        accuracyM: accuracy,
        phone,
        hours,
        services,
        brand,
        ...(opening ? { opening } : {}),
        ...(note ? { note } : {}),
        photoPath,
      },
      distinct_users: count || 1,
      best_accuracy_m: accuracy,
      suggestion: suggestion.label,
    });
    await sb.schema("explorer").from("pin_receipt").upsert({ user_id: user.id, place_id: placeId, ...(sentKey ? { sent_key: sentKey } : {}) }, { onConflict: "user_id,place_id" });
    return c.json({ placeId, status: "pending", suggestion: suggestion.label, photo: Boolean(photoPath) });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not save pin" }, 400);
  }
});

registerPlugThings(app, {
  admin, who: requireExplorer, hit: hitLimit,
  // Roam's own staff: one of them standing there is enough. The database adds the drivers of a fleet.
  standing: async (userId) => ({ hash: await hashExplorerUser(userId, userPepper()), staff: Boolean(dbRole(await fetchUserRoleNames(userId))) }),
});
registerMyVehicle(app, {
  admin, who: requireExplorer, hit: hitLimit, profile: ensureProfile, cron: authorizeCronOrServiceRole, tell: notifyPlugUser, allowed: (userId, flag) => allow(admin(), userId, flag),
  // The reader Roam Fleet uses. A test copy on this computer has no key to pay with, so it reads pretend papers.
  reader: (sb) => plugReader(buildProductionDocumentReadDeps(sb, () => Deno.env.get("OPENAI_API_KEY"), () => Deno.env.get("GEMINI_API_KEY"), "plug"), isLocalSupabaseStack() && !Deno.env.get("GEMINI_API_KEY")),
  photo: {
    on: () => isR2ExplorerPhotosEnabled(),
    put: async (userId, bytes) => { const key = buildExplorerPhotoKey(userId); await putExplorerPhoto(key, bytes, EXPLORER_PHOTO_CONTENT_TYPE); return key; },
    link: (path) => signExplorerPhotoUrl(path, 600),
    remove: (sb, paths) => removeExplorerPhotos(sb, paths),
  },
});
registerPumpPhoto(app, {
  admin, who: requireExplorer, profile: ensureProfile, standIn: isLocalSupabaseStack() && !Deno.env.get("GEMINI_API_KEY"),
  // Roam Fleet's pump reader. Loaded when it's first asked for: most calls here never read a photo.
  read: Deno.env.get("GEMINI_API_KEY") ? async (photo, country, userId) => {
    const { processFuelReceiptVision } = await import("../_fleet-server/gemini_service.ts");
    const { sure } = await processFuelReceiptVision(await dataUrlFromFile(new File([photo as BlobPart], "pump.jpg", { type: "image/jpeg" })), { for: "plug", userId }, { country, mostMs: 25_000 });
    return sure ?? { amount: null, litres: null };
  } : null,
});
registerPhones(app, { admin, who: requireExplorer, profile: ensureProfile });
registerMyAccount(app, { admin, who: requireExplorer, takeBackPin });
registerHolds(app, { admin, who: requireExplorer, hit: hitLimit, profile: ensureProfile });
registerPlugAdmin(app, { admin, who: userFrom, sendMail, push: (userId, m) => pushToPlug(admin(), userId, m), cron: authorizeCronOrServiceRole, partnersUrl: Deno.env.get("PARTNERS_APP_URL")?.trim(), appUrl: Deno.env.get("PLUG_ADMIN_URL")?.trim(), plugUrl: Deno.env.get("PLUG_APP_URL")?.trim() });

app.get("/me/export", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    const tables = ["profile", "user_vehicle", "fuel_log", "fuel_gps", "odometer_reading", "service_log", "reminder", "notification", "pin_receipt", "push_subscription", "saved_item", "place_report", "country_interest", "fare_report", "route_suggestion", "bus_report", "paper_read", "pump_read"] as const;
    const dump: Record<string, unknown> = {};
    for (const table of tables) {
      const { data } = await sb.schema("explorer").from(table).select("*").eq(table === "profile" ? "user_id" : "user_id", user.id);
      dump[table] = data || [];
      if (table === "profile") for (const row of (data || []) as Record<string, unknown>[]) delete row.suspended_by; // who at Roam did it isn't theirs to have
    }
    const { data: spots, error: spotsError } = await sb.schema("places").from("place_evidence").select("place_id,lat,lng,accuracy_m,plus_code,created_at").eq("user_hash", await hashExplorerUser(user.id, userPepper())).eq("at_place", true);
    if (spotsError) throw new Error("Could not export");
    dump.spots = spots || [];
    const { data: holds, error: holdsError } = await sb.schema("partners").rpc("plug_my_holds", { p_user: user.id });
    if (holdsError) throw new Error("Could not export");
    dump.holds = holds || [];
    // The phone's address for alerts works like a key, so only that there is one, and when it was last used.
    const { data: phones, error: phonesError } = await sb.schema("explorer").rpc("my_phones", { p_user: user.id });
    if (phonesError) throw new Error("Could not export");
    dump.phones = phones || [];
    Object.assign(dump, splitVehicles((dump.user_vehicle || []) as { removed_at?: string | null }[]));
    return c.json(dump);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not export" }, 400);
  }
});

app.delete("/me", async (c) => {
  try {
    // Same shared flow as Roam Fleet and Roam Driver (identity /account/delete): never a hard
    // delete, which would cascade a Fleet company this person owns. docs/account-deletion-plan.md
    const user = await requireExplorer(c);
    const token = (c.req.header("Authorization") || "").replace(/^Bearer\s+/i, "");
    try {
      const result = await deleteOwnAccount(admin(), user, token);
      if (!result.ok) return c.json({ error: result.message, code: result.code, company: result.company }, 409);
    } catch (err) {
      console.error("[explorer] account delete failed", user.id, err instanceof Error ? err.message : "unknown");
      return c.json({ error: "Your account wasn't deleted. Try again." }, 500);
    }
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not delete account" }, 400);
  }
});

app.get("/notifications", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    const { data, error } = await sb.schema("explorer").from("notification").select("*").eq("user_id", user.id).order("created_at", { ascending: false });
    if (error) throw error;
    return c.json({ notifications: data || [] });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load inbox" }, 400);
  }
});

app.get("/fuel-logs", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    let query = sb.schema("explorer").from("fuel_log").select("*").eq("user_id", user.id).order("created_at", { ascending: false });
    const vehicleId = c.req.query("vehicleId");
    if (vehicleId) query = query.eq("vehicle_id", vehicleId);
    const { data, error } = await query;
    if (error) throw error;
    return c.json({ logs: data || [] });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load fuel logs" }, 400);
  }
});

app.get("/services", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    let query = sb.schema("explorer").from("service_log").select("*").eq("user_id", user.id).order("done_on", { ascending: false });
    const vehicleId = c.req.query("vehicleId");
    if (vehicleId) query = query.eq("vehicle_id", vehicleId);
    const { data, error } = await query;
    if (error) throw error;
    return c.json({ services: data || [] });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load services" }, 400);
  }
});

app.get("/reminders", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    let query = sb.schema("explorer").from("reminder").select("*").eq("user_id", user.id).order("due_on");
    const vehicleId = c.req.query("vehicleId");
    if (vehicleId) query = query.eq("vehicle_id", vehicleId);
    const { data, error } = await query;
    if (error) throw error;
    return c.json({ reminders: data || [] });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load reminders" }, 400);
  }
});

app.delete("/vehicles/:id", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    if (!(await removeVehicle(sb, user.id, c.req.param("id")))) return c.json(NOT_YOURS, 404);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not remove vehicle" }, 400);
  }
});

app.post("/places/:id/facility", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    const placeId = c.req.param("id");
    const body = await c.req.json();
    const facility = String(body.facility || "").trim();
    const action = body.action === "remove" ? "facility_remove" : "facility_add";
    if (!facility) return c.json({ error: "Choose a facility" }, 400);
    const { data: known } = await sb.schema("places").from("facility_type").select("slug").eq("slug", facility).maybeSingle();
    if (!known) return c.json({ error: `Unknown facility ${facility}` }, 400);
    const { error } = await sb.schema("places").from("place_change_proposal").insert({
      place_id: await livePlaceId(sb, placeId),
      kind: action,
      payload: { facility_type: facility, label: body.label || null },
      distinct_users: 1,
      suggestion: "facility",
    });
    if (error) throw error;
    return c.json({ ok: true, by: user.id });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not suggest that facility" }, 400);
  }
});

/** Takes back a place someone added. It goes from the list too when nobody else saw it there. False when it isn't theirs. */
async function takeBackPin(sb: SupabaseClient, user: User, placeId: string): Promise<boolean> {
  const db = sb.schema("places"), userHash = await hashExplorerUser(user.id, userPepper());
  const { data: receipt, error } = await sb.schema("explorer").from("pin_receipt").select("id").match({ user_id: user.id, place_id: placeId }).maybeSingle();
  if (error) throw error;
  const { data: mine, error: mineError } = await db.from("place_evidence").select("id,photo_path").eq("place_id", placeId).eq("user_hash", userHash);
  if (mineError) throw mineError;
  if (!receipt && !mine?.length) return false;
  const steps = [
    () => db.from("place_evidence").delete().eq("place_id", placeId).eq("user_hash", userHash),
    () => sb.schema("explorer").from("pin_receipt").delete().match({ user_id: user.id, place_id: placeId }),
  ];
  for (const step of steps) { const { error: stepError } = await step(); if (stepError) throw stepError; }
  const photos = (mine || []).map((row) => row.photo_path).filter(Boolean) as string[];
  if (photos.length) await removeExplorerPhotos(sb, photos);
  const { count, error: countError } = await db.from("place_evidence").select("id", { count: "exact", head: true }).eq("place_id", placeId);
  if (countError) throw countError;
  const { data: place } = await db.from("place").select("status").eq("id", placeId).maybeSingle();
  if (place?.status === "pending" && !count) {
    for (const table of ["place_change_proposal", "place_facility"]) { const { error: tableError } = await db.from(table).delete().eq("place_id", placeId); if (tableError) throw tableError; }
    const { error: placeError } = await db.from("place").delete().eq("id", placeId).eq("status", "pending");
    if (placeError) throw placeError;
  }
  return true;
}

app.post("/pins/:id/withdraw", async (c) => {
  try {
    const user = await requireExplorer(c);
    if (!(await takeBackPin(admin(), user, c.req.param("id")))) return c.json({ error: "That pin is not yours" }, 404);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not withdraw pin" }, 400);
  }
});

app.get("/contributions", async (c) => {
  try {
    const user = await requireExplorer(c);
    const sb = admin();
    const { data: trust } = await sb.schema("explorer").from("trust").select("*").eq("user_id", user.id).maybeSingle();
    const { data: receipts } = await sb.schema("explorer").from("pin_receipt").select("place_id, created_at").eq("user_id", user.id).order("created_at", { ascending: false });
    const submitted = new Map((receipts || []).map((row) => [row.place_id, row.created_at]));
    const ids = (receipts || []).map((row) => row.place_id).filter(Boolean);
    const { data: places } = ids.length
      ? await sb.schema("places").from("place").select("id, name, status, pcode, lat, lng").in("id", ids)
      : { data: [] };
    const pins = (places || []).map((place) => ({
      id: place.id,
      name: place.name,
      status: place.status,
      pcode: place.pcode,
      lat: place.lat,
      lng: place.lng,
      created_at: submitted.get(place.id) || null,
    }));
    return c.json({ level: contributorLevel(Number(trust?.approved_count || 0)), trust: trust || { score: 0, approved_count: 0, rejected_count: 0 }, pins });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load contributions" }, 400);
  }
});

// Dominion's one guard (plan §4): the role from the database, then the right; 403 in plain words.
const fuelCan = fuelCanFrom({ requirePlatformAdmin, roleNames: fetchUserRoleNames });

// The old photo bucket was deleted (M7, Dec 2026): only roam-private keys can open.
const reviewPhoto = async (path: string) => (isExplorerPhotoOnR2(path) ? await signExplorerPhotoUrl(path, 600) : null);
/** A photo somebody sent, made the stand's own. */
const shareSentPhoto = async (path: string) => {
  if (!isExplorerPhotoOnR2(path) || !isR2ExplorerPhotosEnabled()) return null;
  const r2 = new R2Client(r2ConfigFromEnv());
  // The person may have deleted their account, and the photo with it.
  const clean = (await r2.head("private", path)) ? cleanJpeg(await r2.read("private", path)) : null;
  if (!clean) return null;
  const key = `plug/stands/${crypto.randomUUID()}.jpg`;
  await photoFiles().put(key, clean, "image/jpeg");
  return key;
};
registerPlacesReview(app, { admin, can: fuelCan, verify: verifyPlace, photoUrl: reviewPhoto, sharePhoto: shareSentPhoto, notify: notifyPlugUser });

app.get("/admin/coverage", async (c) => {
  try {
    await requireOwner(c);
    const sb = admin();
    const { data, error } = await sb.schema("places").from("coverage_count").select("*");
    if (error) throw error;
    // The same number Review shows: suggestions, plus places the apps found that nobody suggested.
    const { data: overview, error: countError } = await sb.schema("places").rpc("places_overview");
    if (countError) throw countError;
    return c.json({ coverage: data || [], pending: Number((overview as { review?: { to_review?: number } } | null)?.review?.to_review) || 0 });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Could not load coverage" }, 403);
  }
});

async function lockedVehicleGrade(sb: SupabaseClient, catalogVariantId: string | null | undefined): Promise<string | null> {
  if (!catalogVariantId) return null;
  const { data, error } = await sb.from("vehicle_catalog").select("fuel_grade").eq("id", catalogVariantId).maybeSingle();
  if (error || !data) return null;
  return typeof data.fuel_grade === "string" ? data.fuel_grade : null;
}

registerPlacesCoverage(app, { admin, can: fuelCan });
registerLeads(app, { admin, can: fuelCan });
registerPlaceAdmin(app, { admin, requireOwner, requirePlatformAdmin, can: fuelCan });
attachStationToolsRoutes(app, { admin, can: fuelCan });
// Dominion Fuel revamp S1: Station checks (database role, 10-minute photo links, audit on view).
attachStationCheckRoutes(app, {
  admin,
  // deno-lint-ignore no-explicit-any
  requirePlatformAdmin: requirePlatformAdmin as any,
  roleNames: fetchUserRoleNames,
  signPhoto: (key) =>
    signFileLink({
      key,
      secret: Deno.env.get("FILE_LINK_SECRET") ?? "",
      supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
      seconds: 600,
    }),
  audit: (actorUserId, action, resourceId, request) =>
    logAdminAction({ actorUserId, action, resourceType: "station_check", resourceId, request }),
});
registerPriceEngineAdmin(app, {
  admin,
  can: fuelCan,
  // Pump photos on Prices: 10-minute links, like Station checks (plan §5.5, Rule 8).
  signPhoto: (key) =>
    signFileLink({
      key,
      secret: Deno.env.get("FILE_LINK_SECRET") ?? "",
      supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
      seconds: 600,
    }),
});
// Gas-card programs (plan §5.8): list, add, edit, pause/resume, delete; every change keeps its reason.
registerGasCardProgramsAdmin(app, { admin, can: fuelCan });
const staffName = async (id: string) => {
  const { data } = await admin().auth.admin.getUserById(id);
  const name = data.user?.user_metadata?.full_name ?? data.user?.user_metadata?.name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
};
/** The old photo goes once the new one is saved. */
async function keepStandPhoto(sb: SupabaseClient, place: string, raw: unknown, second = false): Promise<string> {
  const slot = second ? "photo2_key" : "photo_key";
  const photo = jpegBytes(raw);
  if (!photo || "error" in photo) throw new Say(photo?.error || "Choose a photo", 422);
  const db = sb.schema("places");
  const { data: stand, error } = await db.from("place").select("attributes,place_type,origin_app").eq("id", place).maybeSingle();
  if (error) throw error;
  if (!stand || !["taxi_stand", "bus_terminal", "bus_stop"].includes(stand.place_type)) throw new Say("That stand is gone", 404);
  const files = photoFiles(), key = `plug/stands/${crypto.randomUUID()}.jpg`, before = (stand.attributes as Record<string, string> | null)?.[slot];
  await files.put(key, photo.bytes, "image/jpeg");
  const { error: saveError } = await db.from("place").update({ attributes: { ...(stand.attributes || {}), [slot]: key } }).eq("id", place);
  if (saveError) throw saveError;
  const { error: showError } = await db.rpc("refresh_public_place", { p_place_id: place });
  if (showError) throw showError;
  if (before?.startsWith("plug/stands/")) await files.remove([before]).catch(() => console.warn("[stands] old photo not removed"));
  return key;
}
// A company's logo. The screen has already made it small; it is cleaned again here.
app.post("/admin/brand-logo", async (c) => {
  try {
    await requireOwner(c);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Only the owner can do this" }, 403);
  }
  try {
    const picture = jpegBytes((await c.req.json().catch(() => ({}))).picture);
    if (!picture || "error" in picture) return c.json({ error: picture?.error || "Choose a picture" }, 422);
    const key = `plug/brands/${crypto.randomUUID()}.jpg`, url = publicMediaUrl(key);
    if (!url) return c.json({ error: "Pictures are switched off here" }, 503);
    await photoFiles().put(key, picture.bytes, "image/jpeg");
    return c.json({ url });
  } catch (err) {
    console.error("[brand-logo]", err instanceof Error ? err.message : "failed");
    return c.json({ error: "Couldn't keep that logo. Try again." }, 500);
  }
});

registerRoutesAdmin(app, { admin, can: fuelCan, tell: notifyPlugUser, nameOf: staffName, keepPhoto: keepStandPhoto, photos: {
  keep: async (raw) => {
    const photo = jpegBytes(raw);
    if (!photo || "error" in photo) throw new Say(photo?.error || "Choose a photo", 422);
    const key = `plug/stands/${crypto.randomUUID()}.jpg`;
    await photoFiles().put(key, photo.bytes, "image/jpeg");
    return key;
  },
  drop: async (keys) => { if (keys.length) await photoFiles().remove(keys).catch(() => console.warn("[stands] unused photo not removed")); },
} });
registerCountriesAdmin(app, {
  admin,
  can: fuelCan,
  tell: notifyPlugUser,
  email: (to, country, once) => sendMail({
    to, as: "Roam Plug", once: `plug-country-${once}`, subject: `Roam Plug is in ${country}`,
    text: `You asked us to tell you. Roam Plug is in ${country} now.\n\nOpen it: https://roamplug.app\n\nThis is the only email about it.`,
    html: `<p>You asked us to tell you. Roam Plug is in ${country.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)} now.</p><p><a href="https://roamplug.app" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#1d4ed8;color:#ffffff;text-decoration:none">Open Roam Plug</a></p><p>This is the only email about it.</p>`,
  }),
  // deno-lint-ignore no-explicit-any
  later: (work) => { const edge = (globalThis as any).EdgeRuntime; if (edge?.waitUntil) edge.waitUntil(work); },
});
// The Transport Authority: routes and fares, looked at every day (docs/plans/transport-authority-updates.md).
registerTaAdmin(app, { admin, can: fuelCan, cron: authorizeCronOrServiceRole });
registerBusAdmin(app, { admin, can: fuelCan, cron: authorizeCronOrServiceRole, tell: notifyPlugUser });
// The JAA list (docs/plans/dominion-jaa.md): kept apart from Roam's own stations and prices.
registerJaaAdmin(app, {
  admin,
  can: fuelCan,
  cron: authorizeCronOrServiceRole,
  nameOf: staffName,
});

if (!Deno.env.get("PLUG_USER_HASH_PEPPER")?.trim()) {
  Deno.serve(() => Response.json({ error: "PLUG_USER_HASH_PEPPER is not set" }, { status: 500 }));
} else {
  Deno.serve(app.fetch);
}
