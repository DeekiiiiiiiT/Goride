/** The server without a database: sign-in, strict input, error answers, the staff gate, invites, and stock list cleaning.
 *  Who may do what is checked against the real database by scripts/partners-api-checks.mjs. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { createApp, type Deps, type RpcError } from "./app.ts";
import { inviteMail, type Mail } from "./email.ts";
import { cleanRow } from "./stockList.ts";

const B = "9a27e000-0000-4000-8000-000000000001";
const I = "9a27e000-0000-4000-8000-0000000000aa";
type Call = { fn: string; args: Record<string, unknown> };

function setup(answers: Record<string, unknown> = {}, errors: Record<string, RpcError> = {}, mailWorks = true) {
  const calls: Call[] = [];
  const mails: Mail[] = [];
  const deps: Deps = {
    getPerson: (t) => t === "down" ? Promise.reject(new Error("auth 503")) : Promise.resolve(t.startsWith("good") || t.includes(".") ? { id: "u1", email: "a@local.test" } : null),
    rpc: (fn, args) => {
      if (fn !== "take_token") calls.push({ fn, args });
      if (errors[fn]) return Promise.resolve({ data: null, error: errors[fn] });
      return Promise.resolve({ data: fn in answers ? answers[fn] : fn === "take_token" ? null : { ok: true }, error: null });
    },
    sendMail: (m) => { mails.push(m); return Promise.resolve(mailWorks); },
  };
  const app = createApp(deps);
  const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(`/partners${path}`, {
      method,
      headers: { Authorization: "Bearer good", "Content-Type": "application/json", "Idempotency-Key": "key-12345678", ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
  return { req, calls, mails };
}
const aal = (level: string) => ({ Authorization: `Bearer x.${btoa(JSON.stringify({ aal: level }))}.y` });

Deno.test("no sign-in or a bad one: 401, and the database is never asked", async () => {
  const { req, calls } = setup();
  for (const Authorization of ["", "Bearer bad", "Basic good"]) {
    const r = await req("GET", "/me", undefined, { Authorization });
    assertEquals([r.status, (await r.json()).code], [401, "signed_out"]);
  }
  assertEquals(calls, []);
});

Deno.test("the sign-in service is down: try again, not signed out", async () => {
  const r = await setup().req("GET", "/me", undefined, { Authorization: "Bearer down" });
  assertEquals([r.status, (await r.json()).code], [503, "try_again"]);
});

Deno.test("input: unknown fields, wrong types and missing request keys are refused before the database", async () => {
  const { req, calls } = setup();
  const sale = { shopId: I, lines: [{ itemId: I, qty: 1 }] };
  for (
    const [path, body, headers] of [
      [`/b/${B}/sales`, { ...sale, businessId: B }],
      [`/b/${B}/sales`, { ...sale, lines: [{ itemId: I, qty: 1, cost: 5 }] }],
      [`/b/${B}/sales`, { ...sale, lines: [] }],
      [`/b/${B}/sales`, { ...sale, lines: Array.from({ length: 51 }, () => ({ itemId: I, qty: 1 })) }],
      [`/b/${B}/sales`, { ...sale, lines: [{ itemId: I, qty: "2" }] }],
      [`/b/${B}/sales`, { ...sale, lines: [{ itemId: I, qty: 1.5 }] }],
      [`/b/${B}/sales`, sale, { "Idempotency-Key": "" }],
      [`/b/${B}/moves`, { kind: "sold", itemId: I, qty: 1 }],
      [`/b/${B}/moves`, { kind: "correction", itemId: I, qty: 1, reason: "Lost" }],
      [`/b/${B}/invites`, { email: "a@b.co", role: "owner" }],
      [`/b/${B}/shops`, { name: "S", parish: "Kingston", lat: 18 }],
      [`/b/${B}/shops`, { name: "S", parish: "Miami" }],
      [`/b/${B}/shops`, { name: "S", parish: "Kingston", hours: { mon: ["17:00", "08:00"] } }],
      [`/b/${B}/stock`, { shopId: I, name: "X", count: 1, price: 4.555 }],
    ] as [string, unknown, Record<string, string>?][]
  ) {
    const r = await req("POST", path, body, headers);
    assertEquals(r.status, 422, JSON.stringify(body));
  }
  assertEquals((await req("POST", `/b/${B}/sales`, "{oops")).status, 400);
  assertEquals((await req("GET", `/b/${B}/stock?business=${B}`)).status, 422);
  assertEquals((await req("GET", `/b/${B}/stock?sort=count&afterKey=abc&afterId=${I}`)).status, 422);
  assertEquals((await req("GET", `/b/not-an-id/stock`)).status, 404);
  assertEquals((await req("POST", `/b/${B}/sales`, JSON.stringify({ x: "a".repeat(70_000) }))).status, 413);
  assertEquals(calls, []);
});

Deno.test("a good sale reaches the database with the person from the sign-in", async () => {
  const { req, calls } = setup({ record_sale: { saleId: "s" } });
  const r = await req("POST", `/b/${B}/sales`, { shopId: I, lines: [{ itemId: I, qty: 2, price: 4500.5 }], note: "" });
  assertEquals([r.status, await r.json()], [201, { saleId: "s" }]);
  assertEquals(r.headers.get("Cache-Control"), "no-store");
  assertEquals(calls, [{ fn: "record_sale", args: { p_actor: "u1", p_business: B, p_location: I, p_lines: [{ itemId: I, qty: 2, price: 4500.5 }], p_note: "", p_key: calls[0].args.p_key } }]);
  // The key travels with a fingerprint of what was asked, so a repeat with something else in it can be told apart.
  assertEquals(/^key-12345678\|[0-9a-f]{32}$/.test(String(calls[0].args.p_key)), true);
});

Deno.test("database refusals keep their status and details; anything else says nothing about the inside", async () => {
  const of = async (e: RpcError) => {
    const r = await setup({}, { get_item: e }).req("GET", `/b/${B}/stock/${I}`);
    return [r.status, await r.json(), r.headers.get("Retry-After")];
  };
  assertEquals(await of({ code: "PT409", message: "Only 2 in stock.", details: '{"code":"below_zero","onHand":2}' }), [409, { code: "below_zero", onHand: 2, message: "Only 2 in stock." }, null]);
  assertEquals(await of({ code: "PT429", message: "Wait.", details: '{"code":"too_many","retryAfter":30}' }), [429, { code: "too_many", retryAfter: 30, message: "Wait." }, "30"]);
  assertEquals((await of({ code: "23514", message: "violates check constraint secret_name" }))[1], { code: "invalid", message: "Check what you typed and try again." });
  assertEquals(await of({ code: "42P01", message: "relation secret does not exist" }), [500, { code: "server_error", message: "Something went wrong. Try again." }, null]);
});

Deno.test("too fast: 429 with Retry-After", async () => {
  const r = await setup({ take_token: 12 }).req("POST", `/b/${B}/sales`, {});
  assertEquals([r.status, r.headers.get("Retry-After")], [429, "12"]);
});

Deno.test("Roam Plug Admin: needs a Roam role, then the second step; analysts only look", async () => {
  const go = async (role: string | null, level: string, method = "GET", path = "/admin/businesses", body?: unknown) => {
    const { req, calls } = setup({ roam_role: role });
    const r = await req(method, path, body, aal(level));
    return [r.status, (await r.json()).code, calls.some((c) => c.fn !== "roam_role")];
  };
  assertEquals(await go(null, "aal2"), [403, "not_roam_staff", false]);
  assertEquals(await go("platform_owner", "aal1"), [403, "mfa_required", false]);
  assertEquals(await go("platform_owner", "aal2"), [200, undefined, true]);
  assertEquals(await go("platform_analyst", "aal2"), [200, undefined, true]);
  for (const what of ["approve", "suspend", "reopen"]) {
    assertEquals(await go("platform_analyst", "aal2", "POST", `/admin/businesses/${B}/${what}`, {}), [403, "not_allowed", false]);
  }
  assertEquals(await go("platform_support", "aal2", "POST", `/admin/businesses/${B}/suspend`, {}), [422, "invalid", false]);
});

Deno.test("invites: the link is mailed once, only its hash reaches the database, and a failed email says so", async () => {
  const toSend = { email: "new@shop.test", role: "staff", business: "A & B <Parts>\nLtd", by: "Pat" };
  const one = setup({ send_invite: { inviteId: I }, invite_to_send: toSend });
  const r = await one.req("POST", `/b/${B}/invites`, { email: " New@Shop.test ", role: "staff" });
  const answer = await r.text();
  assertEquals([r.status, JSON.parse(answer)], [201, { inviteId: I, emailSent: true }]);
  const token = /#([0-9a-f]{64})/.exec(one.mails[0].text)![1];
  assert(!answer.includes(token) && !JSON.stringify(one.calls).includes(token), "the token leaked");
  assertEquals(one.calls[0].args.p_email, "new@shop.test");
  assertEquals(one.calls.map((c) => c.fn), ["send_invite", "invite_to_send", "invite_sent"]);
  assertEquals(one.mails[0].subject, "A & B <Parts> Ltd invited you to Roam Plug Partners");
  assert(one.mails[0].html.includes("A &#38; B &#60;Parts&#62;"));

  const again = setup({ send_invite: { inviteId: I }, invite_to_send: null, invite_was_sent: true });
  assertEquals(await (await again.req("POST", `/b/${B}/invites`, { email: "new@shop.test", role: "staff" })).json(), { inviteId: I, emailSent: true });
  assertEquals(again.mails.length, 0);

  const down = setup({ send_invite: { inviteId: I }, invite_to_send: toSend }, {}, false);
  assertEquals(await (await down.req("POST", `/b/${B}/invites`, { email: "new@shop.test", role: "staff" })).json(), { inviteId: I, emailSent: false });
  assert(!down.calls.some((c) => c.fn === "invite_sent"));
});

Deno.test("inviteMail: the token is after the #", () => {
  assert(inviteMail({ email: "a@b.co", role: "manager", business: "B", by: "P" }, "t0k", "https://x.test/").text.includes("https://x.test/invite#t0k"));
});

Deno.test("stock list rows: cleaned, or skipped with a reason in plain words", () => {
  const ok = cleanRow(1, { name: "  Front   pads ", price: "J$4,500.00", count: "12", cost: 3000.129, partType: "Genuine", condition: "USED", sku: "a-1", lowStockAt: "2.0", shelfSpot: "", extra: "x" });
  assertEquals(ok.problem, null);
  assertEquals(ok.data, { name: "Front pads", price: 4500, count: 12, cost: 3000.13, partType: "genuine", condition: "used", sku: "a-1", lowStockAt: 2 });
  assert(!("extra" in ok.raw));
  const why = (c: Record<string, string | number | null>) => cleanRow(1, { name: "X", count: 1, ...c }).problem;
  assertEquals(why({ name: " " }), "Name is empty");
  assertEquals(why({ count: null }), "Count is empty");
  assertEquals(why({ count: 0 }), null);
  assertEquals(why({ count: "2.5" }), "Count isn't a whole number");
  assertEquals(why({ count: -3 }), "Count is below 0");
  assertEquals(why({ price: "call" }), "Price isn't a number");
  assertEquals(why({ price: "4,50" }), "Price isn't a number");
  assertEquals(why({ cost: "-5" }), "Cost is below 0");
  for (const d of ["1-Mar", "Mar-26", "12/03/2026", "2026-03-01", "3 Sept 2026", "4 March", "December-25"]) assertEquals(why({ partNumber: d }), "Part number looks like a date");
  for (const p of ["04465-B1010", "MAR-1234X", "DECAL-100", "MARKER-4", "OCTANE-93", "90919-01253", "1-2-3"]) assertEquals(why({ partNumber: p }), null, p);
  assertEquals(why({ barcode: "4.90E+12" }), "Barcode was changed by Excel");
  assertEquals(why({ condition: "ok" }), "Condition must be New, Used or Rebuilt");
  assertEquals(why({ partType: "OEM" }), "Type must be Genuine or Aftermarket");
  assertEquals(why({ shelfSpot: "a".repeat(41) }), "Shelf spot is longer than 40 letters");
});
