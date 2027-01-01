/**
 * Driver offline P0.4 — the server's stop-sending-twice key (docs/driver-offline-plan.md 4.4, 4.5, 8.1).
 *
 * Every phone item has one key (a uuid) made when the driver first saves it. Every try sends it
 * as `Idempotency-Key`. In front of a handler, `offlineReceiptMiddleware`:
 *
 * 1. no header → the handler runs as before (old app versions, Fleet staff);
 * 2. a stored receipt with the same content → the first result again; nothing is written twice;
 * 3. a stored receipt with different content → 409 KEY_REUSED (a phone-fix case), nothing changes;
 * 4. otherwise the handler runs; a 2xx reply is recorded before it is sent. If the receipt cannot
 *    be stored the reply becomes 503 so the phone tries again (the handler's own stable ids make
 *    that retry land on the same record).
 *
 * A business refusal (closed week, car not his at capture, report closed, feature off) is not an
 * error for the driver: the handler stores the item for Fleet review and replies with
 * `acceptedForReviewBody(...)`; the receipt keeps `accepted_review` and the phone shows
 * "Sent — your fleet will check it".
 *
 * The receipt is not a permission bypass: the user comes from the session, never the body, and
 * the handler's own checks run on every first attempt.
 */
import type { Context, Next } from "npm:hono@4.3.11";

type Rec = Record<string, unknown>;

export const OFFLINE_OPERATIONS = [
  "fuel_cash",
  "fuel_gas_card",
  "fuel_split",
  "cash_toll",
  "trip",
  "check_in",
  "kit_check",
  "report_new",
  "report_update",
  "service_paper",
  "service_paper_page",
  "maintenance_request",
] as const;
export type OfflineOperation = typeof OFFLINE_OPERATIONS[number];

/** Internal reasons only; the driver never sees these words. */
export const REVIEW_REASONS = [
  "CLOSED_WEEK",
  "VEHICLE_NOT_YOURS_AT_CAPTURE",
  "REPORT_CLOSED",
  "MODULE_DISABLED",
  /** Phone checklist (18 Dec): the driver never types a toll amount; Fleet reads it off the photo. */
  "AMOUNT_NOT_READ",
  /** The feature is paused; it goes in by itself when the pause ends. */
  "PAUSED",
] as const;
export type ReviewReason = typeof REVIEW_REASONS[number];

export type ReceiptStatus = "done" | "accepted_review";

export interface ReceiptRow {
  user_id: string;
  organization_id: string | null;
  client_item_id: string;
  operation: OfflineOperation;
  request_hash: string;
  status: ReceiptStatus;
  review_reason: ReviewReason | null;
  result: Rec;
}

export interface ReceiptStore {
  get(userId: string, clientItemId: string): Promise<ReceiptRow | null>;
  /** Stores once; a second store for the same key returns the first row unchanged. */
  put(row: ReceiptRow): Promise<ReceiptRow>;
}

export const KEY_REUSED_CODE = "KEY_REUSED";
export const KEY_REUSED_MESSAGE =
  "This saved item changed after it was first sent. It was not sent twice.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The header's key: "" when absent, null when present but not a uuid. */
export function readIdempotencyKey(raw: string | null | undefined): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return "";
  return UUID_RE.test(v) ? v.toLowerCase() : null;
}

