# Gas card balances and spending, kept up to date (Fleet + Fleet Admin)

Rev 3, 24 Dec 2026. Live since 24 Dec 2026 (#200, #201). §11 is the desktop page in tabs and the wait setting. Rev 2 adds DSH's second opinion (`Documents/dsh-fleet-gas-card-daily-review.md`, GC-01 to GC-14), each checked against the code and live data (read-only). Builds on `jaa-pull.md` and `dominion-jaa.md` §17.

## Where we stopped
All of §7 is live. Left: the first full update from the real JAA. Real balances, receipts and card numbers stay out of this file: the repo is public.
- The owner turned the daily update on (24 Dec).
- JAA names the Vehicle Balance file "Company Vehicles V2"; the first real update stopped on that, fixed in #201.

## 1. Goal
On Fuel Cards, fleets see: (1) what is left on each card, (2) the total left on their account, (3) spending on each card and in total, updated at least daily. Roam signs in to JAA by itself with a saved login made only for this. Fleets never see JAA or the login.

## 2. What JAA has (seen 23 Dec 2026, company 00002920)
| Need | Report | Seen |
|---|---|---|
| Account total | Company Balance | Credit; warning limit |
| Each card | Vehicle Balance | Card, plate, status; budget, used, left and reset period, for Total and Fuel |
| Spending | Company Transactions, standard CSV | 39 lines from 23 Sep: 28 approved (25 fills, 3 fees), 11 refused |
| Top-ups | Company Payments | Date, receipt number, amount, status; 6 since 23 Sep |

- All four were read by script in the signed-in tab: open the report, post its own form with Run Report, read its CSV link. Not proven: signing in and doing this from the database.
- Cards hold no money. The account is one pot; a card has spending limits. A Total budget can be 0 while the card is being used, so **a 0 budget means that limit isn't set**.

**Standard CSV, seen:** `CARD_CODE` (starts with the 8-digit company code), `LICENSE_NUMBER`, `TRANS_DATE_2` (`09/24/2026 08:09:23`), `RECEIPT_NUMBER` (the ZZ number; fees have their own long number), `VENDOR_NAME`, `DRIVER_NAME`, `RESPONSE`, `MILEAGE`, `FUEL_TYPE`, `AMOUNT`, `FUEL_QUANTITY`, `FUEL_AMOUNT`. No driver number. A refused line carries its asked amount as fuel. Confirmed on real rows: times are 24-hour and no two columns share a name.

## 3. The old balance was wrong
- Every top-up was added, but fuel was only taken off for months with a loaded statement and the current month.
- One December top-up and the 1 December card fee weren't in Roam.
- Opening + payments − fills − JAA's fees matches JAA's own total to the cent on live data (checked read-only).
- Week recon's "left on the card" had the same fault its own way.

## 4. Money rules
1. **One balance, worked out in one database function** (GC-01). Opening + top-ups − approved fills − card charges, from the opening date on. Fuel Cards, Fleet Admin's fleet balances, week recon's card check and the business balance sheet all read it. It counts fills, not statement months, so a late line for a finished month is included.
2. **Opening:** one per fleet, with a date, its own record (never a top-up). Today's one fleet: 1 Nov 2026. Earlier top-ups and statements are history only. A fleet that joins later opens at 0.
3. **Top-ups** (GC-02): JAA's payment is the record, keyed by receipt, with one or more fleet shares that must add up to it. While only one fleet has Roam cards, it gets the whole payment by itself. With more, the payment waits for staff to share it out. A top-up saved from Bank & Cards is linked one-to-one to a payment; one with no payment yet shows as "On its way" and isn't in the balance; it stops showing once payments nobody claimed cover it, or after two weeks. Two equal payments are never merged. A payment JAA cancels comes off, even when its reversal is listed beside it. If JAA corrects an amount, a one-fleet payment takes the new amount and a shared one waits for staff again.
4. **Approved only** (GC-05): a line is a fill only if `RESPONSE` starts with `APPR`. Today's code counts any refusal it doesn't recognise as fuel; fix it for every import. Every response seen so far fits this rule.
5. **Anything unusual is held for staff, not guessed** (GC-04): a negative amount or unknown kind. Today a negative would be turned into spending. None has been seen, so no refund engine is built.
6. **Card moved between fleets** (GC-03): keep dated card-to-fleet history; a line belongs to the fleet that had the card at that moment.
7. **Left on a card** (GC-10), worked out on the server: the smallest of each limit that is set, the fleet's total and JAA's account total, never below 0. If the account is what limits it: "Limited by the account". Staff alone see JAA's total.
8. **Check against JAA** (GC-12) after every update: all fleets' balances = JAA's total + JAA's card fees since opening − card charges billed to fleets. A difference is shown to staff with the amount. After a pull or upload by hand there is no verdict until the next update.
9. **Jamaica time** decides today, this week and this month (GC-07). Today's code uses UTC, so from 7 pm it is a day ahead.

## 5. Updates
- **One run = one sign-in, then four reports in a fixed order**: Transactions, Payments, Vehicle Balance, Company Balance (last, so it is the newest). About 14 page loads; Dominion's five took 17 seconds.
- **Own code and records** (GC-11): own Vault secret, settings, runs, lock and job name; nothing shared with Dominion's live ones except small helpers that hold no login. Whole run under 110 seconds, each page under 15. Files over the size limit are refused.
- **Dates:** from the 1st of last month until today, every time. Small file, catches late lines and card fees, and leaves no gaps. The duplicate key keeps each line once.
- **All or nothing** (GC-14): the new balance and "Updated" time show only when the whole run has saved. Otherwise the last good numbers stay with their time. Before the first good run: "Not updated yet", never J$0. A key claimed by a run that died is freed by the next run; today such a line would be lost for good.
- **Driver matching moves to the server** (GC-08); today it runs only while the staff page is open. Driver comes from who held the card, never from JAA's driver name. Closed weeks are skipped and flagged as now.
- **"Statement received"** is set only for finished weeks and only in the same step that completes the run (GC-09).
- **Schedule:** starts at once a day; after a clean week, three a day. **Update now:** at most every 30 minutes and 6 a day. One lock across schedule, button, reader and upload.
- **Password:** tried once per run. Refused = schedule off until a new login is saved.
- **Before the schedule goes on:** JAA's yes, in writing, that Roam may sign in automatically and how often. Ask too for a view-only login: this one also shows Card Adjustment and Account Update. The code can only open the login page and the four reports.

**Who** (GC-13)
| | Save login, Update now, JAA's total and fees | One fleet's account |
|---|---|---|
| platform_owner, superadmin (two-step sign-in) | Yes | Yes |
| Other Roam staff | No | No |
| Fleet users with fuel access | No | Their own only |

The existing statement, fee and fleet-balance routes are open to support and analyst staff today; they get the same guard.

## 6. Screens
**Fleet, Fuel Cards** (desktop and phone): Fuel money left, Spent today, This week, This month; "Updated 2:05 PM". Each card: left and its limit, this week, last used; open it for its fills. Card charges and Last top-up move to Statements. Amber note when money is low.

**Fleet Admin, Gas cards:** JAA settings (login, schedule, alert), Update now, JAA's total against the fleets' sum, payments to share out, held lines, update log.

## 7. Build order
1. **Balance:** opening, payments, one function, every reader moved to it. Checked against JAA's total plus §4 rule 8.
2. **Import:** standard CSV reader, approved-only rule, held lines, card history, freed keys, server driver matching. Old uploads still pass.
3. **Sign-in and four reports**, against the pretend JAA, then one real run when the owner saves the login.
4. Fleet Admin screens, then Fleet screens.
5. Every scenario on the test copy: DSH's 14 groups plus the usual states.
6. Code review, owner tries it, live. Schedule on after JAA's yes.

Upload and the browser reader stay. Whether to remove the reader is decided later.

## 8. Not taken from the review
- **Five-minute run problem** (GC-11): a run is cut off at 110 seconds, so it can't still be fetching at five minutes. No heartbeat needed.
- **Matching is five hours off** (GC-08): both sides are read with the same clock, so plain date and time pairs compare correctly. A driver log saved with a time zone would not; covered by a test.
- **Corrections in the next open period for late lines** (GC-09): the balance counts them by itself, and closed weeks already have "waiting in week recon".
- **Leave out automatic top-ups and Update now**: kept. JAA receipts with fleet shares remove the risk, and Update now is how the first real run is tried.

Not included: topping up or changing limits from Roam, other card companies, the driver app.

## 9. Card fee (owner, 24 Dec 2026)
- **The fleet pays Roam's own fee per card a month** (for example J$500). It is the only fee a fleet sees, as "Card charges".
- **Roam pays JAA's fee** (J$404.80 today) out of it. JAA already takes it from the account by itself. Fleets never see this amount or what Roam keeps.
- The fee is a setting for staff with a start month. A change applies from that month on and never rewrites past months; today's code applies the current price to every past month, so this must be built.
- One charge per card per month, on the 1st, for each month the card is active.
- The difference between Roam's fee and JAA's is what Roam keeps; staff see it named that way.
- Start: 1 Nov 2026, the opening date, unless the owner says otherwise.
- If JAA's fee ever goes above Roam's, staff get an alert.

**Who can change a Roam card:** a card number that starts with Roam's company code is Roam's, whatever else the request says. Only Roam staff add one, or turn one off or on (an off card has no monthly charge). The fleet can still say who drives with it, or mark it lost.

## 10. Checks (24 Dec 2026)
- `supabase/tests/gas_card_balance_checks.sql` (also in CI).
- `TESTCOPY_SLOT=b pnpm check:gas-cards`: 19 update scenarios and 18 screen scenarios, against a pretend JAA.
- `e2e/gas-cards-page-scenarios.cjs`: the older pull and upload scenarios, moved to the new layout.
- `TESTCOPY_SLOT=b pnpm check:jaa-pull`: the 50 pull scenarios. The staff reader's test build now accepts all three test copies.
- Can't run on the test copy: signing in to the real JAA site. The first Update now after go-live is that check.

## 11. Desktop page in tabs, and the wait setting (24 Dec 2026)
**For:** Roam staff see the money at once and find any other part in one click. Desktop and tablet only; the phone keeps its own screens.

| Tab | Link | Holds |
|---|---|---|
| Overview | `/admin/gas-cards` | Money with JAA, lines waiting for staff, Fleets' money, Payments to JAA |
| History | `/history` | Updates from JAA, Imports |
| By hand | `/by-hand` | Pull or upload, its progress and result, Pull log, Pull settings |
| Settings | `/setup` | JAA login, update times, the wait, Card fee |

Every older link (`/login`, `/fee`, `/imports` and so on) opens the tab that holds that part.

**Removed, merged and why**
- "Waiting for you" when nothing waits: an empty card in the middle of the page. The count is on the Overview tab.
- The three numbers and the picture on the pull card: New fills and Weeks are in the pull's result, Waiting is on Overview.
- The fixed 30-minute wait and 6 updates a day: staff choose the wait (none to 1 hour) on the JAA login card. The daily times never waited.

**Improved:** the money card says when it updates by itself; a pull running or stopped is announced on the other tabs.
