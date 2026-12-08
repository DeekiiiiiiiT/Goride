# Supplies section — full redesign review (Dominion › Vehicles › Maintenance templates › Supplies)

Rev 1 — 8 Dec 2026. Same method as the Jobs redesign (`docs/jobs-section-full-review.md`): live data first, one fix per problem, then Stitch screens, then the port.
Stitch prompt: `docs/stitch/supplies-library-dominion-prompt.txt`. Screens go in `docs/stitch/supplies-library-dominion/` (PNG + `code.html` per screen).

## 1a. What the live data says (8 Dec, read only, project csfllzzastacofsvcdsc)

- 58 supplies: 57 active, 1 retired (Tire Valve Stem). All 57 have a description.
- Units in use: can 21, tube 12, litre 10, bottle 9, pack 2, piece 2, kit 1 (roll: none).
- Used on jobs (May need lists): Penetrating Oil 32 jobs, Brake Cleaner 25, Electrical Contact Cleaner 25, Dielectric Grease 22, Thread-Locking Fluid 13, Engine Oil 13, Degreaser 11, Anti-Seize Compound 11.
- **5 supplies are on no job**, so no mechanic ever sees them: Penetrating & Light Lubricating Spray, Starting Fluid, Power Steering Fluid, Wax & Grease Remover, High-Temp Bearing Grease.
- Logged by mechanics so far: 3 lines, 3 supplies (Induction / Fuel Injector Cleaner, Throttle body cleaner, EGR & Carbon Cleaner, once each).
- Icons: 14 job icons are reused for supplies; "wind" is on 11 supplies (all the A/C and spray cans). Roam Fleet ignores the icon and always draws `cleaning_services`.
- One name breaks the house style: "Throttle body cleaner" (every other supply is Title Case).
- Name look-alikes checked (pg_trgm): Anti-Seize / Brake Anti-Squeal, Silicone Brake / Silicone Rubber Grease, Battery Terminal Cleaner / Protector, R-134a / R-1234yf. All are real, different products — **no Compare screen needed** (unlike Jobs).

## 0. READ FIRST — Stitch is the spec

1. No UI code until the owner's Stitch screens are in `docs/stitch/supplies-library-dominion/`.
2. Stitch wins on layout, styling and wording. This file wins on data, logic and permissions.
3. Port element for element; content changes only through the Keep / Drop / Add lists in §3.
4. Make the screens in the **same Stitch project as the Jobs library**, so the colourful look carries over. Port uses the Jobs look file (`jobs/jobsLook.tsx`); Review list and History still use `jobsUi.tsx` / `serviceItemsUi.tsx` — don't restyle those.
5. Proof: side-by-side Stitch PNG vs live screenshot per screen, and the done-tests in §5 green.
6. Old Supplies table layout is deleted outright.

## 1. What is wrong today (one fix each)

