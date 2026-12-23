/**
 * Dominion Fuel: the JAA list (docs/plans/dominion-jaa.md §8).
 *
 * GET  /admin/jaa/overview                  fuel.view    figures, last upload, last check
 * GET  /admin/jaa/stations                  fuel.view    50 a page; status, badge, q, parish, company, sort, p
 * GET  /admin/jaa/stations/:id              fuel.view    one JAA station and which of ours it might be
 * POST /admin/jaa/stations/:id/link         fuel.check   { placeId }
 * POST /admin/jaa/stations/:id/skip         fuel.check   { reason, note? }
 * POST /admin/jaa/stations/:id/same-as      fuel.check   { siteId }  JAA changed its details: move the earlier answer
 * POST /admin/jaa/stations/:id/undo         fuel.check
 * POST /admin/jaa/stations/:id/add          fuel.check + stations.edit + stations.verify
 * GET  /admin/jaa/prices                    fuel.view    fuel, state, q, parish, p
 * GET  /admin/jaa/prices/export             fuel.view    CSV, with the price date and the source
 * GET  /admin/jaa/place/:placeId/prices     fuel.view    the station sheet's JAA lines
 * POST /admin/jaa/check                     fuel.check   read JAA's page now
 * POST /jobs/jaa-check                      cron secret  the daily check
 *
 * JAA prices never go into places.price_current or any price report table.
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { FuelCan } from "./fuel_guard.ts";
import { JaaReadError, jaaOrigin, readJaa } from "./jaa_reader.ts";

type Rec = Record<string, unknown>;
type DbError = { message?: string; code?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const STATUSES = new Set(["todo", "have", "added", "skipped"]);
const BADGES = new Set(["yours", "maybe", "new", "shared", "gone"]);
const SORTS = new Set(["match", "parish", "name"]);
const FUELS = new Set(["e10_87", "e10_90", "diesel", "ulsd", "octane_93"]);
const STATES = new Set(["filling", "real", "old", "check", "unused", "not_linked"]);
const SKIPS = new Set(["duplicate_listing", "closed", "not_a_station", "other"]);
export const PAGE = 50;
export const STATE_WORD: Record<string, string> = {
  filling: "Filling the gap",
  real: "Real price used",
  old: "Old",
  check: "Check",
  unused: "Not used",
  not_linked: "Not linked",
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const pick = (v: string | undefined, allowed: Set<string>) => (v && allowed.has(v) ? v : null);
const pageOf = (v: string | undefined) => Math.min(1000, Math.max(1, Math.floor(Number(v)) || 1));

/** A plain refusal raised by our own database functions (P0001, P0409); anything else stays in the log. */
function refusal(error: DbError, fallback: string): { message: string; status: 400 | 409 | 500 } {
  if (error.code === "P0409") return { message: error.message || fallback, status: 409 };
  if (error.code === "P0001") return { message: error.message || fallback, status: 400 };
  console.error("[jaa]", error);
  return { message: fallback, status: 500 };
}

/** A CSV cell that a spreadsheet can't run as a formula. */
export function cell(v: unknown): string {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}

export type CheckResult = { outcome: "new_upload" | "nothing_new" | "failed" | "busy"; newSites?: number; prices?: number; message?: string };

export async function runJaaCheck(sb: SupabaseClient, by: string, read: typeof readJaa = readJaa): Promise<CheckResult> {
  const db = sb.schema("places");
  const started = await db.rpc("jaa_start_run", { p_by: by });
  if (started.error) throw started.error;
  const run = started.data as string | null;
  if (!run) return { outcome: "busy", message: "JAA is already being checked." };
  try {
    const last = await db.from("jaa_batch").select("batch_id").order("read_at", { ascending: false }).limit(1).maybeSingle();
    if (last.error) throw last.error;
    const upload = await read(jaaOrigin(Deno.env.get("SUPABASE_URL") ?? ""), (last.data?.batch_id as string | undefined) ?? null);
    if (!upload) {
      const done = await db.rpc("jaa_finish_run", { p_run: run, p_outcome: "nothing_new" });
      if (done.error) throw done.error;
      return { outcome: "nothing_new" };
    }
    const saved = await db.rpc("jaa_save_upload", { p_run: run, p_batch_id: upload.batchId, p_uploaded_at: upload.uploadedAt, p_rows: upload.rows });
    if (saved.error) throw new JaaReadError(refusal(saved.error, "Couldn't save JAA's list. Nothing was changed.").message);
    const r = (saved.data || {}) as Rec;
    return { outcome: r.outcome === "nothing_new" ? "nothing_new" : "new_upload", newSites: Number(r.new_sites) || 0, prices: Number(r.prices) || 0 };
  } catch (err) {
    const known = err instanceof JaaReadError;
    if (!known) console.error("[jaa] check", err);
    const message = known ? err.message : "Couldn't check JAA. Nothing was changed.";
    await db.rpc("jaa_finish_run", { p_run: run, p_outcome: "failed", p_message: message, p_blocked: known && err.blocked });
    return { outcome: "failed", message };
  }
}

