/**
 * @vitest-environment jsdom
 *
 * Cash & Bank "Bank → InDrive wallet" is a transfer of fleet money, so it must read
 * loads only. An InDrive bonus is credit InDrive put on the driver's wallet — it never
 * appears here (or in the Overview Transfers card, which uses the same number).
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { CashBankTab } from './CashBankTab';
import { bankToInDriveWalletTransfer } from './fetchBusinessFinanceBundle';
import type { CashBankSnapshot } from './types';

function snapshot(periodLoads: number): CashBankSnapshot {
  return {
    platformBank: { expected: 0, received: 0, variance: 0, needsStatementWeeks: 0 },
    driverCash: { totalStillHeld: 0, topDebtors: [] },
    walletLoads: { periodLoads, shortDriverCount: 0 },
    businessPayments: {
      periodOutflows: 0,
      bankOrCardOutflows: 0,
      cashOutflows: 0,
      otherInflows: 0,
    },
    incompleteSources: [],
  };
}

describe('bank → InDrive wallet transfer (loads only)', () => {
  it('ignores InDrive bonuses', () => {
    expect(bankToInDriveWalletTransfer({ periodLoads: 500, periodBonuses: 1000 })).toBe(500);
    expect(bankToInDriveWalletTransfer({ periodLoads: 0, periodBonuses: 1000 })).toBe(0);
  });

  it('is 0 when the wallet read failed', () => {
    expect(bankToInDriveWalletTransfer({})).toBe(0);
    expect(bankToInDriveWalletTransfer(undefined as unknown as { periodLoads?: number })).toBe(0);
  });
});

describe('Cash & Bank card', () => {
  // formatMoney inserts a non-breaking space (JMD\u00A01,500.00), so match the figure only.
  it('shows the period loads as the transfers figure', () => {
    render(
      <CashBankTab
        cashBank={snapshot(1500)}
        onOpenBankDeposits={() => {}}
        onOpenWallet={() => {}}
      />,
    );
    const title = screen.getByText('Bank → InDrive wallet');
    const card = title.parentElement!.parentElement!;
    expect(within(card).getByText(/1,500\.00/)).toBeTruthy();
  });

  it('shows 0.00 when only bonuses exist (loads are 0)', () => {
    render(
      <CashBankTab
        cashBank={snapshot(0)}
        onOpenBankDeposits={() => {}}
        onOpenWallet={() => {}}
      />,
    );
    const title = screen.getByText('Bank → InDrive wallet');
    const card = title.parentElement!.parentElement!;
    expect(within(card).getByText(/0\.00/)).toBeTruthy();
  });
});
