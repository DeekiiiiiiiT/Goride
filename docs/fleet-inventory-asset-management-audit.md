# Fleet Inventory — Blueprint

**Rev 56 · 8 Nov 2026 · LIVE; CI inventory tests red (T-01)** (commit `937efea1`, fleet-core v242). Follows [the playbook](how-we-build-playbook.md). This is the only plan file for this section. Rev 1–50 are in git history (Rev 50 = the full system, live 5 Nov, commit `e204225b`).
**Scope:** Fleet → Vehicle Operations → Inventory; Roam Driver → My car kit. Admin is out of scope.

## Goal

> **The fleet owner can see every piece of equipment, which car it's in or who has it, its condition and repairs, and its full history; what each car is missing; and what it cost. The driver can report a missing or broken item from their phone.**

On 5 Nov the owner cut the extras (purchasing, counts, device tracking). Per-unit tracking stays, because it's the main point of fleet inventory: if a jack moves from one car to another, the owner sees it in that jack's history.

## What stays and what goes

| Keep | Remove completely (screens, buttons, server routes, database, switches) |
|---|---|
| **Overview:** stock value, low/out of stock, cars with a full kit, needs action, kit completeness, and equipment in repair / faulty / lost | **Purchasing** tab, purchase orders, vendors, requisitions, reorder rules, "Suggested to buy", procurement cap |
| **Stock:** items, how many are in the store, cost per item, Receive, Issue | **Counts** tab, count sessions, count accuracy |
| **Vehicle kits:** what each car should carry, the kit editor, what's missing | **Device tracking** on equipment: IMEI, firmware, online/offline signal (`last_heartbeat_at`, `device_health`), provider, external device ID, GPS, car-computer (`obd_snapshot`) data, diagnostics, `inv_asset_diagnostic`, `inventory_telematics_provider.ts`, "Devices needing attention" |
| **Assets (one-by-one equipment):** each unit's tag/serial, cost, where it is (store or which car), who has it (custody), condition (`in_store`, `installed`, `in_repair`, `faulty`, `lost`, `retired`, `disposed`), next check date (for example, fire extinguisher expiry), and a **history timeline**: moved to car X, given to driver Y, marked faulty, sent for repair, repaired — each with who, when, a note and photos | **Insurance fields** on equipment (`insurance_policy_ref`, `insurer_name`) and `warranty_ends_on` |
| **Move between cars:** a "Move to another car" action on a unit, recorded in its history and in Movements | **Approvals** (a write-off just needs a reason), reservations, QR printing, scanner pairing, bins/shelf positions |
| **Movements:** the log of items in and out, with who did it, plus reversal | **Phase switches 4–8** and the phase-gate code/banner ("This part of Inventory isn't switched on yet"). Everything that stays is simply on |
| **Alerts:** missing items, driver reports, low stock, equipment faulty or lost, next check due | Overview cards for removed parts ("Open purchase orders", "Devices needing attention") |
| **Driver "My car kit":** see the kit, report missing/broken with a photo (this becomes a history entry on that unit), weekly "it's all there" | |
| **Rush kit check:** stays as is, switched off | |

**Under the hood, unchanged:** the movement ledger, item costs and the nightly "all stock numbers add up" check. They already work, and rebuilding money logic isn't part of this.

## 3 Dec 2026 — 3 tabs, car-to-kit picker (Rev 57)

- **Tabs:** Overview · Stock · Vehicle kits. Alerts sit in Overview (Needs action + All alerts), Assets is Stock → Serial-numbered, Movements is the History button. Old `?tab=` links still open.
- **Added:** "Which kit each car carries" on Vehicle kits (`InKitAssignPanel.tsx`, `GET /kits/vehicles`, `PUT /kits/vehicles/:vehicleId`, `fleet.inv_set_vehicle_kit`); new cars join the `is_default` kit by trigger `vehicles_join_default_kit`; Add item on Stock; blank item code is made from the name (`suggestSku`).
- **Removed:** Kit compare (`GapKitCompare`), Export Spec (PDF) button, "Assigned to me" in All alerts. The server routes `/kits/compare` and `/kits/spec.pdf` are still there, unused.
- **Fixed:** phone tabs switch the view and show real cars (no typed-in plates or "1 unit"); "Recently done" date reads "3 Dec, 2:30 PM"; New item has no Archive button.
- **Server LIVE 3 Dec ~19:55 UTC:** fleet-core deployed from `C:/Roam/Goride-bu25-deploy` (the copy that matched live fleet-core v390) plus only `inventory_controller_extended.ts`. Smoke passed; the panel lists 3 cars (5404LK has no kit).
- **Deployed but NOT on main:** `supabase/functions/_fleet-server/inventory_controller_extended.ts` (kit routes). A deploy of fleet-core from main undoes it.
- **SQL LIVE 3 Dec ~20:00 UTC:** owner pasted `docs/inventory_vehicle_kit_assign_LIVE_apply.sql` (migration `20261203194019`, logbook row in). Tested: 5404LK put on "Rideshare car kit" from the panel → 3 rows in `fleet.vehicle_kit`, Overview → Needs action shows "5404LK is missing its whole kit" with Issue kit. The Fleet screens are on the local branch only (not on roamfleet.co).

