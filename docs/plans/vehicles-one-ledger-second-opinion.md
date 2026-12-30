# Vehicles one-ledger: second opinion

Read-only review of `docs/plans/vehicles-one-ledger.md` and the live project `csfllzzastacofsvcdsc`, 29 Dec 2026. No code, migration or data changed; no test copy started or stopped.

**Evidence tags used below**

- **Live** = read with a bounded `SELECT` against the live project.
- **Code** = read in the migration or server/client source; not proven against live today.
- **Not checked** = could not be established read-only.

## 1. Verdict in five plain lines

1. Keep `vehicle_catalog` as the one car-version record; do not split make, model, generation and version into four new tables.
2. Do not delete the 57 cars: 51 of them still hold 305 catalog facts, and a manual being silent about an older year is not proof that the car is fake.
3. Make `catalog_spec_value` the only owner of specs and turn the car's duplicate spec columns into a read-only view, not a second editable copy.
4. Calculate the "Verified by manual" badge from approved manual coverage; manual approval is one short transaction followed by a retryable worker, not one giant transaction.
5. Make the delete path safe first: remove cascade deletes, replace the manual `version_ids` array, and give `fleet.vehicles` a real link before touching live rows.

## 2. The final design

**One rule above all:** a maker's manual proves only the cars its pages actually cover. Silence about a year, market, engine or generation is not proof that a car does not exist.

**The chain:** `maintenance_manual` (approved) -> `maintenance_manual_spec_row` (evidence) -> `catalog_spec_value` (resolved fact) -> car/module views. Parts, pictures and schedules are separate things that point at the narrowest object they truly belong to; they do not all become car columns.

### Tables and ownership

| Table | What it owns | What it links to / the rule |
|---|---|---|
| `vehicle_platform` | The platform/family/generation grouping. | Cars through `vehicle_catalog.platform_id`; manuals through `platform_id`/`extra_platform_ids`. `(maker, code)` already unique. |
| `engine_family` | An engine code, displacement, fuel type. | Cars, spec values, schedule rules. `code` already unique. |
| `vehicle_catalog` | One distinct car **version** (the thing a person chooses, a part fits and a manual covers), its identity and its life. | `platform_id`, `engine_family_id`; status, `merged_into_id`, `retired_at`. It must not be an authored spec store. |
| `catalog_spec_value` | One resolved value per `(spec_key, scope)`: the author of the fact. | Car, platform or engine family; plus the manual/row evidence it came from. Existing unique indexes already enforce one value per scope. |
| `maintenance_manual` | One uploaded book, its identity, approval state, content revision and applied revision. | Platform/family, make/model aliases, market, years/months, engine codes, model codes. `file_sha256` already unique. |
| `maintenance_manual_spec_row` | The extracted evidence row: value, printed page, draft/active/rejected state. It is evidence, not the resolved fact. | `manual_id`; one row per book/kind/key/condition/value is already unique. |
| `maintenance_manual_spec_row_car` **(new)** | Which cars one evidence row covers. | One row per `(spec_row_id, vehicle_catalog_id)`, both foreign keys `ON DELETE RESTRICT`. Replaces `maintenance_manual_spec_row.version_ids uuid[]`. |
| `catalog_sync_job` **(new)** | Durable cross-module work caused by a manual decision or a master change. | `manual_id`, job kind, state, attempts, next run, lease, last error, dedupe key. One job table, not one queue per module. |
| `maintenance_task_templates` | A maker/rule schedule template and the narrowest scope that changes its interval. | Manual, platform, engine family or variant; global rules for universal work. No per-fleet vehicle state. |
| `vehicle_component_schedule` | A Fleet vehicle's operational due instance. **Fleet data, not Dominion master data.** | Belongs in Fleet's schema, pointing at the Fleet vehicle and a template. Dominion must not read it. |
| `part_interchange_group` | The sellable part identity group. | `part_master`, `part_listing`, `part_picture`. |
| `part_master` | A part brand/OEM item. | Group, category, supplier offers. Existing manufacturer+normalised OEM number uniqueness is good. |
| `part_listing` | Fitment of a part group to one exact car version. | Group + car, position/side/year. Existing unique rule is good. |
| `part_picture` | One picture for a part group. | `interchange_group_id` is already unique. |
| `vehicle_picture` | One picture for a **look**: make, model, generation, body, facelift stage, colour. | Optional `example_catalog_id` is only an example; it does not own the picture. `fleet.vehicles.picture_id` already points here. |
| `supplier` | Supplier master record. | Used by server code; currently empty. Keep. |
| `supplier_part_offer` | A supplier's offer for a part. | Part and supplier. In Dominion it must be a global offer; an organisation-specific price belongs in Fleet/Partner, not here. |
| `vehicle_catalog_pending_requests` | A proposed new master car waiting for a decision. | Proposed make/model/year/body; resolved car. It must not own `organization_id`, Fleet vehicle ID or a customer's OCR snapshot. Fleet keeps the request and origin. |
| `catalog_research_job` | Research work for a car or part. | Car/part, state, attempts, last error. Keep separate: it is a research queue, not the manual-apply queue. |
| `fleet.vehicles` | Fleet's customer/operational vehicle. | New nullable UUID column with a real foreign key to `vehicle_catalog`; Dominion never reads this table. |
| `platform_revision` | The one change history: who, when, old row, new row, plus optional manual/reason. | Existing trigger-fed history for cars, specs and templates. Keep it; retire the second log. |

### Why only two new tables

