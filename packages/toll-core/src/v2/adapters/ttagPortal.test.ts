import { describe, expect, it } from 'vitest';
import { tagStatement } from './tagStatement.ts';
import { ttagPortalTolls, ttagPortalTopups } from './ttagPortal.ts';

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
});
