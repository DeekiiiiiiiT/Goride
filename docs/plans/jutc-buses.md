# JUTC buses in Roam Plug

Asked for by the owner, 27 Dec 2026. Started 27 Dec 2026: steps 1, 2 and 3 are built and tested on the test copy, not live. Left: step 4, when JUTC posts new timetables. Checks: `scripts/bus-api-checks.mjs --slot=<slot>`, `playwright.buses.config.ts`, `supabase/tests/plug_buses_checks.sql`, `plug_buses_go_checks.sql` and `plug_buses_daily_checks.sql`, `playwright.plugstock.config.ts plugroad-buses`. To put live: run `20261227220548_plug_buses.sql`, `20261227225923_plug_buses_go.sql`, then `20261227234250_plug_buses_daily.sql`, in that order, before the server and the apps. Revised the same day after the second opinion ([jutc-buses-second-opinion.md](jutc-buses-second-opinion.md)); §13 says what changed.

## 1. Goal

Someone going from one place to another in Roam Plug sees the JUTC buses beside the taxis, with the bus number, where to catch it and what it costs.

- **For:** people on foot in Kingston, St. Andrew, St. Catherine and the other places JUTC serves.
- **Problem it removes:** Go shows taxis only. On many trips a J$100 bus is the cheapest way and we don't say so.
- **It has worked when:** a person in Spanish Town going to Half Way Tree sees both, and every bus shown has stops and a fare that a person at Roam checked.

**Permission:** the owner has spoken to JUTC and they said it is fine to use the information (27 Dec 2026). Roam Plug shows a credit in words: "Bus information: JUTC".

## 2. Today

- Go finds taxis between two towns: straight ones first, then two with one change (`places.plug_ways`, `apps/plug/src/app/Go.tsx`).
- A taxi route is exactly two towns and one fare each way (`places.route`, `places.route_fare`). A bus has a number, a line of stops and several fares, so it doesn't fit there.
- "Bus stop" is already a kind of place, with its own icon and Nearby filter. None is on the map yet.
- The daily Transport Authority check already has the parts to reuse: visit, compare, hold back anything odd, approve in groups.

### What JUTC publishes (read 27 Dec 2026)

One page, `jutc.gov.jm/bus-routes-guide/`. The routes and stops are inside the page as plain data; no login.

| What | Count | Use it? |
|---|---|---|
| Routes | 159: 76 regular, 28 express, 32 premium express, 23 country | Yes |
| Stops on the list | 208, of which 158 are on a route | The 158, after checking |
| Stops for each route | 3 to 7, usually 5. Main stops only | Yes, called "main stops" |
| Fares | 123 routes have cash and card. 32 are card only. 4 are blank | Yes |
| Timetables | 128 PDFs | Later |
| How often, first and last bus | Empty on every route | No |

Checked facts:

1. **Spanish Town Square is about 19 km off**, up by Linstead. All 21 buses through Spanish Town use it.
2. **Half Way Tree looks about 2 km off**, in New Kingston. 66 buses use it. The owner's eye settles it.
3. "Harbour City Mall" has a broken location (a missing dot). No route uses it.
4. Ten pairs of stops share one location, such as "UWI" and "UWI Front Gate".
5. Route 611's name says Spanish Town. Its stops end at Half Way Tree, and JUTC's own notice in March 2026 says Half Way Tree. The name is what's wrong.
6. Route 710's middle stop, "St Thomas", isn't on the stop list.
7. Blank fares: 500, 611, 612 and 710. Blank doesn't mean free. [JIS](https://jis.gov.jm/jutc-launches-new-port-antonio-to-kingston-bus-route/) gives 710 as J$700 cash and J$600 card. The second opinion also found fares for 612 (J$400 and J$350) and 500, which we could not confirm.
8. The 32 premium buses take the SmartFare card only. JUTC's own FAQ says so.
9. **Every regular bus with a fare costs the same: J$100 cash, J$50 card**, however long the route. So a city fare doesn't depend on where you get on. Country fares do go up with distance (J$100 to J$2,000).
10. C1 and C2 are the lower fares. JUTC's notices call Concession 1 seniors and Concession 2 children, students and disabled people. The amounts on the page look swapped against those notices.
11. All 128 timetables were opened: 114 end on 15 December 2026, and 14 have no end date we could read (11 of the 128 are scans).
12. The page doesn't say when it was last changed.
13. Our map has borders for all 775 communities, so a pin can be placed in its town. The 235 small places have a point only.

## 3. Scope

