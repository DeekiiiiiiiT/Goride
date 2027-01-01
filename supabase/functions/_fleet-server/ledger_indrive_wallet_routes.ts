/**
 * InDrive wallet ledger routes (docs/indrive-wallet-revamp.md).
 *
 * The database works out every number (public.svc_indrive_wallet_balances):
 *   main balance  = last balance check + top-ups − fees taken from the balance
 *   bonus balance = last balance check + bonuses − fees InDrive took from the bonus
 * A driver with no balance check counts from 52 weeks back (the old window).
 * Never sums raw ledger rows here — the old version read week rows org-wide and was cut at
 * 1,000 rows, which dropped top-ups (made-up example: −4,105.36 shown instead of −1,305.36).
 *
 * Balance checks: what the driver's InDrive app showed at the end of a day. From then on the
 * wallet counts forward from that check only.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { filterByOrgSafe, getOrgId } from "./org_scope.ts";
import { fromKvStore } from "./fleet_sql_bridge.ts";
import { getServiceClient } from "./service_client.ts";
import { isIndriveWalletShort } from "../../../packages/finance-core/src/indriveWalletMetrics.ts";

const PREFIX = "/make-server-37f42386";
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Minimal shape shared by week_summary and range_summary rows. */
type LedgerSummaryRow = {
  organization_id: string;
  entry_type: string;
  sum_minor: number;
  gross_minor: number | null;
  driver_id: string | null;
  platform: string | null;
  direction: string;
};

/**
 * Expand a ledger summary row into the synthetic canonical row the shared wallet math reads.
 * Kept for other readers and tests; the wallet routes below no longer use it.
 */
export function summaryToWalletRows<T extends LedgerSummaryRow>(
  rows: T[],
  dateOf: (row: T) => string,
): Record<string, unknown>[] {
  return rows.map((r) => ({
    eventType: r.entry_type,
    date: dateOf(r),
    netAmount: Number(r.sum_minor) / 100,
    grossAmount: Number(r.gross_minor || r.sum_minor) / 100,
    driverId: r.driver_id,
    platform: r.platform,
    direction: r.direction,
    organizationId: r.organization_id,
  }));
}

/** One driver as the database returns it. */
export type WalletBalanceRow = {
  driverId: string;
  check: {
    id: string;
    day: string;
    balance: number;
    bonusBalance: number;
    note: string | null;
    createdAt: string;
  } | null;
  since: {
    from: string;
    loads: number;
    bonuses: number;
    feesFromBalance: number;
    feesFromBonus: number;
  };
  balance: number;
  bonusBalance: number;
  total: number;
  period: {
    loads: number;
    bonuses: number;
    feesFromBalance: number;
    feesFromBonus: number;
  };
};

