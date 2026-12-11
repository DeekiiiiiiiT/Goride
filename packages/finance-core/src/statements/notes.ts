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
};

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
  return notes.map((x, idx) => ({ n: idx + 1, ...x }));
}
