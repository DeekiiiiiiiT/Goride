/**
 * JAA Advance monthly "Statement Details" Excel (StatementDetails.xls —
 * TRANSACTION REPORT BY VEHICLES) → the same rows as the JAA Raw CSV.
 *
 * After this, the file goes through the normal Raw CSV path
 * (processJaaRawFuelData): card-code match, duplicate receipts, fees, unmatched queue.
 *
 * Layout (one sheet):
 *   title "DIGITAL GOODYS 00002920"          → company code
 *   header TRAN. DATE | RECEIPT NUMBER | VENDOR | MILEAGE | DESCRIPTION | QUANTITY | COST | RECEIPT TOTAL
 *   sub-header VEHICLE LIC# | MODEL | DESCRIPTION  (same columns as RECEIPT NUMBER | VENDOR | …)
 *   _PAYMENTS block                          → Roam's top-ups to JAA (not a cost; skipped, totalled)
 *   card block "RN2783 | 2026 | RENTAL CARD" → card code = company code + RN2783
 *     fill: date | ZZ… | vendor | mileage | TOTAL | receipt total
 *           plate row (5179KZ)
 *           FUEL E10-87 | litres | cost
 *     fee:  date | | CARD SERVICE FEE | TOTAL | 404.80, then FEE / G.C.T. lines
 *   CARD TOTAL, then statement Summary totals.
 * The PDFs and the Statement Summary are not read.
 */

export type JaaStatementRawRow = Record<string, string | number>;

export type JaaStatementDetailsResult = {
  companyCode: string;
  accountLabel?: string;
  invoiceNo?: string;
  periodStart?: string;
  periodEnd?: string;
  /** Same keys as the JAA Raw CSV (CARD_CODE, TRANS_DATE, AMOUNT, …). */
  rows: JaaStatementRawRow[];
  /** Roam's own top-ups to JAA in this period (not a fleet cost). */
  paymentsTotal: number;
  /** Charges that are neither fuel nor a card fee — not imported, listed for a person to check. */
  otherCharges: Array<{ date: string; cardCode: string; vendor: string; amount: number; description: string }>;
  /** The statement's own totals, to show whether the imported rows add up. */
  statementTotals: { fuel?: number; fees?: number; gct?: number; netCharge?: number; litres?: number };
  /** One line per card on the statement: what it used and what JAA charged Roam for it. */
  cards: JaaStatementCardTotal[];
};

export type JaaStatementCardTotal = {
  cardCode: string;
  reg: string;
  description: string;
  fuelBudget?: number;
  fuelAmount: number;
  litres: number;
  fills: number;
  /** JAA's card fee incl. GCT (Roam's cost). */
  jaaFee: number;
};

function str(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v).replace(/\s+/g, ' ').trim();
}

function num(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  const s = String(v).replace(/[,$\s]/g, '');
  const neg = /^\(.*\)$/.test(s);
  const n = parseFloat(s.replace(/[()]/g, ''));
  if (!Number.isFinite(n)) return undefined;
  return neg ? -n : n;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Excel serial, Date, or "04-Nov-2026" → { y, m, d }. */
function toYmdParts(v: unknown): { y: number; m: number; d: number } | null {
  if (v == null || v === '') return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
  }
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }
  const s = str(v);
  const mon = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})/);
  if (mon && MONTHS[mon[2].toLowerCase()]) {
    return { y: Number(mon[3]), m: MONTHS[mon[2].toLowerCase()], d: Number(mon[1]) };
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return { y: Number(iso[1]), m: Number(iso[2]), d: Number(iso[3]) };
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (p: { y: number; m: number; d: number }) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;
/** JAA Raw TRANS_DATE format (MM/DD/YYYY). */
const rawDateOf = (p: { y: number; m: number; d: number }) => `${pad(p.m)}/${pad(p.d)}/${p.y}`;

const alnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const round2 = (n: number) => Math.round(n * 100) / 100;

function flatText(rows: unknown[][], limit = 30): string {
  return rows
    .slice(0, limit)
    .map((r) => (r || []).map(str).join(' '))
    .join(' ')
    .toUpperCase();
}

/** The monthly Statement Details (every fill). */
export function isJaaStatementDetailsSheet(sheetName: string, rows: unknown[][]): boolean {
  if (/statement details/i.test(sheetName || '')) return true;
  const t = flatText(rows);
  return t.includes('TRANSACTION REPORT BY VEHICLES') || (t.includes('RECEIPT NUMBER') && t.includes('TRAN. DATE'));
}

/** The monthly Statement Summary (daily totals only) — not importable. */
export function isJaaStatementSummarySheet(sheetName: string, rows: unknown[][]): boolean {
  if (/statement summary/i.test(sheetName || '')) return true;
  const t = flatText(rows);
  return t.includes('NET VENDOR CHARGES') || t.includes('SUMMARY FOR RUN DATE');
}

type Cols = {
  date: number;
  receipt: number;
  vendor: number;
  mileage: number;
  desc: number;
  qty: number;
  cost: number;
  receiptTotal: number;
};

function findHeader(rows: unknown[][]): { index: number; cols: Cols } | null {
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const cells = (rows[i] || []).map((c) => str(c).toUpperCase());
    const at = (re: RegExp) => cells.findIndex((c) => re.test(c));
    const date = at(/^TRAN\.? ?DATE$/);
    const receipt = at(/^RECEIPT NUMBER$/);
    if (date < 0 || receipt < 0) continue;
    const cols: Cols = {
      date,
      receipt,
      vendor: at(/^VENDOR$/),
      mileage: at(/^MILEAGE$/),
      desc: at(/^DESCRIPTION$/),
      qty: at(/^QUANTITY$/),
      cost: at(/^COST$/),
      receiptTotal: at(/^RECEIPT TOTAL$/),
    };
    if (cols.vendor < 0 || cols.desc < 0 || cols.qty < 0 || cols.cost < 0 || cols.receiptTotal < 0) return null;
    return { index: i, cols };
  }
  return null;
}

