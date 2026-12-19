import { describe, expect, it } from 'vitest';
import {
  dayTotals,
  indriveSplit,
  isBlank,
  lineProblems,
  lineToInput,
  looksLogged,
  money,
  newLine,
  timeLabel,
  type TripLine,
  withAutoFee,
  withAutoKm,
} from './logTripsModel';
import { createManualTrip } from '../../../utils/tripFactory';

function line(over: Partial<TripLine>): TripLine {
  return { ...newLine('07:15'), ...over };
}

const day = [
  line({ time: '07:15', fare: '1,200', kept: '1080', km: '8.5' }),
  line({ time: '08:40', fare: '850', kept: '765', km: '5.2' }),
  line({ time: '11:05', kind: 'courier', fare: '600', kept: '540', km: '3.9' }),
  line({ time: '13:30', fare: '1500', kept: '1350', km: '11' }),
  line({ time: '16:10', kind: 'cancelled', cancelledBy: 'rider' }),
  line({ time: '18:45', fare: '1050', kept: '945', km: '7.4' }),
];

describe('log trips grid', () => {
  it('reads money typed in different ways', () => {
    expect(money('J$1,200')).toBe(1200);
    expect(money('')).toBeNaN();
  });

  it('works out the InDrive fee from Fare and My income', () => {
    expect(indriveSplit({ fare: '1200', kept: '1080', feePct: '' })).toEqual({ fee: 120, pct: 10, fromBalance: 120, fromBonus: 0 });
    expect(indriveSplit({ fare: '850', kept: '900', feePct: '' })).toBeNull();
  });

  it('adds up a day like the Stitch sample', () => {
    expect(dayTotals(day, 'InDrive', 'Cash')).toEqual({ trips: 5, cancelled: 1, fares: 5200, cancelFees: 0, fees: 520, bonusFees: 0, kept: 4680, cash: 5200 });
  });

  // InDrive takes its fee from the bonus first, then the InDrive balance ("I paid" on the trip screen).
  it('splits the fee between the bonus and the InDrive balance', () => {
    // The 29 Nov trip: fare 2,500, 12.19%, My income 2,399.01 (I paid 100.99).
    expect(indriveSplit({ fare: '2500', kept: '2399.01', feePct: '12.19' })).toEqual({ fee: 304.75, pct: 12.19, fromBalance: 100.99, fromBonus: 203.76 });
    expect(indriveSplit({ fare: '2410', kept: '2410', feePct: '12.19' })).toEqual({ fee: 293.78, pct: 12.19, fromBalance: 0, fromBonus: 293.78 });
    expect(indriveSplit({ fare: '2410', kept: '2116.22', feePct: '12.19' })).toEqual({ fee: 293.78, pct: 12.19, fromBalance: 293.78, fromBonus: 0 });
    expect(indriveSplit({ fare: '2410', kept: '2410', feePct: '' })).toBeNull();
    expect(indriveSplit({ fare: '2500', kept: '2000', feePct: '12.19' })).toBeNull();
  });

  it('asks for the % when the driver kept the whole fare, and catches an income too low', () => {
    expect(lineProblems(line({ fare: '2410', kept: '2410' }), 'InDrive').feePct).toBe('Type the fee % InDrive shows');
    expect(lineProblems(line({ fare: '2410', kept: '2410', feePct: '12.19' }), 'InDrive')).toEqual({});
    expect(lineProblems(line({ fare: '2500', kept: '2000', feePct: '12.19' }), 'InDrive').kept).toMatch(/Too low/);
    expect(lineProblems(line({ fare: '2500', kept: '2399.01', feePct: '12.19' }), 'InDrive')).toEqual({});
  });

  it('adds the bonus part to fees and the typed income to kept', () => {
    const t = dayTotals([day[0], line({ fare: '2500', kept: '2399.01', feePct: '12.19' })], 'InDrive', 'Cash');
    expect(t).toEqual({ trips: 2, cancelled: 0, fares: 3700, cancelFees: 0, fees: 424.75, bonusFees: 203.76, kept: 3479.01, cash: 3700 });
  });

  it('saves a whole-bonus trip as Paid by bonus and a split trip with its bonus part', () => {
    const ctx = { day: '2026-11-29', platform: 'InDrive' as const, payment: 'Cash' as const, vehicleId: 'v1' };
    const all = createManualTrip(lineToInput(line({ fare: '2410', kept: '2410', feePct: '12.19' }), ctx), 'd1', 'X');
    expect(all).toMatchObject({ amount: 2410, indriveNetIncome: 2410, indriveServiceFee: 293.78, indriveBalanceDeduction: 0, indriveFeePaidFrom: 'bonus' });
    const split = createManualTrip(lineToInput(line({ fare: '2500', kept: '2399.01', feePct: '12.19' }), ctx), 'd1', 'X');
    expect(split).toMatchObject({ amount: 2500, cashCollected: 2500, indriveNetIncome: 2399.01, indriveServiceFee: 304.75, indriveBonusFee: 203.76, indriveBalanceDeduction: 100.99 });
    expect((split as { indriveFeePaidFrom?: string }).indriveFeePaidFrom).toBeUndefined();
    const normal = createManualTrip(lineToInput(day[0], ctx), 'd1', 'X');
    expect(normal).toMatchObject({ indriveBalanceDeduction: 120 });
    expect((normal as { indriveBonusFee?: number }).indriveBonusFee).toBeUndefined();
  });

  it('writes the problems next to the boxes', () => {
    expect(lineProblems(line({ fare: '850', kept: '900' }), 'InDrive').kept).toBe('More than the fare (J$850.00)');
    expect(lineProblems(line({ fare: '600', kept: '' }), 'InDrive').kept).toBe('Type My income from the InDrive app');
    expect(lineProblems(line({ fare: '600' }), 'Roam')).toEqual({});
    expect(lineProblems(line({ kind: 'cancelled' }), 'InDrive').cancelledBy).toBe('Pick who cancelled');
  });

  it('skips untouched lines', () => {
    expect(isBlank(newLine('09:00'))).toBe(true);
    expect(isBlank(line({ fare: '1' }))).toBe(false);
  });

  it('flags a trip that looks already logged', () => {
    expect(looksLogged(line({ time: '13:30', fare: '1500' }), [{ time: '13:30', amount: 1500 }])).toBe(true);
    expect(looksLogged(line({ time: '13:30', fare: '1400' }), [{ time: '13:30', amount: 1500 }])).toBe(false);
  });

  it('turns lines into the same trips the old form made', () => {
    const ctx = { day: '2026-12-09', platform: 'InDrive' as const, payment: 'Cash' as const, vehicleId: 'v1' };
    const ride = createManualTrip(lineToInput(day[0], ctx), 'd1', 'Marlon Reid');
    expect(ride).toMatchObject({ amount: 1200, cashCollected: 1200, indriveNetIncome: 1080, indriveServiceFee: 120, status: 'Completed', vehicleId: 'v1', serviceCategory: 'ride' });
    const courier = createManualTrip(lineToInput(day[2], ctx), 'd1', 'Marlon Reid');
    expect(courier.serviceCategory).toBe('courier');
    const cancelled = createManualTrip(lineToInput(day[4], ctx), 'd1', 'Marlon Reid');
    expect(cancelled).toMatchObject({ status: 'Cancelled', cancelledBy: 'rider', cashCollected: 0, amount: 0 });
    const roam = createManualTrip(lineToInput(line({ fare: '1500' }), { ...ctx, platform: 'Roam' }), 'd1', 'X');
    expect(roam).toMatchObject({ platform: 'Roam', amount: 1500, cashCollected: 1500 });
    expect((roam as { indriveNetIncome?: number }).indriveNetIncome).toBeUndefined();
  });

  it('keeps the lost fare on a cancelled trip when typed', () => {
    const ctx = { day: '2026-12-09', platform: 'InDrive' as const, payment: 'Cash' as const, vehicleId: 'v1' };
    const t = createManualTrip(lineToInput(line({ kind: 'cancelled', cancelledBy: 'rider', fare: '1200', cancelFee: '200' }), ctx), 'd1', 'X');
    expect(t).toMatchObject({ status: 'Cancelled', amount: 1200, cancellationFee: 200, estimatedLoss: 1000, cashCollected: 200 });
  });

  it('shows times like the phone does', () => {
    expect(timeLabel('07:15')).toBe('7:15 AM');
    expect(timeLabel('18:45')).toBe('6:45 PM');
    expect(timeLabel('00:05')).toBe('12:05 AM');
  });
});

