/** The person's one vehicle: added from its papers, its plan, its papers' reminders, and fuel and service that can be put right.
 *  Plan: docs/plans/roam-plug-revamp.md §9 rules 16 and 17, §11, §12. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { publicMediaUrl } from "../_shared/objectStorage/index.ts";
import { pumpGrade } from "../_shared/pumpGrade.ts";
import { kmPerDay } from "../_shared/plugCore.ts";
import { type DocumentReadDeps, MAX_CERTIFICATE_BYTES, readVehicleCertificate } from "../_fleet-server/vehicle_document_read.ts";
import { kickVehiclePictureWorker } from "../_fleet-server/vehicle_picture_kick.ts";
import { tellCarsReady } from "./car_ready.ts";
import { cleanPhoto } from "./clean_photo.ts";
import { NOT_YOURS, ownVehicle } from "./garage_vehicle.ts";
import { Turn } from "./morning_turn.ts";
import { cleanJpeg } from "./plug_things.ts";
import { labelSent, registerVehicleLabel, setUp, tellLabels } from "./vehicle_label.ts";
import { inAppWillDo } from "./tell_plug.ts";
import { daysTo, type Done, type Due, planFor, type Rule, serviceWords, toTell } from "./service_plan.ts";
import { oneCar, otherPaper, type Paper, readFields } from "./vehicle_papers.ts";

export type Tell = (sb: SupabaseClient, userId: string, title: string, body: string, about: { kind: "service" | "papers" | "reports" | "news" | "fuel"; link: string; /** They asked for this very message, so the switch for that kind does not stop it. */ asked?: true; /** Told once only: the same words here never make a second alert, however often it's tried. */ once?: string }) => Promise<void>;
export type VehicleDeps = {
  admin: () => SupabaseClient;
  who: (c: Context) => Promise<User>;
  hit: (sb: SupabaseClient, userId: string, action: string, max: number) => Promise<boolean>;
  profile: (sb: SupabaseClient, user: User) => Promise<unknown>;
  /** `sent` is the photo as it came, which only the pretend reader of a test copy looks at. */
  reader: (sb: SupabaseClient, sent: Uint8Array) => DocumentReadDeps;
  cron: (req: Request) => Promise<{ ok: true } | { ok: false; status: 403 | 500; error: string }>;
  tell: Tell;
  /** Is this part of the app switched on for them? */
  allowed: (userId: string, flag: string) => Promise<boolean>;
  /** Is there money left for Roam Plug's photos today? */
  open: (sb: SupabaseClient) => Promise<boolean>;
  photo: { on: () => boolean; put: (userId: string, bytes: Uint8Array) => Promise<string>; link: (path: string) => Promise<string>; remove: (sb: SupabaseClient, paths: string[]) => Promise<unknown>;
    /** ID labels have an address with no person in it: Dominion staff see it. */
    labelPath: (ext: string) => string; putLabel: (path: string, bytes: Uint8Array, kind: string) => Promise<void>;
    /** Deletes what was let go just now. */
    tidy: (sb: SupabaseClient) => Promise<void> };
  now?: () => Date;
};
type Row = Record<string, unknown>;
type StationRow = { id: string; name: string; brand: { slug: string; logo_url: string | null } | null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const words = (v: unknown, most: number) => (typeof v === "string" ? v.replaceAll("\0", "").replace(/\s+/g, " ").trim().slice(0, most) : "");
export const dayOf = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : null);
const reading = (v: unknown) => { const n = v == null || v === "" ? NaN : Math.round(Number(v)); return n >= 0 && n < 3_000_000 ? n : null; };
const LIMIT: Record<string, string> = { hour: "That's 10 scans this hour. Try again in an hour", day: "That's 20 scans today. Try again tomorrow", app: "Scanning is busy right now. Come back later and carry on" };
/** Their own share of photo reading is used up (docs/plans/ai-allowance.md). */
export const SHARE_USED: Record<string, string> = { AI_ALLOWANCE_DAY: "That's today's photo limit. Try again tomorrow", AI_ALLOWANCE_MONTH: "That's this month's photo limit. Try again next month" };
export const SEEN_LATER = "Scanning isn't working right now. Come back later and carry on";
const JOB = /^[a-z0-9][a-z0-9_-]{0,59}$/i;

/** The phone's own day, when it's within a day of ours: in the evening in Jamaica it is already tomorrow here. */
export function phoneDay(said: unknown, ours: string): string {
  const day = dayOf(said);
  return day && Math.abs(Date.parse(day) - Date.parse(ours)) <= 86_400_000 ? day : ours;
}
export type Service = { jobs: string[]; name: string | null; odometer: number | null; done_on: string; done_by: string | null; shop: string | null; cost: number | null };
/** What was done, or why it can't be saved. Older copies of the app send one `opCode`. */
export function readService(body: Row, today: string): Service | string {
  const jobs = (Array.isArray(body.jobs) ? body.jobs : [body.opCode]).filter((j): j is string => typeof j === "string" && JOB.test(j)).slice(0, 40);
  if (!jobs.length) return "Choose what was done";
  const done_on = dayOf(body.doneOn);
  if (!done_on || done_on > today || done_on < "1950-01-01") return "Check the date";
  const odometer = body.odometer == null || body.odometer === "" ? null : reading(body.odometer);
  if (odometer == null && body.odometer != null && body.odometer !== "") return "Check the odometer";
  const cost = body.cost == null || body.cost === "" ? null : Math.round(Number(body.cost) * 100) / 100;
  if (cost != null && !(cost >= 0 && cost < 1e9)) return "Check the cost";
  const done_by = body.doneBy === "shop" || body.doneBy === "me" ? body.doneBy : null;
  return { jobs: [...new Set(jobs)], name: words(body.name, 60) || null, odometer, done_on, done_by, shop: done_by === "me" ? null : words(body.shop, 80) || null, cost };
}
export const COST_KINDS = ["part", "wash", "parking", "toll", "other"] as const;
export type Cost = { kind: string; name: string | null; place: string | null; paid_on: string; amount: number };
/** What was paid for, or why it can't be saved. */
export function readCost(body: Row, today: string): Cost | string {
  const kind = String(body.kind || ""), paid_on = dayOf(body.paidOn), amount = Math.round(Number(body.amount) * 100) / 100, name = words(body.name, 80) || null;
  if (!(COST_KINDS as readonly string[]).includes(kind)) return "Choose what it was";
  if (!name && (kind === "part" || kind === "other")) return "Say what it was";
  if (!paid_on || paid_on > today || paid_on < "1950-01-01") return "Check the date";
  if (!(amount > 0 && amount < 1e9)) return "Check what you paid";
  return { kind, name, place: words(body.place, 80) || null, paid_on, amount };
}
export type PaperIn = { kind: string; label: string | null; due_on: string; remind_days: number[] };
export function readPaper(body: Row): PaperIn | string {
  const kind = String(body.kind || ""), label = words(body.label, 40) || null, due_on = dayOf(body.dueOn);
  if (!["fitness", "registration", "insurance", "licence", "other"].includes(kind)) return "Choose which paper";
  if (kind === "other" && !label) return "Say what it's called";
  if (!due_on) return "Say when it ends";
  const days = (Array.isArray(body.remindDays) ? body.remindDays : [30, 7, 0]).map(Number).filter((d) => [0, 7, 14, 30].includes(d));
  return { kind, label: kind === "other" ? label : null, due_on, remind_days: [...new Set(days)].sort((a, b) => b - a) };
}
/** Between the readings before and after it. Null when it fits. */
export function readingFits(km: number, before: number | null, after: number | null): string | null {
  const say = (n: number) => `${n.toLocaleString("en-US")} km`;
  if (before != null && km < before) return `That's less than your last one, ${say(before)}`;
  if (after != null && km > after) return `That's more than the one after it, ${say(after)}`;
  return null;
}

