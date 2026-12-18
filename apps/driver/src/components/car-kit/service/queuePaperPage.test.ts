import { describe, expect, it } from 'vitest';
import { nextPaperPageNo } from './queuePaperPage';
import type { OfflineAction } from '../../../types/offline';

const waitingPage = (paperId: string) =>
  ({ id: 'x', type: 'SUBMIT_SERVICE_PAPER_PAGE', payload: { paperId }, timestamp: 1, retryCount: 0 }) as unknown as OfflineAction;

describe('P1.5 added page number', () => {
  it('comes after the server pages and any page for this paper still waiting on the phone', () => {
    expect(nextPaperPageNo(2, 'p1', [])).toBe(3);
    expect(nextPaperPageNo(2, 'p1', [waitingPage('p1'), waitingPage('p2'), waitingPage('p1')])).toBe(5);
  });
});
