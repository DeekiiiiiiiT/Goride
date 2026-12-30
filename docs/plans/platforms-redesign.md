# Platforms page redesign (Dominion → Vehicles → Platforms)

Job size: **Full** (redesign of a page). Copy: `C:/Roam/goride-platforms-redesign`, branch `platforms-redesign`.

## Where we stopped
- 29 Dec 2026: drawn, built, tested on test copy slot C. See the build checklist at the end for what was checked.
- **Not live.** Nothing is pushed, no SQL has run on production. Going live needs, in this order: the migration `20261230033328_platforms_sister_groups.sql` (with its logbook line in the pasted SQL only), the merge (which deploys `fleet-core` and Dominion).
- Try it: `e2e/platformsFixture.ts --leave` loads the made-up cars in the test copy.

## 1. Goal
**The owner sees which cars are the same car underneath, and joins two of them in under a minute, so a part that fits one shows for the others.**
- For: Dominion owner (changes) and staff (look only).
- Success: from the Vehicles home, open Platforms, find Suzuki Wagon R and Mazda Flair, join them with a source, and see both on one page. Under 60 seconds, no typing except the source link.

## 2. Today
Code: `apps/admin/src/components/admin/platforms/PlatformsPage.tsx` (one 58 KB file). It was missed in the Vehicles redesign and most of its old styles no longer load.

Live data, read-only, 29 Dec 2026:

| What | Number |
|---|---|
| Platforms (without the 2 family records) | 1,343 |
| With no car at all | 61 |
| Families (Roomy/Tank/Thor/Justy, 2WD and 4WD) | 2, holding 6 platforms |
| Other platforms with 2 or more models | 98 |
| **Sister groups to show (2 + 98)** | **100** |
| Platforms with one model and no family | 1,178 |
| Shared parts between platforms | 0 |
| Cars with no platform (763 of 764 have no frame code) | 763 |

## 3. Problems found, each with its fix

| # | Problem | Fix |
|---|---|---|
| F1 | Made-up numbers on the live page: "42 tracked platforms", "128 shared component rules", "7 pending validations", "sync latency", "Index", "Schema V2.4", "Inheritance: 100% unrestricted". Every car's engine also reads "Inline-3". | All removed. Only real counts, from the server. |
| F2 | **Add shared component opens already filled in** with Brake pads, years and a brakebook.com source nobody checked. One press on Save records a false fact. | The form opens empty. A source is always typed or pasted by a person. |
| F3 | Rows say "Avatr · 07L". Nobody can tell which car that is; the server never sends the model names. | New server read returns model names, years, cars and parts for each group. Names first, frame code small. |
| F4 | 1,178 of 1,278 rows have no sister, so the page answers its own question with noise. | Opens on **With sisters (100)**. **No sisters yet (1,178)** is the second pill. |
| F5 | A platform's details open under all 1,343 rows. | A group opens as its own page with its own link. |
| F6 | A family's page misses the family: opening Roomy never shows Thor or Justy. | The page shows every car in the family, grouped by maker. |
| F7 | Making and changing families is hidden in Parts database → All parts. | It moves here. All parts opens this page instead. |
| F8 | Removing a shared part uses a browser pop-up; changing its source uses a browser text box. | The app's own dialog and sheet. |
| F9 | A shared part's position, side, years and part type can't be corrected, only deleted. | Change opens the same form, filled with what is saved. |
| F10 | The server accepts the same shared part twice; only the page checks. Years are not checked by the server either. | The server refuses a duplicate in either direction, a wrong year range and a source that isn't a web link. |
| F11 | Taking the last body out leaves an empty family behind. | A family with fewer than 2 bodies is removed in the same step, and the confirm says so. |
| F12 | Preview and save of a family read hidden cars too. | Read the live cars view. |
| F13 | If the list fails to load the page is just blank. | Shared loading, couldn't load, no match and empty states. |
| F14 | The page also asks for the match health and the conflict list and uses neither honestly. | Both calls removed. "Needs checking" comes with each shared part. |
| F15 | 61 platforms with no car fill the list. | Not shown. They stay in the database: books and schedules point at some. |
| F16 | Old look check `AM-S3` in `e2e/parts-auto-match-stitch.spec.ts` protects the old page and its fake words. | Rewritten to the new page in the same round. |

