import { assertEquals } from "jsr:@std/assert";
import {
  correctionMovesMoney,
  TYPED_GAS_CARD_REFUSAL,
  typedGasCardRefusal,
} from "./fuel_typed_gas_card_gate.ts";

const fleet = { loggedFrom: "fleet" };

Deno.test("new Fleet-typed gas card fill is refused", () => {
  const next = { type: "Fuel_Manual_Entry", paymentSource: "Gas_Card", metadata: fleet };
  assertEquals(typedGasCardRefusal(next, null), TYPED_GAS_CARD_REFUSAL);
});

Deno.test("Fleet gas card odometer-only anchor is refused too", () => {
  const next = { type: "Manual_Entry", paymentSource: "Gas_Card", metadata: fleet };
  assertEquals(typedGasCardRefusal(next, null), TYPED_GAS_CARD_REFUSAL);
});

Deno.test("editing a cash fill into gas card is refused (15 Dec case)", () => {
  const next = { type: "Fuel_Manual_Entry", paymentSource: "Gas_Card", metadata: fleet };
  const existing = { type: "Fuel_Manual_Entry", paymentSource: "RideShare_Cash" };
  assertEquals(typedGasCardRefusal(next, existing), TYPED_GAS_CARD_REFUSAL);
});

Deno.test("an older typed gas card fill can still be saved as it is", () => {
  const next = { type: "Fuel_Manual_Entry", paymentSource: "Gas_Card", metadata: fleet };
  const existing = { type: "Fuel_Manual_Entry", paymentSource: "Gas_Card" };
  assertEquals(typedGasCardRefusal(next, existing), null);
});

Deno.test("statement rows, split card legs, driver app and cash are allowed", () => {
  assertEquals(
    typedGasCardRefusal({ type: "Card_Transaction", paymentSource: "Gas_Card", metadata: { loggedFrom: "statement" } }, null),
    null,
  );
  assertEquals(
    typedGasCardRefusal({ type: "Manual_Entry", paymentSource: "Gas_Card", metadata: { loggedFrom: "fleet", splitRole: "card" } }, null),
    null,
  );
  assertEquals(
    typedGasCardRefusal({ type: "Manual_Entry", paymentSource: "Gas_Card", metadata: { loggedFrom: "driver_app" } }, null),
    null,
  );
  assertEquals(
    typedGasCardRefusal({ type: "Fuel_Manual_Entry", paymentSource: "RideShare_Cash", metadata: fleet }, null),
    null,
  );
});

Deno.test("money changes rebook; odometer-only changes do not", () => {
  assertEquals(correctionMovesMoney({ paymentSource: { from: "Gas_Card", to: "RideShare_Cash" } }), true);
  assertEquals(correctionMovesMoney({ amount: { from: 1, to: 2 } }), true);
  assertEquals(correctionMovesMoney({ odometer: { from: 1, to: 2 } }), false);
  assertEquals(correctionMovesMoney(null), false);
});
