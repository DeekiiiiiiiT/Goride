# Roam Plug revamp: the plan

The picture of this plan: `docs/plans/Roam Plug at a glance.drawio` (open it in draw.io).

## Where we stopped

- **LIVE on the web, 25 Dec 2026** (#221 the database, #222 the rest): Roam Plug, Dominion's Routes and Countries, the servers. The code review's findings were fixed first. Older notes below that say "not live" were true when written.
  - **What people see until someone does it:** no taxi routes show until the workbook is loaded in Dominion, checked and published. The support WhatsApp and email are still placeholders; the owner gives the real ones last.
  - **Not tried for real yet:** scanning a real fitness and registration, Google sign-in in the new pages, an alert reaching a phone.
  - **Next:** the phone app on the Play Store with phone alerts, then the Mandeville routes checked by a person.
- **Every scenario run in the app on the owner's real phone** (25 Dec, "Roam Plug TEST", not live): all 99 pass (72 on the build before the last one, the rest again on the last). Six faults only the phone app had are fixed: no distances on pages opened directly, downloads that did nothing, Back not leaving the app, last buttons under the phone's own, those buttons unseen on the dark camera page, and a waiting fill that never sent when a weak signal came back. Left: the owner's own look at it; real papers, phone alerts and coming back from Google sign-in can't be tried on the test copy.
- **Slice 6 built, not live: the Dominion pages** (25 Dec). Places and Maps has two new tabs. **Routes:** home, all routes, one route (check each way, publish, take down, history), stands (pin, words, hours, photo), Upload a file, Fares to check, Something's wrong, Suggested routes; each "no" asks why, and the person is told. **Countries:** the ready list, a country's details, kinds of taxi, switch on and off, and how many papers may be read in a day. App code: `routes/` and `countries/` in `apps/admin/src/components/admin/`. Server: `route_file.ts`, `routes_admin.ts`, `countries_admin.ts` in `supabase/functions/explorer/`, migration 20261225232409 (before `explorer` goes out). Checks: `playwright.roads.config.ts`, `dominion_routes_checks.sql`.
  - **Decided while building:** staff check and edit; only the owner publishes, takes down, switches a country or sets the scan number. Someone who asked to be told about a country is always told, even with news alerts off. The emails go one at a time. Leaving unsaved work asks first, also with the browser's Back.
  - **Found and fixed on the way (it is on live today):** a parish border could not be published when a Partners shop stood inside the part that changed. Also: when two places were saved at the same moment, one save failed; now the second waits its turn. Both fixes are in the same migration.
  - **The owner's two workbooks are read whole** (903 and 857 rows). Fewer than half the rows name a town the way our map does, so Dominion asks once for each name and remembers it. Some of the map's own names are long ("Montego Bay Business District") and will show like that in the app.
  - **An analyst can't open Dominion pages on the server today** (the door wants level 900, an analyst is 500). There are no analysts, so nothing was changed.
  - **Next:** a person checks the Mandeville stands, routes and fares; the owner's support contacts; then going live, on the owner's word: migrations, then `platform-catalog`, `explorer`, `partners`, then the apps.

- **Slice 5 built, not live: Find a part and Part** (25 Dec). **Every phone page of the revamp is now built, and the old shell code is gone.** Find a part (All shops, Fits my car) and Part (In N shops, Fits in its place): `FindPart.tsx`, `Part.tsx`, `PartRow.tsx` in `apps/plug/src/app/`; `partKinds.ts` (a picture and an area for each part), `useCar.ts`, `stockPages.ts` in `live/`. Server: `platform-catalog` `/parts` also says which area each part is in; no new migration. Checks: `e2e/plugstock-*.spec.ts`.
  - **Decided while building:** what a shop has comes first in Fits my car. The maker and number stay on each row, or two brake pads look the same. The search is kept in the address. With the vehicle not loaded, it says so and never offers to add one. If only the swaps are in stock, the page offers them.
  - **Deno tests:** always with `--node-modules-dir=none`, or the browser tests stop working.
  - **Next:** the Dominion pages: routes, fares, stands, countries, then the lists for reports, wrong fares and suggested routes.

- **Slice 4 built, not live: Me and Vehicle** (25 Dec). Me, My places and reports, Alerts, Alert settings, Settings, Privacy, Support; Add a vehicle (scan fitness, scan registration, your car, odometer), Vehicle, Log fuel (3 steps and Saved), Service plan, Log service, History, Spending, Papers. App code: `Me.tsx`, `Vehicle.tsx`, `AddVehicle.tsx`, `Fuel.tsx`, `Service.tsx`, `History.tsx`, `Papers.tsx`, `mine.ts`, `carBook.ts`, `settings.ts` in `apps/plug/src/app/`. Server: migration 20261225220926 (after 20261225212539 and before the `explorer` deploy), `my_vehicle.ts`, `my_account.ts`, `service_plan.ts`, `vehicle_papers.ts`. Checks: `e2e/plugroad-mine.spec.ts`, `plug-remove-vehicle.check.ts`, `supabase/tests/plug_vehicle_checks.sql`. 33 old pages are deleted.
  - **Decided while building:** no signal no longer covers the whole app with "No connection"; each page says so and the rest stays open. A service logged with no odometer counts from the last reading by that day. A receipt opens on the page, not in a new tab. The migration stops, changing nothing, if anyone on live has two vehicles by then.
  - **Can't be checked on the test copy:** a real paper or odometer being read (it uses made-up papers), keeping a receipt photo, alerts reaching a real phone.
  - **Before it goes live:** Dominion needs somewhere to write why a report wasn't used, and to set how many paper scans a day the whole app may use (`explorer.app_setting.paper_reads_a_day`, 500 now).
  - **Next:** Find a part and Part, then the Dominion pages, then deleting the leftover old shell code.
- **Slice 3 built, not live: Go and Help** (25 Dec). Go, Where to?, Ways to get there, Route, Fare is wrong, Suggest a route, a stand's Routes tab, taxis in Search, saved routes; Help on foot and driving, nearest help, Share where I am. App code: `trips.tsx`, `Go.tsx`, `Help.tsx`, `share.ts` in `apps/plug/src/app/`. Server: migration 20261225212539 (after 20261225203834 and before the `platform-catalog` and `explorer` deploys), `nearbyRoutes.ts`, `countryRoutes.ts`, `plug_things.ts`. Checks: `e2e/plugroad-go.spec.ts`, `supabase/tests/plug_routes_checks.sql`. The phone app needs a new build for its Share (`@capacitor/share`).
  - **Decided while building:** two taxis are offered only when no single taxi goes there, or when two cost less. The Go list is headed "Taxis from {town}", not "Popular": we don't count trips, so we don't claim it. Share where I am only offers a position found just then, never an old one.
  - **Before it goes live:** the Dominion pages to add, check and publish routes, and lists for `explorer.fare_report` and `explorer.route_suggestion`. Until then Go has no routes on live. Someone also has to check the Mandeville stands, routes and fares.
  - **Next:** Me pages, Vehicle (scan the papers), Find a part and Part, then the Dominion pages.

- **Slice 2 built, not live: the look, the shell and the first pages** (25 Dec). New app code is in `apps/plug/src/app/`: Welcome, Country, Not here yet, Town, Sign in, New password, Nearby (list, map, filter), Search, Place, Something's wrong, Add a place (3 steps and Sent), Shop, Me, Saved, plus simple Go and Help pages until theirs are built. Server: migration 20261225203834 (must run before the `platform-catalog` and `explorer` deploys), `nearbyRoutes.ts`, `plug_things.ts`. The old pages they replace are deleted; Vehicle, fuel, parts, inbox, settings, privacy and support are still the old look under the new bar. Checks: `plugroad-screens.spec.ts` (phone, small, tablet, desktop), `plugstock-*.spec.ts`, and the CI set in `playwright.plug.config.ts` (use `PLUG_E2E_BUILT=1` in a Windows worktree).
  - **Before it goes live:** Dominion needs a list for `explorer.place_report` ("Something's wrong"), or nobody sees what people send. It also needs a way to tell people in `explorer.country_interest` when a country opens.
  - **Later clean-up:** `shell/actions.ts`, `fill.ts`, `bind.tsx` and `click.ts` still hold code for the deleted pages. It goes when the last old page goes.
- **Slice 1, part B built, not live: shops have their own country.** `partners.business.country` (Jamaica unless said). Clock, day, week, areas, pin and WhatsApp rule come from the country; the database checks them and names the box on the form. Migration `20261225201404_plug_shops_country.sql`, after part A's and before the server goes out. Checked with a made-up store in a made-up country (`supabase/tests/plug_shops_country_checks.sql`). **Still Jamaica on purpose until slice 6:** the Partners app's own screens and prices in J$, the morning emails' run, Roam's admin log, 7-digit supplier and customer phone numbers, and Roam Plug's WhatsApp link (`apps/plug/src/live/stock.ts` puts a 1 in front; it must use the country's dial code).
- **Dominion drawings: 20 of 20 back and checked, §23.** Next: the new Roam Plug screens from batch 1 (shell, Start, Nearby).
- **Slice 1, part A built, not live: countries.** `geo.country` with Jamaica in it, every place's country filled from its pin, one pin check on the server in place of four, and `GET /v1/countries` and `/v1/countries/:code`. Tested with a made-up second country (`supabase/tests/plug_countries_checks.sql`). The migration must run before the server goes out. **Left in the database part:** the emergency numbers and transport types in the pack, making the country required, and Dominion's "Outside Jamaica" wording.
- **25 Dec 2026, night: owner said keep building.** Slice 1 started with the database part (countries), which needs no drawings. Batch 3 is with the owner to draw.
- **START HERE (25 Dec 2026, evening): paused by the owner before building.** DSH gave a second opinion (`roam-plug-revamp-second-opinion.md`). Each point was checked and answered in §19; this plan already holds the changes. No app code changed yet.
- **25 Dec 2026, afternoon:** plan checked against the latest main (27b017199), §18.
- **Drawings, batch 1 is written:** `docs/stitch/plug-revamp-phone-prompt.txt`, screens 1 to 25 (Nearby, Start, Go). **Drawn, 25 of 25, and checked: no redraws, §20.** Export: `C:/Users/deeki/Downloads/stitch_roam_plug_nearby_screens/stitch_roam_plug_nearby_screens`. Next: batch 2 (Vehicle, with Find a part and Part), then batch 3 (Help, Me, Support, the shared states), then the Dominion file.
- **Drawings, batch 2:** `docs/stitch/plug-revamp-phone-prompt-batch-2.txt`. 24 came back and were checked, §21. 19 are used; 5 are the old way to add a vehicle and are dropped. Export: `C:/Users/deeki/Downloads/stitch_roam_plug_vehicle_parts PHONE/stitch_roam_plug_vehicle_parts`.
- **Drawings, batch 3 is written, with the owner to draw:** `docs/stitch/plug-revamp-phone-prompt-batch-3.txt`, screens 50 to 67 (scan the papers, Help, Me, Support, shared states). Then the Dominion screens.
- **25 Dec 2026, morning: first full draft.** The owner chose the look: Transit signs (§13).

