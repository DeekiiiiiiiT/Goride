# Manuals — second opinion on the road from upload to the cars

Written 3 Dec 2026 (UTC). Read-only review: no code, migration or data was changed. Every claim below is a `file:line`
or a count from the live database (`csfllzzastacofsvcdsc`), SELECT only. The other reviewer's report
(`docs/manuals-self-running-audit.md`) was read **last**, as asked; §4 answers it.

**Verdict: change one part.** Upload → page jobs → AI read → draft rows → placement → approve is the right shape and I
would keep it. The part that is wrong is the deciding layer: the rule that says which cars a figure belongs to has two
deliberate shortcuts that put a correct number on the wrong car, and it reports those rows as "sure". Fix that before
anything is allowed to approve itself.

**Against the code-reviewer scale: Changes needed** — 2 Critical, 4 High, 2 Medium, 1 Needs checking.

---

## 1. Is the basic design right for the goal?

### Kept — this is sound, do not touch it

| Piece | Why I keep it | Proof |
|---|---|---|
| Page jobs + cron + time budget | A 470-page book cannot be read in one request; the queue, the lease, the sweep and the 90-second budget are correct and have run 4,174 pages with 0 failed | `maintenance_manual_worker.ts:119-190`, live: 4,174 done pages |
| Draft rows before the catalogue | Nothing reaches a car until a value is a stored row with its page number. Reversible, auditable | `maintenance_manual_spec_row` has `evidence_page`, `status` |
| One placement rule, tested against drift | It is **byte-identical** today, and a test fails the build if it ever drifts | verified: 86,413 bytes both, identical; `manual_placement.drift.test.ts:8-12` |
| Every write is logged | `mm_spec_history` writes old and new value with the manual and page | `20261127191503_mm_manual_spec_rows.sql:159-177` |
| The four targets | catalogue column / `catalog_spec_value` / `vehicle_tyre` / `vehicle_bulb` is the right set for oils, fluids, capacities, tyres, bulbs, fuel | `20261203025843_mm_bulb_watts_approve.sql:91-293` |
| All 22 keys have a home | Every `SPEC_KEYS` fluid/fuel/battery key exists in `spec_key`; `fuel_tank_capacity` is a catalogue column and is handled separately | live: 21 of 22 in `spec_key`, the 22nd in the column branch |

### Wrong — but not for the reason given

**"Placement after reading" is correct.** Doing it inside the AI call would be untestable and unarguable. Keep it after.

**Placement per page is the fault.** A value's identity in this system is its page (`maintenance_manual_spec_row`,
`UNIQUE`-less, keyed by `manual_id + evidence_page`). So the same figure printed on two pages becomes two rows, and two
different figures for the same car and the same key become two rows that both claim the same car. There is no constraint
that says one car has one engine-oil capacity. Live: **1,843** (book, kind, key, car) triples where two "sure" draft rows
disagree. See CR-01.

**The catalogue is not the constraint people think it is.** For fluids, fuel and battery the closed key list works. For
bulbs it does nothing: the bulb key is whatever the reader typed, and there are **545** different keys for 4,275 rows.
`vehicle_bulb.position` is a free-text column, so "Headlamp", "Headlamp — Halogen headlamp" and "headlamp_low_beam —
Vehicles with halogen headlamps" are three different parts of the same car. See CR-06.

**"Placed by rule" and "proved" are the same flag, and that is the deep fault.** `buildSpecDraftRows` marks a row
`likely` when `tick.resolved` is true (`maintenance_manual_specs_prompt.ts:462`), and `resolved` means only "the rule
returned at least one car". The rule returns cars after **deliberately throwing away** words it does not recognise — see
CR-02. So there is no signal anywhere in the data that means "this placement is proved", which is exactly the signal the
other reviewer's decide step needs and does not have.

---

## 2. What breaks silently today

