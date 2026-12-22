/**
 * Dominion Fuel revamp S3 — station tools (docs/plans/dominion-fuel-revamp.md §5.2, §5.4).
 *
 * - GET  /admin/fixes                      Data fixes queues (duplicates, names, pins, parish, brand)
 * - POST /admin/register/:id/not-duplicate Remember that two stations are not the same one
 * - GET  /admin/register/:id/fills         One station's fills by week (counts only) and its open check
 *
 * Every answer goes through the customer-data check (Rule 8): stations, counts and dates only.
 */
import type { Hono } from "npm:hono@4.3.11";
import { customerKeys, type FuelCan } from "./fuel_guard.ts";

// deno-lint-ignore no-explicit-any
type Sb = any;
type Rec = Record<string, unknown>;

export const QUEUES = ["duplicates", "names", "pins", "parish", "brand"] as const;
export type Queue = (typeof QUEUES)[number];
const PAGE_SIZE = 50;
const LIVE = ["pending", "verified"];

/** The station_list_row flag behind each queue. */
const FLAG: Record<Queue, string> = {
  duplicates: "possible_duplicate",
  names: "company_style_name",
  pins: "pin_unchecked",
  parish: "parish_text_mismatch",
  brand: "no_brand",
};

const ROW_COLUMNS =
  "id,name,address,status,pin_state,brand_id,brand_name,parish_name,parish_text,pcode1,possible_duplicate_ids";

export type FixRow = {
  id: string;
  name: string;
  address: string | null;
  status: string;
  pin_state: string;
  brand_id: string | null;
  brand_name: string | null;
  parish_name: string | null;
  parish_text: string | null;
  pcode1: string | null;
  lat: number | null;
  lng: number | null;
  fill_count: number;
  last_fill_at: string | null;
  candidate?: { id: string; name: string; address: string | null; distance_m: number | null; status: string; fill_count: number } | null;
  suggested_name?: string;
  map_parish?: string | null;
  /** Where this station's good fills say the pumps are (pins queue). */
  suggest?: PinSuggestion | null;
};

export type PinSuggestion = { lat: number; lng: number; fills: number; days: number; spread_m: number; move_m: number | null };

const SMALL = new Set(["and", "of", "the", "at", "de"]);
const COMPANY = /\b(ltd|limited|t\/a|srl|co\.?|company|inc|petroleum|service station|gas station|ss)\b/gi;

