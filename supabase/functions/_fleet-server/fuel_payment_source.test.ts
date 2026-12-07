import { assertEquals } from "jsr:@std/assert";
import * as edge from "./fuel_payment_source.ts";
import * as core from "../../../packages/fuel-core/src/fuelPaymentSource.ts";

const RAWS = [
  "Petty_Cash", "petty_cash", "Other", "Personal", "driver_cash", "Cash",
  "RideShare_Cash", "rideshare_cash", "Gas_Card", "company_card", "Fuel Card", "", null, undefined, "junk",
];

Deno.test("edge payment-source mirror matches fuel-core", () => {
  for (const raw of RAWS) {
    const r = raw as string | null | undefined;
    assertEquals(edge.normalizeFuelPaymentSourceEnum(r), core.normalizeFuelPaymentSourceEnum(r), `enum ${raw}`);
    assertEquals(edge.isCashStyleFuelPaymentSource(r), core.isCashStyleFuelPaymentSource(r), `cash ${raw}`);
    assertEquals(edge.isCompanyCashFuelPaymentSource(r), core.isCompanyCashFuelPaymentSource(r), `company ${raw}`);
  }
  for (const metadata of [undefined, {}, { companyPaidFrom: "owner" }, { companyPaidFrom: "x" }]) {
    assertEquals(edge.companyPaidFromOf({ metadata }), core.companyPaidFromOf({ metadata }));
  }
});

Deno.test("company paid is not driver cash on the edge", () => {
  assertEquals(edge.isCashStyleFuelPaymentSource("Petty_Cash"), false);
  assertEquals(edge.isCompanyCashFuelPaymentSource("Petty_Cash"), true);
});
