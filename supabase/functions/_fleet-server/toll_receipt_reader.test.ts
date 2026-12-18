import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseTollAmount } from "./toll_receipt_reader.ts";

Deno.test("toll amount: J$ number → minor units; unclear → null", () => {
  assertEquals(parseTollAmount('{"amount": 370}'), 37000);
  assertEquals(parseTollAmount('{"amount": "J$1,250.50"}'), 125050);
  assertEquals(parseTollAmount('{"amount": null}'), null);
  assertEquals(parseTollAmount('{"amount": 0}'), null);
  assertEquals(parseTollAmount('{"amount": -3}'), null);
  assertEquals(parseTollAmount("not json"), null);
});
