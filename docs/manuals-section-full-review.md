# Manuals section — full review, start to finish

**Status:** analysis only. No code, database, deployment or commit change.
**Date:** 29 November 2026 (reviewed 19:16–19:40 Jamaica time / 00:16–00:40 UTC).
**Scope:** Dominion Manuals (`apps/admin/src/components/admin/maintenance-master/manuals/**`), the Vehicles screens that read what it writes, and the maintenance-manual server (`supabase/functions/_fleet-server/maintenance_manual_*`). Fleet and Driver are affected only through the schedules the same functions feed.

**The rule this review judges everything against:** the manual is law. The catalogue is the list of cars Roam runs on; the maker's manual and maintenance note feed and verify it; a catalogue value that differs is overwritten by the manual (old value kept in History). Nothing is guessed: what Roam cannot prove, it asks the owner once.

---

## How this was verified

- **Live, read-only SQL** on `csfllzzastacofsvcdsc` at 00:16–00:40 UTC on 29 Nov. Every number below was run; the statements are in the appendix. No writes.
- **Code and function bodies read** at branch `parts-auto-match`; database functions read with `pg_get_functiondef` (they are the real behaviour, not the migration files).
- **The section changed under me again.** On 28 Nov 23:50→29 Nov 00:03 UTC four more C-HR books were uploaded: `4f3269da` (JP, 460 pp), `23c6216a` (JP, 420 pp), `192648b3` (JP 2019, 432 pp), `066ea17a` (OTHER, 516 pp). That makes **five C-HR books in all** and **8 books, 243 spec rows, 767 (value, car) pairs, 27 note rules** live.

| Book | Market | Doc | Pages read | Rows | On cars |
|---|---|---|---|---|---|
| `82eb6ba9` Toyota C-HR (Toyota Europe edition) | GEN | owner's | 16 | 43 (42 active) | 42 rows × 4 cars = 140 |
| `4f3269da` C-HR 2017 (JP, hybrid values) | JP | owner's | 7 | 32 draft | 128 |
| `23c6216a` C-HR 2017 (JP, 1.2T values) | JP | owner's | 7 | 32 draft | 120 |
| `192648b3` C-HR 2019 (JP, 1.2T values) | JP | owner's | 8 | 29 draft | 99 |
| `066ea17a` C-HR 2018 (US 2.0 values) | OTHER | owner's | 10 | 29 draft | 114 |
| `a9a56b3f` Roomy 2021 (JP) | JP | owner's | 8 | 42 (36 active, 6 rejected) | 63 |
| `8d01c2c7` Roomy 2019 (JP) | JP | owner's | 8 | 36 active | 91 |
| `155b08f1` Roomy June 2021 maintenance list (JP) | JP | schedule | 1 | 0 (27 rules) | — |

Catalogue: 2,681 versions, `vehicle_catalog.market` blank on all of them (still), 9 Toyota C-HR versions across **7 flat platform rows** (all `parent_id = null`).

---

## §0 The five worst problems, in plain words

1. **A book is filed against the wrong part of the model, so its values land on the wrong engine.** All five C-HR books are attached to the NGX10 and NGX50 platform rows only — the two 1.2-turbo families, 4 of the 9 C-HR versions. The genuine 1.8/2.0 hybrid cars (ZYX10, ZYX11, MAXH10, ZYX20) and the 2.0 petrol (ZGX10) sit in their own flat families and are never reached. So the Japanese **hybrid** book (`4f3269da`: power-control-unit coolant 1.4 L, 0W-16, 43 L tank, ATF WS) and the **US 2.0** book (`066ea17a`: FMVSS brake fluid, CVT 7.2 L, 4.2 L oil) both tick the 1.2-turbo cars, and the hybrid/2.0 cars get nothing.

2. **The book's own engine is never read or stored, and an unplaceable remark ticks everything instead of nothing.** There is no engine column on `maintenance_manual`; the identify prompt only says to *find* the engine page (`maintenance_manual_identify.ts:342`). When `tickVersions` cannot place a remark it returns **all** versions (`maintenance_manual_spec_prompt.ts:537`), and a row with no remark ticks all versions too (`:469`). That is why "Power control unit 1.4 L" is ticked on all four 1.2-turbo cars (live: 2 rows of `4f3269da` are `uncertain` and tick all 4). This is the exact opposite of "nothing is guessed".

3. **Several editions of one model can all be checked, and the last approval silently wins.** Nothing prevents four C-HR books from being approved on the same car; the write is an upsert on `(spec_key, vehicle_catalog_id)` / the catalogue column, so the last approver wins with no record of the loser. The model page's "Used first / Backup" chip (`ManualModelPage.tsx:114-124`) is a display sort, not the writer. Two 1.2-turbo JP books (`23c6216a` 2017, `192648b3` 2019) overlap in dates and tick the same cars today.

4. **The same figure is read twice and both rows wait for approval; the same PDF can come back.** `maintenance_manual_replace_page_specs` de-duplicates only **within a page** ("The same value read twice on one page is one value"), so a summary page plus a specification page produce two identical rows: `4f3269da` has 7 keys twice (oil capacity, oil with filter, oil grade, front/rear tyre, fuel grade, tank). The unique key on a PDF is `(platform_id, file_sha256)` only, so the same file is allowed on another family, and two books already share the title "Toyota C-HR 2017 owner's manual".

5. **"Verified" means one approved figure, and it is already inflating.** `catalog_verification` returns `verified` as soon as *any* active spec row sits on a car (`catalog_verification` body: `WHEN EXISTS (SELECT 1 FROM vals …)`). Live: **10 of 2,681 catalogue versions and 2 of 1,225 models are "verified"** — four of those ten are the C-HR 1.2-turbo cars verified by the European book this review says is misapplied, and the model page pill reads "Verified by a manual" while the line beneath it admits "N figures come from the book; the rest is still placeholder data".

The planned market work (`docs/catalogue-market-design.md`, §13) fixes a sixth structural gap — where a car's market lives and which cars a book may fill. It does **not** fix 1–5, which are engine, edition, duplicate and verification problems; the build order below makes them one piece of work.

---

## 1. Upload — what the owner is asked

**What the code does.** The dialog is one flow: choose the PDF → the browser reads the first 15 + last 3 pages' text and every page's running header, and pictures for a scan → `POST /maintenance-manuals/identify` → the form is filled and the owner only corrects. The upload is blocked until: a file, a successful read, at least one matched family, a market **and** a country, a title, and at least one page (`UploadManualDialog.tsx:223-241`). Families are **not** chosen by the owner: they are the server's match (`:211`, `:222`). The upload itself sends `platform_id` + `extra_platform_ids` from that match (`:248-263`), plus make/model, market, title, sha, pages, offset, doc type and the build run.

**What it should do.** The owner should confirm three facts about the document that the system cannot guess — the **market**, the **engine/variant** it is written for, and the **edition date** — and everything else should be read. Today only market is asked, and the list of markets is wrong (finding 1.2).

**Findings**

