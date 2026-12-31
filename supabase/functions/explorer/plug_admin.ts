/** Roam Plug Admin: who may open it, invites and its log. Plan: docs/plans/plug-admin.md §4 and §8. The rules are in the database (explorer.plug_*). Answers look like the Partners server's: { code, message }. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { z } from "https://deno.land/x/zod@v3.24.2/mod.ts";
import { jwtAssuranceLevel } from "../_shared/productAdmin.ts";
import { type OrderFiles, withLinks } from "../_shared/orderPhotos.ts";
import { type Mail, PARTNERS_APP_URL, type Sent } from "../partners/email.ts";
import { appBody, audience, contactBody, country, messageBody, messageMail, type Say, scansBody, SECTIONS, sectionBody, type SenderDeps, sendMessages, version } from "./plug_messages.ts";

export type PlugAdminDeps = {
  admin: () => SupabaseClient; who: (c: Context) => Promise<User>; sendMail: (m: Mail) => Promise<Sent>; appUrl?: string; plugUrl?: string; partnersUrl?: string;
  /** Photos of an order someone complained about. */ files?: () => OrderFiles;
  push?: SenderDeps["push"]; /** The database's own timer. */ cron?: (req: Request) => Promise<{ ok: true } | { ok: false; error: string; status: 401 | 403 | 500 | 503 }>;
};
type Refusal = { code?: string; message?: string; details?: string | null };
const OOPS = "Something went wrong. Try again.";
export const PLUG_URL = "https://roamplug.app";
export const PLUG_ADMIN_URL = "https://roamplug.app/admin";

