# Dominion Fuel section — inventory (Phase 2, step 2)

Read-only map of everything in Dominion's Fuel section as of 21 Dec 2026 (origin/main `56387c095`). The plan is [dominion-fuel-revamp.md](dominion-fuel-revamp.md). Paths are from the repo root.

## 0. Routing and permissions

- Menu: `apps/admin/src/components/admin/adminNavConfig.ts`.
  - **Fuel** (Fuel home, `fuel-home`) owns `fuel-stations`, `fuel-prices` (Refineries), `fuel-price-engine`, `fuel-analytics` and `fuel-jaa-cards`.
  - **Fuel Brain** (`fuel-brain`) sits under Engines.
- Old links (`LEGACY_PAGE_REDIRECTS`):
  - `fuel-cost-analytics` and `fuel-evidence-bridge` → `fuel-analytics`
  - `fuel-refineries` → `fuel-prices`
  - `fuel-silent-attach` → `fuel-stations`
- Pages are drawn in `apps/admin/src/components/admin/AdminPortal.tsx:234-283`. Only `fuel-analytics`, `fuel-prices` and `fuel-stations` keep their address settings.
- **Who can do what, on screen:** `dominionCan()` (`packages/auth-client/src/dominionPermissions.ts`).
  - Owner and superadmin can do everything.
  - `platform_support` gets the master-edit set.
  - Everyone else gets nothing.
  - Station database uses its own `canWrite = role === 'platform_owner'`.
- **Who can do what, on the server:** three different guards.
  - `requirePlatformAdmin` (`_shared/platformAdmin.ts`, database check + two-step sign-in). Covers Fuel home, analytics, refineries and Fuel Brain.
  - `requireOwner` (`explorer/index.ts:93`). Reads only the sign-in token's role: no database check and no two-step sign-in. Covers every Price Engine and station-register write. A refusal returns a 400 error instead of 403.
  - `requirePlatformStaff` (`_fleet-server/rbac_middleware.ts:734`, owner / support / analyst). Covers every Resolution Queue action, including the deletes.

## 1. Fuel home (`fuel-home/*`)

- **Data:**
  - `GET explorer/admin/fuel/overview` → RPC `places.fuel_overview()`.
  - Counts only. The server refuses any payload containing organisation, driver, vehicle or card keys.
- **Parts:**
  - Header with Refresh. The spin is a fake 750 ms.
  - **KPI row:**
    - Stations (total, verified, pending)
    - Data quality (3 rule bars)
    - Price coverage
    - Benchmark card (headline grade "Gasolene 87" is fixed in SQL)
  - **Needs you** rows, each with a Review/Open button:
    - Price reports waiting
    - Stations waiting to be verified
    - Pins not checked
    - Parish mismatch
    - No brand
    - Refinery sync. Count fixed at 0 and the text "None logged yet".
  - **Pump vs benchmark**:
    - Grades list
    - Concentration warning
    - Outdated warning
    - Recent activity
  - **Sections**: 5 link cards.
- **Mixed sources:**
  - Total and verified come from `public.fleet_station_counts()`, pending from `places.place`.
  - The data-quality score is stored, but its bars are counted live and divided by a different total.
- **Error card text:** "Master data transaction aborted cleanly" (filler).
- **Not counted anywhere:** reports at unverified stations (`waiting_place`).

## 2. Station database (`station-database/*`)

### 2a. Master Stations tab

- **Backend:** explorer `/admin/register*`. It reads `places.station_list_row` and writes `places.place`; writes are owner only.
- **Header:**
  - Permission banner. It says "you can view" even to the owner.
  - Fake labels: "Session: Owner Active", "v2.4 Core", "JMD Core Sync: Active".
- **Export CSV:**
  - Built in the browser from pages of the list, so it caps at about 950 rows.
  - The server's own `/admin/register/export` route is unused.
- **+ Add station:**
  - Owner only.
  - Inline form: Name, Address, Lat, Lng.
  - Checks for nearby stations, then inserts a `pending` row.
  - No brand, no pin state, no reason, no validation.
