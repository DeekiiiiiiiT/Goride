import { assertEquals } from "jsr:@std/assert@1";
import { pickCards, pickTag, presentCard, presentTag } from "./driver_balances_routes.ts";

const cards = [
  { id: "a", status: "Active", assignedVehicleId: "CAR1", cardNumber: "A" },
  { id: "b", status: "Active", assignedDriverId: "Driver-1", cardNumber: "B" },
  { id: "c", status: "Inactive", assignedVehicleId: "CAR2", cardNumber: "C" },
];

Deno.test("the card: the car's first, then the driver's own; never someone else's or one that is off", () => {
  const ids = (car: string | null, me: string[]) => pickCards(cards, car, me).map((c) => c.id);
  assertEquals(ids("CAR1", ["driver-1"]), ["a", "b"]);
  assertEquals(ids("CAR9", ["driver-1"]), ["b"]);
  assertEquals(ids(null, ["driver-1"]), ["b"]);
  assertEquals(ids("CAR2", ["driver-2"]), []);
  assertEquals(pickCards([{ status: "Active", cardNumber: "D" }], null, [""]), []);
});

Deno.test("the tag: only the one in the driver's car", () => {
  const tags = [{ id: "1", assignedVehicleId: "CAR1", status: "Retired" }, { id: "2", assignedVehicleId: "CAR1", status: "Active" }, { id: "3", status: "Active" }];
  assertEquals(pickTag(tags, "CAR1")?.id, "2");
  assertEquals(pickTag(tags, "CAR2"), null);
  assertEquals(pickTag(tags, null), null);
});

Deno.test("gas card: ok, low, empty, off, no limit, not known", () => {
  const at = "2026-12-25T11:00:35.279853+00:00";
  const row = (o: Record<string, unknown>) => presentCard({ left: 3370.5, limit: 10000, every: "MONTHLY", heldBy: "card", updatedAt: at, ...o });
  assertEquals(row({}), { left: 3370.5, limit: 10000, every: "month", used: 6629.5, state: "ok", updatedAt: "2026-12-25T11:00:35.279Z" });
  assertEquals(row({ left: 1999.99 })?.state, "low");
  assertEquals(row({ left: 0 })?.state, "empty");
  // The fleet's account is what holds the card back: what was used of the limit isn't known.
  assertEquals(row({ left: 2500, heldBy: "account" })?.used, null);
  assertEquals(row({ left: 0, heldBy: "off" }), { left: null, limit: 10000, every: "month", used: null, state: "off", updatedAt: "2026-12-25T11:00:35.279Z" });
  assertEquals(row({ left: null, limit: null, every: null, heldBy: "account" })?.state, "no_limit");
  assertEquals(row({ left: null, limit: null, heldBy: null, updatedAt: null })?.state, "unknown");
  assertEquals(presentCard(null), null);
});

Deno.test("toll tag: the pulled balance wins, the fleet's own low mark counts, only 4 digits leave", () => {
  const tag = { tagNumber: "21200 6450", providerBalance: 5059, providerBalanceDate: "2026-12-24T09:13:00+00:00", lastCalculatedBalance: 4000 };
  assertEquals(presentTag(tag, null), { balance: 5059, ending: "6450", state: "ok", updatedAt: "2026-12-24T09:13:00.000Z" });
  assertEquals(presentTag({ ...tag, providerBalance: null }, null)?.balance, 4000);
  assertEquals(presentTag({ ...tag, providerBalance: 499 }, null)?.state, "low");
  assertEquals(presentTag(tag, 6000)?.state, "low");
  assertEquals(presentTag({ ...tag, lowBalanceThreshold: 1000 }, 6000)?.state, "ok");
  assertEquals(presentTag({ ...tag, providerBalance: 0 }, null)?.state, "empty");
  assertEquals(presentTag({ tagNumber: "6450" }, null), { balance: null, ending: "6450", state: "unknown", updatedAt: null });
});

Deno.test("update rules from Driver Admin: whole build numbers and three short lines, anything else is dropped", async () => {
  const { cleanAppUpdateRules } = await import("./platform_settings.ts");
  assertEquals(cleanAppUpdateRules(undefined), { minBuild: null, whatsNew: [], whatsNewBuild: null });
  assertEquals(cleanAppUpdateRules({ minBuild: "41", whatsNew: [" Gas card ", "", null, "b", "c", "d"], whatsNewBuild: 42 }), {
    minBuild: 41, whatsNew: ["Gas card", "b", "c"], whatsNewBuild: 42,
  });
  assertEquals(cleanAppUpdateRules({ minBuild: -1, whatsNewBuild: 4.5, whatsNew: "x" }), { minBuild: null, whatsNew: [], whatsNewBuild: null });
});

Deno.test("phones read the update rules of Roam Driver and Roam Fleet only", async () => {
  const { buildPlatformStatusPayload } = await import("./platform_settings.ts");
  const saved = { appUpdate: { minBuild: 12, whatsNew: ["Bank payments"], whatsNewBuild: 13 } };
  assertEquals(buildPlatformStatusPayload("fleet", saved).appUpdate, saved.appUpdate);
  assertEquals(buildPlatformStatusPayload("driver", saved).appUpdate, saved.appUpdate);
  assertEquals("appUpdate" in buildPlatformStatusPayload("rides", saved), false);
});
