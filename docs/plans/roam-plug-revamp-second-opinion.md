# Roam Plug revamp: second opinion

Read-only review, 25 December 2026. I changed no app code, database, plan or drawing; this report is the only file I wrote.

I use **checked** when I proved the point from the files, the workbooks or a drawing, and **my opinion** when it is judgement rather than proof.

## 1. Verdict

**Ready after fixes — not ready to build as written.** The direction is right: one app for walking and driving, the route and fare guide before live counts, and a clear transit-sign look; the plan is strong on what people see. But the world promise is still mostly a country-picker and a list of fields, not a safe data and server design, and "every route works both ways at the same fare" is an unproven guess while the workbook's "one way only" claim is already wrong once. Fix the must items below and rewrite the data and server parts before cutting any slice.

### The three people

| Person | What the plan gives them | Where they get stuck |
|---|---|---|
| **On foot, no car, no account** | Nearby starts On foot. Go shows a place to type the destination. Ways to get there and Route show the stand, the fare and its checked date. Find a part and Part are meant to work without a car. | With location refused, there is no town control on Nearby or Help, and today's code silently uses Kingston (see M1). The "4 min walk" is not defined (M5). The return taxi may not exist or may not cost the same (M4). Before launch, Mandeville's food, toilets, ATMs and pharmacies are still the plan's own biggest risk (§17.3). |
| **A driver** | Driving mode, the driving chips, the Vehicle tab only after adding a car, and the old garage/fuel/service jobs are all named. Find a part still works before adding a car. | Driving mode inherits a filter written in minutes of walking (S6). The Directions card says "Drive or walk there" and is cut off (S3). The whole driver side waits for a four-slice big-bang go-live (S1). |
| **Someone in a second country** | A country list, a not-live page, and a country pack that names currency, areas, phone format, time zone, week start, fuel grades and transport types. | The shop and place machinery still fixes Jamaica in database checks, database functions, server validation and phone code (M2, M3). A shop cannot be created outside Jamaica's latitude box, and a person there is treated as having no location (M3). No screen or database change is listed for `geo.boundaries` or `fleet.stations` (M2). The app is still English-only although "languages" is in the pack (S13). |

### The tabs

The five tabs are the right shape. **Nearby, Go, Help, Me**, with **Vehicle** only after a car is added, puts the two walking jobs first and keeps the car as an extra. People will look for Saved, Account and Inbox, but those are deliberately one tap away in Go/Me/the bell; that is acceptable.

The missing thing is not another tab. It is a **town or location control on Nearby and Help** for someone with no GPS (M1). Also clear up the word "Help": the tab now means emergency and roadside help, while today's FAQ and WhatsApp support move to "Privacy and help" (S11).

### The biggest miss

**The plan has not turned "for the whole world" into a real seam through the product.** It names a country pack, but the live shop, place and geography code has Jamaica baked into checks, triggers, views, default coordinates, time zones and phone formats. Until those are made country-driven in slice 1's migration and server contract — with a second country actually exercised — adding a country stays a code project. That is the centre of the owner's goal, and it is the part of the plan I would rewrite first.

## 2. Must fix before building

### M1. With no location, the app quietly pretends the person is in Kingston

**Where:** Plan §7 Start, line 163 ("If refused, the person can type a town") and §12 line 356; `apps/plug/src/live/ExploreSheet.tsx:34-55,99-104`; `apps/plug/src/live/maps.tsx:88,158-159`.

**What I found (checked):** Today's Nearby code falls back to `KINGSTON` when the phone refuses location, and then sends that fake point to `/places/search`. The maps start at Kingston coordinates too. The plan says the person can type a town, but no screen in §7 gives Nearby or Help a town control that replaces "where I am". Go's From is separate. In a second country a refused-location user would be shown distances from Jamaica.

**Fix:** Remove every Kingston fallback. When there is no fix, store no pin and show a town selector on Nearby and Help; only use a town centre after the person picks it. Never send a made-up point to the server.

### M2. A new "Area" table would sit beside the geography that already exists, and Jamaica rules would still drive it

