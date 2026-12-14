/**
 * Close-the-week API (audit §6.5 / Phase 7).
 *
 * Routes under /make-server-37f42386/settlements/week-close:
 *   GET  /week-close/preview?weekKey=YYYY-MM-DD  → read-only lanes + blockers
 *   POST /week-close  { weekKey, reason, idempotencyKey?, skipPrepare? }
 *   POST /week-close/acknowledge-cash-source { weekKey, driverId, reason }
 *   POST /week-close/reopen { weekKey, reason, acknowledgeSettlementRisk? }
 *                                               → admin unfreeze (audit trail)
 *
 * The POST is the only place a week is truly closed: it runs the cross-system
 * invariants as a precondition and signs an immutable statement + freeze hash
 * per driver. A single blocking drift leaves that driver open with its blocker.
 * C-3: optional idempotencyKey replays a completed result; org-week lock returns
 * 409 CLOSE_IN_PROGRESS. H-1: skipPrepare skips seal/rebuild when client synced.
 */
import { Hono, type Context } from "npm:hono@4.3.11";
import { requireAuth, requirePermission, requireAnyPermission, type RbacUser } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { safeErrorResponse } from "./safe_error.ts";
import { getServiceClient } from "./service_client.ts";
import { isLegacyCleanupWeek, logDirectApproverAction } from "./recon_week_change.ts";

/** History row for an approver's direct action; never fails the action itself. */
async function logDirectSafely(input: Parameters<typeof logDirectApproverAction>[0]): Promise<void> {
  try {
    await logDirectApproverAction(input);
  } catch (e) {
    console.warn("[week-close] history row failed", e instanceof Error ? e.message : e);
  }
}
import { loadOddPayResults, previewWeekClose, prepareWeekClose, reopenWeek, retryFreezeWeek, listClosedWeeks, listOpenWeeks, acknowledgeCashSourceMismatch, WeekCloseError } from "./week_close.ts";
import { loadWorkflow, startWeekWorkflow } from "./recon_close_workflow.ts";
import { sealFuelWeekViaHttp } from "./fuel_seal_http.ts";
import {
  listPendingRestatements,
  requestRestatement,
} from "./week_statements.ts";
import * as kv from "./kv_store.tsx";
import {
  beginWeekCloseRun,
  completeWeekCloseRun,
  failWeekCloseRun,
  findWeekCloseRun,
} from "./week_close_lock.ts";
import { normalizeWeekCloseServiceLine } from "./week_close_recon.ts";

const app = new Hono();
app.use("*", requireAuth({ strict: true }));

const BASE = "/make-server-37f42386/settlements/week-close";

function requireOrg(c: Context): string | Response {
  const orgId = getOrgId(c);
  if (!orgId) {
    return c.json({ error: "ORG_REQUIRED", message: "organizationId is required to close a week" }, 400);
  }
  return orgId;
}

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

// ── GET /week-close/closed-weeks?year=YYYY — directory of fully frozen weeks ─
app.get(`${BASE}/closed-weeks`, requirePermission("transactions.view"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const yearRaw = c.req.query("year");
    const year = yearRaw ? Number(yearRaw) : undefined;
    if (yearRaw && (!Number.isFinite(year) || year! < 2000 || year! > 2100)) {
      return c.json({ error: "INVALID_YEAR", message: "year must be YYYY" }, 400);
    }
    const weeks = await listClosedWeeks(org, { year });
    return c.json({ success: true, year: year ?? null, weeks });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close-closed-weeks");
  }
});

// ── GET /week-close/open-weeks?year=YYYY — not fully frozen; cash settled counts ─
app.get(`${BASE}/open-weeks`, requirePermission("transactions.view"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const yearRaw = c.req.query("year");
    const year = yearRaw ? Number(yearRaw) : undefined;
    if (yearRaw && (!Number.isFinite(year) || year! < 2000 || year! > 2100)) {
      return c.json({ error: "INVALID_YEAR", message: "year must be YYYY" }, 400);
    }
    const weeks = await listOpenWeeks(org, { year });
    return c.json({ success: true, year: year ?? null, weeks });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close-open-weeks");
  }
});

// ── GET /week-close/preview ─────────────────────────────────────────────────
app.get(`${BASE}/preview`, requirePermission("transactions.view"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const weekKey = String(c.req.query("weekKey") || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    const serviceLine = normalizeWeekCloseServiceLine(c.req.query("serviceLine"));
    const preview = await previewWeekClose(org, weekKey, { serviceLine, skipEngineProbe: true });
    return c.json(preview);
  } catch (e) {
    return safeErrorResponse(c, e, "week-close");
  }
});

