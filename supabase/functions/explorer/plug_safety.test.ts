import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { Hono } from "npm:hono@4.3.11";
import { Refusal } from "../_shared/publicError.ts";
import { ownerFrom } from "./fuel_guard.ts";
import { papersMissing } from "./garage_vehicle.ts";
import { hitLimit, photosOpen } from "./limits.ts";
import { type OdometerDeps, registerOdometerScan } from "./odometer_scan.ts";
import { readName, registerOldProfile } from "./old_profile.ts";
import { taxonomyFailure } from "./taxonomy_admin.ts";
import { tellPlugUser } from "./tell_plug.ts";

type Row = Record<string, unknown>;
const NOTE = [0xff, 0xe1, 0x00, 0x06, 0x47, 0x50, 0x53, 0x21], PICTURE = [0xff, 0xda, 0x00, 0x02, 1, 2, 3, 0xff, 0xd9];

Deno.test("the owner's door: the database's role and the two-step login, not the sign-in's own word", async () => {
  const door = (auth: unknown, roles: string[]) => ownerFrom({ requirePlatformAdmin: () => Promise.resolve(auth as { id: string }), roleNames: () => Promise.resolve(roles) })({} as never);
  assertEquals(await door({ id: "o", email: "a@b.c" }, ["platform_owner"]), { id: "o", email: "a@b.c" });
  const no = async (auth: unknown, roles: string[]) => { const e = await assertRejects(() => door(auth, roles), Refusal); return [e.status, e.code, taxonomyFailure(e, "x").status]; };
  assertEquals(await no({ id: "s" }, ["platform_support"]), [403, undefined, 403]);
  assertEquals(await no({ id: "s" }, []), [403, undefined, 403]);
  assertEquals(await no(Response.json({ code: "mfa_required" }, { status: 403 }), ["platform_owner"]), [403, "mfa_required", 403]);
  assertEquals(await no(Response.json({}, { status: 401 }), ["platform_owner"]), [401, undefined, 401]);
});

Deno.test("limits: one step in the database, and trouble there never lets anyone through", async () => {
  const calls: unknown[] = [], db = (data: unknown, error: unknown = null) => ({ schema: () => ({ rpc: (fn: string, args?: Row) => { calls.push([fn, args]); return Promise.resolve({ data, error }); } }) }) as never;
  assertEquals(await hitLimit(db(true), "u1", "facility", 20), true);
  assertEquals(calls, [["hit_limit", { p_user: "u1", p_action: "facility", p_max: 20 }]]);
  assertEquals([await hitLimit(db(false), "u1", "x", 1), await photosOpen(db(false)), await photosOpen(db(null)), await photosOpen(db(true))], [false, false, false, true]);
  await assertRejects(() => hitLimit(db(null, new Error("down")), "u1", "x", 1)); await assertRejects(() => photosOpen(db(null, new Error("down"))));
});

Deno.test("no new fill before both papers; a car waiting for its match and one typed in long ago still can", () => {
  const car = { id: "v", catalog_variant_id: null, created_at: "2027-01-05T00:00:00+00:00" }, at = "2027-01-05T00:00:00Z";
  assertEquals([papersMissing(car), papersMissing({ ...car, catalog_variant_id: "c", fitness_scanned_at: at }), papersMissing({ ...car, created_at: undefined })], [true, true, true]);
  assertEquals([papersMissing({ ...car, fitness_scanned_at: at, registration_scanned_at: at }), papersMissing({ ...car, created_at: "2026-12-20T00:00:00+00:00" })], [false, false]);
});

Deno.test("the odometer: the photo's place and time never leave, and nothing is counted or paid for when it's refused", async () => {
  const desk = (over: Partial<OdometerDeps> = {}) => {
    const seen: number[][] = [], hits: string[] = [], app = new Hono();
    registerOdometerScan(app, { admin: () => ({}), who: () => Promise.resolve({ id: "u1" }), profile: () => Promise.resolve(), hit: (_: unknown, __: string, a: string) => { hits.push(a); return Promise.resolve(true); }, open: () => Promise.resolve(true), ready: () => true, read: (photo: Uint8Array) => { seen.push([...photo]); return Promise.resolve({ reading: 48210 }); }, ...over } as never);
    const send = async (bytes: number[] | Uint8Array | null) => { const form = new FormData(); if (bytes) form.append("file", new File([new Uint8Array(bytes) as BlobPart], "o.jpg", { type: "image/jpeg" })); const r = await app.request("/odometer-scan", { method: "POST", body: form }); return { status: r.status, body: await r.json() }; };
    return { send, seen, hits };
  };
  const photo = [0xff, 0xd8, ...NOTE, ...PICTURE], d = desk();
  assertEquals(await d.send(photo), { status: 200, body: { reading: 48210 } }); assertEquals(d.seen, [[0xff, 0xd8, ...PICTURE]]);
  const no = desk();
  assertEquals([(await no.send(null)).status, (await no.send([0x89, 0x50, 1, 2])).body.code, (await no.send(new Uint8Array(5 * 1024 * 1024 + 1))).status], [400, "unreadable", 413]);
  const broke = desk({ open: () => Promise.resolve(false) }); assertEquals((await broke.send(photo)).status, 429);
  assertEquals([no.hits, no.seen, broke.hits, broke.seen], [[], [], [], []]);
  assertEquals((await desk({ who: () => Promise.reject(new Refusal("Sign in required", 401)) }).send(photo)).body, { error: "Sign in required" });
  assertEquals(await desk({ read: () => Promise.reject(new Error("secret provider words")) }).send(photo), { status: 500, body: { error: "Could not read the odometer", code: "try_again" } });
});

