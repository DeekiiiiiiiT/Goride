/**
 * Bank & Cards client — fleet-ops /bank-cards (docs/bank-and-cards-plan.md §5).
 */
import { requireAuthHeaders } from '../utils/authHeaders';
import { API_ENDPOINTS } from './apiConfig';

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
};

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
    };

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
  moneyIn: number;
  moneyOut: number;
  openingBalance: number | null;
  closingBalance: number | null;
  balance: { state: 'ok' | 'off_by' | 'not_printed'; offBy: number };
  found: { payouts: number; linked: number; suggested: number; transfers: number; toReview: number; notBusiness: number; income: number };
};

export type StatementUpload = {
  id: string;
  accountId: string;
  fileUrl: string | null;
  fileName: string;
  format: string;
  periodFrom: string | null;
  periodTo: string | null;
  balanceCheck: 'ok' | 'off_by' | 'not_printed';
  offBy: number;
  lineCount: number;
  linesSkipped: number;
  moneyIn: number;
  moneyOut: number;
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
  fileUrl?: string | null;
  format: string;
  periodFrom: string | null;
  periodTo: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  lines: Array<{ postedOn: string; description: string; amount: number; runningBalance: number | null }>;
  dryRun?: boolean;
  saveAnyway?: boolean;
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
    throw new BankCardsError(friendly[code] || code || `Bank & Cards request failed (${response.status})`, response.status, payload);
  }
  return payload as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** A driver payment logged in Roam (the driver's cash wallet), that a bank deposit can link to. */
export type DriverPaymentMatch = {
  id: string;
  driverId: string;
  driverName: string;
  weekAnchor: string;
  amount: number;
  method: string;
  reference: string;
  loggedOn: string;
};

export const bankCardsService = {
  accounts: () => call<{ items: MoneyAccount[] }>('/accounts'),
  addAccount: (body: Partial<MoneyAccount>) => post<{ success: true; id: string }>('/accounts', body),
  updateAccount: (id: string, body: Partial<MoneyAccount>) =>
    call<{ success: true }>(`/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),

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
  ignore: (id: string, reason: string, remember = false) =>
    post<{ success: true; alsoChanged: number }>(`/lines/${encodeURIComponent(id)}/ignore`, { reason, remember }),
  gasTopup: (id: string) =>
    post<{ success: true; created: boolean; topupId: string }>(`/lines/${encodeURIComponent(id)}/gas-topup`, {}),
  income: (id: string) => post<{ success: true }>(`/lines/${encodeURIComponent(id)}/income`, {}),
  driverPayments: (id: string) => call<{ data: DriverPaymentMatch[] }>(`/lines/${encodeURIComponent(id)}/driver-payments`),
  driverPayment: (id: string, movementId: string) =>
    post<{ success: true; label: string }>(`/lines/${encodeURIComponent(id)}/driver-payment`, { movementId }),
  cashLodged: (id: string) => post<{ success: true }>(`/lines/${encodeURIComponent(id)}/cash-lodged`, {}),
  restore: (id: string) => post<{ success: true }>(`/lines/${encodeURIComponent(id)}/restore`, {}),
  acceptSuggested: (ids: string[]) =>
    post<{ success: boolean; done: string[]; failed: Array<{ id: string; error: string }> }>('/lines/accept-suggested', { ids }),

  rules: () => call<{ items: StatementRule[] }>('/rules'),
  deleteRule: (id: string) => call<{ success: true }>(`/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
