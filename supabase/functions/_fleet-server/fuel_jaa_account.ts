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

export type FleetBalance = {
  organizationId: string;
  prepaid: number;
  fuel: number;
  cardCharges: number;
  balance: number;
  cards: Array<{
    cardCode: string;
    reg: string;
    months: Array<{ month: string; fuel: number; litres: number; fills: number; cardCharge: number }>;
  }>;
  topups: FleetTopup[];
};

/**
 * Each fleet: prepaid in − fuel on its Roam cards − card charges.
 * Fuel and card charges come only from statement months (the card's fleet at upload time).
 * A card is charged once per statement month it appears on.
 */
export function buildFleetBalances(
  months: StatementMonth[],
  topups: FleetTopup[],
  cardFeeByCompany: Record<string, number>,
): FleetBalance[] {
  const byOrg = new Map<string, FleetBalance>();
  const get = (orgId: string): FleetBalance => {
    let b = byOrg.get(orgId);
    if (!b) {
      b = { organizationId: orgId, prepaid: 0, fuel: 0, cardCharges: 0, balance: 0, cards: [], topups: [] };
      byOrg.set(orgId, b);
    }
    return b;
  };

  for (const t of topups) {
    if (!t?.organizationId) continue;
    const b = get(t.organizationId);
    b.topups.push(t);
    if (!t.reversed) b.prepaid = r2(b.prepaid + (Number(t.amount) || 0));
  }

  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of sorted) {
    if (!m.details) continue;
    const price = cardFeeByCompany[m.companyCode] ?? DEFAULT_CARD_FEE_TO_FLEET;
    for (const card of m.details.cards) {
      if (!card.organizationId) continue;
      const b = get(card.organizationId);
      b.fuel = r2(b.fuel + card.fuelAmount);
      b.cardCharges = r2(b.cardCharges + price);
      let line = b.cards.find((x) => x.cardCode === card.cardCode);
      if (!line) {
        line = { cardCode: card.cardCode, reg: card.reg, months: [] };
        b.cards.push(line);
      }
      line.months.push({
        month: m.month,
        fuel: card.fuelAmount,
        litres: card.litres,
        fills: card.fills,
        cardCharge: price,
      });
    }
  }

  for (const b of byOrg.values()) {
    b.balance = r2(b.prepaid - b.fuel - b.cardCharges);
    b.topups.sort((x, y) => y.date.localeCompare(x.date));
  }
  return [...byOrg.values()];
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

// ---------------------------------------------------------------------------
// Roam Fleet › Card Inventory: what one fleet sees about its Roam cards.
// Roam's own JAA fee, margin, invoice and balance are never in this shape.
// ---------------------------------------------------------------------------

export type LiveFill = {
  cardCode: string;
  date: string; // YYYY-MM-DD
  amount: number;
  litres: number;
  station: string;
};

export type FleetCardAccountCard = {
  cardCode: string;
  reg: string;
  thisMonth: { fuel: number; fills: number; litres: number };
  lastUsed: { date: string; station: string } | null;
};

export type FleetCardStatementRow = {
  month: string; // YYYY-MM
  final: boolean; // false = this month so far (no JAA statement yet)
  start: number;
  topups: number;
  fuel: number;
  cardCharges: number;
  end: number;
  cards: Array<{ cardCode: string; reg: string; fuel: number; fills: number; litres: number }>;
};

export type FleetCardAccount = {
  hasRoamCards: boolean;
  cardPrice: number;
  balance: number;
  prepaid: number;
  lastTopup: { date: string; amount: number } | null;
  thisMonth: { month: string; fuel: number; fills: number; litres: number; cardCharges: number; cards: number };
  cards: FleetCardAccountCard[];
  statements: FleetCardStatementRow[];
  topups: Array<{ date: string; amount: number; method: string; reference: string }>;
};

function nextMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 7);
}

/** Reg from a card code: the part after the 8-digit company code (00002920RN2783 → RN2783). */
export function regOfCardCode(code: string): string {
  const c = String(code || "").toUpperCase();
  return /^\d{8}./.test(c) ? c.slice(8) : c;
}

/** The first month not covered by a JAA statement yet (live, worked out from weekly fills). */
export function liveMonthAfter(months: StatementMonth[], todayYmd: string): string {
  const done = months.filter((m) => m.details).map((m) => m.month).sort();
  const today = todayYmd.slice(0, 7);
  if (!done.length) return today;
  const after = nextMonth(done[done.length - 1]);
  return after > today ? today : after;
}

/**
 * One fleet's account: statement months (final) + this month so far (from weekly fills),
 * running balance = prepaid − fuel − card price × cards.
 */