/** One person's alerts, with a phone that may be off. */
function alerts(phone: () => boolean) {
  const rows: Row[] = [], sent: string[] = [];
  const q = (hit: (row: Row) => boolean = () => true, act?: Row) => ({
    match: (m: Row) => q((row) => Object.entries(m).every(([k, v]) => row[k] === v), act), eq: () => q(hit, act), select: () => q(hit),
    maybeSingle: () => Promise.resolve({ data: rows.find(hit) ?? null, error: null }),
    then: (done: (v: unknown) => void) => { if (act) rows.filter(hit).forEach((row) => Object.assign(row, act)); done({ error: null }); },
  });
  const sb = { schema: () => ({ from: (t: string) => t === "profile"
    ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { alert_papers: true, suspended_at: null }, error: null }) }) }) }
    : { insert: (row: Row) => { if (row.once && rows.some((had) => had.once === row.once)) return Promise.resolve({ error: { code: "23505", message: "dup" } }); rows.push({ pushed_at: null, ...row }); return Promise.resolve({ error: null }); }, select: () => q(), update: (p: Row) => q(undefined, p) } }) };
  const tell = tellPlugUser((_, __, m) => { const took = phone(); if (took) sent.push(m.title); return Promise.resolve(took); });
  return { rows, sent, tell: (title: string, once?: string) => tell(sb as never, "u1", title, "b", { kind: "papers", link: "/garage/papers", once }) };
}
Deno.test("a reminder: told once however often it's tried, and tried again when no phone took it", async () => {
  let on = false; const a = alerts(() => on);
  await assertRejects(() => a.tell("Your fitness ends in 7 days", "papers:1")); assertEquals([a.rows.length, a.sent], [1, []]);
  on = true; await a.tell("Your fitness ends in 6 days", "papers:1");
  assertEquals([a.rows.length, a.rows[0].title, a.sent], [1, "Your fitness ends in 6 days", ["Your fitness ends in 6 days"]]);
  await a.tell("Your fitness ends in 5 days", "papers:1"); assertEquals([a.rows.length, a.sent.length], [1, 1]);
  // The other alerts are as before: kept in the app even when the phone is off.
  on = false; await a.tell("Someone answered"); assertEquals(a.rows.length, 2);
});

Deno.test("the first builds' /profile: fills in what's empty, never a phone or a name someone typed over another", async () => {
  assertEquals([readName(" Ann  Lee "), readName("A"), readName("x".repeat(61)), readName({}), readName("<b>Ann</b>")], ["Ann Lee", null, null, null, "b Ann /b"]);
  const steps: unknown[] = [], app = new Hono();
  const from = () => ({ upsert: (row: Row) => { steps.push(["upsert", row]); return Promise.resolve({ error: null }); }, update: (row: Row) => { const step: unknown[] = ["update", Object.keys(row)[0]]; steps.push(step); return { eq: () => ({ is: (k: string, v: unknown) => { step.push(k, v); return Promise.resolve({ error: null }); } }) }; } });
  registerOldProfile(app, { admin: () => ({ schema: () => ({ from }) }), who: () => Promise.resolve({ id: "u1", email: "a@b.c", user_metadata: {} }) } as never);
  const post = async (body: string) => { const r = await app.request("/profile", { method: "POST", body }); return [r.status, await r.json()]; };
  assertEquals(await post(JSON.stringify({ displayName: "Ann", consent: true, phone: "+18765550000", parishPcode: "JM01" })), [200, { ok: true }]);
  assertEquals(steps, [["upsert", { user_id: "u1", phone: null, email: "a@b.c" }], ["update", "display_name", "display_name", null], ["update", "consent_at", "consent_at", null]]);
  assertEquals((await post("[]"))[0], 400);
});
