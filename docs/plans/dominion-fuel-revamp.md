# Dominion Fuel section revamp: plan

Size: **Full**. It covers a redesign of a whole section, plus money (fill approval) and permissions. Factory playbook v0.4.

## Where we stopped

- **21 Dec 2026, Phases 0–2 round 1 written.**
  - Worktree `C:/Roam/goride-dominion-fuel-revamp`, branch `dominion-fuel-revamp`, made from origin/main `56387c095`.
  - Inventory (every page, tab, button, data source and the live numbers): [dominion-fuel-revamp-inventory.md](dominion-fuel-revamp-inventory.md).
  - Live data was read read-only. Nothing has been changed anywhere.
- **21 Dec 2026, later: DSH review applied.**
  - DSH's second opinion: [dominion-fuel-revamp-review.md](dominion-fuel-revamp-review.md), 41 findings.
  - Claude checked 14 of them against the code and live data. All 14 were real, including one where this plan was wrong: "Independent" is not a brand, and those 65 stations really have no brand.
  - All 41 are now fixed in this plan. Review ids are shown in square brackets, e.g. [R2.4].
  - Round 1 is closed.
- **21 Dec 2026, evening: S1 built, reviewed, and ported to the Stitch look.**
  - S1 (Station checks, end to end) is committed on the branch, with the code-review fixes:
    - A re-held fill moves to an open check.
    - A dead release gets "Try again".
    - Staff can find a station by name when the fills have no GPS.
    - Fleet's Save & Approve and needs-a-look respect the hold.
  - Stitch port (§15.1) covers:
    - The list and the check window.
    - Link, Not a station, Verify (checklist + steps), and Add station (one ticket on desktop, 3 steps on phone).
    - The filter sheet.
    - Every state: all clear, no match, couldn't load, loading, offline.
  - The port was checked side by side with the drawings at 393×852 and 1440×900, in light and dark, using sample data.
  - List rows now carry the nearest station's address and parish (`station_check_list` returns `nearest_address` and `nearest_parish`).
  - Deviations from the plan, all kept on purpose:
    - Price reports are counted, not listed one by one.
    - The refusal sits in the approve route.
    - "Clear hand review" is deferred; the row shows a "Hand review" pill instead.
    - The Independent brand is not in S1.
    - The `/admin/review` fuel rows (place_admin.ts) were removed in S2.
  - The seed `testcopy_station_checks.sql` is loaded only by the Playwright reset, not by config.toml.
  - Checks so far:
    - SQL checks pass.
    - Explorer Deno 9/9; admin unit 7/7; tsc clean.
    - The Playwright runs (Dominion 1–17 + 10b, Fleet 1–6) wait for test-copy slot B, because the shared copy now runs main's server code.
