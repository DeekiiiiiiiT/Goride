/**
 * Host decision (Phase 0.4): one driver-week already costs 2–4 seconds of CPU
 * in production, past the 1 second edge budget. The loop that keeps the queue
 * under a minute runs in scripts/recon-worker.ts, one wake at a time.
 * Page routes do not import this file. Default host: container.
 */
import { getServiceClient } from "./service_client.ts";
import { periodEndForAnchor } from "../../../packages/finance-core/src/periodKey.ts";
import {
  allocateSharedCost,
  netCourierPayout,
  tollClosingBalance,
} from "../../../packages/finance-core/src/courierWeekMoney.ts";
import {
  DRIVER_SHADOW_MONEY_FIELDS,
  VEHICLE_SHADOW_MONEY_FIELDS,
  diffShadowMoney,
} from "../../../packages/finance-core/src/shadowMoney.ts";
import { prepareFuelWeekReports } from "./fuel_week_prepare.ts";
import { rebuildOneDriverPeriod } from "./driver_financial_periods.ts";
import { hashDriverWeekFacts, hashVehicleWeekFacts } from "./recon_unit_hash.ts";
import { nextAttemptStatus, plainComputeFailure } from "./recon_projection.ts";
import { advanceOpenCloseWorkflows } from "./recon_close_workflow.ts";
import { logReconPhase } from "./recon_phase_log.ts";
import { writeDriverWeekBlockers } from "./recon_week_blockers.ts";
import { decideDeskPublish } from "./recon_publish_timing.ts";
import { enqueueWeekDesk } from "./recon_desk_queue.ts";
import { runAlertPass } from "./recon_alerts.ts";
import { postDueFixedExpensesThroughToday } from "./fixed_expense_nightly.ts";
import { retryPendingLedgerBookings } from "./ledger_pending_bookings.ts";
import { lockSealedFinanceWeeks } from "./business_finance_week_read.ts";

export const RECON_WORKER_HOST_DECISION = "container" as const;

type UnitMessage = {
  organizationId?: string;
  unitKind?: string;
  weekKey?: string;
  driverId?: string | null;
  vehicleId?: string | null;
  /** Set by the nightly pass so a recompute can be compared to the last result. */
  reason?: string | null;
  /** Set on a week-picture job. Not a driver. */
  serviceLine?: string | null;
};

function sb() {
  return getServiceClient();
}

function recon() {
  return sb().schema("recon");
}

function mode(): "shadow" | "live" {
  return Deno.env.get("RECON_PROJECTION_MODE") === "shadow" ? "shadow" : "live";
}

function unitQuery(
  msg: UnitMessage,
  columns: string,
) {
  const weekKey = String(msg.weekKey || "").slice(0, 10);
  let query = recon()
    .from("projection_state")
    .select(columns)
    .eq("organization_id", String(msg.organizationId || ""))
    .eq("unit_kind", String(msg.unitKind || ""))
    .eq("week_key", weekKey);
  query = msg.driverId ? query.eq("driver_id", msg.driverId) : query.is("driver_id", null);
  query = msg.vehicleId ? query.eq("vehicle_id", msg.vehicleId) : query.is("vehicle_id", null);
  return query;
}

