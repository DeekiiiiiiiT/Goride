import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseTollAmount, receiptUrlBelongs } from "./toll_receipt_reader.ts";

Deno.test("toll amount: J$ number → minor units; unclear → null", () => {
  assertEquals(parseTollAmount('{"amount": 370}'), 37000);
  assertEquals(parseTollAmount('{"amount": "J$1,250.50"}'), 125050);
  assertEquals(parseTollAmount('{"amount": null}'), null);
  assertEquals(parseTollAmount('{"amount": 0}'), null);
  assertEquals(parseTollAmount('{"amount": -3}'), null);
  assertEquals(parseTollAmount("not json"), null);
});

Deno.test("receipt reader only fetches this company's own upload", () => {
  const own = "https://x.supabase.co/functions/v1/file-link?b=private&k=" + encodeURIComponent("evidence/org-1/toll_receipt/a.jpg");
  assertEquals(receiptUrlBelongs(own, "org-1"), true);
  assertEquals(receiptUrlBelongs(own, "org-2"), false);
  assertEquals(receiptUrlBelongs("https://evil.example/x.jpg", "org-1"), false);
  assertEquals(receiptUrlBelongs(own.replace("https:", "http:"), "org-1"), false);
  assertEquals(receiptUrlBelongs(own, null), false);
});
