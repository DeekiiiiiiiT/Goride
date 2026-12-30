# Roam Plug: Home, fuel logging and sign-up

**Size:** Full (sign-in, personal data and paid photo reading). Worktree `C:/Roam/goride-plug-home`, branch `plug-home`.

## Where we stopped
**29 Dec 2026:** plan written and checked against the code by a second reader (20 gaps, all fixed below). Nothing built. Drawing prompts written (§4, "To draw"). Next: the owner draws them, they are checked against this plan, then stage 1.
**Waiting on the owner:** §5 rule 20 only (a first fill before scanning papers). Nothing else waits for it.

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

Bottom bar: **Home, Go, Help, Vehicle, Me.** Home replaces Nearby. Vehicle shows for everyone in Driving, and in On foot only when they have one.

### 4.1 Welcome (changed)
- **Driver** / **Pedestrian**: keeps the choice, opens Home. It no longer asks for location.
- **Sign in**: as today.

### 4.2 Home (new)
Nothing about places loads, and location isn't asked for, until something is tapped.

| Part | On foot | Driving |
|---|---|---|
| Top bar | "Home", search, bell | "Home", bell (the big box is the search) |
| Switch | On foot / Driving | same |
| Big box | **Where to?** opens Go's town page | **What do you need?** opens Search |
| Buttons | Taxi, Bus, ATM, **+** | Fuel, Tolls, Mechanic, **+** |
| Card | none | the vehicle card, below |
| Main button, fixed at the bottom | none | **Log fuel** |

- **A button** opens Nearby showing only that kind. Location is asked for there. If it's off: "Use my location" or "Choose a town", as today.
- **+** opens Your buttons.
- **Bell:** as today. No account: asks to sign in.
- **Vehicle card, no vehicle:** "Know when your next service is due", with **Add your vehicle** (border only; Log fuel is the one solid button).
- **Vehicle card, papers scanned:** the car, km per litre, and the next service with km or days left. Tapping opens Vehicle.
- **Vehicle card, no papers yet** (only if rule 20 is agreed): km per litre, with **Scan your papers** to see the next service.
- **Log fuel:** no account, sign in and carry on; no vehicle, add it and carry straight into the fuel; otherwise the fuel page.
- **States.** Loading applies only to the vehicle card, which keeps its height. No signal: the saved card, with the no-signal icon in the top bar. Couldn't load: "Try again" inside the card. The rest of Home needs no server.
- **Country not known yet** (no location, and the phone's clock doesn't match a live one): Home still opens. The first tap asks where they are, and "not here yet" shows then.
- A section paused in Plug Admin takes its buttons away: Go hides "Where to?" (the box becomes "What do you need?"), Fuel hides Log fuel, Vehicle hides the card and the tab.

### 4.3 Your buttons (new sheet)
- **On Home:** each chosen button with **Remove**, **Move up**, **Move down**.
- **Add more:** every other kind of place the app knows, plus **Find a part**. A tap adds it at the end.
- **Put back the usual ones** · **Done.** Changes show at once and are saved as they're made.
- On foot and Driving each have their own set. The sheet's title says which.
- At seven: the rest are greyed out with "Remove one first". At one: Remove is greyed out.

### 4.4 Nearby (changed)
- Opened from Home, with Back. The Home tab stays lit. Android's Back goes to Home, then leaves the app.
- Its row shows the person's own buttons, then More. The On foot / Driving switch moves to Home.
- With no kind chosen (old links, "Show all") it works as today.
- Map, list, filter, add a place, town and country moves stay as they are.

### 4.5 Vehicle with no vehicle (changed)
- What they get, in three pictures: next service, km per litre, papers reminder. One button: **Add your vehicle**.
- Coming from Log fuel, adding the vehicle carries on to the pump step with the odometer filled in. A "then fuel" mark in the half-done vehicle remembers this, also after the app is closed.
- **Rule 20 only:** Add your vehicle asks for the odometer first, then "Scan your papers now" or **Later**. A vehicle without papers gets a **Scan your papers** page that uses the same scan steps and updates that vehicle. No screen does this today; only the server can.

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
- **Overview:** a new card, "Getting started": first opens, first answers, sign-ups, came back, first fills. This week and last week. Tapping opens the same by day, split On foot / Driving.
- **Dominion → Countries:** two new boxes, lowest and highest fuel price a litre. Jamaica starts at J$150 and J$300, the pump reader's range today.
- **Settings → Sign-up** (new tab): **Ask after** (answers) and **Require after** (answers, 0 = never). Save, owner only. Shows "Require is not used on iPhone".
- Loading, couldn't load, nothing yet and read-only for staff.