| P0 | P1 | Later |
|---|---|---|
| Load the routes, main stops and fares | Timetables: next buses from this stop, once JUTC posts new ones | Rural school buses |
| A map check of the stops in Dominion, busiest first | The buses that serve a stop, on the stop's own page | Bus and taxi in one trip, with a change |
| Buses beside taxis in Go | Search by bus number ("21B") | SmartFare top-up shops as places |
| A bus page: number, stops, fares | | Live bus locations |
| Daily check for changes | | |

**Out of scope:** private buses and coasters, selling tickets, card balances, and saying how long a bus takes.

## 4. Users and permissions

| Who | Can |
|---|---|
| Anyone using Roam Plug | See published buses only |
| Dominion staff who can view routes (`fuel.view`) | See everything on the Buses page |
| Dominion staff who can edit stations (`stations.edit`) | Check and move a stop that no published bus uses |
| The owner | Publish, take down, use a change, type a fare, move a stop that a published bus uses |

The server checks all of these. Only the server reads or writes the new tables. Staff who move a stop on a live bus send it to **Changes** for the owner. The other place screens in Dominion refuse the move for staff and say to use the Buses page.

## 5. Rules

1. **Nothing is shown until it's checked.** A bus can be published when both end stops are checked and it has a cash or card fare.
2. **"Checked" lives in one place: the stop's own place on our map.** A stop counts when its place is verified and public. If that place is later removed, the stop goes too, and a bus that loses an end stop is hidden until it's fixed.
3. **An unchecked stop in the middle is left out** of the public list. The bus still shows.
4. **A person's pin wins.** A later change on JUTC's page is offered and never applied by itself.
5. **Every checked stop has a town.** It is filled in from the map border the pin is inside, and the checker can change it.
6. **The bus's title comes from its first and last stops**, never from JUTC's name for it. That puts 611 right without anyone typing.
7. **Both ways.** A bus runs back along the same stops. A bus that starts and ends at the same stop is a loop: it runs one way only, and carries on past the end to the start. 14 and 14B are the two loops.
8. **Fares**
   - **City buses** (regular, express, premium): one fare, wherever you get on.
   - **Country buses:** the fare is for the whole route, end to end. Anywhere else on it the app says "Full trip J$550. Ask the fare to your stop".
   - Cash shows first. A premium bus shows the card fare and "SmartFare card only".
   - The public page shows cash and card only. C1 and C2 are kept and never shown until JUTC explains them.
   - A blank fare can be typed in by the owner, with where it came from and the date.
9. **A bus counts for a trip** when, in the order it runs, it has a checked stop to get on and a later one to get off.
   - Get on: the stop's town is the one you leave from, or the stop is within 1 km of you.
   - Get off: the stop's town is the one you're going to, or the stop is within 1 km of that town's middle.
10. **Order in Go:** straight trips first, cheapest first, buses and taxis together. Country buses without a fare for your stop come next. Then taxi trips with one change, as today.
11. **A changed fare** waits for the owner. Until then people see the last approved one with the date it was checked.
12. **A bus missing from the page** is offered for taking down after two complete checks in a row, never removed by itself.
13. **Same stops, new number:** offered as "Same bus, new number". Its fares, saves and links stay. **Same number, both ends different:** a new bus, and the old one is missing.
14. Money is in J$. JUTC's amounts are used exactly as written, never worked out.

## 6. Screens

### Dominion → Places and Maps → Routes → **Buses** (new tab)

- **Top line:** when JUTC's page was last read, and **Check now**.
- **Stops to check**: a count and **Check stops**. Spanish Town's 42 stops first, then busiest first.
  - **Several at once.** A map with up to 10 stops that are near each other, each with its name.
    - Tap the ones that look wrong. The button counts the rest: **The other 8 are right**.
    - Any stop we already doubt never joins a group: a broken or shared location, outside the parish JUTC gives, or more than 1.5 km from our place of the same name.
  - **One at a time**, for the doubted and tapped ones. The map shows JUTC's pin, our places of the same name, and the buses that use it.
    - **Move the pin**: drag it, or type a place name to jump there.
    - **Town**: already filled in; tap to change.
    - **Use this place**: links a place we already have, so nothing is on the map twice.
    - **Same as another stop**: both use one place.
    - **Save** opens the next one. **Skip** puts it at the end.
