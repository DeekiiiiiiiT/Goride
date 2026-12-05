import { assertEquals } from "jsr:@std/assert@1";
import { parseBookCarsBody } from "./maintenance_manual_book_cars.ts";

const CAR = "945784c0-816d-44cf-9efb-7073d1e9ca3b";
const BOOK = "828155ac-b94c-4c5a-a7b8-ae694469a76f";

Deno.test("BU-ENG-74: a fill line keeps its facts and checks each one against what was read", () => {
  const parsed = parseBookCarsBody({
    lines: [{ car_id: CAR, set: { transmission: "CVT / MT", production_start_month: "7" }, expect: { transmission: "CVT" }, evidence: "p.441" }],
    books: [{ manual_id: BOOK, model_codes: ["ngx10", "NGX50", "NGX50", "x"], evidence: "p.443" }],
    reason: "Cars this book prints",
  });
  assertEquals(parsed, {
    lines: [{
      car_id: CAR,
      set: { transmission: "CVT / MT", production_start_month: 7 },
      expect: { transmission: "CVT", production_start_month: null },
      evidence: "p.441",
    }],
    books: [{ manual_id: BOOK, model_codes: ["NGX10", "NGX50"], evidence: "p.443" }],
    reason: "Cars this book prints",
    // Step 7 wrong-car removals: none asked for here.
    removes: [],
  });
});

Deno.test("BU-ENG-74: a fact outside the list, a cleared fact, a bad month or market is refused", () => {
  assertEquals(parseBookCarsBody({ lines: [{ car_id: CAR, set: { make: "Honda" } }] }), { error: "The panel cannot write make." });
  assertEquals(parseBookCarsBody({ lines: [{ car_id: CAR, set: { transmission: " " } }] }), { error: "A fact is never cleared (transmission)." });
  assertEquals(parseBookCarsBody({ lines: [{ car_id: CAR, set: { production_end_month: 13 } }] }), { error: "A month must be 1 to 12." });
  assertEquals(parseBookCarsBody({ lines: [{ car_id: CAR, set: { market: "XX" } }] }), { error: "Choose one of the seven markets." });
  assertEquals(parseBookCarsBody({ lines: [{ car_id: "nope", set: { market: "JP" } }] }), { error: "A line names no car." });
});

Deno.test("BU-ENG-74: a line with nothing to set and a book with no codes are dropped", () => {
  assertEquals(parseBookCarsBody({ lines: [{ car_id: CAR, set: {} }], books: [{ manual_id: BOOK, model_codes: [] }] }), {
    lines: [],
    books: [],
    reason: "",
    removes: [],
  });
});
