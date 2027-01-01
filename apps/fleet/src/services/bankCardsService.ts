/**
 * Bank & Cards client — fleet-ops /bank-cards (docs/bank-and-cards-plan.md §5).
 */
import { requireAuthHeaders } from '../utils/authHeaders';
import { API_ENDPOINTS } from './apiConfig';
import type { BankChoice } from './rentalsService';

const BASE = `${API_ENDPOINTS.fleetOps}/bank-cards`;

export type MoneyAccount = {
  id: string;
  kind: 'bank' | 'card';
  cardType: 'debit' | 'credit' | null;
  bankName: string;
  nickname: string;
  last4: string | null;
  paidFromAccountId: string | null;
  isActive: boolean;
  statementUpTo: string | null;
  /** The full details are filled in (never sent with the list). */
  detailsSet?: boolean;
  /** Drivers pay into this one. */
  driversPayHere?: boolean;
};

/** Where drivers pay, in full. Owners and managers only; never cached. */
export type PayAccount = {
  accountId: string;
  nickname: string;
  bankName: string;
  isActive: boolean;
  accountName: string;
  branch: string;
  accountNumber: string;
  accountType: 'savings' | 'chequing' | null;
  driversPayHere: boolean;
  version: number;
  payHereNow: { id: string; nickname: string } | null;
};
export type SavePayAccountBody = Pick<PayAccount, 'accountName' | 'branch' | 'accountNumber' | 'accountType' | 'driversPayHere' | 'version'> & { accountNumberAgain: string };

export type LineStatus = 'to_review' | 'suggested' | 'linked' | 'recorded' | 'transfer' | 'not_business' | 'income';
export type LineKind = 'payout' | 'spending' | 'bank_fee' | 'transfer' | 'card_payment' | 'refund' | 'other_in';

export type LineSuggestion =
  | {
      type: 'link';
      linkType: string;
      linkId: string;
      title: string;
      detail: string;
      reasons: string[];
      /** More than one record fits: pick one (RECON-01). */
      ambiguous?: boolean;
      others?: Array<{ linkId: string; title: string; detail: string }>;
    }
  | {
      type: 'record';
      source: 'rule' | 'bank_fee';
      ruleId: string | null;
      category: string;
      vendorId: string | null;
      vendorName: string | null;
      vehicleIds: string[];
    }
  | {
      /** Driver money: the best fit, other records that fit, and anything else that fits. */
      type: 'driver';
      choice: DriverChoice;
      others: DriverChoice[];
      also: DriverAlsoFits[];
      /** Roam tried it by itself and was refused: why. */
      note?: string;
    };

export type DriverWeekPart = { week: string; amount: number };

/** What a bank line could be (docs/plans/driver-bank-payments.md rules 10 to 19). */
export type DriverChoice =
  | {
      /** Already logged in Roam: linking changes no balance. */
      kind: 'logged';
      driverId: string;
      driverName: string;
      movementIds: string[];
      paymentId: string | null;
      weeks: DriverWeekPart[];
      paidOn: string;
      reasons: string[];
    }
  | {
      /** Not logged yet: confirming logs it over these weeks. */
      kind: 'log';
      driverId: string;
      driverName: string;
      weeks: Array<DriverWeekPart & { owed?: number }>;
      kept: number;
      reasons: string[];
    }
  | {
      /** The driver said they sent this: confirming logs it, links it and answers them. */
      kind: 'notice';
      driverId: string;
      driverName: string;
      noticeId: string;
      sentOn: string;
      weeks: Array<DriverWeekPart & { owed?: number }>;
      kept: number;
      /** Set when they said another amount: what they said, and the bank's amount less it. */
      said?: number;
      gap?: number;
      reasons: string[];
    }
  | {
      /** Already logged with another amount: confirming brings it to what the bank shows. */
      kind: 'differs';
      driverId: string;
      driverName: string;
      movementIds: string[];
      paymentId: string | null;
      weeks: DriverWeekPart[];
      paidOn: string;
      said: number;
      /** The bank's amount less the logged one: a minus is short. */
      gap: number;
      reasons: string[];
    }
  | {
      kind: 'payout';
      driverId: string;
      driverName: string;
      movementId: string;
      week: string;
      amount: number;
      paidOn: string;
      /** Still waiting for the bank: linking also marks it cleared. */
      waiting: boolean;
      reference: string | null;
      reasons: string[];
    };

export type DriverAlsoFits =
  | { type: 'link'; linkType: string; linkId: string; title: string; detail: string }
  | { type: 'rule'; ruleId: string; action: 'record' | 'transfer' | 'ignore'; matchWords: string; category: string | null };

