import { describe, expect, it } from 'vitest';
import { kindOf, renewalStates, yearLater, type Renewal } from './RenewalsTab';

const r = (id: string, name: string, category: string, from: string, to: string, car = '5179KZ'): Renewal =>
  ({ id, name, category, startDate: from, endDate: to, coverFrom: from, coverTo: to, vehicleIds: [car], amount: 1, status: 'active' }) as unknown as Renewal;

describe('Renewals', () => {
  it('expires the day before the same date a year later', () => {
    expect(yearLater('2026-10-15')).toBe('2027-10-14');
    expect(yearLater('2024-02-29')).toBe('2025-02-28');
  });

  it('knows what each bill is', () => {
    expect(kindOf({ category: 'Insurance', name: 'Rideshare' } as Renewal)).toBe('insurance');
    expect(kindOf({ category: 'Permits', name: 'Fitness' } as Renewal)).toBe('fitness');
    expect(kindOf({ category: 'Permits', name: 'Registration' } as Renewal)).toBe('registration');
    expect(kindOf({ category: 'Permits', name: 'Island Traffic cert', permitType: 'fitness' } as Renewal)).toBe('fitness');
    expect(kindOf({ category: 'Permits', name: 'Fitness wrong', permitType: 'registration' } as Renewal)).toBe('registration');
    expect(kindOf({ category: 'Security', name: 'Vehicle GPS' } as Renewal)).toBe('gps');
    expect(kindOf({ category: 'ValuationReport', name: 'Valuation' } as Renewal)).toBe('valuation');
  });

  it('only the latest per car and kind counts; it warns 30 days before and after expiry', () => {
    const items = [
      r('old', 'Insurance', 'Insurance', '2025-10-15', '2026-10-14'),
      r('new', 'Insurance', 'Insurance', '2026-10-15', '2027-10-14'),
      r('reg', 'Registration', 'Permits', '2025-10-17', '2026-09-30'),
      r('fit', 'Fitness', 'Permits', '2025-12-20', '2026-12-31'),
      r('other-car', 'Insurance', 'Insurance', '2026-01-01', '2026-12-31', 'ABC'),
    ];
    const s = renewalStates(items, '2026-12-12');
    expect(s.get('old')).toMatchObject({ label: 'Renewed', latest: false });
    expect(s.get('new')).toMatchObject({ tone: 'green', latest: true });
    expect(s.get('reg')).toMatchObject({ tone: 'red', label: 'Expired' });
    expect(s.get('fit')).toMatchObject({ tone: 'amber', label: 'Expires in 19 days' });
    expect(s.get('other-car')).toMatchObject({ tone: 'amber', latest: true });
  });

  it('Not renewing moves the newest entry into history only', () => {
    const gps = { ...r('gps', 'Vehicle GPS', 'Security', '2025-10-15', '2026-10-14'), notRenewing: true } as Renewal;
    const s = renewalStates([gps, r('fit', 'Fitness', 'Permits', '2025-08-25', '2028-08-24')], '2026-12-12');
    expect(s.get('gps')).toMatchObject({ label: 'Not renewing', latest: false, last: true });
    expect(s.get('fit')).toMatchObject({ tone: 'green', latest: true, last: true });
    const renewed = r('gps2', 'Vehicle GPS', 'Security', '2027-01-01', '2027-12-31');
    expect(renewalStates([gps, renewed], '2026-12-12').get('gps')).toMatchObject({ label: 'Renewed', last: false });
  });
});
