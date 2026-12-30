import { PHOTO_MS } from './odometer';
import { smallerFile } from './photo';
import { scanPumpPhoto } from './scan';

export type PumpRead = { amount: number | null; litres: number | null; /** What to say. Nothing when both numbers came through. */ why?: string; /** Another photo may work: it wasn't a pump, or nothing could be read. */ again?: boolean };
/** The amount and the litres off a photo of the pump or the receipt. It never makes one up: an empty one is typed. */
export async function scanPump(file: File, country: string | null): Promise<PumpRead> {
  if (!navigator.onLine) return { amount: null, litres: null, why: 'No signal. Type the numbers' };
  const stop = new AbortController(), late = window.setTimeout(() => stop.abort(), PHOTO_MS);
  try {
    let small = file; try { small = await smallerFile(file, 1600); } catch { /* the reader may still open it */ }
    return pumpSaid(await scanPumpPhoto(small, country, stop.signal));
  } catch (err) { return { amount: null, litres: null, why: whyNoPump(err as { message?: string; code?: string }) }; } finally { window.clearTimeout(late); }
}
export function pumpSaid({ amount, litres }: { amount: number | null; litres: number | null }): PumpRead {
  if (amount == null && litres == null) return { amount, litres, why: 'Take a photo of the pump', again: true };
  return { amount, litres, ...(amount == null ? { why: 'Type what you paid' } : litres == null ? { why: 'Type the litres' } : {}) };
}
/** A limit, a switch or a photo it can't open: the server says which. Anything else is just typed. */
export function whyNoPump(err: { message?: string; code?: string } | null): string {
  const said = String(err?.message || ''), code = String(err?.code || '');
  if (said && (code.startsWith('AI_ALLOWANCE') || ['limit', 'too_big', 'unreadable', 'off', 'suspended'].includes(code))) return said.replace(/\.$/, '').replace(/Type the reading$/, 'Type the numbers');
  return "We couldn't read it. Type the numbers";
}
/** The price a litre is one nobody pays there: a lost decimal point, or the two numbers the wrong way round. No range set: never. */
export const oddPrice = (paid: number, litres: number, range: { low: number; high: number } | null | undefined) => Boolean(range && (paid / litres < range.low || paid / litres > range.high));
