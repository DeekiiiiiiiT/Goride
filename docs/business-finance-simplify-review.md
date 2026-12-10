# Business Finance: Overview + Expense Hub simplify review

**Rev 3 · 2026-12-10 · Build round 1 (server) done, not live; Rev 2 Stitch check below**

Scope: Roam Fleet → Business Finance → **Overview** (`apps/fleet/src/components/business-finance/`) and **Expense Hub** (`…/business-finance/expense-hub/`).

This is a new review. The October money audit (`BUSINESS_FINANCE_OVERVIEW_EXPENSE_HUB_AUDIT.md`, Rev 12, closed) checked the numbers. This review checks whether the pages are usable and simple.

How it was checked:
- Code read end to end.
- Live edge logs for 09:17–09:19 UTC on 10 Dec, the minute of the owner's "Loading business finance…" screenshot.
- Read-only database counts (org `8cfa606a…`, last 90 days only).

---

## 1. Why Overview sits on "Loading business finance…"

Live log from the owner's load (09:17:42 → 09:18:03 UTC, about **21 seconds**):

| # | Call (in order, each waits for the one before) | Result |
|---|---|---|
| 1 | `fleet-core/ledger/canonical-events`, 200 rows per page | **11 pages, one after another** (2,057 ledger rows in 90 days) |
| 2 | Same ledger read, filtered to `payout_bank` | 200 |
| 3 | `fleet-bank-confirms`, `drivers` | 200 |
| 4 | `fleet-pay/driver-financial-periods`, once per driver | 200 for the driver with weeks; **500 for the 2 drivers with no weeks yet** (`[DFP] list error: rebuild wrote 0 weeks`) |
| 5 | `fleet-fuel/fuel-reconciliation/periods-health` | 200, but **about 7 s** |
| 6 | `ledger/indrive-wallet/fleet`, `fleet-ops/business-finance/week-read` | 200 |
| 7 | `ledger/fleet-summary` | **500: "Range too large — narrow the dates"**. The default "Last 90 days" is longer than this route allows. |

The whole ledger read ran **twice at once**: each page shows up twice in the log. The bundle's query key includes the time zone and service-line scope, and one of those changes value once after the page opens. That starts a second full load, and "Loading" shows again.

Findings:

- **BF-01 (fix):** the page shows nothing until about 10 separate server reads finish one after another. Each tab should load only its own data.
- **BF-02 (fix):** the app downloads every raw ledger row (up to 8,000; anything past that is dropped without warning) and adds them up in the browser (`fetchBusinessFinanceBundle.ts`, `expensesSnapshot.ts:11`, `businessFinancePnL.ts`). This breaks the CLAUDE.md rule "the database adds up; the app asks for the answer". Fix: one server route returns the totals already added up.
- **BF-03 (fix):** a driver with no weeks yet makes the driver-periods route return 500 ("rebuild wrote 0 weeks", `driver_financial_periods.ts:2191`).
  - Live: 1 driver has 48 weeks and loads. The other 2 have no weeks and fail, so every load shows the yellow "incomplete" banner.
  - Fix: a driver with no weeks gets an empty list (200), not an error. The same route feeds **Driver Settlements**.
  - *Rev 2 correction:* Rev 1 said all 3 drivers failed. BF-05 doubled the log lines.
- **BF-04 (fix):** `ledger/fleet-summary` refuses the page's own default range. That is why "Ledgers" always shows as incomplete and the "statement adds up" check fails.
- **BF-05 (fix):** the query key changes once after the page opens, so everything loads twice (see the doubled log lines).
- **BF-06 (closed, wrong):** *Rev 3:* the lock (`lockSealedFinanceWeeks`) is only called from `recon_worker.ts:615` at week close, never from the `week-read` GET. Nothing to fix.

## 2. Overview page: every item

Data path for everything in this table, unless the row says otherwise: `useBusinessFinanceBundle` → `fetchBusinessFinanceBundle` → the calls in section 1.

