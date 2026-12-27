import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { answerFor, askBody } from "./holds.ts";

const good = { place: "p1", item: "00000000-0000-4000-8000-000000000001", qty: 1, price: 6800, name: "Andre", phone: "876 555 0142", day: "today" };

Deno.test("what a customer types is checked and tidied", () => {
  assertEquals(askBody.safeParse(good).success, true);
  assertEquals(askBody.safeParse({ ...good, price: null }).success, true);
  assertEquals(askBody.parse({ ...good, name: "  Andre \n  Brown " }).name, "Andre Brown");
  for (const bad of [{ qty: 0 }, { qty: 11 }, { qty: 1.5 }, { qty: "1" }, { name: " " }, { name: "x".repeat(61) }, { phone: "call me" }, { phone: "1" }, { day: "friday" }, { item: "x" }, { price: -1 }, { price: undefined }, { user: "someone" }]) {
    assertEquals(askBody.safeParse({ ...good, ...bad }).success, false, JSON.stringify(bad));
  }
});

Deno.test("a refusal keeps its details; anything broken says nothing about the database", () => {
  assertEquals(answerFor({ code: "PT409", message: "The price just changed.", details: '{"code":"price_changed","price":7000}' }), { status: 409, body: { code: "price_changed", price: 7000, error: "The price just changed." } });
  assertEquals(answerFor({ code: "40P01", message: "deadlock detected" }).status, 409);
  const broken = answerFor({ code: "42P01", message: 'relation "partners.x" does not exist' });
  assertEquals([broken.status, JSON.stringify(broken.body).includes("relation")], [500, false]);
});
