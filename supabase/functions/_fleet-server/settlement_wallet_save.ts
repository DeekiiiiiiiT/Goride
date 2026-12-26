/**
 * Log cash and payouts saved as a wallet record (POST /transactions) go through the same money
 * steps as the settlement desk, so there is no side door around the checks
 * (docs/plans/driver-bank-payments.md §9).
 */
import * as kv from "./kv_store.tsx";
import { movementKindForCashTx } from "./settlement_cash_mirror.ts";
import { isSettlementMirrorTransaction, unmirrorSettlementTransaction } from "./settlement_transactions.ts";
import { getServiceClient } from "./service_client.ts";
import { SettlementCommandError, toMinor } from "./settlement_commands.ts";
import {
  clearPayout,
  jamaicaToday,
  loadPeriodDb,
  otherMoneyIds,
  recordCollect,
  recordPayout,
  transferOfMovement,
  walletStatusFor,
  type MoneyContext,
} from "./settlement_money_actions.ts";
import {
  assertFinancePeriodNotLocked,
  assertPeriodNotFrozen,
  periodGateFromRow,
} from "./settlement_period_freeze.ts";

type Row = Record<string, unknown>;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const day = (v: unknown) => String(v || "").slice(0, 10);
const weekOf = (tx: Row) => day((tx.metadata as Row | undefined)?.workPeriodStart);
const word = (v: unknown) => String(v || "").trim().toLowerCase();
const cleared = (tx: Row) => ["completed", "verified"].includes(word(tx.status));
const undone = (tx: Row) => ["reversed", "void", "cancelled", "canceled"].includes(word(tx.status));

function moneyKind(tx: Row): "collect" | "pay" | null {
  if (tx.category === "Cash Collection") return "collect";
  if (tx.category === "Driver Payouts") return "pay";
  return null;
}

