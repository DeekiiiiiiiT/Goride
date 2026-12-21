import { describe, expect, it } from 'vitest';
import { tagStatement } from './tagStatement.ts';
import { ttagPortalRebates, ttagPortalTolls, ttagPortalTopups } from './ttagPortal.ts';

const ctx = {
  tagToVehicle: { DEMO101: 'vehicle-a' },
  vehicleToDriver: { 'vehicle-a': 'driver-a' },
  plazaIdByName: { 'Sample Plaza One': 'plaza-one' },
};

describe('T-Tag reader uses the shared keys and explicit row kind', () => {
  it('a positive T-Tag passage is a toll, never a top-up', () => {
    const out = ttagPortalTolls([{
      tagNumber: 'DEMO101',
      plazaName: 'Sample Plaza One',
      laneId: '1',
      occurredAt: '2026-12-14T08:15:00-05:00',
      amountMinor: 39000,
    }], ctx);
    expect(out.topups).toEqual([]);
    expect(out.rows).toEqual([{
      source_ref: 'tag:DEMO101|Sample Plaza One|1|2026-12-14T08:15|39000#1',
      occurred_at: '2026-12-14T08:15:00-05:00',
      amount_minor: 39000,
      plaza_id: 'plaza-one',
      vehicle_id: 'vehicle-a',
      driver_id: 'driver-a',
      time_precision: 'minute',
    }]);
  });

  it('gives the same crossing key as the CSV reader for the same tap', () => {
    const csv = `Tag ID,Plaza Name,Plaza Lane ID,Date & Time,Amount
DEMO101,Sample Plaza One,1,14/12/2026 08:15 am,-390.00`;
    const csvRef = tagStatement(csv, ctx).rows[0].source_ref;
    const ttagRef = ttagPortalTolls([{
      tagNumber: 'DEMO101',
      plazaName: 'Sample Plaza One',
      laneId: '1',
      occurredAt: '2026-12-14T08:15:00-05:00',
      amountMinor: 39000,
    }], ctx).rows[0].source_ref;
    expect(ttagRef).toBe(csvRef);
  });

  it('keeps two identical taps in the same minute as #1 and #2', () => {
    const row = {
      tagNumber: 'DEMO101',
      plazaName: 'Sample Plaza One',
      laneId: '1',
      occurredAt: '2026-12-14T12:30:00-05:00',
      amountMinor: 39000,
    };
    const refs = ttagPortalTolls([row, row], ctx).rows.map((r) => r.source_ref);
    expect(refs).toEqual([
      'tag:DEMO101|Sample Plaza One|1|2026-12-14T12:30|39000#1',
      'tag:DEMO101|Sample Plaza One|1|2026-12-14T12:30|39000#2',
    ]);
  });

  it('reports an unknown plaza instead of guessing', () => {
    const out = ttagPortalTolls([{
      tagNumber: 'DEMO101',
      plazaName: 'Not A Listed Plaza',
      laneId: '1',
      occurredAt: '2026-12-14T08:15:00-05:00',
      amountMinor: 39000,
    }], ctx);
    expect(out.rows).toEqual([]);
    expect(out.problems).toEqual([{ row: 1, reason: 'Plaza not known: Not A Listed Plaza' }]);
  });

  it('gives a T-Tag top-up the same key as the CSV top-up', () => {
    const csv = `Tag ID,Plaza Name,Plaza Lane ID,Date & Time,Amount
DEMO101,,,14/12/2026 10:00 am,500.00`;
    const csvRef = tagStatement(csv, ctx).topups[0].source_ref;
    const out = ttagPortalTopups([{
      tagNumber: 'DEMO101',
      occurredAt: '2026-12-14T10:00:00-05:00',
      amountMinor: 50000,
    }], ctx);
    expect(out.topups[0].source_ref).toBe(csvRef);
    expect(out.topups[0].source_ref).toBe('tagtopup:DEMO101|2026-12-14T10:00|50000#1');
  });

  it('keys a pulled top-up by its T-Tag Transactions ID, like the top-up file import', () => {
    const out = ttagPortalTopups([{
      tagNumber: 'DEMO101',
      occurredAt: '2026-12-14T10:58:00-05:00',
      amountMinor: 500000,
      transactionId: 'B6A0FC79F7',
    }], ctx);
    expect(out.topups[0].source_ref).toBe('B6A0FC79F7');
  });

  it('reads a real-shaped fleet rebate (JMD 39.00 at Virtual plaza) with its own tagrebate key', () => {
    const out = ttagPortalRebates([{
      tagNumber: 'DEMO101',
      plazaName: 'Virtual plaza',
      occurredAt: '2026-12-18T13:45:00-05:00',
      amountMinor: 3900,
    }], ctx);
    expect(out.problems).toEqual([]);
    expect(out.rebates).toEqual([{
      source_ref: 'tagrebate:DEMO101|2026-12-18T13:45|3900#1',
      rebated_at: '2026-12-18T13:45:00-05:00',
      amount_minor: 3900,
      plaza_name: 'Virtual plaza',
    }]);
  });

  it('keeps two identical rebates in the same minute as #1 and #2, separate from top-ups', () => {
    const row = {
      tagNumber: 'DEMO101',
      plazaName: 'Virtual plaza',
      occurredAt: '2026-12-18T13:45:00-05:00',
      amountMinor: 3900,
    };
    const out = ttagPortalRebates([row, row], ctx);
    expect(out.rebates.map((r) => r.source_ref)).toEqual([
      'tagrebate:DEMO101|2026-12-18T13:45|3900#1',
      'tagrebate:DEMO101|2026-12-18T13:45|3900#2',
    ]);
    expect(out.rebates.every((r) => r.source_ref.startsWith('tagrebate:'))).toBe(true);
  });

  it('reports an unknown tag or a non-positive rebate instead of guessing', () => {
    expect(ttagPortalRebates([{
      tagNumber: 'UNKNOWN', plazaName: 'Virtual plaza',
      occurredAt: '2026-12-18T13:45:00-05:00', amountMinor: 3900,
    }], ctx).problems).toEqual([{ row: 1, reason: 'Vehicle not found for tag UNKNOWN' }]);
    expect(ttagPortalRebates([{
      tagNumber: 'DEMO101', plazaName: 'Virtual plaza',
      occurredAt: '2026-12-18T13:45:00-05:00', amountMinor: 0,
    }], ctx).problems.length).toBe(1);
  });
});
