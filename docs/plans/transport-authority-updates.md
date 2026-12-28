# Keeping taxi routes and fares up to date from the Transport Authority

Asked for by the owner, 27 Dec 2026. Plan only: nothing is built. Revised the same day after the second opinion ([transport-authority-updates-second-opinion.md](transport-authority-updates-second-opinion.md)); §13 says what changed.

> **Live 27 Dec 2026.** Each run does one thing: read the pages, read one notice, or compare. The live server gives one call 2 seconds of work, about a third of the speed of the owner's PC, so reading the big notice and comparing in one call was cut off (fixed by `transport_authority_steps`). Files: `supabase/migrations/20261227175652_transport_authority_updates.sql`, `supabase/functions/explorer/ta_*.ts`, `apps/admin/src/components/admin/routes/Authority.tsx`. Checks: `supabase/tests/transport_authority_checks.sql`, `pnpm check:ta:api --slot=<slot>`, `npx playwright test -c playwright.roads.config.ts authority`.

## 1. Goal

Roam checks the Transport Authority's website every day, and the owner approves what changed with a few taps.

- **For:** the owner and Dominion staff who look after routes, and people using **Go** in Roam Plug.
- **Problem it removes:** routes and fares came from two workbooks copied by hand. Prices changed twice in 2026 and nothing told us.
- **It has worked when:** a new fare notice shows up in Dominion within a day, and no published fare is older than the newest notice without Dominion saying so.

**Permission:** the Authority's website policy requires written consent to store, publish or use its information commercially. The owner says this is handled (27 Dec 2026). Their policy also asks for a copyright credit, and for consent before linking to them, so Roam Plug shows a credit in words, with no link.

## 2. Today

- Routes load from an uploaded workbook: Dominion → Places and Maps → Routes → Upload. The reading is in `supabase/functions/explorer/route_file.ts`; the saving is `places.load_route_file` in `supabase/migrations/20261225232409_dominion_routes_and_countries.sql`.
- A fare from a file waits in `places.route_way.fare_next`. People see only `places.route_fare`, which is empty: no route is published yet.
- Live on 27 Dec: 664 routes. 511 fares are waiting, on 510 routes, all from the owner's Fares file (Duncans and Discovery Bay has both ways).

### What the website holds (read 27 Dec 2026)

| Page | What is on it | Use it for |
|---|---|---|
| `/routes-and-fares` | 903 rows in 13 parishes: from, to, fare. Plain page text, no login | Which routes exist. **Not prices** |
| `/available-routes` | 1,185 rows (1,123 different trips): from, to, kind of taxi | Kind of taxi, more routes |
| `/fare-table` | Dated notices, each a PDF | **Prices** |

Checked facts:

1. The owner's Fares file matches `/routes-and-fares` exactly: 903 rows, no difference.
2. That page is out of date. 833 of its rows were matched to the June 2026 route taxi notice: 821 show the 2023 fare, none show the July 2026 fare. The rise is J$20 to J$90.
3. The owner's Services file stops part-way through Westmoreland. 328 trips are on the page and not in the file.
4. The main route taxi notice (34 pages) has 961 routes, each with distance, 2023 fare, June fare and July fare. It is real text, not a scan. It gives the rule: base + distance × rate, rounded to the nearest J$10. From 1 July 2026: J$132 + J$8.64 per km. 960 of 961 rows fit the rule. The other one, Duhaney Park to Half Way Tree, is a real mistake in the notice (J$180, should be J$200), and the later Kingston notice corrects it.
5. Later parish notices are dated 1 July. Clarendon (103 rows) and Hanover (29 rows) repeat the main one exactly. Kingston and St. Andrew (44 rows) **corrects** it on five routes, four of them a different fare. The biggest is Padmore to Chancery Street: 3.24 km and J$160 in the main notice, 8.6 km and J$210 in the later one.
6. The St. Mary notice is listed with no file behind it.
7. The rural stage carriage notice has a list of about 95 routes with distances and fares, plus two town-to-town grids, one for June and one for July.
8. PDFs send a "last changed" stamp. The pages do not.
9. 357 of 903 rows on the fares page, and 474 of 1,185 on the routes page, name a place that isn't on Roam's town list by that spelling. These counts are before the "near the other end" rule in `route_file.ts`, so the loader does a little better or worse.
10. The routes page has rough spots: the kind is written "Route Taxis", "Route Taxi" and "Route taxi", and one row has "$89" as its kind.