export type DriverOwingWeek = { week: string; owed: number; rowVersion?: number };

export type DriverPayoutOption = {
  movementId: string;
  driverName: string;
  week: string;
  amount: number;
  paidOn: string;
  waiting: boolean;
  reference: string | null;
  /** Bank amount less the payout: 0 = the same. */
  gap: number;
  reasons: string[];
};

/** A driver's bank payment already logged, of another amount than this line. */
export type EarlierPayment = Extract<DriverChoice, { kind: 'differs' }>;
/** A driver's payment the bank may have sent back. */
export type SentBackOption = { paymentId: string | null; movementIds: string[]; driverName: string; paidOn: string };

/** Everything "A driver paid me" / "I paid a driver" list for one bank line. */
export type DriverOptions =
  | {
      direction: 'in';
      amount: number;
      /** Drivers who said they sent this money. */
      notices?: Array<Extract<DriverChoice, { kind: 'notice' }>>;
      logged: Array<Extract<DriverChoice, { kind: 'logged' }>>;
      /** Bank payments of another amount that no statement shows yet: offered once their driver is picked. */
      unseen?: EarlierPayment[];
      suggestedDriverId: string | null;
      drivers: Array<{ id: string; name: string; weeks: DriverOwingWeek[] }>;
    }
  | {
      direction: 'out';
      amount: number;
      payouts: DriverPayoutOption[];
      kept: Array<{ paymentId: string; driverName: string; kept: number; paidOn: string }>;
      sentBack?: SentBackOption[];
    };

/** A payment logged by bank, or said to be sent, that the statements should show but don't (F9). */
export type NotSeenPayment = {
  kind: 'collect' | 'transfer' | 'payout' | 'notice';
  id: string;
  driverId: string;
  driverName: string;
  /** Mondays, oldest first. */
  weeks: string[];
  /** null = the driver sent another amount; it is on their receipt. */
  amount: number | null;
  paidOn: string;
  reference: string | null;
  /** A payout still waiting for the bank: linking also marks it cleared. */
  waiting: boolean;
  /** 'yet' = 3 days of statements since, 'missing' = 10. */
  stage: 'yet' | 'missing';
  days: number;
};
/** The counts are of all of them; `items` holds the oldest 200. */
export type NotSeen = { count: number; fromDrivers: number; toDrivers: number; items: NotSeenPayment[] };

/** What an upload says about one driver payment. */
export type DriverResult = {
  lineId: string;
  postedOn: string;
  amount: number;
  driverName: string;
  /** What was logged or said, when it was another amount. */
  said: number | null;
  gap: number;
  state: 'exact' | 'short' | 'over' | 'sent_back' | 'check';
};

export type DriverTransferBody =
  /** acceptAmount: the person saw both amounts, so the payment becomes what the bank shows. */
  | { paymentId: string; acceptAmount?: true; seenAmount?: number }
  | { movementIds: string[]; acceptAmount?: true; seenAmount?: number }
  | { driverId: string; weeks: Array<{ week: string; amount: number; owed: number; rowVersion?: number }>; kept: number; noticeId?: string; otherMoney?: string[]; acceptAmount?: boolean };

export type StatementLine = {
  id: string;
  accountId: string;
  uploadId: string;
  postedOn: string;
  description: string;
  displayText: string;
  amount: number;
  runningBalance: number | null;
  kind: LineKind;
  status: LineStatus;
  linkType: string | null;
  linkId: string | null;
  linkLabel: string | null;
  /** Settled lines of driver money: who, which weeks, and what was kept or given back. */
  driver?: { driverId: string; driverName: string; weeks: DriverWeekPart[]; kept: number; givenBack: number; said?: number; gap?: number; sentBack?: boolean } | null;
  billStatus: string | null;
  ruleId: string | null;
  /** Words a "Remember this" rule would keep (payee, no reference codes). */
  ruleWords?: string;
  /** Money out to the gas card company (JAA). */
  looksLikeGasTopup?: boolean;
  suggestion: LineSuggestion | null;
  ignoreReason: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** Why the line came back to To review (its record was undone). */
  reviewNote?: string | null;
  /** A manual link where the amounts differ: why (RECON-06). */
  differenceLabel?: 'timing' | 'correction' | 'look_into' | null;
  differenceAmount?: number | null;
  differenceNote?: string | null;
};

export type BankCardsSummary = {
  moneyIn: number;
  moneyOut: number;
  payoutCount: number;
  accountsWithSpending: number;
  toReviewAmount: number;
  total: number;
  counts: Record<LineStatus, number>;
  /** Open lines (To review + Suggested) by age, over every open line (RECON-05). */
  openAge?: { over30: number; over60: number; over90: number; oldest: string | null };
};

