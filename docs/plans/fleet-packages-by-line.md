# Roam Fleet: packages for each service line

**Where we stopped (1 Jan 2027):** plan only, nothing built. It changes what `docs/plans/fleet-packages.md` built (live 1 Jan, only watching). Everything in that plan stays true unless a line here says otherwise. Contents and prices come from the owner's drawing, "fleet packages.drawio".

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
4. Adding a line adds its package at the same level, in the same step. Removing one needs no open rentals and no vehicle left only in that line, then follows the moving-down rules.
5. The company's list of lines and its packages can never disagree. One database step changes both, and the database refuses a change to the list alone for any company on a line package, whoever sends it (Fleet Admin, Dominion, adding Rental, the old Delivery checkout).

**The sum for a month**

6. Vehicles are counted on the 1st, as today. A first bill uses the count on the day it starts.
7. Across all lines: vehicles 1 to 10 at full price, 11 to 25 at 10% less, 26 and up at 20% less. The dearest vehicles are counted first.
8. The package part is the larger of that sum and the smallest bill. With two lines, the larger smallest bill is used, once.
9. Then extras and extra photo reading are added. They get no discount.
10. Every step is in whole cents, rounded down.
11. **Examples.** 30 Rideshare cars on Standard: 10 × 1,200 + 15 × 1,080 + 5 × 960 = **J$33,000**. Two cars on Standard: **J$3,600**, the smallest bill. 8 Rideshare and 4 Rental cars on Starter: 4 × 750 + 6 × 600 + 2 × 540 = **J$7,680**.
12. Passing 50 vehicles locks nothing. The 20% carries on, and Fleet Admin shows "50 or more: offer Custom".
13. Custom has one price: for each vehicle, or one amount a month. No other discount is added.
14. A company keeps the price, discounts and smallest bill it agreed, as today.

**Trial**

15. A new company starts on 30 days of Standard in the line it picked, with no card. One trial for each company, and for each owner's login.
16. They can pick at any time in the trial. The trial still runs to its end, then the picked package starts. Picking Starter follows the moving-down rules.
17. The owner is told 7 days before, on the day, and 7 days after.
18. **Nothing locks for 14 days after the trial ends.** After that, with nothing picked, the company is **look only**. Someone who picks late pays from the day they pick, not before.

**Look only**

19. They can sign in, see and export everything, pick a package and pay. Nothing can be added or changed, and automatic work stops.
20. What drivers send is kept, as today ("Saved. Your fleet will check this."), and goes in when they are back.
21. **Weeks that began before look only can still be finished:** fuel, tolls, reconciliation, closing and paying drivers stay open for those weeks. Money checks and privacy clean-up keep running.
22. Picking a package, or paying, opens everything within a minute. Nothing is ever deleted because of this.
23. A company on Fleet Ultra is never look only. Turning packages back to watching ends look only for everybody at once.

**Stopping**

23a. The owner can **stop the plan** at any time. Monthly: it runs to the end of the month. Yearly: to the end of the paid year. Then they are look only, with no more bills. They can start again whenever they like.
23b. Anything already billed is still owed. Nothing is deleted when a company stops.

**Month or year**

24. Monthly: a bill on the 1st for that month. The first one covers only the days left in the month.
25. Moving up mid-month starts at once. The days left are added to the next bill: difference × days left ÷ days in the month. Moving down gives no money back for the month. In a paid year, the days left are charged at 10 ÷ 12.
26. Yearly: pay 10 months, get 12. It covers the package. Extras stay monthly.
27. In a paid year, each 1st: if the month's package sum is now more than the one they paid for, the difference × 10 ÷ 12 is billed. If it's less, nothing is given back. **Moving down in a paid year starts when that year ends,** so nobody loses what they paid for. A line added in the year is covered by the same sum.
28. One month before a year ends, the owner is told the new amount. With no answer, it carries on **monthly**. A year is never charged again by itself.

**Bills**