## 3. Scope

| P0 | P1 | Later |
|---|---|---|
| Daily check of the three pages | "Half fare for children, students in uniform, seniors and disabled people" shown in Roam Plug | Other countries' authorities |
| Read route taxi and rural stage notices | Work out a price for a route whose notice gives only a distance | Hackney (charter) and JUTC bus fares |
| List what changed; approve in groups | | |
| First run offers July 2026 prices for the 511 waiting fares | | The rural town-to-town grids |
| Say so when a check fails or looks wrong | | |

**Out of scope:** adding the missing places to the town list (its own job, straight after this), pinning stands, guessing the fare back, changing the upload page (it stays, for other countries and one-off files).

## 4. Users and permissions

Same as Routes today: view needs `fuel.view`, approving needs `stations.edit`. Only the owner's approval changes a price people already see, and the **server** checks that (`isOwner`), not only the screen. No customer sees any of this. Only the server can read or write the new tables.

## 5. Rules

**Which price is right**
1. The price for a trip comes from the newest notice, for that kind of taxi, whose start date has arrived. Two notices with the same start date: the one listed later by the Authority's own date wins, so a parish notice beats the main one.
2. A fare from `/routes-and-fares` is never used as a price when a notice covers the trip. When no notice does, it is kept and marked "old page, not confirmed", and it can't be approved in a group.
3. A price with a future start date can be approved early, but it stays out of the route until that day begins in Jamaica. Until then the route keeps today's price, and **Publish** can't reach the future one because it isn't on the route yet.
4. Every notice row is worked out again from its distance with the notice's own rule. If it doesn't match, the row goes to **Needs a look**. Roam never "corrects" it.
5. Money is `numeric(12,2)` in J$. Rounding is only used for the check in rule 4.

**What happens to a change**
6. Nothing found by a check changes a route by itself. It waits in Dominion until someone approves it.
7. Approving an official price counts as checking the fare. The route still needs its stand and still needs publishing, as today.
8. An approval touches one way of one route, never the rest of the route. On a way already published: when the owner approves, that price is live at once. When staff approve, it waits under **Ready to publish**.
9. **A fare asked at the stand is its own record**: the fare, who asked and when. It is saved when a fare is typed in **Pin a stand**, or when someone ticks "I asked at the stand" on the route page. An ordinary fare edit in the office doesn't count. If that record is newer than the notice's start date and the price is different, the route goes to **Needs a look** with both prices. The record stays, whichever is chosen.
10. The notice gives one way only. The way back stays unknown.
11. The same trip with two kinds of taxi is two routes, each with its own price.
12. "Not now" on a change hides it until the Authority's value changes again.
13. A route missing from the site is never deleted or taken down. After 3 good checks in a row without it, it goes to **Needs a look**.

**When something looks wrong**
14. A page or notice is **held**, and the old data kept, when: it has under 80% of the rows it had last time; more than 2% of rows (and more than one) fail rule 4; or the middle price change is a drop, or a rise over 30%. The owner sees why and can use it or throw it away.
15. **One odd price is pulled out on its own.** If a row's change is more than 15 points away from the middle change of its notice, it goes to **Needs a look** and is never part of "Use all". In the July notice every rise is between 12.5% and 25%, middle 20%, so nothing normal is caught; Padmore to Chancery Street (50%) is.
16. A notice Roam doesn't recognise, or one with no file, goes to **Needs a look** as "New notice we couldn't read", with its title and date.

## 6. Screens (Dominion → Places and Maps → Routes → Transport Authority)

One new page, opened from the Routes home, plus one line on that home when something is waiting ("Transport Authority: 12 to review"). In the existing Routes look. The page has one job: say yes or no to what changed.

**Top bar:** title, search icon, **⋯**. Under it, one small line: "Checked today, 6:20 am". It turns red with the reason in plain words when the last good check is over 2 days old.

**One switch with three parts**, each with its count:

| Part | Each line shows | Buttons |
|---|---|---|
| **Prices** | From → To, old price → new price, "live now" if people see it | **Use all** (fixed at the bottom), **Select** to pick some, **Not now** |
| **New routes** | From → To, kind, price | **Add all**, **Select**, **Not now** |
| **Needs a look** | From → To, and one plain sentence saying why | The one or two buttons that fit, below |

