/**
 * Expense Hub routes — additive domain for Business Finance.
 * Preserves legacy /fixed-expenses; Hub bulk rules project FixedExpenseConfig rows.
 */
import type { Context } from "npm:hono@4.3.11";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import * as kv from "./kv_store.tsx";
import { readMappedKvKeysStrict } from "./fleet_table_read_thru.ts";
import { requireAuth, requirePermission } from "./rbac_middleware.ts";
import { filterByOrg, stampOrg, getOrgId } from "./org_scope.ts";
import { isFeatureEnabled, FEATURE_FLAGS } from "./feature_flags.ts";
import { appendCanonicalFixedExpenseIfEligible } from "./canonical_from_ops.ts";
import { releaseBankLinks } from "./bank_line_release.ts";
import { renewalCoverage } from "../../../packages/finance-core/src/fixedExpenseOccurrences.ts";
import {
  appendCanonicalLedgerEvents,
  deleteCanonicalLedgerBySourceFromDate,
} from "./ledger_canonical.ts";
import {
  buildAccrualJournal,
  buildPaymentJournal,
  buildVoidJournal,
  canApproveDocument,
  canTransition,
  hubCategoryToCanonicalEventType,
  allocateEvenly,
} from "../../../packages/finance-core/src/expenseHubJournal.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getServiceClient } from "./service_client.ts";
import {
  recordExpenseInputTax,
  reverseExpenseInputTax,
} from "../_shared/gctInputLedger.ts";
import { stampServiceLineFromTripLink } from "./service_line_attribution.ts";
import type { FixedExpenseConfig } from "../../../packages/types/src/expenses.ts";
import type {
  ExpenseDocument,
  ExpensePayment,
  ExpenseRuleAssignment,
  ExpenseRuleGroup,
  ExpenseAuditEvent,
  ExpenseBulkPreview,
} from "../../../packages/types/src/expenseHub.ts";
import { buildFixedExpenseOccurrences } from "../../../packages/finance-core/src/fixedExpenseOccurrences.ts";
import { serviceKey } from "../_shared/serviceKey.ts";
import {
  buildExpenseSpendBreakdown,
  type CoverageRuleInput,
  type PointSpendEvent,
} from "../../../packages/finance-core/src/expenseCoverageRunRate.ts";
import { mergeCategoryCatalog } from "./platform_vendor_routes.ts";

/** The fleet is not GCT-registered: GCT on bills is a cost, never input tax (TAX-02). */
const GCT_INPUT_TAX_CLAIMABLE = false;

const PREFIX = `${OPS_HTTP_PREFIX}/expense-hub`;

function nowIso() {
  return new Date().toISOString();
}

