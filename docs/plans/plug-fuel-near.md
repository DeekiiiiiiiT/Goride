# Roam Plug: gas stations near you (1 Jan 2027)

Asked for by the owner. Approved 1 Jan: start at 4 km.

## Rules
1. Gas stations within 2, 4 or 6 km (4 to start). None that close: only the nearest, and it says so. **The server** never tells of one further than 6.9 km from the rounded point, except that nearest one.
2. Nearby follows the phone only while it's open and on screen. Moves under 100 m and shaky readings don't count. The server is asked again when the rounded point changes (about 1 km). A dragged map stays put until My location is tapped.
3. A group of the same kind keeps its picture with a number. A mixed group is the plain number. Opening one is as before.
4. Jamaica's money is stored as `J$` and shown as `$` in Roam Plug (owner, 1 Jan; the other apps keep J$). Compare stored signs, never shown ones.
5. A row shows 87, 90 and diesel, only those with a price. ULSD is on the station's page, and on the row for a car that takes it.
6. A **verified** car: its fuel stands out on the row, its price is under the pin, a group shows the cheapest fresh one. `_shared/pumpGrade.ts` decides the pump: the maker's manual first, then 87, 95, 98 or diesel from the car list. 90, 91 and 92 are unclear, so nothing is pointed out.
7. Over 7 days old: faded, with its age.
8. The whole list of stations and places is closed. Fleet and Driver read stations signed in (`fleet-fuel/stations`). Copies of those two already on phones are still answered on the old link by their app name.

## Left after this goes live
- Remove the old-phones answer (`OLD_PHONES` in `platform-catalog/index.ts`) once new Fleet and Driver phone versions are out.
- Speed and battery on a real phone before the new Roam Plug build is uploaded.

## Checks
`e2e/plugroad-fuelnear.spec.ts` (every rule above), `fuelNear.test.ts`, `pumpGrade.test.ts`, `nearbyRoutes.test.ts`, `e2e/fleet-fuel-choose-station.spec.ts`.
