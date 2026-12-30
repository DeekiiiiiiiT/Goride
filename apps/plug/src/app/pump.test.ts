import { describe, expect, it, vi } from 'vitest';

vi.mock('./scan', () => ({ scanPlugPhoto: vi.fn(), scanPumpPhoto: vi.fn() }));
import { scanPumpPhoto } from './scan';
import { oddPrice, pumpSaid, scanPump, whyNoPump } from './pump';

const PHOTO = new File(['x'], 'pump.jpg', { type: 'image/jpeg' });
describe('the pump photo', () => {
  it('both numbers: nothing to say; one missing: which one to type; none: another photo', () => {
    expect(pumpSaid({ amount: 6244, litres: 35 })).toEqual({ amount: 6244, litres: 35 });
    expect(pumpSaid({ amount: null, litres: 35 }).why).toBe('Type what you paid');
    expect(pumpSaid({ amount: 6244, litres: null }).why).toBe('Type the litres');
    expect(pumpSaid({ amount: null, litres: null })).toMatchObject({ why: 'Take a photo of the pump', again: true });
  });
  it('a limit says so in our words; a broken server never shows its own', () => {
    expect(whyNoPump({ message: "That's today's photo limit. Type the numbers", code: 'limit' })).toBe("That's today's photo limit. Type the numbers");
    expect(whyNoPump({ message: "That's today's photo limit. Type the reading.", code: 'AI_ALLOWANCE_DAY' })).toBe("That's today's photo limit. Type the numbers");
    for (const err of [null, { message: 'secret' }, { message: 'secret', code: 'down' }]) expect(whyNoPump(err)).toBe("We couldn't read it. Type the numbers");
  });
  it('with no signal nothing is sent', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(await scanPump(PHOTO, 'JM')).toEqual({ amount: null, litres: null, why: 'No signal. Type the numbers' }); expect(scanPumpPhoto).not.toHaveBeenCalled(); vi.unstubAllGlobals();
  });
});
describe('the price a litre', () => {
  const JM = { low: 150, high: 300 };
  it('asks about a lost decimal point, and never where no prices are set', () => {
    expect(oddPrice(6244, 35, JM)).toBe(false); expect(oddPrice(6000, 3000, JM)).toBe(true); expect(oddPrice(300_000, 35, JM)).toBe(true);
    expect([oddPrice(150, 1, JM), oddPrice(300, 1, JM)]).toEqual([false, false]);
    for (const none of [null, undefined]) expect(oddPrice(6000, 3000, none)).toBe(false);
  });
});