## 3 Dec 2026 — owner builds and deletes own kits (Rev 58)

- **Why the kit was premade:** "Rideshare car kit" (`RIDESHARE-DEFAULT`) was made by the 1 Nov data move (`fleet.r5_migrate_equipment_and_kits`). Nothing re-creates it (no trigger, no cron).
- **Built (local):** Edit kit → "Your kits" picker (every kit, main kit marked) replaces the Rideshare/Delivery/Executive buttons; kit name is editable with Save name; Delete kit with an in-page warning (cars on it go to "No kit"; stock and items in cars untouched). The first kit made when there is no main kit becomes the main kit.
- **Server LIVE 3 Dec ~20:20 UTC** (fleet-core from `C:/Roam/Goride-bu25-deploy` + `inventory_controller_extended.ts` only; not on main). SQL pasted (logbook row in). Tested 3 Dec: made "Test kit" → renamed → Delete warning → deleted; only "Rideshare car kit" (main, 3 cars) remains. Fixed (local): the editor's "Cars on this kit" card and the "move cars" note now list only cars on the picked kit (matched by `kit_code`); checked with a throwaway kit (0 cars) and Rideshare (3). `PATCH /kits/templates/:id` (rename), `DELETE /kits/templates/:id` → `fleet.inv_delete_kit_template` (migration `20261203200804`, paste file `docs/inventory_kit_delete_LIVE_apply.sql`). `POST /kits/templates` sets `is_default` when the org has none.

## 3 Dec 2026 — no premade kits; Create kit → Add item from stock (Rev 59)

- **Owner rule:** there are no kits until the owner makes one. "Rideshare car kit" deleted 3 Dec on the owner's word (0 kits, 0 cars on kits). No Rideshare/Delivery/Executive choice anywhere.
- **Vehicle kits:** "Your kits" panel (`InKitListPanel.tsx`): Create kit (name only) → kit editor opens on that kit (`shell.selectedKitTemplateId` via `openGap('kit-editor', { kitTemplateId })`); each kit has Open kit; empty state "You have no kits yet". Edit kit button removed; car table and toolbar hidden while no car is on a kit.
- **Kit editor:** Add item → "Add from your stock" (items not already in the kit, with "N in store"); Save kit saves and makes the list live for every car on the kit at once (no move-cars question); "Kit saved" note; Save as draft button removed.
- **Fixed:** opening the editor on a kit looped forever (fresh `[]` each render while loading) → `templates`/`catalogItems` memoised.
- **Server LIVE ~20:55 UTC:** `POST /kits/templates` needs only a name (classification optional, stored null). Same deploy copy, not on main.
- **Tested:** made Test kit → added Spare Tire → Save kit (v1 production, classification null) → deleted; 0 kits left.

## 3 Dec 2026 — kit editor cleanup (Rev 60)

- **Removed (owner):** "Equipment Lines" heading, its text and badges (incl. the wrong "Total Landed Val" = whole stock value); the "Linked records" section (toll tag / fuel card switches). Saving a kit now sends item lines only.
- **Version history:** shows only real saved versions ("Version N · In use / Earlier · Saved 3 Dec, 4:10 PM"), or "Not saved yet". Needs server field `saved_versions` (in `loadKitTemplatesEnriched`) — **LIVE 3 Dec ~21:35 UTC** (same deploy copy, not on main). Tested: throwaway kit saved twice → "Version 2 · In use", "Version 1 · Earlier" → deleted; only the owner's "Default Kit" (unsaved, main) remains.
- **Wording:** Edit kit header; Kit details / Kit name; table Item · How many · Must have? · Where it goes in the car · Remove; up-arrow "Move up" instead of a fake drag handle; Close instead of red Cancel; kit line "N items · on N cars · saved (version N) / not saved yet".

## Open

