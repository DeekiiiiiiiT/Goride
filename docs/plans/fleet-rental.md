# Roam Fleet: Rental

Written 31 Dec 2026. Built 31 Dec 2026, not live.

## Where we stopped
- **Live on the web since 31 Dec 2026** (PR 318): all six slices, the five database files and the server. No company has Rental until its owner adds it.
- Second opinion (48 points) worked in: section 14. Drawings (53 phone, 47 desktop): build checklist in section 16.
- Code reviewed twice; every finding is fixed and has its own check.
- **Tried on a real phone** (31 Dec 2026, test copy, shrunk like the Play build): a whole hand over and take back with the real camera and a signature. Found and fixed: the phone app could not share or open the agreement, receipt or bill.
- **Next:** Roam Fleet 16 (1.0.15) goes to Play so phones get Rental. Before a real renter: the lawyer's agreement wording, the insurer's written word, and the accountant on GCT and any licence.

### How it went live
1. Push the branch and open a pull request. Every GitHub check has to be green.
2. Set the server secret `RENTAL_LICENCE_KEY`: 32 characters or more, random, kept in a safe place. Never change it afterwards, or stored licence numbers can't be read.
3. Run the five database files in order, each with its logbook line: `20261231210624`, `20261231211034`, `20261231211430`, `20261231212443`, `20261231213107`. Each stops by itself, with nothing changed, if live isn't what it expects.
4. Check: no rights for anon or authenticated on any rental table or function, the nightly job is listed, and the nightly money and toll checks still agree.
5. Merge. The server and the app go out from main.
6. Look at: an existing company's menus and profit (unchanged), **Add Rental** in Settings, and sign-up offering Rental.

**Undo:** no company has Rental until its owner adds it, so the quick way back is to revert the merge. The new tables can stay, empty and unused. The older functions these files changed give the same answers for a company without rentals, so they can stay too.

### Built differently from the plan (this wins)
- Reads are POST calls (`fleet-ops/rentals/read/:what`), so no name, phone or licence ending is ever in an address or a log.
- Licence photos are pictures only and are not sent to the outside virus checker, because they are personal papers.
- The agreement is filled in and stored by the database, and a signature counts only with the mark of the exact wording that was read.
- **Where is it now** became one line on the rental page: "Last seen at <toll>, <time>".
- Offering a car for rent marks it as a rental car. There is no second switch.
- Every photo that is replaced, or sent and never used, is deleted from storage by the file job. The 7-year clean-up covers photos; signature files and agreement text are not cleaned up yet.
- A discount can never be more than the hire and extras: changing the dates or the car is refused until the discount comes off.
- A car that was only priced or marked off the road can be deleted. One that was ever booked or rented can't.
- Each day of income keeps the car that was out that day, so a swap never moves income between cars.
- A do-not-rent renter whose details were removed stays in the list. **Allow again** clears the mark, and they are then added like anyone new.
- A new renter form always starts empty; what was left unsaved is offered with **Carry on**.

## 1. Goal
A company can rent its own cars to the public by the day, week or month, all inside Roam Fleet: book the car, check the renter, hand the car over, take it back, charge what is owed, return the deposit, and see the money in the same statements as everything else.

**It worked when:** one car can go from booking to closed on a phone, no car can be booked twice, and the profit, deposit and "who owes us" figures agree with the rental records to the cent.

**Where the ideas came from.** Three public projects were read for ideas only (BookCars, CarRental, Rent-a-Ride). None of their code, pictures, wording or screen designs is used. The builder works from this file and Roam's own code, never from those projects.

## 2. Today (before the build)
- There is no rental feature. "Rental" is a coming-soon choice at sign-up (`apps/fleet/src/config/transportKinds.ts`, `supabase/functions/_shared/transportKinds.ts`: `line: null`).
- No company has rental.
- Code treats any unknown kind of work as rideshare in many places (list in section 9.6).
- Handing over a car (`vehicle_custody_routes.ts`) only works for an assigned driver.
- Toll charges carry the car and a time (`toll.charges.occurred_at`, with `time_precision` of exact, minute or date_only). All have a driver today.
- `btree_gist` is installed, so the database itself can refuse overlapping bookings.
- Reused as they are: cars, fitness and registration papers, licence reading, odometer history, shop jobs, tracker location, toll charges, Bank & Cards, statements, private file storage, the server's PDF maker (`reports_render.ts`).

## 3. Users and permissions
New permissions. Which role gets what lives only in `packages/auth-client/src/permissions.ts`; the server reads it. The server's list of permission names (`rbac_middleware.ts`) gets the same names, with a test that every name a route asks for exists in the first file.

A new staff role, **Rental desk**, so counter staff don't need to be managers. It is added everywhere a Fleet role is known: `access_resolution.ts`, the role levels, the roles table, staff invites, `jwtRole.ts`.

| Permission | Lets a person | Owner | Manager | Rental desk | Accountant | Viewer | Driver |
|---|---|---|---|---|---|---|---|
| `rentals.view` | See calendar, bookings, renter name and phone | yes | yes | yes | yes | yes | no |
| `rentals.manage` | Book, change, cancel, hand over, take back, edit renters | yes | yes | yes | no | no | no |
| `rentals.money` | Payments, charges, discounts, deposits, close | yes | yes | yes | yes | no | no |
| `rentals.licence` | See the licence photo and full number | yes | yes | no | no | no | no |
| `rentals.override` | Rent past a stop that allows it; lift a do-not-rent mark; write off a debt | yes | yes | no | no | no | no |
| `rentals.settings` | Prices, rental settings | yes | yes | no | no | no | no |

- Renters have no login in this version.
- The server checks every permission. Hiding a button is never the protection.
- A company never sees another company's renters, and a do-not-rent mark is never shared.

## 4. Scope
**First version (P0):** everything in sections 5 to 12.

**Next (P1):** GCT; holiday and season prices; paid extras (child seat, delivery of the car, extra cover); young or new driver charge; reminders by WhatsApp or email; odometer read from the photo. **GCT comes first:** until it is built, a company that says it is registered for GCT can't turn Rental on, and is told why.

**Later:** customers booking online; card payments online; renter login.

**Never:** a marketplace of many companies, price comparison, other currencies, other languages.

## 5. Stories
Each starts "As staff at a rental company".

1. **Book.** Given a car offered for rent and a renter with a valid licence, when I pick dates and save, then the car is held, the price is fixed, and nobody else can book it for those dates.
2. **Refuse a clash.** Given a car already held, when two people save overlapping dates at the same moment, then exactly one succeeds and the other is told who has it and shown free cars.
3. **Hand over.** Given a booking for today, when I take the photos, km, fuel, payment, deposit and signature, then the car shows as Out.
4. **Extend.** Given a car that is out, when the renter wants more days and the car is free, then the new price is worked out from the same agreed rates and the difference is added.
5. **Take back.** Given a car that is out, when I record the return, then I see pickup and return side by side and the extra charges are worked out for me.
6. **Chase.** Given a car not back on time, when the free hour passes, then it shows Overdue without anyone changing it.
7. **Charge a toll.** Given a toll on a car that was rented at that time, when it arrives, then it is added to that rental and never goes to a driver.
8. **Close.** Given a returned car, when nothing is owed, then I return the deposit and close the rental. The screen tells me until when tolls can still arrive; closing sooner is allowed, and a late toll opens it again.
9. **Refuse a renter.** Given a renter marked do not rent, when I try to book, then I am stopped and shown the reason.
10. **See the money.** Given rentals in a month, when I open Statements, then rental income, deposits held and money owed are each on their own line.

## 6. Screens

**Drawings:** all 100 drawn by the owner 31 Dec 2026, checked, no redraws (checklist in section 16). Concept: every rental is a boarding pass. Phone 53 screens (`docs/stitch/fleet-rental-fleet-phone-prompt.txt`), desktop 47 (`docs/stitch/fleet-rental-fleet-web-prompt.txt`). The end of each file says which plan screen each drawing covers and what is reused without a drawing.
**Look:** Fleet's own look (dusk gradient, white 24px cards, Plus Jakarta Sans and Inter, light only). Every action is a visible button, 48px on phones. No browser pop-ups. No people in pictures. Money written J$. Dates like "Sat 2 Jan 2027".

