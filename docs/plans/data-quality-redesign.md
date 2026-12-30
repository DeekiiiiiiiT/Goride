# Data quality redesign (Dominion → Vehicles → Data quality)

Job size: **Full**. Copy: `C:/Roam/goride-data-quality-redesign`, branch `data-quality-redesign`.

## Where we stopped
30 Dec 2026: built, reviewed and tested on test copy slot C: 78 of 78 scenario runs pass (26 on phone, tablet and desktop). Waiting for the owner to try it. Not live. Before it goes live: run `20261230061115_vehicle_quality_page.sql` on production with its logbook line, then merge.

## 1. Goal
**The owner opens one page, sees what is wrong with the car data, and fixes it right there.**
- For: Dominion owner (fixes) and staff (look only).
- Success: from the Vehicles home, confirm one part and join one double in under a minute, and the page answers in under 2 seconds.

## 2. Today
Code: `parts-sourcing/CatalogQualityPage.tsx` (874 lines), `VehicleLedgerSection.tsx`, `catalogQualityUi.ts`, `maintenance-master/MaintenanceMasterHealthCard.tsx`. Seven sections stacked on one long page.

Live, read-only, 30 Dec 2026:

| What | Number |
|---|---|
| Fits that need checking, whose part exists | 44, on 23 parts |
| Fits whose part is gone (upload of 30 Oct) | 47, on 7 empty parts |
| Cars in twice | 12 |
| Kept though the manual does not list them / makers not updated / matches that disagree / schedules to review / nightly match errors | 0 each |
| Cars | 3,136 |
| Verified by manual / no manual for these years / no manual yet | 618 / 14 / 2,504 |
| No frame code | 785 |
| Cars with parts | 63 |
| Cars with factory part numbers | 10 |

## 3. Problems found, each with its fix

