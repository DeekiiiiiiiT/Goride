import { describe, expect, it } from 'vitest';
import { evidenceFrom, gpsDoubt, gpsLogFor, metresBetween, pickSpot, readGpsLog, surePoint, sureStation, type GpsReading, type PhotoSpot, type StationNear } from './fillGps';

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
  it("Keron's fill: the reading from 198 m back is too old for the pump photo", () => {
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

describe('surePoint', () => {
  const pumpAt = { opened: T, taken: T + 5000 };
  const at = (readings: GpsReading[], odometer?: { opened: number; taken: number }) =>
    ({ evidence: evidenceFrom({ photos: { pump: pumpAt, ...(odometer ? { odometer } : {}) }, readings }, 'pump') });
  const parked = [-10, -7, -4, 0, 6, 9].map((s, i) => r(s, i % 3));

  it('a parked car with readings that agree is sure', () => {
    const p = surePoint(at(parked));
    expect('lat' in p && metresBetween(p, r(0))).toBeLessThan(3);
  });
  it('too few, too quick, spread out, rolling or rough is not', () => {
    expect(surePoint(at(parked.slice(0, 4)))).toEqual({ why: 'few' });
    expect(surePoint(at([0, 1, 2, 3, 4].map((s) => r(s))))).toEqual({ why: 'few' });
    expect(surePoint(at([0, 2, 4, 6, 8, 10].map((s, i) => r(s, i * 30, { accuracy: 15 }))))).toEqual({ why: 'few' });
    expect(surePoint(at([0, 2, 4, 6, 8, 10].map((s) => r(s, s * 2, { speed: 2 }))))).toEqual({ why: 'few' });
    expect(surePoint(at(parked.map((x) => ({ ...x, accuracy: 30 }))))).toEqual({ why: 'few' });
    expect(surePoint(at([]))).toEqual({ why: 'no_reading' });
  });
  it('one bad jump among good readings does not spoil it', () => {
    const p = surePoint(at([...parked, r(3, 100, { accuracy: 9 })]));
    expect('lat' in p && metresBetween(p, r(0))).toBeLessThan(3);
  });
  it('a reading from before the car parked, handed over late, does not count', () => {
    expect(surePoint(at([...parked.slice(0, 4), r(2, 0, { fixAt: r(-90).fixAt })]))).toEqual({ why: 'few' });
  });
  it('a quick pump photo is backed by the odometer photo on the same spot, not by one elsewhere', () => {
    const odo = { opened: T - 90_000, taken: T - 85_000 };
    const before = (north: number) => [-100, -96, -92, -88, -80].map((s) => r(s, north));
    const quick = [r(-2), r(0), r(3)];
    expect(surePoint(at([...before(0), ...quick], odo))).toHaveProperty('lat');
    expect(surePoint(at([...before(60), ...quick], odo))).toEqual({ why: 'few' });
  });

  const old = (x: Partial<PhotoSpot>) => ({ evidence: { v: 1, wanted: 'pump', pump: { lat: 17.946, lng: -77.073, accuracy: 2, fixAt: 'a', photoAt: '', readings: 10, agree: 10, ...x } } });
  it('the app before this one: the 23 and 24 December fills pass, the 25 December fill does not', () => {
    expect(surePoint(old({ speed: 0 }))).toHaveProperty('lat');
    expect(surePoint(old({ readings: 3, agree: 2, accuracy: 10.6, speed: 0.4 }))).toEqual({ why: 'few' });
    expect(surePoint(old({ speed: 2 }))).toEqual({ why: 'moving' });
    expect(surePoint(old({ accuracy: 35 }))).toEqual({ why: 'weak' });
  });
  it('a fill with no proof at all is not sure', () => {
    expect(surePoint({ lat: 17.9, lng: -77, accuracy: 5 })).toEqual({ why: 'no_reading' });
    expect(surePoint(undefined)).toEqual({ why: 'no_reading' });
  });
});

describe('sureStation', () => {
  const s = (id: string, distanceM: number, x: Partial<StationNear> = {}): StationNear => ({ id, distanceM, status: 'verified', pinChecked: true, ...x });
  it('names the one checked station here', () => {
    expect(sureStation([s('b', 140), s('a', 12)])).toEqual({ stationId: 'a' });
  });
  it('says why not', () => {
    expect(sureStation([])).toEqual({ why: 'no_station' });
    expect(sureStation([s('a', 373), s('b', 393), s('c', 394)])).toEqual({ why: 'no_station' });
    expect(sureStation([s('a', 12, { pinChecked: false })])).toEqual({ why: 'pin_unchecked', stationId: 'a' });
    expect(sureStation([s('a', 12, { status: 'pending' })])).toEqual({ why: 'pin_unchecked', stationId: 'a' });
    expect(sureStation([s('a', 12), s('b', 45, { status: 'pending' })])).toEqual({ why: 'close_rival' });
    expect(sureStation([s('a', 40), s('b', 60)])).toEqual({ why: 'close_rival' });
  });
});

describe('the log a phone sends', () => {
  it('keeps only what was near a photo', () => {
    const log = gpsLogFor([r(-300), r(-5), r(4), r(200)], { pump: { opened: T, taken: T + 3000 } });
    expect(log.readings).toHaveLength(2);
    expect(readGpsLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
  });
  it('rubbish is refused, bad readings are dropped', () => {
    expect(readGpsLog(null)).toBeNull();
    expect(readGpsLog({ readings: 'x', photos: {} })).toBeNull();
    expect(readGpsLog({ readings: [null, 5, { lat: 1 }, r(0, 0, { fixAt: 'x' })], photos: { pump: { opened: 5, taken: 1 } } })).toEqual({ readings: [], photos: {} });
  });
});