**Where it sits:** one new item, **Rentals**, in the Fleet Ops menu, shown only when the company has rental. The desktop top bar keeps its shape. Inside: four tabs, **Calendar, Bookings, Renters, Prices**. On phones: title in the top bar with a search icon, the four tabs as a switch, alerts behind the bell.

Every screen has: loading (grey shapes), empty, could not load (with Try again), no permission, and no signal. A failed save keeps everything typed.

### S1 Calendar
- **Shows:** one row per rental car, days across. Bars: Booked, Out, Overdue, In the shop, Off the road. Cars with no driver first.
- **Desktop:** 14 or 30 days. **Phone:** a day picker with a card per car: free, or who has it and until when.
- **Buttons:** New booking, Today, back, forward, Filter (car, status). Tap a bar: opens S4. Tap a free day: S3 with car and date filled in.
- **Top line:** Going out today, Due back today, Overdue. Each opens the list.
- **Empty:** "No cars to rent yet" with **Add a rental car**: the add-vehicle steps that exist, with Rental picked, then S11 for that car. A company with cars already gets **Offer a car for rent** (S11).

### S2 Bookings
- **List:** renter, car and plate, dates, status, what is owed. Search by name, phone, plate or booking number.
- **Filters:** Booked, Out, Overdue, Returned, Closed, Cancelled, Not picked up, Money owed, Money to settle.
- 25 at a time, newest first. Phone: cards.
- **Buttons:** New booking, Filter, Download list (`rentals.money`).

### S3 New booking (full screen, 4 steps)
1. **Dates:** pickup date and time, return date and time. Shows the number of days charged.
2. **Car:** free cars only, with the total price for these dates and the deposit. "Not free" is a closed list with the reason for each car.
3. **Renter:** search, or **New renter** (S9). Add another driver. Stops shown here (section 7.4).
4. **Check:** price worked out line by line, discount (amount and reason, `rentals.money`), fee if cancelled and fee if not picked up (filled from settings, can be changed), pickup place, note. A pickup time in the past asks for a reason. **Save booking**.

### S4 Rental page
- **Header:** booking number, status, car, renter, dates, owed or paid up, deposit held.
- **One main button by status:** Booked: **Hand over**. Out or Overdue: **Take back**. Returned: **Close rental**. The rest behind **More**: Change dates, Change car, Take payment, Give money back, Add charge, Add ticket, Call renter, Where is it now, Agreement, Cancel, Not picked up. Cancelled or Not picked up with money held: **Settle** (S14).
- **Where is it now:** "No tracker on this car" or "Last seen <time>" when that is the case. A tracker is never required.
- **Sections:** Price and money; Pickup and return; Agreement; Drivers; Tolls and tickets (cost and what the renter was charged); History (who did what and when).

### S5 Hand over (full screen, saved step by step, can be reopened)
1. **Papers:** the stops in section 7.4, each with a tick or what is wrong.
2. **Photos:** front, back, left, right, inside, dashboard. All six needed.
3. **Km and fuel:** km typed, with the dashboard photo beside it; fuel in eighths.
4. **Marks already there:** tap the car outline, add photo and note. Marks from the last return are already filled in.
5. **Money:** amount owed now, amount taken, how (cash, card machine, bank transfer), deposit taken.
6. **Agreement:** full text, then the renter and each extra driver sign with a finger. **Clear** and **Sign**.
7. **Hand over car.** Done screen: Share agreement, Open rental.

**No signal:** photos, numbers and signatures stay on the phone, marked "Not sent yet", and are sent when signal returns, each step once. The last step needs signal, because the server checks the stops in 7.4. The screen says so.

### S6 Take back (full screen, saved step by step)
1. Return date and time (now, can be set earlier with a reason).
2. The same six photos.
3. Km and fuel.
4. **Compare:** pickup beside return for each side. **Add new damage**: photo, place, note, cost now or "Cost to come".
5. **Charges:** late, extra km, fuel, damage, tolls and tickets, each with its sum shown. Staff with `rentals.money` can lower or remove one with a reason.
6. **Where the car goes next:** Ready to rent, Needs cleaning, or To the shop (starts a shop job).
7. **Take back car.**

### S7 Close rental
- Shows total charged, paid, owed, deposit held, and "Tolls can still arrive until <date>".
- **Buttons:** Take payment, Use deposit, Return deposit (how it was returned), Write off (`rentals.override`, reason), **Close rental** (only when nothing is owed and no deposit is held).
- Prints a final bill (PDF).

### S8 Take payment (sheet)
Amount, what for (rental or deposit), how, date, reference, receipt photo (optional). Card machine also takes the last 4 digits and approval code. Saved once even if tapped twice. More than is owed asks "Keep the extra for later days?". Every payment gives a numbered receipt to share. **Undo** asks for a reason and writes an opposite record.

### S9 Renter form
- **Licence from:** Jamaica or another country. Jamaica: photo front and back, read for staff to check and fix. Another country: photo, country, who issued it, and passport number and photo, all typed by staff; the Jamaican reader isn't used.
- Name, date of birth, licence number, class, expiry, first issue date, phone (needed), email, address, emergency contact.
- The number is cleaned (no spaces or dashes, capitals) before it is compared. Already on file: opens that renter, never makes a second. Same name and birth date but another number: "Is this the same person?"; if that person is marked do not rent, booking stops until someone with `rentals.override` says they are different people.

### S10a Renters list
Search by name, phone or last 3 of the licence. Filters: Do not rent, Owes money. Shows last rental and what is owed. **New renter.** Empty: "No renters yet". Opens S10.

### S10 Renter page
Contact, licence (last 3 characters; **Show licence** needs `rentals.licence` and is logged), rentals, money owed, notes. **Do not rent** (reason needed) and **Allow again** (`rentals.override`). **Remove personal details** (section 8.5).

### S11 Prices
- One row per car: day, week and 30-day price, deposit, km per day (or unlimited), price per extra km, tank size, "Insurance covers renting this car out" (yes, with a photo of the paper). **Offer for rent** switch. If the car has no price in Set up, a line says "Add what this car cost so your Balance Sheet is right" and opens it; it doesn't stop you.
- **Copy to other cars.** A price example under the form for 3, 10 and 28 days.
- Changing a price never changes a saved booking.

### S12 Rental settings (in Settings)
Free time before late starts (60 minutes); hours kept free between rentals (2); hours before a missed pickup lets the car go (24); youngest renter (21); days to keep the deposit for late tolls (7); fuel price per litre; agreement wording with a preview; company name and phone on the agreement. Usual fee for cancelling and for not picking up (J$0). **Registered for GCT?** The numbers in brackets are the starting values.

### S14 Settle (Cancelled or Not picked up)
Shows what was paid, the deposit held and the agreed fee. Staff keep up to the fee and give back the rest (how, reference, reason). **Settle** closes the rental.

### S15 To check (a list on Bookings, with a count)
- **Tolls:** date-only tolls and any that couldn't be attached. Actions: Pick renter, Not a renter, Move to another car.
- **Costs to come:** damage with no final cost. Action: Enter cost.
- **Clashes:** bookings hit by an overdue car or a shop job. Action: Change car.

### S16 Small forms (sheets)
- **Ticket:** number, offence date and time, amount, photo.
- **Change car:** free cars, km and fuel in, km and fuel out, photos of both, reason.
- **Off the road:** car, from, until, reason. On the calendar and the car page.
- **Give money back:** amount, how, reference, reason.

### S13 Changes on screens that exist
- **Car page:** a Rental card (offered or not, who has it, next booking) and rental history.
- **Settings, Services card:** **Add Rental** for the owner. Today it only shows what is on.
- **Sign-up:** Rental can be picked.
- **Bank & Cards:** a line can be matched to rental money.
- **Statements:** the new lines in section 7.7.
- **Tolls:** "Rental" tag with the booking number on a charge that belongs to one.
- **Dashboard:** for a rental-only company, Going out, Due back, Overdue and Owed, in place of the rideshare cards.

