import { describe, expect, it } from 'vitest';
import { canSaveDrafts, fileRows, importChip, publishInOrder, readMapFile } from './importsApi';

describe('imports', () => {
  it('U10 lets a checked file become drafts once, with nothing broken', () => {
    expect(canSaveDrafts({ dry_run: true, counts: { matched: 3 } })).toBe(true);
    expect(canSaveDrafts({ dry_run: true, counts: { matched: 3, broken: 1 } })).toBe(false);
    expect(canSaveDrafts({ dry_run: true, counts: { matched: 3, drafts_saved: 3 } })).toBe(false);
    expect(canSaveDrafts({ dry_run: false, counts: { matched: 3 } })).toBe(false);
    expect(canSaveDrafts({ dry_run: true, counts: { matched: 0, unknown: 2 } })).toBe(false);
  });

  it('reads a map file, whatever way it spells the area code', () => {
    expect(readMapFile('{"features":[{"properties":{"PCODE":" JM01 "}},{"properties":{}}]}')).toEqual([{ properties: { PCODE: ' JM01 ' }, pcode: 'JM01' }, { properties: {} }]);
    expect(() => readMapFile('hello')).toThrow("That isn't a map file");
    expect(() => readMapFile('{"features":[]}')).toThrow('This file has no areas');
  });

  it('puts the areas that need work first', () => {
    expect(fileRows([{ pcode: 'a', matched: true, valid: true }, { pcode: 'b', matched: false }, { pcode: 'c', matched: true, valid: false }]).map((row) => row.state)).toEqual(['broken', 'unknown', 'good']);
  });

  it('U12 colours the chip from broken, then unknown, then matched', () => {
    expect(importChip(1, 0)).toEqual({ label: '1 broken', tone: 'red' });
    expect(importChip(0, 2)).toEqual({ label: '2 unknown', tone: 'amber' });
    expect(importChip(0, 0)).toEqual({ label: 'All matched', tone: 'green' });
  });

  it('U14 stops at the first failure and reports what went live', async () => {
    const result = await publishInOrder(
      [
        { pcode: 'JM01', level: 1 },
        { pcode: 'JM0101', level: 2 },
        { pcode: 'JM02', level: 1 },
      ],
      async (area) => {
        if (area.pcode === 'JM0101') throw new Error('stopped');
      },
    );
    expect(result.live).toEqual(['JM01', 'JM02']);
    expect(result.stopped).toBe('JM0101');
  });
});