Not a problem to fix here: the 763 cars with no platform. They have no frame code, so none can be given honestly. Data quality already counts them.

## 4. Look
- **Same look as the rest of Vehicles: Dominion Aurora** (glass, violet gradient, colour per maker), using `parts-database/kit/pdbKit.tsx`. No new theme.
- **Idea for this page: the family tree.** Each group is drawn as round circles in the makers' colours joined by a line. More circles, more sister cars. The same tree sits large at the top of the group's page.

## 5. Screens

### S1. Platforms (home) `?page=platforms`
| Part | What it does |
|---|---|
| Back to Vehicles, title "Platforms", (i) tip | Tip: "Sister cars are the same car underneath, sold under different names. A part that fits one fits the others." |
| **Make a family** (main button, owner only) | Opens S5 |
| Search | Finds by model, maker or frame code, in both pills at once. A match in the other pill shows as "2 more in No sisters yet" button |
| Pills: With sisters 100 / No sisters yet 1,178 | Switch the list. Kept in the link |
| Maker | Picks one or more makers, with search. Shows the chosen makers; clears in one tap |
| Group card (With sisters) | Tree, names, makers and years, "7 cars", "161 parts" only when there are parts, "Family" chip for families. Opens S3 |
| Row (No sisters yet) | S2. Model, maker, years, code. Opens S3 |

Order: families first, then most cars, then name. No sisters yet: maker, then model.

### S2. No sisters yet (same page, second pill)
Compact rows, loaded 60 at a time as you scroll. **Select** (owner) turns on tick circles; with 2 or more ticked, the bar shows "Make a family (2)" and opens S6 with those cars. With 1 ticked the bar says "Pick one more".

### S3. Group page, Sister cars tab `?page=platforms&platform=<id>`
| Part | What it does |
|---|---|
| Back | To the list, same pill, search and scroll place |
| Large tree, name, makers, years, cars and parts | Real counts |
| **Add cars** (main, owner) | Family: S5 for this family. No family yet: S5 with this platform already picked |
| See the source | Family's web page, new tab. Only when there is one |
| ⋯ | Rename (family, owner) · See changes (Activity log, filtered as today) · Download shared parts (only when there are some) |
| Tabs: Sister cars 7 / Shared parts 0 | S3 / S4 |
| One panel per body | Maker, code, and each model with its versions: years, engine, drive, trim, manual badge, parts count. A row opens that car in the Vehicle catalog |
| ⋯ on a body (family, owner) | Take out of this family → S8 |

Old links keep working: `platform=` with a body that is in a family opens the family and scrolls to that body.
A platform with one model and no family: one panel, and "No sister cars yet" with the Add cars button.

### S4. Group page, Shared parts tab
For parts shared with a platform that is **not** a sister.
| Part | What it does |
|---|---|
| **Add a shared part** (replaces Add cars as the main button on this tab, owner) | S7 |
| Row | Part, place, the other car, years here and there, chip Confirmed / Needs checking / Needs a source, source button |
| ⋯ (owner) | Change (S7 filled in) · Remove (confirm) |
| Empty | "No parts shared with other cars yet" and the main button |

"Needs checking" keeps today's meaning: a whole-system link with an open conflict.

### S5. Pick the cars (make a family, or add to one)
Search and tick bodies. Shows model, maker, years, code. Picked ones collect at the top as chips with ✕. A body already in another family says "In Roomy / Tank / Thor / Justy". A record that is itself a family is never offered. **Next** works from 2 bodies (1 when adding to a family).

### S6. Check and save
- Name, filled in from the models ("Wagon R / Flair"), can be changed.
- Source link, required, must be a web link. Filled with the family's own source when adding to one.
- Note, optional.
- "These become sisters": the full list after the change, new ones marked New. If a body leaves another family: "Flair leaves …" in amber, and the button reads "Move and save".
- One line: "Parts and service schedules for one will also show for the others."
- **Save family**. On failure everything typed stays and the reason shows by the button. On success S3 opens.

