# Second opinion: Dominion "Pending catalog" as one job per car

Read-only review, 31 Dec 2026. Repo `C:/Roam/Goride`; live database `csfllzzastacofsvcdsc`, SELECT only. No names, emails, plates or chassis numbers are in this report. Car models and counts are included because the proposal names them.

## 1. Verdict in five plain lines

1. The five-step story points the right way, but it should be four steps: merge Manual and Schedule, keep the car match, catalogue page, and parts-to-serve; work every step out live from the data, never from a saved tick.
2. "Added automatically" is mostly a lie: 61 of the 90 rows are saved-page saves made by a person but recorded with no actor, not jobs closed because the answer was already on file (only 29 are).
3. "Verified by manual" does not mean the car has a maker schedule: under `mm_car_schedule` only 12 of the 618 verified cars get any maker-manual rule; the others get only Roam's general schedule. 36 (own platform) and 48 (earlier basis) are both wrong, and 42 is only the platform/family-template count, not what `mm_car_schedule` actually returns.
4. The grade conflict is real and unsafe: both stored grades are unproven and the manuals print no grade; the pages are internally consistent, and only 23 of the Roomy's 154 listings link to a confirmed part. Do not call the Roomy's listings ready until the grade is settled.
5. The Fleet request path is broken before its trigger: adding an unmatched Fleet car creates no request, and the one "ask Roam to add this car" insert fails against the live table, so no research job appears and the Fleet car stays parked.

## 2. Claims A to I

### A. 176 part and spec rows; 15 browser checks and 3 specs open, all Roomy; two Roam Plug cars wait in Vehicles

**Agree, with one nuance.** Live `catalog_research_job` on 31 Dec:
- part: added 37, auto_added 65, browser_check 15, failed 5, not_found 26 = 148;
- spec: auto_added 25, needs_review 3 = 28;
- total part + spec = **176**;
- open browser checks = **15** (11 on the 2016–2020 Roomy row, 4 on the 2020-on Roomy row);
- open specs = **3**, all `battery_type` on the 2020-on Roomy row.

So "all Roomy" is true at model level, but the 15 browser checks are on **two different Roomy versions**, not one car row. `explorer.waiting_vehicle` has 2 open rows and 2 open jobs; both vehicle jobs are `needs_review`, `origin = plug`. The Vehicles tab counts need-review vehicle jobs, so "two Roam Plug cars wait" is true. Proof: live queries above; the tab counts come from `apps/admin/src/components/admin/vehicle-catalog/PendingVehicleCatalogManager.tsx:50-63` and `apps/admin/src/components/admin/vehicle-catalog/pending-parts/PendingCatalogShell.tsx:78-83`.

### B. 3,136 live cars: 618 verified, 14 other years, 2,504 no manual

**Agree.** Live `vehicle_manual_status` on 31 Dec: 3,136 / 618 / 14 / 2,504. The view is defined from checked manuals and their active spec rows (`maintenance_manual_spec_row_car` + manual status `checked`), or `vehicle_catalog.added_from_manual_id` when the manual is checked. `docs/plans/vehicles-one-ledger.md:6-7` reported the same 618 verified on 29 Dec.

### C. Count of verified cars with a schedule

**Wrong; the right number on `mm_car_schedule`'s own rules is 12, not 36, 48 or 42.**

