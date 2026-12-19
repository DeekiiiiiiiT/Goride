# Dominion Parts database: everything in the section today (19 Dec 2026)

This lists every screen, tab, button, dialog and state in Dominion → Vehicles → Parts database (`?page=parts-catalog`), read from the code on `origin/main` (bf9fe0f30).
- Code folder: `apps/admin/src/components/admin/parts-database/`. Shorthand below: `fp/` = `find-parts/`, `fd/` = `full-database/`, `ap/` = `add-parts/`, `im/` = `import/`.
- Trusted sources code: `apps/admin/src/components/admin/research-engine/TrustedSitesScreen.tsx`.
- The plan that uses this list: [dominion-parts-revamp.md](dominion-parts-revamp.md).

Tags used below:
- **[fake]**: hard-coded decoration that looks like data.
- **[jargon]**: real data in words a non-mechanic can't read.
- **[dead]**: does nothing, or can't be reached.
- **[dup]**: the same action is reachable twice.
- **[bug]**: broken.
- **[pop-up]**: a browser pop-up.
- **[reload]**: a full page reload.

"Owner" means the platform owner role.

**Servers:**
- Almost every call goes to the `fleet-core` edge function. Find parts, Full database and Add parts use `/admin/catalog/*` (`supabase/functions/_fleet-server/catalog_routes.ts`). Matching uses `/admin/auto-match/*` (`parts_auto_match_routes.ts`). Import uses `/admin/parts-import/*` (`parts_import_routes.ts`).
- "Confirm a part" goes to `platform-catalog` (`/admin/part-catalog-decision`).
- Trusted sources go to `platform-catalog` (`/admin/catalog-research/*`).

---

## 0. Page frame (`PartsDatabasePage.tsx`, `fp/FindPartsChrome.tsx`)

| Item | What it does today | Tag |
|---|---|---|
| Breadcrumb "DOMINION / MASTER DATA / VEHICLES / PARTS DATABASE / FIND PARTS (/ ADVANCED TUNE / PROBLEMS)" | Dominion → dashboard; Vehicles → vehicles home | |
| Chip "INDEX: {n} FITMENTS" | real count of fits on file | [jargon] |
| Chip "SCHEMA v{x}.{y}" | real matching-engine version | [jargon] |
| Title "Parts database" + badge "LIVE CLUSTER" | | [fake] |
| Subtitle per tab ("Every part that fits a car, in five match types." etc.) | | |
| "Match types on/off" chip (Advanced only) | real switch state (`PARTS_TIERED_SEARCH`) | [jargon] |
| "Import CSV" (Full database, owner) | only switches to the Add parts tab | [dup] |
| "Export CSV" (Full database, owner) | downloads `parts-database.csv` (`parts/master/export`) | [bug] 50 rows per group, blank columns |
| "Advanced tune" (Find parts/Advanced in header; Full database/Trusted sources beside tabs) | opens the Advanced tab | [dup] |
| "Add a part" (primary, every tab) | opens the Add/Edit a part dialog | [dup] with Add parts tab |
| Tabs: Find parts · Full database · Add parts ("2 min") · Trusted sources | URL `tab=` (none / `database` / `add-parts` / `trusted-sources` / `advanced`) | "2 min" [fake] |
| "Catalog Level 0 · Audited" | | [fake] |
| Old links `tab=vehicle/sisters/universal/verify/import` | redirected | keep |

## 1. Find parts (`fp/FindPartsFlow.tsx`)

The steps are Car → Version → Part → Side → Results, plus "Everything for this car" and "Not on file". The last 8 cars are kept in the browser. Each step's picks are written into the URL (`car`, `part`, `pos`, `side`, `variant`).

### 1a. Step bar (`fp/StepBar.tsx`)
- It has 5 different looks: boxes, pills, route, axle and progress. The labels are "conditional", "Active anchor", "Vehicle lock:", "Locked selection trail:" and "Axle disambiguation required" **[jargon]**.
- You can click forward to Results with no part picked.
- `fp/ChoiceTrail.tsx` is never shown, and the `missing` step is never reached **[dead]**.