**Where:** Plan §10 lines 318-334; `supabase/migrations/20261028170000_places_phase1_schema.sql:78-107` (`places.place.pcode`); `supabase/migrations/20261030015141_places_register.sql:3-35,137-175`; `supabase/migrations/20261028174000_places_phase5_views.sql:429-433`; `supabase/migrations/20261224230122_plug_store_stock.sql:288-298`.

**What I found (checked):** `places.place` already has `pcode`, supplied from `geo.boundaries`, and a trigger fills it from the pin. `places.place_list_row` joins those boundaries, takes `left(p.pcode, 4)` as the parish and calculates `outside_jamaica` from Jamaica's latitude and longitude box. The plan adds a new Area table and a country to Place but never says what happens to `pcode`, `geo.boundaries`, `fill_place_pcode`, `parish_name_at` or the `outside_jamaica` flag. It also says Dominion and Fleet read the same places: gas stations are still written through `fleet.stations` and are only copied into places. Making a country required on `places.place` would also break existing inserts from the partner shop sync, station checks and the JAA list, which do not set country.

**My opinion:** Two area sources will drift, and making country required after "moving the apps over" is not enough unless every writer is changed first.

**Fix:** Design one country/area model on top of the existing boundary tables, not a second Area list; replace `outside_jamaica` with a check against the place's country; update every view, trigger and insert path (including `fleet.stations` and the Partners sync) before making country required; prove one write from each app in a second country.

### M3. The shop features still put Jamaica and Monday in code the country pack cannot reach

**Where:** Plan §11 line 348 ("The stock calls ... stay as they are, except ..."), §3 lines 73-86; `supabase/functions/partners/input.ts:6-9,24-31,53-54`; `supabase/migrations/20261224230122_plug_store_stock.sql:11,118-120,215`; `supabase/migrations/20261225133219_plug_photos_results.sql:32,285-300`; `apps/plug/src/live/stock.ts:14,19-26,51-74`; `apps/plug/src/live/count.ts:5-9`.

**What I found (checked):** A row-level check only allows WhatsApp numbers starting 876 or 658. `stock_days`, `plug_monday` and `plug_count` use `America/Jamaica`; the weekly totals table refuses any week that is not a Monday. The API has a fourteen-parish list and a Jamaica latitude/longitude range. The phone formatter is `J$`; `myPin` rejects every point outside a Jamaica box; opening hours subtract five hours; phone links add +1876; the week calculation is fixed to a Jamaica Monday. A country pack made of rows cannot change any of those.

**My opinion:** Calling this "the stock calls stay as they are" hides several real migrations and contract changes.

**Fix:** Write the shop country seam explicitly: every shop function gets its country through its place; time zone, week start and dialling code come from the pack; replace the phone check, latitude box, parish list and fixed Monday with country-aware checks; change `plug_monday`, `plug_week`'s check, `stock_days`, `myPin`, `weekOf`, `openLine`, `telLink` and `whatsappLink`; add tests with a non-Jamaica shop.

### M4. The workbook does not support "every route works both ways", and its "one way only" premise is false once

**Where:** Plan §4 line 104 and §15 finding 11 (line 422). Checked in `Jamaica_Parish_Route_Fares.xlsx`, sheet **All Routes**, rows 187 and 490.

**What I found (checked):** The fare workbook contains **Duncans → Discovery Bay** (St. Ann, J$250) and **Discovery Bay → Duncans** (Trelawny, J$250): both directions are listed. No service row is the reverse of another in the 857-row service workbook, but that does not prove every listed route has a return service, a return stand, or the same return fare. The plan's import also has to merge that existing pair rather than create a duplicate. Mandeville's 72 shared routes are still the largest hub and the start is right (see "Checked and fine"), but the two-way rule is a separate guess.

**My opinion:** The workbook records outbound routes to a hub; it is not a statement about return operation or pricing.

**Fix:** Load every workbook route as a single, unpublished direction. Staff confirm the return route and its fare before it can publish; the same fare may be copied as a convenience but is not assumed. Merge the Duncans pair on import.

