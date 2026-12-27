# Bank & Cards — plan (Rev 1, 10 Dec 2026)

**Goal in one sentence:** Upload any bank or business card statement once, and Roam saves every line, confirms the weekly platform deposits, links spending to what is already recorded, and turns anything new into a paid Expense Hub bill in one click.

Replaces the **Bank Deposits** page (Business Finance › Bank Deposits, page id `fleet-financials`). Stitch makes the look (modern, same style as the new Business Finance pages); this file decides the content.

Status: **Round 1 done** → Stitch prompt written: `docs/stitch/bank-and-cards-fleet-prompt.txt` → owner makes the screens → Round 2 (Keep / Drop / Add per screen) → build.

---


> **Changed 26 Dec 2026 (owner): only what is for the fleet is kept.** This wins over anything below.
> - The statement file is read in the browser and never stored. No View file, and it is not used as a receipt.
> - "Not business" deletes the payment. Only a coded mark stays (`fleet.statement_left_out`) so an overlapping statement doesn't bring it back. Uploading the same file again offers "Bring back".
> - Account balances and account totals are not stored, only whether the statement added up.
> - The account card is gone from Transactions; accounts live on the Accounts tab.
> - Old data: `scripts/bank-keep-fleet-only-cleanup.sql`, run once at go-live after the owner's yes.

## 1. What exists today (read 10 Dec, code + live database)

**Page** — `apps/fleet/src/components/fleet-financials/FleetFinancialsPage.tsx`, `BankDepositsSummaryCards.tsx`, `BankStatementImport.tsx`.

| Piece | What it does today |
|---|---|
| 4 cards | Expected deposits, Received (confirmed), Awaiting confirmation, Variance — each split Uber / Roam / InDrive. |
| Week range | From (Monday) / To (Monday), **Show older** (+12 weeks), **Reset to 12 weeks**. |
| Fleet platform IDs | Uber and Roam Organization UUID inputs, **Save IDs** (`PUT /organization-settings`). |
| Import bank statement | **Upload PDF** (Sagicor, read in the browser) / **Upload CSV** (column pickers) → Suggested matches (**Accept**, **Dismiss**, **Accept all**), Already in system, Unmatched lines (**Match to week**). |
| Weekly table | Outstanding / Completed tabs; All / Needs statement / Statement / Manual pills; Week, Platform, Expected, Received, Variance, Bank date, Status; **Confirm**, **Enter amount** / **Edit amount**, **Unconfirm**. |

**Data**
- Expected Uber / InDrive per week: the browser pages through ledger `payout_bank` events and adds them up (`utils/fleetBankReceive.ts:241`). Expected Roam: the browser loads card trips from KV and adds them up (`:152`).
- A confirmation: KV `fleet_bank_confirm:org:{org}:{week}[:{platform}]`, mirrored to `fleet.bank_confirmations` (42 rows live, one per week, all Uber; checked — no double count).
- A statement: KV `fleet_bank_statement:{id}` → `fleet.bank_statements` (16 rows). Only the **matched Uber deposit lines** are kept (4–5 per month). The file itself is not kept.
- Readers that must keep working: Overview "Needs your attention" (`useBankWaiting`), Driver Settlements "Bank Settled" (`isFleetWeekBankConfirmed`), wallet snapshot (`ledger_wallet_routes.ts:62`), `svc_finance_week_sides` (bank_deposits SUM), factory reset list.

**Reusable pieces**
- File storage: `POST /upload` → R2 private (5 MB cap), `api.uploadFile`.
- Expense bill: `POST fleet-ops/expense-hub/documents` with `paidNow`, `receipts`, caller-chosen `id` (idempotent).
- Sagicor PDF reader `utils/sagicorBankPdf.ts` (keeps Uber credits only today) and CSV reader `utils/bankStatementMatch.ts`.
- Unused live tables: `delivery.in_house_cards` / `in_house_card_statement_lines` (Rush only, 0 rows) — not reused; Fleet gets its own.

## 2. Findings on today's page (one fix each)

