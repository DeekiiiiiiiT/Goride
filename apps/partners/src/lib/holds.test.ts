import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayProblem, findHolds, freeOf, groupHolds, holdText, mostFrom, untilBody, untilText, untilWords } from './holds';
import type { Hold } from './types';

const h = (o: Partial<Hold> = {}): Hold => ({ id: 'h', itemId: 'i', name: 'Front brake pads', brand: 'Toyota', partNumber: '04465', shopId: 's', qty: 1, price: 4500, customer: 'Andre Brown', phone: '876 555 0142', until: '2026-12-24T05:00:00Z', ranOut: false, at: '', who: '', onHand: 3, held: 1, ...o });
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-22T15:00:00-05:00')); });
afterEach(() => { vi.useRealTimers(); });

describe('holds', () => {
  it('free is what is in stock less what is held, never below 0', () => {
    expect([freeOf({ onHand: 3, held: 2 }), freeOf({ onHand: 1, held: 2 }), mostFrom({ onHand: 3, held: 2 }, h({ qty: 2 })), mostFrom({ onHand: 1, held: 2 }, h({ qty: 1 })), mostFrom({ onHand: 3, held: 2 }, h({ qty: 2, ranOut: true })), mostFrom({ onHand: 3, held: 2 }, null)]).toEqual([1, 0, 3, 1, 1, 1]);
  });
  it('until: what is sent and what is said, around midnight in Jamaica', () => {
    expect([untilBody('2h', ''), untilBody('today', ''), untilBody('tomorrow', ''), untilBody('3days', ''), untilBody('day', '2027-01-05')]).toEqual([{ hours: 2 }, { day: '2026-12-22' }, { day: '2026-12-23' }, { day: '2026-12-25' }, { day: '2027-01-05' }]);
    expect([untilWords('tomorrow', ''), untilWords('2h', ''), untilWords('day', '')]).toEqual(['Until the end of Wed 23 Dec', 'Until 5:00 pm', null]);
    expect([untilText(h()), untilText(h({ until: '2026-12-23T05:00:00Z' })), untilText(h({ until: '2026-12-22T21:15:00Z' })), untilText(h({ until: '2026-12-23T06:15:00Z' }))]).toEqual(['Wed 23 Dec', 'Today', '4:15 pm', 'Wed 23 Dec, 1:15 am']);
    vi.setSystemTime(new Date('2026-12-22T23:30:00-05:00')); expect([untilWords('2h', ''), untilWords('today', '')]).toEqual(['Until Wed 23 Dec, 1:30 am', 'Until the end of Tue 22 Dec']);
    expect([dayProblem(''), dayProblem('2026-12-21'), dayProblem('2026-12-22'), dayProblem('2027-01-21'), dayProblem('2027-01-22')]).toEqual(['Pick a day.', 'This day has passed.', null, null, '30 days at most.']);
  });
  it('groups: missing first, then today, later, ran out', () => {
    const all = [h({ id: 'later' }), h({ id: 'today', until: '2026-12-22T21:15:00Z' }), h({ id: 'missing', onHand: 0 }), h({ id: 'out', ranOut: true, onHand: 0, held: 0, until: '2026-12-22T18:00:00Z' })];
    expect(groupHolds(all).map((g) => [g.name, g.holds.map((x) => x.id).join()])).toEqual([['Missing', 'missing'], ['Ends today', 'today'], ['Later', 'later'], ['Ran out', 'out']]);
  });
  it('finds by customer, phone or part', () => {
    const all = [h(), h({ id: '2', customer: 'Kerry-Ann Hall', phone: null, name: 'Car battery', brand: 'Yuasa', partNumber: null })];
    expect(['brown andre', '5550142', '(876) 555', 'yuasa', '04465', 'zzz', ' '].map((w) => findHolds(all, w).length)).toEqual([1, 1, 1, 1, 1, 0, 2]);
  });
  it('the WhatsApp words never have the customer in them', () => {
    expect(holdText(h({ qty: 2 }), 'Half Way Tree Auto')).toBe("Hi, this is Half Way Tree Auto. We're holding 2 × Front brake pads, Toyota at J$4,500 each for you until the end of Wed 23 Dec.");
    expect(holdText(h({ until: '2026-12-22T21:15:00Z', price: null }), 'X')).toBe("Hi, this is X. We're holding 1 × Front brake pads, Toyota for you until 4:15 pm.");
    expect(holdText(h({ ranOut: true }), 'X')).toBe('Hi, this is X. We were holding 1 × Front brake pads, Toyota at J$4,500 for you. Do you still want it?');
  });
});
