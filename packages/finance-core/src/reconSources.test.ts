import { describe, expect, it } from 'vitest';
import {
  resolveSourceRequirements,
  weekDayKeys,
  computeSourceStatusFromCoverage,
  orgMainLine,
  resolveSourceLine,
  sourcesForLine,
  RECON_SOURCES,
  type OrgReconProfile,
} from './reconSources.ts';

describe('weekDayKeys', () => {
  it('returns Mon..Sun for a Monday anchor', () => {
    expect(weekDayKeys('2026-10-05')).toEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
      '2026-10-11',
    ]);
  });
});

describe('resolveSourceRequirements — self-serve JAA fuel', () => {
  it('requires fuel_card_self when hasSelfServeJaa', () => {
    const profile: OrgReconProfile = {
      serviceLines: ['rideshare'],
      hasUberDrivers: false,
      hasIndriveDrivers: false,
      hasTollTags: false,
      hasRoamFuelCards: false,
      hasSelfServeJaa: true,
      rushDeliveryEnabled: false,
    };
    const reqs = Object.fromEntries(
      resolveSourceRequirements(profile, '2026-10-05').map((r) => [r.sourceId, r.requirement]),
    );
    expect(reqs.fuel_card_self).toBe('required');
    expect(reqs.fuel_card_roam).toBe('not_applicable');
  });
});

describe('resolveSourceRequirements — rideshare org with Uber + tags', () => {
  const profile: OrgReconProfile = {
    serviceLines: ['rideshare'],
    hasUberDrivers: true,
    hasIndriveDrivers: false,
    hasTollTags: true,
    hasRoamFuelCards: true,
    hasSelfServeJaa: false,
    rushDeliveryEnabled: false,
  };

  it('marks platform-specific and org sources correctly', () => {
    const reqs = Object.fromEntries(
      resolveSourceRequirements(profile, '2026-10-05').map((r) => [r.sourceId, r.requirement]),
    );
    expect(reqs.uber_bundle).toBe('required');
    expect(reqs.indrive_trips).toBe('not_applicable');
    expect(reqs.roam_trips).toBe('optional');
    expect(reqs.toll_usage).toBe('required');
    expect(reqs.toll_topup).toBe('required');
    expect(reqs.fuel_card_roam).toBe('required');
    expect(reqs.fuel_card_self).toBe('not_applicable');
    expect(reqs.rush_deliveries).toBe('not_applicable');
    expect(reqs.cod_remittance).toBe('not_applicable');
  });
});

describe('computeSourceStatusFromCoverage', () => {
  it('treats partial required weeks as partial', () => {
    const cov = {
      '2026-10-05': 'covered',
      '2026-10-06': 'missing',
    };
    expect(computeSourceStatusFromCoverage(cov, 'required')).toBe('partial');
  });

  it('marks full Mon–Sun covered as received (statement-period / dual-read)', () => {
    const cov = Object.fromEntries(
      weekDayKeys('2026-10-12').map((d) => [d, 'covered']),
    );
    expect(computeSourceStatusFromCoverage(cov, 'required')).toBe('received');
  });

  it('keeps optional empty weeks as missing (landing mutes display)', () => {
    const cov = Object.fromEntries(
      weekDayKeys('2026-10-12').map((d) => [d, 'missing']),
    );
    expect(computeSourceStatusFromCoverage(cov, 'optional')).toBe('missing');
  });

  it('reads statement week coverage', () => {
    expect(computeSourceStatusFromCoverage({ week: 'covered' }, 'required')).toBe('received');
    expect(computeSourceStatusFromCoverage({ week: 'covered_over_attest' }, 'required')).toBe(
      'received',
    );
    expect(computeSourceStatusFromCoverage({ week: 'zero_attested' }, 'required')).toBe(
      'attested_none',
    );
    expect(computeSourceStatusFromCoverage({ week: 'missing' }, 'required')).toBe('missing');
  });

  it('treats covered_over_attest days as received', () => {
    const cov = Object.fromEntries(
      weekDayKeys('2026-11-09').map((d, i) => [d, i === 0 ? 'covered_over_attest' : 'covered']),
    );
    expect(computeSourceStatusFromCoverage(cov, 'required')).toBe('received');
  });
});

describe('orgMainLine and sourcesForLine', () => {
  const rideshareMain: OrgReconProfile = {
    serviceLines: ['rideshare', 'rush_delivery'],
    hasUberDrivers: true,
    hasIndriveDrivers: false,
    hasTollTags: true,
    hasRoamFuelCards: true,
    hasSelfServeJaa: false,
    rushDeliveryEnabled: true,
  };

  it('picks rideshare when both lines are active', () => {
    expect(orgMainLine(rideshareMain)).toBe('rideshare');
  });

  it('resolves main_line manifest entries from stored run line', () => {
    const toll = RECON_SOURCES.find((s) => s.id === 'toll_usage')!;
    expect(resolveSourceLine(toll, 'rideshare')).toBe('rideshare');
    expect(resolveSourceLine(toll, 'rush_delivery')).toBe('rush_delivery');
  });

  it('keeps tag sources on the main line desk only', () => {
    const rideshareDesk = sourcesForLine('rideshare', 'rideshare').map((s) => s.id);
    const deliveryDesk = sourcesForLine('rush_delivery', 'rideshare').map((s) => s.id);
    expect(rideshareDesk).toContain('toll_usage');
    expect(deliveryDesk).not.toContain('toll_usage');
  });
});

describe('computeSourceStatusFromCoverage noActivity', () => {
  it('marks a source nothing can be in as no activity', () => {
    expect(computeSourceStatusFromCoverage({ '2026-11-30': 'missing' }, 'required', { noActivity: true, waitingExternal: true })).toBe('attested_none');
  });
  it('waived still wins', () => {
    expect(computeSourceStatusFromCoverage({ '2026-11-30': 'missing' }, 'required', { waived: true, noActivity: true })).toBe('waived');
  });
});
