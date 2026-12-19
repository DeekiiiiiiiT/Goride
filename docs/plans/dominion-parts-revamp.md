# Dominion Parts database revamp: plan

## Where we stopped

**19 Dec — free Playwright check added:** `pnpm check:parts` (config `playwright.dominion-parts-check.config.ts`, scenarios `e2e/dominion-parts-scenarios.spec.ts`, sign-in `e2e/dominionTestcopySignIn.ts`, which types the 6-digit code itself). 32 scenarios × phone + desktop: **60 of 64 pass, 0 fail**; 4 skipped because the test copy has no problems and no found-by-Roam rows yet (seed gap). It found and I fixed: icon names printed as words on part tiles, pills/breadcrumbs/copy button under 44px, code-style text (Part types "AP13" breadcrumb, typewriter fonts), All parts no-match state. `PartsDatabaseStates.tsx` (unused) deleted. Point it at this copy with `DOMINION_URL=http://127.0.0.1:3002`. Still to do: rewrite the old e2e specs listed below, /code-review, owner check.

**19 Dec (later) — old tests + code review done.** Old CI specs updated to the new screens and all pass on a CI-style build: parts-auto-match-stitch (AM-S2/AM-S4 rewritten for part page + part sheet), dominion-find-parts-visual (rewritten: home, old links, All parts), dominion-research-engine (site ⋯ menu, close Test panel), parts-import-stitch (Bulk upload card; PI6 = empty Import history). Deleted (tested removed screens and saved pictures into the repo): add-a-part-stitch, add-a-part-done, capture-am-screens, roomy-brakes-trust. Local runs of the old capture specs now write pictures to test-results, only CI writes docs/stitch. Code review: 6 findings, 5 fixed (ongoing-model years on Find parts, auto code only for the test owner + one retry, All parts clear-button wording, 20,000-car cap warning, pictures). Skipped: real-database save scenarios (roomy-brakes-trust covered them) — they write to the shared test copy, so they need their own run when no other session uses it. Results: check:parts 60/64 (4 skipped, seed gap), CI Dominion specs 38/38, CI admin specs 28 + 6 Fleet-only skipped. Next: owner checks port 3002.

**19 Dec — Roomy drive names.** Owner saw only "FWD" Roomys on the test copy. Live has 6 Roomy versions spelled FF / 2WD / 4WD (FF and 2WD both = front drive). Fixes: testcopy_parts.sql adds live's 4 missing Roomys (2WD turbo 1KR-VET ×2, 4WD M910A ×2; loaded into the running test copy); Find parts and Edit a part now show one plain drive name (`driveName` in find/findShared.ts: FF/FWD/2WD → 2WD, FR/RWD → 2WD (rear), 4WD/AWD/4x4 → 4WD) and the engine code on versions (`engineLine`). Live data unchanged. check:parts now 64 of 68 pass (4 skipped, seed gap).

**19 Dec — car page chapters BUILT from Stitch (desktop + phone, 3 screens each; drawings in Downloads/stitch_dominion_car_parts_catalogue desktop + stitch_roam_dominion_parts_catalogue PHONE).** `find/CarPage.tsx` rewritten: 4 chapters (`find/carChapters.ts`, sorted by area name, unknown → Body & cabin; address keeps a chapter as `area=ch:<key>`), area picture cards, chapter view, area view with Front/Rear/Needs checking pills, search inside, Show all, phone chapter chips + one-line car card + sticky Add button; By problem and whole-car search kept. Kept the stacked fact chips (desktop Brakes drawing drifted to one-line pills); no Country/Doors/Also-sold chips (no such data). Side-by-side done with Playwright pictures (deleted). check:parts 76 of 76, vitest 181 of 181, tsc 0.

