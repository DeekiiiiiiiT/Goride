/**
 * A fuel week is Monday–Sunday. A missing or not-after-start end date means Sunday,
 * never the start day (24 Aug 2026 was saved ending 24 Aug: 6 days of fills unsettled).
 */
export function fuelWeekEnd(weekStart: unknown, given?: unknown): string {
  const start = String(weekStart || "").split("T")[0];
  const end = String(given || "").split("T")[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(end) && end > start) return end;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return end || start;
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}