- **1.1 — The required market is one of four codes, and Europe/GCC collapse into "export".** `MARKETS = ["JM","GEN","JP","OTHER"]` (`maintenance_manual_identify.ts:32`, `manualsApi.ts:30-37`); `toMarket()` maps `gcc` and `europe` to `GEN` (`identify.ts:94`). Live proof: the Toyota Europe book is stored as `GEN` (`82eb6ba9`) and the US book as `OTHER` (`066ea17a`). **Fix:** the seven-code list of `docs/catalogue-market-design.md` §1 in every place a market is typed or shown, and `null` (ask) instead of `OTHER`.
- **1.2 — The book's engine is never asked.** No control, no column, no field in the identify answer. **Fix:** `maintenance_manual.engine_code` (+ `engine_note` for "whole line"), read from the engine page at identify and required when the model has more than one engine (finding 2.2).
- **1.3 — The upload scope is the code-matched families only, and nothing adds the others.** `targets = matched` (`UploadManualDialog.tsx:211`), `bookVehicle` only verifies make/model words in those families (`maintenance_manual_routes.ts:837`). For the C-HR that means 2 of 7 families (finding 3.1). **Fix:** the dialog lists **every family of the make + model** with the code-matched ones pre-ticked, and the rest one click away (the value gate below then decides per car).
- **1.4 — Two books can carry one title.** `4f3269da` and `23c6216a` are both "Toyota C-HR 2017 owner's manual" (live). No unique constraint on `(make, model, market, doc_type, title)`. **Fix:** the title is built with the edition/printed date, and a same-title book in the same make+model+market asks "this looks like the same edition" before it is saved.
- **1.5 — A duplicate upload is only stopped per family.** The unique index is `(platform_id, file_sha256)`; the same PDF can be uploaded under a second family (the "three copies of one PDF" incident), and a book with no queued page can be reused and re-pointed (`routes:877-929`). **Fix:** one unique index on `file_sha256` alone, and a warning (not a block) when a book with the same make+model+market+edition already exists.
- **1.6 — A book whose specifications chapter was not found still uploads.** The blocker only needs `pdfPages.length > 0` (`UploadManualDialog.tsx:239`); the identify answer's `pages` field is trusted. **Fix:** when `fields.pages.sure` is false, or the list is only the front/back pages, the form says "Roam did not find the specifications chapter" and the owner picks the page range before Upload.
- **1.7 — `doc_type` is a two-value guess with no evidence shown.** `toDocType()` (`identify.ts:108-114`) is reasonable, but the form never shows *why*. **Fix:** show the reader's one-line reason beside the kind (the field confidence is already returned).
- **1.8 — Nothing records the document's language.** `country` is read and shown but not stored on the row (only `market` is). **Fix:** store `country`; use it to refuse a market that contradicts the printed country (finding 2.5).

---

## 2. Identify — what the document is

**What the code does.** One DeepSeek call on the opening/back pages plus the running headers (`buildIdentifyPrompt`, `identify.ts:286-363`) answers make, model, `model_codes`, printed date, first-edition date, model year, country, market, doc type, title, page offset and the pages worth reading, each with a sure/reason. The offset is recounted from the printed page numbers (`:696-734`). `matchCatalogueFamily` (`:577-639`) then picks families: make+model word for word, the printed chassis codes against the **family label**, the build month inside a version's years, and "one generation" as "the surviving families share a year". The route returns every matched family, the build run and the unsure fields (`routes:641-701`).

**What it should do.** It should answer the two questions that decide placement — **which engine/variant is this book for** and **which market** — with evidence, and it should never let a whole-line book be filed against a subset of the line.

**Findings**

- **2.1 — `toMarket` turns Europe and the Gulf into "export", and an unknown country becomes "OTHER".** `identify.ts:94` (`gcc|europe → GEN`), `:267` (`toMarket(country) ?? "OTHER"`). Live: `82eb6ba9` GEN (Europe), `066ea17a` OTHER (US). **Fix:** the seven-code mapping, and `null` for a country Roam cannot place.
- **2.2 — The engine is never read, though the prompt tells the reader to find its page.** `identify.ts:342` ("the page that names the engine") has no matching field in the answer (`parseIdentifyAnswer`, `:255-283`) and no column to land in. **Fix:** add `engine` and `engine_codes` to the identify answer, read the engine-table page as part of `pages`, and store them on the manual.
- **2.3 — Families are matched against the platform label's code words, not the cars' codes.** `codeWords(row.family.label)` (`identify.ts:607`): each C-HR family's label is a single chassis code, so a book that prints ZYX10 can only ever match the ZYX10 family, and a book that prints a code no label carries falls back to "families whose label has no code" — none for the C-HR — i.e. `not_in_catalogue`. **Fix:** match the printed codes against the **cars'** `chassis_code` / `full_model_code` as well as the label, and return every family of the model with a note of which code each matched.
- **2.4 — "One generation" is decided by overlapping years, which every C-HR family satisfies.** `shareAYear` (`identify.ts:628`, `:532-538`) accepts several families when their years overlap; all 7 C-HR families run 2016–2023. So a whole-line book is accepted as "one generation" and filed against whichever families the codes happened to match. **Fix:** when several families of one model cover the same years, require the printed codes to select them; otherwise return `several_generations` and ask.
- **2.5 — The market is not checked against the country or the book's language.** `country` is read (`:257`) and used only as a fallback for the market (`:267`). **Fix:** store `country`; show "the book is written for the United States but the market is Export" and let the owner settle it once.
- **2.6 — The build run is computed across every matched family, so four of the five C-HR books claim 2016–2023 and the fifth 2018–2023.** Live: `year_from 2016, month_from 12` for `4f3269da`, `23c6216a`, `82eb6ba9` (no month); `2018-05` for `192648b3`; `2016` for `066ea17a`; every one ends 2023. A 2017 book therefore claims to cover the 2023 car. **Fix:** take the run from the **engine/variant and edition** (first edition → the end of that variant's catalogue run), not from the union of the families.
- **2.7 — The identify answer is not stored, so nothing can be audited later.** The route returns the match and the fields, but the row keeps only the chosen values. **Fix:** store the reader's answer (make/model/codes/engine/country/unsure fields) in a jsonb column — one column, and it answers "why did Roam think this book was JP?" forever.

---

## 3. Which cars a book covers

**What the code does.** Four different scopes exist, and they disagree:

| Scope | Where | Rule |
|---|---|---|
| Pre-tick list (what the screen offers, what `tickVersions` chooses from) | `routes:1789-1800` → `plainFamilyVersions` (`:159`) + `versionsInYears` | platform + children, filtered by make+model and the book's run; **limit 200** |
| Worker pre-tick list | `maintenance_manual_worker.ts:291-303` → `job_db.loadVersions` (`:257-302`) | same, **limit 200** |
| Missing-vehicle scan | `routes:244-271` `bookCars` | **make + model only**, ignores the platform, `select("*")`, **limit 300** |
| Write gate | `maintenance_manual_spec_approve` | platform/`extra_platform_ids` + children + make/model + year overlap |

**Findings**

- **3.1 — A book's scope is the platform row(s) it was filed under, and the C-HR's 7 families are flat.** Live: `vehicle_platform` for C-HR = NGX10, NGX50, ZYX10, ZYX11, MAXH10, ZYX20, ZGX10, **all `parent_id = null`**; every book has `platform_id = NGX10` + `extra = [NGX50]`. The 4 cars reached are the 1.2-turbo ones; the 5 hybrid/2.0 cars are unreachable for every book. This is the root cause of live cases 1 and 2. **Fix:** the book's scope is "every version of this make+model" and the **value gate** (market, engine, drivetrain, dates) decides per row; `extra_platform_ids` stops being a whitelist and becomes a hint.
- **3.2 — `bookCars` and the tick list use different scopes in the same screen.** `bookCars` sees all 9 C-HR cars (`:249-256`); the tick list sees 4 (`:1789-1800`). So a value can be "missing" in the scan and unreachable in the ticks, or vice versa. **Fix:** one function returns the book's cars; every caller uses it (this is also the fix for the market design's §5).
- **3.3 — There is no engine, gearbox, drive or market gate anywhere in "which cars".** `maintenance_manual_fits_car` checks **make + model only** (live function body: no years, no platform, no market); `maintenance_rule_fits_car` adds years and the rule-name remark; `spec_approve` adds platform + family + years. Nothing knows the book's engine. **Fix:** one gate — `manualCoversCar(manual, car)` — with make/model, market, engine (when set), drivetrain/gearbox (when the book declares them), the build run and the family, used by all four call sites.
- **3.4 — `maintenance_manual_fits_car` is weaker than the write gate.** It is used by `maintenance_manual_share_rules`, `catalog_note_rule_counts`, `catalog_verification_summary`; today a 2016 book "fits" a 2023 car of the same model. **Fix:** the single gate above, used in `fits_car` too.
- **3.5 — The years overlap test is right, but the book's years are wrong** (finding 2.6), so in practice every C-HR book covers every C-HR car by date. **Fix:** 2.6.
- **3.6 — Two silent truncations.** `loadVersions` limit 200, `bookCars` limit 300. A family with more versions loses cars with no message. **Fix:** page the read or refuse with "this family has more versions than Roam can place in one book — narrow the book".
- **3.7 — Badge twins are correctly excluded** (make+model filter, `job_db:279-280`, `spec_approve` body). Keep.