- **`maintenance_manual_spec_row_car`** is needed because `version_ids uuid[]` cannot be a foreign key. A deleted or merged car leaves a stale UUID inside the array and no database error stops it. The array also cannot tell the database to refuse deleting a car that a manual row still cites.
- **`catalog_sync_job`** is needed because approving a manual must do bounded work across cars, facts, badges, parts candidates, picture candidates and schedule candidates. The existing queues are per-module and do not give one cross-module claim/retry/dead-letter record.

No new make/model/generation tables are needed: `vehicle_platform` and `engine_family` already carry the engineering grouping, while make/model/year/body/generation are identity attributes of the version. `vehicle_catalog` already has 33 foreign-key links pointing at it; splitting it would create four migrations and joins to solve a data-quality problem that is better solved by a correct identity key and explicit manual coverage.

### Simple diagram

```text
MAKER'S MANUAL (truth)
maintenance_manual ──1:N── maintenance_manual_spec_row
                                  │
                                  │  maintenance_manual_spec_row_car
                                  ▼
vehicle_platform ──1:N── vehicle_catalog ──1:N── catalog_spec_value
engine_family ─────1:N──      │                  (one resolved value)
                              │
             ┌────────────────┼─────────────────┐
             ▼                ▼                 ▼
        part_listing     look pictures     Fleet vehicle
             │              (vehicle_picture)   (fleet.vehicles)
             ▼
   part_interchange_group ──1:N── part_master
             │ 1:1
             ▼
        part_picture

maintenance_task_templates (master rule)
             │
             └──1:N── Fleet's own vehicle_component_schedule
```

`catalog_sync_job` sits beside the manual and records the work that must happen after a manual is approved, withdrawn or changed.

**Access is part of the design:** Dominion owns master data only. `fleet.vehicles`, `vehicle_component_schedule`, Fleet request origin and organisation-specific offers stay on the Fleet side. Dominion screens may receive counts from an approved server function, never rows from the customer apps.

## 3. Recheck of the existing plan

### Numbers rechecked

| Plan claim | Result | Status |
|---|---|---|
| 582 books | 582 rows: 580 checked owner's manuals, 1 checked schedule, 1 waiting owner's manual. | **Live** - correct as a total; do not call the schedule a manual for car specs. |
| 618 of 3,179 cars backed by one | 618: 470 added from a manual and 468 with a covered active value; the union is 618. | **Live** - correct. |
| 434 manual fuel grades; 201 differ; 233 blank | Exactly 434 `fuel_grade` variant facts; 201 differ from the car column; 233 have a blank car column. | **Live** - correct. |
| Tyres: 47 differ; 187 blank | On the 257 confirmed `tire_size` facts: 47 differ; 187 blank. | **Live** - correct. |
| 1,344 platform groups; 764 cars have no platform; 1 is manual-backed; 25 groups have no car | 1,344; 764; 1; **27 empty groups**, not 25. | **Live** - one number is wrong. |
| 183 parts; 391 links; 63 cars; 5 manual-backed | 183; 391; 63 distinct cars; 5. | **Live** - correct. |
| Pending: 18 research items; 134 pending parts | 18 open research jobs; 134 `part_master` rows pending; 0 pending vehicle requests. | **Live** - correct. |
| 3 car pictures; 78 of 181 part groups pictured | 3; 78; 181 groups. | **Live** - correct. |
| 63 maker rules on 14 platforms; 62 general rules | 63 active maker-manual platform rules on 14 platforms; 62 active global Roam rules. | **Live** - correct. |
| 0 suppliers and 0 prices | 0 and 0. The tables are wired in server code; they are empty, not dead schema. | **Live** + **Code** - correct. |
| 203 look-alike groups, 430 cars | I could not reproduce it because the plan gives no grouping key. Different plausible keys give different results. | **Not checked** - do not use as an automatic merge list. |
| 2 Fleet cars, both linked correctly | 2; both have a catalog ID and both resolve to a live catalog row. | **Live** - correct. |
| 57 cars to remove | The exact filter gives 57. But 27 are `csv_import` and **30 are `source='manual'`**; 51 hold 305 spec rows (301 `needs_checking`, 4 `confirmed`); 0 have part listings and 0 are in a Fleet. | **Live** - the count is right, the word "placeholder" is wrong. |

### Keep / Change / Drop

