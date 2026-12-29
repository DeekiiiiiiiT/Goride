/**
 * Driver offline P1.6 (plan 4.3 / 3.3): the "Needs signal" gate for online-only (Group 3) actions.
 *
 * Every write the app makes straight to the server (not through the phone's waiting list) is an
 * online-only action: accept a ride, confirm cash, save bank details, leave a fleet, delete the
 * account… With no signal it is refused at once, so no button spins; with weak signal it gets
 * 8 seconds, then the driver is told "Needs signal — nothing was changed…". Nothing is kept to
 * send later: Group 3 is never queued.
 *
 * Not gated: reads; the waiting list's own sends (they carry an Idempotency-Key, or run while the
 * list is sending — they have their own 20/60 s limits); photo uploads and photo/document reading
 * (big or slow by nature, their own limits); sign-in upkeep (token refresh, sign-out).
 */
import type { SignalStatus } from './signalState';

export type GateDecision = 'pass' | 'refuse' | 'budget';

/** Writes that are not a driver's online-only action. */
const NOT_AN_ACTION =
  /\/functions\/v1\/[^/?]+\/(?:upload|scan-[a-z-]+|ai\/[a-z-]+|parse-[a-z-]+|map-match|trips\/road-km)(?:[/?]|$)|\/auth\/v1\/(?:logout|token\?grant_type=refresh_token)/;

export function isGatedWrite(url: string, method: string, headers: Headers | null): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  if (!/\/(functions|rest|auth)\/v1\//.test(url) || /\/storage\/v1\//.test(url)) return false;
  if (/\/fleet-core\/ping(?:[?]|$)/.test(url)) return false;
  if (NOT_AN_ACTION.test(url)) return false;
  if (headers?.has('Idempotency-Key')) return false;
  return true;
}

export function gateDecision(gated: boolean, status: SignalStatus, outboxSending: boolean): GateDecision {
  if (!gated || outboxSending) return 'pass';
  return status === 'offline' ? 'refuse' : 'budget';
}

/** Headers of a fetch call, whichever way they were given. */
export function headersOf(input: RequestInfo | URL, init?: RequestInit): Headers | null {
  try {
    if (init?.headers) return new Headers(init.headers);
    if (typeof Request !== 'undefined' && input instanceof Request) return input.headers;
  } catch {
    /* odd header shapes: treat as none */
  }
  return null;
}

// The waiting list says when it is sending (its requests are not driver actions).
let outboxRuns = 0;
export function outboxSendingStarted(): void {
  outboxRuns++;
}
export function outboxSendingEnded(): void {
  outboxRuns = Math.max(0, outboxRuns - 1);
}
export function isOutboxSending(): boolean {
  return outboxRuns > 0;
}