**To draw (prompts written 29 Dec 2026, in `docs/stitch/`):** `plug-home-phone-prompt.txt` 11 screens, plus 3 for rule 20 (Screens 12 to 14); `plug-home-admin-web-prompt.txt` 3; `plug-home-admin-phone-prompt.txt` 3. Welcome, Alert settings and Dominion's two boxes keep their look, so they aren't drawn. Loading, empty, error and no-signal drawings already exist.

## 5. Rules
**Home and buttons**
1. Nothing is looked up and location isn't asked for before a tap.
2. Defaults: On foot = Taxi, Bus, ATM. Driving = Fuel, Tolls, Mechanic. One to seven buttons in each set.
3. A person who never changed a set gets our newest defaults. One who did keeps theirs.
4. The account's sets win when signing in. If the account has none, the phone's are saved to it. After that the newest change wins, for each set on its own, by the server's clock.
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
19. Fuel reminder: after three fills, if the usual gap (the middle one of the last five) plus a quarter has passed with no fill, one alert with the morning alerts (about 8 in Jamaica). It covers every current vehicle, also one with no service plan. None again until the next fill. It never uses location.
20. **Only on the owner's yes, because it changes the 25 Dec rule that both papers come first:** a driver can add the vehicle with just its odometer, log fuel, and scan the papers later. Nobody picks a make or model from a list. Without papers there is km per litre but no service plan and no expiry reminders, which is the reason to scan. Still one vehicle each. Until the yes, both papers come first, as today.

**Counting**
21. A count is a day, a country, On foot or Driving, and what happened. Never a person, a phone, a place or a location.
22. The phone remembers what it already told, so each thing counts once.

## 6. Data
- **`explorer.profile.buttons`** (jsonb, empty): `{foot: {ids, at}, drive: {ids, at}}`.
- **`explorer.profile.alert_fuel`** (true/false, true) and **`explorer.user_vehicle.fuel_told_on`** (date of the fill the last reminder was about).
- **`explorer.notification.kind`** also allows `fuel`; the app's alert list and icons, and the server's own lists, get it too.
- **`explorer.pump_read`**: person and time, like `paper_read`, with one locking function that checks the day and month together. A failed read is given back. Rows go after 60 days and with the account.
- **`geo.country`**: lowest and highest fuel price a litre, may be empty; sent with the country's pack.
- **`explorer.app_setting`**: `ask_after` (1), `wall_after` (0), both 0 to 50.
- **`explorer.use_count`**: day, country (or unknown), way (`foot`/`drive`), what, week of first open (only for `back_week_2`), count. One row for each combination. Service role only. Kept for 400 days.
  - `what` is one of: `first_open`, `open`, `answer_1` to `answer_4`, `asked`, `later`, `wall`, `wall_back`, `back_week_2`.
  - Sign-ups, vehicles and first fills are **not** counted by the phone. Plug Admin adds them up from accounts, vehicles and fills, as totals only. Test accounts are left out.
  - A phone that already had the app when it updates sends no `first_open`.
- **Rule 20:** `explorer.add_vehicle_bare(user, key, odometer)`. Plate, chassis, make and model are already allowed to be empty; check on a clean database. Scanning later uses the existing change-my-papers path, which keeps the fills.
- Nothing to move across.
- `buttons` goes into Download my data by itself (the whole profile is exported) and goes when the account is deleted.

## 7. Server

