# Roam Fleet: packages for each service line

**Where we stopped (2 Jan 2027):** part 1 is built, its screens follow the owner's drawings (`docs/stitch/fleet-packages-by-line-build-notes.md`), and its code review is done and fixed. Part 2 (Custom and Contact sales) is built too, and its code review is done and fixed. Its screens follow the owner's 13 drawings (`docs/stitch/fleet-packages-custom-build-notes.md`). Part 3 (free days, choosing, look only) is built and off, its code review is done and fixed, and its screens follow the owner's 14 drawings (`docs/stitch/fleet-packages-choose-build-notes.md`). Part 4 (the bills: the nightly run, the owner's Bills, Roam's Bills, recording payments, and the Open for sale card) is built and off, and its code review is done and fixed. Its database file is `supabase/migrations/20270102025509_fleet_packages_bills.sql`, its checks are `e2e/fleet-packages-bills*.spec.ts` and `supabase/tests/fleet_packages_bills_checks.sql`. Its screens follow the owner's 37 drawings (`docs/stitch/fleet-packages-bills-build-notes.md`). Parts 3 and 4 passed in the installed app on a real phone (`e2e/fleetphone-plan.check.ts`, 6 of 6). None of the four is live or committed: the owner tries them first. Next after that is part 5, going live, and it starts only when the owner presses Open for sale. The plan itself was checked twice by DSH (49 problems, all dealt with, section 13). It changes what `docs/plans/fleet-packages.md` built (live 1 Jan, only watching). Everything in that plan stays true unless a line here says otherwise. Contents and prices come from the owner's drawing, "fleet packages.drawio".

## 1. Goal

**A fleet owner picks the package made for their kind of work, tries it free, and pays a fair price; a big company contacts Roam and gets its own.**

- **Who:** the fleet owner, and Roam staff in Fleet Admin.
- **What it fixes:** today there is one Starter, Standard and Complete for everybody. A company can only ask, there is no Custom package, no trial, and nobody can be billed.
- **The loop:** sign up → 30 days of Standard → pick a package → get a bill → pay → carry on.
- **It worked if:** a new company goes from sign-up to a paid bill without Roam changing anything by hand except marking the transfer as received.

## 2. Today

| Piece | State |
|---|---|
| 13 features, packages, versions, extras, requests, one company's own price | Live. Kept |
| Moving up at once, moving down on a Monday after open weeks close | Live. Kept |
| Packages per service line | Missing. One set for everybody, and names must be unique |
| One company with two service lines | Rental is an extra on any package |
| Custom package | Missing. Every live package is offered to everybody |
| Lower price for more vehicles, yearly, trial | Missing |
| Photo reading | 200 a driver, and every company gets at least 500 |
| Choosing a package | Only "Ask for this" |
| Bills and payments | Missing. Only a monthly total to look at |

**Live data, 1 Jan 2027:** one Fleet company, 2 cars, on the staff package, which the owner renamed **Fleet Ultra**. Starter, Standard and Complete are drafts nobody has used. No requests. No prices.

## 3. Scope

| Now | Later, each its own plan | Not doing |
|---|---|---|
| Rideshare and Rental packages | Delivery, Taxi, Shipping packages, when each line opens | Google Play or Apple in-app buying |
| Custom and Contact sales | Card payment through WiPay, and automatic monthly charging | A free-for-ever package |
| Two lines on one bill | Prices on roamnexus.app | Set-up fees |
| Trial, yearly, lower price for more vehicles, smallest bill | GCT on bills (needed before sales reach J$15 million a year) | Selling smaller parts on their own |
| Bills paid by bank transfer | Tracking's price (SIM and fitting cost not known) | Changing how weeks, fuel or tolls are worked out |

Until a line opens, its packages are not made. It shows "Coming soon", as sign-up does today. The drawing's "Courier" is **Shipping** in the app, the name the owner chose on 30 Dec 2026.

## 4. The packages

Prices are for each vehicle, each month, before GCT. They go in as **drafts**; nobody sees them until the owner makes them live.

| | Starter | Standard (Best value) | Complete |
|---|---|---|---|
| **Rideshare** | **J$600.** Base, Expenses | **J$1,200.** + Driver pay, Fuel, Tolls, Maintenance | **J$1,900.** + Statements, Bank & Cards, Inventory, Emailed reports |
| **Rental** | **J$750.** Base, Rental | **J$1,200.** + Tolls, Maintenance, Expenses | **J$1,900.** + Statements, Bank & Cards, Inventory, Emailed reports |
| Smallest bill a month | 2 vehicles: J$1,200 (Rental J$1,500) | 3 vehicles: J$3,600 | 5 vehicles: J$9,500 |
| Photo reads | 50 each, at least 100 | 200 each, at least 500 | 300 each, at least 500 |

