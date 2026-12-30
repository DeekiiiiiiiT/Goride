# Roam Plug: Home, fuel logging and sign-up

**Size:** Full (sign-in, personal data and paid photo reading). Worktree `C:/Roam/goride-plug-home`, branch `plug-home`.

## Where we stopped
**29 Dec 2026:** plan written and checked against the code by a second reader (20 gaps, all fixed below). Drawing prompts written (§4, "To draw"). The owner drew all 11 app screens the same day; they are checked in §16. The Add your vehicle sheet is drawn too. Your Home is drawn again too: all 12 app screens are in. Still to draw: the 6 admin screens. **Stage 1 is built and tested on the test copy (branch `plug-home`, not live):** the new Home, Your Home, Add your vehicle, no switch, the counts, and roadside help in Help for everyone. Code review done and its faults fixed. **Stage 2 (fuel) is built and tested too (29 Dec, same branch, not live):** a photo of the odometer, a photo of the pump, one page to check, the new Fuel saved, the fuel reminder with its switch, and two fuel price boxes for each country in Dominion. 22 of 22 fuel scenarios pass (`e2e/plugroad-pump.spec.ts` 21, `e2e/dominionroads-sent.spec.ts` no. 33); code review done and its faults fixed. Not tried: a real pump photo through the paid reader (the test copy reads made-up ones) and a real phone. Fleet's and Driver's pump reader gets exactly the same words as before (a check proves it). The drawing's flash button is left out: the phone's own camera has one. Next: the owner tries both stages, then go-live (merge main in, SQL for both stages on production with its logbook lines, then the server, which includes the shared pump reader, app, privacy page words, Play data form, new Play version). The SQL must go first: the country page asks for the new price columns. Then stage 3 (sign-up asks). The Overview card and Sign-up settings wait for the 6 admin drawings.
**Decided by the owner, 29 Dec 2026:** papers first, always. A driver adds the vehicle by scanning both papers, it is matched to our catalogue, and only then can they log fuel (§5 rule 20). 
**Decided by the owner, 29 Dec 2026:** there is **no On foot / Driving switch anywhere**. Driver or Pedestrian is asked once, at the start, and only fills in the starting Home. After that it means nothing, and each person changes their own Home. Choosing Driver brings up Add your vehicle.

## 1. Goal
**A new person gets one useful answer within a minute of opening Roam Plug, and then has a clear reason to make a free account.**

- **For:** people on foot and drivers, equally. Neither is chosen for them.
- **Removes:** a first screen nobody asked for, fuel logging that drivers can't find, and endless use without an account.
- **Worked when,** counted for four weeks after stage 3 is live and before the wall is switched on:

| Signal | How it's worked out |
|---|---|
| First answer | phones that got an answer ÷ phones that opened the app for the first time |
| Sign-up | new accounts (counted on the server) ÷ phones that got a first answer |
| Came back | of the phones first opened in one week, how many opened again 7 to 13 days later |
| First fill | of the vehicles added in one week, how many got a fill within 14 days (server) |

There is no target yet: live has 4 accounts, 0 vehicles and 0 fills, so any number would be a guess. The wall stays only if sign-ups rise and "Came back" doesn't fall.

## 2. Today
- [Opening.tsx](../../apps/plug/src/app/Opening.tsx) asks "Are you a driver or a pedestrian?", asks for location at once, then opens [Nearby](../../apps/plug/src/app/Nearby.tsx) with every kind of place mixed.
- The rows of buttons are fixed in [kinds.ts](../../apps/plug/src/app/kinds.ts). On foot: Taxi, Food, Restroom, ATM, Pharmacy. Bus is behind More.
- The Vehicle tab is hidden until a vehicle exists ([BottomBar.tsx](../../apps/plug/src/app/BottomBar.tsx)).
- First fill for a new driver: sign in, scan fitness, check, scan registration, check, choose the car, odometer, then three more steps for the fuel.
- The amount and litres are typed. Only the odometer is read from a photo.
- An account is asked for only when saving, adding, or opening Vehicle, Alerts and Saved. What the person asked for is finished after signing in ([account.ts](../../apps/plug/src/app/account.ts)). That stays.
- Nothing counts opens, answers or sign-ups.
- Live places: 152 bus stops, 62 gas stations, 12 tolls, 1 taxi stand, 1 transport centre. No ATMs, food, pharmacies or mechanics.

## 3. Who can do what

