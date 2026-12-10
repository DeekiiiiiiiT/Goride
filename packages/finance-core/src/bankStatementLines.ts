/**
 * Bank & Cards — read every line of a bank or card statement (docs/bank-and-cards-plan.md).
 *
 * Pure functions shared by the Fleet browser (reads the file) and fleet-ops (saves + matches).
 * Amounts are signed: money in is positive, money out is negative.
 */

export type StatementKind =
  | 'payout'
  | 'spending'
  | 'bank_fee'
  | 'transfer'
  | 'card_payment'
  | 'refund'
  | 'other_in';

export type StatementLineStatus =
  | 'to_review'
  | 'suggested'
  | 'linked'
  | 'recorded'
  | 'transfer'
  | 'not_business'
  | 'income';

export type ParsedStatementLine = {
  /** yyyy-MM-dd */
  postedOn: string;
  /** As the bank printed it, spaces collapsed. */
  description: string;
  /** Signed: + money in, − money out. */
  amount: number;
  /** Balance after this line when the statement prints one. */
  runningBalance: number | null;
};

export type ParsedStatement = {
  format: 'sagicor_online' | 'sagicor_official' | 'csv' | 'unknown';
  periodFrom: string | null;
  periodTo: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  lines: ParsedStatementLine[];
  /** Last four digits printed on the statement, if any. */
  accountLast4: string | null;
};

export type BalanceCheck = { state: 'ok' | 'off_by' | 'not_printed'; offBy: number };

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function collapse(s: string): string {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

/** "1,234.5" / "(1,234.50)" / "-12" → number (sign kept; brackets mean negative). */
export function parseSignedAmount(raw: string): number | null {
  let s = String(raw || '').trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[\s,$]/g, '').replace(/^J\$/i, '').replace(/^JMD/i, '');
  if (/CR$/i.test(s)) s = s.slice(0, -2);
  if (/DR$/i.test(s)) {
    neg = !neg;
    s = s.slice(0, -2);
  }
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return round2(neg ? -n : n);
}

export type DateOrder = 'dmy' | 'mdy' | 'ymd';

