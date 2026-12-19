import { format } from 'date-fns';

/**
 * A week as the Cockpit screens write it: "Mon 14 – Sun 20 Dec 2026".
 * Saved copies come back from the phone's storage as text, so strings are accepted too.
 */
export function weekRange(start: Date | string, end: Date | string): string {
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '';
  if (s.getFullYear() !== e.getFullYear()) {
    return `${format(s, 'EEE d MMM yyyy')} – ${format(e, 'EEE d MMM yyyy')}`;
  }
  if (s.getMonth() !== e.getMonth()) {
    return `${format(s, 'EEE d MMM')} – ${format(e, 'EEE d MMM yyyy')}`;
  }
  return `${format(s, 'EEE d')} – ${format(e, 'EEE d MMM yyyy')}`;
}
