/**
 * Scan service papers on the driver's phone (docs/service-papers-scan-plan.md D1–D5) — words and rules, no React.
 * Exact copy from docs/stitch/service-papers-driver-prompt.txt ("FOR CLAUDE" section). Do not reword.
 * The phone never shows an amount read from the paper: the driver types one number only, what he paid.
 */

export type PaidAnswer = 'fleet' | 'all' | 'part' | 'unsure';
export type PaidMethod = 'cash' | 'card' | 'transfer';
export type PaperChip = 'sent' | 'checking' | 'logged' | 'needs_page' | 'rejected' | 'joined' | 'waiting_signal';

export type MyPaper = {
  id: string;
  captureId: string | null;
  sentAt: string;
  plate: string | null;
  shop: string | null;
  serviceDate: string | null;
  pages: number;
  chip: PaperChip;
  reason: string | null;
  answer: PaidAnswer;
  paidAmount: number | null;
  canFixPaid: boolean;
  canAddPage: boolean;
  paybackState: string;
  paybackAmount: number | null;
  /** Still on the phone (no signal yet). */
  local?: boolean;
  firstPageUrl?: string | null;
  total?: number | null;
  jobs?: string[];
};

export const ANSWER_WORDS: Record<PaidAnswer, string> = {
  fleet: 'The fleet paid the shop',
  all: 'I paid all of it',
  part: 'I paid part of it',
  unsure: "I'm not sure",
};

export const METHOD_WORDS: Record<PaidMethod, string> = { cash: 'Cash', card: 'My own card', transfer: 'Bank transfer' };

export const CHIP_WORDS: Record<PaperChip, string> = {
  sent: 'Sent',
  checking: 'Fleet is checking',
  logged: 'Logged',
  needs_page: 'Needs another page',
  rejected: 'Not accepted',
  joined: 'Same bill as one already sent',
  waiting_signal: 'Waiting for signal',
};

/** Green Logged; amber checking / needs a page; red Not accepted; grey Sent, Waiting for signal, Same bill. */
export const CHIP_CLASS: Record<PaperChip, string> = {
  sent: 'border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] text-[var(--ck-text)]',
  checking: 'border border-[var(--ck-gold)] bg-transparent text-[var(--ck-gold)]',
  logged: 'border border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] text-[var(--ck-accent)]',
  needs_page: 'border border-[var(--ck-gold)] bg-transparent text-[var(--ck-gold)]',
  rejected: 'border border-[var(--ck-danger-border)] bg-transparent text-[var(--ck-danger)]',
  joined: 'border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] text-[var(--ck-text)]',
  waiting_signal: 'border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] text-[var(--ck-text)]',
};

export const DOT_CLASS: Record<PaperChip, string> = {
  sent: 'bg-[var(--ck-raised-border)]',
  checking: 'bg-[var(--ck-gold)]',
  logged: 'bg-[var(--ck-primary)]',
  needs_page: 'bg-[var(--ck-gold)]',
  rejected: 'bg-[var(--ck-danger)]',
  joined: 'bg-[var(--ck-raised-border)]',
  waiting_signal: 'bg-[var(--ck-raised-border)]',
};

export function shortDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function jmd(n: number): string {
  return `J$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** "J$5,000.00" typed with commas / spaces → 5000. null when not a positive amount. */
export function readPaidAmount(text: string): number | null {
  const n = Number(String(text).replace(/[^0-9.]/g, ''));
  if (!String(text).trim() || !Number.isFinite(n) || n <= 0 || n > 10_000_000) return null;
  return Math.round(n * 100) / 100;
}

/** D3: "Done" works with no amount only for "The fleet paid the shop" and "I'm not sure". */
export function paidProblem(answer: PaidAnswer, amountText: string): string | null {
  if (answer === 'fleet' || answer === 'unsure') return null;
  return readPaidAmount(amountText) == null ? 'Type how much you paid.' : null;
}

/** D2 answer row: "I paid part of it · J$5,000.00". */
export function answerRow(answer: PaidAnswer, amount: number | null): string {
  if ((answer === 'all' || answer === 'part') && amount != null) {
    return `${ANSWER_WORDS[answer]} · J$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return ANSWER_WORDS[answer];
}

/** D4: "3 pages · I paid part of it". */
export function sentSummary(pageCount: number, answer: PaidAnswer): string {
  return `${pageCount === 1 ? '1 page' : `${pageCount} pages`} · ${ANSWER_WORDS[answer]}`;
}

/** D1 status row: "Sent 3 Dec · Fleet is checking" (the newest paper only). */
export function statusRow(p: Pick<MyPaper, 'sentAt' | 'chip'>): string {
  return `Sent ${shortDay(p.sentAt)} · ${CHIP_WORDS[p.chip]}`;
}

/** D5 open paper, Logged: "You paid J$5,000 — it goes into your settlement." */
export function paybackLine(p: Pick<MyPaper, 'chip' | 'paybackAmount' | 'paidAmount' | 'answer'>): string | null {
  if (p.chip !== 'logged') return null;
  const amount = p.paybackAmount ?? (p.answer === 'all' || p.answer === 'part' ? p.paidAmount : null);
  return amount && amount > 0 ? `You paid ${jmd(amount)} — it goes into your settlement.` : null;
}

export function asMyPaper(r: Record<string, unknown>): MyPaper {
  const chip = String(r.chip ?? 'sent') as PaperChip;
  return {
    id: String(r.id),
    captureId: (r.captureId as string | null) ?? null,
    sentAt: String(r.sentAt ?? ''),
    plate: (r.plate as string | null) ?? null,
    shop: (r.shop as string | null) ?? null,
    serviceDate: (r.serviceDate as string | null) ?? null,
    pages: Number(r.pages) || 0,
    chip: chip in CHIP_WORDS ? chip : 'sent',
    reason: (r.reason as string | null) ?? null,
    answer: (['fleet', 'all', 'part', 'unsure'].includes(String(r.answer)) ? r.answer : 'fleet') as PaidAnswer,
    paidAmount: r.paidAmount == null ? null : Number(r.paidAmount),
    canFixPaid: r.canFixPaid === true,
    canAddPage: r.canAddPage === true,
    paybackState: String(r.paybackState ?? 'none'),
    paybackAmount: r.paybackAmount == null ? null : Number(r.paybackAmount),
    ...paperExtras(r),
  };
}

/** D5 extra fields from GET /service-papers/mine (total + jobs come only once the fleet logged it). */
export function paperExtras(r: Record<string, unknown>): { firstPageUrl: string | null; total: number | null; jobs: string[] } {
  return {
    firstPageUrl: typeof r.firstPageUrl === 'string' ? r.firstPageUrl : null,
    total: r.total == null ? null : Number(r.total),
    jobs: Array.isArray(r.jobs) ? r.jobs.map(String) : [],
  };
}

export function longDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function pagesWord(n: number): string {
  return n === 1 ? '1 page' : `${n} pages`;
}