/** PAY-06: odd results for one week (warnings only, light read). */
app.get(`${BASE}/odd-results`, requirePermission("transactions.view"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const weekKey = String(c.req.query("weekKey") || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    return c.json({ items: await loadOddPayResults(org, weekKey) });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close");
  }
});

app.get(`${BASE}/workflows/:id`, requirePermission("transactions.view"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const workflow = await loadWorkflow(String(c.req.param("id") || ""));
    if (!workflow || workflow.organization_id !== org) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    return c.json({
      id: workflow.id,
      state: workflow.state,
      step: workflow.step,
      error: workflow.error,
      result: workflow.result,
    });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close-workflow");
  }
});

// ── POST /week-close/prepare — sign earnings and refresh this week's books.
// Alias: POST /week-close/sync (same handler; product language for auto-sync).
// Do not only mark the week pending. That left the earnings draft unsigned
// and let the old calculator write the fare back over the real trip cash.
async function handleWeekSync(c: Context) {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json().catch(() => ({}))) as {
      weekKey?: string;
      serviceLine?: string;
      forceFuelReseal?: boolean;
      forceTollReseal?: boolean;
      forceEarningsReseal?: boolean;
      forceAllLaneReseals?: boolean;
    };
    const weekKey = String(body.weekKey || c.req.query("weekKey") || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    const serviceLine = normalizeWeekCloseServiceLine(body.serviceLine);
    const preview = await prepareWeekClose(org, weekKey, user.userId, {
      serviceLine,
      forceFuelReseal: Boolean(body.forceFuelReseal),
      forceTollReseal: Boolean(body.forceTollReseal),
      forceEarningsReseal:
        Boolean(body.forceEarningsReseal) || Boolean(body.forceAllLaneReseals),
    });
    return c.json(preview);
  } catch (e) {
    if (e instanceof WeekCloseError) {
      return c.json({ error: e.code, message: e.message, details: e.details }, e.status);
    }
    return safeErrorResponse(c, e, "week-close-prepare");
  }
}

app.post(`${BASE}/prepare`, requireAnyPermission("recon.prepare", "transactions.edit"), handleWeekSync);
app.post(`${BASE}/sync`, requireAnyPermission("recon.prepare", "transactions.edit"), handleWeekSync);

// ── POST /week-close/acknowledge-cash-source — accept statement Uber cash (M-1) ─
app.post(`${BASE}/acknowledge-cash-source`, requireAnyPermission("recon.approve", "transactions.edit"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json()) as {
      weekKey?: string;
      driverId?: string;
      reason?: string;
    };
    const weekKey = String(body.weekKey || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    const result = await acknowledgeCashSourceMismatch(
      org,
      weekKey,
      String(body.driverId || ""),
      user.userId,
      String(body.reason || ""),
    );
    await logDirectSafely({
      orgId: org, line: "rideshare", weekKey, actor: user.userId, kind: "cash_source_accepted",
      reason: body.reason, payload: { driverId: String(body.driverId || "") },
    });
    return c.json({ success: true, ...result });
  } catch (e) {
    if (e instanceof WeekCloseError) {
      return c.json({ error: e.code, message: e.message, details: e.details }, e.status);
    }
    return safeErrorResponse(c, e, "week-close-acknowledge-cash-source");
  }
});

/** WRA-46: the company owner (their user id is the organization id) approves without a reason. */
export function isCompanyOwner(user: { userId?: string | null } | null | undefined, org: string): boolean {
  return !!user?.userId && String(user.userId) === String(org);
}
export const OWNER_SELF_APPROVED_REASON = "Self-approved by the company owner";

