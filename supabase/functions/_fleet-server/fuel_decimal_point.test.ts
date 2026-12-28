import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { placeDecimalPoint } from "./fuel_decimal_point.ts";

const got = (a: number | null, l: number | null, tank: number | null) => {
  const r = placeDecimalPoint(a, l, tank);
  return [r.amount, r.liters, r.moved];
};

Deno.test("a lost point goes back where only one placing fits (real pump photos, 36 L tank)", () => {
  assertEquals(got(2000, 90.5, 36), [2000, 9.05, true]);
  assertEquals(got(1500, 63.86, 36), [1500, 6.386, true]);
  assertEquals(got(10000, 46.75, 36), [1000, 4.675, true]); // the price looks right, the tank says no
});

Deno.test("numbers that make sense are never touched", () => {
  assertEquals(got(4000, 18.7, 36), [4000, 18.7, false]);
  assertEquals(got(12000, 60, 70), [12000, 60, false]);
  assertEquals(got(12000, 60, null), [12000, 60, false]); // no tank size on the car: a big fill stays big
  assertEquals(got(300, 1.4, 36), [300, 1.4, false]);
});

Deno.test("two placings that fit, or none, stay as read for a person", () => {
  assertEquals(got(500, 23.8, 36), [500, 23.8, false]); // 5,000 / 23.8 or 500 / 2.38
  assertEquals(got(10000, 46.75, null), [10000, 46.75, false]);
  assertEquals(got(3000, 40, 36), [3000, 40, false]);
  assertEquals(got(300, 14.293, 36), [300, 14.293, false]); // J$3,000, or 1.43 litres
});

Deno.test("nothing read stays nothing", () => {
  assertEquals(got(null, 9.06, 36), [null, 9.06, false]);
  assertEquals(got(2000, 0, 36), [2000, 0, false]);
});
