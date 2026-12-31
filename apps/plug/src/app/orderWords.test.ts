import { describe, expect, it } from 'vitest';
import { againOf, chipOf, isOpen, mid, minutesLeft, pastOf, signOf, stopsDone, waits, type Order } from './orderWords';

const now = Date.parse('2026-12-31T19:00:00Z'); // 2 PM in Jamaica
const o = (more: Partial<Order> = {}): Order => ({ id: 'o', code: '482113', state: 'asked', what: 'Oil and filter', comeAt: '2027-01-05T14:00:00Z', answerBy: '2026-12-31T19:30:00Z', offer: null, car: { make: 'Toyota', model: 'Roomy', year: 2020, size: 'suv' }, jobs: [], wants: [{ kind: 'brakes', name: 'Brakes' }], problem: null, fee: null, feeOff: false, feeTaken: null, agreed: 0, bill: null, paid: null, reason: null, pricesOpen: false, askedAt: '2026-12-31T19:00:00Z', endedAt: null, movedAt: '2026-12-31T19:00:00Z', timeZone: 'America/Jamaica', country: 'JM', money: 'J$', open: true, plate: null, savedCar: true, asking: false, name: null, phone: null, shop: { name: "Dave's", place: 'p' }, events: null, ...more } as Order);
describe('an order, in words', () => {
  it('says each state', () => {
    expect(signOf(o(), now)).toMatchObject({ kind: 'wait', title: 'Waiting for the shop', line: 'They answer by 2:30 PM' }); expect(signOf(o({ state: 'accepted' }), now).title).toBe("You're booked"); expect(signOf(o({ state: 'refused', reason: 'fully_booked' }), now).line).toBe('Fully booked');
    expect(signOf(o({ state: 'working', pricesOpen: true }), now).title).toBe('Your OK is needed'); expect(chipOf(o({ state: 'at_shop', pricesOpen: true }), now)).toEqual({ kind: 'wait', text: 'Your OK is needed' });
    const offer = { at: '2026-12-31T21:00:00Z', by: 'shop', until: '2026-12-31T20:00:00Z' } as const; expect(signOf(o({ state: 'offered', offer }), now).line).toBe('They can do today, 4:00 PM'); expect(mid('Tomorrow, 9:00 AM')).toBe('tomorrow, 9:00 AM');
  });
  it('knows what is open, waiting, and how far it got', () => {
    expect([isOpen('ready'), isOpen('done')]).toEqual([true, false]); expect([waits(o()), waits(o({ state: 'working' })), waits(o({ state: 'working', pricesOpen: true }))]).toEqual([true, false, true]);
    expect([stopsDone(o()), stopsDone(o({ state: 'ready' })), stopsDone(o({ state: 'cancelled' }))]).toEqual([0, 4, null]); expect(minutesLeft('2026-12-31T18:00:00Z', now)).toBe(1);
  });
  it('tells what happened, the latest first', () => { expect(pastOf(o({ events: [{ what: 'asked', who: 'customer', time: null, at: '2026-12-31T18:00:00Z' }, { what: 'offer', who: 'shop', time: '2027-01-05T19:00:00Z', at: '2026-12-31T18:10:00Z' }] }), now).map((x) => x.words)).toEqual([expect.stringMatching(/^The shop offered, Tue 5 Jan/), 'Order sent']); });
  it('carries it to another shop, with the words from this phone', () => {
    const again = againOf(o({ problem: { area: 'noise', words: null, canDrive: true } }), { problem: { area: 'noise', words: 'It squeals', canDrive: true } } as never); expect(again).toMatchObject({ services: ['brakes'], not: 'p', car: null, problem: { words: 'It squeals' } });
  });
});
