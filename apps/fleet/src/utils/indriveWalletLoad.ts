/**
 * Shared InDrive wallet credit payload for Overview + Fleet InDrive Wallet Center.
 *
 * Two modes, one shape:
 * - `load`  → category `InDrive Wallet Credit`, paymentMethod `Digital Wallet`. Fleet money.
 * - `bonus` → category `InDrive Wallet Bonus`,  paymentMethod `InDrive Bonus`. InDrive paid it.
 * Both save as a positive `Adjustment` so the ledger records an inflow.
 */
import {
  INDRIVE_WALLET_BONUS_CATEGORY,
  INDRIVE_WALLET_BONUS_PAYMENT_METHOD,
  INDRIVE_WALLET_LOAD_CATEGORY,
  INDRIVE_WALLET_LOAD_TRANSACTION_TYPE,
  INDRIVE_WALLET_PLATFORM,
} from '../constants/indriveWallet';
import type { FinancialTransaction, IndriveWalletLoadTransactionInput } from '../types/data';

/** Which kind of wallet credit is being logged. */
export type IndriveWalletCreditMode = 'load' | 'bonus';

export type IndriveWalletLoadBuildInput = {
  driverId: string;
  /** Must be > 0. */
  amount: number;
  /** yyyy-MM-dd */
  date: string;
  description?: string;
  id?: string;
};

/** Bonus payload — same shape, category + payment method differ. */
export type IndriveWalletBonusTransactionInput = Omit<
  IndriveWalletLoadTransactionInput,
  'category' | 'paymentMethod'
> & {
  category: typeof INDRIVE_WALLET_BONUS_CATEGORY;
  paymentMethod?: typeof INDRIVE_WALLET_BONUS_PAYMENT_METHOD;
};

export const INDRIVE_WALLET_LOAD_DEFAULT_DESCRIPTION = 'Fleet load — InDrive digital wallet';
export const INDRIVE_WALLET_BONUS_DEFAULT_DESCRIPTION = 'InDrive bonus — InDrive digital wallet';

/** Build the saveTransaction payload for a fleet InDrive wallet credit. */
export function buildIndriveWalletLoadTransaction(
  input: IndriveWalletLoadBuildInput,
): Partial<FinancialTransaction> & IndriveWalletLoadTransactionInput & { platform: string } {
  const desc = (input.description || '').trim();
  return {
    id: input.id || crypto.randomUUID(),
    driverId: input.driverId,
    date: input.date,
    amount: input.amount,
    category: INDRIVE_WALLET_LOAD_CATEGORY,
    platform: INDRIVE_WALLET_PLATFORM,
    type: INDRIVE_WALLET_LOAD_TRANSACTION_TYPE,
    description: desc || INDRIVE_WALLET_LOAD_DEFAULT_DESCRIPTION,
    paymentMethod: 'Digital Wallet',
    status: 'Completed',
    isReconciled: true,
  };
}

/**
 * Build the saveTransaction payload for an InDrive-paid wallet bonus.
 * Never a bank → wallet transfer: the fleet did not pay it.
 */
export function buildIndriveWalletBonusTransaction(
  input: IndriveWalletLoadBuildInput,
): Partial<FinancialTransaction> & IndriveWalletBonusTransactionInput & { platform: string } {
  const desc = (input.description || '').trim();
  return {
    id: input.id || crypto.randomUUID(),
    driverId: input.driverId,
    date: input.date,
    amount: input.amount,
    category: INDRIVE_WALLET_BONUS_CATEGORY,
    platform: INDRIVE_WALLET_PLATFORM,
    type: INDRIVE_WALLET_LOAD_TRANSACTION_TYPE,
    description: desc || INDRIVE_WALLET_BONUS_DEFAULT_DESCRIPTION,
    paymentMethod: INDRIVE_WALLET_BONUS_PAYMENT_METHOD,
    status: 'Completed',
    isReconciled: true,
  };
}

/** Pick the right builder for the selected mode (keeps the page's save path in one place). */
export function buildIndriveWalletCreditTransaction(
  mode: IndriveWalletCreditMode,
  input: IndriveWalletLoadBuildInput,
) {
  return mode === 'bonus'
    ? buildIndriveWalletBonusTransaction(input)
    : buildIndriveWalletLoadTransaction(input);
}
