/**
 * Dominion's waiting Fleet cars, and the answers: it's this car, it's a new version, or send it back with a reason
 * (docs/plans/dominion-pending-catalog.md, step 1). Staff see the car, never the company, the plate or the chassis number.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { guardRead, guardWrite } from "./catalog_research_routes.ts";
import { cantBe, checksOf, onlyFit } from "./catalog_version_match.ts";
import { flat, type CarRequest } from "./fleet_car_facts.ts";
import { readVersion } from "./plug_waiting_routes.ts";
import { OPEN_REQUEST } from "./vehicle_catalog_pending_queries.ts";
import { reportInBackground } from "../_shared/reportServerError.ts";

const PREFIX = "/make-server-37f42386/admin/fleet-waiting";
const TABLE = "vehicle_catalog_pending_requests";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAR = "id, make, model, year, trim_series, catalog_trim, body_type, generation, generation_code, chassis_code, engine_code, engine_displacement_cc, fuel_type, fuel, transmission, drivetrain, production_start_year, production_end_year";
type Row = Record<string, unknown>;
type Request = CarRequest & { id: string; organization_id: string; fleet_vehicle_id: string; status: string };

const REFUSED: Record<string, [string, 404 | 409 | 422 | 500]> = {
  missing: ["We couldn't find that car", 404],
  answered: ["Somebody already answered this one", 409],
  gone: ["That car isn't in the fleet any more", 409],
  no_car: ["That car isn't in the catalogue any more", 409],
  twin: ["That car is already in the catalogue. Choose it instead", 409],
  not_saved: ["The car wasn't saved. Try again", 500],
};

/** The parts of the outside world an answer touches, so the rules can be tried without them. */
export type FleetCars = {
  read: (fleetId: string) => Promise<Row | null>;
  save: (fleetId: string, car: Row, catalogId: string) => Promise<void>;
  after: (c: Context, fleetId: string, car: Row, catalogId: string) => Promise<void>;
};

const words = (v: unknown, most: number) => (typeof v === "string" ? v.replaceAll("\0", "").replace(/\s+/g, " ").trim().slice(0, most) : "");
/** Finds "CR-V" for "CRV" and "Mercedes-Benz" for "MERCEDES BENZ". It finds too many on purpose: the names are compared exactly after. */
const like = (v: string) => `%${[...flat(v)].join("%")}%`;
const isMatched = (car: Row) => Boolean(String(car.vehicle_catalog_id ?? "").trim()) && car.catalogStatus === "matched";

