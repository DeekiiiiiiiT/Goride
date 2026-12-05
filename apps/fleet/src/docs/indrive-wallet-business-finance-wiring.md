# Wiring InDrive Wallet into Business Finance

**Status: wired (2026-07-20). Bonuses added (2026-11-29).** Canonical `wallet_credit` is the
source of truth for fleet loads; canonical `wallet_bonus` is the source of truth for InDrive
bonuses. Loads are **transfers** (bank/cash → platform wallet), not P&L expenses. Bonuses are
**not fleet money at all** — they are shown, never treated as a transfer or a fleet cost.
Platform fees use shared recognition (`platformFeeRecognition.ts`) so P&L and
Wallet Center cannot drift.

**Org-tag fix (2026-07-20):** Older `wallet_credit` / InDrive `fare_earning` rows
lacking `organizationId` were backfilled. Fleet reads include null-org legacy
rows; new credits copy org from the transaction when present.

## Accounting model

| Event | Classification | Where shown | Operating profit? |
|-------|----------------|-------------|-------------------|
| Wallet top-up (`wallet_credit`) | Transfer | Cash & Bank, Overview Transfers, Wallet Center | No |
| InDrive bonus (`wallet_bonus`) | Not fleet money (InDrive paid it) | Wallet Center (Period bonuses, Bonus badge), P&L "InDrive bonus credits" | No |
| Platform commission | Expense | P&L Platform fees + platform split | Yes |
| Trip earnings | Revenue (pre-commission gross when known) | P&L Gross | Via net trip |

Bonuses deliberately do **not** appear in Cash & Bank "Bank → InDrive wallet" or the
Overview Transfers card: no money left the fleet's bank or cash.

## How it works

**1. Canonical ledger write on every credit.** Quick load / Log top-up → `transaction` +
`wallet_credit` via `appendCanonicalWalletCreditIfEligible`. Quick bonus / Log bonus →
`transaction` + `wallet_bonus` via `appendCanonicalWalletBonusIfEligible`
(idempotency key `transaction:<id>|wallet_bonus`). The categories are
`InDrive Wallet Credit` (paymentMethod `Digital Wallet`) and `InDrive Wallet Bonus`
(paymentMethod `InDrive Bonus`); both are positive `Adjustment`s.

**2. Loads and bonuses from canonical, kept apart.**
`computeIndriveWalletLoadsFromLedgerEntries` sums `wallet_credit`;
`computeIndriveWalletBonusesFromLedgerEntries` sums `wallet_bonus`.
Raw `transaction:*` is write-path only.
`estimatedBalance = lifetimeLoads + lifetimeBonuses − lifetimeInDriveFees`.

**3. Fees — shared recognition.** [`platformFeeRecognition.ts`](../utils/platformFeeRecognition.ts):
- Explicit: `|netAmount|` on `platform_fee`
- Fallback: `gross − net` on `fare_earning` when no explicit fees for that platform
- Fare gross for P&L: `grossAmount` when it exceeds net (avoids double-counting)

InDrive Wallet metrics wrap the same helper filtered to InDrive.
Business Finance P&L uses it for all platforms.

**4. Fleet endpoint.** `GET /ledger/indrive-wallet/fleet` — one scan for Wallet
Center (replaces N+1). Returns `periodLoads`, `periodBonuses`, `periodFees`,
`lifetimeLoads`, `lifetimeBonuses`, `estimatedBalance` per driver.

**5. Business Finance surfaces**
- Cash & Bank: **Bank → InDrive wallet** (period loads only — bonuses excluded)
- Overview: **Transfers** card (loads only — bonuses excluded)
- P&L: **InDrive bonus credits** income line (period sum of `wallet_bonus`; shown only,
  never added to operating profit — InDrive paid it, not the fleet)
- Risks: `walletShortDriverCount`

**6. Backfill.** `POST /ledger/canonical-backfill` type `indrive` posts both
`wallet_credit` (from `InDrive Wallet Credit` transactions) and `wallet_bonus`
(from `InDrive Wallet Bonus` transactions).

## Deploy

```bash
pnpm deploy:fleet-core
```

`fleet-core` is the function that serves the `/make-server-37f42386` paths
(successor of the retired `make-server-37f42386` slug).