**Needs a look** sentences and buttons:

| Why | Buttons |
|---|---|
| "J$140 to J$210 is a much bigger jump than the others" | **Use J$210**, **Keep J$140** |
| "You were told J$180 at the stand. The Authority says J$170" | **Use J$170**, **Keep J$180** |
| "We don't know where Ensom City is. 3 routes need it" | **Choose the town** (remembered), **Not now** |
| "The Authority stopped listing this route" | **Open route**, **Not now** |
| "This price doesn't add up in the notice" / "New notice we couldn't read" | **Not now** |
| "Half the routes were missing from the page, so we changed nothing" | **Use it anyway**, **Throw away** |

- Places we don't know come last, most routes first, and are counted apart ("and 250 places to add"), so they don't bury the rest. They are the next job.
- **Use all** first asks: "Change 498 prices? None are live now."
- The list loads more as you scroll, in a fixed order (parish, then from, then to), so every item can be reached and picked.
- **⋯ opens "About checks":** Check now, Daily check on/off, filter by parish, prices starting later, and the notices read (title, date, rows; no link to their site). On desktop, the parish filter and Check now sit in the header instead.
- **States:** loading; nothing waiting ("Everything matches the Transport Authority"); never checked; checking now, with progress; no connection; view-only staff see it with no buttons; someone else already approved ("These changed. Look again").

**Route page (Dominion):** a line "Transport Authority: J$170 from 1 Jul 2026" beside our fare; the tick "I asked at the stand" beside the fare box; the change in the route's history.

**Roam Plug, ways and route page (changed by the owner, 28 Dec 2026):** the usual fare is the big price, with "Official fare: J$180" under it. The same price shows once, as "Official fare". No official price for that way, or for one of two taxis: only the usual fare. The Authority isn't named. A price that needs a look isn't shown.

## 7. Data

All in `places`, server only, row security on, no grants to signed-in users. Nothing existing is renamed or removed.

| Table | Holds |
|---|---|
| `ta_source` | One row per page or notice: address, title, their date, start dates, last-changed stamp, fingerprint of the rows read, row count, state (`read`, `held`, `unknown`, `no_file`), last seen, **next check time and tries** |
| `ta_row` | One row per source, taxi kind, parish, from, to, via and start date: distance, fare, fits the rule, matched towns, matched route. Unique on all of those, so reading twice adds nothing |
| `ta_item` | One item to review: kind, why it needs a look, route and way, was, now, start date, state (`waiting`, `approved`, `used`, `not_now`, `overtaken`), who and when. One open item per route, way and kind |
| `ta_run` | Each check: started, ended, outcome (`same`, `changes`, `held`, `failed`), reason, counts. Only one can be running, enforced by the database; a claim older than 10 minutes no longer counts |

No settings table: the on/off switch is one new column on `explorer.app_setting`.

**Clean-up:** runs, finished changes, and rows of notices no longer listed are removed after 12 months. Current notices are kept. A route's own history already keeps every price that was used.

Changes to existing tables:
- `places.route_way.fare_from` also allows `official`; new `fare_start` date, and `official_fare` + `official_start` for the Authority's fare today, used or not.
- `places.route_way` gains `stand_fare`, `stand_fare_at`, `stand_fare_by`. Nothing clears them when a price goes live.
- `places.route_fare` keeps where the fare came from and its start date, for the credit line. `places.put_fare_live` copies them over; today it drops them.
- `places.route_change.what` also allows `official`.

**First run:** nothing special. The waiting fares show under **Prices** and the owner uses them in one go. The one fare back that is waiting (Discovery Bay to Duncans) keeps its own price, because no notice covers it.

## 8. Server

New files in `supabase/functions/explorer/`:

- **`ta_read.ts`**: page text or PDF in, plain rows out. No network, no database. Uses `unpdf`, already used for manuals. It works on bands of the page, not exact lines, because in the real files:
  - a name can sit about 9 points above or below its own distance and fare;
  - one amount can be split in pieces ("$1", "8", "0.00"), so pieces are joined before a number is read;
  - long names run onto two lines;
  - a parish's rows carry on over the page, so the last heading carries over too;
  - headings are misspelt ("ORGIN").
  If the parish still isn't certain, it is left empty and matching uses the towns.
