import { code128, type Bars } from './code128';

/** What fits on label paper, in millimetres (plan §16.10, P1-29 to P1-33). */
export type LabelSize = 'sheet' | 'roll';
export type LabelRow = { itemId: string; name: string; brand: string | null; partNumber: string | null; price: number | null; onHand: number; code: string | null; n: number };
const IN = 25.4;
export const PAD = 2;
export const SIZES = {
  sheet: { w: 2.625 * IN, h: IN, min: 0.19, step: 0, page: 'letter' },
  roll: { w: 2 * IN, h: IN, min: 0.25, step: 0.125, page: '2in 1in' }, // a label printer's dots are 0.125 mm: whole dots print clean
} as const;
export const PER_SHEET = 30; export const MAX_LABELS = 500;
/** Where a label sits on the sheet, from its top left. */
export const spot = (i: number) => ({ left: (0.1875 + (i % 3) * 2.75) * IN, top: (0.5 + Math.floor(i / 3)) * IN });

/** Bars, with the narrowest one's width, or a square when bars don't fit. 10 widths stay clear at both ends. */
export function markOf(code: string, size: LabelSize): { is: 'bars'; bars: Bars; unit: number } | { is: 'square' } {
  const bars = code128(code); const s = SIZES[size]; if (!bars) return { is: 'square' };
  const fits = (s.w - 2 * PAD) / (bars.width + 20); const unit = Math.min(s.step ? Math.floor(fits / s.step + 1e-9) * s.step : fits, s.step ? 0.375 : 0.33);
  return unit >= s.min ? { is: 'bars', bars, unit } : { is: 'square' };
}
export const prints = (rows: LabelRow[]) => rows.reduce((t, r) => t + (r.code ? r.n : 0), 0);
export const pagesFor = (labels: number, size: LabelSize, start: number) => (labels === 0 ? 0 : size === 'roll' ? labels : Math.ceil((labels + start - 1) / PER_SHEET));
/** Every page's labels; an empty place is null. */
export function pagesOf(rows: LabelRow[], size: LabelSize, start: number, only = Infinity): (LabelRow | null)[][] {
  const per = size === 'sheet' ? PER_SHEET : 1; const out: (LabelRow | null)[][] = [];
  let page: (LabelRow | null)[] = size === 'sheet' ? Array(start - 1).fill(null) : [];
  for (const r of rows) for (let i = 0; r.code && i < r.n; i++) { if (page.length === per) { out.push(page); page = []; if (out.length >= only) return out; } page.push(r); }
  if (page.some(Boolean)) out.push(page);
  return out;
}
/** Put rows on the list; a part that's there keeps its amount, or gets one more when it was picked by hand. */
export function addRows(list: LabelRow[], more: Omit<LabelRow, 'n'>[], again: boolean): LabelRow[] {
  const out = [...list];
  for (const m of more) { const at = out.findIndex((r) => r.itemId === m.itemId); if (at < 0) out.push({ ...m, n: 1 }); else if (again) out[at] = { ...out[at], ...m, n: Math.min(MAX_LABELS, out[at].n + 1) }; }
  return out;
}
