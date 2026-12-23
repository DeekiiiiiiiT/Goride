# Roam Fleet new phone screens: checks

The screens follow the six phone screen rules (factory `core/design-rules.md`, 24 to 29). Desktop and tablet keep their own layout.

## Where we stopped (23 Dec 2026)

**State:** built, checked, reviewed and saved in local commits on branch `fleet-phone-rules` (folder `C:/Roam/goride-fleet-phone-rules`, from main ad96a3831). **Not pushed, not live, no Play release.** Keep using this folder and slot a: no second copy. Never stash or reset it.

**Last checks (23 Dec, after the second look):** screens 292 of 294 (all 147 at 393 × 852; the two left are 360 × 640 only: Bank & Cards Deposits starts its list 206px down, and picking drivers has tall rows). Section checks 520 pass, 0 fail, 38 can't run on the test copy or on that size. Frame checks: phone 50, tablet 18, desktop 3. Tag checks: all 41 have passed, over several runs. Unit tests 2,699 pass. Types: 194, the same as before the job.

**On the phone (23 Dec):** the owner used Roam Fleet TEST and is happy with it. That build is from before the 7 review fixes below.

**Code review (23 Dec): 7 found, 7 fixed.** Settlements: opening Approvals drops the picked weeks. Data Center: Back forgets uploads ticked for deletion, and Check import goes back one step and asks before dropping the files. The phone's Back does nothing while something is saving. Maintenance alerts open Maintenance. Fuel Integrity: Select mode ends after accepting or when the week or filter changes. Checks after the fixes: Settlements 34, Settings 29, Fuel 70, Maintenance 60, frame 79, screens 292 of 294 (the same two), unit 2,702; types 194 as before.

**Next, in this order:**
1. Start again: `pnpm testcopy:slots` (slot a must be free), then `pnpm testcopy --slot=a --built --only=fleet`. Link: http://localhost:5181
2. Phone: owner plugs it in and unlocks it. Run `node scripts/driver-phone-relay.mjs` in the background, then `node scripts/driver-phone-build.mjs --app=fleet --release-like`. "Roam Fleet TEST" (fake data) sits beside the real Play app, which must not be touched.
3. Done 23 Dec: the owner is happy with the phone build.
4. Fixed 23 Dec: the row of page buttons in Business Finance opened with the current page off to the side (InDrive Wallet, 220px). The row now places itself when it appears (`useCurrentInView`); Money and Fuel use it too. Frame checks 25 to 27 cover it: phone 50, tablet 18, desktop 3 pass.
   The "Second look" list below is fixed (23 Dec).
5. Done 23 Dec: saved and code reviewed.
6. Each needs its own clear yes: push + PR, merge/live, then a Play release (number 9 or higher; run `cap:sync` first; the .aab goes only in `C:/Roam/Goride/apps/fleet/android/app/release/`).
7. After live: free the slot, then ask before removing the folder and branch, or the test app on the phone.

**Follow-ups, not part of this job:** "Add note" on Drivers opens Documents; some lists say "none yet" when loading failed; Fuel Configuration shows standard numbers when settings can't load; Roam Driver and Roam Plug Android also lack `ACCESS_NETWORK_STATE`.

**Helper scripts** (outside the repo; they hold fixed paths to the old temp folder, so check the paths first): `C:/Users/deeki/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_93e09959-d61c-4f28-8540-5f0fb30e1b26/fleet-phone-tools/`. `ph9.mjs` = bar and cards on the phone, `big.mjs` = largest text on the phone (puts the size back), `build.sh` = load new code into 5181, `chk.sh` = types, `eol.mjs` = line endings before a commit.

## Second look: fixed (23 Dec 2026)

All 11 groups below are fixed, and every phone page was looked at by eye again. The list is kept as the record of what was wrong.

Not seen: the trip route map (the fake trips have no places); saving in step 5 of Week Reconciliation (looked at with made-up answers, never saved); loading, empty and failed versions of every page.

**Also fixed on tablet and desktop:** names cut at the letter "s" in Week Reconciliation step 5; deleting in Data Center crashed.

**Tag checks (`playwright.ttag-pull.config.ts`):** build Fleet with `VITE_TTAG_TEST_ORIGIN=http://localhost:5185` and run `node apps/ttag-extension/test-site/server.mjs --port 5185` first. Without them the test opened the real T-Tag sign-in page (23 Dec; nothing was typed or sent). The test now blocks that site.

**Found, not fixed (own jobs):**
- Browser pop-ups (`confirm`/`alert`): `CloseWeekUberReimportDialog`, `StopToStopTripWindowSheet`, `ImportsPage`, `OfflineSyncManager`, `FixedExpensesManager`, `VehiclesPage`, `commitUberImportFromFiles`, `fillPlausibilityGate`, `trips/ReportGenerator`.
- `pages/FuelManagement.tsx` calls `recoverIfAlreadyLocked` where it doesn't exist (only on one error path).
- `driverAnalyticsAggregates` and `fuelAnalyticsAggregates` write "$", not "J$" (put right on the phone only).
- `DriverAssignmentModal` shows made-up facts on desktop.

