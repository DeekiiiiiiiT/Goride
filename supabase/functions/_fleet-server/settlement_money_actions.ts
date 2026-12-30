/**
 * Settlement money steps shared by the settlement desk (fleet-pay), Log cash (fleet-core) and
 * Bank & Cards (fleet-ops), so a driver payment or payout goes through the same checks wherever it
 * is saved (docs/plans/driver-bank-payments.md §9).
 *
 * A save here is: checks → the movement → its wallet record → the week. The movement carries
 * `walletPending` until the last two are done, so a failure in between is finished by the next
 * read, payment or close (finishWalletRecords) and is never lost or counted twice.
 */
import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import { periodEndForAnchor } from "../../../packages/finance-core/src/periodKey.ts";
import {
  syncPeriodCashFromTransactions,
  getDriverFinancialPeriodDetail,
  type DriverFinancialPeriodRow,
} from "./driver_financial_periods.ts";
import {
  toMinor,
  fromMinor,
  assertExpectedOutstanding,
  assertPeriodCasClaimed,
  companyOwesResidual,
  driverOwesResidual,
  enforcePayCap,
  assertCashReceiptSoftGuards,
  buildMovementRow,
  SettlementCommandError,
  type SettlementMovementKind,
} from "./settlement_commands.ts";
import {
  assertPeriodNotFrozen,
  assertFinancePeriodNotLocked,
  periodGateFromRow,
  assertFrozenPeriodHashIntact,
  assertMovementAllowed,
} from "./settlement_period_freeze.ts";
import { reviewSettlementPay } from "../../../packages/finance-core/src/driverFuelCredit.ts";
import { hasPendingRestatementDrafts } from "../../../packages/finance-core/src/weekStatement.ts";
import { getLatestWeekStatements } from "./week_statements.ts";
import { assertTollWeekSealedForPay, serviceLineFromPeriodRow } from "./toll_seal_before_pay.ts";

const sb = getServiceClient;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
type Row = Record<string, unknown>;

/** Who is saving, for which company. */
export type MoneyContext = {
  organizationId: string;
  actorId: string;
  actorName?: string;
  authHeader?: string | null;
};

/** Today in Jamaica (F-05): after 7 pm the UTC day is already tomorrow. */
export function jamaicaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Jamaica" }).format(now);
}

export function isCashMethod(method: unknown): boolean {
  return String(method || "").trim().toLowerCase() === "cash";
}

function payoutWaitingError(): SettlementCommandError {
  return new SettlementCommandError(
    "PAYOUT_WAITING",
    "A payout for this week is still waiting for the bank or for approval. Clear or reverse it first.",
    409,
  );
}

function weekUpdatingError(): SettlementCommandError {
  return new SettlementCommandError("WEEK_UPDATING", "This week is still updating. Try again in a moment.", 409);
}

// ── Wallet records ──────────────────────────────────────────────────────────

async function saveWalletRecord(organizationId: string, transactionId: string, tx: Row): Promise<void> {
  await kv.set(`transaction:${transactionId}`, { ...tx, organizationId });
}

export async function markWalletDone(organizationId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await sb().rpc("svc_finish_wallet_records", { p_org: organizationId, p_ids: ids });
  if (error) throw new Error(error.message);
}

/** What the wallet record of a movement should say. */
export function walletStatusFor(m: Row): { status: string; isReconciled: boolean } {
  if (m.status === "void") return { status: "Reversed", isReconciled: false };
  if (m.status === "pending") return { status: "Pending", isReconciled: false };
  const verified = !!(m.metadata as Row | null)?.verifiedAt;
  return { status: m.kind === "pay" && verified ? "Verified" : "Completed", isReconciled: true };
}

const WALLET_COLUMNS =
  "id, driver_id, period_anchor, kind, status, amount_minor, method, reference, reason, source_transaction_id, metadata, created_at";

/**
 * Finishes payments whose wallet record or week was not brought up to date. Safe to run twice: it
 * writes the same record under the same id. A payment saved seconds ago is left to its own request,
 * unless it is named.
 */