## 1. Goal

**Anyone on the road, on foot or driving, in any country, opens Roam Plug and finds what is around them, how to get where they're going, and who can help.**

- **Who it's for:** everyone on the road. People on foot first, because today's app forgets them. Drivers get the same app plus a few extras for their vehicle.
- **Where:** the world. Jamaica is the first country, not the brand.
- **What it removes:** asking strangers "where do I get a taxi to…?", "how much is the fare?", "where is the nearest…?"
- **How we know it worked:**
  - Someone with no car and no account finds their taxi, where to get it and the usual fare in **3 taps or less, counted on the Go tab from picking the town in the list**.
  - No screen outside a country's own content says Jamaica, parish, J$ or 876.
  - A second country can be switched on by filling in its country pack, with **no app code changed**.

**The two questions every screen must pass**
1. Does this help someone on foot?
2. Would this make sense in another country?

## 2. Today (checked 25 Dec 2026, in the code)

| # | Fact | What it means |
|---|---|---|
| 1 | The app has 76 addresses (routes) and 69 screens made from old drawings | Too many. Several are the same screen in another state |
| 2 | Those screens hold drawn sample text, and about 2,300 lines of separate code swap the real facts in | This is why old sample text kept showing up. The revamp builds real screens and removes this layer |
| 3 | The app's own description says "Free fuel prices, garage, and places for **Jamaican drivers**" | Wrong on both counts: country and people |
| 4 | 63 of the app's code files mention Jamaica, parish, J$ or 876 | The country must come from one place |
| 5 | The server refuses any pin outside a box around Jamaica, in 4 separate copies of the same check | No other country can be added until this changes |
| 6 | Bottom bar today: Explore, Garage, Map, Inbox, Account | Garage has a main spot; walking and taxis have none |
| 7 | Screens for signing up by phone number and code still exist, though phone sign-up was dropped | Remove |
| 8 | Places already work the way you drew them: one place holds many services (a gas station with a restroom and ATM) | Keep. This is the heart of the new app and already works for people on foot |
| 9 | Place types already include hospital, police, pharmacy, bus terminal, hotel, beach and supermarket | People on foot can be served without rebuilding the map |
| 10 | "Taxi stand" exists only as something attached to a bus terminal, not as its own place | It must become a place of its own |
| 11 | On 24 Dec the live map had 62 gas stations and 12 toll plazas | Almost nothing on it yet for someone on foot |
| 12 | Shops from Roam Plug Partners went live on 24 and 25 Dec: their stock, their own photos, a weekly count of looks and taps, and a list of parts nobody had. Live has no approved shop yet | All of it is kept: §7a |
| 13 | That new work has Jamaica written in: the week's start and opening hours use Jamaica's clock, phone numbers get 876, WhatsApp numbers must be 876 or 658, "near me" ignores a phone outside Jamaica | Comes from the country pack too, in the app, the server and the database |
| 14 | The four newest screens (Find a part, Part, parts list, Shop) are real screens, not old drawings | Their working parts are kept; only the look changes |

## 3. The new shape of the app

### Bottom bar

| Tab | The question it answers | Who |
|---|---|---|
| **Nearby** | What's around me? | Everyone |
| **Go** | How do I get there, and what's the fare? | Everyone; made for people on foot |
| **Help** | Something is wrong. Who can help? | Everyone |
| **Me** | My saved things, my vehicle, my settings | Everyone |
| **Vehicle** | My car's fuel, service, papers and parts | Shows only after someone adds a vehicle, between Help and Me |

- **Alerts** sit behind one bell in the top bar. **Search** is an icon in the top bar.
- **Add a place** is a + button on Nearby, not a tab.
- Nobody is asked for a vehicle when they join. It's a button in Me.

### On foot or Driving

One switch at the top of Nearby. Neither comes first (owner, 25 Dec 2026): the first time the app opens it asks "Are you a driver or a pedestrian?", with two equal buttons, and opens Nearby that way. The app remembers the last choice.

| | On foot | Driving |
|---|---|---|
| Shown first | Taxi stands, food, restrooms, ATMs, pharmacies, shops | Fuel, air, parking, mechanics, tolls, food |
| Distance | How far away: "300 m" | How far away: "1.2 km" |
| Directions open as | Walking | Driving |
| Hidden | Nothing. Everything can still be searched | Nothing |

**Distances are honest.** The app knows only the straight line, so it says "300 m away" and never "4 min walk": a river or a highway in between would make the minutes wrong. **Walk to the stand** opens the phone's own maps, which know the real way and the real time.

**No location? Pick a town.** When location is off or refused, Nearby and Help show a **Choose a town** button in the top of the list and use the middle of that town. Today's app quietly pretends the person is in Kingston; that goes. The app never sends the server a place the person isn't in or didn't pick.

### Country pack

