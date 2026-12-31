# Pending catalog: one job per car (Dominion → Vehicles → Pending catalog)

START HERE. Job size: **Full** (changes how Fleet cars get unblocked, and a live page). Copy: `C:/Roam/goride-pending-catalog`, branch `pending-catalog`.
Beside it: `dominion-pending-catalog-inventory.md` (all that is on the page today) and `dominion-pending-catalog-second-opinion.md` (DSH). This plan wins where they differ.

## Where we stopped
31 Dec 2026: **every step of section 12 is built and tested on the test copy, in the branch `pending-catalog`. Nothing is live.** The change was reviewed and its findings fixed.

- **Going live, in this order:** the database change (`20261231155840_car_jobs.sql` and step 1's migration), the server, the screens.
- **Check:** `$env:TESTCOPY_SLOT = "b"; pnpm check:pending` (27 scenarios, phone, tablet and desktop) and `supabase/tests/car_jobs_checks.sql`.
- **Every old button:** `dominion-pending-catalog-inventory.md` section 10.
- **The wide sweep:** live has no sweep jobs waiting and no timer for it (read 31 Dec), so there is nothing to switch off.
- **Can't be tested on the test copy:** a failed Fleet request reaching Sentry.

## 1. Goal
**When someone adds a car, the owner sees one card for it, and the card walks them through giving that car its manual, its schedule and its parts.**
- For: the Dominion owner. Staff can look.
- It removes: a car can be matched today and then have no schedule and no parts, with nothing on any work list saying so.
- It worked when: every car people have is either ready or on this page with one clear next step, and a new car reaches this page within a minute of being added.

## 2. Today
Page: `vehicle-catalog/PendingVehicleCatalogManager.tsx`, four tabs (Parts, Vehicles, Matches to check, Settings). It lists parts, not cars.

Live, read-only, 31 Dec 2026:

| What | Number |
|---|---|
| Rows on the Parts tab | 176, of which 15 browser checks and 3 specs are open, all Toyota Roomy |
| Cars waiting for a match, from Roam Plug | 2 |
| Open matches to check | 0 |
| Cars in the catalogue | 3,136: 618 verified by manual, 14 other years, 2,504 none |
| Verified cars that get even one schedule rule from their maker | **12** |
| Maintenance schedules uploaded | 1, against 581 owner's manuals |
| Different catalogue cars people have (Fleet and Roam Plug) | 2: the Roomy and the C-HR hybrid |

Those two cars today:

| | Roomy M900A, Nov 2016 – Aug 2020 | C-HR hybrid ZYX10, Dec 2016 – Sep 2019 |
|---|---|---|
| Manual | On file | On file |
| Schedule from the maker | None (the one on file starts Sept 2020) | None |
| Catalogue main page | 2 | 2 |
| Parts | 154 listings, 149 confirmed | 0 |

## 3. Problems found, each with its fix

| # | Problem | Fix |
|---|---|---|
| P1 | **A Fleet car we can't match never reaches Dominion.** Saving the car does try to send a request (`register_residual_monolith_routes.tsx`, the "pending catalog queue" step), but `upsertPendingFromKvVehicle` writes 14 columns the live table doesn't have and leaves out `proposed_year`, which is required. The save fails, is only logged, and the car stays blocked. | Write the columns the table really has, with `proposed_year`. The extra facts (engine, gearbox, frame code and so on) go in one new column, `proposed_facts`. Built and live first, on its own. A frame code is cut to its model part, so a full chassis number is never kept. |
| P2 | The approve and list screens for those requests read the same missing columns (`pending_vehicle_catalog_routes.ts`, Fleet `PendingCatalogRequestsDrawer.tsx`). | They read `proposed_year` and `proposed_facts`. "Ask for more info" writes three more missing columns, so it has never worked: it goes. |
| P3 | A failed request is silent. | Fleet says "We couldn't send this car. Try again" with a button, and the error goes to Sentry. The car itself is still saved. |
| P4 | A Fleet car that is deleted leaves its request open. | Deleting the car closes its request and its card. |
| P5 | A matched car with no schedule or parts shows only on its own page. | The car job (section 5). |
| P6 | "Verified by manual" reads as if the schedule is there. | The job looks at what `mm_car_schedule` really gives the car. |
| P7 | 61 of the 90 "Added automatically" rows are catalogue pages the owner saved. `promote_part_proposal` calls anything with no name "automatic". | Every save passes who did it (P12). Old rows keep their state, so Undo still works; only the words change: 61 "From your saved page", 29 "Already on file". |
| P8 | A schedule for the right model but other build dates is accepted, then does nothing for the car. | The answer after an upload says so: "Saved for Sept 2020 on. This Roomy was built Nov 2016 – Aug 2020, so it still needs one." The step stays open. |
| P9 | Two markets of one model and year share one job (the key is make, model, year). | The car job is keyed to the exact catalogue car, so it can't mix. An unmatched car stays keyed to its own request. |
| P10 | **One answer can unblock another company's car with the wrong version.** `catalog_version_match.ts` links every waiting car of the same make, model and year unless something disagrees, and "unknown" never disagrees. It does no harm today only because no request is ever saved. | Another waiting car is linked only when its own facts fit **exactly one** catalogue car, and it is the one just answered. Otherwise it keeps its own card. The answered car is refused when its known facts disagree with the choice. Built with P1. |
| P11 | Saving a request starts paid research by itself (the insert trigger), and again each time a rejected car is saved. | A Fleet request makes a card and no research. The owner presses "Research this car now". A rejected car comes back only when its facts change. |
| P12 | "Looks right" and other answers save no name: `catalog_research_routes.ts` reads `user.id`, but it is `user.userId`. | Use `userId`. This is part of P7's cause. |
| P13 | A book counts for a car when its dates only touch the car's. One for 2016 – 2017 would tick a 2016 – 2020 car. | The step ticks only when the books together cover the car's whole build. Otherwise: "Covers 2016 – 2017. Still needs 2018 – 2020." |

### Checked and not used from the second opinion
- "Adding a car never creates a request": it tries, and fails (P1). The fix is smaller than it says.
- "Data quality is not live": it is, since 30 Dec. So Matches to check can move there now.
- "The stored grade makes the Roomy's parts unsafe": one catalogue car covers several grades on purpose (`parts-catalogue-layout.md`, rule 10), and each part's proof names its grade. The card shows the grade; it does not block.

## 4. Who can do what
- See the page: Dominion staff who see it today.
- Upload, answer, start a car, "I can't find it", "Not on this car", undo: whoever may change the catalogue today (`catalog.write`: the owner and support staff). Things that are owner only today stay owner only. **Nobody's rights change.**
- Other staff look only, on the screen and on the server. "Owner" below means anyone allowed to do that thing.
- Nobody sees who asked, when they asked, which company, or their papers. The label photo stays exactly as Roam Plug's job has it today. A card may say "2 waiting" only while a car is not matched, as it does now.

## 5. How it works

```mermaid
flowchart TD
  A[Someone adds a car in Fleet or Roam Plug] --> B{Do we know the exact car?}
  B -- No --> S1[1 Which car]
  S1 --> B
  B -- Yes --> R[The person can use the car now]
  B -- Yes --> S2[2 Manual and schedule]
  S2 --> S3[3 Catalogue page]
  S3 --> S4[4 Parts]
  S4 --> D[Ready, moves to History]
```

**One job per exact car**, never per person or per part. Two people with the same car share it. Before a car is matched we can't know it is the same, so Fleet and Roam Plug cars wait on separate cards, and every Fleet car has its own. One answer still settles the others that can only be that car (P10).

**Which cars get one:** a car somebody has in Roam Fleet (not one taken out of the fleet) or Roam Plug, a car somebody is waiting for us to match, and a car the owner starts. Never the other 3,000.

**Steps are worked out from the data each time**, never saved as ticks. So replacing a manual or correcting a car can't leave a false "done".

| Step | Done when | Blocks the person? |
|---|---|---|
| 1 Which car | It is linked to one exact car | Yes in Fleet, as today. In Roam Plug the car is kept, as today |
| 2 Manual and schedule | **Manual:** a checked manual covers the car. **Schedule:** at least two approved rules from a maker's book that covers the whole build, one of them engine oil unless the car is electric. Rules still to be checked don't count, because Roam Plug doesn't use them | No. Until then it uses Roam's general schedule, labelled |
| 3 Catalogue page | At least one main page is on the car | No |
| 4 Parts | Every key part has a confirmed number or "Not on this car" | No |

Steps 2, 3 and 4 can be done in any order. The card offers the first open one.

**Can't find it.** Books for older imports are often not online. Each of manual, schedule, main page and key part has "I can't find it". That closes it for now with the date. The car can reach History as **"Ready, with gaps"**, and the gap can be filled any time. It opens again by itself when a new book or page covers the car.

**Key parts** (one list on the server, used by the ring on the car page too):

| Car | Needs |
|---|---|
| Petrol | Oil filter, air filter, cabin filter, spark plugs, drive belt, thermostat, brake pads, brake rotors, shock absorbers, wiper blades, engine oil |
| Hybrid | The same, less the drive belt |
| Diesel | The same, with fuel filter and glow plugs in place of spark plugs |
| Electric, fuel cell | Cabin filter, brake pads, brake rotors, shock absorbers, wiper blades |
| Motorbike | Engine oil, oil filter, air filter, spark plugs, brake pads |
| Kind not known yet | Step 1 asks "Petrol, hybrid, diesel or electric?" first |

Plug-in and range-extender cars count as hybrid. Mild hybrids count as petrol, because they keep the belt. Engine oil is ready when the manual gives its grade and amount, as today; it needs no part number.

"Not on this car" uses the table that already exists for it (`catalog_component_applicability`). It also takes that part's service off the schedule of every such car, so the pop-up says so. Coolant and brake fluid are facts from the manual, not part numbers, so they aren't here. Today's list has ten; the oil filter was missing.

## 6. Every scenario

| # | Someone… | What happens |
|---|---|---|
| 1 | adds a car we have in full | Nothing for the owner to do. It goes straight to History |
| 2 | adds a car we have, with no schedule | Card opens at step 2 |
| 3 | adds a car we have, with a manual and schedule but no parts | Card opens at step 3 |
| 4 | adds a car in Fleet that we can't match | Card "Which car is this?". The Fleet car stays blocked, as today, until answered |
| 5 | adds a car in Roam Plug that we can't match | Same card with the Roam Plug mark. The person waits as today |
| 6 | adds a car whose version isn't in the catalogue | "New version" makes it, then steps 2 to 4 |
| 7 | adds the same car as somebody else | Already matched: same card. Not matched: one answer settles both only when each one's own facts point to that car (P10) |
| 8 | adds a car that looks the same but is another version | Its own card, once we know. Until a label or paper settles it, both wait |
| 9 | removes the car, or deletes the Fleet car | If nobody else has it, the card leaves "Needs you". What was uploaded stays |
| 10 | turns out to have the wrong car | The owner puts it right on the car (Roam Plug's "Take it back", or the Fleet car's "Pick from catalog"). Each car's card works itself out again |

| # | The owner… | What happens |
|---|---|---|
| 11 | uploads a manual with the schedule printed in it | Both ticks in step 2 |
| 12 | uploads a manual without one | Manual ticks; schedule stays open and shows what to look for |
| 13 | uploads a schedule for other build dates | P8 |
| 14 | uploads a file we have | "You already have this one", and which cars it covers |
| 15 | uploads one book that fits several cars | Every one of their cards ticks |
| 16 | uploads a book we can't read well | "3 pages to check" on the card, opening the Manuals page that exists |
| 17 | uploads a page for another car, or from a site we don't use | Refused with the reason, as today |
| 18 | uploads a main page | Sections and drawings arrive. The card says parts come from each section's page, and lists the sections holding the key parts still missing |
| 19 | uploads a section page with an unclear part | The question waits on the same card |
| 20 | can't find a book, page or part | "I can't find it" (section 5) |
| 21 | adds a car nobody has yet | "Start a car" |
| 22 | replaces or removes a manual | The step works itself out again, and the card comes back if it opened |
| 23 | joins two copies of one car | Refused when both hold parts, as today. Otherwise the kept car's card stays |
| 24 | is offline, or a save fails | Nothing is lost on screen; "Couldn't save. Try again" |
| 25 | answers a car somebody else just answered | "Nobody is waiting for this one now", as today |

## 7. Screens
Look: Dominion Aurora with `pdbKit` and `platformsKit`, like Data quality and Platforms. No new theme.
**Idea for this page: every car is a little road with four stops,** and the car picture sits at the stop it has reached.

### C1. Home `?page=pending-motor-vehicles`
| Part | What it does |
|---|---|
| Back to Vehicles, title, ⋯ | ⋯: Research settings (C8), Download list, Send waiting research again |
| **Start a car** (owner) | Opens C3 |
| Pills **Needs you 3** / **History** | Kept in the link |
| One card per car | Picture, "Toyota Roomy", "2016 – 2020 · 1.0 petrol · M900A", the four stops, one line saying what is missing, one button. Opens C2 |
| Order | Cars somebody can't use yet, then cars people have, then cars the owner started. Oldest first in each |
| Search | Behind the icon on phone. Make, model or frame code |
| Nothing to do | "Every car is ready" |
| Notices | One strip at a time: research paused or off (**Open settings**), a site blocks Roam or a saved page changed (**Open trusted sources**) |
| Not a car's job | "Other questions 2" under the cards, only when there are some: part requests where the car isn't on file, and open questions on a car with no job. Opens today's list and panel |

The button on a card is its next step: **Say which car · Add manual · Find the schedule · Add main page · Add parts · Answer 15 questions**.

### C2. One car `&job=<id>`
Top: picture, name, years, engine, frame code, grade on the catalogue pages, **Open the car**. Then the four stops. The open one is unfolded; the others are one line and unfold on a tap.

| Stop | What is on it |
|---|---|
| **1 Which car** | Not matched: the screen that exists for Roam Plug (`PlugCarPage`), now used for Fleet cars too: It's this car, New version, Check again, and for a label, Ask for a clearer photo. Matched: "Toyota Roomy M900A" and a tick |
| **2 Manual and schedule** | Two boxes, each with its own tick. **Manual:** Add manual, or its title and Open. **Schedule:** what to look for (car, frame, engine, build dates), **Find it**, **Add schedule**, I can't find it. While open: "Using Roam's general schedule" |
| **3 Catalogue page** | **Add main page** (the screen that exists), the pages on file with site and grade, "173 sections" |
| **4 Parts** | A tile per key part: ready, needs an answer, missing, not on this car. A missing one opens its section with **Open on the site** and **Add this page**. ⋯: Not on this car, I can't find it. Under it: questions waiting (today's review panel), then "Other parts to answer" |

