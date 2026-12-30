import { scanPlugPhoto } from './scan';
import { smallerFile } from './photo';

/** A photo that takes longer than this is typed instead. */
export const PHOTO_MS = 30_000;
type Read = { reading: number; why?: undefined; again?: undefined } | { reading: null; why: string; /** Another photo may work. */ again: boolean };

/** Reads the number off a photo of the dashboard. It never makes one up: null means they type it, and `why` says so. */
export async function scanOdometer(file: File): Promise<Read> {
  if (!navigator.onLine) return { reading: null, why: 'No signal. Type the number', again: false };
  const stop = new AbortController(), late = window.setTimeout(() => stop.abort(), PHOTO_MS);
  try {
    let small = file; try { small = await smallerFile(file, 1600); } catch { /* the reader may still open it */ }
    const { reading } = await scanPlugPhoto(small, stop.signal);
    return reading != null && reading >= 0 ? { reading: Math.round(reading) } : { reading: null, why: "We couldn't read it. Type the number", again: true };
  } catch (err) { return { reading: null, why: whyNot(err as { message?: string; code?: string }), again: false }; } finally { window.clearTimeout(late); }
}
/** Their share of photo reading is used up: the server says which. A new photo wouldn't help. */
export function whyNot(err: { message?: string; code?: string } | null): string {
  const said = String(err?.message || '');
  if (String(err?.code || '').startsWith('AI_ALLOWANCE') && said) return said.replace(/\.$/, '');
  return /too many/i.test(said) ? "That's 30 scans this hour. Type the number" : "We couldn't read it. Type the number";
}