| | No account | Signed in | Plug Admin staff | Plug Admin owner |
|---|---|---|---|---|
| Home, own buttons | yes, kept on the phone | yes, follow the account | – | – |
| Look-ups | until the wall | no limit | – | – |
| Help and emergency numbers | always | always | – | – |
| Vehicle, fuel, papers | no | own only | never | never |
| See the counts | – | – | yes | yes |
| Change when people are asked | – | – | see | yes |

## 4. Screens

Bottom bar: **Home, Go, Help, Vehicle, Me.** Home replaces Nearby. Vehicle shows when the My vehicle card is on Home or a vehicle has been added.

### 4.1 Welcome (changed)
- **Pedestrian:** sets up the pedestrian Home and opens it.
- **Driver:** sets up the driver Home, opens it, and brings up **Add your vehicle** over it.
- Location is no longer asked for here. **Sign in**: as today.

**Add your vehicle (new sheet over Home)**
- What to have ready, as two pictures: fitness and registration. What they get: next service, km per litre, a reminder before the papers end.
- **Scan my papers:** no account, sign in and carry on; then the scan steps, the catalogue match and the odometer, as today. Ends on Home with the car on it.
- **Later,** the close button and Android's Back: Home, with the My vehicle card still saying "Add your vehicle". The sheet doesn't come up by itself again.
- Not shown when the account already has a vehicle, or Vehicle is paused. Half-done scans carry on where they stopped.

### 4.2 Home (new)
One Home for everyone, with no switch. Nothing about places loads, and location isn't asked for, until something is tapped.

| Part | What it is | Pedestrian starts with | Driver starts with |
|---|---|---|---|
| Top bar | "Home", bell; a search icon when the Where to? card is on | same | same |
| **Where to?** card | opens Go's town page | on | off |
| Search box, "What do you need?" | opens Search; there when the Where to? card is off | – | yes |
| Buttons | open Nearby with that kind, then **+** | Taxi, Bus, ATM | Fuel, Tolls, Mechanic |
| **My vehicle** card, with **Log fuel** fixed at the bottom | below | off | on |

- Anyone can add or remove any of these in Your Home. Nothing is locked to how they started.
- Order on the page: Where to? card or the search box, the buttons, then the My vehicle card. Same for everyone.
- **A button** opens Nearby showing only that kind. Location is asked for there. If it's off: "Use my location" or "Choose a town", as today.
- **+** opens Your Home.
- **Bell:** as today. No account: asks to sign in.
- **My vehicle, none added:** "Know when your next service is due", with **Add your vehicle** (border only; Log fuel is the one solid button).
- **My vehicle, added:** the car, km per litre, and the next service with km or days left. Tapping opens Vehicle.
- **Log fuel:** no account, sign in and carry on; no vehicle, add it from its papers and carry straight into the fuel; otherwise the fuel page.
- Adding a vehicle from Me turns the My vehicle card on by itself.
- **States.** Loading applies only to the vehicle card, which keeps its height. No signal: the saved card, with the no-signal icon in the top bar. Couldn't load: "Try again" inside the card. The rest of Home needs no server.
- **Country not known yet** (no location, and the phone's clock doesn't match a live one): Home still opens. The first tap asks where they are, and "not here yet" shows then.
- A section paused in Plug Admin takes its parts away: Go hides the Where to? card (the search box comes in), Fuel hides Log fuel, Vehicle hides the card and the tab.

### 4.3 Your Home (new sheet)
- **Cards:** **Where to?** and **My vehicle**, each with a switch.
- **Buttons:** each chosen one with **Remove**, **Move up**, **Move down**.
- **Add more:** every other kind of place the app knows, plus **Find a part**. A tap adds it at the end.
- **Start again** asks "Pedestrian" or "Driver" and puts that starting Home back · **Done.** Changes show at once and are saved as they're made.
- At seven buttons: the rest are greyed out with "Remove one first". At one: Remove is greyed out.
- Turning My vehicle off hides the card and Log fuel. The vehicle and its history stay, in the Vehicle tab.

### 4.4 Nearby (changed)
- Opened from Home, with Back. The Home tab stays lit. Android's Back goes to Home, then leaves the app.
- Its row shows the person's own buttons, then More. The On foot / Driving switch goes.
- **What the switch used to decide:** how far to look now comes from the filter, nearest first with no limit until they set one (500 m, 1, 2, 5, 10 km, Any; miles where the country uses them). Directions are on foot under 1 km for places people walk to, and driving otherwise; the maps app lets them change it.
- **Help** shows the car section (tow, tyre, mechanic, fuel) when the My vehicle card is on Home. Emergency numbers, hospital and police show for everyone.
- With no kind chosen (old links, "Show all") it works as today.
- Map, list, filter, add a place, town and country moves stay as they are.

