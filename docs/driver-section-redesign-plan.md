# Driver section — redesign plan

**Roam Fleet → Drivers list (`/drivers`) and one driver's page (`/drivers/<id>`, every tab, sub-tab and pop-up).**
Written 13 Dec 2026 by the product manager, from `docs/driver-section-ux-findings.md` (six expert reviews, R-01 to R-62), read against the code in `apps/fleet/src/components/drivers/` and the shared pieces it names.

**What this document is.** The one plan a designer and a builder can follow without guessing. It says what every screen, tab, button and pop-up looks like and does after the redesign, which plain bugs must land first, which findings are not live bugs, the exact words to use, the click targets, the screens to design in Stitch, and the tests that prove it is done.

**What this document is not.** No code, no Stitch prompts, no builder prompts, no SQL. No change to any other file.

---

## How to read this

- **R-01 … R-62** are the redesign items from Part 3 of the findings file. Every one is covered, and section 13 is the coverage table that proves it.
- **B-01 … B-27** are the plain bugs from Part 1. They are kept separate (section 11) and are **not** redesigned.
- **Part 2** (not live bugs) is left out, except the four real parts the findings file names (section 12).
- **Words** in **bold** are the screen's words and must appear on screen exactly (for example **Fleet owes**, **Settlement week**, **Log cash**). Section 4.3 is the word list.
- **Clicks** mean presses of a control that change the screen or start an action. Opening a menu counts. Typing and pressing the final Save / Confirm do not. Section 10 is the target table.
- Shared components keep their names in code (`MetricCard`, `Tabs`, `Progress`, `PeriodWeekDropdown`, `ResponsiveDialog`). This plan talks about what people see.

---

## 1. Goal

**Make the Drivers list answer "who needs me today, and how is each driver doing?" at a glance, and make one driver's page the single place to check, pay, correct and update that driver — on a phone as well as a desktop — without changing a single data connection or route.**

Who it is for: fleet owners and fleet managers in Roam Fleet (Dominion and the apps outside these four are not touched). The problem it removes: today the list hides the numbers it already loads, the driver's page hides money behind jargon and raw IDs, three of its tabs break on a phone, and a failure looks like "J$0.00" or "Great job".

---

## 2. Today

### 2.1 The list — `/drivers`

`apps/fleet/src/components/drivers/DriversPage.tsx` (1,868 lines).

- Title **Drivers**, subtitle "Manage fleet drivers, track performance, and monitor earnings." Header buttons **Invite driver** and **Add Driver**. Workforce **Drivers / Couriers** switch only when both lines are on.
- Filter row: an **All** pill, then **Status**, **Tier**, **Performance** pills, **Pending invites**, **Overdue notes (N)**, **Views**, **Export**; search reads **Search Drivers**.
- Table columns: checkbox, **Driver**, **Status**, **Tier**, **Vehicle**, actions. No earnings, trips or acceptance column — although `totalEarnings`, `totalTrips` and `acceptanceRate` are already loaded for every row.
- Page size is a constant 10; the **10 rows / 20 rows / 50 rows** picker has no handler.
- Search, filters, page and the chosen saved view live only in component state — reload or Back loses them, and filtering from page 2 shows **No drivers found matching your criteria.**
- Empty and no-match share one string; there is no error UI (toasts only); the state and tier badges fall back to Bronze colours; the phone card drops the **Dispatch blocked** chip.
- Row menu: **View Analysis** (same as the eye icon), **View History** (no handler at all), **Remove from Fleet**.
- No `data-testid` on this page. Nothing here shows whether the numbers are loading or failed.

### 2.2 The driver page shell — `/drivers/<id>`

`DriverDetail.tsx`, `DriverDetailToolbar.tsx`, `DriverDetailHeader.tsx`, `DriverDetailTabs.tsx`.

- Tabs: **Overview, Financials, Activity** (only when the `driver_activity` module is on), **Service Quality, Cash Wallet, Profile**. At 390 px the last two run off-screen and the whole page scrolls sideways.
- Toolbar: **Back to Drivers**, platform filter, time filter, week picker (only on Overview), a stethoscope icon that opens raw JSON, **Add note**.
- Header: raw **ID: a7e50001-…**, **Uber UUID**, **InDrive UUID**, **TERMINATED** in pulsing red capitals, tier falling back to **BRONZE**, licence expiry that can be a day off.
- Every tab is lazy-loaded behind one grey skeleton; the Activity tab has no placeholder when the module is off, so a deep link shows a blank page.

### 2.3 The six tabs

| Tab | File | Today |
|---|---|---|
| Overview | `tabs/DriverOverviewTab.tsx`, `OverviewMetricsGrid.tsx`, `DistanceByPlatform.tsx` | Terminated and "Ledger Integrity Gap" banners; 5 cards in 3 columns with an empty cell; earnings and cash pop-ups describing `ledger_event:*` and `payments_driver.csv`; distance legend says **Rider Cx**, **Unavail**; no inline error; no 44 px targets. |
| Financials | `tabs/DriverFinancialsTab.tsx`, `FinancialSubTabs.tsx`, `DriverEarningsHistory.tsx`, `DriverExpensesHistory.tsx`, `DriverPayoutHistory.tsx`, `SettlementSummaryView.tsx`, `SettlementPeriodDetail.tsx`, `PayoutPeriodDetail.tsx` | Five sub-tabs that wrap to three rows on a phone and paint over the period chip; a second **Financials period** picker; a 13-column table whose header and rows are two separate tables, so columns don't line up; jargon (**Ledger Gross**, **True Settlement**, **Net Take-Home**, **1. 2. 3. Bottom line**, **SSOT**); Payout weekly/monthly loading looks like "no data". |
| Activity | `tabs/DriverActivityTab.tsx` | The best-built tab: real placeholders, **Try again**, "…" instead of 0, an honest **Data as of** footer, filters in the URL. Export fails silently; a second period picker; a deep link with the module off is blank. |
| Service Quality | `tabs/DriverServiceQualityTab.tsx` | **Acceptance Rate** is computed from completed ÷ trips (it is the completion rate); **Target: >85%**; **No cancelled trips in this period. Great job!**; rows show an 8-character trip id; 5 cards in 3 columns; no error state. |
| Cash Wallet | `tabs/DriverCashWalletTab.tsx`, `WeeklySettlementView.tsx`, `CashWalletWeekDetail.tsx` | A 600 px grid in `overflow-hidden` — on a phone the **Amount** column and the row menu are off-screen; three names for the same money (**Driver owes**, **Cash still owed**, **Cash still held**); green money buttons next to indigo primaries; **Record Payout** silently disabled; a warning about "server update is deployed"; no loading or error state. |
| Profile | `tabs/DriverProfileTab.tsx` | Read-only licence card with **no** way to update it, though the copy says to; **Assign to (user id)** as free text; **Add note** does not put the cursor in the box; document preview has no loading, no error and no PDF; read-only fields look editable; the home-address search races itself. |

### 2.4 The pop-ups

`AddDriverModal` (+ 3 steps), `LogCashPaymentModal`, `RecordPayoutModal`, `CashWriteOffModal`, `DriverDetailModals` (undo/delete, diagnostic), `DashboardAssignVehicleDialog`, the remove-from-fleet dialog, invite and pending-invite panels (`components/workforce/WorkforceInvitePanel.tsx`), the save-view dialog, the document preview, and the period/week picker.

Most already follow the good patterns in "Keep these"; the gaps are Escape and focus return, wording that names the wrong thing (**Something is still open**, "Record Payout", "Delete Transaction?"), and one dead dialog (**Claim Existing Driver** — nothing opens it).

### 2.5 What is already good (and must stay)

The findings' "Keep these" list (section 14) — real **Saving…** states, no double submit, typed work kept on failure, honest "…" and "—" in Activity, the link-carried period, the phone list's cards and 44 px controls, the week picker's size, the remove pop-up's blocker list and name typing, never colour alone, chart text versions, the spacing rhythm, and "Record payout" explaining it is not cash collected.

---

## 3. Users and permissions

Everything on these screens belongs to **one fleet organisation** and is filtered to it server-side; nothing on this plan changes that.

| Role | Sees Drivers in the nav? | What they can do on these screens |
|---|---|---|
| **fleet_owner** | Yes | Everything: add/invite, edit, bulk status, notes, verify documents, log cash, write off, pay driver, verify/edit/delete entries, remove from fleet, export, repair ledger, diagnose. |
| **fleet_manager** | Yes | Everything except **Remove from fleet** (`workforce.remove`), **repair ledger / diagnostics** (`data.backfill`) and settings. |
| **fleet_accountant** | No (`nav.drivers` not granted) | Can read `drivers.view` through other desks, but the Drivers page is not in their nav. |
| **fleet_viewer** | No | Dashboard, maintenance, reports, recon and inventory only. |

Gates kept exactly as they are today (they are facts of the app, not design choices):

- Page: `nav.drivers`.
- **Invite driver** and **Add driver**: `drivers.create`.
- Bulk **Set active / Set inactive**, note composer, document verify, home address, licence update: `drivers.edit`.
- **Log cash**, **Write off cash**, **Pay driver**, verify/edit/delete an entry: `transactions.edit` (also inside `PermissionGate`).
- **Export** and **Export selected**: `transactions.export` or `drivers.view`.
- **Remove from fleet**: `workforce.remove`, and the server re-checks the blockers and needs the typed name for an open account.
- **Repair ledgers** and the support "Check trips and money match" tool: `data.backfill` (repair also allows `transactions.edit`).
- Activity tab: module `driver_activity`, fail-closed (on only when exactly `true`).

When someone has the page but not an action, the action is **hidden**, not shown-and-dead. The one exception is a disabled money button, which must say why (R-34).

---

## 4. Rules that apply to every screen

These are not per-screen decisions; they are the house rules of this redesign, and each screen below references them instead of repeating them.

### 4.1 The four states of every block (R-07)

Every block that loads data — list, card, table, pop-up, detail sheet — has four visible states, and nothing else:

1. **Loading.** Grey placeholder shapes the same size and shape as the real content. Never `J$0.00`, `0 hours`, `No activity`, `No drivers`, or **Great job** while loading. Screen readers hear **Loading drivers…** (or "Loading cash…", "Loading notes…") from an `aria-live="polite"` region that is also the container's `aria-busy` state.
2. **Loaded.** The real content, money as `J$5,836.20`.
3. **Empty (only when the data really is empty).** One plain sentence and, where there is a next action, one button. No "Great job", no advice that does not fit.
4. **Failed.** **Couldn't load {the thing} — Try again** in the block's own space, with a **Try again** button, and **dashes** where numbers would be. The rest of the page keeps working. Never a toast alone, never zeros.

One failed block never blanks its neighbours. A failed page-wide load keeps the header, tabs and toolbar, and shows the failed block where the content would be.

### 4.2 Connection, week changes and motion

- **Offline (R-08).** One calm banner under the toolbar on every screen, phones included: **You're offline. Showing what was last loaded.** When the connection returns it becomes **Back online. Try again** with a Try again button that reloads the failed blocks only. It never covers the toolbar and never repeats per block.
- **Changing the week (R-09).** Keep the old numbers on screen at 60 % opacity with a small **Updating…** note beside the week label until the new week arrives. Never replace content with placeholders because the week changed.
- **Motion (R-11).** One short 0.2 s fade when a screen loads. Nothing pulses for ever. When the phone or computer asks for reduced motion, nothing animates at all — the fade becomes instant.

### 4.3 Words (R-62)

Use the findings' glossary exactly, in every tab, button, chip, toast and empty state.

| Thing | Use | Never |
|---|---|---|
| A person on the roster | **Driver** | asset, resource, profile |
| Driving permit | **Licence** (one spelling) | License |
| Cash the driver still has | **Cash still held** | outstanding cash, cash collected, cash with driver |
| Cash handed in | **Cash returned** | cash logged, cash received |
| Fleet pays the driver | **Pay driver** (the record is a *payout*) | Record Payout, Net Take-Home |
| Company forgives cash | **Write off cash** (record: *write-off*) | Write Off |
| Money the fleet owes | **Fleet owes** | net payout owed |
| Money the driver owes | **Driver owes** | fleet cash cut |
| Monday–Sunday | **Settlement week** | pay week, financials period |
| Week label | **Nov 2 – Nov 8, 2026** | ISO dates, hyphen |
| Licence problem | **Dispatch blocked** / **Licence expired** | TERMINATED, blocker |
| No car | **Unassigned** | no vehicle |
| Notes to chase | **Follow-ups due** | overdue notes |
| Filter presets | **Saved views** | views, filter views |
| Tier | **Gold / Silver / Bronze / Diamond / Platinum** | GOLD, SILVER |
| Money | **J$5,836.20** | $5,836.20, 5836.2 |
| Logging cash | **Log cash** | Log Cash Payment, Log New Payment |

Added by this plan, one meaning each, built only from the words above:

| Thing | Use | Never |
|---|---|---|
| Money from trips before deductions | **Fare** | Ledger Gross, Gross fare, trip revenue |
| The driver's cut of fare | **Driver's share** | Driver Share, Net Payout |
| Fuel taken off the driver's share | **Fuel** | Fuel Deduction, fuel deduction line |
| Net after cash returns | **Who owes whom** | True Settlement, Settlement, Amount Due, Open Balance |
| The list of money entries | **Payments log** | Transaction Ledger, Financial Records |
| The week table | **Settlements** | Weekly Settlements, weekly settlement summary |
| Bank/wire line | **Bank paid** | Bank Settled, Transfers to Bank |
| A record of a fix, a verify or a payout | **Audit trail** | activity log, ops events |
| Matching import vs our books | **Match** / **Doesn't match** | SSOT, ledger gross, period projection |
| The pop-up that corrects a licence | **Update licence** | edit compliance |

Rules that follow: sentence case on every button (**Add driver**, **Pay driver**, **Log cash**, **Write off cash**); money as **J$5,836.20** with a true minus sign for negatives (**−J$21.40**); week ranges use an en dash (**Nov 2 – Nov 8, 2026**); "…" not "..."; paging reads **Page 1 of 1** with **Previous** and **Next**; every error says what to do next; export messages name the file and use plain column names; no internal codes on screen (`ledger_event:*`, `payments_driver.csv`, `payout_cash`, `fare_earning`, `driver_financial_periods`, `data drift`).

### 4.4 Look, colour and size (R-56 to R-61)

