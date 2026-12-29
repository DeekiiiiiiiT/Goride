import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { draftDiscardStatus, leaveOutSmall, smallBorderError } from "./geoGuards.ts";

Deno.test("U4 discarding a published border is a 400", () => {
  assertEquals(draftDiscardStatus("not_a_draft"), 400);
  assertEquals(draftDiscardStatus("version_not_found"), 400);
  assertEquals(draftDiscardStatus("database unavailable"), 500);
});

Deno.test("small borders: what the database refuses becomes plain words", () => {
  assertEquals(smallBorderError("invalid_shape")[1], 400);
  assertEquals(smallBorderError("warnings_not_accepted")[1], 400);
  assertEquals(smallBorderError("version_not_found")[1], 404);
  assertEquals(smallBorderError("not_live")[1], 409);
  assertEquals(smallBorderError("connection lost on 10.0.0.1"), [{ error: "failed", message: "That didn't work. Try again." }, 500]);
});

Deno.test("small communities are left out of a map file, the rest is untouched", () => {
  const rows = [{ pcode: "JM080718", level: 3, matched: true }, { pcode: "JM08P048", level: 4, matched: true }, { pcode: "x", level: null, matched: false }];
  assertEquals(leaveOutSmall(rows), [rows[0], { ...rows[1], matched: false, small: true }, rows[2]]);
});

// Every write asks for the permission first, and a small community never reaches delivery.
Deno.test("map writes: permission before anything, small communities before delivery", async () => {
  const code = (await Deno.readTextFile(new URL("./geoRoutes.ts", import.meta.url))).replaceAll("\r\n", "\n");
  const routes = code.split(/\n  app\.(?=get|post|put|delete)/).slice(1);
  const writes = routes.filter((r) => !r.startsWith("get"));
  assertEquals(writes.length > 8, true);
  for (const r of writes) {
    const gate = r.indexOf("if (denied) return denied;");
    assertEquals(gate > 0 && gate < r.search(/geoDb\(\)|callRush\(|isSmall\(/), true, r.slice(0, 80));
    const rush = r.indexOf("callRush(");
    if (rush > 0) assertEquals(r.indexOf("isSmall(") > 0 && r.indexOf("isSmall(") < rush, true, r.slice(0, 80));
  }
});
