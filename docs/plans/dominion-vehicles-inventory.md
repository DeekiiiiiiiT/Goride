# Dominion Vehicles — what is on it today (20 Dec 2026)

Page: `?page=motor-vehicles` → `VehicleCatalogManager` → `VehiclesStitchFlow` (screens: home, maker, model, car, add, powertrain, states). Read end to end before moving the section onto the Parts database kit (`parts-database/kit/pdbKit.tsx` + `pdb.css`), like Parts database (PR #157) and Pending catalog (PR #159).

Nothing below is removed in the redesign; items are only restyled, renamed in plain words or moved (behind ⋯ or into a sheet on phone).

## 0. The look today

- **No Vehicles screen uses pdbKit.** Only the car page's Car specs and Coverage tabs sit inside `<div className="pdb">` (`VehiclesStitchFlow.tsx:644, 657`), and even those still use old `PartsButton`, `dominionKit` and hex colours inside.
- Everything else: old `PartsButton` (36 px), `dominionKit` (`D_CARD`, `D_TXT`, `DIcon`, `DCode`, `DPill`, `DStepper`, `DQuestion`), old M3 Tailwind tokens (`bg-surface-container`, `text-on-surface-variant`, `px-margin`), hard-coded hex, `ptStitch` (powertrain), shadcn (edit dialog, legacy tools), lucide icons (model screen, legacy).
- **Likely broken colours:** `dominionKit` reads `--pdb-*` variables, which only exist inside `.pdb`. So cards, pills and codes on home, maker, model, add, the car header and 5 of the 7 tabs probably draw with no fill, border or colour, and no dark mode. (Read in code; not yet seen on screen.)

| Screen / piece | File | Look |
|---|---|---|
| Home | `vehicles-stitch/VehiclesHomeScreen.tsx`, `PowertrainHomeCards.tsx` | old |
| Maker + Edit maker dialog | `VehiclesMakerScreen.tsx`, `EditMakerDialog.tsx` | old |
| Model + Quick view sheet | `VehiclesModelScreen.tsx`, `VehicleSpecificationSheet.tsx` → `VehicleAutoMatchTabs.tsx` | old |
| Add a car (6 steps) | `VehiclesAddCarFlow.tsx` | old |
| Powertrain to check | `PowertrainCheckScreen.tsx` | old (ptStitch) |
| States gallery / loading / error / empty / car not found | `VehiclesStatesGallery.tsx`, `VehiclesStitchFlow.tsx:335-388, 710` | old |
| Car header + tab bar | `VehiclesStitchFlow.tsx:547-627` | old |
| Overview tab (+ powertrain card, maker specs cards) | `VehiclesOverviewTab.tsx`, `PowertrainCard.tsx`, `MakerSpecsCards.tsx`, `manualVerification.tsx` | mixed |
| Car specs tab | `VehiclesCarSpecsTab.tsx` | mixed (in `.pdb`) |
| Service schedule tab | `ScheduleSourcesCard.tsx` | old |
| Parts on file tab | `VehiclesPartsOnFileTab.tsx`, `keyPartsRows.ts` | old |
| Coverage tab (+ saved page overlay, review drawer — shared with Pending catalog) | `research-engine/CarCoverageTab.tsx` | mixed (in `.pdb`) |
| Sister cars tab | `VehiclesSisterTab.tsx` | old |
| History tab | `VehiclesHistoryTab.tsx` | old |
| Add / edit spec panel | `SpecEditorPanel.tsx` | old |
| Edit details dialog (8 tabs) | `VehicleCatalogEditDialog.tsx` (+ `VehicleModelCombobox`, `EngineCatalogSelect`, `BookFieldMark`) | old (shadcn) |
| Retire dialog | `VehiclesStitchFlow.tsx:676-695` | old (hand-made overlay) |
| Import & tools (legacy view) | `VehicleCatalogManager.tsx` (`legacyTools`), `VehicleCatalogTable`, `VehicleCatalogImportDialog`, `CatalogOrphansPanel` | old (shadcn) |
| Vehicle pictures (separate page `vehicle-pictures`, reached from the Vehicles hub, Dominion home and sidebar — not from this flow) | `vehicle-pictures/VehiclePicturesPage.tsx` | old |

## 1. Home

- Header "Vehicles" + "Every car Roam knows, and what each one needs." Buttons **Import & tools** (→ legacy view), **Add a car** (primary).
- Search "Search a car — e.g. Toyota Roomy 2019, M900A, 1KR-FE" (make, model, frame, engine, start year; all words; max 12 results, no "more" hint). "Try:" chips Toyota Roomy / M900A / 1KR-FE / Tank 2019. No match: "No car matches "{q}"." + **Add a car**. Result rows open the car.
- Dashboard error strip + **Try again**.
- 4 tiles: Car versions (expands makers), Cars with parts (→ Parts database), Parts on file (→ Parts database), Waiting to check (→ Pending catalog, amber when > 0). Each tile: "Not loaded" + **Retry** on failure.
- Powertrain cards (hidden when no data): "Powertrain to check" (count, Action required pill, maker avatars, **Review** → powertrain screen); "Powertrain mix" (stacked bar + legend, not clickable).
- "How complete is the catalogue": readiness bar + 4 legend tiles (8–10 / 4–7 / 1–3 / none), "Car specs" chips, "Most complete cars" (See all / Show fewer, row → car, spec chip → Car specs tab; empty + **Add a part**). Skeleton while loading.
- Makers card (count, All N makers / Show top 6, tiles → maker; empty "No makers on file yet.").
- Recently opened (up to 4, from this browser; empty "Cars you open will show here.").
- Recently added parts (**Open parts database**; rows → Parts database search; empty + **Add a part**; skeleton).
- Recently changed cars (row → Car specs or History; empty "No edits yet."; skeleton).
- Needs attention (count; possible duplicates **Review**, cars with no codes **Review**, makers with no logo **Add logos**, rows waiting **Open pending**; empty "Nothing needs attention right now."). On phone it moves to the top.

## 2. Maker

- **Back**, logo, "{make}", "N versions · N models", **Edit maker**, **Add a car** (maker filled in).
- Search "Search {make} models", sort **A–Z** / **Newest first**, model cards (years, "N versions") → model. "Showing X of Y", **Previous** / **Next** (12 a page).
- Edit maker dialog: name (read-only), Country (optional), Logo file (uploads on pick), error line, **Cancel** / **Save**.

## 3. Model

- **Back**, logo, "{make} {model}", "N versions · years", **Add a car** (maker + model filled in). "Same car:" sister chips.
- Filter pills All / 2WD / 4WD / Before the update / After the update (+ Verified by a manual / Unverified once loaded), "Filter versions" box.
- Version rows: years · difference, Looks like a duplicate (amber), manual pill, service-source pill, codes, "Key parts n/10 ready" bar, "N specs on file", **Quick view** (eye → spec sheet: Specification / Factory part numbers / Derived matches / Revision audit), **View car page**.

## 4. Add a car

- **Back to Vehicles**, "Add a car", stepper Maker · Model · Years · Difference · Codes · Review.
- Steps: maker tiles + search (max 24) → model name → from/to years → 2WD/4WD, engine size, fuel, gearbox, "After the update" → frame + engine codes (optional) → review (duplicate warning + **Open existing car**, 4 summary cards each with **Edit**, sister chips).
- Footer: **Cancel** (step 1) / **Back**; **Add car** on review → creates and opens the car.

## 5. Powertrain to check

- **Back to Vehicles**, title, "{N} left", **Reload**. Loading skeleton; error + **Try again**; empty "Every car model is confirmed" + **Back to Vehicles**.
- Rows: car, status pill (Ready to confirm / Data disagrees / Needs checking), what the record says, Powertrain + Fuel pickers, **Confirm** (off until both picked, "Saving…"), disagree strip, save failed + retry, confirmed row fades out after 1.6 s.

## 6. Car page

- **Back to {model} versions**, logo, "{make} {model}", years · difference, codes. **Add spec** (primary), **Edit details**, **Retire** (danger).
- Tabs: Overview · Car specs · Service schedule · Parts on file · Coverage · Sister cars · History (not in the address bar; scroll sideways on phone with no cue).
- Car not found: "We couldn't find that car." + **Back to Vehicles**.

**Overview** — Powertrain card (4 modes: pick/edit, confirmed, re-confirm after a change, worked out; Edit / Cancel / Save and confirm / Confirm; save failed + retry; toast). Facts card (manual pill + line; 8 tiles Production, Body, Drive, Engine, Fuel, Gearbox, Seats, Doors; "Not on file" + **Add** → edit dialog). At a glance (key-parts ring, specs on file / not on file, areas list, up to 4 sister cars **Open**, **View parts on file**). Maker spec cards: Tyres table, Battery, Bulbs (hidden while loading / on error / empty).

**Car specs** — chips (key parts ready, specs confirmed, from a maker's manual), **Add spec**, **Fill this car** (primary). Table of 19 specs in 5 groups: Specification / Value / Trust (Confirmed, Needs checking, Not on file) / Source (+ manual page or placeholder) / **Research this spec** + **Edit**. "Option figures from the maker's manual" card. Phone: table scrolls sideways.

**Service schedule** — loading line; error (no retry); pill "{n} from a maker's note" / "Roam defaults only"; rows: item, interval (+ harder driving), source. No buttons.

**Parts on file** — area cards ("{n} on file" + **Open** / **+ Add parts**); Key parts card "{ready} of 10" + 10 rows (status, pill, part number, **Open** / **+ Add parts**).

**Coverage** (shared pieces with Pending catalog) — skeleton; error + **Try again**; ring "{pct}%" + **Research this model**, **Fill every {model} version**, **Add from a saved page**, **Fill this car** (primary); "needs frame code first" banner + **Find this car's identity**; Key parts tiles (Confirmed → Open, Needs checking → Review, Browser check → Open browser check, Two makers disagree → Choose, Researching, Waiting, Not started → Research this part, Couldn't find → Research again, Not applicable, Waiting for identity); Saved pages read (loading, error + Try again, empty, rows → overlay); Specs tiles; review drawer; saved page overlay (all its states).

**Sister cars** — info strip, empty "No sister cars are linked to this car.", cards (logo, name, versions, **Open**, version list).

**History** — empty "No history on file yet."; timeline rows: date + sentence ("X changed …: old → new", "updated N fields", "recorded a change").

**Add / edit spec panel** — right panel: **×**, "Which spec?" search + list, Value (or 3 wiper boxes), "Where did you find it?" (Owner's manual / Maker's catalogue / Other) + link, This car, other versions (ticks), sister cars (ticks, overlapping years pre-ticked), **Cancel** / **Save to N cars**; toasts for missing value / no car / saved / failed.

**Edit details dialog** — "Edit vehicle", 8 tabs: Identification & core (class, make, model picker or custom make + model, model code, chassis code, trim, trim suffix, emissions prefix, generation, series) · Production (start year*, start month, end year / ongoing, end month) · Dimensions & body (body, doors, length, width, height, wheelbase, ground clearance) · Engine & transmission (engine code, type, L, cc, configuration, hp, torque + unit, gearbox, drive) · Fuel & fluids (category, type, grade, tank + unit, economy, km per fill, oil capacity, coolant) · Wheels & brakes (front/rear brake, brake size, tyre size, bolt pattern, ABS channels, handbrake, wheel offset) · Weights (seats, curb, gross, payload, towing) · Motorcycle (only for motorcycles: 11 fields). Every field has an ⓘ tip. **Cancel** / **Save changes**. (Book-fill banner exists but is not used here.)

**Retire dialog** — "Retire {car}?", "It disappears from Fleet and Plug car pickers. Parts stay on file.", **Keep it** / **Retire**.

## 7. Import & tools (legacy view)

- **Back to Vehicles home**, breadcrumb, "Vehicle catalog" + count line.
- Broken catalog links box (hidden when none; refresh; up to 50 lines).
- Search, Class select (All / Cars / Motorcycles), **Import CSV**, **Export CSV**, **Add vehicle**. Error box, spinner.
- Table: Make, Model, Year, Fuel, Body, Status, Actions (**View specs**, **Edit**, **Delete**); empty "The data is not in yet."; inline spec sheet.
- Import dialog: preview (unknown columns block, ready / update / skipped counts, duplicate check, "Update cars that already exist" tick, parse issues, **Cancel** / **Import**) → importing (row X of Y, can't close) → result (successful / nothing new / columns not stored / failed / partial, error list, **Undo this import**, **Done**).
- Delete dialog (dependency counts, **Delete** / **Delete anyway**). Force undo dialog (type the phrase, **Force undo batch**).

## 8. Vehicle pictures (separate page)

Header + **Back to Vehicles**; error / loading; 5 banners (key rejected, paused + **Turn AI pictures off**, off, 80% budget, remake paused); 4 count tiles (Ready / Being made / Failed / Stale) as filters; AI settings card (spend bar, On/Off switch, **Remake all from older prompt**); search + Colour / Status / Rating + **Stale look**; grid (empty / no match + **Clear filters**; cards + **Open**); pager; toast. Drawer: **Looks good** / **Looks wrong** → **Regenerate**, how it was made, versions, **Regenerate**, **Upload replacement** (drop zone panel), **Restore previous**, **Remove picture**, **Close**. Dialogs: Make a new picture? · Remove this picture? · Remake older pictures?

## 9. Faults found while reading (fixed in the rebuild unless marked)

1. Colours missing outside `.pdb` (section 0).
2. Fake numbers: other versions always "4 specs on file" (`VehiclesStitchFlow.tsx:250`); key-parts "of N" is 10, `parts.length` or `jobs.length` depending on the screen; Overview "not on file" = 17 − n but there are 19 specs.
3. Hard-coded "roomy 2014" in the empty state and states gallery.
4. Add a car starts filled with Roomy values (2016–2020, 2WD, 1.0, Petrol, CVT, M900A, 1KR-FE); "After the update" is never saved; no year checks; unlisted maker can't be added; no error when saving fails.
5. Spec panel starts with fake values and source `https://example.com/source`; "Edit" on a spec row opens a blank Add panel; source type and passenger/rear wiper sizes are never saved; toast Undo does nothing; Cancel is red.
6. A failed car-list load, retire or edit-details save shows nothing. Retire leaves the car in the list until reload. Edit details: no checks, start year can save as 0.
7. States gallery Retire button retires a real car.
8. No loading / error states on History, Sister cars, Parts on file, Overview (shows zeros while loading); Schedule error has no retry.
9. "Open" on Parts on file goes to Find parts with no car filter (full page reload).
10. Home: "Review" / "Add logos" only open the first match; "Car versions" tile only expands the makers list.
11. Model "Before / After the update" is a fixed 2020 cut-off, not real data.
12. No empty state for maker search or model filter.
13. Screen and tab are not in the address bar: browser Back leaves Vehicles.
14. Touch targets under 44 px nearly everywhere (28–40 px buttons, 26 px chips, 18 px ⓘ).
15. Jargon: SYS_ID, Derived matches, Revision audit, RAW DATA, Emissions Prefix, Trim Suffix Code, "variants", "Batch id", PostgREST/SQL text, "dangling catalog ids", raw column names in History, GEMINI_API_KEY.
16. Retire dialog and Edit maker have no Escape / focus trap; Edit maker uploads the logo before Save; legacy "Delete anyway" needs no typed confirm.
17. Powertrain cards say "car models" but count versions.
18. Retire calls DELETE, not a retired status (server behaviour — check before changing; may stay as is).
