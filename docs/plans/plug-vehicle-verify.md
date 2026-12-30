# Roam Plug: know exactly which car it is

START HERE. This plan wins over the two DSH reports beside it (`plug-vehicle-verify-second-opinion.md`, `plug-vehicle-verify-review-2.md`) wherever they differ.

**Where we stopped (30 Dec 2026):** slices 0 to 6 are built and checked on this branch, on the test copy. Nothing committed or live. **Next:** the owner tries it, then it all goes live together. The new Roam Plug phone build and the Play answers come at the same time.

**30 Dec, after the owner tried it ("it works just fine, carry on"):** Home named the wrong next service (a coolant flush 79,000 km off before oil at 4,000 km). `service_plan.ts` now puts first the job that comes round first. The branch holds main up to #297. All checks pass. Still to do: commit, then everything goes live together on the owner's word.
- Slice 0: the rule run over 1,175 Japanese cars and every year each was made: 81% find the right car, none a wrong one that is in our list, the rest "not sure". If the true version is missing from our list, 12% would land on another one, which the label or a lookup corrects.
- Slice 1: `20261230172659_plug_match_by_frame_code.sql` (code table, codes kept in step with each car, one car or none) and the engine size read from the papers. Tests: `supabase/tests/plug_vehicle_checks.sql`, `my_vehicle.test.ts`, `e2e/plugroad-mine.spec.ts`.
- Slice 2: `20261230175247_plug_waiting_cars.sql` (one job for each different car, who waits on it, the answers) and `plug_waiting_routes.ts` (Dominion: the list, one car with its choices, "It's this car", "New version", "Check again", turn down a code). "Your car is ready" goes out at once, and again each morning if it didn't. Tests: `supabase/tests/plug_waiting_checks.sql`, `plug_waiting_routes.test.ts`, the full round trip in `e2e/plugroad-mine.spec.ts`.
- An answer never links a car by itself: it saves the code, then section 4 checks every waiting vehicle. If two cars still fit, the answer is refused until a label settles it (slice 3).
- A 17-character VIN: Dominion's answer keeps its first 8 characters, and after that it matches only when the engine size is on the papers and agrees.
- Dominion's Vehicles tab already lists these cars, but its answer buttons come with slice 4. So **slices 1 and 2 go live together with slice 4's Dominion screens**, or people would wait with nobody able to answer.
- Going live: the four database files first, in order, then the server, then the app and the privacy page.
- Slice 3, label codes: a code checked on a joined copy speaks for the kept car. `match_cars` shows how.
- Slice 3: `20261230181239_plug_id_label.sql`, `vehicle_label.ts` (reading), `clean_photo.ts` (hidden details off PNG, WebP and iPhone photos; one it can't open is refused). Dominion's server has the label's words, its photo by a short link, and "Ask for a clearer photo". Tests: `plug_label_checks.sql`, `vehicle_label.test.ts`, the label round trip in `e2e/plugroad-mine.spec.ts`.
- Added while building: a label state `no_code` (read, but this maker prints no version; never asked again). One wrong character in the frame number means "we couldn't read it", not "another car". The car's own number read as its model code is refused, so no serial number reaches Dominion. The first "Finish setting up" alert goes out the next morning, the second a week later.
- Slice 5, server: `20261230*_plug_parts_need_proof.sql`. With the label, a part fits only when it is listed (or number-matched) for that very version. Without it, only when we list two versions or more and each has it. Anything else says "Ask the shop if it fits". The shared parts list lends a part from one version to the others with the same chassis code; Roam Plug no longer trusts that. **Roam Fleet and Dominion still use the shared list as it is.**
- Slice 4, all 13 drawings. Roam Plug phone: 1 Scan your ID label, 2 Where to look, 3 This label is from another car (`Label.tsx`); 4 Which plate is on your car (`AddVehicle.tsx`); 5 Home, label still to do (`Home.tsx`); 6 Vehicle being set up (`Vehicle.tsx`); 7 Front brake pads (`Part.tsx`). Dominion desktop and phone: Which car is this, Save this code, New version (`research-engine/plug-car/`). Tests: `e2e/plugroad-mine.spec.ts`, `e2e/dominion-plug-car.spec.ts` (`playwright.dominion-plug-car.config.ts`).
- Different from the drawings on purpose: no Drive on the plate (labels don't print it), so Fuel and Frame are shown; the gearbox is the label's own code; New version also asks for Fuel and Model, and for the frame code when the car has a 17-character VIN.

**Settled for now (30 Dec 2026): build as written, with room for a chassis number lookup.** No lookup we may use exists yet, so everyone is asked for the label. If one is agreed later it goes in front of the label step. The owner showed that Amayama turns the chassis number alone into the exact version: their C-HR came back with the same model code, engine, colour and trim codes as its ID label, plus grade S and the month it was built. So the papers can be enough when we have a lookup. The number holds no version itself; the site looks the car up in catalogue records.
- If we get a permitted lookup: papers, lookup, and the label only when the lookup finds nothing or disagrees (the owner decides whether everyone is still asked). Its answer counts as proof of the version, saved as `known_by = lookup`, and each code it gives fills `vehicle_catalog_code`.
- If not: this plan stands as written.
- Amayama: the owner's "API keys" page (seen 30 Dec) lists orders only: the order list and one order. No chassis lookup on it. The owner can ask them by email. Its site blocks robots, and no public API was found. Never scrape it.
- parts-catalogs.com: from EUR 229 a month for 1,000 cars, says it searches by VIN or frame; Japanese brands and returned fields not confirmed.
- An Apify tool does Japanese chassis numbers at about 2 US cents each, but copies another website and says it finds 53 to 65%. Not used.
- Also checked 30 Dec: automotivedataset.com says it takes Japanese chassis numbers but shows no version fields, price or company details (worth one email). API Ninjas takes them, but its page shows no model code or grade for them. GlobalVIN is auction history. Vincario's "JDM" page is about a French brand. CarVX forbids storing its results.
- Serial number ranges of our own could give the month built, not the version: versions are built mixed together.
- Any lookup sends a chassis number to another company, so the privacy page must say so.
- Slice 0 and the code table are needed either way.

## 1. Goal
A person scans two papers and the ID label on their car, and Roam knows the exact car and version. They are never asked to pick one.

## 2. Decided by the owner
1. Both papers are mandatory: reminders now, renewals later.
2. Everyone is asked for a photo of the maker's ID label, after the two papers. They can do it later or say they can't find it, and the car is still added. Trim matters because parts differ.
3. Nobody picks a version.
4. No fuel before both papers.
5. Two people may add the same car.
6. Screens never mention our database or what it lacks.

## 3. What is wrong today (proved on live, 30 Dec)
| # | Problem | Proof |
|---|---|---|
| 1 | A chassis we can't match falls back to cars with no code, so wrong cars are offered | `explorer.match_cars` rank 3; GP51234567 gives three wrong Fits |
| 2 | Papers print no dash, and then codes under 4 characters never match | 1,008 of 3,136 cars |
| 3 | Toyota body letters block the match | saved ZRR80G; Toyota's recall pages list type DBA-ZRR80G with frames ZRR80-0055660 on, and NCP51V cars as NCP51-0319598 on |
| 4 | The screen asks "Which one is your car?" | `AddVehicle.tsx`, step `car` |
| 5 | "We're adding your car" goes nowhere | `explorer.pending_catalog_request` is written by `add_vehicle` and read by nothing |
| 6 | Model, engine size and hybrid are not used | `match_cars` arguments |
| 7 | Useful paper details are dropped | `readFields()` in `vehicle_papers.ts` |
| 8 | Typed details look the same as scanned ones | both `*_scanned_at` are always stamped |
| 9 | Hidden photo details (place, time) are removed from JPEG only | `my_vehicle.ts`, `/vehicle-papers/read` |
| 10 | The doubles check misses pairs with different years | the C-HR pair is not in `catalog_doubles()` |

## 4. The matching rule
**One rule above all: a wrong car is worse than no car.** Anything unclear is Being set up, and the label settles it.

1. Clean the chassis: capitals, no spaces. Keep the dash when there is one. In the serial part only, read the letter O as 0 and I as 1.
2. A 17-character VIN goes to step 9.
3. Compare with each car's **frame code** (section 10), never `chassis_code` directly. The rest must be all digits, in the length that make uses (Honda 7, Nissan 6, others 6 or 7 until proved). If two frame codes both fit, it is not a match.
4. A frame code is stored for each car **with its source**. It is never worked out from the make while matching. Toyota type ZRR80G has frame ZRR80, but a Toyota-badged Roomy, Passo, Raize or Rush is built by Daihatsu and keeps its letter (M900A, M700A, A200A, J210E).
5. The make and model must agree. "CHR HYBRID" is C-HR plus the word Hybrid. A family word is not a model: if the paper says "Corolla" and the same frame code also belongs to an Axio or a Fielder, it is not a match.
6. Engine size (within 60 cc), fuel and hybrid rule a car out only when **both sides are known and disagree**. A blank never rules a car out.
7. Year rules a car out only when the car was first made **after** the paper's year. A car that stopped being made earlier stays in, because the paper may show the year it was first registered.
8. Rows that are the same car (same frame code, engine, gearbox, drive, body, all known) count as one. One left: Car known. None or several: Being set up.
9. VIN: match only a pattern Dominion has confirmed for that make. At launch most of these cars stay Being set up.
10. **Never** fall back to cars with no code.
11. A match is the car, not the version. No version is shown or saved unless the label proved it.
12. The server decides. A car id sent by a phone is accepted only if it is the server's own answer.

Tried read-only on live before steps 5 to 7 were tightened: E12, GP5, GK3, T32, RU1, NCP165, ZRR80 and ZYX10, no dash. Six gave one car, Note E12 two real engines, C-HR its double. Across 1,695 cars with a usable code, 77% ended in one row. The tighter rule will leave more cars waiting for the label; slice 0 measures it again.

## 5. The tag
- **Everyone is asked for it** (owner, 30 Dec), as the step after the two papers. Why: trim changes parts (in our own list, 43 of the 96 cars that have several trims with the same engine, gearbox and drive differ in tyres, brakes or suspension), the papers never show it, and one match in our list doesn't prove it.
- One photo, with a picture of where to look for that make.
- The full model code decides the version, but only a code marked **confirmed** in section 10. Today's `full_model_code` column can't be trusted for this: 130 codes cover more than one engine (Kia "Optima", Suzuki "LY", Nissan DBA-E12-XCVT).
- Labels without a model code (many European, American and Korean cars): keep the VIN. The car stays Car known or Being set up. We promise no version for these at launch.
- Read: full model code, engine code, cc, frame number, gearbox code, colour and trim codes. Nothing else.
- The frame number must match the papers. If not: "That tag is from another car", try again or carry on without it.
- Find the frame code inside the model code; never count dashes (DAA-ZYX10-AHXNB-A has four parts).
- "I can't find it" and two unreadable tries both carry on. The car is added.
- Limits: 5 label reads an hour and 10 a day for each person. The whole-app limit goes from 500 to 1,500 reads a day, because each new car now needs three. Failed reads count. Dominion is warned at 70%.
- One person's label never changes the catalogue by itself. Dominion confirms a code once, and every later label with that code matches by itself.
- **The label photo** is kept privately only while Dominion has to look at it, and deleted at the decision or after 30 days, whichever is first. A label matched straight away is never stored. It has no owner details on it. The papers' photos are still never kept.

### Can't take it right now (owner, 30 Dec)
1. The tag screen has three ways on: **Take a photo**, **Do it later**, **I can't find it**.
2. Do it later: they carry on to the odometer and the car is added as Car known or Being set up, whichever the papers gave. Fuel, papers, reminders and the service log all work.
3. The Vehicle page and Home's vehicle card show one row, **Finish setting up your car**, which opens the camera screen. Nothing is scanned again: the paper details are already on the vehicle.
4. Two alerts at most, the next day and a week later. After that only the row stays. Alerts follow the person's own alert settings.
5. A car the papers did not settle goes to Dominion straight away. Dominion can make it Car known from the papers; only a label makes it Fully known, so the row stays until then.
6. I can't find it: same, but no alerts. The row stays in case they find it.
7. A closed app or lost signal at this step keeps everything, and Do it later works once the signal is back.
8. A label that settles the car closes its open request and stops the alerts. If Dominion settles it first, the row stays until the label comes.
9. All of this is saved on the server, so a new phone or signing back in shows the same row. Removing the car deletes the label details, its photo, its link and its alerts.
10. The words on screen are "the ID label on your car", never "tag", "trim" or "chassis plate".

## 6. What a vehicle can be
| State | When | What works |
|---|---|---|
| **Fully known** | the label's model code is matched | everything, and parts that depend on the version |
| **Car known** | one car from the papers, no label yet | its own service plan **only where the manual backs it**, otherwise the general one, called that. Parts proved to be the same on every version. Tyres, brakes, lights, body and other parts that differ say "Add your car's ID label to check this fits" |
| **Being set up** | added, not matched yet | fuel, papers, reminders, service log, general service plan |

If the chassis was typed because neither paper could be read, the car stays Being set up until the label or Dominion confirms it.

## 7. The waiting list
- One list in Dominion: Pending catalog, Vehicles, with a "Roam Plug" mark. That screen reads **research jobs** (`catalog_research_job`), not `vehicle_catalog_pending_requests` as this plan first said. The Fleet table is left alone.
- One job for each different car, and a link to every waiting vehicle. The old `explorer.pending_catalog_request` is retired (it is empty).
- A Roam Plug job starts at "needs review". It does not run paid research by itself.
- Dominion has three answers: **It's this car**, **New version**, **Ask for a clearer photo**.
- On an answer, every linked vehicle is checked again with section 4 and linked only if it fits. The person gets "Your car is ready".
- A car the papers did not settle goes to the list even with no label. A car that is already Car known goes only when its label has a code we don't hold.
- Confirming a label saves the code only. It never writes specs or parts. A new version starts with its specs marked "needs checking".
- Staff see the car details, the label and how many people are waiting. Never the name, email, phone or plate.
- **Owner's label only** is a source too, but one label proves nothing about a car already in the list: the code is kept "to be checked" and nobody's car changes. A new version made from the label is that label, so it counts.
- "Find another car" searches every car of that make. The server still refuses one that doesn't fit.
- After an answer, **Undo** hides the code it saved and checks everyone again.
- A code confirmed by mistake is hidden, not deleted, and every vehicle it settled is checked again.

## 8. Papers
- Keep: engine size, seats, body, issue dates, certificate, control, MVID and LA numbers, and for each field whether it was read or typed.
- Never keep: owner's name, address, TRN, or any picture.
- Different chassis numbers: stop. Different plates: show both and ask which is on the car now. That one is saved.
- **Unreadable paper:** after two tries they type what is printed. It still has to be the right kind of paper. A typed chassis is always Being set up until the label or Dominion confirms it. Fuel opens once both papers are in, read or typed.
- A renewed paper with the same chassis updates the same vehicle, plate included. A different chassis is a different car: remove and add.
- Remove hidden photo details from every photo type before it is sent for reading.
- Removing the vehicle or account wipes the new details too; the data download includes them.
- Before go-live: privacy page and Play Data safety answers.
- Remove the old "typed before 27 December" exception; no such vehicle exists.

## 9. Adding a car, step by step
Fitness, Registration, ID label, Odometer. The papers are matched after the second scan; the label is matched when it comes, now or later. The label screen is the same for everyone and never says whether we already know the car.

Known limit: the label gives the exact version only when our list holds that model code. Only 992 of 3,136 cars have a full model code (98 of 682 Toyotas), and the owner's own C-HR code is not among them. Until the codes are filled in, many labels go to Dominion first.

## 10. Data and server
All new tables are closed to phones: only the server reads and writes them. Each `REVOKE` is written per table and per function.

| Where | What |
|---|---|
| `vehicle_catalog_code` (new) | One car, many codes: `vehicle_catalog_id`, `code`, `code_type` (frame, full_model, vin_pattern), `make`, `market`, `source_kind` (manual, maker_recall, parts_catalogue, owner_label), `source_note`, `status` (confirmed, needs_check, rejected), who and when. Unique on car + type + code. A **confirmed** full model code belongs to one car per make and market; a frame code may belong to several |
| `vehicle_catalog.full_model_code` | Stays as it is for display. Its values are copied in as needs_check |
| `explorer.user_vehicle` (new columns) | `label_state` (not_asked, later, not_found, unreadable, waiting, confirmed), `label_code`, `label_engine`, `label_gearbox`, `label_colour`, `label_trim`, `label_alerts_sent`, `next_label_alert_at`, `known_by` (papers, label, dominion), `field_source` (read or typed, per field), and the paper details in section 8 |
| `catalog_research_job.origin` | Add `plug` to the allowed values. One open job per car key |
| `plug_waiting_vehicle` (new) | job + vehicle, open or closed. Removing the vehicle closes it |
| Private photo folder | Label photos waiting for Dominion. A daily job deletes any past 30 days |

| Route | Does |
|---|---|
| `POST /vehicle-papers/check` | Unchanged shape `{car, matches}`. One item or `[]`, never several, never a guess |
| `POST /vehicles` | Works out the match again itself. No match opens or joins a job. Sending it twice with the same key adds one vehicle |
| `POST /vehicle-label/read` (new) | Reads one photo. Before the car is added it goes with the paper scan ids; afterwards with the vehicle. Answers: matched, waiting, unreadable, other_car, limit |
| `POST /vehicle-label/later` (new) | Saves "later" or "not_found" |
| Dominion job answer | The three answers in section 7 |

**Older app:** keeps working. It shows "Is this your car?" or "We're adding your car", never a list, and its vehicles get the Finish setting up row once the person updates the app.

**Going live:** add the new tables and columns first, fill them, then switch the matching over. Undo is switching the matching back; nothing is dropped.

**Parts:** each fit is one of: every version, this version only, not known. Not known is the default and never says "Fits your car".


## 11. Build order
| Slice | What | Done when |
|---|---|---|
| 0 | Read-only proof: frame codes with sources, the matching rule run over the whole list | every test car below gives its answer; no wrong car; no live row changed |
| 1 | Code table, frame codes, new matching, no fallback | same tests on the test copy; the app now on phones still works |
| 2 | Waiting list to Dominion and back | two people, same car, one job, one answer, both ready; a different engine is not linked |
| 3 | Paper details, read or typed, photo cleaning, limits, label reading and `label_state` | saved, exported and wiped correctly; over the limit is refused before the paid read |
| 4 | New screens in Roam Plug and Dominion, "Which one is your car?" removed | every path run at phone size, and Dominion at both sizes |
| 5 | Parts say "add your label" unless proved the same | a part with no proof never says it fits |
| 6 | Codes filled in, privacy page, Play answers, new phone build | words match what is stored; every confirmed code has a source |

**Test cars (made-up serials):** NZE141 "Corolla" (no match) and "Corolla Axio" (Axio); M900A Roomy, M700A Passo, A200A Raize, J210E Rush (letter kept); ZRR80 with Voxy, Noah, Esquire; TRH200 Hiace; ZC33S Swift; B33W eK; DJ5FS Demio; ZC6 BRZ; GP5 and GK3 Fit; GP5 with six digits (no match); E12 Note (two engines, no match); ZRR70G Noah with a blank engine size (no match); a car registered two years after it was built; ZYX10 C-HR.

**Test paths:** DSH's list of 42 in `plug-vehicle-verify-review-2.md` (its test 36 follows section 8 here).

**Catalogue, alongside:** wider doubles check (overlapping years, one row bare), the 164 hybrids marked petrol, codes for the cars that have none, then manuals. Frame codes come from the uploaded manuals and the makers' recall pages. Full model codes come from makers' parts catalogues and confirmed labels; check a site's terms before copying in bulk. First models: Voxy/Noah, Fit, Vezel, Probox, Axio/Fielder, Note, Hiace.

## 12. Where this differs from DSH
| DSH said | Plan | Why |
|---|---|---|
| Ask for the tag only when the technical car is unclear; trim can wait | Everyone is asked, and can do it later | owner's decision: parts differ by trim |
| Never drop a body letter; ZRR80G is the frame series | Use a separate frame code | Toyota's own recall pages print ZRR80- and NCP51- frames for those cars |
| Short codes with no dash always need the tag | Match when make, model and digits agree | the papers have no dash, so every Honda and most Nissans would need a tag |
| Only cars backed by a manual can be matched | Any live car can; the manual decides the service plan | only 618 of 3,136 were verified by a manual on 29 Dec |
| Fix the catalogue before matching | Matching first | no users yet, and it removes the wrong cars at once |
| No request when there is no tag | Still sent to Dominion | otherwise the person waits for ever |
| Crop the owner's details off first; two-week watch | Left out | can't be done reliably on a phone; nothing to watch yet |

Second review: accepted almost whole. Not taken: "different-car" as a saved state (nothing is saved from a wrong label), and holding slices until every catalogue code is fixed.

Taken from the first review: no-code fallback removed, one shared list with links, read or typed for each field, photo cleaning for all types, a tag never writes the catalogue alone, tag shares the scan limits.

Sources: toyota.jp/recall/2020/0304.html, toyota.jp/recall/2019/0116_1.html
