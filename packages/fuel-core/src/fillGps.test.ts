import { describe, expect, it } from 'vitest';
import { gpsDoubt, metresBetween, pickSpot, type GpsReading, type PhotoSpot } from './fillGps';

const T = Date.parse('2026-12-22T14:00:00Z');
const M = 1 / 111_195; // one metre of latitude
const r = (s: number, north = 0, extra: Partial<GpsReading> = {}): GpsReading => ({
  lat: 17.946 + north * M, lng: -77.073, accuracy: 8, atMs: T + s * 1000, fixAt: new Date(T + s * 1000).toISOString(), ...extra,
});

describe('pickSpot', () => {
  it('nothing near the photo = no spot', () => {
    expect(pickSpot([], T, T)).toBeUndefined();
    expect(pickSpot([r(-60), r(90)], T, T + 5000)).toBeUndefined();
  });
  it("Kenny's fill: the reading from 198 m back is too old for the pump photo", () => {
    const s = pickSpot([r(-120, -198), r(-2), r(1, 3), r(8, 2)], T, T + 6000)!;
    expect(metresBetween(s, r(0))).toBeLessThan(5);
    expect(s).toMatchObject({ readings: 3, agree: 3 });
  });
  it('one sharp jump loses to readings that agree', () => {
    const s = pickSpot([r(-3, 0, { accuracy: 12 }), r(-1, 150, { accuracy: 2 }), r(2, 4, { accuracy: 11 })], T, T + 3000)!;
    expect(metresBetween(s, r(0))).toBeLessThan(6);
    expect(s.agree).toBe(2);
  });
  it('the sharpest of the readings that agree wins', () => {
    expect(pickSpot([r(-3, 0, { accuracy: 30 }), r(0, 2, { accuracy: 5 }), r(3, 3, { accuracy: 14 })], T, T)!.accuracy).toBe(5);
  });
  it('driving off right after the photo keeps the pump', () => {
    const s = pickSpot([r(-2), r(0, 1), r(8, 60, { speed: 12, accuracy: 3 }), r(12, 130, { speed: 14, accuracy: 3 })], T, T + 1000)!;
    expect(metresBetween(s, r(0))).toBeLessThan(5);
    expect(s.moving).toBeUndefined();
  });
  it('moving all the time is marked, with or without a speed', () => {
    expect(pickSpot([r(0, 0, { speed: 9 }), r(2, 18, { speed: 9 })], T, T)!.moving).toBe(true);
    expect(pickSpot([r(-4, -80), r(0, 0), r(4, 80)], T, T)!.readings).toBe(3);
  });
  it('the same reading twice does not agree with itself', () => {
    expect(pickSpot([r(0), { ...r(0), atMs: T + 2000 }], T, T)!.agree).toBe(1);
  });
  it('bad readings are dropped', () => {
    expect(pickSpot([r(0, 0, { accuracy: 0 }), r(0, 0, { lat: NaN }), r(0, 0, { lat: 0, lng: 0 })], T, T)).toBeUndefined();
  });
});

describe('gpsDoubt', () => {
  const spot = (north = 0, x: Partial<PhotoSpot> = {}): PhotoSpot => ({ lat: 17.946 + north * M, lng: -77.073, accuracy: 8, fixAt: '', photoAt: '', readings: 4, agree: 3, ...x });
  const loc = (pump?: PhotoSpot, odometer?: PhotoSpot, wanted: 'pump' | 'odometer' = 'pump') => ({ evidence: { v: 1, wanted, pump, odometer } });

  it('older fills carry no evidence, so no doubt', () => {
    expect(gpsDoubt({ lat: 1, lng: 2, accuracy: 8 })).toBeNull();
    expect(gpsDoubt(null)).toBeNull();
  });
  it('still, sharp, agreeing readings are trusted', () => {
    expect(gpsDoubt(loc(spot(), spot(30)))).toBeNull();
    expect(gpsDoubt(loc(undefined, spot(), 'odometer'))).toBeNull();
  });
  it('each reason', () => {
    expect(gpsDoubt(loc(undefined, spot()))).toBe('no_reading');
    expect(gpsDoubt(loc(spot(0, { moving: true })))).toBe('moving');
    expect(gpsDoubt(loc(spot(), spot(198)))).toBe('apart');
    expect(gpsDoubt(loc(spot(0, { accuracy: 80 })))).toBe('weak');
    expect(gpsDoubt(loc(spot(0, { agree: 1 })))).toBe('single');
    expect(gpsDoubt(loc(spot(), spot(0, { mock: true })))).toBe('mock');
  });
  it('one reading at the pump is enough when the odometer photo agrees', () => {
    expect(gpsDoubt(loc(spot(0, { agree: 1, fixAt: 'b' }), spot(20, { fixAt: 'a' })))).toBeNull();
    expect(gpsDoubt(loc(spot(0, { agree: 1, fixAt: 'a' }), spot(0, { fixAt: 'a' })))).toBe('single');
    expect(gpsDoubt(loc(spot(0, { agree: 1, fixAt: 'b' }), spot(120, { fixAt: 'a' })))).toBe('single');
  });
  it('two rough photo spots are not called apart inside their own error', () => {
    expect(gpsDoubt(loc(spot(0, { accuracy: 45 }), spot(190, { accuracy: 160 })))).toBeNull();
  });
});
