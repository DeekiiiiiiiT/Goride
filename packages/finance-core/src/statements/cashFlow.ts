/**
 * Financial statements — Cash Flow (docs/financial-statements-plan.md §3.3, FS-08).
 *
 * Built only from the bank statements the owner uploads in Bank & Cards: cash at the start
 * is the statement's opening balance, every bank line in the period is put in a group by
 * how it was sorted in Bank & Cards, and cash at the end is the statement's closing balance.
 * Lines marked "Not business" are money between the owner and the business (FS-03).
 */

export type BankLineLike = {
  accountId: string;
  /** The upload the line came from; when given, a line only counts towards its own statement. */
  uploadId?: string | null;
  postedOn: string;
  amount: number;
  kind: string;
  status: string;
  linkType: string | null;
  /** How many bank lines this row adds up (rows from the database are already summed). */
  count?: number;
};

export type BankStatementLike = {
  id?: string | null;
  accountId: string;
  periodFrom: string;
  periodTo: string;
  openingBalance: number;
  closingBalance: number;
};

export type CashFlowGroupKey = 'running' | 'equipment' | 'loanYou' | 'unsorted';

export type CashFlowLine = { key: string; label: string; note: string | null; amount: number; count: number };

export type CashFlowGroup = { key: CashFlowGroupKey; title: string; lines: CashFlowLine[]; total: number };