Everything that changes from country to country lives in one record per country:

- name, status (building, live, off) and map area
- currency and how money is written (Jamaica: J$)
- what its areas are called (parish, state, county) and the list of them
- phone number format, emergency numbers, time zone, km or miles
- its public transport types (Jamaica: route taxi, rural stage carriage)
- which day its week starts on, for the shops' weekly numbers
- its fuel grades, tolls and price sources
- **which papers a vehicle needs to be added** (Jamaica: Certificate of Fitness and Registration), how their dates are written, and how they're read
- which parts of the app are on there

**How the app picks the country:** from the phone's location. If that's off, the person picks from a list. They can change it in Me. If the country isn't live, the app shows "Roam Plug isn't in {country} yet" with one button, **Tell me when it is**, and a way to look at a live country. That button asks them to sign in and uses their account's email. One email when the country goes live, then the request is deleted. They can take it back in Me → Alert settings.

## 4. Taxi network

It comes in two stages. **The route and fare guide comes first. Live taxi counts come second.**

### Stage 1: route and fare guide

Where are you going → which taxi → where to get it → the usual fare.

- Works with no account and no drivers signed up.
- **Vehicles in the first version: route taxis and rural stage carriages.** They're the only two types in your workbooks. Others are added in the country pack later.
- **Who checks and publishes:** Roam staff check a route in Dominion, and the owner publishes it. Every change is kept in a history.
- **A route shows only when all three are true:** the stand at the end you leave from is pinned on the map, its fare is checked, and it's published.
- **Start in Mandeville.** Your two workbooks agree on more routes there (about 72) than anywhere else. Next: Montego Bay (68), Spanish Town (55), Ocho Rios (45).

What the workbooks hold: 857 service rows, 903 fare rows, fares from J$120 to J$410. About 500 routes appear in both files. Four parishes (Hanover, St. Mary, Portland, St. Thomas) have fares but no service details. Neither file has map locations, so **every stand must be pinned by a person.**

**The files list routes one way, toward the main town** (Christiana → Mandeville, never back). Only one pair in 900 is listed both ways: Duncans and Discovery Bay, J$250 each way. Read as they are, someone standing in Mandeville would find no taxi at all. So **each route has two ways, and each way is checked on its own:**
- The way in the file loads as "to check". The way back is made too, as "not known", with no fare.
- When staff check a route, the way back is one more tick: **It goes back too**, with the same fare filled in to accept or change.
- Only a way that a person ticked can be published. The app never assumes one.

**Cleaning while loading:** "Route Taxi" and "Route taxi" (21 rows) count as Route Taxis. The same row listed twice loads once (Rennock Lodge → Downtown is there 3 times). "Via" typed in a town name goes in its own field. A route listed from both ends becomes one route. Anything it doesn't recognise is shown to staff, never dropped.

### Stage 2: live taxi counts

- At a stand, people see how many taxis are there: None, 1–2, 3–5, 6–9 or 10+. And how old that number is.
- A person taps **I'm waiting**. Drivers see how many people are waiting at that stand for that route.
- **Privacy:** both sides see numbers only. Never a name, a location or a history.
- **At stands only.**
- "No taxis" and "No live count here" are two different messages. The app never guesses.
- The driver's side goes in **Roam Driver**, which already has driver sign-in and location.
- It starts at one stand in one town, together with that town's taxi association.
- It gets its own plan just before it's built. Your drawing (page 1 for how it works, page 3 for the gaps) is the starting point.

### Not being added
- **Roadside pickups.** Owner, 25 Dec 2026.
- Hailing or booking one driver, seat booking and paying fares in the app.

## 5. Build order

Slices 1 to 4 go live **together** as the new Roam Plug, so nobody sees half an old app and half a new one. To keep that day small and safe:
- **The database and server part of slice 1 goes live first, by itself.** Nobody sees it. Today's app, Dominion, Fleet and Partners keep working on it for a few days.
- **The owner tests each slice when it's built,** on this session's own link, not all four at the end.
- **The old version can be put back in minutes:** the website's last version is kept ready, and old calls keep working until the new app has been live for 30 days.
- **The phone app follows the website** by a week, once the website has run without trouble.

 Slices 5, 6 and 7 go live on their own, in any order. The shop's page is part of slice 1, because it's a Place page.

| Slice | What | Done when |
|---|---|---|
| **1. World base and new shell** | Country pack, new bottom bar, On foot / Driving, Nearby, place pages, search, add a place, Me, sign-in, welcome | Someone on foot can use every part without an account, except saving and adding |
| **2. Go: route and fare guide** | Routes, stands and fares in Dominion; load both workbooks; the Go tab; Mandeville checked | A person in Mandeville finds their taxi and fare |
| **3. Help** | Emergency numbers, nearest hospital and police, roadside help, share where I am | Help opens and works with no signal |
| **4. Vehicle** | Garage, fuel log, service, papers, Find a part and Part, moved into the new look | Everything a vehicle owner can do today still works, and everything in §7a |
| **5. Live taxi counts** | One stand, then one town | Own plan |
| **6. Second country** | Fill in a pack, load places, switch on | No app code changed |
| **7. Ask a shop to hold a part** | Planned by the Partners session (`plug-store-stock.md` §16, on its own branch until merged). Fitted to this app first: asked from Part and Place, listed in **Me → My holds**, answered in **Alerts** | Own plan. Waits for slices 1 to 4 and the first real shop |

**Later, each with its own plan:** booking a mechanic, paying to use a facility, buying parts in the app, booking online vehicle services (all through Roam Plug Partners), reviews, more transport types, trips with a change of taxi in more than two parts.

## 6. Users and permissions

| Action | No account | Signed in | Roam staff (Dominion) | Owner (Dominion) |
|---|---|---|---|---|
| See places, routes, fares, parts, shops, help numbers | yes | yes | yes | yes |
| Save places and routes, get alerts | asks to sign in, then finishes the save | yes | – | – |
| Add a place, report something wrong | asks to sign in | yes | – | – |
| Vehicle, fuel, service, papers | asks to sign in | own only | no | no |
| Check places, routes, stands, fares | no | no | yes | yes |
| Publish a route or fare | no | no | no | yes |
| Switch a country on or off | no | no | no | yes |

The server decides all of this. One person can never see another person's vehicle, saved places or reports.

## 7. Screens

Every screen also has: loading, no signal (shows the last saved copy and its age), and "Couldn't load. Try again". These are drawn once and shared.

### Start (3)