- **`ta_pull.ts`**: fetches, compares, saves. The only file that talks to `www.ta.org.jm`. That address is fixed in code, redirects to any other host are refused, and links found on the page are used only when they are on that host under `/media/`.
- **`ta_admin.ts`**: the Dominion calls below.

Matching places and routes reuses `lookAtFile` in `route_file.ts`, so an upload and a check always give the same answer.

| Call | Who | Does |
|---|---|---|
| `POST /jobs/ta-check` | Timer secret | The daily check |
| `GET /admin/ta` | view | Status, counts, notices |
| `GET /admin/ta/:part` | view | One part, 50 at a time, fixed order, with a marker for the next 50; search and parish |
| `POST /admin/ta/check` | edit | Check now. Refused if one is running or one ran under 5 minutes ago. `{ more: true }` carries on with the notices still to read, one per call |
| `POST /admin/ta/use` | edit; **owner only for anything people see** | Approves a list of items, or "all in this part as I saw it" (odd ones never included). The server works out if the caller is the owner; staff approvals only ever write the waiting fare. All or nothing; 409 if any changed |
| `POST /admin/ta/not-now`, `/town`, `/held/:id`, `/setting` | edit | As on the screen |

**One way in for official prices.** A single database function, `places.ta_use`, puts an approved price on one way. It refuses a start date that hasn't come. Approving calls it at once for prices already in force; the timer calls it for approved later prices once their day begins in Jamaica. `places.publish_route` stays as it is: it is how a route first goes live and how staff fares are published, and the owner is looking at that route when they press it.

**Each check**
1. Claim the run.
2. Put any approved price whose day has come onto its route.
3. Fetch what is due: the three pages (20 seconds each, at most 5 MB, one after the other, plain client name with no personal details), or **one** PDF (at most 10 MB and 60 pages). A PDF is fetched only if it is new or its last-changed stamp moved.
4. If the rows' fingerprint is the same as last time, stop there.
5. Read, check against rules 4, 14 and 15, match, then save it all in one go. A failure half-way leaves the old data as it was.

**Timer:** every 10 minutes, a tiny database question: is anything due? Only then does it call the server, one piece of work per call. The three pages are due every day at 6:20 am Jamaica; a new PDF is due as soon as it is found. So a day with four new notices is read within the hour, one at a time. It lives in the migration and uses the same secret and call as the JAA job. It isn't scheduled on the test copy.

**When a fetch fails:** try again after 10 minutes, 1 hour, 3 hours and 6 hours. After that it is marked failed, health goes red, and the next day starts fresh.

**Telling the owner:** the job joins `explorer.plug_jobs()`, and the server function also reports how each run ended through `partners.job_note`. The second part matters: the timer only knows that it asked, so without it health would stay green while every check failed.

**Limit to prove early:** the 34-page notice took about a third of a second to read on this PC. Measure it inside the real server function before building the rest. If it goes over the limit, read it a few pages per step.

## 9. Edge cases

- The Authority replaces a PDF under the same name, or renames it: found by its stamp, or by what's inside it, not only its name.
- Same row twice on a page: counted once. Two different prices for one trip in one notice: **Needs a look**.
- "St." / "Saint", "Mt." / "Mount", "Chapleton" / "Chapelton": existing spelling rules, then the owner's answer is remembered.
- "Via" routes are their own routes.
- Two people approve at once: the second gets "These changed. Look again".
- A newer notice arrives while an older change waits: the older one becomes `overtaken`.
- The site is down for days: old data stays, the page says when it was last good.
- Someone tampers with the site: text is treated as plain text, prices need approval, and odd jumps are held.

## 10. Done tests

Tests use small made-up pages and PDFs in the same layout. The Authority's own files are **not** put in the repo, because it is public.

