import { customPeriod, periodContaining, type ReportPeriod } from '@roam/finance-core';

/** A from/to pair as the matching week, month, quarter or year (to today or to its last day), else Custom. */
export function periodFromDates(from: string, to: string, today: string): ReportPeriod {
  for (const k of ['week', 'month', 'quarter', 'year'] as const) {
    const p = periodContaining(k, from, today);
    if (p.from === from && (p.to === to || p.fullTo === to)) return p;
  }
  return customPeriod(from, to);
}

/** The days a list should show: a week/month/quarter/year runs to its last day; Custom as picked. */
export function listDates(p: ReportPeriod): { from: string; to: string } {
  return { from: p.from, to: p.kind === 'custom' ? p.to : p.fullTo };
}
