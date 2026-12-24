# JAA stations and prices in Dominion: plan

Size: **Full** (new tables, a daily job, new screens). Factory playbook v0.4. Apps: Dominion (all the work) and Roam Plug (shows the price, labelled JAA).

## Where we stopped

- **23 Dec 2026: plan written (round 1).** Worktree `C:/Roam/goride-dominion-jaa`, branch `dominion-jaa`, from origin/main `3d0efda17`. No code, no tables, nothing saved from JAA.
- DSH gave a second opinion the same day (verdict: good with changes). Claude checked it against JAA's live answers and our code; what was taken and what was changed is in §11.
- **23 Dec 2026, later:** the owner confirmed JAA also said yes to Plug, so Plug is now in this build (§5.8). Stitch prompts written: `docs/stitch/dominion-jaa-web-prompt.txt` (7 screens) and `docs/stitch/dominion-jaa-phone-prompt.txt` (8 screens).
- **23 Dec 2026, drawings in:** 15 of 15, checked, checklist in §14. Building started with slice 1.
- **23 Dec 2026, built:** database, server, all 8 screens and the Plug label, on test copy slot B (`pnpm check:jaa`, 24 scenarios on phone, tablet and desktop). Not live.
- **23 Dec 2026, going live:** the owner said to put it live. The migration ran on the live database (tables locked to the server, every station and price unchanged); server, Dominion and Plug go out with PR #194.
- **23 Dec 2026, live, then a change of source:** the first live read brought in 231 stations, but the public page's newest price was 10 Nov. The owner's signed-in file had 793 of 823 prices from the current Petrojam week. **The public page read is removed; staff upload the signed-in file instead. §15 replaces every part below about reading JAA's page** (§2, the reader and daily job in §7–8, tests 3–5).
- **23 Dec 2026, evening:** §15 is live (PR #195, migration `20261223224909`; every station unchanged). The owner then asked for the extension; built as §16.
- **Tested 23 Dec:** 12 extension scenarios and the 25 list scenarios on phone, tablet and desktop pass.
- **23 Dec 2026, §16 live** (PR #196). The owner's first real pull (Brave) saved 226 stations and 823 prices, equal to the downloaded file; every Roam station and price unchanged.
- **24 Dec 2026:** the owner asked for a saved login, a schedule and pull settings: §17, built, tested on test copy B and put live.
- **Next:** the owner saves the JAA login and does one pull; then staff answer the stations.

## 1. Goal

**Roam staff turn JAA's public list into checked stations, and a JAA price stands in when a station has no live price from a real fill.**

- **For:** Roam owner and support staff in Dominion.
- **Problem it removes:** Dominion has 62 stations and JAA lists 231. A fill at a station Dominion doesn't have waits on a Station check and holds up the customer. Only 2 of the 62 stations had a live price on 23 Dec.
- **How we know it worked:**
  - (a) Every JAA station has an answer: Added, Already have it, or Skipped.
  - (b) Not one existing station changed because of JAA.
  - (c) Every price that came from JAA says so, with JAA's own price date.

## 2. What JAA gives us (read 23 Dec 2026)

Page: https://www.calljaa.com/fuel-prices/ (public, no sign-in). **The owner says JAA has agreed that Roam can use the data and show it in Roam Plug.**

| Thing | What we found |
|---|---|
| Size | 863 price rows = **231 stations** × up to 5 fuels |
| Each row has | row id, company, station name (sent, but not shown on their page), address, parish, fuel, price, **price date**, upload time, upload (batch) id |
| Fuels | E10-87: 225 · E10-90: 228 · Diesel: 183 · ULSD: 213 · Octane 93: 14 |
| Price dates | **12 Oct to 10 Nov 2026.** 528 of the 863 are dated 5 Nov |
| Uploaded | 15 Dec 2026, about five weeks after the newest price |
| Addresses | 82 of 231 have no number in them; at least 2 are blank |
| Map locations | None |
| Companies | Total 61, Texaco 48, Rubis 37, Independent 27, Cool Oasis 26, Fesco 14, Johnsons 5, Boot 3, JamGas 3, Petcom 2, Unipet 2, Epping 1, Regency 1, Yaadman 1 |
| Shared addresses | Two Total listings at 22–24 Kew Road; four "Gas Bwoy" listings at 2 Graham Street, Ocho Rios |

**What that means:** as of today **no JAA price is recent enough to fill a gap.** The price half is built now and starts working by itself on the day JAA uploads current prices. Until then the prices are visible in Dominion, marked Old.

## 3. Users and permissions

Uses the existing Fuel rights ([dominionPermissions.ts](../../packages/auth-client/src/dominionPermissions.ts)); no new ones.

| Person | Can do |
|---|---|
| Owner, superadmin | Everything |
| Support | See, answer JAA stations, undo, Check JAA now (`fuel.check`; adding also needs `stations.edit` and `stations.verify`, which support has) |
| Analyst | See only (`fuel.view`); no action buttons |
| Roam Plug customers | See a JAA price, labelled JAA with its date, only while it is filling a gap (§5.8) |
| Fleet, Driver, Partners | Nothing. They never see or receive JAA data |

## 4. Scope

| Now | Later | Never |
|---|---|---|
| Read JAA daily; JAA stations list; add / already have it / skip / undo; JAA prices view; JAA price on the station sheet; gap rule; JAA price in Roam Plug, labelled JAA | Nothing planned | A browser extension; automatic links; loading JAA stations as Pending; changing a station's details from JAA; JAA in averages, confidence, report counts or reporter trust |

## 5. Screens

Look: the Fuel control room theme (`dominion-fuel-depot`), existing `fd-` parts. Phone uses phone parts: cards, bottom sheets, full-screen steps. Every action is a visible button. In-app pop-ups only.

Existing screens that stay as they are: Stations list, Station checks, Data fixes, Prices (all tabs), Refineries, Analytics, Gas-card programs. Only the Fuel tab row, the Add station form and the station sheet's Prices tab gain something.

### 5.1 New Fuel tab: **JAA list** (`?page=fuel-jaa`)

Placed after Station checks. Count on the tab = stations still to answer.

- **Control board:** title "JAA list" with an (i) tip ("Stations and prices published by the Jamaica Automobile Association"). Four figures that are also the status filters: **To answer · Already have · Added · Skipped** (tap one to filter, tap again for all). Line under them: "JAA uploaded 15 Dec · newest price 10 Nov · checked today 6:20 am".
- **Check JAA now** button (needs `fuel.check`). While running: "Checking JAA…". After: "Nothing new since 15 Dec" or "New upload: 4 new stations, 860 prices".
- **Two views:** **Stations** (default) and **Prices**.

**Stations view**
- Opens on To answer. No second row of status chips: the four figures do that job.
- Search (name, address, company), filters Parish and Brand, sort: **Looks like one of yours first** (default), Parish, Name. 50 a page. Filters and page are kept in the link.
- Row: station name, brand, address, parish, fuels sold, and one badge: **Looks like yours**, **Maybe yours**, **New**, **Shared address**, **No longer listed**.
- Phone: cards, search icon, Filter sheet.
- No bulk answers: each station needs a look. (Bulk Skip is not needed for 231 rows.)

### 5.2 JAA station sheet (opens from a row)

- JAA's details as written: name, company, address, parish, prices with dates, first and last seen.
- **Might be one of yours:** up to 3 of our stations, each with name, brand, address, status and the reason in words ("Same street number, street and parish"). Button on each: **I already have it**. Nothing is pre-selected.
- **Find another station:** search our stations by name.
- Buttons: **Add this station** and **Skip**. Add is the main button, except when exactly one of ours "Looks like yours": then **I already have it** is the main button and Add is secondary.
- Previous / Next, so a list can be worked through without closing.
- When already answered: what was decided, by whom, when, and **Undo**. Undo never deletes a station that was added; it only removes the JAA link.

### 5.3 Add this station

The existing [Add station](../../apps/admin/src/components/admin/station-database/AddStation.tsx) form, filled in from JAA:
- **Name:** brand + street or area ("TotalEnergies Gilmour Drive"), editable. JAA's own name is often the owner's company ("Bobron Trading"), so it is shown beside the field, not used.
- **Brand:** filled when the company has a match in §6 Rule 8, else blank. JAA "Independent" is left blank on purpose.
- **Address, parish:** from JAA, tidied (extra spaces removed, normal capitals).
- **Pin:** the form looks the address up and moves the map there. The pin is **not** counted as checked; staff move it onto the pumps and tick Pin checked, as today. When the address can't be found, the map opens on the parish with "JAA gives no exact address. Put the pin on the pumps."
- **Reason:** filled with "From JAA list, upload of 15 Dec 2026", editable.
- **Save as pending is hidden here** (Rule 5). The one button is **Save and verify**.
- The form's own duplicate check still runs. When it finds one of ours close by, it offers **I already have it** for that station.
- After saving: "TotalEnergies Gilmour Drive added and verified. 230 left." and the next JAA station opens.

### 5.4 Skip

Small pop-up with a reason: **Same station listed twice · Closed down · Not a gas station · Other** (note needed for Other). Skipped stations stay skipped at the next upload.

### 5.5 Prices view

- The control board figures change to **Filling a gap · Real price used · Old · Check · Not linked** for the chosen fuel, and work as filters.
- Fuel buttons: 87, 90, Auto diesel, ULSD, Octane 93.
- Row: station, parish, JAA price, **price date**, our live price if there is one, and one state:
  - **Filling the gap:** passes Rule 9.
  - **Real price used:** our own live price wins.
  - **Old:** price date fails Rule 9.
  - **Check:** odd price (Rule 11).
  - **Not linked:** JAA station has no answer yet.
- Filter: parish. Export CSV (carries the price date and "Source: JAA").
- Octane 93 is shown here only. Dominion has no 93 grade, so it never fills a gap.

### 5.6 Station sheet → Prices tab ([StationSheetTabs.tsx](../../apps/admin/src/components/admin/station-database/StationSheetTabs.tsx))

For a station linked to JAA, each grade card shows the price in use as the big number and the other one as a small line under it:
- **Real price is live:** ours is the big number, as today. Small line: "JAA J$211.40 · 18 Dec".
- **JAA is filling:** the JAA price is the big number with chips **JAA · 18 Dec** and **Filling the gap**. Small line: "Our last price J$213.90 · Outdated".
- **JAA is old or marked Check:** ours (or "No price yet") stays the big number. Small line with an **Old** or **Check** chip.
- A JAA price never shows a confidence or a report count.
- Button **See in JAA list**.

(Figures are examples.)

### 5.7 Screens to draw

| # | Screen | Desktop | Phone |
|---|---|---|---|
| 1 | JAA list, Stations view | ✓ | ✓ |
| 2 | JAA station sheet, with "Might be one of yours" | ✓ | ✓ |
| 3 | JAA station sheet, already answered (Undo) | ✓ | ✓ |
| 4 | Add station filled in from JAA (step 1 with the address note) | ✓ | ✓ |
| 5 | Skip pop-up | ✓ | ✓ |
| 6 | JAA list, Prices view | ✓ | ✓ |
| 7 | Station sheet Prices tab with JAA lines | ✓ | ✓ |
| 8 | Filter sheet | – | ✓ |

7 desktop + 8 phone. Phone screens follow the six phone rules: the name is in the top bar, search is an icon, the top stays still and only the list scrolls, and notes never push the page down. Loading, empty, error and offline reuse the Fuel section's shared drawings:
- Empty, all answered: "Every JAA station is answered."
- Empty, never read: "JAA hasn't been read yet." + Check JAA now.
- Error: "Couldn't load the JAA list." + Try again.
- Last check failed: amber note, "Couldn't read JAA on 24 Dec. Showing the upload of 15 Dec."

### 5.8 Roam Plug (no new drawing)

Plug's screens stay exactly as they are. Where a price shows today with a pill such as "Confirmed by 3 drivers", a JAA price shows the pill **JAA · 18 Dec** in the same place and size, in the quiet grey style. Places: Explore cards, station list, station page.
- Shown only while it is **Filling the gap** (Rule 9). Old and Check prices never reach Plug.
- It replaces our outdated price for that fuel; when a real fill comes in, the real price returns.
- It counts for sorting and the Cheapest badge, because it passed the same freshness rule. The JAA pill is on the card that wins.
- Map pins show the price as usual; the pill shows when the station is opened.
- Report a price: the "current price" shown there stays our own, never JAA's.
- No "(source)" sentence, no JAA logo.

## 6. Rules

1. **JAA never changes a station.** No JAA code writes to `places.place`, its facilities, aliases, brand or pin. The only way in is a person saving the normal Add station form.
2. **A person makes every link.** Suggestions are never saved by themselves.
3. **One JAA station ↔ one of our stations.** A second listing for the same place is Skipped as "Same station listed twice".
4. **A real live price always wins.** Live is decided by the one existing rule, `places.price_is_live`.
5. **JAA stations wait in the JAA list, never as Pending stations.** Drivers' fills are matched against Pending stations, so a guessed pin could catch a real fill.
6. **JAA prices live only in JAA tables.** Never in `price_current`, `price_observation`, `published_fuel_price`, any price report table, `price_reporter` or `public_place`. Those feed averages, confidence, trust and Plug's own prices. Plug gets JAA prices through a separate field (§8).
7. **JAA's date is the price date,** never the upload time or the time we read it.
8. **Company → our brand:** TOTAL JAMAICA → TotalEnergies · TEXACO → Texaco · RUBIS → Rubis · COOL OASIS → Cool Oasis · FESCO → FESCO · JOHNSONS PETROLEUM → Johnsons Petroleum · PETCOM → Petcom · UNIPET → Unipet · JAMGAS → JamGas. Everything else, including INDEPENDENT, BOOT, EPPING, REGENCY and YAADMAN: blank, staff choose.
9. **A JAA price fills a gap only when all are true** (dates in Jamaica time):
   - the JAA station is linked, and only one JAA station points at ours;
   - the grade has no live real price;
   - the price date is on or after the start of the current Petrojam week, **and** not more than 7 days old;
   - the price date is not before our latest real report for that station and grade;
   - the price is not marked Check.
   This is worked out when the page is opened, not stored, so a price stops filling by itself.
10. **When JAA doesn't fill,** our own last price stays exactly as shown today, marked Outdated. If there is none: "No price yet".
11. **Odd prices are shown, never hidden or deleted.** Marked **Check** when 87 costs more than 90 at the same station, or a price is under J$100 or over J$600 a litre. A Check price never fills a gap. (Comparing 87 with diesel is not a test: either can be dearer.)
12. **Fuel names map by an exact list:** E10 - 87 → `e10_87`, E10 - 90 → `e10_90`, Diesel → `diesel`, ULSD → `ulsd`, OCTANE 93 → no grade. An unknown name is stored with no grade and shown in the check result. The existing `places.map_fuel_grade` must not be used: it turns 93 into 90.
13. **Nothing from JAA is overwritten.** Each upload is kept.

**Suggestions (how "Looks like yours" is worked out)**
- Addresses are tidied first: capitals, spaces and punctuation; RD/ROAD, AVE/AVENUE, BLVD, DR, ST; "22 - 24" = "22-24"; "77A" also compares as 77. "Kingston & St. Andrew" matches either of our two parishes.
- **Looks like yours:** same parish, same street number and same street, brand not different.
- **Maybe yours:** same parish and brand, and same street or same area name; or same number and street with our brand blank.
- Different brand at the same address is shown as Maybe with "Different brand".
- **Shared address** needs a street number in the address. "Main Street, Highgate" on two listings is just the same road.
- Two or more equal candidates on either side: Maybe, with **Shared address**.
- Our stations whose address is only a plus code can't be matched by street; they are found by name search and by the Add form's distance check.

## 7. Data

All in schema `places`. RLS on, service role only, like the station check tables.

**`jaa_run`: every check**
`id uuid pk · started_at · finished_at · started_by text ('schedule' or the staff id) · outcome text check in (running, new_upload, nothing_new, failed) · message text · batch_id text null`. A partial unique index allows only one `running`. A run still `running` after 5 minutes counts as failed.

**`jaa_batch`: each JAA upload**
`batch_id text pk · uploaded_at · read_at · row_count int · site_count int · oldest_price_date date · newest_price_date date`

**`jaa_site`: each JAA station**
`id uuid pk · site_key text unique · company · station_name · address · parish · street_no · street_key · brand_id null → brand (set null) · first_batch_id → jaa_batch · last_batch_id → jaa_batch · place_id null → place (on delete set null) · place_was_added boolean default false · skipped_reason null check in (duplicate_listing, closed, not_a_station, other) · skipped_note · decided_by · decided_at · created_at · updated_at`
- `site_key` = tidied company + name + address + parish. JAA's row id is per fuel per upload, so it can't identify a station.
- `check (place_id is null or skipped_reason is null)`. Status is worked out, not stored: linked → Already have or Added; skipped → Skipped; else To answer.
- Unique index on `place_id` where not null (Rule 3).
- Indexes: `last_batch_id`; `(parish, street_key, street_no)`.
- Decisions are written to the existing change log by `fleet.log_master_change`, on a trigger that fires only when a decision changes, not on every daily read.

**`jaa_price`: each price in each upload**
`batch_id → jaa_batch · jaa_row_id text · site_id → jaa_site · fuel_label text · grade null check in (e10_87, e10_90, diesel, ulsd) · price_per_litre numeric(8,2) check > 0 · price_date date · primary key (batch_id, jaa_row_id)`. Index `(site_id, grade, price_date desc)`. About 900 rows an upload; no clean-up needed.

**Functions**
| Name | Does |
|---|---|
| `jaa_save_upload(run, batch, rows)` | One transaction: batch, stations, prices. Same batch twice adds nothing |
| `jaa_site_list(...)`, `jaa_site_get(id)` | List with filters, counts and suggestions; one station with its candidates |
| `jaa_decide(id, action, place, reason, actor)` | link, skip, undo; row locked; refuses a station that is already linked or not verified |
| `jaa_add_station(id, name, brand, address, parish, lat, lng, reason, actor)` | One transaction: creates the station, runs the existing `verify_station`, links it. Same pattern as "Add a new station here" in `resolve_station_check`. Any missing item undoes all of it |
| `jaa_price_state(place)` | The only place Rule 9 is decided. Used by the station sheet, the Prices view and Plug |
| `jaa_gap_prices(place_ids)` | For Plug: only the grades Filling the gap now, with price and price date |
| `jaa_price_list(...)` | Prices view |

**Merged stations:** `merge_place` is not changed. JAA reads follow `duplicate_of` to the kept station. If that leaves two JAA stations on one of ours, neither fills a gap and both show Shared address until one is skipped.

**No backfill and no change to any existing table.**

## 8. Server (`supabase/functions/explorer`, new file `jaa_admin.ts`)

| Route | Right | Notes |
|---|---|---|
| `GET /admin/jaa/overview` | fuel.view | Figures, last upload, last check |
| `GET /admin/jaa/stations` · `/:id` | fuel.view | 50 a page |
| `POST /admin/jaa/stations/:id/link` | fuel.check | `placeId`; 409 when already answered or that station is taken |
| `POST /admin/jaa/stations/:id/skip` · `/undo` | fuel.check | |
| `POST /admin/jaa/stations/:id/add` | fuel.check + stations.edit + stations.verify | Calls `jaa_add_station`. If it isn't ready to verify, nothing is kept and the missing items come back |
| `GET /admin/jaa/prices` · `/export` | fuel.view | |
| `POST /admin/jaa/check` | fuel.check | Starts a check; 409 when one is running |
| `POST /jobs/jaa-check` | cron secret | `authorizeCronOrServiceRole` |

`GET /admin/register/:id` gains `jaa` (from `jaa_price_state`); its existing `prices` field is unchanged. Role comes from the database through `fuel_guard`, as on the other Fuel routes.

**Roam Plug** (`supabase/functions/platform-catalog/index.ts`, `/stations` and `/stations/:id`): each station gains `jaa_prices`, e.g. `{ "e10_90": { "price": 218.60, "price_date": "2026-12-18" } }`, empty when nothing is filling. It is **not** put inside `prices`: copies of Plug already on phones would show it as "Community price". Old copies ignore the new field. If reading it fails, stations load without it. In the app, `readPumpQuote` ([pumpPrice.ts](../../apps/plug/src/live/pumpPrice.ts)) uses it only when our own price is missing or outdated, and the label is "JAA · 18 Dec".

**The reader (`jaa_reader.ts`)**
1. Open the public page and take the short-lived code it carries.
2. Ask for one row. Same batch id as our last upload → "Nothing new", stop.
3. New batch → read the five fuels, 100 at a time, one request a second, 15 s limit each. About 12 requests.
4. Check before saving: every row has the expected fields; all rows share one batch id; the number of rows for each fuel equals JAA's own total; stations are at least 70% of the last upload. Any failure → save nothing, record why, keep the last upload on screen.
5. Address is fixed to `www.calljaa.com`; no address ever comes from a person or a database row. JAA's text is stored and shown as plain text. Sends no cookie or Roam data, and a plain honest name ("RoamDominion").
6. Blocked (401/403/429) → stop and record it. The daily job then waits 3 days before trying again. Never try to get round a block.

**Schedule:** once a day, 6:20 am Jamaica (`20 11 * * *`), pg_cron → `private.invoke_jaa_check()`, same pattern as the other jobs. On the test copy it reads a fake JAA page, never the real one.

## 9. Edge cases

| Case | What happens |
|---|---|
| JAA renames a station or fixes its address | It arrives as new; the old one shows "No longer listed". When company and address, or company and name, still match exactly one missing station, the sheet shows "Was: …" with **Same station**, which moves the answer across |
| A linked station drops off JAA's list | Link stays; its prices grow old and stop filling |
| Two staff answer the same station | The second gets "Already answered by …" and the row refreshes |
| Our station is later deleted | The link clears; the JAA station goes back to To answer |
| Our station is unverified later | JAA stops filling; the link stays |
| JAA uploads the same prices under a new batch id | Saved as a new upload; price dates still decide |
| JAA uploads during our read | Mixed batch ids → save nothing; next check gets it |
| Blank address | Shown as "No address from JAA"; name search and the map only |
| Price date in the future | Saved, marked Check |
| Petrojam's week is late in our data | The 7-day limit still stops old prices |
| Offline or sign-in expired | Shared Fuel states; nothing half-saved |
| Add saved, reply lost | Trying again finds the station already linked and says so |

## 10. Done tests

Run on the test copy with a fake JAA page and made-up stations; never live data.

**Reading**
1. First check saves every station and price once. Checking again says "Nothing new" and adds nothing.
2. A new upload adds its prices and keeps every earlier answer.
3. Missing field, wrong total, mixed batch or far fewer stations: nothing is saved, the last upload still shows, and the reason is on screen.
4. A block stops the check and the daily job waits 3 days.
5. Two checks at once: one runs, one is refused.

**Your stations are untouched**
6. After reading, linking, skipping and undoing everything, every existing row in `places.place`, facilities, aliases, `price_current`, `published_fuel_price`, price reports, reporters and `public_place` is identical, byte for byte.
7. Station totals, live price counts, averages and coverage are the same before and after.
8. A fill at a JAA-only station still goes to Station checks as "No station near" or "Outside a station's fence".

**Answering**
9. "77 Old Harbour Road" suggests our "77a Old Harbour Rd". Two Kew Road listings both show Shared address. A JAA Independent is never given the Independent brand.
10. No suggestion is ever saved without a tap.
11. Add from JAA opens filled in, can't be saved until the pin is checked, creates one verified station, links it and opens the next one.
12. A failed verify leaves no station behind.
13. A second JAA station can't be linked to the same station of ours.
14. Undo returns it to To answer and leaves the station in place.
15. Analyst sees everything and has no action buttons; the server refuses them too (403).

**Prices**
16. Live real price + newer JAA price → the real price shows.
17. No live real price + JAA price from this Petrojam week → "Filling the gap", marked JAA with its date.
18. The same price 8 days old, or from before this Petrojam week → Old, not filling.
19. JAA price older than our last real report → not filling; ours stays, marked Outdated.
20. 87 dearer than 90 → Check, shown, not filling.
21. Octane 93 shows in the Prices view and nowhere else.
22. When a real fill sets a live price, the JAA line stops filling the next time the sheet opens.
23. Plug shows a filling JAA price with the pill "JAA · date" on Explore, the list and the station page; never an Old, Check or unlinked one; and shows the real price again once a real fill is live. The Report screen never shows JAA's price.
23a. A copy of Plug from before this change shows no JAA price and nothing breaks. If the JAA read fails, Plug's stations still load.
23b. Fleet, Driver and Partners answers contain no JAA price.

**Screens**
24. Every state in §5.7 at phone 393×852, tablet 820×1180 and desktop 1440×900, light and dark; reload, Back and the saved link keep the filters.

## 11. Findings, one fix each

| # | Finding | Fix |
|---|---|---|
| 1 | JAA's "last updated" is the upload day; prices were 5 to 9 weeks old on 23 Dec | Use the price date everywhere (Rule 7) |
| 2 | JAA prices can't fill gaps today | Build the rule now; show old prices as Old in Dominion. DSH would hide them; Dominion's rule is to store and label, not hide |
| 3 | Automatic "clear match" links are unsafe (Claude's first idea; DSH caught it) | A person makes every link |
| 4 | DSH counted 19 stations with wrong-looking prices. Only 1 has 87 above 90 (Johnson's, Beechwood Ave); the rest relied on 87 against diesel | Test 87 against 90 only (Rule 11) |
| 5 | DSH said 77 Old Harbour Road matches none of ours. We have "TotalEnergies, Featherbed Lane" at 77a Old Harbour Rd | Compare 77A as 77 |
| 6 | The existing fuel-name helper turns 93 into 90 | Exact list (Rule 12) |
| 7 | Writing to `price_current` would send JAA prices straight to Plug as if they were real | Separate tables only (Rule 6), proven by tests 6 and 23 |
| 8 | Pending stations take part in matching drivers' fills | Own list; Save as pending hidden (Rule 5) |
| 9 | Not yet known: whether JAA's site answers our server as it answers a browser | First job in slice 1. If JAA blocks it, ask JAA to allow our server or send the file |
| 10 | JAA's agreement is only known from the owner's word | Keep JAA's message on file. The owner confirmed on 23 Dec that it covers showing prices in Plug |
| 11 | The normal Add route saves the station first and verifies it after, in separate steps, so a failed verify leaves a Pending station (which Rule 5 forbids for JAA) | `jaa_add_station` does it all in one transaction |
| 12 | TotalEnergies Gilmour Drive has no address; JAA has "60 Gilmour Drive" | Staff type it in by hand if they want it; JAA never fills it (Rule 1) |

## 12. Out of scope

- Any change to how Plug looks beyond the JAA pill.
- JAA's ADVANCE card station map; pins from any map other than the one in Add station.
- Changing Prices, Analytics, Data fixes, `merge_place` or Fleet's gas card reader.
- The Places and Maps revamp.

## 13. Build order

1. **Reader and data:** try one read of JAA's page from the server (finding 9); tables, functions, reader, daily job, SQL checks and server tests.
2. **Stations:** JAA list, sheet, Add from JAA, Skip, Undo (screens 1–5, 8).
3. **Prices:** Prices view and station sheet lines (screens 6–7).
4. **Roam Plug:** the `jaa_prices` field and the JAA pill (web and the next Android build).
5. **Prove it:** all done tests, side by side with the drawings, code review.

Each slice works by itself. Slice 2 is useful on day one; slice 3 waits quietly for current prices.

## 14. Build checklist

Approved drawings (23 Dec 2026), 15 of 15 present, no redraw needed:
- Web: `C:/Users/deeki/Downloads/stitch_roam_dominion_jaa_list WEB/stitch_roam_dominion_jaa_list`
- Phone: `C:/Users/deeki/Downloads/stitch_roam_dominion_jaa_list phone/stitch_roam_dominion_jaa_list`

| # | Drawing | Desktop | Phone | Code | Status |
|---|---|---|---|---|---|
| 1 | JAA list, Stations | `jaa_list_stations` | `jaa_list_stations` | `jaa-list/JaaListPage.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 2 | JAA station, looks like yours | `jaa_station_open_looks_like_one_of_yours` | `jaa_station_looks_like_one_of_yours` | `jaa-list/JaaSiteSheet.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 3 | JAA station, answered | `jaa_station_open_already_answered` | `jaa_station_already_answered` | `jaa-list/JaaSiteSheet.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 4 | Add station, step 1 | `add_this_station_step_1_where` | `add_this_station_step_1_where` | `station-database/AddStation.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 5 | Skip | `skip_this_station` | `skip_this_station_bottom_sheet` | `jaa-list/SkipDialog.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 6 | JAA list, Prices | `jaa_list_prices` | `jaa_list_prices` | `jaa-list/JaaPrices.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 7 | Station sheet, Prices | `station_sheet_prices_with_jaa` | `station_prices_with_jaa` | `station-database/StationSheetTabs.tsx` | Built, compared with the drawing, checked on 3 sizes |
| 8 | Filters | – | `jaa_list_filters_bottom_sheet` | `jaa-list/JaaFilters.tsx` | Built, compared with the drawing, checked on 3 sizes |

**Keep:** the layouts, badges, counters as filters, price cards with the price in use large and the other one small, one main button.

**Drop (invented by the drawing tool):** the dimmed backgrounds' menus, names and numbers ("Depot telemetry", "Favorites", "Station Dispatch & Intake", "Active 34", bare $ prices, Settings and Help); serif fonts on web 2–5 and 7; pale-blue input fills; the checker pattern behind web 6; "JAA Registry" and the made-up paragraph behind phone 5; the notification bell unless Dominion already has one.

**Fix in code:** grade stripe and dot colours from the Fuel theme (web 6 and phone 3 have them wrong); phone 6 counters line up; web 6 columns get space between Station, Parish and JAA price; amber, not pink, for notes and Outdated.

**Add:** the states in §5.7, viewer without rights, several possible matches, Added and Skipped answers, "Was: …", dark mode.

## 15. Prices from the signed-in file (23 Dec 2026)

**Source:** JAA's "Fuel Prices" report, downloaded as a CSV by a signed-in person. Columns: region_name, market_company_name, fuel_vendor_name, address, fuel_type_name, fuel_price, fuel_price_date, and two averages we don't use. DSH reviewed the approach; an extension waits until weekly uploading proves to be a burden.

**How it works**
1. Dominion → Fuel → JAA list → **Upload prices** (`fuel.check`: owner, superadmin, support).
2. The server reads the whole file (`explorer/jaa_report.ts`) and the database checks it (`places.jaa_import_report`, save off). The pop-up shows stations, newest price, how many are from this Petrojam week, and which stations are new or no longer in the file.
3. **Save** runs the same checks again and saves all of it or nothing. Who, when and the file name are kept on `places.jaa_batch`.

**Refused, with the reason:** not JAA's file; a broken row, price or date (month comes first); a file cut short; any of the four fuels missing; under 70% of the last file's stations; older than the file we have (by its newest price date, or on the same day by most of its prices).

**Rules added**
- The file has no id, so its id is a fingerprint of its cleaned prices. The same prices are the same file, whatever its name or row order.
- A station that isn't in the newest file has no JAA price, even if an earlier file had one. Its answer is kept, and comes back with it.
- A price dated in the future is kept and marked Check, but never counts as the newest price.
- When the newest JAA price is from before this Petrojam week, the JAA list says "Upload this week's file" and Fuel home shows "JAA prices file due".

**Removed:** `jaa_reader.ts`, `POST /admin/jaa/check`, `POST /jobs/jaa-check`, the `jaa-check` daily job, `places.jaa_run`, and the public page's prices (all 10 Nov or older, never used). Stations and answers stayed.

## 16. Get prices from JAA (browser extension, 23 Dec 2026)

**What JAA's site does (looked at signed in, 23 Dec 2026):** `advancefleetcard.com/reports/myreports.aspx?report=Fuel Prices` runs the report for every region, company and fuel by itself, and the page holds the report's own CSV link. Read that way, the file had the same 823 prices as the owner's download; only the row order differed, which our fingerprint ignores.

**How it works:** the button in the Upload pop-up asks the extension (`apps/jaa-prices-extension`) → it opens JAA in a tab → staff sign in there if asked → it reads the report page and its CSV → hands the text to the pop-up → closes the JAA tab. From there it is §15: the same checks, preview and Save. There is no new server route, database change or key.

**Kept small on purpose:** the only permission is session storage (two tab numbers). It runs on JAA's site and Dominion only, does nothing in a JAA tab Dominion didn't open, and never types, reads the password or cookies, or saves a file. Choosing a file by hand always stays, as the way round when JAA changes its page.

## 17. Saved login, schedule and pull settings (24 Dec 2026)

**Asked for by the owner:** one press signs in to JAA by itself and brings the prices, with a JAA login made just for this, and settings for the pull.

**Decided:** the login is kept on Roam's server; a button and a schedule; a normal file saves itself and an odd one waits; settings for fuels, parishes, brands and alerts.

**How it works**
- The password is in Supabase Vault (`jaa_login_password`); `places.jaa_pull` keeps only its id, the username and the settings. No route, answer or log ever holds it. Only the owner (`fuel.settings`) saves, changes or removes it.
- **The database signs in, not the edge function.** JAA's server (IIS 8.5) only speaks TLS 1.2 with older ciphers; Deno's TLS refuses them. Postgres' `http` extension accepts them, still checking JAA's certificate. The address is fixed in `private.jaa_origin()`.
- `explorer/jaa_pull.ts` runs one pull: `jaa_pull_start` → `jaa_fetch_report` (sign in, report page, its CSV link, CSV) → the same reader as an upload → `jaa_pull_finish`.
- The schedule is one pg_cron job, `jaa-pull`, made from the settings. It exists only while the schedule is on and there is a login JAA hasn't refused.

**Rules**
- The password is tried once per pull. After "refused", nothing is sent again until a login is saved, so the JAA account can't lock.
- One pull at a time; one still running after 5 minutes is closed as failed.
- **Held for a person** when, next to the last file: over 10% of stations are missing or new, over 2% of prices are outside J$100–600 or dated in the future, a fuel's average moved over 10%, or there is no earlier file. The checks in §15 still refuse a bad file outright.
- **Leaving out** a fuel, parish or brand hides it from the list, the prices and Plug at once. The whole file is still saved, so the checks compare like with like and bringing one back needs no new pull. An answer already given is kept.
- A failed pull shows on Fuel home unless switched off; a held file always does.

**Still there:** uploading by hand, and the extension (§16) when no login is saved.

## 18. Match up: my stations beside JAA's (23 Dec 2026)

**Why.** The owner: answering 226 JAA stations one by one "does nothing to help me really". Match up starts from the 62 verified stations instead and puts JAA's station beside each one.

**Look.** The owner's Stitch "Roam Dominion JAA Match up", web (7 screens) and phone (8). Prompts: `docs/stitch/dominion-jaa-match-web-prompt.txt` and `-phone-prompt.txt`.

**Groups** (each of our stations is in exactly one):

| Group | Means |
|---|---|
| Same address | One JAA station at the same number, street and parish, and it fits only this station. Ticked and matched together. A different brand starts unticked. |
| Maybe | JAA stations that could be it (up to 5), compared by brand, number, street and parish. |
| No match | Nothing suggested. Search JAA's unmatched stations. |
| Done | Matched, or "Not on JAA". |

**Rules**
- Nothing is matched without a press. Our stations, pins and prices never change.
- Every pair is checked again on the server. One that can't be saved is reported and never stops the rest.
- "Not this one" is remembered across new files, and can be taken back.
- "Not on JAA" opens again by itself when JAA lists a new station that could be it.
- A match to a station JAA has dropped waits again and says what it was. If JAA lists it again, the match is back.
- The number on the JAA list tab is now how many of **our** stations are left.
- The old list is "JAA's other stations", unchanged. Links without `view=` that name a JAA station or a filter still open it.

**Server.** `20261224032936_jaa_match_up.sql`: tables `places.jaa_not_match` and `places.jaa_not_listed`; `jaa_match_list`, `jaa_match_search`, `jaa_match_save`, `jaa_match_act`; and `jaa_matches` rewritten to tidy the words once a station instead of once a pair (it took 2 seconds on live; same 54 suggestions on live data, checked read-only 23 Dec). Routes: `GET/POST /admin/jaa/match`, `GET /admin/jaa/match/:id/search`, `POST /admin/jaa/match/:id/(no|again|not-listed|undo)`; reading needs `fuel.view`, answering `fuel.check`.

**Checks.** `pnpm check:jaa` (24 Match up scenarios in `e2e/dominion-jaa-match.spec.ts`, plus the older ones), `supabase/tests/dominion_jaa_checks.sql`, `jaa_admin.test.ts`, `matchRules.test.ts`.

**Going live 23 Dec 2026:** the owner tried it and said to put it live. Migration first, then the server and Dominion with the pull request.
