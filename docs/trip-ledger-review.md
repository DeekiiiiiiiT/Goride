# Roam Fleet — Ledgers: Trips + Log trips (review)

**Goal:** make typing in trips fast (a whole day of InDrive trips on one sheet, one Save) and tidy the Trips tab of Business Finance › Ledgers, keeping everything it does today.

- Stitch prompt: [docs/stitch/trip-ledger-fleet-prompt.txt](stitch/trip-ledger-fleet-prompt.txt). Its "FOR CLAUDE" section holds the components, interactions and the screen → code table.
- Stitch screens: [docs/stitch/trip-ledger/](stitch/trip-ledger/) (19 screens + DESIGN.md).
- App: Roam Fleet only (`apps/fleet`, shared `packages/platform-ops-ui` trip ledger, fleet-core trips routes).
- Real data behind it (2026 so far): 395 trips typed in, almost all InDrive cash, about 5–6 a day; 0 Uber trips typed in (3,158 come from the upload).

## 1. Round 1: screens vs plan (Keep / Drop / Add)

All 19 screens came back. The layout is right on every one, so no Stitch remake is needed. The problems are colours, a few made-up words and background pages, and these are fixed in the build.

**Applies to every screen:**
- **Frame:** build inside the real Roam Fleet top bar and dark bar, with Business Finance active. Stitch drew "Money" active on many screens (2–5, 7, 8, 13–19), turned the dark bar into a breadcrumb (11, 12) or dropped it (17, 18). Drop all of that.
- **Ledgers header:** Screen 1's layout everywhere: breadcrumb, book tile, "Ledgers", "Every trip and fuel record, with the money in full.", the week pill with "Pay week" under it, separate round "‹" "›" buttons, and the tabs **Trips / Fuel / Statement summary**. Screens 17 and 18 made up tabs ("Drivers", "Payouts", "Expenses", "Driver Balances") and other subtitles.
- **Backgrounds behind dialogs and panels:** Stitch drew made-up pages (other drivers such as "Devon Brown" and "Marcus Campbell", "Gross Fare J$198,450.00", "Upload Uber CSV", "Cash-in-Hand" tabs). In the build, the real Trips tab sits behind every dialog and panel.
- **Courier is always amber.** Stitch drew it indigo (2, 9), pink/red (1, 11, 13). Screen 3 has it right.
- **InDrive is always teal** (#0f766e on #ccfbf1; the active InDrive button is teal with white text). Stitch drew mint (2–4, 7, 8, 11), dark green (5) and indigo (19).
- **Amber means "check this":** "Off by J$40" (10), the duplicate warning text (3) and the closed-week day text (5) are amber, not red or orange.
- **Font:** Inter everywhere. Screen 6 came out in a serif font.
- **Avatars are initials** on a soft tint, never photos (19).
- **Buttons look like buttons:** "× Remove" and "Details ⌄" are small bordered buttons (19 drew red and plain text links); "Close" is a bordered button with "×" (5 drew plain text); no icon-only bin (5).
- **Plates always sit in the plate box** (6 dropped it).
- **Section labels are sentence case** ("Money", not "MONEY") in the trip side panels (9, 10, 12).
- **Time boxes fit "11:05 AM"** (2–4 cut it to "11:05 AN").
- **Map:** the real map (LeafletMap) is used. Screen 14 drew a photo of a laptop with a made-up app; ignore that, keep the dialog around it.

| # | Screen | Keep | Drop | Add / Fix |
|---|---|---|---|---|
| 1 | Trips tab (30 Nov – 6 Dec) | header, tabs, header buttons, filter row, 5 stat cards, row layout, chips, paging bar | — | table is cut at "Payment": add Cash collected, Statement check and the "⋯" button (fit by narrowing the Driver column; scroll sideways only below 1240px); Courier chip amber |
| 2 | Log trips — a day | top three fields, grid columns, Ride/Courier/Cancelled, calculated fee, Details/Remove, summary strip, "Save 6 trips" | — | car line on one line ("Nissan Note 2017", not "Nissan Not…"); Courier active = amber; InDrive teal |
| 3 | Problems next to the boxes | red top box, red boxes with the line under them, amber duplicate row, "Fix the 2 red boxes first" | — | duplicate sentence amber, not red |
| 4 | One line opened | details panel exactly as drawn | — | — |
| 5 | Closed pay week | amber box with both buttons, greyed Save, "This week is closed" | the "Passenger" select and the bin icon in the faded row | faded row uses the same columns as Screen 2; day helper text amber; Close as a button |
| 6 | After saving | 10 rows, 6 "Just added", toast with "Log more" | serif font | Inter; avatars; plate boxes; "InDrive" + separate amber "Courier" chip (not "InDrive + Courier"); all columns |
| 7 | One trip with route | sections Who and when / Trip / Money / Route / Note, as in the screen code | — | screen picture is cut at "Money"; the code has the fee card, route, map, km and "Save trip" — build those |
| 8 | One cancelled trip | sections and the red Cancellation box | the made-up reasons ("Rider cancelled before pickup", "Driver unable to reach pickup", "Wrong pickup address") | today's reason lists (Rider no-show, Rider changed mind, … / Cannot find rider, Unsafe pickup location, …) |
| 9 | Side panel — typed in | blocks, footer with Delete / View route (greyed) / Edit | — | Courier chip amber; panel 560px wide |
| 10 | Side panel — Uber trip | money list, statement check table and note, footer note + View route | red "Off by J$40" | amber chip |
| 11 | Edit trip | sections, "Save changes", "Delete trip" (bottom left) | breadcrumb in the dark bar | Courier active amber; the blue info line "Saving updates Marlon's open pay week…" above the footer |
| 12 | Side panel — closed week | amber box + "Open Week Reconciliation", no Edit/Delete | — | — |
| 13 | Delete confirm | as drawn | — | Courier chip amber |
| 14 | View route | dialog, pickup/stop/dropoff list, three chips, Close | laptop photo map | real map; Stop pin amber (not blue) |
| 15 | Columns panel | groups, switches, Reset to default / Done | — | — |
| 16 | Export dialog | as drawn | — | — |
| 17 | No trips this week | empty state, both buttons, greyed Columns/Export | made-up stat labels ("Fleet commission", "Net settlement"), tabs, subtitle | Screen 1's header, tabs, filter row and the same 5 stat cards with "0", "J$0", "—", "—", "J$0" |
| 18 | Loading + failed | red box with "Try again", shimmer rows | made-up tabs, "Completed trips 142 trips", filter names | Screen 1's header, filters and stat cards |
| 19 | Phone | card list, full-width "Log trips", trip cards in the sheet, sticky Save | photo avatars, text-link Remove/Details | sample rows from the prompt (row 2: 8:05 PM, J$950 / J$855; row 3: J$300 / J$225); InDrive chip teal; Remove/Details as small buttons |

## 2. Build plan (in order)

1. **Server** (fleet-core trips routes): a small read "is this driver's pay week open for this day" for the Day field, using `trip_week_guard` / `payWeekIsOpen`; "latest week with trips" for the empty state (org + date bound). Saving keeps `api.saveTrips`; its 409 closed-week answer shows the Screen 5 box.
2. **Log trips dialog** (new, `apps/fleet/src/components/finance/log-trips/`): Several trips grid (Screens 2–5), One trip with route + cancelled + edit (ManualTripForm regrouped, Screens 7, 8, 11). StopToStopTripWindowSheet keeps working.
3. **After save:** set the ledger week to the saved day's pay week, highlight the new rows, toast "Log more" (Screen 6).
4. **Trips tab restyle** (`packages/platform-ops-ui` TripLedgerPage, filters, stats, table, paging; Screen 1), plus the new trip side panel (9, 10, 12), delete (13), route (14), columns (15), one Export dialog (16), empty (17), error/loading (18), phone (19).
5. Remove "Uber (Manual)" from typing in; J$ everywhere; no "Distance calculated" toast; no browser pop-up for navigation.
6. **Done test:** a Playwright click-through of every button on every screen above (log a day, fix errors, closed week, edit, delete, route, columns, export, empty, error, phone), then /code-review before going live.

## 3. Outside focus

- Business Finance's week seal read (`business_finance_week_read.ts`) asks for the `ledger` schema the server can't read, so it silently gets nothing. Same cause as the Reports fix on 10 Dec (use `public.week_statements`). Not fixed here.

## Part 2 — Fuel and Statement summary tabs (10 Dec)

The owner asked for the whole Ledgers section; round 1 only covered Trips. Stitch prompt for the rest: `docs/stitch/ledger-fuel-statement-fleet-prompt.txt` (18 screens).

Build plan once the screens are in `docs/stitch/ledger-fuel-statement/`:
1. Fuel tab shell: Fill-ups / Fuel expenses switch in the new look (TabbedTransactionList).
2. Fill-ups view: new FuelTab (filters with plain labels, server week totals, table, paging), fill side panel, Columns, Export, empty/loading/error, phone cards.
3. Fuel expenses view: totals strip, table, side panel with Edit / Delete, delete warning, edit dialog look.
4. Statement summary: card header + badges + buttons, platform and scope switches, statement cards, By driver table, empty/loading/error, phone.
5. Fix F-1 to F-8 (listed at the end of the prompt file), tests, screen check, /code-review.
