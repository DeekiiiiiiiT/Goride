/**
 * Roam Plug Partners server. Plan: docs/plans/plug-partners-auto-parts.md §4, §9.
 *
 * Every call: who is asking (their sign-in, checked by the auth server) → strict input → one database function, which
 * checks the person's business, role and the business status itself, in the same transaction as the change.
 * Every change needs an `Idempotency-Key` header; a repeat gets the first answer.
 * Errors: { code, message, fieldErrors?, … }. `message` is safe to show.
 */
import { Hono, type Context } from "npm:hono@4.3.11";
import { applyCorsNpm } from "../_shared/corsAllowlistNpm.ts";
import { CORS_EXPOSE_HEADERS } from "../_shared/corsDefaults.ts";
import { jwtAssuranceLevel } from "../_shared/productAdmin.ts";
import { clientIp } from "../_shared/clientIp.ts";
import { body, fieldErrors, id as uuid, query, section, type z } from "./input.ts";
import { cleanRow } from "./stockList.ts";
import { BAD_PHOTO, type PhotoFiles, readPhoto } from "./photos.ts";
import { type OrderFiles, storePair, withLinks } from "../_shared/orderPhotos.ts";
import { askMail, type AskNotice, inviteMail, type Mail, type Closing, closingMail, type Morning, morningMail, orderMail, type OrderNotice, PARTNERS_APP_URL, type Sent } from "./email.ts";

type Rec = Record<string, unknown>;
export type RpcError = { code?: string; message?: string; details?: string | null };
export type Person = { id: string; email: string };
export type Deps = {
  /** The signed-in person, or null when the token isn't good. Throws when the sign-in service can't answer. */
  getPerson: (token: string) => Promise<Person | null>;
  /** One database function in the `partners` schema. */
  rpc: (fn: string, args: Rec) => Promise<{ data: unknown; error: RpcError | null }>;
  sendMail: (mail: Mail) => Promise<Sent>;
  sendPush: (push: Push) => Promise<Pushed>;
  /** An alert to someone in Roam Plug. False: try again later. */
  tellPlug: (userId: string, m: { title: string; body: string; link: string }) => Promise<boolean>;
  /** Where photos of parts are kept. Throws when it isn't set up. */
  files: () => PhotoFiles;
  /** Private: photos of cars at a garage. */
  orderFiles: () => OrderFiles;
  /** Is this the database's own timer? */
  isTimer: (req: Request) => boolean;
  /** Between two emails of one run, so the mail service isn't rushed. */
  mailGapMs?: number;
  appUrl?: string;
};
/** `replaces`: a second one with the same word takes the first one's place on the phone. */
export type Push = { token: string; title: string; text: string; url: string; replaces: string; /** Someone is waiting on the answer: wakes the phone. */ urgent?: boolean };
/** gone: Google no longer knows this phone. */
export type Pushed = "sent" | "gone" | "failed";
type MorningPush = { id: string; token: string; businessId: string; new: number; business: string | null };
/** Raise it to the Android app's version code when an older app can no longer work with this server (P1-112). */
export const MIN_APP = 1;
type Env = { Variables: { me: Person; auth: string; print: string } };

class Refused extends Error {
  constructor(public status: number, public body: Rec) { super(String(body.message ?? body.code)); }
}
const OOPS = "Something went wrong. Try again.";
const MAX_BODY = 64 * 1024;
const MAX_UPLOAD_BODY = 2 * 1024 * 1024;

/** A database refusal (SQLSTATE PTxxx, details in DETAIL) as an HTTP answer. */
export function refusal(fn: string, e: RpcError): Refused {
  const status = /^PT(4\d\d)$/.exec(e.code ?? "")?.[1];
  if (status) {
    let extra: Rec = {};
    try { extra = JSON.parse(e.details || "{}"); } catch { /* no details */ }
    return new Refused(Number(status), { code: "refused", ...extra, message: e.message || OOPS });
  }
  // Input the checks let through but the table refused: the person's to fix, not a crash.
  if (/^(22|23514|23502)/.test(e.code ?? "")) {
    console.warn("[partners] input refused by the database", fn, e.code);
    return new Refused(422, { code: "invalid", message: "Check what you typed and try again." });
  }
  if (e.code === "23505" || e.code === "40P01" || e.code === "55P03") {
    console.warn("[partners] busy", fn, e.code);
    return new Refused(409, { code: "busy", message: "Someone else changed this just now. Try again." });
  }
  console.error("[partners] database error", fn, e.code ?? "", e.message ?? "");
  return new Refused(500, { code: "server_error", message: OOPS });
}

