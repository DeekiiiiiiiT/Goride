/** Working out new prices (plan §16.12, P1-43 to P1-48). In cents and whole numbers, so 8% of J$850 is never a cent off. */
export type How = 'raise' | 'lower'; export type Unit = '%' | 'J$'; export type RoundTo = 1 | 10 | 50 | 100;
export type Rule = { how: How; unit: Unit; by: string; round: RoundTo };
export const ROUNDS: RoundTo[] = [1, 10, 50, 100]; export const MOST = 5000; const TOP = 9_999_999_999;
export type PricePart = { id: string; name: string; brand: string | null; partNumber: string | null; shopId: string; price: number | null; cost: number | null };
/** to = the new price, when it changes. why = what to say when it doesn't. */
export type Result = { to: number | null; why: 'waiting' | 'same' | 'low' | 'high' | 'none' | null; typed: boolean; belowCost: boolean };
export const whyText: Record<Exclude<NonNullable<Result['why']>, 'waiting'>, string> = { same: 'No change', low: 'Too low to cut', high: 'Too high', none: 'No price' };

const cents = (v: number) => BigInt(Math.round(v * 100));
const hundredths = (v: string) => { const [a, b = ''] = v.split('.'); return BigInt(a || '0') * BigInt(100) + BigInt(`${b}00`.slice(0, 2)); };
/** Only digits, one dot and two decimals; ten digits before the dot at most. */
export const cleanAmount = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d\d).+/, '$1').replace(/^(\d{10})\d+/, '$1');
export const isBlank = (v: string) => v === '' || v === '.';

/** Null: ready to use. '': nothing typed yet. Anything else: what's wrong. */
export function ruleProblem(r: Rule): string | null {
  if (isBlank(r.by)) return '';
  const n = hundredths(r.by);
  if (n === BigInt(0)) return 'Enter more than 0';
  if (r.unit === '%' && n > BigInt(r.how === 'raise' ? 50000 : 9900)) return r.how === 'raise' ? '500% at most' : '99% at most';
  return null;
}
/** The price this rule gives, or why it gives none. Exactly half goes up. */
export function byRule(price: number | null, r: Rule): Pick<Result, 'to' | 'why'> {
  if (ruleProblem(r) !== null) return { to: null, why: 'waiting' };
  if (price === null) return { to: null, why: 'none' };
  const old = cents(price); const by = hundredths(r.by); const up = r.how === 'raise'; const step = BigInt(r.round * 100);
  const over = r.unit === '%' ? BigInt(10000) : BigInt(1); // the exact price is top / over
  const top = r.unit === '%' ? old * (up ? over + by : over - by) : up ? old + by : old - by;
  if (!up && top <= BigInt(0)) return { to: null, why: old === BigInt(0) ? 'same' : 'low' };
  const to = ((top * BigInt(2) + over * step) / (BigInt(2) * over * step)) * step;
  if (!up && to <= BigInt(0)) return { to: null, why: 'low' };
  if (up ? to <= old : to >= old) return { to: null, why: 'same' };
  const n = Number(to) / 100;
  return n > TOP ? { to: null, why: 'high' } : { to: n, why: null };
}
/** A price typed by hand wins over the rule. */
export function newPrice(p: Pick<PricePart, 'price' | 'cost'>, r: Rule, typed?: string): Result {
  const hand = typed !== undefined && !isBlank(typed); const to = hand ? Number(typed) : null;
  const got = hand ? (to === p.price ? { to: null, why: 'same' as const } : { to, why: null }) : byRule(p.price, r);
  return { ...got, typed: hand, belowCost: got.to !== null && p.cost !== null && got.to < p.cost };
}
export type PriceHow = 'raise' | 'lower' | 'typed' | 'undo';
