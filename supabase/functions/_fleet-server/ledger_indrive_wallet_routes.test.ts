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

// ─── Database-backed balances (docs/indrive-wallet-revamp.md) ─────────────────────────
import {
  defaultCountingStart,
  driverAliasMap,
  fleetTotals,
  toDriverSummary,
  type WalletBalanceRow,
} from "./ledger_indrive_wallet_routes.ts";

function dbRow(overrides: Partial<WalletBalanceRow> = {}): WalletBalanceRow {
  return {
    driverId: "d1",
    check: null,
    since: { from: "2025-12-22", loads: 59200, bonuses: 1049, feesFromBalance: 61816.46, feesFromBonus: 0 },
    balance: -2616.46,
    bonusBalance: 1049,
    total: -1567.46,
    period: { loads: 4500, bonuses: 1049, feesFromBalance: 3199.28, feesFromBonus: 293.78 },
    ...overrides,
  };
}

Deno.test("toDriverSummary — total is the estimate; fees add both pots", () => {
  const s = toDriverSummary(dbRow());
  assertEquals(s.estimatedBalance, -1567.46);
  assertEquals(s.balance, -2616.46);
  assertEquals(s.bonusBalance, 1049);
  assertEquals(s.periodFees, 3493.06);
  assertEquals(s.periodFeesFromBonus, 293.78);
  assertEquals(s.lifetimeLoads, 59200);
  assertEquals(s.lifetimeInDriveFees, 61816.46);
  assertEquals(s.sinceFeesFromBalance, 61816.46);
  assertEquals(s.sinceFeesFromBonus, 0);
  assertEquals(s.countingFrom, "2025-12-22");
  assertEquals(s.lastCheck, null);
});

Deno.test("fleetTotals — counts short drivers by total, sums the period", () => {
  const t = fleetTotals([
    toDriverSummary(dbRow()),
    toDriverSummary(dbRow({ driverId: "d2", total: 500, period: { loads: 100, bonuses: 0, feesFromBalance: 10, feesFromBonus: 0 } })),
  ]);
  assertEquals(t.shortDriverCount, 1);
  assertEquals(t.periodLoads, 4600);
  assertEquals(t.periodFees, 3503.06);
  assertEquals(t.periodFeesFromBonus, 293.78);
});

Deno.test("driverAliasMap — Uber and InDrive ids point at the Roam id", () => {
  const m = driverAliasMap([{ id: "roam-1", uberDriverId: "uber-1", inDriveDriverId: "ind-1" }, { id: "" }]);
  assertEquals(m, { "roam-1": "roam-1", "uber-1": "roam-1", "ind-1": "roam-1" });
});

Deno.test("defaultCountingStart — a Monday 51 weeks before this week's Monday", () => {
  // Fri 11 Dec 2026 noon Jamaica → this Monday 7 Dec 2026 → minus 51 weeks = 15 Dec 2025.
  assertEquals(defaultCountingStart(new Date("2026-12-11T17:00:00Z")), "2025-12-15");
  // Sunday 13 Dec 2026 still belongs to the week of 7 Dec.
  assertEquals(defaultCountingStart(new Date("2026-12-13T20:00:00Z")), "2025-12-15");
});
