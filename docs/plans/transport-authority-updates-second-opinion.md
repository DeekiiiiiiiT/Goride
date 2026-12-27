Not ready — 5 Must fix, 7 Should fix, 4 Small items.

# Second opinion: Transport Authority updates

Reviewed 27 December 2026 against the plan, the current code and read-only live data. I treated the owner's permission to use the information as settled and did not review it.

## Must fix

### M1. One approval can release other prices, go live too early, or never go live

**What is wrong:** The plan has no single date-safe way to make one approved fare live. Today, `places.put_fare_live` replaces the visible fare immediately and clears the waiting fare; it never looks at a start date (`supabase/migrations/20261225232409_dominion_routes_and_countries.sql:173-186`). `places.publish_route` also publishes every ready way and every checked waiting fare on the route (`:273-277`).  

**Where:** Plan §5 rules 3 and 8 (`docs/plans/transport-authority-updates.md:63,70`), §8 server table and "Each check", and Done test 5.  

**What would happen:** If a future price is put in `fare_next` and marked checked, the owner's next Publish on that route makes it live before its day. If it is kept out of `fare_next`, the plan has no step that activates it on its day. Publish on a published route can also sweep an unrelated old file price or a staff-entered fare live at the same time.

**Fix:** Make one database action the only way a fare becomes live: it acts on one approved way and only when the Jamaica date has reached that price's start date, is called immediately for due prices and by the daily run for later ones, and `publish_route` stops moving fares live.

### M2. The approve endpoint is not owner-only in the contract

**What is wrong:** The new `POST /admin/ta/use` is listed as `edit`, with no owner condition. Today a staff member with `stations.edit` can write a waiting fare (`supabase/functions/explorer/routes_admin.ts:200-203`), but publishing needs `fuel.settings` (`:204-206`, mapped to owner in `apps/admin/src/components/admin/routes/RoutesSection.tsx:53`), and `places.decide_fare` only puts a fare live when `p_owner` is true (`20261225232409_dominion_routes_and_countries.sql:332-335`).  

**Where:** Plan §4 (`:56`), §5 rule 8 (`:70`) and §8 server table (`:147`).  

**What would happen:** Built literally from that row, any staff member with `stations.edit` could approve a new official price on a published route and change what customers see, without the owner.

**Fix:** Make `/admin/ta/use` check `isOwner(who)` on the server; staff calls may only write the waiting fare, and only the owner branch calls the one live-fare action from M1.

### M3. "A fare checked at the stand" is not a fact the code records

**What is wrong:** Rule 9 depends on knowing that a staff member checked the current fare at the stand after the notice start date. No such record exists. `places.save_way` stamps `fare_from = 'staff'` and a fresh `fare_checked_at` for any fare saved, whether typed in the office or checked at a stand (`20261225232409_dominion_routes_and_countries.sql:231`). The "It's right" tick merely sends the same fare again (`apps/admin/src/components/admin/routes/RoutePage.tsx:86,110`). When an official price goes live, `put_fare_live` clears `fare_from` entirely (`:186`).  

**Where:** Plan §5 rule 9 (`:71`) and Done test 14.  

**What would happen:** A group approval can replace a price someone really checked at a stand, or skip many ordinary office checks as if they were stand checks. The promised conflict list cannot be trusted.

**Fix:** Record an explicit stand check, separate from an ordinary fare edit, with its way, fare, person and time; rule 9 reads that record and keeps it when an official price is stored.

### M4. The price guard misses a real single-row outlier: PADMORE to CHANCERY STREET

**What is wrong:** The main notice gives PADMORE → CHANCERY STREET as 3.24 km, with July fare J$160; the old page gives J$140. The later Kingston and St. Andrew notice says 8.6 km and J$210. The new figure fits the new formula, but it is a 31.25% rise over the main notice and uses a very different distance. Rule 14 only tests the middle change across a notice, so a single outlier like this is not held.  

**Where:** Plan §5 rules 1 and 14 (`:61,78`); main route taxi notice p2; Kingston and St. Andrew notice p1; `/routes-and-fares`.  

