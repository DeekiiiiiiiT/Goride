/**
 * Fleet Admin › Gas cards › Providers (Roam's JAA account) and Fleets (prepaid fuel balance).
 * All routes are Roam staff only.
 *
 * GET  /jaa-statements                     months + card fees + card price per account
 * POST /jaa-statements                     save a Details and/or Summary upload for a month
 * POST /jaa-card-fees                      keep JAA card fees on Roam's side { fees: [...] }
 * POST /jaa-fees/move-to-roam              one-time: fee fuel entries under fleets → Roam's card fees
 * GET  /jaa-fleet-balances                 each fleet: prepaid − fuel − card charges
 * POST /fleet-fuel-topups                  record money a fleet prepaid
 * POST /fleet-fuel-topups/:id/reverse      reverse a wrong top-up { reason }
 *
 * Fleet-facing (fuel.view, own company only):
 * GET  /fuel/card-account                  balance, this month, per card, monthly statements
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import type { RbacUser } from "./rbac_middleware.ts";
import { requirePermission, requirePlatformStaff } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { logAdminAction } from "./audit_log.ts";
import { releaseBankLinks } from "./bank_line_release.ts";
import { listJaaPrograms } from "./jaa_program_store.ts";
import {
  buildFleetBalances,
  buildFleetCardAccount,
  type LiveFill,
  liveMonthAfter,
  cardFeeFromEntry,
  companyCodeOf,
  DEFAULT_CARD_FEE_TO_FLEET,
  type FleetCardAccount,
  type FleetTopup,
  mergeStatementMonth,
  parseTopupBody,
  findSameTopup,
  type Rec,
  statementMonthAgrees,
  type StatementMonth,
  statementMonthKey,
} from "./fuel_jaa_account.ts";

/** Fee rows are a handful a month; one bounded read is plenty. */
const FEE_ENTRY_READ_LIMIT = 500;

function actor(c: Context): { id: string; name: string } {
  const user = c.get("rbacUser") as RbacUser | undefined;
  return { id: String(user?.userId || ""), name: String(user?.email || user?.userId || "") };
}

