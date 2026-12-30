import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { ProviderBlockedError } from "../_fleet-server/api_usage_logger.ts";
import { pumpCountry, type PumpDeps, registerPumpPhoto, standInPump } from "./pump_photo.ts";
import { switchesFor } from "./switched_off.ts";

/** A small picture: its place and time note, the picture, its end. */
const NOTE = [0xff, 0xe1, 0x00, 0x06, 0x47, 0x50, 0x53, 0x21], PICTURE = [0xff, 0xda, 0x00, 0x02, 1, 2, 3, 0xff, 0xd9];
const PHOTO = new Uint8Array([0xff, 0xd8, ...NOTE, ...PICTURE]);
const JM = { currency: "JMD", money_sign: "J$", fuel_low: "150.00", fuel_high: "300.00" };

function desk(over: Partial<PumpDeps> & { slot?: unknown } = {}) {
  const gone: string[] = [], calls: string[] = [];
  const chain = (table: string) => { const q: Record<string, unknown> = { select: () => q, eq: (k: string, v: string) => { if (table === "pump_read" && k === "id") { gone.push(v); return Promise.resolve({ error: null }); } return q; }, delete: () => q, maybeSingle: () => Promise.resolve({ data: JM, error: null }) }; return q; };
  const sb = { schema: () => ({ from: chain, rpc: (name: string) => { calls.push(name); return Promise.resolve({ data: over.slot ?? { id: "slot-1" }, error: null }); } }) };
  const app = new Hono();
  // deno-lint-ignore no-explicit-any
  registerPumpPhoto(app as any, { admin: () => sb, who: () => Promise.resolve({ id: "u1" }), profile: () => Promise.resolve(), open: () => Promise.resolve(true), standIn: false, read: () => Promise.resolve({ amount: 6244, litres: 35 }), ...over } as any);
  const send = async (bytes: Uint8Array | null, country = "JM") => {
    const form = new FormData(); form.append("country", country); if (bytes) form.append("file", new File([bytes as BlobPart], "p.jpg", { type: "image/jpeg" }));
    const r = await app.request("/pump-scan", { method: "POST", body: form }); return { status: r.status, body: await r.json() };
  };
  return { send, gone, calls };
}

Deno.test("reads the pump: the hidden place and time are gone, and the country's own prices are used", async () => {
  let seen: unknown[] = []; const d = desk({ read: (photo, country, user) => { seen = [[...photo], country, user]; return Promise.resolve({ amount: 6244, litres: null }); } });
  assertEquals(await d.send(PHOTO), { status: 200, body: { amount: 6244, litres: null } });
  assertEquals(seen, [[0xff, 0xd8, ...PICTURE], { money: "JMD (J$)", litre: { low: "J$150", high: "J$300" } }, "u1"]); assertEquals(d.gone, []);
});
Deno.test("refused before anything is counted or paid for", async () => {
  const d = desk();
  assertEquals((await d.send(null)).status, 400);
  assertEquals((await d.send(new Uint8Array(5 * 1024 * 1024 + 1))).status, 413);
  assertEquals((await d.send(new Uint8Array([0x89, 0x50, 1, 2]))).body.code, "unreadable");
  assertEquals((await desk({ read: null }).send(PHOTO)).status, 503);
  assertEquals((await desk({ who: () => Promise.reject(new Error("Sign in required")) }).send(PHOTO)).status, 401);
  // Roam Plug's own money for photos is used up.
  const broke = desk({ open: () => Promise.resolve(false) }), said = await broke.send(PHOTO);
  assertEquals([said.status, said.body.code, broke.calls], [429, "limit", []]);
  assertEquals(d.calls, []);
});
Deno.test("the limit says to type, and never pays", async () => {
  let paid = 0; const read = () => { paid += 1; return Promise.resolve({ amount: 1, litres: 1 }); };
  assertEquals(await desk({ slot: { refused: "day" }, read }).send(PHOTO), { status: 429, body: { error: "That's today's photo limit. Type the numbers", code: "limit" } });
  assertEquals((await desk({ slot: { refused: "month" }, read }).send(PHOTO)).body.error, "That's this month's photo limit. Type the numbers"); assertEquals(paid, 0);
});
Deno.test("a read that fails is given back, and its reason stays in the log", async () => {
  const d = desk({ read: () => Promise.reject(new Error("secret provider words")) });
  assertEquals(await d.send(PHOTO), { status: 503, body: { error: "We couldn't read it. Type the numbers", code: "down" } }); assertEquals(d.gone, ["slot-1"]);
  // deno-lint-ignore no-explicit-any
  const b = desk({ read: () => Promise.reject(new (ProviderBlockedError as any)("gemini", "paused")) }); const said = await b.send(PHOTO); assertEquals([said.status >= 400, b.gone], [true, ["slot-1"]]);
});
Deno.test("a country with no prices, or none said", () => {
  assertEquals(pumpCountry({ currency: "BBD", money_sign: "Bds$", fuel_low: null, fuel_high: null }), { money: "BBD (Bds$)", litre: null });
  assertEquals(pumpCountry(null), { money: "the local money", litre: null });
});
Deno.test("the test copy's stand-in, and Fuel's switch", () => {
  assertEquals(standInPump(new TextEncoder().encode('xxROAMPUMP{"amount":6244,"amount_sure":true,"liters":35,"liters_sure":false}')), { amount: 6244, litres: null });
  assertEquals(standInPump(PHOTO), { amount: null, litres: null });
  assertEquals(switchesFor("POST", "/pump-scan"), { flags: ["plug.fuel_log"], name: "Fuel" });
});