### S7. Shared part form (add and change)
Part type (search) · Place: Front / Rear / Anywhere · Side: Left / Right / Both / Any (only for Front or Rear, as the database requires) · Covers: This part / The whole system, with an (i) · This car (asked only when the group has 2 or more bodies) · Other car (search) · Years here, years there · Source link (required) · Note.
Live check: "Here 2016–2020, there 2014–2018". Each car is matched on its own years, so the two ranges need not meet (an older car and its successor). Years that end before they start, or a duplicate, show at the field and Save is held.

### S8. Take out of this family (confirm)
Names the car and says what stops: "Its parts stay. Parts from the other cars stop showing for it." When only one body would be left: "This family ends, because one car is left." Buttons: Keep it (secondary), Take out (danger).

### Shared set, not drawn
Loading, couldn't load, no match with Clear, empty, not allowed, the Remove shared part confirm, the ⋯ menus, Rename (one field), leaving a half-filled form ("Leave without saving?").

### Phone
Same jobs with phone parts: search behind an icon, maker in a sheet, main button fixed at the bottom, body panels as cards, S5 and S6 as full-screen steps (cars → source → check), S7 in two steps, S8 as a sheet. Tablet uses the desktop layout.

## 6. Who can do what
Unchanged. Owner: everything. Other Dominion staff: look only, change buttons are not shown. The server already refuses them; both checks get a test.

## 7. Removed, merged and why
| Gone | Why |
|---|---|
| Fake counts, Index, Schema, latency, "Active console", "View A // Overview", "Primary key", "Inheritance" | Not real (F1) |
| Matrix Graph | The same shared parts, shown a second time as boxes |
| "Inspect car" button | The whole row opens the car |
| Second "+ Add shared component" button | Same action twice |
| "Badge Twin / Primary Model / OEM Supply" | Guessed wording; every car is a sister |
| Export as JSON | Nothing calls it. CSV stays |
| Car family dialog in All parts | Moved here (F7) |
| `SisterFamiliesSection.tsx`, old styles `.platform-shared-record` in `partsDatabase.css`, unused `platforms-engines` card in `DominionHomes.tsx` | Dead after the move |

**Improved:** names instead of codes, own page per group, real family view, correctable shared parts, no pop-ups, no false starting source, works on a phone.

