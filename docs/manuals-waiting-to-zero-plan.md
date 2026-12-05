# Manuals — bring "waiting for you" to 0

**Rev 1, 5 Dec 2026.** New plan; it follows the closed audit `docs/manuals-self-running-audit.md` (read §1 there for how
the pipeline works). Owner's words: "now i need to reduce this number to 0 or close to it".

## 0. Start here

**Goal.** Dominion → Vehicles → car library says "60 waiting for you" and "466 books waiting for you to check". After
this plan, Roam settles almost all of them by itself. Only values no reader can make out reach the owner.

**Rule (unchanged): the maker's book is the only source of truth.** Roam never guesses and never doubts the book.
New rules from the owner (5 Dec):
1. When an older book and a newer book disagree, the newer book is right. Always.
2. Hard-to-read pages are handled last (W-14).

**How we work:** Claude writes the plan here → Claude gives the owner a paste-ready DSH prompt → DSH builds → Claude
reviews, fixes, runs tests, tries SQL on live in a transaction that is always undone → owner says go → Claude applies
the SQL and merges to main (a merge redeploys the edge functions). There are no deploy copies any more.

**Safety (learned 3 Dec, the database crash):** every bulk walk is measured on 3 books first, runs paced (a few books a
minute, one at a time), and is never one big statement. Count clashes with `public.mm_spec_key_for(key, applies_to)`
and `private.mm_spec_value_core(...)`, never the raw key or text.

## 1. Where the number comes from (live, 5 Dec ~15:20 UTC)

Last count (`public.mm_decide_count`, 15:18 UTC): **1,999 values waiting**, 1,215 set aside (newer edition / copies),
56 that a Run would approve now.

| Why it waits (decide code) | Values |
|---|---|
| `not_sure` — stored as unsure | 1,151 |
| `cross_book` — another book disagrees | 286 |
| `same_book` — this book gives one car two figures | 228 |
| `second_read_disagrees` | 213 |
| `unknown_lamp` | 50 |
| `waits_note` — the note says a person must choose | 48 |
| `not_covered` | 15 |
| `unknown_condition` | 8 |

What is really behind those codes (live, by the reader's note on each value):

| Real cause | Values | Books | Finding |
|---|---|---|---|
| The book gives one car two figures (oil grade lists, trim/body words, 2WD/4WD, two bulbs, mix strength…) | ~630 | 160 | W-03 … W-07 |
| The car version is not in the catalogue (4WD, manual, turbo, 1.5 L, 100 kg, petrol Dyna) | 398 | 49 | W-02 |
| Another book disagrees: same market in every pair checked (276 of 286 matched) | 286 | — | W-01 |
| The two readers disagree (truck tyre pressure tables, fluid name spellings) | 213 | — | W-08, W-09 |
| "Front" / "Rear" / footnote marks Roam reads as a car condition | 83 | 34 | W-10 |
| Lamp names Roam does not know | 50 | — | W-11 |
| Page hard to read | 37 | 10 | W-14 (last) |

The book is missing the figure in almost none of these. Roam has the figure; it cannot place it by itself yet.

## 2. Findings — one fix each

### W-01. A newer book always wins over an older one
- **Now:** `mm_decide_classify` skips an older edition only when it is sure which book is newer
  (`clash_other_book` … `NOT bp.x_older`). Live pairs: 141 values are in the OLDER book and still wait; 95 are in the
  NEWER book and still wait although they should win; 40 are in two books with the same date (copies).
- **Fix:** when two books print different figures for the same car and key, the book with the later edition date wins
  (`printed_date`, else `year_from`/`month_from`); the newer value is approved by the rule (reason "newer book") and the
  older one is set aside as `newer_edition` for that car. Same date → the later upload wins and the earlier one is set
  aside as `duplicate`. This holds whether the other value is approved or still waiting. Undo per run keeps working.
- **Done when:** `cross_book` count is 0 after a full Run; every set-aside value names the newer book that beat it.

### W-02. Roam adds a missing car version from the book
- **Now:** "Add the missing vehicle" at upload adds a car only when the whole model is missing. The automatic adder
  (Step 5a G6) needs a model code printed in the book. Honda books print none, so nothing was added: Fit 2007–13 has
  no 1.5 L car (151 values), Fit 2013–20 / 2020+ have no 4WD or manual car, Pixis Van has no turbo car, Dyna 2014 has
  no petrol car, Probox/Succeed have no 100 kg van, Vitz 2010 has no 4WD car.
- **Fix:** when a book prints a figure for a version of a family it covers (drive, gearbox, turbo, engine size or code,
  load class, fuel) and no car in that family is that version, Roam adds the car to that family itself, using only what
  the book proves: maker, model, the book's years (inside the family's years), market, engine size and engine code when
  printed, drive / gearbox / turbo / load class / fuel from the printed words. Model code left blank when the book
  prints none. Stamped `added_from_manual_id` + page. Then the book's drafts are placed again. Runs on upload and once
  over the library (paced walk). Never adds a car the book does not print.