- **Focus (R-56).** Every button, link, input, select, tick-box and menu row shows a 2 px indigo ring with a 2 px offset when it has keyboard focus, in both themes. Never removed.
- **Dark mode (R-57).** One surface scale in one colour family: page darkest, cards one step lighter, raised rows and pop-ups one step lighter again. The driver header card uses the card surface, never the page surface.
- **Primary buttons (R-58).** Indigo fill, **white** text, in both themes. Never dark text on indigo.
- **Contrast (R-59).** Every piece of text reaches at least 4.5:1 (large text 3:1) in both themes — including grey small print, the green **Licence clear** badge, the green **Clear** label and the paused filter.
- **Targets (R-06).** Every control is at least 44 × 44 px on phones (36 px desktop for icon buttons, 44 px visual hit area). Tick-boxes stay normal size with a 44 px tap area around them — they never become a big grey square. Row actions, week buttons, **Verify**, the row menu and the pager all follow this.
- **Text size (R-61).** At 200 % text the phone cards and the pager wrap and grow; nothing is cut off or overlapped.
- **Labels (R-60).** Every filter has a fixed name — **Filter by status**, **Filter by tier**, **Filter by performance**, **Search drivers**, **Filter by platform**, **Select settlement week** — and avatar photos are marked as decoration (`alt=""`), because the name is already written next to them.
- **Spacing (kept).** 8 px grid; 24 px between blocks; 24 px card padding; 16 px gaps; 44 px minimum height for controls.

### 4.5 One tab style, one money style

- **Main tabs** keep the pill strip. **All sub-tabs** (Financials, Cash Wallet, Profile) use one shared style: a 44 px row of text tabs with an indigo underline on the selected one, scrollable on its own on phones, clearly visible in dark mode. Never three styles in one flow (R-04).
- **Money.** Every money figure uses even-width digits and is right-aligned under its heading. The card **title is the heading**, not the number. Tabular numerals everywhere, two decimals, `J$` (R-30).
- **Charts.** Every chart keeps a text version for screen readers (the Earnings donut and the Time donut already have one and keep it; the Distance chart gets one).

---

## 5. Screens

Every screen below is described as it looks and behaves **after** the redesign. Where a control already exists, it keeps its job and its data; only its look, words, size or state handling change. "Unchanged" lists what must not move.

### 5.1 Drivers list — `/drivers`

**Layout, top to bottom.** Page header; filter bar; a saved-view chip with a × to clear it (only when a view is applied); bulk bar (only when rows are ticked); table; pager.

**Page header.**
- Title **Drivers** (28 px bold), subtitle **Manage fleet drivers, track performance, and monitor earnings.** — now true, because earnings are on screen.
- Right: **Pending invites (2)** (outline, count only when > 0), **Invite driver** (outline), **Add driver** (indigo primary, white text). All three keep their current jobs and dialogs.

**Filter bar.** One line on desktop, two lines below 1280 px (filters, then search), one column on phones. Every control is the same height (40 px) and the same shape. The selected filter is shown in the one accent (indigo), never black or white.

| Control | Options / words | What it does |
|---|---|---|
| **Status** | **All statuses**, **Active**, **Needs attention**, **Inactive** | Filters the table; sets `?status=`; goes back to page 1. First option reads **All statuses** (R-16). |
| **Tier** | **All tiers**, **Platinum**, **Diamond**, **Gold**, **Silver**, **Bronze** | Filters; Diamond is now selectable (B-06); sets `?tier=`; page 1. |
| **Performance** | **All performance**, **High performers**, **At risk** | Same rule as today; sets `?performance=`; page 1. |
| **Follow-ups due (3)** | toggle pill, only when the count is above 0 | Shows only drivers with a follow-up due; the count is in the label; sets `?followUps=1`; page 1. Renamed from **Overdue notes** (R-62). |
| **Saved views** | bookmark icon + **Saved views** | Opens the saved-views menu (5.1.3). |
| **Search** | placeholder **Search by name, phone or email**, a clear (×) button when text is present | Finds name, phone, email **and licence number** (B-21). Debounced 250 ms. Sets `?search=`; page 1 (B-03). Has the name **Search drivers** (R-60). |
| **Export** | download icon + **Export** | Downloads the current filtered list as CSV with plain column names, and shows **Exported 42 drivers to drivers-2026-12-13.csv** (R-62). |

**5.1.1 The table.** A real `<table>` with a sticky header; the actions column is pinned to the right edge when the table scrolls sideways (R-18). Row height 56 px; the whole row is a link to the driver with a visible focus ring; the row's own controls stop the click.

| # | Column | Content after redesign |
|---|---|---|
| 1 | Tick-box | 44 px tap area; header tick-box selects the page, with the same three states as today. |
| 2 | **Driver** | Avatar (decorative), name (14 px semibold), the "on phone" fuel chip when present; phone (12 px mono); one 12 px line in slate-600 (not 10 px grey, R-19): **Licence TC000107919 · Expires 30 Mar 2027**. "Since" is dropped from the row (R-19). |
| 3 | **Status** | The word chip (**Active**, **Needs attention**, **Inactive**) plus, when true, **Dispatch blocked — licence expired** (R-20 language) and **3 follow-ups due** (count with words, not a bare number). Never colour alone. |
| 4 | **Tier** | The one shared tier badge (5.1.4), normal case, narrower column (R-13, R-26). |
| 5 | **Vehicle** | The existing dropdown: plate + thumbnail when assigned, **Unassigned** in grey when not; menu **Assign vehicle** / **Assign another vehicle**, **Unassign vehicle**. Takes the leftover width (R-13). |
| 6 | **Earnings (this period)** | `J$93,462.40`, right-aligned, tabular digits. It is also a link: pressing it opens the driver's Cash Wallet on the settlement week that produced it, with a name like "Open this week's cash for Andre Campbell" (R-13, and the one-click week job in section 10). |
| 7 | **Trips** | Count for the period, right-aligned, `—` when the driver has no trips. |
| 8 | **Acceptance** | `92%` when the rate is known, `—` when it is not, right-aligned. Never computed from completed ÷ trips. |
| 9 | Actions | See below; pinned right (R-18). |

Below 1280 px, **Trips** and **Acceptance** move to one small line under the driver's phone (**24 trips · 92% accepted**) so no column is cut and nothing is lost. The table never scrolls the page sideways.

**5.1.2 Row actions.** Three controls, every one with a name a screen reader can read (R-18):

| Control | Accessible name | What it does |
|---|---|---|
| Eye | **Open Andre Campbell** | Opens the driver page (same as the row). |
| Note | **Add a note for Andre Campbell** | Opens the small **Add note** pop-up (5.9.11) without leaving the list (R-22). |
| ⋮ | **More actions for Andre Campbell** | Opens the row menu below. |

Row menu (R-22, R-54, B-01):

| Item | What it does |
|---|---|
| **Open driver** | The driver page, Overview. (Renamed from **View Analysis**; the item stays, R-22.) |
| **This week** | Cash Wallet, **Settlements** view, the driver's current settlement week already chosen (the old **View History** item, renamed and now working, B-01). |
| **Log cash** | **Log cash** pop-up with the driver and the settlement week already filled in (R-54). |
| **Pay driver** | **Pay driver** pop-up with the week already filled in; when nothing is owed the button is disabled with **Nothing owed this week** (R-34, R-54). |
| **Add note** | The small **Add note** pop-up (R-22). |
| — separator — | |
| **Remove from fleet** | The existing remove pop-up (5.9.14), only for people with `workforce.remove`. |

**5.1.3 Saved views (R-21, B-13).** The menu lists each view by name with a delete (bin) button named **Delete At-risk Active**. Deleting is instant but shows **View deleted · Undo** for six seconds; Undo puts it back. Empty menu says **No saved views yet**. Last item is **Save current filters…**.

The save dialog is titled **Save view**, explains **Saves status, tier, performance, follow-ups due and search.**, has a **View name** field (placeholder **e.g. At-risk Active**) and **Cancel** / **Save view**. Applying a view restores all five things, including tier and search (B-13), and goes to page 1.

The words **Saved views** are used everywhere (menu, dialog, docs, toasts) and nowhere is it called views, filter views or segments.

