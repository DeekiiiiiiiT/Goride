/**
 * Settlement command API — Phase 3 immutable movements + dual-write to KV txs.
 *
 * Routes under /make-server-37f42386/settlements:
 *   POST /collect | /pay | /write-off | /reverse | /verify | /runs | /settle-from-balance
 *   GET  /runs/:runId | /queue | /movements
 *   POST /:movementId/approve
 *
 * N-3: Handlers use getServiceClient() (service_role) — RLS on settlement_* /
 * driver_financial_periods is defence-in-depth for direct PostgREST only.
 * Live tenant isolation is the organizationId threaded into every list/mutate.
 */
import { Hono, type Context, type Next } from "npm:hono@4.3.11";
import { releaseBankLinks } from "./bank_line_release.ts";
import { declineNotice, listNotices, noticeNow, payAccountChange, payAccountLabel, receiveNotice } from "./driver_payment_notices.ts";
import {
  assertNoticesAnswered,
  claimPeriodWriteLock,
  clearPayout,
  driverMoney,
  findMovementByIdempotency,
  finishWalletRecords,
  finishWalletRecordsQuietly,
  insertMovementAndDualWrite,
  jamaicaToday,
  listKeptMoney,
  loadPeriodDb,
  loadTransfer,
  markWalletDone,
  otherMoneyIds,
  recordCollect,
  recordPayout,
  rematchBankLines,
  reverseTransfer,
  transferOfMovement,
  type MoneyContext,
  useKeptMoney,
} from "./settlement_money_actions.ts";
import * as kv from "./kv_store.tsx";
import {
  requireAuth,
  requirePermission,
  hasPermission,
  type RbacUser,
  type Permission,
} from "./rbac_middleware.ts";
import { getOrgId, stampOrg } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import { safeErrorResponse } from "./safe_error.ts";
import {
  syncPeriodCashFromTransactions,
  getDriverFinancialPeriodDetail,
  type DriverFinancialPeriodRow,
} from "./driver_financial_periods.ts";
import {
  toMinor,
  fromMinor,
  assertExpectedOutstanding,
  companyOwesResidual,
  driverOwesResidual,
  enforceCollectCap,
  buildMovementRow,
  assertOnlyKeys,
  SettlementCommandError,
  settleFromBalanceRemovedError,
} from "./settlement_commands.ts";
import {
  assertPeriodNotFrozen,
  assertFinancePeriodNotLocked,
  periodGateFromRow,
  assertFrozenPeriodHashIntact,
  assertMovementAllowed,
} from "./settlement_period_freeze.ts";
import {
  SETTLEMENT_APPROVAL_THRESHOLD,
  requiresSettlementApproval,
} from "../../../packages/finance-core/src/settlementApproval.ts";

function requiresApproval(amount: number, threshold = SETTLEMENT_APPROVAL_THRESHOLD): boolean {
  return requiresSettlementApproval(amount, threshold);
}

const app = new Hono();
app.use("*", requireAuth({ strict: true }));

import { PAY_HTTP_PREFIX } from "./pay_http_prefix.ts";

const BASE = `${PAY_HTTP_PREFIX}/settlements`;
const sb = getServiceClient;

/** settlements.* OR transactions.edit until desk roles are fully wired. */
function requireSettlementPerm(primary: Permission) {
  return async (c: Context, next: Next) => {
    const user = c.get("rbacUser") as RbacUser | undefined;
    if (!user) return c.json({ error: "Unauthorized: No user context" }, 401);
    const ok =
      hasPermission(user.resolvedRole, primary) ||
      hasPermission(user.resolvedRole, "transactions.edit");
    if (!ok) {
      return c.json(
        {
          error: "Forbidden",
          message: `Requires "${primary}" or "transactions.edit".`,
          required: [primary, "transactions.edit"],
          currentRole: user.resolvedRole,
        },
        403,
      );
    }
    await next();
  };
}