function ymd(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

/** Today's date in Jamaica (the fleet's day), for due-date checks. */
function todayInJamaica(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Jamaica" }).format(new Date());
}

function actorId(c: Context): string {
  const u = c.get("rbacUser") as { userId?: string } | undefined;
  return u?.userId || "unknown";
}

/** Atomic bill, payment, and void. All three are live; a missing one is an error, never a silent skip. */
async function statementRpc(
  fn: "post_expense_bill" | "record_expense_payment" | "void_expense_bill",
  args: Record<string, unknown>,
): Promise<void> {
  const { error } = await getServiceClient().rpc(`svc_${fn}`, args);
  if (!error) return;
  const message = error.message || "";
  if (/week locked/i.test(message)) throw new Error("This week is closed.");
  if (/overpay/i.test(message)) throw new Error("Payment is more than the balance");
  if (/duplicate key|already exists|23505/i.test(message)) return;
  throw new Error(message);
}

/** Receipt files (R2 links from /upload) with the name and day they were added. */
function cleanReceipts(raw: unknown): Array<{ url: string; fileName: string; uploadedAt: string }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw
    .map((r) => (r && typeof r === "object" ? r as Record<string, unknown> : {}))
    .filter((r) => typeof r.url === "string" && /^https:\/\//.test(r.url))
    .slice(0, 10)
    .map((r) => ({
      url: String(r.url),
      fileName: String(r.fileName || "receipt").slice(0, 200),
      uploadedAt: typeof r.uploadedAt === "string" && r.uploadedAt ? r.uploadedAt : nowIso(),
    }));
  return out.length ? out : undefined;
}

async function requireHubWrites(c: Context): Promise<Response | null> {
  const orgId = getOrgId(c);
  const enabled = await isFeatureEnabled(FEATURE_FLAGS.EXPENSE_HUB_V1, orgId);
  if (!enabled) {
    return c.json(
      {
        error: "Expense Hub writes are disabled for this organization",
        flag: FEATURE_FLAGS.EXPENSE_HUB_V1,
      },
      403,
    );
  }
  return null;
}

async function writeAudit(
  c: Context,
  partial: Omit<ExpenseAuditEvent, "id" | "at" | "organizationId"> & { organizationId?: string },
) {
  const event: ExpenseAuditEvent = {
    id: crypto.randomUUID(),
    at: nowIso(),
    ...partial,
  };
  await kv.set(`expense_audit:${event.id}`, stampOrg(event, c));
  return event;
}

function annualize(amount: number, frequency: string, validityYears?: number): number {
  if (validityYears && validityYears > 0) {
    return amount / validityYears;
  }
  const f = frequency.toLowerCase();
  if (f === "daily") return amount * 365;
  if (f === "weekly") return amount * 52;
  if (f === "monthly") return amount * 12;
  if (f === "quarterly") return amount * 4;
  return amount;
}

async function projectFixedExpenseFromAssignment(
  c: Context,
  group: ExpenseRuleGroup,
  assignment: ExpenseRuleAssignment,
) {
  const amount = assignment.amountOverride ?? group.amount;
  const startDate = assignment.startDateOverride || group.startDate;
  const startTime = assignment.startTimeOverride || group.startTime;
  const endDate = assignment.endDateOverride || group.endDate;
  const endTime = assignment.endTimeOverride || group.endTime;
  const config: FixedExpenseConfig = {
    id: assignment.fixedExpenseConfigId,
    vehicleId: assignment.vehicleId,
    name: group.name,
    category: group.category,
    amount,
    currency: group.currency || "JMD",
    frequency: group.frequency,
    startDate,
    startTime,
    endDate,
    endTime,
    timeZone: group.timeZone,
    vendor: group.vendorName,
    description: group.description,
    paymentMethod: group.paymentMethod,
    autoRenew: group.autoRenew,
    isActive: assignment.isActive && group.status === "active",
    ruleGroupId: group.id,
    assignmentId: assignment.id,
    managedByExpenseHub: true,
    createdAt: assignment.createdAt,
    updatedAt: nowIso(),
  };
  const key = `fixed_expense:${config.vehicleId}:${config.id}`;
  await kv.set(key, stampOrg(config, c));
  const horizon = new Date();
  await appendCanonicalFixedExpenseIfEligible(config, startDate, horizon.toISOString().slice(0, 10), c);
  return config;
}

/** A bill counts only once its money is in the books, so a failed booking stops the step. Trying again is safe. */
async function bookHubEvents(events: Record<string, unknown>[], c: Context): Promise<void> {
  const result = await appendCanonicalLedgerEvents(events, c);
  if (!result.failed) return;
  console.error("[expense-hub] not booked", result.details);
  throw new Error("The books could not be updated. Try again.");
}

async function appendHubDocumentLedger(c: Context, doc: ExpenseDocument) {
  const eventType = hubCategoryToCanonicalEventType(String(doc.category));
  const orgId = getOrgId(c);
  const events =
    doc.allocations.length > 0
      ? doc.allocations.map((a) => ({
          idempotencyKey: `expense_doc:${doc.id}|${a.vehicleId}|accrual|v${doc.version}`,
          date: doc.incurredDate,
          driverId: "fleet",
          eventType,
          direction: "outflow",
          netAmount: a.amount,
          grossAmount: a.amount,
          currency: (doc.currency || "JMD").toUpperCase(),
          sourceType: "financial_event",
          sourceId: doc.id,
          vehicleId: a.vehicleId,
          category: String(doc.category),
          description: doc.description,
          metadata: {
            expenseHub: true,
            documentId: doc.id,
            recognitionBasis: "incurred_date",
            journalKind: "accrual",
          },
          ...(orgId ? { organizationId: orgId } : {}),
        }))
      : [
          {
            idempotencyKey: `expense_doc:${doc.id}|accrual|v${doc.version}`,
            date: doc.incurredDate,
            driverId: "fleet",
            eventType,
            direction: "outflow",
            netAmount: doc.netAmount,
            grossAmount: doc.grossAmount,
            currency: (doc.currency || "JMD").toUpperCase(),
            sourceType: "financial_event",
            sourceId: doc.id,
            category: String(doc.category),
            description: doc.description,
            metadata: {
              expenseHub: true,
              documentId: doc.id,
              recognitionBasis: "incurred_date",
              journalKind: "accrual",
            },
            ...(orgId ? { organizationId: orgId } : {}),
          },
        ];
  await bookHubEvents(events, c);
}

function ownerMaySelfApprove(c: Context): boolean {
  const user = c.get("rbacUser") as { resolvedRole?: string } | undefined;
  const role = user?.resolvedRole;
  return role === "fleet_owner" || role === "platform_owner";
}

/** Is this the same bill sent twice (a retry), or a different one using its number? */
export function isSameBill(a: ExpenseDocument, b: ExpenseDocument): boolean {
  const key = (d: ExpenseDocument) =>
    JSON.stringify([
      Number(d.netAmount), d.incurredDate, String(d.category), d.description, d.vendorId || "", d.vendorName || "",
      Boolean(d.paidNow), (d.allocations || []).map((x) => [x.vehicleId, Number(x.amount)]),
    ]);
  return key(a) === key(b);
}

function orgRow<T>(raw: unknown, c: Context): T | null {
  if (!raw) return null;
  return (filterByOrg([raw], c)[0] as T) || null;
}

async function appendHubReversal(c: Context, doc: ExpenseDocument) {
  const orgId = getOrgId(c);
  const eventType = hubCategoryToCanonicalEventType(String(doc.category));
  await bookHubEvents(
    [
      {
        idempotencyKey: `expense_doc:${doc.id}|reversal|v${doc.version}`,
        // The bill's own day, so the cost and its cancel are in the same week and month.
        date: doc.incurredDate,
        driverId: "fleet",
        eventType,
        direction: "inflow",
        netAmount: doc.netAmount,
        grossAmount: doc.grossAmount,
        currency: (doc.currency || "JMD").toUpperCase(),
        sourceType: "financial_event",
        sourceId: doc.id,
        category: String(doc.category),
        description: `Reversal — ${doc.description}`,
        metadata: {
          expenseHub: true,
          documentId: doc.id,
          reversal: true,
          journalKind: "reversal",
        },
        ...(orgId ? { organizationId: orgId } : {}),
      },
    ],
    c,
  );
}

export function registerExpenseHubRoutes(app: {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
  patch: (path: string, ...handlers: unknown[]) => void;
  delete: (path: string, ...handlers: unknown[]) => void;
}) {
  app.get(`${PREFIX}/flag`, requireAuth(), async (c: Context) => {
    const orgId = getOrgId(c);
    const enabled = await isFeatureEnabled(FEATURE_FLAGS.EXPENSE_HUB_V1, orgId);
    return c.json({ flag: FEATURE_FLAGS.EXPENSE_HUB_V1, enabled, organizationId: orgId });
  });

  app.get(`${PREFIX}/summary`, requireAuth(), requirePermission("expenses.view"), async (c: Context) => {
    const start = String(c.req.query("startYmd") || "").slice(0, 10);
    const end = String(c.req.query("endYmd") || "").slice(0, 10);
    const docs = filterByOrg(await kv.getByPrefixForOrg("expense_doc:", getOrgId(c)), c) as ExpenseDocument[];
    const rules = filterByOrg(await kv.getByPrefixForOrg("expense_rule_group:", getOrgId(c)), c) as ExpenseRuleGroup[];
    const payments = filterByOrg(await kv.getByPrefixForOrg("expense_payment:", getOrgId(c)), c) as ExpensePayment[];
    const inPeriod = (d: string) => (!start || d >= start) && (!end || d <= end);
    const posted = docs.filter(
      (d) => ["posted", "partially_paid", "paid"].includes(d.status) && inPeriod(d.incurredDate),
    );
    const paidSum = payments
      .filter((p) => inPeriod(p.paymentDate))
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    return c.json({
      periodStartYmd: start,
      periodEndYmd: end,
      postedExpenseTotal: posted.reduce((s, d) => s + Number(d.netAmount || 0), 0),
      pendingApprovalCount: docs.filter((d) => d.status === "submitted").length,
      overdueUnpaidCount: docs.filter(
        (d) =>
          ["posted", "partially_paid", "approved"].includes(d.status) &&
          d.dueDate &&
          d.dueDate < ymd(),
      ).length,
      activeRuleCount: rules.filter((r) => r.status === "active").length,
      paidThisPeriod: paidSum,
      operationalFuel: 0,
      operationalTolls: 0,
    });
  });

  /**
   * Overview spend chart — as-paid (due/incurred in range) vs spread (coverage overlap).
   * View-layer only; does not change ledger recognition.
   */
  app.get(
    `${PREFIX}/spend-breakdown`,
    requireAuth(),
    requirePermission("expenses.view"),
    async (c: Context) => {
      const start = String(c.req.query("startYmd") || "").slice(0, 10);
      const end = String(c.req.query("endYmd") || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) {
        return c.json({ error: "startYmd and endYmd (YYYY-MM-DD) are required" }, 400);
      }

      const groups = filterByOrg(
        await kv.getByPrefixForOrg("expense_rule_group:", getOrgId(c)),
        c,
      ) as ExpenseRuleGroup[];
      const assignments = filterByOrg(
        await kv.getByPrefixForOrg("expense_rule_assignment:", getOrgId(c)),
        c,
      ) as ExpenseRuleAssignment[];

      const coverageRules: CoverageRuleInput[] = [];
      for (const group of groups) {
        if (group.status !== "active") continue;
        const active = assignments.filter((a) => a.ruleGroupId === group.id && a.isActive);
        for (const a of active) {
          coverageRules.push({
            id: a.id,
            category: String(group.category),
            amount: Number(a.amountOverride ?? group.amount) || 0,
            frequency: String(group.frequency || "monthly"),
            startDate: a.startDateOverride || group.startDate,
            endDate: a.endDateOverride || group.endDate,
            isActive: true,
          });
        }
      }

      // Also include legacy vehicle fixed expenses not managed by Hub (same coverage math).
      const configs = filterByOrg(await kv.getByPrefixForOrg("fixed_expense:", getOrgId(c)), c) as FixedExpenseConfig[];
      const hubAssignmentIds = new Set(
        assignments.map((a) => a.fixedExpenseConfigId).filter(Boolean),
      );
      for (const cfg of configs) {
        if (cfg.isActive === false) continue;
        if (cfg.id && hubAssignmentIds.has(cfg.id)) continue; // already from Hub assignment
        if (cfg.managedByExpenseHub && cfg.assignmentId) continue;
        coverageRules.push({
          id: String(cfg.id || `${cfg.vehicleId}:${cfg.name}`),
          category: String(cfg.category),
          amount: Number(cfg.amount) || 0,
          frequency: String(cfg.frequency || "monthly"),
          startDate: cfg.startDate,
          endDate: cfg.endDate,
          isActive: cfg.isActive !== false,
        });
      }

      const pointEvents: PointSpendEvent[] = [];

      // As-paid fixed occurrences on due dates inside the window
      for (const cfg of configs) {
        if (cfg.isActive === false) continue;
        const occ = buildFixedExpenseOccurrences(cfg, start, end);
        for (const o of occ) {
          pointEvents.push({
            dateYmd: o.occurrenceYmd,
            category: o.category,
            amount: o.amount,
            kind: "fixed_expense",
          });
        }
      }

      // Operational + one-off ledger (fuel / toll / maintenance / operating_expense).
      // Prefer ledger SSOT over re-reading Hub docs (avoids double-count after post).
      try {
        // Tolls are not read row by row: the old toll system wrote each payback twice
        // (offset + Uber reimbursement / driver charge), which counted it twice and
        // showed negative toll spend. ledger.toll_fleet_cost_by_day counts each toll once.
        const eventTypes = [
          "fuel_expense",
          "fuel_charge_offset",
          "maintenance",
          "operating_expense",
        ];

        let rows: Array<Record<string, unknown>> = [];
        {
          const orgId = getOrgId(c);
          if (!orgId) throw new Error("Organization required for expense hub spend");
          // Totals for the chart: range_summary by type × day (exact calendar window).
          const { rangeSummary } = await import("../_shared/unifiedLedger/readApi.ts");
          const summary = await rangeSummary({
            organizationId: orgId,
            from: `${start}T00:00:00.000Z`,
            to: `${end}T23:59:59.999Z`,
            entryTypes: eventTypes,
            products: ["roam_driver", "roam_fleet"],
          });
          filterByOrg(
            summary.map((r) => ({ organizationId: r.organization_id })),
            c,
          );
          rows = summary.map((r) => ({
            eventType: r.entry_type,
            date: r.day,
            netAmount: Number(r.sum_minor) / 100,
            grossAmount: Number(r.gross_minor || r.sum_minor) / 100,
            direction: r.direction,
            organizationId: r.organization_id,
            category: undefined,
            sourceType: undefined,
          }));
        }

        for (const e of rows) {
          const t = String(e.eventType || "");
          const dateYmd = String(e.date || "").slice(0, 10);
          const amt = Number(e.netAmount ?? e.grossAmount ?? e.amount ?? 0);
          if (!dateYmd || !Number.isFinite(amt) || amt === 0) continue;
          let kind: PointSpendEvent["kind"] = "other";
          let category = "Other";
          let signed = amt;
          if (t === "fuel_expense") {
            kind = "fuel";
            category = "Fuel";
          } else if (t === "fuel_charge_offset") {
            kind = "fuel";
            category = "Fuel";
            if (String(e.direction || "") === "inflow") signed = -Math.abs(amt);
          } else if (t === "maintenance") {
            kind = "maintenance";
            category = "Maintenance";
          } else if (t === "operating_expense") {
            kind = "operating";
            category = String(e.category || "Other");
          }
          pointEvents.push({ dateYmd, category, amount: signed, kind });
        }
      } catch (err) {
        console.error("[expense-hub/spend-breakdown] ledger query failed", err);
        // Coverage + fixed occurrences still return; operational series may be incomplete.
      }

      // What tolls really cost the company (each toll counted once; never negative per toll).
      let tollsUnavailable = false;
      try {
        const { data: tollDays, error: tollErr } = await getServiceClient().rpc(
          "ledger_toll_fleet_cost_by_day",
          { p_org: getOrgId(c), p_from: start, p_to: end },
        );
        if (tollErr) throw new Error(`toll cost: ${tollErr.message}`);
        for (const r of (tollDays || []) as Array<{ day: string; cost_minor: number | string }>) {
          const amount = Number(r.cost_minor) / 100;
          const dateYmd = String(r.day || "").slice(0, 10);
          if (!dateYmd || !Number.isFinite(amount) || amount === 0) continue;
          pointEvents.push({ dateYmd, category: "Toll", amount, kind: "toll" });
        }
      } catch (err) {
        tollsUnavailable = true;
        console.error("[expense-hub/spend-breakdown] toll cost failed", err);
      }

      const breakdown = buildExpenseSpendBreakdown(start, end, coverageRules, pointEvents);
      return c.json(tollsUnavailable ? { ...breakdown, tollsUnavailable } : breakdown);
    },
  );

  app.get(`${PREFIX}/documents`, requireAuth(), requirePermission("expenses.view"), async (c: Context) => {
    const status = c.req.query("status");
    const vehicleId = c.req.query("vehicleId");
    const q = String(c.req.query("q") || "").toLowerCase();
    let docs = filterByOrg(await kv.getByPrefixForOrg("expense_doc:", getOrgId(c)), c) as ExpenseDocument[];
    // "overdue" = approved/posted/part-paid bills past their due date. Several statuses: comma list.
    const today = todayInJamaica();
    const isOverdue =(d: ExpenseDocument) =>
      ["posted", "partially_paid", "approved"].includes(d.status) && Boolean(d.dueDate) && String(d.dueDate) < today;
    if (status) {
      const wanted = String(status).split(",").map((s) => s.trim()).filter(Boolean);
      docs = docs.filter((d) => wanted.some((w) => (w === "overdue" ? isOverdue(d) : d.status === w)));
    }
    // Expense Hub date filter: bills dated in the range. Overdue bills always stay (they still need paying).
    const fromYmd = String(c.req.query("startYmd") || "").slice(0, 10);
    const toYmd = String(c.req.query("endYmd") || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromYmd) && /^\d{4}-\d{2}-\d{2}$/.test(toYmd)) {
      docs = docs.filter(
        (d) => (String(d.incurredDate) >= fromYmd && String(d.incurredDate) <= toYmd) || isOverdue(d),
      );
    }
    if (vehicleId) docs = docs.filter((d) => d.allocations?.some((a) => a.vehicleId === vehicleId));
    if (q) {
      docs = docs.filter(
        (d) =>
          d.description?.toLowerCase().includes(q) ||
          d.vendorName?.toLowerCase().includes(q) ||
          String(d.category).toLowerCase().includes(q),
      );
    }
    docs.sort((a, b) => String(b.incurredDate).localeCompare(String(a.incurredDate)));
    const limit = Math.min(Number(c.req.query("limit") || 100), 500);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);
    return c.json({ items: docs.slice(offset, offset + limit), total: docs.length });
  });

  app.get(`${PREFIX}/documents/:id`, requireAuth(), requirePermission("expenses.view"), async (c: Context) => {
    const id = c.req.param("id");
    const doc = await kv.get(`expense_doc:${id}`);
    if (!doc) return c.json({ error: "Not found" }, 404);
    const scoped = filterByOrg([doc], c);
    if (!scoped.length) return c.json({ error: "Not found" }, 404);
    const payments = filterByOrg(await kv.getByPrefixForOrg(`expense_payment:`, getOrgId(c)), c).filter(
      (p: ExpensePayment) => p.documentId === id,
    );
    const journals = filterByOrg(await kv.getByPrefixForOrg(`expense_journal:`, getOrgId(c)), c).filter(
      (j: { documentId?: string }) => j.documentId === id,
    );
    const audits = filterByOrg(await kv.getByPrefixForOrg("expense_audit:", getOrgId(c)), c)
      .filter((a: ExpenseAuditEvent) => a.entityId === id)
      .sort((a: ExpenseAuditEvent, b: ExpenseAuditEvent) => b.at.localeCompare(a.at));
    return c.json({ document: scoped[0], payments, journals, audits });
  });

  app.post(`${PREFIX}/documents`, requireAuth(), requirePermission("expenses.create"), async (c: Context) => {
    const blocked = await requireHubWrites(c);
    if (blocked) return blocked;
    const body = await c.req.json();
    // The fleet is not registered for GCT, so GCT on a bill is part of the cost: the whole
    // bill is booked and paid. The GCT figure is kept as a note only (acct-tax TAX-02).
    const netAmount = Number(body.grossAmount ?? body.netAmount ?? body.amount ?? 0);
    if (!Number.isFinite(netAmount) || netAmount <= 0) {
      return c.json({ error: "Amount must be positive" }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.incurredDate || ""))) {
      return c.json({ error: "incurredDate must be YYYY-MM-DD" }, 400);
    }
    const id = body.id || crypto.randomUUID();
    const vehicleIds: string[] = Array.isArray(body.vehicleIds)
      ? body.vehicleIds
      : body.vehicleId
        ? [body.vehicleId]
        : [];
    const allocations =
      Array.isArray(body.allocations) && body.allocations.length
        ? body.allocations
        : allocateEvenly(netAmount, vehicleIds);
    const submit = Boolean(body.submit);
    const paidNow = Boolean(body.paidNow);
    const doc: ExpenseDocument = {
      id,
      status: submit || paidNow ? "submitted" : "draft",
      category: body.category || "Other",
      description: String(body.description || body.category || "Expense").trim(),
      vendorId: body.vendorId,
      vendorName: body.vendorName,
      incurredDate: body.incurredDate,
      dueDate: body.dueDate,
      currency: body.currency || "JMD",
      grossAmount: Number(body.grossAmount ?? netAmount),
      taxAmount: Number(body.taxAmount || 0),
      netAmount,
      allocations,
      paymentMethod: body.paymentMethod,
      paidNow,
      evidenceUrls: [
        ...new Set([
          ...((body.evidenceUrls as string[] | undefined) || []),
          ...(cleanReceipts(body.receipts) || []).map((r) => r.url),
        ]),
      ],
      receipts: cleanReceipts(body.receipts),
      notes: body.notes,
      assetId: body.assetId,
      accountCode: body.accountCode,
      version: 1,
      createdBy: actorId(c),
      submittedBy: submit || paidNow ? actorId(c) : undefined,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      submittedAt: submit || paidNow ? nowIso() : undefined,
    };
    const paidNowInput = {
      amount: netAmount,
      paymentDate: body.paymentDate || doc.incurredDate,
      paymentMethod: body.paymentMethod || "cash",
      reference: body.reference,
    };
    if (body.id) {
      // Strict: a read that failed must not look like a free number.
      const key = `expense_doc:${id}`;
      const taken = (await readMappedKvKeysStrict([key])).get(key);
      if (taken) {
        const mine = orgRow<ExpenseDocument>(taken, c);
        if (!mine || !isSameBill(mine, doc)) {
          return c.json({ error: "This expense is already saved. Refresh to see it." }, 409);
        }
        // The same save sent again: finish a payment that did not go through, or hand back what is there.
        if (paidNow && ["submitted", "approved", "posted"].includes(mine.status)) {
          return await approveAndPayDocument(c, mine, paidNowInput);
        }
        return c.json({ success: true, idempotent: true, data: mine });
      }
    }
    await kv.set(`expense_doc:${id}`, stampOrg(doc, c));
    await writeAudit(c, {
      entityType: "document",
      entityId: id,
      action: "create",
      actorId: actorId(c),
      after: doc as unknown as Record<string, unknown>,
    });

    // Optional one-shot paid-now path
    if (paidNow) {
      return await approveAndPayDocument(c, doc, paidNowInput);
    }
    return c.json({ success: true, data: doc });
  });

  async function approveAndPayDocument(
    c: Context,
    doc: ExpenseDocument,
    paymentInput: { amount: number; paymentDate: string; paymentMethod: string; reference?: string },
  ) {
    // Fixed per bill, so trying again never pays it twice.
    const payKey = `paid-now:${doc.id}`;
    let posted = doc;
    try {
      if (doc.status !== "posted") posted = await transitionDocument(c, doc, "approved", {});
      await statementRpc("record_expense_payment", {
        p_org: getOrgId(c) || "",
        p_payment_id: payKey,
        p_bill_id: posted.id,
        p_amount: paymentInput.amount,
        p_payment_date: paymentInput.paymentDate,
        p_idempotency_key: payKey,
      });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Payment failed" }, 400);
    }
    const payment: ExpensePayment = {
      id: payKey,
      idempotencyKey: payKey,
      documentId: posted.id,
      amount: paymentInput.amount,
      currency: posted.currency,
      paymentDate: paymentInput.paymentDate,
      paymentMethod: paymentInput.paymentMethod,
      reference: paymentInput.reference,
      createdBy: actorId(c),
      createdAt: nowIso(),
    };
    await kv.set(`expense_payment:${payment.id}`, stampOrg(payment, c));
    const journal = buildPaymentJournal(payment, getOrgId(c) || "");
    await kv.set(`expense_journal:${journal.id}`, stampOrg(journal as unknown as Record<string, unknown>, c));
    const paidStatus = payment.amount + 1e-9 >= posted.netAmount ? "paid" : "partially_paid";
    const paidDoc = { ...posted, status: paidStatus as ExpenseDocument["status"], updatedAt: nowIso() };
    await kv.set(`expense_doc:${paidDoc.id}`, stampOrg(paidDoc as unknown as Record<string, unknown>, c));
    return c.json({ success: true, data: paidDoc, payment, journal });
  }

  async function transitionDocument(
    c: Context,
    doc: ExpenseDocument,
    to: ExpenseDocument["status"],
    opts: { reason?: string; allowSelfApprove?: boolean },
  ): Promise<ExpenseDocument> {
    if (!canTransition(doc.status, to) && !(doc.status === "submitted" && to === "posted")) {
      // allow submitted → approved → posted chain helpers
      if (!(doc.status === "approved" && to === "posted") && !(doc.status === "submitted" && to === "approved")) {
        throw new Error(`Invalid transition ${doc.status} → ${to}`);
      }
    }
    if (to === "approved") {
      const ok = canApproveDocument({
        createdBy: doc.createdBy,
        submittedBy: doc.submittedBy,
        actorId: actorId(c),
        allowSelfApprove: ownerMaySelfApprove(c),
      });
      if (!ok) throw new Error("Separation of duties: creator cannot approve this expense");
    }
    const next: ExpenseDocument = {
      ...doc,
      status: to,
      updatedAt: nowIso(),
      approvedBy: to === "approved" ? actorId(c) : doc.approvedBy,
      selfApproved:
        to === "approved" &&
        ownerMaySelfApprove(c) &&
        (doc.submittedBy || doc.createdBy) === actorId(c)
          ? true
          : doc.selfApproved,
      approvedAt: to === "approved" ? nowIso() : doc.approvedAt,
      postedAt: to === "posted" ? nowIso() : doc.postedAt,
      rejectionReason: to === "rejected" ? opts.reason : doc.rejectionReason,
      voidReason: to === "voided" ? opts.reason : doc.voidReason,
      voidedAt: to === "voided" ? nowIso() : doc.voidedAt,
    };
    if (to === "approved" || to === "posted") {
      await statementRpc("post_expense_bill", {
        p_org: getOrgId(c) || "",
        p_bill_id: next.id,
        p_coverage_id: null,
        p_bill_date: next.incurredDate,
        p_amount: Number(next.netAmount) || 0,
        p_self_approved: Boolean(next.selfApproved),
      });
      const journal = buildAccrualJournal(
        { ...next, status: "approved" },
        getOrgId(c) || "",
      );
      const docTripId =
        (next as Record<string, unknown>).tripId ??
        ((next as Record<string, unknown>).metadata as Record<string, unknown> | undefined)?.tripId;
      const stampedJournal = await stampServiceLineFromTripLink(
        journal as unknown as Record<string, unknown>,
        { tripId: docTripId ? String(docTripId) : undefined },
      );
      await kv.set(
        `expense_journal:${journal.id}`,
        stampOrg(stampedJournal as unknown as Record<string, unknown>, c),
      );
      await appendHubDocumentLedger(c, next);
      next.status = "posted";
      next.postedAt = nowIso();
      // GCT input tax is only for GCT-registered businesses; this fleet is not registered,
      // so nothing is claimable (TAX-02). The shadow write stays off.
      if (GCT_INPUT_TAX_CLAIMABLE) try {
        const vendorTrn: string | null = null;
        const vendorGctRegistered: boolean | undefined = undefined;
        const sb = createClient(
          Deno.env.get("SUPABASE_URL") ?? "",
          serviceKey(),
        );
        await recordExpenseInputTax(sb, {
          expenseDocId: next.id,
          vendorTrn,
          vendorGctRegistered,
          baseAmountJmd: Number(next.netAmount) || 0,
          taxAmountJmd: Number(next.taxAmount) || 0,
          incurredDate: next.incurredDate || new Date().toISOString().slice(0, 10),
          category: next.category,
        });
      } catch (e) {
        console.warn(
          JSON.stringify({
            event: "gct_input_tax_hook_failed",
            error: e instanceof Error ? e.message : String(e),
            expenseDocId: next.id,
          }),
        );
      }
    }
    if (to === "voided") {
      try {
        await statementRpc("void_expense_bill", {
          p_org: getOrgId(c) || "",
          p_bill_id: doc.id,
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (!/bill not found/i.test(message)) throw e;
        console.warn(JSON.stringify({
          event: "expense_bill_missing",
          expenseDocId: doc.id,
        }));
      }
      try {
        const sb = createClient(
          Deno.env.get("SUPABASE_URL") ?? "",
          serviceKey(),
        );
        if (GCT_INPUT_TAX_CLAIMABLE) await reverseExpenseInputTax(sb, doc.id);
      } catch (e) {
        console.warn(
          JSON.stringify({
            event: "gct_input_tax_void_hook_failed",
            error: e instanceof Error ? e.message : String(e),
            expenseDocId: doc.id,
          }),
        );
      }
      const journal = buildVoidJournal(doc, getOrgId(c) || "", doc.incurredDate);
      await kv.set(
        `expense_journal:${journal.id}`,
        stampOrg(journal as unknown as Record<string, unknown>, c),
      );
      await appendHubReversal(c, doc);
    }
    await kv.set(`expense_doc:${next.id}`, stampOrg(next as unknown as Record<string, unknown>, c));
    if (to === "voided") {
      // Only once the void is saved does a linked bank line go back to review (RECON-02).
      await releaseBankLinks({
        orgId: getOrgId(c) || "",
        linkType: "expense_doc",
        linkIds: [doc.id],
        note: `The bill "${String(doc.description || doc.category || "").slice(0, 80)}" was voided.`,
        actorId: actorId(c),
      });
    }
    await writeAudit(c, {
      entityType: "document",
      entityId: next.id,
      action: `transition:${to}`,
      actorId: actorId(c),
      reason: opts.reason,
      before: doc as unknown as Record<string, unknown>,
      after: next as unknown as Record<string, unknown>,
    });
    return next;
  }

  app.post(
    `${PREFIX}/documents/:id/submit`,
    requireAuth(),
    requirePermission("expenses.create"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const id = c.req.param("id");
      const raw = await kv.get(`expense_doc:${id}`);
      if (!raw) return c.json({ error: "Not found" }, 404);
      const doc = filterByOrg([raw], c)[0] as ExpenseDocument;
      if (!doc) return c.json({ error: "Not found" }, 404);
      if (!canTransition(doc.status, "submitted")) {
        return c.json({ error: `Cannot submit from ${doc.status}` }, 400);
      }
      const next = {
        ...doc,
        status: "submitted" as const,
        submittedBy: actorId(c),
        submittedAt: nowIso(),
        updatedAt: nowIso(),
      };
      await kv.set(`expense_doc:${id}`, stampOrg(next, c));
      await writeAudit(c, {
        entityType: "document",
        entityId: id,
        action: "submit",
        actorId: actorId(c),
      });
      return c.json({ success: true, data: next });
    },
  );

  app.post(
    `${PREFIX}/documents/:id/approve`,
    requireAuth(),
    requirePermission("expenses.approve"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const id = c.req.param("id");
      const body = await c.req.json().catch(() => ({}));
      const raw = await kv.get(`expense_doc:${id}`);
      if (!raw) return c.json({ error: "Not found" }, 404);
      const doc = orgRow<ExpenseDocument>(raw, c);
      if (!doc) return c.json({ error: "Not found" }, 404);
      try {
        const next = await transitionDocument(c, doc, "approved", {});
        return c.json({ success: true, data: next });
      } catch (e: any) {
        return c.json({ error: e.message }, 400);
      }
    },
  );

  app.post(
    `${PREFIX}/documents/:id/reject`,
    requireAuth(),
    requirePermission("expenses.approve"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const id = c.req.param("id");
      const body = await c.req.json();
      if (!String(body.reason || "").trim()) return c.json({ error: "Reason required" }, 400);
      const raw = await kv.get(`expense_doc:${id}`);
      if (!raw) return c.json({ error: "Not found" }, 404);
      const doc = filterByOrg([raw], c)[0] as ExpenseDocument;
      try {
        const next = await transitionDocument(c, doc, "rejected", { reason: body.reason });
        return c.json({ success: true, data: next });
      } catch (e: any) {
        return c.json({ error: e.message }, 400);
      }
    },
  );

  app.post(
    `${PREFIX}/documents/:id/payments`,
    requireAuth(),
    requirePermission("expenses.pay"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const id = c.req.param("id");
      const body = await c.req.json();
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) return c.json({ error: "Invalid amount" }, 400);
      const raw = await kv.get(`expense_doc:${id}`);
      const doc = orgRow<ExpenseDocument>(raw, c);
      if (!doc) return c.json({ error: "Not found" }, 404);
      if (!["posted", "partially_paid", "approved"].includes(doc.status)) {
        return c.json({ error: `Cannot pay document in status ${doc.status}` }, 400);
      }
      const existing = (filterByOrg(await kv.getByPrefixForOrg("expense_payment:", getOrgId(c)), c) as ExpensePayment[])
        .filter((p) => p.documentId === id);
      const idempotencyKey = String(body.idempotencyKey || "").trim();
      if (idempotencyKey) {
        const replay = existing.find((p) => p.idempotencyKey === idempotencyKey);
        if (replay) return c.json({ success: true, idempotent: true, data: doc, payment: replay });
      }
      const alreadyPaid = existing.reduce((s, p) => s + Number(p.amount || 0), 0);
      if (amount > doc.netAmount - alreadyPaid + 0.01) {
        return c.json({ error: "Payment is more than the balance" }, 400);
      }
      try {
        await statementRpc("post_expense_bill", {
          p_org: getOrgId(c) || "",
          p_bill_id: id,
          p_coverage_id: null,
          p_bill_date: doc.incurredDate,
          p_amount: Number(doc.netAmount) || 0,
          p_self_approved: Boolean(doc.selfApproved),
        });
        await statementRpc("record_expense_payment", {
          p_org: getOrgId(c) || "",
          p_payment_id: crypto.randomUUID(),
          p_bill_id: id,
          p_amount: amount,
          p_payment_date: body.paymentDate || ymd(),
          p_idempotency_key: idempotencyKey || `pay:${id}:${amount}:${body.paymentDate || ymd()}`,
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Payment failed";
        return c.json({ error: message }, 400);
      }
      const payment: ExpensePayment = {
        id: crypto.randomUUID(),
        documentId: id,
        idempotencyKey: idempotencyKey || undefined,
        amount,
        currency: doc.currency || "JMD",
        paymentDate: body.paymentDate || ymd(),
        paymentMethod: body.paymentMethod || "bank",
        reference: body.reference,
        notes: body.notes,
        createdBy: actorId(c),
        createdAt: nowIso(),
      };
      await kv.set(`expense_payment:${payment.id}`, stampOrg(payment, c));
      const journal = buildPaymentJournal(payment, getOrgId(c) || "");
      await kv.set(
        `expense_journal:${journal.id}`,
        stampOrg(journal as unknown as Record<string, unknown>, c),
      );
      const prior = (filterByOrg(await kv.getByPrefixForOrg("expense_payment:", getOrgId(c)), c) as ExpensePayment[])
        .filter((p) => p.documentId === id)
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const status = prior + 1e-9 >= doc.netAmount ? "paid" : "partially_paid";
      const next = { ...doc, status, updatedAt: nowIso() };
      await kv.set(`expense_doc:${id}`, stampOrg(next as unknown as Record<string, unknown>, c));
      await writeAudit(c, {
        entityType: "payment",
        entityId: payment.id,
        action: "record_payment",
        actorId: actorId(c),
        after: payment as unknown as Record<string, unknown>,
      });
      return c.json({ success: true, data: next, payment, journal });
    },
  );

  app.post(
    `${PREFIX}/documents/:id/void`,
    requireAuth(),
    requirePermission("expenses.approve"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const body = await c.req.json();
      if (!String(body.reason || "").trim()) return c.json({ error: "Reason required" }, 400);
      const raw = await kv.get(`expense_doc:${c.req.param("id")}`);
      if (!raw) return c.json({ error: "Not found" }, 404);
      const doc = orgRow<ExpenseDocument>(raw, c);
      if (!doc) return c.json({ error: "Not found" }, 404);
      try {
        const next = await transitionDocument(c, doc, "voided", { reason: body.reason });
        return c.json({ success: true, data: next });
      } catch (e: any) {
        return c.json({ error: e.message }, 400);
      }
    },
  );

  // ── Rules ──────────────────────────────────────────────────────────────
  app.get(`${PREFIX}/rules`, requireAuth(), requirePermission("expenses.view"), async (c: Context) => {
    const rules = filterByOrg(await kv.getByPrefixForOrg("expense_rule_group:", getOrgId(c)), c) as ExpenseRuleGroup[];
    const assignments = filterByOrg(
      await kv.getByPrefixForOrg("expense_rule_assignment:", getOrgId(c)),
      c,
    ) as ExpenseRuleAssignment[];
    const enriched = rules.map((r) => {
      const mine = assignments.filter((a) => a.ruleGroupId === r.id);
      const first = mine.find((a) => a.isActive) || mine[0];
      return {
        ...r,
        assignmentCount: mine.filter((a) => a.isActive).length,
        // Renewals: which car(s), and what the first car actually paid and is covered for.
        vehicleIds: [...new Set(mine.map((a) => a.vehicleId))],
        amountPaid: first ? (first.amountOverride ?? r.amount) : r.amount,
        coverFrom: (first?.startDateOverride || r.startDate || "").slice(0, 10) || null,
        coverTo: (first?.endDateOverride || r.endDate || "").slice(0, 10) || null,
      };
    });
    return c.json({ items: enriched });
  });

  app.get(`${PREFIX}/rules/:id`, requireAuth(), requirePermission("expenses.view"), async (c: Context) => {
    const id = c.req.param("id");
    const raw = await kv.get(`expense_rule_group:${id}`);
    if (!raw) return c.json({ error: "Not found" }, 404);
    const group = filterByOrg([raw], c)[0] as ExpenseRuleGroup;
    if (!group) return c.json({ error: "Not found" }, 404);
    const assignments = (
      filterByOrg(await kv.getByPrefixForOrg("expense_rule_assignment:", getOrgId(c)), c) as ExpenseRuleAssignment[]
    ).filter((a) => a.ruleGroupId === id);
    return c.json({ group, assignments });
  });

  app.post(
    `${PREFIX}/rules/:id/renew`,
    requireAuth(),
    requirePermission("expenses.manage_rules"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const id = c.req.param("id");
      const raw = await kv.get(`expense_rule_group:${id}`);
      const group = orgRow<ExpenseRuleGroup>(raw, c);
      if (!group) return c.json({ error: "Not found" }, 404);
      const body = await c.req.json().catch(() => ({}));
      const amount = Number(body.amount ?? group.amount);
      if (!Number.isFinite(amount) || amount <= 0) return c.json({ error: "Invalid amount" }, 400);
      const fallbackEnd = group.endDate || new Date().toISOString().slice(0, 10);
      const suggested = renewalCoverage(fallbackEnd, group.frequency || "annually");
      const startDate = String(body.startDate || suggested.startDate).slice(0, 10);
      const endDate = String(body.endDate || suggested.endDate).slice(0, 10);
      if (endDate < startDate) return c.json({ error: "It must expire after it starts." }, 400);
      if (group.status !== "ended") {
        await kv.set(
          `expense_rule_group:${group.id}`,
          stampOrg({ ...group, status: "ended", autoRenew: false, updatedAt: nowIso() }, c),
        );
      }
      const groupId = crypto.randomUUID();
      const nextGroup: ExpenseRuleGroup = {
        ...group,
        id: groupId,
        amount,
        startDate,
        endDate,
        status: "active",
        // A renewal is one payment that covers startDate..endDate (the cost is spread over it).
        frequency: "one_time",
        autoRenew: false,
        notRenewing: false,
        version: 1,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        vendorName: body.vendorName !== undefined ? String(body.vendorName || "").trim() || undefined : group.vendorName,
        paymentMethod: body.paymentMethod !== undefined ? String(body.paymentMethod || "") || undefined : group.paymentMethod,
        description: body.description !== undefined ? String(body.description || "").trim() || undefined : group.description,
      };
      (nextGroup as ExpenseRuleGroup & { renewedFrom?: string }).renewedFrom = group.id;
      await kv.set(`expense_rule_group:${groupId}`, stampOrg(nextGroup, c));
      const groupAssignments = (
        filterByOrg(await kv.getByPrefixForOrg("expense_rule_assignment:", getOrgId(c)), c) as ExpenseRuleAssignment[]
      ).filter((a) => a.ruleGroupId === id);
      // An entry that already ended has no active cars: renew it for the cars it had (one each).
      const activeOnes = groupAssignments.filter((a) => a.isActive);
      const oldAssignments = activeOnes.length
        ? activeOnes
        : [...new Map(groupAssignments.map((a) => [a.vehicleId, { ...a, isActive: true }])).values()];
      const assignments: ExpenseRuleAssignment[] = [];
      for (const old of oldAssignments) {
        const assignmentId = crypto.randomUUID();
        const assignment: ExpenseRuleAssignment = {
          ...old,
          id: assignmentId,
          ruleGroupId: groupId,
          fixedExpenseConfigId: assignmentId,
          startDateOverride: startDate,
          endDateOverride: endDate,
          amountOverride: amount,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        await kv.set(`expense_rule_assignment:${assignmentId}`, stampOrg(assignment, c));
        try {
          await projectFixedExpenseFromAssignment(c, nextGroup, assignment);
        } catch (e) {
          if (e instanceof Error && e.message === "This week is closed.") {
            return c.json({ error: e.message }, 400);
          }
          throw e;
        }
        assignments.push(assignment);
      }
      await writeAudit(c, {
        entityType: "rule_group",
        entityId: groupId,
        action: "renew",
        actorId: actorId(c),
        after: { from: group.id, startDate, endDate, amount } as unknown as Record<string, unknown>,
      });
      return c.json({ success: true, group: nextGroup, assignments });
    },
  );

  app.post(
    `${PREFIX}/rules/:id/reverse-occurrence`,
    requireAuth(),
    requirePermission("expenses.manage_rules"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const body = await c.req.json().catch(() => ({}));
      const occurrenceYmd = String(body.occurrenceYmd || "").slice(0, 10);
      const amount = Number(body.amount);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(occurrenceYmd) || !Number.isFinite(amount) || amount <= 0) {
        return c.json({ error: "occurrenceYmd and amount are required" }, 400);
      }
      const id = c.req.param("id");
      const raw = await kv.get(`expense_rule_group:${id}`);
      const group = orgRow<ExpenseRuleGroup>(raw, c);
      if (!group) return c.json({ error: "Not found" }, 404);
      const orgId = getOrgId(c);
      const result = await appendCanonicalLedgerEvents(
        [
          {
            idempotencyKey: `fixed_expense_reversal:${id}|${occurrenceYmd}`,
            date: occurrenceYmd,
            driverId: "fleet",
            eventType: "fixed_expense",
            direction: "inflow",
            netAmount: amount,
            grossAmount: amount,
            currency: group.currency || "JMD",
            sourceType: "financial_event",
            sourceId: id,
            category: String(group.category || "Other"),
            description: `Reversal — ${group.name}`,
            metadata: { reversal: true, ruleGroupId: id, occurrenceYmd },
            ...(orgId ? { organizationId: orgId } : {}),
          },
        ],
        c,
      );
      return c.json({ success: true, result });
    },
  );

  app.post(
    `${PREFIX}/rules/preview`,
    requireAuth(),
    requirePermission("expenses.manage_rules"),
    async (c: Context) => {
      const body = await c.req.json();
      const vehicleIds: string[] = Array.isArray(body.vehicleIds) ? body.vehicleIds : [];
      const amount = Number(body.amount || 0);
      const frequency = String(body.frequency || "monthly");
      const overrides = Array.isArray(body.overrides) ? body.overrides : [];
      const preview: ExpenseBulkPreview = {
        includedVehicleIds: vehicleIds,
        excludedVehicleIds: body.excludedVehicleIds || [],
        projectedAnnualTotal: vehicleIds.reduce((s: number, vid: string) => {
          const o = overrides.find(
            (x: { vehicleId: string; amount?: number; validityYears?: number }) =>
              x.vehicleId === vid,
          );
          const amt = Number(o?.amount ?? amount);
          const years = o?.validityYears != null ? Number(o.validityYears) : undefined;
          return s + annualize(amt, frequency, years);
        }, 0),
        estimatedOccurrenceCount: vehicleIds.reduce((s: number, vid: string) => {
          const o = overrides.find(
            (x: { vehicleId: string; validityYears?: number }) => x.vehicleId === vid,
          );
          const years = Math.max(1, Number(o?.validityYears) || 1);
          if (frequency === "monthly") return s + 12;
          if (frequency === "weekly") return s + 52;
          // Multi-year fitness: one occurrence per validity cycle in a year horizon ≈ 1/years
          return s + 1 / years;
        }, 0),
        overrides,
      };
      return c.json(preview);
    },
  );

  app.post(
    `${PREFIX}/rules`,
    requireAuth(),
    requirePermission("expenses.manage_rules"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const body = await c.req.json();
      const vehicleIds: string[] = Array.isArray(body.vehicleIds) ? body.vehicleIds : [];
      if (!vehicleIds.length) return c.json({ error: "Select at least one vehicle" }, 400);
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) return c.json({ error: "Invalid amount" }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || ""))) {
        return c.json({ error: "startDate required" }, 400);
      }
      const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if (!timePattern.test(String(body.startTime || ""))) {
        return c.json({ error: "Valid startTime required" }, 400);
      }
      if (!timePattern.test(String(body.endTime || ""))) {
        return c.json({ error: "Valid endTime required" }, 400);
      }
      if (
        body.endDate &&
        (String(body.endDate) < String(body.startDate) ||
          (String(body.endDate) === String(body.startDate) &&
            String(body.endTime) <= String(body.startTime)))
      ) {
        return c.json({ error: "Coverage end must follow coverage start" }, 400);
      }
      const groupId = body.id || crypto.randomUUID();
      const group: ExpenseRuleGroup = {
        id: groupId,
        name: String(body.name || "").trim() || "Recurring expense",
        category: body.category || "Other",
        permitType: body.permitType,
        vendorId: body.vendorId,
        vendorName: body.vendorName,
        amount,
        currency: body.currency || "JMD",
        frequency: body.frequency || "monthly",
        startDate: body.startDate,
        startTime: body.startTime,
        endDate: body.endDate,
        endTime: body.endTime,
        timeZone: String(body.timeZone || "UTC"),
        autoRenew: body.autoRenew !== false,
        description: body.description,
        paymentMethod: body.paymentMethod ? String(body.paymentMethod) : undefined,
        status: "active",
        assetId: body.assetId,
        accountCode: body.accountCode,
        requiresApproval: Boolean(body.requiresApproval),
        version: 1,
        createdBy: actorId(c),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      await kv.set(`expense_rule_group:${groupId}`, stampOrg(group, c));
      type RuleOverride = {
        vehicleId: string;
        amount?: number;
        validityYears?: 1 | 3 | 5;
        startDateOverride?: string;
        startTimeOverride?: string;
        endDateOverride?: string;
        endTimeOverride?: string;
      };
      const overrides: RuleOverride[] = Array.isArray(body.overrides) ? body.overrides : [];
      const assignments: ExpenseRuleAssignment[] = [];
      for (const vehicleId of vehicleIds) {
        const assignmentId = crypto.randomUUID();
        const o = overrides.find((x) => x.vehicleId === vehicleId);
        const assignment: ExpenseRuleAssignment = {
          id: assignmentId,
          ruleGroupId: groupId,
          vehicleId,
          fixedExpenseConfigId: assignmentId,
          amountOverride: o?.amount,
          validityYears: o?.validityYears,
          startDateOverride: o?.startDateOverride,
          startTimeOverride: o?.startTimeOverride,
          endDateOverride: o?.endDateOverride,
          endTimeOverride: o?.endTimeOverride,
          isActive: true,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        await kv.set(`expense_rule_assignment:${assignmentId}`, stampOrg(assignment, c));
        try {
          await projectFixedExpenseFromAssignment(c, group, assignment);
        } catch (e) {
          if (e instanceof Error && e.message === "This week is closed.") {
            return c.json({ error: e.message }, 400);
          }
          throw e;
        }
        assignments.push(assignment);
      }
      await writeAudit(c, {
        entityType: "rule_group",
        entityId: groupId,
        action: "create_bulk",
        actorId: actorId(c),
        after: { group, assignmentCount: assignments.length } as unknown as Record<string, unknown>,
      });
      return c.json({ success: true, group, assignments });
    },
  );

  app.post(
    `${PREFIX}/rules/:id/bulk`,
    requireAuth(),
    requirePermission("expenses.manage_rules"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const id = c.req.param("id");
      const body = await c.req.json();
      const raw = await kv.get(`expense_rule_group:${id}`);
      if (!raw) return c.json({ error: "Not found" }, 404);
      const group = filterByOrg([raw], c)[0] as ExpenseRuleGroup;
      const action = String(body.action || "");
      let next = { ...group, updatedAt: nowIso(), version: group.version + 1 };
      if (action === "not_renewing") {
        // Renewals: "Not renewing" only moves the entry into history. What was paid and the
        // days it covered stay exactly as they are, so nothing in the ledger changes.
        next.notRenewing = body.notRenewing !== false;
        await kv.set(`expense_rule_group:${id}`, stampOrg(next, c));
        return c.json({ success: true, group: next });
      }
      if (action === "pause") next.status = "paused";
      else if (action === "resume") next.status = "active";
      else if (action === "end") {
        next.status = "ended";
        next.endDate = body.endDate || ymd();
      } else if (action === "update") {
        if (body.name != null) next.name = String(body.name).trim() || next.name;
        if (body.category) next.category = body.category;
        if (body.permitType !== undefined) next.permitType = body.permitType || undefined;
        if (body.vendorId !== undefined) next.vendorId = body.vendorId || undefined;
        if (body.vendorName !== undefined) next.vendorName = body.vendorName || undefined;
        if (body.amount != null && Number.isFinite(Number(body.amount))) {
          next.amount = Number(body.amount);
        }
        if (body.frequency) next.frequency = body.frequency;
        if (body.description !== undefined) next.description = body.description || undefined;
        if (body.paymentMethod !== undefined) next.paymentMethod = body.paymentMethod ? String(body.paymentMethod) : undefined;
        if (body.autoRenew !== undefined) next.autoRenew = Boolean(body.autoRenew);
        if (body.startDate) next.startDate = body.startDate;
        if (body.startTime) next.startTime = body.startTime;
        if (body.endDate !== undefined) next.endDate = body.endDate || undefined;
        if (body.endTime) next.endTime = body.endTime;
      } else {
        return c.json({ error: "Unknown bulk action" }, 400);
      }
      const assignments = (
        filterByOrg(await kv.getByPrefixForOrg("expense_rule_assignment:", getOrgId(c)), c) as ExpenseRuleAssignment[]
      ).filter((a) => a.ruleGroupId === id);
      // Renewals: an edit sets the car's own amount and cover dates. When the amount or the start
      // date changes, the payment already posted is taken out and posted again with the new values.
      const renewalEdit = action === "update" && body.renewal === true;
      const repost = new Map<string, string>();
      if (renewalEdit) {
        // Company costs are not tied to closed driver weeks, so a renewal can be corrected
        // at any time (CLOSE-04). The old payment is taken out and posted again.
        for (const a of assignments) {
          const oldStart = String(a.startDateOverride || group.startDate || "").slice(0, 10);
          const oldAmount = Number(a.amountOverride ?? group.amount);
          const newStart = String(next.startDate || "").slice(0, 10);
          if (oldStart === newStart && Math.abs(oldAmount - Number(next.amount)) < 0.005) continue;
          const from = [oldStart, newStart].filter(Boolean).sort()[0];
          repost.set(a.id, from);
        }
      }
      await kv.set(`expense_rule_group:${id}`, stampOrg(next, c));
      for (const a of assignments) {
        const updatedA = {
          ...a,
          isActive: next.status === "active",
          endDateOverride: action === "end" ? next.endDate : a.endDateOverride,
          ...(renewalEdit ? { amountOverride: undefined, startDateOverride: undefined, endDateOverride: undefined } : {}),
          updatedAt: nowIso(),
        };
        const repostFrom = repost.get(a.id);
        if (repostFrom) {
          await deleteCanonicalLedgerBySourceFromDate("financial_event", [a.fixedExpenseConfigId], repostFrom);
        }
        await kv.set(`expense_rule_assignment:${a.id}`, stampOrg(updatedA, c));
        if (renewalEdit && next.status === "ended") {
          // An entry in history was paid and covered its days: keep that payment. Write the edited
          // bill and post the payment again if it was taken out above (nothing after its end date).
          try {
            await projectFixedExpenseFromAssignment(c, { ...next, status: "active" }, { ...updatedA, isActive: true });
            const key = `fixed_expense:${a.vehicleId}:${a.fixedExpenseConfigId}`;
            const written = await kv.get(key);
            if (written) await kv.set(key, stampOrg({ ...written, isActive: false, updatedAt: nowIso() }, c));
          } catch (e) {
            if (e instanceof Error && e.message === "This week is closed.") {
              return c.json({ error: e.message }, 400);
            }
            throw e;
          }
        } else if (next.status === "ended" || next.status === "paused") {
          const tomorrow = new Date();
          tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
          await deleteCanonicalLedgerBySourceFromDate(
            "financial_event",
            [a.fixedExpenseConfigId],
            tomorrow.toISOString().slice(0, 10),
          );
          const key = `fixed_expense:${a.vehicleId}:${a.fixedExpenseConfigId}`;
          const existing = await kv.get(key);
          if (existing) {
            await kv.set(key, stampOrg({ ...existing, isActive: false, updatedAt: nowIso() }, c));
          }
        } else {
          try {
            await projectFixedExpenseFromAssignment(c, next, updatedA);
          } catch (e) {
            if (e instanceof Error && e.message === "This week is closed.") {
              return c.json({ error: e.message }, 400);
            }
            throw e;
          }
        }
      }
      await writeAudit(c, {
        entityType: "rule_group",
        entityId: id,
        action: `bulk:${action}`,
        actorId: actorId(c),
        after: next as unknown as Record<string, unknown>,
      });
      return c.json({ success: true, group: next, affected: assignments.length });
    },
  );

  // ── Categories (platform catalog + built-ins) ──────────────────────────
  app.get(`${PREFIX}/categories`, requireAuth(), requirePermission("expenses.view"), async (c: Context) => {
    const items = await mergeCategoryCatalog();
    return c.json({ items });
  });

  // Fleet can no longer create org-private categories — use Super Admin Accounting.
  app.post(
    `${PREFIX}/categories`,
    requireAuth(),
    requirePermission("expenses.manage_vendors"),
    async (c: Context) => {
      return c.json(
        {
          error:
            "Expense categories are managed in Super Admin (Accounting). Contact Roam to add a category.",
          code: "PLATFORM_CATALOG_ONLY",
        },
        403,
      );
    },
  );

  app.put(
    `${PREFIX}/categories/:id`,
    requireAuth(),
    requirePermission("expenses.manage_vendors"),
    async (c: Context) => {
      return c.json(
        {
          error:
            "Expense categories are managed in Super Admin (Accounting). Contact Roam to edit a category.",
          code: "PLATFORM_CATALOG_ONLY",
        },
        403,
      );
    },
  );

  // There is no vendor list: people type the vendor name on each expense.

  // ── Migration ──────────────────────────────────────────────────────────
  app.post(
    `${PREFIX}/migrate/dry-run`,
    requireAuth(),
    requirePermission("data.backfill"),
    async (c: Context) => {
      const configs = filterByOrg(await kv.getByPrefixForOrg("fixed_expense:", getOrgId(c)), c) as FixedExpenseConfig[];
      const already = configs.filter((x) => x.ruleGroupId || x.managedByExpenseHub);
      const pending = configs.filter((x) => !x.ruleGroupId && !x.managedByExpenseHub);
      const byName = new Map<string, FixedExpenseConfig[]>();
      for (const cfg of pending) {
        const key = `${cfg.name}|${cfg.category}|${cfg.frequency}|${cfg.amount}|${cfg.vendor || ""}`;
        const list = byName.get(key) || [];
        list.push(cfg);
        byName.set(key, list);
      }
      return c.json({
        dryRun: true,
        totalConfigs: configs.length,
        alreadyMigrated: already.length,
        pendingConfigs: pending.length,
        proposedRuleGroups: byName.size,
        sampleGroups: Array.from(byName.entries()).slice(0, 20).map(([k, rows]) => ({
          key: k,
          vehicleCount: rows.length,
          annualProjection: rows.reduce(
            (s, r) => s + annualize(Number(r.amount || 0), String(r.frequency)),
            0,
          ),
        })),
      });
    },
  );

  app.post(
    `${PREFIX}/migrate/apply`,
    requireAuth(),
    requirePermission("data.backfill"),
    async (c: Context) => {
      const blocked = await requireHubWrites(c);
      if (blocked) return blocked;
      const body = await c.req.json().catch(() => ({}));
      if (!body.confirm) return c.json({ error: "Pass confirm:true after dry-run review" }, 400);
      const configs = filterByOrg(await kv.getByPrefixForOrg("fixed_expense:", getOrgId(c)), c) as FixedExpenseConfig[];
      const pending = configs.filter((x) => !x.ruleGroupId && !x.managedByExpenseHub && x.id);
      const byName = new Map<string, FixedExpenseConfig[]>();
      for (const cfg of pending) {
        const key = `${cfg.name}|${cfg.category}|${cfg.frequency}|${cfg.amount}|${cfg.vendor || ""}`;
        const list = byName.get(key) || [];
        list.push(cfg);
        byName.set(key, list);
      }
      let groupsCreated = 0;
      let assignmentsCreated = 0;
      for (const [, rows] of byName) {
        const seed = rows[0];
        const groupId = crypto.randomUUID();
        const group: ExpenseRuleGroup = {
          id: groupId,
          name: seed.name,
          category: seed.category as ExpenseRuleGroup["category"],
          vendorName: seed.vendor,
          amount: Number(seed.amount),
          currency: seed.currency || "JMD",
          frequency: (String(seed.frequency).toLowerCase().replace("yearly", "annually").replace("one-time", "one_time") ||
            "monthly") as ExpenseRuleGroup["frequency"],
          startDate: seed.startDate,
          endDate: seed.endDate,
          autoRenew: seed.autoRenew,
          description: seed.description || seed.notes,
          status: seed.isActive === false ? "paused" : "active",
          version: 1,
          createdBy: actorId(c),
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        await kv.set(`expense_rule_group:${groupId}`, stampOrg(group, c));
        groupsCreated += 1;
        for (const cfg of rows) {
          const assignmentId = String(cfg.id);
          const assignment: ExpenseRuleAssignment = {
            id: assignmentId,
            ruleGroupId: groupId,
            vehicleId: cfg.vehicleId,
            fixedExpenseConfigId: assignmentId,
            isActive: cfg.isActive !== false,
            createdAt: cfg.createdAt || nowIso(),
            updatedAt: nowIso(),
          };
          await kv.set(`expense_rule_assignment:${assignmentId}`, stampOrg(assignment, c));
          const patched = {
            ...cfg,
            ruleGroupId: groupId,
            assignmentId,
            managedByExpenseHub: true,
            updatedAt: nowIso(),
          };
          await kv.set(`fixed_expense:${cfg.vehicleId}:${cfg.id}`, stampOrg(patched, c));
          assignmentsCreated += 1;
        }
      }
      // Legacy paid transactions → adapter documents (no re-post)
      const txs = filterByOrg(await kv.getByPrefixForOrg("transaction:", getOrgId(c)), c) as Record<string, unknown>[];
      let legacyDocs = 0;
      for (const tx of txs) {
        const id = String(tx.id || "");
        if (!id) continue;
        const existing = await kv.get(`expense_doc:legacy_${id}`);
        if (existing) continue;
        const status = String(tx.status || "").toLowerCase();
        if (status && status !== "posted" && status !== "approved" && status !== "paid") continue;
        const amount = Math.abs(Number(tx.amount || 0));
        if (!(amount > 0)) continue;
        const category = String(tx.category || "");
        if (/fuel|toll|wallet|trip/i.test(category)) continue;
        const doc: ExpenseDocument = {
          id: `legacy_${id}`,
          status: "paid",
          category,
          description: String(tx.description || category || "Legacy paid expense"),
          incurredDate: String(tx.date || tx.createdAt || "").slice(0, 10) || ymd(),
          currency: String(tx.currency || "JMD"),
          grossAmount: amount,
          taxAmount: 0,
          netAmount: amount,
          allocations: tx.vehicleId
            ? [{ vehicleId: String(tx.vehicleId), amount }]
            : [],
          legacyTransactionId: id,
          version: 1,
          createdAt: nowIso(),
          updatedAt: nowIso(),
          notes: "Legacy paid expense (adapter; not re-posted)",
        };
        await kv.set(`expense_doc:${doc.id}`, stampOrg(doc, c));
        legacyDocs += 1;
      }
      await writeAudit(c, {
        entityType: "rule_group",
        entityId: "migration",
        action: "migrate_apply",
        actorId: actorId(c),
        after: { groupsCreated, assignmentsCreated, legacyDocs },
      });
      return c.json({ success: true, groupsCreated, assignmentsCreated, legacyDocs });
    },
  );

  app.post(
    `${PREFIX}/migrate/shadow-compare`,
    requireAuth(),
    requirePermission("data.backfill"),
    async (c: Context) => {
      const configs = filterByOrg(await kv.getByPrefixForOrg("fixed_expense:", getOrgId(c)), c) as FixedExpenseConfig[];
      const rules = filterByOrg(await kv.getByPrefixForOrg("expense_rule_group:", getOrgId(c)), c) as ExpenseRuleGroup[];
      const assignments = filterByOrg(
        await kv.getByPrefixForOrg("expense_rule_assignment:", getOrgId(c)),
        c,
      ) as ExpenseRuleAssignment[];
      const legacyAnnual = configs.reduce(
        (s, r) => s + annualize(Number(r.amount || 0), String(r.frequency || "monthly")),
        0,
      );
      const hubAnnual = assignments
        .filter((a) => a.isActive)
        .reduce((s, a) => {
          const g = rules.find((r) => r.id === a.ruleGroupId);
          if (!g) return s;
          return s + annualize(a.amountOverride ?? g.amount, g.frequency);
        }, 0);
      return c.json({
        legacyRuleCount: configs.length,
        hubRuleGroupCount: rules.length,
        hubAssignmentCount: assignments.length,
        legacyAnnualProjection: Math.round(legacyAnnual * 100) / 100,
        hubAnnualProjection: Math.round(hubAnnual * 100) / 100,
        annualDelta: Math.round((hubAnnual - legacyAnnual) * 100) / 100,
        match: Math.abs(hubAnnual - legacyAnnual) < 0.02 || assignments.length === 0,
      });
    },
  );

}
