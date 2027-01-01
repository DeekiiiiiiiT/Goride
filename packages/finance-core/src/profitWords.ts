/**
 * What "profit" is called when a plan doesn't count every cost, so a figure never looks more finished than it is.
 * Driver pay not counted = no profit at all, only money in and money out. One rule for the screens, the PDF and the spreadsheet.
 */
export type ProfitWords = {
  /** false = leave profit and margin out. */
  show: boolean;
  /** Every cost is counted: plain "Profit", and a margin means something. */
  full: boolean;
  /** "Profit", "Profit before maintenance", "Profit before fuel, tolls and maintenance" */
  name: string;
  /** Costs this plan doesn't count, in plain words. */
  notCounted: string[];
};
const COSTS: [string, string][] = [['driver_pay', 'driver pay'], ['fuel', 'fuel'], ['tolls', 'tolls'], ['maintenance', 'maintenance'], ['expenses', 'other costs']];
const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** A company that only rents cars out has no drivers to pay, so driver pay is never missing there. */
export function profitWords(on: (feature: string) => boolean, rentalOnly = false): ProfitWords {
  const notCounted = COSTS.filter(([f]) => !on(f) && !(rentalOnly && f === 'driver_pay')).map(([, w]) => w);
  return { show: rentalOnly || on('driver_pay'), full: !notCounted.length, name: notCounted.length ? `Profit before ${list(notCounted)}` : 'Profit', notCounted };
}
/** A statement's own line: "Profit before tax" → "Profit before maintenance and tax". Any other label stays. */
export const profitLine = (label: string, w: ProfitWords): string =>
  w.full ? label : label === 'Gross profit' ? label : label.replace(/^Profit before (.+)$/, (_, rest: string) => `Profit before ${list([...w.notCounted, rest])}`);

/** The feature behind each cost line, so a line for something not in the plan is left out, never shown as J$0. */
export const COST_FEATURE: Record<string, string> = { driverPay: 'driver_pay', fuel: 'fuel', tolls: 'tolls', maintenance: 'maintenance', fixed: 'expenses', other: 'expenses' };