**5.1.4 The tier badge (one component, R-26).** Normal case, one word, a fixed colour per tier in both themes: **Platinum** slate-800 fill with white text; **Diamond** sky-100 fill with sky-800 text; **Gold** amber-100 with amber-800; **Silver** slate-100 with slate-700; **Bronze** orange-100 with orange-800. An unknown tier reads **Tier not set** in the Silver style and is logged for data clean-up; it never masquerades as Bronze. The same badge is used in the list, the page header and every tab (fixes B-05's visible disagreement together with the one-source rule in 5.2.2).

**5.1.5 Bulk actions (R-12, R-14).** Ticking a row slides in a 48 px bar above the table: **3 selected**, **Export selected**, **Set active**, **Set inactive**, **Clear**. Every bulk status change asks first: **Set 3 drivers to Inactive? They stop getting trips.** with **Cancel** / **Set inactive** (danger styling for inactive, primary for active). While it runs: **Updating 12 of 40…** in the bar with a progress bar. When it ends: **Updated 31, 9 failed — Try again** with a **Try again** that retries only the 9; the list keeps the failed rows ticked. The bar is reachable by keyboard and its buttons are 44 px.

**5.1.6 Pager (R-61, R-62, B-02).** Left: **Showing 1–10 of 42 drivers**. Right: **Rows per page** picker (**10**, **20**, **50**) that actually changes the page size (B-02), then **Page 1 of 5**, **Previous**, **Next**. At 200 % text the whole footer wraps onto two lines instead of cutting anything. With no results it reads **Showing 0 of 0** and the buttons are disabled.

**5.1.7 States.**

- **Loading.** Header, filters and table frame stay; ten grey rows the same height as real rows, an `aria-live` **Loading drivers…**, and the pager showing **Loading…** where counts go.
- **Empty fleet.** In the table area, icon + **No drivers yet** + **Invite driver** (and **Add driver** for people with `drivers.create`). Column headers stay in place (R-17).
- **No match.** Icon + **No drivers match "zzz"** (the typed words; "status = Inactive" when a filter is the cause) + **Clear search** and **Clear all filters** (R-17).
- **Failed.** In the table area: **Couldn't load drivers — Try again**, with the filter bar still usable and dashes where counts would be. If only the numbers failed, the rows still show with `—` in Earnings / Trips / Acceptance and one line above the table: **Some numbers didn't load — Try again** (R-07, replaces the old false zeros in B-04).
- **Offline.** The shared banner (4.2). Cached rows stay, with the banner.

**5.1.8 Phone (< 768 px).** The title comes from the app header. One card per driver, the chosen page size, same data as the row:

- Line 1: name + status chip; line 2: phone; line 3: **Licence TC000107919 · Expires 30 Mar 2027**; then **Dispatch blocked — licence expired** and **3 follow-ups due** chips (R-20 — the phone now shows what desktop shows).
- Tier badge; then one line **J$93,462.40 · 24 trips · 92% accepted** with the amount as the link to the week.
- Vehicle row (existing dropdown) with 44 px height.
- Bottom row: tick-box (44 px), **Add note** (44 px), ⋮ (44 px) with the same menu.
- Cards wrap at 200 % text; nothing truncates the amount (R-61).

**5.1.9 URL (R-15).** The list keeps its place in the address: `?search=`, `?status=`, `?tier=`, `?performance=`, `?followUps=1`, `?page=`, `?pageSize=`, `?view=<saved view id>`. Reload, copy-link and Back all return the same list, and `?workforce=couriers` keeps working as today. A bad `?page=99` clamps to the last page with a one-line note.

**Unchanged.** `GET /drivers/roster` and the enrichment load; the Couriers tab (only its shared switch fixes, B-20/B-25/B-26); the vehicle dropdown's actions and dialogs; invite and pending-invite panels; permissions; every route that already existed.

### 5.2 One driver's page — shell (`/drivers/<id>`)

**5.2.1 Toolbar (R-05, R-43).** One wrapping row under the app header, all controls 40 px tall:

| Order | Control | Behaviour after redesign |
|---|---|---|
| 1 | **← Back to drivers** | Goes back to the list. It uses the browser's own Back when the previous entry is the list, so the browser Back button never bounces you back into the driver (B-09). |
| 2 | Platform filter | Always shows its words (**All platforms** / **Uber, InDrive**); proper tick-box menu items a screen reader can read (R-48); on tabs where it changes nothing it is shown paused with the note **Applies to Overview and Service Quality only** (R-42). |
| 3 | Time filter | Always shows its words (**All day**, **Morning**, **Afternoon**, **Night**, **6:00 PM – 6:00 AM**) at every width; paused with the same note off Overview. Choosing **Custom** changes nothing until **Apply** is pressed (B-14). |
| 4 | Settlement week picker | One picker for the whole page, on **every** tab, showing the week as **Nov 2 – Nov 8, 2026** and writing `?from=&to=` as today. This replaces the duplicate per-tab pickers (R-04, R-49). |
| 5 | **Add note** | Opens the small **Add note** pop-up with the cursor already in the box (R-22, R-41). |

The stethoscope / raw-JSON diagnostic leaves this toolbar entirely (R-43, see 5.2.4).

**5.2.2 Header (R-23, R-24, R-25).**

- Avatar (decorative), name (24 px bold), status chip. Inactive reads **Inactive** — calm rose, no pulse, no capitals (R-24). Next to it, when true, **Dispatch blocked — licence expired**.
- Identity line: **Account ID …900003** with a copy button (the short last six characters are shown; the full id is copied). The **ID: uuid**, **Uber UUID** and **InDrive UUID** lines are gone (R-23). The platform ids stay in the data and in exports.
- **Vehicle** with the car's plate, and the plate is a link to that vehicle's page (R-27). **Member since** on one line (no wrapping oddity, R-23).
- **Licence** line: **Licence TC000107919 · Expires 30 Mar 2027**, one date source for header and Profile (B-18); when expired, **Licence expired** in rose.
- Right column (three columns **only** at ≥ 1280 px, two below): fuel policy select (unchanged), one shared tier badge, **Total trips** (kept data), **Trips this period**, **Rating** — the number in amber-700 (4.5:1) with the star still bright (R-25); loading shows a grey bar, never a fake value.
- **Inactive banner** (Overview, but written here because it belongs to the driver): **This driver is inactive. Collect and switch off their fuel card. Any cash they still hold can still be logged and settled here.** Calm rose, no pulsing icon (R-24).
- The tier comes from **one** source computed once for the page and passed to the header, the list and Financials; while it loads it shows a grey bar, and it never falls back to **BRONZE** (B-05).

**5.2.3 Tabs (R-01, R-04, R-49).** One strip under the header: **Overview**, **Financials**, **Activity** (only when the module is on), **Service Quality**, **Cash Wallet**, **Profile**.

- The strip scrolls on its own horizontally on phones; tabs are 44 px tall; the selected tab is scrolled into view when the page opens; the page itself never scrolls sideways (R-01).
- Each tab keeps its own address: `/drivers/<id>/financial`, `/…/activity`, `/…/quality`, `/…/wallet`, `/…/profile`, and `/drivers/<id>` is Overview. Sub-tabs get their own address too (5.4, 5.8).
- Deep-linking a hidden **Activity** tab rewrites the address to `/drivers/<id>` and shows Overview, instead of a blank page (B-11, B-27).

**5.2.4 The page actions menu (R-27, R-43, R-54, R-55).** A ⋮ button at the right of the header, named **More actions for Andre Campbell**.

| Item | Seen by | Does |
|---|---|---|
| **Assign car** | `drivers.edit` | The same assign-vehicle pop-up the list uses, with the driver already chosen (R-27). |
| **Remove from fleet** | `workforce.remove` | The same remove pop-up (5.9.14), danger styling, Escape closes (R-27). |
| **Add note** | `drivers.edit` | The note pop-up. |
| **Check trips and money match** | `data.backfill` only | The old Trip ↔ Ledger diagnostic, moved out of the manager's toolbar (R-43): it runs, shows a plain sentence (**All 214 completed trips have a fare entry, and the money matches** or **38 trips have no money recorded**), and keeps **Show raw data** for support, plus **Copy**. |
| **Support tools** label | — | Groups the last item; ordinary managers never see it. |

**5.2.5 Browser tab title (R-55).** **Andre Campbell · Drivers · Roam Fleet** on the driver page; **Drivers · Roam Fleet** on the list; **Financials · Andre Campbell · Roam Fleet** on a tab. A **Skip to content** link is the first thing a keyboard reaches on every page and jumps to the main region (R-55). The top navigation and the phone bottom section bar get different names — **Main** and **Section** — so a screen reader can tell them apart (R-55, A11Y-16).

### 5.3 Overview tab

**Layout.** Inactive banner (when inactive); integrity banner (when it applies); five cards with no empty cell; distance card.

**5.3.1 Integrity banner (R-07, R-43).** Only when the ledger is incomplete: **38 completed trips have no money recorded** (with the per-platform detail behind **Details**), and **Repair** for people who may repair. The dev-style wording ("Ledger Integrity Gap Detected", "data drift") is gone. The result after a repair is one plain line: **Repaired 38 trips. Money now matches.** or **Couldn't repair — Try again.**

**5.3.2 The five cards (R-28, R-29, R-30, R-31).** Three columns; **Period earnings** spans two columns so the grid has no hole (R-29). Each card: title as the heading, the number under it right-aligned with tabular digits, one plain sentence, and an ⓘ outside the clickable area.

| Card | Number / words | The one sentence | Opens |
|---|---|---|---|
| **Period earnings** (or **Today's earnings**) | `J$93,462.40`, trend vs the previous period | **Fare from completed trips in this period.** | **Period earnings — breakdown** pop-up (5.9.1) |
| **Cash collected** | `J$21,480.00` | **Cash the passengers paid on these trips.** | **Cash collected — detail** pop-up (5.9.2) |
| **Km driven** | `412.6 km` | **Distance on this driver's trips.** | — (no pop-up) |
| **Time metrics** | donut with **412.50** centre and **Hours online** | **How the driver's online time was spent.** | — ; legend words **Waiting**, **To pickup**, **On trip**, **Unavailable** |
| **Tolls** | `J$1,240.00` | **Tolls charged to the driver this settlement week.** | — ; breakdown **Toll paid by tag**, **Toll credited**, **Toll paid in cash**, **Driver's own tolls** |

- Screen reader on a clickable card hears **Period earnings: J$5,519.63. Open breakdown.** (R-31); the ⓘ is a real button named **How this is worked out**, placed outside the card's clickable area (R-31).
- Every money figure is right-aligned under its heading, even-width digits (R-30).
- Loading: the card keeps its shape with a grey bar where the number goes. Failed: a dash and **Couldn't load — Try again** inside the card. Empty period: **No trips this period** instead of `J$0.00` (R-07).
- An empty platform inside a pop-up says **No Uber trips this period** (R-28).

**5.3.3 Distance card (R-28).** Title **Distance by platform**, one small column per platform with the brand dot, total right-aligned. Legend words: **Waiting**, **To pickup**, **On trip**, **Unavailable**, **Passenger cancelled**, **Driver cancelled**, **Failed delivery** — no **Rider Cx**, **Driver Cx** or **Unavail**. Each chart has a text version for screen readers and a **Table** toggle (kept rule). Empty platform: **No trips for this platform**.

**5.3.4 States.** Loading shows the shared skeleton; a failed block shows **Couldn't load this week — Try again** with dashes; the rest of the page and the tabs keep working. Changing the week dims the numbers and adds **Updating…** (R-09). Offline shows the banner (4.2).

**Unchanged.** The ledger-first money source, the trip fallback, the repair endpoint, the period in the URL, the donut and its screen-reader table, the distance chart data, the tabs' lazy loading.

### 5.4 Financials tab

**Layout.** The shared sub-tab style (44 px, scrollable, indigo underline), no second period picker (the toolbar's one week picker drives the tab), then the sub-tab's own content. Sub-tabs get addresses: `/drivers/<id>/financial/earnings`, `/expenses`, `/settlement`, `/payout`, `/reconciliation` (R-49); `/financial` opens **Earnings** as today.

**5.4.1 Earnings.** Two blocks:

- **Earnings by platform** (donut + list). Centre reads **Total earnings**; each platform row shows the amount and share; the accessible label stays. Empty: **No Uber trips this period**-style per platform, or **No completed trips this period** (R-28).
- **Earnings history** table, one real table with a sticky header. Columns, all kept, in plain words: **Week** (or **Day** / **Month**), **Trips**, **Earnings**, **Fare**, **Driver's share**, **Fleet's share**, **Tier**, **Paid out**, **Target %**. The **Ledger Gross** badge is gone from the title; **How is this worked out?** explains the source in one sentence (R-32). **Export history** keeps its CSV; the message names the file. **Daily / Weekly / Monthly** and **Show more history** stay. Rows are still selectable and still drive the quota line; the quota line uses plain words (**Target J$45,000 — 68 % reached**). Failed: **Couldn't load earnings history — Try again**, with a Retry inside the card; too-wide range still says **This range is too large — narrow the dates**.

**5.4.2 Expenses.** Three cards — **Expenses** (total + "N entries"), **Tolls** (matched/unmatched counts, **Charged to driver**, disputes), **Fuel** (with **Estimating pending weeks…** kept) — then the history card with the **Tolls / Fuel** switch. Columns, all kept, plain:

- Tolls: **Week**, **Total tolls**, **Tolls paid in cash**, **Tolls paid by tag**, **Toll status**, **Charged to driver**.
- Fuel: **Week**, **Fuel**, **Fleet fuel share**, **Gas card**, **Paid by driver**, **Driver fuel net**, **Fuel status**.

The `~J$` estimate marker stays (kept) but explains itself in one line: **Estimated until the week's fuel is confirmed.** Zero values show **J$0.00** when the entry exists and **—** when it doesn't — never `$0.00`. **Export expenses** keeps its CSV.

**5.4.3 Settlement.** Card **Settlements** (the week table) with three figures above it (R-32):

- **Fleet owes** — money the fleet must pay after fuel.
- **Cash still held** — cash the driver still has.
- **Who owes whom** — the net after cash is settled; negative is **Driver owes**.

The 13-column table becomes one real table with one header, fixed widths, a sticky header and horizontal scroll on tablets; on phones each week becomes a card (week + status, then the money lines in the same order). Every column is kept, renamed:

| Was | Now |
|---|---|
| Period | **Settlement week** |
| Driver Share | **Driver's share** |
| Fuel Deduction | **Fuel** |
| Charged to Driver | **Tolls charged to driver** |
| Net Payout | **Fleet owes** |
| Passenger Cash | **Cash from trips** |
| Bank Settled | **Bank paid** |
| Cash Returned | **Cash returned** |
| Fleet Fuel Credit | **Fuel credit** |
| Cash Toll Credit | **Toll credit** |
| Cash Still Held | **Cash still held** |
| Settlement | **Who owes whom** |
| Status | **Status** |

Status words in the table and in the sheet are now the same (R-62): **Settled**, **Fleet owes**, **Driver owes**, **With bank**, **Pending**, **No activity**, plus **Overpaid**. **Export CSV** stays. Rows still open **Settlement detail** (5.9.5). **Updating fuel…** stays.

**5.4.4 Payout.** Cards **Fleet owes**, **Fuel**, **Who owes whom** (R-32); the table keeps its columns under plain names: **Week**, **Driver's share**, **Fuel**, **Tolls charged to driver**, **Fleet owes**, **Cash still held**, **Who owes whom**, **Status**. Weekly / daily / monthly stays; the daily hint stays in plain words. Loading shows the shared skeleton in every mode (fixes the blank-looking weekly/monthly load). Rows still open **Payout detail** (5.9.6). **Export CSV** stays. The **est.** marker explains itself in one line.

**5.4.5 Reconciliation.** Two cards, plain words (R-32):

- **This settlement week** — **Unreimbursed tolls**, **Unmatched**, **Charged to driver**, **Fuel**; the scope toggle **This week / All time** now actually changes both cards (or is removed from the one it doesn't affect — the plan keeps one scope control that governs both).
- **Uber statement vs our records** — the import total, what we recorded, and a status in words: **Match**, **Doesn't match — difference J$412.00**, **Nothing to compare yet**; **Where this comes from** link for the technical note. No **SSOT**, no **period projection**, no **Ledger Gross**.

**States (all sub-tabs).** Loading uses the shared skeleton; failed uses **Couldn't load {that table} — Try again** inside the block; empty uses the words above; the week change dims with **Updating…** (R-07, R-09).

**Unchanged.** Every data source (`useDriverFinancialBundle`, weekly period rows, financial periods, `/drivers/:id/reconciliation`, bank confirms, earnings history paging), every export, every row's detail sheet and its maths, every sub-tab's query.

### 5.5 Activity tab

Kept almost exactly as it is — it is the model for the other tabs.

- **Period** now comes from the shared toolbar picker (R-04); the tab's own period control is removed, its URL behaviour kept (`?from=&to=`).
- Filters stay: **Service line**, **Status**, **Event type**, **Sort** — each with a visible name (R-60) and kept in the URL as today.
- **Export CSV**: while working the button says **Exporting…**; on success **Exported 1,204 events to activity-….csv**; on failure **Couldn't export — Try again** under the filter bar (R-10). Controls are never hidden by an error.
- Errors: the existing **Failed to load activity. {reason}** + **Try again**, the partial-lane message and the not-recorded bands stay (R-07, kept).
- Summary cards: 7 per row wrap to 2 columns on phones; loading shows **…**, a null value shows **—** (kept), and the cards never show 0 for "unknown".
- Timeline: day headers, markers, **still online**, **app stopped reporting**, durations, **Location hidden**, cluster buttons, keyboard j/k navigation and the row labels all stay.
- Motion: no pulsing; 0.2 s fade (R-11).
- The module-off case is handled in the shell (5.2.3), not here.

### 5.6 Service Quality tab

**Layout.** Four cards in two columns (no hole, R-29), then **Recent trip issues**. No separate period control (shared toolbar picker).

| Card | Value | Words | Target |
|---|---|---|---|
| **Rating** | `4.7` in amber-700 with the star | **Last 4 weeks**; per-platform breakdown when known | — |
| **Trips completed** | `92` | **92% of trips accepted** | **Target 95%** |
| **Trips accepted** | `100` | **Accepted 88% of offers** when the import has it, otherwise **Acceptance not imported yet** | — |
| **Cancellations** | `8` | **8% of trips accepted** | **Target under 5%** |

- The old **Acceptance Rate** card that actually showed completion is gone as a mislabel: the same two numbers now sit on **Trips completed** (the rate) and **Trips accepted** (the count), and acceptance is only shown when an import provides it (B-07, R-33).
- Progress bars carry their value and a name (**92% of trips accepted**, R-33, B-19); the bar colour follows the target, and the target words say **Target 95%** / **Target under 5%** with no **>** or **<** (R-33).
- **Recent trip issues** rows show the **date** first (not a trip id, R-33), then platform and pickup, then the **Cancelled** chip. Empty: **No cancelled trips in this period.** with the green tick — **Great job!** is gone (R-33).
- States: loading cards keep their shape; failed shows **Couldn't load service quality — Try again** with dashes (R-07); the list shows its own empty or failed line.
- Breakdown pop-ups keep their per-platform values; an unknown platform shows **—**.

**Unchanged.** The trip counts, the per-platform breakdown data, the 25-row cap, the card component and its accessibility.

### 5.7 Cash Wallet tab

**Layout.** Four money cards; the records switch; the selected view (week cards or payments log).

**5.7.1 The four cards (R-32, R-62).** Each is a heading, an amount and one plain sentence:

| Card | Amount | Sentence |
|---|---|---|
| **Driver owes** | `J$24,850.00` in rose when above zero | **Cash still held on the open weeks.** |
| **Fleet owes** | `J$8,140.00` in indigo when above zero | **Money to pay the driver for the open weeks.** |
| **Cash returned** | `J$156,200.00` | **Cash the driver has handed in and we have checked.** |
| **Awaiting bank clear** | `J$4,000.00` | **Bank and mobile transfers we haven't checked yet.** |

The third card used to read **Cash logged** — it now uses the glossary word **Cash returned**. The same figure is never called "cash still owed" and "cash still held" on two panels: the week card and the sheet both say **Cash still held** for what the driver has, and **Fleet owes** for what the fleet must pay.

**5.7.2 Records switch (R-38).** Heading **Cash records** on its own line (never crowded on a phone), then the two-option switch full width underneath: **Settlements** and **Payments log**, with the selected one in indigo. The choice is in the address: `?view=settlements` (default) and `?view=ledger` (the payments log keeps its existing key so old links still work, R-49).

**5.7.3 Settlements view.** One card per settlement week, newest first.

- Header: **Nov 2 – Nov 8, 2026** and a status chip — **Settled**, **Fleet owes**, **Driver owes**, **With driver**. The week label uses the en dash and the year (R-62).
- Under it: **14 cash trips · 22 trips** (kept) or **Reported through an import (22 trips)**.
- Money block: **Fleet owes** or **Cash still held** + amount + one line (**Money to pay the driver** / **Cash the driver still has**).
- Money lines: **Cash from trips**, **Cash returned**, **Written off**, **Paid to driver** (kept, renamed).
- Progress: **Payout progress** or **Cash cleared**, with a named progress bar (**62% of this week settled**) and the sentence **J$8,140.00 still to pay** or **62% · J$11,300.00 still to collect**.
- Buttons, in this order and with these styles (R-34): **Details** (quiet outline), then the one primary action for the week — **Pay driver** when the fleet owes, **Log cash** when the driver owes — then **Write off cash** as a danger outline (only when something is held), and **Log cash** as secondary when **Pay driver** is primary. Green is used only to mean settled.
- Empty: **No cash activity in this period.** (R-07 empty state, not an error).
- Loading: a week-card skeleton; a failed card says **Couldn't load this week — Try again**. No permanent "Loading cash position…" string.

**5.7.4 Payments log view.** Card title **Payments log**, one sentence: **Cash the driver handed in, write-offs, and money we paid out — by settlement week.** Two counted tabs: **Cash returned (18)** and **Bank transfers (6)** (first renamed for the glossary).

- **A real table** (R-38): **Date**, **Settlement week**, **Description**, **Method**, **Status**, **Amount** — six aligned columns, sticky header, group rows that span the full width and say **Nov 2 – Nov 8, 2026 · 4 entries · J$12,400.00**. The header and rows share one table and one set of widths (fixes B-23's blank Description/Status and the "Cash returned" under Method).
- **Phone (< 900 px): one card per entry** (R-02): line 1 date and week, line 2 description (with **Write-off** / **Payout** chips and **Ref: …**), line 3 method and status, amount right-aligned in bold. The amount is never clipped, and the row menu is always reachable.
- **Settlement week cell.** An entry with no week shows **Untagged** (write-offs and payouts) or a real button **Choose settlement week** on ordinary entries, which opens **Log cash** in edit mode with the week picker shown and focused — so "Untagged — Edit to tag" is no longer a dead end (C-03, R-36 wording rules).
- **Row actions (44 px, named):** **Verify this payment** (only pending, one press, button disabled while saving, row stays until the server confirms — B-12), and a ⋮ named **More actions for this payment** with **Edit**, **Undo write-off**, **Undo payout**, **Delete**. Destructive items are rose.
- **Log cash** primary button in the header, only with `transactions.edit`.
- Empty: **No cash returned or written off in this period.** / **No bank transfers in this period.** (kept, plain). The old amber note about a "server update being deployed" is gone (R-37).
- Status words: **Checked**, **Waiting to check**, **Failed** (kept meanings) — never colour alone.

**5.7.5 The right-hand action cards.**

- **Collect cash** card: **Cash still held on open weeks** + amount + **Log cash** (primary, 44 px, present only with permission — a view-only user sees the amount and no button).
- **Pay driver** card: **Fleet owes on open weeks** + amount + **After cash still held, fuel and tolls** + **Pay driver** (primary), disabled with the reason **Nothing owed this week** written under the button when the amount is below J$0.01 (R-34). No silent disabling.

**5.7.6 Week change and saving.** Changing the week keeps the old numbers at 60 % with **Updating…** (R-09). While a change is saving the button says **Saving…** and cannot be pressed twice (kept). A failed save says exactly **We couldn't save this cash. Try again. If it keeps failing, contact support.** (R-37) and keeps everything typed.

**5.7.7 The week detail sheet (R-36, R-38).** Opened by **Details**. Title **Cash detail**, week under it, then:

- Hero: **Fleet owes** or **Cash still held**, the amount, and one sentence: **Cash from trips, minus what came back, minus fuel and tolls.**
- **How this week adds up** (replaces "Why this cash is owed"): **Cash from trips** (+), **Tolls charged to driver** (+), **Cash returned** (−), **Fuel credit** (−), **Toll credit** (−), **Written off** (−), then **Cash still held** (bold), **Fleet owes** (−), **Paid to driver** (−), then **Who owes whom** with a plain sub-line (**Fleet pays the driver** / **Driver returns cash** / **Even**).
- Sections **Cash returned**, **Write-offs**, **Paid to driver**, each with its rows and its empty line (kept). Every bin is named (**Undo this write-off**, **Undo this payout**).
- Buttons in the section headers: **Write off cash** (danger outline) and **Pay driver** (primary) with the same disabled reasons.
- The sheet closes with Escape and returns focus to **Details** (R-47); the delete confirm inside it follows 5.9.10.

**Unchanged.** Every data source (transactions, wallet weeks, call-outstanding map, payout rows), the maths, the permissions, `?view=` deep links, and the existing test ids.

### 5.8 Profile tab

**Layout.** Home card; licence card; sub-tabs **Documents**, **Personal information**, **Notes** (shared sub-tab style, own addresses `/drivers/<id>/profile/documents`, `/personal`, `/notes`, R-49); then the sub-tab content.

**5.8.1 Home card.** **Home** with the sentence **Used for commute. Until this is set, those kilometres stay unexplained.** Search placeholder **Search a home address**; typing waits 250 ms, shows a spinner, ignores answers that arrive out of order (B-17), and shows **No addresses match** when there are none. Picking one saves and confirms **Home saved**; a failure says **Couldn't save the home address — Try again.** Read-only for people without `drivers.edit`.

**5.8.2 Licence card (R-39).** One card, plain words:

- Status: **Can drive** (green, with the word) or **Dispatch blocked — licence expired** (rose).
- **Expires 30 Mar 2027** (one date source, B-18) plus a cue: **Expired 4 days ago** / **Expires today** / **Renew within 21 days**.
- When expired: **This driver's licence has expired. They can't take trips until it's renewed.** and a primary **Update licence** button.
- **Update licence** opens a small pop-up (5.9.12): number, expiry date, photo, **Save**. The same button is shown when the licence is close to expiry.
- People without `drivers.edit` see the status and dates, and the button is not there.

**5.8.3 Documents.** Table **Documents** with columns **Document**, **Type**, **Status**, **Expiry**, **Actions** (kept). Rows show name, type, status chip with its word, expiry and expiry cue. Actions: **Preview** (eye, named **Preview licence front**) and **Verify** (named **Verify licence front**); Verify is disabled once verified, with **Verified** as the reason. Empty: **No documents on file for this driver.** The audit trail card stays under the table with plain heading **Audit trail** and its timeline; empty **No audit events yet.**

**5.8.4 Personal information.** Fields are **plain readable rows**, not greyed-out inputs, so they look read-only because they are (R-41): **Full name**, **Email**, **Phone**, **Driver ID**, **Licence number**, **Licence expiry**, then **Bank account** (name on account, bank, branch, account number, type). Account number stays masked without `drivers.edit`. Empty values read **Not set** (kept). No Save button, because nothing here is edited on this sub-tab; the licence is edited through **Update licence**.

**5.8.5 Notes (R-41).**

- Composer, only with `drivers.edit`: **Note** textarea (placeholder **Add a note…**), **Follow-up date (optional)**, **Assign to** — now a picker listing the fleet's people by name and email, not a free-text id box. **Add note** is disabled until there is text; the cursor is already in the note box when the pop-up or sub-tab opens (R-22, R-41).
- People without `drivers.edit` see one line where the composer was: **You can read notes but not add them. Ask an owner or manager.** (R-41).
- The list keeps its entries, date, author and follow-up line; follow-up dates show as **Follow-up 18 Dec 2026**, assignments show the person's name.
- Empty **No notes yet.**; loading skeleton; failed **Couldn't load notes — Try again.**

**Unchanged.** Documents and compliance data, the verify endpoint, audit trail, notes endpoint and fields, bank masking rule, permission gates, the home-address save path.

### 5.9 Pop-ups

Every pop-up in this section: opens focused on its first sensible control, closes with Escape and the X, returns focus to the button that opened it (R-47), traps Tab inside, never closes on a stray outside click when it holds typed work (a discard question is shown instead), and is a bottom drawer on phones (except the delete confirm, which stays a centred sheet). Buttons are 44 px on phones.

**5.9.1 Period earnings — breakdown.** Title **Period earnings — breakdown** (or **Today's earnings — breakdown**). One sentence: **Where this period's money came from.** Then sections **Fare**, **Platform fees**, **Tips**, **Adjustments from earlier weeks**, **Cash**, and **Total**; each section shows its amount and can expand. Platform rows use the platform's name and **No Uber trips this period** when empty. A **How is this worked out?** link opens one plain paragraph; the technical detail (posted ledger vs imported statement) sits behind **Show the detail**. The last row is always fully visible — the body scrolls, nothing is cut (R-28). Close button and X.

**5.9.2 Cash collected — detail.** Title **Cash collected — detail**. Sentence: **Cash the passengers paid for completed trips in this period.** Then **Total cash collected**, **Fare plus tips**, **Cash as a share of fare plus tips** (`23.4%`), and **By platform** with **Platform**, **Cash**, **Share**, **Trips** (a real table, full words). Footer sentence: **For payouts and bank money, open Cash Wallet.** No internal labels (R-28).

**5.9.3 How is this worked out?** A small panel (not a page) that explains, for the block it was opened from, one paragraph in plain words and a link **Where this comes from** that reveals the source name. It never shows raw codes; support can still copy the detail with **Copy detail**.

**5.9.4 Settlement detail (sheet).** Title **Settlement detail**, week underneath, status chip. Three sections, plain headings (R-32):

- **Driver's pay** — **Fare**, **Driver's share**, **Fuel**, **Tolls charged to driver**, then **Fleet owes** (or **Pending** with **The fuel report isn't in yet**).
- **Bank** — **Bank paid** and its sentence, when there is a figure.
- **Who owes whom** — the cash waterfall in the same order as today, then the final **Who owes whom** box: **Fleet pays the driver**, **Driver returns cash**, **Even** or **Pending**.

Every row keeps its one-line explanation (in plain words). Close returns focus (R-47).

**5.9.5 Payout detail (sheet).** Title **Payout detail**, week, status. Sections: **What the driver keeps** (**Fare**, **Tier**, **Driver's share**, **Fuel**, **Tolls charged to driver**, **Fleet owes**), **Cash still held**, **Who owes whom** with the plain sub-lines and the estimate marker explained. Collapsible sections are real buttons with `aria-expanded`. No action buttons inside (kept).

**5.9.6 Log cash.** Title **Log cash**; in edit mode **Edit cash entry**. Sentence: **Record cash the driver handed in. Pick the settlement week it counts against.**

| Field | After redesign |
|---|---|
| Context card | **Cash still held** or **Cash context** + amount (kept). |
| **Amount** | Number, focused on open, `0.00`; required. |
| **Date received** | Date, today by default. |
| **Type** | **Receive payment**, **Issue float**, **Adjustment** (only when more than one is allowed, kept). |
| **Settlement week** | Required for payments. A real select with the week label and a status word per week (**Fully returned**, **J$8,140.00 still held**, **No cash held**), a **This week** option, a loading line, and the blocked line **This week is still open — settle it after it ends.** Always shown when the entry is untagged (C-03). |
| Selected-week panel | **Cash from trips**, **Returned**, **Still held** with a named progress bar. |
| **Method** | **Cash**, **Bank transfer**, **Mobile money**, **Check**, **Other** (for float/adjustment only). |
| **Reference** | Required for non-cash, placeholder **Optional for cash**. |
| **Notes** | Placeholder **e.g. Handed over at the office**. |

Buttons: **Cancel** and **Confirm receipt** (create) / **Update** (edit), with **Saving…** and no second press. Validation sits next to the field, not in a toast (R-44 rule): "Enter an amount", "Pick a settlement week", "A reference is needed for a non-cash payment". Success closes and the week card updates. Failure keeps everything typed and says **We couldn't save this cash. Try again. If it keeps failing, contact support.**

**5.9.7 Write off cash.** Title **Write off cash**. Sentence: **Forgive cash the driver still owes. This is a company loss and does not count as cash returned.** Fields: week card with **Most you can write off: J$24,850.00**; **Amount**; **Effective date**; **Reason (required)** with placeholder **Why is this balance being written off?**; **Notes (optional)**. Buttons **Cancel** / **Write off cash** (danger), disabled with a written reason when there is nothing to write off. Validation next to fields (amount above zero and not above the cap, a reason, a week). Success: **Cash written off.** Failure keeps the work and uses the plain sentence.

**5.9.8 Pay driver — two steps (R-35).** Step 1, title **Pay driver**: week card with **Fleet owes: J$5,836.20**; **Amount** (prefilled with the full amount), **Method** (**Cash**, **Bank transfer**, **Mobile money**, **Check**), **Reference** (only for non-cash, required), **Effective date**, **Notes**. The sentence **This is a payout. It does not count as cash returned from the driver.** stays (kept). Button **Continue**.

Step 2 is the final check: **Pay Andre Campbell J$5,836.20 by bank transfer for Nov 2 – Nov 8, 2026?** with **Not now** and **Pay driver** (primary). Back returns to step 1 with everything kept. On success: **Payout recorded** (cash) or **Payout recorded — waiting for the bank to clear**; the row updates. Validation: amount above zero, not above **Fleet owes**, reference for non-cash, and the open-week rule **This week is still open. Money can move from the next day.** (kept).

**5.9.9 Assign car (R-46).** Title **Assign car**; sentence **Choose a car for Andre Campbell.** Search placeholder **Search plate, make or model…**. Rows show picture, name, plate and one status line: **Approval pending** (instead of "Pending catalog — cannot assign"), **Currently: Samuel Reid**, **Currently assigned**, **Available**. When no car can be picked, the list is replaced by one message: **No car can be assigned yet. Cars need their catalogue approval first.** with a link **Open Vehicles**. Buttons **Cancel** / **Assign** (**Saving…** while busy); the row's status explains why a car is disabled.

**5.9.10 Undo / delete confirm (R-36).** One dialog, three cases, each naming the thing:

- **Undo this payout?** **J$5,836.20 goes back onto what the fleet owes for Nov 2 – Nov 8, 2026.** Buttons **Not now** / **Undo payout**.
- **Undo this write-off?** **J$24,850.00 goes back onto cash still held for Nov 2 – Nov 8, 2026.** Buttons **Not now** / **Undo write-off**.
- **Delete this entry?** **The J$12,400.00 cash entry for Nov 2 – Nov 8, 2026 will be removed. This can't be undone.** Buttons **Not now** / **Delete entry** (danger).

The confirm button matches the title's verb; the primary-safe choice is **Not now** and has focus. While working it says **Working…** and cannot fire twice (B-12). Success: **Payout undone** / **Write-off undone** / **Entry deleted**. Failure: **Couldn't do that — Try again.**

**5.9.11 Add note.** Title **Add note for Andre Campbell**. Fields: **Note** (focused, required), **Follow-up date (optional)**, **Assign to (optional)** (person picker). Buttons **Cancel** / **Save note** (disabled until there is text, **Saving…**). Success: **Note saved.**, the list refreshes if visible. Failure keeps the text and says **Couldn't save the note — Try again.** Same pop-up from the list row, the toolbar and the page menu.

**5.9.12 Update licence (R-39).** Title **Update licence**. Sentence: **Change the number, expiry or photo. Dispatch unblocks as soon as a future expiry is saved.** Fields: **Licence number**, **Expiry date**, **Photo** (upload or camera; shows the current one, **Change photo**). Buttons **Cancel** / **Save licence**. Validation next to fields (a date is required; a past date warns **This date is already past — dispatch will stay blocked**). Success: **Licence updated. Andre can take trips again.** when the new date is in the future. Failure keeps the photo and says **Couldn't save the licence — Try again.**

**5.9.13 Document preview (R-40).** Title is the document's name. It opens at a fixed size with a spinner first; images show as images, **PDFs show as PDFs** (page scroll inside the frame); a failure says **Couldn't load this document — Open in new tab** with the button. Buttons **Close** and **Open in new tab** (kept). Focus returns to the eye button.

**5.9.14 Remove from fleet (R-27).** Title **Remove Andre Campbell from your fleet?** Body, plain words: **Their Roam login stays. Past weeks stay in your history.** When something is open: **This driver still has things open. To confirm, type their name.** The blocker list keeps its lines but in the glossary's words, for example **Cash is still held — J$24,850.00** (kept). A failed check now has a **Try again** button (R-27; the one real part of Part 2's FORM-01) and says **We couldn't check what's still open — Try again.** The name box has the label **Type Andre Campbell to confirm** (R-60). Buttons: **Cancel** (focused first, kept) and **Remove from fleet** (danger, disabled until the name matches and the check passed). Escape closes (R-27). Success: **Removed from your fleet. Their Roam login is unchanged.**

**5.9.15 Add driver (R-44, B-15).** A responsive dialog, title **Add driver** (or **Invite an existing driver** for the tag mode), three steps: **Licence**, **Details**, **Proof of address**. Progress is a real progress bar with a step name and `aria-live` ("Step 2 of 3, Details").

- **Step 1 Licence.** Upload front (camera or file) → check the read fields → camera/upload back → check. Labels are attached to every box; required fields say **(required)** in words, not just a red star. Every missing field is marked at once, next to the box, and focus jumps to the first. **Back** returns to the front-photo check (kept).
- **Step 2 Details.** The same field set as today (name parts, date of birth, sex, phone with country code, email, nationality, licence number, class, licence to drive, control number, collectorate, expiry, issue date) with the same plain messages — **Enter the driver's first name**, **Enter an email address**, **Pick a date of birth** — all shown together, never one pop-up at a time.
- **Step 3 Proof of address.** Document type, bill upload, address, and the home search (same debounce rule as 5.8.1). **Create profile** / **Creating…**.
- **Closing.** Escape or outside click asks **Keep this draft?** with **Keep draft** (default), **Discard** and **Close**. The draft (steps and typed values) is always restored on reopen and is never blanked by closing (B-15). Photos are kept while the dialog is open; the draft says **Photos need adding again** if it is reopened later.
- **Failure.** The server's real reason is shown as a sentence with **Try again**, and every field keeps its value (R-12). Success: **Driver added.**, the list refreshes with the new row highlighted for a moment.

**5.9.16 Invite driver.** Title **Invite driver**; description **Create a code for your driver to enter in the Roam Driver app during onboarding.** Fields **Email (optional)** and **Phone (optional)**; buttons **Cancel** / **Create invite code** (**Creating…**). Success replaces the body with **Share this code**, the code, **Copy code** (**Code copied**) and **Done**. An invalid email is caught before sending: **Enter a valid email address** (B-16). The dialog never says "Roam Tag" for a driver (R-45).

**5.9.17 Pending invites.** Title **Pending invites**, description **Waiting for the driver to accept.** Each row: code, date, **Copy code**, **Cancel invite**; cancelling asks **Cancel this invite?** (or offers **Invite cancelled · Undo**). One **Close** button only (B-24). Empty: icon + **No pending invites** + **Invite driver**.

**5.9.18 Save view.** See 5.1.3.

**5.9.19 Settlement week picker.** A list of 24 weeks, each 44 px, with the week label and a dot; **Custom range…** opens the month grid with **Apply range** / **Close**; arrow keys move the selection and Escape closes (R-47); the current week is marked **This week**. Everything on screen labels it **Settlement week** (R-62).

**5.9.20 Check trips and money match (support).** From the page menu for `data.backfill` only. Title **Check trips and money match**. While working: **Checking…**; then one sentence — **All 214 completed trips have a fare entry, and the money matches J$93,462.40.** or **38 trips have no money recorded (missing J$21,305.00).** plus per-platform lines, a **Try again**, **Copy**, and **Show raw data** (the old JSON, for support). No raw JSON on first view (R-43).

**Removed pop-up.** **Claim Existing Driver** is unreachable dead code and is deleted (B-22). Nothing links to it; nothing else is removed.

### 5.10 Other states

- **Driver not found (B-10).** A wrong or deleted id shows one screen: **We couldn't find this driver** + **They may have been removed, or the link is wrong.** + **Back to drivers**. No fake "Unknown · ACTIVE", no tabs.
- **Activity off.** The tab is not in the strip; `/drivers/<id>/activity` rewrites to `/drivers/<id>` and shows Overview (B-11).
- **No permission.** A page the role may not see shows the app's normal no-access treatment; actions the role may not use are absent, never dead.
- **Offline.** The shared banner; reads that were already loaded stay visible; writes say **You're offline. Try again when you're back.** and keep typed work.
- **Wrong week / empty period.** Every tab keeps its controls and says **No trips in this settlement week** or **No settlement data for this week yet** — never a blank panel.

### 5.11 Getting around (R-49 to R-55)

| Item | After redesign |
|---|---|
| **R-49 Sub-tabs in the link** | Financials and Profile sub-tabs and the Cash Wallet view each have an address (`/financial/settlement`, `/profile/notes`, `?view=ledger`). Reload and Back keep the sub-tab. |
| **R-50 From Driver Settlements** | Clicking a driver in that desk opens `/drivers/<id>/wallet?from=…&to=…&view=settlements` — **Cash Wallet**, that week, that view. One click, right place. |
| **R-51 The top search** | The strip search is relabelled **Search drivers or vehicles**. Typing a driver's name or phone goes to `/drivers?search=…`; a plate goes to Vehicles; anything unmatched offers both **Search drivers** and **Search vehicles**. It never drops a name into Vehicles. (One shared component — `FleetChrome` — so this is a contained change.) |
| **R-52 Vehicles → driver** | The driver's name on a car is a link to that driver's page. Nothing else on Vehicles changes. |
| **R-53 Phone bottom bar** | The four-button section bar stays pinned inside the screen with the safe-area padding; it never sits below the fold or covers the pager. |
| **R-54 Top jobs** | The row menu gains **This week**, **Log cash**, **Pay driver**; the driver page menu gains **Assign car** and **Remove from fleet**. Section 10 is the click table. |
| **R-55 Where you are** | Browser title per screen (5.2.5); **Skip to content**; the two navs named **Main** and **Section**; the **Drivers / Couriers** switch becomes a proper tab list in a labelled group, with the selected one announced and the page title following it. |

---

## 6. Business rules (plain sentences)

1. A **settlement week** runs Monday to Sunday and is written **Nov 2 – Nov 8, 2026**.
2. Money for a week can only move from the next calendar day after the week ends. An open week says **This week is still open. Money can move from the next day.**
3. **Cash still held** = cash from trips + tolls charged to the driver − cash returned − fuel credit − toll credit − written off. **Fleet owes** = driver's share − fuel. **Who owes whom** = cash still held − fleet owes − paid to driver. A positive **Who owes whom** means the driver returns cash; a negative means the fleet pays.
4. **Pay driver** can never pay more than **Fleet owes**; **Write off cash** can never exceed **Cash still held** and always needs a reason.
5. Every money change is one entry in the payments log and one audit line; deleting is always confirmed in words that name the amount and the week.
6. An inactive driver's money is **not** locked: **Log cash**, **Write off cash** and **Pay driver** keep working exactly as today, so cash still held by a driver who left can be collected and the last weeks settled. (Today's banner claims a lock that the code does not have; the new wording drops that claim.)
7. **Dispatch blocked** follows the licence expiry date (one date source): a past date blocks, a future date unblocks, and a new licence saved with a future date takes effect at once.
8. A driver can be removed only when the server's check finds nothing open, or when the person types the driver's name; their Roam login and past weeks are never touched.
9. Tier is a display of one computed value — the same value in the list, the header and Financials. It is never recomputed differently per screen and never defaults to Bronze.
10. The list's saved views belong to the organisation and keep status, tier, performance, follow-ups due and search. Anyone in the fleet can use them.
11. Numbers come from the ledger when the ledger has them; when it doesn't, the page shows the trip-based number and says so behind **How is this worked out?** — never a silent `J$0.00`.
12. A failed load is never shown as zero, empty or "all good". It says **Couldn't load … — Try again**.

## 7. Data

**No table, column or view is added, changed or dropped. No data is migrated or backfilled.** The redesign is display, words, layout, states and URLs, plus the saved-view payload and the licence-edit path.

- **New URL parameters (no stored data):** list `?search=`, `?status=`, `?tier=`, `?performance=`, `?followUps=1`, `?page=`, `?pageSize=`, `?view=<saved view>`; driver sub-tabs as path segments; Cash Wallet `?view=settlements|ledger`; the period stays `?from=&to=`.
- **Saved views payload (extended):** `filters` gains optional `tier`, `performance` and `search`, alongside the existing `status`, `minOwes`, `atRiskOnly`, `overdueFollowUpsOnly`. The same `GET/PUT /drivers/saved-views` endpoint and the same localStorage key are used; old saved views without the new fields keep working (missing field = no filter).
- **Update licence** writes the existing driver fields (`licenseNumber`, `licenseExpiry`, `licenseFrontUrl` / `licenseBackUrl` through the existing upload) via the existing driver save. No new field, no new table.
- **Notes assignee** keeps storing the person's id in `assignedTo`; only the input changes (a picker instead of free text).
- **Everything else keeps its source:** roster and enrichment, wallet weeks, transactions, payout periods, financial periods, earnings history, reconciliation, bank confirms, notes, audit, compliance, documents, offline check, vehicle assignment, saved views.
- **What must not change:** organisation scoping, permission checks, the money maths, the CSV exports and their columns' meaning, and the existing ids used by tests.

## 8. Server

**No new endpoint is required.** One small server change is needed (below), so fleet-core is deployed once, before the saved-view screens ship. The screens keep calling what they call today:

- `GET /drivers/roster`, driver enrichment, `GET/PUT /drivers/saved-views`.
- `POST /financial/transactions` (log cash, write off, pay driver, verify, delete/undo), `POST /drivers` (add), the driver save and file upload (licence update), `GET /drivers/:id/reconciliation`, `/ledger/driver-overview`, earnings history, `ensure-from-trip-ids`, the diagnostic, `offboarding-check` + `end` (remove), vehicle save, notes and audit, compliance and documents.
- The only server-visible change is the wider saved-view payload; because it stores the filters as JSON, unknown-to-the-server keys must be preserved rather than dropped. That is one small validation change, shipped before the saved-view UI.

## 9. Edge cases

- **40-driver bulk status:** three may fail. The bar shows **Updated 31, 9 failed — Try again**, keeps the failed rows ticked, and retrying only retries those (never re-sends the 31).
- **Two people edit the same driver:** the second save is the last one; the screen refreshes the week and notes after any save, so it never shows a stale amount as if it were saved.
- **Internet lost mid-save:** the button says **Saving…**, then **You're offline. Try again when you're back.**, and the typed work is still there.
- **A week with no trips:** cards say **No trips in this settlement week**, the settlement table says **No settlement data for this week yet**, and the week card says **No cash activity in this period** — three different empty states, no zeros pretending to be data.
- **A driver with no car:** **Unassigned** in every screen; assigning needs the catalogue-approved list, and the empty case points to Vehicles.
- **A licence expiring today:** **Dispatch blocked** only from the next day; **Expires today** is shown as a cue.
- **A very long name or a long plate at 200 %:** rows and cards wrap; nothing is truncated in a way that hides a number.
- **A wrong id, a deleted driver, a stale link with an unknown tab:** **Driver not found** or a rewritten address (5.10); never a fake driver and never a blank page.
- **Module off / no permission / a role without the page:** the tab or action is absent, links rewrite, no dead ends.
- **Saved views on another device or offline:** server value wins; without a server the local copy is used (kept).
- **A driver with no imported acceptance:** **—** and **Acceptance not imported yet**; never a number invented from completion.
- **Time zones:** every date shown on this plan is a calendar date from the same source; the licence date is the same in header, Profile and exports (B-18).
- **Duplicate or empty saved-view names:** empty is refused with **Enter a name for this view**; a duplicate is allowed but shows the same name twice with its filters in the tooltip.

## 10. Top jobs — target click counts

Starting on `/drivers`. Counting rule: every press that changes the screen or starts an action counts, including opening a menu; typing and pressing the final Save/Confirm do not.

| Job | Today | Target | How the redesign reaches the target |
|---|---|---|---|
| **Add a note** | 1 | **1** | The note icon in the row opens the **Add note** pop-up (1). Save is not a click. |
| **Check a driver's week** | 2–3 | **1** | The **Earnings (this period)** figure in the row is the link to that week (1). The row menu's **This week** is the two-press alternative. |
| **Log cash** | 3 | **2** | Row ⋮ (1) → **Log cash** (2), week already chosen; confirm is not counted. |
| **Pay a driver** | 3 | **2** | Row ⋮ (1) → **Pay driver** (2), week already chosen; the final check is not counted. |
| **Assign a car** | 4 | **2** | Driver page ⋮ (1) → **Assign car** (2). |
| **Remove a driver** | 4 | **2** | Driver page ⋮ (1) → **Remove from fleet** (2); typing is not a click. |
| **Open a driver from Driver Settlements** | 1, wrong tab | **1, right tab** | The desk links to `/drivers/<id>/wallet?from&to&view=settlements`. |

These are acceptance targets in the done tests (section 18, T-20).

---

## 11. Part 1 — plain bugs (separate list, not redesigned)

These are broken behaviour, not design choices. Each gets one fix. They do **not** restyle anything; where a fix touches a screen this plan redesigns, the redesign waits for it (last column).

| # | Bug (as found) | One fix | Where | Redesign waits for it before… |
|---|---|---|---|---|
| B-01 | **View History** does nothing | The item stays, renamed **This week**, and opens Cash Wallet → **Settlements** on the driver's current settlement week. | `DriversPage.tsx` row menu | R-22, R-54 |
| B-02 | **10 rows** picker does nothing | Wire the picker to the page size (10 / 20 / 50) and keep it in `?pageSize=`. | `DriversPage.tsx` pager | R-61, R-62 |
| B-03 | Filtering from page 2 shows "No drivers found" | Any change of search, filter, saved view or page size goes back to page 1. | `DriversPage.tsx` | R-15, R-17 |
| B-04 | Failed loads show zeros | Put every block into the four states (4.1): skeleton, real data, honest empty, **Couldn't load … — Try again** with dashes. | Every block in this plan | R-07, R-28, R-32 |
| B-05 | Tier disagrees between list, header and Financials | Compute the tier once per driver, show a grey bar while loading, never fall back to **BRONZE**. | `DriverDetailHeader.tsx:161`, list, Financials | R-26, R-23 |
| B-06 | Diamond is coloured as Bronze and can't be filtered | Add **Diamond** to the one shared badge and to the Tier filter. | tier badge, list filter | R-26, R-16 |
| B-07 | "Acceptance rate" is the completion rate | Show the completion rate on **Trips completed**; show acceptance only from imports, otherwise **Acceptance not imported yet**. | `DriverServiceQualityTab.tsx:101-108` | R-33 |
| B-08 | Account menu says "John Doe, Fleet Manager" | Show the signed-in person's name and role from auth. | `AppTopNav.tsx:332`, `AppSidebar.tsx` | R-55 |
| B-09 | "Back to Drivers" breaks browser Back | Go back in history when the previous entry is the list; otherwise replace to `/drivers`. | `DriversPage.tsx` `backToList` | R-05 |
| B-10 | Wrong driver link shows a fake "Unknown · ACTIVE" | Show the **Driver not found** screen (5.10). | driver route | — (its own fix; the screen is designed here) |
| B-11 | Activity link is blank when the module is off | Hide the tab and rewrite `/activity` to the driver's Overview. | `DriverDetailTabs.tsx`, router | R-49 |
| B-12 | Delete can fire twice and the row vanishes early | Disable while working, keep the row until the server confirms, then refresh. | `DriverDetailModals.tsx`, `useDriverDetailMutations.ts` | R-36 |
| B-13 | Saved view forgets tier and search | Save and restore status, tier, performance, follow-ups due and search. | `driverSavedViews.ts`, list | R-21, R-15 |
| B-14 | **Custom** time applies before Apply | Preset clicks only preview; nothing applies until **Apply**. | `TimeFilterDropdown.tsx` | R-05 |
| B-15 | Add Driver wizard loses typed work | Keep the draft on close, ask **Keep this draft?**, never blank it; keep photos while open. | `AddDriverModal.tsx`, `addDriverForm.ts` | R-44 |
| B-16 | Invite accepts a bad email | Validate the address before creating the invite, with **Enter a valid email address**. | `WorkforceInvitePanel.tsx` | R-45 |
| B-17 | Home address search shows stale results | Wait 250 ms and ignore out-of-order answers. | `DriverProfileTab.tsx`, `AddDriverDetailsStep.tsx` | R-44, 5.8.1 |
| B-18 | Licence date is a day apart | One date-only parse for header, Profile and exports. | `DriverDetailHeader.tsx`, `DriverProfileTab.tsx` | R-23, R-39 |
| B-19 | Progress bars never receive their value | Pass the value to the progress root and give each bar a name (**62% of this week settled**). | `ui/progress.tsx` + callers | R-33 |
| B-20 | Courier rows can't be opened by keyboard | Make the row a real link/button with Enter and Space. | Couriers list | — (fix alongside R-18's table rules) |
| B-21 | Search ignores phone and licence number | Match name, phone, email and licence number. | `DriversPage.tsx` filter | R-16 |
| B-22 | Claim Existing Driver can never open | Delete the unreachable dialog and its state. | `DriversPage.tsx:1726-1773` | — |
| B-23 | Payments Log columns don't line up | One real table with shared widths; group rows span all columns. | `DriverCashWalletTab.tsx:351-400` | R-38, R-02 |
| B-24 | Pending invites has two Close buttons | One **Close**. | `WorkforceInvitePanel.tsx` | R-45 |
| B-25 | Couriers no-match says "invite your first courier" | Say **No couriers match "zzz"** with **Clear search**. | Couriers list | — (shares R-17's pattern) |
| B-26 | Couriers ↔ Drivers switch is skipped by Back | Push a history entry on switch. | `DriversPage.tsx` workforce switch | R-55 |
| B-27 | An unknown tab name stays in the address | Rewrite the address to the tab actually shown. | `App.tsx`, `pageRegistry.ts` | R-49 |

**Order the owner can rely on.** These can start immediately and do not need the redesign: B-01, B-02, B-03, B-05, B-06, B-07, B-08, B-10, B-11, B-12, B-13, B-14, B-16, B-17, B-18, B-19, B-20, B-21, B-22, B-23, B-24, B-25, B-26, B-27.
These are part of the same work as the redesign and must land with it: B-04 (it *is* R-07), B-09 (it is the toolbar), B-15 (it is the wizard).

**Check on live first** (the test copy cannot tell whether these are real):

| # | What was seen | What to do with it |
|---|---|---|
| C-01 | Period Earnings shows two numbers for one week (Overview vs Earnings History) | Check on live with a known week. If it reproduces, fix the earnings basis before R-28's numbers are trusted; the redesign does not change the maths. |
| C-02 | "No completed trips" in the breakdown while history lists 28 trips | Covered by R-07/R-28: the breakdown must show loading, failed or empty, and its empty must agree with the history. |
| C-03 | An "Untagged — Edit to tag" entry can't be tagged | Check on live. The redesign removes the dead end: **Choose settlement week** always opens the picker (5.7.4). If the live cause is different, fix it in the same change. |
| C-04 | "Couldn't load driver overview KPIs / trips" on every driver | The test copy's server was failing; check on live once before treating it as real. The four states (4.1) are the fix either way. |

---

## 12. Part 2 — not live bugs (what we leave out)

Part 2 is caused by the test copy's fake data. **It is left out of this plan**, except the real parts the findings file names:

| Part 2 item | What we do |
|---|---|
| **FORM-01 Remove from Fleet always fails (403)** | Not live. The real part is kept: the remove pop-up gets a **Try again** when its check fails (5.9.14, R-27). |
| **COPY-01 "Type testfleet-driver@local.test"** | Not live. The real part is kept: plain words **This driver still has things open. To confirm, type their name.** (5.9.14, R-27). |
| **Every driver shows Vehicle "Unassigned"** | Not live. The real part is kept: a failed vehicle list must not be silent — it uses the failed state **Couldn't load the car — Try again** (4.1, R-07). |
| **Every car is "Pending catalog — cannot assign"** | Probably test data. The design part is kept: **Approval pending** with the reason and a link to Vehicles when nothing can be picked (5.9.9, R-46). |

Also stated in the findings but **not reviewed live**: the Activity tab (module off), Couriers live (no delivery line), **Write off cash** and **Pay driver** live (no week with money owed), and document preview (fake drivers have no documents). This plan matches those with the states in section 5.10 and the tests say plainly which of them can be proven on the test copy and which stay code-only (section 18, end).

---

## 13. Coverage — R-01 to R-62

Every redesign item, where it is handled, and its after-state in one line.

| R | Item | Where | After redesign |
|---|---|---|---|
| R-01 | Tabs run off a phone screen | 5.2.3 | One tab strip that scrolls itself, keeps the chosen tab in view, 44 px tall on phones; the page never scrolls sideways. |
| R-02 | Cash Wallet table cut in half on a phone | 5.7.4 | One card per entry: date and week, description, amount right-aligned; amount never clipped. |
| R-03 | Financials sub-tabs spill out | 5.4 | One scrolling sub-tab strip; no period chip beside it (the toolbar owns the week). |
| R-04 | Three tab styles, two date pickers | 4.5, 5.2.1, 5.4 | Pills for main tabs only; one shared sub-tab style, visible in dark mode; one week picker in the toolbar. |
| R-05 | Toolbar breaks between widths | 5.2.1 | Back first; one wrapping row of equal-height controls; the time filter always shows its words. |
| R-06 | Touch targets too small | 4.4 | 44 px everywhere on phones; tick-boxes keep their size inside a 44 px tap area. |
| R-07 | Blocks need four clear states | 4.1 (used on every screen) | Skeleton, data, honest empty, **Couldn't load … — Try again** with dashes; screen readers hear **Loading …**. |
| R-08 | Losing the connection is silent | 4.2 | One calm banner: **You're offline. Showing what was last loaded.** then **Back online. Try again**. |
| R-09 | Changing the week wipes the tab | 4.2, 5.7.6 | Old numbers stay, dimmed, with **Updating…** until the new week arrives. |
| R-10 | Activity's error hides its controls | 5.5 | Controls stay, error sits underneath, export success/failure is announced. |
| R-11 | Motion too long / ignores reduce motion | 4.2 | 0.2 s fade, nothing pulses for ever, no animation when reduced motion is asked for. |
| R-12 | Big actions have no progress or partial report | 5.1.5, 5.9.15 | **Updating 12 of 40…**, then **Updated 31, 9 failed — Try again**; driver creation shows the real reason. |
| R-13 | List shows who, not how they're doing | 5.1.1 | **Earnings (this period)**, **Trips**, **Acceptance** added, right-aligned; **Tier** narrowed; **Vehicle** takes the rest. |
| R-14 | Bulk Set Inactive with no check | 5.1.5 | Confirm naming the count and effect: **Set 10 drivers to Inactive? They stop getting trips.** |
| R-15 | The list forgets its place | 5.1.9 | Search, filters, page, page size and saved view live in the address. |
| R-16 | The filter row is ragged | 5.1 | One height, selected in the one accent, two-line layout below desktop, first option **All statuses**, search **Search by name, phone or email**. |
| R-17 | Empty results give no way out | 5.1.7 | Designed empty states: **No drivers match "zzz"** with **Clear search** / **Clear all filters**, and **No drivers yet** with **Invite driver**; headers stay. |
| R-18 | Row actions vanish and are unlabelled | 5.1.1, 5.1.2 | Actions pinned right; every icon named (**Open Andre Campbell**, **More actions for Andre Campbell**); still a real table. |
| R-19 | Row details are 10 px grey and cut off | 5.1.1 | 12 px, darker, **Licence TC000107919 · Expires 30 Mar 2027**; "Since" gone from the row. |
| R-20 | Phone list hides Dispatch blocked | 5.1.8 | The phone card shows the same **Dispatch blocked — licence expired** chip. |
| R-21 | Saved views | 5.1.3 | **View deleted · Undo**; the name **Saved views** everywhere; the save dialog lists what it saves. |
| R-22 | Duplicate / unclear row menu items | 5.1.2, 5.9.11 | **View Analysis** → **Open driver**; **Add note** opens a small note pop-up from the row and the page. |
| R-23 | The header shows raw IDs | 5.2.2 | UUID lines gone; one **Account ID …900003** with copy; **Member since** on one line; 3 columns only on wide screens. |
| R-24 | "TERMINATED" in red capitals, pulsing | 5.2.2, 5.3.1 | Calm **Inactive** badge and the plain inactive banner. |
| R-25 | Rating too pale | 5.2.2 | Amber-700 number at 4.5:1; the star stays bright. |
| R-26 | Tier looks the same everywhere | 5.1.4 | One shared badge, one colour per tier, normal case. |
| R-27 | Remove and Assign only on the list | 5.2.4, 5.9.9, 5.9.14 | The driver page gets a ⋮ with **Assign car** and **Remove from fleet**, the same pop-ups; the vehicle links to the car; the remove pop-up gets **Try again**, plain words, Escape and danger styling. |
| R-28 | Cards explain the database | 5.3.2, 5.9.1, 5.9.2 | Plain titles and one sentence per card; technical detail behind **How is this worked out?**; no cut last row; **No Uber trips this period**. |
| R-29 | Card grid has an empty hole | 5.3.2, 5.6 | **Period earnings** spans two columns; Service Quality uses four cards in two columns. No empty cell. |
| R-30 | Money doesn't line up | 4.5 | Even-width digits, right-aligned, the title is the heading. |
| R-31 | The card's hidden name hides the amount | 5.3.2 | Screen readers hear **Period earnings: J$5,519.63. Open breakdown.**; the ⓘ sits outside the clickable card. |
| R-32 | Finance words no manager uses | 5.4.3, 5.4.4, 5.9.4 | **Fare**, **Driver's share**, **Fuel**, **Fleet owes**, **Cash still held**, **Who owes whom**; no Ledger Gross / True Settlement / Net Take-Home / SSOT. |
| R-33 | Service Quality labels | 5.6 | **Rating**, **Trips completed**, **Trips accepted**, **Cancellations**; **Target 95%** / **Target under 5%**; dates not trip ids; **Great job** gone. |
| R-34 | Cash Wallet buttons all look the same | 5.7.3, 5.7.5 | One primary colour; green only means settled; **Write off cash** is dangerous; a disabled button says **Nothing owed this week**. |
| R-35 | Paying a driver is one click | 5.9.8 | A final check: **Pay Andre Campbell J$5,836.20 by bank transfer for Nov 2 – Nov 8, 2026?** |
| R-36 | Delete and Undo don't say what they remove | 5.9.10 | Name the amount, the week and the effect, with a matching verb button. |
| R-37 | Warnings talk about deployments | 5.7.6, 5.7.4 | **We couldn't save this cash. Try again. If it keeps failing, contact support.**; the "server update is deployed" note is gone. |
| R-38 | Tables aren't tables; switch crowds its heading | 5.7.2, 5.7.4 | Real tables with headings; on a phone the heading has its own line and the switch is full width underneath. |
| R-39 | Licence expiry can't be updated | 5.8.2, 5.9.12 | **Update licence** opens number + expiry + photo; the plain expired sentence. |
| R-40 | Document preview has three gaps | 5.9.13 | Spinner, fixed size, PDFs show as PDFs, **Couldn't load — Open in new tab**. |
| R-41 | Notes problems | 5.8.5, 5.9.11 | Person picker instead of a user id; the cursor lands in the note box; read-only fields look read-only; a clear reason for people who can't write. |
| R-42 | Platform filter stays on where it does nothing | 5.2.1 | Shown paused with **Applies to Overview and Service Quality only**. |
| R-43 | Trip ↔ Ledger diagnostic in the main toolbar | 5.2.4, 5.9.20 | Moved into the page's support actions (admins only), renamed **Check trips and money match**, result in words, raw data behind **Show raw data**. |
| R-44 | Add Driver form | 5.9.15 | Labels attached, **(required)** in words, every missing field marked at once with focus on the first, **Back** returns to the front-photo check, plain messages. |
| R-45 | Invite and Pending invites | 5.9.16, 5.9.17 | Empty state with **Invite driver**; cancel asks or offers Undo; **Create invite code**; no "Roam Tag" for drivers. |
| R-46 | Assign car with nothing assignable | 5.9.9 | One message saying why plus **Open Vehicles**; **Approval pending** instead of "Pending catalog". |
| R-47 | Pop-ups don't return focus; week picker keys | 5.9 (all), 5.9.19 | Focus returns to the opener; the week picker closes on Escape and moves with arrows. |
| R-48 | Platform filter menu unreadable to a screen reader | 5.2.1 | Proper tick-box menu items with their state read out. |
| R-49 | Sub-tabs and Cash Wallet view not in the link | 5.2.3, 5.4, 5.8, 5.11 | Each sub-tab and the wallet view have their own address. |
| R-50 | Settlements lands on Overview | 5.11 | Opens **Cash Wallet** on the week that was clicked. |
| R-51 | The top search only searches vehicles | 5.11 | Names and phones go to Drivers; plates go to Vehicles; otherwise it says what it searches. |
| R-52 | Vehicles never links to its driver | 5.11 | The driver's name on a car opens that driver. |
| R-53 | Phone bottom bar sits below the screen | 5.11 | Pinned inside the screen with safe-area padding. |
| R-54 | Top jobs take too many clicks | 5.1.2, 5.2.4, 10 | **This week**, **Log cash**, **Pay driver** in the row menu; **Assign car**, **Remove from fleet** on the page; section 10 proves the counts. |
| R-55 | Never clear where you are | 5.2.5, 5.11 | Browser titles per screen; **Skip to content**; two navs named **Main** and **Section**; the Drivers/Couriers switch announced properly. |
| R-56 | Almost no visible keyboard focus | 4.4 | A 2 px indigo ring with offset on every control, both themes. |
| R-57 | Dark mode has no surface scale | 4.4 | Page darkest, cards one step lighter, raised rows one lighter again, one family. |
| R-58 | Primary button text goes dark | 4.4 | White on indigo in both themes. |
| R-59 | Text too pale | 4.4 | Every text reaches 4.5:1 in both themes. |
| R-60 | Labels and names screen readers need | 4.4 | Named filters and search; avatars marked as decoration. |
| R-61 | Breaks at 200 % text | 5.1.6, 5.1.8 | Pager and phone cards wrap and grow; nothing cut. |
| R-62 | One action, many names | 4.3 | Glossary everywhere; sentence case; **J$5,836.20** and **−J$**; en-dash weeks; "…"; **Page 1 of 1** / **Previous** / **Next**; every error says what to do next; export messages and plain columns. |

---

## 14. Keep these (the findings' "already works well" list)

Nothing in this list changes. The redesign must not regress it, and the done tests check it.

- **Log cash, Write off cash and Pay driver pop-ups:** a real **Saving…**, no double submit, typed work kept on failure, clear errors, the **Confirm receipt** wording and the "this is a payout, not cash returned" explanation.
- **Activity tab:** placeholders, **Try again**, "…" instead of 0, the honest **Data as of** footer.
- **Settlement sub-tab:** **Updating fuel…** while it refreshes.
- **Money cards** show **—** and **Ledger incomplete** instead of `J$0.00` when data is missing.
- **Grey placeholder shapes** match the real content, so the first load doesn't jump.
- **The period sits in the link** (`?from=&to=`) and every main tab has its own address.
- **Browser Back** walks the tabs sensibly, and the list keeps its search when you come back.
- **The phone list** is cards with 44 px controls.
- **The week picker** isn't clipped, and its month and year buttons are 44 px.
- **The Remove pop-up:** names the blocker (**Cash is still held — J$24,850.00**), starts on **Cancel**, keeps its button off until the name is typed.
- **Status is never colour alone.** Every chip has a word.
- **Charts** have a text version for screen readers.
- **Spacing rhythm:** 24 px between blocks, 24 px card padding, 16 px gaps, calm light-mode surfaces.
- **"Record payout"** explains in plain words that it does not count as cash collected.

---

## 15. Screens for Stitch (one prompt each)

Design tokens for every screen: Inter; slate surfaces; indigo-600 primary with white text; semantic emerald / amber / rose with a word in every chip; 8 px grid; 24 px between blocks and card padding; 16 px gaps; 44 px minimum control on phones; visible focus ring; light and dark. Sizes: desktop 1440 × 900, tablet 768 × 1024, phone 390 × 844.

**A. Drivers list**

| # | Screen | Must show |
|---|---|---|
| A-01 | Drivers list — desktop, loaded | Header (**Drivers**, subtitle, **Pending invites**, **Invite driver**, **Add driver**), one-line filter bar, table with the 9 columns, pager. |
| A-02 | Drivers list — desktop, filtered + saved views menu open | Selected filters in indigo, **Search by name, phone or email** with a clear ×, the saved-views menu with a delete and **Save current filters…**. |
| A-03 | Drivers list — desktop, bulk selected + Set inactive confirm | Bulk bar with count, actions and progress; the confirm naming the count and the effect. |
| A-04 | Drivers list — desktop, Save view dialog | Name field, **Saves …** sentence, **Cancel** / **Save view**. |
| A-05 | Drivers list — desktop, empty fleet | **No drivers yet**, **Invite driver**, headers still there. |
| A-06 | Drivers list — desktop, no match | **No drivers match "zzz"**, **Clear search**, **Clear all filters**. |
| A-07 | Drivers list — desktop, loading | Ten grey rows, **Loading drivers…**, pager loading. |
| A-08 | Drivers list — desktop, failed | **Couldn't load drivers — Try again**, filter bar still usable, dashes. |
| A-09 | Drivers list — tablet 768 | Two-line filter bar, condensed table with trips/acceptance under the phone number, pinned actions. |
| A-10 | Drivers list — phone, loaded | Cards with status, **Dispatch blocked**, follow-ups, tier, money/trips/acceptance line, vehicle row, 44 px actions. |
| A-11 | Drivers list — phone, empty and no match | The two empty cards. |
| A-12 | Drivers list — phone, row menu open | **Open driver**, **This week**, **Log cash**, **Pay driver**, **Add note**, **Remove from fleet**. |
| A-13 | Driver not found | **We couldn't find this driver**, sentence, **Back to drivers**. |

**B. Driver page shell**

| # | Screen | Must show |
|---|---|---|
| B-01 | Driver header + toolbar — desktop | Back first; platform, time and week filters in one row; **Add note**; header with avatar, **Inactive** chip, **Account ID** + copy, vehicle link, licence line, tier, trips, rating. |
| B-02 | Driver header + toolbar — phone | The same wrapped, 44 px, tab strip scrolling with the selected tab in view. |
| B-03 | Driver header — inactive and licence-expired variants | Calm **Inactive** badge and banner; **Dispatch blocked — licence expired**. |
| B-04 | Page actions menu open | **Assign car**, **Remove from fleet**, **Add note**, support group for admins. |

**C. Overview**

| # | Screen | Must show |
|---|---|---|
| C-01 | Overview — desktop | Inactive/integrity banner, five cards with no hole (earnings spans two), distance card. |
| C-02 | Overview — phone | The same stacked, one column, 44 px targets. |
| C-03 | Period earnings — breakdown pop-up | Plain sections, **How is this worked out?**, nothing cut, Close. |
| C-04 | Cash collected — detail pop-up | Total, share, **By platform** table, footer sentence. |
| C-05 | How is this worked out? panel | One paragraph, **Where this comes from**, **Copy detail**. |
| C-06 | Overview — loading, failed and empty | Three frames of the same screen: skeleton, **Couldn't load this week — Try again**, **No trips in this settlement week**. |

**D. Financials**

| # | Screen | Must show |
|---|---|---|
| D-01 | Financials — Earnings | Sub-tab strip, donut, earnings table with plain columns, export, quota line. |
| D-02 | Financials — Expenses | Three cards, Tolls/Fuel switch, the toll table and the fuel table. |
| D-03 | Financials — Settlement | Three cards (**Fleet owes**, **Cash still held**, **Who owes whom**) and the 13-column week table. |
| D-04 | Financials — Payout | Three cards and the payout table. |
| D-05 | Financials — Reconciliation | **This settlement week** card and **Uber statement vs our records** card with **Match** / **Doesn't match**. |
| D-06 | Financials — phone | Scrolling sub-tabs and each week as a card. |
| D-07 | Settlement detail sheet | **Driver's pay**, **Bank**, **Who owes whom**. |
| D-08 | Payout detail sheet | **What the driver keeps**, **Cash still held**, **Who owes whom**. |
| D-09 | Financials — loading, failed and empty | Three frames. |

**E. Activity**

| # | Screen | Must show |
|---|---|---|
| E-01 | Activity — desktop | Summary strip, four filters, export, timeline with day headers, clusters, **still online**, **Data as of**. |
| E-02 | Activity — phone | Stacked cards, timeline, filters as a sheet. |
| E-03 | Activity — failed, partial and not-recorded | **Failed to load activity**, partial-lane message, **Activity was not recorded**, export failure. |

**F. Service Quality**

| # | Screen | Must show |
|---|---|---|
| F-01 | Service Quality — desktop | Four cards (Rating, Trips completed, Trips accepted, Cancellations), targets, **Recent trip issues** with dates. |
| F-02 | Service Quality — phone | Cards stacked, targets and bars readable, **No cancelled trips in this period.** |

**G. Cash Wallet**

| # | Screen | Must show |
|---|---|---|
| G-01 | Cash Wallet — Settlements desktop | Four money cards, **Cash records** switch, week cards with status, money, progress and actions. |
| G-02 | Cash Wallet — Payments log desktop | The six-column table, group rows, row actions, **Log cash**. |
| G-03 | Cash Wallet — phone, Settlements | Week cards stacked; **Pay driver** / **Log cash** / **Write off cash** / **Details** at 44 px. |
| G-04 | Payments log — phone | One card per entry: date + week, description, amount right. |
| G-05 | Cash detail sheet | Hero, **How this week adds up**, the three sections, actions. |
| G-06 | Cash Wallet — loading, failed and empty | Three frames. |

**H. Profile**

| # | Screen | Must show |
|---|---|---|
| H-01 | Profile — Documents | Home card, licence card with **Update licence**, sub-tabs, documents table, audit trail. |
| H-02 | Profile — Personal information | Readable rows, bank block with masked number. |
| H-03 | Profile — Notes | Composer with picker and follow-up date, note list. |
| H-04 | Profile — phone, all three sub-tabs | Stacked cards; composer reachable; 44 px. |
| H-05 | Document preview | Spinner, image or PDF frame, **Couldn't load — Open in new tab**. |
| H-06 | Update licence pop-up | Number, expiry, photo, **Save licence**, the past-date warning. |

**I. Pop-ups**

| # | Screen | Must show |
|---|---|---|
| I-01 | Log cash — desktop | Context amount, amount, date, type, week select with status words, method, reference, notes, **Cancel** / **Confirm receipt**. |
| I-02 | Log cash — phone | The same as a bottom drawer, 44 px, keyboard-safe. |
| I-03 | Write off cash | Week + cap, amount, date, reason, notes, **Write off cash** (danger). |
| I-04 | Pay driver — step 1 | Week + **Fleet owes**, amount, method, reference, date, notes, **Continue**. |
| I-05 | Pay driver — step 2 confirm | **Pay Andre Campbell J$5,836.20 by bank transfer for Nov 2 – Nov 8, 2026?**, **Not now** / **Pay driver**. |
| I-06 | Undo / delete confirm | The three titles and bodies, danger button, **Not now** focused. |
| I-07 | Add note | **Note** focused, follow-up date, **Assign to** picker, **Save note**. |
| I-08 | Assign car | Search, rows with status words, **Approval pending**, the nothing-assignable message with **Open Vehicles**. |
| I-09 | Remove from fleet | Clean state and blocked state with the name box and **Try again**. |
| I-10 | Add driver — step 1 upload | Front tile, camera/upload, progress bar, labels, **(required)**. |
| I-11 | Add driver — step 1 review | Read fields with all errors shown at once. |
| I-12 | Add driver — step 2 details | The full field set, errors beside fields, **Back** / **Confirm details**. |
| I-13 | Add driver — step 3 proof and home | Document type, bill, address, home search, **Create profile**. |
| I-14 | Add driver — phone, steps 1–3 | Bottom drawers, keyboard-safe, 44 px. |
| I-15 | Invite driver | Empty, invalid email, and the **Share this code** state. |
| I-16 | Pending invites | Rows with **Copy code** and **Cancel invite**, one **Close**, empty state. |
| I-17 | Settlement week picker | 24 weeks at 44 px, **This week** marked, **Custom range…**. |
| I-18 | Check trips and money match | Words result, per-platform lines, **Try again**, **Show raw data**. |
| I-19 | Shared states sheet | Offline banner, **Couldn't load … — Try again**, **Updating…**, the four states in one reference frame. |

**Count: 13 + 4 + 6 + 9 + 3 + 2 + 6 + 6 + 19 = 68 screens.** The designer writes one prompt per screen and one file for the app, as usual.

**Every pop-up is drawn at both sizes in its own prompt** — a centred dialog on desktop and a bottom drawer on phone (keyboard-safe, 44 px, buttons reachable) — except where a phone screen is listed separately (I-02 Log cash, I-14 Add driver) because its layout changes, not just its width. The two right-hand sheets (Settlement detail, Payout detail, Cash detail) keep the same side-panel shape on desktop and become full-height drawers on phone; that is part of D-07, D-08 and G-05.

---

## 16. Out of scope

- The Couriers list (only the shared switch's keyboard/Back fixes B-20, B-25, B-26 as plain bugs).
- Driver Analytics (`/driver-analytics`), the Driver Settlements desk, Vehicles, Dashboard and Business Finance as screens — only the deep links and the one search in R-50 to R-52, and the **Open Vehicles** link from Assign car.
- Any change to how tier, money, settlement or reconciliation is calculated. This plan displays what exists and stops lying about it.
- Any database migration, backfill or server rebuild.
- The Roam Driver app, Roam Plug, Dominion and the other apps outside the four focus apps.
- New features: no new money actions, no new reports, no new permissions, no export formats.
- Rebuilding other screens' dark mode, spacing or type.

## 17. New findings (found while writing this plan, one fix each)

| # | Finding | One fix |
|---|---|---|
| N-01 | The list's skeleton and empty rows use `colSpan={8}` while the table has 6 header cells, so they will be ragged once two columns are added. | Set the span from the real column count, once, where the columns are defined (R-13). |
| N-02 | An unknown tier prints its raw value in Bronze colours, which reads as data. | Show **Tier not set** in the Silver style and log the value for clean-up (R-26). |
| N-03 | The toolbar hides the week picker on every tab except Overview, which is why three tabs grew their own picker. | Keep one picker in the toolbar on every tab (R-04). |
| N-04 | Leaving Profile resets its sub-tab to Documents, so **Add note** → Profile → Back loses your place. | Keep the chosen sub-tab while the driver page is open (R-49). |
| N-05 | The remove dialog keeps a previously typed name after it closes. | Clear the typed name every time the dialog opens (R-27). |
| N-06 | Settlement and Payout render the header and the rows as two separate tables, so the columns cannot line up; the Expenses table only aligns because of fixed percentages. | One table per list, with one set of widths and a sticky header (R-38). |
| N-07 | The Cash Wallet smoke test asserts source strings ("Cash still owed", "Why this cash is owed"), so the glossary change will fail it. | Update those assertions in the same change as the words, before the restyle (R-62). |
| N-08 | The list has no `data-testid` and Cash Wallet none at all, so the done tests must lean on roles and text. | Add ids on the list, table, rows, pager, wallet cards and every pop-up as part of the work (helps section 18). |
| N-09 | The **Dispatch blocked** reason lives in a native `title` tooltip, which screen readers don't reliably read. | Put the reason in the chip's visible text (R-20). |
| N-10 | "Record Payout" is disabled with no explanation on a screen where the amount is out of view on a phone. | Always render the reason **Nothing owed this week** under the button (R-34). |

---

## 18. Done tests (run on the test copy)

**Test copy:** http://127.0.0.1:5181 — **never rebuild, reset or restart it.** If it is not running, stop and ask the owner; do not start, rebuild or reset it as part of this test run.
**Sign in:** `mm-f01-fleet@local.test` / `MmF01Local2026!` (fleet owner, full rights). For the permissions test only: `mm-f01-viewer@local.test` / `MmF01Local2026!`. (These are the RoamFleet test-copy logins from `docs/test-copy-guide.md`; there is no `docs/test-copy-agents.md` in this copy, so that guide is the source.)
**Fleet:** MM F01 — vehicles **5179KZ** and **1505LM**.
**Check each at 1440 px, 768 px and 390 px, in light and dark, with the browser zoom at 100 % and at 200 %.**

A test passes only when the expected result is seen **and** nothing else on the screen regressed. Where the test copy has no data for a case (no money owed, no documents, no pending invite), the pass condition is the designed empty or disabled state, and the tester writes "no data on the test copy" next to it.

### Basics, place and pager

1. **T-01 The list is shareable.** Open `/drivers`, set Status = Inactive, type a name, go to page 2, copy the address, open it in a new tab. **Pass:** the same filters, search and page come back; reloading keeps them.
2. **T-02 Filtering never lies.** With more than 10 drivers, go to page 2, then type a search. **Pass:** the list goes to page 1 and shows matches (never a false "No drivers match").
3. **T-03 Rows per page works.** Change **Rows per page** to 20. **Pass:** 20 rows appear, the address shows `pageSize=20`, and reload keeps it.
4. **T-04 Paging words.** With one page, the footer reads **Showing 1–10 of 10 drivers** and **Page 1 of 1**; **Previous** and **Next** are disabled. At 200 % text the footer wraps and nothing is cut.
5. **T-05 Empty states.** In a fleet with no drivers the table area shows **No drivers yet** with **Invite driver** and the column headers stay. With drivers, search `zzz`. **Pass:** **No drivers match "zzz"** with **Clear search** and **Clear all filters**, and clearing restores the list.
6. **T-06 The empty state is reachable by keyboard.** Tab to **Clear search**, press Enter. **Pass:** the search clears and focus remains visible.

### The list's numbers and row details

7. **T-07 Columns.** Each row shows **Earnings (this period)**, **Trips** and **Acceptance**, right-aligned, with `—` where a value is unknown; **Tier** is narrow; **Vehicle** takes the rest. At 768 px trips and acceptance move under the phone number and no column is cut. At 390 px the card shows the same money line.
8. **T-08 Money format.** Every amount reads **J$** with two decimals and even-width digits; a negative reads **−J$**.
9. **T-09 Row details.** The small line reads **Licence … · Expires 30 Mar 2027** at 12 px, darker than the old grey, and "Since" is gone. On a phone, a blocked driver shows **Dispatch blocked — licence expired**.
10. **T-10 Tier, one truth.** Pick a Gold driver: the list badge, the page header badge and the Financials tier are the same word and colour. Diamond has its own colour and is selectable in the Tier filter. While loading, the header shows a grey bar, never **BRONZE**.

### Words and chips

11. **T-11 Glossary sweep.** On the list, header, Overview, Financials, Cash Wallet, Profile, Service Quality and every pop-up, no screen shows: `TERMINATED`, `License`, `Cash logged`, `Record Payout`, `Write Off`, `Net Take-Home`, `True Settlement`, `Ledger Gross`, `SSOT`, `Cash washed`, `Rider Cx`, `Unavail`, `...`, or an ISO date where a week label belongs. **Pass:** every one of those is replaced by the glossary word, and every money value uses **J$**.
12. **T-12 One week label.** Every week reads like **Nov 2 – Nov 8, 2026** (en dash, year).

### States and connection

13. **T-13 Four states.** Open a driver, then each tab. **Pass:** while loading you see grey shapes (no `J$0.00`, no "0 hours", no **Great job**, no **No drivers**); loaded shows real values; a truly empty period says **No trips in this settlement week**; a failed block says **Couldn't load … — Try again** with dashes.
14. **T-14 Offline.** In devtools set Network to Offline, then change a tab and the week. **Pass:** one banner reads **You're offline. Showing what was last loaded.**, the last data stays, and no block shows zeros. Back online, the banner becomes **Back online. Try again** and Try again reloads only the failed blocks.
15. **T-15 Week change.** Change the settlement week. **Pass:** the old numbers stay at 60 % with **Updating…** until the new ones arrive; nothing flashes to placeholders.
16. **T-16 One period picker.** On every tab there is exactly one week picker (in the toolbar). **Pass:** Financials, Service Quality and Cash Wallet have no second "Financials period" or "Period" control, and choosing a week changes all of them.

### Tabs, addresses and Back

17. **T-17 Sub-tabs have addresses.** Open Financials → Settlement: the address ends `/financial/settlement`. Reload. **Pass:** Settlement is still open. Repeat for Profile → Notes (`/profile/notes`) and Cash Wallet → Payments log (`?view=ledger`).
18. **T-18 Back behaves.** From the list open a driver, move through Overview → Financials → Cash Wallet, then press the browser Back button three times. **Pass:** it walks back through the tabs and ends on the list with the search still there. **Back to drivers** from the page goes to the list and browser Back does not bounce you into the driver again.
19. **T-19 Wrong links.** Open `/drivers/not-a-real-id`. **Pass:** **We couldn't find this driver** with **Back to drivers** — no fake driver, no tabs. Open `/drivers/<id>/activity` with the module off: **Pass:** the address becomes `/drivers/<id>` and Overview shows (not a blank page).

### Top jobs, clicks

20. **T-20 Click counts.** From `/drivers`, count presses for each job and compare with section 10:
    - note icon → **Add note** pop-up = **1**;
    - the row's **Earnings (this period)** figure → that week in Cash Wallet = **1**;
    - row ⋮ → **Log cash** = **2** (week already chosen);
    - row ⋮ → **Pay driver** = **2** (week already chosen);
    - driver page ⋮ → **Assign car** = **2**;
    - driver page ⋮ → **Remove from fleet** = **2**;
    - a driver in Driver Settlements → **Cash Wallet**, correct week, **Settlements** view = **1**.
    **Pass:** every count matches, and each lands on the intended screen.

### The list's actions

21. **T-21 Row menu.** **Open driver** opens Overview; **This week** opens Cash Wallet → Settlements on the current week; **Log cash** opens the Log cash pop-up with the week filled; **Pay driver** opens the Pay driver pop-up (or is disabled with **Nothing owed this week**); **Add note** opens the small note pop-up with the cursor in the note box.
22. **T-22 Saved views.** Filter to At risk + Gold, type a search, then **Saved views → Save current filters…** → name it → Save. Change everything, then apply the view. **Pass:** status, tier, performance, follow-ups and search all come back. Delete it: **View deleted · Undo** appears and Undo restores it.
23. **T-23 Bulk confirm and progress.** Tick 2+ drivers → **Set inactive**. **Pass:** the confirm names the count and says **They stop getting trips.**; while it runs you see an **Updating … of …** line; it ends with a single result message and the rows show the new status. If any fail, the message reads **Updated X, Y failed — Try again** and only the failed rows stay ticked.
24. **T-24 Add driver keeps work.** Open **Add driver**, fill step 1 and type on step 2, press Escape. **Pass:** **Keep this draft?** appears; **Keep draft** → reopen → everything is still there; the draft is never blank; photos are kept while the dialog stays open.
25. **T-25 Add driver validation.** On step 2, clear the first name and the email, press **Confirm details**. **Pass:** both fields are marked at once, each with a plain sentence beside it, focus jumps to the first, and no error is delivered only as a pop-up message.
26. **T-26 Invite.** Open **Invite driver**, type `not-an-email`, press **Create invite code**. **Pass:** **Enter a valid email address** appears and no invite is created. With a valid email, the code screen appears and **Copy code** shows **Code copied**.
27. **T-27 Pending invites.** Open **Pending invites**. **Pass:** exactly one **Close**; **Cancel invite** asks first (or offers Undo); the empty state has **Invite driver**.

### Money pop-ups

28. **T-28 Log cash.** On a week with cash still held, press **Log cash**. **Pass:** the week is already chosen, the amount is focused, saving says **Saving…** and cannot be pressed twice, the week card updates, and the entry appears in the payments log with its week. Force a failure (devtools offline, then save): the typed work stays and the message is **We couldn't save this cash. Try again. If it keeps failing, contact support.**
29. **T-29 Pay driver confirms.** On a week where **Fleet owes**, press **Pay driver**. **Pass:** step 1 shows the amount prefilled; **Continue** shows **Pay Andre Campbell J$… by … for Nov 2 – Nov 8, 2026?**; **Not now** returns with everything kept; **Pay driver** records it. The disabled state says **Nothing owed this week**.
30. **T-30 Undo and delete name the thing.** Undo a payout, undo a write-off, delete an entry. **Pass:** each dialog names the amount and the week, the button matches the verb, **Not now** has focus first, and a double press cannot fire twice. After undo, the week card and Financials agree.
31. **T-31 Write off cash.** **Pass:** the cap is shown, an amount above it is refused beside the field, a reason is required, and success says **Cash written off.**
32. **T-32 Remove from fleet.** Try to remove a driver with something open. **Pass:** the blocker line reads **Cash is still held — J$…**, the body says **This driver still has things open. To confirm, type their name.**, the button stays off until the name matches, **Cancel** has focus first, Escape closes it, and when the check fails there is a **Try again**.

### Cash Wallet

33. **T-33 Phone wallet.** At 390 px open Cash Wallet → Payments log and the week cards. **Pass:** every amount is fully visible, each entry is a card (date+week, description, amount right), and there is no sideways scroll of the page.
34. **T-34 Wallet words.** The four cards read **Driver owes**, **Fleet owes**, **Cash returned**, **Awaiting bank clear**; the switch reads **Settlements** / **Payments log**; the week cards and the sheet use **Cash still held** and **Fleet owes** the same way.
35. **T-35 Green means settled.** No money button is green unless it is a settled state; the primary action for the week is indigo; **Write off cash** is a danger outline.
36. **T-36 Untagged entry.** Find or create an entry with no settlement week. **Pass:** the ordinary entry has a **Choose settlement week** button that opens **Log cash** in edit mode with the week picker shown and focused; saving tags it.

### Profile

37. **T-37 Update licence.** On a driver whose licence is expired, press **Update licence**, save a future date. **Pass:** the header, Profile and the list all show the same new date, **Dispatch blocked** disappears, and the card says **Can drive**. The past-date warning appears for a past date.
38. **T-38 Notes.** Press **Add note** from the toolbar. **Pass:** the cursor is in the note box; **Assign to** is a person picker, not an id box; **Save note** works and the note appears with the person's name. Signed in without edit rights, the composer is replaced by **You can read notes but not add them. Ask an owner or manager.**
39. **T-39 Documents.** Open a document's preview. **Pass:** a spinner first, then the document at a fixed size; a PDF shows as a PDF (or the failure state **Couldn't load this document — Open in new tab** if the copy has no PDF); Close returns focus to the eye button.
40. **T-40 Home search.** Type in **Search a home address** slowly and fast. **Pass:** one spinner, no flicker of old results, and **No addresses match** when nothing matches.

### Accessibility, look and size

41. **T-41 Keyboard only.** Do the whole of T-21, T-28 and T-30 with the keyboard. **Pass:** every control is reachable, focus is always visible as a 2 px indigo ring, pop-ups trap Tab, Escape closes, and focus returns to the opener.
42. **T-42 Screen-reader spot check.** With a screen reader, listen to the list, a card and a table. **Pass:** the row announces its name, the card announces its label and that it opens a breakdown, every table announces its column names, filters announce **Filter by status/tier/performance**, and images are silent decoration.
43. **T-43 200 % text.** At 200 % on a phone and a desktop, check the list, table, week cards, pager and pop-ups. **Pass:** everything wraps and grows, nothing overlaps or is cut, and every control is still 44 px.
44. **T-44 Dark mode.** Repeat T-07, T-33 and T-35 in dark. **Pass:** page darkest, cards one step lighter, raised rows lighter again; indigo buttons have white text; every chip's word is readable; focus rings visible.
45. **T-45 Contrast.** Check the rating number, the green licence badge, the paused filters and small grey print. **Pass:** at least 4.5:1 (large text 3:1).
46. **T-46 Motion.** With reduced motion on, open and change screens. **Pass:** no fades, no pulsing anywhere (including **Inactive**); nothing animates.

### Phone and shell

47. **T-47 Phone layout.** At 390 px on the driver page: the tab strip scrolls and the selected tab is in view; the page itself does not scroll sideways; the bottom section bar is pinned and does not cover the pager or a pop-up's buttons.
48. **T-48 Titles and skip link.** **Pass:** the browser tab reads **Andre Campbell · Drivers · Roam Fleet**, **Financials · Andre Campbell · Roam Fleet**, **Drivers · Roam Fleet**; the first Tab press reaches **Skip to content**, which jumps to the main region.
49. **T-49 Top search.** Type a driver's name in the strip search. **Pass:** it goes to `/drivers?search=…` with the name in the box. Type a plate: Vehicles. Unmatched text offers both searches.
50. **T-50 Vehicles link.** On a car, press the driver's name. **Pass:** that driver's page opens.
51. **T-51 Permissions.** Sign in as `mm-f01-viewer@local.test`. **Pass:** Drivers is not in the navigation, and opening `/drivers` shows no driver data. Back as the owner: all actions return.
52. **T-52 Nothing was lost.** Walk the list and all six tabs and confirm every control that existed before still exists and works: invite, add, export, saved views, bulk, vehicle assign/unassign, note, withdraw, repair (where permitted), payouts, write-offs, deletes, exports, filters, sub-tabs, sheets, pop-ups, and every deep link. **Pass:** nothing is missing; only the items this plan says are moved (the diagnostic) or removed (the dead Claim dialog) are gone.

**What these tests cannot prove on the test copy.** The partial-failure message in T-23, the "no car can be assigned" case in Assign car, a PDF in T-39, and live `Pay driver` / `Write off cash` where no week has money owed — check them in code review or on live; the pass rules above still apply where data exists.


