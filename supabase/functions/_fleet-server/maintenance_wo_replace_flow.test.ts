/**
 * Edit a finished service: the old service must never be lost (maintenance_wo_replace.ts).
 * A fake database holds the old service and the copy; each step does what the real one does to them.
 */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  REPLACE_KEPT_MESSAGE,
  REPLACE_UNFINISHED_MESSAGE,
  runServiceReplace,
  type ReplaceDeps,
  type ReplaceHttpResult,
} from "./maintenance_wo_replace.ts";

type Wo = { id: string; status: string; voidedAt: string | null; key?: string; recorded?: boolean };

type Fake = {
  old: Wo;
  copies: Map<string, Wo>;
  /** finance rows, service-history rows and the odometer reading of the old service */
  oldLedgerLive: boolean;
  calls: string[];
  failSave?: string;
  failComplete?: { status: number; body: Record<string, unknown>; recordedFirst?: boolean };
};

const KEY = "edit-key-1";

function fakeDb(): Fake {
  return {
    old: { id: "old-1", status: "completed", voidedAt: null },
    copies: new Map(),
    oldLedgerLive: true,
    calls: [],
  };
}

function snapshot(f: Fake) {
  return JSON.stringify({ old: f.old, ledger: f.oldLedgerLive });
}

function deps(f: Fake): ReplaceDeps {
  const findByKey = () => [...f.copies.values()].find((w) => w.key === KEY);
  const complete = (w: Wo): ReplaceHttpResult => {
    if (f.failComplete) {
      if (f.failComplete.recordedFirst) w.recorded = true;
      const r = f.failComplete;
      f.failComplete = undefined; // the next try works
      return { status: r.status, body: r.body };
    }
    w.status = "completed";
    w.recorded = true;
    return { status: 200, body: { item: { id: w.id, status: "completed" } } };
  };
  return {
    saveAndVoid: () => {
      f.calls.push("saveAndVoid");
      // one transaction: on any failure neither change happens
      if (f.failSave) {
        const code = f.failSave;
        f.failSave = undefined;
        return Promise.resolve({ ok: false, status: 400, code, error: "save failed" });
      }
      const voidedAt = "2026-12-05T09:00:00.000001Z";
      f.old.voidedAt = voidedAt;
      const copy: Wo = { id: `new-${f.copies.size + 1}`, status: "in_progress", voidedAt: null, key: KEY };
      f.copies.set(copy.id, copy);
      return Promise.resolve({ ok: true, newWorkOrderId: copy.id, voidedAt });
    },
    completeNew: (id) => {
      f.calls.push("completeNew");
      return Promise.resolve(complete(f.copies.get(id)!));
    },
    createOrReplay: () => {
      f.calls.push("createOrReplay");
      const existing = findByKey();
      if (existing?.status === "completed") {
        return Promise.resolve({ status: 200, body: { item: { id: existing.id }, idempotentReplay: true } });
      }
      const w = existing ?? { id: `new-${f.copies.size + 1}`, status: "in_progress", voidedAt: null, key: KEY };
      f.copies.set(w.id, w);
      return Promise.resolve(complete(w));
    },
    undoReplace: (voidedAt, newId) => {
      f.calls.push("undoReplace");
      const copy = f.copies.get(newId);
      if (f.old.voidedAt !== voidedAt) return Promise.resolve({ ok: false, code: "undo_refused", error: "not this void" });
      if (copy?.recorded) return Promise.resolve({ ok: false, code: "undo_refused", error: "replacement_partly_saved" });
      f.copies.delete(newId);
      f.old.voidedAt = null;
      return Promise.resolve({ ok: true });
    },
    postOldVoidEffects: () => {
      f.calls.push("postOldVoidEffects");
      f.oldLedgerLive = false;
      return Promise.resolve();
    },
  };
}