### 1b. Car (`fp/CarStep.tsx`)
- **Heading:** "Which car is it?" with the badge "ISO-3779 match active" **[fake]**.
- **Car picks:** Make / Model / Model Year selects, labelled "01/03 02/03 03/03" **[fake]**. Hints "Chassis: {codes}" and "Series: {years}".
- **Quick text box:** "e.g. 2018 Honda Fit", with a "Clear" button that clears only the text. Its claim "Accepts … Japanese auction grades, or VIN codes" is **false**: it only reads "make model year" **[fake]**.
- **Summary card:** car name, chassis, engines, and "{n} Verified Parts". The count is all fits, not only verified ones, and it takes one server call per version **[bug]**.
- **Buttons:** "Continue to Version →". The staff note's "Add it now" does the same thing **[dup]**.
- **"Recent searches & Active bays":** recent car chips plus "Clear history". "Active bays" is a workshop word, but the list is browser history only **[jargon]**.
- **Decoration:** the TIER 1–5 strip and "Cluster Node: SYNCED" **[fake]**.
- **States:** loading, error with Retry, and "Car not in the catalog". That last one has "Add this car" **[reload]** to Vehicles and "Browse all {make}". Its text "Search is logged…" is false.

### 1c. Version (`fp/VariantStep.tsx`)
- **Labels:** "Stage 2 // Disambiguation", "JDM / Caribbean market matrix", "OEM cross-reference engine active", "Chassis matrix A/B" **[fake/jargon]**.
- **Cards:** one per version, then "Not sure", which shows every version and jumps straight to Part.
- **"Where do I find this?" panel:** registration paper or door plate.
- **Buttons:** "Back to car selection", "Continue to part selection →".
- **States:** none for loading or error.

### 1d. Part (`fp/PartStep.tsx`)
- **Search:** "Try 'brake pads', 'o2 sensor' or a part number" (`parts/term`). Its dropdown says "Press ↑↓ to navigate", but no keys work **[fake]**. "Exact part number lookup ›" **[dead]**.
- **Common parts:** tiles with hard-coded subtitles **[fake]**.
- **By area:** area tiles, then component chips.
- **By problem:** problem rows, then part cards, each with a hard-coded "Tier 1 · Direct OE" **[fake]**.
- **Buttons:** "Skip" (goes to Everything for this car), "Back to version".
- **States:** loading and error. There is no "no results" message.

### 1e. Side (`fp/PositionStep.tsx`, `AxleGeometryDiagram.tsx`)
- **Diagram:** "Axle geometry map" with "FWD architecture" for every car **[fake]**, and disc/drum labels even for non-brake parts **[fake]**.
- **Choices:** Front / Back / Both, each with "PRIMARY / SECONDARY AXLE" jargon. Then Left / Right / Both sides.
- **Buttons:** "Back", "Show parts →".
- **States:** none.

### 1f. Results (`fp/ResultsView.tsx`)
- **Toolbar:**
  - "Filter tiers": Tier 1–5, status All/Live/Needs checking, source All/Derived/Listed.
  - "Export Matrix" downloads a CSV (`find-parts/export`).
  - "Run Engine Re-match" (owner; `find-parts/rematch`).
- **"Active query" card:** "{n} fits identified" plus "Platform: DAI-M900 (SHARED 3X)" **[fake: shown for every car]** and "Axle: …" **[fake]**.
- **Engine banner:** pass rate (real), "Engine hash #F…-99A" **[fake]**, and "{n} Pending inspect" **[reload]**.
- **Five tier groups:** made for the car / same car, different badge / fits the engine / other brands / fits by size. Criteria lines like "CROSS-CHASSIS CALIPER BRACKET LINK" **[fake]**.
- **Each row:**
  - Brand, number, name, area, position, side, and the "WVA" number **[jargon]**.
  - Why it matched.
  - "Review in Pending catalog" and the "Needs checking" link go to the same place **[dup][reload]**.
  - "Kept by you / Entered by hand / Auto-matched".
  - "Inspect fit →" opens the Why-it-matches drawer; "View drawer →" opens the part drawer.
- **Batch mode:** "Batch validation mode", a required note, and "Commit active fitments" (owner; `auto-match/keep-batch`).
- **Footer:** "Database nodes", "Automatch tolerance", and "Engine audit: COMPLIANT (ISO/PAS 28000)" **[fake]**.
- **Gaps:**
  - When the filters hide every row, the page goes blank.
  - There is no way to open this part in Full database.

### 1g. Everything for this car (`fp/AllPartsView.tsx`)
- **Trail chips** go back to car or version.
- **Headings:** "Registry live" **[fake]**, plus chassis, engine and "Coverage: {n} components".
- **Buttons:**
  - "Export catalogue manifest" only shows "coming soon" **[dead]**.
  - "Add a part to this car" (owner).
  - "Vehicle parts {n}" **[dead]**.
  - "Find & cross-match" and "Back to part picker" do the same thing **[dup]**.
  - "Validation rules" actually opens Full database for this car (wrong label).
