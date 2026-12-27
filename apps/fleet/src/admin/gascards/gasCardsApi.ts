/**
 * Fleet Admin › Gas cards: server calls (fleet-fuel). Staff only; the server checks the role.
 * Plan docs/plans/jaa-pull.md, contract docs/plans/jaa-pull-build-contract.md §4.
 */
import { API_ENDPOINTS } from '../../services/apiConfig';
import { withProductLineHeaders } from '../../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';

/** Same provider name the old staff upload used for JAA cards. */
export const JAA_PROVIDER = 'Jamaica Automobile Association (JAA) Advance';

export class GasCardsError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public body: Record<string, unknown>,
  ) {
    super(message);
  }
}

function headers(token: string, json = false): Record<string, string> {
  return withProductLineHeaders(
    supabaseAnonFunctionHeaders({
      Authorization: `Bearer ${token}`,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    }),
  );
}

async function call<T>(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${API_ENDPOINTS.fuel}${path}`, {
    method: init?.method ?? (init?.body === undefined ? 'GET' : 'POST'),
    headers: headers(token, init?.body !== undefined),
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = String(data.error || data.code || `HTTP_${res.status}`);
    const message = String(data.message || '') || plainError(code, res.status);
    throw new GasCardsError(message, res.status, code, data);
  }
  return data as T;
}

function plainError(code: string, status: number): string {
  if (code === 'JAA_STAFF_ONLY' || status === 403) return "Only Roam's owner staff can use Gas cards.";
  if (status === 401) return 'Your sign-in ran out. Sign in again.';
  return `The server could not do that (code ${status}). Try again.`;
}

/* ── Types ───────────────────────────────────────────────────────────────── */

export type PullSettings = {
  enabled: boolean;
  minGapMinutes: number;
  maxPerDay: number;
  maxDaysPerPull: number;
  minExtensionVersion: string;
  firstPullFrom?: string;
};

export type FleetTally = { organizationId: string; fills: number; amount: number; declined: number; duplicates: number };

export type UnmatchedLine = { key: string; cardCode: string; date: string; amount: number; kind: string; plate?: string; vehicleModel?: string };

export type ImportResult = {
  importId: string;
  rows: number;
  saved: number;
  failed: number;
  duplicates: number;
  declined: number;
  fees: { count: number; amount: number };
  unmatched: UnmatchedLine[];
  leftOut: number;
  foreignCompany: number;
  problems: string[];
  fleets: FleetTally[];
  /** Lines staff must look at (money back, an answer Roam doesn't know, not fuel). */
  held?: number;
  /** Saved fills whose week is already closed. */
  late?: LateLine[];
  weeks: string[];
  dates?: string[];
};

export type RunInfo = {
  runId: string;
  status: string;
  stopReason?: string | null;
  startedAt: string;
  finishedAt?: string | null;
  startedBy?: string;
  startedByName?: string | null;
  fromDate: string;
  toDate: string;
  partsReceived?: number;
  summary?: { result?: ImportResult; late?: LateLine[] } | null;
};

export type PullStatus = {
  settings: PullSettings;
  pulledUpTo: string | null;
  nextAllowedAt: string | null;
  lastUploadAt: string | null;
  pullsToday: number;
  running: RunInfo | null;
  lastRun: RunInfo | null;
};

export type StartReply = {
  runId: string;
  ticket: string;
  companyCodes: string[];
  fromDate: string;
  toDate: string;
  rowCap: number;
};

export type ImportStep = { done: boolean; ok?: boolean; partsLeft?: number; late?: LateLine[]; result: ImportResult };

export type PreviewLine = {
  key: string;
  kind: 'approved_fuel' | 'declined' | 'fee' | string;
  cardCode: string;
  date: string;
  time?: string;
  amount: number;
  liters?: number;
  station?: string;
  organizationId: string | null;
  plate?: string | null;
  vehicleModel?: string | null;
  state: 'new' | 'already_in_roam' | 'fee' | 'unmatched' | 'held';
  reason?: string;
};

export type Preview = { rows: number; lines: PreviewLine[]; foreignCompany: number; problems: string[] };

export type ImportRecord = {
  id: string;
  fileName: string;
  uploadedAt?: string;
  createdAt?: string;
  source?: 'pull' | 'upload';
  status: string;
  savedEntries: number;
  unmatchedCount: number;
  skippedDuplicates?: number;
  declined?: number;
  feeCount?: number;
  createdByName?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  statementWeeks?: string[];
  summary?: string | null;
};

export type OpenUnmatched = {
  id: string;
  cardCode: string;
  companyCode: string;
  receiptNumber: string;
  amount: number;
  liters: number;
  transDate: string;
  vendor: string;
  classification: string;
  plate?: string;
  vehicleModel?: string;
  importId?: string;
  /** Set when staff must look at the line; without it the card isn't in Roam yet. */
  reason?: 'refund' | 'response' | 'not_fuel' | 'no_fleet';
};

export type JaaRun = {
  id: string; startedAt: string; finishedAt: string | null; by: string; outcome: 'running' | 'done' | 'failed'; reason: string | null;
  result: { saved: number; declined: number; held: number; notInRoam: number; already: number; paymentsNotReady: number; late?: LateLine[] } | null;
};
export type JaaPayment = { receipt: string; paidOn: string; amount: number; cancelled: boolean; shares: Array<{ organizationId: string; amount: number }> };

/** Everything the saved JAA login keeps up to date. The password never comes back. */
export type JaaAuto = {
  username: string | null;
  loginState: 'none' | 'unchecked' | 'ok' | 'refused';
  loginAt: string | null;
  scheduleOn: boolean;
  times: string[];
  tellFailed: boolean;
  /** Minutes Update now waits after an update; 0 is no wait. */
  waitMinutes: number;
  running: boolean;
  nextAllowedAt: string | null;
  /** Roam tries the newest failed update again by itself at this time. */
  retryAt?: string | null;
  companyCode: string | null;
  check: null | {
    at: string | null; jaaBalance: number | null; jaaWarnAt: number | null; fleetsTotal: number; waiting: number; waitingCount: number;
    jaaFees: number; roamFees: number; kept: number; difference: number | null; jaaFee: number | null; roamFee: number | null;
  };
  fleets: Array<{ organizationId: string; balance: number; openedOn: string | null; cards: number; onTheWay: Array<{ date: string; amount: number }>; charged: number }>;
  fees: Array<{ fromMonth: string; amount: number }>;
  payments: JaaPayment[];
  runs: JaaRun[];
};

export type LogRow = RunInfo & { rowsRead?: number };

export type JaaProgram = { id: string; companyCode: string; displayName?: string; mode: string; active?: boolean };

/** A fill that saved but could not be linked to a driver's log because its week is closed. */
export type LateLine = { organizationId: string; date: string; amount: number };

/* ── Calls ───────────────────────────────────────────────────────────────── */

/** The saved JAA login. Every call answers with the whole page's fresh numbers. */
export const jaaAutoApi = {
  get: (t: string) => call<JaaAuto>(t, '/jaa-auto'),
  run: (t: string) => call<JaaAuto>(t, '/jaa-auto/run', { body: {} }),
  saveLogin: (t: string, username: string, password: string) => call<JaaAuto>(t, '/jaa-auto/login', { method: 'PUT', body: { username, password } }),
  forgetLogin: (t: string) => call<JaaAuto>(t, '/jaa-auto/login', { method: 'DELETE' }),
  saveSettings: (t: string, body: { scheduleOn: boolean; times: string[]; tellFailed: boolean; waitMinutes: number }) => call<JaaAuto>(t, '/jaa-auto/settings', { method: 'PUT', body }),
  share: (t: string, receipt: string, shares: JaaPayment['shares']) => call<JaaAuto>(t, `/jaa-auto/payments/${encodeURIComponent(receipt)}/share`, { body: { shares } }),
  saveFee: (t: string, fromMonth: string, amount: number) => call<JaaAuto>(t, '/jaa-auto/fee', { method: 'PUT', body: { fromMonth, amount } }),
};

export const gasCardsApi = {
  status: (t: string) => call<PullStatus>(t, '/jaa-pull/status'),
  start: (t: string, extensionVersion: string) => call<StartReply>(t, '/jaa-pull/start', { body: { extensionVersion } }),
  stop: (t: string, runId: string) => call<{ ok: boolean }>(t, `/jaa-pull/${encodeURIComponent(runId)}/stop`, { body: {} }),
  importPart: (t: string, runId: string) => call<ImportStep>(t, `/jaa-pull/${encodeURIComponent(runId)}/import`, { body: {} }),
  saveSettings: (t: string, patch: Partial<PullSettings>) => call<PullSettings>(t, '/jaa-pull/settings', { method: 'PUT', body: patch }),
  log: (t: string, before?: string | null) =>
    call<{ rows: LogRow[]; nextCursor: string | null }>(t, `/jaa-pull/log${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  preview: (t: string, fileText: string) => call<Preview>(t, '/jaa-import/preview', { body: { fileText } }),
  upload: (t: string, body: { fileText: string; fileName: string; skipKeys: string[]; statementWeek?: string | null }) =>
    call<ImportResult>(t, '/jaa-import', { body }),
  removeImport: (t: string, id: string) =>
    call<{ entriesDeleted: number; unmatchedDeleted: number; keysReleased: number }>(t, `/jaa-import/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  resolve: (t: string, unmatchedId: string, isFuel = false) =>
    call<{ saved: boolean; duplicate?: boolean }>(t, `/jaa-import/unmatched/${encodeURIComponent(unmatchedId)}/resolve`, { body: isFuel ? { isFuel } : {} }),
  leaveOut: (t: string, unmatchedId: string) => call<{ ok: boolean }>(t, `/jaa-import/unmatched/${encodeURIComponent(unmatchedId)}/leave-out`, { body: {} }),
  imports: async (t: string) => (await call<{ imports: ImportRecord[] }>(t, '/jaa-csv-imports')).imports ?? [],
  unmatched: async (t: string) => {
    const rows = await call<OpenUnmatched[]>(t, '/jaa-unmatched?status=open');
    return Array.isArray(rows) ? rows : [];
  },
  programs: async (t: string) => {
    const rows = await call<JaaProgram[]>(t, '/jaa-programs');
    return Array.isArray(rows) ? rows : [];
  },
  addCard: (t: string, card: { cardNumber: string; organizationId: string; assignedVehicleId: string; jaaCompanyCode: string }) =>
    call<{ data?: { id: string } }>(t, '/fuel-cards', {
      body: {
        ...card,
        id: crypto.randomUUID(),
        provider: JAA_PROVIDER,
        status: 'Active',
        jaaCardType: /RN\d+/i.test(card.cardNumber) ? 'rental' : 'driver_tied',
      },
    }),
};