### M5. "4 min walk" and "300 m" have no defined calculation

**Where:** Plan §4 line 94 and §7 lines 183-184; drawing prompt line 42 and screens 1, 6, 21, 23. Directions are delegated to the phone's own maps (plan line 281); no walking-route service is named.

**What I found (checked):** The plan never says whether the walk time is straight-line distance, a real walking route, or a fixed speed, or when it is recalculated. A person across a highway, river or blocked road can be given a short time that is false. This matters most for the person on foot, who is the first user.

**My opinion:** A straight-line estimate presented as "4 min walk" is not safe enough for the core job.

**Fix:** Compute walking distance and time from a real walking route and cache it; until that exists, show only "about X km away" (straight-line, labelled) and no minutes. Add one test with a barrier between the person and the stand.

### M6. The new server calls are not specified enough to build, and the limits are phrases rather than numbers

**Where:** Plan §11 lines 338-346; current public reads at `supabase/functions/platform-catalog/index.ts:224-240,253-272`.

**What I found (checked):** The plan names seven groups of new calls but gives no input or output fields, types, required/optional rules, maximum rows, paging cursor, sort tie-break, HTTP status or error shape. It says "limited per person per minute" and "a sensible amount" without a number, and no limit at all for towns, ways, route, fare report or route suggestion. Today's `/places` returns every non-station place with no row limit; `/places/search` accepts any latitude and longitude. The stock calls show the house standard the plan should follow: 30 a minute, 50 rows a page, 200 rows an answer.

**Fix:** Before slice 1 or 2 is built, write one contract table for every new call with exact fields and types, required flags, result caps and cursor, sort tie-break, error codes, body-size cap, and numeric limits per connection and signed-in user, including the 429 answer.

### M7. "Tell me when it is" promises an email but leaves consent, storage and sending undefined

**Where:** Plan §3 line 86, §6 line 143, §10 line 330, §11 line 345.

**What I found (checked):** The new Country interest record is written without an account. No screen asks for consent to be emailed, no keep-for period or unsubscribe is stated, and the plan says the record is "deleted with the account" even though there is no account. No rate limit or bot check is named for this anonymous email door. The drawing's text promises "we will send a quick note". There is no stated way to send it or keep it truthful.

**Fix:** Make "Tell me when" sign-in-only and use the account email; store per-country consent, an expiry, and an unsubscribe/delete path; rate-limit it and prove it sends only to confirmed opt-ins.

### M8. Two drawings put Mandeville in Louisiana

**Where:** `add_a_place_where_is_it/screen.png` and `ridge_auto_parts_about/screen.png`.

**What I found (checked visually, and in the saved images):** Both map images show Mandeville, Louisiana: "Lake Pontchartrain", "Tammany Trace Bike Path", "Old Mandeville Historic Association" and US street names. The prompt explicitly asks for Mandeville, Jamaica and a calm map with no readable street names. The shop About image also uses a drill picture where the prompt asks for a steel nut and bolt.

**Fix:** Redraw both map cards from the real Mandeville, Jamaica area with the approved calm map styling and no readable street labels; do not reuse these screenshots. Replace the drill placeholder as part of the same redraw.

## 3. Should fix

### S1. Four slices on one go-live day is too big for one switch

**Where:** Plan §5 lines 121-133.

**What I found (checked):** The plan puts country data, the new shell, Nearby, Place pages, Search, Add a place, Me, sign-in, the Go guide, Help, and the entire garage/fuel/service/papers/parts revamp into one release, with no trial release and no smaller switch. The plan is right that people should not see half an old and half a new app; that does not require four slices to be proven at once.

**My opinion:** A fault in any one slice would block the on-foot core that already works, and the owner would have a very large surface to test in a single sitting.

**Fix:** Make two public cutovers: slices 1–2 first (Nearby, Place, Search, Add a place, Go; the walking promise), with today's app still reachable from one clear "garage and vehicles" link until the second cutover; then Help and Vehicle, removing the old link. Keep one app switch per cutover.