| Existing plan part | Decision | Why and proof |
|---|---|---|
| One car record: `vehicle_catalog` is the core (plan lines 29-30). | **Keep** | It already has the identity and 33 foreign-key links. Do not split it into four taxonomy tables. **Live/Code.** |
| "Every module hangs off the car ID, or the car's platform when shared" (plan line 30). | **Change** | Parts listings attach to a car, part pictures to the interchange group, car pictures to a look, and per-vehicle schedules to Fleet. The platform is not the universal owner. **Live/Code.** |
| `catalog_spec_value` owns specs (plan line 31). | **Keep** | This is the right owner. `fuel_grade` already proves the need: 201 of 434 differ from the duplicate car field and 233 are blank there. **Live.** |
| Car fields are filled from `catalog_spec_value`; nobody edits the copy (plan line 31). | **Change** | Filling the columns from a trigger would leave two stores and hide drift. The final state is a read-only view; the car columns are removed only after all readers switch. **Live/Code.** |
| "One status, stored on the car" (plan line 32). | **Change** | A stored flag has to be rebuilt from manuals, manual rows, manual cars, markets, engines, years and platform links. Use a set-based database view. **Code.** |
| One set of numbers from one database function (plan line 33). | **Keep** | The two current definitions already disagree: `admin_parts_overview` counts pending parts plus vehicle requests; `admin_vehicles_dashboard` calls the same request count "pending approval". **Live/Code.** |
| Approving a manual is one all-or-nothing step (plan line 34). | **Change** | One transaction for the decision and its job record; the worker applies the derived changes in idempotent batches. A giant transaction would hold car, spec, part, picture and schedule locks for too long. **Code.** |
| Build step 1: stored status + badge everywhere (plan line 37). | **Change** | Build the approved-manual coverage view first. Do not add a stored badge column. **Code.** |
| Build step 2: extend `mm_remove_book_cars` to the whole model and remove 57 (plan line 38). | **Drop** | A manual for one year/market is not proof that another year/market car is fake. The 57 are not empty: 51 have specs, and the function's delete cascades would remove them. **Live/Code.** |
| Build step 3: fill car fields from the manual and stop double save (plan line 39). | **Keep** | The direction is right; execute it as freeze writes -> backfill -> switch reads to a view -> remove columns later. **Live/Code.** |
| Build step 4: join the 764 loose platforms, merge look-alikes, link pictures and Fleet by ID (plan line 40). | **Change** | Backfill platforms and add the Fleet UUID link. Do not bulk-merge the look-alike count: `body_type` can be a real difference. Pictures attach to look, not to an arbitrary car ID. **Live/Code.** |
| Build step 5: one set of numbers and honest Data quality (plan line 41). | **Keep** | This is the right place to make the shared count function and the link checks. **Code.** |
| Build step 6: Vehicles home shows manual-first flow and true gap counts (plan line 42). | **Keep** | It follows once the ownership and counts are fixed. **Code.** |
| Suppliers stay empty until real suppliers arrive (plan line 44). | **Keep** | The tables are used by server code (`catalog_api.ts`, `part_sourcing_routes.ts`), so they are not dead tables. **Code.** |
| "Car pictures are matched by make/model/body/year text, not by car ID" (plan line 21). | **Change** | The picture belongs to the look; `fleet.vehicles.picture_id` is already a real FK and both live Fleet cars have it. Do not force car pictures onto one car ID. **Live/Code.** |
| History of changes. | **Add** | The plan has no history section, while the live database already keeps two overlapping logs. Use `platform_revision` as the one history. **Live/Code.** |
| Customer data in Dominion. | **Change** | `vehicle_component_schedule` is per Fleet vehicle, and pending vehicle requests carry organisation/Fleet IDs. The plan's target would keep customer data in Dominion. **Live/Code.** |
| Deleting through cascades and the manual `version_ids` array. | **Add** | The plan says "never deleted if parts or Fleet exist", but it does not protect specs, manual rows, task templates, pictures or research. The database currently deletes 21 child tables automatically. **Live/Code.** |

## 4. Answers to the 12 questions

### 1. Is `vehicle_catalog` right as the one car record, or should make, model, generation and version be separate tables?

**Keep `vehicle_catalog` as the one car-version record. Do not create four taxonomy tables.**

`vehicle_platform` already owns the family/platform/generation grouping and `engine_family` owns the engine. Make, model, year, trim, generation, body and chassis are identity attributes of the version. Splitting them would add joins to every one of the 33 links that already point at `vehicle_catalog`, without fixing the actual problem. **Live:** 3,180 car rows, 1,344 platforms, 33 foreign keys to `vehicle_catalog`. **Code:** existing screens and functions choose a car by ID and use `vehicle_catalog.make/model/year`.

The missing model identity is a **matching and uniqueness** problem, not a reason for four new tables. Normalise names in the database, add a real identity key, and record manual coverage on the car/version. Do not make a fuzzy name match into a foreign key.

### 2. Specs are saved on the car AND in `catalog_spec_value`. Which one should own them, and how is the other kept right?

**`catalog_spec_value` owns every spec. The car's spec columns are removed; until all readers switch they are a read-only compatibility view, not a synced copy.**

A manual row is evidence from a PDF. The resolved value for a car/scope belongs once in `catalog_spec_value`, with a link to the manual row and page that won. This is not a second copy: evidence and resolved truth have different jobs. The duplicate car columns are the second copy, and they are already wrong. **Live:** 434 `fuel_grade` variant facts: 201 differ from `vehicle_catalog.fuel_grade`, 233 have a blank car field; for the 257 confirmed `tire_size` facts, 47 differ and 187 are blank.

The safe sequence is: stop writes to the car columns; backfill any missing resolved values from the approved manual (manual wins, then existing trusted value); switch every reader to a database view that exposes the old column names from `catalog_spec_value`; prove the screens; only then drop the columns. A trigger that copies values between both stores would keep the drift and make "which one wins?" ambiguous forever. **Code:** `catalog_spec_value` already has unique variant/platform/engine indexes, and `mm_apply_book_cars` currently writes car columns directly.

### 3. How should "Verified by manual" be stored and kept right when a manual is approved, changed or removed?

**Do not store the badge as a status column. Compute it from approved manual coverage in one set-based database view/function and use that same answer in every module.**

The badge should count only a manual that is **approved**, is an owner's manual, and whose current content revision has been applied. The current `catalog_verification` considers any manual whose status is not `rejected` and any active spec row, so a reading/stopped manual or a non-owner document with active rows would count. **Code:** `supabase/migrations/20261205161712_mm_waiting_stepb_cars.sql:1883-1889` filters only `m.status <> 'rejected'`; the live state currently has 0 active rows on the one waiting manual and 0 on the schedule, so this is a latent false-badge risk, not a current live false badge. **Live.**