- **Ready to publish**: buses that have what they need, with **Publish** and **Publish all**.
- **Changes**: new buses, changed fares, changed stops, moved stops, new numbers, missing buses. Old and new side by side, with **Use it** and **Not now**.
- **All buses**: search by number or place, filter by kind and state. Opening one shows its stops on a map, its fares, **Add a fare** when it's blank, what people reported, **Publish** or **Take down**, and what is missing if it can't be published.
- **States:** loading; nothing waiting ("Everything is up to date"); JUTC's page couldn't be read, with **Try again**; "These changed. Look again" when it isn't what you saw.
- **On a phone:** cards, the map on top, and the main button fixed at the bottom.

### Roam Plug

- **Go → Ways to get there:** a bus is a ticket like a taxi's: the number on a blue sign, "Bus", where to catch it and how far, the fare, **See route**. A chip row, **All · Taxi · Bus**, shows only when there are both.
- **Go, first page:** "Taxis from Spanish Town" becomes "From Spanish Town", with the cheapest way to each town.
- **Bus page** (new, `/buses/:id`): number and where it goes, fare, main stops on a line with your nearest one marked, a map, **Walk to the stop**, **Other way**, **Something's wrong** (fare, a stop, or it doesn't run), Save and Share. Saved buses show on Go and in Me with saved routes. The credit line is at the bottom.
- **States:** loading; no signal (last seen copy, as Go does today); a bus that was taken down ("We couldn't find that bus", **Find another**).

## 7. Data

All in the `places` schema unless it says otherwise, closed to everyone but the server.

| Table | Holds | Keys and rules |
|---|---|---|
| `bus_source` | one row for JUTC: address, last complete reading and its fingerprint and counts, last read, last error, next try, who is running now and until when | one row for each company |
| `bus_route` | country, company, number, JUTC's name, kind, state (`to_check`, `published`, `taken_down`), loop, who published and when, last seen, times missing | its own id that never changes; one live bus for each number |
| `bus_stop` | JUTC's key, name and pin, and which of our places it is | one row for each company and key. **No "checked" here** |
| `bus_route_stop` | route, order, stop | one stop for each position; a loop's first and last are the same stop |
| `bus_fare` | route, kind (cash, card, c1, c2), amount, currency, where it came from, checked on, by whom, started, ended | one current fare for each kind; a new fare ends the old one |
| `bus_item` | what changed and is waiting, old and new, and a revision | one row for each thing; reading twice adds nothing |
| `explorer.bus_report` | who, which bus, which stop, what's wrong, amount, when | never changes a bus by itself |

- `explorer.saved_item` also accepts `bus`.
- A checked stop is a normal place of kind "Bus stop" with its town in `pcode`, so Nearby and Search find it with no extra work.
- **Joining** points both JUTC stops at one place. Route positions don't change. Two in a row at one place show once. When Dominion merges two places anywhere else, the bus stops follow (`keep_stand_links` gets the same line for buses as it has for taxis).
- One server action saves a stop: place, pin, town and link together, or nothing.
- The 50 stops no route uses aren't loaded. Route 710's missing middle stop is kept as a name with no pin.
- JUTC's page is never stored in the repo, which is public. Tests use made-up routes in the same format.

## 8. Server

- **Daily check** in the `explorer` function, one visit a day, away from the Transport Authority's. A timer calls it, and each call does one step: **read** (fetch, check, save the reading) or **compare** (in the database, against the saved reading). A step claims the row for two minutes, so one that is cut off is simply done again. Each step saves everything or nothing.
- It only opens `jutc.gov.jm`, stops at 2 MB, and follows no link to another site.
- **Is the page whole?** The data has to close properly, and every route needs a number, a kind, at least two stops and its fare fields. If not, it's a failed read: nothing is saved or compared, and it doesn't count towards "missing twice".
- **Held back for the owner to look at:** fewer than 9 in 10 of the last complete reading's routes or fares, or a fare below J$10 or above J$5,000. The first reading needs at least 150 routes.
- **Use it** carries the revision the owner saw. If it has changed, nothing happens and Dominion says so.
- **The installed phone app must keep working.** `plug_go.to` and `plug_ways.ways` stay exactly as they are. Buses come in a new `buses` list beside each, and the new screens merge them.
- `GET /buses/:id` for the bus page.

## 9. Edge cases

- The bus number has letters (`21Ax`, `24Ex`): shown as JUTC writes it, found with or without capitals.
- A link to a bus that was renumbered still opens it. A link to one that was taken down: "We couldn't find that bus".
- Both ends of a trip are in the same town: buses only, if two different checked stops are on the line.
- Two buses with the same stops and fare: both show; after three, "Show all buses".
- A stop is checked, then JUTC moves it: offered under Changes, ours stays.
- Two people check the same stop: the second is told it changed.
- Phone location off: the town you picked is used, with no distances.
- A town reachable only by bus shows in the new app, and doesn't show as a taxi town in the old one.