Read-only run of `mm_car_schedule(vehicle_catalog_id)` over the 618 `verified` cars:
- all 618 get at least one rule (Roam's general/global rules);
- **12** get at least one rule whose `template_scope = 'platform'` and `source_type = 'maker_manual'`;
- **606** get only Roam's general (`roam_policy`) rules.

Why 36 and 48 are misleading:
- 36 verified cars sit on a platform that has at least one `maintenance_task_templates` row; 6 more sit on a child platform whose `parent_id` has one = **42** whose own or parent platform holds a template.
- But holding a template is not the same as the rule fitting the car. `mm_car_schedule` calls `mm_pick_part_rule`, which checks the rule's years, vehicle class, component applicability, and `maintenance_rule_fits_car` (book dates/engine/gearbox remarks), then picks one rule per part. That leaves 12.
- Proof: live `pg_get_functiondef` of `mm_car_schedule` and `mm_pick_part_rule`; the read-only aggregate by `template_scope='platform'`/`source_type='maker_manual'`. For example, the Roomy's schedule book is dated from 2020 while that car is 2016–2020, so its 2016–2020 rules are refused as built outside the book's dates.

### D. Fleet Roomy and C-HR get 16 rules, none their own; why no schedule came out of their manuals

**Agree on the 16/0; the reasons are "not read" for the owner's manuals and "set aside, and the book dates do not cover the car" for the Roomy's maintenance list.**

Live `mm_car_schedule` for both car rows: 16 rules each, all `template_scope = 'global'` / `source_type = 'roam_policy'`, 0 platform/maker_manual rules.

What is on file:
- Roomy: three owner's manuals and one separate maintenance-list book (`doc_type = schedule`). The owner's manuals had only 7–8 pages read each (mostly spec pages: bulbs, fluids, fuel, tyres); the maintenance-list book had page 5 read and 7 rows found, producing 36 template rows (27 active, 8 archived as needs_checking, 1 archived retired).
- C-HR: two owner's manuals, 5–7 pages read each, again only spec pages; no maintenance-list/schedule book exists.
- The Roomy maintenance list has 27 active rules for 2020-on, 8 archived `needs_checking` rules for 2016–2020, and 1 archived `retired` rule (live query). The book's `year_from = 2020`; the car's build years are 2016–2020. So the rules that would fit this car were **set aside** (archived as needs_checking), and `mm_manual_covers_car` additionally returns "it was built outside the book's dates" for that book and car, so `maintenance_rule_fits_car` refuses the rules. The active 2020-on rules do not fit a 2016–2020 car.
- C-HR has no schedule rows at all. The only `set_aside_kind` rows on the Roomy are two duplicate bulb specs, not schedule rules.

Proof: live queries on `mm_manual_covers_car`, `maintenance_manual_page_job`, `maintenance_task_templates` (including archived) and `maintenance_manual_spec_row`; `maintenance_manual_routes.ts:944-967` shows how manual completion treats schedule rules separately from specs.

### E. C-HR has 0 part listings; its catalogue pages brought sections only

**Agree.** Live: 0 `part_listing` rows on the C-HR car row; 2 `car_catalogue_page` rows (Amayama and YoshiParts), both with `exact_frame = false`, and 172 `car_catalogue_section` rows. There are 0 `research_saved_page` rows for that car, so no section page was ever read/saved for parts. This matches the design: a main page only creates section names/pictures and never adds parts (`catalogue_section_routes.ts:114-136`, `docs/plans/parts-catalogue-layout.md:126-141`), and saved-page uploads that look like a main page are turned away (`research_saved_page_routes.ts:631-635`).

### F. Grades do not match; which side is wrong; are the Roomy's 154 listings safe?

**Incomplete, and the useful answer is "the stored grade is the unproven side; the listings are not safe to call confirmed for this car."**

On live:
- Both car rows have a `vehicle_catalog_code` row for `code_type = 'full_model'` with `status = 'needs_check'` and `source_kind = 'catalogue'`; that is not a confirmed code.
- The manuals print only the chassis/model code and **no grade**: `maintenance_manual.type_codes` for the Roomy and C-HR manuals has `grade = null`. So the manual cannot prove either stored grade, despite `vehicle_catalog.source = 'manual'`.
- Both catalogue pages for the Roomy show the same page grade, and the YoshiParts page is `exact_frame = true`; both C-HR pages show the same page grade and are `exact_frame = false`.
- The pages are allowed to differ in grade: rule 9 only requires frame, engine and build dates, and says "the grade may differ" (`catalogue_section_routes.ts:114-136`, `docs/plans/parts-catalogue-layout.md:139`). Section pages accept any grade previously attached to the car or remembered for it (`research_saved_page_routes.ts:663-688`).
- Therefore the **stored grade is the side to correct/verify, not the side to trust**. The page grade is the only concrete grade evidence on file; whether the physical car is the stored grade or the page grade needs the ID label/maker source. Do not change the stored grade from a catalogue page alone, and do not call the car "ready" while they disagree.
- Roomy listings: 154 rows; `trust = confirmed` 149, `needs_checking` 5. Only **23** of the 154 relate to a `part_master` whose `catalog_decision = 'confirmed'`; **127** relate only to a pending part, and **4** have no part master. Of the saved section pages that produced evidence, 7 carry the page grade and 24 have no grade recorded; 18 listing evidence URLs name the page grade and none names the stored grade. They are safe only as page-grade listing evidence, not as confirmed parts for the stored grade.

Proof: live queries on `vehicle_catalog_code`, `maintenance_manual.type_codes`, `car_catalogue_page`, `research_saved_page`, `part_listing`, `part_master`; `docs/plans/parts-catalogue-layout.md:139`; `docs/plans/vehicles-one-ledger.md:19-24`.

### G. Nothing tells the owner a matched car still lacks a schedule or parts

**Incomplete.** As written it is wrong: the car page does show it. `VehiclesOverviewTab.tsx:74,105-110` shows a "key parts ready" ring and the specs-on-file/not-on-file counts; `VehiclesCarPage.tsx:51-58` has Service and Parts tabs; `ScheduleSourcesCard.tsx:60-71` shows "N from the car maker" or **"Roam numbers only"**. However, there is no job-level "this matched car needs a schedule/parts" card on Pending catalog or the home, no notification, and Data quality only has general counts (`docs/plans/data-quality-redesign.md:64-65`). The data-quality redesign that would carry more is built but **not live** (`docs/plans/data-quality-redesign.md:5-6`). So the gap is real at the worklist level, not literally "nothing anywhere".

### H. Practice mode is on, yet many rows say "Added automatically"; Claude thinks they are mostly jobs closed because the answer was already on file

**Wrong.** `catalog_research_settings.shadow_mode = true`. Live `auto_added` = 90 rows: 65 part + 25 spec.

- 29 are genuine "already on file" closes: **all 25 spec rows** and 4 part rows have a `catalog_research_event` `step = close`, `outcome = already_on_file`. That is the rule from `20261127132914_research_close_covered_checks.sql:1-21,129-153`.
- **61 part jobs are not that** (82 proposal rows among them). They have `step = promote`, `outcome = auto_added`, `actor` null, created from a `browser_check` job logged with `source = saved_page`; the sample event pair is 0.2 seconds apart (browser check created, then promote auto_added). Their proposals have `route = review`, `trust_route = owner_browser`, `status = promoted`. They are saved-page/human-browser saves, not "already on file" and not the AI's own auto-add.
- Under shadow mode the worker itself routes to review, not auto (`catalog_research_route.ts:181-188`). The mislabel comes from `promote_part_proposal`: it sets job state to `auto_added` whenever `p_actor IS NULL` (`20261101163023_catalog_research_fixes_promote_claim.sql:31`).
- So 29 of 90 (32%) are already-on-file closes; 61 (68%) are human saved-page saves wearing the "automatic" label. The option is not "mostly already on file"; it is "mostly mislabelled human work".

Proof: live `catalog_research_job` / `catalog_research_event` / `catalog_part_proposal` queries; migrations and routes cited.

### I. Fleet blocks a car until matched; a new unmatched Fleet car creates a research job via the trigger; can the owner answer it today, and does Fleet unblock?

**Wrong as a live path; the gate half is true.**

- **Gate is real.** `vehicle_catalog_gate.ts:208-225` refuses operational writes when the KV vehicle is not matched; `ApplyCatalogGateOnCreate` parks an unmatched car as `pending_catalog` and forces Inactive (`vehicle_catalog_gate.ts:297-343`). Fleet shows "Pick from catalog" and "View pending requests" (`VehicleDetailCatalogGate.tsx:104-184`).
- **Adding a car does not create a pending request.** The only caller of `upsertPendingFromKvVehicle` is the Find Parts `catalog-request` route (`fleet_find_parts_routes.ts:737-757`). A normal "add vehicle" performs no insert into `vehicle_catalog_pending_requests`; there is no trigger on `fleet.vehicles`.
- **Even the Find Parts request fails today.** `vehicle_catalog_pending_queries.ts:99-132` sends 23 keys; the live `vehicle_catalog_pending_requests` table is missing 14 of them (read-only `information_schema` comparison). The retry loop only knows 4 optional columns (`vehicle_catalog_pending_queries.ts:136-168`); the first missing key is not one of those, so the insert throws and no row is created. Live table has exactly one pending request ever, rejected in April; both live Fleet vehicles are matched, so there is no current Fleet request to observe.
- **If a request row existed**, the trigger is present (live `pg_trigger`: `vehicle_catalog_pending_research_job` -> `catalog_research_enqueue_vehicle_job`). The live function inserts a `vehicle` job with `pending_request_id`, and for an existing group increments `fleet_count`. The worker runs vehicle research and writes a `catalog_vehicle_proposal` (`catalog_research_worker.ts:231-289`). The owner can then approve it in Pending catalog -> Vehicles -> car drawer: `ResearchVehiclesTab.tsx:449-451` calls `researchApi.approveVehicle`. The route calls `approve_vehicle_proposal` and then `linkFleetVehicleAfterProposalApprove` (`research_engine_routes.ts:180-199`), which sets the KV vehicle to `matched` and links same make/model/year sibling requests (`pending_catalog_link.ts:40-113,182-225`). That is what unblocks the gate. The same-make/model/year second request is linked through `linkMatchingFleetVehicles` when it fits; if it is a different version it is left waiting and `queueResearchForWaitingRequests` creates a new job (`pending_catalog_link.ts:123-174`). Note the trigger itself only points the job at the first `pending_request_id`; sibling linking is what saves the second request.
- **Net:** today the Fleet path is dead at the request insert; on paper, once the insert is fixed, the owner can answer in the Vehicles tab and the Fleet car then unblocks. The owner cannot answer an unmatched Fleet car that never got a request because no job exists.

Proof: code lines above and live schema/trigger/request-count queries.

## 3. Missing scenarios

| Situation | What happens now | What should happen |
|---|---|---|
| **Roam Fleet: owner adds an unmatched car** | Car is parked (`pending_catalog`, Inactive); no pending request, no research job. Fleet shows Pick from catalog / View pending requests. | Adding a car creates (or offers a clear "ask Roam to add this car") a request; one car job appears in Dominion; owner sees the count waiting, never the company or person; approval unblocks the car. |
| **Roam Fleet: "find parts" for an unmatched car, "ask Roam to add this car"** | Server builds a row with columns the live table does not have; insert throws; no request, no job, no answer path. | Fix the column list to the live schema; write `proposed_year` and the other real columns; show success/failure in Fleet; ensure the trigger job appears. |
| **Roam Fleet: car matched later by "Pick from catalog"** | Car unblocks, but no car job exists; missing manual/schedule/parts shows only on the car page and general Data quality. | Every matched car gets a job (or a visible "not ready" state) so the owner sees the missing master data and can add it. |
| **Roam Fleet: car removed while parked** | `supersedePendingRequestsForVehicle` exists but has no caller in the repo; a pending request can remain open. | Removing the car closes/supersedes its open request and any open job with no remaining cars; no stale "waiting" count. |
| **Roam Plug: person adds a car that papers do not settle** | One `explorer.waiting_vehicle` row joins one research job (`origin = plug`); Dominion shows a Roam Plug mark and a count; after an answer the car is re-matched, the person is alerted, and the job closes. | Keep this. Never show the person our database gaps or ask them to pick a version. One job per car, not per person. |
| **Roam Plug: two people add the same car** | One job per different car; multiple waiting rows share it; one answer can settle both (the plan says one job and one alert each). Live shows 2 separate open cars/jobs, which is expected for different cars. | Keep one job per exact car; one answer updates every linked waiting row; if two versions fit the same papers, keep both waiting until a label settles it. |
| **Roam Plug: person removes the car while waiting** | The waiting row closes and the job closes to `added`/`not_found` when no waiting rows remain (triggers in `20261230175247_plug_waiting_cars.sql:89-105`). | Keep; also delete the label photo and stop alerts (already designed in `plug-vehicle-verify.md:98`). |
| **Roam Driver: driver uses a parked Fleet car** | Fuel/trip/assignment writes are refused by the catalog gate; driver cannot operate the car. | Keep the block; make sure the Fleet owner sees the car's job and the car unblocks as soon as the match is approved. Do not show the driver master-data gaps. |
| **Dominion: owner starts a car no one has yet** | No job exists unless the owner uses Fill this car/model or adds a part request; there is no "start a car" from the pending page. | Allow "start a car" from the job list (search by make/model/year), create one car job, and keep the owner as the only manual uploader. |
| **Two catalogue cars are joined** | `catalog_join_cars` refuses if either car has a part listing, fit, OE number, catalogue page, or schedule (`20261230004003_vehicles_one_fact_one_place.sql:469-475`). A job/pages keyed to the dropped car would be left behind. | Allow the owner to join only after showing/moving the pages, listings and codes to the kept car; move the job and its steps; undo restores them. Never silently drop catalogue pages. |
| **A manual is replaced** | A new book is uploaded; `vehicle_manual_status` and `mm_car_schedule` recompute from checked manuals; old wait/draft work is re-placed. There is no stored job step to become stale. | Keep live recomputation; when the new book is approved, recheck the car's schedule step, do not touch its catalogue pages or part listings, and show "manual changed" in History. |
| **A wrong match is undone** | Roam Plug has a turn-down path for a saved code (`plug_waiting_routes.ts:110-126`) and rechecks waiting cars. Fleet has no "unmatch" route; it can only align to another catalog row. Dominion has no unapprove for an approved vehicle proposal. | One undo at car level: return to "which car", recheck every step, keep or move catalogue pages/listings, and re-open/park affected Fleet cars and Plug cars. Do not leave pages pointing at a wrong version. |
| **A car is sold in several markets** | `vehicle_catalog.market` exists, but the trigger's job key is make:model:year only (live trigger definition), so two markets collapse into one job; the worker has no market field in its prompt. | One job per car row + market; put market in the job key and the manual/schedule/parts selection; keep market-specific codes and pages apart. Roam Plug's label answer already checks market. |

## 4. Answers to the nine questions

### 1. Is five steps right? What merge, drop or reorder?

**Four steps, not five. Merge Manual and Schedule into one step.**

1. **Which car** (the only gate): exact match, version, or clearer label; unmatched Fleet first; wrong-match undo.
2. **Manual and schedule**: one upload action ("find it, then upload it"), then show the schedule source separately: printed in the book / check the maintenance booklet / no maker schedule -> use the general schedule, labelled. This keeps the owner's rule that a manual does not equal a schedule, without making the owner do a second upload.
3. **Catalogue page**: main page and section pages, warn on a different grade, refuse wrong car/unsupported site.
4. **Parts to serve the car**: the required-parts checklist by powertrain, unclear numbers to the owner, "not on this car".

Drop "Service parts" as a separate top-level step; it is the checklist inside step 4. History is not a step. Do not reorder: car first, book second, catalogue page third, parts last.

### 2. Missing scenarios

See the table in section 3. The shortest list of what the proposal must add:
- Fleet add -> request -> job (and fix the insert); Fleet removal closes the request; Fleet unmatched car that gets matched later still gets a job.
- Roam Driver's parked-car experience; Dominion "start a car".
- Join/undo of two catalogue cars that already have pages/parts (currently refused).
- Manual replacement rechecking the schedule only, not wiping pages.
- Wrong-match undo for Fleet and Dominion, not only Roam Plug label codes.
- Market-specific car rows/jobs.
- Two same-car requests sharing one job without losing the second request's link.

### 3. One job per what? How do steps share work?

**One job per exact car row (`vehicle_catalog_id`), not per model, not per person.** The job is the demand/decision wrapper around the car. The work inside it is shared:
- **Manual and schedule** are shared at platform/family + engine + years (+ market): upload the book once, link it to every car it covers; the car's step asks "does a checked book cover this car?" and "does `mm_car_schedule` return a maker rule?". The job card can say "this book covers N cars".
- **Catalogue page** is per car + site + grade, because pages are exact-version evidence; a main page may be attached to several grades only when the grade is explicit, not copied silently.
- **Required parts** are per car + powertrain; a part listing can be shared through interchange groups but the fit/trust is per car.
- Two people with the same car share one job; two cars that share a manual share the upload, not the job. Joining duplicate cars must move the job and its pages to the kept row.

### 4. Stored step progress or worked out live?

**Worked out live from the data.** Do not store "step done". Store only facts (uploads, accepted pages, decisions, dossiers, requests, dismissals) and compute the five step states with one view/RPC each time. `catalog_research_job.step_done` already exists and is set in worker code (`catalog_research_worker.ts:621-623`); it is exactly the kind of flag that will say "done" after a manual is replaced, a grade is corrected, or a car is joined. Live derivation also matches how `vehicle_manual_status` and `mm_car_schedule` already work. Store a job's existence/queue state only, never its "done" ticks.

### 5. Exactly which parts must be on file before a car is "ready"?

**First separate "the app can use the car" from "our master data is ready".** The Roam Plug person's "ready" stays at match (see 6). For the internal **Parts ready** badge and the job's done state, require the following part numbers, using existing part types, and let the car's manual mark any item "not on this car":

- **Petrol:** engine oil (`oil`), oil filter (`oil_filter`), air filter (`air_filter`), spark plugs (`spark_plugs`), thermostat (`thermostat`), drive belt (`belt`), brake pads (`brakes`), brake rotors (`brake_rotor`), cabin filter (`cabin_filter`), wiper blades (`wipers`), shock absorbers (`shock_absorber`).
- **Hybrid:** the petrol list; drop drive belt only where the manual shows no belt-driven accessory; no extra hybrid-only wear part is required by default.
- **Diesel:** engine oil, oil filter, air filter, cabin filter, brake pads, brake rotors, wiper blades, shock absorbers; **fuel filter (`fuel_filter`)** and **glow plugs (`glow_plugs`)** instead of spark plugs; drive belt only if fitted. DPF and AdBlue are service items, not required part numbers.
- **Electric:** cabin filter, brake pads, brake rotors, wiper blades, shock absorbers; **no** engine oil, oil filter, air filter, spark plugs, thermostat, drive belt or fuel filter. Add transmission/reduction-gear oil (`transmission`) only where the maker lists it.
- **Any car:** brake fluid and coolant are required as **specs**, not as part numbers. Anything the manual says is not on this car is exempt.

This is deliberately the same shape as the existing ten key parts (`vehicles-stitch/keyPartsRows.ts:18-29`), with powertrain removals already hinted at in Roam Plug's general plan (`my_vehicle.ts:87-102`: diesel/electric drop spark plugs; electric drops oil, oil filter, fuel filter, air filter, belt, timing belt, transmission).

### 6. When should "your car is ready" go out?

**At the match, as now.** `explorer.cars_ready` selects waiting rows whose car is linked to the catalogue and whose closed reason is `ready`; the alert is sent immediately and retried each morning (`car_ready.ts:10-16`). Waiting for a manual, schedule or parts would leave the person with a working general service plan and no explanation, and would force Roam Plug to talk about what our database lacks. Keep one alert, at match; make "ready" mean "your car is set up", not "our master data is complete". Master-data completeness belongs to the Dominion job, never to the Roam Plug user.

### 7. Research engine: keep, shrink or switch off? Cost and what it found

**Shrink it; do not keep it as an automatic filler, and do not switch off the job/ browser-check path.**

Live on 31 Dec:
- 178 research jobs since 1 Nov: part added 37, part auto_added 65, part browser_check 15, part failed 5, part not_found 26; spec auto_added 25, spec needs_review 3; vehicle needs_review 2.
- Events: 83 research `ok`, 98 browser checks created, 29 closed `already_on_file`, 47 `promote added`, 82 `promote auto_added`, 8 worker errors.
- Of the 90 "auto_added": 25 specs and 4 parts are genuine already-on-file closes; 61 are saved-page human saves mislabelled auto. So the engine's own AI did **not** auto-add a single part in shadow mode. The visible successes are mostly work the owner did in the saved-page/browser flow; AI research produced 26 not-found, 5 failed, and a large queue of browser checks.
- Cost: daily cap `$1.35` (`catalog_research_settings.daily_spend_usd`). Saved-page AI costs recorded total `$0.20` across 35 pages. There is no per-job AI cost table I could find, so total engine spend is **not proven** beyond the cap; the cap is low, so the problem is wasted owner attention, not money.

Recommendation: keep one demand-driven car job list; keep the owner browser check and saved-page reading; turn off the automatic broad sweep/fill and keep shadow mode from auto-promoting anything. Ask the owner to start a car; do not spend AI on 2,504 unused cars.

### 8. What can be reused, what must change, what can go? (against `dominion-pending-catalog-inventory.md`)

**Reuse as it is**
- Review drawer states for parts/specs, the question card, "Added — pick the part", "Couldn't find/Research again", undo auto-add (`inventory.md` §4).
- Saved-page overlay, its stop cards, suggestions and "Sorted by Roam" (§5).
- Vehicle proposal drawer/model review and duplicate check (§6).
- Auto-match conflict review and batch rules (§7) — move, do not rebuild.
- Settings/health: engine pause, practice mode, cost cap, problems, trusted sources (§8).
- Shared ReKit/pdb kit, notice banners, Export CSV, re-run waiting jobs (behind ⋯), trusted sources link.

**Must change**
- `PendingVehicleCatalogManager.tsx`: one car-job list (Needs you + History), not four tabs.
- `PendingCatalogShell.tsx`: remove top-level Parts/Vehicles/Matches/Settings tabs; Settings behind ⋯; counts show cars needing you, not open rows.
- `ResearchPartsTab.tsx`: its rows become the per-car part step/history; keep search and "needs you" filters.
- `ResearchVehiclesTab.tsx`: keep as step 1 / "cars to check"; unmatched Fleet needs a car-job entry, not only a separate Vehicles tab.
- `AutoMatchConflictsTab.tsx`: move to Data quality (once that page is live), keep the real drawing, remove the fake heatmap.
- `SavedPageOverlay.tsx`: entry point from the car's page step, not the research screen; keep all stop cards.
- Wording: "Added automatically" must distinguish a saved-page human save from an engine auto-add; `promote_part_proposal` must record the actor.
- Sidebar badge (inventory outside-focus note): count the same car jobs as the page.

**Can go**
- The 10 filter chips, 4 count tiles and "Added this week" as the page's frame; the separate Parts/Vehicles/Matches/Settings tab bar; the old `pendingParts.css`; fake heatmap/geometry content; separate vehicle "Matches to check" list on this page; "Re-run waiting jobs" and Export CSV as header main actions (keep in ⋯/History). Do not lose export, re-run, audit trail, reject reasons, market filter, the browser-check question flow, the fleet hand-answer flow, or the "already on file" close.

### 9. Smallest first version that helps the owner with the Roomy, C-HR and Lafesta

**Build one car-job page, driven by live data, for cars with demand or owner-started, and reuse the existing upload/review pieces.** P0:
- One screen: "Needs you" cards (one per car) + History; a "start a car" search. No separate tabs.
- Each car card: four steps (Which car, Manual & schedule, Catalogue page, Parts to serve) and one next button; statuses live from `vehicle_manual_status`, `mm_car_schedule`, `car_catalogue_page`/`car_catalogue_section`, `part_listing`/`part_master`.
- Step 2: upload manual/schedule book with the existing manual flow; show "Roomy has no book covering 2016–2020; C-HR has no schedule book; Lafesta has neither."
- Step 3: reuse Add catalogue page/SavedPageOverlay; show the grade warning on the Roomy and C-HR; C-HR's next action is "upload a section page" (it has sections but no parts); Lafesta starts with a main page.
- Step 4: the required-parts checklist above, with "not on this car"; open browser checks (15 Roomy) and 3 specs grouped inside the Roomy card; the 154 listings get a clear "page grade, not stored grade; 23 confirmed parts, 127 pending" warning.
- Move Matches to check to Data quality only when that redesign is live; until then keep it reachable from the car card / ⋯ and do not lose it. Settings behind ⋯.
- Fix the Fleet request insert and make adding an unmatched Fleet car create a request/job as a separate P0 correctness item; it is small and prevents silent parked cars.

P1: merge/undo of duplicate catalogue cars; market in job key; manual replacement "changed" notice; export/re-run; owner-started bulk fill. Cut for v1: automatic AI sweep, shadow auto-add, model-level research, rich history.

## 5. The workflow I would build (different from the proposal)

```
Car jobs (cars people have + cars the owner starts)
  Needs you
    [One card per exact car: make/model/years/engine, grade status, demand count]
      Step 1  Which car        exact match?  yes -> tick; no -> pick / add version / clearer label; undo
      Step 2  Manual & schedule  upload the book -> read -> schedule printed / maintenance book / general
      Step 3  Catalogue page     main page / section pages -> sections + drawings; warn grade; refuse wrong car/site
      Step 4  Parts to serve     required checklist by powertrain; unclear -> owner; not on this car
      [one Next button]  [not printed / not found never blocks the next step except step 1]
  History
  Start a car (owner)          Settings ⋯ (engine, practice, cost, problems, trusted sources)
Data quality: Matches to check, same car twice, parts to check
```

- Every step is a read from the facts; no saved ticks.
- A manual/schedule upload is linked to the platform/family and shows "covers N cars"; the catalogue page is attached to the car and grade; a part is linked to the car and its required item.
- Finished steps reach Fleet/Plug immediately; one "Your car is ready" alert at match; no customer sees the internal steps.
- Owner-only writes (manual upload, page add, part confirm); staff read only; no requester identity anywhere on the job card, only counts.

## 6. Top five risks, worst first

1. **Wrong grade / wrong parts.** The Roomy's stored grade is unproven and differs from the grade on its pages; 127 of its 154 listings point only at pending parts and 4 at no part. A grade mismatch could show the wrong brakes or filters. Fix: treat the stored grade as unverified; show the grade conflict in the job; do not mark the car's parts ready until the grade is settled from the ID label or maker source and the part is confirmed. C-HR already has 0 listings, so it is safe by having nothing.
2. **Fleet cars parked with no job.** Adding an unmatched Fleet car creates no request; the "ask Roam" insert fails on 14 missing columns; the owner has nothing to answer and Fleet stays Inactive. Fix the insert (use live `proposed_year` etc.), create a request/job when a car is added or make the ask button reliable, and test add -> request -> job -> approve -> Fleet unblock end to end.
3. **"Added automatically" hides who did the work.** 61 saved-page saves are labelled automatic because the promote call had no actor; shadow mode's safety signal is corrupted. Fix: always pass the actor on saved-page/promotion, set `auto_added` only when a genuine automatic route did it, and keep `review` for human-browser saves.
4. **"Verified by manual" oversells schedule completeness.** 618 cars are verified but only 12 get a maker-manual schedule under `mm_car_schedule`; the Roomy's schedule book has its 2016–2020 rules set aside and its dates do not cover the car, and the owner's manuals were only spec-read. Fix: the job step uses `mm_car_schedule`, not the verified badge; show "Roam numbers only" as a missing step; keep verified-by-manual and schedule-ready as two different facts.
5. **Job identity and lifecycle.** Jobs are keyed to a car row, but joining two cars with pages/parts is refused, undoing a wrong match has no Fleet/Dominion route, removing a Fleet car does not supersede its request, and moving Matches to Data quality depends on a page that is not live yet. Fix: define the job's life on car join/undo/remove; move pages/listings with the kept car; keep the conflicts list reachable until Data quality is live.

## 7. What I could not check

- Which grade is physically correct for the two Fleet cars: no ID label/owner confirmation in Dominion and the manuals print no grade. **Not proven.**
- Whether the vehicle research worker would actually return a proposal for a new Fleet request: it depends on the external AI, and no live Fleet request exists to test. **Not proven.**
- Total AI spend per research job: no per-job cost table found; only the `$1.35` daily cap and `$0.20` saved-page cost are proven. **Not proven.**
- What shadow mode was at earlier dates: only the current setting and event log are available. The mislabel evidence is current.
- Whether `fleet.vehicles` mirror rows update when a matched Fleet car is linked (the gate and linking code use the KV vehicle); I did not test a real approval. **Not proven.**
- Live screen behaviour/layout at phone/tablet/desktop: reviewed from code and live data only, not a browser session in a test copy.
- Whether any other app/route writes `vehicle_catalog_pending_requests` besides the Find Parts route; the repo search found only that caller. **Not proven beyond the repo.**
- What the old Data quality page shows for these exact cars in production; the redesign is built but not live. Reviewed the plan and current code, not a live UI.
