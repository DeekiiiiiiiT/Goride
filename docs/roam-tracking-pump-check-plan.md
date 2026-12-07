# Roam Tracking: "Was it at the pump?" (Phase 3, part 3)

Rev 2 (7 Dec): Round 2 done, built locally (not live). Goal in one sentence: for every fuel fill on a tracked car, Roam shows whether the car itself was at that gas station when the fill happened. If it wasn't, the fill is flagged.

## What exists today

- Fills live in `fleet.fuel_entries`. Each has a `date` and usually a `time` (HH:MM:SS, Jamaica time), a `matchedStationId`, and `metadata.verificationMethod` / `metadata.geofenceVerified`. Those last two come from the **driver's phone** (`gps_handshake`, `driver_gps_claim`) or from staff (`manual_admin_override`). They prove where the phone was, not where the car was.
- Stations are in `fleet.stations`, with `lat`/`lng` on most rows.
- The tracking server (track.roamfleet.co) keeps every raw position for 90 days. Roam reads it with the read-only user `roam-reader` (secret `ROAM_TRACKING_READER`), the same way "Where is it now" does.
- Screens that already show fills: the Fuel log table (`FuelTransactionsTable.tsx`, with a location block in the opened row), and Fuel Integrity › Fill flags and Fuel Integrity › GPS km (`FuelIntegrityDesk.tsx`, `FuelTelematicsPanel.tsx`).

## How the check works

For one fill on a car with a tracker:

1. **Time window.** If the fill has a time, the window is 45 min before to 45 min after it. If it has only a date, the window is that whole day in Jamaica.
2. **Positions.** The server asks the tracking server for the car's positions in the window (`GET /api/positions?deviceId=…&from=…&to=…`).
3. **Distance.** For each position it works out the distance to the station's spot.
4. **Result**, one of five:

| Result | When | Words on screen |
|---|---|---|
| `at_pump` | a position is within **150 m** of the station | "At the pump", plus "Car was there 4:12–4:21 PM" |
| `not_at_pump` | positions exist in the window, but none within 150 m | "Car not at the pump", plus "Car was 2.4 km away at 4:15 PM" |
| `no_data` | the car had its tracker then, but there are no positions in the window | "No tracker data for this time" |
| `cant_check` | the fill has no station, the station has no spot, the tracker was added after the fill, or the fill is over 90 days old and was never checked | "Can't check: {reason}" |
| *(nothing)* | the car has no tracker | nothing shown, as today |

The 150 m and 45 min values sit at the top of `_fleet-server/telematics_pump.ts`. No settings screen in v1.

## Database

- **New table `fleet.fuel_fill_tracker_check`.** One row per fill:
  - `organization_id`, `fuel_entry_id` (unique), `vehicle_id`, `tracker_id`, `result`
  - `nearest_m` (int), `nearest_at` (timestamptz)
  - `at_from`, `at_to` (the first and last time the car was within 150 m)
  - `window_from`, `window_to`, `checked_at`
  - Index on (`organization_id`, `fuel_entry_id`).
- **Why a table instead of fill metadata:** locked fills stay untouched, and the result survives after the tracking server deletes positions at 90 days.
- **Only final results are saved:** fills whose window ended more than 30 min ago, and only the results `at_pump`, `not_at_pump` and `no_data`. A fill still in progress is checked again on the next look.
- **Access:** reads and writes go through public RPCs `telematics_pump_checks(org, entry_ids[])` and `telematics_save_pump_checks(rows jsonb)`. The fleet schema is not API-exposed. Every read uses org plus entry ids; there is no `select *`.
- **Migration:** created with `npx supabase migration new tracker_pump_check`. The paste file ends with the logbook line; the committed file never has it.

## Server (fleet-fuel, in `telematics_routes.ts`)

- **`POST {base}/telematics/pump-check` with body `{ entryIds: string[] }`** (max 200):
  - Permission: `vehicles.view`.
  - Loads those fills for the org: vehicle, date, time, station.
  - Loads the vehicles' `gps_tracker_id` and the stations' spots.
  - Returns saved results straight away. Computes the missing ones; reads per car are grouped into one window per car per day, which is one call per car-day to the tracking server.
  - Saves the final ones and returns `{ checks: { [entryId]: PumpCheck } }`.
- **`GET {base}/telematics/pump-check/:entryId/path`:** the car's positions in that fill's window, plus the station spot, for the map overlay. Live from the tracking server, never stored, at most 500 points.
- **Errors:**
  - No reader secret: 503 "Tracking isn't set up yet."
  - Tracking server down: 503 "The tracking server isn't answering right now." Saved results still come back.