/** The row the screens read (old names kept so Business Finance keeps working). */
export type WalletDriverSummary = {
  driverId: string;
  periodLoads: number;
  periodBonuses: number;
  /** All InDrive fees in the period: from the balance plus from the bonus. */
  periodFees: number;
  periodFeesFromBalance: number;
  periodFeesFromBonus: number;
  lifetimeLoads: number;
  lifetimeBonuses: number;
  lifetimeInDriveFees: number;
  /** Since the last check (or the counting start): fees from the main balance / paid by the bonus. */
  sinceFeesFromBalance: number;
  sinceFeesFromBonus: number;
  /** Main balance + bonus balance. Negative = needs a top-up. */
  estimatedBalance: number;
  balance: number;
  bonusBalance: number;
  /** Day the numbers start from (day after the last balance check, or 52 weeks back). */
  countingFrom: string;
  lastCheck: WalletBalanceRow["check"];
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function toDriverSummary(row: WalletBalanceRow): WalletDriverSummary {
  const fb = n(row.period?.feesFromBalance);
  const fbo = n(row.period?.feesFromBonus);
  return {
    driverId: String(row.driverId),
    periodLoads: n(row.period?.loads),
    periodBonuses: n(row.period?.bonuses),
    periodFees: r2(fb + fbo),
    periodFeesFromBalance: fb,
    periodFeesFromBonus: fbo,
    lifetimeLoads: n(row.since?.loads),
    lifetimeBonuses: n(row.since?.bonuses),
    lifetimeInDriveFees: r2(n(row.since?.feesFromBalance) + n(row.since?.feesFromBonus)),
    sinceFeesFromBalance: n(row.since?.feesFromBalance),
    sinceFeesFromBonus: n(row.since?.feesFromBonus),
    estimatedBalance: n(row.total),
    balance: n(row.balance),
    bonusBalance: n(row.bonusBalance),
    countingFrom: String(row.since?.from ?? ""),
    lastCheck: row.check ?? null,
  };
}

export function fleetTotals(rows: WalletDriverSummary[]) {
  let periodLoads = 0;
  let periodBonuses = 0;
  let periodFees = 0;
  let periodFeesFromBonus = 0;
  let shortDriverCount = 0;
  for (const d of rows) {
    periodLoads += d.periodLoads;
    periodBonuses += d.periodBonuses;
    periodFees += d.periodFees;
    periodFeesFromBonus += d.periodFeesFromBonus;
    if (isIndriveWalletShort(d.estimatedBalance)) shortDriverCount++;
  }
  return {
    periodLoads: r2(periodLoads),
    periodBonuses: r2(periodBonuses),
    periodFees: r2(periodFees),
    periodFeesFromBonus: r2(periodFeesFromBonus),
    shortDriverCount,
  };
}

/** Every id a driver's ledger rows may carry → that driver's Roam id. */
export function driverAliasMap(
  drivers: ReadonlyArray<{ id: string; uberDriverId?: string | null; inDriveDriverId?: string | null }>,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const d of drivers) {
    const primary = String(d.id || "").trim();
    if (!primary) continue;
    for (const raw of [primary, d.uberDriverId, d.inDriveDriverId]) {
      const id = String(raw || "").trim();
      if (id && !(id in map)) map[id] = primary;
    }
  }
  return map;
}

/** Monday 51 weeks before this week's Monday (Jamaica) — where a driver with no check starts. */
export function defaultCountingStart(today: Date = new Date()): string {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Jamaica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(today);
  const d = new Date(`${ymd}T12:00:00Z`);
  const dow = d.getUTCDay(); // 0 = Sunday
  d.setUTCDate(d.getUTCDate() - ((dow + 6) % 7) - 7 * 51);
  return d.toISOString().slice(0, 10);
}

async function walletBalances(
  orgId: string,
  map: Record<string, string>,
  startDate: string,
  endDate: string,
): Promise<WalletBalanceRow[]> {
  if (Object.keys(map).length === 0) return [];
  const { data, error } = await getServiceClient().rpc("svc_indrive_wallet_balances", {
    p_org: orgId,
    p_driver_map: map,
    p_from: startDate,
    p_to: endDate,
    p_default_start: defaultCountingStart(),
  });
  if (error) throw new Error(`svc_indrive_wallet_balances failed: ${error.message}`);
  const rows = (data as { drivers?: unknown })?.drivers;
  return Array.isArray(rows) ? (rows as WalletBalanceRow[]) : [];
}

function actorOf(c: Context): string {
  const u = c.get("rbacUser") as RbacUser | undefined;
  return String(u?.userId || "unknown");
}

function badRange(startDate?: string, endDate?: string): boolean {
  return !startDate || !endDate || !YMD.test(startDate) || !YMD.test(endDate) || startDate > endDate;
}