| # | Finding | Fix |
|---|---|---|
| BC-01 | The statement file is thrown away; nothing to look back at. | Every upload stores the file in R2 private and links it to its lines. |
| BC-02 | Only Uber deposit lines are kept; all spending and other money in is dropped. | Save every line, signed (money in +, money out −). |
| BC-03 | CSV amounts are turned positive (`parseLooseAmount` returns the absolute value), so a withdrawal can be offered as a deposit. | Keep the sign; a CSV with separate Debit/Credit columns maps both. |
| BC-04 | `PUT /fleet-bank-statements` only needs a login. | All Bank & Cards writes need `transactions.edit`. |
| BC-05 | Saved statements can never be reopened (`getFleetBankStatements` is never called). | Statements tab lists every upload with **View file**. |
| BC-06 | Each upload session makes a new statement id, so uploading the same file twice saves it twice. | Same file (hash) is refused with "Already uploaded on …"; overlapping lines are skipped by line fingerprint. |
| BC-07 | CSV dates are read US-style (month first); Jamaican banks print day first. | Date format picker, default **DD/MM/YYYY**. |
| BC-08 | Upload and Accept show for people who cannot save (they fail on the server). | Hide upload / record / confirm buttons without `transactions.edit`; show "View only". |
| BC-09 | Expected deposits are added up in the browser from raw ledger events and KV trips (breaks "the database adds up"). | One database function returns expected per week and platform for org + range. |
| BC-10 | **Refresh** does not reload Roam card trips. | Closed by BC-09 (one query). |
| BC-11 | Matching has an unused "company name" bonus. | Remove it. |

## 3. How it will work

### 3.1 Accounts
The owner adds each **bank account** (bank name, nickname, last 4 digits) and each **business card** (debit or credit, bank, nickname, last 4, "Paid from" bank account for credit cards). Sagicor current account is created on first upload if none exists.

### 3.2 Upload a statement
1. **Upload statement** → pick the account (or Roam guesses it from the last 4 digits printed on the statement) → drop a PDF or CSV.
2. Roam reads it **in the browser** with the shared reader (moved to `packages/finance-core/src/statements/`, tested), then sends the lines and the file to the server.
3. The server checks before saving:
   - **Opening balance + lines = closing balance** (when the statement prints balances). If not: "These lines don't add up to the closing balance — some may be missing. Save anyway / Cancel".
   - Same file already uploaded → refused, names the date.
   - Lines already saved from an overlapping statement → skipped and counted ("3 lines were already saved").
4. A **check step** shows: account, dates covered, number of lines, money in, money out, balance check result → **Save statement**.

### 3.3 Every line gets a kind and a status
**Kind** (Roam picks; owner can change): Platform payout (Uber / InDrive / Roam card), Spending, Bank fee, Transfer between my accounts, Card payment, Refund, Other money in.

