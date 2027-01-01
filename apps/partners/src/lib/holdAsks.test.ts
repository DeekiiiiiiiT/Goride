import { describe, expect, it } from 'vitest';
import { askText, byThisClock, comingWords, minutesLeft, niceNumber, priceMoved, stillAsking, tooFew } from './holdAsks';
import type { HoldAsk } from './types';

const a = (o: Partial<HoldAsk> = {}): HoldAsk => ({ id: 'a', itemId: 'i', name: 'Front brake pads', brand: 'Toyota', partNumber: null, shopId: 's', qty: 2, price: 4500, priceNow: 4500, customer: 'Andre Brown', phone: '8765550142', day: '2026-12-28', tomorrow: false, answerBy: '2026-12-28T15:30:00Z', at: '2026-12-28T15:00:00Z', free: 2, ...o });
const at = (s: string) => Date.parse(s);

describe('asks', () => {
  it('counts down, and is gone when the 30 minutes are up', () => {
    expect([minutesLeft(a(), at('2026-12-28T15:00:00Z')), minutesLeft(a(), at('2026-12-28T15:29:30Z')), minutesLeft(a(), at('2026-12-28T15:31:00Z')), minutesLeft(a(), at('2026-12-28T14:59:58Z')), minutesLeft(a(), at('2026-12-28T15:29:58Z'))]).toEqual([30, 1, 0, 30, 1]);
    expect([stillAsking([a()], at('2026-12-28T15:29:59Z')).length, stillAsking([a()], at('2026-12-28T15:30:00Z')).length, stillAsking(undefined, 0)]).toEqual([1, 0, []]);
  });
  it('says when they come, what changed and what is short', () => {
    expect(['2026-12-28', '2026-12-29', '2026-12-31'].map((day) => comingWords({ day }, '2026-12-28'))).toEqual(['today', 'tomorrow', 'Thu 31 Dec']);
    expect([priceMoved(a()), priceMoved(a({ priceNow: 4860 })), priceMoved(a({ price: null })), tooFew(a()), tooFew(a({ free: 1 }))]).toEqual([false, true, true, false, true]);
  });
  it('a phone number is easy to read', () => expect(['8765550142', '+18765550142', '876-555-0142', '+447911123456', '+6591234567', '555 0142'].map(niceNumber)).toEqual(['876 555 0142', '876 555 0142', '876 555 0142', '+447911123456', '+6591234567', '555 0142']));
  it('a till an hour fast still shows it', () => { const now = at('2026-12-28T16:10:00Z'); expect(minutesLeft(stillAsking(byThisClock([a()], '2026-12-28T15:10:00Z', now), now)[0], now)).toBe(20); });
  it('the WhatsApp words never have the customer in them', () => expect(askText(a(), 'Half Way Tree Auto')).toBe('Hi, this is Half Way Tree Auto. You asked us to hold 2 × Front brake pads, Toyota.'));
});