export function buildFleetCardAccount(args: {
  orgId: string;
  months: StatementMonth[];
  topups: FleetTopup[];
  cardPrice: number;
  roamCardCodes: string[];
  fills: LiveFill[]; // jaa statement fills for this org (recent), any month
  todayYmd: string;
}): FleetCardAccount {
  const { orgId, cardPrice, todayYmd } = args;
  const roamCodes = new Set(args.roamCardCodes.map((c) => c.toUpperCase()));
  const liveMonth = liveMonthAfter(args.months, todayYmd);
  const topups = args.topups.filter((t) => t.organizationId === orgId && !t.reversed);
  const topupsIn = (month: string) => r2(topups.filter((t) => t.date.slice(0, 7) === month).reduce((s, t) => s + t.amount, 0));

  const statements: FleetCardStatementRow[] = [];
  let running = 0;
  // Top-ups dated before the first statement month still count as opening money.
  const stated = [...args.months]
    .filter((m) => m.details && m.month < liveMonth)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ m, cards: (m.details?.cards || []).filter((c) => c.organizationId === orgId) }))
    .filter((x) => x.cards.length);
  const firstMonth = stated[0]?.m.month ?? liveMonth;
  running = r2(topups.filter((t) => t.date.slice(0, 7) < firstMonth).reduce((s, t) => s + t.amount, 0));

  for (const { m, cards } of stated) {
    const fuel = r2(cards.reduce((s, c) => s + c.fuelAmount, 0));
    const charges = r2(cards.length * cardPrice);
    const ins = topupsIn(m.month);
    const end = r2(running + ins - fuel - charges);
    statements.push({
      month: m.month,
      final: true,
      start: running,
      topups: ins,
      fuel,
      cardCharges: charges,
      end,
      cards: cards.map((c) => ({ cardCode: c.cardCode, reg: c.reg || regOfCardCode(c.cardCode), fuel: c.fuelAmount, fills: c.fills, litres: c.litres })),
    });
    running = end;
  }
  // Top-ups in months between statements with no card use for this fleet.
  const statedMonths = new Set(statements.map((s) => s.month));
  const gapTopups = r2(
    topups
      .filter((t) => {
        const mo = t.date.slice(0, 7);
        return mo >= firstMonth && mo < liveMonth && !statedMonths.has(mo);
      })
      .reduce((s, t) => s + t.amount, 0),
  );
  running = r2(running + gapTopups);

  // This month so far: weekly statement fills on this fleet's Roam cards.
  const liveFills = args.fills.filter((f) => f.date.slice(0, 7) === liveMonth && roamCodes.has(f.cardCode.toUpperCase()));
  const perCard = new Map<string, { fuel: number; fills: number; litres: number }>();
  for (const code of roamCodes) perCard.set(code, { fuel: 0, fills: 0, litres: 0 });
  for (const f of liveFills) {
    const p = perCard.get(f.cardCode.toUpperCase())!;
    p.fuel = r2(p.fuel + f.amount);
    p.fills += 1;
    p.litres = Number((p.litres + f.litres).toFixed(3));
  }
  const liveFuel = r2(liveFills.reduce((s, f) => s + f.amount, 0));
  const liveCharges = r2(roamCodes.size * cardPrice);
  const liveIns = topupsIn(liveMonth);
  const liveEnd = r2(running + liveIns - liveFuel - liveCharges);
  if (roamCodes.size || liveIns) {
    statements.push({
      month: liveMonth,
      final: false,
      start: running,
      topups: liveIns,
      fuel: liveFuel,
      cardCharges: liveCharges,
      end: liveEnd,
      cards: [...perCard.entries()].map(([code, p]) => ({ cardCode: code, reg: regOfCardCode(code), ...p })),
    });
  }

  const lastUsedBy = new Map<string, { date: string; station: string }>();
  for (const f of [...args.fills].sort((a, b) => a.date.localeCompare(b.date))) {
    lastUsedBy.set(f.cardCode.toUpperCase(), { date: f.date, station: f.station });
  }

  const sortedTopups = [...topups].sort((a, b) => b.date.localeCompare(a.date));
  return {
    hasRoamCards: roamCodes.size > 0,
    cardPrice,
    balance: statements.length ? statements[statements.length - 1].end : running,
    prepaid: r2(topups.reduce((s, t) => s + t.amount, 0)),
    lastTopup: sortedTopups[0] ? { date: sortedTopups[0].date, amount: sortedTopups[0].amount } : null,
    thisMonth: {
      month: liveMonth,
      fuel: liveFuel,
      fills: liveFills.length,
      litres: Number(liveFills.reduce((s, f) => s + f.litres, 0).toFixed(3)),
      cardCharges: liveCharges,
      cards: roamCodes.size,
    },
    cards: [...roamCodes].map((code) => ({
      cardCode: code,
      reg: regOfCardCode(code),
      thisMonth: perCard.get(code)!,
      lastUsed: lastUsedBy.get(code) ?? null,
    })),
    statements: statements.reverse(),
    topups: sortedTopups.map((t) => ({ date: t.date, amount: t.amount, method: t.method, reference: t.reference })),
  };
}
