import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pumpWords, sureOnly } from "./pump_words.ts";

/** Roam Fleet and Roam Driver were tried on 59 real pump photos with these exact words (28 Dec 2026). Changing them means trying again. */
Deno.test("Fleet and Driver are read with the same words as before", async () => {
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pumpWords())));
  assertEquals([...sum].map((b) => b.toString(16).padStart(2, "0")).join(""), "52918c0aa73a0b9ebaaef184a5158f106f40f3f408415336a77510c279f161f7");
});
Deno.test("another country reads with its own money, and without prices when nobody has said", () => {
  const bb = pumpWords({ money: "BBD (Bds$)", litre: { low: "Bds$1.5", high: "Bds$3" } }, true);
  assertStringIncludes(bb, "Money is BBD (Bds$). Fuel costs about Bds$1.5 to Bds$3 a litre");
  assertStringIncludes(bb, "amount_sure and liters_sure");
  const none = pumpWords({ money: "BBD (Bds$)", litre: null }, true);
  for (const words of [bb, none]) assertEquals(/J\$|Jamaica/.test(words), false);
  assertEquals(/a litre/.test(none), false);
});
Deno.test("a number it wasn't sure of is left out, never guessed", () => {
  assertEquals(sureOnly({ amount: 6244, amount_sure: true, liters: "35.0", liters_sure: true }), { amount: 6244, litres: 35 });
  assertEquals(sureOnly({ amount: 6244, amount_sure: false, liters: 35, liters_sure: true }), { amount: null, litres: 35 });
  assertEquals(sureOnly({ amount: 6244, liters: 35 }), { amount: null, litres: null });
  assertEquals(sureOnly({ amount: 0, amount_sure: true, liters: "n/a", liters_sure: true }), { amount: null, litres: null });
});
