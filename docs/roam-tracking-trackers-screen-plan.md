# Roam Tracking: Trackers screen in Fleet Admin (Phase 3, part 4)

Rev 2 (7 Dec): Round 2 done (screens vs plan). Nothing built yet. Goal in one sentence: Roam staff see every tracker in every company on one screen, and add, move or take off a tracker without opening the tracking server.

## What exists today

- A tracker is linked to a car through `fleet.vehicles.gps_tracker_id`: 6 to 20 letters or digits, unique across all companies. Only the fleet owner can set it, on the vehicle's Profile tab (`VehicleGpsTrackerRow`). fleet-core refuses a duplicate with `TRACKER_IN_USE`.
- To appear in Roam, a tracker also has to exist on the tracking server (track.roamfleet.co) and be connected to the read-only user `roam-reader`. Today the owner does both by hand in the tracking server's own screens.
- Roam reads the tracking server with `roam-reader` only (secret `ROAM_TRACKING_READER`). That user can't create anything.
- Fleet Admin is the dark staff portal in the Fleet app (`apps/fleet/src/admin/FleetProductAdminPortal.tsx`), with a left menu (Dashboard, Fleet customers, … Toll platforms). Its server routes live in fleet-core under `/fleet-admin/...`, guarded by `requireProductAdmin(c, "fleet")`.

## What the screen does

**Where:** a new "Trackers" item in the Fleet Admin left menu, after "Toll platforms".

### 1. Summary row

Four small tiles: Online, Last seen, Offline and Not on a car. Each tile is a count, and clicking a tile filters the list.

### 2. List

One row per tracker, across every company:

- tracker ID, with its name on the tracking server (for example "Test phone") under it
- type: "Hardware tracker" or "Phone app"
- company, plate and car ("5404LK Toyota C-HR 2019"), or "Not on a car"
- state chip: Online, Last seen, Offline or "Never sent anything". These follow the same rules as "Where is it now": Online means a report in the last 10 minutes, Last seen means 10 minutes to 24 hours ago, and Offline means more than 24 hours ago.
- last report, as "4 min ago" or "Sat 5 Dec · 4:15 PM"
- buttons: "Move to another car" and "Take off car", for trackers that are on a car; "Put on a car", for trackers that aren't

The list has a search box (tracker ID, plate or company) and filter chips (All, Online, Last seen, Offline, Not on a car).

Sort order: problems come first (Offline, then Never sent anything, then Not on a car), then everything else by plate.

A tracker that is on a car in Roam but missing from the tracking server shows a grey "Not connected" chip and a "Connect" button.

### 3. "Add tracker" overlay (primary button, top right)

The overlay opens inside the app.

**Fields:**
- Tracker ID: the IMEI printed on a hardware tracker, or the ID shown in the phone app.
- Name (optional): defaults to the plate.
- Type: Hardware tracker or Phone app.
- Company, then Car. The Car list shows only that company's cars that have no tracker yet.

**Help box.** Shows what to set inside the tracker:
- server `track.roamfleet.co`
- port 5027 for a hardware tracker, 5055 for the phone app

**Save does three things in order:**
1. Creates the tracker on the tracking server if it isn't there yet.
2. Connects it to `roam-reader`.
3. Puts the tracker ID on the car.

If step 3 fails after step 1 worked, the tracker is left on the tracking server and shows as "Not on a car", so nothing is lost and Save can simply be pressed again.

**Errors:**
- "This tracker is already on 5179KZ (Deeki T Fleet)."
- "Tracker ID must be 6 to 20 letters or digits."
- "The tracking server isn't answering right now."

### 4. Move and Take off

- **"Move to another car"** uses the same overlay with the tracker ID fixed. The tracker ID moves from the old car to the new one in a single database step.
- **"Take off car"** asks first, in an in-app dialog: "Take tracker 60918244 off 5404LK? Its trips so far stay." Then it clears the car's tracker ID. The tracker stays on the tracking server and shows as "Not on a car".
- Nothing is ever deleted from the tracking server through this screen. Past day totals (`fleet.vehicle_telematics_day`) and pump checks stay on the old car.