1. A page with 5 rows gives 5 rows, with parish, places and value right.
2. Wrapped names in a PDF are read whole ("CROSS ROADS VIA SOUTH CAMP ROAD").
3. A notice with 2023, June and July prices gives July's price today, and June's for a date in June.
4. A later parish notice beats the main notice for the same trip.
5. A future price waits, and takes over on its day in Jamaica time.
6. An old price on `/routes-and-fares` never replaces a notice price.
7. A row that doesn't fit the notice's rule goes to **Needs a look**.
8. Checking twice with nothing changed adds nothing and fetches no PDF.
9. A page with half its rows gone is held, and nothing else changes.
10. The site is down or slow: the run fails with a reason and the old data is untouched.
11. Two checks at once: one runs, the other is refused.
12. **Use all** on 511 prices changes all or none, and scrolling reaches all 511.
13. Owner approves a live route: people see the new price and the credit. Staff approve the same thing, also by calling the server directly: people still see the old price.
14. A fare asked at the stand after the start date is not changed by **Use all**. An ordinary office edit is. The stand record is still there after the official price goes live.
15. **Not now** hides an item, and it returns when the value changes again.
16. A route missing for 3 good checks shows under **Needs a look** and stays live.
17. A town chosen once is remembered next time, and its routes load.
18. A page link to another host is never fetched.
19. View-only staff can look and can't change anything, on the server too.
20. A signed-in Roam Plug user can't read any `ta_` table.
21. The timer's call goes out but the check fails: Roam Plug Admin's health turns red. It clears after a good check.
22. Every screen state on phone (393 × 852), tablet (820 × 1180) and desktop (1440 × 900), light and dark.
23. Once, by hand and read only: the reader run against the real site. Row counts match §2, and 20 rows picked at random match the notices by eye.

24. Approving one way doesn't put the other way's waiting fare live.
25. An approved future price is not live at 11:59 pm the night before in Jamaica, and is live after midnight's first timer run. Pressing **Publish** the day before doesn't release it.
26. One price that jumps 50% in a notice where the others rise 20% goes to **Needs a look**, and **Use all** leaves it alone.
27. A name 9 points off its line, an amount in three pieces, a misspelt heading, and a parish that carries on over the page are all read right.
28. Four new notices at once: each is read once, one per run, all within the hour.
29. A failed fetch tries again at the set waits, then stops and says so.
30. Clean-up removes only what is over 12 months old and finished.

## 11. Order of work

1. Reader, with the server limit measured.
2. Tables, the check, approving.
3. Dominion page, route page line, Roam Plug credit.
4. Timer and health.
5. After going live: the first check, then the owner approves the July 2026 prices.
6. **Next job:** the missing places, Spanish Town first. Until then those routes stay under **Places to add**.

## 12. Findings

1. **Every waiting fare is from an old price list.** Don't publish any route until step 5.
2. **The owner's Services file is cut short.** The check fills the gap by itself.
3. **The notices' wording doesn't add up in places:** July's J$8.64 is more than 8% above June's J$7.56, and the rural notice gives two different 2023 rates. The printed fares follow the printed rate, so Roam uses the printed fares.
4. **Real fares at the stand may differ from official ones.** That's why a fare checked in person is kept and shown beside the official one.
5. **Padmore to Chancery Street:** the two notices disagree on the distance (3.24 km or 8.6 km). The app won't choose. The owner will be asked, and the stand is the place to find out.

## 13. After the second opinion

Checked against the code and the notices. All 16 points were right except one part of the first.

- **Changed as advised:** owner check on the server; a separate record for fares asked at the stand; odd single prices pulled out; health told how each check really ended; reading by bands; one PDF per run; paging; no settings table; a much simpler page; more tests; retries with waits; 12-month clean-up; four facts corrected in §2.
- **Done differently, M1:** the advice was to stop **Publish** from putting fares live. Then a route could never go live the first time, and staff fares would have no way out. Instead, a future price never sits on the route before its day, so Publish can't release it, and an official approval touches one way only.
- **Done differently, M4:** the advice was a fixed 30% limit. A real 35% rise everywhere would then put every route on the "look at this one" list. Comparing each price with the rest of its notice catches Padmore and lets a normal rise through.

## The missing places (27 Dec 2026)

558 names on the Authority's lists weren't on our town list. `20261227201443_plug_small_places.sql` settles 356 of them:

- **235 new small places** (housing schemes, districts, malls). A small place is level 4 in `geo.boundaries`: a name and one point inside one of the 775 communities, with no border. Roam Plug's search and Go, Pin a stand, uploaded files and this check read levels 3 and 4. Stations, borders and the map pages read 0 to 3.
- **The rest are other spellings** of towns we have ("Cross Road", "Savanna La Mar"), kept per parish in `geo.town_name`.
- **Where the points come from:** OpenStreetMap, 27 Dec 2026. Each was checked against the distance printed in the notices: 196 agree, 39 have no distance to check. Any that didn't fit were left out.
- **Two routes moved:** Prospect to Linstead and Orange Hill to Browns Town were on a place of the same name in another parish.