async function cardFeeByCompany(): Promise<Record<string, number>> {
  const programs = (await listJaaPrograms()) as unknown as Rec[];
  const out: Record<string, number> = {};
  for (const p of programs) {
    const code = companyCodeOf(p.companyCode);
    if (!code) continue;
    const fee = Number(p.cardFeeToFleet);
    out[code] = Number.isFinite(fee) && fee >= 0 ? fee : DEFAULT_CARD_FEE_TO_FLEET;
  }
  return out;
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A fleet's recent statement fills: one bounded, org + date read. */
const FLEET_FILL_READ_LIMIT = 1000;

/** A fleet's gas card account (Roam-managed JAA cards): balance, months and top-ups. */
export async function loadFleetCardAccount(orgId: string): Promise<FleetCardAccount> {
  const programs = (await listJaaPrograms()) as unknown as Rec[];
  const roam = programs.filter((p) => p.mode === "roam_managed");
  const roamCodes = new Set(roam.map((p) => companyCodeOf(p.companyCode)).filter(Boolean));
  const priceRaw = Number(roam[0]?.cardFeeToFleet);
  const cardPrice = Number.isFinite(priceRaw) && priceRaw >= 0 ? priceRaw : DEFAULT_CARD_FEE_TO_FLEET;

  const allCards = ((await kv.getByPrefix("fuel_card:")) || []) as Rec[];
  const roamCardCodes = allCards
    .filter((k) => k.organizationId === orgId && String(k.status || "Active").toLowerCase() !== "inactive")
    .map((k) => String(k.cardNumber || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase())
    .filter((code) => code && [...roamCodes].some((rc) => code.startsWith(rc)));

  const months = ((await kv.getByPrefix("jaa_statement_month:")) || []) as StatementMonth[];
  const topups = ((await kv.getByPrefix("fleet_fuel_topup:")) || []) as FleetTopup[];
  const today = new Date().toISOString().slice(0, 10);
  const live = liveMonthAfter(months.filter((m) => roamCodes.has(m.companyCode)), today);
  const back = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const from = `${live}-01` < back ? `${live}-01` : back;

  const fills: LiveFill[] = [];
  if (roamCardCodes.length) {
    const { queryFleet } = await import("./repos/baseRepo.ts");
    const res = await queryFleet("fuel_entries", {
      legacyPrefix: "fuel_entry:",
      org: orgId,
      filters: [{ op: "eq", col: "value->metadata->>jaaRowKind", value: "approved_fuel" }],
      dateFrom: from,
      dateTo: today,
      order: { col: "date", ascending: true },
      limit: FLEET_FILL_READ_LIMIT,
    });
    if (res.error) throw res.error;
    for (const e of (res.data || []) as Rec[]) {
      if (e.organizationId !== orgId) continue;
      const m = (e.metadata || {}) as Rec;
      if (String(m.importSource || "") !== "jaa_raw") continue;
      const code = String(m.jaaCardCode || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      if (!code) continue;
      fills.push({
        cardCode: code,
        date: String(e.date || "").slice(0, 10),
        amount: Math.abs(Number(e.amount) || 0),
        litres: Number(e.liters) || 0,
        station: String(e.location || m.jaaVendorRaw || ""),
      });
    }
  }

  return buildFleetCardAccount({
    orgId,
    months: months.filter((m) => roamCodes.has(m.companyCode)),
    topups,
    cardPrice,
    roamCardCodes,
    fills,
    todayYmd: today,
  });
}

export function registerFuelJaaAccountRoutes(app: Hono, basePath: string): void {
  app.get(`${basePath}/fuel/card-account`, requirePermission("fuel.view"), async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "No company selected" }, 400);
      return c.json(await loadFleetCardAccount(orgId));
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.get(`${basePath}/jaa-statements`, requirePlatformStaff(), async (c: Context) => {
    try {
      const months = ((await kv.getByPrefix("jaa_statement_month:")) || []) as StatementMonth[];
      months.sort((a, b) => b.month.localeCompare(a.month));
      const cardFees = ((await kv.getByPrefix("jaa_card_fee:")) || []) as Rec[];
      cardFees.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      return c.json({
        months: months.map((m) => ({ ...m, agrees: statementMonthAgrees(m) })),
        cardFees,
        cardFeeToFleet: await cardFeeByCompany(),
      });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post(`${basePath}/jaa-statements`, requirePlatformStaff(), async (c: Context) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const code = companyCodeOf(body.companyCode);
      const month = String(body.periodStart || body.periodEnd || "").slice(0, 7);
      const existing = code && /^\d{4}-\d{2}$/.test(month)
        ? ((await kv.get(statementMonthKey(code, month))) as StatementMonth | null)
        : null;
      const merged = mergeStatementMonth(existing, body, new Date().toISOString());
      if ("error" in merged) return c.json({ error: merged.error }, 400);
      await kv.set(statementMonthKey(merged.companyCode, merged.month), merged);
      return c.json({ success: true, data: { ...merged, agrees: statementMonthAgrees(merged) } });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post(`${basePath}/jaa-card-fees`, requirePlatformStaff(), async (c: Context) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const fees = Array.isArray(body.fees) ? (body.fees as Rec[]).slice(0, 500) : [];
      let saved = 0;
      for (const f of fees) {
        const receipt = String(f.receipt || "").trim().slice(0, 80);
        const amount = Math.abs(Number(f.amount) || 0);
        if (!receipt || !amount) continue;
        const key = `jaa_card_fee:${receipt.toUpperCase()}`;
        if (await kv.get(key)) continue; // already kept
        await kv.set(key, {
          receipt,
          companyCode: companyCodeOf(f.companyCode),
          cardCode: String(f.cardCode || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase(),
          date: String(f.date || "").slice(0, 10),
          amount: Math.round(amount * 100) / 100,
          vendor: String(f.vendor || "CARD SERVICE FEE").slice(0, 80),
          source: "statement",
          savedAt: new Date().toISOString(),
        });
        saved++;
      }
      return c.json({ success: true, saved });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post(`${basePath}/jaa-fees/move-to-roam`, requirePlatformStaff(), async (c: Context) => {
    try {
      const { queryFleet } = await import("./repos/baseRepo.ts");
      const res = await queryFleet("fuel_entries", {
        legacyPrefix: "fuel_entry:",
        filters: [{ op: "eq", col: "value->metadata->>jaaRowKind", value: "fee" }],
        limit: FEE_ENTRY_READ_LIMIT,
      });
      if (res.error) throw res.error;
      const rows = ((res.data || []) as Rec[]).filter((e) =>
        String(((e.metadata || {}) as Rec).jaaRowKind || "").toLowerCase() === "fee"
      );
      const who = actor(c);
      let moved = 0;
      for (const e of rows) {
        const fee = cardFeeFromEntry(e);
        if (!fee) continue;
        const key = `jaa_card_fee:${String(fee.receipt).toUpperCase()}`;
        if (!(await kv.get(key))) {
          await kv.set(key, { ...fee, savedAt: new Date().toISOString() });
        }
        await kv.del(`fuel_entry:${String(e.id)}`);
        moved++;
      }
      if (moved > 0) {
        await logAdminAction({
          actorId: who.id,
          actorName: who.name,
          action: "jaa_card_fees_moved_to_roam",
          targetId: "jaa_card_fee",
          targetEmail: "N/A",
          details: `Moved ${moved} JAA card fee(s) off fleets onto Roam's JAA account.`,
        }).catch(() => {});
      }
      return c.json({ success: true, moved });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.get(`${basePath}/jaa-fleet-balances`, requirePlatformStaff(), async (c: Context) => {
    try {
      const months = ((await kv.getByPrefix("jaa_statement_month:")) || []) as StatementMonth[];
      const topups = ((await kv.getByPrefix("fleet_fuel_topup:")) || []) as FleetTopup[];
      const fleets = buildFleetBalances(months, topups, await cardFeeByCompany());
      return c.json({ fleets });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post(`${basePath}/fleet-fuel-topups`, requirePlatformStaff(), async (c: Context) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const who = actor(c);
      const topup = parseTopupBody(body, who, new Date().toISOString());
      if ("error" in topup) return c.json({ error: topup.error }, 400);
      // A top-up already saved (e.g. from the fleet's Bank & Cards) is linked, not saved again (LEDGER-05).
      if (body.separate !== true) {
        const all = ((await kv.getByPrefix("fleet_fuel_topup:")) || []) as FleetTopup[];
        const same = findSameTopup(all, topup);
        if (same) {
          const filled: FleetTopup = {
            ...same,
            reference: same.reference || topup.reference,
            method: same.reference ? same.method : topup.method,
            note: same.note || topup.note,
          };
          if (filled.reference !== same.reference || filled.note !== same.note) {
            await kv.set(`fleet_fuel_topup:${same.id}`, filled);
          }
          return c.json({ success: true, linked: true, data: filled });
        }
      }
      await kv.set(`fleet_fuel_topup:${topup.id}`, topup);
      await logAdminAction({
        actorId: who.id,
        actorName: who.name,
        action: "fleet_fuel_topup_recorded",
        targetId: topup.organizationId,
        targetEmail: "N/A",
        details: `Fuel top-up ${topup.amount} on ${topup.date} (${topup.method}${topup.reference ? `, ${topup.reference}` : ""}).`,
      }).catch(() => {});
      return c.json({ success: true, data: topup });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post(`${basePath}/fleet-fuel-topups/:id/reverse`, requirePlatformStaff(), async (c: Context) => {
    try {
      const id = c.req.param("id");
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const reason = String(body.reason || "").trim().slice(0, 500);
      if (!reason) return c.json({ error: "Say why this top-up is being reversed" }, 400);
      const topup = (await kv.get(`fleet_fuel_topup:${id}`)) as FleetTopup | null;
      if (!topup) return c.json({ error: "Top-up not found" }, 404);
      if (topup.reversed) return c.json({ error: "This top-up is already reversed" }, 409);
      const who = actor(c);
      const next: FleetTopup = { ...topup, reversed: { reason, by: who.name || who.id, at: new Date().toISOString() } };
      await kv.set(`fleet_fuel_topup:${id}`, next);
      await releaseBankLinks({
        orgId: topup.organizationId,
        linkType: "fuel_topup",
        linkIds: [id],
        note: `The gas card top-up was reversed: ${reason}`,
        actorId: who.id,
        actorName: who.name,
      });
      await logAdminAction({
        actorId: who.id,
        actorName: who.name,
        action: "fleet_fuel_topup_reversed",
        targetId: topup.organizationId,
        targetEmail: "N/A",
        details: `Reversed fuel top-up ${topup.amount} on ${topup.date}. Reason: ${reason}`,
      }).catch(() => {});
      return c.json({ success: true, data: next });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });
}
