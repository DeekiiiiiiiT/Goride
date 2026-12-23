/** The server without a database: sign-in, strict input, error answers, the staff gate, invites, and stock list cleaning.
 *  Who may do what is checked against the real database by scripts/partners-api-checks.mjs. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { createApp, type Deps, type RpcError } from "./app.ts";
import { inviteMail, type Mail, type Morning, morningMail, type Sent } from "./email.ts";
import { phoneNumber } from "./input.ts";
import { cleanRow } from "./stockList.ts";

const B = "9a27e000-0000-4000-8000-000000000001";
const I = "9a27e000-0000-4000-8000-0000000000aa";
type Call = { fn: string; args: Record<string, unknown> };

function setup(answers: Record<string, unknown> = {}, errors: Record<string, RpcError> = {}, mail: Sent | Sent[] = "sent") {
  const calls: Call[] = [];
  const mails: Mail[] = [];
  const deps: Deps = {
    getPerson: (t) => t === "down" ? Promise.reject(new Error("auth 503")) : Promise.resolve(t.startsWith("good") || t.includes(".") ? { id: "u1", email: "a@local.test" } : null),
    rpc: (fn, args) => {
      if (fn !== "take_token") calls.push({ fn, args });
      if (errors[fn]) return Promise.resolve({ data: null, error: errors[fn] });
      return Promise.resolve({ data: fn in answers ? answers[fn] : fn === "take_token" ? null : { ok: true }, error: null });
    },
    sendMail: (m) => { mails.push(m); return Promise.resolve(Array.isArray(mail) ? mail[mails.length - 1] : mail); },
    isTimer: (r) => r.headers.get("X-Fleet-Cron-Secret") === "timer",
    mailGapMs: 0,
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
  assertEquals(yes.calls.map((c) => [c.fn, c.args.p_id, c.args.p_sent]), [["take_morning_emails", undefined, undefined], ["finish_morning_email", "e1", true], ["finish_morning_email", "e2", false]]);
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
