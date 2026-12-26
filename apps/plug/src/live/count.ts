import { publicPost } from '../api';
import { weekStart } from '../app/country';
import { currentPack } from '../app/store';

/** What a store learns from Roam Plug: how many phones, never which. The phone itself remembers what it told this week. */
const KEY = 'plug-told';
/** The first day of this week, by the country's own clock and week. */
export const weekOf = (now = Date.now()) => weekStart(currentPack() ?? { timeZone: 'UTC', weekStartsOn: 1 }, now);
function told(): { week: string; what: string[] } {
  const week = weekOf();
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '');
    if (kept.week === week && Array.isArray(kept.what)) return kept;
  } catch { /* nothing kept, or not ours */ }
  return { week, what: [] };
}
const going = new Set<string>();
/** Never waited for, and never tried again: a lost count is fine, a slow call isn't. */
function tellOnce(what: string, path: string, payload: unknown): void {
  if (going.has(what) || told().what.includes(what)) return;
  going.add(what);
  publicPost(path, payload)
    .then((ok) => { if (ok) { const now = told(); localStorage.setItem(KEY, JSON.stringify({ week: now.week, what: [...now.what, what].slice(-2000) })); } })
    .catch(() => undefined)
    .finally(() => going.delete(what));
}
export type Kind = 'look' | 'call' | 'whatsapp' | 'directions';
export const countShop = (place: string, kind: Kind) => tellOnce(`${kind}:${place}`, `/shops/${encodeURIComponent(place)}/count`, { kind });
/** Nobody had these words, or this part. Capitals, spaces and dashes don't make it another search. */
export const wantedWords = (q: string, variant: string | null) => tellOnce(`words:${q.toLowerCase().replace(/[\s\-./]/g, '')}:${variant || ''}`, '/nobody-had', { q, variant });
export const wantedPart = (partId: string, variant: string | null) => tellOnce(`part:${partId}`, '/nobody-had', { partId, variant });
