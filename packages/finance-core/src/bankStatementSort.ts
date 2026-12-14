/**
 * Bank & Cards — decide what each statement line is (docs/bank-and-cards-plan.md §3.3–3.4).
 *
 * Roam never records a bill on its own: rules and bill matches only SUGGEST.
 * It links on its own only when the match is exact and safe:
 *   - a payout whose week is already confirmed with the same amount and bank date,
 *   - a company-paid fuel fill or a toll top-up with the same amount on the same day,
 *   - the two sides of a card payment (bank "payment to card" + card "payment received").
 */
import {
  friendlyDescription,
  guessKind,
  isGasCardTopupText,
  matchWords,
  ruleWords,
  round2,
  type StatementKind,
  type StatementLineStatus,
} from './bankStatementLines.ts';

export type SortLine = {
  id: string;
  accountId: string;
  postedOn: string;
  amount: number;
  description: string;
};

export type SortAccount = {
  id: string;
  kind: 'bank' | 'card';
  last4: string | null;
  nickname: string;
  /** Bank or card company, e.g. Sagicor (bank fees are paid to them). */
  bankName?: string | null;
  paidFromAccountId: string | null;
};

export type SortRule = {
  id: string;
  matchWords: string;
  action: 'record' | 'transfer' | 'ignore';
  category: string | null;
  vendorId: string | null;
  vendorName: string | null;
  vehicleIds: string[];
  transferAccountId: string | null;
};

export type BillCandidate = {
  id: string;
  date: string;
  amount: number;
  vendorName: string;
  description: string;
  paid: boolean;
};
export type FuelCandidate = { id: string; date: string; amount: number; plate: string };
export type TollCandidate = { id: string; date: string; amount: number };
/** Money put on the prepaid gas card (JAA), saved under Fuel → gas card. */
export type GasTopupCandidate = { id: string; date: string; amount: number };
export type ConfirmedWeek = {
  weekStartYmd: string;
  platform: string;
  amountReceived: number;
  bankDateYmd: string | null;
};
/** A line already saved on another account, for pairing card payments. */
export type OtherLine = SortLine & { status: StatementLineStatus };

export type LinkType = 'expense_doc' | 'fuel_entry' | 'toll_topup' | 'fuel_topup' | 'deposit_week' | 'transfer_line';

export type Suggestion =
  | {
      type: 'link';
      linkType: LinkType;
      linkId: string;
      title: string;
      detail: string;
      reasons: string[];
      /** More than one record fits: the owner must pick, never linked in bulk (RECON-01). */
      ambiguous?: boolean;
      /** The other records that also fit, nearest first. */
      others?: Array<{ linkId: string; title: string; detail: string }>;
    }
  | {
      type: 'record';
      source: 'rule' | 'bank_fee';
      ruleId: string | null;
      category: string;
      vendorId: string | null;
      vendorName: string | null;
      vehicleIds: string[];
    };

export type SortResult = {
  kind: StatementKind;
  status: StatementLineStatus;
  linkType: LinkType | null;
  linkId: string | null;
  ruleId: string | null;
  suggestion: Suggestion | null;
  /** Who decided: Roam matched it on its own. */
  decidedByRoam: boolean;
  /** Why it is not business, when Roam decided that itself. */
  reason?: string;
};

export type SortInput = {
  accounts: SortAccount[];
  rules: SortRule[];
  bills: BillCandidate[];
  fuel: FuelCandidate[];
  tolls: TollCandidate[];
  gasTopups?: GasTopupCandidate[];
  confirmedWeeks: ConfirmedWeek[];
  otherLines: OtherLine[];
};