29. A bill never changes once made. A mistake is cancelled with a reason, and a new one is made.
30. One bill for each company and period, whatever runs twice.
31. Due in 14 days. Reminders on day 7, on the due day, and 7 days late. **14 days late: look only,** until paid. **No new bill is made while a company is look only.** When it opens again, billing starts from that day. Staff can give more time, with a reason and a date; that date replaces the 14 days.
32. A payment can be part of a bill. Too much is kept as credit and used on the next one. Cancelling a bill turns what was paid on it into credit. Cancelling a payment that credit came from takes the credit away first.
33. No GCT is charged or shown while Roam isn't registered. Each bill keeps a tax amount of 0, so adding GCT later doesn't change old bills.
34. A total of J$0 makes no bill.

**Selling**

35. One switch, **Open for sale**, starts off. Off: new companies start on Fleet Ultra, and "Ask for this" stays as it is now. On: trials, picking and bills begin.
36. It can't be turned on until both lines have all three packages live with prices, bank details for transfers are saved, and packages are switched from watching to on. Turning it off stops new trials and picking. Companies already paying carry on.
37. Companies already here are not touched. Each moves only when Roam moves them.

**Inside the phone apps**

38. No prices, picking, bills or paying in the installed app. Google says an app may not lead people to a payment method other than its own, and Apple has a similar rule. The app shows what they have and lets them contact Roam. Picking and paying are on roamfleet.co. **Old phone apps show any price the server sends them,** so today's plan address stops sending prices, and only the new web addresses do.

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
- **One bill:** lines, sum, payments, history. **Record a payment** (amount, date, reference), **Cancel a payment** (reason), **Cancel this bill** (reason), **Download**.
- **Make bills now** makes any bill the nightly run missed; it can't make one twice.

**A7. Open for sale** (new, overlay). The switch, and a tick list of what is missing with a button to each. Trial days. Bank details shown on bills.

### Roam Fleet (web)

**F1. Settings → Your plan** (changed). Package name, what's in it, days left in the trial, what it comes to, next bill. Buttons: **Choose a package** (or **Change package**), **Add Rental** or **Add Rideshare**, **Bills**, and behind ⋯ **Stop my plan** (says the last day and what stops; **Stop** or **Keep it**). Before the last day it shows "Stops on 31 January" and **Keep my plan**. On Fleet Ultra it stays as it is now. On Custom the button is **Contact Roam**.

**F2. Choose a package** (new). Only their lines. Three cards and Custom: name, price for each vehicle, **what it comes to for their own vehicles**, who it's for, what's in it. Standard is marked "Best value". A switch: **Monthly** or **Yearly, 2 months free**. Custom has no price and the button **Contact sales**.

**F3. Check and start** (new). What they gain, what they lose and when, the sum line by line, the first bill and its date. Main button says the amount: **Start Standard, J$12,000 a month**. Going down also lists the weeks to finish first. After: "You're on Standard" and where to find bills.

**F4. Contact sales** (new, sheet). Name and phone filled in, number of vehicles, what they need. **Send**. After: "We have your request. Roam will call you." One open request at a time.

**F5. Bills** (new). Each bill: number, period, amount, Paid, Due or Late. Open one: the sum, Roam's bank details, the reference to use, **Download**. Empty: "No bills yet".

**F6. Look only** (new). One line in the title bar: "Look only". Tapping it says why, with **Choose a package** or **See the bill**. It never pushes the page down. Staff see "Ask your owner".

**F7. Settings → Your platforms** (changed). **Add Rental** opens F3 for that line when the company is on a line package. It keeps today's GCT question: a GCT-registered company still can't turn Rental on.

**F8. Sign-up** (changed). The pick screen adds one line: "30 days free. No card." Shown only while Open for sale is on.

### Installed Fleet app and Roam Driver
F1 without prices, F4, and F6 without its buttons. Roam Driver: no change.

**Needs drawing:** A1, A2, A3, A5, A6 (list, bill, payment), A7, F1 to F6, desktop and phone.

## 8. Data

All in `fleet`, server only, row security on, as the tables there now.