### S2. The shop drawings break the "never an example picture / never an empty box" rule

**Where:** `ridge_auto_parts/screen.png`; `ridge_auto_parts_about/screen.png`; plan §7a lines 263 and 270; `plug-store-stock.md` R10 and R30.

**What I found (checked):** In In stock, three no-photo rows are empty pale boxes and the fourth has a cloud/download glyph instead of the wiper-blade picture. R30 says no Roam example pictures: the placeholder must be the part-type icon at the same size. In About, "Call before you drive" is absent even though R10 and §7a say once on the page; it appears only on In stock.

**Fix:** Put the part-type icon in every no-photo tile (including a wiper icon), and put "Call before you drive" once above the In stock/About tabs so both tabs carry it.

### S3. The drawings clip their own sample words

**Where:** `manchester_road_gas/screen.png` (title "Manchester Road G..."), `ways_to_get_there/screen.png` ("Drive or walk t..."), `ways_to_get_there_with_one_change/screen.png` (same card).

**What I found (checked):** The supplied sample name and the supplied card label do not fit. Rows and cards are narrower in real user content, so the problem will be worse. A person at the roadside cannot read the name of the place or the action.

**Fix:** Let the top-bar title wrap or shrink without truncation, and replace the last card's label with the plan's plain "Directions".

### S4. The Fare is wrong drawing passes off a made-up route as the page behind the sheet

**Where:** `fare_is_wrong/screen.png`; `code.html:216,225-226,232`.

**What I found (checked):** Behind the sheet is an old-looking page with "Route 22 · Express", "Est. travel 35 min" and "Boarding points". None of those exists in the plan or workbook; they are precisely the timetables, route codes and arrival claims the prompt says to drop. The prompt asked for the dimmed Route page.

**Fix:** Replace the background with the new Route screen; keep route numbers, travel-time estimates and boarding-point sections out entirely.

### S5. The drawing set uses generic line icons where the plan promised sign pictures

**Where:** `nearby_on_foot`, `nearby_driving`, `filter`, `add_a_place_what_is_it`, and others; prompt lines 33-35; plan §13.

**What I found (checked):** Restroom is a male/female figure (not a toilet), ATM is a dollar sign (not an ATM), Taxi is a plain car, and the four service tiles use thin icons from the control family. The prompt separates "things" (flat full-colour pictures on tinted tiles) from "controls" (one-colour line icons). This blurs the chosen transit-sign system and makes several places look like controls.

**Fix:** Use the exact flat picture for each thing on its tinted tile, and keep the line family only for controls; update every screen in one pass.

### S6. The filter is only a walking filter, even in Driving mode

**Where:** `filter/screen.png`; plan §3 line 69 ("Minutes to walk" / "Distance to drive") and §7 line 170.

**What I found (checked):** The drawn Filter says "5 min walk, 10 min walk, 20 min walk, Any" and has no driving form. The plan's driving mode shows distance to drive and a Driving chip row. A driver opening Filter would be asked how far they can walk.

**Fix:** Make the distance block follow the mode: walk minutes and metres on foot; drive distance or drive minutes in Driving. Draw the Driving state too.

### S7. The Sign in drawing ticks consent before the person agrees and ignores the phone's platform order

**Where:** `sign_in/screen.png`; plan §7 line 161; prompt line 234.

**What I found (checked):** The "I agree to the privacy rules" box is already ticked. Google is listed before Apple on every phone, although the plan says the phone's own first. The drawing also uses placeholder circles rather than the required Google/Apple marks.

**Fix:** Start the consent box empty, put the phone's own provider first, and build the buttons with the official provider marks.

### S8. Accessibility and dark mode are not acceptance criteria

**Where:** Plan §7 line 153, §14 test 18 (line 402), §18 line 449; all 25 drawings are light-only.

