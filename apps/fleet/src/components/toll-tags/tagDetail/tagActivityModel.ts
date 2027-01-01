/** One toll tag's money (Tag Inventory → tag page): date ranges, one merged list, rebate links, labels. */

export type TagRange = 'this_week' | 'last_week' | 'this_month' | 'custom';

export type TagActivityToll = {
  id: string;
  occurredAt: string;
  weekKey?: string;
  amountMinor: number;
  plazaName?: string | null;
  lane?: string | null;
  vehicleId?: string | null;
  plate?: string | null;
  driverName?: string | null;
  source?: string | null;
  whoPays: 'driver' | 'fleet' | 'platform' | 'split' | 'open' | string;
  platform?: string | null;
  /** The rental this toll was charged to. */
  rental?: { id: string; number: number } | null;
};

export type TagActivityTopup = {
  id: string;
  toppedUpOn: string;
  weekKey?: string;
  amountMinor: number;
  reference?: string | null;
};

export type TagActivityRebate = {
  id: string;
  rebatedAt: string;
  weekKey?: string;
  amountMinor: number;
  plazaName?: string | null;
  source?: string | null;
};

export type TagActivity = {
  tagKey: string;
  from: string;
  to: string;
  totals: {
    tollsMinor: number;
    tollsCount: number;
    rebatesMinor: number;
    rebatesCount: number;
    topupsMinor: number;
    topupsCount: number;
  };
  tolls: TagActivityToll[];
  topups: TagActivityTopup[];
  rebates: TagActivityRebate[];
};

export type TagTx =
  | { kind: 'toll'; id: string; at: string; day: string; amountMinor: number; toll: TagActivityToll; rebate?: TagActivityRebate }
  | { kind: 'rebate'; id: string; at: string; day: string; amountMinor: number; rebate: TagActivityRebate; toll?: TagActivityToll }
  | { kind: 'topup'; id: string; at: string; day: string; amountMinor: number; topup: TagActivityTopup };

export type TxKindFilter = 'all' | 'toll' | 'rebate' | 'topup';
export type WhoPaysFilter = 'driver' | 'fleet' | 'platform' | 'open' | 'split';

const TZ = 'America/Jamaica';
const MAX_DAYS = 93;
/** A T-Tag rebate lands 15 minutes to about an hour after its toll. */
const REBATE_LINK_MS = 3 * 60 * 60 * 1000;

/** YYYY-MM-DD in Jamaica for an instant. */
export function jamaicaDay(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

function mondayOf(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(ymd, -((dow + 6) % 7));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The dates for a range choice, in Jamaica days. Custom keeps what was picked. */
export function rangeDates(range: TagRange, now: Date, custom?: { from: string; to: string }): { from: string; to: string } {
  const today = jamaicaDay(now);
  if (range === 'this_week') return { from: mondayOf(today), to: today };
  if (range === 'last_week') {
    const mon = addDays(mondayOf(today), -7);
    return { from: mon, to: addDays(mon, 6) };
  }
  if (range === 'this_month') return { from: `${today.slice(0, 8)}01`, to: today };
  return custom ?? { from: mondayOf(today), to: today };
}

/** Problem with a picked range, or null when it can be read. */
export function customRangeProblem(from: string, to: string, now: Date): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'Pick both dates.';
  if (to < from) return 'The end date is before the start date.';
  if (from > jamaicaDay(now)) return 'The start date is in the future.';
  if (daysBetween(from, to) > MAX_DAYS - 1) return 'Pick 93 days or fewer.';
  return null;
}

const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const LONG_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });

function ymdDate(ymd: string): Date {
  return new Date(`${ymd}T12:00:00Z`);
}

/** "Sat 20 Dec" */
export function dayLabel(ymd: string): string {
  return SHORT_DAY.format(ymdDate(ymd)).replace(',', '');
}

/** "Thu 18 Dec 2025" */
export function longDayLabel(ymd: string): string {
  return LONG_DAY.format(ymdDate(ymd)).replace(',', '');
}