Deno.test("success: copy saved and finished, then the old service's ledger and odometer follow the void", async () => {
  const f = fakeDb();
  const r = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: false });
  assertEquals(r.status, 200);
  assertEquals(r.body.replacedWorkOrderId, "old-1");
  assertEquals(f.calls, ["saveAndVoid", "completeNew", "postOldVoidEffects"]);
  assertEquals(f.old.voidedAt != null, true);
  assertEquals(f.oldLedgerLive, false);
  assertEquals([...f.copies.values()].map((w) => w.status), ["completed"]);
});

Deno.test("a failing save leaves the old service exactly as it was", async () => {
  const f = fakeDb();
  f.failSave = "found_line_not_open";
  const before = snapshot(f);
  const r = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: false });
  assertEquals(r.status, 400);
  assertEquals(r.body.code, "found_line_not_open");
  assertEquals(snapshot(f), before);
  assertEquals(f.copies.size, 0);
  assertEquals(f.calls, ["saveAndVoid"]);
});

Deno.test("a failing finish puts the old service back and removes the copy", async () => {
  const f = fakeDb();
  f.failComplete = { status: 500, body: { code: "completion_failed", step: "commitPartsUsage", error: "db down" } };
  const before = snapshot(f);
  const r = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: false });
  assertEquals(r.status, 500);
  assertEquals(r.body.oldServiceKept, true);
  assertEquals(r.body.code, "completion_failed");
  assertStringIncludes(String(r.body.error), REPLACE_KEPT_MESSAGE);
  assertEquals(snapshot(f), before);
  assertEquals(f.copies.size, 0);
  assertEquals(f.calls.includes("postOldVoidEffects"), false);
});

Deno.test("retry with the same key after a failed save or finish works and saves one copy", async () => {
  const f = fakeDb();
  f.failComplete = { status: 500, body: { code: "completion_failed", error: "db down" } };
  await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: false });
  const r = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: f.old.voidedAt != null });
  assertEquals(r.status, 200);
  assertEquals(f.copies.size, 1);
  assertEquals(f.oldLedgerLive, false);
});

Deno.test("a part-finished copy keeps the old service set aside; Save again with the same key finishes it once", async () => {
  const f = fakeDb();
  f.failComplete = { status: 500, body: { code: "completion_failed", error: "ledger" }, recordedFirst: true };
  const first = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: false });
  assertEquals(first.status, 409);
  assertEquals(first.body.code, "replace_unfinished");
  assertStringIncludes(String(first.body.error), REPLACE_UNFINISHED_MESSAGE);
  // the old service's ledger and odometer are not touched until the copy is finished
  assertEquals(f.oldLedgerLive, true);

  f.calls = [];
  const retry = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: true });
  assertEquals(retry.status, 200);
  assertEquals(retry.body.replacedWorkOrderId, "old-1");
  assertEquals(f.calls, ["createOrReplay", "postOldVoidEffects"]);
  assertEquals(f.copies.size, 1);
  assertEquals(f.oldLedgerLive, false);

  // a second retry (e.g. the reply was lost) replays, never doubles
  const again = await runServiceReplace(deps(f), { oldWorkOrderId: f.old.id, oldAlreadyVoided: true });
  assertEquals(again.status, 200);
  assertEquals(again.body.idempotentReplay, true);
  assertEquals(f.copies.size, 1);
});

Deno.test("if the old service's follow-up fails after the copy finished, Save again finishes it", async () => {
  const f = fakeDb();
  const d = deps(f);
  const r = await runServiceReplace(
    { ...d, postOldVoidEffects: () => Promise.reject(new Error("ledger busy")) },
    { oldWorkOrderId: f.old.id, oldAlreadyVoided: false },
  );
  assertEquals(r.status, 409);
  assertEquals(r.body.code, "replace_unfinished");
  const retry = await runServiceReplace(d, { oldWorkOrderId: f.old.id, oldAlreadyVoided: true });
  assertEquals(retry.status, 200);
  assertEquals(f.oldLedgerLive, false);
  assertEquals(f.copies.size, 1);
});
