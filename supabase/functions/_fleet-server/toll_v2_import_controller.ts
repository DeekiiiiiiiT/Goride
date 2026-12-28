/**
 * Toll v2 import API — fleet file import, driver cash toll, matcher sweep hook (P2-R5).
 */
import { Hono, type Context } from "npm:hono@4.3.11";
import { acceptedForReviewBody, type ReviewReason } from "./driver_offline_receipts.ts";
import { actionsAllowedFor, driverHadVehicleAt, supabaseWorkReviewStore } from "./driver_work_review.ts";
import {
  offlineReceiptMiddleware,
  readIdempotencyKey,
  supabaseReceiptStore,
} from "./driver_offline_receipts.ts";
import * as kv from "./kv_store.tsx";
import { recordBelongsToOrg } from "../_shared/orgRecordScope.ts";
import { expandDriverIdVariants } from "./driver_vehicle_assignment.ts";
import { decideHeldCashToll, driverCashTollList, type DriverChargeRow } from "./toll_driver_cash_review.ts";
import { readTollAmountFromReceipt } from "./toll_receipt_reader.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import {
  mapTollCommandError,
  tollsV2OffResponse,
} from "./toll_v2_command_errors.ts";
import { getOrgId } from "./org_scope.ts";
import {
  assertSplitFillAllowed,
} from "./fuel_split_fill.ts";
import { getFleetDriverContext } from "../_shared/fleetDriverContext.ts";
import {
  buildIndriveCtx,
  buildPlazaIdByName,
  buildTagStatementCtx,
  buildTopupCtx,
  buildUberCtx,
  checkTollSysTollsV2On,
  checkTollV2Enabled,
  createServiceRpcFromModule,
  resolveDriverIdForUser,
  resolvePlazaId,
} from "./toll_v2_import_lookups.ts";
import { DEFAULT_FLEET_TZ, periodKeyFor } from "../../../packages/finance-core/src/periodKey.ts";
import { queueWeekDeskRefresh } from "./recon_desk_queue.ts";
import {
  driverCashReceipt,
  indrive,
  tagStatement,
  topupProvider,
  uber,
} from "../../../packages/toll-core/src/v2/adapters/index.ts";
import type { AdapterProblem } from "../../../packages/toll-core/src/v2/adapters/types.ts";
import {
  runTollMatcher,
  runTollMatcherSweep,
  type MatcherSweepItem,
  type TollRpc,
} from "./toll_v2_matcher_run.ts";
import { publicApiKey } from "../_shared/serviceKey.ts";

export type MatcherSummary =
  | { ok: true; rounds?: number; stored?: Record<string, number>; queueLeft?: boolean }
  | { ok: false };

type TollImportEnv = {
  Variables: {
    rbacUser?: RbacUser;
  };
};

const app = new Hono<TollImportEnv>();

const FLEET_IMPORT_KINDS = new Set(["tag_statement", "topups", "uber", "indrive"]);

