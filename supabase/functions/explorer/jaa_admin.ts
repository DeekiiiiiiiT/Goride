/**
 * Dominion Fuel: the JAA list (docs/plans/dominion-jaa.md §8).
 *
 * GET  /admin/jaa/overview                  fuel.view    figures, last file, whether a new one is due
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
 * GET  /admin/jaa/match                     fuel.view    our verified stations, each with JAA's equivalent (§18)
 * GET  /admin/jaa/match/:placeId/search     fuel.view    q, brand=1, parish=1: unanswered JAA stations
 * POST /admin/jaa/match                     fuel.check   { pairs: [{ place, site }], sameAddress }
 * POST /admin/jaa/match/:placeId/:action    fuel.check   no { sites } | again | not-listed | undo
 *
 * POST /admin/jaa/upload                    fuel.check   { csv, fileName, save }: JAA's Fuel Prices file; save false only checks it
 *
 * POST /admin/jaa/pull                      fuel.check   sign in to JAA with the saved login and get the file (§17)
 * POST /admin/jaa/pull/held                 fuel.check   { run, save }: answer the file that looked odd
 * GET  /admin/jaa/settings                  fuel.settings  never holds the password
 * PUT  /admin/jaa/settings                  fuel.settings  schedule, what to leave out, alerts
 * PUT  /admin/jaa/login                     fuel.settings  { username, password }: straight into the vault, never logged
 * DELETE /admin/jaa/login                   fuel.settings
 * POST /jobs/jaa-pull                       cron secret  the scheduled pull
 *
 * JAA prices never go into places.price_current or any price report table.
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { CronAuthResult } from "../_shared/authorizeCronOrServiceRole.ts";
import type { FuelCan } from "./fuel_guard.ts";
import { MAX_FILE, ReportError, readReport } from "./jaa_report.ts";
import { runJaaPull } from "./jaa_pull.ts";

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
const MATCH_ACTS: Record<string, string | undefined> = { no: "no", again: "again", "not-listed": "not_listed", undo: "undo" };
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

export function registerJaaAdmin(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    can: FuelCan;
    nameOf?: (userId: string) => Promise<string | null>;
    cron: (req: Request) => Promise<CronAuthResult>;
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

  app.get("/admin/jaa/match", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const { data, error } = await db().rpc("jaa_match_list");
    if (error) return c.json({ error: refusal(error, "Couldn't load your stations.").message }, 500);
    const { rows, ...rest } = data as { rows: (Rec & { answer: Rec | null })[] };
    const people = [...new Set(rows.map((r) => r.answer?.by).filter((x): x is string => typeof x === "string"))];
    const names = new Map(await Promise.all(people.map(async (id) => [id, deps.nameOf ? await deps.nameOf(id).catch(() => null) : null] as const)));
    return c.json({ ...rest, rows: rows.map((r) => (r.answer ? { ...r, answer: { ...r.answer, by: names.get(String(r.answer.by)) ?? null } } : r)) });
  });

  app.get("/admin/jaa/match/:placeId/search", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    const id = c.req.param("placeId");
    if (!PLACE_ID.test(id)) return c.json({ total: 0, rows: [] });
    const { data, error } = await db().rpc("jaa_match_search", { p_place: id, p_q: text(c.req.query("q"), 80) || null, p_brand: c.req.query("brand") === "1", p_parish: c.req.query("parish") === "1" });
    if (error) return c.json({ error: refusal(error, "Couldn't search JAA's list.").message }, 500);
    return c.json(data as Rec);
  });

  app.post("/admin/jaa/match", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const body = await bodyOf(c);
    const pairs = pairsOf(body.pairs);
    if (!pairs) return c.json({ error: "Pick the stations again. Nothing was changed." }, 400);
    const { data, error } = await db().rpc("jaa_match_save", { p_pairs: pairs, p_same_address: body.sameAddress === true, p_actor: who.id });
    if (error) {
      const r = refusal(error, "Couldn't save. Nothing was changed.");
      return c.json({ error: r.message }, r.status);
    }
    const { matched, failed } = data as { matched: number; failed: { place: string; message: string }[] };
    if (!matched && failed.length) return c.json({ error: failed.length === 1 ? failed[0].message : "These changed while you were looking. Nothing was matched." }, 409);
    return c.json({ matched, failed });
  });

  app.post("/admin/jaa/match/:placeId/:action", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const id = c.req.param("placeId");
    const action = MATCH_ACTS[c.req.param("action")];
    if (!PLACE_ID.test(id) || !action) return c.json({ error: "Not found" }, 404);
    const { sites } = await bodyOf(c);
    const ids = Array.isArray(sites) && sites.length <= 20 && sites.every((x) => typeof x === "string" && UUID.test(x)) ? sites : [];
    if (action === "no" && !ids.length) return c.json({ error: "Pick the station again. Nothing was changed." }, 400);
    const { data, error } = await db().rpc("jaa_match_act", { p_place: id, p_action: action, p_sites: ids, p_actor: who.id });
    if (error) {
      const r = refusal(error, "Couldn't save. Nothing was changed.");
      return c.json({ error: r.message }, r.status);
    }
    return c.json(data as Rec);
  });

  app.post("/admin/jaa/upload", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const tooBig = () => c.json({ error: "This file is too big to be JAA's Fuel Prices file." }, 413);
    if (Number(c.req.header("content-length") ?? 0) > MAX_FILE * 1.5) return tooBig();
    const body = await bodyOf(c);
    if (typeof body.csv !== "string" || !body.csv.trim()) return c.json({ error: "This file is empty." }, 400);
    if (body.csv.length > MAX_FILE) return tooBig();
    const save = body.save === true;
    try {
      const { data, error } = await db().rpc("jaa_import_report", {
        p_rows: readReport(body.csv),
        p_file: text(body.fileName, 200) || null,
        p_actor: who.id,
        p_save: save,
      });
      if (error) {
        const r = refusal(error, save ? "Couldn't save the file. Nothing was changed." : "Couldn't check the file. Nothing was changed.");
        return c.json({ error: r.message }, r.status);
      }
      return c.json(data as Rec);
    } catch (err) {
      if (err instanceof ReportError) return c.json({ error: err.message }, 400);
      throw err;
    }
  });

  app.post("/admin/jaa/pull", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const r = await runJaaPull(db(), who.id);
    if ("error" in r) {
      const e = refusal(r.error, "Couldn't get the prices. Nothing was changed.");
      return c.json({ error: e.message }, e.status);
    }
    return c.json(r);
  });

  app.post("/admin/jaa/pull/held", async (c) => {
    const who = await deps.can(c, "fuel.check");
    if (who instanceof Response) return who;
    const { run, save } = await bodyOf(c);
    if (typeof run !== "string" || !UUID.test(run) || typeof save !== "boolean") return c.json({ error: "Say whether to save these prices." }, 400);
    const { data, error } = await db().rpc("jaa_pull_held", { p_run: run, p_save: save, p_actor: who.id });
    if (error) {
      const r = refusal(error, "Couldn't save. Nothing was changed.");
      return c.json({ error: r.message }, r.status);
    }
    return c.json(data as Rec);
  });

  app.post("/jobs/jaa-pull", async (c) => {
    const auth = await deps.cron(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    const r = await runJaaPull(db(), "schedule");
    if ("error" in r) {
      const e = refusal(r.error, "Couldn't get the prices.");
      return c.json({ error: e.message }, e.status);
    }
    return c.json({ outcome: r.outcome, message: r.message });
  });

  // deno-lint-ignore no-explicit-any
  const settings = async (c: any, rpc: string, args: (who: string) => Rec, fallback: string) => {
    const who = await deps.can(c, "fuel.settings");
    if (who instanceof Response) return who;
    const { error } = await db().rpc(rpc, args(who.id));
    if (error) {
      const r = refusal(error, fallback);
      return c.json({ error: r.message }, r.status);
    }
    return c.json({ ok: true });
  };

  app.get("/admin/jaa/settings", async (c) => {
    const who = await deps.can(c, "fuel.settings");
    if (who instanceof Response) return who;
    const { data, error } = await db().rpc("jaa_settings_get");
    if (error) return c.json({ error: refusal(error, "Couldn't load JAA settings.").message }, 500);
    return c.json(data as Rec);
  });

  app.put("/admin/jaa/settings", async (c) => {
    const p = settingsOf(await bodyOf(c));
    if (typeof p === "string") return c.json({ error: p }, 400);
    return await settings(c, "jaa_settings_save", (who) => ({ p, p_actor: who }), "Couldn't save. Nothing was changed.");
  });

  app.put("/admin/jaa/login", async (c) => {
    const b = await bodyOf(c);
    const username = text(b.username, 200);
    // A password may start or end with a space.
    const password = typeof b.password === "string" ? b.password : "";
    if (!username || !password || password.length > 200) return c.json({ error: "Type the JAA username and password." }, 400);
    return await settings(c, "jaa_login_save", (who) => ({ p_username: username, p_password: password, p_actor: who }), "Couldn't save the login. Nothing was changed.");
  });
  app.delete("/admin/jaa/login", (c) => settings(c, "jaa_login_forget", (who) => ({ p_actor: who }), "Couldn't remove the login. Nothing was changed."));
}

/** 1 to 500 pairs, no station twice on either side; anything else is refused whole. */
export function pairsOf(v: unknown): { place: string; site: string }[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 500) return null;
  const pairs = v.map((x) => ({ place: text((x as Rec)?.place, 80), site: text((x as Rec)?.site, 40) }));
  const once = (list: string[]) => new Set(list).size === list.length;
  return pairs.every((p) => PLACE_ID.test(p.place) && UUID.test(p.site)) && once(pairs.map((p) => p.place)) && once(pairs.map((p) => p.site.toLowerCase())) ? pairs : null;
}

const words = (v: unknown) => (Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 120) ? [...new Set(v as string[])] : null);
/** The settings, checked, or what's wrong with them. */
export function settingsOf(b: Rec): Rec | string {
  const bad = "These settings aren't right. Refresh the page and try again.";
  const days = Array.isArray(b.days) && b.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ? [...new Set(b.days as number[])] : null;
  if (days && !days.length) return "Pick at least one day.";
  if (typeof b.at_time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.at_time)) return "Pick a time.";
  const skip = [words(b.skip_fuels), words(b.skip_parishes), words(b.skip_companies)];
  if (!days || skip.includes(null) || typeof b.schedule_on !== "boolean" || typeof b.tell_failed !== "boolean") return bad;
  return { schedule_on: b.schedule_on, days, at_time: b.at_time, skip_fuels: skip[0], skip_parishes: skip[1], skip_companies: skip[2], tell_failed: b.tell_failed };
}