**What I found (checked):** The only measured screen rule is 393 × 852 with 48 px buttons. There is no check for 320 px width, 200% text, focus order, visible focus, screen-reader names, live announcements, keyboard/closing sheets, or reduced motion; no dark drawing exists even though the prompt lists dark colours and §18 calls dark "designed". The prompt's bright-sun claim has not been tested on a phone.

**My opinion:** A high-contrast palette is not the same as proving a person can read and operate it outdoors.

**Fix:** Add one acceptance list covering those items, draw the dark state, and test at 320 px and 200% text in sunlight on a real phone; make any failure a gate like the 48 px rule.

### S9. The new Add a place photos can carry the phone's GPS in their metadata

**Where:** Plan §7 Add a place line 175 and §7a line 263; there is no rule for photo metadata in this plan.

**My opinion:** A phone photo normally carries hidden location and time data. The existing Partners photo path strips it (plan `plug-store-stock.md` §15.1), but the new place-photo upload has no such rule.

**Fix:** Strip all metadata from every uploaded place photo on the server, before storage, and add a test photo with GPS and camera data.

### S10. The workbook cleaning and dedupe rules are missing

**Where:** `Jamaica_Parish_Route_Services.xlsx`, sheet **All Routes**; plan §4 line 97.

**What I found (checked):** The 857 service rows contain 635 "Route Taxis", 201 "Rural Stage Carriages", 20 "Route Taxi" and 1 "Route taxi": two types with four strings. The fare workbook also has Rennock Lodge → Downtown three times, all at J$180 (rows 17-19). The plan names only two types and does not give the rule for spellings or identical duplicate rows.

**Fix:** Add an explicit loading map for the two accepted types and the other spellings (including parish name variants), plus one content key that collapses identical rows; fail an unknown value rather than dropping the row.

### S11. Today's FAQ, guidance and WhatsApp support do not have a designed home

**Where:** Plan §7 line 210, §8 line 289; `apps/plug/src/screens/generated/HelpScreen.tsx:41,72,101-117`.

**What I found (checked):** Today's Help has FAQ search, fuel/maintenance questions and a WhatsApp support number. The plan turns Help into emergency/roadside help and moves "help" to Me's "Privacy and help" with only "questions" and "Contact us". No new screen lists the FAQ content or the support line, so moving the old Help tab is likely to drop it.

**Fix:** Add a "Support" screen under Me (leaving the Help tab for emergencies) with the FAQ search, the questions and the WhatsApp support contact; link to it from "Privacy and help".

### S12. The two country drawings make promises the product cannot yet keep

**Where:** `not_in_this_country_yet/screen.png`; `your_country/screen.png`.

**What I found (checked):** The not-live page says the note will come "as soon as local transit routes and fares go live" even though the app is also places, help, fuel and parts. Its second button is fixed to "Look around Jamaica", which will be wrong when another country is live. The Your country globe tile contains a tiny fake window labelled "GLOBAL ACCESS", not the plain blue-and-green globe in the prompt.

**Fix:** Use plain copy about Roam Plug being ready in the country, make the live-country button follow the actual live country, and replace the globe tile with the specified simple globe.

### S13. "Languages" is offered but there is no translation path

**Where:** Plan §3 line 80 and §7 line 209 ("country and language").

**What I found (checked):** The country pack lists languages and the Settings screen offers a language choice, but every screen, generated string, ticket, route type and help message in the plan is in English, and no translation source or test is named. Choosing another language would change a label and nothing else.

**Fix:** Remove language from the pack and Settings for this revamp; add languages only with the translated content model and a second-language acceptance test.

## 4. Nice to have

### N1. Clarify the drawing count

**Where:** The export folder has 26 folders; `roam_plug` contains only `DESIGN.md`.

**Checked:** There are 25 drawing folders with `screen.png` and `code.html`, plus one design-token folder. Say "25 drawings plus the theme file" in the plan so nobody hunts for a 26th picture.

### N2. Say where the three-tap clock starts

**Where:** Plan §1 line 19 and Done test 1 line 385.