**What would happen:** "Use all" can put J$210 on a live route without ever calling this one out. I cannot prove from the papers that J$210 is wrong, but both earlier records use 3.24 km, and the main notice's July fare is J$160, so it needs a person to look before a group approval includes it.

**Fix:** Hold every single row whose fare drops or rises over 30% against the prior effective price, and never put that row in a group "Use all".

### M5. Health can show green when the actual check failed

**What is wrong:** The plan says adding the job to `explorer.plug_jobs()` makes Roam Plug Admin show it failing. That only makes health read `cron.job_run_details` (`supabase/migrations/20261227130435_plug_admin_people_health.sql:180-181,206-208`). The timer will call `net.http_post` and the cron job succeeds when the request is queued, as the JAA timer does (`20261224000228_jaa_saved_login.sql:332-337`). The edge function's later failure is not the cron job's failure. A job that calls an edge function has to report back through `partners.job_note` (`20261227130435...sql:190-192`).  

**Where:** Plan §8 "Telling the owner" (`docs/plans/transport-authority-updates.md:159`).  

**What would happen:** The daily fetch can fail for days while Plug Admin health says the job is fine. The owner finds out only if they open the Transport Authority page after two days.

**Fix:** Have the edge function call `partners.job_note('ta-check', ok)` after every run, alongside adding the job to `plug_jobs()`.

## Should fix

### S1. The PDF reader must cope with real page geometry, not just wrapped names

**What is wrong:** The plan says to read columns by position, but the real notices also move cells off the baseline, split one amount into several text runs and change their headings. In the Kingston and St. Andrew notice p1, DOWNTOWN sits 9 points below/above the origin and distance baseline; RENNOCK LODGE's fare is split into "$1", "8" and "0.00". Clarendon spells its header "ORGIN" (p1). In the rural notice, St. Catherine's heading is on p4 while its rows continue on p5, and p6 starts with a St. Ann row before the next heading.  

**Where:** Plan §8 `ta_read.ts` (`:135`), Done tests 1-2; `ksa_route_taxi_2026.pdf` p1, `clarendon_route_taxi_2026.pdf` p1, `rural_2026.pdf` p4-6.  

**What would happen:** An exact-baseline reader attaches a distance or amount to the wrong row; a page-local heading assigns the wrong parish. Small synthetic pages in one layout will not expose either, so a price can reach the owner's queue already misread.

**Fix:** Build row blocks from vertical bands of text coordinates, join fragments that share a line before reading amounts, and carry the last parish heading across page breaks; test those exact layouts.

### S2. Three PDFs of up to 60 pages each do not fit the proven budget

**What is wrong:** One 34-page notice is realistic: with the same `unpdf@0.12.1` in local Deno, the first full read took 419-433 ms, with about 109 MB resident memory. Repeating it three times (102 pages) took 983 ms wall time and resident memory rose to 173 MB. The repository records 256 MB memory and 2 s CPU for an edge function (`docs/part-pictures-build/review-round-1.md:78`). Three PDFs of up to 60 pages each means up to 180 pages in one run, before matching or database work.  

**Where:** Plan §8 step 3 (`:153`) and "Limit to prove early" (`:161`).  

**What would happen:** A busy notice day, or a layout that causes several pages per PDF to be parsed, can hit the memory or CPU limit and leave the check failed.

**Fix:** Set the run to read at most one PDF and stop when its CPU budget is spent; leave the rest for the next run.

### S3. A 50-row group with no page contract cannot be reviewed

**What is wrong:** `GET /admin/ta/:group` says "one group, 50 at a time", but gives no page/cursor or fixed order. The first run has 511 price items, well over 50; "Use all" is the only way to handle them with the stated contract.  

**Where:** Plan §8 server table (`:145`), §6 groups, §10 first run.  

**What would happen:** A person who wants to tick some prices cannot reach beyond the first 50.

**Fix:** Give the group call a cursor and a fixed order, return the next cursor, and add a test that walks all 511 first-run items.

