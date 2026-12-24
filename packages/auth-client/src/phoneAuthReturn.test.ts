import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_RETURN_TEXT, createPhoneAuthReturn, type AuthReturnNotice } from './phoneAuthReturn';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const BACK = 'co.test://login';
let heard: AuthReturnNotice[];
const make = (swap = vi.fn(async (): Promise<unknown> => null)) => {
  const ret = createPhoneAuthReturn({ app: 'test', storageKey: () => 'session', swap });
  return { ret, swap };
};

beforeEach(() => {
  heard = [];
  vi.stubGlobal('localStorage', store());
  vi.stubGlobal('sessionStorage', store());
});

describe('phone sign-in return', () => {
  it('swaps a code once, however often the phone hands the link over', async () => {
    const { ret, swap } = make();
    ret.listen(n => heard.push(n));
    const [a, b] = await Promise.all([ret.finish(`${BACK}?code=c1`, 'launch'), ret.finish(`${BACK}?code=c1`)]);
    expect([a, b]).toEqual([true, false]);
    expect(await ret.finish(`${BACK}?code=c1`, 'launch')).toBe(false);
    expect(swap).toHaveBeenCalledTimes(1);
    expect(heard).toEqual([]);
  });

  it('never uses a session that arrives in the link', async () => {
    const { ret, swap } = make();
    ret.listen(n => heard.push(n));
    await ret.finish(`${BACK}#access_token=a&refresh_token=r`);
    await ret.finish(`${BACK}#access_token=a&refresh_token=r&type=signup`);
    expect(swap).not.toHaveBeenCalled();
    expect(heard.map(n => n.text)).toEqual([AUTH_RETURN_TEXT.failed, AUTH_RETURN_TEXT.confirmed]);
  });

  it('keeps the reason until a sign-in page is there to say it, once', async () => {
    const { ret } = make(vi.fn(async () => new Error('bad code')));
    await ret.finish(`${BACK}?code=c1`, 'launch');
    ret.listen(n => heard.push(n))();
    ret.listen(n => heard.push(n));
    expect(heard).toEqual([{ tone: 'error', text: AUTH_RETURN_TEXT.failed }]);
  });

  it('tells no signal, stopped and expired apart; a throw is not fatal', async () => {
    const { ret, swap } = make(vi.fn(async (): Promise<unknown> => new AuthRetryableFetchError('x', 0)));
    ret.listen(n => heard.push(n));
    await ret.finish(`${BACK}?code=c1`);
    await ret.finish(`${BACK}?error=access_denied`);
    await ret.finish(`${BACK}#error=access_denied&error_code=otp_expired`);
    swap.mockRejectedValueOnce(new Error('storage full'));
    await ret.finish(`${BACK}?code=c2`);
    const t = AUTH_RETURN_TEXT;
    expect(heard.map(n => n.text)).toEqual([t.offline, t.stopped, t.expired, t.failed]);
  });

  it('says nothing to someone signed in, or for a link without a sign-in', async () => {
    const { ret } = make();
    ret.listen(n => heard.push(n));
    expect(await ret.finish(BACK)).toBe(false);
    localStorage.setItem('session', '{}');
    await ret.finish(`${BACK}?error=access_denied`);
    expect(heard).toEqual([]);
  });
});
