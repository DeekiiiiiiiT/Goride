import { describe, expect, it } from 'vitest';
import { sendKitReport, sendReportUpdate, sendServiceReport, type ReportSendDeps } from './syncReports';
import { PhotoMissingError } from './offline/outboxRules';
import type { OfflineAction } from '../types/offline';

const KEY = '7d1f3c2a-1111-4222-8333-944455556666';

function deps(over: Partial<ReportSendDeps> = {}) {
  const calls: Array<{ what: string; body: Record<string, unknown>; key: string; reportId?: string }> = [];
  const uploads: string[] = [];
  const d: ReportSendDeps = {
    getBlob: async () => new Blob(['x'], { type: 'image/jpeg' }),
    upload: async (_f, id) => {
      uploads.push(id);
      return `https://files/${id}.jpg`;
    },
    postServiceReport: async (body, key) => (calls.push({ what: 'service', body, key }), {}),
    postKitReport: async (body, key) => (calls.push({ what: 'kit', body, key }), {}),
    postReportUpdate: async (reportId, body, key) => (calls.push({ what: 'update', body, key, reportId }), {}),
    ...over,
  };
  return { d, calls, uploads };
}

const service = (photo?: string) =>
  ({
    id: KEY,
    type: 'SUBMIT_SERVICE_REPORT',
    timestamp: 1,
    retryCount: 0,
    payload: { vehicleId: 'tc_car_01', category: 'Brakes', urgency: 'Soon', priority: 'High', description: 'Squeak', capturedAt: '2026-12-17T10:00:00Z', photoBlobKey: photo },
  }) as OfflineAction & { type: 'SUBMIT_SERVICE_REPORT' };

describe('reports saved on the phone', () => {
  it('car problem: photo under the item key, the saved car and time, sent with the key', async () => {
    const { d, calls, uploads } = deps();
    expect(await sendServiceReport(service('p1'), KEY, d)).toBe('sent');
    expect(uploads).toEqual([KEY]);
    expect(calls[0]).toMatchObject({ what: 'service', key: KEY, body: { vehicleId: 'tc_car_01', category: 'Brakes', photoUrl: `https://files/${KEY}.jpg`, capturedAt: '2026-12-17T10:00:00Z' } });
  });

  it('no photo taken → no upload; a lost photo → Needs a look and nothing sent', async () => {
    const a = deps();
    await sendServiceReport(service(), KEY, a.d);
    expect(a.uploads).toEqual([]);
    const b = deps({ getBlob: async () => null });
    await expect(sendServiceReport(service('p1'), KEY, b.d)).rejects.toBeInstanceOf(PhotoMissingError);
    expect(b.calls).toEqual([]);
  });

  it('a fleet check answer is "review"', async () => {
    const { d } = deps({ postServiceReport: async () => ({ acceptedForReview: true }) });
    expect(await sendServiceReport(service(), KEY, d)).toBe('review');
  });

  it('kit report: item name, real photo, saved time', async () => {
    const { d, calls } = deps();
    const a = { id: KEY, type: 'SUBMIT_KIT_REPORT', timestamp: 1, retryCount: 0, payload: { vehicleId: 'v', itemLabel: 'Warning triangle', issueType: 'Missing', capturedAt: 't', photoBlobKey: 'p' } } as OfflineAction & { type: 'SUBMIT_KIT_REPORT' };
    await sendKitReport(a, KEY, d);
    expect(calls[0].body).toMatchObject({ itemNames: ['Warning triangle'], issueType: 'Missing', photoUrls: [`https://files/${KEY}.jpg`], capturedAt: 't' });
  });

  it('update: goes to its report (or the phone report it waits for); old items use the item time', async () => {
    const { d, calls } = deps();
    const a = { id: KEY, type: 'SUBMIT_DRIVER_REPORT_UPDATE', timestamp: Date.parse('2026-12-17T10:00:00Z'), retryCount: 0, payload: { reportId: 'r1', kind: 'still_missing', note: 'n' } } as OfflineAction & { type: 'SUBMIT_DRIVER_REPORT_UPDATE' };
    await sendReportUpdate(a, KEY, d);
    expect(calls[0]).toMatchObject({ reportId: 'r1', key: KEY, body: { kind: 'still_missing', capturedAt: '2026-12-17T10:00:00.000Z', photoPaths: [] } });
  });
});
