# Roam Fleet: packages and pricing

Written 31 Dec 2026. Plan agreed, nothing built yet. Drawing prompts: `docs/stitch/fleet-packages-*-prompt.txt`. Prices are the owner's to set, so every price here is blank. Costs are only the ones our own code and documents give; anything else says "not known yet".

## 1. Goal

**Roam can sell Roam Fleet in packages: choose what each package holds, set its price in J$, put a company on it, and trust that the company gets exactly that.**

- **Who it's for:** Roam staff in Fleet Admin (roamfleet.co/admin), and the fleet owner who wants to know what they have.
- **What it fixes:** today every company gets everything. The few switches that exist mostly hide a menu item, there are no packages, and there is no place to put a price.
- **The loop:** make a package → set its price → put a company on it → the company sees and uses only that → they ask for more → Roam adds it.

**How we know it works:** every company is on a package; no company loses anything on day one; a feature that isn't in a package can't be used from the screen, a saved link, an old phone app or the server.

## 2. Short answer

### The packages (agreed by the owner, 31 Dec 2026)

| Package | For | What's in it | Why |
|---|---|---|---|
| **Starter** | An owner getting off paper | Cars and their papers, drivers, trips and platform uploads, dashboard, trip, driver and car analytics, basic reports, team, driver app | The records everything else is built on. Costs us little to run. |
| **Standard** | A working rideshare fleet | Starter + **Fuel, Tolls, Driver pay and week close, Expenses** | Fuel, Tolls and Driver pay work out one number together: what each driver owes or is owed. Splitting them gives wrong pay. |
| **Complete** | A fleet run as a full business | Standard + **Maintenance, Inventory, Bank & Cards, Statements, emailed reports** | Looks after the cars and the company's books, once the week already closes cleanly. |

### Extras, added to any package

| Extra | Charge by | Why it's separate |
|---|---|---|
| **Tracking** | Each car with a tracker, each month | Needs a device and a SIM for every car, so our cost grows per car. |
| **Automatic gas card updates** | Each card, each month | The card company's side has a charge per card. Needs Fuel. |
| **Rental** | Each company, each month | A different line of work. Its cars are already counted in the package price. |
| **More photo reading** | A block of extra reads | The only everyday cost that grows with use. |
| **One feature on its own** (Fuel, Tolls, Expenses, Maintenance, Inventory, Bank & Cards, emailed reports; Statements needs Driver pay and Bank & Cards) | Each company, each month | A Starter company can buy only Maintenance without moving up. |

**How to charge for the package: per car, per month.** Owners know how many cars they have, it grows as they grow, and it is hard to argue about. Drivers change every week, and charging per use makes people log less, which spoils the records.

### Always included, never sold separately
Sign-in and security, team and roles, settings, help, alerts, their own exports and full backup, the driver app itself, working without signal, and seeing their old records after moving down.

## 3. Everything Roam Fleet does today

"Cost per use" means money Roam pays each time it is used. Storage is small everywhere: US$0.015 a GB each month after the first 10 GB, US$0.0185 from 2027, and downloads are free (`docs/plans/plug-own-map.md`). It isn't repeated on each line.

Short code paths: **F** = `apps/fleet/src/components`, **D** = `apps/driver/src/components`, **S** = `supabase/functions/_fleet-server`.

### 3.1 Base (always included in every package)

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 1 | Dashboard | Today at a glance: active drivers, trips, cars assigned, driver table, fleet map, check-ins to review, setup list | `F/dashboard` | Cars, drivers, trips | No (our own map) |
| 2 | Cars | List of cars and one page per car: details, status, toll class, who drives it | `F/vehicles/VehiclesPage.tsx` | - | No |
| 3 | Add a car from its papers | Photograph the fitness and registration; the details fill in and the car is matched to its exact model with a picture | `F/vehicles/add-vehicle` | Photo reading | **Yes:** about US$0.01 a paper; a new car picture US$0.04, once per type of car, then shared by everyone |
| 4 | Car papers and expiry dates | Fitness, registration, insurance; warnings before they run out | `F/vehicles/detail` | Cars | Only when a photo is read |
| 5 | Odometer history | Every reading for a car and where it came from | `F/vehicles/odometer` | Cars | Only when a photo is read |
| 6 | Give a car to a driver | Assign, hand over, take back, with check of kit and condition | `F/vehicles/DriverAssignmentModal.tsx`, `D/fleet/handover` | Cars, drivers | No |
| 7 | Photo proof | The photos behind a fill, receipt or check, and how long each is kept | `F/evidence` | - | Storage only |
| 8 | Drivers | List and one page per driver: overview, profile, licence, documents, notes | `F/drivers` | - | Licence photo reading: **yes**, amount not measured |
| 9 | Invite a driver / join requests | Bring drivers in; approve those who ask to join | `F/workforce`, `F/drivers/AddDriverModal.tsx` | Drivers | Email: price not known yet |
| 10 | Driver activity and service quality | Time online, trips accepted, cancelled, rating | `F/drivers/tabs` | Trip uploads | No |
| 11 | Trips | Every trip, add one by hand, trip issues, map of a trip | `F/trips` | Drivers, cars | Road distance lookup, when used: US$5 per 1,000 |
| 12 | Platform uploads (Data Center) | Upload Uber, InDrive and Roam files; columns match themselves; bad rows held for fixing; Uber activity timeline | `F/imports` | - | **Yes** when columns are matched by AI: amount not measured |
| 13 | Exports, full backup, delete, re-upload | Take out everything, or remove a bad upload | `F/imports/ExportCenter.tsx`, `F/imports/DeleteCenter.tsx`, `F/imports/SystemBackupRestore.tsx` | - | No |
| 14 | Trip Analytics | Money, areas, hours, demand, cancellations, coverage, map | `F/trips/analytics` | Trips | No |
| 15 | Driver Analytics | Leaderboard, top and bottom 10, trends, alerts | `F/drivers/analytics` | Trips, drivers | No |
| 16 | Vehicle Analytics | How each car earns and what it costs | `F/vehicles/VehicleAnalytics.tsx` | Trips; cost figures need Fuel, Tolls, Maintenance | No |
| 17 | Reports: Business, Cars, Drivers, Year | Read on screen, save as PDF or spreadsheet | `F/reports` | Trips; each cost line needs its own feature | No |
| 18 | Team | Manager, Accountant and Viewer logins, invites, activity | `F/users`, `F/workforce` | - | Email: price not known yet |
| 19 | Settings: setup checklist, your platforms, preferences, ownership, connect Uber, help, owner security, photo reading share | Company details, notices, two-step login | `F/settings` | - | Text alerts (one kind, week problems): price not known yet |
| 20 | Working without signal, phone app | Fleet and Driver keep working and send later | `F/offline`, `D/offline` | - | No |

