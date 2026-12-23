import { count, dayTime, isoDay, plural, time } from './format';
import type { LateLine, LateSale } from './types';

export const saleName = (lines: { name: string }[]) => (lines.length > 1 ? `${lines[0].name} and ${count(lines.length - 1)} more` : lines[0]?.name ?? 'Sale');
/** Today, 10:12 am */
export const soldAt = (v: string) => (isoDay(v) === isoDay() ? `Today, ${time(v)}` : dayTime(v));
export type Problem = { text: string; look: 'out' | 'low' | 'cyan' };
const oneLine = (l: LateLine): Problem | null => (l.archived ? { text: 'Archived', look: 'out' } : l.missing > 0 || l.onHand < l.qty ? { text: `${count(l.qty)} sold · ${count(l.onHand)} in stock`, look: 'out' } : l.onHand - l.held < l.qty ? { text: 'Held for a customer', look: 'low' } : null);
/** Why it's waiting, as things are now: the worst first. */
export function problemOf(s: Pick<LateSale, 'shopClosed' | 'lines'>): Problem {
  if (s.shopClosed) return { text: 'Shop closed', look: 'out' };
  const all = s.lines.map(oneLine).filter((p): p is Problem => !!p);
  return all.find((p) => p.look === 'out') ?? all[0] ?? { text: 'Fits now', look: 'cyan' };
}
/** What "Record sale" will do, in a line. */
export function recordDoes(s: Pick<LateSale, 'shopClosed' | 'lines'>): string {
  if (s.shopClosed) return "This shop is closed, so the sale can't be recorded.";
  const missing = s.lines.reduce((n, l) => n + l.missing, 0);
  if (missing) return `Recording it adds the ${plural(missing, 'missing part')} to the count first.`;
  if (s.lines.some((l) => l.onHand - l.held < l.qty)) return 'Recording it sells a part held for a customer. The hold will show as missing.';
  return "There's enough in stock now. Recording it takes the parts off the count.";
}
