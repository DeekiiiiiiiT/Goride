/**
 * Driver offline P1.5: "Add another page" to a paper already sent. The page is saved on the phone with
 * its photo in one step and the outbox sends it (at once with signal). It is numbered after the pages
 * the server has and any page for this paper still waiting here, so no page is written over.
 */
import type { OfflineAction } from '../../../types/offline';
import type { useOffline } from '../../providers/OfflineProvider';

type AddToQueue = ReturnType<typeof useOffline>['addToQueue'];

export function nextPaperPageNo(serverPages: number, paperId: string, queue: OfflineAction[]): number {
  const waiting = queue.filter((q) => q.type === 'SUBMIT_SERVICE_PAPER_PAGE' && q.payload.paperId === paperId).length;
  return serverPages + waiting + 1;
}

export async function queuePaperPage(
  addToQueue: AddToQueue,
  queue: OfflineAction[],
  paper: { paperId: string; captureId: string | null; serverPages: number },
  file: File,
): Promise<void> {
  if (!paper.captureId) throw new Error("This paper can't take more pages from the phone. Ask the fleet.");
  const key = crypto.randomUUID();
  const blobKey = `service-paper-page-${key}`;
  await addToQueue(
    {
      type: 'SUBMIT_SERVICE_PAPER_PAGE',
      payload: {
        paperId: paper.paperId,
        captureId: paper.captureId,
        pageNo: nextPaperPageNo(paper.serverPages, paper.paperId, queue),
        blobKey,
        mimeType: file.type || 'image/jpeg',
        capturedAt: new Date().toISOString(),
        label: 'Service paper page',
      },
    },
    { id: key, blobs: [{ key: blobKey, blob: file }] },
  );
}
