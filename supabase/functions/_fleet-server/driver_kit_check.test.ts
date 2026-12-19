import { assertEquals } from "jsr:@std/assert@1";
import { kitCheckClientKey, readKitCheckBody, saveKitCheck, type KitCheckDeps } from "./driver_kit_check.ts";

const KEY = "11111111-2222-4333-8444-555555555555";
const NOW = "2026-12-17T20:00:00.000Z";

function deps(over: Partial<KitCheckDeps> = {}, log: string[] = []): KitCheckDeps {
  return {
    organizationId: "org-1",
    userId: "user-1",
    clientKey: KEY,
    driverIds: ["user-1", "drv-1"],
    loadVehicle: async () => ({ id: "car-1", currentDriverId: "drv-1" }),
    put: async (input) => {
      log.push(`put:${input.vehicleId}:${input.allPresent}:${input.missingItemIds.join(",")}`);
      return { ok: true, replay: false, check_id: "chk-1", report_ids: input.missingItemIds.map((_, i) => `rp-${i}`) };
    },
    hold: async (input) => {
      log.push(`hold:${input.reason}`);
      return { id: "rev-1" };
    },
    ...over,
  };
}

Deno.test("key: bare uuid and the old kit-check-<uuid> both work; anything else is not a phone item", () => {
  assertEquals(kitCheckClientKey(KEY), KEY);
  assertEquals(kitCheckClientKey(`kit-check-${KEY}`), KEY);
  assertEquals(kitCheckClientKey("abc"), null);
});

Deno.test("body: captured time kept, items de-duplicated, note trimmed", () => {
  const b = readKitCheckBody({ vehicleId: "car-1", allPresent: false, missingItemIds: ["a", "a", "b"], note: "  gone ", checkedAt: "2026-12-17T10:00:00Z" }, NOW);
  if ("error" in b) throw new Error("bad");
  assertEquals(b.missingItemIds, ["a", "b"]);
  assertEquals(b.note, "gone");
  assertEquals(b.checkedAt, "2026-12-17T10:00:00.000Z");
});

Deno.test("all there: saved on the car", async () => {
  const log: string[] = [];
  const b = readKitCheckBody({ vehicleId: "car-1", allPresent: true, checkedAt: NOW }, NOW);
  if ("error" in b) throw new Error("bad");
  const out = await saveKitCheck(deps({}, log), b);
  assertEquals(out.status, 200);
  assertEquals(log, ["put:car-1:true:"]);
});

Deno.test("No with no item is refused before anything is saved", async () => {
  const log: string[] = [];
  const b = readKitCheckBody({ vehicleId: "car-1", allPresent: false, checkedAt: NOW }, NOW);
  if ("error" in b) throw new Error("bad");
  const out = await saveKitCheck(deps({}, log), b);
  assertEquals(out.status, 400);
  assertEquals(log, []);
});

Deno.test("car not his at the captured time: held for Fleet, nothing saved on the car", async () => {
  const log: string[] = [];
  const b = readKitCheckBody({ vehicleId: "car-1", allPresent: false, missingItemIds: ["l1"], checkedAt: NOW }, NOW);
  if ("error" in b) throw new Error("bad");
  const out = await saveKitCheck(deps({ loadVehicle: async () => ({ id: "car-1", currentDriverId: "someone-else" }) }, log), b);
  assertEquals(out.status, 200);
  assertEquals((out.body as { acceptedForReview?: boolean }).acceptedForReview, true);
  assertEquals(log, ["hold:VEHICLE_NOT_YOURS_AT_CAPTURE"]);
});

Deno.test("no kit on the car: plain answer, no hold", async () => {
  const b = readKitCheckBody({ vehicleId: "car-1", allPresent: true, checkedAt: NOW }, NOW);
  if ("error" in b) throw new Error("bad");
  const out = await saveKitCheck(deps({ put: async () => ({ ok: false, code: "NO_KIT" }) }), b);
  assertEquals(out.status, 409);
});