### CR-01 Two sure rows for one car; the last one approved wins — **Critical**
**Where:** `supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts:427-468` (no conflict check), `supabase/migrations/20261203025843_mm_bulb_watts_approve.sql:73-84, 254-293` (writes one car, one key, no conflict check), `supabase/migrations/20261127191503_mm_manual_spec_rows.sql:112-150` (replace per page, no unique key).
**Introduced by this change?** No — already there.
**What's wrong:** nothing stops two draft rows from claiming the same car for the same key with different values, and
approving writes them one after another with the last write winning.
**Why it matters:** "Approve all Roam is sure of" writes both. Live, Toyota HiAce 2022, `coolant_capacity_l`:
`Gasoline, with rear heater` = **13.2 L** and `Gasoline, without rear heater` = **11.2 L**, both `likely`, **both on the
same 5 cars** (car `09ed4393…` is in both lists). The same pair repeats in the HiAce 2021/2024 and Regius Ace 2018 books.
A two-litre coolant error, no warning, on a car a fleet actually services. 1,843 such car+key pairs across the library.
**Fix:** make `(manual_id, kind, key, lower(applies_to))` unique on draft rows so a re-read updates instead of duplicating,
and make `maintenance_manual_spec_approve` refuse to write a car whose `(kind, key)` already has a *different* active
value from the same book — raise with both values so the check screen shows them side by side.
**Test that proves it:** read one book's two coolant rows for the same 5 cars, approve both, assert the second raises and
`catalog_spec_value` still holds one value for each car.

### CR-02 "with rear heater" / "cold-weather specification" are thrown away on purpose, so both figures land on every car — **Critical**
**Where:** `supabase/functions/_fleet-server/manual_placement.ts:802-818` (`FIGURE_WORDS`, `withoutFigureWords`), consumed at `:992`.
**Introduced by this change?** No — already there, with a comment that states the wrong premise.
**What's wrong:** the rule strips `with rear heater`, `without rear heater` and `cold-weather specification` before
placing, on the stated belief that they are "the two figures of one car". They are not: a car has a rear heater or it does
not. So the *with* row and the *without* row are each placed on **every** car that passes the fuel/gearbox word, and the
row is reported `resolved`, i.e. "sure".
**Why it matters:** this is the mechanism behind CR-01's 13.2 vs 11.2, and it is not rare — **209** sure draft rows with a
car-option word (`rear heater`, `rear wiper`, `cold climate`, `rear A/C`, `LSD`) are spread over 2+ cars, against 480
similar rows that correctly wait. The same idea is handled in opposite ways depending on spelling: `A/T cars,
cold-weather specification` → placed on 4 cars, sure; `Cold climate specification vehicle` → 31 rows waiting, no car.
**Fix:** delete `with/without rear heater` and `cold-weather specification` from `FIGURE_WORDS` so those words survive into
`place()`, and treat any leftover option word that no branch consumes as `ask: "remark"` (the same answer
`Cold climate specification vehicle` already gets), instead of `wholeScope(cars)`.
**Test that proves it:** `placeRow({key:"coolant_capacity_l"}, 5 cars, book)` with `"Gasoline, with rear heater"` must
return `resolved:false, ids:[]`; with `"Gasoline"` alone it must return all 5.

### CR-03 The reader's "I threw these away" count is never recorded — **High**
**Where:** `supabase/functions/_fleet-server/maintenance_manual_worker.ts:306` and `:356` (the return value `parsed.dropped` is never read; `finishPage` at `:352` and `:365` passes only a row count).
**Introduced by this change?** No — already there.
**What's wrong:** `parseSpecsPage` counts every value it drops for having no home in Roam (`specs_prompt.ts:211-301`) and
the worker discards that number. A page whose eight values all used a key Roam does not store is recorded as `done`,
`rows_found = 0`, `error = null` — identical to a blank page.
**Why it matters:** the reader can be perfect and the value still vanishes with no trace and no way to count it. 1,236 of
4,174 done pages produced nothing (30%) and nothing in the database distinguishes "index page" from "we threw the values
away". Any future audit of the reader is blind to this class of loss.
**Fix:** store the dropped count on the page job (new `rows_dropped` column) and show a page as "read, N values had no
home" instead of plain `done`.
**Test that proves it:** parse a page whose rows all use an unknown key, assert the page job ends with
`rows_found=0, rows_dropped=8` and the manual's health count shows it.

