import { describe, expect, it } from 'vitest';
import {
  buildTollBaseKey,
  buildTopupBaseKey,
  createTagKeyCounter,
  nextTollSourceRef,
  nextTopupSourceRef,
} from './tollKeys.ts';

describe('shared tag key helpers (Finding F-03)', () => {
  it('builds the CSV-compatible toll base key', () => {
    expect(buildTollBaseKey({
      tag: '001234',
      plaza: ' Main   Toll Plaza ',
      lane: '1',
      occurredAt: '2026-12-14T08:15:00-05:00',
      amountMinor: 39000,
    }).baseKey).toBe('tag:1234|Main Toll Plaza|1|2026-12-14T08:15|39000');
  });

  it('numbers genuine repeats in one import pass', () => {
    const counter = createTagKeyCounter();
    const row = {
      tag: 'DEMO101',
      plaza: 'Sample Plaza One',
      lane: '1',
      occurredAt: '2026-12-14T08:15:00-05:00',
      amountMinor: 39000,
    };
    expect(nextTollSourceRef(counter, row).sourceRef).toBe(
      'tag:DEMO101|Sample Plaza One|1|2026-12-14T08:15|39000#1',
    );
    expect(nextTollSourceRef(counter, row).sourceRef).toBe(
      'tag:DEMO101|Sample Plaza One|1|2026-12-14T08:15|39000#2',
    );
  });

  it('uses a separate top-up key and does not infer kind from the sign', () => {
    const counter = createTagKeyCounter();
    expect(buildTopupBaseKey({
      tag: 'DEMO101',
      occurredAt: '2026-12-14T10:00:00-05:00',
      amountMinor: 50000,
    }).baseKey).toBe('tagtopup:DEMO101|2026-12-14T10:00|50000');
    expect(nextTopupSourceRef(counter, {
      tag: 'DEMO101', occurredAt: '2026-12-14T10:00:00-05:00', amountMinor: 50000,
    }).sourceRef).toBe('tagtopup:DEMO101|2026-12-14T10:00|50000#1');
    expect(counter.toll.size).toBe(0);
    expect(counter.topup.size).toBe(1);
  });
});