---

## 4. Duplicates and editions

**What the code does.** `(platform_id, file_sha256)` is unique (`maintenance_manual_file_once_per_family`). Nothing else is. Any number of `checked` books can sit on one family. The winner between them is whoever approved last: `catalog_spec_value` is unique on `(spec_key, vehicle_catalog_id) WHERE scope='variant'` and the catalogue columns are plain columns, so every approval overwrites.

**Findings**

- **4.1 — The same PDF can exist under two families, and under two rows after a re-upload.** Evidence: unique index definition (live), the three-copy C-HR incident (`docs/maintenance-enterprise-rebuild-review.md:36`). **Fix:** unique index on `file_sha256` alone; the existing "reuse an unfinished upload" path stays.
- **4.2 — Two books share one title** (`4f3269da`, `23c6216a`, both "Toyota C-HR 2017 owner's manual"). **Fix:** 1.4.
- **4.3 — Editions: the last approval wins, silently.** Live: the European book has 42 active rows on 4 cars; the four new books' 120 values are drafts, all ticked on the same cars. Approving any of them rewrites the car and no screen says which book is now the car's source. `maintenance_manual_spec_approve` records `source_note` ("Read from <title> … page N") on each write, so the *car page* can say it, but the *check screen* cannot compare. **Fix:** one rule — **the newest edition that covers the car wins** — enforced in the approve function: refuse a write when an active value for the same key already comes from a newer book covering the same car, and say which book. The model page's "Used first/Backup" then shows the same rule instead of a market sort.
- **4.4 — "Used first / Backup" is decorative.** `usedFirstIds` sorts checked manuals by `MARKET_RANK` (`ManualModelPage.tsx:114-124`, const at `:50`). It does not consider the cars, the edition, or what was approved. **Fix:** derive it from 4.3.
- **4.5 — The same figure read twice stays twice.** `maintenance_manual_replace_page_specs` de-dupes with `DISTINCT ON (kind, key, applies_to, value)` **within one page only** (function body, the `once` CTE). Live: **7** duplicate keys in `4f3269da` (oil capacity, oil with filter, oil grade, front/rear tyre, fuel grade, tank), 2 in `23c6216a` (front/rear tyre), 1 in `192648b3` (tank), 1 in `066ea17a` (spare), 1 in `82eb6ba9` (spare). **Fix:** de-dupe across the whole manual on `(manual_id, kind, key, coalesce(applies_to,''), value)` — a partial unique index plus a merge in the replace function — and keep the older row's cars when merging.
- **4.6 — A re-read can also re-open an approved row as a draft with the same value** if only the remark differs (the de-dupe key includes the remark). **Fix:** the same unique key as 4.5, with the remark normalised.

---

## 5. Reading

