/**
 * Dominion Fuel revamp S4 — Prices (docs/plans/dominion-fuel-revamp.md §5.5, §8.2).
 *
 * GET   /admin/prices/board                         fuel.view      average live price per grade, today's benchmark, tab counts
 * GET   /admin/prices/review                        fuel.view      To review: source, reason, grade, parish, search, pages of 25
 * GET   /admin/prices/waiting                       fuel.view      Waiting on station: reports grouped by their station check
 * POST  /admin/prices/review/:source/:id            fuel.check     Approve / Reject one report
 * POST  /admin/prices/review/:source/:id/fix        fuel.check     Fix the price per litre and approve
 * POST  /admin/prices/review/:source/:id/grade      fuel.check     Set the grade (the report is checked again)
 * POST  /admin/prices/review/bulk                   fuel.check     Approve / Reject / Set grade for up to 100 reports
 * GET   /admin/prices/published                     fuel.view      Published: grade, confidence, outdated, search, pages of 25
 * GET   /admin/prices/published/export              fuel.view      the same filters as a CSV
 * GET   /admin/prices/published/:place/:grade       fuel.view      one price: 12 weeks next to the benchmark, recent reports
 * GET   /admin/prices/reporters                     fuel.view      reporters by short code, never an id
 * POST  /admin/prices/reporters/:code/reset-trust   fuel.settings  back to the starting trust, with a reason
 * GET   /admin/prices/settings                      fuel.view      the settings and their defaults
 * PATCH /admin/prices/settings                      fuel.settings  save
 * POST  /admin/prices/recalculate-all               fuel.settings  republish every price
 *
 * Nothing here returns an amount, litres, driver, company or car (Rule 8: `send` refuses such an answer).
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { customerKeys, reporterCode, stripCustomer, type FuelCan } from "./fuel_guard.ts";
import { attachFuelOverviewRoute } from "./fuel_overview_admin.ts";
import { attachPlacesOverviewRoute } from "./places_overview_admin.ts";
import { attachStationAnalyticsRoute } from "./station_analytics_admin.ts";

type Rec = Record<string, unknown>;

function places(sb: SupabaseClient) {
  return sb.schema("places");
}

export const PAGE_SIZE = 25;
const GRADES = new Set(["e10_87", "e10_90", "diesel", "ulsd", "unknown"]);
const SOURCES = new Set(["fleet", "plug"]);
const CONFIDENCE = new Set(["high", "medium", "low"]);
const REASONS = new Set(["BIG_CHANGE", "UNUSUAL_FOR_STATION", "OUT_OF_BOUNDS", "GRADE_UNKNOWN", "DUPLICATE", "PLACE_NOT_VERIFIED"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The table's own defaults (places.price_engine_settings). "Reset to defaults" saves these. */
export const SETTINGS_DEFAULTS = {
  bounds_low: 0.8,
  bounds_high: 1.5,
  change_pct: 0.12,
  mad_k: 3.5,
  mad_min_reports: 4,
  window_days: 7,
  fleet_weight: 2.0,
  plug_weight: 1.0,
};

const pick = (value: string | undefined, allowed: Set<string>) => (value && allowed.has(value) ? value : null);
const text = (value: string | undefined, max = 80) => {
  const v = (value || "").trim().slice(0, max);
  return v || null;
};
const pageOf = (value: string | undefined) => Math.max(1, Math.min(10_000, Number(value) || 1));

/**
 * Plan §5.5 / Rule 8: a pump photo leaves only as a file link that expires after 10 minutes.
 * A stored file key is signed here; a stored full web address (old storage) is never sent.
 */
async function photoLink(value: unknown, sign?: (key: string) => Promise<string>): Promise<string | null> {
  if (typeof value !== "string" || !value.trim() || /^[a-z][a-z0-9+.-]*:/i.test(value) || !sign) return null;
  try {
    return await sign(value.trim());
  } catch {
    return null;
  }
}

/** The reporter key becomes its short code; the key itself never leaves the server. */
async function withCode(row: Rec): Promise<Rec> {
  const code = await reporterCode(row.reporter_key as string | null);
  return { ...stripCustomer(row), reporter_code: code };
}

export function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const GRADE_WORD: Record<string, string> = { e10_87: "Gasolene 87", e10_90: "Gasolene 90", diesel: "Auto diesel", ulsd: "ULSD", unknown: "Grade unknown" };

