# Dominion Pending catalog — what is on it today (19 Dec 2026)

Page: `?page=pending-motor-vehicles` (`&tab=parts|vehicles|conflicts|settings`, conflicts also takes `&vehicle=<car id>` from the Parts database part page "Review" button). Read end to end before the redesign that matches the Parts database revamp (PR #157). Stitch prompts: `docs/stitch/pending-catalog-dominion-web-prompt.txt` and `-phone-prompt.txt`.

Nothing below is removed in the redesign; items are only restyled, renamed in plain words or moved (behind ⋯ or into a sheet on phone).

## 1. Files

| Piece | File |
|---|---|
| Page + tab switch + counts | `apps/admin/src/components/admin/vehicle-catalog/PendingVehicleCatalogManager.tsx` |
| Header, top buttons, tab bar | `vehicle-catalog/pending-parts/PendingCatalogShell.tsx` |
| Notice banners | `research-engine/ResearchNoticeBanners.tsx` |
| Parts tab | `research-engine/ResearchPartsTab.tsx` |
| Review drawer (parts + specs + browser check + makers disagree + question) | `research-engine/ResearchJobDrawer.tsx` |
| Question card | `research-engine/QuestionCard.tsx` |
| "Added — pick the part" | `vehicle-catalog/pending-parts/AddedPickPartPanel.tsx` |
| Saved page upload overlay (also used by Vehicles → car coverage) | `research-engine/SavedPageOverlay.tsx`, `SavedPageSuggestions.tsx`, `SortedByRoam.tsx`, `SearchPick.tsx` |
| Vehicles tab, vehicle drawer, model review | `research-engine/ResearchVehiclesTab.tsx` |
| Auto-match conflicts tab | `vehicle-catalog/pending-parts/AutoMatchConflictsTab.tsx`, `ConflictReviewDrawer.tsx`, `BatchResolveRulesModal.tsx` |
| Settings and health | `research-engine/ResearchSettingsHealth.tsx` |
| Shared bits (pills, drawer, toast, reason dialog, skeleton, error, paused) | `research-engine/ReKit.tsx` |
| Words and states | `research-engine/researchModel.ts` |
| Old look CSS | `vehicle-catalog/pending-parts/pendingParts.css` (1,650 lines) |

Links into the page: sidebar "Pending catalog" (with a badge), Dominion home, Vehicles home ("Open pending", "N rows waiting for approval"), Change requests inbox, Catalog quality, Parts database part page "Review" (→ conflicts for that car), notice banner "Open research settings" (→ settings).

## 2. Header (every tab)

- Breadcrumb "Vehicles › Pending catalog", title "Pending catalog", line "What Roam is researching, and what needs you."
- Buttons (not on the conflicts tab): **Export CSV** (download), **Re-run waiting jobs (up to 50)** (toast "N waiting jobs sent again", reloads the tab).
- Conflicts tab instead shows: "ENGINE PULSE: T-MINUS {n}M" chip (minutes to the next match run) and **Batch Resolve Rules** (off until a type chip is picked).
- Notice banners (0–n): engine paused / Google search limit / spend cap (amber, → "Open research settings"); site blocks Roam / saved page changed (blue, → "Open trusted sources" = Parts database Trusted sources).
- Tabs with counts: **Parts** (needs review + open browser checks), **Vehicles** (needs review), **Auto-match conflicts** (open, red), **Settings and health** (no count). Tab kept in the URL; back button works.

## 3. Parts tab

- 4 count tiles: Needs review · Browser checks waiting "{open} of {max}" · Researching now (+ the car being researched) · Added this week.
- "Research is paused" card + reason + **Resume** (when paused).
- Result toast after a drawer action, with **Undo** after an add.
- All caught up (nothing needs you, no filter, no search): icon, "You're all caught up", "Roam is filling the most-used cars first…", fill strip "Cars being filled first: n · fully ready · in progress · waiting" + bar, **See what's waiting** (→ Waiting filter).
- 10 filter chips with counts: All, Needs review, Browser check (+ "· n of 25 open"), Researching, Waiting its turn, Added automatically, Added, Couldn't find, Closed, Failed.
- Search "Search car or part…", "/" focuses it.
- Table (desktop): Car & model (+ frame · engine codes) · Part & place · Source catalogue (site chips, else "—") · Status (pill + "how it was proved" line on added rows) · Result number · Action (Choose = makers disagree, Review = needs review, Open browser check, › = anything else). Row click opens the drawer.
- Phone: cards (car, part · place, pill, action).
- Empty filter: "Nothing here." Footer "Showing n of m pending parts", Previous / 1–5 / Next (25 a page).
- Loading: skeleton. Error: "Couldn't load the queue" + Try again.
- Rows also include fleet requests with no research job (hand-answered): pill Looking / Needs review, "Car not on file" when the car is unknown.

## 4. Review drawer (right side panel; one per row)

Header: item name, state pill (Needs you when a question waits), "car · place".

States and their bodies / footers:
1. **Needs review, proven**: "Roam found" card(s): brand, number, Added / Confirmed / Needs checking chip, "Fits: …", catalogue site + "Read on {date}", **See the saved page text** (shows the text box, Hide), "how sure" line, picture tile when added (No picture yet / Making the picture / couldn't be made / Roam Fleet doesn't show this picture; Remake, Hide from Fleet, Show in Fleet). "Checks" list (number on the page, car in the same row, place in the same row). Footer **Looks right — add it**, **Edit and add**, **Research again**, **Couldn't find it**.
2. **Needs review, not proven**: footer note "Roam couldn't prove this on a trusted site. Check it before adding." instead of the add button; other buttons the same.
3. **Edit and add** form: Part number, Catalogue page it is on ("Needs https"), Cancel, Add it.
4. **Spec found** card (value, unit, For: car, site, read date).
5. **Two makers disagree**: one card per maker number (brand, number, read date, See the saved page text, **Use this one**), **Neither is right**, "Nothing is added until you choose. The other number is set aside."
6. **Needs you (question)**: "From your saved page · site · date", Question card (Which part is this? / Where is it on the car? / Which side is it on? with choices, "Roam will remember …", owner only: "Only the owner can answer this."), **Or check it on the website step by step**, counter "Browser checks waiting for you: n of 25 · a check left for 30 days closes as Couldn't find."
7. **Answered**: the answered line + **Done**.
8. **Browser check** wizard ("Step n of m", Back / Next / Confirm, **Not on this page**, counter line, "Faster: upload the page instead" + **Use the saved page**): open the site (**Open {site}** / Open the search), check the car / pick it in the site's list (copy buttons on model and engine code), find the version list / pick the row / type the model code, find the part (open saved page, search by number first, then by word, "Found it?" Yes/No), per place: add part numbers with their dates (month/year from–to, "No dates shown", **Same as {place}**, **Add another number**, remove number, "The end date is before the start date."), paste the page link ("Paste the page's own link…"), spec: value suggestions + type it + type it again ("They don't match."), fits-your-car-built / dates / side Yes-No questions, "Then press Not on this page."
9. **Added automatically**: "Roam added this on its own." + **Undo auto-add**.
10. **Waiting its turn**: **Research next**.
11. **Couldn't find / Failed**: **Research again**; "Roam didn't find a trusted catalogue that lists this." Closed: "Closed: {note}." Added with nothing more: "Added. Nothing more to do."
12. **Fleet request (hand)**: **Added — pick the part** (opens the pick panel), **Can't find it**, **Mark as looking**; "No research for this one. Answer it by hand below." / "Added by hand. Nothing more to do."
13. **Added — pick the part** panel: "Which part did you add?", groups Made for this car / Also fits / Fits by size, Needs checking / Not listed for this car chips, **Use this part**, Cancel, loading / "No part on file for this car and place yet." / Could not load + Try again / Could not save; done toast "Added. The fleets that asked were told the part is on file."
14. Loading skeleton.

## 5. Saved page overlay (from the browser check)

Choose a file ("Save the page with Ctrl+S, as Webpage" / Single File, up to 8 MB, paste the page's link), reading (progress lines: Reading the parts, Finding every part row, Checking each number, Checking the page's own car and dates, Checking numbers, sides and dates), result ("Roam's answers" rows: Already on file / Added / Needs you / Not saved, **Check this part**, pictures line + **See pictures**, "Parts Roam doesn't know yet" cards with **Add part type** / **Not a part we track**, "Sorted by Roam" list with Track it / Don't track / Show more), "You've read this page before", stop cards (different car, not on trusted list, part maker page, budget used up, no build dates, too many pages today, too big, not a saved web page, no part rows), error + Try again.

## 6. Vehicles tab

- Filter chips: All, Needs review, Researching, Waiting its turn, Added, Couldn't find. Search "Search car or version". Market select (All + markets found).
- Table: Vehicle (letter circle + title "Toyota Roomy 2020 on · 2WD") · Kind (Every version / Identity filled / New version) · Status · Next action (Review or ›). Empty "Nothing here." Loading, error.
- Vehicle drawer: title, Market line, duplicate check card ("Duplicate check passed" / "Matches a car on file" / "Already on file"), "Vehicle identity" facts (Frame code, Frame range, Years, Engine, Drivetrain, Gearbox, Grade; Not on file / Confirmed / Needs checking), source row + saved page text, **Approve — add this car**, **Reject proposal…** (reason dialog), "Roam hasn't found this car's versions yet."
- Model review page ("{model} — every version"): Back, **Approve all new (n)**, summary Unchanged / Update / New, rows (years, engine, "Matches the car on file" or what it adds, Added / Already on file, **Approve**, **Reject**), "Nothing is overwritten until confirmed."
- Reject reason dialog: text box, Keep it / Reject.

## 7. Auto-match conflicts tab

- Type chips with counts: Same number, two parts · Wrong part type · Position or side differs · Wear sensor differs · Group merge suggested · Whole-system link (first type with open rows picked on load).
- Status: Open / Kept / Removed / No longer applies with counts. Search "Search conflicts by car, number or group…". `&vehicle=` filter from the part page.
- Table: Type · Car · Part / group · Matched number · Detail · Found · Status. Footer: last resolved line ("Resolved by … on … · note") + "View audit trail" (link to Activity log).
- Under the table: "Conflict heatmap / Chassis" ring card and "Geometry verification" card.
- Right: review panel (manual-wins banner, code chip + type, subtitle, close; "Car & parts involved" with eye links to the car and the group; "Numbers involved" with source link; What Keep does / What Remove does / Same part — merge (owner only); Note (required); **Remove**, **Same part — merge**, **Keep**; on kept same-number rows **Undo merge**; resolved line; Close).
- Batch Resolve Rules dialog: Keep all / Remove all, note (required), preview error, Cancel, Apply to n conflicts.
- Loading "Loading conflicts…". No empty or error state.

## 8. Settings and health

- Chip "Queue · n items pending".
- Engine card: Paused / On pill, **Research engine on** switch (off asks first: "Turn the research engine off?" dialog), Pause for now / Paused + reason, Pause / Resume.
- Auto-add card: Practice / On pill, **Practice mode** switch, "Good answers in a row n of 20" bar, rule line.
- Cost and progress: cost per job, Spent today of cap + bar, jobs a day at this cap, Change cap (input, Save, too-high warning), fill goal (date, Save / Cancel, On track / Behind), expected finish, "Cars without a frame code (identity first)".
- Recent problems: notices (with Resume), failed or retrying incidents (**Retry**), "No problems in the last day."
- Trusted sources card: n sites, car maker · part maker · reference counts, **Manage trusted sites** (→ Parts database Trusted sources).
- Loading, "Couldn't load settings" + Try again.

## 9. Faults to fix in the redesign (one fix each)

| # | Fault | Fix |
|---|---|---|
| PC-1 | "Browser checks waiting 32 of 25": the 25 is only the cap on opening new checks; checks opened by answers and saved pages go over it. | Tile shows the real open count ("32 open") with a soft line "Roam opens new ones only below 25". Same wording on the filter chip and the drawer counter. |
| PC-2 | Drive shows the raw catalogue value "FF". | Use the Parts database drive name (`find/findShared.ts`: FF/FWD → 2WD, FR/RWD → 2WD (rear), 4WD/AWD → 4WD) in every car label on this page (`carLabel`, `plainVersion`, vehicle facts). |
| PC-3 | Part names that are jobs ("Tire Change"): rows use the raw maintenance component name. | Show the plain part name the Parts database uses (parts browse `plainName`) for jobs and requests; a component with no part name shows its area + "part not named yet", never the job. |
| PC-4 | Source catalogue column is "—" on almost every row (only jobs that read a page have sites). | Drop the column; under the status show "Read on Amayama" only when a page was read. |
| PC-5 | Old plain look (blue/grey, `pendingParts.css`, two different looks between tabs). | Rebuild with the Parts database kit (`parts-database/kit/pdbKit.tsx` + `pdb.css`, Dominion Aurora); delete the old CSS when nothing uses it. |
| PC-6 | Conflicts tab shows made-up content: "M900 Platform (n%)" ring with a fake "/ 5" total, "Shared Daihatsu/Toyota caliper" text, geometry fallback "Akebono AN-761WK Spec" with fake sizes. | Remove the heatmap card; show the drawing card only when the conflict has a real drawing. |
| PC-7 | "ENGINE PULSE: T-MINUS 42M" and "Batch Resolve Rules" jargon. | "Next match run in 42 min" chip and "Decide all open" button. |
| PC-8 | Conflicts tab has no empty and no error state (blank table). | "Nothing to decide" empty card and the shared Couldn't load card. |
| PC-9 | Research engine switched off: Parts and Vehicles tabs show no sign of it. | Amber banner "Research engine is off" + "Open settings" when `summary.enabled` is false. |
| PC-10 | Conflicts table on phone is a squeezed 7-column table; review panel sits under it. | Phone: cards + review bottom sheet. |
| PC-11 | "View audit trail" is a text link; "Inspect" eye links are icon links. | Visible buttons. |

Outside focus / follow-ups: the sidebar badge counts old pending vehicle requests (`listPendingVehicleCatalogRequests`), not what the tabs count; check it matches after the redesign.

## 10. Where every line went (31 Dec 2026, one job per car)

The page is now one list of cars (`docs/plans/dominion-pending-catalog.md`). Every line above, ticked:

| Section | Kept, moved or gone |
|---|---|
| 1. Files | `PendingCatalogShell.tsx` gone. The rest kept; the page itself is `car-jobs/`. |
| 1. Links into the page | Kept: sidebar and badge, Dominion home, Vehicles home, Change requests, notice banners. The part page's "Review" and Data quality open Matches to check in Data quality. |
| 2. Breadcrumb and line under the title | Gone: the title and an (i). |
| 2. Export, Re-run waiting jobs | Moved behind ⋯: "Download list", "Send waiting research again". |
| 2. Notice banners, engine off | Kept, one line at the top of the list. |
| 2. Tabs with counts | Gone. Parts and Vehicles → ⋯ "All research" and each car's Questions. Matches → Data quality. Settings → ⋯ "Research settings". |
| 3. Parts tab: list, search, "/", cards, states, 25 a page, hand-answered Fleet requests, Resume, Undo, See what's waiting | Kept in "All research"; a car's own Questions show only that car's rows. |
| 3. Fill strip and number tiles | Kept in "All research" only; not on the list of cars. |
| 4. Review drawer, all 14 states | Kept. Look-only staff now get no buttons. "Added automatically" now says what is true: "From your saved page" or "Already on file". |
| 5. Saved page overlay | Kept, from the browser check and from the car's Pages step (Add main page). |
| 6. Vehicles tab: list, drawer, model review, reject reason | Kept: "All research → Cars", the car's own frame-code answer, and "Every version" from the car's ⋯. |
| 6. Cars people have that we can't match | Moved onto the list as cards ("Can't be used yet"), Roam Fleet and Roam Plug. |
| 7. Matches to check, all of it | Moved whole to Data quality → Matches to check, with the `vehicle` filter. |
| 8. Settings and health, all of it | Kept behind ⋯. Look-only staff can read and not change. |
| 9. PC-1 to PC-11 | Done in earlier rounds; PC-9's banner is now the list's top line. |
| Roam Plug's waiting-car screen ("Which car is this?") | Kept whole: photo, what was read, what fits, save with its source, Undo, Send back, already answered. |

Old addresses still open the right place: `&tab=parts|vehicles|settings|conflicts`, `&car=`, `&vehicle=`.
