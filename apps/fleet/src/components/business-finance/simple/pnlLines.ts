/** Profit & Loss lines, in Screen 3 order (also the CSV). */
import type { BusinessFinanceSummary } from '@roam/finance-core';

export function pnlLines(s: BusinessFinanceSummary): Array<[string, string, number]> {
  const rental = Math.abs(s.moneyIn.rentalIncome) > 0.005;
  // Only rents cars: fares, tips and driver pay would always be J$0.
  const rentalOnly = rental && ![s.moneyIn.fares, s.moneyIn.tips, s.moneyOut.driverPay].some((v) => Math.abs(v) > 0.005);
  const lines: Array<[string, string, number]> = rentalOnly
    ? []
    : [
        ['Money in', 'Fares', s.moneyIn.fares],
        ['Money in', 'Tips', s.moneyIn.tips],
      ];
  if (rental) lines.push(['Money in', 'Rental', s.moneyIn.rentalIncome]);
  if (Math.abs(s.moneyIn.otherIncome) > 0.005) lines.push(['Money in', 'Other income', s.moneyIn.otherIncome]);
  lines.push(
    ['Money in', 'Total money in', s.moneyIn.total],
    ...(rentalOnly ? [] : [['Money out', 'Driver pay', s.moneyOut.driverPay] as [string, string, number]]),
    ['Money out', 'Fuel', s.moneyOut.fuel],
    ['Money out', 'Tolls', s.moneyOut.tolls],
    ['Money out', 'Maintenance', s.moneyOut.maintenance],
    ['Money out', 'Fixed costs', s.moneyOut.fixed],
    ['Money out', 'Other', s.moneyOut.other],
    ['Money out', 'Total money out', s.moneyOut.total],
    ['Profit', 'Profit', s.profit.fleetProfit],
  );
  return lines;
}
