import { assertEquals } from "jsr:@std/assert@1";
import { decideHeldWork, heldWorkSummary } from "./driver_work_review_decide.ts";
import type { ResolveInput, WorkReviewRow, WorkReviewStore } from "./driver_work_review.ts";

function row(over: Partial<WorkReviewRow> = {}): WorkReviewRow {
  return {
    id: "rev-1", organization_id: "org-1", user_id: "u-1", driver_id: "d-1", client_item_id: "k-1",
    work_type: "handover", vehicle_id: "car-1", captured_at: "2026-12-17T15:00:00Z",
    reason_code: "VEHICLE_NOT_YOURS_AT_CAPTURE", destination: "driver_work_review",
    existing_record_type: null, existing_record_id: null, payload_json: {}, status: "needs_review",
    resolution_action: null, resolution_reason: null, resolved_by: null, resolved_at: null,
    result_record_type: null, result_record_id: null, created_at: "", updated_at: "",
    ...over,
  } as WorkReviewRow;
}

function store(r: WorkReviewRow, log: string[]): WorkReviewStore {
  return {
    hold: async () => r,
    get: async () => r,
    list: async () => [r],
    listForUser: async () => [r],
    resolve: async (i: ResolveInput) => {
      log.push(`resolve:${i.action}:${i.resultRecordId ?? ""}`);
      if (r.status === "resolved") return { ok: true, replay: true, action: i.action, resultRecordType: null, resultRecordId: null };
      return { ok: true, replay: false, action: i.action, resultRecordType: i.resultRecordType ?? null, resultRecordId: i.resultRecordId ?? null };
    },
  };
}

const input = { organizationId: "org-1", reviewId: "rev-1", actorUserId: "fleet-1", idempotencyKey: "key-1" };

Deno.test("hand-over: Add to the car he used posts then resolves", async () => {
  const log: string[] = [];
  const out = await decideHeldWork({ store: store(row(), log), post: { handover: async () => { log.push("post"); return { ok: true, recordType: "checkin", recordId: "k-1" }; } } }, { ...input, action: "add_to_captured_car", reason: "" });
  assertEquals(out.status, 200);
  assertEquals(log, ["post", "resolve:add_to_captured_car:k-1"]);
});

Deno.test("Don't add needs a reason and posts nothing", async () => {
  const log: string[] = [];
  const deps = { store: store(row(), log), post: { handover: async () => { log.push("post"); return { ok: true as const, recordType: "checkin", recordId: "x" }; } } };
  assertEquals((await decideHeldWork(deps, { ...input, action: "dont_add", reason: " " })).status, 400);
  assertEquals((await decideHeldWork(deps, { ...input, action: "dont_add", reason: "Wrong car" })).status, 200);
  assertEquals(log, ["resolve:dont_add:"]);
});

Deno.test("an action the reason doesn't allow is refused", async () => {
  const out = await decideHeldWork({ store: store(row(), []), post: {} }, { ...input, action: "add_to_open_week", reason: "" });
  assertEquals(out.status, 400);
});

Deno.test("already decided: no second post", async () => {
  const log: string[] = [];
  const out = await decideHeldWork({ store: store(row({ status: "resolved" }), log), post: { handover: async () => { log.push("post"); return { ok: true, recordType: "checkin", recordId: "x" }; } } }, { ...input, action: "add_to_captured_car", reason: "" });
  assertEquals(out.status, 200);
  assertEquals(log, ["resolve:add_to_captured_car:"]);
});

Deno.test("a toll row is not this list's", async () => {
  const out = await decideHeldWork({ store: store(row({ work_type: "cash_toll", destination: "toll_reconciliation" }), []), post: {} }, { ...input, action: "dont_add", reason: "x" });
  assertEquals(out.status, 404);
});

Deno.test("P1.3 held manual trip summary shows the fare and the start", () => {
  const sum = heldWorkSummary({
    work_type: "manual_trip",
    payload_json: { amount: 1500, pickupLocation: "Half Way Tree", capturedAt: "2026-12-17T10:00:00.000Z", distance: 4.2 },
  } as never);
  if (sum.amount !== 1500 || sum.pickup !== "Half Way Tree" || sum.distanceKm !== 4.2) throw new Error(JSON.stringify(sum));
});
