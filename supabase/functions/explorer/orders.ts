/** Ordering a mechanic's service, the customer's side. Plan: docs/plans/plug-mechanics.md §8. The rules are in the database (partners.plug_place_order). */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { z } from "https://deno.land/x/zod@v3.24.2/mod.ts";
import { type OrderFiles, storePair, type Stored, withLinks } from "../_shared/orderPhotos.ts";
import { BAD_PHOTO, readPhoto } from "../_shared/photoPair.ts";
import { answerFor, type HoldsDeps } from "./holds.ts";

type Refusal = { code?: string; message?: string; details?: string | null };
const OOPS = "Something went wrong. Try again.";
const id = z.string().uuid();
// deno-lint-ignore no-control-regex
const oneLine = (max: number, min: number, tooShort: string) => z.string().transform((v) => v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()).pipe(z.string().min(min, tooShort).max(max, `Use ${max} letters or fewer`));
const money = z.number().min(0).max(9_999_999.99);
/** A moment with its zone, on the hour or not: the database checks which hours there are. */
const moment = z.string().datetime({ offset: true });
export const AREAS = ["engine", "brakes", "tyres", "steering", "lights", "ac", "gearbox", "leak", "warning_light", "wont_start", "noise", "other"] as const;

export const orderBody = z.object({
  place: z.string().min(1).max(100),
  size: z.enum(["car", "suv", "pickup"]),
  /** The price on their screen. Empty: it comes after a look. */
  services: z.array(z.object({ service: z.string().regex(/^[a-z_]{2,40}$/), price: money.nullable() }).strict()).max(5, "5 services at most").refine((v) => new Set(v.map((s) => s.service)).size === v.length, "Each service once"),
  car: z.union([
    z.object({ vehicleId: id }).strict(),
    z.object({
      make: oneLine(60, 1, "Pick the make"), model: oneLine(60, 1, "Pick the model"), year: z.number().int().min(1950).max(new Date().getFullYear() + 2).nullable(),
      plate: z.string().trim().max(20, "Use 20 letters or fewer").regex(/^[A-Za-z0-9 -]*$/, "Check the plate").nullable(),
    }).strict(),
  ]),
  at: moment,
  name: oneLine(60, 2, "Type your name"),
  phone: z.string().trim().min(5, "Type your phone number").max(30, "Check this phone number").regex(/^\+?[\d\s().-]+$/, "Check this phone number"),
  problem: z.object({
    area: z.enum(AREAS),
    // deno-lint-ignore no-control-regex
    words: z.string().transform((v) => v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim()).pipe(z.string().min(5, "Say a little more").max(500, "Use 500 letters or fewer")),
    canDrive: z.boolean(),
    photos: z.array(id).max(4, "4 photos at most").refine((v) => new Set(v).size === v.length, "The same photo was sent twice").default([]),
  }).strict().nullable(),
  fee: money.nullable(),
}).strict().refine((v) => v.services.length > 0 || v.problem !== null, { message: "Pick at least one service", path: ["services"] });
const timeBody = z.union([z.object({ at: moment }).strict(), z.object({ yes: z.boolean(), offer: moment }).strict()]);

/** What they ticked, and the total on their screen. */
const answerBody = z.object({ yes: z.array(id).max(12), total: money }).strict();
/** Something's wrong (R49). The database says until when. */
const REASONS = ["charged_more", "not_done", "damaged", "not_safe", "rude", "other"] as const;
export const reportBody = z.object({ reason: z.enum(REASONS), words: z.string().transform((v) => v.trim()).pipe(z.string().max(500, "Use 500 letters or fewer")).nullish().transform((v) => v || null) }).strict()
  .refine((v) => v.reason !== "other" || v.words, { message: "Say what went wrong", path: ["words"] });
const MAX_PHOTO_BODY = 2 * 1024 * 1024;