⋯ on the page: Research this car now, **Every version** (today's page: approve all new, approve, reject, what changes), See its history. A version research found shows in stop 1 with today's facts, double check, **Approve** and **Reject** with a reason.

**Find it** opens a new browser tab on a web search with the words filled in. For a Japanese Toyota: `点検整備方式 ルーミー 自家用乗用車 maintenancelist`. Each maker's words and the model's Japanese name are kept in one small list on the server; with none on file it searches in English with the model, frame code and years. Proven by hand on 31 Dec for the Roomy and the C-HR. Roam never fetches the file itself; the owner opens it and adds it.

### Pop-ups and sheets
| # | What | Buttons |
|---|---|---|
| C3 | Start a car: search the catalogue, pick one | Start · Add a car that isn't here (the form that exists) |
| C4 | Upload answer: what it covers, how many cars it ticked, or why this car still needs one | Done · Add another |
| C5 | I can't find it: one line on what happens next | I can't find it · Keep looking |
| C6 | Not on this car: which part, why (The manual says so · Checked the car · Other), and that its service leaves the schedule | Not on this car · Cancel |
| C7 | A part's question: today's review panel, unchanged inside | As today |
| C8 | Research settings: today's tab, as a page behind ⋯ | As today |

### History
One line per car: Ready, or "Ready, with gaps" and what the gap is. Opens C2. Old research rows are in C2 under "See its history". ⋯ **All research** opens the full list with today's filters, so waiting, failed and couldn't-find rows of any car, with or without a job, can still be reached.

### States
Shared: loading, couldn't load, no match, offline, not allowed (look only: buttons hidden). An unknown number is never shown as 0.

### Phone
Cards in one column. C2: stops stacked, one unfolded, the next-step button fixed at the bottom. C3 to C7 are bottom sheets. Tablet uses the desktop layout. Buttons 48px.

**Screens to draw:** C1, C2 (once for each stop), C3, C4, C5, C6, History = 10 desktop and 10 phone. C7, C8 and the "which car" screen exist already.

### Other screens that change
| Where | Change |
|---|---|
| Sidebar badge, Vehicles home, Dominion home | One count from one function: cars that need you, plus other questions. Matches count in Data quality only. The sidebar's separate count of Fleet requests goes, and the two older dashboard counts read the same function |
| Data quality | "Part matches that disagree" opens there: Matches to check moves in, whole, with Batch, notes, undo and its links |
| Parts database part page "Review" | Opens Data quality |
| Car page (Overview, Parts) | The ring uses the shared key-parts list. A button "Finish this car" when it has an open job |
| Roam Fleet, blocked car | "We're adding your car", or P3's "Try again". No list of what we lack |
| Roam Plug, Roam Driver | No change |

## 8. Rules
1. **"Your car is ready" goes out when the car is matched**, once, as now. Later steps reach the apps quietly.
2. No app tells a person what our catalogue lacks.
3. Books and pages are uploaded in Dominion only, never by customers.
4. A maker's book beats everything. The dates it covers are the dates saved, never stretched to fit a car.
5. A car is never shown as having a maker's schedule unless its rules come from a book that covers it.
6. A step's tick comes from data. The only things saved by hand are "I can't find it", "Not on this car" and "the owner started this car".
7. A question about a part that isn't a key part never holds a car back.
8. Research spends only on cars with a job. The wide sweep stops, and its waiting jobs close as "Not needed" (Undo: Research this car now). Practice mode, the daily cap and browser checks stay.

## 9. Data
| Change | Holds | Rules |
|---|---|---|
| `vehicle_catalog_pending_requests.proposed_facts` (new column, jsonb, default `{}`) | Engine, gearbox, drive, fuel, frame code, body as Fleet sent them | Known keys only |
| `car_job` (new) | catalogue car, how it started (`owner`), who, when | One per car. Only for cars the owner starts; cars people have need no row |
| `car_job_gap` (new) | catalogue car, what (`manual`, `schedule`, `main_page`, or a key part), who, when, what was on file then | One per car and thing. Removing it is the undo |
| `key_part` (new) | the list in section 5: component, which cars need it, order | Server only |
| `book_search_words` (new) | maker, market, search words; and a model's Japanese name | Filled for the makers on file |
| `car_jobs()` view function | every car with a job, each step's state, the next step, counts | Reads Fleet and Roam Plug for **which catalogue cars** only; returns no person, company or count of owners |
| `car_job(id)` | one car in full | Same |
| `promote_part_proposal` | who did it | P7 and P12. No old row changes state |

- All new tables: server only, no direct access, as the catalogue tables are. The two functions: server only.
- Joining two cars moves `car_job`, `car_job_gap` and the "Not on this car" marks to the kept car. When both have the same one, the kept car's stays. Undo puts them back.
- The card and the ring on the car page read the same live answer for that car, not the table rebuilt every 10 minutes. The list of ten written into two places in the database is replaced by `key_part`.
- `mm_car_schedule` runs only for cars with a job, never for all 3,136. The home answers in under 2 seconds with 200 jobs.
- `catalog_research_job` stays as it is: the engine's own queue, shown inside its car.
- Nothing in cars, parts, manuals or schedules is changed by the migrations.

## 10. Server
In `platform-catalog`, new file `_fleet-server/car_job_routes.ts`.

| Call | Does | Checks |
|---|---|---|
| `GET admin/car-jobs?list=needs\|history&q=` | The home | Staff |
| `GET admin/car-jobs/:id` | One car | Staff |
| `POST admin/car-jobs` | Start a car | May change the catalogue; car is live; twice adds nothing |
| `POST` / `DELETE admin/car-jobs/:id/gaps/:what` | I can't find it, and undo | May change the catalogue; known thing |
| `POST` / `DELETE admin/car-jobs/:id/not-on-car/:part` | Not on this car, and undo (new: today it can't be undone) | May change the catalogue; known part; reason given; refused when a confirmed part is listed |
| `GET admin/car-jobs/requests/:id` | One unmatched Fleet car: its facts and the cars that could fit | Staff; chosen facts only, never the raw row |
| `POST admin/car-jobs/requests/:id/this-car` and `/new-version` | Answers it, unblocks that car, then P10 for the others | May change the catalogue; request still open; locked while saving, so a second answer gets "already answered"; the car's facts don't disagree: another frame, engine, size, fuel, or a year before the version began is refused; trim, body, gearbox, drive, or a year after it ended is only a warning, because they are written so many ways |

Used as they are: manual upload and reading, main pages, saved pages, research answers, Roam Plug's "which car" calls. The screen is shared, but **Fleet gets its own calls** (above): the Roam Plug ones only know Roam Plug's waiting list, and `linkFleetVehicleAfterProposalApprove` works only after a research proposal. Roam Plug's calls don't change.

Fleet: the request save (P1), its error (P3), and closing it on delete (P4).

## 11. Removed, merged and why
| What | Where it goes |
|---|---|
| Parts, Vehicles, Matches, Settings tabs | One list. Matches to Data quality, Settings behind ⋯ |
| 10 filter pills, 4 number tiles, "Added this week" | Gone: they count rows, not cars |
| Vehicles tab's own table and market filter | Unmatched cars are cards; market shows on the car |
| Cars that already have a manual, listed for nothing | Not shown |
| Export and Send again as header buttons | ⋯ |
| Conflict ring and "geometry" cards, if any is left | Gone, they are made up |
| The wide sweep | Off |
| Old addresses `&tab=parts`, `vehicles`, `settings`, `conflicts`, `&car=` and `&vehicle=` | Still open the right place |

Kept in full: every state of the review panel, the browser check, saved pages, part questions, undo, Fleet requests answered by hand, trusted sites, reject reasons and the record of past work.

## 12. Build order
1. **Fleet requests (P1 to P4, P10, P11).** Until step 3 they are answered on today's Vehicles tab, on the same "Which car is this?" page as a Roam Plug car, through the new calls. "Send back" with a reason takes the place of "Ask for more info". Small, on its own, live first.
2. Data, then `car_jobs()`, with checks on the test copy.
3. Home, one car, Start a car, gaps.
4. Data quality takes Matches to check. Old tabs go.
5. Badges, the ring, links, and the names in P7.

**Later:** several catalogue sites side by side, reading a whole folder of books for one maker, telling the owner when a book for a gap appears.
**Out of scope:** fetching books by robot, uploads by customers, filling the 2,504 cars nobody has, delivery apps.

## 13. Done when
1. A Fleet car we can't match appears on this page within a minute, with no company or person shown.
2. Answering it unblocks that Fleet car, and a second Fleet car whose own facts point to that version only. A second one with no engine on file stays waiting.
3. When the request can't be saved, Fleet says so and Try again works. The car is still saved.
4. Deleting the Fleet car clears its card.
5. A Roam Plug car we can't match works as it does today, end to end, with one alert.
6. Two people with one matched car give one card.
7. The Roomy opens at Schedule, and the C-HR too.
8. Uploading the Roomy schedule that starts Sept 2020 leaves the 2016 – 2020 car's step open and says why.
9. Uploading one for Nov 2016 – Aug 2020 ticks it, and the car's schedule shows the maker's rules in Dominion, Fleet and Roam Plug.
10. The same file twice adds nothing.
11. A manual with a schedule inside ticks both boxes.
12. A book that fits three jobs ticks three.
13. A main page ticks step 3, adds no part, and lists the sections for the missing key parts.
14. A section page with a known oil filter turns that tile ready.
15. A wrong car's page is refused, with the reason.
16. "I can't find it" on the last open thing moves the car to History as "Ready, with gaps". Undo brings it back.
17. A new book that covers the car closes the gap by itself.
18. "Not on this car" is refused while a confirmed part is listed.
19. Taking a manual away opens the step again.
20. A hybrid isn't asked for a drive belt; an electric car isn't asked for oil.
21. Look-only staff see everything and can change nothing, on the server too. Support staff can do exactly what they can today.
22. No answer from the server holds a person, company, plate or chassis number.
23. The badge, both homes and the page show the same number.
24. Every old address still lands on the right place.
25. Matches to check does in Data quality all it did here.
26. A page the owner saved says so, not "Added automatically".
27. The home answers in under 2 seconds with 200 cars.
28. Joining two cars keeps the kept car's job and gaps; undo restores both.
29. Saving a Fleet request spends nothing on research. Saving a rejected car again, unchanged, makes no new card.
30. A book for 2016 – 2017 leaves a 2016 – 2020 car's step open, and says which years are missing.
31. An electric car can reach Ready.
32. "Looks right" saves who pressed it.
33. "Not on this car" can be undone, and its service comes back.
34. Two people answering one Fleet car at the same moment: one is saved, the other is told.
35. Every line of the inventory, plus Roam Plug's waiting-car screen, is ticked as kept, moved or gone.
36. Every screen passes on phone, tablet and desktop, light and dark, with loading, empty, error and offline.

## 14. First real cars
| Car | Next step | What we have |
|---|---|---|
| Roomy 2016 – 2020 | Schedule | [Toyota's list, 1 June 2020](https://toyota.jp/maintenance_note/pdf/maintenancelist_2006_tank_roomy_passenger.pdf), named Tank/Roomy, made while this version was on sale. No build dates printed. Save as Nov 2016 – Aug 2020 |
| C-HR hybrid 2016 – 2019 | Schedule, then parts | [Toyota's list, 1 June 2020](https://toyota.jp/maintenance_note/pdf/maintenancelist_2006_c-hr_passenger.pdf). It came out after the Oct 2019 change (ZYX11), so save as Oct 2019 on. For the 2016 – 2019 car: not proven, ask a Toyota dealer |
| Nissan Lafesta 2012 | Which car | Waiting for a match. No manual on file |

These can be uploaded on today's Manuals page; they don't wait for this build.

## 15. Biggest risks
1. **Fleet cars unblocked with the wrong version.** P10: unknown never counts as a match. Tests 2 and 34.
2. **Losing something from today's page.** The inventory is the checklist, with Roam Plug's waiting-car screen added to it (built after it was written); each line is marked kept, moved or gone before the old tabs are deleted.
3. **A slow home.** Only cars with a job are worked out, and it is measured with 200.

## 16. Attack
Attacked on 31 Dec 2026 by a fresh checker: 15 problems. 14 were true, all or in part, and are fixed above. Main ones: a Fleet car unblocked with the wrong version (P10), no server path for a Fleet answer (section 10), research spending by itself (P11), an electric car that could never finish, rights that would have changed without saying so (section 4), and parts of today's page with no home (section 7).

Wrong: "the Sept 2020 book reaches an early 2020 Roomy in Fleet". `mm_pick_part_rule` asks `mm_manual_covers_car`, which compares months, in Fleet as well. Its other half was right and is P13.
