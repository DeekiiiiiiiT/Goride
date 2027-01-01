import { describe, expect, it } from 'vitest';
import { formOf, priceLine, problemLine, toSend, type OrderSettings, type Service } from './services';

const s: Service = { service: 'oil_filter', name: 'Oil and filter', on: true, mode: 'set', car: 8000, suv: 9500, pickup: null, parts: 'included', note: '4 litres, 5W-30' };
describe('services', () => {
  it('says the price in one line', () => {
    expect(priceLine(s)).toBe('from J$8,000'); expect(priceLine({ ...s, suv: 8000 })).toBe('J$8,000'); expect(priceLine({ ...s, car: 0, suv: null })).toBe('Free'); expect(priceLine({ ...s, car: 0 })).toBe('from J$0');
    expect(priceLine({ ...s, mode: 'look', car: null, suv: null })).toBe('Look first'); expect(priceLine({ ...s, on: false })).toBe('Off');
  });
  it('says the checking fee', () => {
    const o = { problems: true, fee: 2000, feeOff: true } as OrderSettings;
    expect([problemLine(o), problemLine({ ...o, feeOff: false }), problemLine({ ...o, fee: 0 }), problemLine({ ...o, problems: false })]).toEqual(['J$2,000 to check, off if you fix it', 'J$2,000 to check', 'Free check', 'Off']);
  });
  it('sends what was set, and nothing the server would refuse', () => {
    expect(toSend('oil_filter', formOf(s))).toEqual({ errors: {}, body: { service: 'oil_filter', on: true, mode: 'set', car: 8000, suv: 9500, pickup: null, parts: 'included', note: '4 litres, 5W-30' } });
    expect(toSend('x', { ...formOf(s), same: true }).body).toMatchObject({ car: 8000, suv: 8000, pickup: 8000 }); expect(toSend('x', { ...formOf(s), mode: 'off' }).body).toEqual({ service: 'x', on: false });
    expect(toSend('x', { ...formOf(s), mode: 'look' }).body).toEqual({ service: 'x', on: true, mode: 'look', note: '4 litres, 5W-30' });
    expect(Object.keys(toSend('x', { ...formOf(s), car: '', suv: '', parts: null, note: 'call 876-555-0101' }).errors)).toEqual(['note', 'car', 'parts']);
    expect(toSend('x', { ...formOf(s), suv: '10000000' }).errors).toEqual({ suv: "That's too much" });
  });
  it('knows when every size costs the same', () => { expect(formOf({ ...s, suv: 8000, pickup: 8000 }).same).toBe(true); expect(formOf(s).same).toBe(false); expect(formOf({ ...s, mode: null, on: false, car: null, suv: null }).same).toBe(true); });
});
