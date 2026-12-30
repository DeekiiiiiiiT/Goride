# Second review: Roam Plug — know exactly which car it is

**Read-only review. 30 December 2026.** I read the plan, the first report beside it, the named plans and the current code and live database read-only. I changed no code, database, plan or live setting, and made no commit. This is the only file I wrote. I did not run the app.

**Scope:** plan sections 3–10 line by line; the 11 owner decisions; the old installed app; the existing Pending catalog; model-code sources and data shape; version-dependent parts. The owner's decisions are accepted and are not reopened.

## Verdict in five plain lines

The plan is **not ready to build** yet: its matching rule has three concrete ways to produce one confident wrong car, and the review queue it names will not show a Roam Plug request.  
The Toyota recall evidence is right, so I withdraw “never drop the body letter”; the replacement rule still needs an explicit model/build-maker source and body-family check.  
Use the research job list that the visible Pending catalog already reads, not the old Fleet-only pending-request table; making the Fleet company and vehicle optional does not connect Plug to that screen.  
“Everyone is asked for the label” and “trim matters” are now owner decisions, so I withdraw trim-later; the plan still needs durable label-pending state, evidence retention, limits and a real old-app contract.  
Fix the model-code data (one car with many codes, not many near-double cars), the manual-backed service-plan promise, and the missing “what happens next” paths before writing slice 1.

## Problems, most serious first

