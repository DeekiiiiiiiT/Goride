import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { orderBody, registerOrders } from "./orders.ts";
import { savesSomething } from "./suspended.ts";
import { switchesFor } from "./switched_off.ts";

const good = { place: "p1", size: "car", services: [{ service: "oil_filter", price: 8000 }], car: { make: "Toyota", model: "Axio", year: 2015, plate: "1234 AB" }, at: "2026-12-31T14:00:00Z", name: "Kerry", phone: "876 555 0142", problem: null, fee: null };
const ok = (v: unknown) => orderBody.safeParse(v).success;

Deno.test("an order is checked before it reaches the database", () => {
  assertEquals(ok(good), true);
  assertEquals(ok({ ...good, car: { vehicleId: "00000000-0000-4000-8000-000000000001" } }), true);
  assertEquals(ok({ ...good, services: [], problem: { area: "brakes", words: "It squeals\nwhen cold", canDrive: true }, fee: 0 }), true);
  for (const bad of [{ services: [] }, { services: Array(6).fill(0).map((_, i) => ({ service: "s" + "abcdefg"[i], price: 1 })) }, { services: [good.services[0], good.services[0]] }, { services: [{ service: "oil_filter", price: -1 }] }, { size: "bike" }, { at: "tomorrow" }, { at: "2026-12-31T14:00:00" },
    { name: " " }, { phone: "call me" }, { car: { make: "Toyota" } }, { car: { ...good.car, plate: "<b>" } }, { problem: { area: "soul", words: "hello there", canDrive: true } }, { problem: { area: "brakes", words: "hm", canDrive: true } }, { user: "someone" }]) assertEquals(ok({ ...good, ...bad }), false, JSON.stringify(bad));
});

Deno.test("someone suspended, or Mechanics switched off: no new order, but a car at a shop is never stuck", () => {
  assertEquals(savesSomething("POST", "/orders"), true);
  for (const s of ["cancel", "have-car", "time", "prices/y", "report"]) assertEquals([savesSomething("POST", `/orders/x/${s}`), switchesFor("POST", `/orders/x/${s}`)], [false, null], s);
  assertEquals(switchesFor("POST", "/orders"), { flags: ["plug.mechanics"], name: "Mechanics" });
});

Deno.test("photos before an order, and the answer to prices", async () => {
  const ID = "00000000-0000-4000-8000-000000000001", asked: { fn: string; args: Record<string, unknown> }[] = [], put: string[] = []; let room = true;
  const names = { id: ID, big: `jobs/${ID}.png`, small: `jobs/${ID}-s.png`, width: 9, height: 9 };
  const app = new Hono();
  registerOrders(app, {
    // deno-lint-ignore no-explicit-any
    admin: () => ({ schema: () => ({ rpc: (fn: string, args: Record<string, unknown>) => { asked.push({ fn, args }); return Promise.resolve({ data: fn === "start_job_photo" ? { done: false, photoId: ID, ...names } : fn === "finish_job_photo" ? names : { id: ID }, error: null }); } }) }) as any,
    // deno-lint-ignore no-explicit-any
    who: () => Promise.resolve({ id: "u1" } as any), hit: () => Promise.resolve(room), profile: () => Promise.resolve(null),
    files: () => ({ put: (k) => { put.push(k); return Promise.resolve(); }, remove: () => Promise.resolve(), link: (k) => Promise.resolve(`https://private/${k}`) }),
  });
  const send = (path: string, body: BodyInit, key = "key-12345678") => app.request(path, { method: "POST", body, headers: { "Idempotency-Key": key } });
  // A 9 by 9 PNG: only its measurements are read.
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 9, 0, 0, 0, 9, 8, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0]);
  const pair = new Uint8Array(4 + png.length * 2); new DataView(pair.buffer).setUint32(0, png.length); pair.set(png, 4); pair.set(png, 4 + png.length);
  const r = await send("/order-photos", pair); assertEquals([r.status, (await r.json()).photo.small, put.length], [201, `https://private/jobs/${ID}-s.png`, 2]); assertEquals([asked[0].args.p_business, asked[0].args.p_order], [null, null]);
  assertEquals((await send("/order-photos", "hello there, not a picture")).status, 422); assertEquals((await send("/order-photos", pair, "no")).status, 422); room = false; assertEquals((await send("/order-photos", pair)).status, 429);
  const yes = await send(`/orders/${ID}/prices/${ID}`, JSON.stringify({ yes: [ID], total: 21000.5 })); assertEquals(yes.status, 200); assertEquals(asked.at(-1)?.args.d, { yes: [ID], total: 21000.5 });
  for (const bad of ["{}", '{"yes":["x"],"total":1}', '{"yes":[]}', '{"yes":[],"total":1,"price":2}']) assertEquals((await send(`/orders/${ID}/prices/${ID}`, bad)).status, 422, bad);
  assertEquals((await send(`/orders/${ID}/prices/x`, "{}")).status, 404);
  // Something's wrong (R49).
  const said = await send(`/orders/${ID}/report`, JSON.stringify({ reason: "rude", words: "  " })); assertEquals([said.status, asked.at(-1)?.fn, asked.at(-1)?.args.d], [201, "plug_report_order", { reason: "rude", words: null }]);
  for (const bad of ["{}", '{"reason":"silly"}', '{"reason":"other"}', JSON.stringify({ reason: "rude", words: "x".repeat(501) }), '{"reason":"rude","shop":"x"}']) assertEquals((await send(`/orders/${ID}/report`, bad)).status, 422, bad);
  assertEquals((await send("/orders/x/report", '{"reason":"rude"}')).status, 404); assertEquals((await send(`/orders/${ID}/report`, '{"reason":"rude"}', "no")).status, 422);
});
