import { describe, expect, it } from 'vitest';
import { fromWords, minutesLeft, stateNow, untilWords, type Hold } from './holds';

const at = (s: string) => Date.parse(s); const JM = 'America/Jamaica';
const shop = (hours: Hold['shop']['hours'], timeZone = JM) => ({ hours, timeZone }) as Hold['shop'];
const week = (h: [string, string] | null) => Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, h]));

describe('holds', () => {
  it('goes by the clock: 30 minutes for the shop, and the end of a hold', () => {
    const w = { state: 'waiting' as const, answerBy: '2026-12-28T15:30:00Z', until: null };
    expect([stateNow(w, at('2026-12-28T15:29:59Z')), stateNow(w, at('2026-12-28T15:30:00Z')), stateNow(w, at('2026-12-28T16:00:00Z'), true)]).toEqual(['waiting', 'no_answer', 'waiting']);
    const h = { state: 'held' as const, answerBy: null, until: '2026-12-29T05:00:00Z' };
    expect([stateNow(h, at('2026-12-29T04:59:59Z')), stateNow(h, at('2026-12-29T05:00:00Z'))]).toEqual(['held', 'ran_out']);
    expect([minutesLeft(w, at('2026-12-28T15:00:00Z')), minutesLeft(w, at('2026-12-28T15:29:50Z'))]).toEqual([30, 1]);
  });
  it('until: when the shop closes that day, by the shop’s clock', () => {
    const now = at('2026-12-28T15:00:00Z'); // Monday, 10 in the morning in Jamaica
    const say = (until: string, hours: Hold['shop']['hours'], n = now) => untilWords({ until, shop: shop(hours) }, n);
    expect(say('2026-12-29T05:00:00Z', week(['08:00', '17:00']))).toBe('5 PM today');
    expect(say('2026-12-30T05:00:00Z', week(['08:00', '16:30']))).toBe('4:30 PM tomorrow');
    expect(say('2027-01-03T05:00:00Z', week(['08:00', '17:00']))).toBe('5 PM Sat 2 Jan');
    expect(say('2026-12-28T17:15:00Z', week(['08:00', '17:00']))).toBe('12:15 PM today');
    // Closed already, no hours, open all day, or past midnight: only the day is sure.
    expect(say('2026-12-29T05:00:00Z', week(['08:00', '17:00']), at('2026-12-28T23:00:00Z'))).toBe('the end of today');
    for (const h of [null, week(null), week(['00:00', '24:00']), week(['18:00', '02:00'])]) expect(say('2026-12-29T05:00:00Z', h)).toBe('the end of today');
  });
  it('the shop’s own country, not the phone’s', () => {
    expect(untilWords({ until: '2026-12-29T00:00:00Z', shop: shop(week(['09:00', '18:00']), 'Africa/Accra') }, at('2026-12-28T10:00:00Z'))).toBe('6 PM today');
    expect([fromWords('2026-12-28T13:00:00Z', JM, at('2026-12-28T12:00:00Z')), fromWords('2026-12-29T13:30:00Z', JM, at('2026-12-28T23:00:00Z')), fromWords('2026-12-31T13:00:00Z', JM, at('2026-12-28T23:00:00Z'))]).toEqual(['8 AM', '8:30 AM tomorrow', '8 AM Thu 31 Dec']);
  });
});