| # | Problem | Fix |
|---|---|---|
| S1 | One long 57-row alphabetical table. Brake Cleaner sits between Brake Anti-Squeal and Brake Fluid; you can't see what kinds of supplies there are. | Supplies get a **family** (new field, 7 families — §1b). Home page shows one colourful card per family with its supplies inside (Screen 1). |
| S2 | Counts hide in a small pill top right ("Active catalog: 57 \| Archive: 1"). Heading says "Standard consumables". | Hero "Supplies" + four stat tiles: 57 active supplies, 5 on no job (+ **Show them**), most used (Penetrating Oil · 32 jobs), logged by mechanics (3 times). |
| S3 | Every row repeats "Active" in a Status column and shows a code (SUP-00065). | Drop the Status column and codes from rows. Code shows once, small, in the drawer header (search still matches codes). |
| S4 | "On 2 jobs" opens the edit drawer, but you can't see which jobs or whether the supply is Usually or Sometimes needed. Inside the drawer the jobs are tiny inline links. | Drawer gets a **Used on** tab (Screen 4): one row per job — group, job name, Usually / Sometimes, usual quantity, **Open job**, **Remove**. |
| S5 | 5 supplies are on no job; the only hint is a grey "Not on any job" chip. | Amber "On no job yet" chip on the row, an amber stat tile with **Show them**, a filter pill "On no job 5" (Screen 2), and **Add to a job** on those rows. |
| S6 | A supply can only be put on a job from the job's side (job → May need → Add item). | **Add to a job** dialog from the supply (Screen 5): pick a job, Usually / Sometimes, usual quantity, note. Uses the existing `addMayNeed` route. |
| S7 | Nothing shows whether mechanics actually use a supply. | Drawer Used on tab shows "Logged 1 time · last on 4 Dec"; home tile shows the total. Needs a small server count (§1b). |
| S8 | Icons are job icons; 11 spray cans show a "wind" icon; Roam Fleet ignores the icon anyway. | Supply icon set (spray can, tube, bottle, jug, grease tub, kit, piece, sheet) in the drawer picker; a new supply starts with its family's icon; Roam Fleet's "Items used" rows draw the supply's own icon. |
| S9 | Drawer: Cancel is a red outline button (looks like Retire); fields have no preview of what the mechanic sees. | Cancel = secondary. Retire stays red, left side of the footer. Details tab gets a small **"How mechanics see it"** phone card: icon, name, "Supply" chip, "Usually · 1 can", ⓘ description. |
| S10 | Retired is a toggle next to the search; the retired note sits in a grey footer line. | Filter pill "Retired 1". Retired rows show **Restore**; one amber strip at the top: "Restoring puts it back on the May need lists it was on." |
| S11 | Nothing explains how supplies reach the mechanic. | Dismissible **"How supplies work"** strip (remembered per browser): Supply → on a job's May need (Usually / Sometimes) → mechanic sees it while logging that job → saved in the service log. |
| S12 | Loading = 3 grey bars; empty and error are a plain table row. | Glass skeleton cards; empty search card "No supply matches “…”" + **Clear search**; error card "Couldn't load supplies" + **Try again** (Screen 2 bottom). |
| S13 | "Throttle body cleaner" is lower case. | Data fix: rename to "Throttle Body Cleaner" (done in the SQL paste, §4). |

## 1b. New data (server + SQL round)

- **`maintenance_supply.family`** text NOT NULL, one of: `cleaner`, `grease_lube`, `sealant`, `fluid_oil`, `ac`, `tire_wheel`, `workshop`. Backfill all 58 by name:
  - Cleaners & solvents (17): A/C Disinfectant Fogger, A/C Evaporator Cleaner Foam, Battery Terminal Cleaner, Brake Cleaner, Cabin Filter Housing Cleaner, Carburetor Cleaner, Degreaser, DPF Cleaning Fluid, EGR & Carbon Cleaner, Electrical Contact Cleaner, Glass Cleaner, Induction / Fuel Injector Cleaner, MAF Sensor Cleaner, Radiator Flush, Throttle Body Cleaner, Walnut Blasting Media, Wax & Grease Remover.
  - Greases & lubricants (13): Anti-Seize Compound, Assembly Lube, Battery Terminal Protector, Brake Anti-Squeal Compound, Dielectric Grease, High-Temp Bearing Grease, Honing Oil, Penetrating & Light Lubricating Spray, Penetrating Oil, Silicone Brake Grease, Silicone Rubber Grease, Tire Mounting Lube, White Lithium Grease.
  - Fluids & oils (12): AdBlue (Diesel Exhaust Fluid), Brake Fluid, Coolant / Antifreeze, Distilled Water, DPF Regeneration Additive, Engine Oil, EV Battery Coolant, EV Reduction Gear Oil, Hybrid Inverter Coolant (Low-Conductivity), Power Steering Fluid, Transmission Fluid, Washer Fluid.
  - Sealants & thread lockers (5): Exhaust Gasket Sealant / Muffler Cement, RTV Gasket Sealant, Rubber Cement, Thread Sealant, Thread-Locking Fluid.
  - A/C (4): A/C Refrigerant R-1234yf, A/C Refrigerant R-134a, POE Compressor Oil (Non-Conductive), UV Leak Detection Dye.
  - Tires & wheels (4): Tire Patch / Plug Kit, Tire Valve Core, Wheel Weights, Tire Valve Stem (retired).
  - Workshop helpers (3): Plastigauge, Starting Fluid, Valve Grinding Compound.