- **Left side:** an area list with counts, and "Catalogue health %" with tier bars.
- **Each area:** a table with "View details ↗", and an "Add part" button per area. All of these do the same as the main Add **[dup]**. An empty area shows "Nothing yet for {area}" with an add button.

### 1h. Not on file (`fp/MissingPart.tsx`)
- **Headline:** "We don't have {part} for the {car} yet."
- **Hidden demand block:** "Asked for by {n} fleets". It never shows because the server strips those counts, so its call is wasted. It also breaks the master-data rule.
- **Buttons:** "Add it now" (owner), "Search a different part".
- **"Quick add preview":** hard-coded path, "Pos: FRONT_LH_RH", "Tier 1 (Recommended)" **[fake]**.
- **Cards:** "Ingestion SLA" and "Clean telemetry" **[fake]**.
- **"Audit fit matrix"** **[dead]**.

### 1i. Part drawer, Find parts (`fp/PartDetailDrawer.tsx`)
- **Header:** name, brand and number with a copy button, tier chip, Verified / Needs checking.
- **Sections:**
  - "Why it fits", with the source link.
  - "Fits these versions".
  - "Same part, other numbers".
  - "Also called" chips. The owner can add an alias (`parts/alias`).
  - "Audit & verification history" is only a fixed status line, not real history **[fake]**.
- **Footer (owner):**
  - "Exclude from this car" asks for the reason and the source with 2 `window.prompt` **[pop-up]**, and the list doesn't refresh afterwards.
  - "Edit" opens the dialog for the car, not for this part **[bug]**.
  - "Confirm", or "Already verified" when it's done.
- This drawer and the Full database drawer (3b) show the same part twice in two different builds **[dup]**.

### 1j. Why it matches (`fp/WhyItMatchesDrawer.tsx`)
- Shows a match summary and "Evidence parameters" as raw keys **[jargon]**.
- It explains Keep and Remove, but has no Keep or Remove buttons **[dead]**.
- No Escape key, no backdrop.

## 2. Advanced tune (`ImportAdvancedTab.tsx`)

### 2a. Problems (`fp/ProblemsEditor.tsx`)
- **Header:** "Diagnostic mapping", "{n} symptoms indexed", "Problems", stats, and "Add problem symptom" (owner).
- **Filter row:** a filter box, plus "Category: All" which is only a label **[dead]**.
- **Table:** columns # / Problem / Customer hint / Likely parts (ranked) / Live / Edit. Each row has a "PRB-xxxxxx" code **[fake]**, and the Live switch is always disabled **[dead]**. Pager.
- **Edit panel:**
  - Text and hint fields.
  - Ranked parts list: move up only, remove, "Add".
  - Active switch.
  - Reason, required ("AUDIT REQUIRED").
  - Buttons: Cancel, "Revert to baseline", "Save changes" (owner; `symptoms`, writes `fleet.master_change_log`).
- **States:** no loading or error. A failed load looks empty.

### 2b. Raw tables
- Three read-only grids (Parts, Same-part brands, Listings), paged 50 at a time.
- "Created" and "Actions" are empty columns. "Cross type" always says "brand". "Match kind" and "Source confidence" are mislabelled.
- "Open on vehicle" goes to Full database for that car.

## 3. Full database (`fd/FullDatabaseTab.tsx`)

- **Status strip:** "INDEX: … FITMENTS", the "SCHEMA" chip, "REPO CACHE HOT ({ms}ms)" **[fake/dup]**.
- **Summary bar:** the car name or "Whole database", "{n} records", filter chips you can remove, and "INDEX {date} · {ms}MS LATENCY" **[jargon]**.
- **Filters** (`fd/FullDatabaseFilterPanel.tsx`; a bottom sheet on phone):
  - search
  - Make / Model / Year (the list is capped at 500 cars **[bug]**)
  - match type (All, Made for the car, Same car diff. badge, Fits the engine, Other brands, Fits by size)
  - area
  - brand checkboxes
  - status
  - "Reset filters"
