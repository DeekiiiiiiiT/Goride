/**
 * Driver offline L4 (plan G2-12 / G2-13): what the phone keeps of service papers and work orders.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/api', () => ({ api: {} }));
vi.mock('../../../services/servicePapersApi', () => ({ servicePapersApi: {} }));
vi.mock('../../../services/serviceWorkOrdersApi', () => ({ serviceWorkOrdersApi: {} }));
vi.mock('../../../hooks/useSavedBlock', () => ({ DAYS: 86_400_000, useSavedBlock: vi.fn(), useSavedBlockOrg: vi.fn() }));

import { papersForSaving, recentPapers, workOrderForSaving } from './savedServiceCopies';
import type { MyPaper } from './servicePapersModel';

const DAY = 86_400_000;
const paper = (id: string, ageDays: number, now: number): MyPaper => ({
  id,
  captureId: id,
  sentAt: new Date(now - ageDays * DAY).toISOString(),
  plate: '4101TC',
  shop: 'Shop',
  serviceDate: null,
  pages: 2,
  chip: 'logged',
  reason: null,
  answer: 'fleet',
  paidAmount: null,
  canFixPaid: false,
  canAddPage: false,
  paybackState: 'none',
  paybackAmount: null,
  firstPageUrl: 'https://signed.example/page1.jpg',
});

describe('saved service copies', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');

  it('keeps no page photo links', () => {
    const [p] = papersForSaving([paper('a', 1, now)]);
    expect(p).not.toHaveProperty('firstPageUrl');
    expect(p.pages).toBe(2);
  });

  it('keeps the last 8 weeks, at most 50 papers', () => {
    const rows = [paper('new', 1, now), paper('old', 60, now)];
    expect(recentPapers(rows, now).map((p) => p.id)).toEqual(['new']);
    const many = Array.from({ length: 70 }, (_, i) => paper(`p${i}`, 1, now));
    expect(recentPapers(many, now)).toHaveLength(50);
  });

  it('a saved work order keeps its quote pages but not their photo links', () => {
    const wo = { quoteSent: { at: 'x', note: null, pages: [{ pageNo: 1, kind: 'page', url: 'https://signed/1.jpg' }] } };
    const out = workOrderForSaving({ workOrder: wo as never });
    expect(out.workOrder?.quoteSent?.pages).toEqual([{ pageNo: 1, kind: 'page', url: '' }]);
    expect(workOrderForSaving({ workOrder: null })).toEqual({ workOrder: null });
  });
});