### State
| Data | Refreshed after |
|---|---|
| Calendar, free cars | booking, dates, car, hand over, take back, cancel, shop job, off the road |
| Rental page, Bookings, To check | any change to that rental |
| Money on the rental, Overview, Statements | any payment, charge, deposit, settle or undo |
| Prices, settings | their own save; saved bookings don't change |

- Money is never shown as saved before the server says so.
- Tab, dates, filters and search are in the web address, so Back and a shared link work.
- New booking, New renter, Prices and settings keep what was typed on the device until saved or thrown away. Licence photos are never kept on the device after they are sent. Signing out clears all of it.

### Redundancy
| Item | What happens |
|---|---|
| `DamageHistoryTimeline.tsx` (nothing uses it) | Removed; the rental and car history replaces it |
| "Calendar" and "Availability" as two pages | One page |
| Hand over and take back forms | One shared set of steps, not two copies |
| Status changed by hand | Removed: Overdue is worked out from the time |

## 7. Rules
All money is whole cents in the database. Sums are done in one place, in the database.

### 7.1 Status
| From | Action | To | Who |
|---|---|---|---|
| none | Save booking | Booked | manage |
| Booked | Hand over | Out | manage |
| Booked | Cancel | Cancelled | manage |
| Booked | Missed pickup (by a person, or by the job after the set hours) | Not picked up | manage, system |
| Out | Take back | Returned | manage |
| Out | Change car | Out | manage |
| Returned | Close | Closed | money |
| Cancelled, Not picked up | Settle | Closed | money |
| Closed | A late charge is added | Returned | money |

- Nothing else is allowed. The database refuses it.
- **Overdue** is not stored: the car is Out and now is after the return time plus the free time.
- **Change car** while Out is one step: the first car is taken in, the second goes out, both holds change, or nothing does.
- A hand-over done by mistake can be undone within 1 hour if no money is recorded (`rentals.override`). The rental goes back to Booked. The hand-over, its photos and the signed agreement are kept and marked Undone, never deleted.
- Write off is only possible in Returned or Closed, when every day of the price has been counted as income, so it can never write off days not used.

### 7.2 Days and price
- **Days** = (return − pickup − free time) ÷ 24 hours, rounded up, at least 1.
- **Price** = the lowest total from any mix of 30-day, week and day prices that covers those days. A mix may cover more days than needed. A missing week or 30-day price is left out of the mix.
- A tie goes to the mix with the most 30-day blocks, then weeks.
- The rates, mix and total are saved on the booking and never re-read from Prices.

Worked example, day J$6,000, week J$35,000, 30 days J$130,000:

| Days | Mix | Price |
|---|---|---|
| 3 | 3 days | J$18,000 |
| 6 | 1 week | J$35,000 |
| 10 | 1 week + 3 days | J$53,000 |
| 13 | 2 weeks | J$70,000 |
| 28 | one 30-day block | J$130,000 |
| 37 | one 30-day block + 1 week | J$165,000 |

- **Extend:** work out the price again for all the days at the saved rates; charge new total − old total.
- **Back early:** the agreed price stays. Staff may give a discount with a reason.
- **Change car:** before pickup, the new car's rates and price apply. After pickup, the price stays, and km and fuel are counted for each car apart.

### 7.3 Extra charges
| Charge | Sum |
|---|---|
| Late | days late × saved day price. Days late = (actual return − agreed return − free time) ÷ 24 hours, rounded up, never below 0 |
| Extra km | (km in − km out − km per day × (days + days late)), never below 0, × saved price per km |
| Fuel | eighths missing ÷ 8 × tank litres × price per litre, rounded to the nearest cent. No money back for extra fuel |
| Damage | typed, photo needed. "Cost to come" keeps the rental from closing |
| Toll | the exact toll |
| Ticket | typed, with photo and the date and time of the offence |
| Cancelled or missed pickup | up to the fee saved on the booking and shown in the agreement |

Km in below km out is refused. More than 1,500 km a day asks "Is this right?".

### 7.4 Stops before a car goes out
| Check | Booking | Hand over | Can be passed with a reason |
|---|---|---|---|
| Renter marked do not rent (any driver on the rental) | stop | stop | no, lift the mark first |
| Licence expired before the return date | stop | stop | no |
| Younger than the set age | stop | stop | yes |
| Renter still owes money | warn | warn | not needed |
| Car marked do not drive | warn | stop | no |
| Fitness, registration or insurance ends before the return date, or date missing | warn | stop | no |
| "Insurance covers renting out" not ticked | warn | stop | no |
| Car has a driver assigned | warn | stop | no, unassign first |
| Car in the shop | stop for those dates | stop | no |
| Car still out with someone else, on time | warn | stop | no |
| Car overdue | stop | stop | no |
| Agreement not signed by every driver | none | stop | no |
| Deposit less than the set amount | none | stop | yes |

While a car is out, a driver can't be assigned to it and it can't be deleted.

