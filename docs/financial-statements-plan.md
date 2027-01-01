# Financial Statements — plan (Rev 1, 10 Dec 2026)

**Goal in one sentence:** Business Finance gives the owner the four statements an accountant or bank would ask for (Profit & Loss, Balance Sheet, Cash Flow with notes, and a 12-month Cash Flow Projection), built from the money Roam already records, for any month, quarter or year, with a PDF to hand over.

This repository is public: real company amounts and counts stay out of this file. Every amount below is a made-up example.

Basis: accrual accounting, Jamaican dollars, laid out the way IFRS for SMEs (the standard small Jamaican companies report under) expects. Roam does not file tax; tax shows as a note.

Status: Round 1 done → Stitch prompt (`docs/stitch/financial-statements-fleet-prompt.txt`) → owner made all 20 screens (`docs/stitch/financial-statements/`) → **Round 2 done (§8), plan closed** → build.

---

## 1. What Roam already records (read 10 Dec, code + live database)

| Data | Where | Used for |
|---|---|---|
| Fares, tips, platform fees, by platform | `ledger.entries` `fare_earning`, `tip`, `platform_fee` | P&L revenue |
| Driver pay (fare share + tips kept) | `driver_financial_periods.driver_share`, `tips_paid_to_driver` | P&L cost; Balance Sheet "owed to drivers" |
| Fuel (company share, gas card, driver-paid) | `fuel_expense`, `fuel_charge_offset`, `fuel_gas_card_spend`, sealed fuel weeks | P&L cost; Cash Flow |
| Tolls (tag top-ups, plaza, refunds, disputes) | toll v2 ledger accounts (`toll:tag_prepaid`, `toll:receivable_*`, `toll:payable_driver`) | P&L cost; Balance Sheet tag balance, toll receivables |
| Maintenance | `maintenance` entries + work orders | P&L cost |
| Fixed costs (insurance etc.), paid bills | `fixed_expense`, `fleet.expense_documents` | P&L cost; Cash Flow |
| Platform payouts to the bank | `payout_bank`, `fleet.bank_confirmations` | Cash Flow; Balance Sheet "payouts due" |
| Cash drivers still hold | `cash_still_held` | Balance Sheet asset |
| Bank account + statements | `fleet.money_accounts`, `statement_uploads` (with opening/closing balance), `statement_lines` (each with a kind) | Cash Flow (actual money in/out), Balance Sheet cash |
| Owner paid company fuel | `fuel_owed_to_owner_routes.ts` ("Owed to owner") | Balance Sheet liability to owner |
| Parts and kit in store / on cars | `fleet.v_inv_asset_value` | Balance Sheet asset |
| Car document dates | vehicle `insuranceExpiry`, `registrationExpiry`, `fitnessExpiry` | Projections (renewal payments) |

The money side of the P&L is already correct and checked (Overview, 10 Dec: October money in, money out and profit all agree).

## 2. Findings (one fix each)

| # | Finding | Fix |
|---|---|---|
| FS-01 | The cars, the business's biggest asset, have no purchase price, date or value anywhere (`fleet.vehicles` has none). No Balance Sheet is possible, and the P&L leaves out depreciation, so profit is too high. | New **Cars as assets** setup: price paid, date bought, how long you expect to keep it (default 5 years), expected sale value (default 20 %). Roam spreads the cost evenly each month as **Depreciation** (straight line). |
| FS-02 | No record of car loans or hire purchase. Loan repayments would wrongly look like costs, and interest is missing. | New **Loans**: lender, amount borrowed, start date, rate, monthly payment. Each payment splits into interest (P&L cost) and principal (reduces the loan, Cash Flow "financing"). |
| FS-03 | No record of money the owner puts in or takes out. Without it the Balance Sheet cannot balance, and personal withdrawals could look like costs. | New **Owner money**: "I put money in" / "I took money out" (also from bank lines marked *Not business* or *Transfer to owner*). Shown under Equity. |
| FS-04 | The books have no start date or opening balances. | New **Opening balances** step: start date (default 1 Jan 2026), bank balance on that day, cash with drivers, gas card and tag balances, loans owed, cars owned. |
| FS-05 | Revenue is shown after Uber/InDrive take their fee, so the P&L hides what the platforms cost. | P&L shows **Gross fares**, then **Platform fees** as a line, then **Net revenue**. Overview "Money in" stays as it is. |
| FS-06 | Insurance on the Overview counts only the part drivers don't cover (made-up example: J$4,000 shown against full bills of J$10,000). | P&L shows the full insurance cost and the drivers' contribution as a separate recovery line, so both are visible. |
| FS-07 | An annual bill paid in one month (insurance, licence) lands fully in that month. | Bills get a **covers from / to**; the P&L spreads the cost across those months, and the unused part sits on the Balance Sheet as **Prepaid**. |
| FS-08 | Bank statement lines are classified for matching, not for cash flow. | Each line kind maps to a Cash Flow group: Operating, Investing (cars, equipment), Financing (loans, owner money). Transfers between own accounts are left out. |
| FS-09 | Weeks still open can change the numbers. | Every statement shows **Draft — N weeks not closed** (same rule as Reports) until all weeks in the period are closed. |

