/**
 * Wallet route row mapping: lifetime rows are week-dated (week_start), period rows are
 * day-dated (range_summary `day`). A Monday-dated week row cannot answer a range such as
 * 21–29 Nov, so the period numbers must come from day rows.
 *
 * deno test --no-check supabase/functions/_fleet-server/ledger_indrive_wallet_routes.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import { summaryToWalletRows } from "./ledger_indrive_wallet_routes.ts";

const ORG = "11111111-2222-4333-8444-555555555555";
const DRIVER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function weekRow(overrides: Record<string, unknown> = {}) {
  return {
    organization_id: ORG,
    week_start: "2026-11-16",
    driver_id: DRIVER,
    product: "roam_driver",
    entry_type: "wallet_bonus",
    platform: "InDrive",
    direction: "inflow",
    sum_minor: 100000,
    abs_sum_minor: 100000,
    gross_minor: 100000,
    entry_count: 1,
    reconciled_count: 0,
    last_entry_at: "2026-11-22T12:00:00+00:00",
    ...overrides,
  };
}

function dayRow(overrides: Record<string, unknown> = {}) {
  return {
    organization_id: ORG,
    day: "2026-11-22",
    driver_id: DRIVER,
    product: "roam_driver",
    entry_type: "wallet_bonus",
    platform: "InDrive",
    direction: "inflow",
    sum_minor: 100000,
    abs_sum_minor: 100000,
    gross_minor: 100000,
    entry_count: 1,
    ...overrides,
  };
}

Deno.test("week rows are dated by week_start (lifetime rows)", () => {
  const rows = summaryToWalletRows([weekRow()], (r) => String(r.week_start).slice(0, 10));
  assertEquals(rows[0].date, "2026-11-16");
});

Deno.test("day rows are dated by their Jamaica day (period rows)", () => {
  const rows = summaryToWalletRows([dayRow()], (r) => String(r.day).slice(0, 10));
  assertEquals(rows[0].date, "2026-11-22");
});

Deno.test("summary row maps to the wallet-math shape", () => {
  const rows = summaryToWalletRows([dayRow()], (r) => String(r.day).slice(0, 10));
  assertEquals(rows[0], {
    eventType: "wallet_bonus",
    date: "2026-11-22",
    netAmount: 1000,
    grossAmount: 1000,
    driverId: DRIVER,
    platform: "InDrive",
    direction: "inflow",
    organizationId: ORG,
  });
});

Deno.test("gross falls back to sum when gross_minor is missing", () => {
  const rows = summaryToWalletRows(
    [dayRow({ gross_minor: null, sum_minor: 250 })],
    (r) => String(r.day).slice(0, 10),
  );
  assertEquals(rows[0].netAmount, 2.5);
  assertEquals(rows[0].grossAmount, 2.5);
});
