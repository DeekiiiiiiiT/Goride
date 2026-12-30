import { beforeEach, describe, expect, it, vi } from 'vitest';

const box = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); }, removeItem: (k: string) => { box.delete(k); } });
const sent: { method: string; body?: Record<string, unknown> }[] = []; let account: Record<string, unknown> | null = null;
vi.mock('../auth', () => ({ useAuth: () => ({ flagOn: () => true }) }));
vi.mock('../api', () => ({ publicGet: async () => ({}), publicPost: async () => true, plugSend: async (_p: string, method: string, body?: Record<string, unknown>) => { sent.push({ method, body }); if (method === 'PUT' && (!account || Number(account.at) < Number(body!.at))) account = body!; return { home: account }; } }));
const load = async () => { vi.resetModules(); return import('./homeStore'); };
beforeEach(() => { box.clear(); sent.length = 0; account = null; });
const kept = () => JSON.parse(box.get('plug-mine-home') || 'null');
const settle = () => new Promise((r) => { setTimeout(r, 5); });

describe('the Home they start with', () => {
  it('is empty until they say how they travel', async () => { const h = await load(); expect(h.saidHow()).toBe(false); expect(h.getHome()).toBeNull(); });
  it('is a pedestrian one or a driver one', async () => {
    const h = await load(); h.startHome('foot'); expect(h.getHome()).toMatchObject({ ids: ['taxi', 'bus', 'atm'], trip: true, car: false, changed: false });
    h.startHome('drive'); expect(h.getHome()).toMatchObject({ ids: ['fuel', 'tolls', 'mechanic'], trip: false, car: true });
  });
  it('comes from what the older app kept, once', async () => {
    box.set('plug-driving', 'true'); let h = await load(); expect(h.getHome()).toMatchObject({ started: 'drive', car: true }); expect(h.sheetDue()).toBe(true); expect(box.has('plug-driving')).toBe(false); expect(h.wasHere).toBe(true);
    h.sheetShown(); h = await load(); expect(h.sheetDue()).toBe(false); expect(h.getHome()).toMatchObject({ started: 'drive' });
  });
  it('keeps the vehicle on Home for a walker who has one', async () => { box.set('plug-driving', 'false'); box.set('plug-has-car', 'true'); const h = await load(); expect(h.getHome()).toMatchObject({ started: 'foot', car: true, trip: true }); expect(h.sheetDue()).toBe(false); });
  it('follows our newest one until they change it', async () => {
    box.set('plug-mine-home', JSON.stringify({ started: 'foot', ids: ['hotel'], trip: false, car: true, changed: false, at: 1 })); let h = await load(); expect(h.getHome()).toMatchObject({ ids: ['taxi', 'bus', 'atm'], trip: true, car: false });
    box.set('plug-mine-home', JSON.stringify({ started: 'foot', ids: ['hotel'], trip: false, car: true, changed: true, at: 1 })); h = await load(); expect(h.getHome()).toMatchObject({ ids: ['hotel'], trip: false, car: true });
  });
});
describe('changing the buttons', () => {
  it('stops at seven and at one', async () => {
    const h = await load(); const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    expect(h.addId(seven, seven, 'x')).toBe(seven); expect(h.addId(['a'], ['a'], 'x')).toEqual(['a', 'x']); expect(h.addId(['a'], ['a'], 'a')).toEqual(['a']); expect(h.dropId(['a'], ['a'], 'a')).toEqual(['a']); expect(h.dropId(['a', 'b'], ['a', 'b'], 'a')).toEqual(['b']);
  });
  it('leaves a switched-off kind where it was, and lets it go only to make room', async () => {
    const h = await load(); expect(h.moveId(['a', 'off', 'b'], ['a', 'b'], 'b', -1)).toEqual(['b', 'off', 'a']); expect(h.moveId(['a', 'b'], ['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    const full = ['a', 'b', 'c', 'd', 'e', 'f', 'off'], shown = full.slice(0, 6); expect(h.addId(full, shown, 'x')).toEqual([...shown, 'x']);
  });
});
describe('signing in', () => {
  it("brings the account's Home, over the phone's", async () => { account = { started: 'drive', ids: ['wash'], trip: false, car: true, changed: true, at: 5 }; const h = await load(); h.startHome('foot'); await h.meetHome('me'); expect(h.getHome()).toMatchObject({ ids: ['wash'], car: true }); expect(kept().who).toBe('me'); });
  it("saves the phone's to an account that has none", async () => { const h = await load(); h.startHome('foot'); h.changeHome({ ids: ['atm'] }); await h.meetHome('me'); expect(account).toMatchObject({ ids: ['atm'], started: 'foot', changed: true }); expect(sent.at(-1)!.body).not.toHaveProperty('who'); expect(kept().unsent).toBeFalsy(); });
  it('sends a change as it is made, and one made with no signal the next time', async () => {
    const h = await load(); h.startHome('foot'); await h.meetHome('me'); h.changeHome({ car: true }); await settle(); expect(account).toMatchObject({ car: true });
    box.set('plug-mine-home', JSON.stringify({ ...kept(), ids: ['hotel'], changed: true, at: Date.now() + 50, unsent: true })); const again = await load(); await again.meetHome('me'); expect(account).toMatchObject({ ids: ['hotel'] });
  });
  it("never gives one person's to another", async () => { const h = await load(); h.startHome('foot'); h.changeHome({ ids: ['hotel'] }); await h.meetHome('one'); account = null; await h.meetHome('two'); expect(account).toMatchObject({ ids: ['taxi', 'bus', 'atm'], changed: false }); });
  it("a slow sign-in never wipes the account's Home", async () => { account = { started: 'foot', ids: ['hotel'], trip: true, car: false, changed: true, at: 5 }; const h = await load(); await h.meetHome('me'); box.delete('plug-mine-home'); const again = await load(); const met = again.meetHome('me'); again.startHome('drive'); await met; await settle(); expect(account).toMatchObject({ ids: ['hotel'] }); expect(again.getHome()).toMatchObject({ ids: ['hotel'] }); });
  it('an older server with no Homes changes nothing', async () => { const h = await load(); h.startHome('foot'); account = null; await h.meetHome('me'); expect(h.getHome()).toMatchObject({ started: 'foot' }); });
});
describe('what the phone counts', () => {
  it('says each thing once', async () => {
    await load(); const { toSay } = await import('./used');
    expect(toSay({ first: '2026-12-30', told: [] }, '2026-12-30')).toEqual(['first_open', 'open 2026-12-30']); expect(toSay({ first: '2026-12-30', told: ['first_open', 'open 2026-12-30'] }, '2026-12-30')).toEqual([]);
    expect(toSay({ first: 'before', told: [] }, '2026-12-30')).toEqual(['open 2026-12-30']);
    expect(toSay({ first: '2026-12-30', told: ['first_open'] }, '2027-01-06')).toEqual(['open 2027-01-06', 'back_week_2']); expect(toSay({ first: '2026-12-30', told: ['first_open', 'back_week_2'] }, '2027-01-07')).toEqual(['open 2027-01-07']); expect(toSay({ first: '2026-12-30', told: ['first_open'] }, '2027-01-13')).toEqual(['open 2027-01-13']);
  });
});