function mapMovement(row: Record<string, unknown>) {
  return {
    id: row.id,
    organizationId: row.organization_id,
    driverId: row.driver_id,
    periodAnchor: row.period_anchor,
    kind: row.kind,
    amountMinor: Number(row.amount_minor) || 0,
    amount: fromMinor(Number(row.amount_minor) || 0),
    method: row.method,
    reference: row.reference,
    reason: row.reason,
    actorId: row.actor_id,
    idempotencyKey: row.idempotency_key,
    reversesMovementId: row.reverses_movement_id,
    approvalState: row.approval_state,
    status: row.status,
    sourceTransactionId: row.source_transaction_id,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

function mapPeriod(row: DriverFinancialPeriodRow | null) {
  if (!row) return null;
  return {
    driverId: row.driverId,
    periodAnchor: row.periodAnchor,
    periodEnd: row.periodEnd,
    settlementAmount: row.settlementAmount,
    settlementPaid: row.settlementPaid,
    cashReturned: row.cashReturned,
    cashWrittenOff: row.cashWrittenOff,
    cashStillHeld: row.cashStillHeld,
    settlementStatus: row.settlementStatus,
    payoutNet: row.payoutNet,
    rowVersion: row.rowVersion ?? 1,
    projectionVersion: row.projectionVersion,
  };
}

function moneyContext(c: Context, organizationId: string): MoneyContext {
  const user = c.get("rbacUser") as RbacUser | undefined;
  return {
    organizationId,
    actorId: String(user?.userId || ""),
    actorName: String(user?.email || user?.userId || ""),
    authHeader: c.req.header("Authorization") ?? null,
  };
}

function commandErrorResponse(c: any, e: unknown) {
  if (e instanceof SettlementCommandError) {
    return c.json(
      {
        error: e.code,
        code: e.code,
        message: e.message,
        ...(e.details || {}),
      },
      e.status as 400 | 409,
    );
  }
  return safeErrorResponse(c, e, "settlements");
}

async function requireOrgId(c: any): Promise<string | Response> {
  const orgId = getOrgId(c);
  if (!orgId) {
    return c.json(
      { error: "ORG_REQUIRED", message: "organizationId is required for settlement commands" },
      400,
    );
  }
  return orgId;
}

// ── POST /collect ───────────────────────────────────────────────────────────
app.post(`${BASE}/collect`, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json();

    const driverId = String(body.driverId || "").trim();
    const weekAnchor = String(body.weekAnchor || body.periodAnchor || "").slice(0, 10);
    const amount = Number(body.amount);
    const method = String(body.method || "Cash");
    const reference = body.reference ? String(body.reference) : undefined;
    const reason = (body.reason ? String(body.reason).trim() : "") || undefined;
    const idempotencyKey = String(body.idempotencyKey || "").trim();
    const expectedOutstanding =
      body.expectedOutstanding !== undefined && body.expectedOutstanding !== null
        ? Number(body.expectedOutstanding)
        : undefined;

    const { movement, period, idempotent } = await recordCollect(moneyContext(c, organizationId), {
      driverId,
      weekAnchor,
      amount,
      method,
      reference,
      reason,
      idempotencyKey,
      expectedOutstanding,
      otherMoney: otherMoneyIds(body.otherMoney),
    });
    return c.json({
      success: true,
      ...(idempotent ? { idempotent: true } : {}),
      movement: mapMovement(movement),
      period: mapPeriod(period),
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /settle-from-balance ───────────────────────────────────────────────
app.post(`${BASE}/settle-from-balance`, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    throw settleFromBalanceRemovedError();
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /pay ───────────────────────────────────────────────────────────────
app.post(`${BASE}/pay`, requireSettlementPerm("settlements.pay"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json();

    const driverId = String(body.driverId || "").trim();
    const weekAnchor = String(body.weekAnchor || body.periodAnchor || "").slice(0, 10);
    const amount = Number(body.amount);
    const method = String(body.method || "Cash");
    const reference = body.reference ? String(body.reference) : undefined;
    const reason = body.reason ? String(body.reason) : undefined;
    const idempotencyKey = String(body.idempotencyKey || "").trim();
    const expectedOutstanding = Number(body.expectedOutstanding);

    const { movement, period, idempotent, needsApproval } = await recordPayout(moneyContext(c, organizationId), {
      driverId,
      weekAnchor,
      amount,
      method,
      reference,
      reason,
      idempotencyKey,
      expectedOutstanding,
    });
    if (idempotent) {
      return c.json({ success: true, idempotent: true, movement: mapMovement(movement), period: mapPeriod(period) });
    }
    return c.json({
      success: true,
      movement: mapMovement(movement),
      period: mapPeriod(period),
      requiresApproval: needsApproval,
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.get(`${BASE}/fuel-credit-scan`, requireSettlementPerm("settlements.approve"), (c) => {
  return c.json({ error: "RETIRED", message: "Use fuel-share corrections. This tool double-booked cash held." }, 410);
});

app.post(`${BASE}/fuel-credit-receivable`, requireSettlementPerm("settlements.approve"), (c) => {
  return c.json({ error: "RETIRED", message: "Use fuel-share corrections. This tool double-booked cash held." }, 410);
});

app.get(`${BASE}/approval-settings`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const { loadSettlementApprovalThreshold, anotherApproverExists } = await import(
      "./settlement_approval_settings.ts"
    );
    const threshold = await loadSettlementApprovalThreshold(orgOrResp);
    const secondApprover = await anotherApproverExists(orgOrResp);
    return c.json({
      threshold,
      secondApprover,
      soleApprover: !secondApprover,
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${BASE}/approval-settings`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json().catch(() => ({}));
    const { saveSettlementApprovalThreshold } = await import("./settlement_approval_settings.ts");
    const threshold = await saveSettlementApprovalThreshold(
      orgOrResp,
      Number(body.threshold),
      user?.userId || "",
    );
    return c.json({ success: true, threshold });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.get(`${BASE}/past-weeks-cleanup`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const { pastWeeksCleanupStatus } = await import("./past_weeks_status.ts");
    const result = await pastWeeksCleanupStatus(orgOrResp);
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${BASE}/fuel-share-corrections`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = assertOnlyKeys(
      await c.req.json().catch(() => ({})),
      ["confirm", "driverId"],
      "Fuel corrections",
    );
    const { applyFuelShareCorrections } = await import("./settlement_corrections.ts");
    const result = await applyFuelShareCorrections({
      organizationId: orgOrResp,
      driverId: body.driverId ? String(body.driverId) : undefined,
      actorId: user?.userId || null,
      confirm: body.confirm === true,
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${BASE}/carried-balance-corrections`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = assertOnlyKeys(
      await c.req.json().catch(() => ({})),
      ["confirm", "driverId"],
      "Carried balance corrections",
    );
    const { applyCarriedBalanceCorrections } = await import("./settlement_corrections.ts");
    const result = await applyCarriedBalanceCorrections({
      organizationId: orgOrResp,
      driverId: body.driverId ? String(body.driverId) : undefined,
      actorId: user?.userId || null,
      confirm: body.confirm === true,
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

/** §1.5 — post the Oct 12 correction only when owner confirms Uber cash = trip sum. */
app.post(`${BASE}/oct12-cash-mismatch-correction`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = assertOnlyKeys(
      await c.req.json().catch(() => ({})),
      ["confirm", "driverId"],
      "Oct 12 cash mismatch",
    );
    const driverId = body.driverId ? String(body.driverId) : "";
    if (!driverId) {
      return c.json({ error: "driverId required" }, 400);
    }
    const { postOct12CashMismatchCorrection } = await import("./oct12_cash_mismatch_correction.ts");
    const result = await postOct12CashMismatchCorrection({
      organizationId: orgOrResp,
      driverId,
      actorId: user?.userId || null,
      confirm: body.confirm === true,
    });
    return c.json({ success: result.posted || result.reason === "already_posted", ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${BASE}/legacy-weeks`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = assertOnlyKeys(
      await c.req.json().catch(() => ({})),
      ["confirm", "driverId", "choices"],
      "Older weeks",
    );
    const choices = Array.isArray(body.choices)
      ? body.choices.map((choice) => {
        const row = assertOnlyKeys(choice, ["week", "action", "reason", "amount"], "Each older week");
        return {
          week: String(row.week || ""),
          action: row.action === "write_off" ? "write_off" as const : "carry" as const,
          reason: row.reason != null ? String(row.reason) : undefined,
          amount: row.amount == null ? undefined : Number(row.amount),
        };
      })
      : undefined;
    const { applyLegacyChoices } = await import("./legacy_weeks.ts");
    const result = await applyLegacyChoices({
      organizationId: orgOrResp,
      driverId: body.driverId ? String(body.driverId) : undefined,
      actorId: user?.userId || "",
      confirm: body.confirm === true,
      choices,
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${BASE}/payout-backfill`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = assertOnlyKeys(
      await c.req.json().catch(() => ({})),
      ["confirm", "driverId"],
      "Missing payments",
    );
    const driverId = String(body.driverId || "").trim();
    if (!driverId) return c.json({ error: "driverId is required" }, 400);
    const { applyPayoutBackfill } = await import("./settlement_payout_backfill.ts");
    const result = await applyPayoutBackfill({
      organizationId: orgOrResp,
      driverId,
      actorId: user?.userId || "",
      confirm: body.confirm === true,
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${BASE}/legacy-kept-repair`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = assertOnlyKeys(
      await c.req.json().catch(() => ({})),
      ["confirm", "driverId", "action"],
      "Half-week repair",
    );
    const action = body.action === "leave" ? "leave" : body.action === "restore" ? "restore" : "";
    if (body.confirm === true && !action) {
      return c.json({ error: "UNKNOWN_FIELD", message: "Choose restore or leave. Nothing was posted." }, 400);
    }
    const { applyLegacyKeptRepair } = await import("./legacy_weeks.ts");
    const result = await applyLegacyKeptRepair({
      organizationId: orgOrResp,
      driverId: body.driverId ? String(body.driverId) : undefined,
      actorId: user?.userId || "",
      confirm: body.confirm === true,
      action: action || "restore",
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /write-off ─────────────────────────────────────────────────────────
app.post(`${BASE}/write-off`, requireSettlementPerm("settlements.write_off"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json();

    const driverId = String(body.driverId || "").trim();
    const weekAnchor = String(body.weekAnchor || body.periodAnchor || "").slice(0, 10);
    const amount = Number(body.amount);
    const reason = String(body.reason || "").trim();
    const reference = body.reference ? String(body.reference) : undefined;
    const idempotencyKey = String(body.idempotencyKey || "").trim();
    const expectedOutstanding = Number(body.expectedOutstanding);

    if (!driverId || !/^\d{4}-\d{2}-\d{2}$/.test(weekAnchor) || !idempotencyKey) {
      return c.json({ error: "driverId, weekAnchor, and idempotencyKey are required" }, 400);
    }
    if (!reason) {
      return c.json({ error: "reason is required for write-offs" }, 400);
    }
    await finishWalletRecords(organizationId, driverId);

    const existing = await findMovementByIdempotency(organizationId, idempotencyKey);
    if (existing) {
      const period = await getDriverFinancialPeriodDetail(driverId, weekAnchor);
      return c.json({ success: true, idempotent: true, movement: mapMovement(existing), period: mapPeriod(period) });
    }

    const periodDb = await loadPeriodDb(driverId, weekAnchor, organizationId);
    if (!periodDb) {
      return c.json({ error: "PERIOD_NOT_FOUND", message: "No financial period for this driver/week" }, 404);
    }
    assertPeriodNotFrozen(periodGateFromRow(periodDb));
    await assertFinancePeriodNotLocked(organizationId, weekAnchor);
    await assertFrozenPeriodHashIntact(periodDb as Parameters<typeof assertFrozenPeriodHashIntact>[0]);
    const settlementAmount = Number(periodDb.settlement_amount) || 0;
    const owed = driverOwesResidual(settlementAmount);
    assertExpectedOutstanding(owed, expectedOutstanding);
    enforceCollectCap(owed, amount, false);
    const observedVersion = Number(periodDb.row_version) || 1;

    const { movement, period } = await insertMovementAndDualWrite(moneyContext(c, organizationId), {
      organizationId,
      actorId: user.userId,
      kind: "write_off",
      driverId,
      weekAnchor,
      amount,
      method: "Other",
      reference,
      reason,
      idempotencyKey,
      expectedRowVersion: observedVersion,
    });
    return c.json({ success: true, movement: mapMovement(movement), period: mapPeriod(period) });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /reverse ───────────────────────────────────────────────────────────
app.post(`${BASE}/reverse`, requireSettlementPerm("settlements.reverse"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json();

    let movementId = String(body.movementId || "").trim();
    const sourceTransactionId = String(body.sourceTransactionId || "").trim();
    const reason = String(body.reason || "").trim();
    const idempotencyKey = String(body.idempotencyKey || "").trim();

    if (!idempotencyKey) {
      return c.json({ error: "idempotencyKey is required" }, 400);
    }
    if (!movementId && !sourceTransactionId) {
      return c.json({ error: "movementId or sourceTransactionId is required" }, 400);
    }
    if (!reason) {
      return c.json({ error: "reason is required for reversals" }, 400);
    }

    const existing = await findMovementByIdempotency(organizationId, idempotencyKey);
    if (existing) {
      const period = await getDriverFinancialPeriodDetail(
        String(existing.driver_id),
        String(existing.period_anchor).slice(0, 10),
      );
      return c.json({ success: true, idempotent: true, movement: mapMovement(existing), period: mapPeriod(period) });
    }

    // Legacy bridge: resolve movement from dual-write / pre-migration transaction id.
    if (!movementId && sourceTransactionId) {
      const { data: byTx } = await sb()
        .from("settlement_movements")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("source_transaction_id", sourceTransactionId)
        .neq("kind", "reverse")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (byTx?.id) {
        movementId = String(byTx.id);
      } else {
        // No movement row — void KV tx only (never hard-delete).
        const tx = await kv.get(`transaction:${sourceTransactionId}`);
        if (!tx || typeof tx !== "object") {
          return c.json({ error: "MOVEMENT_NOT_FOUND", message: "No movement or transaction to reverse" }, 404);
        }
        const t = tx as Record<string, unknown>;
        const driverId = String(t.driverId || "");
        const meta = (t.metadata as Record<string, unknown>) || {};
        const weekAnchor = String(meta.workPeriodStart || t.date || "").slice(0, 10);
        if (!driverId || !/^\d{4}-\d{2}-\d{2}$/.test(weekAnchor)) {
          return c.json({ error: "INVALID_TX", message: "Transaction missing driver/week for reverse" }, 400);
        }
        const periodForLock = await loadPeriodDb(driverId, weekAnchor, organizationId);
        assertMovementAllowed({
          weekAnchor,
          period: periodGateFromRow(periodForLock),
        });
        await assertFinancePeriodNotLocked(organizationId, weekAnchor);
        if (periodForLock) {
          await assertFrozenPeriodHashIntact(
            periodForLock as Parameters<typeof assertFrozenPeriodHashIntact>[0],
          );
        }
        const observedVersion = Number(periodForLock?.row_version) || 1;
        await claimPeriodWriteLock(driverId, weekAnchor, organizationId, observedVersion);
        const next = {
          ...t,
          status: "Reversed",
          isReconciled: false,
          metadata: {
            ...meta,
            reversedAt: new Date().toISOString(),
            reverseReason: reason,
            reversedBy: user.userId,
          },
        };
        await kv.set(`transaction:${sourceTransactionId}`, stampOrg(next, c));

        const reverseRow = buildMovementRow({
          organizationId,
          driverId,
          periodAnchor: weekAnchor,
          kind: "reverse",
          amountMinor: toMinor(Math.abs(Number(t.amount) || 0)),
          method: t.paymentMethod ? String(t.paymentMethod) : null,
          reference: t.referenceNumber ? String(t.referenceNumber) : null,
          reason,
          actorId: user.userId,
          idempotencyKey,
          status: "posted",
          sourceTransactionId,
          metadata: { legacyTxReverse: true, reversedKind: "legacy_tx" },
        });
        const { data: inserted, error: insErr } = await sb()
          .from("settlement_movements")
          .insert(reverseRow)
          .select("*")
          .single();
        if (insErr) throw new Error(insErr.message);
        await syncPeriodCashFromTransactions(driverId, weekAnchor);
        const period = await getDriverFinancialPeriodDetail(driverId, weekAnchor);
        return c.json({
          success: true,
          movement: mapMovement(inserted as Record<string, unknown>),
          period: mapPeriod(period),
          legacy: true,
        });
      }
    }

    const { data: original, error: loadErr } = await sb()
      .from("settlement_movements")
      .select("*")
      .eq("id", movementId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (loadErr) throw new Error(loadErr.message);
    if (!original) {
      return c.json({ error: "MOVEMENT_NOT_FOUND", message: "Movement not found for this organization" }, 404);
    }
    if (String(original.status) === "void" || String(original.kind) === "reverse") {
      return c.json({ error: "ALREADY_REVERSED", message: "Movement is already void or is a reversal" }, 400);
    }
    const originalMeta = (original.metadata || {}) as Record<string, unknown>;
    // One bank transfer is taken back whole, never one week of it.
    const transferId = await transferOfMovement(organizationId, movementId);
    if (transferId) {
      const transfer = await loadTransfer(organizationId, transferId);
      if (transfer.weeks.length > 1 || transfer.keptMinor > 0 || transfer.returnedMinor > 0) {
        throw new SettlementCommandError(
          "IN_TRANSFER",
          "This payment is part of one bank transfer. Reverse the whole transfer.",
          409,
          { transfer },
        );
      }
      const done = await reverseTransfer(moneyContext(c, organizationId), transferId, reason);
      const week = transfer.weeks[0].week;
      const period = await getDriverFinancialPeriodDetail(String(done.reversal?.driver_id || transfer.driverId), week);
      return c.json({ success: true, movement: done.reversal ? mapMovement(done.reversal) : null, period: mapPeriod(period), transferId });
    }
    if (originalMeta.legacyAudit === true) {
      return c.json({
        error: "LEGACY_AUDIT_RECORD",
        message: "This is a record of an older write-off. It does not change what anyone owes.",
      }, 409);
    }

    const driverId = String(original.driver_id);
    const weekAnchor = String(original.period_anchor).slice(0, 10);
    const sourceTxId = original.source_transaction_id
      ? String(original.source_transaction_id)
      : null;

    // Claim period lock before void + reverse insert (version observed now).
    await finishWalletRecords(organizationId, driverId);
    const periodForLock = await loadPeriodDb(driverId, weekAnchor, organizationId);
    assertMovementAllowed({
      weekAnchor,
      period: periodGateFromRow(periodForLock),
    });
    if (periodForLock) {
      await assertFrozenPeriodHashIntact(
        periodForLock as Parameters<typeof assertFrozenPeriodHashIntact>[0],
      );
    }
    await assertFinancePeriodNotLocked(organizationId, weekAnchor);
    const observedVersion = Number(periodForLock?.row_version) || 1;
    await claimPeriodWriteLock(driverId, weekAnchor, organizationId, observedVersion);

    // The bank line goes back to To review first; if it can't, nothing is reversed (F-08).
    if (String(original.kind) === "pay") {
      await releaseBankLinks({
        orgId: organizationId,
        linkType: "driver_payout",
        linkIds: [movementId],
        note: `The driver payout was reversed: ${reason}`,
        actorId: user.userId,
        actorName: user.email,
        mustWork: true,
      });
    }

    // Mark original void (append-only: row stays, status flips).
    const { error: voidErr } = await sb()
      .from("settlement_movements")
      .update({
        status: "void",
        metadata: {
          ...((original.metadata as Record<string, unknown>) || {}),
          voidedAt: new Date().toISOString(),
          voidReason: reason,
          voidedBy: user.userId,
          walletPending: true,
        },
      })
      .eq("id", movementId);
    if (voidErr) throw new Error(voidErr.message);

    const reverseRow = buildMovementRow({
      organizationId,
      driverId,
      periodAnchor: weekAnchor,
      kind: "reverse",
      amountMinor: Number(original.amount_minor) || 0,
      method: original.method ? String(original.method) : null,
      reference: original.reference ? String(original.reference) : null,
      reason,
      actorId: user.userId,
      idempotencyKey,
      reversesMovementId: movementId,
      status: "posted",
      sourceTransactionId: sourceTxId,
      metadata: { reversedKind: original.kind },
    });
    const { data: inserted, error: insErr } = await sb()
      .from("settlement_movements")
      .insert(reverseRow)
      .select("*")
      .single();
    if (insErr) throw new Error(insErr.message);
    // Its wallet record becomes Reversed and the week is worked out again.
    await finishWalletRecords(organizationId, undefined, { ids: [movementId] });
    const period = await getDriverFinancialPeriodDetail(driverId, weekAnchor);

    return c.json({
      success: true,
      movement: mapMovement(inserted as Record<string, unknown>),
      period: mapPeriod(period),
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /verify — bank clear / verify pending movement or legacy tx ─────────
app.post(`${BASE}/verify`, requireSettlementPerm("settlements.pay"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json();

    const movementId = String(body.movementId || "").trim();
    const sourceTransactionId = String(body.sourceTransactionId || "").trim();
    const idempotencyKey = String(body.idempotencyKey || "").trim();
    const note = body.note ? String(body.note) : undefined;

    if (!idempotencyKey) {
      return c.json({ error: "idempotencyKey is required" }, 400);
    }
    if (!movementId && !sourceTransactionId) {
      return c.json({ error: "movementId or sourceTransactionId is required" }, 400);
    }

    const existing = await findMovementByIdempotency(organizationId, idempotencyKey);
    if (existing) {
      return c.json({ success: true, idempotent: true, movement: mapMovement(existing) });
    }

    let targetMovement: Record<string, unknown> | null = null;
    if (movementId) {
      const { data, error } = await sb()
        .from("settlement_movements")
        .select("*")
        .eq("id", movementId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      targetMovement = data as Record<string, unknown> | null;
    } else if (sourceTransactionId) {
      const { data } = await sb()
        .from("settlement_movements")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("source_transaction_id", sourceTransactionId)
        .neq("kind", "reverse")
        .neq("kind", "verify")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      targetMovement = data as Record<string, unknown> | null;
    }

    if (targetMovement?.id) {
      // Every check and the week lock come before any change (F-02), and an unapproved payout is
      // never cleared (F-03). One database save.
      const cleared = await clearPayout(moneyContext(c, organizationId), {
        movementId: String(targetMovement.id),
        note,
        idempotencyKey,
      });
      return c.json({ success: true, movement: mapMovement(cleared.movement), period: mapPeriod(cleared.period) });
    }

    // An old payout with only a wallet record: same order, checks first.
    const txId = sourceTransactionId || null;
    const oldTx = txId ? (await kv.get(`transaction:${txId}`)) as Record<string, unknown> | null : null;
    if (!oldTx || typeof oldTx !== "object" || (oldTx.organizationId && String(oldTx.organizationId) !== organizationId)) {
      return c.json({ error: "VERIFY_TARGET_INVALID", message: "That payout was not found." }, 404);
    }
    const oldMeta = (oldTx.metadata as Record<string, unknown>) || {};
    const resolvedDriver = String(oldTx.driverId || "");
    const resolvedWeek = String(oldMeta.workPeriodStart || oldTx.date || "").slice(0, 10);
    if (!resolvedDriver || !/^\d{4}-\d{2}-\d{2}$/.test(resolvedWeek)) {
      return c.json({ error: "VERIFY_TARGET_INVALID", message: "Could not resolve driver/week for verify" }, 400);
    }

    const periodForLock = await loadPeriodDb(resolvedDriver, resolvedWeek, organizationId);
    assertMovementAllowed({
      weekAnchor: resolvedWeek,
      period: periodGateFromRow(periodForLock),
    });
    if (periodForLock) {
      await assertFrozenPeriodHashIntact(
        periodForLock as Parameters<typeof assertFrozenPeriodHashIntact>[0],
      );
    }
    await assertFinancePeriodNotLocked(organizationId, resolvedWeek);
    const observedVersion = Number(periodForLock?.row_version) || 1;
    await claimPeriodWriteLock(resolvedDriver, resolvedWeek, organizationId, observedVersion);

    await kv.set(`transaction:${txId}`, stampOrg({
      ...oldTx,
      status: "Verified",
      isReconciled: true,
      metadata: {
        ...oldMeta,
        verifiedAt: new Date().toISOString(),
        verifiedBy: user.userId,
        verifyNote: note || null,
      },
    }, c));
    const amountMinor = toMinor(Math.abs(Number(oldTx.amount) || 0));

    const verifyRow = buildMovementRow({
      organizationId,
      driverId: resolvedDriver,
      periodAnchor: resolvedWeek,
      kind: "verify",
      amountMinor,
      method: oldTx.paymentMethod ? String(oldTx.paymentMethod) : null,
      reason: note,
      actorId: user.userId,
      idempotencyKey,
      status: "posted",
      sourceTransactionId: txId,
      metadata: { verifiedMovementId: null },
    });

    const { data: inserted, error: insErr } = await sb()
      .from("settlement_movements")
      .insert(verifyRow)
      .select("*")
      .single();
    if (insErr) throw new Error(insErr.message);

    await syncPeriodCashFromTransactions(resolvedDriver, resolvedWeek);
    const period = await getDriverFinancialPeriodDetail(resolvedDriver, resolvedWeek);

    return c.json({
      success: true,
      movement: mapMovement(inserted as Record<string, unknown>),
      period: mapPeriod(period),
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /runs (batch) ──────────────────────────────────────────────────────
app.post(`${BASE}/runs`, requireSettlementPerm("settlements.pay"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const body = await c.req.json();

    const idempotencyKey = String(body.idempotencyKey || "").trim();
    const method = String(body.method || "Cash");
    const effectiveDate = body.effectiveDate
      ? String(body.effectiveDate).slice(0, 10)
      : jamaicaToday();
    // The day the money moved, so each one is matched to its bank line. A day still to come is today.
    const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) && effectiveDate <= jamaicaToday() ? effectiveDate : undefined;
    const rowsIn: unknown[] = Array.isArray(body.rows) ? body.rows : [];
    const runKind = String(body.kind || "pay") === "collect" ? "collect" : "pay";
    const runReference = String(body.reference || "").trim() || undefined;

    if (!idempotencyKey) {
      return c.json({ error: "idempotencyKey is required" }, 400);
    }
    if (rowsIn.length === 0) {
      return c.json({ error: "rows[] is required" }, 400);
    }
    // Same rule as a single payout (PAY-08): non-cash money needs its transfer reference.
    if (runKind === "pay" && method.trim().toLowerCase() !== "cash" && !String(body.reference || "").trim()) {
      return c.json({
        error: "REFERENCE_REQUIRED",
        message: "Add the transfer reference for a bank or card payout.",
      }, 400);
    }

    const { data: existingRun } = await sb()
      .from("settlement_runs")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existingRun) {
      const { data: runRows } = await sb()
        .from("settlement_run_rows")
        .select("*")
        .eq("run_id", existingRun.id);
      return c.json({ success: true, idempotent: true, run: existingRun, rows: runRows || [] });
    }

    // Asked once for the whole batch, before anything is saved (rule 26).
    const otherMoney = otherMoneyIds(body.otherMoney);
    if (runKind === "collect") {
      const drivers = [...new Set(rowsIn.map((x) => String((x as Record<string, unknown>)?.driverId || "").trim()).filter(Boolean))];
      await assertNoticesAnswered(organizationId, drivers, otherMoney);
    }

    const { data: run, error: runErr } = await sb()
      .from("settlement_runs")
      .insert({
        organization_id: organizationId,
        actor_id: user.userId,
        method,
        effective_date: effectiveDate,
        status: "processing",
        idempotency_key: idempotencyKey,
        metadata: {
          kind: runKind,
          reference: body.reference ? String(body.reference) : null,
        },
      })
      .select("*")
      .single();
    if (runErr) throw new Error(runErr.message);

    const outRows: Record<string, unknown>[] = [];
    const savedIds: string[] = [];
    let posted = 0;
    let failed = 0;

    for (let i = 0; i < rowsIn.length; i++) {
      const raw = rowsIn[i] as Record<string, unknown>;
      const driverId = String(raw.driverId || "").trim();
      const weekAnchor = String(raw.weekAnchor || raw.periodAnchor || "").slice(0, 10);
      const amount = Number(raw.amount);
      const expectedOutstanding = Number(raw.expectedOutstanding);
      const rowKey = `${idempotencyKey}:row:${i}`;

      let rowStatus = "pending";
      let errorMessage: string | null = null;
      let movementId: string | null = null;

      try {
        if (!driverId || !/^\d{4}-\d{2}-\d{2}$/.test(weekAnchor)) {
          throw new SettlementCommandError("INVALID_ROW", "driverId and weekAnchor required", 400);
        }
        const reason = raw.reason != null ? String(raw.reason).trim() || undefined : undefined;
        // The same checks as one at a time: one waiting payout per week, and the approval limit (F-10).
        const { movement } = runKind === "pay"
          ? await recordPayout(moneyContext(c, organizationId), {
            driverId,
            weekAnchor,
            amount,
            method,
            reference: runReference,
            reason,
            idempotencyKey: rowKey,
            skipRematch: true,
            paidOn,
            expectedOutstanding,
          })
          : await recordCollect(moneyContext(c, organizationId), {
            driverId,
            weekAnchor,
            amount,
            method,
            reference: runReference,
            reason,
            idempotencyKey: rowKey,
            skipRematch: true,
            paidOn,
            expectedOutstanding: Number.isFinite(expectedOutstanding) ? expectedOutstanding : undefined,
            otherMoney,
          });
        movementId = String(movement.id);
        savedIds.push(movementId);
        rowStatus = "posted";
        posted++;
      } catch (e) {
        failed++;
        rowStatus = "failed";
        errorMessage = e instanceof Error ? e.message : String(e);
      }

      const { data: rr } = await sb()
        .from("settlement_run_rows")
        .insert({
          run_id: run.id,
          driver_id: driverId || "unknown",
          period_anchor: /^\d{4}-\d{2}-\d{2}$/.test(weekAnchor) ? weekAnchor : effectiveDate,
          amount_minor: toMinor(Number.isFinite(amount) ? amount : 0),
          status: rowStatus,
          error_message: errorMessage,
          movement_id: movementId,
        })
        .select("*")
        .single();
      if (rr) outRows.push(rr as Record<string, unknown>);
    }

    if (savedIds.length && method.trim().toLowerCase() !== "cash") await rematchBankLines(organizationId, savedIds);

    const finalStatus =
      failed === 0 ? "completed" : posted === 0 ? "failed" : "partial";
    await sb()
      .from("settlement_runs")
      .update({
        status: finalStatus,
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id);

    return c.json({
      success: true,
      runId: run.id,
      run: { ...run, status: finalStatus },
      rows: outRows,
      summary: { posted, failed, total: rowsIn.length },
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── GET /runs/:runId ────────────────────────────────────────────────────────
app.get(`${BASE}/runs/:runId`, requirePermission("transactions.view"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const runId = c.req.param("runId");

    const { data: run, error } = await sb()
      .from("settlement_runs")
      .select("*")
      .eq("id", runId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!run) return c.json({ error: "RUN_NOT_FOUND" }, 404);

    const { data: rows } = await sb()
      .from("settlement_run_rows")
      .select("*")
      .eq("run_id", runId)
      .order("created_at", { ascending: true });

    return c.json({ success: true, run, rows: rows || [] });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── POST /:movementId/approve ───────────────────────────────────────────────
app.post(`${BASE}/:movementId/approve`, requireSettlementPerm("settlements.approve"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const organizationId = orgOrResp;
    const user = c.get("rbacUser") as RbacUser;
    const { assertMfaIfRequired } = await import("./team_staff_service.ts");
    const mfaBlock = await assertMfaIfRequired(
      (await import("./service_client.ts")).getServiceClient(),
      organizationId,
      user.userId,
    );
    if (mfaBlock) return c.json({ error: mfaBlock }, 403);
    const movementId = c.req.param("movementId");
    const body = await c.req.json();
    const decision = String(body.decision || "").toLowerCase();
    const note = body.note ? String(body.note) : undefined;

    if (decision !== "approved" && decision !== "rejected") {
      return c.json({ error: "decision must be approved or rejected" }, 400);
    }

    const { data: movement, error } = await sb()
      .from("settlement_movements")
      .select("*")
      .eq("id", movementId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!movement) return c.json({ error: "MOVEMENT_NOT_FOUND" }, 404);
    if (String(movement.approval_state) !== "pending" || String(movement.status) !== "pending") {
      throw new SettlementCommandError("ALREADY_ANSWERED", "This payout was already answered. Refresh to see it.", 409);
    }

    const driverId = String(movement.driver_id);
    await finishWalletRecords(organizationId, driverId);
    const weekAnchor = String(movement.period_anchor).slice(0, 10);
    // Claim period before posting/voiding so approve cannot race a concurrent pay.
    const periodForLock = await loadPeriodDb(driverId, weekAnchor, organizationId);
    assertMovementAllowed({
      weekAnchor,
      period: periodGateFromRow(periodForLock),
    });
    if (periodForLock) {
      await assertFrozenPeriodHashIntact(
        periodForLock as Parameters<typeof assertFrozenPeriodHashIntact>[0],
      );
    }
    await assertFinancePeriodNotLocked(organizationId, weekAnchor);
    const { loadSettlementApprovalThreshold, anotherApproverExists } = await import(
      "./settlement_approval_settings.ts"
    );
    const approvalThreshold = await loadSettlementApprovalThreshold(organizationId);
    const amountMajor = Math.abs(Number(movement.amount_minor) || 0) / 100;
    const secondApprover = await anotherApproverExists(organizationId);
    const selfApproval = String(movement.actor_id || "") === String(user.userId);
    if (
      decision === "approved" &&
      secondApprover &&
      selfApproval &&
      requiresApproval(amountMajor, approvalThreshold)
    ) {
      return c.json(
        { error: "SELF_APPROVAL", message: "Someone else has to approve this." },
        403,
      );
    }
    const observedVersion = Number(periodForLock?.row_version) || 1;
    await claimPeriodWriteLock(driverId, weekAnchor, organizationId, observedVersion);

    // An approved bank payout still waits for the bank, like a smaller one; only cash is paid at once (F-04).
    const paidNow = String(movement.method || "").trim().toLowerCase() === "cash";
    const { data: updated, error: updErr } = await sb()
      .from("settlement_movements")
      .update({
        approval_state: decision,
        status: decision === "rejected" ? "void" : paidNow ? "posted" : "pending",
        metadata: {
          ...((movement.metadata as Record<string, unknown>) || {}),
          approvalNote: note || null,
          approvedBy: user.userId,
          approvedAt: new Date().toISOString(),
          soleApprover: secondApprover ? false : true,
          approvalThreshold,
          // Cleared once the wallet record below is saved; if it isn't, the next look at this week finishes it.
          ...(movement.source_transaction_id && (decision === "rejected" || paidNow) ? { walletPending: true } : {}),
        },
      })
      .eq("id", movementId)
      .eq("approval_state", "pending")
      .select("*")
      .maybeSingle();
    if (updErr) throw new Error(updErr.message);
    if (!updated) {
      throw new SettlementCommandError("ALREADY_ANSWERED", "This payout was already answered. Refresh to see it.", 409);
    }

    // Approved cash: its wallet record counts now.
    const txId = updated.source_transaction_id
      ? String(updated.source_transaction_id)
      : null;
    if (txId && (decision === "rejected" || paidNow)) {
      try {
        const tx = await kv.get(`transaction:${txId}`);
        if (tx && typeof tx === "object") {
          const next = {
            ...(tx as Record<string, unknown>),
            status: decision === "rejected" ? "Rejected" : "Completed",
            isReconciled: decision !== "rejected",
          };
          await kv.set(`transaction:${txId}`, stampOrg(next, c));
          await syncPeriodCashFromTransactions(driverId, weekAnchor);
        }
        await markWalletDone(organizationId, [movementId]);
      } catch (walletErr) {
        console.error("[settlement] answer saved; wallet record not finished yet", movementId, walletErr);
      }
    }

    if (decision === "approved") await rematchBankLines(organizationId, [movementId]);
    const period = await getDriverFinancialPeriodDetail(driverId, weekAnchor);
    return c.json({
      success: true,
      movement: mapMovement(updated as Record<string, unknown>),
      period: mapPeriod(period),
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

/** Phase 4: one queue read model — server filter/sort/page/aggregate in minor units. */
app.get(`${BASE}/queue`, requirePermission("transactions.view"), async (c) => {
  try {
    // M-4: fail-closed tenant scope. Without an org, the period list queries run
    // unscoped and leak every tenant's settlement rows — refuse instead.
    const orgId = getOrgId(c);
    if (!orgId) {
      return c.json(
        { error: "ORG_REQUIRED", message: "organizationId is required for the settlement queue" },
        400,
      );
    }
    await finishWalletRecordsQuietly(orgId);
    const view = (c.req.query("view") || "collect") as "collect" | "pay" | "reconciled";
    const groupBy = (c.req.query("groupBy") || "week") as "driver" | "week";
    const periodStart = c.req.query("periodStart") || c.req.query("weekFrom") || undefined;
    const periodEnd = c.req.query("periodEnd") || c.req.query("weekTo") || undefined;
    const minAmount = c.req.query("minAmount") ? Number(c.req.query("minAmount")) : undefined;
    const search = (c.req.query("search") || "").trim().toLowerCase();
    const ageBucket = c.req.query("ageBucket") || undefined;
    const serviceLineRaw = c.req.query("serviceLine");
    const serviceLine =
      serviceLineRaw === "rush_delivery" || serviceLineRaw === "rideshare"
        ? serviceLineRaw
        : undefined;
    const page = Math.max(1, Number(c.req.query("page") || 1));
    const pageSize = Math.min(Math.max(Number(c.req.query("pageSize") || 50), 1), 200);
    const sort = c.req.query("sort") || "age_desc";
    // M-3: page from SQL — never load limit:2000 then filter/slice in memory.
    const offset = (page - 1) * pageSize;
    // Search/ageBucket stay light post-filters; over-fetch a small window when needed.
    const needsPostFilter = Boolean(search || ageBucket);
    const sqlLimit = needsPostFilter ? Math.min(pageSize * 3, 300) : pageSize;
    const sqlOffset = needsPostFilter ? 0 : offset;

    const {
      listCompanyOwesPeriods,
      listDriverOwesPeriods,
      listCashHeldPeriods,
      listReconciledSettlementPeriods,
      aggregateCompanyOwesPeriods,
      aggregateDriverOwesPeriods,
      aggregateCashHeldPeriods,
    } = await import("./driver_financial_periods.ts");

    const opts = {
      periodStart,
      periodEnd,
      minAmount,
      limit: sqlLimit,
      offset: sqlOffset,
      sort,
      organizationId: orgId,
      serviceLine,
    };

    type RawRow = {
      driverId: string;
      driverName?: string;
      periodAnchor: string;
      periodEnd: string;
      amountOwedMinor: number;
      amountOwed: number;
      settlementAmount?: number;
      settlementPaid?: number;
      cashCollected?: number;
      cashReturned?: number;
      cashStillHeld?: number;
      tripCount?: number;
      settlementStatus?: string;
      fuelFinalized?: boolean;
      periodFrozen?: boolean;
      moneyUnlocked?: boolean;
      collectKind?: string;
      overpaidAmount?: number;
      cashSourceMismatch?: number;
      metadata?: Record<string, unknown> | null;
      earningsGross?: number;
      driverShare?: number;
      fleetShare?: number;
      driverSharePercent?: number;
      fuelDeduction?: number;
      fuelFleetShare?: number;
      tollChargedToDriver?: number;
      tollCashSpend?: number;
      cashWrittenOff?: number;
      payoutNet?: number;
      tipsPaidToDriver?: number;
      tipsWithheld?: number;
    };

    let raw: RawRow[] = [];
    if (view === "pay") {
      const rows = await listCompanyOwesPeriods(opts);
      raw = rows.map((r) => {
        // settlement_amount is already residual (gross − settlement_paid). Do not subtract paid again.
        const owed = companyOwesResidual(Number(r.settlementAmount) || 0);
        return {
          driverId: r.driverId,
          periodAnchor: r.periodAnchor,
          periodEnd: r.periodEnd,
          amountOwed: owed,
          amountOwedMinor: toMinor(owed),
          settlementAmount: r.settlementAmount,
          settlementPaid: r.settlementPaid,
          cashCollected: r.cashCollected,
          cashStillHeld: r.cashStillHeld,
          tripCount: r.tripCount,
          settlementStatus: r.settlementStatus,
          fuelFinalized: r.fuelFinalized,
          periodFrozen: r.periodFrozen === true,
          moneyUnlocked: r.moneyUnlocked === true,
          overpaidAmount: r.overpaidAmount,
          metadata: r.metadata ?? null,
        };
      });
    } else if (view === "reconciled") {
      const rows = await listReconciledSettlementPeriods(opts);
      raw = rows.map((r) => ({
        driverId: r.driverId,
        periodAnchor: r.periodAnchor,
        periodEnd: r.periodEnd,
        amountOwed: 0,
        amountOwedMinor: 0,
        settlementAmount: r.settlementAmount,
        settlementPaid: r.settlementPaid,
        cashCollected: r.cashCollected,
        cashReturned: (r as { cashReturned?: number }).cashReturned,
        cashStillHeld: r.cashStillHeld,
        tripCount: r.tripCount,
        settlementStatus: r.settlementStatus,
        fuelFinalized: r.fuelFinalized,
        periodFrozen: r.periodFrozen === true,
        moneyUnlocked: r.moneyUnlocked === true,
        overpaidAmount: r.overpaidAmount,
        cashSourceMismatch: r.cashSourceMismatch,
        // Rich fields for ReconciledTable — avoid a second legacy list query (R-9).
        earningsGross: r.earningsGross,
        driverShare: r.driverShare,
        fleetShare: r.fleetShare,
        driverSharePercent: r.driverSharePercent,
        fuelDeduction: r.fuelDeduction,
        fuelFleetShare: r.fuelFleetShare,
        tollChargedToDriver: r.tollChargedToDriver,
        tollCashSpend: r.tollCashSpend,
        cashWrittenOff: r.cashWrittenOff,
        payoutNet: (r as { payoutNet?: number }).payoutNet,
        tipsPaidToDriver: r.tipsPaidToDriver,
        tipsWithheld: r.tipsWithheld,
        metadata: (r as { metadata?: Record<string, unknown> | null }).metadata ?? null,
      }));
    } else {
      const [owes, held] = await Promise.all([
        listDriverOwesPeriods(opts),
        listCashHeldPeriods(opts),
      ]);
      const byKey = new Map<string, RawRow>();
      for (const r of held) {
        const owed = Math.max(0, Number(r.amountOwed) || Number(r.cashStillHeld) || 0);
        byKey.set(`${r.driverId}|${r.periodAnchor}`, {
          driverId: r.driverId,
          periodAnchor: r.periodAnchor,
          periodEnd: r.periodEnd,
          amountOwed: owed,
          amountOwedMinor: toMinor(owed),
          settlementAmount: r.settlementAmount,
          settlementPaid: r.settlementPaid,
          cashCollected: r.cashCollected,
          cashReturned: r.cashReturned,
          cashStillHeld: r.cashStillHeld,
          tripCount: r.tripCount,
          settlementStatus: r.settlementStatus,
          fuelFinalized: r.fuelFinalized,
          periodFrozen: r.periodFrozen === true,
          moneyUnlocked: r.moneyUnlocked === true,
          collectKind: "cash_held",
          overpaidAmount: r.overpaidAmount,
          cashSourceMismatch: r.cashSourceMismatch,
          metadata: r.metadata ?? null,
        });
      }
      for (const r of owes) {
        const owed = Math.max(0, Number(r.amountOwed) || Math.abs(Number(r.settlementAmount) || 0));
        byKey.set(`${r.driverId}|${r.periodAnchor}`, {
          driverId: r.driverId,
          periodAnchor: r.periodAnchor,
          periodEnd: r.periodEnd,
          amountOwed: owed,
          amountOwedMinor: toMinor(owed),
          settlementAmount: r.settlementAmount,
          settlementPaid: r.settlementPaid,
          cashCollected: r.cashCollected,
          cashReturned: r.cashReturned,
          cashStillHeld: r.cashStillHeld,
          tripCount: r.tripCount,
          settlementStatus: r.settlementStatus,
          fuelFinalized: r.fuelFinalized,
          periodFrozen: r.periodFrozen === true,
          moneyUnlocked: r.moneyUnlocked === true,
          collectKind: "driver_owes",
          overpaidAmount: r.overpaidAmount,
          cashSourceMismatch: r.cashSourceMismatch,
          metadata: r.metadata ?? null,
        });
      }
      raw = [...byKey.values()];
    }

    // P-3: targeted driver-name fetch for page ids only (not full driver: prefix scan).
    try {
      const ids = [...new Set(raw.map((r) => r.driverId).filter(Boolean))];
      const nameById = new Map<string, string>();
      await Promise.all(
        ids.map(async (id) => {
          try {
            const d = (await kv.get(`driver:${id}`)) as { name?: string } | null;
            if (d?.name) nameById.set(id, String(d.name));
          } catch {
            /* ignore */
          }
        }),
      );
      for (const r of raw) {
        r.driverName = nameById.get(r.driverId) || r.driverId;
      }
    } catch {
      /* ignore */
    }

    const now = new Date();
    const daysOverdue = (periodEnd: string) => {
      const end = String(periodEnd || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return 0;
      const ms = now.getTime() - new Date(`${end}T12:00:00`).getTime();
      return Math.max(0, Math.floor(ms / 86_400_000));
    };
    const bucketOf = (d: number): "0-30" | "31-60" | "61-90" | "90+" => {
      if (d <= 30) return "0-30";
      if (d <= 60) return "31-60";
      if (d <= 90) return "61-90";
      return "90+";
    };

    let filtered = raw.filter((r) => {
      if (search) {
        const hay = `${r.driverName || ""} ${r.driverId} ${r.periodAnchor}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      if (ageBucket) {
        if (bucketOf(daysOverdue(r.periodEnd)) !== ageBucket) return false;
      }
      return true;
    });

    // SQL already ordered; only re-sort when post-filter mixed two collect sources.
    if (view === "collect" || needsPostFilter) {
      if (sort === "age_desc") {
        filtered.sort((a, b) => daysOverdue(b.periodEnd) - daysOverdue(a.periodEnd));
      } else if (sort === "amount_desc") {
        filtered.sort((a, b) => b.amountOwedMinor - a.amountOwedMinor);
      } else {
        filtered.sort((a, b) => String(b.periodAnchor).localeCompare(String(a.periodAnchor)));
      }
    }

    // N-7: byAge/byDriver removed — they were page-window scoped and unused by the desk.
    let rowsOut: unknown[] = filtered;
    if (groupBy === "driver") {
      const groups = new Map<string, {
        driverId: string;
        driverName?: string;
        amountOwedMinor: number;
        amountOwed: number;
        weekCount: number;
        oldestPeriodEnd: string;
        periodAnchor: string;
        periodEnd: string;
        agingBucket: string;
        children: RawRow[];
      }>();
      for (const r of filtered) {
        const g = groups.get(r.driverId) || {
          driverId: r.driverId,
          driverName: r.driverName,
          amountOwedMinor: 0,
          amountOwed: 0,
          weekCount: 0,
          oldestPeriodEnd: r.periodEnd,
          periodAnchor: r.periodAnchor,
          periodEnd: r.periodEnd,
          agingBucket: bucketOf(daysOverdue(r.periodEnd)),
          children: [] as RawRow[],
        };
        g.amountOwedMinor += r.amountOwedMinor;
        g.amountOwed += r.amountOwed;
        g.weekCount += 1;
        g.children.push(r);
        if (String(r.periodEnd) < String(g.oldestPeriodEnd)) {
          g.oldestPeriodEnd = r.periodEnd;
          g.agingBucket = bucketOf(daysOverdue(r.periodEnd));
        }
        groups.set(r.driverId, g);
      }
      rowsOut = [...groups.values()].sort(
        (a, b) => daysOverdue(b.oldestPeriodEnd) - daysOverdue(a.oldestPeriodEnd),
      );
    }

    // Post-filter / collect-merge / groupBy need a final slice; pure SQL pages do not.
    const mustSlice =
      needsPostFilter || groupBy === "driver" || view === "collect";
    let pageRows: unknown[];
    let total: number;
    let hasMore: boolean;
    if (mustSlice) {
      const start =
        view === "collect" && !needsPostFilter && groupBy !== "driver"
          ? 0
          : (page - 1) * pageSize;
      pageRows = rowsOut.slice(start, start + pageSize);
      hasMore =
        start + pageSize < rowsOut.length ||
        (view === "collect" && raw.length >= sqlLimit) ||
        (needsPostFilter && raw.length >= sqlLimit);
    } else {
      pageRows = rowsOut;
      hasMore = raw.length >= sqlLimit;
    }

    const amountDisplayedMinor = (pageRows as RawRow[]).reduce(
      (s, r) => s + (Number(r.amountOwedMinor) || 0),
      0,
    );

    // C-4: query-scoped totals (not page sum). Search/age still use filtered window.
    let totalsAmountOwedMinor = filtered.reduce((s, r) => s + r.amountOwedMinor, 0);
    let totalsRowCount = filtered.length;
    if (!needsPostFilter && !search && !ageBucket) {
      try {
        if (view === "pay") {
          const agg = await aggregateCompanyOwesPeriods(opts);
          totalsAmountOwedMinor = agg.amountOwedMinor;
          totalsRowCount = agg.count;
        } else if (view === "collect") {
          const [owesAgg, heldAgg] = await Promise.all([
            aggregateDriverOwesPeriods(opts),
            aggregateCashHeldPeriods(opts),
          ]);
          totalsAmountOwedMinor = owesAgg.amountOwedMinor + heldAgg.amountOwedMinor;
          totalsRowCount = owesAgg.count + heldAgg.count;
        }
      } catch (aggErr) {
        console.warn(
          "[settlements/queue] aggregate totals failed, using page window:",
          aggErr instanceof Error ? aggErr.message : String(aggErr),
        );
      }
    }
    total = totalsRowCount;

    return c.json({
      success: true,
      rows: pageRows,
      totals: {
        amountOwedMinor: totalsAmountOwedMinor,
        amountDisplayedMinor,
        rowCount: totalsRowCount,
      },
      page: {
        total,
        hasMore,
        truncated: false,
        page,
        pageSize,
      },
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

/** Phase 4: movements list for Done/Awaiting tabs. */
app.get(`${BASE}/movements`, requirePermission("transactions.view"), async (c) => {
  try {
    const orgId = getOrgId(c);
    if (!orgId) {
      return c.json({ success: true, rows: [], page: { total: 0, hasMore: false } });
    }
    const periodStart = c.req.query("periodStart") || c.req.query("weekFrom");
    const periodEnd = c.req.query("periodEnd") || c.req.query("weekTo");
    const kind = c.req.query("kind");
    const approvalState = c.req.query("approvalState");
    const limit = Math.min(Math.max(Number(c.req.query("pageSize") || 100), 1), 500);

    let q = sb()
      .from("settlement_movements")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (periodStart) q = q.gte("period_anchor", periodStart);
    if (periodEnd) q = q.lte("period_anchor", periodEnd);
    if (kind && kind !== "all") q = q.eq("kind", kind);
    if (approvalState) q = q.eq("approval_state", approvalState);
    // A payout reversed before anyone approved it keeps "pending": it is not waiting any more.
    if (approvalState === "pending") q = q.eq("status", "pending");

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data || []).map((r) => mapMovement(r as Record<string, unknown>));
    // Same name hydrate as /queue — settlement_movements has driver_id only.
    try {
      const ids = [...new Set(rows.map((r) => String(r.driverId || "")).filter(Boolean))];
      const nameById = new Map<string, string>();
      await Promise.all(
        ids.map(async (id) => {
          try {
            const d = (await kv.get(`driver:${id}`)) as { name?: string } | null;
            if (d?.name) nameById.set(id, String(d.name));
          } catch {
            /* ignore */
          }
        }),
      );
      for (const r of rows) {
        const id = String(r.driverId || "");
        (r as { driverName?: string }).driverName = nameById.get(id) || id;
      }
    } catch {
      /* ignore */
    }
    return c.json({
      success: true,
      rows,
      page: { total: rows.length, hasMore: rows.length >= limit },
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── Bank transfers from drivers (docs/plans/driver-bank-payments.md) ─────────
const TRANSFERS = `${PAY_HTTP_PREFIX}/driver-payments`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function transferId(c: Context): string {
  const id = String(c.req.param("id") || "");
  if (!UUID_RE.test(id)) throw new SettlementCommandError("PAYMENT_NOT_FOUND", "That driver payment was not found.", 404);
  return id;
}

/** Money the company holds for drivers. */
app.get(`${TRANSFERS}/kept`, requirePermission("transactions.view"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    return c.json({ success: true, items: await listKeptMoney(orgOrResp, c.req.query("driverId") || undefined) });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${TRANSFERS}/:id/use-kept`, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const body = await c.req.json().catch(() => ({}));
    const result = await useKeptMoney(moneyContext(c, orgOrResp), transferId(c), {
      week: String(body.weekAnchor || "").slice(0, 10),
      amount: Number(body.amount),
      seenKept: Number(body.seenKept),
      owed: Number(body.expectedOutstanding),
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${TRANSFERS}/:id/given-back`, requireSettlementPerm("settlements.pay"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const ctx = moneyContext(c, orgOrResp);
    const body = await c.req.json().catch(() => ({}));
    const result = await driverMoney("give_back", {
      org: orgOrResp,
      actor: ctx.actorId,
      paymentId: transferId(c),
      amountMinor: toMinor(Number(body.amount)),
      seenKeptMinor: toMinor(Number(body.seenKept)),
      reason: String(body.reason || "").slice(0, 300),
    });
    return c.json({ success: true, kept: fromMinor(Number(result.keptMinor) || 0) });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${TRANSFERS}/:id/reverse`, requireSettlementPerm("settlements.reverse"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const body = await c.req.json().catch(() => ({}));
    const { already } = await reverseTransfer(moneyContext(c, orgOrResp), transferId(c), String(body.reason || "").trim());
    return c.json({ success: true, ...(already ? { idempotent: true } : {}) });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

// ── "I sent it" from drivers ─────────────────────────────────────────────────
const NOTICES = `${PAY_HTTP_PREFIX}/driver-payment-notices`;

/** Waiting messages, the account they paid into, and whether that account changed lately. */
app.get(NOTICES, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const [items, into, accountChange] = await Promise.all([listNotices(orgOrResp), payAccountLabel(orgOrResp), payAccountChange(orgOrResp)]);
    return c.json({ success: true, items, into, accountChange });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.get(`${NOTICES}/:id`, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    return c.json({ success: true, ...(await noticeNow(orgOrResp, c.req.param("id") || "")) });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${NOTICES}/:id/received`, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const body = await c.req.json().catch(() => ({}));
    const weeks = Array.isArray(body.weeks) ? (body.weeks as Record<string, unknown>[]) : [];
    const r = await receiveNotice(moneyContext(c, orgOrResp), c.req.param("id") || "", {
      amount: Number(body.amount),
      kept: Number(body.kept || 0),
      acceptAmount: body.acceptAmount === true,
      weeks: weeks.map((w) => ({
        week: String(w?.week || "").slice(0, 10),
        amount: Number(w?.amount),
        owed: Number(w?.owed),
        rowVersion: w?.rowVersion == null ? undefined : Number(w.rowVersion),
      })),
    });
    return c.json({ success: true, paymentId: r.paymentId, ...(r.caughtUp ? {} : { updating: true }) });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

app.post(`${NOTICES}/:id/not-received`, requireSettlementPerm("settlements.collect"), async (c) => {
  try {
    const orgOrResp = await requireOrgId(c);
    if (typeof orgOrResp !== "string") return orgOrResp;
    const body = await c.req.json().catch(() => ({}));
    await declineNotice(moneyContext(c, orgOrResp), c.req.param("id") || "", String(body.reason || ""));
    return c.json({ success: true });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

/** N-6: NULL-org period rows are invisible on every queue — surface count for ops. */
app.get(`${BASE}/health`, requirePermission("transactions.view"), async (c) => {
  try {
    const { count: totalPeriods, error: totalErr } = await sb()
      .from("driver_financial_periods")
      .select("id", { count: "exact", head: true });
    if (totalErr) throw new Error(totalErr.message);

    const { count: nullOrgPeriodCount, error: nullErr } = await sb()
      .from("driver_financial_periods")
      .select("id", { count: "exact", head: true })
      .is("organization_id", null);
    if (nullErr) throw new Error(nullErr.message);

    let sampleDriverIds: string[] = [];
    if ((nullOrgPeriodCount || 0) > 0) {
      const { data: samples } = await sb()
        .from("driver_financial_periods")
        .select("driver_id")
        .is("organization_id", null)
        .limit(40);
      const seen = new Set<string>();
      for (const r of samples || []) {
        const id = String((r as { driver_id?: string }).driver_id || "").trim();
        if (id && !seen.has(id)) {
          seen.add(id);
          sampleDriverIds.push(id);
          if (sampleDriverIds.length >= 20) break;
        }
      }
    }

    return c.json({
      success: true,
      nullOrgPeriodCount: nullOrgPeriodCount || 0,
      totalPeriods: totalPeriods || 0,
      sampleDriverIds,
    });
  } catch (e) {
    return commandErrorResponse(c, e);
  }
});

export default app;