async function bumpFailure(msg: UnitMessage, error: string): Promise<"pending" | "failed"> {
  const { data } = await unitQuery(msg, "attempts").maybeSingle();
  const attempts = Number((data as { attempts?: number } | null)?.attempts || 0) + 1;
  const status = nextAttemptStatus(attempts);
  let update = recon()
    .from("projection_state")
    .update({
      attempts,
      status,
      last_error: plainComputeFailure(error),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", String(msg.organizationId || ""))
    .eq("unit_kind", String(msg.unitKind || ""))
    .eq("week_key", String(msg.weekKey || "").slice(0, 10));
  update = msg.driverId ? update.eq("driver_id", msg.driverId) : update.is("driver_id", null);
  update = msg.vehicleId ? update.eq("vehicle_id", msg.vehicleId) : update.is("vehicle_id", null);
  await update;
  return status;
}

/**
 * The unit's change stamp. Read it BEFORE any facts: a change saved after this moves the stamp, and
 * finishUnit then queues the unit again.
 */
async function readTouch(msg: UnitMessage): Promise<number | null> {
  const { data, error } = await unitQuery(msg, "touch_xid").maybeSingle();
  if (error) throw new Error(`week unit read failed: ${error.message}`);
  return (data as { touch_xid?: number | null } | null)?.touch_xid ?? null;
}

/** Marks the unit fresh, or queues it again when something changed since `touch` was read. */
async function finishUnit(msg: UnitMessage, touch: number | null, inputsHash: string): Promise<void> {
  const { data: fresh, error } = await recon().rpc("complete_unit", {
    p_org: msg.organizationId,
    p_kind: msg.unitKind,
    p_week: String(msg.weekKey || "").slice(0, 10),
    p_driver: msg.driverId || null,
    p_vehicle: msg.vehicleId || null,
    p_touch_xid: touch,
    p_inputs_hash: inputsHash,
    p_reason: msg.reason ?? null,
  });
  if (error) throw new Error(`week unit finish failed: ${error.message}`);
  if (fresh === false) {
    logReconPhase("unit_changed_during_calculation", Date.now(), {
      orgId: msg.organizationId,
      weekKey: msg.weekKey,
      unitKind: msg.unitKind,
      driverId: msg.driverId,
      vehicleId: msg.vehicleId,
    });
  }
}

async function enqueueUnit(
  orgId: string,
  kind: string,
  weekKey: string,
  driverId: string | null,
  vehicleId: string | null,
  reason: string | null,
): Promise<void> {
  const { error } = await sb().rpc("recon_enqueue_unit", {
    p_org: orgId,
    p_kind: kind,
    p_week: weekKey,
    p_driver: driverId,
    p_vehicle: vehicleId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

/** Nightly-only. Resolves cleared shadow rows and does not touch engine drifts. */
async function syncShadowMoney(opts: {
  organizationId: string;
  driverId: string;
  weekKey: string;
  kind: "fuel" | "earnings";
  deltas: Array<{ field: string; previous: number; next: number }>;
}): Promise<void> {
  const now = new Date().toISOString();
  const openFields = new Set<string>();
  for (const delta of opts.deltas) {
    const field = `shadow_${delta.field}`;
    openFields.add(field);
    const { error } = await sb().from("finance_recon_drift").upsert({
      organization_id: opts.organizationId,
      driver_id: opts.driverId,
      week_key: opts.weekKey,
      kind: opts.kind,
      field,
      statement_minor: Math.round(delta.previous * 100),
      engine_minor: Math.round(delta.next * 100),
      delta_minor: Math.round((delta.previous - delta.next) * 100),
      status: "open",
      source: "shadow",
      detected_at: now,
      resolved_at: null,
    }, { onConflict: "organization_id,driver_id,week_key,kind,field" });
    if (error) throw new Error(error.message);
  }
  const { data: openRows, error: loadErr } = await sb()
    .from("finance_recon_drift")
    .select("id, field")
    .eq("organization_id", opts.organizationId)
    .eq("driver_id", opts.driverId)
    .eq("week_key", opts.weekKey)
    .eq("kind", opts.kind)
    .eq("source", "shadow")
    .eq("status", "open");
  if (loadErr) throw new Error(loadErr.message);
  for (const row of openRows ?? []) {
    if (openFields.has(String((row as { field?: string }).field || ""))) continue;
    await sb()
      .from("finance_recon_drift")
      .update({ status: "resolved", resolved_at: now })
      .eq("id", (row as { id: string }).id);
  }
}

async function processVehicle(msg: UnitMessage, touch: number | null): Promise<void> {
  const orgId = String(msg.organizationId || "");
  const weekKey = String(msg.weekKey || "").slice(0, 10);
  const vehicleId = String(msg.vehicleId || "");
  const started = Date.now();
  const prepared = await prepareFuelWeekReports({
    orgId,
    weekStart: weekKey,
    weekEnd: periodEndForAnchor(weekKey),
    vehicleId,
    persistDistance: mode() === "live",
  });
  logReconPhase("worker_vehicle_week", started, {
    orgId,
    weekKey,
    vehicleId,
    rows: prepared.reports.length,
  });
  if (!prepared.ok) throw new Error(prepared.error || "Fuel week could not be calculated");
  const hash = await hashVehicleWeekFacts(orgId, weekKey, vehicleId);
  const { data: previous } = await recon()
    .from("fuel_vehicle_week_shadow")
    .select("payload")
    .eq("organization_id", orgId)
    .eq("week_key", weekKey)
    .eq("vehicle_id", vehicleId)
    .maybeSingle();
  const priorPayload = (previous as { payload?: { totalSpend?: number } } | null)?.payload ?? null;
  if (msg.reason === "nightly") {
    await syncShadowMoney({
      organizationId: orgId,
      driverId: vehicleId,
      weekKey,
      kind: "fuel",
      deltas: diffShadowMoney(
        priorPayload ? { totalSpend: priorPayload.totalSpend } : null,
        { totalSpend: prepared.totalSpend },
        VEHICLE_SHADOW_MONEY_FIELDS,
      ),
    });
  }
  await recon().from("fuel_vehicle_week_shadow").upsert({
    organization_id: orgId,
    week_key: weekKey,
    vehicle_id: vehicleId,
    inputs_hash: hash,
    payload: { reports: prepared.reports, totalSpend: prepared.totalSpend },
    computed_at: new Date().toISOString(),
  }, { onConflict: "organization_id,week_key,vehicle_id" });
  await finishUnit(msg, touch, hash);
}

async function processDriver(msg: UnitMessage, touch: number | null): Promise<void> {
  const orgId = String(msg.organizationId || "");
  const weekKey = String(msg.weekKey || "").slice(0, 10);
  const driverId = String(msg.driverId || "");
  const started = Date.now();
  const row = await rebuildOneDriverPeriod(driverId, weekKey);
  logReconPhase("worker_driver_week", started, { orgId, weekKey, driverId });
  const hash = await hashDriverWeekFacts(orgId, weekKey, driverId);
  const { data: previous } = await recon()
    .from("driver_week_shadow")
    .select("payload")
    .eq("organization_id", orgId)
    .eq("week_key", weekKey)
    .eq("driver_id", driverId)
    .maybeSingle();
  if (msg.reason === "nightly") {
    await syncShadowMoney({
      organizationId: orgId,
      driverId,
      weekKey,
      kind: "earnings",
      deltas: diffShadowMoney(
        (previous as { payload?: Record<string, unknown> } | null)?.payload ?? null,
        row as unknown as Record<string, unknown>,
        DRIVER_SHADOW_MONEY_FIELDS,
      ),
    });
  }
  await recon().from("driver_week_shadow").upsert({
    organization_id: orgId,
    week_key: weekKey,
    driver_id: driverId,
    inputs_hash: hash,
    payload: row as unknown as Record<string, unknown>,
    computed_at: new Date().toISOString(),
  }, { onConflict: "organization_id,week_key,driver_id" });
  await writeDriverWeekBlockers(orgId, weekKey, driverId, "rideshare");
  await finishUnit(msg, touch, hash);
}

async function processCourier(msg: UnitMessage, touch: number | null): Promise<void> {
  const orgId = String(msg.organizationId || "");
  const weekKey = String(msg.weekKey || "").slice(0, 10);
  const courierId = String(msg.driverId || "");
  const end = periodEndForAnchor(weekKey);
  const [rideshare, delivery, period, previous] = await Promise.all([
    sb().from("fleet_trips").select("id", { count: "exact", head: true })
      .eq("organization_id", orgId).eq("driver_id", courierId)
      .eq("service_line", "rideshare").gte("date", weekKey).lte("date", end),
    sb().from("fleet_trips").select("id", { count: "exact", head: true })
      .eq("organization_id", orgId).eq("driver_id", courierId)
      .eq("service_line", "rush_delivery").gte("date", weekKey).lte("date", end),
    sb().from("driver_financial_periods").select("driver_share, fuel_fleet_share, toll_charged_to_driver, toll_spend")
      .eq("driver_id", courierId).eq("period_anchor", weekKey).maybeSingle(),
    recon().from("courier_week_result").select("toll_closing")
      .eq("organization_id", orgId).eq("courier_id", courierId)
      .lt("week_key", weekKey).order("week_key", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const shared = allocateSharedCost(Number(period.data?.fuel_fleet_share) || 0, {
    rideshare: rideshare.count ?? 0,
    delivery: delivery.count ?? 0,
  });
  const net = netCourierPayout(
    Number(period.data?.driver_share) || 0,
    shared.delivery,
    Number(period.data?.toll_charged_to_driver) || 0,
  );
  const tollClosing = tollClosingBalance(
    Number((previous.data as { toll_closing?: number } | null)?.toll_closing) || 0,
    0,
    Number(period.data?.toll_spend) || 0,
  );
  const hash = await hashDriverWeekFacts(orgId, weekKey, courierId);
  await recon().from("courier_week_result").upsert({
    organization_id: orgId,
    week_key: weekKey,
    courier_id: courierId,
    shared_cost: shared.delivery,
    net_payout: net,
    toll_closing: tollClosing,
    inputs_hash: hash,
    payload: { shared, net, tollClosing },
    computed_at: new Date().toISOString(),
  }, { onConflict: "organization_id,week_key,courier_id" });
  await writeDriverWeekBlockers(orgId, weekKey, courierId, "rush_delivery");
  await finishUnit(msg, touch, hash);
}

async function processOne(msg: UnitMessage): Promise<void> {
  const touch = await readTouch(msg);
  if (msg.unitKind === "vehicle_week") return processVehicle(msg, touch);
  if (msg.unitKind === "courier_week") return processCourier(msg, touch);
  return processDriver(msg, touch);
}

type DeskTouch = {
  organizationId: string;
  weekKey: string;
  serviceLine: "rideshare" | "rush_delivery";
};

function deskLines(message: UnitMessage): DeskTouch[] {
  const organizationId = String(message.organizationId || "");
  const weekKey = String(message.weekKey || "").slice(0, 10);
  if (!organizationId || !weekKey) return [];
  const lines: Array<"rideshare" | "rush_delivery"> = message.unitKind === "courier_week"
    ? ["rush_delivery"]
    : message.unitKind === "vehicle_week"
    ? ["rideshare", "rush_delivery"]
    : ["rideshare"];
  return lines.map((serviceLine) => ({ organizationId, weekKey, serviceLine }));
}

async function publishDesk(orgId: string, line: "rideshare" | "rush_delivery", weekKey: string): Promise<void> {
  const { publishWeekDesk } = await import("./recon_routes.ts");
  await publishWeekDesk(orgId, line, weekKey, "recon-worker");
}

function parseMs(value: unknown): number | null {
  if (value == null) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * WRA-27 timing: publish only after 45 s with no new change for the week, and not
 * while a user hold is active (capped at 15 minutes in a row). A deferred publish
 * is queued again with a delay, so it is never dropped.
 */
/** WRA-43: a build must start this long after a request was queued to count as covering it. */
const REQUEST_COVERED_MARGIN_MS = 5_000;

async function publishDeskWhenQuiet(
  orgId: string,
  line: "rideshare" | "rush_delivery",
  weekKey: string,
  /** When this request was queued. A week already published after it needs no second publish (WRA-43). */
  enqueuedAt?: string | null,
): Promise<"published" | "deferred" | "already_published"> {
  const { data: run, error: runErr } = await recon()
    .from("week_runs")
    .select("id, desk_snapshot->>computeStartedAt")
    .eq("organization_id", orgId)
    .eq("service_line", line)
    .eq("week_key", weekKey)
    .maybeSingle();
  if (runErr) throw new Error(`week run read failed: ${runErr.message}`);
  // WRA-43: many changes in a row each queue a request; the first build that STARTED after a request was
  // queued covers it (a build that started earlier may have read the data before the change). The margin
  // covers the gap between the database clock (enqueued_at) and this server's clock (computeStartedAt).
  const builtFromMs = parseMs((run as { computeStartedAt?: string | null } | null)?.computeStartedAt);
  const enqueuedAtMs = parseMs(enqueuedAt);
  if (builtFromMs != null && enqueuedAtMs != null && builtFromMs - enqueuedAtMs >= REQUEST_COVERED_MARGIN_MS) {
    logReconPhase("desk_already_published", Date.now(), { orgId, weekKey, line });
    return "already_published";
  }
  const { data: lastUnit, error: unitErr } = await recon()
    .from("projection_state")
    .select("updated_at")
    .eq("organization_id", orgId)
    .eq("week_key", weekKey)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (unitErr) throw new Error(`week units read failed: ${unitErr.message}`);
  type Hold = { hold_until?: string | null; held_since?: string | null };
  let hold: Hold | null = null;
  if (run) {
    const { data, error } = await recon()
      .from("week_publish_holds")
      .select("hold_until, held_since")
      .eq("run_id", (run as { id: string }).id)
      .maybeSingle();
    if (error) throw new Error(`publish hold read failed: ${error.message}`);
    hold = (data as Hold | null) ?? null;
  }
  const decision = decideDeskPublish({
    nowMs: Date.now(),
    lastChangeAtMs: parseMs((lastUnit as { updated_at?: string } | null)?.updated_at),
    holdUntilMs: parseMs(hold?.hold_until),
    heldSinceMs: parseMs(hold?.held_since),
  });
  if (!decision.publish) {
    try {
      await enqueueWeekDesk(orgId, line, weekKey, decision.retryInSeconds);
    } catch (e) {
      throw new Error(`desk re-queue failed: ${e instanceof Error ? e.message : e}`);
    }
    logReconPhase("desk_deferred", Date.now(), { orgId, weekKey, line, reason: decision.reason, retryInSeconds: decision.retryInSeconds });
    return "deferred";
  }
  await publishDesk(orgId, line, weekKey);
  return "published";
}

/** Only so often per warm calculator: creating weeks walks every week of every org. */
const ENSURE_EVERY_MS = 10 * 60 * 1000;
const DESK_REQUEST_EVERY_MS = 10 * 60 * 1000;
let lastEnsureAt = 0;

/**
 * WRA-13 + WRA-39: the calculator creates every ended week (and adopts weeks the
 * money record already closed) through recon.ensure_ended_week_runs, then queues a
 * desk for any week that has never had one. Page reads never do this.
 */
export async function ensureWeekRunsAndDesks(nowMs = Date.now()): Promise<{ orgs: number; queued: number }> {
  if (nowMs - lastEnsureAt < ENSURE_EVERY_MS) return { orgs: 0, queued: 0 };
  lastEnsureAt = nowMs;

  const orgIds = new Set<string>();
  const { data: periodOrgs, error: periodErr } = await sb()
    .from("driver_financial_periods")
    .select("organization_id")
    .limit(10000);
  if (periodErr) throw new Error(`period orgs read failed: ${periodErr.message}`);
  for (const row of periodOrgs ?? []) {
    const id = String((row as { organization_id?: string }).organization_id || "");
    if (id) orgIds.add(id);
  }
  for (const orgId of orgIds) {
    const { error } = await recon().rpc("ensure_ended_week_runs", { p_org: orgId });
    if (error) console.warn("[recon] ensure weeks failed", orgId, error.message);
  }

  const staleBefore = new Date(nowMs - DESK_REQUEST_EVERY_MS).toISOString();
  const { data: missing, error: missingErr } = await recon()
    .from("week_runs")
    .select("id, organization_id, service_line, week_key, desk_requested_at")
    .is("desk_snapshot", null)
    .or(`desk_requested_at.is.null,desk_requested_at.lt.${staleBefore}`)
    .limit(25);
  if (missingErr) throw new Error(`missing desks read failed: ${missingErr.message}`);
  let queued = 0;
  for (const row of (missing ?? []) as Array<{ id: string; organization_id: string; service_line: string; week_key: string }>) {
    try {
      await enqueueWeekDesk(row.organization_id, row.service_line, String(row.week_key).slice(0, 10));
    } catch (e) {
      console.warn("[recon] desk enqueue failed", e instanceof Error ? e.message : e);
      continue;
    }
    await recon().from("week_runs").update({ desk_requested_at: new Date(nowMs).toISOString() }).eq("id", row.id);
    queued += 1;
  }
  return { orgs: orgIds.size, queued };
}

async function publishSettledDesks(touched: DeskTouch[]): Promise<void> {
  const seen = new Set<string>();
  for (const item of touched) {
    const key = `${item.organizationId}:${item.weekKey}:${item.serviceLine}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { count, error } = await recon()
      .from("projection_state")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", item.organizationId)
      .eq("week_key", item.weekKey)
      .eq("status", "pending");
    if (error) {
      console.warn("[recon] desk pending read failed", error.message);
      continue;
    }
    if ((count ?? 0) > 0) continue;
    try {
      // The desk publish works out the whole-week checks itself and saves them
      // in the same transaction as the desk (recon.publish_week_desk).
      await publishDeskWhenQuiet(item.organizationId, item.serviceLine, item.weekKey);
    } catch (e) {
      console.warn("[recon] desk publish failed", e instanceof Error ? e.message : e);
    }
  }
}

const publishedCloseDesks = new Set<string>();

async function publishSucceededCloseDesks(): Promise<void> {
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data, error } = await recon()
    .from("close_workflows")
    .select("organization_id, week_key, service_line")
    .in("state", ["succeeded", "blocked"])
    .gte("updated_at", since)
    .limit(5);
  if (error || !data) return;
  for (const row of data as Array<{ organization_id?: string; week_key?: string; service_line?: string }>) {
    const orgId = String(row.organization_id || "");
    const weekKey = String(row.week_key || "").slice(0, 10);
    const line = row.service_line === "rush_delivery" ? "rush_delivery" : "rideshare";
    const key = `${orgId}:${weekKey}:${line}`;
    if (!orgId || !weekKey || publishedCloseDesks.has(key)) continue;
    try {
      await publishDesk(orgId, line, weekKey);
      publishedCloseDesks.add(key);
    } catch (e) {
      console.warn("[recon] close desk publish failed", e instanceof Error ? e.message : e);
    }
  }
}

export async function processReconQueueBatch(qty = 1): Promise<{ processed: number; touched: DeskTouch[] }> {
  const { data, error } = await sb().rpc("recon_read_recompute_batch", { p_qty: qty, p_vt: 300 });
  if (error) {
    console.warn("[recon] queue read failed", error.message);
    return { processed: 0, touched: [] };
  }
  let processed = 0;
  const touched: DeskTouch[] = [];
  // The queue hands a batch over in no set order. Oldest first: a courier week is queued after the driver
  // week it is worked out from.
  const rows = ((data ?? []) as Array<{ msg_id: number; message: UnitMessage; enqueued_at?: string | null }>)
    .sort((a, b) => a.msg_id - b.msg_id);
  for (const row of rows) {
    const message = row.message || {};
    if (message.unitKind === "week_desk") {
      const line = message.serviceLine === "rush_delivery" ? "rush_delivery" : "rideshare";
      const orgId = String(message.organizationId || "");
      const weekKey = String(message.weekKey || "").slice(0, 10);
      try {
        if (orgId && weekKey) {
          await publishDeskWhenQuiet(orgId, line, weekKey, row.enqueued_at ?? null);
        }
        await sb().rpc("recon_archive_recompute", { p_msg_id: row.msg_id });
        processed += 1;
      } catch (e) {
        console.warn("[recon] week picture failed", e instanceof Error ? e.message : e);
      }
      continue;
    }
    try {
      await processOne(message);
      await sb().rpc("recon_archive_recompute", { p_msg_id: row.msg_id });
      processed += 1;
      touched.push(...deskLines(message));
    } catch (e) {
      const status = await bumpFailure(message, e instanceof Error ? e.message : "update failed");
      if (status === "failed") {
        await sb().rpc("recon_archive_recompute", { p_msg_id: row.msg_id });
        touched.push(...deskLines(message));
      }
    }
  }
  return { processed, touched };
}

export async function runNightlyIntegrity(): Promise<{
  enqueued: number;
  alerts: string[];
  startedAt: string;
  weekKeys: string[];
}> {
  const startedAt = new Date().toISOString();
  const alerts: string[] = [];
  try {
    const posted = await postDueFixedExpensesThroughToday(startedAt.slice(0, 10));
    if (posted.failed > 0) alerts.push("fixed_expense_post_failed");
    console.log(JSON.stringify({ fixedExpenseNightly: posted }));
  } catch (err) {
    alerts.push("fixed_expense_post_failed");
    console.error("[fixed-expense-nightly]", err);
  }
  try {
    const retried = await retryPendingLedgerBookings();
    if (retried.failed > 0) alerts.push("ledger_booking_failed");
    console.log(JSON.stringify({ pendingLedgerBookings: retried }));
  } catch (err) {
    alerts.push("ledger_booking_failed");
    console.error("[ledger-pending]", err);
  }
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 120);
  const sinceKey = since.toISOString().slice(0, 10);
  const { data: periods } = await sb()
    .from("driver_financial_periods")
    .select("organization_id, driver_id, period_anchor, status")
    .gte("period_anchor", sinceKey)
    .limit(5000);
  const closedByOrg = new Map<string, string[]>();
  const weekKeys = new Set<string>();
  let enqueued = 0;
  for (const row of periods ?? []) {
    const orgId = String((row as { organization_id?: string }).organization_id || "");
    const driverId = String((row as { driver_id?: string }).driver_id || "");
    const weekKey = String((row as { period_anchor?: string }).period_anchor || "").slice(0, 10);
    const status = String((row as { status?: string }).status || "");
    if (!orgId || !driverId || !weekKey) continue;
    if (status === "closed") {
      const list = closedByOrg.get(orgId) ?? [];
      if (!list.includes(weekKey)) list.push(weekKey);
      closedByOrg.set(orgId, list);
      continue;
    }
    await enqueueUnit(orgId, "driver_week", weekKey, driverId, null, "nightly");
    weekKeys.add(weekKey);
    enqueued += 1;
  }
  for (const [orgId, weeks] of closedByOrg) {
    try {
      await lockSealedFinanceWeeks(orgId, weeks);
    } catch (err) {
      console.warn("[finance-period-lock]", orgId, err);
    }
  }
  for (const [orgId, weeks] of closedByOrg) {
    const recent = weeks.sort().slice(-4);
    for (const weekKey of recent) {
      weekKeys.add(weekKey);
      for (const row of periods ?? []) {
        if (String((row as { organization_id?: string }).organization_id) !== orgId) continue;
        if (String((row as { period_anchor?: string }).period_anchor || "").slice(0, 10) !== weekKey) continue;
        if (String((row as { status?: string }).status) !== "closed") continue;
        await enqueueUnit(
          orgId,
          "driver_week",
          weekKey,
          String((row as { driver_id?: string }).driver_id || ""),
          null,
          "nightly",
        );
        enqueued += 1;
      }
    }
  }

  const keys = [...weekKeys];
  if (keys.length) {
    const { data: vehicles } = await recon()
      .from("projection_state")
      .select("organization_id, week_key, vehicle_id")
      .eq("unit_kind", "vehicle_week")
      .in("week_key", keys);
    for (const vehicle of vehicles ?? []) {
      const orgId = String((vehicle as { organization_id?: string }).organization_id || "");
      const weekKey = String((vehicle as { week_key?: string }).week_key || "").slice(0, 10);
      const vehicleId = String((vehicle as { vehicle_id?: string }).vehicle_id || "");
      if (!orgId || !weekKey || !vehicleId) continue;
      await enqueueUnit(orgId, "vehicle_week", weekKey, null, vehicleId, "nightly");
      enqueued += 1;
    }
  }

  const { data: health } = await sb().rpc("recon_queue_health");
  const oldest = Number((health as { oldestSeconds?: number } | null)?.oldestSeconds || 0);
  const failed = Number((health as { failedUnits?: number } | null)?.failedUnits || 0);
  if (oldest > 300) alerts.push("queue_older_than_5_minutes");
  if (failed > 0) alerts.push("dead_letter");
  const { data: cpu } = await recon()
    .from("projection_state")
    .select("id")
    .ilike("last_error", "%compute resources%")
    .limit(1);
  if ((cpu ?? []).length > 0) alerts.push("cpu_shutdown");
  for (const kind of alerts) {
    await recon().from("worker_alerts").insert({ kind, detail: health ?? {} });
    console.error(JSON.stringify({ reconAlert: kind, health }));
  }
  await recon().from("worker_alerts").insert({
    kind: "nightly_started",
    detail: { startedAt, enqueued, weekKeys: keys },
  });
  return { enqueued, alerts, startedAt, weekKeys: keys };
}

/** The nightly check that has started and not finished, if one is open. Survives a restart. */
export async function loadOpenNightly(): Promise<{ startedAt: string; weekKeys: string[] } | null> {
  const { data, error } = await recon()
    .from("worker_alerts")
    .select("kind, detail")
    .in("kind", ["nightly_started", "shadow_ok", "shadow_mismatch"])
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0] as { kind?: string; detail?: { startedAt?: string; weekKeys?: string[] } } | undefined;
  if (!row || row.kind !== "nightly_started") return null;
  return {
    startedAt: String(row.detail?.startedAt || ""),
    weekKeys: Array.isArray(row.detail?.weekKeys) ? row.detail.weekKeys.map((key) => String(key)) : [],
  };
}

/** Call once the nightly queue has drained. Writes shadow_ok or shadow_mismatch. */
export async function finishNightlyIntegrity(
  startedAt: string,
  weekKeys: string[],
): Promise<{ mismatches: number; drained: boolean }> {
  const { data: health } = await sb().rpc("recon_queue_health");
  const oldest = (health as { oldestSeconds?: number | null } | null)?.oldestSeconds;
  if (oldest != null && Number(oldest) > 0) return { mismatches: -1, drained: false };

  let mismatches = 0;
  if (weekKeys.length) {
    const { count, error } = await sb()
      .from("finance_recon_drift")
      .select("id", { count: "exact", head: true })
      .eq("source", "shadow")
      .eq("status", "open")
      .in("week_key", weekKeys);
    if (error) throw new Error(error.message);
    mismatches = count ?? 0;
    const { count: failedUnits, error: failedErr } = await recon()
      .from("projection_state")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed")
      .in("week_key", weekKeys);
    if (failedErr) throw new Error(failedErr.message);
    mismatches += failedUnits ?? 0;
  }
  const kind = mismatches > 0 ? "shadow_mismatch" : "shadow_ok";
  await recon().from("worker_alerts").insert({
    kind,
    detail: { startedAt, mismatches, weekKeys },
  });
  if (mismatches > 0) console.error(JSON.stringify({ reconAlert: kind, mismatches, startedAt }));
  return { mismatches, drained: true };
}

export async function runReconWorkerTick(qty = 1): Promise<{ processed: number; workflows: number }> {
  try {
    await ensureWeekRunsAndDesks();
  } catch (e) {
    console.warn("[recon] ensure weeks pass failed", e instanceof Error ? e.message : e);
  }
  const processed = await processReconQueueBatch(qty);
  try {
    // WRA-31: raise / resolve alerts and send the SMS steps (throttled to every 10 minutes).
    await runAlertPass();
  } catch (e) {
    console.warn("[recon] alert pass failed", e instanceof Error ? e.message : e);
  }
  // Settle blockers and desks before a workflow reads them.
  await publishSettledDesks(processed.touched);
  const workflows = await advanceOpenCloseWorkflows(1);
  await publishSucceededCloseDesks();
  return { processed: processed.processed, workflows };
}