### S4. Drop `ta_setting`; reuse existing one-row settings and a unique running claim

**What is wrong:** `ta_setting` holds only an on/off boolean and a running claim. `explorer.app_setting` is already the one-row settings table (`20261225220926_plug_me_and_vehicle.sql:40-45`), and `places.jaa_pull_run` already prevents two runs with a partial unique index (`20261224000228_jaa_saved_login.sql:44`).  

**Where:** Plan §7 (`:122`).  

**What would happen:** A fifth table and a second settings convention add code without adding a fact.

**Fix:** Drop `ta_setting`; put the daily-check switch on `explorer.app_setting` and enforce one running `ta_run` with a partial unique index.

### S5. The page is too much for a non-coder on a phone

**What is wrong:** The first screen has seven groups and 13 different action labels, plus Check now, a Daily check switch, search, parish filters, Starting soon and a Notices list. Labels such as "Couldn't read", "Held" and "Different from what you checked" ask the owner to understand the reader's internals. No phone layout is drawn.  

**Where:** Plan §6 (`:83-106`).  

**What would happen:** On a 393 px phone the owner has to scroll and decode a control panel before reaching the few prices that need a yes or no.

**Fix:** Cut Check now, the Daily check switch, Notices, search, filters and Starting soon to one "About checks" sheet; keep one queue with "Prices to review", "New routes" and "Needs a look".

### S6. The done tests leave the dangerous paths untested

**What is wrong:** Tests 13-14 mention owner/staff and a stand check, but there is no test that a staff call cannot write a visible fare, that Publish cannot sweep another waiting fare, that a price activates at midnight Jamaica time (and not before), that a single over-30% row is held, that a failed edge call turns health red, or that a page heading carried across pages keeps its rows.  

**Where:** Plan §10 (`:174-200`).  

**What would happen:** The code can pass the listed tests while any of M1-M5 or S1 is broken.

**Fix:** Add those exact cases as named tests, each failing before its fix.

### S7. A short outage gets only one immediate retry

**What is wrong:** The timer runs at 6:20 and again at 7:20 after a failure, then nothing until the next day. No attempt is left queued with a growing wait, and `ta_run` has no next-attempt field. A single timeout at 7:20 costs 23 hours.  

**Where:** Plan §8 "Timer" (`:157`), §7 `ta_run` (`:121`).  

**What would happen:** A brief network problem can leave prices unseen for a day; repeated failures have no backoff or final alert beyond the page.

**Fix:** Turn a failed run into a queued retry with attempt count and next-run time, a few growing waits, and a final failed state that health shows.

## Small items

### L1. It is 511 waiting fares on 510 routes, not 510 fares

**What is wrong:** The live database has 511 waiting ways on 510 routes, all from the Fares file; Duncans to Discovery Bay has both directions waiting. Section 2's "510 have a fare waiting" is right for routes, but §7 and the first-run wording say 510 fares.  

**Where:** Plan §7 (`:129`) and §10 first run; §2 (`:19`).  

**What would happen:** The first-run queue and the count in "Use all" are one short.

**Fix:** Say "511 fare items on 510 routes"; keep the reverse Duncans-Discovery Bay fare out of the official group because no notice covers it.

### L2. The rural notice has both June and July grids

**What is wrong:** Section 2 says the rural town-to-town grid shows June fares only. The PDF has a June grid on p2 and a July grid on p3. The 95-row list also has June and July columns.  

**Where:** Plan §2 item 7 (`:37`) and Later column (`:48`); `rural_2026.pdf` p2-3.  

**What would happen:** A plan reader may think a missing July grid has to be calculated, when it is printed.

**Fix:** Correct the fact to "June and July grids"; keep the grid out of P0 only as a scope choice.

### L3. Section 2's arithmetic exceptions are misstated

