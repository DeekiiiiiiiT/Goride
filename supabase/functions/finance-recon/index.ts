/**
 * Nightly finance recon: period projection vs formula identity checks.
 * POST with X-Fleet-Cron-Secret.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { checkPeriodInvariants } from "../../../packages/finance-core/src/periodInvariants.ts";
import {
  checkMovedBalanceCarryDrifts,
  movedBalanceSourceInputFromPeriodRow,
  type MovedBalanceSourceInput,
} from "../../../packages/finance-core/src/movedBalanceCarryCheck.ts";
import { checkPeriodVsLedgerEvents } from "../../../packages/finance-core/src/periodLedgerRecon.ts";
import {
  checkCloseInvariants,
  type ClosePeriodRow,
} from "../../../packages/finance-core/src/closeInvariants.ts";
import { tollStatementForClose } from "../../../packages/finance-core/src/closeInvariantInput.ts";
import type { WeekStatement } from "../../../packages/finance-core/src/weekStatement.ts";
import { shouldCompareWeekToLiveTrips } from "../../../packages/finance-core/src/closedWeekLiveCompare.ts";
import { classifyStatementControl } from "../../../packages/finance-core/src/statementControl.ts";
import { serviceKey } from "../_shared/serviceKey.ts";
import { readActiveEvents, readPeriods, type ReconEvent } from "../_shared/financeReconReads.ts";
import { fuelEventsMissingAccounts } from "../_fleet-server/fuel_event_accounts.ts";
import { reportInBackground, reportServerError, withErrorReports } from "../_shared/reportServerError.ts";

/** One week of one driver, as finance-recon reads it. */
type PeriodRow = Record<string, unknown> & {
  id: string;
  driver_id: string;
  period_anchor: string;
  organization_id?: string;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-fleet-cron-secret, x-rides-cron-secret",
};

function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

type DriftRow = {
  runId: string;
  driverId?: string;
  week?: string;
  kind: string;
  field?: string;
  persisted: number;
  expected: number;
  severity?: "warning" | "critical";
};

/** One check could not run. The others go on, but it is never silent. */
function checkSkipped(check: string, e: unknown): void {
  const msg = errMsg(e);
  console.warn(`[finance-recon] ${check} skipped:`, msg);
  reportInBackground(new Error(`${check} could not run: ${msg}`), { where: "finance-recon" });
}

async function postReconWebhook(
  runId: string,
  drifts: DriftRow[],
  summary: string,
): Promise<void> {
  const webhook = Deno.env.get("FINANCE_RECON_WEBHOOK_URL");
  if (!webhook) return;

  const payload = {
    text: summary,
    runId,
    driftCount: drifts.length,
    drifts: drifts.slice(0, 10).map((d) => ({
      kind: d.kind,
      driverId: d.driverId,
      week: d.week,
      field: d.field ?? d.kind,
      persisted: d.persisted,
      expected: d.expected,
    })),
    runbook: "docs/runbooks/settlement-ops.md#incident-decision-tree",
  };

  if (Deno.env.get("FINANCE_RECON_WEBHOOK_DRY_RUN") === "true") {
    console.log("[finance-recon] webhook dry-run:", JSON.stringify(payload));
    return;
  }

  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (whErr) {
    console.error("[finance-recon] webhook failed:", whErr);
  }
}