| # | Section | Problem | Proof | One fix | Mark |
|---:|---|---|---|---|---|
| **P1** | 7, 10 | **The named Pending catalog will not show the Plug car.** Plug requests are to be put in `vehicle_catalog_pending_requests`, but the visible Pending catalog → Vehicles tab reads research jobs, not that table. The old pending-request page/endpoints are Fleet-specific. | `PendingVehicleCatalogManager.tsx:86-94` opens `ResearchVehiclesTab`; `ResearchVehiclesTab.tsx:103-108` calls `researchApi.jobs(["vehicle","vehicle_identity","vehicle_model"])`. The old table is only read by `pending_vehicle_catalog_routes.ts`, and `/my` at lines 466-475 requires `organization_id` and scopes by `fleet_vehicle_id`. | Do **not** make the Fleet fields nullable. Keep that table as Fleet's intake. Raise one `catalog_research_job` per unresolved Plug identity, with a new `origin='plug'` value and a link table to every Plug vehicle. The existing page already lists jobs. | **Must fix before building** |
| **P2** | 4–10 | **The plan has no Data, Server or API section.** It names a “frame code field”, a link table, label facts and “the person gets an alert”, but not the tables, columns, keys, uniqueness, access rules, response shapes, retries or lifecycle. | Plan has no schema for `frame_code`, label evidence, label-pending state, task, or the waiting link; no endpoint list; no RLS or grants; no error shapes; no deletion/export path for the new fields. `docs/plans` project rules require these before building. | Add a short data and server section before slice 1: each new table/column with type, nullability, FK, unique rule, index, access, retained/deleted when; each route with input, output, 4xx/5xx and idempotency. | **Must fix before building** |
| **P3** | 10 | **The old installed app contract is not safe.** The plan says “it gets one car or none, never a list”, but the current app expects `{car, matches}` and reads `got.matches.length`. If the server changes to a single `match` field, the app fails. If the server returns the first of several as a one-item list, the old app will treat that guess as “Is this your car?” with a pre-picked car. | `apps/plug/src/app/AddVehicle.tsx:92-94` sends `/vehicle-papers/check` and immediately uses `got.matches.length` and `got.matches[0].id`; lines 143-150 show a single pre-selected car as “Is this your car?”. The current app also posts to `/vehicles` without a label and writes the legacy pending request through `add_vehicle`. | Keep the existing response keys and shapes during the transition. Exact = one item in `matches`; ambiguous = `[]`, **never the first**. Keep the old `/vehicles` request working and create the shared Plug request server-side when `catalogId` is null. Test the current Android build against every new server slice. | **Must fix before building** |
| **P4** | 4.1–4.4 | **The frame-letter rule is unsafe when applied by make alone.** Plan says Toyota/Lexus drop the final body letter and Daihatsu-built cars keep it. The data has Toyota-badged Daihatsu-built cars and no stored field saying who built the car. A blanket “Toyota drops last letter” would turn real frames `M900A`, `M700A`, `A200A`, `J210E` into wrong codes. | Live Toyota rows include Roomy/Tank `M900A`, Passo `M700A`, Raize `A200A`, Rush `J210E`, Pixis `S700M`. Toyota's own recall for Roomy lists type `DBA-M900A` and frame `M900A-0276453` onwards. The live catalogue has no build-maker column. | Add `frame_code` as a **manual-backed value per car**, with a source and confidence. Do not derive it from `make` alone. Record the build maker (or a legal, documented model list) and require the source before setting it. Toyota/Lexus type suffix drops only where the specific model is confirmed. | **Must fix before building** |
| **P5** | 4.3–4.7 | **Dropping the last letter merges body families; the model filter can still pick one wrong car.** Live has `NZE141` (Corolla and Corolla Axio) and `NZE141G` (Corolla Fielder), both 1.5 petrol with overlapping 2006–2012 years. After the G is dropped, all are `NZE141`. If the paper says model “Corolla” (common on a registration for a Fielder), an exact model filter can choose the Corolla sedan and produce one confident wrong car. | Live rows: `d64b4a23…` Corolla NZE141, `ca69c821…` Axio NZE141, `936285fb…` Fielder NZE141G. Toyota recall page lists type `DBA-NZE141G`, name Corolla Fielder, frame `NZE141-9133776`. The plan's model step only describes stripping “Hybrid” from “CHR HYBRID”; it does not require a body family. | Treat the frame code plus **body family** as the identity. A model word that names only a family (“Corolla”, “Fit”, “Note”) must not choose a wagon, hatchback or sedan. If the paper does not name the body family and more than one body exists, the car stays Being set up until the label. | **Must fix before building** |
| **P6** | 4.2, 4.6, 5 | **The existing `full_model_code` column is not a reliable version code for many makes.** The plan says the label's full model code decides the version, but live values such as “Optima”, “LY”, “J11” are model/generation labels that cover several engines. Treating them as exact would still leave several cars, or one wrong after a later filter. | Live: Kia `full_model_code='Optima'` covers 7 engines (D4FE, G4FJ, G4KC, G4KH, G4KJ, G4ND, G6EA); Suzuki `LY` covers 11 rows and 6 engines; Nissan `J11` covers 5 engines. 130 codes have more than one engine within the same make. | Before matching, split the field into verified code types per make: full grade code, type code, frame code, VIN/build code. Only a code verified to be version-unique may decide the version. Put the rest behind the label/Dominion path. Do not treat “one `full_model_code` column” as one version. | **Must fix before building** |
| **P7** | 6, 11 | **“Car known” promises its own service plan, but the manual is the only allowed authority and only some cars are manual-backed.** The plan says the matching car from any live row gets its own service plan, while section 11 says the manual decides service plans and acknowledges only 618 of 3,136 were verified by a manual. | Plan §6 line 72 says Car known gets “its own service plan”; §11 line 118 says “the manual decides the service plan” and only 618 of 3,136 were manual-backed. | Keep one rule: any live manual-backed car can be matched as Car known; model-specific service plan only when the car and the schedule are manual-backed. Otherwise show the general Roam plan and say so in plain words, not “this car's plan”. | **Must fix before building** |
| **P8** | 4.6, 11 | **Unknown values are not defined, and a filter can turn “unknown” into a confident wrong answer.** The rule narrows by cc and hybrid, and by year inside made dates. If a missing cc is dropped from the candidate set, a correct row with no cc can lose to a wrong row that has cc. Year on the paper is not proved to be model/manufacture year. | Live Noah `ZRR70G` has two 2010-capable rows: `3ZR-FE` 1986 cc and `3ZR-FAE` with cc null. Plan does not say whether null cc survives. Live Nissan Note E12 has 2012–2016 and 2016–2020 rows with the same full code; a 2015 car first registered in 2017 would match only the later row if the paper year is used as a hard filter. | Use three-valued matching: **unknown is not a disagreement**. A null cc, fuel, gearbox or year never removes a candidate. A paper year is a filter only when the plan proves it is the model/manufacture year; otherwise it is a warning flag. If correct candidates remain, Being set up. | **Must fix before building** |
| **P9** | 5, 8 | **“Dominion confirms the label” contradicts “never keep any picture”.** Staff cannot confirm a model code from a label if the only evidence is discarded; or if they confirm only a typed/read value, that is not a label confirmation. | Plan §5 lines 48–56 says one photo and Dominion confirms the label; §8 line 87 says “Never keep … any picture.” No temporary private label evidence, retention or access rule is described. | Define one private label-evidence record: the label photo (or cropped label region) is held only while a Dominion decision is open, unavailable to customers, with a short expiry (e.g. 30 days) and no paper/owner block. Keep the structured code after; delete the picture at decision or expiry. This also settles the privacy wording. | **Must fix before building** |
| **P10** | 5.3–5.7, 6 | **“Do it later” has no durable state.** Fully known, Car known and Being set up describe identity only. They cannot say whether the label is still to come, was already tried, was not found, or is waiting on Dominion. The two alerts and the “Finish setting up” row need that separate state. | Plan §5 promises two alerts, a persistent row and a difference between “later” and “can't find it”, but no `label_status`, `label_requested_at`, `label_tries`, `label_not_found`, `next_alert_at` or equivalent exists in §6. | Add a separate `label_state` to the vehicle: not asked, later, not found, unreadable, different-car, waiting-review, confirmed. Identity state is derived from evidence + label_state. Alerts are an idempotent job with one row per vehicle/date, stop on delete/remove/label or opt-out. | **Must fix before building** |
| **P11** | 5.5, 7 | **A request sent before a later label can become a duplicate or a stale decision.** A Being set-up car goes to Dominion straight away; a label may arrive before or after a decision. The plan does not say to close, update or supersede the request when the label resolves the car. | Plan §5.5 says the car goes to Dominion straight away; §5.3/5.6 say the row remains; §7 says on approval every linked car is rechecked. No rule says what happens when a later label matches an existing car, or when a car is removed before the decision. | One open request per identity; a label that resolves a car automatically closes/supersedes the open request and cancels its alerts. A later Dominion decision may only resolve still-open links. Removing a vehicle closes its link and removes its evidence; the shared request remains for other linked vehicles. | **Must fix before building** |
| **P12** | 8 | **The unreadable-paper path is missing.** The plan keeps “read or typed” per field but never says when typing is offered, how many tries, what counts as a scanned paper, or how fuel is protected. The current app's two-unreadable-tries path still stamps both papers as scanned. | `AddVehicle.tsx:75-82` opens the check screen after two unreadable attempts; `add_vehicle` stamps both `*_scanned_at` regardless of source. Plan §8 mentions per-field read/typed but gives no fallback rule; §10 does not test it. | State the two-attempt rule, the fields the person may type, that both correct paper types must still be submitted, and that a typed-only identity is Being set up (the label can verify it). Fuel unlocks only after both papers are accepted. | **Must fix before building** |
| **P13** | 8 | **The sold-car and changed-plate paths are missing.** “Different plates: ask, don't block” has no resolution. The app has no way to update a plate after a new registration, and selling a car has no transfer rule. | Current app only edits nickname (`my_vehicle.ts:247-252`); `remove_vehicle` hides the row and wipes identifiers. Plan §8 says different plates are not blocked but does not say which plate is kept or how a renewed registration updates the car. | Add “Update car details” that scans a new registration, checks the same chassis, updates plate/colour/engine and keeps the same vehicle's history. A different chassis is a different car: remove and add. Selling means seller removes; buyer adds separately; no owner-to-owner transfer. | Can wait |
| **P14** | 5, 10 | **The paid-photo budget does not fit “everyone is asked”.** A normal add now needs three reads (fitness, registration, label), plus retries. The existing 500 paper reads a day is only about 166 complete adds. The plan says the label shares the limits but gives no new cap, budget or alarm. | Plan §5 line 55 says label shares the scan limits; the existing live cap is `explorer.app_setting.paper_reads_a_day = 500` (finding from first review; migration `20261225220926…:40-45`). 500 ÷ 3 ≈ 166. | Set separate per-person hourly/daily and combined global daily caps sized for the launch plan; count all paid reads, including failed label reads; cache the successful result; alarm at 70/90%. Do not use “same as papers” as the only answer. | **Must fix before building** |
| **P15** | 4.8, 5 | **Cars whose labels have no model code have no workable route to Fully known.** Plan says keep the VIN and “Dominion settles the version”, but no VIN source, pattern, decoder or decision rule is named; `match_cars` does not decode a VIN. | Plan §5 line 50 and §4.8. Live has no VIN decoder; current matching treats VIN as an opaque chassis string. Many European/Korean labels do not carry a Japanese-style full model code. | Either (a) name the official VIN/build-data source per make and store a confirmed VIN pattern, or (b) state that these cars stay Being set up at launch, with general plan and no exact trim claim. Do not promise Dominion can settle what it has no source to settle. | Can wait, with explicit scope |
| **P16** | 6, 5 | **Version-dependent parts are not marked, so the app cannot know which parts “differ”.** The plan tells Car known to show the label prompt for tyres, brakes, lights, body and other parts, but no table says which parts/fit rows are shared versus trim-specific. | Live: `part_fitment` 0 rows; `part_fit_derived` 10 rows/10 cars; `part_listing` 391 rows/63 cars; `vehicle_tyre` 3,548 rows/424 cars; `vehicle_bulb` 5,301 rows/435 cars. 273 of 325 frame+engine groups have more than one tyre size; 145 of 231 have more than one bulb reference. Most cars have no fit rows. | Add a fit-scope fact on the fit evidence: shared by all trims / specific to this version / unknown. Default unknown → ask for the label or say “ask the shop”; never “fits”. Work out only where evidence covers all trims; otherwise mark. | Can wait until the part screen slice |
| **P17** | 10 | **The done tests and migration order are too thin for the changes.** There are five build slices and almost no tests for the old app, label failure, two owners, stale requests, deletion, cost or model-code correction. The plan also puts matching before the catalogue, while its own matching depends on new frame codes and cleaned full codes. | Plan §10 has five generic “done when” lines. Slices 1–3 are server work while current phones install no label step; the two changes to live data (new frame code and relaxed pending table) have no expand/backfill/switch/rollback steps. | Move the frame-code/full-code proof to a read-only zero, then build the data contract and queue; add the tests below; run each migration as expand/backfill/switch with a rollback note before the old app is left on the new server. | **Must fix before building** |