- In the drawing, Rental's "Rentals", "Hand over and take back" and "Rental money" are one feature here: Rental.
- **One feature on its own:** J$350 a vehicle a month, for Fuel, Tolls, Driver pay, Expenses, Maintenance, Inventory, Bank & Cards, Statements and Emailed reports. What it needs is added and charged too.
- **More photo reading:** J$400 for 100.
- **Gas card updates:** Roam's card fee plus a margin, typed in Fleet Admin, never in this public file.
- **Custom:** 50 vehicles or more, several companies, or special needs. No price shown.

## 5. Rules

**Lines**

1. A package belongs to one service line. Only Fleet Ultra and Custom cover every line.
2. A company with two lines has the **same level** in both. Features from both work for the whole company.
3. Each vehicle is paid for once. In two lines, it counts in the dearer one. In none of the company's lines, it counts in the company's main line (Rideshare if they have it).
4. Adding a line adds its package at the same level, in the same step. Removing one needs no open rentals and no vehicle left only in that line, then follows the moving-down rules. No vehicle changes line by itself: a car joins Rental when it is offered for rent, as today, and counts there from the next count.
5. The company's list of lines and its packages can never disagree. One database step changes both. The database refuses a change to the list alone for a company on a line package, whoever sends it.

**The sum for a month**

6. Vehicles are counted on the 1st. A bill that starts on another day uses a count made at that moment. If the 1st was missed, the next run works out who was in the fleet on the 1st from the dates each vehicle joined and left.
7. Across all lines: vehicles 1 to 10 at full price, 11 to 25 at 10% less, 26 and up at 20% less. The dearest vehicles are counted first.
8. The package part is the larger of that sum and the smallest bill. With two lines, the larger smallest bill is used, once.
9. Then extras and extra photo reading are added. They get no discount.
10. Every step is in whole cents, rounded down.
11. **Examples.** 30 Rideshare cars on Standard: 10 × 1,200 + 15 × 1,080 + 5 × 960 = **J$33,000**. Two cars on Standard: **J$3,600**, the smallest bill. 8 Rideshare and 4 Rental cars on Starter: 4 × 750 + 6 × 600 + 2 × 540 = **J$7,680**.
12. Passing 50 vehicles locks nothing. The 20% carries on, and Fleet Admin shows "50 or more: offer Custom".
13. Custom has one price: for each vehicle, or one amount a month. No other discount is added.
14. A company keeps **everything it agreed**: price, discounts, smallest bill, months paid in a year, and photo reads. Editing a package never changes them. Roam can offer existing companies a new price from a month it picks, as today.

**Trial**

15. A new company starts on 30 days of Standard with no card, in every line it picked at sign-up. One trial for each company, and for each owner's login.
16. They can pick at any time in the trial, and change the pick until it ends. The picked package and its price start the day after the trial.
17. The owner is told 7 days before, on the day, and 7 days after.
18. **Nothing locks for 14 days after the trial ends.** After that, with nothing picked, the company is **look only**. Someone who picks late pays from the day they pick, not before.

**Moving down**

19. The **lower price** starts on its day: the next 1st, the day after the trial, or the 1st after a paid year ends.
20. The **features** go on the next Monday, once the older weeks are closed, as today.
21. If the features are still there 14 days after the lower price began, **for whatever reason** (an open week, or a driver who still owes), the difference for that month is added to the next bill, and again each month until they go. The owner is told this before they confirm.

**Look only**

22. They can sign in, see and export everything, pick a package and pay. Nothing can be added or changed, and automatic work stops.
23. What drivers send is kept, as today ("Saved. Your fleet will check this."), and goes in when they are back.
24. **Weeks that began before look only can still be finished.** While one is open or a driver is still owed for it, its fuel, tolls, reconciliation, closing and pay stay open. Anything dated in a later week is refused. Money checks and privacy clean-up keep running.
25. It ends within a minute of its reason going away. Nothing picked, or stopped: pick a package. A late bill: **every late bill is paid in full**; picking a package doesn't clear it, and a part payment doesn't either. With both reasons, both are needed. Staff can give more time. Nothing is ever deleted because of it.
26. A company on Fleet Ultra is never look only. Turning packages back to watching ends look only for everybody at once.

**Stopping**

27. The owner can **stop the plan** at any time. Monthly: it runs to the end of the month. Yearly: to the end of the paid year. Then they are look only. They can start again whenever they like.
28. Anything already billed is still owed. Additions not billed yet (rules 21 and 30) go on one **last bill** on the last day.

**Month or year**

29. Monthly: a bill on the 1st for that month. A start on another day is billed that day, for the days left in the month.
30. Moving up, or adding a line, starts at once. The days left are added to the next bill: rise in the package sum × days left ÷ days in the month, today included. In a paid year that amount is × 10 ÷ 12. It is written down when it happens, so later changes can't lose it. Moving down gives no money back for the month.
31. Yearly: pay 10 months, get 12. A year always starts on a 1st; days before it are billed as a part month at the monthly price. It covers the package. Extras stay monthly.
32. Monthly to yearly starts on the next 1st. Yearly to monthly starts when the year ends. So does moving down, so nobody loses what they paid for.
33. In a paid year, each 1st: if the month's package sum is more than the one they paid for, the difference × 10 ÷ 12 is billed. If it's less, nothing is given back. A line added in the year is covered by the same sum.
34. One month before a year ends, the owner is told the new amount. With no answer, it carries on **monthly**. A year is never charged again by itself.