The current per-ID function is too slow for all cars because it calls `mm_manual_covers_car` per row and then runs per car. Replace it with one set-based join over `maintenance_manual` + `maintenance_manual_spec_row` + `maintenance_manual_spec_row_car`, filtered by car IDs on the calling page. The result can return the four existing states (`verified`, `partly`, `added_from_manual`, `unverified`) plus missing keys and manual proof. No stored two-state flag can express those states without losing information. **Code:** `catalog_verification` at `20261205161712_mm_waiting_stepb_cars.sql:1871-1935`; `catalog_verification_summary` at `20261129005258_mm_manuals_one_plan_gate.sql:476-519`.

When a manual is approved, changed or withdrawn, a job refreshes only the affected cars; the view immediately stops counting a manual whose `applied_revision` no longer matches its `content_revision`. That is the keep-right mechanism: one version check, not a column that someone must remember to update.

### 4. Approving a manual should update cars, facts, badges, placeholders and to-do lists. One database transaction, a job queue, or a mix? What happens if it fails halfway?

**Use a short decision transaction plus a durable job.**

The transaction does only this: lock the manual, set it to approved, bump `content_revision`, and insert one `catalog_sync_job` row. It does not update every car, spec, part candidate, picture candidate and schedule in the same transaction. A worker claims the job (`SKIP LOCKED`), processes a bounded batch, retries with backoff, and sets `applied_revision` only when the whole job is done. The badge and all screens count a manual only while `applied_revision = content_revision`.

If the worker fails halfway, the manual is still approved, the job is visibly queued/failed, and the badge/facts do not claim completion. The worker can rerun because each step is keyed by manual/car/spec and uses `ON CONFLICT`/conditional updates. A newer manual change supersedes the old job. Nothing is lost and no screen shows a half-applied state as done. **Code:** the current route calls `mm_apply_book_cars` and then `mm_remove_book_cars` as two separate RPCs (`supabase/functions/_fleet-server/maintenance_manual_routes.ts:3083-3099`), and "Add these cars" creates each new car through a separate API call before that transaction (`apps/admin/src/components/admin/maintenance-master/manuals/batch/bookCarsApply.ts:63-73`). The plan's "one all-or-nothing step" is not true of the current code.

Queue parts, pictures and schedules as **candidates for research**, not as published master data. A manual is truth for the specs it prints; it is not proof that an aftermarket part, a generated picture or a schedule rule is approved. Those must keep their own confirmation and evidence rules. **Code:** `maintenance_task_templates` already requires manual/evidence for maker-manual rules; parts require trusted sources.

### 5. Should parts, pictures and schedules attach to the car, the platform, the engine or the part group? Give one rule for each.

- **Parts:** the sellable item is owned by `part_interchange_group`; **fitment** attaches to the exact car version through `part_listing`. A platform/engine fit is a rule used to expand to listings, not a second stored fitment. Universal parts are a group-level fact; they do not get a fake car. **Live:** 391 listings on 63 cars; existing `part_listing` unique rule already uses group + car + position + side + catalogue number. **Code:** `part_fit_derived` exists for derived fitment; keep it derived.
- **Pictures:** a vehicle picture attaches to the **look** (`make + model + generation + body + facelift + colour`), because several versions share one picture. `fleet.vehicles.picture_id` points at the chosen picture. A part picture attaches to the **interchange group**, one per group. **Live:** 3 vehicle pictures; 78 part pictures for 181 groups; both Fleet cars have `picture_id`. **Code:** `vehicle_picture_live_look_uidx` and `part_picture_interchange_group_id_key`.
- **Schedules:** a master rule attaches to the **narrowest scope that changes the interval**: engine family for engine differences, platform/family for platform differences, variant only for a truly variant-only rule, global for universal work. A per-vehicle due instance belongs to **Fleet's vehicle**, not to the Dominion car. **Live:** 63 active maker rules on 14 platforms; 62 active global rules; 94 `vehicle_component_schedule` rows on the Fleet side. **Code:** `maintenance_task_templates_scope_check` already enforces one of variant/platform/engine/global.

### 6. How do we remove placeholder cars safely? About 30 tables point at `vehicle_catalog` and many delete automatically with it. Which links are dangerous?

**Do not hard-delete a car. Retire it, keep every link, and remove cascade deletes before adding any new removal path.**

The live count is **33 foreign keys**, not about 30: 21 `ON DELETE CASCADE`, 8 `ON DELETE SET NULL`, 4 no action. **Live.** The dangerous ones are:

- `catalog_spec_value` (cascade): 18,061 variant facts can vanish.
- `part_listing` (cascade): fitment links vanish, so parts stop fitting.
- `part_fitment`, `part_fit_derived`, `part_listing_exclusion`, `part_match_conflict` (cascade): computed and reviewed fitment is lost.
- `maintenance_task_templates` (cascade): schedule rules vanish.
- `vehicle_bulb`, `vehicle_tyre`, `vehicle_oe_number`, `car_catalogue_page`, `car_catalogue_section`, `car_part_place`, `research_saved_page` and related research rows (cascade): source evidence and drawings vanish.
- `fleet.vehicles.vehicle_catalog_id` (text, no FK), `fleet_parts_notices.vehicle_catalog_id` (UUID, no FK), and `vehicle_component_schedule.vehicle_id` (text, Fleet vehicle): the database cannot refuse a dangling link. **Live.**
- Other links have foreign keys but silently erase the car: `parts_sourcing_requests`, `part_fit_feedback` and `vehicle_catalog_pending_requests` use `ON DELETE SET NULL`, which removes which car a customer/evidence row was about. **Live.**
- `maintenance_manual_spec_row.version_ids` is an array with no foreign key: a delete leaves a stale UUID inside the manual evidence. **Live/Code.**

