/**
 * Nightly fuel drift check (public.fuel_drift_status). Turns each finding into one plain line.
 * week_mismatch: report driver share vs books (driver-share offsets) vs driver wallet deductions.
 * week_end: a fuel week that is not 7 days long. month_mismatch: booked fuel vs countable fills.
 */
import { formatFuelMoney } from '../../utils/formatFuelMoney';

export type FuelDriftFinding =
  | { kind: 'week_mismatch'; weekStart: string; weekEnd: string; report: number; books: number; wallet: number }
  | { kind: 'week_end'; weekStart: string; weekEnd: string | null; status?: string }
  | { kind: 'month_mismatch'; month: string; booked: number; countable: number };

export type FuelDriftStatus = {
  checkedAt: string | null;
  weeksFrom?: string;
  weeksChecked?: number;
  monthsChecked?: number;
  mismatchCount?: number;
  findings?: FuelDriftFinding[];
  error?: string | null;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(ymd: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? '');
  if (!m) return ymd ?? '—';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
}

export function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

const money = (n: number) => formatFuelMoney(Number(n) || 0, 2);

export function findingLine(f: FuelDriftFinding): { title: string; detail: string } {
  switch (f.kind) {
    case 'week_mismatch':
      return {
        title: `Week of ${shortDate(f.weekStart)} – ${shortDate(f.weekEnd)}`,
        detail: `Report driver share ${money(f.report)} · books ${money(f.books)} · driver wallets ${money(f.wallet)}`,
      };
    case 'week_end':
      return {
        title: `Week of ${shortDate(f.weekStart)}`,
        detail: `Ends ${shortDate(f.weekEnd)} — a fuel week must run 7 days (Mon–Sun)`,
      };
    case 'month_mismatch':
      return {
        title: monthLabel(f.month),
        detail: `Fuel booked ${money(f.booked)} · fuel fills ${money(f.countable)} · off by ${money(Math.abs(f.booked - f.countable))}`,
      };
    default:
      return { title: 'Fuel check', detail: 'Numbers do not match' };
  }
}

/** How far one finding is out; null when it isn't about money. */
function offBy(f: FuelDriftFinding): number | null {
  if (f.kind === 'month_mismatch') return Math.abs(f.booked - f.countable);
  if (f.kind === 'week_mismatch') return Math.max(f.report, f.books, f.wallet) - Math.min(f.report, f.books, f.wallet);
  return null;
}

/** The alert's own words. One finding: how much. Several are only counted: a week and its month can be the same money. */
export function mismatchTitle(findings: FuelDriftFinding[]): string {
  const one = findings.length === 1 ? offBy(findings[0]) : null;
  return one ? `Fuel is off by ${money(one)}` : `Fuel numbers don't match (${findings.length})`;
}

/** Last run older than this means the nightly job stopped. */
export const FUEL_DRIFT_STALE_HOURS = 48;

export function isStale(checkedAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!checkedAt) return false;
  const t = Date.parse(checkedAt);
  if (!Number.isFinite(t)) return false;
  return now.getTime() - t > FUEL_DRIFT_STALE_HOURS * 3600_000;
}

/** What the banner should show: nothing, a mismatch list, a failed run, or a stopped job. */
export function bannerState(s: FuelDriftStatus | undefined, now: Date = new Date()):
  'hidden' | 'mismatch' | 'error' | 'stale' {
  if (!s || !s.checkedAt) return 'hidden';
  if (s.error) return 'error';
  if ((s.findings?.length ?? 0) > 0) return 'mismatch';
  if (isStale(s.checkedAt, now)) return 'stale';
  return 'hidden';
}