### 4.5 Vehicle with no vehicle (changed)
- What they get, in three pictures: next service, km per litre, papers reminder. One button: **Add your vehicle**.
- Coming from Log fuel, adding the vehicle carries on to the pump step with the odometer filled in. A "then fuel" mark in the half-done vehicle remembers this, also after the app is closed.

### 4.6 Log fuel (changed): Odometer, Pump, Check
1. **Odometer:** photo, or **Type it instead**. As today.
2. **Pump:** photo of the pump or the receipt, or **Type it instead**.
3. **Check:** odometer, amount, litres and fuel on one page. Each number can be fixed. **Scan the pump again**, **Scan the odometer again**, **Save**. The station line stays as it is.
- Coming straight from adding a vehicle, step 1 is already done.
- A number the reader wasn't sure of is left empty, never guessed. Price per litre outside the country's range: "Check the amount and litres", and they confirm. A country with no range set skips this check.
- No signal: both photos are skipped and they type. The fill sends itself later, as today.
- Share of photo reading used up: "That's today's photo limit. Type the numbers."
- The photo isn't kept.

### 4.7 Fuel saved (changed)
- First: **km left to the next service**. Then km per litre and better or less than usual. Then **Done**.
- No km figure (saved with no signal, no service plan, or a service due by date only): km per litre goes first, and a date is shown as days left.
- First ever fill: "Log your next fill to see your km per litre."

### 4.8 Keep it (new sheet): the soft ask
- "Keep your buttons and trips on any phone." The privacy tick, empty, then **Continue with Google**, **Use email**, **Later**.
- Comes up on returning to Home after the first answer, and once more after the second. Never a third time, never over a map, a form or Help.

### 4.9 Create your free account (changed Sign in): the wall
- The app asks the server first. **Only if something came back** does the wall show, in place of it: "See taxis near you". One line: "Free. It takes a few seconds."
- The privacy tick **first**, then Continue with Google (and Apple on iPhone), then **Use email**, which opens the email form. **I have an account** switches to sign in.
- **Back**, on screen and Android's own, goes to Home and never to the page that opened the wall. The Help tab stays at the bottom.
- After signing in, the answer they asked for opens by itself.
- No signal: the wall never shows.

### 4.10 Alert settings (changed)
- One new switch: **Fuel reminder**. On to start with.

### 4.11 Plug Admin (desktop and phone)
- **Overview:** a new card, "Getting started": first opens, first answers, sign-ups, came back, first fills. This week and last week. Tapping opens the same by day, split by how they started: Pedestrian / Driver.
- **Dominion → Countries:** two new boxes, lowest and highest fuel price a litre. Jamaica starts at J$150 and J$300, the pump reader's range today.
- **Settings → Sign-up** (new tab): **Ask after** (answers) and **Require after** (answers, 0 = never). Save, owner only. Shows "Require is not used on iPhone".
- Loading, couldn't load, nothing yet and read-only for staff.

**To draw (prompts written 29 Dec 2026, in `docs/stitch/`):** `plug-home-phone-prompt.txt` 12 screens (all drawn); `plug-home-admin-web-prompt.txt` 3; `plug-home-admin-phone-prompt.txt` 3. Welcome, Alert settings and Dominion's two boxes keep their look, so they aren't drawn. Loading, empty, error and no-signal drawings already exist.

## 5. Rules
**Home and buttons**
1. Nothing is looked up and location isn't asked for before a tap.
2. Driver or Pedestrian only fills in the starting Home (§4.2). It is never shown again, never a switch, and nothing else in the app reads it. One Home for each person, one to seven buttons.
3. A person who never changed their Home gets our newest starting one for what they chose. One who did keeps theirs.
4. The account's Home wins when signing in. If the account has none, the phone's is saved to it. After that the newest change wins, by the server's clock.
5. A kind disappears from Home when Dominion has switched off all its place types, the built-in ones too, and comes back with them.

**What counts as an answer**
6. An answer is one question that got at least one result: a kind of place on Nearby, a trip between two towns, or a place, route, bus or part opened from Search.
7. Opening things inside that answer is free. The same question again the same day is free.
8. **An empty result never counts.** Neither do Help, shared links, tapped alerts, or anything shown with no signal.