- **Done when:** 0 waiting values whose note says "no … version" / "no car this book covers has" / "covers none of
  these cars"; the new cars show in Dominion → Vehicles with "added from book" and the page number.

### W-03. A car with a blank drive / gearbox / fuel type gets it from the book
- **Now:** 125 "two figures" values are 2WD vs 4WD, gearbox, or petrol vs diesel figures landing on cars whose drive,
  gearbox or fuel type is blank, so both figures fit the car.
- **Fix:** when a book's version table (型式 rows, model-code table) names the car's own model code with its drive /
  gearbox / fuel, Roam fills the blank field (same proof stamp as the engine-type fill of Step 5a). Then the drafts are
  placed again, and each figure lands only on its own cars. Never filled without a book row naming that car.
- **Done when:** 0 waiting values that are a 2WD/4WD, gearbox or fuel pair on one car.

### W-04. Two figures tied to printed words: both are kept, each with its label
- **Now:** 131 values are pairs like "with rear wiper 2.3 L / without 1.5 L", "standard body / wide body", "with door
  mirror turn signal 40 L / without 32 L", "except RC grade", "with / without rear heater", and coolant "30% / 50%
  mix". The catalogue has no field for these, so Roam waits.
- **Fix:** both figures go live on the car, each with the book's own words as its label ("With rear wiper: 2.3 L").
  The car page lists every labelled figure under the item. The car's single catalogue figure is filled only when one
  figure has no label; otherwise it stays as it is. Roam never picks one.
- **Done when:** 0 `same_book` values whose two labels are trim / body / feature / mix words; the car page of a car
  whose book prints "with / without rear wiper" washer figures shows both, each with its label.

