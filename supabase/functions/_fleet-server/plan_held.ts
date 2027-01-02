/**
 * Driver work for a feature that is off, view only or paused (docs/plans/fleet-packages.md, section 10).
 * Nothing a driver sends is refused or lost: the whole request is kept, the phone is told "Saved", and when the
 * fleet gets the feature (or the pause ends) the same request goes in again, as that driver, through the same address.
 * Photos are already stored before the phone sends the entry, so keeping the request keeps the photo.
 */
import type { Context } from "npm:hono@4.3.11";
import { timingSafeEqual } from "../_shared/timingSafeEqual.ts";
import { acceptedForReviewBody, readIdempotencyKey, type ReviewReason, stableJson, supabaseReceiptStore } from "./driver_offline_receipts.ts";
import type { WorkReviewRow, WorkType } from "./driver_work_review.ts";
import type { FeatureKey } from "./plan_addresses.ts";

type Rec = Record<string, unknown>;
export type HeldKind = { type: WorkType; feature: FeatureKey; server: string };

const HELD: readonly (readonly [RegExp, WorkType, FeatureKey, string])[] = [
  [/^\/fuel-entries$/, "fuel_fill", "fuel", "fleet-fuel"],
  [/^\/fuel\/split-fill$/, "split_fill", "split_fill", "fleet-fuel"],
  [/^\/toll\/v2\/driver-cash$/, "toll_receipt", "tolls", "fleet-toll"],
  [/^\/service-papers$/, "service_paper", "service_papers", "fleet-ops"],
  [/^\/service-papers\/[^/]+\/pages$/, "service_paper", "service_papers", "fleet-ops"],
  [/^\/maintenance-requests$/, "maintenance_request", "inspections", "fleet-ops"],
  [/^\/maintenance-inspection-findings$/, "inspection", "inspections", "fleet-ops"],
  [/^\/inventory\/driver\/reports$/, "car_kit", "driver_car_kit", "fleet-core"],
  [/^\/inventory\/driver\/reports\/[^/]+\/updates$/, "car_kit", "driver_car_kit", "fleet-core"],
  [/^\/inventory\/driver\/kit-check$/, "car_kit", "driver_car_kit", "fleet-core"],
  [/^\/fuel-disputes$/, "question", "fuel", "fleet-core"],
  [/^\/claims$/, "question", "tolls", "fleet-claims"],
];

/** More that is kept while the whole company is look only: Base work, and "I sent the money". */
const HELD_LOOKING: typeof HELD = [
  [/^\/trips$/, "manual_trip", "base", "fleet-core"],
  [/^\/check-ins$/, "handover", "base", "fleet-core"],
  [/^\/driver-pay-info\/sent$/, "question", "driver_pay", "fleet-ops"],
];
export function heldWhileLooking(method: string, path: string, record: FeatureKey | null): HeldKind | null {
  const hit = method === "POST" ? HELD_LOOKING.find(([at]) => at.test(path)) : undefined;
  return hit ? { type: hit[1], feature: hit[2], server: hit[3] } : heldKind(method, path, record);
}