**The 57 are the proof that "placeholder" is the wrong test:** 51 of the 57 have `catalog_spec_value` rows (305 total; 301 `needs_checking`, 4 `confirmed`), and 0 have part listings or Fleet links. **Live.** A delete would cascade-remove those 305 facts even though the current dependency guard does not count specs. **Code:** `countCatalogDependencies` checks only task templates, part fitments and Fleet vehicles (`supabase/functions/_fleet-server/vehicle_catalog_enterprise.ts:75-94,122-123`).

The safe removal is: set `status='retired'`, `retired_at`, `status_reason`, and `merged_into_id` if merging; reassign or merge dependent rows in one database function; leave an audit row; never cascade. Convert the master-data cascades to `RESTRICT`/`NO ACTION`, replace the array with the new join table, and add the missing Fleet links. Hard delete becomes a separate, explicit, one-way cleanup after a backup point, not the normal "remove" action.

### 7. About 57 cars would go under rule 2, mostly years the manuals don't cover. Is the match by make + model safe? Look at spelling, sister names, markets and generations.

**No. A make + model match is not safe enough to delete cars.**

The live recheck gives 57 under the plan's filter, but it is not a list of fake cars: 27 are old CSV rows, **30 are already marked `source='manual'`**, and 51 have 305 spec rows. **Live.** The plan itself says most are older years than the books cover. A book for a 2026 model says nothing about a 2004 car of the same badge.

Matching is also narrower than the badge name suggests:

- `private.mm_same_book_model` only strips spaces and hyphens. It does not know true sister names unless the manual's `models[]` array was filled by a person. **Code:** `20261130032205_mm_manual_badge_twins.sql:26-45`.
- `mm_manual_covers_car` correctly checks year/month, market, engine codes, chassis/model codes, platform family and powertrain, but those are exactly the conditions a whole-model removal would bypass. **Code:** `20261203234339_mm_step4d_speed.sql:193-238`.
- `mm_remove_book_cars` already has a "a book of this make prints this 型式" guard because the same model can be split across cards (Crown, Crown Sedan, Crown Crossover). An extension to the whole model would have to recreate that guard and still could not prove a different generation or market. **Code:** `20261202215954_mm_remove_book_cars_printed_guard.sql:48-56`.

**Decision:** keep the owner's intent (the manual is law) but implement it as **coverage**, not name deletion. A car is "manual-backed" only when an approved manual's coverage says so. A car the manual does not cover stays active and is labelled "No manual for this year/market" until the owner explicitly retires it. If the owner wants an "out of scope" list, make it a reversible status; do not delete or cascade. This is the one place where I would not follow the current plan.

### 8. `fleet.vehicles` stores the car's ID as plain text with no database link. What is the safest way to fix it without breaking the live apps?

**Add a new nullable UUID column with a real foreign key, backfill and dual-write it, switch readers/writers, then remove the old text column in a later release.**

Concretely: add `fleet.vehicles.vehicle_catalog_uuid uuid REFERENCES public.vehicle_catalog(id) ON DELETE RESTRICT`; backfill only rows whose text is a valid UUID that resolves (live: 2 of 2 valid); keep the old `vehicle_catalog_id` text column; write both during the transition; add `NOT VALID` foreign key first, validate after clean; switch server code to the UUID column; leave the text column until no deployed code reads it. Add an index on the new column. Do not cast in place: a cast locks the table and fails on a bad/empty text value. **Live:** 2 Fleet rows, both resolve; **Code:** no FK on the column.

At the same time add the missing FK on `fleet_parts_notices.vehicle_catalog_id` (it is already UUID; use `NOT VALID`, validate, and preserve evidence with `RESTRICT`). **Live/Code.** Do not make Dominion read `fleet.vehicles`; the link points from Fleet to master, never the other way.

### 9. How do we stop duplicate cars from coming back? Some lookalikes are truly different, such as body type.

**Replace the current wide unique index with an explicit version-identity key, add source-idempotency keys, and review duplicates before merging.**

The current `idx_vehicle_catalog_variant_identity` is a wide expression index that includes brake/tire/fuel/trim/spec-like fields and **omits `body_type`**, `generation`, `model_code` and `platform_id`. **Live.** It can therefore block two genuine body-type variants and allow duplicates that differ only in a field that is not an identity. It is the wrong tool.

The identity key should be: normalised make + normalised model + production start/end year and month + generation + chassis/model code + engine code + drivetrain + transmission + body type + market + vehicle class. Add one generated `identity_key` column computed by an immutable SQL normalisation function and a unique index on it; do not add brake/tire/fuel-grade to identity. Use the same normalisation for make/model aliases so "Lite Ace" and "Liteace" cannot become separate cars. **Code:** `private.mm_same_book_model` already shows the intended name normalisation (spaces/hyphens), but the catalog unique index does not use it.

For imports, add a unique source key: `(import_batch_id, source_row_id)` for CSV and `(manual_id, chassis_code, engine_code, production_start_year, production_start_month, market)` for manual-built cars. **Live/Code:** 57 candidates include 30 source-manual rows not linked back to a manual; they are exactly the kind of row a source key would catch.