| Screen | What's on it |
|---|---|
| **Welcome** | One picture, one line, **Start** (goes to Nearby, no account needed), **Sign in** |
| **Your country** | Only if location is off or the country isn't live. List of live countries, **Use my location**, **Tell me when it is** |
| **Sign in** | Google or Apple (the phone's own first), email and password, **Create account**, **Forgot password**. Privacy agreement is ticked here. After sign-in the person lands back where they were |

Location is asked for when it's first needed, not at the start. If refused, the person chooses a town (§3).

### Nearby (8)

| Screen | What's on it |
|---|---|
| **Nearby** | Map and a pull-up list. On foot / Driving switch. Row of services that changes with the switch. Bell, search, **My location**, **+** |
| **Filter sheet** | Open now, how far (500 m, 1 km, 2 km, any; when Driving 2, 5, 10 km, any), type, and what's there (restroom, ATM, parking). **Show {n} places**, **Clear** |
| **Search** | One box for places, services, towns, routes and parts. Recent searches. Results grouped. A part opens **Find a part**, with or without a vehicle. Nothing found: **Add this place** |
| **Place** | Name, open or closed, how far, photos, everything available there, prices where it has them. **Directions**, **Call**, **Save**, **Share**, **Something's wrong**. Two tabs when a place has a list of its own, so one screen does one job: a taxi stand has **Routes** and **About**; a shop has **In stock** and **About** (§7a) |
| **Photos** (full screen) | A shop part's own photos: ✕, "2 of 3", swipe, pinch, double tap. Below: the part, new or used, the shop, the price, **Call** |
| **Something's wrong** (sheet) | Closed, moved, wrong hours, wrong price, not here, other. **Send** |
| **Add a place** | 3 steps: what it is, where it is (pin and photo), details. **Send**. Weak GPS shows a "move outside" tip on the pin step |
| **Sent** | Thanks, **Add another**, **Done** |

### Go (5)

| Screen | What's on it |
|---|---|
| **Go** | From (my location) and **Where to?**. Saved trips, recent trips, popular from here |
| **Ways to get there** | Each way as a card: taxi type, from → to, usual fare, how far the stand is. A trip with one change shows both parts and the total fare. **Directions** is always there as a last card. Nothing found: "No taxi found for that trip", **Try a nearby town**, **Suggest a route** |
| **Route** | From → to, via points, taxi type, usual fare and the date it was checked, the stand on a small map. **Walk to the stand**, **Go the other way**, **Save**, **Share**, **Fare is wrong** |
| **Fare is wrong** (sheet) | What did you pay? **Send**. It never changes the fare by itself; it goes to Dominion to be checked |
| **Suggest a route** (sheet) | From, to, and if known: which taxi, the fare, where you get it. **Send** |

Slice 5 adds the live count and **I'm waiting** to the stand and the route.

### Help (3)

| Screen | What's on it |
|---|---|
| **Help** | Big call buttons for police, ambulance and fire from the country pack. **Share where I am**. Nearest hospital, police station, pharmacy. When Driving: towing, tyre, mechanic, fuel |
| **Nearest help** (list) | Open ones first, how far, **Call**, **Directions** |
| **Share where I am** (sheet) | Shows the spot in words and on a map. Opens the phone's own share. Roam doesn't keep it |

Emergency numbers are saved on the phone, so Help works with no signal.

### Me (8)

| Screen | What's on it |
|---|---|
| **Me** | Name, saved, my reports, **Add a vehicle**, country, alerts, privacy, **Support**, **Sign out** |
| **Saved** | Places and routes. Swipe or ⋯ to remove |
| **My places and reports** | Each one: being checked, live, or not used with the reason. **Take back** while it's being checked |
| **Alerts** (from the bell) | List, newest first. Tap opens the thing itself |
| **Alert settings** | One switch per kind |
| **Settings** | Country, km or miles, light or dark |
| **Privacy** | What's kept, **Download my data**, **Delete my account** |
| **Support** | Search the questions, the questions by kind, **WhatsApp us**, **Email us**. Named Support so nobody mixes it up with the Help tab, which is for trouble on the road |

### Vehicle (14)

| Screen | What's on it |
|---|---|
| **Vehicle** | The car, what's due next, this month's fuel. **Log fuel**, **Log service**, **Find a part**. One vehicle for each person, so nothing to switch |
| **Add a vehicle** | Same idea as Roam Fleet: **scan the fitness, check it, scan the registration, check it**, is this your car, odometer. Both papers are needed. Then the new Vehicle tab opens on the car, with "Vehicle added" floating over it |
| **Edit or remove** (sheet) | **Save**, **Remove vehicle** with a check first |
| **Log fuel** | Scan the odometer, check the number, station and amount. Saves with no signal and sends later |
| **Fuel saved** | What it cost, how it compares, **Done** |
| **Service plan** | What's due, by date and distance |
| **Service item** | What it is, when it was last done, the parts that fit, **Log it** |
| **Log service** | What was done, date, odometer, cost, photo. **Save** |
| **History** | Fuel and service in one list, filter by kind |
| **Spending** | By month, fuel and service |
| **Papers** | Licence, fitness, insurance with their end dates |
| **Paper reminder** (sheet) | End date, when to remind. **Save** |
| **Find a part** | Two tabs. **All shops**: search every shop by name or number, works with no vehicle. **Fits my car**: the car's parts by kind, "In 3 shops · from J$8,200", and an **In stock only** switch |
| **Part** | The part, its number with **Copy**, whether it fits. Then the shops that have it: photo, shop, distance, price, new or used, how fresh, **Call**. When there are checked swaps, a second tab: **Fits in its place** |

**Find a part and Part work with no vehicle and no account,** as today. With no Vehicle tab they open from Search and from **Parts stores** on Nearby.

Tolls become part of a toll plaza's own Place page and show under Driving.

### Dominion: Routes and fares (6)

A new page set under Places and Maps, in its approved look. It holds reference facts only, never who searched or who's waiting.

| Screen | What's on it |
|---|---|
| **Routes home** | By area: published, waiting to be checked, missing a stand, missing a fare |
| **Routes list** | Search and filter by area, type and state. **Add route**, **Upload a file** |
| **Route** | From, to, via, type, stands, fare and its history. **Save**, **Ready to publish**, **Publish** (owner), **Take down** |
| **Stand** | Pin, photo, entrance, hours, which routes leave from it. It's a place on the map like any other |
| **Upload a file** | Choose file, see what's new, changed or the same name spelled two ways, then **Load**. Loading the same file twice adds nothing |
| **Fares to check** | Reports from people beside today's fare. **Use this fare**, **Keep ours** |

A small **Countries** page holds the country packs: list, one country, **Switch on**, **Switch off**.

**Count: 41 in Roam Plug, 8 in Dominion, plus one shared set of loading, empty, error and no-signal states.** Down from 76 addresses.

Some screens are drawn more than once because they look different: Nearby on foot and driving, and a Place page for a gas station, a taxi stand and a shop. So the phone file has more drawings than screens.

## 7a. Shops and parts: what must be kept

Live since 24 and 25 Dec 2026. The full rules are in `plug-store-stock.md` §5, §13 and §15 (R1 to R40). The revamp changes how it looks, never how it works.

| Kept | Where it goes now |
|---|---|
| A shop's page: front photo, name, "Checked by Roam", open or closed, address, how fresh its stock is, **Call**, **WhatsApp**, **Directions**, **Share** | Place, **About** |
| Its parts, with a search and "Fits your car" first | Place, **In stock** |
| Opened from a part that has since been sold: "Just sold out". A shop that left: "This shop isn't on Roam Plug" | Place |
| The shop's own photos, only after Roam checked them. No photo: an icon, same size, nothing jumps. **Roam never puts an example picture there** | Every part row, Place, Photos |
| Full-screen photos: swipe, pinch, double tap, Android's Back closes only the photos | Photos |
| **The weekly count:** looked, Call, WhatsApp, Directions. Each phone counts once a week for each. Looked counts when a shop's page opens, on either tab. A tap on Call counts from a part's row, from Photos and from the shop | Place, Part, Find a part, Photos |
| **"Nobody had it":** a search with no result, or a part with no shop and no swap, is told to Roam after 2.5 seconds, once a week for each phone. Typing in the main Search doesn't count; opening Find a part from it does | Find a part, Part |
| Never how many a shop has. "In stock" only. No price: "Ask for the price" | Everywhere |
| "Fits your car" only when it's sure. Otherwise "Ask the shop if it fits" | Part, Find a part, Place |
| Nearest first; without a location, cheapest first. The phone works out the distance and never sends where it is | Part, Find a part |
| "Call before you drive", once per page. "Call first" after 14 days with no change | Part, Find a part |
| Stock is never shown from an old saved copy. No signal: "Couldn't load" and **Try again** | All of them. This is the one place where "show the last saved copy" doesn't apply |

**Checked at the end:** the store's own page in Partners must show the same numbers for the same taps as before the revamp.

## 8. What happens to today's screens

| Today | Now |
|---|---|
| Explore, guest view, station list, filters | **Nearby** and its filter sheet |
| Station, mechanic, facility, shop and other place pages | **One Place page** that shows what that place has |
| In-app directions page | Opens the phone's own maps |
| Tolls page | Toll plaza's Place page |
| Search and empty search | **Search** |
| Map tab: choose type, pin, poor GPS, GPS problem, details, submitted, submitted message | **Add a place**, 3 steps, and **Sent** |
| Contributions, pending, approved, withdraw | **My places and reports** |
| Help map a parish | Removed. Staff do coverage in Dominion |
| Splash, welcome, how it works, permissions, consent | **Welcome** and **Sign in** |
| Phone sign-up, phone code | Removed |
| Profile, account, settings, notifications settings, privacy | **Me** and its pages |
| Help with its questions and WhatsApp | **Me → Support** |
| Inbox tab | **Alerts** behind the bell |
| Garage, vehicle pages, schedule, service, history, spend, papers | **Vehicle**, everything kept |
| Fuel: scan, confirm, details, saved, first save, error, offline | **Log fuel** and **Fuel saved**; error and no-signal are states |
| Parts, results, find, part | **Find a part** and **Part** (§7a) |
| Paused page | Kept, used when a country or a part of the app is switched off |
| Loading and empty addresses | Removed. They're states, not screens |

**Removed for good:** the old-drawing screens and the code that swaps facts into them.
Old shared links still open the right page:

| Old address | Opens |
|---|---|
| `/stations/:id`, `/stations/:id/directions`, `/places/:id` | That place |
| `/parts/:partId` | That part. `/parts/find`, `/parts`, `/parts/results`: Find a part |
| `/tolls` | Nearby, Driving, tolls picked |
| `/explore` and everything under it, `/filters`, `/gps`, `/offline`, `/pending` | Nearby |
| `/map` and its steps | Add a place |
| `/contributions`, `/contributions/approved`, `/map/withdraw` | My places and reports |
| `/garage/:id` and its pages | The same page of that vehicle. `/garage/:id/remove`: the vehicle, never the remove step |
| `/fuel` and its steps | Log fuel |
| `/inbox` | Alerts |
| `/account`, `/settings`, `/account/privacy`, `/account/notifications` | The matching page in Me |
| `/help` | Support |
| `/reset` | Set a new password, as today |
| `/signup`, `/login`, `/otp`, `/consent`, `/profile`, `/how`, `/permissions` | Sign in, or Nearby when already signed in |
| Anything else | Nearby |

## 9. Rules

1. The app never says Jamaica, parish, J$ or 876 unless the country pack put it there.
2. Money is always written the way the country pack says. In Jamaica that's J$.
3. A fare is a **usual fare** with the date it was checked. Never a promise.
4. A fare on two parts is the two fares added together. No rounding.
5. A fare with nothing checked isn't shown at all, and never as 0.
6. Checked by a person before it's live: places, stands, routes and fares.
7. Someone's location is never stored. For the nearest places the phone sends a point rounded to about 1 km; the exact distance is worked out on the phone. A place they add stores that place's pin only.
8. Nobody needs an account to look. Signing in is asked only at the moment of saving or adding.
9. The app never tells people what Roam doesn't have. It offers the next step instead.
10. Every feature in a country is on for everyone there, or off for everyone there.
11. Everything in §7a, and the rules it points to.
12. No made-up location, ever: not Kingston, not the middle of a country.
13. The privacy box starts empty. The person ticks it.
14. Every photo sent in loses its hidden place and time on the server before it's kept. The phone already does this today; the server doesn't check. Partners has the code for it.
15. English only for this revamp. No language button until there's a second language.
16. **One account is one person, with one vehicle (owner, 25 Dec 2026).** The app is free; more than one vehicle may be a paid option later. No sharing an account, no family or team. The server refuses a second vehicle, not only the screen. **Add a vehicle** goes away once there is one. To change cars: remove it, then add the new one. No "upgrade" button or price anywhere until that option exists.
17. **A vehicle is added from its papers (owner, 25 Dec 2026).** Both papers are photographed or uploaded; nobody picks a make and model from a list. What the scan can't read, the person types on the check screen. If scanning is down or the day's limit is reached, they come back later and carry on where they stopped. The app keeps the details, never the picture. It never reads or keeps the owner's name, address or TRN, and doesn't ask whether the car is theirs: people drive a parent's or a company's car.

## 10. Data

Kept as they are: places and what's attached to them, vehicles, fuel logs, service, papers, parts, shops with their stock and photos, the weekly counts, "nobody had it", accounts.

| New or changed | Holds | Rule |
|---|---|---|
| **Country** (new) | The country pack | One per country code. Only the owner changes its status |
| **Area** (kept: the map areas Dominion already has) | Countries, parishes, towns, communities, as shapes on the map | **No second list.** Jamaica is already the top one (JM), and every area knows the one above it. A new country's shapes are loaded into the same place |
| **Place** (changed) | Gains its country | **Filled by the database from the pin,** by the same step that fills the parish today. So the station checks, the JAA list, Partners' shops, Fleet's stations and Dominion need no change to add a place. A pin in no known country is refused |
| **Taxi stand** (new place type) | A stand is a normal place, plus entrance and photo | So search, map, reports and checking all work for it from day one |
| **Transport type** (new) | Route taxi, rural stage carriage | Belongs to a country |
| **Route** (new) | Two ends, via, type, and for each way: not known, to check, ready, published or taken down | The same two ends, via and type can't exist twice, whichever way round they're written |
| **Route stand** (new) | Which stands a route leaves from, and at which end | Each end can have more than one. A route shows from an end only when that end has a pinned stand |
| **Fare** (new) | Amount, which way it's for, currency, date checked, who checked | Never overwritten. A new fare ends the old one |
| **Vehicle** (changed) | Gains plate, chassis, engine number, colour, fuel, plus which papers were scanned and when | Own row only. Removing it hides it and wipes the plate, chassis and engine number; its history stays (finding 27). Two people may add the same car. Vehicles added before this stay, with **Scan your papers** on the Vehicle page |
| **Upload row** (new) | Every workbook row as it came, and what became of it | The same row loads once |
| **Town name** (new) | Other spellings (Blackriver, Black River) | Points to one town |
| **Saved item**, **Fare report**, **Route suggestion**, **Country interest** (new) | What people save and send | Own rows only; deleted with the account. Country interest also goes once its email is sent |

Only the server reads and writes these. Nothing is open to the public directly.

**Safe order:** 1) add the country, empty allowed; 2) the database fills it from the pin on every new or changed place; 3) fill in what exists and check that every count is the same; 4) list the places left without one and fix their pins; 5) switch the lists and checks to it; 6) only then make it required. Dominion, Roam Fleet and Partners are checked at each step, by adding one place from each.

