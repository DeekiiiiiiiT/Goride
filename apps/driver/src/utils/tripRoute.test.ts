import { describe, expect, it } from 'vitest';
import type { RoutePoint } from '../types/tripSession';
import { cleanRoute, distanceInfoOf, measureRoute, mergeRoute, metresBetween, thinRoute, withRoadKm } from './tripRoute';

// Made-up drives on a grid at sea: 0.001° north = 111 m.
const T0 = Date.UTC(2026, 0, 5, 12, 0, 0);
const at = (sec: number, km: number, extra: Partial<RoutePoint> = {}): RoutePoint => ({ lat: 10 + km / 111.195, lon: 10, timestamp: T0 + sec * 1000, accuracy: 8, ...extra });
/** 36 km/h: 10 m a second, one point every `every` seconds. */
const drive = (fromSec: number, toSec: number, every = 5): RoutePoint[] => {
  const out: RoutePoint[] = [];
  for (let s = fromSec; s <= toSec; s += every) out.push(at(s, s / 100));
  return out;
};
const measure = (points: RoutePoint[], endSec: number, end: RoutePoint | null = points[points.length - 1] ?? null, start: RoutePoint | null = at(0, 0)) =>
  measureRoute({ points, startedAt: T0, endedAt: T0 + endSec * 1000, start, end });

describe('a whole route', () => {
  it('45 minutes recorded all the way: the real km, not an estimate', () => {
    const m = measure(drive(0, 2700), 2700);
    expect(m.distanceKm).toBeCloseTo(27, 1);
    expect(m).toMatchObject({ gaps: [], estimated: false, longestGapSec: 5 });
  });

  it('waiting 20 minutes with one point every 30 s adds no km and is no hole', () => {
    const wander = [0, 6, -5, 8, -7, 3];
    const wait = Array.from({ length: 40 }, (_, i) => at(600 + (i + 1) * 30, 6 + wander[i % 6] / 1000));
    const after = drive(0, 600).map((p) => ({ ...p, lat: p.lat + 6 / 111.195, timestamp: p.timestamp + 1830_000 }));
    const m = measure([...drive(0, 600), ...wait, ...after], 2430);
    expect(m.distanceKm).toBeCloseTo(12, 1);
    expect(m.estimated).toBe(false);
  });
});

describe('holes', () => {
  it('ten minutes missing in the middle: found, estimated, never the bare straight line', () => {
    const m = measure([...drive(0, 600), ...drive(1200, 1800)], 1800);
    expect(m.gaps).toHaveLength(1);
    expect(m.gaps[0]).toMatchObject({ seconds: 600, straightKm: 6 });
    expect(m.recordedKm).toBeCloseTo(12, 1);
    expect(m.distanceKm).toBeCloseTo(12 + 6 * 1.3, 1);
    expect(m.estimated).toBe(true);
  });

  it('recording cut off 16 seconds after the start of a 45 minute trip: not 0.13 km', () => {
    const m = measure(drive(0, 16, 8), 2700, at(2700, 18));
    expect(m.distanceKm).toBeGreaterThan(20);
    expect(m.estimated).toBe(true);
    expect(m.gaps).toHaveLength(1);
  });

  it('cut off at once, and no location at the end either: not known, never the few metres it saw', () => {
    const m = measure(drive(0, 16, 8), 2700, null);
    expect(m.distanceKm).toBeNull();
    expect(m.estimated).toBe(true);
    expect(m.gaps).toHaveLength(0);
    expect(m.longestGapSec).toBe(2684);
  });

  it('cut off near the end with no location there: the km it saw are kept, but marked', () => {
    const m = measure(drive(0, 2100), 2700, null);
    expect(m.distanceKm).toBeGreaterThan(5);
    expect(m.estimated).toBe(true);
  });

  it('cut off less than half-way: the many km it saw are still kept, but marked', () => {
    const m = measure(drive(0, 1000), 2700, null);
    expect(m.distanceKm).toBeGreaterThan(5);
    expect(m.estimated).toBe(true);
  });

  it('gone and back to the same place while blind: no km to add, but marked', () => {
    const m = measure([...drive(0, 60), at(1500, 0.6), at(1505, 0.65)], 1505);
    expect(m.gaps).toHaveLength(0);
    expect(m.estimated).toBe(true);
  });

  it('recording began late: the first stretch is a hole from the start place', () => {
    const m = measure(drive(300, 900), 900);
    expect(m.gaps[0]).toMatchObject({ seconds: 300, straightKm: 3 });
    expect(m.estimated).toBe(true);
  });

  it('two minutes without a point at the same place is not a hole', () => {
    expect(measure([...drive(0, 60), at(180, 0.6), at(185, 0.65)], 185).estimated).toBe(false);
  });
});

describe('nothing known', () => {
  it('no location at all: no distance, never 0 km', () => {
    expect(measure([], 1800, null, null)).toMatchObject({ distanceKm: null, estimated: true, longestGapSec: 1800 });
  });
  it('only the start place: no distance', () => {
    expect(measure([], 1800, null).distanceKm).toBeNull();
  });
  it('only start and end: an estimate between them', () => {
    const m = measure([], 1800, at(1800, 10));
    expect(m.distanceKm).toBeCloseTo(13, 1);
    expect(m.estimated).toBe(true);
  });
});

describe('bad points', () => {
  it('drops a jump far away and back, a very rough point, (0,0) and broken rows', () => {
    const good = drive(0, 60);
    const bad = [at(22, 60), at(33, 0.3, { accuracy: 900, lon: 10.02 }), { ...at(41, 0), lat: 0, lon: 0 }, { ...at(42, 0), lat: NaN }];
    expect(cleanRoute([...good, ...bad])).toEqual(good);
  });
  it('a wrong first point is replaced once two points agree', () => {
    const good = drive(5, 60);
    expect(cleanRoute([at(0, 80), ...good])).toEqual(good);
  });
});

describe('coming back after the app was closed', () => {
  it('saved points and the recorder file join without doubles, in time order', () => {
    const file = drive(0, 300);
    const kept = thinRoute(file.slice(0, 40), 10);
    expect(mergeRoute(mergeRoute([], kept), file)).toEqual(file);
    expect(mergeRoute(file, [])).toBe(file);
  });
});

describe('saving', () => {
  it('thins evenly and keeps both ends', () => {
    const all = drive(0, 3600);
    const thin = thinRoute(all, 200);
    expect(thin).toHaveLength(200);
    expect([thin[0], thin[199]]).toEqual([all[0], all[all.length - 1]]);
    const longest = Math.max(...thin.slice(1).map((p, i) => p.timestamp - thin[i].timestamp));
    expect(longest).toBeLessThanOrEqual(25_000);
  });

  it('road km replaces the estimate; an impossible road keeps it', () => {
    const m = measure([...drive(0, 600), ...drive(1200, 1800)], 1800);
    const info = distanceInfoOf(m);
    expect(info).toMatchObject({ gapCount: 1, gapMethod: 'straight_line' });
    expect(withRoadKm(info, m.gaps, [7.4])).toMatchObject({ distanceKm: 19.4, info: { gapKm: 7.4, gapMethod: 'road' } });
    for (const wrong of [2, 90, null, undefined, NaN]) {
      expect(withRoadKm(info, m.gaps, [wrong])).toMatchObject({ distanceKm: m.distanceKm, info: { gapMethod: 'straight_line' } });
    }
  });

  it('metres are metres', () => {
    expect(metresBetween(at(0, 0), at(1, 1))).toBeCloseTo(1000, 0);
  });
});
