/**
 * Auto-close eligibility matrix (NEW-9 + v1 snapshot gate) — no jsdom.
 */
import { describe, expect, it } from 'vitest';
import {
  autoCloseStatusBadge,
  evaluateAutoCloseEligibility,
  shouldAutoClosePeriod,
} from './fuelAutoClose';

describe('fuelAutoClose eligibility', () => {
  it('allows clean zero-spend weeks', () => {
    expect(
      evaluateAutoCloseEligibility({
        locked: false,
        actionableTotal: 0,
        netLeakage: 0,
        totalSpend: 0,
        hasSettlementSnapshots: false,
      }),
    ).toEqual({ eligible: true });
  });

  it('a week that cost a lot closes like any other', () => {
    expect(
      shouldAutoClosePeriod({
        locked: false,
        actionableTotal: 0,
        netLeakage: 0,
        leakageReviewed: true,
        totalSpend: 999_999,
        hasSettlementSnapshots: true,
      }),
    ).toBe(true);
  });

  it('v1 Program 4: money week without client snapshots can still be eligible', () => {
    expect(
      evaluateAutoCloseEligibility({
        locked: false,
        actionableTotal: 0,
        netLeakage: 0,
        leakageReviewed: true,
        totalSpend: 1_000,
        hasSettlementSnapshots: false,
      }),
    ).toEqual({ eligible: true });
  });

  it('allows money week when snapshots exist', () => {
    expect(
      evaluateAutoCloseEligibility({
        locked: false,
        actionableTotal: 0,
        netLeakage: 0,
        leakageReviewed: true,
        totalSpend: 10_000,
        hasSettlementSnapshots: true,
      }),
    ).toEqual({ eligible: true });
  });

  it('blocks open actionables and unreviewed leakage', () => {
    expect(
      evaluateAutoCloseEligibility({
        locked: false,
        actionableTotal: 2,
        netLeakage: 0,
        totalSpend: 0,
      }).reason,
    ).toBe('actionables');
    expect(
      evaluateAutoCloseEligibility({
        locked: false,
        actionableTotal: 0,
        netLeakage: 50,
        leakageReviewed: false,
        totalSpend: 0,
      }).reason,
    ).toBe('leakage');
  });
});