## 3. The statements

### 3.1 Profit & Loss (Income Statement)
Period: month, quarter, year or custom. Columns: this period, period before, change.

```
Gross fares (Uber, InDrive, Roam)
less Platform fees
Tips
Other income
= Revenue
Driver pay (fare share + tips kept)
Fuel (company share)
Tolls (net of refunds and paybacks)
= Gross profit
Maintenance and repairs
Insurance (full) less drivers' contribution
Licences and fitness
Other operating costs / cash written off
= Operating profit before depreciation (EBITDA)
Depreciation (cars, equipment)
= Operating profit
Loan interest
= Profit before tax           (note: tax is not calculated by Roam)
```
Check: "Profit before depreciation" = the Overview profit for the same dates.

### 3.2 Balance Sheet (Statement of Financial Position)
"As at" any date (default: end of the period picked).

```
ASSETS
 Cars at cost, less depreciation so far
 Parts and equipment in store / on cars
 Cash at bank (last statement balance + lines after it)
 Cash with drivers
 Platform payouts earned, not yet in the bank
 Gas card balance
 Toll tag balances
 Toll money due from platforms / drivers
 Prepaid bills (insurance etc.)
LIABILITIES
 Owed to drivers (settlements not yet paid)
 Owed to the owner (company fuel the owner paid)
 Car loans
 Bills not yet paid
EQUITY
 Owner money put in
 Profit kept (all profit since the start date)
 Owner money taken out
```
Check: Assets = Liabilities + Equity. Any gap shows as one line, **Not yet explained J$…**, with what usually causes it (a missing bank statement, an opening balance not entered). It is never hidden.

### 3.3 Cash Flow Statement + notes
Direct method (money actually in and out), month by month, from bank lines plus cash handed in by drivers.

```
OPERATING: platform payouts received, cash handed in by drivers,
           fuel paid, toll top-ups, repairs, insurance, driver pay paid out
INVESTING: cars bought / sold, equipment
FINANCING: loans received, loan repayments, owner put in / took out
Opening cash + net change = closing cash
```
Check: closing cash = the bank statement closing balance for that date. A difference shows as **Not matched to the bank J$…** with the lines to look at.

**Notes** (one page, written by Roam from the data, editable text for extras): basis of accounting; how revenue is counted (gross, platform fees shown); driver pay rule (tier share, tips only when the weekly target is met); fuel and toll rules; depreciation (years and sale value per car); cash with drivers; loans (lender, rate, balance); owner transactions; open weeks; anything after the period end the owner adds.

### 3.4 Cash Flow Projections
12 months ahead, month by month, plus the annual total.

- **Money in** = average weekly net fares per working car (last 12 closed weeks) × cars × weeks in the month.
- **Driver pay, fuel, tolls** = the same per-car averages from the last 12 closed weeks (driver pay follows the tier share).
- **Fixed payments** on their real months: insurance, registration and fitness renewals from each car's expiry dates; loan payments from FS-02.
- **What-if** controls: number of cars, change in trips (−20 % to +20 %), add a planned car purchase.
- Starts from today's cash (3.3). Shows the lowest cash month in red if it drops below zero.

## 4. Where it lives

- Business Finance menu gets **Statements** (new page, after Overview). Tabs: **Profit & Loss · Balance Sheet · Cash Flow · Projections · Notes · Set up**. Period picker: Month / Quarter / Year / Custom with arrows; the Balance Sheet is "as at" the period end.
- **Export** dialog: pick statements, PDF or CSV (reuse the Reports PDF maker, `reports_render.ts`), header with the company name, period and Draft stamp.
- **Set up** tab holds FS-01 to FS-04 (opening balances, car prices, loans, owner money). Until they are filled in, the Balance Sheet shows a friendly empty state with the same checklist.
- Overview keeps its Profit & Loss block as it is, plus an **Open full statements** button.

