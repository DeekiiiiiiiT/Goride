/**
 * Dominion Fuel revamp S5 — Gas-card programs (docs/plans/dominion-fuel-revamp.md §5.8).
 *
 * GET    /admin/fuel/gas-card-programs              fuel.view      every program: code, name, mode, status, card fee, companies (a count)
 * POST   /admin/fuel/gas-card-programs              fuel.settings  add (no id) or edit (id + reason)
 * POST   /admin/fuel/gas-card-programs/:id/status   fuel.settings  { status: active|paused, reason }
 * DELETE /admin/fuel/gas-card-programs/:id          fuel.settings  { reason } (body or ?reason=); refused while companies use it
 *
 * Programs live in places.gas_card_program (Roam Fleet reads the same table); the database functions
 * (places.gas_card_program_*) do the work and log every change with its reason.
 * Nothing here returns a company id, card number, driver or amount other than the program's card fee.
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { customerKeys, type FuelCan } from "./fuel_guard.ts";

type Rec = Record<string, unknown>;

export type GasCardProgram = {
  id: string;
  code: string;
  name: string;
  mode: "roam_managed" | "self_serve";
  status: "active" | "paused";
  card_fee: number | null;
  companies: number;
  updated_at: string | null;
};

const MODES = new Set(["roam_managed", "self_serve"]);
const STATUSES = new Set(["active", "paused"]);
const ID = /^[A-Za-z0-9_-]{1,80}$/;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Only the fields Dominion shows, whatever the database sends. */
export function programOf(row: Rec): GasCardProgram {
  const fee = row.card_fee;
  return {
    id: String(row.id ?? ""),
    code: String(row.code ?? ""),
    name: String(row.name ?? row.code ?? ""),
    mode: row.mode === "self_serve" ? "self_serve" : "roam_managed",
    status: row.status === "paused" ? "paused" : "active",
    card_fee: fee == null || fee === "" || !Number.isFinite(Number(fee)) ? null : Number(fee),
    companies: Math.max(0, Number(row.companies) || 0),
    updated_at: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

/** A database refusal is a sentence written for the owner; anything else is a plain fallback. */
function refusal(err: unknown, fallback: string): string {
  const message = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "";
  // Our own refusals are short sentences; never pass on SQL or stack text.
  if (message && message.length <= 200 && !/\b(sql|syntax|relation|function|column|permission denied|violates)\b/i.test(message)) return message;
  return fallback;
}

export function registerGasCardProgramsAdmin(
  app: Hono,
  deps: {
    admin: () => SupabaseClient;
    /** Database role + Dominion right, or a 403 (fuel_guard.ts). */
    can: FuelCan;
  },
) {
  const db = () => deps.admin().schema("places");

  /** Rule 8: refuse any answer that still carries customer data. */
  function send(c: { json: (b: unknown, s?: number, h?: Record<string, string>) => Response }, data: unknown, fallback: string): Response {
    if (customerKeys(data).length > 0) return c.json({ error: fallback }, 500);
    return c.json(data, 200, { "Cache-Control": "no-store" });
  }

  app.get("/admin/fuel/gas-card-programs", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    try {
      const { data, error } = await db().rpc("gas_card_program_list");
      if (error) throw error;
      const items = (Array.isArray(data) ? data : []).map((r) => programOf(r as Rec));
      return send(c, { items }, "Couldn't load gas-card programs.");
    } catch (err) {
      console.error("[gas-card-programs] list", err);
      return c.json({ error: "Couldn't load gas-card programs." }, 500);
    }
  });

  app.post("/admin/fuel/gas-card-programs", async (c) => {
    const who = await deps.can(c, "fuel.settings");
    if (who instanceof Response) return who;
    const body = ((await c.req.json().catch(() => ({}))) || {}) as Rec;
    const id = text(body.id, 80) || null;
    if (id && !ID.test(id)) return c.json({ error: "This program is gone. Refresh the list." }, 400);
    const code = text(body.code, 40).replace(/\D/g, "");
    if (!code) return c.json({ error: "Enter the JAA company code (digits)." }, 400);
    const name = text(body.name, 80);
    if (!name) return c.json({ error: "Enter a name." }, 400);
    const mode = String(body.mode ?? "");
    if (!MODES.has(mode)) return c.json({ error: "Pick a mode." }, 400);
    const status = String(body.status ?? "active");
    if (!STATUSES.has(status)) return c.json({ error: "Pick Active or Paused." }, 400);
    let fee: number | null = null;
    if (body.cardFee != null && body.cardFee !== "") {
      fee = Number(body.cardFee);
      if (!Number.isFinite(fee) || fee < 0) return c.json({ error: "The card fee must be J$0 or more." }, 400);
      if (fee > 1_000_000) return c.json({ error: "The card fee is too big." }, 400);
    }
    const reason = text(body.reason, 500);
    if (id && !reason) return c.json({ error: "Say why you are changing this program." }, 400);
    try {
      const { data, error } = await db().rpc("gas_card_program_save", {
        p_id: id,
        p_code: code,
        p_name: name,
        p_mode: mode,
        p_card_fee: fee,
        p_status: status,
        p_actor: who.id,
        p_reason: reason || null,
      });
      if (error) return c.json({ error: refusal(error, "Couldn't save the program. Nothing was changed.") }, 400);
      return send(c, { program: programOf((data || {}) as Rec) }, "Couldn't save the program.");
    } catch (err) {
      console.error("[gas-card-programs] save", err);
      return c.json({ error: "Couldn't save the program. Nothing was changed." }, 500);
    }
  });

  app.post("/admin/fuel/gas-card-programs/:id/status", async (c) => {
    const who = await deps.can(c, "fuel.settings");
    if (who instanceof Response) return who;
    const id = c.req.param("id");
    if (!ID.test(id)) return c.json({ error: "This program is gone. Refresh the list." }, 400);
    const body = ((await c.req.json().catch(() => ({}))) || {}) as Rec;
    const status = String(body.status ?? "");
    if (!STATUSES.has(status)) return c.json({ error: "Pick Active or Paused." }, 400);
    const reason = text(body.reason, 500);
    if (!reason) return c.json({ error: "Say why." }, 400);
    try {
      const { data, error } = await db().rpc("gas_card_program_set_status", { p_id: id, p_status: status, p_actor: who.id, p_reason: reason });
      if (error) return c.json({ error: refusal(error, "Couldn't change the status. Nothing was changed.") }, 400);
      return send(c, { program: programOf((data || {}) as Rec) }, "Couldn't change the status.");
    } catch (err) {
      console.error("[gas-card-programs] status", err);
      return c.json({ error: "Couldn't change the status. Nothing was changed." }, 500);
    }
  });

  app.delete("/admin/fuel/gas-card-programs/:id", async (c) => {
    const who = await deps.can(c, "fuel.settings");
    if (who instanceof Response) return who;
    const id = c.req.param("id");
    if (!ID.test(id)) return c.json({ error: "This program is gone. Refresh the list." }, 400);
    const body = ((await c.req.json().catch(() => ({}))) || {}) as Rec;
    const reason = text(body.reason, 500) || text(c.req.query("reason"), 500);
    if (!reason) return c.json({ error: "Say why." }, 400);
    try {
      const { error } = await db().rpc("gas_card_program_delete", { p_id: id, p_actor: who.id, p_reason: reason });
      if (error) return c.json({ error: refusal(error, "Couldn't delete the program. Nothing was changed.") }, 400);
      return send(c, { deleted: true }, "Couldn't delete the program.");
    } catch (err) {
      console.error("[gas-card-programs] delete", err);
      return c.json({ error: "Couldn't delete the program. Nothing was changed." }, 500);
    }
  });
}