describe('withAutoKm', () => {
  it('fills Km from picked pickup and dropoff', () => {
    const line = { ...newLine('08:00'), pickupCoords: { lat: 18.0, lon: -76.8 }, dropoffCoords: { lat: 18.1, lon: -76.8 } };
    expect(withAutoKm(line).km).toBe('14.5'); // same road allowance as "One trip with route"
  });
  it('waits until both addresses are picked', () => {
    const line = { ...newLine('08:00'), pickupCoords: { lat: 18.0, lon: -76.8 } };
    expect(withAutoKm(line).km).toBe('');
  });
  it('never overwrites km the person typed', () => {
    const line = { ...newLine('08:00'), km: '7', kmTyped: true, pickupCoords: { lat: 18.0, lon: -76.8 }, dropoffCoords: { lat: 18.1, lon: -76.8 } };
    expect(withAutoKm(line).km).toBe('7');
  });
});

describe('dropoff time and cancel fees', () => {
  it('flags a dropoff before pickup', () => {
    expect(lineProblems(line({ time: '08:02', endTime: '07:58', fare: '2410', kept: '2116' }), 'InDrive').endTime).toBe('Dropoff is before pickup');
  });
  it('keeps a trip that runs past midnight', () => {
    expect(lineProblems(line({ time: '23:50', endTime: '00:20', fare: '2410', kept: '2116' }), 'InDrive').endTime).toBeUndefined();
  });
  it('adds up cancel fees on their own', () => {
    const t = dayTotals([line({ kind: 'cancelled', cancelledBy: 'rider', cancelFee: '300' }), line({ fare: '1000', kept: '880' })], 'InDrive', 'Cash');
    expect(t.cancelFees).toBe(300);
    expect(t.fares).toBe(1000);
    expect(t.cash).toBe(1300);
  });
});