## 10. Done tests

1. Loading the page twice adds nothing the second time. Nothing is public after loading.
2. Spanish Town Square and Half Way Tree can be moved, and all their buses follow.
3. A stop's town is filled in from its pin, and can be changed.
4. A group can't be approved with a doubted stop in it, and a tapped stop is left out. Each stop records who checked it and when.
5. A bus with an unchecked end stop, or with only C1 and C2 fares, can't be published, and the page says why.
6. Spanish Town → Half Way Tree, with the real pins, shows buses and taxis, cheapest first. So does the way back.
7. Braeton → Naggo Head shows both 14 and 14B. Neither is ever offered backwards.
8. Port Antonio → City shows its fare. Getting on part-way shows "Full trip" and is never ranked as the cheapest.
9. A card-only bus says so and shows no cash fare. C1 and C2 are never in a public answer.
10. 611 is titled Half Way Tree – Ocho Rios.
11. Removing a checked end stop's place hides the bus from people and says why in Dominion.
12. Using an existing place, joining two stops, and joining at a loop's end each leave one place on the map and every bus in order.
13. A changed fare waits, and the old one stays public until the owner says yes. A second change after the owner opened the page is refused.
14. Staff can check a stop, can't publish, and can't move a live bus's stop from any screen.
15. A page cut off at 130 routes changes nothing. So does one missing its fares.
16. A step stopped half-way is done again with no doubles. Both steps are timed on the live server.
17. A missing bus is offered for taking down only after the second complete check.
18. A new number for the same stops keeps saves and links. A number given to a different trip makes a new bus.
19. Save and "Something's wrong" work for a bus, and ask for sign-in when needed.
20. The version of Roam Plug already on phones shows exactly what it shows today, with a bus-only town and a bus cheaper than every taxi in the data.
21. No signal: the last seen bus page opens.
22. Every new screen at phone, tablet and desktop size.

## 11. Order of work

1. **Load and check stops.** (built, not live) Tables, the two-step reading, the Buses tab with Stops to check. *The owner can start checking stops.*
2. **Publish, and buses in Go.** (built, not live) Publishing, the bus page, Save and Something's wrong, buses beside taxis. *People can use it.*
3. **Daily check.** (built, not live) Changes waiting in Dominion. It reads at 5:40 am, and starts the day after the owner first loads the buses.
4. **Timetables**, when JUTC posts the new ones.

**The first stops to check** are the 42 on the 21 buses through Spanish Town, starting with Spanish Town Square and Half Way Tree. Those buses can go live before the rest are checked.

## 12. Findings

1. JUTC's Spanish Town Square and Half Way Tree pins look wrong. **Fix:** no stop is shown until a person checks it.
2. The timetables ran out on 15 December. **Fix:** launch without times.
3. Route 611's name is wrong. **Fix:** titles come from the end stops.
4. The lower fares look swapped on JUTC's page. **Fix:** never shown until JUTC explains them.

## 13. After the second opinion

18 points, each checked against the code and JUTC's page. All are answered in the plan above.

- **Taken as advised:** the installed app's lists stay untouched (M2); the fare counts (M3); loops carry on past the end (M5); "checked" kept in one place (M6); a half-loaded page is a failed read (M8); Save and reports for buses (M9); a bus keeps its own id (S1); the owner decides moves on live buses (S3); changes carry what the owner saw (S4); stops checked in groups (S5); stop counts (T1); C1 and C2 off the public page (T3).
- **Done differently:**
  - **M1:** right that a stop needs a town. But our map does have borders for communities, so the town fills itself in. It also called JUTC's Half Way Tree pin correct; it sits in New Kingston.
  - **M3:** 612 and 500's fares couldn't be confirmed, so nothing is loaded for them. The owner can type a fare with its source.
  - **M4:** right for country buses. City buses keep one fare: every regular bus with a fare costs the same, whatever its length.
  - **M7:** right that the check needs somewhere to keep its place. Two steps are enough, not chunks: this is a small page of plain data, not a 34-page PDF. Test 16 times it on live.
  - **S2:** joining points two stops at one place, so no route has to be rewritten.
  - **S6:** titles come from the end stops for every bus, not a one-off correction for 611.
  - **T1:** 710 isn't blocked by its middle stop, which is left out like any other unchecked stop.
  - **T2:** the timetable counts stay. All 128 files were opened, not a sample.
