# Manuals — many PDFs at once (bulk upload)

Dominion → Vehicles → Manuals. Built and live. This file keeps only what is still open, how to deploy, and one line per finished finding. **Trimmed again 3 Dec 2026 ~03:30 UTC** (was 696 lines / 200 KB). The full text before the trim is NOT in git (this file was never committed). The owner's copy of it is `C:/Users/deeki/AppData/Local/Temp/claude/64f8961c72abeffa/d9115c1a-ae6c-4c94-a58b-e9fcf0546969/scratchpad/manuals-bulk-upload-audit.before-trim-3dec.md`; a reboot may clear that folder.

**The owner's rule for every manual: the manual is law.** The book proves the car. The catalogue is raw data that the book corrects and fills in. A book is never refused, and a car is never blocked, because the catalogue lacks something. Nothing is guessed: where the book proves nothing, the value waits.

**The bigger picture now lives in its own file:** `docs/manuals-self-running-audit.md`. That file holds the 10 gaps that stop "upload a book and walk away", one fix each, and the build order. New design work goes there. This file is for reader / placement bugs and pastes.

## §0 / Status — 3 Dec 2026 ~03:30 UTC — START HERE

**Where we stopped (owner on a break):**
1. **Second opinion done and checked (3 Dec).** DSH's file `docs/manuals-architecture-second-opinion.md` was checked line by line; results merged into `docs/manuals-self-running-audit.md` Rev 2. Next work starts at step 1 of that file's build order (S1–S5: stop wrong values being marked "sure").
2. **Bulb re-read (74-32) finished 3 Dec:** all 4,469 page jobs done, 0 waiting bulb values say "Unknown".
3. **Checking books by hand works, but it is the problem the new audit is about.** The approved books so far are C-HR 2018 JP hybrid (27/27) and C-HR 2022 JP petrol (39/39). Both were checked against the PDF, value by value.

**Live counts (3 Dec ~03:26 UTC):** 563 Toyota books. 18,247 values waiting, 311 approved. Page jobs: 4,174 done, 292 queued, 0 errors.

**Live now:**
- Everything up to 74-34.
- Worker: 74-33 is live.
- fleet-ops: 74-31 is live.
- Paste files applied: 74-32 (bulb watts + approve), 74-34 (8NR-FTS turbo), 74-22 (index `mm_spec_row_active_kind_key`, checked live 3 Dec).
- Dominion screens 74-13 … 74-30: **local only**, branch `parts-auto-match`. Not committed, not on main. The owner said not to merge yet.

**Live but NOT on main.** The next merge to main must carry all of it:
- every `supabase/migrations/*mm_*` file from 29 Nov onward, and every `docs/manuals_*_LIVE_apply.sql` paste file;
- the server code exactly as deployed, from `C:/Roam/Goride-bu25-deploy`: `supabase/functions/_fleet-server/manual_placement.ts`, `maintenance_manual_*.ts`, `vehicle_catalog_write_routes.ts`, `vehicle_catalog_book_family.ts`, `vehicle_catalog_schema_fallback.ts`, `maintenance-manual-worker/index.ts`, `packages/vehicle-catalog-core/src/manualPlacement*.ts`, and their tests;
- the Dominion screens (`apps/admin/.../maintenance-master/manuals/**`, `vehicle-catalog/**`). These are local only in `C:/Roam/Goride`. Never deploy from there.