| Item | Source | Works? | Verdict |
|---|---|---|---|
| Header + **Refresh** | refetches the bundle | yes, but reloads everything | keep |
| Yellow "incomplete data" banner | errors collected during the load | shows every time (BF-03/04) | simplify: one plain line per broken source |
| **Last 90 days / This week / Last week / This month** | `periodRange.ts` | yes | simplify: keep **This week / Last week / This month** only. 90 days is the slowest and breaks fleet-summary. |
| **Month picker** | `PeriodToolbar.tsx:117` | yes | remove (same job as This month and the From/To dates) |
| **Week periods** picker | `PeriodToolbar.tsx:141` | yes | remove (same job as This week / Last week; Week Reconciliation already picks weeks) |
| **From / To dates + Clear** | `PeriodToolbar.tsx:152` | yes. Needs both dates before it does anything. | keep as one "Custom" date range |
| Tab **Overview** › "Does this week agree?" | `agreementChecks` (finance-core) | mostly red because of BF-03/04 | remove. Week Reconciliation owns this check. |
| Overview › **Money in** (gross, bank received/expected, cash collected, cash held, "Owed by driver (overpaid Oct 12)") | ledger + bank confirms + driver periods | cash rows marked incomplete (BF-03). The label still hard-codes "Oct 12". | simplify into the 4 headline cards in section 5. Fix the hard-coded label. |
| Overview › **Money out** (12 rows: fuel, fuel charged to company, platform fees, commission, *other income*, tolls, maintenance, fixed, other, payouts, written off) | ledger sums in the browser | works but noisy. "Other income" is listed under money **out**. | simplify to 5 lines: Fuel, Tolls, Maintenance, Fixed costs, Other. Move Other income to Money in. |
| Overview › **Transfers** (bank → InDrive wallet, tag top-up, courier in/out, Open InDrive Wallet) | indrive-wallet + week-read | yes | remove (InDrive Wallet page shows this) |
| Overview › **Profit health** (costs % of gross) | P&L | yes | merge into the Profit card |
| Overview › **Risk flags** (needs statement, high cash drivers, tag tolls missing, fuel fills missing, wallet short) | toll nightly + fuel health + wallet | yes, but "missing (all time)" ignores the date filter | simplify into one "Needs your attention" list with a button per item |
| Tab **Profit & Loss** + Accrual/Cash buttons | `PnLTab.tsx` from browser sums | works, but BF-02/03 | keep, with numbers from the server. Drop Accrual/Cash (owner runs one basis). |
| Tab **Cash & Bank** › Platform bank (expected / received / variance) | payout_bank ledger + bank confirms | yes | remove (Bank Deposits page) |
| Cash & Bank › Driver cash receivable + top debtors | driver periods | partly missing (BF-03) | remove (Driver Settlements) |
| Cash & Bank › Bank → InDrive wallet | wallet | yes | remove (InDrive Wallet page) |
| Cash & Bank › Business payments (bank/card vs cash) | ledger | yes | remove (low value) |
| Cash & Bank › **Owed to owner** card + Mark repaid | `fleet-fuel /fuel/owed-to-owner` | yes (separate call) | keep: move to Overview "Needs your attention" |
| Tab **Expenses** (category cards, table, Open Expense Hub, Sync historical, Log expense dialog) | same ledger rows | same screen as Expense Hub Overview | remove the tab; Expense Hub is the expense page |
| Tab **Budgets** (budget vs actual, Save) | `GET/PUT /budgets` → old KV store (`budget:*`, 4 rows) | works, rarely used | remove for now (add back later on a real table if wanted) |
| Tab **Driver Balances** | driver periods | partly missing (BF-03) | remove (Driver Settlements owns this) |
| Tab **Workbench** › Home / Approvals / Settlement / Export packs | `getTransactions(limit 500)` + bundle | Approvals reads the old `transaction:` queue, not Expense Hub's. Settlement copies Driver Settlements. Export packs are CSVs of the tabs above. | remove the tab. Approvals live in Expense Hub. Keep one **Download CSV** button on P&L. |

## 3. Expense Hub page: every item

Detailed map from a helper pass; file:line references were checked.

**EH-01 (fix, biggest):** the app sends Expense Hub calls to **fleet-core** (`services/expenseHubService.ts:19` uses `API_ENDPOINTS.financial`, which is `/fleet-core`). The Hub routes were moved to **fleet-ops** in September (`register_residual_monolith_routes.tsx:296,551` "RETIRED … live on fleet-ops"; mounted in `fleet-ops/src/main.ts:27`). The fleet-core bundle has no `/expense-hub/*` routes except `vendors/request`. Expected effect:
- The flag check fails, so the page is read-only.
- KPI strip, Spend chart, Register, Approvals and Recurring all show errors.
- The New expense button is hidden.

