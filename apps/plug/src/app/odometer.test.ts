import { describe, expect, it, vi } from 'vitest';

vi.mock('./scan', () => ({ scanPlugPhoto: vi.fn() }));
import { whyNot } from './odometer';

describe('why a dashboard photo gave no number', () => {
  it("a used-up share says so, so nobody keeps taking photos", () => {
    expect(whyNot({ message: "That's today's photo limit. Type the reading.", code: 'AI_ALLOWANCE_DAY' })).toBe("That's today's photo limit. Type the reading");
    expect(whyNot({ message: "That's this month's photo limit. Type the reading.", code: 'AI_ALLOWANCE_MONTH' })).toBe("That's this month's photo limit. Type the reading");
  });
  it('the hourly limit and an unreadable photo keep their own words', () => {
    expect(whyNot({ message: 'Too many scans this hour' })).toMatch(/30 scans this hour/);
    for (const err of [null, { message: 'Could not read the odometer' }, { message: 'x', code: 'PROVIDER_BLOCKED_KILLSWITCH' }]) expect(whyNot(err)).toBe("We couldn't read it. Type the number");
  });
});
