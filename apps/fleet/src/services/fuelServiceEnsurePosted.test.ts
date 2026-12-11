import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/authHeaders', () => ({ requireAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));

import { fuelService } from './fuelService';

describe('fuelService.ensurePostedEntries', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('runs one heal at a time: callers at the same moment share one request (25 Nov double rows)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const fetchMock = vi.fn(async () => {
      await gate;
      return new Response(JSON.stringify({ healed: 2, blocked: 0 }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const a = fuelService.ensurePostedEntries(40);
    const b = fuelService.ensurePostedEntries(40);
    const c = fuelService.ensurePostedEntries(40);
    release();
    const results = await Promise.all([a, b, c]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.healed === 2)).toBe(true);

    // Once finished, the next refresh runs again.
    await fuelService.ensurePostedEntries(40);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not re-send when the server answers with an error', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await fuelService.ensurePostedEntries(40);
    expect(out).toEqual({ healed: 0, blocked: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
