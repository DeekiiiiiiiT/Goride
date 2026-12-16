# Roam Fleet redesign — progress

Last updated: 16 Dec 2026 (evening: Fuel phone screens started).

**Why:** the iPhone App Store build of Roam Fleet shows most screens as squeezed desktop pages, and Apple will reject that. Every Fleet screen gets the new Stitch look for desktop (1440) and phone (390); tablets use the desktop layout, adjusted in code. Drivers and sign-in were done earlier (live in PR #118, #122, #130).

**Where the work is:** copy `C:\Roam\goride-fleet-stitch-dashboard`, branch `fleet-stitch-dashboard`. **Nothing from this branch is live yet.** The owner checks it on `http://localhost:3002` (built with `npx vite build`, served with `npx vite preview --port 3002`). Prompt files, Stitch exports and checklists are in `docs/stitch/`.

## Where we are

| Section | Stitch screens | Built in code |
|---|---|---|
| 1. App frame + Dashboard | Done | **Done** (not live) |
| 2. Vehicles | Done | **Done** (not live) |
| 3. Fuel | **Phone: being made by the owner** (4 of 63 done 16 Dec); web not started | Not started |
| 4–15 (Settings → Data Center) | **Not made yet** | Not started |

**Next chat starts here:** the owner is making the Fuel phone screens by hand and will say when they're done. Then check every screen against `01-fuel-phone.txt` (count all 63, look for faces/logos/non-Jamaica/garbled words/cut-off text), then the owner makes `02-fuel-web.txt` (55 screens, "Web" project), then build Fuel the same way as Dashboard and Vehicles. Putting Dashboard + Vehicles live is a separate step, only when the owner says so (code review first).

### Fuel phone Stitch screens (16 Dec)

- Project **"Roam Fleet Fuel Management"**, ID `13830003995806657369`, in the **stitch-deeki** account (App, Balanced). Design system `assets/b68d4b8acbf140759c5aed38a9d1ea3e`.
- Done: Screens 1–4 (Review Queue loaded; Transaction Logs loaded; Review Queue loading; Review Queue empty). Owner continues from **Screen 5**, 3 at a time.
- The file has **63 screens numbered 1 to 111 with gaps** (trimmed numbers kept). The README's "111" is the highest number, not the count. Screen 2 has no `----- SCREEN 2 -----` divider; it sits under Screen 1 in the first paste.
- Screen 2 drawing cuts off "J$53,906.56" in the Spend card and the search placeholder. Leave it: build these without clipping in code.
- DSH test (16 Dec): DSH made Screens 2–4 through its Stitch tools, then the owner stopped it (it used a lot of DeepSeek credit). DSH now has all 3 Stitch accounts (`stitch` = deeki, `stitch-livewareint`, `stitch-promocomcast`). Owner makes screens by hand from now on.

## What Dashboard + Vehicles got (16 Dec, on the branch)

- **Frame:** phone/tablet top bar and bottom bar, bells and account as phone sheets, app-wide offline banner.
- **Dashboard:** new look on all sizes; filter chips, vs-yesterday lines, filters kept in the web address, undo on unassign.
  - Phone (owner's trims): only a thin "Today's earnings" bar (no other cards, no date line); switch + earnings + search stay at the top while drivers scroll under; driver cards = driver picture with the car's picture below, plate only, no Open button (tap the name or ⋯ → View driver); no list heading/count; pager only when there is more than one page; no phone number in the ⋯ sheet.
  - **Driver order** (`dashboard/driverOrder.ts`): needs you now (cash still owed, or car waiting for hand-over) → driving today (most trips) → active with a car → active without a car → inactive; ties A–Z. "Active" = account switched on, not "worked recently". Owner kept these rules.
- **Log cash pop-up** (shared by Dashboard, driver page, Driver Settlements, Week Reconciliation settle step): banknote header; explainer line removed (kept for screen readers).
- **Vehicles list:** header, pill line switch, waiting banner, search + pill filters (phone: filter sheet), Cards/Table, filter chips, all states, pager, row ⋯ menu. Phone always shows cards. **Decode frame numbers removed completely** (button, pop-up, app calls and the 3 fleet-core routes; the shared decode helper stays, car matching uses it).
- **Vehicle page:** new look for header, driver/toll/fitness panels, 5 tabs (Performance in J$, white odometer card, Km tracking, Profile); ⋯ actions menu beside Lifetime earnings; opens at the top; title stacks on phone.
- **Add a vehicle:** gradient step bar (phone: numbers + "Step 1 of 6 · Fitness" line), gradient main buttons, plain Cancel; on phone the upload step has no privacy line or photo tips.
- **All 32 Vehicles pop-ups:** shared look (`vehicles/look/vehiclePage.css`, class `rvd`). Assign driver window no longer cuts off its button; Log fuel in brand colours and J$.

**Left on these two sections (small, not asked for yet):**
- Vehicle page on phone: top bar says "Fleet Vehicles" (Stitch: the car's name); Stitch's 3 small number boxes (earnings, odometer, 30-day trips) are not added.
- Odometer and Profile tabs: inner tables not fully redrawn to Stitch.
- Log service pop-up: its own step bar is still the old dark colour.
- Usage category / Plate class boxes show empty on test cars (saved value not in the list) — a data question.
- Needs checking on real data: the car picture in the Dashboard phone cards (test cars have no pictures).

## How to build a section

1. Read the section's Stitch screens (Stitch tools: `list_screens`, `get_screen`, `download_file`) and its prompt's FOR CLAUDE part (fixes to make in code).
2. Change the look only; keep every behaviour, hook, route and server call.
3. Phone = phone parts (sheets, cards, ⋯, Select mode, full-screen steps), never a squeezed desktop.
4. Check on the test copy (`vite build --mode testcopy --outDir build-testcopy`, serve on 3004, sign in from `%USERPROFILE%\.roam-testcopy\logins.json`): desktop 1440 and phone 393, every state. Then rebuild 3002 and commit.
5. Delivery (Rush) screens are parked: leave delivery views as they are.

## Screens still to make in Stitch

- Files: `C:/Roam/fleet-screens-to-make` — one paste-only file per section and device, in order (`01-fuel-phone.txt` … `26-data-center-web.txt`), plus `PROMPTS-ONLY.txt`. Full prompts stay in `docs/stitch/fleet-*-prompt.txt`.
- 1,076 screens after the 16 Dec trim: one shared set of loading/empty/error/offline screens (in the Fuel files); no tablet screens; look-alike pop-ups drawn once; no car pictures (the app makes its own).
- Per file: Fuel 63 phone / 55 web · Settings 16 / 13 · Maintenance 71 / 66 · Inventory 44 / 38 · Tolls 11 / 9 · Money 30 / 30 · Business Finance 69 / 67 · Week Reconciliation 77 / 77 · Driver Settlements 71 / 76 · Analytics 14 / 13 · Reports 21 / 20 · User Management 13 / 12 · Data Center 50 / 50.
- **Stitch accounts:** `stitch-deeki`, `stitch-livewareint`, `stitch-promocomcast`; about 30–50 screens a day each. A project belongs to one account. Make 2 screens first, then 3 at a time, and count every screen against the prompt.
- Add an account: `& "$env:USERPROFILE\.local\bin\claude.exe" mcp add stitch-<name> --scope user -e STITCH_API_KEY=<key> -- cmd /c npx -y @_davideast/stitch-mcp proxy` (shows up in new sessions only).

## Notes per section (read before building it)

- **3 Fuel:** 5 pages (Review Queue, Fuel Cards, Transaction Logs, Fuel Integrity, Configuration); pill strip on phone. Dispute/km-fix pop-ups belong to Week Reconciliation. Open: the Fuel Cards page crashed on the test copy on a fake card with a missing field — check data vs page first.
- **4 Settings:** keep only General, Integrations, Help & Training. System Hardening (incl. "Remove all test data") is deleted; the locked-records list moves to Fleet Admin → Health (Roam staff only).
- **5 Maintenance:** reuses the Vehicles Log service screens. Service ledger = History only. Keep the old "Earlier work orders" board as it is.
- **6 Inventory:** needs the `fleet_inventory_phase2_stock` switch (lower priority). Bugs: Retire with no confirm, Snooze gets no alert, Receive preview always "Phone Holder Mount", phone Lifecycle opens the wrong page, "Load starter list" opens empty, typewriter font.
- **7 Tolls:** tags show last 4 digits. Bugs: no web address, a tag can be retired while in a car, bulk import closes after 1.5 s with no result, no message when cars fail to load.
- **8 Money:** Tolls page only with Week Reconciliation on. Bugs: Owed to drivers has no web address and mixed permissions, errors show J$0.00/empty, browser pop-up on remove card/bank, mixed JMD/$/J$, wizard errors only as toasts.
- **9 Business Finance:** 4 pages without web addresses, inline errors, unsaved-changes guards, permission check on Mark repaid, keyboard rows, plain errors.
- **10 Week Reconciliation:** toll statements say Skip, never "No activity". Old Fuel/Tolls tabs and the classic toll desk are not drawn (toll desk stays in code). 32 fixes in the web file's FOR CLAUDE. Skip delivery screens (web 5–6, 17–18, 23–24, 63–64, 137–138; phone 3, 10, 13, 33, 70).
- **11 Driver Settlements, InDrive Wallet, Ledgers:** old Close Week/Restatements tabs are never shown (skip). Disputes tab needs `toll_disputes`. Bugs: no web addresses, raw server errors, browser pop-ups, Pay can run twice.
- **12 Analytics:** 4 rideshare pages; phone charts one per card. Fixes: Driver Analytics hides errors as empty, filters in the web address, Trip toolbar under header, chart text alternatives.
- **13 Reports:** 7 tabs; Business ties to Business Finance Overview; Year = sum of months.
- **14 User Management:** Staff, Join Requests, Activity, Fleet Tag card. Removing/lowering a role asks first; owner can't be removed; managers don't see alert phone numbers.
- **15 Data Center:** move staff tools out (File columns, Sync Uber Fleet, Toll Plaza data, Full System Restore, Erase All Data, Advanced calibration). Uber file checks need an AI key on the test copy.

## Delivery (Rush) — parked

Rideshare only. Delivery views stay as they are and show only to companies with delivery on. Known bug for later: delivery weeks never get a Week Reconciliation run (live calls the module `rush_deliveries`; `recon.ensure_ended_week_runs` looks for `rush_delivery`/`rush`).

## Test copy

- Bigger, live-shaped fake data is on branch `claude/sweet-hamilton-7db855` (not on main): 4 companies, odd live cases, logins `testbig-owner`, `testrush-owner`, `testnew-owner` (passwords only in the private logins file).
- Its last commit (`fffac7315`, Week Reconciliation on + closed weeks) **still needs the owner's OK to reload** — it wipes other sessions' test clicks.
- The 5181 test page shows an "@sentry/react" error (main folder missing the package); agents use their own build on 3004.
- DSH signs in to the test copy by itself: `C:\Users\deeki\.roam-testcopy\signin-browsers.mjs [account]`.

## Open items

- `trip_facts_sync` redoes its work about 50 times per saved trip (slow trip uploads on live) — worth its own fix.
- Unused old components to delete in a clean-up pass: `ExecutiveDashboard`, `FleetMetricCards`, `FinancialsView`, `DriverPerformanceView`, `VehiclePerformanceView`, `RealTimeView`, `PredictiveAnalyticsPanel`, `FleetMap`, `CheckInReviewModal`, `FixedExpensesManager`, old Business Finance tabs (`OverviewTab`, `PnLTab`, root `ExpensesTab`, `OwedToOwnerCard`), `SettlementPeriodNotes`, `EditAnomalyDialog`.
- Pages with no web address (refresh goes to the Dashboard): Tag Inventory, Owed to drivers, Business Finance pages, InDrive Wallet, Ledgers — fix in their sections.
- The "best on desktop" banner must stay hidden under 1024px.