**How to deploy.** Work from `C:/Roam/Goride-bu25-deploy`. Its `node_modules` is a JUNCTION: run `cmd /c rmdir` on it before ever removing that folder.
1. First, in the same terminal: `$env:SUPABASE_TELEMETRY_DISABLED='1'; $env:DO_NOT_TRACK='1'`
2. `pnpm run deploy:fleet-ops`. Needed for routes, the check screen and the library.
3. `npx supabase functions deploy maintenance-manual-worker --remote=csfllzzastacofsvcdsc --use-api --yes`. Needed whenever `manual_placement.ts`, `maintenance_manual_job_db.ts`, `maintenance_manual_car_match.ts`, `maintenance_manual_worker.ts` or `maintenance_manual_specs_prompt.ts` change.
4. `pnpm run deploy:platform-catalog`. Only when `vehicle_catalog_write_routes.ts` changes.
5. SQL: the owner pastes it in the Supabase SQL editor. A paste ends with its logbook line; the committed migration file never has it. Trial every paste on live inside a DO block that ends in `RAISE EXCEPTION`.
6. Copy every changed server file into the deploy copy before deploying, and diff it so only the intended change differs.

**After any Deno test run:** `node_modules/.bin/supabase`, `supabase.CMD` and `supabase.ps1` get re-pointed at `.deno`. Point all three back at `.pnpm/supabase@3.0.0/node_modules/supabase/dist/supabase.js`. Never delete `node_modules/.deno`.

**While a "Check every model" run is going in Dominion, don't edit Dominion code.** Vite reloads the page and the run stops.

## Open

### Waits by design (no fix planned here; the self-running audit's G5 / G6 cover them)
- About 1,000 values wait on an option the book splits by: cold climate, rear wiper, rear A/C, LSD, clutch / manual gearbox, Front / Rear. This becomes G5 in `manuals-self-running-audit.md`.
- Camry 2026 book `750cfad5`: no 型式 table, and its car is not in Roam. 19 values wait.
- Vitz 2010 book (2nd gen, no 型式 table), about 12 values.
- Succeed / Probox "100kg load" tyre rows (14), Hiace / Regius Ace "4-speed / 6-speed automatic" (11), Highlander "Hybrid transmission" (2), Land Cruiser "4-Wheel AHC" (1).
- Highlander: its 2026 JP book prints no 型式 table on any page. "No model table" is correct.

### Catalogue clean-up (small, not built)
- RAV4 `ASU40` 1AR-FE 2.7 L (a Harrier code), `XA60` M25A 2025-12 and `AXAA54` A25A-FKS: no book proves them, and 0 values sit on them.
- Hiace wagon TRH214W has no body.
- Land Cruiser URJ202 (`0bdcf8b7`) and URJ202W are two catalogue rows for one car.
- Crown AZSH34 has no family on purpose (a shared family would let the 2022–2025 books fill it). It gets its own family when the owner adds one.
- 321 Toyota cars have no engine type, 146 no start month, 99 no market. This is G4 in the self-running audit.

### Not built
- The "Open Toyota C-HR in the library" button on an upload row (74, screen S2). The model page has the same panel.
- Scanned (picture-only) books: none of the owner's 585 PDFs is a scan, so nothing is built until one turns up.

### Housekeeping
- Everything above is live but not on main. Merging waits for the owner.
- Plan files and paste files are uncommitted on `parts-auto-match`.

## Closed findings (one line each; all live)

