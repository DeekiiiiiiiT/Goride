# Roam Tracking: "Where is it now" (Phase 3, part 2)

Rev 2, 7 Dec 2026 (screens checked).

**Goal:** on every tracked vehicle, a fleet manager sees in one glance whether its tracker is working and where the car is right now, on a map inside Roam Fleet.

## What exists today

- Every vehicle can hold a tracker ID (`fleet.vehicles.gps_tracker_id`), set on the vehicle's Profile tab (`VehicleGpsTrackerRow`).
- The tracking server (`track.roamfleet.co`) holds every live position. Roam only receives **day totals**, every 15 minutes (`fleet.vehicle_telematics_day`). Roam's database has **no** "latest position".
- Vehicle page (`apps/fleet/src/components/vehicles/VehicleDetail.tsx`): under the header there is a greyed-out card, "Live vehicle health · Coming soon · Telematics". This is the natural home for the new card.
- Vehicles list (`VehiclesPage.tsx`): a status dot (Active / Inactive) per row. Nothing about tracking.
- The Fleet app already ships Leaflet with OpenStreetMap tiles (`components/maps/LeafletMap.tsx`, used by trips). No new map package is needed.
- CI rule `check-no-hardcoded-jamaica.mjs`: no app may keep its own list of Jamaica places. A map with a marker is fine; place names come from Dominion only.

## How "now" reaches the screen

**The Roam server asks the tracking server at the moment the screen opens.** Nothing new is stored in Supabase, so there are no new writes and no Disk IO.

- The tracking server already knows every tracker's latest spot, speed, ignition and "last seen".
- A **read-only** login on the tracking server, `roam-reader`, can see every tracker but change nothing. Its access key is kept as a Supabase secret (`ROAM_TRACKING_READER`).
- Roam's server reads **all** trackers once, keeps only the ones on this company's vehicles, and sends just those to the screen. A company can never see another company's tracker.
- The answer is kept for 30 seconds, so ten people opening the page cost one call.

## Database

| # | Item | Fix |
|---|---|---|
| W-01 | Nothing new is stored. | None. Positions stay on the tracking server; Roam keeps only day totals, as now. |

## Tracking server

| # | Item | Fix |
|---|---|---|
| W-02 | There is no read-only login for Roam. | On track.roamfleet.co the owner creates user `roam-reader` (Read only and Device read only on, Administrator off) and connects each tracker to it. Roam's server signs in with that email and password (the tracking server's standard sign-in), kept as the Supabase secret `ROAM_TRACKING_READER` (`email:password`). It sees only the trackers connected to it and changes nothing. I never see the password. The Trackers screen (next piece) will connect new trackers automatically. |
| W-03 | A tracker only shows on the server after it has been added there. | Unchanged for now. The Trackers screen (next piece) will add trackers from Roam. Until then, a tracker ID typed on a vehicle that the server doesn't know shows "Not on the tracking server yet". |

## Server (fleet-fuel, next to `/telematics/days` in `telematics_routes.ts`)

| # | Item | Fix |
|---|---|---|
| W-04 | No route gives "where is it now". | `GET /telematics/now`, permission `vehicles.view`, for this company only. One call each to the tracking server's device list and its latest positions, matched to this company's vehicles by tracker ID. Each vehicle gets: tracker ID, state, last seen, lat/lng, speed (km/h), ignition (on/off/unknown), heading. |
| W-05 | The tracking server gives speed in knots. | Convert to km/h (× 1.852), rounded. Unit test. |
| W-06 | The tracking server can be down or slow. | 5-second timeout. The screen gets a plain "Tracking server isn't answering" and everything else on the page keeps working. The secret missing gives "Tracking isn't set up yet". |
| W-07 | Every page open would call the tracking server. | Keep the full answer for 30 seconds in the function's memory, then filter it per company for each request. |
| W-08 | State words differ by device. | Three states only: **Online** (a fix in the last 10 min), **Last seen** (10 min to 24 h ago), **Offline** (over 24 h, or never). Worked out from the last fix time, not the server's own online flag. Unit tests. |

## Screens (Roam Fleet)