export type ImportDeps = {
  checkEnabled: () => Promise<boolean | { error: unknown }>;
  getOrg: () => string | null;
  runImport: (body: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  runMatcher: (orgId: string) => Promise<MatcherSummary>;
  buildLookups: (kind: string) => Promise<unknown>;
  readFleetFile: () => Promise<{ kind: string; commandId: string; fileName: string; texts: Record<string, string> }>;
  sysImport: (
    company: string,
    kind: string,
    rows: unknown[],
    commandId: string,
    actorJob: string,
  ) => Promise<{ data: unknown; error: unknown }>;
};

async function readBlobText(field: FormDataEntryValue | null): Promise<string> {
  if (!field) return "";
  if (typeof field === "string") return field;
  if (field instanceof Blob) return await field.text();
  return "";
}

function fileNameFromField(field: FormDataEntryValue | null, fallback: string): string {
  if (field && typeof field === "object" && "name" in field) {
    const n = String((field as File).name || "").trim();
    if (n) return n;
  }
  return fallback;
}

async function runMatcherSafe(
  orgId: string,
  rpc: TollRpc,
): Promise<{ ok: true; rounds?: number; stored?: Record<string, number>; queueLeft?: boolean } | { ok: false }> {
  try {
    const report = await runTollMatcher(rpc, orgId);
    return {
      ok: true,
      rounds: report.rounds,
      stored: report.stored,
      queueLeft: report.queueLeft,
    };
  } catch (e) {
    console.error("[toll-v2-import] matcher failed", {
      organizationId: orgId,
      error: e instanceof Error ? e.message : String(e),
    });
    return { ok: false };
  }
}

export async function handleFleetImport(
  deps: ImportDeps,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const enabled = await deps.checkEnabled();
  if (enabled && typeof enabled === "object" && "error" in enabled) {
    const mapped = mapTollCommandError(enabled.error);
    return { status: mapped.status, body: mapped.body as Record<string, unknown> };
  }
  if (!enabled) {
    const off = tollsV2OffResponse();
    return { status: off.status, body: off.body as Record<string, unknown> };
  }

  const orgId = deps.getOrg();
  if (!orgId) {
    return { status: 400, body: { code: "BAD_REQUEST", current_state: {} } };
  }

  let parsed: Awaited<ReturnType<ImportDeps["readFleetFile"]>>;
  try {
    parsed = await deps.readFleetFile();
  } catch {
    return { status: 400, body: { code: "BAD_REQUEST", current_state: { need: ["kind", "command_id", "file"] } } };
  }

  const { kind, commandId, fileName, texts } = parsed;
  if (!commandId?.trim()) {
    return { status: 400, body: { code: "BAD_REQUEST", current_state: { need: ["command_id"] } } };
  }
  if (!FLEET_IMPORT_KINDS.has(kind)) {
    return { status: 400, body: { code: "BAD_REQUEST", current_state: { kind } } };
  }

  const problems: AdapterProblem[] = [];
  const imports: unknown[] = [];
  const lookups = await deps.buildLookups(kind);

  if (kind === "tag_statement") {
    const ctx = lookups as Awaited<ReturnType<typeof buildTagStatementCtx>>;
    const text = texts.file ?? "";
    const result = tagStatement(text, ctx);
    problems.push(...result.problems);
    if (result.rows.length > 0) {
      const imp = await deps.runImport({
        command_id: commandId,
        kind: "tag_statement",
        file_name: fileName,
        rows: result.rows,
      });
      if (imp.error) {
        const mapped = mapTollCommandError(imp.error);
        return { status: mapped.status, body: mapped.body as Record<string, unknown> };
      }
      imports.push(imp.data);
    }
    if (result.topups.length > 0) {
      const imp = await deps.runImport({
        command_id: `${commandId}:topups`,
        kind: "topups",
        file_name: fileName,
        rows: result.topups,
      });
      if (imp.error) {
        const mapped = mapTollCommandError(imp.error);
        return { status: mapped.status, body: mapped.body as Record<string, unknown> };
      }
      imports.push(imp.data);
    }
  } else if (kind === "topups") {
    const ctx = lookups as Awaited<ReturnType<typeof buildTopupCtx>>;
    const result = topupProvider(texts.file ?? "", ctx);
    problems.push(...result.problems);
    if (result.rows.length > 0) {
      const imp = await deps.runImport({
        command_id: commandId,
        kind,
        file_name: fileName,
        rows: result.rows,
      });
      if (imp.error) {
        const mapped = mapTollCommandError(imp.error);
        return { status: mapped.status, body: mapped.body as Record<string, unknown> };
      }
      imports.push(imp.data);
    }
  } else if (kind === "uber") {
    const ctx = lookups as Awaited<ReturnType<typeof buildUberCtx>>;
    const result = uber(
      { payments: texts.payments_transaction ?? "", tripActivity: texts.trip_activity ?? "" },
      ctx,
    );
    problems.push(...result.problems);
    if (result.rows.length > 0) {
      const imp = await deps.runImport({
        command_id: commandId,
        kind,
        file_name: fileName,
        rows: result.rows,
      });
      if (imp.error) {
        const mapped = mapTollCommandError(imp.error);
        return { status: mapped.status, body: mapped.body as Record<string, unknown> };
      }
      imports.push(imp.data);
    }
  } else if (kind === "indrive") {
    const ctx = lookups as Awaited<ReturnType<typeof buildIndriveCtx>>;
    const result = indrive(texts.file ?? "", ctx);
    problems.push(...result.problems);
    if (result.rows.length > 0) {
      const imp = await deps.runImport({
        command_id: commandId,
        kind,
        file_name: fileName,
        rows: result.rows,
      });
      if (imp.error) {
        const mapped = mapTollCommandError(imp.error);
        return { status: mapped.status, body: mapped.body as Record<string, unknown> };
      }
      imports.push(imp.data);
    }
  }

  const matcher = await deps.runMatcher(orgId);
  return {
    status: 200,
    body: { kind, file_name: fileName, imports, problems, matcher },
  };
}

export type DriverCashBody = {
  submission_id?: string;
  receipt_url?: string;
  receipt_number?: string;
  occurred_at?: string;
  amount_minor?: number;
  plaza_name?: string;
  lane?: string;
  collector?: string;
  vehicle_class?: string;
  driver_id?: string;
  organization_id?: string;
  company?: string;
  /** Driver offline P1.1: the car at capture and the capture time (a phone item; never "the car now"). */
  vehicle_id?: string;
  captured_at?: string;
};

/** Driver offline P1.1: what the server needs to hold a phone toll for Fleet instead of refusing it. */
export interface DriverCashPhoneDeps {
  /** The phone item key (Idempotency-Key). */
  clientItemId: string;
  /** The car record in this company (null = not this company's car). */
  loadVehicle: (vehicleId: string) => Promise<Record<string, unknown> | null>;
  /** The driver's id variants, so the car's history can be matched. */
  driverIdVariants: (driverId: string) => Promise<string[]>;
  hold: (input: {
    reason: ReviewReason;
    driverId: string;
    vehicleId: string | null;
    capturedAt: string;
    payload: Record<string, unknown>;
  }) => Promise<{ id: string }>;
  /**
   * Phone checklist (18 Dec): the driver never types the amount. A toll sent without one is read
   * off its receipt photo here (J$ minor units, or null); unread → Fleet reads it (AMOUNT_NOT_READ).
   */
  readAmount?: (receiptUrl: string) => Promise<number | null>;
}

const CLOSED_WEEK_CODES = new Set(["WEEK_SEALED", "AFTER_SEAL"]);

const OCCURRED_AT_TZ = /[zZ]|[+-]\d{2}:\d{2}$/;

export function validateDriverCashInput(
  body: DriverCashBody,
  /** A phone toll may come without an amount (it is read from the photo). */
  amountOptional = false,
): { ok: true } | { ok: false; field: "occurred_at" | "amount_minor" } {
  const occurredAt = String(body.occurred_at ?? "").trim();
  if (!occurredAt || !OCCURRED_AT_TZ.test(occurredAt) || Number.isNaN(Date.parse(occurredAt))) {
    return { ok: false, field: "occurred_at" };
  }
  const amt = body.amount_minor;
  if (amountOptional && (amt === undefined || amt === null || amt === 0)) return { ok: true };
  if (amt === undefined || amt === null || typeof amt !== "number" || !Number.isInteger(amt) || amt <= 0) {
    return { ok: false, field: "amount_minor" };
  }
  return { ok: true };
}

export async function handleDriverCash(
  deps: ImportDeps & {
    getUserId: () => string | null;
    getVehicleId: () => Promise<string | null>;
    resolvePlaza: (name: string) => Promise<string>;
    resolveDriverId?: (orgId: string, userId: string) => Promise<string | null>;
    body: DriverCashBody;
    /** Present for a phone item sent with its key and captured car (P1.1). */
    phone?: DriverCashPhoneDeps;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const capturedVehicleId = String(deps.body.vehicle_id ?? "").trim();
  const phone = capturedVehicleId && deps.phone ? deps.phone : null;
  const enabled = await deps.checkEnabled();
  if (enabled && typeof enabled === "object" && "error" in enabled) {
    const mapped = mapTollCommandError(enabled.error);
    return { status: mapped.status, body: mapped.body as Record<string, unknown> };
  }
  // A phone toll with tolls turned off is held for Fleet ("Add anyway"), not refused (plan 5.2).
  const moduleOff = !enabled;
  if (moduleOff && !phone) {
    const off = tollsV2OffResponse();
    return { status: off.status, body: off.body as Record<string, unknown> };
  }

  const orgId = deps.getOrg();
  const userId = deps.getUserId();
  if (!orgId) {
    return { status: 401, body: { code: "NO_COMPANY", current_state: {} } };
  }
  if (!userId) {
    return { status: 401, body: { code: "UNAUTHORIZED", current_state: {} } };
  }

  const body = deps.body;
  const submissionId = String(body.submission_id ?? "").trim();
  if (!submissionId) {
    return { status: 400, body: { code: "BAD_REQUEST", current_state: { need: ["submission_id"] } } };
  }
  const receiptUrl = String(body.receipt_url ?? "").trim();
  if (!receiptUrl) {
    return { status: 400, body: { code: "RECEIPT_REQUIRED", current_state: {} } };
  }

  const cashFields = validateDriverCashInput(body, Boolean(phone));
  if (!cashFields.ok) {
    return {
      status: 400,
      body: { code: "BAD_REQUEST", current_state: { field: cashFields.field } },
    };
  }

  // Older app versions: the driver's assigned car, checked first as before.
  const vehicleId: string | null = phone ? capturedVehicleId : await deps.getVehicleId();
  if (!vehicleId) {
    return { status: 400, body: { code: "NO_VEHICLE", current_state: {} } };
  }

  const resolveDriver = deps.resolveDriverId ?? resolveDriverIdForUser;
  const driverId = await resolveDriver(orgId, userId);
  if (!driverId) {
    return { status: 400, body: { code: "DRIVER_NOT_FOUND", current_state: {} } };
  }

  const occurredAtIso = String(body.occurred_at ?? "");
  const holdFor = async (reason: ReviewReason) => {
    const held = await phone!.hold({
      reason,
      driverId,
      vehicleId: capturedVehicleId || null,
      capturedAt: String(body.captured_at ?? "").trim() || occurredAtIso,
      payload: { ...body } as Record<string, unknown>,
    });
    return { status: 200, body: acceptedForReviewBody({ reviewId: held.id, reason }) };
  };

  if (phone) {
    // The car at capture, never "the driver's car now". Not his then → Fleet decides.
    const vehicle = await phone.loadVehicle(capturedVehicleId);
    const ids = await phone.driverIdVariants(driverId);
    if (!driverHadVehicleAt(vehicle, [...ids, driverId, userId], occurredAtIso)) {
      return await holdFor("VEHICLE_NOT_YOURS_AT_CAPTURE");
    }
    if (moduleOff) return await holdFor("MODULE_DISABLED");
    if (!(Number(body.amount_minor) > 0)) {
      const read = await phone.readAmount?.(receiptUrl).catch(() => null);
      if (!(read && Number.isInteger(read) && read > 0)) return await holdFor("AMOUNT_NOT_READ");
      body.amount_minor = read;
    }
  }

  const plazaId = await deps.resolvePlaza(String(body.plaza_name ?? ""));

  const adapterOut = driverCashReceipt({
    submissionId,
    receiptNumber: body.receipt_number,
    receiptUrl,
    occurredAt: String(body.occurred_at ?? ""),
    amountMinor: Number(body.amount_minor ?? 0),
    plazaId,
    vehicleId,
    driverId,
    plaza: body.plaza_name,
    lane: body.lane,
    collector: body.collector,
    vehicleClass: body.vehicle_class,
  });
  if (adapterOut.problems.length > 0) {
    return {
      status: 400,
      body: { code: "BAD_REQUEST", current_state: {}, problems: adapterOut.problems },
    };
  }

  const imp = await deps.sysImport(orgId, "driver_cash", adapterOut.rows, submissionId, "driver_app");
  if (imp.error) {
    const mapped = mapTollCommandError(imp.error);
    if (phone && CLOSED_WEEK_CODES.has(String(mapped.body.code))) return await holdFor("CLOSED_WEEK");
    return { status: mapped.status, body: mapped.body as Record<string, unknown> };
  }

  const weekKey = periodKeyFor(String(body.occurred_at ?? ""), DEFAULT_FLEET_TZ);
  if (weekKey) {
    try {
      await queueWeekDeskRefresh(orgId, [weekKey], { heldLine: "rideshare" });
    } catch (err) {
      console.warn("[toll-v2] driver-cash desk queue failed", err);
    }
  }

  await deps.runMatcher(orgId);

  const data = imp.data as Record<string, unknown> | null;
  const replay = Boolean(data?.replay);
  const report = Array.isArray(data?.report) ? data.report as Record<string, unknown>[] : [];
  const first = report[0] ?? {};
  return {
    status: 200,
    body: {
      charge_id: first.id ?? null,
      status: first.status ?? null,
      replay,
    },
  };
}

export function isUserJwt(authHeader: string): boolean {
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token.startsWith("eyJ")) return false;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: string };
    return payload.role === "authenticated";
  } catch {
    return false;
  }
}