**Asking for an account**
9. Ask after answer 1, and once more after answer 2. Require it from answer 4 (3 are free). Both numbers are set in Plug Admin.
10. The wall starts **off**. It goes on after four weeks of counts from stage 3, on the owner's word. "Came back" needs two weeks to settle for each phone, so less would tell us almost nothing.
11. **iPhone never gets the wall**, whatever the setting: Apple's rules say an app should let people in without an account when its main use doesn't need one.
12. The last settings are kept on the phone and used until new ones come, so a paused part never flashes up. On a new phone with none, no wall.
13. The number of answers used is kept on the phone only. Reinstalling starts again. That's accepted: it is a nudge, not a lock.
14. The privacy box still starts empty and nothing is sent before it's ticked. It moves above the Google button.
15. This replaces rule 8 of [roam-plug-revamp.md](roam-plug-revamp.md) §9 ("Nobody needs an account to look"). It is still free for everyone.

**Fuel**
16. The person always sees and confirms the numbers before a fill is saved.
17. The pump reader uses the country's own money and price range, never J$ fixed in the words.
18. Pump photos: 10 a day and 40 a month each, inside the 20 and 100 photos a person already has.
19. Fuel reminder: after three fills, if the usual gap (the middle one of the last five) plus a quarter has passed with no fill, one alert with the morning alerts (about 8 in Jamaica). It covers every current vehicle, also one still waiting for its catalogue match. None again until the next fill. It never uses location.
20. **Papers first (owner, 25 and 29 Dec 2026).** No fuel, service plan or reminders before the vehicle is added: fitness, registration, matched to our catalogue, odometer. The server already refuses a fill without a vehicle. A car the catalogue doesn't have yet is still added, as today ("We're adding your car"), and can log fuel.

**Counting**
21. A count is a day, a country, how they started (pedestrian or driver), and what happened. Never a person, a phone, a place or a location.
22. The phone remembers what it already told, so each thing counts once.

## 6. Data
- **`explorer.profile.home`** (jsonb, empty): `{started: "foot"|"drive", ids, trip: true/false, car: true/false, changed: true/false, at}`.
- **`explorer.profile.alert_fuel`** (true/false, true) and **`explorer.user_vehicle.fuel_told_on`** (date of the fill the last reminder was about).
- **`explorer.notification.kind`** also allows `fuel`; the app's alert list and icons, and the server's own lists, get it too.
- **`explorer.pump_read`**: person and time, like `paper_read`, with one locking function that checks the day and month together. A failed read is given back. Rows go after 60 days and with the account.
- **`geo.country`**: lowest and highest fuel price a litre, may be empty; sent with the country's pack.
- **`explorer.app_setting`**: `ask_after` (1), `wall_after` (0), both 0 to 50.
- **`explorer.use_count`**: day, country (or unknown), way (how they started: `foot`/`drive`), what, week of first open (only for `back_week_2`), count. One row for each combination. Service role only. Kept for 400 days.
  - `what` is one of: `first_open`, `open`, `answer_1` to `answer_4`, `asked`, `later`, `wall`, `wall_back`, `back_week_2`.
  - Sign-ups, vehicles and first fills are **not** counted by the phone. Plug Admin adds them up from accounts, vehicles and fills, as totals only. Test accounts are left out.
  - A phone that already had the app when it updates sends no `first_open`.
- Nothing to move across.
- `home` goes into Download my data by itself (the whole profile is exported) and goes when the account is deleted.

## 7. Server

| Call | Who | Checks |
|---|---|---|
| `POST /v1/used` (platform-catalog) | anyone | `what`, `way` and country from fixed lists; per-address limit as the shop counts; body 1 KB; adds one |
| `GET /flags` (explorer) | anyone | also answers `ask: {after, require}` |
| `PUT /me/home` | signed in | the two cards on or off; 1 to 7 different ids, letters, numbers, `-` and `_`, 40 long; older than what's kept is ignored; the time is never later than the server's; answers what's kept; suspended people may still use it |
| `GET /me/home` | signed in | own only |
| `POST /pump-scan` | signed in | 5 MB; Fuel switched on; 10 a day, 40 a month; the shared AI share; hidden place and time removed first; answers amount and litres, each empty when it wasn't sure. A stand-in reader for the test copy, like the one for papers |
| `PUT /me/alert-settings` | signed in | also `fuel` |
| daily alerts job | our timer | also the fuel reminder; one for each fill at most |
| Plug Admin: `GET` counts, `PUT /settings/ask` | staff see, owner saves | the change is in the staff log |

