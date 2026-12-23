import { describe, expect, it } from 'vitest';
import {
  buildFuelPhotoQueueAction,
  canLeaveOdometerStep,
  canSave,
  currentStep,
  fuelSteps,
  fillChipForServerFill,
  newFuelPhotoDraft,
  pricePerLitre,
  fillLocation,
  stationInside,
  type FuelPhotoDraft,
} from './fuelPhotoFill';

// Made-up ids; numbers from a real 5179KZ cash fill (J$4,000.00 · 18.70 L · 200,412 km).
const CAPTURE = '0b8f6d2a-3c41-4e7a-9a11-5d2c7e9f0a01';
const AT = new Date(2026, 10, 25, 7, 3, 40).getTime(); // 25 Nov 2026, 7:03:40 local
const ctx = { driverId: 'zz-driver-1', driverName: 'Test Driver', vehicleId: '5179KZ', vehiclePlate: '5179KZ' };

function draft(extra: Partial<FuelPhotoDraft> = {}): FuelPhotoDraft {
  return { ...newFuelPhotoDraft(CAPTURE, AT), hasOdometerPhoto: true, grade: 'Gasoline_87', ...extra };
}

describe('one screen for each step', () => {
  it('odometer, payment, pump, grade; a Gas Card fill has no pump screen', () => {
    expect(fuelSteps()).toEqual(['odometer', 'pay', 'pump', 'grade']);
    expect(fuelSteps('rideshare_cash')).toEqual(['odometer', 'pay', 'pump', 'grade']);
    expect(fuelSteps('gas_card')).toEqual(['odometer', 'pay', 'grade']);
  });

  it('a draft opens on its own step, also one left by an older app version', () => {
    expect(currentStep(draft({ step: 'pump', payment: 'rideshare_cash' }))).toBe('pump');
    expect(currentStep({ step: 'gascard', payment: 'gas_card' })).toBe('grade');
    expect(currentStep({ step: 'something-old' })).toBe('pay');
  });
});

describe('Gas Card + Cash in the new flow', () => {
  it('saves with the pump photo alone; the numbers never block Save (P0.5)', () => {
    expect(canSave(draft({ payment: 'gas_card_and_cash' }))).toBe(false);
    expect(canSave(draft({ payment: 'gas_card_and_cash', hasPumpPhoto: true }))).toBe(true);
    expect(canSave(draft({ payment: 'gas_card_and_cash', hasPumpPhoto: true, total: 6000, liters: 28.05, totalSource: 'photo' }))).toBe(true);
  });

  it('with no reading (or half of one) the split goes as "read it from the photo": total and litres 0', () => {
    for (const extra of [{}, { total: 6000, totalSource: 'photo' as const }, { total: 6000, liters: 28.05, totalSource: 'typed' as const }]) {
      const p = buildFuelPhotoQueueAction(draft({ payment: 'gas_card_and_cash', hasPumpPhoto: true, ...extra }), ctx).payload as any;
      expect(p.cashTransaction.metadata.splitPumpTotal).toBe(0);
      expect(p.cashTransaction.metadata.fuelVolume).toBe(0);
      expect(p.cardFuelEntry.metadata.splitPumpTotal).toBe(0);
      expect(p.cashTransaction.metadata.captureId).toBe(CAPTURE);
      expect(p.receiptBlobKey).toBe(`fuel-photo-pump-${CAPTURE}`);
    }
  });

  it('builds one split item: cash half J$0 waiting for the statement, card half anchored', () => {
    const action = buildFuelPhotoQueueAction(
      draft({ payment: 'gas_card_and_cash', hasPumpPhoto: true, total: 6000, liters: 28.05, totalSource: 'photo', splitCardEntryId: 'card-half-1' }),
      ctx,
    );
    expect(action.type).toBe('SUBMIT_SPLIT_FUEL_FILL');
    const p = action.payload as any;
    expect(p.fillGroupId).toBe(CAPTURE);
    expect(p.cashTransaction.amount).toBe(0);
    expect(p.cashTransaction.metadata).toMatchObject({ splitRole: 'cash', splitPumpTotal: 6000, awaitingCashStatement: true, fuelVolume: 28.05, captureId: CAPTURE });
    expect(p.cardFuelEntry).toMatchObject({ id: 'card-half-1', paymentSource: 'Gas_Card', entryMode: 'Anchor' });
    expect(p.cardFuelEntry.metadata).toMatchObject({ splitRole: 'card', fillGroupId: CAPTURE });
    expect(p.receiptBlobKey).toBe(`fuel-photo-pump-${CAPTURE}`);
  });
});