- **KPI cards:**
  - Total (and number of parishes)
  - Verified %
  - Pending review
  - Live price feed (fake label "Active telemetry")
  - Detected issues (number of issue types, plus duplicates)
- **Filters:**
  - Search covers name, address, plus code, brand, parish and alias.
  - Dropdowns: Status (verified / pending / duplicate / closed), Parish, Brand, Pin, Source, Issue.
  - 6 quick chips.
  - Reset filters.
  - Everything syncs to the address.
- **Table columns:**
  - Station name and address, Brand, Parish, Status, Pin, Geofence
  - Price E10-87
  - "Fills Telemetry": sorting this column makes the server refuse with 400 "Unknown sort", and the page shows an error.
  - Detected issues, Updated
  - Phone shows cards instead.
  - Pages of 50 rows.
- **Bulk bar** (owner only):
  - Actions: Set brand, Mark pin checked, Verify selected, Mark duplicate of… (a browser prompt asking for a raw id), Export selected, Clear.
  - The reason box is hidden on phones, so every bulk action is blocked there.
  - When Verify is blocked, the server's "blocked" list is ignored.
  - No error messages at all.
- **Station drawer** (`StationDrawer.tsx`):
  - **Footer:**
    - Reason box
    - Mark duplicate (always picks the first nearby station)
    - Demote to pending
    - Save changes
    - **There is no Verify button.** The `verifyStation` call exists but nothing uses it.
  - **Details tab:**
    - Name, brand, address, phone, website.
    - Status dropdown. Picking "verified" here skips the checklist and `refresh_public_place`, and sets no `verified_at`.
    - Parish, with a "Use map parish" button.
    - 7 amenity toggles. Saving can drop an existing `fuel_pump` row.
  - **Location tab:**
    - Map. Any mouse release moves the pin.
    - Plus code box with "Move pin". Address box with "Find".
    - Pin state, Geofence slider (10–2000 m), "Sync Master Pin".
    - GPS aliases: added through a browser prompt.
    - "Merge into this": only marks the other station as a duplicate. The real merge (RPC `merge_place`) is never called.
    - Fake badges: "EPSG:4326", "GPS LOCK", "OLC v1".
  - **Prices tab:**
    - Grades shown as raw codes.
    - Gap to Petrojam, confidence, reports, outdated flag.
    - "Open in Price Engine".
  - **History tab:** change log and evidence.

### 2b. Resolution Queue tab

- **Shared code:** `packages/platform-ops-ui/src/stations/ResolutionQueueTab.tsx`.
- **Backend:** fleet-fuel and fleet-core legacy key-value routes (`station:`, `learnt_location:`, `fuel_entry:`, `transaction:`). Every action is open to support and analyst too.
- **Unresolved stops:**
  - Built from learnt locations, gate evidence, provisional fills and stations.
  - **Columns:** Driver and Amount, which are customer data in Dominion. Also Vendor, GPS, Why blocked.
  - **Header:** Radius select, Re-scan, Refresh, "Bulk link LATE LOG".
  - **8 filter buttons.**
  - **⋯ menu:**
    - Confirm station, Dismiss hand review
    - Link to GOD station, Verify Location: creates a *verified* station and skips the checklist
    - Merge into GOD
    - Quick merge
    - Delete CSV reference: no confirmation
    - Reject as anomaly
    - Delete permanently: also deletes the customer's fill and transaction
  - Uses the words "GOD list", "CSV shelf", "Secure Ledger".
- **Spatial review (GPS):**
  - Ambiguous-GPS fills.
  - Actions: View, Assign, Delete (with confirmation).
- **Fuel places:**
  - Places inbox. Owner-only route, so other roles see an error.
  - "All" shows every kind of place, not just fuel.
  - Reject does nothing for non-proposal rows.
- **Silent Attach** (`fuel/SilentStationAttachPanel.tsx`):
  - Heal linked
  - Re-heal → Jampet/Unipet (hard-coded brands)
  - Delete selected: hard-deletes customer fills
  - Attach with reason

