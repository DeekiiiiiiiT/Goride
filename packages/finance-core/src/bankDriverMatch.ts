/**
 * Bank & Cards — which driver money a bank line is (docs/plans/driver-bank-payments.md §5, rules 11–21).
 *
 * Money in: a payment already logged, several logged payments of one driver that add up to the
 * line, or money the driver still owes. Money out: a payout already logged. Roam links by itself
 * only when one record fits one line and the line itself says who it is.
 */
import { round2 } from './bankStatementLines.ts';

/** Days either side of the logged day for a link Roam makes by itself (money in). */
export const PAID_IN_AUTO_DAYS = 5;
/** A payout shows up from 2 days before to 10 days after its logged day. */
export const PAYOUT_AUTO_BEFORE = 2;
export const PAYOUT_AUTO_AFTER = 10;
/** Suggestions: records logged from 45 days before the bank day to 30 days after it. */
export const DRIVER_LOOK_BACK = 45;
export const DRIVER_LOOK_AHEAD = 30;
/** Money of another amount is only suggested from 5 days before the day it was logged or sent to 14 days after it. */
export const DIFFERS_BEFORE = 5;
export const DIFFERS_AFTER = 14;
const MAX_SET = 6;

export type PoolCollect = {
  id: string;
  driverId: string;
  week: string;
  amountMinor: number;
  paidOn: string;
  method: string | null;
  reference: string | null;
  byBank: boolean;
};
export type PoolPayout = PoolCollect & { waiting: boolean };
export type PoolTransfer = {
  id: string;
  driverId: string;
  amountMinor: number;
  keptMinor: number;
  paidOn: string;
  weeks: Array<{ week: string; amountMinor: number }>;
};
export type PoolOwed = { driverId: string; week: string; owedMinor: number; rowVersion?: number };
export type PoolKept = { id: string; driverId: string; keptMinor: number; paidOn: string };
/** "I sent it" from a driver, not answered yet. amountMinor null = they sent another amount (it is on the receipt). */
export type PoolNotice = {
  id: string;
  driverId: string;
  amountMinor: number | null;
  sentOn: string;
  weeks: Array<{ week: string; owedMinor: number }>;
  code?: string | null;
};
export type PoolDriver = { id: string; otherId?: string | null; name: string; code: string | null };

export type DriverPool = {
  collects: PoolCollect[];
  payouts: PoolPayout[];
  transfers: PoolTransfer[];
  owes: PoolOwed[];
  drivers: PoolDriver[];
  kept?: PoolKept[];
  notices?: PoolNotice[];
};

export type DriverWeek = { week: string; amount: number; owed?: number };

/** One thing a line could be. */
export type DriverChoice =
  | {
      /** Already logged: link only, no balance changes. */
      kind: 'logged';
      driverId: string;
      driverName: string;
      movementIds: string[];
      paymentId: string | null;
      weeks: DriverWeek[];
      paidOn: string;
      reasons: string[];
    }
  | {
      /** Not logged yet: confirming logs it over these weeks. */
      kind: 'log';
      driverId: string;
      driverName: string;
      weeks: DriverWeek[];
      kept: number;
      reasons: string[];
    }
  | {
      /** The driver said they sent this: confirming logs it, links it and answers them. */
      kind: 'notice';
      driverId: string;
      driverName: string;
      noticeId: string;
      sentOn: string;
      weeks: DriverWeek[];
      kept: number;
      /** Set when the driver said another amount: what they said, and the bank's amount less it. */
      said?: number;
      gap?: number;
      reasons: string[];
    }
  | {
      /** Already logged with another amount: confirming brings that payment to what the bank shows. */
      kind: 'differs';
      driverId: string;
      driverName: string;
      movementIds: string[];
      paymentId: string | null;
      weeks: DriverWeek[];
      paidOn: string;
      said: number;
      /** The bank's amount less the logged one: a minus is short. */
      gap: number;
      reasons: string[];
    }
  | {
      kind: 'payout';
      driverId: string;
      driverName: string;
      movementId: string;
      week: string;
      amount: number;
      paidOn: string;
      waiting: boolean;
      reference: string | null;
      reasons: string[];
    };

export type DriverFit = {
  choices: DriverChoice[];
  /** Safe for Roam to do by itself, if nothing else fits the line. */
  auto: boolean;
  /** The line names the driver (code, full name or payout reference). */
  signed: boolean;
};