describe('Where the fill was: GPS only, never the driver', () => {
  const dist = (aLat: number, aLng: number, bLat: number, bLng: number) => Math.hypot(aLat - bLat, aLng - bLng) * 111_000;
  const spot = (lat: number, x = {}) => ({ lat, lng: -77, accuracy: 8, fixAt: '2026-11-25T12:03:41.000Z', photoAt: '2026-11-25T12:03:44.000Z', readings: 4, agree: 3, ...x });
  const stations = [
    { id: 'blaize', name: 'Blaize Old Harbour Road', location: { lat: 18.0009, lng: -77 } },
    { id: 'new', name: 'Not verified', status: 'learnt', location: { lat: 18.0001, lng: -77 } },
  ];
  const cash = (extra: Partial<FuelPhotoDraft>) => draft({ payment: 'rideshare_cash', hasPumpPhoto: true, ...extra });

  it('uses the spot of the pump photo, with the proof beside it', () => {
    const loc = fillLocation(cash({ spots: { odometer: spot(18), pump: spot(18.0009, { fixAt: '2026-11-25T12:03:42.000Z' }) } }))!;
    expect(loc).toMatchObject({ lat: 18.0009, accuracy: 8, ageS: 2, evidence: { v: 1, wanted: 'pump' } });
    expect(loc.evidence?.odometer?.lat).toBe(18);
  });

  it('a Gas Card fill uses the odometer photo, never a left-over pump photo', () => {
    const loc = fillLocation(draft({ payment: 'gas_card', spots: { odometer: spot(18), pump: spot(18.5) } }))!;
    expect(loc.lat).toBe(18);
    expect(loc.evidence).toEqual({ v: 1, wanted: 'odometer', odometer: spot(18) });
  });

  it('no reading at the pump: the odometer spot is sent, marked as not from the pump', () => {
    const loc = fillLocation(cash({ spots: { odometer: spot(18) } }))!;
    expect(loc.lat).toBe(18);
    expect(loc.evidence?.pump).toBeUndefined();
    expect(stationInside(loc, stations, dist)).toBeNull();
  });

  it('names a verified station only when inside it and the location is trusted', () => {
    const at = (lat: number, x = {}) => fillLocation(cash({ spots: { odometer: spot(lat), pump: spot(lat, x) } }));
    expect(stationInside(at(18.0009), stations, dist)).toEqual({ id: 'blaize', name: 'Blaize Old Harbour Road' });
    expect(stationInside(at(18.0001), stations, dist)).toBeNull();
    expect(stationInside(at(18.0009, { moving: true }), stations, dist)).toBeNull();
    expect(stationInside(undefined, stations, dist)).toBeNull();
  });

  it('the station goes on the fill as the one GPS was inside', () => {
    const tx = (buildFuelPhotoQueueAction(cash({}), ctx, { id: 'blaize', name: 'Blaize' }).payload as any).transaction;
    expect(tx.metadata.driverClaim).toMatchObject({ stationId: 'blaize', leftStation: false });
    expect((buildFuelPhotoQueueAction(cash({}), ctx).payload as any).transaction.metadata.driverClaim).toBeUndefined();
  });
});

describe('Fuel grade', () => {
  it('is needed to save and goes on every kind of fill', () => {
    expect(canSave(draft({ payment: 'gas_card', grade: undefined }))).toBe(false);
    const p = (payment: FuelPhotoDraft['payment']) => buildFuelPhotoQueueAction(draft({ payment, hasPumpPhoto: true }), ctx).payload as any;
    for (const fill of [p('rideshare_cash').transaction, p('gas_card').fuelEntry, p('gas_card_and_cash').cashTransaction, p('gas_card_and_cash').cardFuelEntry]) {
      expect(fill.metadata).toMatchObject({ fuelType: 'Gasoline_87', fuelGradeFrom: 'driver' });
    }
    expect(p('gas_card').fuelEntry.fuelType).toBe('Gasoline_87');
    expect(p('gas_card_and_cash').cardFuelEntry.fuelType).toBe('Gasoline_87');
  });
});

describe('list chips', () => {
  it('server photo-read state → chip; old fills get none', () => {
    expect(fillChipForServerFill('waiting')).toBe('sent');
    expect(fillChipForServerFill('read')).toBe('read');
    expect(fillChipForServerFill('needs_look')).toBe('needs_look');
    expect(fillChipForServerFill(undefined)).toBeNull();
  });
});

