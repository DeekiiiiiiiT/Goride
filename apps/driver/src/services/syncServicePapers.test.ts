import { describe, expect, it, vi } from 'vitest';
import { sendServicePaper, sendServicePaperPage, type PaperSendDeps } from './syncServicePapers';
import { PhotoMissingError } from './offline/outboxRules';
import type { OfflineAction, SubmitServicePaperPayload } from '../types/offline';

const CAP = '7d1f3c2a-1111-4222-8333-944455556666';
const base: SubmitServicePaperPayload = {
  captureId: CAP,
  vehicleId: 'v1',
  capturedAt: '2026-12-17T10:00:00.000Z',
  note: null,
  answer: 'part',
  paidAmount: 2000,
  paidMethod: 'cash',
  pages: [
    { blobKey: 'b1', fileName: 'page1.jpg', mimeType: 'image/jpeg', kind: 'page', pageNo: 1 },
    { blobKey: 'b2', fileName: 'page2.jpg', mimeType: 'image/jpeg', kind: 'page', pageNo: 2 },
    { blobKey: 'm', fileName: 'mileage.jpg', mimeType: 'image/jpeg', kind: 'mileage', pageNo: 3 },
  ],
} as SubmitServicePaperPayload;
const paper = (p: Partial<SubmitServicePaperPayload> = {}) =>
  ({ id: CAP, type: 'SUBMIT_SERVICE_PAPER', payload: { ...base, ...p }, timestamp: 1, retryCount: 0 }) as Extract<
    OfflineAction,
    { type: 'SUBMIT_SERVICE_PAPER' }
  >;

function deps(over: Partial<Record<keyof PaperSendDeps, ReturnType<typeof vi.fn>>> = {}) {
  return {
    getBlob: vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' }) as Blob | null),
    upload: vi.fn(async (_f: File, c: string, pg: { kind: string; pageNo: number }) => `https://f/file?k=${c}-${pg.kind}${pg.pageNo}`),
    postPaper: vi.fn(async () => ({ id: 'p1' })),
    postPages: vi.fn(async () => ({})),
    ...over,
  };
}

describe('P1.5 service paper send', () => {
  it('uploads every page under the capture id, then sends one paper with the scan time and the answer', async () => {
    const d = deps();
    expect(await sendServicePaper(paper(), d)).toBe('sent');
    expect(d.upload).toHaveBeenCalledTimes(3);
    for (const call of d.upload.mock.calls) expect(call[1]).toBe(CAP);
    const body = d.postPaper.mock.calls[0][0] as Record<string, unknown>;
    expect(body.captureId).toBe(CAP);
    expect(body.capturedAt).toBe(base.capturedAt);
    expect(body.answer).toBe('part');
    expect(body.paidAmount).toBe(2000);
    expect((body.pages as Array<{ kind: string }>).map((p) => p.kind)).toEqual(['page', 'page', 'mileage']);
  });

  it('a photo gone from the phone: Needs a look, nothing sent', async () => {
    const d = deps({ getBlob: vi.fn(async () => null) });
    await expect(sendServicePaper(paper(), d)).rejects.toBeInstanceOf(PhotoMissingError);
    expect(d.postPaper).not.toHaveBeenCalled();
  });

  it('a paper with only a mileage photo is never sent', async () => {
    const d = deps();
    await expect(sendServicePaper(paper({ pages: [base.pages[2]] }), d)).rejects.toBeInstanceOf(PhotoMissingError);
  });

  it('the server takes it but flags it for the fleet → review', async () => {
    const d = deps({ postPaper: vi.fn(async () => ({ id: 'p1', acceptedForReview: true })) });
    expect(await sendServicePaper(paper(), d)).toBe('review');
  });

  it('an added page is uploaded under the paper and sent with its own number', async () => {
    const d = deps();
    const act = {
      id: 'k',
      type: 'SUBMIT_SERVICE_PAPER_PAGE',
      payload: { paperId: 'p1', captureId: CAP, pageNo: 4, blobKey: 'x', mimeType: 'image/jpeg', capturedAt: base.capturedAt as string },
      timestamp: 1,
      retryCount: 0,
    } as Extract<OfflineAction, { type: 'SUBMIT_SERVICE_PAPER_PAGE' }>;
    expect(await sendServicePaperPage(act, d)).toBe('sent');
    expect(d.upload.mock.calls[0][2]).toEqual({ kind: 'page', pageNo: 4, mimeType: 'image/jpeg' });
    expect(d.postPages).toHaveBeenCalledWith('p1', { pages: [expect.objectContaining({ pageNo: 4, kind: 'page' })] });
  });
});