### 5. States

- Loading: "Loading trackers…"
- Empty: "No trackers yet. Add the first one." with the Add button.
- Error: the server's own message plus "Try again".
- If the tracking server is down, the list still shows every tracker that is on a car in Roam, with the state "Can't reach the tracking server", and Add, Move and Connect are switched off until it answers again.

## The tracking server account

`roam-reader` can't create trackers, so Roam gets a second login: **`roam-manager`**.

- **Account type.** A manager on the tracking server, not an administrator:
  - it can create trackers
  - it can connect them to users it manages (here `roam-reader`)
  - it can't change server settings or other users
- **Who sets it up.** The owner creates it on track.roamfleet.co, makes `roam-reader` one of its managed users, and connects the existing trackers to it once. I'll give click-by-click steps.
- **Secret.** The owner saves it as the Supabase secret `ROAM_TRACKING_MANAGER` ("email:password"). I never see it.
- **No other use.** Only the Fleet Admin tracker routes use it. Everything else keeps using `roam-reader`.

## Database (one migration, created with `npx supabase migration new tracker_admin`)

No new table. The fleet schema isn't exposed to the API, so there are three public functions, all granted to `service_role` only:

1. `telematics_admin_trackers()` returns every car that has a tracker, across companies:
   - company id and name
   - vehicle id, plate, make, model and year
   - tracker ID
   - Only rows with a tracker ID, so the list stays small.
2. `telematics_admin_free_vehicles(p_org text)` returns one company's cars with no tracker (plate, make, model, year), at most 500 rows.
3. `telematics_admin_set_tracker(p_tracker text, p_vehicle text)`:
   - Clears the tracker ID from whichever car holds it and puts it on `p_vehicle`, in one transaction.
   - A null `p_vehicle` means "take off car".
   - It checks the format and returns the old and new car, so the screen can say what changed.
   - It also writes one line to `payload_json.trackerHistory` on both cars (date, old and new tracker ID, staff email), so a move is never silent.

The paste file `docs/tracker_admin_LIVE_apply.sql` ends with the logbook line; the committed migration never has it.

## Server (fleet-core, new file `_fleet-server/tracker_admin_routes.ts`)

All routes are guarded by `requireProductAdmin(c, "fleet")`.

| Route | What it does |
|---|---|
| `GET /fleet-admin/trackers` | Roam's list (RPC 1), merged with the tracking server's tracker list and latest reports, read as `roam-manager`. Returns rows with the state already worked out, plus the four counts. The tracking server's list is cached for 30 s. |
| `GET /fleet-admin/trackers/free-vehicles?org=` | RPC 2, for the Car picker. |
| `POST /fleet-admin/trackers` `{trackerId, name, kind, vehicleId}` | The three-step Add. `kind` is saved as the tracker's category on the tracking server, so the type shows again next time. |
| `POST /fleet-admin/trackers/:trackerId/move` `{vehicleId}` | RPC 3. |
| `POST /fleet-admin/trackers/:trackerId/take-off` | RPC 3 with a null car. |
| `POST /fleet-admin/trackers/:trackerId/connect` | Steps 1 and 2 of Add, for a "Not connected" tracker. |

- The state rules come from the same `trackerState()` helper that "Where is it now" uses (moved into `_shared/telematics.ts` so both use one copy).
- Never shown on screen: the tracking server's product name, coordinates and internal device numbers.

## Fleet Admin screen files

- `apps/fleet/src/admin/trackers/TrackersPage.tsx`: tiles, list, search and filters.
- `apps/fleet/src/admin/trackers/TrackerFormDialog.tsx`: Add, Move and Put on a car.
- `fleetAdminService.ts`: fetchTrackers, fetchFreeVehicles, addTracker, moveTracker, takeOffTracker, connectTracker.
- `FleetProductAdminPortal.tsx`: the menu item and the page.

The page follows the portal's existing dark look, with 44px buttons and buttons that never look like links.