describe('steps', () => {
  it('Next on the odometer needs only the photo', () => {
    expect(canLeaveOdometerStep(newFuelPhotoDraft(CAPTURE, AT))).toBe(false);
    expect(canLeaveOdometerStep(draft())).toBe(true);
  });

  it('Cash needs the pump photo; Gas Card saves straight away', () => {
    expect(canSave(draft({ payment: 'rideshare_cash' }))).toBe(false);
    expect(canSave(draft({ payment: 'rideshare_cash', hasPumpPhoto: true }))).toBe(true);
    expect(canSave(draft({ payment: 'gas_card' }))).toBe(true);
    expect(canSave(draft())).toBe(false);
  });

  it('price per litre only with both numbers', () => {
    expect(pricePerLitre(4000, 18.7)).toBe(213.9);
    expect(pricePerLitre(4000, undefined)).toBeUndefined();
  });
});

describe('Save → one waiting item (FO-05)', () => {
  it('cash fill with no numbers: no amount, photos attached, server reads them', () => {
    const action = buildFuelPhotoQueueAction(draft({ payment: 'rideshare_cash', hasPumpPhoto: true }), ctx);
    expect(action.type).toBe('SUBMIT_FUEL_EXPENSE');
    const p = action.payload as any;
    expect(p.transaction.id).toBe(CAPTURE);
    expect('amount' in p.transaction).toBe(false);
    expect(p.transaction.metadata.captureId).toBe(CAPTURE);
    expect(p.transaction.date).toBe('2026-11-25');
    expect(p.transaction.time).toBe('07:03:40');
    expect(p.odometerBlobKey).toBe(`fuel-photo-odo-${CAPTURE}`);
    expect(p.receiptBlobKey).toBe(`fuel-photo-pump-${CAPTURE}`);
  });

  it('cash fill with numbers: negative J$ amount, litres and price', () => {
    const action = buildFuelPhotoQueueAction(
      draft({ payment: 'rideshare_cash', hasPumpPhoto: true, total: 4000, liters: 18.7, totalSource: 'photo', odometerKm: 200412, odometerSource: 'photo' }),
      ctx,
    );
    const tx = (action.payload as any).transaction;
    expect(tx.amount).toBe(-4000);
    expect(tx.odometer).toBe(200412);
    expect(tx.metadata.fuelVolume).toBe(18.7);
    expect(tx.metadata.pricePerLiter).toBe(213.9);
    expect(tx.metadata.odometerMethod).toBe('ai_verified');
    expect(tx.metadata.needsLogReview).toBeUndefined();
  });

  it('typed numbers (an older draft) are never sent: the server reads the photos', () => {
    const tx = (buildFuelPhotoQueueAction(
      draft({ payment: 'rideshare_cash', hasPumpPhoto: true, odometerKm: 200412, odometerSource: 'typed', total: 300, liters: 14.293, totalSource: 'typed' }),
      ctx,
    ).payload as any).transaction;
    expect(tx.odometer).toBeUndefined();
    expect(tx.metadata.odometerMethod).toBeUndefined();
    expect(tx.metadata.fuelVolume).toBeUndefined();
    expect(Math.abs(Number(tx.amount) || 0)).not.toBe(300);
  });

  it('Gas Card without a known card: sent without one, the server attaches it (FO-12)', () => {
    const action = buildFuelPhotoQueueAction(draft({ payment: 'gas_card', odometerKm: 200412 }), ctx);
    expect(action.type).toBe('SUBMIT_GAS_CARD_ANCHOR');
    const e = (action.payload as any).fuelEntry;
    expect('cardId' in e).toBe(false);
    expect(e.paymentSource).toBe('Gas_Card');
    expect(e.metadata.captureId).toBe(CAPTURE);
    expect(buildFuelPhotoQueueAction(draft({ payment: 'gas_card' }), { ...ctx, cardId: 'card-1' }).payload).toMatchObject({ fuelEntry: { cardId: 'card-1' } });
  });

  it('a draft from an older app version: its one location, aged against the screen opening', () => {
    const fixAt = new Date(AT - 35_000).toISOString();
    const tx = (buildFuelPhotoQueueAction(
      draft({ payment: 'rideshare_cash', hasPumpPhoto: true, spots: undefined, location: { lat: 18, lng: -77, accuracy: 8, timestamp: fixAt, fixAt, ageS: 0 } }),
      ctx,
    ).payload as any).transaction;
    expect(tx.metadata.locationMetadata.ageS).toBe(35);
  });

  it('no location: says why, never blocks', () => {
    const tx = (buildFuelPhotoQueueAction(draft({ payment: 'rideshare_cash', hasPumpPhoto: true, locationMissingReason: 'Location off' }), ctx).payload as any).transaction;
    expect(tx.metadata.locationMetadata).toBeUndefined();
    expect(tx.metadata.locationMissingReason).toBe('Location off');
  });
});
