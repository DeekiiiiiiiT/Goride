/** Profit & Loss lines, in Screen 3 order (also the CSV). */
import type { BusinessFinanceSummary } from '@roam/finance-core';

export function pnlLines(s: BusinessFinanceSummary): Array<[string, string, number]> {
  const lines: Array<[string, string, number]> = [
    ['Money in', 'Fares', s.moneyIn.fares],
    ['Money in', 'Tips', s.moneyIn.tips],
  ];
  if (Math.abs(s.moneyIn.otherIncome) > 0.005) lines.push(['Money in', 'Other income', s.moneyIn.otherIncome]);
  lines.push(
    ['Money in', 'Total money in', s.moneyIn.total],
    ['Money out', 'Fuel', s.moneyOut.fuel],
    ['Money out', 'Tolls', s.moneyOut.tolls],
    ['Money out', 'Maintenance', s.moneyOut.maintenance],
    ['Money out', 'Fixed costs', s.moneyOut.fixed],
    ['Money out', 'Other', s.moneyOut.other],
    ['Money out', 'Total money out', s.moneyOut.total],
    ['Profit', 'Profit', s.profit.beforeDriverPay],
    ['Shared', 'Driver pay', s.profit.driverPay],
    ['Shared', 'Fleet profit', s.profit.fleetProfit],
  );
  return lines;
}