/** Reads a date in the order the owner picked. Jamaican banks print day first. */
export function parseDateInOrder(raw: string, order: DateOrder): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return ymdOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const named = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})$/);
  if (named) {
    const m = MONTHS[named[2].toUpperCase()];
    return m ? ymdOf(fullYear(Number(named[3])), m, Number(named[1])) : null;
  }
  const parts = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (!parts) return null;
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  const y = fullYear(Number(parts[3]));
  if (order === 'mdy') return ymdOf(y, a, b);
  return ymdOf(y, b, a);
}

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function ymdOf(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/* ───────────────────────────── Sagicor PDF text ───────────────────────────── */

const AMT = String.raw`\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?`;
const BAL = String.raw`\d{1,3}(?:,\d{3})*\.\d{2}`;

function money(raw: string): number {
  return round2(Number(String(raw).replace(/,/g, '')));
}

/** Words that mean money came in, used only when the balance can't tell. */
function looksLikeMoneyIn(desc: string): boolean {
  return /\b(DEPOSIT|CREDIT|INTEREST|REFUND|REVERSAL|PAYMENT RECEIVED)\b/i.test(desc);
}

/** The balance tells the sign: it went up → money in, down → money out. */
function signFromBalance(prev: number | null, amount: number, balance: number, desc: string): number {
  if (prev != null) {
    if (Math.abs(round2(prev + amount) - balance) < 0.01) return amount;
    if (Math.abs(round2(prev - amount) - balance) < 0.01) return -amount;
  }
  return looksLikeMoneyIn(desc) ? amount : -amount;
}

export function detectSagicorLayout(text: string): 'sagicor_online' | 'sagicor_official' | null {
  if (/Account Transaction History/i.test(text)) return 'sagicor_online';
  if (/BALANCE\s+BROUGHT\s+FORWARD/i.test(text) || (/\bSTATEMENT\b/.test(text) && /\b\d{1,2}-[A-Z]{3}\b/.test(text))) {
    return 'sagicor_official';
  }
  return null;
}

function last4(raw: string | undefined): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** Online "Account Transaction History": dd/mm/yyyy  ref  description  amount  balance */
export function parseSagicorOnline(text: string): ParsedStatement {
  const flat = collapse(text);
  const opening = flat.match(/Opening Balance:\s*(-?[\d,]+\.\d{2})/i);
  const closing = flat.match(/Closing Balance:\s*(-?[\d,]+\.\d{2})/i);
  const from = flat.match(/From:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const to = flat.match(/To:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const account = flat.match(/Account:\s*(\d{4,})/i);
  const out: ParsedStatement = {
    format: 'sagicor_online',
    periodFrom: from ? parseDateInOrder(from[1], 'dmy') : null,
    periodTo: to ? parseDateInOrder(to[1], 'dmy') : null,
    openingBalance: opening ? money(opening[1]) : null,
    closingBalance: closing ? money(closing[1]) : null,
    lines: [],
    accountLast4: last4(account?.[1]),
  };
  // Rows start after each "Running Balance" header; a page number may trail the last row.
  const segments = flat.split(/Running Balance/i).slice(1);
  let prev = out.openingBalance;
  const row = new RegExp(
    String.raw`(\d{2}\/\d{2}\/\d{4})\s+(.*?)\s(${AMT})\s+(${BAL})(?=\s+\d{2}\/\d{2}\/\d{4}\s|\s+\d{1,3}\s+Posting Date|\s+\d{1,3}\s*$|\s*$)`,
    'g',
  );
  for (const segment of segments) {
    const body = segment.replace(/\s+\d{1,3}\s+Posting Date.*$/i, '');
    let m: RegExpExecArray | null;
    row.lastIndex = 0;
    while ((m = row.exec(body)) !== null) {
      const postedOn = parseDateInOrder(m[1], 'dmy');
      if (!postedOn) continue;
      const description = collapse(m[2]);
      const balance = money(m[4]);
      const amount = signFromBalance(prev, money(m[3]), balance, description);
      out.lines.push({ postedOn, description, amount, runningBalance: balance });
      prev = balance;
    }
  }
  return out;
}

/** Official monthly STATEMENT: 13-MAY  description  amount  balance  more description */
export function parseSagicorOfficial(text: string): ParsedStatement {
  const flat = collapse(text);
  const period = flat.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})\s*[-–]\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/);
  const periodFrom = period ? parseDateInOrder(period[1], 'dmy') : null;
  const periodTo = period ? parseDateInOrder(period[2], 'dmy') : null;
  const opening = flat.match(/BALANCE\s+BROUGHT\s+FORWARD\s+(-?[\d,]+\.\d{2})/i);
  const closing = flat.match(/BALANCE\s+IN\s+YOUR\s+FAVOUR\s+(-?[\d,]+\.\d{2})/i);
  const account = flat.match(/\b(\d{10})\b/);
  const out: ParsedStatement = {
    format: 'sagicor_official',
    periodFrom,
    periodTo,
    openingBalance: opening ? money(opening[1]) : null,
    closingBalance: closing ? money(closing[1]) : null,
    lines: [],
    accountLast4: last4(account?.[1]),
  };
  const startYear = Number((periodFrom || periodTo || '').slice(0, 4)) || new Date().getUTCFullYear();
  const startMonth = Number((periodFrom || '').slice(5, 7)) || 1;
  const DATE = String.raw`\b(\d{1,2})-(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b(?!-)`;
  const row = new RegExp(
    String.raw`${DATE}\s+(.*?)\s(${AMT})\s+(${BAL})(?![\d,])(.*?)(?=${DATE}|BALANCE\s+IN\s+YOUR|Page:|$)`,
    'g',
  );
  let prev = out.openingBalance;
  let m: RegExpExecArray | null;
  while ((m = row.exec(flat)) !== null) {
    const month = MONTHS[m[2]];
    // A statement that starts in December and runs into January crosses the year.
    const year = periodFrom && month < startMonth ? startYear + 1 : startYear;
    const postedOn = ymdOf(year, month, Number(m[1]));
    if (!postedOn) continue;
    const description = collapse(`${m[3]} ${m[6]}`);
    const balance = money(m[5]);
    const amount = signFromBalance(prev, money(m[4]), balance, description);
    out.lines.push({ postedOn, description, amount, runningBalance: balance });
    prev = balance;
  }
  return out;
}

/** Any Sagicor PDF text → lines. Unknown layout returns format 'unknown' with no lines. */
export function parseStatementPdfText(text: string): ParsedStatement {
  const layout = detectSagicorLayout(text);
  if (layout === 'sagicor_online') return parseSagicorOnline(text);
  if (layout === 'sagicor_official') return parseSagicorOfficial(text);
  return {
    format: 'unknown',
    periodFrom: null,
    periodTo: null,
    openingBalance: null,
    closingBalance: null,
    lines: [],
    accountLast4: null,
  };
}

/* ─────────────────────────────────── CSV ─────────────────────────────────── */

export type CsvColumns = {
  date: number;
  description: number | null;
  /** One signed amount column (money out negative). */
  amount: number | null;
  moneyOut: number | null;
  moneyIn: number | null;
  balance: number | null;
};

export function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      cell = '';
      if (row.some((c) => c)) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c)) rows.push(row);
  return rows;
}

