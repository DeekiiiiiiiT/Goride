import { scanPlugPhoto } from '../shell/scan';
import { smallerFile } from './photo';

/** Reads the number off a photo of the dashboard. It never makes one up: null means they type it, and `why` says so. */
export async function scanOdometer(file: File): Promise<{ reading: number; why?: undefined } | { reading: null; why: string }> {
  if (!navigator.onLine) return { reading: null, why: 'No signal. Type the number' };
  const stop = new AbortController(), late = window.setTimeout(() => stop.abort(), 30_000);
  try {
    let small = file; try { small = await smallerFile(file, 1600); } catch { /* the reader may still open it */ }
    const { reading } = await scanPlugPhoto(small, stop.signal);
    return reading != null && reading >= 0 ? { reading: Math.round(reading) } : { reading: null, why: "We couldn't read it. Type the number" };
  } catch (err) { return { reading: null, why: /too many/i.test(String((err as Error)?.message)) ? "That's 30 scans this hour. Type the number" : "We couldn't read it. Type the number" }; } finally { window.clearTimeout(late); }
}
