import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initialSignal,
  NEEDS_SIGNAL_MESSAGE,
  NeedsSignalError,
  nextSignal,
  probeDelay,
  signalLabel,
  withSignalBudget,
  type SignalState, isServerRefusal } from './signalState';
import { isObservedUrl, SignalMonitor } from './signalMonitor';

const on = (): SignalState => initialSignal(true, 0);
const off = (): SignalState => initialSignal(false, 0);

describe('signal rules (plan 4.3)', () => {
  it('a 3 s read turns online into Slow; a quick read brings it back', () => {
    const s = nextSignal(on(), { type: 'read_ok', ms: 3000 }, 1);
    expect(s.status).toBe('slow');
    expect(signalLabel(s.status)).toBe('Slow signal — showing the saved copy');
    expect(nextSignal(s, { type: 'read_ok', ms: 400 }, 2).status).toBe('online');
  });

  it('a quick probe does not end Slow (it reads no database); only a quick real read does', () => {
    const slow = nextSignal(on(), { type: 'read_ok', ms: 3000 }, 1);
    const afterProbe = nextSignal(slow, { type: 'probe_ok', ms: 40 }, 2);
    expect(afterProbe.status).toBe('slow');
    expect(nextSignal(afterProbe, { type: 'read_ok', ms: 300 }, 3).status).toBe('online');
  });

  it('entering Slow probes at once, then every 15 s (never in a loop)', () => {
    expect(probeDelay('slow', true)).toBe(0);
    expect(probeDelay('slow')).toBe(15_000);
    expect(probeDelay('offline')).toBe(15_000);
    expect(probeDelay('online')).toBe(30_000);
  });

  it('a read past 4 s, or the phone saying offline, means Offline', () => {
    expect(nextSignal(on(), { type: 'read_overrun' }, 1).status).toBe('offline');
    expect(nextSignal(on(), { type: 'read_ok', ms: 4100 }, 1).status).toBe('offline');
    expect(nextSignal(on(), { type: 'phone_offline' }, 1).status).toBe('offline');
    expect(signalLabel('offline')).toBe('Offline');
    expect(signalLabel('online')).toBeNull();
  });

  it('online needs two probe failures; slow needs one', () => {
    const one = nextSignal(on(), { type: 'probe_fail' }, 1);
    expect(one.status).toBe('online');
    expect(nextSignal(one, { type: 'probe_fail' }, 2).status).toBe('offline');
    const slow = nextSignal(on(), { type: 'read_ok', ms: 3000 }, 1);
    expect(nextSignal(slow, { type: 'probe_fail' }, 2).status).toBe('offline');
  });

  it('a success between failures resets the count', () => {
    let s = nextSignal(on(), { type: 'probe_fail' }, 1);
    s = nextSignal(s, { type: 'probe_ok', ms: 100 }, 2);
    s = nextSignal(s, { type: 'probe_fail' }, 3);
    expect(s.status).toBe('online');
  });

  it('recovery needs two probe successes at least 5 s apart', () => {
    let s = nextSignal(off(), { type: 'probe_ok', ms: 100 }, 1000);
    expect(s.status).toBe('offline');
    s = nextSignal(s, { type: 'probe_ok', ms: 100 }, 3000); // too soon: not counted
    expect(s.status).toBe('offline');
    s = nextSignal(s, { type: 'probe_ok', ms: 100 }, 6000);
    expect(s.status).toBe('online');
  });

  it('one probe success the driver asked for (Try again) brings Offline back at once', () => {
    expect(nextSignal(off(), { type: 'probe_ok', ms: 100, asked: true }, 1000).status).toBe('online');
    // An asked probe that fails changes nothing.
    expect(nextSignal(off(), { type: 'probe_fail' }, 1000).status).toBe('offline');
  });

  it('a failure while recovering starts the count again', () => {
    let s = nextSignal(off(), { type: 'probe_ok', ms: 100 }, 1000);
    s = nextSignal(s, { type: 'probe_fail' }, 2000);
    s = nextSignal(s, { type: 'probe_ok', ms: 100 }, 7000);
    expect(s.status).toBe('offline');
  });

  it('the phone online event and ordinary reads never bring Offline back', () => {
    expect(nextSignal(off(), { type: 'phone_online' }, 1).status).toBe('offline');
    expect(nextSignal(off(), { type: 'read_ok', ms: 50 }, 1).status).toBe('offline');
  });
});

