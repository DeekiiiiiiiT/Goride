# Dominion Service schedules revamp: plan

(The owner calls this section "parts schedule". Page: `?page=maintenance-templates`.)

## Where we stopped
- **25 Dec 2026:** built on the copy `C:/Roam/goride-part-schedules` (branch `part-schedules-revamp`), running on test copy slot C: http://127.0.0.1:5200/?page=maintenance-templates. All 62 drawings built. Saved on the branch only; not pushed, not live.
- **Next:** the owner tries it. When the owner says so, go live in this order: the migration `20261225131617_service_schedules_one_answer.sql` (its logbook line only in the pasted SQL), the `fleet-ops` server, then Dominion web.
- **Checks:** `playwright.schedules.config.ts` (reads: `TESTCOPY_SLOT=c npx playwright test -c playwright.schedules.config.ts`; changes: add `SCHEDULES_WRITES=1` and one `--project` at a time). Don't edit server files while they run: the test copy restarts and answers 502.
- **Left out on purpose:** the Cars / Vans / Trucks choice (drawn, and in the old form). Every catalogue car is filed as "car", vans too, so any other answer reached no car. A schedule keeps the value it has.
- **Coolant merged on live, 25 Dec 2026** (owner said yes): "Radiator Coolant Flush" is now "Coolant"; every car keeps 100,000 km or 60 months, Roomys from 2020 keep Toyota's 80,000 km or 48 months. Script and undo steps: `docs/service-schedules/live/coolant-merge.sql`.

## 1. Goal
**Roam staff pick any car and see what it needs, when, and where each number came from, in under 15 seconds.**

For the platform owner and catalogue staff. It removes a list that is mostly dashes, counts that disagree, and a phone view that can't be used for work.

**Measure:** from opening the section to a car's full schedule in 3 taps (car already used) or 5 (new car); every number on a card equals the number of rows it opens.

## 2. Today (read in code and on live, 25 Dec 2026, read-only)
Code: `apps/admin/src/components/admin/maintenance-master/`. Server: `supabase/functions/_fleet-server/maintenance_master_routes.ts`.

| Live fact | Number |
|---|---|
| Active jobs and parts listed on the page | 313 |
| … with a schedule | 23 (16 for every car, 7 only for certain models) |
| … done when needed | 46 (47 as-needed rules; one part also has a model schedule) |
| … with nothing | 244 |
| Live schedules | 79 (16 for every car + 63 for models), on 14 models |
| Open pairs / requests waiting | 0 / 0 |
| Put-away rows still marked "needs checking" | 8 (put away 28 Nov) |

## 3. Who can do what (unchanged)
| Role | Can |
|---|---|
| Platform owner | everything, approve or turn down requests, retire both of a pair, change the hard use rule, load the starter set |
| Support, catalogue editor | add and edit; a change to a live schedule goes to the owner as a request; keep one of a pair |
| Analyst | look and export only ("View only" chip, no change buttons) |

Dominion only shows master data: never customer cars, fleets or counts of them.

## 4. Screens
One section, one tab row on every page: **Schedules · Manuals · Jobs · Supplies · Review · History**. Page title "Service schedules" on Schedules.

**The owner's earlier choices this replaces** (agreed 25 Dec, "same tabs on every page"): 28 Nov "no page title here" and 1 Dec "tab row only on the first tab, Back arrow on the others". The round Back arrow stays inside Manuals, Jobs and Supplies when you are a level down.