export async function handleMatcherSweep(rpc: TollRpc): Promise<MatcherSweepItem[]> {
  return await runTollMatcherSweep(rpc);
}

function userScopedClient(c: Context): SupabaseClient {
  const authHeader = c.req.header("Authorization") ?? "";
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    publicApiKey()?? "",
    { global: { headers: { Authorization: authHeader } } },
  );
}

app.use("*", requireAuth({ strict: true }));

app.post("/toll/v2/import", requirePermission("toll.manage"), async (c) => {
  const supabase = userScopedClient(c);
  const orgId = getOrgId(c);
  const rpc = await createServiceRpcFromModule();

  const form = await c.req.formData();
  const kind = String(form.get("kind") ?? "").trim();
  const commandId = String(form.get("command_id") ?? "").trim();
  const fileField = form.get("file");
  const paymentsField = form.get("payments_transaction");
  const tripField = form.get("trip_activity");

  const result = await handleFleetImport({
    checkEnabled: async () => {
      const r = await checkTollV2Enabled(supabase);
      if (!r.ok) return { error: r.error };
      return r.enabled;
    },
    getOrg: () => orgId,
    runImport: async (body) => {
      const { data, error } = await supabase.rpc("toll_v2_command", {
        p_intent: "import_batch",
        p_body: body,
      });
      return { data, error };
    },
    runMatcher: async (company) => runMatcherSafe(company, rpc),
    buildLookups: async (k) => {
      if (!orgId) throw new Error("no org");
      if (k === "tag_statement") return await buildTagStatementCtx(orgId);
      if (k === "topups") return await buildTopupCtx(orgId);
      if (k === "uber") return await buildUberCtx(orgId);
      if (k === "indrive") return await buildIndriveCtx(orgId);
      return {};
    },
    readFleetFile: async () => ({
      kind,
      commandId,
      fileName: fileNameFromField(fileField, "upload.csv"),
      texts: {
        file: await readBlobText(fileField),
        payments_transaction: await readBlobText(paymentsField),
        trip_activity: await readBlobText(tripField),
      },
    }),
    sysImport: async () => ({ data: null, error: null }),
  });

  return c.json(result.body, result.status as 200 | 400 | 401 | 403 | 409 | 500);
});

