/**
 * Scan service papers (docs/service-papers-scan-plan.md §5) — the routes, in fleet-ops.
 *
 * Driver (signed in, own papers only):
 *   POST /service-papers                     send a paper (the phone's captureId makes a re-send the same paper)
 *   POST /service-papers/:id/pages           add pages (never removes one)
 *   POST /service-papers/:id/paid            fix what I paid, until Fleet opens the paper
 *   GET  /service-papers/mine                my sent papers (D5 fields only)
 * Fleet (vehicles.edit):
 *   POST /service-papers                     a paper scanned in Fleet (source 'fleet')
 *   GET  /service-papers[?view=open|all]     Papers to check
 *   GET  /service-papers/count               the badge
 *   GET  /service-papers/:id                 one paper: pages, read lines, driver, car, possible expense, twin
 *   POST /service-papers/:id/open            Fleet opened it (the driver can no longer change what he paid)
 *   POST /service-papers/:id/reject          Not accepted, reason required. No money.
 *   POST /service-papers/:id/needs-page      Ask the driver for another page
 *   POST /service-papers/:id/join            Same bill as an earlier paper. Never automatic.
 *   POST /service-papers/:id/expense-match   "Did the driver already log this?" same / different
 *   POST /service-papers/:id/log             link the saved service; absorbs a "same bill" expense
 * Scheduler:
 *   POST /service-papers/read/run            cron every 5 minutes (also run right after a paper is sent)
 *
 * The driver never reads the tables: he only gets what /mine returns. Money moves only when Fleet saves the
 * service through the existing Log service save; this file never writes ledger rows except removing the
 * ledger row of a driver expense Fleet said is the same bill.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { effectiveRole, hasPermission, requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import * as kv from "./kv_store.tsx";
import { recordBelongsToOrg } from "../_shared/orgRecordScope.ts";
import { expandDriverIdVariants, resolveDriverVehicleAssignment } from "./driver_vehicle_assignment.ts";
import { driverHadVehicleAt } from "./driver_work_review.ts";
import { authorizeCronOrServiceRole } from "../_shared/authorizeCronOrServiceRole.ts";
import { bytesToDataUrl } from "./fuel_photo_reader.ts";
import { readPaperPages } from "./service_paper_read.ts";
import { runServicePaperReader, type PaperReaderDeps } from "./service_paper_reader.ts";
import { applyMaintenancePaybackCorrections, maintenancePaybackSentence } from "./settlement_corrections.ts";
import { checkWorkOrderPaper, linkWorkOrderPaper } from "./service_work_orders_routes.ts";
import { markEvidenceFilesDeleted, parseStoragePathFromUrl, R2_PRIVATE_BUCKET_ID } from "./evidence_storage.ts";
// Paper photos live only on R2: delete there directly (no Supabase Storage fallback in this bundle).
import { r2FromEnv } from "../_shared/objectStorage/r2Client.ts";
import {
  FLAG_WORDS,
  OPEN_STATUSES,
  UUID_RE,
  canDriverFixPaid,
  driverStatus,
  shortDay,
  splitGroups,
  readSplitBody,
  rejectedPageKeys,
  REJECTED_KEEP_DAYS,
  pageFileKey,
  pageUrlBelongs,
  paybackAmountFor,
  readAmount,
  readCreateBody,
  readPages,
  readPaid,
  type PageIn,
} from "./service_papers_core.ts";

type Rec = Record<string, unknown>;
type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};

const PAPERS = "fleet_service_papers";
const PAGES = "fleet_service_paper_pages";
const LINES = "fleet_service_paper_lines";
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const PAGE_FETCH_TIMEOUT_MS = 20_000;

function db() {
  return getServiceClient();
}

function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message?: unknown }).message);
  return String(e);
}

function userOf(c: Context): RbacUser | undefined {
  return c.get("rbacUser") as RbacUser | undefined;
}

function actorOf(c: Context): string | null {
  const id = userOf(c)?.userId;
  return id && UUID_RE.test(String(id)) ? String(id) : null;
}

function isFleet(user: RbacUser | undefined): boolean {
  return !!user && hasPermission(effectiveRole(user), "vehicles.edit");
}

function isDriver(user: RbacUser | undefined): boolean {
  return !!user && effectiveRole(user) === "driver";
}

async function bodyOf(c: Context): Promise<Rec> {
  try {
    const b = await c.req.json();
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Rec) : {};
  } catch {
    return {};
  }
}

function reasonOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t.length >= 2 ? t.slice(0, 300) : null;
}

/** Every id the signed-in driver can appear under: their sign-in id and their fleet driver record. */
async function callerDriverIds(user: RbacUser, orgId: string): Promise<string[]> {
  const ids = new Set<string>([user.userId]);
  const { data } = await db().from("fleet_drivers").select("id").eq("user_id", user.userId).eq("organization_id", orgId).limit(5);
  for (const d of (data || []) as Rec[]) if (d.id) ids.add(String(d.id));
  return [...ids];
}

/** One step for the paper and its pages (public.service_paper_put): a re-send is the same paper; no pages → repaired. */
async function putPaper(paper: Rec, pages: Rec[]): Promise<{ id: string; created: boolean; repaired: boolean; otherCompany: boolean }> {
  const { data, error } = await db().rpc("service_paper_put", { p_paper: paper, p_pages: pages });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Rec | null;
  return {
    id: String(row?.paper_id ?? ""),
    created: row?.created === true,
    repaired: row?.repaired === true,
    otherCompany: row?.other_company === true,
  };
}

async function loadPaper(orgId: string, id: string): Promise<Rec | null> {
  if (!UUID_RE.test(id)) return null;
  const { data, error } = await db().from(PAPERS).select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as Rec | null) ?? null;
}

async function vehicleInOrg(orgId: string, vehicleId: string): Promise<Rec | null> {
  const { data } = await db()
    .from("fleet_vehicles")
    .select("id, license_plate, make, model, year, current_driver_id")
    .eq("organization_id", orgId)
    .eq("id", vehicleId)
    .maybeSingle();
  return (data as Rec | null) ?? null;
}