Do not bulk-merge the plan's 203/430 look-alike number. The query was not stated and I could not reproduce it. **Not checked.** Even a correct-looking group needs a person to confirm body type, generation and market; the merge then reassigns references and retires the old row.

### 10. Do we need a history of every change: who, when, old value, new value, which manual? If yes, what is the simplest way?

**Yes for master changes, manual decisions and removals; use one existing history table, not a new one.**

Use `platform_revision`. It already records `entity_table`, `entity_id`, `old_row`, `new_row`, actor and time for `vehicle_catalog`, `catalog_spec_value`, `maintenance_task_templates` and other master tables through triggers (`trg_master_revision`). **Live:** 69,845 rows, including 53,608 spec-value changes and 12,374 vehicle changes. **Code:** the trigger is fed by master-table triggers.

Add optional `manual_id`, `reason` and `action` columns for manual coverage/approval/retirement decisions, and write them in the same database transaction as the change. Manual functions should set the actor/reason explicitly, not rely on `updated_by` being present. Then stop writing to `dominion_audit_log`, which is the second overlapping history (56,472 rows). **Live:** `dominion_audit_log` is written by the manual functions at `20261202051743_mm_apply_book_cars.sql:97-116` and `20261202215954_mm_remove_book_cars_printed_guard.sql:103-105`, while `platform_revision` is already trigger-fed. Keep the old table during a union/read transition, then retire it after proving no code reads it.

Do not log every recomputed badge or every derived cache row; log the decision and the source change. The history is the evidence trail; it is not a second source of truth.

### 11. Which missing links, unique rules, checks and indexes should the database enforce itself?

**Foreign keys and life rules**

- Add `fleet.vehicles.vehicle_catalog_uuid` FK `ON DELETE RESTRICT`; add `fleet_parts_notices.vehicle_catalog_id` FK; validate both after backfill. **Live/Code.**
- Replace `maintenance_manual_spec_row.version_ids` with the join table; add FK `ON DELETE RESTRICT` on both sides. This is the only way a car delete can notice manual evidence. **Code.**
- Add `maintenance_manual_spec_row_car` unique `(spec_row_id, vehicle_catalog_id)`; index `(vehicle_catalog_id)` for badge/coverage reads. **Code.**
- Change delete rules on master-data children from `CASCADE`/`SET NULL` to `RESTRICT` where losing the link is data loss. For truly disposable research caches, a documented `CASCADE` is acceptable only after the source evidence is archived. **Live.**
- Add `vehicle_catalog.merged_into_id` check: not self, target exists (FK already), and retired rows need a reason/time. **Live/Code.**
- Add `production_start_year <= production_end_year`, and year/month bounds. **Code.**

**Unique rules**

- Replace the wide variant index with the identity key from answer 9. **Live.**
- Add source-idempotency keys for CSV/manual imports. **Live/Code.**
- Keep existing: one `catalog_spec_value` per scope/key; one `part_master` per manufacturer+normalised OEM; one `part_listing` per group/car/position/side/catalogue number; one `part_picture` per group; one active vehicle look picture; one manual file; one platform maker+code; one engine code. **Live/Code.**
- `maintenance_manual_spec_row` already prevents duplicate identical evidence rows; keep. **Live.**
- Do not make a fuzzy "similar name" uniqueness rule. **Code.**

**Checks**

- Keep status/source/trust checks already present; add `retired` requires `retired_at` and `status_reason`; `merged_into_id` cannot equal `id`; `part_listing.year_from <= year_to`; `supplier_part_offer.unit_price >= 0`, `moq >= 1`; `content_revision`/`applied_revision` non-negative. **Live/Code.**
- `catalog_sync_job`: state check, attempts non-negative, no two active jobs for the same manual/revision (partial unique index). **Code.**

**Indexes**

- `maintenance_manual` on `(lower(btrim(make)), lower(btrim(model)), status)` or the exact expression used by coverage, because today the only path to a book by model is a scan. **Live.**
- `maintenance_manual_spec_row_car (vehicle_catalog_id)` and its unique pair. **Code.**
- `fleet.vehicles (vehicle_catalog_uuid)` and `fleet_parts_notices (vehicle_catalog_id)`. **Live.**
- `platform_revision (entity_table, entity_id, created_at desc)` if history reads are by row; check existing indexes first. **Live/Not checked.**
- `catalog_sync_job (state, next_run_at)` partial for pending/running, and dedupe key unique. **Code.**

**Access rules (live metadata checked)**

- `vehicle_catalog`, `catalog_spec_value`, `engine_family`, `maintenance_manual`, `maintenance_manual_spec_row`, `maintenance_task_templates`, `part_listing`, `part_picture`, `vehicle_picture`, `vehicle_component_schedule`, `vehicle_platform` have RLS enabled, no direct anon/authenticated `SELECT` privilege, and service-role access. **Live.**
- `fleet.vehicles` has RLS, authenticated `SELECT` only through `fleet.can_read_org(organization_id)`, no anon access, writes denied; this is correct for Fleet, and Dominion must not use it. **Live.**
- `catalog_research_job`, `part_master`, `part_interchange_group`, `supplier`, `supplier_part_offer` and `vehicle_catalog_pending_requests` still grant table `SELECT` to anon/authenticated, but I found no permissive policy for those roles, so RLS currently denies reads. **Live.** This is defense-by-absence, not a design: revoke direct `SELECT/INSERT/UPDATE/DELETE` from `anon` and `authenticated` on these internal master tables and keep access through `service_role`/approved RPCs. I did not test with a real anon/authenticated JWT.
- The security-definer functions checked (`catalog_verification`, `catalog_verification_summary`, `mm_apply_book_cars`, `mm_remove_book_cars`, `mm_add_missing_cars_from_books`, `admin_parts_overview`) are revoked from PUBLIC/anon/authenticated and granted to `service_role`; the `mm_*` functions set an empty `search_path`. **Live/Code.** Keep that pattern for new functions.

