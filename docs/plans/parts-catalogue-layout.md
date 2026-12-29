# Dominion parts: organised like the maker's own catalogue

**Size:** Normal (factory playbook). Reuses Dominion's current look (`dominion-aurora`) and the parts kit, so no theme step.
**Copy:** `C:/Roam/goride-parts-catalogue-layout`, branch `parts-catalogue-layout`.

## Where we stopped
- **29 Dec 2026:** the owner said "go" to the plan steps. Plan written, review round 1 done (20 findings, all closed, §15), Stitch prompts written. No app code changed, nothing on live changed.
- **29 Dec 2026, later:** the owner drew all 20 screens; checked against the plan, checklist in §14. Building in order: database, server, screens, tests.
- **29 Dec 2026, evening:** BUILT and tested on the test copy, code review done and its fixes in. Everything is on the branch only: nothing pushed, nothing on live changed.
- **29 Dec 2026, night:** the owner said "put it live" and approved the database change. Database first, then server and screens as two pull requests (#269 is the server). Found while checking live: the parts function left out by-size parts (oil, battery, wipers); fixed, with a SQL check for it.
- **29 Dec 2026, LIVE** (#269, #270). The owner added both main pages and the first section page (4705) on the live Roomy: all 19 rows read right, so the AI read is proven.
- **After that, two label fixes:** a car maker's number whose every listing on the car passed the page checks (`part_listing.trust` confirmed with a `trust_route`) shows Confirmed on the section and part pages. The part itself is not approved (`catalog_decision` still decides All parts, Fleet kits, Roam Plug swaps and Partners). The "another version uses" note is not shown for the car's own grade. A number listed on several rows shows its whole stretch of dates (rows that touch are joined; a real gap shows both). The car bar and (i) box show the exact version from its main pages (M900A-AGBGE); a section names the version its page is for, and says "Page is for AGBVE. This car is AGBGE." until a page for the car's own version is added.
- **How to use the two sites:** Amayama for section pages (numbers and the big drawing), YoshiParts for the drawings on the cards.

## 1. Goal
**Open a car in Dominion and find or add any part by its catalogue section and drawing, the way Amayama and YoshiParts are laid out.**

- **Who:** the owner (all actions) and Dominion staff (look only).
- **Removes:** areas Roam made up, which put parts in odd places, and no way to see what is missing.
- **Measure:** for the Toyota Roomy 2016–2020, all 129 sections show with a drawing. From the car page, the front shock absorbers are 1 tap away (section 4803), and a saved section page puts its parts in that section with no sorting.

The owner has permission from Amayama and YoshiParts to use their drawings (told to us 29 Dec 2026).

## 2. Today
Read 29 Dec 2026: code on `origin/main`, live database (read only), and the two pages the owner saved.

- **Car page:** `apps/admin/src/components/admin/parts-database/find/CarPage.tsx`. Four chapters (`carChapters.ts`), each holding areas (`maintenance_service_categories` systems). The area comes from the part's type; the chapter is guessed from words in the area's name.
- **Page import:** `SavedPageOverlay.tsx` → `POST admin/catalog-research/saved-pages` (`research_saved_page_routes.ts`). Reads one section page with AI and saves its parts. It is opened from the research screens, not from the car page.
- **Drawings:** up to 3 per saved page in the private bucket (`research_saved_page_diagram`), kept for good, shown on the part page only (`PartDrawingCard.tsx`, `part_drawing_routes.ts`, staff only).
- **Live Roomy (`3cd9cbf3…`, M900A, 1KR-FE, 2016–2020): 154 part numbers** (brand + number, each counted once). The page shows 143 of them; 11 are hidden (F-08). 133 carry an Amayama link that names their section, across 13 sections, which rule 5.3 raises to 143 placed and 11 not placed: 1603, 1703, 4102, 4303, 4601, 4702, 4705, 4706, 4708, 4803, 8401, 8414, 8714.

### What the two saved pages hold
| | Amayama main page | YoshiParts main page |
|---|---|---|
| Sections | 135 with a 4-digit number, plus "Maintenance parts" | 129, no numbers |
| Chapter of each section | Yes, in the link (`/engine/1104`) | No, only four filter buttons |
| Drawing on the card | Small icon, 157 × 114 | Full drawing, about 1592 × 1099, 129 in the file |
| Fits this exact frame | No: also lists 4WD sections | Yes |

- 127 names match exactly. "Rear Monitor Display & Camera" is 8606 "Camera & rear monitor display".
- "Caution Plate & Name Plate (Engine)" is on YoshiParts only, so it has no number.
- 7 are on Amayama only: 3608, 3609, 3610, 3701, 4101 (4WD parts), 8603, 8724.
- Result for the Roomy: **129 sections** (Engine & fuel 26, Power train & chassis 21, Body & cabin 45, Electrical 37) and 7 "not listed for this version".
- 35 YoshiParts sections have more than one drawing (219 in all). The main page carries only the first of each; the rest are on the section pages.

## 3. Users and permissions
| Who | Can |
|---|---|
| Platform owner | everything below |
| Dominion staff (support, analyst) | look, search, open drawings. No add, place or remove buttons (left out, not greyed) |
| Anyone else | nothing: the page and every route refuse |

Server guards: `assertCatalogStaffReadResponse` to read, `assertCatalogGovernResponse` (owner) on every new write route. The existing section-page upload keeps its own guard, which also lets support staff in; this job does not change that.

Drawings stay in the private bucket and are **never** in a Roam Fleet or Roam Plug answer.

## 4. Screens
Address: `?page=parts-catalog&fp=car&car=…` as today. New values for `area`: `sec:<section id>` and `unplaced`. `ch:<chapter>` and `problems` keep working. An old area link on a car with sections opens "All sections".

### S1 Car page: all sections
Replaces the area cards when the car has sections.
- **Car hero:** as today, made slimmer so the first row of sections shows on the first view. "Change version" stays.
- **Main button (owner):** "Add a catalogue page" → S5. **⋯ menu:** "Add a part by hand" (today's main button, same flow), "Open in All parts", "Check matches again".
- **Left panel "Chapters":** All sections 129 · Engine & fuel 26 · Power train & chassis 21 · Body & cabin 45 · Electrical 37 · line · Not placed yet 11 (only when above 0) · By problem.
- **Search:** "Search a section or part". Matches section names and numbers, part names, nicknames and part numbers. A part hit shows its section with the part's name on the card.
- **Pills:** All 129 · With parts 13 · No parts yet 116.
- **Section cards**, 4 in a row, in catalogue order under each chapter heading: drawing, name, small number, then "14 parts" or "No parts yet", and "2 to check" when there are any. The whole card is one button → S2 or S3.
- **"Not listed for this version · 7":** a closed fold at the very bottom. Its cards open the same way.
- **One chapter:** the same screen with that chapter picked. Not drawn separately.
- **"By problem":** unchanged inside; each result group is headed by its section.

### S2 Section page
- Opening a section adds a browser step, so Back returns to the list; chapter and pill changes do not. The part page keeps `area=sec:…`, so its path button returns to this section.
- Path buttons: All sections › Power train & chassis › Front spring & shock absorber. Previous / Next section arrows.
- **Drawing panel:** the big drawing, "1 of 2" with arrows when there are more, "Make bigger" → S4, and where it came from ("From amayama.com").
- **Heading:** "14 part numbers". **Parts list:** one row per part: its code tile or tiles (48510U; left and right can have a code each), name, place, then its numbers with their dates and a Confirmed / Needs checking chip. The grade shows on a number when the car has more than one grade and they differ. Order: the order on the maker's page; other brands sit under the same part.
  - Tap a number → today's part sheet. Tap the part name → today's part page. Copy button on each number.
  - Filter pills only when they apply: Front, Rear, Needs checking.
- **"Also on the page, not kept · 7"** (closed fold): the bolts, nuts, covers and brackets from the last page read, code + name + number, read only. Button "Sort these" → that page's result (owner).
- **Main button (owner):** "Add this section's page" → S5. Once the section has parts it reads "Update this section's page". **⋯:** "Add a part by hand", "Open the catalogue page" (new tab).

### S3 Section page with no parts
Same drawing panel. "No parts yet", and the main button "Add this section's page". A secondary button "Open the catalogue page" goes to that section on the site, ready to save.

### S4 Drawing, full screen
Zoom in / out, fit, drag, previous / next drawing, close. Phone: pinch and drag, turns sideways. Esc closes. No download button.

### S5 Add a catalogue page
Dialog on desktop, bottom sheet on phone.
- Drop box / "Choose a file". Takes `.mhtml` and `.html`.
- (i) tip: how to save a page (Ctrl+S, "Webpage, Single File").
- Roam works out what the file is:
  - **Main page** (20 or more section links and no part-number rows) → S6 → S7. No AI, no cost.
  - **Section page** → the existing reading screen and result, unchanged, with one new line on top: "Added to 4803 Front spring & shock absorber".
- Stop cards reuse today's set. New one: "This site's main page can't be read yet" for a site with no reader.

### S6 Reading a main page
Real steps with counts: Sections found 129 → Checked it's this car → Saving drawings 64 of 129. "Keep working" closes it, and saving carries on while Dominion stays open. If the browser closes, S1 shows "65 drawings still to save" with "Finish", which asks for the same file again and sends only what is missing.

### S7 Main page result
- "The Roomy's catalogue is set up": 129 sections · 129 drawings · 143 parts placed · 11 not placed yet · 7 not listed for this version.
- Buttons: "See the sections" (main) and "Place 11 parts".
- A second site's page says what it added: "Added 129 drawings. 127 sections matched by name." Names that did not match are already saved as sections of their own, in the chapter of the section before them, and listed here with "Same as…" or "Keep as its own". Unanswered ones wait on S1 as a small "1 name to match" button.

### S8 Not placed yet
List of part numbers with no section: name, number, brand, place. "Put in a section" on each → S9. Select mode for several at once. Owner only.

### S9 Put in a section
Picker: search, chapters, section rows with a small drawing. Suggested sections first. "Put here" saves. Also opened from the part sheet's ⋯ as "Change section".

### S10 Car with no sections yet
Today's area cards stay underneath, so nothing goes missing. Above them one card: "Set this car up like the maker's catalogue", main button "Add a catalogue page". For a sister version of a car that is set up: "Copy from Toyota Roomy 2016–2020" is **not** offered, because versions differ.

### States (shared set, not redrawn)
| State | S1 | S2 |
|---|---|---|
| Loading | card skeletons | drawing skeleton + rows |
| Couldn't load | "Couldn't load the sections" + Try again | same |
| No match | "Nothing matches 'xyz'" + Clear search | pills: Clear filters |
| Drawing missing or failed | section icon box, card still works | "Drawing couldn't load" + Try again |
| Not allowed | today's screen | today's screen |

"Every version" (`car=any`) keeps today's area cards.

## 5. Rules
1. **The maker's numbering is the order.** Chapter, then section number. A section with no number sits right after the section it follows on its own page.
2. **Sections belong to a maker.** Toyota's list is shared by its cars; each car keeps which sections it has. A Honda gets Honda's.
3. **The catalogue's own names are used**, tidied to sentence case. Nothing is renamed by AI.
4. **Listed for this version:** when a page made for the exact frame is on file, sections missing from it go under "Not listed for this version". Without one, every section shows. A section that holds parts for this car is always in the main list.
5. **Every part the car page shows today gets a place**, including parts from sister cars, parts found by Roam and by-size parts (oil, battery, wipers). First rule that applies:
   1. The owner put it there. This replaces every other place for that part, and no later page read undoes it.
   2. The section page it was read from.
   3. Same part type **and** same place (front / rear) as parts in exactly one section of this car. So other-brand front pads join 4705, and rear shocks do not land in the front section. These are worked out fresh each time, never left over.
   4. Not placed yet.
6. A part can sit in more than one section when the maker lists it in more than one. **"Part" always means a part number of one brand**, and every total counts each once.
7. **A main page proves nothing about fit.** It never adds a part and never changes Confirmed / Needs checking.
8. **YoshiParts gives sections and drawings only.** Parts still come from the trusted list, so its section pages are still refused for parts.
9. **Right car check for a main page:** the page must show the car's frame code (M900A), its engine (1KRFE) and build dates that hold the car's whole build, the same test section pages use (`versionDatesFit`). The grade may differ.
10. **Grades:** one Dominion car covers several maker grades. The Roomy has M900A-AGBVE on file and both new pages are M900A-AGBGE. Accepted grades = the one remembered today plus every attached main page's grade. Each upload keeps its own grade, and its evidence names that grade. If two grades give different numbers for the same place and dates, the second is not saved as a part; the section page shows "AGBGE uses 12345" beside the first, with "Check this part" for the owner.
11. **Same page twice** adds nothing the second time. A newer copy updates names and drawings and never removes a section that holds parts.
12. **Drawings:** the car card shows the full drawing, never the small icon, when both exist. The section page shows the section page's own drawings when it has been read, else the main page's.

## 6. Data
New tables, all server-only (deny-all row security, service role grants only, as `research_saved_page_diagram`):

| Table | Holds | Key rules |
|---|---|---|
| `catalogue_section` | maker, number (may be empty), name, name key, chapter, order | unique (maker, number); unique (maker, name key) when there is no number; chapter is one of 4 |
| `catalogue_section_alias` | another site's name for a section | unique (maker, name key) |
| `car_catalogue_page` | car, site, grade, page link, page fingerprint, exact-frame yes/no, drawings expected and saved, who, when | unique (car, site, grade) |
| `car_catalogue_section` | car, section, catalogue page, link to the section on the site, its drawing, order | unique (car, section, page) |
| `catalogue_drawing` | storage key, fingerprint, type, width, height, site | unique (fingerprint): the same drawing is stored once |
| `car_part_place` | only the owner's own choices: car, brand + number, place, side → section | unique (car, brand, number, place, side) |
| `research_saved_page` (new column) | the grade of each page read | |
| `research_saved_page_diagram` (new column) | the drawing's fingerprint, so the same one is kept once | |

As built, simpler than first planned:
- **Places from a page are not stored.** The read works them out each time from the part's own link and the saved page results, so nothing goes stale, no backfill was needed, and no other save route has to know about sections. Only the owner's own choice is kept.
- **Keyed by brand + number + place + side**, so joining parts or undoing an import never loses a choice.
- A main page's drawing sits on `car_catalogue_section`; a section page's own drawings stay in `research_saved_page_diagram`.
- A link to another maker's catalogue (a part shared from a sister car) never places a part by its section number.
- **No change** to `maintenance_service_categories`, `part_category` or `part_listing`. Roam Fleet's Find parts keeps its areas.
- **Grades:** see rule 10. `research_car_site_version` stays as it is.
- The migration adds the one known name match: YoshiParts "Rear monitor display & camera" = 8606.
- **Checks:** `supabase/tests/parts_catalogue_sections_checks.sql` in the CI replay loop.
- Rough size: 129 drawings × 35 KB ≈ 4.5 MB a car.

## 7. Server
All in `platform-catalog`, new file `_fleet-server/catalogue_section_routes.ts`.

| Call | Does | Checks |
|---|---|---|
| `POST admin/catalogue/main-pages` | Takes the page's facts (site, link, title text, sections with names, links and drawing names). Saves the page, sections and links, places parts, answers which drawings to send | owner; site has a reader; link is https on that site; rule 9; at most 400 sections; names at most 120 characters |
| `POST admin/catalogue/main-pages/:id/drawings` | Up to 20 drawings a call. Stores each once, links it, counts it. One that can never be used is said once and no longer waited for | owner; page exists; PNG, JPEG, WebP or GIF by its first bytes; at most 1 MB each; name is one the page asked for |
| `POST admin/catalogue/main-pages/:id/names` | Saves "Same as…" / "Keep as its own" | owner; same maker |
| `GET admin/catalogue/cars/:carId` | Built from the same `parts_for_vehicle` answer as today, plus this car's listings for later build years (F-08). Sections, counts, first drawing link, not placed, pages on file | staff read |
| `GET admin/catalogue/cars/:carId/sections/:id` | Drawings, parts with codes, lines not kept | staff read |
| `POST admin/catalogue/placements` | Puts 1–100 parts in a section | owner; the parts are on this car's page |

- **The browser unpacks the main page**, not the server: 129 drawings in one server call risks the time limit, and this gives a real progress count and a way to carry on. The server treats what it gets as unproven: it only ever makes section names and pictures (rule 7).
- **Drawing links** are short-lived signed links to the private bucket (`presignDownload`, 1 hour), so 129 cards don't need 129 calls through the server. The page keeps the links for their hour, and drawings are stored with `private, max-age=86400, immutable`.
- **Existing upload route** (`saved-pages` and the later "add part type" save): accept any grade in rule 10 and write the page's own grade; keep up to 20 drawings, only those wired to a map or at least 300 × 300; store section and codes for every row that ends **saved or already on file**; answer which section it was; and stop a main page **before** the AI reads, with a button to the new flow.
- **Test copy:** the local file server (`scripts/testcopy-files.mjs`) also serves `/roam-private/`, with the same local-only switch Partners has. Live storage keys are never used there.
- **Text from saved pages** is always shown as plain text, never as page code.

## 8. Edge cases
- **YoshiParts first, no Toyota list yet:** no numbers or chapters to match. The answer is "Add the Amayama page first", and nothing is saved.
- **Two tabs saving the same page:** the unique rules make the second a no-op.
- **Main page saved while filtered to one chapter:** fewer sections than on file. Adds what is new, removes nothing, and says "This page only shows 26 sections".
- **`.html` saved without its pictures:** sections are saved, drawings 0, and the result says "Save it as Webpage, Single File to get the drawings".
- **Lost signal while sending drawings:** each batch is tried 3 times, then "Finish" stays on S1.
- **A part removed from the car:** leaves its section by itself.
- **A listing with no part number:** 4 exist on the live Roomy (F-04). They are not counted or shown.
- **Big section:** 8401 has 49 numbers. The list shows them all; pills and search narrow it.
- **A maker with no reader or no sections:** S10.

## 9. Findings
| # | Found | Fix |
|---|---|---|
| F-01 | Steering pad switches sit under Brakes, the power steering computer under Suspension, a relay under Exhaust, a seat-belt sensor under Belts & hoses | Sections come from the maker's page (rule 5). The part types' own areas are left alone here: Fleet uses them |
| F-02 | The owner's grade (AGBGE) would be refused as "a different car", because AGBVE is on file | Rule 10 |
| F-03 | Only 3 drawings are kept per page; sections go up to 12 | Keep up to 20 |
| F-04 | 4 Roomy listings have no part number behind them | Left out of counts and lists; reported to the owner with their links at build time, not deleted |
| F-08 | The car page checks parts against the car's first year only, so 11 Roomy numbers for later builds never show, front shocks 48510-B9115 and 48520-B9115 among them | The section answer adds the car's own listings whose dates overlap its build, with their dates shown. `parts_for_vehicle` is not changed: Fleet uses it with a real year |
| F-05 | The page import can't be reached from the car page | S5 on S1, S2 and S3 |
| F-06 | The same page has been read up to 5 times, each keeping its own copy of the drawing | `catalogue_drawing` stores one copy per fingerprint |
| F-07 | The Platforms page (`PlatformsPage.tsx`) has a crushed layout and made-up figures ("Active console", "Schema v2.4", "Sync latency") | Its own job after this one |

## 10. Removed, merged and why
| What | Why |
|---|---|
| Area cards, "Open chapter" page and area page, on cars with sections | One way to organise a car. Still there for cars without sections |
| "Add a part to this car" as the main button | Moved into ⋯ as "Add a part by hand"; pages are the main way in |
| Chapter-preview strip of four parts | The section page does it |

**Improved:** a map of what is missing, real drawings on every card, codes that match the drawing, no guessing where a part goes.

## 11. Done tests
1. Adding the owner's Amayama page to the Roomy makes 135 sections in 4 chapters: 25, 26, 45, 39. No AI is called and the cost is J$0.
2. Then adding the YoshiParts page, before answering the one name left, gives 129 main sections (26, 21, 45, 37), 7 under "Not listed for this version", and 129 full drawings.
3. Adding YoshiParts first, with no Toyota list, saves nothing and says to add Amayama first.
4. Adding either page a second time changes no counts and stores no new drawing.
5. A Honda page, or a page for frame M910A, is refused for this car.
6. A main page never changes the number of parts or any Confirmed / Needs checking status.
7. After setup, the steering pad switches are in 8401, 4705 holds 10 numbers, 4706 holds 19, 4803 holds 14 (both shock dates), and the rear shocks are "Not placed yet".
8. 13 sections show parts, 116 show "No parts yet", and placed (143) + not placed (11) = the car's 154, each number counted once.
9. A saved AGBGE section page is accepted, an AGBVE one still is, and each one's evidence names its own grade; its parts land in its section with their codes; every drawing on it shows.
10. A YoshiParts section page is still refused for parts.
11. Placing 3 parts at once moves them, and they stay after a reload and after "Check matches again".
12. Closing the browser half way through the drawings, then "Finish", sends only the missing ones.
13. Staff see everything and no add or place button; the server refuses a support login on every new write route. A signed-out call is refused.
14. Search finds "4803", "shock", "48510-B9285" and a nickname, each showing the right section.
15. Roam Fleet's Find parts answers are the same as before, and hold no drawing or section.
16. A car without sections works as it does today, with the setup card on top.
17. Phone 393 × 852, tablet 820 × 1180, desktop 1440 × 900, light and dark: no sideways scroll, targets at least 48 / 44 px, first section row visible on opening the car.
18. The car page with 129 drawings shows its first cards within 2 seconds on the test copy, and only loads drawings near the screen.

**How proven:** SQL checks, Deno route tests, parser tests on small trimmed copies of the two page layouts (never the owner's own files, which hold their email), and a Playwright scenario file run on a test copy slot.

## 12. Out of scope
- Tapping a code on the drawing to jump to its part (needs the code positions; later).
- Fetching pages from the sites automatically.
- Roam Fleet and Roam Plug screens.
- Sections for "Every version".
- Reading main pages from other sites. Amayama already covers other makers with the same layout.
- The Platforms page (F-07).

## 13. Design
Prompts: `docs/stitch/parts-catalogue-sections-dominion-web-prompt.txt` (10 screens) and `…-phone-prompt.txt` (10 screens). This replaces the 19 Dec rule "no factory group names or codes" on the car page: the owner asked for the catalogue's own layout on 29 Dec.

**Icons:** chapters and part types keep today's. New: Not placed yet = `move_to_inbox`, catalogue page = `upload_file`, drawing = `draw`, not listed = `block`.

**Motion:** a card lifts on hover, the drawing slides on next / previous, the progress count fills. Nothing loops. Off with "reduce motion".

## 14. Build checklist
**Approved export (29 Dec 2026):** the owner's Downloads folders `stitch_roam_dominion_parts_catalogue - WEB` (10) and `stitch_roam_dominion_parts_catalogue (1)` (10). 20 of 20 drawings, no redraw needed.

| # | Drawing (web + phone) | Code | Status |
|---|---|---|---|
| 1 | car_page_all_sections | find/CarPage.tsx, find/CarSections.tsx | Checked |
| 2 | section_page_front_spring_shock_absorber | find/SectionPage.tsx | Checked |
| 3 | section_page_cylinder_head | find/SectionPage.tsx | Checked |
| 4 | drawing_full_screen | find/DrawingViewer.tsx | Checked |
| 5 | add_a_catalogue_page | find/AddCataloguePage.tsx | Checked |
| 6 | reading_the_main_page | find/AddCataloguePage.tsx | Checked |
| 7 | main_page_added | find/AddCataloguePage.tsx | Checked |
| 8 | not_placed_yet (phone: choosing several) | find/NotPlaced.tsx | Checked |
| 9 | put_in_a_section | find/SectionPicker.tsx | Checked |
| 10 | car_with_no_sections_yet | find/CarPage.tsx | Checked |

**Keep:** the layouts, card shape, code tiles, dialogs, sheets and bottom bars as drawn.

**Drop (made up by the tool):** the "Catalogue sync / v4.2 / Synced 2 mins ago / Live" box; the "Sections", "Fitment notes", "Diagrams" and "Manage sections" tabs; the short sidebar; changed search words; the hard-hat person and robot-arm icons; serif letters on some web drawings (a font that did not load).

**Slips and their fix:**
| Slip | Fix |
|---|---|
| Web 2: numbers and dates break over two lines; "From amayama.com" runs under "1 of 2" | Number never wraps, dates go under it; source and counter on one row, apart |
| Web 2: long parts list, drawing left behind | Drawing stays in view while the list scrolls |
| Web 8: chips in the wrong colours, chapter icons missing | Mint / amber chips and the same Chapters panel as screen 1 |
| Web 10: drawing boxes cover the title and leave the card | Fan sits in its own column, inside the card |
| Phone 2: one copy button for two numbers | One copy button per number |
| Phone 8: a number cut short | The number wraps, never cut |
| Web 6 and 7: see-through dialog | Solid dialog |

**Add:** "Finish" for drawings left to save, "1 name to match", "Not listed for this version" and "Not placed yet" on phone, Needs checking filter, grade notes, the shared states.

## 15. Review round 1 (29 Dec 2026)
Independent reviewer, 20 findings, all closed in the text above.
| Finding | Closed in |
|---|---|
| Sister-car, found-by-Roam and by-size parts would vanish | Rule 5, §6 key, §7 |
| Old grade refused, wrong grade in evidence, grades mixed | Rule 10, §6, §7, test 9 |
| Support staff could write | §3, §7, test 13 |
| Many save routes; places lost on join or undo; places piling up | §6 |
| Parts already on file not placed on a second read | §7 |
| No private storage on the test copy | §7 |
| Logos kept as drawings; old drawings not linked | §6, §7 |
| Unmatched names; what "part" means | S7, rule 6, tests 2 and 8 |
| Back button; "Every version"; main page sent to AI | S2, §4, §7 |
| Looser car check; drawings downloaded again each visit | Rule 9, §7 |
| Prompts missing | §13 |

## 16. Checks (29 Dec 2026, test copy only)
| Check | Result |
|---|---|
| New screen scenarios (`e2e/dominion-parts-sections.spec.ts`), phone, tablet and desktop | 22 of 22 at each size |
| Older parts scenarios, phone and desktop | 38 of 38 at each size |
| Shop requests and swaps | 20 of 20 |
| Unit, server and database checks | all pass |
| The owner's two real pages on the fake Roomy | Amayama 135 sections and 135 drawings, YoshiParts 129 and 129 |
| The part count on the live Roomy (read only) | 154, the same as today |

**Can't be run on the test copy:** a real AI read of a section page.