**Where Jamaica is written in today, and what replaces it**

| Where | Now | Becomes |
|---|---|---|
| Finding a place's parish | The first 4 letters of its area code | The area above it in the list |
| Dominion's "outside Jamaica" mark | A box around Jamaica | "Pin isn't in its country" |
| The four pin checks | The same box | One check by country (§11) |
| Shops' WhatsApp numbers | Only 876 and 658 | The country's phone format. Kept with the country code in front |
| Partners' list of 14 parishes | Typed in the code | The country's areas |
| A shop's stock days, opening hours and weekly numbers | Jamaica's clock, Monday | The shop's country: clock and first day |
| On the phone: "near me", call and WhatsApp links, J$, the week | Jamaica | The country pack |

All of it is slice 1's database and server part, tested with a made-up second country **and a made-up shop in it.** Partners' own screens keep Jamaica until a second country is real.

## 11. Server

| Call | Gives back | Checks |
|---|---|---|
| Countries and one country pack | What the app needs to look right there | Live countries only |
| Nearby and search | Places, stands and routes, nearest first | Country and map area given; limited per person per minute |
| Towns to go to | Matches as the person types | Published routes only |
| Ways to get there | Straight routes first, then ones with one change, cheapest total first | At most one change |
| One route | Route, stands, usual fare | Published only |
| Fare report, route suggestion, "tell me when" | Received | Signed in; the same one twice counts once |
| Dominion: routes, stands, fares, upload, countries | Lists and saves | Roam staff; publishing and countries are owner only |

### The calls, exactly

