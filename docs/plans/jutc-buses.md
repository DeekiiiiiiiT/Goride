# JUTC buses in Roam Plug

Asked for by the owner, 27 Dec 2026. Plan only: nothing is built.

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
| Stops on the list | 208, of which 159 are on a route | Yes, after checking |
| Stops for each route | 3 to 7, usually 5. Main stops only | Yes, called "main stops" |
| Fares | 155 of 159 routes: cash, card, and two lower fares | Yes |
| Timetables | 128 PDFs. 117 are real text, 11 are scans | Later |
| How often, first and last bus | Empty on every route | No |

Checked facts:

1. **Spanish Town Square is about 19 km off**, up by Linstead. All 21 buses through Spanish Town use it.
2. "Harbour City Mall" has a broken location (a missing dot).
3. Dunrobin Avenue, Hellshire Main Road and some others have names that match a place far away. Only a person can say which is right.
4. Ten pairs of stops share one location, such as "UWI" and "UWI Front Gate".
5. Route 611 is named Ocho Rios → Spanish Town but its stops end at Half Way Tree.
6. Route 710 uses a stop that isn't on the list.
7. Four routes have no fare: 500, 611, 612, 710.
8. 32 routes have a card fare and no cash fare: they are SmartFare card only.
9. 114 of the 128 timetables end on 15 December 2026. The other 14 have no end date we could read.
10. The page doesn't say when it was last changed.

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
| Dominion staff who can edit stations (`stations.edit`) | Check and move a stop |
| The owner | Publish, take down, and approve a changed fare |

The server checks all of these. Only the server reads or writes the new tables.

## 5. Rules

1. **Nothing is shown until it's checked.** A bus can be published when both end stops are checked and it has a fare.
2. **A stop that isn't checked is left out of the public list of stops.** The bus still shows, with the stops we are sure of.
3. **A person's pin wins.** Once someone at Roam places a stop, a later change on JUTC's page is offered and never applied by itself.
4. **One fare for the whole route.** JUTC lists one price for each route wherever you get on.
5. **Both ways.** A bus runs back along the same stops, unless it starts and ends at the same stop, which makes it a loop. Loops 14 and 14B run in opposite directions and stay as two buses.
6. **Which fare shows first:** cash. A card-only bus shows the card fare with "SmartFare card only". The bus page lists them all.
7. **The two lower fares are kept but not shown** until JUTC's meaning for each is confirmed. The page calls them only "c1" and "c2".
8. **Order in Go:** straight trips first, cheapest first, buses and taxis together. Then taxi trips with one change, as today.
9. **A bus counts for a trip** when it has a checked stop in the town you leave from, or within 1 km of you, and one in the town you're going to, or within 1 km of its middle, in the order it runs.
10. **A changed fare** waits for the owner. Until then people see the last approved one with the date it was checked.
11. **A bus missing from the page** is offered for taking down after two checks in a row, never removed by itself.
12. Money is in J$. JUTC's amounts are used exactly as written, never worked out.

## 6. Screens

### Dominion → Places and Maps → Routes → **Buses** (new tab)

- **Top line:** when JUTC's page was last read, and **Check now**.
- **Stops to check**: a count and **Check stops**. Goes one stop at a time, busiest first.
  - A map with JUTC's pin and any place of ours with the same name, the stop's name, and the buses that use it.
  - **It's right**: saves the stop and opens the next one.
  - **Move the pin**: drag it, or type a place name to jump there; then **Save**.
  - **Same as another stop**: joins the two.
  - **Skip**: comes back at the end.
- **Ready to publish**: buses that have what they need, with **Publish** and **Publish all**.
- **Changes**: new buses, changed fares, changed stops, missing buses. Old and new side by side, with **Use it** and **Not now**.
- **All buses**: search by number or place, filter by kind and state. Opening one shows its stops on a map, its fares, **Publish** or **Take down**, and what is missing if it can't be published.
- **States:** loading; nothing waiting ("Everything is up to date"); JUTC's page couldn't be read, with **Try again**; someone else changed it first.
- **On a phone:** cards, the map on top, and the main button fixed at the bottom.

### Roam Plug

