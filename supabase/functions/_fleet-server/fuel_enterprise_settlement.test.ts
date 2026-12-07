import { assertEquals } from "jsr:@std/assert";
import { planEnterpriseFuelMoves } from "./fuel_enterprise_settlement.ts";

const base = { id: "e1", amount: 2000, location: "Shell" };

Deno.test("company paid (petty cash) never credits the driver — share deduction only", () => {
  const moves = planEnterpriseFuelMoves(
    { ...base, type: "Fuel_Manual_Entry", paymentSource: "Petty_Cash" },
    600,
  );
  assertEquals(moves?.walletPayment, null);
  assertEquals(moves?.payoutDeduction?.category, "Fuel Deduction");
  assertEquals(moves?.payoutDeduction?.amount, -600);
});

Deno.test("company paid by the owner is the same as petty cash", () => {
  const moves = planEnterpriseFuelMoves(
    {
      ...base,
      type: "Fuel_Manual_Entry",
      paymentSource: "Petty_Cash",
      metadata: { paymentSource: "petty_cash", companyPaidFrom: "owner" },
    },
    0,
  );
  assertEquals(moves, { walletPayment: null, payoutDeduction: null });
});

Deno.test("driver cash is paid back in full, then the share is deducted", () => {
  const moves = planEnterpriseFuelMoves(
    { ...base, type: "Fuel_Manual_Entry", paymentSource: "Personal" },
    600,
  );
  assertEquals(moves?.walletPayment?.category, "Fuel Reimbursement");
  assertEquals(moves?.walletPayment?.amount, 2000);
  assertEquals(moves?.payoutDeduction?.amount, -600);
});

Deno.test("rideshare cash is paid back in full", () => {
  const moves = planEnterpriseFuelMoves(
    { ...base, type: "Fuel_Manual_Entry", paymentSource: "RideShare_Cash" },
    0,
  );
  assertEquals(moves?.walletPayment?.amount, 2000);
  assertEquals(moves?.payoutDeduction, null);
});

Deno.test("gas card: share deduction only; fees move nothing", () => {
  const card = planEnterpriseFuelMoves(
    { ...base, type: "Card_Transaction", paymentSource: "Gas_Card" },
    600,
  );
  assertEquals(card?.walletPayment, null);
  assertEquals(card?.payoutDeduction?.amount, -600);

  const fee = planEnterpriseFuelMoves(
    { ...base, type: "Card_Transaction", paymentSource: "Gas_Card", metadata: { jaaRowKind: "fee" } },
    600,
  );
  assertEquals(fee, null);
});
