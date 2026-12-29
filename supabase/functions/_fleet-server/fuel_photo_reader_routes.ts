/**
 * Fuel log offline-first — S6 run route + S10 driver numbers (docs/fuel-log-offline-first-audit.md).
 *
 * POST /fuel/photo-read/run                         scheduler only (fleet-fuel-cron, every 10 min)
 * POST /fuel/driver-fill/:transactionId/numbers      driver adds total / litres or a new pump photo
 * POST /fuel/fill/:transactionId/numbers             Fleet "Save numbers" in the Review Queue (fuel.edit_entry)
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import * as gemini from "./gemini_service.ts";
import { type AiCaller, aiCallerOf } from "./ai_allowance.ts";
import { getServiceClient } from "./service_client.ts";
import type { RbacUser } from "./rbac_middleware.ts";
import { requirePermission } from "./rbac_middleware.ts";
import { belongsToOrg } from "./org_scope.ts";
import { authorizeCronOrServiceRole } from "../_shared/authorizeCronOrServiceRole.ts";
import { readOdometerPhoto } from "./odometer_photo_read.ts";
import {
  applyDriverNumbers,
  applyFleetNumbers,
  canDriverAddNumbers,
  canFleetAddNumbers,
  PHOTO_READ_WAITING,
} from "./fuel_offline_fill.ts";
import { bytesToDataUrl, runFuelPhotoReader, type PhotoReaderDeps } from "./fuel_photo_reader.ts";
import {
  AUTO_APPROVAL_REASON,
  cleanFillProblems,
  HISTORY_DAYS,
  minusDays,
  odometerCheckMeta,
  odometerOutOfLine,
  phoneReadFill,
  priceOutOfLine,
  tryAutoApproveCleanFill,
  type RecentFill,
} from "./fuel_auto_approve.ts";
import { linkTransactionToVerifiedStation, type VerifiedClaimStation } from "./fuel_driver_claim_station.ts";
import { decideStation, registerStationCheckRoutes } from "./station_check_release.ts";
import { claimPendingTransaction, releaseTransactionClaim, stillHoldsClaim } from "./fuel_review_claim.ts";
import { ensureFuelEntryForApprovedTx } from "./fuel_posted_guarantee.ts";
import { enrichRecordWithDriverVehicle } from "./driver_vehicle_assignment.ts";
import { applyEvidenceResolution } from "./evidence_routes.ts";
import { resolveTankCapacity } from "./fuel_logic.ts";
import { persistSplitFill } from "./fuel_split_fill.ts";
import {
  finishRefusedSplitWithNumbers,
  finishSplitWithNumbers,
  isRefusedSplitRow,
  isSplitHoldingRow,
  mayWriteHoldingRow,
  supabaseSplitIntakeStore,
  type SplitIntakeJobDeps,
  type SplitIntakeRow,
} from "./fuel_split_intake.ts";

type Rec = Record<string, unknown>;

const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const PHOTO_FETCH_TIMEOUT_MS = 20_000;

async function openPhoto(url: string): Promise<string> {
  if (!/^https:\/\//i.test(url)) throw new Error("photo address is not https");
  const res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_FETCH_TIMEOUT_MS), redirect: "follow" });
  if (!res.ok) throw new Error(`photo ${res.status}`);
  const type = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  if (!type.startsWith("image/")) throw new Error(`photo is ${type}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES) throw new Error("photo size");
  return bytesToDataUrl(bytes, type);
}

async function readOdometer(dataUrl: string, who: AiCaller): Promise<number | null> {
  return (await readOdometerPhoto(dataUrl, { route: "fuel_photo_reader/odometer", ...who })).reading;
}

async function readPump(dataUrl: string, who: AiCaller) {
  const r = await gemini.processFuelReceiptVision(dataUrl, who);
  return { amount: r.amount ?? null, liters: r.liters ?? null, odometer: r.odometer ?? null };
}

function productionDeps(): PhotoReaderDeps {
  const db = getServiceClient();
  return {
    claim: async (limit) => {
      const { data, error } = await db.rpc("fuel_photo_read_claim", { p_limit: limit });
      if (error) throw new Error(`claim failed: ${error.message}`);
      return (data || []) as Array<{ transaction_id: string; organization_id: string | null; attempts: number; user_id?: string | null }>;
    },
    finish: async (id, outcome, lastError, retryAt) => {
      const { error } = await db.rpc("fuel_photo_read_finish", {
        p_transaction_id: id,
        p_outcome: outcome,
        p_last_error: lastError,
        p_retry_at: retryAt,
      });
      if (error) console.warn("[photo-read] finish failed", id, error.message);
    },
    postpone: async (id, retryAt, why) => {
      const { error } = await db.rpc("fuel_photo_read_postpone", { p_transaction_id: id, p_retry_at: retryAt, p_why: why });
      if (error) console.warn("[photo-read] postpone failed", id, error.message);
    },
    loadFill: async (id) => (await kv.get(`transaction:${id}`)) as Rec | null,
    saveFill: (fill) => kv.set(`transaction:${String(fill.id)}`, fill),
    openPhoto,
    readPump,
    readOdometer,
    now: () => new Date(),
    tankCapacity,
    priceCheck: pumpPriceCheck,
    autoApprove: (fill) => tryAutoApproveCleanFill(fill, autoApproveDeps()),
    splitIntake: splitIntakeDeps(db),
  };
}

/** The waiting-split pieces the reader and Fleet's "Save numbers" share. */
export function splitIntakeDeps(db: ReturnType<typeof getServiceClient>): Omit<SplitIntakeJobDeps, "openPhoto" | "readPump" | "now"> {
  return {
    store: supabaseSplitIntakeStore(db),
    tankCapacity,
    persist: async (body, row) => {
      const saved = await persistSplitFill(asDriverWhoSent(row), body as Parameters<typeof persistSplitFill>[1]);
      if (!saved.ok) return saved;
      return { ok: true, data: { cashTransactionId: saved.data.cashTransactionId, cardFuelEntryId: saved.data.cardFuelEntryId } };
    },
    getFill: async (id) => (await kv.get(`transaction:${id}`)) as Rec | null,
    putHoldingRow: async (record) => {
      const key = `transaction:${String(record.id)}`;
      const existing = (await kv.get(key)) as Rec | null;
      // Never over a finished cash part, and never over a row Fleet already decided.
      if (!mayWriteHoldingRow(existing)) return;
      if (existing && String(existing.status || "").toLowerCase() !== "pending") return;
      await kv.set(key, record);
    },
  };
}

