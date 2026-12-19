import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideHeldCashToll, type DecideTollDeps } from "./toll_driver_cash_review.ts";
import type { ResolveInput, WorkReviewRow } from "./driver_work_review.ts";

function heldRow(over: Partial<WorkReviewRow> = {}): WorkReviewRow {
  return {
    id: "rev-1",
    organization_id: "org-a",
    user_id: "u1",
    driver_id: "drv-1",
    client_item_id: "11111111-1111-4111-8111-111111111111",
    work_type: "cash_toll",
    vehicle_id: "car-1",
    captured_at: "2026-12-10T17:00:00Z",
    reason_code: "CLOSED_WEEK",
    destination: "toll_reconciliation",
    existing_record_type: null,
    existing_record_id: null,
    payload_json: {
      occurred_at: "2026-12-10T12:00:00-05:00",
      amount_minor: 37000,
      plaza_name: "Spanish Town",
      receipt_url: "https://x/r.jpg",
      vehicle_id: "car-1",
    },
    status: "needs_review",
    resolution_action: null,
    resolution_reason: null,
    resolved_by: null,
    resolved_at: null,
    result_record_type: null,
    result_record_id: null,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

function deps(row: WorkReviewRow, log: { imports: unknown[]; resolves: ResolveInput[] }, over: Partial<DecideTollDeps> = {}): DecideTollDeps {
  return {
    store: {
      get: async () => row,
      claim: async () => ({ ok: true }),
      release: async () => {},
      resolve: async (input) => {
        log.resolves.push(input);
        return { ok: true, replay: false, action: input.action, resultRecordType: input.resultRecordType ?? null, resultRecordId: input.resultRecordId ?? null };
      },
    },
    loadVehicle: async (id) => (id === "car-1" ? { id } : null),
    resolvePlaza: async () => "plaza-1",
    sysImport: async (_c, _k, rows, commandId) => {
      log.imports.push({ rows, commandId });
      return { data: { report: [{ id: "charge-9" }] }, error: null };
    },
    now: () => new Date("2026-12-17T20:00:00Z"),
    ...over,
  };
}
const input = (action: string, reason = "") => ({
  organizationId: "org-a",
  reviewId: "rev-1",
  action,
  reason,
  actorUserId: "boss",
  idempotencyKey: "22222222-2222-4222-8222-222222222222",
});

Deno.test("closed week → Add to the open week posts today, keeps the toll's date on the evidence", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(deps(heldRow(), log), input("add_to_open_week"));
  assertEquals(r.status, 200);
  const imp = log.imports[0] as { rows: Record<string, any>[]; commandId: string };
  assertEquals(imp.commandId, "review:rev-1");
  assertEquals(imp.rows[0].occurred_at, "2026-12-17T20:00:00.000Z");
  assertEquals(imp.rows[0].evidence.capturedOccurredAt, "2026-12-10T12:00:00-05:00");
  assertEquals(imp.rows[0].vehicle_id, "car-1");
  assertEquals(log.resolves[0].resultRecordId, "charge-9");
});

Deno.test("closed week → Add to the car he used is not allowed", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(deps(heldRow(), log), input("add_to_captured_car"));
  assertEquals(r.status, 400);
  assertEquals(log.imports.length, 0);
});

Deno.test("car not his → Add to the car he used posts to the captured car, at the captured time", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(deps(heldRow({ reason_code: "VEHICLE_NOT_YOURS_AT_CAPTURE" }), log), input("add_to_captured_car"));
  assertEquals(r.status, 200);
  const imp = log.imports[0] as { rows: Record<string, any>[] };
  assertEquals(imp.rows[0].vehicle_id, "car-1");
  assertEquals(imp.rows[0].occurred_at, "2026-12-10T12:00:00-05:00");
});

Deno.test("captured car not in this company → refused, nothing posted", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(
    deps(heldRow({ reason_code: "VEHICLE_NOT_YOURS_AT_CAPTURE", vehicle_id: "car-other" }), log),
    input("add_to_captured_car"),
  );
  assertEquals(r.body.code, "CAR_NOT_IN_COMPANY");
  assertEquals(log.imports.length, 0);
  assertEquals(log.resolves.length, 0);
});

Deno.test("Don't add needs a reason; with one, nothing is posted", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const noReason = await decideHeldCashToll(deps(heldRow(), log), input("dont_add"));
  assertEquals(noReason.body.code, "REASON_REQUIRED");
  const ok = await decideHeldCashToll(deps(heldRow(), log), input("dont_add", "Not a company trip"));
  assertEquals(ok.status, 200);
  assertEquals(log.imports.length, 0);
  assertEquals(log.resolves[0].reason, "Not a company trip");
});