**Unused or repeated tables**

- `supplier` and `supplier_part_offer` are empty but used by server code (`catalog_api.ts`, `part_sourcing_routes.ts`), so keep them; do not treat the Suppliers module as healthy just because the tables exist. **Live/Code.**
- `vehicle_component_schedule` (94 rows) is live Fleet operational data; `vehicle_maintenance_schedule` has 0 rows but is still referenced by old code. Keep the first, move it to Fleet's schema, and retire the second only after the server no longer reads it. **Live/Code.**
- `platform_revision` and `dominion_audit_log` are two change histories; consolidate as in answer 10. **Live.**
- `vehicle_catalog` spec columns and `catalog_spec_value` are the big repeated fact store; remove the columns as in answer 2. **Live.**
- `catalog_research_job` is a separate research queue, not a duplicate of the manual-apply job; keep it. **Code.**

### 12. What breaks at 10 times the cars and parts?

At 10x, the current shapes become: about 31,800 cars, 180,000 spec facts, 5,800 manuals and 195,000 manual rows; parts grow from 183 to about 1,800 and listings from 391 to about 3,900. Those raw sizes are modest for Postgres, but four current patterns are N+1 or full-scan shaped:

- `catalog_verification(p_ids)` calls `mm_manual_covers_car` per candidate/manual pair. At 10x it will be visibly slow on lists and impossible to call for the whole catalog. **Code.** The set-based coverage view is the fix.
- `catalog_verification_summary` scans every manual row, unnests `version_ids` and calls the coverage function; it grows with books x version arrays. **Code.** Replace with one set-based count query over the coverage view.
- `admin_vehicles_dashboard` aggregates all readiness rows and all spec values on every home load; `admin_parts_overview` does full `count(*)` queries. **Code.** One shared, bounded count function with the same filters; do not add unbounded scans in an edge function.
- `mm_remove_book_cars` iterates JSON lines and runs several per-car queries. **Code.** Keep the admin action bounded to a batch; the worker should process by key, not one giant JSON array.

Also: keep `version_ids` as an array and every manual/coverage read has to unnest it; the join table is cheaper and enforceable. Keep audit history indexed; 70k rows today will be ~700k at 10x, still small, but queries must be by `(entity_table, entity_id)` and time, never full scans. Keep the GIN indexes already present on spec rows and car names; add only the missing lookups listed above. **Live/Code.**

The Disk IO guardrails were respected in this review: I did not read ledger rows without an organisation and date range, did not run `log_temp_files`, did not restart the database, did not touch the protected cron jobs, and did not resize anything. **Live/Code.** The build order below keeps master-data backfills bounded and batched; it does not authorize dropping `pgss-daily-reset` or `ledger-io-snapshots-hourly`, turning on `log_temp_files`, or writing role memory as `8MB`.

## 5. Dangers, worst first

1. **Deleting the 57 would lose real master data.** 51 of 57 have 305 `catalog_spec_value` rows (301 `needs_checking`, 4 `confirmed`); 21 child FKs cascade. The plan's "no parts, no fleet" is true but insufficient. **Live/Code.** Fix: retire, never hard-delete; block delete on any spec/manual/task/picture/research link.

2. **The database currently lets a car delete destroy parts, fitment, specs, rules and source evidence.** 21 of 33 child FKs are `ON DELETE CASCADE`; `fleet.vehicles` has no FK and `version_ids` is an unenforced array. **Live/Code.** Fix: convert master-data cascades to `RESTRICT`, add the join table and the Fleet UUID FK, and make a database guard the only delete path.

3. **"Approve manual" is not one transaction today.** The route applies facts and removals in two RPCs, and new cars are created earlier through separate API calls. A failure between steps leaves a partly changed catalog; a retry can re-run different halves. **Code.** Fix: short approval transaction + durable `catalog_sync_job`; consumers only trust `applied_revision`.

4. **A stored two-state badge will drift.** Approval, withdrawal, edits to manual pages, market/year/engine changes and car-platform changes all alter coverage; a single column cannot follow them safely. The current verification function also accepts non-`checked` manuals. **Code/Live.** Fix: set-based coverage view; require approved owner's manual and current applied revision.

5. **Dominion currently contains customer-linked operational data.** `vehicle_component_schedule` has 94 rows tied to Fleet vehicles (25 point to no current Fleet vehicle); pending vehicle requests carry `organization_id`/`fleet_vehicle_id`; supplier offers can carry `organization_id`. **Live/Code.** Fix: move these fields/tables to Fleet; Dominion takes only master facts. This directly protects rule 6.

6. **Specs are stored twice and already disagree.** 201 of 434 `fuel_grade` facts differ and 233 are blank on the car; 47 of 257 confirmed `tire_size` facts differ and 187 are blank. **Live.** Fix: one owner in `catalog_spec_value`; compatibility view; remove the car columns later.

7. **The duplicate-prevention index is the wrong shape.** It omits body type and includes spec-like fields, so it can both block true variants and let duplicates through. The 203/430 look-alike number has no stated query. **Live/Not checked.** Fix: explicit version identity key + source keys + reviewed merges.