**Checked:** From Go, after typing and choosing the destination, Ways to get there already shows the stand name and fare; the Route map is one tap further. From a fresh Welcome screen there are also Start and the Go tab first. Say whether the clock starts at Go, and when typing starts and the destination is chosen, or the success measure is ambiguous.

### N3. List the old-path redirects

**Where:** Plan §8 line 298, Done test 14 line 398.

**Checked:** The actual routes include `/stations/:id`, `/places/:id`, `/parts/:partId`, `/tolls`, `/pending`, `/gps` and `/garage/:id/remove`. The test says old links must open the right page, but no redirect table is written. Add a short old-to-new path table so the builder does not have to invent it.

### N4. Say what replaces "Vehicle added"

**Where:** Plan §7 Vehicle lines 212-231; today's `/garage/added` in `apps/plug/src/App.tsx:142`.

**Checked:** The old confirmation screen is not in the new screen list. State that after Add a vehicle the person lands on the new Vehicle tab with the car shown and the new tab visible; otherwise the confirmation is silently dropped.

### N5. Update the app pack with the plan

**Where:** `docs/app-pack/app.md:64-67`.

**Checked:** The app pack still says "Country: Jamaica only", "Time zone: America/Jamaica" and "Currency: Jamaican dollars" as binding local settings. After the revamp those rules would contradict the plan. Add "as supplied by the active country pack" to those lines in the slice that changes them.

## 5. The drawings: one line for each of 25

1. **Nearby, on foot** — Right layout and good emphasis; replace the generic line icons (a restroom shown as people, an ATM as a dollar sign) with the specified sign pictures, and show Shops before More.
2. **Nearby, driving** — Right layout and the Vehicle tab is in the right place; same sign-picture problem as screen 1.
3. **Filter** — Change it for Driving: "5/10/20 min walk" cannot be the distance control in a car; it must switch to drive distance or drive minutes.
4. **Search** — Right groupings and sample; the parts row uses a wrench (mechanic), not the nut-and-bolt sign.
5. **Manchester Road Gas** — Right order and content; the title is cut to "Manchester Road G..." with the supplied sample, so let it fit.
6. **Main Street Taxi Stand** — Right cards and tab row; change "Walk there" to "Walk to the stand" so the destination is clear.
7. **Ridge Auto Parts, In stock** — Wrong placeholders: three blank boxes and a cloud glyph; R30/§7a requires the part-type icon at the same size when there is no checked photo, and a wiper icon for the blade.
8. **Ridge Auto Parts, About** — Must redraw: the map is Mandeville, Louisiana (Lake Pontchartrain, Tammany Trace), not Jamaica; the front-photo placeholder is a drill, not the steel nut and bolt.
9. **Photos of a part** — Right; full-screen picture, counter, dots, part price and Call block match the plan.
10. **Something's wrong** — Right; six reasons, the selected Wrong price, the price field and Send all match.
11. **Add a place: what is it?** — Right field list and progress line; apply the same sign-picture fix as the other screens.
12. **Add a place: where is it?** — Must redraw: the map is Mandeville, Louisiana with US street names; use Mandeville, Jamaica, calm map styling, no readable street names.
13. **Add a place: details** — Right; Name, Open, What's there, Anything else and Send match.
14. **Place sent** — Right; being-checked card and Add another / Done match.
15. **Welcome** — Right; strong transit-sign image, no country in the branding, Start and Sign in in the right order.
16. **Your country** — Replace the globe tile: it has a tiny fake "GLOBAL ACCESS" window inside it; use a plain globe picture.
17. **Not in this country yet** — Change the sentence from transit routes and fares to the whole app, and make "Look around Jamaica" follow the actual live country.
18. **Sign in** — Right fields and buttons, but the privacy box is ticked before the person agrees; put the phone's own provider first and use the official marks.
19. **Go** — Right route form, saved row and popular cards; do not show "Saved" to a signed-out person.
20. **Where to?** — Right search and recent list; Port Maria has fares but no service rows in the workbook, so it must lead to the planned "No taxi found" state with Suggest a route (the builder notes do say this).
21. **Ways to get there** — Fare, stand and walk line are right; "Drive or walk there" is cut off and mixes two modes. Make the last card plain "Directions".
22. **Ways to get there, with one change** — Arithmetic and stand sequence are right: J$230 + J$260 = J$490; fix the same cut-off "Drive or walk there" card.
23. **A route** — Right ticket, stand and "Checked 12 Dec 2026"; the "map" is only a dot pattern, so use the same calm real map style and show where the stand is.
24. **Fare is wrong** — Right sheet, wrong backdrop: the page behind invents "Route 22 · Express", 35 min and "Boarding points"; replace it with the new Route screen.
25. **Suggest a route** — Right form; it adds "Which taxi?" and "Where do you get it?" which the plan's screen row does not list — add them to the plan or drop them.