/** The plan for any car, while theirs is being set up. */
async function anyCar(sb: SupabaseClient, fuel: unknown, kept?: Map<string, Rule[]>): Promise<Rule[]> {
  const kind = /diesel/i.test(String(fuel || "")) ? "diesel" : /electric/i.test(String(fuel || "")) && !/hybrid|petrol|gas/i.test(String(fuel)) ? "electric" : "";
  let all = kept?.get("any");
  if (!all) {
    const { data, error } = await sb.from("maintenance_task_templates").select("interval_km,interval_months,applicable_vehicle_classes,part:maintenance_service_categories!component_id!inner(code,name,status)").eq("template_scope", "global").eq("status", "active").is("archived_at", null).or("frequency_kind.is.null,frequency_kind.neq.manual_only").eq("part.status", "active").order("updated_at", { ascending: false });
    if (error) throw error;
    const seen = new Set<string>(); all = [];
    for (const r of (data || []) as unknown as (Row & { part: { code: string | null; name: string } })[]) {
      const code = r.part.code, classes = (r.applicable_vehicle_classes as string[] | null) || [];
      if (!code || seen.has(code) || (classes.length && !classes.some((c) => c.trim().toLowerCase() === "car"))) continue;
      seen.add(code); all.push({ code, name: r.part.name, km: Number(r.interval_km) || null, months: Number(r.interval_months) || null, general: true });
    }
    kept?.set("any", all);
  }
  return all.filter((r) => !(kind ? r.code === "spark_plugs" : false) && !(kind === "electric" && ["oil", "oil_filter", "fuel_filter", "air_filter", "belt", "timing_belt", "transmission"].includes(r.code)));
}
async function rulesFor(sb: SupabaseClient, catalogId: string | null, fuel: unknown, kept?: Map<string, Rule[]>): Promise<Rule[]> {
  if (!catalogId) return await anyCar(sb, fuel, kept);
  const had = kept?.get(catalogId);
  if (had) return had;
  const { data, error } = await sb.rpc("mm_car_schedule", { p_catalog_id: catalogId });
  if (error) throw error;
  const rules = ((data || []) as Row[]).filter((r) => r.rule_id && r.component_code).map((r): Rule => {
    // A car's own rule counts once it's checked. Until then it's everyone's.
    const own = r.template_scope !== "global" && r.status === "active", wait = r.template_scope !== "global" && !own;
    return { code: String(r.component_code), name: String(r.component_name), km: Number(wait ? r.everyone_km : r.interval_km) || null, months: Number(wait ? r.everyone_months : r.interval_months) || null, ...(own ? {} : { general: true }) };
  }).filter((r) => r.km || r.months);
  kept?.set(catalogId, rules);
  return rules;
}

const V = "id,user_id,catalog_variant_id,pending_request_id,year,nickname,starting_odometer,created_at,make,model,plate,chassis,color,fuel,fitness_scanned_at,registration_scanned_at,service_told,cc,label_state,picture_id,picture_look_at";
/** Its studio picture, or that one is on its way. While a new one is being made the one before it stays. */
export function pictureOf(v: { picture_look_at: string | null }, p: { r2_key: string | null; status: string } | null, now: Date): { url: string | null; coming: boolean } {
  const url = publicMediaUrl(p?.r2_key);
  return { url, coming: !url && (p ? p.status === "queued" || p.status === "generating" : Boolean(v.picture_look_at && Date.parse(v.picture_look_at) <= now.getTime())) };
}
type Vehicle = Row & { id: string; user_id: string; catalog_variant_id: string | null; starting_odometer: number | null; created_at: string; service_told: Record<string, string>; label_state: string; picture_id: string | null; picture_look_at: string | null };
const planAt = (rules: Rule[], done: Done[], v: Pick<Vehicle, "starting_odometer" | "created_at">, km: number | null, today: string): Due[] =>
  km == null ? [] : planFor(rules, done, { km: Number(v.starting_odometer ?? km), on: v.created_at.slice(0, 10) }, km, today);
