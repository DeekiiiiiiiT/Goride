/**
 * Dominion → Vehicles → Pending catalog: one job per car. The database works every step out from what is on file;
 * the only things saved here are "the owner started this car", "I can't find it" and "Not on this car".
 * No answer ever holds a person, a company, a plate or a chassis number. Plan: docs/plans/dominion-pending-catalog.md
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth } from "./rbac_middleware.ts";
import { guardRead, guardWrite } from "./catalog_research_routes.ts";

type Verb = (path: string, ...handlers: unknown[]) => void;
type RouteApp = { get: Verb; post: Verb; delete: Verb };

const PREFIX = "/make-server-37f42386/admin/car-jobs";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** "manual", "schedule", "main_page", or a key part's code such as FILT-OF. The database knows which are real. */
const WHAT_RE = /^[A-Za-z][A-Za-z_-]{1,29}$/;

/** Why the database said no, in words for the person who pressed the button. */
const REFUSED: Record<string, [string, 400 | 404 | 409]> = {
  no_car: ["This car isn't in the catalogue any more", 404],
  what: ["That isn't one of this car's things", 400],
  reason: ["Say why it isn't on this car", 400],
  have: ["This is on file already", 409],
  answer: ["This one has an answer waiting. Answer it first", 409],
  listed: ["A confirmed part is on file for this car. Take that part off first", 409],
  wider: ["This was set for more cars than this one", 409],
};

const bodyOf = async (c: Context) => ((await c.req.json().catch(() => null /* no body: each route says what is missing */)) ?? {}) as Record<string, unknown>;
const actorOf = (c: Context) => (c.get("rbacUser") as { userId?: string } | undefined)?.userId ?? null;

type Asked = { data?: unknown; error?: unknown };

export function registerCarJobRoutes(route: RouteApp, supabase: SupabaseClient): void {
  const handle = (guard: (c: Context) => Response | null, sorry: string, ask: (c: Context) => Promise<Asked | Response>) => async (c: Context) => {
    const denied = guard(c);
    if (denied) return denied;
    try {
      const got = await ask(c);
      if (got instanceof Response) return got;
      if (got.error) throw got.error;
      const refused = REFUSED[String((got.data as { refused?: string } | null)?.refused ?? "")];
      if (refused) return c.json({ error: refused[0], code: (got.data as { refused: string }).refused }, refused[1]);
      c.header("Cache-Control", "private, no-store");
      return c.json((got.data ?? { ok: true }) as Record<string, unknown>);
    } catch (error) {
      const e = (error ?? {}) as { code?: string; message?: string };
      console.error("[car-jobs] failed", e.code ?? "", e.message ?? error);
      return c.json({ error: sorry }, 500);
    }
  };
  const bad = (c: Context, error: string) => c.json({ error }, 400);
  const carOf = (c: Context) => { const id = String(c.req.param("id") ?? ""); return UUID_RE.test(id) ? id.toLowerCase() : ""; };
  const nameOf = (c: Context, name: string) => { const v = String(c.req.param(name) ?? ""); return WHAT_RE.test(v) ? v : ""; };
  /** A change to one car: which car, and which thing on it. */
  const change = (name: "what" | "part", ask: (c: Context, car: string, what: string) => Promise<Asked>) => async (c: Context) => {
    const car = carOf(c), what = nameOf(c, name);
    return car && what ? await ask(c, car, what) : bad(c, "Unknown car or part");
  };

  route.get(PREFIX, requireAuth(), handle(guardRead, "Could not read the cars", async (c) => {
    const list = String(c.req.query("list") ?? "needs");
    if (list !== "needs" && list !== "history") return bad(c, "Unknown list");
    return await supabase.rpc("car_jobs", { p_list: list, p_q: String(c.req.query("q") ?? "").trim().slice(0, 80) || null });
  }));
  // Before "/:id", so the word is never read as a car.
  route.get(`${PREFIX}/count`, requireAuth(), handle(guardRead, "Could not count the cars", async () => {
    const { data, error } = await supabase.rpc("car_jobs_waiting");
    return { data: { waiting: data }, error };
  }));
  route.get(`${PREFIX}/:id`, requireAuth(), handle(guardRead, "Could not read this car", async (c) => {
    const car = carOf(c);
    if (!car) return bad(c, "Unknown car");
    const got = await supabase.rpc("car_job", { p_car: car });
    return got.error || got.data ? got : c.json({ error: REFUSED.no_car[0], code: "no_car" }, 404);
  }));
  /** After an upload: does this book cover the car, and which other cars did it cover? */
  route.get(`${PREFIX}/:id/book/:manual`, requireAuth(), handle(guardRead, "Could not read this book", async (c) => {
    const car = carOf(c), manual = String(c.req.param("manual") ?? "");
    if (!car || !UUID_RE.test(manual)) return bad(c, "Unknown car or book");
    const got = await supabase.rpc("car_job_book", { p_car: car, p_manual: manual });
    return got.error || got.data ? got : c.json({ error: "This book isn't on file any more", code: "no_book" }, 404);
  }));

  route.post(PREFIX, requireAuth(), handle(guardWrite, "Couldn't start this car. Try again", async (c) => {
    const car = String((await bodyOf(c)).carId ?? "");
    return UUID_RE.test(car) ? await supabase.rpc("start_car_job", { p_car: car, p_actor: actorOf(c) }) : bad(c, "Pick a car first");
  }));
  route.post(`${PREFIX}/:id/gaps/:what`, requireAuth(), handle(guardWrite, "Couldn't save. Try again", change("what", async (c, car, what) =>
    await supabase.rpc("close_car_job_gap", { p_car: car, p_what: what, p_actor: actorOf(c) }))));
  route.delete(`${PREFIX}/:id/gaps/:what`, requireAuth(), handle(guardWrite, "Couldn't save. Try again", change("what", async (c, car, what) =>
    await supabase.rpc("open_car_job_gap", { p_car: car, p_what: what, p_actor: actorOf(c) }))));
  route.post(`${PREFIX}/:id/not-on-car/:part`, requireAuth(), handle(guardWrite, "Couldn't save. Try again", change("part", async (c, car, part) => {
    const { reason } = await bodyOf(c);
    return await supabase.rpc("set_part_not_on_car", { p_car: car, p_part: part, p_reason: typeof reason === "string" ? reason.trim().slice(0, 300) : "", p_actor: actorOf(c) });
  })));
  route.delete(`${PREFIX}/:id/not-on-car/:part`, requireAuth(), handle(guardWrite, "Couldn't save. Try again", change("part", async (c, car, part) =>
    await supabase.rpc("unset_part_not_on_car", { p_car: car, p_part: part, p_all: c.req.query("all") === "1", p_actor: actorOf(c) }))));
}
