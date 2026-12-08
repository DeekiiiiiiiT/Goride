# Second opinion — how Roam matches maker's manuals to car versions

Read-only review, 6 Dec 2026. Live figures measured on `csfllzzastacofsvcdsc` (SELECT only). No code, migration or data was changed.

---

## 1. Short answer

- The design is **sound in shape** — the book names its cars in words, the catalogue has fields, and placement narrows by those fields. It is **wrong in one decisive place**.
- **611 of the 992 "no car" figures (62%) are not unclear at all.** One book prints several figures for one part, Roam puts them all on the same cars, then a "one value per car" rule blanks *every* one of them. The book was read correctly; Roam deletes its own work.
- **The single biggest fix: never empty a figure's cars.** Give each printed option its own name (wide body / standard body / GR SPORT) and keep the cars it already proved.
- **Second fix, nearly as big: when the words cannot place a figure, fall back to the book's own cars** instead of waiting (~220 more clear).
- No schema change is needed to ship either. `vehicle_catalog.width_mm` already exists (it is simply empty), and option rows already have a free-text `condition_code`.

---

## Q1. How matching works today, step by step

### Step 1 — A book becomes a make + model + year range

Upload writes the book row at [maintenance_manual_routes.ts:1609-1647](supabase/functions/_fleet-server/maintenance_manual_routes.ts#L1609): `make`, `model`, `market`, `year_from/year_to`, `month_from/month_to`, `engine_codes`, `powertrain`, `model_codes`, `page_engine_cc`, `platform_id`, `extra_platform_ids`, and `models` (badge twins).

Then [proveCarsFromBook](supabase/functions/_fleet-server/maintenance_manual_cars.ts#L461) writes the **catalogue**, not the figures: it proves each car's `market` (`mm_prove_car_markets`), its `engine_type`, and inserts catalogue rows for builds the book names and the catalogue lacks ([maintenance_manual_cars.ts:401-434](supabase/functions/_fleet-server/maintenance_manual_cars.ts#L401), capped at 40 per pass, [:518](supabase/functions/_fleet-server/maintenance_manual_cars.ts#L518)). **This is the only place a new "version" is created.**

### Step 2 — The book's versions are loaded

[loadVersions](supabase/functions/_fleet-server/maintenance_manual_job_db.ts#L477) reads `public.vehicle_catalog` by make + model, keeping `status='active'` and `merged_into_id IS NULL` ([job_db.ts:517-521](supabase/functions/_fleet-server/maintenance_manual_job_db.ts#L517)). A **version is a `vehicle_catalog` row** — there is no separate version table. The list is then cut to the book's years by [versionsInYears](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L815): a version counts when it **starts inside** the book's years ([:837-842](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L837)); if the cut keeps nothing, **every version is returned** ([:843](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L843)).

The worker caches this list per book ([maintenance_manual_worker.ts:746-757](supabase/functions/_fleet-server/maintenance_manual_worker.ts#L746)) and passes it to the placement at [maintenance_manual_worker.ts:758-779](supabase/functions/_fleet-server/maintenance_manual_worker.ts#L758).

### Step 3 — Each page's figures are read

The reader prompt ([maintenance_manual_specs_prompt.ts:492-606](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L492)) asks for `{kind, key, value, applies_to, confidence}` per figure plus an optional 型式 table. **It is never asked which cars or which catalogue version a figure belongs to** — only the page's own remark as free text (`applies_to`, [:564-571](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L564)).

### Step 4 — Words → cars

[buildSpecDraftRows](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L641) calls [placeRow](supabase/functions/_fleet-server/manual_placement.ts#L1977), which calls [tickVersions](supabase/functions/_fleet-server/manual_placement.ts#L1371):

1. **The book gate** — [gateCovers](supabase/functions/_fleet-server/manual_placement.ts#L253) keeps only cars whose engine code, market, powertrain and 型式 code match the book. **It has no date test.**
2. **The remark** — [place()](supabase/functions/_fleet-server/manual_placement.ts#L1430) walks a ~350-line decision tree: engine codes, "except X", differential front/rear, market words, fuel, body, gearbox, 4WD/2WD/FR, turbo, part words, then a literal trim match ([:1301-1305](supabase/functions/_fleet-server/manual_placement.ts#L1301)). Nothing left → **every car** ([:1781](supabase/functions/_fleet-server/manual_placement.ts#L1781)).
3. **The condition layer** — [placeCondition / conditionForCar](supabase/functions/_fleet-server/spec_condition.ts#L760) maps option words (rear heater, LSD, cold climate, "wide body") into a fixed list of 15 codes ([spec_condition.ts:88-104](supabase/functions/_fleet-server/spec_condition.ts#L88)); any leftover word no rule reads becomes the single code **`printed_option`** ([spec_condition.ts:96](supabase/functions/_fleet-server/spec_condition.ts#L96)).
4. **The engine proof** — [engineProven](supabase/functions/_fleet-server/manual_placement.ts#L1407) empties the answer if the picked cars do not share one engine and the book has not answered its engine.

Result stored: `version_ids`, `confidence` (`likely` only when the tick is "resolved"), `draft_note` ([specs_prompt.ts:689-691](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L689)).

### Step 5 — One book, one value per car

[resolveDraftClashes](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L735) runs per page ([:696](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L696)) and again over the whole book by [planDraftTicks / retickDrafts](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L135) before every approve. When two rows claim one car + key + condition with different values, it writes "…so no car is ticked for either value. Choose the right one." ([:794](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L794)) and **removes the car from both** ([:801-804](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L801)).

### Step 6 — Going live

[mm_decide_classify](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1229) gates each row: `confidence='likely'` ([:1293](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1293)), at least one car ([:1294](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1294)), **a note free of the words "no car is ticked / choose the cars / left out / cannot tell / hard to read / waiting"** ([:1295](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1295)), every ticked car covered by the book ([:1297-1300](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1297)), and then **one of**: another book agrees, the catalogue already holds it, or a second/third AI read agrees ([:1729-1744](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1729)). Only then does `maintenance_manual_spec_approve` write it ([…stepc_placement.sql:1754-1775](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1754)). "Does the book cover this car" is a **second, different** definition in SQL: [mm_manual_covers_car](supabase/migrations/20261203234339_mm_step4d_speed.sql#L183) — and it *does* test dates ([:221-226](supabase/migrations/20261203234339_mm_step4d_speed.sql#L221)) and engines ([:227-231](supabase/migrations/20261203234339_mm_step4d_speed.sql#L227)).

### Step 7 — A car added later

A trigger queues it in `maintenance_manual_car_match`; the every-minute worker runs [matchCarToBooks](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L385), which finds the books via `mm_books_for_car`, writes already-approved values onto the new car in one database step (`maintenance_manual_car_match_extend`), and re-places the book's waiting values ([retickDrafts](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L188)).

**Where the cars come from, in one line:** the book's year range picks a set of `vehicle_catalog` rows, a ~350-line word matcher picks a subset, a 15-code condition list labels the option, and a "one value per car" rule then deletes whatever still collides.

---

## Q2. Why the 992 figures have no car

Live: **2,817** rows `status='draft'`; **992** with `version_ids` empty; **16,394** already approved by the rule and **311** by a person — so the automatic path does work, and these 992 are refusals, not a stalled queue. All 992 sit in books still at `waiting_check`.

Grouped by the mechanism that actually emptied them (from `draft_note`, which records the reason):

| # | Cause | Figures |
|---|---|---|
| 1 | A second figure for the same car and part annihilates both | 611 |
| 2 | A narrowing word ("4WD", manual, turbo, petrol) matches no car in the book's scope | 122 |
| 3 | The book covers none of the catalogue's cars at all | 101 |
| 4 | An unreadable remark is treated as a car split | 95 |
| 5 | A load or tyre-size token is read as an engine code | 29 |
| 6 | A real engine code that no car records | 12 |
| 7 | An empty word in the sentence (bug) | 6 |
| 8 | The page was hard to read | 5 |
| 9 | Mixed (gearbox recorded both, row under another heading, …) | 11 |

### Cause 1 — the book's own second figure kills the first (611, the big one)

Test: **proved, and it is the whole HiAce example from the brief.** Book `078e767d` ("Toyota HiAce 2022 owner's manual", p488) read the rear-diff table correctly:

| applies_to | value | cars |
|---|---|---|
| 4WD, wide body | 3.4 L | 0 |
| 4WD, standard body | 3.3 L | 0 |
| FR, wide body | 3.12 L | 0 |
| FR, standard body | 3.05 L | 0 |

Each row's note is `This book prints 3.4 L for this car and key as well, so no car is ticked for either value` (and the mirror), i.e. the four rows found each other. The reason they find each other: "wide body" and "standard body" are not catalogue fields, so both become the **same** condition code `printed_option` ([spec_condition.ts:96](supabase/functions/_fleet-server/spec_condition.ts#L96)); 4WD wide and 4WD standard then claim the same car + key + condition, and the clash rule empties both. The drive split alone was correct — a *different* book of the same manual (`06e7c1b2`) printed the same table without the body words and those values are **live on 2 and 1 cars**.

Second example, same shape, no body words at all: `Aqua` washer tank, "With rear wiper (GR SPORT)" 2.3 L and "(except GR SPORT)" 4.8 L both map to `rear_wiper`, so they collide.

Scope: **216 book+key groups across 157 books**. In those groups only 59 rows kept a car — the rule is all-or-nothing.

### Cause 2 — the narrowing word finds nothing (122)

Test: **mixed — the word is understood, the scope is wrong.**

- "…have no **4WD** version" — 36 rows, **all of them Fit**. The catalogue does hold Honda Fit 4WD cars in those years, so the word is fine and the book's own car list is not.
- "…have no **MANUAL GEARBOX** version" — 31; "…no **turbo** version" — 25; "…no **gasoline** version" — 19. Some of these are honest (a 2022 automatic-only book), but `turbo` is systematically wrong for diesel books: [provedNotTurbo](supabase/functions/_fleet-server/spec_condition.ts#L581) treats `engine_type = "Diesel"` as proof the car is **not** turbo, so a turbo-diesel figure is turned away from every car in the book.

### Cause 3 — the book covers none of the cars (101)

Test: **partly proved, partly unexplained.**

- `c724adce` (Honda Fit 2010-2013, engine `LDA`) — 32 rows. The book's own `powertrain` fact is **`ice`**, while **all** its `LDA` cars are `hev` in the catalogue (LDA is the Fit Hybrid engine). [gateCovers](supabase/functions/_fleet-server/manual_placement.ts#L269) refuses every car on `wrong-powertrain`, and the book's own engine code contradicts its own powertrain fact.
- `927218b8` (Honda Fit 2007-2013, `L13A`) — 50 rows. Here the book's gate fields (L13A / JP / ice) **do** match 3 catalogue cars inside its years, and I could not reproduce the refusal from data alone. This one needs a code-level repro; the recommended fix below clears it without needing to know which sub-gate misfired.

### Cause 4 — a remark that is not a car split (95)

Test: **proved.** `washer_front_capacity_l` with remark `"Front"` (13) and `washer_rear_capacity_l` with `"Rear"` (13) — two washer tanks, a position of the part, not a car. The position word is dropped only for `kind='tyre'` ([withoutTyrePositionWord](supabase/functions/_fleet-server/spec_condition.ts#L373)), so for a fluid it reaches the placement as an unreadable car split and waits ([:1775](supabase/functions/_fleet-server/manual_placement.ts#L1775)). Same family: `"Without steering heater"` (6), `"Standard vehicle, without heater"` (4), `"Except RC grade"` (4), `"※1"` (1) — all remarks that name **no car at all**.

### Cause 5 — a load or size token read as an engine code (29)

Test: **proved.** [printedEngineCodes](supabase/functions/_fleet-server/manual_placement.ts#L514) accepts any ≥4-character token with a letter and a digit, so `100KG` (14 rows, from "100 kg or more load") and `55R16.83V`, `60R15.84H` (12 rows, from a tyre size) become "the engine this figure is for", and no car has that engine. The stricter family-code test already exists one function away at [engineCodesInLabel](supabase/functions/_fleet-server/manual_placement.ts#L535).

### Cause 6 and 7 — real engine code, no car (12); empty word (6)

`1NZ-FE` (5), `2SZ-FE` (4), `2NZ-FE` (3) are genuine codes the book prints and the catalogue does not record for those cars. The 6 "empty word" rows print `…have no  version`, i.e. the sentence was built with an empty string — a small template bug.

### What the causes are *not*

- **Not a reading problem.** Only 5 of 992 say "hard to read". The figures themselves are fine.
- **Not a stalled queue.** The auto-approve switch **is on** (`kv_store_37f42386` → `{auto_approve: true}`) and 16,394 values went live by rule.
- **Not only the 992.** Of the 1,825 waiting rows that *do* have cars, **1,422 have never had a second read**. Under [mm_decide_classify](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1729) a figure with no agreeing book, no catalogue value and no second read cannot approve — so the "walk away" promise is also blocked on 1,422 values that are already placed correctly.

---

## Q3. One fix per cause

### Fix 1 (the big one) — stop emptying; name the option

**Change:** in [resolveDraftClashes](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L735), never remove a car from a row that is the only claim on it, and never empty both rows. Give the option a name taken from the printed words (`printed_option:wide_body`, `printed_option:gr_sport`) instead of one shared `printed_option` code, so two different printed options are two different conditions and can both live as option rows. When two rows still collide with no distinguishing word, keep the cars on the **first** row, set the second aside with `set_aside_kind` (do not delete the first row's cars).

**Clears:** 611. **New catalogue data:** no — `catalog_spec_value_option.condition_code` is free text; the fixed 15-code list ([spec_condition.ts:88](supabase/functions/_fleet-server/spec_condition.ts#L88)) needs to allow the book's own option name. Filling `vehicle_catalog.width_mm` would make the body split exact, but the fix works without it. **Effort:** M.

### Fix 2 — when a word finds no car, fall back instead of waiting

**Change:** where [place()](supabase/functions/_fleet-server/manual_placement.ts#L1430) returns `missing` / no cars for a narrowing word, place the figure on the book's own gated scope and record the word as an option, instead of `{ids: [], resolved: false}`. Also stop treating `engine_type = "Diesel"` as proof of "not turbo" ([spec_condition.ts:581](supabase/functions/_fleet-server/spec_condition.ts#L581)).

**Clears:** 122. **New catalogue data:** no, but it is honest only if the drift is also fixed — the catalogue records drive as only `2WD`/`4WD`/`FR` and gearbox as `AT`/`AT / MT`, and several 4WD/MT splits cannot be separated without better drive and gearbox coverage. **Effort:** M.

### Fix 3 — a book that matches no car goes on its own cars, marked unsure

**Change:** when `gateCovers` refuses *every* car, first trust the cars if they all agree (LDA cars all `hev` ⇒ the book is `hev`), then fall back to the book's whole make/model scope with `confidence='uncertain'` and a note saying the book's facts and the catalogue disagree. Never end at "covers none".

**Clears:** 101. **New catalogue data:** no. **Effort:** S.

### Fix 4 — a remark that names no car is "every car"

**Change:** in [tickNote](supabase/functions/_fleet-server/manual_placement.ts#L2131) / [place()](supabase/functions/_fleet-server/manual_placement.ts#L1775): if what is left of a remark is only position words ("Rear", "Front"), unit/figure words, a footnote marker, or a bare "without X" that names no alternative cars, place it on **every car in the book's scope** as the base value. A "Front"/"Rear" on a `washer_front_*`/`washer_rear_*` key is the part's position and should be dropped like a tyre's ([spec_condition.ts:373](supabase/functions/_fleet-server/spec_condition.ts#L373)).

**Clears:** 95. **New catalogue data:** no. **Effort:** S.

### Fix 5 — a load or size is never an engine code

**Change:** replace the loose code test in [printedEngineCodes](supabase/functions/_fleet-server/manual_placement.ts#L514) with the family test already in [engineCodesInLabel](supabase/functions/_fleet-server/manual_placement.ts#L535) (letters before the hyphen with a digit, only letters after; reject a trailing unit such as `kg`, `v`, `h`, `pr`).

**Clears:** 29. **New catalogue data:** no. **Effort:** S.

### Fix 6 — a printed engine code with no car: fall back

**Change:** no separate fix — Fix 3's fallback covers it (a figure whose engine is not recorded still belongs to the book's cars).

**Clears:** 12. **Effort:** S (already counted).

### Fix 7 — the empty word

**Change:** in the "no X version" sentence, fall back to the printed remark when the narrowed word is empty ([manual_placement.ts:2136](supabase/functions/_fleet-server/manual_placement.ts#L2136), [spec_condition.ts:751](supabase/functions/_fleet-server/spec_condition.ts#L751)).

**Clears:** 6. **Effort:** S.

### Fix 8 — the second-read backlog (not one of the 992, but the bigger number)

**Change:** [mm_decide_classify](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1729) refuses to approve a lone figure until another source agrees. For a value the book prints plainly, one reader's clean read plus the owner's rule 1 should be enough; make the second read a *background* confirmation that can never hold a value back, and let it run for every waiting row, not the subset that gets budget.

**Clears:** up to 1,422 waiting values that already have cars. **New catalogue data:** no. **Effort:** M.

**Total after fixes 1–7: ~976 of the 992** (all but the 5 unreadable pages and part of the mixed 11).

---

## Q4. Is the design sound?

**The shape is right; the execution is the wrong shape.**

Right: the maker's book is the truth, the catalogue is master data, a book's own words name the cars, and every value should be written once per car. That is a sane model and the pieces exist (book gate, condition list, option rows, newer-edition rule).

Wrong, in order of how much damage it does:

1. **The judge is harsher than the reader.** Placement guesses which cars from free text, then a second rule ("one value per car and key") is allowed to *delete* the guess when it cannot decide. A guess that is checked should be kept as an option, never erased. This single rule causes 62% of the backlog.
2. **One flat `printed_option` bucket for every unnamed option.** The book's most important splits (body width, grade, equipment) are exactly the ones the catalogue cannot hold, so they all land in one code and annihilate each other. The catalogue already has `width_mm`, `seating_capacity` and free-text trim fields — empty or unused.
3. **The word matcher is a 2,233-line, ~120-branch hand-written parser** with 23 note templates ([manual_placement.ts](supabase/functions/_fleet-server/manual_placement.ts#L1430)) and a Japanese-stripping `flatWords` ([:63](supabase/functions/_fleet-server/manual_placement.ts#L63)) that silently turns an untranslated remark into "every car". It is unmaintainable and its failure mode is a wrong answer, not a safe one.
4. **Two definitions of "the book covers this car"** — [gateCovers](supabase/functions/_fleet-server/manual_placement.ts#L253) (no dates) in TypeScript and [mm_manual_covers_car](supabase/migrations/20261203234339_mm_step4d_speed.sql#L183) (dates, engine, market) in SQL. Placement can tick a car the approve then refuses.

**What I would build instead, in a few sentences.** Keep the reader, but change what it returns: for each figure, the printed remark **plus a typed condition chosen from a closed list of axes the catalogue actually has** (drive, gearbox, fuel, engine code, engine size, years, and — new — body width, seats, grade), and let it say "no axis" when the page splits on something else. Then placement is arithmetic on columns, not text parsing: narrow by the axes present, and if a figure is one of several for the same car and part, **store it as a named option** ("wide body") rather than deciding which one is right. Finally, delete the "one value per car" veto from the read path entirely — the database's uniqueness on (car, key, condition) already enforces the invariant without destroying work. That turns this from a text-matching problem into a data-completeness problem, which is what it actually is: as long as the catalogue records only model/drivetrain/engine, no word matcher can place a body-width figure.

---

## Q5. Things that look wrong or risky that nobody asked about

1. **A body-width split can put one figure on both bodies.** 54 rows carry a body word; 10 are live. Today the live ones are differential *grades*, and both bodies happen to print the same oil — so nothing wrong is live from that wording. The four rows where the body **changes the figure** (3.4 / 3.3 / 3.12 / 3.05 L) are exactly the four with no car. The risk is one step away: the sibling book (`06e7c1b2`) has `Rear, 4WD 3.4 L` **live on 2 cars** — the wide-body figure standing for every 4WD car, because that edition prints no standard-body value. A standard-body 4WD car of those years therefore holds 3.4 L where the other edition of the same manual says 3.3 L. **Needs checking** (confirm which body those 2 cars are).
2. **`2WD` counts as rear-drive.** [isRearDrive](supabase/functions/_fleet-server/manual_placement.ts#L661) ends with `|| flatWords(car.drivetrain) === "2wd"` (deliberate, per [:1530-1531](supabase/functions/_fleet-server/manual_placement.ts#L1530)), so a `Rear differential, FR` figure can land on a front-wheel-drive car the catalogue calls `2WD`. Live risk on every Toyota 2WD hatch.
3. **An untranslated Japanese remark becomes "every car".** [flatWords](supabase/functions/_fleet-server/manual_placement.ts#L63) keeps only `[a-z0-9]`; a remark the translator misses flattens to `""` and [place()](supabase/functions/_fleet-server/manual_placement.ts#L1432) returns **the whole scope resolved true**. I could not measure how many live rows came from this without reading every remark — **needs checking** (grep `version_ids` count = full book scope for rows with Japanese `applies_to`).
4. **The year cut fails open.** If no version starts inside the book's years, [versionsInYears](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L843) returns **all** versions; 2 books have no `year_from` at all. A book for a model the catalogue dates oddly is placed on every version of that model.
5. **Placement never checks dates**, the approve does ([mm_manual_covers_car:221-226](supabase/migrations/20261203234339_mm_step4d_speed.sql#L221)). So a figure can be pre-ticked on a car outside the book's years and then sit forever as "does not cover".
6. **Duplicated editions make duplicate figures.** 582 books across only 52 make/model pairs (15 Aqua books, 36 coolant rows for 4 distinct values). Cross-book clash and newer-edition are the only guards; a person approving the older edition writes a value the newer one contradicts.
7. **A row can be `likely` with no cars** in one path ([manual_placement.ts:1565](supabase/functions/_fleet-server/manual_placement.ts#L1565) returns `resolved: true, ids: []` for "this page is another market's"). Not matched in live data, but the invariant "resolved ⇒ at least one car" does not hold.
8. **`mm_books_for_car` ignores badge twins** (exact make/model join, [20261129094410:88](supabase/migrations/20261129094410_mm_car_matches_books.sql#L88)) while `mm_manual_covers_car` honours them. A car added under a twin badge will not be matched to the book until something re-ticks the book.

---

## Summary table

| Cause | Figures | One fix | Needs new catalogue data? | Effort |
|---|---|---|---|---|
| A second figure for one car+part blanks both | 611 | Keep the cars; name each printed option instead of one `printed_option` | No (`width_mm` exists but is empty; filling it makes it exact) | M |
| A narrowing word matches no car | 122 | Fall back to the book's cars, record the word as an option; stop "Diesel ⇒ not turbo" | No (better drive/gearbox coverage would help) | M |
| The book covers none of the cars | 101 | Trust the cars when they agree, else place on the whole scope marked unsure | No | S |
| A remark that names no car is read as a car split | 95 | Position/unit/footnote-only remarks → every car in scope; drop washer front/rear like a tyre's | No | S |
| A load/size token read as an engine code | 29 | Use the strict family-code test | No | S |
| A real engine code no car records | 12 | Same fallback as "covers none" | No | S |
| Empty word in the sentence (bug) | 6 | Fall back to the printed remark | No | S |
| Page hard to read | 5 | None — a reading problem | No | — |
| Mixed | 11 | Case by case | No | — |
| *(not in the 992)* lone figures with no second read | 1,422 | Second read confirms, never blocks | No | M |

---

## Checked and fine

- **Book → model works, exactly as the brief says.** 582 books, all with make/model/market/year; `mm_manual_covers_car` and `mm_books_for_car` are consistent, and 16,394 values were placed and approved by the rule — the pipeline is not broken end to end.
- **The reader's contract is right for the owner's rule 1.** No catalogue data reaches the model; it only reports the page. The four HiAce figures were read correctly, and the placement's *drive* decision for them was correct — only the body word was lost.
- **`version_ids` writes are properly guarded** — every writer (approve, extend, reject, undo, untick, remove) is a single database step, and the retry path never leaves a row half-written ([maintenance_manual_car_match.ts:294-322](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L294)).
- **The condition mapping is consistent between TypeScript and SQL** (same 15 codes, same word rules, same negation handling) — the two mirrors genuinely match.
- **One value per car+key is enforced at the right layer** (`catalog_spec_value` / `catalog_spec_value_option`), so the clash rule is redundant *and* harmful — good news for Fix 1.
- **The queue and merge handling** (`maintenance_manual_car_match`, `merged_into_id`, `repointMergedValueLinks`) is careful and idempotent — no orphaned work when a car is merged.
- **The option model already exists** (`catalog_spec_value_option.condition_code`, free text) — Fix 1 is a change of key, not a migration.

---

## The read-only SQL that was run

All queries ran through `npx supabase db query --linked --read-only -f <file>`, one at a time. `--read-only` rejects `SET`, so each query opens with `select set_config('statement_timeout','10s',false)` — the same 10s session timeout without a `SET` statement. No function that writes was called; `mm_decide_classify` was attempted once for one row and the CLI's role has **no EXECUTE grant** on it (`permission denied for function mm_decide_classify`), so no classify call was made.

| Query | What it showed |
|---|---|
| `status, count(*) from maintenance_manual_spec_row group by 1` | 2,817 draft / 16,705 active / 42 rejected — matches the brief |
| `kind, count(*), count(*) filter (empty version_ids) … group by kind` | 992 with no car: fluid 774, bulb 113, tyre 58, battery 16, fuel 31 |
| top 25 `draft_note` prefixes for no-car rows | the note vocabulary: "covers none", "prints X as well", "no X version", "The page says …" |
| `case … end` bucketing of those notes | clashes 577, word-no-car 169, covers-none 101, unreadable remark 95, other 45, hard-to-read 5 |
| clash groups by book+key with values | Coaster coolant 15 distinct values 17.9–23.6 L; Pixis Van 5.2–5.9 L; Hiace 3.1/3.25/3.35/3.55 — **not** the same figure twice |
| count of distinct book+key groups with a clash | 216 groups / 157 books; only 59 rows in those groups still have a car |
| extract the word from "have no X version" | 4WD 36, manual 31, turbo 25, gasoline 19, 100KG 14, speed-gearbox 11, real engine codes 12, tyre sizes 12, empty 6 |
| which rows say "no 4WD version" | all Fit — the catalogue does hold Fit 4WD cars in those years |
| which books "cover none" | Fit 2007-2013 (50), Fit 2010-2013 LDA (32), Corolla Axio (8), Dyna (3), Hiace/Regiusace (8) |
| the two Fit books' gate fields | 927218b8: L13A / JP / ice / no 型式 codes; c724adce: LDA / JP / **ice** |
| Honda Fit catalogue rows | 21 active; `LDA` cars are `hev`, `L13A`/`L13B` are `ice`; all markets JP |
| book vs car platform families for Fit | families line up (53c87f47 = 5 cars) — the version list is not empty for 927218b8 |
| Aqua washer/coolant rows by book | 15 books, 36 coolant rows for 4 distinct values — duplicate editions |
| the 4 HiAce diff rows + their notes | "prints 3.4 L … as well" on both, all four at 0 cars; the sibling book's identical figures are live |
| `where applies_to ~* 'wide body\|standard body'` | 54 rows, 10 live, 11 with cars — the live ones are grades (same oil for both bodies); the capacity rows that differ by body are all unplaced |
| drafts-with-cars split by note and confidence | 1,825 with cars; 84 blocked by their note; 1,741 clean |
| `second_read` / `third_read` coverage | 403 with a second read, 384 with a third — **1,422 never read a second time** |
| `approved_by_rule` by status | 16,394 active were approved by the rule; 311 by a person — the automatic path works |
| `value from kv_store_37f42386 where key='maintenance_manual:settings'` | `{auto_approve: true, manual_reader: deepseek}` — the switch is **on** |
| book status distribution | 435 `waiting_check`, 147 `checked`; all 992 no-car rows are in `waiting_check` books |
| books with no year / no engine codes | 2 without `year_from` (year cut fails open), 7 with `engine_codes = []` ("whole line") |
| Honda Fit catalogue status | 21 active, none merged — so the version query is not losing them to status |
| full column lists (`information_schema`) | `maintenance_manual` and `maintenance_manual_spec_row` columns, including `second_read`, `third_read`, `set_aside_kind`, `approved_by_rule` |
| `left(id::text,8)` of the two HiAce books | 078e767d = "Toyota HiAce 2022 owner's manual" (528 pp); 06e7c1b2 = "HiAce Wagon 2022" (484 pp) |

---

## Round 2

Second pass, 6 Dec 2026. Claude checked Round 1 against the code and the live data and disagreed with three of it. This round tests every claim with evidence, then designs the main fix properly.

**What changed from Round 1, up front** (Round 1 text above is left as written):

- **Fix 8 is withdrawn.** The 1,422 "blocked by a missing second read" figure was wrong: in a 40-row sample, **34 are `newer_edition`** (a newer book of the same market already decides that car — waiting is correct), and only **2 would approve**.
- **Fix 2 is withdrawn and replaced.** Claude is right: "place the figure on the book's whole scope" would put 4WD figures on 2WD cars. The Fit "no 4WD" rows turn out to be **stale placement against a catalogue that has since gained the car**, not a scope bug.
- **Fix 1 is narrowed from 611 to 194.** Of the 582 clash rows, only **194** are separable by the words the book already prints; **388 are genuinely ambiguous** and must go to a person. Round 1's coin-toss ("keep the first row") is withdrawn.
- **The two Round 1 risks are answered**: `2WD`-as-rear-drive has put **nothing** wrong live (0 rows); the HiAce 3.4 L row is live on **two 2004-build vans** with no body field at all.
- **The good news is bigger than Round 1 said**: the option label mechanism **already exists and already works in production**, so the main fix is a comparison key, not a new model.

## Verdict table

| Item | Verdict | One line of evidence |
|---|---|---|
| **Q-A** Is the uncertainty mostly from the clash rule? | **Both partly** | 940 unsure rows: 513 by the clash rule (55%), 393 by other placement refusals (42%), **32 from the reader (3%)** — Claude is right that the reader is not the cause, but the clash rule is only half of it. |
| **Q-B** Is the unsure pass harmful? | **Claude right, with a sharper reason** | 91 rows confirmed, **0 live**, **91 of 91 still carry a blocking note**, 85 still have no car — it cannot approve anything as built. |
| **D1** The 1,422 are blocked by a missing second read | **Claude right — I was wrong** | 40-row classify sample: **34 newer_edition**, 2 approve, 2 cross_book, 1 same_book, 1 waits_note. |
| **D2** Fix 2 would put 4WD figures on 2WD cars | **Claude right — I withdraw it** | The 36 "no 4WD" rows are not a rule failure: the petrol 4WD Fit builds were **created on 5 Dec 23:33–23:42**, the rows were placed **4 Dec 22:51**, and nothing re-placed them. |
| **D3** "Keep the cars on the first row" is a coin toss | **Claude right — I withdraw it** | 582 clash rows split **194 separable by label / 388 real conflict in 149 groups** (Toyota Coaster: 15 values for one part). |
| **R1** 2WD-as-rear-drive — is wrong data live? | **You were right to raise it; not live** | 0 active rear-differential figures sit on a `2WD` car. The 4 live differential rows on `2WD` cars are generic (no rear word) Honda Fit GK3 values. |
| **R2** The HiAce 3.4 L on 2 cars | **You were right; worse than expected** | TRH219W + TRH229W, both 4WD, **built from 2004 with no end year**, `body_type`, `width_mm` and `catalog_trim` all NULL — a 2022 book on 2004 vans. |

---

## Q-A. Where the uncertainty actually comes from

**No column records the reader's own confidence.** The reader returns `confidence: high | medium | low` per figure ([specs_prompt.ts:499-507](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L499)), but `buildSpecDraftRows` folds it into the one `confidence` column: `tick.resolved && row.confidence !== "low" ? "likely" : "uncertain"` ([specs_prompt.ts:689](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L689)), and the only trace it leaves is the sentence `The page was hard to read - check this value.` added when `row.confidence === "low"` ([:681](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L681)). `maintenance_manual_spec_row` has no reader-confidence column.

Measured on live (`status='draft' and confidence='uncertain'`, 940 rows):

| Why the row is unsure | Rows | No car |
|---|---|---|
| The clash rule emptied it (`…as well, so no car is ticked…`) | **513** | 513 |
| Another placement refusal (`covers none`, `no X version`, `The page says …`, `prints X again`) | **393** | 393 |
| The reader said the page was hard to read | **32** | 2 |

So: **906 of 940 (96%) are uncertain because Roam could not place the figure, not because the page was read doubtfully.** The clash rule is the single largest cause at 55%, but Claude's "mostly the clash rule" understates the other 42% — those are the placement refusals in the Q2 buckets, which a second read of the page can never fix.

(Reconciliation with Claude's numbers: the clash note is **582** rows by `like '% as well, so no car is ticked%'`, and **513** of them are `uncertain`; the other 69 kept `likely` because the row still had another car. `covers none` is 101 and `have no … version` is 163–169 depending on which of the two sentence templates is matched.)

## Q-B. Is the unsure pass harmful? Should it keep running?

What it has actually done (live, `mm_unsure_try` and `second_read.confirmed_unsure`):

| Fact | Number |
|---|---|
| Rows tried by the pass | 104 |
| Rows it confirmed (second reader printed the same figure) | **91** |
| … of those, live today | **0** |
| … of those, still carrying a sentence that blocks approval (`ok_note`) | **91 of 91** |
| … of those, still with no car | 85 |
| … of those, now `confidence='likely'` | 91 |

**It cannot approve anything, by construction.** `mm_unsure_confirm` writes `confidence='likely'` and queues the book for a decide ([…mm_unsure_second_read.sql:131-150](C:/Roam/Goride-vfix/supabase/migrations/20261206115357_mm_unsure_second_read.sql#L131)), but it **never touches `draft_note`** — and [mm_decide_classify](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1295) refuses any row whose note contains "no car is ticked / choose the cars / left out / cannot tell / hard to read / waiting". All 91 confirmations therefore sit in exactly the state they were in, minus the flag.

Is that harmful?

- **Wrong values approved: no.** 0 of 91 went live, and the pass only marks a value; the decide rule still applies every gate.
- **Values hidden from a person: partly yes.** `uncertain` is the flag the screens and the counter use — approve-all skips `confidence === "uncertain"` and reports them as "left for you to check" ([maintenance_manual_routes.ts:4236](supabase/functions/_fleet-server/maintenance_manual_routes.ts#L4236), [:3797-3804](supabase/functions/_fleet-server/maintenance_manual_routes.ts#L3797)). A confirmed row drops out of that count while still being unable to go live, so it looks settled and is not.
- **Money: small but entirely wasted.** Every attempt is a full page read through the model (`runUnsurePass` → `readPage` → `noteSecondReadSpend`, [maintenance_manual_unsure.ts:156-167](C:/Roam/Goride-vfix/supabase/functions/_fleet-server/maintenance_manual_unsure.ts#L156)); 104 rows have been tried, and **96% of its targets were never in the reader's doubt**.

**One answer: stop it now, and re-scope it before it runs again.** It is re-reading pages Roam already read correctly, it cannot approve what it confirms, and it clears the one flag a person uses. When it comes back it should (a) target only the 32 rows whose note says "hard to read", and (b) delete that sentence on confirmation, otherwise `ok_note` blocks them forever. Neither change is safe to make before the clash fix, because until then the same pages are re-read every day for values that have no car.

---

## D1. The 1,422 "blocked by a missing second read" — Claude is right

Sample: 40 rows drawn from `status='draft'`, `confidence='likely'`, `second_read IS NULL`, `version_ids` non-empty, ordered by `md5(id)`; each classified with `public.mm_decide_classify(p_spec_id => …)`, one row per call.

| Verdict / code | Rows | Share | What it means |
|---|---|---|---|
| `wait` / **`newer_edition`** | **34** | 85% | A newer edition of the same market already gives that car a different figure. Waiting is the correct, documented behaviour ([stepd:1724](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1724)) — these are **not** blocked, they are settled. |
| `approve` | 2 | 5% | Would go live on the next decide run. |
| `wait` / `cross_book` | 2 | 5% | Another book disagrees. |
| `wait` / `same_book` | 1 | 2.5% | The same book prints a second figure. |
| `wait` / `waits_note` | 1 | 2.5% | Its own note tells a person to choose. |

**Round 1's Fix 8 is withdrawn.** "1,422 values are blocked only by a missing second read" was a count of rows *without* a second read, which is not the same thing as rows *waiting for* one. The truth: 85% are correctly superseded by a newer edition, and about 5% (≈70 across the library) are simply due on the next decide run. There is no fix to build here — only the observation that a `newer_edition` row still shows as "waiting" on screen, which is a labelling issue, not a pipeline one.

## D2. Why the Fit books say "no 4WD version" — and why Fix 2 must go

**Claude is right and I withdraw Fix 2.** Putting a 4WD figure on "the book's whole scope" would place it on 2WD cars, which is exactly what the owner's rule 1 forbids.

The 36 rows are in six books:

| Book | Years | Engine codes | Rows |
|---|---|---|---|
| ce009ab7 / dcec13f5 / 467e2dd6 / 5c21b76b | 2013–2020, from month 9 | `[]` (whole line) | 9 / 8 / 7 / 6 |
| 28380c34 / cbf96282 | no years | `[L15Z]` | 3 / 3 |

The sentence is `place()`'s missing-word template (`The manual gives this figure for 4WD, and the cars this book covers have no 4WD version…`, [manual_placement.ts:2136](supabase/functions/_fleet-server/manual_placement.ts#L2136)), raised at [manual_placement.ts:1656](supabase/functions/_fleet-server/manual_placement.ts#L1656) on the **gated, page-size-narrowed** scope. The rows were written **4 Dec 22:51**. The missing Fit 4WD builds were added to the catalogue from those very books on **5 Dec 23:33–23:42**:

| Car added | Engine | Drive | cc | Created | From book |
|---|---|---|---|---|---|
| Fit 1.3 4WD | L13B | 4WD | 1317 | 5 Dec 23:33:19 | 27694eeb |
| Fit hybrid 4WD | LEB | 4WD | 1496 | 5 Dec 23:33:09 | 2709b5de |
| Fit 1.3 4WD (2nd) | L13A | 4WD | 1339 | 5 Dec 23:34–23:42 | 3ddc0592 / 927218b8 |

So for the 1.3 L pages (`page_engine_cc` = 1317 for pages 282–283, [maintenance_manual book row]) the answer is now different: in the book's own window the catalogue holds **3 ice 2WD + 1 ice 4WD** Fit at 1317 cc — a re-place today ticks that car. **The rows are stale, not wrong.**

What remains a real gap: the **1.5 L petrol 4WD**. The catalogue's only 1496 cc 4WD Fit is the **hybrid** (LEB-H5), which the book's own `powertrain='ice'` fact refuses ([manual_placement.ts:269-273](supabase/functions/_fleet-server/manual_placement.ts#L269)). Pages 285 (1496 cc) and the two `[L15Z]` books are therefore a true catalogue hole, not a matcher bug.

**The fix is therefore: re-place affected books after the catalogue gains a car** (and add the 1.5 petrol 4WD build). Not a scope fallback.

## D3. Is "keep the first row" a coin toss? — Claude is right

Measured on the 582 clash rows, using the label the book already carries (`private.mm_spec_label_for`, live):

| Group of rows sharing book + kind + key | Rows |
|---|---|
| Every row has a **distinct, non-null** label → the book's own words tell the figures apart | **194** (68 groups) |
| At least one label repeats or is null → the words do not tell them apart | **388** (149 groups) |

The HiAce table falls in the first group — the labels are already right:

| applies_to | condition (SQL, live) | label (SQL, live) | value |
|---|---|---|---|
| 4WD, wide body | `drive_4wd+printed_option` | `4wd, wide body` | 3.4 |
| 4WD, standard body | `drive_4wd+printed_option` | `4wd, standard body` | 3.3 |
| FR, wide body | `drive_2wd+printed_option` | `fr, wide body` | 3.12 |
| FR, standard body | `drive_2wd+printed_option` | `fr, standard body` | 3.05 |

The Toyota Coaster coolant table is the second group: 15 values (17.9 … 23.6 L) whose labels are null or identical. There, "keep the first row" would put an arbitrary capacity on the car — a guess dressed as a placement, and a direct breach of rule 1. **I agree with Claude and withdraw it.**

What a person should see for those 388: **one line per book, not 388 rows.** The book-health card already produces exactly this line — `the book prints two different figures for the same car, so a person chooses` ([private.mm_no_car_reason, 20261205043029:281-282](supabase/migrations/20261205043029_mm_r9_4_book_health.sql#L281)), drawn by [ManualProblemsCard](apps/admin/src/components/admin/maintenance-master/manuals/ManualProblems.tsx#L38) as "N values — reason". 149 groups means about 149 lines of work, and the action should be per table ("this table is for variants the catalogue does not record — set it aside" / "choose the variant"), which settles all 15 Coaster rows in one decision instead of 15.

---

## R1. Is 2WD-as-rear-drive putting wrong data live?

**No — measured, not argued.**

- Live rear-differential figures on a `drivetrain = '2WD'` car: **0 rows** (`status='active'`, `key like 'differential%'`, `applies_to ~* 'rear'`, joined through `version_ids`).
- The only live differential values on `2WD` cars are **4 rows** on Honda Fit **GK3** (2013–2017 and 2017–2020, 2WD): `differential_oil_grade = Honda 純正ウルトラ HGO-μ` and `differential_oil_capacity_l = 0.34` with remark `drain/refill` and no rear word. A front-differential/transaxle figure on an FF car is legitimate, and the key is the generic `differential_oil_*`, not a rear one.

The rule is still a latent risk — [isRearDrive](supabase/functions/_fleet-server/manual_placement.ts#L661) counts a catalogue `2WD` car as rear-drive, so the first book that prints `Rear differential` for a car recorded only as `2WD` will place it. But nothing in the live library does that today, so this is **not** an urgent fix; it belongs with the drive-coverage work (the catalogue records only `2WD`/`4WD`/`FR`, which is why the rule exists).

## R2. The HiAce 3.4 L row — which cars, and can anything tell their body?

Live, the `Rear, 4WD` 3.4 L value (book 06e7c1b2, spec `a30fa92d`) sits on:

| Car | Chassis | Body type | `width_mm` | Trim | Built | Drive |
|---|---|---|---|---|---|---|
| `0408118b` | **TRH219W** | NULL | NULL | NULL | **2004 → open** | 4WD |
| `fa0819f4` | **TRH229W** | NULL | NULL | NULL | **2004 → open** | 4WD |

**Nothing distinguishes their body.** `vehicle_catalog.width_mm` exists ([baseline:24714](supabase/migrations/20260320000000_baseline_prod_schema.sql#L24714)) but is NULL on both; `body_type`, `catalog_trim` and `trim_series` are NULL; the only identity is the 型式 code. What would tell them apart: a filled `width_mm` (wide-body Hiace ≈ 1,880 mm, standard ≈ 1,695 mm), or `catalog_trim`/`full_model_code` carrying the body word.

**The bigger finding is the dates.** These are **2004-build** vans and the book is a **2022** manual, because the car's `production_end_year` is NULL and [versionsInYears](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L832) treats an open-ended car as overlapping every future book (`docEnd = Infinity` at [:828](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L828)). The 2022 HiAce Wagon book is therefore filling 2004 Hiace vans. That is a live wrong-car case, and it is a **year** problem, not a body problem — the fix is to require a *start* year inside the book's window for a car with no end year, or to fill those end years.

---

### The build design — one named option per printed option (Fix 1, redesigned)

The discovery that changes the design: **the option label already exists end to end.**

- `catalog_spec_value_option.label` was added by [20261205165620:55-73](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L55) with the comment "every figure keeps the book's OWN WORDS as its label", and the unique index already includes it: `(spec_key, vehicle_catalog_id, condition_code, COALESCE(label,''))`.
- The approve writer stores it: `v_label := private.mm_spec_label_for(...)` ([:1290](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1290)) and inserts it ([:1676-1691](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1676)).
- The decide rule already tells figures apart by it: `x.label IS NOT DISTINCT FROM p.label` ([stepd:1557](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1557)), the newer-edition check compares it ([:1414](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1414)), lamps too ([stepd:1597](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1597)).
- Live proof it works: **26** `(spec_key, car, condition)` groups already hold more than one option row, and **2** of those pairs differ only by label.

Only **one** place ignores it: [resolveDraftClashes](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L758), whose claim key is `kind \0 key \0 car \0 condition`. That is the whole defect behind the 582 rows.

## F1. How a printed option becomes its own identity

**Do not invent new condition codes.** `condition_code` is `NOT NULL REFERENCES public.spec_condition(code)` ([20261203201219:103](supabase/migrations/20261203201219_mm_spec_tables#L103)) — a code like `printed_option:wide_body` would be rejected by the foreign key, and adding 500 rows to `spec_condition` for every printed phrase would turn a fixed list into a free-text table. The identity axis that already exists is the **label**; it just needs a normalised form for comparison.

**The rule** (one function, one true meaning):

```
label       = the printed words, for the screen  (as today: lower case, single spaces, trimmed)
label_key   = the identity: lower case
              → every mark that is not a letter or a digit becomes a space
              → the filler words are dropped ("with", "the", "a", "vehicle", "vehicles", "specification")
              → the words are sorted alphabetically
              → joined with one space
```

Two rules on what is **never** dropped: `without` / `except` / `no` / `not` (they invert the figure — "with rear wiper" and "without rear wiper" are two different options), and every word of a printed engine code or grade (`1NZ-FE`, `GR SPORT`, `GLV-1`).

Keeping `label` for display and `label_key` for identity is what lets the screen still say "3.4 L — 4wd, wide body" while `wide-body 4WD` and `4WD, wide body` are the same figure.

**Real rows this has to get right** (labels read live, plus the four HiAce rows):

| Printed remark | `label` (display) | `label_key` (identity) |
|---|---|---|
| 4WD, wide body | `4wd, wide body` | `4wd body wide` |
| Wide-body 4WD | `wide-body 4wd` | `4wd body wide` ← same figure |
| 4WD, standard body | `4wd, standard body` | `4wd body standard` |
| FR, wide body | `fr, wide body` | `body fr wide` |
| FR, standard body | `fr, standard body` | `body fr standard` |
| With rear wiper (GR SPORT) | `with rear wiper (gr sport)` | `gr rear sport wiper` |
| With rear wiper (except GR SPORT) | `with rear wiper (except gr sport)` | `except gr rear sport wiper` ← stays separate, correctly |
| drain/refill | `drain` | `drain` |
| at change | `at change` | `at change` ← **must be canonicalised to `drain`** (see below) |
| オイル交換時 | `オイル交換時` | `オイル交換時` (non-Latin kept as is) |
| eaxle (ev transaxle) | `eaxle (ev transaxle)` | `eaxle ev transaxle` |
| with rear auto air conditioner | `with rear auto air conditioner` | `air auto conditioner rear` |

Two things this exposes that punctuation alone does not fix:

1. **The drain synonyms are one concept with three spellings.** `DRAIN_WORD` captures the word it matched, so `drain`, `refill` and `at change` become three labels for one figure ([maintenance_manual_item.ts:128-150](supabase/functions/_fleet-server/maintenance_manual_item.ts#L128)). `label_key` must map all three to `drain`.
2. **`sat`** is a live label (4.5 L coolant, `printed_option`) — the normaliser cannot invent meaning, and should not try; a one-word label that means nothing to a person is a legitimate "the book printed this" answer.

**What stops two spellings becoming two names:** the unique index moves from `label` to `label_key` (`unique (spec_key, vehicle_catalog_id, condition_code, label_key)`), so the *database* refuses the duplicate, and both the TS catch and the SQL joins compare `label_key`. Measured exposure: **31 of the 51 live labels carry punctuation** (27 of them commas), so without this step `fr, wide body` and `fr wide body` would become two options on one car.

## F2. Every place that must change

| # | Where | What changes |
|---|---|---|
| 1 | [specs_prompt.ts:758](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L758) | The claim key gains the row's label: `kind \0 key \0 car \0 condition \0 labelKey(...)`. **This is the fix for the 194.** |
| 2 | [maintenance_manual_item.ts:43](supabase/functions/_fleet-server/maintenance_manual_item.ts#L43) next to `labelText` | New `specLabelKey()` (the rule above), mirroring the SQL one. `labelText` stays as the display form so the 31 punctuated labels do not change on screen. |
| 3 | [car_match.ts:135-178](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L135) and [:188](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L188) | No edit needed — `planDraftTicks` / `retickDrafts` call the same `resolveDraftClashes`, so they inherit the fix. |
| 4 | New `private.mm_label_key(text)` in a migration, next to [private.mm_spec_label_for:321](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L321) | The SQL twin of `specLabelKey` (immutable, so it can back an index). |
| 5 | [stepd:1557](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1557) (pairs), [stepd:1597](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1597) (lamp duplicates), [stepc:1414](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1414) (newer edition) | Compare `mm_label_key(label)` instead of raw `label`, so SQL and TS agree on "the same figure". |
| 6 | [stepc:1674](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1674) and the unique index at [stepc:71-73](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L71) | The writer's existing-row read and the unique index use `label_key`; `label` keeps the newest printed spelling. |
| 7 | [stepc:1612](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1612) (`maintenance_manual_car_match_extend`) | Same comparison, otherwise a re-place writes a second option row. |
| 8 | Migration backfill | `update catalog_spec_value_option set label_key = private.mm_label_key(label)` — **656 rows**, then `NOT NULL` is not required (null label = the unnamed option) but the index must coalesce. |
| 9 | Parity test | The repo already keeps a TS↔SQL mirror honest with [manual_placement.drift.test.ts](supabase/functions/_fleet-server/manual_placement.drift.test.ts); `specLabelKey` needs the same, asserted against a table of printed spellings. |

## F3. How the result is stored and shown

- **Stored:** one `catalog_spec_value_option` row per (spec_key, car, condition_code, label_key). The HiAce 4WD car ends with two options — `(differential_oil_capacity_l, car, 'printed_option', '4wd body wide') = 3.4` and `(…, '4wd body standard') = 3.3` — and the base figure stays in `catalog_spec_value`. No new table, no new column except `label_key`.
- **Shown:** the car's spec page already renders options under their base figure — [VehiclesCarSpecsTab.tsx:242-248](apps/admin/src/components/admin/vehicle-catalog/vehicles-stitch/VehiclesCarSpecsTab.tsx#L242) and [MakerSpecsCards.tsx:130-133](apps/admin/src/components/admin/vehicle-catalog/vehicles-stitch/MakerSpecsCards.tsx#L130), both through [makerOptionText](apps/admin/src/components/admin/maintenance-master/manuals/manualsApi.ts#L1331), which already prints `"<figure> — <printed_label>"`. The route already passes `printed_label: o.label` ([routes.ts:2148](supabase/functions/_fleet-server/maintenance_manual_routes.ts#L2148)).
- **What the user sees on the car:** under "Rear differential oil: 3.4 L" the second line reads `3.3 L — 4wd, standard body`. Nothing new is needed on the screen; the option text was built for this and is already tested ([makerOptionText.test.ts:34-38](apps/admin/src/components/admin/maintenance-master/manuals/makerOptionText.test.ts#L34)).

## F4. How the 194 existing rows get their cars back safely

- **Which step:** the existing per-book re-place, [retickDrafts](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L188). It already does exactly what is needed: loads the book, loads its versions, reads the book's draft rows, plans with the one rule, and writes only the rows whose cars, confidence or note actually changed ([:205-207](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L205)).
- **Who calls it, and paced how:** a new tiny worker pass in the same place as the unsure pass — take **2 books a minute** whose draft rows carry a clash sentence (a `limit 2` over `maintenance_manual` joined to rows with `draft_note like '%as well, so no car is ticked%'`, books in `waiting_check`/`checked`), run `retickDrafts`, record `wanted_at` so the same book is not picked twice. 157 books → about 80 minutes, never a whole-library walk, and it stops on the time budget the worker already enforces.
- **What must NOT happen:** it must not change `status`, must not approve, must not touch `confidence='confirmed'` rows (the owner's own ticks are frozen at [specs_prompt.ts:784](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L784)), must not clear a note it did not write (the "read again" note is kept by [keptNotes](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L107)), and must run **after** the label fix ships — re-placing first would simply empty the same rows again.
- **Expected result:** the 194 separable rows regain their cars and their notes stop saying "choose the right one" (the clash sentence is rewritten by `resolveDraftClashes` on every re-place, so it disappears when the clash does). The 388 keep their note, deliberately.

## F5. The tests that prove it

| Test | What it proves |
|---|---|
| `packages/vehicle-catalog-core/src/specCondition.test.ts` — new `labelKey` cases | `4wd, wide body` = `Wide-body 4WD`; `with rear wiper` ≠ `without rear wiper`; `drain`/`refill`/`at change` = one key; Japanese labels unchanged. |
| `supabase/functions/_fleet-server/maintenance_manual_specs.test.ts` — "two options on one car keep their cars" | Two rows, same car+key+condition, different label → `resolveDraftClashes` leaves each row with its car (today both are emptied). |
| `manual_placement.test.ts` — the HiAce p488 table | Four rows (4WD/FR × wide/standard) → the two 4WD rows tick the 4WD cars, the two FR rows the FR cars, all four keep a non-empty `version_ids`, and the labels differ. |
| `manual_placement.test.ts` — the Aqua GR SPORT washer | `With rear wiper (GR SPORT)` 2.3 and `With rear wiper (except GR SPORT)` 4.8 get different labels, so neither empties the other. |
| `manual_placement.test.ts` — the Coaster coolant table (15 values) | Every row still ends with **no car** and one note, and the note names the other figures — proving the fix does not guess. |
| `supabase/tests/mm_waiting_stepD_CHECK.sql` — a new CASE | `mm_decide_classify` on two option rows of one car that differ only by label returns **both approve** (today the pair join would treat them as one). |
| `manual_placement.drift.test.ts` (extended) | `specLabelKey` (TS) and `private.mm_label_key` (SQL) answer the same for the shared spellings table — the same guard the repo already uses for `specLabelFor`. |
| `scripts/manuals-s1-s5-measure.ts` (extended, not a test) | Re-runs the whole library through `planDraftTicks` and prints the split: clash rows separable **194** / real conflict **388** — the number that must move after the fix. |

---

### Recommended build order

| # | Step | What it fixes | Figures it clears | Effort |
|---|---|---|---|---|
| 1 | **Label identity in the clash rule** — `specLabelKey` + use it in [specs_prompt.ts:758](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L758); no migration | The 194 rows where the book's own words tell the figures apart (HiAce's four figures and its like) | **194** of the 582 clash rows | S |
| 2 | **`label_key` everywhere in SQL** — new `private.mm_label_key`, backfill 656 rows, unique index, the four comparisons (F2 items 4–7) | Stops the same figure arriving twice under two spellings, and makes SQL agree with TS | protects step 1; stops duplicate options | S |
| 3 | **Re-place pass** — 2 books a minute through `retickDrafts`, after steps 1–2 | Gives the 194 their cars back; also clears the **30 stale Fit 4WD rows** (catalogue gained the car on 5 Dec) | **≈224** rows | S |
| 4 | **Pause the unsure pass**, then re-scope it to the 32 "hard to read" rows and delete that sentence on confirmation | Stops re-reading pages Roam already read right; makes a confirmation able to approve | up to **32** | S |
| 5 | **One person task per table, not per row** — the 149 groups behind the existing book-health line | The 388 genuinely ambiguous rows (Coaster's 15 values); rule 1 says a person, once, per table | **388** settled by ~149 decisions | M |
| 6 | **Catalogue data** — the 1.5 L petrol 4WD Fit build, `width_mm` for the Hiace bodies, `production_end_year` for the open-ended 2004 vans | The real gaps D2 and R2 uncovered; also stops a 2022 book filling 2004 vans | **6** Fit rows + the Hiace body split + the wrong-car dates | S |

**What is left of Round 1's fixes, and what they are still worth** (unchanged by this round):

| Round 1 fix | Still valid? | Figures |
|---|---|---|
| Fix 4 — a remark that names no car is "every car" (washer `Front`/`Rear`, `Without steering heater`, `※1`) | Yes — a position word is not a car split | 95 |
| Fix 5 — a load/size token is never an engine code (`100KG`, `55R16`) | Yes — reuse `engineCodesInLabel`'s stricter test | 29 |
| Fix 7 — the empty word in "no X version" | Yes, one template | 6 |
| Fix 3 — "the book covers none" | **Reworded**: do not fall back to the whole scope. Reconcile the book's facts with its cars when they all agree (the Fit LDA book says `ice`, all its cars are `hev`), otherwise ask for the market — never guess | 101, without putting a figure on an unproven car |
| Fix 8 — second read | **Withdrawn** (D1) | 0 |

**Realistic total:** about **590 of the 992** clear without a person (194 + 30 + 32 + 95 + 29 + 6 + the 101 once their books are reconciled), **388** need one decision per table, and roughly **14** remain genuinely unexplained. Round 1's "976 of 992" was too optimistic because it assumed the clash bucket could be cleared wholesale and that a refused book could be safely placed on its whole scope.

---

### The read-only SQL run in Round 2

Every query is a SELECT, one at a time, opened with `set_config('statement_timeout','10s'|'25s',false)`. `mm_decide_classify` was called **only** with a single `p_spec_id`, never with both arguments null. Where the CLI's role has no EXECUTE on it (`permission denied for function mm_decide_classify`), the Supabase MCP `execute_sql` tool was used for those single-row calls, as allowed. No writes.

| Query | What it showed |
|---|---|
| `count(*) … status='draft' and confidence='uncertain'` | **940** uncertain drafts |
| uncertain drafts bucketed by note (clash / hard-to-read / other) | clash **513**, other wait note **393**, hard-to-read **32** |
| `mm_unsure_try` + `second_read->>'confirmed_unsure'` | 104 rows tried, 91 confirmed, **0 live**, 91 still waiting |
| those 91 rows: no car / note blocks / confidence | 85 no car, **91 of 91 note still blocks**, 91 now `likely` |
| 40-row sample (`md5(id)`, likely, no second read, cars>0), classified one id per call | **34 newer_edition**, 2 approve, 2 cross_book, 1 same_book, 1 waits_note |
| the six books behind the 36 "no 4WD version" rows | Fit 2013–2020 ×4 with `engine_codes=[]`; 2 L15Z books with no years |
| `vehicle_catalog` Fit rows created for 4WD | the 4WD builds arrived **5 Dec 23:33–23:42**, from those same books |
| Fit `powertrain='ice'`, cc 1317, in the 2013–2020 window | 3 × 2WD + **1 × 4WD** — a re-place today would tick it |
| Fit cars: drive, powertrain, cc, start/end month | the 1.5 L 4WD car in the catalogue is **hybrid only** (LEB-H5) |
| `private.mm_spec_condition_for` / `mm_spec_label_for` on the HiAce diff rows | conditions `drive_4wd+printed_option` / `drive_2wd+printed_option`, labels **distinct** (`4wd, wide body` …) |
| the 582 clash rows grouped by book+kind+key with their labels | **194 separable** (68 groups) vs **388 real conflict** (149 groups) |
| `catalog_spec_value_option` by condition_code | 656 rows, 51 with a label; `printed_option` 106 rows / 12 labelled |
| option rows carrying punctuation | 31 of 51 labels punctuated (27 with commas) — the normalisation gap |
| groups where one car+key+condition already holds 2+ options | **26** groups, **2** pairs differ only by label — the mechanism already works live |
| live `differential%` values on `drivetrain='2WD'` cars | **0** rear-worded; only 4 generic Fit GK3 rows (`drain/refill`, no rear word) |
| the cars holding HiAce `Rear, 4WD` 3.4 L | TRH219W + TRH229W, 4WD, **2004 → open**, `body_type`/`width_mm`/`catalog_trim` all NULL |
| HiAce Wagon book row | `year_from 2022`, `year_to NULL`, `month_from 3` — the open end is why 2004 cars are in scope |
| `catalog_spec_value_option` columns | `label` exists live (added by stepc), so the design needs no new column but `label_key` |

---

## Round 3

Third pass, 6 Dec 2026. Claude agrees with Round 2's Q-A, Q-B, D1, D2, D3, R1 and the F1–F5 design. This round settles the two remaining disagreements, re-tests the four Round 1 fixes on live samples, attacks the build plan step by step, and traces one upload end to end.

**The headline number of this round:** **774 of the 992 "no car" rows (78%) were written before their book was last changed** — 767 of them more than an hour before (193 books). Their notes describe a book that no longer exists: the engine, market, family or catalogue it was placed against has since moved. Whatever else is fixed, a **re-place pass is the first thing to build**, because it is the only change that repairs the rows that are merely out of date.

## Verdict table

| Item | Verdict | Evidence |
|---|---|---|
| **X1** HiAce dates — wrong-year case? | **Both partly** | **0** live values sit on a car whose *recorded* end is before the book (the guard works). 84 car+book groups are **open-ended** (2,315 values) — and a NULL end means "not recorded", not "still built": **12** open-ended cars started before 2000, oldest **1977**. Claude is right that TRH219W is not automatically wrong (the book's own engine 2TR-FE, JP, 4WD matches it) and right that the body is the real gap. **I withdraw "require a start year inside the window".** |
| **X2** `versionsInYears` keeps every car when none overlaps | **Claude right — I missed it** | Two fallbacks: [:835](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L835) and [:843](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L843). **0** live values reached through them (the covers-car gate refuses), **15** draft rows did — all from one **Camry 2026** book placed on 2017–2023 cars. |
| **Fix 4** a remark that names no car = every car | **Change** | 95 rows: **36** name no car and no negation (safe on every car), **59** say `except / without / no` — placing those on every car would be the same guess we rejected in Round 2. |
| **Fix 5** a load/size token is not an engine code | **Keep** | 10 of 10 samples are load classes or tyre sizes: `100kg or more load (or 4+ occupants)`, `Van, 1.5L gasoline FF automatic, 100kg…`, and a `4WD with` row whose `185/55R16` became an "engine". |
| **Fix 7** empty word in "no X version" | **Drop** | **0** rows have an empty word. The "6" in Round 1 was my regex failing to match two other sentences, not a bug. |
| **Fix 3** "the book covers none" | **Change** | Three different causes, only one a book-fact contradiction: variant gaps (MT / 6AT), a contradicted powertrain, and **stale placement**. |
| **Step 1** label identity in the clash rule | **Keep** | 194 rows separable; guard needed for drain synonyms (48 draft rows). |
| **Step 2** `label_key` migration + index | **Keep, with a Unicode fix** | **0** existing rows collide under `label_key`; but `[^a-z0-9]` in Postgres **erases Japanese** — 3 live labels are non-ASCII. |
| **Step 3** re-place pass | **Keep — and move it to first** | Draft-only by construction; worst book has **81** draft rows; no PDF and no model call. |
| **Step 4** unsure pass | **Keep** (stop, narrow, clear the note) | 91 confirmed, 0 live, 91/91 still blocked. |
| **Step 5** one person task per table | **Change** (cache the grouping) | 149 groups; computing them per page load is a whole-library read. |
| **Step 6** catalogue data | **Keep, with an undo** | The only step that can change **approved** values: a new car pulls approved figures onto itself via `maintenance_manual_car_match_extend`. |

---

## X1. The HiAce dates — what the data can and cannot prove

**What the catalogue says** (live): Hiace holds the H200 family (KDH2xx / TRH2xx, 2004 → mostly NULL end) **and** the H300 (GDH2xx, 2017 → NULL). The two cars holding the 3.4 L value are `TRH219W` and `TRH229W`, both **4WD, engine 2TR-FE, market JP, 2004 → open**, with `body_type`, `width_mm`, `catalog_trim` and `model_code` all NULL.

**What the book says** (live): `06e7c1b2`, "Toyota HiAce Wagon 2022", `market JP`, `engine_codes [2TR-FE]`, `year_from 2022`, `month_from 3`, `year_to NULL`, `model_codes NULL`. Its own remarks are `Front, 4WD` / `Rear, 4WD` / `Rear, FR` — the Wagon book never prints wide/standard, which is why the body split is lost.

So the placement is **not a generation mismatch**: the book's engine (2TR-FE) and drive match those cars exactly. Claude is right that a 2022 book may cover a car still built in 2022, and that the honest gap is the body.

**Where I was right:** an open `production_end_year` is **not** evidence of "still built". **1,615** cars have no end year, **12** of them started before 2000 and the oldest is **1977** — the column means "not recorded". Reading it as "still in production" is what lets a 2022 book reach a 2004 car.

**Measured exposure** (active values whose car started more than 10 years before the book's year):

| Measure | Number |
|---|---|
| Active values on such cars | **2,688** (1,218 distinct values, 9 models) |
| Car+book groups with a **recorded** end | 13 — of which **0** ended before the book (the covers-car date gate works) |
| Car+book groups with an **open** end | **84** → **2,315** active values |
| Catalogue cars with no end year at all | 1,615 (12 pre-2000, oldest 1977) |

**Verdict:** no *provable* wrong-year value exists (0 ended-before-book), and the HiAce case is defensible on engine and drive. **I withdraw the rule fix** ("require a start year inside the window") — it would have hidden genuine long-run cars. The right fix is data: fill `production_end_year` where the catalogue holds a **successor generation** of the same model (the H200 ends where the GDH H300 begins, 2017; the JP H200 actually stopped in 2020), and fill the body (`width_mm` / `catalog_trim`) for the W-vans. That is step 7 below, and it touches 84 groups, not the library.

## X2. The `versionsInYears` fallback — Claude is right, and it has a name

**(a) Every fallback of this kind.** Exactly two, both in [versionsInYears](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L815):

| Line | Behaviour |
|---|---|
| [:822](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L822) | no `year_from`/`year_to` on the book → **every version** (intentional: the owner narrows on screen) |
| [:835](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L835) | month branch: `overlap.length ? overlap : versions` — **if no car overlaps, keep every car** |
| [:843](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L843) | year branch: `kept.length ? kept : versions` — **same** |

`place()` and `gateCovers()` have **no** such fallback: `wholeScope` is only ever called on the scope the gate already proved ([manual_placement.ts:1432, 1440, 1463, 1509, 1581, 1761, 1774, 1781](supabase/functions/_fleet-server/manual_placement.ts#L1432)), which is the intended "the remark names no narrower car". The one retry with the market gate off ([:1395](supabase/functions/_fleet-server/manual_placement.ts#L1395)) only chooses the *reason* and returns no cars.

**(b) How many live values came through it.** Nothing records it, so I measured its fingerprint — a row whose every car falls entirely outside the book's window:

| Status | Rows with cars | Rows where **no** car overlaps the book's years |
|---|---|---|
| `active` | 16,668 | **0** |
| `draft` | 1,780 | **15** |

The approve gate refuses out-of-window cars ([mm_manual_covers_car dates, 20261203234339:221-226](supabase/migrations/20261203234339_mm_step4d_speed.sql#L221)), so the fallback **cannot** produce a live value. Its whole footprint is **15 draft rows, all from one book**: a **Camry 2026** manual (`year_from 2026`, no end) whose cars are `AXVH70` (2017–2023) and `AXVH75` (2019–2023). Every figure in that book was pre-ticked onto cars built **before** the book. They wait, correctly, with a note that blames the engine or market rather than the dates.

**(c) What should happen instead:** return **no cars** and one honest sentence — *"No car this book covers was built inside the book's years — check the book's dates."* That is a real reason (the year range may have been misread from the cover), it is one line to a person, and it stops a 2026 book being pre-ticked onto 2017 cars. It also removes the last "guess the whole scope" path in the pipeline, which is what Claude asked.

## The four carried-over fixes, re-checked

### Fix 4 — "a remark that names no car is every car" → **change**

95 rows carry `The page says …`, split by whether the remark negates:

| Remark | Rows | Safe on every car? |
|---|---|---|
| no `except / without / no / not / non` (e.g. `Rear`, `Front`, `※1`, `Super long frame`) | **36** (17 books) | **Yes** — it names a position, a frame or a footnote, not an alternative |
| with a negation (e.g. `Without steering heater`, `Standard vehicle, without heater`, `Except RC grade`) | **59** (29 books) | **No** — the book is telling Roam which cars this figure is *not* for |

Putting the 59 on every car would do exactly what Round 2 rejected: a "without rear heater" coolant figure landing on the cars that have one. **Fix 4 = the 36 only**; the 59 keep waiting, which is rule 1 ("unclear which car") doing its job. Two samples each: `washer_front_capacity_l` / `"Front"` and `coolant_capacity_l` / `"※1"` (safe); `washer_capacity_l` / `"Without steering heater"` and `coolant_capacity_l` / `"Except RC grade"` (not safe).

### Fix 5 — "a load or size token is not an engine code" → **keep**

Ten live samples, all tyre rows, all misread as engines:

| `applies_to` | The "engine" it invented |
|---|---|
| `Van, 1.5L gasoline FF automatic, 100kg or more load (or 4 or more occupants)` | `100KG` |
| `Van, 100kg or more load (or 4+ passengers)` | `100KG` |
| `Wagon, 100kg or more load (or 4+ occupants)` | `100KG` |
| `4WD with` (a size following it) | `55R16` |

29 rows. The fix is to reuse the stricter family test that already exists at [engineCodesInLabel](supabase/functions/_fleet-server/manual_placement.ts#L535).

### Fix 7 — "empty word in the no-X-version sentence" → **drop**

**0** rows have `have no  version` (double space) and **0** have `for  ,`. The six rows I counted in Round 1 were sentences built by the *other* template (the book-health line), which my extraction regex could not parse. There is nothing to fix; drop it.

### Fix 3 — "the book covers none of these cars" → **change (three causes, not one)**

The 101 rows are not one bug:

| Cause | Books / rows | Sample | Real or self-inflicted |
|---|---|---|---|
| **Variant gap**: the book prints a gearbox the catalogue has no car for | Corolla Axio 2010–2013 & 2011–2013 (`1NZ-FE`+`2ZR-FAE`, rows `Manual transmission`, `clutch fluid`, `1NZ-FE, manual transmission`), Hiace/Regiusace 2014–2016 (`6-speed automatic, FR`) | 8 + 8 rows | **Real catalogue gap** → data (step 7) |
| **Contradicted book fact**: book `powertrain='ice'`, all its `LDA` cars `hev` | Honda Fit 2010–2013 (`c724adce`), 32 rows | engine `LDA` = the Fit hybrid engine | **Real** (master data disagrees with itself) → one question per book, not a silent wait |
| **Stale**: rows written before the book's facts were set | Honda Fit 2007–2013 (`927218b8`), 50 rows written **5 Dec 23:35–23:45**; the book's `engine_codes` were set **6 Dec 07:05** | rows include no-remark tyre/bulb rows that should tick every car | **Self-inflicted** → re-place pass (step 1) |
| not sampled | Dyna 2014 (`e7e6bf90`), 3 rows | likely the same variant gap (`N04C`) | data, like the row above |

So the reworded Fix 3 becomes two half-fixes: **re-place** (covers the stale third) and **one question per contradictory book** (covers the `c724adce` third); the variant gaps are data, not placement.

---

## Attacking the build plan

### Step 1 — label identity in the clash rule

**(a) What could go wrong.** Two frames are wrong in opposite directions:

- **Too loose:** two rows whose labels differ only by noise become two *options* on one car. The drain words are the concrete case — `DRAIN_WORD` captures the spelling it matched ([maintenance_manual_item.ts:128-150](supabase/functions/_fleet-server/maintenance_manual_item.ts#L128)), so `drain`, `refill` and `オイル交換時` are three labels for one figure. **48 draft rows** carry a drain word today. Without canonicalising them in `label_key`, one figure becomes two options.
- **Too tight:** a row that was correctly emptied now regains cars and could approve a figure the book prints for a *different* car set that its label does not capture (the label is words, not cars). Mitigation: the 388 real-conflict rows stay put, and the dry run measures the 194 before enabling.

**(b) Live values it could change:** none directly — `resolveDraftClashes` only touches the array being built, and frozen rows are skipped ([specs_prompt.ts:784, 792](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L784)). It changes *which draft rows can approve*, never an approved value.

**(c) Undo:** revert one line; the next re-place restores the previous cars because the rule is deterministic.

### Step 2 — `label_key` column, backfill and unique index

**(a) What could go wrong.** Two things:

1. **The index can fail to build if the backfill makes two existing rows one key.** Measured live: **0** colliding groups among the 656 option rows — before the Unicode fix below. So the index builds cleanly today.
2. **`[^a-z0-9]` erases Japanese.** In Postgres, `regexp_replace(lower(label),'[^a-z0-9]+',' ','g')` replaces **every** Japanese character with a space, so `オイル交換時` and `ドアミラー` would both become the empty key and collide. **3 of the 51 live labels are non-ASCII.** The normaliser must use `[^[:alnum:]]` (Unicode-aware) in SQL and `[^\p{L}\p{N}]` with the `u` flag in TS, and a test must assert `オイル交換時` survives.

**(b) Live values it could change:** the backfill writes a new column on 656 rows; no `value`, `condition_code` or `label` changes; the index is rebuilt on a 656-row table (milliseconds, no lock risk).

**(c) Undo:** `drop index`, `drop column` — the data that matters (`label`, `value`) was never touched.

### Step 3 — the re-place pass (move to first)

**(a) What could go wrong.** `retickDrafts` re-runs the whole book's placement and rewrites `version_ids`, `confidence` and `draft_note` for **draft rows only** — the select and the update both filter `status='draft'` ([maintenance_manual_car_match.ts:191-195, 208-212](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L191)), and rows the owner ticked by hand are frozen twice over: `confidence === "confirmed"` rows are skipped before placement ([specs_prompt.ts:142-143](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L142), [car_match.ts:202](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L202)) and are excluded from clash writes ([specs_prompt.ts:784](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L784)). **A row a person already approved is `active` and is never read.** The residual risk is a draft row a person *reviewed but did not approve* — its note is rewritten. That is acceptable (it is a draft) but should be logged.

A second risk: re-place recomputes `confidence` from placement, so it can flip `uncertain → likely`. That interacts with the unsure pass's queue (which selects `confidence='uncertain'`). Run the re-place pass **before** any unsure work in the same minute, or the unsure pass works on rows that are about to be re-placed.

**(b) Live values it could change: 0** (draft-only by construction). It can change up to **2,817 draft rows**, and it will clear the stale ones (up to 774).

**(c) Undo:** nothing to undo — no approved value moves; re-running after a fix converges, because the rule is deterministic and `retickDrafts` writes only rows whose cars/confidence/note differ.

**Worker budget (measured from code, not run).** One `retickDrafts` = **1** `loadVersions` (paged 500), **1** select of the book's draft rows, **1** update per changed row, **0** PDF reads, **0** model calls. The biggest clash book has **23** draft rows and 412 pages; the biggest draft book in the library has **81** rows. So the worst case is ~83 round trips, a few seconds, and no memory held. 2 books a minute is ~6 s of the ~135 s budget. It fits best **next to `runCarMatchQueue`** ([maintenance-manual-worker/index.ts:138](supabase/functions/maintenance-manual-worker/index.ts#L138)) with its own 15 s budget and `deadline = startedAt + 115_000`, so it can never starve the readers or the decide.

### Step 4 — the unsure pass

**(a) What could go wrong:** none to data (0 of 91 confirmed ever went live); the real risk is that it keeps spending model reads on pages Roam read correctly, and keeps clearing the `uncertain` flag a person filters by.

**(b) Live values:** none (draft `confidence` only). **(c) Undo:** re-enable it.

### Step 5 — one person task per table

**(a) What could go wrong:** the grouping itself is cheap **per book** — `private.mm_no_car_reason` runs over one book's draft rows and `ManualProblemsCard` draws it one book at a time. The trap is building a **library-wide** list of the 149 groups (a screen or a health total): that would scan all draft rows on every page load, which is the whole-library read that froze production twice. If a library-wide number is wanted, cache it on a small table refreshed by the worker.

**(b) Live values:** none. **(c) Undo:** the set-aside is a `set_aside_kind` on a draft row; clear it and the row returns.

### Step 6 — catalogue data

**(a) What could go wrong:** this is the **only step that can change approved values**. Adding a car queues it in `maintenance_manual_car_match`; `matchCarToBooks` writes every approved value whose placement covers the new car onto it, through `maintenance_manual_car_match_extend` ([maintenance_manual_car_match.ts:294-322](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L294)), and adds the car to that row's `version_ids`. Every write is recorded in `mm_spec_history`. If the new car is wrong (wrong year, drive or body), the wrong figures land on it in the same minute.

**(b) Live values:** up to every approved value of the affected model (a HiAce body variant pulls the Hiace figures that match its drive/engine).

**(c) Undo:** the history row names the old value and the target; `maintenance_manual_car_match_extend` can be reversed by removing the car from `version_ids` and deleting the catalogue row it wrote (`catalog_spec_value` / `catalog_spec_value_option`), or by merging the car away (`merged_into_id`), which `repointMergedValueLinks` already handles.

### The four questions asked

| Question | Answer |
|---|---|
| Can existing option rows collide under `label_key` (index build)? | **No.** 0 colliding groups among 656 rows with the design's normalisation. The index builds first try — provided the Unicode class is fixed. |
| Does `retickDrafts` touch anything besides draft rows? | **No.** Select and update both filter `status='draft'` ([:191-195, :208-212](supabase/functions/_fleet-server/maintenance_manual_car_match.ts#L191)); confirmed rows are skipped twice ([:142-143](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L142), [:784](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L784)). It cannot remove a car from an approved value. |
| Where does the re-place pass fit in the worker's 135 s? | Next to the car-match queue, own 15 s budget, 2 books/run. One book is ≤83 DB round trips, no PDF, no model — measured worst case **81 draft rows**. |
| Anything needing a whole-library read? | **Yes, two:** (i) the pass's book selection if written as "books whose rows carry the clash note" — scan 2,817 rows every minute; fix with a one-off seed into a small `todo` table (the pattern `mm_decide_book_todo` already uses) and pick 2 rows per run. (ii) Step 5's grouping — cache it, never per page load. |

---

## The upload test — one new book, after steps 1–6

Trace: upload → identify ([routes.ts:1609-1647](supabase/functions/_fleet-server/maintenance_manual_routes.ts#L1609)) → pages read one a minute ([worker.ts:591](supabase/functions/_fleet-server/maintenance_manual_worker.ts#L591)) → `proveCarsFromBook` ([cars.ts:461](supabase/functions/_fleet-server/maintenance_manual_cars.ts#L461)) → `buildSpecDraftRows` → `placeRow` → `resolveDraftClashes` ([specs_prompt.ts:641-698](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L641)) → decide ([classify](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1229)) → approve ([stepc:1754](supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql#L1754)).

| # | Where a new book can still stop | Why it stopped | Real or self-inflicted |
|---|---|---|---|
| 1 | **The book has no make, model or market** → `proveCarsFromBook` returns at once ([cars.ts:481](supabase/functions/_fleet-server/maintenance_manual_cars.ts#L481)) and nothing is placed | the book could not be identified | **Real** (unclear book) — but it needs one visible "say which car this book is" action, not a silent wait |
| 2 | **A figure read as `low`** → "The page was hard to read" and it waits ([specs_prompt.ts:681](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L681)) | the page may be misread | **Real** — this is the only bucket the owner's rule 1 names outright |
| 3 | **Remark names a position or a footnote** (`Rear`, `Front`, `※1`) → no car ([manual_placement.ts:1775](supabase/functions/_fleet-server/manual_placement.ts#L1775)) | Roam reads it as a car split | **Self-inflicted** — Fix 4, 36 rows |
| 4 | **A word finds no car** (`4WD`, `manual`, `6-speed automatic`, `turbo`) → no car | either the catalogue lacks the variant, or the row is stale | **Half real** (catalogue gap: Axio MT, Hiace 6AT, Fit 1.5 petrol 4WD), **half self-inflicted** (stale: 774 rows) |
| 5 | **Two figures for one car** → both emptied ([specs_prompt.ts:794-804](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L794)) | the words distinguish them or they do not | **Self-inflicted** for **194** (the label exists) / **Real** for **388** (the book prints a table the catalogue has no axis for) |
| 6 | **Book facts contradict its cars** (`powertrain ice` vs all-`hev` cars) → "covers none" | master data disagrees with itself | **Real** — but it should be **one question per book**, not 32 silent waits |
| 7 | **The engine is not proved** → "say which engine the book is for" ([manual_placement.ts:1407-1414](supabase/functions/_fleet-server/manual_placement.ts#L1407)) | the book is multi-engine and the page names none | **Real** (unclear which car) when the book is genuinely multi-engine; **self-inflicted** when the reader dropped a heading the page printed |
| 8 | **The note itself blocks approval**: `ok_note` refuses any row whose note contains "no car is ticked / choose the cars / cannot tell / hard to read / waiting" ([stepd:1295](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1295)) | a *message* is treated as a *reason* | **Self-inflicted** — the single most corrosive rule in the pipeline: it means every explanation Roam writes is also a permanent veto |
| 9 | **Needs a second read / another book disagrees** ([stepd:1729-1744](supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql#L1729)) | no other source confirms the figure | **Real** for `cross_book` and `same_book`; **self-inflicted** for a plain figure the book prints and nothing else can confirm (the "prove it twice" rule) |
| 10 | **Newer edition decides** (34 of 40 sampled) | a newer book of the same market owns that car | **Not a stop** — correct, and should be labelled "settled", not "waiting" |
| 11 | **The car's market is not proven** → `unknown-market` ([manual_placement.ts:260-264](supabase/functions/_fleet-server/manual_placement.ts#L261)) | the catalogue does not say where the car was sold | **Real, once** — the owner answers; `proveCarsFromBook` already fills many |
| 12 | **The switch is off** (`auto_approve`) → no decide at all ([settings.ts:35, 44](supabase/functions/_fleet-server/maintenance_manual_settings.ts#L35)) | operational | **Not a data reason**; it is on today |

**What still stops a fresh book after steps 1–6:** #1 (bad identify), #2 (hard-to-read page — 32 rows today), #4's real half (catalogue gaps), #5's 388 (a table the catalogue has no axis for), #6 (a contradicting book fact), #7 (multi-engine), #9's `cross_book`/`same_book`. Everything else — **the 774 stale rows, the 194 separable clashes, the 36 position remarks, the 15 Camry rows, the 29 false engine codes, the `ok_note` veto** — is Roam arguing with itself, not with the maker.

---

## The final build plan

| # | Step | What it fixes | Figures it clears | Live values it may change | Undo | Effort |
|---|---|---|---|---|---|---|
| 1 | **Re-place pass** — 2 books a minute, `retickDrafts` only, after the car-match queue | The 774 rows placed against a book that has since changed (78% of the backlog) | up to **774** (measure before/after; expected several hundred) | **0** (draft-only) | none needed; re-running converges | S |
| 2 | **Label identity in the clash rule** — `specLabelKey` in [specs_prompt.ts:758](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L758) | The HiAce table and its 194 siblings: the book's own words already tell them apart | **194** | 0 (draft-only) | revert one line; re-place restores | S |
| 3 | **`label_key` in SQL** — Unicode-safe normaliser, backfill 656 rows, unique index, the four comparisons (F2 4–7) | Duplicate options from two spellings of one option; makes SQL agree with TS | protects 2; **0** collisions today | backfill writes one new column on 656 rows, no value changes | drop index + column | S |
| 4 | **Remove the `versionsInYears` fallbacks** ([835](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L835), [843](supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts#L843)) — no cars + "check the book's dates" | Pre-ticking a book on cars outside its years (the Camry 2026 book) | **15** today; every future book with a wrong date | 0 (draft) | revert two returns | S |
| 5 | **Unsure pass: pause, narrow to the 32 "hard to read", delete that sentence on confirm** | 91 confirmations that could never approve; the flag a person needs | up to **32** | 0 (draft) | re-enable | S |
| 6 | **One person task per table** — 149 groups behind the existing book-health line, cached | The 388 genuinely ambiguous figures (Coaster's 15 values); rule 1 says a person, once per table | **388** settled by ~149 decisions | 0 (draft set-aside) | clear the set-aside | M |
| 7 | **Catalogue data** — 1.5 L petrol 4WD Fit (6), Axio MT + Hiace/Regiusace 6AT (16), `production_end_year` for the 84 open-ended groups, `width_mm`/body for the Hiace W vans | The variant gaps, the body split, the open-end exposure | **6 + 16** directly; makes the 84 group placements provable | **Yes** — approved values extend onto the new cars via `maintenance_manual_car_match_extend` | remove the car / merge it away (history records each write) | M |

**Round 1 fixes still standing:** Fix 4 narrowed to its **36** safe rows, Fix 5 (**29**) and the reworded Fix 3 folded into steps 1 and 7. **Dropped:** Fix 7 (no rows), Fix 8 (40-row sample), Fix 2 (would guess), the coin toss (D3), and now the "start-year-inside-the-window" rule (X1).

**Realistic total after all seven:** about **600** of the 992 clear without a person, **388** need one decision per table, and a residual of roughly **15** (bad identify, genuinely unreadable pages).

---

### The read-only SQL run in Round 3

Every query a SELECT, one at a time, opened with `set_config('statement_timeout','10s'|'15s',false)`. `mm_decide_classify` was not called in this round (nothing depended on it); the Round 2 sample stands. No writes, no worker, no retick.

| Query | What it showed |
|---|---|
| `count(*) … where production_end_year is null` | 1,615 open-ended cars, **12** started before 2000, oldest **1977** — a NULL end is "not recorded", not "still built" |
| Toyota Hiace catalogue rows (chassis, body, years, engine) | H200 (KDH/TRH, 2004 → mostly NULL) **and** H300 (GDH, 2017 → NULL); the two W-vans have no body/width/trim |
| active values on cars starting >10 years before the book | **2,688** values, 9 models; **13** groups with a recorded end, **0** ended before the book; **84** open-ended groups = **2,315** values |
| rows whose cars all fall outside the book's years | `active` **0** / `draft` **15** — the `versionsInYears` fallback's whole footprint |
| the 15 fallback rows | all one **Camry 2026** book on `AXVH70` (2017–2023) and `AXVH75` (2019–2023) |
| `The page says …` rows split by negation | **36** without (safe on every car) / **59** with (not safe) |
| the 10 `100KG` / `55R16` samples | all tyre rows whose load class or size was read as an engine code |
| rows with an empty word in the "no X version" sentence | **0** — Fix 7 has nothing to fix |
| the 10 "covers none" samples | Axio/Hiace **manual / 6-speed automatic** remarks (variant gaps) and the Fit `LDA`/`early` rows |
| Fit `927218b8` "covers none" rows | written **5 Dec 23:35–23:45**, including no-remark tyre/bulb rows; the book's `engine_codes` were set **6 Dec 07:05** |
| no-car rows vs their book's last change | **774 of 992** written before it, **767** by more than an hour, across **193** books |
| `label_key` collisions among the 656 live option rows | **0** — the new unique index builds first try |
| draft rows carrying a drain word | **48** — the duplicate-option risk if `drain`/`refill`/`交換時` are not canonicalised |
| live option labels containing non-ASCII | **3 of 51** — `[^a-z0-9]` would erase them; the normaliser must be Unicode-aware |
| draft rows per book (max) | **81** (Fit) — one `retickDrafts` is ≤ ~83 DB round trips, no PDF, no model call |
| biggest clash books (rows / pages) | Coaster 23 draft rows / 412 pages — the re-place pass is a few seconds per book |
| `set_config` on the classify sample (Round 2) | unchanged: 34 newer_edition, 2 approve, 2 cross_book, 1 same_book, 1 waits_note |
