import { assertEquals } from "jsr:@std/assert@1";
import { readHome } from "./my_account.ts";
import { savesSomething } from "./suspended.ts";

const home = { started: "drive", ids: ["fuel", "tolls"], trip: false, car: true, changed: true, at: 5.9 };
Deno.test("a Home: one to seven different buttons, and only what belongs in it", () => {
  assertEquals(readHome({ ...home, extra: "x" }), { ...home, at: 5 } as ReturnType<typeof readHome>);
  for (const bad of [{ ids: [] }, { ids: ["a", "a"] }, { ids: [..."abcdefgh"] }, { ids: ["a b"] }, { ids: ["x".repeat(41)] }, { ids: [1] }, { ids: "fuel" }, { started: "boat" }, { car: "yes" }, { trip: null }, { changed: 1 }, { at: "5" }, { at: Infinity }]) assertEquals(readHome({ ...home, ...bad }), null, JSON.stringify(bad));
  assertEquals(readHome({}), null);
});
Deno.test("someone suspended can still change their own Home", () => { assertEquals([savesSomething("PUT", "/me/home"), savesSomething("PUT", "/me/name")], [false, true]); });