export function registerPriceEngineAdmin(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    /** Database role + Dominion right, or a 403 (fuel_guard.ts). */
    can: FuelCan;
    /** A 10-minute link to a stored pump photo (the same signer Station checks uses). */
    signPhoto?: (key: string) => Promise<string>;
  },
) {
  /** Rule 8: refuse any answer that still carries customer data. */
  function send(c: { json: (b: unknown, s?: number, h?: Record<string, string>) => Response }, data: unknown, fallback: string): Response {
    if (customerKeys(data).length > 0) return c.json({ error: fallback }, 500);
    return c.json(data, 200, { "Cache-Control": "no-store" });
  }

  async function review(sb: SupabaseClient, source: string, id: string, decision: string, note: string | null, reviewer: string) {
    const { error } = await places(sb).rpc("price_engine_review", {
      p_source: source,
      p_id: id,
      p_decision: decision,
      p_note: note,
      p_reviewer: reviewer,
    });
    if (error) throw error;
  }

  async function setGrade(sb: SupabaseClient, source: string, id: string, grade: string) {
    const { error } = await places(sb).rpc("price_engine_set_grade", { p_source: source, p_id: id, p_grade: grade });
    if (error) throw error;
  }

  /** The app sends approve/reject; the database wants approved/rejected. */
  const decisionOf = (value: unknown) => {
    const v = String(value || "");
    return v === "approve" || v === "approved" ? "approved" : v === "reject" || v === "rejected" ? "rejected" : "";
  };

  app.get("/admin/prices/overview", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const db = places(deps.admin());
      const { data: overview, error } = await db.rpc("price_engine_overview");
      if (error) throw error;
      const o = (overview || {}) as Record<string, unknown>;
      return send(c, {
        review: Number(o.reviewCount) || 0,
        published: Number(o.livePrices) || 0,
        outdated: Number(o.outdatedPrices) || 0,
        health: o.health,
        overview: o,
      }, "Could not load prices");
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not load prices" }, 400);
    }
  });

  app.get("/admin/prices/board", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const { data, error } = await places(deps.admin()).rpc("price_board");
      if (error) throw error;
      return send(c, data ?? {}, "Could not load prices");
    } catch {
      return c.json({ error: "Couldn't load prices." }, 400);
    }
  });

  app.get("/admin/prices/review", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const page = pageOf(c.req.query("page"));
      const { data, error } = await places(deps.admin()).rpc("price_review_list", {
        p_source: pick(c.req.query("source"), SOURCES),
        p_reason: pick(c.req.query("reason"), REASONS),
        p_grade: pick(c.req.query("grade"), GRADES),
        p_parish: text(c.req.query("parish"), 8),
        p_q: text(c.req.query("q")),
        p_limit: PAGE_SIZE,
        p_offset: (page - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      const d = (data || {}) as Rec;
      const rows = await Promise.all(((d.rows as Rec[]) || []).map(async (row) => ({ ...(await withCode(row)), photo: await photoLink(row.photo, deps.signPhoto) })));
      return send(c, { total: Number(d.total) || 0, parishes: d.parishes ?? [], items: rows, page, pageSize: PAGE_SIZE }, "Could not load review");
    } catch {
      return c.json({ error: "Couldn't load the reports." }, 400);
    }
  });

  app.get("/admin/prices/waiting", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const { data, error } = await places(deps.admin()).rpc("price_waiting_list");
      if (error) throw error;
      const d = (data || {}) as Rec;
      return send(c, { total: Number(d.total) || 0, groups: d.groups ?? [] }, "Could not load waiting reports");
    } catch {
      return c.json({ error: "Couldn't load the waiting reports." }, 400);
    }
  });

  // Registered before /:source/:id so "bulk" is never read as a source.
  app.post("/admin/prices/review/bulk", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const body = (await c.req.json().catch(() => ({}))) as Rec;
    const items = (Array.isArray(body.items) ? body.items : []) as Rec[];
    const decision = decisionOf(body.decision);
    const grade = pick(String(body.grade || ""), GRADES);
    if (!items.length) return c.json({ error: "Pick at least one report." }, 400);
    if (items.length > 100) return c.json({ error: "Pick at most 100 reports at a time." }, 400);
    if (!decision && !grade) return c.json({ error: "Approve, reject or pick a grade." }, 400);
    if (grade === "unknown") return c.json({ error: "Pick a real grade." }, 400);
    const sb = deps.admin();
    let done = 0;
    const failed: string[] = [];
    for (const item of items) {
      const source = String(item.source || "");
      const id = String(item.id || "");
      if (!SOURCES.has(source) || !UUID.test(id)) {
        failed.push(id);
        continue;
      }
      try {
        if (grade) await setGrade(sb, source, id, grade);
        else await review(sb, source, id, decision, body.note ? String(body.note) : null, who.id);
        done += 1;
      } catch {
        failed.push(id);
      }
    }
    return c.json({ done, failed });
  });

  app.post("/admin/prices/review/:source/:id", async (c) => {
    try {
      const who = await deps.can(c, "fuel.check");
      if (who instanceof Response) return who;
      const body = await c.req.json().catch(() => ({}));
      const decision = decisionOf(body.decision);
      if (!decision) return c.json({ error: "Approve or reject." }, 400);
      await review(deps.admin(), c.req.param("source"), c.req.param("id"), decision, body.note ? String(body.note) : null, who.id);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not review price" }, 400);
    }
  });

  app.post("/admin/prices/review/:source/:id/fix", async (c) => {
    try {
      const who = await deps.can(c, "fuel.check");
      if (who instanceof Response) return who;
      const body = await c.req.json();
      const price = Number(body.pricePerLitre);
      if (!Number.isFinite(price) || price <= 0) return c.json({ error: "Enter the price per litre" }, 400);
      // Only the price per litre is fixed: Dominion never sees or changes a fill's amount or litres (Rule 8, Rule 10).
      const { error } = await places(deps.admin()).rpc("price_engine_fix_price", {
        p_source: c.req.param("source"),
        p_id: c.req.param("id"),
        p_price: price,
        p_reviewer: who.id,
        p_note: body.note ? String(body.note) : null,
      });
      if (error) throw error;
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not fix that price" }, 400);
    }
  });

  app.post("/admin/prices/review/:source/:id/grade", async (c) => {
    try {
      const who = await deps.can(c, "fuel.check");
      if (who instanceof Response) return who;
      const body = await c.req.json();
      await setGrade(deps.admin(), c.req.param("source"), c.req.param("id"), String(body.grade || ""));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not set that grade" }, 400);
    }
  });

  function publishedArgs(c: { req: { query: (k: string) => string | undefined } }) {
    return {
      p_grade: pick(c.req.query("grade"), GRADES),
      p_confidence: pick(c.req.query("confidence"), CONFIDENCE),
      p_show_outdated: c.req.query("outdated") !== "0",
      p_q: text(c.req.query("q")),
    };
  }

  app.get("/admin/prices/published/export", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const { data, error } = await places(deps.admin()).rpc("price_published_list", { ...publishedArgs(c), p_limit: 2000, p_offset: 0 });
      if (error) throw error;
      const rows = (((data || {}) as Rec).rows as Rec[]) || [];
      if (customerKeys(rows).length) return c.json({ error: "Couldn't export." }, 500);
      const head = ["station", "brand", "parish", "grade", "price per litre", "confidence", "reports", "valid until", "state"];
      const lines = rows.map((r) =>
        [r.place_name, r.brand_name, r.parish_name, GRADE_WORD[String(r.grade)] ?? r.grade, r.price_per_litre, r.confidence, r.report_count, r.valid_until, r.live ? "Live" : "Outdated"]
          .map(csvCell)
          .join(","),
      );
      return new Response([head.join(","), ...lines].join("\n"), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="published-prices.csv"', "Cache-Control": "no-store" },
      });
    } catch {
      return c.json({ error: "Couldn't export." }, 400);
    }
  });

  app.get("/admin/prices/published/:place/:grade", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const grade = pick(c.req.param("grade"), GRADES);
      if (!grade) return c.json({ error: "Unknown grade" }, 400);
      const { data, error } = await places(deps.admin()).rpc("price_history", { p_place: c.req.param("place"), p_grade: grade });
      if (error) throw error;
      if (!data) return c.json({ error: "That station is gone." }, 404);
      return send(c, data, "Could not load that price");
    } catch {
      return c.json({ error: "Couldn't load that price." }, 400);
    }
  });

  app.get("/admin/prices/published", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const page = pageOf(c.req.query("page"));
      const { data, error } = await places(deps.admin()).rpc("price_published_list", {
        ...publishedArgs(c),
        p_limit: PAGE_SIZE,
        p_offset: (page - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      const d = (data || {}) as Rec;
      return send(c, { total: Number(d.total) || 0, items: d.rows ?? [], page, pageSize: PAGE_SIZE }, "Could not load published prices");
    } catch {
      return c.json({ error: "Couldn't load published prices." }, 400);
    }
  });

  async function reporterRows(sb: SupabaseClient): Promise<Rec[]> {
    const { data, error } = await places(sb)
      .from("price_reporter")
      .select("reporter_key, source, trust_weight, reports, accepted, owner_rejected, last_report_at")
      .order("reports", { ascending: false })
      .limit(500);
    if (error) throw error;
    return (data || []) as Rec[];
  }

  app.get("/admin/prices/reporters", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const items = await Promise.all((await reporterRows(deps.admin())).map(withCode));
      return send(c, { items }, "Could not load reporters");
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not load reporters" }, 400);
    }
  });

  app.post("/admin/prices/reporters/:code/reset-trust", async (c) => {
    const who = await deps.can(c, "fuel.settings");
    if (who instanceof Response) return who;
    const body = (await c.req.json().catch(() => ({}))) as Rec;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) return c.json({ error: "Say why you are resetting trust." }, 400);
    try {
      const sb = deps.admin();
      const code = c.req.param("code");
      // The screen only knows the short code; find the reporter it stands for here, on the server.
      let key: string | null = null;
      for (const row of await reporterRows(sb)) {
        if ((await reporterCode(row.reporter_key as string)) === code) {
          key = row.reporter_key as string;
          break;
        }
      }
      if (!key) return c.json({ error: "That reporter is gone. Refresh the list." }, 404);
      const { data, error } = await places(sb).rpc("price_reporter_reset_trust", { p_key: key, p_reason: reason.slice(0, 500), p_actor: who.id });
      if (error) throw error;
      return c.json({ trust: Number(data) });
    } catch {
      return c.json({ error: "Couldn't reset trust. Nothing was changed." }, 400);
    }
  });

  app.get("/admin/prices/settings", async (c) => {
    try {
      const who = await deps.can(c, "fuel.view");
      if (who instanceof Response) return who;
      const { data, error } = await places(deps.admin()).from("price_engine_settings").select("*").eq("id", 1).maybeSingle();
      if (error) throw error;
      return c.json({ settings: data, defaults: SETTINGS_DEFAULTS });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not load settings" }, 400);
    }
  });

  app.post("/admin/prices/recalculate-all", async (c) => {
    try {
      const who = await deps.can(c, "fuel.settings");
      if (who instanceof Response) return who;
      const { data, error } = await places(deps.admin()).rpc("price_engine_recalculate_all");
      if (error) throw error;
      return c.json({ republished: data ?? 0 });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not recalculate prices" }, 400);
    }
  });

  app.patch("/admin/prices/settings", async (c) => {
    try {
      const who = await deps.can(c, "fuel.settings");
      if (who instanceof Response) return who;
      const body = await c.req.json();
      const { data, error } = await places(deps.admin()).rpc("price_engine_save_settings", {
        p_bounds_low: Number(body.bounds_low),
        p_bounds_high: Number(body.bounds_high),
        p_change_pct: Number(body.change_pct),
        p_mad_k: Number(body.mad_k),
        p_mad_min_reports: Number(body.mad_min_reports),
        p_window_days: Number(body.window_days),
        p_fleet_weight: Number(body.fleet_weight),
        p_plug_weight: Number(body.plug_weight),
        p_actor: who.id,
      });
      if (error) throw error;
      return c.json({ settings: data });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not save settings" }, 400);
    }
  });

  attachStationAnalyticsRoute(app, {
    admin: deps.admin,
    requirePlatformAdmin: (c) => deps.can(c, "fuel.view"),
  });
  attachFuelOverviewRoute(app, {
    admin: deps.admin,
    requirePlatformAdmin: (c) => deps.can(c, "fuel.view"),
  });
  attachPlacesOverviewRoute(app, {
    admin: deps.admin,
    requirePlatformAdmin: (c) => deps.can(c, "fuel.view"),
  });
}
