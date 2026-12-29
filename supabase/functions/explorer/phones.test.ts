import { Hono } from "npm:hono@4.3.11";
import { assertEquals } from "jsr:@std/assert@1";
import { registerPhones, sessionOf } from "./phones.ts";
import { pushToPlug } from "../_shared/plugPush.ts";
import { savesSomething } from "./suspended.ts";

const user = "00000000-0000-4000-8000-000000000001", session = "00000000-0000-4000-8000-000000000002", token = "phone:" + "t".repeat(40);
const jwt = (p: unknown) => `Bearer x.${btoa(JSON.stringify(p))}.y`;
type Call = [string, Record<string, unknown>];
function server(o: { saved?: boolean; busy?: boolean } = {}) {
  const calls: Call[] = []; const app = new Hono();
  const sb = { schema: () => ({ rpc: (fn: string, a: Record<string, unknown>) => { calls.push([fn, a]); return Promise.resolve({ data: fn === "take_token" ? (o.busy ? 60 : null) : fn === "save_phone" ? o.saved ?? true : null, error: null }); } }) };
  registerPhones(app, { admin: () => sb as never, who: (c) => c.req.header("Authorization") ? Promise.resolve({ id: user } as never) : Promise.reject(new Error("Sign in required")), profile: () => Promise.resolve(calls.push(["profile", {}])) });
  return { calls, send: (path: string, body: unknown, auth?: string) => app.request(path, { method: "POST", headers: auth ? { Authorization: auth } : {}, body: typeof body === "string" ? body : JSON.stringify(body) }) };
}

Deno.test("a phone is saved for the person and sign-in the call came with, whatever the body says", async () => {
  const s = server(); const r = await s.send("/phones", { token, version: 7, user: "someone else", session: "x" }, jwt({ session_id: session }));
  assertEquals([r.status, await r.json()], [200, { ok: true }]);
  assertEquals(s.calls.find(([f]) => f === "save_phone")?.[1], { p_user: user, p_session: session, p_token: token, p_version: 7 });
});
Deno.test("no sign-in, no session, an ended one, a bad token and too many tries are refused", async () => {
  const good = jwt({ session_id: session });
  assertEquals((await server().send("/phones", { token })).status, 401);
  assertEquals((await server().send("/phones", { token }, jwt({}))).status, 401);
  assertEquals((await server({ saved: false }).send("/phones", { token }, good)).status, 401);
  assertEquals((await server({ busy: true }).send("/phones", { token }, good)).status, 429);
  for (const bad of [{}, { token: "short" }, { token: `${token} <b>` }, { token: 5 }, { token, version: -1 }, { token, version: "7" }, { token: "t".repeat(9000) }, "not json", "null"]) { const s = server(); assertEquals((await s.send("/phones", bad, good)).status, 422); assertEquals(s.calls.length, 0); }
});
Deno.test("signing out needs no sign-in, is limited, and says the same thing every time", async () => {
  const s = server(); const r = await s.send("/phones/forget", { token });
  assertEquals([r.status, await r.json()], [200, { ok: true }]); assertEquals(s.calls.at(-1), ["forget_phone", { p_token: token }]);
  assertEquals((await server({ busy: true }).send("/phones/forget", { token })).status, 429);
});
Deno.test("someone Roam stopped still keeps their phone right", () => { assertEquals([savesSomething("POST", "/phones"), savesSomething("POST", "/phones/forget"), savesSomething("POST", "/phones/other")], [false, false, true]); });
Deno.test("a broken sign-in gives no session", () => { assertEquals([sessionOf(""), sessionOf("Bearer a"), sessionOf(jwt({ session_id: "1" })), sessionOf(jwt({ session_id: session }))], [null, null, null, session]); });

/** Google, played here: what each phone's answer is, and what it was sent. */
async function sending(phones: Record<string, number>, m: { title: string; body: string; link: string }) {
  const { privateKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey))))}\n-----END PRIVATE KEY-----\n`;
  Deno.env.set("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify({ project_id: "p", client_email: "a@b.test", private_key: pem }));
  const was = globalThis.fetch, sent: Record<string, any>[] = [], forgot: unknown[] = [];
  globalThis.fetch = ((url: string | URL, init?: RequestInit) => {
    if (String(url).includes("oauth2")) return Promise.resolve(Response.json({ access_token: "x", expires_in: 3600 }));
    const { message } = JSON.parse(String(init?.body)); sent.push(message); const s = phones[message.token];
    return Promise.resolve(Response.json(s === 200 ? { name: "x" } : { error: { status: s === 404 ? "NOT_FOUND" : "UNAVAILABLE", details: s === 404 ? [{ errorCode: "UNREGISTERED" }] : [] } }, { status: s }));
  }) as typeof fetch;
  const sb = { schema: () => ({
    rpc: (fn: string, a: { p_token?: string }) => { if (fn === "forget_phone") forgot.push(a.p_token); return Promise.resolve({ data: fn === "phones_to_tell" ? Object.keys(phones).map((token) => ({ token })) : null, error: null }); },
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
  }) };
  try { return { ok: await pushToPlug(sb as never, user, m), sent, forgot }; } finally { globalThis.fetch = was; Deno.env.delete("FCM_SERVICE_ACCOUNT_JSON"); }
}
const HOLD = { title: "It's held for you", body: "Brake pads", link: "/me/holds/1" };
Deno.test("a shop's answer wakes the phone, opens the hold and replaces itself; news waits", async () => {
  const a = await sending({ one: 200, two: 200 }, HOLD); assertEquals([a.ok, a.sent.length, a.forgot], [true, 2, []]);
  const { android, data } = a.sent[0]; assertEquals([android.priority, android.notification.channel_id, android.ttl, data.url], ["HIGH", "holds", "3600s", "https://roamplug.app/open/me/holds/1"]);
  assertEquals(a.sent[1].android.notification.tag, android.notification.tag);
  const b = await sending({ one: 200 }, { title: "News", body: "New routes", link: "/me/alerts" }); assertEquals([b.sent[0].android.priority, b.sent[0].android.notification.channel_id, b.sent[0].android.ttl], ["NORMAL", "alerts", "86400s"]);
  assertEquals(b.sent[0].android.notification.tag === android.notification.tag, false);
});
Deno.test("a phone Google no longer knows is forgotten; one that failed is kept and said so", async () => {
  assertEquals(await sending({ gone: 404 }, HOLD).then((r) => [r.ok, r.forgot]), [true, ["gone"]]);
  assertEquals(await sending({ busy: 503 }, HOLD).then((r) => [r.ok, r.forgot]), [false, []]);
  assertEquals(await sending({ busy: 503, one: 200 }, HOLD).then((r) => r.ok), [true][0]);
  assertEquals(await sending({}, HOLD).then((r) => r.ok), true);
});
