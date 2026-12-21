import { describe, it, expect } from 'vitest';
import '../src/parse.js';
const P = globalThis.RoamTtagParse;

const head = ['Product\nAccount Number', 'Plaza Name', 'Rebate Amount', 'Rebate Date & Time'];
const live = [
  ['212100286450', 'Virtual plaza', 'JMD 39.00', '18 Dec 2026\n01:45 PM'],
  ['212100286450', 'Virtual plaza', 'JMD 39.00', '18 Dec 2026 12:45 PM'],
  ['212100286450', 'Virtual plaza', 'JMD 390.00', '15 Dec 2026 08:45 PM'],
];

describe('rebates exactly as on the live T-Tag site (21 Dec 2026)', () => {
  it('reads all rows, including a full JMD 390 rebate', () => {
    const out = P.parseRebatesTable([head, ...live]);
    expect(out.ok).toBe(true);
    expect(out.rebates.map((r) => r.amountMinor)).toEqual([3900, 3900, 39000]);
    expect(out.rebates[0].occurredAt.startsWith('2026-12-18T13:45')).toBe(true);
    expect(out.rebates[0].plazaName).toBe('Virtual plaza');
  });
  it('reads the empty page', () => {
    const out = P.parseRebatesTable([head, ['No records found !']]);
    expect(out.ok).toBe(true);
    expect(out.rebates).toEqual([]);
  });
});