**What is wrong:** The main notice has 961 rows; 960 fit the printed rule. The one real exception is DUHANEY PARK → HALF WAY TREE (8.3 km; printed July J$180; rule gives J$200), which the later Kingston and St. Andrew notice corrects to J$200. It is not one of "two split by my reader". Separately, Clarendon's 103 rows and Hanover's 29 rows match the main notice row for row; they add no rows.  

**Where:** Plan §2 items 4-5 (`:34-35`).  

**What would happen:** The build treats a genuine bad row as an extractor quirk and expects additions that are not in the later notices.

**Fix:** Correct the paragraph: one real arithmetic exception, later corrected; no added Clarendon/Hanover rows.

### L4. Only `ta_run` has a stated end of life

**What is wrong:** `ta_run` is kept 12 months; `ta_source`, `ta_row` and `ta_change` have no archive/delete rule, so old notice rows and used/not-now changes grow forever.  

**Where:** Plan §7 (`:118-122`).  

**What would happen:** Tables and indexes grow without limit, and "Not now" history stays forever.

**Fix:** Give all four tables the same 12-month archive and cleanup rule, with current sources and live fares kept.

## Direct answers

1. **Facts in section 2:** Most counts held. Four details need correcting: the 510/511 fares, the rural grid has June and July, the main notice has one real arithmetic failure rather than two reader splits, and Clarendon/Hanover add no rows to the main notice. See L1-L3. The 833/821 and 357/474 matching counts are not reproducible from the plan because the matcher is not defined; a simpler exact-name match gave 873 matched, 863 at 2023 fares, none at July, with rises of J$20-J$90. I could not verify those four exact counts.
2. **Choosing a price:** Not safe enough yet. I did not prove a wrong price from arithmetic alone, but PADMORE → CHANCERY STREET is a real route where the intended rule selects a lone J$210 outlier over the 3.24 km/J$160 in the main notice (J$140 on the old page). See M4.
3. **PDF reading:** The files are typed and readable, including two-line names and the rural list, but only with row bands rather than exact baselines, joined amount fragments and carried-over parish headings. The rural headings are not reliable by themselves: one section continues across a page and p6 starts in the previous parish's rows. See S1 and L2.
4. **Wrong price without approval:** Today no fare is published (0 live fares), so nobody can see one yet. After a route is live, yes: `publish_route` can put every checked waiting fare on that route live at once and has no start-date check. If the approve endpoint is built with only `stations.edit`, that is a second path. See M1-M2.
5. **Fit with today's code:** Publishing is whole-route and immediate; approval needs a per-way, date-checked path. Publish does not preserve the source or notice date, and a stand check has no separate record from an ordinary edit. The named gaps are in `publish_route` (`20261225232409...sql:273-277`), `put_fare_live` (`:173-186`) and `save_way` (`:231`). See M1-M4.
6. **Five tables:** Keep four. `ta_source`, `ta_row`, `ta_change` and `ta_run` each hold a different fact. Drop `ta_setting`; reuse `explorer.app_setting` and one running `ta_run`. See S4.
7. **34-page PDF inside the server:** One 34-page PDF is realistic: about 0.42-0.48 s and 109 MB in local Deno with `unpdf`. Three PDFs of up to 60 pages each are not proven and exceed the remaining headroom under the recorded 2 s CPU/256 MB limit. See S2.
8. **Dominion on a phone:** Not simple enough as written. Cut the checking controls, filters, search, notices and Starting soon from the main view, and combine seven groups into one short queue plus one "Needs a look" section. See S5.
9. **Missing cases, tests and silent failures:** The main silent failure is health showing green when the edge check failed (M5). The done tests omit the approval/write wall, sweep, day boundary, outlier hold, real PDF geometry and carried headings (S6). There is only one retry and no queued backoff (S7). No retention is stated for three of the four core tables (L4).

## What I checked

