import { assertEquals } from "jsr:@std/assert@1";
import { pumpGrade } from "./pumpGrade.ts";

const petrol = (fuel_grade: unknown = null) => ({ fuel_type: "Petrol", fuel_grade }), book = (value: string) => ({ value });
Deno.test("the maker's book decides the pump", () => {
  for (const [words, pump] of [["Regular unleaded", "e10_87"], ["無鉛レギュラーガソリン", "e10_87"], ["Unleaded premium gasoline (unleaded high-octane)", "e10_90"], ["無鉛プレミアムガソリン", "e10_90"], ["RON 95", "e10_90"], ["RON 91", "e10_87"], ["Compressed hydrogen gas", null]] as const) {
    assertEquals([words, pumpGrade(petrol(), [book(words)])], [words, pump]);
  }
  assertEquals(pumpGrade(petrol("95"), [book("Regular unleaded")]), "e10_87");
  assertEquals(pumpGrade({ fuel_type: "Diesel" }, [book("Ultra-low sulfur diesel (S10ppm or less)")]), "ulsd");
});
Deno.test("books that disagree say nothing, and a diesel line never decides a petrol car", () => {
  assertEquals(pumpGrade(petrol("87"), [book("Regular unleaded"), book("Premium unleaded")]), null);
  assertEquals(pumpGrade(petrol("87"), [book("Ultra-low sulfur diesel (S10ppm or less)")]), "e10_87");
});
Deno.test("with no book, only a number that means one pump", () => {
  assertEquals(["87", "90", "91", "92", "95", "98", "50", null].map((n) => pumpGrade(petrol(n))), ["e10_87", null, null, null, "e10_90", "e10_90", null, null]);
  assertEquals([pumpGrade({ fuel_type: "Hybrid(petrol)", fuel_grade: "87" }), pumpGrade({ fuel_type: "Diesel", fuel_grade: "50" })], ["e10_87", "diesel"]);
});
Deno.test("a car with no pump here has none", () => {
  assertEquals([pumpGrade({ fuel_type: "Electric", fuel_grade: "87" }), pumpGrade({ fuel_type: "CNG", fuel_grade: "87" }), pumpGrade({ fuel_type: null, fuel_grade: "87" }), pumpGrade(null)], [null, null, null, null]);
});