- Server (`_fleet-server/maintenance_jobs_admin_routes.ts`, fleet-ops): supplies payload and `GET /admin/maintenance/supplies` return `family`, `loggedCount`, `lastLoggedAt` (one grouped count over `maintenance_work_order_line_item` where `item_kind='supply'` — database adds up, never the browser); POST / PATCH accept and check `family`; supply icon keys added to the allowed list.
- Roam Fleet (`ItemsUsedSection.tsx`): supply rows draw the supply's icon instead of always `cleaning_services`.
- Migration file named with the real UTC time (`npx supabase migration new supply_family`); paste file `docs/supply_family_LIVE_apply.sql` ends with the logbook line (committed file does not).

## 2. Screens (Stitch numbering)

| Screen | What | Opened by |
|---|---|---|
| 1 | Supplies home: hero, 4 stat tiles, How supplies work strip, search + pills, 7 family cards with supply rows | Supplies tab |
| 2 | "On no job" filter (5 rows with Add to a job) + empty-search card + error card | "Show them" tile / "On no job" pill |
| 3 | Supply drawer — Details tab (Brake Cleaner), with "How mechanics see it" phone card | Edit on a row; Add supply (empty, title "New supply") |
| 4 | Supply drawer — Used on tab (Brake Cleaner, 25 jobs, logged stats) | Used on tab, or the "25 jobs" chip on a row |
| 5 | Add to a job dialog (Starting Fluid) | Add to a job (row or Used on tab) |
| 6 | Retire supply dialog | Retire supply in the drawer footer |
| 7 | Retired filter (Tire Valve Stem) with Restore and the name-clash error | Retired pill |

## 3. Every screen, every button — Keep / Drop / Add

"canWrite" = today's rule (owner / admin); analysts see everything, no write buttons, rows say **View**.

### Screen 1 — Supplies home (`SuppliesTab`)
- **Keep:** `fetchJobs` + `fetchSupplies` load; search box named "Search supplies" (e2e); matching on name, code, description (`matchesQuery`); **Add supply**; `data-testid="supplies-tab"` and `supply-row-<code>`; row button named "Edit <name>" / "View <name>" (e2e); tab badge via `onCountsChanged`.
- **Add:** hero "Supplies" + line "Cleaners, greases and fluids a mechanic may use on a job."; 4 stat tiles (S2); How supplies work strip + **Got it** (S11); pills **All 57 · Cleaners 17 · Greases 13 · Fluids 12 · Sealants 5 · A/C 4 · Tires & wheels 3 · Workshop 3 · On no job 5 · Retired 1**; one card per family (gradient icon, name, "17 supplies", rows); row = supply icon, name, unit chip ("can"), "25 jobs" chip (opens drawer on Used on) or amber "On no job yet", and **Edit**.
- **Drop:** table header row, Status column, codes on rows, "Standard consumables", "Active catalog / Archive" pill, Active/Retired toggle.

### Screen 2 — On no job / empty / error
- **Keep:** empty search "No supply matches “…”" (+ new **Clear search**); error + **Try again** (`load`).
- **Add:** results title "5 supplies are on no job" + line "Mechanics never see these. Add each to the jobs that use it, or retire it."; rows have **Add to a job** (main) and **Edit**.