### 7.5 Never booked twice
- Every booking, shop visit and off-road spell is one **hold** on the car: from start to end plus the hours kept free.
- The database refuses two live holds on one car that overlap. This is not a check in the app.
- Changing dates changes the same hold, so it is refused the same way.
- One car can have only one rental Out at a time (its own database rule).
- **Overdue car:** every new booking on it is refused, whatever the dates, until it is back or extended. Bookings already made stay and show "Car not back yet" with **Change car**. (Making the old hold open-ended isn't possible: it would clash with those bookings.)
- **Shop job or off-road spell:** always makes a hold. If it runs into a booking, the hold is saved marked as a clash, the booking keeps its own hold and shows "Car in the shop" with **Change car**. A clash hold sits outside the database's overlap rule, so the booking function also checks for one, with the car's row locked, before it saves.
- Every action that books, moves, hands over or assigns a driver locks the car's row first.

### 7.6 Tolls and tickets
- A toll belongs to a rental when the same car was handed over at or before `occurred_at` and returned after it, using the real pickup and return times.
- **Exact or minute time:** attached by itself. **Date only:** attached by itself when one renter had the car that whole Jamaica day; otherwise staff pick.
- An attached toll is settled on the toll side with a decision that exists today, "the fleet pays" (`toll.allocations`, bearer `fleet`, reason `renter_charge`, through the normal toll command), in the same step as the renter's charge. So it leaves the driver toll queue, is never matched to a trip and never lands on a driver's week.
- **The check comes before a driver is put on the toll.** When tolls are imported, a car that was out on a rental at `occurred_at` gets no driver. Today the import can use the car's current driver, so a late statement could land on whoever has the car now.
- Toll matching skips a charge with a rental at that time, so it can never open a claim or settle it with a driver.
- **Already on a driver** (a rental entered late, or a wrong time): the renter is charged at once. If the week is open, the old decision is undone and made again. If the week is closed, the closed week isn't touched: a new toll command gives the driver the amount back in the current open week and makes it the fleet's cost there, linked to the first toll.
- Attaching adds the charge to the rental. Tolls run through the check as soon as they are imported; the nightly job only catches what was missed. Rejecting or removing the toll writes the opposite charge.
- The company still pays the toll as a cost; the renter's charge is income. Both carry the **same date**, the one the toll side gives the cost (`toll_system.charge_post_at`), so profit moves by J$0 in every month.

### 7.7 Money
Money records are only ever added. An undo is an opposite record of the **same type**: the two accounts swapped, `direction` flipped, and `undoes` pointing at the first. `ledger.reverse_entry` is **not** used (finding F2).

| What happened | Entry type | Counts as |
|---|---|---|
| A day of rental used | `rental_income`, category Hire | income |
| Late, km, fuel, damage, toll, ticket, fee | `rental_income`, own category | income |
| Discount | `rental_income`, outflow | less income |
| Payment in / money back | `rental_payment` / `rental_refund` | not income |
| Deposit taken / used / returned | `rental_deposit_in` / `_used` / `_out` | not income: owed to the renter |
| Debt written off | `operating_expense`, category "Renter debt written off" | cost |

| Entry | Takes from (debit) | Gives to (credit) |
|---|---|---|
| Income | `rental_owed` | `rental_income` |
| Discount | `rental_income` | `rental_owed` |
| Payment in | `rental_clearing` | `rental_owed` |
| Money back | `rental_owed` | `rental_clearing` |
| Deposit taken | `rental_clearing` | `rental_deposits` |
| Deposit used | `rental_deposits` | `rental_owed` |
| Deposit returned | `rental_deposits` | `rental_clearing` |
| Written off | `rental_writeoff` | `rental_owed` |

Every row: product `roam_fleet`, `reference_type` `rental`, `reference_id` the rental, `serviceLine` `rental`, an idempotency key, written in the same database step as the change that caused it.

- **Income is counted day by day,** so a rental across two months lands in both. After k of D days, earned so far = price × k ÷ D, rounded to the cent; each day's row is the difference from the day before, so the days always add up to the price.
- Each day of the rental has its own number and its own key, `rental:<id>:day:<n>`. The row is dated that Jamaica day and written after the day ends. The nightly job fills **every** missing day, not only yesterday, and only for rentals that are Out. Take back writes each day left under its own number, dated the return day. Same key, so no day can be written twice.
- After an extension, what is left of the new price is spread over the days left.
- Extra charges are dated the day they are added, so they don't change a finished month. The one exception is tolls (7.6). A ticket's own date is kept on the record.
- **Owed** = everything charged − payments + refunds − deposit used − written off. The rental page counts the full agreed price; the Balance Sheet counts only days used.
- **Deposit held** = taken − used − returned. It can never go below 0.
- Rent and deposit are two separate pots. Money back on rent can't be more than the renter has overpaid; a returned deposit can't be more than is held. Both are checked with the rental locked, so the same money can't leave twice.
- A payment above what is owed is saved once staff say yes; the extra shows as Paid ahead.
- **Cancel** writes nothing as income except the fee, since no day was used.

**Statements**
These lines don't exist anywhere yet and each needs its own path:
- Profit & Loss: a **Rental income** line in Revenue; also in the Overview's money in. `business_finance_totals` returns it, added up with its sign; `businessFinanceSummary.ts`, `profitLoss.ts` and `businessFinancePnL.ts` show it. The Rental view is accepted by the summary route, which today turns any other word into "all".
- Balance Sheet: **Rental money not banked yet** and **Owed by renters** (we have or will get); **Renters' deposits** and **Paid ahead by renters** (we owe). Worked out in `svc_fs_balance_extras`, passed through `BalanceSheetInput`. Only money from the day the books start counts.
- Cash Flow: **Rental money**, from matched bank lines, deposits included, with a note saying so. Its own label in `cashFlow.ts`; without one it falls into "Other money in".

**Bank matching**
- One bank line can cover several rental payments (cash banked together). Staff tick the payments, which makes one **banking** record; the bank line links to that record, so today's rule of one link per line still holds. The total must equal the line, compared in cents. Money going out matches refunds and returned deposits the same way.
- A payment can be on only one bank line. A matched line is never also counted as other income. Unmatching frees the payments.

## 8. Data
### 8.1 Tables (schema `fleet`)
```mermaid
erDiagram
  vehicles ||--o| rental_car_terms : "offered as"
  vehicles ||--o{ rental_holds : "held by"
  renters ||--o{ rentals : "rents"
  rentals ||--o{ rental_drivers : "driven by"
  renters ||--o{ rental_drivers : "is"
  rentals ||--o{ rental_holds : "makes"
  rentals ||--o{ rental_handovers : "out and in"
  rental_handovers ||--o{ rental_photos : "shows"
  rentals ||--o{ rental_charges : "is charged"
  rentals ||--o{ rental_payments : "is paid"
  rental_bankings ||--|{ rental_banking_payments : "groups"
  rental_payments ||--o| rental_banking_payments : "banked in"
  rentals ||--o{ rental_events : "history"
```

| Table | Main fields | Rules |
|---|---|---|
| `rental_settings` | organization_id (key), the values in S12, agreement_text, agreement_version | |
| `rental_car_terms` | vehicle_id (key), organization_id, offered, day/week/month_minor, deposit_minor, km_per_day (empty = unlimited), extra_km_minor, tank_litres, insurance_covers_hire, insurance_file | prices above 0 |
| `renters` | id, organization_id, name, phone, email, address, birth_date, licence_no (coded), licence_mark, licence_last3, licence_country, issued_by, passport (coded), class, expiry, purge_on, first_issued, licence files, emergency contact, blocked_at/by/reason, details_removed_at | one `licence_mark` per company |
| `rentals` | id, organization_id, number, renter_id, vehicle_id, status, start_at, due_at, out_at, back_at, closed_at, saved rates and mix, days, hire_minor, deposit_due_minor, cancel_fee_minor, no_show_fee_minor, past_reason, km and fuel terms, version, command_id | due after start; number unique per company |
| `rental_drivers` | rental_id, renter_id, main | one main driver |
| `rental_holds` | id, organization_id, vehicle_id, kind (rental, shop, off_road), rental_id, work_order_id, during, clash, reason, released_at | no overlap per car while live and not a clash |
| `rental_handovers` | id, rental_id, vehicle_id, kind (out, in), step, km, fuel_eighths, marks, done_at/by, undone_at, agreement snapshot, file, fingerprint | one finished, not undone, out and one in per car on a rental |
| `rental_photos` | id, handover_id or charge_id, side, file | |
| `rental_charges` | id, rental_id, kind, amount_minor, sum shown, source_key, toll_charge_id, undoes, reason, by, at | add only; `source_key` unique per company |
| `rental_payments` | id, rental_id, receipt number, purpose (rental, deposit), direction, method, amount_minor, paid_on, reference, card_last4, approval_code, file, undoes, by, at | add only |
| `rental_bankings` | id, statement_line_id, by, at, undone_at | one live per bank line |
| `rental_banking_payments` | banking_id, payment_id, undone_at | one live per payment |
| `rental_events` | id, rental_id, what, by, at, before, after | add only; no licence data |

### 8.2 Keys and types
- New tables use `organization_id uuid`. `fleet.vehicles.organization_id` is text and `id` is text, so every write checks `vehicles.organization_id = org::text` in the database function.
- `vehicle_id` points at `fleet.vehicles(id)` with delete refused.
- Every link between tables carries the company: `(organization_id, id)` on both sides, for renters, rentals, hand-overs, tolls (`toll.charges` already has that key), bank lines and shop jobs (both need it added). So a record of another company can't be linked, even by a mistake in the code. Every lookup, the licence one included, is by company.
- One live rental charge per toll.
- Every query is by company; indexes on (organization_id, status, due_at), (organization_id, start_at) and (rental_id).

### 8.3 Who can read
Row security on, **no** rights for `anon` or `authenticated`. Everything goes through the server. (`fleet.can_read_org` lets only the owner and platform staff read, so it can't serve managers.)

### 8.4 Changes to what exists
- `organizations_business_type_check`: add `rental`.
- `fleet.statement_lines.link_type`: add `rental_money`; `link_id` is the banking record. `bank_cards_routes.ts` gets its own match and unmatch steps for it.
- Toll tables: no change; one new toll command for a closed week (7.6). (`toll.settlement_allocations` only mirrors the old system and isn't used here.)
- Accounts, each `org:<id>:` and made by a rental function with the right kind, the way `toll_system.ensure_accounts` does: `rental_owed` (asset), `rental_clearing` (asset), `rental_deposits` (liability), `rental_income` (revenue), `rental_writeoff` (expense). Never the shared `platform:` ones. `_infer_account_meta` isn't changed.
- Odometer: hand over and take back each add the km through `odometer_ledger.ts`, source `rental`, so service reminders see rental driving.

### 8.5 Personal data
- Licence number: stored coded, matched by a keyed fingerprint, shown as the last 3. In Jamaica the reader treats it as possibly the person's TRN, so it is handled like one. It never goes in logs, links, history or the bookings list.
- Files: two new private upload purposes, `rental-licences` and `rental-files`, scope company, checked for harmful files. Links are short-lived. They never use the 14-day photo clean-up.
- **Keep for:** licence photos, number, fingerprint and passport until 12 months after the renter's last rental closed, or 12 months after they were added if they never rented (`purge_on`). A do-not-rent renter keeps only name, fingerprint and reason, for 7 years. Agreements and handover photos 7 years, then deleted. Money records stay without a name after 7 years.
- The agreement, bill and receipts never show the full licence number, only the last 3.
- **Remove personal details:** refused while a rental is open or money is owed. Clears contact and licence details and the licence photos. The signed agreement, handover photos and money records stay until their 7 years end, under "Removed renter"; only `rentals.licence` can open that agreement.
- A new reading route for renters (`rentals.manage`, own company, a limit per company, nothing from the photo in logs). The existing `/parse-document` only asks for a sign-in, so it isn't used. The photo goes to an outside reading service (OpenAI today); the agreement and the form say so.
- The tracker is used only for the car's own location, and the agreement says the car has one.

## 9. Server
### 9.1 Where
New file `_fleet-server/rental_routes.ts`, registered in `fleet-ops`. No new function folder, so the fixed deploy list doesn't change.

### 9.2 Calls (all need sign-in, company taken from the login, never from the request)
| Call | Permission |
|---|---|
| GET calendar (from, to, 62 days at most), GET bookings (page), GET rental | view |
| GET free cars and price for dates | view |
| POST booking, change dates, change car, cancel, missed pickup, off the road | manage |
| GET to check; POST pick renter, not a renter, move toll | view; money |
| POST hand over step / finish, take back step / finish | manage; the money parts also need money |
| POST charge, undo charge, payment, undo payment, deposit use / return, money back, settle, enter cost, close, late charge, match and unmatch bank line | money |
| POST write off, undo hand over, lift do-not-rent | override |
| GET / POST renters; GET licence photo | manage; licence |
| GET / PUT prices, settings | view / settings |
| POST upload link | manage |
| GET agreement and final bill (PDF) | view |

### 9.3 How writes work
- One database function per action, run by the server only. It locks the rental, checks status, version and permission-independent rules, writes the change, hold, charge and ledger row together, or nothing.
- Every write carries a `command_id`. The same one again returns the first answer and changes nothing.
- An old `version` is refused with "Someone else changed this. Here is the latest."
- An overlap is answered with "This car was just taken for those dates" and free cars.

### 9.4 Nightly job (00:25 Jamaica time)
Writes missing rental days, frees missed pickups, attaches tolls that were missed, removes licence details and 7-year files past their time. Safe to run twice. Each company runs apart, so one failure doesn't stop the rest. Failures raise a Sentry alert.

### 9.5 Shop jobs
Sending a job, finishing it or cancelling it updates the car's hold (statuses in `service_work_orders`).

### 9.6 Places that turn unknown work into rideshare
Each must know `rental`: `BusinessConfigContext.tsx`, `vehicleServiceLines.ts`, `packages/business-config/src/businessTypes.ts`, `fleet_domains.ts`, `ensure_customer_org.ts`, `enterprise_modules.ts`, `fleet_module_checkout.ts`, `drivers_roster.ts`, `service_line_attribution.ts`, `recon_routes.ts`, `recon_sources_mirror.ts`, `recon_worker.ts`, `driver_financial_periods.ts`, `fleet_owner_provision.ts`, `product_line.ts`, `rush_rollout_admin.ts`, the monolith's owner provisioning, `ledger.business_finance_totals`, `recon.org_main_line`, `businessFinancePnL.ts`, `businessFinanceSummary.ts`, `business_finance_week_read.ts`.

- A cost on a car belongs to rental when the car was out on a rental that day, or when the car does rental only.
- A rental-only company has no driver weeks: week reconciliation, driver pay and week close skip it and hide their menus.

**Also must know `rental`** (from the second opinion): `rush_rollout_admin.ts` `parseServiceLinesInput` (drops it) and `primaryBusinessTypeFromServiceLines` (says rideshare), `fleet_tag_routes.ts`, `business_finance_week_read.ts` (route), `App.tsx` (sends it to the enterprise app), `FleetOwnerSignupComplete.tsx` (always writes rideshare), `FeatureFlagContext.tsx`, both `ServiceLineScopeContext.tsx`, `sidebarGating.ts` and `fleetNavModel.ts` (Fleet Ops is hidden without rideshare or delivery), `ServiceLinesSettingsCard.tsx`, `FleetSetupChecklistCard.tsx`, `AddVehicleFlow.tsx`, `vocabulary.ts`, `data-export.ts`, `api.ts`, `packages/types/src/vehicle.ts`.

**Must skip rental on purpose** (driver-week code; they never get a rental row): `week_close.ts`, `week_close_lock.ts`, `week_close_recon.ts`, `weekCloseApi.ts`, `recon_close_workflow.ts`, `recon_indrive_logged_days.ts`, `reconSources.ts`, `late_rows_forward.ts`, `earnings_week_seal.ts`, `fuel_period_routes.ts`, `fuel_week_prepare.ts`, the `recon.*`, fuel and toll period tables, `fleet.trips`, `fleet.join_requests`, and the driver and courier invites (`workforce_*`).

- Sign-up for a company that only does rental never makes the owner a driver. Today that is on unless switched off (`alsoDrive`).
- `fleet.vehicles.service_lines` defaults to rideshare, so adding a car always sends its kind.
- A test searches the code for the pair "rideshare, rush_delivery" and fails on any file in neither list.

## 10. Journeys
1. **First day:** Settings, Add Rental → Prices: offer a car → Rental settings: agreement wording → Calendar shows the car.
2. **Normal rental:** New booking → Hand over → Take back → Close.
3. **Walk-in:** New booking with pickup now → straight to Hand over.
4. **Goes wrong:** not back → Overdue → Call renter, Where is it now → extended, or taken back late.
5. **Late toll:** closed → toll arrives → rental returns to Returned with money owed → paid → closed.
6. **Coming back:** staff leave halfway through a hand-over → the booking says "Hand over started" → opens at the same step.

## 11. Edge cases
| Case | What happens |
|---|---|
| Two people book the same car at once | One wins; the other sees free cars |
| Save tapped twice, or the answer is lost | One record |
| Signal drops while uploading | Finished steps are kept; Try again sends only what is missing |
| Pickup typed in the past | Up to 7 days with a reason; older is refused |
| Extension clashes with the next booking | Refused, showing the next booking and **Change that booking's car** |
| Licence runs out during an extension | Extension refused |
| Cancelled after money was paid | The car is free at once; the rental stays in "Money to settle" until staff return the money or keep the agreed fee (S14) |
| Damage costs more than the deposit | Deposit used, the rest is owed |
| Car never comes back | Stays Overdue; staff can mark the car off the road; the renter still owes |
| Car breaks down while out | Change car: the first is taken back, the second handed over, same rental |
| Tolls switched to another car's tag | Follows the toll record's car; staff can move it |
| Renter's phone matches another renter | Warned, not stopped: families share phones |
| Rental crosses midnight, a month or a year | Days dated in Jamaica time |
| Company turns Rental off with cars out | Refused until every rental is closed |
| Company does rideshare and rental | Both menus; each car can do either, never at once |
| Car sold or removed | Refused while it has open rentals; history stays |

## 12. Done tests
1. Fifty overlapping bookings sent at once for one car: exactly one is saved.
2. The six rows in 7.2 give exactly those prices; also 1, 7, 29, 30, 31 and 60 days.
3. Price never goes down when a day is added.
4. A rental of J$100.00 over 3 days posts 33.33, 33.34, 33.33.
5. A rental from 28 Jan to 4 Feb puts the right days in each month, and both months add up to the price.
6. The nightly job run twice, or after 3 missed nights, gives the same rows.
7. A discount, then its undo, brings income back to where it began.
8. A deposit never shows in income. Once returned, deposits held is 0.
9. Owed on the rental page = charges − payments + refunds − deposit used − written off, for 200 made-up rentals.
10. With one rental in each status and known amounts, each rental line on the Profit & Loss, Balance Sheet and Cash Flow equals the sum worked out by hand, and the sheet balances.
11. The same payment sent twice makes one row; two at once can't return more deposit than is held.
12. One bank line matched to three payments; unmatched; matched again. Never counted as other income too.
13. A toll at 10:00 during a rental goes to the renter; one 1 minute before pickup doesn't. No driver week changes.
14. A date-only toll on a changeover day waits for a person.
15. A toll already on a driver in a closed week: the week's figures don't change, the driver gets it back in the open week, and the renter is charged once.
16. Company A can't read, change or guess B's rental, renter, photo or PDF, through every call in 9.2.
17. Each role is refused every call it doesn't have in section 3.
18. The database refuses `anon` and `authenticated` on every rental table.
19. The licence number is in no log, history row, link or list answer.
20. Every "stop" in 7.4 is refused by the server, even with the button forced. Every "warn" saves and shows its warning. Only the two rows marked yes can be passed, and only with `rentals.override` and a reason.
21. A renter with an expired licence, or one that runs out before return, can't be booked.
22. A car can't be out with a renter and assigned to a driver.
23. A signed agreement can't be changed; a new wording doesn't alter old ones.
24. A handover photo is still there after the 14-day clean-up runs.
25. A rideshare-only company sees no change: same menus and the same profit to the cent.
26. A rental-only company sees Rentals in Fleet Ops, never sees driver pay, week close or trip screens, and has no driver, driver role or driver week, through every sign-up door.
27. Saving the company fails at sign-up: the person is told, tries again, and ends with a rental company. Nothing is stored as rideshare.
28. All six journeys pass on phone (393 × 852), tablet (820 × 1180) and desktop (1440 × 900) on the test copy.
29. A J$500 toll charged to a renter: cost J$500, income J$500, profit J$0, in both the All and Rental views; the Rideshare view doesn't move.
30. Fuel bought for a rental car shows once in fuel cost, in weeks with and without driver weeks.
31. A cancelled or missed booking with money paid frees the car at once, shows under "Money to settle", and closes only when rent and deposit held are both 0.
32. A toll statement imported after the car was given to a driver: tolls from the rental days go to the renter.
33. An overdue car can't be booked for any date. A booking already made stays.
34. A shop job over a booking: both are kept, both show the clash, and no third booking gets in, also with 50 sent at once.
35. Take back on day 3 of 5, with the nightly job running at the same moment: 5 day rows, adding up to the price.
36. Extension, early return, change of car, late return and a missed pickup each give the hand-worked income, owed and deposit figures.
37. Rent and deposit can't be paid out twice, also with two people at once.
38. Another company's toll, bank line, renter, hand-over or shop job can't be linked, by the server or straight in the database.
39. A blocked renter is caught with spaces, small letters or a new number with the same name and birth date.
40. The purge removes number, fingerprint, passport and photos on time, for renters who never rented too.
41. The agreement, bill and receipt hold no full licence number.
42. An undone hand-over keeps its photos and signed agreement.
43. The Rental desk role can book, hand over and take money, and is refused prices, write-off, lifting a mark and the licence photo.
44. No signal halfway through a hand-over, app closed and reopened: nothing is lost and nothing is sent twice.
45. Km from a rental move the car's next service.
46. A company that says it is registered for GCT can't turn Rental on, and is told why.

## 13. Build order
Each slice works and is tested by itself.

1. **Foundation:** rental known or skipped everywhere in 9.6, sign-up fix (F1), menus for a rental-only company, permissions and the Rental desk role, tables, every kind of hold, the driver and rental block on each other.
2. **Prices, renters, booking, calendar** (S1 to S4, S9 to S12, S16).
3. **Money:** charges, payments, deposits, settle, daily income with the nightly job, statements, bank matching (S7, S8, S14).
4. **Hand over and take back** (S5, S6), change car, agreement and PDF, odometer.
5. **Tolls and tickets:** the check at import, the closed-week command, To check (S15).
6. **Opening:** rental dashboard, purge job, all journeys, then Rental can be picked at sign-up and in Settings.

Nobody can pick Rental before slice 6 is finished, so no slice is used by a company until all are. The test copy needs a rental-only company, a mixed company and a staff login for each role.

## 14. Findings
One fix each.

- **F1. A failed company save at sign-up is only logged** (`fleet_owner_provision.ts`, the `catch` after `ensureCustomerOrganization`; also finding 10 of `fleet-signup-kind.md`). A rental company could be left as rideshare. The update's own error isn't read either. Trying again doesn't help today: the login is marked as set up **before** the company is saved, so the next try returns "already done". **Fix:** save the company first and check both results, mark the login last, and let a retry repair a company that is missing or has the wrong kind.
- **F2. An undone entry isn't taken off profit.** `ledger.reverse_entry` names the opposite row `<type>_reversal` and doesn't mark it as a reversal, and `business_finance_totals` counts `other_income` rows only by exact name, without a sign. **Fix:** rental income is added up with its sign from `direction`, and undo uses the same type.
- **F3. A `rental` line counts as rideshare in the totals.** `business_finance_totals` sends anything but the two known words to rideshare. **Fix:** add rental to that list.
- **F4. A new company account is always made as an asset** (`_infer_account_meta`), and the Balance Sheet doesn't read accounts at all. **Fix:** rental makes its own accounts (8.4), and the Balance Sheet gets its rental lines from `svc_fs_balance_extras` (7.7).
- **F5. Only the owner can read new Fleet tables directly** (`fleet.can_read_org`). **Fix:** server-only tables, 8.3.
- **F6. Existing hand-over needs a driver.** **Fix:** a separate rental hand-over; the driver one isn't touched.
- **F7. Neither photo rule that exists fits.** Scan photos go after 14 days when that clean-up is on; driver licence photos are kept for good. **Fix:** own upload purposes with their own end dates, 8.5.
- **F8. Toll cost always lands on rideshare.** `loadTollFleetCost` gives nothing for any view but all or rideshare, and `ledger.toll_fleet_cost_by_day` doesn't know the kind of work. The Rental view would show the renter's toll as pure profit. **Fix:** that total also returns the cost of charges with reason `renter_charge` apart, so each view gets its own.
- **F9. Fuel cost can leave out a rental car.** `buildBusinessFinanceSummary` takes fuel from the driver weeks when they have a figure. Fuel bought for a car with no driver isn't in any driver week. **Fix:** a fill on a car that is out on a rental, or does rental only, gets a `rental` mark on its ledger row. Marked rows are added up apart and added to the fuel line; driver weeks leave them out.

### Guesses this plan makes
- The new toll command for a closed week (7.6) can give a driver money back without changing that week. New work, not tried.
- An outside service reading a renter's licence is acceptable once the renter is told.
- One agreement wording per company is enough for local and visiting renters.
- Companies already keep each car's papers and dates in Fleet. A missing date shows "Not set up" and stops the hand-over, never a guess.
- Card machine payments are matched to the bank by amount and date; the approval code only helps.
- It is for renting to the public, not to rideshare drivers.
- The starting values in S12, and the 7-year and 12-month keeping times, are ordinary choices, not legal facts.
- Charging the agreed price after an early return is the company's normal rule.
- One currency, and prices are the full amount the renter pays, with no GCT in them.
- A "fleet pays" toll decision works on a charge with no driver, and its week can still close. The function only refuses a missing driver when the driver pays, but no charge without a driver exists yet, so it hasn't been tried.
- A signature picture can be placed in the PDF. `reports_render.ts` has no picture support today, so this is new work.

### Needed from outside before the first real renter
- A lawyer's wording for the agreement, including tolls, tickets, tracker and personal details.
- The insurer's written word that each car is covered when rented out.
- An accountant's word on GCT and any licence a rental business needs.

GCT stays in Next; a company that says it is registered can't turn Rental on until it is built.

### Second opinion
Attacked on 31 Dec 2026: 48 problems. 29 right and fixed as suggested, 17 right but fixed another way, 1 accepted, 1 wrong.

**Fixed as suggested:** P01, P02, P04, P05, P08, P10, P11, P15 to P18, P22, P24, P26, P28, P30, P31, P34, P35, P37 to P40, P42, P44 to P48.

**Fixed another way, and why**
- P03: the list was right to grow, but driver-week code should skip rental, not learn it.
- P06: accounts are made with their kind, as tolls do. Paid ahead is worked out per rental, so it needs no account.
- P07: tolls are told apart by the reason on the decision, fuel by a `rental` mark written on its ledger row.
- P09: covered by the new driver rule at import and tests 13 and 32.
- P13: an open-ended hold would clash with the next customer's booking. New bookings are refused instead.
- P14: letting go of the customer's hold would let someone else take the car. The shop hold is marked as a clash instead.
- P19: two pots with a limit each stop it; tying every refund to one payment adds nothing.
- P20: write-off only happens after every day is income, so the case can't arise. The rule is now written down.
- P21: only tolls take the older date, because their cost already does.
- P23: the closed week stays closed; the driver is paid back in the open one.
- P25: the bank line links to one banking record, so no new kind of link is needed.
- P27: name and birth date alone can match two people, so it asks instead of joining them.
- P29: an undo keeps everything and marks it, instead of being refused.
- P32: Fleet has no GCT owed anywhere yet. Registered companies wait for it rather than get wrong bills.
- P36: everything is kept on the phone, but the last step needs signal because the stops are checked on the server.
- P41: the screen says there is no tracker; a tracker isn't required.
- P43: last 4, approval code and a receipt; no terminal batch.

**Accepted**
- P33: cars without a price are left out of the Balance Sheet, as for every Fleet company today, and the sheet says so. Rental reminds, but doesn't stop.

**Wrong**
- P12: it named the driver and courier invites. Managers, accountants and viewers are invited through `team_staff_routes.ts`, which has no kind of work in it.

## 15. Out of scope
Everything under Next, Later and Never in section 4; delivery; changes to the Driver app; renting to rideshare drivers with pay deductions; claims with insurers; buying or selling cars.

## 16. Build checklist
**Approved drawings:** the owner's exports of 31 Dec 2026, kept in `docs/stitch/fleet-rental-phone` (53) and `docs/stitch/fleet-rental-web` (47). Counted: 53 of 53 and 47 of 47. Every drawing was looked at and its words compared with the prompt. No redraws needed. New files are under `apps/fleet/src/`; their names are proposals.

### Slips, fixed in code
| # | Where | Slip | Fix |
|---|---|---|---|
| 1 | All | Status colours change from screen to screen: Out is blue or violet, In the shop is violet, Good and Signed are blue | One status chip part with the prompt's colours: Out emerald, In the shop amber, Returned sky, Off the road violet, good things emerald |
| 2 | All | The boarding pass has its gradient top on only some screens (W4, W7, W10 to W12) and is a plain card on the rest, including every phone screen | One boarding pass part, drawn like W7, in three sizes: full, side and slim |
| 3 | P38, P40, P44, P49, W33, W35, W38, W43 | Tabs in another order, or named "Customers" and "Rates", or underlined | Always Calendar, Bookings, Renters, Prices, as the pill switch in P1 and W1 |
| 4 | P38, P40, P44, P49 | Wrong bottom button lit, or none; search icon missing | More is lit; search and bell on all four tabs |
| 5 | P1, P38, P40, P44, P49 | A car logo beside the page name | Page name only |
| 6 | P38, W33 | Made-up filters "Active", "Upcoming", "Completed" and wrong counts | The Bookings filters of P2 and W2, To check selected |
| 7 | W19 to W21 | Status "Active" | "Out" |
| 8 | P15 to P26, W10 to W21 | A back arrow on the phone and no X; no Back button; the desktop top bar missing on W11, W14 to W16 and W18 to W21 | X closes and keeps what was done, Back beside the main button, top bar always there |
| 9 | P1, P3, P9, P12, P13, P27, P37, P40 to P42, W1, W22 | Names cut off ("Toyota Roo…", "Portmore T…", "Devon P…", "Use dep…") | Name on its own line; short chips; long steps stack |
| 10 | P7, P28, W28 | Square boxes with dark borders on some forms | The rounded field used in W6 |
| 11 | P30, W25 | Calendar starts on Sunday | Monday, like P4 and W3 |
| 12 | P10, W8 | "Odometer" | "Km" |
| 13 | P28 | "JMD" beside a J$ amount | Remove |
| 14 | W27 | Capitals "COMING IN", and added words "Returning vehicle", "Replacement vehicle", "Complete all 6 photos…" | "Coming in", "Going out"; the photo count says the rest |
| 15 | W40 | A grey sentence under every setting; "Grace period after scheduled pickup" is also wrong | Remove; one (i) where needed. Free time is after the **return** time |
| 16 | P45 | "Verified document" | Remove, nobody verified it |
| 17 | W35 | "+" twice on New renter; person icons | One plus; initials |
| 18 | W1 | Short bars hide the renter's name | Name beside the bar or shown on hover and focus; a tap opens the rental |
| 19 | W14 | Mark 1 sits on the back window | On the back bumper |
| 20 | W39 | Panel starts halfway down | Full height |
| 21 | W29 | Pop-up off centre, page behind it squeezed | Centred, like W28 |
| 22 | P51, W45 | "Open rental" is a gradient button | Fine: the only main button on that tab |
| 23 | Behind the pop-ups | Blurred made-up pages, "$" amounts, a "Melbourne" address, other cars | The real page sits behind |
| 24 | Desktop | Menu without Reports and Business Finance | The real top bar isn't touched |
| 25 | P8, P9, P27, P46 | Longer than the first view | Total and main button stay fixed at the bottom; only the middle scrolls |

### Keep, drop, add
- **Keep:** layouts, the three-column steps, the fuel gauge, the receipt with its torn edge, the car outline with numbered marks, the big choice cards, the 2 × 2 dashboard tiles.
- **Drop:** everything in slips 3, 5, 6, 13, 14, 16 and 23.
- **Add:** booking number on phone list cards; the shared states (loading, empty, couldn't load, no match, no signal); **Not picked up** and **Cancel booking** in More for a booked rental; **Off the road** in the calendar's ⋯; **Rental settings** in the phone's Prices ⋯; the chosen status in the pass band when Overdue; everything under "Not drawn" at the end of each prompt file.

### Drawing by drawing
P = phone, W = desktop. Status goes To build, Built, Checked.

| Screen | Phone | Desktop | Code | Slice | Status |
|---|---|---|---|---|---|
| Calendar | P1 `rentals_calendar` | W1 `roam_fleet_rentals_calendar` | `components/rentals/RentalCalendar.tsx` | 2 | Built, checked |
| Bookings | P2 `rentals_bookings` | W2 `roam_fleet_rentals_bookings` | `components/rentals/RentalBookings.tsx` | 2 | Built, checked |
| Filter bookings — sheet | P3 `rentals_filter_bookings_sheet` | none | `components/rentals/RentalBookings.tsx` | 2 | Built, checked |
| New booking, step 1: dates | P4 `new_booking_step_1_dates` | W3 `roam_fleet_new_booking_step_1_dates` | `components/rentals/NewBooking.tsx` | 2 | Built, checked |
| New booking, step 2: car | P5 `new_booking_step_2_car` | W4 `roam_fleet_new_booking_step_2_car` | `components/rentals/NewBooking.tsx` | 2 | Built, checked |
| New booking, step 3: renter | P6 `new_booking_step_3_renter` | W5 `roam_fleet_new_booking_step_3_renter` | `components/rentals/NewBooking.tsx` | 2 | Built, checked |
| New renter | P7 `new_renter` | W6 `roam_fleet_new_renter` | `components/rentals/RenterForm.tsx` | 2 | Built, checked |
| New booking, step 4: check | P8 `new_booking_step_4_check` | W7 `roam_fleet_new_booking_step_4_check` | `components/rentals/NewBooking.tsx` | 2 | Built, checked |
| Rental page, car is out | P9 `rental_r_1040_car_is_out` | W8 `roam_fleet_rental_page_r_1040_car_is_out` | `components/rentals/RentalPage.tsx` | 2 | Built, checked |
| Rental page, trip tab | P10 `rental_r_1040_trip_tab` | none | `components/rentals/RentalPage.tsx` | 2 | Built, checked |
| Rental page, papers tab | P11 `rental_r_1040_papers_tab` | none | `components/rentals/RentalPage.tsx` | 2 | Built, checked |
| Rental page, tolls tab | P12 `rental_r_1040_tolls_tab` | none | `components/rentals/RentalPage.tsx` | 2 | Built, checked |
| Rental page, history tab | P13 `rental_r_1040_history_tab` | none | `components/rentals/RentalPage.tsx` | 2 | Built, checked |
| More actions | P14 `rental_r_1040_more_actions` | W9 `roam_fleet_rental_page_r_1040_more_actions` | `components/rentals/RentalPage.tsx` | 2 | Built, checked |
| Hand over, step 1: papers | P15 `hand_over_step_1_papers` | W10 `roam_fleet_hand_over_step_1_papers` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Hand over, step 1: papers with a stop | P16 `hand_over_step_1_papers_stop` | W11 `roam_fleet_hand_over_step_1_papers_with_a_stop` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Hand over, step 2: photos | P17 `hand_over_step_2_photos` | W12 `roam_fleet_hand_over_step_2_photos` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Hand over, step 3: km and fuel | P18 `hand_over_step_3_km_and_fuel` | W13 `roam_fleet_hand_over_step_3_km_and_fuel` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Hand over, step 4: marks already there | P19 `hand_over_step_4_marks_already_there` | W14 `roam_fleet_hand_over_step_4_marks` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Hand over, step 5: money | P20 `hand_over_step_5_money` | W15 `roam_fleet_hand_over_step_5_money` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Hand over, step 6: agreement and signatures | P21 `hand_over_step_6_agreement_and_signatures` | W16 `roam_fleet_hand_over_step_6_sign` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Car handed over | P22 `car_handed_over` | W17 `roam_fleet_car_handed_over` | `components/rentals/HandOver.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Take back, step 1: time | P23 `take_back_step_1_time` | W18 `roam_fleet_take_back_step_1_time` | `components/rentals/TakeBack.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Take back, step 4: compare | P24 `take_back_step_4_compare` | W19 `roam_fleet_take_back_step_4_compare` | `components/rentals/TakeBack.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Take back, step 5: charges | P25 `take_back_step_5_charges` | W20 `roam_fleet_take_back_step_5_charges` | `components/rentals/TakeBack.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Take back, step 6: where the car goes next | P26 `take_back_step_6_where_the_car_goes_next` | W21 `roam_fleet_take_back_step_6_where_next` | `components/rentals/TakeBack.tsx, components/rentals/CarCheckSteps.tsx` | 4 | Built, checked |
| Close rental | P27 `close_rental` | W22 `roam_fleet_close_rental_r_1038` | `components/rentals/CloseRental.tsx` | 3 | Built, checked |
| Take payment | P28 `take_payment` | W23 `roam_fleet_take_payment` | `components/rentals/RentalMoneySheets.tsx` | 3 | Built, checked |
| Receipt | P29 `receipt` | W24 `roam_fleet_receipt` | `components/rentals/RentalMoneySheets.tsx` | 3 | Built, checked |
| Change dates | P30 `change_dates` | W25 `roam_fleet_change_dates` | `components/rentals/RentalActionSheets.tsx` | 2 | Built, checked |
| Change car before pickup | P31 `change_car` | W26 `roam_fleet_change_car` | `components/rentals/RentalActionSheets.tsx` | 2 | Built, checked |
| Change car while it is out | P32 `change_car_while_out` | W27 `roam_fleet_change_car_while_it_is_out_r_1040` | `components/rentals/RentalActionSheets.tsx` | 4 | Built, checked |
| Add ticket | P33 `add_ticket` | W28 `roam_fleet_add_ticket` | `components/rentals/RentalActionSheets.tsx` | 5 | Built, checked |
| Add or lower a charge | P34 `add_charge` | W29 `roam_fleet_add_charge` | `components/rentals/RentalMoneySheets.tsx` | 3 | Built, checked |
| Give money back | P35 `give_money_back` | W30 `roam_fleet_give_money_back` | `components/rentals/RentalMoneySheets.tsx` | 3 | Built, checked |
| Cancel booking | P36 `cancel_booking` | W31 `roam_fleet_cancel_booking` | `components/rentals/RentalActionSheets.tsx` | 2 | Built, checked |
| Settle a cancelled booking | P37 `settle_r_1036` | W32 `roam_fleet_settle_r_1036` | `components/rentals/RentalMoneySheets.tsx` | 3 | Built, checked |
| To check | P38 `rentals_to_check` | W33 `roam_fleet_to_check` | `components/rentals/RentalToCheck.tsx` | 5 | Built, checked |
| Pick the renter for a toll | P39 `whose_toll_is_this` | W34 `roam_fleet_whose_toll_is_this` | `components/rentals/RentalToCheck.tsx` | 5 | Built, checked |
| Renters | P40 `rentals_renters` | W35 `roam_fleet_renters` | `components/rentals/Renters.tsx` | 2 | Built, checked |
| Renter page | P41 `renter_devon_pryce` | W36 `roam_fleet_renter_page_devon_pryce` | `components/rentals/RenterPage.tsx` | 2 | Built, checked |
| Renter page, licence tab | P42 `renter_devon_pryce_licence_tab` | none | `components/rentals/RenterPage.tsx` | 2 | Built, checked |
| Do not rent | P43 `do_not_rent` | W37 `roam_fleet_do_not_rent` | `components/rentals/RenterPage.tsx` | 2 | Built, checked |
| Prices | P44 `rentals_prices` | W38 `roam_fleet_prices` | `components/rentals/RentalPrices.tsx` | 2 | Built, checked |
| Price of one car | P45 `car_price_5138kt_toyota_roomy_2019` | W39 `roam_fleet_car_price` | `components/rentals/RentalPrices.tsx` | 2 | Built, checked |
| Rental settings | P46 `rental_settings` | W40 `roam_fleet_rental_settings` | `components/rentals/RentalSettings.tsx + components/settings/` | 2 | Built, checked |
| Edit agreement wording | P47 `agreement` | W41 `roam_fleet_agreement` | `components/rentals/RentalSettings.tsx + components/settings/` | 2 | Built, checked |
| Off the road | P48 `off_the_road` | W42 `roam_fleet_off_the_road` | `components/rentals/RentalActionSheets.tsx` | 2 | Built, checked |
| No rental cars yet | P49 `rentals_no_cars_to_rent_yet` | W43 `roam_fleet_no_rental_cars_yet` | `components/rentals/RentalCalendar.tsx` | 2 | Built, checked |
| Add rental in settings | P50 `add_rental_settings` | W44 `roam_fleet_add_rental` | `components/rentals/RentalSettings.tsx + components/settings/` | 6 | Built, checked |
| Car page, rental tab | P51 `car_6218fy_rental_tab` | W45 `roam_fleet_car_page_6218fy_rental` | `components/vehicles/` | 2 | Built, checked |
| Match a bank line to rental money | P52 `rental_money` | W46 `roam_fleet_rental_money` | `components/business-finance/` | 3 | Built, checked |
| Dashboard for a rental-only company | P53 `dashboard` | W47 `roam_fleet_dashboard` | `components/dashboard/` | 6 | Built, checked |
