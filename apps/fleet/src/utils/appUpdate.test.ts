import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@roam/api-client', () => ({ supabaseAnonFunctionHeaders: () => ({}) }));
vi.mock('../services/apiConfig', () => ({ API_ENDPOINTS: {} }));

import { decideUpdate, saidLater, sayLater } from './appUpdate';

const rules = { minBuild: 41, whatsNew: ['Gas card balance', 'Toll tag balance'], whatsNewBuild: 42 };
const phone = (build: number, availability = 2, android = true) => ({ android, build, availability });

describe('decideUpdate', () => {
  it('offers nothing when the store has nothing newer, even below the oldest version allowed', () => {
    expect(decideUpdate(phone(40, 1), rules)).toBeNull();
    expect(decideUpdate(phone(40, 0), rules)).toBeNull();
  });
  it('must update only below the oldest version allowed', () => {
    expect(decideUpdate(phone(40), rules)).toEqual({ must: true, whatsNew: rules.whatsNew });
    expect(decideUpdate(phone(41), rules)).toEqual({ must: false, whatsNew: rules.whatsNew });
  });
  it('old news is not shown again', () => {
    expect(decideUpdate(phone(42), rules)).toEqual({ must: false, whatsNew: [] });
  });
  it('an unfinished update is offered again', () => {
    expect(decideUpdate(phone(41, 3), rules)?.must).toBe(false);
  });
  it('settings not reached: a plain offer, nobody is stopped', () => {
    expect(decideUpdate(phone(1), null)).toEqual({ must: false, whatsNew: [] });
  });
  it('an iPhone is never held to an Android number', () => {
    expect(decideUpdate(phone(1, 2, false), rules)).toEqual({ must: false, whatsNew: [] });
  });
});

describe('Later', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  });
  it('lasts until midnight in Jamaica', () => {
    const evening = Date.parse('2026-12-26T04:30:00Z'); // 11:30 PM on the 25th
    expect(saidLater(evening)).toBe(false);
    sayLater(evening);
    expect(saidLater(evening)).toBe(true);
    expect(saidLater(evening + 60 * 60 * 1000)).toBe(false);
  });
});
