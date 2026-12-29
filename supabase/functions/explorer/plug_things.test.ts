import { assertEquals } from "jsr:@std/assert@1";
import { cleanJpeg, readBusReport, readFare, readOpening, readReport, readSpot, readSuggestion } from "./plug_things.ts";

const key = "7e57a000-0000-4000-8000-000000000101";
Deno.test("a report: strict about what, forgiving about the rest", () => {
  assertEquals(readReport({ key, what: "price", grade: "e10_87", price: "179.904" }), { id: key, what: "price", grade: "e10_87", price: 179.9, note: null });
  assertEquals(readReport({ key, what: "closed", price: 5, grade: "x", note: "  gone\0 " }), { id: key, what: "closed", grade: null, price: null, note: "gone" });
  assertEquals([readReport({ what: "closed" }), readReport({ key, what: "nope" }), readReport({ key, what: "price", price: -1 }), readReport({ key, what: "price", price: "abc" })], ["Try again", "Choose what's wrong", "Check the price", "Check the price"]);
  assertEquals((readReport({ key, what: "other", note: "x".repeat(999) }) as { note: string }).note.length, 300);
});
Deno.test("a fare, and a route someone knows", () => {
  assertEquals(readFare({ route: key, way: "ab", amount: "280.004", paid: "today" }), { route: key, way: "ab", amount: 280, paid: "today" });
  assertEquals([readFare({ route: key, way: "x", amount: 1, paid: "today" }), readFare({ route: key, way: "ab", amount: 0, paid: "today" }), readFare({ route: key, way: "ab", amount: 5 })], ["Try again", "Check the amount", "Choose when"]);
  const idea = { key, country: "JM", from: " Mandeville ", to: "Bellefield" };
  assertEquals(readSuggestion({ ...idea, type: "rural_stage", fare: "", stand: "By the gate\0" }), { id: key, country: "JM", from_name: "Mandeville", to_name: "Bellefield", type: "rural_stage", fare: null, stand_note: "By the gate" });
  assertEquals([readSuggestion({ ...idea, to: "" }), readSuggestion({ ...idea, to: "mandeville" }), readSuggestion({ ...idea, fare: "abc" }), readSuggestion({ ...idea, key: "1" })], ["Say where it goes", "Choose two different towns", "Check the fare", "Try again"]);
});
Deno.test("opening hours", () => {
  assertEquals(readOpening({ mon: ["08:00", "17:00"], tue: ["8", "9"], wed: ["09:00", "09:00"], fri: ["00:00", "24:00"], x: ["08:00", "09:00"] }), { sun: null, mon: ["08:00", "17:00"], tue: null, wed: null, thu: null, fri: ["00:00", "24:00"], sat: null });
  assertEquals([readOpening(null), readOpening([]), readOpening({ mon: null }), readOpening("x")], [null, null, null, null]);
});
Deno.test("a photo loses its hidden place and time, and a broken one is refused", () => {
  const part = (mark: number, ...body: number[]) => [0xff, mark, 0, body.length + 2, ...body], picture = [...part(0xda, 1), 5, 0xff, 0, 6, 0xff, 0xd9];
  assertEquals([...cleanJpeg(new Uint8Array([0xff, 0xd8, ...part(0xe1, 9, 9), ...part(0xdb, 1), ...part(0xfe, 8), ...picture, 7, 7]))!], [0xff, 0xd8, ...part(0xdb, 1), ...picture]);
  assertEquals([cleanJpeg(new Uint8Array([1, 2, 3])), cleanJpeg(new Uint8Array([0xff, 0xd8, ...part(0xda, 1), 5])), cleanJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))], [null, null, null]);
});
Deno.test("what's wrong with a bus: only what goes with it is kept", () => {
  const sent = (o: Record<string, unknown>) => readBusReport({ key, bus: "b.ab", ...o });
  assertEquals(sent({ what: "fare", amount: "120.004", stop: "s", note: " two\0 dollars " }), { id: key, bus: "b.ab", what: "fare", stop: null, amount: 120, note: "two dollars" });
  assertEquals(sent({ what: "stop", stop: "s1", amount: 5 }), { id: key, bus: "b.ab", what: "stop", stop: "s1", amount: null, note: null });
  assertEquals([sent({ what: "late" }), sent({ what: "stop" }), sent({ what: "fare", amount: -1 }), readBusReport({ what: "other" })], ["Choose what's wrong", "Choose the stop", "Check the amount", "Try again"]);
});

Deno.test("a phone's own spot: only a sure one, and never a made-up one", () => {
  const at = { lat: 18.0101, lng: -76.7902, accuracyM: 8 };
  assertEquals(readSpot(at), { lat: 18.0101, lng: -76.7902, accuracy: 8 });
  for (const bad of [{ ...at, accuracyM: 51 }, { ...at, accuracyM: 0 }, { ...at, accuracyM: undefined }, { ...at, mockLocation: true }]) assertEquals(readSpot(bad), "Move outside, then try again");
  for (const bad of [{ ...at, lat: "18" }, { ...at, lat: 91 }, { ...at, lng: Number.NaN }, {}]) assertEquals(readSpot(bad), "We couldn't tell where you are");
});
