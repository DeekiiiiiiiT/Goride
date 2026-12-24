import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { customerKeys } from "./fuel_guard.ts";

type Guard = (c: { req: { header: (name: string) => string | undefined }; json: (body: unknown, status?: number) => Response }) => Promise<{ id: string } | Response>;

// One customer-data rule for every Dominion Fuel answer (fuel_guard.ts, plan Rule 8).
export { customerKeys };

export function attachFuelOverviewRoute(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    requirePlatformAdmin: Guard;
  },
) {
  app.get("/admin/fuel/overview", async (c) => {
    const auth = await deps.requirePlatformAdmin(c);
    if (auth instanceof Response) return auth;

    const sb = deps.admin();
    const { data, error } = await sb.schema("places").rpc("fuel_overview");
    if (error || data == null) {
      return c.json({ error: "Could not load fuel overview" }, 500);
    }
    let extra: FuelHomeExtra;
    try {
      extra = await fuelHomeExtra(sb);
    } catch {
      return c.json({ error: "Could not load fuel overview" }, 500);
    }
    const body = { ...(data as Record<string, unknown>), ...extra };
    if (customerKeys(body).length > 0) {
      return c.json({ error: "Could not load fuel overview" }, 500);
    }
    return c.json(body, 200, { "Cache-Control": "private, max-age=30" });
  });
}

export type RecentItem = { kind: string; title: string; name: string | null; at: string };
export type FuelHomeExtra = {
  checks: { open: number; oldest: string | null };
  needs: { waiting_station: number; duplicates: number; registry_names: number; pins: number; outdated_prices: number; jaa_file: boolean; jaa_pull: string | null };
  recent: RecentItem[];
};

const LIVE = ["pending", "verified"];

/** What changed on a station, in words, from one master change log row. */
export function changeTitle(action: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null): string {
  if (action === "insert") return "Station added";
  if (action === "delete") return "Station removed";
  const was = before ?? {};
  const now = after ?? {};
  if (now.status === "duplicate" && was.status !== "duplicate") return "Stations merged";
  if (now.status === "verified" && was.status !== "verified") return "Station verified";
  if (now.status === "closed" && was.status !== "closed") return "Station closed";
  if (now.status === "pending" && was.status === "verified") return "Moved back to pending";
  if (now.pin_state === "confirmed" && was.pin_state !== "confirmed") return "Pin checked";
  if (now.lat !== was.lat || now.lng !== was.lng) return "Pin moved";
  if (now.brand_id !== was.brand_id) return "Brand set";
  if (now.name !== was.name) return "Station renamed";
  return "Station updated";
}

const CHECK_RESULT: Record<string, string> = {
  linked: "Station check closed",
  verified: "Station check closed",
  added: "Station added from a check",
  not_a_station: "Not a fuel station",
  withdrawn: "Station check withdrawn",
};

/** Fuel home's extra numbers: open checks, the Needs-you queues and the last master-data changes (names only). */
// deno-lint-ignore no-explicit-any
export async function fuelHomeExtra(sb: any): Promise<FuelHomeExtra> {
  const places = () => sb.schema("places");
  const head = { count: "exact", head: true } as const;
  const [open, oldest, waiting, dups, names, pins, log, closed, published, week, outdated, jaa, jaaPull] = await Promise.all([
    places().from("station_check").select("id", head).eq("status", "open"),
    places().from("station_check").select("first_seen").eq("status", "open").order("first_seen", { ascending: true }).limit(1),
    places().from("price_report_check").select("report_id", head).eq("status", "waiting_place"),
    places().from("station_list_row").select("id", head).eq("possible_duplicate", true).in("status", LIVE),
    places().from("station_list_row").select("id", head).eq("company_style_name", true).in("status", LIVE),
    places().from("station_list_row").select("id", head).eq("pin_unchecked", true).in("status", LIVE),
    sb.rpc("fleet_recent_station_changes", { p_limit: 30 }),
    places().from("station_check").select("resolution, resolved_at, place_id, resolved_place_id").eq("status", "closed").order("resolved_at", { ascending: false }).limit(6),
    places().from("published_fuel_price").select("published_at").order("published_at", { ascending: false }).limit(1),
    places().rpc("latest_petrojam_date"),
    // Not live = flagged outdated or past valid_until (the same rule as places.price_is_live).
    places().from("price_current").select("place_id", head).or(`outdated.eq.true,valid_until.lt.${new Date().toISOString()},valid_until.is.null`),
    places().rpc("jaa_file_due"),
    places().rpc("jaa_pull_alert"),
  ]);
  for (const r of [open, oldest, waiting, dups, names, pins, log, closed, published, week, outdated]) {
    if (r.error) throw r.error;
  }

  const recent: RecentItem[] = [];
  for (const row of log.data ?? []) {
    const after = row.after_json as Record<string, unknown> | null;
    const before = row.before_json as Record<string, unknown> | null;
    const shape = after ?? before ?? {};
    if (shape.place_type !== "gas_station") continue;
    recent.push({ kind: "station", title: changeTitle(row.action, before, after), name: typeof shape.name === "string" ? shape.name : null, at: row.created_at });
  }
  const ids = [...new Set((closed.data ?? []).map((r: { place_id: string | null; resolved_place_id: string | null }) => r.resolved_place_id ?? r.place_id).filter(Boolean))];
  const named = new Map<string, string>();
  if (ids.length) {
    const { data: rows } = await places().from("place").select("id, name").in("id", ids);
    for (const r of rows ?? []) named.set(r.id, r.name);
  }
  for (const r of closed.data ?? []) {
    if (!r.resolved_at) continue;
    const id = r.resolved_place_id ?? r.place_id;
    recent.push({ kind: "check", title: CHECK_RESULT[r.resolution] ?? "Station check closed", name: id ? `Near ${named.get(id) ?? "a station"}` : null, at: r.resolved_at });
  }
  const publishedAt = published.data?.[0]?.published_at;
  if (publishedAt) recent.push({ kind: "publish", title: "Prices published", name: null, at: publishedAt });
  if (week.data) recent.push({ kind: "refinery_week", title: "Refinery week added", name: `Petrojam ${week.data}`, at: `${week.data}T12:00:00Z` });
  recent.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));

  return {
    checks: { open: open.count ?? 0, oldest: oldest.data?.[0]?.first_seen ?? null },
    needs: { waiting_station: waiting.count ?? 0, duplicates: dups.count ?? 0, registry_names: names.count ?? 0, pins: pins.count ?? 0, outdated_prices: outdated.count ?? 0, jaa_file: jaa.data === true, jaa_pull: typeof jaaPull.data === "string" ? jaaPull.data : null },
    recent: recent.slice(0, 6),
  };
}
