/**
 * Edit a finished service (owner 2 Dec): POST /maintenance-work-orders/:id/replace saves the corrected copy and voids
 * the old one. A void can't be undone, so everything is checked first; the void reason carries the save key so a
 * retry after a half-done save finishes instead of failing.
 */
import { assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl } from "jsr:@std/path@1";
import { replaceVoidMarker } from "./maintenance_routes.ts";

async function replaceRouteSource(): Promise<string> {
  const src = await Deno.readTextFile(fromFileUrl(new URL("./maintenance_routes.ts", import.meta.url)));
  const start = src.indexOf('"/maintenance-work-orders/:id/replace"');
  const end = src.indexOf('"/maintenance/log-service-context/:vehicleId"', start);
  if (start < 0 || end < 0) throw new Error("replace route not found");
  return src.slice(start, end);
}

Deno.test("void marker carries the save key", () => {
  assertEquals(replaceVoidMarker("abc-123"), "[replace:abc-123]");
});

Deno.test("checks the corrected service before voiding the old one", async () => {
  const r = await replaceRouteSource();
  const voidAt = r.indexOf("/void`");
  for (const check of [
    "parseRequiredOdometer(body)",
    "inspectionFindingsOffResponse(",
    "prepareWorkOrderLines(",
    "partsGapsLinePartFitGuard(",
    "respondDiscountRejection(",
    '"found_jobs_done_later"',
    '"found_line_not_open"',
  ]) {
    const at = r.indexOf(check);
    assertEquals(at > 0 && at < voidAt, true, `${check} must run before the void`);
  }
  // nothing is saved by the checks themselves
  assertEquals(r.slice(0, voidAt).includes("callSaveWorkOrder("), false);
});

Deno.test("voids first, then saves through the normal save with the same key", async () => {
  const r = await replaceRouteSource();
  const voidAt = r.indexOf("/void`");
  const createAt = r.indexOf("honoApp.request(\n          base,") >= 0
    ? r.indexOf("honoApp.request(\n          base,")
    : r.indexOf("honoApp.request(\r\n          base,");
  assertEquals(voidAt > 0 && createAt > voidAt, true);
  assertEquals(r.includes("completeNow: true, idempotencyKey"), true);
  assertEquals(r.includes("replaced by a corrected service ${marker}"), true);
});

Deno.test("an already-voided service only continues for the same edit", async () => {
  const r = await replaceRouteSource();
  const voidedBranch = r.slice(r.indexOf("if (old.voided_at != null)"), r.indexOf("} else {"));
  assertEquals(voidedBranch.includes("includes(marker)"), true);
  assertEquals(voidedBranch.includes('"already_voided"'), true);
});

Deno.test("refuses services that aren't finished or are on another car", async () => {
  const r = await replaceRouteSource();
  assertEquals(r.includes('String(old.status) !== "completed"'), true);
  assertEquals(r.includes("String(old.vehicle_id) !== vehicleId"), true);
  assertEquals(r.includes('requirePermission("vehicles.edit")'), true);
  assertEquals(r.includes('.eq("organization_id", orgId)'), true);
});

Deno.test("a save that fails after the void says to press Save changes again", async () => {
  const r = await replaceRouteSource();
  assertEquals(r.includes('"replace_unfinished"'), true);
  assertEquals(r.includes("Press Save changes again to finish"), true);
});