describe('Fee % and My income fill each other', () => {
  it('fills My income from Fee %', () => {
    const l = withAutoFee(line({ fare: '2500', feePct: '12.19' }));
    expect(l).toMatchObject({ kept: '2195.25', keptAuto: true });
  });
  it('fills Fee % from My income when no % is there', () => {
    const l = withAutoFee(line({ fare: '2500', kept: '2399.01' }));
    expect(l).toMatchObject({ feePct: '4.04', feePctAuto: true });
  });
  it('keeps both when both were typed, so the bonus part shows', () => {
    const l = withAutoFee(line({ fare: '2500', feePct: '12.19', kept: '2399.01' }));
    expect(l).toMatchObject({ feePct: '12.19', kept: '2399.01', feePctAuto: false, keptAuto: false });
  });
  it('typing over a worked-out income keeps the % and gives the split', () => {
    const auto = withAutoFee(line({ fare: '2500', feePct: '12.19' }));
    const typed = withAutoFee({ ...auto, kept: '2399.01', keptAuto: false });
    expect(typed.feePct).toBe('12.19');
    expect(indriveSplit(typed)).toMatchObject({ fromBalance: 100.99, fromBonus: 203.76 });
  });
  it('updates a worked-out box when the fare changes, and empties it when its source is emptied', () => {
    const auto = withAutoFee(line({ fare: '2500', feePct: '10' }));
    expect(withAutoFee({ ...auto, fare: '1000' }).kept).toBe('900.00');
    expect(withAutoFee({ ...auto, feePct: '' })).toMatchObject({ kept: '', keptAuto: false });
  });
});

describe('worked-out fee % on big fares', () => {
  it('does not call My income too low because the worked-out % was rounded', () => {
    const l = withAutoFee(line({ fare: '60000', kept: '57575' }));
    expect(l.feePctAuto).toBe(true);
    expect(lineProblems(l, 'InDrive').kept).toBeUndefined();
  });
});