### 3.2 Fuel

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 21 | Driver logs a fill by photo | Driver photographs the pump and the dashboard; litres, price and km fill in | `D/fleet/fuel-photo`, `S/fuel_controller.tsx` | Cars, drivers, photo reading | **Yes:** about 0.6 US cents a fill |
| 22 | Review Queue | Fills that need the owner's look; approve or fix | `F/fuel/FuelReimbursementTable.tsx` | 21 | No |
| 23 | Station and price check | Works out which station and flags a wrong price | `F/fuel/pump-check`, `S/fuel_controller.tsx` | Fills with location | No |
| 24 | Transaction Logs | Every fill, search, add a known fill or a claim | `F/fuel/logs` | - | No |
| 25 | Fuel Cards | Cards, who holds each, what was spent | `F/fuel/FuelCardList.tsx` | - | No |
| 26 | Split fill | Part gas card, part cash. Already has its own on/off for each company | `F/fuel/AdminSplitFillModal.tsx`, `S/fuel_split_fill.ts` | 25 | No |
| 27 | Fuel Integrity | Fuel bought against km driven, stop to stop, with flags | `F/fuel/integrity` | Fills, odometer. GPS km needs Tracking | Distance lookups US$5 and address lookups US$5 per 1,000; routes already looked up are kept |
| 28 | Who pays for fuel | Rules for the driver's share and when each starts | `F/fuel/FuelConfiguration.tsx` | Drivers | No |
| 29 | Week's fuel | Splits the week's fuel between company, driver and personal | `F/fuel/reconciliation` | 21-28, trips | As 27 |
| 30 | Fuel Analytics and the Fuel report | Trends, prices, refuels, cars, alerts | `F/fuel/analytics` | Fills | No |

### 3.3 Automatic gas card updates (extra)

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 31 | Card balances and fills pulled in daily | No typing or uploading of gas card statements | `F/fuel/JaaFuelMatchReview.tsx`, `apps/fleet/src/admin/gascards` | Fuel, the company's card account | **Yes:** the card programme has a fee per card each month. Set in Fleet Admin; the amount is kept out of this public file |

### 3.4 Tolls

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 32 | Tag Inventory | Every toll tag, its car, balance and activity | `F/toll-tags` | Cars | No |
| 33 | Automatic tag pull | Tag charges come in through the customer's own browser | `F/toll-tags/ttagPull` | 32, the browser add-on | No |
| 34 | Toll statement upload | For weeks the automatic pull can't reach | `F/fleet-financials/recon/tolls-v2/step1` | - | No |
| 35 | Toll matching | Each toll matched to its trip, so the passenger, driver or company pays the right one | `F/fleet-financials/recon/tolls-v2` | Trips | No |
| 36 | Cash toll receipts | Driver photographs a cash receipt | `D/fleet/expenses` | Photo reading | **Yes:** amount not measured |
| 37 | Toll disputes and money back | Claim tolls the platform didn't pay; driver sees theirs | `F/fleet-financials/recon/tolls-v2/disputes`, `D/tolls` | 35 | No |
| 38 | Toll rules, Tolls page and Tolls report | Who pays; what's missing; totals | `F/fleet-financials/recon/tolls-v2/policy`, `F/reports` | 35 | No |

### 3.5 Driver pay and week close

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 39 | Earnings and Earnings Policy | Driver's share, targets and tiers, and when each rule starts | `F/earnings`, `F/earnings-policy`, `F/tiers` | Trips | No |
| 40 | Week Reconciliation | Eight steps that match the week and lock it | `F/fleet-financials/recon` | Trips, **Fuel, Tolls** | Text alert: price not known yet |
| 41 | Driver Settlements | Who owes and who is owed; collect, pay, log cash, disputes, corrections | `F/fleet-financials/settlements`, `S/week_close.ts` | 40 | No |
| 42 | Wallet | Balances; how the company pays and gets paid. Card details are kept masked, nothing is charged | `F/wallet` | 41 | No |
| 43 | InDrive Wallet (Base, section 5) | Money loaded and used on InDrive | `F/fleet-financials/indrive-wallet` | Trip uploads | No |
| 44 | Ledgers (Base, section 5) | Every money line behind the totals, for the features they have or had | `F/finance`, `F/transactions` | - | No |
| 45 | Close Week and Restatement Queue | The older way to close and correct a week; shows only when 41 isn't open to that person | `apps/fleet/src/App.tsx` | 40 | No |
| 46 | Driver's money page | What I owe or am owed, bank details, "I sent it" | `D/fleet/FleetSettlementPage.tsx` | 41 | No |

### 3.6 Expenses

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 47 | Expense Hub | Expenses, approvals, fixed costs, renewals, receipts | `F/business-finance/expense-hub` | - | **Yes** when a receipt is read: amount not measured |
| 48 | Business Finance overview | Money in, money out, profit | `F/business-finance/simple` | Trips; each cost line needs its own feature | No |

### 3.7 Maintenance

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 49 | Service schedule and jobs to do | What each car needs next, from its maker's book; own schedules; hard use | `F/vehicles/FleetMaintenanceHub.tsx` | Odometer, car matched to its model | No |
| 50 | Log a service, service history | What was done, when and what it cost | `F/vehicles/maintenance-logging` | Cars | No |
| 51 | Service papers | Photograph the garage's bill; it reads and files itself | `F/vehicles/maintenance-logging/papers`, `S/service_papers_routes.ts` | Photo reading | **Yes:** amount not measured |
| 52 | Work orders and Owed to drivers | Send a car to the shop and follow it; driver marks "at the shop"; repairs a driver paid for, and money a driver must return | `F/vehicles/maintenance-logging/work-orders`, `D/car-kit/service` | 49 | No |
| 53 | Inspections and driver requests | Driver reports a problem; owner turns it into a job | `F/vehicles/MaintenanceInspectionPanel.tsx`, `D/car-kit` | Driver app | No |
| 54 | Find parts | The right part for the exact car | `F/vehicles/find-parts` | Car matched to its model | No |
| 55 | Warranty and claims, Maintenance report | Track warranty; totals | `F/vehicles`, `F/reports` | 50 | No |