| # | Item | Fix |
|---|---|---|
| W-09 | Vehicle page: greyed "Live vehicle health · Coming soon" card. | Replace it with a **Where is it now** card: state pill (Online / Last seen 25 min ago / Offline 3 days), a map with the car's marker, speed, ignition, "Updated 1:42 PM", and a **Refresh** button (44 px). |
| W-10 | The card on a small map is hard to read. | **Bigger map** button opens an in-app overlay with the same map full size. No new browser window. |
| W-11 | Vehicle with no tracker. | The card says "No tracker on this vehicle" with an **Add a tracker** button that opens the Profile tab at the tracker row. |
| W-12 | Tracker ID not known to the tracking server. | "This tracker hasn't sent anything yet. Check it has power and signal." No map. |
| W-13 | Loading and errors. | Loading: a grey map box with "Finding the car…". Error: the plain message from W-06 and a **Try again** button. The rest of the vehicle page is never blocked. |
| W-14 | Vehicles list shows nothing about tracking. | A small tracker dot next to the plate (green Online, amber Last seen, grey Offline), with "Last seen 25 min ago" on hover. Rows without a tracker show nothing. One call for the whole list (W-04 returns every vehicle). |
| W-15 | Look. | Stitch is the spec: one Stitch file for Roam Fleet with the card (all 5 states), the bigger-map overlay and the list dot. Prompt: `docs/stitch/fleet-where-is-it-now-prompt.txt` (5 screens). |

## Round 2: Stitch screens vs plan (7 Dec)

Stitch export: `Downloads/stitch_roam_fleet_live_vehicle_location` (5 screens). All five match W-09 to W-14.

| # | Keep / Drop / Add | What |
|---|---|---|
| R2-1 | Keep | Card in all states (Online, Last seen, Offline, No tracker, Not reporting yet, Can't load), the bigger-map overlay, and the list chips, as drawn. |
| R2-2 | Keep one | The fact tiles are drawn two ways. Build Screen 1's look (one soft panel, three columns split by thin lines) everywhere. |
| R2-3 | Drop | Place words ("Constant Spring Rd · Manor Park" in the overlay footer, "Half Way Tree" in the list tooltip). v1 has no place names; the tooltip says "Tracker last reported at 1:17 PM". |
| R2-4 | Drop | Stitch redrew the vehicle header, the vehicles list columns and the Performance tab cards. Only the new pieces are built; the existing header, list and tabs stay as they are. |
| R2-5 | Keep | Leaflet with OpenStreetMap tiles (already in the app), not the Google-style tiles Stitch drew. Marker, plate label and pulsing ring as drawn. |

## Privacy

| # | Item | Fix |
|---|---|---|
| W-16 | A live location is personal data about the driver (Jamaica Data Protection Act). | Only people with `vehicles.view` in the vehicle's own company see it. Nothing is stored, so there is no location history in Roam. The one-time "this vehicle is tracked" notice in the Driver app is the next piece after this one. |

## Done-tests (written first, all must pass)

1. **Online car:** the test phone on 5404LK, phone on. The card shows Online, and the marker is within 100 m of where the phone really is.
2. **Last seen:** phone off for 20 minutes. The card shows amber "Last seen 20 min ago" at the last spot.
3. **Other company:** a server test with two companies. Company B's tracker never appears in company A's answer.
4. **No tracker:** the card shows "No tracker on this vehicle"; Add a tracker opens Profile.
5. **Unknown tracker:** a made-up tracker ID shows "hasn't sent anything yet".
6. **Server down:** with the tracking server address wrong, the card shows "Tracking server isn't answering" and the rest of the page works.
7. **No secret:** "Tracking isn't set up yet" (503), nothing breaks.
8. **Maths:** knots → km/h, and Online / Last seen / Offline cut-offs (unit tests).
9. **List:** the vehicles list shows the green dot on 5404LK and nothing on cars without a tracker.
10. **Cost:** ten page opens in 30 seconds make one call to the tracking server (server log).

## Order

1. Plan review (this file).
2. Stitch prompt, then the owner makes the screens.
3. Owner creates `roam-reader` and sets `ROAM_TRACKING_READER` (W-02).
4. Build server (W-04 to W-08), tests.
5. Build screens to the Stitch design (W-09 to W-14), tests.
6. Check on localhost with the test phone (done-tests 1–2, 4–6, 9).
7. Merge to main, which deploys fleet-fuel.