- **Go → Ways to get there:** a bus is a ticket like a taxi's: the number on a blue sign, "Bus", where to catch it and how far, the fare, **See route**. A chip row, **All · Taxi · Bus**, shows only when there are both.
- **Go, first page:** "Taxis from Spanish Town" becomes "From Spanish Town", with the cheapest way to each town.
- **Bus page** (new, `/buses/:number`): number and where it goes, fare, main stops on a line with your nearest one marked, a map, **Walk to the stop**, **Other way**, **Something's wrong**, Save and Share. The credit line is at the bottom.
- **States:** loading; no signal (last seen copy, as Go does today); a bus that was taken down ("We couldn't find that bus", **Find another**).

## 7. Data

All in the `places` schema, closed to everyone but the server.

| Table | Holds | Keys and rules |
|---|---|---|
| `bus_route` | country, company (`jutc`), number, name, kind, state (`to_check`, `published`, `taken_down`), loop yes or no, who published and when, last seen | one row for each company and number |
| `bus_stop` | company, JUTC's own key for the stop, its name, JUTC's pin, our place, checked by and when | one row for each company and key |
| `bus_route_stop` | route, order, stop | one stop for each position |
| `bus_fare` | route, kind of fare (cash, card, c1, c2), amount, currency, checked on, started, ended | one current fare for each kind; a new fare ends the old one |
| `bus_item` | what changed and is waiting | one row for each thing; reading twice adds nothing |

- A checked stop is a normal place of kind "Bus stop", so Nearby and Search find it with no extra work.
- The page's last reading is kept as a fingerprint, so an unchanged page does nothing.
- JUTC's page itself is never stored in the repo, which is public. Tests use made-up routes in the same format.
- Two stops with one name and one location are joined when loaded.

## 8. Server

- **Daily check** in the `explorer` function, one visit a day at its own time, away from the Transport Authority's. Reading and comparing are separate runs, because one live call gets 2 seconds of work.
- It only ever opens `jutc.gov.jm`, stops at 2 MB, and follows no link to another site.
- **Held back, nothing changed:** the page can't be read, fewer than 120 routes, fewer than half the usual fares, or a fare below J$10 or above J$5,000.
- `plug_ways` and `plug_go` also return buses. **The installed phone app must keep working:** the new answer adds a separate `buses` list and leaves `ways` alone.
- `GET /buses/:number` for the bus page.

## 9. Edge cases

- The bus number has letters (`21Ax`, `24Ex`): shown as JUTC writes it, found with or without capitals.
- Someone opens a shared link to a bus that was renumbered: "We couldn't find that bus".
- Both ends of a trip are in the same town: buses only, if two different checked stops are on the line.
- Two buses with the same stops and fare (21 and 23A): both show; after three, "Show all buses".
- A stop is checked, then JUTC moves it: offered under Changes, ours stays.
- Two people check the same stop: the second is told it changed.
- Phone location off: the town you picked is used, with no distances.

## 10. Done tests

1. Loading the page twice adds nothing the second time.
2. Nothing is public after loading.
3. Spanish Town Square can be moved to the right spot, and all its buses follow.
4. A bus with an unchecked end stop can't be published, and the page says why.
5. A bus with no fare can't be published.
6. Spanish Town → Half Way Tree shows buses and taxis, cheapest first.
7. The same trip the other way works. A loop is never offered backwards.
8. A card-only bus says so and shows no cash fare.
9. An unchecked stop in the middle isn't shown.
10. A changed fare waits, and the old one stays public until the owner says yes.
11. Staff can check a stop and can't publish.
12. A broken page changes nothing and says so in Dominion.
13. A missing bus is offered for taking down only after the second check.
14. The version of Roam Plug already on phones still shows taxis exactly as before.
15. No signal: the last seen bus page opens.
16. Every new screen at phone, tablet and desktop size.

## 11. Order of work

1. **Load and check stops.** Tables, reading the page, the Buses tab with Stops to check. *The owner can start checking stops.*
2. **Publish, and buses in Go.** Publishing, the bus page, buses beside taxis. *People can use it.*
3. **Daily check.** Changes waiting in Dominion.
4. **Timetables**, when JUTC posts the new ones.

**The first stops to check** are the ones on the 21 buses through Spanish Town, starting with Spanish Town Square itself. After that, busiest first.

## 12. Findings

1. JUTC's Spanish Town Square pin is wrong. **Fix:** no stop is shown until a person checks it.
2. The timetables ran out on 15 December. **Fix:** launch without times.
3. Route 611's name and stops disagree. **Fix:** it starts unpublished with "The name and the last stop don't match". The same note goes on any other route like it.
4. The lower fares have no name on JUTC's page. **Fix:** keep them hidden until confirmed.
