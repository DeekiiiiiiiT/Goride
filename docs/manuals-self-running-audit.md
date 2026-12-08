# Manuals — "upload a book and walk away"

**Rev 3 — 4 Dec 2026 ~03:30 UTC. Short version.** The full history (steps 1–4e, every review fix, every number) was
cut from this file on 4 Dec at the owner's request. A copy of the long file is kept outside the repo at
`C:/Roam/Goride-bu25-deploy/docs/manuals-self-running-audit.FULL-HISTORY-4dec.md`.

## 0. Start here (new chat)

**Goal.** The owner uploads maker manuals (owner's manuals, maintenance notes) in Dominion → Vehicles → car library.
Roam reads every page, puts each figure on the right cars, and puts it live by itself. It stops only for real problems.
The owner said on 3 Dec: "i should just upload a manual and my app can literally handle it".

**Rule (owner): the maker's book is the only source of truth.** A value waits only because (1) the page may have been
read wrong, or (2) it is unclear which car it is for. It never waits because Roam doubts the maker. Roam's normal
ranges never overrule a book.

**Plan F — the final checker (8 Dec 2026, owner: "i wont be confirming anything, you have to do it").**
- **Why.** 1,999 values wait in 388 books (live, 8 Dec ~00:40 UTC).
  - 1,528 have cars ticked. 1,491 of those have no note: plain fluid, bulb, tyre, battery and fuel values that never got
    a second read.
  - 471 have no car ticked:
    - about 130: the book prints another figure for this car;
    - 121: the book covers none of these cars;
    - 86: manual-gearbox, turbo or gasoline versions the fleet doesn't run;
    - about 40: brand-only lines or repeats;
    - 19: outside the book's years (1 book).
- **What made it possible.** Plan T (live 7 Dec) stores each waiting value's exact printed line plus English
  (`printed_text`, `printed_text_en`). Plain values match their line exactly.
- **The pass.**
  - Lives in `maintenance_manual_final.ts`, in the worker, after `decideSelfBooks`.
  - Runs only with the switch on, at most 30 s and 3 books a run.
  - Every action goes into one decide run, so `mm_decide_undo` reverts it.
  - The first rule that fires decides:
    1. The book's words match the value and the cars are ticked → approve ("book words match").
    2. One printed line was split into two values (the Honda Fit fuel case) → keep the main value, put the other in
       `also`, close the twin as `duplicate`.
    3. The line holds exactly one differing candidate (ETB22 → ETBE22) → fix to the printed figure, then approve.
    4. Not for the fleet's cars (none in scope, no MT / turbo / gasoline version, outside the years) → close as `no_car`.
       Brand-only lines and repeats → close as `duplicate`.
    5. Needs judgment (label picks, reads that disagree) → one Gemini call per page, with the picture, the English page
       and the page's waiting values. A fix or a label must appear in the printed words, or the answer is dropped.
    6. Still unclear after 2 judge tries → close as `other` ("the book is unclear here"). Never waits for the owner.
- **Safety.**
  - Dry mode first: `final_check = "dry"` writes to `mm_final_log` and changes no values. Claude reviews at least 50
    decisions against the English line, then switches it on.
  - Never call `mm_decide_classify` or `mm_decide_reasons` in bulk on live. On 8 Dec, 60 rows timed out and 8 rows
    dropped the connection.
- **Ships with it.** Check page: Original / English tabs on the page panel; approved and closed cards say why.
- **Status 8 Dec 04:30 UTC — LIVE and ON.** DB: `20261208010956_mm_final_check`, `20261208015852_mm_final_skip_set_aside`. Worker: PRs #46–#51. Gate clause applied after deploy. Switch `final_check` = **on**.
  Real "Needs checking" = drafts with `set_aside_kind IS NULL`: 1,064 at start (935 more already set aside), 656 at 04:28 UTC, ~300/hour.
  Fixed after reading ~150 dry/live decisions against the printed lines: set-aside values skipped; codes checked whole (HGF-2 vs HCF-2);
  lines naming gearbox/drive/turbo/drain/total/with/without/type/load or printing 2+ figures go to the judge; judge answers no longer
  dropped (tyre front/rear from the page headings, only changed fields checked, old-style sizes, newer-edition cars); refusals close
  with the writer's words; a fix on a value with no printed line needs two agreeing reads; dense pages asked 15 values at a time.
  Values closed "unclear" by guard bugs were reopened after each fix. `mm_final_undo` tested on a live run (3 approvals, 2 closes, 3 fixes restored).
- **10:34 UTC — Needs checking = 3**, all stuck at `final_tries` 2: two Corolla tyres used their last try on a first
  one-read proposal (never got the second read), and a bulb fix (5 → 21 W) hit `maintenance_manual_spec_row_once_per_book`
  because the book already has "Front turn signal 21 W". PR #53: the first proposal never uses the last try; a fix that
  copies another value closes as `duplicate`. The 3 were set back to `final_tries` 1 after the deploy.
- **10:54 UTC — Needs checking = 0.** Both tyres fixed by two agreeing reads (front 220, rear 210 kPa) and approved;
  the 5 W turn-signal copy closed as duplicate. Plan F done; new books go through the same pass.
- **Wording (8 Dec):** the "no car" close said "a version the fleet's catalogue doesn't have". The check is against
  **Dominion's car catalogue** (`vehicle_catalog`), never Roam Fleet. Reworded in code and on the 209 saved values (+418 log rows).

**Plan G — what Plan F left (8 Dec 2026, found by reading every closed group on live):**
- **G1 — service-schedule rules never checked.** 61 of the 64 books still "waiting" hold 185 draft rules in
  `maintenance_task_templates` (152 plain, e.g. Engine oil 20,000 km / 12 months; 33 with a note: "No Roam part type
  matched Tyre rotation", "another row names Engine oil (turbo)", "page hard to read"). Only 27 manual rules are live.
  `mm_book_status_refresh` keeps a book waiting while any rule is draft, so the hourly sweep can't move them. Fix: the
  final checker gets a rules pass (same rules as values: printed words match → approve; condition lines → judge; part
  type missing → pick by the printed name; closes are undoable).
- **G2 — versions missing from Dominion's catalogue (~200 of the 282 "no car" closes).** The books print versions the
  catalogue lacks: old Pixis Van 2011–21 turbo (catalogue has only non-turbo KF; 30 values), Dyna/Toyoace 2014 gasoline
  (catalogue diesel N04C only; 19+), Honda Fit / Fit Hybrid generations and manual-gearbox cars (Honda books print no
  型式, so the version adder never ran; ~130), Corolla 2021 manual (9). Owner rule 5 Dec: Roam adds missing versions
  from the book itself. Fix: add those versions from the books' own spec pages, then reopen the closed values so the
  checker ticks the new cars. Stay closed: C-HR 2018 US edition (29, catalogue is JP), Camry 2026 (19, no car in its years).
- **G3 — ~30 of the 138 "unclear" closes were wrong.** 13 hit a database check, not the book
  (`catalog_spec_value_evidence_needed`: the approve writer wrote no evidence link; Coaster bulbs, Probox tyres);
  ~17 are true alternatives the writer refuses (rear differential standard vs wide body 3.1/3.25 and 3.35/3.55 on
  HiAce/Regius Ace; front vs centre/rear room lamp 5/8 W on Noah/Voxy). Fix the writer, then reopen those values.
  The other ~108 closes read correctly (judge reasons match the page).

**Plan G — built and live (8 Dec 2026, PR #55, main b0d51b610):**
- Migrations `20261208111047_mm_final_plan_g` (G3 writer fixes, rule/car RPCs, undo functions) and
  `20261208112005_mm_final_plan_g_wake` (worker wakes for waiting rules / books with versions to add) applied on live.
- Worker passes: `maintenance_manual_final_rules.ts` (switch `final_rules`) and `maintenance_manual_final_cars.ts`
  (switch `final_cars`), both default **dry**. Edge deploy green 11:43 UTC.
- G3 data, done by hand after the migration: 13 `evidence_needed` values + 10 wide-body differential values reopened;
  room lamps re-keyed by the book's own line ("Room lamp — center/rear" 8 W, "Room lamp — front" 5 W) on Voxy 2016/
  2017/2019, Noah 2017/2020, Land Cruiser 70 2023/2026; 3 true copies set to `duplicate`. Result: 26 of 27 approved by
  the Plan F checker within minutes; the Coaster 2023 "side marker" value closed (book prints clearance lamp).
- Reader slip found and fixed: 11 bulb values (Coaster 2018, Passo 2022, HiAce Wagon 2016) carried `bulb_ref` "LED"
  on ordinary bulbs with watts (`is_led` false; book prints 21 / 16 / 5 W). `bulb_ref` removed on the values and blanked
  on the 40 `vehicle_bulb` rows.
- G2 finding from the first dry runs: the old Pixis Van (2011–21) values say "Except turbo" (non-turbo). The catalogue's
  non-turbo 5MT van has no `engine_type`, and there is no non-turbo automatic, so nothing places them and the version
  finder proposes nothing. Honda books print no 型式, so the finder has no code to build from either.
- Correction (same day): all 8 old Pixis Van versions ARE in the catalogue (turbo / non-turbo × 4AT / 5MT × FR / 4WD)
  and the placer ticks "Except turbo" correctly (tested). The 30 values were closed by a stale placement note ("the
  cars this book covers have no turbo version") written before the turbo vans were added. Reopened and queued in
  `mm_replace_book_todo` (10 books). The rest of "no car" are real gaps: Fit 2013–20 manual, Corolla 2019+ manual,
  Dyna/Toyoace gasoline, Fit Hybrid RS; Camry 2026 and C-HR US stay closed.
- Rules dry run reviewed (41 decisions): approvals match the printed tables (diesel HiAce oil 20,000 km / 12 months,
  Pixis turbo oil 5,000 km / 6 months), the judge caught a 2-year line that is power steering oil, not coolant, and
  held a 10,000 km gearbox-oil figure for a second read. `final_rules` switched **on** ~11:47 UTC.
- First live runs found `maintenance_manual_approve` takes only `draft` rules: 5 `needs_checking` rules "did not go
  live" and 3 were closed as unclear. Migration `20261208115310_mm_approve_named_needs_checking` (rules named by id are
  approved from `draft` or `needs_checking`; archived rules never) applied on live; the 5 were set back to draft.
  `mm_final_rule_undo` tested on run db0b231b (4 approvals → draft, the checker re-approves them).
- Second live problem (~11:55–12:05 UTC, rules paused to dry): editions of one book (HiAce 2018–2024, Hilux 2018–2023,
  Pixis Van, Regius Ace) print the same schedule. Once one edition's rule is live, `trg_mtt_overlap_guard_before` turns
  every other edition's copy to `needs_checking`, so approvals "did not go live", and each approval's share step made
  a sibling-family copy (17 loop copies, archived with a note). Fix: `mm_final_rule_live_twin(rule)` (migration
  `20261208120528`) returns the live rule the guard would clash with and whether every figure is equal; the rules
  pass closes a same-figure copy as duplicate ("The same rule is already live from …") and gives a different-figure
  twin one more read before closing it with the live rule's book named. One-time run 106cf34d closed 68 copies.
- Pixis Van 2017 live "Engine oil" 10,000 km / 6 months had no remark, so turbo vans got it and the book's turbo row
  (5,000 km / 6 months) could never go live. Renamed "Engine oil (except turbo)" (applies_to "Except turbo").
- After the clean-up: 105 rules waiting (from 185), 0 `needs_checking`, 56 books waiting (from 64).

**Where we are (6 Dec, 18:20 UTC) — Batch C LIVE, check due after 02:15 UTC 7 Dec (9:15 pm Jamaica 6 Dec):**
- Batch C (C1–C5 + T/M, §2 "Batch C") is built, tested and LIVE. Code lives ONLY in `C:/Roam/Goride-vfix`, branch
  `fix/version-pass-no-whole-book` (last commit b19375acd). Not on main: a server deploy from main would undo it.
- Running by itself: the worker re-reads the model-code page of 473 books (~1 a minute, ~8 h from 18:15 UTC).
- Waiting values: 483 at start → 413 at 18:16 UTC.
- **Next (in this order):**
  1. Read-only check that the re-read finished: `select count(*) from maintenance_manual where doc_type in
     ('owners_manual','schedule') and status in ('waiting_check','checked') and version_rows_checked_at is null` → ~0.
     How many found rows; how many cars got `vehicle_catalog.book_details`.
  2. Recount the waiting set (status draft, no cars, set_aside_kind null, note "Choose the right one." or "Choose the
     cars."). Group what is left by reason; anything not a genuine reading doubt is the next fix.
  3. Coaster check: GDB120 (super long) coolant options only super-long-frame figures; GDB100 only short. Coaster books'
     `version_rows_found` > 0.
  4. HiAce 2020: standard and wide rear-diff figures both on its cars, each labelled.
  5. Ask the owner before putting the branch on main (owner phrasebook: never push/PR/merge unless told).
- Traps: my live SQL may be refused unless the owner says "you paste the sql"; queue inserts need DISTINCT ON
  (not DISTINCT + clock_timestamp); Bash heredocs strip backslashes in regex — use the Edit tool or String.raw.

**Check of 7 Dec ~05:10 UTC (read-only, Claude):**
- Re-read done: 579 of 582 books stamped (last 02:23 UTC); not stamped: Aqua 2026 ×2 (445cbe26, 982b8698) and Dyna 2014
  (e7e6bf90) — the known "drops out after 3 tries" item. 784 rows found in 320 books; 52 cars carry `book_details`.
- Waiting 413 → **302** (279 "Choose the right one", 23 "Choose the cars."). ~182 of the 279 are NOT reading doubts: the
  book labels each figure (5AT / 6MT / CVT, with / without door-mirror turn signal, heater / cold-climate / power heater)
  but those words are not turned into labelled options, so two figures land on one car. Next fix.
- **Coaster check FAILED.** Coaster 2024 and 2026 books found 0 model-code rows. The 2026 book's ACTIVE coolant figures
  "Short frame" 17.9 / 18.6 / 19.6 and "Long frame" 18.3 / 23.4 sit on all five GDB100–GDB120 cars; C2 never took them
  off. The cars themselves do carry the frame words (GDB120 "super long frame", GDB100 "short frame").
- **Worker decide stuck 18:31 UTC 6 Dec → fixed ~05:20 UTC 7 Dec.** Self-decide re-ran HiAce 2018 (1c3e2f97) every
  minute: `private.mm_decide_apply_book` hit its 20 s cut after ~18 values with 0 approved and restarted the book from the
  first value next call, so the book never finished and the 189-book decide queue never moved (no rule approval after
  18:42 UTC). Fix `20261207051256_mm_decide_resume_book.sql`: a cut book keeps a resume point
  (`private.mm_decide_book_cursor`) and the next call carries on after it, skipping the Step B / C car passes. Tested on
  live in a rolled-back transaction, then applied by Claude on the owner's word ("fix the worker"), logbook line in
  (`docs/manuals_decide_resume_LIVE_apply.sql`). Branch `fix/decide-resume` (worktree `C:/Roam/Goride-decidefix`), not pushed.
  Queue 189 → 185 in the first 2 minutes.
- **Coaster fixed ~05:33 UTC 7 Dec.** Real cause: C2 (`public.mm_book_words_wrong_car_remove`) failed on EVERY call —
  `SELECT DISTINCT p.v … ORDER BY length(p.v)` is refused by Postgres. 15 Coaster + 3 Probox car matches sat in
  `maintenance_manual_car_match` with that error after 5 tries. Fix `20261207053140_mm_book_words_wrong_car_fix_order.sql`
  (distinct first, then sort); the paste file `docs/manuals_c2_fix_order_LIVE_apply.sql` also resets those 18 car matches.
  Tested on live in a rolled-back transaction (short/long off GDB120, super long stays; super long off GDB100, short
  stays), then applied by Claude on the owner's word ("fix Coaster"). Result: 110 wrong-frame figures off 17 cars
  (Coaster GDB/XZB, Probox "Wagon" tyre figures off the vans); queue empty. Coaster 2026 coolant: GDB120 only super-long
  17.9 / 23.6, GDB100 only short 17.9 / 18.6 / 19.6. Coaster check PASSES.
- **Labelled-option waits, round 1 (~05:46 UTC 7 Dec, owner: "fix those").** The clash key folded "with X" and
  "without X" into one ("with heater, without power heater" = "without heater, with power heater"). `specLabelKey`
  (TS) and `private.mm_label_key` (SQL, `20261207054552_mm_label_key_negation.sql`) now keep a word after
  without / except / no / not / non as `!word`, inside its own part of the label (parts end at , ; : and brackets).
  Worker + fleet-ops deployed from the worktree; 89 books placed again. Waiting **302 → 260**.
- **Round 2 (~06:50 UTC 7 Dec).** Most of the rest were not label problems: the book prints a named figure ("Diesel,
  JASO DL-1" 0W-30, "Gasoline" 0W-20) AND a plain one with no words (the page heading the reader dropped), and the plain
  one lands on every car. New rule in `resolveDraftClashes`: when one figure names something the catalogue PROVES the car
  is (`conditionProvesCar` in `specCondition.ts`: every narrow word met, no option word, no "except" phrase), a plain figure
  with no words gives up that car with the note "The book prints this figure with no words beside it…" (it stays in the
  book, like the brand-only oil line). Two plain figures, or a named one the car can't be proven to be, still wait.
  Tests: 525 passed. Deployed worker + fleet-ops; 80 books placed again.
- **Worker never woke for re-place work (found 06:47 UTC 7 Dec).** The cron gate `private.invoke_maintenance_manual_worker`
  never looked at `mm_replace_book_todo`, so a quiet library placed only 2 books per 9-minute heartbeat (80 books ≈ 6 h).
  Fix `20261207064805_mm_wake_worker_to_replace.sql` (same filter as `mm_replace_books_next`), applied by Claude with
  logbook line (`docs/manuals_wake_worker_to_replace_LIVE_apply.sql`). Queue 80 → 70 in the next 4 minutes.
- **Result 07:28 UTC 7 Dec:** re-place queue empty, 0 failures. Waiting **260 → 185** (162 "Choose the right one", 23
  "Choose the cars."); 34 plain figures gave way. HiAce 2018 / Van 2016 oil: 0W-20 on the petrol vans only, 0W-30 on the
  diesel vans only. What is left is mostly coolant (58), diff oil (25) and gearbox fluid (21) tables whose words Roam does
  not turn into options yet (cold climate, LSD, engine codes) — next round if wanted.
- **Round 3 (~12:49 UTC 7 Dec, owner: "do those").** Looked at every coolant / diff / gearbox wait (~110):
  - FIXED: a word printed again in another part of the label now counts again (`specLabelKey` + SQL
    `20261207124814_mm_label_key_count_parts.sql`, paste copy `docs/manuals_label_key_count_parts_LIVE_apply.sql`).
    Coaster 2018 p328 prints 23 L "With heater, cold-climate vehicle with power heater" and 22 L "Cold-climate vehicle
    with power heater" (p370 confirms: 22 L = no heater mechanism); they were one key. Tested on live (rolled back) —
    same output as TS; 526 tests pass; worker + fleet-ops deployed; 63 books placed again.
  - NOT fixed, on purpose — HiAce / Regius diff "without LSD, FR, wide body" vs "… standard body": a "without X"
    figure gets no stored label (`specLabelFor` returns null when the last option is negated), so both figures would land
    on one car under one identity. Fixing it means giving "without X" figures a stored label, which changes the label of
    ~100 already-approved figures ("Rear differential, without LSD, FR, standard" on 8 cars, "Without rear wiper",
    "Except cold climate …") and their second-read matching. Too risky for ~20 values.
  - Real reading doubts, left for a person: Land Cruiser 2022 prints two "Gasoline" coolant figures (14.6 / 12.4) with
    no other words; Probox 2012 gearbox page lost its AT / MT words (2NZ-FE 6.8 / 5.6 / 1.9); Noah "concentration 30 % /
    50 %" rows are a mis-read of the rear-AC table (the right 5.5 / 6.6 are already approved under "with / without rear
    auto air conditioner"); Honda Fit "5AT" is not a gearbox word Roam knows.
- **Empty books (13:08 UTC 7 Dec, owner: "fix the empty books").** The library card said 389 books waiting; 93 had no
  value left and no open rule — `private.mm_book_status_refresh` only runs at the end of a decide pass, and these books
  never went through one after their last value settled (never `checked_at`). Ran the refresh on every waiting book
  (389 → 296), and added `public.mm_book_status_sweep()` + hourly cron `mm-book-status-sweep` (`17 * * * *`),
  migration `20261207130849_mm_book_status_sweep.sql`, paste copy `docs/manuals_book_status_sweep_LIVE_apply.sql`.
  13 more books stay waiting correctly: they still have maintenance-schedule rules to check.
- **"Held" values (~850 on cars, not approved) — looked at, NOT fixed.** They are not spelling differences. No row
  has three readings that agree: ~330 have no second read (samples: `cross_book` — another edition prints a different
  tyre pressure — or `same_book` — the book prints two low-beam bulbs, D4S HID and H11 halogen, for different grades);
  the rest have checker reads that found nothing on the page (big tyre / bulb tables: the Regius 2011 tyre table gives
  325–400 kPa by load; the second reader says 450 for every row, the third finds nothing). Approving them would mean
  trusting one reading. The card's reason counts (1,022 / 369 / 133) are the 6 Dec 11:13 snapshot — a full recount
  froze prod on 6 Dec, so it was not re-run.
- **Checker readers improved (~13:40 UTC 7 Dec, owner: "improve readers").** `secondReadMatch` found "the same row" in
  the checker's answer only when the row's words matched letter for letter after tidying, so the same tyre / bulb row
  printed in another order ("Super GL long van (light load)" for "Long van, Super GL, light load") came back "found
  nothing". It now also accepts the same words in any order (the clash check's word key); different words still never
  match. Test added; 527 pass; worker + fleet-ops deployed. Many old checker answers were also from 4 Dec, before the
  like-with-like rule (the "450 kPa on every row" answers). The 509 held values whose checker had not agreed were
  copied to `private.mm_reread_backup_20261207` (id, second_read, third_read), their checker answers cleared, and their
  149 books queued to decide again: each page is read again by the other reader (then DeepSeek on the picture if still
  unsure). ~181 pages × up to 2 reads ≈ under $1, inside the daily caps.
- **Checker asked by row (7 Dec, afternoon).** The word-order fix alone did not help: of the first 70 re-read, 67
  still came back "found nothing" (big HiAce tyre tables, one-line-per-fitting lamp lists), because the checker reads
  the whole page from scratch and writes rows in its own words. Now the checker is handed the page's rows by their
  own printed words, numbered, and asked what the page prints for each (`maintenance_manual_check_rows.ts`). It is
  never shown Roam's figure (only a tyre's size, which names the table row), so it cannot just agree; each answer
  comes back under its row number, so nothing is matched by words. Tests added; 530 pass; worker + fleet-ops deployed
  from the worktree. The 98 backup rows the old question had re-read with "nothing" or a different figure were
  cleared again and their 22 books queued; the other 408 had not been re-read yet and get the new question directly.
  First 66 answers: 17 agree (13 approved at once), 19 "not printed" (was 67 of 70), 30 "different". Of the
  30, most were Roam's compare, not the page: a van size with no aspect ratio ("165R13") was never read as a size; a
  Japanese bulb printed as volts + watts ("12V-5W") was taken as a bulb number; "Transmission fluid" was answered with
  its amount. Fixed (round 2): `tyreCompareKey` reads "165R13", `bulbParts` drops the volts, the row question
  asks a non-amount key for its name. 532 pass; deployed; the 31 "different" rows cleared and their 9 books queued.
  "Not printed" rows go on to the third read (DeepSeek on the page picture, same row question), which is where the
  HiAce 2021 p.492 tyre table (16 rows, all "not printed" by the text read) should settle.
- **Third read never asked (7 Dec).** After round 2, 118 rows had their new check (47 agree, 38 approved; 18
  different; 53 not printed) but no third read had run: the decide pass marks the book decided, which takes it off the
  queue, and the third read can only be asked by the NEXT pass. Fixed: a pass that read something and still owes reads
  puts its book back on the queue once (`requeueBook`; a pass that read nothing never re-queues, and the third read is
  the last, so it ends). Test added; 533 pass; deployed. The 23 books already stranded were queued by hand.
- **Check 14:48 UTC (DB clock) 7 Dec:** 62 of the 509 held values now approved by the checkers; values waiting
  1,333 → 1,265; books waiting 296 → 291; 91 values owe their picture read and are queued; no book decided twice
  (no re-queue loop). The queue refills from approvals ("approved in …" wakes the same car`s other books), as expected.
  Left: the remaining ~390 backup rows get the row question as their books come up; recount after the queue drains.
- **Code review before merge (7 Dec):** 7 findings, all fixed: a tyre answer with no pressure of its own no longer
  counts as agreeing (the size was handed to the checker); a page with more than 60 waiting rows is asked in parts;
  a frozen plain figure stays in the clash; empty label keys never match; an empty remark falls back to the label;
  watts in brackets are kept. Tests: manuals 536, vehicle-catalog-core 221. Worker + fleet-ops redeployed.
- Left on purpose: door-mirror lamp words (8 values) — changing the late-words list would move ~270 tyre / fluid values.

**Before (5 Dec):** steps 1 to 8 done; **R9** (one book reader for every maker, §4) in progress: R9-1 and R9-2 LIVE; **R9-3 LIVE**; **R9-4 LIVE** (book health: "N problems" + "Has problems"); **refusing non-manual uploads LIVE** (NM-01 scan fix by Claude; 3 Hilux navigation books removed); then everything to main (§5 "Last step").

**How we work:**
1. Claude writes the plan in this file.
2. Claude gives the owner a paste-ready DSH (DeepSeek Harness) prompt. Claude never messages DSH.
3. DSH builds.
4. Claude reviews and fixes, runs the tests, copies the server files into the deploy copy
   `C:/Roam/Goride-bu25-deploy`, and rebuilds the bundle.
5. Claude gives the owner the paste and deploy steps, in order.
6. The owner pastes the SQL and deploys.
7. Claude checks live with read-only SQL.

Replies to the owner are short and plain (the owner is not a coder).

## 1. What is live now

**Pipeline**
1. Upload.
2. Page jobs.
3. First read: DeepSeek, with Gemini as fallback.
4. Draft rows.
5. Placement on cars: conditions, options, bulb positions.
6. The decide step.
7. Approve, through `maintenance_manual_spec_approve` only.

**The decide rule (`mm_decide_classify`)**
- A waiting value goes live when one of these holds:
  - another book prints the same figure for the car;
  - the catalogue already holds it;
  - a **second reader** (the other AI) reads the same page the same way (Step 4e).
- A reader disagreement waits for a person.
- Every approval is stamped with a run id and can be undone per run ("Undo Roam's approvals from this run").

**Switch:** ON ("On — Roam may approve proved values"). With it on, a newly uploaded book is decided by the worker by
itself, including its second reads.

**Dominion buttons** (Roam's rule card). Use these exact names:
- **"See what Roam would approve"**: the dry run. It shows as **"Count again"** only after a count has finished. The page
  also starts a count when it opens, and that disables the buttons for about 2–3 minutes.
- **"Run on everything waiting"**: decides every waiting value. About 15 minutes; keep the tab open.
- **"Do the second reads"**: reads again every page that needs a second reader. Fast now.

**Library, 4 Dec 03:20 UTC**
- 563 books.
- 15,282 values live, 14,971 of them approved by the rule.
- 3,092 waiting, 42 rejected.

**Why the waiting values wait** (count of 4 Dec 02:40, before the R4e-04 re-read):

| Reason | Count | Notes |
|---|---|---|
| A newer edition covers the car | 1,154 | By design: the older book's value is set aside |
| Stored as unsure | 1,126 | Mostly cars the catalogue lacks or has with an empty field. This is Step 5 |
| Another book disagrees (G8) | 248 | Shown as a pair on the check screen |
| This book gives one car two figures | 235 | |
| Roam does not know the condition word | 108 | "rear wiper" on tyre/fuel figures, "LSD" on a gearbox figure |
| Second read disagrees | ~132 after the re-read | Mostly real first-read mistakes the second read caught. See §3 |
| The note says a person must choose | 44 | |
| Unknown lamp | 29 | |
| The book does not cover its cars | 15 | |

**Second reads**
- Gemini reads the page again with `thinkingConfig: { thinkingLevel: "low" }`. The owner said on 4 Dec "we dont need a slow
  model just to read". That took a read from 20–45 s+ to about 4 s.
- The comparison is `secondReadMatch` in `supabase/functions/_fleet-server/maintenance_manual_decide.ts`:
  - a bulb is found by its position code and compared as bulb number + watts, the same way as `mm_bulb_value_text`;
  - a tyre is compared as size + pressure, without the load and speed letters.
- Agreement after the R4e-04 re-read: fluids 321/337, tyres 303/341, bulbs 163/239, fuel 45/46.

**Last runs, 4 Dec**
- `17d862c8`: Run on everything, 26 approved.
- `25d7d641`: second reads, 545 approved.
- `797da5aa`: re-read after R4e-04, 286 approved.

## 2. Still to deploy / check (do these first in a new chat)

**Batch C "the book is the law" (6 Dec): code done + tested in Goride-vfix (commits 83e24da3e … be5c8587c, branch
fix/version-pass-no-whole-book, local only, not on main). LIVE 6 Dec ~17:45 UTC: Claude ran the SQL and deployed
worker + fleet-ops on the owner's word.** Plan: `C:/Users/deeki/.claude/plans/nested-questing-sloth-of-57b3b547-8cf4-4b94-9254-5630dfef2d80.md`.
Starting point: 483 values (205 tables, 144 books) waited for the owner; Coaster GDB120 (super long) carried short/long
frame coolant options.
- **C1** model-code page read in full: body / grade columns, FR → 2WD, rows kept apart by body; a page with no saved copy
  never stamps "0 rows" (the book stays "not read"); 6 pages after the evidence page are read when the evidence page is
  empty. New `vehicle_catalog.book_details text[]` (+ manual id, page) written by `mm_book_details_write`, which also fills
  blank drive / gearbox / engine code (never `*_source = 'owner'`). Placement narrows by the book's words
  (`bookDetailNarrow`: most matching phrases wins; phrases every car carries tell nothing). Migration
  `20261206171240_mm_book_details_on_cars.sql`. Backfill script `scripts/manuals-save-version-pages.ts --save` cuts the
  1,741 missing one-page copies (473 books) to R2 — run from Claude's machine on 6 Dec.
- **C2** wrong figures off: the car-match pass removes an ACTIVE figure whose words name another frame of the same book
  (`mm_book_words_wrong_car_remove` → `private.mm_wrong_car_remove_book`, undoable). Migration `20261206172454`.
- **C3** two option words on one figure = one `printed_option` labelled with the book's words, never `?a+b`
  (migration `20261206172950`). **C3b**: "without … / except …" remarks are the book's own figure on every car the rest
  of the remark places, never a wait (TS only; SQL already reads them as the plain figure).
- **C4** reading slips: oil grade `0W-8` (one-digit) read as a grade (migration `20261206173415`); a brand-only oil line
  or a line with no figure gives up the car to the line with one; headlamp H11/HB4/9006/H7 = low, HB3/9005/H9 = high when
  the page has both.
- **C5** "Choose the right figure" shows a clash only when the book prints two DIFFERENT figures under the SAME words;
  "Choose the cars." rows still show. Server only (the card shows what the server sends).
- **Tests:** Deno manuals 519/519, vehicle-catalog-core 221/221, migration validator.
- **Go-live order:** owner pastes `docs/manuals_batch_c1_LIVE_apply.sql`, `_c2_`, `_c3_`, `_c4_` → Claude deploys
  `maintenance-manual-worker` and `fleet-ops` from Goride-vfix → owner pastes `docs/manuals_batch_c1_reset_LIVE_apply.sql`
  and `docs/manuals_batch_c3b_LIVE_apply.sql` (re-place queues). Optional check: `supabase/tests/mm_batch_c_CHECK.sql`
  (rolls back).
- **C4 T/M (LIVE 18:05 UTC):** a cut-off gearbox word ("T/M", "T車") puts the value on the second-read list
  (`mm_unsure_pages`); the second reader's line with the same figure and the gearbox in full gives its words
  (`mm_spec_words_fix`, migration `20261206180248`). All 9 Pixis Van values fixed ("T/M" was "Turbo" / "M/T").
- **Live state 18:16 UTC:** waiting 483 → 413; 1,741 page copies saved (0 failed); 473 books re-reading their
  model-code page (~1 a minute, ~8 h); re-place queue 109 books.
- **Queue SQL bug fixed:** `SELECT DISTINCT manual_id, clock_timestamp()` did not dedupe; paste files now use DISTINCT ON. Done check after go-live: recount the waiting set;
  Coaster GDB120 coolant only super-long figures, GDB100 only short; HiAce 2020 standard + wide both labelled.

**B4 "Choose the right figure" (6 Dec): server + SQL LIVE and tested on real books (save + undo, Coaster 2026 / HiAce Van 2020 / Prado 2019, all put back). Screens wait for main.**
- Server: `GET /maintenance-manuals/:id/tables-to-decide`, `POST /maintenance-manuals/:id/tables/decide`, `POST /maintenance-manuals/table-decisions/:id/undo` (`_fleet-server/maintenance_manual_tables.ts` + routes). fleet-ops deployed from Goride-vfix; the read works live.
- SQL: `supabase/migrations/20261206153920_mm_table_decide.sql` (table `private.mm_table_decision`, `mm_table_decide`, `mm_table_decide_undo`). **Owner pastes `docs/mm_b4_LIVE_apply.sql`** — saving a table fails until then.
- Screens (Dominion, Manuals): "N tables to decide" card on the book page → "Choose the right figure" page (page picture, figure cards with car chips, rose card for two no-words figures on one car, set aside, saved view with undo). Admin UI ships only when this branch reaches main.
- Checked: deno 9/9 tables tests, admin manuals 628/628, real books Coaster 2024/2026 read-only. Not checked in a browser (local dev server blocked).
- Test 16:00 UTC: undo returns every row exactly as before (11 rows, 1 value). Fix 051d636de: the page offers only cars `mm_manual_covers_car` accepts (HiAce Van 14 → 7). Saved screen now shows the server's real refusal reason.

1. **Deploy the worker.** The worker (`maintenance-manual-worker`, v56) was deployed about 01:00 UTC on 4 Dec, so it
   does **not** yet have:
   - low thinking for Gemini;
   - the R4e-04 comparison fix.

   Both are in the repo and in the deploy copy. Until it is deployed, a new upload's own second reads use the old slow,
   strict code. Owner command:
   `cd C:\Roam\Goride-bu25-deploy; npx supabase functions deploy maintenance-manual-worker --remote=csfllzzastacofsvcdsc --use-api --yes`
2. **Step 4e check file.** Paste `supabase/tests/mm_step4e_CHECK.sql`. Expect `STEP 4e CHECK PASSED (4e-1 .. 4e-10)`.
   It is not known whether this was already pasted; it is safe to run (it rolls back).
3. **3 values still need a second read** (1 book). The next "Do the second reads" press, or the worker, picks them up.
4. **Run `d421b828` is left open** (finished_at null) from the 504 on 4 Dec. It is harmless; leave it. Three older
   bulk runs from 3 Dec (`d59ceaba`, `6752ca04`, `3eafb21c`) are also open the same way; also harmless.

**Check of 4 Dec 11:12 UTC:** worker was still v56 (deployed 01:03 UTC). **Claude deployed it ~11:30 UTC on the owner's
word** (from the deploy copy) → item 1 done. Deploy copy has
both fixes (same `maintenance_manual_decide.ts` as the repo, `thinkingLevel: "low"` in the reader). 4e check file:
no trace on live (it rolls back), so it was handed to the owner to paste. No upload since 3 Dec 06:43 UTC; 1 book on
the second-read list.

**Toyota test 1 — Dyna / Toyoace 2014 (`e7e6bf90`), uploaded 11:33 UTC 4 Dec.** Placed on platform `cd59334a`
(Dyna/Toyoace/Dutro XZU605 N04C — all 3 catalogue cars have empty engine type + market → Step 5 case). 7 of 648 pages
read by 11:38, 33 draft values. **Never decided → R5-01.**

- **R5-01 (bug): a new upload is read but never decided.** The minute cron only wakes the worker for pages, car matches
  or stuck uploads, so the decide step ran once (in the call that read the last page). In that call
  `mm_decide_books_ready` gave the 2 OLDEST-read books first; 81 older books were ready, so the new book was skipped.
  **Fix:** `supabase/migrations/20261204114613_mm_wake_worker_to_decide.sql` — the cron also wakes the worker while
  the switch is on and a book is ready; newest-read book first (second-read books keep their order after it). Checked
  read-only on live: Dyna comes first, wake = true, list costs ~19 ms from memory. Paste:
  `docs/manuals_r5_01_wake_worker_LIVE_apply.sql`. After it, the 81 older ready books drain 2 a minute by themselves.
- **4e check file failed (test bug, not live):** "4e-2 … cannot fail". Two can-fail controls (4e-2 body, 4e-7 gate
  codes) were handed the real outcome instead of the opposite. Live body checked read-only: it does answer
  `needs_second_read` and has no range answers. Both lines fixed; 4e-10 also marks every other book decided inside the
  rolled-back transaction (82 real ready books hid the test book from the 20-book list). Owner re-pastes.
- **R5-02 (bug, for the Step 5 build): "Could not read" on upload.** `/maintenance-manuals/identify` does `JSON.parse`
  on the AI answer and fails when the AI adds text after the JSON ("Unexpected non-whitespace character after JSON").
  Seen on `toyoacedump_2t_201605.pdf` / `_201610.pdf` (692 pages each), Try again failed the same way.
- **R5-01 applied by the owner ~11:50 UTC; checked:** the Dyna book was decided at 11:50 (0 approved, 33 waiting:
  31 "no proven market", 2 unknown lamp "Heater control panel lamp"). The other old ready books drain by themselves.
- **4e check, 2nd paste:** fails at 4e-8 "the car page agrees…". Claude ran the 4e-8 steps itself (rolled back):
  approve writes the oil figure but no `catalog_spec_value` row exists for the test car, so the car page has nothing.
  Real gap on live → **R5-03** (§5). The check line now prints what it got.

## 3. Known, left as is (not bugs to chase now)

- **Later (owner, 4 Dec):** 3 Hilux 2021/2022/2023 books are navigation books (`doc_type='navigation'`, titled "owner's
  manual"). Remove them; the app should recognise at upload when a file is not a car manual and refuse it.

- "H4 55/60" and "H4 60/55" are the same bulb with the watts in the other order. They compare as different. Only a few bulbs.
- Gemini sometimes leaves part of a fluid name out (it read "…Gear Oil LT" where the book has "…Gear Oil LT (API GL-5
  SAE 75W-85)"), so that value waits. That is the right result.
- First reads that look wrong, caught by the second read and correctly waiting:
  - "6055 W" for 60/55;
  - 2 W or 22 W for a 21 W turn signal;
  - a table key letter (A, B or C) saved as the bulb number;
  - "LED" stored with 21 W.

  A future idea is for the worker to re-read such pages automatically (G2).
- Undo does not give back cars that an approval refused. The agreeing "second book" only has to agree on one shared car.
- The 7 failing tests in `maintenance_manual_reader.test.ts` fail the same way on HEAD. They need env settings
  (`supabaseUrl is required` and similar); they are not a manuals bug.

## 4. Testing new books (owner)

- **Toyota:** upload the new books now. Each one should read, place, second-read and approve by itself with nobody
  pressing anything. After the first upload, Claude checks: the worker logs, the book's waiting reasons, and no car +
  key holding two values. Check the worker deploy in §2 first.
- **Honda:** wait until the Toyota round is done, then upload **one** Honda book first. Every book so far is Toyota; the
  reader and car matching have never seen a Honda layout or Honda model codes. Claude checks that one book by hand
  before the rest go up. Missing Honda cars feed Step 5.

**Step 8: the Honda test. Planned 4 Dec ~19:50 UTC.**

Measured on live (4 Dec 19:45): 564 books, all Toyota; 132 Honda cars in 20 models, mostly Japan market, most with a
full model code (`6AA-GR3-HEV`, `DBA-GK5-RM`). Gaps already visible: no 4WD Fit (GK4 / GK6 / GP6 / GR2 …), several
Vezel / Fit Shuttle / Mobilio cars with no code or market.

The book: **one Honda Fit owner's manual, 3rd generation (2013–2020, Japanese)**. The catalogue holds its GK3, GK5 and
GP5 cars but none of its 4WD cars, so one upload tests reading, car matching AND a book whose cars are partly missing.
If the owner has no such book, any one Japanese Honda Fit or Vezel book.

1. **Before the upload (Claude, small): Honda's own brand words.** When two books name the same fluid, the wrapper
   words are dropped before comparing ("Toyota Genuine … or equivalent"); the list names only `toyota`. Add the other
   makers (`honda`, and the rest of the makes in the catalogue) in the three copies that must stay the same:
   `private.mm_spec_value_core`, `manual_placement.ts` (package + edge mirror). No Toyota answer changes.
2. **Owner:** upload the one book in Dominion → Vehicles → car library → **Upload manual**, and leave it. Tell Claude
   when it's up. Also tell Claude where the same PDF sits on the computer (not in the repo; it is public), so the
   figures can be checked against the pages.
3. **Claude checks, by hand, with read-only SQL and the PDF:**
   - the book's name, make, model, years, market and edition (identify);
   - pages: read / failed / found nothing (Toyota books: 28% found nothing); the reader's cost;
   - cars: the model codes (型式) the book printed, which catalogue cars it reached, and which of its cars the
     catalogue does not have (a list for the owner; nothing is added by itself);
   - values: every kind (oil, coolant, ATF/CVT fluid, brake fluid, tyres, bulbs, battery, fuel) with Honda's own words
     ("Honda ULTRA …", "Honda Long Life Coolant Type 2", "Honda HCF-2"); 10 figures compared with the PDF pages;
   - decide: approved / waiting and why; no car + key holding two values; `wrong_car` 0; the health card line.
4. **Outcome:** everything right → the owner uploads the rest of the Honda books. Anything wrong → a numbered fix list
   here (R8-…), built and checked like the steps before, then the next Honda book.
- **Item 1 LIVE (4 Dec ~19:45 UTC, owner: "Yes, fix it").** Migration `20261204194315_mm_step8_maker_brand_words.sql`
  (paste `docs/manuals_step8_brand_words_LIVE_apply.sql`, logbook in) + `manualPlacement.ts` / edge mirror: lexus, daihatsu,
  honda, acura, nissan, infiniti, datsun, mazda, suzuki, mitsubishi, subaru, isuzu, hino, hyundai, kia are wrapper
  words; a plain-word make (MG, Seat, Smart, MAN) is not. Rolled back first: "Honda Genuine ATF DW-1" = "ATF DW-1",
  HCF-2 ≠ DW-1, Toyota pairs unchanged, 0 of 18,456 live values change. Package vitest 208/208. fleet-ops (smoke
  passed) + worker deployed. Next: the owner uploads the one Honda Fit book.
- **First upload (4 Dec ~20:10 UTC): 2 Fit books, both "Needs you: This model is in your catalogue more than once.
  Pick the one this book is for."** Owner: "doesn't the manual give us which Fit this is?" Read by Claude from the
  owner's PDFs (`Documents/My vechile/Owner Manual/Honda`, 21 Fit books + Grace, Odyssey, CR-V; never in the repo):

**R8-02. Honda books print no model code and no date, so the car matcher has nothing to tell the Fits apart.**

- Measured: 0 of 24 Honda books print a model code (GK3, GR1, `DBA-…`), an engine code (L13B) or a date (発行, 年月).
  Toyota books print all three, and the matcher (`matchCatalogueFamily`) narrows only by name, printed code and printed
  date. The catalogue has 5 Fit generations (GD, GE/GP1, GK/GP5, GR/GS), so every Honda Fit book stops on "pick one".
- The pages were never the problem: the 459-page book is `30TZA6300` and its specs are PDF pages 445–446 — the two
  pages the first glance picked. Its text reads fine (with the Japanese font maps, as Dominion loads them).
- What a Honda book does give, and the catalogue can check:
  - **engine size** on its specs page, `排気量 1,496 cm³` (1,317 = GK3/GR1, 1,339 = GD1/GE6/GP1, 1,496 = GK5/GP5/GR3/GS4);
  - **petrol or hybrid** (the browser already works this out: `bookPowertrainOf`);
  - **the date the file was made**, stored inside the PDF (not printed). All 21 Fit files fall inside their own
    generation's years: GE books 2009–2012, GK/GP5 2014–2018, GR/GS 2021–2026.
- Not a new engine per make. The reading engine is the same; only the matcher must use these clues when a book
  prints no code and no date. Nothing changes for a book that prints them (every Toyota book).

**Fix (one change):**

1. **First glance (browser, `identifyFile.ts`):** also send `file_made` (the PDF's own creation date, `getMetadata`)
   and `engine_cc` (every 排気量 figure the specs pages print, from `displacementCcIn`).
2. **Matcher (`maintenance_manual_identify.ts` + `loadCatalogueFamilies`), only when the book printed no model code
   and no date:**
   1. families with the book's name (as now);
   2. keep those whose years hold `file_made`; if none, the ones that ended last before it;
   3. keep cars with the book's engine size (±10 cc) and kind (petrol / hybrid) — `loadCatalogueFamilies` adds
      `engine_displacement_cc` and `engine_type` to each car;
   4. one generation left → matched; none → "not in catalogue" (Roam adds the car from the book, as today);
      several → the same question as today, now only as a last resort.
   `file_made` only picks the generation. It is never a build start, never the book's edition, and never beats a
   date the book prints.
3. **Catalogue fix (data):** GE6 Fit's years end Sep 2010; the GE Fit was sold until the GK came (Sep 2013). With the
   end left wrong, the Aug 2012 GE book (`30TF06400`) finds no car.

**Worked by hand on all 21 Fit books (what the fix must give):**

| Books | Made | Engine | Lands on |
|---|---|---|---|
| T5A 6013/6100/6210/6320 | 2014–2018 | 1,317 + 1,496 petrol | GK3 + GK5 |
| T5C 6030/6101/6210/6310 | 2014–2018 | 1,496 hybrid | GP5 |
| TF0 6101/6201/6400 | 2009–2012 | 1,339 (+1,496) petrol | GE6 (6400 needs item 3) |
| TF2 6102/6300 | 2012 | 1,339 hybrid | GP1 |
| TZA 6003/6100 | 2021 | 1,317 petrol | GR1 |
| **TZA 6210/6300 (uploaded)** | 2024/2026 | 1,496 petrol | not in catalogue → added from the book (the 1.5 petrol of the newer Fit is missing) |
| TZB 6002/6100 (uploaded: 6210 or 6300) | 2021–2026 | 1,496 hybrid | GR3 (+ GS4 from Oct 2022) |

Missing Fit cars these books name (for the owner, nothing added by itself except through the book): the 1.5 petrol
of the newer Fit, the 1.5 petrol GE, the 1.5 hybrid GP4, and every 4WD Fit.

Tests: these 7 rows as matcher tests (no PDFs in the repo: the facts only); a Toyota book with a code and a date
gives the same answer as before; a book with no code, no date and no `file_made` still asks.

**R8-02 built by DSH, reviewed by Claude (4 Dec ~20:20 UTC). No slips found; not live yet.**
- DSH found and handled two gaps in the plan: `displacementCcIn` reads `1,317` as 317 (new `displacementCcsIn` reads
  commas away; the old one is untouched), and `bookPowertrainOf` answers nothing for all 21 Fit books (new
  `bookPowertrainClue`, used only by the matcher; stored powertrain unchanged).
- Claude ran both readers on the text of all 21 owner Fit books: every book gives the right engine sizes and the
  right petrol/hybrid answer (10 hybrid, 11 petrol), matching the table above.
- Matcher read line by line: the new path runs only when the book printed no code, no edition date, no printed date
  AND the reader gave no model year; Toyota books never reach it. `file_made` never reaches the run or the edition.
- Tests run by Claude: R8 tests 3/3; whole identify file 45 passed, 2 failed (the 2 known setup failures, §3);
  Dominion manuals vitest 452/452; `tsc` clean.
- GE6 fix run on live inside a rollback: exactly 1 row, end becomes 2013-08; triggers on the table only re-queue
  car and part matching.
- Known, left as is: if the reader ever answers a model year for a Honda book, that book still asks "pick one". A
  catalogue car with no engine size or engine type is not matched by the new path (never on a guess).
- **R8-03 (next, after the test):** a book whose car is missing (the 459-page newer 1.5 petrol Fit) still stops on
  **Not in catalogue** with an **Add now** button. Roam could add the car from the book by itself.
- **LIVE 4 Dec ~20:17 UTC (owner: "Yes, put it live").** GE6 SQL pasted (row ends 2013-08, logbook line in); the two server files copied to the deploy copy, fleet-ops deployed (smoke passed, 0 errors after). Was: paste `docs/manuals_step8_honda_match_LIVE_apply.sql`, copy `maintenance_manual_identify.ts` +
  `maintenance_manual_routes.ts` to the deploy copy, deploy fleet-ops. The Dominion part is the browser file.
- **After go-live (4 Dec ~20:25 UTC): both Fit books matched (hybrid → GR3 · GS4; 1.5 petrol → Not in catalogue, car
  added by the owner), then BOTH failed at upload: "Function failed due to not having enough compute resources".**

**R8-04. Honda's PDFs are too heavy for the server to open.** Logs: `POST /maintenance-manuals/:id/uploaded` → 546,
both books in the same second. Measured on the owner's files with the server's own code:
- opening a Honda book (`countPdfPages`): ~233 MB extra memory and ~9 s (Toyota Aqua 90 MB file: 121 MB, 0.7 s; Raize
  636 pages: 157 MB, 9.7 s). Honda's files are locked against editing; unlocking every object is the cost.
- cutting ONE page (`extractPdfPage`, what the reading worker does for every page): ~297 MB and 10.5 s, and the "one
  page" is **27.9 MB**: the whole book's shared images come with it. So even one book at a time, the worker would
  fail or send whole-book pages to the reader.
- a copy re-saved by the same library stays locked (tested), so "unlock once" needs a different way.
- Fix direction (to test before planning the build): keep one light, unlocked copy of the book that the server opens
  instead of the original, and cut each page with only the images that page uses. Target: opening under ~120 MB,
  one page under 2 MB. Toyota books unchanged.

**R8-04 worked out (4 Dec ~21:00 UTC, owner: "Yes, work it out").**
- **Why one page was 28 MB:** not the pictures or fonts (a page's own fonts and pictures are ~0.5 MB). Every Honda
  page carries an *article thread* link (`/B`) to the page before and after it, so copying one page follows the chain
  through the whole book. Page links (`/Annots`) can do the same.
- **Light copy (tested on the owner's files with `@cantoo/pdf-lib@2.11.1`, the server's own library):** open the book,
  delete `/B` and `/Annots` from every page, copy every page into a new PDF, save. Results:

  | Book | Original: open / one page | Light copy: open / one page | Copy file |
  |---|---|---|---|
  | Fit 30TZA6300 (459 p, locked) | 233 MB, 9 s / 297 MB, 10.5 s, page = 27.9 MB | 48 MB, 0.9 s / 47 MB, 0.9 s, page = 0.5 MB | 28.1 MB, unlocked |
  | Fit Hybrid 30TZB6300 (479 p, locked) | 234 MB, 9.4 s | 52 MB, 1.0 s | 30.0 MB, unlocked |
  | Toyota Raize (636 p, not locked) | 157 MB, 9.7 s | 51 MB, 1.1 s | 21.3 MB |

  The copy's text is identical to the original on all 459 pages (pdf.js with the Japanese maps, 0 lines differ), and
  it opens with no lock. Making it takes ~13 s and ~340 MB, too much for the server (it cannot even open the
  original), so **Dominion makes it in the browser before sending the file**.
- **The fix (one change):**
  1. **Dominion (`manualsApi.ts uploadManual` + a new `lightCopy.ts`):** when the file is locked (pdf.js
     `EncryptFilterName`), make the light copy and send IT instead of the original. The row says "Preparing the
     file…" meanwhile. If the copy fails, send the original, as today. An unlocked file is sent as it is (no Toyota
     change).
  2. **Fingerprints:** `file_sha256` stays the ORIGINAL file's (so "Already in library", siblings and the library
     grouping keep working); the upload start also sends `stored_sha256` (the copy's) and its page count. New column
     `maintenance_manual.stored_sha256` (null = the stored file is the original). `/uploaded` checks the stored file
     against `stored_sha256 ?? file_sha256`.
  3. **Server page cutter (`maintenance_manual_pdf.ts`):** `extractPdfPage` and `pdfPageCutter` delete `/B` and
     `/Annots` from the page before copying it, so an unlocked book with article threads never drags the whole book
     into one page either.
  4. Not in this fix: the 564 Toyota books already stored; the two failed Fit rows (the owner removes them and adds
     the books again after go-live).
- Tests: the light copy keeps the page count and every page's text; a locked file sends the copy with both
  fingerprints; an unlocked file is sent unchanged; a copy that fails sends the original; the cutter's page has no
  `/B` or `/Annots` and stays small; `/uploaded` checks `stored_sha256` when set.

**R8-04 built by DSH, reviewed by Claude (4 Dec ~21:15 UTC). No slips found; not live yet.**
- Dominion's own `makeLightCopy` run on the owner's two Fit books: 459 p → 28.1 MB in 11.9 s, 479 p → 30.0 MB in
  12.3 s, both unlocked. The server's code on those copies: open 47 / 51 MB in ~1 s; one page 0.6 MB, 56 MB.
- Server files differ from live only by R8-04 (`dropPageLinks` in both cutters; `stored_sha256` saved, checked,
  and in `MANUAL_COLUMNS`). Because every manual route selects `MANUAL_COLUMNS`, **the SQL goes in before the deploy**.
- Column run on live inside a rollback: added cleanly. Tests run by Claude: pdf + upload-url + uploaded deno 28/28;
  Dominion manuals vitest 461/461; `tsc` clean.
- Known, left as is: (1) `@cantoo/pdf-lib` reaches Dominion through `node_modules/@cantoo/pdf-lib` → the Deno copy
  (`node_modules/.deno/…`); the lockfile is right, so a normal `pnpm install` makes it a proper link. If Dominion
  ever says it cannot find `@cantoo/pdf-lib`, that install is the fix. (2) The copy runs in the page, so Dominion
  pauses ~12 s per locked book while "Preparing the file…". (3) Two uploads at once → up to ~700 MB in the tab.
- To go live: paste `docs/manuals_step8_light_copy_LIVE_apply.sql` FIRST; copy `maintenance_manual_pdf.ts` +
  `maintenance_manual_routes.ts` to the deploy copy; deploy fleet-ops AND the worker (it uses the cutter); reload
  Dominion; the owner removes the two failed Fit rows and adds the books again.
- **LIVE 4 Dec ~20:53 UTC (owner: "Yes, put it live").** Column pasted (logbook in); `maintenance_manual_pdf.ts` +
  `maintenance_manual_routes.ts` copied to the deploy copy; fleet-ops (smoke passed) and the worker deployed.
- **Found at the live check:** the two Fit books had got through at 20:41 with the heavy locked originals ("Try again"),
  so every worker run from ~20:40 died with 546 trying to open them (5 page jobs "reading", 0 values). Cleared at
  20:54: the 5 jobs deleted, both books set to Stopped ("Add it again: Dominion now sends a light copy"). With no
  page jobs left, adding the same book again reuses its row and stores the light copy.
- **Second drop (4 Dec ~21:00 UTC, 6 Fit books):** the hybrid (30TZB, 479 p) → GR3 · GS4, Ready. Two new gaps:

**R8-05a. A car added from a Honda book carries nothing the matcher can use.** The owner's "Add car to catalogue"
for the newer 1.5 petrol Fit (20:25) made car `5a7b0680…` with make + model only: no engine size, no engine type,
no years. R8-02 drops a car with no engine size, so the 463-page book (30TZA6210, same car) says "Not in catalogue"
again and would make a second car. Fix direction: a car added from a book takes the book's own 排気量 and
petrol/hybrid (the browser has both since R8-02); the existing car gets 1,496 cc + Petrol.

**R8-05b. A Honda book for two engines stops on "The book does not say which engine. Choose one."** The three GK books
(30T5A…, 295–299 p) land correctly on GK3 · GK5, but GK3 is 1.3 (L13B) and GK5 is 1.5 (L15B). The book covers both
with one 仕様 section per grade (`仕様：13G` 排気量 1,317 / `仕様：15XL`, `RS` 排気量 1,496), so choosing one engine is
wrong either way. Fix direction: when the book's 排気量 figures cover every matched car's engine, the book covers
every engine (no question), and each 仕様 section's figures go only on the car whose engine size that section prints.
To check before planning: how the reader and placement treat figures from a page that names one grade.

**R8-05 planned (4 Dec ~21:30 UTC, owner: "Yes, plan it"; the owner confirmed the hybrid and the 463-page book are
fine as they are, and the 3 GK books are the problem).**

Measured on the owner's Fit books (text read with pdf.js + Japanese maps):
- Every specifications page names its grade at the top (`仕様：13G`, `仕様：15X` / `15XL`, `仕様：RS`, `仕様：She's`,
  `仕様：Hybrid …`), and the FIRST page of each grade prints its 排気量. 30T5A6013: p279–281 13G (p280 1,317),
  p282–283 15X (p282 1,496), p284–285 RS (p284 1,496). Same pattern in 30T5A6100/6210/6320 and 30TF06400 (13G and
  She's 1,339; 15XH and RS 1,496) and the hybrid books.
- Placement already narrows a figure to one engine when its remark names an engine code (`engineCodesNamed`,
  BU-ENG-46). Honda prints sizes, not codes, so nothing narrows today; and an engine question was asked instead.
- The car the owner added at 20:25 (`5a7b0680-98b4-4459-9190-72a78733ba50`) has make + model only. The add-car form
  has `engine_displacement_cc`, but nothing from a Honda book fills it.

**Fix (one change, three parts):**

1. **Page engine (R8-05b), browser `identifyFile.ts`:** build `page_engine_cc` = { pdf page → cc } from the
   specifications chapter: a grade's cc is the 排気量 printed on the page whose header names that grade; every page
   whose header names the same grade gets that cc. The header is the whole `仕様：…` line ("Hybrid RS" is not
   "Hybrid"). A grade with two different sizes, or no size, gets nothing. Sent with identify, kept through upload,
   saved on the manual (new column `maintenance_manual.page_engine_cc jsonb`, null = none).
2. **No engine question when the book covers them all (R8-05b):** when the book's `engine_cc` covers every matched
   car's engine size (±10 cc) and there are 2 or more, the answer says `engine_covers_every: true` — no "Choose one".
3. **Placement (R8-05b), `manualPlacement.ts` (+ edge mirror via `node scripts/sync-manual-placement.mjs`):**
   `PlaceRowLike` gains `evidencePage`, `PlaceBook` gains `pageEngineCc`. `placeRow` first keeps only the cars whose
   `engine_displacement_cc` is within 10 cc of the page's cc, when the page has one — for every kind, tyres and bulbs
   included (13G tyres are not the RS's). A car with no size is not ticked (fail closed); a page with no cc changes
   nothing. Every caller of `placeRow` (car_match, specs_prompt, routes) passes the row's evidence page and the book's
   map; `PlaceCar` carries `engine_displacement_cc`.
4. **Cars added from a book (R8-05a):** the add-car form / quick add fill `engine_displacement_cc` (and `_l`) when the
   book prints exactly one 排気量, and the fuel (`Petrol` / `Hybrid(petrol)`) from `bookPowertrainClue`. Matcher
   (`matchCatalogueFamily` quiet path): families whose cars have NO years are tried only when the families that hold
   the file date give no engine match (so a new no-year car is found by its own book, and never competes with a dated
   generation). Data: car `5a7b0680…` gets 1,496 cc / 1.5 L / Petrol (what its book prints), in the migration.

Expected after go-live: the 3 GK books go straight to Ready on GK3 · GK5 with no engine question; 13G pages' figures
land on GK3 only, 15X/15XL/RS pages' on GK5 only; the 463-page book finds car `5a7b0680…` instead of "Not in
catalogue". Toyota books: no `仕様：<grade>` pages → no map → unchanged.

**R8-05 built by DSH, reviewed by Claude (4 Dec ~22:00 UTC). One slip, fixed by Claude; not live yet.**
- **R8-05-01 (fixed):** `gradeHeaderOf` took a contents line (`仕様：13G ........ 278`) as a page's own grade header.
  Claude: a header ending in a page number or carrying dot leaders is skipped; 3 test lines added to
  `pageEngineCc.test.ts`.
- Map run by Claude on the owner's PDFs exactly as Dominion reads them (pdf.js text runs with their positions):
  30T5A6013 / 6100 → 280–281 = 1,317, 282–285 = 1,496; 30T5A6210 → 282–283 / 284–287; 30T5A6320 → 383–384 / 385–388;
  30TF06400 → 276–278 = 1,339, 279–281 = 1,496; 30TF26300 → 263–264 = 1,339, 265 = 1,496; 30TZA6300 → empty. Only
  grade pages, no contents page.
- `evidence_page` is the PDF page (live: every saved figure's page = its page job's `page_no`), so the map lines up.
- "Covers every engine" only counts after printed engine codes and model codes (`pickBookEngine` steps 1–3), so a
  Toyota book that prints its codes is unchanged.
- Server files differ from live only by R8-05 (7 files: identify, routes, car_match, specs_prompt, job_db, worker,
  manual_placement mirror). Migration run on live inside a rollback: column added, car `5a7b0680…` → 1,496 / 1.5 /
  Petrol. Tests by Claude: package 212/212, Dominion 540/540, `tsc` clean, server 180 passed + the 2 known setup
  failures (§3).
- To go live: paste `docs/manuals_step8_honda_grades_LIVE_apply.sql` FIRST (every manual route selects
  `page_engine_cc`); copy the 7 server files to the deploy copy; deploy fleet-ops AND the worker; reload Dominion; the
  owner removes the 3 GK rows and the 463-page row and adds those books again.
- **LIVE 4 Dec ~21:33 UTC (owner: "Yes, put it live").** SQL pasted (column + car 5a7b0680 → 1,496 Petrol, logbook in);  7 server files copied to the deploy copy; fleet-ops (smoke passed) + worker deployed; worker 200 every minute after.  Live at 21:34: no Honda book stored yet (the hybrid and 459-page rows are still the Stopped ones from R8-04).

Tests: the map from the 30T5A6013 page pattern (facts only, no PDFs); "Hybrid RS" ≠ "Hybrid"; a grade with two sizes
gets nothing; GK3/GK5 + 1,317/1,496 → covers every engine; a 13G-page oil figure ticks GK3 only and an RS-page tyre
GK5 only; a car with no size is not ticked; a Toyota-style book with no map places exactly as before; the no-year
car is found only when no dated family fits.

**R8-05c (4 Dec, after the owner re-added the books). Fixed by Claude; not live yet.**
- **Seen:** the 463- and 459-page books matched the added Fit (`5ce30370…`, car `5a7b0680…`) but said "The book does
  not say which engine. Choose one."
- **Cause:** `bookEngines` (`_fleet-server/maintenance_manual_engines.ts`) dropped cars with no engine code BEFORE
  keeping the book's own family. The added car has no code, so the family step found nothing and fell back to every
  Honda Fit: L13A · L13B · L15B · LDA · LEB · LEB-H5 → more than one engine → the question.
- **Fix:** keep the book's own family first (coded or not), then drop uncoded cars. A family whose only car has no
  code offers no engine, so nothing is asked; the figures still land on that one car. A family with no car at all
  still falls back to the model's cars, as before. Test added (`maintenance_manual_engines.test.ts`, 6/6).
- **Also:** the row note "Upload didn't finish — add the file again" showed on a file the owner HAD just added again
  (the old Stopped row with the same file, reused on upload, BU-ENG-66). Reworded in `AddManualsDialog.tsx` to "An
  earlier upload of this file didn't finish. Roam sends it again with this one." Dominion manuals tests 470/470.
- **To go live:** copy `maintenance_manual_engines.ts` to the deploy copy, deploy fleet-ops, reload Dominion; the
  owner removes the 463/459 rows from the Add list and adds those books again.
- **LIVE 4 Dec (owner: "Yes, put it live").** `maintenance_manual_engines.ts` copied to the deploy copy (it differed
  only by this fix); fleet-ops deployed, smoke passed; edge logs 200s after (401/404 = the smoke checks only). The
  reworded note shows after Dominion is reloaded.

**R8-05d (4 Dec, owner's screenshot after R8-05c). Fixed by Claude; not live yet.**
- **Seen:** after R8-05c the 463 and 459 books are Ready on the added Fit, and one 479 hybrid book is Ready on GR3 · GS4. The
  other 479 book read its name as "Fit e:HEV" and said Not in catalogue (offering Add car to catalogue, which would
  make a second, wrong Fit).
- **Cause:** the name match drops body words ("Van", "Wagon") but not powertrain badges, so "Fit e:HEV" was not "Fit".
- **Fix:** `modelCore` (`maintenance_manual_identify.ts`) also drops e:HEV / e-HEV / HEV / PHEV / Hybrid / ハイブリッド.
  The exact name is still tried first (a catalogue "Corolla Hybrid" keeps its own books); the petrol / hybrid kind
  (R8-02) then picks the hybrid cars. Test added; identify tests pass except the 2 known setup failures (§3).
- **To go live:** copy `maintenance_manual_identify.ts` (differs only by this) to the deploy copy, deploy fleet-ops;
  the owner removes the e:HEV row (NOT Add car to catalogue) and adds that book again.
- **LIVE 4 Dec (owner: "Yes, put it live").** identify file copied to the deploy copy; fleet-ops deployed, smoke passed.

**R8-05e (4 Dec, owner: "why does it not find the info ... please find bug"). Fixed by Claude in Dominion.**
- **Seen:** a 250-page book (`Fit eHEVFit Hybrid/30TF26102_web.pdf`) said "Honda owner's manual" / Not in catalogue,
  and Add car to catalogue opened with no model ("Fill in the model before Create").
- **Cause:** this book prints フィット only once, on its specifications page (PDF p.241: `名称 フィット`,
  `排気量 1,339 cm3`). The reader gets 100 characters of every page and the specifications pages in full, but
  `specificationPages` only knew Toyota's 型式 table and engine-row pages, so a Honda `■ 仕様` page was never sent
  whole. The other Fit books print the name elsewhere too, so they were found by luck.
- **Fix:** `nameAndSizeSpecBlock` (`identifyFile.ts`): a page printing `名称 <name>` and `排気量 <number>` is a
  specifications page. Checked on all 21 Fit books: each now sends its specs page and it reads フィット (30T5A/30TF send
  the first two grade pages). Test added; Dominion manuals 472/472, tsc clean. Browser-only change: live on reload, no
  deploy. The owner removes the 250-page row and adds that book again.

**R8-05f (4 Dec ~22:10 UTC, after the 6 GR books were read). Fixed by Claude; not live yet.**
- **Read:** 431 = 30TZA6100 (GR1 1.3 petrol) → GR1/L13B; 423 = 30TZB6100 and both 479s = 30TZB6210/6300 (hybrid) →
  GR3 + GS4 (LEB-H5); 463 = 30TZA6210 and 459 = 30TZA6300 (the Oct 2022 1.5 petrol GR) → the added Fit `5a7b0680…`.
- **Seen:** the 459 (34 values) and 463 (53 values) books ticked NO car: "Roam does not know which engine this book is
  for". `engineProven` (manualPlacement.ts) needs every picked car to share one engine code, and the added car has none.
- **Fix:** a book whose whole scope is one car ticks that car (`cars.length === 1`); two cars with no proven engine still
  ask. Edge mirror synced; package 214/214. To go live: copy `manual_placement.ts` (differs only by this) to the deploy
  copy, deploy fleet-ops AND the worker, then Manuals → "Re-check every book's cars" re-places the 2 books' drafts.
- **Figures vs PDF (Claude, 4 Dec).** 431 p.419: engine oil 3.1 / 3.3 L, 0W-16 (also 0W-20, 5W-30), coolant 3.57 L, CVT
  HCF-2 2.8 / 3.4 L, diff HGO-μ 0.34 L, tyre pressures per footnote — all right. 423 p.413: oil 2.9 / 3.1 L, coolant
  3.85 L, ATF DW-1 1.8 / 2.3 L right; **two misreads:** differential oil stored "HGC-α" (book: HGO-μ), and 185/60R15
  stored 220 / 210 kPa (book: 240 / 230; 220 / 210 is the 185/60R16's, which was not stored). The owner fixes these on
  Check numbers (they are drafts).
- **LIVE 4 Dec (owner: "Yes, put it live").** manual_placement.ts copied to the deploy copy; fleet-ops (smoke passed) and
  the worker deployed. Owner presses Re-check every book's cars next; Claude then checks the 459/463 rows have the car.

**R8-05g (4 Dec 22:35 UTC, owner adding every Fit book). Fixed by Claude in Dominion.**
- **Seen:** two 303-page Fit Hybrid books said Not sent, "Function failed due to not having enough compute resources".
  Logs: both /uploaded calls 546 at the same moment, "Memory limit exceeded". Their light copies were stored; no page
  jobs were made, so Try again finishes them (the row is reused).
- **Cause:** the upload queue sent 2 books at a time, so one fleet-ops instance opened two ~300-page PDFs together.
- **Fix:** `uploadQueue.ts` sends 1 at a time (test updated); Dominion manuals 472/472. Browser-only, live on reload.
- Worker 546 at 22:36/22:37 came right after a run stopped on its time limit; 22:38 and later ran normally.

**R8-05h (4 Dec ~22:50 UTC, owner added every Fit and Fit Hybrid book). Fixed by Claude; not live yet.**
- **Seen:** GK petrol book `db3d1674` (295 pages, 2013–2020) ticked GK3 + **GR1** on its 13G pages and GK5 + **GR3 +
  GP5** on its 15X/RS pages. The page-size split (R8-05b) worked; the book's scope did not.
- **Cause 1 (dates):** a quiet book's run was saved by years alone (`matchCatalogueFamily` built `run` only for a book
  with a first edition or model year). 2013 – 2020 with no months reaches the GR cars that start Feb 2020.
- **Cause 2 (petrol / hybrid):** the upload saved only `book_powertrain` (the Toyota-style proof), null on every Honda
  book, so the placement gate (BU-ENG-41) could not turn the GP5 hybrid away from a petrol book. The identify clue
  (`powertrain_clue`, R8-02) knew it was petrol but was never stored.
- Not changed: placement's scope is every car of the make and model in the book's run. 473 of 544 Toyota books reach
  cars outside their own families that way (measured), so narrowing it to the families is not safe.
- **Fix:** (1) `maintenance_manual_identify.ts`: the quiet path keeps its cars' own months in `run` (GK: Sep 2013 – Jan
  2020; GR3: Feb 2020 – open); the R8-02 test now expects that run. (2) `identifyFile.ts` `uploadPowertrain`: the proof,
  else — only for a book that prints no 型式 code and no engine code — the clue; `AddManualsDialog.tsx` sends it.
  (3) Data fix `20261204224922_mm_step8_honda_run_powertrain.sql` for the 19 Honda books already saved: months and
  powertrain from their own families' cars (only books with no 型式 code and no months yet; powertrain only when the
  cars share one). Run on live in a rollback: GK books → ice Sep 2013 – Jan 2020, GP5 books → hev, GR1 → ice Feb 2020
  – Sep 2022, GR3/GS4 → hev Feb 2020 – open, GP1 → hev Oct 2010 – Aug 2013; the two GE books with months keep theirs.
  Tests: Dominion manuals 474/474, tsc clean; identify 48 passed + the 2 known setup failures (§3).
- **To go live:** paste `docs/manuals_step8_honda_run_powertrain_LIVE_apply.sql`; copy `maintenance_manual_identify.ts`
  (differs only by this) to the deploy copy; deploy fleet-ops; reload Dominion; once every Fit book is read, Manuals →
  "Re-check every book's cars". Claude then checks no GK book is on a GR or GP5 car and the 459/463 books are on the
  added Fit.
- **LIVE 4 Dec ~22:55 UTC (owner: "Yes, put it live").** Paste SQL applied (19 of 21 Honda books now have months and
  powertrain; the 459/463 books keep no months, the 2 GE books keep no powertrain); logbook row in. Identify file and
  migration copied to the deploy copy; fleet-ops deployed, smoke passed.

### R9 — one book reader for every maker (Rev 2, 4 Dec ~23:40 UTC)

**Rev 2 = Rev 1 (owner: "Yes, plan it") + DSH code-reviewer second opinion (CR-01 … CR-14), every finding checked by
Claude in the code and taken.** One change to DSH's fixes: CR-10's "every ticked car must be a car of the book's matched
families" would flag 473 of 544 Toyota books (the reach CR-08 keeps); R9-4 below checks build months and powertrain
against the matched families' own cars instead, which catches the GK → GR / GP5 case without that noise.

**Why.** Step 8 (Honda Fit) needed 8 fixes in one day (R8-05c … R8-05h), each found only after an upload. They are one
gap: the chain was built on what a Toyota book prints (a 型式 table, engine codes, an edition date), and the book AND the
catalogue are each read in several places that disagree. Book side: a Honda book prints none of those, so each step
failed separately (name only on its specs page R8-05e, badge words R8-05d, petrol / hybrid worked out but never stored
R8-05h). Catalogue side: the engine list's narrowing order (R8-05c), `engineProven` judging catalogue codes (R8-05f), the
run built from year-only spans (R8-05h), and four car loaders (`bookCars`, `loadVersions`, `placeCarsOf`, `modelEngines`)
of which two disagree. Server side: the worker opens the whole stored book twice per page (R8-05g, the 546s of 4 Dec).
Order: R9-1 (it slows reading today), R9-2, R9-3, R9-4.

**Honest limit.** A new maker can still need entries in the placement word tables (`PART_WORDS`, `FUEL_WORDS`,
`BODY_KINDS` in manualPlacement.ts — Nissan `e-POWER`, Suzuki `マイルドハイブリッド`). R9 makes those show up as a named
problem (R9-4) instead of silently, but it does not remove them. The AI page reading (DeepSeek + Gemini check) and its
misreads are not in R9.

**R9-1 — the server opens a book once per run, and only when it must (CR-01, CR-02; replaces Rev 1's browser cutting).**
- Worker (`maintenance_manual_worker.ts` `processPage`): read the cached one-page copy `manualPagePdfKey(id, n)` first
  (as the decide step does, routes ~4128–4141); only when it is missing, open the book once per run with
  `pdfPageCutter` (worker ~264–270) and use that one cutter for the page AND the page above (today `extractPdfPage` runs
  twice per page, ~523 and ~561 via `manualPageText`). Drop the run's byte cache for a book once its pages are done.
- `/maintenance-manuals/:id/uploaded` (routes ~1724–1755): keep the byte read for the PDF magic and the SHA-256 check
  (`storedFileMatches`); delete `countPdfPages` and use `row.page_count` (set at `upload-url`). No per-page checks.
- No new storage keys, no new route, nothing changes in Dominion.
- Done when: a worker test with a storage stub proves one whole-book read and one PDF parse per book per run however
  many pages, and none when every page copy exists; an `/uploaded` test proves a wrong stored hash still stops the
  book; live: the 479-page Fit books read with no "Memory limit exceeded" in the function logs.

**R9-1 built by DSH (4 Dec, not live yet).**
- `maintenance_manual_worker.ts`: `processPage` reads the saved one-page copy (`manualPagePdfKey`) first; only a page
  with no copy opens the stored book, and it does it through one `ManualBookRun` per book per run (`loadBookRun` once,
  `pdfPageCutter` once, `cutPageFromBook` for every later page). The page above is cut from that same cutter (its own
  copy when it has one) instead of `manualPageText`'s second whole-book parse. The page copy is still written after a
  cut; a book is released when a claim comes back short and again when the run's page reading ends (before the
  empty-page pass). A storage read failure gives the page back (retried); a page that cannot be cut still fails with the
  PDF's own reason.
- `maintenance_manual_routes.ts` `/uploaded`: the bytes are still read for the PDF magic and the SHA-256
  (`storedFileMatches`), the new pure `storedBookProblem` holds those checks plus the row's `page_count` (and the 4,000
  page cap), and `countPdfPages` is gone from the route. No per-page checks.
- `maintenance-manual-worker/index.ts`: the decide step's own page reads use the same copy-first rule (one cutter per
  book per decide call) instead of `extractPdfPage` on the whole book for every page.
- No new storage keys, no new route, no migration, nothing in Dominion.
- Tests: worker 22, worker-specs 8, pdf 8, uploaded route 5, upload-url route 17, replace-drafts 8, stuck-upload 2,
  placement drift 2 — **72 passed, 0 failed** (`deno test --no-check --allow-all` on those files). Identify: 50 passed,
  2 failed (the 2 known reader/guard setup failures needing local env). `deno check` on the three files: 6 errors and
  all 6 are already on HEAD (reader / identify provider typing, the `replacePageSpecs` row union, and the worker's
  `checkProviderGuards` call) — this change adds none.
- To go live: copy `maintenance_manual_worker.ts`, `maintenance_manual_routes.ts` and `maintenance-manual-worker/index.ts`
  to the deploy copy; deploy fleet-ops AND the worker. Then the live check is the 479-page books reading with no
  "Memory limit exceeded" and no 546 in the function logs.

**R9-1 reviewed by Claude (4 Dec ~23:55 UTC).** Read the three diffs against the deploy copy: copy-first page read,
one download + one cutter per book, page above from the same cutter, `/uploaded` keeps magic + SHA and takes the
row's page count (`storedBookProblem`) — all as planned. The real R2 store has `head`, so copy-first works live.
- **R9-1-01 (fixed by Claude):** the run kept every opened book (bytes + parsed document) until the claim came back
  short, so a batch with pages of two 479-page books held both parsed at once — the memory R9-1 removes.
  `processPage` now lets go of any other book before opening one (one open book per run at a time).
- Tests: worker / worker-specs / pdf / uploaded-route / engines / placement drift 51 passed, 0 failed. `deno check` on
  the worker entry: the same errors as the live copy (reader / api_usage_logger typing, `DraftRow`), plus one in
  `maintenance_manual_reader.ts:118` from a local change R9-1 does not touch and the deploy does not carry.
- **LIVE 4 Dec ~23:24 UTC (owner: "Yes, put it live").** The 3 files copied to the deploy copy; fleet-ops (smoke
  passed) and the worker deployed. Worker run 23:27 → 200. No page was queued (the worker only wakes for work), so
  the memory proof is the next upload: pages read with no "Memory limit exceeded" / 546.

**R9-2 — one record of what a book says, made where the pages are (CR-05, CR-06, CR-12, CR-13).**
- One pure function `readBookFacts(pages, metadata)` in Dominion (`identifyFile.ts` area; the browser is the only place
  that holds every page's text). Every fact is `{ value, pdf_page, rule, sure }`: make, model name with `badge` kept
  apart (e:HEV / Hybrid), model codes, engine codes, engine size per specs page, grade per page, powertrain (labelled
  proof or clue), fuel, edition date, file-made date, specs pages, country / language, plus `missing: string[]`.
- It absorbs today's book readers: `specificationPages` / `nameAndSizeSpecBlock` / `engineOnlySpecBlock`,
  `bookEngineCcs`, `gradeHeaderOf` / `pageEngineCcMap`, `firstEditionFromPages`, `pdfFileMade`, `bookPowertrainOf` /
  `bookPowertrainClue` / `uploadPowertrain`, `coversEveryEngine`, `addPrintedCodes`, `bookSpecPages`, the navigation
  test, and the book-level half of `readBookSpecs` (model codes, engine sizes, powertrain — `bookCar.ts` keeps only
  filling the Add-car form's fields). Maker rules are named readers inside it (`toyota-katashiki-table`,
  `honda-shiyou-page`, `honda-grade-header`, …) with fixture tests from real-book text (never a PDF in the repo).
- Dominion computes the facts before identify and sends them on `/identify` and `/upload-url`; the edge consumes facts
  and never re-reads pages (`parsePageEngineCc` etc. read the facts). `matchCatalogueFamily` / `runOf` stay on the
  edge (they need the catalogue) and take their book clues from the facts.
- Saved at upload into the existing, never-written column `maintenance_manual.identified` as one versioned object
  `{ v: 1, facts, identify_answer }` — no new column. The columns placement already reads (`engine_codes`,
  `model_codes`, `powertrain`, `page_engine_cc`, year / month from / to) stay the placement source and are written FROM
  the facts at upload, so the 544 live books with no facts place exactly as today — no backfill, no null rule.
- The saved run keeps months wherever the catalogue has them; a year-only catalogue row still gives a null month
  (`runOf`), read as Jan / Dec as today.
- Done when: the 21 Fit books and the Toyota fixture books give the same identify answer as today or better (table in
  this doc); the existing ~46 reader tests pass through `readBookFacts`; a new upload fills `identified`; the decide
  dry run over the live books gives the same ticks before and after.

**R9-2 built by DSH (4 Dec, not live yet). One record of what a book says, and the columns written from it.**
- **New `bookFacts.ts`** (Dominion, `manuals/bookFacts.ts`): `readBookFacts(pages, metadata)` returns the facts — make,
  model name with `badge` kept apart, `model_codes`, `engine_codes`, `engine_cc`, `engine_sizes`, `grades`,
  `page_engine_cc`, `powertrain` (labelled `proved: true` / `false`), `powertrain_clue`, `fuel`, `edition`, `file_made`,
  `specs_pages`, `navigation`, `covers_every_engine`, `proves_both_fuels`, `petrol_engines`, `country`, `language`, and
  `missing: string[]`. Every fact is `{ value, pdf_page, rule, sure }` and every `rule` is a named reader in `BOOK_READER`
  (`toyota-katashiki-table`, `toyota-katashiki-name`, `honda-shiyou-page`, `honda-grade-header`, `cover-name`,
  `printed-engine-codes`, `engine-displacement`, `engine-size-by-family`, `edition-first-printing`,
  `edition-printed-code`, `file-made`, `powertrain-proof`, `powertrain-clue`, `fuel-table`, `petrol-car-parts`,
  `covers-every-engine`, `navigation-book`, `maker-word`, `specification-pages`, `country-language`). Pure, and plain
  JSON; nothing is guessed — a fact the book does not give is named in `missing`.
- **Absorbed, not rewritten:** the readers moved into `bookFacts.ts` verbatim, and `identifyFile.ts` re-exports every
  old name as a thin wrapper, so all ~46 existing reader tests pass untouched. Moved: `specificationPages`,
  `nameAndSizeSpecBlock`, `engineOnlySpecBlock`, `bookEngineCcs`, `gradeHeaderOf`, `pageEngineCcMap`,
  `firstEditionFromPages`, `pdfFileMade`, `bookPowertrainOf`, `bookPowertrainClue`, `uploadPowertrain` (kept as the
  old-shape wrapper; `uploadPowertrainOfFacts` is the facts one), `coversEveryEngine`, `bookSpecPages`, `navigationManual`
  and their helpers; and from `bookCar.ts` the 型式-table primitives (`chassisCodesIn`, `specTableRegion`,
  `engineCellsIn`, `engineFamily`, `collapse`) and `engineSizesIn`. `bookCar.ts` keeps filling the Add-car form:
  `readBookSpecs(pages, facts?)` takes the book-level half (model codes, engine sizes, powertrain, both-fuels parts)
  from the facts, and reads them from the pages only when no facts are passed.
- **One read, before identify:** `identifyPdf` reads the page runs its two layout readers need (grade headers, edition
  line), builds the facts once and uses them for the page → engine map, the sizes, the file date, the proof and clue, the
  specs pages and the printed-code merge (`addPrintedCodes` now merges the facts' codes). It sends `book_facts` on
  `/identify`. The row keeps them (`BatchRow.facts`, set by `readQueue` → `applyIdentify`), and `buildUploadStart` sends
  `book_facts` + `identify_answer` on `/upload-url`; `manualsApi.ts` carries both (`UploadStart`, the identify body).
- **Server consumes the facts:** `maintenance_manual_identify.ts` gains `cluesFromBookFacts`, `pageEngineCcFromBookFacts`,
  `columnsFromBookFacts`, `identifiedRecord`. `/identify` reads the file date, the 排気量 figures, the kind and the
  page → engine map from the facts (its own body fields are still read for an older Dominion);
  `matchCatalogueFamily` and `runOf` stay on the server and take their clues from the facts. `/upload-url` writes
  `powertrain`, `model_codes` and `page_engine_cc` FROM the facts and saves
  `identified = { v: 1, facts, identify_answer }` in the **existing** `maintenance_manual.identified` column (never
  written before) — on the insert and on a reused row. No new column, no migration. `engine_codes` stays the settled
  answer (the client already merges the facts' printed codes into it) and the years are written as today, so the 544 live
  books with no facts place exactly as before.
- **Tests:** Dominion manuals **508 passed, 0 failed** (46 files, including the new `bookFacts.test.ts`: 34 tests, one per
  named reader, from the Toyota fixtures and the Honda Fit facts R8-02 … R8-05h — page text only, no PDF — plus a test
  that every named reader is used and one that every fact equals the reader it names over every fixture); `tsc --noEmit`
  clean. Deno: new `maintenance_manual_upload_facts.test.ts` **8/8** (an upload fills `identified` and the columns match
  the facts; an older client writes neither); upload-url + uploaded + book-facts + engines + the new upload-facts
  **37 passed, 0 failed**; identify **54 passed + the 2 known setup failures** (§3), 2 ignored. `deno check` on the two
  touched files: the same 5 errors that are already on HEAD (the `deepseek` provider typing ×3, `guards`, `DraftRow`),
  none added. (A wider run of every `maintenance_manual_*` deno test on this machine: 344 passed, 14 failed — all 14 in
  the page-reader / book-cars / identify provider-call tests that fail here for the setup reason §3 records; none of them
  imports a file this change touches.)
- **Honest limits:** a book whose only name is a picture (no text layer) still gets its model from the identify answer,
  not from the facts (`missing: model`); the `country` fact is "Japan" only when the book prints it; the Honda `name`
  reader needs the `名称 … 排気量` page (R8-05e) and the Toyota one a `名称` column, so a table without it names no car.
- **To go live:** copy `maintenance_manual_identify.ts` + `maintenance_manual_routes.ts` to the deploy copy; deploy
  fleet-ops; reload Dominion. No SQL. An old Dominion keeps working unchanged until it is reloaded.

**R9-2 reviewed by Claude (4 Dec).** Checked the server diff against the live deploy copy and the browser flow.
- Server: `/identify` reads the file date, sizes, clue and page → engine map from the facts; an older client's body is
  read as before. The powertrain it narrows by is the clue, else the proof's kind. The only difference from before is a
  BEV / FCEV proof, and `bookEngineKind` ignores both, so no match changes. `/upload-url` writes `powertrain` with the
  same rule as `uploadPowertrainOfFacts`, and writes `model_codes` and `page_engine_cc` from the facts. Dominion's
  body list is the facts' own list, so nothing is dropped. It saves `identified` on insert and reuse, and an older
  client leaves it untouched. No change needed.
- **R9-2-01 (fixed):** `identifyPdf` re-read the text runs of every page whose text contains 仕様. A Toyota book uses
  that word in ordinary sentences on many pages, so the read got slower for nothing. The filter now keeps only pages
  that print a `仕様：<grade>` header, the one form `gradeHeaderOf` reads.
- After the fix: Dominion manuals 508/508, `tsc` clean. Server files unchanged by the review (DSH's deno run stands).
- **R9-2 LIVE (5 Dec ~00:22 UTC):** the two server files went to the deploy copy, fleet-ops was deployed, and the
  smoke test passed. The logs show no errors. Dominion picks it up on reload. Still to prove: the next upload's row
  has `identified` = `{ v: 1, facts, identify_answer }` and its columns match the facts.

**Step 8 re-check result (5 Dec, after the owner pressed Re-check every book's cars).** 21 Fit books.
- Right: every GK book (2013/9–2020/1) is on GK cars only. Petrol books are on the 1317 cars (pre-facelift and
  facelift) and the 1496 RS; hybrid books are on the 1496 i-DCD hybrid. No GK book is on a GR car. GR e:HEV books are
  on the e:HEV Hybrid and RS. GR petrol books are on the 1317 Basic/Home. The GE Hybrid book is on the IMA hybrid only.
- **S8-01 (fix ready, not applied):** the two GE books "Honda Fit 2010" (268 and 308 pages) are petrol-only. Each
  prints 指定燃料：無鉛レギュラーガソリン and never ハイブリッド or IMA. They were uploaded before R8-05h, so they have
  no powertrain and carry the Fit Hybrid family as an extra family. As a result, 9 and 16 of their values also sit on
  the hybrid car 02605c92.
  - Fix: `20261205003943_mm_step8_ge_books_petrol.sql`. Paste copy:
    `docs/manuals_step8_ge_books_petrol_LIVE_apply.sql`. It sets `powertrain = 'ice'` and removes the hybrid family.
    A rolled-back test run gave both rows `ice` and `[]`.
  - **LIVE (5 Dec ~00:45 UTC):** applied. Both books now read `ice` with no extra family, and the logbook line is
    recorded. Next: the owner presses Re-check again, then Claude checks that 02605c92 is off both books.
- **S8-02 (catalogue, owner):** the 459 and 463-page books print 排気量 1,496 cm3 on unleaded regular petrol. They
  also print a trouble-support (emergency call) button, which means the GR generation after the 2022 facelift (1.5
  petrol; engine believed to be L15Z). They sit on the quick-added Fit 5a7b0680, which has no engine code, no years
  and no market. So every value waits on "which engine". Fill that car in Vehicles (engine code, from Oct 2022,
  Japan), then Re-check.
  - **LIVE (5 Dec ~00:57 UTC):** filled by `20261205005634_mm_step8_fit_2022_l15z.sql`, with the owner's yes. Paste
    copy: `docs/manuals_step8_fit_2022_l15z_LIVE_apply.sql`. The values come from Carsensor's catalogue for the Fit
    1.5 RS built Oct 2022 onward: 5BA-GS4, L15Z, 118 ps, 142 Nm, CVT. Honda's own spec PDF could not be read. Tank 40 L
    is the book's figure. The car now reads L15Z · GS4 · Petrol · JP · from 2022/10, and the logbook line is
    recorded. The 4WD model code is unknown and was left out. Next: the owner presses Re-check, then Claude checks
    that both books' values land on this car.
- **S8-03 (after the owner's second Re-check; fix ready, not applied).** The re-check re-places only waiting values.
  - GE books: no waiting value is on the hybrid car now. But 10 values approved on 4 Dec (7 from 3ddc0592, 3 from
    41abcf57: oil 3 / 3.2 L, washer 1.8 / 2.5 L, fuel grade, 175/65R14 tyres, two LED bulbs) are still on 02605c92.
    Step 7's `mm_wrong_car_remove` refuses them, because it only removes a car that the value's own printed words
    exclude.
  - 2022+ books: rows untouched. `engine_codes` is NULL (the engine was never answered), so every value waits on
    "which engine" whatever the car holds.
  - Fix: `20261205010545_mm_step8_ge_hybrid_off_and_l15z_books.sql`. Paste copy:
    `docs/manuals_step8_ge_hybrid_off_and_l15z_books_LIVE_apply.sql`. It adds `private.mm_wrong_car_remove_book`, a
    copy of the Step 7 helper with the printed-words test removed and a reason argument added (service_role only). It
    uses that helper to take 02605c92 off the 10 values, then answers the 2022+ books' engine as L15Z.
  - Rolled-back test: 10/10 removed. The hybrid car gets back its own earlier values (175/65R15 tyres at 230/220
    kPa, etc.), the petrol car keeps the values, and both 2022+ books read L15Z.
  - **LIVE (5 Dec ~01:20 UTC):** applied with the owner's yes. All 10 removed, each with its history line. The
    hybrid car got back its own earlier values, the petrol car keeps them, 0 GE values are left on 02605c92, both
    2022+ books read L15Z, and the logbook line is recorded. Next: the owner presses Re-check, then Claude checks the
    2022+ books' values.
  - **Done without the button (5 Dec ~01:20):** the L15Z car was put back in the car-match queue, and the worker
    re-placed both 2022+ books.
  - **S8-04 (LIVE):** `20261205011538_mm_step8_fit_2022_2wd.sql` sets the car to 2WD. GS4 is the FF car per
    Carsensor; the 4WD type is unknown, so no car was added. The worker took it.
  - **Result:** the GE books are on the petrol car 73b4244b only. The 2022+ books have 10 of 53 and 3 of 34 values
    waiting, and all the rest are on L15Z. What is left waiting is right to wait: 4WD figures (no 4WD car), three
    tyre-size options (the car has no tyre size yet) and one "choose the cars".
  - Gap for later: a book whose families or powertrain change after approval has no automatic way to take its approved
    values off cars it no longer covers.

**R9-3 — "Cars this book can fill", shown before it is sent (CR-07, CR-08, CR-09).**
- New route `POST /maintenance-manuals/scope-preview` (fleet-ops): takes the identify answer + facts, builds the
  would-be book row in memory, and runs placement's own loader `placeCarsOf` (never `bookCars`) → `gateCovers`
  (powertrain, market, codes) → the facts' page → engine-size map. No AI, no write. Returns cars per page group and
  any blocker in plain words.
- Each Add car documents row shows "Cars this book can fill: GK3 (13G pages) · GK5 (15X / RS pages)". It is
  information only: it never changes the row's status, except a row whose scope gives no car at all goes to Needs you
  with the reason ("No car can be filled: the car has no engine code"). Which car each figure finally lands on stays
  the placement's job after reading.
- `scripts/manuals-dry-run.mjs <folder>`: reads every PDF locally (pdf.js + cMaps), runs `readBookFacts`, prints file ·
  pages · facts found · facts missing · reader used. No AI, no upload; PDFs never leave the machine. Claude runs it on a
  new maker's folder before the owner adds it.
- **Added 5 Dec from the Step 8 re-check (S8-01..03).** Each of these caused a wrong or stuck placement that nobody
  could see until after upload. The preview names each one in plain words:
  - **Family with another powertrain:** a family the identify answer adds whose cars are all a different powertrain
    from the book's own facts (the petrol GE books also got the IMA hybrid family). The preview drops that family
    from what it shows and says why, and the upload does not send it as an extra family.
  - **Engine not answered:** after identify, the book's engine stays unanswered (`engine_codes` would be saved as
    null), but its scope is one engine size with exactly one car that has an engine code. The preview says "Roam will
    use <code> (the only <cc> car)". The upload sends that code, the same proof `engineProven` (R8-05f) accepts.
  - **Car not filled in:** a car in scope that has no engine code, no years or no market (a quick-added car). The
    row goes to Needs you: "<car> has no engine code / years / market — fill it in Vehicles first".
- Done when: a badge-twin Toyota book's preview lists exactly the cars `planDraftTicks` can tick; a live Toyota book
  that reaches cars outside its own families still goes Ready; the dry run on `Owner Manual/Honda/Fit*` lists all 21
  books with no missing name, size or powertrain.

**R9-3 built by DSH (5 Dec, not live yet). "Cars this book can fill", before a book is sent.**
- **New route `POST /maintenance-manuals/scope-preview`** (`maintenance_manual_routes.ts`), with the judgement in a new
  pure file `maintenance_manual_scope_preview.ts`. It builds the row `upload-url` would write — the catalogue's own
  `make` / `model` / `models` from `bookVehicle`, `platform_id`, `extra_platform_ids`, the years and months, `powertrain`,
  `model_codes`, `engine_codes` (spelling a printed code the way the catalogue does) and `page_engine_cc` from the facts —
  then runs placement's own loader `placeCarsOf` (never `bookCars`) and `gateCovers`. No AI call, no storage, no write:
  the fake-database route test proves zero inserts, updates and deletes.
- **What it answers:** `line` ("Cars this book can fill: GE6 (13G pages)"), the cars exactly as the gate accepts them
  (the cars `planDraftTicks` can tick), the cars per page group (each specifications page's own size from the facts,
  graded "13G / 15X / RS"), every blocker in plain words (how many cars have no market, are another market, another
  engine, another kind of car, or outside the 型式 codes), the engine and extra families the upload must send, and the
  one Needs-you line. `gradesFromBookFacts` (identify.ts) reads the facts' own grades for the page labels.
- **(a) family with another powertrain:** each extra family's cars are loaded (`loadVersions`) and judged with
  `powertrainOfCar`; when every car in the family is a different powertrain from the book's, the family is left out and
  the reason is shown ("Honda Fit Hybrid was left out: every car in it is a hybrid car and the book is a petrol car").
  The upload sends the preview's `extra_platform_ids`, so the family is never written as an extra family. A family with
  one car of the book's powertrain is kept, and a book that proves no powertrain drops nothing.
- **(b) engine not answered:** when the client sends no engine and `upload-url`'s own `oneEngineOf` would save none, the
  fitted scope is checked: one engine size (all cars' `engine_displacement_cc` equal), exactly one car with an engine
  code → that code is answered, the row shows "Roam will use L15Z (the only 1,496 cc car).", and the upload sends it
  (`row.engineChoice`, only when the row had no answer — the owner's own answer is never replaced). This is the same
  proof `engineProven` (R8-05f) accepts, and the gate is then re-run with the answer, so the listed cars are the final
  ones.
- **(c) car not filled in:** a car of the book's own families (the identify answer's families, inside its dates) that
  has no engine code, no years or no market sends the row to Needs you: "Honda Fit has no engine code / years / market —
  fill it in Vehicles first." A car outside those families is never the reason (R8-05h: 473 of 544 Toyota books reach
  cars outside their families, and such a book still goes Ready), and a scope that gives no car at all goes Needs you
  with "No car can be filled: …". Every other preview answer is information only and never changes a status.
- **Dominion:** `manualsApi.scopePreview` sends the same `buildUploadStart` body the upload sends (one helper,
  `uploadStartFor`), so the preview judges exactly the row that will be saved. `readQueue` asks it as soon as a read
  answers (`scope` dep); `rowStatus.applyScopePreview` keeps the answer, fills an unanswered engine and re-runs
  `refreshRow`, which is the only place the two Needs-you rules live. A failed preview (an older server, the network) is
  caught and leaves the row exactly as it was — an older Dominion still uploads as today, which the vitest file proves.
  The row draws "Cars this book can fill: …" and its notes under the book's own lines (list and summary), with
  `data-testid="mm-batch-scope"`.
- **`scripts/manuals-dry-run.mjs <folder>`:** opens every PDF under the folder on this machine with pdf.js + cMaps,
  reads each page's text and the text runs of the `仕様：`/back pages, runs Dominion's own `readBookFacts` (imported from
  the app, so it cannot drift), and prints one line per file: file · pages · facts found · facts missing · readers used,
  plus "N with a name, a size and a powertrain". No AI, no upload, no network, nothing written. Tested here on a 1-page
  and a 124-page PDF (1.6 s for both); it needs Node 22.18+ because it imports the app's TypeScript directly.
- **Tests:** Dominion manuals **516 passed, 0 failed** (47 files; the new `batch/scopePreview.test.ts` is 7 of them, plus
  one `readQueue` test for the preview hook and `tsc --noEmit` clean). Deno: new `maintenance_manual_scope_preview.test.ts`
  **11/11** (the GE petrol book dropping the IMA hybrid family; a kept family; a one-size scope answering the engine; a
  one-car scope answering it; the book's own answer never replaced; a quick-added car to Needs you; a car outside the
  families not blocking; a badge-twin Toyota preview equal to `planDraftTicks`' own cars; the cars line and page groups;
  no car at all; a book with no 型式 pages), new `maintenance_manual_scope_preview_route.test.ts` **4/4** (the route's car
  list, the dropped family, the engine answer, a car that cannot be read, an unreadable body refused, and no write at
  all), and the touched server files' own tests: upload-url 17, uploaded 5, book-facts 7, placement drift 2 — **46 passed,
  0 failed** together with the two new files. Identify: 48 passed + the 2 known setup failures (§3). `deno check` on the
  two touched server files: the same 5 errors already on HEAD (deepseek typing ×3, `guards`, `DraftRow`), none added.
- **Honest limits:** the preview answers on the client's facts and the catalogue it reads, so a catalogue car whose facts
  change between the preview and the upload can still make the upload place differently — the preview is the row it
  would save, not a lock. (c) can name more cars than the owner expected (a family's car with no market is a genuine
  blocker, and the row waits until it is filled in), which is the point of naming it before the send but may stop books
  that would upload today; the reason is always a car the owner can fill in Vehicles. A preview that fails is silent by
  design: the row then uploads exactly as before.
- **To go live:** copy `maintenance_manual_routes.ts`, `maintenance_manual_identify.ts` and the new
  `maintenance_manual_scope_preview.ts` to the deploy copy, deploy fleet-ops, reload Dominion. The route manifest is
  regenerated (`fleet-ops/routes.generated.json`, 209 routes; `extractionStatus.generated.ts` was stale and is brought
  up to date). No migration, no SQL.

**R9-3 Claude review (5 Dec). 3 fixes; server files in the deploy copy, fleet-ops bundle built; not deployed yet.**
- **R9-3-01 (fixed): "fill it in Vehicles first" could stop a book over a car it can never fill.** (c) took every car
  of the book's families with a missing fact. `gateCovers` checks the engine first, so a family car with no engine code
  that is a European car, or a hybrid in a petrol book's family, sent the row to Needs you. Now (c) skips a car whose
  own filled-in facts already put it outside the book (another market, another kind of car, another engine code);
  a car with no market at all still blocks. Test added (`R9-3-01 …`).
- **R9-3-02 (fixed): the preview was asked only once, after the read.** After the owner pressed Keep (market, engine,
  pages), placed a family, or added / filled in cars, the row kept the old answer, so a "fill it in Vehicles first"
  row never cleared. `AddManualsDialog` now asks again on each of those (`rescope`); an asked-again preview that fails
  drops the old answer, so the row uploads as it would without one. To clear a Needs-you row after filling the car in
  Vehicles: open the row, press Keep.
- **R9-3-03 (fixed): the dry run's count was wrong.** It wanted every size fact AND every powertrain fact, so it said
  "0 with a name, a size and a powertrain" for 131 Honda books. Now one size fact and one powertrain fact are enough.
  Run on `Owner Manual\Honda` (131 books, ~3 min): **all 21 Fit books complete**; 124 of 131 overall. The 7 without a
  name or size: Clarity FUEL CELL (1), Clarity PHEV (2), CR-V eFCEV (2), INTEGRA `303S56000_01` (1), Vezel `303M06300`
  (1) — for the next Honda round, not R9-3.
- **Re-run:** Deno 47 passed / 0 failed (scope preview 12 + route 4 + upload-url, uploaded, book facts, placement
  drift; run from the repo top with `-A`); Dominion manuals 516/516, `tsc` clean.
- **Deploy copy:** `maintenance_manual_routes.ts`, `maintenance_manual_identify.ts` (both differ from the deploy copy
  only by R9-3), the new `maintenance_manual_scope_preview.ts` + its 2 tests copied; route lists regenerated THERE (this
  checkout's list also holds `POST /maintenance-work-orders/:id/replace`, which is not in the deploy copy); fleet-ops
  bundle 0.80 MB. To go live: deploy fleet-ops from the deploy copy, reload Dominion.
- **LIVE (5 Dec):** Claude deployed fleet-ops from the deploy copy on the owner's yes. Checked: the function starts, and
  `POST /maintenance-manuals/scope-preview` answers 401 without sign-in (an unknown route answers 404). Dominion picks it
  up on reload. Still to prove: the next Add car documents batch shows "Cars this book can fill" under each row.

**R9-4 — problems found by checking against the catalogue, never stored (CR-10, CR-11, CR-14).**
- A read-only view `private.mm_book_health` over live rows (nothing stored, so it is never stale after an engine,
  market, car or re-check change). Per book: values with no car (count + reason); values on a car built outside the
  run of the book's MATCHED families' own cars, worked out fresh from the catalogue (not the book's saved run); values
  on a car whose powertrain none of the matched families' cars has; values left waiting because their remark word is
  in no placement word table (the word named).
- fleet-ops reads the view for the book page ("N problems", plain list) and a "Has problems" filter on the Manuals
  list. Claude reads the same view in one query after every upload round.
- Done when: on a copy of today's data the view flags the GK book `db3d1674` on GR1 / GR3 / GP5 (before its re-check)
  and the 459 / 463 Fit books' values with no car (before R8-05f's re-check), and nothing for a clean Toyota book; a
  fixture with an unknown hybrid word names it.

**R9-4 built by DSH + reviewed by Claude (5 Dec). Not live.** DSH: view `private.mm_book_health` ((a) value with no car,
grouped by the reason on the row; (b) value on a car built outside the run of the book's matched families' own cars;
(c) value on a car of a powertrain none of those cars has), readers `public.mm_book_health` / `mm_book_health_problems`
(service_role only), (d) unknown remark words in TypeScript (`unknownRemarkWords`), route
`GET /maintenance-manuals/:id/health`, a problem count on the Manuals list and library, "N problems" card on the book
page, "Has problems" filter. Migration `20261205043029_mm_r9_4_book_health.sql`.
- **Tried on live inside an undone transaction (Claude):** one book 35 ms, every book (585) 0.7–0.9 s. (c) flags
  nothing. (b) flags one book: the C-HR 2017 book `4f3269da` (its cars ZYX10 2016–2019; 28 values sit on the facelift
  ZYX11 Oct 2019 – Sep 2023, and the book's saved years run to 2023). A real catch, to look at after go-live.
- **R9-4-01 (fixed): about 400 car-less values fell into the empty "Roam cannot place this figure" group.** Two
  sentences `tickNote` writes had no group: "This book prints X for this car and key as well…" (580 values, 160 books)
  and "The cars this book covers have no turbo / gasoline version…". Both now have their own plain line; the empty
  group is down to 15 values.
- **R9-4-02 (fixed): "Has problems" flagged 206 of 585 books, mostly for values that are RIGHT to wait** (a 4WD figure
  and no 4WD car; an engine section for a size the book has no car of; the same grade printed twice). New
  `private.mm_no_car_waits`: those rows are kind `right_to_wait`. They never count as problems and never flag the
  list. The book page shows them under "Not problems — waiting for a good reason". Now **175 books flagged**, almost all
  for "two different figures for the same car" (the known pile where a person chooses).
- Tests: check file gets r94-13 (right-to-wait never flags the list; two figures does: a can-fail control). Deno 59/59;
  Dominion manuals 530/530, `tsc` clean; placement package 219/219. The changed SQL was run on live (undone), not
  only parsed.
- Deploy copy: `maintenance_manual_routes.ts`, `maintenance_manual_health.ts`, `manual_placement.ts` + 2 tests, and
  the package `manualPlacement.ts` copied; route lists regenerated there; fleet-ops bundle 0.80 MB. (The deploy copy's
  own `specCondition.ts` drift test was already failing before this; the edge file is the same as here.)
- Note: the Manuals library asks the count for every book on each load (~0.9 s, read-only, failure-safe).
- **Go live:** (1) paste `docs/manuals_r9_4_LIVE_apply.sql`; (2) paste `supabase/tests/mm_r9_4_book_health_CHECK.sql`,
  expect `R9-4 BOOK HEALTH CHECK PASSED (r94-1 .. r94-13)`; (3) deploy fleet-ops from the deploy copy; (4) reload
  Dominion.
- **R9-4 LIVE (5 Dec, Claude on the owner's word).** SQL applied (11 functions + view, logbook `20261205043029`). Check
  file run on live as one transaction ending in a raise: **r94-1 .. r94-13 PASSED**, 0 fixture rows left. fleet-ops
  deployed from the deploy copy; `GET /maintenance-manuals/:id/health` answers 401 without sign-in (unknown route 404).
  Live: 175 books flagged; C-HR `4f3269da` shows 28 values on ZYX11 (Oct 2019 – Sep 2023). Dominion: reload.
- **C-HR check (5 Dec, Claude).** Book `4f3269da` "Toyota C-HR 2017 owner's manual" (JP hybrid, prints ZYX10 only;
  saved years 2016/12 – 2023). On 29 Nov, before the printed-codes rule (BU-ENG-41), its 28 values were approved on 3
  cars: ZYX10 (right), ZYX11 2019–2023 facelift and ZYX20 2023 new generation (both wrong). Checked live: it is the ONLY
  book with active values on a car outside both its printed codes and its families (56 links).
  - **ZYX20 holds wrong figures on live:** it had its own (coolant 6.5 L, fuel tank 45 L, oil 4.2 L, 215/60R17 230 kPa …)
    and the 2017 book overwrote them with the old car's (5.4 / 43 / 3.9).
  - **ZYX11:** same figures as its own four newer books (9fb16706, 57529a2b, c2a0dfe4, c89ad743), so no harm. Only the link
    is wrong. `mm_wrong_car_remove_book` must NOT be used here: it would put back the older "before" and wipe them.
  - **R9-4-03 (bug in R9-4):** view (b) skipped a car with no end year (still being built), so ZYX20 was never flagged;
    only ZYX11 was. Fix: `20261205051544_mm_r9_4_open_end_cars.sql` (no end year = runs to "now", as `mm_book_run`
    does). Checked live: this book is the only one it adds.
  - **Fix (tried on live, undone):** ZYX20 28 values off with the helper (all its own figures back, 0 left on it); ZYX11
    links off with a history line each, figures unchanged; the book keeps 28 values on ZYX10 and is no longer flagged.
    Go-live file: `docs/manuals_r9_4_chr_LIVE_apply.sql` (view fix + data fix + logbook line).
  - **LIVE (5 Dec, Claude on the owner's yes).** The fixed view flagged both ZYX11 and ZYX20 before the data fix (R9-4-03
    proven). After: the book has 0 problems and 28 values on ZYX10 only; ZYX20 back to its own coolant 6.5 L, fuel tank
    45 L, oil 4.2 L, tyres 215/60R17 230 kPa front + rear; ZYX11 unchanged (5.4 / 43 / 3.9, the same as its own books);
    56 history lines; logbook `20261205051544` recorded; 174 books flagged. The helper queued the book and the cars'
    other books to be decided again (the worker does it).
  - Then: refusing non-manual uploads, then everything to main (§5 "Last step").

**Refusing non-manual uploads (owner, 4 Dec) — DSH built, Claude reviewed 5 Dec.**
- What it does: the browser reads the book's own text before any AI call and refuses a sales brochure, an accessories /
  parts catalogue, a warranty booklet, or a file about no car (`notAManualBook` in `bookFacts.ts`); a book that prints a
  specifications page is never refused. `upload-url` and `scope-preview` refuse the same file from its facts (codes
  `NOT_A_MANUAL` / `NAVIGATION_MANUAL`), even when the body says owner's manual. An AI answer with no document type is
  now a "Needs you" question, never a guessed maintenance note.
- **NM-01 (Claude fixed):** DSH's build refused every scanned book (pages that are pictures, no text layer) with no
  way round it. Before, the AI read those books from their page pictures, and the owner never asked for scans to be
  refused. Fix: `notAManualBook` returns nothing for a book with no text, so the AI reads its pictures as before; the AI
  wording now says a scanned owner's manual IS a manual. Tests changed to match.
- Removal of the 3 Hilux navigation books: `docs/manuals_remove_navigation_books_LIVE_apply.sql`. Tried on live and
  undone: removes exactly the 3 (582 books left), 3 history lines, each book had 2 cached page files. Its R2 files
  (the book plus `page-<n>.pdf`) are deleted separately; the paste prints the keys.
- Checks: vitest 598/598 (manuals folder); server identify + refusal tests 76 pass, the 2 failing are the known
  "supabaseUrl is required" test setup. Dry run of the owner's Toyota books (599): no false refusals in the part checked
  (229 of 599 read when written, 0 refused; the run continues). Deploy copy built (fleet-ops 0.801 MB), not deployed.
- **LIVE (5 Dec, Claude on the owner's yes):** fleet-ops deployed from the deploy copy (route answers 401 without sign-in); removal run on live: 3 Hilux navigation books gone, 582 books left, 0 navigation books, 3 history lines; their 9 R2 files (book + page-1 + last page each) found and deleted, 0 left. Toyota dry run at 427 of 599: 0 refused.

## 5. What is left to build

**The "unsure" pile, counted 4 Dec ~12:00 UTC (live, read-only).** The old guess ("mostly missing cars") was wrong.
~1,267 draft values stored as unsure:

| Why | Values | Books | Step |
|---|---|---|---|
| E. Words Roam does not understand ("With rear wiper", "Long van, Just Low", "Dynamic Torque Control 4WD", "with LSD, wide body", リヤワイパー装着車) | 761 | 118 | 5b |
| D. The book gives one car two figures (mostly a side effect of E) | 340 | 139 | 5b |
| B. The catalogue lacks that version ("no turbo / 4WD / 100KG version") | 85 | 29 | 5a |
| A. The cars have no proven market (Dyna/Toyoace/Dutro XZU605) | 33 | 1 | 5a |
| F. Page hard to read | 27 | 7 | — |
| C. Book covers none of the cars | 16 | 6 | 5a |

Catalogue: 2,915 active cars, 2,241 with no market, 1,345 with no engine type. 515 of 564 books already hold their
model codes (`maintenance_manual.model_codes`). Earlier no-market fixes were hand pastes per model
(`docs/manuals_*_cars_LIVE_apply.sql`, `docs/manuals_*_market_LIVE_apply.sql`); Step 5a makes Roam do the same itself.

**Step 5a: missing cars and markets (G4 + G6) + R5-02 + R5-03. Next build (DSH prompt given 4 Dec).**
1. **Market from the book (G4).** A car with no proven market takes the book's market when a book of that market
   prints the car's own model code (its `chassis_code`) and the car's engine code is one the book prints. Saved as
   `market_source='manual'`, `market_evidence` = the code + book title + page, `market_set_at`; an owner's answer
   (`market_source='owner'`) is never overwritten. The car then goes on `maintenance_manual_car_match` so its book's
   drafts are placed again. Runs at upload (identify) and for every book already in the library (one data pass).
2. **The 型式 codes when the cover has none.** When identify finds no model codes (Dyna: `model_codes` null), the
   worker's page read also returns any 型式 / model-code rows the spec pages print (code, engine, drive, gearbox),
   saved on the book with the page. Rule 1 then uses them.
3. **Engine type (G4).** Fill an empty `engine_type` only from a book row that prints both the engine code and its fuel
   (ガソリン / ディーゼル / LPG / hybrid), same proof stamp. Never guessed from the code alone.
4. **Missing versions (G6).** When the book's 型式 rows name a build the catalogue lacks (another engine, 4WD, turbo,
   load class), Roam adds the car itself through the existing add-missing-vehicle path (`buildMissingVehicle`, which
   already copies the book's market), with `added_from_manual_id`. Never a car the book does not print.
5. **R5-02.** One shared tolerant JSON reader for identify (`maintenance_manual_identify.ts:515`) and the page readers
   (`maintenance_manual_reader.ts:154, 193`): take the first complete JSON object; when a second object follows, the
   file holds more than one book → the upload card says "This file looks like more than one book. Split it and upload
   each book." Never silently use only the first book.
6. **R5-03.** `maintenance_manual_spec_approve` updates the `catalog_spec_value` stamp for oil / coolant / fuel tank
   only when a row already exists, so 272 / 243 / 338 cars with approved figures carry no "from the maker's book" stamp
   and the car page's range flag (`mm_car_outside_range`) never sees them. Fix: insert the row when missing, plus a
   one-time data pass for values already approved. (This is why the 4e check fails at 4e-8.)

Done when (read-only checks on live after deploy): the Dyna 2014 book's 33 values have cars and are decided; the 85
"no … version" values have cars; a dry run ("See what Roam would approve") counts how many of A + B + C now approve;
no car + key holds two values; the 4e check passes; the two `toyoacedump` files show the "more than one book" message.

**Step 5a — DSH build reviewed by Claude (4 Dec ~13:00 UTC). Not live yet.** Files: migration
`supabase/migrations/20261204120747_mm_step5a_cars_and_markets.sql` (paste `docs/manuals_step5a_LIVE_apply.sql`), then
data pass `docs/manuals_step5a_data_LIVE_apply.sql`, then deploy fleet-ops + the worker. Claude's fixes:
- **R5-04 (bug, live now): the worker's second reads all failed.** `maintenance-manual-worker/index.ts` used
  `extractPdfPage` without importing it (ReferenceError), so every worker second read left its value waiting. Import
  added; goes live with the worker deploy.
- **Identify no longer writes markets.** DSH proved markets at identify time, but identify only previews a file the
  owner may still remove. Removed; the proof runs on the saved book just before it is decided (`proveCarsFromBook`).
- **New car only when two reads agree.** A missing version is added only when the cover (identify) also prints that
  engine code, so one page misread cannot create a car. Test updated.
- **"More than one book" only for a real second answer.** A second JSON object counts only when it has the same keys
  as the first; a note after the answer holding `[1]` or `{}` does not. Test added.
- **Check files:** 5a fixture car given `platform_id` null (it hit the mixed-maker trigger); 4e-9 no longer needs the
  4e rule-change row to be the newest (5a adds a newer one); 4e-8 second figure uses its own book.
- **Tried on live, rolled back:** 5a check PASSED; 5a migration + 4e check PASSED (4e-1 .. 4e-10); data pass would give
  3 cars a market from a book and add 626 "maker's book" stamps (4,417 → 5,043). Nothing kept.
- Server files copied to `C:/Roam/Goride-bu25-deploy`, route lists and fleet-ops bundle rebuilt.
- DSH note kept: the 85 "no … version" values need their pages read again (the old reads had no 型式 rows); the data
  pass alone does not fix them.

**Step 5a LIVE (4 Dec 12:42–12:47 UTC, Claude applied on the owner's word "you run these 4 steps").** 5a SQL applied in
one transaction (logbook row in, `type_codes` column in, 7 rule changes); data pass: 3 cars got a market from a book
(Corolla NZE141, Esquire ZRR80G + ZWR80G), stamps 4,417 → 5,043; fleet-ops + worker deployed (smoke passed).
- **R5-04 proven fixed:** at 12:45 the stuck second read ran and approved its value; second-read list now 0 books.
- **R5-05 (found on live, fixed + redeployed 12:47):** with the import fixed, Gemini answered one page's second read as
  several JSON objects one after another, and the new strict reader refused it ("more than one JSON object"), so the
  value stayed waiting and the book was retried each minute. For a PAGE the pieces are now joined (each list —
  `specs`, `rows`, `type_codes` — joined; plain row objects → one list); a mix is still refused. For a DOCUMENT two
  objects still mean "more than one book". Tests: `manual_json_answer.test.ts` (new) + identify test; 133 manuals
  tests pass in the deploy copy. (The main repo's reader tests fail for a reason outside this work: its uncommitted
  `api_usage_logger.ts` differs from the deploy copy.)
- **Dyna 2014 (`e7e6bf90`) is not proved yet:** it was read before 5a, so it has no 型式 rows and its cover has no
  model codes; its 33 values have no cars. The worker only decides books just read, so a rule change alone does not
  re-decide old books. Owner: press **Read again** on the Dyna / Toyoace book (7 pages); the new read saves its 型式
  rows, the book is proved and decided by itself. For the rest of the library: **Run on everything waiting**.

**Dyna 2014 re-read (owner pressed Read again 12:57; read 13:02, decided 13:03):** 24 型式 rows found on PDF p. 7 (all
N04C); both XZU605 cars (Dyna + Toyoace) proved JP from the book; 6 builds added (XZC655, XZU600, XZU600H, XZU600D,
XZU610D, XZU620D); **18 approved, 15 waiting**, 20 second reads done. Coolant 14.2 / 15.2 L approved as rear-heater
options on the N04C cars. Waiting: 2TR / 1BZ / fire-engine coolant (no such car; identify named only N04C, so no car is
added for them; correct) and 10 bulbs.
- **R5-06 (fixed + live 13:09):** only 3 builds were added per decide pass, and an old book is not decided again by
  itself, so 16 of 22 printed builds stayed missing. Now every build the book prints is added in one pass (40 at most).
  The Dyna needs one more decide pass to add the other 16 (owner: **Read again** once more, or **Run on everything
  waiting**).
- **Second Read again (owner 13:16; read 13:20, decided 13:21):** 23 builds now added; all 25 Dyna / Toyoace cars
  have values; 15 still waiting (5 coolant for 2TR / 1BZ / fire engine, 10 bulbs).
- **R5-07 (fixed + live 13:29):** when a car joins a book, `planCarMatch` copied approved values onto it without the
  condition rule the decide step uses, so option figures ("N04C, with rear heater") never reached a later car (coolant
  stayed on 8 of 25). It now passes `placeCondition` like `planDraftTicks`. Test added (134 manuals tests pass). Claude
  queued the 17 cars on `maintenance_manual_car_match` once; at 13:30 both coolant options are on all 25 cars.
- **Duplicate approvals (for 5b):** the second read printed "12V (gasoline, LPG)" where the first had
  "12V (gasoline/LPG)", so back-up, position, turn, plate and stop/tail lamps are each approved twice (same wattage).
  Same root cause as the item below; when the voltage word becomes a condition, the two collapse into one.
- **For Step 5b:** the bulb rows carry the system voltage in a note ("12V (gasoline/LPG)" / "24V (diesel)"), so the
  12V gasoline lamps were also approved onto the N04C diesel cars, and front fog / headlamp wait as two figures (55 vs
  70 W, 60/55 vs 75/70 W). The fuel / voltage word must narrow the car like any other condition word.

**Step 5b: words Roam does not understand. Planned 4 Dec ~14:00 UTC (DSH prompt given).**

Measured on live (4 Dec, rolled-back run of `mm_decide_classify` over all 3,106 waiting values):

| Reason | Values | Books |
|---|---|---|
| newer edition covers the car | 1,154 | 296 (not words — Step 5c) |
| not sure (placement unresolved) | 1,131 | 219 |
| another book disagrees | 248 | 77 |
| this book gives one car two figures | 239 | 96 |
| second read disagrees | 134 | 80 |
| unknown condition | 108 | 18 |
| note says a person must choose | 44 | 28 |
| unknown lamp | 33 | 22 |
| book covers none of the cars | 15 | 1 |

What is behind the word groups:
- **Known word, empty car field (~470 fluid + 170 tyre "not sure").** "Diesel vehicles" on a 1KD-FTV / 1GD-FTV car whose
  `engine_type` is empty, so Roam cannot tell. 1,368 active cars have no `engine_type` (537 engine codes); 559 of them
  (110 codes) can take it from `public.engine_family.fuel_type`, which Dominion already holds for 136 engine families.
- **Bulb notes (229 "two figures").** Each lamp is printed per system ("12V (gasoline/LPG)" / "24V (diesel)") or per
  lamp type (halogen / LED / discharge) in `value.grade_note`, which no rule reads. Same cause makes the same lamp
  approve twice ("gasoline/LPG" vs "gasoline, LPG").
- **Option words on other keys (108 "unknown condition").** "With / without rear wiper" and "LSD" printed on tyre,
  fuel-tank and gearbox figures; the list allows rear wiper only on washer keys, LSD only on differential keys.
- **Body / grade / load words ("not sure", other words, ~300).** "Long van, Just Low, Super GL, Deluxe, light / full
  load, payload ≥ 500 kg", "wide / standard body", "long / super long frame", "with steering heater", "with rear height
  control air suspension", "sub-radiator", "power heater", "standard / emergency tyre", "unladen".
- **Position words on tyre keys (~40).** "Front", "Rear", "Rear, normal" on `tyre:front` / `tyre:rear` — the key
  already says it.

Build (DSH):
1. **Fuel from the engine list.** Fill an empty `engine_type` from `engine_family.fuel_type` when the car's engine code
   matches one family exactly (dashes / case ignored). Same proof stamp as 5a item 3 (`engine_type_source =
   'engine_family'`, evidence = the family code), never over an owner's or a book's value, logged in
   `dominion_audit_log`. One-time data pass + the same rule when a car or family is saved. Never from the code alone.
2. **Bulb notes are condition words.** The words in a bulb's `grade_note` / printed name are read like `applies_to`:
   "12V … gasoline / LPG" → gasoline (and LPG) cars, "24V … diesel" → diesel cars; "halogen", "LED", "discharge / HID"
   → a new option `lamp_type` (kept on every covered car with its words). Two rows of one lamp, same figure, same
   condition after this reading, are ONE value: the second is set aside as "same as <row>", never approved twice.
3. **An option word is an option on any key.** Option-family words (rear wiper, LSD, diff lock, rear heater, cold
   climate, full load) qualify any key the book prints them on: kept on every covered car as an option. Narrowing words
   (2WD / 4WD / gearbox / turbo / fuel) keep narrowing as today.
4. **Words Roam cannot map to a car field are options, not waits.** Body, grade, load, frame, payload, tyre-type and
   equipment words (the list above, and any word a book prints that is not a narrowing word) make the value an option
   on every car the rest of the remark places, shown with the printed words. A narrowing word in the same remark still
   narrows first ("Long van, FR, Just Low, full load" → FR cars, option "Long van, Just Low, full load"). The plain car
   column (`vehicle_catalog.*_capacity*`) and its stamp are written only from a value with no option words.
5. **Position words on tyre keys are dropped** when they repeat the key ("Front" on `tyre:front`).
6. **Same key, two figures, different options → both kept** as options (the existing rule), so "two figures" waits only
   when the two rows read the same after steps 2–5.
7. Keep `private.mm_spec_condition_for` (SQL) and `spec_condition.ts` in step (same branches, same order), one rule
   change row ("Step 5b: …") so every book is decided again, and a check file `supabase/tests/mm_step5b_CHECK.sql`.

Not in 5b: "newer edition" (1,154) → **Step 5c**: an older edition's value waits only while the newer book has no
approved value for that car and key; when it has, the older value is set aside as "older edition" with the newer row
named, never approved on top. "Another book / second read disagrees" stay as they are (a real reading doubt).

**Step 5b — DSH build reviewed by Claude (4 Dec ~15:00 UTC). Not live yet.** Migration
`20261204140932_mm_step5b_condition_words.sql` (paste `docs/manuals_step5b_LIVE_apply.sql`), data pass
`docs/manuals_step5b_data_LIVE_apply.sql`, check `supabase/tests/mm_step5b_CHECK.sql`. Claude's fixes:
- **SQL did not run on live:** `min(uuid)` does not exist on Postgres 17 (decide rule + data pass). Replaced; the lamp row
  that stays is now the APPROVED one, then the oldest (DSH's `a.id < b.id` picked by random uuid order).
- **5b check fixture** copied a live diesel car's `fuel_type` onto a "Petrol" test car; now set from the test's own fuel.
- **4e-7** used "with rear wiper" on a tyre as its unknown-condition example; 5b makes that an option on purpose, so the
  example is now two option words on one figure (still held back).
- **Correction to the plan above:** every active car already has `fuel_type` (1,142 petrol, 159 diesel, …); only
  `engine_type` was empty, and both placement (TS) and the decide rule (SQL) already read `fuel_type`. Item 1 is kept
  (fills a blank from Dominion's own engine list, logged) but it unlocks little.
- **Tried on live, rolled back:** 5b + 5a + 4e checks all PASS together. Data pass: 559 cars get `engine_type` from
  `engine_family`, 53 already-approved duplicate lamp rows marked `duplicate`. SQL-only count with 5b in place: 40
  approve, 15 need a second read, unknown condition 108 → 8, cross-book 248 → 179. Most of the rest needs the new
  placement first (**Re-check every book's cars**, after the deploy).
- **Found by the review:** the Dyna 2014's 14 approved 12V (gasoline) lamp rows sit on its diesel cars (350 car links;
  lamps are one per car + position, so 12V and 24V fought over one slot). Fix = **Undo Roam's approvals from this run**
  on the two Dyna runs (8:03 and 8:21 am local) BEFORE the 5b paste; the book is then decided again under 5b.
  `mm_decide_undo` restores lamp slots from the audit history.
- **Older gap, not 5b (left for later):** 18 approved fluid / fuel / tyre rows in 14 books sit on 54 cars their own
  words exclude ("Except turbo" on a turbo car, "without LSD" on an LSD car). Present before 5b.
- 177 manuals deno tests pass in the deploy copy; package vitest 197 pass. Files copied to `C:/Roam/Goride-bu25-deploy`.

**Step 5b LIVE (4 Dec 14:43 UTC, Claude applied + deployed on the owner's "go ahead").**
- Owner pressed Undo on the two Dyna runs (14:35). 18 Dyna rows stayed approved: **R5-08 (FIXED + LIVE 15:25 UTC):**
  the cause was not Read again but `maintenance_manual_car_match_extend`: when an approved value reaches one more car it
  writes through the approve function, which cleared `approval_run_id` / `approved_by_rule` / `approval_reason`, so
  Undo could not find the value. Now the three are put back (migration `20261204152238_mm_r5_08_extend_keeps_rule_link`,
  paste copy `docs/manuals_r5_08_LIVE_apply.sql`, applied with its logbook line). Proved on live, rolled back: old
  function → link lost, new → kept. No other row had lost its link, so no repair pass. On the owner's OK Claude re-linked them to the 13:03 run and ran `mm_decide_undo` (logged as
  `spec_undo_relink`): 18 rows back to draft, 100 values restored; 175 lamp slots kept (12V and 24V rows had written the
  same slot; same wattage, rewritten by the next decide).
- 5b SQL applied (logbook in, `lamp_type` + `printed_option` in, 8 rule changes); data pass: 559 `engine_type` from
  `engine_family`, 46 duplicate lamp rows marked. fleet-ops + worker deployed 14:43, smoke passed, worker clean.
- Owner: **Re-check every book's cars** (451 books, 410 values placed differently), then **Run on everything waiting**
  to the end: **222 approved by Roam** (was 0), 2,846 wait, 63 to a second read (worker does them).
- Checked on live (rolled-back reads): 0 new approvals on a car their own words exclude; Dyna: 11 approved (24V diesel
  lamps), 29 waiting; the 10 plain-column writes from a conditioned value are "Diesel" / "Manual transmission" coolant
  on diesel / manual-only cars (their own figure, correct); "two figures" left are front tyres with two sizes (normal,
  one row per size) and 4 older coolant cases.
- **Count speed (R5-09, FIXED + LIVE 15:26 UTC):** a 600-value batch took 25.8–30 s on live (limit 20 s). EXPLAIN on
  live: ~18 s of it is the newer-edition check (`mm_decide_newer_edition`), ~890 calls at ~20 ms, each one a real
  "a newer book prints something else" case; the rest is spread out. A book pre-filter gave the same answers but no
  speed (most other books really are newer). Fix: **Count again** now reads 200 values a batch (`dryRun` default,
  `maintenance_manual_decide.ts`); 300 took 14 s, so 200 is about 9–10 s. Same counts, more calls. fleet-ops deployed.
- **Open:** the 18 older wrong-car rows (below). Step 5c (newer edition, 1,277 values on the 4 Dec 15:40 count).

Order to go live: (1) owner presses Undo on the two Dyna runs; (2) 5b SQL; (3) data pass; (4) deploy fleet-ops + worker;
(5) owner presses **Re-check every book's cars**, then **Run on everything waiting** until "Every waiting book has been
decided"; (6) Claude checks live.

**Step 5c: older editions. Planned 4 Dec ~15:50 UTC (DSH prompt given).**

Owner rule: the newest edition of the same market that covers a car wins; an older book stays as evidence.

Measured on live (4 Dec, rolled back; count at 15:40: 2,862 wait, 1,277 "a newer edition covers the car"):

| What | Number |
|---|---|
| Waiting values where a newer edition prints a different figure for at least one car | 1,359 (fluid ~665, bulb ~348, tyre ~334, battery 7, fuel 5) |
| … for every car (already set aside today, `set_aside_kind = 'newer_edition'`) | 1,142 (1,100 rows carry the mark) |
| … for some cars only (the whole value waits, even for cars no newer book covers) | ~217 |
| Value + car pairs where the newer book's figure is already approved | 2,793 of 3,359 (83%) |
| … where the newer book's figure is still waiting | 1,093 |
| Approved values still marked "newer edition" (no newer book disagrees any more) | 27 (stale mark) |

So most of the 1,277 are not stuck: they are already set aside, but the count and screens still call them "waiting".

1. **Set aside is not waiting.** A draft with `set_aside_kind` 'newer_edition' or 'duplicate' is counted on its own line
   ("set aside: an older edition — N", "set aside: same lamp printed twice — N"), not in "wait", in **Count again**, the
   run summaries, the "waiting for you" card and the book screens. It stays visible with both books named.
2. **The mark follows the facts.** Every decide sets the mark when a newer edition decides for every car, and CLEARS it
   when it no longer does (the newer value was rejected, undone or now agrees). Approving a value clears its mark (fixes
   the 27). One data pass clears the 27 stale marks.
3. **Some cars only.** A value a newer edition decides for on SOME of its cars is decided for the other cars on its own
   tests (second book, catalogue, second read). The approve writes only those cars; the covered cars are kept on the row
   in a new `newer_edition_car_ids uuid[]` (shown as "a newer edition decides for these cars"), never written. The
   car-match worker skips those cars instead of retrying and stalling.
4. **When the newer book changes, the older book is decided again.** Approving, rejecting or undoing a value marks the
   other books of the same market that hold a value for the same car and key as "to decide" for the walk, so a set-aside
   value comes back by itself if the newer figure goes away.
5. Keep the decide speed: Count again batch (200) under 20 s on live, measured. One rule change row ("Step 5c: …") so
   every book is decided again. Check file `supabase/tests/mm_step5c_CHECK.sql` (rolled back).

Not in 5c: "not sure" (793), "one car two figures" (263), "another book disagrees" (260), "second read disagrees" (147)
— real reading doubts, they stay on the check screen.

**Step 5c — DSH build reviewed by Claude (4 Dec ~16:20 UTC). LIVE 16:34 UTC** (owner: "yes, put 5c live"): SQL applied with logbook line; data pass cleared 27 stale marks + removed 25 stray maker records (logged), 1,118 values now set aside (not waiting); fleet-ops + worker deployed, fleet-ops smoke passed. Owner ran **Run on everything waiting** to the end + **Count again** (4 Dec ~17:00 UTC): 172 values approved by Roam since 5c (171 for the cars no newer book covers); checked on live: 0 written to a car a newer book decides for, 0 approved values still marked. Count: 13 would approve, 1,555 wait (793 unsure, 272 another book disagrees, 221 one car two figures, 165 second read disagrees, 48 note, 33 lamp, 15 not covered, 8 condition), 0 need a second read; set aside 1,107 older edition + 18 duplicate lamp; slowest batch 7.4 s. The worker keeps deciding the books marked "decide again" (98 at 16:58), one small run a minute: the run list gets many small rows (tidy in Step 6). Migration
`20261204155837_mm_step5c_older_editions.sql` (paste `docs/manuals_step5c_LIVE_apply.sql`), data pass
`docs/manuals_step5c_data_LIVE_apply.sql`, check `supabase/tests/mm_step5c_CHECK.sql`. Every rewritten function was
diffed against live: only the 5c lines changed (decide, per-book decide, walk, run counts, approve, reject, Undo).
- **R5c-01 (bug, live since 5a, fixed here):** since R5-03 the approve also CREATES the car's "from the maker's book"
  record for oil / coolant / fuel tank, but Undo only put back a record that existed before, so an Undo left the new
  one behind (live: 25 cars whose column is empty again but whose maker record holds the undone figure). Undo now
  removes it when the column really went back; data pass Pass 3 removes the 25 (each logged).
- Check file fixes (not code bugs): the self-test helper treated "unknown" as a failure; the walk calls missed the run
  id; the "to decide" mark had the same time as the decide (one transaction), so it could never be newer.
- **5b-7 was a coin toss:** both test lamp rows were made in one instant, so "earlier" fell to their random ids. The
  test now dates the first row a minute earlier. The rule itself is right.
- Old admin test `specsFormat.test.ts` "All models" expected no car; under 5b it covers every car (an "Except …" Roam
  cannot place still asks). Test updated.
- Rolled back on live: 5c check 34/34 PASS; 4e, 5a, 5b checks PASSED with 5c in; the data pass runs. Count with 5c:
  200 values = 6.5–6.9 s (limit 20 s); more values approved (cars a newer book does not cover now go live).
- Tests: manuals deno 308 pass (2 failures are in the unrelated, unfinished `maintenance_manual_book_cars` in the
  deploy copy); admin manuals vitest 438/438.
- **Open, small (R5c-02):** a value approved for only some cars keeps the newer book's cars as evidence. If the owner
  later REJECTS that newer value, those cars are not filled from the older book by themselves (Undo is fine: an undone
  newer value is still printed, so it still decides).
- Order to go live: (1) 5c SQL (logbook in); (2) data pass; (3) deploy fleet-ops + worker; (4) owner presses
  **Run on everything waiting** to the end, then **Count again**; (5) Claude checks live.

Done when (read-only on live after deploy + "Run on everything waiting" to the end): "unknown condition" ≤ 5; "two
figures" for bulbs = 0; the Dyna 2014's 10 bulbs are decided and its duplicate lamps are set aside; the 559 cars have
`engine_type`; no car + key + option holds two values; no option value wrote a car's plain column; 4e, 5a and 5b checks
pass.

**Step 6: Roam runs itself + one health card. Planned 4 Dec ~17:30 UTC (DSH prompt given).**

Goal (owner, 3 Dec): "i should just upload a manual and my app can literally handle it". Today two things still need the
owner: pressing **Run on everything waiting**, and asking Claude "is everything good?".

Measured on live (4 Dec 17:26 UTC):

| Fact | Now |
|---|---|
| Books marked "decide again" (5c item 4) that nothing decides | 98 (oldest 16:44); 23 of them are already "checked" |
| Last worker decide run / last walk | 16:57 / 16:42 — the worker only decides new uploads and second reads |
| Books waiting for the owner / checked | 449 / 115 |
| Pages read / read with nothing found | 4,486 / 1,244 (28%, in 556 books) |
| Pages stuck reading > 30 min / car-match stalled | 0 / 0 |
| Decide runs in 24 h / stopped early | 174 / 17 |
| Email service in the app | none (a daily email would need a new outside service: not in Step 6) |

1. **The worker decides by itself.** Every minute, after its page reads, the worker decides a few books (start at 3,
   measured, same light per-book decide as the walk): first books marked "decide again", then books decided under an
   older rule (a new `mm_decide_rule_change` row), oldest first. **Run on everything waiting** stays as the "do it
   now" button. Same lock as the walk, so the two never run together. Measure DB load on live before raising the pace
   (lesson R3-06: the first walk crashed the database).
2. **One run per day for the worker.** The worker's decides join one run per UTC day ("Roam, 4 Dec"), so the
   **Undo Roam's approvals from this run** list stays short. A button press keeps its own run.
3. **One health card** at the top of Dominion → Vehicles → car library, above Roam's rule. Green "Roam is handling
   everything" when no line needs the owner; otherwise one line per problem, each with a button that opens the place
   to fix it:
   - books waiting for you (count; button **Show them**), and the top reasons values wait;
   - books still to decide (marked or older rule) — a problem only if the oldest is over 1 hour;
   - pages that failed, or stuck reading over 30 min;
   - worker last ran over 10 min ago;
   - last run stopped early (its reason, in plain words);
   - car-match values stalled after 5 tries;
   - second-read spend today vs the day's cap.
   Numbers come from ONE read-only SQL function (`mm_health`), no ledger-style row sums in the edge function, under
   2 s on live.
4. **Pages read with nothing found.** A page read with 0 values whose own text has figure words (capacity, L, kPa, W,
   SAE, bulb codes…) is read once more by the other reader; if still empty it is listed on the book page as
   "maybe missed" with a **Read again** button. Measure first how many of the 1,244 have such words.
5. One rule change row only if the decide rule itself changes (it should not). Check file
   `supabase/tests/mm_step6_CHECK.sql` (rolled back) and deno + admin tests.

Not in Step 6: the daily email (needs an email service), the 18 older wrong-car rows (own small fix), the Honda test.

**Step 6 — DSH build reviewed by Claude (4 Dec ~17:55 UTC). LIVE 18:00 UTC** (owner: "yes, put step 6 live"): SQL applied with logbook line, fleet-ops + worker deployed (routes regenerated in the deploy copy, `/maintenance-manuals/health` in). 90 books due for the worker at go-live. Migration
`20261204173301_mm_step6_runs_itself.sql` (paste `docs/manuals_step6_LIVE_apply.sql`), check
`supabase/tests/mm_step6_CHECK.sql`. All new functions and tables; no live function rewritten.
- **Fix — the day's worker run:** `mm_decide_run_today` returned today's open run BEFORE closing older open ones, so an
  older run stayed open whenever today's existed (live has 3 open worker runs from the old code). Now it closes first.
- **Fix — empty-page measuring:** it downloaded the WHOLE book PDF (up to ~500 pages, 20 pages a run) to read one page's
  text. Now it reads the saved one-page PDF first and cuts from the book only when that copy is missing.
- Type label: the empty-page reread guard now uses `manualProviderGuards` (same as the decide). 4 older type errors in
  the reader / page writer stay (live deploys do not type-check; not Step 6).
- Check file fixes (passed on DSH's blank local DB, not on live): a failed page must carry its reason from the start;
  the stalled car-match row needs a real car.
- Not copied: main's `routes.generated.json` / `extractionStatus.generated.ts` carry unrelated work (a work-orders
  route); the deploy copy regenerates its own.
- Rolled back on live: Step 6 check PASSED (6-1 .. 6-11); 4e, 5a, 5b, 5c checks pass with Step 6 in.
- Measured on live (rolled back): `mm_health` 24 ms (limit 2 s); `mm_decide_books_self` 10 ms; one book decided
  19–58 ms, so 3 books a minute ≈ 0.1 s of database time. 90 books due now → about 30 min to clear at 3 a minute.
- Item 4 number: not measurable by SQL (needs each page's own text); the worker measures 20 empty pages a run, so all
  1,244 in about an hour, then the card shows it.
- Tests: manuals deno 325 pass (2 = the unrelated unfinished `book_cars`); admin manuals vitest 451/451; tsc clean.
- Order to go live: (1) Step 6 SQL (logbook in); (2) deploy fleet-ops + worker; (3) Claude checks the worker's next
  runs (self-decide, heartbeat, day run) and the card's answer.

**Step 6 — after go-live, 3 more slips found and fixed live (4 Dec 18:03–18:20 UTC).**
- **R6-01 the worker was never woken.** The cron's `private.invoke_maintenance_manual_worker()` only calls the worker
  when its gate finds work, and the gate did not ask about Step 6's work: 0 calls after go-live, 90 books stayed due.
  FIXED: migration `20261204180410_mm_step6_worker_wakes.sql` (paste `docs/manuals_step6_worker_wakes_LIVE_apply.sql`)
  adds marked/older-rule books (switch on), empty pages to measure or re-read, and a heartbeat older than 9 minutes
  (so the card's 10-minute "last ran" line stays true). About 22 ms a minute. LIVE 18:04.
- **R6-02 the day's run took an old one-book run.** `mm_decide_run_today` reused "any open worker run from today";
  the old per-book runs left 3 open, so the first 6 self-decided books were filed under book c0487bdb's 15:07 run (0
  approved). FIXED: migration `20261204180947_mm_step6_day_run_only.sql` (paste `docs/manuals_step6_day_run_LIVE_apply.sql`)
  reuses only a run with no book and closes any open one-book worker run; the data part moved the books since 18:00
  into the day's run (8c589f0c, "Roam, 4 Dec"). The old run's own count put back to 40 waiting. LIVE 18:10.
- **R6-03 the empty-page measure died on the edge memory/CPU limit** (546 at 18:07 and 18:10; the lease then made the
  next runs skip, so no heartbeat). A page with no saved one-page copy opened its whole book again, up to 20 times a
  run. FIXED in `maintenance_manual_worker.ts` + `maintenance_manual_pdf.ts` (`pdfPageCutter`): a run opens at most one
  whole book, once; another book's pages wait for the next run. Worker deployed 18:13.
- Checked live 18:18: every run 200 (no 546), heartbeat fresh, 20 empty pages measured a minute, books due 90 → 68,
  one open day run. Main repo and deploy copy hold the same files.

**Step 7: the 18 older wrong-car rows. Planned 4 Dec ~18:45 UTC (DSH prompt given).**

Found by the 5b review: approved values sitting on cars their own words exclude. Measured on live (4 Dec 18:40, read
only): **18 approved values, 16 books, 17 cars, 54 value + car links, all 54 really written to the cars** (28 Nov – 3
Dec, before the 5b word rules; today's writer already refuses such a car). They are three different things:

| Group | Rows / links | What it is | Right answer |
|---|---|---|---|
| A. Real wrong car | 3 / 5 | HiAce 2013 + 2016 "Rear differential, LSD, FR" and Regius Ace 2019 "without LSD, FR" diff oil on **4WD** cars (HiAce a7edaf19; Regius 2d760ed3, e66de966, d6deab18) | take it off the 4WD cars |
| B. Turbo can never be "no" | 12 / 42 | Pixis Van "Except turbo" engine oil (9 books) and coolant (3). `mm_condition_state('turbo')` answers only base or option, never "this car is not turbo", so "except turbo" is refused on EVERY car, even ones recorded Petrol (KF-VE). 4 of the cars have a blank engine type though their "Turbo" twins (same code KF, gearbox, drive) are recorded | the figure is right for the non-turbo cars |
| C. Word misread | 3 / 7 | "Except EU area: unleaded gasoline only" read as "except gasoline" (C-HR); "Except 2NR-FKE engine, FF" read as "except FF" (Axio cars are 1NZ-FE / 1NR-FE FF, so the figure IS theirs); "except 1.5L gasoline FF automatic" read as automatic + 2WD + not-gasoline (Probox) | read the words right |

Wider than the 18: **27 waiting values** carry "except turbo" and can never be placed (B); 10 waiting "turbo" values;
14 catalogue cars have a blank engine type next to a recorded "Turbo" twin; 41 values say "except … area / region";
194 have an "except / without" phrase followed by a comma.

1. **Turbo can be "no".** `mm_condition_state` (and `conditionState()` in `packages/vehicle-catalog-core/src/specCondition.ts`):
   turbo is `other` when the car's engine type is filled and names no turbo / twin-turbo / supercharger (Petrol,
   Diesel, Inline-4, Hybrid …); blank stays `option` (unknown, the value waits for that car). So "except turbo" is the
   plain figure of a car recorded non-turbo, and a "turbo" figure is not that car's.
2. **A blank car with a recorded Turbo twin is the non-turbo car.** One data pass (live only, own paste file): a car
   with a blank engine type whose twin (same make, model, engine code, gearbox, drive) is recorded turbo gets its own
   fuel as engine type (Petrol / Diesel), `engine_type_source = 'turbo_twin'`, evidence naming the twin. 14 cars; list
   them in the pass output.
3. **"Except / without" reads only its own phrase.** In `private.mm_spec_condition_for` (and `conditionOf()` in the
   same TS file, kept in step, with tests):
   - a negation never reaches past `,` `;` `:` or a bracket;
   - "except … area / region / countries / market" is a market note (the book's market decides), not a car word;
   - "except" + an engine code (2NR-FKE) or a size (1.5L): a car is excluded only when its own engine code / size
     matches; a different known one keeps the figure; an unknown one waits;
   - "except" + several things ("1.5L gasoline FF automatic") excludes only a car that is ALL of them: any one word
     the car is not → the figure is the car's; none known → it waits. Encode it so one car's answer is still one call.
   - A new `mm_decide_rule_change` row, so the worker decides every book again under the new reading (Step 6 does it
     by itself, 3 books a minute).
4. **The 18 put right.** After 1–3, read each of the 54 links again with today's rule. Still the car's figure → it
   stays. Not the car's (`~`) → taken off that car: the car gets back what it had before (its own audit line's
   "before"), the car leaves the value's car list, a history line `manual_wrong_car_removed`, and the book is marked
   "decide again" (so a 4WD car can get its own figure from the book). Expected on today's data: the 5 group-A links
   and 1 Probox link (bd844d17: 1NZ-FE petrol, 2WD, both gearboxes — cannot tell); the other 48 stay. Live only, own
   paste file, after the rule SQL.
5. **The car-match extend obeys the words.** `maintenance_manual_car_match_extend` writes through the approve function,
   which skips a `~` car, but then still adds the car to the value's car list. It must refuse such a car first (like
   the newer-edition refusal), and the car-match worker must treat that answer as done, not a failure to retry
   (attempts < 5 wakes the worker every minute).
6. **The health card watches it.** `mm_health()` adds "approved values on a car their own words exclude" (should be 0
   after item 4); the card shows a line only when it is above 0.
7. Check file `supabase/tests/mm_step7_CHECK.sql` (rolled back on live): items 1, 3, 4, 5 with real rows (the Pixis
   Van, C-HR, Axio, Probox, HiAce cases above) and that earlier checks (4e, 5a, 5b, 5c, 6) still pass. TS tests for
   `conditionOf()` / `conditionState()`. Measure the walk's per-book time before and after (stay near 175 ms a book).

**Step 7 — DSH build reviewed by Claude (4 Dec ~19:30 UTC).** Every rewritten live function diffed against live
(rolled back): only the named lines change; `mm_condition_late_words` now carries the word list inline (word for word
the same 352 words as `mm_condition_ignored_word`). Three fixes:
- **R7-01 "not turbo" was proved by any filled engine type.** DSH's rule called a V8, W12, Inline-4 or Skyactiv car
  "not turbo" and a "Supercharged" car "turbo". FIXED (SQL + `specCondition.ts`, `provedNotTurbo()`): only an engine
  type that names the car's fuel or power (Petrol, Diesel, Hybrid, Electric, CNG …) and no charger proves "not turbo";
  "Turbo" (incl. Turbo Hybrid / Twin-Turbo) is turbo; a layout word, "Supercharged" or blank stays unknown.
- **R7-02 item 2 dropped (the turbo-twin car pass).** It would have written Petrol / Diesel on cars whose twin has the
  SAME full engine code, i.e. the same turbo engine: Coaster N04C-VJ/VK ×7, Beetle CBZ (1.2 TSI), Dongfeng DFMA15T.
  Nothing is guessed: the paste file is deleted, the constraint and `mm_car_engine_type_set` stay as live. The 4
  blank-engine KF Pixis Vans therefore stay "unknown turbo": their "except turbo" oil / coolant (38 links) come off and
  wait. When their engine type is filled, `mm_car_engine_type_set` already re-queues the car and the figures come back.
- **R7-03 check file** 7-2 now tests R7-01/R7-02; 7-8 expects 17 kept / 44 taken off of the 18 values' 61 links.
  DSH's "27 except-turbo values can now be placed" is about drafts with no car yet (placed at decide); not re-measured.
- Rolled back on live with the fixes: **STEP 7 CHECK PASSED (7-1 .. 7-8)**; clean-up takes off **70 links in 20 books**
  (diff oil 5, Probox tyre 1, turbo coolant figures on Petrol KF-VE Pixis Vans 26, blank KF Pixis Vans 38), gives 7 cars
  their old value back, `wrong_car` → 0. Package vitest 207/207 (one DSH test updated for R7-01). Edge copies synced.
- Cost: per-book decide ~20–25 % slower (DSH: 50 values 2.5 → 3.1 s); `mm_health` 1.2–1.3 s, read once when the card
  opens. Accepted.
- Order to go live: (1) `docs/manuals_step7_LIVE_apply.sql` (logbook in); (2) `docs/manuals_step7_wrong_cars_LIVE_apply.sql`;
  (3) deploy fleet-ops + worker (car-match "exclude" = done, displacement read); (4) Claude checks live: wrong_car 0,
  worker deciding books again under the new rule.

**Step 7 LIVE (4 Dec ~19:35 UTC, owner: "Yes, put it live").** Rule SQL applied with its logbook line (rule-change row
in, `wrong_car` 70 before); clean-up: **70 links taken off, 7 cars given their old value back, wrong_car 0**. The 4
server files copied to the deploy copy; fleet-ops (smoke passed) + worker deployed. Checked 19:39: no failed calls,
worker every minute, 12 books decided in 4 min, wrong_car still 0 after them; 420 books queued by the rule change
(~2½ h at 3 a minute, nothing to press). Open: the 4 blank-engine KF Pixis Vans need an engine type in Dominion; when
filled, their figures come back by themselves.

**Last step: everything to main (owner, 4 Dec ~17:45 UTC).** When the audit is finished (Step 6, the 18 rows, the Honda
test, refusing non-manuals), ALL unmerged work goes to main, not only manuals: manuals, inventory, InDrive wallet, fuel,
Dominion vehicle screens, CI and the rest.
- **Until then: no merge to main.** Every merge to main redeploys the server from main, which is behind live (Steps 3–5c
  went live from `C:/Roam/Goride-bu25-deploy`), so any merge would roll the live manuals work back. Owner chose no
  local save meanwhile.
- Order: (1) code review of everything not on main, area by area; (2) bring the deploy copy's live server files and
  every applied migration into the repo, so main = live; (3) never upload secrets (e.g. `apps/dash-customer/android/keystore.properties`);
  (4) merge to main area by area, checking live after each (server redeploy from main must match what is live; CI's
  migration list check goes green).

**Later, optional**
- **G3:** end-to-end test on three real pages.
- **G2:** reader stamp + automatic re-read of pages the second read flagged.

## 6. Facts a new chat needs

**Database**
- Supabase project `csfllzzastacofsvcdsc`, Postgres 17.
- `service_role` statement timeout is 30 s.
- The edge gateway cuts a call at 150 s.
- Never restart or resize the database (Disk IO rules in CLAUDE.md).

**SQL on live**
- Claude runs read-only SQL only. Every table or function change is a paste by the owner.
- A migration file is named with the real current UTC time.
- The paste file ends with the logbook line `INSERT INTO supabase_migrations.schema_migrations …`. That line never goes in
  the committed migration file.
- Run every new `LANGUAGE sql` body read-only on live before handing over the paste.
- Per-row helpers must be PL/pgSQL. Postgres 17 re-plans a SQL function that has `SET` on every call.
- To profile: `SET track_functions='all'`, then `pg_stat_get_xact_function_*`, in the same `execute_sql` call.

**Main code**
- `supabase/functions/_fleet-server/`:
  - `maintenance_manual_decide.ts` (decide, second reads, dry run);
  - `maintenance_manual_routes.ts` (`decideDepsFor`: second reads use the saved one-page PDF);
  - `maintenance_manual_reader.ts` (DeepSeek + Gemini; `timeoutMs` option);
  - `maintenance_manual_worker.ts`;
  - `manual_placement.ts`, `bulb_position.ts`.
- Twins: `packages/vehicle-catalog-core/src/manualPlacement.ts` and `bulbPosition.ts`. Keep them in sync.
- Dominion screen: `apps/admin/src/components/admin/maintenance-master/manuals/ManualsTab.tsx`.

**Tests**
- Edge: in `supabase/functions/_fleet-server`, run
  `deno test --no-config --node-modules-dir=none --no-lock --no-check -A manual_placement*.test.ts maintenance_manual_car_match.test.ts maintenance_manual_specs.test.ts maintenance_manual_decide*.test.ts`
  (102 pass on 4 Dec).
- Dominion: in `apps/admin`, run `npx vitest run src/components/admin/maintenance-master src/components/admin/vehicle-catalog`
  and `npx tsc --noEmit -p .`.
- Migration dates: `node scripts/validate-migration-sql.mjs`.

**Deploy copy:** after copying server files into `C:/Roam/Goride-bu25-deploy`, run
`node scripts/edge-route-manifest.mjs --all` then `node scripts/build-edge-bundle.mjs fleet-ops` there.

**Owner deploys**
- `cd C:\Roam\Goride-bu25-deploy; $env:SUPABASE_TELEMETRY_DISABLED="1"; $env:DO_NOT_TRACK="1"; pnpm run deploy:fleet-ops`
- `cd C:\Roam\Goride-bu25-deploy; npx supabase functions deploy maintenance-manual-worker --remote=csfllzzastacofsvcdsc --use-api --yes`

**Paste files on live** (`docs/manuals_step*_LIVE_apply.sql`): steps 2, 3, 3-light, 3-walk-fix, 3-range-copies, 4a, 4b,
4b-speed, 4c, 4c-gearbox, 4d, 4d-speed, 4e, plus the data paste `docs/manuals_r4e04_reset_second_reads_LIVE_apply.sql`.
All are applied.

## 7. Prompt for a new chat

> Continue the manuals audit in `docs/manuals-self-running-audit.md` — read §0–§2 first. Do §2 first: check whether
> the worker has been deployed since 4 Dec 03:00 UTC (if not, give me the deploy command) and whether the 4e check file
> passed. Then help me test new Toyota books (§4): I will upload, you check the result on live. After that, plan
> Step 5 (missing cars) and give me the DSH prompt. Keep replies short and plain; use the exact Dominion button names.
- Third live problem (12:29–12:36 UTC): `mm_final_rule_undo` archived share copies but left them `active`, and step 6
  ("Moved: … another family") does the same. The overlap guard still counted those archived rules, so HiAce Van 2016
  engine oil / oil filter copies kept going to `needs_checking`; each close archived the copy and the share step made a
  new one every minute. Fix (migration `20261208123425`): both guard triggers skip archived rules; undo now retires its
  copies. 5 archived-but-active rows retired, 5 leftover copies retired as duplicates, 31 stale conflicts resolved.
  Rules waiting 105 → 78 by 12:40.
- Cars pass dry review (12:55 UTC): 27 books looked, 8 proposals. Fit manual gearbox (2013–20, 4 books) and Corolla
  manual gearbox (2019+, 3 books) are printed plainly in the books and missing from Dominion → right. GR Yaris
  G16E-GTS was WRONG: the catalogue files that car under model "Yaris" (2020, 2024) and `bookCars` matched by exact
  model name only. Fix: a car of the book's own families whose model name is part of the book's ("Yaris" in
  "GR Yaris", "Camry" in "Camry Hybrid", "HiAce" in "HiAce Commuter") counts as the book's car; another badge on the
  family (Regius Ace on the Hiace family) still gets its own cars. 19 books had such names.
- Cars pass takes a model's oldest edition first (migration `20261208160905`), so the Corolla manual gearbox is added
  from the Sept 2019 book, not a 2021 edition.
- Pixis Van "Except turbo" values (26) were closed as "no car" at 11:48–11:52 in a race: the checker reached them after
  they were reopened but before they were placed again. Placed with the live placement code (non-turbo KF vans 2011–21,
  M/T → 5MT, A/T → 4AT) and reopened with their cars ticked; 4 combined "(… with rear heater)" lines relabelled duplicate.
- Fit manual gearbox car was copied from the run's first car (1.3 L13B) though the book prints its MT figures on the
  1,496 cc pages; fixed by SQL to L15B/GK5 and 14 values reopened. Code fix: `buildMissingVehicle` now takes
  `pageEngineCc` (the one size all the gap's pages share, from the book's `page_engine_cc`) and copies a car of that
  size first; both the cars pass and the check screen's add-car path pass it. Test: "a Fit book's manual gearbox on
  its 1,496 cc pages copies the 1.5 car".
