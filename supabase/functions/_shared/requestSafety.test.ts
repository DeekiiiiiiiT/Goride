import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { Hono } from "npm:hono@4.3.11";
import { bodyLimit } from "./bodyLimit.ts";
import { clientIp } from "./clientIp.ts";
import { publicError, readJson, Refusal } from "./publicError.ts";
import { isPushAddress } from "./pushHosts.ts";

const from = (h: Record<string, string>) => clientIp(new Headers(h));

Deno.test("whose connection it is: what Cloudflare says, never what the caller typed", () => {
  assertEquals(from({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }), "1.2.3.4");
  // Typing a new first address each time used to make a new visitor each time.
  assertEquals(from({ "x-forwarded-for": "9.9.9.9, 1.2.3.4" }), "1.2.3.4");
  assertEquals(from({ "x-forwarded-for": "8.8.8.8, 1.2.3.4" }), "1.2.3.4");
  assertEquals(from({ "x-forwarded-for": "9.9.9.9, 1.2.3.4, 10.0.0.7, ::ffff:172.18.0.2" }), "1.2.3.4");
  assertEquals([from({ "x-forwarded-for": "172.18.0.1" }), from({}), from({ "x-forwarded-for": "<script>" })], ["172.18.0.1", "unknown", "unknown"]);
  assertEquals(from({ "cf-connecting-ip": "2a06:98c0:3600::103", "x-forwarded-for": "1.2.3.4" }), "1.2.3.4");
  assertEquals([from({ "cf-connecting-ip": "2001:0DB8:a:b:1:2:3:4" }), from({ "cf-connecting-ip": "2001:db8:a:b:9::1" }), from({ "cf-connecting-ip": "::ffff:1.2.3.4" })], ["2001:db8:a:b", "2001:db8:a:b", "1.2.3.4"]);
});

Deno.test("the database's words never reach the person; ours do", () => {
  const said = (err: unknown) => { const { status, body } = publicError("test", err, "Could not save pin"); return [status, body.error, body.code]; };
  const db = (code: string) => Object.assign(new Error('duplicate key value violates unique constraint "secret_table_pkey"'), { code });
  assertEquals(said(db("23505")), [400, "Could not save pin", "not_saved"]);
  assertEquals(said(db("57014")), [500, "Could not save pin", "try_again"]);
  assertEquals(said({ message: 'relation "explorer.secret" does not exist', code: "42P01" }), [500, "Could not save pin", "try_again"]);
  assertEquals([said("x"), said(null)], [[500, "Could not save pin", "try_again"], [500, "Could not save pin", "try_again"]]);
  assertEquals(said(new Refusal("Sign in required", 401)), [401, "Sign in required", undefined]);
  assertEquals(said({ message: "The store changes this", code: "PT409" }), [409, "The store changes this", undefined]);
});
Deno.test("junk instead of JSON is refused, not a crash", async () => {
  for (const v of [null, [], "x", 5]) await assertRejects(() => readJson({ req: { json: () => Promise.resolve(v) } }), Refusal);
  await assertRejects(() => readJson({ req: { json: () => Promise.reject(new SyntaxError("bad")) } }), Refusal);
  assertEquals(await readJson({ req: { json: () => Promise.resolve({ a: 1 }) } }), { a: 1 });
});

Deno.test("too much at once is refused before it's read, said or not said how big", async () => {
  const app = new Hono(); let read = 0;
  app.use("*", bodyLimit((path) => (path === "/big" ? 100 : path === "/staff" ? null : 10)));
  app.post("*", async (c) => { read += 1; return c.text(await c.req.text()); });
  const post = async (path: string, body: BodyInit, headers = {}) => { const r = await app.request(path, { method: "POST", body, headers }); return [r.status, await r.text()]; };
  const stream = (n: number) => new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < n; i++) c.enqueue(new TextEncoder().encode("abcde")); c.close(); } });
  assertEquals(await post("/a", "0123456789", { "content-length": "10" }), [200, "0123456789"]);
  assertEquals((await post("/a", "0123456789x", { "content-length": "11" }))[0], 413);
  assertEquals((await post("/a", "0", { "content-length": "lots" }))[0], 413);
  assertEquals(await post("/a", stream(2)), [200, "abcdeabcde"]);
  assertEquals(await post("/a", stream(3)), [413, JSON.stringify({ error: "That's too much at once. Try again with less.", code: "too_big" })]);
  assertEquals([(await post("/big", stream(3)))[0], (await post("/staff", stream(30)))[0]], [200, 200]);
  assertEquals(read, 4);
});

Deno.test("an answer never leaves part of what was sent unread, or the live server never delivers it", async () => {
  const app = new Hono();
  app.use("*", bodyLimit((path) => (path === "/staff" ? null : 100)));
  app.post("/open", async (c) => c.text(await c.req.text()));
  app.post("*", (c) => c.json({ error: "Sign in required" }, 401));
  const send = async (path: string, headers: Record<string, string>, pieces = 4) => {
    let left = pieces;
    const body = new ReadableStream<Uint8Array>({ pull(c) { if (left-- > 0) c.enqueue(new Uint8Array(20)); else c.close(); } }, { highWaterMark: 0 });
    const r = await app.request(path, { method: "POST", body, headers }); await r.text();
    return [r.status, left];
  };
  // -1: read right to the end.
  assertEquals(await send("/x", { "content-length": "80" }), [401, -1]);
  assertEquals(await send("/x", { "content-length": "200" }, 10), [413, -1]);
  assertEquals(await send("/x", {}, 10), [413, -1]);
  assertEquals(await send("/staff", {}, 10), [401, -1]);
  assertEquals(await send("/open", { "content-length": "80" }), [200, -1]);
});

Deno.test("alerts only go to the browsers' own services", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-by3p.notify.windows.com/w/?token=x", "https://web.push.apple.com/QK"]) assertEquals(isPushAddress(ok), true, ok);
  for (const bad of ["http://fcm.googleapis.com/x", "https://169.254.169.254/latest", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x", "https://evilnotify.windows.com.co/x", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x", "https://evil.com/?fcm.googleapis.com", "javascript:1", "", null, 5, `https://fcm.googleapis.com/${"a".repeat(3000)}`]) assertEquals(isPushAddress(bad), false, String(bad).slice(0, 60));
});
