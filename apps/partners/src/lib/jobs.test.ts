import { describe, expect, it } from 'vitest';
import { billOf, byThisClock, chipOf, eventWords, ifAll, inLane, orderNo, priceBody, priceErrors, readyBody, stillOpen, stopsDone, wantsOf, type Job, type JobLine, type PriceDraft } from './jobs';

const line = (id: string, price: number, more: Partial<JobLine> = {}): JobLine => ({ id, kind: 'oil_filter', name: 'Oil and filter', words: 'Oil and filter', price, partsPrice: null, workPrice: null, parts: null, note: null, condition: null, urgency: null, replaces: null, replaced: false, done: null, why: null, billed: null, list: null, ...more });
const job = (more: Partial<Job> = {}): Job => ({ id: 'o', code: '482113', state: 'asked', shopId: 's', customer: 'Dana', phone: null, plate: null, late: false, comeAt: '2027-01-05T14:00:00Z', answerBy: '2026-12-31T15:00:00Z', offer: null, car: { make: 'Toyota', model: 'Roomy', year: 2020, size: 'suv' }, jobs: [line('a', 8000)], wants: [], problem: null, fee: null, feeOff: false, feeTaken: null, agreed: 8000, bill: null, paid: null, odometer: null, reason: null, pricesOpen: false, askedAt: '2026-12-31T14:30:00Z', endedAt: null, movedAt: '2026-12-31T14:30:00Z', ...more });
const did = { done: true, why: null, price: '' };
describe('jobs', () => {
  it('adds up new prices as the customer will see them, and says what is missing', () => {
    const o = job({ fee: 2000, feeOff: true, jobs: [line('a', 8000)] }), d: PriceDraft = { key: 'k', kind: 'brakes', words: 'Front pads', price: '9500', part: '', work: '', condition: null, urgency: 'soon', instead: null, photos: [] };
    expect(ifAll(o, [])).toEqual({ agreed: 8000, next: 0, total: 10000, feeOff: false }); expect(ifAll(o, [{ price: 9500, instead: null }])).toEqual({ agreed: 8000, next: 9500, total: 17500, feeOff: true }); expect(ifAll({ ...o, feeOff: false }, [{ price: 9500.5, instead: 'a' }]).total).toBe(11500.5);
    expect(priceErrors(d)).toEqual({}); expect(priceErrors({ ...d, kind: '', words: ' x', price: '' })).toEqual({ kind: 'Pick what kind of job it is', words: "Say what you'll do", price: 'Enter the price' }); expect(priceErrors({ ...d, part: '6000' })).toEqual({ work: 'Fill in both, or neither' }); expect(priceErrors({ ...d, part: '6000', work: '3000' })).toHaveProperty('work'); expect(priceErrors({ ...d, price: '0' })).toEqual({});
    expect(priceBody({ ...d, part: '6000', work: '3500', condition: 'new' })).toEqual({ kind: 'brakes', words: 'Front pads', price: 9500, partsPrice: 6000, workPrice: 3500, condition: 'new', urgency: 'soon', photos: [] });
  });
  it('puts what ends soonest first, and drops what ran out', () => {
    const a = job({ id: '1', answerBy: '2026-12-31T15:10:00Z' }), b = job({ id: '2' }), c = job({ id: '3', state: 'accepted', answerBy: null });
    expect(inLane([a, b, c], 'new').map((o) => o.id)).toEqual(['2', '1']); expect(inLane([a, b, c], 'coming').map((o) => o.id)).toEqual(['3']);
    expect(stillOpen([a, b, c], Date.parse('2026-12-31T15:05:00Z')).map((o) => o.id)).toEqual(['1', '3']);
  });
  it("a wrong clock doesn't hide a customer", () => { expect(byThisClock([job()], '2026-12-31T14:30:00Z', Date.parse('2026-12-31T16:30:00Z'))[0].answerBy).toBe('2026-12-31T17:00:00.000Z'); });
  it('adds up the bill as the database does', () => {
    const o = job({ fee: 2000, feeOff: true, jobs: [line('a', 8000), line('b', 1500.55, { list: 'q' }), line('c', 700, { replaced: true })] });
    expect(billOf(o, { a: did, b: did })).toEqual({ total: 9500.55, feeOff: true }); expect(billOf(o, { a: did, b: { ...did, done: false } })).toEqual({ total: 10000, feeOff: false });
    expect(billOf(o, { a: { ...did, price: '7500' }, b: did })).toEqual({ total: 9000.55, feeOff: true }); expect(billOf({ ...o, feeOff: false }, { a: did, b: did }).total).toBe(11500.55); expect(billOf(o, {}).total).toBe(2000);
  });
  it('sends only what the server takes', () => {
    const o = job({ jobs: [line('a', 8000), line('b', 1500)] });
    expect(readyBody(o, { a: { ...did, price: '7500' }, b: { ...did, done: false, why: 'no_part' } })).toEqual({ jobs: [{ id: 'a', done: true, price: 7500 }, { id: 'b', done: false, why: 'no_part' }], errors: {} });
    expect(readyBody(o, { a: { ...did, price: '8000' }, b: did }).jobs).toEqual([{ id: 'a', done: true }, { id: 'b', done: true }]);
    expect(readyBody(o, { a: { ...did, price: '9000' }, b: { ...did, done: false } }).errors).toEqual({ a: 'Send new prices to charge more', b: 'Say why' });
  });
  it('says what happened and what it waits for', () => {
    const e = { who: 'shop', name: 'Paula', time: null, at: '' } as const; expect(eventWords({ ...e, what: 'yes' })).toBe('Paula said yes'); expect(eventWords({ ...e, who: 'customer', name: null, what: 'cancelled' })).toBe('Customer cancelled'); expect(eventWords({ ...e, what: 'time_no' })).toBe('Paula kept the old time');
    expect(chipOf(job({ state: 'at_shop', jobs: [] }))?.text).toBe('Send prices'); expect(chipOf(job({ state: 'working', pricesOpen: true }))?.text).toBe('Waiting for their OK'); expect(chipOf(job({ state: 'accepted' }))).toBeNull(); expect(chipOf(job({ state: 'done', paid: 'not_paid' }))?.look).toBe('out');
    expect([stopsDone({ state: 'accepted' }), stopsDone({ state: 'done' }), stopsDone({ state: 'refused' })]).toEqual([1, 5, null]); expect(orderNo('482113')).toBe('482 113'); expect(wantsOf(job({ problem: { area: 'noise', words: 'x', canDrive: true }, wants: [{ kind: 'brakes', name: 'Brakes' }] }))).toBe('A noise, Oil and filter, Brakes');
  });
});
