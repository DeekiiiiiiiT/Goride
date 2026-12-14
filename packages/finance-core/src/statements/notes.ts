/**
 * Financial statements — the Notes tab (docs/financial-statements-plan.md §3.3, step 1).
 * Roam writes these from how the fleet is set up; the owner adds their own note below.
 * Notes for cars, loans and owner money say "not set up yet" until Set up (step 2) exists.
 */

export type StatementNote = { n: number; title: string; text: string };

export type StatementNotesInput = {
  fleetName: string;
  /** First day the books count from (YYYY-MM-DD). */
  booksStart: string;
  periodLabel: string;
  status: { state: 'checked' | 'draft' | 'in_progress' | 'empty'; openWeeks: string[] };
  driverCash: { stillHeld: number; drivers: number };
  asAt: string;
  /** Short day label, e.g. "Sat 31 Oct 2026". */
  dayLabel: (ymd: string) => string;
  cars: Array<{ plate: string; price: number; bought: string }>;
  loans: Array<{ lender: string; owed: number }>;
  /** FS-07: P&L lines and the period they are compared with. */
  lines?: Array<{ label: string; amount: number | null; compare: number | null }>;
  compareTitle?: string;
};

/** FS-07: a line moved by more than this share and this many J$ needs a reason. */
export const BIG_CHANGE_RATIO = 0.15;
export const BIG_CHANGE_MIN = 50_000;

export function bigChanges(
  lines: Array<{ label: string; amount: number | null; compare: number | null }>,
): Array<{ label: string; amount: number; compare: number; percent: number }> {
  const out: Array<{ label: string; amount: number; compare: number; percent: number }> = [];
  for (const l of lines) {
    if (l.amount == null || l.compare == null) continue;
    const now = Math.abs(l.amount);
    const before = Math.abs(l.compare);
    const gap = now - before;
    // Nothing to compare with (no data before) is not a change worth explaining.
    if (!(before > 0)) continue;
    if (Math.abs(gap) < BIG_CHANGE_MIN) continue;
    if (Math.abs(gap) / before <= BIG_CHANGE_RATIO) continue;
    out.push({ label: l.label, amount: now, compare: before, percent: Math.round((gap / before) * 100) });
  }
  return out;
}

function jmd(v: number): string {
  return `J$${Math.round(v).toLocaleString('en-US')}`;
}

export function buildStatementNotes(i: StatementNotesInput): StatementNote[] {
  const notes: Array<Omit<StatementNote, 'n'>> = [
    {
      title: 'How the books are kept',
      text: `${i.fleetName} keeps its books in Jamaican dollars, from ${i.dayLabel(i.booksStart)}. Money is counted when it is earned or owed, not only when it reaches the bank.`,
    },
    {
      title: 'Fares',
      text: 'Fares are counted in full. What Uber and InDrive keep is shown as Platform fees. Tips are counted as money in.',
    },
    {
      title: 'Driver pay',
      text: 'Drivers earn a share of fares set by their tier. Drivers keep their tips only in weeks they reach the weekly target; otherwise the tips stay with the fleet.',
    },
    {
      title: 'Fuel and tolls',
      text: "Only the company's share of fuel is a cost. Fuel a driver pays for himself is not. Tolls are shown after refunds and platform paybacks.",
    },
    {
      title: 'Bills',
      text: 'Insurance and other bills that cover several months are spread over the months they cover.',
    },
    {
      title: 'Cars',
      text: i.cars.length
        ? `Cars are shown at the price paid less depreciation. ${i.cars
          .map((c) => `${c.plate} ${jmd(c.price)}, bought ${i.dayLabel(c.bought)}`)
          .join('; ')}.`
        : 'No car prices entered yet, so depreciation is not counted. Add them in Set up.',
    },
    {
      title: 'Car loans',
      text: i.loans.length
        ? i.loans.map((l) => `${l.lender}: ${jmd(l.owed)} owed on ${i.dayLabel(i.asAt)}.`).join(' ')
        : 'No car loans entered.',
    },
    {
      title: 'Cash with drivers',
      text: i.driverCash.stillHeld > 0.005
        ? `Cash collected by drivers and not yet handed in: ${jmd(i.driverCash.stillHeld)} on ${i.dayLabel(i.asAt)}, held by ${
          i.driverCash.drivers === 1 ? '1 driver' : `${i.driverCash.drivers} drivers`
        }.`
        : `No cash was left with drivers on ${i.dayLabel(i.asAt)}.`,
    },
    {
      title: 'Weeks not closed',
      text: i.status.openWeeks.length
        ? `${i.status.openWeeks.length === 1 ? '1 week is' : `${i.status.openWeeks.length} weeks are`} not closed yet (from ${i.dayLabel(
          i.status.openWeeks[0],
        )}). These statements are a draft and can still change.`
        : i.status.state === 'in_progress'
        ? `${i.periodLabel} is not over yet. These statements will change as weeks close.`
        : `Every week in ${i.periodLabel} is closed. These statements are final.`,
    },
  ];
  const changes = bigChanges(i.lines || []);
  if (changes.length) {
    notes.push({
      title: 'Big changes',
      text: `Compared with ${i.compareTitle || 'the period before'}: ${changes
        .map((c) => `${c.label} ${c.percent >= 0 ? 'up' : 'down'} ${Math.abs(c.percent)}% (${jmd(c.compare)} to ${jmd(c.amount)})`)
        .join('; ')}. Say why in your note below, so your accountant has the reason.`,
    });
  }
  return notes.map((x, idx) => ({ n: idx + 1, ...x }));
}
