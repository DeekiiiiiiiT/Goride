/**
 * JAA Advance monthly "Statement Summary" Excel (StatementSummary.xls).
 * Roam's own account with JAA: opening and closing balance, charges, payments,
 * interest and the fee breakdown. No fills — those come from Statement Details.
 */

export type JaaStatementSummary = {
  companyCode: string;
  accountLabel?: string;
  invoiceNo?: string;
  periodStart?: string;
  periodEnd?: string;
  previousBalance?: number;
  vendorCharges?: number;
  fees?: number;
  gct?: number;
  appliedInterest?: number;
  totalCharges?: number;
  payments?: number;
  closingBalance?: number;
  feeBreakdown: Record<string, number>;
};

function str(v: unknown): string {
  if (v == null) return '';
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

function isoFromSerial(v: unknown): string | undefined {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return dt.toISOString().slice(0, 10);
  }
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return undefined;
}

const HEADER_KEYS: Array<[RegExp, keyof JaaStatementSummary]> = [
  [/^PREVIOUS BALANCE$/, 'previousBalance'],
  [/^VENDOR CHARGES$/, 'vendorCharges'],
  [/^FEES$/, 'fees'],
  [/^GCT$/, 'gct'],
  [/^APPLIED INTEREST$/, 'appliedInterest'],
  [/^TOTAL CHARGES$/, 'totalCharges'],
  [/^LESS PAYMENTS$/, 'payments'],
  [/^CLOSING BALANCE$/, 'closingBalance'],
];

const FEE_LABELS = /^(SERVICE|REGISTRATION|REPLACEMENT CARD|LOST CARD|COST MONITORING) FEES$/;

export function parseJaaStatementSummary(rows: unknown[][]): JaaStatementSummary {
  const out: JaaStatementSummary = { companyCode: '', feeBreakdown: {} };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || [];
    const cells = row.map(str);
    const upper = cells.map((c) => c.toUpperCase());

    for (let j = 0; j < cells.length; j++) {
      const v = cells[j];
      if (!v) continue;
      if (/^Account No/i.test(v)) {
        const rest = cells.slice(j + 1).find((c) => c);
        const code = rest?.match(/(\d{8})/);
        if (code) {
          out.companyCode = code[1];
          out.accountLabel = rest;
        }
      }
      const inv = v.match(/JAA Invoice No\.?\s*([0-9A-Za-z-]+)/i);
      if (inv) out.invoiceNo = inv[1];
      if (/^TO$/i.test(v) && !out.periodStart) {
        const before = row.slice(0, j).filter((x) => str(x) !== '');
        const after = row.slice(j + 1).filter((x) => str(x) !== '');
        const start = isoFromSerial(before[before.length - 1]);
        const end = isoFromSerial(after[0]);
        if (start && end) {
          out.periodStart = start;
          out.periodEnd = end;
        }
      }
    }

    // Debit summary: labels in one row, values in the next row under the same columns.
    if (upper.some((c) => c === 'PREVIOUS BALANCE') && upper.some((c) => c === 'CLOSING BALANCE')) {
      const values = rows[i + 1] || [];
      for (let j = 0; j < upper.length; j++) {
        const hit = HEADER_KEYS.find(([re]) => re.test(upper[j]));
        if (!hit) continue;
        const n = num(values[j]);
        if (n != null) (out as Record<string, unknown>)[hit[1]] = n;
      }
    }

    // Fee breakdown: label, then its amount further right on the same row.
    for (let j = 0; j < upper.length; j++) {
      if (!FEE_LABELS.test(upper[j])) continue;
      const n = row.slice(j + 1).map(num).find((x) => x != null);
      if (n != null) out.feeBreakdown[cells[j].toLowerCase().replace(/ fees$/, '').replace(/\s+/g, '_')] = n;
    }
  }

  if (!out.companyCode) {
    throw new Error('Could not find the JAA account number (Account No) on this Statement Summary.');
  }
  if (out.closingBalance == null) {
    throw new Error('Could not find the closing balance on this Statement Summary.');
  }
  return out;
}