**T-01 · The GitHub "Inventory done-tests" step has never passed.** (Found 8 Nov.)
- **Cause 1, fixed 8 Nov (`103fb6bf`):** the test helper saved the fake login under `sb-<project_id>-auth-*`. On a local Supabase, Fleet reads `sb-127-auth-token` and Driver reads `sb-local-auth-driver`, so every spec sat on the sign-in page.
- **Cause 2, open:** the 18 specs in `e2e/inventory-done-test-01…18.spec.ts` were written before the 5 Nov cut-down (Rev 51–53). They still test removed things: spec 10 expects 403 on `/purchase-orders` (now 404), seeds insert into removed tables (02, 03, 04, 07, 12, 13 fail in psql), and they click buttons and screens that changed (01, 05, 06, 08, 11, 14–18 time out). Run `42511304722` has every failure reason.
- **Fix:** replace the 18 specs with one spec per done-test 1–17 below. Each clicks the real screen and checks the database rows. No new screens are needed: all of them exist (Overview, Stock, Vehicle kits, Assets, Movements, Alerts, Driver My car kit).
- **Note:** the specs only run on GitHub (`scripts/run-inventory-done-tests.mjs` resets the local database and maps a Z: drive). The owner is handling this in a separate chat.

Before T-01: none. **Live and checked by the planner (5 Nov):** 11 items, 7 movements and 22 ledger rows, all unchanged. The dash camera and its history are kept. The removed tables are gone, only phase 0–3 switches remain, the ledger chain check is ok, and the last migration is `20261114120000`. Still to do: the owner tries the done-tests by hand, then G2–G4.

**Built (Rev 54):** S-01 to S-12 are done on the local copy.
- **Migrations:** `20261106132300_fleet_inventory_s02_cutdown.sql` and `20261106132400_fleet_inventory_s08_s12_asset_rpcs.sql`.
- **Tests (Cursor):** 50 inventory server tests pass, integrity checks are 0, and inventory typecheck errors are 0.
- **Stock transfers (I checked):** the local `inv_transfer` is identical to live, except the movement label (`transfer` instead of `requisition`). Stock costs move exactly as before.
- **Database (I checked):** every removed table and view is gone, and everything kept is still there.

The owner tries the done-tests below by hand once it's live.

## Done-tests (on the local test copy first, then by hand on live)

1. **Tabs:** the tabs are exactly Overview, Stock, Vehicle kits, Assets, Movements and Alerts. There's no grey "not switched on" banner anywhere.
2. **Receive:** receive 2 Tyre pumps at J$ 6,500 → the store shows 2, worth J$ 13,000, and Movements shows RECEIVE +2.
3. **Issue:** click 5179KZ's red Tyre pump cell → Issue → the cell turns ✓, the store goes 2 → 1, and Movements shows ISSUE −1.
4. **Reverse:** reverse that issue with a reason → a REVERSAL row appears, the numbers go back, and nothing is deleted.
5. **Register:** register a Car Jack unit with serial "JACK-01" into 5179KZ → it shows on the Assets tab and in 5179KZ's kit, and its history starts with "Installed in 5179KZ".
6. **Move:** move JACK-01 to 1505LM → its history shows "Moved from 5179KZ to 1505LM by <your name>", Movements shows the move, and 5179KZ's jack cell turns red.
7. **Who has it:** give JACK-01 to a driver → the unit shows that driver, and the history records it.
8. **Condition and repair:** mark JACK-01 Faulty with a note and photo → Overview and Alerts show it. Log a repair (J$ 2,000) and set it back to In a car → both are in the history.
9. **Write off:** write off one item with a reason → the stock drops and Movements shows WRITE_OFF. There's no approval step.
10. **Driver report:** the driver reports the Warning triangle missing, with a photo → Fleet Alerts shows it within a minute. A tracked unit gets a history entry.
11. **Fix the report:** the fleet marks it fixed from stock → the driver sees "1 report fixed".
12. **Kit editor:** add "Reflective vest" to the kit → both cars show a red vest cell, and so does the driver's kit.
13. **Dash camera:** it keeps its serial, cost and history, and shows no device-tracking fields.
14. **Server:** the purchasing, counts and diagnostics routes return 404.
15. **Database:** the removed tables and columns are gone, and `platform_feature_flags` has no phase 4–8 rows.
16. **Look-only user:** sees no action buttons.
17. **Nightly check:** still reads "all stock numbers add up".

## Go live (owner, after the done-tests pass on the test copy)

| # | Step |
|---|---|
| G1 | Done 5 Nov: `inv_road_clearance_gate` is off. |
| G2 | Check both cars in person. Record what's really in 5179KZ and 1505LM using Opening balances. |
| G3 | Enter real costs for Tyre pump, First-aid kit, Warning triangle and Fire extinguisher. Rename Phone Holder Mount's code `LEG-86736967-a32` to a real one. |
| G4 | The planner runs the integrity checks: all 0, and the missing items match G2. |

## Screens the owner needs to make

| Screen | Notes |
| --- | --- |
| Move to another car | Stitch TBD; build from Issue dialog layout until design exists |
| Change condition | Stitch TBD; build from Issue dialog layout until design exists |
| Log repair | Stitch TBD; build from Issue dialog layout until design exists |