/** Best guess of which column is which, from the header names. */
export function guessCsvColumns(header: string[]): CsvColumns {
  const lower = header.map((h) => h.toLowerCase().trim());
  const find = (...words: string[]) => {
    for (const w of words) {
      const i = lower.findIndex((h) => h.includes(w));
      if (i >= 0) return i;
    }
    return null;
  };
  const date = find('txn date', 'transaction date', 'posting date', 'posted', 'date') ?? 0;
  const moneyOut = find('debit', 'withdrawal', 'money out', 'amount out', 'paid out');
  const moneyIn = find('credit', 'deposit', 'money in', 'amount in', 'paid in');
  const amount = moneyOut == null && moneyIn == null ? find('amount', 'value') : null;
  return {
    date,
    description: find('narrative', 'description', 'details', 'merchant', 'memo', 'payee', 'reference'),
    amount,
    moneyOut,
    moneyIn,
    balance: find('balance'),
  };
}

export function csvToStatement(
  rows: string[][],
  cols: CsvColumns,
  opts: { hasHeader: boolean; dateOrder: DateOrder },
): ParsedStatement & { skippedRows: number } {
  const lines: ParsedStatementLine[] = [];
  let skippedRows = 0;
  for (let i = opts.hasHeader ? 1 : 0; i < rows.length; i++) {
    const r = rows[i];
    const postedOn = parseDateInOrder(r[cols.date] || '', opts.dateOrder);
    let amount: number | null = null;
    if (cols.amount != null) {
      amount = parseSignedAmount(r[cols.amount] || '');
    } else {
      const out = cols.moneyOut != null ? parseSignedAmount(r[cols.moneyOut] || '') : null;
      const inn = cols.moneyIn != null ? parseSignedAmount(r[cols.moneyIn] || '') : null;
      if (out != null && Math.abs(out) > 0.004) amount = -Math.abs(out);
      else if (inn != null && Math.abs(inn) > 0.004) amount = Math.abs(inn);
    }
    if (!postedOn || amount == null || Math.abs(amount) < 0.005) {
      skippedRows++;
      continue;
    }
    const balance = cols.balance != null ? parseSignedAmount(r[cols.balance] || '') : null;
    lines.push({
      postedOn,
      description: collapse(cols.description != null ? r[cols.description] || '' : '') || 'Payment',
      amount: round2(amount),
      runningBalance: balance,
    });
  }
  const dates = lines.map((l) => l.postedOn).sort();
  return {
    format: 'csv',
    periodFrom: dates[0] || null,
    periodTo: dates[dates.length - 1] || null,
    openingBalance: null,
    closingBalance: null,
    lines,
    accountLast4: null,
    skippedRows,
  };
}

/* ─────────────────────────────── Checks + words ─────────────────────────────── */

/** Opening balance + lines = closing balance? */
export function checkBalance(s: Pick<ParsedStatement, 'openingBalance' | 'closingBalance' | 'lines'>): BalanceCheck {
  if (s.openingBalance == null || s.closingBalance == null) return { state: 'not_printed', offBy: 0 };
  const total = s.lines.reduce((sum, l) => sum + l.amount, 0);
  const offBy = round2(s.closingBalance - (s.openingBalance + total));
  return Math.abs(offBy) < 0.01 ? { state: 'ok', offBy: 0 } : { state: 'off_by', offBy };
}

/** Words used to remember a payment: no digits, no reference codes, upper case. */
export function matchWords(description: string): string {
  return collapse(
    String(description || '')
      .toUpperCase()
      .replace(/[^A-Z&' ]+/g, ' ')
      .split(' ')
      .filter((w) => w.length >= 2 && !/^(ACH|POS|PURCHASE|DEBIT|CREDIT|CARD|TXN|REF|VISA|MC|JM|JMD|LTD|LIMITED|THE)$/.test(w))
      .join(' '),
  );
}

/** Words a "Remember this" rule keeps: reference codes and account numbers are dropped,
 *  and so is the note after a SWIFT code, so the next payment to the same payee matches.
 *  (matchWords stays as is: saved fingerprints use it.) */
export function ruleWords(description: string): string {
  const kept = collapse(description)
    .replace(/\bSW-?\s*[A-Za-z0-9]+\b.*$/i, ' ')
    .split(' ')
    .filter((w) => !/\d/.test(w))
    .join(' ');
  return matchWords(kept);
}

/** A bank transfer to the gas card company (JAA). */
export function isGasCardTopupText(description: string): boolean {
  return /\bJAMAICA\s+AUTOMOBILE\s+ASSOC|\bJAA\b/i.test(description);
}

/** Same day + amount + words (+ how many times that exact line already appeared). */
export function lineFingerprint(line: Pick<ParsedStatementLine, 'postedOn' | 'amount' | 'description'>, repeat = 0): string {
  return `${line.postedOn}|${round2(line.amount).toFixed(2)}|${matchWords(line.description) || collapse(line.description).toUpperCase()}|${repeat}`;
}

/** Fingerprints for a whole statement; two identical lines on one day stay two lines. */
export function fingerprintAll(lines: ParsedStatementLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const base = lineFingerprint(l, 0);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return lineFingerprint(l, n);
  });
}

