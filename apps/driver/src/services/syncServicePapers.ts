/**
 * Driver offline P1.5 (plan 5.7): service papers saved on the phone.
 *
 * A paper: every page is uploaded under the paper's capture id + its page name (page1…, mileage), so a
 * re-send replaces the same file; POST /service-papers with the same capture id is the same paper, and
 * the server writes the paper and its pages in one step (a paper left without pages is repaired).
 * A page added later: uploaded under the paper's capture id + its page number; a re-send of the same
 * page is that page. A photo that should be on the phone but is gone → Needs a look, never sent without it.
 */
import type { OfflineAction } from '../types/offline';
import { PhotoMissingError } from './offline/outboxRules';
import type { SendOutcome } from './syncHandover';

export interface PaperReply {
  id?: string;
  resent?: boolean;
  acceptedForReview?: boolean;
}

export interface UploadedPage {
  pageNo: number;
  kind: 'page' | 'mileage';
  fileUrl: string;
  mime: string;
  bytes: number;
}

export interface PaperSendDeps {
  getBlob(key: string): Promise<Blob | null | undefined>;
  upload(file: File, captureId: string, page: { kind: 'page' | 'mileage'; pageNo: number }): Promise<string>;
  postPaper(body: Record<string, unknown>): Promise<PaperReply>;
  postPages(paperId: string, body: Record<string, unknown>): Promise<unknown>;
}

async function uploadOne(
  blobKey: string,
  captureId: string,
  page: { kind: 'page' | 'mileage'; pageNo: number; fileName?: string; mimeType?: string },
  deps: PaperSendDeps,
): Promise<UploadedPage> {
  const blob = await deps.getBlob(blobKey);
  if (!blob) throw new PhotoMissingError();
  const mime = page.mimeType || blob.type || 'image/jpeg';
  const file = new File([blob], page.fileName || `${page.kind}${page.pageNo}.jpg`, { type: mime });
  const fileUrl = await deps.upload(file, captureId, page);
  if (!fileUrl) throw new Error('A page did not upload. It stays on this phone and tries again.');
  return { pageNo: page.pageNo, kind: page.kind, fileUrl, mime, bytes: file.size };
}

export async function sendServicePaper(
  action: Extract<OfflineAction, { type: 'SUBMIT_SERVICE_PAPER' }>,
  deps: PaperSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  if (!p.pages.some((x) => x.kind === 'page')) throw new PhotoMissingError();
  const pages: UploadedPage[] = [];
  for (const page of p.pages) pages.push(await uploadOne(page.blobKey, p.captureId, page, deps));
  const reply = await deps.postPaper({
    captureId: p.captureId,
    vehicleId: p.vehicleId,
    capturedAt: p.capturedAt ?? new Date(action.timestamp).toISOString(),
    note: p.note,
    answer: p.answer,
    paidAmount: p.paidAmount,
    paidMethod: p.paidMethod,
    workOrderId: p.workOrderId ?? null,
    paperRole: p.paperRole ?? null,
    pages,
  });
  return reply.acceptedForReview === true ? 'review' : 'sent';
}

export async function sendServicePaperPage(
  action: Extract<OfflineAction, { type: 'SUBMIT_SERVICE_PAPER_PAGE' }>,
  deps: PaperSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  const page = await uploadOne(p.blobKey, p.captureId, { kind: 'page', pageNo: p.pageNo, mimeType: p.mimeType }, deps);
  await deps.postPages(p.paperId, { pages: [page] });
  return 'sent';
}
