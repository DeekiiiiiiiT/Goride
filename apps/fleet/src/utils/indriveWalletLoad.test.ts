import { describe, expect, it } from 'vitest';
import {
  buildIndriveWalletBonusTransaction,
  buildIndriveWalletCreditTransaction,
  buildIndriveWalletLoadTransaction,
} from './indriveWalletLoad';
import {
  INDRIVE_WALLET_BONUS_CATEGORY,
  INDRIVE_WALLET_BONUS_PAYMENT_METHOD,
  INDRIVE_WALLET_LOAD_CATEGORY,
  INDRIVE_WALLET_LOAD_TRANSACTION_TYPE,
  INDRIVE_WALLET_PLATFORM,
} from '../constants/indriveWallet';

describe('buildIndriveWalletLoadTransaction', () => {
  it('builds a positive Adjustment credit for InDrive wallet', () => {
    const tx = buildIndriveWalletLoadTransaction({
      driverId: 'drv-1',
      amount: 1500,
      date: '2026-07-12',
      description: 'batch A',
      id: 'fixed-id',
    });
    expect(tx).toMatchObject({
      id: 'fixed-id',
      driverId: 'drv-1',
      amount: 1500,
      date: '2026-07-12',
      category: INDRIVE_WALLET_LOAD_CATEGORY,
      platform: INDRIVE_WALLET_PLATFORM,
      type: INDRIVE_WALLET_LOAD_TRANSACTION_TYPE,
      description: 'batch A',
      paymentMethod: 'Digital Wallet',
      status: 'Completed',
      isReconciled: true,
    });
  });

  it('defaults description when note empty', () => {
    const tx = buildIndriveWalletLoadTransaction({
      driverId: 'drv-1',
      amount: 100,
      date: '2026-07-12',
    });
    expect(tx.description).toBe('Fleet load — InDrive digital wallet');
  });
});

describe('buildIndriveWalletBonusTransaction', () => {
  it('builds an InDrive-paid bonus, never a fleet load', () => {
    const tx = buildIndriveWalletBonusTransaction({
      driverId: 'kenny',
      amount: 1000,
      date: '2026-11-24',
      description: 'weekly bonus',
      id: 'bonus-id',
    });
    expect(tx).toMatchObject({
      id: 'bonus-id',
      driverId: 'kenny',
      amount: 1000,
      date: '2026-11-24',
      category: INDRIVE_WALLET_BONUS_CATEGORY,
      platform: INDRIVE_WALLET_PLATFORM,
      type: INDRIVE_WALLET_LOAD_TRANSACTION_TYPE,
      description: 'weekly bonus',
      paymentMethod: INDRIVE_WALLET_BONUS_PAYMENT_METHOD,
      status: 'Completed',
      isReconciled: true,
    });
    // The ledger mapper keys on the category: a bonus must never read as a wallet credit.
    expect(tx.category).not.toBe(INDRIVE_WALLET_LOAD_CATEGORY);
  });

  it('defaults description and payment method', () => {
    const tx = buildIndriveWalletBonusTransaction({
      driverId: 'kenny',
      amount: 1000,
      date: '2026-11-24',
    });
    expect(tx.description).toBe('InDrive bonus — InDrive digital wallet');
    expect(tx.paymentMethod).toBe(INDRIVE_WALLET_BONUS_PAYMENT_METHOD);
  });
});

describe('buildIndriveWalletCreditTransaction', () => {
  it('picks the category from the mode', () => {
    expect(
      buildIndriveWalletCreditTransaction('load', {
        driverId: 'd',
        amount: 10,
        date: '2026-11-24',
      }).category,
    ).toBe(INDRIVE_WALLET_LOAD_CATEGORY);
    expect(
      buildIndriveWalletCreditTransaction('bonus', {
        driverId: 'd',
        amount: 10,
        date: '2026-11-24',
      }).category,
    ).toBe(INDRIVE_WALLET_BONUS_CATEGORY);
  });
});