### W-05. Oil grades: "use this, or also this" is one answer
- **Now:** 189 oil-grade values wait. The book prints a recommended grade plus allowed ones ("0W-8; 0W-16, 0W-20,
  5W-30 also OK"), sometimes inside long names ("Toyota Genuine Motor Oil SP 0W-16"). The same-value test (C4c-5)
  compares whole names, so the lists do not match.
- **Fix:** compare oil grades by the viscosity grade inside the text (0W-16 …). Two rows of one book whose grade sets
  overlap are one answer: the grade printed as recommended is the value, every other grade goes into its `also` list.
- **Done when:** 0 waiting `engine_oil_grade` values that are one recommended-plus-allowed list.

### W-06. Two bulbs for one lamp are two lamps
- **Now:** 61 bulb values: one headlamp key holds the low beam (H11) and the high beam (HB3), or halogen and LED
  versions.
- **Fix:** split by the position the book prints (low beam / high beam / fog …) into separate bulb positions
  (`bulb_position.ts` + its twin `bulbPosition.ts`); halogen vs LED headlamp is a label as in W-04.
- **Done when:** 0 waiting bulb pairs of one lamp.

### W-07. Figures filed under the wrong item
- **Now:** "Power steering" fluid was filed under washer fluid and transmission fluid; the hybrid transaxle and the
  rear motor transaxle share one key; footnote marks ("※1", "※2") are kept as conditions.
- **Fix:** power steering gets its own key (`power_steering_fluid` / capacity); rear motor transaxle gets its own key;
  the reader prompt tells the reader to replace a footnote mark with the footnote's own text. Existing rows are re-keyed
  by a one-time pass (paced), then placed again.
- **Done when:** 0 power-steering values under another key; 0 values whose condition is only "※n".

### W-08. Table pages are read from the picture by both readers, row by row
- **Now:** on a typed page DeepSeek gets only the page's text layer (letters, no layout); Gemini looks at the page.
  On a grid (truck tyres: pressure changes with the load) the text version loses which number sits in which row, so
  the two disagree: 213 values, most of them tyre pressures.
- **Fix:** a page with a table (tyre / capacity / bulb tables) goes to DeepSeek as the one-page PDF (the same path as a
  scanned page), with the text layer added as help. Both readers answer each table row whole (size + load + pressure
  together). When the two readers still disagree, a third read (DeepSeek again on the picture) decides by majority;
  only a value all three read differently waits for a person.
- **Done when:** `second_read_disagrees` ≤ 20 after "Do the second reads".

### W-09. The same fluid spelled two ways agrees
- **Now:** "Toyota Genuine CVT Fluid TC or FE" vs "CVT Fluid TC", "e-Transaxle Fluid TE" vs "e-Axle Fluid TE" count as
  a disagreement.
- **Fix:** `secondReadMatch` compares fluids by type word + product code (TC, FE, TE, WS, LX, DW-1…): the same code of
  the same fluid type agrees; "A or B" agrees with A and with B.
- **Done when:** 0 second-read disagreements that differ only in spelling.

### W-10. "Front" and "Rear" are positions, not cars
- **Fix:** "Front" / "Rear" on washer, differential, tyre and brake figures become part of the item (front washer
  tank, rear differential), never a car condition. 83 values.
- **Done when:** 0 values waiting with "cannot tell which cars" for Front / Rear.

### W-11. Unknown lamp names
- **Fix:** every lamp name now waiting as `unknown_lamp` (50) is added to the bulb position list (both twins), each
  mapped to its position code.
- **Done when:** `unknown_lamp` is 0.

### W-12. "A person must choose" notes and the rest
- **Fix:** after W-01 … W-11 are live, the 48 `waits_note` + 15 `not_covered` + 8 `unknown_condition` values are
  re-counted; each left is written here with its own fix before the last step.

### W-13. The "page reader last ran N minutes ago" warning is a false alarm
- **Now:** the reader only wakes when there is work, so with nothing to read the card warns after 10 minutes
  (`ManualsHealthCard.tsx` "worker-stale").
- **Fix:** warn only when pages are queued or books are ready to decide and the reader has not run for 10 minutes.
- **Done when:** with no queued pages the card shows no reader line; with a queued page and no run for 10 minutes it
  does.

### W-14. Hard-to-read pages (last)
- After W-08 (picture read + third read), whatever is still unreadable goes to the owner on one screen: the page
  picture beside the value, Approve / Fix the value. Counted and written up after W-08 is live.

## 3. Build order

| Step | Findings | Why this order |
|---|---|---|
| A | W-01, W-13 | Decide-step rule + one screen line; biggest quick drop |
| B | W-02, W-03 | Cars first, so later placement has the right cars |
| C | W-04, W-05, W-06, W-07, W-10, W-11 | Placement / decide rules on the right cars |
| D | W-08, W-09 | Reading; then "Do the second reads" |
| E | W-12, W-14 | What is left |

After each step: "Re-check every book's cars" if placement changed → **Count again** → **Run on everything waiting**.

## 4. Done (whole plan)
- Dominion card "N waiting for you": a number under 100, each one a value no reader could make out.
- `mm_decide_count.by_code`: `cross_book` 0, `same_book` 0, `unknown_lamp` 0, `second_read_disagrees` ≤ 20.
- No car + key holds two live values without labels (count with `mm_spec_key_for`).
- Every approval has a run id; "Undo Roam's approvals from this run" still works on each step's run.

## 5. Status log
- **5 Dec, Rev 1:** plan written from live counts. Step A DSH prompt given.
- **5 Dec, Rev 2 (Claude review of DSH Step A):**
  - DSH built migration `20261205154803_mm_waiting_stepa_newer_book.sql` + paste + check, and the W-13 card fix.
  - R-A1 (fixed in the file): copies of one edition (same date + page count) decided for each other. Now they never do.
  - R-A2 (fixed in the file): a newer value was approved on "newer" alone, with no read proof, and before the cross-book
    test. Now the newer value still needs a second book / catalogue / agreeing second read. Check A-1 rewritten.
  - **Finding: live already does W-01.** An older book never holds a newer value back (G8-3), and a newer book
    already sets the older value aside (R3-08). With R-A1 + R-A2 fixed, the migration changes almost nothing, so it
    is **not shipped**. The `cross_book` values (42 in the first 400 live, every pair checked) are not old-vs-new
    disagreements:
    1. Tyre tables: one size with several pressures (light / full load, trim, 88H vs 84H) in BOTH books. The load and
       trim words are not read as conditions → **W-04 gains tyre load / trim / load-index words.**
    2. A book's value ticked on a car outside the book's dates (2026 Camry book on 2019 Camry cars, "built outside the
       book's dates") clashes with that car's own book → **new W-15.**
    3. Two copies of one edition read differently ("W16W 16 W" vs "16 W") → W-08 / W-09.
  - W-13 (card false alarm) is ready to ship on its own.

### W-15. A value on a car its book does not cover never clashes
- **Now:** a newer book's draft can carry cars built outside its dates (a 2026 Camry book ticked on 2019 Camry cars).
  Those cars then "disagree" with their own book and both wait as `cross_book`.
- **Fix:** in `mm_decide_classify` the claims a value makes are only for cars its book covers
  (`public.mm_manual_covers_car(book, car) IS NULL`); a car outside the book's dates is unticked by the placement step
  with the book's own reason.
- **Done when:** 0 `cross_book` values whose other book does not cover the car.

- **5 Dec, Rev 2 (cont.):** W-13 shipped alone as PR #31 (ManualsHealthCard only; DSH's setAsideText / CheckSpecsView /
  ManualsTab "later copy" wording NOT shipped, it describes the rejected rule). Step A migration + paste + check stay
  uncommitted, never to be committed. Step B (W-02, W-03, W-15) DSH prompt given.
- **5 Dec, Rev 3 (Claude review of DSH Step B, migration `20261205161712_mm_waiting_stepb_cars.sql`):**
  - Base checked: the rebuilt `mm_decide_classify` / `mm_decide_apply_book` start from exactly the live code (md5 match).
  - R-B1 (fixed): a new car copied EVERYTHING from another car — tank, weights, oil/coolant, tyres, trim codes, the
    owner's powertrain confirmation, proof stamps. Now only the family identity is copied; all figures/stamps blank.
  - R-B2 (fixed): a "4WD" / "manual" word names no engine, but the new car took the first car's engine. Now nothing is
    added when the book's cars have more than one engine, or when a covered car has that field blank (it may already
    be that version). Order-independent (cars before the pass).
  - R-B3 (fixed): turbo took another model's engine when the book lists none; diesel/petrol and page-size versions
    copied the other car's engine code/size. Now only what the book prints.
  - R-B4 (fixed): the page-size version copied a just-added car and was refused as a duplicate (engine size is not
    part of the catalogue identity). Now built from the book's own cars first.
  - Check fixes: fixture book blanked two required columns (would have failed on live); the result said PASSED when
    nothing ran (now "DID NOT RUN"); B-3 shared a model with B-1/B-2; added B-6 + R-B1 checks.
  - Verified on a local copy rebuilt from all 525 migrations: STEP B CHECK PASSED (34 checks, rolled back clean);
    Step 5b and 5c checks still pass. W-15 untick on live today: 30 car links, 15 values, 1 book (Camry) — small.
  - Live target today (read-only): ~247 values in 11 models wait for a missing version (Fit 131, Pixis Van turbo 25,
    Dyna petrol 22, Vitz 21 …). **Fit's 4WD / manual versions stay waiting under R-B2**: Fit books cover cars with
    several engines and print "4WD" without saying which engine. They need the book's own version table read (Step D).
    Some Fit "missing versions" are tyre sizes and "0.44 L" read as versions (a reading bug, Step C/D).
  - Not shipped (plan rule: everything ships together at the end).
  - Step C DSH prompt given (W-04 incl. tyre load / trim / load-index labels, W-05, W-06, W-07, W-10, W-11).