### CR-04 The manual's allowed alternative grades are shown to a person and then dropped — **High**
**Where:** kept by `maintenance_manual_specs_prompt.ts:122-126` (`also`), displayed by `apps/admin/.../specsFormat.ts:78,81` (`"0W-20 (also 5W-30)"`), never written by `20261203025843_mm_bulb_watts_approve.sql:254-279` (writes `r.value->>'value'` and `->>'note'` only). `catalog_spec_value` has no column for it.
**Introduced by this change?** No.
**What's wrong:** 1,237 draft rows carry an `also` list. Approving stores one grade and loses the rest, silently — the
person saw "also 5W-30" on the screen immediately before the click.
**Why it matters:** the manual's allowed grades are the thing a technician needs when 0W-20 is unavailable; the app shows
them, then throws them away, and there is no way to get them back except re-reading the book.
**Fix:** append the alternatives to `source_note` in the same approve branch (`"Also allowed: 5W-30"`), leaving `value` a
single grade.
**Test that proves it:** approve a row with `also`, assert `catalog_spec_value.source_note` contains each alternative.

### CR-05 A bulb's position is free text: 545 spellings for one lamp — **High**
**Where:** `maintenance_manual_specs_prompt.ts:193-205` (`keyOf` lets any 2+ character string through for bulbs), written to `vehicle_bulb.position` by `20261203025843_mm_bulb_watts_approve.sql:210-234`.
**Introduced by this change?** No.
**What's wrong:** every other kind has a closed key list; bulbs do not. Live: 4,275 bulb rows, **545 distinct keys**;
already approved, 240 `vehicle_bulb` rows on 22 cars under **48** different positions.
**Why it matters:** bulbs are one of the five things the owner asked for, and the result cannot be compared between two
cars or read by any screen that groups by lamp, because "Headlamp" and "Headlamp — Halogen headlamp equipped vehicles" are
different parts as far as the database is concerned. An auto-approve step would cement it.
**Fix:** add a `bulb_position` table (the ~20 real positions) and make `keyOf` map the reader's phrase onto one of them,
storing the printed phrase beside it; a phrase that maps to none waits instead of being approved.
**Test that proves it:** feed the 12 known spellings of "headlamp low beam" and assert they all resolve to one position id.

### CR-06 A value fails for every car when one car is refused — **Medium**
**Where:** `20261203025843_mm_bulb_watts_approve.sql:73-84` (the refusal `RAISE`s inside the `FOREACH` over cars, so the whole function rolls back), reported by `maintenance_manual_routes.ts:3642-3661` (only `failures[0]` is shown).
**Introduced by this change?** No.
**What's wrong:** a value ticked on 9 cars, one of which the book does not cover (or a newer edition already covers),
writes **zero** cars, and the screen shows one sentence about one car.
**Why it matters:** eight correct values stay unapproved and the person has no list of what was skipped per car; the only
cure is to reopen the row and untick by hand. It looks like "that one failed", not "all nine were lost".
**Fix:** skip and record the refused car inside the loop (return it as a `refused` row) and write the rest.
**Test that proves it:** approve a 3-car value where one car is outside the book; assert 2 rows are written and the third
is returned as refused with its reason.

### CR-07 A book can sit at "reading" forever with no page jobs — **High**
**Where:** `maintenance_manual_routes.ts:1588-1592` (queueing happens in a **second** browser call after the file lands), `20261127191501_mm_manual_document_fields.sql:196-201` (status set to `reading` regardless of how many pages were queued), `20261129131041_mm_claim_oldest_book_first.sql:33-35` (nothing is ever claimed unless the book is `reading` **and** a job exists).
**Introduced by this change?** No.
**What's wrong:** if the upload-complete call is lost (tab closed, network drop), the manual row exists with its page list
but no page jobs. Nothing ever creates them; the worker only reads jobs.
**Why it matters:** one live example: **Toyota Land Cruiser Prado 2018**, 472 pages, 10 pages listed, **0 page jobs**,
status `reading`, `progress_page 0`, uploaded 1 Dec 22:14 — 29 hours with nobody told. The book is silently dead and looks
busy. This is the exact failure mode "upload and walk away" cannot have.
**Fix:** create the page jobs in the same database call that marks the book uploaded (a function that takes the file check
as its guard), so there is no second call to lose; a book with no page jobs while `reading` becomes an error state.
**Test that proves it:** mark a manual uploaded without calling queue; assert either the jobs exist or the status is not
`reading`.

