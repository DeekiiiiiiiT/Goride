# Roam Fleet redesign — progress

Last updated: 19 Dec 2026 (Week Reconciliation LIVE via PR #152; Business Finance phone built, waiting for the owner's try).

**Why:** the iPhone App Store build of Roam Fleet shows most screens as squeezed desktop pages, and Apple will reject that. Every Fleet screen gets the new Stitch look for desktop (1440) and phone (393).

**Where the work is:** copy `C:\Roam\goride-fleet-stitch-dashboard`, branch `fleet-stitch-dashboard` (kept for the next sections; it holds everything live so far). Owner's link: port 3002 (`npx vite build` then `vite preview --port 3002`). Test-copy build: port 3004 (`npx vite build --mode testcopy --outDir build-testcopy`, then `vite preview --mode testcopy --outDir build-testcopy --port 3004`). Both servers were stopped on 18 Dec; start them again at the start of the next session.

## Where we are

| Section | Stitch screens | Built in code | Free checks |
|---|---|---|---|
| 1. App frame + Dashboard | Done | **LIVE** (PR #141) | Scenarios only (owner changed it; no Stitch check) |
| 2. Vehicles | Done | **LIVE** (PR #141, fixes #145) | `pnpm check:vehicles` (+ `:side-by-side`) |
| 3. Fuel | Done | **LIVE** (PR #141, checks + fixes #147) | `pnpm check:fuel` (+ `:side-by-side`) |
| 4. Settings | Done | **LIVE** (PR #143, checks + fixes #148) | `pnpm check:settings` (+ `:side-by-side`) |
| 5. Maintenance | Done | **LIVE** (PR #144) | `pnpm check:maintenance` (+ `:side-by-side`) |
| 6. Inventory | Done | **LIVE** (PR #146) | `pnpm check:inventory` (+ `:side-by-side`) |
| 7. Tolls (Tag Inventory + Toll health) | Done (phone 13/13, web 10/10) | **LIVE** (PR #149, 18 Dec): moved under Fleet Operations → Toll Management (#147); Tag Inventory has its own address `/toll-management/tag-inventory` | `pnpm check:tolls` 38 pass + 2 skipped by size; `:side-by-side` 11 screens |
| 8. Money | Done (phone 29/29, web 29/29) | **LIVE** (PR #150, 18 Dec, merge d6c7d6534): Earnings, Earnings Policy, Wallet, Owed to drivers (own address `/owed-to-drivers`); code review 8 found, 8 fixed | `pnpm check:money` 101 pass + 3 skipped (21 of 22 scenarios; #21 needs something owed on the test copy, #22 is phone-only) · `:side-by-side` 60 pictures |
| 9. Business Finance (Overview, Statements, Expense Hub, Bank & Cards, InDrive Wallet, Ledgers) | **Drawn 19 Dec**: phone 91/91 (export in Downloads: `stitch_roam_fleet_business_finance djnskjfs7dfsjkdf9sdf`). No desktop drawings | **Built, reviewed, checks pass 19 Dec**: scenarios 86 of 100 pass, 14 skipped (phone-only checks on desktop, or the test company has no data/rights for that pop-up); side-by-side 91 phone screens | — |
| 10. Week Reconciliation | **Drawn 19 Dec**: phone 84/84, web 84/84 (exports in Downloads: `stitch_roam_fleet_week_reconciliation F8F8F8F8F`, `stitch_roam_fleet_week_reconciliation`) | **Built, reviewed, checks pass 19 Dec**: scenarios 48 of 48 (+2 phone-only skipped on desktop); side-by-side 29 screens × 2 | — |
| 11. Driver Settlements | **Drawn 18 Dec**: phone 34/34, web 32/32 (exports in Downloads: `stitch_roam_fleet_driver_settlements settle PART 1 PHONE`, `… PART 2333`) | **Built, reviewed, checks pass 19 Dec**: scenarios 33 of 36 pass, 3 can't run on the test copy; side-by-side 21 screens × 2 | — |
| 12–15 (Analytics → Data Center) | Not made yet (prompts in `C:/Roam/fleet-screens-to-make` 19–26) | Not started | — |

**Next chat starts here (19 Dec):**
- **Business Finance (Section 9) phone is built** on this branch (commit "Business Finance: phone screens…" + fixes): all 6 pages get phone screens; desktop keeps its layout with the new colours. Each page now has a web address: /business-finance, /statements, /expense-hub, /bank-cards, /indrive-wallet, /ledgers, and the phone page strip. Money J$ with two decimals everywhere. Owner link: http://localhost:3003/business-finance. Next: owner tries it, then "put it live" — FIRST run migration `20261219095538_driver_work_review_claim` on live (held work decided twice fix, on this branch too) with its logbook line.
- BF checks: `pnpm check:bf`, `pnpm check:bf:side-by-side` → `playwright-report/bf-side-by-side/index.html`. Files: `e2e/fleet-bf-scenarios.spec.ts`, `e2e/fleet-bf-side-by-side.spec.ts`, `e2e/fleetBfCheckHelpers.ts`, `playwright.fleet-bf-check.config.ts`. Look kit `business-finance/bfLook.tsx` (+ per page: `statements/stLook.tsx`, `simple/hub/hubLook.tsx`, `bank-cards/bcLook.tsx`, `fleet-financials/indrive-wallet/walletUi.tsx`, `finance/ledgerPhone.tsx`).
- BF left for later (small): tablets 768–1023 get the phone layout but desktop-style pop-ups on Bank & Cards and the trip form; Bank & Cards phone Filters has no Month/Quarter/Year; Fuel expenses has no filter button (Stitch shows one, the view has no filters).
- **Week Reconciliation (Section 10) is LIVE** (PR #152).
- **Driver Settlements (Section 11) is LIVE** (PR #151).
- **Week Reconciliation (Section 10) is built** on this branch: week list, week page (step rail, phone step picker, Sources / Service line split cards, banners) and all 8 steps with their pop-ups, desktop + phone. Look kit `recon/reconLook.tsx`; Tolls pop-up frame `tolls-v2/TollV2Popup.tsx`; Fuel pop-up look `fuel/reconciliation/fuelDeskLook.css`. Owner link: http://localhost:3003/week-reconciliation. Next: owner tries the link, then "put it live"; then Section 9 Business Finance phone (13).
- Checks: `pnpm check:weekrecon` 48 of 48, `pnpm check:weekrecon:side-by-side` 58 of 58 → `playwright-report/weekrecon-side-by-side/index.html`. Files: `e2e/fleet-weekrecon-scenarios.spec.ts`, `e2e/fleet-weekrecon-side-by-side.spec.ts`, `e2e/fleetWeekReconCheckHelpers.ts`, `playwright.fleet-weekrecon-check.config.ts`.
- **Test-copy gap:** its week calculator does not run by itself (list showed "Updating 540 changes…", no weeks). Run it from a scratch copy with Deno (never in the repo): copy deno.json, deno.lock, supabase/functions, packages/*/src and scripts/recon-worker-local.ts, then run `scripts/recon-worker-local.ts` with the local SUPABASE_URL + service key from `scripts/lib/testcopyLocal.mjs` localStatus() until "processed" is under 400. Also the test company has only one open week (1 of 5 files) and its closed weeks were closed in Driver Settlements, so steps 2–7 only show their locked panels there; their filled-in look is checked by unit tests, not in a browser.
- Step 7 Settlement preview: Pay / Collect / Write off only link to Driver Settlements (owner decision 18 Dec).
- Not matched (no data for it): Step 2 row date/plaza/plate; Step 6 seal time; closed-week "Raised …" history; Step 7 "Review on Close week" box; Fuel summary Checked/Flagged totals. Three fuel pop-ups in `components/fuel/` (mileage adjustment, driver dispute, edit known fill) keep the old look.
- Old, not caused by this (also on main): `tsc` errors at ReconRunPage FuelManagement props (`onUploadCardStatement`), FuelManagement.tsx `recoverIfAlreadyLocked`, DriverSettlementsPage.tsx ~914.

**Earlier (18 Dec, late):**

- **Driver Settlements (Section 11) is built** on this branch (desktop + phone, every pop-up). Code review done and its 4 fixes made. Unit tests 1,788 pass. Owner link: http://localhost:3003/driver-settlements (3002 was taken by the Driver redesign session).
- **Free checks run 19 Dec on the test copy:** `pnpm check:settlements` 33 passed, 3 skipped (desktop Pay: every week the fleet owes is closed in the fake data; desktop Undo and phone ⋯ / search are phone-only or data-only). `pnpm check:settlements:side-by-side` 42 of 42 (21 screens × phone/desktop) → `playwright-report/settlements-side-by-side/index.html`. Fixes from the checks: 44px tick boxes, pop-up ✕ and View week; period list scrolls inside the screen; phone All open row; tabs in one white bar; Log cash outlined; Collect label fits on phones. Next: owner tries the link, then "put it live".
- Checks: `e2e/fleet-settlements-scenarios.spec.ts` (18 scenarios × phone/desktop, open-and-cancel only), `e2e/fleet-settlements-side-by-side.spec.ts` (21 screens), helpers `e2e/fleetSettlementsCheckHelpers.ts`, config `playwright.fleet-settlements-check.config.ts`.
- What changed: Close Week tab → "Close a week" button (opens Week Reconciliation); phone ⋯ sheet, search + Settlement week sheet, sliding money cards, Select bar; tab/lane/list kept in the web address; every amount J$; 42 broken characters fixed; Pay / Log cash / Write off open full screen on phones (also on driver page, Dashboard, Week Reconciliation). Look kit: `settlements/settlementsLook.tsx`, clean-up kit `settlements/past-weeks/cleanupLook.tsx`.
- Left for later (old, not caused by this): on desktop a driver deep link filters the lists with no box to clear it; `tsc` type mismatch at DriverSettlementsPage.tsx ~914 (also on main).
- Money is LIVE (PR #150). Business Finance prompts are in `C:/Roam/fleet-screens-to-make` (13, 15/16, 17/18). Next after 11: Section 10 Week Reconciliation (15/16), then 9 Business Finance phone (13).
- How the prompt files were made: `C:/Roam/fleet-screens-to-make/_tools/make-bf-prompts.mjs` picked blocks from the full prompts in `docs/stitch/fleet-{business-finance-phone,week-recon-phone,week-recon-web,settlements-phone,settlements-web}-prompt.txt`. Each new file's FOR CLAUDE section maps every new SCREEN number to its old number and lists what was left out on purpose.

## How each section is done (since Inventory)

1. Read the code, then build each Stitch screen (phone parts on phone; desktop keeps its own layout). Shared look pieces: `components/settings/settingsLook.tsx` (btn, SCard, Chip, IconCircle, Panel), `components/drivers/look/PhoneActionSheet.tsx` (phone ⋯ sheet), `components/toll-tags/tollLook.tsx` (TollPopup = phone sheet / desktop pop-up, StatCard, PlateBox, MaskedTag).
2. Every page needs a real address in `navigation/pageRegistry.ts` (reload must stay on the page).
3. Write free Playwright checks: `playwright.fleet-<x>-check.config.ts`, `e2e/fleet-<x>-scenarios.spec.ts` (phone 393 + desktop 1440, `expectGoodLook` from `e2e/fleetMaintenanceCheckHelpers.ts`), `e2e/fleet-<x>-side-by-side.spec.ts` (`registerSideBySide` from `e2e/fleetSideBySidePage.ts`; page at `playwright-report/<x>-side-by-side/index.html`), and `check:<x>` / `check:<x>:side-by-side` scripts in `package.json`. Run with `FLEET_URL=http://localhost:3004`. Ask first whether another session is using Playwright.
4. If the test copy lacks data, the checks make their own through the app and clean up after (never change the shared seed without saying so).
5. Commit, rebuild 3002, `/code-review` high, fix, then the owner says "put it live" → PR, wait for checks, merge, `git -C C:/Roam/Goride pull --ff-only`.

### Maintenance build (17 Dec)

- Done: hub + By vehicle + Due items, Service ledger + Service details, Work orders (list, new, one work order, approve prices, final bill, money sent), Find parts, Warranty / Warranty claim / Pick a part / Plan job pop-ups, Not done yet, Requests, Papers, Schedule. Money reads J$x.00 everywhere.
- Fixed on the way: Money sent stayed greyed out with no bank account (now defaults to Cash); Find parts car cards showed only "C" (server sends one label, now split into make/model/year); Not done yet was a blank page when its counts can't load (now a message + Try again); Schedule said "No cars yet" while cars were still loading; Schedule work orders now send the job code; Requests "View photo" opens inside the app, not a browser tab.
- Screen check (test copy, 393 / 820 / 1440): 8 tabs × 3 sizes = 24 pass (no sideways scroll, no buttons under 44px, no black buttons, no capitals, no monospace); 27 click-through scenarios pass (new work order sent, approve prices, final bill, money sent, cancel sheet, Find parts car pages, warranty saved, claim saved, Log service cancel, reopen on the same tab).
- Can't run on the test copy (seed gaps): Find parts answer, search, Brakes, Every car sheet, Ask Roam (no parts on file); Pick a part + Plan job (no part jobs, only Shop fees); Requests with rows + Decline (no driver requests); Papers rows + Check one paper (no driver papers); Not done yet list + Done / Edit quote (counts call returns 404 on the test copy); Schedule tick an overdue job (nothing overdue); sign out and back in.

Fuel leftovers, not blocking: Review Queue with items not seen yet (only Driver-app claims wait there); web Screen 79 missing; Gap Timeline, km fix and dispute pop-ups belong to Week Reconciliation; test-copy fills show "Cash" / "Unknown Station" (seed gap).

### Maintenance phone Stitch screens (17 Dec)

- Export: `C:\Users\deeki\Downloads\stitch_roam_fleet_mobile_maintenance\stitch_roam_fleet_mobile_maintenance` (71 screen folders + `roam_fleet_mobile` = design system). Prompt `C:/Roam/fleet-screens-to-make/05-maintenance-phone.txt`: Screens 1–2 in PASTE 1, then 69 numbered 11–126 with gaps.
- **All 71 there. Check (17 Dec, every screen looked at): no people, no car photos, no logos, no images at all. Nothing needs redrawing; fix these in code when building:**
  - Plain `$` → J$: Service changed, Warranty, Warranty claim, Ask for a new quote, Ask for another page.
  - Chip colours: Due soon / waiting / We're looking = amber; OK / Verified / Done / Same / Added = emerald; Not done yet "Done" buttons emerald. Week-checks icon = clipboard (bell drawn on most screens); badge colours one style.
  - Cut-off text, build without clipping: car name (Log odometer), part name (Plan for later), search placeholder (Service ledger), invoice title (Check final bill), driver names (Requests, Which car is this for ×3), "Final bill in" chip + "Ask for another page" button wrapping (Still reading).
  - Service details sheet: footer hides Total, notes, Open invoice, "Add a job to this inspection" → body scrolls, footer stays.
  - Counts must agree: Home "6 open" vs 8 work orders drawn; Car home Brakes "6 parts" vs 8 listed; Fill in history "1 of 6 unknown" while all dated. The app shows real counts.
  - States must match: Filter sheet ticks "All" while page shows a filter on; car ⋯ sheet offers "Clear do not drive" on 5179KZ (only 6218FY has the hold) → show only on held cars; Why this schedule title vs Source line → one source; Total doesn't add up still shows "Ready to log" → hide when there is an error; Handbrake cables "Unverified" → "Not on file yet — ask Roam".
  - Pages behind sheets drawn wrong (UK plates, Ford Transit, "Fleet health 92%", desktop tab strip, `#WO-409` codes, other shop names, 2025 dates): ignore, the real page is behind.
  - Words: work-order step "Sent to the driver" everywhere (Done/Cancelled say "Sent"); FRONT/REAR labels in normal case; no order codes shown.

### Maintenance web Stitch screens (17 Dec)

- Export in two parts: `C:\Users\deeki\Downloads\stitch_roam_fleet_maintenance_hub PART 1\stitch_roam_fleet_maintenance_hub` (45) and `...\stitch_roam_fleet_maintenance_hub part 2\stitch_roam_fleet_maintenance_hub` (21); `roam_fleet` in each = design system. Prompt `06-maintenance-web.txt`, Screens 1–172 with gaps.
- **All 66 there. Check (17 Dec, every screen looked at): no people, car photos, logos or images. Nothing needs redrawing; fix in code:**
  - Top bar: keep the app's real desktop top bar (drawings cut the menu at Analytics, vary bells/logo; 135–172 add a fake page footer → drop it). Tabs keep one fixed order (drawings move the selected tab first/last). Hub number cards keep icon, coloured top edge and helper line everywhere (as Screen 1).
  - Chip colours as phone: amber = Due soon / Prices in / Found by the mechanic / Final bill in / At the shop / We're looking / High / Check before buying; emerald = OK / Done / Verified / Added / Read / Matched.
  - Full width: no empty right strip (65, 68, 69, 71, 72, 88). Dimmed layer covers the whole page, dialogs centred (26, 72, 156–158).
  - Long content scrolls, footer stays visible: By vehicle table Actions column (View due items, Log service, ⋮, Log odometer) + "Next due" no 5-line wrap (1); Due items drawer incl. OK section, source lines on every card (13); Set custom schedule button inside the dialog (25); Service details dialog with margin (31); New work order panel note + Shop field (56/57); Every car this part fits last row (112); Check one paper steps keep Cancel/Back/Continue footer, same-bill question, helper note, disabled Save + its reason (159–162); Reject papers box shows (163, use phone 120 / web 153).
  - Same fixes as phone: Why this schedule one source (24); Fill in history count (28); Brakes "6 parts" vs 8 (88); Total doesn't add up hides "Ready to log" (161). Real counts and invoice lines from the data (70 drew different lines than 68/69/71).
  - Words/buttons: "Work orders" back and "Not right? Type it in instead" are buttons, not links (65, 159); normal-case labels ("Part number"); no part codes in subtitles (112); no wrapping on "Since Mon 9 Nov · 8:15 AM" (45) or "km" (24).
  - Pages behind dialogs are made up (wrong cars/drivers, plain `$`, "JMD"): ignore, the real page is behind.

### Fuel phone Stitch screens (16 Dec)

- Project **"Roam Fleet Fuel Management"**, ID `13830003995806657369`, in the **stitch-deeki** account (App, Balanced). Design system `assets/b68d4b8acbf140759c5aed38a9d1ea3e`.
- **All 63 done.** Export: `C:\Users\deeki\Downloads\stitch_roam_fleet_fuel_management\stitch_roam_fleet_fuel_management` (one folder per screen: `screen.png` + `code.html`).
- The file has **63 screens numbered 1 to 111 with gaps** (trimmed numbers kept). The README's "111" is the highest number, not the count. Screen 2 has no `----- SCREEN 2 -----` divider; it sits under Screen 1 in the first paste.
- **Check (16 Dec): no people, no drawn logos. Nothing needs redrawing; fix these in code when building:**
  - Plain `$` → J$: "Why are you making this change?" sheet ($250.00), Assign driver sheet ($4,280.50), policy create/edit examples ("on 1,000 … fixed 300").
  - Review Queue empty: don't use its receipt picture (US-style: $68.75, Visa, "Metro City", 2023); its tab badge says 4 while counts are 0 → badge must match.
  - Edit driver claim: odometer photo is a phone screenshot → the app shows the real photo anyway.
  - Cut-off text, build without clipping: Spend J$ figure + search placeholder (Transactions, Full tanks, offline), week labels (Full tanks, card details), Awaiting statement tab, date pill (Stop to stop), Gap Timeline title, JAA provider name (add/edit card), Add fuel choice descriptions, AI Verify button (driver claim single/edit).
  - Fill Flags Select mode: count says 2, buttons say (3), action bar covers the last card → one count, list padded above the bar.
  - Offline Transaction Logs: no offline message drawn and "Add fuel" twice → use the app-wide offline banner, one Add fuel.
  - Pump map: street labels overlap the pin; the app draws the real map.
  - Check the receipt details: drawn as a sheet, prompt says full-screen step → build as full-screen step.
  - One set of words: version categories ("Uber trips / Driving to pickups" vs "Ride Share / Company Ops"), one date style, "Clear search" as a button.
  - Station names (Rubis, TotalEnergies, Texaco, Shell…), Uber and JAA appear as plain text only: fine, real data.
### Fuel web Stitch screens (16 Dec)

- Export: `C:\Users\deeki\Downloads\stitch_roam_fleet_fuel_managementsfsfsd64545645\stitch_roam_fleet_fuel_management`. 54 of 55: **Screen 79 missing** (see above).
- **Check (16 Dec): no people, logos, side menu or bottom bar; all match their names. Nothing needs redrawing; fix in code:**
  - Plain `$` → J$ in pages behind pop-ups: Assign driver ($14,820, $3.48), Delete standard split blocked ($320.00, $45.00/wk). "Why are you making this change?" shows US toll tags ("E-ZPass & SunPass"): ignore, the real page is behind it.
  - Cut-off/squeezed: Odometer column + litres "L" wrapping (Transactions, offline), km and km/L stacked (Full tanks), "92.4 L" wrap (Fuel Cards), Station column (card details Transactions), last column (Stop to stop), "no drivers match" message under the footer (version schedule).
  - Long dialogs (Known fill single, Edit known fill, Driver claim single, Edit driver claim): body scrolls, Save/Cancel footer stays visible.
  - Review Queue page + its 4 dialogs leave an empty strip on the right → full width. Its top bar has 3 extra items: keep the app's real top bar (desktop navbar untouched).
  - Flag legend Price outliers: add a close X.
  - Pump map: road labels covered; the app draws the real map.
  - Drawing data mistakes (not rules): Stop to stop mixes two cars' rows; Fuel Cards Sept End J$22,000.00 vs J$21,999.80. The app shows real numbers.
  - Words: one set of driving kinds (Rules says "Uber trips / Driving to pickups"; Schedule + version pop-ups say "Ride Share / Company Ops / Repositioning") → use what the code saves. Configuration tabs: Rules, Schedule, Tolls (not "Audit Log").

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
- Per file: Fuel 63 phone / 55 web · Settings 16 / 13 · Maintenance 71 / 66 · Inventory 44 / 38 · Tolls 11 / 9 · Money 30 / 30 · Business Finance 91 phone / none on web · Week Reconciliation 84 / 84 · Driver Settlements 34 / 32 · Analytics 14 / 13 · Reports 21 / 20 · User Management 13 / 12 · Data Center 50 / 50.
- **Stitch accounts:** `stitch-deeki`, `stitch-livewareint`, `stitch-promocomcast`; about 30–50 screens a day each. A project belongs to one account. Make 2 screens first, then 3 at a time, and count every screen against the prompt.
- Add an account: `& "$env:USERPROFILE\.local\bin\claude.exe" mcp add stitch-<name> --scope user -e STITCH_API_KEY=<key> -- cmd /c npx -y @_davideast/stitch-mcp proxy` (shows up in new sessions only).

## Notes per section (read before building it)

- **3 Fuel:** 5 pages (Review Queue, Fuel Cards, Transaction Logs, Fuel Integrity, Configuration); pill strip on phone. Dispute/km-fix pop-ups belong to Week Reconciliation. Open: the Fuel Cards page crashed on the test copy on a fake card with a missing field — check data vs page first.
- **4 Settings:** keep only General, Integrations, Help & Training. System Hardening (incl. "Remove all test data") is deleted; the locked-records list moves to Fleet Admin → Health (Roam staff only).
  - LIVE 17 Dec (PR #143). Open tab is in the address (`/settings?tab=general|integrations|help|preferences`); old `?tab=hardening/maintenance` links open General. Phone: list of 3 → full-screen tab with back arrow; Preferences is its own step with a sticky Save bar.
  - Server: `GET /sync/audit-trail` now needs Roam staff (it listed every company's locks with emails to any signed-in user). Deployed with PR #143.
  - Help: "Getting started guide" and "Knowledge base" were dead links; now they show "Coming soon". Contact support emails support.
  - Shared Delete-account pop-up has a Fleet look (`look="roam-fleet"`); Driver and Plug are unchanged.
  - Not checked on the test copy: Uber "connected" state (no Uber link there), Health locked records (needs a staff login; no app writes locks today). Live check: the route answers 401 without a sign-in, update banner (needs a new version), the final Delete press.
  - Left as is: on phone, turning Dark mode on and going back without Save undoes it (same as before on desktop).
- **5 Maintenance:** reuses the Vehicles Log service screens. Service ledger = History only. Keep the old "Earlier work orders" board as it is.
- **6 Inventory:** needs the `fleet_inventory_phase2_stock` switch (lower priority). Bugs: Retire with no confirm, Snooze gets no alert, Receive preview always "Phone Holder Mount", phone Lifecycle opens the wrong page, "Load starter list" opens empty, typewriter font.
- **7 Tolls:** tags show last 4 digits. Bugs: no web address, a tag can be retired while in a car, bulk import closes after 1.5 s with no result, no message when cars fail to load.
- **8 Money:** Tolls page only with Week Reconciliation on. Bugs: Owed to drivers has no web address and mixed permissions, errors show J$0.00/empty, browser pop-up on remove card/bank, mixed JMD/$/J$, wizard errors only as toasts.
- **Owner decision 18 Dec (Business Finance group):** Overview, Statements, Expense Hub, Bank & Cards, InDrive Wallet, Ledgers → keep desktop layout, restyle to the new colours only (no desktop Stitch drawings), plus NEW phone screens from Stitch. Week Reconciliation + Driver Settlements → full revamp (desktop + phone), designed together so close-week/restatements live in one place. Courier Settlements (delivery) → not touched.
- **Business Finance prompts (18 Dec):** one job, one place. A week is closed ONLY in Week Reconciliation; Driver Settlements loses its Close Week tab (recon_v2 is ON) and gets a "Close a week" header button that opens Week Reconciliation. Pay driver / Collect cash / Write off cash live ONLY in Driver Settlements; the Week Reconciliation Settlement preview links there. Phone pages get one sliding strip of the 8 Business Finance pages (no Courier Settlements). InDrive Wallet + Ledgers phone screens are in the BF phone file; their desktop keeps its layout.
- **9 Business Finance:** 4 pages without web addresses, inline errors, unsaved-changes guards, permission check on Mark repaid, keyboard rows, plain errors.
- **10 Week Reconciliation:** toll statements say Skip, never "No activity". Old Fuel/Tolls tabs and the classic toll desk are not drawn (toll desk stays in code). 32 fixes in the web file's FOR CLAUDE. The new 15/16 files have no delivery screens and no skips (the "Rideshare / Delivery" switch and Assign service lines step stay, as in the app).
- **11 Driver Settlements, InDrive Wallet, Ledgers:** no Close Week screens drawn (recon_v2 ON); Restatements stays here. Disputes tab needs `toll_disputes`. Bugs: no web addresses, raw server errors, browser pop-ups, Pay can run twice.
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
- Pages with no web address (refresh goes to the Dashboard): Tag Inventory, Owed to drivers — fix in their sections (Business Finance pages, InDrive Wallet and Ledgers got theirs 19 Dec).
- The "best on desktop" banner must stay hidden under 1024px.
- Phone store builds: Play build 1.0.6 (7) has sections 1–3 only. Settings reaches phones in the next Play / iPhone build.
- `C:/Roam/goride-ios-store` (branch `ios-store`) has a fleet-core sign-in fix that is **not deployed and not on main**; any later merge to main does not include it until that branch goes live.

## Fuel screen check (16 Dec, test copy, testfleet-owner)

16 of 17 checks pass after fixes (880a49f60): 5 pages desktop 1440, 5 pages phone 393, nothing past the phone edge, Add fuel choice (phone sheet + desktop), Known fill full-screen, Add Card full-screen, New Policy full-screen with stacked percent rows. New Policy at desktop size not confirmed (screenshot caught mid-open).
Fixed in the check: phone Add fuel button was off-screen; week picker arrows cut off; tab strips cut on the left; 16px pop-up close → 44px; policy percent boxes too narrow; "$" → J$; titles "Fuel Cards" / "Configuration" as in Stitch.
Could not run: anything that needs fuel rows. The test company has no fills, cards or flags this week, so the waiting card, phone row cards, ⋯ menus, Fix numbers, Fill details, pump map and Integrity flag sheets were not seen. Next: add a few fills + 1 card + 1 flag to the test-copy seed, then check those.

### Fuel check with fake data (16 Dec, later)
Seed now adds 3 fuel cards (2 on cars, 1 lost) and flags car 3's latest fill ("More litres than the tank holds"); both loaded into the running test copy without a reset.
Checked and passing: Fuel Cards phone cards + ⋯ sheet + card details sheet, Fuel Cards desktop table, Transaction Logs phone fill cards + ⋯ sheet + Fill details, Transaction Logs desktop rows, Fuel Integrity phone flag list + flag sheet, Driver claim form on phone.
Fixed: Driver claim form was 3 squeezed columns on phone → one column, title above tabs; "$" → J$ in claim labels, card details sheet and flag help.
Not runnable here: Review Queue items (only Driver-app claims wait there; an owner claim is Save & Approve). Seed gap: seeded fills show "Cash" and "Unknown Station" though the seed means gas card + a station name.
