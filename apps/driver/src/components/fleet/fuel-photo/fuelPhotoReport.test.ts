import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isTestServer } from '@roam/api-client/testServer';
import { mapNativeGeoError } from '../../../utils/nativeLocationAccess';
import { missingLocationToReport, readPatiently } from './fuelPhotoReport';

describe('a fill with no location', () => {
  it('is reported with why, only when the fill has none', () => {
    expect(missingLocationToReport({ location: { lat: 18 }, locationMissingReason: 'Location took too long' })).toBeNull();
    expect(missingLocationToReport({ locationMissingReason: 'Location took too long' })).toBe(
      'fill saved with no location: Location took too long',
    );
    expect(missingLocationToReport({})).toContain('no answer yet');
  });

  it('is not reported when the phone has location refused or off', () => {
    for (const code of ['0003', '0007', '0008', '0009']) {
      expect(missingLocationToReport({ locationMissingReason: mapNativeGeoError({ code: `OS-PLUG-GLOC-${code}` }) })).toBeNull();
    }
  });

  it("the phone's own codes are named, and an unknown one keeps its code", () => {
    expect(mapNativeGeoError({ code: 'OS-PLUG-GLOC-0002' })).toBe('Location information unavailable');
    expect(mapNativeGeoError({ code: 'OS-PLUG-GLOC-0010' })).toBe('Location request timed out');
    // The listener stops on "denied": Android's box must not come back every 20 seconds.
    expect(mapNativeGeoError({ code: 'OS-PLUG-GLOC-0009' })).toMatch(/denied/);
    expect(mapNativeGeoError({ code: 'OS-PLUG-GLOC-0016' })).toBe('Failed to get location (OS-PLUG-GLOC-0016)');
    expect(mapNativeGeoError(null)).toBe('Failed to get location');
  });
});

describe('waiting for a photo reading', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const after = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  const waits = (onSlow: () => void) => ({ slowMs: 30_000, limitMs: 60_000, label: 'Pump reading', onSlow });

  it('a slow answer is announced and still used', async () => {
    const slow = vi.fn();
    const got = readPatiently(after(40_000, 'J$5,000'), waits(slow));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(slow).toHaveBeenCalledTimes(1);
    await expect(got).resolves.toBe('J$5,000');
  });

  it('a quick answer never says slow', async () => {
    const slow = vi.fn();
    const got = readPatiently(after(5_000, 1), waits(slow));
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(got).resolves.toBe(1);
    expect(slow).not.toHaveBeenCalled();
  });

  it('no answer at all ends at the limit', async () => {
    const got = expect(readPatiently(new Promise(() => undefined), waits(() => undefined))).rejects.toThrow('longer than 60 seconds');
    await vi.advanceTimersByTimeAsync(60_000);
    await got;
  });
});

it('Sentry is off for a made-up server and on for the live one', () => {
  for (const url of ['https://example.supabase.co', 'http://127.0.0.1:54321', 'http://localhost:54321/']) expect(isTestServer(url)).toBe(true);
  for (const url of ['https://abc.supabase.co', undefined, '']) expect(isTestServer(url)).toBe(false);
});