### 3.8 Inventory

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 56 | Stock and movements | Parts and supplies, places, receive, issue, move, low stock alerts | `F/inventory` | - | No |
| 57 | Vehicle kits and assets | What each car must carry (jack, spare, papers), who holds each item | `F/inventory` | Cars | No |
| 58 | Driver's car kit | Driver checks the kit and reports what's missing | `D/car-kit` | 57 | No |

### 3.9 Bank & Cards, Statements, emailed reports

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 59 | Bank & Cards | Accounts, statement upload, match each line, deposits | `F/business-finance/bank-cards` | Expenses | No |
| 60 | Driver transfer check | Matches what drivers sent to what arrived: exact, short, over, missing | `F/business-finance/bank-cards` | 59, Driver pay | No |
| 61 | Statements | Profit and loss, balance sheet, cash flow, projections, notes, depreciation | `F/business-finance/statements` | Expenses, trips | No |
| 62 | Emailed reports | A report sent on a schedule | `S/reports_routes.ts` | Reports | Email: price not known yet |

### 3.10 Tracking (extra)

| # | Feature | What it does for the customer | Where | Can't work without | Cost per use |
|---|---|---|---|---|---|
| 63 | Where is it now | Live place, speed, engine on or off | `F/vehicles/tracking` | A tracker in the car | **Yes:** device US$111 (`docs/roam-tracking-phase4.md`), SIM about 100 MB a month. SIM price, fitting and server cost: not known yet |
| 64 | GPS km | Real km against odometer km, in Fuel Integrity | `F/fuel/integrity` | 63, Fuel | As 63 |
| 65 | Was it at the pump? | Checks the car was at the station when fuel was bought | `F/fuel/pump-check` | 63, Fuel | As 63 |

Tracking has only been proven with a test phone in a car. **Don't sell it until one real tracker has worked in a real car.**

### 3.11 Driver app, in one place

| Part | Belongs to |
|---|---|
| Home, trips, start and record a trip, my car, profile, documents, invites, weekly check-in, hand over, settings | Base |
| Fuel photo, split fill | Fuel |
| Cash toll receipt, toll disputes | Tolls |
| Earnings from the fleet, pay the fleet, bank details | Driver pay |
| Ask for a service, service papers, at the shop, inspections | Maintenance |
| Car kit | Inventory |

Drivers who work for themselves, with no company, are not part of any Fleet package and keep what they have.

### 3.12 Built or parked, not counted yet

- **Fleet Admin's own pages** (Overview, Companies, Sign-up requests, People, Toll platforms, Trackers, Gas cards, Health, Storage, Audit log, Staff & access, Settings) are Roam's tools. They are never sold, so they have no row.
- **Rental** (`rental`, `F/rentals`): live on the web since 31 Dec 2026; a company has it once its owner adds it. Bookings, renters, prices, hand over, agreement, deposits, tolls to the renter. Needs cars, papers and odometer; its toll charging needs Tolls, its bank matching needs Bank & Cards. Costs a licence reading per renter. Sold as an extra.
- **Delivery** (`rush_delivery`: couriers, deliveries, settlements, supply health, two analytics pages): closed for now. Not in any package.
- **Performance dashboard** (`F/performance`) and **Claimable loss**: old code. No page opens the first, and claims have no page of their own. Not sold.

## 4. What we already have to build on

| Piece | State | What we do with it |
|---|---|---|
| Fleet Admin at `/admin` (`apps/fleet/src/admin/revamp`) | Working | Home of the new section. Same look, menu and staff login |
| Whole-product switches (Settings → Features) | **Half built.** Six switches. Fuel and Tolls hide menus; Driver app, Equipment, Claimable loss and Performance change nothing | Replace the list with the real features in section 5 |
| Feature list in code (`packages/platform-settings/src/modules.ts`) | **Half built.** Made for selling, but the names don't match how Fleet is split today | Left alone: Enterprise and Delivery use it. Fleet gets its own list, and every old Fleet switch is read and saved through it |
| On/off for one company (`enabled_modules` on the company) | **Half built.** Only the Enterprise product has a screen for it | Fleet gets its own, inside the company page |
| Server refusal | **Almost missing.** Only split fill is checked on the server; everything else can be reached with a link | One check for every request |
| Services (`service_lines`: rideshare, delivery, rental) | Working, set per company | Kept. A service says what work they do; a package says which tools they get |
| Photo reading allowance | Working: 200 a month per active driver, at least 500 a company, with "Give more" | A package can carry its own number |
| Staff roles and activity log | Working | Every package change is logged |
| Online payment (WiPay) | **Half built.** One-time payment for the closed Delivery service; no screen uses it. No monthly charge, no invoice | Left for the payments step |
| Packages, prices, who is on what | **Missing** | This plan |

## 5. The features we switch and sell

Thirteen switches. Small enough to understand, and each one works alone or names what it needs.

| Feature | Rows in section 3 | Needs | Starter | Standard | Complete |
|---|---|---|---|---|---|
| Base | 1-20, 43, 44 | - | Yes | Yes | Yes |
| Fuel | 21-30 | Base | Extra | Yes | Yes |
| Tolls | 32-38 | Base | Extra | Yes | Yes |
| Driver pay | 39-42, 45, 46 | **Fuel and Tolls** | - | Yes | Yes |
| Expenses | 47-48 | Base | Extra | Yes | Yes |
| Maintenance | 49-55 | Base | Extra | Extra | Yes |
| Inventory | 56-58 | Base | Extra | Extra | Yes |
| Bank & Cards | 59-60 | Expenses | Extra | Extra | Yes |
| Statements | 61 | **Driver pay, Expenses and Bank & Cards** | - | Extra | Yes |
| Emailed reports | 62 | Base | Extra | Extra | Yes |
| Automatic gas card updates | 31 | Fuel | - | Extra | Extra |
| Tracking | 63-65 | Base (64 and 65 also need Fuel) | Extra | Extra | Extra |
| Rental | 3.12 | Base, and the Rental service. Tolls to the renter also need Tolls; bank matching also needs Bank & Cards | Extra | Extra | Extra |

**Why Driver pay needs both Fuel and Tolls.** A driver's week is their share of trips, less their fuel and tolls, less cash held. The week can't lock until tolls are sealed and fuel is worked out (`week_close.ts`). A fleet that never uses toll roads simply has no tolls that week, and the toll step already hides itself. Selling Driver pay without them would mean rebuilding the week close and risking wrong pay.

**Why Statements needs the most.** A profit figure without driver pay, or a balance sheet without the bank, looks finished and is wrong. 