/** Which sign-in a token belongs to. Only for a token the sign-in service has just accepted. */
function sessionOf(auth: string): string | null {
  try {
    const s = JSON.parse(atob(auth.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
    return uuid.safeParse(s).success ? s : null;
  } catch { return null; }
}
/** How many, never which: anyone can read a lock screen (P1-104). */
export function morningPush(m: MorningPush): Push {
  const parts = `${m.new.toLocaleString("en-US")} new ${m.new === 1 ? "part" : "parts"} on your list`;
  return { token: m.token, title: "Time to reorder", text: m.business ? `${m.business}: ${parts}` : parts, url: `/reorder?business=${m.businessId}`, replaces: `reorder-${m.businessId}` };
}

async function sha256(s: string | Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", typeof s === "string" ? new TextEncoder().encode(s) : s as BufferSource);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}
function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function createApp(deps: Deps) {
  const app = new Hono<Env>().basePath("/partners");
  applyCorsNpm(app as unknown as Hono, { exposeHeaders: [...CORS_EXPOSE_HEADERS, "Retry-After"] });

  app.onError((err, c) => {
    if (err instanceof Refused) {
      if (err.body.retryAfter) c.header("Retry-After", String(err.body.retryAfter));
      return c.json(err.body, err.status as 400);
    }
    console.error("[partners] crash", c.req.method, c.req.routePath, err instanceof Error ? err.message : "unknown");
    return c.json({ code: "server_error", message: OOPS }, 500);
  });
  app.notFound((c) => c.json({ code: "not_found", message: "We couldn't find that." }, 404));
  // Answers are one person's own: never kept by a browser or proxy.
  app.use("*", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); });

  const call = async <T = Rec>(fn: string, args: Rec): Promise<T> => {
    const { data, error } = await deps.rpc(fn, args);
    if (error) throw refusal(fn, error);
    return data as T;
  };
  const limit = async (key: string, max: number, seconds: number, message: string) => {
    const wait = await call<number | null>("take_token", { p_key: key, p_max: max, p_window_seconds: seconds });
    if (wait != null) throw new Refused(429, { code: "too_many", message, retryAfter: wait });
  };

  const readBody = async <S extends z.ZodTypeAny>(c: Context, schema: S, max = MAX_BODY): Promise<z.infer<S>> => {
    const tooBig = new Refused(413, { code: "too_big", message: "That's too much at once. Try again with less." });
    if (Number(c.req.header("content-length") ?? 0) > max) throw tooBig;
    const text = await c.req.text();
    if (text.length > max) throw tooBig;
    let json: unknown = {};
    if (text.trim()) {
      try { json = JSON.parse(text); } catch { throw new Refused(400, { code: "bad_json", message: OOPS }); }
    }
    return check(schema, json);
  };
  const readQuery = <S extends z.ZodTypeAny>(c: Context, schema: S): z.infer<S> => check(schema, c.req.query());
  const check = <S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> => {
    const r = schema.safeParse(value);
    if (r.success) return r.data;
    const errors = fieldErrors(r.error);
    throw new Refused(422, { code: "invalid", message: Object.values(errors)[0] ?? "Check what you typed and try again.", fieldErrors: errors });
  };
  /** An id in the address. A made-up one is simply not found. */
  const param = (c: Context, name: string): string => {
    const v = c.req.param(name);
    if (!v || !uuid.safeParse(v).success) throw new Refused(404, { code: "not_found", message: "We couldn't find that." });
    return v;
  };
  const key = (c: Context<Env>): string => {
    const k = (c.req.header("Idempotency-Key") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(k)) throw new Refused(422, { code: "request_key", message: OOPS });
    return `${k}|${c.get("print") ?? ""}`;
  };

  const from = async (c: Context) => {
    return (await sha256(clientIp(c.req.raw.headers))).slice(0, 24);
  };

  // Open to someone holding an invite link, before they sign in. The token can't be guessed; the limit stops hammering.
  app.post("/invites/look", async (c) => {
    const { token } = await readBody(c, body.token);
    await limit(`look:${await from(c)}`, 60, 60, "Too many tries. Wait a minute.");
    return c.json(await call("look_at_invite", { p_token_hash: await sha256(token) }));
  });
  // Signing out: the sign-in may be gone already, so holding the phone's token is enough. The answer never says if it was there.
  app.post("/phones/forget", async (c) => {
    const { token } = await readBody(c, body.phoneToken);
    await limit(`forget-phone:${await from(c)}`, 60, 3600, "Too many tries. Wait a while.");
    await call("forget_phone", { p_token: token });
    return c.json({ ok: true });
  });
  app.get("/health", (c) => c.json({ service: "partners", status: "ok" }));

  /** The database's timer, every 5 minutes while a morning email is waiting. 25 at a time. Logs say how many, never who. */
  // How each timed job went, for Roam Plug Admin's Health page. A refused call says nothing.
  app.use("/jobs/*", async (c, next) => {
    await next();
    if (c.res.status !== 200 && c.res.status < 500) return;
    await deps.rpc("job_note", { p_job: `partners-${c.req.path.split("/").pop()}`, p_ok: c.res.status === 200 }).catch(() => undefined);
  });
  app.post("/jobs/morning-email", async (c) => {
    if (!deps.isTimer(c.req.raw)) throw new Refused(403, { code: "not_allowed", message: "Not allowed." });
    const { emails, held } = await call<{ emails: Morning[]; held: number }>("take_morning_emails", { p_max: 25 });
    const done = { sent: 0, refused: 0, unknown: 0 };
    for (const [i, m] of emails.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, deps.mailGapMs ?? 500));
      const r = await deps.sendMail(morningMail(m, deps.appUrl || PARTNERS_APP_URL));
      done[r]++;
      // Unknown stays at "sending": a missed email is better than two.
      if (r !== "unknown") await call("finish_morning_email", { p_id: m.id, p_sent: r === "sent" });
    }
    if (held) console.warn("[partners] morning emails: the day's limit is reached; waiting for tomorrow:", held);
    console.log("[partners] morning emails", JSON.stringify(done));
    return c.json({ ...done, held });
  });

  /** The database's timer, every 5 minutes while a morning alert is waiting. 100 at a time, 10 together. */
  // "Your store's data will be deleted" (plan §16.26). The database picks who is due and when to try again.
  app.post("/jobs/closing-notice", async (c) => {
    if (!deps.isTimer(c.req.raw)) throw new Refused(403, { code: "not_allowed", message: "Not allowed." });
    const notices = await call<Closing[]>("take_closing_notices", { p_max: 25 });
    const done = { sent: 0, refused: 0, unknown: 0 };
    for (const [i, n] of notices.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, deps.mailGapMs ?? 500));
      const r = await deps.sendMail(closingMail(n));
      done[r]++;
      // Unknown is tried again tomorrow with the same key, so it can't arrive twice.
      if (r !== "unknown") await call("finish_closing_notice", { p_id: n.id, p_sent: r === "sent" });
    }
    console.log("[partners] closing notices", JSON.stringify(done));
    return c.json(done);
  });

  app.post("/jobs/morning-push", async (c) => {
    if (!deps.isTimer(c.req.raw)) throw new Refused(403, { code: "not_allowed", message: "Not allowed." });
    const list = await call<MorningPush[]>("take_morning_pushes", {});
    const done = { sent: 0, gone: 0, failed: 0 };
    for (let at = 0; at < list.length; at += 10) {
      // One that can't be written down is taken again after 10 minutes; the others go on.
      await Promise.allSettled(list.slice(at, at + 10).map(async (m) => {
        const r = await deps.sendPush(morningPush(m)).catch((): Pushed => "failed");
        done[r]++;
        await call("finish_morning_push", { p_id: m.id, p_result: r });
      }));
    }
    console[done.failed ? "warn" : "log"]("[partners] morning alerts", JSON.stringify(done));
    return c.json(done);
  });

  /** Woken by the database when an ask to hold a part changed, and every 5 minutes for what didn't get through. */
  app.post("/jobs/hold-asks", async (c) => {
    if (!deps.isTimer(c.req.raw)) throw new Refused(403, { code: "not_allowed", message: "Not allowed." });
    type Told = { id: string; kind: "customer"; userId: string; title: string; words: string; link: string };
    const done = { sent: 0, failed: 0 };
    for (let round = 0; round < 4; round++) {
      const list = await call<(Told | AskNotice)[]>("take_ask_notices", { p_max: 25 });
      // Phone alerts first: they're quick, and someone is waiting on the answer.
      const [people, stores] = [list.filter((n): n is Told => "userId" in n), list.filter((n): n is AskNotice => !("userId" in n))];
      const finish = async (id: string, ok: boolean) => { done[ok ? "sent" : "failed"]++; if (ok) await call("finish_ask_notice", { p_id: id }); };
      await Promise.allSettled(people.map(async (n) => finish(n.id, await deps.tellPlug(n.userId, { title: n.title, body: n.words, link: n.link }).catch(() => false))));
      for (const [i, n] of stores.entries()) {
        if (i > 0) await new Promise((r) => setTimeout(r, deps.mailGapMs ?? 500));
        // Someone without an email can't be told this way. A repeat carries the same key, so it can't arrive twice.
        await finish(n.id, !n.email || await deps.sendMail(askMail({ ...n, email: n.email }, deps.appUrl || PARTNERS_APP_URL)) === "sent");
      }
      if (list.length < 25) break;
    }
    if (done.sent || done.failed) console[done.failed ? "warn" : "log"]("[partners] hold asks", JSON.stringify(done));
    return c.json(done);
  });

  /** Woken by the database when an order changed, and every 5 minutes for what didn't get through. One failing never holds up the others. */
  app.post("/jobs/orders", async (c) => {
    if (!deps.isTimer(c.req.raw)) throw new Refused(403, { code: "not_allowed", message: "Not allowed." });
    type Told = { id: string; title: string; words: string; link: string };
    type Notice = (Told & { channel: "plug"; userId: string }) | (Told & { channel: "phone"; token: string; replaces: string }) | (OrderNotice & { channel: "email"; email: string | null });
    const done = { sent: 0, gone: 0, failed: 0 };
    const finish = async (id: string, r: Pushed) => { done[r]++; if (r !== "failed") await call("finish_job_notice", { p_id: id, p_gone: r === "gone" }); };
    for (let round = 0; round < 4; round++) {
      const list = await call<Notice[]>("take_job_notices", { p_max: 25 });
      // Phones first: they're quick, and someone is waiting on the answer.
      await Promise.allSettled(list.map(async (n) => {
        if (n.channel === "plug") await finish(n.id, await deps.tellPlug(n.userId, { title: n.title, body: n.words, link: n.link }).catch(() => false) ? "sent" : "failed");
        if (n.channel === "phone") await finish(n.id, await deps.sendPush({ token: n.token, title: n.title, text: n.words, url: n.link, replaces: n.replaces, urgent: true }).catch((): Pushed => "failed"));
      }));
      let mails = 0;
      for (const n of list) {
        if (n.channel !== "email") continue;
        if (mails++ > 0) await new Promise((r) => setTimeout(r, deps.mailGapMs ?? 500));
        // Someone without an email can't be told this way. A repeat carries the same key, so it can't arrive twice.
        await finish(n.id, !n.email || await deps.sendMail(orderMail({ ...n, email: n.email }, deps.appUrl || PARTNERS_APP_URL)) === "sent" ? "sent" : "failed");
      }
      if (list.length < 25) break;
    }
    if (done.sent || done.gone || done.failed) console[done.failed ? "warn" : "log"]("[partners] orders", JSON.stringify(done));
    return c.json(done);
  });

  /** Once a night, when there's something to do: files of photos no part, shop or order uses. One that fails is tried the next night. */
  app.post("/jobs/photo-clean-up", async (c) => {
    if (!deps.isTimer(c.req.raw)) throw new Refused(403, { code: "not_allowed", message: "Not allowed." });
    let deleted = 0, failed = 0;
    const sweep = async (take: string, drop: string, store: () => { remove: (keys: string[]) => Promise<void> }) => {
      for (let round = 0; round < 5; round++) {
        const list = await call<{ id: string; keys: string[] }[]>(take, { p_max: 200 });
        if (!list.length) break;
        const files = store(), gone: string[] = [];
        for (let at = 0; at < list.length; at += 10) {
          const some = list.slice(at, at + 10);
          const r = await Promise.allSettled(some.map((p) => files.remove(p.keys)));
          r.forEach((x, i) => x.status === "fulfilled" ? gone.push(some[i].id) : failed++);
        }
        if (gone.length) deleted += await call<number>(drop, { p_ids: gone });
        if (list.length < 200) break;
      }
    };
    await sweep("take_unused_photos", "drop_photos", deps.files);
    await sweep("take_unused_job_photos", "drop_job_photos", deps.orderFiles);
    console[failed ? "warn" : "log"]("[partners] photo clean-up", JSON.stringify({ deleted, failed }));
    return c.json({ deleted, failed });
  });

  // Everything below needs a sign-in.
  app.use("*", async (c, next) => {
    const auth = c.req.header("Authorization") ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    let me: Person | null = null;
    try {
      if (token) me = await deps.getPerson(token);
    } catch (e) {
      // Not the person's fault: never tell them they're signed out.
      console.error("[partners] sign-in service didn't answer", e instanceof Error ? e.message : "unknown");
      throw new Refused(503, { code: "try_again", message: OOPS });
    }
    if (!me) throw new Refused(401, { code: "signed_out", message: "Please sign in again." });
    c.set("me", me);
    c.set("auth", auth);
    // What this request asks for. The database refuses a repeated key that asks for something else.
    if (c.req.header("Idempotency-Key") && Number(c.req.header("content-length") ?? 0) <= MAX_UPLOAD_BODY) {
      // A photo is bytes: as text, two different pictures could look the same.
      const asked = c.req.header("Content-Type") === "application/octet-stream" ? await sha256(new Uint8Array(await c.req.arrayBuffer())) : await c.req.text();
      c.set("print", (await sha256(`${c.req.method} ${c.req.path}\n${asked}`)).slice(0, 32));
    }
    if (c.req.method !== "GET") await limit(`write:${me.id}`, 120, 60, "You're going very fast. Wait a minute.");
    await next();
  });

  app.get("/me", async (c) => {
    const me = c.get("me");
    // Only the Android app says which version it is.
    const version = c.req.query("app") ?? "";
    const old = /^\d{1,9}$/.test(version) && Number(version) < MIN_APP ? { update: true } : {};
    return c.json({ id: me.id, email: me.email, secondStep: jwtAssuranceLevel(c.get("auth")) === "aal2", ...await call("me", { p_actor: me.id }), ...old });
  });
  // This phone's own details, sent again each time the app opens: no request key needed.
  app.post("/phones", async (c) => {
    const b = await readBody(c, body.phone);
    const session = sessionOf(c.get("auth"));
    if (!session) throw new Refused(401, { code: "signed_out", message: "Please sign in again." });
    await call("save_phone", { p_actor: c.get("me").id, p_session: session, p_token: b.token, p_version: b.version });
    return c.json({ ok: true });
  });
  app.post("/phones/test", async (c) => {
    const { token } = await readBody(c, body.phoneToken);
    await call("my_phone", { p_actor: c.get("me").id, p_token: token });
    await limit(`test-push:${c.get("me").id}`, 5, 3600, "You sent 5 tests.");
    const r = await deps.sendPush({ token, title: "Roam Plug Partners", text: "Alerts work on this phone", url: "/reorder", replaces: "test" });
    if (r === "gone") { await call("forget_phone", { p_token: token }); throw new Refused(409, { code: "no_alerts", message: "Alerts don't work on this phone." }); }
    if (r === "failed") throw new Refused(503, { code: "try_again", message: "The test didn't go out. Try again." });
    return c.json({ ok: true });
  });
  app.post("/join", async (c) => {
    const p_data = await readBody(c, body.join);
    return c.json(await call("join_business", { p_actor: c.get("me").id, p_data, p_key: key(c) }), 201);
  });
  app.post("/invites/accept", async (c) => {
    const { token } = await readBody(c, body.token);
    return c.json(await call("accept_invite", { p_actor: c.get("me").id, p_token_hash: await sha256(token), p_key: key(c) }));
  });
  app.get("/catalogue/cars", async (c) => {
    const f = readQuery(c, query.cars);
    return c.json(await call("catalogue_cars", { p_actor: c.get("me").id, p_make: f.make ?? null, p_model: f.model ?? null }));
  });
  app.get("/catalogue/parts", async (c) => {
    const f = readQuery(c, query.parts);
    return c.json(await call("catalogue_parts", { p_actor: c.get("me").id, p_query: f.q ?? null, p_car: f.car ?? null, p_year: f.year ?? null }));
  });

  // ---- One business: /b/:business/… The database function checks membership and role. ----
  const sectionOf = (c: Context<Env>) => {
    const s = section.safeParse(c.req.param("section"));
    if (!s.success) throw new Refused(404, { code: "not_found", message: "We couldn't find that." });
    return s.data;
  };
  const who = (c: Context<Env>) => ({ p_actor: c.get("me").id, p_business: param(c, "business") });

  app.get("/b/:business", async (c) => c.json(await call("get_business", who(c))));
  app.patch("/b/:business", async (c) => c.json(await call("edit_business", { ...who(c), d: await readBody(c, body.editBusiness), p_key: key(c) })));
  app.post("/b/:business/close", async (c) =>
    c.json(await call("close_business", { ...who(c), p_name: (await readBody(c, body.closeBusiness)).name, p_key: key(c) })));

  /** On asks Roam (or asks again after a no); off hides it and keeps everything. */
  app.put("/b/:business/sections/:section", async (c) =>
    c.json(await call("set_section", { ...who(c), p_section: sectionOf(c), p_on: (await readBody(c, body.section)).on, p_key: key(c) })));

  app.get("/b/:business/shops", async (c) => c.json({ shops: await call("list_shops", who(c)) }));
  app.post("/b/:business/shops", async (c) =>
    c.json(await call("save_shop", { ...who(c), p_shop: null, d: await readBody(c, body.addShop), p_key: key(c) }), 201));
  app.patch("/b/:business/shops/:id", async (c) =>
    c.json(await call("save_shop", { ...who(c), p_shop: param(c, "id"), d: await readBody(c, body.editShop), p_key: key(c) })));
  app.put("/b/:business/shops/:id/plug", async (c) =>
    c.json(await call("set_shop_plug", { ...who(c), p_shop: param(c, "id"), d: await readBody(c, body.shopPlug), p_key: key(c) })));
  app.post("/b/:business/shops/:id/close", async (c) => {
    await readBody(c, body.none);
    return c.json(await call("close_shop", { ...who(c), p_shop: param(c, "id"), p_key: key(c) }));
  });

  // What a garage does and costs, and whether it takes orders. Plan: docs/plans/plug-mechanics.md §8.
  app.get("/b/:business/shops/:id/services", async (c) => c.json(await call("shop_services", { ...who(c), p_shop: param(c, "id") })));
  app.put("/b/:business/shops/:id/services", async (c) =>
    c.json(await call("save_services", { ...who(c), p_shop: param(c, "id"), d: await readBody(c, body.services), p_key: key(c) })));
  app.put("/b/:business/shops/:id/orders", async (c) =>
    c.json(await call("set_orders", { ...who(c), p_shop: param(c, "id"), d: await readBody(c, body.orders), p_key: key(c) })));

  /** Both sizes, looked at. `first` counts the try before the bytes are read. */
  const readPhotoBody = async (c: Context<Env>, first: () => Promise<void>) => {
    const tooBig = new Refused(413, { code: "photo_too_big", message: BAD_PHOTO.photo_too_big });
    if (Number(c.req.header("content-length") ?? 0) > MAX_UPLOAD_BODY) throw tooBig;
    await first();
    const sent = new Uint8Array(await c.req.arrayBuffer());
    if (sent.length > MAX_UPLOAD_BODY) throw tooBig;
    const photo = readPhoto(sent);
    if ("bad" in photo) throw photo.bad === "photo_too_big" ? tooBig : new Refused(422, { code: photo.bad, message: BAD_PHOTO[photo.bad] });
    return { sent, photo, p: { big: photo.big.ext, small: photo.small.ext, width: photo.big.width, height: photo.big.height, bytes: sent.length - 4 } };
  };
  const storing = async (photoId: string, sent: Uint8Array, put: () => Promise<unknown>) => {
    try { await put(); } catch (e) {
      console.error("[partners] photo not stored", photoId, sent.length, e instanceof Error ? e.message : "unknown");
      throw new Refused(503, { code: "photos_down", message: "Photos can't be saved right now. Try again." });
    }
  };

  // Orders from Roam Plug. The customer's last name, phone and plate only after a yes: the database decides.
  app.get("/b/:business/shops/:id/times", async (c) => c.json(await call("shop_order_times", { ...who(c), p_shop: param(c, "id"), p_day: readQuery(c, query.times).day ?? null })));
  app.get("/b/:business/new-orders", async (c) => c.json(await call("new_orders", who(c))));
  app.get("/b/:business/orders", async (c) => {
    const f = readQuery(c, query.orders);
    return c.json(await call("shop_orders", { ...who(c), p_shop: f.shop ?? null, p_show: f.show, p_find: null, p_after: f.afterAt ?? null, p_after_id: f.afterId ?? null }));
  });
  app.post("/b/:business/orders/find", async (c) => {
    const f = await readBody(c, body.orderFind);
    return c.json(await call("shop_orders", { ...who(c), p_shop: f.shop ?? null, p_show: "done", p_find: f.find, p_after: f.afterAt ?? null, p_after_id: f.afterId ?? null }));
  });
  app.get("/b/:business/orders/totals", async (c) => {
    const f = readQuery(c, query.orderTotals);
    return c.json(await call("shop_order_totals", { ...who(c), p_shop: f.shop ?? null, p_from: f.from, p_to: f.to }));
  });
  app.get("/b/:business/orders/kinds", async (c) => c.json({ kinds: await call("job_kinds", who(c)) }));
  app.get("/b/:business/orders/:id", async (c) => c.json(await withLinks(deps.orderFiles, await call("shop_order", { ...who(c), p_order: param(c, "id") }))));
  // Prices after a look: the customer ticks them in Roam Plug.
  app.post("/b/:business/orders/:id/prices", async (c) =>
    c.json(await call("shop_send_prices", { ...who(c), p_order: param(c, "id"), d: await readBody(c, body.orderPrices), p_key: key(c) }), 201));
  app.delete("/b/:business/orders/:id/prices/:list", async (c) => c.json(await call("shop_take_back", { ...who(c), p_order: param(c, "id"), p_quote: param(c, "list"), p_key: key(c) })));
  app.post("/b/:business/orders/:id/photos", async (c) => {
    const p_key = key(c), { sent, photo, p } = await readPhotoBody(c, () => limit(`job-photo:${who(c).p_actor}`, 60, 3600, "That's a lot of photos. Try again in a while."));
    const at = await call<{ done: boolean; photoId: string; big: string; small: string }>("start_job_photo", { ...who(c), p_order: param(c, "id"), p, p_key });
    if (!at.done) await storing(at.photoId, sent, () => storePair(deps.orderFiles(), at, photo));
    return c.json(await withLinks(deps.orderFiles, { photo: await call("finish_job_photo", { p_actor: who(c).p_actor, p_photo: at.photoId }) }), 201);
  });
  for (const [path, step, shape] of [["yes", "yes", body.none], ["no", "no", body.orderNo], ["time", "time", body.orderTime], ["arrived", "arrived", body.orderArrived], ["start", "start", body.none], ["ready", "ready", body.orderReady],
    ["not-ready", "not_ready", body.none], ["paid", "paid", body.orderPaid], ["didnt-come", "didnt_come", body.none], ["cancel", "cancel", body.orderCancel]] as const) {
    app.post(`/b/:business/orders/:id/${path}`, async (c) => c.json(await call("shop_order_step", { ...who(c), p_order: param(c, "id"), p_step: step, d: await readBody(c, shape as typeof body.none), p_key: key(c) })));
  }

  // People and invites
  app.get("/b/:business/people", async (c) => c.json(await call("list_people", who(c))));
  /** Email the link just made. A repeated request made no new link, so it sends nothing and reports what happened the first time. */
  const mailInvite = async (inviteId: string, token: string, tokenHash: string): Promise<boolean> => {
    const i = await call<{ email: string; role: string; business: string; by: string } | null>("invite_to_send", { p_invite: inviteId, p_token_hash: tokenHash });
    if (!i) return await call<boolean>("invite_was_sent", { p_invite: inviteId });
    const sent = await deps.sendMail(inviteMail(i, token, deps.appUrl || PARTNERS_APP_URL)) === "sent";
    if (sent) await call("invite_sent", { p_invite: inviteId, p_token_hash: tokenHash });
    return sent;
  };
  app.post("/b/:business/invites", async (c) => {
    const b = await readBody(c, body.invite);
    const token = newToken();
    const hash = await sha256(token);
    const { inviteId } = await call<{ inviteId: string }>("send_invite", { ...who(c), p_email: b.email, p_role: b.role, p_token_hash: hash, p_key: key(c) });
    return c.json({ inviteId, emailSent: await mailInvite(inviteId, token, hash) }, 201);
  });
  app.post("/b/:business/invites/:id/resend", async (c) => {
    await readBody(c, body.none);
    const token = newToken();
    const hash = await sha256(token);
    const { inviteId } = await call<{ inviteId: string }>("resend_invite", { ...who(c), p_invite: param(c, "id"), p_token_hash: hash, p_key: key(c) });
    return c.json({ inviteId, emailSent: await mailInvite(inviteId, token, hash) });
  });
  app.delete("/b/:business/invites/:id", async (c) => c.json(await call("revoke_invite", { ...who(c), p_invite: param(c, "id"), p_key: key(c) })));
  app.patch("/b/:business/people/:id", async (c) =>
    c.json(await call("change_role", { ...who(c), p_member: param(c, "id"), p_role: (await readBody(c, body.role)).role, p_key: key(c) })));
  app.delete("/b/:business/people/:id", async (c) => c.json(await call("remove_member", { ...who(c), p_member: param(c, "id"), p_key: key(c) })));

  // Stock
  app.post("/notices/:id/seen", async (c) => { await call("see_notice", { p_actor: c.get("me").id, p_id: param(c, "id") }); return c.json({ ok: true }); });
  app.get("/b/:business/home", async (c) => c.json(await call("home_tiles", { ...who(c), p_shop: readQuery(c, query.home).shop ?? null })));
  app.get("/b/:business/stock", async (c) => c.json(await call("list_stock", { ...who(c), f: readQuery(c, query.stock) })));
  app.post("/b/:business/stock", async (c) => {
    const { shopId, count, ...p_item } = await readBody(c, body.addItem);
    return c.json(await call("create_item", { ...who(c), p_location: shopId, p_item, p_count: count, p_key: key(c) }), 201);
  });
  app.get("/b/:business/stock/:id", async (c) => c.json(await call("get_item", { ...who(c), p_item: param(c, "id") })));
  app.get("/b/:business/stock/:id/swaps", async (c) => c.json(await call("item_swaps", { ...who(c), p_item: param(c, "id") })));
  app.get("/b/:business/stock/:id/fits", async (c) => c.json(await call("item_fits", { ...who(c), p_item: param(c, "id") })));
  // Photos. The database gives the names, the files are stored, then the database puts the photo on the part or the shop.
  // deno-lint-ignore no-explicit-any
  const addPhoto = async (c: Context<Env>, on: { p_actor: string } & Record<string, any>, start_: string, finish_: string) => {
    const p_key = key(c);
    const { sent, photo: { big, small }, p } = await readPhotoBody(c, () => limit(`photo:${on.p_actor}`, 60, 600, "That's a lot of photos. Wait a few minutes."));
    const { done, ...start } = await call<{ done: boolean; photoId: string; big: string; small: string }>(start_, { ...on, p, p_key });
    if (done) return c.json(start, 201);
    await storing(start.photoId, sent, () => { const files = deps.files(); return Promise.all([files.put(start.big, big.bytes, big.type), files.put(start.small, small.bytes, small.type)]); });
    return c.json(await call(finish_, { ...on, p_photo: start.photoId }), 201);
  };
  app.post("/b/:business/stock/:item/photos", (c) => addPhoto(c, { ...who(c), p_item: param(c, "item") }, "start_photo", "finish_photo"));
  app.post("/b/:business/shops/:shop/photo", (c) => addPhoto(c, { ...who(c), p_shop: param(c, "shop") }, "start_shop_photo", "finish_shop_photo"));
  app.delete("/b/:business/shops/:shop/photo", async (c) => c.json(await call("delete_shop_photo", { ...who(c), p_shop: param(c, "shop"), p_key: key(c) })));
  /** What Roam Plug brought this shop, and what nobody had. */
  app.get("/b/:business/roam-plug", async (c) => {
    const f = readQuery(c, query.roamPlug);
    return c.json(await call("plug_results", { ...who(c), p_shop: f.shop, p_last: f.week === "last" }));
  });
  app.patch("/b/:business/stock/:item/photos", async (c) =>
    c.json(await call("order_photos", { ...who(c), p_item: param(c, "item"), p_photos: (await readBody(c, body.photoOrder)).order, p_key: key(c) })));
  app.delete("/b/:business/stock/:item/photos/:photo", async (c) =>
    c.json(await call("delete_photo", { ...who(c), p_item: param(c, "item"), p_photo: param(c, "photo"), p_key: key(c) })));
  app.patch("/b/:business/stock/:id", async (c) =>
    c.json(await call("edit_item", { ...who(c), p_item: param(c, "id"), d: await readBody(c, body.editItem), p_key: key(c) })));
  for (const what of ["archive", "restore"] as const) {
    app.post(`/b/:business/stock/:id/${what}`, async (c) => {
      await readBody(c, body.none);
      return c.json(await call("archive_item", { ...who(c), p_item: param(c, "id"), p_archive: what === "archive", p_key: key(c) }));
    });
  }
  // Parts Roam's list doesn't have yet. Roam sees the part, never the shop.
  app.get("/b/:business/asks", async (c) => c.json(await call("list_asks", who(c))));
  app.post("/b/:business/stock/:id/ask", async (c) => c.json(await call("ask_roam", { ...who(c), p_item: param(c, "id"), d: await readBody(c, body.askRoam), p_key: key(c) }), 201));
  app.delete("/b/:business/stock/:id/ask", async (c) => c.json(await call("stop_asking", { ...who(c), p_item: param(c, "id"), p_key: key(c) })));
  app.post("/b/:business/stock/:id/faulty", async (c) => {
    const b = await readBody(c, body.faulty);
    return c.json(await call("sort_faulty", { ...who(c), p_item: param(c, "id"), p_qty: b.qty, p_outcome: b.outcome, p_note: b.note ?? null, p_key: key(c) }));
  });

  // Sales and moves
  app.post("/b/:business/sales", async (c) => {
    const b = await readBody(c, body.sale);
    const { ago } = readQuery(c, query.sale);
    return c.json(await call("record_sale", { ...who(c), p_location: b.shopId, p_lines: b.lines, p_note: b.note ?? null, p_key: key(c), ...(ago === undefined ? {} : { p_ago: ago }) }), 201);
  });
  // Sales made without a connection that didn't fit when they arrived.
  app.get("/b/:business/late-sales", async (c) => c.json(await call("list_late_sales", who(c))));
  app.post("/b/:business/late-sales/:id/record", async (c) => {
    await readBody(c, body.none);
    return c.json(await call("record_late_sale", { ...who(c), p_sale: param(c, "id"), p_key: key(c) }));
  });
  app.post("/b/:business/late-sales/:id/remove", async (c) =>
    c.json(await call("remove_late_sale", { ...who(c), p_sale: param(c, "id"), p_reason: (await readBody(c, body.reason)).reason, p_key: key(c) })));
  /** The parts list a device keeps, to sell from without a connection. */
  app.get("/b/:business/kept-parts", async (c) => {
    const f = readQuery(c, query.keptParts);
    await limit(`kept:${c.get("me").id}`, 200, 600, "You're going very fast. Wait a minute.");
    return c.json(await call("kept_parts", { ...who(c), p_since: f.since ?? null, p_after: f.after ?? null }));
  });
  // Parts kept aside for a customer. The customer's name and phone are only ever in a body.
  app.get("/b/:business/holds", async (c) => {
    const f = readQuery(c, query.holds);
    return c.json(await call("list_holds", { ...who(c), p_shop: f.shop ?? null, p_item: f.item ?? null }));
  });
  app.post("/b/:business/holds", async (c) => c.json(await call("save_hold", { ...who(c), p_hold: null, d: await readBody(c, body.addHold), p_key: key(c) }), 201));
  app.patch("/b/:business/holds/:id", async (c) => c.json(await call("save_hold", { ...who(c), p_hold: param(c, "id"), d: await readBody(c, body.editHold), p_key: key(c) })));
  // Asks from Roam Plug wait in the list above. A yes makes a hold.
  app.post("/b/:business/asks/:id/yes", async (c) => c.json(await call("answer_ask_yes", { ...who(c), p_ask: param(c, "id"), d: await readBody(c, body.askYes), p_key: key(c) })));
  app.post("/b/:business/asks/:id/no", async (c) =>
    c.json(await call("answer_ask_no", { ...who(c), p_ask: param(c, "id"), p_reason: (await readBody(c, body.askNo)).reason, p_key: key(c) })));
  app.delete("/b/:business/holds/:id", async (c) => c.json(await call("let_go_hold", { ...who(c), p_hold: param(c, "id"), p_key: key(c) })));
  app.get("/b/:business/sales/:id", async (c) => c.json(await call("get_sale", { ...who(c), p_sale: param(c, "id") })));
  app.post("/b/:business/sales/:id/undo", async (c) =>
    c.json(await call("undo_sale", { ...who(c), p_sale: param(c, "id"), p_reason: (await readBody(c, body.reason)).reason, p_key: key(c) })));
  app.get("/b/:business/moves", async (c) => c.json(await call("list_moves", { ...who(c), f: readQuery(c, query.moves) })));
  // Reports and downloads: owners and managers (the database checks). They add up a lot, so they have their own limit.
  const report = (c: Context<Env>) => limit(`report:${c.get("me").id}`, 60, 60, "You're going very fast. Wait a minute.");
  app.get("/b/:business/reports/sales", async (c) => {
    const f = readQuery(c, query.salesReport);
    await report(c);
    return c.json(await call("sales_report", { ...who(c), p_from: f.from, p_to: f.to, p_before_from: f.beforeFrom ?? null, p_before_to: f.beforeTo ?? null, p_shop: f.shop ?? null }));
  });
  app.get("/b/:business/reports/not-selling", async (c) => {
    const f = readQuery(c, query.notSelling);
    await report(c);
    return c.json(await call("not_selling", { ...who(c), p_days: f.days, p_shop: f.shop ?? null, p_after_key: f.afterKey ?? null, p_after_id: f.afterId ?? null, p_limit: f.limit ?? null }));
  });
  app.get("/b/:business/download", async (c) => {
    const f = readQuery(c, query.download);
    await report(c);
    return c.json(await call("download_rows", { ...who(c), f }));
  });
  app.post("/b/:business/moves", async (c) => {
    const b = await readBody(c, body.move);
    const args: Rec = { ...who(c), p_item: b.itemId, p_kind: b.kind, p_qty: b.qty, p_note: b.note ?? null, p_key: key(c) };
    if (b.kind === "received") Object.assign(args, { p_cost: b.cost ?? null, p_supplier: b.supplierId ?? null });
    if (b.kind === "returned") Object.assign(args, { p_reason: b.reason, p_sellable: b.sellable, p_returns_move: b.returnsMoveId ?? null, p_price: b.price ?? null });
    if (b.kind === "correction") Object.assign(args, { p_reason: b.reason, p_expected: b.expected });
    return c.json(await call("record_move", args), 201);
  });
  app.post("/b/:business/moves/:id/undo", async (c) =>
    c.json(await call("undo_move", { ...who(c), p_move: param(c, "id"), p_reason: (await readBody(c, body.reason)).reason, p_key: key(c) })));
  app.post("/b/:business/transfers", async (c) => {
    const b = await readBody(c, body.transfer);
    return c.json(await call("transfer", { ...who(c), p_item: b.itemId, p_to_location: b.toShopId, p_qty: b.qty, p_key: key(c) }), 201);
  });

  // Time to reorder: owners and managers. Staff only get the suppliers' names.
  app.get("/b/:business/reorder", async (c) => {
    const f = readQuery(c, query.reorder);
    await report(c);
    return c.json(await call("reorder_list", { ...who(c), p_cover: f.cover, p_shop: f.shop ?? null }));
  });
  app.get("/b/:business/reorder/ordered", async (c) => {
    const f = readQuery(c, query.ordered);
    return c.json(await call("list_ordered", { ...who(c), p_shop: f.shop ?? null, p_after_at: f.afterAt ?? null, p_after_id: f.afterId ?? null, p_limit: f.limit ?? null }));
  });
  app.post("/b/:business/reorder/ordered", async (c) =>
    c.json(await call("mark_ordered", { ...who(c), p_items: (await readBody(c, body.markOrdered)).items, p_key: key(c) }), 201));
  app.post("/b/:business/reorder/supplier", async (c) => {
    const b = await readBody(c, body.setSupplier);
    return c.json(await call("set_supplier", { ...who(c), p_items: b.itemIds, p_supplier: b.supplierId, p_key: key(c) }));
  });
  app.delete("/b/:business/reorder/ordered/:id", async (c) => c.json(await call("unmark_ordered", { ...who(c), p_item: param(c, "id"), p_key: key(c) })));
  app.get("/b/:business/suppliers", async (c) => c.json(await call("list_suppliers", who(c))));
  app.post("/b/:business/suppliers", async (c) =>
    c.json(await call("save_supplier", { ...who(c), p_supplier: null, d: await readBody(c, body.addSupplier), p_key: key(c) }), 201));
  app.patch("/b/:business/suppliers/:id", async (c) =>
    c.json(await call("save_supplier", { ...who(c), p_supplier: param(c, "id"), d: await readBody(c, body.editSupplier), p_key: key(c) })));
  app.delete("/b/:business/suppliers/:id", async (c) => c.json(await call("remove_supplier", { ...who(c), p_supplier: param(c, "id"), p_key: key(c) })));
  app.get("/b/:business/morning-email", async (c) => c.json(await call("get_morning_email", who(c))));
  app.patch("/b/:business/morning-email", async (c) =>
    c.json(await call("set_morning_email", { ...who(c), p_on: (await readBody(c, body.morningEmail)).on, p_key: key(c) })));

  app.get("/b/:business/morning-alerts", async (c) => c.json(await call("get_morning_alerts", who(c))));
  app.patch("/b/:business/morning-alerts", async (c) =>
    c.json(await call("set_morning_push", { ...who(c), p_on: (await readBody(c, body.morningAlerts)).push, p_key: key(c) })));

  // Labels and shelf count. Staff count and print; only owners and managers start, check and finish (the database checks).
  app.get("/b/:business/labels", async (c) => c.json(await call("list_labels", { ...who(c), f: readQuery(c, query.labels) })));
  app.get("/b/:business/shelves", async (c) => c.json(await call("list_shelves", { ...who(c), p_shop: readQuery(c, query.shop).shop })));
  app.get("/b/:business/counts", async (c) => {
    const f = readQuery(c, query.counts);
    return c.json(await call("list_counts", { ...who(c), p_shop: f.shop, p_after_at: f.afterAt ?? null, p_after_id: f.afterId ?? null }));
  });
  app.post("/b/:business/counts", async (c) => c.json(await call("start_count", { ...who(c), p_shop: (await readBody(c, body.startCount)).shopId, p_key: key(c) }), 201));
  const count = (c: Context<Env>) => ({ ...who(c), p_count: param(c, "id") });
  app.get("/b/:business/counts/:id", async (c) => c.json(await call("get_count", count(c))));
  app.delete("/b/:business/counts/:id", async (c) => c.json(await call("throw_away_count", { ...count(c), p_key: key(c) })));
  app.get("/b/:business/counts/:id/parts", async (c) => c.json(await call("count_parts", { ...count(c), f: readQuery(c, query.countParts) })));
  app.put("/b/:business/counts/:id/parts/:item", async (c) => {
    const b = await readBody(c, body.saveCount);
    const { ago } = readQuery(c, query.saveCount);
    return c.json(await call("save_count", { ...count(c), p_item: param(c, "item"), p_set: b.set ?? null, p_add: b.add ?? null, p_was: b.was, p_key: key(c), p_ago: ago }));
  });
  app.delete("/b/:business/counts/:id/parts/:item", async (c) => c.json(await call("clear_count", { ...count(c), p_item: param(c, "item"), p_key: key(c) })));
  app.post("/b/:business/counts/:id/none", async (c) => c.json(await call("count_none", { ...count(c), p_items: (await readBody(c, body.countNone)).items, p_key: key(c) })));
  app.get("/b/:business/counts/:id/check", async (c) => {
    const f = readQuery(c, query.countCheck);
    await report(c);
    return c.json(await call("check_count", { ...count(c), p_show: f.show, p_after: f.after ?? null }));
  });
  app.post("/b/:business/counts/:id/finish", async (c) => c.json(await call("finish_count", { ...count(c), p_as_of: (await readBody(c, body.finishCount)).asOf, p_key: key(c) })));

  // Prices: change many at once, past changes, and each part's history. Owners and managers.
  app.post("/b/:business/prices/parts", async (c) => {
    const b = await readBody(c, body.priceParts, MAX_UPLOAD_BODY);
    await report(c);
    return c.json(await call("price_parts", { ...who(c), p_ids: b.ids ?? null, f: b.filter ?? {} }));
  });
  app.get("/b/:business/prices", async (c) => {
    const f = readQuery(c, query.priceChanges);
    return c.json(await call("list_price_changes", { ...who(c), p_after_at: f.afterAt ?? null, p_after_id: f.afterId ?? null }));
  });
  app.post("/b/:business/prices", async (c) => c.json(await call("change_prices", { ...who(c), d: await readBody(c, body.changePrices, MAX_UPLOAD_BODY), p_key: key(c) }), 201));
  app.get("/b/:business/prices/:id", async (c) =>
    c.json(await call("get_price_change", { ...who(c), p_change: param(c, "id"), p_after: readQuery(c, query.priceChange).after ?? null })));
  app.post("/b/:business/prices/:id/undo", async (c) => {
    await readBody(c, body.none);
    return c.json(await call("undo_prices", { ...who(c), p_change: param(c, "id"), p_key: key(c) }));
  });
  app.get("/b/:business/stock/:item/prices", async (c) =>
    c.json(await call("price_history", { ...who(c), p_item: param(c, "item"), p_before: readQuery(c, query.priceHistory).before ?? null })));

  // Stock lists: start → rows (500 at a time) → check → look → load
  app.get("/b/:business/uploads", async (c) => {
    const f = readQuery(c, query.uploads);
    return c.json(await call("list_uploads", { ...who(c), p_before: f.before ?? null, p_limit: f.limit ?? null }));
  });
  app.post("/b/:business/uploads", async (c) => {
    const b = await readBody(c, body.startUpload);
    return c.json(await call("start_upload", { ...who(c), p_shop: b.shopId, p_file: b.fileName, p_fingerprint: b.fingerprint.toLowerCase(), p_rows: b.rows, p_key: key(c) }), 201);
  });
  app.post("/b/:business/uploads/:id/rows", async (c) => {
    const b = await readBody(c, body.uploadRows, MAX_UPLOAD_BODY);
    return c.json(await call("put_upload_rows", { ...who(c), p_batch: param(c, "id"), p_rows: b.rows.map((r) => cleanRow(r.rowNo, r.cells)) }));
  });
  app.post("/b/:business/uploads/:id/check", async (c) => {
    await readBody(c, body.none);
    return c.json(await call("check_upload", { ...who(c), p_batch: param(c, "id") }));
  });
  app.get("/b/:business/uploads/:id", async (c) => {
    const f = readQuery(c, query.upload);
    return c.json(await call("get_upload", { ...who(c), p_batch: param(c, "id"), p_show: f.show ?? null, p_after: f.after ?? null, p_limit: f.limit ?? null }));
  });
  app.post("/b/:business/uploads/:id/load", async (c) =>
    c.json(await call("load_upload", { ...who(c), p_batch: param(c, "id"), p_no_links: (await readBody(c, body.loadUpload)).noLinks ?? [], p_key: key(c) })));

  // ---- Roam Plug Admin: Roam staff and analysts, with the second sign-in step. Analysts only look. ----
  app.use("/admin/*", async (c, next) => {
    const role = await call<string | null>("roam_role", { p_actor: c.get("me").id });
    if (!role) throw new Refused(403, { code: "not_roam_staff", message: "This page is for Roam staff." });
    if (jwtAssuranceLevel(c.get("auth")) !== "aal2") throw new Refused(403, { code: "mfa_required", message: "Type the 6 numbers first." });
    if (c.req.method !== "GET" && role === "platform_analyst") throw new Refused(403, { code: "not_allowed", message: "Viewers can look, but not change anything." });
    await next();
  });
  const after = (f: { afterName?: string; afterId?: string; limit?: number }) => ({ p_after_name: f.afterName ?? null, p_after_id: f.afterId ?? null, p_limit: f.limit ?? null });

  app.get("/admin/businesses", async (c) => {
    const f = readQuery(c, query.adminBusinesses);
    return c.json(await call("admin_businesses", { p_actor: c.get("me").id, p_status: f.status ?? null, p_query: f.q ?? null, p_parish: f.parish ?? null, p_asking: f.asking ?? false, p_section: f.section ?? null, ...after(f) }));
  });
  app.get("/admin/businesses/:business", async (c) => c.json(await call("admin_business", who(c))));
  app.get("/admin/businesses/:business/photo-counts", async (c) => c.json(await call("admin_photo_counts", who(c))));
  for (const what of ["approve", "suspend", "reopen"] as const) {
    app.post(`/admin/businesses/:business/${what}`, async (c) => {
      const b = what === "approve" ? await readBody(c, body.none) : await readBody(c, body.roamReason);
      return c.json(await call("admin_set_status", { ...who(c), p_action: what, p_reason: "reason" in b ? b.reason : null, p_key: key(c) }));
    });
  }
  app.post("/admin/businesses/:business/sections/:section", async (c) => {
    const b = await readBody(c, body.answerSection);
    return c.json(await call("admin_answer_section", { ...who(c), p_section: sectionOf(c), p_yes: b.yes, p_reason: b.yes ? null : b.reason, p_key: key(c) }));
  });
  /** Shops whose name or pin waits for Roam. */
  app.get("/admin/shops-to-check", async (c) => {
    const f = readQuery(c, query.shopsToCheck);
    return c.json({ shops: await call("admin_shops_to_check", { p_actor: c.get("me").id, p_business: f.business ?? null }) });
  });
  app.post("/admin/shops-to-check", async (c) => {
    const b = await readBody(c, body.checkShop);
    return c.json(await call("admin_check_shop", { p_actor: c.get("me").id, p_shop: b.shopId, p_answer: b.answer, p_place: b.place ?? null, p_seen: b.seen, p_reason: b.reason ?? null, p_key: key(c) }));
  });
  /** Photos no customer sees yet, or the ones Roam answered in one business. */
  app.get("/admin/photos-to-check", async (c) => {
    const f = readQuery(c, query.photosToCheck);
    return c.json(await call("admin_photos_to_check", { p_actor: c.get("me").id, p_business: f.business ?? null, p_answer: f.answer ?? null, p_after: f.after ?? null }));
  });
  app.post("/admin/photos-to-check", async (c) => {
    const b = await readBody(c, body.checkPhotos);
    return c.json(await call("admin_check_photos", { p_actor: c.get("me").id, p_answers: b.answers, p_key: key(c) }));
  });
  app.get("/admin/stock", async (c) => {
    const f = readQuery(c, query.adminStock);
    await limit(`find:${c.get("me").id}`, 60, 60, "That's a lot of searches. Wait a minute.");
    const size = f.limit ?? 50;
    const rows = await call<Rec[]>("find_stock", {
      p_query: f.q ?? null, p_catalog: f.car ?? null, p_component: f.component ?? null, p_year: f.year ?? null, p_parish: f.parish ?? null,
      p_condition: f.condition ?? null, p_part_type: f.partType ?? null, p_in_stock: f.inStock ?? false, p_business: f.business ?? null, ...after(f), p_limit: size,
    });
    const last = rows[rows.length - 1];
    return c.json({
      items: rows.map((r) => ({
        id: r.item_id, businessId: r.business_id, store: r.business_name, shop: r.location_name, parish: r.parish, name: r.name, brand: r.brand,
        partNumber: r.part_number, condition: r.condition, partType: r.part_type, price: r.price_jmd, onHand: r.on_hand, linked: r.part_master_id != null, updatedAt: r.updated_at,
      })),
      next: rows.length === size ? { afterName: last.name, afterId: last.item_id } : null,
    });
  });
  app.get("/admin/unlinked", async (c) => {
    const f = readQuery(c, query.adminUnlinked);
    return c.json(await call("admin_unlinked", { p_actor: c.get("me").id, p_query: f.q ?? null, p_business: f.business ?? null, ...after(f) }));
  });
  app.get("/admin/link", async (c) => {
    const f = readQuery(c, query.linkPreview);
    return c.json(await call("admin_link_preview", { p_actor: c.get("me").id, p_business: f.business, p_part: f.part }));
  });
  app.post("/admin/link", async (c) => {
    const b = await readBody(c, body.link);
    return c.json(await call("admin_link", { p_actor: c.get("me").id, p_business: b.businessId, p_part: b.partId, p_items: b.itemIds, p_key: key(c) }));
  });
  app.get("/admin/log", async (c) => {
    const f = readQuery(c, query.adminLog);
    return c.json(await call("admin_log", {
      p_actor: c.get("me").id, p_who: f.who ?? null, p_from: f.from ?? null, p_to: f.to ?? null, p_after_at: f.afterAt ?? null, p_after_id: f.afterId ?? null, p_limit: f.limit ?? null,
    }));
  });

  return app;
}
