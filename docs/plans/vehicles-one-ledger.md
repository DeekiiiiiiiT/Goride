# Vehicles: one ledger for every part of the section (final plan)

29 Dec 2026. My first plan, checked against `vehicles-one-ledger-second-opinion.md`, then both checked against the live database. Built and tested on the test copy the same day, NOT live (see Status). This file wins where the two differ.

## Status (29 Dec, evening)
- Steps 1 to 7 are built: migrations 20261230003058, 20261230003800, 20261230004003, routes `vehicle_ledger_routes.ts`, badge `ManualBadge.tsx` in every module. The owner said yes to hiding the 43 and keeping the 14. Waiting for "put it live".
- Proof: SQL checks `supabase/tests/vehicles_one_ledger_checks.sql`; screens `playwright.vehicles-ledger.config.ts`, 54 of 54 (phone, tablet, computer). The final rule run read-only on live gives 618 verified, 43 hidden, 14 kept.
- Code review found 5 database problems (a removed car coming back, an undone approval staying locked, a returning car without its figures, a join missing a fact, a proven spec left unchecked). All fixed, each with its own check.
- Before live: the three migrations fit the live functions (read-only check). Run them in order, each with its logbook line.
- Step 8 (remove old columns) comes later, after a backup.

Corrected while building:
- "201 cars show a different fuel grade" was mostly wording (87 against "Regular"). About 5 to 8 really differ.
- The 430 look-alikes are really 26 doubles once body and engine are compared: 22 hybrids also saved as petrol, 4 Pixis Van. None has parts. They wait in Data quality for a person: Join, Different, Undo.
- 763 of the 764 cars with no platform have no frame code, so no platform can be given honestly. Data quality counts them.
- The Vehicles score in Data quality will fall to about 19%, because it now counts cars a manual backs.
- A manual's fact can't be typed over, on the car form or in the specs editor. It is corrected in Manuals.

## Owner's rules
1. All Vehicles modules work from one ledger.
2. A maker's manual is the truth.
3. Once a make + model has a manual, its cars that no manual backs give way.
4. CSV cars of models with no manual stay for now.
5. "Verified by manual" shows everywhere, parts section included.

## The design
Manual -> evidence row -> car -> everything else.

| Thing | Owner table | Rule |
|---|---|---|
| Car | `vehicle_catalog` | One row per version. No split into make/model/generation tables |
| Which cars a manual row covers | `maintenance_manual_spec_row_car` (new) | Replaces the `version_ids` list, so the database protects it |
| Spec facts | `catalog_spec_value` | The only place. Ten fields are also on the car today: fuel_grade, tire_size, front/rear_tire_size, front/rear_brake_type, bolt_pattern, engine_oil_capacity_l, coolant_capacity_l, fuel_tank_capacity. Those become read-only, then go |
| Verified badge | Worked out by one fast database view from checked manuals | Not a saved flag, so it cannot go stale |
| Cars to show | One shared "live cars" view (new) | Every list and picker reads it, so hidden cars are hidden everywhere |
| Fits this car | `part_listing` | Part group + exact car |
| Part picture | `part_picture` | Part group |
| Car picture | `vehicle_picture` | The look (model, generation, body, facelift, colour). Leave as is |
| Schedule rule | `maintenance_task_templates` | Narrowest scope that changes the interval |
| Work after a manual changes | `catalog_sync_job` (new) | Safe to retry |
| Counts | One database function | Used by home, sidebar, Pending and Data quality |

## Taken from the second opinion (checked, correct)
- Never hard-delete a car: 21 of the 33 links to a car delete their rows with it, including specs, part fits, drawings and tyres.
- Specs owned in one place, no second editable copy.
- Badge worked out, not saved.
- Approval is a short step plus a worker that can retry, not one giant transaction.
- Real database link for `fleet.vehicles`.
- 27 empty platforms, not 25 (2 of them are parents of other platforms).

## Where this plan differs from it
- **Hiding is not safe yet.** 34 server files read `vehicle_catalog` without mentioning retired cars. Some only look up one car by ID, but lists and pickers could still show hidden cars. The live cars view comes before anything is hidden. The second opinion missed this.
- **"305 facts would be lost" is overstated.** 301 are unchecked values. The other 4 are maker facts sitting on the wrong car: the C-HR ZYX20 (2023) holds figures from the C-HR ZYX10 book. Clear them.
- **Leave both history logs.** `dominion_audit_log` holds the manual decisions and their reasons. Merging the logs is risk with no gain now.
- **Do not move Fleet schedule tables now.** It touches live Fleet and Driver and fixes nothing here. Separate job, later.
- **The 57 are neither "delete all" nor "keep all".** See below.

## The 57 cars
- **14 stay for now.** A maker's book prints their frame code, so the car is real, only its years are missing a manual: RAV4 ACA31W, Yaris SCP90 x2 / KSP130 / NSP130 / NHP130, Noah ZRR70G, Voxy ZRR70G, Corolla NZE141 / ZRE142, Corolla Axio NZE141, Corolla Fielder NZE141G, Vitz KSP90, Coaster XZB50. Marked "No manual for these years".
- **43 are hidden** from every module, kept in the database, can be brought back. None has parts or a fleet link. If a manual later covers one, it comes back by itself.
- Same rule for every future manual. A car with parts or a fleet link goes to a person, never hidden by itself.

## Build order
| Step | What | Proof before moving on | Way back |
|---|---|---|---|
| 1. Safety | Delete guard, no cascade on master data, `mm_remove_book_cars` hides instead of deletes, real Fleet link, live cars view used by every list and picker | Deleting a linked car is refused; a hidden car shows nowhere; both fleet cars resolve | Restore old function and links |
| 2. Badge | Coverage table and view; badge and filter in every module | Still 618 backed; same badge on every screen; only checked owner's manuals count | Drop view and table |
| 3. Placeholders | Preview, hide the 43, mark the 14, clear the 4 wrong C-HR facts | List matches; models with no manual untouched | Set back to active |
| 4. One fact, one place | Stop writes to the ten car fields, fill gaps manual first, switch readers, fix build dates from books | Fuel and tyre mismatch = 0 | Old columns kept until the last step |
| 5. Approval worker | Approve, change or withdraw a manual -> cars, facts, badge, placeholders and to-do lists follow | Break it halfway: job retries, no half-done badge | Switch back to old route |
| 6. Loose ends | Platforms for the 764; look-alikes reviewed by a person (430 cars share make, model, frame code, engine, drive, gearbox and years; body type not compared); rule to stop new duplicates | Duplicate refused, real body difference allowed | Merges can be undone |
| 7. Numbers and home | One count function, honest Data quality, Manuals first on Vehicles home, faded names fixed | Every number equal everywhere | Old functions kept |
| 8. Clean-up, last | Remove the old columns and list | Fresh backup and tested restore | Restore from backup |

All tested on the test copy first, code review before each go-live, small migrations, work in batches.