**19 Dec — catalogue drawings kept and shown (owner).** Saved pages already kept their drawings, but deleted them after 30 days (first deletions due 26 Dec on live: 90 + 35 drawings). Migration `20261219230419_keep_catalogue_drawings` (trigger forces delete_after = infinity on both drawing tables; paste file `docs/keep_catalogue_drawings_LIVE_apply.sql`, NOT on live yet). New staff-only routes `admin/part-drawings` (list by part ids, bytes from the private bucket; 404 on an old server = no drawings) in `_fleet-server/part_drawing_routes.ts` (6 Deno tests). Part page picture spot = `find/PartDrawingCard.tsx` (drawing, "On the drawing: <callout>", 1 of N, large view; area icon when none). Dominion only, never Fleet/Plug (maker's drawing). check:parts 70 of 70; vitest 162 of 162; tsc 0. Gap: the test copy has no drawings or R2, so the "drawing shown" path is covered by unit tests only.

**19 Dec — seed gap closed: check:parts 68 of 68.** testcopy_parts.sql now also adds 3 problems (2 showing, 1 hidden), a found-by-Roam pads group (Daihatsu + NiBK) matched by factory number on 4 Roomys, and switches `parts_auto_match_enabled` on (it is on in live, was off in the test copy, so every found-by-Roam row was hidden). Loaded into the running test copy.
- **19 Dec 2026:** Phases 0–3 are done.
  - Worktree `C:/Roam/goride-dominion-parts-revamp`, branch `dominion-parts-revamp`.
  - Inventory written: [dominion-parts-revamp-inventory.md](dominion-parts-revamp-inventory.md).
  - The Dominion theme file is `dominion-aurora` (factory `libraries/design/themes/dominion-aurora.json`). It passes the check, and its tokens are exported to `docs/app-pack/themes/dominion-aurora/`.
  - Stitch prompts written:
    - `docs/stitch/parts-database-dominion-web-prompt.txt` (desktop, 54 screens)
    - `docs/stitch/parts-database-dominion-phone-prompt.txt` (phone, 54 screens)
  - DSH second opinion: [dominion-parts-revamp-review.md](dominion-parts-revamp-review.md). All 25 findings were checked against the code and fixed in this plan and both prompts. Each prompt's FOR CLAUDE section has a "REVIEW FIXES" list.
- **19 Dec 2026, later (Phase 4, drawing):**
  - **Desktop drawn.** The owner exported it to `C:/Users/deeki/Downloads/stitch_roam_dominion_parts_database/stitch_roam_dominion_parts_database/`. It has 55 folders: the 54 screens (each with `code.html` and `screen.png`) plus `dominion_aurora` (the design system). Every screen in the web prompt has a folder. Nobody has checked the screens yet.
  - **Phone:** the owner is still drawing it. They will give the folder path or link when it's done.
- **19 Dec 2026, Phase 5 check done:** all 108 drawings checked (phone came as two exports: `stitch_roam_dominion_parts_showroom` = 1–23, `stitch_roam_dominion_parts_database (PART 2` = 24–54). Result and paste-ready fixes: [dominion-parts-revamp-stitch-fixes.md](dominion-parts-revamp-stitch-fixes.md). Part A (frame, chip colours, dimmed backgrounds…) = builder handles; Part B = 21 desktop + 19 phone Stitch asks. Part B redone (phone 19, desktop 21).
  - **Phone redo checked (19 Dec):** all 19 in `Downloads/stitch_roam_dominion_parts_database redo phone/stitch_roam_dominion_parts_database` pass (frame fixed, no cart/garage, links now buttons, made-up text gone). Left for the builder (Part A): the tab pill names on All parts, Problems and Trusted sources; coral "91 need checking" on some; violet "Showing" chips; prices in the dimmed page behind Paste several numbers. Next: desktop redo (21).
  - **Desktop redo checked (19 Dec):** `Downloads/stitch_dominion_parts_showroom desktop again/stitch_dominion_parts_showroom` (23 drawings). All fixes landed except the number rows on Screens 7/8: brand and number squashed ("Toyo", "Bremb", "BP2556…"). Owner: the builder fixes Screen 7's rows (two lines), no more Stitch. Screens 4, 13, 14, 39 show serif and are cut off in the picture only; the code is Inter at 1440 px with the right buttons. Frame drift again on later screens (made-up tabs "Fitment rules", "Imports"…) = builder (Part A).
- **19 Dec 2026, build slice 1 (not committed):** kit (`parts-database/kit/pdbKit.tsx` + `pdb.css`, theme tokens, light + dark), frame (`PartsFrame.tsx`: five tabs, one "need checking" button), Find parts screens 1–9 + 54 (`parts-database/find/*`), server `vehicle-options` (no 500 cap, `cars=1` summary). Old Find parts files deleted. Part sheet / Why it fits still use the old drawers (slice 2). All parts, Add parts, Problems, Trusted sources still old look inside the new frame. Type check 0 errors. Preview: http://127.0.0.1:3002/?page=parts-catalog (test copy; build with `--minify false`, esbuild minify hits "Access is denied" in this worktree). Fake parts added 19 Dec: `supabase/seeds/testcopy_parts.sql` (in config.toml seed list; loaded into the running test copy): 10 numbers on both Roomy versions (front pads ×3, front disc ×2, rear shoes, oil filter ×2, air filter, rear shock; 2 need checking). No "Found by Roam" fits yet. Test copy edge functions run from the main folder, so the new server summary isn't there yet. Slice 2 built 19 Dec: `part-sheet/PartSheet.tsx` (F6, used by Find parts and All parts; old PartDetailDrawer + FullDatabaseDrawer deleted), `part-sheet/WhyItFitsSheet.tsx` (F7, Keep/Remove with a note), `RemoveFromCarDialog` (F8, no window.prompt). Old e2e specs that use `.find-parts-sheet` (capture-am-screens, parts-auto-match-stitch, roomy-brakes-trust) need new locators in the scenario pass. Slice 3 built 19 Dec: All parts list + filters + quick chips + phone filter sheet (P1; summary bar, SCHEMA/latency/catalog-notice chips removed; window.confirm → ConfirmDanger), car family editor (P3, family passed in, F-11), size-based part editor (P4, hooks order + close on save, F-10), `full-database/RawTables.tsx` (P5; `ImportAdvancedTab.tsx` deleted). P2 built 19 Dec: `AddPartDialog.tsx` is now the one-scroll Edit a part dialog; server `parts/group/:id` falls back to the first car the part is on when no car is picked (F-09; not checked on the test copy, its server runs from the main folder; deno tests not run). All parts "Add a part" now opens the Add parts tab. Add parts + Bulk upload built 19 Dec (rows 18–41): new home A1 (4 cards, Recently added with loading/error/empty, Open → All parts search, undo asks first); catalogue flow has one violet step bar (The page · Cars · Parts · Check and save), desktop right-hand summary, sticky phone bottom bar, kit pop-ups for leave / undo / trust site / part number help / paste numbers / ask for a part type; F-16 (Part types hooks), F-17 (Extend: empty brand + maker chips, "Couldn't check. Try again."), F-18 (fluid: one save button), F-19 (Done → real undo dialog), F-20 (dead import buttons gone); Part types decline asks for a reason. Bulk upload all plain words, fake chips removed, phone cards. Old one-part wizard, gallery, plain-words drawer, position catalogue and 26 unused helpers deleted (F-25 part). F-21 trust dialog not yet shared with T2 (do with Trusted sources). e2e/parts-import-stitch.spec.ts wording updated; add-a-part-stitch.spec.ts still targets deleted gallery/wizard and must be rewritten. Problems built 19 Dec (rows 42–43, F-22): search, All / Showing / Hidden pills, rows with area + ranked part chips, sheet with move up/down/remove, Add a part, "Show this problem" switch that saves, required reason, Undo my changes, loading/error/empty. Shared states S1–S5 built as kit parts in `kit/pdbKit.tsx` (LoadingTiles, CouldNotLoad, NoMatch, NotAllowed, ConfirmDanger), not a separate PartsDatabaseStates.tsx; no window.confirm/prompt and no full page reloads left in parts-database. Trusted sources built 19 Dec (rows 44–48): TrustedSitesScreen restyled; new AddTrustedSiteDialog.tsx (T2) and LookupRulesSheet.tsx (T3–T5); "Recipes" → "Lookup rules"; maker rename/remove moved into the site ⋯ menu and Remove maker asks first (F-21). Add parts step 1 keeps its own trust dialog (kit look, same server call) because it also refreshes the page's trust after saving. ALL 54 ROWS BUILT. Next: (1) rewrite old e2e specs — add-a-part-stitch.spec.ts (targets deleted wizard), capture-am-screens / parts-auto-match-stitch / roomy-brakes-trust (.find-parts-sheet, old trust names, lines 264–286), dominion-research-engine.spec.ts:813/815 (open site-menu first) and :839 (close Test dialog first), dominion-find-parts-visual; (2) full scenario list run on the test copy with "N of M pass"; (3) /code-review and fixes; (4) owner checks port 3002. (part sheet, why it fits, remove dialog), then All parts. Old e2e `dominion-find-parts-visual.spec.ts` targets the old screens: rewrite.
- **19 Dec 2026: drawings APPROVED by the owner.** Build checklist written (§14). **Next:** build in this worktree from §14, row by row; run on one port (3002/3003/3004) and give the owner the link.
- **Old Phase 5 steps (done):**
  1. Check every desktop screen against the web prompt and this plan. Use the screen check recipe and the ui-designer skill.
     - Look for: anything missing, made-up badges or codes, car or people pictures, jargon, the wrong colours (theme dominion-aurora), buttons that look like links.
     - List the fixes the owner should ask Stitch for, one screen at a time.
  2. Do the same for the phone export when it arrives.
  3. Write the build checklist (§ build checklist) from the approved drawings, then round 2 of this plan.
  4. Build in this worktree only. Run the app on one port (3002/3003/3004) and give the owner the link.
- **No code is changed yet. Nothing is committed** (the plan, inventory, review, prompts and theme tokens are all uncommitted in this worktree). No preview link yet.

## 1. Goal
Anyone, even a non-mechanic, can find every part that fits a car, see why it fits, and fix or add parts in Dominion, in a few taps.

- **Who:** the platform owner (all actions) and Dominion staff (look only, plus the actions the server allows them). Desktop first, and it also works on a phone.
- **What it removes:** today's section was built while learning. It has 5 different step bars, 40+ pieces of fake or jargon text (LIVE CLUSTER, ISO-3779, TIER 1–5, Cluster Node, SCHEMA, INDEX … FITMENTS), 10 dead buttons, 2 copies of the part drawer, 2 browser pop-ups and 6 known bugs.
- **Measure:** finding the front brake pads for a Toyota Roomy takes 4 taps from the section home (today: 7 plus 4 dropdowns). No made-up text is left on any screen. Every button does what it says.

## 2. The idea (theme concept)
**"A parts showroom", in the feel of yoshiparts.com, in Dominion's own colourful look.** We take the idea, not the site.

- **Find parts home:**
  - A big search for a car or frame code.
  - Car-maker tiles, each in its own colour world.
  - Recent cars.
- **Maker:** a grid of model cards.
- **Model:** pick your version with big chips, like yoshiparts' "Choose vehicle": years built, engine in plain words, 2WD/4WD.
- **Car page (the heart):**
  - A header with the car's facts as small chips: Japan · 1.0 L petrol · CVT · 2WD · 5 doors · Built Nov 2016 – Sep 2020 · Frame M900A.
  - Areas down the left, like yoshiparts' chapters: Brakes 42, Battery & electrical 32, …
  - Part tiles on the right. Each tile shows its catalogue picture where we have one; there are 71 real pictures with the part marked. Other tiles show an icon.
- **Part page:**
  - The picture with the part marked on the left.
  - On the right, every number that fits, grouped in plain words: Made for this car / Same car, other badge / Fits the same engine / Other brands / Fits by size.
  - Front/back and left/right become filter chips on this page, instead of their own step.
- **One part sheet** shows one number: the cars it fits, other numbers, also-called names, and the owner's actions.

The owner asked for this feel (19 Dec message). This is the Phase 3 theme concept and the owner's choice; the owner changes it if they disagree.

**Colours:** the theme `dominion-aurora`, taken from the Manuals library and Jobs look: violet glass on a lavender-to-peach glow, with colour worlds per maker. Light and dark mode. Dark mode is new: the app forces light inside its new pages today.

## 3. Today
See the inventory file for every screen and button, with file links. In short:
- **Tabs:** Find parts (5 steps plus 3 extra views), Full database, Add parts (5 flows plus bulk upload), Trusted sources, and an "Advanced tune" tab that holds Problems plus raw tables.
- **What's wrong:**
  - A step-by-step feel with jargon at every step.
  - The same part shown by two different drawers.
  - Two places for "Add a part".
  - Buttons that do nothing.
  - Fake numbers and badges.
  - Full page reloads.
  - Phone screens are squeezed desktop: a side drawer on phone, buttons 28–36 px tall.

## 4. Users and permissions
| Who | Sees | Can do |
|---|---|---|
| Platform owner | everything | every action |
| Dominion staff | everything | look, search, download, everything the server allows staff. Owner-only buttons stay visible but are turned off, with the tip "Only the owner can change parts." |
| Anyone else | not this page | none (Dominion sign-in rules, unchanged) |

- **Master data only.** No fleets, customers, customer cars or app requests. The "Asked for by N fleets" block and its call are removed (§11 F-07).
- **Owner checks:** the same as today, on the server. The screen shows the same rules (§11 F-15).

## 5. Screens
The section keeps one address, `?page=parts-catalog`. The new address keys are listed per screen, and old links keep working (§5.8).

**Frame**
- Desktop: the Dominion sidebar, with Vehicles lit.
- Phone: the top bar with ☰.
- Title "Parts database" and five section tabs: **Find parts · All parts · Add parts · Problems · Trusted sources**.
  - All parts was Full database.
  - Problems was hidden inside Advanced tune.
  - On phone the tabs are a sideways-scrolling pill row.
- One header chip, **"{n} need checking"** (real, from the overview). It opens All parts filtered to Needs checking.
- No other counts, badges or version labels in the header.

### 5.1 Find parts
URL keys:
- `fp=home|make|model|car|part`
- `make`, `model`, `car` (version id, or `any`), `part`, `area`, `pos`, `side`, `match`, `status`, `source`

| # | Screen | What's on it | Buttons and what they do |
|---|---|---|---|
| F1 | **Find parts home** | Search "Type a car, frame code or part number" with live suggestions: cars ("Toyota Roomy 2016–2020"), frame codes ("M900A · Toyota Roomy"), part numbers ("04465-B1190 · Front brake pad set"). Maker tiles: makers with parts first, then "All makers A–Z". "Recent cars" (browser history, last 8). | Suggestion → its car page or part page. Maker tile → F2. Recent car → F4. "Clear recent" (secondary; clears browser history only). |
| F2 | **Maker** (e.g. Toyota) | Maker hero in its colour. Model cards: name, years, versions, "{n} parts on file" or "No parts yet". Search "Search Toyota models". | "← Find parts" (secondary). Model card → F3. |
| F3 | **Model: choose your version** (Toyota Roomy) | Chip groups: **Years built** (2016 … 2025), **Engine** ("1.0 L petrol" / "1.0 L turbo petrol"), **Drive** ("2WD" / "4WD"). Matching versions as cards: name in plain words, built months, frame code small, "{n} parts". (i) tip "Where to find it": registration paper or the plate in the door frame. | Chip → narrows the list. Version card → F4. "Not sure? Show every version" (secondary) → F4 with `car=any`, a merged view where each number says which versions it fits. "← Toyota". |
| F4 | **Car page** | Header: car name, fact chips (Country, Engine, Gearbox, Drive, Doors, Built, Frame code), "Change version" chip → F3. Left: **Areas** list with counts and "All areas 149", plus a **"By problem"** entry. Right: search "Search a part on this car" (names, also-called names, part numbers) and part tiles grouped by area: picture or icon, name, "{n} numbers", a "{n} need checking" dot. | Tile → F5. Area → filters the tiles. "By problem" → the list of problems; a problem shows its likely parts as tiles. Owner primary: **"Add a part to this car"** → Add parts, catalogue page flow, with this car locked (A2, `vehiclesPreselectVehicleId`). ⋯ menu: "Download this car's parts" (export), "Check matches again" (owner, re-match), "Open in All parts". |
| F5 | **Part page** (Front brake pads · Toyota Roomy 2WD 2016–2020) | Left: the catalogue picture with the part marked (`part_picture_diagram`), or an icon box. "Where": place chips Front / Back / Both and Left / Right / Both, shown only when this part has places. Right: number groups in plain words with counts: **Made for this car**, **Same car, other badge**, **Fits the same engine**, **Other brands**, **Fits by size**. Each row: brand, number (copy button), name, place, Confirmed / Needs checking chip, how it got here ("Added by hand" / "Kept by you" / "Found by Roam"). | Row → F6 sheet. "Why it fits" (rows Roam found) → F7. "Filter" → filter sheet (match type, status, how it got here). One **"{n} need checking → Review"** button → Pending catalog conflicts for this car (no page reload). Owner: "Select" (in the ⋯ menu on phone) → Select mode (F5b). Empty group: hidden. Every group empty after filters → "Nothing matches these filters" + "Clear filters". |
| F5b | **Select mode** on the part page | Tick boxes on rows Roam found. Bottom bar: "{n} selected", note box "Why you're keeping these" (required). | "Keep {n} fits" (primary, owner; keep-batch). "Cancel". |
| F5c | **Not on file yet** | "No {part} on file for this car yet." | Owner primary: "Add this part" → A2 with the car locked. "Search another part" (secondary). |
| F6 | **Part sheet** (one number; also used by All parts) | Header: brand + number (copy), name, area, place, status chip. **Why it fits**, with the source button (opens the site in a new tab). **Cars it fits**: All / Confirmed / Needs checking pills, cars grouped by maker, each with a link badge in plain words ("Same car", "Same car, other badge", "Same engine"), years, status, source. Owner ⋯ per car: "Mark confirmed" (Undo), "Mark needs checking" (reason dialog), "Change years" (dialog), "Remove from this car" (dialog: reason + source link). Cars of the same body not yet listed: "Add this car". **Other numbers for the same part**: factory numbers table + "Add a factory number"; industry numbers table (today's index numbers, e.g. "Industry pad number 25562") + "Add an industry number" (all rows, not only 12). **Also called**: chips + "Add a name". | "See all parts in this group" (secondary) → All parts filtered to this part's group (fixes F-13). Footer (owner): "Edit" (secondary) → Edit a part dialog (P2). "Confirm part" (primary; hidden once confirmed, replaced by a "Confirmed" chip). Close ✕ / Esc. On phone it's a full-height bottom sheet. |
| F7 | **Why it fits sheet** | "Why Roam matched it": plain sentence, then the evidence as label → value rows in plain words. | Owner: "Keep this fit" (primary) and "Remove this fit" (danger), the same server calls as batch keep/remove for one row. Close. |
| F8 | **Remove from this car dialog** | "Remove {brand number} from the {car}?", Reason, Source link (both required). | "Remove" (danger, solid) / "Keep it". |

States (from the shared set): loading, couldn't load + Try again, no match ("No car matches '…'" + "Add this car" → Vehicles catalogue, no reload, + "Clear search"), and not allowed.

### 5.2 All parts (was Full database)
URL `tab=database` (kept), with `q`, `match`, `brand`, `assembly`, `status`, `make`, `model`, `year`, `p`.

| # | Screen | What's on it | Buttons |
|---|---|---|---|
| P1 | **All parts list** | Search "Search a part name, number or brand". Quick chips: "All", "Need checking {n}", and the 5 match types with counts. Desktop: filter panel on the left (car make/model/year, area, brand, status, "Clear filters"). Phone: a "Filter" button → filter sheet. Groups by match type, each collapsible, with count. Part rows: name, number, brand, area, cars it fits, status. Families group: family name, frame codes, cars. Size-based group: name, number, brand, "Fits cars with …", source. Pager that works. Phone: cards. | Row → F6 sheet. Owner row ⋯: "Edit" → P2, "Remove from the catalogue" → confirm dialog (soft remove, as today). Families: owner "New family" / row "Change cars" → P3. Size-based: owner "Add a size-based part" / row "Edit" → P4, "Delete" → confirm dialog. Both prompts draw one family row and one size-based row open so these row buttons are visible. Group names: "Made for this car" (same wording everywhere). ⋯ menu (top): "Download CSV" (owner today; staff allowed, §11 F-15), "Raw tables" → P5. When match types are switched off: a warning banner "Only parts made for the car are showing. Other match types are switched off." |
| P2 | **Edit a part dialog** (same server as today's Add/Edit dialog, `save_guided_part`) | One dialog, 4 short sections in one scroll: **The part** (Category or Job, Position, brand rows: brand / number / name / who made it — "The car maker", "Original supplier" or "Another brand" — as today, "Add another brand"), **Years** (from/to), **Other versions in the same catalogue** (ticks), **Source** (link required, note). Review line at the bottom: "Saves {n} numbers to {m} versions." + "Show which cars it reaches" (inline list). | "Save" (primary, shows "Saving…", can't double-submit) / "Cancel". Loads the part even when no car is picked (fixes F-09). |
| P3 | **Car family dialog** | Family name, tick the car bodies (this family's first, then the ones with no family), source link, reason. | "Preview change" → before/after lines. "Apply change" (primary, only after preview). "Move from {family}" when the server asks. "Cancel". |
| P4 | **Size-based part dialog** | Spec, value, brand, number, name, connector (wipers only), source link. | "Save" (primary) closes the dialog. "Cancel". |
| P5 | **Raw tables** (owner and staff) | Three read-only tables: Parts, Same-part brands, Car matches. Real columns only. | "← All parts". "Open this car" (per fit row) → All parts filtered to that car. Pager. |

### 5.3 Add parts
URL `tab=add-parts` (kept).

| # | Screen | What's on it | Buttons |
|---|---|---|---|
| A1 | **Add parts home** | "What are you adding?" Four big choice cards: **Parts from a catalogue page** (Recommended), **Add cars to a part on file**, **A fluid, oil or size part**, **Bulk upload**. Small "Just one part" button: opens A2–A7 in today's single-part mode (step 3 titled "Add the part from this page", same one-part save and undo). "Recently added" (last 5): summary, car, date, who saved it, with loading/error. | Card → its flow. "Open" → the part page F5 for the first car of that save (no reload). "Undo" → confirm "Undo this save?". Owner: "Part types" → A13. |
| A2–A7 | **Catalogue page flow**: step bar 1 The page · 2 Cars · 3 Parts · 4 Check and save (4a Trust for each car, 4b Check), then Saved (not numbered) | Same content as today (inventory 4a), restyled. One step bar in one style. Desktop: the steps sit in one page with a right-hand summary. Phone: one full-screen step at a time with a sticky bottom button. | Step 1 untrusted site: owner "Trust this site" opens **the same dialog as Trusted sources' "Add a site"** (T2), over the flow, so nothing typed is lost. Step 4b: "Back" (to 4a Trust; fixes the label). Saved: "Add more from this page", "Same cars, new page", "See them in Find parts" (→ F5, no reload), "Back to Add parts", "Undo save" (now with confirm). "Leave without saving?" dialog kept. |
| A8 | **How to find the part number dialog** | 4 plain steps. | "Got it". |
| A9 | **Paste several numbers dialog** | Big box, one number per line. | "Add these numbers" / "Cancel". |
| A10 | **Ask for a part type dialog** | Name of the type, where on the car, a short note. | "Send request" (error shown if it fails) / "Cancel". |
| A11 | **Add cars to a part on file**: 1 Find the part | Brand (empty, with maker chips, not a fixed "Toyota"), part number. Then a part card: "Genuine Toyota 04465-B1190 · Fits 6 cars already". | "Find the part". "Not on file" only when really not found; a network error shows "Couldn't check. Try again." Then steps 2–3 reuse A2/A3. |
| A12 | **Add cars: check and save** | "{n} new cars for {number}", list. | "Save" → the same Saved screen as A7 (with undo). |
| A13 | **Part types (owner)** | New / Edit type form with today's fields: Name, Short code (e.g. BRK-PADS), Part group, How it fits (Specific cars / By engine / By size or spec), Position, Hint, and size or spec fields (key, label, unit, kind, needed, example); type list with Edit; staff requests with "Create" and "Decline" (with confirm and a reason box). "Sorted by Roam" and "Learned from you" panels. | As today. Staff see "Only the owner can change part types." |
| A14 | **Fluid: what is it** | Tiles (engine oil, brake fluid, coolant, wiper blade, bulb, battery…), brand, product number, the spec in plain words, genuine or other brand, battery type (batteries only: Standard / EFB / AGM, with today's one-line explanation; needed before save), the page you found it on. | "Next: which cars". |
| A15 | **Fluid: which cars and save** | Car ticks (A3 look). Summary: "Saves 1 product · updates {n} car specs", with "old → new" lines. | **One** save button: "Save and update {n} cars" (primary). "Back". Then the A7 Saved look. |
| A16–A24 | **Bulk upload**: 16 Choose area · 17 Upload · 18 Checking · 19 Check rows · 20 Row details sheet · 21 Done · 22 Import history · 23 Import detail sheet · 24 Undo import dialog | Same features as today (inventory 4e), in plain words: "Check rows" not "Check & Reconcile"; "Import history" not "ledger". All fake chips removed. The row sheet keeps "Check row again" and the raw details. Choose area also has "Other data to upload": the three auto-match templates (factory numbers, other-brand numbers, shared car bodies) feeding the existing import kinds. Counts say "part matches", not "fits". | Checking: "View background jobs" (secondary → Platform Ops, as today). Done: "Undo this import" opens the real undo (A24), not a pre-check only; if Find parts hasn't refreshed, a warning "Find parts hasn't refreshed yet" + "Refresh now" (refreshImportReadiness). Import history: one "Refresh" button. No import access: the bulk-upload screen itself shows "Ask the owner for access" (the only place that request exists). |

### 5.4 Problems (was Advanced tune → Problems)
URL `tab=problems` (`tab=advanced` redirects here).

| # | Screen | What's on it | Buttons |
|---|---|---|---|
| R1 | **Problems list** | Search and status pills "All {n}", "Showing {n}", "Hidden {n}" (filter the list). Each row: the problem in customer words ("Squeal when braking"), area chip, likely parts as ranked chips, "Showing" / "Hidden" chip. | Owner primary "Add a problem" → R2. Row → R2. |
| R2 | **Problem sheet** | Problem text, hint, ranked likely parts (move up and down, remove, "Add a part"), "Show this problem" switch, reason for the change (required). | "Save" (primary, owner) / "Undo my changes" / "Cancel". Loading and error states added. |

### 5.5 Trusted sources (kept, restyled)
URL `tab=trusted-sources`.

| # | Screen | Buttons |
|---|---|---|
| T1 | **Trusted sources page**: 3 groups, site rows (read status, pages confirmed, makers, lookup rules count), the rule card, one row's "Last reads" open | "Add a site" (owner), "Last reads", "Lookup rules". Site ⋯ menu: "Rename maker", "Remove maker" (asks first), "Mark as browser check" / "Mark as readable", "Remove site" (confirm). |
| T2 | **Add a trusted site dialog** (also opened from A2) | "Add site" / "Cancel" (secondary, not red). |
| T3 | **Lookup rules sheet** ("How Roam looks things up"; was Recipes) | "Add a lookup rule", "Test on a car", "Edit", "Turn off/on". |
| T4 | **Lookup rule form** | "Save lookup rule" / "Cancel". |
| T5 | **Test on a car dialog** (part number: a searchable picker that also takes a typed number) | "Run test" / "Close". |

### 5.6 Shared states (one set, drawn once per device)
- **S1 Loading:** skeleton tiles, no words.
- **S2 Couldn't load:** "Couldn't load this. Nothing was changed." + "Try again".
- **S3 No match:** "No car matches 'corolla 2030'." + "Clear search" + owner "Add this car".
- **S4 Not allowed:** "Only the owner can do this." + "Back". (Bulk upload alone adds "Ask the owner for access", see A16–A24.)
- **S5 Confirm (danger):** "Remove sbparts.jp?" with "Remove" / "Keep it".
- **S6 Empty:** "Nothing here yet." + the next step.

Each page's own wording is in the prompt's builder section.

### 5.7 Removed, merged and why
| Gone | Why |
|---|---|
| Badges LIVE CLUSTER, ISO-3779, Cluster Node, Catalog Level 0 · Audited, "2 min", SCHEMA chip, INDEX … FITMENTS chip, REPO CACHE HOT, latency, Engine hash, ISO/PAS 28000, "Platform: DAI-M900", fake axle line, KGN-DC-01 (section only) | Fake or no help to the person working. The one useful number, "need checking", stays as a button. |
| TIER 1–5 cards (both kinds) | Match types are now the plain group names on the part page. |
| The 5-step bar in 5 looks, the choice trail, step counters 01/03 | Replaced by maker → model → version → car page, with a breadcrumb. Back always works. |
| Separate "Side" step and axle diagram | Place chips on the part page do the same filtering in one tap, and only when the part has places. |
| "Recent searches & Active bays" staff note, "Add it now" duplicate | Filler and a duplicate of Continue. Recent cars stay. |
| Fleet demand block, "Ingestion SLA", "Clean telemetry", quick-add preview | Breaks master data, never shows, or fake. |
| The second part drawer | One part sheet (F6) for Find parts and All parts. |
| Header "Add a part", "Import CSV", second "Advanced tune", All parts "+ Add an engine fitment" | Duplicates (the engine-fitment button opens the same generic add dialog as the header button). Add new parts from Add parts (or the car page's "Add a part to this car"); edit from the part sheet. |
| "Advanced tune" tab | Its two parts moved: Problems became a tab; raw tables moved under All parts ⋯. |
| "Export catalogue manifest", "Audit fit matrix", "Exact part number lookup", "Vehicle parts {n}", "Inspect error log" | Dead buttons. Part numbers are searchable from the car page search and Find parts home. |
| Old 4-step add wizard, its request panels, Plain-words drawer, states gallery, position-spec preview, demo capture data | Can't be reached, or demo only. |
| `window.prompt` / `window.confirm` (4 places) | In-app dialogs. |
| Full page reloads (8 places) | In-app navigation. |
| "Find & cross-match" vs "Back to part picker", "Review in Pending" vs "Needs checking" link, "Sync" ×2, Done-step undo vs ledger undo, Fluid's 2 save buttons | Kept once each. |
| PRB-codes, "AP13", "CAT-SYS-NN", "TX ID", "LEDGER HASH", "Matcher Core v2.4.0", made-up time left, 72 h rollback window, "PRICES INCLUDED" | Fake or jargon. |

### 5.8 Old links
- These keep working: `tab=vehicle|sisters|universal|verify|import|advanced`, `car`, `part`, `pos`, `side`, `variant`.
  - `variant` opens F4.
  - `tab=advanced` opens Problems.
- `tiers=` maps to `match=`.

## 6. Rules
1. Cars are picked by maker → model → version in plain words. Frame codes show small, and are searchable.
2. Every number on screen comes from real data. If the data isn't there, the spot is hidden, not filled with a sample.
3. "Confirmed" follows the owner's source rule: the maker's catalogue, or a trusted frame-number site, or the part maker's own catalogue, or two part makers agreeing. Nothing on these screens changes that rule.
4. Every change that needs a source link still needs one: confirm, remove from car, family change, add factory number.
5. Removing a part from the catalogue stays a soft remove. Deleting a size-based part stays a hard delete, now with a confirm.
6. No prices, suppliers or stock anywhere (parts are information only).
7. No fleets, customers or app requests on any screen.

## 7. Data
No table changes for the redesign. Two small read changes:
- **D1:** the makers/models list (`vehicle-options`) returns every car, not the first 500 (§11 F-05). It returns "has parts" per maker and model from `variant_parts_readiness`.
- **D2:** the car page's part tiles use one call per car (`find-parts` with no part, plus `part_picture` / `part_picture_diagram` for the picture), not one coverage call per version (§11 F-06).

**Data clean-up (owner content, P1, outside the build):** merge the near-duplicate top areas ("Lighting & Mirrors" / "Lighting & visibility"; "Transmission & Drivetrain" / "Transmission"; "Electrical & Computers" / "Battery & electrical"), and use sentence case for area names. This is done in Dominion's own area screens. It shows here because areas are the car page's chapters.

## 8. Server
- **No new write routes.**
- **Changed:**
  - `parts/master/export`: full export with filled columns (§11 F-04).
  - `vehicle-options`: no 500 cap, plus "has parts" (D1).
  - `find-parts`: returns each item's picture link when one exists (D2).
  - `auto-match/health`: drop the made-up "engine hash".
  - The years-check error becomes "The end year can't be before the start year."
- **Removed call:** `signals` from Find parts (the fleet demand block).
- **Every existing write route stays as it is,** with its owner and staff checks:
  - parts/alias, parts/exclude, listings trust/years, part-catalog-decision
  - save_guided_part, body families, universal parts, references
  - symptoms, all add-parts routes, all parts-import routes
  - trusted sites, recipes, auto-match keep/rematch

## 9. Edge cases
- **Car with one version:** F3 is skipped and you go straight to F4.
- **"Not sure" (`car=any`):** each number shows which versions it fits.
- **Part with no place:** no place chips.
- **A place filter that empties a group:** that group hides. If every group empties: "Nothing matches" + "Clear filters".
- **Back and reload on every screen:** the URL carries every pick, so reload and Back keep your place.
- **Two people editing:** a save that fails shows the server's message, and the sheet reloads the part.
- **Staff on an owner button:** the button is shown but turned off, with a tip.
- **Phone:**
  - Every sheet is a bottom sheet, and every table becomes cards.
  - Each Add parts step is full screen with a sticky button.
  - Bulk upload works on a phone too (file picker), but is meant for desktop.
- **Very long lists:** All parts pages through results. The car page loads one area's tiles at a time when an area has more than 60 parts.
- **Dark mode:** every new page paints its own dark canvas (theme dark colours). Nothing forces light.

## 10. Done tests
1. From Find parts home, typing "roomy" shows "Toyota Roomy" and choosing it, then the 2016–2020 2WD 1.0 L petrol version, then Brakes, then Front brake pads, shows Toyota 04465-B1190 under "Made for this car" and SB, NiBK, Akebono, Brembo under "Other brands". That's 4 taps after typing.
2. Typing "M900A" on Find parts home suggests the Toyota Roomy versions with that frame code.
3. A part tile whose part has a saved catalogue picture shows that picture with the part marked; one without shows an icon, never a stock photo.
4. Choosing Front + Left on the part page shows only front-left and both-sides numbers. "Clear filters" brings all back.
5. The part sheet opened from Find parts and from All parts is the same sheet, with the same buttons.
6. "Remove from this car" asks for reason and link in an in-app dialog. After saving, the row is gone from the part page without a reload.
7. "Mark confirmed" shows Undo; Undo puts it back.
8. Edit a part from All parts with no car picked opens with the part's numbers filled in, and Save works.
9. Download CSV from All parts includes every row that matches the filters (more than 50 per group), with job, place, years and source filled.
10. No screen in the section shows: LIVE CLUSTER, ISO, TIER, Cluster, SCHEMA, FITMENTS, hash, PRB-, AP13, CAT-SYS, TX ID, ledger hash, a fleet count. An automated text check fails if any appear.
11. No `window.alert/confirm/prompt` and no full page reload anywhere in the section (code check plus a navigation test).
12. Staff see every owner-only button turned off with the tip, and the server still refuses the call.
13. Every screen works at phone 393×852, tablet 820×1180 and desktop 1440×900, in light and dark, with touch targets ≥ 48 px on phone and ≥ 44 px elsewhere.
14. Reload on F4, F5 and the part sheet reopens the same car, part and sheet. Browser Back walks back one screen at a time.
15. Add parts catalogue flow: trusting an untrusted site from step 1 doesn't lose the typed link or picks.
16. "Undo save" from the Saved screen asks first, then removes the whole save.
17. Fluid flow has exactly one save button.
18. Bulk upload Done → "Undo this import" opens the real undo dialog and undoing removes the import's parts and fits.
19. The size-based part dialog opens on first try (no crash) and closes after Save.
20. The Problems "Show this problem" switch saves and the list chip changes.
21. Trusted sources: removing a maker from a site asks first.
22. Old links (`tab=verify`, `tab=advanced`, `variant=…`, `tiers=…`) open the right screen.

## 11. Findings (one fix each)
| # | Finding | Fix |
|---|---|---|
| F-01 | "Accepts … VIN codes" is false; there is no VIN or frame search. | Search by car name or frame code (2,395 cars have one). Say nothing about VIN. |
| F-02 | Fake text on 40+ spots (§5.7). | Delete. Text check in Done test 10. |
| F-03 | Two part drawers with different bugs (Edit opens the car not the part; "Verified" + "Needs checking" both shown; "Confirm fit" mislabelled). | One part sheet F6. "Confirm part" shows only while not confirmed. |
| F-04 | Export stops at 50 per group; 4 columns always empty; engine rows called "factory". | Server export pages through every matching row and fills every column. |
| F-05 | Makers/models list capped at 500 cars (3,180 exist). | Remove the cap; return distinct make/model/year. |
| F-06 | The car summary makes one coverage call per version, and labels all fits "Verified". | One call per car; the label says "parts on file". |
| F-07 | Fleet demand block (`signals` call) is dead and against the master-data rule. | Remove the block and the call. |
| F-08 | `window.prompt` ×2 (exclude), `window.confirm` ×2 (deletes). | In-app dialogs F8 / S5. |
| F-09 | Edit a part from Full database opens blank (needs a car). | Load the part group by its id alone (`guided_part_group` without the car). |
| F-10 | Size-based part dialog: hooks-order crash on first open; stays open after Save. | Move the hook above the early returns; close on save. |
| F-11 | Family dialog never gets the family; Add/Remove a car open blank. | Pass the family in; one "Change cars" button. |
| F-12 | All-view pager almost always disabled. | Page count from the server total. |
| F-13 | "View group →" lands on the wrong tab. | Replaced by "See all parts in this group" on the part sheet: write the All parts address with that group filter first, then navigate. |
| F-14 | Results go blank when filters hide every row. | "Nothing matches these filters" + "Clear filters". |
| F-15 | Owner rules differ between screen and server (Export owner-only on screen, staff on server; Add a part owner-only on one tab only; Problems Edit open to all). | The screen follows the server: Export for staff; owner-only buttons are the same on every screen. |
| F-16 | Part types settings and size-based dialog break the hooks rules. | Move hooks above early returns. |
| F-17 | Extend flow defaults brand to "Toyota" and treats network errors as "not on file". | Empty brand with chips; separate error message. |
| F-18 | Fluid flow's cars step "Next: the parts" saves; second save button. | One save button with the right label. |
| F-19 | Done step "undo" is only a pre-check. | Opens the real undo dialog. |
| F-20 | Dead import buttons ("Use this one", "Fix inline", "Dismiss inspector", override box, conflict links). | Delete them; "Check row again" stays. |
| F-21 | Trusting a site from Add parts uses its own dialog; maker removal has no confirm. | Reuse T2; confirm before removing a maker. |
| F-22 | Problems: no loading/error state; Live switch always off; move-up only. | Add states; switch lives in the sheet and saves; up and down. |
| F-23 | The app's danger red #e11d48 is 4.2:1 on the page and its secondary-button border #c9bfff is 1.6:1. | Theme uses #be123c (text) and #7f72b8 (control border); the build uses theme tokens. |
| F-24 | Near-duplicate top areas and mixed capitals in area names. | Owner content clean-up (§7), not part of the build. |
| F-25 | Dead code (wizard, galleries, unused states and API helpers). | Delete in the build (Phase 7 step 6). |

## 12. Out of scope
- Prices, suppliers, stock, ordering.
- VIN decoding, and frame *serial* lookup (only 16 cars have serial ranges; P1 later if the owner adds ranges).
- Changing the matching rules or the trust rule.
- Other Dominion sections (Vehicles catalogue, Pending catalog, Manuals, Jobs); the global sidebar footer badge.
- Fleet's own Find parts.

## 13. Owner decides (playbook points)
- **Theme concept:** "A parts showroom" (yoshiparts feel) in `dominion-aurora`. Taken from the owner's 19 Dec message.
- **Behaviour removed:**
  - The header "Add a part" (a new part through the old job/category dialog) is replaced by Add parts' catalogue page flow with the car locked. The old dialog stays for **Edit** only. Both save through the server's guided save; the catalogue flow is the one the owner chose on 19 Nov as the way to add parts.
  - The "Advanced tune" tab name is gone; nothing inside it is lost.

## 14. Build checklist
**Drawings approved by the owner on 19 Dec 2026.**

Where each drawing is (use the redo copy when there is one):
- Desktop: `Downloads/stitch_roam_dominion_parts_database/stitch_roam_dominion_parts_database/`; redo of 21 screens (marked D) in `Downloads/stitch_dominion_parts_showroom desktop again/stitch_dominion_parts_showroom/`.
- Phone: `Downloads/stitch_roam_dominion_parts_showroom/stitch_roam_dominion_parts_showroom/` (1–23) and `Downloads/stitch_roam_dominion_parts_database (PART 2/stitch_roam_dominion_parts_database/` (24–54); redo of 19 screens (marked P) in `Downloads/stitch_roam_dominion_parts_database redo phone/stitch_roam_dominion_parts_database/`.

Builder rules on top of the drawings:
- Part A of [the fixes file](dominion-parts-revamp-stitch-fixes.md) is the builder's job: one frame (sidebar, top search "Search anything…", the five tabs, never made-up tabs like "Fitment rules" or "Imports"), theme chip colours, danger style, dimmed pages behind dialogs, 48 px phone targets, no cut-off text.
- **Part page number rows (Screens 7, 8, 11) are two lines** (owner, 19 Dec): line 1 = letter circle, brand in full, number in full, copy button, name; line 2 = place chip, status chip, how-it-got-here chip, buttons on the right. Stitch kept them on one line twice; the code fixes it.
- Screens 4, 13, 14, 39: the pictures show serif and are cut off; use the code (Inter, 1440 px).
- All paths below are under `apps/admin/src/components/admin/` (`fp/` = `parts-database/find-parts/`, `fd/` = `parts-database/full-database/`, `ap/` = `parts-database/add-parts/`, `im/` = `parts-database/import/`; others without a folder are in `parts-database/`).
- Frame: `parts-database/PartsDatabasePage.tsx` + `fp/FindPartsChrome.tsx` (five tabs, one header chip, old links §5.8). Delete dead code at the end (F-25): `fp/StepBar.tsx`, `fp/ChoiceTrail.tsx`, `ap/AddPartsStatesGallery.tsx`, `ap/PlainWordsDrawer.tsx`, `ap/PositionSpecCatalog.tsx`, the old wizard (`ap/steps/*`, `ap/Step2FitBlock.tsx`, `ap/AddPartsWizardChrome.tsx`, unused `ap/states/*`), `im/ImportRemediationGuide.tsx`, `ImportAdvancedTab.tsx`.

| # | Drawing | Plan | Code | Redo | Status |
|---|---|---|---|---|---|
| 1 | Find parts home | F1 | new `fp/FindPartsHome.tsx` (replaces `fp/CarStep.tsx`) | — | Built |
| 2 | Car page | F4 | new `fp/CarPage.tsx` (replaces `fp/PartStep.tsx`, `fp/AllPartsView.tsx`); server `vehicle-options`, `find-parts` (D1, D2) | — | Built |
| 3 | Maker: Toyota | F2 | new `fp/MakerPage.tsx` | — | Built |
| 4 | Model: choose your version | F3 | new `fp/ModelPage.tsx` (replaces `fp/VariantStep.tsx`) | D | Built |
| 5 | Car page, part search open | F4 | `fp/CarPage.tsx` | — | Built |
| 6 | Car page: By problem | F4 | `fp/CarPage.tsx` | — | Built |
| 7 | Part page | F5 | new `fp/PartPage.tsx` (replaces `fp/ResultsView.tsx`, `fp/PositionStep.tsx`, `fp/MatchTypeStrip.tsx`, `AxleGeometryDiagram.tsx`). **Rows on two lines** (see note) | D | Built |
| 8 | Part page: Select mode | F5b | `fp/PartPage.tsx` | D | Built |
| 9 | Part page: not on file yet | F5c | `fp/MissingPart.tsx` | — | Built |
| 10 | Part sheet | F6 | new `PartSheet.tsx` (replaces `fp/PartDetailDrawer.tsx` + `fd/FullDatabaseDrawer.tsx`) | D | Built |
| 11 | Why it fits | F7 | `fp/WhyItMatchesDrawer.tsx` → restyle | D | Built |
| 12 | Remove from this car | F8 | new `RemoveFromCarDialog.tsx` (no `window.prompt`) | — | Built |
| 13 | All parts | P1 | `fd/FullDatabaseTab.tsx`, `fd/FullDatabaseFilterPanel.tsx`, `fd/FullDatabaseGroupedTable.tsx`; drop `fd/FullDatabaseSummaryBar.tsx`; server `parts/master/export` (F-04) | D P | Built |
| 14 | Edit a part | P2 | `AddPartDialog.tsx` (edit only, loads by id, F-09) | D P | Built |
| 15 | Car family | P3 | `fd/SisterFamiliesSection.tsx` (F-11) | P | Built |
| 16 | Size-based part | P4 | `fd/UniversalPartsSection.tsx` (F-10) | — | Built |
| 17 | Raw tables | P5 | from `ImportAdvancedTab.tsx` → new `fd/RawTables.tsx` | P | Built |
| 18 | Add parts home | A1 | `ap/AddPartsHome.tsx`, `ap/AddPartsTab.tsx` | P | Built |
| 19 | Catalogue step 1: The page | A2 | `ap/catalog/CatalogStep1Page.tsx`, `CatalogStepper.tsx` | D P | Built |
| 20 | Catalogue step 2: Cars | A3 | `ap/catalog/CatalogStep2Cars.tsx` | P | Built |
| 21 | Catalogue step 3: Parts | A4 | `ap/catalog/CatalogStep3Parts.tsx` | P | Built |
| 22 | Catalogue step 4a: Trust | A5 | `ap/catalog/CatalogStep4Trust.tsx` | D | Built |
| 23 | Catalogue step 4b: Check and save | A6 | `ap/catalog/CatalogStep4Save.tsx` | D | Built |
| 24 | Catalogue: Saved | A7 | `ap/catalog/CatalogSaved.tsx` (undo asks first) | — | Built |
| 25 | How to find the part number | A8 | `ap/catalog/CatalogHelpBits.tsx` | D P | Built |
| 26 | Paste several numbers | A9 | `ap/catalog/CatalogHelpBits.tsx` | P | Built |
| 27 | Ask for a part type | A10 | `ap/states/AskPartTypePanel.tsx` | P | Built |
| 28 | Add cars: find the part | A11 | `ap/flows/ExtendPartFlow.tsx` (F-17) | — | Built |
| 29 | Add cars: check and save | A12 | `ap/flows/ExtendPartFlow.tsx` | — | Built |
| 30 | Part types | A13 | `ap/part-types/PartTypesSettings.tsx` (F-16) | D P | Built |
| 31 | Fluid step 1: What is it | A14 | `ap/flows/FluidPartFlow.tsx` | — | Built |
| 32 | Fluid step 2: Which cars | A15 | `ap/flows/FluidPartFlow.tsx` (one save, F-18) | — | Built |
| 33 | Bulk upload 1: Choose an area | A16 | `im/ImportAreaPicker.tsx`, `im/ImportStepper.tsx` | — | Built |
| 34 | Bulk upload 2: Upload | A17 | `im/ImportUploadStep.tsx`, `im/ImportTemplateColumns.tsx` | D | Built |
| 35 | Bulk upload: Checking | A18 | `im/ImportStates.tsx` | — | Built |
| 36 | Bulk upload 3: Check rows | A19 | `im/ImportCheckStep.tsx`, `im/ImportCheckKpis.tsx`, `im/ImportRowTable.tsx` (F-20) | — | Built |
| 37 | Bulk upload: Row details | A20 | `im/ImportRowExpanded.tsx`, `im/ImportLineInspector.tsx` | — | Built |
| 38 | Bulk upload 4: Done | A21 | `im/ImportDoneStep.tsx` (real undo, F-19) | D | Built |
| 39 | Import history | A22 | `im/ImportLedger.tsx` | D | Built |
| 40 | Import details | A23 | `im/ImportBatchDrawer.tsx`, `im/ImportBatchRecordsTable.tsx` | D | Built |
| 41 | Undo import | A24 | `im/ImportUndoDialog.tsx` | — | Built |
| 42 | Problems | R1 | `fp/ProblemsEditor.tsx` → new Problems tab (F-22) | P | Built |
| 43 | Problem sheet | R2 | `fp/ProblemsEditor.tsx` | — | Built |
| 44 | Trusted sources | T1 | `research-engine/TrustedSitesScreen.tsx` (maker removal asks first, F-21) | D P | Built |
| 45 | Add a trusted site | T2 | `research-engine/TrustedSitesScreen.tsx` (also opened from step 1) | — | Built |
| 46 | Lookup rules | T3 | `research-engine/TrustedSitesScreen.tsx` | P | Built |
| 47 | Lookup rule form | T4 | `research-engine/TrustedSitesScreen.tsx` | D | Built |
| 48 | Test on a car | T5 | `research-engine/TrustedSitesScreen.tsx` | D | Built |
| 49 | Loading | S1 | `PartsDatabaseStates.tsx` | P | Built |
| 50 | Couldn't load | S2 | `PartsDatabaseStates.tsx` | P | Built |
| 51 | No match | S3 | `PartsDatabaseStates.tsx` | D P | Built |
| 52 | Not allowed | S4 | `PartsDatabaseStates.tsx` | P | Built |
| 53 | Confirm (danger) | S5 | `PartsDatabaseStates.tsx` (replaces `window.confirm`) | — | Built |
| 54 | Empty | S6 | `PartsDatabaseStates.tsx` | D | Built |

Status goes To build → Built → Checked (desktop 1440×900, tablet 820×1180, phone 393×852, light and dark, on the test copy).
