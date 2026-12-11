/**
 * Roam Fleet Reports — periods (docs/reports-dashboard-review.md).
 *
 * One place for: the period a report covers (week Mon–Sun, month, quarter, year,
 * custom), the period it is compared with, the 6-period trend, plain-word labels,
 * and when a scheduled email is next sent. Used by the Reports screen, the
 * fleet-ops report routes, the PDF/CSV export and the email job, so they always
 * agree. All dates are YYYY-MM-DD calendar days; no time zones in the maths.
 */

export type ReportPeriodKind = 'week' | 'month' | 'quarter' | 'year' | 'custom';

export type ReportPeriod = {
  kind: ReportPeriodKind;
  /** First day (YYYY-MM-DD). */
  from: string;
  /** Last day (YYYY-MM-DD), never after today for a period still running. */
  to: string;
  /** Last day of the full period (end of month, Sunday, …). */
  fullTo: string;
};

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function toDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  const d = toDate(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}

export function addMonths(ymd: string, months: number): string {
  const d = toDate(ymd);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fmt(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}

function monthStart(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

function monthEnd(ymd: string): string {
  return addDays(addMonths(monthStart(ymd), 1), -1);
}

function weekStart(ymd: string): string {
  const dow = toDate(ymd).getUTCDay(); // 0 Sun … 6 Sat
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}

function quarterStart(ymd: string): string {
  const m = Number(ymd.slice(5, 7));
  const qm = Math.floor((m - 1) / 3) * 3 + 1;
  return `${ymd.slice(0, 4)}-${String(qm).padStart(2, '0')}-01`;
}

function minYmd(a: string, b: string): string {
  return a < b ? a : b;
}

/** The period of `kind` that contains `anchor`, cut at `today`. */
export function periodContaining(kind: Exclude<ReportPeriodKind, 'custom'>, anchor: string, today: string): ReportPeriod {
  let from: string;
  let fullTo: string;
  if (kind === 'week') {
    from = weekStart(anchor);
    fullTo = addDays(from, 6);
  } else if (kind === 'month') {
    from = monthStart(anchor);
    fullTo = monthEnd(anchor);
  } else if (kind === 'quarter') {
    from = quarterStart(anchor);
    fullTo = addDays(addMonths(from, 3), -1);
  } else {
    from = `${anchor.slice(0, 4)}-01-01`;
    fullTo = `${anchor.slice(0, 4)}-12-31`;
  }
  return { kind, from, to: minYmd(fullTo, today), fullTo };
}

export function customPeriod(from: string, to: string): ReportPeriod {
  const a = from <= to ? from : to;
  const b = from <= to ? to : from;
  return { kind: 'custom', from: a, to: b, fullTo: b };
}

/** Rebuild a period from the URL (?period=month&from=…&to=…). */
export function periodFromParams(kind: string | null | undefined, from: string, to: string, today: string): ReportPeriod {
  if (!YMD_RE.test(from)) return periodContaining('month', addMonths(today, -1), today);
  if (kind === 'week' || kind === 'month' || kind === 'quarter' || kind === 'year') {
    return periodContaining(kind, from, today);
  }
  if (!YMD_RE.test(to)) return periodContaining('month', from, today);
  return customPeriod(from, to);
}

/** Step back (-1) or forward (+1) by one period of the same kind. */
export function shiftPeriod(p: ReportPeriod, step: number, today: string): ReportPeriod {
  if (p.kind === 'custom') {
    const len = daysBetween(p.from, p.to) + 1;
    const from = addDays(p.from, step * len);
    return customPeriod(from, addDays(from, len - 1));
  }
  const anchor =
    p.kind === 'week' ? addDays(p.from, step * 7)
      : p.kind === 'month' ? addMonths(p.from, step)
        : p.kind === 'quarter' ? addMonths(p.from, step * 3)
          : addMonths(p.from, step * 12);
  return periodContaining(p.kind, anchor, today);
}

/**
 * The period a report is compared with: the one before, cut to the same number of
 * days when the current one is still running (1–10 Dec is compared with 1–10 Nov).
 */
export function comparePeriod(p: ReportPeriod, today: string): ReportPeriod {
  const prev = shiftPeriod(p, -1, today);
  if (p.kind === 'custom' || p.to === p.fullTo) return prev;
  const ran = daysBetween(p.from, p.to);
  return { ...prev, to: minYmd(prev.fullTo, addDays(prev.from, ran)) };
}

/** The last `count` periods ending with `p` (oldest first), for trend lines. */
export function trendPeriods(p: ReportPeriod, count: number, today: string): ReportPeriod[] {
  const out: ReportPeriod[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(i === 0 ? p : shiftPeriod(p, -i, today));
  return out;
}

/** The months of the year `p` is in, up to today (Year end tab). */
export function monthsOfYear(year: string, today: string): ReportPeriod[] {
  const out: ReportPeriod[] = [];
  for (let m = 1; m <= 12; m++) {
    const from = `${year}-${String(m).padStart(2, '0')}-01`;
    if (from > today) break;
    out.push(periodContaining('month', from, today));
  }
  return out;
}

/** Mondays of the weeks that start inside the period (the weeks that get closed). */
export function weekStartsIn(from: string, to: string): string[] {
  const out: string[] = [];
  let cursor = weekStart(from);
  if (cursor < from) cursor = addDays(cursor, 7);
  // 3 years of weeks (the Periods list for years) is about 157.
  for (let i = 0; i < 200 && cursor <= to; i++) {
    out.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return out;
}

// ── Words ────────────────────────────────────────────────────────────────

function parts(ymd: string) {
  const d = toDate(ymd);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: DAY[d.getUTCDay()] };
}

/** "Tue 1 Dec" */
export function dayLabel(ymd: string): string {
  const p = parts(ymd);
  return `${p.dow} ${p.d} ${MON[p.m]}`;
}

/** "Sun 1 Nov – Mon 30 Nov 2026" */
export function rangeLabel(from: string, to: string): string {
  const a = parts(from);
  const b = parts(to);
  return `${a.dow} ${a.d} ${MON[a.m]}${a.y !== b.y ? ` ${a.y}` : ''} – ${b.dow} ${b.d} ${MON[b.m]} ${b.y}`;
}

/** "Nov" — short name for chart axes. */
export function shortPeriodLabel(p: ReportPeriod): string {
  const a = parts(p.from);
  if (p.kind === 'month') return MON[a.m];
  if (p.kind === 'year') return String(a.y);
  if (p.kind === 'quarter') return `Q${Math.floor(a.m / 3) + 1}`;
  return `${a.d} ${MON[a.m]}`;
}

/** "November 2026", "Week of Mon 23 Nov", "Q4 2026", "2026 so far", "Custom dates". */
export function periodTitle(p: ReportPeriod): string {
  const a = parts(p.from);
  const running = p.to !== p.fullTo;
  if (p.kind === 'month') return `${MONTH[a.m]} ${a.y}`;
  if (p.kind === 'week') return `Week of ${dayLabel(p.from)}`;
  if (p.kind === 'quarter') return `Q${Math.floor(a.m / 3) + 1} ${a.y}`;
  if (p.kind === 'year') return running ? `${a.y} so far` : String(a.y);
  return 'Custom dates';
}

/** "October 2026", "2025", "the week before" — for "Compared with …". */
export function compareTitle(p: ReportPeriod): string {
  if (p.kind === 'custom') return rangeLabel(p.from, p.to);
  if (p.kind === 'year') return String(parts(p.from).y);
  return periodTitle({ ...p, to: p.fullTo });
}

// ── Scheduled emails ────────────────────────────────────────────────────

export type ScheduleFrequency = 'weekly' | 'monthly' | 'quarterly' | 'once';

export type ScheduleTiming = {
  frequency: ScheduleFrequency;
  /** weekly: 1 Mon … 7 Sun. monthly/quarterly: day of month 1–28. */
  sendDay: number | null;
  /** once: the day to send. */
  sendDate: string | null;
  /** "07:00" local time. */
  sendTime: string;
  covers: 'previous' | 'year_to_date';
};

/** Jamaica keeps UTC−5 all year (no daylight saving). */
export const JAMAICA_UTC_OFFSET_HOURS = -5;

function localToUtcIso(ymd: string, hhmm: string): string {
  const [h, m] = (hhmm || '07:00').split(':').map(Number);
  const d = toDate(ymd);
  d.setUTCHours((h || 0) - JAMAICA_UTC_OFFSET_HOURS, m || 0, 0, 0);
  return d.toISOString();
}

/** Local Jamaica calendar day of an instant. */
export function jamaicaDay(nowIso: string): string {
  const d = new Date(nowIso);
  d.setUTCHours(d.getUTCHours() + JAMAICA_UTC_OFFSET_HOURS);
  return d.toISOString().slice(0, 10);
}

/** Next send time (UTC ISO) strictly after `afterIso`, or null when a one-off already went. */
export function nextRunAt(t: ScheduleTiming, afterIso: string): string | null {
  const after = new Date(afterIso).getTime();
  const startDay = jamaicaDay(afterIso);
  if (t.frequency === 'once') {
    if (!t.sendDate || !YMD_RE.test(t.sendDate)) return null;
    const at = localToUtcIso(t.sendDate, t.sendTime);
    return new Date(at).getTime() > after ? at : null;
  }
  for (let i = 0; i < 400; i++) {
    const day = addDays(startDay, i);
    const dt = toDate(day);
    let hit = false;
    if (t.frequency === 'weekly') {
      const dow = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
      hit = dow === (t.sendDay || 1);
    } else {
      const dom = Math.min(28, Math.max(1, t.sendDay || 1));
      hit = dt.getUTCDate() === dom && (t.frequency === 'monthly' || dt.getUTCMonth() % 3 === 0);
    }
    if (!hit) continue;
    const at = localToUtcIso(day, t.sendTime);
    if (new Date(at).getTime() > after) return at;
  }
  return null;
}

/** The dates an email sent at `runIso` covers. */
export function scheduleCovers(t: ScheduleTiming, runIso: string): ReportPeriod {
  const today = jamaicaDay(runIso);
  const yesterday = addDays(today, -1);
  if (t.covers === 'year_to_date') {
    const from = `${yesterday.slice(0, 4)}-01-01`;
    return { kind: 'year', from, to: yesterday, fullTo: `${yesterday.slice(0, 4)}-12-31` };
  }
  const kind = t.frequency === 'weekly' ? 'week' : t.frequency === 'quarterly' ? 'quarter' : 'month';
  const current = periodContaining(kind, today, today);
  return shiftPeriod(current, -1, today);
}