**Status**
- **To review** — new spending with nothing to link to.
- **Suggested** — Roam has a link or a remembered rule ready; one click accepts.
- **Linked** — tied to an existing bill, fuel fill, toll top-up or deposit week.
- **Recorded** — Roam made a paid Expense Hub bill from it.
- **Transfer** — money between the owner's own accounts (not spending, not income).
- **Not business** — personal, not a business payment (owner's choice, reason kept).

### 3.4 Matching (server, `statement_match.ts`)
| Line | Links to | Rule |
|---|---|---|
| Money in, "UBER BV" / InDrive / Roam card | Deposit week (writes the same `fleet_bank_confirm` record as today, `confirmMethod: statement`) | Amount ±J$0.01, date within 10 days after the week (today's rule). |
| Money out | Expense Hub bill already paid or approved | Same amount, date ±5 days, vendor words match when known. |
| Money out at a pump | Company-paid fuel fill (Petty cash / owner) | Same amount, same day ±1. |
| Money out "T-TAG" / "TOLL" | Toll top-up | Same amount, date ±3 days. |
| Bank "PAYMENT TO CARD ****1234" + card "PAYMENT RECEIVED" | Each other (Transfer) | Same amount, ±5 days, card last 4. |
| Money out, nothing found | A remembered rule ("DIGICEL → Phone & internet, Digicel") → Suggested; else To review | — |

Roam **never records a bill by itself**: it suggests, the owner clicks (one line, or **Accept all suggested**, which records the rule suggestions and links the link suggestions; **Leave out** skips a row).

### 3.5 Turn a line into an expense
Side panel on the line: category (Expense Hub list without Fuel and Tolls), vendor (search or new), car(s) or "Not for a car", note, **Remember this for "DIGICEL"** tick → **Record expense**.
- Server calls the Expense Hub create path with `id = stmt-{lineId}` (clicking twice cannot make two bills), `paidNow`, payment method = the account ("Sagicor card ••1234"), the statement file as the receipt.
- Without `expenses.pay` the bill is created **waiting approval** and the line shows "Recorded — waiting approval".
- Unlinking or voiding the bill puts the line back to To review.

### 3.6 Deposits (today's weekly table, kept)
Same rows, same Confirm / Enter amount / Edit amount / Unconfirm, same stored record, so Settlement and the Overview keep working. Statement uploads fill most weeks by themselves.

### 3.7 Where else it shows
- **Overview › Needs your attention:** "12 card and bank payments not recorded yet" → **Open Bank & Cards**; the existing "bank statement missing" row stays.
- **Expense Hub:** recorded bills show "Paid by Sagicor card ••1234" and the statement link as a receipt.
- **Overview Money out:** unchanged — it counts bills, fuel and tolls; statement lines are proof, never counted on their own.

## 4. Database (one new migration, Round 2 writes it)
- `fleet.money_accounts` — id, organization_id (uuid), kind (`bank` / `card`), card_type (`debit` / `credit`), bank_name, nickname, last4, paid_from_account_id, is_active, created_at/by.
- `fleet.statement_uploads` — id, organization_id, account_id, file_key (R2), file_name, file_sha256 (unique per org), period_from, period_to, opening_balance, closing_balance, balance_check (`ok` / `off_by` / `not_printed`), line_count, lines_skipped, uploaded_by/at.
- `fleet.statement_lines` — id, organization_id, account_id, upload_id, posted_on, description, amount (signed, numeric 14,2), running_balance, fingerprint (unique per org + account: date | amount | cleaned description | nth repeat), kind, status, link_type (`deposit_week` / `expense_doc` / `fuel_entry` / `toll_topup` / `transfer_line`), link_id, rule_id, ignore_reason, decided_by/at. Indexes (organization_id, posted_on), (organization_id, status).
- `fleet.statement_rules` — id, organization_id, match_words, action (`record` / `transfer` / `ignore`), category, vendor_id, vehicle_ids, times_used, created_by/at.
- `ledger`-side: `svc_bank_expected_weeks(org, from, to)` (BC-09) and `svc_bank_cards_summary(org, from, to)` → money in / out by kind and status, count to review. Both refuse a missing org or range, max 400 days.
- Grants: service_role only; every route filters by org.
- Old `fleet.bank_statements` rows stay readable (shown as "Older uploads — deposits only").

## 5. Server (fleet-ops, new `bank_cards_routes.ts`)
| Route | Permission |
|---|---|
| GET `/bank-cards/accounts`, POST, PATCH `/:id` (nickname, active) | view / `transactions.edit` |
| POST `/bank-cards/statements` (file key + parsed lines) → checks, saves, runs matching | `transactions.edit` |
| GET `/bank-cards/statements`, GET `/:id/file` (signed link) | view |
| GET `/bank-cards/lines?from&to&account&status&q&limit&offset` | view |
| POST `/bank-cards/lines/:id/record` · `/link` · `/unlink` · `/transfer` · `/ignore` · `/restore` | `transactions.edit` (+ `expenses.create`) |
| POST `/bank-cards/lines/record-suggested` (list of ids) | `transactions.edit` |
| GET / POST / DELETE `/bank-cards/rules` | view / `transactions.edit` |
| GET `/bank-cards/summary?from&to` → `svc_bank_cards_summary` | view |
| GET `/bank-cards/deposit-weeks?from&to` → `svc_bank_expected_weeks` + confirms | view |
Existing `/fleet-bank-confirms` and `/organization-settings` routes stay as they are.

## 6. Screens (Stitch)
Prompt: `docs/stitch/bank-and-cards-fleet-prompt.txt` (same look as the new Business Finance pages). Page **Bank & Cards** (nav label replaces "Bank Deposits", page id stays `fleet-financials`), four tabs: **Transactions**, **Deposits**, **Statements**, **Accounts**.

| # | Screen |
|---|---|
| 1 | Transactions tab: account strip, 4 cards (Money in, Money out, To review, Suggested + **Accept all suggested**), payment list with pills and one button per row |
| 2 | Payment panel: record as expense (category, vendor, what, cars, note, **Remember this**, **Record expense**, **It's a transfer**, **Not business**) |
| 3 | Payment panel: suggested link to an existing bill (**Link to this bill**, **Not this one**) |
| 4 | Payment panel: linked (**Open fuel fill**, **Unlink**) |
| 5 | Accept all suggested dialog (9 bills + 1 link, **Leave out** per row, **Accept 10**) |
| 6 | Not business dialog (reason required, remember tick) |
| 7 | Upload step 1: account + file |
| 8 | Upload CSV: which column is which, date format |
| 9 | Upload: check and save (balance check, skipped lines, what Roam found) |
| 10 | Upload: file can't be read |
| 11 | Deposits tab (today's weekly table restyled; Confirm / Enter amount / Edit / Undo) |
| 12 | Enter amount dialog |
| 13 | Statements tab (+ "Older uploads — deposits only") |
| 14 | Accounts tab: accounts, learned rules, Uber/Roam company IDs (folded) |
| 15 | Add account dialog |
| 16 | First visit empty state |
| 17 | Phone: Transactions |

Every confirm is an in-app dialog; every action is a real button; 44px targets; loading / empty / error states on each card and list.

## 7. Removed (owner sees the list before build)
- Separate "Import bank statement" panel (replaced by **Upload statement**).
- Suggested matches / Already in system / Unmatched lines tables (replaced by line statuses).
- **Clear** button in the import panel.
- Explanation paragraph under the title (replaced by one short line).

## 8. Done-tests (written before the code)
1. Reader tests: Sagicor PDF (online + official formats) keeps **every** line signed; CSV with Debit/Credit columns; DD/MM dates; owner's card statement sample (needed — see §9).
2. Same file twice → refused; overlapping month → only new lines saved.
3. Balance check: off-by fixture shows the amber warning, still saveable.
4. Uber deposit line → week confirmed (`fleet_bank_confirm`, `confirmMethod: statement`); Settlement "Bank Settled" turns on.
5. Record twice (double click / retry) → one bill (`stmt-{lineId}`).
6. Rule remembered → next upload shows the line as Suggested; **Accept all suggested** makes N bills and links the rest.
7. Card payment from bank + card "payment received" → both Transfer, neither in Money out.
8. Summary / expected-weeks functions refuse a missing org or range.
9. Overview "not recorded yet" count equals the To review + Suggested count for the dates.
10. Playwright click-sweep: every button on screens 1–17 does its job; no browser pop-ups.

## 9. Needed from the owner
- One **business card statement** (PDF or CSV) of each card you will upload, and a recent **Sagicor bank statement** with spending lines. Amounts can be blurred; the layout is what matters.
- The list of your bank accounts and cards (bank + last 4) to set up first.

## 10. Round 2 — Stitch screens vs plan (10 Dec)
Export: `Downloads/stitch_roam_fleet_bank_cards` (17 screens, all present). Stitch owns the look; this table decides content.

**Applies to every screen**
- Keep: the look (white cards, soft shadows, indigo primary, chips, 48px buttons, side panel and dialog style). Money in is drawn **indigo** (`+J$48,920.40`), not green — follow Stitch.
- Drop: the app frame Stitch drew (it left out Vehicle Operations, Delivery Operations and Reports) — keep the real frame from code.
- Drop: every dimmed page behind a panel or dialog (screens 2–10, 12, 15). Stitch invented "Connect account", "Sync feeds", "Import statement", "Export CSV", "Record deposit", Overview / Cards / Reconciliation tabs, live balances, "Updated 4m ago", card limits, Stripe and Scotiabank accounts. Panels and dialogs open over the real Screen 1 / 11 / 14.

| # | Screen | Keep | Drop | Add |
|---|---|---|---|---|
| 1 | Transactions | All: header, account strip, 4 cards, Accept all suggested, pills, account select, 10 rows, one button each, Previous/Next | — | Loading / error per card and list |
| 2 | Record expense panel | All fields, remember tick, Record expense, It's a transfer, Not business; the soft red info box | Category list Stitch made up (Fuel & Charging, Office Supplies…) | Real Expense Hub categories without Fuel and Tolls; transfer picks the other account |
| 3 | Suggested link panel | All | — | — |
| 4 | Linked panel | All | — | "Put back to review" for Not business / Transfer lines |
| 5 | Accept all dialog | All 10 rows, Leave out, totals, Accept 10 | — | — |
| 6 | Not business dialog | All | — | — |
| 7 | Upload step 1 | All | — | — |
| 8 | CSV columns | All, incl. 3 date formats | Stitch's sample column names in the selects (real file's columns fill them) | — |
| 9 | Check and save | All | — | Amber "Off by J$…" version with **Save anyway** / **Cancel** |
| 10 | Can't read | All | — | — |
| 11 | Deposits tab | Cards with splits, Waiting/Done/All, Show older weeks, all columns, Undo / Confirm / Enter amount / Edit | Muted header line "Track weekly platform payouts, reconcile bank statements…" | Same header line as the other tabs |
| 12 | Enter amount | All | — | — |
| 13 | Statements tab | All, incl. "Older uploads — deposits only" | — | In-app file viewer for **View file** |
| 14 | Accounts tab | Accounts, rules, folded company IDs | — | **Show** opens today's Uber/Roam ID inputs + **Save IDs** |
| 15 | Add account | All; bank list Sagicor / NCB / Scotiabank / JN Bank | — | "Other" bank with a name box; Edit = same dialog filled in |
| 16 | Empty state | Card, two buttons, three steps | "Last 30 days" select | The standard This week / Last week / This month / Custom filter |
| 17 | Phone | Tabs, date filter, 2×2 cards, Accept all, pills, row cards, Upload button | Balances, "Active" and "Due" chips on the account cards (Roam has no live balance) | "Statement up to …" + **Upload** on each account card, as on desktop |

**Plan status:** Round 2 done, nothing missing from the screens. Build can start once the owner sends a real card statement and a Sagicor statement with spending (§9); step 1 (accounts, upload, saving lines) can start without them using the Sagicor PDF layout already supported.

## 11. Build notes (10 Dec, Rev 2)
Built on branch `bank-and-cards` (not committed yet).
- Database: `supabase/migrations/20261210140623_bank_and_cards.sql` (4 tables + summary and match-pool functions). Dry run on production rolled back cleanly.
- Readers and sorting: `packages/finance-core/src/bankStatementLines.ts`, `bankStatementSort.ts` (27 tests).
- Server: `supabase/functions/_fleet-server/bank_cards_routes.ts` on fleet-ops (15 routes). "Record expense" goes through the Expense Hub create route.
- Screens: `apps/fleet/src/components/business-finance/bank-cards/` (4 tabs, panel, dialogs, upload steps). The old Bank Deposits page files were removed; every action they had is kept (Confirm, Enter amount, Edit, Undo, Show older weeks, Save IDs).
- Overview: new row "N card and bank payments are not recorded yet"; buttons now say "Open Bank & Cards".
- Additions beyond Stitch: "It's other business income" button (money in), status "Income", and "Where did it go?" on transfers.
- Money in from drivers (10 Dec): "A driver paid me" links the line to the driver's logged payment (settlement collect, link_type driver_payment) or logs it once as a Bank Transfer then links it — never income, never counted twice. "Cash I lodged" = status transfer, link_type cash_lodged (own money moving; left out of totals).
- Code review (high): 10 findings, all fixed (https-only file links, stuck "pending" lines, deposits step, empty uploads, link wording, and 5 small ones).
- Deferred: BC-09 (expected deposit weeks summed in the database instead of the browser). The Deposits tab still uses the old browser sums so Settlements and the Overview keep agreeing.
- Linking a bill does not pay it: an unpaid bill must still be paid in Expense Hub.
- Go-live fix: the fleet schema isn't exposed to the database API, so the server reads the new tables through `public.fleet_*` views (migration `20261210143401_bank_and_cards_views`), like every other fleet table.