/**
 * The split save reads the company and driver from the signed-in user. A pending intake is saved
 * later by the reader, so it runs as the driver and company stored with the intake (checked when
 * the phone sent it), never as anyone else.
 */
function asDriverWhoSent(row: SplitIntakeRow): Context {
  const user = {
    userId: row.user_id,
    organizationId: row.organization_id,
    resolvedRole: "driver",
    rawRole: "driver",
  } as unknown as RbacUser;
  return { get: (key: string) => (key === "rbacUser" ? user : undefined) } as unknown as Context;
}

/** The split save stamps the company from the signed-in user: here, the kept fill's own company and driver. */
function asCompanyOfFill(fill: Rec): Context {
  const user = {
    userId: String(fill.driverId || ""),
    organizationId: String(fill.organizationId || ""),
    resolvedRole: "driver",
    rawRole: "driver",
  } as unknown as RbacUser;
  return { get: (key: string) => (key === "rbacUser" ? user : undefined) } as unknown as Context;
}

/**
 * Reason the just-read price per litre looks wrong, or null. Compared with this car's recent
 * fills; with no history (or when it can't be loaded) the fixed Jamaica range is used.
 */
async function pumpPriceCheck(fill: Rec): Promise<string | null> {
  const m = (fill.metadata || {}) as Rec;
  const amount = Math.abs(Number(fill.amount)) || null;
  const liters = Number(m.fuelVolume) || Number(fill.quantity) || null;
  const orgId = String(fill.organizationId || "");
  const vehicleId = String(fill.vehicleId || "");
  let fills: RecentFill[] = [];
  if (orgId && vehicleId) {
    const date = String(fill.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    try {
      fills = await loadRecentFills(orgId, vehicleId, minusDays(date, HISTORY_DAYS), date, String(fill.id || ""));
    } catch (e) {
      console.warn(`[price-check] ${String(fill.id)}:`, e instanceof Error ? e.message : e);
    }
  }
  return priceOutOfLine(amount, liters, fills);
}

const getStation = async (stationId: string) => (await kv.get(`station:${stationId}`)) as Rec | null;

/**
 * Same steps as the Review Queue's Approve (POST /expenses/approve, "From location"): link
 * Roam's station (or leave it blank), attach the car, post the fuel log, mark Approved, start the photo
 * clock. "blocked" when the fill can't be posted (no car); "lost" when someone else
 * decided it first. Nothing is saved in either case.
 */
async function approveLikeReviewQueue(
  tx: Rec,
  token: string,
  resolved?: VerifiedClaimStation | null,
  method?: string,
): Promise<"approved" | "blocked" | "lost"> {
  const id = String(tx.id);
  const orgId = String(tx.organizationId || "") || null;
  // Roam's station (Station check or sure GPS), never a guess. Not sure = the fill arrives here blank.
  if (resolved) linkTransactionToVerifiedStation(tx, resolved, { method: method || "roam_station_check" });
  Object.assign(tx, await enrichRecordWithDriverVehicle(tx, orgId));
  if (!(await stillHoldsClaim(id, token))) return "lost";
  // deno-lint-ignore no-explicit-any
  const posted = await ensureFuelEntryForApprovedTx(tx as any, {
    source: "Auto Approval",
    stationName: resolved?.name,
    matchedStation: resolved,
    decisionReason: "AUTO_AI_STATION",
    stamp: (rec) => (orgId && !rec.organizationId ? { ...rec, organizationId: orgId } : rec),
  });
  if (posted.blockedNoVehicle || !posted.fuelEntry) return "blocked";
  const nowIso = new Date().toISOString();
  tx.status = "Approved";
  tx.isReconciled = true;
  tx.metadata = {
    ...(tx.metadata as Rec),
    approvedAt: nowIso,
    approvalReason: AUTO_APPROVAL_REASON,
    needsLogReview: undefined,
    stationGateHold: false,
    holdReason: undefined,
    holdTimestamp: undefined,
    decisionReason: "AUTO_AI_STATION",
  };
  if (!(await stillHoldsClaim(id, token))) return "lost";
  await kv.set(`transaction:${id}`, tx);
  const deleteAfter = await applyEvidenceResolution(getServiceClient(), "transaction", id, new Date());
  if (deleteAfter) {
    tx.metadata = { ...(tx.metadata as Rec), evidenceDeleteAfter: deleteAfter };
    await kv.set(`transaction:${id}`, tx);
  }
  console.log(`[photo-read] auto-approved clean fill ${id} (fuel log ${posted.fuelEntry?.id})`);
  return "approved";
}

async function loadRecentFills(
  orgId: string,
  vehicleId: string,
  fromDate: string,
  toDate: string,
  excludeTransactionId?: string,
): Promise<RecentFill[]> {
  const { data, error } = await getServiceClient()
    .from("fleet_fuel_entries")
    .select("date, amount, liters, odometer, transaction_id")
    .eq("organization_id", orgId)
    .eq("vehicle_id", vehicleId)
    .gte("date", fromDate)
    .lte("date", toDate)
    .order("date", { ascending: false })
    .limit(200);
  if (error) throw new Error(`recent fills: ${error.message}`);
  // A fill never counts as its own "last fill".
  const rows = ((data || []) as Rec[]).filter(
    (r) => !excludeTransactionId || String(r.transaction_id || "") !== excludeTransactionId,
  );
  return rows.map((r): RecentFill => ({
    date: String(r.date || ""),
    amount: r.amount == null ? null : Math.abs(Number(r.amount)),
    liters: r.liters == null ? null : Number(r.liters),
    odometer: r.odometer == null ? null : Number(r.odometer),
  }));
}

/**
 * Metadata that sends a fill to the odometer check when its odometer is out of line with the
 * car's last fill (lower, or more than MAX_KM_SINCE_LAST past it); null when it is fine or
 * can't be compared. When the history can't be loaded, it goes to the check too (safe side).
 */
export async function odometerOutOfLineFlag(fill: Rec, orgId: string | null | undefined): Promise<Rec | null> {
  const vehicleId = String(fill.vehicleId || "");
  if (!orgId || !vehicleId || !(Number(fill.odometer) > 0)) return null;
  const date = String(fill.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  let check: ReturnType<typeof odometerOutOfLine>;
  try {
    const fills = await loadRecentFills(orgId, vehicleId, minusDays(date, HISTORY_DAYS), date, String(fill.id || ""));
    check = odometerOutOfLine(fill, fills);
  } catch (e) {
    console.warn(`[odometer-check] ${String(fill.id)}:`, e instanceof Error ? e.message : e);
    return odometerCheckMeta("Couldn't compare the odometer with the last fill — check the photo", null);
  }
  return check.reason ? odometerCheckMeta(check.reason, check.last) : null;
}

/** The car's tank in litres, or null when it isn't on file. */
async function tankCapacity(vehicleId: string): Promise<number | null> {
  const cap = resolveTankCapacity(await kv.get(`vehicle:${vehicleId}`));
  return cap > 0 ? cap : null;
}

/**
 * A fill whose numbers were read on the phone, and Roam isn't sure of the station: what else is wrong
 * with it. Empty = it may approve itself. A check that can't run counts as a problem.
 */
export async function noStationFillProblems(fill: Rec, orgId: string | null | undefined): Promise<string[]> {
  const vehicleId = String(fill.vehicleId || "");
  if (!orgId || !vehicleId) return ["No car on the fill"];
  const date = String(fill.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  try {
    const recentFills = await loadRecentFills(orgId, vehicleId, minusDays(date, HISTORY_DAYS), date, String(fill.id || ""));
    return cleanFillProblems(phoneReadFill(fill), { recentFills, tankCapacity: await tankCapacity(vehicleId) });
  } catch (e) {
    console.warn(`[no-station-check] ${String(fill.id)}:`, e instanceof Error ? e.message : e);
    return ["Couldn't compare it with the car's other fills"];
  }
}

function autoApproveDeps() {
  let token = "";
  return {
    loadRecentFills: (orgId: string, vehicleId: string, fromDate: string, toDate: string) =>
      loadRecentFills(orgId, vehicleId, fromDate, toDate),
    tankCapacity,
    claim: async (id: string) => {
      token = (await claimPendingTransaction(id)) || "";
      return token || null;
    },
    stillHolds: stillHoldsClaim,
    release: releaseTransactionClaim,
    approve: (tx: Rec, station?: VerifiedClaimStation | null, method?: string) =>
      approveLikeReviewQueue(tx, token, station, method),
    decideStation,

    load: async (id: string) => (await kv.get(`transaction:${id}`)) as Rec | null,
    save: (tx: Rec) => kv.set(`transaction:${String(tx.id)}`, tx),
    now: () => new Date(),
  };
}

/**
 * Put a fill on the reader's queue. DSH CR-07: throws on failure, so the request fails and the
 * phone keeps the fill and sends it again (the re-send puts it on the queue then).
 */
export async function enqueueFuelPhotoRead(transactionId: string, organizationId: string | null | undefined, sentBy?: string): Promise<void> {
  const { error } = await getServiceClient().rpc("fuel_photo_read_enqueue", {
    p_transaction_id: transactionId,
    p_organization_id: organizationId ?? null,
    p_user_id: sentBy ?? null,
  });
  if (error) throw new Error(`photo read queue: ${error.message}`);
}

/** Every id the signed-in driver can appear under on a fill. */
async function callerDriverIds(user: RbacUser): Promise<string[]> {
  const ids = new Set<string>([user.userId]);
  try {
    const { data } = await getServiceClient()
      .from("fleet_drivers")
      .select("id")
      .eq("user_id", user.userId)
      .limit(5);
    for (const d of (data || []) as Rec[]) if (d.id) ids.add(String(d.id));
  } catch {
    // Sign-in id alone is still checked.
  }
  return [...ids];
}

// deno-lint-ignore no-explicit-any
export function registerFuelPhotoReaderRoutes(app: Hono<any>, BASE_PATH: string): void {
  app.post(`${BASE_PATH}/fuel/photo-read/run`, async (c: Context) => {
    const auth = await authorizeCronOrServiceRole(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      const result = await runFuelPhotoReader(productionDeps());
      return c.json({ success: true, ...result });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[photo-read] run failed", msg);
      return c.json({ error: msg }, 500);
    }
  });

  registerStationCheckRoutes(app, BASE_PATH, (fill) => tryAutoApproveCleanFill(fill, autoApproveDeps()));

  app.post(`${BASE_PATH}/fuel/driver-fill/:transactionId/numbers`, async (c: Context) => {
    const rbacUser = c.get("rbacUser") as RbacUser | undefined;
    if (!rbacUser) return c.json({ error: "Unauthorized: No user context" }, 401);
    const id = String(c.req.param("transactionId") || "").trim();
    if (!id) return c.json({ error: "Fill id required" }, 400);

    const fill = (await kv.get(`transaction:${id}`)) as Rec | null;
    if (!fill) return c.json({ error: "Not found" }, 404);
    if (!canDriverAddNumbers(fill, await callerDriverIds(rbacUser))) {
      return c.json({ error: "Forbidden", message: "Only the driver can add numbers to their own fill while it waits." }, 403);
    }
    // A waiting Gas Card + Cash fill is read by its own split job; Fleet types its numbers if needed.
    if (isSplitHoldingRow(fill) || isRefusedSplitRow(fill)) {
      return c.json({ error: "Your fleet will check this fill. You don't need to do anything.", code: "SPLIT_WAITING" }, 409);
    }

    const body = await c.req.json().catch(() => ({})) as Rec;
    const next = applyDriverNumbers(fill, {
      total: body.total,
      liters: body.liters,
      pumpPhotoUrl: body.pumpPhotoUrl,
    }, new Date().toISOString());
    if ("error" in next) return c.json({ error: next.error }, 400);

    await kv.set(`transaction:${id}`, next);
    if ((next.metadata as Rec | undefined)?.photoReadStatus === PHOTO_READ_WAITING) {
      await enqueueFuelPhotoRead(id, String(fill.organizationId || "") || null, aiCallerOf(c).userId);
    }
    return c.json({ success: true, data: next });
  });

  // Fleet Review Queue "Save numbers". "Save and approve" = this, then the existing approve.
  app.post(`${BASE_PATH}/fuel/fill/:transactionId/numbers`, requirePermission("fuel.edit_entry"), async (c: Context) => {
    const rbacUser = c.get("rbacUser") as RbacUser | undefined;
    const id = String(c.req.param("transactionId") || "").trim();
    if (!id) return c.json({ error: "Fill id required" }, 400);
    const fill = (await kv.get(`transaction:${id}`)) as Rec | null;
    if (!fill || !belongsToOrg(fill, c)) return c.json({ error: "Not found" }, 404);
    if (!canFleetAddNumbers(fill)) {
      return c.json({ error: "This fill isn't waiting for numbers." }, 409);
    }
    const body = await c.req.json().catch(() => ({})) as Rec;
    const next = applyFleetNumbers(fill, { total: body.total, liters: body.liters }, String(rbacUser?.userId || ""), new Date().toISOString());
    if ("error" in next) return c.json({ error: next.error }, 400);
    // Driver offline P0.5: a waiting Gas Card + Cash fill — the numbers make its card and cash parts.
    if (isSplitHoldingRow(fill)) {
      const intakeId = String((fill.metadata as Rec | undefined)?.splitIntakeId || "");
      const m = next.metadata as Rec;
      const done = await finishSplitWithNumbers(
        intakeId,
        { total: Math.abs(Number(next.amount)), liters: Number(m.fuelVolume), byUserId: String(rbacUser?.userId || ""), odometer: Number(body.odometer) || undefined },
        { ...splitIntakeDeps(getServiceClient()), now: () => new Date() },
      );
      if (!done.ok) return c.json({ error: done.error, code: "SPLIT_NOT_MADE" }, done.status as 404 | 409 | 503);
      const cash = await kv.get(`transaction:${done.cashTransactionId}`);
      return c.json({ success: true, splitMade: true, cardFuelEntryId: done.cardFuelEntryId, data: cash });
    }
    // Older S9 row for a refused phone split: same — make both halves, then the kept row is Void.
    if (isRefusedSplitRow(fill)) {
      const m = next.metadata as Rec;
      const done = await finishRefusedSplitWithNumbers(
        fill,
        { total: Math.abs(Number(next.amount)), liters: Number(m.fuelVolume), byUserId: String(rbacUser?.userId || ""), odometer: Number(body.odometer) || undefined },
        {
          persist: async (splitBody) => {
            const saved = await persistSplitFill(asCompanyOfFill(fill), splitBody as Parameters<typeof persistSplitFill>[1]);
            if (!saved.ok) return saved;
            return { ok: true, data: { cashTransactionId: saved.data.cashTransactionId, cardFuelEntryId: saved.data.cardFuelEntryId } };
          },
          saveRow: (row) => kv.set(`transaction:${id}`, row),
          now: () => new Date(),
        },
      );
      if (!done.ok) return c.json({ error: done.error, code: "SPLIT_NOT_MADE" }, done.status as 409 | 503);
      const cash = await kv.get(`transaction:${done.cashTransactionId}`);
      return c.json({ success: true, splitMade: true, cardFuelEntryId: done.cardFuelEntryId, data: cash, replaced: id });
    }
    await kv.set(`transaction:${id}`, next);
    return c.json({ success: true, data: next });
  });
}