| Today | What is on it | Goes to | Web | Phone |
|---|---|---|---|---|
| Part schedules tab | info box, 3 cards, search, source / status / who filters, table, 3 help cards, foot note | Schedules → By part + Filters; help text dropped | 2, 17 | 2, 3, 23 |
| Preview a car pop-up | car search, hard use tick, table, not on this car, export | Schedules → By car → car page | 1, 3–6 | 1, 4–9 |
| Part page (who gets what) | 4 levels, add per level, edit, retire, last changed | Part page | 7, 8 | 10, 11 |
| – | one schedule's details (new; today squeezed into a row) | Schedule sheet | 9 | 12, 13 |
| Add / Edit schedule drawer | part, which cars, car picker, car / van / truck, years, normal, harder, one figure, source (manual + page, link, starter set), how sure, summary, cancel, draft, make active | Add / Edit | 10–14 | 14–19, 21 |
| Save box | before → after, confirm or send to owner | Check before saving | 15 | 20 |
| Retire | **no confirm today** | Retire confirm | 16 | 22 |
| Hard use rule card | 10 limits, save, undo, change log | Hard use panel, opened by a button on Schedules | 18 | 24 |
| Review list | pairs (keep A, keep B, retire both), requests (approve, reject with reason) | Review | 19–21 | 25–27 |
| History | search, 6 kinds, 4 date ranges, export, open a change | History | 22 | 28–30 |
| Loading, nothing waiting, couldn't load, no match, offline | shared set | all pages | 23–27 | 31–35 |

**Not redrawn:** Manuals, Jobs, Supplies (redesigned Nov–Dec). They get the new tab row and the approved icon tiles; their content stays.

### Every button
| Screen | Button | Does | After |
|---|---|---|---|
| By car | search box | finds a car by plain name | car page |
| | Pick a car | opens make → model → years → version | car page |
| | model tile | opens the car page of that model's newest version | car page |
| | recent row | opens it | car page |
| | number card | opens the exact rows it counts | By part filtered, models list, or Review |
| | Hard use rule | opens the panel | – |
| By part | On a schedule / Done when needed / No schedule yet | switches the list | list and count match |
| | area chip, search, Filters | narrows the list | in the page address |
| | row | opens the part page | – |
| | Add a schedule | opens the form | – |
| Car page | Change car | opens the picker | – |
| | List / By distance | switches the view | in the address |
| | Normal / Hard use | shows that set of numbers | sooner ones marked |
| | row | opens the schedule sheet | – |
| | Add a schedule | form with this car's model filled in | – |
| | ⋯ Export | downloads the list | file saved |
| | ⋯ Open in Vehicles | opens the car in Vehicles | – |
| Part page | row | opens the schedule sheet | – |
| | Add a schedule | form with the part filled in | – |
| Schedule sheet | Edit, Retire, Open the page | form / confirm / the manual at that page | – |
| Add / Edit | Save as draft | saves, not live | "Draft saved" |
| | Next: check | opens Check before saving; disabled until complete, with the reason beside it | – |
| | Upload a manual | goes to Manuals with that model filled in; the form is kept | – |
| | Load the starter set (owner, under ⋯) | adds Roam's standard schedules as drafts | "Added N, N already there" |
| Check | Save schedule / Send to the owner | saves live, or sends a request | sheet closes, row updated |
| Retire | Retire | retires after confirm (or sends a request) | row leaves the list |
| Hard use | Save, Undo changes | saves the limits; clears edits | new line in Changes |
| Review | Keep this one (×2), Retire both, Approve, Turn down | as today | item slides out, next one opens |
| History | kind, dates, search, row, Export | as today | – |

## 5. Rules
1. Due is whichever comes first, the km or the months.
2. The most specific schedule wins: one car version, then one model, then one engine or everyone, in the order the server already uses. The screen never works this out itself.
3. A car maker's number needs a manual and a page, and hard-driving numbers or "the book gives one figure".
4. A part maker's number needs a link.
5. A schedule with no normal number but a hard one says "Hard use only", never a dash.
6. A schedule for part of a model says so on the row: "Turbo", "Without turbo", "Manual gearbox".
7. Same words everywhere: Car maker · Part maker · Roam. Checked · Likely · Not sure. Live · Needs checking · Draft · Retired.
8. A count is always the number of rows it opens.