The pump reader is one shared function: Fleet's `processFuelReceiptVision` takes the country's money and price range as inputs, with today's Jamaican words as its default so Fleet and Driver read exactly as before. Only Plug's version asks how sure it is of each number.

**Cost:** about 0.6 US cents a fill with both photos, so about 2.4 cents a driver a month at four fills. 1,000 drivers is about US$24 a month. The most one person can cost is about 25 cents a month. Google's shared US$80 a month is reached at about 3,300 active drivers; API Center already warns before that.

## 8. Phone storage and sign-out
- Kept on the phone: their Home, answers used today and in total, what was already counted, the date of the first open.
- Signing out clears their Home and the half-done fill, so the next person never gets them, and opens Welcome. The answers used stay.
- The half-done fill is kept as today, now with the pump numbers.

## 9. Edge cases
1. Update from the old version: people who already use the app start at 0 answers and see Home. Their Driver or Pedestrian choice fills in their starting Home. The Add your vehicle sheet comes up once for a driver without one.
2. An old link to `/nearby?show=tolls&go=driving` still works; `go` is ignored.
3. An alert or shared link opened first: it opens, doesn't count, and Back goes to Home.
4. Two quick taps on a button: one answer.
5. Signing in fails or is cancelled at the wall: back at the wall, nothing lost.
6. Google opens another app and Android closes ours: on coming back the answer they wanted still opens (as today, within an hour).
7. The phone's date is changed: "came back" may be wrong for that phone. Accepted.
8. A country that isn't live: as today, before Home is usable.
9. Suspended people keep looking, as today, with no wall.
10. The pump photo shows the odometer or something else: no numbers, "Take a photo of the pump".
11. A lost decimal point (30.00 read as 3000): the price-per-litre check catches it and asks.
12. The car's own fleet company: fills by a Fleet driver on Roam Plug behave as today.

## 10. Done tests
1. First open on foot: Home shows with no location question and no place request sent.
2. Taxi on Home asks for location, then lists only taxi stands.
3. Add Pharmacy, remove ATM, close and reopen: Home is the same.
4. The eighth button and removing the last one are both refused, on the phone and by the server.
5. Same account on a second phone shows the same buttons; the newest change wins.
6. Pedestrian gives Where to?, Taxi, Bus, ATM and no Log fuel. Driver gives the search box, Fuel, Tolls, Mechanic, My vehicle and Log fuel. No switch shows on any page.
7. Log fuel with no account: sign up, add the vehicle, and land on the pump step with the odometer filled in.
8. A pump photo fills in amount and litres; changing one and saving keeps the changed number.
9. A pump photo with a lost decimal point asks before saving.
10. The 11th pump photo in a day is refused, and typing still saves the fill.
11. No signal: a fill is typed, saved and sends itself once.
12. Fleet's and Driver's pump reading give the same answers as before on the stored test photos.
13. After answer 1 the soft ask shows on Home; Later closes it; it shows once more after answer 2 and never again.
14. With Require at 3: answers 1 to 3 open and the 4th shows the wall. Signing up opens the 4th.
15. Empty results, Help, a shared link and a repeated question use up nothing.
16. With Require at 0, on iPhone (a unit test: there is no iPhone build yet), with no signal, and when settings can't load on a new phone: no wall.
17. Tapping Google before the tick shows the message beside the tick, which is above the button.
18. Each count goes up once for each phone, and the saved rows hold no person, phone or place.
19. `/v1/used` refuses unknown words and too many calls.
20. The fuel reminder comes once, not twice, and not with its switch off.
21. Staff can't save the Sign-up tab; the owner can, and it's in the log.
22. Turning off Go, Fuel or Vehicle in Plug Admin takes its parts off Home.
23. Every new page passes the phone frame and icon checks in light and dark, at phone size, and at the largest text size.
24. Back from the wall, both ways, lands on Home and doesn't reopen the wall.
25. Sign out, then sign in as someone new: nothing of the first person's Home is there.
26. An app of today's version still works with the new server.
27. A kind switched off in Dominion leaves Home, also a built-in one.
28. With no vehicle, Log fuel always leads to scanning the papers, and the server refuses a fill sent without one.
29. Choosing Driver brings up Add your vehicle once. Later leaves Home usable, and it doesn't come up again after reopening. Pedestrian never gets it.
30. A pedestrian turns on My vehicle: the card, Log fuel and the Vehicle tab appear. A driver turns it off: they go, and an added vehicle keeps its tab and history.
31. Adding a vehicle from Me puts the card on Home. Someone who already has a vehicle never gets the sheet.
32. Help shows the car section only with My vehicle on Home; emergency numbers always.