**Bills**

35. A bill never changes once made. A mistake is cancelled with a reason. Only staff can then make it again: a new bill, with a new number and its own 14 days. The nightly run never remakes a cancelled bill. Cancelling lets go of the additions on it, for the new bill or the next one. A year's bill is either made again, or changed with **Back to monthly**: in one step the year's bill is cancelled, and each month already begun is billed again with its package in it, from the count already taken.
36. One monthly bill for each company and calendar month, one yearly bill for each year's start, and one last bill for the month a plan stops, whatever day it began and whatever runs twice.
37. Due 14 days after the day it was **made**. Reminders on day 7, on the due day, and 7 days late, each once. **14 days late: look only.** Staff can give more time **for one bill, or for one ended trial**, with a reason and a date; that date replaces the 14 days for it alone. When two dates apply (more time, or rule 40's 7 days), the later one wins.
38. No new bill is made while a company is look only. When it opens again, billing starts from that day, unless that month is already billed. A paid year isn't made longer by it.
39. **Payments belong to the company.** Each is used on unpaid bills, **oldest first**, whichever bill was open on screen. What is left is credit, used on the next bill.
40. Cancelling a bill frees the money used on it. Cancelling a payment takes it off every bill it was used on, and those bills are owed again. Lateness still runs from their own due day, but the company gets at least 7 days before look only.
41. The same bank reference can't be recorded twice for one company while the first still counts.
42. No GCT is charged or shown while Roam isn't registered. Each bill keeps a tax amount of 0, so adding GCT later doesn't change old bills.
43. A total of J$0 makes no bill.

**Selling**

44. One switch, **Open for sale**, starts off. Off: new companies start on Fleet Ultra, and "Ask for this" stays as it is now. On: trials, picking and bills begin.
45. It can't be turned on until both lines have all three packages live with prices, bank details for transfers are saved, and packages are switched from watching to on.
46. Turning it on lists every company on Fleet Ultra. Each is ticked to **start their 30 days**, except those marked **Keep free**. The company here today is marked from the start. Roam can change a tick, and the mark is remembered the next time. What they had above Standard goes by rule 20. So nobody stays free by accident.
47. Turning it off stops new trials only. Companies in a trial, look only or already paying can still pick, pay and carry on.

**Inside the phone apps**

48. No prices, picking, bills or paying in the installed app. Google says an app may not lead people to a payment method other than its own, and Apple has a similar rule. The app shows what they have and lets them contact Roam. Picking and paying are on roamfleet.co. Old phone apps show any price the server sends them, so today's plan address stops sending prices, and only the new web addresses do.

## 6. Who can do what

| Who | Can |
|---|---|
| Fleet owner | See packages and prices, pick, add a line, contact sales, see and download bills |
| Manager, accountant, viewer | See what's in the package. Ask the owner. No prices or bills, as today |
| Driver | Never sees packages, prices or bills |
| Roam: platform owner, super admin, Fleet admin | Everything here |
| Roam: Fleet ops, support, analyst, viewer | Look only; the server refuses changes |

A Custom package is seen only by Roam and its own company.

## 7. Screens

Phone layouts use cards, sheets and one main button. Every screen has loading, empty, could not load (**Try again**) and no signal states. Existing screens not named here stay as they are.

### Fleet Admin

**A1. Packages** (changed). A line switch on top: **Rideshare, Rental, Custom, Staff**. Each of the first two shows Starter, Standard, Complete. Custom lists packages by company. "New companies start on" becomes the **Open for sale** card (A7). **New package** is replaced by **New custom package**, because each line has exactly three.

**A2. One package** (changed). Adds: its line and level (fixed), "Best value" on Standard, smallest photo reads, "Lower price for more vehicles" (from how many, how much less), months paid in a year. Shows the bill for 1, 5, 10, 30 and 50 vehicles as prices are typed.

**A3. Custom package** (new). Company, name, features, **for each vehicle** or **one amount a month**, price, smallest bill, photo reads, start date, note. Filled in from a request when opened from one. **Save**, then **Put them on it**.

**A4. Company → Plan** (changed). Shows each line with its package, vehicle count and price, trial or year end, and look only with why. **Change package** picks one level for all lines. New: **Add a line**, **Remove a line**, **Give more time**. Companies → Service lines opens this tab for any company not on Fleet Ultra.

**A5. Requests** (changed). "Contact sales" requests show name, phone, vehicles, lines and what they need. **Make a custom package** opens A3. **Mark as talked to** keeps it in the list. **Say no** needs a reason.

**A6. Bills** (new tab). Filters: Waiting, Late, Paid, Cancelled. Totals: billed, received, late.
- **One bill:** lines, sum, payments, history. **Record a payment** (amount, date, reference; says which bills it will pay), **Cancel a payment** (reason), **Cancel this bill** (reason), **Make it again** on a cancelled one, **Back to monthly** on a year's, **Give more time**, **Download**. Shows credit, and who did what and when.
- **Make bills now** makes any bill the nightly run missed; it can't make one twice.

**A7. Open for sale** (new, overlay). The switch, and a tick list of what is missing with a button to each. Before turning on: the companies on Fleet Ultra, with the ones that will **start their 30 days** ticked, and **Keep free** on the others (rule 46). Trial days. Bank details shown on bills.

### Roam Fleet (web)

**F1. Settings → Your plan** (changed). Package name, what's in it, days left in the trial, what it comes to, next bill. Buttons: **Choose a package** (or **Change package**), **Add Rental** or **Add Rideshare**, **Bills**, and behind ⋯ **Stop my plan** (says the last day and what stops; **Stop** or **Keep it**). Before the last day it shows "Stops on 31 January" and **Keep my plan**. On Fleet Ultra it stays as it is now. On Custom the button is **Contact Roam**.

**F2. Choose a package** (new). Only their lines. Three cards and Custom: name, price for each vehicle, **what it comes to for their own vehicles**, who it's for, what's in it. Standard is marked "Best value". A switch: **Monthly** or **Yearly, 2 months free**. Custom has no price and the button **Contact sales**.

**F3. Check and start** (new). What they gain, what they lose and when, the sum line by line, the first bill and its date. Main button says the amount: **Start Standard, J$12,000 a month**. Going down also lists the weeks to finish first, and what it costs if they stay open (rule 21). Yearly shows the part month and the year as two bills. After: "You're on Standard" and where to find bills.

**F4. Contact sales** (new, sheet). Name and phone filled in, number of vehicles, what they need. **Send**. After: "We have your request. Roam will call you." One open request at a time.

**F5. Bills** (new). Each bill: number, period, amount, Paid, Due or Late. Open one: the sum, Roam's bank details, the reference to use, **Download**. Empty: "No bills yet".

**F6. Look only** (new). One line in the title bar: "Look only". Tapping it says why, with **Choose a package** or **See the bill**. It never pushes the page down. Staff see "Ask your owner".

**F7. Settings → Your platforms** (changed). **Add Rental** opens F3 for that line when the company is on a line package. It keeps today's GCT question: a GCT-registered company still can't turn Rental on.

**F8. Sign-up** (changed). The pick screen adds one line: "30 days free. No card." Shown only while Open for sale is on.

### Installed Fleet app and Roam Driver
F1 without prices, F4, and F6 without its buttons. Roam Driver: no change.

**Needs drawing:** A1, A2, A3, A5, A6 (list, bill, payment), A7, F1 to F6, desktop and phone.

## 8. Data

All in `fleet`, server only, row security on, as the tables there now. Every new function is taken away from `public`, `anon` and `authenticated` in the same migration, and the existing check for that covers them.

**Changed**

| Table | Change |
|---|---|
| `packages` | + `service_line`, `level` (starter, standard, complete, custom, staff), `for_org`. Starter, standard and complete need a line; custom needs `for_org` and no line; staff has neither. `staff_only` and `is_start` go: level and the selling switch say the same. The index that makes every name unique is replaced by three: one live package for each line and level, one live staff package, and one live Custom for each company and name |
| `package_versions` | + `charged` (vehicle or flat), `reads_min`, `bands` (from, percent less; rising), `months_paid`. For the live Fleet Ultra the column defaults keep what it has now: by vehicle, 500, no bands, 12 |
| `company_plans` | + `level`, `paid_by` (month, year), `year_from`, `year_to`, `year_paid_minor`, `stops_on`, `keep_free` (starts true only for the company here today; Roam can change it). Its version and price columns move to the lines table and are removed in the **same** migration. Only database functions read them, so there is no half-way time |
| `plan_requests` | The allowed kinds gain `custom`, which needs phone, vehicles and lines. + `talked_at`, `talked_by`. One open one for each company. `plan_request_of` names it "Contact sales" |
| `plan_settings` | + `selling`, `trial_days` (30), bank details |

**New**

| Table | Holds | Can't happen |
|---|---|---|
| `company_plan_lines` | Plan, line, version, and the terms agreed: price, smallest bill, bands, months paid, charged by, photo reads and their minimum. Next price and its date | Two rows for one plan and line (an empty line counts as a value). A version whose level isn't the plan's, or whose line isn't the row's |
| `company_trials` | Company, owner's login, started, ends, picked level, picked month or year, picked when and by whom | A second trial for the company or the login |
| `company_counts` + `company_count_vehicles` | A count for a company on a day: tracked cars, cards, and **one row for each vehicle** with its lines. Replaces `company_month_counts` | Two counts for one company and day, or the same vehicle twice in one. A start makes that day's count afresh, unless a bill already used it |
| `company_standings` | One row for each time a company's standing changed: trial, ok, choose soon, look only, staff; from, to, why | Two open rows |
| `bill_additions` | Each amount waiting for the next bill: why, from, to, old and new sum, days, amount, which bill took it | The same change added twice for one month. One taken by two bills that count |
| `bills` | Number (RF-000001), company, kind (month, year, last), **period** (always a 1st), covers from, covers to, lines, sum, tax, total, due, made when and by, cancelled when, by and why | Two that count for one company, kind and period. A change after it is made, other than cancelling |
| `payments` | Company, amount, date received, how, reference, recorded when and by, cancelled when, by and why | The same reference twice for a company while one counts. Deleting |
| `payment_uses` | Payment, bill, amount, undone when | More than the payment has, or more than the bill needs |
| `more_time` | Bill or trial, until, why, who, when. Each grant is a new row | Changing or deleting one |
| `bill_notices` | Bill or trial, which reminder, sent when | The same reminder twice |

**How it stays right**

- **Worked out, never stored:** the monthly sum, what a bill still needs, credit, late. One function each. Credit = payments that count − uses that count.
- **A vehicle's paying line** is worked out when the bill is made, from the count's vehicle rows, so a vehicle in two lines can't be added twice.
- **Changing lines** is one function, `plan_set_lines`. It writes the company's list, its business type and its plan lines together. A trigger on `organizations` refuses any other change to the list for a company on a line package. `applyOrgServiceLines` (Fleet Admin, Dominion, adding Rental) calls it. The Delivery checkout is removed.
- **Standing** is one function, `plan_stand(company)`. Every step that touches a plan, line, trial, bill, payment or more time calls it, and so does the hourly run. The selling switch and the **watching or on** switch call it for every company in the same step. It closes the old row, opens the new one and refreshes the stored copy, which holds the standing too. If a run is missed, look only starts later, never sooner.
- **Every function that reads or writes the old columns changes in that one migration:** `plan_have`, `plan_features`, `plan_losing`, `plan_change_as_if`, `plan_make_happen`, `plan_drop_paid_twice`, `plan_lose`, `plan_hourly`, `plan_total`, `plan_changes_of`, `plan_do_package_save`, `plan_do_package_state`, `plan_do_company`, `plan_do_ask`, `plan_request_of`, every `plan_read_*`, `plan_start_company` and `ai_month_limit`. A check fails if any function still names them.
- **Editing a live package** still moves companies to the new version's features, as today, and copies their agreed terms across.
- **Feature changes keep their Monday rule.** Prices start on other days, so the price start is its own date on the waiting plan, not the feature date.
- Bill numbers come from one locked row, in the same step as the bill. Bill, its additions and its payment uses are one step: all or nothing.

**Moving over, in order**

1. Add columns and tables. Fleet Ultra becomes level staff. Its company gets one line row covering everything, and a standing of staff.
2. Starter, Standard and Complete become the three Rideshare packages with section 4's contents, and three Rental drafts are added. **If any of them was used, made live or edited since packages began, the step stops and says which,** so nothing typed by hand is lost.
3. Extra prices and "charged by vehicle" go in from section 4.
4. Check: every company's features and photo reads are the same before and after.

## 9. Server

- **Same two doors** (`svc_plan_read`, `svc_plan_command`), same refusal style, same one-time key for each press.
- **New for the owner:** `choose` (level, month or year), `line_add`, `line_remove`, `stop`, `keep`, `contact_sales`. The server takes the company from the sign-in, and refuses a price, a Custom package that isn't theirs, or a closed line. It also refuses if the sum changed since the screen was opened, and sends the new one.
- **New for Roam:** `custom_save`, `more_time`, `payment_add`, `payment_cancel`, `bill_cancel`, `bill_again`, `back_to_monthly`, `bills_make`, `selling`. Checked with today's "can change packages" rule, and logged.
- **Reads:** `choices` and `my_bills` for the owner; `bills` for Roam, 50 at a time.
- **Packages a company may see or ask for:** its own lines, live, and not Custom unless it is theirs. One database function says so, used by `plan_read_mine`, `choices`, `choose` and `plan_do_ask`.
- **Look only is checked first** in `plan_gate.ts`, before the feature answer, because "always" addresses such as Vehicles and Team skip the feature check today. It refuses every change with `LOOK_ONLY` except a short written list: signing in and out, own password, the plan page's own looking, picking, paying, stopping and Contact sales, exports and searches, and rule 24's weeks. Adding or removing a line is refused until they are back. **An address that isn't on the packages list is refused too.** Roam's own tools and machine calls are not touched.
- **Rule 24's weeks:** one database function gives the weeks that began before look only and are still open or owe a driver. Fuel, toll, reconciliation and pay changes pass only for a week on that list. When a change names only a record, such as approving one payment by its number, the server looks up that record's week first. No week found: refused. Today's "any old week is enough" answer isn't used here.
- **If the standing can't be read** from the plan or the stored copy, the company is not look only. Features still follow today's rule.
- **Jobs** (`plan_job_on`) skip a look-only company, except the ones already marked "always runs", and the weekly work for rule 24's weeks.
- **Each night, Jamaica time:** count vehicles on the 1st, end trials and start what was picked, end years and stopped plans, make bills, use credit, send reminders, set standings. Each company is its own step, so one failure doesn't stop the rest. A missed night is caught up the next one; of several missed reminders only the latest is sent.
- **Photo reading:** the company's agreed number × (active drivers + vehicles that are **only** in Rental), and at least its agreed minimum. Two lines use the larger numbers.
- **Downloads** use the report maker that exists (PDF).

## 10. Edge cases

| Situation | What happens |
|---|---|
| Pressed twice, or signal dropped | One change, one answer |
| Two staff record the same transfer | The second is refused and shown the first |
| Owner picks while Roam changes the same company | The second is told to refresh |
| A vehicle is added after the 1st | Free until the next 1st |
| No vehicles | The smallest bill, or nothing in a trial |
| Trial company with open weeks picks Starter | Starter's price from the day after the trial; rule 21 if the weeks stay open |
| Moves up, then stops in the same month | The addition goes on the last bill |
| Owner hands the company to someone else | Trial, package and bills stay with the company |
| A new company under the same login | No second trial: they choose first, with the same 14 days |
| Custom company asks to leave Custom | Contact Roam; staff change it |
| Payment recorded for the wrong company | Cancel it with a reason; rule 40 gives the 7 days |
| A company that has the old Delivery line | It stays on Fleet Ultra until Delivery has packages; a line package is refused |
| Suspended company | Suspended comes first; no bills are made |
| Extra Statements on Rental Starter, then Rideshare is added | It would stop working without Driver pay. F3 says so and offers Complete |
| A vehicle marked as left just before the 1st and brought back after | It counts again at the next 1st. Accepted: the history shows who did it |
| Packages go back to watching while selling | Look only ends; bills carry on |
| The price changed since the page was opened | The new sum is shown, and nothing starts |
| Removing Rental with a car still out | Refused, with the list of open rentals |
| The nightly run was down on the 1st | The next run makes that count from the dates vehicles joined and left, then the bills, due 14 days from that day |
| Late bill and nothing picked | Both are asked for, the bill first |
| Rental is added but no car is offered yet | Only the smallest bill may rise; each car counts in Rental once it is offered |

## 11. Done tests

**Packages**
1. The company here today has the same features, the same photo reads and no bill after the move.
2. Each package holds exactly what section 4 says, and both lines have a Starter, Standard and Complete.
3. A second live Standard for Rideshare is refused. Two companies can each have a Custom with the same name.
4. An owner never receives another company's Custom package: not in the list, and not by asking for or choosing its id.
5. Statements works for a Rental-only company on Complete without Driver pay.
6. The move stops if a draft was edited by hand.
7. No database function names the removed columns, and no new function can be called with a customer's sign-in.

**Lines**

8. Changing only the list of lines is refused from Fleet Admin, Dominion and by adding Rental, for a company on a line package.
9. Adding Rental changes the lines and the package together; a failure changes neither.
10. Two lines at different levels are refused by the database.
11. Rental can't be removed while a car is out.

**Sums**

12. The three examples in rule 11 come out to the cent.
13. One vehicle in both lines is charged once, at the dearer price.
14. Two lines use one smallest bill.
15. Editing a package's price, discounts, months paid or photo reads changes nothing for companies already on it.

**Trial and picking**

16. A new Rental company starts on Rental Standard, a Rideshare one on Rideshare Standard, and one that picked both has both.
17. The same login can't get a second trial.
18. Day 44: nothing is locked. Day 45, with nothing picked: look only.
19. Picking Starter on day 10 with an open week: Starter's price from day 31, features go the Monday after the week closes. Left open for two months, the difference is added for each month, once each. A closed week whose driver still owes does the same.
20. Picking sends the sum shown; a changed sum is refused.
21. A manager and a driver can't pick, add a line or see bills, by direct call.

**Look only**

22. Every change address on the server is tried: all are refused except the written list. Adding a line is refused. Every list and export opens. A made-up address is refused.
23. A driver's fill is kept, and can go in when they are back.
24. A week that began before can have its fuel, tolls, reconciliation, closing and pay finished. The same change for a later week is refused, also when it names only a payment's number. When that week closes, those addresses are refused too.
25. Picking opens everything within a minute, but not while a late bill is unpaid. Going back to watching ends look only for everybody at once.
26. If the plan can't be read, nobody becomes look only.
27. A missed hourly run never starts look only early, and the stored copy follows a payment at once.

**Bills**

28. The nightly run twice makes one bill. Two at once make one bill.
29. Starting on the 20th, then **Make bills now** for that month: one bill.
30. A company that starts mid-month is billed for the vehicles it has that day, not 0.
31. Moving from Starter to Standard on 12 January with 5 cars adds (6,000 − 3,000) × 20 ÷ 31 = J$1,935.48. Stopping on 20 January bills it once, on a last bill on 31 January.
32. A year at 10 cars on Standard is J$120,000. Two cars later, each month adds 1,800.
33. Picking yearly on the 20th: a part month now, and the year's bill on the 1st.
34. A year ends: the next bill is for one month. A move down asked for in the year starts then, with its features gone the next Monday.
35. Stopping on 12 January keeps everything until 31 January, then look only, and no February bill. **Keep my plan** before then undoes it.
36. J$1 paid on a late bill doesn't end look only. Paying it in full does.
37. J$12,000 paid on a J$10,000 bill leaves J$2,000, used on the next bill. Cancelling the first bill frees J$10,000 more, once. Cancelling the payment instead leaves both bills owed and credit at 0.
38. The same reference twice is refused, also when two people press together.
39. More time on one bill doesn't help another late bill. A bill with more time to 20 March whose payment is cancelled on 15 March locks after 22 March.
40. A bill can't be edited, even directly in the database. A cancelled one isn't remade by the nightly run. One with the J$1,935.48 addition, cancelled on 5 February and made again on the 10th, has it once and is due on the 24th.
41. Bill numbers have no gaps after a cancelled bill and a failed run.
42. A company look only for two months gets no bills for them, and is billed from the day it opens again.
43. The nightly run fails on day 7 and runs twice on day 8: one reminder. Down from 31 January to 2 February: the count is who was there on the 1st, and bills made on the 3rd are due on the 17th.

**Roam and safety**

44. Support, analyst, ops and viewer logins are refused every change here.
45. Contact sales twice makes one request, shown as "Contact sales"; **Make a custom package** opens filled in.
46. Open for sale can't be turned on with a price, bank details or the "on" switch missing.
47. With it off, a new company starts on Fleet Ultra and sees today's screens. Turning it on lists that company, ticked, and starts its 30 days. The company here today is never ticked, also after off and on again.
48. Turning it off in the middle of a trial: that company can still pick.
49. The installed app shows no price, no bill and no way to buy. The plan address it uses sends no price, even to an old app, and never lists another line's package.
50. Closed weeks don't change by a cent.
51. A Starter company with one driver gets 100 photo reads. A Rental company with 10 vehicles and no drivers on Standard gets 2,000. One driver with one car in both lines on Standard gets 500, not more.
52. Enterprise and Delivery companies are untouched.
53. A year of J$120,000 paid on 1 February, then **Back to monthly** on 1 June: February to June are billed at J$12,000 each, and J$60,000 is left as credit.
54. Adding Rental on 20 January with 2 cars on Starter adds the rise in the smallest bill, 300 × 12 ÷ 31 = J$116.12, once.
55. Every new screen passes on iPhone 16, iPad Air and desktop, with its loading, empty, error and no-signal states.

## 12. Build order

1. **Packages by line** in the database and Fleet Admin: A1, A2, A4, the sums (tests 1 to 15, 44, 50 to 52). Customers see nothing new.
2. **Custom and Contact sales:** A3, A5, F4 (4, 45).
3. **Trial, picking, look only:** F1 to F3, F6 to F8 (16 to 27, 49). Kept off: nothing starts until the switch in part 5.
4. **Bills:** A6, A7, F5, nightly run (28 to 43, 46 to 48, 53, 54).
5. **Open for sale,** once the owner has shown the prices to about 10 fleet owners. Needs the new Roam Driver app on drivers' phones, and packages switched from watching to on.

Each part goes through the test copy and a code review before it goes live. Test 55 is for every part.

## 13. Findings

1. **Rental companies would run out of photo reads,** because reads are counted by driver. Fix: count Rental vehicles too.
2. **Four features are charged by company today** (Inventory, Bank & Cards, Statements, Emailed reports), but the drawing charges by vehicle. Fix: change them in step 3 of moving over.
3. **A vehicle can be marked for two lines,** and Add vehicle ticks every line the company has. Fix: charge once (rule 3), and Add vehicle ticks only the main line.
4. **Lines can be changed without the package** in several places. Fix: rule 5.
5. **Automatic card charging isn't proven.** WiPay's documents describe saved cards, but whether Jamaica accounts can use them isn't confirmed. Fix: bank transfer first.
6. **The unused Delivery payment has a demo mode, and changes a company's lines by itself.** Fix: remove it in part 1.
7. **The smallest photo allowance is fixed at 500 in Dominion,** so Starter's 100 would do nothing. Fix: the company's own number is used when it has one.
8. **A new company's first count is often 0,** because the hourly job counts it before it has added a car. Fix: rule 6.

### Checked by DSH, first time, 1 Jan 2027: 32 problems, 30 fixed, 2 partly right and fixed

Each one was checked against the code before the plan changed. Before this, its own writer found 16 (15 fixed, 1 accepted: section 10, vehicles hidden for the 1st).

| DSH | Now in |
|---|---|
| P-01 names, P-29 one Custom for everybody | Section 8, `packages` |
| P-02 vehicle in two lines, P-03 first count | `company_counts`, rules 3 and 6 |
| P-04 additions lost | `bill_additions`, rules 28 and 30 |
| P-05 credit twice, P-07 same transfer twice | `payments`, `payment_uses`, rules 39 to 41 |
| P-06 a part payment opened everything | Rule 25 |
| P-08 lines changed alone, P-09 no same-level rule | `plan_set_lines`, `company_plan_lines` |
| P-10 old columns | Removed in the same migration; full list in section 8 |
| P-11 trial for two lines, P-12 where a pick is kept | Rules 15 and 16, `company_trials` |
| P-13 years end on any day | Rules 19 to 21, 31: prices on a 1st, features on a Monday |
| P-14 no record of look only, P-26 stale copy | `company_standings`, `plan_stand` |
| P-15 year starting mid-month | Rules 31 and 32 |
| P-16 free for ever by accident | Rule 46 |
| P-17 switched off in a trial | Rule 47 |
| P-18 old weeks | Rule 24, section 9 |
| P-19 addresses not on the list (**partly right**: a check already stops a missing address going live, but "always" addresses did skip it) | Section 9 |
| P-20 Custom seen by others | Section 9, one function |
| P-21 agreed discounts | Rule 14 |
| P-22 two bills in a month | Rule 36, `period` |
| P-23 more time, P-24 who and when, P-25 reminders | `more_time`, `bills`, `bill_notices` |
| P-27 photo reads twice | Section 9 |
| P-28 Contact sales kind | `plan_requests` |
| P-30 missing tests | Section 11 |
| P-31 defaults for Fleet Ultra | `package_versions` |
| P-32 edited drafts (**partly right**: low, but cheap to stop) | Moving over, step 2 |

### Checked by DSH, second time, 1 Jan 2027: 17 problems, 15 fixed, 1 partly right and fixed, 1 wrong

Sections 5, 8, 9 and 11, walked through day by day.

| DSH | Result |
|---|---|
| 1 last bill had no kind | Fixed: rule 36 |
| 2 a driver who owes kept the features at the lower price | Fixed: rule 21 |
| 3 two months' difference counted as one | Fixed: `bill_additions` |
| 4 additions on a cancelled bill | Fixed: rule 35 |
| 5 which bill a payment was for | Fixed by dropping it: oldest first, rule 39 |
| 6 cancelling a year's bill | Fixed: **Back to monthly**, rule 35 |
| 7 a bill made again, 9 a bill made late | Fixed: rules 35 and 37, 14 days from the day it was made |
| 8 a missed 1st | Fixed: rule 6. Every vehicle already has the day it joined and left |
| 10 going back to watching | Fixed: section 8 |
| 11 lines changed while look only | Fixed: section 9 |
| 12 changes that name only a record | Fixed: section 9 |
| 13 who starts the 30 days | Fixed: **Keep free**, rule 46. No stored build date needed |
| 14 Rental used with no Rental car charged | **Wrong:** offering a car for rent already puts it in Rental (`rental_actions`), and every vehicle is charged in one line. Rule 4 now says so |
| 15 adding a line mid-month | **Partly right,** fixed: rule 30. Only the smallest bill can rise that day |
| 16 two dates | Fixed: rule 37, the later one |
| 17 two counts in a day | Fixed: `company_counts` |

Found while fixing: picking a package would have ended look only for a company with an unpaid bill. Fixed: rule 25.

This round changed details, not the design, so there is no third round. Each part still gets its own code review.

Sources for rule 48: [Google Play payments](https://support.google.com/googleplay/android-developer/answer/10281818), [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/). For finding 5: [WiPay documents](https://docs.wipayfinancial.com/wapi).

## 14. Removed, merged and improved

| What | Change | Why |
|---|---|---|
| "New companies start on" picker | Merged into Open for sale | One place decides what a new company gets |
| **New package** button | Replaced by **New custom package** | Each line has exactly three packages |
| Changing service lines on their own | Merged into Company → Plan for companies on a line package | Lines and packages can't disagree |
| "Ask for this" on a package | Replaced by **Choose a package** while selling is on | The owner can do it without waiting |
| Delivery checkout with demo mode | Removed | Unused, and it can finish a payment by itself |
| Package cards | Improved: show what it comes to for their own vehicles | A price for each vehicle doesn't tell them their bill |