Rules for all of them:
- Text up to 80 letters, ids checked, body up to 8 KB. Anything else: 400 with `{ error }` in plain words.
- Lists give `{ rows, next }`: 50 at a time, 200 at most for one question.
- **Limits, counted by connection when signed out and by person when signed in:** 60 a minute for looking, 30 a minute for searching while typing. Over it: 429, "Wait a minute, then try again".
- Kept for 60 seconds, never longer when old. Countries: 1 hour.
- Not there, not published or someone else's: always 404, so nobody can tell which.

| Call | Takes | Gives | Order |
|---|---|---|---|
| `GET /v1/countries` | – | live ones: code, name, map area | name |
| `GET /v1/countries/:code` | – | the pack | – |
| `GET /v1/nearby` | country, lat and lng (rounded), types, open now, metres up to 50,000 | places: id, name, type, pin, hours, one price, what's there | nearest, then name, then id |
| `GET /v1/search` | country, words (2 letters or more), lat and lng if known | 5 each of towns, taxis, places | best match, then nearest |
| `GET /v1/places/:id` | – | the place; for a stand, its routes | routes by town |
| `GET /v1/towns` | country, words, from | id, name, area, straight fare if there is one | starts with the words, then name |
| `GET /v1/ways` | from town, to town, lat and lng if known | up to 10: one or two taxis, stands, fares, total | straight first, then cheapest, then nearest stand, then id |
| `GET /v1/routes/:id` | way | towns, via, type, stands, fare, date checked | – |
| `POST /v1/fare-reports` | route, way, amount, when | `{ ok }` | – |
| `POST /v1/route-suggestions` | from, to, type, fare, where | `{ ok }` | – |
| `POST /v1/country-interest`, and `DELETE` | country | `{ ok }` | – |
| `GET`, `PUT`, `DELETE /v1/saved/:kind/:id` | – | saved places and routes, 200 at most | newest |
| `POST /v1/vehicle-papers/read` | which paper, one photo (JPEG, PNG, WebP, HEIC, 8 MB) or a PDF's first page | a read id, the details, what to check again | – |
| `POST /v1/vehicles` (changed) | both read ids, the person's corrections, odometer, nickname | the vehicle | – |

- **Fare reports:** 1 for each person, route, way and day; 10 a day in all. The amount must be from a quarter to four times the usual fare; outside that the app asks "Are you sure?" and staff see it marked. No fare ever changes by itself, however many reports.
- **Route suggestions:** 5 a day. **Places added:** 20 a day.
- **Paper scans:** signed in only, 10 an hour and 20 a day for each person, with a daily limit for the whole app set in Dominion, because each scan costs money. A read id is the person's own, works once, and ends after 24 hours. A vehicle without both is refused.
- **Every change** carries a key from the phone, so sending it twice does it once.
- **Dominion's calls** need the staff sign-in with the second step. Publish, take down and switching a country also need the owner. Lists 50 at a time. A workbook: 2 MB, 5,000 rows. Two people changing the same route: the second is told and sees the new one.
- Today's `/places` gives every place with no limit. The new app doesn't use it; it's removed 30 days after the new app is live.

The stock calls, the count call and the "nobody had it" call stay as they are, except that the week, the clock and the phone format come from the shop's country.

The four copies of "is this pin in Jamaica?" become **one** check: "is this pin in its country?"

## 12. Edge cases

| Situation | What happens |
|---|---|
| Location refused | Choose a town, on Nearby, Go and Help. Everything still works |
| Person is in a country that isn't live | "Roam Plug isn't in {country} yet", **Tell me when it is**, or look at a live one |
| Someone near a border or travelling | Country follows the location; the app asks once before it changes |
| No signal | Last saved copy with its age. Help still works. Fuel logs and reports are kept and sent later |
| Two towns with the same name | Shown with their area |
| Route has two different fares in the files | Not published until a person checks it |
| A stand moves or closes | Its routes stay, with "stand is being checked" and no walking directions |
| Fare changes while someone is looking | Next time it opens they see the new one and its date |
| Person signs in halfway through saving | The save finishes by itself |
| Same report sent twice | Counts once |
| Account deleted | Saved items, vehicles and reports go. A place already on the map stays, with no name on it |
| Phone left on an old version of the app | Old calls keep working until the new version is out on the web and in the store |
| Someone in Mandeville looks for Christiana | Found, once staff have ticked that it goes back too |
| Only one end of a route has a pinned stand | It shows from that end only |
| A shop sells the part while someone is looking | "Just sold out", with the rest of its stock |
| Someone on foot, with no vehicle, looks for a part | Search, then Find a part. Nothing asks for a car |
| A paper can't be read | "We couldn't read it", **Try again**. After two tries the check screen opens with what was read, and the person types the rest |
| The two papers have different chassis numbers | "These are for two different cars", **Scan again**. They can't go on |
| The wrong paper is scanned | "This looks like a registration", **Scan again** |
| A paper has ended | The car is still added. The paper shows "Ended" in red |
| The chassis matches no car in Roam's list | "We're adding your car". Fuel and papers work now; the service plan comes when Roam has added it |
| The chassis matches more than one | They tap the right one from those only |
| No signal while adding | The scan waits: "You need signal to read your papers". What's done so far is kept |

## 13. The look: Transit signs (chosen by the owner, 25 Dec 2026)

These three were offered. All work the same on foot or driving, light and dark, with no country in the branding.

1. **Night city.** The map is the hero, streets glow softly, and each kind of place has its own light colour. Home is the live city, lists are glowing pins, routes are lines of light.
2. **Transit signs.** Bold, clean and bright, like the best subway maps. Each route is a coloured line, places are signs, fares are tickets.
3. **Street layers.** Clear glass cards floating over a pale 3D street. Calm, light, very easy to read in the sun.

**Chosen: 2, Transit signs.** It says "road network" at a glance, it works in every country, and big clear signs suit someone standing at a roadside in bright sun.

## 14. Done tests

1. With no account and no car, a person finds a published route, its stand and its fare in 3 taps or less after typing where they're going.
2. Welcome never asks for a vehicle, and the Vehicle tab isn't there until one is added.
3. A test country with another currency, area name and emergency numbers shows its own on every screen, with no app code changed.
4. Searching all visible words on every screen in that test country finds no Jamaica, parish, J$ or 876.
5. A pin in the test country saves there, and a pin outside its country is refused.
6. A route with no pinned stand, no checked fare or not published never shows in search, Go or a stand's page.
7. Loading either workbook twice adds nothing the second time.
8. A trip with one change shows the two fares and the right total.
9. Staff can't publish a route or switch on a country; the owner can.
10. A fare report never changes the fare shown until it's accepted in Dominion.
11. Help opens with no signal and shows the right emergency numbers.
12. Refusing location never leads to a dead end on any tab, and nothing on screen or sent to the server is in Kingston unless the person picked it.
13. Every vehicle, fuel log, service record and paper that existed before is there after.
14. Every old shared link to a place, shop or part opens the right page.
15. The same place count shows in Dominion and Roam Fleet before and after places gain a country.
16. One person can't open another person's vehicle, saved items or reports.
17. No screen shows sample words from a drawing.
18. Every screen fits a phone at 393 × 852 with no sideways scrolling and buttons at least 48px.
19. From Christiana, a person finds the taxi to Mandeville. From Mandeville they find the one to Christiana only after staff ticked the way back.
20. Every check from the two shop slices still passes on the new screens: 33 of 33 and 33 of 33 (`plug-store-stock.md` §9 and §15.7).
21. On the test copy: open a shop on two phones, tap Call on one from Photos. The store sees Looked 2, Call 1.
22. With no vehicle and no account, a person finds a part and calls the shop.
23. A made-up shop in the test country shows its own money, clock, week and phone links, and its WhatsApp number is accepted.
24. One place added from each of Dominion, Fleet, Plug, Partners, a station check and the JAA list gets the right country by itself.
25. A test photo with a hidden place and time in it comes out without them.
26. Every screen in light and dark, at 320 wide and with text at 200%: nothing cut off or lost. Every button has a name a screen reader says, the order makes sense, sheets close with Back, and with reduced motion nothing slides.
27. On a real phone outdoors in the sun, the owner can read the fare, the stand and the main button at arm's length.
28. The limits in §11 hold, also against faked addresses.
29. Every old address in §8 opens the page in the table.
30. A second vehicle is refused, even when two requests arrive at the same moment. After removing the first, a new one can be added.
31. Both papers scanned: the right car, dates and plate, and the ends of both papers in Papers with reminders on. One paper only, someone else's read id, a used one or a day-old one: refused.
32. After adding a vehicle, no picture of the papers and no name, address or TRN is anywhere in our storage or logs.
33. After removing a vehicle and adding a new one, the old fuel and service history is still in Download my data, and none of it counts toward the new car.