- Read `CLAUDE.md`, `docs/app-pack/app.md`, `docs/app-pack/runbook.md` and the plan in the review worktree.
- Read the named route, JAA, migration and Dominion files, plus `explorer.plug_jobs` / `watch_jobs`, `put_fare_live`, `save_way`, `publish_route`, `decide_fare`, `RoutesSection.tsx` and `RoutePage.tsx`.
- Opened the three live pages once in the browser and once by HTTP for parsing, and made a HEAD request for their headers. Downloaded the five relevant 2026 notices to a temp folder outside the repository only.
- Ran read-only SQL against project `csfllzzastacofsvcdsc`: 664 live routes, 511 waiting fares on 510 routes, all `fare_from = 'file'`; 0 live `route_fare` rows and 0 published ways.
- Parsed all 34 main pages with text coordinates and cross-checked the three corrected parish notices and the rural notice.
- Timed `unpdf@0.12.1` in local Deno on the 34-page main notice; this is not a Supabase runtime measurement.
- No code, database, settings, branch or plan file was changed. No public notice was saved in the repository.

## What I could not check

- The exact 833/821 and 357/474 counts, because the plan does not give the matching rules used. My simpler endpoint spelling comparison found 873 page rows matching the main notice, 863 at the 2023 fare, none at July, and rises of J$20-J$90.
- Real Supabase CPU, cold-start and memory use; only the local Deno benchmark was possible before build.
- Whether PADMORE → CHANCERY STREET is really 3.24 km or 8.6 km. The papers disagree; that is the point of M4.
- Visual phone and desktop checks of the new Dominion page; it is only a plan and has no drawing.
- The plan's exact "89 agree and 5 differ" trial; my own parse found four fare differences and one distance-only difference in the Kingston and St. Andrew notice.
- A live call to the proposed server function, because it is not built.

## Facts confirmed by me

- `/routes-and-fares`: 903 rows across 13 parishes; 901 distinct rows because Rennock Lodge to Downtown appears three times. The Fares workbook has 903 data rows and the same set after spelling normalisation.
- `/available-routes`: 1,185 rows, 1,184 distinct; kinds are 902 "Route Taxis", 261 "Rural Stage Carriages", 20 "Route Taxi", 1 "Route taxi" and 1 "$89". The 1,123-trip count holds after removing punctuation; raw distinct from/to pairs are 1,131.
- Services workbook: 857 data rows, ending after 10 Westmoreland rows. 328 of the 1,185 available-routes rows have no matching parish/from/to/type row in it; all 857 workbook rows match the page.
- `/fare-table`: the St. Mary notice's link is `/media/` with no file. The four other relevant route-taxi notices and the rural notice download as PDFs. PDF responses at the time of review carried `Last-Modified`; the three page responses carried none.
- Main route-taxi notice: 34 pages and 961 route rows; real text, 73,943 characters through `unpdf`. 960 rows fit the printed rule; DUHANEY PARK → HALF WAY TREE is the one real failure for all three price columns, and the later Kingston and St. Andrew notice corrects its July price to J$200.
- Later notices: Kingston and St. Andrew has 44 rows and changes four fares against the main July column (PADMORE → CHANCERY STREET, RENNOCK LODGE → DOWNTOWN, VINEYARD TOWN → DOWNTOWN, DUHANEY PARK → HALF WAY TREE) plus one distance-only change (NORMAN GARDENS → DOWNTOWN). Clarendon's 103 and Hanover's 29 rows match the main notice row for row in distance and July fare.
- Rural notice: 6 pages, 95 route rows, and both a June grid (p2) and a July grid (p3). All 95 rows fit the printed June rule (base J$49 + J$6.48/km) and July rule (base J$53 + J$7.02/km).
- Local `unpdf` measurement on the 34-page notice: first read 419-433 ms and about 107-109 MB resident; three fresh reads 983 ms total and 173 MB resident. The repo itself records 2 s CPU and 256 MB as the edge limit (`docs/part-pictures-build/review-round-1.md:78`).

## Assumptions

- The read-only production rows I queried are the same live state the plan calls "live on 27 Dec".
- The printed effective dates are the start dates to use; the current date is after all the 1 July 2026 fares took effect.
- The 30% guard is meant to protect one route, not only the middle of a batch. I chose that reading for M4.