/** The page bytes behind a stored file link (the link redirects to a short-lived private file). */
async function openPage(url: string): Promise<{ base64: string; mime: string }> {
  if (!/^https:\/\//i.test(url)) throw new Error("page address is not https");
  const res = await fetch(url, { signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS), redirect: "follow" });
  if (!res.ok) throw new Error(`page ${res.status}`);
  const mime = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  if (!mime.startsWith("image/") && mime !== "application/pdf") throw new Error(`page is ${mime}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PAGE_BYTES) throw new Error("page size");
  return { base64: bytesToDataUrl(bytes, mime).split(",")[1] ?? "", mime };
}

export function serviceReaderDeps(): PaperReaderDeps {
  return {
    claim: async (limit) => {
      const { data, error } = await db().rpc("service_paper_read_claim", { p_limit: limit });
      if (error) throw error;
      return (data || []) as Array<{ paper_id: string; organization_id: string | null; attempts: number }>;
    },
    finish: async (id, outcome, lastError, retryAt) => {
      const { error } = await db().rpc("service_paper_read_finish", {
        p_paper_id: id,
        p_outcome: outcome,
        p_last_error: lastError,
        p_retry_at: retryAt,
      });
      if (error) throw error;
    },
    postpone: async (id, retryAt, why) => {
      const { error } = await db().rpc("service_paper_read_postpone", { p_paper_id: id, p_retry_at: retryAt, p_why: why });
      if (error) throw error;
    },
    loadPaper: async (id) => {
      const { data } = await db().from(PAPERS).select("*").eq("id", id).maybeSingle();
      return (data as Rec | null) ?? null;
    },
    loadPages: async (id) => {
      const { data } = await db().from(PAGES).select("file_url, kind, page_no").eq("paper_id", id).order("page_no");
      return (data || []) as Array<{ file_url: string; kind: string; page_no: number }>;
    },
    carPlate: async (vehicleId) => {
      const { data } = await db().from("fleet_vehicles").select("license_plate").eq("id", vehicleId).maybeSingle();
      return ((data as Rec | null)?.license_plate as string | null) ?? null;
    },
    findTwin: async (orgId, fingerprint, paperId) => {
      const { data } = await db()
        .from(PAPERS)
        .select("id")
        .eq("organization_id", orgId)
        .eq("fingerprint", fingerprint)
        .neq("id", paperId)
        .not("status", "in", "(rejected,joined)")
        .order("created_at")
        .limit(1);
      return ((data || [])[0] as Rec | undefined)?.id ? String((data as Rec[])[0].id) : null;
    },
    savePaper: async (id, patch) => {
      // Only while the read is still wanted: Fleet may have typed it in meanwhile.
      const { error } = await db().from(PAPERS).update(patch).eq("id", id).eq("read_status", "waiting");
      if (error) throw error;
    },
    saveLines: async (id, rows) => {
      const { data: edited } = await db().from(LINES).select("id").eq("paper_id", id).eq("human_edited", true).limit(1);
      if ((edited || []).length) return;
      const del = await db().from(LINES).delete().eq("paper_id", id);
      if (del.error) throw del.error;
      if (rows.length) {
        const ins = await db().from(LINES).insert(rows);
        if (ins.error) throw ins.error;
      }
    },
    openPage,
    read: (pages, who) => readPaperPages(pages, "fleet-ops/service-papers/read", who),
    now: () => new Date(),
  };
}

async function enqueueRead(paperId: string, orgId: string): Promise<void> {
  const { error } = await db().rpc("service_paper_read_enqueue", { p_paper_id: paperId, p_organization_id: orgId });
  if (error) throw error;
}

/** Read straight away when the edge runtime lets work finish after the answer; the timer is the fallback. */
function readSoon(): void {
  const job = runServicePaperReader(serviceReaderDeps(), 2).catch((e) => console.warn("[service-papers] read now:", errText(e)));
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  rt?.waitUntil?.(job);
}

function pageRows(paperId: string, pages: PageIn[], afterSend: boolean): Rec[] {
  return pages.map((p) => ({
    paper_id: paperId,
    page_no: p.pageNo,
    kind: p.kind,
    file_url: p.fileUrl,
    mime: p.mime,
    bytes: p.bytes,
    added_after_send: afterSend,
  }));
}

/** What the driver's My sent papers list shows, and nothing else. */
export function driverView(
  row: Rec,
  plate: string | null,
  pageCount: number,
  twinDate: string | null,
  extra: { firstPageUrl?: string | null; logged?: { total: number | null; jobs: string[] } | null } = {},
): Rec {
  const st = driverStatus(row, twinDate);
  // Amounts and jobs reach the phone only once the fleet has logged the service: they are the fleet's numbers,
  // never the reader's guess from the paper.
  const logged = row.status === "logged" ? extra.logged ?? null : null;
  return {
    firstPageUrl: extra.firstPageUrl ?? null,
    total: logged?.total ?? null,
    jobs: logged?.jobs ?? [],
    id: row.id,
    // The phone's own id for this paper: a new page is uploaded under it.
    captureId: row.capture_id,
    sentAt: row.created_at,
    plate,
    shop: row.shop_name ?? null,
    serviceDate: row.service_date ?? null,
    pages: pageCount,
    chip: st.chip,
    reason: st.reason,
    answer: row.driver_answer,
    paidAmount: row.driver_paid_amount == null ? null : Number(row.driver_paid_amount),
    canFixPaid: canDriverFixPaid(row),
    canAddPage: row.status === "needs_page" || canDriverFixPaid(row),
    paybackState: row.payback_state ?? "none",
    paybackAmount: row.payback_amount == null ? null : Number(row.payback_amount),
  };
}

export function registerServicePaperRoutes(route: RouteApp, _supabase: SupabaseClient) {
  // ---------------------------------------------------------------- scheduler
  route.post("/service-papers/read/run", async (c: Context) => {
    const auth = await authorizeCronOrServiceRole(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      return c.json(await runServicePaperReader(serviceReaderDeps(), 4));
    } catch (e) {
      console.error("[service-papers] read run:", errText(e));
      return c.json({ error: errText(e) }, 500);
    }
  });

  // ---------------------------------------------------------------- daily: a rejected paper's photos go after 14 days
  route.post("/service-papers/cleanup/run", async (c: Context) => {
    const auth = await authorizeCronOrServiceRole(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      const before = new Date(Date.now() - REJECTED_KEEP_DAYS * 86_400_000).toISOString();
      const { data, error } = await db()
        .from(PAPERS)
        .select("id, capture_id")
        .eq("status", "rejected")
        .is("pages_deleted_at", null)
        .lte("rejected_at", before)
        .order("rejected_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      let papers = 0;
      let files = 0;
      for (const p of (data || []) as Rec[]) {
        const { data: pages } = await db().from(PAGES).select("file_url").eq("paper_id", String(p.id));
        const keys = rejectedPageKeys(
          ((pages || []) as Rec[]).map((g) => {
            const parsed = parseStoragePathFromUrl(String(g.file_url ?? ""));
            return parsed && parsed.bucket === R2_PRIVATE_BUCKET_ID ? parsed.path : null;
          }),
          String(p.capture_id),
        );
        if (keys.length) {
          await r2FromEnv().remove("private", keys);
          await markEvidenceFilesDeleted(db(), keys);
          files += keys.length;
        }
        const del = await db().from(PAGES).delete().eq("paper_id", String(p.id));
        if (del.error) throw del.error;
        await db().from(PAPERS).update({ pages_deleted_at: new Date().toISOString() }).eq("id", String(p.id));
        papers++;
      }
      return c.json({ ok: true, papers, files });
    } catch (e) {
      console.error("[service-papers] cleanup:", errText(e));
      return c.json({ error: errText(e) }, 500);
    }
  });

  // ---------------------------------------------------------------- send (driver or Fleet)
  route.post("/service-papers", requireAuth({ requireOrg: true }), async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      const user = userOf(c);
      if (!orgId || !user) return c.json({ error: "Sign in again." }, 401);
      const driver = isDriver(user);
      if (!driver && !isFleet(user)) return c.json({ error: "You can't send service papers." }, 403);

      const rawBody = await bodyOf(c);
      const parsed = readCreateBody(rawBody);
      if ("error" in parsed) return c.json({ error: parsed.error }, 400);
      // A work order's quote or final bill (docs/service-work-orders-plan.md).
      const woId = typeof rawBody.workOrderId === "string" && UUID_RE.test(rawBody.workOrderId) ? rawBody.workOrderId : null;
      const woRole: "quote" | "final" | null = rawBody.paperRole === "final" ? "final" : rawBody.paperRole === "quote" ? "quote" : null;
      if (woId && !woRole) return c.json({ error: "Update the app and try again." }, 400);

      for (const p of parsed.pages) {
        if (!pageUrlBelongs(p.fileUrl, orgId, parsed.captureId, p)) {
          return c.json({ error: "A photo didn't upload. Try again." }, 400);
        }
      }
      const pagesJson = parsed.pages.map((p) => ({ page_no: p.pageNo, kind: p.kind, file_url: p.fileUrl, mime: p.mime, bytes: p.bytes }));

      // The same phone capture is the same paper, however many times it is sent.
      const { data: same } = await db().from(PAPERS).select("id, organization_id, work_order_id, paper_role, note, driver_paid_amount, flagged").eq("capture_id", parsed.captureId).maybeSingle();
      if (same) {
        if (String((same as Rec).organization_id) !== orgId) return c.json({ error: "Missing paper id. Try again." }, 409);
        const s = same as Rec;
        // An older send that saved the paper but not its pages: the pages go on now (P1.5).
        const put = await putPaper({ organization_id: orgId, capture_id: parsed.captureId }, pagesJson);
        if (put.repaired) {
          await enqueueRead(String(s.id), orgId);
          readSoon();
        }
        // A re-send finishes a link a dropped connection left half-done.
        // Only when the work order has no paper for that role yet: a late re-send of an old quote must not undo
        // "Ask for a new quote".
        const { data: woRow } = s.work_order_id
          ? await db().from("fleet_service_work_orders").select("quote_paper_id, final_paper_id").eq("organization_id", orgId).eq("id", String(s.work_order_id)).maybeSingle()
          : { data: null };
        const roleFree = !!woRow && !(woRow as Rec)[s.paper_role === "final" ? "final_paper_id" : "quote_paper_id"];
        if (s.work_order_id && roleFree && (s.paper_role === "quote" || s.paper_role === "final")) {
          await linkWorkOrderPaper(orgId, String(s.work_order_id), s.paper_role, String(s.id), (s.note as string | null) ?? null, s.driver_paid_amount == null ? null : Number(s.driver_paid_amount));
        }
        const held = Array.isArray(s.flagged) && (s.flagged as string[]).includes("car_not_his_at_capture");
        return c.json({ id: s.id, resent: true, ...(held ? { acceptedForReview: true } : {}) });
      }

      let vehicleId: string | null = null;
      let driverId: string | null = null;
      const flagged: string[] = [];
      if (driver) {
        const ids = await callerDriverIds(user, orgId);
        driverId = ids.find((i) => i !== user.userId) ?? user.userId;
        if (parsed.capturedAt && parsed.vehicleId) {
          // P1.5: the car on the phone when the paper was scanned, checked at that time — never "his car now".
          // Not his then: the paper still arrives (it is a bill), flagged for Fleet to pick the car.
          const car = await vehicleInOrg(orgId, parsed.vehicleId);
          if (!car) return c.json({ error: "That car wasn't found." }, 400);
          vehicleId = parsed.vehicleId;
          const kvCar = await kv.get(`vehicle:${vehicleId}`);
          const carRec = kvCar && typeof kvCar === "object" && recordBelongsToOrg(kvCar as Rec, orgId) ? (kvCar as Rec) : null;
          const variants = await expandDriverIdVariants(driverId);
          if (!driverHadVehicleAt(carRec, [...variants, ...ids], parsed.capturedAt)) flagged.push("car_not_his_at_capture");
        } else {
          const resolved = await resolveDriverVehicleAssignment(user.userId, {
            organizationId: orgId,
            hintVehicleId: parsed.vehicleId ?? undefined,
          });
          vehicleId = resolved.vehicleId;
          if (parsed.vehicleId && vehicleId !== parsed.vehicleId) {
            return c.json({ error: "That car isn't assigned to you." }, 400);
          }
        }
      } else {
        // A Fleet scan: the car may be picked later (F5); the paper's driver is the car's driver.
        vehicleId = parsed.vehicleId;
      }
      if (vehicleId) {
        const car = await vehicleInOrg(orgId, vehicleId);
        if (!car) return c.json({ error: "That car wasn't found." }, 400);
        if (!driverId && car.current_driver_id) driverId = String(car.current_driver_id);
      }
      if (woId && woRole && !flagged.length) {
        const problem = await checkWorkOrderPaper(orgId, vehicleId, woId, woRole);
        if (problem) return c.json({ error: problem }, 409);
      }

      // The paper and all its pages in one step (P1.5).
      const put = await putPaper(
        {
          organization_id: orgId,
          vehicle_id: vehicleId,
          sent_by_driver_id: driverId,
          sent_by_user_id: actorOf(c),
          source: driver ? "driver" : "fleet",
          capture_id: parsed.captureId,
          note: parsed.note,
          driver_answer: driver && woRole !== "quote" ? parsed.answer : "fleet",
          driver_paid_amount: driver && woRole !== "quote" ? parsed.paidAmount : null,
          driver_paid_method: driver && woRole !== "quote" ? parsed.paidMethod : null,
          // A paper held for "which car" is not attached to the work order until Fleet decides.
          work_order_id: flagged.length ? null : woId,
          paper_role: woId && !flagged.length ? woRole : null,
          flagged,
          captured_at: parsed.capturedAt,
        },
        pagesJson,
      );
      if (put.otherCompany) return c.json({ error: "Missing paper id. Try again." }, 409);
      const id = put.id;
      if (!put.created) {
        // Two sends of the same capture at once: the second one is the same paper.
        return c.json({ id, resent: true, ...(flagged.length ? { acceptedForReview: true } : {}) });
      }
      if (woId && woRole && !flagged.length) {
        await linkWorkOrderPaper(orgId, woId, woRole, id, parsed.note, driver && woRole === "final" ? parsed.paidAmount : null);
      }
      await enqueueRead(id, orgId);
      readSoon();
      return c.json({ id, resent: false, ...(flagged.length ? { acceptedForReview: true } : {}) }, 201);
    } catch (e) {
      console.error("[service-papers] send:", errText(e));
      return c.json({ error: "The paper didn't send. Try again." }, 500);
    }
  });

  // ---------------------------------------------------------------- driver: my papers
  route.get("/service-papers/mine", requireAuth({ requireOrg: true }), async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      const user = userOf(c);
      if (!orgId || !user) return c.json({ error: "Sign in again." }, 401);
      const ids = await callerDriverIds(user, orgId);
      const { data, error } = await db()
        .from(PAPERS)
        .select("id, capture_id, vehicle_id, status, created_at, shop_name, service_date, driver_answer, driver_paid_amount, checking_at, needs_page_reason, rejected_reason, joined_into, payback_state, payback_amount, logged_work_order_id, split_logged")
        .eq("organization_id", orgId)
        .in("sent_by_driver_id", ids)
        .eq("source", "driver")
        .is("work_order_id", null)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      const rows = (data || []) as Rec[];
      const paperIds = rows.map((r) => String(r.id));
      const vehicleIds = [...new Set(rows.map((r) => r.vehicle_id).filter(Boolean).map(String))];
      const twinIds = [...new Set(rows.map((r) => r.joined_into).filter(Boolean).map(String))];
      // Every service a logged paper became (one, or one per car of a split).
      const woOf = (r: Rec): string[] => {
        const split = Object.values(((r.split_logged as Rec | null) ?? {})).map(String);
        return split.length ? split : r.logged_work_order_id ? [String(r.logged_work_order_id)] : [];
      };
      const woIds = [...new Set(rows.filter((r) => r.status === "logged").flatMap(woOf))];
      const [pagesRes, carsRes, twinsRes, wosRes, linesRes] = await Promise.all([
        paperIds.length
          ? db().from(PAGES).select("paper_id, page_no, kind, file_url").in("paper_id", paperIds).order("page_no", { ascending: true })
          : Promise.resolve({ data: [] }),
        vehicleIds.length
          ? db().from("fleet_vehicles").select("id, license_plate").eq("organization_id", orgId).in("id", vehicleIds)
          : Promise.resolve({ data: [] }),
        twinIds.length ? db().from(PAPERS).select("id, created_at").eq("organization_id", orgId).in("id", twinIds) : Promise.resolve({ data: [] }),
        woIds.length
          ? db().from("maintenance_work_orders").select("id, total_cost").eq("organization_id", orgId).in("id", woIds).is("voided_at", null)
          : Promise.resolve({ data: [] }),
        woIds.length
          ? db()
            .from("maintenance_work_order_lines")
            .select("work_order_id, component_name, system_name, sort_order")
            .in("work_order_id", woIds)
            .is("voided_at", null)
            .eq("recommended", false)
            .order("sort_order", { ascending: true })
          : Promise.resolve({ data: [] }),
      ]);
      const pageCount = new Map<string, number>();
      const firstPage = new Map<string, string>();
      for (const p of (pagesRes.data || []) as Rec[]) {
        const id = String(p.paper_id);
        pageCount.set(id, (pageCount.get(id) ?? 0) + 1);
        if (p.kind === "page" && !firstPage.has(id) && typeof p.file_url === "string") firstPage.set(id, p.file_url);
      }
      const woTotal = new Map(((wosRes.data || []) as Rec[]).map((w) => [String(w.id), w.total_cost == null ? null : Number(w.total_cost)]));
      const woJobs = new Map<string, string[]>();
      for (const l of (linesRes.data || []) as Rec[]) {
        const name = String(l.component_name ?? l.system_name ?? "").trim();
        if (!name) continue;
        const list = woJobs.get(String(l.work_order_id)) ?? [];
        if (!list.includes(name)) list.push(name);
        woJobs.set(String(l.work_order_id), list);
      }
      const plate = new Map(((carsRes.data || []) as Rec[]).map((v) => [String(v.id), (v.license_plate as string | null) ?? null]));
      const twinAt = new Map(((twinsRes.data || []) as Rec[]).map((t) => [String(t.id), String(t.created_at)]));
      return c.json({
        papers: rows.map((r) =>
          driverView(
            r,
            r.vehicle_id ? plate.get(String(r.vehicle_id)) ?? null : null,
            pageCount.get(String(r.id)) ?? 0,
            r.joined_into ? twinAt.get(String(r.joined_into)) ?? null : null,
            {
              firstPageUrl: firstPage.get(String(r.id)) ?? null,
              logged: woOf(r).some((w) => woTotal.has(w))
                ? {
                  total: woOf(r).reduce((s, w) => s + (woTotal.get(w) ?? 0), 0),
                  jobs: [...new Set(woOf(r).flatMap((w) => woJobs.get(w) ?? []))],
                }
                : null,
            },
          )
        ),
      });
    } catch (e) {
      console.error("[service-papers] mine:", errText(e));
      return c.json({ error: "Couldn't load your papers." }, 500);
    }
  });

  // ---------------------------------------------------------------- driver or Fleet: add pages
  route.post("/service-papers/:id/pages", requireAuth({ requireOrg: true }), async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      const user = userOf(c);
      if (!orgId || !user) return c.json({ error: "Sign in again." }, 401);
      const paper = await loadPaper(orgId, c.req.param("id"));
      if (!paper) return c.json({ error: "That paper wasn't found." }, 404);
      const fleet = isFleet(user);
      if (!fleet) {
        const mine = (await callerDriverIds(user, orgId)).includes(String(paper.sent_by_driver_id ?? ""));
        if (!mine) return c.json({ error: "That paper wasn't found." }, 404);
        if (!(paper.status === "needs_page" || canDriverFixPaid(paper))) {

          return c.json({ error: "The fleet has already checked this paper." }, 409);
        }
      } else if (["logged", "rejected", "joined"].includes(String(paper.status))) {
        return c.json({ error: "This paper is closed." }, 409);
      }
      const { data: have } = await db().from(PAGES).select("page_no, kind, file_url").eq("paper_id", String(paper.id));
      const existing = (have || []) as Rec[];
      const next = existing.reduce((m, p) => Math.max(m, Number(p.page_no) || 0), 0) + 1;
      const read = readPages((await bodyOf(c)).pages, next);
      if ("error" in read) return c.json({ error: read.error }, 400);
      if (!read.length) return c.json({ error: "Add a photo of the paper." }, 400);
      // P1.5: a re-send of a page already there (same page number, same file) is that page, not an error.
      const fileAt = new Map(existing.map((p) => [Number(p.page_no), pageFileKey(p.file_url)]));
      const pages = read.filter((p) => {
        const key = fileAt.get(p.pageNo);
        return !(key && key === pageFileKey(p.fileUrl));
      });
      if (!pages.length) return c.json({ ok: true, added: 0, resent: true });
      if (existing.length + pages.length > 40) return c.json({ error: "At most 40 photos on one paper." }, 400);
      if (pages.some((p) => p.kind === "mileage") && existing.some((p) => p.kind === "mileage")) {
        return c.json({ error: "Only one mileage photo." }, 400);
      }
      const taken = new Set(existing.map((p) => Number(p.page_no)));
      for (const p of pages) {
        if (taken.has(p.pageNo)) return c.json({ error: "That page is already there." }, 409);
        if (!pageUrlBelongs(p.fileUrl, orgId, String(paper.capture_id), p)) {
          return c.json({ error: "A photo didn't upload. Try again." }, 400);
        }
      }
      const ins = await db().from(PAGES).insert(pageRows(String(paper.id), pages, true));
      if (ins.error) throw ins.error;
      // Read again with the new pages (a person's changes to the lines are kept).
      const patch: Rec = { read_status: "waiting", read_error: null };
      if (paper.status === "needs_page") patch.status = "sent";
      await db().from(PAPERS).update(patch).eq("id", String(paper.id));
      await enqueueRead(String(paper.id), orgId);
      readSoon();
      return c.json({ ok: true, added: pages.length });
    } catch (e) {
      console.error("[service-papers] pages:", errText(e));
      return c.json({ error: "The page didn't send. Try again." }, 500);
    }
  });

  // ---------------------------------------------------------------- driver: fix what I paid
  route.post("/service-papers/:id/paid", requireAuth({ requireOrg: true }), async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      const user = userOf(c);
      if (!orgId || !user) return c.json({ error: "Sign in again." }, 401);
      const paper = await loadPaper(orgId, c.req.param("id"));
      if (!paper || paper.source !== "driver") return c.json({ error: "That paper wasn't found." }, 404);
      const mine = (await callerDriverIds(user, orgId)).includes(String(paper.sent_by_driver_id ?? ""));
      if (!mine) return c.json({ error: "That paper wasn't found." }, 404);
      if (!canDriverFixPaid(paper)) return c.json({ error: "The fleet is already checking this paper." }, 409);
      const paid = readPaid(await bodyOf(c));
      if ("error" in paid) return c.json({ error: paid.error }, 400);
      // The phone never compares the amount to the bill and never blocks it: more than the bill is a flag for Fleet.
      const total = paper.total == null ? null : Number(paper.total);
      const over = paid.amount != null && total != null && paid.amount > total + 0.005;
      const flagged = ((paper.flagged as string[] | null) ?? []).filter((f) => f !== "paid_more_than_bill");
      if (over) flagged.push("paid_more_than_bill");
      const { error } = await db()
        .from(PAPERS)
        .update({ driver_answer: paid.answer, driver_paid_amount: paid.amount, driver_paid_method: paid.method, flagged })
        .eq("id", String(paper.id))
        .is("checking_at", null);
      if (error) throw error;
      return c.json({ ok: true });
    } catch (e) {
      console.error("[service-papers] paid:", errText(e));
      return c.json({ error: "Couldn't save. Try again." }, 500);
    }
  });

  // ---------------------------------------------------------------- Fleet: list, count, one paper
  const fleetOnly = [requireAuth({ requireOrg: true }), requirePermission("vehicles.edit")];

  route.get("/service-papers/count", ...fleetOnly, async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "Organization required" }, 400);
    const { count, error } = await db()
      .from(PAPERS)
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("status", ["sent", "to_check", "checking"])
      .is("work_order_id", null);
    if (error) return c.json({ error: "Couldn't count the papers." }, 500);
    return c.json({ count: count ?? 0 });
  });

  route.get("/service-papers", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const all = c.req.query("view") === "all";
      let q = db()
        .from(PAPERS)
        .select("id, vehicle_id, sent_by_driver_id, source, status, read_status, paper_kind, flagged, created_at, service_date, shop_name, total, currency, driver_answer, driver_paid_amount, duplicate_of, needs_page_reason, payback_state, payback_amount")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false })
        .is("work_order_id", null)
        .limit(all ? 200 : 100);
      if (all) q = q.gte("created_at", new Date(Date.now() - 180 * 86_400_000).toISOString());
      // Open papers, plus logged ones whose pay-back hasn't reached the driver yet (Retry / paid directly).
      else q = q.or(`status.in.(${OPEN_STATUSES.join(",")}),and(status.eq.logged,payback_state.in.(none,manual_task),payback_amount.gt.0)`);
      const { data, error } = await q;
      if (error) throw error;
      const rows = (data || []) as Rec[];
      const ids = rows.map((r) => String(r.id));
      const vehicleIds = [...new Set(rows.map((r) => r.vehicle_id).filter(Boolean).map(String))];
      const driverIds = [...new Set(rows.map((r) => r.sent_by_driver_id).filter(Boolean).map(String))];
      const [pagesRes, carsRes, driversRes] = await Promise.all([
        ids.length ? db().from(PAGES).select("paper_id, page_no, kind, file_url").in("paper_id", ids).order("page_no") : Promise.resolve({ data: [] }),
        vehicleIds.length
          ? db().from("fleet_vehicles").select("id, license_plate, make, model").eq("organization_id", orgId).in("id", vehicleIds)
          : Promise.resolve({ data: [] }),
        driverIds.length
          ? db().from("fleet_drivers").select("id, user_id, name").eq("organization_id", orgId).or(`id.in.(${driverIds.join(",")}),user_id.in.(${driverIds.join(",")})`)
          : Promise.resolve({ data: [] }),
      ]);
      const pages = new Map<string, { count: number; first: string | null }>();
      for (const p of (pagesRes.data || []) as Rec[]) {
        const k = String(p.paper_id);
        const cur = pages.get(k) ?? { count: 0, first: null };
        cur.count++;
        if (!cur.first && p.kind === "page") cur.first = String(p.file_url);
        pages.set(k, cur);
      }
      const cars = new Map(((carsRes.data || []) as Rec[]).map((v) => [String(v.id), v]));
      const names = new Map<string, string>();
      for (const d of (driversRes.data || []) as Rec[]) {
        if (d.id) names.set(String(d.id), String(d.name ?? ""));
        if (d.user_id) names.set(String(d.user_id), String(d.name ?? ""));
      }
      return c.json({
        papers: rows.map((r) => {
          const car = r.vehicle_id ? cars.get(String(r.vehicle_id)) : undefined;
          const pg = pages.get(String(r.id));
          const flags = (Array.isArray(r.flagged) ? r.flagged : []) as string[];
          return {
            ...r,
            plate: (car?.license_plate as string | null) ?? null,
            carName: car ? [car.make, car.model].filter(Boolean).join(" ") || null : null,
            driverName: r.sent_by_driver_id ? names.get(String(r.sent_by_driver_id)) || null : null,
            pageCount: pg?.count ?? 0,
            firstPageUrl: pg?.first ?? null,
            flagWords: flags.map((f) => (FLAG_WORDS as Record<string, string>)[f]).filter(Boolean),
          };
        }),
      });
    } catch (e) {
      console.error("[service-papers] list:", errText(e));
      return c.json({ error: "Couldn't load the papers." }, 500);
    }
  });

  route.get("/service-papers/:id", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const paper = await loadPaper(orgId, c.req.param("id"));
      if (!paper) return c.json({ error: "That paper wasn't found." }, 404);
      const id = String(paper.id);
      const [pagesRes, linesRes, car, driverRes, twinRes] = await Promise.all([
        db().from(PAGES).select("id, page_no, kind, file_url, mime, added_after_send, created_at").eq("paper_id", id).order("page_no"),
        db().from(LINES).select("*").eq("paper_id", id).order("line_no"),
        paper.vehicle_id ? vehicleInOrg(orgId, String(paper.vehicle_id)) : Promise.resolve(null),
        paper.sent_by_driver_id
          ? db()
            .from("fleet_drivers")
            .select("id, user_id, name")
            .eq("organization_id", orgId)
            .or(`id.eq.${String(paper.sent_by_driver_id)},user_id.eq.${String(paper.sent_by_driver_id)}`)
            .limit(1)
          : Promise.resolve({ data: [] }),
        paper.duplicate_of
          ? db().from(PAPERS).select("id, created_at, status, total, shop_name, service_date, logged_work_order_id").eq("organization_id", orgId).eq("id", String(paper.duplicate_of)).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const driver = ((driverRes.data || []) as Rec[])[0] ?? null;

      // "Did the driver already log this as an expense?" — his Maintenance expenses within 7 days of the bill.
      let expenses: Rec[] = [];
      const day = (paper.service_date as string | null) ?? String(paper.created_at).slice(0, 10);
      const driverIds = [paper.sent_by_driver_id, driver?.id, driver?.user_id].filter(Boolean).map(String);
      if (driverIds.length && /^\d{4}-\d{2}-\d{2}/.test(day)) {
        const from = new Date(new Date(`${day.slice(0, 10)}T12:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
        const to = new Date(new Date(`${day.slice(0, 10)}T12:00:00Z`).getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
        const { data: tx } = await db()
          .from("fleet_transactions")
          .select("id, date, amount, status, driver_id, description:payload_json->>description, receiptUrl:payload_json->>receiptUrl")
          .eq("organization_id", orgId)
          .in("driver_id", [...new Set(driverIds)])
          .ilike("category", "maintenance")
          .gte("date", from)
          .lte("date", to)
          .order("date", { ascending: false })
          .limit(5);
        expenses = ((tx || []) as Rec[]).filter((t) => !/^(void|reversed|cancell?ed)$/i.test(String(t.status ?? "")));
      }

      // The car's last saved service on or before the bill's day: its mileage, for the "lower than last service" check.
      let lastService: { date: string | null; odometer: number | null } | null = null;
      if (paper.vehicle_id) {
        let q = db()
          .from("maintenance_work_orders")
          .select("performed_at_date, odometer")
          .eq("organization_id", orgId)
          .eq("vehicle_id", String(paper.vehicle_id))
          .eq("status", "completed")
          .is("voided_at", null)
          .gt("odometer", 0)
          .order("performed_at_date", { ascending: false })
          .limit(1);
        if (/^\d{4}-\d{2}-\d{2}/.test(day)) q = q.lte("performed_at_date", day.slice(0, 10));
        const { data: last } = await q;
        const l = ((last || []) as Rec[])[0];
        if (l) lastService = { date: (l.performed_at_date as string | null) ?? null, odometer: l.odometer == null ? null : Number(l.odometer) };
      }

      // F5: the company's cars for "Which car is this for?" (plate, name, who drives it).
      const { data: carRows } = await db()
        .from("fleet_vehicles")
        .select("id, license_plate, make, model, year, current_driver_id")
        .eq("organization_id", orgId)
        .order("license_plate")
        .limit(500);
      const carList = (carRows || []) as Rec[];
      const carDriverIds = [...new Set(carList.map((v) => v.current_driver_id).filter(Boolean).map(String))];
      const { data: carDrivers } = carDriverIds.length
        ? await db().from("fleet_drivers").select("id, name").eq("organization_id", orgId).in("id", carDriverIds)
        : { data: [] };
      const driverName = new Map(((carDrivers || []) as Rec[]).map((d) => [String(d.id), String(d.name ?? "")]));
      const read = (paper.read_json && typeof paper.read_json === "object" ? paper.read_json : {}) as Rec;
      const flags = (Array.isArray(paper.flagged) ? paper.flagged : []) as string[];
      return c.json({
        paper,
        lastService,
        plates: Array.isArray(read.plates) ? (read.plates as unknown[]).map(String) : [],
        cars: carList.map((v) => ({
          id: v.id,
          plate: v.license_plate ?? null,
          name: [v.make, v.model, v.year].filter(Boolean).join(" ") || null,
          driverName: v.current_driver_id ? driverName.get(String(v.current_driver_id)) || null : null,
        })),
        split: splitGroups((linesRes.data || []) as Rec[], paper.split_logged),
        pages: pagesRes.data || [],
        lines: linesRes.data || [],
        car: car ? { id: car.id, plate: car.license_plate, make: car.make, model: car.model, year: car.year } : null,
        driver: driver ? { id: driver.id, name: driver.name } : null,
        twin: (twinRes as { data: Rec | null }).data ?? null,
        expenses,
        flagWords: flags.map((f) => (FLAG_WORDS as Record<string, string>)[f]).filter(Boolean),
      });
    } catch (e) {
      console.error("[service-papers] one:", errText(e));
      return c.json({ error: "Couldn't load this paper." }, 500);
    }
  });

  // ---------------------------------------------------------------- Fleet: actions
  /** Runs `fn` on an open paper of the caller's company. */
  const onOpenPaper = (fn: (c: Context, orgId: string, paper: Rec, body: Rec) => Promise<Response>) =>
    async (c: Context) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "Organization required" }, 400);
        const paper = await loadPaper(orgId, c.req.param("id"));
        if (!paper) return c.json({ error: "That paper wasn't found." }, 404);
        if (["logged", "rejected", "joined"].includes(String(paper.status))) {
          return c.json({ error: "This paper is already closed." }, 409);
        }
        return await fn(c, orgId, paper, await bodyOf(c));
      } catch (e) {
        console.error("[service-papers] action:", errText(e));
        return c.json({ error: "Couldn't save. Try again." }, 500);
      }
    };

  route.post("/service-papers/:id/open", ...fleetOnly, onOpenPaper(async (c, _orgId, paper) => {
    if (paper.checking_at) return c.json({ ok: true });
    const { error } = await db()
      .from(PAPERS)
      .update({ status: "checking", checking_at: new Date().toISOString() })
      .eq("id", String(paper.id))
      .in("status", ["sent", "to_check"]);
    if (error) throw error;
    return c.json({ ok: true });
  }));

  route.post("/service-papers/:id/reject", ...fleetOnly, onOpenPaper(async (c, _orgId, paper, body) => {
    const reason = reasonOf(body.reason);
    if (!reason) return c.json({ error: "Say why it isn't accepted. The driver sees this." }, 400);
    const { error } = await db()
      .from(PAPERS)
      .update({ status: "rejected", rejected_reason: reason, rejected_by: actorOf(c), rejected_at: new Date().toISOString() })
      .eq("id", String(paper.id));
    if (error) throw error;
    return c.json({ ok: true });
  }));

  route.post("/service-papers/:id/needs-page", ...fleetOnly, onOpenPaper(async (c, _orgId, paper, body) => {
    if (paper.source !== "driver") return c.json({ error: "Only a driver's paper can ask for another page." }, 400);
    const reason = reasonOf(body.reason);
    if (!reason) return c.json({ error: "Say which page is missing. The driver sees this." }, 400);
    const { error } = await db()
      .from(PAPERS)
      .update({ status: "needs_page", needs_page_reason: reason, checking_at: null })
      .eq("id", String(paper.id));
    if (error) throw error;
    return c.json({ ok: true });
  }));

  route.post("/service-papers/:id/join", ...fleetOnly, onOpenPaper(async (c, orgId, paper, body) => {
    const intoId = String(body.intoId ?? paper.duplicate_of ?? "");
    if (!UUID_RE.test(intoId) || intoId === String(paper.id)) return c.json({ error: "Pick the paper to join it to." }, 400);
    const into = await loadPaper(orgId, intoId);
    if (!into || into.status === "rejected" || into.status === "joined") return c.json({ error: "That paper wasn't found." }, 404);
    const { error } = await db().from(PAPERS).update({ status: "joined", joined_into: intoId }).eq("id", String(paper.id));
    if (error) throw error;
    return c.json({ ok: true });
  }));

  route.post("/service-papers/:id/expense-match", ...fleetOnly, onOpenPaper(async (c, orgId, paper, body) => {
    const answer = body.answer === "same" || body.answer === "different" ? body.answer : null;
    if (!answer) return c.json({ error: "Choose Same bill or Different bill." }, 400);
    const txId = typeof body.transactionId === "string" ? body.transactionId.trim().slice(0, 80) : "";
    if (!txId) return c.json({ error: "Pick the expense." }, 400);
    const { data: tx } = await db().from("fleet_transactions").select("id").eq("organization_id", orgId).eq("id", txId).maybeSingle();
    if (!tx) return c.json({ error: "That expense wasn't found." }, 404);
    const { error } = await db()
      .from(PAPERS)
      .update({ expense_match_answer: answer, expense_match_transaction_id: txId })
      .eq("id", String(paper.id));
    if (error) throw error;
    return c.json({ ok: true });
  }));

  /**
   * After Fleet saved the service with the existing Log service save: link it, record who paid, and absorb the
   * driver's own expense when Fleet said it is the same bill (so the repair is never counted twice).
   */
  // F5 "Use this car": the paper is for this one car (any split is undone). The payee stays the driver who sent it.
  route.post("/service-papers/:id/car", ...fleetOnly, onOpenPaper(async (c, orgId, paper, body) => {
    if (Object.keys((paper.split_logged as Rec | null) ?? {}).length) {
      return c.json({ error: "Part of this paper is already logged on another car." }, 409);
    }
    const vehicleId = String(body.vehicleId ?? "");
    const car = UUID_RE.test(vehicleId) ? await vehicleInOrg(orgId, vehicleId) : null;
    if (!car) return c.json({ error: "We don't have a car with that plate. Pick the car, or reject the papers." }, 400);
    // Fleet has answered "which car": the plate questions are settled.
    const flagged = ((paper.flagged as string[] | null) ?? []).filter((f) => f !== "two_cars" && f !== "not_drivers_car" && f !== "car_not_his_at_capture");
    const patch: Rec = { vehicle_id: vehicleId, flagged };
    if (!paper.sent_by_driver_id && car.current_driver_id) patch.sent_by_driver_id = String(car.current_driver_id);
    const { error } = await db().from(PAPERS).update(patch).eq("id", String(paper.id));
    if (error) throw error;
    await db().from(LINES).update({ assigned_vehicle_id: null }).eq("paper_id", String(paper.id));
    return c.json({ ok: true });
  }));

  // F5 "Log N services": give each line to its car; each car is then logged as its own service from this paper.
  route.post("/service-papers/:id/split", ...fleetOnly, onOpenPaper(async (c, orgId, paper, body) => {
    if (Object.keys((paper.split_logged as Rec | null) ?? {}).length) {
      return c.json({ error: "Part of this paper is already logged. Finish the other cars." }, 409);
    }
    const { data: lineRows, error: lineErr } = await db().from(LINES).select("id").eq("paper_id", String(paper.id));
    if (lineErr) throw lineErr;
    const parsed = readSplitBody(body.groups, ((lineRows || []) as Rec[]).map((l) => String(l.id)));
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    for (const g of parsed.groups) {
      if (!UUID_RE.test(g.vehicleId) || !(await vehicleInOrg(orgId, g.vehicleId))) {
        return c.json({ error: "We don't have a car with that plate. Pick the car, or reject the papers." }, 400);
      }
    }
    await db().from(LINES).update({ assigned_vehicle_id: null }).eq("paper_id", String(paper.id));
    for (const g of parsed.groups) {
      const { error } = await db().from(LINES).update({ assigned_vehicle_id: g.vehicleId }).eq("paper_id", String(paper.id)).in("id", g.lineIds);
      if (error) throw error;
    }
    const { error } = await db().from(PAPERS).update({ vehicle_id: parsed.groups[0].vehicleId, split_logged: {} }).eq("id", String(paper.id));
    if (error) throw error;
    return c.json({ ok: true, cars: parsed.groups.map((g) => g.vehicleId) });
  }));

  route.post("/service-papers/:id/log", ...fleetOnly, onOpenPaper(async (c, orgId, paper, body) => {
    const workOrderId = String(body.workOrderId ?? "");
    if (!UUID_RE.test(workOrderId)) return c.json({ error: "Save the service first." }, 400);
    const { data: wo } = await db()
      .from("maintenance_work_orders")
      .select("id, vehicle_id, voided_at, total_cost")
      .eq("organization_id", orgId)
      .eq("id", workOrderId)
      .maybeSingle();
    const w = wo as Rec | null;
    if (!w || w.voided_at) return c.json({ error: "That service wasn't found." }, 404);
    // A split paper: each car is its own service. Every car but the last only records its service and moves on.
    const { data: splitLines } = await db().from(LINES).select("id, line_no, assigned_vehicle_id").eq("paper_id", String(paper.id));
    const groups = splitGroups((splitLines || []) as Rec[], paper.split_logged);
    if (groups) {
      const mine = groups.find((g) => g.vehicleId === String(w.vehicle_id));
      if (!mine) return c.json({ error: "That service is on a car this paper isn't split to." }, 409);
      if (mine.loggedWorkOrderId) return c.json({ error: "This car's part is already logged." }, 409);
      const logged = { ...((paper.split_logged as Rec | null) ?? {}), [String(w.vehicle_id)]: workOrderId };
      const left = groups.filter((g) => !logged[g.vehicleId]);
      if (left.length) {
        const { data: moved, error: splitErr } = await db()
          .from(PAPERS)
          .update({ split_logged: logged, vehicle_id: left[0].vehicleId })
          .eq("id", String(paper.id))
          .eq("split_logged", JSON.stringify(paper.split_logged ?? {}))
          .select("id");
        if (splitErr) throw splitErr;
        if (!moved?.length) return c.json({ error: "Someone else is logging this paper. Open it again." }, 409);
        return c.json({ ok: true, nextVehicleId: left[0].vehicleId, remaining: left.length });
      }
      paper = { ...paper, split_logged: logged };
    } else if (paper.vehicle_id && String(w.vehicle_id) !== String(paper.vehicle_id) && body.carChanged !== true) {
      return c.json({ error: "That service is on a different car." }, 409);
    }
    // A quote posts no money: it can only be saved as work to do (nothing spent, nobody paid back).
    // A work order's bill: what the driver is owed goes on Owed to drivers, never an automatic pay-back here.
    const quote = paper.paper_kind === "quote" || paper.paper_role === "quote";
    const woBill = !!paper.work_order_id;
    if (quote && Number(w.total_cost ?? 0) > 0.005) {
      return c.json({ error: "This is a quote — nothing has been paid. Save the jobs as Not done yet (J$0)." }, 409);
    }
    const answer = quote || woBill ? "fleet" : body.answer === "all" || body.answer === "part" || body.answer === "fleet" ? body.answer : null;
    if (!answer) return c.json({ error: "Say who paid the shop." }, 400);
    const amount = answer === "fleet" ? null : readAmount(body.amount);
    if (answer === "part" && amount == null) return c.json({ error: "Type how much the driver paid." }, 400);
    let serviceTotal = w.total_cost == null ? null : Number(w.total_cost);
    if (groups) {
      // A split bill: what the driver paid is measured against all its services together.
      const ids = Object.values((paper.split_logged as Rec | null) ?? {}).map(String);
      const { data: parts } = await db().from("maintenance_work_orders").select("total_cost").eq("organization_id", orgId).in("id", ids).is("voided_at", null);
      serviceTotal = ((parts || []) as Rec[]).reduce((s, p) => s + (Number(p.total_cost) || 0), 0);
    }
    if (amount != null && serviceTotal != null && serviceTotal > 0 && amount > serviceTotal + 0.005) {
      return c.json({ error: "The driver can't have paid more than the service cost." }, 400);
    }
    const payback = paybackAmountFor(answer, amount, serviceTotal);

    // Same bill as the driver's own expense: that expense is absorbed by this service.
    let absorbed: string | null = null;
    if (paper.expense_match_answer === "same" && paper.expense_match_transaction_id) {
      absorbed = await absorbExpense(orgId, String(paper.expense_match_transaction_id), workOrderId, String(paper.id));
    }

    const { data: closed, error } = await db()
      .from(PAPERS)
      .update({
        status: "logged",
        logged_work_order_id: workOrderId,
        logged_at: new Date().toISOString(),
        logged_by: actorOf(c),
        vehicle_id: String(w.vehicle_id),
        fleet_answer: answer,
        payback_amount: payback,
        payback_state: "none",
        ...(groups ? { split_logged: paper.split_logged } : {}),
        read_status: paper.read_status === "waiting" ? "needs_look" : paper.read_status,
      })
      .eq("id", String(paper.id))
      .not("status", "in", "(logged,rejected,joined)")
      .select("id");
    if (error) throw error;
    // A second Save at the same moment: the first one closed it.
    if (!closed?.length) return c.json({ error: "This paper is already closed." }, 409);
    // Stop any read still queued for it.
    await db().rpc("service_paper_read_finish", { p_paper_id: String(paper.id), p_outcome: "gone", p_last_error: null, p_retry_at: null });

    // The pay-back never rolls the service back: on a failure the paper stays logged and Fleet sees Retry pay-back.
    const paid = payback && payback > 0
      ? await payPaperBack(orgId, { ...paper, vehicle_id: w.vehicle_id, payback_amount: payback, logged_work_order_id: workOrderId }, actorOf(c))
      : { state: "none" as const, error: null };
    return c.json({ ok: true, payback, paybackState: paid.state, paybackError: paid.error, absorbedExpense: absorbed });
  }));

  // ---------------------------------------------------------------- Fleet: paid the driver outside the settlement
  route.post("/service-papers/:id/payback-paid", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const paper = await loadPaper(orgId, c.req.param("id"));
      if (!paper) return c.json({ error: "That paper wasn't found." }, 404);
      // Only when no settlement carries it; an 'owed' pay-back is paid by the weekly settlement.
      if (paper.status !== "logged" || paper.payback_state !== "manual_task") {
        return c.json({ error: "This pay-back goes through the settlement." }, 409);
      }
      const { error } = await db().from(PAPERS).update({ payback_state: "paid" }).eq("id", String(paper.id)).eq("payback_state", "manual_task");
      if (error) throw error;
      return c.json({ ok: true, paybackState: "paid" });
    } catch (e) {
      console.error("[service-papers] payback paid:", errText(e));
      return c.json({ error: "Couldn't save. Try again." }, 500);
    }
  });

  // ---------------------------------------------------------------- Fleet: Retry pay-back (safe to press again)
  route.post("/service-papers/:id/payback-retry", ...fleetOnly, async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "Organization required" }, 400);
      const paper = await loadPaper(orgId, c.req.param("id"));
      if (!paper) return c.json({ error: "That paper wasn't found." }, 404);
      if (paper.status !== "logged") return c.json({ error: "Log the service first." }, 409);
      if (!(Number(paper.payback_amount) > 0)) return c.json({ error: "Nothing to pay back." }, 409);
      if (paper.payback_state === "paid") return c.json({ ok: true, paybackState: "paid" });
      const paid = await payPaperBack(orgId, paper, actorOf(c));
      if (paid.error) return c.json({ error: paid.error, paybackState: paid.state }, 500);
      return c.json({ ok: true, paybackState: paid.state });
    } catch (e) {
      console.error("[service-papers] payback retry:", errText(e));
      return c.json({ error: "Not paid back yet — try again." }, 500);
    }
  });
}