## 6. Problems found, each with its fix
1. **List is mostly empty** (244 of 313). → Opens on the 23; the other two groups are one tap away.
2. **23 and 79 both called "Part schedules".** → One number per meaning: "23 on a schedule", "14 models with their own numbers".
3. **"Needs your attention 8" and the Review badge count put-away rows**; the Review list is empty. `needsChecking` in `/admin/maintenance/summary` has no put-away filter. → Count only open pairs + waiting requests + needs-checking rows not put away, and list those last ones in Review.
4. **Preview opens on whichever car is first in the list.** → Opens on the picker and recently opened cars.
5. **Preview asks the database up to 3 times for each of 313 parts** (900+ calls per car). → One read-only database function returns the whole car, built on the same `mm_pick_part_rule`, so the answer can't differ from the apps.
6. **Same model listed twice with different numbers and no reason** (Roomy 2WD engine oil 15,000 and 10,000: with and without turbo). → Rule 6, from `applies_to`, else from the bracket in `task_name`.
7. **Turbo Roomy transmission fluid shows a dash** though the book gives a hard-use number (100,000 km). → Rule 5.
8. **Preview shows frame codes.** → Plain version words (`versionLabel`).
9. **Retire has no confirm** and no success message. → Confirm sheet, message, error shown.
10. **Editing on a phone is blocked**, with no search or filters. → Full phone version.
11. **Keep A / Keep B leave the page silent when they fail.** → Error shown, item stays.
12. **Keep one of a pair doesn't put the other away** (`status` retired, `archived_at` empty) and only updates cars covered by the winner. → Put it away and update both, as "Retire both" should too (it only updates the first).
13. **Approve and Retire both show to staff the server will refuse.** → Shown to the owner only.
14. **Editing a one-engine schedule says "this model"**, not the engine. → Show the engine's plain name.
15. **Source bars are grey on grey, chips use three wordings for "how sure".** → Rule 7 and the new look.
16. **Tab, part, car and filters aren't in the address**: Back leaves the section. → All in the address; old links still work.
17. **A schedule from two books is listed twice** (HiAce Van and Regius Ace). → Rows are grouped by model; the sheet lists both books.
18. **One failed call blanks the whole page**; the page also loads a history list it never shows. → Each part loads by itself with its own Try again; unused load removed.
19. **Vehicles → car → Service schedule** (`ScheduleSourcesCard`) shows the same answer in another look. → Both use the one car-schedule piece; read-only there, with an "Open in Service schedules" button.
20. **Old checks test tabs that no longer exist** (`e2e/dominion-maintenance-master.spec.ts`: service packages). → Rewritten for the new screens; pictures no longer saved into the repo.

**Catalogue question, not a screen fix:** a Roomy is due for both "Coolant" (80,000 km, Toyota) and "Radiator coolant flush" (100,000 km, Roam). Same work, two reminders. The fix is to merge them with the existing Merge button in Jobs. It changes what customers' cars are told, so it waits for the owner's yes and is not part of this build.

## 7. Data
- No new tables, and no change to any schedule number.
- New read-only function `mm_car_schedule(car, hard use)` → one row per part: numbers, hard numbers, level, source, page, how sure, "only for", everyone's number, not-on-this-car reason. Server-only access.
- `mm_schedule_overview()` → the counts, the three part groups and the models with their own numbers, in one call.

## 8. Server
| Call | Change |
|---|---|
| `GET /admin/maintenance/preview` | uses the new function; same answer shape plus new fields; CSV export too |
| `GET /admin/maintenance/overview` (new) | counts, groups, models; staff only |
| `GET /admin/maintenance/summary` | review count fixed (problem 3); unused fleet-car count removed |
| `GET /admin/maintenance/review-list` | also returns needs-checking rows |
| `POST …/conflicts/:id/resolve`, `…/retire-both` | problem 12 |
Everything else stays as is.

