# Our own map background

**Size:** Medium. Worktree `.claude/worktrees/plug-own-map-ce2ff3`, branch `claude/plug-own-map-ce2ff3`. Closes finding 17 of `roam-plug-revamp.md`.

## Where we stopped
**30 Dec 2026: Dominion and Roam Plug Partners are on this map (branch `dominion-partners-own-map`, §11).** Built and tested, not live. **Left:** the owner tries it.

**30 Dec 2026: Roam Driver is on this map, live (PR #300, §10).** The live page was checked: it reads the map file. **Left:** the owner uploads Driver 48 (1.0.47) to Play.

**30 Dec 2026: Roam Fleet is on this map, live (PR #296, §9).** The live page was checked: it reads the map file. **Left:** the owner uploads Fleet 14 (1.0.13) to Play.

**30 Dec 2026: monthly updates are on (PR #293).** The storage key is in GitHub, and one run by hand put the 30 Dec files live and read them back. The first run by itself is on 3 Jan 2027. **Left:** check that run, the iPhone version, and moving Driver and Fleet, then Dominion and Partners, to this map.

**30 Dec 2026: the credit fades, live (PR #289).** Phones get it in Plug 8.

**29 Dec 2026: going live, on the owner's word ("ok put it live").** The files are in the live storage and read back correctly in pieces. They were sent from this computer with its Cloudflare sign-in. Roam Plug 6 (1.0.5) is the first phone version that uses them. **Left:** the owner uploads version 6 to Play. The monthly timer is off; before it can run it needs a storage key in GitHub (§8 step 1) and the owner's yes. The iPhone version isn't built.

## 1. Goal
The streets behind the pins come from our own copy of OpenStreetMap, in our own storage. Before this, Roam Plug read them from OpenStreetMap's free public server, which is for light use, forbids keeping maps for offline, and may block an app without notice. Google Maps was turned down by the owner on 29 Dec 2026. Directions still open in Google Maps, Waze or Apple Maps.

## 2. How it is put together
One map for every Roam app, in three parts:

| Part | Where | Who changes it |
|---|---|---|
| The map files | `roam-public` storage, folder `maps/`, read from `https://media.roamfleet.co/maps/` | The refresh job only |
| The code that draws them | `packages/street-map` (`@roam/street-map`, one call: `streetMap()`) | One place, for every app |
| What stands on the map: places, stands, routes, borders | Dominion, as today | Dominion |

- **The background doesn't pass through Dominion.** It is a plain file in storage, so a Dominion or database fault never takes the streets away. Dominion may later show its date and a refresh button.
- Roam Plug and its Admin use it now. **Dominion, Roam Fleet, Roam Driver and Partners still use the free public server.** Each moves over by swapping its tile layer for `streetMap()`, then a normal release.
- Leaflet stays, so pins, clusters, borders, bus lines, the panel and the pin pickers are untouched. `protomaps-leaflet` 5.1.0 draws the streets on a canvas inside it, and `pmtiles` 3.2.1 reads the file a piece at a time. MapLibre was the other choice: about 1 MB more, and a graphics context for every small map.

## 3. The files
Cut from Protomaps' daily build of OpenStreetMap (their documents ask you to keep your own copy, which we do).

| File | Covers | Size |
|---|---|---|
| `jm-…pmtiles` | Jamaica, down to one building | 40.0 MB |
| `world-…pmtiles` | The whole world, seen from far away | 15.1 MB |
| `maps.json` | Which files to read, by country code | under 1 KB |

- **Phones never download a whole file.** They read only the piece on screen.
- A new country is one line in `scripts/street-map-countries.json` and a run of the job. No app change.
- Where there is no country file, land and sea still show from the world file.
- A file never changes: its name carries the date and a print of what's inside. The newest three stay, for phones that haven't opened lately.

## 4. What it costs
Cloudflare R2, official prices read 29 Dec 2026: downloads are free at any size. Reads are US$0.36 a million after 10 million free a month. Storage is US$0.015 per GB a month after 10 GB free, going to US$0.0185 in 2027 (existing accounts: 15 March).

Assumed: each person opens the map 30 times a month, and each opening makes 10 reads (measured: 8 to 12). It counts nothing for the phone's own copy, so real use should be much lower: the same streets again read nothing.

| People a month | Reads a month | Cost a month |
|---|---|---|
| 1,000 | 0.3 million | US$0 |
| 10,000 | 3 million | US$0 |
| 100,000 | 30 million | about US$7 |

- Our storage already holds about 9.5 of the 10 free GB (28 Dec). Three versions of the map add 0.17 GB, so at most about 2 US cents a month once it goes over.
- If photos and other files use up the free reads first, 100,000 people cost about US$11 instead.
- The refresh job runs free: the repository is public.

## 5. How it behaves
- **Look:** Transit signs, light and dark, drawn from colours in `look.ts`. Changing between them redraws at once.
- **Fonts:** Inter and Outfit are inside the app. Nothing on Roam Plug's own screens is asked from Google any more.
- **Credit:** "© OpenStreetMap", linked, shows on the first map after the app opens. It fades after 5 seconds, or as soon as someone touches the map, and stays gone on every map until the app is opened again. The [licence guide](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) allows this only if the credit can still be found: Roam Plug has **Map data** on Me, Admin has it in My account. **Every app that moves to this map needs its own Map data line** (`MAP_LICENCE`).
- **The file can't be read:** plain background in the app's colours, pins and taps still work, and it tries again by itself (4 seconds, then slower, and at once when the signal returns). **It never goes back to the public server.** That would hide the fault from us, break their rules just when we're busy, and leave us depending on the thing we removed.
- **No signal:** streets already seen on that phone are drawn from its own copy, which `source.ts` keeps itself: phones don't reliably keep pieces of a big file.
- **A sign-in page instead of our file** (hotel Wi-Fi) counts as not read.

## 6. Checks
Playwright on slot b with fake data: `e2e/plugmap.spec.ts`. **20 of 20 pass** (29 Dec 2026).

1. Nearby, light and dark, on two phone sizes: drawn from our own files, credited, pins open (4 checks).
2. The pin picker, light and dark: moves under the pin, My location brings it back (2).
3. The small map on Help. 4. Every zoom, from one street to the whole sea. 5. A country we don't have yet: land and sea.
6. File can't be read: plain, pins work, nobody else asked, then draws itself. 7. After many misses, moving the map tries again soon. 8. A sign-in page instead of the file.
9. No signal after closing the app: streets seen before are there. 10. Slow signal: pins first. 11. Light to dark with the map open.
12. Last month's file is gone. 13. Its old pieces leave the phone. 14. A new country is only a new line in the list. 15. The same street again, and the app opened again, read nothing twice. 16. A damaged piece is read again.

Every check also fails if the page asks any other company's server for anything.

**Older checks on the same build:** Roam Plug on the test copy 292 of 297, Admin stores 34 of 34, Roam Plug journeys 49 of 49 (1 skipped by design).
- Three of the five were a rebuild during the run, and pass alone.
- **Two still fail, and not because of the map:** `plugroad-buses` "share gives the bus's own link" and `plugstock-shops` "copy its number, share it". The website release changed shared links to `roamplug.app/open/…`, and these two still expect the old form.
- `plugroad-buses` "no signal: the last bus seen" now waits for Help before going back. It was jumping back before the app had left the page.

**Not checked:** a real phone (the numbers below are a slowed-down computer), an iPhone, and the live storage address reading in pieces. The live address was checked on 29 Dec: right answers, and the app draws from it.

**Speed**, processor slowed six times to stand in for a mid-range phone:

| | Before | Now |
|---|---|---|
| First map ever, normal mobile signal | 1.6 s | 2.4 to 2.8 s |
| First map ever, very slow signal | 5.2 s | 7.1 to 7.4 s |
| Same street again, app reopened | 0.15 s | 1.0 s |
| Downloaded for the first map | 212 KB | 260 KB |
| App size, before packing | 3.44 MB | 3.76 MB (+0.32) |

Pins don't wait for the streets. The phone keeps up to 1,000 pieces, about 25 MB.

## 7. Refresh every month
`scripts/street-map-refresh.mjs` makes and checks the files. `--upload` puts them live. `.github/workflows/street-map-refresh.yml` runs it, **by itself on the 3rd of each month** (the owner said yes on 30 Dec 2026), or by hand. It stops, changing nothing, if a file is damaged, a country is missing, or a country shrank by a fifth.

## 8. Going live, on the owner's word
1. Make a Cloudflare key that can only write to `roam-public`. Add it to GitHub as `R2_ACCOUNT_ID`, `R2_MAPS_ACCESS_KEY_ID` and `R2_MAPS_SECRET_ACCESS_KEY`.
2. Merge, then run the job by hand with "Put it live" on. It checks that the live address answers in pieces before it lists the new file.
3. Build and upload a new Roam Plug phone version. Versions already on phones keep using the public server until they update.
4. Switch on the monthly timer, after one run by hand has put files live.

## 9. Roam Fleet
Five maps moved: where a vehicle is now (small and bigger), the fuel pump check, a trip's route, the small one in the edit-trip form, and the busy areas in Trip Analytics. "Map data" is in Settings → Help & Training.

- **The live site's address list.** Fleet only loads data from addresses in `vercel.json` (the root one is the live one). `https://media.roamfleet.co` had to be added, or the streets would be blank on the live site only. Any app with such a list needs the same.
- **The trip map's layout file** came from unpkg.com, which that list refuses. It is now built into the app.
- **Checks:** `playwright.fleetmap.config.ts` hands every page over with the live list on it, and fails if anything is refused or another map company is asked. Phone 393 × 852 and desktop 1440 × 900:
  1. Where is it now, light and dark: streets, car, credit. 2. The bigger map: zoom, close. 3. A tracker gone quiet. 4. Dark switched on with the map open. 5. The file can't be read: plain, then draws itself. 6. The credit fades, and is back when the app opens again. 7–8. Pump check, at the pump and not. 9. A trip's route. 10. A trip with no route. 11. Busy areas, pickups and dropoffs. 12. Map data, light and dark. 13. The edit-trip form.
- Fleet on a phone is always light, so the dark ones are desktop only. The tracker server is outside the test copy: its answers are made up.

## 10. Roam Driver
Six maps drivers and staff can open: on the way to a pickup, waiting at the pickup, on the trip, the trip recorder, a past trip, and where drivers are (staff). Three more in the old trip log page (trip form, route pop-up, weak-signal map) were changed too, but nothing opens that page. "Map data" is in Settings.

- **The ride screens had an empty map box.** The box stretches to fill the screen, so a map at 100% of it got a height of zero. `HudMap` (`RideHud.tsx`) now gives it a real size. "GPS strong" moved to the right, clear of the zoom buttons.
- **Pins and the layout file are built into the app** (`components/maps/mapPins.ts`). They came from cdnjs and unpkg; the live site refuses the second, and neither works with no signal.
- **Driver's own `vercel.json`** is the live address list here, not the root one.
- With no signal the map is plain dark at night, with the line and pins still on it. The streets are not kept on the phone.
- **Checks:** `playwright.drivermap.config.ts`, phone 393 × 852, with the live address list applied: 1–3. the three ride screens; 4. zoom, dark to light, the credit fades; 5. no signal, then it draws itself; 6. the trip recorder; 7. a past trip, opened twice; 8. Map data; 9. the staff map (desktop). 1–3 and 6–8 run in dark and light. The ride, the past trip and the staff map's drivers are made up.

## 11. Dominion and Roam Plug Partners
**Dominion**, eight map pieces behind every screen with a map: the Jamaica map, the border editor and map pins (one piece), a place's, stand's, stop's or route's map (`PinMap` in `platform-ops-ui`), station checks, station sheet → Location, pins to check and add a station (one piece), station analytics, JAA match, and the toll map. "Map data" is at the end of the menu. **Partners**, one piece: the shops list, a shop, and a new shop. "Map data" is in My account.

- **Places and Maps stays light in the dark look** (`streetMap({ light: true })`), dimmed a little as before: its borders, names and labels are drawn for a light map. The fuel, toll and Partners maps follow the look.
- **The Jamaica map and the border editor leave out our town names** (`places: false`). Dominion writes its own area names there, and both together printed most names twice. Street names stay.
- **Dominion's own `vercel.json`** is its live address list: `https://media.roamfleet.co` was added. Partners has no such list.
- The toll map no longer loads pins from cdnjs: it never used them. `mapTiles.ts` and Dominion's CARTO key setting are gone.
- Satellite, Street View and the Google Maps buttons are as they were.
- In Partners' dark look a map that can't be read is dark, not a bright slab.
- **Checks:** `playwright.dominionmap.config.ts`, on phone 393 × 852, tablet 820 × 1180 and desktop 1440 × 900, with Dominion's live address list applied. Light and dark: 1. Jamaica map; 2. one area and the border editor; 3. map pins; 4. a place; 5. a station check; 6. station sheet; 7. pins to check; 8. analytics; 9. toll map; 10. Map data in the menu; 11. JAA match (no map on a phone); 12. no signal, then it draws itself; 13. Partners shop: tap moves the pin, zoom, the credit fades, shops list, new shop; 14. Partners Map data. Once: 15. satellite and back; 16. light to dark at once; 17. Partners with no signal. The toll plazas are made up.