**What the code does.** A cron calls a worker (`maintenance-manual-worker`, every minute) which claims up to 3 pages under a 90 s budget, cuts each page out of the PDF, sends it with the specs prompt (owner's manual) or the interval prompt (note), and writes drafts through `replacePageDrafts` / `replacePageSpecs`. Retries: 3 attempts, exponential backoff, the reason kept on the page (`worker:327-336`, `pageErrorText:15-26`). One book is downloaded once per run (`:206-217`). Page pictures are cached for the screen (`:231-242`).

**Findings**

- **5.1 — Fail-open ticking.** `tickVersions`: no remark → `{ ids: all, resolved: true }` (`specs_prompt.ts:469`); a remark it cannot place → `{ ids: all, resolved: false }` (`:537`); tyres and bulbs always → all versions (`:559-561`). Fail-open is why the hybrid book's rows sit on the 1.2 cars. **Fix:** fail-closed — an unplaceable remark ticks **nothing**, `confidence = 'uncertain'`, with the note "the page says X; Roam cannot place it — choose the cars"; tyres/bulbs tick only the cars the gate allows.
- **5.2 — The specs prompt has no notion of the book's variant.** It asks for one row per engine/drive/market remark (`specs_prompt.ts:290-301`) but nothing anchors the reading to the book's own engine, and the reader is asked to skip pages that would prove it. **Fix:** pass the book's engine into the prompt ("this book is for the 8NR-FTS"), and drop rows printed for another engine only when the page says so.
- **5.3 — "Gasoline engine" / "Power control unit" are not version words.** `namesVersion` (`:419-421`) only knows drive/turbo/hybrid/diesel/gearbox/engine-code words, so both remarks fall through to "tick all, uncertain" (live: 2 rows). **Fix:** a "part of the car" phrase table (engine, power control unit, intercooler, transaxle, differential, transfer) that maps to catalogue attributes (`engine_type`, `engine_code`, drivetrain) or to "ask".
- **5.4 — Duplicate reads across pages** (finding 4.5). **Fix:** 4.5.
- **5.5 — Interval rows found on an owner's manual become rules without a check that the part is a service item.** `worker:283-289` writes them with the same confidence logic as a note. **Fix:** an owner's-manual interval is always `uncertain` until approved, and the rule's name says the book is an owner's manual.
- **5.6 — A failed page is silent outside its document page.** 3 tries then `failed`; no notification, no "N pages failed" on the library row unless opened. Live: 0 failed. **Fix:** the document card and the library row show "N pages could not be read" with a Read again action.
- **5.7 — A model answer that is not valid JSON loses the page.** `parseSpecsPage` is fed the parsed JSON; a truncated answer throws and the page is retried (`worker:321`). **Fix:** salvage a top-level `specs` array from a truncated answer before failing (the reader already reads text, not a strict API schema).

---

## 6. Placing values on cars

**What the code does.** `buildSpecDraftRows` (`specs_prompt.ts:545-588`) ticks each row by `tickVersions(placingRemark(...))`, stores the ticks in `version_ids`, and sets `confidence = likely | uncertain`. `placingRemark` (`:404-416`) lets a transmission-fluid value's own name place it by gearbox. The Dominion screen keeps **its own copy** of all of this (`specsFormat.ts` `ticksFromLabel`, `CheckSpecsView.tsx` `auto`), with a test that they agree (`specsFormat.test.ts:86-105`).

**Findings**

- **6.1 — Two implementations of the same rule, kept in step by hand.** Server `specs_prompt.ts` vs Dominion `specsFormat.ts` (same regexes, same branches, two files). Drift is a matter of time; the market design already proposes the one-module + Deno mirror fix (§13). **Fix:** the shared `@roam/vehicle-catalog-core` module + `_fleet-server` mirror with a drift test.
- **6.2 — Fail-open (5.1).** **Fix:** 5.1.
- **6.3 — "Automatic transmission" never matches a CVT car.** The catalogue writes `CVT`/`eCVT`; `hasGearbox(…, 'automatic')` tests `\d*h?at\b|automatic|dct|dsg` (`specs_prompt.ts:380-385`). Live: `23c6216a`'s CVT fluid and 7.4 L rows (remark "Automatic transmission") tick **0 cars**, while the same book's unremarked CVT row ticks 3 via `placingRemark`. **Fix:** for a Toyota-style book, `automatic transmission` = any non-manual gearbox (CVT/eCVT/AT), with "except CVT" still respected.
- **6.4 — An engine code that no car in scope has is silently dropped or offered as a new vehicle.** With the hybrid families unlinked, a `2ZR-FXE` remark in `4f3269da` finds no version; the missing-vehicle scan (`bookCars`, all 9 cars) *does* see the hybrid, so no banner appears and the value simply waits with no car and no explanation. **Fix:** 3.1/3.2 (one scope), and when a row names an engine that exists in the catalogue but not in the book's scope, say so and offer "use this book for those cars too".
- **6.5 — Market remarks are the old "outside the EU" shortcut** (verified: `marketOf`, `MARKET_WORDS`, the "Other market" chip). **Fix:** the corrected phrase table in `docs/catalogue-market-design.md` §4 (the owner's 28 Nov correction: "Except EU area" in a European book is the non-EU European countries, so it ticks EU cars only).
- **6.6 — The tyre/bulb "all cars" rule ignores the variant.** Three tyre sizes (16/17/18 inch) are all ticked on every car (live: `82eb6ba9` front/rear × 3 sizes) and the remark ("17-inch tires") is only information. **Fix:** keep all sizes as separate rows (a car can have one), but let the remark narrow when it names a wheel size that the catalogue has.
- **6.7 — A missing-vehicle suggestion can be built from the wrong family.** `buildMissingVehicle` picks the template from `inRun[0]` (`missing.ts:120`) and a drivetrain family from `siblingFamilies` — with several flat families the "closest car" is arbitrary. **Fix:** 3.2 and require a matching engine/drivetrain template.

---

## 7. Missing vehicles

**What the code does.** `findMissingVehicles` (`missing.ts:55-76`) runs `tickVersions` over the book's rules and spec rows; when the remark names a kind of car no in-run car has, it proposes one. `buildMissingVehicle` (`:107-157`) builds the row from `SHAPE_FIELDS` (`:79-95`) + the engine from any car with that code + the book's dates. `POST /add-missing-vehicle` inserts it with `added_from_manual_id`, links it (`apply_vehicle_catalog_links`), writes the book's approved values that fit it, and ticks waiting ones (`routes:1646-1710`).

**Findings**

- **7.1 — A car built from a book has no market.** `SHAPE_FIELDS` has no `market`, and the route inserts as-is. Live: both cars ever added this way have `market = null` (`220597fc` Roomy 1KR-VET, `c39e6810` C-HR MT). **Fix:** the new car takes the book's market + provenance (`docs/catalogue-market-design.md` §6).
- **7.2 — The new car is built from an arbitrary template across all families.** See 6.7. **Fix:** template from the book's own scope and engine.
- **7.3 — The scan sees cars the ticks cannot.** 3.2. **Fix:** 3.2.
- **7.4 — "Leave it out" (reject) is permanent and needs a reason, which is right**; keep.
- **7.5 — Linking a family can erase a reading's warning.** `add-to-family` re-ticks waiting values with `placingRemark` (correct — `routes:1538`), but when the remark resolves it writes `confidence: "likely"` **and `draft_note: null`** (`:1543-1544`), which also wipes a note that had nothing to do with the family ("the page was hard to read - check this value"). **Fix:** clear only the note this action answers ("this family has no … version"); leave any other note in place.

---

## 8. Check screens

**What the code does.** `CheckNumbersPage` chooses the screen: an owner's manual with spec rows → `CheckSpecsView` (`CheckNumbersPage.tsx:161-177`); otherwise the numbers screen. `CheckSpecsView`: the page on the left, one card per value on the right, a bulk bar with **Approve all N Roam is sure of** and **Approve the N the catalogue already has**, per-row Approve / Reject / Edit, missing-vehicle and other-market panels, and a "read only" state when nothing is left. "Sure" = not missing, not another market, and (`confidence !== 'uncertain'` or the remark resolved) (`CheckSpecsView.tsx:107-108`).

**Findings**

- **8.1 — "Sure" is defined by the reader's confidence, not by proof.** A row the writer pre-ticked with `likely` is sure, even when the tick came from fail-open ("no remark → all versions"). Live: `4f3269da`'s 0W-16/ATF WS/43 L rows are `likely` and tick all 4 cars; the bulk button would write them. **Fix:** after 5.1, a row is sure only when its ticks came from a resolved remark **or** the book has exactly one variant, and always when the gate (3.3) leaves exactly one engine.
- **8.2 — Nothing warns that the book's engine or market does not match the cars.** The header shows the market chip and the title only. **Fix:** a banner "this book is the 1.8 hybrid edition; the cars it is ticked on are 1.2 turbo — these values belong to other cars" driven by the gate.
- **8.3 — A note becomes "checked" on the first approval, even with drafts left.** `maintenance_manual_approve` sets `status='checked'` whenever any rule is approved (function body). The spec path only finishes when nothing is left (`finishIfDone`, `routes:354-377`). **Fix:** the note path uses `finishIfDone` too.
- **8.4 — The versions offered are the book's scope only.** `detail.versions` = the 4 linked-family cars (`routes:1789-1800`), so the owner cannot tick a hybrid C-HR value on the hybrid car even when they know it is right. **Fix:** 3.1.
- **8.5 — Check numbers hides the rules shared with another family.** The detail lists only `platform_id = row.platform_id` (`routes:1763`), so a linked family's approved copies are invisible. **Fix:** show them grouped by family, read-only.
- **8.6 — Edit changes the value text only.** `patchSpec` sends value + version_ids (`CheckSpecsView.tsx:644-655`); the remark, kind and key cannot be corrected. **Fix:** allow the remark to be edited (it drives placement) with the same evidence trail.
- **8.7 — The "read only" state depends on the book's status and leftovers**, and can hide a book whose rows were all rejected (0 left → read only) — correct, but it reads like "done". **Fix:** the read-only line says how many values were rejected and why.

---

## 9. Writing to the catalogue

**What the code does.** `maintenance_manual_spec_approve` (function body) validates the car (platform/`extra_platform_ids` + children, make/model, year overlap), then writes: `vehicle_catalog.engine_oil_capacity_l|coolant_capacity_l|fuel_tank_capacity` for those three keys; `vehicle_tyre` (one row per position+size, `ON CONFLICT (vehicle_catalog_id, position, size)`); `vehicle_bulb` (one row per position); everything else into `catalog_spec_value` (unique per variant+key). Every write goes through `mm_spec_history` → `dominion_audit_log` (`action='spec_approve'`). Live: 570 history rows, 61 tyres, 108 bulbs, 11,519 `catalog_spec_value` variant rows, 302 cars with an oil capacity.

**Findings**

- **9.1 — Last write wins (4.3).** **Fix:** 4.3.
- **9.2 — "Verified" from one figure (0.5).** `catalog_verification`: `verified` when any active row is on the car. **Fix:** report per key ("8 of 12 printed figures come from the book"), and only call a car verified when every figure the catalogue needs is present from a book that covers it; the pill reads "Partly from a book (8/12)" otherwise.
- **9.3 — The car's own value can come from a book that the gate would now reject.** Live: the European book's 3.7 L / 0W-20 / 50 L sit on the JP 1.2 cars. **Fix:** the gate + a one-off reconciliation report (which catalogue values came from a book that no longer covers the car) — report first, never auto-delete.
- **9.4 — A rejected value keeps its `version_ids`,** so "reject" and "leave it out" leave cars attached to a row that is not used (live: 6 rejected rows in `a9a56b3f` still carry 12 pairs). **Fix:** reject clears `version_ids`.
- **9.5 — The approve-all path silently skips rows with no cars** (`routes:2493-2498`) and the message counts only what it wrote. **Fix:** the message names the skipped rows ("3 values have no car — the book does not say which cars they are for").
- **9.6 — Tyres with several sizes for one position coexist, and nothing marks which one a car has.** Live: 3 front sizes on each of the 4 cars. **Fix:** the `is_optional` flag already exists — require exactly one non-optional size per position per car at write time.
- **9.7 — Re-reads are safe for approved values** (`replace_page_specs` keeps active rows) — confirmed, keep.

---

## 10. Service schedules from maintenance notes

**What the code does.** A schedule book's rows become `maintenance_task_templates` drafts (`draft.ts`: `draftTaskCode` per manual+page, `draftTaskName` with the printed remark, `isCarRemark`, `splitByCar`, `splitTwoPartLines`), approved by `maintenance_manual_approve`, shared to linked families by `maintenance_manual_share_rules`, guarded by `trg_mtt_overlap_guard_before/after`, and read per car by `mm_pick_part_rule` (`maintenance_rule_fits_car` + `mm_market_rank` + `t.date`), `schedule_for_variant` and `catalog_schedule_sources`.

**Findings**

- **10.1 — A rule's cars are decided by the remark in its name, and there is no engine/market gate.** `maintenance_rule_fits_car` knows make/model, dates, turbo, 2WD/4WD, CVT/manual and engine codes — not the book's engine or market. **Fix:** the same gate (3.3) before the remark tests.
- **10.2 — The market rank outranks the right book.** `mm_pick_part_rule` orders by market rank `JM 1 · GEN 2 · JP 3 · OTHER 4` (`mm_market_rank`), so for a Japanese car a *general export* rule beats the Japanese note. That is the old doctrine ("Jamaica first, then nearest, then Japan"), and it is the opposite of "only the right market". **Fix:** the market gate (a rule applies only to cars of its own market) and the rank becomes a same-market tie-break.
- **10.3 — The overlap guard keeps two different-market rules active on purpose** (`trg_mtt_overlap_guard_before`: `AND NOT (t.market <> NEW.market)`), which is only safe once the market gate exists. **Fix:** keep the exemption, but it can no longer be reached for two markets once 10.2 ships.
- **10.4 — A note becomes "checked" too early** (8.3). **Fix:** 8.3.
- **10.5 — `maintenance_rule_fits_family` (used for sharing) tests only drive and turbo**, not the engine code or market; a shared copy can therefore be created for a family whose cars are a different engine. Live: the June-2021 note's 27 rules, 0 open conflicts, reach exactly **3 Roomy cars** (`3ed7c48e`, `007d4cad`, `ddf1d527`; verified with `maintenance_rule_fits_car('Engine oil', …)`). **Fix:** share only when at least one car passes the full gate.
- **10.6 — The rule's remark is read from the tail of the task name** (`ruleRemark`, `missing.ts:46-49`), so a part whose printed name ends in parentheses is misread. **Fix:** store the remark in its own column (`maintenance_task_templates` already has `draft_note`; add `applies_to`) and stop parsing names.
- **10.7 — The Fleet app's due list is the real consumer**, and it changes the moment the gate ships (see the build order's "ships together").

---

## 11. Library and model pages

**What the code does.** `ManualsTab` (748 lines) is the library: makers → models → documents, with waiting/reading/checked lists and search; `ManualModelPage` (534) is the model shelf (Documents / Specs / Service schedule tabs), with the cover cards and the "Used first / Backup" chip; `library/ModelSpecsPanel.tsx` (453) shows one value per car version with every book and page, and the service schedule from `catalog_schedule_sources`; `library/Coverage.tsx` draws the build-period ribbon; `library/MissingVehicles.tsx` is the banner; `ManualDocumentPage` is the document page.

**Findings**

- **11.1 — The counts are honest about waiting rows but not about coverage.** The document card counts only rows that are not active/rejected (`ManualModelPage.tsx:218-222`) — good. The verified line ("10 of 2,681") is not (0.5). **Fix:** 9.2.
- **11.2 — "Used first / Backup" is a market sort** (4.4). **Fix:** 4.3.
- **11.3 — A model's version chips are the union of its books' versions,** so a car in an unlinked family never appears on the model page either. **Fix:** 3.1.
- **11.4 — The library shows a book once per family it covers** (by design), so the same book can appear twice in the maker list with the same counts. **Fix:** group by book (`file_sha256`) and list its families on the card.

---

## 12. Security and reliability

**What the code does and what is right.**

- **Tables are server-only.** `vehicle_catalog`, `vehicle_platform`, `maintenance_manual`, `maintenance_manual_spec_row` each have a `no_direct` RLS policy for `authenticated` (verified `pg_policies`). The app reads them only through the edge service role.
- **The RPCs are service-role only** (`pg_proc.proacl`: `maintenance_manual_spec_approve`, `maintenance_manual_approve`, `maintenance_manual_share_rules`, `catalog_verification`, `mm_pick_part_rule`); `maintenance_manual_fits_car` and `maintenance_rule_fits_car` are also executable by `authenticated`, which they need not be — they leak "does this book fit this car" to any signed-in user.
- **The worker is a cron job** (`maintenance-manual-worker`, every minute → `private.invoke_maintenance_manual_worker()`), with a worker lease (120 s), page leases (180 s), `sweep_stuck`, 3 attempts and backoff.
- **Every route has an auth gate**: `requireAuth()` plus `assertCatalogWriteResponse` (upload, identify, add-missing-vehicle, edit, reread), `assertCatalogGovernResponse` (approve, reject, stop, approve-specs, reject-spec), `assertPlatformStaffResponse` (reads).

**Findings**

- **12.1 — Two fit functions are callable by any signed-in user.** **Fix:** revoke `authenticated` from `maintenance_manual_fits_car` and `maintenance_rule_fits_car` (nothing in the client calls them).
- **12.2 — Silent failures.** `finishIfDone` is called with `.catch(() => false)` (`routes:1740`, `:1843`, `:2524`); share-rules errors are logged only (`:1513-1514`); the recompute after an approval logs and continues (`:2124-2131`). A failed share leaves one family without the rule and no one knows. **Fix:** collect these into the response message ("the 4WD family did not get the rule: …") and log a structured event.
- **12.3 — Failed pages are invisible until the document is opened** (5.6). **Fix:** 5.6.
- **12.4 — No backpressure on the identify call.** One call per upload, 30 s timeout, no rate limit beyond the auth gate. Acceptable at this volume; note only.
- **12.5 — The worker downloads the whole PDF per run** (up to 100 MB) — memory, not database. Note only.
- **12.6 — Disk IO (CLAUDE.md).** Nothing in this review adds a heavy database path: the reads are single-table aggregates on ≤2,681 rows, the writes are row-level, no ledger table, no `select *` in new code, no cron or role setting touched. The one structural job (dedupe index, finding 4.5) rewrites a 243-row table.

---

## The live cases, one by one

**Case 1 — `4f3269da` "C-HR 2017 owner's manual" (JP, 460 pp): hybrid values ticked on the 1.2 turbos.**
What is on the row: 32 drafts, every one ticked on the same **4 cars** — `CBA-NGX10`, `CBA-NGX50`, `3BA-NGX10`, and the model-code-less manual-gearbox `NGX10`. The values are the 1.8 hybrid's: power-control-unit coolant 1.4 L, engine coolant 5.4 L, oil grade **0W-16**, oil 3.9 L / 4.2 L with filter, transmission fluid **ATF WS** 3.6 L, tank **43 L**. Nothing has been written to the catalogue from this book: **32 rows, 0 active**.
Why: three causes compose. (1) The book is filed on NGX10 + NGX50 only — 2 of the C-HR's 7 flat families (§3.1) — so the hybrid cars are outside its scope; (2) the book's engine was never read or stored (§2.2), so nothing could refuse a hybrid book on a 1.2-turbo family; (3) rows whose remark Roam cannot place tick **every** car in scope (§5.1) — "Gasoline engine" and "Power control unit" are not version words (§5.3), so both fall through to all 4.
What stops it: the engine field + gate in Release A. The book declares `2ZR-FXE`; `gateCovers` refuses every `8NR-FTS` car; the scope becomes all 9 C-HR versions, so the power-control-unit row ticks the hybrid cars only. The fail-closed tick turns the two unplaceable remarks into questions instead of four silent ticks.

**Case 2 — `066ea17a` "C-HR 2018 owner's manual" (OTHER, 516 pp): the US 2.0 book on the 1.2 turbos.**
What is on the row: 29 drafts on the same 4 cars. Values: **FMVSS** brake fluid, **CVT 7.2 L** (ticked on the **3 CVT cars only** — the gearbox remark works), oil **4.2 L**, coolant 5.7 L, tank **50 L**, 0W-20. The market is `OTHER` and the engine is not recorded.
Why: the same three causes as case 1, minus the gearbox one. The CVT remark did its job; the unremarked rows did not. `OTHER` is itself a symptom: `toMarket()` could not place the country (`identify.ts:267`) and stored a catch-all instead of asking.
What stops it: market `US` + engine `3ZR-FAE`; the gate then refuses every JP car and places the book on nothing in this catalogue until a US-market C-HR version exists — which is the honest answer, and the book stays available as evidence.

**Case 3 — `23c6216a` (2017, 420 pp) vs `192648b3` (2019, 432 pp): two JP 1.2-turbo editions.**
What is on the rows: both are 1.2-turbo books (0W-20, 3.7 L, 4.2 L with filter, 50 L, an `8NR-FTS` remark in `192648b3`), both ticked on the same 4 cars (120 and 99 pairs). `23c6216a` runs 2016-12 → 2023 and `192648b3` 2018-05 → 2023, so each claims every car. Two defects show up in `23c6216a`: its "Automatic transmission" CVT fluid and 7.4 L rows tick **0 cars** (§6.3), and its tank/front/rear rows are duplicated.
Which should fill which car: **`192648b3` (2019) for every car it covers — that is what "newest edition wins" means** — and `23c6216a` is the evidence for the pre-2018 build, not a second writer. Today neither rule exists, so whichever is approved last wins. The catalogue cannot tell a 2017 build from a 2019 one inside the `CBA-NGX10` version, so the honest statement is "the 2019 edition supersedes the 2017 one for the whole `CBA` version"; a per-build answer needs the catalogue split at the edition boundary, which is a catalogue job, not a manual one.
What fixes it: the newest-covering-edition rule (4.3) and the run computed per edition (2.6), in Release A.

**Case 4 — `82eb6ba9` (Toyota Europe's edition, recorded GEN) and the manual-gearbox car `c39e6810`.**
What is on the row: the car is `NGX10`, 8NR-FTS, **MT**, no `full_model_code`, market NULL, built 2016→2023 — so it sits inside every C-HR book's car list and inside every book's dates. Live: it carries **34 active values, all from `82eb6ba9`** (the only approved C-HR book), and all four JP books have drafts ticked on it (4 of their 4 cars). The European book is also the book that *created* this car (the "manual gearbox" missing vehicle).
Why it is wrong: the MT C-HR is the European manual-gearbox build — Japan never sold a 1.2-turbo manual — so the JP books' values (0W-16, ATF WS, PCU coolant, 43 L) are another car's. The car's market is unknown (no model code), which is exactly the "ask the owner once" case, and no book should place on it until that is answered.
What stops it: the market gate + the per-family question (step 7). The four JP books stop at the unknown market immediately; the European book is set to `EU`, and it places only once the owner answers "Europe" for that car — or the catalogue gains a proper EU-market C-HR version.

**Case 5 — the earlier fixes: is each root cause really closed everywhere?**

| Earlier fix (28 Nov) | Root cause closed in the server? | In Dominion? | Verdict |
|---|---|---|---|
| Three copies of one PDF | one book per family set (`extra_platform_ids`) stops the **re-read**, not the duplicate **upload** — the unique key is still `(platform_id, file_sha256)` | n/a | **Partly.** Same PDF can still be filed under another family (4.1) |
| EN228 taken for an engine | yes (`STANDARD_CODE`, `specs_prompt.ts:441-456`); no missing vehicle from the C-HR fuel line today | yes (`specsFormat.ts:136`) | **Closed**, but as a second copy of the same rule (6.1) |
| Hybrid labelled "turbo" | yes — `plainVersionLabel` lets the engine type win (`routes:148-153`) | yes (shared labels) | **Closed** |
| Gearbox remarks | mostly: manual/CVT/eCVT placed correctly; **"Automatic transmission" ≠ CVT** leaves a whole row on 0 cars (`23c6216a`, live) | same copy | **Partly** (6.3) |
| Market remarks ("EU area") | no — the "outside the EU" shortcut is still the rule | same copy, plus a prose regex | **Open**; corrected by the planned design (6.5) |
| Dropped "Multidrive" table heading | yes — heading carried into `applies_to` (`specs_prompt.ts:320-322`), `placingRemark` (`:404`), and `add-to-family` now uses it (`routes:1538`) | no (server-side placement) | **Closed** |
| Re-read repeating approved specs | yes, per **page** (`replace_page_specs`) | n/a | **Partly** — duplicates across two pages of one book remain (4.5) |
| Verified vs unverified | the function marks a car verified from **one** figure | pill says "Verified by a manual" | **Open** in a new form (9.2) |

---

## 13. Where the planned market design fits

`docs/catalogue-market-design.md` (owner-reviewed 28 Nov) is the right next layer, and this review changes three of its assumptions:

1. **It assumes the book's scope is sound.** It is not (3.1): the C-HR books reach 4 of 9 cars. The market gate on top of a wrong scope would freeze the 5 hybrid/2.0 cars forever. **Add to that design:** step "one scope" (3.1/3.2) before the market gate.
2. **It does not mention the engine.** A market gate alone would still let the hybrid book fill the 1.2 cars (both JP). **Add:** `maintenance_manual.engine_code` + the engine gate (2.2, 3.3) in the same release.
3. **It does not mention editions.** With 5 C-HR books and no edition rule, the market gate would only decide *which cars*, never *which book wins*. **Add:** the newest-covering-edition rule (4.3) and the duplicate-key index (4.5).
4. Its "Except EU area" correction (owner, 28 Nov) is already in the doc (§4 of that file) and matches finding 6.5.
5. Its backfill (396 of 2,681 rows → JP) and its "ask once per family" remain exactly as designed.

Nothing else in this review conflicts with it; the two documents should ship as one plan, in the order below.

---

## 14. Every screen, button, route, function and table in the section

**Screens (Dominion)**
- `manuals/ManualsTab.tsx` — library home: maker shelves, Waiting/Reading/Checked lists, search, Add a document, open model/document.
- `manuals/ManualModelPage.tsx` — model page: breadcrumb, coverage ribbon, shelves, tabs Documents / Specs / Service schedule, document cards (Open, Stop, Read again, Used first/Backup, Counts), Upload.
- `manuals/ManualDocumentPage.tsx` — document page: cover, facts (vehicle, period, country, printed date, pages), reading progress, page list, Stop / Read again, open check.
- `manuals/CheckNumbersPage.tsx` — numbers check: page picker, page PDF, rows (Approve / Edit / Reject), Approve all, Reject this manual, missing-vehicle banner, read-only state.
- `manuals/CheckSpecsView.tsx` — specs check: bulk bar (Approve all sure / Approve the matching), per-row Approve / Edit / Reject, version tick boxes, "On these cars", missing-vehicle panel + Add this vehicle / Leave it out, other-market panel + Leave it out, read-only state, dialogs (add vehicle, bulk, edit, reject).
- `manuals/EditManualRowDrawer.tsx` — edit one schedule number (component, intervals, page, severe-same, note).
- `manuals/UploadManualDialog.tsx` — drop / reading / found / error states; fields Vehicle, Country, Name, Kind, Page offset, pages to read; Upload.
- `manuals/UploadManualDialog.tsx` reused from a model page (`preset`) — "This document is for a different car".
- `manuals/library/ModelSpecsPanel.tsx` — Specs tab (version chips, group tiles, glass overlays, sources) and Service schedule tab.
- `manuals/library/Coverage.tsx`, `MissingVehicles.tsx`, `libraryUi.tsx` (CountryChip, MarketPill), `checkUi.tsx`, `makerPage`/`libraryModel` (grouping, shelves, periods).
- `vehicle-catalog/vehicles-stitch/manualVerification.tsx` — VerifiedPill, verificationLine, manualFigure; used by `VehiclesModelScreen`, `VehiclesOverviewTab`, `VehicleCarSpecsSection`, `ManualModelPage`.
- `vehicle-catalog/VehicleCarSpecsSection.tsx` / `VehicleSpecificationSheet.tsx` — the car page's tyres/bulbs/specs and the "Service schedule" card (`ScheduleSourcesCard.tsx`).
- `maintenance-master/MaintenanceMasterScheduleDrawer.tsx` — manual-derived schedule in the Fleet-facing schedule drawer (shows the manual title + market).

**Routes (`_fleet-server/maintenance_manual_routes.ts`)**
`POST /maintenance-manuals/identify`; `POST /maintenance-manuals/upload-url`; `POST /maintenance-manuals/:id/uploaded`; `GET /maintenance-manuals/vehicle-specs/:vehicleCatalogId`; `GET /maintenance-manuals/library`; `GET /maintenance-manuals`; `POST /maintenance-manuals/:id/add-to-family`; `GET /maintenance-manuals/verification`; `GET /maintenance-manuals/verification/summary`; `GET /maintenance-manuals/schedule/:carId`; `POST /maintenance-manuals/:id/add-missing-vehicle`; `GET /maintenance-manuals/:id`; `GET /maintenance-manuals/:id/pages/:n`; `PATCH /maintenance-manual-rows/:ruleId`; `POST /maintenance-manuals/:id/approve`; `POST /maintenance-manuals/:id/reject`; `POST /maintenance-manuals/:id/stop`; `POST /maintenance-manuals/:id/reread`; `POST /maintenance-manual-spec-rows/:specId/approve`; `POST /maintenance-manual-spec-rows/:specId/reject`; `PATCH /maintenance-manual-spec-rows/:specId`; `POST /maintenance-manuals/:id/approve-specs`.

**Other server modules** — `maintenance_manual_identify.ts` (reader + family matching), `maintenance_manual_prompt.ts` (interval prompt/parser), `maintenance_manual_specs_prompt.ts` (specs prompt/parser + ticks), `maintenance_manual_draft.ts` (schedule drafts), `maintenance_manual_match.ts` (part-type matching), `maintenance_manual_missing.ts`, `maintenance_manual_job_db.ts`, `maintenance_manual_worker.ts`, `maintenance_manual_reader.ts` (page reader with provider guards), `maintenance_manual_pdf.ts` (page cut, encrypted PDFs), `maintenance_manual_storage.ts` (R2 keys/presign), `maintenance_manual_settings.ts`, `maintenance_manual_text.ts`, `maintenance_family_names.ts`.

**Database functions** — `maintenance_manual_fits_car`, `maintenance_rule_fits_car`, `maintenance_rule_fits_family`, `maintenance_manual_spec_approve`, `maintenance_manual_spec_reject`, `maintenance_manual_spec_current`, `maintenance_manual_approve`, `maintenance_manual_reject`, `maintenance_manual_stop`, `maintenance_manual_share_rules`, `maintenance_rules_share_a_car`, `maintenance_manual_replace_page_specs`, `maintenance_manual_replace_page_drafts`, `maintenance_manual_queue_pages`, `maintenance_manual_claim_pages`, `maintenance_manual_finish_page`, `maintenance_manual_page_requeue` (2 and 3 args), `maintenance_manual_page_requeue_give_back`, `maintenance_manual_sweep_stuck`, `maintenance_manual_try_worker_lease`, `maintenance_manual_release_worker_lease`, `maintenance_manual_increment_page_attempts`, `maintenance_manual_refresh_progress`, `mm_manual_bind_years`, `mm_manual_bulb_tyre_to_specs`, `mm_spec_history`, `mm_market_rank`, `mm_part_rule_rank`, `mm_pick_part_rule`, `mm_rule_target_key`, `mm_classes_overlap`, `schedule_for_variant`, `catalog_schedule_sources`, `catalog_note_rule_counts`, `catalog_verification`, `catalog_verification_summary`, `apply_vehicle_catalog_links`, `recompute_component_schedules_for_rule`, triggers `trg_mtt_market_from_manual`, `trg_mtt_years_from_manual`, `trg_mtt_overlap_guard_before/after`, `trg_mm_manual_pages_sync`, `trg_mm_manual_bulb_tyre_to_specs`.

**Tables** — `maintenance_manual`, `maintenance_manual_page_job`, `maintenance_manual_spec_row`, `maintenance_manual_worker_lock`, `maintenance_task_templates`, `maintenance_rule_conflict`, `maintenance_service_categories`, `spec_key`, `catalog_spec_value`, `vehicle_catalog`, `vehicle_platform`, `vehicle_tyre`, `vehicle_bulb`, `dominion_audit_log` (History).

---

## 15. Build order

Two preparation steps that change no behaviour, then three releases. Deno tests run under `supabase/functions/_fleet-server`; vitest under `apps/admin` / `packages/vehicle-catalog-core`.

### Step 0 — freeze the numbers (today)
Run the appendix queries; keep the output with this file. No change.

### Step 1 — one rule module (no behaviour change)
`packages/vehicle-catalog-core/src/market.ts` (the market design's §5 module) **plus** `remarkTargets()` (the "part of the car" phrase table, finding 5.3) and `gateCovers()` (finding 3.3), re-exported from `src/index.ts`; `_fleet-server/catalogue_market.ts` as the Deno mirror; `catalogue_market.drift.test.ts` reading both files (the `evaluate_run_mirror.drift.test.ts` pattern).
**Tests:** prefix table; the phrase table (EU/Except-EU/US/GCC/AU/JP/GEN/unknown/merged); "Gasoline engine"/"Power control unit"/"Intercooler" → engine/Pcu attributes not "all"; `gateCovers` truth table (wrong engine, wrong market, blank market, outside dates, other model); mirror parity.
**Risk:** none — nothing imports it yet.

### Step 2 — schema, no reads (migration 1)
`maintenance_manual.engine_code`, `engine_note`, `country`, `identified jsonb`; `maintenance_manual_spec_row` unique partial index on `(manual_id, kind, key, coalesce(applies_to,''), value)`; drop `maintenance_manual_file_once_per_family`, add unique `(file_sha256)`; `maintenance_task_templates.applies_to`; the market/engine/market-source columns from the market design's migration 1.
**Tests:** the unique index cannot be created until existing duplicates are merged — so the migration **first** merges duplicates (finding 4.5) in the same file, then creates the index; a second identical row is refused; the same PDF on another family is refused; every existing manual still reads.
**Risk:** the dedupe merge must keep the union of `version_ids` and the oldest row (the `20261128205204` paste already did this once — reuse its statement).

### Step 3 — **Release A: the gate** (must ship together: 3a + 3b + 3c)
**3a — the book declares its variant.** `identify` reads the engine page and returns `engine`/`engine_codes`; the upload form requires the engine when the model has more than one engine (one question, with the book's own answer pre-filled); the five existing C-HR books are asked once each (5 questions, owner).
**3b — one scope + one gate.** `manualCars(manual)` replaces `bookCars`/`plainFamilyVersions`/`loadVersions` (one function, no 200/300 caps, all families of make+model); `gateCovers` is applied in `tickVersions` (the version list is pre-filtered), in `maintenance_manual_fits_car`, `maintenance_rule_fits_car` and `maintenance_manual_spec_approve`.
**3c — fail-closed ticks + the screen that says so.** Unplaceable remark → no cars + a question; tyres/bulbs narrowed by the gate; `CheckSpecsView` gains the "this book is the 1.8 hybrid edition, these cars are 1.2 turbo" banner and the "Roam does not know which cars" question; "sure" is redefined (finding 8.1).
**Tests (Deno):** the five live C-HR cases as fixtures — the hybrid book's 0W-16/ATF/PCU rows tick **no** 1.2 car; the US book's FMVSS row ticks no JP car; the two 1.2T JP books tick the 1.2 cars; the MT car takes no hybrid value; `tickVersions('Gasoline engine')` ticks the 1.2 cars and not the hybrid; `tickVersions('Power control unit')` ticks nothing (or the hybrid only, once the hybrid car is in scope); an unplaceable remark never falls back to all. **vitest:** the same fixtures through the shared module and the screen (one fixture file, two runners). **Rolled-back live test on a copy:** approve one hybrid row on a 1.2 car (must be refused), one on the hybrid car (accepted).
**Ships with:** steps 4 and 5 (next) in the same release window, because once the gate is live a book whose engine is unset must not freeze (3a's "unknown engine = whole line, allowed only when the owner chose it" keeps the five books working until each is answered).

### Step 4 — editions and duplicates (same release as Release A)
**4a** `manual_edition_winner(car)` = the newest covering book per (key, car); `spec_approve` refuses a write when an active value from a newer covering book exists and says which; the model page's "Used first/Backup" is computed from the same function.
**4b** the duplicate merge + index from step 2 is enforced on every read and write path (replace_page_specs across the manual; re-read).
**Tests:** two books for the same car — approving the older one is refused with the newer book's title; approving the newer one succeeds and the older value stays in History; a re-read of a page whose value exists on another page inserts nothing; a second upload of the same PDF is refused.
**Risk:** the rule must be "newest that *covers the car*", not "newest overall", or a 2021 book would block a 2019 car's own edition.

### Step 5 — verification honesty (same release)
`catalog_verification` returns per-key coverage and the book that wrote each; a car is `verified` only when every printed figure the catalogue needs is present from a covering book; `VerifiedPill` / `verificationLine` read "Partly from a book (8/12)" otherwise. Backfill nothing; the report recomputes.
**Tests:** the C-HR 1.2 cars drop from `verified` to `partly` when the European book no longer covers them; the Roomy cars stay `verified`; the number in the library line changes to a fraction of figures.

### Step 6 — missing vehicles and notes (after Release A)
New car takes the book's market + engine + provenance (7.1); template from the book's own scope (6.7/7.2); the family re-tick keeps a reading's warning (7.5); a note finishes through `finishIfDone` (8.3); reject clears `version_ids` (9.4); `maintenance_rule_fits_family` shares only when a car passes the gate (10.5); the rule's remark gets its own column (10.6); `maintenance_manual_share_rules` failures surface in the response (12.2).
**Tests:** add a missing car from a JP book → market JP, engine from the book, rules apply; `add-to-family` re-ticks a CVT fluid row onto the CVT cars only; a note with drafts left stays `waiting_check`; a rejected row has no cars; a share that fails says so.

### Step 7 — the market release (the design doc's own plan, unchanged)
Backfill (396 JP) + ask-once route + the gate, one release, plus §13's three additions (scope, engine, editions) already in place from Release A. Its tests are in that file.

### Step 8 — the one-off C-HR cleanup (owner action, after 3 and 4)
Set `82eb6ba9` to market EU; ask the five books for their engine (5 answers); approve the matching book per car (the 1.2T JP books for the 3 CBA/3BA turbos and the MT car once its edition is chosen; the hybrid book for the ZYX/MAXH cars once their families are in scope); leave out the values that no longer fit; then re-run the verification and the "wrong book" report until it is empty.

**Which steps must ship together**

| Group | Why |
|---|---|
| Steps 2 + the dedupe merge | the unique index cannot be created over live duplicates |
| Release A (3a+3b+3c) + step 4 | the gate without the edition rule trades one wrong write for another (the newer book still loses); the fail-closed tick without the screen leaves the owner with rows that have no car and no explanation |
| Step 5 with Release A | "verified" would otherwise stay inflated by exactly the books the gate just stopped |
| Step 7 with §13's scope/engine/editions | as the market design itself says: backfill + ask-once + gate in one deploy, or the fleet's Roomy schedules break (3 cars) |

**Risks to watch while shipping:** the five C-HR books have 120 drafts already ticked on the wrong cars — after Release A they will show as "no car" and must not be bulk-approved first; the Fleet app's Roomy rules (27 rules, 3 cars) must keep passing the gate; and `maintenance_manual_spec_approve` is the only writer, so every new rule must land there, not in a second path.

---

## Appendix — the read-only statements behind every number

```sql
-- A1. Every book and its shape (8 rows at 00:16 UTC 29 Nov)
select id, market, doc_type, status, make, model, page_count, year_from, month_from, year_to,
       (select count(*) from public.maintenance_manual_spec_row s where s.manual_id = m.id) as spec_rows,
       (select count(*) from public.maintenance_task_templates t where t.manual_id = m.id and t.archived_at is null) as rules
from public.maintenance_manual m order by uploaded_at;

-- A2. Rows and (row, car) pairs per book and status
select m.id, m.market, s.status, count(*) rows,
       count(*) filter (where array_length(s.version_ids,1) > 0) with_cars,
       sum(coalesce(array_length(s.version_ids,1),0)) car_pairs
from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
group by 1,2,3 order by 1,3;

-- A3. The C-HR catalogue and its families (9 versions, 7 flat families)
select c.id, c.chassis_code, coalesce(c.full_model_code,'(none)') fmc, c.platform_id, p.code, p.parent_id,
       c.engine_code, c.engine_type, c.transmission, c.production_start_year y0, c.production_end_year y1
from public.vehicle_catalog c left join public.vehicle_platform p on p.id = c.platform_id
where c.make='Toyota' and c.model='C-HR' order by c.platform_id, c.full_model_code;

-- A4. Which cars each C-HR book's rows are ticked on (the 4-car set)
select m.id manual, s.key, s.applies_to, s.value->>'value' v, array_length(s.version_ids,1) cars,
       (select string_agg(c.chassis_code || ':' || coalesce(c.full_model_code,'-'), ', ')
        from public.vehicle_catalog c where c.id = any(s.version_ids)) car_codes
from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
where m.model='C-HR' order by m.id, s.key;

-- A5. Duplicate rows inside one book (finding 4.5)
select m.id, s.kind, s.key, coalesce(s.applies_to,'(none)') remark, count(*) copies
from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
where m.model='C-HR' group by 1,2,3,4 having count(*) > 1 order by 1,4;

-- A6. Rows with a remark Roam could not place, ticking every car (finding 5.1)
select m.id, s.key, s.applies_to, s.confidence, array_length(s.version_ids,1) cars
from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
where m.model='C-HR' and s.applies_to is not null and s.confidence='uncertain';

-- A7. Verified vs unverified (finding 9.2)
select * from public.catalog_verification_summary();

-- A8. The only cars the June-2021 note reaches (finding 10.5)
select c.id, c.full_model_code, public.maintenance_rule_fits_car('Engine oil', '155b08f1-d9f7-43b1-98b5-8df29d2dcd31', c.id) fits
from public.vehicle_catalog c where c.make='Toyota' and c.model='Roomy';

-- A9. Cars added from a book and their market (finding 7.1)
select id, make, model, full_model_code, market, added_from_manual_id
from public.vehicle_catalog where added_from_manual_id is not null;

-- A10. The write targets today
select 'history (spec_approve)' what, count(*)::text n from public.dominion_audit_log where action='spec_approve'
union all select 'catalog_spec_value variant', count(*)::text from public.catalog_spec_value where scope='variant'
union all select 'cars with oil capacity set', count(*)::text from public.vehicle_catalog where engine_oil_capacity_l is not null
union all select 'tyres', count(*)::text from public.vehicle_tyre
union all select 'bulbs', count(*)::text from public.vehicle_bulb
union all select 'manual rules (active)', count(*)::text from public.maintenance_task_templates where manual_id is not null and archived_at is null
union all select 'open rule conflicts', count(*)::text from public.maintenance_rule_conflict where status='open'
union all select 'vehicle_catalog.market set', count(*)::text from public.vehicle_catalog where nullif(btrim(market),'') is not null;
```