/** Same value → same text, whatever the key order. */
export function stableJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const obj = value as Rec;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(",")}}`;
}

export async function requestHash(operation: OfflineOperation, fields: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(`${operation}\n${stableJson(fields)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Cash fuel: the fields that say "this is the same fill". Photo links are left out (each fill
 * photo has one fixed file, S4), and so is anything the phone adds at send time.
 */
export function fuelCashHashFields(tx: Rec): Rec {
  const m = (tx.metadata && typeof tx.metadata === "object" ? tx.metadata : {}) as Rec;
  return {
    id: str(tx.id),
    category: str(tx.category),
    type: str(tx.type),
    amount: num(tx.amount),
    quantity: num(tx.quantity),
    date: str(tx.date),
    time: str(tx.time),
    driverId: str(tx.driverId),
    vehicleId: str(tx.vehicleId),
    paymentMethod: str(tx.paymentMethod),
    captureId: str(m.captureId).toLowerCase(),
    capturedAt: str(m.capturedAt),
    fuelVolume: num(m.fuelVolume),
    odometer: num(tx.odometer ?? m.odometer),
  };
}

/**
 * Gas Card fuel (P0.5): the fill's own facts. The card id is left out (the server may attach it)
 * and so are photo links (one fixed file per photo).
 */
export function fuelGasCardHashFields(entry: Rec): Rec {
  const m = (entry.metadata && typeof entry.metadata === "object" ? entry.metadata : {}) as Rec;
  return {
    id: str(entry.id),
    date: str(entry.date),
    time: str(entry.time),
    driverId: str(entry.driverId),
    vehicleId: str(entry.vehicleId),
    amount: num(entry.amount),
    liters: num(entry.liters),
    odometer: num(entry.odometer),
    captureId: str(m.captureId).toLowerCase(),
    capturedAt: str(m.capturedAt),
  };
}

/** Gas Card + Cash (P0.5): the group and both halves' facts; the pump total is in it when read. */
export function fuelSplitHashFields(body: Rec): Rec {
  const cash = (body.cashTransaction && typeof body.cashTransaction === "object" ? body.cashTransaction : {}) as Rec;
  const card = (body.cardFuelEntry && typeof body.cardFuelEntry === "object" ? body.cardFuelEntry : {}) as Rec;
  const cm = (cash.metadata && typeof cash.metadata === "object" ? cash.metadata : {}) as Rec;
  return {
    fillGroupId: str(body.fillGroupId).toLowerCase(),
    cashId: str(cash.id),
    cardId: str(card.id),
    date: str(cash.date),
    time: str(cash.time),
    driverId: str(cash.driverId || card.driverId),
    vehicleId: str(cash.vehicleId || card.vehicleId),
    odometer: num(cash.odometer ?? card.odometer),
    splitPumpTotal: num(cm.splitPumpTotal),
    fuelVolume: num(cm.fuelVolume),
    captureId: str(cm.captureId).toLowerCase(),
    capturedAt: str(cm.capturedAt),
  };
}

/** The reply for work stored for Fleet review (200, never a driver-facing refusal). */
export function acceptedForReviewBody(input: { reviewId: string; reason: ReviewReason; data?: unknown }): Rec {
  return {
    success: true,
    acceptedForReview: true,
    reviewId: input.reviewId,
    reviewReason: input.reason,
    ...(input.data !== undefined ? { data: input.data } : {}),
  };
}

export interface ReceiptMiddlewareOptions {
  operation: OfflineOperation;
  store: ReceiptStore;
  /** Signed-in user from the session (never from the body). */
  userIdOf: (c: Context) => string;
  orgIdOf: (c: Context) => string | null;
  /** false = this request is not a phone item for this operation; run the handler as before. */
  applies?: (body: Rec) => boolean;
  hashFieldsOf: (body: Rec) => unknown;
  /** The ids/state a retry needs, from the handler's 2xx reply. Kept small. */
  resultOf: (reply: Rec) => Rec;
  /** The reply for a re-send whose receipt is stored. */
  replay: (c: Context, row: ReceiptRow) => Promise<Response>;
}

function isReviewReason(v: unknown): v is ReviewReason {
  return typeof v === "string" && (REVIEW_REASONS as readonly string[]).includes(v);
}

export function offlineReceiptMiddleware(opts: ReceiptMiddlewareOptions) {
  return async (c: Context, next: Next): Promise<Response | void> => {
    const key = readIdempotencyKey(c.req.header("Idempotency-Key"));
    if (key === "") return await next();
    if (key === null) {
      return c.json({ error: "The item key is not valid.", code: "BAD_IDEMPOTENCY_KEY" }, 400);
    }
    const userId = opts.userIdOf(c);
    if (!userId) return await next();

    let body: Rec;
    try {
      body = (await c.req.json()) as Rec;
    } catch {
      return await next();
    }
    if (!body || typeof body !== "object" || (opts.applies && !opts.applies(body))) return await next();

    const hash = await requestHash(opts.operation, opts.hashFieldsOf(body));
    const keyReused = () =>
      c.json({ error: KEY_REUSED_MESSAGE, code: KEY_REUSED_CODE }, 409);

    let existing: ReceiptRow | null = null;
    try {
      existing = await opts.store.get(userId, key);
    } catch (e) {
      console.error(`[offline-receipt] read failed ${opts.operation} ${key}`, e);
      return c.json({ error: "Please try again.", code: "RECEIPT_UNAVAILABLE" }, 503);
    }
    if (existing) {
      if (existing.request_hash !== hash) return keyReused();
      return await opts.replay(c, existing);
    }

    await next();

    const res = c.res;
    if (!res || res.status < 200 || res.status >= 300) return;
    let reply: Rec = {};
    try {
      reply = (await res.clone().json()) as Rec;
    } catch {
      reply = {};
    }
    const review = reply.acceptedForReview === true && isReviewReason(reply.reviewReason);
    const row: ReceiptRow = {
      user_id: userId,
      organization_id: opts.orgIdOf(c),
      client_item_id: key,
      operation: opts.operation,
      request_hash: hash,
      status: review ? "accepted_review" : "done",
      review_reason: review ? (reply.reviewReason as ReviewReason) : null,
      result: {
        ...opts.resultOf(reply),
        ...(review ? { reviewId: str(reply.reviewId) } : {}),
      },
    };
    try {
      const stored = await opts.store.put(row);
      // Two tries raced: the first one stored wins; different content is a reused key.
      if (stored.request_hash !== hash) c.res = keyReused();
    } catch (e) {
      console.error(`[offline-receipt] store failed ${opts.operation} ${key}`, e);
      c.res = c.json({ error: "Please try again.", code: "RECEIPT_NOT_STORED" }, 503);
    }
  };
}

/** Receipts through the service-role client (public view + put function; plan 4.5). */
export function supabaseReceiptStore(client: {
  from: (t: string) => any;
  rpc: (fn: string, args: Rec) => any;
}): ReceiptStore {
  return {
    async get(userId, clientItemId) {
      const { data, error } = await client
        .from("fleet_driver_offline_receipts")
        .select("user_id, organization_id, client_item_id, operation, request_hash, status, review_reason, result")
        .eq("user_id", userId)
        .eq("client_item_id", clientItemId)
        .maybeSingle();
      if (error) throw new Error(error.message || "receipt read failed");
      return (data as ReceiptRow | null) ?? null;
    },
    async put(row) {
      const { data, error } = await client.rpc("driver_offline_receipt_put", {
        p_user_id: row.user_id,
        p_organization_id: row.organization_id,
        p_client_item_id: row.client_item_id,
        p_operation: row.operation,
        p_request_hash: row.request_hash,
        p_status: row.status,
        p_review_reason: row.review_reason,
        p_result: row.result,
      });
      if (error) throw new Error(error.message || "receipt store failed");
      const stored = (Array.isArray(data) ? data[0] : data) as ReceiptRow | null;
      if (!stored || !stored.request_hash) throw new Error("receipt store returned nothing");
      return stored;
    },
  };
}