- **Table** (`fd/FullDatabaseGroupedTable.tsx`), grouped by match type and collapsible:
  - **Part groups:** columns Part / Number / Brand / Area / Cars it fits / Status / View, Edit, Delete. On phone these are cards.
  - **Families group:** Family / Chassis codes / Cars, with "New family", "Add a car", "Remove a car". All three open the same blank editor **[bug]**.
  - **Size-based group:** Name / Number / Brand / Fits cars with / Source, with "Add size-based part", View, Edit, Delete.
  - **"Nothing on file for: …":** shows "+ Add an engine fitment", which opens the general Add dialog.
  - **Pager:** "Next" is almost always disabled **[bug]**.
- **Delete:**
  - Deleting a part uses `window.confirm` **[pop-up]** and marks it rejected (soft).
  - Deleting a size-based part uses `window.confirm` **[pop-up]** and removes it for good.
- **Footer:** "Catalog notice … Zero PII stored. SYSTEM ROLE: OWNER_RW" **[fake]**.
- **States:**
  - Loading, with car-specific wording even when no car is picked.
  - Error with "Retry engine query".
  - No match only when there is search text; filters that match nothing just show "0 of 0".

### 3b. Part drawer, Full database (`fd/FullDatabaseDrawer.tsx`)
- **Header:** brand, type, "AXLE: FRONT", status. A part that isn't verified also shows a "Verified" badge **[bug]**.
- **"Cars it fits":**
  - "{n} MATCHED", "Add a car" (owner).
  - Filters: All / Confirmed / Needs checking.
  - Cars grouped by make, with badges DIRECT / PLATFORM TWIN / SHARED / ENGINE **[jargon]**.
  - Platform twins get "Add this car".
  - Every other car has a ⋯ menu:
    - "Mark confirmed" (with Undo)
    - "Mark needs checking…" (reason dialog)
    - "Change years" (dialog; server error "yearFrom must be <= yearTo" **[jargon]**)
    - "Remove this car" (reason and source dialog)
- **Cross-references:**
  - "INDEX REVISION #n" and the group box with "View group →" **[bug]**: it lands on the wrong tab.
  - "Replaces these factory numbers" table, with "+ Add factory number".
  - "Industry index numbers" table (WVA/FMSI, wear sensor) **[jargon]**, with "+ Add index number".
  - Each row can be removed through an in-app confirm.
  - Only the first 12 rows show.
- **Footer:**
  - "Exclude from car" does the same as each car's "Remove this car" **[dup]**.
  - "Edit".
  - "Confirm fit" confirms the whole part, not one fit (wrong label), and stays clickable after it's done.

### 3c. Dialogs
- **Car family** (`fd/SisterFamiliesSection.tsx`):
  - Fields: name, tick bodies, required source, reason.
  - Buttons: "Preview add" / "Preview remove" / "Apply changes" / "Move from {family}" / "Close".
  - **[bug]** the family is never passed in.
- **Size-based part** (`fd/UniversalPartsSection.tsx`):
  - Fields: spec, value, brand, number, name, connector, source.
  - Buttons: Cancel and Save.
  - **[bug]** a hooks-order crash on first open, and after Save the box stays open.
- **Add / Edit a part** (`AddPartDialog.tsx`):
  1. Category or job, brand rows (brand / number / name / kind), "+ Add another brand", years, position.
  2. "Does the same source also list it for…?" (other versions).
  3. Source link and note.
  4. Review, with "Show cars" (`listing_reach_preview`).
  - Save goes to `save_guided_part`.
  - **[bug]** Edit from Full database opens blank, because it needs a car.
  - There is no saving state, so it can be submitted twice.

## 4. Add parts (`ap/AddPartsTab.tsx`, `ap/AddPartsHome.tsx`)

**Home:** "What are you adding?"
- **Ways in:**
  - "Parts from a catalogue page" (Recommended) → Start
  - "Add more cars to a part already on file" → Find the part
  - "A fluid, oil or size part" → Start
  - "Just one part"
  - "Bulk upload (advanced)"
  - "Part types" (owner)
- **"Recently added (last 5 saves)":**
  - "Open" **[reload]** goes to Find parts in general, not to the part.
  - "Undo" opens a confirm dialog.
  - There is no loading or error state.

### 4a. Catalogue page flow (`ap/catalog/*`)
1. **The page:**
   - Paste a link, or use the "Paste" button. "How to find the part number" opens a 4-step dialog.
   - "What we worked out": the site (trusted or needs checking), and whose catalogue it is.
   - Pick the car maker from tiles.
   - Who made the parts: genuine, or another brand (brand chips).
   - If the site isn't trusted, the owner gets "Trust this site", a dialog that duplicates the Trusted sources add-site dialog **[dup]**.
