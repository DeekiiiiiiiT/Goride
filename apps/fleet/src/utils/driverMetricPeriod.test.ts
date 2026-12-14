import { describe, expect, it } from 'vitest';
import { isUploadDatedMetricPeriod } from './driverMetricPeriod';

describe('isUploadDatedMetricPeriod', () => {
  it('flags rows dated from the upload moment (start + 7 days − 1 ms)', () => {
    expect(
      isUploadDatedMetricPeriod({ periodStart: '2026-12-11T11:42:23.554Z', periodEnd: '2026-12-18T11:42:23.553Z' }),
    ).toBe(true);
  });
  it('keeps rows with real statement dates', () => {
    expect(
      isUploadDatedMetricPeriod({ periodStart: '2026-12-07T00:00:00.000Z', periodEnd: '2026-12-13T23:59:59.999Z' }),
    ).toBe(false);
    expect(
      isUploadDatedMetricPeriod({ periodStart: '2026-12-07T05:00:00.000Z', periodEnd: '2026-12-14T04:59:59.999Z' }),
    ).toBe(false);
  });
  it('ignores missing dates', () => {
    expect(isUploadDatedMetricPeriod({})).toBe(false);
  });
});