## 8. Data and server
One migration, no table is dropped and no car is changed.
1. `admin_sister_groups()`: one jsonb with every group: id, kind (family / platform), name, models, makers, codes, years, open-ended, cars, parts, shared parts. One set-based query (today's runs 7 small queries per platform). Live cars only. One value, so the 1,000-row cap can't cut it.
2. `admin_sister_group(id)`: family or platform; bodies, cars with parts count, shared parts for **all** its bodies including note and years.
3. `admin_save_body_family`: live cars view, web-link check, fewer than 2 bodies ends the family, rename without changing bodies. Before a family is ended, a check that no manual, schedule, spec or rule points at the family record: if one does, it refuses and names it. (28 functions read the family, so this must never orphan data.)
4. Unique rule for shared parts, same pair in either direction: **already in the database** (`platform_component_link_natural`), so nothing was added. The server now says so in plain words (409).
5. New functions: service role only, same as today.

Routes (`_fleet-server/parts_auto_match_routes.ts`): the platform list and detail use 1 and 2; the shared part create and change check duplicates, years, link and part type, and the change can edit every field and only within this group. The body-families save route stays.

What screens keep: the list for 5 minutes; saving a family or shared part refreshes the list, the group, parts and the manual counts.

## 9. Edge cases
| Situation | What happens |
|---|---|
| Link to a platform that no longer exists | "This one is gone" with Back to Platforms |
| Someone else changed the family meanwhile | The save uses what is on the server now and shows the new list; a body moved elsewhere asks "Move and save" |
| Save pressed twice, or lost signal | One family only: button is busy, and the same name and bodies again changes nothing |
| Same code, different makers (Abarth 199, Fiat 199) | Two groups. Maker always shows |
| Very long groups (Abarth 312 has 6 models) | Four circles then "+2"; names wrap to two lines |
| Years still running | "2016 on" |
| Signed out half-way | Sign in returns to the same page; a half-filled form is lost only after the warning |
| Dark mode | Designed from the kit's dark colours |

## 10. Done tests
1. The home shows 100 groups and 1,178 without sisters on live, and equals a direct count of the database.
2. No number on any screen comes from the code instead of the server.
3. Searching "noah", "nissan" and "ZRR80G" each finds the right group.
4. Opening the Toyota M900A link shows Roomy, Tank, Thor and Justy, 7 cars.
5. Making a family of Wagon R and Flair puts both on one page and moves them out of No sisters yet: 101 and 1,176.
6. The new family makes the parts of one show for the other as "sister", and taking it out stops that.
7. A family can't be saved without a real web link.
8. Moving a body from another family asks first and names that family.
9. Taking out the second-last body ends the family; if a manual or schedule points at the family it is refused with the reason.
10. The shared part form opens empty, every time.
11. The same shared part, also the other way round, is refused by the server.
12. A shared part can be fully changed and removed, with no browser pop-up.
13. Staff see no change buttons, and the server refuses them.
14. Couldn't load, empty, no match and loading show on every screen and list.
15. Back returns to the same pill, search and place.
16. The list answers in under 1 second with 30,000 made-up cars (scale check).
17. Screen checker clean at 393×852, 820×1180 and 1440×900, light and dark.

Proof: new `e2e/platforms-scenarios.spec.ts` + `playwright.platforms.config.ts`, SQL checks `supabase/tests/platforms_checks.sql`, server route tests, and a side-by-side page with the drawings. On a test copy slot, never live. The test copy needs sample families, multi-model platforms and shared parts in its seed.

## 11. Out of scope
- Guessing sister cars by itself. The owner adds them from a source.
- Merging the many frame codes of one generation (ZRR80G, ZRR80W, ZWR80G) into one platform.
- Giving the 763 cars a platform.
- Engine families.

## 12. Risks
1. **Families reach far.** 28 database functions use them, including service schedules. Saving a family changes what customers are shown. Covered by the check screen and tests 5, 6 and 9.
2. Changing `admin_save_body_family` must keep the Roomy families exactly as they are. A before-and-after check of both is part of the SQL checks.
3. The Vehicles pages share one kit. No kit change without running the parts and vehicles checks.

## Build checklist
Drawings: Stitch projects `2125695834962276549` (desktop, 8) and `656674208463914663` (phone, 11).

| Drawing | Built in |
|---|---|
| Web 1 Home, phone 1 | `PlatformsHome.tsx` |
| Web 2 No sisters yet with Select, phone 10 | `PlatformsHome.tsx` |
| Phone 2 Makers sheet | `PlatformsHome.tsx` (MakerSheet, a window on desktop) |
| Web 3 Group, Sister cars, phone 3 | `GroupPage.tsx` |
| Web 4 Group, Shared parts, phone 4 | `GroupPage.tsx` |
| Web 5 Pick the cars, phone 5 | `FamilyForm.tsx`, `CarPicker.tsx` |
| Web 6 Check and save, phone 6 and 7 | `FamilyForm.tsx` |
| Web 7 Shared part form, phone 8 and 9 | `SharedPartForm.tsx` |
| Web 8 Take out, phone 11 | `GroupPage.tsx` (TakeOut) |
| Not drawn: loading, could not load, empty, gone, rename, remove, leave question | shared kit and `platformsKit.tsx` |

**Where the build differs from the drawings, on purpose:** tap targets are 48px on phones and 44px elsewhere; tree lines touch the circles; years never sit under the status; chosen pills are solid violet; in Select mode the whole row ticks and has no arrow; "No manual yet" shows on the phone too; one Family icon; text the drawings made up is left out; a chosen place comes before a side, because the database needs a place for a side.

**Also fixed:** in dark mode the whole of Dominion had a grey edge around each page (`AdminLayout.tsx`).

Scenarios: `e2e/platforms-scenarios.spec.ts` with `playwright.platforms.config.ts` (phone 393 × 852, tablet 820 × 1180, desktop 1440 × 900, light and dark).

**Results, 29 Dec 2026 (test copy slot C):** 24 of 24 scenarios pass at each of the three sizes. 40 database checks, 1,177 Dominion unit tests, 54 vehicle page checks and 170 parts page checks pass. Two independent reviews: every finding fixed (years of two cars need not meet; only the owner can save a family; ⋯ menu above the next card; one Back after Add cars; and smaller ones).