export function registerLedgerIndriveWalletRoutes(app: Hono) {
  // ─── GET /ledger/driver-indrive-wallet — one driver ──────────────────────────────────
  // Query: driverId, startDate, endDate (YYYY-MM-DD).
  app.get(
    `${PREFIX}/ledger/driver-indrive-wallet`,
    requireAuth(),
    requirePermission("transactions.view"),
    async (c) => {
      const t0 = Date.now();
      try {
        const driverId = c.req.query("driverId");
        const startDate = c.req.query("startDate");
        const endDate = c.req.query("endDate");
        if (!driverId || badRange(startDate, endDate)) {
          return c.json({ error: "Missing required params: driverId, startDate, endDate" }, 400);
        }
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);

        let record: { uberDriverId?: string | null; inDriveDriverId?: string | null } | null = null;
        try {
          record = await kv.get(`driver:${driverId}`);
        } catch (lookupErr) {
          console.warn(`[IndriveWallet] Could not look up driver ${driverId}:`, lookupErr);
        }
        const map = driverAliasMap([{
          id: driverId,
          uberDriverId: record?.uberDriverId ?? null,
          inDriveDriverId: record?.inDriveDriverId ?? null,
        }]);
        const rows = await walletBalances(orgId, map, startDate!, endDate!);
        const s = rows[0] ? toDriverSummary(rows[0]) : null;
        const data = {
          periodLoads: s?.periodLoads ?? 0,
          periodBonuses: s?.periodBonuses ?? 0,
          periodFees: s?.periodFees ?? 0,
          periodFeesFromBonus: s?.periodFeesFromBonus ?? 0,
          lifetimeLoads: s?.lifetimeLoads ?? 0,
          lifetimeBonuses: s?.lifetimeBonuses ?? 0,
          estimatedBalance: s?.estimatedBalance ?? 0,
          balance: s?.balance ?? 0,
          bonusBalance: s?.bonusBalance ?? 0,
          countingFrom: s?.countingFrom ?? "",
          lastCheck: s?.lastCheck ?? null,
        };
        console.log(
          `[IndriveWallet] driverId=${driverId} range=${startDate}..${endDate} total=${data.estimatedBalance} balance=${data.balance} bonus=${data.bonusBalance} ${Date.now() - t0}ms`,
        );
        return c.json({ success: true, meta: { source: "svc_indrive_wallet_balances", durationMs: Date.now() - t0 }, data });
      } catch (e: any) {
        console.error("[IndriveWallet] Error:", e);
        return c.json({ error: `InDrive wallet summary failed: ${e.message}` }, 500);
      }
    },
  );

  // ─── GET /ledger/indrive-wallet/fleet — every driver ─────────────────────────────────
  // Query: startDate, endDate (YYYY-MM-DD).
  app.get(
    `${PREFIX}/ledger/indrive-wallet/fleet`,
    requireAuth(),
    requirePermission("transactions.view"),
    async (c) => {
      const t0 = Date.now();
      try {
        const startDate = c.req.query("startDate");
        const endDate = c.req.query("endDate");
        if (badRange(startDate, endDate)) {
          return c.json({ error: "Missing required params: startDate, endDate" }, 400);
        }
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);

        const PAGE = 1000;
        const driverRows: any[] = [];
        for (let offset = 0; offset < 20000; offset += PAGE) {
          const { data, error } = await fromKvStore()
            .select("value")
            .like("key", "driver:%")
            .eq("value->>organizationId", orgId)
            .range(offset, offset + PAGE - 1);
          if (error) throw error;
          const page = data || [];
          driverRows.push(...page);
          if (page.length < PAGE) break;
        }
        const driversRaw = driverRows.map((r: any) => r.value).filter(Boolean);
        const drivers = await filterByOrgSafe(driversRaw, c, { endpoint: "/ledger/indrive-wallet/fleet" });
        const idRecords = (drivers || [])
          .map((d: any) => ({
            id: String(d?.id || d?.roamId || "").trim(),
            uberDriverId: d?.uberDriverId ?? null,
            inDriveDriverId: d?.inDriveDriverId ?? null,
          }))
          .filter((d: { id: string }) => !!d.id);

        const rows = await walletBalances(orgId, driverAliasMap(idRecords), startDate!, endDate!);
        const summaries = rows.map(toDriverSummary);
        const totals = fleetTotals(summaries);
        console.log(
          `[IndriveWalletFleet] range=${startDate}..${endDate} drivers=${summaries.length} short=${totals.shortDriverCount} periodLoads=${totals.periodLoads} periodBonuses=${totals.periodBonuses} periodFees=${totals.periodFees} ${Date.now() - t0}ms`,
        );
        return c.json({
          success: true,
          meta: { source: "svc_indrive_wallet_balances", durationMs: Date.now() - t0 },
          totals,
          drivers: summaries,
        });
      } catch (e: any) {
        console.error("[IndriveWalletFleet] Error:", e);
        return c.json({ error: `InDrive wallet fleet summary failed: ${e.message}` }, 500);
      }
    },
  );

  // ─── GET /ledger/indrive-wallet/checks?driverId= — one driver's balance checks ───────
  app.get(
    `${PREFIX}/ledger/indrive-wallet/checks`,
    requireAuth(),
    requirePermission("transactions.view"),
    async (c) => {
      try {
        const driverId = String(c.req.query("driverId") || "").trim();
        if (!driverId) return c.json({ error: "driverId is required" }, 400);
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);
        const { data, error } = await getServiceClient().rpc("svc_indrive_wallet_checks", {
          p_org: orgId,
          p_driver_id: driverId,
        });
        if (error) throw new Error(error.message);
        return c.json({ success: true, checks: Array.isArray(data) ? data : [] });
      } catch (e: any) {
        console.error("[IndriveWalletChecks] Error:", e);
        return c.json({ error: `Could not load balance checks: ${e.message}` }, 500);
      }
    },
  );

  // ─── POST /ledger/indrive-wallet/checks — save what the InDrive app shows ────────────
  // Body: { driverId, day (YYYY-MM-DD), balance, bonusBalance, note? }
  app.post(
    `${PREFIX}/ledger/indrive-wallet/checks`,
    requireAuth(),
    requirePermission("transactions.edit"),
    async (c) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);
        const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
        const driverId = String(body.driverId || "").trim();
        const day = String(body.day || "").trim();
        const balance = Number(body.balance);
        const bonusRaw = body.bonusBalance;
        const bonusBalance = bonusRaw === undefined || bonusRaw === null || bonusRaw === "" ? 0 : Number(bonusRaw);
        if (!driverId) return c.json({ error: "Pick a driver" }, 400);
        if (!YMD.test(day)) return c.json({ error: "Pick the day" }, 400);
        if (!Number.isFinite(balance)) return c.json({ error: "Type the balance" }, 400);
        if (!Number.isFinite(bonusBalance) || bonusBalance < 0) {
          return c.json({ error: "Bonus balance must be 0 or more" }, 400);
        }
        // A check from the future would hide every trip until that day.
        const todayJm = new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Jamaica",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());
        if (day > todayJm) return c.json({ error: "The day can't be in the future" }, 400);

        const driver = await kv.get(`driver:${driverId}`).catch(() => null);
        if (!driver || String((driver as { organizationId?: unknown }).organizationId || "") !== orgId) {
          return c.json({ error: "Driver not found" }, 404);
        }

        const { data, error } = await getServiceClient().rpc("svc_indrive_wallet_check_add", {
          p_org: orgId,
          p_driver_id: driverId,
          p_check_day: day,
          p_balance: balance,
          p_bonus_balance: bonusBalance,
          p_note: typeof body.note === "string" ? body.note.slice(0, 300) : null,
          p_created_by: actorOf(c),
        });
        if (error) throw new Error(error.message);
        console.log(`[IndriveWalletChecks] saved driver=${driverId} day=${day} balance=${balance} bonus=${bonusBalance}`);
        return c.json({ success: true, id: data });
      } catch (e: any) {
        console.error("[IndriveWalletChecks] Error:", e);
        return c.json({ error: `Could not save the balance check: ${e.message}` }, 500);
      }
    },
  );

  // ─── DELETE /ledger/indrive-wallet/checks/:id — remove a check typed by mistake ──────
  app.delete(
    `${PREFIX}/ledger/indrive-wallet/checks/:id`,
    requireAuth(),
    requirePermission("transactions.edit"),
    async (c) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required", code: "ORG_REQUIRED" }, 403);
        const id = String(c.req.param("id") || "").trim();
        if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Bad check id" }, 400);
        const { data, error } = await getServiceClient().rpc("svc_indrive_wallet_check_delete", {
          p_org: orgId,
          p_id: id,
        });
        if (error) throw new Error(error.message);
        if (!data) return c.json({ error: "Balance check not found" }, 404);
        return c.json({ success: true });
      } catch (e: any) {
        console.error("[IndriveWalletChecks] Error:", e);
        return c.json({ error: `Could not remove the balance check: ${e.message}` }, 500);
      }
    },
  );
}