function titleCase(text: string): string {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** A station-style name ("Total Old Harbour"): the brand plus the first real part of the address, else the parish. */
export function suggestedName(row: { name: string; brand_name: string | null; address: string | null; parish_name: string | null; parish_text: string | null }): string {
  const parts = String(row.address || "")
    .split(",")
    .map((p) => p.replace(/^\s*(lot|shop|unit|#)?\s*\d+[a-z]?\s*/i, "").trim())
    .filter((p) => p && !/^(jamaica|ja|jm|kingston \d+)$/i.test(p) && !/street address required/i.test(p));
  const place = parts[0] || row.parish_name || row.parish_text || "";
  const brand = row.brand_name || String(row.name || "").replace(COMPANY, " ").replace(/\s+/g, " ").trim();
  const name = titleCase(`${brand} ${place}`.trim());
  return name || row.name;
}

/** Pins to check: ones the fills have answered first, then verified stations, then the busiest, then by name. */
export function pinsOrder(a: FixRow, b: FixRow): number {
  if (Boolean(a.suggest) !== Boolean(b.suggest)) return a.suggest ? -1 : 1;
  const va = a.status === "verified" ? 0 : 1;
  const vb = b.status === "verified" ? 0 : 1;
  if (va !== vb) return va - vb;
  if (a.fill_count !== b.fill_count) return b.fill_count - a.fill_count;
  return String(a.name).localeCompare(String(b.name));
}

export function distanceM(a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }): number | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

async function fillSummary(sb: Sb): Promise<Map<string, { fill_count: number; last_fill_at: string | null }>> {
  const out = new Map<string, { fill_count: number; last_fill_at: string | null }>();
  const { data, error } = await sb.rpc("fleet_station_fill_summary");
  if (error) throw error;
  for (const r of (data || []) as Array<{ station_id?: string; fill_count?: number; last_fill_at?: string | null }>) {
    if (r.station_id) out.set(r.station_id, { fill_count: Number(r.fill_count || 0), last_fill_at: r.last_fill_at || null });
  }
  return out;
}

/** Suggested pins by station. A failure costs the suggestions, never the queue. */
async function pinSuggestions(sb: Sb): Promise<Map<string, PinSuggestion>> {
  const out = new Map<string, PinSuggestion>();
  const { data, error } = await sb.rpc("fleet_station_pin_suggestions");
  if (error) {
    console.error("[data-fixes] pin suggestions:", error.message);
    return out;
  }
  for (const r of (data || []) as Array<Omit<PinSuggestion, "move_m"> & { station_id: string }>) {
    out.set(r.station_id, { lat: Number(r.lat), lng: Number(r.lng), fills: Number(r.fills), days: Number(r.days), spread_m: Number(r.spread_m), move_m: null });
  }
  return out;
}

async function pins(sb: Sb, ids: string[]): Promise<Map<string, { lat: number | null; lng: number | null; status?: string; name?: string; address?: string | null }>> {
  const out = new Map();
  if (!ids.length) return out;
  const { data, error } = await sb.schema("places").from("place").select("id,lat,lng,name,address,status").in("id", ids);
  if (error) throw error;
  for (const r of data || []) out.set(r.id, r);
  return out;
}

export async function fixesQueue(sb: Sb, queue: Queue, page: number) {
  const db = sb.schema("places");
  const head = { count: "exact", head: true } as const;
  const countRes = await Promise.all(QUEUES.map((q) => db.from("station_list_row").select("id", head).eq(FLAG[q], true).in("status", LIVE)));
  for (const r of countRes) if (r.error) throw r.error;
  const counts = Object.fromEntries(QUEUES.map((q, i) => [q, countRes[i].count ?? 0])) as Record<Queue, number>;

  const listed = await db.from("station_list_row").select(ROW_COLUMNS).eq(FLAG[queue], true).in("status", LIVE).order("name", { ascending: true });
  if (listed.error) throw listed.error;
  const all = (listed.data || []) as Array<Rec & { id: string; possible_duplicate_ids: string[] | null }>;
  const fills = await fillSummary(sb);

  let rows: FixRow[] = all.map((r) => {
    const f = fills.get(r.id);
    const { possible_duplicate_ids: _dups, ...rest } = r;
    return { ...(rest as unknown as FixRow), lat: null, lng: null, fill_count: f?.fill_count ?? 0, last_fill_at: f?.last_fill_at ?? null };
  });
  if (queue === "pins") {
    const suggested = await pinSuggestions(sb);
    for (const r of rows) r.suggest = suggested.get(r.id) ?? null;
    rows.sort(pinsOrder);
  }

  const total = rows.length;
  const p = Math.max(1, page || 1);
  rows = rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  const dupIds = new Map(all.map((r) => [r.id, r.possible_duplicate_ids || []]));
  const wanted = new Set<string>(rows.map((r) => r.id));
  if (queue === "duplicates") for (const r of rows) for (const d of dupIds.get(r.id) || []) wanted.add(d);
  const located = await pins(sb, [...wanted]);

  for (const r of rows) {
    const me = located.get(r.id);
    r.lat = me?.lat ?? null;
    r.lng = me?.lng ?? null;
    if (queue === "duplicates") {
      const options = (dupIds.get(r.id) || [])
        .map((id) => {
          const o = located.get(id);
          if (!o) return null;
          return { id, name: o.name ?? id, address: o.address ?? null, status: o.status ?? "pending", distance_m: distanceM(r, o), fill_count: fills.get(id)?.fill_count ?? 0 };
        })
        .filter(Boolean) as NonNullable<FixRow["candidate"]>[];
      options.sort((a, b) => (a.distance_m ?? 1e12) - (b.distance_m ?? 1e12));
      r.candidate = options[0] ?? null;
    }
    if (r.suggest) r.suggest.move_m = distanceM(r, r.suggest);
    if (queue === "names") r.suggested_name = suggestedName(r);
    if (queue === "parish") r.map_parish = r.parish_name;
  }
  return { queue, counts, total, page: p, pageSize: PAGE_SIZE, rows };
}

export async function stationFills(sb: Sb, id: string) {
  const db = sb.schema("places");
  const [weeks, fills, check] = await Promise.all([
    sb.rpc("fleet_station_fill_weeks", { p_station: id, p_weeks: 12 }),
    fillSummary(sb),
    db.from("station_check").select("id,why").eq("status", "open").eq("place_id", id).maybeSingle(),
  ]);
  if (weeks.error) throw weeks.error;
  if (check.error) throw check.error;
  let open_check: { id: string; why: string; waiting: number } | null = null;
  if (check.data) {
    const items = await db
      .from("station_check_item")
      .select("id", { count: "exact", head: true })
      .eq("check_id", check.data.id)
      .is("released_at", null)
      .is("withdrawn_at", null);
    if (items.error) throw items.error;
    open_check = { id: check.data.id, why: check.data.why, waiting: items.count ?? 0 };
  }
  const f = fills.get(id);
  return {
    total: f?.fill_count ?? 0,
    last_fill_at: f?.last_fill_at ?? null,
    weeks: ((weeks.data || []) as Array<{ week: string; fills: number }>).map((w) => ({ week: w.week, fills: Number(w.fills || 0) })),
    open_check,
  };
}

/** Stores the pair once, smaller id first. */
export function orderedPair(a: string, b: string): { place_a: string; place_b: string } {
  return a < b ? { place_a: a, place_b: b } : { place_a: b, place_b: a };
}

export async function markNotDuplicate(sb: Sb, id: string, otherId: string, reason: string, actor: string) {
  const why = String(reason || "").trim();
  if (!why) return { status: 400, body: { error: "A reason is required." } };
  if (!otherId || otherId === id) return { status: 400, body: { error: "Choose two different stations." } };
  const { data, error } = await sb.schema("places").from("place").select("id").in("id", [id, otherId]);
  if (error) throw error;
  if ((data || []).length < 2) return { status: 404, body: { error: "Station not found." } };
  const pair = orderedPair(id, otherId);
  const saved = await sb.schema("places").from("place_not_duplicate").upsert({ ...pair, reason: why, actor }, { onConflict: "place_a,place_b", ignoreDuplicates: true });
  if (saved.error) throw saved.error;
  return { status: 200, body: { ok: true } };
}

export function attachStationToolsRoutes(app: Hono, deps: { admin: () => Sb; can: FuelCan }) {
  app.get("/admin/fixes", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const queue = (c.req.query("queue") || "duplicates") as Queue;
    if (!QUEUES.includes(queue)) return c.json({ error: "Unknown queue." }, 400);
    try {
      const body = await fixesQueue(deps.admin(), queue, Number(c.req.query("page") || 1));
      if (customerKeys(body).length) return c.json({ error: "Could not load data fixes" }, 500);
      return c.json(body);
    } catch {
      return c.json({ error: "Could not load data fixes" }, 500);
    }
  });

  app.post("/admin/register/:id/not-duplicate", async (c) => {
    const who = await deps.can(c, "stations.edit");
    if (who instanceof Response) return who;
    const body = (await c.req.json().catch(() => ({}))) as Rec;
    try {
      const r = await markNotDuplicate(deps.admin(), c.req.param("id"), String(body.otherId || ""), String(body.reason || ""), who.id);
      return c.json(r.body, r.status as 200);
    } catch {
      return c.json({ error: "Couldn't save. Nothing was changed." }, 500);
    }
  });

  app.get("/admin/register/:id/fills", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    try {
      const body = await stationFills(deps.admin(), c.req.param("id"));
      if (customerKeys(body).length) return c.json({ error: "Could not load fills" }, 500);
      return c.json(body);
    } catch {
      return c.json({ error: "Could not load fills" }, 500);
    }
  });
}