## 3. Refineries (`refineries/*`, id `fuel-prices`)

- **Backend:** edge function `petrojam-prices`.
  - Routes: list, board, series, history, versions, runs, create/edit, enter prices (document to R2), sync (latest / year / month / all), product label/unit.
  - Writes need `catalog.write`.
- **Parts:**
  - Refinery cards with an Add card.
  - Header: "Enter week's prices" and a Sync split button.
  - Price board with week navigation.
  - Trend chart: ranges and products; Compare is off when there is only one refinery.
  - Sync health.
  - Weekly history: year, Export CSV, versions popover.
  - Products/units table.
  - 2-step refinery dialog.
- **Fake:**
  - A Stitch demo panel, "Console States & Exceptions", is always on screen. It shows a fake "Sync Interrupted" error, a duplicate empty card and "Read-Only Mode" for every role.
  - In the dialog, Location isn't wired to anything and Country is fixed.
- **Freshness words:** "Current/Due/Late" here, but "current/due/stale" on Fuel home.

## 4. Price Engine (`fuel-prices/*`, id `fuel-price-engine`)

- **Backend:** explorer `/admin/prices/*`. Owner only, and no check on screen, so support sees buttons that fail.
- **General:**
  - Opens on Review, not Overview.
  - Each tab draws its own header and tab bar.
  - "REGION: JM-KGN" is hard-coded.
- **Overview:**
  - KPIs, reasons over 30 days, coverage by parish, engine health, Recalculate all.
  - **Fake:**
    - The trend chart is empty.
    - Labels "WMEDIAN-V2", ">$8 JMD" and "stale > 7d".
    - Health rows that are always green.
  - The reasons list leaves out `PLACE_NOT_VERIFIED`.
- **Review:**
  - Status tabs: Waiting, Approved, Rejected. **There is no tab for `waiting_place`** (reports at unverified stations), so those reports never show.
  - Source chips, search, reason, grade, parish (all filtered in the browser).
  - Bulk Approve, Reject and Set grade, sent one at a time.
  - Split view: Fix and approve, Grade.
  - **Bug:** the A, R, N and G keys act on the first row when nothing is selected.
  - Shows "Driver: fleet:<driver/company id>", the fill amount and litres. That is customer data.
  - `UNUSUAL_FOR_STATION` has no label.
- **Published:**
  - Grade chips, search, confidence, outdated toggle, drawer.
  - **Broken or fake:**
    - Export CSV does nothing.
    - Parish is always "—".
    - The sparkline is fake.
    - The drawer's "Open place" link is broken.
    - Search covers name and id only, though the placeholder promises more.
- **Reporters:**
  - Fleet/Plug, search, trust filter.
  - **Fake:**
    - "Reset trust" button.
    - "Corridor Bias".
    - "Weekly flag rate" (it is really all-time).
    - Made-up initials.
  - Shows fleet reporter keys: driver and company ids.
- **Settings:**
  - Real fields: bounds, change %, MAD k, MAD minimum, window days, fleet weight, plug weight.
  - Reset to defaults only resets the draft.
  - **Fake:** 3 read-only boxes and an example price that is fixed at 201.81.

## 5. Station analytics (`station-analytics/*`)

- **Backend:** RPC `places.station_analytics`.
- **Parts:**
  - Filters: grade, week, parish, brand.
  - KPIs.
  - Brand bars.
  - Map.
  - Parish table.
  - Trend chart.
  - Station price table with Export CSV (real).
  - Data-to-fix panel.
  - Drawer: reuses the Price Engine drawer, so the same broken Open place.
- **Mismatches with other pages:**
  - Its own look: plain slate with a hard-coded blue.
  - The "stale benchmark" rule (8 days) differs from Fuel home's.
  - Pin-unchecked goes to `places-review`, not `fuel-stations`.

## 6. Gas-card programs (`fuel/AdminJaaGasCardsPage.tsx` → `platform-ops-ui GasCardsPage`)