**After it:** about 560 new routes to add instead of 124, about 333 with a price, 37 of them from Spanish Town.

**Left for the owner**

1. Done: "Kingston" alone (54 trips) means Downtown, the owner's choice on 27 Dec. It can be changed later.
2. Springfield to Montego Bay (16 km) and Pleasant Hill to Port Antonio (4 km) are on the wrong Springfield and Pleasant Hill. Keep them unpublished.
3. 201 places we couldn't find, or found in two spots. They stay under **Places to add**:
   - St. Catherine (49): Polly Ground, Bannister, Giblatore, Kentish, Mount View Estate, Avairy, Avon Park, Banbury, Bayside, Bellfield, Bois Content, Bungo Town, Cherry, Claremont, Content, Crescent District, Cromarty Grove, Dam Head, Dover, Frazers Content, Grant Land, Hommily, Innswood Village, Jew Pen, Jews Pen, John Crow Spring, Mandela Highway, Marlie Hill, Moreland, Mount Pleasant, Mount Rosser, New Causeway Fishing Village, New Works, Nutshell, Orangefield, Pusey, Queens Hill (Old Works), Red Ground, Seville Meadows 1, Seville Meadows 2, Seville Meadows 3 (Spanish Village), Simon/kensington Village, St. John's Heights, Tredegar Park, Vineyards, Waterloo Gardens, West Queens Park, White House, York Street
   - Clarendon (28): Spalding Hill, Mocho, Victoria, Allison, Banks, Belcarres, Blackwoods, Comfort Village, Ebony Park, Folly, Glenwood, Kemps Hill, Kennedy Grove, Leicesterfield, Long Look, Longsville, Malton, Mitchells Hill, Mizpah, Mount Providence, New Ground, Sedge Pond, Sevens Heights, Simon, Springfield, Stewarton, Sunberry, Wildcane
   - Hanover (4): Bamboo, Claremont, Haughton Court, Saint Simon
   - Kingston and St. Andrew (7): White Hall, Free Town, Mahoney District, Nine Miles, Padmore, Tavern/ Kintyre, Unit
   - Manchester (22): Mizpah, Allison, Bath, Caenwood, Cheapside, Farm, Grove Place (bottom), Heathfield, Land Settlement, Malton, Mannings Field, Morelands, Morningside, Mount Prospect, Nomprel, Over River, Providence, Resource, Shirehampton, Spalding Hill, Three Chain Road, Warwick
   - Portland (6): Drapers Heights, Flat Grass, Industry, Rio Grande Valley, Scotts Run, Shantamee
   - St. Ann (23): Lewis, Camperdown, Clapham, Farm Town, Grants Bailey, Grants Mountain, Muir House, Bamboo Walk, Coultart Grove, Days Mountain, Dressikie, Dunnsville, Hermitage, Irons Mountain, Mile End, Petersfield, Race Course, Retirement, Rising Sun, Three Hills, Tryall Heights, Valley Bush, Wellington
   - St. Elizabeth (22): Burnt Ground, New Holland, Barton, Bartons, Brinkley, Buena Vista, Fort Charles, Fyffes Pen, Genus, Happy Grove, Lower Works, Marlborough, Morningside, Northampton, Northhampton, Park Mountain, Rock Hall, Rocky Hill, Round Hill, Russell Hill, Scholefield, Vineyards
   - St. James (18): Bouge, Cambridge Meadows, Chatham, Clock, Estuary, Guilsbro, Gutters, Hendon, Hendon Norwood, Lethe, Meadows Of Irwin, Melbourne, Montpelier (hanover), Moore Park, Sign, Spring Mount, Sunvalley, The Estuary (Lagoon Circle)
   - St. Mary (11): Cox Piece, John Crow Spring, Marlborough, Oxford, Rose Hill, Stewart Town, Stewart Town (big Gate), Tryall Heights, Wakefield, Windsor Castle, Zion Hill
   - St. Thomas (4): Ness Castle, Pomfret, Richmond, Swamp Road
   - Trelawny (3): Coral Spring Village, Davis Pen, Zion
   - Westmoreland (4): Chichester, Gordon, Grove, Shrewsbury Logwood