**How profit is shown, on every page that has it** (Business Finance, Reports, Statements, dashboard, analytics, car pages):
- Driver pay off: no profit or margin. Money in and money out only, with what isn't counted.
- Driver pay on, but Fuel, Tolls, Expenses or Maintenance not On: the figure's own name says so, for example **"Profit before maintenance"**, never plain "Profit". The same name goes on the PDF and spreadsheet.
- All on: "Profit".

**Companies that only rent cars out** have no drivers' weeks, so the Driver pay need doesn't apply to them: Statements needs only Expenses and Bank & Cards, and profit follows the other lines. Their usual plan is Starter + Rental, with Tolls and Maintenance as extras.

### Smaller parts you can also switch

Inside a feature, these parts have their own switch, in a package or for one company. All start on, except split fill, which keeps each company's setting today. They can't be priced on their own, which keeps the price list short. A part can need another feature too; without it the part is off.

| Inside | Parts with their own switch |
|---|---|
| Base | Trip Analytics, Driver Analytics, Vehicle Analytics |
| Fuel | Split fill (has a switch today), Fuel Integrity, Fuel Analytics |
| Tolls | Automatic tag pull |
| Maintenance | Service papers, Find parts, Inspections and driver requests, Warranty and claims |
| Inventory | Driver's car kit |
| Bank & Cards | Driver transfer check (needs Driver pay) |
| Tracking | GPS km, Was it at the pump? (both need Fuel) |

**Everything else moves only with its feature,** because something else depends on it. Examples: fuel review and fuel rules feed driver pay; toll upload, matching and rules lock the week; the station check lets fills approve themselves; cash toll receipts are how a driver gets money back; service history feeds the schedule. Driver pay and Statements have no parts.

## 6. Users and permissions

| Who | Can do |
|---|---|
| Platform owner, super admin, Fleet admin | Everything in this section, through a new "change plans" permission |
| Fleet ops, support, analyst, viewer | Look only here. Change buttons are not shown, and the server refuses because they don't hold that permission |
| Fleet owner (customer) | See their own plan, ask for more |
| Fleet manager, accountant, viewer | See "not in your plan"; the ask goes to their owner |
| Driver | Never sees packages or prices |

A company only ever sees its own plan. Prices of other companies are never shown to a customer.

## 7. Screens

All new screens are added; no existing screen or function goes away. On a phone: cards, bottom sheets, one main button and the rest behind ⋯. Every screen has loading, empty, could not load (**Try again**) and no signal (last saved copy, change buttons resting) states.

### Fleet Admin (8)

**A1. Packages** (new menu item under Fleet setup; tabs: Packages, Features, Companies, Requests)
- A card for each package: name, price per car each month or "No price yet", number of companies, features, Draft / Live / Retired.
- **New package**: opens A2 empty. Tap a card: opens A2 filled.
- **New companies start on**: a choice of live packages. Starts as Everything.
- Empty: "No packages yet" with **New package**.