## 6. What I checked and found fine

- **Workbook totals:** 857 service rows, 903 fare rows, fares J$120–J$410; 22 fare rows contain "via" inside an origin or destination (the plan says 22; checked). Four parishes (Hanover, St. Mary, Portland, St. Thomas) have fares and no service rows. Correct.
- **The start town:** After stripping "via" and matching town spellings, 520 routes agree across the two workbooks. Ranked by shared routes into a town: Mandeville 72, Montego Bay 68, Spanish Town 55, Ocho Rios 45; Kingston 14. Mandeville is the right first town; the plan's figures are accurate.
- **Route coverage of today's app:** I counted all 76 path strings in `apps/plug/src/App.tsx:101-176` (including the catch-all). Every live screen family has a home in §8: splash/welcome/how-it-works, explore/list/filters, stations, mechanic/facility/other places, tolls, map steps, contributions/pending/withdraw, fuel steps, garage steps, parts, inbox, account/settings/privacy, help, paused and shared loading/empty/offline states. I found no whole screen family silently missing; the gaps are the FAQ/support content (S11) and the "Vehicle added" confirmation (N4).
- **Shop survival table:** Plan §7a covers the checked shop page, stock search, sold-out and shop-gone states, checked photos with no example pictures, Photos gestures, weekly counts, "nobody had it", no stock counts, fit uncertainty, nearest-first sorting, "Call before you drive" and no stale stock from an old copy. Those map to R1–R40 in `plug-store-stock.md`; the code/SQL hard-coding in M3 is what breaks a second country, not a missing rule in the table.
- **Existing abuse limits that must stay:** Stock calls: 30 a minute per connection, 50 rows a page, 200 rows a result; weekly count: at most 10 a week from one connection per shop/button; wanted words: 5 a day from one connection. I found no proposed weakening of these. The new calls in M6 need the same treatment.
- **Safety choices already in the plan:** No roadside pickups, live counts deferred, staff check and owner publishes, fare reports never change a fare until accepted, stock never shown from an old saved copy, counts never show a stock number, and places/routes wait for a pinned stand plus checked fare plus publish. These are good and should stay.

## 7. What I could not check, and why

- **Live database and live counts:** I did not run SQL or query production. The 62 gas stations, 12 toll plazas, zero approved live shops and migration state are taken from the plan, not re-counted.
- **The running app and test suites:** I did not start a server, reset a test copy or run Playwright/SQL checks. The claims that the shop checks are 33/33 and all app tests pass were not rerun.
- **All server code:** I read the relevant routes, validation, stock functions and migrations named above, not every line of `explorer`, `platform-catalog`, `partners`, or every migration. My data and contract findings cite the definitions I did read.
- **The Stitch project itself:** I used the exported `screen.png` and `code.html` files. I did not open Stitch. I did not measure colour contrast with a tool or test the screens in sunlight, on a phone, at 320 px or at 200% text.
- **The taxi network drawing:** I read its extracted text about the network and pilot, but did not inspect every page visually. The workbook checks above come directly from the `.xlsx` rows.
- **Real phone, email and map providers:** I could not verify a sending provider, a walking-route provider, or how map tiles behave in another country; the plan names none of those.

No new feature ideas were added. The findings above stay within the plan's own goal, rules and screens.