/** Fields that make a phone toll "the same toll" (the receipt URL changes on every upload try). */
export function cashTollHashFields(body: Record<string, unknown>): Record<string, unknown> {
  const t = (v: unknown) => (v == null ? "" : String(v).trim());
  return {
    submissionId: t(body.submission_id).toLowerCase(),
    occurredAt: t(body.occurred_at),
    capturedAt: t(body.captured_at),
    amountMinor: Number(body.amount_minor) || 0,
    vehicleId: t(body.vehicle_id),
    plaza: t(body.plaza_name),
    lane: t(body.lane),
    collector: t(body.collector),
    receiptNumber: t(body.receipt_number),
    vehicleClass: t(body.vehicle_class),
  };
}

let cashTollReceiptMw: ReturnType<typeof offlineReceiptMiddleware> | null = null;
async function cashTollReceipt(c: Context, next: () => Promise<void>) {
  if (!cashTollReceiptMw) {
    const { getServiceClient } = await import("./service_client.ts");
    cashTollReceiptMw = offlineReceiptMiddleware({
      operation: "cash_toll",
      store: supabaseReceiptStore(getServiceClient()),
      userIdOf: (cc) => String((cc.get("rbacUser") as RbacUser | undefined)?.userId || ""),
      orgIdOf: (cc) => getOrgId(cc) || null,
      // Only a phone item sent with its captured car (P1.1); older app versions run as before.
      applies: (body) => !!String(body.vehicle_id ?? "").trim(),
      hashFieldsOf: cashTollHashFields,
      resultOf: (reply) => ({
        chargeId: reply.charge_id ?? null,
        chargeStatus: reply.status ?? null,
      }),
      replay: async (cc, row) => {
        if (row.status === "accepted_review") {
          return cc.json(acceptedForReviewBody({ reviewId: String(row.result.reviewId || ""), reason: row.review_reason! }));
        }
        return cc.json({ charge_id: row.result.chargeId ?? null, status: row.result.chargeStatus ?? null, replay: true });
      },
    });
  }
  return await cashTollReceiptMw(c, next);
}