export function isUberPayout(description: string): boolean {
  const n = collapse(description).toUpperCase();
  return /\bU\s*BER\b/.test(n) && (/\bB\s*V\b/.test(n) || /VISA/.test(n) || /PAYOUT/.test(n));
}

export function isInDrivePayout(description: string): boolean {
  return /\bIN\s*DRIVE\b/i.test(description);
}

export function guessKind(line: Pick<ParsedStatementLine, 'amount' | 'description'>): StatementKind {
  const d = collapse(line.description).toUpperCase();
  if (line.amount > 0) {
    if (isUberPayout(d) || isInDrivePayout(d)) return 'payout';
    if (/PAYMENT\s+(RECEIVED|THANK)|PAYMENT\s*-\s*THANK/.test(d)) return 'card_payment';
    if (/REFUND|REVERSAL/.test(d)) return 'refund';
    return 'other_in';
  }
  if (/PAYMENT\s+TO\s+CARD|CARD\s+PAYMENT|CREDIT\s+CARD\s+PAYMENT|VISA\s+PAYMENT/.test(d)) return 'card_payment';
  if (/\bCHARGE\b|\bFEE\b|\bFEES\b|STAMP\s+DUTY|GCT\s+ON|SERVICE\s+CHG|LEDGER\s+FEE|INTEREST\s+CHARGED/.test(d)) return 'bank_fee';
  return 'spending';
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\bLtd\b/g, 'Ltd')
    .replace(/\b(Jps|Jmmb|Ncb|Jn|Bns|Jaa|Sbj)\b/g, (w) => w.toUpperCase());
}

/** "Digicel top up, Kingston" style words for the screen; the raw line is kept too.
 *  amount (optional) turns a bank transfer into "Sent to …" or "Received from …". */
export function friendlyDescription(description: string, amount?: number): string {
  // Sagicor puts reference codes first ("ACH2IN-11-27- 2026… ACH Clearing Deposit …").
  const words = collapse(description).split(' ');
  let skip = 0;
  while (skip < words.length - 1 && (words[skip].match(/\d/g) || []).length >= 3) skip++;
  const d = words.slice(skip).join(' ');
  const u = d.toUpperCase();
  if (isUberPayout(u)) return 'Uber BV payout';
  if (isInDrivePayout(u)) return 'InDrive payout';
  if (/^INTEREST\b/.test(u) || /\bINTEREST\s+GROSS\s+INT\b/.test(u)) return 'Interest';
  if (/OUTGOING\s+RTGS\s+CHARGE/.test(u)) return 'RTGS transfer charge';
  const transfer = u.match(/(?:FUNDS\s+TRANSFER|OUTGOING\s+RTGS)\s+VIA\s+E-?BANK\s+(.*)$/);
  if (transfer) {
    // The words after the SWIFT code are the note typed on the transfer ("fuel", "build").
    const memoMatch = transfer[1].match(/\bSW-?\s*[A-Z0-9]+\s+(.+)$/);
    const who = transfer[1].replace(/\bSW\b.*$/, '').replace(/\b[A-Z]*\d[A-Z\d-]*\b/g, ' ');
    const name = collapse(who);
    if (!name) return 'Transfer';
    const verb = amount == null ? 'Transfer ·' : amount < 0 ? 'Sent to' : 'Received from';
    const memo = memoMatch ? collapse(memoMatch[1]).toLowerCase() : '';
    return `${verb} ${titleCase(name)}${memo ? ` · ${memo}` : ''}`;
  }
  const ach = u.match(/^ACH\s+CLEARING\s+DEPOSIT\s+(.*)$/);
  if (ach) {
    const name = collapse(ach[1].replace(/\b[A-Z]*\d[A-Z\d-]*\b/g, ' ').replace(/\b(CREDIT|TRANSFERS|SENDER|CHANGE)\b/g, ' ').replace(/\s\.\s?/g, ' '));
    return name ? `Deposit · ${titleCase(name)}` : 'Deposit';
  }
  const cleaned = collapse(d.replace(/\b[A-Za-z]*\d{4,}[A-Za-z\d-]*\b/g, ' ').replace(/\b(POS|PURCHASE|ACH)\b/gi, ' '));
  return titleCase(cleaned || d);
}