export function registerFleetWaitingRoutes(app: { get: Function; post: Function }, supabase: SupabaseClient, fleet: FleetCars) {
  const actor = (c: Context) => { const u = c.get("rbacUser") as { id?: string; userId?: string } | undefined; return u?.id ?? u?.userId ?? null; };
  const refuse = (c: Context, code: string) => { const [error, status] = REFUSED[code] ?? REFUSED.missing; return c.json({ error, code }, status); };
  const sent = async (c: Context): Promise<Row> => { try { const v = await c.req.json(); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
  const down = (c: Context, where: string, err: unknown) => { reportInBackground(err, { where: `fleet waiting: ${where}` }); return c.json({ error: "That didn't work. Try again" }, 500); };
  const live = () => supabase.from("vehicle_catalog").select(CAR).neq("status", "retired").is("retired_at", null).is("merged_into_id", null);

  /** The request behind a card, or why there is none. */
  async function requestOf(job: string): Promise<Request | "missing" | "answered"> {
    if (!UUID.test(job)) return "missing";
    const { data, error } = await supabase.from("catalog_research_job").select("pending_request_id").eq("id", job).eq("origin", "fleet").eq("job_type", "vehicle").maybeSingle();
    if (error) throw error;
    const id = (data as { pending_request_id?: string | null } | null)?.pending_request_id;
    if (!id) return "missing";
    const { data: row, error: failed } = await supabase.from(TABLE).select("*").eq("id", id).maybeSingle();
    if (failed) throw failed;
    if (!row) return "missing";
    return OPEN_REQUEST.includes((row as Request).status) ? row as Request : "answered";
  }
  /** Every catalogue car with this make and model name, however it's spelled. */
  async function sameName(make: string, model: string): Promise<Row[]> {
    const { data, error } = await live().ilike("make", like(make)).ilike("model", like(model)).order("production_start_year").limit(200);
    if (error) throw error;
    return ((data ?? []) as Row[]).filter((v) => flat(v.make) === flat(make) && flat(v.model) === flat(model));
  }
  const close = async (id: string) => { const { error } = await supabase.from(TABLE).update({ status: "superseded", updated_at: new Date().toISOString() }).eq("id", id).in("status", OPEN_REQUEST); if (error) throw error; };
  /** The Fleet car, still there, still the same company's, and still waiting. A request whose car isn't closes itself. */
  async function waitingCar(q: Request): Promise<Row | "gone" | "answered"> {
    const car = await fleet.read(q.fleet_vehicle_id);
    // An old car can have no company written on it; the request says whose it is.
    const ours = car && String(car.organizationId || q.organization_id) === q.organization_id;
    if (ours && !isMatched(car)) return car;
    await close(q.id);
    return ours ? "answered" : "gone";
  }
  /** Take the request for this answer. False when somebody else just did. */
  async function claim(id: string, catalogId: string, who: string | null): Promise<boolean> {
    const now = new Date().toISOString();
    const { data, error } = await supabase.from(TABLE).update({ status: "approved", resolved_vehicle_catalog_id: catalogId, resolved_by: who, resolved_at: now, updated_at: now }).eq("id", id).in("status", OPEN_REQUEST).select("id");
    if (error) throw error;
    return Boolean(data?.length);
  }
  /** Save the car for a request that was taken. If it doesn't save, the request waits again. */
  async function give(c: Context, q: Request, car: Row, catalogId: string): Promise<boolean> {
    try {
      await fleet.save(q.fleet_vehicle_id, car, catalogId);
    } catch (err) {
      reportInBackground(err, { where: "fleet waiting: save the car" });
      const { error } = await supabase.from(TABLE).update({ status: "pending", resolved_vehicle_catalog_id: null, resolved_by: null, resolved_at: null, updated_at: new Date().toISOString() })
        .eq("id", q.id).eq("status", "approved").eq("resolved_vehicle_catalog_id", catalogId);
      if (error) reportInBackground(error, { where: "fleet waiting: put the request back" });
      return false;
    }
    await fleet.after(c, q.fleet_vehicle_id, car, catalogId);
    return true;
  }
  /** Other waiting cars whose own details fit one catalogue car only, and it's this one. A problem here never undoes the answer. */
  async function others(c: Context, q: Request, catalogId: string, who: string | null): Promise<number> {
    let ready = 0;
    try {
      const cars = await sameName(q.proposed_make, q.proposed_model);
      const { data, error } = await supabase.from(TABLE).select("*").in("status", OPEN_REQUEST).neq("id", q.id).ilike("proposed_make", like(q.proposed_make)).ilike("proposed_model", like(q.proposed_model)).limit(200);
      if (error) throw error;
      for (const other of (data ?? []) as Request[]) {
        if (flat(other.proposed_make) !== flat(q.proposed_make) || flat(other.proposed_model) !== flat(q.proposed_model) || onlyFit(cars, other) !== catalogId) continue;
        const car = await waitingCar(other);
        if (typeof car === "string" || !(await claim(other.id, catalogId, who))) continue;
        if (await give(c, other, car, catalogId)) ready += 1;
      }
    } catch (err) {
      reportInBackground(err, { where: "fleet waiting: other cars" });
    }
    return ready;
  }
  const log = async (action: string, catalogId: string | null, job: string, who: string | null, more: Row = {}) => {
    const { error } = await supabase.from("dominion_audit_log").insert({ actor: who, action, table_name: catalogId ? "vehicle_catalog" : "catalog_research_job", row_id: catalogId ?? job, after: { job, ...more } });
    if (error) reportInBackground(error, { where: "fleet waiting: log" });
  };

  app.get(`${PREFIX}/:job`, async (c: Context) => {
    const denied = guardRead(c);
    if (denied) return denied;
    try {
      const q = await requestOf(c.req.param("job"));
      if (typeof q === "string") return refuse(c, q);
      const find = words(c.req.query("find"), 60);
      let cars: Row[];
      if (find) {
        // Any car of that make: what somebody types can be the model, the trim, the frame, the engine or a year.
        const { data, error } = await live().ilike("make", like(q.proposed_make)).order("model").order("production_start_year").limit(1000);
        if (error) throw error;
        const asked = find.toUpperCase().split(" ").map(flat).filter(Boolean);
        cars = ((data ?? []) as Row[]).filter((v) => { const all = flat([v.make, v.model, v.trim_series, v.catalog_trim, v.chassis_code, v.engine_code, v.production_start_year].join(" ")); return flat(v.make) === flat(q.proposed_make) && asked.every((w) => all.includes(w)); });
      } else cars = await sameName(q.proposed_make, q.proposed_model);
      const facts = q.proposed_facts ?? {};
      const choices = cars.map((v) => {
        const checks = checksOf(v, q);
        return {
          id: v.id, make: v.make, model: v.model, trim_name: [...new Set([v.catalog_trim, v.trim_series].filter(Boolean))].join(" ") || null, chassis_code: v.chassis_code ?? null, engine_code: v.engine_code ?? null,
          cc: v.engine_displacement_cc == null ? null : Number(v.engine_displacement_cc), fuel: v.fuel_type ?? v.fuel ?? null, from_year: v.production_start_year ?? null, to_year: v.production_end_year ?? null,
          checks: checks.map(({ what, ok }) => ({ what, ok })), cant_be: checks.some((k) => k.never),
        };
      }).sort((a, b) => Number(a.cant_be) - Number(b.cant_be) || b.checks.filter((k) => k.ok).length - a.checks.filter((k) => k.ok).length);
      return c.json({
        car: {
          job: c.req.param("job"), make: q.proposed_make, model: q.proposed_model, year: q.proposed_year, trim: q.proposed_trim_series, body: q.proposed_body_type,
          frame: facts.frame ?? null, vin_start: facts.vinStart ?? null, engine: facts.engineCode ?? null, cc: facts.cc ?? null, fuel: facts.fuel ?? null, gearbox: facts.gearbox ?? null, drive: facts.drive ?? null,
        },
        choices: choices.slice(0, 60),
      });
    } catch (err) { return down(c, "one", err); }
  });

  app.post(`${PREFIX}/:job/this-car`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    try {
      const { catalogId } = await sent(c), who = actor(c), job = c.req.param("job");
      if (typeof catalogId !== "string" || !UUID.test(catalogId)) return c.json({ error: "Choose the car" }, 422);
      const q = await requestOf(job);
      if (typeof q === "string") return refuse(c, q);
      const { data: chosen, error } = await live().eq("id", catalogId).maybeSingle();
      if (error) throw error;
      if (!chosen) return refuse(c, "no_car");
      const wrong = cantBe(chosen as Row, q);
      if (wrong) return c.json({ error: `That car doesn't fit: different ${wrong}. Nothing was saved`, code: "no_fit" }, 422);
      const car = await waitingCar(q);
      if (typeof car === "string") return refuse(c, car);
      if (!(await claim(q.id, catalogId, who))) return refuse(c, "answered");
      if (!(await give(c, q, car, catalogId))) return refuse(c, "not_saved");
      const more = await others(c, q, catalogId, who);
      await log("fleet_car_answered", catalogId, job, who, { ready: 1 + more });
      return c.json({ ready: 1 + more });
    } catch (err) { return down(c, "answer", err); }
  });

  app.post(`${PREFIX}/:job/new-version`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    try {
      const said = await sent(c), version = readVersion(said), who = actor(c), job = c.req.param("job");
      if (typeof version === "string") return c.json({ error: version }, 422);
      const q = await requestOf(job);
      if (typeof q === "string") return refuse(c, q);
      if (flat(version.make) !== flat(q.proposed_make)) return c.json({ error: "That's another maker. Send the car back if the make is wrong", code: "no_fit" }, 422);
      const wrong = cantBe({ make: version.make, chassis_code: version.chassis_code, engine_code: version.engine_code, engine_displacement_cc: version.cc, fuel_type: version.fuel, production_start_year: version.from_year, production_end_year: version.to_year }, q);
      if (wrong) return c.json({ error: `That doesn't match what the fleet sent: different ${wrong}. Nothing was saved`, code: "no_fit" }, 422);
      const car = await waitingCar(q);
      if (typeof car === "string") return refuse(c, car);
      const { data, error } = await supabase.rpc("add_fleet_car_version", { p_request: q.id, p_car: version, p_actor: who });
      if (error) throw error;
      const got = (data ?? {}) as { id?: string; refused?: string };
      if (got.refused || !got.id) return refuse(c, got.refused ?? "missing");
      if (!(await give(c, q, car, got.id))) return c.json({ error: "The version was added, but the car wasn't saved. Choose it and try again", code: "not_saved" }, 500);
      const more = await others(c, q, got.id, who);
      await log("fleet_car_new_version", got.id, job, who, { ready: 1 + more });
      return c.json({ ready: 1 + more });
    } catch (err) { return down(c, "new version", err); }
  });

  /** Nothing can be chosen from what they gave. They see the reason and can put the car right. */
  app.post(`${PREFIX}/:job/send-back`, async (c: Context) => {
    const denied = guardWrite(c);
    if (denied) return denied;
    try {
      const reason = words((await sent(c)).reason, 300), who = actor(c), job = c.req.param("job");
      if (reason.length < 3) return c.json({ error: "Say what they need to check" }, 422);
      const q = await requestOf(job);
      if (typeof q === "string") return refuse(c, q);
      const now = new Date().toISOString();
      const { data, error } = await supabase.from(TABLE).update({ status: "rejected", rejection_reason: reason, resolved_by: who, resolved_at: now, updated_at: now }).eq("id", q.id).in("status", OPEN_REQUEST).select("id");
      if (error) throw error;
      if (!data?.length) return refuse(c, "answered");
      await log("fleet_car_sent_back", null, job, who, { reason });
      return c.json({ sent_back: true });
    } catch (err) { return down(c, "send back", err); }
  });
}
