/**
 * Financial statements — Cash Flow (docs/financial-statements-plan.md §3.3, FS-08).
 *
 * A statement is only a list to pick fleet lines from: only the lines you keep in Bank & Cards
 * count. Its own opening and closing balances are never used, and Not business lines never exist here.
 * Cash = the cash at bank you entered for the day your books start + the lines you kept since.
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
  /** The bill's category when the line paid a bill (lower case). */
  category?: string | null;
  /** How many bank lines this row adds up (rows from the database are already summed). */
  count?: number;
};

export type BankStatementLike = {
  id?: string | null;
  accountId: string;
  periodFrom: string;
  periodTo: string;
  /** What the upload was off by when its lines were added up (0 = it adds up). */
  offBy?: number | null;
};

export type CashFlowGroupKey = 'running' | 'equipment' | 'loans' | 'tax' | 'loanYou' | 'unsorted';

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
  /** Statements in the period whose opening + lines ≠ closing (a line is missing or doubled). */
  untied: Array<{ accountId: string; periodFrom: string; periodTo: string; off: number }>;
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
  driver_transfer: 'Money drivers paid in',
  driver_return: 'Extra money given back to drivers',
  fuel_topup: 'Gas card top-ups',
  toll_topup: 'Toll tag top-ups',
  driver_paid: 'Driver pay paid out',
  driver_payout: 'Driver pay paid out',
  expense_doc: 'Bills paid',
  maintenance: 'Repairs paid',
  // Deposits taken and given back are in here too: they are the renter's, never income.
  rental_money: 'Rental money, deposits included',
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
function coverFor(statements: BankStatementLike[], from: string, to: string) {
  const byAccount = new Map<string, BankStatementLike[]>();
  for (const s of statements) {
    if (s.periodTo < from || s.periodFrom > to) continue;
    byAccount.set(s.accountId, [...(byAccount.get(s.accountId) || []), s]);
  }
  return [...byAccount.values()].map((list) => list.sort((a, b) => a.periodFrom.localeCompare(b.periodFrom)));
}

/** Lines you kept for the fleet in Bank & Cards. Not business and not-sorted-yet lines are never money here. */
export const KEPT_BANK_STATUSES = new Set(['linked', 'recorded', 'income', 'transfer']);

export function isKept(l: { status?: string }): boolean {
  return KEPT_BANK_STATUSES.has(String(l.status || ''));
}

/**
 * The fleet's cash on a day: the cash at bank you entered for the day your books start, plus
 * every bank line you kept from that day on. The statement's own balances are never used:
 * the account can hold money that is not the fleet's.
 */
export function keptCashOn(
  lines: Array<{ postedOn: string; amount: number; status?: string }>,
  booksStart: string,
  openingAtStart: number,
  asAt: string,
): number {
  if (asAt < booksStart) return r2(n(openingAtStart));
  return r2(n(openingAtStart) + lines.filter((l) => isKept(l) && l.postedOn >= booksStart && l.postedOn <= asAt).reduce((s, l) => s + n(l.amount), 0));
}

export function buildCashFlow(input: {
  from: string;
  to: string;
  statements: BankStatementLike[];
  lines: BankLineLike[];
  /** Days after today are never reported as a missing statement. */
  today?: string;
  /** The day your books start: lines before it are not counted. */
  booksStart: string;
  /** Cash at bank you entered for the day your books start (Set up). */
  openingAtStart: number;
}): CashFlowStatement {
  const { from, to, booksStart } = input;
  const until = input.today && input.today < to ? input.today : to;
  const chains = coverFor(input.statements, from, to);
  const countFrom = from > booksStart ? from : booksStart;
  const inPeriod = input.lines.filter((l) => l.postedOn >= countFrom && l.postedOn <= to);

  const buckets = new Map<string, { group: CashFlowGroupKey; label: string; note: string | null; amount: number; count: number }>();
  const add = (group: CashFlowGroupKey, label: string, note: string | null, amount: number, count: number) => {
    const key = `${group}:${label}`;
    const b = buckets.get(key) || { group, label, note, amount: 0, count: 0 };
    b.amount += amount;
    b.count += count;
    buckets.set(key, b);
  };
  let unsortedCount = 0;
  let change = 0;
  for (const l of inPeriod) {
    const amount = n(l.amount);
    const count = Math.max(1, Math.round(n(l.count ?? 1)));
    if (!SORTED.has(l.status)) {
      // Not kept yet: counted only once you keep it in Bank & Cards.
      unsortedCount += count;
      continue;
    }
    if (!isKept(l)) continue; // Not business: not fleet money, never used.
    change += amount;
    // Cars, loans and tax are not running costs: each gets its own group (FS-08 / TAX-04).
    const cat = String(l.category || '').toLowerCase();
    if (l.status === 'transfer') add('loanYou', 'Transfers between your accounts', null, amount, count);
    else if (/vehicle payment|car loan|loan/.test(cat)) add('loans', 'Car loan payments', null, amount, count);
    else if (/vehicle purchase|car purchase|equipment/.test(cat)) add('equipment', 'Cars and equipment bought', null, amount, count);
    else if (/tax payment/.test(cat)) add('tax', 'Tax paid', null, amount, count);
    else add('running', runningLabel(l), null, amount, count);
  }
  change = r2(change);

  const order: Array<{ key: CashFlowGroupKey; title: string }> = [
    { key: 'running', title: 'Running the cars' },
    { key: 'equipment', title: 'Cars and equipment' },
    { key: 'loans', title: 'Car loans' },
    { key: 'tax', title: 'Tax' },
    { key: 'loanYou', title: 'Transfers' },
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

  // Which part of the period has no statement uploaded (lines there cannot be kept yet).
  const missing: Array<{ from: string; to: string }> = [];
  let coveredTo: string | null = null;
  for (const s of input.statements) if (!coveredTo || s.periodTo > coveredTo) coveredTo = s.periodTo;
  if (chains.length) {
    for (const chain of chains) {
      const first = chain[0];
      const last = chain[chain.length - 1];
      if (first.periodFrom > from) missing.push({ from, to: addDays(first.periodFrom, -1) });
      for (let i = 1; i < chain.length; i += 1) {
        const gapFrom = addDays(chain[i - 1].periodTo, 1);
        if (chain[i].periodFrom > gapFrom) missing.push({ from: gapFrom, to: addDays(chain[i].periodFrom, -1) });
      }
      if (last.periodTo < until) missing.push({ from: addDays(last.periodTo, 1), to: until });
    }
  } else if (from <= until) {
    missing.push({ from, to: until });
  }

  // Whether a statement added up (opening + all its lines = closing) was worked out when it was
  // uploaded: only the fleet's own lines are kept after that (FS-02).
  const untied = chains.flat()
    .map((s) => ({ accountId: s.accountId, periodFrom: s.periodFrom, periodTo: s.periodTo, off: r2(n(s.offBy)) }))
    .filter((s) => Math.abs(s.off) > 0.01);

  const openingCash = keptCashOn(input.lines, booksStart, input.openingAtStart, addDays(from, -1));
  const closingCash = r2(openingCash + change);
  return {
    groups,
    openingCash,
    closingCash,
    workedOutClosing: closingCash,
    change,
    missing,
    matchesBank: missing.length === 0 && unsortedCount === 0 && untied.length === 0,
    untied,
    unsortedCount,
    coveredTo,
  };
}