One signed-in call to `fleet-core/expense-hub/flag` will confirm it (the logs only had unsigned 401 test calls). Fix: point `expenseHubService` at `API_ENDPOINTS.fleetOps`.

| Item | Source | Works? | Verdict |
|---|---|---|---|
| Header, Refresh, period toolbar | same toolbar as Overview | only the Overview tab follows the dates | simplify to This week / Last week / This month / Custom. Apply them to every tab. |
| Tab **Overview** › KPI strip (Posted, Paid, Pending, Overdue, Active rules) | `GET /expense-hub/summary` (EH-01) | broken (EH-01) | keep 3: **Spent**, **Waiting approval**, **Overdue** |
| Overview › Spend over time chart (Spread/As-paid, grain) | `/spend-breakdown` (EH-01) | broken. On error the skeleton spins forever next to the message (`ExpenseHubSpendOverTime.tsx:145`). | simplify: one bar chart by week, no lens toggle |
| Overview › Fuel / Tolls / Maintenance cards | ledger rows, then overwritten by spend-breakdown | two sources for one number | keep as small link cards ("Open Fuel" etc.), totals from the server |
| Overview › Expenses by category | same | same | keep (one list) |
| Overview › raw Expense detail table | every ledger row, no paging | slow, duplicate of Ledgers | remove (Register is the list) |
| Overview › **Sync historical** | `POST /ledger/canonical-backfill` | admin repair tool | remove from owner screen |
| Overview › **Log expense** dialog | `POST /transactions` → old KV `transaction:` | works, but a **second way** to add an expense that skips approvals | remove; one **New expense** button (wizard) |
| Tab **Register** (status chips, vehicle, search, pager, row → Detail) | `GET /documents` (EH-01); paged in memory on the edge | broken (EH-01); no date filter | keep, fix |
| **New expense** wizard (details, vendor, category, allocation to cars, Save draft / Submit / Paid now) | `POST /documents` → KV + ledger + `svc_post_expense_bill` | broken (EH-01). A missing `svc_*` RPC is treated as success (EH:72-84). | keep, fix. Make the 3 save buttons 2: **Save draft** and **Submit**. Receipt = upload, not a pasted URL. |
| "Request Jamaica vendor" dialog | `POST /vendors/request` (exists on fleet-core) | works | keep |
| Tab **Approvals** (queue, filters, Approve, Reject + reason) | `/documents?status=submitted`, limit 100 | broken (EH-01); more than 100 are cut | keep, fix |
| **Detail** dialog (5 tabs: Overview, Allocation, Approval, Payments, Audit; Record payment, Submit, Void) | `/documents/:id`; reads every org's payment, journal and audit rows | broken (EH-01) | simplify to 1 scrolling panel: summary, cars, history, buttons |
| Tab **Recurring** (rules list, Pause/Resume/End, Edit, Renew, Rule detail, New rule builder + fitness tiers) | `/rules*` (EH-01) | broken (EH-01) | keep, fix; the builder stays 2 steps |
| `ExpenseHubVendors.tsx` (912 lines), bulk-add / category hooks | not rendered; bulk add always throws; category edit always 403 | dead | remove |
| Edge reads use `kv.getByPrefix` (all orgs), then filter by org in memory | `expense_hub_routes.ts` | slow; no date range at the database | fix (org + date at the query) |

## 4. Repeats of other Business Finance pages

| On Overview / Expense Hub | Already on |
|---|---|
| Platform bank expected vs received, "Needs statement" | **Bank Deposits** |
| "Does this week agree?", week status | **Week Reconciliation** |
| Driver Balances tab, cash held / top debtors, Workbench › Settlement | **Driver Settlements** |
| Raw expense detail table, Workbench export | **Ledgers** |
| Transfers, wallet short | **InDrive Wallet** |
| BF › Expenses tab, Workbench › Approvals, Log expense dialog | **Expense Hub** |

## 5. Proposed simple layout

