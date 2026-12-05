/**
 * Edit a finished service (owner 2 Dec): POST /maintenance-work-orders/:id/replace saves the corrected copy and voids
 * the old one. Everything is checked first; then the database voids the old one and saves the copy in one
 * transaction (fleet_replace_work_order), so a failed save never loses the old service. The void reason carries the
 * save key so a retry after a part-finished save finishes instead of failing. Behaviour: maintenance_wo_replace_flow.test.ts.
 */
import { assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl } from "jsr:@std/path@1";
import { replaceVoidMarker } from "./maintenance_routes.ts";

async function readSource(name: string): Promise<string> {
  return await Deno.readTextFile(fromFileUrl(new URL(`./${name}`, import.meta.url)));
}

async function replaceRouteSource(): Promise<string> {
  const src = await readSource("maintenance_routes.ts");
  const start = src.indexOf('"/maintenance-work-orders/:id/replace"');
  const end = src.indexOf('"/maintenance/log-service-context/:vehicleId"', start);
  if (start < 0 || end < 0) throw new Error("replace route not found");
  return src.slice(start, end);
}

Deno.test("void marker carries the save key", () => {
  assertEquals(replaceVoidMarker("abc-123"), "[replace:abc-123]");
});

Deno.test("checks the corrected service before anything changes", async () => {
  const r = await replaceRouteSource();
  const saveAt = r.indexOf('"fleet_replace_work_order"');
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
    assertEquals(at > 0 && at < saveAt, true, `${check} must run before the save`);
  }
  assertEquals(r.includes("callSaveWorkOrder("), false);
});

Deno.test("void + save is one database call; the old void route is no longer used", async () => {
  const r = await replaceRouteSource();
  assertEquals(r.includes('supabase.rpc("fleet_replace_work_order"'), true);
  assertEquals(r.includes('supabase.rpc("fleet_undo_replace_work_order"'), true);
  assertEquals(r.includes("/void`"), false);
  assertEquals(r.includes("completeNow: true, idempotencyKey"), true);
  assertEquals(r.includes("replaced by a corrected service ${marker}"), true);
  assertEquals(r.includes("runServiceReplace("), true);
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

Deno.test("migration: one transaction, undo only for this edit, server-only access", async () => {
  const dir = fromFileUrl(new URL("../../migrations/", import.meta.url));
  let sql = "";
  for await (const e of Deno.readDir(dir)) {
    if (e.name.endsWith("_maintenance_replace_service_atomic.sql")) sql = await Deno.readTextFile(`${dir}/${e.name}`);
  }
  assertEquals(sql.length > 0, true, "migration missing");
  const replaceFn = sql.slice(sql.indexOf("FUNCTION public.fleet_replace_work_order("));
  const voidAt = replaceFn.indexOf("SET voided_at = v_now");
  const saveAt = replaceFn.indexOf("public.fleet_save_work_order(");
  assertEquals(voidAt > 0 && saveAt > voidAt, true);
  assertEquals(sql.includes("v_old.voided_at IS DISTINCT FROM p_voided_at"), true);
  assertEquals(sql.includes("'replacement_partly_saved'"), true);
  for (const sig of [
    "fleet_replace_work_order(text, uuid, uuid, text, text, jsonb, jsonb)",
    "fleet_undo_replace_work_order(text, uuid, timestamptz, uuid)",
  ]) {
    assertEquals(sql.includes(`REVOKE ALL ON FUNCTION public.${sig}\n  FROM PUBLIC, anon, authenticated;`) ||
      sql.includes(`REVOKE ALL ON FUNCTION public.${sig}\r\n  FROM PUBLIC, anon, authenticated;`), true, sig);
    assertEquals(sql.includes(`GRANT EXECUTE ON FUNCTION public.${sig}`), true, sig);
  }
  assertEquals(sql.includes("schema_migrations"), false, "no logbook line in the committed file");
});
