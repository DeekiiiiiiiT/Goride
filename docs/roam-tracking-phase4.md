# Roam Tracking — Phase 4: first real tracker

## Section 0 – where we are (7 Dec 2026)

**Device changed (7 Dec):** FMC003 → **Teltonika FMC150** (hardwired, hidden). Owner wants everything Amber Connect had: driving habits, remote immobilizer, anti-theft. Geotab and Samsara were ruled out because they lock data into their own platform and can't report to our server.

**Waiting on:** the owner to buy one **Teltonika FMC150**, a **SIM with data** (Digicel or Flow), and an installer to fit it.
Before buying, ask the seller whether this FMC150 works with Teltonika's add-on camera.
**7 Dec:** owner sent a Commercial inquiry on teltonika-gps.com/contact-us (country Jamaica) asking: which FMC150 version works on Digicel/Flow 4G, where to buy with shipping to Jamaica, whether the cable and an immobilizer relay are included, add-on camera support, new and unlocked. Waiting for their reply. No Jamaican shop sells it loose; local firms (Amber Connect, SmartTrack, TrackMaster) lock it to their own platforms. Buy the **LATAM version** (model code starts `FMC150Q`, e.g. FMC150-QJIB0 / QKIB0; reject `FMC150U` / `FMC150E`). Chosen source: xgpstrackers.com, FMC150 (LATAM), US$111, **Device Only – No Plan**, backorder 2–4 weeks, ship via a freight forwarder (Mailpac / ShipMe). Buying 2: Toyota C-HR 2018 (5404LK, has the test phone now) and Toyota Roomy 2019 (5179KZ). Teltonika FMx150 vehicle list (12 Jan 2026, wiki.teltonika-gps.com CAN_adapter_supported_vehicles): **C-HR mk1 hybrid (ZYX10) 2017-2019 is supported** (owner confirmed 5404LK is the hybrid). **ORDERED 7 Dec 2026 (order #1278, seller confirmed backorder, ships both in one parcel):** 2 × FMC150 LATAM, Device Only, from xgpstrackers.com, US$249.99 shipped to the owner's US forwarder address (backorder 2–4 weeks + forwarding). Jamaican customs due on arrival. — fuel level %/litres, odometer, speed, rpm, doors, seat belt, locks, brake, throttle; the petrol 1.2 turbo C-HR (NGX10/NGX50) is not listed. **Roomy is not listed** (no Roomy/Thor/Tank rows) — GPS, km, driving habits and immobilizer still work; car-data needs a request to Teltonika. A local installer (e.g. TrackMaster) can be paid just to fit it. Fallback if Teltonika can't supply: Queclink GV350 (would need its port opened on the tracking server).
When the device is here, start a new session with:
"Continue Roam Tracking Phase 4. Start at docs/roam-tracking-phase4.md section 0."

**Done (all live and on main: PR #40, main 39215863a):**
- Tracking server at `track.roamfleet.co`. It runs on a Google Cloud VM (`roam-tracking`, project `goride-recon`, us-east1-b, IP 34.23.128.228). Open ports: 443, 5027 (hardware trackers) and 5055 (phone app).
- A test phone (tracker ID `60918244`, phone app) is on car **5404LK** and reports Online.
- Day km: the server sends day totals every 15 min to `fleet-telematics-ingest`, which saves them to `fleet.vehicle_telematics_day`.
- Fleet app:
  - Fuel Integrity › GPS km tab
  - the vehicle Tracking tab (Where is it now, with map)
  - tracker chips on the vehicle list
  - "Was it at the pump?" on fuel fills
- Fleet Admin › Trackers: list, Add, Move, Take off, Connect.
- The code review's 9 findings were all fixed and are live.
- The driver notice was dropped (owner's decision).

**Next steps:**
1. Owner buys an FMC150. It is hardwired and hidden behind the dashboard, so an installer fits it (about an hour). Ask the installer to also wire the immobilizer relay (the FMC150 output that cuts the starter) and the ignition wire, so engine on/off is exact.
2. Owner gets a SIM with a small data plan. About 100 MB a month is plenty.
3. Owner tells Claude the network (Digicel or Flow). Claude writes the setup text messages for the tracker:
   - the network's APN (its data setting)
   - server `track.roamfleet.co`, port `5027`
   - how often to report
4. Put the SIM in the tracker, send the text messages, and plug it into the chosen car.
5. Note the 15-digit IMEI printed on the tracker.
6. In Fleet Admin › Trackers, choose **+ Add tracker**: enter the IMEI, choose Type: Hardware tracker, pick the company and car, then Add. It should show **Online** within minutes.
   - If the car already has the test phone, choose **Take off car** on the phone first, or put the phone on another car.
7. Check the car's Tracking tab: the map, speed and engine on/off.
8. Check the next day's km on the GPS km tab. The FMC150 also reads the car's own odometer and fuel level (CAN), so its km should be more exact than the phone's.
9. **Real pump-check test:** fill up at a station that has a map location, and log the fill with its time and station. About 30 minutes later, and once the tracker has reported again, it should show **At the pump** with the times. Nothing else has proved this end to end yet, because no real fill has been made on a tracked car.

**Traps:**
- Never show the name "Traccar" on any screen. Customers only see "Roam Tracking" and Roam Fleet.
- Tracking data stays on the tracking server's own database, never on Supabase. Only day totals and pump-check results are saved in Roam.
- A tracker's km and pump checks count only from the moment it is put on a car (`gps_tracker_since`). Fills from before that show "tracker put on after this fill". That's correct.
- A pump-check result is saved for good only after the tracker reports again after the fill window. A tracker that has gone quiet shows its result but doesn't save it.
- Secrets saved on Supabase:
  - `ROAM_TRACKING_READER`: read-only login roam-reader
  - `ROAM_TRACKING_MANAGER`: login roam-manager, used by Fleet Admin › Trackers
  - `ROAM_TRACKING_SECRET`: the day-totals sender
  - Never show these or type them in.
- SSH to the server:
  `gcloud compute ssh roam-tracking --project=goride-recon --zone=us-east1-b --tunnel-through-iap`
- The copy `C:/Roam/Goride-wherenow` is no longer needed (everything is on main) and can be deleted.

**New work this device opens up (after the tracker is reporting):**
- **Driving habits** screen per car and per driver: harsh braking, harsh acceleration, harsh cornering, speeding, idling. The FMC150 already sends these events; Roam has no screen for them yet.
- **Immobilizer** button (stop the car remotely) in Roam Fleet, with a clear warning and a log of who pressed it.
- **Live dashcam (separate device, later):** needs a 4G dashcam that speaks the open JT/T 1078 video standard (for example Jimi IoT JC450-type cameras), plus a video server added to the tracking VM, so live video plays inside Roam Fleet. Consumer dashcams with their own phone app cannot be shown in Roam. Live video uses far more SIM data than the tracker.

**Later, not in this phase:**
- A per-car monthly tracking fee, like the J$500 card charge.

## Background

The plans used to build Phases 1–3:
- `docs/roam-tracking-where-is-it-now-plan.md`
- `docs/roam-tracking-pump-check-plan.md`
- `docs/roam-tracking-trackers-screen-plan.md`