2. **Cars:**
   - "Years on the page" and frame codes from the link.
   - Search a car. "Show only the versions in these years".
   - Tick by model.
   - Side list "Selected · N cars".
   - "N sister cars", with "Add these cars".
3. **Parts:**
   - Rows of type picker, part number and place (front/rear/No.1–3/left/right/corners).
   - "Add another part", and "Paste several numbers" (dialog).
   - "Already on file · on N cars".
   - "Ask for a part type" (no error handling).
4. **Trust:**
   - Verified / Needs checking per car, with reasons.
   - "Mark many", then "Apply to N cars".
5. **Check and save:**
   - "{p} parts × {c} cars = {f} fits", "Open the page".
   - The "Back to parts" button actually goes back to Trust (wrong label).
   - "Save N parts to M cars", with an error state.
6. **Saved:**
   - "Add more from this page", "Same cars, new page", "See them in Find parts" **[reload]**, "Back to Add parts".
   - "Undo save" has no confirm, but Home's Undo does.

Also: a "Leave without saving?" dialog, and arriving with a car already picked locks that car.

### 4b. Add cars to a part on file (`ap/flows/ExtendPartFlow.tsx`)
- Steps:
  1. Look up the part. The brand defaults to "Toyota" **[bug]**, and a network error shows "Not on file".
  2. The catalogue link (same as 4a step 1).
  3. Cars (same as 4a step 2); cars already on file are locked.
  4. Save, then **[reload]**.
- There is no Saved screen, no undo, and no "leave?" check.

### 4c. Fluid, oil or size part (`ap/flows/FluidPartFlow.tsx`)
- **What is it:** tiles with no loading state, brand, product number, spec in plain words, genuine or other, battery type, the page you found it on.
- **Which cars:** this reuses step 2. Its "Next: the parts" button saves straight away (wrong label), and the side "Save" is a second save button **[dup]**.
- The side panel shows "Change: old → new" for the car specs.
- **Done:** "1 product saved". No undo.

### 4d. Part types (`ap/part-types/PartTypesSettings.tsx`, owner)
- Chip "AP13" **[jargon]**.
- **New type form:** name, code, group, how it fits, spec fields, "Publish".
- **Lists:** the catalogue types (Edit), and requests from staff ("Create part type" / "Decline"; Decline has no confirm).
- Also shows "Sorted by Roam" and "Learned from you".
- Non-owners get the message "owner-only".
- **[bug]** a hooks-order problem.

### 4e. Bulk upload (`im/*`)
1. **Area** (`ImportAreaPicker`): area cards ("Needs checking / Synchronized / Empty", "{n} parts · {m} fits", last import, "Start →") and the auto-match templates. Contains the filler box "Dominion Master Integrity…" **[fake]**.
2. **Upload** (`ImportUploadStep`):
   - Download the template and the vehicle list.
   - Drop a CSV (up to 5,000 rows / 5 MB), or "Paste rows instead".
   - "Upload and check".
   - Filler: "PRICES INCLUDED: None" and "ISOLATED PARSER SANDBOX" **[fake]**. The fix guide can show twice.
3. **Checking** (`ImportStates`): progress "x of y rows" with a made-up time left **[fake]**, "View background jobs", "Cancel check".
4. **Check** (`ImportCheckStep`, `ImportRowTable`, `ImportRowExpanded`, `ImportLineInspector`):
   - Tabs All / Ready / Ready with label / Error / Duplicate / Unchanged.
   - "Will create X parts · add Y fits · update Z".
   - Select all importable, search rows.
   - Expand a row and "Check row" again. "Use this one", "Fix inline", "Dismiss inspector" and the override box are **[dead]**.
   - A line inspector drawer.
   - "Download failed rows", "Check again", "Cancel", "Import N rows".
   - "Dominion Matcher Core v2.4.0" **[fake]**.
5. **Done** (`ImportDoneStep`):
   - Counts, "View in Data quality", "Import more", "Back to areas".
   - "Refresh now" for Find parts.
   - Ledger hash and "TX ID" **[jargon]**.
   - "Revert / Undo Ingestion" only runs a pre-check **[dup]**, since the real undo is in the history.
