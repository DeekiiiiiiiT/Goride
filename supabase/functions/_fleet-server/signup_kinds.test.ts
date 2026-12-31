/**
 * What a new Fleet company can be made for. Run: deno test --no-check signup_kinds.test.ts
 */
/// <reference lib="deno.ns" />
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { checkSignupKinds, TRANSPORT_KINDS } from "../_shared/transportKinds.ts";
import { signupProductLine } from "./product_line.ts";

const code = (sent: unknown) => {
  const r = checkSignupKinds(sent);
  return r.ok ? r.lines.join() : `${r.status} ${r.code}`;
};

Deno.test("Rideshare and Rental are open", () => {
  assertEquals(TRANSPORT_KINDS.filter((k) => k.line).map((k) => k.id), ["rideshare", "rental"]);
  assertEquals(code(["rental"]), "rental");
  assertEquals(code(["rideshare", "rental"]), "rideshare,rental");
  assertEquals(code(["rideshare"]), "rideshare");
  assertEquals(code(["rideshare", "rideshare"]), "rideshare");
});

Deno.test("an older phone app sends nothing: Rideshare", () => {
  assertEquals(code(undefined), "rideshare");
  assertEquals(code(null), "rideshare");
});

Deno.test("every coming-soon kind is refused, alone or beside Rideshare", () => {
  for (const id of ["delivery", "taxi", "trucking", "shipping", "rush_delivery"]) {
    assertEquals(code([id]), "403 coming_soon", id);
    assertEquals(code(["rideshare", id]), "403 coming_soon", id);
  }
});

Deno.test("anything else is refused, never swapped for Rideshare", () => {
  const odd = [[], "rideshare", {}, 1, ["Rideshare"], ["courier"], [null], [["taxi"]], ["constructor"], Array(50).fill("rideshare")];
  for (const sent of odd) {
    assertEquals(code(sent), "400 unknown_kind", JSON.stringify(sent));
  }
});

Deno.test("a brand new person belongs to no product yet; a known one keeps theirs", () => {
  // By email the server itself writes the product; by Google nothing is written yet.
  assertEquals(signupProductLine({ user_metadata: { name: "A" }, app_metadata: { role: "admin", organizationId: "o", productLine: "fleet", businessType: "rideshare" } }), "fleet");
  assertEquals(signupProductLine({ user_metadata: { name: "A" }, app_metadata: {} }), null);
  assertEquals(signupProductLine({ user_metadata: { businessType: "rideshare" }, app_metadata: { role: "driver" } }), "fleet");
  // What the server wrote beats what the person can edit.
  assertEquals(signupProductLine({ user_metadata: { productLine: "fleet" }, app_metadata: { productLine: "enterprise" } }), "enterprise");
  assertEquals(signupProductLine({ user_metadata: { productLine: "enterprise" }, app_metadata: {} }), "enterprise");
  // An old owner login that says nothing is still treated as Enterprise, as before.
  assertEquals(signupProductLine({ user_metadata: {}, app_metadata: { role: "admin", organizationId: "o" } }), "enterprise");
  assertEquals(signupProductLine({ user_metadata: {}, app_metadata: { roles: ["driver", "fleet_owner"] } }), "enterprise");
});