| Table | Change |
|---|---|
| `packages` | + `service_line` (rideshare, rental), `level` (starter, standard, complete, custom, staff), `for_org`. Custom must have `for_org`; only custom and staff may have no line. One live package for each line and level. Names unique inside a line, and inside a company for Custom |
| `package_versions` | + `charged` (vehicle or flat), `reads_min`, `bands` (from, percent less; checked, rising), `months_paid` (10) |
| `company_plan_lines` (new) | plan, line, version, agreed price, agreed smallest bill, next price. One row for each plan and line; no line = whole company. `company_plans` keeps state, dates and who. Its own version and price columns are copied here, readers move over, and the old columns go in a later change |
| `company_plans` | + `paid_by` (month, year), `year_from`, `year_to`, `year_paid_minor` (the month's sum that was paid for), `stops_on` |
| `company_trials` (new) | company (unique), owner's login (unique), line, started, ends |
| `company_month_line_counts` (new) | company, month, line, vehicles |
| `company_more_time` (new) | company, until, why, who |
| `plan_requests` | + kind `custom`, with phone, vehicles, lines, talked to |
| `bills` (new) | number (RF-000001, no gaps), company, what for (month, year), from, to, lines, sum, tax, total, due, state, cancelled why. Unique on company, what for and from, while not cancelled. Locked once made |
| `bill_payments` (new) | bill, amount, date, how, reference, who, cancelled why. Never deleted |
| `plan_settings` | + `selling`, `trial_days` (30), bank details |

- **Functions that read the old version column and must read the lines instead:** `plan_have`, `plan_features`, `plan_losing`, `plan_change_as_if`, `plan_make_happen`, `plan_drop_paid_twice`, `plan_total`, `plan_do_package_save`, `plan_do_company`, every `plan_read_*`, `plan_start_company` and `ai_month_limit`. All change in one migration, so nothing reads half.
- One waiting move holds **all** its lines, so they always move together.
- A live version is locked: new columns get their values as defaults when added, never by an update.
- Bill numbers come from one locked row, in the same step as the bill.
- **Worked out, never stored:** the monthly sum, credit, late, look only. One database function each.
- `fleet.plan_standing(company)` gives: staff, trial, ok, choose soon, look only, and why. The server, jobs and screens all ask it.
- The stored copy used when the answer can't be read holds the standing too. If that is missing, the company is **not** look only.

**Moving over, in order**
1. Add columns and tables. Fleet Ultra becomes level staff. Its company gets one line row covering everything.
2. Starter, Standard and Complete, still unused drafts, become the three Rideshare packages with section 4's contents. Three Rental drafts are added. If any was used or made live by then, the step stops.
3. Extra prices and "charged by vehicle" go in from section 4.
4. Check: every company's features are the same before and after.

## 9. Server

- **Same two doors** (`svc_plan_read`, `svc_plan_command`), same refusal style, same one-time key for each press.
- **New for the owner:** `choose` (level, month or year), `line_add`, `line_remove`, `stop`, `keep`, `contact_sales`. The server takes the company from the sign-in, and refuses a price, a Custom package that isn't theirs, or a closed line. It also refuses if the sum changed since the screen was opened, and sends the new one.
- **New for Roam:** `custom_save`, `more_time`, `bill_pay`, `bill_pay_cancel`, `bill_cancel`, `bills_make`, `selling`. Checked with today's "can change packages" rule, and logged.
- **Reads:** `choices` and `my_bills` for the owner; `bills` for Roam, 50 at a time.
- **The one check** (`plan_gate.ts`) asks the standing after the feature answer. Look only refuses changes with `LOOK_ONLY`, except signing in, `/your-plan/*`, exports, and the addresses that finish weeks begun before (rule 21). Driver work is kept first, as now.
- **Jobs** (`plan_job_on`) skip a look-only company, except the ones already marked "always runs".
- **Each night, Jamaica time:** count vehicles by line on the 1st, end trials, make bills, send reminders. A missed night is caught up the next one.
- **Photo reading:** the limit uses the package's own smallest number, and counts active drivers **plus Rental vehicles**, because a rental company has no drivers.
- **Downloads** use the report maker that exists (PDF).

## 10. Edge cases

| Situation | What happens |
|---|---|
| Pressed twice, or signal dropped | One change, one answer |
| Owner picks while Roam changes the same company | The second is told to refresh |
| A vehicle is added after the 1st | Free until the next 1st |
| No vehicles | The smallest bill, or nothing in a trial |
| Trial company with open weeks picks Starter | It pays for Standard until those weeks close, and is told so first |
| Owner hands the company to someone else | Trial, package and bills stay with the company |
| A new company under the same login | No second trial: they choose first |
| Custom company asks to leave Custom | Contact Roam; staff change it |
| Payment recorded on the wrong bill | Cancel it with a reason; look only follows the new truth |
| Suspended company | Suspended comes first; no bills are made |
| Extra Statements on Rental Starter, then Rideshare is added | It would stop working without Driver pay. F3 says so and offers Complete |
| A vehicle marked as left just before the 1st and brought back after | It counts again at the next 1st. Accepted: the history shows who did it |
| Packages go back to watching while selling | Look only ends; bills carry on |
| The price changed since the page was opened | The new sum is shown, and nothing starts |
| Removing Rental with a car still out | Refused, with the list of open rentals |

## 11. Done tests

**Packages**
1. The company here today has the same features and no bill after the move.
2. Each package holds exactly what section 4 says.
3. A second live Standard for Rideshare is refused.
4. An owner never receives another company's Custom package, on screen or by direct call.
5. Statements works for a Rental-only company on Complete without Driver pay.

**Sums**

6. The three examples in rule 11 come out to the cent.
7. One vehicle in both lines is charged once, at the dearer price.
8. Two lines use one smallest bill.
9. Changing a package's discounts leaves companies already on it alone.

**Trial and picking**

10. A new Rental company starts on Rental Standard for 30 days; a Rideshare one on Rideshare Standard.
11. The same login can't get a second trial.
12. On day 44 nothing is locked. On day 45, with nothing picked, it is look only.
13. Look only: every change address is refused, every list and export opens, a driver's fill is kept, and a week that began before can be finished and its drivers paid.
14. Picking opens everything within a minute, and kept work can go in.
15. Picking sends the sum shown; a changed sum is refused.
16. A manager and a driver can't pick, add a line or see bills, by direct call.
17. Adding Rental changes the lines and the package together; a failure changes neither.
18. Rental can't be removed while a car is out.

**Bills**

19. The nightly run twice makes one bill. Two at once make one bill.
20. Moving from Starter to Standard on 12 January with 5 cars adds (6,000 − 3,000) × 20 ÷ 31 = J$1,935.48.
21. A year at 10 cars on Standard is J$120,000. Two cars later, each month adds 1,800.
22. A year ends: the next bill is for one month.
23. A part payment leaves the rest due; too much shows as credit on the next bill.
24. A bill can't be edited, even directly in the database.
25. 14 days late is look only; recording the payment opens it; cancelling that payment closes it again.
26. Bill numbers have no gaps after a cancelled bill and a failed run.

**Roam and safety**

27. Support, analyst, ops and viewer logins are refused every change here.
28. Contact sales twice makes one request; **Make a custom package** opens filled in.
29. Open for sale can't be turned on with a price, bank details or the "on" switch missing.
30. With it off, a new company starts on Fleet Ultra and sees today's screens.
31. The installed app shows no price, no bill and no way to buy.
32. If the plan can't be read, nobody becomes look only.
33. Closed weeks don't change by a cent.
34. A Starter company with one driver gets 100 photo reads; a Rental company with 10 vehicles and no drivers on Standard gets 2,000.
35. Enterprise and Delivery companies are untouched.
36. Stopping on 12 January keeps everything until 31 January, then look only, and no February bill. **Keep my plan** before then undoes it.
37. A company look only for two months gets no bills for them, and is billed from the day it opens again.
38. Moving down in a paid year waits for the year's end, with no money lost.
39. Changing only the list of lines is refused from Fleet Admin, Dominion and by adding Rental, for a company on a line package.
40. The plan address the installed app uses sends no price, even to an old app, and never lists another line's package.
41. Cancelling a paid bill leaves its money as credit, once.
42. A company that starts mid-month is billed for the vehicles it has that day, not 0.
43. Every new screen passes on iPhone 16, iPad Air and desktop, with its loading, empty, error and no-signal states.

## 12. Build order

1. **Packages by line** in the database and Fleet Admin: A1, A2, A4, the sums. Customers see nothing new (tests 1 to 9, 27, 33 to 35, 39).
2. **Custom and Contact sales:** A3, A5, F4 (4, 28).
3. **Trial, picking, look only:** F1 to F3, F6 to F8 (10 to 18, 31, 32, 36, 40).
4. **Bills:** A6, A7, F5, nightly run (19 to 26, 29, 30, 37, 38, 41, 42).
5. **Open for sale,** once the owner has shown the prices to about 10 fleet owners. Needs the new Roam Driver app on drivers' phones, and packages switched from watching to on.

Each part goes through the test copy and a code review before it goes live. Test 43 is for every part.

## 13. Findings

1. **Rental companies would run out of photo reads,** because reads are counted by driver. Fix: count Rental vehicles too.
2. **Four features are charged by company today** (Inventory, Bank & Cards, Statements, Emailed reports), but the drawing charges by vehicle. Fix: change them in step 3 of moving over.
3. **A vehicle can be marked for two lines,** and Add vehicle ticks every line the company has. Fix: charge once (rule 3), and Add vehicle ticks only the main line.
4. **Fleet Admin can change a company's lines without its package.** Fix: rule 5.
5. **The drawing's extras say "two of them on Starter cost more than Standard".** Checked: 600 + 700 is more than 1,200, and 750 + 700 too. Keep.
6. **Automatic card charging isn't proven.** WiPay's documents describe saved cards, but whether Jamaica accounts can use them isn't confirmed. Fix: bank transfer first.
7. **The code still has the unused Delivery payment with demo mode.** Fix: remove it in part 4, before real bills exist.

8. **A new company's first count would be 0,** because the hourly job counts it before it has added a car (`plan_hourly`). Fix: rule 6.
9. **Five places change a company's lines** (`applyOrgServiceLines` in Fleet Admin, Dominion, Rental and the old checkout, and sign-up). Fix: rule 5.
10. **The smallest photo allowance is fixed at 500 in Dominion** (`ai_month_limit`), so Starter's 100 would do nothing. Fix: the package's own number is used when it has one.

### Attacked on 1 Jan 2027 by its own writer: 16 problems, 15 fixed, 1 accepted
Not a fresh pair of eyes. **A separate checker still has to do this before part 1 is built,** because the plan is about money.

| Problem | Result |
|---|---|
| No way for an owner to stop | Fixed: rules 23a, 23b |
| Bills kept coming while look only | Fixed: rule 31 |
| Look only could stop a driver's open week from being closed and paid | Fixed: rule 21 |
| Old phone apps would show prices | Fixed: rule 38 |
| Moving down in a paid year lost money | Fixed: rule 27 |
| A late picker might be billed for days before they picked | Fixed: rule 18 |
| Lines could be changed without the package | Fixed: rule 5 |
| First bill could count 0 vehicles | Fixed: rule 6 |
| Cancelled bills and payments could lose or double credit | Fixed: rule 32 |
| Going back to watching was not covered | Fixed: rule 23 |
| Turning selling off was not covered | Fixed: rule 36 |
| Many functions read one version only | Fixed: listed in section 8 |
| Live versions are locked, so a normal update would fail | Fixed: section 8 |
| Adding Rental would skip its GCT question | Fixed: F7 |
| Adding a line could quietly stop an extra | Fixed: section 10 |
| Vehicles hidden for the 1st | Accepted: small, and the history shows it |

Sources for rule 38: [Google Play payments](https://support.google.com/googleplay/android-developer/answer/10281818), [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/). For finding 6: [WiPay documents](https://docs.wipayfinancial.com/wapi).
