/**
 * "I sent it" from drivers (docs/plans/driver-bank-payments.md F11 to F13, F16): what waits, and the answers.
 * Every place that logs money from a driver goes through `withNoticeCheck`, so the same money is never
 * logged twice: the server refuses until the person says whether it is the money the driver told us about.
 */
import { splitForNotice } from '@roam/finance-core';
import { requireAuthHeaders } from '../utils/authHeaders';
import { API_ENDPOINTS } from './apiConfig';
import { api, fetchWithRetry } from './api';
import type { EarlierPayment } from './bankCardsService';
import type { FinancialTransaction } from '../types/data';
import { SettlementCommandApiError } from './settlementCommandsApi';

const BASE = `${API_ENDPOINTS.fleetPay}/driver-payment-notices`;

export type DriverNotice = {
  id: string;
  driverId: string;
  driverIds: string[];
  driverName: string;
  /** null = they sent another amount; it is on the receipt. */
  amount: number | null;
  sentOn: string;
  weeks: Array<{ week: string; owed: number }>;
  owes: Array<{ week: string; owed: number; rowVersion?: number }>;
  code: string | null;
  receiptUrl: string | null;
  reversedBecause: string | null;
  /** Kept money they took off what they sent. It goes on their weeks when this is received. */
  keptUsed?: number;
};
export type NoticeAnswer = { status: 'received' | 'not_received'; by: string | null; at: string; reason: string | null };
export type PayAccountChange = { version: number; at: string; by: string | null; nickname: string | null; last4: string | null; on: boolean };
export type DriverNotices = {
  items: DriverNotice[];
  /** The account drivers pay into. */
  into: { nickname: string; last4: string | null } | null;
  accountChange: PayAccountChange | null;
};

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetchWithRetry(`${BASE}${path}`, {
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: await requireAuthHeaders(body === undefined ? null : undefined),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new SettlementCommandApiError(String(payload.error || 'That did not work. Try again.'), response.status, payload.code ? String(payload.code) : undefined, payload);
  }
  return payload as T;
}

const cents = (n: number) => Math.round((Number(n) || 0) * 100);

/** Another amount than the driver said. */
export const amountDiffers = (n: Pick<DriverNotice, 'amount'>, amount: number) => n.amount != null && cents(n.amount) !== cents(amount);

/** Where this money goes: the weeks the driver named, the rest is kept. */
export function noticeSplit(notice: Pick<DriverNotice, 'weeks' | 'owes'>, amount: number) {
  const split = splitForNotice(cents(amount), notice.weeks.map((w) => w.week), notice.owes.map((w) => ({ week: w.week, owedMinor: cents(w.owed) })));
  return {
    kept: split.keptMinor / 100,
    weeks: split.weeks.map((w) => ({ week: w.week, amount: w.amountMinor / 100, owed: w.owedMinor / 100, rowVersion: notice.owes.find((o) => o.week === w.week)?.rowVersion })),
  };
}

export const driverNoticesApi = {
  list: () => call<DriverNotices>(''),
  one: (id: string) => call<{ notice: DriverNotice; answer: NoticeAnswer | null }>(`/${encodeURIComponent(id)}`),
  received: (notice: DriverNotice, amount: number) =>
    call<{ paymentId: string; updating?: boolean }>(`/${encodeURIComponent(notice.id)}/received`, {
      amount,
      ...noticeSplit(notice, amount),
      acceptAmount: amountDiffers(notice, amount),
    }),
  notReceived: (id: string, reason: string) => call<{ success: true }>(`/${encodeURIComponent(id)}/not-received`, { reason }),
};

/* ───────────────────────── the question before logging money ───────────────────────── */

