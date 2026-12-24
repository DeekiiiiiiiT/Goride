/**
 * Roam's own gas-card account with a provider (JAA today) and each fleet's prepaid fuel balance.
 *
 * - jaa_statement_month:<companyCode>:<YYYY-MM>  — one JAA month (Details totals, per card, Summary balance)
 * - jaa_card_fee:<receipt>                       — a JAA card fee Roam paid (never a fleet fuel entry)
 * - fleet_fuel_topup:<id>                        — money a fleet prepaid Roam for fuel (reversed, never deleted)
 *
 * Pure helpers only (no KV) so they can be tested.
 */

export type Rec = Record<string, unknown>;

export type StatementCard = {
  cardCode: string;
  reg: string;
  organizationId: string | null;
  fuelAmount: number;
  litres: number;
  fills: number;
  jaaFee: number;
  fuelBudget: number | null;
};

export type StatementMonth = {
  id: string;
  companyCode: string;
  month: string; // YYYY-MM
  invoiceNo: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  details: {
    fileName: string;
    uploadedAt: string;
    fuelTotal: number;
    feesTotal: number;
    paymentsTotal: number;
    netCharge: number | null;
    litres: number | null;
    cards: StatementCard[];
  } | null;
  summary: {
    fileName: string;
    uploadedAt: string;
    previousBalance: number | null;
    vendorCharges: number | null;
    fees: number | null;
    gct: number | null;
    appliedInterest: number | null;
    totalCharges: number | null;
    payments: number | null;
    closingBalance: number | null;
    feeBreakdown: Record<string, number>;
  } | null;
  updatedAt: string;
};

export type FleetTopup = {
  id: string;
  organizationId: string;
  date: string;
  amount: number;
  method: string;
  reference: string;
  note: string;
  recordedBy: string;
  recordedAt: string;
  reversed: { reason: string; by: string; at: string } | null;
};

export const DEFAULT_CARD_FEE_TO_FLEET = 500;

const r2 = (n: number) => Math.round(n * 100) / 100;

function n(v: unknown): number | null {
  if (v == null || v === "") return null;
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : null;
}

function s(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function isYmd(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v);
}

export function companyCodeOf(v: unknown): string {
  return String(v ?? "").replace(/\D/g, "");
}

export function statementMonthKey(companyCode: string, month: string): string {
  return `jaa_statement_month:${companyCode}:${month}`;
}

/** The month a statement belongs to: its period start (YYYY-MM). */
export function monthOfPeriod(periodStart: unknown, periodEnd: unknown): string | null {
  const p = s(periodStart) || s(periodEnd);
  return /^\d{4}-\d{2}/.test(p) ? p.slice(0, 7) : null;
}

function cleanCards(raw: unknown): StatementCard[] {
  if (!Array.isArray(raw)) return [];
  const out: StatementCard[] = [];
  for (const c of raw.slice(0, 500)) {
    if (!c || typeof c !== "object") continue;
    const r = c as Rec;
    const cardCode = s(r.cardCode, 40).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (!cardCode) continue;
    out.push({
      cardCode,
      reg: s(r.reg, 20).toUpperCase(),
      organizationId: s(r.organizationId, 80) || null,
      fuelAmount: r2(n(r.fuelAmount) ?? 0),
      litres: Number((n(r.litres) ?? 0).toFixed(3)),
      fills: Math.max(0, Math.round(n(r.fills) ?? 0)),
      jaaFee: r2(n(r.jaaFee) ?? 0),
      fuelBudget: n(r.fuelBudget),
    });
  }
  return out;
}

/**
 * Merge an upload into the month: a Details upload replaces details, a Summary upload replaces summary.
 * Returns an error string when the body can't be used.
 */
