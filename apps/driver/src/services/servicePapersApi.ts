/**
 * Scan service papers (docs/service-papers-scan-plan.md D2–D5): the driver's calls to fleet-ops.
 *
 * Sending a paper or an added page goes through the phone's outbox (services/syncServicePapers.ts, P1.5).
 */
import { API_ENDPOINTS } from './apiConfig';
import { fetchWithRetry } from './api';
import { getInventoryAuthHeaders } from '../utils/authHeaders';
import type { PaidAnswer, PaidMethod } from '../components/car-kit/service/servicePapersModel';

const BASE = `${API_ENDPOINTS.fleetOps}/service-papers`;

export type PaperPageFile = { file: File; kind: 'page' | 'mileage'; pageNo: number };

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(body.error || fallback);
}

export function photoKindOf(p: Pick<PaperPageFile, 'kind' | 'pageNo'>): 'mileage' | `page${number}` {
  return p.kind === 'mileage' ? 'mileage' : `page${p.pageNo}`;
}

export const servicePapersApi = {
  async mine(): Promise<Array<Record<string, unknown>>> {
    const res = await fetchWithRetry(`${BASE}/mine`, { headers: await getInventoryAuthHeaders(null) });
    if (!res.ok) throw await errorOf(res, "Couldn't load your papers.");
    const body = (await res.json()) as { papers?: Array<Record<string, unknown>> };
    return body.papers ?? [];
  },

  async fixPaid(paperId: string, body: { answer: PaidAnswer; paidAmount: number | null; paidMethod: PaidMethod | null }) {
    const res = await fetchWithRetry(`${BASE}/${encodeURIComponent(paperId)}/paid`, {
      method: 'POST',
      headers: await getInventoryAuthHeaders(),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await errorOf(res, "Couldn't save. Try again.");
    return res.json();
  },
};
