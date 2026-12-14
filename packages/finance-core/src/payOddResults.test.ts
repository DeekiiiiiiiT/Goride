import { describe, expect, it } from 'vitest';
import { payOddResults, type OddPayWeek } from './payOddResults.ts';

const row = (weekKey: string, over: Partial<OddPayWeek> = {}): OddPayWeek => ({
  driverId: 'd1',
  weekKey,
  driverShare: 30000,
  driverSharePercent: 30,
  tripCount: 50,
  settlementAmount: 20000,
  cashCollected: 40000,
  earningsGross: 100000,
  ...over,
});
const past = [row('2026-11-09'), row('2026-11-16'), row('2026-11-23'), row('2026-11-30')];

describe('payOddResults (PAY-06)', () => {
  it('a normal week has nothing to say', () => {
    expect(payOddResults([row('2026-12-07')], past)).toEqual([]);
  });

  it('flags pay far from the usual', () => {
    const r = payOddResults([row('2026-12-07', { driverShare: 60000 })], past);
    expect(r).toMatchObject([{ kind: 'unusual_pay' }]);
    expect(r[0].message).toMatch(/much higher/);
  });

  it('a small change is not flagged, even if the % is big', () => {
    const small = past.map((p) => ({ ...p, driverShare: 4000 }));
    expect(payOddResults([row('2026-12-07', { driverShare: 9000 })], small)).toEqual([]);
  });

  it('flags no trips with money owed', () => {
    const r = payOddResults([row('2026-12-07', { tripCount: 0, driverShare: 0, settlementAmount: 5000 })], past);
    expect(r.map((x) => x.kind)).toContain('no_trips_money_owed');
  });

  it('says the driver owes when the settlement is negative', () => {
    const owes = payOddResults([row('2026-12-07', { tripCount: 0, driverShare: 0, settlementAmount: -5000 })], past);
    expect(owes.find((x) => x.kind === 'no_trips_money_owed')?.message).toMatch(/owed by the driver/);
    const owed = payOddResults([row('2026-12-07', { tripCount: 0, driverShare: 0, settlementAmount: 5000 })], past);
    expect(owed.find((x) => x.kind === 'no_trips_money_owed')?.message).toMatch(/owed to the driver/);
  });

  it('flags a share % change and cash above fares', () => {
    const r = payOddResults([row('2026-12-07', { driverSharePercent: 35, cashCollected: 120000 })], past);
    expect(r.map((x) => x.kind).sort()).toEqual(['cash_above_fares', 'share_changed']);
  });
});
