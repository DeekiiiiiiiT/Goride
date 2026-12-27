/**
 * Dominion → Routes → Transport Authority (docs/plans/transport-authority-updates.md §8).
 *
 * GET  /admin/ta                fuel.view      when it was last checked, how many are waiting, the notices
 * GET  /admin/ta/:part          fuel.view      prices | routes | look | later: 50 at a time; area, q, skip
 * POST /admin/ta/check          stations.edit  check now. { more: true }: carry on with the notices still to read
 * POST /admin/ta/use            stations.edit  { keys } or { all: part, area, q, seen }. Only the owner's yes changes a fare people see
 * POST /admin/ta/not-now        stations.edit  { keys }
 * POST /admin/ta/town           stations.edit  { key, town }
 * POST /admin/ta/held/:id       stations.edit  { use }
 * POST /admin/ta/setting        stations.edit  { on }
 * POST /jobs/ta-check           cron secret
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { CronAuthResult } from "../_shared/authorizeCronOrServiceRole.ts";
import type { FuelCan } from "./fuel_guard.ts";
import { ask, bodyOf, desk, isOwner, Say, UUID, words } from "./routes_admin.ts";
import { checkOnce } from "./ta_pull.ts";

export type TaDeps = { admin: () => SupabaseClient; can: FuelCan; cron: (req: Request) => Promise<CronAuthResult> };
const PARTS = new Set(["prices", "routes", "look", "later"]);
const readKeys = (v: unknown): string[] => {
  if (!Array.isArray(v) || !v.length || v.length > 2000 || v.some((k) => typeof k !== "string" || !k || k.length > 300)) throw new Say("Choose at least one");
  return [...new Set(v as string[])];
};

export function registerTaAdmin(app: Hono, deps: TaDeps) {
  const on = desk(deps);
  app.get("/admin/ta", on("fuel.view", "Couldn't get this. Try again", (_c, sb) => ask(sb, "places", "ta_home", {})));
  app.get("/admin/ta/:part", on("fuel.view", "Couldn't get this. Try again", (c, sb) => {
    const part = c.req.param("part"), skip = Number(c.req.query("skip") || 0);
    if (!PARTS.has(part)) throw new Say("That page is gone", 404);
    if (!Number.isInteger(skip) || skip < 0 || skip > 100_000) throw new Say("Try again");
    return ask(sb, "places", "ta_list", { p_part: part, p_area: words(c.req.query("area"), 80), p_words: words(c.req.query("q"), 80), p_skip: skip });
  }));
  app.post("/admin/ta/check", on("stations.edit", "The check didn't work. Nothing was changed", async (c, sb, who) => checkOnce(sb, who.id, !(await bodyOf(c)).more)));
  app.post("/admin/ta/use", on("stations.edit", "Couldn't save. Nothing was changed", async (c, sb, who) => {
    const body = await bodyOf(c), all = body.all === undefined ? null : words(body.all, 20);
    if (all !== null && !PARTS.has(all)) throw new Say("Try again");
    return ask(sb, "places", "ta_use", { p_actor: who.id, p_owner: isOwner(who), p_keys: all === null ? readKeys(body.keys) : null, p_part: all, p_area: words(body.area, 80), p_words: words(body.q, 80), p_seen: words(body.seen, 64) });
  }));
  app.post("/admin/ta/not-now", on("stations.edit", "Couldn't save. Nothing was changed", async (c, sb, who) => { await ask(sb, "places", "ta_not_now", { p_actor: who.id, p_keys: readKeys((await bodyOf(c)).keys) }); }));
  app.post("/admin/ta/town", on("stations.edit", "Couldn't save. Nothing was changed", async (c, sb, who) => { const b = await bodyOf(c); await ask(sb, "places", "ta_town", { p_actor: who.id, p_key: readKeys([b.key])[0], p_town: words(b.town, 40) }); }));
  app.post("/admin/ta/held/:id", on("stations.edit", "Couldn't save. Nothing was changed", async (c, sb, who) => {
    const id = c.req.param("id"), use = (await bodyOf(c)).use;
    if (!UUID.test(id) || typeof use !== "boolean") throw new Say("These changed. Look again", 409);
    await ask(sb, "places", "ta_held", { p_actor: who.id, p_source: id, p_use: use });
  }));
  app.post("/admin/ta/setting", on("stations.edit", "Couldn't save. Nothing was changed", async (c, sb) => {
    const value = (await bodyOf(c)).on;
    if (typeof value !== "boolean") throw new Say("Try again");
    await ask(sb, "places", "ta_switch", { p_on: value });
  }));
  app.post("/jobs/ta-check", async (c) => {
    const auth = await deps.cron(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      const done = await checkOnce(deps.admin(), null, false);
      // Not a 200 once it has run out of tries, so Health says so.
      return c.json(done, done.failing ? 502 : 200);
    } catch (err) {
      if ((err as { code?: string }).code === "PT409") return c.json({ outcome: "running" }, 202);
      console.error("[ta] check", (err as { code?: string }).code || (err as Error).name);
      return c.json({ error: "The check didn't work" }, 500);
    }
  });
}
