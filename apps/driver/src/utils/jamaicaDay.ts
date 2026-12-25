const JAMAICA = 'America/Jamaica';

/** YYYY-MM-DD in Jamaica. */
export function jamaicaDay(now = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: JAMAICA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The Monday (YYYY-MM-DD, Jamaica) of the work week that holds `now`. */
export function jamaicaWeekMonday(now = Date.now()): string {
  const [y, m, d] = jamaicaDay(now).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const back = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}