8. **Direct table grants are broader than the policies.** Several internal master tables grant `SELECT` to anon/authenticated; current RLS default-denies because no permissive policy exists, but one future policy mistake would expose them. **Live.** Fix: revoke direct privileges; keep RPC/service-role access. This is lower today because no permissive policy was found, and I did not test a real JWT.

## 6. Build order

Each step is an expand/switch/contract step. Migrations use the real current UTC timestamp; the committed file never contains the logbook line, and the pasted copy does. Before any merge or one-way cleanup (steps 8 and 10 at the latest), confirm a fresh backup/PITR point and a tested restore; that was **not checked** here.

| Step | Small change | Check before moving on | Way back |
|---|---|---|---|
| 1. Coverage read model | Create `maintenance_manual_spec_row_car`; backfill from `version_ids` in batches; add the set-based coverage view/function; keep the array readable for old code. | Row count equals the distinct `(row, car)` pairs in `version_ids`; 618 cars backed reproduces; each `(row, car)` pair is unique. | Drop the view and join table; old arrays untouched. |
| 2. Make deletion safe | Add the delete guard (including specs, manual rows, task templates, pictures, research, Fleet/parts) and change `mm_remove_book_cars` to retire, never hard-delete. Change master-data cascades to restrict. | Pick a test car; a delete attempt fails for every linked type; the 57 remain present (status unchanged); no cascade deletes. | Restore the old function and FK definitions; no rows were destroyed. |
| 3. Fleet and notice links | Add nullable `fleet.vehicles.vehicle_catalog_uuid` FK and `fleet_parts_notices.vehicle_catalog_id` FK; backfill, dual-write, validate `NOT VALID` constraints, add indexes. | 2/2 Fleet links resolve; 0 dangling notice links; old text column still works for current code. | Drop the new column/FKs after restoring old readers; old text column remains. |
| 4. One spec owner | Freeze writes to car spec columns; backfill missing values from approved manual coverage (manual wins); create compatibility view; switch server reads; measure mismatches. | Fuel/tyre mismatch count shown on one dashboard; all screens read the same values; no writes to duplicate columns. | Keep the old columns and switch reads back; no data lost. |
| 5. Approval job | Add `content_revision`/`applied_revision`, `catalog_sync_job` and the new approval RPC; run worker in bounded batches; feature-switch the new path. | Approve/change/withdraw a manual on test copy; failure/retry leaves job visible; badge uses applied revision; no full-table lock. | Disable new RPC/worker, cancel pending jobs, restore old RPC; existing approved manuals retain data. |
| 6. One badge everywhere | Switch Dominion, parts, platforms, pending and picture screens to the shared coverage function/view; remove any stored badge field if one was added. | The same car shows the same state in every module; approved owner manual only; withdrawal removes the badge. | Keep the view and switch screens back to the previous function; no rows lost. |
| 7. Customer boundary | Move `vehicle_component_schedule` to Fleet; move org/Fleet IDs and OCR snapshot out of Dominion pending requests; remove `organization_id` from Dominion supplier offers. | Dominion queries contain no org/fleet IDs; Fleet/Driver still show their own data; the one stored request row and 94 schedules reconciled. | Keep old tables/columns during dual-read; no delete until Fleet is switched. |
| 8. Duplicate prevention | Add normalised version identity and import source keys after a reviewed cleanup; add the merge function that reassigns references and retires; do not bulk-merge the look-alike count. | New duplicate insert fails; a true body-type variant succeeds; a merge keeps parts/specs/manual links and records history. | Drop the new unique constraints after data review; merged rows remain retired/auditable and can be restored by status. |
| 9. One history | Extend `platform_revision` with `manual_id`/`reason`/`action`; make manual functions write it; stop `dominion_audit_log` writes after a union/read transition. | A manual approval and a car edit each have one history row with actor, time, old/new and manual; no double count. | Keep both tables and restore the old writer; no audit rows deleted. |
| 10. Contract cleanup (one-way, last) | After no deployed reader needs the old array, car spec columns, text Fleet ID or second audit table, remove them in separate migrations after a fresh backup. | Production logs show no reads of old fields; restore preview documented; row counts match the pre-step backup. | Restore from the pre-step backup (one-way; label it clearly). |

Before each step: confirm no live screen still reads the field being frozen; run the check on a test copy, not on live customer data. No test copy was started or changed for this review.

## 7. What I could not check

- I did not approve or withdraw a manual, delete a car, run a transaction, apply a migration, or change any code or data. The worker/rollback behaviour is a design, not an executed test. **Not checked.**
- I did not verify backup/PITR status, restore time, database compute, log/advisor output, or the protected cron jobs' current health. **Not checked.**
- I did not run the full `catalog_verification` or `admin_parts_overview` for performance, and I did not scan ledger tables. The slowdown claims are from the function bodies and indexes, not a timed benchmark. **Code/Not checked.**
- I did not test anon/authenticated RLS access with a real JWT; I checked grants, policies and function grants from catalog metadata. **Live metadata/Not checked.**
- I could not reproduce the plan's 203 groups / 430 cars look-alike figure because its grouping key is not in the plan. **Not checked.**
- I did not verify the "42 of 618" schedule reach figure, or every UI screen's current read path; the plan's other counts above were rechecked with small live queries. **Live/Not checked.**
- I did not inspect the remaining customer-facing apps beyond the shared server functions and tables named in the brief; no write path in those apps was tested. **Not checked.**
