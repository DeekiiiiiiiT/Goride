/** Wording helpers for Pull from T-Tag. Day keys are YYYY-MM-DD (Jamaica calendar days). */
import type { TollTag } from '../../../types/vehicle';
import type { TtagPullStatus } from '../../../services/ttagPullApi';

const JA = 'America/Jamaica';

function dayDate(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Sun 14 Dec" */
export function dayLabel(ymd: string | null | undefined): string {
  const d = ymd ? dayDate(ymd) : null;
  if (!d) return '';
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d);
}

/** "Mon 15 – Sun 21 Dec 2025" (or "Sun 30 Nov – Sat 6 Dec 2025" across months). */
export function rangeLabel(days: string[]): string {
  const sorted = [...days].filter(Boolean).sort();
  if (!sorted.length) return '';
  const a = dayDate(sorted[0]);
  const b = dayDate(sorted[sorted.length - 1]);
  if (!a || !b) return '';
  const year = new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: 'UTC' }).format(b);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const left = new Intl.DateTimeFormat('en-GB', sameMonth
    ? { weekday: 'short', day: 'numeric', timeZone: 'UTC' }
    : { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(a);
  const right = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(b);
  return sorted.length === 1 ? `${right} ${year}` : `${left} – ${right} ${year}`;
}

/** "15–16 Dec" for a short list of days (first–last). */
export function shortDayRange(days: string[]): string {
  const sorted = [...days].filter(Boolean).sort();
  if (!sorted.length) return '';
  const a = dayDate(sorted[0]);
  const b = dayDate(sorted[sorted.length - 1]);
  if (!a || !b) return '';
  const fmt = (d: Date, month: boolean) =>
    new Intl.DateTimeFormat('en-GB', month ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', timeZone: 'UTC' }).format(d);
  if (sorted.length === 1) return fmt(b, true);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth();
  return `${fmt(a, !sameMonth)}–${fmt(b, true)}`;
}

/** "10:18 AM" today, "tomorrow 12:00 AM", or "Tue 23 Dec, 9:00 AM" (Jamaica time). */
export function whenLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: JA }).format(d);
  const dayKey = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: JA }).format(x);
  const today = dayKey(new Date());
  const tomorrow = dayKey(new Date(Date.now() + 86_400_000));
  if (dayKey(d) === today) return time;
  if (dayKey(d) === tomorrow) return `tomorrow ${time}`;
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: JA }).format(d);
  return `${day}, ${time}`;
}

/** "20 Dec 11:41" (Jamaica time) for when T-Tag showed a balance. */
export function stampLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: JA }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: JA }).format(d);
  return `${day} ${time}`;
}

/** J$2,179 (no cents when whole). */
export function jmd(amount: number): string {
  const whole = Math.abs(amount % 1) < 0.005;
  const text = new Intl.NumberFormat('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(Math.abs(amount));
  return `${amount < 0 ? '−' : ''}J$${text}`;
}

export const isTtag = (tag: Pick<TollTag, 'provider'>) => tag.provider === 'T-Tag';

/** A pulled T-Tag balance counts as current for this long (same as the ledger's stale mark). */
const TTAG_BALANCE_FRESH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The balance to judge a tag by. A T-Tag tag uses T-Tag's own figure when it was read in
 * the last 7 days (or Roam has no balance); every other case uses Roam's ledger balance.
 * Other providers' manual balance checks never change the chips.
 */
export function effectiveTagBalance(tag: TollTag, now = Date.now()): number | null {
  const ledger = tag.lastCalculatedBalance ?? null;
  if (!isTtag(tag)) return ledger;
  const provider = tag.providerBalance ?? null;
  if (provider == null) return ledger;
  if (ledger == null) return provider;
  const providerAt = tag.providerBalanceDate ? Date.parse(tag.providerBalanceDate) : NaN;
  if (Number.isFinite(providerAt) && now - providerAt <= TTAG_BALANCE_FRESH_MS) return provider;
  return ledger;
}

/** Status strip / card wording. Returns null while loading. */
export function statusSentence(status: TtagPullStatus | null): { lead: string; ready: boolean } | null {
  if (!status) return null;
  if (!status.fleetPulledUpTo) return { lead: 'Never pulled from T-Tag.', ready: false };
  return { lead: `T-Tag pulled up to ${dayLabel(status.fleetPulledUpTo)}.`, ready: Boolean(status.lastWeekReady) };
}

/** Grey-button reason under Pull from T-Tag, first that applies. */
export function disabledReasonText(status: TtagPullStatus | null): string | null {
  const b = status?.buttonState;
  if (!b || b.canPull || b.hidden) return null;
  switch (b.disabledReason) {
    case 'paused':
      return 'T-Tag pulls are paused';
    case 'running': {
      const r = b.running ?? status?.running;
      const by = r?.startedBy && !/^[0-9a-f-]{36}$/i.test(r.startedBy) ? `, started by ${r.startedBy}` : '';
      const at = r?.startedAt ? ` at ${whenLabel(r.startedAt)}` : '';
      return `Pull running${by}${at}`;
    }
    case 'no_tags':
      return 'Add a T-Tag tag first.';
    case 'limit': {
      const next = whenLabel(b.nextAllowedAt ?? status?.nextAllowedAt);
      return next ? `Next pull available at ${next}` : 'Pull limit reached';
    }
    default:
      return null;
  }
}

export const TTAG_INFO_TIP = 'Roam reads your tolls, top-ups and balance from your T-Tag account. Only tags added here are read.';