export type CashFlowStatement = {
  groups: CashFlowGroup[];
  openingCash: number | null;
  closingCash: number | null;
  /** Opening + every line. Equals closingCash when the statements cover the whole period. */
  workedOutClosing: number | null;
  change: number;
  /** Whole months of the period with no bank statement. */
  missing: Array<{ from: string; to: string }>;
  matchesBank: boolean;
  unsortedCount: number;
  /** Latest day the uploaded statements reach (null = none). */
  coveredTo: string | null;
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const RUNNING_LABELS: Record<string, string> = {
  deposit_week: 'Uber and InDrive payouts received',
  payout: 'Uber and InDrive payouts received',
  cash_lodged: 'Cash handed in by drivers',
  driver_payment: 'Money drivers paid in',
  fuel_topup: 'Gas card top-ups',
  toll_topup: 'Toll tag top-ups',
  driver_paid: 'Driver pay paid out',
  driver_payout: 'Driver pay paid out',
  expense_doc: 'Bills paid',
  maintenance: 'Repairs paid',
};

function runningLabel(line: BankLineLike): string {
  if (line.kind === 'bank_fee') return 'Bank fees';
  const byLink = line.linkType ? RUNNING_LABELS[line.linkType] : undefined;
  if (byLink) return byLink;
  if (line.kind === 'payout') return RUNNING_LABELS.payout;
  return line.amount >= 0 ? 'Other money in' : 'Other costs paid';
}

export const SORTED_BANK_STATUSES = new Set(['linked', 'recorded', 'not_business', 'transfer', 'income']);
const SORTED = SORTED_BANK_STATUSES;

/** The statements that cover [from, to], one chain per bank account. */
function belongs(l: BankLineLike, s: BankStatementLike): boolean {
  return s.id && l.uploadId ? l.uploadId === s.id : l.accountId === s.accountId;
}

function coverFor(statements: BankStatementLike[], from: string, to: string) {
  const byAccount = new Map<string, BankStatementLike[]>();
  for (const s of statements) {
    if (s.periodTo < from || s.periodFrom > to) continue;
    byAccount.set(s.accountId, [...(byAccount.get(s.accountId) || []), s]);
  }
  return [...byAccount.values()].map((list) => list.sort((a, b) => a.periodFrom.localeCompare(b.periodFrom)));
}

export function buildCashFlow(input: {
  from: string;
  to: string;
  statements: BankStatementLike[];
  lines: BankLineLike[];
  /** Days after today are never reported as a missing statement. */
  today?: string;
}): CashFlowStatement {
  const { from, to } = input;
  const until = input.today && input.today < to ? input.today : to;
  const chains = coverFor(input.statements, from, to);
  const inPeriod = input.lines.filter((l) => l.postedOn >= from && l.postedOn <= to);

  const buckets = new Map<string, { group: CashFlowGroupKey; label: string; note: string | null; amount: number; count: number }>();
  const add = (group: CashFlowGroupKey, label: string, note: string | null, amount: number, count: number) => {
    const key = `${group}:${label}`;
    const b = buckets.get(key) || { group, label, note, amount: 0, count: 0 };
    b.amount += amount;
    b.count += count;
    buckets.set(key, b);
  };
  let unsortedCount = 0;
  for (const l of inPeriod) {
    const amount = n(l.amount);
    const count = Math.max(1, Math.round(n(l.count ?? 1)));
    if (!SORTED.has(l.status)) {
      unsortedCount += count;
      add('unsorted', 'Bank lines not sorted yet', 'Sort them in Bank & Cards', amount, count);
    } else if (l.status === 'not_business') {
      add('loanYou', amount >= 0 ? 'Money you put in' : 'Money you took out', 'Bank lines marked Not business', amount, count);
    } else if (l.status === 'transfer') {
      add('loanYou', 'Transfers between your accounts', null, amount, count);
    } else {
      add('running', runningLabel(l), null, amount, count);
    }
  }

  const order: Array<{ key: CashFlowGroupKey; title: string }> = [
    { key: 'running', title: 'Running the cars' },
    { key: 'equipment', title: 'Cars and equipment' },
    { key: 'loanYou', title: 'Loan and you' },
    { key: 'unsorted', title: 'Not sorted yet' },
  ];
  const groups: CashFlowGroup[] = order
    .map(({ key, title }) => {
      const lines = [...buckets.entries()]
        .filter(([, b]) => b.group === key)
        .map(([k, b]) => ({ key: k, label: b.label, note: b.note, amount: r2(b.amount), count: b.count }))
        .sort((a, b) => b.amount - a.amount);
      return { key, title, lines, total: r2(lines.reduce((s, x) => s + x.amount, 0)) };
    })
    .filter((g) => g.lines.length > 0);

  const change = r2(inPeriod.reduce((s, l) => s + n(l.amount), 0));
  let openingCash: number | null = null;
  let closingCash: number | null = null;
  const missing: Array<{ from: string; to: string }> = [];
  let coveredTo: string | null = null;
  for (const s of input.statements) if (!coveredTo || s.periodTo > coveredTo) coveredTo = s.periodTo;

  if (chains.length) {
    openingCash = 0;
    closingCash = 0;
    for (const chain of chains) {
      const first = chain[0];
      const last = chain[chain.length - 1];
      // Opening: the statement's opening balance plus its own lines before `from`.
      const before = input.lines
        .filter((l) => belongs(l, first) && l.postedOn >= first.periodFrom && l.postedOn < from)
        .reduce((s, l) => s + n(l.amount), 0);
      openingCash += first.periodFrom <= from ? n(first.openingBalance) + before : n(first.openingBalance);
      const after = input.lines
        .filter((l) => belongs(l, last) && l.postedOn > to && l.postedOn <= last.periodTo)
        .reduce((s, l) => s + n(l.amount), 0);
      closingCash += last.periodTo >= to ? n(last.closingBalance) - after : n(last.closingBalance);
      if (first.periodFrom > from) missing.push({ from, to: addDays(first.periodFrom, -1) });
      for (let i = 1; i < chain.length; i += 1) {
        const gapFrom = addDays(chain[i - 1].periodTo, 1);
        if (chain[i].periodFrom > gapFrom) missing.push({ from: gapFrom, to: addDays(chain[i].periodFrom, -1) });
      }
      if (last.periodTo < until) missing.push({ from: addDays(last.periodTo, 1), to: until });
    }
    openingCash = r2(openingCash);
    closingCash = r2(closingCash);
  } else {
    if (from <= until) missing.push({ from, to: until });
  }

  const workedOutClosing = openingCash == null ? null : r2(openingCash + change);
  return {
    groups,
    openingCash,
    closingCash,
    workedOutClosing,
    change,
    missing,
    matchesBank: closingCash != null && workedOutClosing != null && Math.abs(closingCash - workedOutClosing) < 0.5 && missing.length === 0,
    unsortedCount,
    coveredTo,
  };
}

/** Cash at bank on a day: closing balance walked back from the statement that covers it. */
export function bankBalanceOn(statements: BankStatementLike[], lines: BankLineLike[], asAt: string): { amount: number | null; coveredTo: string | null } {
  const byAccount = new Map<string, BankStatementLike[]>();
  for (const s of statements) byAccount.set(s.accountId, [...(byAccount.get(s.accountId) || []), s]);
  let total: number | null = null;
  let coveredTo: string | null = null;
  for (const list of byAccount.values()) {
    const upTo = list.filter((s) => s.periodFrom <= asAt).sort((a, b) => a.periodTo.localeCompare(b.periodTo));
    const s = upTo[upTo.length - 1];
    if (!s) continue;
    if (!coveredTo || s.periodTo > coveredTo) coveredTo = s.periodTo;
    const after = lines
      .filter((l) => belongs(l, s) && l.postedOn > asAt && l.postedOn <= s.periodTo)
      .reduce((sum, l) => sum + n(l.amount), 0);
    total = r2((total ?? 0) + (s.periodTo >= asAt ? n(s.closingBalance) - after : n(s.closingBalance)));
  }
  return { amount: total, coveredTo };
}