## 9. Edge cases
Car with no model family or engine on file · car whose year is before the schedule's start year (falls back to everyone's) · no schedule at all for a van or truck · two staff editing the same schedule · manual removed after the schedule was saved · save fails halfway (typing kept) · signal lost while the form is open (typing kept) · support staff sending a request twice · very long part names · 3,180 cars in the picker.

## 10. Done tests
1. Every number card opens exactly that many rows.
2. With only put-away rows, Review shows no badge and "All caught up".
3. By part opens on the 23; the three groups add up to all active parts.
4. For 30 cars (each of the 14 models plus 16 without), the car page equals what `mm_pick_part_rule` returns, normal and hard use.
5. The car page loads in under 2 seconds on the test copy, with at most 3 server calls.
6. Turbo and non-turbo Roomy show their own engine oil number, each labelled.
7. A hard-use-only part never shows a dash.
8. By distance shows every part of the car once.
9. No frame code, id or system word on any screen.
10. Add for everyone, one model, one engine and one version each save and show at the right level.
11. A car maker's number can't be saved without a manual, page and hard-driving answer; the reason is shown.
12. Upload a manual from the form and come back: nothing typed is lost.
13. Retire always asks first; Cancel changes nothing.
14. Support saves a change to a live schedule → it waits in Review; the owner approves → it's live; turns it down → a reason is needed.
15. Keep one of a pair → the other is gone from every list and count.
16. An analyst sees no change button anywhere, and the server refuses a change.
17. Hard use: only the owner can edit; a change shows in Changes with who and when.
18. Back, reload and a copied link return to the same tab, car, part and filters.
19. Every one of these also works on the phone.
20. Manuals, Jobs and Supplies still do everything they did (their existing checks pass).
21. Light and dark, at phone, tablet and desktop sizes, pass the screen checker with icons on.

## 11. Removed, merged and why
| What | Why |
|---|---|
| Info box, 3 help cards, foot note | explain what the screen now shows by itself |
| "Where numbers come from" bars | the source is on every row and in Filters |
| Preview a car pop-up | became the By car page |
| "Add schedule for this part" ×4 on the part page | one Add button; the form asks which cars |
| "This schedule is a draft" box | nothing opens it |
| Service menu label "Maintenance templates" | "Service schedules", everywhere it appears |
| Unused history load and fleet-car counts | never shown |

**Improved:** by-distance view · hard use shown as sooner / same · part picker with search and pictures in place of a 313-line drop-down · one sheet per schedule · phone editing.

## 12. Out of scope
New schedule numbers, reading more manuals, Fleet's and Driver's own maintenance screens, the look inside Manuals, Jobs and Supplies.

## 13. Build order
1. **Data and server:** two functions, the four call changes, tests against `mm_pick_part_rule`.
2. **Kit:** Places' look moved to a shared Dominion look, 23 part pictures + 14 area pictures, tab row.
3. **Schedules:** By car, By part, car page, part page, sheet, filters.
4. **Changing things:** add, edit, check, retire, hard use.
5. **Review and History.**
6. **Tabs on Manuals, Jobs, Supplies; Vehicles' Service schedule tab.**
7. **Checks:** scenario scripts, side-by-side, code review, sweep.