## Round 2: Stitch screens vs plan (7 Dec)

Screens are in `Downloads/stitch_roam_fleet_live_vehicle_location -  9s8dfs9f8sdsdf345435` (5 screens). They match the plan. Notes:

- **R2-1 Keep:** built as drawn.
  - The Trackers page: header with "+ Add tracker", four count tiles with a coloured left edge, search box, filter chips, the list with its 7 columns, and the footer line.
  - The Add tracker overlay: two large Type cards and the "Set this inside the tracker" help box.
  - The Move tracker overlay: summary box at the top and the note about past trips.
  - The Take off dialog: "Keep it on" and a red "Take off car".
  - The states board.
- **R2-2 Background only:** the dimmed pages behind the overlays show made-up rows and words ("142 trackers", "Real-time telemetry devices", "Last ping", "Inspect", "Metro Logistics"). They are not built. The page behind an overlay is always the real Trackers page.
- **R2-3 Frame stays as it is today:** the left menu keeps its current look. Only the "Trackers" item is added, with the satellite icon. The "Staff Portal" line Stitch put under the title is not added.
- **R2-4 One colour per state:**
  - "Last seen" uses amber (#fbbf24 on #451a03), on the tile edge, the row chip and the Move overlay chip. Stitch drew it salmon, almost the same as Offline red, so a working tracker looked broken.
  - Offline stays red.
  - "Not on a car" and "Not connected" stay grey/slate as drawn.
- **R2-5 Row fit (obvious gaps):**
  - Stitch squeezed the row, so "Move to another car" and "Thu 3 Dec · 8:40 AM" wrapped onto three or four lines. In the build, the buttons and the last-report time stay on one line. The Company and Car columns wrap if needed, and the list scrolls sideways below 1280 px.
  - On the "Tracking server down" board, the "Can't reach" chip and the disabled button overlapped. They get their own columns.
- **R2-6 Disabled Add:** Stitch drew the header "+ Add tracker" greyed on every state. It is greyed only while loading or when the tracking server can't be reached.
- **R2-7 Banner colour:** the "Can't reach the tracking server" banner is slate as drawn (not amber), so it doesn't compete with the Last seen chips.

## Done-tests (written first, all must pass)

1. The list shows a tracker on a car with its company, plate, car and state. Online means a report within 10 minutes; Last seen means 10 minutes to 24 hours; Offline means more than 24 hours.
2. A tracker on the tracking server that is on no car shows "Not on a car" with "Put on a car".
3. A tracker on a car but missing from the tracking server shows "Not connected" with "Connect".
4. Add with a new ID creates the tracker on the tracking server, connects it to `roam-reader`, and puts it on the car. Add with an ID already on another car is refused with that car's plate and company.
5. Move puts the tracker on the new car and clears it from the old one. Both cars get a `trackerHistory` line.
6. Take off clears the car's tracker ID. The tracker stays on the tracking server. The car's old day totals and pump checks stay.
7. A Fleet customer account, without Fleet Admin, gets 403 on every `/fleet-admin/trackers` route.
8. If the tracking server is down, the list still shows Roam's cars with "Can't reach the tracking server", and Add returns 503 with a plain message.
9. Screen: the tiles count right and filter the list, the problem rows come first, the Car picker only lists cars with no tracker, and all three overlays open inside the app.
10. Live: the test phone (60918244) shows Online on 5404LK. Taking it off and putting it back keeps "Where is it now" working.

## Order

1. This plan
2. Stitch prompt (`docs/stitch/fleet-admin-trackers-prompt.txt`)
3. The owner makes the screens
4. Round 2 (plan vs screens: Keep, Drop, Add)
5. The owner creates `roam-manager` and saves the secret
6. Build: database, then server, then screen
7. Check on localhost
8. Paste the SQL and deploy fleet-core (from a clean copy of this branch, which already has everything on main) only after the owner says go.

The last piece of Phase 3 after this is the driver notice ("this vehicle is tracked") in the Driver app.
