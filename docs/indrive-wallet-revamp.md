# InDrive Wallet revamp

11 Dec 2026. Business Finance › InDrive Wallet (apps/fleet).

## What was wrong
1. **1,000-row cut.** The fleet wallet read the whole year of ledger rows through PostgREST, which stops at 1,000 rows. Kenny showed −J$4,367 when the true figure was −J$1,567.
2. **Bonus-paid fees logged as 0.** When InDrive takes its fee from the bonus balance, the trip screen shows the fee as J$0.00 but still prints the %. Roam had no way to record that.
3. **One pot instead of two.** InDrive keeps a main balance and a bonus balance; Roam added them together.
4. **52-week window.** Top-ups older than a year dropped out of the count.

## What changed
- **Database** (`supabase/migrations/20261211122002_indrive_wallet_balance_checks.sql`, run on production 11 Dec):
  - `fleet.indrive_wallet_checks` stores "what the driver's InDrive app showed" (day, balance, bonus balance, note).
  - `fleet.indrive_wallet_balances` does the adding up in the database, per driver, from the day after the last check (or 51 weeks back when never checked):
    - main = check + top-ups − InDrive fees on cash trips (explicit InDrive `platform_fee` rows win when there are any);
    - bonus = check + bonuses − fees paid by bonus (`metadata.bonusFee`, cash or card);
    - if bonus goes below zero, the rest comes off main.
  - Wrappers `svc_indrive_wallet_balances`, `svc_indrive_wallet_check_add`, `svc_indrive_wallet_checks`, `svc_indrive_wallet_check_delete` (service_role only).
- **Server** (`ledger_indrive_wallet_routes.ts`, fleet-core):
  - the fleet and driver wallet routes call the database function and keep their old response names, plus `balance`, `bonusBalance`, `lastCheck`, `countingFrom`, `periodFeesFromBonus`;
  - new routes `GET/POST /ledger/indrive-wallet/checks` and `DELETE /ledger/indrive-wallet/checks/:id`.
- **Trips:**
  - Log trips has "InDrive took the fee from [InDrive balance] [Bonus balance]" on each InDrive line. A bonus line asks for the fee % and keeps the whole fare for the driver.
  - The trip is saved with `indriveFeePaidFrom: 'bonus'`, and the ledger row carries `bonusFee`.
  - Editing a trip in the one-trip form keeps the flag.
- **Wallet page:**
  - the "Who's short" table shows Balance / Bonus / Total and when each driver was last checked;
  - new "Check balance" button and dialog (with earlier checks and Remove).

## Live check (11 Dec)
- Kenny: balance −J$2,616.46, bonus J$1,049, total −J$1,567.46.
- Server log: `IndriveWalletFleet … 113ms`, no row cut.

## Still to do
- Visual redesign: Stitch prompt `docs/stitch/indrive-wallet-fleet-prompt.txt` (8 screens). Build it after the owner makes the screens.
- The one-trip form ("One trip with route") has no "paid by bonus" choice yet; only Log trips does.
- Not merged to main. The server (fleet-core) and SQL are live; the screens run on localhost only.
