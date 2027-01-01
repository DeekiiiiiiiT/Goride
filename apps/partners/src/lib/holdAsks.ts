import { count, dayOf, isoDay, addDays } from './format';
import type { HoldAsk } from './types';

/** A customer on Roam Plug asking the shop to hold a part (docs/plans/plug-store-stock.md §16). */
export const ANSWER_MINUTES = 30;
/** A clock a few seconds slow isn't put right, so 30:01 is 30 minutes, not 31. */
export const minutesLeft = (a: Pick<HoldAsk, 'answerBy'>, now: number) => { const left = Date.parse(a.answerBy) - now; return left > 0 ? Math.max(1, Math.ceil((left - 5000) / 60000)) : 0; };
/** The clock decides: one whose 30 minutes are up is gone, before the server is asked again. */
/** By this device's clock: a till's clock can be wrong, and it must not hide a customer. */
export const byThisClock = (asks: HoldAsk[], serverNow: string | undefined, now: number) => { const off = serverNow ? now - Date.parse(serverNow) : 0; return Math.abs(off) < 5000 ? asks : asks.map((a) => ({ ...a, answerBy: new Date(Date.parse(a.answerBy) + off).toISOString() })); };
export const stillAsking = (all: HoldAsk[] | undefined, now: number) => (all ?? []).filter((a) => Date.parse(a.answerBy) > now);
export const comingWords = (a: Pick<HoldAsk, 'day'>, today = isoDay()) => (a.day <= today ? 'today' : a.day === addDays(today, 1) ? 'tomorrow' : dayOf(a.day));
export const priceMoved = (a: Pick<HoldAsk, 'price' | 'priceNow'>) => a.price !== a.priceNow;
export const tooFew = (a: Pick<HoldAsk, 'free' | 'qty'>) => a.free < a.qty;
export const REASONS = [['sold', 'shopping_cart', 'Just sold'], ['not_enough', 'inventory_2', 'Not that many'], ['cant_hold', 'bookmark_remove', "Can't hold it"], ['not_sure', 'help', "Not sure it's the right part"]] as const;
/** 876 555 0142, to read out or dial. Anything else stays as typed. */
export const niceNumber = (v: string) => { const m = /^(?:\+?1)?(\d{3})(\d{3})(\d{4})$/.exec(v.replace(/[\s().-]/g, '')); return m ? `${m[1]} ${m[2]} ${m[3]}` : v; };
/** What the customer gets on WhatsApp. No name in it: a link is an address too. */
export const askText = (a: Pick<HoldAsk, 'qty' | 'name' | 'brand'>, business: string) => `Hi, this is ${business}. You asked us to hold ${count(a.qty)} × ${[a.name, a.brand].filter(Boolean).join(', ').replace(/\s+/g, ' ')}.`;