export function registerOrders(app: Hono, deps: HoldsDeps & { files: () => OrderFiles }) {
  const run = (what: (c: Context, sb: SupabaseClient, user: User) => Promise<Response>) => async (c: Context) => {
    c.header("Cache-Control", "no-store");
    let user: User;
    try { user = await deps.who(c); } catch (err) {
      const why = err instanceof Error ? err.message : "";
      if (why === "Sign in required") return c.json({ code: "signed_out", error: why }, 401);
      if (why.startsWith("This account can't")) return c.json({ code: "no_account", error: why }, 403);
      console.error("[orders] sign-in check failed");
      return c.json({ code: "try_again", error: OOPS }, 503);
    }
    try { return await what(c, deps.admin(), user); } catch (err) {
      const { status, body } = answerFor(err as Refusal);
      return c.json(body, status as 400);
    }
  };
  const call = async <T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.schema("partners").rpc(fn, args);
    if (error) throw error;
    return data as T;
  };
  /** The request's own key, with a print of what it asks for: a repeat gets the first answer, never a second order. */
  const key = async (c: Context, asked: string | Uint8Array): Promise<string | null> => {
    const k = (c.req.header("Idempotency-Key") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(k)) return null;
    const d = await crypto.subtle.digest("SHA-256", typeof asked === "string" ? new TextEncoder().encode(`${c.req.path}\n${asked}`) : asked as BufferSource);
    return `${k}|${Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32)}`;
  };
  const missing = (c: Context) => c.json({ code: "not_found", error: "We couldn't find that." }, 404);
  const parsed = async (c: Context): Promise<{ text: string; sent: unknown }> => {
    const text = await c.req.text();
    let sent: unknown = null;
    if (text.length <= 16_384) try { sent = JSON.parse(text); } catch { /* refused by the check that follows */ }
    return { text, sent };
  };

  app.post("/orders", run(async (c, sb, user) => {
    const { text, sent } = await parsed(c), got = orderBody.safeParse(sent);
    if (!got.success) {
      const errors: Record<string, string> = {};
      // In a choice between two kinds of car, the parts of each are inside.
      const all = got.error.issues.flatMap((i) => i.code === "invalid_union" ? i.unionErrors.flatMap((u) => u.issues) : [i]);
      for (const i of all) if (i.code !== "unrecognized_keys") errors[String(i.path[0] === "car" || i.path[0] === "problem" ? i.path[1] ?? i.path[0] : i.path[0] ?? "")] ??= i.message;
      return c.json({ code: "invalid", error: errors.name || errors.phone || errors.words || errors.services || "Check what you typed and try again.", fieldErrors: errors }, 422);
    }
    const k = await key(c, text);
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    if (!(await deps.hit(sb, user.id, "order", 60))) return c.json({ code: "too_many", error: "Too many tries this hour. Call the shop." }, 429);
    await deps.profile(sb, user);
    return c.json(await call<{ id: string; code: string }>(sb, "plug_place_order", { p_user: user.id, d: got.data, p_key: k }), 201);
  }));
  /** Before the order is sent. Ones never sent in an order are deleted within a day. */
  app.post("/order-photos", run(async (c, sb, user) => {
    const tooBig = () => c.json({ code: "photo_too_big", error: BAD_PHOTO.photo_too_big }, 413);
    if (Number(c.req.header("content-length") ?? 0) > MAX_PHOTO_BODY) return tooBig();
    if (!(await deps.hit(sb, user.id, "order_photo", 40))) return c.json({ code: "too_many", error: "That's a lot of photos. Try again in a while." }, 429);
    const sent = new Uint8Array(await c.req.arrayBuffer());
    if (sent.length > MAX_PHOTO_BODY) return tooBig();
    const photo = readPhoto(sent);
    if ("bad" in photo) return photo.bad === "photo_too_big" ? tooBig() : c.json({ code: photo.bad, error: BAD_PHOTO[photo.bad] }, 422);
    const k = await key(c, sent);
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    const at = await call<{ done: boolean; photoId: string; big: string; small: string }>(sb, "start_job_photo", {
      p_actor: user.id, p_business: null, p_order: null, p: { big: photo.big.ext, small: photo.small.ext, width: photo.big.width, height: photo.big.height, bytes: sent.length - 4 }, p_key: k,
    });
    if (!at.done) try { await storePair(deps.files(), at, photo); } catch (e) {
      console.error("[orders] photo not stored", at.photoId, e instanceof Error ? e.message : "unknown");
      return c.json({ code: "photos_down", error: "Photos can't be saved right now. Try again." }, 503);
    }
    return c.json(await withLinks(deps.files, { photo: await call<Stored>(sb, "finish_job_photo", { p_actor: user.id, p_photo: at.photoId }) }), 201);
  }));
  app.get("/orders", run(async (c, sb, user) => {
    const before = moment.optional().safeParse(c.req.query("before") || undefined);
    if (!before.success) return c.json({ code: "invalid", error: OOPS }, 422);
    const rows = await call<unknown[]>(sb, "plug_my_orders", { p_user: user.id, p_after: before.data ?? null });
    return c.json({ rows, more: rows.length === 20 });
  }));
  app.get("/orders/:id", run(async (c, sb, user) => {
    const order = id.safeParse(c.req.param("id"));
    if (!order.success) return missing(c);
    const [row] = await call<unknown[]>(sb, "plug_my_orders", { p_user: user.id, p_order: order.data });
    return row ? c.json({ order: await withLinks(deps.files, row) }) : missing(c);
  }));
  app.post("/orders/:id/prices/:list", run(async (c, sb, user) => {
    const order = id.safeParse(c.req.param("id")), list = id.safeParse(c.req.param("list"));
    if (!order.success || !list.success) return missing(c);
    const { text, sent } = await parsed(c), got = answerBody.safeParse(sent);
    if (!got.success) return c.json({ code: "invalid", error: "Check what you picked and try again." }, 422);
    const k = await key(c, text);
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    return c.json(await call<{ id: string }>(sb, "plug_answer_prices", { p_user: user.id, p_order: order.data, p_quote: list.data, d: got.data, p_key: k }));
  }));
  app.post("/orders/:id/report", run(async (c, sb, user) => {
    const order = id.safeParse(c.req.param("id"));
    if (!order.success) return missing(c);
    const { text, sent } = await parsed(c), got = reportBody.safeParse(sent);
    if (!got.success) {
      const words = got.error.issues.find((i) => i.path[0] === "words")?.message;
      return c.json({ code: "invalid", error: words || "Pick what went wrong.", ...(words ? { fieldErrors: { words } } : {}) }, 422);
    }
    const k = await key(c, text);
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    return c.json(await call<{ id: string }>(sb, "plug_report_order", { p_user: user.id, p_order: order.data, d: got.data, p_key: k }), 201);
  }));
  const step = (name: string, d: (c: Context) => Promise<{ text: string; d: unknown } | null>) => run(async (c, sb, user) => {
    const order = id.safeParse(c.req.param("id"));
    if (!order.success) return missing(c);
    const sent = await d(c);
    if (!sent) return c.json({ code: "invalid", error: "Check what you picked and try again." }, 422);
    const k = await key(c, sent.text);
    if (!k) return c.json({ code: "request_key", error: OOPS }, 422);
    return c.json(await call<{ id: string }>(sb, "plug_order_step", { p_user: user.id, p_order: order.data, p_step: name, d: sent.d, p_key: k }));
  });
  const nothing = () => Promise.resolve({ text: "", d: {} });
  app.post("/orders/:id/cancel", step("cancel", nothing));
  app.post("/orders/:id/have-car", step("have_car", nothing));
  app.post("/orders/:id/time", step("time", async (c) => {
    const { text, sent } = await parsed(c), got = timeBody.safeParse(sent);
    return got.success ? { text, d: got.data } : null;
  }));
}