### Every place that assumes a Fleet company and Fleet vehicle are filled

Do not solve this by simply making two columns nullable. These are the live assumptions:

| Where | Assumption |
|---|---|
| `public.vehicle_catalog_pending_requests` | `organization_id` and `fleet_vehicle_id` are `NOT NULL`; `source` check allows only `scan`, `manual`, `find_parts`; unique index `(organization_id, fleet_vehicle_id)` while `status='pending'`; indexes start with `organization_id`; no `plug` source. |
| `_fleet-server/vehicle_catalog_pending_queries.ts:31-189` | Upsert and supersede look up/update by `organization_id` + `fleet_vehicle_id`. |
| `_fleet-server/pending_vehicle_catalog_routes.ts:431-482` | `/vehicle-catalog-pending/my` requires an organisation and scopes by `fleet_vehicle_id` (or the driver's assigned Fleet vehicle). |
| `_fleet-server/pending_vehicle_catalog_routes.ts:485-595` | Admin list/detail group and count by Fleet rows; the response says `fleet_count`; some expected columns (`proposed_production_start_year`, etc.) are not in the live table, showing this path is legacy. |
| `_fleet-server/pending_vehicle_catalog_routes.ts:597-646` | Request-info reads/writes the Fleet KV `vehicle:<fleet_vehicle_id>`. |
| `_fleet-server/pending_vehicle_catalog_routes.ts:683-756` | Approve-existing requires a Fleet KV vehicle, writes its catalog id, runs picture lookup and maintenance bootstrap, then links Fleet siblings. |
| `_fleet-server/pending_vehicle_catalog_routes.ts:758-981` | Approve-new creates a catalog row then requires a Fleet KV vehicle; no Plug branch. |
| `_fleet-server/pending_catalog_link.ts:40-105, 176-226` | Sibling linking requires `fleet_vehicle_id`, reads/writes Fleet KV, runs Fleet picture/bootstrap work, and calls the Fleet research queue. |
| `_fleet-server/vehicle_catalog_pending_queries.ts:31-189` | The only writer and superseder for Fleet requests use the same two fields. |
| `_fleet-server/company_gate.ts:79` | The customer `/vehicle-catalog-pending/my` route is behind the Fleet company gate. |
| `apps/admin/src/components/admin/AdminDashboard.tsx:51`, `DominionHomes.tsx:31`, `ChangeRequestInbox.tsx:22` | Dominion home badges/counts call the old open-request endpoint. |
| `apps/fleet/src/services/pendingVehicleCatalogService.ts`, `apps/driver/src/services/pendingVehicleCatalogService.ts`, their `useMyPendingCatalogRequests` hooks | Fleet and Driver customer screens call `/vehicle-catalog-pending/my`; a null organisation would not be a valid input. |
| `apps/admin/src/components/admin/vehicle-catalog/PendingVehicleCatalogManager.tsx` and `research-engine/ResearchVehiclesTab.tsx` | The visible Pending catalog screen reads `catalog_research_job` (`jobs`), not the old pending table. `catalog_research_job.origin` allows `fleet`, `owner_fill`, `sweep`, not `plug`. |
| `_fleet-server/catalog_research_worker.ts:231-251` | A vehicle job reads its pending request by `pending_request_id`; no Fleet company is required there, so this is the one existing path that can accept a Plug-origin job once allowed. |

The simplest safe route is therefore: keep the old table Fleet-only, add `origin='plug'` to research jobs, create the job and one link table entry per unresolved Plug identity, and teach the existing job review/approve path a source-aware branch. That keeps one visible queue and avoids inventing fake organisation ids or rewriting seven Fleet endpoints.

## “Do it later”: every way back

| Situation | What must happen |
|---|---|
| App closed after choosing later | The vehicle and a server-side `label_state=later` must already exist. Reopening on any phone reads the server, not a phone-only flag. |
| No signal | The person can still finish adding the car after both papers if the car already matches the catalogue; the label state remains “later”. A label photo needs signal to read. When signal returns, the row and one explicit “Try the label again” action return. |
| New phone | Same server state; “Finish setting up your car” appears from the account, with no dependency on the old phone's local draft. |
| Signed out | No vehicle data shown. Signing back in restores the same server row, pending state and alerts. |
| Car removed | The vehicle, its label evidence and its waiting link close; no “finish” row and no alerts on a later sign-in. A shared request remains only for other linked cars. |
| Papers renewed or plate changed | The label status and label evidence stay. A new registration scan updates the same vehicle after the chassis check; it does not create a second vehicle or restart the label. |
| Dominion settles it first | The vehicle becomes Car known. If the label was never supplied, only “Fully known” remains; a later label runs the normal match and must not create a second request or a duplicate alert. If the label already supplied the code, the label path may make it Fully known without re-review. |
| Label shows a different car | Do not store that code or link it. Keep the vehicle at Car known or Being set up. The row has one retry and the explicit “I can't find it” exit; the existing open request, if any, stays. |
| Two alerts at most | First after the next full day, second after seven days; no third. They stop immediately on label confirmation, “I can't find it”, vehicle removal, account deletion or the person turning that alert kind off. The row stays even when alerts are off. |

## Part 2: filling in the model codes

### 2.1 Where correct full model codes can come from, make by make

**Recommendation: use maker manuals and official recall/type lists to fix frame/type facts; use maker parts catalogues or the owner's label (checked by Dominion) to establish the full grade code. Never use a generic VIN decoder or a model-name catalogue as the authority for an exact grade.**

| Source | Trust | Allowed / limits | Work | What it can actually give |
|---|---|---|---|---|
| Maker manuals already uploaded | Highest for service and specification, but not a grade catalogue | Already in Roam; 561 Toyota and 21 Honda manuals live. Only 534 Toyota manuals carry `model_codes` and 323 carry `type_codes`; these are mostly frame/type codes, not grade suffixes. | Low for frame/engine/year; not enough for full grade code | Frame code, engine, gearbox, drive, year, some type codes; not the label's full suffix like `AHXNB-A`. |
| Official maker recall and type lists (Toyota, Lexus, Honda, Nissan, Mazda, Suzuki, Subaru, Mitsubishi) | High, primary maker source; public pages | Use the factual type/frame tables with attribution. They are incomplete: only recalled ranges, not every grade or year. | Medium: extract type code and frame range per recall | Type code plus frame prefix, serial range, model names. Often shows type `ZRR80G` with frame `ZRR80-`; it does **not** show every full grade code. |
| Maker parts catalogue / authorised dealer parts system | High, often the only source that names the exact grade/model code | Access is licensed or paid; Amayama/YoshiParts permission is recorded for drawings, not confirmed for bulk copying of a catalogue. Confirm terms before bulk use. | High: many grades/years, one page or API lookup each | Full grade/model code, frame, engine, transmission, parts and sometimes build dates. This is the practical source for `DAA-ZYX10-AHXNB-A`. |
| Official type-approval / registration lists | High if the issuing authority publishes the exact model/grade | Public official lists; country-specific. MLIT recall lists are a subset. | Medium to high | Type and frame, rarely the manufacturer's full grade suffix. |
| Owner's label, confirmed by Dominion | Primary evidence for that one car; not a population source | User-submitted; staff must check it against a maker source. One label is one car. | Low per car, but scales with people | The exact code printed on that car and a photograph of the evidence. |
| Generic VIN decoder / online catalogue | Low for exact trim | Not acceptable as proof; a VIN may identify market/model but not every grade. | Low but misleading | A guess. Do not use it to make Fully known. |

**By make**

| Make | Best source for frame/type facts | Best source for the full grade code | Comment |
|---|---|---|---|
| **Toyota** | 561 uploaded manuals; official Toyota recall pages; MLIT recalls | Toyota parts catalogue/grade pages; owner label; Dominion check | 98 of 682 cars have a full code today; 534 manuals have frame/type codes. Recall pages prove body-letter drop for many models. |
| **Lexus** | Lexus/Toyota recall pages; manuals | Lexus parts catalogue; owner label | Lexus recall pages show type `AGL20W` and frame `AGL20-`; the final W is a type suffix. |
| **Daihatsu-built Toyota** (Roomy/Tank, Passo, Pixis, Raize, Rush) | Daihatsu/Toyota recall pages; owner label | Daihatsu parts catalogue; owner label | Keep the final letter: `M900A-0276453` and `LA300A-1000053` are real frames. Do not apply the Toyota drop rule by badge. |
| **Honda** | Honda recall pages; Honda manuals (21 only, none with model codes) | Honda parts catalogue; owner label | Type `DAA-GP5`, frame `GP5-1000012`; the final digit stays. Full model code is not in most current rows. |
| **Nissan** | Nissan recall pages; parts catalogue | Nissan parts catalogue; owner label | Note E12 type `DBA-E12`, frame `E12-000101` (six digits). Live `full_model_code` `DBA-E12-XCVT` is shared by different engines and is not a unique grade code. |
| **Mazda** | Mazda recall pages; manuals/parts catalogue | Mazda parts catalogue; owner label | Demio type `LDA-DJ5FS`, frame `DJ5FS-100044`; the final S is part of the frame. |
| **Suzuki** | Suzuki recall pages; parts catalogue | Suzuki parts catalogue; owner label | Swift Sport type `CBA-ZC33S`, frame `ZC33S-100043`; final S stays, six digits. |
| **Subaru** | Subaru manuals/recall pages | Subaru parts catalogue; owner label | BRZ frame `ZC6-002001`; six digits. |
| **Mitsubishi** | Mitsubishi recall pages; manuals | Mitsubishi parts catalogue; owner label | eK type `5BA-B33W`, frame `B33W-0600201`; final W stays, seven digits. |
| **Hyundai** | Hyundai recall/VIN data; parts catalogue | Hyundai dealer build data / VIN-specific parts; owner label | No Japanese-style full model code on many labels; use VIN-specific official data. |
| **Kia** | Kia recall/VIN data; parts catalogue | Kia dealer build data / VIN-specific parts; owner label | Live `full_model_code='Optima'` covers seven engines; do not use as a grade code. |
| **BMW** | BMW VIN/build data; parts catalogue | BMW VIN-specific build sheet/parts; owner label | VIN may identify build, but no Japanese full model code. |
| **Mercedes-Benz** | Mercedes VIN/type data; parts catalogue | Mercedes VIN-specific build data/parts; owner label | No Japanese full model code assumed. |
| **Volkswagen** | VW VIN/type data; parts catalogue | VW VIN-specific build data/parts; owner label | No Japanese full model code assumed; 35 live cars have a `full_model_code` but it is not confirmed as grade-unique. |

The 561 Toyota manuals and 534 non-empty `model_codes` are enough to repair a substantial part of the frame-code layer now. They do not supply the missing C-HR grade code. That needs a parts-catalogue grade page, the owner's label, or both.

### 2.2 One car with many model codes: store one car, many code aliases

**Recommendation: keep one row per real version in `vehicle_catalog`, and add a child table of model-code aliases under it.**

Do **not** create one `vehicle_catalog` row per code. Live has **37 foreign-key columns across 36 tables** pointing at `vehicle_catalog` (parts, derivations, listings, tyres, bulbs, catalogue sections, schedules, manuals, pictures, Fleet links, research and pending results). One row per code would split every one of those attachments and create thousands of near-doubles.

Use a table like `vehicle_catalog_model_code`:

- `vehicle_catalog_id` → the one real version; `code_norm`, `code_display`, `code_type` (`full_model_code`, `type_code`, `frame_code`, `vin`), `market`, `source_kind` (`owner_label`, `maker_manual`, `maker_recall`, `parts_catalogue`, `maker_build`), `source_url`/evidence, `confirmed_by`, `confirmed_at`, `status` (`confirmed`, `needs_check`, `rejected`).
- A code is unique within its real scope: at least `(make, market, code_type, code_norm)` for a full code, and `(code_type, code_norm, make, frame_code)` where needed. Code alone is wrong: “LY” appears as a Mazda MPV code and a Suzuki Vitara code.
- One version can have many aliases; every matching code resolves to the same `vehicle_catalog_id`. Parts, schedules, tyres, bulbs, pictures and Fleet links stay on the existing car row.
- Keep `vehicle_catalog.full_model_code` as the display/legacy value until the child table is backfilled. The child table, not the one text field, becomes the matching source.

This also gives Dominion one clear decision: “this label code belongs to this existing version” or “this is a new version”. It avoids creating a new near-double for every grade spelling.

### 2.3 Finding and marking wrong existing codes without deleting them

**Recommendation: mark evidence and status; never delete the row or the old code.**

1. Put a status beside each stored code: `confirmed`, `needs_check`, `conflict`, `rejected_as_code` (the row stays; the code is hidden from matching). A code with no source is `needs_check`, not trusted.
2. Run three checks: (a) codes repeated on more than one engine/gearbox/fuel within the same make and technical car; (b) suffixes or short labels reused across many chassis codes; (c) codes that contradict a manual-backed frame/engine/year. Live already shows 130 full codes with more than one engine within the same make, and `AHXEX` on 16 entries across 14 chassis codes.
3. Preserve the old value and the evidence in an audit row. A corrected code gets a new row; the old one is hidden from matching. This follows the owner's “nothing deleted”.
4. A code with a conflict is not used to make a car Fully known until a person or a maker source resolves it. A code on an existing row with parts or a Fleet link goes to a person; it is never auto-joined on a guess.

### 2.4 When Dominion confirms a label

**Recommendation: save the code mapping and its evidence; do not let one label create specs or parts by itself.**

Save:

- the vehicle, the exact full model code, frame number/type code, engine code, cc, gearbox, drive, colour/trim code as read;
- the label photo or cropped label evidence in private storage, its hash and the read source;
- who checked it, when, which maker source or existing version it was checked against, and the decision;
- either the existing `vehicle_catalog_id` or a new draft version id;
- the model-code alias row, linked to the version, with `source_kind='owner_label'` and `confirmed_by`.

Proof needed: the label must show the frame number matching the papers; the full code must be read from that label; the deciding staff member must compare it with the maker's manual, a maker parts catalogue, an official type list, or a second independent trusted source. A single user's photo is evidence of what is on the car, not of what the maker specifies. If the only evidence is one photo and no trusted source, create a `needs_check` draft, not a confirmed version.

What happens next:

- Existing version: add/confirm the alias, link the waiting vehicles, and show the label-derived trim. Keep existing manual-backed specs. Do not overwrite manual facts with label-only values.
- New version: create a draft `vehicle_catalog` row with the code/frame/engine; specs and parts remain “needs checking” until a manual/parts source fills them. Future labels can match the code, but parts/schedules do not become confirmed merely because the version exists.
- Parts/specs tied to a version must be reviewed for the new grade; the plan must not copy another grade's parts automatically. Tyres, bulbs and fit rows may be left unknown and ask for the label/shop.

### 2.5 What can be automatic, and what a person must check

**Automatic:** extract and normalize the code; check frame against papers; look for an exact confirmed alias; propose one or no car; flag duplicate/conflicting codes; fill frame/type/year/engine facts from an uploaded maker manual; batch-check official recall/type lists; suggest an existing version.

**A person (or a second trusted source) must check:** any new full grade code; any code with more than one engine/gearbox/fuel; any code that exists only on the owner's label; any conflict with a manual; any row with parts or Fleet links; any new version’s specs; any trim name; the final catalogue link when the evidence is ambiguous. An automatic rule may approve a batch only where the source is a maker manual or an official maker list and the match is exact.

### 2.6 How many label confirmations a week

**These are estimates, not measurements.** Assumptions: 70% of first labels do not find an existing exact code (live: 992/3,136 = 31.6% have any full code, and only 148/3,136 = 4.7% are three-part); duplicates mean several people share a code; one week's intake. Even after code fill, new/unseen grades still arrive.

| New people in one week | Labels needing a look before de-duplication (70%) | If duplicate codes are 30% / 60% / 85% fewer | One owner at 5 minutes each | One owner at 1 minute each |
|---:|---:|---:|---:|---:|
| 100 | 70 | 49 / 28 / 10 | about 4 hours | about 49 minutes |
| 1,000 | 700 | 490 / 280 / 105 | about 23 hours at 280 | about 4.7 hours at 280 |
| 10,000 | 7,000 | 4,900 / 2,800 / 1,050 | about 88 hours at 1,050 | about 17.5 hours at 1,050 |

So a first 100-person week is feasible for one owner if each decision is quick. A 1,000-person week is not a one-owner job once hundreds of distinct grades appear. Even 1 minute each is most of a working week.

**Simplest fix:** approve a code once globally, never per person; future labels with that code match automatically. Auto-accept exact matches from a maker manual/official maker list after one sample check; send only new/conflicting codes to the owner. Add a second reviewer for batches. With that, one owner can handle the first small cohort; two staff are needed for the first 1,000-person intake. The numbers above are guesses and must be replaced with measured rates after the first test cohort.

## Part 3: parts that depend on the version

### 3.1 Can version-dependent parts be worked out, or must they be marked?

**Recommendation: they must be marked. Only a small part can be worked out from today's rows.**

What the tables hold:

| Table | What it is tied to | What it can tell us |
|---|---|---|
| `part_fitment` | A part, a `vehicle_catalog_id`, frame/generation, engine, year | The old fit table is empty (0 rows). It cannot currently classify anything. |
| `part_fit_derived` | One exact `vehicle_catalog_id`, OE/interchange group, position, year | A derived fit for one version; 10 rows on 10 cars. It cannot by itself say another trim shares the part. |
| `part_listing` | One exact `vehicle_catalog_id`, interchange group, position, year, trust | A listing for one version; 391 rows on 63 cars. A listing on one trim is not proof for every trim. |
| `vehicle_tyre` | One exact `vehicle_catalog_id`, position, size, pressure, optional | 3,548 rows on 424 cars. 273 of 325 frame+engine groups have more than one listed size, so tyres often differ by grade. |
| `vehicle_bulb` | One exact `vehicle_catalog_id`, position, bulb ref, wattage | 5,301 rows on 435 cars. 145 of 231 frame+engine groups have more than one reference. |
| `car_part_place` | One exact `vehicle_catalog_id`, brand/number/position → catalogue section | Owner's placement only; 0 rows on live. It is not a fitment fact. |
| `car_catalogue_section` | One exact `vehicle_catalog_id` and section/page | Which sections a version's catalogue page shows; 436 rows on 2 cars. It is not a fitment fact. |

So a rule can find variation where the same frame + engine has several trims and the rows disagree (tyres, bulbs, some catalogue sections). It cannot prove that a part fits every trim from absence, and the old `part_fitment` table is empty. The safe design is a `fit_scope` (or equivalent) on each fit/list row or part group: **shared across all trims**, **this version only**, **unknown**. Only a manual-backed row with coverage of every trim gets “shared”; a row tied to one `vehicle_catalog_id` is “this version only” unless another trusted evidence covers more.

### 3.2 What should happen when the data does not say either way?

**Recommendation: treat unknown as “do not claim it fits”.**

- For Car known, a part whose `fit_scope` is unknown or `this version only` shows “Add your car's ID label to check this fits” (or asks the shop), never “fits”.
- For Fully known, a part still shows “fits” only when the evidence row itself is confirmed for that version; the label proves the version, not the part.
- For tyres, brakes, lights, body and any other part that the manual or parts data shows varying by grade, default to requiring the label until a shared fit is proved. Never infer fit from the same engine/frame alone.
- Do not let a lack of parts data turn into a “no” or a “fits” statement; show “not checked for this car” in plain words.

## Part 4: what is still missing

Beyond P1–P17, the plan does not yet cover:

- **Who may see the label evidence.** Staff need the label to confirm a code, but must not see the owner's name, address, TRN, phone, email or account. A private evidence view with cropped label, no paper photo, no user link and a delete/expiry rule is needed.
- **What Dominion staff see.** For a fast decision they need: make/model/year, frame code, all conflicting candidates, full model code from the label, engine/gearbox/drive/body, the maker source and its page, the existing catalogue matches, which fields disagree, and a plain “same car / different car / needs another photo” choice. They must **not** see the person's name, email, phone, user id, plate, full VIN/chassis serial, location, paper photos, or “how many companies asked”. Show “3 cars waiting for this version”, not who they are.
- **What a label reader returns.** The plan says read gearbox code, cc, trim code and plant; the current paper reader prompt does not ask for gearbox code or plant. The tag reader contract, field whitelist and failure states are not written. Add them before slice 4.
- **What “photo” means for the label.** The plan needs a make-specific location picture for at least the 11 common makes, a clear fallback if the label is behind a seat/under the bonnet, and a private review copy. One generic door-jamb picture is wrong for several makes.
- **How a person finds a label when it is missing.** The plan has “I can't find it”, but not the short help that tells them the other official places to look (bonnet plate, windscreen VIN, second door label) without pretending a bare VIN proves a trim.
- **A real transfer/sale journey.** “Two people may add the same car” is not the same as transferring a garage. The buyer adds separately; the seller removes or keeps their own history. There is no “this car is now mine” hand-off, and the plan should say so in plain words so nobody shares an account.
- **A repair path after a wrong label.** If staff later find that a confirmed code was wrong, the hidden alias, linked vehicles, parts and service plan need a correction path and a user message. “Nothing is deleted” needs an “unlink/redo” job, not just a status.
- **Backups and rollback for catalogue changes.** The plan says “nothing is deleted”, but new codes, joined cars and changed parts are still live writes. It needs a tested copy, batch limits, a run log and an undo before the first batch.
- **Pricing and quota owner.** Three photo reads per add change the paid-read budget; the plan should name the daily global cap, per-person cap, retry allowance and the alarm threshold. “Same as papers” is not a budget for a feature that asks everyone for one more photo.
- **The acceptance tests.** The five “done when” lines are too broad for the number of failure paths. The extra tests below should be in the plan before it is called ready.

## What I withdraw, and what I still stand by

### Withdraw

1. **“Never drop a body letter; ZRR80G is the frame series.”** Withdrawn. Toyota's own recall pages list type `DBA-ZRR80G` with frame `ZRR80-0055660` and type `DBE-NCP51V` with frame `NCP51-0319598`. The same pattern appears for Corolla Sport `NRE210H` / frame `NRE210-`, Hiace `TRH200V` / frame `TRH200-`, and Lexus `AGL20W` / frame `AGL20-`. The plan is right to separate `frame_code` from `chassis_code`; the final letter is often a type suffix, not part of the frame.
2. **“Accept the car and settle trim later without asking.”** Withdrawn. The owner has decided everyone is asked for the label and trim matters for parts. The review should not reopen that.
3. **“Short codes with no dash always need the tag.”** Withdrawn as an absolute. A three-character Honda `GP5` or Nissan `E12` is a real frame code, and no dash does not make it unidentifiable when the known code, make, model and 6/7-digit serial agree. I still stand by no generic “try every prefix”: the code must be a known code, unique against longer codes, and the make-specific serial length must be confirmed.
4. **“Only manual-backed cars can be matched.”** Withdrawn for showing a car. The owner's choice lets any live car be Car known and the manual decides the service plan. I still stand by not promising a model-specific **schedule** from a row no manual backs.
5. **“Fix the catalogue before any matching.”** Withdrawn as a hard sequence. With no live Plug vehicles, matching can be built first; the catalogue can be corrected in parallel. I still stand by not letting an unverified code make a car Fully known or a model-specific claim.
6. **“No request to Dominion when there is no tag.”** Withdrawn because a Being set-up car sent to no queue would never resolve. I still stand by one shared request, with an automatic close/supersede when a later label settles it.
7. **“Crop the owner's details before any upload.”** Withdrawn as a mandatory build step because it cannot be done reliably for every paper on every phone. I still stand by stripping all metadata, never storing the paper photo, never returning owner fields, and telling the reader/privacy page exactly what is sent.
8. **“Accept the car as a technical identity, not a trim.”** Withdrawn because trim now decides parts. I still stand by not asking the person to choose a version; the label, not a picker, decides it.

### Still stand by

1. The no-code fallback must be removed. The plan does remove it (step 9). This remains the highest-value fix.
2. One shared review path and one link table for every waiting vehicle; no second queue. The plan adopts this, but should use the research job list that the screen actually reads.
3. Read versus typed must be stored per field. The plan adopts this; it is necessary before calling a car Fully known.
4. The two papers must be cross-checked on chassis **and** plate; a different plate must be explained, not silently picked. The plan now says ask, not block; it still needs a resolution path.
5. A user's label must never edit the catalogue by itself. The plan adopts this.
6. Hidden photo place/time must be removed from every accepted image type before it goes to a reader. The plan adopts this.
7. The label read must share the paid-photo limits and be cost-capped. The plan says it shares; the numbers still need to be sized.
8. The parts question needs an explicit “unknown” answer. The plan's Part 3 wording is right in intent; it must be implemented as a marked `fit_scope`, not guessed from engine/frame.
9. The done tests must include the old app, failure, delete and two-owner paths. They are still missing.

## Changes to the build order

Keep the plan's small-slice discipline, but change the first slices so the plan cannot ship a wrong confident car:

| New order | What | Proof before moving on |
|---|---|---|
| **0. Read-only proof** | Build no user path. Write the exact frame-code derivation table from manuals/recalls, including Daihatsu-built models; test the Fielder/Axio, Noah, Hiace, Daihatsu, Suzuki, Mitsubishi, Mazda and Subaru cases. Audit existing `full_model_code` and repeated codes. | Every test below returns the specified result; no test returns one wrong car. No table or live row changed. |
| **1. Data and matcher** | Add `frame_code` with source; add the model-code alias table and evidence status; implement three-valued unknown handling; remove no-code fallback; leave the old `/vehicle-papers/check` response shape intact. | Exact returns one, ambiguous returns none; old installed app gets one or none and never picks a guessed first; 1,000-car sample has no confident wrong test. |
| **2. Real shared queue** | Add `origin='plug'` to research jobs and one link table; do not make Fleet fields nullable. Create one job per identity; show it in the Pending catalog Vehicles tab. | Two owners produce one job; it appears on the existing page; approval links both; different engine does not; removal closes links. |
| **3. Papers, label state and limits** | Add paper read/typed provenance; unreadable-paper fallback; durable `label_state`; label-evidence retention; combined paid-read cap and alerter; privacy/export/delete fields. | No fuel before both papers; later works on new phone; remove cancels; photo expiry; 167th add at the old cap is refused plainly; no owner PII. |
| **4. Labels and screens** | Add the label step, “Do it later / I can't find it”, finish row, two alerts, mismatch, staff evidence screen and the auto-close when a label settles an open request. | Every “do it later” way back; label from another car leaves state; two alerts at most; no version picker. |
| **5. Parts meaning** | Add fit scope and default unknown; only shared/manual-backed parts show fits; version-specific parts ask for the label. | Empty `part_fitment`, 10 derived rows, 391 listings and the tyre/bulb variation all produce “ask” rather than a false fit. |
| **6. Catalogue fill and go-live** | Fill codes in bounded batches from official/maker sources, join duplicates with the existing reversible tool, hide bad aliases, then enable Fully known and the label queue for everyone. | No deletion; all joins reversible; every new confirmed code has a source; queue is empty or has a named owner; rollback tested. |

## Extra tests to add

All serials below are made up. They supplement, not replace, the plan's tests.

| # | Test | Made-up input | Expected |
|---:|---|---|---|
| 1 | Toyota Fielder with generic paper model | `NZE141-1234567`, 2010, model `Corolla`, 1496 cc, petrol | Not the Corolla sedan; if Fielder body is not on the paper, Being set up with label requested. |
| 2 | Toyota Axio with specific model | `NZE141-1234567`, 2010, model `Corolla Axio` | Car known for Axio, not Fielder. |
| 3 | Daihatsu-built Roomy | `M900A-0123456`, Toyota Roomy | Keep the A; match Roomy, don't turn it into M900. |
| 4 | Daihatsu-built Passo | `M700A-0123456`, Toyota Passo | Keep the A. |
| 5 | Daihatsu-built Raize | `A200A-0123456`, Toyota Raize | Keep the A. |
| 6 | Rush | `J210E-0123456`, Toyota Rush | Keep E. |
| 7 | Hiace type vs frame | paper frame `TRH200-0123456`, label type `CBF-TRH200V` | Frame code TRH200; no V in the frame. |
| 8 | Toyota with final type suffix | paper frame `ZRR80-0123456`, label type `DBA-ZRR80G` | Frame code ZRR80; model body decides Noah/Voxy/Esquire; otherwise Being set up. |
| 9 | Suzuki keeps S | `ZC33S-123456`, 2018 Swift | Keep S, six digits; one Swift Sport technical car. |
| 10 | Mitsubishi keeps W | `B33W-0600201`, eK | Keep W, seven digits. |
| 11 | Mazda keeps S | `DJ5FS-100044`, 2015 Demio | Keep S, six digits. |
| 12 | Subaru six digits | `ZC6-002001`, BRZ | Six digits, keep ZC6. |
| 13 | Honda short code no dash | `GP51000012`, 2015 Fit | `GP5` + seven digits; Car known, not tried as GP51. |
| 14 | Nissan short code no dash | `E12000101`, 2015 Note | E12 + six digits; keep two engines ambiguous until label. |
| 15 | Wrong serial length | `GP5123456` (six digits) for Honda | Not exact; Being set up; no guessed split. |
| 16 | Noah unknown cc | `ZRR70G-0123456`, 2010, 1986 cc | Keep both 3ZR-FE and 3ZR-FAE candidates; do not pick one from missing cc. |
| 17 | Nissan registration year later than build | used Note first registered 2017, papers say 2017, build 2015 | Do not filter away the 2012–2016 row unless the year is proved to be model year; else Being set up. |
| 18 | C-HR label absent | `ZYX10-0123456`, papers C-HR | Car known (one technical car after duplicates); label still requested. |
| 19 | C-HR existing new code | same, label `DAA-ZYX10-AHXNB-A` | Frame matches; label maps to one existing version only after confirmed; no duplicate. |
| 20 | Shared suffix | `AHXEX` on 16 entries/14 chassis | Suffix alone cannot select a version; ask for label if full code missing. |
| 21 | Kia full-code false friend | `Optima`, 2018 | Seven engines; not fully known; label/VIN source required. |
| 22 | Suzuki LY false friend | `LY`, Vitara | Six engines; not fully known. |
| 23 | Nissan E12 full code | `DBA-E12-XCVT` | Two engines in live rows; not fully known. |
| 24 | Old installed app, exact | one match | Response keeps `car` + `matches` shape; old app shows one car; no crash. |
| 25 | Old installed app, ambiguous | two genuine candidates | `matches: []`; old app shows “We're adding your car”; never first-only. |
| 26 | Old installed app, no label | `POST /vehicles` from current build | Vehicle added; shared Plug research job/link created; old app does not write a dead pending row. |
| 27 | Two owners, same car | same make/frame/engine, two accounts | One research job, two links; approval links both; different engine links neither. |
| 28 | No label then later label | owner chooses later, then label matches existing | Open waiting request closes; no duplicate job; Car known becomes Fully known; alerts stop. |
| 29 | Label different car | papers `ZYX10-…`, label `ZYX10-0999999` | No code saved, no request from the bad code; retry/finish row. |
| 30 | Car removed before decision | owner removes while link open | Link closes and label evidence is deleted; no “ready” alert; shared request remains for others. |
| 31 | New phone | choose later, sign in on another phone | Finish row appears from server state; no local draft needed. |
| 32 | Signed out | choose later, sign out, sign in | No data visible while signed out; same row after signing in. |
| 33 | Paper renewal | new registration, same chassis, new plate | Same vehicle updated after check; history and label state kept; no second vehicle. |
| 34 | Sold car | seller removes, buyer adds | Seller loses active vehicle; buyer adds separately; no shared account; seller's old history stays with seller. |
| 35 | Fuel before papers | any new vehicle with one paper | Refused with plain message; no fuel row. |
| 36 | Two unreadable papers | two failed reads on both | Accepted paper types after confirmation, manual fields; Being set up; fuel allowed; label can verify. |
| 37 | Paid-read cap | 3 reads per add, 167 adds at 500/day | 167th add refused before the paid call; draft preserved; budget alarm at threshold. |
| 38 | Metadata/PII | label and paper with test EXIF and a made-up owner block | No metadata reaches reader; owner fields not returned/stored; any review label photo private, expiring and access-logged. |
| 39 | Version-dependent tyre | same frame/engine, two grades, different listed tyre size | Car known asks for label; Fully known shows only the fit proven for that grade. |
| 40 | No part data | car with no tyre or fit rows | No “fits” claim; wording says not checked / ask shop. |
| 41 | Confirm new label | staff confirms a code | Alias saved with source; specs stay draft until manual/parts proof; all matching linked vehicles update once. |
| 42 | Wrong confirmed code corrected | staff hides a confirmed code | It disappears from matching, old code retained, linked cars re-evaluated rather than silently kept. |

## What I could not check

- I did not see the owner's C-HR label photograph. `DAA-ZYX10-AHXNB-A` is supplied in the question; live has no such code. `AHXEX` appears on 16 entries across 14 chassis codes, but that proves only that the suffix is not unique by itself.
- I could not verify every Toyota/Lexus model's built-by exception. The recall examples confirm the drop for several models, and live shows Toyota-badged Daihatsu-built models that must keep the letter. I could not find a complete official build-maker mapping.
- Public recall lists are not a complete type list; they cover recalled ranges. I could not confirm all grades or all years for any make from them.
- I could not confirm Roam's permission to extract full model-code facts from Amayama/YoshiParts. The owner's recorded permission is for drawings. Confirm the terms before bulk use.
- I did not run the app, a migration, a test copy or any live write. The old-app conclusions are from the current code, not a run on a phone.
- I have no official model-level Jamaican registration data. The volume numbers in Part 2.6 are assumptions, not measurements.
- I could not check whether every paper's “YEAR” box in Jamaica is model year, manufacture year, or first registration; the law and forms distinguish model year and year of manufacture. The plan must prove which one the reader reads before treating it as a hard filter.