/** Post the pay-back for a logged paper and record where it got to. Never throws. */
async function payPaperBack(
  orgId: string,
  paper: Rec,
  actorId: string | null,
): Promise<{ state: "owed" | "manual_task" | "none"; error: string | null }> {
  try {
    let plate: string | null = null;
    if (paper.vehicle_id) {
      const { data } = await db().from("fleet_vehicles").select("license_plate").eq("organization_id", orgId).eq("id", String(paper.vehicle_id)).maybeSingle();
      plate = ((data as Rec | null)?.license_plate as string | null) ?? null;
    }
    // Settlement weeks are keyed by the driver's Fleet record id; a paper may hold the sign-in id instead.
    let driverId: string | null = null;
    if (paper.sent_by_driver_id) {
      const sent = String(paper.sent_by_driver_id);
      const { data } = await db()
        .from("fleet_drivers")
        .select("id")
        .eq("organization_id", orgId)
        .or(`id.eq.${sent},user_id.eq.${sent}`)
        .limit(1)
        .maybeSingle();
      driverId = data ? String((data as Rec).id) : null;
    }
    const result = await applyMaintenancePaybackCorrections({
      organizationId: orgId,
      paperId: String(paper.id),
      driverId,
      amount: Number(paper.payback_amount) || 0,
      sentence: maintenancePaybackSentence({ plate, shop: paper.shop_name as string | null, day: paper.service_date ? shortDay(String(paper.service_date)) : null }),
      workOrderId: paper.logged_work_order_id ? String(paper.logged_work_order_id) : null,
      actorId,
    });
    const patch: Rec = { payback_state: result.state };
    if (result.state === "owed") patch.payback_movement_id = result.movementId;
    await db().from(PAPERS).update(patch).eq("id", String(paper.id));
    return { state: result.state, error: null };
  } catch (e) {
    console.error("[service-papers] payback:", errText(e));
    return { state: "none", error: "Not paid back yet — try again." };
  }
}

/** The driver's Maintenance expense becomes part of the service: Void, linked, and its ledger row removed. */
async function absorbExpense(orgId: string, txId: string, workOrderId: string, paperId: string): Promise<string | null> {
  const kv = await import("./kv_store.tsx");
  const tx = (await kv.get(`transaction:${txId}`)) as Rec | null;
  if (!tx || String(tx.organizationId ?? "") !== orgId) return null;
  if (/^void$/i.test(String(tx.status ?? ""))) return txId;
  const metadata = { ...((tx.metadata as Rec | undefined) ?? {}), absorbedByWorkOrderId: workOrderId, absorbedByServicePaperId: paperId };
  await kv.set(`transaction:${txId}`, { ...tx, status: "Void", metadata });
  try {
    const { deleteCanonicalLedgerBySource } = await import("./ledger_canonical.ts");
    await deleteCanonicalLedgerBySource("transaction", [txId]);
  } catch (e) {
    console.warn("[service-papers] absorbed expense ledger cleanup:", errText(e));
  }
  return txId;
}