export async function finishWalletRecords(
  organizationId: string,
  driverId?: string,
  opts: { ids?: string[]; week?: string } = {},
): Promise<number> {
  if (opts.ids && !opts.ids.length) return 0;
  let q = sb()
    .from("settlement_movements")
    .select(WALLET_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("metadata->>walletPending", "true");
  if (driverId) q = q.eq("driver_id", driverId);
  if (opts.week) q = q.eq("period_anchor", opts.week);
  if (opts.ids) q = q.in("id", opts.ids);
  else q = q.lt("created_at", new Date(Date.now() - 10_000).toISOString());
  const { data, error } = await q.order("created_at", { ascending: true }).limit(50);
  if (error) throw new Error(error.message);
  const rows = (data || []) as unknown as Row[];
  // Someone may reverse or clear a payment while this runs, so its state is read again after writing.
  let todo = rows;
  for (let round = 0; todo.length && round < 3; round++) {
    await writeWalletRecords(organizationId, todo);
    const { data: now, error: nowErr } = await sb()
      .from("settlement_movements")
      .select(WALLET_COLUMNS)
      .eq("organization_id", organizationId)
      .in("id", todo.map((m) => String(m.id)));
    if (nowErr) throw new Error(nowErr.message);
    const wrote = new Map(todo.map((m) => [String(m.id), walletStatusFor(m).status]));
    todo = ((now || []) as unknown as Row[]).filter((m) => wrote.get(String(m.id)) !== walletStatusFor(m).status);
  }
  return rows.length;
}

async function writeWalletRecords(organizationId: string, rows: Row[]): Promise<void> {
  const weeks = new Map<string, { driverId: string; week: string; ids: string[] }>();
  for (const m of rows) {
    const id = String(m.id);
    const meta = (m.metadata || {}) as Row;
    const txId = String(m.source_transaction_id || meta.dualWriteTxId || id);
    const week = String(m.period_anchor).slice(0, 10);
    const driver = String(m.driver_id);
    const key = `${driver}|${week}`;
    const w = weeks.get(key) || { driverId: driver, week, ids: [] };
    w.ids.push(id);
    weeks.set(key, w);
    // A correction is no money in or out: only its week is brought up to date.
    if (m.kind === "correction") continue;
    const state = walletStatusFor(m);
    const current = (await kv.get(`transaction:${txId}`)) as Row | null;
    if (current && typeof current === "object") {
      const was = (current.metadata || {}) as Row;
      await saveWalletRecord(organizationId, txId, {
        ...current,
        ...state,
        metadata: {
          ...was,
          ...(meta.verifiedAt ? { verifiedAt: meta.verifiedAt, verifiedBy: meta.verifiedBy ?? null, verifyNote: meta.verifyNote ?? null } : {}),
          ...(m.status === "void" ? { reverseReason: meta.voidReason ?? null, reversedAt: meta.voidedAt ?? null, reversedBy: meta.voidedBy ?? null } : {}),
        },
      });
    } else if (m.status !== "void") {
      const tx = buildDualWriteTx({
        kind: String(m.kind) as Exclude<SettlementMovementKind, "reverse" | "verify">,
        driverId: driver,
        driverName: await loadDriverName(driver),
        amount: fromMinor(Number(m.amount_minor) || 0),
        method: String(m.method || "Cash"),
        weekAnchor: week,
        reference: m.reference ? String(m.reference) : undefined,
        reason: m.reason ? String(m.reason) : undefined,
        transactionId: txId,
        movementId: id,
        paidOn: YMD.test(String(meta.paidOn || "")) ? String(meta.paidOn) : jamaicaToday(new Date(String(m.created_at))),
      });
      await saveWalletRecord(organizationId, txId, { ...tx, ...state });
    }
  }
  for (const w of weeks.values()) {
    await syncPeriodCashFromTransactions(w.driverId, w.week);
    await markWalletDone(organizationId, w.ids);
  }
}

/** The same, where a failure must not stop what the person came for (a list, a saved payment). */
export async function finishWalletRecordsQuietly(
  organizationId: string,
  driverId?: string,
  opts: { ids?: string[]; week?: string } = {},
): Promise<boolean> {
  try {
    await finishWalletRecords(organizationId, driverId, opts);
    return true;
  } catch (e) {
    console.warn("[settlement-money] week not caught up yet", e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** Money may only leave a week whose earlier payments are all counted. */
async function assertWeekCaughtUp(organizationId: string, driverId: string, week: string): Promise<void> {
  const { data, error } = await sb()
    .from("settlement_movements")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("driver_id", driverId)
    .eq("period_anchor", week)
    .eq("metadata->>walletPending", "true")
    .limit(1);
  if (error) throw new Error(error.message);
  if ((data || []).length) throw weekUpdatingError();
}

// ── Weeks and movements ─────────────────────────────────────────────────────

export async function loadPeriodDb(
  driverId: string,
  periodAnchor: string,
  organizationId: string | null,
): Promise<Record<string, unknown> | null> {
  // Prefer org-scoped row; fall back to legacy null-org periods for cutover.
  if (organizationId) {
    const { data, error } = await sb()
      .from("driver_financial_periods")
      .select("*")
      .eq("driver_id", driverId)
      .eq("period_anchor", periodAnchor)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return data as Record<string, unknown>;
  }
  const { data, error } = await sb()
    .from("driver_financial_periods")
    .select("*")
    .eq("driver_id", driverId)
    .eq("period_anchor", periodAnchor)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const rowOrg = (data as { organization_id?: string | null }).organization_id;
  if (
    organizationId &&
    rowOrg &&
    String(rowOrg) !== organizationId
  ) {
    return null;
  }
  return data as Record<string, unknown>;
}

export async function findMovementByIdempotency(
  organizationId: string,
  idempotencyKey: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await sb()
    .from("settlement_movements")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Record<string, unknown> | null;
}

/**
 * Load-bearing CAS: claim period write lock before any movement insert.
 * CAS must use the row_version observed when residual was computed — not a re-read.
 * Fails closed with STALE_RESIDUAL when another writer already bumped.
 */
export async function claimPeriodWriteLock(
  driverId: string,
  periodAnchor: string,
  organizationId: string | null,
  expectedRowVersion: number,
): Promise<void> {
  const existing = await loadPeriodDb(driverId, periodAnchor, organizationId);
  if (!existing?.id) {
    throw new SettlementCommandError(
      "PERIOD_NOT_FOUND",
      "No financial period for this driver/week",
      404,
    );
  }
  const expected = Number(expectedRowVersion) || 1;
  const live = Number(existing.row_version) || 1;
  // Early stale check — same semantics as UPDATE … WHERE row_version = expected.
  if (live !== expected) {
    assertPeriodCasClaimed(null);
  }
  const next = expected + 1;
  const { data, error } = await sb()
    .from("driver_financial_periods")
    .update({ row_version: next })
    .eq("id", existing.id)
    .eq("row_version", expected)
    .select("id")
    .maybeSingle();
  if (error) {
    throw new SettlementCommandError(
      "STALE_RESIDUAL",
      error.message || "Failed to claim period write lock",
      409,
    );
  }
  assertPeriodCasClaimed(data);
}

async function loadDriverName(driverId: string): Promise<string> {
  try {
    const d = await kv.get(`driver:${driverId}`);
    if (d && typeof d === "object" && (d as { name?: string }).name) {
      return String((d as { name: string }).name);
    }
  } catch {
    /* ignore */
  }
  return driverId;
}

export function buildDualWriteTx(opts: {
  kind: Exclude<SettlementMovementKind, "reverse" | "verify">;
  driverId: string;
  driverName: string;
  amount: number;
  method: string;
  weekAnchor: string;
  reference?: string;
  reason?: string;
  transactionId: string;
  movementId: string;
  /** The day the money moved; today in Jamaica when nothing says otherwise (rule 10a). */
  paidOn?: string;
}): Record<string, unknown> {
  const periodEnd = periodEndForAnchor(opts.weekAnchor);
  const today = opts.paidOn || jamaicaToday();
  const metaBase = {
    workPeriodStart: opts.weekAnchor,
    workPeriodEnd: periodEnd,
    settlementMovementId: opts.movementId,
  };

  if (opts.kind === "pay") {
    const isCash = opts.method === "Cash";
    return {
      id: opts.transactionId,
      driverId: opts.driverId,
      driverName: opts.driverName,
      amount: Math.abs(opts.amount),
      date: today,
      description: opts.reason
        ? `Driver payout (${opts.method}): ${opts.reason}`
        : `Driver payout via ${opts.method}`,
      category: "Driver Payouts",
      type: "Payout",
      paymentMethod: opts.method || "Cash",
      status: isCash ? "Completed" : "Pending",
      isReconciled: isCash,
      referenceNumber: opts.reference,
      time: new Date().toLocaleTimeString(),
      timestamp: new Date().toISOString(),
      metadata: metaBase,
    };
  }

  if (opts.kind === "write_off") {
    return {
      id: opts.transactionId,
      driverId: opts.driverId,
      driverName: opts.driverName,
      amount: Math.abs(opts.amount),
      date: today,
      description: opts.reason
        ? `Cash write-off: ${opts.reason}`
        : "Cash write-off",
      category: "Cash Write Off",
      type: "Cash_Write_Off",
      paymentMethod: "Other",
      status: "Completed",
      isReconciled: true,
      time: new Date().toLocaleTimeString(),
      timestamp: new Date().toISOString(),
      metadata: { ...metaBase, writeOffReason: opts.reason || "" },
    };
  }

  // collect: a receipt. The money has reached the fleet, by cash or by bank, so it counts at once
  // (a bank transfer used to be saved as Pending, and nothing ever took it off what the driver owed).
  return {
    id: opts.transactionId,
    driverId: opts.driverId,
    driverName: opts.driverName,
    amount: Math.abs(opts.amount),
    date: today,
    description: opts.reason || "Cash Payment from Driver",
    category: "Cash Collection",
    type: "Payment_Received",
    paymentMethod: opts.method || "Cash",
    status: "Completed",
    isReconciled: true,
    referenceNumber: opts.reference,
    time: new Date().toLocaleTimeString(),
    timestamp: new Date().toISOString(),
    metadata: metaBase,
  };
}

export async function insertMovementAndDualWrite(
  ctx: MoneyContext,
  opts: {
    organizationId: string;
    actorId: string;
    kind: Exclude<SettlementMovementKind, "reverse" | "verify">;
    driverId: string;
    weekAnchor: string;
    amount: number;
    method: string;
    reference?: string;
    reason?: string;
    idempotencyKey: string;
    approvalState?: string;
    status?: string;
    metadata?: Record<string, unknown>;
    /** Version observed when residual/caps were computed — required for load-bearing CAS. */
    expectedRowVersion: number;
    /**
     * Log Cash receipt: record now, reconcile residual later.
     * Collect always passes true; other kinds omit / false.
     */
    isCashReceipt?: boolean;
    /** @deprecated Prefer isCashReceipt. */
    allowOpenWeekDeskCollect?: boolean;
    paidOn?: string;
    /** Log cash: the wallet record the person saved (its id, day, words). */
    walletRecord?: Record<string, unknown>;
  },
): Promise<{ movement: Record<string, unknown>; period: DriverFinancialPeriodRow | null }> {
  // Collect = cash receipt: not frozen only. Pay/write-off keep settle gates.
  // Residual / fuel-toll unlock are recomputed after sync — never block Log Cash.
  const isCashReceipt =
    opts.kind === "collect" || !!(opts.isCashReceipt || opts.allowOpenWeekDeskCollect);
  const periodForGate = await loadPeriodDb(opts.driverId, opts.weekAnchor, opts.organizationId);
  assertMovementAllowed({
    weekAnchor: opts.weekAnchor,
    period: periodGateFromRow(periodForGate),
    requireMoneyUnlocked: false,
    isCashReceipt,
  });
  await assertFinancePeriodNotLocked(opts.organizationId, opts.weekAnchor);
  if (!isCashReceipt) {
    await assertTollWeekSealedForPay({
      organizationId: opts.organizationId,
      weekAnchor: opts.weekAnchor,
      serviceLine: serviceLineFromPeriodRow(periodForGate),
      authHeader: ctx.authHeader ?? null,
    });
  }
  if (periodForGate) {
    await assertFrozenPeriodHashIntact(
      periodForGate as Parameters<typeof assertFrozenPeriodHashIntact>[0],
    );
  }

  if (!isCashReceipt) await assertWeekCaughtUp(opts.organizationId, opts.driverId, opts.weekAnchor);

  // Claim lock first — two concurrent pays must not both insert.
  await claimPeriodWriteLock(
    opts.driverId,
    opts.weekAnchor,
    opts.organizationId,
    opts.expectedRowVersion,
  );

  const transactionId = String(opts.walletRecord?.id || "") || crypto.randomUUID();
  const paidOn = opts.paidOn || jamaicaToday();
  const movementId = crypto.randomUUID();
  const driverName = await loadDriverName(opts.driverId);

  const row = buildMovementRow({
    organizationId: opts.organizationId,
    driverId: opts.driverId,
    periodAnchor: opts.weekAnchor,
    kind: opts.kind,
    amountMinor: toMinor(opts.amount),
    method: opts.method,
    reference: opts.reference,
    reason: opts.reason,
    actorId: opts.actorId,
    idempotencyKey: opts.idempotencyKey,
    approvalState: (opts.approvalState as any) || "none",
    status: (opts.status as any) || "posted",
    sourceTransactionId: transactionId,
    // walletPending goes once the wallet record and the week are up to date; a failure in between is
    // finished by the next read, payment or close (finishWalletRecords).
    metadata: { ...(opts.metadata || {}), dualWriteTxId: transactionId, paidOn, walletPending: true },
  });
  row.id = movementId;

  const { data: inserted, error } = await sb()
    .from("settlement_movements")
    .insert(row)
    .select("*")
    .single();
  if (error) {
    // Race: unique idempotency — return existing
    if (String(error.message || "").toLowerCase().includes("duplicate") ||
      error.code === "23505") {
      const existing = await findMovementByIdempotency(
        opts.organizationId,
        opts.idempotencyKey,
      );
      if (existing) {
        const period = await getDriverFinancialPeriodDetail(
          opts.driverId,
          opts.weekAnchor,
        );
        return { movement: existing, period };
      }
      if (/one_waiting_pay/.test(String(error.message || ""))) throw payoutWaitingError();
    }
    throw new Error(error.message);
  }

  const tx = buildDualWriteTx({
    kind: opts.kind,
    driverId: opts.driverId,
    driverName,
    amount: opts.amount,
    method: opts.method,
    weekAnchor: opts.weekAnchor,
    reference: opts.reference,
    reason: opts.reason,
    transactionId,
    movementId: String(inserted.id),
    paidOn,
  });
  if (opts.walletRecord) {
    const meta = (opts.walletRecord.metadata || {}) as Record<string, unknown>;
    Object.assign(tx, opts.walletRecord, {
      status: tx.status,
      isReconciled: tx.isReconciled,
      date: paidOn,
      metadata: { ...meta, ...(tx.metadata as Record<string, unknown>) },
    });
  }
  // The movement is saved, so the money is safe. If this part fails, the next read finishes it.
  try {
    await saveWalletRecord(opts.organizationId, transactionId, tx);
    await syncPeriodCashFromTransactions(opts.driverId, opts.weekAnchor);
    await markWalletDone(opts.organizationId, [String(inserted.id)]);
  } catch (e) {
    console.warn("[settlement-money] saved; week not caught up yet", e instanceof Error ? e.message : String(e));
  }

  const period = await getDriverFinancialPeriodDetail(opts.driverId, opts.weekAnchor);
  return { movement: inserted as Record<string, unknown>, period };
}

// ── Collect, pay, clear ─────────────────────────────────────────────────────

export type MoneyResult = {
  movement: Row;
  period: DriverFinancialPeriodRow | null;
  idempotent?: boolean;
};

function assertCommand(driverId: string, weekAnchor: string, idempotencyKey: string): void {
  if (!driverId || !YMD.test(weekAnchor) || !idempotencyKey) {
    throw new SettlementCommandError("INVALID_REQUEST", "driverId, weekAnchor, and idempotencyKey are required", 400);
  }
}

async function repeatOf(ctx: MoneyContext, idempotencyKey: string, driverId: string, week: string): Promise<MoneyResult | null> {
  const existing = await findMovementByIdempotency(ctx.organizationId, idempotencyKey);
  if (!existing) return null;
  await finishWalletRecordsQuietly(ctx.organizationId, undefined, { ids: [String(existing.id)] });
  return { movement: existing, period: await getDriverFinancialPeriodDetail(driverId, week), idempotent: true };
}

/** A driver said they sent money and nobody answered yet. */
type WaitingNotice = { id: string; driverId: string };

async function waitingNotices(organizationId: string): Promise<WaitingNotice[]> {
  const { data, error } = await sb()
    .from("fleet_driver_payment_notices")
    .select("id, driver_id")
    .eq("organization_id", organizationId)
    .eq("status", "sent")
    .limit(1000);
  if (error) throw new Error(error.message);
  return ((data || []) as Row[]).map((n) => ({ id: String(n.id), driverId: String(n.driver_id) }));
}

/**
 * Rule 26: while a driver's "I sent it" waits, no payment from them is logged until the person says
 * whether this is that money. `otherMoney`: the messages they said this is not.
 */
export async function assertNoticesAnswered(organizationId: string, driverIds: string[], otherMoney: string[] = []): Promise<void> {
  const open = (await waitingNotices(organizationId)).filter((n) => !otherMoney.includes(n.id));
  if (!open.length) return;
  const mine = new Set<string>();
  for (const id of new Set(driverIds)) for (const x of await driverIdsOf(organizationId, id)) mine.add(x);
  const found = open.filter((n) => mine.has(n.driverId)).map((n) => n.id);
  if (!found.length) return;
  const { listNotices } = await import("./driver_payment_notices.ts");
  throw new SettlementCommandError("NOTICE_WAITING", "This driver says they already sent money. Is this that money?", 409, {
    notices: (await listNotices(organizationId)).filter((n) => found.includes(n.id)),
  });
}

/** Ids of the driver messages this payment is not about, as sent by the screen. */
export function otherMoneyIds(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200) : [];
}

/** Checks one week can still take money, and returns its row. */
async function openWeek(organizationId: string, driverId: string, week: string): Promise<Row> {
  const row = await loadPeriodDb(driverId, week, organizationId);
  if (!row) throw new SettlementCommandError("PERIOD_NOT_FOUND", "No financial period for this driver/week", 404);
  assertPeriodNotFrozen(periodGateFromRow(row));
  await assertFinancePeriodNotLocked(organizationId, week);
  await assertFrozenPeriodHashIntact(row as Parameters<typeof assertFrozenPeriodHashIntact>[0]);
  return row;
}

/** Money received from a driver for one week. Any amount is recorded; only a stale screen is refused. */
export async function recordCollect(
  ctx: MoneyContext,
  opts: {
    driverId: string;
    weekAnchor: string;
    amount: number;
    method: string;
    reference?: string;
    reason?: string;
    idempotencyKey: string;
    expectedOutstanding?: number;
    paidOn?: string;
    walletRecord?: Row;
    skipRematch?: boolean;
    otherMoney?: string[];
  },
): Promise<MoneyResult> {
  const org = ctx.organizationId;
  const { driverId, weekAnchor, amount, idempotencyKey } = opts;
  assertCommand(driverId, weekAnchor, idempotencyKey);
  if (!(Number.isFinite(amount) && amount > 0.005)) {
    throw new SettlementCommandError("INVALID_AMOUNT", "Collection amount must be greater than zero", 400);
  }
  const repeat = await repeatOf(ctx, idempotencyKey, driverId, weekAnchor);
  if (repeat) return repeat;
  await assertNoticesAnswered(org, [driverId], opts.otherMoney);
  await finishWalletRecords(org, driverId);

  // Receipt first: the week may not have been worked out yet.
  if (!(await loadPeriodDb(driverId, weekAnchor, org))) {
    const { error } = await sb()
      .from("driver_financial_periods")
      .insert({
        driver_id: driverId,
        period_anchor: weekAnchor,
        period_end: periodEndForAnchor(weekAnchor),
        timezone: "America/Jamaica",
        organization_id: org,
        metadata: { financeCore: { deskCash: true, cashReceipt: true } },
      });
    if (error && !/duplicate|unique/i.test(error.message || "")) throw new Error(error.message);
  }
  const week = await openWeek(org, driverId, weekAnchor);
  assertCashReceiptSoftGuards({
    owed: driverOwesResidual(Number(week.settlement_amount) || 0),
    amount,
    expectedOutstanding: opts.expectedOutstanding,
    reason: opts.reason,
  });

  const saved = await insertMovementAndDualWrite(ctx, {
    organizationId: org,
    actorId: ctx.actorId,
    kind: "collect",
    driverId,
    weekAnchor,
    amount,
    method: opts.method,
    reference: opts.reference,
    reason: opts.reason,
    idempotencyKey,
    expectedRowVersion: Number(week.row_version) || 1,
    isCashReceipt: true,
    paidOn: opts.paidOn,
    walletRecord: opts.walletRecord,
  });
  if (!opts.skipRematch && !isCashMethod(opts.method)) await rematchBankLines(org, [String(saved.movement.id)]);
  return saved;
}

/** Changed bank details are the usual payout fraud: the first transfer after a change needs someone who asked the driver (rule 32). */
async function assertBankAccountChecked(org: string, driverId: string): Promise<void> {
  const { data, error } = await sb()
    .from("fleet_driver_bank_accounts")
    .select("driver_id")
    .eq("organization_id", org)
    .in("driver_id", await driverIdsOf(org, driverId))
    .not("details_changed_at", "is", null)
    .is("checked_at", null)
    .limit(1);
  if (error) throw new Error(error.message);
  if ((data || []).length) {
    throw new SettlementCommandError("ACCOUNT_NOT_CHECKED", "This driver's bank account changed. Check it with them first.", 409);
  }
}

/** Money paid to a driver for one week: never more than is owed, never while another payout waits. */
export async function recordPayout(
  ctx: MoneyContext,
  opts: {
    driverId: string;
    weekAnchor: string;
    amount: number;
    method: string;
    reference?: string;
    reason?: string;
    idempotencyKey: string;
    /** What the screen showed as owed; left out only by an old app that does not send it. */
    expectedOutstanding?: number;
    paidOn?: string;
    walletRecord?: Row;
    skipRematch?: boolean;
  },
): Promise<MoneyResult & { needsApproval?: boolean }> {
  const org = ctx.organizationId;
  const { driverId, weekAnchor, amount, method, idempotencyKey } = opts;
  assertCommand(driverId, weekAnchor, idempotencyKey);
  const repeat = await repeatOf(ctx, idempotencyKey, driverId, weekAnchor);
  if (repeat) return repeat;
  // A bank or card payout must say which transfer it was, so it can be matched later (PAY-08).
  if (!isCashMethod(method) && !opts.reference?.trim()) {
    throw new SettlementCommandError("REFERENCE_REQUIRED", "Add the transfer reference for a bank or card payout.", 400);
  }
  if (/^bank/i.test(method.trim())) await assertBankAccountChecked(org, driverId);
  await finishWalletRecords(org, driverId);
  const week = await openWeek(org, driverId, weekAnchor);
  const { data: waiting, error: waitErr } = await sb()
    .from("settlement_movements")
    .select("id")
    .eq("organization_id", org)
    .eq("driver_id", driverId)
    .eq("period_anchor", weekAnchor)
    .eq("kind", "pay")
    .eq("status", "pending")
    .limit(1);
  if (waitErr) throw new Error(waitErr.message);
  if ((waiting || []).length) throw payoutWaitingError();

  const paid = Number(week.settlement_paid) || 0;
  const residual = companyOwesResidual(Number(week.settlement_amount) || 0);
  const statements = await getLatestWeekStatements(org, driverId, weekAnchor);
  const { loadSettlementApprovalThreshold } = await import("./settlement_approval_settings.ts");
  const review = reviewSettlementPay({
    amount,
    closedResidual: residual,
    hasPendingRestatement: hasPendingRestatementDrafts(statements),
    threshold: await loadSettlementApprovalThreshold(org),
  });
  if (!review.ok) throw new SettlementCommandError(review.code, review.message, 400);
  if (opts.expectedOutstanding !== undefined) assertExpectedOutstanding(residual, opts.expectedOutstanding);
  // Entitlement = already paid + still owed (gross positive claim for the week).
  enforcePayCap(paid, paid + residual, amount);

  const needsApproval = review.needsApproval;
  const saved = await insertMovementAndDualWrite(ctx, {
    organizationId: org,
    actorId: ctx.actorId,
    kind: "pay",
    driverId,
    weekAnchor,
    amount,
    method,
    reference: opts.reference,
    reason: opts.reason,
    idempotencyKey,
    approvalState: needsApproval ? "pending" : "none",
    status: needsApproval || !isCashMethod(method) ? "pending" : "posted",
    expectedRowVersion: Number(week.row_version) || 1,
    paidOn: opts.paidOn,
    walletRecord: opts.walletRecord,
  });
  if (!opts.skipRematch && !needsApproval && !isCashMethod(method)) await rematchBankLines(org, [String(saved.movement.id)]);
  return { ...saved, needsApproval };
}

export async function getMovement(organizationId: string, movementId: string): Promise<Row | null> {
  const { data, error } = await sb()
    .from("settlement_movements")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", movementId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Row | null;
}

/**
 * A waiting payout has left the bank, and/or this bank line proves it. Checks come before any
 * change, and clearing and linking are one save: refused means nothing moved (F-02, F-03).
 */
export async function clearPayout(
  ctx: MoneyContext,
  opts: {
    movementId: string;
    note?: string;
    idempotencyKey?: string;
    lineId?: string;
    differenceLabel?: string;
    differenceNote?: string;
    skipRematch?: boolean;
  },
): Promise<MoneyResult & { cleared: boolean }> {
  const org = ctx.organizationId;
  const movement = await getMovement(org, opts.movementId);
  if (!movement) throw new SettlementCommandError("MOVEMENT_NOT_FOUND", "That payout was not found.", 404);
  const driverId = String(movement.driver_id);
  const week = String(movement.period_anchor).slice(0, 10);
  if (movement.kind === "pay" && movement.status === "pending") {
    await finishWalletRecords(org, driverId);
    const row = await loadPeriodDb(driverId, week, org);
    assertMovementAllowed({ weekAnchor: week, period: periodGateFromRow(row) });
    await openWeek(org, driverId, week);
  }
  const done = await driverMoney("clear_payout", {
    org,
    actor: ctx.actorId,
    movementId: opts.movementId,
    note: opts.note ?? null,
    key: opts.idempotencyKey ?? null,
    lineId: opts.lineId ?? null,
    differenceLabel: opts.differenceLabel ?? null,
    differenceNote: opts.differenceNote ?? null,
  });
  if (done.cleared) {
    await finishWalletRecordsQuietly(org, undefined, { ids: [opts.movementId] });
    if (!opts.lineId && !opts.skipRematch) await rematchBankLines(org, [opts.movementId]);
  }
  return {
    movement: (await getMovement(org, opts.movementId)) || movement,
    period: await getDriverFinancialPeriodDetail(driverId, week),
    cleared: done.cleared === true,
  };
}

// ── Bank transfers ──────────────────────────────────────────────────────────

const NOT_FOUND = new Set(["NOTICE_NOT_FOUND", "ACCOUNT_NOT_FOUND", "DRIVER_NOT_FOUND", "PAYMENT_NOT_FOUND", "MOVEMENT_NOT_FOUND", "LINE_NOT_FOUND", "PERIOD_NOT_FOUND"]);
const BAD_INPUT = new Set([
  "INVALID_TRANSFER", "INVALID_DAY", "INVALID_AMOUNT", "REASON_REQUIRED", "DIFFERENCE_REASON_REQUIRED",
  "INVALID_DETAILS", "NOT_A_BANK_ACCOUNT", "INVALID_NOTICE", "RECEIPT_REQUIRED",
  "AMOUNT_MISMATCH", "DOES_NOT_ADD_UP", "WRONG_WAY", "NOT_A_PAYOUT", "NOT_A_BANK_LINE",
]);

/** One all-or-nothing database save (svc_driver_money). A refusal comes back with its code and words. */
export async function driverMoney(action: string, p: Row): Promise<Row> {
  const { data, error } = await sb().rpc("svc_driver_money", { p_action: action, p });
  if (!error) return (data || {}) as Row;
  const code = String((error as { hint?: string | null }).hint || "").trim();
  if ((error as { code?: string }).code === "P0001" && /^[A-Z_]{3,40}$/.test(code)) {
    throw new SettlementCommandError(code, error.message, NOT_FOUND.has(code) ? 404 : BAD_INPUT.has(code) ? 400 : 409);
  }
  if (/one_waiting_pay/.test(error.message || "")) throw payoutWaitingError();
  throw new Error(error.message);
}

const movementIds = (result: Row): string[] =>
  Array.isArray(result.movements) ? (result.movements as Row[]).map((m) => String(m.id)) : [];

/** Logs one bank transfer over the driver's weeks, links its bank line, and answers the driver's message it is. */
export async function postTransfer(
  ctx: MoneyContext,
  opts: {
    driverId: string;
    amountMinor: number;
    keptMinor: number;
    paidOn: string;
    lineId?: string;
    noticeId?: string;
    /** The person saw that the driver said another amount. */
    acceptAmount?: boolean;
    reference?: string;
    reason?: string;
    weeks: Array<{ week: string; amountMinor: number; owedMinor: number; rowVersion?: number }>;
  },
): Promise<{ paymentId: string; caughtUp: boolean }> {
  const org = ctx.organizationId;
  await finishWalletRecords(org, opts.driverId);
  for (const w of opts.weeks) await openWeek(org, opts.driverId, w.week);
  const result = await driverMoney("post_transfer", {
    org,
    actor: ctx.actorId,
    source: opts.noticeId ? "notice" : "line",
    sourceId: opts.noticeId ?? opts.lineId,
    lineId: opts.lineId ?? null,
    acceptAmount: opts.acceptAmount === true,
    driverId: opts.driverId,
    amountMinor: opts.amountMinor,
    keptMinor: opts.keptMinor,
    paidOn: opts.paidOn,
    method: "Bank Transfer",
    reference: opts.reference ?? null,
    reason: opts.reason ?? null,
    weeks: opts.weeks,
  });
  const caughtUp = await finishWalletRecordsQuietly(org, undefined, { ids: movementIds(result) });
  if (opts.noticeId && caughtUp) await useKeptForNotice(ctx, opts.noticeId);
  return { paymentId: String(result.paymentId), caughtUp };
}

/**
 * The driver took their kept money off what they sent, so it goes on the weeks they named, oldest first.
 * Never fails the payment: what could not be used stays kept and shows under "Use on the week".
 */
async function useKeptForNotice(ctx: MoneyContext, noticeId: string): Promise<void> {
  try {
    const org = ctx.organizationId;
    const { data, error } = await sb().from("fleet_driver_payment_notices").select("driver_id, weeks, kept_minor").eq("organization_id", org).eq("id", noticeId).maybeSingle();
    if (error) throw new Error(error.message);
    let left = Number((data as Row | null)?.kept_minor) || 0;
    if (!data || left <= 0) return;
    const driverId = String((data as Row).driver_id);
    const ids = await driverIdsOf(org, driverId);
    const named = (((data as Row).weeks || []) as Array<{ week: string }>).map((w) => String(w.week)).sort();
    for (const week of named) {
      for (let round = 0; left > 0 && round < 20; round++) {
        const today = jamaicaToday();
        const pool = await sb().rpc("svc_bank_driver_match_pool", { p_org: org, p_from: today, p_to: today });
        if (pool.error) throw new Error(pool.error.message);
        const p = pool.data as { kept: Row[]; owes: Row[] };
        const owed = Number(p.owes.find((w) => ids.includes(String(w.driverId)) && String(w.week) === week)?.owedMinor) || 0;
        const kept = p.kept.find((k) => ids.includes(String(k.driverId)));
        const take = Math.min(left, owed, Number(kept?.keptMinor) || 0);
        if (!kept || take <= 0) break;
        await useKeptMoney(ctx, String(kept.id), { week, amount: fromMinor(take), seenKept: fromMinor(Number(kept.keptMinor)), owed: fromMinor(owed) });
        left -= take;
      }
    }
  } catch (e) {
    console.warn("[settlement-money] kept money not used on the week", e instanceof Error ? e.message : String(e));
  }
}

/**
 * Brings a payment already logged to what the bank shows (docs/plans/driver-transfer-results.md rule 5): the line's
 * amount, or nothing when it never came or the bank sent it back. Closed weeks are never touched.
 */
export async function settleTransfer(
  ctx: MoneyContext,
  opts: { paymentId?: string | null; movementIds?: string[]; seenAmount: number; lineId?: string; sentBackLineId?: string; reason?: string },
): Promise<{ driverId: string; amount: number; gap: number; caughtUp: boolean }> {
  const org = ctx.organizationId;
  if (!Number.isFinite(opts.seenAmount) || !(opts.paymentId || opts.movementIds?.length)) {
    throw new SettlementCommandError("INVALID_TRANSFER", "Pick the driver payment.", 400);
  }
  const transfer = opts.paymentId ? await loadTransfer(org, opts.paymentId) : null;
  const ids = transfer ? transfer.weeks.map((w) => w.movementId) : opts.movementIds!;
  const { data, error } = ids.length
    ? await sb().from("settlement_movements").select("driver_id").eq("organization_id", org).in("id", ids)
    : { data: [] as Row[], error: null };
  if (error) throw new Error(error.message);
  const drivers = new Set([...(transfer ? [transfer.driverId] : []), ...((data || []) as Row[]).map((m) => String(m.driver_id))]);
  for (const driver of drivers) await finishWalletRecords(org, driver);
  const result = await driverMoney("settle_transfer", {
    org,
    actor: ctx.actorId,
    ...(opts.paymentId ? { paymentId: opts.paymentId } : { movementIds: opts.movementIds }),
    seenAmountMinor: toMinor(opts.seenAmount),
    lineId: opts.lineId ?? null,
    sentBackLineId: opts.sentBackLineId ?? null,
    reason: opts.reason ?? null,
  });
  const caughtUp = await finishWalletRecordsQuietly(org, undefined, { ids: movementIds(result) });
  // Other waiting bank lines may still point at this payment.
  await rematchBankLines(org, [String(result.paymentId), ...ids], transfer?.paidOn);
  return { driverId: String(result.driverId), amount: fromMinor(Number(result.amountMinor) || 0), gap: fromMinor(Number(result.gapMinor) || 0), caughtUp };
}

export type Transfer = {
  id: string;
  driverId: string;
  amount: number;
  keptMinor: number;
  returnedMinor: number;
  /** What was first logged, when the bank showed another amount. */
  loggedMinor: number | null;
  sentBack: boolean;
  paidOn: string;
  status: string;
  weeks: Array<{ week: string; amount: number; movementId: string }>;
};

export async function loadTransfers(organizationId: string, ids: string[]): Promise<Map<string, Transfer>> {
  const out = new Map<string, Transfer>();
  const wanted = [...new Set(ids)].filter(Boolean);
  if (!wanted.length) return out;
  const [pays, parts] = await Promise.all([
    sb().from("fleet_driver_payments")
      .select("id, driver_id, amount_minor, kept_minor, returned_minor, logged_minor, sent_back_at, paid_on, status")
      .eq("organization_id", organizationId).in("id", wanted).limit(200),
    sb().from("fleet_driver_payment_parts")
      .select("payment_id, movement_id, week_start, amount_minor")
      .in("payment_id", wanted).order("week_start", { ascending: true }).limit(2000),
  ]);
  if (pays.error) throw new Error(pays.error.message);
  if (parts.error) throw new Error(parts.error.message);
  for (const p of (pays.data || []) as Row[]) {
    out.set(String(p.id), {
      id: String(p.id),
      driverId: String(p.driver_id),
      amount: fromMinor(Number(p.amount_minor) || 0),
      keptMinor: Number(p.kept_minor) || 0,
      returnedMinor: Number(p.returned_minor) || 0,
      loggedMinor: p.logged_minor == null ? null : Number(p.logged_minor),
      sentBack: !!p.sent_back_at,
      paidOn: String(p.paid_on),
      status: String(p.status),
      weeks: [],
    });
  }
  for (const w of (parts.data || []) as Row[]) {
    out.get(String(w.payment_id))?.weeks.push({
      week: String(w.week_start).slice(0, 10),
      amount: fromMinor(Number(w.amount_minor) || 0),
      movementId: String(w.movement_id),
    });
  }
  return out;
}

export async function loadTransfer(organizationId: string, id: string): Promise<Transfer> {
  const t = (await loadTransfers(organizationId, [id])).get(id);
  if (!t) throw new SettlementCommandError("PAYMENT_NOT_FOUND", "That driver payment was not found.", 404);
  return t;
}

/** The posted bank transfer a payment belongs to, if any. */
export async function transferOfMovement(organizationId: string, movementId: string): Promise<string | null> {
  const { data, error } = await sb()
    .from("fleet_driver_payment_parts")
    .select("payment_id")
    .eq("movement_id", movementId)
    .eq("posted", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const id = data ? String((data as Row).payment_id) : null;
  return id && (await loadTransfers(organizationId, [id])).has(id) ? id : null;
}

/** Takes a whole transfer back, or nothing (F-08). */
export async function reverseTransfer(
  ctx: MoneyContext,
  id: string,
  reason: string,
): Promise<{ already: boolean; reversal: Row | null }> {
  const org = ctx.organizationId;
  const transfer = await loadTransfer(org, id);
  // A week can be saved under the driver's second id, so each one is checked under its own.
  const { data: moves, error: movesErr } = transfer.weeks.length
    ? await sb().from("settlement_movements").select("driver_id, period_anchor").eq("organization_id", org).in("id", transfer.weeks.map((w) => w.movementId))
    : { data: [] as Row[], error: null };
  if (movesErr) throw new Error(movesErr.message);
  const paid = (moves || []) as Row[];
  for (const driver of new Set([transfer.driverId, ...paid.map((m) => String(m.driver_id))])) await finishWalletRecords(org, driver);
  if (transfer.status === "posted") {
    for (const m of paid) await openWeek(org, String(m.driver_id), String(m.period_anchor).slice(0, 10));
  }
  // The driver's message it answered waits again, so its bank line can be matched to it again.
  const { data: note, error: noteErr } = await sb().from("fleet_driver_payment_notices").select("id, sent_on").eq("organization_id", org).eq("payment_id", id).maybeSingle();
  if (noteErr) throw new Error(noteErr.message);
  const result = await driverMoney("reverse_transfer", { org, actor: ctx.actorId, paymentId: id, reason });
  const ids = movementIds(result);
  await finishWalletRecordsQuietly(org, undefined, { ids });
  if (note) await rematchBankLines(org, [String((note as Row).id)], String((note as Row).sent_on));
  if (result.already) return { already: true, reversal: null };
  let reversal: Row | null = null;
  if (ids.length === 1) {
    const { data } = await sb().from("settlement_movements").select("*").eq("organization_id", org).eq("reverses_movement_id", ids[0]).maybeSingle();
    reversal = data as Row | null;
  }
  return { already: false, reversal };
}

// ── Kept money ──────────────────────────────────────────────────────────────

export type KeptMoney = {
  paymentId: string;
  driverId: string;
  /** Every id this driver's weeks can be saved under. */
  driverIds: string[];
  driverName: string;
  kept: number;
  paidOn: string;
  /** The oldest open week they owe on, where it can be used. */
  owes: { week: string; owed: number } | null;
};

export async function listKeptMoney(organizationId: string, driverId?: string): Promise<KeptMoney[]> {
  const today = jamaicaToday();
  const { data, error } = await sb().rpc("svc_bank_driver_match_pool", { p_org: organizationId, p_from: today, p_to: today });
  if (error) throw new Error(error.message);
  const pool = (data || {}) as { kept?: Row[]; owes?: Row[]; drivers?: Row[] };
  const known = new Map<string, { ids: string[]; name: string }>();
  for (const d of pool.drivers || []) {
    const ids = [...new Set([d.id, d.otherId].filter(Boolean).map(String))];
    for (const id of ids) if (id === String(d.id) || !known.has(id)) known.set(id, { ids, name: String(d.name || "Driver") });
  }
  return (pool.kept || [])
    .map((k) => ({ k, who: known.get(String(k.driverId)) || { ids: [String(k.driverId)], name: "Driver" } }))
    .filter(({ who }) => !driverId || who.ids.includes(driverId))
    .map(({ k, who }) => {
      const owed = (pool.owes || [])
        .filter((w) => who.ids.includes(String(w.driverId)))
        .sort((a, b) => String(a.week).localeCompare(String(b.week)))[0];
      return {
        paymentId: String(k.id),
        driverId: String(k.driverId),
        driverIds: who.ids,
        driverName: who.name,
        kept: fromMinor(Number(k.keptMinor) || 0),
        paidOn: String(k.paidOn),
        owes: owed ? { week: String(owed.week), owed: fromMinor(Number(owed.owedMinor) || 0) } : null,
      };
    });
}

/** The id given first, then the driver's other ids in this company. */
export async function driverIdsOf(organizationId: string, driverId: string): Promise<string[]> {
  const rows = await driversByAnyId(organizationId, [driverId]);
  return [...new Set([driverId, ...rows.flatMap((d) => [d.id, d.otherId])])].filter(Boolean) as string[];
}

/** Drivers of this company by their main id or their second one. */
export async function driversByAnyId(
  organizationId: string,
  ids: string[],
): Promise<Array<{ id: string; otherId: string | null; name: string }>> {
  if (!ids.length) return [];
  const list = ids.map((id) => `"${id.replace(/["\\]/g, "")}"`).join(",");
  const { data, error } = await sb()
    .from("fleet_drivers")
    .select("id, name, other_id:payload_json->>driverId")
    .eq("organization_id", organizationId)
    .or(`id.in.(${list}),payload_json->>driverId.in.(${list})`);
  if (error) throw new Error(error.message);
  return ((data || []) as unknown as Row[]).map((d) => ({
    id: String(d.id),
    otherId: d.other_id ? String(d.other_id) : null,
    name: String(d.name || "Driver"),
  }));
}

export async function useKeptMoney(
  ctx: MoneyContext,
  id: string,
  opts: { week: string; amount: number; seenKept: number; owed: number },
): Promise<{ kept: number }> {
  const org = ctx.organizationId;
  if (!YMD.test(opts.week) || !(opts.amount > 0) || !Number.isFinite(opts.seenKept) || !Number.isFinite(opts.owed)) {
    throw new SettlementCommandError("INVALID_AMOUNT", "Pick the week and an amount above zero.", 400);
  }
  const transfer = await loadTransfer(org, id);
  // The week that owes can be saved under the driver's second id.
  let weekDriverId = transfer.driverId;
  for (const other of await driverIdsOf(org, transfer.driverId)) {
    const row = await loadPeriodDb(other, opts.week, org);
    if (row && Number(row.settlement_amount) < 0) {
      weekDriverId = other;
      break;
    }
  }
  await finishWalletRecords(org, weekDriverId);
  await openWeek(org, weekDriverId, opts.week);
  const result = await driverMoney("use_kept", {
    org,
    actor: ctx.actorId,
    paymentId: id,
    weekDriverId,
    week: opts.week,
    amountMinor: toMinor(opts.amount),
    seenKeptMinor: toMinor(opts.seenKept),
    owedMinor: toMinor(opts.owed),
  });
  await finishWalletRecordsQuietly(org, undefined, { ids: movementIds(result) });
  return { kept: fromMinor(Number(result.keptMinor) || 0) };
}

// ── Late matching (rule 20) ─────────────────────────────────────────────────

/**
 * A payment was just saved: look at the waiting bank lines again. Never fails the payment.
 * `day`: for a transfer or a driver's message, whose day the caller already knows.
 */
export async function rematchBankLines(organizationId: string, ids: string[], day?: string): Promise<void> {
  try {
    const { rematchWaitingLines } = await import("./bank_driver_lines.ts");
    await rematchWaitingLines(organizationId, ids, day);
  } catch (e) {
    console.warn("[settlement-money] bank lines not matched again", e instanceof Error ? e.message : String(e));
  }
}
