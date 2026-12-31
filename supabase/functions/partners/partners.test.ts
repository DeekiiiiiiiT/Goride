/** The server without a database: sign-in, strict input, error answers, the staff gate, invites, and stock list cleaning.
 *  Who may do what is checked against the real database by scripts/partners-api-checks.mjs. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { sendFcmPush } from "../_shared/fcmSend.ts";
import { createApp, type Deps, MIN_APP, morningPush, type Push, type Pushed, type RpcError } from "./app.ts";
import { inviteMail, type Mail, type Closing, closingMail, type Morning, morningMail, type Sent } from "./email.ts";
import { phoneNumber } from "./input.ts";
import { MAX_BYTES, photoFiles, readPhoto } from "./photos.ts";
import { cleanRow } from "./stockList.ts";

const B = "9a27e000-0000-4000-8000-000000000001";
const I = "9a27e000-0000-4000-8000-0000000000aa";
type Call = { fn: string; args: Record<string, unknown> };

function setup(answers: Record<string, unknown> = {}, errors: Record<string, RpcError> = {}, mail: Sent | Sent[] = "sent", push: Pushed[] = []) {
  const calls: Call[] = [];
  const mails: Mail[] = [];
  const pushes: Push[] = [];
  const store = { broken: "", put: [] as [string, string, number][], removed: [] as string[] };
  const priv = { put: [] as string[], removed: [] as string[], off: false };
  const told: { userId: string; link: string }[] = [];
  const deps: Deps = {
    getPerson: (t) => t === "down" ? Promise.reject(new Error("auth 503")) : Promise.resolve(t.startsWith("good") || t.includes(".") ? { id: "u1", email: "a@local.test" } : null),
    rpc: (fn, args) => {
      if (fn !== "take_token") calls.push({ fn, args });
      if (errors[fn]) return Promise.resolve({ data: null, error: errors[fn] });
      return Promise.resolve({ data: fn in answers ? answers[fn] : fn === "take_token" ? null : { ok: true }, error: null });
    },
    files: () => ({
      put: (k, b, t) => { if (store.broken && k.includes(store.broken)) return Promise.reject(new Error("R2 500")); store.put.push([k, t, b.length]); return Promise.resolve(); },
      remove: (ks) => { if (store.broken && ks[0].includes(store.broken)) return Promise.reject(new Error("R2 500")); store.removed.push(...ks); return Promise.resolve(); },
    }),
    orderFiles: () => {
      if (priv.off) throw new Error("no private storage settings");
      return { put: (k) => { priv.put.push(k); return Promise.resolve(); }, remove: (ks) => { priv.removed.push(...ks); return Promise.resolve(); }, link: (k) => Promise.resolve(`https://private/${k}?soon`) };
    },
    sendMail: (m) => { mails.push(m); return Promise.resolve(Array.isArray(mail) ? mail[mails.length - 1] : mail); },
    sendPush: (p) => { pushes.push(p); return p.token.includes("throws") ? Promise.reject(new Error("no answer")) : Promise.resolve(push[pushes.length - 1] ?? "sent"); },
    tellPlug: (userId, m) => { told.push({ userId, link: m.link }); return userId === "throws" ? Promise.reject(new Error("no answer")) : Promise.resolve(userId !== "later"); },
    isTimer: (r) => r.headers.get("X-Fleet-Cron-Secret") === "timer",
    mailGapMs: 0,
  };
  const app = createApp(deps);
  const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(`/partners${path}`, {
      method,
      headers: { Authorization: "Bearer good", "Content-Type": "application/json", "Idempotency-Key": "key-12345678", ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body),
    });
  return { req, calls, mails, pushes, store, told, priv };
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
      [`/b/${B}/moves`, { kind: "returned", itemId: I, qty: 1, reason: "x", sellable: true, supplierId: I }],
      [`/b/${B}/reorder/ordered`, { items: [] }],
      [`/b/${B}/reorder/ordered`, { items: [{ itemId: I, qty: 0 }] }],
      [`/b/${B}/reorder/ordered`, { items: [{ itemId: I, qty: 100_001 }] }],
      [`/b/${B}/reorder/ordered`, { items: Array.from({ length: 201 }, () => ({ itemId: I, qty: 1 })) }],
      [`/b/${B}/suppliers`, { name: " " }],
      [`/b/${B}/suppliers`, { name: "S", phone: "12345" }],
      [`/b/${B}/suppliers`, { name: "S", phone: "call me" }],
      [`/b/${B}/suppliers`, { name: "S", note: "n".repeat(301) }],
      [`/b/${B}/invites`, { email: "a@b.co", role: "owner" }],
      [`/b/${B}/shops`, { name: "S", parish: "Kingston", lat: 18 }],
      [`/b/${B}/shops`, { name: "S", parish: " " }],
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

Deno.test("an offline sale: how long ago is in the address, so sending it again is the same request", async () => {
  const { req, calls } = setup({ record_sale: { saleId: null, lateId: "l" }, kept_parts: { parts: [] }, take_token: null });
  const sale = { shopId: I, lines: [{ itemId: I, qty: 1, price: 100 }], note: null };
  for (const ago of ["60", "7200.5"]) assertEquals((await req("POST", `/b/${B}/sales?ago=${ago}`, sale)).status, 201);
  const sales = calls.filter((c) => c.fn === "record_sale");
  assertEquals(sales.map((c) => c.args.p_ago), [60, 7200.5]);
  assertEquals(sales[0].args.p_key, sales[1].args.p_key);
  for (const bad of ["ago=-1", "ago=x", "ago=99999999", "when=1"]) assertEquals((await req("POST", `/b/${B}/sales?${bad}`, sale)).status, 422);
  assertEquals((await req("GET", `/b/${B}/kept-parts?since=2026-12-23T10:00:00Z&after=${I}`)).status, 200);
  assertEquals(calls.at(-1), { fn: "kept_parts", args: { p_actor: "u1", p_business: B, p_since: "2026-12-23T10:00:00Z", p_after: I } });
  assertEquals((await req("POST", `/b/${B}/late-sales/${I}/remove`, { reason: "" })).status, 422);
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

  const down = setup({ send_invite: { inviteId: I }, invite_to_send: toSend }, {}, "refused");
  assertEquals(await (await down.req("POST", `/b/${B}/invites`, { email: "new@shop.test", role: "staff" })).json(), { inviteId: I, emailSent: false });
  assert(!down.calls.some((c) => c.fn === "invite_sent"));
});

Deno.test("phones: every way of typing the same number is the same chat, and nonsense is refused", () => {
  for (const v of ["876-555-0142", "(876) 555 0142", "+1 876 555 0142", "1 876 555 0142", "555-0142", "8765550142"]) assertEquals(phoneNumber(v), "18765550142", v);
  assertEquals(phoneNumber("+44 20 7946 0958"), "442079460958");
  for (const v of ["", "12345", "555-01", "876-555-0142 ext 4", "0001234567", "+1 876 555", "+", "abc", "1234567890123456789"]) assertEquals(phoneNumber(v), null, v);
});

const morning = (o: Partial<Morning> = {}): Morning => ({ id: "m1", businessId: B, email: "a@local.test", role: "owner", business: "Half Way Tree Auto Supplies", total: 5, new: 3, items: [
  { name: "Car battery 55B24L", brand: "Yuasa", state: "out", left: 0, shop: null }, { name: "Spark plug", brand: "NGK", state: "low", left: 4, shop: null },
  { name: "Engine oil 5W-30, 4 L", brand: null, state: "running_out", left: 1200, shop: null }], ...o });
Deno.test("the morning email: what it says, one part, sixteen, two shops, symbols", () => {
  const m = morningMail(morning(), "https://x.test/");
  assertEquals(m.subject, "3 parts to reorder at Half Way Tree Auto Supplies");
  assertEquals(m.text, "New today:\n- Car battery 55B24L (Yuasa): out of stock\n- Spark plug (NGK): 4 left\n- Engine oil 5W-30, 4 L: 1,200 left\n\n5 parts to reorder in all.\n\n" +
    "See the list: https://x.test/reorder?business=" + B + "\n\nYou get this because you're an owner of Half Way Tree Auto Supplies. Turn it off in Reorder: https://x.test/reorder?business=" + B + "&morning=1");
  assert(m.html.includes('href="https://x.test/reorder') && m.html.includes("<li>Spark plug (NGK): 4 left</li>"));
  const one = morningMail(morning({ role: "manager", total: 1, new: 1, items: [{ name: "Plug", brand: "NGK", state: "low", left: 1, shop: "Spanish Town shop" }] }), "https://x.test");
  assertEquals(one.subject, "1 part to reorder at Half Way Tree Auto Supplies");
  assert(one.text.includes("- Plug (NGK, Spanish Town shop): 1 left\n\n1 part to reorder in all.") && one.text.includes("because you turned it on for Half Way Tree"));
  assert(morningMail(morning({ new: 16, total: 20, items: Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, brand: null, state: "out", left: 0, shop: null })) }), "https://x.test").text.includes("- P9: out of stock\n- and 6 more\n"));
  const odd = morningMail(morning({ business: "A & B\r\nBcc: x@y.z", items: [{ name: "<b>Pad</b>\n1", brand: '"Q"', state: "out", left: 0, shop: null }] }), "https://x.test");
  assert(!/[\r\n]/.test(odd.subject) && !odd.html.includes("<b>Pad"));
});

Deno.test("the morning job: only the timer, each result told to the database, unclear ones left alone", async () => {
  const emails = ["e1", "e2", "e3"].map((id) => morning({ id }));
  const no = setup({ take_morning_emails: { emails, held: 0 } });
  for (const secret of ["", "wrong"]) assertEquals((await no.req("POST", "/jobs/morning-email", {}, { "X-Fleet-Cron-Secret": secret })).status, 403);
  assertEquals([no.calls.length, no.mails.length], [0, 0]);
  const yes = setup({ take_morning_emails: { emails, held: 2 } }, {}, ["sent", "refused", "unknown"]);
  const r = await yes.req("POST", "/jobs/morning-email", {}, { "X-Fleet-Cron-Secret": "timer", Authorization: "" });
  assertEquals([r.status, await r.json()], [200, { sent: 1, refused: 1, unknown: 1, held: 2 }]);
  assertEquals(yes.calls.filter((c) => c.fn !== "job_note").map((c) => [c.fn, c.args.p_id, c.args.p_sent]), [["take_morning_emails", undefined, undefined], ["finish_morning_email", "e1", true], ["finish_morning_email", "e2", false]]);
  assertEquals(yes.calls.at(-1), { fn: "job_note", args: { p_job: "partners-morning-email", p_ok: true } });
  assertEquals(yes.mails.map((m) => m.once), ["partners-morning-e1", "partners-morning-e2", "partners-morning-e3"]);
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

Deno.test("prices: only what the page may send gets through, and the same key with other prices is another request", async () => {
  const { req, calls } = setup();
  const p = `/b/${B}/prices`; const one = { id: I, was: 850, price: 920 };
  const ok = { how: "raise", percent: 8, amount: null, round: 10, items: [one] };
  for (
    const [method, path, body, headers] of [
      ["POST", p, { ...ok, percent: 0 }], ["POST", p, { ...ok, percent: 500.01 }], ["POST", p, { ...ok, percent: 8.125 }], ["POST", p, { ...ok, amount: 5 }],
      ["POST", p, { ...ok, percent: null }], ["POST", p, { ...ok, round: 5 }], ["POST", p, { ...ok, round: null }], ["POST", p, { ...ok, how: "lower", percent: 99.5 }],
      ["POST", p, { ...ok, how: "undo" }], ["POST", p, { ...ok, how: "typed" }], ["POST", p, { ...ok, items: [] }], ["POST", p, { ...ok, items: [{ ...one, price: -1 }] }],
      ["POST", p, { ...ok, items: [{ ...one, price: null }] }], ["POST", p, { ...ok, items: [{ id: I, price: 1 }] }], ["POST", p, { ...ok, items: [{ ...one, cost: 1 }] }],
      ["POST", p, { ...ok, items: Array.from({ length: 5001 }, () => one) }], ["POST", p, ok, { "Idempotency-Key": "" }],
      ["POST", `${p}/parts`, {}], ["POST", `${p}/parts`, { ids: [] }], ["POST", `${p}/parts`, { ids: [I], filter: {} }], ["POST", `${p}/parts`, { filter: { archived: true } }],
      ["POST", `${p}/${I}/undo`, { force: true }], ["GET", `${p}?afterId=${I}`, undefined], ["GET", `${p}/${I}?after=-1`, undefined],
      ["GET", `/b/${B}/stock/${I}/prices?before=x`, undefined], ["GET", `/b/${B}/stock?supplier=x`, undefined], ["GET", `/b/${B}/labels?shop=${I}&change=${I}&noBarcode=1`, undefined],
    ] as [string, string, unknown, Record<string, string>?][]
  ) {
    const r = await req(method, path, body, headers);
    assert([400, 422].includes(r.status), `${method} ${path} ${JSON.stringify(body)?.slice(0, 90)}: ${r.status}`);
    await r.body?.cancel();
  }
  assertEquals(calls, []);
  // Big lists are over the usual body limit: they get through, and their prices are still part of what the key stands for.
  const big = (price: number) => ({ ...ok, items: Array.from({ length: 5000 }, (_, i) => ({ id: I, was: 1, price: i ? 2 : price })) });
  for (const price of [2, 3]) assertEquals((await req("POST", p, big(price))).status, 201);
  assert(calls[0].args.p_key !== calls[1].args.p_key && String(calls[0].args.p_key).length > 20, "the prices aren't in the key");
});

Deno.test("labels and shelf counts: only what the page may send gets through", async () => {
  const { req, calls } = setup();
  const c = `/b/${B}/counts/${I}`;
  for (
    const [method, path, body, headers] of [
      ["PUT", `${c}/parts/${I}`, { was: null }],
      ["PUT", `${c}/parts/${I}`, { set: 1, add: 1, was: null }],
      ["PUT", `${c}/parts/${I}`, { set: -1, was: null }],
      ["PUT", `${c}/parts/${I}`, { set: 10_000_001, was: null }],
      ["PUT", `${c}/parts/${I}`, { set: 1.5, was: null }],
      ["PUT", `${c}/parts/${I}`, { set: 1, was: null, expected: 4 }],
      ["PUT", `${c}/parts/${I}`, { set: 1, was: null }, { "Idempotency-Key": "" }],
      ["PUT", `${c}/parts/${I}?ago=-1`, { set: 1, was: null }],
      ["PUT", `${c}/parts/${I}?late=1`, { set: 1, was: null }],
      ["POST", `${c}/none`, { items: [] }],
      ["POST", `${c}/none`, { items: Array.from({ length: 201 }, () => I) }],
      ["POST", `${c}/finish`, {}],
      ["POST", `/b/${B}/counts`, {}],
      ["GET", `${c}/check?show=everything`, undefined],
      ["GET", `/b/${B}/labels?shop=${I}&ids=${Array.from({ length: 101 }, () => I).join()}`, undefined],
      ["GET", `/b/${B}/labels?ids=${I}`, undefined],
    ] as [string, string, unknown, Record<string, string>?][]
  ) {
    const r = await req(method, path, body, headers);
    assert([400, 422].includes(r.status), `${method} ${path} ${JSON.stringify(body)?.slice(0, 60)}: ${r.status}`);
    await r.body?.cancel();
  }
  assertEquals(calls, []);
});

Deno.test("what a business does: only the two kinds, and Roam's no needs a reason", async () => {
  const { req, calls } = setup({ roam_role: "platform_owner" });
  const join = { business: { name: "Dee's Garage", phone: "876-555-0100", email: "a@local.test", parish: "Kingston" }, shop: { name: "Main", parish: "Kingston" } };
  const roam = aal("aal2"); const at = `/admin/businesses/${B}/sections`;
  for (
    const [method, path, body, headers] of [
      ["POST", "/join", { ...join, sections: [] }], ["POST", "/join", { ...join, sections: ["facilities"] }], ["POST", "/join", { ...join, sections: ["mechanics", "mechanics"] }], ["POST", "/join", { ...join, sections: { mechanics: true } }],
      ["PUT", `/b/${B}/sections/mechanics`, {}], ["PUT", `/b/${B}/sections/mechanics`, { on: 1 }], ["PUT", `/b/${B}/sections/mechanics`, { on: true, approved: true }], ["PUT", `/b/${B}/sections/facilities`, { on: true }],
      ["PUT", `/b/${B}/sections/mechanics`, { on: true }, { "Idempotency-Key": "" }],
      ["POST", `${at}/mechanics`, { yes: false }, roam], ["POST", `${at}/mechanics`, { yes: false, reason: " " }, roam], ["POST", `${at}/mechanics`, { yes: true, reason: "x" }, roam], ["POST", `${at}/other`, { yes: true }, roam],
    ] as [string, string, unknown, Record<string, string>?][]
  ) {
    const r = await req(method, path, body, headers);
    assert([400, 404, 422].includes(r.status), `${method} ${path} ${JSON.stringify(body)}: ${r.status}`);
    await r.body?.cancel();
  }
  assertEquals(calls.filter((x) => x.fn !== "roam_role"), []);
  assertEquals((await req("POST", "/join", { ...join, sections: ["mechanics"] })).status, 201);
  assertEquals((await req("PUT", `/b/${B}/sections/mechanics`, { on: false })).status, 200);
  assertEquals((await req("POST", `${at}/mechanics`, { yes: false, reason: " No workshop " }, roam)).status, 200);
  assertEquals((await req("POST", `${at}/mechanics`, { yes: true }, aal("aal1"))).status, 403);
  const did = calls.filter((x) => x.fn !== "roam_role");
  assertEquals(did.map((x) => x.fn), ["join_business", "set_section", "admin_answer_section"]);
  assertEquals([did[1].args.p_section, did[1].args.p_on, did[2].args.p_yes, did[2].args.p_reason], ["mechanics", false, false, "No workshop"]);
});

Deno.test("a garage: prices, notes and days are checked before the database", async () => {
  const { req, calls } = setup({ save_services: { shopId: I }, set_orders: { shopId: I }, shop_services: { shopId: I } });
  const at = `/b/${B}/shops/${I}`; const set = { service: "belts", on: true, mode: "set", car: 5000, suv: null, pickup: null, parts: "none", note: null };
  for (
    const [path, body] of [
      ["services", {}], ["services", { services: [] }], ["services", { services: [set, set] }], ["services", { services: [{ ...set, service: "Belts" }] }], ["services", { services: [{ ...set, car: null }] }],
      ["services", { services: [{ ...set, parts: null }] }], ["services", { services: [{ ...set, mode: undefined }] }], ["services", { services: [{ ...set, mode: "look" }] }], ["services", { services: [{ ...set, car: -1 }] }],
      ["services", { services: [{ ...set, car: 10_000_000 }] }], ["services", { services: [{ ...set, car: 1.234 }] }], ["services", { services: [{ ...set, car: "5" }] }], ["services", { services: [{ ...set, note: "a".repeat(81) }] }], ["services", { services: [{ ...set, by: 1 }] }],
      ["orders", {}], ["orders", { on: 1 }], ["orders", { carsAnHour: 0 }], ["orders", { carsAnHour: 21 }], ["orders", { carsAnHour: 1.5 }], ["orders", { fee: null }], ["orders", { closedDays: ["2027-02-30"] }], ["orders", { closedDays: ["soon"] }], ["orders", { closedDays: Array(61).fill("2027-01-01") }], ["orders", { since: "x" }],
    ] as [string, unknown][]
  ) {
    const r = await req("PUT", `${at}/${path}`, body); const said = await r.json();
    assertEquals([path, JSON.stringify(body), r.status], [path, JSON.stringify(body), 422]); assert(said.message);
  }
  assertEquals(calls, []);
  for (const s of [set, { service: "belts", on: false }, { service: "belts", on: true, mode: "look", note: "Bring the car early" }]) { const r = await req("PUT", `${at}/services`, { services: [s] }); assertEquals(r.status, 200); await r.body?.cancel(); }
  for (const o of [{ on: true }, { problems: true, fee: 0, feeOff: false }, { closedDays: ["2028-02-29"] }]) { const r = await req("PUT", `${at}/orders`, o); assertEquals(r.status, 200); await r.body?.cancel(); }
  assertEquals((await req("GET", `${at}/services`)).status, 200);
  assertEquals(calls.map((c) => c.fn), ["save_services", "save_services", "save_services", "set_orders", "set_orders", "set_orders", "shop_services"]); assertEquals(calls[0].args.p_shop, I);
});

Deno.test("holds: only what the page may send gets through, and no customer in an address", async () => {
  const { req, calls } = setup({ save_hold: { holdId: "h" } });
  const good = { itemId: I, qty: 1, name: "Andre Brown", phone: null };
  for (
    const [method, path, body, headers] of [
      ["POST", "/holds", good],
      ["POST", "/holds", { ...good, day: "2026-12-23", hours: 2 }],
      ["POST", "/holds", { ...good, day: "2026-02-30" }],
      ["POST", "/holds", { ...good, hours: 25 }],
      ["POST", "/holds", { ...good, hours: 2, name: " " }],
      ["POST", "/holds", { ...good, hours: 2, phone: "javascript:1" }],
      ["POST", "/holds", { ...good, hours: 2, price: 1 }],
      ["POST", "/holds", { ...good, hours: 2 }, { "Idempotency-Key": "" }],
      ["PATCH", `/holds/${I}`, {}],
      ["PATCH", `/holds/${I}`, { itemId: I }],
      ["GET", "/holds?q=Andre", undefined],
      ["GET", "/holds?shop=1", undefined],
    ] as [string, string, unknown, Record<string, string>?][]
  ) {
    const r = await req(method, `/b/${B}${path}`, body, headers);
    assert([400, 422].includes(r.status), `${method} ${path} ${JSON.stringify(body)}: ${r.status}`);
    await r.body?.cancel();
  }
  assertEquals(calls, []);
  assertEquals((await req("POST", `/b/${B}/holds`, { ...good, name: " Andre Brown ", hours: 2 })).status, 201);
  assertEquals([calls[0].fn, calls[0].args.p_hold, calls[0].args.d], ["save_hold", null, { ...good, hours: 2 }]);
  assert(!String(calls[0].args.p_key).includes("Andre"));
});

Deno.test("asking Roam: only the four boxes get through, and a part's words never sit in an address", async () => {
  const { req, calls } = setup({ ask_roam: { ask: null }, list_asks: { asks: [] }, stop_asking: { itemId: I } });
  const good = { name: "Fan belt", maker: "Bando", partNumber: "4PK890", car: null };
  for (const [method, path, body, headers] of [
    ["POST", `/stock/${I}/ask`, { ...good, maker: " " }], ["POST", `/stock/${I}/ask`, { ...good, name: "x".repeat(161) }], ["POST", `/stock/${I}/ask`, { ...good, shopName: "Me" }],
    ["POST", `/stock/${I}/ask`, good, { "Idempotency-Key": "" }], ["POST", "/stock/1/ask", good], ["DELETE", "/stock/1/ask", undefined], ["DELETE", `/stock/${I}/ask`, undefined, { "Idempotency-Key": "" }],
  ] as [string, string, unknown, Record<string, string>?][]) {
    const r = await req(method, `/b/${B}${path}`, body, headers); assert(r.status >= 400 && r.status < 500, `${method} ${path}: ${r.status}`); await r.body?.cancel();
  }
  assertEquals(calls, []);
  assertEquals((await req("POST", `/b/${B}/stock/${I}/ask`, { ...good, name: " Fan belt " })).status, 201);
  assertEquals([calls[0].fn, calls[0].args.p_item, calls[0].args.d], ["ask_roam", I, good]);
});

// ─── Photos ──────────────────────────────────────────────────────────────────
const bytes = (...x: (number[] | string | Uint8Array)[]) => new Uint8Array(x.flatMap((p) => typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : [...p]));
const n32 = (n: number) => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const n16 = (n: number) => [n >> 8, n & 255];
const chunk = (kind: string, data: number[] = []) => bytes(n32(data.length), kind, data, [0, 0, 0, 0]);
const png = (w: number, h: number, ...extra: Uint8Array[]) => bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], chunk("IHDR", [...n32(w), ...n32(h), 8, 2, 0, 0, 0]), ...extra, chunk("IDAT", [1, 2, 3]), chunk("IEND"));
const part = (kind: number, data: Uint8Array) => bytes([0xff, kind], n16(data.length + 2), data);
const jpg = (w: number, h: number, ...extra: Uint8Array[]) => bytes([0xff, 0xd8], part(0xe0, bytes("JFIF", [0, 1, 1])), ...extra, part(0xc0, bytes([8], n16(h), n16(w), [3])), part(0xda, bytes([1, 2, 3])), [7, 7, 0xff, 0xd9]);
const riff = (...chunks: Uint8Array[]) => { const b = bytes("WEBP", ...chunks); return bytes("RIFF", n32(b.length).reverse(), b); };
const wchunk = (kind: string, d: number[]) => bytes(kind, n32(d.length).reverse(), d, d.length % 2 ? [0] : []);
const vp8x = (w: number, h: number) => wchunk("VP8X", [0, 0, 0, 0, ...n32(w - 1).reverse().slice(0, 3), ...n32(h - 1).reverse().slice(0, 3)]);
const vp8 = (w: number, h: number) => wchunk("VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, w & 255, w >> 8, h & 255, h >> 8]);
const vp8l = (w: number, h: number) => { const n = (w - 1) + (h - 1) * 16384; return wchunk("VP8L", [0x2f, n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24, 0]); };
const pair = (big: Uint8Array, small: Uint8Array = png(320, 320)) => bytes(n32(big.length), big, small);
const verdict = (b: Uint8Array) => { const r = readPhoto(b); return "bad" in r ? r.bad : `${r.big.ext} ${r.big.width}x${r.big.height} + ${r.small.ext} ${r.small.width}`; };

Deno.test("photos: what a file is and how big, from its insides", () => {
  assertEquals(verdict(pair(jpg(1600, 900))), "jpg 1600x900 + png 320");
  assertEquals(verdict(pair(riff(vp8(1200, 1600)), jpg(300, 300))), "webp 1200x1600 + jpg 300");
  assertEquals(verdict(pair(riff(vp8l(1600, 1599)))), "webp 1600x1599 + png 320");
  assertEquals(verdict(pair(riff(vp8x(1024, 7), vp8(1024, 7)))), "webp 1024x7 + png 320");
  assertEquals(verdict(pair(png(5, 6), png(5, 5))), "png 5x6 + png 5");
  for (const big of [jpg(1601, 9), png(9, 1601), riff(vp8(1601, 9)), riff(vp8l(9, 1601)), riff(vp8x(1601, 1), vp8(1, 1))]) assertEquals(verdict(pair(big)), "photo_too_big");
  assertEquals(verdict(pair(jpg(9, 9), jpg(321, 10))), "photo_too_big");
  assertEquals(verdict(pair(bytes(png(9, 9).subarray(0, 33), chunk("IDAT", Array(MAX_BYTES).fill(0)).subarray(0), chunk("IEND")))), "photo_too_big");
});
Deno.test("photos: anything that says where it was taken is refused", () => {
  const exif = bytes("Exif", [0, 0], "GPS 18.01,-76.79");
  for (
    const big of [
      jpg(9, 9, part(0xe1, exif)), jpg(9, 9, part(0xed, exif)), jpg(9, 9, part(0xfe, bytes("Kingston"))), jpg(9, 9, part(0xe2, bytes("MPF", [0], "x".repeat(9)))),
      png(9, 9, chunk("eXIf", [1])), png(9, 9, chunk("tEXt", [1])), png(9, 9, chunk("iTXt", [1])), bytes(png(9, 9), "Kingston"),
      riff(vp8x(9, 9), vp8(9, 9), wchunk("EXIF", [1, 2])), riff(vp8x(9, 9), vp8(9, 9), wchunk("XMP ", [1, 2])), bytes(riff(vp8(9, 9)), "Kingston"),
    ]
  ) assertEquals(verdict(pair(big)), "photo_has_notes");
  assertEquals(verdict(pair(png(9, 9), jpg(9, 9, part(0xe1, exif)))), "photo_has_notes");
  assertEquals(verdict(pair(jpg(9, 9, part(0xe2, bytes("ICC_PROFILE", [0, 1, 1]))))), "jpg 9x9 + png 320");
});
Deno.test("photos: words, other files and cut-off ones are refused, never a crash", () => {
  const ok = pair(jpg(400, 300));
  for (const b of [new Uint8Array(), bytes([0, 0]), bytes(n32(0), jpg(9, 9)), bytes([255, 255, 255, 255], jpg(9, 9)), pair(bytes("not a picture, sorry")), pair(bytes("GIF89a", Array(20).fill(0))), pair(bytes("<svg xmlns=...>")), pair(bytes([0, 0, 0, 24], "ftypheic", Array(9).fill(0))), pair(png(0, 9)), pair(riff())]) assertEquals(verdict(b), "not_a_picture");
  for (const whole of [ok, pair(png(9, 9)), pair(riff(vp8x(9, 9), vp8(9, 9)))]) for (let n = 0; n < whole.length; n++) { const v = verdict(whole.subarray(0, n)); assert(v === "not_a_picture", `${n}: ${v}`); }
});
Deno.test("adding a photo: names from the database, files stored, then on the part; storage down is said", async () => {
  const P = `/b/${B}/stock/${I}/photos`; const oct = { "Content-Type": "application/octet-stream" }; const start = { done: false, photoId: "p1", big: "partner-parts/x/p1.jpg", small: "partner-parts/x/p1-s.png" };
  const one = setup({ start_photo: start, finish_photo: { photos: [1] } }); const r = await one.req("POST", P, pair(jpg(400, 300)), oct); assertEquals([r.status, await r.json()], [201, { photos: [1] }]);
  assertEquals(one.calls.map((c) => c.fn), ["start_photo", "finish_photo"]); assertEquals(one.store.put.map((p) => p.slice(0, 2)).sort(), [[start.small, "image/png"], [start.big, "image/jpeg"]]);
  assertEquals(one.calls[0].args.p, { big: "jpg", small: "png", width: 400, height: 300, bytes: pair(jpg(400, 300)).length - 4 });
  await one.req("POST", P, pair(jpg(400, 300)), oct); await one.req("POST", P, pair(jpg(400, 301)), oct); const keys = one.calls.filter((c) => c.fn === "start_photo").map((c) => c.args.p_key); assert(keys[0] === keys[1] && keys[1] !== keys[2], "the same bytes, the same print");
  const again = setup({ start_photo: { done: true, photos: [2] } }); assertEquals(await (await again.req("POST", P, pair(jpg(9, 9)), oct)).json(), { photos: [2] }); assertEquals(again.store.put, []);
  const down = setup({ start_photo: start }); down.store.broken = "p1"; const d = await down.req("POST", P, pair(jpg(9, 9)), oct); assertEquals([d.status, (await d.json()).code], [503, "photos_down"]); assertEquals(down.calls.map((c) => c.fn), ["start_photo"]);
  const bad = setup(); assertEquals([(await bad.req("POST", P, bytes("hello, not a picture"), oct)).status, (await bad.req("POST", P, new Uint8Array(2.1 * 1024 * 1024), oct)).status], [422, 413]); assertEquals(bad.calls, []);
});
Deno.test("photo clean-up: the timer only, and a file that fails keeps its row", async () => {
  assertEquals((await setup().req("POST", "/jobs/photo-clean-up")).status, 403);
  const s = setup({ take_unused_photos: [{ id: "a", keys: ["1.jpg", "1-s.jpg"] }, { id: "b", keys: ["2.jpg", "2-s.jpg"] }], drop_photos: 1, take_unused_job_photos: [] }); s.store.broken = "2"; const r = await s.req("POST", "/jobs/photo-clean-up", undefined, { "X-Fleet-Cron-Secret": "timer" });
  assertEquals(await r.json(), { deleted: 1, failed: 1 }); assertEquals(s.store.removed, ["1.jpg", "1-s.jpg"]); assertEquals(s.calls.find((c) => c.fn === "drop_photos")?.args, { p_ids: ["a"] });
});
Deno.test("the test copy's file store is only ever this computer", () => {
  for (const bad of ["https://localhost", "http://example.com", "http://127.0.0.1.example.com"]) { let threw = false; try { photoFiles((n) => n === "PARTNERS_LOCAL_FILES" ? bad : "x"); } catch { threw = true; } assert(threw, bad); }
  let threw = false; try { photoFiles(() => undefined); } catch { threw = true; } assert(threw, "no storage settings");
});

const T = "t".repeat(40);
const S = "9a27e000-0000-4000-8000-0000000000bb";
const session = (id: string) => ({ Authorization: `Bearer x.${btoa(JSON.stringify({ session_id: id }))}.y` });

Deno.test("a morning alert: how many, never which; the business only when there are two; opens our own page", () => {
  const p = morningPush({ id: "p1", token: T, businessId: B, new: 1, business: null });
  assertEquals(p, { token: T, title: "Time to reorder", text: "1 new part on your list", url: `/reorder?business=${B}`, replaces: `reorder-${B}` });
  assertEquals(morningPush({ id: "p1", token: T, businessId: B, new: 1200, business: "A & B" }).text, "A & B: 1,200 new parts on your list");
});

Deno.test("the alert job: only the timer, each result told to the database, no answer counts as failed", async () => {
  const list = ["a", "b", "throws", "d"].map((t, i) => ({ id: `p${i}`, token: t + T, businessId: B, new: 2, business: null }));
  const x = setup({ take_morning_pushes: list }, {}, "sent", ["sent", "gone", "sent", "failed"]);
  assertEquals((await x.req("POST", "/jobs/morning-push", {})).status, 403);
  assertEquals(x.calls, []);
  const r = await x.req("POST", "/jobs/morning-push", {}, { Authorization: "", "X-Fleet-Cron-Secret": "timer" });
  const text = await r.text();
  assertEquals(JSON.parse(text), { sent: 1, gone: 1, failed: 2 });
  assert(!text.includes(T));
  assertEquals(x.calls.filter((c) => c.fn === "finish_morning_push").map((c) => c.args), [
    { p_id: "p0", p_result: "sent" }, { p_id: "p1", p_result: "gone" }, { p_id: "p2", p_result: "failed" }, { p_id: "p3", p_result: "failed" }].sort((a, b) => a.p_id < b.p_id ? -1 : 1));
});

Deno.test("a phone is saved with the sign-in the token carries, never one from the message", async () => {
  const x = setup();
  assertEquals((await x.req("POST", "/phones", { token: T, version: 3 }, session(S))).status, 200);
  assertEquals(x.calls, [{ fn: "save_phone", args: { p_actor: "u1", p_session: S, p_token: T, p_version: 3 } }]);
  assertEquals((await x.req("POST", "/phones", { token: T, version: 3 }, session("not-an-id"))).status, 401);
  assertEquals((await x.req("POST", "/phones", { token: T, version: 3, session: S }, session(S))).status, 422);
  assertEquals((await x.req("POST", "/phones", { token: "a b", version: 3 }, session(S))).status, 422);
  assertEquals(x.calls.length, 1);
});

Deno.test("a test alert: Google doesn't know the phone, or doesn't answer", async () => {
  const gone = setup({}, {}, "sent", ["gone"]);
  assertEquals((await gone.req("POST", "/phones/test", { token: T })).status, 409);
  assertEquals(gone.calls.map((c) => c.fn), ["my_phone", "forget_phone"]);
  assertEquals((await setup({}, {}, "sent", ["failed"]).req("POST", "/phones/test", { token: T })).status, 503);
  const not = setup({}, { my_phone: { code: "PT404", message: "We couldn't find that." } });
  assertEquals((await not.req("POST", "/phones/test", { token: T })).status, 404);
  assertEquals(not.pushes, []);
});

Deno.test("only an app that says it is older is told to update", async () => {
  const x = setup({ me: {} });
  for (const [v, want] of [[`?app=${MIN_APP - 1}`, true], [`?app=${MIN_APP}`, undefined], ["", undefined], ["?app=abc", undefined]] as const) {
    assertEquals((await (await x.req("GET", `/me${v}`)).json()).update, want);
  }
});

Deno.test("the shared sender: other apps' messages stay exactly as they were; ours can wait and replace", async () => {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const key = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))));
  const real = globalThis.fetch;
  const sent: { url: string; body: unknown; signal: boolean }[] = [];
  let answer = () => new Response("{}");
  globalThis.fetch = ((url: string, o: RequestInit) => {
    if (url.includes("oauth2")) return Promise.resolve(new Response(JSON.stringify({ access_token: "a", expires_in: 3600 })));
    sent.push({ url, body: JSON.parse(String(o.body)), signal: !!o.signal });
    return Promise.resolve(answer());
  }) as typeof fetch;
  const before = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");
  Deno.env.set("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify({ project_id: "p", client_email: "x@local.test", private_key: key }));
  try {
    assertEquals(await sendFcmPush(T, "Title", "Text", "/go"), { ok: true, stale: false });
    assertEquals(sent[0], { url: "https://fcm.googleapis.com/v1/projects/p/messages:send", signal: false,
      body: { message: { token: T, notification: { title: "Title", body: "Text" }, data: { url: "/go" }, android: { priority: "HIGH" } } } });
    const quiet = { channel: "reorder", replaces: "r1", keepFor: 10800, timeoutMs: 10000 };
    await sendFcmPush(T, "Title", "Text", "/go", "partners", quiet);
    assertEquals([sent[1].signal, (sent[1].body as { message: { android: unknown } }).message.android], [true, { priority: "NORMAL", ttl: "10800s", notification: { channel_id: "reorder", tag: "r1" } }]);
    answer = () => new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), { status: 404 });
    assertEquals(await sendFcmPush(T, "Title", "Text", "/go", "partners", quiet), { ok: false, stale: true });
    answer = () => new Response(JSON.stringify({ error: { status: "UNAVAILABLE" } }), { status: 503 });
    assertEquals(await sendFcmPush(T, "Title", "Text", "/go", "partners", quiet), { ok: false, stale: false });
  } finally {
    globalThis.fetch = real;
    if (before === undefined) Deno.env.delete("FCM_SERVICE_ACCOUNT_JSON"); else Deno.env.set("FCM_SERVICE_ACCOUNT_JSON", before);
  }
});

const closing = (o: Partial<Closing> = {}): Closing => ({ id: "n1", email: "a@local.test", business: "Half Way Tree Auto Supplies", closedOn: "2026-12-24", deletesOn: "2027-12-24", ...o });
Deno.test("the closing email: what it says, the same on every try, symbols", () => {
  const m = closingMail(closing());
  assertEquals(m.subject, "Half Way Tree Auto Supplies will be deleted on 24 Dec 2027");
  assertEquals(m.text, "Half Way Tree Auto Supplies closed on 24 Dec 2026.\n\nIts stock, sales and photos will be deleted on 24 Dec 2027. This can't be undone.\n\nWant it back? Ask Roam to open it again before then.\n\nYou get this because you're an owner of Half Way Tree Auto Supplies.");
  assertEquals(closingMail(closing()), m);
  const odd = closingMail(closing({ business: "<b>A</b>\r\nBcc: x@y.z" }));
  assert(!/[\r\n]/.test(odd.subject) && !odd.html.includes("<b>A"));
});
Deno.test("the closing job: only the timer, each result told to the database, unclear ones tried again", async () => {
  const notices = ["n1", "n2", "n3"].map((id) => closing({ id }));
  const no = setup({ take_closing_notices: notices });
  for (const secret of ["", "wrong"]) assertEquals((await no.req("POST", "/jobs/closing-notice", {}, { "X-Fleet-Cron-Secret": secret })).status, 403);
  assertEquals([no.calls.length, no.mails.length], [0, 0]);
  const yes = setup({ take_closing_notices: notices }, {}, ["sent", "refused", "unknown"]);
  const r = await yes.req("POST", "/jobs/closing-notice", {}, { "X-Fleet-Cron-Secret": "timer", Authorization: "" });
  assertEquals([r.status, await r.json()], [200, { sent: 1, refused: 1, unknown: 1 }]);
  assertEquals(yes.calls.filter((c) => c.fn !== "job_note").map((c) => [c.fn, c.args.p_id, c.args.p_sent]), [["take_closing_notices", undefined, undefined], ["finish_closing_notice", "n1", true], ["finish_closing_notice", "n2", false]]);
  assertEquals(yes.mails.map((m) => m.once), ["partners-closing-n1", "partners-closing-n2", "partners-closing-n3"]);
});
Deno.test("swaps: asked as the signed-in person, for one part", async () => {
  const s = setup({ item_swaps: { swaps: [] } }); const r = await s.req("GET", `/b/${B}/stock/${I}/swaps`);
  assertEquals([r.status, s.calls[0].fn, s.calls[0].args], [200, "item_swaps", { p_actor: "u1", p_business: B, p_item: I }]);
  assertEquals((await s.req("GET", `/b/${B}/stock/nope/swaps`)).status, 404);
});
Deno.test("on Roam Plug: the switch, a WhatsApp number, and Roam's check", async () => {
  const s = setup(); const path = `/b/${B}/shops/${I}/plug`;
  for (const [sent, kept] of [[{ on: false }, { on: false }], [{ whatsapp: "876-555-0100" }, { whatsapp: "876-555-0100" }], [{ whatsapp: "+1 (658) 555 0100" }, { whatsapp: "+1 (658) 555 0100" }], [{ on: true, whatsapp: "" }, { on: true, whatsapp: null }], [{ whatsapp: "555-0100" }, { whatsapp: "555-0100" }]]) {
    assertEquals((await s.req("PUT", path, sent)).status, 200); assertEquals(s.calls.at(-1)!.args.d, kept);
  }
  s.calls.length = 0;
  for (const bad of [{}, { on: "yes" }, { whatsapp: "call me" }, { whatsapp: "876" }, { on: true, place: "x" }]) assertEquals([bad, (await s.req("PUT", path, bad)).status], [bad, 422]);
  const seen = "a".repeat(32); const good = { shopId: I, answer: "ok", seen };
  for (const bad of [{ ...good, answer: "yes" }, { ...good, place: "p" }, { ...good, answer: "same" }, { ...good, answer: "no" }, { ...good, answer: "no", reason: " " }, { ...good, seen: "x" }]) {
    assertEquals([bad, (await setup({ roam_role: "platform_owner" }).req("POST", "/admin/shops-to-check", bad, aal("aal2"))).status], [bad, 422]);
  }
  assertEquals(s.calls, []);
  assertEquals((await setup({ roam_role: "platform_owner" }).req("POST", "/admin/shops-to-check", good, aal("aal1"))).status, 403);
  assertEquals((await setup({ roam_role: "platform_analyst" }).req("POST", "/admin/shops-to-check", good, aal("aal2"))).status, 403);
  const roam = setup({ roam_role: "platform_owner", admin_shops_to_check: [] });
  assertEquals((await roam.req("POST", "/admin/shops-to-check", { ...good, answer: "same", place: "p1" }, aal("aal2"))).status, 200);
  assertEquals([roam.calls.at(-1)!.fn, roam.calls.at(-1)!.args.p_place, roam.calls.at(-1)!.args.p_reason], ["admin_check_shop", "p1", null]);
  assertEquals(await (await roam.req("GET", `/admin/shops-to-check?business=${B}`, undefined, aal("aal2"))).json(), { shops: [] });
});

Deno.test("a shop's front photo: the same road as a part's, and its own delete", async () => {
  const P = `/b/${B}/shops/${I}/photo`; const start = { done: false, photoId: "p1", big: "partner-parts/x/p1.jpg", small: "partner-parts/x/p1-s.png" };
  const one = setup({ start_shop_photo: start, finish_shop_photo: { photo: { id: "p1" } } }); const r = await one.req("POST", P, pair(jpg(400, 300)), { "Content-Type": "application/octet-stream" });
  assertEquals([r.status, await r.json()], [201, { photo: { id: "p1" } }]); assertEquals(one.calls.map((c) => c.fn), ["start_shop_photo", "finish_shop_photo"]); assertEquals([one.calls[1].args.p_shop, one.calls[1].args.p_photo], [I, "p1"]);
  const again = setup({ start_shop_photo: { done: true, photo: { id: "p1" } } }); assertEquals(await (await again.req("POST", P, pair(jpg(9, 9)), { "Content-Type": "application/octet-stream" })).json(), { photo: { id: "p1" } }); assertEquals(again.store.put, []);
  assertEquals((await one.req("DELETE", P)).status, 200); assertEquals(one.calls.at(-1)?.fn, "delete_shop_photo");
});
Deno.test("the store's results: one shop, this week or last", async () => {
  const s = setup(); const P = `/b/${B}/roam-plug`;
  for (const [q, status] of [["", 422], ["?shop=1", 422], [`?shop=${I}&week=2`, 422], [`?shop=${I}`, 200], [`?shop=${I}&week=last`, 200]] as const) { const r = await s.req("GET", P + q); assertEquals([q, r.status], [q, status]); await r.body?.cancel(); }
  assertEquals(s.calls.map((c) => [c.fn, c.args.p_shop, c.args.p_last]), [["plug_results", I, false], ["plug_results", I, true]]);
});
Deno.test("Roam checks photos: staff with the second step answer, analysts look, nobody else gets in", async () => {
  const P = "/admin/photos-to-check"; const yes = { answers: [{ id: I, yes: true }] };
  for (const [role, level, get, post] of [[null, "aal2", 403, 403], ["platform_owner", "aal1", 403, 403], ["platform_analyst", "aal2", 200, 403], ["platform_owner", "aal2", 200, 200]] as const) {
    const s = setup({ roam_role: role }); assertEquals([role, level, (await s.req("GET", P, undefined, aal(level))).status, (await s.req("POST", P, yes, aal(level))).status], [role, level, get, post]);
  }
  const s = setup({ roam_role: "platform_owner" }); const send = async (b: unknown) => (await s.req("POST", P, b, aal("aal2"))).status;
  const many = Array.from({ length: 25 }, (_, n) => ({ id: I.slice(0, -2) + String(n + 10), yes: true }));
  for (const b of [{}, { answers: [] }, { answers: many }, { answers: [{ id: I, yes: false }] }, { answers: [{ id: I, yes: false, why: "  " }] }, { answers: [{ id: I, yes: true, why: "x" }] }, { answers: [{ id: I, yes: false, why: "x".repeat(201) }] }, { answers: [yes.answers[0], yes.answers[0]] }, { answers: [{ id: I, yes: true, was: "waiting" }] }]) assertEquals([JSON.stringify(b).slice(0, 80), await send(b)], [JSON.stringify(b).slice(0, 80), 422]);
  assertEquals([await send({ answers: many.slice(0, 24) }), await send({ answers: [{ id: I, yes: false, why: "Not this part", was: "yes" }] })], [200, 200]);
  assertEquals((await s.req("GET", `${P}?answer=yes`, undefined, aal("aal2"))).status, 422); await s.req("GET", `${P}?business=${B}&answer=no&after=24`, undefined, aal("aal2"));
  assertEquals([s.calls.at(-1)?.args.p_business, s.calls.at(-1)?.args.p_answer, s.calls.at(-1)?.args.p_after], [B, "no", 24]);
});

Deno.test("asks to hold a part: the shop's answer reaches the database, a wrong one doesn't", async () => {
  const { req, calls } = setup();
  const [b, a] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
  assertEquals((await req("POST", `/b/${b}/asks/${a}/yes`, { price: null })).status, 200);
  assertEquals((await req("POST", `/b/${b}/asks/${a}/no`, { reason: "sold" })).status, 200);
  assertEquals(calls.map((c) => [c.fn, c.args.p_ask, c.args.d ?? c.args.p_reason]), [["answer_ask_yes", a, { price: null }], ["answer_ask_no", a, "sold"]]);
  for (const [path, body] of [["yes", { price: -1 }], ["yes", { qty: 3 }], ["no", {}], ["no", { reason: "busy" }]] as const) assertEquals((await req("POST", `/b/${b}/asks/${a}/${path}`, body)).status, 422);
  assertEquals(calls.length, 2);
});

Deno.test("asks to hold a part: only the timer sends, what didn't go out is tried again, and no email names the customer", async () => {
  const shop = { email: "o@local.test", businessId: "b1", business: "A & B", shop: "<Main>", part: "Pads\r\nBcc: x@local.test", brand: null, qty: 2, tomorrow: true, answerBy: "3:10 PM" };
  const list = [
    { id: "n1", kind: "yes", userId: "u5", title: "It's held for you", words: "Pads", link: "/me/holds/1" }, { id: "n2", kind: "no", userId: "later", title: "t", words: "w", link: "/me/holds/2" },
    { id: "n3", kind: "no", userId: "throws", title: "t", words: "w", link: "/me/holds/3" },
    { id: "n4", kind: "asked", ...shop }, { id: "n5", kind: "cancelled", ...shop }, { id: "n6", kind: "asking_off", ...shop }, { id: "n7", kind: "asked", ...shop, email: null },
  ];
  const no = setup({ take_ask_notices: list });
  for (const secret of ["", "wrong"]) assertEquals((await no.req("POST", "/jobs/hold-asks", {}, { "X-Fleet-Cron-Secret": secret })).status, 403);
  assertEquals([no.calls.length, no.mails.length, no.told.length], [0, 0, 0]);
  const yes = setup({ take_ask_notices: list }, {}, ["sent", "unknown", "sent"]);
  const r = await yes.req("POST", "/jobs/hold-asks", {}, { "X-Fleet-Cron-Secret": "timer", Authorization: "" });
  assertEquals([r.status, await r.json()], [200, { sent: 4, failed: 3 }]);
  assertEquals(yes.calls.filter((c) => c.fn === "finish_ask_notice").map((c) => c.args.p_id).sort(), ["n1", "n4", "n6", "n7"]);
  assertEquals(yes.mails.map((m) => m.once), ["partners-ask-n4", "partners-ask-n5", "partners-ask-n6"]);
  assertEquals(yes.mails.every((m) => !/[\r\n]/.test(m.subject) && !m.html.includes("<Main>")), true);
  assertEquals([yes.mails[0].text.includes("2 × Pads"), yes.mails[0].text.includes("3:10 PM"), yes.mails[0].text.includes("tomorrow")], [true, true, true]);
});

Deno.test("orders: each step reaches the database once, a wrong one doesn't", async () => {
  const { req, calls } = setup();
  const [b, o, l] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"], at = "2026-12-31T14:00:00Z";
  const good: [string, unknown, string][] = [["yes", {}, "yes"], ["no", { reason: "no_part" }, "no"], ["time", { at }, "time"], ["time", { at, over: true }, "time"], ["time", { yes: false, offer: at }, "time"], ["arrived", { odometer: 5 }, "arrived"], ["arrived", {}, "arrived"], ["start", {}, "start"],
    ["ready", { jobs: [{ id: l, done: true, price: 5.55 }, { id: b, done: false, why: "no_part" }] }, "ready"], ["not-ready", {}, "not_ready"], ["paid", { how: "cash" }, "paid"], ["didnt-come", {}, "didnt_come"], ["cancel", { reason: "mechanic_out" }, "cancel"]];
  for (const [path, body] of good) assertEquals((await req("POST", `/b/${b}/orders/${o}/${path}`, body)).status, 200, path);
  assertEquals(calls.map((c) => [c.fn, c.args.p_order, c.args.p_step, c.args.d]), good.map(([, body, step]) => ["shop_order_step", o, step, body]));
  const bad: [string, unknown][] = [["yes", { price: 1 }], ["no", {}], ["no", { reason: "busy" }], ["time", { at: "9 am" }], ["time", { yes: true }], ["arrived", { odometer: -1 }], ["ready", {}], ["ready", { jobs: [{ id: l, done: false }] }], ["ready", { jobs: [{ id: l, done: true, price: -1 }] }], ["paid", { how: "not_said" }], ["cancel", { reason: "why not" }]];
  for (const [path, body] of bad) assertEquals((await req("POST", `/b/${b}/orders/${o}/${path}`, body)).status, 422, path);
  assertEquals([(await req("GET", `/b/${b}/orders?find=482113`)).status, (await req("POST", `/b/${b}/orders/find`, { find: "9".repeat(21) })).status, (await req("POST", `/b/${b}/orders/find`, { find: "4821 PK" })).status], [422, 422, 200]); assertEquals((await req("GET", `/b/${b}/orders/totals?from=2026-01-02&to=2026-01-01`)).status, 422);
  assertEquals(calls.length, good.length + 1);
});

Deno.test("Load more: a time just as the database writes it is taken, anything else isn't", async () => {
  const { req } = setup(); const [b, l] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000003"];
  for (const at of ["2026-12-31 19:00:00.123+00", "2026-12-31T19:00:00.123456+00:00", "2026-12-31 14:00:00-05", "2026-12-31T19:00:00Z"]) {
    assertEquals([at, (await req("GET", `/b/${b}/orders?show=done&afterAt=${encodeURIComponent(at)}&afterId=${l}`)).status], [at, 200]);
    assertEquals([at, (await req("POST", `/b/${b}/orders/find`, { find: "4821 PK", afterAt: at, afterId: l })).status], [at, 200]);
  }
  assertEquals((await req("GET", `/b/${b}/orders?show=done&afterAt=yesterday&afterId=${l}`)).status, 422);
});

Deno.test("orders: only the timer sends; phones before emails; what failed is tried again, a lost phone is dropped", async () => {
  const n = { title: "New order", words: "Oil change, Tue 5 Jan, 9:00 AM. Answer by 9:30 AM", link: "/jobs/1?business=b1" };
  const list = [{ id: "e1", channel: "email", kind: "asked", ...n, email: "o@local.test", business: "A & <B>" }, { id: "e2", channel: "email", kind: "orders_off", ...n, email: "o@local.test", business: "A" }, { id: "e3", channel: "email", kind: "asked", ...n, email: null, business: "A" },
    { id: "c1", channel: "plug", kind: "yes", ...n, userId: "u5" }, { id: "c2", channel: "plug", kind: "yes", ...n, userId: "later" }, { id: "p1", channel: "phone", kind: "asked", ...n, token: "t", replaces: "o1" }];
  const no = setup({ take_job_notices: list });
  assertEquals([(await no.req("POST", "/jobs/orders", {}, { "X-Fleet-Cron-Secret": "wrong" })).status, no.calls.length], [403, 0]);
  const yes = setup({ take_job_notices: list }, {}, ["sent", "unknown"]);
  const r = await yes.req("POST", "/jobs/orders", {}, { "X-Fleet-Cron-Secret": "timer", Authorization: "" });
  assertEquals([r.status, await r.json()], [200, { sent: 4, gone: 0, failed: 2 }]);
  assertEquals(yes.calls.filter((c) => c.fn === "finish_job_notice").map((c) => c.args.p_id).sort(), ["c1", "e1", "e3", "p1"]);
  assertEquals([yes.mails[0].subject, yes.mails[0].text.includes("Answer: https://"), yes.mails[0].html.includes("<B>"), yes.mails[1].text.includes("Turn them on")], ["New order: Oil change, Tue 5 Jan, 9:00 AM", true, false, true]);
});

Deno.test("prices after a look: 1 to 12 jobs, one price each, a split that adds up; taken back by its own address", async () => {
  const P = `/b/${B}/orders/${I}/prices`; const job = { kind: "brakes", words: "Front pads", price: 9500 };
  const s = setup(); const r = await s.req("POST", P, { jobs: [{ ...job, partsPrice: 6000.1, workPrice: 3499.9, condition: "new", urgency: "unsafe", photos: [I] }, job] });
  assertEquals(r.status, 201); const d = s.calls[0].args.d as { jobs: { urgency: string; photos: string[] }[] }; assertEquals([s.calls[0].fn, d.jobs[1].urgency, d.jobs[1].photos], ["shop_send_prices", "soon", []]);
  for (const bad of [{ jobs: [] }, { jobs: Array(13).fill(job) }, { jobs: [{ ...job, words: "x" }] }, { jobs: [{ ...job, partsPrice: 1 }] }, { jobs: [{ ...job, partsPrice: 1, workPrice: 2 }] }, { jobs: [{ ...job, price: -1 }] }, { jobs: [{ ...job, photos: [I, I] }] },
    { jobs: [{ ...job, photos: [I, B, "9a27e000-0000-4000-8000-0000000000ab", "9a27e000-0000-4000-8000-0000000000ac"] }] }, { jobs: [{ ...job, agreed: true }] }, { jobs: [{ ...job, condition: "old" }] }]) assertEquals((await s.req("POST", P, bad)).status, 422, JSON.stringify(bad).slice(0, 80));
  assertEquals(s.calls.length, 1); assertEquals((await s.req("DELETE", `${P}/${B}`)).status, 200); assertEquals([s.calls[1].fn, s.calls[1].args.p_quote], ["shop_take_back", B]);
  assertEquals((await setup({ job_kinds: [{ kind: "brakes", name: "Brakes" }] }).req("GET", `/b/${B}/orders/kinds`)).status, 200);
});

Deno.test("photos of a car: private files, links instead of names, and swept at night", async () => {
  const at = (n: string) => ({ id: I, big: `jobs/${I}${n}.webp`, small: `jobs/${I}${n}-s.webp`, width: 9, height: 9 }); const oct = { "Content-Type": "application/octet-stream" };
  const s = setup({ start_job_photo: { done: false, photoId: I, ...at("") }, finish_job_photo: at(""), shop_order: { order: { id: I, photos: [at("")], lists: [{ jobs: [{ words: "Pads", photos: [at("")] }] }] } } });
  const r = await s.req("POST", `/b/${B}/orders/${I}/photos`, pair(jpg(400, 300)), oct); assertEquals(r.status, 201); assertEquals((await r.json()).photo.big, `https://private/jobs/${I}.webp?soon`);
  assertEquals([s.priv.put.length, s.store.put.length], [2, 0]); assertEquals(s.calls.map((c) => c.fn), ["start_job_photo", "finish_job_photo"]);
  const o = (await (await s.req("GET", `/b/${B}/orders/${I}`)).json()).order; assertEquals([o.photos[0].small, o.lists[0].jobs[0].photos[0].big], [`https://private/jobs/${I}-s.webp?soon`, `https://private/jobs/${I}.webp?soon`]);
  s.priv.off = true; const no = (await (await s.req("GET", `/b/${B}/orders/${I}`)).json()).order; assertEquals([no.photos, no.lists[0].jobs[0]], [[], { words: "Pads", photos: [] }], "storage down: the order still opens");
  const n = setup({ take_unused_photos: [], take_unused_job_photos: [{ id: I, keys: [at("").big, at("").small] }], drop_job_photos: 1 }); assertEquals(await (await n.req("POST", "/jobs/photo-clean-up", {}, { "X-Fleet-Cron-Secret": "timer" })).json(), { deleted: 1, failed: 0 }); assertEquals([n.priv.removed.length, n.store.removed.length], [2, 0]);
});