## What the second look found (23 Dec 2026)

The owner found Tag Inventory breaking the rules. The checker had passed it: it proves the bars, touch sizes and scrolling, but nothing in it fails a page for rule 25 (one job), rule 28 (fits the first view) or number cards that scroll away. All 156 pages and 149 pop-ups at 393 × 852 were then looked at by eye. Loading, empty, failed and no-signal versions were not looked at again.

**0. Checker first.** Fail a page when: number cards sit in the scrolling part above a list; the first row of the list starts below the middle of the screen; filter boxes or explaining sentences sit above the list; a chip or card is cut off; an internal code shows.

**1. Broken**
- Maintenance home: Overdue service and No odometer reading show twice (one row leaks in from By vehicle).
- Work orders: two search icons.
- Log service opened from a car: shows the car's internal code, not its name and plate.
- Driver Settlements: the Cash held / Awaiting clear card runs to the right edge; the chosen chip (Cash logged, Paid out) is cut off. Ledgers: Statement summary cut off.
- Fuel "What we monitor": the X covers the words.

**2. Number cards too big, or scroll away with the list** (one slim still card, like Drivers): Tag Inventory, a tag's page, Tolls, Earnings, Wallet, Owed to drivers, Fuel Cards, Fuel Integrity, Inventory home, Inventory alerts, Vehicle kits, Papers, Service ledger, Week Reconciliation (both tabs), Bank deposits, Expense Hub, Business Finance Overview, Statements (Profit & Loss, Balance Sheet, Projections), a driver's Financials and Cash Wallet, a car's Performance, all 7 Reports, the summaries of Fuel, Driver, Vehicle and Trip Analytics.

**3. More than one job on a page** (own tab or screen): Owed to drivers + Drivers to return; Work orders (money owed + 3 lists); Bank accounts + rules + company IDs; Tolls (cards + nightly check + weeks); a tag's page (balance + numbers + transactions + car history); Settings General (4 sections); Join Requests + Fleet Tag; a driver's Overview and Personal information; a car's Odometer; the tabs of Fuel, Driver, Vehicle and Trip Analytics; Reports.

**4. Filters and dates taking up the page** (behind the filter icon): Fuel Analytics, Driver Analytics, Fuel logs, Full Tanks, Fuel Integrity, Stop to stop, a car's Performance and Km tracking, Vehicle Analytics Service.

**5. Three rows of tabs before the content**: Driver Settlements, Statements, Ledgers (4 on Statement summary), Fuel Integrity, a driver's Financials, a car's Profile and Km tracking.

**6. Cards too tall**: Fleet Vehicles (one car fills the screen), Review Queue, InDrive Wallet, Earnings, Find parts, Vehicle kits, Data Center, Drivers & Couriers.

**7. Explaining sentences and notices on the page** ((i) or the bell): Wallet payment methods and payout, Earnings Policy, T-Tag pull notice on Tag Inventory, Fuel Cards, Awaiting statement, Fuel Configuration, Bank deposits, Renewals, Statements, Disputes, Restatements, Schedule, Help, Reports "Before this report is final", most pop-up headings.

**8. Empty gaps under the still part**: Owed to drivers, Reports, Data Center, Fuel Analytics, Statements, Expense Hub, a car's pages, all Week Reconciliation steps.

**9. Tables and internal words**: tables cut off sideways in Fuel, Driver and Vehicle Analytics; codes such as long IDs, "zero_distance", "bank_transfer", "Account:Toll:Suspense", "N+1 fetch", "storage://".

**10. Pop-ups that are squeezed desktop boxes** (bottom sheets): Assign driver (two columns), Update odometer, Delete vehicle, Invite staff, Log service car picker, Data Center fields.

**11. Old look**: User Management, the Analytics pages, Fuel Cards, Fuel Configuration, Data Center.

**Fine as they are**: Dashboard, Drivers, Stock, Assets, Movements, Settings home, Integrations, By vehicle, Requests, Add a vehicle, the menu, most forms.

## Run on the PC (test copy, fake data)
Start it with `pnpm testcopy --slot=a --built --only=fleet`. Set `TESTCOPY_SLOT` for another slot.