export function registerJaaAdmin(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    can: FuelCan;
    cron: (req: Request) => Promise<{ ok: true } | { ok: false; status: 403 | 500; error: string }>;
    nameOf?: (userId: string) => Promise<string | null>;
    read?: typeof readJaa;
  },
) {
  const db = () => deps.admin().schema("places");

  app.get("/admin/jaa/overview", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const { data, error } = await db().rpc("jaa_overview");
    if (error) return c.json({ error: refusal(error, "Couldn't load the JAA list.").message }, 500);
    return c.json(data as Rec);
  });

  app.get("/admin/jaa/stations", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const q = c.req.query();
    const { data, error } = await db().rpc("jaa_site_list", {
      p_status: pick(q.status, STATUSES),
      p_badge: pick(q.badge, BADGES),
      p_q: text(q.q, 80) || null,
      p_parish: text(q.parish, 60) || null,
      p_company: text(q.company, 120) || null,
      p_sort: pick(q.sort, SORTS) ?? "match",
      p_limit: PAGE,
      p_offset: (pageOf(q.p) - 1) * PAGE,
    });
    if (error) return c.json({ error: refusal(error, "Couldn't load the JAA list.").message }, 500);
    return c.json({ ...(data as Rec), page: pageOf(q.p), pageSize: PAGE });
  });

  app.get("/admin/jaa/stations/:id", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "This JAA station is gone. Refresh the list." }, 404);
    const { data, error } = await db().rpc("jaa_site_get", { p_id: id });
    if (error) return c.json({ error: refusal(error, "Couldn't load this station.").message }, 500);
    if (!data) return c.json({ error: "This JAA station is gone. Refresh the list." }, 404);
    const { decided_by, ...site } = data as Rec;
    const name = typeof decided_by === "string" && deps.nameOf ? await deps.nameOf(decided_by).catch(() => null) : null;
    return c.json({ site: { ...site, decided_by_name: name } });
  });

  // deno-lint-ignore no-explicit-any
  const decide = async (c: any, action: string, args: Rec, fallback: string) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "This JAA station is gone. Refresh the list." }, 404);
    const { data, error } = await db().rpc("jaa_decide", { p_id: id, p_action: action, p_place: null, p_reason: null, p_note: null, p_actor: who.id, ...args });
    if (error) {
      const r = refusal(error, fallback);
      return c.json({ error: r.message }, r.status);
    }
    return c.json(data as Rec);
  };
  // deno-lint-ignore no-explicit-any
  const bodyOf = async (c: any): Promise<Rec> => ((await c.req.json().catch(() => ({}))) || {}) as Rec;

  app.post("/admin/jaa/stations/:id/link", async (c) => {
    const placeId = text((await bodyOf(c)).placeId, 80);
    return await decide(c, "link", { p_place: PLACE_ID.test(placeId) ? placeId : null }, "Couldn't save. Nothing was changed.");
  });
  app.post("/admin/jaa/stations/:id/skip", async (c) => {
    const body = await bodyOf(c);
    const reason = text(body.reason, 40);
    return await decide(c, "skip", { p_reason: SKIPS.has(reason) ? reason : null, p_note: text(body.note, 300) || null }, "Couldn't skip. Nothing was changed.");
  });
  app.post("/admin/jaa/stations/:id/same-as", async (c) => {
    const from = text((await bodyOf(c)).siteId, 40);
    return await decide(c, "same_as", { p_place: UUID.test(from) ? from : null }, "Couldn't save. Nothing was changed.");
  });
  app.post("/admin/jaa/stations/:id/undo", (c) => decide(c, "undo", {}, "Couldn't undo. Nothing was changed."));

  app.post("/admin/jaa/stations/:id/add", async (c) => {
    for (const right of ["fuel.check", "stations.edit"] as const) {
      const ok = await deps.can(c, right);
      if (ok instanceof Response) return ok;
    }
    const who = await deps.can(c, "stations.verify");
    if (who instanceof Response) return who;
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "This JAA station is gone. Refresh the list." }, 404);
    const b = await bodyOf(c);
    if (b.pinChecked !== true) return c.json({ error: "Check the pin first." }, 400);
    const brand = text(b.brandId, 40);
    if (!UUID.test(brand)) return c.json({ error: "Pick a brand." }, 400);
    const lat = typeof b.lat === "number" ? b.lat : NaN;
    const lng = typeof b.lng === "number" ? b.lng : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return c.json({ error: "Put the station on the map." }, 400);
    const { data, error } = await db().rpc("jaa_add_station", {
      p_id: id,
      p_name: text(b.name, 120),
      p_brand: brand,
      p_address: text(b.address, 300) || null,
      p_parish: text(b.parish, 60) || null,
      p_lat: lat,
      p_lng: lng,
      p_reason: text(b.reason, 500),
      p_actor: who.id,
    });
    if (error) {
      const r = refusal(error, "Couldn't add the station. Nothing was changed.");
      return c.json({ error: r.message }, r.status);
    }
    return c.json(data as Rec);
  });

  const priceArgs = (q: Record<string, string>) => ({
    p_fuel: pick(q.fuel, FUELS) ?? "e10_87",
    p_state: pick(q.state, STATES),
    p_q: text(q.q, 80) || null,
    p_parish: text(q.parish, 60) || null,
  });

  app.get("/admin/jaa/prices", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const q = c.req.query();
    const { data, error } = await db().rpc("jaa_price_list", { ...priceArgs(q), p_limit: PAGE, p_offset: (pageOf(q.p) - 1) * PAGE });
    if (error) return c.json({ error: refusal(error, "Couldn't load JAA prices.").message }, 500);
    return c.json({ ...(data as Rec), page: pageOf(q.p), pageSize: PAGE });
  });

  app.get("/admin/jaa/prices/export", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const { data, error } = await db().rpc("jaa_price_list", { ...priceArgs(c.req.query()), p_limit: 1000, p_offset: 0 });
    if (error) return c.json({ error: refusal(error, "Couldn't export. Nothing was changed.").message }, 500);
    const rows = ((data as Rec).rows ?? []) as Rec[];
    const lines = [
      ["Station", "JAA name", "Parish", "Fuel", "JAA price (J$ per litre)", "JAA price date", "Our price (J$ per litre)", "State", "Source"],
      ...rows.map((r) => [r.place_name ?? r.station_name, r.station_name, r.jaa_parish, r.fuel_label, r.price, r.price_date, r.our_price, STATE_WORD[String(r.state)] ?? r.state, "JAA"]),
    ];
    return new Response("\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="jaa-prices.csv"' },
    });
  });

  app.get("/admin/jaa/place/:placeId/prices", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const id = c.req.param("placeId");
    if (!PLACE_ID.test(id)) return c.json({ items: [] });
    const { data, error } = await db().rpc("jaa_price_state", { p_place_ids: [id] });
    if (error) return c.json({ error: refusal(error, "Couldn't load JAA prices.").message }, 500);
    const items = ((data || []) as Rec[]).filter((r) => r.grade).map((r) => ({ site_id: r.site_id, grade: r.grade, price: r.price, price_date: r.price_date, state: r.state, why: r.why }));
    return c.json({ items });
  });

  app.post("/admin/jaa/check", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    try {
      const r = await runJaaCheck(deps.admin(), who.id, deps.read);
      return c.json(r, r.outcome === "busy" ? 409 : 200);
    } catch (err) {
      console.error("[jaa] check", err);
      return c.json({ error: "Couldn't check JAA. Nothing was changed." }, 500);
    }
  });

  app.post("/jobs/jaa-check", async (c) => {
    const auth = await deps.cron(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      return c.json(await runJaaCheck(deps.admin(), "schedule", deps.read));
    } catch (err) {
      console.error("[jaa] daily check", err);
      return c.json({ error: "Couldn't check JAA." }, 500);
    }
  });
}
