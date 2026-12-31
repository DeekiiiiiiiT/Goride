import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { orderBody } from "./orders.ts";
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
  for (const s of ["cancel", "have-car", "time"]) assertEquals([savesSomething("POST", `/orders/x/${s}`), switchesFor("POST", `/orders/x/${s}`)], [false, null], s);
  assertEquals(switchesFor("POST", "/orders"), { flags: ["plug.mechanics"], name: "Mechanics" });
});