- **BU-ENG-01–07** — first real batch (7 C-HR books): engines settled by the book's model codes; the full spec page sent to identify (the 型式 row sits past the page head); catalogue families read past PostgREST's 1,000-row cap; lost placement helpers restored; C-HR books refiled.
- **BU-ENG-08** — the row's engine chip shows every engine.
- **BU-ENG-09** — 31 old library values removed from cars their book cannot prove.
- **BU-ENG-10** — extra family links that could never be filled, checked one by one and cleaned.
- **BU-ENG-11 / 12** — Probox wagon + CNG van added; 2010 / 2012 Probox books kept off the 2nd-gen Probox; Probox run ends 2014-08.
- **BU-ENG-13** — the build run takes its month from the right version row.
- **BU-ENG-14** — HiAce / Succeed markets filled.
- **BU-ENG-15 / 16** — the car-match worker: catalogue / market changes re-place books by themselves within a minute; three review fixes.
- **BU-ENG-17 / 18** — a refused book can be placed; printed engine codes beat model codes and are never dropped.
- **BU-ENG-19** — the last cars with no market (M900 / M910, Succeed) filled.
- **BU-ENG-20** — the Add vehicle form fills itself from the book.
- **BU-ENG-21** — a value printed for CNG cars reaches the CNG van (fuel words).
- **BU-ENG-22** — a settled engine always travels with the book; 10 books re-saved JP.
- **BU-ENG-23** — badge-twin book names; navigation books recognised and skipped.
- **BU-ENG-24 / 26 / 27 / 28** — batch screen fixes: Place the car, 20-file limit message, no-model-code rows, Add car to catalogue guard.
- **BU-ENG-25** — Voxy books no longer shown under Noah / Esquire.
- **BU-ENG-29 / 30** — build start from the book's own first edition (初版); a picture code or an engine is never offered as a model code; Town Ace vs Townace spelling.
- **BU-ENG-31** — one click adds every car the 型式 table prints.
- **BU-ENG-32** — one book for badge twins (Lite Ace / Town Ace): `models` list.
- **BU-ENG-33** — no duplicate car when a second edition is added.
- **BU-ENG-34** — Regius Ace: the catalogue is never a gate against the book; missing cars offered from the book.
- **BU-ENG-35** — a book with no model code / full engine code can still create its car.
- **BU-ENG-36 / 37** — Pixis Van: engine / turbo / cc reach the car; generations split; every printed (型式, engine) row is its own car; drive + turbo words narrow correctly; bare 2WD ticks FR vans.
- **BU-ENG-38** — Pixis Van gearboxes (5MT / 4AT / CVT) from the books; gearbox, differential (Front / Rear) and figure words (drain, total capacity, rear heater…) read right; a book that finishes reading re-queues its cars. Verified: 581 / 595 on cars, 0 on a wrong car.
- **BU-ENG-39** — Lite Ace / Town Ace: van and truck bodies from the 型式 table; body words narrow placement; S402M vans JP, end 2020-05; six S412M / S402U / S412U cars added. Verified: 0 truck figures on a van.
- **BU-ENG-40** — the library shows one section per vehicle (make + model + body).
- **BU-ENG-41** — every powertrain (ice / mhev / hev / phev / erev / bev / fcev): the book proves its powertrain (contents chapter, fuel-table cells only, a petrol-and-hybrid book proves none) and its 型式 codes, and both gate placement and approval; FC-stack coolant has its own key; LPG / flex / hydrogen-engine words; motor codes never become engines; the car step uses the whole-book proof. Crown batch (31 books) verified: 741 value→car links, 0 wrong car, 0 wrong powertrain.
- **BU-ENG-42** — Crown: four cars added, five cars FR, ARS220 8AT / turbo, Crown Hybrid badge twin, `AC100V` never a 型式 code.
- **BU-ENG-43** — Regius Ace vs HiAce Commuter library sections; bus codes; markets.
- **BU-ENG-44** — Camry / Axio / Fielder Hybrid book names as badge twins; Harrier Hybrid on MHU38W / AVU65W.
- **BU-ENG-45** — `FR` / `RWD` narrows; `4-speed` / `6-speed` are gearboxes; tyre rows' own drive; 12 Hiace-family cars added.
- **BU-ENG-46** — an engine code the remark prints narrows before every other word; `except <engine>` excludes.
- **BU-ENG-47** — a byte-identical copy in the same drop is `Copy in this list`, never "Already in library".
- **BU-ENG-48** — a book for petrol and hybrid cars: the hybrid is the engine its `ガソリン車` parts leave out.
- **BU-ENG-49** — `オートマチックトランスミッション` / `ハイブリッドトランスミッション` read; an e-CVT is never a petrol car's gearbox.
- **BU-ENG-50** — a one-engine 型式 table's drive-only row is that engine's car (Raize A210A).
- **BU-ENG-51** — the build start is the car's first edition, not the copy's 初版.
- **BU-ENG-52** — covered by BU-ENG-56.
- **BU-ENG-53** — a one-engine table's cars take the memo's 総排気量 (Raize 996 cc, Town Ace 1496 / 1494 cc).
- **BU-ENG-54 / 55** — the front matter proves both car kinds; a bare `Gasoline` / `Hybrid` section label is the car kind in a mixed book.
- **BU-ENG-56** — a blank row whose key the book prints again under an engine / gearbox heading waits (only when the cars have two or more).
- **BU-ENG-57** — a lamp printed with watts only keeps its watts; never "Unknown".
- **BU-ENG-58** — the reader sees the page above's text as context, so a chart keeps the heading printed there.
- **BU-ENG-59** — `Interior` + a lamp remark is the lamp's own key; 595 drafts renamed live.
- **BU-ENG-60 / 61** — one plug-in RAV4 under two book names merged; a Ready row offers "Add the missing cars".
- **BU-ENG-62** — side-by-side 型式 codes take their drive cells by order (RAV4 ACA31W 4WD / ACA36W FF).
- **BU-ENG-63** — the car-match worker follows `merged_into_id`; a retired copy is never worked on.
- **BU-ENG-64** — a book's own fluid table gives its car the gearbox (`CVT`, `eCVT`).
- **BU-ENG-65** — `Drive battery coolant` / `駆動用電池` / `traction battery` are electric-drive parts.
- **BU-ENG-66** — an upload that never finished says so, with an **Add the file again** button.
- **BU-ENG-67** — a drive-only 型式 row straight under a row with its own engine and other drive is that engine's car (Mark X GRX135, Crown GRS211 / AZSH21, Harrier, Prius E-Four, Axio / Fielder 4WD …); "Add the missing cars" opens the form on the missing code, never the book's first car.
- **BU-ENG-68** — navigation / DVD books with a power-outlet label (`AC100V`) or a part number (`DR015JB`) are recognised; a book that prints maintenance data is never a navigation book.