/** What kind of driver work this is, or null when it isn't something to keep. `record` is the kind of /transactions record. */
export function heldKind(method: string, path: string, record: FeatureKey | null): HeldKind | null {
  if (method !== "POST") return null;
  if (path === "/transactions") {
    return record === "fuel" ? { type: "fuel_fill", feature: "fuel", server: "fleet-core" }
      : record === "tolls" ? { type: "toll_receipt", feature: "tolls", server: "fleet-core" }
      : null;
  }
  const hit = HELD.find(([at]) => at.test(path));
  return hit ? { type: hit[1], feature: hit[2], server: hit[3] } : null;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const obj = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
/** What was sent, a record or a list, or null when it is neither. The request stays readable for the next step. */
export async function sentBody(c: Context): Promise<Rec | unknown[] | null> {
  const text = await c.req.raw.clone().text();
  if (!/^\s*[{[]/.test(text)) return null;
  try { return JSON.parse(text) as Rec | unknown[]; } catch (e) { console.warn("[plan] the request was not readable:", e instanceof Error ? e.message : e); return null; }
}
export async function sentRecord(c: Context): Promise<Rec | null> {
  const body = await sentBody(c);
  return body && !Array.isArray(body) ? body : null;
}
/** The record inside the request, whatever wraps it. A phone sends one trip as a list of one. */
export const innerRecord = (body: Rec | unknown[]): Rec => (Array.isArray(body) ? obj(body[0]) : "cashTransaction" in body ? obj(body.cashTransaction) : "transaction" in body ? obj(body.transaction) : body);

/** When it happened. The day typed on the record decides the week, so it comes first. */
export function workTime(body: Rec | unknown[], now = new Date()): string {
  const r = innerRecord(body);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(str(r.date))?.[0];
  if (day) {
    const time = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(str(r.time));
    return new Date(`${day}T${time ? `${time[1].padStart(2, "0")}:${time[2]}` : "12:00"}:00-05:00`).toISOString();
  }
  for (const v of [r.capturedAt, obj(r.metadata).capturedAt, r.occurred_at, r.occurredAt, r.timestamp]) {
    const t = Date.parse(str(v));
    if (Number.isFinite(t) && t <= now.getTime() + 86_400_000) return new Date(t).toISOString();
  }
  return now.toISOString();
}

/** One key per item. Old apps send none, so the same content gives the same key. */
export async function workKey(header: string | undefined, userId: string, path: string, body: Rec | unknown[]): Promise<string> {
  const sent = readIdempotencyKey(header);
  if (sent) return sent;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}\n${path}\n${stableJson(body)}`)));
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const db = async () => (await import("./service_client.ts")).getServiceClient();
const saved = (c: Context, id: string, reason: ReviewReason) =>
  c.json({ id, ...acceptedForReviewBody({ reviewId: id, reason, data: { id } }) }) as unknown as Response;

/** Was this same item kept earlier? Then the phone hears "Saved" again, even after the feature came back. */
export async function alreadyKept(c: Context, userId: string, path: string, body: Rec | unknown[]): Promise<Response | null> {
  const key = await workKey(c.req.header("Idempotency-Key"), userId, path, body);
  const { data, error } = await (await db()).from("fleet_driver_work_review").select("id, reason_code").eq("user_id", userId).eq("client_item_id", key).not("feature_key", "is", null).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? saved(c, String(data.id), data.reason_code as ReviewReason) : null;
}

/** null = this item already went in before, so its own address answers with the first result. */
export async function keepDriverWork(c: Context, user: { userId: string }, orgId: string, path: string, body: Rec | unknown[], kind: HeldKind, reason: "MODULE_DISABLED" | "PAUSED"): Promise<Response | null> {
  const client = await db();
  const key = await workKey(c.req.header("Idempotency-Key"), user.userId, path, body);
  if (c.req.header("Idempotency-Key") && await supabaseReceiptStore(client as never).get(user.userId, key)) return null;
  const { getFleetDriverContext } = await import("../_shared/fleetDriverContext.ts");
  const driver = await getFleetDriverContext(user.userId).catch((e) => { console.warn("[plan] the driver's car could not be read, kept without it:", e instanceof Error ? e.message : e); return null; });
  const record = innerRecord(body);
  const { data, error } = await client.rpc("svc_plan_hold", {
    p_org: orgId, p_user: user.userId, p_driver: str(record.driverId) || str((driver as Rec | null)?.driverId) || user.userId, p_key: key, p_type: kind.type, p_feature: kind.feature,
    p_reason: reason, p_vehicle: str(record.vehicleId) || str((driver as Rec | null)?.assignedVehicleId) || null, p_at: workTime(body),
    p_request: { server: kind.server, path, body },
  });
  if (error || !data) throw new Error(error?.message || "driver work was not kept");
  return saved(c, String(data), reason);
}

// ── Putting it in ───────────────────────────────────────────────────────────────────────────────
const HELD_HEADER = "X-Plan-Kept-Work";
const secret = () => Deno.env.get("FLEET_CRON_SECRET") || Deno.env.get("CRON_SECRET") || "";

/** The kept item this request is putting in, or null. Only this server knows the secret, and the item itself names the driver. */
export async function keptWorkBeingAdded(c: Context): Promise<{ id: string; userId: string; orgId: string } | null> {
  const id = c.req.header(HELD_HEADER);
  const given = c.req.header("X-Fleet-Cron-Secret") || "";
  if (!id || !given || !secret() || !timingSafeEqual(given, secret())) return null;
  const { data, error } = await (await db()).from("fleet_driver_work_review").select("id, user_id, organization_id, status, feature_key").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.status !== "needs_review" || !data.feature_key || !data.organization_id) return null;
  return { id: String(data.id), userId: String(data.user_id), orgId: String(data.organization_id) };
}

export type PutInResult = { ok: true; recordType: string; recordId: string | null } | { ok: false; status: number; code: string; error?: string };

/** What staff read off the photos themselves, while photo reading is stopped. */
export type TypedNumbers = { amount?: number; litres?: number; odometer?: number };
export function typedNumbers(v: unknown): TypedNumbers | null {
  const b = obj(v);
  const n = (x: unknown, max: number) => (typeof x === "number" && Number.isFinite(x) && x > 0 && x <= max ? x : undefined);
  const t = { amount: n(b.amount, 10_000_000), litres: n(b.litres, 2_000), odometer: n(b.odometer, 5_000_000) };
  return t.amount || t.litres || t.odometer ? t : null;
}
/** Only a fuel fill is typed by hand. The money keeps the sign it was sent with. */
export function withTyped(type: string, body: Rec | unknown[], t?: TypedNumbers | null): Rec | unknown[] {
  if (!t || type !== "fuel_fill" || Array.isArray(body)) return body;
  const wrap = "cashTransaction" in body ? "cashTransaction" : "transaction" in body ? "transaction" : null;
  const r = innerRecord(body);
  const out = { ...r };
  if (t.amount) out.amount = Number(r.amount) < 0 || str(r.type) === "Expense" ? -t.amount : t.amount;
  if (t.litres) out["liters" in r || !("quantity" in r) ? "liters" : "quantity"] = t.litres;
  if (t.odometer) out.odometer = t.odometer;
  return wrap ? { ...body, [wrap]: out } : out;
}

/**
 * Money a driver laid out, moved to a later week by staff: it goes into that week's pay, and the real day stays on the record.
 * A gas card fill keeps its day: its money comes from the card statement, which is matched by day. So does a split's card part.
 * A cash toll keeps its day too: the toll screen books it into the open week itself.
 * Never a day still to come: put in before that week starts, it goes into the week running now, which is still open.
 */
export function inLaterWeek(row: Pick<WorkReviewRow, "later_week" | "payload_json">, body: Rec | unknown[], now = new Date()): Rec | unknown[] {
  const here = new Date(now.getTime() - 5 * 36e5); // Jamaica, all year
  const thisMonday = new Date(here.getTime() - ((here.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const moved = str(row.later_week).slice(0, 10), week = moved > thisMonday ? thisMonday : moved, path = str((row.payload_json as Rec).path);
  if (path === "/trips" && week) {
    return (Array.isArray(body) ? body : [body]).map((one) => {
      const t = obj(one), was = str(t.date);
      return was.slice(0, 10) >= week ? one : { ...t, capturedDate: t.capturedDate ?? (was || null), date: week, requestTime: `${week}T17:00:00.000Z`, bookedIntoOpenWeek: true };
    });
  }
  if (Array.isArray(body)) return body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || !["/transactions", "/fuel-entries", "/fuel/split-fill"].includes(path)) return body;
  const wrap = "cashTransaction" in body ? "cashTransaction" : "transaction" in body ? "transaction" : null;
  const r = innerRecord(body), m = obj(r.metadata);
  if (path === "/fuel-entries" && /gas_?card|company_card/i.test(`${str(r.paymentSource)} ${str(m.paymentSource)}`)) return body;
  const day = str(r.date).slice(0, 10);
  if (day >= week) return body;
  const out = { ...r, date: week, time: "00:00:00", metadata: { ...m, capturedDate: m.capturedDate ?? (day || null), capturedTime: m.capturedTime ?? (str(r.time) || null), bookedIntoOpenWeek: true } };
  return wrap ? { ...body, [wrap]: out } : out;
}

/** Sends the kept request again. The item's own id is the key, so a second try can't add it twice. */
export async function putInKeptWork(row: Pick<WorkReviewRow, "id" | "work_type" | "payload_json" | "later_week">, send: typeof fetch = fetch, typed?: TypedNumbers | null): Promise<PutInResult> {
  const p = row.payload_json as { server?: string; path?: string; body?: Rec | unknown[] };
  if (!p.server || !p.path || !heldServers.has(p.server)) return { ok: false, status: 409, code: "NOT_ADDED" };
  const res = await send(`${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/${p.server}${p.path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": row.id, [HELD_HEADER]: row.id, "X-Fleet-Cron-Secret": secret() },
    body: JSON.stringify(inLaterWeek(row, withTyped(row.work_type, p.body ?? {}, typed))),
  });
  const reply = obj(await res.json().catch(() => ({})));
  if (!res.ok) {
    console.warn(`[plan] kept work ${row.id} was not added: ${res.status} ${str(reply.code)} ${str(reply.error)}`);
    return { ok: false, status: res.status >= 500 ? 500 : 409, code: str(reply.code) || "NOT_ADDED", error: str(reply.message) || str(reply.error) || undefined };
  }
  const made = obj(reply.data ?? reply.transaction ?? reply.entry);
  return { ok: true, recordType: row.work_type, recordId: str(reply.id) || str(made.id) || str(reply.charge_id) || null };
}
const heldServers = new Set(["fleet-core", "fleet-fuel", "fleet-toll", "fleet-ops", "fleet-claims"]);

/** What the fleet sees of one kept item: never the whole request. */
export function keptSummary(row: Pick<WorkReviewRow, "payload_json">): Rec {
  const sent = (row.payload_json as Rec).body, body = obj(sent);
  const r = innerRecord(Array.isArray(sent) ? sent : body);
  const m = obj(r.metadata);
  const n = (...v: unknown[]) => { for (const x of v) { const k = Number(x); if (x !== null && x !== undefined && x !== "" && Number.isFinite(k) && k !== 0) return Math.abs(k); } return null; };
  const pages = Array.isArray(body.pages) ? (body.pages as Rec[]) : [];
  const photos = [r.receiptUrl, r.receiptPhotoUrl, r.photoUrl, r.pumpPhotoUrl, r.receipt_url, r.receipt_photo_url, m.receiptUrl, m.pumpPhotoUrl, m.odometerProofUrl, r.odometerProofUrl,
    ...pages.map((x) => x.fileUrl), ...(Array.isArray(r.photoUrls) ? r.photoUrls : []), ...(Array.isArray(r.photos) ? r.photos : [])].map(str).filter((u) => u.startsWith("http"));
  return {
    amount: n(r.amount, body.amount, m.splitPumpTotal, body.paidAmount),
    litres: n(r.liters, r.quantity, m.fuelVolume),
    odometer: n(r.odometer, m.odometer),
    note: str(r.note) || str(r.description) || str(r.notes) || null,
    photos: [...new Set(photos)].slice(0, 12),
  };
}