async function movementOfTx(organizationId: string, txId: string): Promise<Row | null> {
  const { data, error } = await getServiceClient()
    .from("settlement_movements")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("source_transaction_id", txId)
    .in("kind", ["collect", "pay"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Row | null;
}

/** A record a bank payment proves is changed from the bank payment, never behind its back. */
async function assertNotOnBankLine(organizationId: string, movement: Row): Promise<void> {
  const id = String(movement.id);
  if (movement.kind === "collect") {
    if (!(await transferOfMovement(organizationId, id))) return;
    throw new SettlementCommandError(
      "IN_TRANSFER",
      "This is part of one bank transfer. Reverse the whole transfer in Driver Settlements.",
      409,
    );
  }
  const { data, error } = await getServiceClient()
    .from("fleet_statement_lines")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("link_type", "driver_payout")
    .eq("link_id", id)
    .limit(1);
  if (error) throw new Error(error.message);
  if ((data || []).length) {
    throw new SettlementCommandError(
      "ON_BANK_LINE",
      "This payout is linked to a bank payment. Reverse it in Driver Settlements, or unlink it in Bank & Cards first.",
      409,
    );
  }
}

async function assertWeekOpen(organizationId: string, driverId: string, week: string): Promise<void> {
  if (!YMD.test(week)) return;
  await assertFinancePeriodNotLocked(organizationId, week);
  const row = await loadPeriodDb(driverId, week, organizationId);
  if (row) assertPeriodNotFrozen(periodGateFromRow(row));
}

/**
 * Saves the record through the money steps when that is what it is. Null = an ordinary save.
 * `previous` is the record already saved under this id, if any.
 */
export async function saveDriverMoneyRecord(ctx: MoneyContext, tx: Row, previous: Row | null): Promise<Row | null> {
  const org = ctx.organizationId;
  const id = String(tx.id || "");
  const kind = moneyKind(tx);
  // An answer to the "They said they sent money" step, never part of the record itself.
  const otherMoney = otherMoneyIds(tx.otherMoney);
  delete tx.otherMoney;
  const saved = async () => (await kv.get(`transaction:${id}`)) as Row;

  if (!previous) {
    const week = weekOf(tx);
    if (!kind || !YMD.test(week)) return null;
    const paid = day(tx.date);
    const common = {
      driverId: String(tx.driverId || "").trim(),
      weekAnchor: week,
      amount: Math.abs(Number(tx.amount)),
      method: String(tx.paymentMethod || "Cash"),
      reference: tx.referenceNumber ? String(tx.referenceNumber) : undefined,
      reason: tx.description ? String(tx.description) : undefined,
      idempotencyKey: `log_cash_mirror:${id}`,
      paidOn: YMD.test(paid) && paid <= jamaicaToday() ? paid : undefined,
      walletRecord: tx,
    };
    const result = kind === "collect" ? await recordCollect(ctx, { ...common, otherMoney }) : await recordPayout(ctx, common);
    // A payment whose wallet record is still on its way is saved all the same.
    return (await saved()) || { ...tx, status: result.movement.status === "pending" ? "Pending" : "Completed" };
  }

  const was = moneyKind(previous);
  if (!was) return null;
  const movement = await movementOfTx(org, id);
  if (!movement || movement.status === "void") return null;

  const sameMoney =
    kind === was &&
    toMinor(Math.abs(Number(tx.amount))) === Number(movement.amount_minor) &&
    String(tx.driverId || "") === String(movement.driver_id) &&
    (weekOf(tx) || day(movement.period_anchor)) === day(movement.period_anchor);

  if (movement.status === "pending") {
    if (undone(tx)) {
      await assertWeekOpen(org, String(movement.driver_id), day(movement.period_anchor));
      return null;
    }
    if (!sameMoney) {
      throw new SettlementCommandError("PAYOUT_WAITING", "This payout is waiting. Reverse it, then pay the right amount.", 409);
    }
    if (!cleared(tx)) return null;
    await clearPayout(ctx, { movementId: String(movement.id), idempotencyKey: `verify:${id}` });
    return await saved();
  }

  if (kind && kind !== was && !undone(tx)) {
    throw new SettlementCommandError("INVALID_REQUEST", "Undo this payment first, then log the right kind.", 409);
  }
  if (undone(tx) || !sameMoney) {
    await assertNotOnBankLine(org, movement);
    await assertWeekOpen(org, String(movement.driver_id), day(movement.period_anchor));
    if (!undone(tx) && weekOf(tx)) await assertWeekOpen(org, String(tx.driverId || ""), weekOf(tx));
  }
  if (!kind && !movementKindForCashTx(tx)) {
    // It is not driver money any more, so its payment stops counting and no bank line can be matched to it.
    await voidMovement(ctx, movement, "The wallet record was changed to something else");
    // Roam's own note alone makes a record count as cash returned, so it can't stay.
    if (tx.description) {
      tx.description = String(tx.description).replace(/cash (payment|collection) from driver/gi, "Changed from a driver payment");
    }
    // The week adds up its own copy of cash records, so the old copy goes too.
    if (!isSettlementMirrorTransaction(tx)) await unmirrorSettlementTransaction(id);
  } else if (String(tx.driverId || "") !== String(movement.driver_id)) {
    // Moved to another driver: the first driver's copy goes, and the save writes the new one.
    await unmirrorSettlementTransaction(id);
  }
  if (kind && ["", "pending"].includes(word(tx.status))) {
    // The edit window sends a bank payment as waiting. This one already counts, and a correction keeps it so.
    Object.assign(tx, cleared(previous) ? { status: previous.status, isReconciled: true } : walletStatusFor(movement));
  }
  return null;
}

/** Before a wallet record is deleted: refuse when a bank payment or a closed week holds it. */
export async function assertWalletRecordDeletable(organizationId: string, tx: Row): Promise<void> {
  if (!moneyKind(tx)) return;
  const movement = await movementOfTx(organizationId, String(tx.id || ""));
  if (!movement || movement.status === "void") return;
  await assertNotOnBankLine(organizationId, movement);
  await assertWeekOpen(organizationId, String(movement.driver_id), day(movement.period_anchor));
}

/** After it is deleted: its payment no longer counts, so a bank line can't be matched to it. */
export async function voidMovementOfDeletedRecord(ctx: MoneyContext, tx: Row): Promise<void> {
  if (!moneyKind(tx)) return;
  const movement = await movementOfTx(ctx.organizationId, String(tx.id || ""));
  if (!movement || movement.status === "void") return;
  await voidMovement(ctx, movement, "The wallet record was deleted");
}

async function voidMovement(ctx: MoneyContext, movement: Row, reason: string): Promise<void> {
  const { error } = await getServiceClient()
    .from("settlement_movements")
    .update({
      status: "void",
      metadata: {
        ...((movement.metadata as Row) || {}),
        voidedAt: new Date().toISOString(),
        voidedBy: ctx.actorId,
        voidReason: reason,
      },
    })
    .eq("organization_id", ctx.organizationId)
    .eq("id", String(movement.id));
  if (error) throw new Error(error.message);
}