type FuelItem = { fuelType: string; litres: number; cost: number };
type Pending = {
  date: { y: number; m: number; d: number };
  receipt: string;
  vendor: string;
  mileage?: number;
  receiptTotal?: number;
  plate?: string;
  fuel: FuelItem[];
  otherDescriptions: string[];
  feeLines: number;
};

export function jaaStatementDetailsToRawRows(rows: unknown[][]): JaaStatementDetailsResult {
  const header = findHeader(rows);
  if (!header) {
    throw new Error('Could not find the column headings (TRAN. DATE, RECEIPT NUMBER …) in this statement.');
  }
  const c = header.cols;

  const result: JaaStatementDetailsResult = {
    companyCode: '',
    rows: [],
    paymentsTotal: 0,
    otherCharges: [],
    statementTotals: {},
    cards: [],
  };
  const cardTotal = (code: string): JaaStatementCardTotal | undefined => result.cards.find((x) => x.cardCode === code);

  // Title / period / invoice (above the header).
  for (let i = 0; i < header.index; i++) {
    const cells = (rows[i] || []).map(str);
    for (let j = 0; j < cells.length; j++) {
      const v = cells[j];
      if (!v) continue;
      const code = v.match(/\b(\d{8})\b/);
      if (!result.companyCode && code && !/invoice|reg\.? ?no/i.test(v)) {
        result.companyCode = code[1];
        result.accountLabel = v;
      }
      const inv = v.match(/JAA Invoice No\.?\s*([0-9A-Za-z-]+)/i);
      if (inv) result.invoiceNo = inv[1];
      if (/^For$/i.test(v)) {
        const rest = (rows[i] || []).slice(j + 1).filter((x) => str(x) !== '');
        const start = toYmdParts(rest[0]);
        const end = toYmdParts(rest[2] ?? rest[1]);
        if (start) result.periodStart = isoOf(start);
        if (end) result.periodEnd = isoOf(end);
      }
    }
  }
  if (!result.companyCode) {
    throw new Error('Could not find the JAA account number (e.g. 00002920) at the top of this statement.');
  }

  let inPayments = false;
  let inSummary = false;
  let reg = '';
  let pending: Pending | null = null;

  const cardCode = () => `${alnum(result.companyCode)}${alnum(reg)}`;

  const flush = () => {
    const p = pending;
    pending = null;
    if (!p) return;
    if (inPayments) {
      result.paymentsTotal += Math.abs(p.receiptTotal ?? 0);
      return;
    }
    const code = cardCode();
    if (p.fuel.length > 0) {
      const litres = p.fuel.reduce((s, f) => s + f.litres, 0);
      const fuelCost = p.fuel.reduce((s, f) => s + f.cost, 0);
      const ct = cardTotal(code);
      if (ct) {
        ct.fuelAmount = round2(ct.fuelAmount + (p.receiptTotal ?? fuelCost));
        ct.litres = Number((ct.litres + litres).toFixed(3));
        ct.fills++;
      }
      result.rows.push({
        CARD_CODE: code,
        COMPANY_CODE: result.companyCode,
        RECEIPT_NUMBER: p.receipt,
        TRANS_DATE: rawDateOf(p.date),
        AMOUNT: Number((p.receiptTotal ?? fuelCost).toFixed(2)),
        DISPLAY_FUEL_QUANTITY: Number(litres.toFixed(3)),
        DISPLAY_FUEL_AMOUNT: Number(fuelCost.toFixed(2)),
        VENDOR_NAME: p.vendor,
        FUEL_TYPE: p.fuel[0].fuelType,
        LICENSE_NUMBER: p.plate || '',
        MILEAGE: p.mileage ?? '',
        RESPONSE: 'APPROVED',
      });
      return;
    }
    const amount = Math.abs(p.receiptTotal ?? 0);
    if (!amount) return;
    if (p.feeLines > 0 || /FEE/i.test(p.vendor)) {
      const ct = cardTotal(code);
      if (ct) ct.jaaFee = round2(ct.jaaFee + amount);
      result.rows.push({
        CARD_CODE: code,
        COMPANY_CODE: result.companyCode,
        // Fees carry no receipt; a fixed one stops a re-upload adding the fee twice.
        RECEIPT_NUMBER: p.receipt || `FEE-${code}-${isoOf(p.date)}-${alnum(p.vendor).slice(0, 20)}`,
        TRANS_DATE: rawDateOf(p.date),
        AMOUNT: Number(amount.toFixed(2)),
        DISPLAY_FUEL_QUANTITY: 0,
        DISPLAY_FUEL_AMOUNT: 0,
        VENDOR_NAME: p.vendor,
        FUEL_TYPE: '(None)',
        LICENSE_NUMBER: '',
        MILEAGE: '',
        RESPONSE: 'APPROVED',
      });
      return;
    }
    result.otherCharges.push({
      date: isoOf(p.date),
      cardCode: code,
      vendor: p.vendor,
      amount,
      description: p.otherDescriptions.join(', '),
    });
  };

  for (let i = header.index + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const cell = (k: number) => (k >= 0 ? row[k] : undefined);
    const date = toYmdParts(cell(c.date));
    const left = str(cell(c.receipt));
    const desc = str(cell(c.desc));
    const descU = desc.toUpperCase();

    // Statement-wide totals at the end.
    if (/^COMPANY TRANSACTION TOTAL$/i.test(str(cell(c.date))) || descU === 'SUMMARY') {
      flush();
      inSummary = true;
    }
    if (inSummary || descU === 'CARD TOTAL') {
      const v = num(cell(c.cost));
      if (descU === 'FUEL TOTAL' && v != null) result.statementTotals.fuel = v;
      else if (descU === 'FEE TOTALS' && v != null) result.statementTotals.fees = v;
      else if (descU === 'GCT TOTALS' && v != null) result.statementTotals.gct = v;
      else if (descU === 'NET CHARGE TOTAL' && v != null) result.statementTotals.netCharge = v;
      else if (/^FUEL QTY/.test(descU) && v != null) result.statementTotals.litres = v;
      if (descU === 'CARD TOTAL') flush();
      continue;
    }

    // A transaction's first line: date + TOTAL.
    if (date && descU === 'TOTAL') {
      flush();
      pending = {
        date,
        receipt: left,
        vendor: str(cell(c.vendor)),
        mileage: (() => {
          const m = num(cell(c.mileage));
          return m && m > 0 ? m : undefined;
        })(),
        receiptTotal: num(cell(c.receiptTotal)),
        fuel: [],
        otherDescriptions: [],
        feeLines: 0,
      };
      continue;
    }

    // Item lines under a transaction.
    if (!date && desc && pending) {
      if (/^FUEL\s+/i.test(desc)) {
        const litres = num(cell(c.qty)) ?? 0;
        const cost = num(cell(c.cost)) ?? 0;
        if (cost > 0 || litres > 0) {
          pending.fuel.push({ fuelType: desc.replace(/^FUEL\s+/i, '').trim(), litres, cost });
        }
      } else if (/^FEE$|^G\.?C\.?T\.?$/i.test(desc)) {
        pending.feeLines++;
      } else if (!/^PAYMENT/i.test(desc)) {
        pending.otherDescriptions.push(desc);
      }
      continue;
    }

    // Left column with no date: a block start, the payments block, the budget line, or a fill's plate.
    if (!date && left) {
      if (/^_?PAYMENTS$/i.test(left)) {
        flush();
        inPayments = true;
        reg = '';
        continue;
      }
      if (/^VEHICLE LIC/i.test(left)) continue; // the column sub-heading
      if (/^FUEL BUDGET$/i.test(left)) {
        const budget = row.map(num).find((n, k) => k !== c.receipt && n != null && n > 0);
        const ct = cardTotal(cardCode());
        if (ct && budget != null) ct.fuelBudget = budget;
        continue;
      }
      const restFilled = row.some((v, k) => k !== c.receipt && str(v) !== '');
      if (pending && !pending.plate && pending.fuel.length === 0 && !restFilled) {
        pending.plate = alnum(left);
        continue;
      }
      // New card block: Reg# | model/year | description.
      flush();
      inPayments = false;
      reg = left;
      if (!cardTotal(cardCode())) {
        result.cards.push({
          cardCode: cardCode(),
          reg: alnum(left),
          description: row
            .filter((v, k) => k !== c.receipt && typeof v === 'string' && str(v))
            .map(str)
            .join(' '),
          fuelAmount: 0,
          litres: 0,
          fills: 0,
          jaaFee: 0,
        });
      }
    }
  }
  flush();

  return result;
}