export type StatementPreview = {
  periodFrom: string;
  periodTo: string;
  lineCount: number;
  skipped: number;
  /** Payments in this file that were marked Not business before. */
  leftOut?: number;
  moneyIn: number;
  moneyOut: number;
  openingBalance: number | null;
  closingBalance: number | null;
  balance: { state: 'ok' | 'off_by' | 'not_printed'; offBy: number };
  found: { payouts: number; linked: number; suggested: number; transfers: number; toReview: number; notBusiness: number; income: number; driverLinked?: number; driverToConfirm?: number };
};

export type StatementUpload = {
  id: string;
  accountId: string;
  fileName: string;
  format: string;
  periodFrom: string | null;
  periodTo: string | null;
  balanceCheck: 'ok' | 'off_by' | 'not_printed';
  offBy: number;
  lineCount: number;
  linesSkipped: number;
  /** Added up from the payments kept for the fleet. Missing until the server that adds them is live. */
  fleetIn?: number;
  fleetOut?: number;
  uploadedBy: string | null;
  uploadedAt: string;
};

export type OlderUpload = {
  id: string;
  fileName: string;
  uploadedAt: string;
  payouts: number;
  /** First and last payout day in the old upload (YYYY-MM-DD). */
  firstDay?: string | null;
  lastDay?: string | null;
};

export type StatementRule = {
  id: string;
  matchWords: string;
  action: 'record' | 'transfer' | 'ignore';
  category: string | null;
  vendorName: string | null;
  vehicleCount: number;
  transferAccountId: string | null;
  timesUsed: number;
};

export type SaveStatementBody = {
  accountId: string;
  fileName: string;
  fileSha256: string;
  format: string;
  periodFrom: string | null;
  periodTo: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  lines: Array<{ postedOn: string; description: string; amount: number; runningBalance: number | null }>;
  dryRun?: boolean;
  saveAnyway?: boolean;
  /** Bring back the payments of this file that were left out before. */
  includeLeftOut?: boolean;
};

