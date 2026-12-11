import { describe, expect, it } from 'vitest';
import {
  dayTotals,
  indriveFee,
  isBlank,
  lineProblems,
  lineToInput,
  looksLogged,
  money,
  newLine,
  timeLabel,
  type TripLine,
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

  it('works out the InDrive fee', () => {
    expect(indriveFee({ fare: '1200', kept: '1080' })).toEqual({ fee: 120, pct: 10, fromBonus: false });
    expect(indriveFee({ fare: '850', kept: '900' })).toBeNull();
  });

  it('adds up a day like the Stitch sample', () => {
    expect(dayTotals(day, 'InDrive', 'Cash')).toEqual({ trips: 5, cancelled: 1, fares: 5200, cancelFees: 0, fees: 520, bonusFees: 0, kept: 4680, cash: 5200 });
  });

  // InDrive's trip screen shows fee J$0.00 when the bonus balance paid it, but still prints the %.
  it('works out a bonus-paid fee from the % InDrive shows', () => {
    expect(indriveFee({ fare: '2410', kept: '', feeFrom: 'bonus', bonusPct: '12.19' })).toEqual({ fee: 293.78, pct: 12.19, fromBonus: true });
    expect(indriveFee({ fare: '2410', kept: '', feeFrom: 'bonus', bonusPct: '' })).toBeNull();
    expect(indriveFee({ fare: '2410', kept: '', feeFrom: 'bonus', bonusPct: '120' })).toBeNull();
  });

  it('asks for the % on a bonus-paid line, not what InDrive kept', () => {
    expect(lineProblems(line({ fare: '2410', feeFrom: 'bonus' }), 'InDrive').kept).toBe('Type the fee % InDrive shows');
    expect(lineProblems(line({ fare: '2410', feeFrom: 'bonus', bonusPct: '12.19' }), 'InDrive')).toEqual({});
  });

  it('adds a bonus-paid trip to fees and lets the driver keep the whole fare', () => {
    const t = dayTotals([day[0], line({ fare: '2410', feeFrom: 'bonus', bonusPct: '12.19' })], 'InDrive', 'Cash');
    expect(t).toEqual({ trips: 2, cancelled: 0, fares: 3610, cancelFees: 0, fees: 413.78, bonusFees: 293.78, kept: 3490, cash: 3610 });
  });

  it('saves a bonus-paid trip with the fee from the bonus, not the InDrive balance', () => {
    const ctx = { day: '2026-11-29', platform: 'InDrive' as const, payment: 'Cash' as const, vehicleId: 'v1' };
    const t = createManualTrip(lineToInput(line({ fare: '2410', feeFrom: 'bonus', bonusPct: '12.19' }), ctx), 'd1', 'X');
    expect(t).toMatchObject({
      amount: 2410,
      cashCollected: 2410,
      netPayout: 0,
      indriveNetIncome: 2410,
      indriveServiceFee: 293.78,
      indriveServiceFeePercent: 12.19,
      indriveBalanceDeduction: 0,
      indriveFeePaidFrom: 'bonus',
    });
    const normal = createManualTrip(lineToInput(day[0], ctx), 'd1', 'X');
    expect(normal).toMatchObject({ indriveBalanceDeduction: 120 });
    expect((normal as { indriveFeePaidFrom?: string }).indriveFeePaidFrom).toBeUndefined();
  });

  it('writes the problems next to the boxes', () => {
    expect(lineProblems(line({ fare: '850', kept: '900' }), 'InDrive').kept).toBe('More than the fare (J$850)');
    expect(lineProblems(line({ fare: '600', kept: '' }), 'InDrive').kept).toBe('Type what InDrive kept');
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