| # | Problem | Fix |
|---|---|---|
| Q1 | The page takes **28 seconds**: `part_match_health` finds the parts of all 3,136 cars just to print "T1–T5". Until then it shows zeros and "Engine audit degraded", which is false. | That count is removed from the function when no car is asked for. The page uses one new fast read. |
| Q2 | Import tells the owner "confirm them in Data quality". There is nowhere to do it: 44 fits wait unseen. | New list **Parts to check**, with the reason, the source and Confirm. |
| Q3 | 47 fits point at 7 parts that no longer exist. No screen shows them. | New list **Parts that are gone**, with Remove. |
| Q4 | "8 old position values": lines from test uploads named `brakes-errors.csv`. Nothing writes to that list any more, "Remap" and "Confirm merge" can never work on them. | The 8 are closed by the migration; the queue, its history, its two downloads and its 5 routes go. |
| Q5 | Half of Service schedules is Roam Fleet data (cars, odometers, due dates, hard use). Dominion shows no app data (owner's rule). | Removed, with its route. Only "schedules to review" stays, because it is about the master schedules. |
| Q6 | "Schedules by source" and "More specific schedules" are facts, not faults, with an Open button. | Removed; Service schedules shows them. |
| Q7 | Technical words: Latency, Recon V, norm, Parser fallback, Normalizer, Engine pulse, Requires architect review. | Gone. |
| Q8 | "Recent validation exceptions" has never had a row, and has no way to clear one. The import screen already shows each file's own mistakes. | Removed, with its route. |
| Q9 | Completeness bars read 0.3 %, 0 % and 1.1 % with no way to act. | The **Missing** list: each gap opens the makers, then the models. |
| Q10 | Removing a double uses a list inside a long page; the two cars are never shown side by side. | Its own page with both cars next to each other. |
| Q11 | A failed load shows zeros, as if all is well. | Shared loading and could-not-load states. An unknown number is never shown as 0. |
| Q12 | Browser pop-up on merge. | Gone with the queue. |
| Q13 | "Run catalog audit" says "started" after it has finished. | "Match parts again" in ⋯, which says when it is done. |

## 4. Look
Dominion Aurora, `pdbKit` and `platformsKit`, no new theme. **Idea for this page: rings that fill up.** Every gap is a ring; the fuller the ring, the better the data. Things to fix are cards with a big number in a coloured circle; when a list is finished its card goes away.

## 5. Screens

### D1. Home, To fix `?page=catalog-quality`
| Part | What it does |
|---|---|
| Back to Vehicles, title, ⋯ | ⋯ (owner): Match parts again, with "Last done today 03:00" |
| Pills **To fix 3** / **Missing** | Two lists, kept in the link |
| One card per check that found something | Big number, name, one line. Opens its list |
| **6 checks passed** button | Opens a sheet naming each passed check |
| Nothing to fix | "Nothing to fix" and the passed checks |

Checks: Parts to check (D3) · Parts that are gone (D4) · Same car twice (D5) · Not in the manual but in use (D7 list) · Makers not updated (list with Try again) · Part matches that disagree (opens Pending catalog) · Schedules to review (opens Service schedules) · Last part matching failed (Run again) · Automatic matching is off (opens Global settings).

### D2. Home, Missing
Five rings: Maker's manual 618 of 3,136 · Manual for the right years, 14 cars · Frame code 2,351 of 3,136 · Parts 63 of 3,136 · Factory part numbers 10 of 3,136. Each opens D7. Biggest gap is not ranked; the order is fixed.

### D3. Parts to check
Cards, one per part and reason: part name and number, place, why it waits, the cars (first 3, then "+4"), **See the source** and **Confirm** (owner). Confirm opens a small window with every car ticked; untick the ones that are wrong. After saving: the card goes, with Undo for 10 seconds. A card's ⋯ opens the part on that car. Search by part, number or car.
The owner's own note ("Custom G only…") stays on the fit after confirming.

### D4. Parts that are gone
One card per lost part: name from the upload, its date, how many fits, the cars. **Remove** (owner), one or all, with a confirm that says what goes. The server refuses when the part exists again. Only the fits go, never the part's own record, so a picture or a swap is safe.

### D5. Same car twice
One card per pair: both cars next to each other, what is different highlighted, "Stays" on the first. **Different cars** and **Join** (owner). Join asks first (D6). "Joined" is the second pill, with Undo.

### D7. A gap: makers, then models `&check=manual&make=Nissan`
Search, makers as cards with a small ring and "151 without". A maker opens its models; a model opens the Vehicle catalog on that model. For the manual gaps the main button is **Open Manuals**. "43 replaced by a manual and hidden" sits behind the (i).

### Shared, not drawn
Loading, could not load, no match, empty, not allowed, passed-checks sheet, remove confirm, makers not updated, matching failed.

### Phone
Cards in one column, search behind an icon, sheets for confirm and join, ⋯ for the rest. Tablet uses the desktop layout.

## 6. Who can do what
Look: all Dominion staff who can see the catalogue. Confirm, remove, join, undo, try again, match again: owner only, on the screen and on the server.

## 7. Removed, merged and why
Built differently from the plan: the pencil next to each car opens that part in Find parts, where "Remove from this car" already lives, so there is no second remove button here. The note can only be edited when every ticked car carries the same note.

See Q4–Q8 and Q13. Also: breadcrumb "Dominion / Platform", Configure in Global settings (kept only when matching is off), the Completeness drawer (its numbers are on the Vehicles home or here), the "hidden by listings" count (not a fault), old styles `catalog-quality-*` in `partsDatabase.css`, `catalogQualityUi.ts`, the health card, unused API calls. The table and functions of the old position list stay in the database: its automatic close on editing a fit still uses them.

## 8. Data and server
Migration (no car, part or schedule is changed by it):
1. `vehicle_quality_overview()`: every check and gap in one read.
2. `vehicle_quality_gap(gap, make)`: makers, or a maker's models.
3. `vehicle_quality_fits()`: parts to check. `vehicle_quality_gone()`: lost parts.
4. `admin_check_fits(ids, confirm, actor)`: confirm or undo many in one step; keeps the owner's notes.
5. `admin_remove_gone_parts(ids, actor)`: only parts with nothing left.
6. `admin_retry_catalog_sync(make)`.
7. `part_match_health`: no all-cars count.
8. The 8 old position lines are closed.
All service role only. Routes live beside the car ledger routes. Doubles keep their routes.

## 9. Edge cases
| Situation | What happens |
|---|---|
| Someone else already confirmed it | Saving again changes nothing and the list reloads |
| A part changes while its window is open | Only fits that still wait are confirmed; the answer says how many |
| Lost signal while saving | Window stays, choice stays, reason shows |
| 12 doubles, one car in two pairs | After a join the list is read again |
| A number cannot be read | The card says it could not load; never 0 |
| Old link from Import | Opens the home; the import link now opens Parts to check |

## 10. Done tests
1. Home shows 23, 7 and 12 on live and equals a direct count.
2. Home answers in under 2 seconds on live; `part_match_health()` in under 1.
3. No Roam Fleet word or number on any screen.
4. Confirming a part makes it Verified on the Parts pages; Undo brings it back with its reason.
5. The owner's note survives a confirm.
6. A lost part can be removed; a part that exists cannot, even by a direct call.
7. Join, undo and Different cars work as today.
8. Staff see no change buttons and the server refuses them.
9. Every gap's makers add up to the gap's number.
10. Import's button opens Parts to check.
11. Couldn't load never shows a 0.
12. Screen checker clean at the three sizes, light and dark.

Proof: `e2e/data-quality-scenarios.spec.ts`, `supabase/tests/vehicle_quality_checks.sql`, route tests. Test copy only.

## 11. Out of scope
Approving part numbers for Roam Fleet (134 waiting, its own decision), filling the gaps by itself, the Platform Ops home.
