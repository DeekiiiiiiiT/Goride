import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.13";
import { deleteFuelFill, type FuelFillDeleteDeps } from "./fuel_fill_delete.ts";
import { isUnlinkedCardCharge } from "../../../packages/roam-shared/src/fuel/jaaUnlinkedCardCharge.ts";

function world(rows: Record<string, any>, over: Partial<FuelFillDeleteDeps> = {}) {
  const db = new Map<string, any>(Object.entries(rows));
  const voided: string[] = [];
  const deps: FuelFillDeleteDeps = {
    get: async (k) => db.get(k) ?? null,
    set: async (k, v) => db.set(k, v),
    del: async (k) => db.delete(k),
    voidReading: async (r) => void voided.push(`${r.vehicleId}:${r.source}_${r.referenceId}`),
    fillGroupEntryIds: async (g) =>
      [...db.values()].filter((v) => v?.metadata?.fillGroupId === g).map((v) => String(v.id)),
    ...over,
  };
  return { db, voided, deps };
}

Deno.test("deleting a fill retires its odometer reading", async () => {
  const fill = { id: "f1", vehicleId: "5179KZ", odometer: 203608, metadata: {} };
  const w = world({ "fuel_entry:f1": fill });
  await deleteFuelFill(fill, "should have never been logged", {}, w.deps);
  assertEquals(w.voided, ["5179KZ:fuel_f1"]);
  assertEquals(w.db.has("fuel_entry:f1"), false);
});

Deno.test("deleting a matched fill hands the card charge back as unmatched", async () => {
  const fill = { id: "f1", vehicleId: "5179KZ", odometer: 203913, metadata: { jaaMatchedStatementId: "s1" } };
  const statement = {
    id: "s1", amount: 5000, liters: 24.13, odometer: 203913, entrySource: "fuel-card",
    metadata: { importSource: "jaa_raw", jaaRowKind: "approved_fuel", jaaMileage: 203913, jaaMatchedDriverEntryId: "f1", jaaMatchStatus: "matched" },
  };
  const w = world({ "fuel_entry:f1": fill, "fuel_entry:s1": statement });
  await deleteFuelFill(fill, "x", {}, w.deps);
  const after = w.db.get("fuel_entry:s1");
  assertEquals(isUnlinkedCardCharge(after), true);
  assertEquals([after.amount, after.liters, after.odometer, after.metadata.jaaMileage], [5000, 24.13, null, 203913]);
});

Deno.test("a charge now matched to another fill is left alone", async () => {
  const fill = { id: "f1", vehicleId: "v", metadata: { jaaMatchedStatementId: "s1" } };
  const statement = { id: "s1", amount: 1, metadata: { jaaMatchedDriverEntryId: "f2" } };
  const w = world({ "fuel_entry:f1": fill, "fuel_entry:s1": statement });
  await deleteFuelFill(fill, "x", {}, w.deps);
  assertEquals(w.db.get("fuel_entry:s1"), statement);
});

Deno.test("if the reading can't be retired the fill stays, so it can be tried again", async () => {
  const fill = { id: "f1", vehicleId: "v", metadata: {} };
  const w = world({ "fuel_entry:f1": fill }, { voidReading: () => Promise.reject(new Error("db down")) });
  await assertRejects(() => deleteFuelFill(fill, "x", {}, w.deps), Error, "db down");
  assertEquals(w.db.has("fuel_entry:f1"), true);
});

Deno.test("Gas Card + Cash: the shared reading goes only with the last half", async () => {
  const card = { id: "card", vehicleId: "v", metadata: { fillGroupId: "g" } };
  const rows = {
    "fuel_entry:card": card,
    "fuel_split:g": { cashTransactionId: "cash" },
    "transaction:cash": { id: "cash", status: "Approved" },
  };
  const kept = world(rows);
  await deleteFuelFill(card, "x", {}, kept.deps);
  assertEquals(kept.voided, []);
  const both = world(rows);
  await deleteFuelFill(card, "x", { alsoDeleting: ["cash"] }, both.deps);
  assertEquals(both.voided, ["v:fuel_g"]);
});

Deno.test("no route deletes a logged fill around the shared step", async () => {
  const allowed: Record<string, number> = {
    "fuel_fill_delete.ts": 1,
    // Statement lines and card fees (never projected as stops), and an adopt undone before it projects.
    "fuel_controller.tsx": 1,
    "fuel_jaa_account_routes.ts": 1,
    "fuel_jaa_adopt.ts": 2,
    // The transaction cascade runs releaseFuelFillRecords before it deletes anything.
    "register_residual_monolith_routes.tsx": 1,
  };
  const found: Record<string, number> = {};
  for await (const f of Deno.readDir(new URL(".", import.meta.url))) {
    if (!/\.tsx?$/.test(f.name) || f.name.includes(".test.")) continue;
    const src = await Deno.readTextFile(new URL(f.name, import.meta.url));
    const n = (src.match(/\.del\(\s*(`fuel_entry:|entryKey\b)/g) || []).length;
    if (n) found[f.name] = n;
  }
  assertEquals(found, allowed);
});