app.post("/toll/v2/driver-cash", cashTollReceipt, async (c) => {
  const gate = assertSplitFillAllowed(c);
  if (!gate.allowed) return c.json(gate.body, gate.status);

  const rbacUser = c.get("rbacUser") as RbacUser;
  const orgId = getOrgId(c);
  if (!orgId) {
    return c.json({ code: "NO_COMPANY", current_state: {} }, 401);
  }
  const body = await c.req.json().catch(() => ({})) as DriverCashBody;
  const rpc = await createServiceRpcFromModule();
  const { getServiceClient } = await import("./service_client.ts");

  const result = await handleDriverCash({
    checkEnabled: async () => {
      const r = await checkTollSysTollsV2On(orgId);
      if (!r.ok) return { error: r.error };
      return r.enabled;
    },
    getOrg: () => orgId,
    getUserId: () => rbacUser.userId,
    getVehicleId: async () => {
      const ctx = await getFleetDriverContext(rbacUser.userId);
      return ctx.assignedVehicleId;
    },
    phone: (() => {
      const key = readIdempotencyKey(c.req.header("Idempotency-Key"));
      if (!key) return undefined;
      const reviews = supabaseWorkReviewStore(getServiceClient());
      return {
        clientItemId: key,
        loadVehicle: async (id: string) => {
          const v = await kv.get(`vehicle:${id}`);
          return v && typeof v === "object" && recordBelongsToOrg(v as Record<string, unknown>, orgId)
            ? (v as Record<string, unknown>)
            : null;
        },
        driverIdVariants: (driverId: string) => expandDriverIdVariants(driverId),
        readAmount: (url: string) => readTollAmountFromReceipt(url, orgId, rbacUser.userId),
        hold: async (input) => {
          const row = await reviews.hold({
            organizationId: orgId,
            userId: rbacUser.userId,
            driverId: input.driverId,
            clientItemId: key,
            workType: "cash_toll",
            vehicleId: input.vehicleId,
            capturedAt: input.capturedAt,
            reason: input.reason,
            destination: "toll_reconciliation",
            payload: input.payload,
          });
          return { id: row.id };
        },
      };
    })(),
    resolvePlaza: async (name) => {
      if (!orgId) return "unknown";
      const map = await buildPlazaIdByName(orgId);
      return resolvePlazaId(name, map);
    },
    body,
    runImport: async () => ({ data: null, error: null }),
    runMatcher: async (company) => runMatcherSafe(company, rpc),
    buildLookups: async () => ({}),
    readFleetFile: async () => ({
      kind: "",
      commandId: "",
      fileName: "",
      texts: {},
    }),
    sysImport: async (company, kind, rows, commandId, actorJob) => {
      const svc = getServiceClient();
      const { data, error } = await svc.rpc("toll_sys_import", {
        p_company: company,
        p_kind: kind,
        p_rows: rows,
        p_command_id: commandId,
        p_actor_job: actorJob,
      });
      return { data, error };
    },
  });

  return c.json(result.body, result.status as 200 | 400 | 401 | 403 | 409 | 500);
});