export function daysApart(a: string, b: string): number {
  const ta = Date.parse(`${a}T12:00:00Z`);
  const tb = Date.parse(`${b}T12:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 999;
  return Math.round(Math.abs(ta - tb) / 86_400_000);
}

const sameMoney = (a: number, b: number) => Math.abs(round2(Math.abs(a)) - round2(Math.abs(b))) < 0.01;

/** A rule matches when every word of the rule is in the payment's words, in order. */
export function ruleMatches(rule: Pick<SortRule, 'matchWords'>, description: string): boolean {
  const want = matchWords(rule.matchWords);
  if (!want) return false;
  return (
    ` ${matchWords(description)} `.includes(` ${want} `) || ` ${ruleWords(description)} `.includes(` ${want} `)
  );
}

function vendorWordsMatch(vendorName: string, description: string): boolean {
  const v = matchWords(vendorName).split(' ').filter((w) => w.length >= 3);
  if (!v.length) return false;
  const d = ` ${matchWords(description)} `;
  return v.some((w) => d.includes(` ${w} `));
}

export const BANK_INTEREST_REASON = 'Bank interest, not fleet income';

function plain(kind: StatementKind, status: StatementLineStatus): SortResult {
  return { kind, status, linkType: null, linkId: null, ruleId: null, suggestion: null, decidedByRoam: false };
}

/** Sorts lines in order; links already used by an earlier line are not used again. */
export function sortStatementLines(lines: SortLine[], input: SortInput): Map<string, SortResult> {
  const out = new Map<string, SortResult>();
  const used = new Set<string>();
  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const take = (key: string) => {
    if (used.has(key)) return false;
    used.add(key);
    return true;
  };

  /**
   * Link on its own only when exactly one record fits (RECON-01). Two or more: suggest the nearest
   * and list the others, so the owner picks; nothing is taken.
   */
  type Cand = { key: string; linkId: string; date: string; title: string; detail: string };
  const matchOne = (lineId: string, kind: StatementKind, linkType: LinkType, postedOn: string, cands: Cand[]): boolean => {
    const free = cands.filter((c) => !used.has(c.key)).sort((a, b) => daysApart(a.date, postedOn) - daysApart(b.date, postedOn));
    if (!free.length) return false;
    if (free.length === 1) {
      used.add(free[0].key);
      out.set(lineId, { ...plain(kind, 'linked'), linkType, linkId: free[0].linkId, decidedByRoam: true });
      return true;
    }
    const [first, ...rest] = free;
    out.set(lineId, {
      ...plain(kind, 'suggested'),
      suggestion: {
        type: 'link',
        linkType,
        linkId: first.linkId,
        title: first.title,
        detail: first.detail,
        reasons: ['Same amount', `${free.length} records match: check it is this one`],
        ambiguous: true,
        others: rest.map((c) => ({ linkId: c.linkId, title: c.title, detail: c.detail })),
      },
    });
    return true;
  };

  for (const line of lines) {
    const kind = guessKind(line);
    const account = accountById.get(line.accountId);

    // 1. Rules the owner taught Roam (transfer / not business act at once; record only suggests).
    const rule = input.rules.find((r) => ruleMatches(r, line.description));
    if (rule && rule.action === 'ignore') {
      out.set(line.id, { ...plain(kind, 'not_business'), ruleId: rule.id, decidedByRoam: true });
      continue;
    }
    if (rule && rule.action === 'transfer') {
      out.set(line.id, {
        ...plain(kind === 'card_payment' ? kind : 'transfer', 'transfer'),
        ruleId: rule.id,
        linkType: rule.transferAccountId ? 'transfer_line' : null,
        decidedByRoam: true,
      });
      continue;
    }

    // 2. Payouts: link to a week that is already confirmed with this exact money.
    if (kind === 'payout') {
      const weeks = input.confirmedWeeks
        .filter(
          (w) =>
            sameMoney(w.amountReceived, line.amount) &&
            (w.bankDateYmd ? daysApart(w.bankDateYmd, line.postedOn) <= 1 : daysApart(w.weekStartYmd, line.postedOn) <= 10),
        )
        .map((w) => ({
          key: `week:${w.weekStartYmd}|${w.platform}`,
          linkId: `${w.weekStartYmd}|${w.platform}`,
          date: w.bankDateYmd || w.weekStartYmd,
          title: `${w.platform} payout, week of ${w.weekStartYmd}`,
          detail: w.platform,
        }));
      if (!matchOne(line.id, kind, 'deposit_week', line.postedOn, weeks)) out.set(line.id, plain(kind, 'to_review'));
      continue;
    }

    // 3. Card payments: pair with the other side on the linked account.
    if (kind === 'card_payment') {
      const pair = input.otherLines.find((o) => {
        if (o.accountId === line.accountId || !sameMoney(o.amount, line.amount)) return false;
        if (Math.sign(o.amount) === Math.sign(line.amount)) return false;
        if (daysApart(o.postedOn, line.postedOn) > 5) return false;
        const other = accountById.get(o.accountId);
        const linked =
          account?.paidFromAccountId === o.accountId ||
          other?.paidFromAccountId === line.accountId ||
          (other?.last4 ? line.description.includes(other.last4) : false) ||
          (account?.last4 ? o.description.includes(account.last4) : false);
        return linked && take(`line:${o.id}`);
      });
      if (pair) {
        out.set(line.id, { ...plain(kind, 'transfer'), linkType: 'transfer_line', linkId: pair.id, decidedByRoam: true });
        continue;
      }
      const target = input.accounts.find(
        (a) => a.id !== line.accountId && a.kind === 'card' && a.last4 && line.description.includes(a.last4),
      );
      if (target && line.amount < 0) {
        out.set(line.id, { ...plain(kind, 'transfer'), decidedByRoam: true });
        continue;
      }
    }

    if (line.amount > 0) {
      // Bank interest is the bank paying the owner, not fleet income.
      if (friendlyDescription(line.description) === 'Interest') {
        out.set(line.id, { ...plain(kind, 'not_business'), decidedByRoam: true, reason: BANK_INTEREST_REASON });
      } else {
        out.set(line.id, plain(kind, 'to_review'));
      }
      continue;
    }

    const spend = Math.abs(line.amount);

    // 4. Fuel fill paid by the company, same money, same day (±1).
    const fuelFits = input.fuel
      .filter((f) => sameMoney(f.amount, spend) && daysApart(f.date, line.postedOn) <= 1)
      .map((f) => ({ key: `fuel:${f.id}`, linkId: f.id, date: f.date, title: `Fuel fill ${f.date}`, detail: f.plate }));
    if (matchOne(line.id, kind, 'fuel_entry', line.postedOn, fuelFits)) continue;

    // 5. Toll tag top-up, same money, within 3 days.
    const tollFits = input.tolls
      .filter((t) => sameMoney(t.amount, spend) && daysApart(t.date, line.postedOn) <= 3)
      .map((t) => ({ key: `toll:${t.id}`, linkId: t.id, date: t.date, title: `Toll tag top-up ${t.date}`, detail: '' }));
    if (matchOne(line.id, kind, 'toll_topup', line.postedOn, tollFits)) continue;

    // 5b. Gas card (JAA) top-up already saved, same money, within 3 days.
    if (isGasCardTopupText(line.description)) {
      const gasFits = (input.gasTopups || [])
        .filter((g) => sameMoney(g.amount, spend) && daysApart(g.date, line.postedOn) <= 3)
        .map((g) => ({ key: `gas:${g.id}`, linkId: g.id, date: g.date, title: `Gas card top-up ${g.date}`, detail: '' }));
      if (matchOne(line.id, kind, 'fuel_topup', line.postedOn, gasFits)) continue;
      // Not saved yet: never suggest an expense for it (the fills are the spending).
      out.set(line.id, plain(kind, 'to_review'));
      continue;
    }

    // 6. A bill already in Expense Hub: suggest, the owner links.
    const bill = input.bills.find(
      (b) => sameMoney(b.amount, spend) && daysApart(b.date, line.postedOn) <= 5 && !used.has(`bill:${b.id}`),
    );
    if (bill) {
      used.add(`bill:${bill.id}`);
      const reasons = ['Same amount'];
      if (bill.date === line.postedOn) reasons.push('Same day');
      else reasons.push(`${daysApart(bill.date, line.postedOn)} days apart`);
      if (vendorWordsMatch(bill.vendorName, line.description)) reasons.push('Same vendor');
      out.set(line.id, {
        ...plain(kind, 'suggested'),
        suggestion: {
          type: 'link',
          linkType: 'expense_doc',
          linkId: bill.id,
          title: bill.description || bill.vendorName || 'Bill',
          detail: bill.vendorName,
          reasons,
        },
      });
      continue;
    }

    // 7. A rule that records: suggest the bill it would make.
    if (rule && rule.action === 'record' && rule.category) {
      out.set(line.id, {
        ...plain(kind, 'suggested'),
        ruleId: rule.id,
        suggestion: {
          type: 'record',
          source: 'rule',
          ruleId: rule.id,
          category: rule.category,
          vendorId: rule.vendorId,
          vendorName: rule.vendorName,
          vehicleIds: rule.vehicleIds,
        },
      });
      continue;
    }

    // 8. Bank charges: suggest "Bank fees".
    if (kind === 'bank_fee') {
      out.set(line.id, {
        ...plain(kind, 'suggested'),
        suggestion: {
          type: 'record',
          source: 'bank_fee',
          ruleId: null,
          category: 'Bank fees',
          vendorId: null,
          vendorName: account?.bankName || (account?.nickname ? account.nickname.split(' ')[0] : null),
          vehicleIds: [],
        },
      });
      continue;
    }

    out.set(line.id, plain(kind, 'to_review'));
  }
  return out;
}