- **BU-ENG-69** — the catalogue lacked the cars the books print (~6,500 values). Pasted model by model: Prado, Passo, Sienta, Harrier, Prius, Hilux, Land Cruiser, Camry 1 + 2, GR Yaris, Corolla, Wish, Vitz, Noah / Voxy, Yaris, Highlander, LC70, Crown, Coaster ×2, plus gearbox rounds for Hiace / Coaster / Corolla / Town Ace and a closing paste. Every "no market / covers none / no version" wait cleared outside the by-design list. Lesson: a hybrid added by paste needs `fuel_category 'Hybrid'`, then check `powertrain_status = 'derived'`.
- **BU-ENG-70** — C-HR 2019–2022 books: NGX50 4WD 2019-10 → 2023-09 added, NGX10 CVT / MT, books linked to the NGX50 family. 0 C-HR values left waiting.
- **BU-ENG-71** — `mm_manual_covers_car` 型式 gate: NULL family tests are now `COALESCE(…, false)`.
- **BU-ENG-72** — an engine code next to a gearbox word is placed. The automatic GR Yaris GXPA16 was added.
- **BU-ENG-73** — "AWD (4-wheel drive)" reads as 4WD.
- **BU-ENG-74** — an upload fills in the cars its book prints: "Cars this book prints" panel, "Check this model's books for cars", "Check every model" (pick a make + models; results kept in the browser), one "Add these cars" button → `POST /maintenance-manuals/book-cars` → `mm_apply_book_cars`. 74-01 … 74-08 built; 74-09 one-page PDF route (CORS); 74-10 fresh sign-in token; 74-11 `?only=manual`; 74-12 / 74-16 / 74-25 removal only by printed 型式, never a code any book of the make has saved; 74-13 back arrow; 74-15 / 74-22 speed (model list, 4 books at a time, active-row index); 74-17 … 74-21 / 74-24 round-4 reader fixes (build ends, Noah hybrid, Pixis Van, Probox, Sienta motor column, Town Ace body letter). **All 52 Toyota models checked and added 3 Dec** (all green except Highlander, which has no table).
- **74-23 … 74-30** — model page: "Added <time>" card, hidden covered sections, status tabs → chips, slim header, underline tabs, country menu.
- **74-31** — the check screen's car list carries powertrain / chassis_code / platform_id (509 books ticked nothing).
- **74-32** — a bulb can be a number, a wattage or LED. 75 approved "Unknown" values + 205 car rows were given their printed watts; 380 bulb pages queued for a re-read.
- **74-33** — `Bulb type: X` / `バルブタイプ：X` inside the lamp name becomes the bulb number. `60/55` stays as printed.
- **74-34** — 8NR-FTS cars (C-HR NGX50, Corolla NRE210, Touring NRE210W) → Turbo. NGX50 got the intercooler's 1.9 L.

