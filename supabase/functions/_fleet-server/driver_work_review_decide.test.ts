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

function store(r: WorkReviewRow, log: string[], claims: { key: string | null } = { key: null }): WorkReviewStore {
  return {
    claim: async (i) => {
      if (r.status === "resolved") return { ok: false, code: "ALREADY_DECIDED" };
      if (claims.key && claims.key !== i.idempotencyKey) return { ok: false, code: "BEING_DECIDED" };
      claims.key = i.idempotencyKey;
      log.push(`claim:${i.idempotencyKey}`);
      return { ok: true };
    },
    release: async (i) => {
      if (claims.key === i.idempotencyKey) claims.key = null;
      log.push(`release:${i.idempotencyKey}`);
    },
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
  assertEquals(log, ["claim:key-1", "post", "resolve:add_to_captured_car:k-1"]);
});

Deno.test("Don't add needs a reason and posts nothing", async () => {
  const log: string[] = [];
  const deps = { store: store(row(), log), post: { handover: async () => { log.push("post"); return { ok: true as const, recordType: "checkin", recordId: "x" }; } } };
  assertEquals((await decideHeldWork(deps, { ...input, action: "dont_add", reason: " " })).status, 400);
  assertEquals((await decideHeldWork(deps, { ...input, action: "dont_add", reason: "Wrong car" })).status, 200);
  assertEquals(log, ["claim:key-1", "resolve:dont_add:"]);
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

Deno.test("two people at once: only the first posts, the second is told it is being decided", async () => {
  const log: string[] = [];
  const claims = { key: null as string | null };
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const r = row({ work_type: "manual_trip" });
  const deps = {
    store: store(r, log, claims),
    post: { manual_trip: async () => { log.push("post"); await gate; return { ok: true as const, recordType: "trip", recordId: "t-1" }; } },
  };
  const first = decideHeldWork(deps, { ...input, idempotencyKey: "key-A", action: "add_to_captured_car", reason: "" });
  await new Promise((res) => setTimeout(res, 0));
  const second = await decideHeldWork(deps, { ...input, actorUserId: "fleet-2", idempotencyKey: "key-B", action: "add_to_captured_car", reason: "" });
  assertEquals(second.status, 409);
  assertEquals(second.body.code, "BEING_DECIDED");
  release();
  assertEquals((await first).status, 200);
  assertEquals(log.filter((l) => l === "post").length, 1);
});

Deno.test("a failed post gives the claim back so someone can try again", async () => {
  const log: string[] = [];
  const claims = { key: null as string | null };
  const deps = { store: store(row(), log, claims), post: { handover: async () => ({ ok: false as const, status: 409, code: "CAR_NOT_IN_COMPANY" }) } };
  const out = await decideHeldWork(deps, { ...input, action: "add_to_captured_car", reason: "" });
  assertEquals(out.status, 409);
  assertEquals(claims.key, null);
  assertEquals(log, ["claim:key-1", "release:key-1"]);
});

Deno.test("Don't add while someone else is posting is refused", async () => {
  const claims = { key: "other-key" as string | null };
  const out = await decideHeldWork({ store: store(row(), [], claims), post: {} }, { ...input, action: "dont_add", reason: "Wrong car" });
  assertEquals(out.status, 409);
  assertEquals(out.body.code, "BEING_DECIDED");
});

Deno.test("a trip kept as the phone's request goes in again through its own address, never as a record of its own", async () => {
  const log: string[] = [];
  const kept = row({ work_type: "manual_trip", feature_key: "base", reason_code: "MODULE_DISABLED", payload_json: { server: "fleet-core", path: "/trips", body: [{ id: "t-9", amount: 900, pickupLocation: "Half Way Tree" }] } });
  const out = await decideHeldWork({ store: store(kept, log), post: { manual_trip: async () => { log.push("wrong"); return { ok: true as const, recordType: "trip", recordId: "x" }; } }, putIn: async () => { log.push("again"); return { ok: true as const, recordType: "manual_trip", recordId: "t-9" }; } }, { ...input, action: "add_anyway", reason: "" });
  assertEquals([out.status, log.includes("again"), log.includes("wrong")], [200, true, false]);
  assertEquals(heldWorkSummary(kept), { amount: 900, pickup: "Half Way Tree", dropoff: null, distanceKm: null, startedAt: null });
});