## 5. Database and server

- New tables (org-scoped, RLS like the other `fleet.*` tables, each with a `public.fleet_*` view): `fleet.fixed_assets`, `fleet.loans`, `fleet.loan_payments`, `fleet.owner_money`, `fleet.opening_balances`; `fleet.expense_documents` gains `covers_from` / `covers_to`.
- One database function per statement (`svc_fs_profit_loss`, `svc_fs_balance_sheet`, `svc_fs_cash_flow`, `svc_fs_projection`), always org + dates; the database adds up, never the browser (Disk IO rules).
- Maths in `packages/finance-core/src/statements/` (shared by screen, PDF and tests), like `businessFinanceSummary.ts`.
- Routes in fleet-ops `/business-finance/statements/*`; writes need `transactions.edit`.

## 6. Done-tests (written first)

1. P&L profit before depreciation = Overview profit for the same dates.
2. Balance Sheet: Assets = Liabilities + Equity on made-up data; a removed bank statement shows as "Not yet explained".
3. Cash Flow closing cash = bank statement closing balance.
4. A loan payment of J$50,000 (J$8,000 interest) → J$8,000 on the P&L, J$42,000 off the loan, J$50,000 in financing.
5. A car bought for J$3,000,000, 5 years, 20 % sale value → J$40,000 depreciation a month.
6. A J$120,000 insurance bill covering 12 months → J$10,000 a month on the P&L, the rest as Prepaid.
7. Projection with 3 cars and last-12-week averages reproduces last month within 5 %.
8. Open weeks in the period → every tab and PDF shows Draft.

## 7. Build order

1. P&L upgrade (FS-05, FS-06, FS-09) + Notes. Uses only data Roam has today.
2. Setup screens (FS-01 to FS-04, FS-07).
3. Balance Sheet.
4. Cash Flow (FS-08).
5. Projections.
6. PDF / CSV for all five.

## 8. Round 2 — Stitch screens checked (10 Dec 2026)

All 20 screens came back (`docs/stitch/financial-statements/`). Every statement line, total, chip, button and sample number on the main screens matches §3. Stitch is the look; this section is what gets built.

| # | Screen | Keep | Drop | Add |
|---|---|---|---|---|
| 1 | Profit & Loss tab | All: 4 cards, statement with October / September columns, subtotal bands, clickable lines, margin chip, tax line, "Read the notes". | — | — |
| 2 | Depreciation panel | The panel (3 car rows, total, blue box, "Change car prices", "Done"). | The made-up page behind it (J$840,000, "Jamaica Fleet Holdings", 3 tabs). The real P&L tab sits behind it. | — |
| 3 | Balance Sheet | All: 3 cards, owns / owes + your share side by side, Final + Balanced chips, green balanced bar. | — | — |
| 4 | Not yet explained panel | The panel (3 check rows with buttons). | The made-up balance sheet behind it. | — |
| 5 | Cash Flow | All: 4 cards, 3 sections, change in cash, "Matches your bank", "Show by month". | — | "Custom" in the period picker (Stitch left it out here). |
| 6 | Off-by panel | The panel (bank lines / records lists, "Open Bank & Cards"). | The made-up cash flow behind it. | — |
| 7 | Projections | All: 4 cards, chart with J$0 line, What if card, month table with renewal notes, footnote. | — | — |
| 8 | What-if 4th car | Red banner, 4 cards, red area under zero, "Without" dashed line, planned-purchase card, red month cells. | Stitch's own Dec–Feb numbers (they differ from Screen 7). Months before the purchase must equal the plan without it. | Minus sign on every Money out cell (as on Screen 7); footnote names both loans when a purchase adds one. |
| 9 | Add a car purchase dialog | The dialog fields and Loan / Cash cards. | The made-up "12 vehicles, J$28M" page behind it. | — |
| 10 | Notes | 9 generated notes, car table in note 5, "Your own notes" + "Save note" + saved message. | — | — |
| 11 | Set up | Checklist, Cars table, Loans card, Money between you and the business, all buttons. | — | — |
| 12 | First visit | Empty state with 4-row checklist and buttons. | — | — |
| 13 | Opening balances panel | The panel fields, "Use statement", blue box. | The made-up page behind it (14 vehicles, "Bank & card feeds connected"). Roam has no live bank feed. | — |
| 14 | Car price dialog | All fields, "About J$420,000", Cash / Loan cards, result box. | The made-up "14 vehicles, J$412,500 a month" page behind it, "Generate Statement" button. | — |
| 15 | Add a loan dialog | All fields and the result box. | The made-up page behind it ("Books synced", "NCB Fleet Finance", an extra NCB account in "Paid from"). "Paid from" lists only the accounts in Bank & Cards. | — |
| 16 | Owner money dialog | Put in / took out cards, fields, note, muted line. | The made-up page behind it; "Cash deposit" stays as a "How" choice. | — |
| 17 | Export dialog | Statement tick boxes, period with Final chip, Compare with (adds "Same month last year" and "None"), PDF / CSV cards, preview line. | The made-up page behind it (14 vehicles, J$4.8M). | — |
| 18 | P&L Draft | Draft chip, amber banner with "Open Week Reconciliation", Draft chip on each card. | "Scope: All Vehicles" filter Stitch added (no car filter on statements). | — |
| 19 | Overview | Only the new main button "Open full statements" and the muted line under the Profit & Loss title. | Everything else Stitch changed on the Overview: the vehicle filter, "Gross fleet collections", the link-style "Open Driver Settlements", the removed "Where the money went" and "Needs your attention" cards. The Overview stays exactly as it is today. | — |
| 20 | Phone P&L | 2×2 cards, one column with "Compare", sideways tab chips, full-width "Export". | — | — |

