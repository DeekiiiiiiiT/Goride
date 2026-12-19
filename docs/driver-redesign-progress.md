# Roam Driver redesign — step 1 progress and build map (COCKPIT revision)

## Where we stopped (19 Dec 2026) — read this first in a new chat

**19 Dec, latest — leftovers cleared.** Deleted 7 dead screens (RideDispatchPage/Home, RideOfferCard, ActiveRidePanel, PinEntryModal, PermissionOnboardingSheet, PendingCatalogRequestsDrawer) and the never-opened "passenger-rides" page. Old typed-fuel screens and their save code removed from DriverExpenses (3,318 → 1,650 lines) plus PaymentMethodSelector, GasCardSummary, PumpNumbersConfirm, OdometerScanner, useFuelPhotoFirstEnabled; a receipt read as "fuel" no longer switches Maintenance/Other to Fuel. DelegatedRidersPanel and toasts (sonner) now Cockpit. Checks: Expenses 37 of 39 (2 independent-driver checks cannot start: independent drivers have no Expenses menu, same as live), Home 25 of 26 (1 stale check expecting the old chooser), toasts 2 of 2 (dark + light), owner l2/p1 expense checks 4 of 4. Not checked: the riders panel (needs a delegated ride). Nothing committed. Next: owner decides on committing.

**19 Dec, latest — whole-app review (/code-review high) done.** 2 real problems, both fixed: the leftover-fuel note on settlement weeks printed "J12.50" (now J$12.50), and Trips date presets froze at first open so a trip after midnight was hidden (presets now worked out each time). Trips rechecked 42 of 42. Nothing committed. Next: the open leftovers (orphan files, DelegatedRidersPanel slate, white toasts, old typed-fuel views), then the owner decides on committing.

**19 Dec, latest — section 09 Settings and account built and checked (rows 80–82). All 9 sections built.** Settings, Navigation sheet, Delete your account (Driver look added to the shared dialog; Fleet/Plug unchanged). 15 of 15 scenarios (faked), owner p1-6 checks 2 of 2. Nothing committed. Next: whole-app review (/code-review), the open leftovers (orphan files, DelegatedRidersPanel slate, white toasts, old typed-fuel views), then the owner decides on committing.

**19 Dec, later — section 08 Tolls to dispute built and checked (rows 76–79).** List with gauge, one toll with 3 steps, Did you send it? sheet, Sent view, Home card. 18 of 18 scenarios (faked), owner l3 toll checks 3 of 3, no e2e wording changes. Nothing committed. Next: section 09 Settings and account (rows 80–82), the last one.

**19 Dec, later — section 07 Profile, Fleet invites, Documents built and checked (rows 69–75).** Profile (name card, Roam Tag set/choose, Fleet + Account rows), Personal information sheet, Fleet invites + Leave fleet sheet (blockers, name confirm), Documents cards. 25 of 25 scenarios (faked or offline); owner e2e wording updated: "Save bank details", "1 waiting", "4.9 rating". Nothing committed. Next: section 08 Tolls to dispute (rows 76–79).

**19 Dec, later — section 06 Car kit built and checked (rows 52–68).** My car kit, My reports, kit report / update / car problem sheets, Sent, Scan service papers + Who paid, My service papers + Service paper, work order (7 states), Check my kit, kit states — all Cockpit. Old car-kit.css colours now point at Cockpit colours; new shared parts in car-kit/KitSheetParts.tsx (ChoiceChips, ChoiceRows, PhotoRow). Test words updated: flows.ts (Add odometer photo (optional)), p1-5 (Cancel scan), l4 (kit loaded words). 34 of 34 scenarios pass (s06.cjs in the session scratchpad), l4 8 of 8. Nothing committed. **Next: section 07 Profile, Fleet invites, Documents (rows 69–75).**