export type NoticeReply = { kind: 'earlier'; payment: EarlierPayment } | { kind: 'other' } | { kind: 'that'; notice: DriverNotice } | { kind: 'handled' } | { kind: 'cancel' };
/** `pick`: the caller saves the driver's money itself (a bank line), so only tell it which message. */
type Ask = (notices: DriverNotice[], opts: { amount?: number; pick?: boolean; earlier?: EarlierPayment[] }) => Promise<NoticeReply>;
let ask: Ask | null = null;
/** The window that asks lives once, at the top of the app. */
export function setNoticeAsker(fn: Ask | null) {
  ask = fn;
}

/** The save stopped at the question: quietly, because the person already saw what happened. */
export class NoticeStop extends Error {
  readonly quiet = true;
  /** The driver's money is logged, so the form that asked can close. */
  readonly closeForm: boolean;
  constructor(closeForm: boolean) {
    super(closeForm ? 'notice_answered' : 'notice_cancelled');
    this.closeForm = closeForm;
  }
}

export function waitingNotices(e: unknown): DriverNotice[] | null {
  const err = e as { code?: string; payload?: { code?: unknown; notices?: unknown } } | null;
  if (err?.code !== 'NOTICE_WAITING' && err?.payload?.code !== 'NOTICE_WAITING') return null;
  return Array.isArray(err?.payload?.notices) && err.payload.notices.length ? (err.payload.notices as DriverNotice[]) : null;
}

/** Payments of this driver already logged with another amount, that no statement shows yet. */
export function earlierPayments(e: unknown): EarlierPayment[] | null {
  const p = (e as { payload?: { code?: unknown; earlier?: unknown } } | null)?.payload;
  return p?.code === 'EARLIER_PAYMENT' && Array.isArray(p.earlier) && p.earlier.length ? (p.earlier as EarlierPayment[]) : null;
}
const idsOf = (p: EarlierPayment) => (p.paymentId ? [p.paymentId] : p.movementIds);

/**
 * Runs a save; when a driver's message or an earlier payment waits, asks "Is this that money?" first.
 * `otherMoney` = the messages the person said this is not. `onThat` saves the driver's money for the caller,
 * `onEarlier` brings the payment already logged to this amount.
 */
export async function withNoticeCheck<T>(
  save: (otherMoney: string[]) => Promise<T>,
  opts: { amount?: number; onThat?: (notice: DriverNotice, otherMoney: string[]) => Promise<T>; onEarlier?: (payment: EarlierPayment) => Promise<T> } = {},
): Promise<T> {
  let other: string[] = [];
  let run = save;
  for (;;) {
    try {
      return await run(other);
    } catch (e) {
      const earlier = opts.onEarlier ? earlierPayments(e)?.filter((p) => !idsOf(p).every((id) => other.includes(id))) : null;
      if (earlier?.length && ask) {
        const reply = await ask([], { amount: opts.amount, pick: true, earlier });
        if (reply.kind === 'earlier') return opts.onEarlier!(reply.payment);
        if (reply.kind !== 'other') throw new NoticeStop(false);
        other = [...new Set([...other, ...earlier.flatMap(idsOf)])];
        continue;
      }
      // Only messages not asked about yet, so the question can never go round in circles.
      const notices = waitingNotices(e)?.filter((n) => !other.includes(n.id));
      if (!notices?.length || !ask) throw e;
      const reply = await ask(notices, { amount: opts.amount, pick: Boolean(opts.onThat) });
      if (reply.kind === 'other') other = [...other, ...notices.map((n) => n.id)];
      else if (reply.kind === 'that' && opts.onThat) {
        const onThat = opts.onThat;
        run = (o) => onThat(reply.notice, o);
      }
      else throw new NoticeStop(reply.kind === 'handled');
    }
  }
}

/** Money from a driver saved as a transaction (the driver's own page), with the same question first. */
export const saveDriverPayment = (tx: Partial<FinancialTransaction>) =>
  withNoticeCheck((otherMoney) => api.saveTransaction(otherMoney.length ? ({ ...tx, otherMoney } as Partial<FinancialTransaction>) : tx), { amount: Math.abs(Number(tx.amount) || 0) });