async function planOf(sb: SupabaseClient, v: Vehicle, today: string, kept?: Map<string, Rule[]>) {
  const db = sb.schema("explorer");
  const [rules, services, readings] = await Promise.all([
    rulesFor(sb, v.catalog_variant_id, v.fuel, kept),
    db.from("service_log").select("id,jobs,name,odometer,done_on,done_by,done_elsewhere,shop,cost,receipt_path,created_at,money,order_id").eq("vehicle_id", v.id).order("done_on", { ascending: false }).order("created_at", { ascending: false }).limit(500),
    db.from("odometer_reading").select("reading,recorded_at").eq("vehicle_id", v.id).order("recorded_at", { ascending: false }).limit(200),
  ]);
  if (services.error || readings.error) throw services.error || readings.error;
  const read = (readings.data || []) as { reading: number; recorded_at: string }[];
  const km = read.length ? Number(read[0].reading) : v.starting_odometer == null ? null : Number(v.starting_odometer);
  const done = ((services.data || []) as Row[]).map((s): Done => ({ jobs: (s.jobs as string[]) || [], on: String(s.done_on), km: s.odometer == null ? null : Number(s.odometer), about: Number(read.find((r) => r.recorded_at.slice(0, 10) <= String(s.done_on))?.reading ?? v.starting_odometer ?? NaN) || null }));
  const plan = planAt(rules, done, v, km, today);
  return { plan, general: rules.length > 0 && rules.every((r) => r.general), services: (services.data || []) as Row[], km, kmADay: kmPerDay(read.map((r) => ({ at: r.recorded_at, km: Number(r.reading) }))) };
}
/** The same words for the same due points, so one alert is never made twice, even when a run stops before it's marked. */
async function onceFor(vehicleId: string, items: Due[], told: Record<string, string>): Promise<string> {
  const print = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(items.map((i) => `${i.code}=${told[i.code]}`).sort().join("|")));
  return `service:${vehicleId}:${[...new Uint8Array(print).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
const moved = (told: Record<string, string>, before: Record<string, string> | null) => { const was = before || {}, keys = Object.keys(told); return keys.length !== Object.keys(was).length || keys.some((k) => told[k] !== was[k]); };
/** Says what is newly due on one car, once: sent first, then marked. `sorry` is why it couldn't be sent; it's tried again the next time. */
async function lookAt(sb: SupabaseClient, tell: Tell, vehicleId: string, today: string, kept?: Map<string, Rule[]>): Promise<{ next: Due | null; sorry?: unknown }> {
  const { data, error } = await sb.schema("explorer").from("user_vehicle").select(V).eq("id", vehicleId).is("removed_at", null).maybeSingle();
  if (error) throw error;
  const v = data as Vehicle | null;
  if (!v) return { next: null };
  const { plan } = await planOf(sb, v, today, kept), { items, told } = toTell(plan, v.service_told || {}), next = plan[0] || null;
  if (!moved(told, v.service_told)) return { next };
  if (items.length) {
    const { title, body } = serviceWords(items);
    try { await inAppWillDo(tell(sb, v.user_id, title, body, { kind: "service", link: "/garage/plan", once: await onceFor(v.id, items, told) })); } catch (sorry) { return { next, sorry }; }
  }
  const { error: keepError } = await sb.schema("explorer").from("user_vehicle").update({ service_told: told }).eq("id", v.id);
  if (keepError) throw keepError;
  return { next };
}
/** After a fill or a service: says what is newly due. Never stops the thing that was being saved. */
export async function tellService(sb: SupabaseClient, tell: Tell, vehicleId: string, today: string): Promise<Due | null> {
  const { next, sorry } = await lookAt(sb, tell, vehicleId, today);
  if (sorry) console.error("[my vehicle] service alert", (sorry as { message?: string })?.message || "failed");
  return next;
}
type MorningCar = { what: string; id: string; catalog_variant_id: string; fuel: string | null; starting_odometer: number | null; created_at: string; service_told: Record<string, string>; km: number | null; done: Done[] };
/** Cars read at once. Most have nothing new and cost nothing more. */
const CARS = 200;
/** Service lists read in one turn, one for each model. */
const MODELS = 150;
/** Each morning: every car once. Only one with something new is read again and told. */
async function lookAtCars(sb: SupabaseClient, tell: Tell, turn: Turn): Promise<{ vehicles: number; failed: number }> {
  const kept = new Map<string, Rule[]>(); let vehicles = 0, failed = 0;
  for (;;) {
    if (turn.full() || kept.size >= MODELS) { turn.more = true; break; }
    const cars = await turn.cars<MorningCar>(CARS), seen: string[] = [];
    for (const v of cars) {
      if (turn.full() || (kept.size >= MODELS && !kept.has(v.catalog_variant_id))) { turn.more = true; break; }
      try {
        const km = v.km == null ? null : Number(v.km), plan = planAt(await rulesFor(sb, v.catalog_variant_id, v.fuel, kept), v.done, v, km, turn.day);
        if (moved(toTell(plan, v.service_told || {}).told, v.service_told)) {
          turn.sent();
          const { sorry } = await lookAt(sb, tell, v.id, turn.day, kept);
          if (sorry) throw sorry;
        }
        vehicles += 1;
      } catch (err) { console.error("[my vehicle] service alert", (err as { message?: string })?.message || "failed"); failed += 1; turn.sent(); }
      seen.push(v.what);
    }
    if (seen.length) await turn.did(seen);
    if (turn.more && seen.length < cars.length) break;
    if (cars.length < CARS) break;
  }
  return { vehicles, failed };
}

export function registerMyVehicle(app: Hono, deps: VehicleDeps) {
  const now = () => deps.now?.() ?? new Date();
  const today = () => now().toISOString().slice(0, 10);
  const run = (sorry: string, what: (c: Context, sb: SupabaseClient, user: User) => Promise<Response>) => async (c: Context) => {
    let user: User;
    try { user = await deps.who(c); } catch (err) { return c.json({ error: err instanceof Error ? err.message : "Sign in required" }, 401); }
    try { return await what(c, deps.admin(), user); } catch (err) {
      console.error("[my vehicle]", (err as { message?: string })?.message || "failed");
      return c.json({ error: sorry }, 500);
    }
  };
  const body = async (c: Context, most = 8192): Promise<Row> => {
    const raw = await c.req.text();
    if (raw.length > most) return {};
    try { const v = JSON.parse(raw || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v as Row : {}; } catch { return {}; }
  };
  const next = async (sb: SupabaseClient, vehicleId: string) => { try { return await tellService(sb, deps.tell, vehicleId, today()); } catch (err) { console.error("[my vehicle] service alert", (err as { message?: string })?.message || "failed"); return null; } };

  // Everything the Vehicle pages show, in one answer, so they still open with no signal.
  app.get("/my-vehicle", run("Couldn't load your vehicle", async (c, sb, user) => {
    const db = sb.schema("explorer");
    const [mine, licence] = await Promise.all([db.from("user_vehicle").select(V).eq("user_id", user.id).is("removed_at", null).order("created_at").limit(1).maybeSingle(), db.from("reminder").select("id,kind,label,due_on,remind_days").eq("user_id", user.id).eq("kind", "licence").maybeSingle()]);
    if (mine.error || licence.error) throw mine.error || licence.error;
    const v = mine.data as Vehicle | null;
    if (!v) return c.json({ vehicle: null });
    const [car, planned, fills, costs, papers, picture, books] = await Promise.all([
      v.catalog_variant_id ? sb.from("vehicle_catalog").select("make,model,engine_displacement_cc,fuel_type,body_type,chassis_code,fuel_grade").eq("id", v.catalog_variant_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      planOf(sb, v, today()),
      db.from("fuel_log").select("id,litres,amount,price_per_litre,grade,odometer,station_id,created_at").eq("vehicle_id", v.id).order("created_at", { ascending: false }).limit(500),
      db.from("car_cost").select("id,kind,name,place,paid_on,amount,money,hold_ask_id,created_at").eq("vehicle_id", v.id).order("paid_on", { ascending: false }).order("created_at", { ascending: false }).limit(500),
      db.from("reminder").select("id,kind,label,due_on,remind_days").eq("vehicle_id", v.id).neq("kind", "service").order("due_on"),
      v.picture_id ? sb.from("vehicle_picture").select("r2_key,status").eq("id", v.picture_id).is("deleted_at", null).maybeSingle() : Promise.resolve({ data: null, error: null }),
      v.catalog_variant_id ? sb.from("maintenance_manual_spec_row").select("value").eq("kind", "fuel").eq("key", "fuel_grade").eq("status", "active").contains("version_ids", [v.catalog_variant_id]).limit(20) : Promise.resolve({ data: [], error: null }),
    ]);
    if (car.error || fills.error || costs.error || papers.error) throw car.error || fills.error || costs.error || papers.error;
    // The page never fails for want of its picture.
    if (picture.error) console.error("[my vehicle] picture", picture.error.message);
    if (books.error) console.error("[my vehicle] fuel", books.error.message);
    const ids = [...new Set(((fills.data || []) as Row[]).map((f) => f.station_id).filter(Boolean))] as string[];
    const names = new Map<string, { name: string; logo: string | null }>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await sb.schema("places").from("place").select("id,name,brand:brand_id(slug,logo_url)").in("id", ids.slice(i, i + 100));
      if (error) throw error;
      for (const p of (data || []) as unknown as StationRow[]) names.set(p.id, { name: p.name, logo: p.brand && p.brand.slug !== "independent" ? p.brand.logo_url || null : null });
    }
    const cat = car.data as Row | null, make = v.make || cat?.make || null, drawn = pictureOf(v, picture.data as { r2_key: string | null; status: string } | null, now());
    // Its maker's logo stands in until the car has a picture.
    const maker = make && !drawn.url ? await sb.from("catalog_maker").select("logo_storage_path").ilike("make", String(make).replace(/[\\%_]/g, "\\$&")).not("logo_storage_path", "is", null).limit(1).maybeSingle() : { data: null, error: null };
    if (maker.error) console.error("[my vehicle] maker", maker.error.message);
    return c.json({
      vehicle: {
        id: v.id, nickname: v.nickname, year: v.year, make, makerLogo: publicMediaUrl(maker.data?.logo_storage_path as string | undefined), model: v.model || cat?.model || null, plate: v.plate, chassis: v.chassis, color: v.color, fuel: v.fuel || cat?.fuel_type || null, cc: cat?.engine_displacement_cc ?? v.cc ?? null, body: cat?.body_type ?? null, grade: cat?.fuel_grade ?? null,
        // Nothing when the books couldn't be read: the car list alone could name the wrong pump.
        pump: books.error ? null : pumpGrade(cat, ((books.data || []) as Row[]).map((b) => b.value)),
        catalogId: v.catalog_variant_id, adding: !v.catalog_variant_id, ...setUp(v), label: v.label_state, general: planned.general, scanned: Boolean(v.fitness_scanned_at && v.registration_scanned_at), odometer: planned.km, kmADay: planned.kmADay, addedOn: v.created_at, picture: drawn,
      },
      plan: planned.plan,
      services: planned.services.map(({ receipt_path, ...s }) => ({ ...s, receipt: Boolean(receipt_path) })),
      fills: ((fills.data || []) as Row[]).map((f) => ({ ...f, station: names.get(String(f.station_id))?.name || null, logo: names.get(String(f.station_id))?.logo || null })),
      costs: costs.data || [],
      papers: [...((papers.data || []) as Row[]), ...(licence.data ? [licence.data as Row] : [])],
    });
  }));

  app.post("/vehicle-papers/read", run("Couldn't read it", async (c, sb, user) => {
    const form = await c.req.parseBody(), file = form.file, paper = form.paper as Paper;
    if (paper !== "fitness" && paper !== "registration") return c.json({ error: "Choose which paper" }, 400);
    if (!(file instanceof File) || !file.size) return c.json({ error: "Take a photo first" }, 400);
    // Refused before anything is paid for or counted.
    if (file.size > MAX_CERTIFICATE_BYTES) return c.json({ error: "That photo is too big", code: "too_big" }, 413);
    await deps.profile(sb, user);
    const sent: Uint8Array = new Uint8Array(await file.arrayBuffer());
    // Where and when the photo was taken never leaves with it.
    const bytes = cleanPhoto(sent);
    if (!bytes?.length) return c.json({ error: "We couldn't open that photo", code: "unreadable" }, 422);
    if (!(await deps.open(sb))) return c.json({ error: LIMIT.app, code: "limit" }, 429);
    const { data: slot, error } = await sb.schema("explorer").rpc("start_paper_read", { p_user: user.id, p_paper: paper });
    if (error) throw error;
    const { id, refused } = slot as { id?: string; refused?: string };
    if (refused || !id) return c.json({ error: LIMIT[refused || "app"], code: "limit" }, 429);
    const got = await readVehicleCertificate(deps.reader(sb, sent), { docType: paper, fileBytes: bytes, userId: user.id, orgId: "roam-plug" });
    const db = sb.schema("explorer");
    if (!got.ok) {
      if (got.code === "FILE_TYPE_NOT_ALLOWED") { await db.from("paper_read").delete().eq("id", id); return c.json({ error: "Use a photo or a PDF", code: "wrong_file" }, 415); }
      // Nothing was read, so it doesn't use up one of their scans.
      if (SHARE_USED[got.code]) { await db.from("paper_read").delete().eq("id", id); return c.json({ error: SHARE_USED[got.code], code: "limit" }, 429); }
      return c.json({ error: SEEN_LATER, code: "down" }, 503);
    }
    const other = otherPaper(paper, got.fields);
    if (other) return c.json({ error: `This looks like a ${other}`, code: "wrong_paper" }, 422);
    const read = readFields(got.fields, got.flags);
    const { error: keepError } = await db.from("paper_read").update({ fields: { fields: read.fields, engine: read.engine, fuel: read.fuel, cc: read.cc, more: read.more } }).eq("id", id);
    if (keepError) throw keepError;
    // Only a word or two came through: they try again, and after that they can type the rest.
    const found = [read.fields.plate, read.fields.chassis, read.fields.make, read.fields.ends].filter(Boolean).length;
    if (found < 2) return c.json({ error: "We couldn't read it", code: "unreadable", id, fields: read.fields, check: read.check }, 422);
    return c.json({ id, fields: read.fields, check: read.check });
  }));

  /** Both scans, still good and this person's, with what was put right. */
  const both = async (sb: SupabaseClient, user: User, sent: Row) => {
    const f = (sent.fitness || {}) as Row, r = (sent.registration || {}) as Row;
    if (!isId(f.id) || !isId(r.id)) return { error: "Scan both papers first", code: "papers" };
    const { data, error } = await sb.schema("explorer").from("paper_read").select("id,paper,fields").eq("user_id", user.id).in("id", [f.id, r.id]).is("used_at", null).gt("created_at", new Date(now().getTime() - 86_400_000).toISOString());
    if (error) throw error;
    const of = (id: unknown, paper: Paper) => ((data || []) as Row[]).find((x) => x.id === String(id).toLowerCase() && x.paper === paper);
    const a = of(f.id, "fitness"), b = of(r.id, "registration");
    if (!a || !b) return { error: "Scan your papers again", code: "papers" };
    const car = oneCar({ typed: f.fields, read: (a.fields || {}) as Row }, { typed: r.fields, read: (b.fields || {}) as Row }, now().getUTCFullYear(), sent.plateOn === "fitness" ? "fitness" : "registration");
    return "error" in car ? car : { car, fitness: f.id as string, registration: r.id as string };
  };
  registerVehicleLabel(app, deps, { run, body, both });
  app.post("/vehicle-papers/check", run("Couldn't check it", async (c, sb, user) => {
    const got = await both(sb, user, await body(c));
    if (!("car" in got) || !got.car) return c.json(got, 422);
    const { source, more: _kept, plates, ...car } = got.car;
    // A chassis number somebody typed never picks a car by itself: the label or Dominion does.
    const { data, error } = source.chassis === "typed" ? { data: [], error: null } : await sb.schema("explorer").rpc("match_cars", { p_chassis: car.chassis, p_make: car.make, p_model: car.model, p_year: car.year, p_cc: car.cc, p_fuel: car.fuel || null });
    if (error) throw error;
    // Kept, so adding the vehicle knows whether they said no to a car or were never shown one.
    const { error: shownError } = await sb.schema("explorer").from("paper_read").update({ shown: (data as { id: string }[] | null)?.[0]?.id ?? null }).eq("id", got.registration).eq("user_id", user.id);
    if (shownError) throw shownError;
    return c.json({ car, matches: data || [], ...(plates ? { plates } : {}) });
  }));
  app.post("/vehicles", run("Couldn't add your vehicle", async (c, sb, user) => {
    const sent = await body(c);
    if (!sent.fitness && !sent.registration) return c.json({ error: "Scan your fitness and registration to add your vehicle", code: "papers" }, 422);
    if (!isId(sent.key)) return c.json({ error: "Try again" }, 422);
    const km = reading(sent.odometer), old = isId(sent.vehicleId) ? sent.vehicleId : null;
    if (km == null && !old) return c.json({ error: "Type the odometer" }, 422);
    await deps.profile(sb, user);
    const db = sb.schema("explorer");
    // Pressed before, and the phone never heard back: the scans are used up, the vehicle is there.
    const { data: had, error: hadError } = await db.from("user_vehicle").select("id").match({ user_id: user.id, sent_key: sent.key }).maybeSingle();
    if (hadError) throw hadError;
    if (had) return c.json({ id: had.id });
    const got = await both(sb, user, sent);
    if (!("car" in got) || !got.car) return c.json(got, 422);
    const { data, error } = await db.rpc("add_vehicle", { p_user: user.id, p_key: sent.key, p_fitness: got.fitness, p_registration: got.registration, p_car: got.car, p_catalog: isId(sent.catalogId) ? sent.catalogId : null, p_odometer: km, p_nickname: words(sent.nickname, 40), p_vehicle: old, p_label: labelSent(sent.label) });
    if (error) throw error;
    const { id, refused } = data as { id?: string; refused?: string };
    if (refused === "one") return c.json({ error: "You already have a vehicle. Remove it first to change cars", code: "one" }, 409);
    if (refused === "missing") return c.json(NOT_YOURS, 404);
    if (refused === "other") return c.json({ error: "These papers are for another car. Remove your vehicle first", code: "other" }, 409);
    if (refused) return c.json({ error: refused === "car" ? "Check your papers again" : "Scan your papers again", code: refused }, 422);
    if (isId((sent.label as Row | null)?.id) && deps.photo.on()) await deps.photo.tidy(sb);
    await kickVehiclePictureWorker(sb);
    return c.json({ id });
  }));
  app.patch("/vehicles/:id", run("Couldn't save it", async (c, sb, user) => {
    const id = c.req.param("id");
    if (!isId(id) || !(await ownVehicle(sb, user.id, id))) return c.json(NOT_YOURS, 404);
    const { error } = await sb.schema("explorer").from("user_vehicle").update({ nickname: words((await body(c)).nickname, 40) || null }).eq("id", id).eq("user_id", user.id);
    if (error) throw error;
    return c.json({ ok: true });
  }));

  const savePaper = async (c: Context, sb: SupabaseClient, user: User) => {
    const sent = await body(c), paper = readPaper(sent), db = sb.schema("explorer");
    if (typeof paper === "string") return c.json({ error: paper }, 422);
    const vehicleId = paper.kind === "licence" ? null : sent.vehicleId;
    if (vehicleId !== null && (!isId(vehicleId) || !(await ownVehicle(sb, user.id, vehicleId)))) return c.json(NOT_YOURS, 404);
    let find = db.from("reminder").select("id,due_on").eq("user_id", user.id).eq("kind", paper.kind);
    if (vehicleId) find = find.eq("vehicle_id", vehicleId);
    if (paper.kind === "other") find = isId(sent.id) ? find.eq("id", sent.id) : find.eq("label", paper.label!);
    const { data: had, error: findError } = await find.limit(1).maybeSingle();
    if (findError) throw findError;
    if (paper.kind === "other" && !had) {
      const { count, error } = await db.from("reminder").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("kind", "other");
      if (error) throw error;
      if ((count || 0) >= 20) return c.json({ error: "That's 20 papers. Remove one first" }, 409);
    }
    const row = { ...paper, vehicle_id: vehicleId, user_id: user.id, ...(had && had.due_on !== paper.due_on ? { told_day: null } : {}) };
    // The same paper pressed twice at once: the second one finds the first one's row.
    let saved = had ? await db.from("reminder").update(row).eq("id", had.id).select("id,kind,label,due_on,remind_days").single() : await db.from("reminder").insert(row).select("id,kind,label,due_on,remind_days").single();
    if (saved.error?.code === "23505") { let again = db.from("reminder").update(row).eq("user_id", user.id).eq("kind", paper.kind); if (vehicleId) again = again.eq("vehicle_id", vehicleId); saved = await again.select("id,kind,label,due_on,remind_days").single(); }
    if (saved.error) throw saved.error;
    return c.json({ reminder: saved.data });
  };
  app.put("/papers", run("Couldn't save it", savePaper));
  app.post("/reminders", run("Couldn't save it", savePaper));
  app.delete("/papers/:id", run("Couldn't remove it", async (c, sb, user) => {
    const id = c.req.param("id");
    if (!isId(id)) return c.json({ error: "We couldn't find that" }, 404);
    const { error } = await sb.schema("explorer").from("reminder").delete().eq("id", id).eq("user_id", user.id).neq("kind", "service");
    if (error) throw error;
    return c.json({ ok: true });
  }));

  /** The readings either side of a moment, without the one being changed. */
  const around = async (sb: SupabaseClient, vehicleId: string, at: string, not?: string) => {
    const from = () => { const q = sb.schema("explorer").from("odometer_reading").select("reading").eq("vehicle_id", vehicleId); return not ? q.or(`reference_id.is.null,reference_id.neq.${not}`) : q; };
    const [a, b] = await Promise.all([from().lt("recorded_at", at).order("recorded_at", { ascending: false }).limit(1).maybeSingle(), from().gt("recorded_at", at).order("recorded_at").limit(1).maybeSingle()]);
    if (a.error || b.error) throw a.error || b.error;
    return { before: a.data ? Number(a.data.reading) : null, after: b.data ? Number(b.data.reading) : null };
  };
  app.patch("/fuel-logs/:id", run("Couldn't save it", async (c, sb, user) => {
    const id = c.req.param("id"), sent = await body(c);
    const litres = Number(sent.litres), paid = Math.round(Number(sent.amount) * 100) / 100, km = reading(sent.odometer);
    if (!(litres > 0 && litres < 2000)) return c.json({ error: "Check the litres" }, 422);
    if (!(paid > 0 && paid < 1e9)) return c.json({ error: "Check what you paid" }, 422);
    if (km == null) return c.json({ error: "Check the odometer" }, 422);
    if (!isId(id)) return c.json({ error: "We couldn't find that" }, 404);
    const db = sb.schema("explorer");
    const { data: log, error } = await db.from("fuel_log").select("vehicle_id,created_at").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!log) return c.json({ error: "We couldn't find that" }, 404);
    const near = await around(sb, log.vehicle_id, log.created_at, id), wrong = readingFits(km, near.before, near.after);
    if (wrong) return c.json({ error: wrong }, 422);
    const done = await db.rpc("change_fuel", { p_user: user.id, p_id: id, p_litres: litres, p_amount: paid, p_odometer: km });
    if (done.error) throw done.error;
    if (done.data !== "ok") return c.json({ error: "We couldn't find that" }, 404);
    await next(sb, log.vehicle_id);
    return c.json({ ok: true });
  }));
  app.delete("/fuel-logs/:id", run("Couldn't delete it", async (c, sb, user) => {
    const id = c.req.param("id");
    if (!isId(id)) return c.json({ error: "We couldn't find that" }, 404);
    const { data, error } = await sb.schema("explorer").rpc("drop_fuel", { p_user: user.id, p_id: id });
    if (error) throw error;
    return data === "ok" ? c.json({ ok: true }) : c.json({ error: "We couldn't find that" }, 404);
  }));

  const receipt = async (user: User, raw: unknown): Promise<string | null> => {
    if (typeof raw !== "string" || !raw || !deps.photo.on()) return null;
    try {
      const bin = atob(raw.replace(/^data:image\/jpeg;base64,/, "")), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const clean = cleanJpeg(bytes);
      return clean ? await deps.photo.put(user.id, clean) : null;
    } catch (err) { console.warn("[my vehicle] receipt not kept", (err as { message?: string })?.message || "failed"); return null; }
  };
  /** A service done last month is read as of last month, so it never becomes today's odometer. */
  const when = (day: string, theirs: string) => (day === theirs ? now().toISOString() : `${day}T12:00:00.000Z`);
  const keepReading = async (sb: SupabaseClient, user: User, vehicleId: string, logId: string, s: Service, at: string) => {
    const db = sb.schema("explorer"), gone = await db.from("odometer_reading").delete().eq("reference_id", logId).eq("user_id", user.id);
    if (gone.error) throw gone.error;
    if (s.odometer == null) return;
    const { error } = await db.from("odometer_reading").insert({ user_id: user.id, vehicle_id: vehicleId, reading: s.odometer, source: "service", reference_id: logId, recorded_at: at });
    if (error) throw error;
  };
  app.post("/services", run("Couldn't save it", async (c, sb, user) => {
    const sent = await body(c, 2_100_000), theirs = phoneDay(sent.today, today()), s = readService(sent, theirs), db = sb.schema("explorer");
    if (typeof s === "string") return c.json({ error: s }, 422);
    if (!isId(sent.vehicleId) || !(await ownVehicle(sb, user.id, sent.vehicleId))) return c.json(NOT_YOURS, 404);
    const key = isId(sent.key) ? sent.key : null;
    if (key) {
      const { data, error } = await db.from("service_log").select("id,receipt_path").match({ user_id: user.id, sent_key: key }).maybeSingle();
      if (error) throw error;
      if (data) return c.json({ id: data.id, receipt: Boolean(data.receipt_path) });
    }
    if (!(await deps.hit(sb, user.id, "service", 30))) return c.json({ error: "Wait an hour, then try again" }, 429);
    const at = when(s.done_on, theirs);
    if (s.odometer != null) {
      const near = await around(sb, sent.vehicleId, at);
      // The day it was added isn't a limit: a service from before that has a smaller number.
      const wrong = readingFits(s.odometer, near.before, near.after);
      if (wrong) return c.json({ error: wrong }, 422);
    }
    const path = await receipt(user, sent.receipt);
    const { data, error } = await db.from("service_log").insert({ ...s, op_code: s.jobs[0], done_elsewhere: s.done_by === "me", user_id: user.id, vehicle_id: sent.vehicleId, receipt_path: path, sent_key: key }).select("id").single();
    if (error) {
      if (path) await deps.photo.remove(sb, [path]);
      if (error.code === "23505" && key) { const first = await db.from("service_log").select("id,receipt_path").match({ user_id: user.id, sent_key: key }).single(); if (!first.error) return c.json({ id: first.data.id, receipt: Boolean(first.data.receipt_path) }); }
      throw error;
    }
    await keepReading(sb, user, sent.vehicleId, data.id, s, at);
    const due = await next(sb, sent.vehicleId);
    return c.json({ id: data.id, receipt: Boolean(path), nextServiceOn: due?.dueOn ?? null });
  }));
  const ownService = async (sb: SupabaseClient, user: User, id: string) => {
    if (!isId(id)) return null;
    const { data, error } = await sb.schema("explorer").from("service_log").select("id,vehicle_id,receipt_path,done_on").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    return data && (await ownVehicle(sb, user.id, data.vehicle_id)) ? data as { id: string; vehicle_id: string; receipt_path: string | null; done_on: string } : null;
  };
  app.patch("/services/:id", run("Couldn't save it", async (c, sb, user) => {
    const had = await ownService(sb, user, c.req.param("id"));
    if (!had) return c.json({ error: "We couldn't find that" }, 404);
    const sent = await body(c, 2_100_000), theirs = phoneDay(sent.today, today()), s = readService(sent, theirs);
    if (typeof s === "string") return c.json({ error: s }, 422);
    // Still the same day: its odometer keeps the time it was read, so putting it right tomorrow doesn't move it before that day's fill.
    const was = await sb.schema("explorer").from("odometer_reading").select("recorded_at").eq("reference_id", had.id).eq("user_id", user.id).limit(1).maybeSingle();
    if (was.error) throw was.error;
    const at = was.data && had.done_on === s.done_on ? String(was.data.recorded_at) : when(s.done_on, theirs);
    if (s.odometer != null) { const near = await around(sb, had.vehicle_id, at, had.id), wrong = readingFits(s.odometer, near.before, near.after); if (wrong) return c.json({ error: wrong }, 422); }
    const path = await receipt(user, sent.receipt);
    const { error } = await sb.schema("explorer").from("service_log").update({ ...s, op_code: s.jobs[0], done_elsewhere: s.done_by === "me", ...(path ? { receipt_path: path } : {}) }).eq("id", had.id).eq("user_id", user.id);
    if (error) throw error;
    if (path && had.receipt_path) await deps.photo.remove(sb, [had.receipt_path]);
    await keepReading(sb, user, had.vehicle_id, had.id, s, at);
    await next(sb, had.vehicle_id);
    return c.json({ ok: true, receipt: Boolean(path || had.receipt_path) });
  }));
  app.delete("/services/:id", run("Couldn't delete it", async (c, sb, user) => {
    const had = await ownService(sb, user, c.req.param("id")), db = sb.schema("explorer");
    if (!had) return c.json({ error: "We couldn't find that" }, 404);
    const gone = await db.from("odometer_reading").delete().eq("reference_id", had.id).eq("user_id", user.id);
    if (gone.error) throw gone.error;
    const { error } = await db.from("service_log").delete().eq("id", had.id).eq("user_id", user.id);
    if (error) throw error;
    if (had.receipt_path) await deps.photo.remove(sb, [had.receipt_path]);
    return c.json({ ok: true });
  }));
  app.get("/services/:id/receipt", run("Couldn't open it", async (c, sb, user) => {
    const had = await ownService(sb, user, c.req.param("id"));
    if (!had?.receipt_path) return c.json({ error: "We couldn't find that" }, 404);
    return c.json({ url: await deps.photo.link(had.receipt_path) });
  }));

  // What they paid for besides fuel and services.
  app.post("/costs", run("Couldn't save it", async (c, sb, user) => {
    const sent = await body(c), s = readCost(sent, phoneDay(sent.today, today())), db = sb.schema("explorer");
    if (typeof s === "string") return c.json({ error: s }, 422);
    if (!isId(sent.vehicleId) || !(await ownVehicle(sb, user.id, sent.vehicleId))) return c.json(NOT_YOURS, 404);
    const key = isId(sent.key) ? sent.key : null, hold = isId(sent.holdId) ? sent.holdId : null;
    // Sent twice, or that hold is already in their spending: the one that's there.
    const had = async () => {
      for (const [column, value] of [["sent_key", key], ["hold_ask_id", hold]] as const) {
        if (!value) continue;
        const { data, error } = await db.from("car_cost").select("id").eq("user_id", user.id).eq(column, value).maybeSingle();
        if (error) throw error;
        if (data) return String(data.id);
      }
      return null;
    };
    const first = await had();
    if (first) return c.json({ id: first, again: true });
    if (!(await deps.hit(sb, user.id, "cost", 60))) return c.json({ error: "Wait an hour, then try again" }, 429);
    let money: string | null = null;
    if (hold) {
      const { data, error } = await sb.schema("partners").rpc("plug_my_holds", { p_user: user.id, p_ask: hold });
      if (error) throw error;
      const h = (data as { state: string; shop: { country: string } }[] | null)?.[0];
      if (h?.state !== "picked_up") return c.json({ error: "We couldn't find that" }, 404);
      const country = await sb.schema("geo").from("country").select("money_sign").eq("code", h.shop.country).maybeSingle();
      if (country.error) throw country.error;
      money = country.data?.money_sign ?? null;
    }
    const { data, error } = await db.from("car_cost").insert({ ...s, ...(hold ? { kind: "part" } : {}), money, user_id: user.id, vehicle_id: sent.vehicleId, hold_ask_id: hold, sent_key: key }).select("id").single();
    if (error) {
      const other = error.code === "23505" ? await had() : null;
      if (other) return c.json({ id: other, again: true });
      throw error;
    }
    return c.json({ id: data.id });
  }));
  app.patch("/costs/:id", run("Couldn't save it", async (c, sb, user) => {
    const id = c.req.param("id"), sent = await body(c), s = readCost(sent, phoneDay(sent.today, today()));
    if (typeof s === "string") return c.json({ error: s }, 422);
    if (!isId(id)) return c.json({ error: "We couldn't find that" }, 404);
    const { data, error } = await sb.schema("explorer").from("car_cost").update(s).eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
    if (error) throw error;
    return data ? c.json({ ok: true }) : c.json({ error: "We couldn't find that" }, 404);
  }));
  app.delete("/costs/:id", run("Couldn't delete it", async (c, sb, user) => {
    const id = c.req.param("id");
    if (!isId(id)) return c.json({ error: "We couldn't find that" }, 404);
    const { data, error } = await sb.schema("explorer").from("car_cost").delete().eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
    if (error) throw error;
    return data ? c.json({ ok: true }) : c.json({ error: "We couldn't find that" }, 404);
  }));

  // Each morning, from the database's own timer.
  app.post("/jobs/daily-alerts", async (c) => {
    const may = await deps.cron(c.req.raw);
    if (!may.ok) return c.json({ error: may.error }, may.status);
    // A few at a time: what's left over is done in the next minute's turn (morning_turn.ts). Cars come last, so nothing waits behind them.
    const sb = deps.admin(), turn = new Turn(sb, now()), day = turn.day, db = sb.schema("explorer"); let papers = 0, failed = 0, vehicles = 0, fuel = 0, ready = 0, labels = 0;
    const sorry = (what: string, err: unknown) => { console.error(`[my vehicle] ${what}`, (err as { message?: string })?.message || "failed"); failed += 1; };
    try { await turn.start(); } catch (err) { sorry("morning", err); return c.json({ error: "failed" }, 500); }
    try {
      for await (const p of turn.people<{ id: string; user_id: string; kind: string; label: string | null; due_on: string; day: number }>("papers")) {
        const { title, body: say } = paperWords(p, day);
        try {
          // Sent first, then marked. If it stops in between, the next run finds the alert already there and only marks it.
          await deps.tell(sb, p.user_id, title, say, { kind: "papers", link: "/garage/papers", once: `papers:${p.id}:${p.due_on}:${p.day}` });
          const { error: markError } = await db.rpc("mark_paper_told", { p_id: p.id, p_due_on: p.due_on, p_day: p.day });
          if (markError) throw markError;
          papers += 1;
        } catch (err) { sorry("paper reminder", err); }
      }
    } catch (err) { sorry("papers", err); }
    try {
      for await (const f of turn.people<{ user_id: string; vehicle_id: string; filled_on: string }>("fuel")) {
        try {
          if (!(await deps.allowed(f.user_id, "plug.fuel_log"))) continue;
          await inAppWillDo(deps.tell(sb, f.user_id, "Filled up lately?", "Log it to see your km per litre.", { kind: "fuel", link: "/fuel", once: `fuel:${f.vehicle_id}:${f.filled_on}` }));
          const { error: markError } = await db.rpc("mark_fuel_told", { p_vehicle: f.vehicle_id, p_day: f.filled_on });
          if (markError) throw markError;
          fuel += 1;
        } catch (err) { sorry("fuel reminder", err); }
      }
    } catch (err) { sorry("fuel", err); }
    // The catalogue may have been put right since yesterday, so everyone still waiting is checked again.
    const { error: settleError } = await db.rpc("settle_waiting");
    if (settleError) sorry("waiting", settleError);
    try { const told = await tellCarsReady(sb, deps.tell, turn); ready = told.told; failed += told.failed; } catch (err) { sorry("cars ready", err); }
    try { const told = await tellLabels(sb, deps, now(), turn); labels = told.told; failed += told.failed; } catch (err) { sorry("labels", err); }
    try { const seen = await lookAtCars(sb, deps.tell, turn); vehicles = seen.vehicles; failed += seen.failed; } catch (err) { turn.more = true; sorry("vehicles", err); }
    try { await turn.end(); } catch (err) { sorry("morning", err); }
    if (deps.photo.on()) await deps.photo.tidy(sb);
    return c.json({ papers, vehicles, fuel, ready, labels, failed });
  });
}

const PAPER: Record<string, string> = { fitness: "Your fitness", registration: "Your registration", insurance: "Your insurance", licence: "Your driver's licence" };
export function paperWords(p: { kind: string; label: string | null; due_on: string }, today: string): { title: string; body: string } {
  const left = daysTo(p.due_on, today), name = PAPER[p.kind] || p.label || "Your paper";
  const [y, m, d] = p.due_on.split("-").map(Number), on = `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
  return { title: `${name} ${left < 0 ? "has ended" : left === 0 ? "ends today" : left === 1 ? "ends tomorrow" : `ends in ${left} days`}`, body: left < 0 ? `It ended on ${on}.` : `It ends on ${on}.` };
}