**Overview** (one page, no tabs; This week / Last week / This month / Custom):
1. Four headline cards: **Money in** · **Money out** · **Profit** (with cost % of gross) · **Cash still with drivers**.
2. **Money out by type**: Fuel, Tolls, Maintenance, Fixed costs, Other. Each row opens its own page.
3. **Needs your attention**: weeks waiting for a bank statement, fuel fills missing, tag tolls missing, drivers short on InDrive, company owes the owner (Mark repaid). Each row has one button to the page that fixes it.
4. **Profit & Loss** as a fold-open section, with one **Download CSV** button.
5. One server call returns all of this (totals added up in the database).

**Expense Hub** (3 tabs: Expenses · Approvals · Recurring):
- Top: Spent / Waiting approval / Overdue, plus one **New expense** button.
- Expenses: category list + weekly bar chart, then the register list (search, status, car).
- Approvals: the queue with Approve / Reject.
- Recurring: the rules list + New rule.
- One detail panel for a single expense.

## 6. Next step

Write a Stitch prompt (`docs/stitch/business-finance-simple-fleet-prompt.txt`) in the standard format: FIRST PASTE (brand, principles, Screen 1 Overview, Screen 2 Overview mobile), then one SCREEN block each for:
- Expense Hub Expenses
- Approvals
- Recurring
- Expense detail
- New expense (2 steps)
- the empty, loading and error states

Use the modern wording. After that comes the build round with the fixes above (BF-01…06, EH-01). Run a code review before anything goes live.

---

## 7. READ FIRST: the Stitch screen is the spec (Rev 2)