6. **Import history** (`ImportLedger`):
   - Area chips, "Sync" twice **[dup]**, filter, "Export Full Ledger", "New Batch Import".
   - Rows have "Undo" and "View".
   - "ROLLBACK WINDOW 72H ACTIVE" **[fake]**.
7. **Import detail drawer** (`ImportBatchDrawer`): counts, what changed, rows left out, "Download failed rows", "Undo this import".
8. **Undo import dialog** (`ImportUndoDialog`).
9. **No access** state: "Request access from Owner".

### 4f. Unreachable or URL-only screens **[dead]**
- The old 4-step wizard: Step1TypePicker, Step1Details, Step2ByEngine, Step2BySpec, Step2SpecificCars, Step3ReplacesOe, Step4Review, StepSaved, AddPartsWizardChrome, and their 4 request panels and cancel dialog.
- PlainWordsDrawer.
- AddPartsStatesGallery (`addPartsStates=1`).
- PositionSpecCatalog (`addPartsPositionCatalog=1`).
- Demo capture data (`addPartsCapture=`).

## 5. Trusted sources (`research-engine/TrustedSitesScreen.tsx`)

The wording here is already plain.
- **Header:** "Trusted sources", "Add a site" (owner).
- **Three groups:** Part makers / Car-maker catalogues / Reference only, each with a count. Empty group: "No sites yet."
- **Site row:**
  - Domain link.
  - Read status: "Roam can read it · checked {date}" / "Browser check only" / "Not checked yet".
  - "Pages confirmed: N".
  - "Last reads" (opens the read log).
  - Maker chips: rename, or remove with no confirm **[bug]**.
  - "Recipes (N)".
  - "Mark as browser check / readable".
  - "Remove", with a confirm dialog.
- **Rule card.**
- **Add a trusted site dialog:** address, kind, makers, "automatic reading allowed?" and the date checked.
- **Recipes drawer:** recipe cards with "Test on a car", "Edit" and "Turn off/on" ("Turn on" has no owner tooltip). There is also a recipe form.
- **Test on a car dialog:** make → model → year → version, then a part number, then "Run test" → "Row found" / "Nothing found".
- **States:** loading and error with retry.

## 6. Shared states (`PartsDatabaseStates.tsx`)
- **Loading:** "Loading parts (Querying catalog)", "Catalog shard [syncing]" **[fake]**.
- **Error:** "Retry engine query", "ERR_CATALOG_LOAD", "check platform ops" **[jargon]**.
- **Car not in the catalog:** see 1b.
- **Match types switched off:** "Direct strict mode" **[jargon]**.
- `PartsEmpty` and `PartsZeroCoverage` are never used **[dead]**.
- Outside this section: the sidebar footer "KGN-DC-01 · JMD READY" **[fake]**, in `AdminLayout.tsx`.

## 7. Live data (read-only, 19 Dec 2026)
- **Cars:** 3,180 car versions (119 makes, 1,234 models); 2,395 have a frame code, only 16 have a frame serial range.
- **Coverage:**
  - 63 versions in 13 models have parts.
  - 382 fits: 291 confirmed, 91 needs checking.
  - 174 parts in 172 same-part groups.
- **Pictures:** 71 part pictures have a box marking the part on a saved catalogue diagram (`part_picture_diagram`).
- **Other content:** 13 problems, 7 size-based parts, 1,085 also-called names, 10 trusted sites, 218 imports.
- **Areas:** 18 at the top level, with near-duplicates: "Lighting & Mirrors" / "Lighting & visibility", "Transmission & Drivetrain" / "Transmission", "Electrical & Computers" / "Battery & electrical". Capitals are mixed ("Brake System" vs "Cabin climate").
- **Toyota Roomy:**
  - 6 versions: M900A 2WD 1.0 petrol 2016–2020 and 2020–now; M900A 2WD 1.0 turbo 2018–2020 and 2020–now; M910A 4WD 1.0 petrol 2016–2020 and 2020–now.
  - The 2016–2020 2WD has 149 parts in 11 areas (Brakes 42, Battery & electrical 32, Suspension 18, Cabin climate 17, Cooling 16, Belts & hoses 10, Lighting 9, Engine 2, Exhaust 1, Filters 1, Tyres & wheels 1).
  - Its front brake pads: Toyota 04465-B1190 and 04491-B1190, Daihatsu 04465-B1190 and 04465-B1320, SB Nagamochi BP25562, NiBK PN5562, Akebono AN-754WK, Brembo P 16 013. All are confirmed.