// ── POST /week-close ────────────────────────────────────────────────────────
app.post(BASE, requireAnyPermission("recon.approve", "transactions.edit"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json()) as {
      weekKey?: string;
      serviceLine?: string;
      reason?: string;
      earlierWeekOverrideReason?: string;
      idempotencyKey?: string;
      skipPrepare?: boolean;
    };
    const weekKey = String(body.weekKey || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    // WRA-32: a direct Close is an approver approving their own close — it needs a reason
    // (same rule as the screen's "Approve it myself"). Approved requests do not come through here.
    // WRA-46: the company owner skips the reason; the close is still logged as self-approved.
    if (String(body.reason || "").trim().length < 8) {
      if (!isCompanyOwner(user, org)) {
        return c.json({ error: "REASON_REQUIRED", message: "Enter a reason (at least 8 characters) to close the week yourself" }, 400);
      }
      body.reason = OWNER_SELF_APPROVED_REASON;
    }
    const override = String(body.earlierWeekOverrideReason || "").trim();
    if (override) {
      await kv.set(`week_close_override:${org}:${weekKey}`, {
        reason: override,
        actorId: user.userId,
        at: new Date().toISOString(),
      });
    }
    const idempotencyKey = String(body.idempotencyKey || "").trim();
    const serviceLine = normalizeWeekCloseServiceLine(body.serviceLine);

    // WRA-16: no close while the week calculator is paused — the numbers would be stale.
    // (While units are pending, the close workflow already waits for them.)
    {
      const { data: status, error: statusErr } = await getServiceClient().rpc("recon_worker_status");
      const paused = statusErr || !status || typeof status !== "object"
        ? true
        : Boolean((status as { emergencyOff?: boolean }).emergencyOff);
      if (paused) {
        return c.json({
          error: "CALCULATOR_PAUSED",
          message: "The week calculator is paused, so this week's numbers may be out of date. Close is off until it is running again.",
        }, 409);
      }
    }

    // C-3: return stored outcome for a completed idempotency key.
    if (idempotencyKey) {
      const existing = await findWeekCloseRun(org, idempotencyKey);
      if (existing?.status === "completed" && existing.result) {
        return c.json({ ...existing.result, idempotent: true });
      }
      if (existing?.status === "in_progress") {
        return c.json(
          {
            error: "CLOSE_IN_PROGRESS",
            message: "Week close already in progress for this request — retry shortly",
          },
          409,
        );
      }

      const { run, created } = await beginWeekCloseRun({
        orgId: org,
        weekKey,
        idempotencyKey,
        actorId: user.userId,
        serviceLine,
      });
      if (!created) {
        if (run.status === "completed" && run.result) {
          return c.json({ ...run.result, idempotent: true });
        }
        if (run.status === "in_progress") {
          return c.json(
            {
              error: "CLOSE_IN_PROGRESS",
              message: "Week close already in progress for this request — retry shortly",
            },
            409,
          );
        }
      }
    }

    try {
      const workflow = await startWeekWorkflow({
        orgId: org,
        weekKey,
        serviceLine,
        kind: "close",
        actorId: user.userId,
      });
      await logDirectSafely({
        orgId: org, line: serviceLine, weekKey, actor: user.userId, kind: "week_close_started",
        reason: body.reason, payload: { workflowId: workflow.id },
      });
      if (workflow.state === "succeeded" && workflow.result) {
        if (idempotencyKey) {
          await completeWeekCloseRun(org, idempotencyKey, workflow.result);
        }
        return c.json({ ...workflow.result, idempotent: true });
      }
      return c.json({
        workflowId: workflow.id,
        state: workflow.state,
        step: workflow.step,
        closed: false,
        organizationId: org,
        weekKey,
        driversClosed: 0,
        driversBlocked: 0,
        blockers: [],
        perDriver: [],
        message: workflow.error,
      });
    } catch (e) {
      if (idempotencyKey) {
        if (e instanceof WeekCloseError) {
          await failWeekCloseRun(org, idempotencyKey, e.code, e.message);
        } else {
          await failWeekCloseRun(
            org,
            idempotencyKey,
            "CLOSE_FAILED",
            e instanceof Error ? e.message : "Close week failed",
          );
        }
      }
      throw e;
    }
  } catch (e) {
    if (e instanceof WeekCloseError) {
      return c.json({ error: e.code, message: e.message, details: e.details }, e.status);
    }
    return safeErrorResponse(c, e, "week-close");
  }
});

/** N-11: calendar freeze only after statements were sealed but freeze RPC failed. */
app.post(`${BASE}/retry-freeze`, requirePermission("transactions.edit"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json().catch(() => ({}))) as {
      weekKey?: string;
      reason?: string;
      serviceLine?: string;
    };
    const weekKey = String(body.weekKey || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    const reason = String(body.reason || "").trim() || "Retry freeze after ATOMIC_FREEZE_FAILED";
    const result = await retryFreezeWeek(org, weekKey, user.userId, reason, {
      serviceLine: normalizeWeekCloseServiceLine(body.serviceLine),
    });
    return c.json(result);
  } catch (e) {
    if (e instanceof WeekCloseError) {
      return c.json({ error: e.code, message: e.message, details: e.details }, e.status);
    }
    return safeErrorResponse(c, e, "week-close-retry-freeze");
  }
});

