import { assertEquals } from "jsr:@std/assert";
import { driverFuelRows } from "./driver_fuel_list.ts";

const row = (id: string, metadata: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ id, amount: 5000, metadata, ...more });
const charge = (id: string, metadata: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => row(id, { importSource: "jaa_raw", jaaRowKind: "approved_fuel", ...metadata }, more);

Deno.test("a driver sees each gas card fill once", () => {
  const seen = driverFuelRows([
    row("log", { jaaMatchedStatementId: "charge" }), charge("charge", { jaaMatchedDriverEntryId: "log" }),
    row("cash"), row("no-metadata", undefined, { metadata: null }), charge("no-log-yet"),
    charge("fee", { jaaRowKind: "fee" }), charge("refused", { jaaRowKind: "declined" }), charge("dismissed", { adoptionDismissedAt: "2026-12-20" }),
    row("own-log-with-kind", { jaaRowKind: "approved_fuel" }, { entrySource: "driver-portal" }),
  ]);
  assertEquals(seen.map((r) => r.id), ["log", "cash", "no-metadata", "no-log-yet", "own-log-with-kind"]);
});