- **21 Dec 2026, late: S1 LIVE** (PR #170, merge `fda4239c0`). Migration run on production with its logbook line; edge and Vercel deploys green.
- **21 Dec 2026, night: S2 split in two and Claude's half built** (branch `dominion-fuel-revamp`, not pushed).
  - DSH builds the database half in `C:/Roam/goride-fuel-s2-db` (branch `fuel-s2-db`, slot C): one live-price rule, one station count, `merge_place` moving everything, the verify gate taking an `offset` pin. Prompt: [dominion-fuel-revamp-s2-dsh-prompt.md](dominion-fuel-revamp-s2-dsh-prompt.md).
  - Claude's half (Dominion server, `supabase/functions/explorer`):
    - **One guard** `explorer/fuel_guard.ts`: role from the database, then `dominionCan`, 403 in plain words. Every Fuel route uses it: Station database (read = fuel.view, edit/merge/bulk = stations.edit, verify = stations.verify, import = fuel.settings), Price Engine (read = fuel.view, review/fix/grade = fuel.check, settings/recalculate = fuel.settings), Fuel home, Places overview, Station analytics, the Plug pin review.
    - **One verify gate:** every path for a gas station goes through `places.verify_station` (register Verify, bulk Verify with `blocked` + `why`, the save `verify` flag, the Plug pin approve). A plain save can't set `verified`, `verified_at` or `duplicate`. Every "duplicate" (save, bulk, Plug pin) is a real `merge_place`.
    - **No customer data:** `/admin/review` no longer carries fills (`organizationId`, the stale resolution-queue link). Price review and reporters send a short reporter code (`R-7A3F2C`), never the company or driver id, and never litres or amount. One shared customer-data rule (`customerKeys`, `stripCustomer`) refuses any answer that still carries them.
    - **Fix a price = one price per litre** (new `places.price_engine_fix_price`, migration `20261221234409_price_engine_fix_price.sql`). The fill's amount and litres are never seen or changed. The Price Engine Fix form now has one "Price per litre" field.
  - Found, not changed (outside S2): an analyst can't open any Dominion server route, on live too. `platform.is_platform_user` lets in level 900+ only (support, owner). Live has no analysts today.
  - Old `packages/platform-ops-ui/src/stations/StationList.tsx` "Promote" still writes `verified` directly, but nothing in Dominion uses it now; S6 deletes it.
  - Checks: explorer Deno 55/55 (14 new in `fuel_guard.test.ts`); admin tsc clean; slot B Playwright `pnpm check:fuel-server-rules` 10/10; Station checks 35 pass, 3 skipped by design.
- **22 Dec 2026: DSH's database half merged** (`fuel-s2-db` `b15e41035`, migration `20261221235732_fuel_s2_station_rules.sql`). Every database step it replaces matched live before the change. Older fills outside any station check keep pointing at a merged-away station (moving them would scan every fill; Disk IO rule).
- **Code review fixes (S2):**
  - Approving a Plug pin counts as the pin check (pin set to confirmed), then runs the one gate; a refusal puts the name and pin back.
  - Choosing "Verified" in the Station database drawer runs the gate instead of being refused; the drawer's bare "Duplicate" option is gone (Mark duplicate merges).
  - **Rule 4 changed back:** the verify gate needs a `confirmed` pin. `offset` means the pin is known to be off (Fleet's matcher skips it, the public map hides it), so it can't count as checked. DSH's change to `station_verify_missing` was taken out.
  - Merge moves a company's merchant-name aliases (one place only, kept company + issuer) and copies other aliases with their company and issuer.
  - Checks: SQL `fuel_station_rules_checks.sql` + `station_check_checks.sql` pass on slot B; explorer Deno 55/55; tsc clean; `check:fuel-server-rules` 14/14; Station checks 35 pass + 3 skipped by design; Fleet 11 pass + 1 skipped.
- **Next:**
  1. Put S2 live on the owner's word: push, PR, both migrations on production (logbook lines in the pasted SQL only), merge when green.
  2. S3 once the owner's Stitch drawings (web 6–17 + 33–37, phone 6–20 + 36–39) are in.
- **Earlier next steps (done):**
  1. Theme chosen (§2): A, the control room, with its own fuel colours `dominion-fuel-depot`.
  2. Stitch prompts written (§16). Owner draws batch 1 (Screens 1–5, desktop and phone) in a new Stitch project.
  3. Build slice S1 (§14). S1 does not wait for the drawings, except for its one Dominion screen.
- **22 Dec 2026: S3 built and checked on test copy slot B (not live).**
  - Commits on `dominion-fuel-revamp`: 3de3394f0 (Fuel kit + Fuel home), 952cf7c64 (Stations, sheets, Data fixes), 90242dba6 (review fixes). Not pushed.
  - New migration `20261222012949_fuel_s3_station_tools`: places.place_not_duplicate, station_list_row skips remembered pairs, fleet.station_fill_weeks, Independent brand, and three service-role-only public wrappers (fleet_station_fill_weeks, fleet_place_changes, fleet_recent_station_changes).
  - Found: the data API never exposes the `fleet` schema (pgrst.db_schemas on authenticator, live too). Any explorer read of `fleet.*` must go through a public wrapper. This also fixes the station History list, which was silently empty on live.
  - Checks: `pnpm check:fuel-stations` 59 pass + 4 size-only skips (phone, tablet, desktop); Station checks 35 + 3 skips; server rules 14/14; Deno 61/61; SQL checks pass; vitest 11/11.
  - Not built from the drawings: Street View link (would open a new tab), Data fixes "fixed this week" numbers (no data for it yet).
  - Next: owner tries slot B, then go-live on the owner's word (run the S3 migration on prod with its logbook line, merge, edge + Vercel), then S4.
- **22 Dec 2026: S3 LIVE (#172). S4 Prices built and checked on test copy slot B (not live).**
  - New migration `20261222025601_fuel_s4_prices`: places.price_reporter_reset (log), places.price_station view, price_like, price_board, price_review_list, price_waiting_list, price_published_list, price_history, price_reporter_reset_trust. All service-role only.
  - Server (explorer `price_engine_admin.ts`): board, server-side review filters + paging (25), waiting groups, bulk review (≤100), published paging + CSV export, price history, reporters by short code only, reset trust (owner, reason required), settings with defaults.
  - Screens (`fuel-prices/Prices*.tsx`): To review (desktop rows, phone cards, Select mode, A/R/G keys on the focused row), price report view, Waiting on station (Open check), Published + shared price drawer (12-week chart; Analytics uses it too), Reporters, Settings (owner). Menu label "Prices". Old PriceEngine* screens deleted; old Price Engine drawings P1–P7 marked superseded.
  - Fake data: `supabase/seeds/testcopy_prices.sql` (loaded by `e2e/pricesTestcopy.ts`).
  - Checks: `pnpm check:fuel-prices` 75/75 (25 scenarios × phone, tablet, desktop); Deno 64/64; SQL `supabase/tests/fuel_prices_checks.sql` passes.
  - Not checkable on the test copy: screens as support/analyst (the screen's role comes from the sign-in token, not the database); the server refusals are covered by Deno tests.
  - Next: owner tries slot B, then go-live on the owner's word (S4 migration on prod with its logbook line, merge, edge + Vercel), then S5.
- **22 Dec 2026: S4 LIVE (#173). S5 built and checked on test copy slot B (not live).**
  - Refineries (`refineries/*`): refinery cards on the board; one main button, Enter week's prices (2 steps: prices, then source + reason); syncs behind ⋯ (Sync now, a year, a month, full archive, which asks first); Edit refinery; product and unit sheet; trend with ranges, up to 5 products and Compare refineries; sync health; weekly history with versions and Export CSV. The old demo states panel, RefineryDialog, RefineryHeader and RefineryCards are deleted.
  - Analytics (`station-analytics/*`): the Fuel look; KPI tiles; Reasons (30 days); every fix link goes to Stations › Data fixes; phone filter sheet and station cards.
  - Gas-card programs (`gas-cards/*`, explorer `gas_card_programs_admin.ts`): a new page with real Active/Paused, company counts only, add/edit, pause/resume and delete (only when no company uses it), each change logged with its reason in `places.gas_card_program_change`.
  - Roam Fleet (`fuel_controller.tsx`): it refuses a new card on a paused program, and checks the program fresh after saving (a pause or delete made a moment ago undoes the save). A save from Fleet keeps Paused, even when the code changes.
  - New migration `20261222041226_fuel_s5_gas_card_programs` (places.gas_card_program_*; service-role only). Fake data: `supabase/seeds/testcopy_fuel_s5.sql`.
  - Checks: `pnpm check:fuel-s5` (24 scenarios × phone, tablet, desktop; the 2 Fleet server rules run on desktop only); Deno 74/74; SQL `supabase/tests/fuel_gas_card_programs_checks.sql` passes; old drawings S18, S18b, S19 and S20 are marked superseded.
  - Next: owner tries slot B, then go-live on the owner's word (S5 migration on prod with its logbook line, merge, edge + Vercel), then S6.
- **22 Dec 2026: S5 LIVE (#174). S6 sweep built and checked on test copy slot B (not live).**
  - Removed (nothing used them): platform-ops-ui `stations/*` (incl. StationList "Promote"), `stationOpsApi`, the package's old StationAnalyticsPage and its helpers; the old queue calls in Dominion, Fleet and Driver `api.ts` (Fleet keeps saveStation and createUnverifiedVendor).
  - fleet-fuel: 13 retired queue routes removed (learnt-locations/*, evidence-inbox/*, spatial-review-queue, bulk-assign-station, promote-learnt, alias, sync-master-pin, proof-of-work). `check-fuel-org-scope` fails if one comes back.
  - Old links: Ops home "Station resolution queue" opens Station checks; the old page redirects (fuel-silent-attach, ?tab=resolution-queue) stay.
  - No database change.
  - Checks on slot B: fuel-s5 68, fuel-prices 75, fuel-stations 59, station-checks 35, fuel-server-rules 14, Fleet station checks 11 (all pass; size-only skips). The station-checks reset now clears checks the Prices suite leaves.
  - Next: go-live on the owner's word (PR, merge, edge + Vercel). Then the revamp is done.
- **22 Dec 2026: S6 LIVE (#175). Follow-up built (not live): gas-card programs in their own table [R4.4].**
  - `places.gas_card_program` (service_role only, RLS on, unique digits-only code, self-serve needs a company). Migration `20261222063712_fuel_gas_card_program_table` copies the `jaa_program:` KV rows once and moves Dominion's functions and the Fuel home count to the table.
  - Roam Fleet's server reads and saves through `_fleet-server/jaa_program_store.ts` (same camelCase shape, 60s list cache, fresh single read).
  - Go-live order: migration on prod (with logbook line) → merge (edge + Vercel deploy) → then run `fuel_gas_card_program_kv_cleanup` on prod (carries over any newer KV edit, deletes the KV copies) → its file onto main in its own small PR.
  - Checks on slot B: database check passes; fuel-s5 68 pass (incl. Fleet G7/G8 against the table), fuel-stations 59 pass, explorer Deno 74/74.

## 1. Goal

**Roam keeps one trusted list of every Jamaican fuel station and its pump price, so every customer's fill checks itself and nobody guesses.**

- **For:** Roam staff in Dominion (owner, support). Fleet customers feel the result without seeing Dominion.
- **Problem it removes:** today a fill at a station Roam hasn't checked lands on the customer's desk with Approve and Reject buttons, and Roam is never asked to check that station. Prices, counts and wording also disagree from page to page, and decorative labels make the pages look busier than the work is.
- **Measures:**
  - (a) No customer ever sees Approve on a fill while its station is still unchecked. Reject stays available. Approve and Reject come back only after Roam closes the check; "Not a fuel station" counts as closed [R2.7, R2.8, R2.9].
  - (b) Every waiting fill is linked to a Station check, and every Station check is closed within 2 days.
  - (c) Every Fuel number (stations, live prices, waiting reports) is the same on every page.
  - (d) Verified stations with a checked pin go from 2 of 60 to all 60.

## 2. The idea (theme concept). **Owner chose A on 21 Dec 2026**

**Chosen: A, the bulk terminal control room.**

The owner asked for Fuel's own colours, not the Vehicles/Parts violet. So the colour theme is a new one: **`dominion-fuel-depot`**.
- It lives in the factory at `libraries/design/themes/dominion-fuel-depot.json` and passes `check-theme` (56 contrast pairs).
- Its exported tokens and brand block are in `docs/app-pack/themes/dominion-fuel-depot/`.
- **What it keeps from `dominion-aurora`:** fonts, sizes, spacing, corners and glass. That way Fuel still feels like part of Dominion.
- **What changes, the colours:**
  - Canvas: pale steel-grey to warm sand. Light is the default; dark mode is designed too.
  - Pages: a deep petrol-teal **control board** band (`#0b1f2a → #123a3f`) at the top of each page.
  - Primary buttons: burnt orange (`#c2410c`). Accents: teal (`#0f766e`).
  - Gauges: amber glow.
  - **Grade colours:**
    - Gasolene 87: emerald
    - Gasolene 90: rose
    - Auto diesel: gold
    - ULSD: blue
- The Dominion sidebar and top bar are not changed; only the Fuel pages use this theme.

The three concepts considered:

| Concept | Home becomes | Lists become | Prices become | Forms become |
|---|---|---|---|---|
| **A. Bulk terminal control room** (recommended) | A terminal control board. The tank-farm tiles are Stations, Checks, Prices and Refinery week, each with a fill-level gauge. | Dispatch boards: each row is a bay with a status light. | A product board: one colour stripe per grade (87, 90, diesel, ULSD) and the benchmark shown as a gauge needle. | Loading tickets: a step strip along the top and one main button. |
| B. Pipeline map | Refinery → depot → stations drawn as flow lines across Jamaica, with counts on each pipe. | Stations sit as valves along the line. | Prices "flow" from the refinery price down to each pump. | Valve-tag sheets. |
| C. Loading rack | Rack bays 1–6, one per section. | Truck queue. | Rack price board. | Bill-of-lading slips. |

- **Why A:** the section is mostly "check, then clear" work, which suits a control-room board. The grade stripes also make prices readable at a glance.
- **Rules for any concept:**
  - The grade colours are part of `dominion-fuel-depot` (`gradients.grade87`, `grade90`, `gradeDiesel`, `gradeUlsd`).
  - No pictures of people, no foreign brands, J$ only.

## 3. Today (short; details in the inventory)

1. **Station checks never reach Roam.**
   - Auto-approve writes "Not at a verified station" but never puts the fill on hold (`supabase/functions/_fleet-server/fuel_auto_approve.ts:212,287`).
   - Fleet's held view already exists ("Roam is checking this station", no buttons: `apps/fleet/src/components/fuel/FuelReimbursementTable.tsx:701-719`), but this fill never gets there.
   - Kenny's 19 Dec fill has GPS (8 m) and is 252 m from Buds Service Station (verified, pin never checked). It has no station link and no learnt location, so nothing asked Roam anything.
2. **Two backends behind one page.**
   - Master Stations uses `places.place` through the `explorer` function. Every platform role can read it; only the owner can write [R6.1].
   - The Resolution Queue uses old key-value routes in `fleet-fuel` / `fleet-core`, and any staff member can run them, including hard deletes of customer fills.
   - The two use different words for the same states: pending, unverified, "GOD list", "CSV shelf".
3. **Verify has 4 doors, and only 1 checks anything.**
   - The checklist route is used only by bulk verify and Fuel places → Approve.
   - The drawer's Status dropdown, Resolution "Verify Location" and the old Fleet station form all mark a station verified without the checklist.
   - The drawer has no Verify button at all.
4. **"Merge" never merges.** Every merge button only marks the other station as a duplicate. The real `places.merge_place` (which copies aliases and facilities) is never called.
5. **Numbers disagree.**
   - Station database says 10 live prices, Fuel home says 0. The 10 are all expired.
   - Station totals come from 3 different sources.
   - "No brand 65" is real: 65 stations have a blank brand. The word "Independent" seen in some lists is only a stand-in shown for a blank brand; no brand called Independent exists [R6.3].
6. **Price reports at unchecked stations are invisible.** Reports with status `waiting_place` have no tab anywhere.
7. **Customer data shows in Dominion**, against the rule "Dominion is master data only":
   - Unresolved stops (Driver, Amount)
   - Price Engine Review (driver/company id, amount, litres)
   - Reporters (driver/company ids)
   - Gas-card programs (company names)
8. **Decorative and fake parts on every page**: "v2.4 Core", "JMD Core Sync: Active", "Active telemetry", "REGION: JM-KGN", "KGN-DC-01", "Console States & Exceptions", empty trend charts, health rows that are always green, buttons that do nothing.
9. **Three permission guards that disagree.**
   - `requireOwner` trusts the sign-in token alone, without two-step sign-in. A refusal answers 403 on the register routes but 400 on the Price Engine routes [R6.2].
   - `requirePlatformAdmin` checks the database for membership but takes the role from the token, so someone who has been demoted keeps their old power until their sign-in refreshes [R5.2].
   - Support sees Price Engine buttons that always fail.
10. **The data itself:**
    - Of 206 stations, 146 are pending, all from one import.
    - 71 of the pending stations carry company registry names ("CRYSTAL VISIONS LTD").
    - 19 are possible duplicates.
    - 204 pins are unchecked, including 58 of the 60 verified stations, and the matcher relies on those.

## 4. Users and permissions

| Who | Sees | Can do |
|---|---|---|
| Platform owner | Everything in Fuel | Everything |
| Platform support | Everything in Fuel | Station checks (link, verify, add, not-a-station), data fixes, review price reports, enter refinery prices. Not: Price Engine settings, gas-card programs, refinery set-up. |
| Platform analyst | Everything, read-only | Export CSV only |
| Fleet customers | Never see Dominion | Their own fills only. A held fill shows "Roam is checking this station" |

- **One guard for every Fuel route:** `requirePlatformAdmin` (database check plus two-step sign-in), then `dominionCan(role, <right>)`.
  - The role comes **from the database** (`fetchUserRoleNames`), never from the token. No active platform role means refused [R5.2].
  - New rights [R5.3]:
    - `fuel.view`: owner, support, analyst. Every read and export.
    - `fuel.check`: owner, support.
    - `fuel.settings`: owner.
  - A refusal answers **403** with plain words.
- **The screen uses the same `dominionCan`,** so a button you can't use is never shown.
- **Dominion never receives** a driver, company, car, card number or fill amount. The server strips them, and a test fails if any of these keys appear (the same guard `fuel_overview` already has).

## 5. Screens

Menu (Fuel group): **Fuel home · Stations · Station checks · Prices · Refineries · Analytics · Gas-card programs.**

- Fuel Brain stays under Engines and is out of scope (§12).
- Every page shares one header: breadcrumb links, title, one main button, and ⋯ for the rest.
- Every page shares one tab bar and one set of states: loading, empty, error with Try again, no match, offline.
- **Phone:** lists become cards, filters move into a filter sheet, the main button sits at the bottom, every other button goes behind ⋯, and there is a Select mode for bulk actions.
- **Every Fuel page keeps its place in the address:** tab, filters, sort, page, the open check and the open drawer. A reload or Back returns to the same view [R1.5].

### 5.1 Fuel home

- **Gauges** (each one opens its page):
  - Stations: verified / total.
  - Station checks: open, with the oldest age.
  - Live prices: stations with a live price / verified stations.
  - Refinery week: the benchmark price and its freshness (Current, Due, Late).
- **Needs you:** one row per open queue, each with a count and an Open button. A row with count 0 is hidden; with nothing to do, the panel shows "All clear".
  - Station checks waiting
  - Price reports to review
  - Reports waiting on a station
  - Duplicates
  - Registry names to fix
  - Pins to check
  - Refinery week due
- **Pump vs benchmark:** each grade's average live pump price against the benchmark, plus the two warnings (one reporter dominates, prices outdated). Each warning has an (i) tip.
- **Recent activity:** the last 6 master-data changes, each with a date.
- **Refresh:** refetches for real. No fake spin.

### 5.2 Stations (was Station database → Master Stations)

- **Main button:** + Add station. **⋯ menu:** Export CSV (from the server, every row), Import stations (owner).
- **KPI tiles** (each one filters the list): All, Verified, Pending, Live price, Needs fixing.
- **Search and filters:**
  - One search box.
  - Filters: Status (Verified, Pending, Duplicate, Closed, Not a station), Parish, Brand, Pin (Checked, Unchecked, Moved), Source, Issue.
  - Reset.
  - The address keeps every filter.
- **List columns:** Station (name, address), Brand, Parish, Status, Pin, Live 87 price, Fills (count, last fill), Issues, Updated.
  - Every column that can be sorted works.
  - Phone shows cards.
- **Select mode** (bulk):
  - Actions: Set brand, Mark pin checked, Verify, Merge into…, Export selected.
  - A reason box, visible on phone too.
  - After Verify, the result lists each station that was blocked and why.
- **Station sheet** (drawer on desktop, full-screen sheet on phone):
  - **Header:**
    - Status, brand and parish chips.
    - Main button by status: **Verify** (when pending), **Re-check** (when verified).
    - ⋯ menu: Merge into…, Mark closed, Not a station, Demote to pending.
  - **Details tab:**
    - Name, brand, address, phone, website, amenities. Saving keeps any existing fuel pump record.
    - Parish, with "Use map parish".
    - Status can't be edited here; it changes only through the buttons above.
  - **Location tab:**
    - Map. The pin moves only by dragging it, or with "Move pin to plus code / address".
    - Pin state, geofence slider, GPS aliases (added in an in-app sheet).
    - Nearby stations, each with its distance and "Merge into this".
  - **Prices tab:** grade names in words, live/outdated, gap to benchmark, report count. "Open in Prices".
  - **Fills tab (new):** fill count by week and the last fill date only. No customers. Also any open Station check for this station.
  - **History tab:** change log with who, when and the reason, plus an **Evidence** section using the `detail.evidence` list `/admin/register/:id` already returns [R1.2].
  - The old "Sync Master Pin" button is gone; dragging the pin and pressing Save does the same thing [R1.4].
- **Verify sheet:**
  - Shows the checklist: name, brand, pin inside Jamaica, pin checked or moved, no open duplicate nearby.
  - Each missing item has a "Fix" button that jumps to its field.
  - **Verify** is enabled only when every item is ticked.
  - Asks for a reason.
- **Merge sheet:**
  - Pick which station to keep (search, or the nearby list).
  - Shows side by side what moves across: aliases, amenities, fills, price reports.
  - Asks for a reason. The **Merge** button calls the real merge.
- **Add station** (form steps on phone, one panel on desktop):
  1. Where: map pin, plus code or address. Nearby stations are shown; "Is it one of these?"
  2. What: name, brand, parish (filled from the map).
  3. Check: the checklist, then Save as pending, or Save and verify.

### 5.3 Station checks (new; replaces Resolution Queue: Unresolved stops, Spatial review, Fuel places, Silent Attach)

One inbox of **places Roam must check**. A check is a spot on the map, not a customer's fill.

- **Tiles:** Open, Oldest (age), Fills waiting, Reports waiting.
- **Filters:** Why. One of:
  - At a pending station
  - Near a station but outside its fence
  - No station near
  - GPS unclear
  - Plug user pin
- **Sort:** most waiting first (default), oldest first.
- **List / board row:** map thumbnail, the nearest station and its distance, why, waiting count ("3 fills · 1 price report"), first seen, last seen, GPS accuracy.
- **Check sheet:**
  - Map with the spot (or spots, with the spread shown) and nearby stations within 1 km, each with distance and status.
  - Pump photos from the waiting fills, as station evidence: brand, canopy, pump. No driver, company, car or amount.
    - Photos come only as R2 file links that expire after 10 minutes, issued after the `fuel.view` check. The file's storage path is never sent.
    - Each time the check is opened, that is written to the audit log.
    - A photo is deleted along with its fill's evidence; there is no separate copy [R5.5].
  - **Clear hand review**: shown only when a waiting fill carries `metadata.handReview`. It does the same as today's "Dismiss hand review" and asks for a reason [R1.1].
  - **Actions**, each opening its own small sheet with a reason and a final button:
    - **It's this station**: pick a nearby station. Options: add this spot as a GPS alias, widen its fence to cover the spot, or move its pin. Allowed only when that station is verified, or is verified in the same step.
    - **Verify this station**: shown when the nearest is pending. Opens the Verify sheet.
    - **Add a new station here**: opens Add station with the pin pre-filled.
    - **Not a fuel station**: closes the check. The fills go back to their companies with the line "Roam couldn't match this fill to a station." At that point Roam has finished with the station question, so the company's Approve and Reject come back for the rest of the decision [R2.7].
  - **Closes by itself** with the result "Withdrawn" when every fill and report in it has been rejected or removed by its company [R2.9].
  - **After any action**, a confirmation shows how many fills and reports were released. The row leaves the inbox.

### 5.4 Data fixes (a tab on Stations)

- **Work queues:**
  - Possible duplicates (19)
  - Registry names (71)
  - Pins to check (204: verified stations first, then busiest)
  - Parish mismatch
  - No brand (65 today). The runner offers the real brands plus a new **Independent** brand for stations that truly have none [R6.3].
- **Fix runner:**
  - One station at a time: map and Street View link on the left, fields on the right.
  - Buttons: Save and next, Skip, Back.
  - A progress strip shows done / total.
  - Pins: Checked / Move pin.
  - Duplicates: Merge / Not a duplicate. "Not a duplicate" stays remembered.
  - Names: a suggested station-style name ("Total Old Harbour") that you can edit.

### 5.5 Prices (was Price Engine)

- **Tabs:** To review · Waiting on station (new) · Published · Reporters · Settings (owner).
- **Main button:** none. **⋯ menu:** Recalculate all (owner), Export CSV.
- **To review:**
  - Filters: source, reason (every reason has a word label), grade, parish, search. All filtering happens on the server, with paging.
  - Row: station, grade, price per litre, gap to benchmark and to last price, reason chips, reporter ("Fleet reporter · trust 0.8"), age.
  - Buttons: Approve, Reject.
  - Select mode: Approve, Reject, Set grade.
  - Keyboard keys work only on the row that has focus.
  - **Split view:** pump photo; fix the grade or the price per litre; Approve / Reject. No amount and no litres.
- **Waiting on station:** the reports held by a Station check, each with "Open check".
- **Published:**
  - Columns: Grade, Station, Parish (real), Price, Confidence, Reports, Valid until, Outdated.
  - Search by name, brand, road.
  - Export CSV works.
  - Drawer: price history (a real chart), "Open station".
- **Reporters:**
  - Each reporter is shown by a short code, never an id or name.
  - Columns: source, reports, accepted %, rejected %, trust.
  - **Reset trust** (owner, with a reason) works.
- **Settings:** the real fields only, each with an (i) tip and a worked example using today's benchmark. **Reset to defaults** saves after you confirm. **Save**.

### 5.6 Refineries

- **Top:** refinery cards (+ Add refinery for the owner), each showing benchmark, freshness and last sync.
- **Main button:** Enter week's prices. **⋯ menu:** Sync now (latest / year / month / full archive, with a confirmation).
- **Panels:** price board with week paging, trend chart (range, products, compare), sync health, weekly history (year, Export CSV, versions), products and units.
- **Refinery form:** name, operator, status, website, source, benchmark and its reason. The unused Location and Country fields are dropped.
- The always-on demo panel is deleted. Real states are shown only when they happen.

### 5.7 Analytics (was Station analytics)

- **Filters:** grade, week, parish, brand.
- **Panels:** KPIs, brand bars, map, parish table, trend, **Reasons (30 days)** (moved from Price Engine Overview: `price_engine_overview().reasons`) [R1.3], station price table (Export CSV), data to fix.
- Every "fix" link goes to Stations → Data fixes.
- The drawer is the shared price drawer from §5.5.
- Same theme as the rest of Fuel.

### 5.8 Gas-card programs

- **Columns:** Program, Mode, Status (real: Active / Paused), Companies (count only).
- **Main button:** + Add program.
- **Row ⋯ menu:** Edit, Pause/Resume, Delete. Delete is allowed only when no company uses the program, and asks to confirm.
- **Program sheet:** code, display name, mode.

### 5.9 Fleet (small change; no new drawing)

- **A fill is held whenever its station is one of its failing checks**, even if it also fails another check (e.g. odometer) [R2.8].
- **What the held card shows:** "Waiting for station check" and "Roam is checking this station".
  - No Approve and no Fix numbers.
  - **Reject stays available**, with a reason. Rejecting takes the fill out of its check [R2.9].
- **When the check closes:** the fill either approves itself or moves to "Ready to approve" with its remaining reasons only. The station reason never shows again.
- **The Review Queue updates itself:** it reloads when the window gets focus again, when the connection comes back, and every 30 seconds while any held fill is on screen [R2.12].

### 5.10 Shared states (drawn once per device)

Loading, empty ("All clear"), error with Try again, no match with Reset filters, offline (read-only banner).

### 5.11 Removed, merged and why

| What | Fate | Why |
|---|---|---|
| Resolution Queue (4 sub-tabs, old key-value routes) | Merged into Station checks and Data fixes | Two backends, two vocabularies, no checklist, customer data shown |
| Delete Permanently / Delete selected fills / Delete CSV ref (Dominion) | **Removed** (owner said yes, 21 Dec) | Dominion never deletes a customer's fill; companies reject their own fills in Fleet |
| Silent Attach "Heal linked", "Re-heal → Jampet/Unipet" | **Removed** (owner said yes, 21 Dec) | One-off repair buttons; the Station check actions cover the real need |
| Price Engine Overview tab | Merged into Fuel home (gauges, health) and Analytics (trend) | Third copy of the same numbers |
| Drawer Status dropdown | Replaced by the Verify / Merge / Close buttons | Skipped the checklist |
| Fake labels, demo panels, fixed charts, dead buttons (inventory §1–6) | Deleted | Not real |
| Bulk "Bulk link LATE LOG", radius select, Re-scan | Folded into the server's automatic check grouping | Staff shouldn't tune matching by hand |
| Drawer "Sync Master Pin" | Removed [R1.4] | Save already stores the dragged pin |
| Fuel hand-review rows in Places review (`/admin/review`) | Removed; those items live in Station checks [R5.4] | They carried company ids into Dominion |
| Fuel home "Sections" link cards | Removed | The Fuel tabs already open every page |
| Fuel home "Data quality" bars | Merged into Needs you and Data fixes | Third copy of the same counts, divided by a different total |
| Fuel home counts from two sources (`fleet_station_counts()` + `places.place`) | One source: `places.fuel_overview()` reads `places.place` only | Totals could disagree on one screen |
| Stations `canWrite = role === platform_owner`; Prices with no screen check | One check: `dominionCan()` with `fuel.view` / `fuel.check` / `fuel.settings` (§4) | Support saw buttons that failed |
| Browser-built CSV (caps at ~950 rows) | Server CSV `GET /admin/register/export` | Two exports, one broken |
| Drawer "Mark duplicate" (first nearby), bulk "Mark duplicate of…" (raw id prompt), Location "Merge into this" (marks only) | One Merge sheet that runs `merge_place` | Three half-merges that never moved aliases, prices or fills |
| Each Prices tab drawing its own header and tab bar; Analytics own slate look | One Fuel board + Fuel tabs on every page, one theme | Seven headers for one section |
| Prices status tabs Approved / Rejected | Approved = Published; rejected reports show on the station History tab with the reason | A third list of the same reports |
| Gas-card page names "JAA Gas Cards", "JAA card catalogue" | One name: "Gas-card programs" (menu, page, Fuel home) | Three names for one page |
| Browser prompts (GPS alias, mark duplicate id) | In-page fields and sheets | No browser pop-ups rule |
| Analytics "pin unchecked" link to `places-review` | Goes to Stations → Data fixes | Fixes live in one place |

**Improved** (not removed, made better): Refresh refetches for real; bulk Approve / Reject / Set grade is one server call, not one per row; every list filters and pages on the server; the Fills column sorts; the phone gets the reason box so bulk works there; the Verify button exists and runs the checklist; amenity save keeps rows it does not show; Published Parish, Export CSV and Open station work; Reset trust works; Gas-card Status, Edit and Delete are real; one freshness rule (Current / Due / Late); every reason has a word label; keyboard keys act only on the focused row.

**Rule (owner, 21 Dec):** anything redundant is removed and anything weak is improved, without asking; it is listed here. Now also in the factory playbook (Phase 2, Redundancy pass).

### 5.12 Old links

- `fuel-stations&tab=resolution-queue`, `fuel-silent-attach` and the `sub=` settings → Station checks.
- `fuel-price-engine` → Prices.
- `fuel-analytics` → Analytics.
- Every existing alias keeps working.
- Links that pointed at one item open that check (`/admin/station-checks/:id`), not just the list. Example: the Places review link built at `place_admin.ts:646` [R3.2].

## 6. Rules

1. **Only a verified station can approve a fuel fill.**
   - While the station is unchecked, the fill is **held**: no Approve, Reject still allowed.
   - The company's Approve and the auto-approve both refuse a fill with no verified station link, unless Roam has recorded "Not a fuel station" for it [R2.5, R2.7, R2.8].
2. **One Station check per spot.**
   - A new fill or report within 150 m of an open check joins that check; at 150 m or more it opens a new one. A fill claimed at a pending station joins that station's check.
   - Opening-or-joining happens in one database function under a lock, so two fills at once still make one check [R2.10].
3. **Every action closes the check and releases everything waiting on it:**
   - Closing and queueing the release happen in one transaction [R2.2].
   - Fills re-run the full auto-approve **against the station Roam picked**, not the driver's claim [R2.4].
   - Price reports re-run the price check.
   - Releasing twice changes nothing.
   - A release that fails is retried and never lost [R2.3].
4. **Verify always runs the checklist:** name, **brand**, pin inside Jamaica, pin checked or moved, no open duplicate nearby.
   - One database function, `places.verify_station`, is the only way to set `verified`.
   - Every path calls it: drawer, bulk, Add, Station check, Plug proposal approve.
   - No direct status writes, no `verify` flag [R2.11].
5. **Merge moves everything:** aliases, amenities, fill links, price reports and open checks go to the kept station. The other station becomes a duplicate.
6. **"Live price"** means `valid_until > now()` **and** not outdated. One function decides it, and every page uses that function.
7. **"No brand" means `brand_id` is blank.** "Independent" becomes a real brand that staff pick on purpose. The list stops showing "Independent" as a stand-in for a blank [R6.3].
8. **Dominion shows no customer data.** Pump photos are allowed as station evidence, through 10-minute links. Amounts, litres, names, companies, cars and cards are not. This holds for every Dominion endpoint that returns fuel data, not just Fuel pages [R5.4].
9. **Every master-data change needs a reason** and goes to the change log.
10. **Money:** no amounts change in this work. Holding, releasing, merging and "Not a fuel station" never change a fill's amount, litres or odometer. They never post to the ledger before Finalize.

## 7. Data

All new tables live in `places` (an exposed schema), so each one gets:
- RLS on, with no policies.
- `revoke all` from public, anon and authenticated; `grant` to service_role only.
- `revoke execute` on helper functions from public, anon and authenticated.
- A SQL test that asserts these grants.

This matches every existing `places` table (`20261028170000_places_phase1_schema.sql:522-530`) [R4.2].

- **`places.station_check`** [R4.1]:
  - `id uuid pk`
  - `why text not null check in (pending_station, outside_fence, no_station, gps_unclear, plug_pin)`
  - `place_id uuid null references places.place on delete restrict`
  - `lat, lng double not null`
  - `spread_m int not null default 0`
  - `first_seen, last_seen timestamptz not null`
  - `status text not null check in (open, closed)`
  - `resolution text null check in (linked, verified, added, not_a_station, withdrawn)`, required when closed
  - `resolved_place_id uuid null references places.place on delete restrict`
  - `resolved_by uuid`, `resolved_at timestamptz`
  - `reason text`, required when closed
  - **Indexes:** unique `(place_id) where status='open'`; `(status, last_seen desc)`; a lat/lng index for the 150 m search.
- **`places.station_check_item`** [R4.1, R4.6]:
  - `id uuid pk`
  - `check_id uuid not null references station_check on delete cascade`
  - `source text not null check in (fleet_fill, price_report, plug_pin, learnt_location, spatial_review)`
  - `ref_id text not null`. For old rows this is their legacy key.
  - `organization_id text null`. Used only by the release; never returned to Dominion.
  - `photo_key text null`. Never returned; only signed links are.
  - `created_at`, `released_at`, `withdrawn_at`
  - unique `(source, ref_id)`
  - index `(check_id)`, index `(released_at)`
  - This is also the **station → fills index** that is missing today.
- **`places.station_check_release`** (the job queue) [R2.3]:
  - `id pk`
  - `item_id not null unique references station_check_item`
  - `attempts int`, `next_attempt_at`, `locked_until`, `last_error`, `done_at`, `dead_at`
  - Rows are claimed with `FOR UPDATE SKIP LOCKED`.
  - The item's `released_at` is set only after its outcome is saved.
  - After 8 attempts the row is marked `dead_at` and counted on Fuel home under "Needs you".
- **Database functions** (security definer, service role only):
  - `places.open_or_join_station_check(...)`: takes an advisory lock keyed on the place, or on the pin's ~150 m grid cell, then finds the nearest open check or creates one [R2.10].
  - `places.resolve_station_check(id, resolution, place_id, reason, actor)`: closes the check and inserts its release rows **in one transaction**. The route calls only this [R2.2].
  - `places.verify_station(place_id, actor, reason)`: the single verify gate, with all 5 checks [R2.11].
- **`places.place`:** drop and recreate `place_status_check` to add `not_a_station`. Every status label and filter is updated, and there is a test for each allowed status plus one unknown status that must be refused [R4.3].
- **One function `places.price_is_live(price_current)`**, used by `station_list_row`, `fuel_overview` and `price_engine_overview`.
- **`places.brand`:** add "Independent". `station_list_row.no_brand` stays `brand_id is null`. The UI stand-in "Independent" (e.g. `RegisterTable.tsx:77`) is removed [R6.3].
- **`fuel.gas_card_program`** [R4.4]:
  - Keeps the full current record: `id`, `code`, `display_name`, `mode`, `organization_id` (nullable; set for self-serve), `card_fee_to_fleet` (nullable), `status`, `created_at`, `updated_at`.
  - Same grants rule as above.
  - Copied once from the key-value rows `jaa_program:*`.
  - In the same slice, `/jaa-programs` (read by Fleet), `fuel_card_programs.ts` and `fuel_jaa_account_routes.ts` all switch to reading the table.
  - The key-value rows are removed one release later.
- **Backfill** (repeatable):
  - **Fills:** chosen by their **station evidence** (`locationStatus`, `stationResolution`, missing or unverified station link), not by the English problem text [R4.5].
    - Each one is put in a check.
    - In the same transaction it gets `stationGateHold=true` and `holdReason` [R2.6].
    - Includes fills that never went through auto-approve (card or manual).
  - **Price reports:** every `waiting_place` report.
  - **Old rows:** every open `learnt_location:` and spatial-review row becomes an item, keyed by its legacy key, and the legacy row is marked migrated [R4.6].
- **SQL checks** (`supabase/tests/station_check_checks.sql`):
  - No open check without an item.
  - No item in two checks.
  - No verified place that fails the checklist.
  - Live-price counts are equal across the 3 views.
  - The grants are as above.

## 8. Server

### 8.1 Fleet (`_fleet-server`)

- **Auto-approve** (`fuel_auto_approve.ts`) [R2.4, R2.8]:
  - Takes an optional **resolved station** argument. When it is given, both the problem check and the link step use it. `driverClaim` is used only when no resolved station is given.
  - When the station is **any** failing check:
    1. Run the GPS matcher first. In Kenny's case the photo-read path never ran it.
    2. A verified station inside its fence: link it and carry on.
    3. Otherwise: set `stationGateHold` and `holdReason` (the stored reason code), and call `open_or_join_station_check`.
- **The Approve link** (`fuel_photo_reader_routes.ts:206-207`, `linkApprovedFillStation`): accepts a station resolved by Roam as well as `driver_claim` [R2.4].
- **`approveRefusal`** (`fuel_review_guards.ts`): refuses any fuel approval without a verified station link or a recorded `not_a_station` outcome. Both `/expenses/approve` and auto-approve go through it [R2.5].
- **`/expenses/reject`:** allowed on a held fill, with a reason. It marks the fill's item `withdrawn_at`. When the check's last item goes, the check closes as `withdrawn` [R2.9].
- **Matcher** (`fuel_station_match.ts`): also looks at **pending** stations, but only to pick which check a fill joins. Never to link or approve.
- **Release** (new `station_check_release.ts`, route `POST /fuel/station-check-release/run`) [R2.1, R2.3]:
  - Claims due rows.
  - For each fleet fill: clears the hold, then runs auto-approve with the resolved station (or with `not_a_station`).
  - For each price report: runs `price_engine_check`.
  - It replaces `releaseHeldTransaction`, which is deleted.
- **Cron** [R2.1]:
  - Add `"station-check-release"` to the `JOBS` map in `fleet-fuel-cron/index.ts`.
  - Add a `cron.schedule` migration that runs it every minute with the cron secret.
  - All of this ships in S1.

### 8.2 Explorer (Dominion)

All routes are guarded as in §4: database role, `fuel.view` for reads, `fuel.check` / `fuel.settings` for changes, refusals are 403.

- **Station checks:**
  - `GET /admin/station-checks` (filters, paging of 50, counts).
  - `GET /admin/station-checks/:id`: spot, nearby stations, signed photo links valid 10 minutes, counts. Each view is written to the audit log [R5.5].
  - `POST /admin/station-checks/:id/link | verify | add | not-a-station`, reason required. Each calls `resolve_station_check` only.
  - `POST /admin/station-checks/:id/clear-hand-review` [R1.1].
- **Verify:** `places.verify_station` is the only way. `savePlace` loses its `verify` flag; bulk verify and the Plug proposal approve (`explorer/index.ts:1006-1013`) call the function; `PATCH` refuses status changes [R2.11].
- **Merge:** `POST /admin/register/:id/merge` gets the extra moves from Rule 5. The drawer and bulk Merge use it.
- **Register list:** `GET /admin/register` accepts the `fill_count` sort. The CSV route `GET /admin/register/export` is used.
- **`/admin/review`:** no longer returns fuel hand-review rows. Links to a check use its id [R5.4, R3.2].
- **Prices:**
  - A `waiting_place` filter.
  - Filters and paging on the server.
  - Reporter shown as a short code.
  - No amount or litres in any response.
  - `POST /admin/prices/reporters/:key/reset-trust`.
- **Gas-card programs:** list, add, edit, pause, delete. Fleet's `/jaa-programs` stays and reads the same table [R4.4].

### 8.3 Old Resolution Queue code: callers and when it goes [R3.1, R5.1]

The full caller table is in the [review §3](dominion-fuel-revamp-review.md#3-callers-before-retirement). In short:
- Every live caller is `packages/platform-ops-ui` (ResolutionQueueTab, UnresolvedStopsTab, SpatialReviewTab, LearntLocationsTab, EvidenceInboxTab, useLearntVerifyModal, PlacesInbox, `stationOpsApi`), mounted only by `apps/admin` (StationDatabasePage, PlacesPage).
- Silent Attach is only in `apps/admin`.
- Fleet and Driver hold unused copies of the API wrappers (`apps/fleet/src/services/api.ts:2511-2636`, `apps/driver/src/services/api.ts:1460-1604`).

**In S1, together with the new Station checks screen:**
- Remove these server route registrations: delete fills, spatial delete, learnt delete, evidence gate-held delete, silent attach, autoheal, re-heal. This closes analyst access to the hard deletes.
- Remove the Resolution Queue mount, the `stationOpsApi` methods and the dead Fleet/Driver wrappers.
- S6 only sweeps code that is already dead.

### 8.4 Tests

- A Deno test for every route and rule above.
- A **recursive forbidden-key and forbidden-value test** (organisation, driver, vehicle, card, amount, litres, storage paths) on **every** Dominion endpoint that returns fuel data, including `/admin/review` [R7.8].

## 9. Edge cases

- **Two fills, two companies, same new station:** one check. Releasing it releases both, and each company sees only its own fill.
- **Station demoted after fills were linked:** the linked fills stay approved. New fills open a check.
- **A fill retaken or corrected in Fleet while held:** its item follows the same fill id.
- **A fill rejected by its company while held:** its item is withdrawn. A check whose last item goes closes as `withdrawn`.
- **Release fails partway** (time-out): the row is retried on its next due time. Items already released are skipped. After 8 failures the row goes dead and Fuel home shows it.
- **The driver had left the station** (`left_station`): not a station problem. It goes to the customer as it does today.
- **No GPS and no claim:** check reason `gps_unclear`, pinned at the company's last known fill spot. If there is none, the check has no pin and the sheet says "No location: link it to a station by hand".
- **Merge target has its own open check:** the two checks merge into one.
- **Offline phone with an old station list:** a claim at a station that has since been demoted becomes a `pending_station` check, not an error.
- **Time zone:** ages and "first seen" are shown in America/Jamaica.
- **Large volumes:** checks are paged at 50. No full scans of `transaction:%`; the item table is the index.
- **No permission:** 403 with plain words, and the button is hidden on screen.
- **Demoted staff member:** their role is read from the database on every call, so the lost rights apply at once.

## 10. Done tests

1. A photo fill at a pending station is held. Fleet shows "Roam is checking this station" with Reject only. Dominion shows 1 open check.
2. A photo fill 252 m from a verified station whose fence is 150 m opens an "outside fence" check. It is never left in "Ready to approve".
3. "It's this station" with "add as alias" releases the fill, and the fill approves itself when its other checks pass.
4. A released fill with another problem (e.g. an odometer jump) lands in Fleet's Ready list with only that reason.
5. "Not a fuel station" sends the fill back with "Roam couldn't match this fill to a station", and Fleet's Approve and Reject work.
6. Releasing the same check twice changes nothing the second time.
7. Two companies' fills at one spot form one check, and each company sees only its own fill.
8. Verify is refused while any checklist item is missing. Tested once per item: name, **brand**, pin in Jamaica, pin checked, duplicate nearby. The sheet names the missing item.
9. No path other than `places.verify_station` can set `verified`. Tested on: PATCH, savePlace, bulk, Add, Station check, Plug proposal approve.
10. Merge moves aliases, amenities, fill links, price reports and open checks. The dropped station shows as a duplicate.
11. Live prices are the same number on Fuel home, Stations and Prices (SQL check).
12. Stations with a blank brand are counted as "No brand". Once given the Independent brand, they are not.
13. Sorting by Fills works.
14. The Waiting on station tab lists every `waiting_place` report. Verifying its station moves the report into the price check.
15. The A, R, N and G keys do nothing when no row has focus.
16. Published Export CSV downloads every published row.
17. Reset trust sets trust back to the base value and writes the change log.
18. No Dominion endpoint that returns fuel data includes a forbidden key or value at any depth. This includes `/admin/review` and the check detail (recursive test).
19. Support can run Station checks but gets 403 on Price Engine settings, and the screen hides that tab.
20. Analyst sees everything with no write buttons, **and every direct Analyst write call returns 403**.
21. Every page shows working loading, empty, error, no-match and offline states, on phone 393×852 and desktop 1440×900, in light and dark.
22. No fake label from the inventory remains (`rg` check in the Playwright run).
23. Old links (`tab=resolution-queue`, `fuel-silent-attach`, `fuel-price-engine`) open the new pages. The Places review link opens the exact check.
24. The backfill opens a check for the test copy's seeded copy of Kenny's fill, **puts it on hold, and Fleet shows no Approve for it**.
25. Gas-card programs: add, edit, pause and delete (only when unused) work. The old key-value data, including company and card fee, shows in the new table. Fleet's `/jaa-programs` still returns the same programs.
26. **Failed release:** force a failure after close and before save. The fill stays held and its item stays retryable. A run of the cron job then produces exactly one approval and one fuel entry [R7.1].
27. **Dead release:** after 8 failures the row is dead and Fuel home shows it [R7.1].
28. **Station plus odometer:** the fill is held with no Approve. After release it shows only the odometer reason [R7.2].
29. **A direct `/expenses/approve` with no verified station link returns 409** [R7.2].
30. **A held fill can be rejected.** Its check closes as `withdrawn` when it was the last item [R7.2, R2.9].
31. **Every write path asks for a reason and writes the change log:** Add, edit, verify, merge, close, not-a-station, pin, alias, gas-card add/edit/pause/delete, reset trust, settings [R7.3].
32. **Money unchanged:** amount, litres and odometer are identical before and after hold, release, merge and not-a-station, and there is no ledger posting before Finalize [R7.4].
33. **Live-price boundaries:** a future `valid_until` with `outdated=true` is not live, an expired `valid_until` with `outdated=false` is not live, and only both conditions together count as live [R7.5].
34. **Grouping distance:** a fill 149 m from an open check joins it. At 150 m and at 151 m it opens a new check. A pending-station claim joins that station's check. A price report shares the release [R7.7].
35. **Each action end to end** (link + alias, link + widen fence, link + move pin, verify, add new, not-a-station, clear hand review) gives the right fill and report counts [R7.7].
36. **Two fills arriving at the same moment** at a spot with no check make exactly one check [R2.10].
37. Demoted station: fills already linked stay approved, and a new fill opens a check [R7.6].
38. A fill retaken or corrected while held keeps its item [R7.6].
39. `left_station` goes to the customer, and no check is made [R7.6].
40. No GPS and no claim: the check is `gps_unclear`, with or without a pin as §9 says [R7.6].
41. Merging two stations that each have an open check leaves one check [R7.6].
42. A claim from an offline phone at a demoted station becomes a `pending_station` check [R7.6].
43. Ages are shown in Jamaica time across midnight UTC [R7.6].
44. The Station checks list pages at 50 and never scans `transaction:%` (checked from the query log) [R7.6].
45. A staff member demoted in the database loses the right on their next call, without signing in again [R5.2].
46. Fleet's held card turns into the released card within 30 seconds without a reload [R2.12].
47. The new tables and functions have no grants to anon or authenticated (SQL check) [R4.2].
48. `not_a_station` saves, and an unknown status is refused [R4.3].
49. Reload and Back keep each page's tab, filters, sort, page and open item [R1.5].

## 11. Findings (one fix each)

1. **Auto-approve doesn't hold station fills.** Fix: hold whenever the station is any failing check, and open or join a Station check (§8.1).
2. **The photo-read path never runs the GPS matcher** (Kenny's fill has GPS and no match). Fix: run it before the station check.
3. **The matcher never considers pending stations,** so the check can't name them. Fix: include them for check grouping only.
4. **Nothing finds a station's fills without a full key-value scan.** Fix: the `station_check_item` table.
5. **Verifying in Dominion never releases fills.** Fix: `resolve_station_check` plus the release queue and cron (§7, §8.1).
6. **5 verify paths, and none checks brand.** Fix: `places.verify_station` as the single gate.
7. **Merge doesn't merge.** Fix: use `merge_place` plus the Rule 5 moves.
8. **`waiting_place` reports are invisible.** Fix: the Waiting on station tab and the Station check link.
9. **"Live" means two things.** Fix: `places.price_is_live()` everywhere.
10. **Station totals come from 3 sources.** Fix: every count reads `station_list_row`.
11. **65 stations have no brand,** and the screen covers it up with the word "Independent". Fix: a real Independent brand picked in Data fixes, and no stand-in word [R6.3].
12. **71 pending stations carry registry names.** Fix: the Data fixes → Registry names queue, with a suggested name.
13. **58 of the 60 verified stations have unchecked pins.** Fix: the Pins queue, verified and busiest first. This is the first data job after S1.
14. **Fills Telemetry sort breaks the page.** Fix: add `fill_count` to the server's sorts.
15. **The reason box is hidden on phones,** so bulk actions are blocked. Fix: Select mode with a reason sheet.
16. **Bulk Verify ignores the "blocked" list.** Fix: show the blocked stations and why.
17. **Any mouse release moves the pin.** Fix: the pin moves only by dragging it.
18. **Saving amenities can drop `fuel_pump`.** Fix: keep facilities that aren't shown as toggles.
19. **Browser prompts** (duplicate id, alias). Fix: in-app sheets.
20. **The guards trust the token** (`requireOwner` entirely; `requirePlatformAdmin` for the role). Fix: the database role, `dominionCan`, 403 [R5.2].
21. **Resolution Queue writes are open to analysts, including hard deletes of customer fills.** Fix: remove those routes in S1 [R5.1].
22. **Customer data in Dominion** (Unresolved stops, Review, Reporters, Gas cards, `/admin/review`). Fix: Rule 8 and the recursive strip test.
23. **Price Review keys act on the first row.** Fix: keys act on the focused row only.
24. **Published: Export CSV is dead, Parish is always "—", the sparkline is fake and Open place is broken.** Fix: wire up all four.
25. **Reporters' "Reset trust" is dead; "Weekly flag rate" is really all-time.** Fix: a real reset route and the label "Rejected (all time)".
26. **Settings has fake boxes and a fixed example.** Fix: remove the boxes and base the example on today's benchmark.
27. **Refineries' demo panel is always on.** Fix: delete it.
28. **Freshness words and rules differ** ("Late" vs "stale"; 8 days vs Thursday). Fix: one freshness rule and the words Current / Due / Late.
29. **Gas-card programs live in the key-value store and Status is fixed.** Fix: a real table with the full record, plus status and edit/delete [R4.4].
30. **One page has three names.** Fix: "Gas-card programs" everywhere.
31. **Fuel home's refinery-sync row is hard-coded.** Fix: show it only when the latest week is Late, with the real date.
32. **There are no tests for the Resolution Queue code.** Fix: it is replaced; Station checks get Deno tests and Playwright scenarios.
33. **No job runs the release.** Fix: the cron job and its schedule in S1 [R2.1].
34. **Closing a check and queueing its release could split.** Fix: one transaction in `resolve_station_check` [R2.2].
35. **Release rows could be claimed twice or fail forever.** Fix: a lease, a retry cap and a dead state [R2.3].
36. **The release would still test the driver's claim.** Fix: pass the resolved station into auto-approve and the link step [R2.4].
37. **A company can approve a fill with no station.** Fix: `approveRefusal` requires a verified link or `not_a_station` [R2.5].
38. **The backfill wouldn't hold fills.** Fix: set the hold in the same transaction [R2.6].
39. **A held fill can't be rejected.** Fix: Reject allowed while held; the check closes as `withdrawn` [R2.9].
40. **Two fills at once could make two checks.** Fix: the lock in `open_or_join_station_check` [R2.10].
41. **Fleet's queue never refreshes.** Fix: refresh on focus and on reconnect, and every 30 s while a fill is held [R2.12].
42. **New tables had no RLS or grants planned.** Fix: §7 grants rule plus a SQL check [R4.2].
43. **`not_a_station` breaks the live status constraint.** Fix: recreate the constraint, plus a test [R4.3].
44. **The backfill relied on English text.** Fix: select by station evidence [R4.5].
45. **Learnt and spatial rows had no item type.** Fix: two new sources, keyed by legacy key [R4.6].
46. **There was no read right for analysts.** Fix: `fuel.view` [R5.3].
47. **Pump photos had no access rule.** Fix: 10-minute signed R2 links, view audit, deletion with the fill's evidence [R5.5].
48. **Several items had no home** (hand review, evidence, 30-day reasons, Sync Master Pin, address state). Fix: §5 additions [R1.1–R1.5].

## 12. Out of scope

- **Fuel Brain** (Engines). It is a separate revamp; its fake panels are noted in the inventory §7.
- **The Driver app's station picker.** It already offers verified stations only.
- **Plug's public station pages.** They only read `public_place`.
- **Toll Brain and Matching Brain.**
- **Fleet's Review Queue look.** Only the held/released behaviour changes.

## 13. Owner decides (playbook points)

1. The theme concept (§2). Done: A, the control room, with its own fuel colours (21 Dec).
2. Done: the Dominion delete-fill buttons and the Silent Attach repair buttons are removed, and so is everything else redundant (§5.11; owner said yes, 21 Dec).
3. Going live: S1 first, then the rest when it's built and checked.

## 14. Build order (slices)

| Slice | What | Needs drawings? |
|---|---|---|
| **S1** | Station check flow: data (§7 tables, functions, grants, backfill), Fleet server (hold, matcher, approve guard, reject-while-held, release, cron), Fleet queue refresh, the Dominion Station checks page and its routes, plus removing the old Resolution Queue routes and mount (§8.3). The page uses the existing `dominion-aurora` kit and is restyled in S3 if the concept changes it. | Only the Station checks screens |
| S2 | One guard, one live-price rule, one station count, the merge fix, the verify fix, the customer-data strip (server only) | No |
| S3 | Shared Fuel kit (header, tabs, states, grade colours), then Fuel home and Stations, including the sheet, Verify, Merge, Add and Data fixes | Yes |
| S4 | Prices (5 tabs) | Yes |
| S5 | Refineries, Analytics, Gas-card programs | Yes |
| S6 | Sweep: delete the retired Resolution Queue code and routes, and fix the old links | No |

Each slice: Data → Server → Screens → Tests; scenarios on the test copy; `/code-review`; owner check on the preview port.

## 15. Build checklist

Written in Phase 5, from the approved Stitch export.

### 15.1 S1 Station checks: every drawing (export of 21 Dec 2026, Downloads `stitch_dominion_fuel_control_room` DESKTOP and PHONE)

| # | Screen | Desktop drawing | Phone drawing | Built as |
|---|---|---|---|---|
| 1 | Station checks list: dark board (4 counts with meters), Fuel tabs, why chips + sort, rows with map thumbnail, name, place, why/fills/reports/GPS chips, first seen, chevron | `station_checks_dispatch_board` | `station_checks` (sort select + filter button) | StationChecksPage |
| 2 | Check open: name, place, chips, map (spot, station, fence ring, distance), nearby stations, pump photo, actions | `station_check_open_near_buds_service_station` (side sheet) | `station_check_near_buds_service_station` (full screen, back + ⋯, sticky "It's this station" + ⋯) | CheckSheet |
| 3 | Link to a station: radio cards (nearby + Search all stations), Also (alias / widen fence to N m / move pin), Reason, "Link and release N fill(s)" | `it_s_this_station_link_sheet` (centred) | `it_s_this_station_bottom_sheet` | ActionSheet link |
| 4 | Not a fuel station?: icon, "No station match for N fills at …", warning box, Reason, Close check / Cancel | `not_a_fuel_station` | `not_a_fuel_station_bottom_sheet` | ActionSheet not-a-station |
| 5 | Verify station: steps Check → Reason → Done, checklist (Name, Brand, Pin inside Jamaica, Pin checked, No duplicate nearby) with Fix, "N items left", "On verify: N fills and N price reports are released" | `verify_a_station_checklist_ticket` (side sheet) | `verify_a_station_full_screen_ticket` | ActionSheet verify |
| 6 | Add station: steps Where → What → Check, selected location + "No station within 150 m", Name / Brand / Parish (from the map), readiness checklist, Reason | `add_station_one_ticket` (side sheet) | `add_station_step_1_where`, `_2_what`, `_3_check` | ActionSheet add |
| 7 | Filter sheet (why + sort) on phone | — | pattern from `station_filter_sheet` | FilterSheet |
| 8 | Shared states: all clear, couldn't load, loading, no match, offline | `shared_state_*` | `shared_state_*` | StationChecksPage states |

Not S1 (later slices): every other folder in the export (Fuel home, Stations, Prices, Refineries, Analytics, Gas-card programs, Data fixes, Merge, Plug pins, Sync archive).

Kept from the plan, not the drawing (drawings never add facts or break a rule):
- Phone add station step 1 shows a Plus code box and address Find; S1 keeps the check's own spot (Move pin on the map only) because the plan adds the station where the fills were.
- "Save as pending" (Add station) is not in S1: a check is only closed by a verified answer (Rule 1). Comes with S2 Stations.
- The phone Fuel bottom bar (Home / Stations / Checks / Prices) in the shared-state drawings is not used: the main Station checks phone drawing uses the same Fuel tab row as desktop. One Fuel menu, no second navigation.
- Rows show the waiting counts and the place, never a driver, company, car or amount (Rule 8).

## 16. Stitch prompts and screen count

- **Written 21 Dec 2026:**
  - Desktop: `docs/stitch/fuel-control-room-dominion-web-prompt.txt`, **37 screens**.
  - Phone: `docs/stitch/fuel-control-room-dominion-phone-prompt.txt`, **39 screens**. The phone has 2 extra because Add station becomes 3 full-screen steps and it has its own filter sheet; no-match and offline share one drawing.
  - **76 in total.**
- **Batches** (each file says the same):
  1. Screens 1–5: Station checks, the S1 slice.
  2. Fuel home and Stations.
  3. The rest.
- **Each prompt pastes the `dominion-fuel-depot` colours.** It also says to start a **new** Stitch project, so the Vehicles violet design system is not inherited.
- **Checked:** screen numbers run with no gaps, no cross-references between screens, no bare `$`, and no driver, company, car or amount anywhere. Weekdays are checked for Dec 2026 (Mon 21 Dec is today in the sample data).