**A2. One package**
- Name; one-line description the customer sees; price in J$ per car each month (may be blank); smallest monthly charge (may be blank); photo reads per driver (starts at today's 200).
- Tick list of features, each opening to its smaller parts. Ticking Driver pay ticks Fuel and Tolls and says why. Unticking Fuel says what else goes with it. Base is ticked and fixed.
- **Known cost** under each feature, from section 3, seen by staff only.
- Main button **Save**. A draft also has **Make live**. Behind ⋯: **Copy**, **Retire**. A retired package takes no new companies; those on it stay. A package nobody has ever used can be deleted.
- Saving a change to a live package opens A3 first.
- Leaving with unsaved changes: **Keep editing** / **Leave without saving**.

**A3. Check before saving** (overlay)
- Lists the companies affected and what each gains or loses.
- Added features start at once. For a removed feature, each company keeps the old version of the package until its own change is ready (rule 6).
- New price: applies to companies joining from now. A tick, off at first, "Also change companies already on it", with a start month.
- **Save changes** / **Go back**.

**A4. Features** (tab)
- Each feature: what it does, needs, which packages have it, how many companies use it, and its smaller parts.
- Tap for a sheet: price as an extra in J$ (may be blank), charged by company, car, tracked car or card.
- **Pause**: for trouble. Starts at once, asks for a reason. Automatic parts and new driver entries wait; staff can still type things in, seal, close weeks and pay drivers. Closing a week first lists any driver work waiting in it, and each one is either **Add now** (staff type it in from the photo) or **Move to next week**. **Resume** ends it and the waiting work goes through.
- **Take away from everyone**: for good. Lists the companies and what goes with it, then gives each one a waiting change (rule 6). **Bring back** reverses it. Base has neither button.
- Settings → Features shows this same list, so there is one set of switches.

**A5. Companies** (tab: who has what)
- Each company: package, extras, cars counted, monthly total or "No price yet", waiting changes. Search; filter by package, by feature, "Has an extra", "Change waiting".
- Tap: opens A6. **Export** saves the list.

**A6. Company page → new tab "Plan"**
- Package, price, start date; cars counted and the sum; each extra with its price; each feature as On, View only or Off and where that comes from (package, extra, given free, turned off by Roam, paused, taken away from everyone); any waiting changes, one line each with its date and what it waits for; old weeks still to be paid; history of who changed what and why.
- **Change package** (A7), **Add or remove a feature** (A8). On a waiting change: **Cancel this change**.

**A7. Change package** (overlay, three steps)
1. Pick a package. 2. What they gain and lose, weeks still open, drivers still owing or owed, and when each starts. 3. Price: the package price filled in, can be changed for this company with a reason.
- **Put on this package**. After: the Plan tab shows it, with "Starts now" or "Moves down on Monday 11 January".

**A8. Add or remove a feature for this company** (overlay)
- Pick the feature → **Add as an extra** (price), **Give free** (reason, optional end date) or **Turn off** (reason). What it needs is added with it, and shown first.
- **Extra photo reads**: a number a month and a price. It adds to the package's allowance.
- **Smaller parts**: switch one on or off for this company, with a reason.
- Requests tab: company, what they asked for, when. **Add it** opens the right place filled in: A7 for a package, A8 for a feature, extra or more reads. **Say no** asks for a reason, which the owner sees.

### Roam Fleet (4)

**F1. Settings → Your plan**: package, what's in it, extras, photo reading used, and "You can add": other packages, features, extras and more photo reading, with a short line on each. **Ask for this** opens F2. Price shows when Roam has set one. Each ask shows its state: **Asked**, **Added**, or **Not this time** with Roam's reason and **Ask again**. "Your team asked for" lists what staff wanted, with **Ask Roam** and **Dismiss**.

**F2. Ask** (sheet, for a package, feature, extra or more photo reading): what it does, a note box, **Send**. After: "We have your request" and the button becomes **Asked**. A second tap never sends a second request.

**F3. Not in your plan** (page, reached from a saved link or old notice): "Fuel isn't in your plan", one line on what it does. Owner: **Ask for this**. Others: **Ask your owner**, which alerts the owner and adds a line to "Your team asked for" in F1. **Back to dashboard**.

**F4. View only**: a small "View only" chip in the page's top bar. Add, edit and delete buttons are gone. **Export** stays. Tapping the chip explains it and offers **Ask for this**. It never pushes the page down.

**Existing Fleet screens that change:** the menu leaves out features the company never had; dashboard cards, report tabs, car and driver tabs and cost lines for a missing feature are left out, never shown as J$0; the Services card's **Add Rental** becomes **Ask for this** when Rental isn't in the plan. A car gets a new **Left the fleet** action behind ⋯, with a date: it keeps every record and stops counting. The fleet's held-work list shows the new kinds of driver work (section 10).

### Roam Driver (1)

**D1. Not available**: the button for a missing feature isn't shown. If an older app still sends the work: "Saved. Your fleet will check this." Never a lost photo, never a word about packages.

## 8. Rules

**What a company has**
1. A feature works when it isn't taken away from everyone **and** it is in their package, an extra or given free **and** Roam hasn't turned it off for them **and** everything it needs also works.
2. Turned off by Roam beats everything else. Base can't be turned off. A smaller part works only when its feature does.
3. Each feature is **On**, **View only** (they had it and have records there) or **Off** (they never had it).
4. Roles still apply. A package never gives a person more than their role allows.

**Changing**

5. Adding starts at once.
6. Moving down starts on a Monday, Jamaica time. Fuel, Tolls, Driver pay, and anything they need, also wait until every week already started is closed **and** no driver has unpaid money to carry forward, because there will be no next week to carry it to. That means the unpaid balance the week close itself would carry, **not** passenger cash a driver already kept as part of their pay. While it waits, **the old package and the old price both stay**, and Fleet Admin shows "Waiting: 2 weeks still open". What a driver owes is finished as today: collect it, or write it off with a reason. **What the company owes a driver can never be written off.** If that is the only thing left, and the week's fuel and tolls are sealed, the company may move down, and **Pay** and **Close** stay open for just those old weeks until the driver is paid. There is no other way to skip the wait.
7. Moving down never deletes anything. Old records can be seen and exported. Everything returns if they move back up.
8. Automatic work stops for a feature that isn't On: gas card updates, tag pulls, emailed reports, service reminders. Trackers stay fitted, and nothing new is saved.
9. **There is one way to lose a feature.** A package edit, a package change, Turn off, Take away from everyone, a free feature ending and a feature losing something it needs all go through the same step, which works out everything affected and makes the waiting changes together or refuses. 
10. **A paused feature still counts as On** for everything that needs it. Only a named list stops: photo reading, card updates, tag pulls and new driver entries. Sealing, closing, paying and staff entry never look at Pause. No week closes with driver work still waiting in it, so no fill or toll is left out of a driver's pay.

**Existing companies, day one**

11. Every company goes on a package called **Everything**: all features they can use today, no price. Any on/off already set for a company is carried over. Nobody notices a change.
12. Everything is for staff only and never offered to a customer.
13. New companies start on Everything until the owner picks another in A1. A company can't be created without a plan.

**Money**

14. Prices are stored in whole cents and shown as J$. A blank price is "No price yet", never J$0. J$0 means free, on purpose.
15. Monthly total = the larger of (price per car × cars counted) and the smallest monthly charge, plus each extra (price × its own count). A company on a package with no price has no total.
16. Cars are counted on the 1st of each month: every car not deleted and not marked **Left the fleet**. A resting car still counts, because its records are still used. A tracked car counts while a tracker is on it. One count is used everywhere.
17. Each company keeps the price it agreed. A new package price never changes it unless A3's tick is used.
18. These totals are for information. **Nobody is charged by this plan.**

## 9. Data

New tables in the `fleet` schema. Browsers can't read or write them; only the server can.

| Table | Holds | Keys and limits |
|---|---|---|
| `product_features` | the 13 features and their smaller parts: key, name, words, needs, part of, paused, taken away, extra price, charged by | key is unique; Base can't be paused or taken away |
| `packages` | name, words, state | unique live name |
| `package_versions` | each saved version: price, smallest charge, photo reads per driver | never changed once live; price ≥ 0 or blank |
| `package_version_features` | which features and parts that version has | one row per pair |
| `company_plans` | company, package version, agreed price, extra photo reads and their price, start, end, who, why | one current and at most one waiting per company |
| `company_feature_changes` | why a company is waiting to lose features: the cause, from when, and the package change it belongs to, if any | one row per cause; the features lost are always worked out, never stored |
| `company_plan_features` | extras, free and turned off, with price, dates, reason | one active row per company and feature |
| `plan_requests` | what a company or its staff asked for (package, feature, extra, reads), state, answer | one open request per company and thing |
| `plan_commands` | every change: who, what, why, and the request's own key | the same key twice gives the first answer again |
| `company_month_counts` | cars counted on the 1st of each month | one row per company and month |
| `plan_settings` | `watch` (nobody refused, only written down) or `on` | one row |
| `plan_watch` | what would have been refused while watching | counts per company, feature and address |
| `company_feature_copy` | the last worked-out answer for each company, including pauses | rewritten in the same step as every change that can affect it: plan, feature, Pause, Resume, Take away, Bring back |

- **Two people at once:** packages, company plans and features carry a version number. A save with an old number is refused.
- **Two losses at once:** if a feature is already waiting and a second reason arrives, the earlier date wins and both reasons are kept. Cancelling one leaves the other. Features in one package change leave together, and the price changes that day.
- **Every company has a plan:** the database adds it in the same step that creates the company, however it is created. If that fails, sign-up fails cleanly and can be tried again. Today a failure there is only logged (`fleet_owner_provision.ts`).
- **One answer in one place:** a database function gives each feature's state for a company. The server, scheduled jobs and the direct toll calls all ask it. No screen works it out for itself.
- **Carried over:** the six whole-product switches, and each Fleet company's own on/off settings, with split fill as a smaller part of Fuel. Old Fleet settings are then read and saved only through the new list. Enterprise and Delivery keep theirs. Safety switches used while building (such as `recon_v2`) are not packages and stay as they are.
- **Index** every company column. Plans and history are never deleted; they are ended.
- A package's photo reads per driver, and any extra block a company buys, feed the allowance that already exists.

**As built (31 Dec 2026), where it differs from the lines above:**

- A change that loses nothing happens at once. One that loses something happens on a Monday, Jamaica time (`fleet-plans-hourly`).
- While a change waits, the company counts on both its current and its waiting version, so neither can be edited under it.
- **Week Reconciliation** opens with any one of Driver pay, Tolls or Fuel. The server hides the steps for the rest, and without Driver pay the week ends with the matching.
- **Profit:** without Driver pay there is no profit or margin, only money in and out, with the costs not counted named. With Driver pay but not every cost, it is called "Profit before maintenance" and so on, with no margin. One rule (`packages/finance-core/src/profitWords.ts`) for the screens, the PDF and the spreadsheet.
- Logging cash on the Dashboard goes with Driver pay.
- In Roam Driver, a button for something the fleet doesn't use isn't shown. With no answer yet, every button stays and what is sent is kept for the fleet.

## 10. Server

**One check for every request.** It goes in `requireAuth` (`rbac_middleware.ts`), straight after the company check (`company_gate.ts`), where the company is already known.

1. A list says which feature each server address belongs to, or "always". The six `routes.generated.json` files already list every address, so **a test fails when a new address isn't on the list**.
2. View only: looking and exporting are allowed, changes are refused. Off: both refused, code `NOT_IN_PLAN` with the feature's name, so the screen can show F3.
3. Shared addresses check the kind of work being sent, not just the address: `/upload`, `/scan-receipt`, `/fuel-entries` (also used by Driver pay), `/transactions`, `/vehicles` and below it (parts, maintenance), `/trips`, `/driver-work-review`, `/reports`, `/fuel/split-fill`.
4. The answer is kept for up to one minute. If it can't be worked out, the stored copy of the last answer is used, so a fleet keeps exactly what it had. If even that can't be read, Base works, anything else says "Try again in a minute", and we are alerted. It never opens everything.

**Three ways around that check, all closed**
- **Direct toll and fuel calls.** Signed-in people can call some database functions without our server. They are the toll command itself (`toll_v2_command`: seal, reopen, charge, decide disputes), eight toll reads, and the fuel drift check and its "run now". The command and the reads ask for the feature state before doing anything; View only allows the reads and refuses the command.
- **Direct table reads.** Older Fleet tables (fuel, toll tags, expenses, maintenance and others) can be read by any signed-in member of the company. That right is removed for tables holding a company's records, which no screen or server function reads that way. It stays for what the apps do read directly: public fuel prices (Fuel Analytics uses them), a driver's own profile and car, and the company's own name.
- **Scheduled jobs** have no signed-in person, and some run wholly inside the database.

| Rule | Jobs |
|---|---|
| **Skips a company without the feature** | Gas cards: `jaa-check`, `jaa-pull`, `jaa-gas-update-*`. Tolls: `toll-v2-matcher-sweep`, `toll-v2-nightly`, `fleet-toll-low-balance`. Fuel: `fuel-photo-read`, `station-check-release`, `fuel-new-station-checks`, `fuel-v3-nightly`, `fuel-period-auto-close`, `fuel-period-job-sweep`. Maintenance: `service-paper-read`, `fleet-maintenance-nightly`, `fleet-maintenance-events`, `mm-hard-use-nightly`. Inventory: `fleet-inventory-nightly-integrity`. Emailed reports: `fleet-report-schedules`. Rental: `rental-night`. Tracking: day totals sent in by the tracking server |
| **Always runs: Base** | `vehicle-picture-worker`, `vehicle-picture-fill`, `fleet-activity-drift-check`, `fleet-ops-periods-nightly` (rebuilds activity by week from trips), `ai-allowance-tidy` |
| **Always runs: money safety** | `recon-worker-wake`, `fleet-finance-recon-nightly`, `fleet-finance-doctor-nightly`, `finance-statement-drift-nightly`, `fuel-drift-check-nightly` |
| **Always runs: clean-up and privacy** | `fleet-evidence-cleanup-daily`, `service-paper-cleanup`, `driver-offline-receipts-purge`, `driver-bank-accounts-clean-up`, `fill-gps-tidy`, `rental-files`, `purge_fleet_activity_400d`, `file-link-resign-monthly` |
| **Not a company's job** | Everything for parts, manuals, pictures of parts, places, fuel prices, Plug, Partners, Delivery and the database itself |

**Two tests keep it closed:** one lists every database function and table a signed-in person can reach, one lists every scheduled job by name with its rule above. Anything new that isn't on our list fails.

**Driver work is never lost.** The held-work list (`driver_work_review.ts`) already keeps what the phone sent and has a "feature is off" reason, but takes only five kinds of work: cash toll, trip by hand, hand over, kit check and report update. Fuel fills, split fills, service papers, maintenance requests and inspections are added, with the photo kept. The owner sees each one and can keep it as a note or dismiss it; if they get the feature, **Add** puts it in. Work held by a pause goes through on Resume, or sooner with **Add now**.

**Rental is checked twice:** the company runs the Rental service **and** has the Rental feature. That covers its menu, its own dashboard, the Rental tab on a car, rental money in Bank & Cards, its addresses, its role and its nightly toll job. Today they look only at the service.

**New calls**

| Call | Who | Notes |
|---|---|---|
| Read packages, features, companies, requests | Fleet Admin staff | paged, 50 at a time |
| Save, copy, make live, retire a package | Admins | refuses if someone else changed it first; returns who is affected |
| Pause, resume, take away or bring back a feature; set its extra price | Admins | reason needed |
| Preview a company change | Admins | gains, losses, open weeks, dates, total |
| Change a company's package; add, give, turn off; cancel a waiting change | Admins | safe to send twice; logged |
| Answer a request | Admins | |
| Read my plan; ask for a package, feature, extra or reads | Fleet owner | own company only; one open request for each |
| Ask my owner | Fleet staff | alerts the owner once per thing |
| `/enterprise/me/modules` (exists) | Fleet and Driver apps | keeps its old answer for older phones, and adds each feature's state |

A daily job moves waiting changes that are ready.

## 11. Edge cases

1. Two staff change one company together: the second is told to refresh.
2. The same change is sent twice: one change.
3. A person has the page open when the feature goes: the next save is refused kindly and what they typed stays on screen. The menu updates within five minutes or on return to the app.
4. A driver was without signal for days and sends fuel after a move down: held for the owner.
5. A company moves down, then up before Monday: the waiting change is cancelled.
6. Any change would leave Driver pay without Tolls: Driver pay is shown as going too and both wait together, or staff go back.
7. A week is reopened for a correction after a move down: Roam gives Driver pay free with an end date, the week is corrected, then it ends.
8. A company with no cars: total is the smallest monthly charge, or J$0.
9. A free feature reaches its end date: it follows the moving-down rules.
10. A company never closes its week to keep a feature: it stays on the old price, so it gains nothing, and A5's "Change waiting" filter shows it.
11. Reports for old dates: costs recorded then still show, so past profit doesn't change.
12. A suspended company: the suspension comes first, as today.
13. Roam staff opening a company for support: they see what the company sees.

## 12. Done tests

**Day one**
1. For every company, the features available before and after are the same.
2. A new company gets the package chosen in A1.

**Packages**

3. A package can be made, saved as a draft, made live, copied and retired.
4. Ticking Driver pay ticks Fuel and Tolls; saving it without them is refused by the server.
5. A blank price shows "No price yet"; 0 shows as free.
6. Changing a live package lists the right companies before saving.
7. A new price leaves existing companies alone unless the tick is used.
8. A retired package can't be given to a company.

**Company**

9. Putting a company on Starter removes Fuel from its menu, dashboard, reports and car pages.
10. Opening a Fuel link then shows F3.
11. Calling a Fuel address directly is refused, for every Fuel address on the list.
12. Reading tolls straight from the database is refused when Tolls is Off.
13. An extra starts within one minute.
14. Moving down with an open week waits; closing the week lets it move on the next Monday.
15. After moving down, old fills can be seen and exported but not added, changed or deleted.
16. Moving back up brings everything back, the same count and totals.
17. A free feature ends on its date.
18. Turned off by Roam beats the package.
19. The monthly total matches a hand-worked example with a smallest charge, two extras and a removed car.

**Everyone**

20. Pausing Fuel stops photo reading within a minute, while staff can still add a fill, seal, close the week and pay. Resuming sends the waiting work through.
21. Base can't be paused or taken away, and the server refuses it.

**Money safety**

22. A Standard company with no tolls in a week can still close it and pay.
23. Closed weeks don't change by a cent after any package change.

**Jobs and drivers**

24. Every scheduled job follows its rule in section 10: feature jobs skip a company without the feature and still serve the others; Base, money safety and clean-up jobs run for everyone.
25. An older Driver app sending a fill to a company without Fuel gets "Saved", and the owner finds it held.
26. The Driver app shows no Fuel button for a company without Fuel.
27. An independent driver sees no change.

**Who can**

28. A viewer sees everything and changes nothing, on screen and by direct call.
29. An owner can't read another company's plan or change their own.
30. Asking twice makes one request.
31. Every change is in the activity log with who, when and why.
32. Extra photo reads raise that company's allowance by exactly that number, and no other company's.

**Safety net**

33. A server address missing from the list fails the check.
34. If the plan can't be worked out, a fleet keeps exactly what it had and we are alerted. With no stored copy, only Base works.
35. Every screen passes on iPhone 16, iPad Air and desktop, with loading, empty, error and no-signal states.

**From the second opinion**

36. With Tolls Off or View only, calling the toll command directly to seal, reopen or charge is refused.
37. Reading the fuel, toll, expense and maintenance tables directly with a fleet login is refused.
38. A new reachable database function, table or scheduled job that isn't on the list fails the check.
39. Unticking Fuel on a live package leaves a company with an open week fully working until that week is closed.
40. Turn off, Take away from everyone and a free Tolls ending each wait for open weeks, and take Driver pay with them.
41. While a change waits, the old price shows. It changes on the day the features do.
42. A driver with an unpaid balance keeps the change waiting; collecting or writing off lets it go. A closed week where the driver kept passenger cash as pay doesn't hold it up.
43. Two staff saving the same package: the second is refused. The same save sent twice makes one change.
44. Every way of creating a company gives it a plan, and a failed plan means no half-made company.
45. Support, analyst, fleet ops and viewer logins are each refused on every new change call.
46. A held fuel fill, split fill, service paper, maintenance request and inspection each keep their photo and can be added once the feature is on.
47. Statements can't be added without Driver pay, Expenses and Bank & Cards. No profit figure shows without Driver pay. With Maintenance off, every page, PDF and spreadsheet says "Profit before maintenance".
48. Turning off Find parts leaves the rest of Maintenance working, and its address is refused.
49. Marking a car Left the fleet keeps its records and lowers the count on the next 1st.
50. An owner can ask for a package, an extra and more reads, sees a "not this time" reason, and can ask again. A manager's ask reaches the owner.
51. Enterprise and Delivery companies have the same features before and after.
52. A Starter company opens Ledgers and InDrive Wallet. Adding Maintenance adds Owed to drivers, for the roles that can open it today.

**From the second check**

53. With Fuel paused and a driver's fill waiting, closing that week stops until the fill is added or moved to next week, and the driver's pay includes it in the right one.
54. With Fuel and Tolls paused, a week that needs its automatic fuel seal still seals, closes and pays.
55. A company that only owes a driver can move down; that old week can still be paid and closed, and nothing else in Driver pay can be changed.
56. A write-off of money owed to a driver is refused.
57. Pausing Fuel, then making the plan lookup fail, leaves Fuel paused.
58. Free Tolls ending while a move down is already waiting keeps both reasons; cancelling the move still ends Tolls on its date.
59. Bank & Cards without Driver pay shows no Driver transfer check.
60. A company with the Rental service but not the Rental feature sees the normal dashboard and no rental tab, menu or rental money, and the nightly toll job skips it.
61. A company that only rents cars can have Statements without Driver pay, and its profit shows.
62. Fuel Analytics still shows market prices after the direct reads are removed.
63. **Add it** on a package, a feature and a reads request opens the right form for each.

## 13. Build order

1. **Foundation:** the feature list, tables, the one answer, everyone on Everything. Nothing looks different (tests 1, 2, 43, 44, 51).
2. **Server check in watch mode:** it records what it would refuse and refuses nothing. Fix the lists until they are right (11, 12, 33, 34, 36-38, 57, 62).
3. **Fleet Admin screens** (3-8, 18-21, 28, 31, 32, 39-42, 45, 47-49, 53-56, 58, 63).
4. **What customers and drivers see**, then real refusals (9, 10, 13-17, 22-27, 29, 30, 35, 46, 50, 52, 59-61).
5. **First real packages:** the owner's prices go in and new companies start on one.

**Later, a separate plan:** monthly charging, invoices and receipts, GCT, late payment and what is paused, free trials, yearly prices, customers changing plan themselves.

## 14. Costs behind each package

| | Known cost to Roam |
|---|---|
| Any package | Photo reading, worst case about **US$1.10 per active driver each month** if the whole allowance is used (`docs/plans/ai-allowance.md`). A company with one or two drivers still gets 500 reads, so it can reach about **US$2.75 a month** |
| Starter | About US$0.01 a car paper, US$0.04 for a car type's first picture, plus licence reading and column matching, both not measured yet |
| Standard | Starter + about 0.6 US cents a fuel fill + distance lookups at US$5 per 1,000 (Google's list price, kept in `api_pricing.ts`) |
| Complete | Standard + garage bills read by photo (not measured) + report emails (price not known) |
| Tracking | US$111 a device + SIM + server share. The last two are not known yet |
| Automatic gas cards | The card programme's monthly fee per card |
| Rental | One licence reading for each renter, not measured yet |
| More photo reading | About US$0.55 for each 100 extra reads, at the same worst-case rate |

**Not in any of these:** Roam's fixed monthly bills, support time, and payment company fees. A price has to cover them too.

To find before setting prices: the SIM price, tracker fitting, tracking server bill, email and text prices, and one month of real photo reading per company from the API Center.

## 15. Findings

1. **Four of the six whole-product switches change nothing** (Driver app, Equipment, Claimable loss, Performance). Fix: the new list replaces them.
2. **Hiding a menu item doesn't stop its page or its server address.** Fix: section 10.
3. **The feature check lets everything through when its answer is missing.** Fix: keep that for faults, but the server is what decides.
4. **The Delivery payment has a price written in the code** (`fleet_module_checkout.ts`). Fix: take prices from the packages table when payments are built.
5. **That same payment can finish itself in demo mode.** Fix: remove demo mode before any real payment work.
6. **An owner can add Rental themselves for free today.** Fix: leave it until packages go live; then it becomes "Ask for this". Companies that already have it keep it.
7. **Recorded trips use a free public map service** with no promise it stays up. Fix: don't promise trip recording as a paid feature until it runs on our own.

8. **Look-only platform staff can send changes on some older Fleet Admin addresses.** The shared guard treats only the Fleet viewer role as look-only (`product_admin_guard.ts`). Fix: this plan's own changes use the new permission; the older addresses get their own small fix.
9. **An older plan in this public repository holds real money figures** (`docs/financial-statements-plan.md`). Fix: take the figures out as a separate small job.

### Second opinion (DSH, 31 Dec 2026)

19 points, each checked against the code: 16 right and fixed above, 3 partly right.

| # | Point | Result |
|---|---|---|
| 1 | A failed lookup opens everything | Right. Stored copy, then Base only |
| 2 | Toll command can be called directly | Right. Checked inside the command |
| 3 | A live package edit removes a feature at once | Right. Package versions |
| 4 | Turn off skips the Driver pay rule | Right. One way to lose a feature (rule 9) |
| 5 | The feature list in code belongs to Enterprise | Right. Fleet gets its own |
| 6 | Statements needs more | Right. Needs Driver pay, Expenses, Bank & Cards |
| 7 | Ledgers and InDrive Wallet are in the wrong group | Right. Moved to Base |
| 8 | Rental's needs and addresses | Partly. Addresses, role and job added. Tolls and Bank & Cards stay optional, because bookings, hand over and payments work without them |
| 9 | Look-only staff can change things | Right. New permission; older addresses are finding 8 |
| 10 | No version or repeat protection | Right. Added |
| 11 | Sign-up can leave a company with no plan | Right. Made in one step |
| 12 | Held work can't take fuel or service work | Right. Kinds added. (It does already store what the phone sent; DSH said it didn't) |
| 13 | Missing jobs | Partly. Jobs added and sorted. Money checks and clean-up must keep running, so they are not switched off |
| 14 | Tables can be read directly | Right. That right is removed |
| 15 | Off for everyone freezes pay | Right. Pause never stops closing or paying |
| 16 | Costs | Partly. Small-company figure, unmeasured items, Rental and extra reads added. The US$5 price does have a source: Google's list price in `api_pricing.ts` |
| 17 | Waiting has no end and no price rule | Right. Old price stays; old weeks end by collecting, paying or writing off |
| 18 | No "sold" state for a car | Right. **Left the fleet** added |
| 19 | Missing pages and request states | Right. Added. Fleet Admin's own pages are named but not sold |

On smaller switches, DSH listed 25 rows as safe. The plan uses 15 parts. Left out: station check (fills approve themselves with it), transaction logs (where staff fix fills) and cash toll receipts (drivers would lose money back), plus several too small to sell.

### Second check (DSH, 31 Dec 2026)

12 points on the changed parts, each checked against the code: 10 right, 2 right with a different fix. All are in the plan.

| # | Point | Result |
|---|---|---|
| 1 | Pause could close a week without waiting driver work | Right. Added now or moved to next week first |
| 2 | Paused might count as not working | Right. Rule 10 |
| 3 | "No driver holds cash" could never clear | Right. Uses the unpaid balance the week close carries |
| 4 | Money owed to a driver can't be written off | Right. Pay and Close stay open for that old week |
| 5 | The stored copy could miss a pause | Right. Written in the same step |
| 6 | Profit shows too high without Maintenance | Right problem, different fix. Hiding profit would take it from every Standard company, so the figure is named for what it leaves out |
| 7 | Smaller parts had no needs; Owed to drivers was in two places | Right. Needs added; it belongs to Maintenance, because it is about repairs |
| 8 | Two losses, one waiting slot | Right. One waiting row per feature |
| 9 | Rental looks only at the service | Right. Checked twice; both nightly jobs listed |
| 10 | Job list incomplete, test 24 wrong | Right. Every Fleet job named with its rule |
| 11 | Fuel Analytics reads prices directly | Right. Public prices stay readable |
| 12 | Package requests opened the wrong form | Right problem, wider fix. Each kind opens its own |

**Found while checking:** companies that only rent cars out have no drivers' weeks, so they could never have bought Statements. Fixed in section 5.

## 16. Out of scope

Charging money. Enterprise, delivery and other apps' packages. Packages for independent drivers. Changing how weeks, fuel or tolls are worked out. A Roam Driver drawing: D1 only hides buttons and reuses a message that exists.