## 14. Drawings check (Phase 5, 25 Dec 2026)
**Approved exports** (owner's PC): `Downloads/stitch_roam_dominion_service_schedules DESKTOP/` (27 of 27) and `Downloads/stitch_dominion_service_schedules/` (35 of 35). No redraw needed: every layout is right, the slips below are content.

| Slip | Where | Fix in the build |
|---|---|---|
| A bottom menu (Schedules, Manuals, Jobs…) | phone 25, 28, 31–33, 35 | Drop. The tab pills are the menu |
| Invented tabs: Overview, Inspections, Reminders, By interval, By model | phone 25, 28, 31, 32, 35, web 27 | Drop. Always the six real tabs, By car / By part |
| Plate, VIN and fleet number search | web 27 | Drop. Catalogue cars only |
| Invented counts 142 / 12 / 4, "Due within 30 days", "Good", "Due soon", oil grade, last serviced | web 26, dimmed backgrounds | Drop |
| Version and "Fleet" foot notes in the side menu | most web | Drop. Dominion's own menu stays |
| Grey or red line icons, and photos, for things | about half | Colour pictures everywhere (icon list in the prompts) |
| Oil drum, stop sign, spray bottle standing in for oil, brakes, coolant | web 12, 13, 19, 22 | The drawn part pictures |
| Offline and Same cars twice in red | web 27, phone 25, 35 | Amber |
| Title above the tabs in some, below in others | web | One order everywhere, the same as Places and Maps |
| Switches drawn four ways | all | One switch style |
| Serif font | web 18 | Plus Jakarta Sans and Inter |
| Card repeats the title "Service schedule" / "Toyota Roomy" | phone 7 | Title in the top bar only |
| Pinned button drawn mid-page | phone 6 | Pinned at the bottom |
| Distance bubbles wrap "100,000 km" onto two lines | web 5 | One line |
| "Turn down" filled pink | phone 27 | White with a rose border |

### Build checklist
| Drawing | Screen | Status |
|---|---|---|
| Web 1 | Schedules: by car | Built |
| Web 2 | Schedules: by part | Built |
| Web 3 | Pick a car | Built |
| Web 4 | A car's schedule | Built |
| Web 5 | A car's schedule by distance | Built |
| Web 6 | A car's schedule in hard use | Built |
| Web 7 | A part | Built |
| Web 8 | A part with no schedule yet | Built |
| Web 9 | One schedule | Built |
| Web 10 | Add a schedule | Built |
| Web 11 | Choose a part | Built |
| Web 12 | Add: no book for this model | Built |
| Web 13 | Add: something is missing | Built |
| Web 14 | Edit a schedule for every car | Built |
| Web 15 | Check before saving | Built |
| Web 16 | Retire a schedule | Built |
| Web 17 | Filters | Built |
| Web 18 | Hard use rule | Built |
| Web 19 | Review: two for the same cars | Built |
| Web 20 | Review: waiting for approval | Built |
| Web 21 | Turn down a request | Built |
| Web 22 | History | Built |
| Web 23 | Loading | Built |
| Web 24 | Nothing waiting | Built |
| Web 25 | Couldn't load | Built |
| Web 26 | No match | Built |
| Web 27 | Offline | Built |
| Phone 1 | Schedules: by car | Built |
| Phone 2 | Schedules: by part | Built |
| Phone 3 | Search | Built |
| Phone 4 | Pick a car: model | Built |
| Phone 5 | Pick a car: version | Built |
| Phone 6 | A car's schedule | Built |
| Phone 7 | By distance | Built |
| Phone 8 | Hard use | Built |
| Phone 9 | A car: more actions | Built |
| Phone 10 | A part | Built |
| Phone 11 | A part with no schedule yet | Built |
| Phone 12 | One schedule | Built |
| Phone 13 | One schedule: more actions | Built |
| Phone 14 | Add: which part | Built |
| Phone 15 | Add: which cars | Built |
| Phone 16 | Add: how often | Built |
| Phone 17 | Add: where from | Built |
| Phone 18 | Add: no book | Built |
| Phone 19 | Add: something is missing | Built |
| Phone 20 | Check before saving | Built |
| Phone 21 | Edit a schedule | Built |
| Phone 22 | Retire a schedule | Built |
| Phone 23 | Filters | Built |
| Phone 24 | Hard use rule | Built |
| Phone 25 | Review | Built |
| Phone 26 | Review: which one is right | Built |
| Phone 27 | Review: a request | Built |
| Phone 28 | History | Built |
| Phone 29 | History: one change | Built |
| Phone 30 | History: filters | Built |
| Phone 31 | Loading | Built |
| Phone 32 | Nothing waiting | Built |
| Phone 33 | Couldn't load | Built |
| Phone 34 | No match | Built |
| Phone 35 | Offline | Built |
