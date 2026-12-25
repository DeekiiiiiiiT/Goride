import { describe, expect, it } from 'vitest';
import { kindLabel, pointInJamaica, sameKind } from './pinsApi';

describe('map pins', () => {
  it('names the kinds in plain words', () => {
    expect(['town_centre', 'landmark', 'junction', 'poi'].map(kindLabel)).toEqual(['Town centre', 'Landmark', 'Junction', 'Pin']);
    expect(sameKind('poi', 'other')).toBe(true);
    expect(sameKind('landmark', 'junction')).toBe(false);
  });
  it('U7 rejects a point at 0,0 before it is saved', () => {
    expect(pointInJamaica(0, 0)).toBe(false);
    expect(pointInJamaica(17.9961, -76.9547)).toBe(true);
  });
});
