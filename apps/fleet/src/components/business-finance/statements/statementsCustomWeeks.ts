import { format } from 'date-fns';
import { generatePeriodWeekOptions } from '../../../utils/periodWeekOptions';

/** Statements count days in Jamaica time (jamaicaDay); the week list uses the same clock. */
export const STATEMENTS_TZ = 'America/Jamaica';

/** One week in the Custom list: Monday–Sunday like the Fuel page; this week stops at today. */
export type WeekChoice = { id: string; label: string; from: string; to: string; toToday: boolean };

function short(ymd: string, fmt: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return format(new Date(y, m - 1, d), fmt);
}

export function weekChoices(today: string): WeekChoice[] {
  return generatePeriodWeekOptions(12, STATEMENTS_TZ)
    .filter((w) => w.startDate <= today)
    .map((w) => {
      const toToday = w.endDate > today;
      return {
        id: w.id,
        // This week reads to today, so the label matches what gets picked.
        label: toToday ? `${short(w.startDate, 'MMM d')} – ${short(today, 'MMM d, yyyy')}` : w.label,
        from: w.startDate,
        to: toToday ? today : w.endDate,
        toToday,
      };
    });
}