- **Backend:** `fleet-fuel /jaa-programs` (staff), stored in the key-value table `kv_store_37f42386`.
- **Parts:** Program table (Program, Status, Mode) and a Register form.
- **Gaps:**
  - Status is always "Active".
  - No edit or delete, though a delete route exists.
- **Customer data:** shows company display names and codes.
- **Three names for one page:** "JAA Gas Cards" in the menu, "JAA card catalogue" on the page, "Gas-card programs" on Fuel home.

## 7. Fuel Brain (`fuel-brain/FuelBrainPage.tsx`)

- **Backend:** `fuel-brain/health` and `/admin/policies` (table `fuel_brain_policies`).
- **Real controls:**
  - Refresh
  - Policy select
  - "Prefer odometer gaps"
  - 6 number fields
  - Save deadhead rules
- **Fake:**
  - 5 "data is not in yet" cards
  - A Toll panel with fake dials and disabled toggles
  - A Matching panel of hard-coded policy cards

## 8. Station → fill flow (Fleet, Driver, server)

- **Driver phone:**
  - Offers only *verified* stations (`fuelPhotoFill.ts:67`, `DriverExpenses.tsx:264`).
  - The pick is saved as `metadata.driverClaim`.
- **GPS matcher** (`fuel_station_match.ts`):
  - Searches only verified and learnt stations, never pending ones.
  - No match → it should create a `learnt_location:`.
  - No GPS → `stationGateHold`.
- **Auto-approve** (`fuel_auto_approve.ts:212,287`):
  - Every station failure becomes the same text, "Not at a verified station".
  - It **does not set `stationGateHold`**, so the fill shows in Fleet's "Ready to approve" with Approve and Reject buttons.
- **Fleet** already has the held view:
  - `FuelReimbursementTable.tsx:557-558, 701-719`: "Waiting for station check" and "Roam is checking this station…", with no buttons.
  - Approve and Reject return 409 for held fills.
- **Verify in Dominion** (explorer) never touches fills.
  - The old Fleet-side `releaseHeldTransaction` (`fuel_controller.tsx:2764`) releases one linked fill, but does not run auto-approve.
  - The Price Engine has the pattern to copy: `price_engine_on_verified` re-checks `waiting_place` reports when a station becomes verified.
- **No station → fills lookup:** finding a station's fills means scanning the `transaction:%` keys.

## 9. Live data (read-only, 21 Dec 2026)

- **Stations** (`places.station_list_row`, gas stations): 206 in total.
  - **60 verified**:
    - 53 came from Roam Fleet, 7 were added by hand.
    - Only 2 have a checked pin.
  - **146 pending**:
    - All came from one import.
    - All have unchecked pins.
    - 15 are possible duplicates.
    - 71 have company-style names, e.g. "CRYSTAL VISIONS LTD" or "NELSON & THOMPSON CO T/A ST AN". These are registry names, not station names.
  - **"No brand 65"** is real: 65 stations have a blank brand (`brand_id` null). Some lists show the word "Independent" in place of a blank; no brand called Independent exists (corrected after the DSH review, R6.3).
- **Prices:**
  - `price_current` has 13 rows.
  - 10 stations have an E10-87 price, and all 10 are out of date. Station database counts them as "live".
  - `published_fuel_price` has 22 rows. The newest is 4 Dec and expired 11 Dec. Fuel home's "0 live" is correct.
  - 146 fleet price reports: 131 at verified stations, 15 with no station. There are 2 reporters, and 0 Plug reports.
- **Kenny Rattray's fill** (Sat 19 Dec, J$3,500):
  - Pending in Fleet, with the problem "Not at a verified station".
  - It has **no driverClaim, no station match, no learnt location and no hold**, but it does have GPS (8 m accuracy).
  - The nearest station is *Buds Service Station* (verified), 252 m away, and its pin is unchecked.
  - So either Buds' pin is wrong, or there is a station missing from the list. Nothing anywhere asked Roam to check.