- Before 3 Dec, Claude also checked C-HR 2018 JP hybrid (27/27) and C-HR 2022 JP petrol (39/39) against the PDF, value by value: all correct.

## Working lessons (keep)

- Read Japanese PDFs with pdf.js **and** `cMapUrl: apps/admin/public/pdfjs-cmaps` — without the cmaps they look text-less.
- A book's `ガソリン車` / `ハイブリッド車` is a **car kind**, not a fuel, and its own note about wording (`ガソリン車特有の語句は…`) is neither (BU-ENG-48). A car you add from a book must carry the powertrain the book proves for it, or the other car's figures tick it.
- `readBookSpecs` is handed only the pages `bookSpecPages()` picks: a page that proves something about the car (the Raize radiator table, the memo's engine sizes) has to be added there — never assumed to be in the two pages the identify step reads.
- A 型式 table prints its engine in a cell that **spans rows**: count the engine codes the table's own rows print (a digit-first code like `1KR-VET` included — the full-cell reader cannot see it) before deciding a row has no engine of its own. One engine over several codes: a row's own drive is its proof; two or more engines: never (BU-ENG-50).
- A book's 初版 is **the book's** date, and a later part number's 初版 is later still. The car's start is the catalogue car's first edition (the first book that prints the code), and the row's "Built" line shows the car's run, never the copy's (BU-ENG-51).
- The owner's `… hybrid.pdf` copies are byte-identical duplicates: read each book once (SHA-256), and never upload the PDFs yourself.
- Test a new book-reading rule on several **real** books (dump pages to JSON with pdf.js + cmaps, probe with a throwaway vitest), and feed `readBookSpecs` only the specifications pages, exactly as the batch does. Fixture-only tests missed three bugs in BU-ENG-41.
- A Deno test run rewires the admin `node_modules` to pdf.js 4: run `pnpm install --frozen-lockfile` before the admin typecheck.
- Running the Dominion vitest from the repo root throws "Missing Supabase config" unless `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set in the shell first (the app's own `.env.local` is not loaded for a root run). The two `.tsx` component tests (`AddedPickPartPanel`, `VehiclePicturesPage`) need a DOM environment that is not configured here; that is not a code failure.
- A Deno test run in `C:/Roam/Goride-bu25-deploy` also re-points `node_modules/.bin/supabase`, `supabase.CMD` and `supabase.ps1` at `node_modules/.deno` (the deploy copy's `node_modules` is a junction to the working copy's). Repoint all three at `.pnpm/supabase@3.0.0/node_modules/supabase/dist/supabase.js` after every run, or every `supabase` command fails with EPERM.
- A paste guard must never need the **whole** car-match queue empty: since BU-ENG-38 a finishing book queues its cars by itself. Count only the paste's own cars.
- Trial-run every paste on live inside a block that ends in a forced exception, then confirm live is unchanged. Wrap pastes in `begin; … commit;`.
- The Supabase CLI `functions download` fails here; read live edge code with the MCP `get_edge_function`.

- A book's own **contents chapter** can prove it covers both kinds of car: `エンジンスイッチ（ガソリン車） … パワースイッチ（ハイブリッド車）` is the same proof as Toyota's `ガソリン車／ハイブリッド車` note (BU-ENG-54). Read the front matter to the first chapter page, not to a fixed page.
- A bare `Gasoline` / `Hybrid` (the book's section label) is a car kind only in a scope that holds both kinds, and only for a figure the book prints differently for the other kind; a `Gasoline engine` is a part, not a label (BU-ENG-55).
- A no-remark row whose same key the book prints again under an engine or gearbox heading is not proved to be every car: it waits (BU-ENG-52 / 56). The sibling rows must be handed to the rule — a single-row call cannot see them.
- A lamp table that prints only watts keeps `watts`; `bulb_ref` stays empty. Never write "Unknown" over a figure the book printed (BU-ENG-57).
- A check screen that ticks nothing usually means the data it gets is missing a field, not that the rule is wrong (74-31). Compare what the screen is sent with what the rule reads.
- When the reader improves, old waiting values stay old: queue the affected pages again with `maintenance_manual_queue_pages` (74-32). Approved values are never touched.
- A rule that needs a car field (engine type, market, month) silently skips cars with that field blank (74-34). Check blanks on every car of the engine code, not just the one car you were looking at.

## The plan's rules (still in force)

- R1. PDF only · up to 100 MB each · up to 20 files · 500 MB in one batch. A file that breaks a file rule is a row with its reason; a file that cannot join at all is named in one line at the top.
- R2. Each file's order is fixed: open the PDF → SHA-256 → in-batch duplicate check → on-file → only then page text, pictures and the AI read. A file already in the list or in the library stops before the AI read. 3 files read at once, 3 AI reads in flight at most. 2 uploads at once, in list order, and uploading never waits for the rest of the reads.
- R3. Each row is independent. One failure never stops another row.
- R4. A row's status is exactly one of: `/Ready/`, `/Needs you/`, `/Already in library/`, `/Not in catalogue/`, `/Wrong car/`, `/Could not read/`.
- R5. A row is `/Needs you/` only when one answer is missing and only the owner can give it: the engine, the country, or the pages to read. The engine is never typed and never guessed: it is read from the book (codes, then a printed size against each engine's `litres`, then the single offered engine). When the book is silent and the model offers more than one engine, only that book's engines are offered, named from their size and fuel ("1.2 hybrid") with the code in small print.
- R6. One PDF is one book, once, in the whole library. The same file twice is `/Already in library/`, never uploaded twice.
- R7. Uploads go top to bottom. "Newest edition wins" stays a database decision at check time; upload order cannot change it.
- R8. Rows that are not `/Ready/` are skipped, never blocking. The footer count is the truth, and it counts the rows that are `/Ready/` at that moment, so a batch can be uploaded while the rest still reads.
- R9. Unsent rows are lost only with an explicit in-app confirmation that says how many. Uploaded rows are never lost.
- R10. Every action is a real button. In-app overlays only, no browser pop-ups. Touch targets ≥ 44 px, 8 px grid.
- R11. The one-file dialog keeps its exact behaviour until this plan's build closes; the shared field panel is then used by both, so no control exists twice.
- R12. No new permission. Reading needs staff; uploading needs `catalog.write`.

## Out of scope

- No change to how a book is checked or approved after it is uploaded (the check screens stay as they are).
- No change to the one-file dialog's behaviour, its wording or its steps.
- No change to the worker's page budget, its reader choice, or the Gemini budget.
- No folder watching (only a folder dropped and walked once), no "upload from a link", no resumed batch after a reload.
- No change to other apps; this is Dominion only.
- No change to the "newest edition wins" rules.