## 15. Findings

| # | Found | Fix |
|---|---|---|
| 1 | Your taxi drawing starts the pilot in Kingston, but only about 14 Kingston routes are in both workbooks | Start in Mandeville, with about 72 |
| 2 | The drawing needs two people to approve each route. You don't have a second approver yet | Staff check, owner publishes, history kept |
| 3 | The drawing lists roadside pickups as a gap | Dropped, by your decision |
| 4 | The drawing plans a national rollout before proving live counts | One stand, then one town, then more |
| 5 | "Taxi stand" can't be its own place today | Make it a place type |
| 6 | Four copies of the Jamaica pin check | One check by country |
| 7 | 22 fare rows have "via" typed inside the town name | Split into its own field when loading |
| 8 | The workbooks don't say who set the fares or when | Every fare is checked by a person before it shows, and carries its date |
| 9 | Your earlier drawing calls it "a road-convenience marketplace for Jamaica" | This plan replaces that line |
| 10 | The app's screens can't be restyled safely while facts are swapped into old drawings | Build new screens; remove the old layer |
| 11 | Both workbooks list routes one way, toward the main town. Only Duncans and Discovery Bay is listed both ways | Each way is checked and published on its own (§4) |
| 12 | The first draft hid Find a part inside the Vehicle tab, which only shows with a vehicle. Today anyone can use it | It also opens from Search and Parts stores |
| 13 | The first draft said every screen shows its last saved copy with no signal. For a shop's stock that would be wrong | Stock is never shown from an old copy (§7a) |
| 14 | The first draft didn't name the shop features that went live on 24 and 25 Dec | §7a lists each one and where it goes |
| 15 | Partners also has Jamaica written in: the pin check, WhatsApp numbers, parishes | The database and server part is done in slice 1 (§10). Its screens wait for slice 6 |
| 16 | Today's app uses Kingston when the phone gives no location, and asks the server with it | Removed. Choose a town (§3) |
| 17 | The map pictures come from OpenStreetMap's free public server. It's meant for light use and can block a busy app | One map file for each country in our own file storage, in the calm style of the drawings. Tried first thing in slice 1. **Built 29 Dec 2026, not live: `plug-own-map.md`** |
| 18 | Today's Help page shows a WhatsApp number and an email that look made up (1 876 555 7626, support@roamplug.jm) | **Owner, 25 Dec: leave them as they are, they handle it very last.** Support is built with the ones there now, kept in one place so changing them is one edit |
| 19 | The app pack says "Jamaica only", J$ and Jamaica's clock for every app | Changed for Roam Plug to "from the country pack" when slice 1 goes in |
| 20 | Service saves only what, when and the odometer. Cost, shop and receipt photo aren't kept, though today's screen shows a place for them | Add them, optional, before the Vehicle screens are built |
| 21 | A fuel or service entry can't be fixed or deleted, and a vehicle can't be edited | New calls, own rows only: change and delete an entry, change a vehicle. A price already sent for checking stays as it was |
| 22 | Paper reminders keep one date, for four kinds only, and the same paper can be saved twice | Add the days to remind and a name for other papers; one row for each paper and vehicle, licence once for each person |
| 23 | Saving a service or a reminder doesn't check that the vehicle is the person's own | Check it on the server, the same way fuel already does. Test: another person's vehicle gives 404 and nothing is saved **Fixed 25 Dec, tested on the test copy, not live yet: garage_vehicle.ts and migration 20261225185406.** |
| 24 | Today anyone can add as many vehicles as they like | One each, held by the database (§9 rule 16). First count who already has more than one: nothing of theirs is deleted, they pick once which one to use, and the other's history stays in Download my data |
| 25 | Roam Fleet already reads both Jamaican papers, checks the dates and compares the chassis numbers. Its reader is shared code; its limits and saving belong to a fleet company | Plug uses the same reader, with its own limits, log and saving. Fleet's own flow isn't changed |
| 26 | The scan sends a photo of the papers to an outside reading service (Google, today) | Say so in Plug's privacy page and in the store's data form before it goes live |
| 27 | **Removing a vehicle today deletes all its fuel, odometer and service history,** though the screen says "Fuel logs stay". The database removes them with the vehicle | A removed vehicle is marked removed, not deleted. Its history stays in Download my data and goes with the account. Test: remove a vehicle, its fuel logs are still there **Fixed 25 Dec, tested on the test copy, not live yet: garage_vehicle.ts and migration 20261225185406.** |

## 16. Out of scope

Roadside pickups. Hailing or booking a taxi. Seat booking. Taking money in the app. Timetables and arrival times. Turn-by-turn directions inside the app. Reviews. A second language. Tablet drawings. Any change to Roam Plug Partners or Roam Fleet beyond keeping their places working.

## 17. Biggest risks

1. **Pinning stands is field work.** The Go tab is only as good as the stands someone has stood at and pinned.
2. **Places are shared** by Dominion, Roam Fleet and Partners. Adding a country to them must not break those.
3. **An empty map** outside gas stations. Before launch, Mandeville needs its food, restrooms, ATMs, pharmacies, hospital and police on the map, not only its taxis.

## 18. Second look (25 Dec 2026, afternoon)

Checked against the latest main after the shop photos and results went live.

| Changed in this plan | Why |
|---|---|
| New §7a, and tests 20 to 22 | Shops, stock, photos, the weekly count and "nobody had it" must survive |
| Photos is its own screen: 40 screens, not 39 (41 after §19) | It went live today |
| Place, Part and Find a part get tabs | One screen, one job |
| The way back is part of every route (made stricter in §19) | The files only list one way |
| Asking a shop to hold a part is slice 7 | The Partners session planned it and is waiting for this app |
| The look has exact colours: `docs/app-pack/themes/transit-signs/` | So drawings and code match. It passes the factory's readability check, light and dark |

Checked and still right: 76 addresses, 69 old drawings, four copies of the pin check, 62 gas stations and 12 toll plazas on live (counted by the Partners session this morning).

## 19. The second opinion, answered (DSH, 25 Dec 2026)

26 findings, each checked against the code, the workbooks or the drawings.

| # | Point | Answer |
|---|---|---|
| M1 | Without location the app pretends to be in Kingston | **Right.** Choose a town, §3 |
| M2 | A new list of areas beside the one that exists | **Right, simpler fix.** The existing areas are used, and the database fills the country from the pin, so the other apps don't have to change how they add places, §10 |
| M3 | The shop features have Jamaica in the database and server | **Right.** Every spot is listed in §10 and done in slice 1 |
| M4 | "Every route works both ways" is a guess; one pair is listed both ways | **Right on both.** I had said none. Each way is checked by a person, §4 |
| M5 | "4 min walk" can't be known | **Right.** Metres and km only; the phone's maps give the time |
| M6 | The calls aren't exact enough | **Right.** §11 |
| M7 | "Tell me when" keeps emails without rules | **Right.** Sign in, one email, then deleted |
| M8 | Two drawings show Mandeville in Louisiana, USA | **True, but no redraw.** The app puts its own live map there; the layout is right |
| S1 | Four slices on one day is too big. Launch in two halves | **Partly.** Two halves would send people back and forth between an old and a new app. Kept as one launch, with the database part first and alone, and each slice tested by the owner on the way, §5 |
| S2 | Empty boxes for parts with no photo; "Call before you drive" missing in About | **Right.** In code |
| S3, S4, S5 | Cut-off titles, a made-up page behind a sheet, line icons for things | **Right.** In code, §20 |
| S6 | The filter only fits walking | **Right.** Distances follow the switch |
| S7 | Privacy box already ticked | **Right.** My prompt asked for it. Starts empty |
| S8 | No checks for big text, small phones, screen readers, dark, sun | **Right.** Tests 26 and 27 |
| S9 | Photos can carry a hidden location | **Partly.** The phone removes it today; the server will too |
| S10 | Workbook cleaning rules missing | **Right.** §4 |
| S11 | The questions and WhatsApp have no home | **Right.** Support, the 41st screen |
| S12 | Country pages promise the wrong thing | **Right.** In code |
| S13 | A language choice with no languages | **Right.** Removed |
| N1 to N5 | Drawing count, when the 3 taps start, old addresses, "Vehicle added", app pack | **All done** in §1, §7, §8, §15 and §20 |

