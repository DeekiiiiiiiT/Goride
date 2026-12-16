# Roam Fleet redesign — progress

Last updated: 16 Dec 2026.

**Why:** the iPhone App Store build of Roam Fleet shows most screens as squeezed desktop pages, and Apple will reject that. Every Fleet screen gets the new look for desktop (1440), tablet (768) and phone (390). Drivers and the sign-in screens are already done (live in PR #118, #122 and #130).

**Where everything lives:** the copy `C:\Roam\goride-fleet-stitch-dashboard` (branch `fleet-stitch-dashboard`). All prompt files, Stitch exports and checklists are in `docs/stitch/`.

## Where we are (16 Dec, end of day)

| Step | Status |
|---|---|
| 1. DSH writes the Stitch prompts | **Done for all 15 sections** |
| 2. Claude checks them | **Done: all pass** |
| 3. Make the screens in Stitch | Dashboard done. **Vehicles done** (web 1–161, phone 1–105). Everything else not started. **1,076 screens left** after the 16 Dec trim |
| 4. Build each section | **Dashboard section DONE 16 Dec (not live)** — incl. bell/account sheets, filter chips, vs-yesterday lines (later commit). Built (page, phone/tablet frame, offline banner, Log cash + Assign car look, filters in the web address, undo on unassign) on branch fleet-stitch-dashboard, not live. Checked on the test copy (big, new, manager logins). Left: Stitch bell/account bottom sheets (bells are still drop-downs, narrowed for phone), active-filter chips, +% vs yesterday lines. Next: Vehicles |

**Next session starts here:** build ("install") the Stitch screens into Roam Fleet, section by section, starting with the Dashboard, then Vehicles.

**Where the downloaded Stitch screens are:**
- Vehicles web 124–161 (new Stitch project, 37 screens): `C:/Users/deeki/Downloads/stitch_roam_fleet_vehicles_redesign/stitch_roam_fleet_vehicles_redesign` (one folder per screen, named like `assign_driver_desktop_loaded`).
- Earlier Dashboard and Vehicles screens: in their Stitch projects (see Section 1 and Section 2 below).

**16 Dec trim — the screens left to make are in `C:/Roam/fleet-screens-to-make`:**
- One paste-only file per section and device, numbered in the order to make them (`01-fuel-phone.txt` … `26-data-center-web.txt`), plus `PROMPTS-ONLY.txt` (all of them in one file). Each file = PASTE 1 (first paste), then SCREEN blocks. The original full prompts stay in `docs/stitch/fleet-*-prompt.txt`.
- Trimmed from 3,053 to 1,076 screens (owner's decisions, 16 Dec):
  - every page's loading / empty / couldn't load / no match / offline / couldn't save screens removed; ONE shared set kept (marked "SHARED STATE", in the Fuel files);
  - **no tablet screens** any more: tablets use the desktop layout, adjusted in code;
  - look-alike pop-ups (confirm/delete, done, error, filter, ⋯ menu, export, upload) drawn once (marked "SHARED POP-UP");
  - Data Center: one screen per repeated layout (marked "SHARED LAYOUT"), 227 → 100;
  - **no car pictures**: every screen with a picture spot says "NO CAR PICTURES" (grey box with a car outline); the app makes its own car pictures;
  - skipped screens (Settings tabs removed, delivery screens, old Close Week tabs) already taken out.
- When building: each page's own empty/error words come from the full prompt's FOR CLAUDE section; the shared screens give the look.
- The same rules are now in `~/.dsh/skills/ui-designer/SKILL.md` (rules 5, 8, 10, 11) and Claude's memory.

**Screens left per file (16 Dec):** Fuel 63 phone / 55 web · Settings 16 / 13 · Maintenance 71 / 66 · Inventory 44 / 38 · Tolls 11 / 9 · Money 30 / 30 · Business Finance 69 / 67 · Week Reconciliation 77 / 77 · Driver Settlements 71 / 76 · Analytics 14 / 13 · Reports 21 / 20 · User Management 13 / 12 · Data Center 50 / 50.

**Plan (owner):**
1. Build one section at a time, starting with Section 1 (Dashboard), the Roam Driver way:
   - own copy, built from the Stitch screens;
   - the owner checks it on a link that runs on the test copy with a test account;
   - match-Stitch pass ("N of M match");
   - code review;
   - full scenario list on the test copy;
   - live only when the owner says so.
2. Meanwhile the owner keeps making the remaining Stitch screens from `C:/Roam/fleet-screens-to-make`.

**Waiting on the owner:**
- OK to reload the shared test copy with the bigger fake data (see "Test copy" below).

## How each section is done

1. **DSH writes the Stitch prompts.** It writes 2 files per section: `fleet-<section>-web-prompt.txt` (desktop + tablet) and `fleet-<section>-phone-prompt.txt` (phone).
2. **Claude checks DSH's files.** It counts screens per size, looks for missing pop-ups and states, checks the words, garbled characters and old colours, confirms the brand block is the same, and spot-checks that the parts left out really are unused. If anything is wrong, Claude gives DSH a fix prompt or fixes the file itself.
3. **A Claude session makes the screens in Stitch.** It uses the Stitch MCP: 2 screens first, then 3 at a time. It checks every screen after each request, then saves `code.html` + `screen.png` per screen into `docs/stitch/fleet-<section>-web/` and `-phone/`, and writes `fleet-<section>-stitch-checklist.md`.
4. **Claude builds the section from the Stitch screens** (see the plan above).

## Stitch accounts and limits

- **3 accounts:**
  - `stitch-deeki` (first);
  - `stitch-livewareint` (second);
  - `stitch-promocomcast` (third, added 15 Dec).
- A Stitch project belongs to one account, so a new account starts new "… 2" / "… 3" projects.
- **Daily limit:** each account makes about 30–50 new screens plus fixes a day (fixes count too). With all 3 accounts, that's about 100–150 a day.
- **Add another account:** run `& "$env:USERPROFILE\.local\bin\claude.exe" mcp add stitch-<name> --scope user -e STITCH_API_KEY=<key> -- cmd /c npx -y @_davideast/stitch-mcp proxy`.
- A new account only shows up in sessions started after it was added.

## Rules every prompt follows

- The BRAND IDENTITY block is copied word for word from `docs/stitch/fleet-dashboard-web-prompt.txt` (web) and `fleet-dashboard-phone-prompt.txt` (phone).
- **Desktop** keeps the current top menu bar, with no left side menu.
- **Phone and tablet:**
  - The top bar has the page title, two bells and the avatar. There is no menu button.
  - The bottom bar has Dashboard, Drivers, Vehicles and More, and More opens the menu.
  - Phone screens use phone parts (sheets, cards, ⋯, Select mode, full-screen steps), never a squeezed desktop.
- There is no "best on desktop" banner anywhere.
- One view per SCREEN, and every SCREEN block stands on its own.
- States are their own screens: Loaded, Loading, Empty, No match and Couldn't load. Offline is drawn once per size per section. Small states (Saving…, a field error) are written in FOR CLAUDE, not drawn.
- Only what the app really shows: unused old components are left out.
- No people, other brands' logos, codes or IDs, dark mode or monospace font.
- Money is J$ with 2 decimals, and totals add up.
- **Rideshare only:** no delivery screens (see "Delivery (Rush) — parked").
- Sample company: Roam Jamaica Ltd. Today in the samples is Monday 9 November 2026.
- From Section 9 on, each file's FOR CLAUDE part has a **FIXES REQUIRED IN CODE WHEN BUILDING** list. Read it before building that section.

## Status per section

"Left to make" means screens still to make in Stitch after the skips.

| # | Section | Prompt screens (web / phone) | Checked | Stitch screens | Left to make | Built |
|---|---|---|---|---|---|---|
| 1 | App frame + Dashboard | 58 / 49 | Pass after 1 fix round | **All done** (web 56, phone 47) | 0 | Ready to build |
| 2 | Vehicles | 161 / 105 | Pass | **All done** (web 161, phone 105; 124–161 in Downloads folder) | 0 (old redo/fix list can be ignored: the app makes its own car pictures) | Not started |
| 3 | Fuel Management | 158 / 111 | Pass | Not started | 118 (phone 63, desktop 55) | Not started |
| 4 | Settings | 51 / 29 | Pass; skip 17 | Not started | 29 (phone 16, desktop 13) | Not started |
| 5 | Maintenance | 173 / 126 | Pass | Not started | 137 (phone 71, desktop 66) | Not started |
| 6 | Inventory & Asset Management | 147 / 126 | Pass | Not started | 82 (phone 44, desktop 38) | Not started |
| 7 | Toll Management (Tag Inventory) | 37 / 35 | Pass | Not started | 20 (phone 11, desktop 9) | Not started |
| 8 | Money (Earnings, Earnings Policy, Wallet, Owed to drivers, Tolls) | 117 / 85 | Pass (Claude fixed garbled text) | Not started | 60 (phone 30, desktop 30) | Not started |
| 9 | Business Finance (Overview, Statements, Expense Hub, Bank & Cards) | 231 / 170 | Pass | Not started | 136 (phone 69, desktop 67) | Not started |
| 10 | Week Reconciliation | 217 / 142 | Pass; skip 15 delivery | Not started | 154 (phone 77, desktop 77) | Not started |
| 11 | Driver Settlements, InDrive Wallet, Ledgers | 252 / 181 | Pass; skip 52 | Not started | 147 (phone 71, desktop 76) | Not started |
| 12 | Analytics (Fuel, Driver, Vehicle, Trip) | 59 / 43 | Pass | Not started | 27 (phone 14, desktop 13) | Not started |
| 13 | Reports | 91 / 61 | Pass | Not started | 41 (phone 21, desktop 20) | Not started |
| 14 | User Management | 58 / 39 | Pass | Not started | 25 (phone 13, desktop 12) | Not started |
| 15 | Data Center | 211 / 167 | Pass | Not started | 100 (phone 50, desktop 50) | Not started |
| — | Delivery (Rush) pages | — | — | **Parked** (rideshare only) | — | — |
| | **Total** | | | | **1,076 after the 16 Dec trim** (was about 3,070) | |

Every item in Fleet's menu is covered, except the parked delivery pages. Drivers and sign-in were done before this job.

## Section 1 — App frame + Dashboard

- Prompts: `fleet-dashboard-web-prompt.txt`, `fleet-dashboard-phone-prompt.txt`.
- Skipped on purpose (they add nothing): web SCREEN 56 and 58, phone SCREEN 47 and 49.
- Stitch projects:
  - [Dashboard Web](https://stitch.withgoogle.com/projects/9965043520712766578)
  - [Dashboard Phone](https://stitch.withgoogle.com/projects/11766437548671312790)
  - "Roam Fleet – Dashboard Web 2" on livewareint (tablet SCREENs 49, 51–55 and 57).
- Checklist: `docs/stitch/fleet-dashboard-stitch-checklist.md`. Exports: `fleet-dashboard-web/` (56) and `fleet-dashboard-phone/` (47).
- Don't build the delivery screens: web 18–27 and 42–48, phone 2, 9–12, 16 and 33–39.
- Small Stitch drift to fix in code when building:
  - "Needs attention" chips are indigo, not amber.
  - The logo says "Roam" instead of "Roam Fleet".
  - Some desktop menu words are missing.
  - Avatars don't always use the driver's colours.
  - Made-up numbers appear on pages dimmed behind pop-ups.
  - Long names are cut off on phone.
- Removed in the fix round: 8 "Fleet insights" pages and the Check-in review pop-up. They came from old code the app never shows.

## Section 2 — Vehicles

- Prompts: `fleet-vehicles-web-prompt.txt`, `fleet-vehicles-phone-prompt.txt`.
- **Paused 15 Dec. Resume from the notes:** `C:/Users/deeki/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_bec384f1-a825-44c4-a66d-6442bba61014/vehicles-stitch/RESUME.md`. Say "continue Vehicles from the resume notes".
- Made: web 123 of 161, phone 105 of 105. Next: web screens 124–161 (request file `web-b124.txt`, 13 requests).
- Stitch projects:
  - deeki: [Vehicles Web](https://stitch.withgoogle.com/projects/1059668612496095438), [Vehicles Phone](https://stitch.withgoogle.com/projects/5068112146232637648)
  - livewareint: "Vehicles Web 2" (13510921170446198403), "Vehicles Phone 2" (13041507820848540759)
  - promocomcast: "Vehicles Web 3" (18156082455491596697), "Vehicles Phone 3" (15250795040033101734)
- **Still to fix (each only on the account that made it):**
  - promocomcast: 10 tablet screens came out at phone width and must be redone (83, 91, 93, 96, 100, 110, 112, 116, 118, 120). About 20 late web screens need one look.
  - livewareint: web 17 (blank car pictures), 47, 57, 58, 66; phone 74, 75, 76.
  - deeki: web 27, 29, 42, 43; phone 1 and 3–8 (car maker badges).
- Don't build the delivery screens: web 3–4 and phone 2. Web 22–24 and phone 14–16 (frame/VIN decode) are rideshare and stay.
- 15 Dec: Claude fixed 16 broken footer lines in the web prompt file. They said "[object Object]"; they now say "Step N of 5" (the same as the app), or the hint was removed where there is no step.
- Left out because the app never opens them: the fixed-expense pop-up, the old odometer dialog, and the odometer pop-ups that only open from fuel reconciliation.

## Section 3 — Fuel Management

- Prompts: `fleet-fuel-web-prompt.txt` (109 desktop + 49 tablet = 158) and `fleet-fuel-phone-prompt.txt` (111).
- Covers the 5 pages: Review Queue, Fuel Cards, Transaction Logs, Fuel Integrity and Configuration. On phone and tablet, a pill strip switches between the 5 Fuel pages.
- Left out:
  - Dispute and km-fix pop-ups: these only open from Week Reconciliation (Section 10).
  - Fuel Analytics (Section 12) and Tag Inventory (Section 7).
- **Open finding:** on the test copy, the Fuel Cards page crashed ("Component Integrity Failure") on a fake card with a missing field. Before building Section 3, check whether the test data is wrong or the page breaks on a blank field.

## Section 4 — Settings

- Prompts: `fleet-settings-web-prompt.txt` (27 desktop + 24 tablet = 51) and `fleet-settings-phone-prompt.txt` (29).
- **Owner decision, 15 Dec:** the System Hardening and Maintenance tabs come out of customer Settings completely. Settings keeps General, Integrations and Help & Training.
  - System Hardening is deleted, including the "Remove all test data" button. The test copy now covers testing, and the button really deleted data.
  - The useful part of the Maintenance tab (the locked-records list) moves to Fleet Admin → Health as one card, for Roam staff only.
- **Skip in Stitch:**
  - Web SCREENs 21–30 and 34.
  - Phone SCREENs 14–19.
  - That leaves 40 web and 23 phone screens.
  - The remaining screens still draw 5 tabs (and 5 rows on the phone Settings home). Build them with 3.

## Section 5 — Maintenance

- Prompts: `fleet-maintenance-web-prompt.txt` (117 desktop + 56 tablet = 173) and `fleet-maintenance-phone-prompt.txt` (126).
- Reuses the Section 2 Log service screens; they are not redrawn.
- "Take from settlement" and Owed to drivers are in Section 8.
- The hub's Service ledger is History only. The Outstanding/History panel lives on the vehicle page (Section 2).
- Not drawn, keep as it is when building: the old "Earlier work orders" board (`WorkOrdersTab`). It only appears while a company still has an open work order from the old system.

## Section 6 — Inventory & Asset Management

- Prompts: `fleet-inventory-web-prompt.txt` (113 desktop + 34 tablet = 147) and `fleet-inventory-phone-prompt.txt` (126).
- The whole page needs the `fleet_inventory_phase2_stock` switch on. While it's off, customers don't see Inventory in the menu, so it is lower priority for the App Store.
- Real app bugs DSH found, to fix when building:
  - Retire runs with no confirm from the asset row menu.
  - Snooze never gets the alert it should snooze.
  - The Receive preview always shows "Phone Holder Mount".
  - The phone "Lifecycle" action opens the wrong page.
  - "Load starter list" opens an empty import.
  - The old inventory styles still use a typewriter font.

## Section 7 — Toll Management (Tag Inventory)

- Prompts: `fleet-tolls-web-prompt.txt` (29 desktop + 8 tablet = 37) and `fleet-tolls-phone-prompt.txt` (35).
- Tags show only their last 4 digits on screen.
- Real app bugs DSH found, to fix when building:
  - Tag Inventory has no web address of its own, so reloading the page goes back to the Dashboard.
  - A tag can be retired while it's still in a car.
  - Bulk import closes itself after 1.5 seconds with no result screen.
  - When cars fail to load in Assign tag, there is no message.

## Section 8 — Money

- Prompts: `fleet-money-web-prompt.txt` (79 desktop + 38 tablet = 117) and `fleet-money-phone-prompt.txt` (85). Claude repaired 35 garbled lines (â€” etc.) in the web file's FOR CLAUDE part; the pasted screens were clean.
- Tolls (Toll health) shows only with the Week Reconciliation switch on.
- Real app bugs DSH found, to fix when building:
  - Owed to drivers has no web address in the page list, and its menu and page use different permissions.
  - Errors show J$0.00 or "empty" instead of "Couldn't load" (Earnings, Policy, Wallet).
  - Removing a card or bank account uses a browser pop-up.
  - Amounts are mixed between JMD, $ and J$.
  - Policy wizard errors only show as toasts.

## Section 9 — Business Finance

- Prompts: `fleet-business-finance-web-prompt.txt` (70 desktop + 70 tablet + 91 desktop pop-ups = 231) and `fleet-business-finance-phone-prompt.txt` (170).
- Covers Overview, Statements (P&L, Balance Sheet, Cash Flow, Projections, Notes, Set up), Expense Hub (Expenses, Approvals, Renewals) and Bank & Cards (Transactions, Deposits, Statements, Accounts).
- On the test copy, Expense Hub was switched off and Bank & Cards had no accounts, so most loaded screens were drawn from code.
- Fixes to make when building are listed in the file:
  - the 4 pages have no web addresses of their own;
  - inline errors and unsaved-changes guards;
  - a permission check on Mark repaid;
  - rows that can be used with a keyboard;
  - plain-word errors.

## Section 10 — Week Reconciliation

- Prompts: `fleet-week-recon-web-prompt.txt` (76 desktop + 76 tablet + 65 desktop pop-ups = 217) and `fleet-week-recon-phone-prompt.txt` (142).
- Toll statements always say Skip, never "No activity".
- Everything was drawn from code, because the Week Reconciliation switch was off in the test copy. The bigger test data turns it on, the same as live (waiting for the owner's OK to reload).
- Not drawn:
  - the old Fuel/Tolls hub tabs, which were removed in code;
  - the classic toll desk (tollDisputes switch off). It must stay in code until that switch is removed.
- The 32 code fixes are in the web file's FOR CLAUDE section, for example:
  - an in-app confirm for Mark no activity;
  - plain week labels;
  - no Trip ID on screen;
  - a settlement error state;
  - an enforced reopen checkbox.
- Don't build the delivery screens: web 5–6, 17–18, 23–24, 63–64 and 137–138; phone 3, 10, 13, 33 and 70.

## Section 11 — Driver Settlements, InDrive Wallet, Ledgers

- Prompts: `fleet-settlements-web-prompt.txt` (82 desktop + 82 tablet + 88 desktop pop-ups = 252) and `fleet-settlements-phone-prompt.txt` (181).
- **Skip (never shown):** the old Close Week and Restatements tabs only appear when Week Reconciliation is OFF, and live has it on for every company.
  - Web: skip 73–96 plus pop-ups 196–203.
  - Phone: skip 43–54 plus 89–96.
  - Only the hand-off card to Week Reconciliation is needed.
- The Disputes tab needs the `toll_disputes` switch on.
- Real app bugs DSH found:
  - InDrive Wallet and Ledgers have no web address, so a refresh lands on the Dashboard.
  - Raw server errors are shown to the user.
  - Several actions use browser pop-ups.
  - Pay can run twice.

## Section 12 — Analytics

- Prompts: `fleet-analytics-web-prompt.txt` (23 desktop + 23 tablet + 13 desktop pop-ups = 59) and `fleet-analytics-phone-prompt.txt` (43).
- Covers the 4 rideshare pages: Fuel, Driver, Vehicle and Trip Analytics. Courier and Delivery Analytics are parked.
- Phone charts are redrawn for phone: one per card, fewer labels, tap for values.
- Fixes to make when building:
  - Driver Analytics hides errors as "empty";
  - only Trip Analytics keeps its filters in the web address;
  - the Trip toolbar slides under the header;
  - charts need table/text alternatives.
- The test copy has no GPS, so the trip map and areas were drawn from code.

## Section 13 — Reports

- Prompts: `fleet-reports-web-prompt.txt` (31 desktop + 31 tablet + 29 desktop pop-ups = 91) and `fleet-reports-phone-prompt.txt` (61).
- Covers all 7 tabs (Business, Cars, Drivers, Fuel, Tolls, Maintenance, Year end), the period picker, export and scheduled emails.
- The Business tab ties to the Business Finance Overview numbers, and the Year tab equals the sum of its months.

## Section 14 — User Management

- Prompts: `fleet-users-web-prompt.txt` (21 desktop + 21 tablet + 16 desktop pop-ups = 58) and `fleet-users-phone-prompt.txt` (39).
- Covers Staff, Join Requests, Activity, the Fleet Tag card and the staff invite banner. The owner, manager and no-access views are each drawn.
- The Drivers & Couriers tab content belongs to the Drivers section (done); only its tab button is drawn.
- Safety rules:
  - removing someone or lowering their role always asks first;
  - the owner can't be removed;
  - managers don't see alert phone numbers.

## Section 15 — Data Center

- Prompts: `fleet-data-center-web-prompt.txt` (51 desktop + 51 tablet + 109 desktop pop-ups/steps = 211) and `fleet-data-center-phone-prompt.txt` (167).
- **Staff/system tools** flagged by DSH, to move out of the owner's Data Center when building:
  - File columns;
  - Sync Uber Fleet;
  - Toll Plaza data;
  - Full System Restore;
  - Erase All Data;
  - Advanced calibration report.
- Uber file checks fail on the test copy ("Gemini API Key not configured"). DSH suggests making the preview work without AI.

## Delivery (Rush) — parked (owner, 15 Dec)

- **Rideshare only for now.** No delivery screens are designed, made in Stitch or rebuilt.
- Delivery views stay exactly as they are in code. They still show only to companies with delivery turned on, and the delivery switch and menu items keep working as today.
- The delivery screens to skip are listed under Sections 1, 2 and 10 above.
- Inside rideshare screens, a "Delivery Operations" menu word, a Rideshare / Delivery switch or a delivery kit row may appear. That's fine, because the code already shows them only when delivery is on.
- Known bug, left for later: delivery weeks never get a Week Reconciliation run, on live too. Live calls the module `rush_deliveries`, but `recon.ensure_ended_week_runs` only looks for `rush_delivery` or `rush`. The last delivery week runs are from October.

## Test copy (fake data for testing)

- **The bigger, live-shaped fake data is built.** Session "Make the test copy look like real Fleet data", branch `claude/sweet-hamilton-7db855` (not on main yet).
  - **4 companies:** Harbour (26 weeks), a big company (40 drivers, 38 cars), a delivery company and a brand-new empty company.
  - **The odd cases from live:** long names, missing phones, drivers who left, cancelled trips and every fuel review state.
  - **Logins:** 3 new owner logins (`testbig-owner`, `testrush-owner`, `testnew-owner`); passwords only in the private logins file.
- The shared test copy has been reloaded once with this data.
- The latest commit (`fffac7315`) also turns Week Reconciliation on, the same as live, and adds about 25 closed weeks plus one open week. **This one still needs the owner's OK to reload** (it wipes other sessions' test clicks).
- The Fleet test page on 5181 shows an "@sentry/react" error: the main folder is missing that package. Agents use their own built copy on port 3004 instead.

## DSH test sign-in (set up 15 Dec)

- DSH's browser is now its own browser that starts signed in to the test copy. It no longer uses the owner's Chrome.
- The sign-in helper is private, on this computer only: `C:\Users\deeki\.roam-testcopy\signin-browsers.mjs [account]`. The default account is `fleetOwner`; others include `bigOwner`, `fleetManager`, `newOwner` and any key in logins.json.
- The DSH skills were changed to sign in on the test copy by themselves, never asking the owner. Backups are in `C:\Users\deeki\.dsh\skills-backup-2026-12-15`.
- A one-line project rule about the helper is saved on branch `testcopy-signin` (worktree `C:\Roam\goride-testcopy-signin`). It goes to main with the next real merge, because a merge redeploys every server function.

## Open items found along the way

- **Security fix LIVE (16 Dec):** PR #138 + #139 merged (main 30d0ac7a3), fleet-core deployed, SQL `20261216090357_fleet_strict_org_rpcs` applied with its logbook line. Stamping run `d9e97bc2-c33e-4edc-a6df-dcb710dd81ca` stamped 1,330 old records to the owner (incl. 4 budgets, 3 earnings policies, the Uber integration); 253 shared catalogue rows left shared; 4 test-junk rows hidden. Switch `strict_org_isolation` turned ON 10:28 UTC. Undo: switch off (Dominion platform owner, POST /admin/feature-flags/strict_org_isolation {enabled:false}); stamps undo with /admin/kv/undo-org-stamp + that runId. Follow-ups done in PR #140: drivers can only send a handover as themselves; Dominion pictures test date pinned.
- `trip_facts_sync` (a database step) redoes its work about 50 times for every trip saved, which slows trip uploads on live. Worth its own small fix.
- The offline banner (`OfflineStatusIndicator`) exists but is never shown. The new frame adds an app-wide offline banner.
- The "best on desktop" banner (`DesktopRecommendedBanner`) must stay hidden under 1024px.
- Unused old components can be deleted in a clean-up pass: `ExecutiveDashboard`, `FleetMetricCards`, `FinancialsView`, `DriverPerformanceView`, `VehiclePerformanceView`, `RealTimeView`, `PredictiveAnalyticsPanel`, `FleetMap`, `CheckInReviewModal`, `FixedExpensesManager`, old Business Finance tabs (`OverviewTab`, `PnLTab`, root `ExpensesTab`, `OwedToOwnerCard`), `SettlementPeriodNotes`, `EditAnomalyDialog`.
- Several pages have no web address of their own, so a refresh goes back to the Dashboard: Tag Inventory, Owed to drivers, the Business Finance pages, InDrive Wallet and Ledgers. Fix these when building each section.