describe('8-second budget for online-only actions', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ends within 8 s with the Needs signal message and aborts the request', async () => {
    let aborted = false;
    const p = withSignalBudget(
      (signal) =>
        new Promise<string>(() => {
          signal.addEventListener('abort', () => (aborted = true));
        }),
    );
    const check = expect(p).rejects.toBeInstanceOf(NeedsSignalError);
    await vi.advanceTimersByTimeAsync(8000);
    await check;
    expect(aborted).toBe(true);
    await expect(p).rejects.toThrow(NEEDS_SIGNAL_MESSAGE);
  });

  it('a network failure inside the budget is also Needs signal; a server refusal is passed on', async () => {
    await expect(withSignalBudget(() => Promise.reject(new TypeError('Failed to fetch')))).rejects.toBeInstanceOf(
      NeedsSignalError,
    );
    await expect(withSignalBudget(() => Promise.reject(new Error('Week is closed')))).rejects.toThrow('Week is closed');
    await expect(withSignalBudget(async () => 'ok')).resolves.toBe('ok');
  });
});

describe('signal monitor', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  const PING = 'https://x.supabase.co/functions/v1/fleet-core/ping';

  it('only watches the app’s own server calls, never photo storage or the probe', () => {
    expect(isObservedUrl('https://x.supabase.co/rest/v1/driver_profiles?id=eq.1', PING)).toBe(true);
    expect(isObservedUrl('/functions/v1/fleet-core/trips', PING)).toBe(true);
    expect(isObservedUrl('https://x.supabase.co/storage/v1/object/a.jpg', PING)).toBe(false);
    expect(isObservedUrl(PING, PING)).toBe(false);
    expect(isObservedUrl('https://tiles.example.com/1/2/3.png', PING)).toBe(false);
  });

  it('a 3 s read goes Slow, the probe fails → Offline, then two probes 5 s apart → Online', async () => {
    let pingOk = false;
    const fakeFetch = vi.fn(async () => {
      if (!pingOk) throw new TypeError('Failed to fetch');
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const m = new SignalMonitor({ fetch: fakeFetch, pingUrl: PING, isVisible: () => true }, true);
    const changes: string[] = [];
    m.subscribe(() => changes.push(m.getState().status));
    // a real read answering after 3 s
    const read = m.observe('https://x.supabase.co/rest/v1/trips', 'GET', () =>
      new Promise((r) => setTimeout(() => r(new Response('[]')), 3000)),
    );
    await vi.advanceTimersByTimeAsync(3000);
    await read;
    expect(m.getState().status).toBe('slow');
    await m.probe(); // first probe after slow fails
    expect(m.getState().status).toBe('offline');

    pingOk = true;
    await m.probe();
    expect(m.getState().status).toBe('offline'); // one success is not enough
    vi.advanceTimersByTime(5000);
    await m.probe();
    expect(m.getState().status).toBe('online');
    expect(changes).toEqual(['slow', 'offline', 'online']);
  });

  it('a read still running at 4 s flips to Offline without waiting for it', async () => {
    const m = new SignalMonitor({ fetch: vi.fn() as unknown as typeof fetch, pingUrl: PING }, true);
    void m.observe('https://x.supabase.co/functions/v1/fleet-core/home', 'GET', () => new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(4000);
    expect(m.getState().status).toBe('offline');
  });

  it('a read while the app is in the background is not timed (the phone paused the app)', async () => {
    let visible = false;
    const m = new SignalMonitor(
      { fetch: vi.fn() as unknown as typeof fetch, pingUrl: PING, isVisible: () => visible },
      true,
    );
    void m.observe('https://x.supabase.co/rest/v1/trips', 'GET', () => new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(4000);
    expect(m.getState().status).toBe('online');
    visible = true;
  });

  it('a server answer of 500+ is a failed probe; 404 (old server without ping) still means reachable', async () => {
    let status = 503;
    const fakeFetch = vi.fn(async () => new Response(null, { status })) as unknown as typeof fetch;
    const m = new SignalMonitor({ fetch: fakeFetch, pingUrl: PING }, true);
    await m.probe();
    await m.probe();
    expect(m.getState().status).toBe('offline');
    status = 404;
    await m.probe();
    vi.advanceTimersByTime(5000);
    await m.probe();
    expect(m.getState().status).toBe('online');
  });
});

describe('isServerRefusal (L5)', () => {
  it('tells an HTTP refusal from api.ts apart from a lost connection', () => {
    const http = (status: number) => Object.assign(new Error('Failed to fetch transactions'), { status });
    expect(isServerRefusal(http(403))).toBe(true);
    expect(isServerRefusal(http(404))).toBe(true);
    // an outage or a sign-in problem is not "nothing on file"
    expect(isServerRefusal(http(401))).toBe(false);
    expect(isServerRefusal(http(500))).toBe(false);
    expect(isServerRefusal(http(503))).toBe(false);
    expect(isServerRefusal(new Error('Failed to fetch vehicles'))).toBe(false);
    expect(isServerRefusal(new TypeError('Failed to fetch'))).toBe(false);
    expect(isServerRefusal(new Error('Load failed'))).toBe(false);
  });
});