export function mergeStatementMonth(
  existing: StatementMonth | null,
  body: Rec,
  nowIso: string,
): StatementMonth | { error: string } {
  const companyCode = companyCodeOf(body.companyCode);
  if (!companyCode) return { error: "companyCode is required" };
  const month = monthOfPeriod(body.periodStart, body.periodEnd);
  if (!month) return { error: "periodStart (YYYY-MM-DD) is required" };
  const invoiceNo = s(body.invoiceNo, 40) || null;
  if (existing?.invoiceNo && invoiceNo && existing.invoiceNo !== invoiceNo) {
    return { error: `This month already has JAA invoice ${existing.invoiceNo}; this file is invoice ${invoiceNo}.` };
  }

  const next: StatementMonth = existing
    ? { ...existing }
    : {
      id: `${companyCode}:${month}`,
      companyCode,
      month,
      invoiceNo: null,
      periodStart: null,
      periodEnd: null,
      details: null,
      summary: null,
      updatedAt: nowIso,
    };
  next.invoiceNo = invoiceNo || next.invoiceNo;
  next.periodStart = s(body.periodStart, 10) || next.periodStart;
  next.periodEnd = s(body.periodEnd, 10) || next.periodEnd;
  next.updatedAt = nowIso;

  const d = body.details as Rec | undefined;
  if (d && typeof d === "object") {
    next.details = {
      fileName: s(d.fileName, 200) || "StatementDetails.xls",
      uploadedAt: nowIso,
      fuelTotal: r2(n(d.fuelTotal) ?? 0),
      feesTotal: r2(n(d.feesTotal) ?? 0),
      paymentsTotal: r2(Math.abs(n(d.paymentsTotal) ?? 0)),
      netCharge: n(d.netCharge),
      litres: n(d.litres),
      cards: cleanCards(d.cards),
    };
  }
  const sm = body.summary as Rec | undefined;
  if (sm && typeof sm === "object") {
    const fb: Record<string, number> = {};
    if (sm.feeBreakdown && typeof sm.feeBreakdown === "object") {
      for (const [k, v] of Object.entries(sm.feeBreakdown as Rec).slice(0, 20)) {
        const x = n(v);
        if (x != null) fb[s(k, 40)] = r2(x);
      }
    }
    next.summary = {
      fileName: s(sm.fileName, 200) || "StatementSummary.xls",
      uploadedAt: nowIso,
      previousBalance: n(sm.previousBalance),
      vendorCharges: n(sm.vendorCharges),
      fees: n(sm.fees),
      gct: n(sm.gct),
      appliedInterest: n(sm.appliedInterest),
      totalCharges: n(sm.totalCharges),
      payments: n(sm.payments),
      closingBalance: n(sm.closingBalance),
      feeBreakdown: fb,
    };
  }
  if (!next.details && !next.summary) return { error: "Send details or summary" };
  return next;
}

/** True when Details and Summary tell the same story (fuel and fees+GCT within a cent). */
export function statementMonthAgrees(m: StatementMonth): boolean | null {
  if (!m.details || !m.summary) return null;
  const fuelOk = m.summary.vendorCharges == null || Math.abs(m.summary.vendorCharges - m.details.fuelTotal) < 0.01;
  const feeSum = (m.summary.fees ?? 0) + (m.summary.gct ?? 0);
  const feesOk = m.summary.fees == null || Math.abs(feeSum - m.details.feesTotal) < 0.01;
  return fuelOk && feesOk;
}

export function parseTopupBody(
  body: Rec,
  user: { id: string; name: string },
  nowIso: string,
): FleetTopup | { error: string } {
  const organizationId = s(body.organizationId, 80);
  if (!organizationId) return { error: "Pick the fleet" };
  const date = s(body.date, 10);
  if (!isYmd(date)) return { error: "Date is required" };
  const amount = n(body.amount);
  if (amount == null || amount <= 0) return { error: "Amount must be more than 0" };
  if (amount > 100_000_000) return { error: "Amount is too large" };
  return {
    id: crypto.randomUUID(),
    organizationId,
    date,
    amount: r2(amount),
    method: s(body.method, 40) || "Bank transfer",
    reference: s(body.reference, 120),
    note: s(body.note, 500),
    recordedBy: user.name || user.id,
    recordedAt: nowIso,
    reversed: null,
  };
}