- **5 Dec, Rev 4 (Claude review of DSH Step C, migration `20261205165620_mm_waiting_stepc_placement.sql`):**
  - R-C1 (fixed): the two wrong-car removers (`private.mm_wrong_car_remove`, `private.mm_wrong_car_remove_book`) were
    not rebuilt. Once Step C adds the label to the tyre / bulb / option unique keys, their tyre put-back named an
    ON CONFLICT target no index matches (a run-time error), and they matched rows without the label (could take off
    or overwrite the other labelled figure). Rebuilt in section 14b with the label from the car's own approval line.
  - R-C2 (fixed): the printed "Interior lamp" moved from the room lamp to a new "interior lamp" position. 9 approved
    values on 12 cars already hold it under the room lamp, so the next approval would show the same lamp twice. It
    stays the room lamp; only the bare group words "Interior" / "Interior LED lamp" use the new position.
  - R-C3 (fixed): "Room lamp — Vanity light" (1 approved car) went from the vanity lamp to the room lamp. A "Room lamp"
    heading is now as weak as "Interior": the lamp named after it wins. Same rule in the database and both code copies.
  - Old Step 4b check updated for the new rule (a bare "Interior" row is now a lamp, on purpose, W-11).
  - Verified on a local copy rebuilt from all 526 migrations: Step C check PASSED (C-1..C-9), Step B, 5b, 5c still
    pass; code tests 221 + 628 pass; server bundle rebuilt. Live read-only: no other approved lamp changes position;
    the new lamp names give a place to ~120 waiting car links (Interior LED 25, heater panel 25, Interior 21, cargo 10 …).
  - Paste file rebuilt (header + migration + logbook line, matches). Not shipped (plan rule).