// ——— Driver offline P1.1: the driver's own cash tolls for one period (Tolls list) ———
app.get("/toll/v2/driver-cash/mine", async (c) => {
  const rbacUser = c.get("rbacUser") as RbacUser;
  const orgId = getOrgId(c);
  if (!orgId) return c.json({ code: "NO_COMPANY" }, 401);
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(c.req.query("from") || "");
  const to = String(c.req.query("to") || "");
  if (!ymd.test(from) || !ymd.test(to) || from > to) return c.json({ code: "BAD_REQUEST", need: ["from", "to"] }, 400);
  const driverId = await resolveDriverIdForUser(orgId, rbacUser.userId);
  if (!driverId) return c.json({ items: [] });
  const { getServiceClient } = await import("./service_client.ts");
  const svc = getServiceClient();
  const { data, error } = await svc.rpc("toll_sys_driver_cash_tolls", {
    p_company: orgId,
    p_driver: driverId,
    p_from: from,
    p_to: to,
  });
  if (error) return c.json({ code: "INTERNAL_ERROR" }, 500);
  // Jamaica days (UTC-5, no daylight time).
  const fromIso = new Date(`${from}T00:00:00-05:00`).toISOString();
  const toIso = new Date(new Date(`${to}T00:00:00-05:00`).getTime() + 86_400_000).toISOString();
  const held = await supabaseWorkReviewStore(svc).listForUser(rbacUser.userId, "cash_toll", fromIso, toIso);
  return c.json({ items: driverCashTollList((data as DriverChargeRow[]) ?? [], held) });
});