/**
 * The same gas card top-up saved twice (Bank & Cards, then Dominion, or the other way) is one
 * payment (LEDGER-05): same fleet, same amount, within 3 days, and no two different references.
 */
export function findSameTopup(existing: FleetTopup[], next: FleetTopup): FleetTopup | null {
  const day = Date.parse(next.date);
  const ref = (next.reference || "").trim().toLowerCase();
  const hits = existing
    .filter((t) =>
      t.id !== next.id &&
      !t.reversed &&
      t.organizationId === next.organizationId &&
      Math.abs(Number(t.amount) - Number(next.amount)) < 0.01 &&
      Math.abs(Date.parse(t.date) - day) <= 3 * 86_400_000 &&
      (!ref || !(t.reference || "").trim() || (t.reference || "").trim().toLowerCase() === ref)
    )
    .sort((a, b) => Math.abs(Date.parse(a.date) - day) - Math.abs(Date.parse(b.date) - day));
  return hits[0] ?? null;
}

/** A fee fuel entry that sits under a fleet → Roam's own card-fee record. */
export function cardFeeFromEntry(e: Rec): Rec | null {
  const m = (e.metadata || {}) as Rec;
  if (String(m.jaaRowKind || "").toLowerCase() !== "fee") return null;
  const receipt = s(m.jaaReceiptNumber, 80) || `ENTRY-${s(e.id, 80)}`;
  return {
    receipt,
    companyCode: companyCodeOf(m.jaaCompanyCode),
    cardCode: s(m.jaaCardCode, 40),
    date: s(e.date, 10),
    amount: r2(Math.abs(Number(e.amount) || 0)),
    vendor: s(m.jaaVendorRaw, 80) || "CARD SERVICE FEE",
    source: "moved_from_fleet",
    fromEntryId: s(e.id, 80),
    fromOrganizationId: s(e.organizationId, 80) || null,
  };
}

/**
 * What one fleet sees about its Roam cards. Worked out by the database only (public.fleet_gas_card_account):
 * Fuel Cards, Fleet Admin, week recon and the balance sheet all read that one answer.
 * JAA's own fee, balance and what Roam keeps are never in this shape.
 */
export type FleetCardAccount = {
  hasRoamCards: boolean;
  /** When counting starts; null = no Roam cards yet. */
  openedOn: string | null;
  cardPrice: number;
  /** null = the day asked for is before counting starts. */
  balance: number | null;
  /** Less left than was used in the last 7 days. */
  low?: boolean;
  /** When the numbers last came in from JAA. */
  updatedAt?: string | null;
  spent: { today: number; todayFills: number; week: number; weekFills: number; month: number; monthFills: number } | null;
  thisMonth: { month: string; fuel: number; fills: number; litres: number; cardCharges: number; cards: number } | null;
  cards: Array<{
    cardCode: string;
    reg: string;
    today: number;
    week: number;
    thisMonth: { fuel: number; fills: number; litres: number };
    lastUsed: { date: string; station: string } | null;
    left: { amount: number; limit: number | null; every: string | null; heldBy: "card" | "account" | "off" } | null;
  }>;
  statements: Array<{
    month: string;
    final: boolean;
    start: number;
    topups: number;
    fuel: number;
    cardCharges: number;
    end: number;
    cards: Array<{ cardCode: string; reg: string; fuel: number; fills: number; litres: number; fee: number }>;
  }>;
  topups: Array<{ date: string; amount: number; reference: string }>;
  lastTopup: { date: string; amount: number } | null;
  /** Sent by the fleet, not at the card company yet: shown, not counted. */
  onTheWay: Array<{ date: string; amount: number }>;
};
