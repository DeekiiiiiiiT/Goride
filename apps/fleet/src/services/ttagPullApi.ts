/**
 * Pull from T-Tag: Fleet screen calls. Contract: docs/plans/ttag-pull-build-contract.md.
 * The extension's ticket-only calls are not here; the extension makes those itself.
 */
import { API_ENDPOINTS } from './apiConfig';
import { fetchWithRetry } from './api';
import { requireAuthHeaders } from '../utils/authHeaders';

export type TtagDisabledReason = 'paused' | 'no_tags' | 'running' | 'limit' | 'not_allowed' | null;

export interface TtagStatusTag {
  id: string;
  tagNumber: string;
  tagName?: string | null;
  providerBalance: number | null;
  providerBalanceDate: string | null;
  /** YYYY-MM-DD, last finished day with no gaps. */
  pulledUpTo: string | null;
}

export interface TtagPullStatus {
  ok: boolean;
  enabled: boolean;
  hasTags: boolean;
  tags: TtagStatusTag[];
  fleetPulledUpTo: string | null;
  lastWeekReady: boolean;
  lastWeekStart: string | null;
  lastWeekEnd: string | null;
  nextAllowedAt: string | null;
  running: { runId: string; startedAt: string; startedBy?: string | null } | null;
  buttonState: {
    canPull: boolean;
    hidden: boolean;
    disabledReason: TtagDisabledReason;
    nextAllowedAt: string | null;
    running: { runId: string; startedAt: string; startedBy?: string | null } | null;
  };
}

export interface TtagStartResult {
  ok: boolean;
  runId: string;
  ticket: string;
  expiresAt: string;
  pageCap: number;
  pagesRead: number;
  tags: { tagId: string; tagNumber: string; vehicleId: string | null; days: string[] }[];
}

export interface TtagSummaryTag {
  tagId: string;
  tagNumber: string;
  tagLast4: string;
  tagName?: string | null;
  providerBalance: number | null;
  providerBalanceDate: string | null;
  tollsNew: number;
  topupsNew: number;
  /** Fleet rebates T-Tag put back on this tag (new in this pull). */
  rebatesNew?: number;
  rebatesMinor?: number;
  duplicates: number;
  onAccount: boolean;
}

export interface TtagSummary {
  runId: string;
  status: 'done' | 'stopped' | 'failed' | string;
  stopReason: string | null;
  pagesRead: number;
  tollsNew: number;
  topupsNew: number;
  rebatesNew?: number;
  rebatesMinor?: number;
  duplicates: number;
  lateTolls: number;
  lateWeeks: string[];
  quotaRefunded: boolean;
  tags: TtagSummaryTag[];
  unfinishedDays: string[];
  accountOnly: { tagNumber: string; name?: string | null }[];
  inRoamMissing: { tagNumber: string }[] | string[];
  problems: unknown[];
}

/** A failed call, with the server's code (TTAG_PULL_LIMIT, TTAG_PULL_RUNNING, …) and extra fields. */
export class TtagPullError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function readError(response: Response, fallback: string): Promise<TtagPullError> {
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  const code = typeof body.code === 'string' ? body.code : `HTTP_${response.status}`;
  const message = typeof body.message === 'string' && body.message ? body.message : fallback;
  return new TtagPullError(response.status, code, message, body);
}

const base = () => `${API_ENDPOINTS.toll}/toll/ttag/pull`;

export const ttagPullApi = {
  async status(): Promise<TtagPullStatus> {
    const response = await fetchWithRetry(`${base()}/status`, { headers: await requireAuthHeaders(null) });
    if (!response.ok) throw await readError(response, "Couldn't load T-Tag status");
    return response.json();
  },

  async start(extensionVersion: string): Promise<TtagStartResult> {
    const response = await fetchWithRetry(
      `${base()}/start`,
      {
        method: 'POST',
        headers: { ...(await requireAuthHeaders(null)), 'Content-Type': 'application/json' },
        body: JSON.stringify({ extensionVersion }),
      },
      0,
    );
    if (!response.ok) throw await readError(response, "Couldn't start the pull");
    return response.json();
  },

  async stop(runId: string): Promise<{ ok: boolean; summary?: TtagSummary }> {
    const response = await fetchWithRetry(
      `${base()}/${encodeURIComponent(runId)}/stop`,
      { method: 'POST', headers: await requireAuthHeaders(null) },
      0,
    );
    if (!response.ok) throw await readError(response, "Couldn't stop the pull");
    return response.json();
  },
};