// ——— Driver offline P1.1: Toll Reconciliation → "Driver cash tolls needing review" ———
app.get("/toll/v2/driver-cash-review", requirePermission("toll.manage"), async (c) => {
  const orgId = getOrgId(c);
  if (!orgId) return c.json({ code: "NO_COMPANY" }, 401);
  const { getServiceClient } = await import("./service_client.ts");
  const status = c.req.query("status") === "resolved" ? "resolved" : "needs_review";
  const rows = await supabaseWorkReviewStore(getServiceClient()).list(orgId, {
    destination: "toll_reconciliation",
    status,
    limit: 100,
  });
  // Names for the list (at most 100 rows; one read per distinct driver/car).
  const names = new Map<string, string>();
  const plates = new Map<string, string>();
  for (const id of new Set(rows.map((r) => r.driver_id))) {
    const d = await kv.get(`driver:${id}`).catch(() => null) as Record<string, unknown> | null;
    if (d && recordBelongsToOrg(d, orgId)) names.set(id, String(d.driverName || d.name || ''));
  }
  for (const id of new Set(rows.map((r) => r.vehicle_id).filter(Boolean) as string[])) {
    const v = await kv.get(`vehicle:${id}`).catch(() => null) as Record<string, unknown> | null;
    if (v && recordBelongsToOrg(v, orgId)) plates.set(id, String(v.plateNumber || v.licensePlate || ''));
  }
  return c.json({
    items: rows.map((r) => ({
      id: r.id,
      driverId: r.driver_id,
      driverName: names.get(r.driver_id) || null,
      vehicleId: r.vehicle_id,
      vehiclePlate: (r.vehicle_id && plates.get(r.vehicle_id)) || null,
      allowed: actionsAllowedFor(r),
      capturedAt: r.captured_at,
      reason: r.reason_code,
      status: r.status,
      decision: r.resolution_action,
      decisionReason: r.resolution_reason,
      decidedAt: r.resolved_at,
      chargeId: r.result_record_id,
      toll: {
        occurredAt: r.payload_json.occurred_at ?? null,
        amountMinor: r.payload_json.amount_minor ?? null,
        plaza: r.payload_json.plaza_name ?? null,
        receiptUrl: r.payload_json.receipt_url ?? null,
        receiptNumber: r.payload_json.receipt_number ?? null,
      },
    })),
  });
});

app.post("/toll/v2/driver-cash-review/:id/actions", requirePermission("toll.manage"), async (c) => {
  const orgId = getOrgId(c);
  if (!orgId) return c.json({ code: "NO_COMPANY" }, 401);
  const key = readIdempotencyKey(c.req.header("Idempotency-Key"));
  if (!key) return c.json({ code: "BAD_IDEMPOTENCY_KEY", error: "Each Fleet decision needs its own key." }, 400);
  const rbacUser = c.get("rbacUser") as RbacUser;
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const { getServiceClient } = await import("./service_client.ts");
  const svc = getServiceClient();
  const result = await decideHeldCashToll(
    {
      store: supabaseWorkReviewStore(svc),
      loadVehicle: async (id) => {
        const v = await kv.get(`vehicle:${id}`);
        return v && typeof v === "object" && recordBelongsToOrg(v as Record<string, unknown>, orgId)
          ? (v as Record<string, unknown>)
          : null;
      },
      resolvePlaza: async (name) => resolvePlazaId(name, await buildPlazaIdByName(orgId)),
      sysImport: async (company, kind, rows, commandId, actorJob) => {
        const { data, error } = await svc.rpc("toll_sys_import", {
          p_company: company,
          p_kind: kind,
          p_rows: rows,
          p_command_id: commandId,
          p_actor_job: actorJob,
        });
        return { data, error };
      },
      now: () => new Date(),
    },
    {
      organizationId: orgId,
      reviewId: String(c.req.param("id") || ""),
      action: body.action,
      reason: body.reason,
      amountMinor: body.amount_minor,
      actorUserId: rbacUser.userId,
      idempotencyKey: key,
    },
  );
  if (result.status === 200) {
    const rpc = await createServiceRpcFromModule();
    await runMatcherSafe(orgId, rpc);
  }
  return c.json(result.body, result.status as 200 | 400 | 404 | 409);
});

export default app;