const id = z.string().uuid();
const access = z.enum(["owner", "support", "viewer"]);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v));
const token = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/i) }).strict();
export const inviteBody = z.object({ email: z.string().trim().max(254, "Check this email").email("Check this email"), access }).strict();
export const logQuery = z.object({
  who: id.optional(), kind: z.enum(["business", "shop", "photo", "part", "staff", "person", "message", "settings", "order"]).optional(), from: day.optional(), to: day.optional(), business: id.optional(),
  beforeAt: z.string().max(40).regex(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?([+-]\d\d(:?\d\d)?|Z)$/).optional(), beforeId: z.string().regex(/^[ap][0-9a-f-]{1,40}$/).optional(), limit: z.coerce.number().int().min(1).max(200).optional(),
}).strict().refine((v) => !v.beforeAt === !v.beforeId);
const at = z.string().max(40).regex(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?([+-]\d\d(:?\d\d)?|Z)$/);
export const peopleQuery = z.object({ q: z.string().trim().min(3, "Type 3 letters or more").max(120).optional(), state: z.enum(["active", "suspended"]).optional(), beforeAt: at.optional(), beforeId: id.optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).strict().refine((v) => !v.beforeAt === !v.beforeId);
export const suspendBody = z.object({ reason: z.enum(["fake_places", "rude", "wrong_reports", "asked"]) }).strict();
const days = z.enum(["7", "30", "90"]).default("30").transform(Number);
const wantedKey = z.string().min(1).max(200);
const page = { beforeAt: at.optional(), beforeId: id.optional(), limit: z.coerce.number().int().min(1).max(100).optional() };
/** An order's number as people say it: 482 113. */
export const ordersQuery = z.object({ show: z.enum(["all", "waiting", "at_shop", "done", "ended"]).default("all"), code: z.string().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{6}$/, "Type all 6 numbers")).optional(), ...page }).strict().refine((v) => !v.beforeAt === !v.beforeId);
export const complaintsQuery = z.object({ show: z.enum(["open", "closed"]).default("open"), ...page }).strict().refine((v) => !v.beforeAt === !v.beforeId);
const note = z.string().trim().max(2000, "Check the note: 2,000 letters at most");
export const noteBody = z.object({ note }).strict();
export const closeBody = z.object({ outcome: z.enum(["sorted", "shop_fault", "not_shop", "cant_tell", "withdrawn"]), note: note.optional() }).strict();
export const wantedQuery = z.object({ days, after: wantedKey.optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).strict();

export function answerFor(e: Refusal): { status: number; body: Record<string, unknown> } {
  const status = /^PT(4\d\d)$/.exec(e.code ?? "")?.[1];
  if (status) {
    let extra: Record<string, unknown> = {};
    try { extra = JSON.parse(e.details || "{}"); } catch { /* no details */ }
    return { status: Number(status), body: { code: "refused", ...extra, message: e.message || OOPS } };
  }
  if (["23505", "40P01", "55P03", "40001"].includes(e.code ?? "")) return { status: 409, body: { code: "busy", message: "Someone else changed this just now. Try again." } };
  console.error("[plug-admin] database error", e.code ?? "", e.message ?? "");
  return { status: 500, body: { code: "server_error", message: OOPS } };
}

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ROLE = { owner: "Owner", support: "Support", viewer: "Viewer" };
/** The token sits after the #, so it never reaches a web server's logs. */
export function staffInviteMail(i: { email: string; access: keyof typeof ROLE; by: string }, secret: string, appUrl: string): Mail {
  const link = `${appUrl.replace(/\/$/, "")}/invite#${secret}`;
  const by = i.by.replace(/[\r\n\t]+/g, " ").trim();
  const last = "The link works for 7 days, only for this email address. If you don't work at Roam, ignore this email.";
  return {
    to: i.email, as: "Roam Plug Admin", subject: "You're invited to Roam Plug Admin",
    text: `${by} invited you to Roam Plug Admin as ${ROLE[i.access]}.\n\nAccept the invite: ${link}\n\n${last}`,
    html: `<p>${html(by)} invited you to <strong>Roam Plug Admin</strong> as ${ROLE[i.access]}.</p>` +
      `<p><a href="${html(link)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#3730c9;color:#ffffff;text-decoration:none">Accept the invite</a></p><p>${html(last)}</p>`,
  };
}

/** The token sits after the #, so it never reaches a web server's logs. It opens the website's own page, in any browser: nothing has to be kept from before. */
export function passwordMail(to: string, secret: string, plugUrl: string): Mail {
  const link = `${plugUrl.replace(/\/$/, "")}/password#reset=${encodeURIComponent(secret)}`;
  const first = "Roam support sent you this so you can choose a new password.", last = "The link works once, for an hour. If you didn't ask for it, you can ignore this email.";
  return {
    to, as: "Roam Plug", subject: "Choose a new Roam Plug password", text: `${first}\n\nChoose a new password: ${link}\n\n${last}`,
    html: `<p>${first}</p><p><a href="${html(link)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#3730c9;color:#ffffff;text-decoration:none">Choose a new password</a></p><p>${html(last)}</p>`,
  };
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");

export function registerPlugAdmin(app: Hono, deps: PlugAdminDeps) {
  const rpc = async <T>(schema: string, fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await deps.admin().schema(schema).rpc(fn, args);
    if (error) throw error;
    return data as T;
  };
  const call = <T = Record<string, unknown>>(fn: string, args: Record<string, unknown>) => rpc<T>("explorer", fn, args);
  const refuse = (status: number, code: string, message: string): Refusal => ({ code: `PT${status}`, message, details: JSON.stringify({ code }) });
  type Door = "signed-in" | "second-step" | "staff";
  /** staff: Roam staff with the second step. The two others are for someone opening an invite. */
  const run = (door: Door, what: (c: Context, user: User) => Promise<Response>) => async (c: Context) => {
    c.header("Cache-Control", "no-store");
    let user: User;
    try { user = await deps.who(c); } catch (err) {
      if (err instanceof Error && err.message === "Sign in required") return c.json({ code: "signed_out", message: "Please sign in again." }, 401);
      console.error("[plug-admin] sign-in check failed");
      return c.json({ code: "try_again", message: OOPS }, 503);
    }
    try {
      if (door === "staff" && !(await call<string | null>("staff_access", { p_user: user.id }))) throw refuse(403, "not_roam_staff", "This page is for Roam staff.");
      if (door !== "signed-in" && jwtAssuranceLevel(c.req.header("Authorization") ?? "") !== "aal2") throw refuse(403, "mfa_required", "Type the 6 numbers first.");
      return await what(c, user);
    } catch (err) {
      const { status, body } = answerFor(err as Refusal);
      if (body.retryAfter) c.header("Retry-After", String(body.retryAfter));
      return c.json(body, status as 400);
    }
  };
  const read = async <S extends z.ZodTypeAny>(c: Context, schema: S): Promise<{ data: z.infer<S>; text: string }> => {
    const text = await c.req.text();
    let sent: unknown = null;
    if (text.length <= 4096) try { sent = JSON.parse(text || "{}"); } catch { /* refused below */ }
    return { data: check(schema, sent), text };
  };
  const check = <S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> => {
    const r = schema.safeParse(value);
    if (r.success) return r.data;
    const first = r.error.issues[0];
    throw refuse(422, "invalid", /^(Check|Type)/.test(first?.message ?? "") ? first.message : "Check what you typed and try again.");
  };
  const param = (c: Context) => {
    const r = id.safeParse(c.req.param("id"));
    if (!r.success) throw refuse(404, "not_found", "We couldn't find that.");
    return r.data;
  };
  /** The request's own key, with a print of what it asks for: a repeat gets the first answer. */
  const key = async (c: Context, asked = ""): Promise<string> => {
    const k = (c.req.header("Idempotency-Key") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(k)) throw refuse(422, "request_key", OOPS);
    return `${k}|${(await sha256(`${c.req.method} ${c.req.path}\n${asked}`)).slice(0, 32)}`;
  };
  /** Sends the newest link once. A repeat of the same request says whether the first one went out. */
  const mail = async (inviteId: string, secret: string, hash: string): Promise<boolean> => {
    const i = await call<Parameters<typeof staffInviteMail>[0] | null>("plug_invite_mail", { p_invite: inviteId, p_token_hash: hash });
    if (!i) return await call<boolean>("plug_invite_sent", { p_invite: inviteId, p_token_hash: null });
    if (await deps.sendMail(staffInviteMail(i, secret, deps.appUrl || PLUG_ADMIN_URL)) !== "sent") return false;
    return await call<boolean>("plug_invite_sent", { p_invite: inviteId, p_token_hash: hash });
  };

  // Also for someone who isn't staff: the app then shows the right page.
  app.get("/plug-admin/me", run("signed-in", async (c, user) => c.json({
    id: user.id, email: user.email ?? "", secondStep: jwtAssuranceLevel(c.req.header("Authorization") ?? "") === "aal2", ...(await call<Record<string, unknown>>("plug_admin_me", { p_actor: user.id })),
  })));
  app.get("/plug-admin/staff", run("staff", async (c, user) => c.json(await call("plug_staff", { p_actor: user.id }))));
  app.post("/plug-admin/staff/invite", run("staff", async (c, user) => {
    const { data, text } = await read(c, inviteBody);
    const secret = newToken(), hash = await sha256(secret);
    const { inviteId } = await call<{ inviteId: string }>("plug_invite", { p_actor: user.id, p_email: data.email, p_access: data.access, p_token_hash: hash, p_key: await key(c, text) });
    return c.json({ inviteId, emailSent: await mail(inviteId, secret, hash) }, 201);
  }));
  app.post("/plug-admin/staff/invites/:id/resend", run("staff", async (c, user) => {
    const secret = newToken(), hash = await sha256(secret);
    const { inviteId } = await call<{ inviteId: string }>("plug_resend_invite", { p_actor: user.id, p_invite: param(c), p_token_hash: hash, p_key: await key(c) });
    return c.json({ inviteId, emailSent: await mail(inviteId, secret, hash) });
  }));
  app.delete("/plug-admin/staff/invites/:id", run("staff", async (c, user) => c.json(await call("plug_cancel_invite", { p_actor: user.id, p_invite: param(c), p_key: await key(c) }))));
  // The two calls for someone who isn't staff yet. Guessing a token is hopeless; the limit stops hammering.
  app.post("/plug-admin/staff/look", run("signed-in", async (c, user) => {
    const { data } = await read(c, token);
    const wait = await rpc<number | null>("partners", "take_token", { p_key: `plug-look:${user.id}`, p_max: 60, p_window_seconds: 3600 });
    if (wait != null) throw { ...refuse(429, "too_many", "Too many tries. Wait a while, then try again."), details: JSON.stringify({ code: "too_many", retryAfter: wait }) };
    return c.json(await call("plug_look_invite", { p_actor: user.id, p_token_hash: await sha256(data.token.toLowerCase()) }));
  }));
  app.post("/plug-admin/staff/accept", run("second-step", async (c, user) => {
    const { data, text } = await read(c, token);
    return c.json(await call("plug_accept_invite", { p_actor: user.id, p_token_hash: await sha256(data.token.toLowerCase()), p_key: await key(c, text) }));
  }));
  app.patch("/plug-admin/staff/:id", run("staff", async (c, user) => {
    const { data, text } = await read(c, z.object({ access }).strict());
    return c.json(await call("plug_set_staff", { p_actor: user.id, p_user: param(c), p_access: data.access, p_key: await key(c, text) }));
  }));
  app.delete("/plug-admin/staff/:id", run("staff", async (c, user) => c.json(await call("plug_set_staff", { p_actor: user.id, p_user: param(c), p_access: null, p_key: await key(c) }))));

  app.get("/plug-admin/log", run("staff", async (c, user) => {
    const f = check(logQuery, c.req.query());
    return c.json(await call("plug_log", {
      p_actor: user.id, p_who: f.who ?? null, p_kind: f.kind ?? null, p_from: f.from ?? null, p_to: f.to ?? null, p_business: f.business ?? null,
      p_before_at: f.beforeAt ?? null, p_before_id: f.beforeId ?? null, p_limit: f.limit ?? null,
    }));
  }));
  // People. Only what the plan's rule 1 allows, and every search and every person opened is in the log.
  app.get("/plug-admin/people", run("staff", async (c, user) => {
    const f = check(peopleQuery, c.req.query());
    return c.json(await call("plug_people", { p_actor: user.id, p_q: f.q ?? null, p_state: f.state ?? null, p_before_at: f.beforeAt ?? null, p_before_id: f.beforeId ?? null, p_limit: f.limit ?? null }));
  }));
  app.get("/plug-admin/people/:id", run("staff", async (c, user) => c.json(await call("plug_person", { p_actor: user.id, p_user: param(c) }))));
  app.post("/plug-admin/people/:id/suspend", run("staff", async (c, user) => {
    const { data, text } = await read(c, suspendBody);
    return c.json(await call("plug_suspend", { p_actor: user.id, p_user: param(c), p_reason: data.reason, p_key: await key(c, text) }));
  }));
  app.post("/plug-admin/people/:id/reopen", run("staff", async (c, user) => c.json(await call("plug_suspend", { p_actor: user.id, p_user: param(c), p_reason: null, p_key: await key(c) }))));
  app.post("/plug-admin/people/:id/sign-out", run("staff", async (c, user) => c.json(await call("plug_sign_out", { p_actor: user.id, p_user: param(c), p_key: await key(c) }))));
  app.post("/plug-admin/people/:id/password-email", run("staff", async (c, user) => {
    const p = { p_actor: user.id, p_user: param(c), p_key: await key(c) };
    const { email, sent } = await call<{ email?: string; sent?: boolean }>("plug_password_email", p);
    if (sent || !email) return c.json({ sent: true });
    const { data, error } = await deps.admin().auth.admin.generateLink({ type: "recovery", email });
    const secret = data?.properties?.hashed_token;
    if (error || !secret) console.error("[plug-admin] password link", error?.status ?? "", error?.code ?? "");
    if (error || !secret || await deps.sendMail(passwordMail(email, secret, deps.plugUrl || PLUG_URL)) !== "sent") throw refuse(424, "not_sent", "The email didn't go out. Try again.");
    return c.json(await call("plug_password_email_sent", p));
  }));

  app.get("/plug-admin/wanted", run("staff", async (c, user) => {
    const f = check(wantedQuery, c.req.query());
    return c.json(await call("plug_wanted", { p_actor: user.id, p_days: f.days, p_after: f.after ?? null, p_limit: f.limit ?? null }));
  }));
  app.get("/plug-admin/wanted/one", run("staff", async (c, user) => {
    const f = check(z.object({ key: wantedKey, days }).strict(), c.req.query());
    return c.json(await call("plug_wanted_one", { p_actor: user.id, p_wanted: f.key, p_days: f.days }));
  }));
  app.get("/plug-admin/health", run("staff", async (c, user) => c.json(await call("plug_health", { p_actor: user.id }))));
  app.get("/plug-admin/overview", run("staff", async (c, user) => c.json(await call("plug_overview", { p_actor: user.id }))));
  app.get("/plug-admin/holds", run("staff", async (c, user) => c.json(await call("plug_holds", { p_actor: user.id, p_days: check(z.object({ days }).strict(), c.req.query()).days }))));
  app.post("/plug-admin/holds/shops/:id/turn-on", run("staff", async (c, user) => c.json(await call("plug_asks_on", { p_actor: user.id, p_shop: param(c), p_key: await key(c) }))));

  // Orders and complaints. Who the customer is shows only with a complaint, and the database logs every such look.
  const withPhotos = <T>(v: T) => withLinks(() => { if (!deps.files) throw new Error("no order photos here"); return deps.files(); }, v);
  app.get("/plug-admin/orders", run("staff", async (c, user) => c.json(await call("plug_orders", { p_actor: user.id, p_days: check(z.object({ days }).strict(), c.req.query()).days }))));
  app.get("/plug-admin/orders/list", run("staff", async (c, user) => {
    const f = check(ordersQuery, c.req.query());
    return c.json(await call("plug_order_list", { p_actor: user.id, p_show: f.show, p_code: f.code ?? null, p_before_at: f.beforeAt ?? null, p_before_id: f.beforeId ?? null, p_limit: f.limit ?? null }));
  }));
  app.post("/plug-admin/orders/shops/:id/turn-on", run("staff", async (c, user) => c.json(await call("plug_orders_on", { p_actor: user.id, p_shop: param(c), p_key: await key(c) }))));
  app.get("/plug-admin/orders/:id", run("staff", async (c, user) => c.json(await withPhotos(await call("plug_order", { p_actor: user.id, p_order: param(c) })))));
  app.get("/plug-admin/complaints", run("staff", async (c, user) => {
    const f = check(complaintsQuery, c.req.query());
    return c.json(await call("plug_complaints", { p_actor: user.id, p_open: f.show === "open", p_before_at: f.beforeAt ?? null, p_before_id: f.beforeId ?? null, p_limit: f.limit ?? null }));
  }));
  app.get("/plug-admin/complaints/:id", run("staff", async (c, user) => c.json(await withPhotos(await call("plug_complaint", { p_actor: user.id, p_id: param(c) })))));
  for (const [path, step, schema] of [["note", "note", noteBody], ["orders-off", "orders_off", z.object({}).strict()], ["close-order", "close_order", z.object({}).strict()], ["close", "close", closeBody]] as const) {
    app.post(`/plug-admin/complaints/:id/${path}`, run("staff", async (c, user) => {
      const { data, text } = await read(c, schema);
      return c.json(await call("plug_complaint_step", { p_actor: user.id, p_id: param(c), p_step: step, d: data, p_key: await key(c, text) }));
    }));
  }

  // Messages. An owner writes, tests, sends and stops; the others look.
  const partnersUrl = deps.partnersUrl || PARTNERS_APP_URL;
  app.get("/plug-admin/messages", run("staff", async (c, user) => {
    const f = check(z.object({ beforeAt: at.optional(), beforeId: id.optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).strict().refine((v) => !v.beforeAt === !v.beforeId), c.req.query());
    return c.json(await call("plug_messages", { p_actor: user.id, p_before_at: f.beforeAt ?? null, p_before_id: f.beforeId ?? null, p_limit: f.limit ?? null }));
  }));
  app.get("/plug-admin/messages/reach", run("staff", async (c, user) => {
    const f = check(z.object({ audience, country }).strict(), c.req.query());
    return c.json(await call("plug_reach", { p_actor: user.id, p_audience: f.audience, p_country: f.country }));
  }));
  app.get("/plug-admin/messages/:id", run("staff", async (c, user) => c.json(await call("plug_message", { p_actor: user.id, p_id: param(c) }))));
  const saveMessage = async (c: Context, user: User, mine: string | null) => {
    const { data: m, text } = await read(c, messageBody);
    return await call("plug_save_message", { p_actor: user.id, p_id: mine, p_version: m.version ?? null, p_title: m.title, p_body: m.body, p_link: m.link, p_audience: m.audience, p_country: m.country, p_key: await key(c, text) });
  };
  app.post("/plug-admin/messages", run("staff", async (c, user) => c.json(await saveMessage(c, user, null), 201)));
  app.put("/plug-admin/messages/:id", run("staff", async (c, user) => c.json(await saveMessage(c, user, param(c)))));
  app.delete("/plug-admin/messages/:id", run("staff", async (c, user) => c.json(await call("plug_drop_message", { p_actor: user.id, p_id: param(c), p_key: await key(c) }))));
  app.post("/plug-admin/messages/:id/test", run("staff", async (c, user) => {
    const { data, text } = await read(c, version), p_id = param(c), p_key = await key(c, text);
    const t = await call<{ message?: unknown; push?: Say; email?: string; print?: string; say?: Say }>("plug_test_message", { p_actor: user.id, p_id, p_version: data.version, p_key });
    if (t.message) {
      // It's in their Alerts already. A phone that didn't take it isn't a failed test.
      if (t.push) await deps.push?.(user.id, { title: t.push.title, body: t.push.body, link: t.push.link ?? "/me/alerts" }).catch(() => false);
      return c.json(t.message);
    }
    if (await deps.sendMail(messageMail(t.email!, t.say!, partnersUrl)) !== "sent") throw refuse(424, "not_sent", "The email didn't go out. Try again.");
    return c.json((await call<{ message: unknown }>("plug_message_tested", { p_actor: user.id, p_id, p_print: t.print, p_key })).message);
  }));
  app.post("/plug-admin/messages/:id/send", run("staff", async (c, user) => {
    const { data, text } = await read(c, version);
    return c.json(await call("plug_send_message", { p_actor: user.id, p_id: param(c), p_version: data.version, p_key: await key(c, text) }));
  }));
  app.post("/plug-admin/messages/:id/stop", run("staff", async (c, user) => c.json(await call("plug_stop_message", { p_actor: user.id, p_id: param(c), p_key: await key(c) }))));
  app.post("/jobs/messages", async (c) => {
    const may = deps.cron ? await deps.cron(c.req.raw) : { ok: false as const, error: "Not allowed", status: 403 as const };
    if (!may.ok) return c.json({ error: may.error }, may.status);
    try {
      const done = await sendMessages({
        take: (p_people, p_emails) => call("take_message_sends", { p_people, p_emails }), finish: async (p_id, p_ok, p_bad) => { await call("finish_message_sends", { p_id, p_ok, p_bad }); },
        push: deps.push ?? (() => Promise.resolve(true)), sendMail: deps.sendMail, partnersUrl,
      });
      if (done.sent || done.failed) console[done.failed ? "warn" : "log"]("[plug-admin] messages", JSON.stringify(done));
      return c.json(done);
    } catch (err) { console.error("[plug-admin] messages", (err as Refusal).code ?? "", (err as Refusal).message ?? ""); return c.json({ error: "failed" }, 500); }
  });

  app.get("/plug-admin/settings", run("staff", async (c, user) => {
    const s = await call<{ sections: { name: string }[] }>("plug_settings", { p_actor: user.id });
    return c.json({ ...s, sections: Object.entries(SECTIONS).map(([k, flag]) => ({ since: null, on: true, ...s.sections.find((x) => x.name === flag), name: k })) });
  }));
  app.put("/plug-admin/settings/sections/:name", run("staff", async (c, user) => {
    const name = SECTIONS[c.req.param("name") as keyof typeof SECTIONS];
    if (!name) throw refuse(404, "not_found", "We couldn't find that.");
    const { data, text } = await read(c, sectionBody);
    return c.json(await call("plug_set_section", { p_actor: user.id, p_name: name, p_on: data.on, p_reason: data.reason ?? null, p_key: await key(c, text) }));
  }));
  app.put("/plug-admin/settings/contacts/:country", run("staff", async (c, user) => {
    const { data, text } = await read(c, contactBody);
    return c.json(await call("plug_set_contact", { p_actor: user.id, p_country: check(country, c.req.param("country")), p_whatsapp: data.whatsapp, p_email: data.email, p_key: await key(c, text) }));
  }));
  app.put("/plug-admin/settings/scans", run("staff", async (c, user) => {
    const { data, text } = await read(c, scansBody);
    return c.json(await call("plug_set_scans", { p_actor: user.id, p_most: data.most, p_key: await key(c, text) }));
  }));
  app.put("/plug-admin/settings/app", run("staff", async (c, user) => {
    const { data, text } = await read(c, appBody);
    return c.json(await call("plug_set_app", { p_actor: user.id, p_oldest: data.minBuild, p_news: data.whatsNew, p_news_build: data.whatsNewBuild, p_key: await key(c, text) }));
  }));
  /** Open to every phone, signed in or not: the app asks before it offers an update. */
  app.get("/app-version", async (c) => {
    const { data, error } = await deps.admin().schema("explorer").from("app_setting").select("minBuild:oldest_build, whatsNew:news, whatsNewBuild:news_build").single();
    if (error) { console.error("[app-version]", error.message); return c.json({ code: "error", message: OOPS }, 500); }
    return c.json({ appUpdate: data });
  });

  app.get("/plug-admin/needs", run("staff", async (c, user) => c.json(await rpc<Record<string, unknown>>("partners", "admin_needs", { p_actor: user.id }))));
}
