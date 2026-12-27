import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { claimedUser, savesSomething } from "./suspended.ts";

const jwt = (o: unknown) => `Bearer x.${btoa(JSON.stringify(o)).replace(/=+$/, "")}.y`;
Deno.test("a call nobody listed is refused; looking, deleting and the open list aren't", () => {
  for (const [m, p] of [["POST", "/fuel-logs"], ["POST", "/pins"], ["PUT", "/saved/place/1"], ["PATCH", "/vehicles/1"], ["POST", "/holds"], ["POST", "/something-new"], ["POST", "/pins/1/other"], ["PUT", "/me/name"], ["POST", "/administer"]]) assertEquals(savesSomething(m, p), true, p);
  for (const [m, p] of [["GET", "/me/export"], ["DELETE", "/me"], ["POST", "/join"], ["PUT", "/me/alert-settings"], ["POST", "/pins/1/withdraw"], ["POST", "/holds/1/cancel"], ["POST", "/admin/flags"], ["POST", "/plug-admin/staff/invite"], ["POST", "/jobs/daily-alerts"]]) assertEquals(savesSomething(m, p), false, p);
});
Deno.test("who a sign-in says it is", () => {
  const id = "0b1f3f2a-1111-4222-8333-444455556666";
  assertEquals(claimedUser(jwt({ sub: id })), id);
  for (const bad of ["", "Bearer", "Bearer a.b.c", jwt({}), jwt({ sub: 5 }), jwt({ sub: "x' or 1=1" })]) assertEquals(claimedUser(bad), null);
});