### CR-08 A stopped run leaves no record anywhere — **Medium**
**Where:** `maintenance_manual_worker.ts:369` (`requeueGiveBack` on a provider pause), `maintenance_manual_job_db.ts:236-242` (gives back the attempt and writes **no** error), `index.ts:82-92` (the reason `stopped` goes to a console log only).
**Introduced by this change?** No.
**What's wrong:** when a run stops for a provider pause, a budget cap or no storage, the page goes back to the queue with
its attempt given back and no error, and the run's reason exists only in a log line nobody reads. A paused provider is
indistinguishable from a healthy queue.
**Why it matters:** nothing records *why* the pipeline stopped. Observable: no page finished between 2 Dec 00:00 and 3 Dec
03:05 (a 27-hour window), and the 292 pages that later moved all carried one identical `next_attempt_at`, i.e. they were
re-queued in bulk. The data cannot say whether the worker was paused, broken, or idle — which is the finding.
**Fix:** write every run's outcome (started, pages read, stopped reason) to a `maintenance_manual_run` table and show the
last one on the Manuals tab.
**Test that proves it:** force `ProviderBlockedError`, assert a run row with `stopped='budget'` exists and the page job
still has no error.

### NC-01 What actually stopped the worker for 27 hours — **Needs checking**
What would confirm it: the edge-function logs for `maintenance-manual-worker` on 2 Dec (a `stopped:"budget"` line), or a
guard state (`api_killswitch:*`, `api_budget:*`) that was set at the time. I did not read either; the database keeps no
trace.

---

## 3. Checked and fine

