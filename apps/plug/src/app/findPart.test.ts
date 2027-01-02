import { describe, expect, it } from 'vitest';
import { closest, matches } from './FindPart';

const pads = { part_name: 'Front brake pad set', manufacturer: 'Toyota', oem_part_number: '04465-B1010', also_known_as: ['Disc pads'] };
describe('searching the car\'s own parts', () => {
  it('finds every word, in any order, in the name, maker or other names', () => { for (const q of ['pad', 'PADS', 'brake front', 'toyota pads', 'disc']) expect(matches(pads, q), q).toBe(true); });
  it('finds a number with or without its dashes', () => { for (const q of ['04465', '04465b1010', '04465 B1010', '04465-b10']) expect(matches(pads, q), q).toBe(true); });
  it("doesn't find what isn't there", () => { for (const q of ['rear pads', 'bumper', '99999', '- .']) expect(matches(pads, q), q).toBe(false); });
});

describe('sent from a service or a hold', () => {
  const rows = [pads, { part_name: 'Oil filter' }, { part_name: 'Engine mount' }], near = (q: string) => closest(rows, (r) => r, q).map((r) => r.part_name);
  it('finds the closest', () => { expect(near('Inspect brake pads')).toEqual(['Front brake pad set']); expect(near('Engine oil filter')).toEqual(['Oil filter']); expect(near('Front brake pads (genuine)')).toEqual(['Front brake pad set']); });
  it('finds none when nothing is like it', () => { for (const q of ['Coolant', 'Check and clean', '']) expect(near(q), q).toEqual([]); });
});
