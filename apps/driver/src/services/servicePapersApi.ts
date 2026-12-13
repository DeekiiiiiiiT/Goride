/**
 * Scan service papers (docs/service-papers-scan-plan.md D2–D5): the driver's calls to fleet-ops.
 *
 * Each page is uploaded under the paper's own capture id + page name (page1…, mileage), so a re-send from the
 * offline outbox overwrites the same file, and POST /service-papers with the same capture id is the same paper.
 */
import { API_ENDPOINTS } from './apiConfig';
import { fetchWithRetry } from './api';
import { uploadEvidenceFile } from './uploadEvidence';
import { getInventoryAuthHeaders } from '../utils/authHeaders';
import type { PaidAnswer, PaidMethod } from '../components/car-kit/service/servicePapersModel';

const BASE = `${API_ENDPOINTS.fleetOps}/service-papers`;

export type PaperPageFile = { file: File; kind: 'page' | 'mileage'; pageNo: number };

export type PaperDraft = {
  captureId: string;
  vehicleId: string | null;
  note: string | null;
  answer: PaidAnswer;
  paidAmount: number | null;
  paidMethod: PaidMethod | null;
  /** Service work orders: the shop's prices ("quote") or the final bill for this work order. */
  workOrderId?: string | null;
  paperRole?: 'quote' | 'final' | null;
};

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(body.error || fallback);
}

export function photoKindOf(p: Pick<PaperPageFile, 'kind' | 'pageNo'>): 'mileage' | `page${number}` {
  return p.kind === 'mileage' ? 'mileage' : `page${p.pageNo}`;
}

async function uploadPages(captureId: string, pages: PaperPageFile[]) {
  const out: Array<{ pageNo: number; kind: 'page' | 'mileage'; fileUrl: string; mime: string; bytes: number }> = [];
  for (const p of pages) {
    const res = await uploadEvidenceFile(p.file, {
      evidenceType: 'maintenance_invoice',
      sourceType: 'maintenance_log',
      sourceId: captureId,
      // A bill is a financial record: never on the 14-day evidence clock.
      retentionClass: 'permanent',
      captureId,
      photoKind: photoKindOf(p),
    });
    out.push({ pageNo: p.pageNo, kind: p.kind, fileUrl: res.url, mime: p.file.type || 'image/jpeg', bytes: p.file.size });
  }
  return out;
}

export const servicePapersApi = {
  /** Upload the pages, then send the paper. Safe to call again with the same capture id. */
  async send(draft: PaperDraft, pages: PaperPageFile[]): Promise<{ id: string; resent: boolean }> {
    const uploaded = await uploadPages(draft.captureId, pages);
    const res = await fetchWithRetry(BASE, {
      method: 'POST',
      headers: await getInventoryAuthHeaders(),
      body: JSON.stringify({ ...draft, pages: uploaded }),
    });
    if (!res.ok) throw await errorOf(res, "The paper didn't send. Try again.");
    return res.json();
  },

  async mine(): Promise<Array<Record<string, unknown>>> {
    const res = await fetchWithRetry(`${BASE}/mine`, { headers: await getInventoryAuthHeaders(null) });
    if (!res.ok) throw await errorOf(res, "Couldn't load your papers.");
    const body = (await res.json()) as { papers?: Array<Record<string, unknown>> };
    return body.papers ?? [];
  },

  /** "Add another page": numbered after the pages already there (the server checks). */
  async addPages(paperId: string, captureId: string | null, pages: PaperPageFile[]) {
    const uploaded = captureId ? await uploadPages(captureId, pages) : [];
    const res = await fetchWithRetry(`${BASE}/${encodeURIComponent(paperId)}/pages`, {
      method: 'POST',
      headers: await getInventoryAuthHeaders(),
      body: JSON.stringify({ pages: uploaded }),
    });
    if (!res.ok) throw await errorOf(res, "The page didn't send. Try again.");
    return res.json();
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
