/**
 * Mirror Log Cash / Driver Payout txs into settlement_movements so Done always
 * has one ledger. Idempotent on source_transaction_id / idempotency_key.
 */
import { getServiceClient } from "./service_client.ts";

function ymd(v: unknown): string {
  return String(v || "").slice(0, 10);
}

function isClearedStatus(status: unknown): boolean {
  const s = String(status || "").toLowerCase().trim();
  return s === "completed" || s === "verified";
}

function isReversedOrVoid(status: unknown): boolean {
  const s = String(status || "").toLowerCase().trim();
  return s === "reversed" || s === "void" || s === "cancelled" || s === "canceled";
}

/** Map a wallet cash tx into a settlement_movements kind, or null if not mirrored. */
export function movementKindForCashTx(tx: Record<string, unknown>): "collect" | "pay" | null {
  const cat = String(tx.category || "");
  const type = String(tx.type || "");
  if (cat === "Cash Collection" || type === "Payment_Received") return "collect";
  if (cat === "Driver Payouts" || type === "Payout") return "pay";
  return null;
}

/**
 * After Log Cash / payout verify: ensure a posted settlement_movement exists.
 * When the tx is reversed, void any linked movement.
 * Returns the payment's id when a correction changed it, so waiting bank lines are looked at again.
 */
export async function syncSettlementMovementFromCashTx(
  tx: unknown,
  organizationId: string | null | undefined,
): Promise<string | null> {
  if (!tx || typeof tx !== "object" || !organizationId) return null;
  const rec = tx as Record<string, unknown>;
  const kind = movementKindForCashTx(rec);
  if (!kind) return null;

  const txId = String(rec.id || "").trim();
  const driverId = String(rec.driverId || "").trim();
  const weekAnchor = ymd(
    (rec.metadata as { workPeriodStart?: string } | undefined)?.workPeriodStart || rec.date,
  );
  if (!txId || !driverId || !/^\d{4}-\d{2}-\d{2}$/.test(weekAnchor)) return null;

  const sb = getServiceClient();
  const idempotencyKey = `log_cash_mirror:${txId}`;
  const amountMinor = Math.round(Math.abs(Number(rec.amount) || 0) * 100);
  if (amountMinor <= 0) return null;

  if (isReversedOrVoid(rec.status)) {
    const { data: open, error: openErr } = await sb
      .from("settlement_movements")
      .select("id, metadata")
      .eq("organization_id", organizationId)
      .eq("source_transaction_id", txId)
      .in("kind", ["collect", "pay"])
      .neq("status", "void");
    if (openErr) throw new Error(openErr.message);
    for (const m of (open || []) as Array<{ id: string; metadata?: Record<string, unknown> | null }>) {
      const { error } = await sb
        .from("settlement_movements")
        .update({ status: "void", metadata: { ...(m.metadata || {}), voidedAt: new Date().toISOString(), voidedBecause: "tx_reversed" } })
        .eq("id", m.id);
      if (error) throw new Error(error.message);
    }
    return null;
  }

  if (!isClearedStatus(rec.status)) return null;

  const { data: existing } = await sb
    .from("settlement_movements")
    .select("id, status, amount_minor, period_anchor, driver_id, method, reference, metadata")
    .eq("organization_id", organizationId)
    .eq("source_transaction_id", txId)
    .in("kind", ["collect", "pay"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    // A waiting payout is only cleared by the clear step, which checks its approval first (F-03).
    if (String(existing.status) === "pending") return null;
    const method = String(rec.paymentMethod || "Cash") || "Cash";
    const reference = rec.referenceNumber ? String(rec.referenceNumber) : null;
    const oldMeta = (existing.metadata as Record<string, unknown>) || {};
    const moved =
      Number(existing.amount_minor) !== amountMinor ||
      ymd(existing.period_anchor) !== weekAnchor ||
      String(existing.driver_id) !== driverId ||
      String(existing.method || "Cash") !== method ||
      (existing.reference || null) !== reference ||
      (!!ymd(rec.date) && ymd(oldMeta.paidOn) !== ymd(rec.date));
    if (String(existing.status) !== "posted" || moved) {
      // The corrected record and its payment say the same, so a bank line is matched to the right amount.
      const { error } = await sb
        .from("settlement_movements")
        .update({
          status: "posted",
          amount_minor: amountMinor,
          period_anchor: weekAnchor,
          driver_id: driverId,
          method,
          reference,
          metadata: { ...oldMeta, paidOn: ymd(rec.date) || undefined, editedAt: new Date().toISOString() },
        })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
      return String(existing.id);
    }
    return null;
  }

  const { error } = await sb.from("settlement_movements").insert({
    organization_id: organizationId,
    driver_id: driverId,
    period_anchor: weekAnchor,
    kind,
    amount_minor: amountMinor,
    method: String(rec.paymentMethod || "Cash") || "Cash",
    reference: rec.referenceNumber ? String(rec.referenceNumber) : null,
    reason: rec.description ? String(rec.description) : "Cash Payment from Driver",
    idempotency_key: idempotencyKey,
    approval_state: "none",
    status: "posted",
    source_transaction_id: txId,
    metadata: { mirroredFrom: "cash_tx", paidOn: ymd(rec.date) || undefined, engine: "syncSettlementMovementFromCashTx@1" },
  });

  // Unique idempotency race — treat as success.
  if (error && !/duplicate|unique/i.test(error.message || "")) {
    console.warn("[settlement_mirror] insert failed", txId, error.message);
  }
  return null;
}