## 11. Build order
Each stage goes live on its own, with its own Play version. The server always goes first and must keep working with the older app.

1. **Home, buttons, counts and the tick.** §4.1 to 4.5, the counts, the Overview card.
2. **Fuel.** §4.6, 4.7 and 4.10.
3. **Asking for an account.** §4.8, 4.9 and the Sign-up tab, with the wall off. Then four weeks of counts, then the owner says on or off.

**The same day the wall goes on:** change the promise that no account is needed in three places: the website's Help answer (`apps/plug/site/pages.mjs`), the Play listing (`docs/store/plug/listing.md`), and the privacy page (`docs/store/plug/privacy-words.md` and the live page). **At stage 1:** add the new counts to the privacy page and check the Play data form, which already says app use is counted without a name.

**Best done before advertising, not a blocker:** ATMs and mechanics for Spanish Town, because two of the six starting buttons have nothing behind them today.

## 12. Removed, merged and improved

| What | Why |
|---|---|
| Nearby as a tab | Home takes its place; Nearby is where the answer shows |
| The On foot / Driving switch, everywhere | Owner, 29 Dec 2026: the choice is only for the start |
| The fixed rows of five | People choose their own |
| The location question on Welcome | Asked when it's needed, so more people say yes |
| Separate odometer check page in Log fuel | Everything is checked once, on one page |

Improved: the tick box order, Vehicle's empty page, and what Fuel saved says first.

## 13. Out of scope
The map background (its own job: branch `plug-own-map`), live taxi counts, driver passes, paid plans, a second vehicle, phone-number sign-in, gas station reminders that use location, looking up a count for each taxi route, delivery.

## 14. Working beside others
`plug-own-map` changes `apps/plug/src/app/map.tsx`. This job doesn't touch that file. Whichever goes live second merges the other in first.

## 15. Findings
1. **The tick is below the Google button,** so the natural first tap fails. Fix: tick first (stage 1).
2. **Drivers can't see the Vehicle tab until they have a vehicle.** Fix: show it with the My vehicle card (stage 1).
3. **Bus isn't in the walking row,** though buses are the fullest part of the app. Fix: a default button (stage 1).
4. **The pump reader has J$ and Jamaican prices written into it,** so it would misread in another country. Fix: rule 17 (stage 2).
5. **Paper scans stop at 500 a day for everyone,** which is about 250 new vehicles. Fix: none now; Plug Admin shows it and the owner can raise it before advertising.

## 16. The drawings, checked 29 Dec 2026
Export: the owner's Downloads, `stitch_roam_plug_home_fuel`. 11 of 11 app screens there.

| Drawing | Keep | Fix in code |
|---|---|---|
| home_on_foot | all of it | no switch; everything moves up |
| home_driving_no_vehicle, home_driving_with_vehicle | all of it | no switch; everything moves up |
| your_buttons_driving | rows, grid, buttons | drawn again as Your Home, with the two card switches |
| nearby | all of it | the row is the person's own buttons |
| vehicle_no_vehicle | all of it | card starts at the top, not mid-page |
| log_fuel_scan_the_pump, log_fuel_check | all of it | none |
| fuel_saved | all of it | the last stop shows a tyre |
| keep_it | the sheet | the page behind it is our real Home (no "Metro", "Central Station" or "Live") |
| free_account | all of it | none |
| Screen 12, Add your vehicle (Stitch project 8191735073842771251, screen 5709c674c96245c2b32d0035c6c8e23f) | all of it | the close button is 48px and sits clear of the drawing (it is 36px and overlaps it); the drawing is shorter on small phones so both buttons fit without scrolling |
| Screen 4, Your Home (screen 35988bd79c514a42b0f86da2196a4a72) | all of it | no phone frame around it; close button 48px; our own colour pictures |

**On every screen:** title on the left in the top bar; one icon for each tab, the same everywhere (house, two stops, life ring, car, ID card); no pale box behind the open tab; places use our own colour pictures, not line icons; Restroom is the toilet picture, never figures of people; Google's real button.