### Screen 3 — Supply drawer, Details (`SupplyDrawer`)
- **Keep:** Name (120 max, counter, tidied spaces), Description (required, hint "Shown when someone taps ⓘ while logging."), Unit select (`data.units`), Icon picker (radio group "Icon choices"), Created by / Created / Last modified, error line, **Save supply**, close; `createSupply` / `updateSupply`; dialog named after the supply / "Add supply" (e2e — keep that name for the empty drawer's accessible label even if the visible title reads "New supply").
- **Add:** header: family colour icon, title, chips family + unit, small code "SUP-00002"; tabs **Details · Used on 25**; **Family** select (required); supply icon set (S8); "How mechanics see it" phone card (S9, live as you type); footer left **Retire supply** (red, canWrite, active only).
- **Drop:** red-outline Cancel (now secondary); "Used on" paragraph (moves to Screen 4).

### Screen 4 — Supply drawer, Used on
- **Add:** "Logged 1 time by mechanics · last on 14 Nov" strip, or "Not logged by a mechanic yet" (Brake Cleaner today); rows grouped by job group: job name, Usually / Sometimes chip, "1 can", note, **Open job** (opens `JobDrawer`, as today's `onOpenJob`), **Remove** (`removeMayNeed`, confirm inline); **Add to a job** button at the top (→ Screen 5); empty state "Not on any job yet" + **Add to a job**.

### Screen 5 — Add to a job (new dialog)
- Search "Find a job…", job rows with group chip; jobs that already list this supply are greyed "Already on it"; Usually / Sometimes switch; "Usual quantity" + unit; "Note"; **Cancel** / **Add to job**. Saves with `addMayNeed({ jobId, kind: "supply", itemId, need, qtyHint, note })`, reloads, toast "Starting Fluid added to Fuel Injector Cleaning / Induction Service".

### Screen 6 — Retire supply (`RetireSupplyDialog`)
- **Keep:** the three lines (hidden from May need of N jobs + names; hidden from logging in Roam Fleet; past logs keep it), **Keep it**, **Retire supply** (`retireSupply`), toast with hidden count.

### Screen 7 — Retired filter
- **Keep:** **Restore** (`restoreSupply`, name "Restore <name>"), the name-clash error card with dismiss.
- **Add:** amber strip once at the top; row shows "Was on 1 job: Tire Change".

## 4. Data fixes in the SQL paste
- Rename "Throttle body cleaner" → "Throttle Body Cleaner".
- Family backfill above.

## 5. Done-tests
1. Vitest (`mayNeedModel.test.ts`): family counts, "on no job" filter, jobs-using-supply grouped by group with need + qty.
2. Server test (`maintenance_jobs_admin_routes.test.ts`): family required + checked on POST/PATCH; payload has family, loggedCount, lastLoggedAt.
3. Component test: home renders 7 family cards from a fixture; pills filter; Used on tab lists jobs; Add to a job calls `addMayNeed` with kind supply.
4. Existing e2e `dominion-service-items.spec.ts` test 17 stays green (Add supply, search, Edit <name>, retire, restore, name clash) — plus a new step: Add to a job from the supply drawer (two jobs ticked → both get it).
5. S14: renaming a supply and adding it to a job each write a `platform_revision` row; History's Supplies filter shows them.
6. S15: Roam Fleet test (`itemsUsed.test.ts`): typing "brake cl" in Other item suggests Brake Cleaner; picking it saves `item_kind='supply'` with its id.

## 6. Screens the owner needs to make
Screens 1–7 from `docs/stitch/supplies-library-dominion-prompt.txt`, in the **same Stitch project as the Jobs library**.

## 7. Status
- Rev 1 (8 Dec): review + Stitch prompt written. No code changed. Next: owner makes Screens 1–7 → Round 2 (plan vs screens) → port + server/SQL round.
- **Rev 2 (8 Dec): Round 2 done — screens saved in `docs/stitch/supplies-library-dominion/` (01–07 + DESIGN.md). Plan closed; port is next.** See §8 and §9.
- **Rev 3 (8 Dec): built locally, not live.** All 7 screens ported (SuppliesTab, SupplyDrawer, AddToJobDialog, RetireSupplyDialog, supplyModel). Server: family, logged counts, active-only counts, History "Supplies" kind (S14). Fleet: Other item offers matching Dominion supplies and saves them as source `catalog` (S15); supply rows draw the supply's own icon. SQL: `supabase/migrations/20261208212821_supply_family.sql`, paste copy `docs/supply_family_LIVE_apply.sql` (adds the `catalog` source rule). Tests: admin 661, Fleet 282, server 24 all pass; e2e test 17 wording updated (not run). Screen check vs Stitch done on localhost (matches; 3 small fixes). SQL is live (checked). Left: deploy fleet-ops, release Fleet.

## 8. Round 2 — screens vs plan

All 7 screens match §3 (every button, word and sample value). Port notes, Stitch wins on look:
- Screen 4 PNG is cropped on the right; `code.html` has the hidden parts (Open job ×15, Remove ×15, "+ Add to a job", Close). Port from the code, not the picture.
- Screen 6 PNG shows a serif font (Stitch's fonts didn't load for the picture). Port uses Plus Jakarta Sans / Inter like the rest.
- Screen 2 draws Starting Fluid's icon coral; port uses the family colour (Workshop helpers = indigo → sky).
- Screen 7 draws the restore strip coral (plan said amber) and adds a "Supplies" page title next to the back arrow. Take Stitch's version.

## 9. Full sweep of the section (Rev 2) — redundant / missing

Checked: every admin file that touches supplies, the server routes, Roam Fleet's logging screen, the History tab, and live data.

| # | Found | Fix |
|---|---|---|
| S14 | **Supply changes never reach History.** `platform_revision` has 0 rows for `maintenance_supply` and `maintenance_job_item` (it has 547 for jobs, 838 for schedules). Adding, renaming, retiring a supply, or putting it on / taking it off a job leaves no trace. | Add the existing `trg_master_revision` trigger to both tables (same as jobs); History tab gets a **Supplies** filter (`kind=supplies` → those two tables). |
| S15 | **Mechanics can't pick a supply that isn't on that job's list.** Roam Fleet's Items used shows only the job's May need supplies, plus a free-text "Other item" box. A mechanic who used Brake Cleaner on a job that doesn't list it types it by hand, and it never counts as Brake Cleaner. | Roam Fleet "Other item" name box suggests matching catalogue supplies as you type; picking one saves it as that supply (`item_kind='supply'`). Free text still allowed. |
| S16 | Putting one supply on many jobs means opening the dialog once per job (Brake Cleaner is on 25). | Add to a job dialog lets you tick **several jobs** at once (same Usually/Sometimes, quantity and note for all); button reads "Add to 3 jobs". The Screen 5 picture still fits (one ticked). |
| S17 | Two "used on" counts: the server's `usedOnJobs` and the screen's own recount (`jobsUsingSupply`). They can disagree when a job is retired. | Screens use one count: the server's, counting active jobs only. |
| — | Adding a new supply from a job (May need → New supply) opens the same `SupplyDrawer`. | Not redundant: it's the job → supply direction; the new Add to a job is supply → job. It gets the Family field automatically. Keep. |
| — | Retire keeps the job links (only hides them), so Restore really does put it back on its old May need lists. | Matches the Screen 7 wording. Nothing to change. |
| — | Old table `component_related_supply` (in the baseline file). | Already gone from the live database; nothing uses it. Nothing to do. |
| — | Units (8, "roll" unused) have no Dominion screen. | Not needed: every supply fits a current unit. Leave as is. |

Server/SQL round now also covers S14 (trigger + History filter) and S17. Roam Fleet round covers S15 and the supply icon (S8).