**19 Dec, later — section 05 My Vehicle and hand-over built and checked (rows 48–51).** My Vehicle: title + Assigned chip, car panel (icon, or the fleet's picture), name + plate, Colour / Odometer tiles, My car kit row, Report a car problem. Hand-over is now full screen in Cockpit steps: Vehicle hand-over (photo box, Kilometres From photo (i)), Check the reading, Enter the odometer, Odometer photo (no signal / fleet reads it), Kit check, Saved on this phone. Checks: 21 of 21; 6 owner My Vehicle tests pass. Not committed. **section 06 done next.**

**19 Dec — section 04 Expenses built and checked (rows 34–47).** Menu → Expenses opens the week list at once (Log/View chooser gone): week gauge (J$ total + logs), Fuel / Tolls / Maintenance / Other tiles (tap = filter), All/Fuel/Tolls/Maintenance/Other chips, one list card (first 5 rows, Show all), fuel rows with mint bar + read chip + paid-with chip, toll rows with Logged / Sent / Fleet will check, "fills on this phone" card and held rows, primary Log expense. Log expense picker (4 rows). Fuel photos-first flow restyled (Odometer → How did you pay? → Gas Card fill / Pump or receipt, Finish your fill resume, Where did you fuel? as a bottom sheet). Needs-a-look sheet (reason behind (i)). Toll scan + review, Receipt details (Maintenance / Other) with long-date and time rows. New parts: `fleet/expenses/ExpenseListParts.tsx`, `fleet/expenses/ExpenseStepParts.tsx`. Checks: 39 of 39 scenarios; 4 owner Expenses tests pass on this copy. Self-review: 2 fixes (stale camera resume, saved-copy date). Not committed. Section 05 next (done 19 Dec, above).

**18 Dec, later — section 01 built.** Part 2 export checked: 72 of 72, no redraw (fix-in-code list in `docs/driver-redesign-build-checklist.md`, the status list for all 82 screens). Section 01 done: Cockpit styles (`apps/driver/src/styles/cockpit.css`, classes in `@layer components`), shared parts `components/cockpit/` (ArcGauge, InfoTip, CockpitState = loading/empty/couldn't load/no match, money.ts = always J$), new frame in `DriverShell.tsx` (glass top rail, floating bottom bar, Menu with Escape/focus return, no bell/avatar), Home rebuilt (gauges, cockpit ignition rail, read-outs, car panel = saved copy only via new `useSavedBlock` option `liveRead`, Start Trip + (i), unavailable bar), location sheet, announcement light rail. Rail no longer locks when location isn't allowed yet: sliding opens the location sheet then asks the phone (old Home was a dead end). Gauge scales: earnings full at J$10,000 today / J$60,000 week; online time = this session, full at 12 h. Checks: 26 of 26 scenarios pass on the test copy (fleet driver + independent driver for the rail); /code-review: 6 fixed, 1 not needed. Light-mode wifi/saved-items icon is faint (offline component, restyle with section 07/09). Copy runs at http://127.0.0.1:3002. Not committed.

**18 Dec, latest — section 03 Earnings and Fleet Settlement built and checked (rows 29–33).** Earnings: big gauge (all-time Roam trip earnings / Total earnings + trip count), wallet split bar Roam cash / Digital / Debt (only with `VITE_CASH_SETTLEMENT=1`, off in the test copy and by default), Cash in hand + Card trips tiles ((i) on Cash in hand for independent drivers only), Activity card with This week and a Fleet Settlement row (fleet drivers). Page Refresh button reads earnings, wallets and trips; the top-bar Refresh is gone. Fleet Settlement: Cash settlement / Weekly earnings tabs (arrow keys work), newest week as a gauge card ("To hand back" / "Owed to you" / "Cleared", % cleared), other weeks as compact cards, "Older open periods (n)" opens on tap, Settlement breakdown and Week breakdown bottom sheets (every old row kept; Misc is now "Other", Toll is "Tolls"). All money J$ (`cockpit/money.ts`), weeks written "Mon 14 – Sun 20 Dec 2026" (`cockpit/weekRange.ts`). Checks: 27 of 27 scenarios + 13 of 13 saved-copy tests pass. Self-review: 1 fix (arrow keys on the tabs). Not committed. Section 04 is next (done 19 Dec, above).

**18 Dec, later still — section 02 Trips built and checked (rows 11–28).** Trips list (timeline cards, search, "Choose dates" sheet with quick chips + month dial, 20 per page, last 30 days by default), Trip details sheet (fare breakdown in J$, Get help button), the full passenger-ride flow (request HUD with countdown dial, En route, Arrived with 4-box PIN or slide to start, Drop-off, Message passenger sheet, Cancel ride sheet, Collect cash, Cash trip / Trip complete read-outs with "View in Roam trip earnings"), manual trip (Start Trip sheet, timer HUD with dial, J$ fare sheet, Cancel/Discard cards). Shared parts: `cockpit/CockpitSheet.tsx` (vaul sheet, focus moves in), `cockpit/CockpitConfirm.tsx`, `rides/RideHud.tsx`, `rides/TripCompleteParts.tsx`. Ride type names on driver screens are Standard / Comfort / XL (`rides/rideServiceName.ts`) — the shared list still says UberX for the passenger app (outside focus). Offer feed has no map or Cash/Card (server doesn't send them); Call shows only for book-for-someone rides (only phone we have). Removed: drop-off More menu, dead Safety/Call buttons, `CashCollectionCard.tsx`, `TripActionPortal.tsx`. Checks: 42 of 42 scenarios pass on the test copy (live-ride screens use a faked ride feed for the independent driver; the test copy has no dispatch). /code-review: 4 fixed, 1 left (shared PIN fallback words in `packages/hauler-dispatch`, haul app only). e2e wording updated in `e2e/driver-offline/` (flows.ts, p1-1-3, p1-7-week, l2-saved-lists). Copy runs at http://127.0.0.1:3002. Not committed. Still open: delete orphan files (RideDispatchPage, RideDispatchHome, RideOfferCard, ActiveRidePanel, PinEntryModal, PermissionOnboardingSheet, PendingCatalogRequestsDrawer — check usages first); DelegatedRidersPanel still slate colours; toasts are still the old white style (restyle with the frame later).

**In one line:** the Roam Driver full redesign (theme **Cockpit**) is designed on paper; the owner is drawing the Stitch screens now. No app code changed yet. Nothing committed, pushed or live.

**Order of the whole job (owner's choice, 18 Dec):** finish the redesign first, then the offline work and the redesign go live together. Offline work = branch `driver-offline` in `C:/Roam/goride-driver-offline` (all built, reviewed, 98+ Playwright checks pass, real-phone checklist 17 of 18; see that folder's `docs/driver-offline-plan.md` section 0). This branch `driver-redesign` starts from it.

**Owner's design rules (apply to every screen; also in ~/.dsh/skills/ui-designer/references/design-taste.md):**
1. Little text — no explaining sentences; a small (i) tooltip only if truly needed.
2. One concept per app — here **Cockpit**: the phone is a futuristic car dashboard (Home = glowing instrument cluster with arc gauges + "slide to go online" rail; Earnings = trip computer; Expenses = fuel/toll gauges; My Vehicle = status panel; Car kit = glovebox; service = maintenance log panel; Trips = route read-out, active ride = HUD; Profile/Settings = driver's seat settings). Emerald brand colours stay.
3. Futuristic, never average.
4. Seamless — remove duplicates and extra steps, add what's missing, never drop a behaviour.
5. Mobile-first: phone parts (sheets, one main button, cards), never a squeezed desktop.
Stitch is a starting point: tweak in code to these rules. Fleet drivers + rideshare only; independent-driver screens are out (owner: not now).

**Stitch screens (82 new; opening 33 + offline 34 already drawn and reused):**
| Part | Screens | Prompt | Export | Status |
|---|---|---|---|---|
| 1 | 1–10 (section 01 Home, frame, shared states) | `docs/stitch/driver-redesign-01-home-phone-prompt.txt` | `C:\Users\deeki\Downloads\stitch_roam_driver_cockpit part 1\stitch_roam_driver_cockpit` (10 screens + `roam_driver_cockpit` design system) | **Done, checked** |
| 2 | 11–82 (sections 02–09, one paste, same Stitch project) | `docs/stitch/driver-redesign-ALL-REMAINING-11-82-phone-prompt.txt` (screen list at the bottom maps 11–82 back to each section file) | owner is making it now (expect a "part 2" folder in Downloads) | **Being drawn** |

Part 1 check notes (fix in code, no redraw): Home earnings gauge arc cuts through the "Today's earnings" label; Menu still says "Manage expenses" → "Expenses" (Expenses is now one screen, no chooser). DSH-file slips to fix in code: Expenses filter needs "Maintenance" (has All/Fuel/Tolls/Other); delete-account pop-up has both "Go back" and "Keep my account" → keep one.

**Next steps:**
1. When part 2 arrives: count its screen folders against the list at the bottom of the ALL-REMAINING file (72 expected). Look at every screen: no people/faces/hands, no car photos, no other logos, Jamaica + J$ only, Cockpit look, little text. List missing screens and give the owner a prompt with only those.
2. Make the build checklist (every export folder → code file → status) before any code edit, per project rules.
3. Build section by section in this worktree (01 Home first), from each screen's code.html + screen.png; the "screen → code file" tables are in the FOR CLAUDE part of each section file and in the sections below. Fix the UX findings (`docs/driver-redesign-ux-findings.md`) touched by each section.
4. Per section: rebuild the test-copy Driver app, owner checks on a link, free Playwright checks + side-by-side with Stitch, scenario list run on the test copy (Driver 5182, testfleet-driver), `/code-review`.
5. When all sections are done: offline + redesign go live together (6 database files first, then server + Fleet, then a new Play Store build) — only on the owner's word.

**Files in this folder (uncommitted, docs only):** this file, `docs/driver-redesign-ux-findings.md`, `docs/stitch/driver-redesign-01…09-*-phone-prompt.txt`, `docs/stitch/driver-redesign-ALL-REMAINING-11-82-phone-prompt.txt`.


**Status:** Step 1 done (map + Cockpit prompts). Stitch screens being drawn. **No app code changed; nothing committed or pushed.**  
**Worktree:** `C:/Roam/goride-driver-redesign`, branch `driver-redesign`, branched from `driver-offline` at `c227f3eb7`.  
**Checked:** `http://127.0.0.1:5182` was up; signed in as `testfleet-driver@local.test` on the test copy, phone width **393 × 852**, dark and light. The test copy was not rebuilt, reset or restarted. Screenshots were kept outside the repo for the walk and are not deliverables.

This is the build-order map for the fleet-driver, rideshare-only phone redesign. The nine section prompts now use the owner's **COCKPIT** concept, short instrument-style copy and the streamlined screen sets below. The opening and offline sets remain already designed and are marked **Done — reuse**. Everything in the **Draw** rows has a screen block in a section prompt. **Out** rows are deliberately not drawn.

## Counts at a glance

| Design set | Blocks | Status | Where |
|---|---:|---|---|
| Opening | 33 | **Done — reuse** | [app-opening-driver-phone-prompt.txt](stitch/app-opening-driver-phone-prompt.txt) |
| Offline | 34 | **Done — reuse** | [driver-offline-driver-phone-prompt.txt](stitch/driver-offline-driver-phone-prompt.txt) and `docs/stitch/driver-offline-driver-phone/` |
| New redesign sections 01–09 | **82** | **To draw** | one prompt file per section below |
| **Total in-scope screen blocks** | **149** | 67 done + 82 to draw | — |

**Stitch time:** at the owner's working rate of **about 100–150 screens a day**, the **82 new blocks are about 0.5–0.8 of a Stitch day**; the whole in-scope set (149 blocks) is about **1.0–1.5 Stitch days**. This is well under the 400-screen stop point, so all nine prompt files are written.

> Counts are **screen blocks**, not unique URLs. The offline set deliberately includes alternative states of some main surfaces (Home, My Vehicle, Check my kit, manual trip), so they are reused rather than redrawn. The opening set includes 33 blocks because 30 dark plus 3 light copies are counted separately.

## Build order and prompt files

| Build order | Section | New blocks | Prompt file |
|---:|---|---:|---|
| 01 | Home, app frame and shared states | 10 | [driver-redesign-01-home-phone-prompt.txt](stitch/driver-redesign-01-home-phone-prompt.txt) |
| 02 | Trips, passenger rides and manual trips | 18 | [driver-redesign-02-trips-phone-prompt.txt](stitch/driver-redesign-02-trips-phone-prompt.txt) |
| 03 | Earnings and Fleet Settlement | 5 | [driver-redesign-03-earnings-phone-prompt.txt](stitch/driver-redesign-03-earnings-phone-prompt.txt) |
| 04 | Expenses: fuel, tolls and repair bills | 14 | [driver-redesign-04-expenses-phone-prompt.txt](stitch/driver-redesign-04-expenses-phone-prompt.txt) |
| 05 | My Vehicle and hand-over | 4 | [driver-redesign-05-vehicle-handover-phone-prompt.txt](stitch/driver-redesign-05-vehicle-handover-phone-prompt.txt) |
| 06 | Car kit, reports, service papers and work orders | 17 | [driver-redesign-06-car-kit-service-phone-prompt.txt](stitch/driver-redesign-06-car-kit-service-phone-prompt.txt) |
| 07 | Profile, Fleet invites and Documents | 7 | [driver-redesign-07-profile-invites-documents-phone-prompt.txt](stitch/driver-redesign-07-profile-invites-documents-phone-prompt.txt) |
| 08 | Tolls to dispute | 4 | [driver-redesign-08-tolls-dispute-phone-prompt.txt](stitch/driver-redesign-08-tolls-dispute-phone-prompt.txt) |
| 09 | Settings and account | 3 | [driver-redesign-09-settings-account-phone-prompt.txt](stitch/driver-redesign-09-settings-account-phone-prompt.txt) |
| | **Total to draw** | **82** | **9 prompt files** |

## COCKPIT revision — before → after

| File | Before | After | Cut / merged / added |
|---|---:|---:|---|
| 01 Home, app frame and shared states | 9 | **10** | Added Home announcement light rail (Screen 10); re-themed all; cut helper copy; added small (i) tooltips; opening/offline get code-only cockpit touches |
| 02 Trips, passenger rides and manual trips | 19 | **18** | Removed Ride actions sheet; on-trip Cancel now direct; Arrived gains Cancel; one shared Cancel-this-ride sheet; expired request has a short end state |
| 03 Earnings and Fleet Settlement | 5 | **5** | Kept both trip computers (cash owed vs net earnings); cut helper/subtitles; added settlement (i) tooltip; direct link from Earnings to cash settlement |
| 04 Expenses | 15 | **14** | Removed Manage expenses chooser; Log + View now one Expenses screen; All filter default; Maintenance/Other visible; category saved across camera kill; one Re-scan |
| 05 My Vehicle and hand-over | 5 | **4** | Merged separate reading screen into the odometer photo step (arc sweep + label, then Next); cut helper copy; direct report action on My Vehicle |
| 06 Glovebox, service light and maintenance log | 20 | **17** | Merged 4 result sheets into one shared Sent result (removed 3 blocks); added Open my settlement action; cut helper copy; kept kit and car-problem reports distinct |
| 07 Profile, Fleet invites and Documents | 7 | **7** | Cut helper/subtitles; moved explanations to (i) tooltips; Leave-fleet stays two clear states (blocked vs name confirmation) |
| 08 Tolls to dispute | 4 | **4** | Cut page/step/explanation paragraphs; moved deadline and sent wording to (i) tooltips; copy-ready state folded into step 1 |
| 09 Settings and account | 4 | **3** | Merged Delete-account info + confirm into one System reset confirm (removed 1 block); cut helper copy; added Navigation (i) tooltip |
| **Total new** | **88** | **82** | **67 already designed (33 opening + 34 offline); 149 in scope** |

The revision detail, including the exact code file touched by each Added / Removed / Merged item and every tooltip sentence, is in the `FOR CLAUDE` section of each prompt.

## How the map was made

- **Code first:** started at `apps/driver/src/App.tsx`, `components/layout/DriverShell.tsx`, `config/navigation.ts`, the menu, every sheet/dialog each page opens, then each feature's children. Paths below without a leading `apps/driver/src/` are relative to `apps/driver/src/`.
- **Live check:** walked the reachable fleet path in the test copy at 393 × 852 in dark and light: Home, Menu, My Vehicle, My car kit, Earnings, Trips, Profile, Personal information, Fleet invites, Documents, Tolls to dispute, Settings, Navigation, Manage expenses, both expense lists, Log expense, Fuel, Maintenance and Tolls forms. The dispatch-pilot request flow, hand-over, service papers and some reports are gated or depend on data the current account did not show; those were traced from code. Where the live walk and code differ, the map says so.
- **One frame:** every new file repeats the same app frame: 64px top bar with 48px Menu, centred "Roam Driver" wordmark, theme button and saved-items status; floating 72px bottom bar with Home / Earnings / Trips / Profile. Form steps use a Back button and no bottom bar; sheets rise from the bottom. That frame is defined in the intro of every prompt file.
- **One shared state set:** loading, empty, couldn't load and no match are drawn once in section 01. Offline/saved-copy/slow/storage-full states are already drawn in the offline file and are reused. Page-specific wording for each section is in that section's `FOR CLAUDE` notes, not as separate page redraws.
- **No people, no car photos, no other logos:** every picture or map spot is a plain light-grey rounded box with an outline icon. Sample data uses one driver/car across files: Andre Campbell, Island Movers, 2019 Toyota Roomy, Silver, 5179KZ, 200,412 km; today is Friday 18 December 2026; work week Mon 14–Sun 20 Dec 2026. Money is always J$.
- **No fuel or toll amount typing:** fuel litres, fuel amount, toll amount and odometer-from-pump are read-only "from the photo". The one manual hand-over correction (odometer only) is a photo-backup path, not a fuel/toll amount field.

## Already designed — reuse, do not redraw

**Opening — Done (33 blocks)** in [app-opening-driver-phone-prompt.txt](stitch/app-opening-driver-phone-prompt.txt): 1 phone launch, 2 loading, 3 welcome, 4 sign in, 5 wrong email/password, 6 signing in, 7 forgot password, 8 check your email, 9 set a new password checking link, 10 set a new password, 11 password updated, 12 link expired, 13 become a driver, 14 create account (email), 15 create account error, 16 check your email, 17 resend ready, 18 about you, 19 about you after Apple hides name, 20 date-of-birth picker, 21 your phone number, 22 country picker, 23 how do you drive, 24 join fleet invite code, 25 join fleet Fleet Tag, 26 request sent, 27 I run a fleet, 28 something went wrong with an active trip, 29 something went wrong without one, 30 no connection, 31–33 light-mode Welcome, Sign in and About you.

**Offline — Done (34 blocks)** in [driver-offline-driver-phone-prompt.txt](stitch/driver-offline-driver-phone-prompt.txt) and its export: 1 Home opened with no signal, 2 Home with signal and 2 waiting to send, 3 opening no saved copy, 4 sign in again to send, 5 Items on this phone, 6 Needs a look photo missing, 7 Needs a look changed item, 8 sign out with saved work, 9 delete account refused, 10 cash toll editable review offline, 11 toll saved on this phone, 12 fuel odometer photo saved offline, 13 cash pump photo offline, 14 Gas Card + Cash pump photo offline, 15 Vehicle Handover odometer photo offline, 16 Vehicle Handover kit step offline, 17 Vehicle Handover saved on this phone, 18 My Vehicle new hand-over row, 19 Check my kit question, 20 Check my kit tick missing items + note, 21 Check my kit saved, 22 Check my kit no kit list, 23 manual trip in progress GPS only, 24 manual trip old-trip warning, 25 manual trip fare saved on this phone, 26 My service papers waiting rows, 27 Earnings read-only saved copy, 28 Tolls to dispute read-only saved copy, 29 shared slow signal, 30 no saved copy, 31 saved copy too old, 32 group-3 button timed out, 33 waiting-photos storage full, 34 couldn't save on this phone.

> Reuse note for the builder: offline screens 15–17 say Step 1 of 5 / Step 4 of 5 for the hand-over, while the live form is three steps. Relabel those captions to the three-step flow in the new files; do not redraw them. Offline screens 15–18 already own the offline/queued/My Vehicle row variants.

---

## Section 01 — Home, app frame and shared states

**Screens to draw: 10. Prompt file:** [driver-redesign-01-home-phone-prompt.txt](stitch/driver-redesign-01-home-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Home — Today, ready for trips | `components/home/DriverMintHome.tsx`; `DriverHomeDashboard.tsx`; `rides/OnlineGaugeSlider.tsx`; `home/FleetStartTripLauncher.tsx` | Bottom nav → Home; Today selected | Draw |
| 2 | Home — Work week, ready for trips | `DriverHomeDashboard.tsx`; `home/DriverHomeEarningsHero.tsx` | Home → Work week | Draw |
| 3 | Home — Passenger trips not available yet | `DriverHomeDashboard.tsx` non-pilot branch; `DriverMintHome.tsx` | Home for a fleet driver without dispatch eligibility | Draw |
| 4 | Menu | `components/layout/DriverShell.tsx` drawer; `config/navigation.ts` | Top-bar Menu, any main page | Draw |
| 5 | Shared state — Loading | shared family; examples `DriverShell.tsx`, `DriverExpenses.tsx`, `IndependentTripsPage.tsx` | Any page/block while its first read is pending | Draw |
| 6 | Shared state — Empty | shared family; examples `DriverExpenses.tsx`, `IndependentTripsPage.tsx` | Any page with no records | Draw |
| 7 | Shared state — Couldn't load | shared family; examples `DriverExpenses.tsx`, `FleetSettlementPage.tsx` | Any failed first read | Draw |
| 8 | Shared state — No match | shared family; `IndependentTripsPage.tsx` filter empty | Search/filter with no results | Draw |
| 9 | Location access sheet — first time going online | `components/DriverBackgroundLocationDisclosure.tsx`; `contexts/RideDispatchContext.tsx`; `hooks/useRideDispatch.ts` | First slide-to-go-online without accepted disclosure | Draw |
| 10 | Home — announcement light rail | `components/layout/AnnouncementBanner.tsx`; `components/layout/DriverShell.tsx` top strip | Server announcement present above the app top bar; dismiss X when dismissible | Draw |

**Already done (reuse):** offline 1–2 (Home no signal / waiting items), 4 (sign in again to send), 29–34 (shared slow/no-copy/too-old/timeout/storage/couldn't-save); opening 1–33 (opening, loading, error boundary and all pre-Home screens).  
**Not a screen / removed:** top-bar bell (`Notifications coming soon` toast); there is no notification list in code, so no notification section or fake screen is drawn.

*Page-specific state words live in the section's FOR CLAUDE notes and the findings file. Screens 5–8 are not repeated in sections 02–09.*

## Section 02 — Trips, passenger rides and manual trips

**Screens to draw: 18. Prompt file:** [driver-redesign-02-trips-phone-prompt.txt](stitch/driver-redesign-02-trips-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Trip history | `components/independent/IndependentTripsPage.tsx`; `components/trips/TripHistoryCard.tsx` | Bottom nav → Trips | Draw |
| 2 | Date filter — choose dates | `IndependentTripsPage.tsx` Popover + Calendar | Trips → filter button | Draw |
| 3 | Trip details | `components/trips/TripDetailsSheet.tsx` | Tap a completed trip row | Draw |
| 4 | New ride request | `components/rides/DriverTripRequestOverlay.tsx`; `TripRequestOverlay.tsx` | Online as a dispatch-pilot fleet driver, no active ride | Draw |
| 5 | En route to pickup | `components/rides/DriverEnRouteOverlay.tsx`; `EnRoutePickupPanel.tsx` | Accept a ride request | Draw |
| 6 | Arrived at pickup | `components/rides/DriverArrivedPickupOverlay.tsx`; `ArrivedPickupPanel.tsx` | Arrived → I've arrived / auto-arrival | Draw |
| 7 | Enter rider's PIN | `components/rides/RiderPinEntry.tsx` | Arrived when the ride requires a PIN | Draw |
| 8 | Dropping off passenger | `components/rides/DriverOnTripOverlay.tsx`; `OnTripPanel.tsx` | Start the ride (swipe or verified PIN) | Draw |
| 9 | Message passenger | `components/rides/DriverRideChatWrap.tsx`; `packages/ride-chat/src/RideChatHost.tsx`, `RideChatSheet.tsx` | Message on en route / arrived / on trip | Draw |
| 10 | Cancel this ride? | `EnRoutePickupPanel.tsx` cancel modal; `RideCancelSheet.tsx`; Arrived pickup direct Cancel | Cancel ride while en route, arrived or on trip | Draw |
| 11 | Collect cash | `components/rides/DriverCashSettlementOverlay.tsx`; `CashSettlementScreen.tsx` | Collect payment on a cash trip, or tap a cash-pending trip | Draw |
| 12 | Cash trip complete | `components/rides/DriverCashTripCompleteView.tsx` | Confirm payment on Collect cash | Draw |
| 13 | Trip complete — card payment | `components/rides/DriverDigitalTripCompleteOverlay.tsx`; `DriverDigitalTripCompleteView.tsx` | Complete a non-cash trip | Draw |
| 14 | Start Trip — manual trip sheet | `components/home/FleetStartTripLauncher.tsx` | Home → Start Trip | Draw |
| 15 | Manual trip in progress | `components/trips/TripTimer.tsx`; `FleetStartTripLauncher.tsx` | Start Trip sheet → Start trip | Draw |
| 16 | Enter fare received | `components/trips/TripFareDialog.tsx` | Manual timer → Complete trip | Draw |
| 17 | Cancel current trip? | `components/trips/CancelTripDialog.tsx` | Manual timer → Cancel trip | Draw |
| 18 | Discard this trip? | `TripFareDialog.tsx` unsaved-close branch | Close the fare sheet after typing a fare | Draw |

**Already done (reuse):** offline 23–25 (manual trip in progress offline, old-trip warning, fare saved on this phone); online 28–29 (error boundary with/without active trip); offline 29–34 (slow/timeouts/no-copy).  
**Orphaned, not drawn:** `RideDispatchPage`, `RideDispatchHome`, `RideOfferCard`, `ActiveRidePanel`, `PinEntryModal`, `PermissionOnboardingSheet`, `PendingCatalogRequestsDrawer` — none is reachable in the current shell.  
**Revised:** the old Ride actions sheet was removed; Cancel lived in that one-item menu and is now a direct control on the HUD. Arrived gained the same Cancel path. One Cancel-this-ride sheet serves en route, arrived and on trip; no new screen block for those entry points.  
**Scope call:** manual Start Trip is included because it is on the fleet driver's Home and is already in the offline design; it is fleet-settlement-only and is labelled as a manual trip, not a passenger-ride request.

## Section 03 — Earnings and Fleet Settlement

**Screens to draw: 5. Prompt file:** [driver-redesign-03-earnings-phone-prompt.txt](stitch/driver-redesign-03-earnings-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Earnings — Roam trip earnings | `components/independent/IndependentEarningsPage.tsx`; `DriverShell.tsx` refresh event | Bottom nav → Earnings | Draw |
| 2 | Fleet Settlement — Cash settlement | `components/fleet/FleetSettlementPage.tsx`; `components/fleet/settlement/FleetCashSettlementTab.tsx` | Menu → Fleet Settlement | Draw |
| 3 | Settlement breakdown — cash week | `FleetCashSettlementTab.tsx` breakdown dialog | Cash settlement → Details | Draw |
| 4 | Fleet Settlement — Weekly earnings | `FleetSettlementPage.tsx`; `components/fleet/settlement/FleetEarningsSettlementTab.tsx` | Fleet Settlement → Weekly earnings | Draw |
| 5 | Earnings week breakdown | `FleetEarningsSettlementTab.tsx` detail dialog | Weekly earnings → Details | Draw |

**Already done (reuse):** offline 27 (Earnings read-only saved copy); offline 29–34 (saved-copy/no-copy/too-old/timeouts).  
**Not drawn:** no pay, return-cash or edit action exists; no table or desktop layout. Tax Center / Insurance are out (see Out of scope).

## Section 04 — Expenses: fuel, tolls and repair bills

**Screens to draw: 14. Prompt file:** [driver-redesign-04-expenses-phone-prompt.txt](stitch/driver-redesign-04-expenses-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Expenses — this week, all costs | `components/fleet/DriverExpenses.tsx` list/totals/filter; `DriverShell.tsx` menu entry | Menu → Manage expenses (single Expenses screen) | Draw |
| 2 | Expenses — Fuel filter | `DriverExpenses.tsx`; `components/fleet/fuel-photo/FuelListBits.tsx` | Expenses → Fuel filter | Draw |
| 3 | Expenses — Tolls filter | `DriverExpenses.tsx` toll rows | Expenses → Tolls filter | Draw |
| 4 | Fuel needs a look — retake pump photo | `components/fleet/fuel-photo/FuelNeedsLookSheet.tsx` | Tap a fuel row with chip Needs a look | Draw |
| 5 | Log expense — choose category | `DriverExpenses.tsx` category picker | Expenses → Log expense | Draw |
| 6 | Finish your fill | `components/fleet/fuel-photo/FuelPhotoFlow.tsx` resume branch | Expenses → Log expense → Fuel with a saved draft | Draw |
| 7 | Fuel — Odometer photo | `FuelPhotoFlow.tsx` odometer step | Log expense → Fuel | Draw |
| 8 | Fuel — How did you pay? | `FuelPhotoFlow.tsx` payment step | Odometer Next | Draw |
| 9 | Fuel — Gas Card | `FuelPhotoFlow.tsx` Gas Card step | Pay step → Gas Card → Next | Draw |
| 10 | Fuel — Pump or receipt photo | `FuelPhotoFlow.tsx` pump/receipt step | Pay step → Cash or Gas Card + Cash → Next | Draw |
| 11 | Where did you fuel? | `FuelPhotoFlow.tsx` station question | After saving a fill when GPS is outside a saved station | Draw |
| 12 | Toll — Scan receipt | `DriverExpenses.tsx` toll scan step | Log expense → Tolls | Draw |
| 13 | Toll — Review details | `DriverExpenses.tsx` toll review step | Toll scan → take receipt photo | Draw |
| 14 | Receipt details — Maintenance or Other | `DriverExpenses.tsx` entry-details step; `components/evidence/EvidenceRetentionNotice.tsx`; `components/fleet/expenses/ReceiptUploader.tsx` | Log expense → Maintenance or Other | Draw |

**Already done (reuse):** offline 10–14 (cash toll offline, toll saved on phone, fuel odometer/pump/split offline states); offline 5–7 (Items on this phone/Needs a look); offline 29–34 (slow/no signal/storage).  
**Revised:** the Manage expenses chooser screen was removed; the menu entry now lands on the single Expenses screen, which shows the list and has the "Log expense" primary. The old "View expenses" step is gone. Category is saved with a receipt draft so camera-kill resume cannot switch a repair receipt into Fuel.  
**Not drawn / dead:** legacy fuel states (`odometer_scan`, `fuel_gps_locking`, `fuel_station_claim`, `fuel_gps_retry`, `method_select`, `gas_card_details`, `split_details`, old `entry_details` branches), `FuelWalletView.tsx`, `TransactionLedgerView.tsx`, `SplitCashPortion.tsx`, and typed `PumpNumbersConfirm` / `FuelCashInputs` boxes. They are unreachable (photo-first is always on) or forbidden by the owner's photo-only rule; do not design alternate screens for them.

## Section 05 — My Vehicle and hand-over

**Screens to draw: 4. Prompt file:** [driver-redesign-05-vehicle-handover-phone-prompt.txt](stitch/driver-redesign-05-vehicle-handover-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | My Vehicle | `components/independent/MyVehicle.tsx`; `DriverShell.tsx` vehicle route/handover state | Menu → My Vehicle, or Profile → My Vehicle | Draw |
| 2 | Vehicle Handover — take the odometer photo | `components/fleet/WeeklyCheckInModal.tsx` CAPTURE | Start hand-over / Continue hand-over / forced when required | Draw |
| 3 | Vehicle Handover — check the reading | `WeeklyCheckInModal.tsx` CONFIRM_AI | Reading returned | Draw |
| 4 | Vehicle Handover — enter the odometer manually | `WeeklyCheckInModal.tsx` MANUAL_ENTRY | Check the reading → No, it's wrong | Draw |

**Already done (reuse):** offline 15–18 (odometer photo saved offline, kit step offline, saved on this phone, My Vehicle hand-over row). Their step captions are 5-step and need relabelling only to the three-step flow (no redraw). Check my kit is offline 19–22 and belongs to section 06.  
**State wording, not a redraw:** no-car is the shared Empty screen from section 01 with "No car on file yet" and "Your fleet hasn't assigned a car to you yet. Check back after they assign one."  
**Revised:** the separate "reading the odometer" screen was removed; the reading state now lives inside the odometer photo screen as an arc sweep plus label, then the primary becomes Next.  
**Not drawn:** the old test-only `Dk5KitStep` weekly-kit capture; it is DEV / E2E-only and is not the normal flow.

## Section 06 — Car kit, reports, service papers and work orders

**Screens to draw: 17. Prompt file:** [driver-redesign-06-car-kit-service-phone-prompt.txt](stitch/driver-redesign-06-car-kit-service-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | My car kit | `components/car-kit/CarKitPage.tsx`; `screens/Dk1MyCarKit.tsx`; `Dk1KitItemRows.tsx`; `service/CarServiceSection.tsx`; `KitCheckPanel.tsx` | My Vehicle → My car kit, or `/car-kit` | Draw |
| 2 | My reports | `components/car-kit/screens/Dk4MyReports.tsx`; `Dk4ReportsList.tsx` | My car kit → My reports | Draw |
| 3 | Report a kit problem | `components/car-kit/screens/Dk2ReportSheet.tsx` | My car kit → Report a problem / Report something else / Update status | Draw |
| 4 | Sent — shared result sheet | `components/car-kit/screens/Dk3ReportSent.tsx`; `DkUpdateReportedItemSheet.tsx`; `service/ReportProblemSheet.tsx`; `service/ScanServicePapers.tsx` result branches | Send/save a report, update or service paper | Draw |
| 5 | Update your report | `components/car-kit/screens/DkUpdateReportedItemSheet.tsx`; `useDriverReportUpdate.ts` | My reports → View update, or item Update status | Draw |
| 6 | Report a car problem | `components/car-kit/service/ReportProblemSheet.tsx` | My car kit service section → Report a car problem, or My Vehicle | Draw |
| 7 | Scan service papers | `components/car-kit/service/ScanServicePapers.tsx` general/gallery branch | My car kit → Scan service papers, or work order → Send prices/final bill | Draw |
| 8 | Who paid the shop? | `ScanServicePapers.tsx` WhoPaidScreen | After first scanned page, or summary row | Draw |
| 9 | My service papers | `components/car-kit/service/MyServicePapers.tsx` list | Service summary row / See my papers | Draw |
| 10 | Service paper details | `MyServicePapers.tsx` PaperOpen; `CarKitPage.tsx` settlement callback | Tap a server paper row | Draw |
| 11 | Work order — Your work order | `components/car-kit/service/DriverWorkOrderScreen.tsx` sent | Service work-order card | Draw |
| 12 | Work order — At the shop | `DriverWorkOrderScreen.tsx` at_shop | Work order → I'm at the shop | Draw |
| 13 | Work order — Waiting for the fleet | `DriverWorkOrderScreen.tsx` quote_in | At the shop → Send the prices | Draw |
| 14 | Work order — Approved | `DriverWorkOrderScreen.tsx` approved | Fleet approves the price | Draw |
| 15 | Work order — Final bill sent | `DriverWorkOrderScreen.tsx` final_in | Approved → Send the final bill | Draw |
| 16 | Work order — Service done | `DriverWorkOrderScreen.tsx` done | Fleet closes the work order | Draw |
| 17 | Work order — Cancelled | `DriverWorkOrderScreen.tsx` cancelled | Fleet cancels the work order | Draw |

**Already done (reuse):** offline 19–22 (Check my kit question, missing ticks, saved, no kit list); offline 26 (My service papers waiting rows); offline 5–7 (unsent items / Needs a look); offline 29–34 (slow/offline states); offline 15–17 for the hand-over kit step.  
**Not drawn / dead:** `Dk5KitStep` (test-only), `CarKitRoute.tsx` / `CarKitScreenShell.tsx` (unused), DK3 hidden offline block, DK6 legacy resend state, and the old `fleet-inventory`, `maintenance-rebuild`, `service-papers` prompt files (old look — not reused).  
**Duplicate to watch:** "Report a kit problem" and "Report a car problem" are two different funnels in code and both stay; they must not be merged or sent as the same record.
**Revised:** report/update/car-problem/service-paper result screens are now one shared Sent sheet (Screen 4); add "Open my settlement" on a driver-paid paper; remove three duplicate result blocks and helper copy.  

## Section 07 — Profile, Fleet invites and Documents

**Screens to draw: 7. Prompt file:** [driver-redesign-07-profile-invites-documents-phone-prompt.txt](stitch/driver-redesign-07-profile-invites-documents-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Profile — Roam Tag saved | `components/independent/IndependentProfilePage.tsx`; `DriverShell.tsx` profile route | Bottom nav → Profile | Draw |
| 2 | Profile — choose your Roam Tag | `IndependentProfilePage.tsx` Roam Tag form | Profile before a tag is saved | Draw |
| 3 | Personal information | `IndependentProfilePage.tsx` Personal Information sheet | Profile → Personal information | Draw |
| 4 | Fleet invites — in a fleet and one waiting | `components/fleet/DriverFleetInvitesPage.tsx` | Profile → Fleet invites, or Home invite banner | Draw |
| 5 | Leave fleet — not yet | `DriverFleetInvitesPage.tsx` leave-fleet blocker branch | Fleet invites → Leave fleet while blockers exist | Draw |
| 6 | Leave fleet — confirm with your name | `DriverFleetInvitesPage.tsx` name-confirmation branch | Leave fleet with no blockers | Draw |
| 7 | Documents | `components/independent/IndependentProfileDocumentsPage.tsx`; `DriverProfileDocumentsList.tsx`; `profileDocuments.ts` | Profile → Documents | Draw |

**Already done (reuse):** offline 8 (sign out with saved work), 5 (Items on this phone), 29–34 (shared offline); opening 24–26 for joining a fleet before this page exists.  
**Not drawn:** no notification center, no profile-photo flow, no toast-only "Request Change" action; the prompt turns those dead controls into plain text or removes them.

## Section 08 — Tolls to dispute

**Screens to draw: 4. Prompt file:** [driver-redesign-08-tolls-dispute-phone-prompt.txt](stitch/driver-redesign-08-tolls-dispute-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Tolls to dispute | `components/tolls/TollDisputesPage.tsx` list; `components/tolls/driverTollDisputes.ts` | Menu → Tolls to dispute (server flag on), or Home toll card | Draw |
| 2 | Dispute this toll with Uber | `TollDisputesPage.tsx` OneToll to_send branch | Tap a to-send toll | Draw |
| 3 | Did you send it in Uber? | `TollDisputesPage.tsx` confirmation sheet; `markDriverTollDisputeSent` | Detail → Mark as sent | Draw |
| 4 | Toll dispute — sent | `TollDisputesPage.tsx` OneToll sent branch | Confirm Yes, I sent it | Draw |

**Already done (reuse):** offline 28 (toll disputes read-only saved copy, actions need signal); offline 29–34.  
**Not drawn:** no Uber logo, no typed toll amount, no separate proof upload; sent/waiting/time-up variants use the same detail layout and are described in FOR CLAUDE.

## Section 09 — Settings and account

**Screens to draw: 3. Prompt file:** [driver-redesign-09-settings-account-phone-prompt.txt](stitch/driver-redesign-09-settings-account-phone-prompt.txt)

| # | Screen to draw | Code file(s) | How you reach it | Status |
|---:|---|---|---|---|
| 1 | Settings | `components/settings/DriverSettingsPage.tsx` | Menu → Settings | Draw |
| 2 | Navigation | `DriverSettingsPage.tsx`; `components/settings/NavigationPreferenceSheet.tsx`; `NavigationPreferenceOptions.tsx`; `contexts/NavigationPreferenceContext.tsx` | Settings → Navigation | Draw |
| 3 | Delete your account — system reset confirm | `DriverSettingsPage.tsx`; `packages/ui/src/delete-account.tsx` merged info + confirm step | Settings → Delete my account, no saved work blocking | Draw |

**Already done (reuse):** offline 5–9 (Items on this phone, Needs a look x2, Sign out with items, Delete account refused) and 29–34 (shared offline states); opening 3 (Welcome after sign-out), 28–29 (Something went wrong).  
**Not drawn:** company-owner account-deletion block is not a fleet-driver state; notification settings do not exist; no new toast placeholders.
**Revised:** the separate Delete-account info screen was merged into the one reset confirm (compact Goes/Stays read-outs, typed DELETE, final button); helper copy is gone and Navigation gained an (i) tooltip.  

---

## Out of scope

- **Independent-driver-only screens** — Tax Center (`components/independent/TaxCenter.tsx`) and Insurance Center (`components/independent/InsuranceCenter.tsx`), hidden from the fleet menu; do not draw them. The "Vehicle Insurance" row in Documents is a document status only.
- **Delivery and courier screens** — `components/rides/HaulageManifestCard.tsx` and the `logistics_job`/freight branches are not rideshare fleet driver screens; do not draw them.
- **Roam Rides passenger screens** — the passenger app under `apps/rides-passenger` and passenger booking screens are not part of this driver app; do not draw them.
- **Driver admin portal** — `/admin` (`apps/driver/src/admin/DriverAdminPortal.tsx`) is not the fleet driver's app; do not draw it.
- **Other apps** — Dominion, Roam Fleet, Roam Plug and other focus/non-focus apps are outside this file; only shared code used by the driver flows was read.
- **Notifications** — the bell currently opens only "Notifications coming soon"; there is no list, read state or settings screen to redesign. Remove the dead bell rather than inventing one.

## Found from code but not a screen to draw

| Entry | Where | Why not drawn |
|---|---|---|
| `Notifications coming soon`, `Calling coming soon`, `Safety toolkit coming soon`, `Support for trip issues is coming soon` | `DriverShell.tsx:438`; `EnRoutePickupPanel.tsx:228`; `OnTripPanel.tsx:233`; `TripDetailsSheet.tsx:209` | Toast-only placeholders. The redesign removes them or, for Call and a real help link, wires the real phone/help destination named in the prompt notes. They are not separate screens. |
| `RideDispatchPage`, `RideDispatchHome`, `RideOfferCard`, `ActiveRidePanel`, `PinEntryModal`, `PermissionOnboardingSheet`, `PendingCatalogRequestsDrawer` | `components/rides/*`, `components/PermissionOnboardingSheet.tsx`, `FleetStartTripLauncher.tsx` | Orphaned / never opened by the current shell; duplicates of live ride overlays. |
| Legacy fuel flow states and typed boxes | `DriverExpenses.tsx`; `expenses/*`; `odometer-scanner` | Unreachable because photo-first is always on, and typed fuel/toll amounts violate the owner's rule. |
| `FuelWalletView.tsx`, `TransactionLedgerView.tsx`, `SplitCashPortion.tsx` | `components/drivers/*`; `components/fleet/expenses/*` | Orphaned old wallet/ledger/deprecated modules. |
| `Dk5KitStep` | `components/car-kit/screens/Dk5KitStep.tsx` | DEV / `VITE_INVENTORY_E2E=1` only, not the normal driver flow. |
| `CarKitRoute.tsx`, `CarKitScreenShell.tsx`, DK3 hidden offline block, DK6 legacy resend branch | `components/car-kit/*` | Unused wrappers / stale branches; current screens cover those jobs. |
| Company-owner account-deletion block | `packages/ui/src/delete-account.tsx` | Not relevant to a fleet driver; shared dialog branch only. |

## Checks before the build starts

- Prompt layout check: every new prompt has title, HOW TO USE, `FIRST PASTE` with intro + identical `CONCEPT: COCKPIT` paragraph + APP FRAME + shared COCKPIT `BRAND IDENTITY` + shared `DESIGN PRINCIPLES` + `SCREEN 1`/`SCREEN 2` + `END OF FIRST PASTE`, then `SCREEN 3…N` standing alone, then `FOR CLAUDE — DO NOT PASTE`; each file also lists Added / Removed / Merged and tooltip copy.
- Screen count check: **82** new blocks across nine files (10 + 18 + 5 + 14 + 4 + 17 + 7 + 4 + 3), **67** previously designed, **149** total. No file reached the 400-block stop.
- Scope check: no independent Tax/Insurance, delivery, passenger-app or driver-admin screens were drawn. Dead/legacy code is listed above and excluded from prompts.
- Data check: sample figures add up within each screen; weekday names are checked; dates are 2026 with Friday 18 December 2026 as today.
- Boundary check: only docs files in the new worktree were written. No `apps/`, `supabase/` or `packages/` file was edited; no push, commit, reset or stash was run.