- **5 Dec, Step D prompt given** (W-08, W-09 + Fit versions). Live read-only before it: 224 `second_read_disagrees`
  (bulb 109, tyre 77, fluid 27, battery 9, fuel 2). Most are not real: the second reader is compared with another row
  of the same table (another tyre size, the base battery instead of "with door mirror turn signal"), the same bulb is
  written two ways (`watts` vs `wattage_w`, "55/60" vs "60/55", the legend letter "B"), or the other reader printed no
  row at all (counted as a disagreement). Fit books: 366 `not_sure` (fluid 206, bulb 84, tyre 40 …) because every Fit
  car in the catalogue is 2WD; tyre sizes ("175/65R15 84S") and "including 0.40 L reserve tank" sit in applies_to.
  Step D items D-1 … D-6 are in the prompt.
- **5 Dec, Rev 5 (Claude review of DSH Step D, migration `20261205173020_mm_waiting_stepd_reading.sql`):**
  - R-D1 (fixed): the migration did not load at all (an unescaped quote in a comment); DSH never ran it. Also an
    ambiguous name (`t`) inside the rebuilt car adder broke Step B's own check. Both fixed.
  - R-D2 (fixed): "same oil, two spellings" needed a type word in the text, so oil-grade rows ("Honda Genuine ULTRA
    NEXT" vs "Honda純正 ULTRA NEXT", "API SN/RC … certified oil" vs "API SN/RC …") still disagreed. The item's own
    key now says which fluid it is.
  - R-D3 (fixed): one shared code agreed even when the two reads print different viscosities ("SP 0W-20" vs "SP 0W-16").
  - R-D4 (fixed): the edge copy of the label rule kept "rear" on a rear differential (and other non-tyre items) while
    the database drops it (Step C W-10), so the second read would call those rows "not found". Edge and database now
    give the same label and remark on 20 live examples.
  - R-D5 (fixed): "(incl. 0.44L reserve tank)" was not read as a refill note (only "including" was).
  - Check fixture fixed: its version table printed only the 4WD row, which stops the book covering its own 2WD cars;
    a real book lists every version.
  - Verified on a local copy rebuilt from all 527 migrations: Step D PASSED (D-2..D-6), Step C, B, 5b, 5c still pass;
    server tests 151 pass (the 12 that fail need a live database for spend limits and fail the same on the last
    commit); vitest 221 + 628; bundle built; migration validator OK; paste file rebuilt and matches.
  - **Open (Step E): D-5 does nothing on live yet.** Only 1 of 582 books holds a saved version table (0 of 21 Honda
    books), so no 4WD / manual Fit car can be added until each book's version page is read. Step E needs a paced pass
    that finds and reads that page per book (measure on 3 books first; check one Fit book prints 型式 rows at all).
  - The 224 old second reads were matched by the old rule; under Step D they go to a third read (paced, guarded).
  - Not shipped (plan rule).
- **5 Dec, Step E prompt given:** E-1 a paced version-page read per book (fills `type_codes` so D-5 can add the
  4WD / manual cars; a book that prints none is stamped and never re-read); E-2 (W-14) the existing check screen shows
  all three reads beside the page picture with Approve / Fix, plus a "Hard to read" list. W-12 (the 48 + 15 + 8
  leftovers) is re-counted by Claude after everything is live: the full count is too heavy to run on live today
  (statement timeout), and the new rules change the answer.
- **5 Dec, Rev 6 (Claude review of DSH Step E, migration `20261205180408_mm_waiting_stepe_versions.sql`):**
  - R-E1 (fixed): the "Hard to read" list asked the full screen-sentence decision (`mm_decide_spec_row`, which timed
    out on live today) up to 360 times per opening. It now asks the worker's own classify for each row.
  - R-E2 (fixed): the version pass ran even with Roam's rule switched off, and it adds cars. It now follows the switch.
  - R-E3 (fixed): nothing woke the worker for a book still to look at, so the pass only rode the 9-minute heartbeat
    (days for 582 books). The worker now wakes every minute while such a book is left (switch on).
  - R-E4 (fixed): the page finder looked at marked spec pages, the read pages and the first 12 pages, then stamped the
    book "prints none" for good. Japanese books keep 主要諸元 at the back beside the capacity table, so the pages the
    book's own figures came from (and their neighbours) are now tried first.
  - Two more unescaped quotes in comments fixed (the file would not have loaded on live).
  - Verified on a local copy rebuilt from all 528 migrations: Step E PASSED, Step D, C, B, 5b, 5c still pass; server
    tests 142 + versions 13 pass; admin vitest 643 + tsc clean; bundle built; validator OK; paste file matches.
  - All five steps are built. Go-live order (Claude, on the owner's go): paste B → C → D → E SQL, merge so the edge
    redeploys (incl. maintenance-manual-worker and PR #31), then the 3-book version measurement (one Fit 2013–2020 +
    one Toyota), "Re-check every book's cars", Count again, Run on everything waiting, Do the second reads; then
    re-count W-12.