Deno.test("already decided → posts nothing; the store answers (replay or conflict)", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(
    deps(heldRow({ status: "resolved", resolution_action: "dont_add" }), log, {
      store: {
        get: async () => heldRow({ status: "resolved", resolution_action: "dont_add" }),
        resolve: async () => ({ ok: false, code: "ALREADY_DECIDED" }),
        claim: async () => ({ ok: false, code: "ALREADY_DECIDED" }),
        release: async () => {},
      },
    }),
    input("add_to_open_week"),
  );
  assertEquals(r.status, 409);
  assertEquals(log.imports.length, 0);
});

import { driverCashTollList } from "./toll_driver_cash_review.ts";

Deno.test("driver list: posted, waiting, added once, not added with reason", () => {
  const charges = [
    { id: "ch-1", occurred_at: "2026-12-17T23:19:00Z", amount_minor: 37000, plaza: "Spanish Town", source_ref: "submission:a", receipt_url: null },
    { id: "ch-9", occurred_at: "2026-12-17T23:20:00Z", amount_minor: 25000, plaza: null, source_ref: "submission:b", receipt_url: null },
  ];
  const held = [
    heldRow({ id: "r-added", status: "resolved", resolution_action: "add_to_captured_car", result_record_id: "ch-9" }),
    heldRow({ id: "r-wait" }),
    heldRow({ id: "r-no", status: "resolved", resolution_action: "dont_add", resolution_reason: "Not a company trip" }),
  ];
  const list = driverCashTollList(charges, held);
  assertEquals(list.length, 4);
  assertEquals(list.find((i) => i.id === "ch-9")?.state, "added");
  assertEquals(list.find((i) => i.id === "ch-1")?.state, "logged");
  assertEquals(list.find((i) => i.id === "r-wait")?.note, "Sent — your fleet will check it");
  assertEquals(list.find((i) => i.id === "r-no")?.note, "Not a company trip");
});

// ——— Phone checklist (18 Dec): a toll sent without an amount; Fleet types it from the photo ———
Deno.test("amount not read → Add needs Fleet's amount, then posts it", async () => {
  const row = heldRow({ reason_code: "AMOUNT_NOT_READ", payload_json: { ...heldRow().payload_json, amount_minor: 0 } });
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const none = await decideHeldCashToll(deps(row, log), input("add_anyway"));
  assertEquals(none.status, 400);
  assertEquals(none.body.code, "AMOUNT_REQUIRED");
  assertEquals(log.imports.length, 0);
  const bad = await decideHeldCashToll(deps(row, log), { ...input("add_anyway"), amountMinor: -5 });
  assertEquals(bad.body.code, "AMOUNT_REQUIRED");
  const ok = await decideHeldCashToll(deps(row, log), { ...input("add_anyway"), amountMinor: 37000 });
  assertEquals(ok.status, 200);
  const imp = log.imports[0] as { rows: Record<string, any>[] };
  assertEquals(imp.rows[0].amount_minor, 37000);
  assertEquals(imp.rows[0].evidence.amountReadBy, "fleet");
});

Deno.test("a held toll that has its amount ignores a Fleet amount", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(deps(heldRow(), log), { ...input("add_to_open_week"), amountMinor: 1 });
  assertEquals(r.status, 200);
  assertEquals((log.imports[0] as { rows: Record<string, any>[] }).rows[0].amount_minor, 37000);
});

Deno.test("amount not read: Don't add needs no amount", async () => {
  const row = heldRow({ reason_code: "AMOUNT_NOT_READ", payload_json: { ...heldRow().payload_json, amount_minor: 0 } });
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const r = await decideHeldCashToll(deps(row, log), input("dont_add", "Not a company trip"));
  assertEquals(r.status, 200);
  assertEquals(log.imports.length, 0);
});

Deno.test("held toll: someone else deciding it right now → nothing posted, BEING_DECIDED", async () => {
  const log = { imports: [] as unknown[], resolves: [] as ResolveInput[] };
  const base = deps(heldRow(), log);
  const out = await decideHeldCashToll(
    { ...base, store: { ...base.store, claim: async () => ({ ok: false, code: "BEING_DECIDED" }) } },
    input("add_to_open_week"),
  );
  assertEquals(out.status, 409);
  assertEquals(out.body.code, "BEING_DECIDED");
  assertEquals(log.imports.length, 0);
  assertEquals(log.resolves.length, 0);
});
