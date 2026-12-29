import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { releasedFill, runStationCheckRelease, stationOnArrival, type ReleaseDeps, type ReleaseRow } from "./station_check_release.ts";

type Rec = Record<string, unknown>;

const row = (over: Partial<ReleaseRow> = {}): ReleaseRow => ({
  release_id: "r1",
  item_id: "i1",
  attempts: 1,
  source: "fleet_fill",
  ref_id: "tx-1",
  organization_id: "org-a",
  check_id: "c1",
  resolution: "linked",
  resolved_place_id: "buds",
  hand_review: false,
  ...over,
});

const heldFill = (): Rec => ({
  id: "tx-1",
  status: "Pending",
  category: "Fuel",
  type: "Expense",
  amount: -3500,
  metadata: {
    stationGateHold: true,
    holdReason: "station_check:outside_fence",
    stationCheckId: "c1",
    autoApproveCheck: { passed: false, problems: ["Waiting for Roam to check the station", "No earlier odometer to compare"] },
  },
});

Deno.test("release takes the hold off, keeps the other reasons, links Roam's station; amount untouched", () => {
  const out = releasedFill(heldFill(), row(), { id: "buds", name: "Buds", status: "verified" }, "2026-12-21T10:00:00.000Z");
  const m = out.metadata as Rec;
  assertEquals(m.stationGateHold, false);
  assertEquals(m.holdReason, undefined);
  assertEquals((m.autoApproveCheck as Rec).problems, ["No earlier odometer to compare"]);
  assertEquals((m.stationCheck as Rec).resolution, "linked");
  assertEquals([out.matchedStationId, m.locationStatus], ["buds", "verified"]);
  assertEquals(out.amount, -3500);
});

Deno.test("not a fuel station: no link, the company sees why", () => {
  const out = releasedFill(heldFill(), row({ resolution: "not_a_station", resolved_place_id: null }), null, "now");
  const m = out.metadata as Rec;
  assertEquals(out.matchedStationId, undefined);
  assertEquals((m.autoApproveCheck as Rec).problems, ["No earlier odometer to compare", "Roam couldn't match this fill to a station"]);
});

function fakeDeps(store: Record<string, Rec>, over: Partial<ReleaseDeps> = {}) {
  const finished: Array<[string, boolean, string | undefined]> = [];
  const approved: string[] = [];
  const deps: ReleaseDeps = {
    claimRows: async () => [row()],
    finish: async (id, ok, err) => { finished.push([id, ok, err]); },
    load: async (id) => (store[id] ? structuredClone(store[id]) : null),
    save: async (tx) => { store[String(tx.id)] = structuredClone(tx); },
    claimFill: async () => "tok",
    stillHolds: async () => true,
    releaseFill: async () => undefined,
    getStation: async () => ({ id: "buds", name: "Buds", status: "verified" }),
    autoApprove: async (tx) => { approved.push(String(tx.id)); },
    now: () => new Date("2026-12-21T10:00:00Z"),
    ...over,
  };
  return { deps, finished, approved };
}

Deno.test("'not a station' replaces 'not sure' on a fill that was left blank", () => {
  const blank = { ...heldFill(), metadata: { ...(heldFill().metadata as Rec), verificationMethod: "gps_not_sure", stationUnsure: { why: "few" } } };
  const m = releasedFill(blank, row({ resolution: "not_a_station", resolved_place_id: null }), null, "now").metadata as Rec;
  assertEquals([m.verificationMethod, m.stationUnsure, (m.stationCheck as Rec).resolution], [undefined, undefined, "not_a_station"]);
});

Deno.test("job: releases a held fill and records success", async () => {
  const store: Record<string, Rec> = { "tx-1": heldFill() };
  const { deps, finished } = fakeDeps(store);
  const r = await runStationCheckRelease(deps);
  assertEquals(r, { claimed: 1, released: 1, failed: 0 });
  assertEquals((store["tx-1"].metadata as Rec).stationGateHold, false);
  assertEquals(finished, [["r1", true, undefined]]);
});

Deno.test("job: photo fill re-runs auto-approve, also when it was not a station", async () => {
  const photo = () => ({ ...heldFill(), metadata: { ...(heldFill().metadata as Rec), captureId: "cap", photoReadStatus: "read", decisionReason: "PHOTO_READ_REVIEW" } });
  const a = fakeDeps({ "tx-1": photo() });
  await runStationCheckRelease(a.deps);
  assertEquals(a.approved, ["tx-1"]);
  const b = fakeDeps({ "tx-1": photo() }, { claimRows: async () => [row({ resolution: "not_a_station", resolved_place_id: null })] });
  await runStationCheckRelease(b.deps);
  assertEquals(b.approved, ["tx-1"]);
});

Deno.test("job: an already decided fill is done with nothing changed (releasing twice is safe)", async () => {
  const store: Record<string, Rec> = { "tx-1": { ...heldFill(), status: "Rejected" } };
  const before = structuredClone(store["tx-1"]);
  const { deps, finished } = fakeDeps(store);
  await runStationCheckRelease(deps);
  assertEquals(store["tx-1"], before);
  assertEquals(finished[0][1], true);
});

Deno.test("job: a fill being decided right now is retried, never lost", async () => {
  const { deps, finished } = fakeDeps({ "tx-1": heldFill() }, { claimFill: async () => null });
  const r = await runStationCheckRelease(deps);
  assertEquals(r.failed, 1);
  assertEquals(finished[0][1], false);
});

Deno.test("job: an error is recorded as a failed try", async () => {
  const { deps, finished } = fakeDeps({ "tx-1": heldFill() }, { save: async () => { throw new Error("db down"); } });
  await runStationCheckRelease(deps);
  assertEquals(finished, [["r1", false, "db down"]]);
});

Deno.test("a fill read on the phone: sure links; not sure goes on with no station; an open check or a failed lookup waits", async () => {
  const tx: Rec = { id: "tx-9", status: "Pending", category: "Fuel", vendor: "Buds", metadata: { captureId: "cap" } };
  const now = "2026-12-22T10:00:00.000Z";
  const ok = await stationOnArrival(tx, "org-a", now, () =>
    Promise.resolve({ kind: "verified", station: { id: "buds", name: "Buds", address: null, status: "verified", organizationId: null }, method: "gps_sure" }));
  assertEquals([ok.wait, ok.tx.matchedStationId, (ok.tx.metadata as Rec).locationStatus], [false, "buds", "verified"]);

  const blank = await stationOnArrival(tx, "org-a", now, () => Promise.resolve({ kind: "blank", why: "few", placeId: null }));
  const m = blank.tx.metadata as Rec;
  assertEquals([blank.wait, blank.station, blank.tx.vendor, m.stationGateHold], [false, null, undefined, undefined]);
  assertEquals([m.verificationMethod, m.autoApproveCheck], ["gps_not_sure", undefined]);

  const held = await stationOnArrival({ ...tx, metadata: { captureId: "cap", stationGateHold: true, stationCheckId: "c1" } }, "org-a", now, () => Promise.resolve({ kind: "blank", why: "few", placeId: null }));
  assertEquals([held.wait, (held.tx.metadata as Rec).stationGateHold], [true, true]);

  const down = await stationOnArrival(tx, "org-a", now, () => Promise.reject(new Error("down")));
  assertEquals([down.wait, (down.tx.metadata as Rec).stationGateHold], [true, undefined]);
  assertEquals(tx.vendor, "Buds");
});