Deno.serve(withErrorReports("finance-recon", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const denied = requireInternalSecret(req, {
    envKeys: ["FLEET_CRON_SECRET", "RIDES_CRON_SECRET"],
    headerNames: ["X-Fleet-Cron-Secret", "X-Rides-Cron-Secret"],
  });
  if (denied) {
    const body = await denied.text();
    return new Response(body, {
      status: denied.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const runId = crypto.randomUUID();

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    serviceKey(),
  );

  const weekFrom = new Date();
  weekFrom.setUTCDate(weekFrom.getUTCDate() - 56);
  const fromYmd = weekFrom.toISOString().slice(0, 10);
  const toYmd = new Date().toISOString().slice(0, 10);

  try {
    const rows = await readPeriods<PeriodRow>(
      supabase,
      "driver_id, period_anchor, projected_at, status, closed_at, cash_collected, cash_returned, cash_written_off, cash_still_held, settlement_amount, settlement_paid, organization_id, payout_net, driver_share, fleet_share, fuel_deduction, fuel_fleet_share, fuel_driver_spend, fuel_gas_card_spend, toll_cash_spend, toll_tag_spend, toll_spend, toll_charged_to_driver, toll_reimbursed, earnings_gross, tips_paid_to_driver, settlement_amount_minor, payout_net_minor, cash_still_held_minor, metadata",
      fromYmd,
    );

    const sourcesByLanding = new Map<string, MovedBalanceSourceInput[]>();
    for (const row of rows) {
      const src = movedBalanceSourceInputFromPeriodRow(row);
      if (!src?.balanceMovedTo) continue;
      const key = `${row.driver_id}|${String(src.balanceMovedTo).slice(0, 10)}`;
      const list = sourcesByLanding.get(key) || [];
      list.push(src);
      sourcesByLanding.set(key, list);
    }

    // Reversals and reversed events are already left out, and each event carries its ledger entry's accounts.
    const eventRows = await readActiveEvents(supabase, rows.map((p) => String(p.driver_id || "")), fromYmd, toYmd);

    const eventsByPeriod = new Map<string, Array<{ event_type: string; amount_minor: number }>>();
    const activeFuelEventsByPeriod = new Map<string, ReconEvent[]>();
    for (const ev of eventRows) {
      const key = `${ev.driver_id}|${String(ev.period_anchor).slice(0, 10)}`;
      const list = eventsByPeriod.get(key) || [];
      list.push({
        event_type: String(ev.event_type || ""),
        amount_minor: Number(ev.amount_minor) || 0,
      });
      eventsByPeriod.set(key, list);
      const et = String(ev.event_type || "");
      if (et.startsWith("fuel_")) {
        const fuelList = activeFuelEventsByPeriod.get(key) || [];
        fuelList.push(ev);
        activeFuelEventsByPeriod.set(key, fuelList);
      }
    }

    const drifts: DriftRow[] = [];
    let nullOrg = 0;
    for (const p of rows) {
      if (!p.organization_id) nullOrg++;
      for (const d of checkPeriodInvariants(p)) {
        drifts.push({
          runId,
          driverId: d.driverId ?? String(p.driver_id),
          week: d.week ?? String(p.period_anchor).slice(0, 10),
          kind: d.kind,
          field: d.kind,
          persisted: d.persisted,
          expected: d.expected,
          severity: d.kind.includes("minor") ? "critical" : "warning",
        });
      }
      const landingKey = `${p.driver_id}|${String(p.period_anchor).slice(0, 10)}`;
      const movedSources = sourcesByLanding.get(landingKey);
      if (movedSources?.length) {
        for (const d of checkMovedBalanceCarryDrifts(p, movedSources)) {
          drifts.push({
            runId,
            driverId: d.driverId ?? String(p.driver_id),
            week: d.week ?? String(p.period_anchor).slice(0, 10),
            kind: d.kind,
            field: d.kind,
            persisted: d.persisted,
            expected: d.expected,
            severity: "critical",
          });
        }
      }
      const evKey = `${p.driver_id}|${String(p.period_anchor).slice(0, 10)}`;
      for (const d of checkPeriodVsLedgerEvents(p, eventsByPeriod.get(evKey) || [])) {
        drifts.push({
          runId,
          driverId: d.driverId ?? String(p.driver_id),
          week: d.week ?? String(p.period_anchor).slice(0, 10),
          kind: d.kind,
          field: d.kind,
          persisted: d.persisted,
          expected: d.expected,
          severity: "warning",
        });
      }

      // H-7: nightly close-invariant safety net (close remains the enforcement point).
      try {
        const week = String(p.period_anchor).slice(0, 10);
        const orgId = p.organization_id ? String(p.organization_id) : null;
        if (orgId) {
          const { data: stmts } = await supabase
            .from("week_statements")
            .select("kind, status, amounts_minor, version")
            .eq("organization_id", orgId)
            .eq("driver_id", p.driver_id)
            .eq("week_key", week)
            .in("status", ["closed", "draft"])
            .order("version", { ascending: false });
          const byKind = new Map<string, { amounts_minor?: Record<string, number>; status?: string }>();
          for (const s of stmts || []) {
            const k = String(s.kind);
            if (!byKind.has(k)) byKind.set(k, s as { amounts_minor?: Record<string, number>; status?: string });
          }
          const fuel = byKind.get("fuel");
          const toll = byKind.get("toll");
          const earnings = byKind.get("earnings");
          const weekClosed = p.closed_at != null || String(p.status || "") === "closed";
          if (!fuel || !toll || !earnings) {
            // A week still open has not been given all its statements yet.
            if (weekClosed) drifts.push({
              runId,
              driverId: String(p.driver_id),
              week,
              kind: "CLOSE_STATEMENT_MISSING",
              field: "week_statements",
              persisted: [fuel, toll, earnings].filter(Boolean).length,
              expected: 3,
              severity: "warning",
            });
          } else {
            const fuelAmt = fuel.amounts_minor || {};
            const tollAmt = toll.amounts_minor || {};
            const earnAmt = earnings.amounts_minor || {};
            for (const b of checkCloseInvariants({
              period: p as ClosePeriodRow,
              fuelStatement: {
                driverShare: (Number(fuelAmt.driverShare) || 0) / 100,
                companyShare: (Number(fuelAmt.companyShare) || 0) / 100,
                status: String((fuel as { status?: string }).status || 'closed') as
                  | 'draft'
                  | 'closed'
                  | 'restated',
              },
              // With the disputed and carried-in tolls: without them every week that has one looks unbalanced.
              tollStatement: tollStatementForClose({
                amountsMinor: tollAmt,
                status: String(toll.status || "closed"),
              } as unknown as WeekStatement),
              earningsStatement: {
                passengerCash: (Number(earnAmt.passengerCash) || 0) / 100,
                status: String((earnings as { status?: string }).status || 'closed') as
                  | 'draft'
                  | 'closed'
                  | 'restated',
              },
              cashSourceMismatch: Number(
                (p.metadata as { financeCore?: { cashSourceMismatch?: number } } | null)
                  ?.financeCore?.cashSourceMismatch,
              ) || 0,
            })) {
              // Money still to pay or collect stops a week from closing. On an open week it is not a mistake.
              if (!weekClosed && (b.code === "SETTLEMENT_DRIVER_OWES" || b.code === "SETTLEMENT_FLEET_OWES")) continue;
              drifts.push({
                runId,
                driverId: b.driverId ?? String(p.driver_id),
                week: b.week ?? week,
                kind: b.code,
                field: b.code,
                persisted: b.persisted,
                expected: b.expected,
                severity: b.severity === "block" ? "critical" : "warning",
              });
            }
          }

          // Closed weeks stay as they were sealed. Only an open week is
          // compared to today's trips, so old frozen weeks are not drift.
          if (
            shouldCompareWeekToLiveTrips({
              status: p.status != null ? String(p.status) : null,
              closed_at: p.closed_at != null ? String(p.closed_at) : null,
              metadata:
                p.metadata && typeof p.metadata === "object"
                  ? (p.metadata as Record<string, unknown>)
                  : null,
            })
          ) {
          // Pass 5: statement ↔ fresh engine compare (durable drift).
          try {
            const { mapRowToWeekStatement } = await import(
              "../../../packages/finance-core/src/weekStatement.ts"
            );
            const { compareDriverWeekStatementsToEngines } = await import(
              "../_fleet-server/statement_engine_probe.ts"
            );
            const { upsertFinanceReconDrifts } = await import(
              "../_fleet-server/finance_recon_drift.ts"
            );
            const statementRows = (stmts || []).map((row) =>
              mapRowToWeekStatement({
                ...row,
                organization_id: orgId,
                driver_id: p.driver_id,
                week_key: week,
              }),
            );
            // Keep highest version per kind only.
            const latestByKind = new Map<string, ReturnType<typeof mapRowToWeekStatement>>();
            for (const s of statementRows) {
              if (!latestByKind.has(s.kind)) latestByKind.set(s.kind, s);
            }
            const engineDrifts = await compareDriverWeekStatementsToEngines({
              organizationId: orgId,
              driverId: String(p.driver_id),
              weekKey: week,
              statements: [...latestByKind.values()],
            });
            await upsertFinanceReconDrifts({
              organizationId: orgId,
              driverId: String(p.driver_id),
              weekKey: week,
              source: "nightly",
              drifts: engineDrifts,
            });
            for (const d of engineDrifts) {
              drifts.push({
                runId,
                driverId: String(p.driver_id),
                week,
                kind: `${d.kind.toUpperCase()}_ENGINE_DRIFT`,
                field: d.field,
                persisted: d.statementMinor / 100,
                expected: d.engineMinor / 100,
                severity: "critical",
              });
            }
          } catch (engErr) {
            checkSkipped("statement against live trips", engErr);
          }
          }

          // M-2: active fuel_* events must carry debit/credit account keys (trial-balance hygiene).
          const fuelEv = activeFuelEventsByPeriod.get(`${p.driver_id}|${week}`) || [];
          // The same rule as closing a week: an event of 0 moves no money and has no ledger entry.
          const missingAccounts = fuelEventsMissingAccounts(fuelEv);
          if (missingAccounts.length > 0) {
            drifts.push({
              runId,
              driverId: String(p.driver_id),
              week,
              kind: "FUEL_EVENT_MISSING_ACCOUNTS",
              field: "debit_account_key|credit_account_key",
              persisted: missingAccounts.length,
              expected: 0,
              severity: "critical",
            });
          } else if (fuelEv.length > 0) {
            // Trial balance: each keyed event posts +amt debit / −amt credit → Σ accounts = 0.
            const byAcct = new Map<string, number>();
            for (const ev of fuelEv) {
              const amt = Number(ev.amount_minor) || 0;
              if (amt === 0) continue;
              const d = String(ev.debit_account_key);
              const c = String(ev.credit_account_key);
              byAcct.set(d, (byAcct.get(d) || 0) + amt);
              byAcct.set(c, (byAcct.get(c) || 0) - amt);
            }
            let accountSum = 0;
            for (const v of byAcct.values()) accountSum += v;
            if (Math.abs(accountSum) > 0) {
              drifts.push({
                runId,
                driverId: String(p.driver_id),
                week,
                kind: "STATEMENT_ACCOUNTS_UNBALANCED",
                field: "fuel_event_accounts",
                persisted: accountSum / 100,
                expected: 0,
                severity: "critical",
              });
            }
          }
        }
      } catch (closeErr) {
        checkSkipped("close checks", closeErr);
      }
    }

    // Phase 3: locked fuel weeks — snapshot vs statement vs ledger (non-fatal).
    try {
      const { upsertLockedFuelWeekStatementLedgerDrifts } = await import(
        "../_fleet-server/fuel_nightly_statement_ledger.ts"
      );
      const fuelRecon = await upsertLockedFuelWeekStatementLedgerDrifts({
        fromYmd,
        activeFuelEventsByPeriod,
      });
      if (fuelRecon.driversChecked > 0) {
        console.log(
          "[finance-recon] fuel locked-week recon",
          JSON.stringify(fuelRecon),
        );
      }
    } catch (fuelReconErr) {
      checkSkipped("locked fuel weeks", fuelReconErr);
    }

    // Delivery remittance Layer A′ alerts — non-fatal if views missing.
    try {
      const delivery = supabase.schema("delivery");
      // V-1: legacy drift is audit-only post-cutover (always noisy) — not alerted.
      const [driftV, missingV, trialV, stalePendingV] = await Promise.all([
        delivery.from("v_remittance_drift").select("courier_id").limit(50),
        delivery.from("v_remittance_missing_collections").select("order_id").limit(50),
        delivery.from("v_remittance_trial_balance_breaks").select("id").limit(50),
        delivery.from("v_remittance_stale_pending").select("id, reference, courier_id").limit(50),
      ]);
      for (const row of driftV.data ?? []) {
        drifts.push({
          runId,
          driverId: String((row as { courier_id: string }).courier_id),
          week: fromYmd,
          kind: "REMITTANCE_LEDGER_DRIFT",
          field: "courier_remittance",
          persisted: 1,
          expected: 0,
          severity: "critical",
        });
      }
      for (const row of missingV.data ?? []) {
        drifts.push({
          runId,
          driverId: String((row as { order_id: string }).order_id),
          week: fromYmd,
          kind: "REMITTANCE_MISSING_COLLECTION",
          field: "order_id",
          persisted: 1,
          expected: 0,
          severity: "warning",
        });
      }
      for (const row of trialV.data ?? []) {
        drifts.push({
          runId,
          driverId: String((row as { id: string }).id),
          week: fromYmd,
          kind: "REMITTANCE_TRIAL_BREAK",
          field: "event_id",
          persisted: 1,
          expected: 0,
          severity: "critical",
        });
      }
      for (const row of stalePendingV.data ?? []) {
        drifts.push({
          runId,
          driverId: String((row as { courier_id: string }).courier_id),
          week: fromYmd,
          kind: "REMITTANCE_STALE_PENDING",
          field: String((row as { reference?: string }).reference ?? "pending"),
          persisted: 1,
          expected: 0,
          severity: "critical",
        });
      }
    } catch (remitErr) {
      checkSkipped("remittance", remitErr);
    }

    // Statement control: fare vs trip facts, toll line vs trip refunds, one cash source.
    // Known audit weeks stay historical. Only unexplained differences become drifts.
    try {
      const orgIds = [...new Set(rows.map((p) => String(p.organization_id || "")).filter(Boolean))];
      const weeks: string[] = [];
      const cursor = new Date(`${fromYmd}T00:00:00Z`);
      while (cursor.getUTCDay() !== 1) cursor.setUTCDate(cursor.getUTCDate() + 1);
      const end = new Date(`${toYmd}T00:00:00Z`);
      while (cursor <= end) {
        weeks.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 7);
      }
      // The database adds up the ledger per week, platform and driver, so no page limit can cut a week short.
      type Bucket = { orgId: string; week: string; platform: string; driverId: string; earned: number; toll: number; cash: number; tripCash: number; bothCashSources: boolean };
      const buckets = new Map<string, Bucket>();
      for (const orgId of orgIds) {
        const { data: sums, error: sumsErr } = await supabase.rpc("finance_recon_statement_buckets", {
          p_org: orgId,
          p_from: fromYmd,
          p_to: toYmd,
        });
        if (sumsErr) throw sumsErr;
        for (const b of (sums ?? []) as Bucket[]) buckets.set(`${orgId}|${b.week}|${b.platform}|${b.driverId}`, { ...b, orgId });
      }
      {
        let unexplained = 0;
        for (const orgId of orgIds) {
          for (const week of weeks) {
            const sunday = new Date(`${week}T00:00:00Z`);
            sunday.setUTCDate(sunday.getUTCDate() + 6);
            const { data: rollup, error: rollupErr } = await supabase.rpc("statement_week_rollup", {
              p_org: orgId,
              p_from: week,
              p_to: sunday.toISOString().slice(0, 10),
            });
            if (rollupErr) throw rollupErr;
            const facts = Array.isArray(rollup) ? rollup : [];
            // Tolls per platform for the whole company: a statement line can carry the driver's sign-in ID while
            // trips carry the driver ID, so the same person would look like two.
            for (const platform of new Set((facts as Array<Record<string, unknown>>).map((f) => String(f.platform || "")))) {
              const booked = [...buckets.values()].filter((b) => b.orgId === orgId && b.week === week && b.platform === platform);
              if (!booked.length) continue;
              const statementToll = booked.reduce((sum, b) => sum + Number(b.toll || 0), 0);
              const tripToll = (facts as Array<Record<string, unknown>>)
                .filter((f) => String(f.platform || "") === platform)
                .reduce((sum, f) => sum + Number(f.tollRefundTrips || 0), 0);
              if (classifyStatementControl({ week, kind: "toll", difference: statementToll - tripToll }) !== "unexplained") continue;
              unexplained += 1;
              drifts.push({
                runId,
                driverId: "",
                week,
                kind: "STATEMENT_TOLL_DRIFT",
                field: platform,
                persisted: Math.round(statementToll * 100) / 100,
                expected: Math.round(tripToll * 100) / 100,
                severity: "warning",
              });
            }
            for (const fact of facts as Array<Record<string, unknown>>) {
              const driver = String(fact.driverId || "");
              const platform = String(fact.platform || "");
              const key = `${orgId}|${week}|${platform}|${driver}`;
              const b = buckets.get(key);
              if (!b) continue;
              const fareClass = classifyStatementControl({
                week,
                kind: "fare",
                difference: b.earned - Number(fact.totalEarnings || 0),
              });
              if (fareClass === "unexplained") {
                unexplained += 1;
                drifts.push({
                  runId,
                  driverId: driver,
                  week,
                  kind: "STATEMENT_FARE_DRIFT",
                  field: platform,
                  persisted: Math.round(b.earned * 100) / 100,
                  expected: Math.round(Number(fact.totalEarnings || 0) * 100) / 100,
                  severity: "warning",
                });
              }
              if (b.bothCashSources) {
                const cashClass = classifyStatementControl({
                  week,
                  kind: "cash",
                  difference: b.cash - b.tripCash,
                });
                if (cashClass === "unexplained") {
                  unexplained += 1;
                  drifts.push({
                    runId,
                    driverId: driver,
                    week,
                    kind: "STATEMENT_CASH_DUAL_SOURCE",
                    field: platform,
                    persisted: Math.round(b.cash * 100) / 100,
                    expected: Math.round(b.tripCash * 100) / 100,
                    severity: "warning",
                  });
                }
              }
            }
          }
        }
        console.log(`[finance-recon] statement control unexplained=${unexplained}`);
      }
    } catch (statementErr) {
      checkSkipped("statement control", statementErr);
    }

    // Phase 2: week_totals vs live ledger.entries drift (ledger.recon_check).
    try {
      const orgIds = [
        ...new Set(
          rows
            .map((r: { organization_id?: string }) => String(r.organization_id || "").trim())
            .filter(Boolean),
        ),
      ];
      for (const orgId of orgIds.slice(0, 20)) {
        const { data: driftRows, error: rcErr } = await supabase.rpc("ledger_recon_check", {
          p_org: orgId,
        });
        if (rcErr) {
          checkSkipped("ledger week totals", rcErr);
          break;
        }
        const n = Array.isArray(driftRows) ? driftRows.length : 0;
        if (n > 0) {
          drifts.push({
            runId,
            driverId: "",
            week: fromYmd,
            kind: "LEDGER_WEEK_TOTALS_DRIFT",
            field: orgId,
            persisted: n,
            expected: 0,
            severity: "critical",
          });
          console.error(`[finance-recon] ledger_recon_check org=${orgId} driftRows=${n}`);
        }
      }
    } catch (rcCatch) {
      checkSkipped("ledger week totals", rcCatch);
    }

    const ok = drifts.length === 0;
    if (!ok) {
      const summary = `[finance-recon] runId=${runId} ${drifts.length} drift(s), nullOrg=${nullOrg}`;
      console.error(summary, drifts.slice(0, 5));
      await postReconWebhook(runId, drifts, summary);
    }

    // L-12: alert when daily temp IO exceeds 500MB (public wrapper over private.io_daily_temp_bytes).
    try {
      const { data: dailyTemp, error: ioErr } = await supabase.rpc("io_daily_temp_bytes");
      if (ioErr) {
        console.warn("[finance-recon] io_daily_temp_bytes unavailable:", ioErr.message);
      } else {
        const bytes = Number(dailyTemp) || 0;
        const limit = 500 * 1024 * 1024;
        if (bytes > limit) {
          console.error(
            `[finance-recon] ALERT daily temp IO ${bytes} bytes (>${limit}). Investigate private.io_snapshots.`,
          );
        }
      }
    } catch (ioCatch) {
      console.warn("[finance-recon] io_daily_temp_bytes check skipped:", errMsg(ioCatch));
    }

    const { error: persistErr } = await supabase.from("finance_recon_runs").insert({
      week_from: fromYmd,
      week_to: toYmd,
      period_count: rows.length,
      drift_count: drifts.length,
      null_org_count: nullOrg,
      ok,
      details: drifts.slice(0, 100),
    });
    if (persistErr) throw persistErr;

    return new Response(
      JSON.stringify({
        success: true,
        runId,
        ok,
        periodCount: rows.length,
        driftCount: drifts.length,
        nullOrgCount: nullOrg,
        sample: drifts.slice(0, 20),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    const msg = errMsg(e);
    console.error("[finance-recon] failed:", msg);
    await reportServerError(new Error(msg), { where: "finance-recon", status: 500 });
    // A night that crashed is on record too, so it can't look like a night that never ran.
    await supabase.from("finance_recon_runs").insert({
      week_from: fromYmd,
      week_to: toYmd,
      period_count: 0,
      drift_count: 0,
      null_org_count: 0,
      ok: false,
      details: [{ runId, kind: "RUN_FAILED", message: msg.slice(0, 500) }],
    });
    return new Response(JSON.stringify({ error: msg, runId }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json", "X-Error-Reported": "1" },
    });
  }
}));