**Found while checking, not in DSH's report:** the map pictures' free server (finding 17) and the support contacts that look made up (finding 18).

## 20. Batch 1 drawings: checked (25 of 25, plus Stitch's own theme file)

**The layouts are right. No redraws.** Everything below is fixed while building.

**On every screen**

| Slip | Fix in code |
|---|---|
| Things are drawn with line icons; Restroom and On foot show people | The real colour pictures from the prompt's icon list; the shoe and the toilet. No people |
| Taxi tiles are orange, chips are bright green, backgrounds lilac | The theme's exact colours, `docs/app-pack/themes/transit-signs/` |
| Titles are sometimes centred, sometimes left | Left, always. Long names go to two lines, never cut off |
| The bottom bar's icons differ from screen to screen | The set on Nearby, driving: pin, route line, life ring, car, ID circle |
| Minutes to walk | Metres or km |
| Route lines and their dots change colour | One colour for each route everywhere, two white stops |

**By screen**

| # | Screen | Keep | Change |
|---|---|---|---|
| 1, 2 | Nearby | All of it | Add **Choose a town** when there's no location |
| 3 | Filter | All | Distances as in §7, following On foot or Driving |
| 4 | Search | All | Parts gets the nut and bolt |
| 5 | Gas station | All | Whole name |
| 6 | Taxi stand | All | Button says **Walk to the stand** |
| 7 | Shop, In stock | All | Part-type picture where there's no photo |
| 8 | Shop, About | Order | Live map. Shop picture instead of the drill. "Call before you drive" above the tabs, for both |
| 9 | Photos | All | – |
| 10 | Something's wrong | All | Real page behind it |
| 11, 13 | Add a place | All | – |
| 12 | Add a place: where | Order | Live map; drop the search bar and "Next" inside it |
| 14 | Sent | All | – |
| 15 | Welcome | Idea, words, buttons | The line drawing fills the whole top, no empty frame |
| 16 | Your country | Order | A plain globe; drop the tiny window in it |
| 17 | Not here yet | Order | Drop the sentence and the email box. The second button names a live country |
| 18 | Sign in | Order | Box starts empty. The phone's own sign-in first, with the official marks |
| 19 | Go | All | Saved shows only when signed in with something saved |
| 20 | Where to? | All | – |
| 21, 22 | Ways to get there | All | Last card says **Directions**, one button |
| 23 | Route | All | Live map, no minutes |
| 24 | Fare is wrong | The sheet | Real page behind it: no route number, no travel time, no boarding points |
| 25 | Suggest a route | All | – |

## 21. Batch 2 drawings: checked (24 came back, 25 Dec 2026)

**19 are used, and their layouts are right.** Dropped: add a vehicle by make, by model and year, tell us which car, and My vehicles (rules 16 and 17). The odometer step is used with four stops on its line. The missing paper-scan screens are 50 to 52 in batch 3.

**On every screen:** the colour, title and icon fixes in §20 apply here too. Also:

| Slip | Fix in code |
|---|---|
| Pages behind sheets are made up: electric charging, dollars, other gas stations | The real page behind it |
| Some titles are in the middle (Log fuel, Log service) | Left |
| Waiting chips are drawn blue, grey or pink | Amber when it's soon, red only when it's late or ended |

| # | Screen | Keep | Change |
|---|---|---|---|
| 26 | Vehicle | All of it | No arrow by the name. The car's real colour. "484 km left" and "21 days" in amber |
| 31 | Odometer | All | Four stops, plate under the name |
| 32 | Edit | Order | No year box |
| 33 | Remove | All | – |
| 34 | Scan the odometer | All | Real camera, no numbers drawn in it |
| 35 | Check the number | All | The photo just taken |
| 36 | Station and amount | All | Grades from the country pack |
| 37 | Fuel saved | All | The tyre picture; amber chip |
| 38 | Service plan | All | The line starts at "You're here" |
| 39 | Service item | All | – |
| 40 | Log service | All | – |
| 41 | History | All | – |
| 42 | One entry | All | – |
| 43 | Spending | All | – |
| 44 | Papers | All | Colour pictures; Fitness amber, not red |
| 45 | Paper reminder | All | Add **Scan the new one** |
| 46 | All shops | All | The shop's own photo or the part picture, never a made-up photo. The distance on its own line so it's never cut |
| 47 | Fits my car | All | – |
| 48, 49 | Part | All | As 46 |

## 22. Batch 3 drawings: checked (18 of 18 came back, 25 Dec 2026)

**All 18 are used; no redraws.** The colour, title and icon fixes in §20 apply here too. Also:

| Slip | Fix in code |
|---|---|
| Pages behind the two sheets are made up (electric charging, "24/7 Roadside Support") | The real page behind it |
| 58 to 65 use line icons in the tiles, and two pictures in 67 have words drawn in them | The full-colour pictures, no words in them |
| The bottom bar's icons change from screen to screen | The one set from batch 1 |
| "Add Vehicle" | "Add a vehicle" |

| # | Screen | Change |
|---|---|---|
| 50, 51, 52 | Scan, check, your car | Fire's and the amber line's colours from the theme. The car's real picture, or a plain car when there's none |
| 53, 54 | Help | The whole sign is the button |
| 55 | Nearest help | A closed shop has no blue Call |
| 57 | Me | – |
| 58 | Me, not signed in | – |
| 60 | My places and reports | Full page, not a card floating on one |
| 66 | Support | Contacts wait for the owner, last of all |
| 67 | Shared states | Four separate states, never shown as one page |

All phone drawings are done: 67 numbered screens, less those dropped in §21. Dominion's screens are next (written, with the owner to draw: `docs/stitch/plug-revamp-dominion-web-prompt.txt` and `-phone-prompt.txt`, 10 each).

## 23. Dominion drawings: checked (20 of 20 came back, 25 Dec 2026)

**All 20 are used; no redraws.** The two folders are swapped: `stitch_roam_dominion_routes_console` holds the 10 phone screens, `stitch_dominion_routes_and_fares` the 10 desktop ones.

| Slip | Fix in code |
|---|---|
| Section tabs differ: "Routes, Towns, Stands, Fares" on desktop Countries and Fares to check; none on some pages | The real tabs on every page: Home, Places, Routes, Review, Map, Countries |
| Phone Countries has a made-up bottom menu and "Live / Building" pills | No bottom menu; the section tabs |
| Phone: "Trinidad and To…" is cut off, some titles are centred | Two lines; titles on the left |
| Desktop stand page shows a photo of a tablet with a map | The real map |
| Pages behind the pop-up and the side panel are made up; Check a way is in another font | The real page behind; the console's font |
| Published and Live are blue, To check and Building are pink | Green; amber |
| The May Pen line (rural stage carriage) is red | Purple, the bus colour |
| Line icons for taxi, bus and globe; a waving person on "Leaves from" | The full-colour pictures; the stand sign |
| The desktop top bar and logo change from page to page | Dominion's own bar, as it is |