All screens: the app frame stays the real one (Stitch dropped some menu items and swapped the search bar); the header keeps Export on the same row as the period picker on desktop.

Build follows §7 order. Step 1 (P&L upgrade + Notes) uses only data Roam has today.

## 9. Build status (11 Dec 2026)

All six steps are built: Profit & Loss, Notes, Set up, Balance Sheet, Cash Flow, Projections and the PDF/CSV export.

Done-tests covered by finance-core tests (`statements/*.test.ts`, 35 tests): 2 (Balance Sheet balances on made-up data; a missing statement shows as Not yet explained), 3 (Cash Flow closing = bank statement closing; checked live for Nov 2026: opening and closing both match the bank), 5 (depreciation), 7 (projection repeats the last 12 weeks; months before a planned purchase equal the plan without it).

Round 2 (11 Dec 2026, branch statements-round2):
- Balance Sheet: gas card balance (Roam gas card account), payouts on the way, parts in store, owed to drivers, bills not paid (owed, and taken off Your share as a cost not in the P&L until paid).
- Projections: bills from Business Finance (insurance, registration, fitness, GPS…) land on the month they are due; their spread part is taken out of the 12-week average. A bill replaced by its next term stops at its end date.
- Profit & Loss: Depreciation opens the car-by-car side panel (Screen 2). Cash Flow: See why opens the not-matched-to-the-bank panel (Screen 6) with missing statements and the first 50 unsorted lines.
- Export: pick which statements (incl. Projection) and Compare with (period before / same time last year / none).
- Migration 20261211085013_statements_bank_summary: svc_fs_bank_summary (bank lines added up in the database, plus Not business lines one by one) and svc_fs_balance_extras. The edge uses them when present and falls back to the bounded line read until the SQL is run on production.

Round 3 (11 Dec 2026, PR #78):
- Migration 20261211085013 is run on production (PR #77).
- Payouts on the way: platform weeks that ended with no bank receipt by the day. Expected = the company weekly payout_bank statement row in the ledger; received = confirmed in Deposits, or a bank line linked to the week. Migration 20261211120847_statements_payouts_on_the_way (run on production).
- Gas card balance on a past day: month opening + top-ups to the day - card fuel to the day (spread over the month when day-level fills are missing); card charges from the month end.

Round 4 (11 Dec 2026): FS-06 and FS-07.
- FS-06: Set up has "What drivers pay toward insurance" (a weekly or monthly amount, one car or all, from/until). The P&L shows Insurance at full cost and "Drivers' share of insurance" as its own line (fleet.insurance_shares).
- FS-07: every bill paid ahead for a stretch of time (yearly, quarterly, or one-off with an end date) is spread over the days it covers, like insurance already was. fleet.sync_bill_coverage builds the cover periods from the bills and what the ledger posted; the nightly coverage job runs it first. The part not used yet is "Bills paid ahead" on the Balance Sheet; what was paid ahead before the books start is part of the opening share.
- ledger.business_finance_totals: a bill posted and taken back is no longer taken off twice when it is spread.
- Migration 20261211125159_statements_insurance_share_bill_cover.

Left for later:
- Roam card trip payouts are not counted in Payouts on the way.
- One-off Expense Hub bills (not recurring) have no cover dates yet, so they stay on the day they were paid.