export type DriverLine = { id: string; postedOn: string; amount: number; description: string };

function words(text: string): string[] {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/['’]/g, '')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
}

/** Bank day minus logged day. */
function dayGap(bankDay: string, loggedDay: string): number {
  const a = Date.parse(`${bankDay}T12:00:00Z`);
  const b = Date.parse(`${loggedDay}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((a - b) / 86_400_000);
}

const toMinor = (amount: number) => Math.round(Math.abs(amount) * 100);
const major = (minor: number) => round2(minor / 100);

/** Finds which driver a line names. First and last name only count together, and only when no one else has both. */
export function driverSigns(drivers: PoolDriver[]) {
  const pairOf = (d: PoolDriver): [string, string] | null => {
    const w = words(d.name);
    return w.length >= 2 ? [w[0], w[w.length - 1]] : null;
  };
  const count = new Map<string, number>();
  for (const d of drivers) {
    const p = pairOf(d);
    if (p) count.set(p.join(' '), (count.get(p.join(' ')) || 0) + 1);
  }
  const list = drivers.map((d) => {
    const p = pairOf(d);
    return { id: d.id, code: d.code ? d.code.toUpperCase() : null, pair: p && count.get(p.join(' ')) === 1 ? p : null };
  });
  return (description: string): Map<string, 'code' | 'name'> => {
    const have = new Set(words(description));
    const out = new Map<string, 'code' | 'name'>();
    for (const d of list) {
      if (d.code && have.has(d.code)) out.set(d.id, 'code');
      else if (d.pair && d.pair[0] !== d.pair[1] && have.has(d.pair[0]) && have.has(d.pair[1])) out.set(d.id, 'name');
    }
    return out;
  };
}

/** The payout's own reference is in the line. Very short references say nothing. */
export function referenceInLine(reference: string | null | undefined, description: string): boolean {
  const ref = words(String(reference || ''));
  const joined = ref.join('');
  if (joined.length < 4 || !/\d/.test(joined)) return false;
  const line = words(description);
  if (` ${line.join(' ')} `.includes(` ${ref.join(' ')} `)) return true;
  return line.includes(joined);
}

/** Oldest week first; what no week can take is kept (rules 5 and 6). */
export function splitOverWeeks(
  amountMinor: number,
  owes: Array<{ week: string; owedMinor: number }>,
): { weeks: Array<{ week: string; amountMinor: number; owedMinor: number }>; keptMinor: number } {
  let left = Math.max(0, Math.round(amountMinor));
  const weeks: Array<{ week: string; amountMinor: number; owedMinor: number }> = [];
  for (const w of [...owes].sort((a, b) => a.week.localeCompare(b.week))) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, w.owedMinor));
    if (take <= 0) continue;
    weeks.push({ week: w.week, amountMinor: take, owedMinor: w.owedMinor });
    left -= take;
  }
  return { weeks, keptMinor: left };
}

/** Money a driver said they sent: only the weeks they named, oldest first. The rest is kept, never put on another week. */
export function splitForNotice(
  amountMinor: number,
  noticeWeeks: string[],
  owes: Array<{ week: string; owedMinor: number }>,
): { weeks: Array<{ week: string; amountMinor: number; owedMinor: number }>; keptMinor: number } {
  return splitOverWeeks(amountMinor, owes.filter((w) => noticeWeeks.includes(w.week)));
}

/** "Mon 21 Dec" */
export function shortDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(d);
  return `${part({ weekday: 'short' })} ${d.getUTCDate()} ${part({ month: 'short' })}`;
}

/** Two to six payments of one driver that make the amount exactly; the ones nearest the bank day win. */
export function findSet(amountMinor: number, bankDay: string, pays: PoolCollect[]): PoolCollect[] | null {
  const near = pays
    .filter((p) => p.amountMinor < amountMinor)
    .map((p) => ({ p, d: Math.abs(dayGap(bankDay, p.paidOn)) }))
    .sort((a, b) => a.d - b.d || b.p.amountMinor - a.p.amountMinor || a.p.id.localeCompare(b.p.id))
    .slice(0, 14);
  if (near.length < 2 || near.reduce((s, x) => s + x.p.amountMinor, 0) < amountMinor) return null;
  let best: { set: PoolCollect[]; far: number } | null = null;
  let steps = 0;
  const walk = (i: number, left: number, set: PoolCollect[], far: number) => {
    if (steps++ > 5000) return;
    if (left === 0) {
      if (set.length >= 2 && (!best || far < best.far)) best = { set: [...set], far };
      return;
    }
    if (i >= near.length || set.length >= MAX_SET) return;
    if (near[i].p.amountMinor <= left) walk(i + 1, left - near[i].p.amountMinor, [...set, near[i].p], far + near[i].d);
    walk(i + 1, left, set, far);
  };
  walk(0, amountMinor, [], 0);
  const found = best as { set: PoolCollect[]; far: number } | null;
  return found ? found.set.sort((a, b) => a.week.localeCompare(b.week) || a.id.localeCompare(b.id)) : null;
}

/** "J$500 short" / "J$250.50 extra": how far the bank is from what was logged or said. */
export function gapWords(gap: number): string {
  const n = Math.abs(gap).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(round2(Math.abs(gap))) ? 0 : 2, maximumFractionDigits: 2 });
  return gap < 0 ? `J$${n} short` : `J$${n} extra`;
}

/** Logged bank payments of one driver with another amount than `amountMinor`, nearest amount first. Payments of one day are also offered together. */
export function otherAmountPayments(
  amountMinor: number,
  driverId: string,
  driverName: string,
  collects: PoolCollect[],
  transfers: PoolTransfer[],
): Extract<DriverChoice, { kind: 'differs' }>[] {
  const byDay = new Map<string, PoolCollect[]>();
  for (const c of collects) byDay.set(c.paidOn, [...(byDay.get(c.paidOn) || []), c]);
  const groups = [
    ...collects.map((c) => [c]),
    // One transfer logged by hand over several weeks.
    ...[...byDay.values()].filter((g) => g.length > 1 && g.length <= 20),
  ].map((g) => ({
    movementIds: g.map((c) => c.id),
    paymentId: null as string | null,
    paidOn: g[0].paidOn,
    minor: g.reduce((s, c) => s + c.amountMinor, 0),
    weeks: g.map((c) => ({ week: c.week, amount: major(c.amountMinor) })),
  }));
  return [
    ...transfers.map((t) => ({ movementIds: [] as string[], paymentId: t.id as string | null, paidOn: t.paidOn, minor: t.amountMinor, weeks: t.weeks.map((w) => ({ week: w.week, amount: major(w.amountMinor) })) })),
    ...groups,
  ]
    .filter((x) => x.minor !== amountMinor)
    .sort((a, b) => Math.abs(a.minor - amountMinor) - Math.abs(b.minor - amountMinor) || a.paidOn.localeCompare(b.paidOn) || String(a.paymentId || a.movementIds[0]).localeCompare(String(b.paymentId || b.movementIds[0])))
    .slice(0, 10)
    .map(({ minor, ...x }) => ({
      kind: 'differs' as const,
      driverId,
      driverName,
      ...x,
      said: major(minor),
      gap: major(amountMinor - minor),
      reasons: [`Logged as J$${major(minor).toLocaleString('en-US')} on ${shortDay(x.paidOn)}`],
    }));
}

/** What the lines of a bank account could be. Same lines and same records always give the same answer. */
export function matchDriverMoney(lines: DriverLine[], pool: DriverPool, otherOpenLines: DriverLine[] = []): Map<string, DriverFit> {
  const out = new Map<string, DriverFit>();
  const signsOf = driverSigns(pool.drivers);
  const idOf = new Map<string, string>();
  const nameOf = new Map<string, string>();
  for (const d of pool.drivers) {
    idOf.set(d.id, d.id);
    if (d.otherId) idOf.set(d.otherId, idOf.get(d.otherId) || d.id);
    nameOf.set(d.id, d.name || 'Driver');
  }
  const who = (driverId: string) => idOf.get(driverId) || driverId;
  const name = (driverId: string) => nameOf.get(who(driverId)) || 'Driver';

  const byBank = pool.collects.filter((c) => c.byBank);
  const inLines = [...lines, ...otherOpenLines].filter((l) => l.amount > 0);
  const outLines = [...lines, ...otherOpenLines].filter((l) => l.amount < 0);
  const signCache = new Map<string, Map<string, 'code' | 'name'>>();
  const signed = (l: DriverLine) => {
    let s = signCache.get(l.id);
    if (!s) signCache.set(l.id, (s = signsOf(l.description)));
    return s;
  };

  // Owed weeks shrink as lines are read, so two transfers from one driver fill two different weeks.
  const owesLeft = new Map<string, Array<{ week: string; owedMinor: number }>>();
  for (const w of [...pool.owes].sort((a, b) => a.week.localeCompare(b.week))) {
    const k = who(w.driverId);
    owesLeft.set(k, [...(owesLeft.get(k) || []), { week: w.week, owedMinor: w.owedMinor }]);
  }

  const inWindow = (l: DriverLine, day: string) => {
    const gap = dayGap(l.postedOn, day);
    return gap <= DRIVER_LOOK_BACK && gap >= -DRIVER_LOOK_AHEAD;
  };
  const daysText = (l: DriverLine, day: string) => {
    const n = Math.abs(dayGap(l.postedOn, day));
    return n === 0 ? 'Same day' : `${n} ${n === 1 ? 'day' : 'days'} apart`;
  };
  const signText = (s: 'code' | 'name' | undefined) => (s === 'code' ? ['Their code is on the transfer'] : s === 'name' ? ['Name on the transfer'] : []);

  /** Another bank line that this same record could just as well be. */
  const rivals = (l: DriverLine, all: DriverLine[], amountMinor: number, driverId: string, fits: (o: DriverLine) => boolean) =>
    all.some((o) => {
      if (o.id === l.id || toMinor(o.amount) !== amountMinor || !fits(o)) return false;
      const s = signed(o);
      return s.size === 0 || s.has(driverId);
    });

  const ordered = lines.map((l, i) => ({ l, i })).sort((a, b) => a.l.postedOn.localeCompare(b.l.postedOn) || a.i - b.i);
  for (const { l } of ordered) {
    const amountMinor = toMinor(l.amount);
    if (!amountMinor) continue;
    const signs = signed(l);

    if (l.amount < 0) {
      const fits = pool.payouts
        .filter((p) => p.amountMinor === amountMinor && inWindow(l, p.paidOn))
        .map((p) => {
          const gap = dayGap(l.postedOn, p.paidOn);
          const byRef = referenceInLine(p.reference, l.description);
          const byName = signs.get(who(p.driverId)) === 'name';
          return { p, byRef, byName, near: gap >= -PAYOUT_AUTO_BEFORE && gap <= PAYOUT_AUTO_AFTER, far: Math.abs(gap) };
        })
        .sort((a, b) => Number(b.byRef) - Number(a.byRef) || Number(b.byName) - Number(a.byName) || a.far - b.far || a.p.id.localeCompare(b.p.id));
      if (!fits.length) continue;
      const first = fits[0];
      const nearFit = (o: DriverLine) => {
        const gap = dayGap(o.postedOn, first.p.paidOn);
        return gap >= -PAYOUT_AUTO_BEFORE && gap <= PAYOUT_AUTO_AFTER;
      };
      const auto =
        first.near &&
        fits.filter((f) => f.near).length === 1 &&
        (first.byRef || (first.byName && !first.p.waiting)) &&
        !rivals(l, outLines, amountMinor, who(first.p.driverId), nearFit);
      out.set(l.id, {
        auto,
        signed: first.byRef || first.byName,
        choices: fits.slice(0, 10).map((f) => ({
          kind: 'payout',
          driverId: who(f.p.driverId),
          driverName: name(f.p.driverId),
          movementId: f.p.id,
          week: f.p.week,
          amount: major(f.p.amountMinor),
          paidOn: f.p.paidOn,
          waiting: f.p.waiting,
          reference: f.p.reference,
          reasons: [
            'Same amount',
            ...(f.byRef ? ['Reference on the transfer'] : []),
            ...(f.byName ? ['Name on the transfer'] : []),
            daysText(l, f.p.paidOn),
          ],
        })),
      });
      continue;
    }

    // Money in, already logged: one payment, or one saved transfer of this amount.
    type Logged = { ids: string[]; paymentId: string | null; driverId: string; weeks: DriverWeek[]; paidOn: string; far: number; near: boolean };
    const logged: Logged[] = [
      ...byBank
        .filter((c) => c.amountMinor === amountMinor && inWindow(l, c.paidOn))
        .map((c) => ({ ids: [c.id], paymentId: null, driverId: who(c.driverId), weeks: [{ week: c.week, amount: major(c.amountMinor) }], paidOn: c.paidOn })),
      ...pool.transfers
        .filter((t) => t.amountMinor === amountMinor && inWindow(l, t.paidOn))
        .map((t) => ({
          ids: [],
          paymentId: t.id,
          driverId: who(t.driverId),
          weeks: t.weeks.map((w) => ({ week: w.week, amount: major(w.amountMinor) })),
          paidOn: t.paidOn,
        })),
    ].map((x) => {
      const far = Math.abs(dayGap(l.postedOn, x.paidOn));
      return { ...x, far, near: far <= PAID_IN_AUTO_DAYS };
    });
    logged.sort(
      (a, b) =>
        Number(signs.has(b.driverId)) - Number(signs.has(a.driverId)) || a.far - b.far || String(a.paymentId || a.ids[0]).localeCompare(String(b.paymentId || b.ids[0])),
    );

    const choices: DriverChoice[] = logged.map((x) => ({
      kind: 'logged',
      driverId: x.driverId,
      driverName: name(x.driverId),
      movementIds: x.ids,
      paymentId: x.paymentId,
      weeks: x.weeks,
      paidOn: x.paidOn,
      reasons: ['Same amount', ...signText(signs.get(x.driverId)), daysText(l, x.paidOn)],
    }));

    // Several logged payments of one driver that together make this amount.
    const sets: DriverChoice[] = [];
    const perDriver = new Map<string, PoolCollect[]>();
    for (const c of byBank) {
      if (inWindow(l, c.paidOn)) perDriver.set(who(c.driverId), [...(perDriver.get(who(c.driverId)) || []), c]);
    }
    for (const [driverId, pays] of [...perDriver].sort((a, b) => Number(signs.has(b[0])) - Number(signs.has(a[0])) || a[0].localeCompare(b[0]))) {
      if (logged.some((x) => x.driverId === driverId)) continue;
      const set = findSet(amountMinor, l.postedOn, pays);
      if (!set) continue;
      sets.push({
        kind: 'logged',
        driverId,
        driverName: name(driverId),
        movementIds: set.map((c) => c.id),
        paymentId: null,
        weeks: set.map((c) => ({ week: c.week, amount: major(c.amountMinor) })),
        paidOn: set.map((c) => c.paidOn).sort()[set.length - 1],
        reasons: [`${set.length} logged payments add up to this`, ...signText(signs.get(driverId))],
      });
    }

    /** These weeks owe less for the lines after this one. */
    const takeOff = (driverId: string, weeks: Array<{ week: string; amountMinor: number }>) => {
      const all = owesLeft.get(driverId) || [];
      for (const w of weeks) {
        const row = all.find((x) => x.week === w.week);
        if (row) row.owedMinor -= w.amountMinor;
      }
    };

    // Not logged, but a driver said they sent it. Another amount counts only when the line names that driver.
    const told: DriverChoice[] = [];
    const waiting = (pool.notices || [])
      .filter((n) => inWindow(l, n.sentOn) && (n.amountMinor === null ? signs.has(who(n.driverId)) : n.amountMinor === amountMinor && (!signs.size || signs.has(who(n.driverId)))))
      .map((n) => ({ n, far: Math.abs(dayGap(l.postedOn, n.sentOn)) }))
      .sort((a, b) => Number(a.n.amountMinor === null) - Number(b.n.amountMinor === null) || a.far - b.far || a.n.id.localeCompare(b.n.id));
    for (const { n } of waiting) {
      const driverId = who(n.driverId);
      const open = (owesLeft.get(driverId) || []).filter((w) => w.owedMinor > 0);
      const split = splitForNotice(amountMinor, n.weeks.map((w) => w.week), open);
      told.push({
        kind: 'notice',
        driverId,
        driverName: name(driverId),
        noticeId: n.id,
        sentOn: n.sentOn,
        weeks: split.weeks.map((w) => ({ week: w.week, amount: major(w.amountMinor), owed: major(w.owedMinor) })),
        kept: major(split.keptMinor),
        reasons: [
          ...(n.amountMinor === null ? [] : ['Same amount']),
          n.amountMinor === null ? `Driver said they sent another amount on ${shortDay(n.sentOn)}` : `Driver said they sent it on ${shortDay(n.sentOn)}`,
          ...signText(signs.get(driverId)),
        ],
      });
      if (told.length === 1) takeOff(driverId, split.weeks);
    }

    // The driver the line names has a payment or a message of another amount from about that day: it may be the same
    // money, short or over. Never when another line has exactly that amount, and never by itself.
    const others: DriverChoice[] = [];
    const nearDay = (o: DriverLine, day: string) => {
      const gap = dayGap(o.postedOn, day);
      return gap >= -DIFFERS_BEFORE && gap <= DIFFERS_AFTER;
    };
    for (const driverId of [...signs.keys()].sort()) {
      if ([...choices, ...sets, ...told].some((x) => x.driverId === driverId)) continue;
      const mine = (x: { driverId: string; amountMinor: number }, day: string) =>
        who(x.driverId) === driverId && nearDay(l, day) && !rivals(l, inLines, x.amountMinor, driverId, (o) => nearDay(o, day));
      for (const n of (pool.notices || []).filter((n) => n.amountMinor !== null && mine({ driverId: n.driverId, amountMinor: n.amountMinor }, n.sentOn))) {
        const said = n.amountMinor as number;
        const split = splitForNotice(amountMinor, n.weeks.map((w) => w.week), (owesLeft.get(driverId) || []).filter((w) => w.owedMinor > 0));
        others.push({
          kind: 'notice',
          driverId,
          driverName: name(driverId),
          noticeId: n.id,
          sentOn: n.sentOn,
          weeks: split.weeks.map((w) => ({ week: w.week, amount: major(w.amountMinor), owed: major(w.owedMinor) })),
          kept: major(split.keptMinor),
          said: major(said),
          gap: major(amountMinor - said),
          reasons: [`Driver said they sent J$${major(said).toLocaleString('en-US')} on ${shortDay(n.sentOn)}`, ...signText(signs.get(driverId))],
        });
      }
      others.push(
        ...otherAmountPayments(
          amountMinor,
          driverId,
          name(driverId),
          byBank.filter((c) => mine(c, c.paidOn)),
          pool.transfers.filter((t) => mine(t, t.paidOn)),
        ).map((x) => ({ ...x, reasons: [...x.reasons, ...signText(signs.get(driverId))] })),
      );
    }

    // Not logged: the driver the line names still owes, or one driver owes exactly this.
    const logs: DriverChoice[] = [];
    const logFor = (driverId: string, weeks: Array<{ week: string; owedMinor: number }>, reasons: string[]) => {
      const split = splitOverWeeks(amountMinor, weeks);
      logs.push({
        kind: 'log',
        driverId,
        driverName: name(driverId),
        weeks: split.weeks.map((w) => ({ week: w.week, amount: major(w.amountMinor), owed: major(w.owedMinor) })),
        kept: major(split.keptMinor),
        reasons,
      });
      takeOff(driverId, split.weeks);
    };
    for (const driverId of [...signs.keys()].sort()) {
      if ([...choices, ...sets, ...told, ...others].some((x) => x.driverId === driverId)) continue;
      const weeks = (owesLeft.get(driverId) || []).filter((w) => w.owedMinor > 0);
      if (weeks.length) logFor(driverId, weeks, signText(signs.get(driverId)));
    }
    if (!choices.length && !sets.length && !told.length && !logs.length && !signs.size) {
      const exact: Array<{ driverId: string; weeks: Array<{ week: string; owedMinor: number }> }> = [];
      for (const [driverId, all] of owesLeft) {
        const weeks = all.filter((w) => w.owedMinor > 0);
        if (weeks.length && weeks.reduce((s, w) => s + w.owedMinor, 0) === amountMinor) exact.push({ driverId, weeks });
        else {
          const one = weeks.find((w) => w.owedMinor === amountMinor);
          if (one) exact.push({ driverId, weeks: [one] });
        }
      }
      if (exact.length === 1) logFor(exact[0].driverId, exact[0].weeks, ['Only the amount matches']);
    }

    const all = [...choices, ...sets, ...told, ...others, ...logs]
      .map((x, i) => ({ x, i }))
      .sort((a, b) => Number(signs.has(b.x.driverId)) - Number(signs.has(a.x.driverId)) || a.i - b.i)
      .map((y) => y.x);
    if (!all.length) continue;
    const first = logged[0];
    const auto =
      !!first &&
      first.near &&
      signs.size === 1 &&
      signs.has(first.driverId) &&
      logged.filter((x) => x.near).length === 1 &&
      !sets.length &&
      !told.length &&
      !others.length &&
      !logs.length &&
      !rivals(l, inLines, amountMinor, first.driverId, (o) => Math.abs(dayGap(o.postedOn, first.paidOn)) <= PAID_IN_AUTO_DAYS);
    out.set(l.id, { auto, signed: signs.has(all[0].driverId), choices: all.slice(0, 10) });
  }
  return out;
}