| Call | Who | Checks |
|---|---|---|
| `POST /v1/used` (platform-catalog) | anyone | `what`, `way` and country from fixed lists; per-address limit as the shop counts; body 1 KB; adds one |
| `GET /flags` (explorer) | anyone | also answers `ask: {after, require}` |
| `PUT /me/buttons` | signed in | one set at a time; 1 to 7 different ids, letters, numbers, `-` and `_`, 40 long; older than what's kept is ignored; the time is never later than the server's; answers what's kept; suspended people may still use it |
| `GET /me/buttons` | signed in | own only |
| `POST /pump-scan` | signed in | 5 MB; Fuel switched on; 10 a day, 40 a month; the shared AI share; hidden place and time removed first; answers amount and litres, each empty when it wasn't sure. A stand-in reader for the test copy, like the one for papers |
| `PUT /me/alert-settings` | signed in | also `fuel` |
| daily alerts job | our timer | also the fuel reminder; one for each fill at most |
| `POST /vehicles/bare` (rule 20) | signed in | one vehicle; same key twice gives the same vehicle; odometer 0 to 2,000,000; stops when Vehicle is paused |
| Plug Admin: `GET` counts, `PUT /settings/ask` | staff see, owner saves | the change is in the staff log |

The pump reader is one shared function: Fleet's `processFuelReceiptVision` takes the country's money and price range as inputs, with today's Jamaican words as its default so Fleet and Driver read exactly as before. Only Plug's version asks how sure it is of each number.

**Cost:** about 0.6 US cents a fill with both photos, so about 2.4 cents a driver a month at four fills. 1,000 drivers is about US$24 a month. The most one person can cost is about 25 cents a month. Google's shared US$80 a month is reached at about 3,300 active drivers; API Center already warns before that.

## 8. Phone storage and sign-out
- Kept on the phone: both button sets, answers used today and in total, what was already counted, the date of the first open.
- Signing out clears the sets and the half-done fill, so the next person never gets them. Home goes back to the usual buttons. The answers used stay.
- The half-done fill is kept as today, now with the pump numbers.

## 9. Edge cases
1. Update from the old version: people who already use the app start at 0 answers and see Home. Their Driver or Pedestrian choice is kept.
2. An old link to `/nearby?show=tolls&go=driving` still works.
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
3. Add Pharmacy, remove ATM, close and reopen: the set is the same. Driving's set hasn't changed.
4. The eighth button and removing the last one are both refused, on the phone and by the server.
5. Same account on a second phone shows the same buttons; the newest change wins.
6. A driver with no vehicle sees the Vehicle tab and Log fuel; someone on foot without one doesn't.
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
25. Sign out, then sign in as someone new: none of the first person's buttons are there.
26. An app of today's version still works with the new server.
27. A kind switched off in Dominion leaves Home, also a built-in one.
28. If rule 20 is agreed: odometer only, two fills, then both papers: the fills are still there and the service plan appears.

## 11. Build order
Each stage goes live on its own, with its own Play version. The server always goes first and must keep working with the older app.

1. **Home, buttons, counts and the tick.** §4.1 to 4.5, the counts, the Overview card.
2. **Fuel.** §4.6, 4.7, 4.10 and, if agreed, rule 20.
3. **Asking for an account.** §4.8, 4.9 and the Sign-up tab, with the wall off. Then four weeks of counts, then the owner says on or off.

**The same day the wall goes on:** change the promise that no account is needed in three places: the website's Help answer (`apps/plug/site/pages.mjs`), the Play listing (`docs/store/plug/listing.md`), and the privacy page (`docs/store/plug/privacy-words.md` and the live page). **At stage 1:** add the new counts to the privacy page and check the Play data form, which already says app use is counted without a name.

**Best done before advertising, not a blocker:** ATMs and mechanics for Spanish Town, because two of the six starting buttons have nothing behind them today.

## 12. Removed, merged and improved

| What | Why |
|---|---|
| Nearby as a tab | Home takes its place; Nearby is where the answer shows |
| The On foot / Driving switch on Nearby | It would be there twice |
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
2. **Drivers can't see the Vehicle tab until they have a vehicle.** Fix: show it in Driving (stage 1).
3. **Bus isn't in the walking row,** though buses are the fullest part of the app. Fix: a default button (stage 1).
4. **The pump reader has J$ and Jamaican prices written into it,** so it would misread in another country. Fix: rule 17 (stage 2).
5. **Paper scans stop at 500 a day for everyone,** which is about 250 new vehicles. Fix: none now; Plug Admin shows it and the owner can raise it before advertising.
