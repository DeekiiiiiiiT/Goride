/**
 * InDrive wallet — contract for fleet top-ups and InDrive bonuses.
 *
 * Top-up (`InDrive Wallet Credit`) → canonical ledger `wallet_credit`: fleet money leaving
 * the bank/cash for the driver's InDrive wallet. Shown as a transfer, never a P&L expense.
 *
 * Bonus (`InDrive Wallet Bonus`) → canonical ledger `wallet_bonus`: credit InDrive itself
 * puts on the driver's wallet because the driver earned it. It raises the wallet estimate
 * but is NOT fleet money out, so it must never be written as `wallet_credit`.
 *
 * @see src/solution.md — Phase 1 ADR & Phase 2 `periodFees` implementation
 */

/** Exact transaction category for fleet top-ups (must not change without updating ledger mapper expectations). */
export const INDRIVE_WALLET_LOAD_CATEGORY = 'InDrive Wallet Credit' as const;

export type IndriveWalletLoadCategory = typeof INDRIVE_WALLET_LOAD_CATEGORY;

/**
 * Exact transaction category for InDrive-paid bonuses.
 * Contains `wallet` but not `credit`, so it never maps to `wallet_credit`.
 */
export const INDRIVE_WALLET_BONUS_CATEGORY = 'InDrive Wallet Bonus' as const;

export type IndriveWalletBonusCategory = typeof INDRIVE_WALLET_BONUS_CATEGORY;

/** Ledger and UI platform tag for InDrive-only aggregation. */
export const INDRIVE_WALLET_PLATFORM = 'InDrive' as const;

export type IndriveWalletPlatform = typeof INDRIVE_WALLET_PLATFORM;

/**
 * Use `Adjustment` with a **positive** `amount` so the transaction is not classified as
 * `Expense` / `Payout` outflow-only in the canonical ledger bridge.
 */
export const INDRIVE_WALLET_LOAD_TRANSACTION_TYPE = 'Adjustment' as const;

export type IndriveWalletLoadTransactionType = typeof INDRIVE_WALLET_LOAD_TRANSACTION_TYPE;

/** Bonus payment method — tells readers "InDrive paid this, the fleet did not". */
export const INDRIVE_WALLET_BONUS_PAYMENT_METHOD = 'InDrive Bonus' as const;

export type IndriveWalletBonusPaymentMethod = typeof INDRIVE_WALLET_BONUS_PAYMENT_METHOD;

/** Ledger event type for bonuses. Never `wallet_credit`. */
export const INDRIVE_WALLET_BONUS_EVENT_TYPE = 'wallet_bonus' as const;

/** Ledger event type for fleet loads. */
export const INDRIVE_WALLET_LOAD_EVENT_TYPE = 'wallet_credit' as const;