// ── POST /week-close/reopen ─────────────────────────────────────────────────
app.post(`${BASE}/reopen`, requireAnyPermission("recon.approve", "transactions.edit"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json()) as {
      weekKey?: string;
      serviceLine?: string;
      reason?: string;
      acknowledgeSettlementRisk?: boolean;
    };
    const weekKey = String(body.weekKey || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    // WRA-46: the company owner skips the reason (logged as self-approved by the owner).
    const reason = String(body.reason || "").trim() || (isCompanyOwner(user, org) ? OWNER_SELF_APPROVED_REASON : "");
    if (!reason) {
      return c.json({ error: "REASON_REQUIRED", message: "A reopen reason is required" }, 400);
    }
    // §9 step 4 / done-test 4k: weeks closed by the legacy clean-up stay closed.
    if (await isLegacyCleanupWeek(org, normalizeWeekCloseServiceLine(body.serviceLine), weekKey)) {
      return c.json({
        error: "LEGACY_CLOSED",
        message: "This week was closed by the clean-up of old weeks and cannot be reopened.",
      }, 409);
    }
    const result = await reopenWeek(
      org,
      weekKey,
      user.userId,
      reason,
      body.acknowledgeSettlementRisk === true,
      normalizeWeekCloseServiceLine(body.serviceLine),
    );
    await logDirectSafely({
      orgId: org, line: normalizeWeekCloseServiceLine(body.serviceLine), weekKey, actor: user.userId,
      kind: "week_reopened", reason,
    });
    return c.json(result);
  } catch (e) {
    if (e instanceof WeekCloseError) {
      return c.json({ error: e.code, message: e.message, details: e.details }, e.status);
    }
    return safeErrorResponse(c, e, "week-close-reopen");
  }
});

// ── POST /week-close/seal-fuel ──────────────────────────────────────────────
// Force-publish fuel week_statements from the live week rebuild (same engine as
// Consumption). Used to heal closed weeks sealed from stale DFP $0 deductions.
app.post(`${BASE}/seal-fuel`, requirePermission("transactions.edit"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json().catch(() => ({}))) as {
      weekKey?: string;
      force?: boolean;
      amountsByDriver?: Record<
        string,
        {
          driverShare?: number;
          companyShare?: number;
          totalSpend?: number;
          miscellaneousCost?: number;
        }
      >;
    };
    const weekKey = String(body.weekKey || "").slice(0, 10);
    if (!WEEK_RE.test(weekKey)) {
      return c.json({ error: "weekKey (YYYY-MM-DD) is required" }, 400);
    }
    const result = await sealFuelWeekViaHttp({
      organizationId: org,
      weekKey,
      actorId: user.userId,
      force: body.force === true,
      amountsByDriver: body.amountsByDriver,
    });
    return c.json({ success: true, weekKey, ...result });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close-seal-fuel");
  }
});

// ── Restatement queue (Pass E) ──────────────────────────────────────────────
app.get(`${BASE}/restatements`, requirePermission("transactions.view"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const page = Math.max(1, Number(c.req.query("page") || 1));
    const pageSize = Math.min(Math.max(Number(c.req.query("pageSize") || 50), 1), 200);
    const offset = (page - 1) * pageSize;
    const rows = await listPendingRestatements(org, { limit: pageSize, offset });
    // Resolve display names for the page’s driver ids only (same pattern as cash desk).
    const nameById = new Map<string, string>();
    const ids = [...new Set(rows.map((s) => s.driverId).filter(Boolean))];
    await Promise.all(
      ids.map(async (id) => {
        try {
          const d = (await kv.get(`driver:${id}`)) as { name?: string } | null;
          if (d?.name) nameById.set(id, String(d.name));
        } catch {
          /* ignore — fall back to id */
        }
      }),
    );
    return c.json({
      success: true,
      rows: rows.map((s) => ({
        id: s.id,
        driverId: s.driverId,
        driverName: nameById.get(s.driverId) || s.driverId,
        weekKey: s.weekKey,
        kind: s.kind,
        version: s.version,
        status: s.status,
        reason: s.closeReason,
        createdAt: s.createdAt,
      })),
      page: { page, pageSize, hasMore: rows.length >= pageSize },
    });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close-restatements");
  }
});

app.post(`${BASE}/restatements`, requirePermission("transactions.edit"), async (c) => {
  try {
    const org = requireOrg(c);
    if (typeof org !== "string") return org;
    const user = c.get("rbacUser") as RbacUser;
    const body = (await c.req.json()) as {
      statementId?: string;
      reason?: string;
      amountsMinor?: Record<string, number>;
    };
    const statementId = String(body.statementId || "").trim();
    const reason = String(body.reason || "").trim();
    if (!statementId || !reason) {
      return c.json({ error: "statementId and reason are required" }, 400);
    }
    const draft = await requestRestatement({
      statementId,
      actorId: user.userId,
      reason,
      amountsMinor: body.amountsMinor,
    });
    if (draft.organizationId !== org) {
      return c.json({ error: "ORG_MISMATCH", message: "Statement belongs to another organization" }, 403);
    }
    return c.json({ success: true, data: draft });
  } catch (e) {
    return safeErrorResponse(c, e, "week-close-restatement-request");
  }
});

export default app;
