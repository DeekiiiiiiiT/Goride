import { parseISO } from 'date-fns';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse a transaction date for display. A plain date ("2026-12-07") is that calendar day on this
 * computer; `new Date("2026-12-07")` would read it as UTC midnight, which shows as the day before
 * in Jamaica. Full timestamps are read as they are. Returns null for empty or bad input.
 */
export function parseDisplayDate(value: string | Date | undefined | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = value.trim();
  const d = DATE_ONLY.test(s) ? parseISO(s) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