Screens: `docs/stitch/business-finance-simple/<screen>/code.html` + `screen.png` (21 screens, copied from the owner's export on 10 Dec). Design system: `docs/stitch/business-finance-simple/roam_fleet_business_finance/DESIGN.md`. Prompt: `docs/stitch/business-finance-simple-fleet-prompt.txt`.

**Who wins:**

| Topic | Winner |
|---|---|
| Layout, styling, wording, spacing | Stitch HTML |
| Data, logic, permissions, what a button does | This review |
| App frame (top nav, dark bar) | The real app frame. Stitch drew a shorter nav; ignore it. |
| Made-up page content behind dialogs | Ignored. The real page sits behind every dialog. |

**Port rules:**
- Same structure and classes. Copy the text word for word and swap only the sample values.
- Content changes only through the Keep / Drop / Add list below.
- Proof: `node scripts/stitch-fidelity.mjs --report` at 100% for these rows, plus side-by-side Stitch PNG vs live screenshots.

## 8. Round 2: screens vs plan (Keep / Drop / Add)

**Applies to every screen:**
- **Fix:** the date filter is always exactly "This week / Last week / This month / Custom", selected part indigo. Screens 4, 5 and 19 drew other parts.
- **Fix:** "waiting" is always amber: the Approvals count bubble, Waiting approval chips and numbers, the attention count chip and the renew note. Stitch drew these red, indigo or lavender on screens 2, 7, 15, 20 and 21.
- **Fix:** every action is a labelled button. These were drawn as plain links or icon-only:
  - the "Review" / "Upload" text on Screen 3
  - the quick picks on Screen 5
  - the "×" without "Close" on Screen 18

| # | Screen | Keep | Drop | Add / Fix |
|---|---|---|---|---|
| 1 | Overview, last week | everything as drawn, incl. "Total J$41,250" in the category header | — | — |
| 2 | Expense Hub, Expenses | as drawn | — | amber waiting chips + bubble |
| 3 | P&L open | the statement exactly as drawn; "Total" header | the 2 made-up attention rows and red "2 items" chip | Screen 1's attention rows, category icons, Open buttons, Open Expense Hub, prompt order |
| 4 | Loading + failed card | per-card shimmer; error only on the cash card with "Try again" | "Today" | "Last week" in the filter |
| 5 | Custom dates | 2 calendars, range colours, "Quick select" heading | made-up page behind; "Last 30 days" | quick picks as secondary buttons |
| 6 | Mark repaid | as drawn; unticking updates the total and disables the button | — | supports a partial list (`markFuelOwedToOwnerRepaid(entryIds)` already takes ids) |
| 7 | Approvals | rows, Approve / Reject | instant "Approved/Rejected" text swap | Reject opens Screen 8; receipt = a small real thumbnail of the receipt; amber bubble |
| 8 | Reject dialog | as drawn | — | — |
| 9 | Detail side panel | as drawn, incl. receipt file name + "Uploaded Fri 4 Dec" | — | upload stores the file name and date |
| 10 | Record payment | as drawn | — | — |
| 11 | Void dialog | as drawn | — | — |
| 12 | New expense step 1 | "PNG, JPG, or PDF up to 10 MB" | Fuel and Tolls in the category list (they come only from the Fuel and Toll pages: one source) | real hub categories; page grows instead of inner scrolling; upload enforces type and 10 MB |
| 13 | New expense step 2 | as drawn | — | — |
| 14 | Vendor not listed | fields | serif font; stale "Step 1 of 3" backdrop | Inter; all 14 parishes |
| 15 | Recurring | as drawn, incl. search placeholder | date filter (rules are not date-bound; this tab hides it) | amber renew note + bubble; "End" in danger style |
| 16 | Recurring step 1 | as drawn, incl. "Applies to" | — | — |
| 17 | Recurring step 2 | as drawn | — | — |
| 18 | End bill | as drawn | — | "Close ×" button |
| 19 | Empty state | the empty card and button | "Total expenses / Pending approval / Bills recorded"; the mini app-screenshot | "Spent / Waiting approval / Overdue" in muted J$0/0/0; header icon + muted line; dates under the filter; a simple receipt-and-car illustration |
| 20 | Phone Overview | 2 × 2 cards; P&L card with "Net margin 57% · J$55,150" | the 5 made-up attention rows; indigo first button; wrong category amounts | Screen 1's rows (all secondary, full width), sample amounts, category icons + Open buttons, amber chip |
| 21 | Phone Expense Hub | labelled "+ New expense" pill button | — | amber waiting chips + bubble + number; "3 cars" box on Car wash |

No screen asks for new data the plan doesn't already have. The plan closes with Rev 2.

## 9. Build order (each round: build → its tests → local check)

1. **Server** (fleet-ops + one migration; SQL pasted by the owner; the logbook line goes in the pasted SQL only):
   - `GET /business-finance/summary?from&to`: a database function adds up the ledger by org and date and returns the Overview numbers, attention counts and P&L lines (BF-01/02).
   - BF-03: empty list (200) for a driver with no weeks.
   - BF-04: fleet-summary stops being read by Business Finance.
   - ~~BF-06~~ dropped (Rev 3: the lock already runs only at week close).
   - EH-01: Expense Hub calls fleet-ops.
   - Hub reads filtered by org and date at the query; a missing `svc_*` RPC fails loudly.
   - Receipt upload to R2 (file name + date, PNG/JPG/PDF up to 10 MB).
2. **Overview screens** 1, 3, 4, 5, 6, 20: one card = one query, a stable query key (BF-05). Old tabs removed per section 2's list; the shared DateFilter replaces PeriodToolbar.
3. **Expense Hub screens** 2, 7–19, 21. Old Detail dialog, Log expense, Sync historical and ExpenseHubVendors removed.
4. **Proof:**
   - fidelity 100%
   - vitest for the changed screens
   - `/code-review` with fixes
   - side-by-side screenshots on localhost:3001
   - then the owner says when it goes live

**Done tests:**
- Overview shows numbers within 3 seconds for "Last week".
- No call returns 500 on load.
- Every Expense Hub tab loads, with New expense visible.
- An expense added, approved, paid and voided shows up correctly in the Expense Hub totals and the Overview Money out.

## 10. Build log (Rev 3)

Round 1, server. Built in C:/Roam/Goride, not committed, not live.

| Item | What changed | Where |
|---|---|---|
| BF-01/02 | New database function adds up the ledger for one company and date range (max 400 days). One answer for the Overview, no raw rows in the edge. Dry-run on live data 10 Dec: 90 days = 2,050 rows; InDrive fees J$5,729.94 match the InDrive Wallet page. | `supabase/migrations/20261210101418_business_finance_totals.sql` |
| BF-01/02 | `GET fleet-ops/business-finance/summary?from&to[&scope]` → Money in, Money out by type, profit before driver pay, fleet profit, cash still with drivers, bank weeks. Same maths as the old browser P&L. | `business_finance_week_read.ts`, `packages/finance-core/src/businessFinanceSummary.ts` (+ 8 tests, pass) |
| BF-03 | A driver with no weeks yet gets an empty list (200), not a 500. Other rebuild failures still error. | `driver_financial_periods.ts` (`DRIVER_HAS_NO_WEEKS`), `driver_financial_period_controller.tsx` |
| EH-01 | Expense Hub calls fleet-ops, where its routes live. Vendor requests stay on fleet-core. | `apps/fleet/src/services/expenseHubService.ts` |
| Hub reads | Every Hub list asks the database for one company's rows (`kv.getByPrefixForOrg`, fleet tables by `organization_id`). Live check: 0 Hub rows without a company, so nothing is lost. | `kv_store.tsx`, `expense_hub_routes.ts` |
| Hub writes | A missing `svc_post_expense_bill` / `svc_record_expense_payment` / `svc_void_expense_bill` is now an error, not a silent success. All three exist live. | `expense_hub_routes.ts` |
| Receipts | Uses the existing R2 `/upload`. Bills keep `receipts: [{url, fileName, uploadedAt}]` (max 10), and the links also go into `evidenceUrls`. | `expense_hub_routes.ts`, `packages/types/src/expenseHub.ts` |
| BF-04 | The new Overview never calls `ledger/fleet-summary`. | screens |

Type check: no new errors in the changed edge files (the remaining ones were there before).

Round 2, Overview screens (1, 3, 4, 5, 6, 20). Built, not committed, not live.

| Item | What changed | Where |
|---|---|---|
| Page | One page, no tabs: header + date filter + Refresh, 4 cards, Where the money went, Needs your attention, Profit & Loss fold-open with Download CSV. Old tabs removed as listed in §2 (their files are left unused). | `apps/fleet/src/components/business-finance/BusinessFinancePage.tsx`, `simple/BusinessFinanceOverview.tsx` |
| BF-05 | One query per card/row; keys = dates + company + scope only. Each attention row loads, fails and retries on its own. | `simple/useOverviewData.ts` |
| Date filter | This week / Last week / This month / Custom (two-month picker, quick picks as buttons). | `simple/DateFilter.tsx` |
| Mark repaid | In-page dialog; untick fills to repay part of the list. | `simple/MarkRepaidDialog.tsx` |
| Open Approvals | New page alias `expense-hub-approvals` opens Expense Hub on Approvals. | `apps/fleet/src/App.tsx` |
| Proof | Fidelity FP201, FP203–FP206, FP220 at 100% (`node scripts/stitch-fidelity.mjs --report`). FP206's dialog sits outside `<main>` in the Stitch file, so its text is checked by eye. Tests: `simple/bfUi.test.ts` (5 pass), finance-core summary (8 pass). Typecheck: no errors in new files. | |

Owner SQL to paste: `docs/business_finance_totals_LIVE_apply.sql` (function + logbook line). Until it is pasted and fleet-ops is deployed, the new Overview cards show "Couldn't load…".

Round 3, Expense Hub screens (2, 7–19, 21) + checks. Built, not committed, not live.

- New hub in `apps/fleet/src/components/business-finance/simple/hub/`; `ExpenseHubPage.tsx` now renders it (same props). Old hub files left unused.
- Server: `GET expense-hub/documents` takes `startYmd`/`endYmd` and `status=overdue` (overdue bills always stay in range).
- Removed per this review: Log expense dialog, Sync historical, raw ledger table, Accrual toggle; payment methods 6 → 3 (old values still show); new recurring bills are monthly / 3-monthly / yearly, all-day (existing bills keep theirs). Approvals and Waiting/Overdue counts cover all dates.
- Code review (high, --fix): 5 findings, all fixed — Custom picker past December, KV company filter now keeps unstamped rows like before, Custom range capped at 400 days, bank-week cache key, driver weeks found by `organization_id`.
- Proof: fidelity FP201–FP221 all 100%, `node scripts/stitch-fidelity.mjs` exit 0; vitest 64/64 (business-finance + hub contract tests) and finance-core 8/8; no type errors in new/changed files.
- Not done: side-by-side screenshots on localhost:3001 — the Overview needs the SQL pasted and fleet-ops deployed first, or its cards show "Couldn't load…".

To go live: paste `docs/business_finance_totals_LIVE_apply.sql`; deploy fleet-ops (summary route, Hub reads, receipts, documents filter), fleet-core and fleet-pay (driver weeks fix, `kv_store.tsx`). This checkout also holds another session's uncommitted fleet-admin edits in shared `_fleet-server` files, so deploy from a clean copy of these changes only.