- The two copies of the placement rule are identical today (86,413 bytes each after the mirror's header line) and a test
  enforces it. Not a finding.
- All 548 books with draft values have make, model, market and engine answers. The "we don't know the engine" class of
  refusal is not active.
- Every litred capacity value in draft is a plain number in litres — no comma decimals, no mixed units. The numeric cast
  in approve is safe today.
- Every `SPEC_KEYS` fluid/fuel/battery key exists in `spec_key`; `fuel_tank_capacity` is written to the catalogue column,
  so the foreign key can never block an approval.
- Page-claim gating is coherent right now: all 282 queued pages belong to books in `reading`, and the queue is draining
  (292 → 282 while I watched).
- The 22-key closed list for fluids, fuel and battery is the right constraint, and the reader is told about it.
- The worker never fails a page for a budget pause, and gives the attempt back. Correct.
- `retickDrafts` re-places every waiting value at approve time against the whole book's rows, so placement is not frozen
  from the moment of reading. Correct, and it is why the per-page read order is not a bug in itself.

---

## 4. On the other report (`docs/manuals-self-running-audit.md`)

### Where it is right
- **The pipeline is sound and should not be rebuilt.** Agreed, and I would say it more strongly: the page-job worker is the
  best part of this system.
- **The missing decide step is real.** 17,039 sure values are waiting behind a click; 207 of the 548 books with values
  could be finished by one click each. Nothing approves itself.
- **G4's numbers are exact.** I re-ran them: 472 Toyota cars, 321 with no engine type, 146 with no start month, 99 with
  no market. The "a rule quietly skips a car whose field is empty" diagnosis is right.
- **G9 is right.** 1,236 empty pages, confirmed.
- **G10's stuck book is real.** I found the same one book. It did not say what makes it stuck.
- **G2 and G6 are real** (no reader version on rows; books without 型式 codes), though see the ordering objection below.

### Where it is wrong
1. **"The fault is one idea: a person approves every value."** Wrong, and it is the one wrong idea that matters. A decide
   step built on today's data would approve **CR-02's 209 rows**: they are `likely`, they "land on cars by rule", and
   (b) below shows the report believes that means proved. The 13.2 vs 11.2 HiAce coolant pair would go live on the same
   five cars, by machine, with no person to notice. The decide step is necessary and it is **not** the first thing to fix.
2. **G1's gate (b) "lands on cars by rule, not by guess" describes something that does not exist.** `resolved` is set
   after leftover words are discarded (`manual_placement.ts:1229-1231`), so "by rule" and "by guess" are the same flag.
   G1 cannot be implemented as written without first changing the rule.
3. **G5's count is the wrong half of the problem.** It lists "about 1,000 values [that] have no car because the book
   splits them by option — cold-climate ~180, rear wiper 56, rear A/C 46, LSD 45". Those are the rows that *failed* to
   place. It misses the rows that were **forced** onto cars: `with/without rear heater` and `cold-weather specification`
   are stripped on purpose (CR-02), so 209 of the sure rows are the same kind of option split, silently placed. Its fix
   ("store them as a variant on every car the book covers") inherits that: 13.2 and 11.2 would both be attached to all
   five cars unless the single-slot `catalog_spec_value` also changes.
4. **The "second book agrees" gate covers very little.** I measured 7,210 car+figure pairs printed in 2+ books: 2,442
   agree, 1,179 differ. Against 17,039 waiting values, agreement cannot be the main gate — the range test would do the
   real work, and a range test ("oil is 2–9 L") cannot tell a right number on the wrong car. (Its own table says 3,413
   agree / 1,037 differ; close to mine, direction correct.)
5. **G7 checks the digits, not the car.** Two readers reading the same page will happily agree on "13.2" and both be
   wrong about which cars it is for. The dangerous error class in this data is not a misread digit; it is a correct digit
   on the wrong car.
6. **Minor:** its table says 18,252 waiting, but sure (17,045) + no car (1,171) = 18,216. 36 rows unaccounted for; worth
   explaining rather than rounding.

### Where it is overstated / mis-ordered
- **G2 (stamp the reader version, re-read old pages) is not step 1.** It improves future books and repairs old ones; it
  does not unblock a single value, and a re-read of 4,000 pages with the same placement rule would reproduce CR-01,
  CR-02 and CR-05 exactly.
- **G3 (one end-to-end test) would not catch CR-01 or CR-02** unless it explicitly asserts "no two rows claim the same
  car and key" and "an option word either narrows or waits". A test only catches what it asserts.

### What it missed completely
- **CR-01**: a single book disagreeing with itself — 1,843 car+key pairs, larger than its cross-book 1,037.
- **CR-03**: the reader's dropped count is discarded, so a lost value is unmeasurable.
- **CR-04**: alternative grades (`also`) are shown on the screen and dropped at approve — 1,237 rows.
- **CR-05**: 545 bulb spellings; bulbs are the one kind with no key discipline.
- **CR-06**: one refused car loses the value for every car.
- **CR-07's cause**: it lists the stuck book under "health screen" and proposes the worker restart it. The cause is that
  queueing is a second browser call; a restart fixes today's one book, not the next one.
- **CR-08**: no run record, so "it stopped" is not observable at all.

---

## 5. If I were starting fresh

I would keep the pipeline and change how a decision is represented. Concretely:

1. **The value is the unit, not the page.** One row per (book, kind, key, condition). A second page printing the same
   figure updates that row; a different figure for the same key is a stored conflict, not a second row. This is the single
   change that removes 1,843 silent coin flips and makes re-reading harmless.
2. **Placement returns a proof, not a boolean.** Three answers: *proved* (every word of the remark accounted for),
   *narrows but unprovable* (a condition word is left: keep it as the value's condition, tick no car), *not this car*.
   Words are never discarded to reach a tick.
3. **Close the vocabulary at the reader.** Hand the reader the book's own cars — engine codes, gearboxes, drives, bodies,
   trims, 型式 codes — and ask it to pick `applies_to` from that list or say "none". That turns interpretation into
   matching and shrinks the residue on both sides.
4. **Close the bulb vocabulary** the same way fluids are closed (CR-05).
5. **Decide = proved + corroborated.** Auto-approve only when the placement is *proved* and either a second book agrees
   or the figure is in range; stamp `auto` on those rows so they can be found and undone. Everything else stays on the
   screen, with its reason.

Then the human's job is what the owner described: only the things that truly cannot be decided.

---

## 6. Smallest set of changes to "upload and walk away", in order

Each step is shippable alone and each closes one finding.

1. **Stop putting option figures on every car (CR-02).** One file, one word list, plus the residual-word rule. Nothing
   downstream can be trusted until a "sure" row is actually sure. Test: the HiAce pair must wait.
2. **Make a car+key conflict impossible (CR-01).** Unique key on draft rows + the approve refusal. Test: the second of the
   pair raises and shows both numbers.
3. **Close the two leaks that lose values a reader did find (CR-03, CR-04).** Store `rows_dropped` per page; write the
   `also` grades into `source_note`.
4. **Make the upload handoff atomic, and turn "no page jobs" into an error (CR-07).** After this, a lost upload is visible
   instead of silent.
5. **Add the decide step (auto-approve proved + corroborated, stamped `auto`).** This is the one the other report is
   right about — and it is step 5, because steps 1–2 are what make it safe. After this the 207 one-click books finish
   themselves.
6. **Record every run (CR-08) and show a health card** (stuck books, empty-page rate, auto vs hand, last stop reason).
7. **Bulb positions (CR-05), then the end-to-end test (G3) asserting 1, 2 and 5.** The test is worth writing once the
   rules it guards are right.

Not in this list on purpose: the reader-version stamp and the automatic re-read (the other report's step 1). Do it after
step 6, when a re-read is safe and observable.

---

## 7. Outside focus

Nothing found outside the four focus apps: the placement package is imported only by `apps/admin`, and the edge functions
under `supabase/functions` are shared code used by Dominion.

---

## Queries I ran (SELECT only, project `csfllzzastacofsvcdsc`)

Counts quoted above come from these; no full SQL is pasted.

1. Manuals by doc type and status → 559 owner's manuals, 1 schedule, 3 navigation; 290 reading.
2. Page jobs by status → 4,169 done / 292 queued / 2 reading, 0 failed. (4,174 done when re-run minutes later.)
3. Spec rows by status and confidence → 311 active, 17,039 likely drafts, 1,207 uncertain drafts.
4. Draft rows by kind with no car → fluid 1,067 of 8,998; tyre 60 of 3,500; fuel 43 of 1,529.
5. Cars ticked per draft row → 0 cars: 1,171; 1 car: 6,767; 2: 5,303; 3: 2,297; up to 9.
6. Same book, same car, same key, two different values → **1,843**.
7. Top clashing books/keys by car → Pixis Van coolant 20 cars, Coaster transmission fluid 14.
8. One manual's coolant rows in full → 5.6 and 5.8 for `A/T, with rear heater` on the identical 4 cars.
9. Draft rows whose remark carries a car option, sure, on 2+ cars → **209** (rear-heater subset 163).
10. Same filter, unsure → 480.
11. `rear wiper` rows → 120 total, 46 written to 2+ cars as sure.
12. `cold-weather` vs `cold climate` → former placed (4 cars, sure), latter waiting (31 + 31 + 18 + 18 + 16 + 16 rows).
13. HiAce / Regius Ace with/without rear heater coolant → 13.2 vs 11.2 on the same car ids, four books.
14. Pages done with `rows_found = 0` → 1,236 of 4,174.
15. Draft rows per book → 548 books; 207 need no person; 341 have at least one waiting value.
16. Untouched questions by user text → top notes: "figure printed again under another heading" 91, "cold climate" 31+31,
    "rear wiper" 31, "clutch fluid" 30, "FR" 28, "LSD" 22.
17. Distinct keys per kind → bulb **545**, fluid 13, tyre 3, fuel 2, battery 2.
18. `vehicle_bulb` → 240 rows, 22 cars, 48 positions.
19. Draft rows carrying `also` → **1,237**; `with_filter` 0.
20. Draft values for the three catalogue columns → all plain numbers, no comma decimals, all unit `L`.
21. `spec_key` membership of the 22 `SPEC_KEYS` → 21 present, `fuel_tank_capacity` handled as a column.
22. Books with drafts: make/model/market/engine all answered → 548 of 548.
23. Overlapping book pairs on the same make+model → **3,060**.
24. Car+figure pairs printed in 2+ books → 7,210 pairs: 2,442 agree, 1,179 differ.
25. Queued page jobs → 292, all with one shared `next_attempt_at`; created 30 Nov – 1 Dec, `attempts = 0`; 292 → 282 while
    watching.
26. Queued pages whose book is not `reading` → 0 (gating is coherent).
27. Books at `reading` with no page jobs → **1** (Prado 2018), 0 page jobs, 10 pages listed, 29 hours.
28. Pages finished per hour over 30 h → 162, 107, 30, then nothing for 27 h, then 94.
29. Toyota `vehicle_catalog` → 472 cars, 321 no engine type, 146 no start month, 99 no market.
30. Books with no model codes (reading/waiting) → 44.
