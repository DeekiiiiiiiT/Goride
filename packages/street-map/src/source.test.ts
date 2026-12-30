import { describe, expect, it } from 'vitest';
import { enlarge, touches } from './source';

const JM: [number, number, number, number] = [-78.6, 17.5, -75.9, 18.7];
const square = (x: number, y: number, to: number, geomType = 3) => { const p = (a: number, b: number) => { const v = { x: a, y: b, clone: () => p(v.x, v.y), mult: (k: number) => { v.x *= k; v.y *= k; return v; }, add: (o: { x: number; y: number }) => { v.x += o.x; v.y += o.y; return v; } }; return v; }; return { geomType, props: {}, numVertices: 3, bbox: { minX: x, minY: y, maxX: to, maxY: to }, geom: [[p(x, y), p(to, y), p(to, to)]] }; };

describe('which country a piece of map is in', () => {
  it('Kingston at street level is in Jamaica, Miami is not', () => {
    expect(touches(JM, { z: 15, x: 9392, y: 14728 })).toBe(true);
    expect(touches(JM, { z: 15, x: 9047, y: 13951 })).toBe(false);
  });
  it('the whole world touches every country', () => { expect(touches(JM, { z: 0, x: 0, y: 0 })).toBe(true); });
});
describe('land and sea from far away, drawn bigger', () => {
  const from = new Map([['earth', [square(0, 0, 64), square(400, 400, 500)]], ['water', [square(10, 10, 20, 1)]], ['roads', [square(0, 0, 512)]]]) as never;
  it('keeps only the land this piece shows, moved and grown to fit', () => {
    const out = enlarge(from, 512, 4, 0, 0);
    expect([...out.keys()]).toEqual(['earth', 'water']); expect(out.get('earth')).toHaveLength(1); expect(out.get('water')).toHaveLength(0);
    expect(out.get('earth')![0].bbox).toEqual({ minX: 0, minY: 0, maxX: 256, maxY: 256 });
  });
  it('the far corner shows the other land', () => { const [land] = enlarge(from, 512, 4, 3, 3).get('earth')!; expect(land.bbox.minX).toBe(64); expect(land.geom[0][0]).toMatchObject({ x: 64, y: 64 }); });
});
