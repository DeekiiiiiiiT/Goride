import { afterEach, describe, expect, it, vi } from 'vitest';
import { gateDecision, isGatedWrite, outboxSendingEnded, outboxSendingStarted, isOutboxSending } from './actionGate';
import { SignalMonitor } from './signalMonitor';
import { NEEDS_SIGNAL_MESSAGE } from './signalState';

const FN = 'http://127.0.0.1:54321/functions/v1';
const PING = `${FN}/fleet-core/ping`;

describe('P1.6 which requests are online-only actions', () => {
  it('a driver write to the server is gated', () => {
    expect(isGatedWrite(`${FN}/fleet-core/workforce/invites/x/accept`, 'POST', null)).toBe(true);
    expect(isGatedWrite('http://127.0.0.1:54321/rest/v1/rpc/leave_fleet', 'POST', null)).toBe(true);
    expect(isGatedWrite('http://127.0.0.1:54321/auth/v1/token?grant_type=password', 'POST', null)).toBe(true);
  });
  it('reads, the waiting list, uploads, photo reading and sign-in upkeep are not', () => {
    expect(isGatedWrite(`${FN}/fleet-core/drivers`, 'GET', null)).toBe(false);
    expect(isGatedWrite(`${FN}/fleet-ops/service-papers`, 'POST', new Headers({ 'Idempotency-Key': 'k' }))).toBe(false);
    expect(isGatedWrite(`${FN}/fleet-core/upload`, 'POST', null)).toBe(false);
    expect(isGatedWrite(`${FN}/fleet-core/scan-odometer`, 'POST', null)).toBe(false);
    expect(isGatedWrite(`${FN}/fleet-core/ai/process-fuel-receipt`, 'POST', null)).toBe(false);
    expect(isGatedWrite(`${FN}/fleet-core/parse-toll-image`, 'POST', null)).toBe(false);
    expect(isGatedWrite('http://127.0.0.1:54321/auth/v1/token?grant_type=refresh_token', 'POST', null)).toBe(false);
    expect(isGatedWrite('http://127.0.0.1:54321/auth/v1/logout', 'POST', null)).toBe(false);
    expect(isGatedWrite('http://127.0.0.1:54321/storage/v1/object/x', 'POST', null)).toBe(false);
    expect(isGatedWrite(PING, 'POST', null)).toBe(false);
    expect(isGatedWrite('https://maps.example.com/x', 'POST', null)).toBe(false);
  });
  it('offline → refused at once; online or slow → 8 s; while the waiting list sends → passed', () => {
    expect(gateDecision(true, 'offline', false)).toBe('refuse');
    expect(gateDecision(true, 'online', false)).toBe('budget');
    expect(gateDecision(true, 'slow', false)).toBe('budget');
    expect(gateDecision(true, 'offline', true)).toBe('pass');
    expect(gateDecision(false, 'offline', false)).toBe('pass');
    outboxSendingStarted();
    expect(isOutboxSending()).toBe(true);
    outboxSendingEnded();
    expect(isOutboxSending()).toBe(false);
  });
});

describe('P1.6 the gate in the network watcher', () => {
  afterEach(() => vi.useRealTimers());

  function setup(status: 'online' | 'offline', realFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
    const win = {
      fetch: realFetch,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      document: { addEventListener: () => undefined, removeEventListener: () => undefined, visibilityState: 'visible' },
    } as unknown as Window & typeof globalThis;
    const monitor = new SignalMonitor({ fetch: async () => new Response(null, { status: 204 }), pingUrl: PING, isVisible: () => true }, status === 'online');
    monitor.start(win);
    return win;
  }

  it('no signal: an action is refused at once with the Needs-signal words, nothing is sent', async () => {
    const realFetch = vi.fn(async () => new Response('{}'));
    const win = setup('offline', realFetch);
    await expect(win.fetch(`${FN}/fleet-core/workforce/invites/x/accept`, { method: 'POST' })).rejects.toThrow(NEEDS_SIGNAL_MESSAGE);
    expect(realFetch).not.toHaveBeenCalled();
  });

  it('weak signal: an action still hanging after 8 s is stopped with the Needs-signal words', async () => {
    vi.useFakeTimers();
    const realFetch = vi.fn(
      (_i: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const win = setup('online', realFetch);
    const p = win.fetch(`${FN}/fleet-core/workforce/invites/x/accept`, { method: 'POST' });
    const check = expect(p).rejects.toThrow(NEEDS_SIGNAL_MESSAGE);
    await vi.advanceTimersByTimeAsync(8_000);
    await check;
  });

  it('a quick action passes through untouched', async () => {
    const realFetch = vi.fn(async () => new Response('{"ok":true}'));
    const win = setup('online', realFetch);
    const res = await win.fetch(`${FN}/fleet-core/workforce/invites/x/accept`, { method: 'POST' });
    expect(await res.json()).toEqual({ ok: true });
  });

  it('the waiting list still sends with no app-level refusal (its own key)', async () => {
    const realFetch = vi.fn(async () => new Response('{}'));
    const win = setup('offline', realFetch);
    await win.fetch(`${FN}/fleet-ops/service-papers`, { method: 'POST', headers: { 'Idempotency-Key': 'k' } });
    expect(realFetch).toHaveBeenCalledTimes(1);
  });
});
