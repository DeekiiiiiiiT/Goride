/** Words and numbers on Dominion's Home. Pure, so they can be checked on their own. */
export type Score = { dataset?: string; score?: number | null; failing?: number; checked_at?: string; note?: string | null };
export type Change = { id: string; dataset?: string; record_id?: string; action?: string; actor?: string | null; reason?: string | null; created_at?: string };
export type Consumer = { app_key?: string; name?: string; last_sync_at?: string | null };

export const DATASET_PAGE: Record<string, string> = {
  stations: 'fuel-stations',
  tolls: 'toll-stations',
  vehicles: 'motor-vehicles',
  maps: 'world-quality',
  places: 'places-home',
  gct_rates: 'gct-rates',
};

const DATASET_LABEL: Record<string, string> = {
  stations: 'Stations',
  tolls: 'Toll plazas',
  vehicles: 'Vehicles',
  maps: 'Places',
  places: 'Places quality',
  gct_rates: 'GCT rates',
};

const QUALITY_ORDER = ['stations', 'tolls', 'maps', 'vehicles'];

export function datasetLabel(key: string | undefined): string {
  if (!key) return 'Dominion';
  if (DATASET_LABEL[key]) return DATASET_LABEL[key];
  const words = key.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The doors on Home, in order: the four main ones always, then any other the server scores. */
export function doorRows(scores: Score[]): Score[] {
  const known = new Map(scores.map((row) => [row.dataset || '', row]));
  const rows = QUALITY_ORDER.map((dataset) => known.get(dataset) || { dataset, score: null });
  for (const row of scores) {
    const key = row.dataset || '';
    // The vendor list is gone; skip its score if the server still sends one.
    if (key && !QUALITY_ORDER.includes(key) && key !== 'gct_rates' && key !== 'vendors') rows.push(row);
  }
  return rows;
}

export function lastScored(scores: Score[]): string | null {
  return scores.filter((row) => typeof row.score === 'number').map((row) => row.checked_at).filter((at): at is string => !!at).sort().at(-1) ?? null;
}

/** "Today, 2:14 pm", "Yesterday, 4:05 pm", "Fri 25 Dec, 9:20 am"; the year only when it isn't this one. */
export function when(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return 'Not yet';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Not yet';
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(now) - day(at)) / 86_400_000);
  if (ago === 0) return `Today, ${time}`;
  if (ago === 1) return `Yesterday, ${time}`;
  const date = at.toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).replace(',', '');
  return `${date}, ${time}`;
}

const plain = (value: string) => {
  const words = value.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What changed: the reason someone gave, or the kind of change. */
export function changeTitle(row: Change): string {
  const reason = row.reason?.trim();
  if (reason) return reason.charAt(0).toUpperCase() + reason.slice(1);
  return row.action ? plain(row.action) : 'Changed';
};

/** Where and who. An account number is left out: it tells nobody who it was. */
export function changeDetail(row: Change): string {
  const who = row.actor?.trim();
  const named = who && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(who) ? who : null;
  return [datasetLabel(row.dataset), named].filter(Boolean).join(' · ');
}