/** "12:41 PM" in Jamaica. */
export function timeLabel(at: string): string {
  return TIME.format(new Date(at));
}

/** "Mon 15 – Sun 21 Dec 2025" (months and years only where they differ). */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return longDayLabel(from);
  const [fy, fm] = from.split('-');
  const [ty, tm] = to.split('-');
  const f = ymdDate(from);
  const t = ymdDate(to);
  const wd = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(d);
  const dm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(d);
  const left = fy !== ty ? `${wd(f)} ${dm(f)} ${fy}` : fm !== tm ? `${wd(f)} ${dm(f)}` : `${wd(f)} ${f.getUTCDate()}`;
  return `${left} – ${wd(t)} ${dm(t)} ${ty}`;
}

/** J$1,234 or J$1,234.50, with − or + when asked. */
export function jmdMinor(minor: number, sign: '' | '+' | '-' = ''): string {
  const major = Math.abs(minor) / 100;
  const whole = Math.abs(major % 1) < 0.005;
  const text = new Intl.NumberFormat('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(major);
  const mark = sign === '+' ? '+' : sign === '-' ? '−' : minor < 0 ? '−' : '';
  return `${mark}J$${text}`;
}

const PLATFORM_NAMES: Record<string, string> = { uber: 'Uber', indrive: 'InDrive', bolt: 'Bolt', roam: 'Roam' };

export function platformName(platform?: string | null): string {
  const key = String(platform ?? '').toLowerCase();
  return PLATFORM_NAMES[key] ?? (key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Platform');
}

export function whoPaysChip(toll: TagActivityToll): { label: string; tone: 'emerald' | 'neutral' | 'sky' | 'amber' | 'indigo' } {
  if (toll.rental) return { label: `Rental R-${toll.rental.number}`, tone: 'emerald' };
  switch (toll.whoPays) {
    case 'driver': return { label: 'Driver pays', tone: 'emerald' };
    case 'fleet': return { label: 'Fleet pays', tone: 'neutral' };
    case 'platform': return { label: `${platformName(toll.platform)} pays back`, tone: 'sky' };
    case 'split': return { label: 'Split', tone: 'indigo' };
    default: return { label: 'Not checked yet', tone: 'amber' };
  }
}

/** Each rebate goes with the nearest earlier toll on the tag (within 3 hours) that has no rebate yet. */
export function linkRebates(tolls: TagActivityToll[], rebates: TagActivityRebate[]): Map<string, string> {
  const byRebate = new Map<string, string>();
  const taken = new Set<string>();
  const sortedTolls = [...tolls].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  const sortedRebates = [...rebates].sort((a, b) => Date.parse(a.rebatedAt) - Date.parse(b.rebatedAt));
  for (const r of sortedRebates) {
    const at = Date.parse(r.rebatedAt);
    const toll = sortedTolls.find((t) => {
      const tAt = Date.parse(t.occurredAt);
      return !taken.has(t.id) && tAt <= at && at - tAt <= REBATE_LINK_MS && r.amountMinor <= t.amountMinor;
    });
    if (toll) {
      byRebate.set(r.id, toll.id);
      taken.add(toll.id);
    }
  }
  return byRebate;
}

/** One list, newest first. Top-ups have a date only, so they sort at the end of their day. */
export function mergeActivity(a: TagActivity): TagTx[] {
  const link = linkRebates(a.tolls, a.rebates);
  const tollById = new Map(a.tolls.map((t) => [t.id, t]));
  const rebateByToll = new Map<string, TagActivityRebate>();
  for (const r of a.rebates) {
    const tollId = link.get(r.id);
    if (tollId) rebateByToll.set(tollId, r);
  }
  const out: TagTx[] = [
    ...a.tolls.map((t): TagTx => ({ kind: 'toll', id: t.id, at: t.occurredAt, day: jamaicaDay(t.occurredAt), amountMinor: t.amountMinor, toll: t, rebate: rebateByToll.get(t.id) })),
    ...a.rebates.map((r): TagTx => {
      const tollId = link.get(r.id);
      return { kind: 'rebate', id: r.id, at: r.rebatedAt, day: jamaicaDay(r.rebatedAt), amountMinor: r.amountMinor, rebate: r, toll: tollId ? tollById.get(tollId) : undefined };
    }),
    ...a.topups.map((t): TagTx => ({ kind: 'topup', id: t.id, at: `${t.toppedUpOn}T04:59:59Z`, day: t.toppedUpOn, amountMinor: t.amountMinor, topup: t })),
  ];
  return out.sort((x, y) => (x.day === y.day ? Date.parse(y.at) - Date.parse(x.at) : y.day.localeCompare(x.day)));
}

export function filterTx(list: TagTx[], kind: TxKindFilter, who: WhoPaysFilter[], search: string): TagTx[] {
  const q = search.trim().toLowerCase();
  return list.filter((tx) => {
    if (kind !== 'all' && tx.kind !== kind) return false;
    if (who.length) {
      if (tx.kind !== 'toll') return false;
      const w = (['driver', 'fleet', 'platform', 'split'].includes(tx.toll.whoPays) ? tx.toll.whoPays : 'open') as WhoPaysFilter;
      if (!who.includes(w)) return false;
    }
    if (!q) return true;
    const text = tx.kind === 'toll'
      ? `${tx.toll.plazaName ?? ''} ${tx.toll.driverName ?? ''} ${tx.toll.lane ?? ''} ${tx.toll.plate ?? ''}`
      : tx.kind === 'rebate' ? `${tx.rebate.plazaName ?? ''} rebate` : `top-up ${tx.topup.reference ?? ''}`;
    return text.toLowerCase().includes(q);
  });
}

export function whoPaysCounts(list: TagTx[]): Record<WhoPaysFilter, number> {
  const c: Record<WhoPaysFilter, number> = { driver: 0, fleet: 0, platform: 0, open: 0, split: 0 };
  for (const tx of list) {
    if (tx.kind !== 'toll') continue;
    const w = tx.toll.whoPays;
    if (w === 'driver' || w === 'fleet' || w === 'platform' || w === 'split') c[w] += 1;
    else c.open += 1;
  }
  return c;
}

export function groupByDay(list: TagTx[]): Array<{ day: string; items: TagTx[] }> {
  const groups: Array<{ day: string; items: TagTx[] }> = [];
  for (const tx of list) {
    const last = groups[groups.length - 1];
    if (last && last.day === tx.day) last.items.push(tx);
    else groups.push({ day: tx.day, items: [tx] });
  }
  return groups;
}

export function isFullRebate(tx: TagTx): boolean {
  return tx.kind === 'rebate' && Boolean(tx.toll) && tx.toll!.amountMinor === tx.rebate.amountMinor;
}

export function activityCsv(list: TagTx[], tagNumber: string): string {
  const rows: string[][] = [['Tag', 'Date', 'Time', 'Kind', 'Place', 'Lane', 'Driver', 'Who pays', 'Amount (J$)']];
  for (const tx of list) {
    const amount = (tx.kind === 'toll' ? -tx.amountMinor : tx.amountMinor) / 100;
    if (tx.kind === 'toll') {
      rows.push([tagNumber, tx.day, timeLabel(tx.at), 'Toll', tx.toll.plazaName ?? '', tx.toll.lane ?? '', tx.toll.driverName ?? '', whoPaysChip(tx.toll).label, amount.toFixed(2)]);
    } else if (tx.kind === 'rebate') {
      rows.push([tagNumber, tx.day, timeLabel(tx.at), 'Rebate', tx.rebate.plazaName ?? '', '', '', '', amount.toFixed(2)]);
    } else {
      rows.push([tagNumber, tx.day, '', 'Top-up', tx.topup.reference ?? '', '', '', '', amount.toFixed(2)]);
    }
  }
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
}