- **Maths** goes in `_fleet-server/telematics_pump.ts`: haversine distance, window from date and time in America/Jamaica, and the result rules. It has Deno tests.

## Screens (Roam Fleet)

1. **Fuel Integrity › GPS km tab:** a new card "Fills this week" under the existing week card. One row per fill on a tracked car:
   - date and time, plate, station, amount
   - result chip: green "At the pump", red "Car not at the pump", slate "No tracker data", grey "Can't check"
   - a "See on map" button
   - Sorted with "Car not at the pump" first.
2. **Fuel Integrity › Fill flags:** a fill whose result is "Car not at the pump" appears in the list with the reason "Car not at the pump: 2.4 km away". It's a flag to look at; nothing is blocked (capture, never gate).
3. **Fuel log, opened fill row:** under the existing location block, a "Tracker" line with the same chip and sentence, plus a "See on map" button. Tracked cars only.
4. **Pump check map overlay** (in-app Dialog, no pop-ups):
   - The station pin with its 150 m circle.
   - The car's path in the window, as a line with dots, and the closest point marked.
   - Header: plate, station, fill time. Footer: the result sentence.
   - Close button.
5. **Loading / empty / error states:**
   - "Checking the tracker…"
   - "No fills on tracked cars this week."
   - The server's own message, with "Try again".

The words "Traccar", "GPS fix", "telemetry" and coordinates never appear.

## Round 2: Stitch screens vs plan (7 Dec)

Screens: `Downloads/stitch_roam_fleet_live_vehicle_locationfgfhghg343223` (4 screens). They match the plan. Notes:

- **R2-1, Keep:** the "Fills this week" card, the chips, the sentences, the map overlay (station pin with a 150 m circle, the path, the closest point labelled, and three fact tiles), and the board of states. Built as drawn.
- **R2-2, Placement:** the Fuel log in Roam opens a fill in its side panel, not as an expanding row like Stitch drew it. The "Tracker" section goes in that panel, right under "Where", in the panel's own section style.
- **R2-3, Add:** the closed Fuel log row shows the red "Car not at the pump" chip under the station name. This was in the prompt but not in the plan.
- **R2-4, One chip style:** Stitch drew "At the pump" in lavender in the Fuel log. It's emerald everywhere.
- **R2-5, Keep existing:** the "GPS km this week" table, the Fuel log table and the page headers stay as they are today. Stitch's versions of those were background only.
- **R2-6, Overlay facts:** for "At the pump", the middle tile reads "Car was there 7:52–8:03 AM" instead of a distance. For a date-only fill, "Checked" reads "All day".

## Privacy

The path is shown only for a fill's window (90 min, or one day), only to people with `vehicles.view` in that company, and it is never stored in Supabase.

## Done-tests (written first, all must pass)

1. A fill at 4:15 PM with the car parked 60 m from the station from 4:12 to 4:21 gives `at_pump`, with `at_from` 4:12 and `at_to` 4:21.
2. The car is 2.4 km away the whole window: `not_at_pump`, nearest 2,400 m (±50) at the closest time.
3. No positions in the window: `no_data`.
4. The station has no spot: `cant_check` "station location unknown". The fill has no station: `cant_check` "no station on this fill".
5. A date-only fill uses 00:00 to 23:59 Jamaica time (UTC−5).
6. A fill whose window ended 10 min ago is computed but not saved. One that ended 40 min ago is saved, and a second call does not ask the tracking server again.
7. A company only gets checks for its own fills. Another org's entry id comes back empty.
8. With the tracking server down, saved results still come back; unsaved ones show the error message.
9. Screen: the GPS km tab lists "Car not at the pump" first, and "See on map" opens the in-app overlay with the station circle and the path.
10. Screen: a car without a tracker shows no Tracker line in the Fuel log and doesn't appear in "Fills this week".
11. Live: a real fill logged on 5404LK at a real station, with the phone tracker on, shows "At the pump". A fill logged for a station the car never visited shows "Car not at the pump".

## Order

1. This plan (Round 1)
2. Stitch prompt
3. The owner makes the screens
4. Round 2 (plan vs screens: Keep / Drop / Add)
5. Build: database, then server, then screens
6. Check on localhost
7. Owner screenshots

Paste the SQL and deploy fleet-fuel only after the owner says go.