| What it proves | Command |
|---|---|
| Every phone screen, on a normal and a small phone | `node C:/Users/deeki/.dsh/factory/tools/check-screens.mjs --config e2e/screen-check/fleet.screens.mjs --themes light --sizes phone,small` |
| Money schedule and toll tag pop-ups | the same, with `FLEET_MADE=1` (makes a test policy and two tags, and removes them) |
| Long pop-ups: every field can be reached | `node e2e/screen-check/fleet-long-pop-ups.mjs` |
| Bell, search, no signal, phone Back, light only, bigger screens unchanged | `pnpm check:fleet-frame` |
| The jobs people do on each page | `pnpm check:vehicles`, `check:fuel`, `check:maintenance`, `check:inventory`, `check:tolls`, `check:money`, `check:settlements`, `check:weekrecon`, `check:bf`, `check:settings` |

## Result: 22 Dec 2026
All on the test copy with fake data. The parts touched by the last fixes were run again after them.

**Phone (393 × 852) and small phone (360 wide): 746 of 762 screen checks pass.** The other 16, with the reason:

| Check | Why it stays |
|---|---|
| Known fill, Driver claim, Split payment, Edit card, Add card (fields below the fold) | Long pop-ups that scroll as a whole. The long pop-ups script proves every field can be reached (6 of 6 pop-ups). |
| Car menu and staff menu (icons "covered") | A menu is open on top; expected. |
| Vehicles with no match (search already open) | The check itself opens the search. |

Couldn't be opened by the script, before or after this work: Business Finance top up a driver, trip route, log trips step 2. Fuel configuration with no signal was measured as a screen, but the page's own code logs a failed request there; it did before too.

**Jobs people do (scenarios)**

| | Pass | Can't run on the test copy |
|---|---|---|
| Phone | 263 of 279 | 11 don't apply to a phone or need live data; Maintenance 13, 15, 16, 17 need a car with a service schedule; Fuel 4 needs a fill that can be rejected |
| Desktop | 248 of 279 | 27 are phone-only or need live data; the same 4 Maintenance ones |

**Bell, search, no signal, phone Back, bigger screens:** 27 of 27.
**Unit tests:** 2,699 pass, 1 skipped.

**Bigger screens unchanged:** 233 tablet and 241 desktop pictures lined up with the ones from before. Desktop is the same apart from fake data added on the way. Tablet has the new flat bottom bar, one bell with a count, and the same page under it.

## On a real Android phone
Only what a real phone can prove. Use "Roam Fleet TEST" (fake data), which sits beside the real app: `node scripts/driver-phone-build.mjs --app=fleet --release-like`, with `node scripts/driver-phone-relay.mjs` running.

| # | Do this | It passes when |
|---|---|---|
| 1 | Open the app from its icon. | It opens on Dashboard and doesn't crash. |
| 2 | Dashboard, Drivers, Vehicles, Statements. | The clock can be read above the top bar. The bottom bar is solid, clear of the phone's own buttons. |
| 3 | Same, with swipe buttons, then 3 buttons (put back after). | Same as 2. |
| 4 | Tap the first and last box on: Sign in, Log fuel, Add card, Receive stock. | The box and the main button both show above the keyboard. |
| 5 | Phone's Back on: a car's page, the bell, More, Filters, Receive stock, Dashboard. | It closes what is on top, then goes back a page. On Dashboard the app steps aside. |
| 6 | Airplane mode on, then off. | The bell says no signal. The page does not move. |
| 7 | Text size at its largest (put back after). | Money, names and buttons are not cut off. |
| 8 | Scroll a long list with your thumb. | Only the list moves, and it is smooth. |

### Result: 22 Dec 2026, Redmi 12, Android 15
**8 of 8 pass**, on the build shrunk like the Play one. Swipe buttons, text size and airplane mode were put back after.

Found on the phone and fixed:
- **No signal was never shown.** Android tells a page about the signal only if the app asks (`ACCESS_NETWORK_STATE`). Added.
- **Log fuel: the keyboard left "Cash Amount" behind the Save bar.** Boxes in pop-ups now stop above it (`globals.css`).
- **Largest text: money was cut off or split over two lines** on Drivers, Statements, Overview, InDrive Wallet, Ledgers, Settlements, Earnings and Trip Analytics. A card that needs more room now takes its own row (`fit-2`, `fit-3`). 27 pages checked. The big number on Wallet still moves onto a second line, in full.

Found by the owner on the phone (23 Dec), fixed:
- **The bottom bar sat on the phone's own buttons.** The orange TEST COPY strip pushed the page down by its own height. It now takes its room at the top (`--test-bar`). The scripts used to hide the strip, so they missed it: checks 23.1 to 23.8 now leave it on.
- **Drivers: the number card scrolled away with the list.** It now stays still and the list slides under it (`PhoneTotals`). Same on By vehicle, Work orders, Fuel logs, Review queue, InDrive Wallet, Ledgers and Driver Settlements. Where the cards would leave the list too little room (tiny phone, largest text, keyboard open) they scroll as before.
- On the phone after the fix: 11 of 11 pages pass (bar clear of the buttons, only the list moves).
