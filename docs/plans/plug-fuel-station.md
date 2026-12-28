# Roam Plug: which station a fill was at, and when its price counts

Same rule as Roam Driver (`packages/fuel-core/src/fillGps.ts`): Roam's server names the station only when it is sure. Nobody is asked.

## Rules

1. The app reads the location quietly while Log fuel is open. The server judges the readings itself; an older app's single spot is never enough.
2. Sure = 5 readings that agree, a parked car, a verified station with a checked pin within 50 m, and no other station close by. Anything less: the station is blank.
3. A bad location never stops a fill from being saved.
4. **Choose** stays, and is optional. What the person picks is a note on their own log. It never makes a price count.
5. A fill never creates a station and never moves a pin.
6. A Plug price goes public only when a second, different person's price for that station and grade is within 3%, in the price window. A fill the same person logged in Roam Fleet is not a second person. Staff can still approve one by hand in Dominion.
7. The readings are kept apart, seen only by the server, and deleted after 30 days, or with the fill or the account.

## Scenarios

| # | Scenario | Where |
|---|---|---|
| 1 | Parked at a checked station, nothing picked: Roam names it, price report made | app |
| 2 | Parked at a station whose pin is unchecked: blank, no price | app |
| 3 | Two stations close together: blank, no price | server |
| 4 | No station near: blank, no new station made | server |
| 5 | Location off: saved, blank | app |
| 6 | An older app's single spot: saved, blank, no price | server |
| 7 | The picked station is another one: kept on their log, no price | app |
| 8 | The picked station is the same one: price report made | server |
| 8b | The pick is a shop with a pump, or a place that has since gone: never swapped for the station nearby, no price | server |
| 9 | "It's not listed": blank, no price | server |
| 10 | Fake location: blank, no price | server |
| 11 | Far from the last fill to be true: saved, blank | server |
| 12 | No signal: readings wait with the fill, judged when sent, once | app |
| 13 | Sent twice: one fill, one price report | server |
| 14 | One person, one price: not public. Three from the same person: still not | database |
| 15 | Two people who agree: public. Two who don't: not | database |
| 16 | The same person in Fleet and Plug: not two people. Another driver's: public | database |
| 17 | A Fleet price alone still goes public, as today | database |
| 18 | Staff approve one Plug price: public | database |
| 19 | Fill deleted: its readings go, and a price nobody else backs stops being live at once | database |
| 20 | Readings older than 30 days are deleted; nobody signed in can read them | database |
| 21 | Download my data has the person's own readings | server |

Can't run on the test copy: a real phone at a real station, at night and under a roof.