export class BankCardsError extends Error {
  status: number;
  payload: Record<string, unknown>;
  constructor(message: string, status: number, payload: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(await requireAuthHeaders(init?.body ? undefined : null)),
      ...(init?.headers || {}),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const code = String(payload.error || '');
    const friendly: Record<string, string> = {
      ALREADY_UPLOADED: 'This file was uploaded before. Nothing new to add.',
      OFF_BY: "The payments don't add up to the closing balance.",
    };
    const message = typeof payload.message === 'string' ? payload.message : '';
    throw new BankCardsError(friendly[code] || message || code || `Bank & Cards request failed (${response.status})`, response.status, payload);
  }
  return payload as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const bankCardsService = {
  accounts: () => call<{ items: MoneyAccount[] }>('/accounts'),
  addAccount: (body: Partial<MoneyAccount>) => post<{ success: true; id: string }>('/accounts', body),
  updateAccount: (id: string, body: Partial<MoneyAccount>) =>
    call<{ success: true }>(`/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),

  payAccount: (id: string) => call<{ data: PayAccount }>(`/accounts/${encodeURIComponent(id)}/details`),
  savePayAccount: (id: string, body: SavePayAccountBody) =>
    call<{ success: true; data: { changed: boolean; version: number } }>(`/accounts/${encodeURIComponent(id)}/details`, { method: 'PUT', body: JSON.stringify(body) }),

  summary: (from: string, to: string, account?: string) =>
    call<{ data: BankCardsSummary }>(
      `/summary?from=${from}&to=${to}${account ? `&account=${encodeURIComponent(account)}` : ''}`,
    ),
  lines: (p: { from: string; to: string; status?: string; account?: string; q?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams({ from: p.from, to: p.to, limit: String(p.limit ?? 10), offset: String(p.offset ?? 0) });
    if (p.status) qs.set('status', p.status);
    if (p.account) qs.set('account', p.account);
    if (p.q) qs.set('q', p.q);
    return call<{ items: StatementLine[] }>(`/lines?${qs.toString()}`);
  },
  line: (id: string) => call<{ data: StatementLine }>(`/lines/${encodeURIComponent(id)}`),

  statements: () => call<{ items: StatementUpload[]; older: OlderUpload[] }>('/statements'),
  saveStatement: (body: SaveStatementBody) =>
    post<{ success: true; uploadId?: string; preview: StatementPreview }>('/statements', body),

  record: (
    id: string,
    body: {
      category: string;
      vendorId?: string | null;
      vendorName?: string | null;
      description: string;
      vehicleIds: string[];
      note?: string;
      remember?: boolean;
    },
  ) => post<{ success: true; docId: string; billStatus: string; alsoSuggested: number }>(`/lines/${encodeURIComponent(id)}/record`, body),
  link: (id: string, linkType: string, linkId: string, diff?: { differenceLabel: string; differenceNote: string }) =>
    post<{ success: true }>(`/lines/${encodeURIComponent(id)}/link`, { linkType, linkId, ...(diff || {}) }),
  transfer: (id: string, remember = false, otherAccountId?: string | null) =>
    post<{ success: true; alsoChanged: number }>(`/lines/${encodeURIComponent(id)}/transfer`, { remember, otherAccountId: otherAccountId || null }),
  /** Not for the fleet: the payment is removed from Roam. */
  ignore: (id: string, remember = false) =>
    post<{ success: true; alsoChanged: number }>(`/lines/${encodeURIComponent(id)}/ignore`, { reason: 'Not business', remember }),
  gasTopup: (id: string) =>
    post<{ success: true; created: boolean; topupId: string }>(`/lines/${encodeURIComponent(id)}/gas-topup`, {}),
  income: (id: string) => post<{ success: true }>(`/lines/${encodeURIComponent(id)}/income`, {}),
  driverOptions: (id: string) => call<{ data: DriverOptions }>(`/lines/${encodeURIComponent(id)}/driver-options`),
  /** Links payments already logged, or logs this line over the weeks given and links it. One save. */
  driverTransfer: (id: string, body: DriverTransferBody) =>
    post<{ success: true; updating?: boolean }>(`/lines/${encodeURIComponent(id)}/driver-transfer`, body),
  /** Links a payout, and marks it cleared when it was waiting for the bank. */
  driverPayout: (id: string, movementId: string, diff?: { differenceLabel: string; differenceNote: string }) =>
    post<{ success: true }>(`/lines/${encodeURIComponent(id)}/driver-payout`, { movementId, ...(diff || {}) }),
  /** This money out is a driver's own payment, sent back by the bank. */
  driverSentBack: (id: string, p: Pick<SentBackOption, 'paymentId' | 'movementIds'>) =>
    post<{ success: true; updating?: boolean }>(`/lines/${encodeURIComponent(id)}/driver-sent-back`, p.paymentId ? { paymentId: p.paymentId } : { movementIds: p.movementIds }),
  driverResults: (uploadId: string) => call<{ data: { items: DriverResult[] } }>(`/statements/${encodeURIComponent(uploadId)}/driver-results`),
  /** Money kept for a driver, sent back to them on this line. */
  driverReturn: (id: string, paymentId: string, seenKept: number) =>
    post<{ success: true }>(`/lines/${encodeURIComponent(id)}/driver-return`, { paymentId, seenKept }),
  notSeen: () => call<{ data: NotSeen }>('/not-seen'),
  /**
   * Unlinked bank lines of exactly this amount (minus = money out), 45 days either side of the day.
   * With a driver, `others` = other amounts about that day. Amount null = not known, so only others.
   */
  notSeenLines: (amount: number | null, day: string, driverId?: string) =>
    call<{ items: StatementLine[]; others?: StatementLine[] }>(
      `/not-seen/lines?${new URLSearchParams({ amount: amount == null ? 'other' : amount.toFixed(2), day, ...(driverId ? { driver: driverId } : {}) }).toString()}`,
    ),
  /** The money never came: the driver is told why, and a payment already logged is taken back. */
  neverCame: (p: Pick<NotSeenPayment, 'kind' | 'id' | 'amount'>, reason: string) =>
    post<{ success: true; updating?: boolean }>('/not-seen/never-came', { kind: p.kind, id: p.id, amount: p.amount, reason }),
  cashLodged: (id: string) => post<{ success: true }>(`/lines/${encodeURIComponent(id)}/cash-lodged`, {}),
  /** Rental payments not on a bank line yet, and tying the ones on this line to it. */
  rentalOptions: (id: string) => call<{ payments: BankChoice[] }>(`/lines/${encodeURIComponent(id)}/rental-options`),
  rentalMoney: (id: string, paymentIds: string[], commandId: string) =>
    post<{ success: true }>(`/lines/${encodeURIComponent(id)}/rental-money`, { paymentIds, commandId }),
  restore: (id: string) => post<{ success: true }>(`/lines/${encodeURIComponent(id)}/restore`, {}),
  acceptSuggested: (ids: string[]) =>
    post<{ success: boolean; done: string[]; failed: Array<{ id: string; error: string }> }>('/lines/accept-suggested', { ids }),

  rules: () => call<{ items: StatementRule[] }>('/rules'),
  deleteRule: (id: string) => call<{ success: true }>(`/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
