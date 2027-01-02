# Roam Plug: fewer things, better screens

**Where we stopped (1 Jan 2027):** plan written from the whole app, drawings made, nothing built. The owner looks at the list first (factory playbook, "Fixing screens that already exist", step 2).
**Copy:** `C:/Roam/goride-plug-fuel-near`, branch `plug-fuel-near`, on top of the gas station work. Both go live together.

## What it's for
Anyone opening Roam Plug sees the one thing they came for without scrolling, and finds each thing in one place only.
**It works when:** Home, Vehicle and Me fit one phone screen (393 × 852) with every usual card on; nothing is offered in two places on the same page; the checks below pass.

The look (Transit signs, light and dark) stays, so no new Stitch drawings. Every feature stays.

## Measured today (393 × 852, one verified car, no fuel logged)
Vehicle 1.28 screens, 14 buttons, 6 cards. Me 1.41 screens, 13 buttons. Service plan 3.23 screens. Privacy 1.5. Help 1.09. Home, Settings, Support and Papers fit.
Looked at by eye: about 95 screens, light, phone size.

## Removed, merged and why
| # | Today | Change |
|---|---|---|
| 1 | Vehicle: car card, then Next up card with three services | One card: car, km, a tick for Verified, the next service on its road, "2 more due" when there are, and Service plan |
| 2 | Vehicle: Fuel this month card, History, Spending | One **Spending** square with the month's total |
| 3 | History page and Spending page show the same money | One **Spending** page: month total, six months to tap, filter, then the list. Old `/garage/history` links open it. Download, fills waiting for signal, fix and delete move there. Km per litre shows under Fuel |
| 4 | Vehicle: Log fuel and Log service side by side, two more wide buttons below the fold | Log fuel stays one tap; **+** opens Fuel, Service, A part, Something else. Mechanic and Parts become squares |
| 5 | Home repeats the whole Vehicle card and "Finish setting up your car" | Home shows one row: how far to the next service. Setting up is asked on Vehicle only |
| 6 | Me: My orders, My holds | One **Orders and holds** page, open ones first |
| 7 | Me: Alert settings and Settings | Alerts is a row in Settings. The gear on Alerts still opens it |
| 8 | Me: Find a part (also on Vehicle and in Home's buttons) | Gone from Me. Search finds it for people with no car |
| 9 | Me: two big squares saying 0 Saved, 0 My reports | Two rows, a count only when there is one |
| 10 | Me: Map data | Moves into Privacy, as it must stay reachable |
| 11 | Ways to get there: a tall ticket each, under two to a screen | One row each: what it is, where it leaves from, the fare. Tap opens it. The swap button moves to the top bar |
| 12 | Service plan: 3.2 screens of tall cards | Two-line rows in two groups, Due now and Later |
| 13 | Booked order: banner, steps, shop, time in four cards, the time twice | One card for state and steps, one for shop and car |
| 14 | A shop's parts: a wide Ask to hold under each part | A small button at the right of each row |
| 15 | Parts list: "No shop has it right now" on row after row | Parts in a shop first, the others under one heading, said once |
| 16 | Place pages: a large empty picture box when there's no photo | No box without a photo |
| 17 | Support: six topics, then the same questions again below | Topics, search and the two contact buttons |
| 18 | The bell is on Home, Vehicle and Me only | The same bell on all five tabs |
| 19 | Settings: three large pictures for Light, Dark, Same as phone | One switch with three parts, like km and miles |

Left as they are, looked at and fine: welcome, sign in, adding a vehicle, logging fuel, saved fuel, papers, add a place, search, filter, route and bus pages, asking a shop to hold, booking, alerts. Help stays long on foot: emergency numbers come first and stay big.

## Checked while building
- Nearby with Fuel picked: in one photo the row of types showed only More. It was the photo: all four types show on every later look.

## Data and server
Today only fuel and services carry a cost. A part picked up from a shop is kept by the shop for 90 days and never reaches the person's spending, so "everything in one place" needs:
- New table `explorer.car_cost`: owner, vehicle, kind (`part`, `wash`, `parking`, `toll`, `other`), name, place, day, amount, money sign, and the hold it came from (unique, so once only). Own rows only. Removing the vehicle keeps them, as with fuel.
- `GET /my-vehicle` also gives `costs`. `POST`, `PATCH` and `DELETE /costs`. A sent key stops a double save.
- A hold marked picked up offers "Add to spending" with the price filled in. The person says yes, because the shop may have charged something else.
- Another country's money is shown with its own sign and never added in.
- Mechanic orders already arrive as services. Nothing is counted twice.

## Done-tests
1. A driver with a car opens Vehicle and reads next service, this month's spending and the next paper ending without scrolling.
2. Fuel, an oil change from an order, brake pads from a shop and a car wash in one month: all four are in Spending and the total is their sum.
3. Every old link, alert and help answer that opened History opens Spending.
4. Someone on foot with no car sees no vehicle things on Home or Me.
5. Everything in the "Today" column can still be done.

## Build order
1. Write the screen list for the factory checker (`e2e/screen-check/plug.screens.mjs`) and save today's words and results.
2. Table, server and their tests on the test copy.
3. Vehicle, Spending, the + sheet, Home row.
4. Me, Settings, Orders and holds, Support, Privacy, bell.
5. Ways, Service plan, booked order, shop rows, parts list, place pages.
6. Checker at four sizes in light and dark, every Roam Plug scenario, the real phone, code review.

The server must be live before the new app is uploaded to Play. People with today's app keep their History page.

## Where we stopped (1 Jan 2027)
All 19 changes built and committed on `plug-fuel-near`, not pushed, not live.
- Every Roam Plug scenario at four sizes: 566 of 578 passed, 11 don't apply at that size, 1 failed (the daily fuel reminder, see below; it passes once the leftover fake cars are gone). After the review fixes, Spending and holds were run again: 77 passed.
- App-only scenarios: 42 passed, 3 don't apply. Screen checker: 298 of 312; the rest are the three search pages (a search box in place of the title, on purpose) and Parts on the smallest phone.
- On a real phone, in the installed app: 301 of 308 passed, 1 skipped, 6 failed. All 6 pass after: Vehicle made 21px shorter, two checks brought up to date, and the alerts file put in the test build (copy `google-services.json` from the main folder before building, or the three alert checks fail).
- The daily alerts job goes through every car in one go and is cut off somewhere above several hundred cars. Live has 2. Fixed by the daily alerts job (branch `claude/elastic-payne-192ee7`), which is joined into this branch: 17 of 17 with 2,000 cars, run on the joined code.

**Logos (the owner asked 1 Jan):** the companies' logos from Dominion now show on map pins, in Nearby, Help, Log fuel, the saved slip, Spending and Add a bank; a car with no picture shows its maker's logo. A group of one company has its logo; mixed companies keep the pump. A logo that can't load gives way to the picture for its kind. Parts keep their drawings: a brand's logo can't be read at that size. Checks: `e2e/plugroad-logos.spec.ts`.
**Fuel prices on a station's page** were squashed: bus numbers and price signs shared one style name (`rp-sign`). Bus numbers are `rp-busno` now.
- Joined version, 1 Jan: computer 633 of 634 (the other passed 10 of 10 after). Phone, installed app: 312 of 315. One of the 3 was a real bug, in the live app too: on a slow phone the distance chosen in the filter could be lost, because closing the filter stepped back after the change. Fixed (`closeThen` in `parts.tsx`) with a check that fails on the old build. All 3 pass on the phone now, 10 of 10 each.

Going live, in order: migrations `20270101202705_plug_car_costs.sql`, `20270101213903_plug_morning_alerts_in_turns.sql` and `20270102012541_plug_search_near.sql`, the `explorer` and `platform-catalog` servers, the privacy page, then the new Play build.
