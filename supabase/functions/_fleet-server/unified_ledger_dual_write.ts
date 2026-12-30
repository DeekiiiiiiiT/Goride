/**
 * Fleet edge — unified ledger dual-write (mirrors supabase/functions/_shared/unifiedLedger).
 */
import { createClient } from "jsr:@supabase/supabase-js@2.119.2";
import { dualWriteTollLedgerKv } from "../_shared/unifiedLedger/dualWriteToll.ts";
import { logDualWriteMetric } from "../_shared/unifiedLedger/metrics.ts";

import { shouldPostUnifiedLedger } from "../_shared/unifiedLedger/flags.ts";
import { requireServiceKey } from "../_shared/serviceKey.ts";

function dualWriteEnabled(island = "kv_ledger_event"): boolean {
  const override = unifiedLedgerDualWriteTestHooks.dualWriteEnabledOverride;
  if (override) return override(island);
  return shouldPostUnifiedLedger(island);
}

function sb() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    requireServiceKey(),
  );
}

function majorToMinor(amount: number): number {
  return Math.round(Math.abs(Number(amount)) * 100);
}

export const unifiedLedgerDualWriteTestHooks = {
  postEntryOverride:
    undefined as
      | ((params: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>)
      | undefined,
  dualWriteEnabledOverride: undefined as ((island?: string) => boolean) | undefined,
};

async function postEntry(params: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  if (unifiedLedgerDualWriteTestHooks.postEntryOverride) {
    return unifiedLedgerDualWriteTestHooks.postEntryOverride(params);
  }
  const { error } = await sb().rpc("ledger_post_entry", params);
  if (error) {
    console.error("[fleet unifiedLedger]", error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export type FleetCanonicalEventInput = {
  id: string;
  idempotencyKey: string;
  eventType: string;
  direction: string;
  netAmount: number;
  currency?: string;
  driverId: string;
  sourceType: string;
  sourceId: string;
  organizationId?: string | null;
  date?: string;
  platform?: string;
  paymentMethod?: string;
  periodStart?: string;
  periodEnd?: string;
  grossAmount?: number;
  category?: string;
  metadata?: Record<string, unknown>;
};

/** The ledger row for one event, or why it has none. Throws when the event has no company. */
export function buildLedgerPostParams(
  event: FleetCanonicalEventInput,
): { status: "ready"; params: Record<string, unknown>; amountMinor: number } | { status: "skipped"; reason: string } {
  if (!dualWriteEnabled()) {
    logDualWriteMetric({
      source_system: "kv_ledger_event",
      status: "skipped",
      reason: "flag_off",
      source_id: event.id,
      entry_type: event.eventType,
    });
    return { status: "skipped", reason: "flag_off" };
  }
  if (event.direction === "neutral") {
    logDualWriteMetric({
      source_system: "kv_ledger_event",
      status: "skipped",
      reason: "neutral",
      source_id: event.id,
      entry_type: event.eventType,
    });
    return { status: "skipped", reason: "neutral" };
  }

  const amountMinor = majorToMinor(event.netAmount);
  if (amountMinor <= 0) {
    logDualWriteMetric({
      source_system: "kv_ledger_event",
      status: "skipped",
      reason: "zero_amount",
      source_id: event.id,
      entry_type: event.eventType,
      amount_minor: amountMinor,
    });
    return { status: "skipped", reason: "zero_amount" };
  }

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const hasValidDriverId = uuidRe.test(event.driverId);
  const driverKey = hasValidDriverId
    ? `user:${event.driverId}:driver:digital`
    : (event.organizationId ? `org:${event.organizationId}:fleet` : "platform:clearing");
  const inflow = event.direction === "inflow";
  const debitKey = inflow ? "platform:clearing" : driverKey;
  const creditKey = inflow ? driverKey : "platform:clearing";

  // Same failure mode as toll missing-org: debit=credit is a no-op that pollutes recon.
  if (debitKey === creditKey) {
    logDualWriteMetric({
      source_system: "kv_ledger_event",
      status: "skipped",
      reason: "self_ref_accounts",
      source_id: event.id,
      entry_type: event.eventType,
      amount_minor: amountMinor,
    });
    return { status: "skipped", reason: "self_ref_accounts" };
  }

  // Product: roam_driver for driver earnings, roam_fleet for org-level
  const product = hasValidDriverId ? "roam_driver" : "roam_fleet";

  const orgId = String(event.organizationId || "").trim();
  if (!uuidRe.test(orgId)) {
    logDualWriteMetric({
      source_system: "kv_ledger_event",
      status: "fail",
      reason: `organization_id required for ${event.eventType}`,
      source_id: event.id,
      entry_type: event.eventType,
      amount_minor: amountMinor,
    });
    throw new Error(`organization_id required for kv_ledger_event:${event.id}`);
  }

  // Stamp top-level canonical fields into metadata so unified reads keep platform/driver/direction.
  const mergedMeta: Record<string, unknown> = {
    ...(event.metadata ?? {}),
  };
  if (event.driverId) mergedMeta.driverId = event.driverId;
  if (event.platform) mergedMeta.platform = event.platform;
  if (event.direction) mergedMeta.direction = event.direction;
  if (event.paymentMethod) mergedMeta.paymentMethod = event.paymentMethod;
  if (event.periodStart) mergedMeta.periodStart = event.periodStart;
  if (event.periodEnd) mergedMeta.periodEnd = event.periodEnd;
  if (event.grossAmount != null) mergedMeta.grossAmount = event.grossAmount;
  if (event.category) mergedMeta.category = event.category;

  const params = {
    p_idempotency_key: `kv_ledger_event:${event.idempotencyKey}`,
    p_entry_type: event.eventType,
    p_debit_account_key: debitKey,
    p_credit_account_key: creditKey,
    p_amount_minor: amountMinor,
    p_currency: event.currency ?? "JMD",
    p_product: product,
    p_organization_id: orgId,
    p_effective_at: event.date ? `${event.date}T12:00:00.000Z` : new Date().toISOString(),
    p_reference_type: event.sourceType,
    p_reference_id: event.sourceId,
    p_metadata: mergedMeta,
    p_source_system: "kv_ledger_event",
    p_source_id: event.id,
    p_source_idempotency_key: event.idempotencyKey,
  };
  return { status: "ready", params, amountMinor };
}

export async function fleetDualWriteCanonicalEvent(
  event: FleetCanonicalEventInput,
): Promise<{ status: "posted" | "skipped" | "failed"; reason?: string }> {
  const built = buildLedgerPostParams(event);
  if (built.status === "skipped") return built;
  const { amountMinor } = built;
  const posted = await postEntry(built.params);

  logDualWriteMetric({
    source_system: "kv_ledger_event",
    status: posted.ok ? "ok" : "fail",
    reason: posted.ok ? "posted" : posted.error,
    source_id: event.id,
    entry_type: event.eventType,
    amount_minor: amountMinor,
  });
  if (posted.ok) return { status: "posted" };
  return { status: "failed", reason: posted.error };
}

export async function fleetDualWriteToll(entry: {
  id: string;
  type: string;
  amount: number;
  currency?: string;
  driverId?: string | null;
  organizationId?: string | null;
  vehicleId?: string | null;
  date?: string;
}): Promise<void> {
  await dualWriteTollLedgerKv(entry);
}
