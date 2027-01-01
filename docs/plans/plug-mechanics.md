# Roam Plug Mechanics: the plan

## Where we stopped

- **31 Dec 2026, Rev 2.** DSH's second opinion ([report](plug-mechanics-second-opinion.md)) checked against the code and worked in: §12b. Worktree `C:/Roam/goride-plug-mechanics`, branch `plug-mechanics`.
- **LIVE on the web 31 Dec 2026** (owner: "go live"), DeekiiiiiiiT/Goride#314: privacy page and Terms (now on roamnexus.app, where roamenterprise.co forwards), 5 migrations, server, Partners web, Roam Plug Admin. Live matched the tested copy, 580 of 580 functions, tables and timers. Results: §11b.
- **Checked on a real phone 31 Dec** (Xiaomi, Android 15, test apps, made-up shops): every Roam Plug and Partners phone check, 2 to 3 seconds from Google to an alert on a closed app. Found and fixed: a garage without parts, and staff, were never asked to turn on alerts for new orders; Reorder alerts and New orders each look at their own Android switch now; never 31 minutes left of 30.
- **Next:** the owner uploads Roam Plug 12 (1.0.11) and Partners 3 (1.0.2) to Play, in place of 11 and 2. Not tried: the order email in a real inbox. The lawyer reads the Terms.
- **Going live, in this order** (each step works with the ones before it, and with the apps people have now):
  1. Fetch and merge main. Compare every copied function with live again (31 Dec: 28 of 29 matched, `explorer.health` was behind and is fixed).
  2. The privacy page (Enterprise, deployed by hand) and the terms (`apps/nexus/site/legal.mjs`). The terms' Mechanics words are for the lawyer to read.
  3. The 5 migrations `20261231170736` to `20261231201548`, in order, each with its logbook line in the pasted copy only.
  4. Server functions `partners`, `explorer`, `platform-catalog`.
  5. Partners on the web and Roam Plug Admin.
  6. New phone builds: Roam Plug, and Partners (`partners.jobs_app()` is 2, so its first upload with orders is build 2 or later). Play's Data safety answers change for Roam Plug: `docs/store/plug/listing.md`.
  7. The website's words (`apps/plug/site`), last.
- **To hold it back:** Roam Plug Admin → Settings → Mechanics off. No new orders; a car already at a shop goes on to paid.
- What the build does differently from the text below: a service's picture is chosen in the app, not a column (§7.1). Closed days count for asks to hold too. A changed time needs 60 minutes' notice. Roam can hold a shop's orders off so the shop can't turn them on. A service in the car's history always keeps the money it was paid in, because a person's country moves with them.
- Size: **Full** (permissions, personal data, prices, and tables that already hold data).
- Looks: Roam Plug = Transit signs. Partners = Holo Parts Vault. Roam Plug Admin = Control Tower. No new theme.
- We are still building: nothing here waits for a real mechanic shop.

---

## 1. Goal

**A person orders a car service in Roam Plug, a mechanic shop gets it, and nobody pays for work they didn't agree to.**

- **Who it's for:** anyone in Roam Plug with a car that needs work; owners, managers and mechanics of garages and tyre shops.
- **What it removes:** driving around asking for prices, waiting on calls, and a bill at the end nobody agreed to.
- **How we know it worked:**
  - From Home, ordering an oil change with a saved car takes 6 taps or fewer.
  - A shop answers in one tap from the alert's page.
  - Every order ends in a clear state. None hangs.
  - No bill is ever higher than what the customer agreed to in the app.
  - A finished job is in the car's history without anyone typing it.

**Owner's words (31 Dec 2026):** "similar to my roam rush and partner restaurant app, but for mechanics, where a person literally orders the service from roam plug and it gets sent to the mechanic shop."

**The one big difference from Rush:** a meal has a price before it's made. A repair often doesn't. So one order can hold two things:

| | Set price | Look first |
|---|---|---|
| Example | Oil change, tyre repair, wheel balancing | "My brakes squeak" |
| Price | Known before ordering | The shop looks at the car, then sends prices |
| Customer agrees | By ordering | By ticking jobs on the shop's list |

## 2. Today (checked 31 Dec 2026: the code, and live read-only)

| # | Fact | Where | What it means |
|---|---|---|---|
| 1 | Partners is one app, one login per business, with a sections list. Mechanics is there as "Coming soon", and the database refuses to turn it on | `partners.business_section`, constraint `business_section_coming_soon`; `apps/partners/src/screens/join.tsx` `SECTIONS` | We drop the rule for mechanics only |
| 2 | Joining always turns Auto parts on. Nothing asks what the business does | `partners.join_business`; `join.tsx` step 3 | A mechanic would get a parts store |
| 3 | A partner shop always becomes a `parts_store` on the map | `partners.admin_check_shop`, `partners.places_near` | A garage would show as a parts store |
| 4 | Roam Plug opens every partner shop on the "In stock" page | `sync_place` writes `{"partnerShop": true}`; `Place.tsx` → `Shop.tsx` | A garage would show an empty stock list, also in app versions people already have |
| 5 | Asking a shop to hold a part works end to end: ask, 30 minutes, yes or no, alerts both ways, details erased, asking turns off after 3 without an answer | `20261227032207_plug_hold_asks.sql`; `supabase/functions/explorer/holds.ts`; `Holds.tsx` | The pattern for orders. We copy the pattern, not the table |
| 6 | That code tells the shop by **email only**. Partners can send phone alerts, but today only the morning one, only to owners and managers who turned it on, and only on the "reorder" alert channel | `/jobs/hold-asks`, `/jobs/morning-push` in `partners/app.ts`; `sendPush` in `partners/index.ts`; `partners.phone` | Orders need alerts to every member, on their own channel. The sending part is reused |
| 7 | Roam Fleet already approves a shop's prices line by line | [service-work-orders-plan.md](../service-work-orders-plan.md) | Same idea, different owner of the data. Nothing shared |
| 8 | A car's services are in `explorer.service_log`: jobs (codes), name, cost, shop, odometer, and `sent_key` that stops doubles | `20261225220926_plug_me_and_vehicle.sql` §6; `my_vehicle.ts` | A finished order writes one row, with the order's own id as `sent_key` |
| 9 | The Mechanic button on Home, the service plan and Help all open Nearby filtered to mechanics. **There are none on live**: no mechanic, tyre shop, parts store or roadside place | `homeStore.ts`, `Service.tsx`, `Help.tsx`; live | The way in is there and leads nowhere today |
| 10 | People have one vehicle each, added by scanning two papers | Plug rule | Ordering must not need that. A person can say which car it is |
| 11 | Suspended people and switched-off sections are stopped before any change | `suspended.ts`, `switched_off.ts` | New calls join both lists |
| 12 | Photos: hidden details (place, time) are taken off JPG, PNG, WebP and iPhone photos, then kept in private storage with 10-minute links | `clean_photo.ts`, `explorer_photo_storage.ts` | Reused for problem photos |
| 13 | Roam Plug Admin already hides Stock when a business has no Auto parts, and has Mechanics marked not ready | `apps/plug/src/admin/pages/business.tsx`, `lib/format.ts` `KINDS` | Turned on, plus its own tab |
| 14 | The live website and the Partners app both list Mechanics as "Coming soon" | [plug-website.md](plug-website.md) | Changed on go-live day |
| 15 | On live: 5 Roam Plug accounts, 2 vehicles, 1 closed test business | live | No real data to move |

**From the GitHub repos the owner sent: ideas only, no code.** carcareco and ark-core are AGPL (using their code could force us to open ours). Mechanic-Shop and illocean have no licence. The rest are built with other technology. Taken as ideas:
- ark-core: jobs in lanes; each found job says how urgent it is; a photo as proof; the customer's yes is recorded.
- Mechanic-Shop: a price is locked when the job is agreed.
- illocean: a list of services with prices.

## 3. Scope

**Core loop:** customer picks a service or describes a problem → picks a shop and a time → the shop says yes → the car arrives → the shop sends prices for anything not agreed → the customer ticks → work → ready → paid at the shop → it's in the car's history.

| | What |
|---|---|
| **P0 (this build)** | Business says what it does (parts, mechanic, or both). Roam checks a mechanic before it shows. Services with set prices by car size, or "look first" with a checking fee. Browsing services and shops without an account. Ordering, one shop per order, up to 5 services and one problem with photos. Shop's yes, no, another time. Phone alerts and email to the shop. Jobs board. Car arrived, prices, customer ticks, working, ready, paid. Extra work needs a new yes. Cancel, didn't come, change time. "Something's wrong" to Roam. Car history filled in. Admin: check mechanics, see orders without personal details, handle complaints, off switch |
| **P1** | Reviews from people whose job is done. Walk-in jobs (customers not from Roam Plug), which is what makes this the shop's whole job book. Taking parts for a job from the shop's own Roam stock. Who is working on which job. Printed or WhatsApp bill. Video of a problem. Prices you type once and reuse. Warranty on a job. Book again. A Dominion or Admin page to edit Roam's list of services |
| **Later (own plans)** | Paying in the app, deposits, and Roam's cut. Mechanics who come to you. Towing. Roam Fleet sending work orders to these shops. Chat. Car wash and other Facilities |

**Out of scope, on purpose:**
- **Roam takes no money and charges no commission in this build.** The customer pays the shop. Each order keeps its final bill, so a cut can be worked out later. (The owner's 15% was set for parts. No rate is set for mechanics, and none is needed to build this.)
- No GCT invoice. The bill in the app is a record of what was agreed. The shop gives its own receipt.
- No labour-time guides, no repair instructions.
- Roam Fleet, Roam Driver and Dominion's screens don't change.

## 4. Who can do what

| Action | No account | Customer | Staff | Manager | Owner | Roam staff (Admin) | Roam viewer |
|---|---|---|---|---|---|---|---|
| See services, shops, prices | yes | yes | yes | yes | yes | yes | yes |
| Order | signs in, then the filled order is back | yes | no | no | no | no | no |
| See an order | no | own only | own business | own business | own business | yes, **no name, phone, plate, words or photos**, unless there's a complaint (R49) | same as staff |
| Cancel before the car is at the shop | no | own | no | yes | yes | no | no |
| Yes, no, another time, arrived, prices, working, ready, paid | no | no | yes | yes | yes | no | no |
| Tick prices | no | own | **never** | **never** | **never** | **never** | no |
| Change services and prices; turn orders on or off | no | no | no | yes | yes | can turn orders off or on, with a reason | no |
| Turn a section on or off | no | no | no | no | yes | approves Mechanics | no |
| Totals of finished jobs | no | no | no | yes | yes | numbers only | numbers only |
| Handle a complaint | no | makes one | sees nothing | sees that there is one | same | yes | reads |

- **A person can't order from a business they belong to.** It stops made-up orders.
- A **suspended business** looks, and can only finish cars already inside (§10). A **suspended person** can't order, but still sees, cancels, ticks prices for a car already at a shop, and complains.
- One business never sees another's orders. A wrong id gives 404, never "not allowed".

## 5. An order's life

**States kept in the database:**

| State | The customer sees | The shop sees | Goes to |
|---|---|---|---|
| `asked` | Waiting for the shop, minutes left | New | `accepted`, `offered`, `refused`, `cancelled`, `no_answer`, `shop_left` |
| `offered` | The shop has another time | Waiting for them | `accepted`, `cancelled` (also when they say no to it), `no_reply`, `shop_left` |
| `accepted` | See you Tue 5 Jan, 9:00 am | Coming | `at_shop`, `cancelled`, `shop_cancelled`, `no_show`, `shop_left` |
| `at_shop` | Your car is at the shop | At the shop | `working`, `ready`, `taken_back`, `closed_quietly` |
| `working` | They're working on it | Working | `ready`, `taken_back`, `closed_quietly` |
| `ready` | Your car is ready, with the bill | Ready | `done`, `working`, `closed_quietly` |
| `done` | Done, with the bill | Done | – |

**Endings:** `done`, `refused`, `cancelled`, `shop_cancelled`, `no_answer`, `no_reply`, `no_show`, `shop_left`, `taken_back`, `closed_quietly`.

**Three things are worked out, never kept as a state:**
- "**Your OK is needed**" = there's an open price list (§7, `job_quote`).
- "**The shop didn't answer**" = the clock passed `answer_by`. True to the second. The timer job only tidies up after it.
- "**A new time is offered**" on an `accepted` order = there's an open offer (R25). The order stays `accepted` at the old time.

```
asked ──yes──> accepted ──car arrived──> at_shop ──start──> working ──> ready ──paid──> done
  │  └─another time─> offered ─yes─┘        │  ▲                ▲         │
  │                                         prices / ticks (any time from at_shop to working)
  └─no / cancelled / no answer
```

## 6. Rules

### Businesses and shops
- **R1.** A business does **Auto parts, Mechanics, or both**. The owner keeps at least one on. **On** is what the owner wants; it **works** only once Roam approved it. Facilities and Online services stay "Coming soon".
- **R2.** Turning Mechanics on needs Roam's yes, also for a business approved as a parts store. Until then its owner can set everything up, and nothing shows in Roam Plug. **Roam can refuse it, with a reason.** The owner sees the reason, fixes it and taps **Ask again**. A business that asked only for Mechanics stays "waiting" meanwhile: nothing is lost and nothing is public. Approving a waiting business and its section is one tap.
- **R3.** A shop can take orders when **all** of these are true: business approved, Mechanics approved, shop on Roam Plug and checked, a checked photo of the shop front, opening hours set, a phone number, at least one service on, and Orders on. Partners shows this as a checklist with what's missing.
- **R4.** On the map: Mechanics on = `mechanic_garage`. Auto parts only = `parts_store`, as today. Both = `mechanic_garage` that also has `auto_parts`, so it shows under Mechanic and under Parts store. That needs a real `places.place_facility` row of `auto_parts`: the map's filters don't look at a place's attributes. It's added and removed with the section.
- **R5.** Mechanics can't be turned off while an order is open. Auto parts can't be turned off while a part is held or asked for. Turning it off keeps the stock, hidden, and stops its emails and alerts.
- **R6.** Three orders in a row with no answer turn Orders off for that shop. The owner is told by email and phone alert, with how to turn it on. A yes, a no or another time starts the count again.

### Services and prices
- **R7. Shops pick from Roam's list**, they don't invent names. It keeps the words plain, lets a customer compare shops, and lets a job land in the right place in the car's history. The list is in §7.1.
- **R8.** Each service at a shop is **Set price** or **Look first**.
  - Set price: one price, or a price for each size: **Car**, **SUV or van**, **Pickup or bus**. An empty size means "we don't do that size".
  - Look first: no price shown, except the checking fee.
- **R9. Every price is the full price the customer pays, tax included.** The price box says so.
- **R10.** Each set price says one of: **Parts included** · **Work only, you bring the part** · **No part needed**. A shop can add up to 80 letters, e.g. "4 litres, 5W-30". That line is checked for phone numbers and links, which are refused.
- **R11. "Something's wrong"** is always available at a shop that has it on. It has one **checking fee** for the shop (0 is allowed and shows as "Free check"), and one switch: **Take the fee off if we fix the problem**. (The fee pays for looking at the problem. An oil change on the same order doesn't take it off.)
- **R12.** Changing a price never touches an order already sent.

### Ordering
- **R13.** One order = one shop, one car, up to **5** services, and at most one problem. At least one of either.
- **R14. The car:** the saved one fills in by itself. Or **Another car**: make, model, year from the list, and size (the person picks it: the car list doesn't hold a size). The saved car's size comes from the body type on its papers, and can be changed. When the body type isn't one we know, nothing is picked and they pick it. Plate optional. A typed car is kept with this order only and never added to the garage.
- **R15. The problem:** where (Engine · Brakes · Tyres · Steering · Lights and electrics · A/C · Gearbox · A leak · Warning light · Won't start · A noise · Something else), 5 to 500 letters, up to 4 photos, and **Can it drive?** Yes or No. On No: "This shop can't collect your car", with a button to Help → Tow. They can still order.
- **R16. The time** is an arrival time on the hour, in the shop's own opening hours and clock, up to 14 days ahead, ending 1 hour before closing. The first one offered is never before the shop's time to answer is up. **The first free time is already picked.**
- **R16b. Room at the shop.** The shop sets **Cars an hour**, 1 to 20, starting at 2. Orders asked, offered or accepted for that hour count. A full hour isn't offered. The shop can go over its own number when it offers a time, after a warning. **Closed days**: up to 60 dates the shop picks. No times on them, and they don't count as opening time in R17.
- **R17. The shop has 30 minutes of its own opening time to answer.** Sent at 7:50 pm to a shop that closes at 8 and opens at 8: until 8:20 am. A closed shop can be ordered from. The page says when it will answer.
- **R18.** If a price changed since the page opened, nothing is sent: both prices show, and the customer sends again.
- **R19. Name and phone:** the name comes from the account, the phone number is what was typed last on this phone (kept on the phone only, cleared on sign-out), checked by the shop's country. **The shop sees the first name only until it says yes.** Then the full name, phone and plate.
- **R20.** Limits for one person: 3 open orders, 1 open order for the same car at the same shop (a typed car counts as the same by plate, or by make, model and year without one), 5 new orders in 24 hours. For one shop: 50 waiting.
- **R21.** A repeat of the same tap (bad signal, double tap) makes one order.

### The shop's answer
- **R22. Yes** accepts the time asked for. **Another time** offers one other time, at least 1 hour away. The customer says **yes**, or **no**, which ends the order. They have until 2 hours before the offered time or 24 hours, whichever comes first, but never less than 30 minutes. No reply: it ends, both are told.
- **R23. No** has a reason from a list: Fully booked · Don't have the part · Can't do this job · Don't work on this car. No free words.
- **R24.** After a no (from either side), no answer, no reply or a shop cancelling: **Try another shop** opens the shop list with the same order filled in, that shop left out.
- **R25. Changing the time after a yes:** either side offers a new one, until 1 hour before the time that stands. The other side gets **yes** and **no** buttons. A no, or no reply, drops only the offer: the old time stands. Same deadline as R22, counted from the earlier of the two times. One open offer at a time. Checking the car in or cancelling drops it.
- **R26. Cancelling:** the customer, free, any time before the car is at the shop. The shop (manager or owner) after a yes, with a reason: Part didn't come · Mechanic is out · Shop is closed that day · Something else.
- **R27. Didn't come:** the shop can mark it from 1 hour after the time. If nobody does anything, the order closes as didn't come when the shop closes on its next open day.
- **R27b. A car at the shop never leaves an order hanging.**
  - The customer has **I have my car back** from check-in on. At Ready it finishes the order as done, paid "not said". Before Ready it ends as `taken_back`, with no bill. The shop is told.
  - Nothing happened on it for 3 days: the shop is reminded, then every week. On day 7, and every 2 weeks after: the customer is asked "Is your car still at the shop?"
  - Before Ready, nothing at all for 60 days: `closed_quietly` (at Ready it is 30 days, R39). Repairs can wait weeks for a part, so nothing ends sooner by itself.
  - Roam suspends the shop: everyone with a car there is told to call and collect it. Roam can also close the order from a complaint.

### Prices, the customer's yes, and the bill
- **R28. Only agreed jobs may be done, and only the customer can agree**, in the app, signed in. Staff can't tick for them, and there's no "they said yes on the phone".
- **R29.** A **price list** has 1 to 12 jobs. A job needs only three things: what kind (from Roam's list), what will be done (3 to 120 letters, filled in with the kind's name) and **one price**. The rest is optional: split into parts and work, part is New · Used · Rebuilt · You bring it, how urgent (**Unsafe to drive** · **Soon** · **Can wait**, starts at Soon), up to 3 photos. A busy shop can send a price in about 15 seconds.
- **R30.** The customer ticks **whole jobs**, never a part without its work. All start unticked. Unsafe ones come first.
- **R31.** One open price list for an order at a time. The shop can take it back while it's unanswered. A changed list is a new one.
- **R32.** Sending an answer locks the jobs and prices. An answer to a list the shop took back is refused and the new one shows. **Ready, and every ending, ends an open list** in the same step. A later tick gets "This price list ended when the car was marked ready". No new list until **Not ready yet**.
- **R33. More work found later:** a new list, any time before Ready. Work already agreed goes on meanwhile.
- **R34. A different price for something already agreed** goes on a list as "J$9,500 instead of J$8,000". Yes = the new price. No = the old job **still stands at the old price**, and the shop either does it or marks it not done.
- **R35.** The customer can say no to everything. That closes **only that list**. The order stays where it is, and the shop finishes and marks what was agreed before.
- **R36. The bill** is made when the shop taps Ready:
  ```
  jobs agreed and marked done (parts + work of each)
  + checking fee, unless "Take the fee off if we fix the problem" was on when ordered
    and at least one job from a price list was done
  = bill
  ```
  - The shop can mark an agreed job **not done** or lower it. Reasons: Not needed after checking · Customer said to leave it · Couldn't get the part · Ran out of time. The customer sees the reason with the bill. It can **never** raise or add. More money always means a price list.
  - So: bill ≤ agreed. The server adds up the bill, no app ever sends it, and the database refuses to save one that isn't **exactly** this sum (a check when the change is saved, on the order and its lines).
  - `agreed` = every job agreed + the checking fee. An old job replaced by a yes to "instead of" stops counting. A set-price job is one line with one price, not split.
  - Amounts keep 2 decimals and are added by the server, never by the phone.
- **R37.** The bill is frozen at Ready. **Not ready yet** takes it back to Working, before it's paid only.
- **R38. Paid and collected** asks how: Cash · Card · Transfer · Not paid. ("Not said" when the customer closed it, R27b.) It's the shop's own record. Roam doesn't touch the money.
- **R39.** An order at Ready for 30 days closes quietly: "Closed, not confirmed". The shop is reminded on days 2, 7 and 21. It counts in no totals and doesn't go into the car's history.

### Alerts
- **R40. To the customer** (Alerts, and a phone alert if they allowed them; no switch, as they asked for it): yes, no, another time, no answer, shop cancelled, 2 hours before the time, car checked in, **your OK is needed**, ready, closed, and "Is your car still at the shop?"
- **R41. To the shop:** a phone alert to **every** active member with the app, and an email to owners and managers: new order, 10 minutes left to answer, the customer's answer to prices, new time, cancelled. An alert or email names the service and the time. **Never** the customer's name, phone, plate, words or photos. **Phone alerts go only to app versions that have Jobs** (`partners.phone.app_version`), so none opens a page that isn't there. An older app gets the email. Partners says so on Home when nobody at the shop has a phone that gets alerts.
- **R42.** A price list nobody answered: reminded after 1 hour, then at 9 am the next day, then no more. The shop's page shows Call.
- **R43.** Alerts go out **at once**, when the change is saved. The 5-minute timer only tries again what failed: after 2, 4, 8 and 16 minutes, then it's marked failed and counted on Admin's Health page. A failed alert never undoes what happened, and the page always shows the truth.

### Personal details
- **R44.** The customer's name, phone, plate, **problem text** and problem photos, and the shop's photos of the car, are erased:
  - when an order ends without the car reaching the shop: **in the same step as the ending**, and the photos can't be opened from then on. The timer only catches what was missed;
  - 30 days after `done`, `taken_back` or `closed_quietly` (so a shop can still reach someone about the job);
  - photo files, by the nightly clean-up after.
  - An open complaint keeps them until 30 days after it's closed.
- **R45.** What stays: the car's make, model and year, the jobs **with the shop's own description of each** (part of the bill), prices, times and how it ended. The customer sees their own for as long as they have the account.
- **R46.** The chassis number, papers, fuel, and other services are **never** given to a shop. The odometer isn't either; the shop can type it at check-in.
- **R47. Deleting the account** is refused while the car is at a shop: "Do you have your car back?", with the **I have my car back** button right there, so nobody is ever stuck. Otherwise open orders are cancelled first, everything in R44 is erased, and the order stays without a person. An open complaint is closed as "Withdrawn"; the page says so before they delete. "Download my data" includes orders.
- **R48.** A business that closes: open orders not yet at the shop end and people are told. It can't close while a car is there. The 12-month clean-up deletes its services, and its orders that have no person any more. An order that a customer can still see stays, with the shop's name as text and nothing else about the shop. It goes when they delete their account.

### When something goes wrong
- **R49. "Something's wrong"** on an order, from check-in until 30 days after done: Charged more than agreed · Work not done · Car damaged · Not safe · Rude or unfair · Something else, plus 500 letters. The page says: "Roam will see this order, your number and your photos." From then on Admin sees them, and each look is logged.
- **R50.** Roam can: write a note for itself, turn the shop's orders off, suspend the business, close the order (R27b), and close the complaint with an outcome: Sorted between them · Shop at fault · Not the shop's fault · Can't tell · Withdrawn. Roam doesn't refund, because Roam never held the money. The customer is told it was looked at.

### The car's history
- **R51.** When an order with the **saved** car is done, one service is added to that car: the codes of the jobs done, the shop's name, the bill, the day, and the odometer if given. Never twice (`sent_key` = the order's id). It's shown with "From your order". If the car was removed meanwhile, nothing is added. It's written in the same step as the ending. A service with no history code is saved by its name (`other`), like any other.
  - A row holds at most 12 codes today. That goes to **40**, in the table and in `readService`: more than every code there is.
  - The row keeps **which money** it was paid in. History shows that sign. A bill in other money than the person's own isn't added into their month totals.
- **R52.** The odometer is used only if it isn't lower than the last reading and at most 100,000 km above it. Otherwise the service is saved without it.
- **R53.** The customer can change or delete that service in their history like any other. The order itself doesn't change.

## 7. Data

One migration for slice 1, one each for slices 2 to 5. All tables in `partners`: row security on, **no** direct access (not even `service_role`), only the functions. The same way as `partners.hold_ask`.

### 7.1 Roam's list of services: `partners.service_kind`
Filled by the migration. `code` (key), `name`, `icon`, `group_name`, `log_codes text[]` (what goes in the car's history), `can_set_price`, `sort`, `is_on`.

| Name | History codes | | Name | History codes |
|---|---|---|---|---|
| Oil and filter change | `oil`, `oil_filter` | | Battery change | `battery` |
| Tyre repair | `puncture_repair` | | Coolant change | `coolant_flush` |
| Fit new tyres | `tires` | | Gearbox oil change | `transmission` |
| Rotate tyres | `rotate_tires` | | Spark plugs | `spark_plugs` |
| Wheel balancing | `wheel_balancing` | | Belts | `belt` |
| Wheel alignment | `other` + name | | Suspension | `suspension` |
| Brakes | `brakes` | | A/C gas | `ac_recharge` |
| Brake fluid | `brake_fluid` | | Computer check | `inspection_diagnostic_fee` |
| Air filter | `air_filter` | | Check a car before you buy | `other` + name |
| Cabin filter | `cabin_filter` | | Lights and wipers | `lights`, `wipers` |

Plus, only for a shop's price list: **Engine**, **Steering**, **Electrics**, **Exhaust**, **Leak**, **Other work** (history: `other` + the shop's words; several are joined, cut at 60 letters).

### 7.2 New tables

| Table | Holds | Rules the database keeps |
|---|---|---|
| `shop_service` | shop, business, `service_kind`, `mode` (set, look), prices for `car`, `suv`, `pickup`, `parts` (included, bring, none), `note`, `is_on` | one row per shop and kind; `set` has 1 price or more; `look` has none; prices 0 to 9,999,999.99 |
| `job_order` | `code` (6 digits, shown as "Order 482 113"), business, shop, `shop_name`, `country`, `user_id`, `state`, car (`vehicle_id`, make, model, year, size, plate, `car_key`), problem (`area`, `words`, `can_drive`), `come_at`, `answer_by`, `offer_at`, `offer_by` (shop, customer), `offer_until`, name, phone, `fee_jmd`, `fee_off_if_fixed`, `agreed_jmd`, `bill_jmd`, `paid_how`, `odometer_km`, reasons, a time for each step, `moved_at` (last time anything happened), who did it, `details_erased_at` | details in R44 are empty once erased; `bill` only from Ready, `<= agreed`, and exactly R36's sum; the reason goes with the ending; `code` unique in a business (another is drawn on a clash); one open order for a person, `car_key` and shop (partial unique index; `car_key` is never empty) |
| `job_quote` | order, `no` (1, 2, 3…), `state` (open, answered, taken_back, ended), sent and answered times, by whom | one `open` for an order (partial unique index) |
| `job_line` | order, `quote_id` (empty = agreed when ordering), kind, words, `total_jmd`, `parts_jmd` and `labour_jmd` (both or neither), `part_condition`, `urgency`, `replaces_line_id`, `answer` (waiting, yes, no), `done` (yes, no), `not_done_why`, `billed_jmd` | parts + labour = total when split; `billed <= total`; `done = yes` only with `answer = yes`; a line without a quote is always `yes`; an answered line never changes its price |
| `job_photo` | order or quote line, who put it there (customer, shop), storage key, size, `state` (loading, kept) | up to 4 for a problem, 3 for a line; not tied to an order yet = deleted after 24 hours |
| `job_event` | order, what happened, who (customer, shop member, Roam, clock), when | only added to, never changed. The page's history comes from here. No personal details in it |
| `job_notice` | who still has to be told: person, channel (plug, phone, email), kind, tries, next try | as `ask_notice`; one of each kind for an event and a person. Sent by a trigger as soon as it's added; taken 25 at a time with `for update skip locked` |
| `job_report` | complaint: order, reason, words, state, outcome, Roam's note, who closed it | one open for an order |

**Money** is `numeric(12,2)` in the shop's country's money, columns end in `_jmd` as in every Partners table (a known name, not a limit: the sign comes from the country).

### 7.3 Changed

| What | Change |
|---|---|
| `partners.business_section` | the "coming soon" rule lets `mechanics` through too; new `approved_at`, `approved_by`. new `refused_at`, `refused_why`. **Only `auto_parts` rows that are on** in approved businesses get their business's date. Every business already has a `mechanics` row, and those stay not approved |
| `partners.location` | `orders_on` (starts off), `orders_since`, `orders_off_at`, `check_fee_jmd`, `fee_off_if_fixed`, `takes_problems`, `cars_an_hour`, `closed_days` |
| `partners.join_business`, `get_business`, `edit_business`, `close_business`, `home_tiles`, `clean_business`, `admin_check_shop`, `places_near`, `sync_place`, `plug_json`, the approve call, the morning email and alert lists | know about sections (R1 to R5, R48). **Each copied from its newest version on live**, not from the file that first made it |
| `partners.on_plug_shop` | stays for parts and also asks for Auto parts to be on. A new view `on_plug_garage` for mechanics |
| `places.place` for partner shops | `attributes`: `partnerShop` **only when Auto parts is on**, and a new `partnerGarage` |
| `places.place_facility` | `source` also takes `plug_partners`, for R4's row |
| `explorer.service_log` | up to 40 codes; new `money` (empty = the person's own) |
| `explorer.notification` | `kind` also takes `orders` |
| `platform.account_deletion_check` | R47 |
| `platform_feature_flags` | new `plug.mechanics`, on |
| `explorer.profile` | a trigger like `forget_customer`, before an account goes |

- **Locks, always in this order:** business, shop, order, price list, line. Never a stock row. Placing, yes and offers lock the shop, so two can't take the last free place in an hour.
- **New timer job** `partners-orders`, every 5 minutes: no answer, no reply, didn't come, reminders, closing quietly, erasing what was missed, and trying failed alerts again. It never calls the server when nothing is waiting, as `partners-hold-asks` does today, so it can go live before the server does. Add it to `scripts/lib/testcopyJobs.mjs`, so the test copy never calls live.
- **Indexes** for: a person's orders, newest first; a shop's open orders by time; waiting by `answer_by`; notices due; details due for erasing; finished by shop and day.
- **Old app versions** (finding 4): a mechanic-only shop has no `partnerShop`, so an old Roam Plug shows the plain place page with Call and Directions. A shop with both opens its stock, as today.

## 8. Server

Every change carries the request's own key, so a repeat does it once. Two people at once: the first counts, the second is told what happened. Errors: 401 signed out, 403 off or suspended, 404 not yours or not there, 409 with a code, 422 with the box that's wrong, 429 too many, 503 try again.

**Anyone (`platform-catalog`, own limit, kept 60 seconds):**

| Call | Gives |
|---|---|
| `GET /mechanics/services` | Roam's list, only those at least one shop can be ordered for |
| `GET /mechanics/shops?services=&problem=&size=&lat=&lng=&sort=near\|price&after=` | Shops that do **all** of it, 20 at a time: name, photo, distance, open or not, total or "price after a look", fee, first time. The position is rounded to about 100 m and never kept |
| `GET /shops/:place/services` | One shop: services, prices, fee, hours, whether it takes orders and why not |
| `GET /shops/:place/times?day=` | Arrival times for a day |

**Customer (`explorer`, new file `orders.ts`):**

| Call | Does | 409 codes |
|---|---|---|
| `POST /order-photos` | One photo, 1.5 MB at most (checked by the server), cleaned, kept private. Gives an id. 40 tries an hour and 12 photos waiting for an order, for each person | – |
| `POST /orders` | Place it | `not_taking`, `time_gone`, `price_changed`, `already_open`, `too_many_open`, `too_many_today`, `shop_busy`, `own_business`, `service_gone` |
| `GET /orders`, `GET /orders/:id` | Own only. Photos as 10-minute links | – |
| `POST /orders/:id/cancel` | R26 | `too_late` |
| `POST /orders/:id/have-car` | R27b | `not_there` |
| `POST /orders/:id/time` | `{ offer }`, or `{ answer: yes\|no }` to the shop's offer | `time_gone`, `offer_gone`, `too_late` |
| `POST /orders/:id/prices/:quote` | `{ yes: [line ids], total }`. The total shown on the phone must equal the server's, or nothing is saved | `list_changed`, `answered`, `list_ended`, `total_wrong` |
| `POST /orders/:id/report` | R49 | `already_open` |

**Shop (`partners`):**

| Call | Who | Does |
|---|---|---|
| `PUT /b/:business/sections/:section` | owner | On or off, or ask again (R1, R2, R5) |
| `GET /b/:business/shops/:id/services` | member | All kinds, with this shop's settings, and the R3 checklist |
| `PUT /b/:business/shops/:id/services` | manager | Save one or more |
| `PUT /b/:business/shops/:id/orders` | manager | Orders on or off, problems on or off, fee, cars an hour, closed days |
| `GET /b/:business/orders?show=open\|done&shop=&find=&after=` | member | The board, or finished ones. A plate finds only orders that got a yes: the server checks, not the page |
| `GET /b/:business/orders/:id` | member | One. First name only before a yes |
| `POST …/yes` · `/no` · `/time` | member | R22, R23, R25. `/time` offers, or answers the customer's offer |
| `POST …/arrived` | member | `{ odometer? }` |
| `POST …/photos` | member | For a price list. 60 an hour for each person |
| `POST …/prices`, `DELETE …/prices/:quote` | member | Send, take back |
| `POST …/start` · `/ready` · `/not-ready` · `/paid` · `/didnt-come` | member | §5, R36 to R38, R27 |
| `POST …/cancel` | manager | R26 |
| `GET /b/:business/orders/totals?from=&to=` | manager | Finished jobs and their bills, added up **by the database** |
| `POST /jobs/orders` | the timer only | Sends what's due |

**Roam Plug Admin:** approve or refuse a section (`partners` `/admin/…`), orders and complaints (`explorer` `/plug-admin/orders`, `/plug-admin/complaints`). Same role check and second sign-in step as every admin call. Opening a complaint's personal details is logged.

`suspended.ts` refuses every new call until it's on its open list. These go on it: cancel, time, prices, report and have-car. Placing an order and sending a photo stay refused.

`switched_off.ts`: `plug.mechanics` stops **only** new orders and new photos. Never cancelling, ticking prices, times or complaints: someone's car may be at a shop.

## 9. Screens

**Icons:** colour pictures for services (Fluent Emoji), as in Plug today. No people, faces or hands in any drawing. Every action is a real button. Fits the first view where it can.

### 9.1 Roam Plug (phone)

| # | Screen | On it |
|---|---|---|
| **M1** | **Mechanics** `/mechanics` | Ways in: Mechanic on Home, "Book this" on a service that's due, the Vehicle page, Search. Top: **Something's wrong** (big). Then Roam's services as picture tiles; tap to pick, up to 5. A due service from the car's plan comes first with "Due". Top right: map → Nearby with mechanics. Bottom: **Find a shop** (shows how many are picked). No shops yet for anything: "No shops here yet" + **See mechanics on the map** |
| **M2** | **What's wrong?** `/mechanics/problem` | Where: 12 tiles. Words. **Add photo** (camera or pictures), up to 4, each with ✕. Can it drive? Yes / No. On No: the line in R15 + **Find a tow**. Bottom: **Find a shop** |
| **M3** | **Choose a shop** `/mechanics/shops` | What was picked, as chips with ✕. The car's size (tap to change). **Near** / **Price**. Each shop: photo, name, distance, Open or Opens 8:00 am, total or "Price after a look", fee, first time. Tap = M4 with it all kept. None does all of it: "No shop does all of these" with which ones none has, + **Change** |
| **M4** | **Mechanic shop** `/places/:id` | Tabs **Services**, **Parts** (only if it sells parts: today's stock page), **About** (today's). Services: tick to add; price for the car's size, or "Price after a look"; what's included. "Something's wrong" row with the fee. Not taking orders: "Not taking orders now. Call them." Bottom: **Book** (with the total), Call, Directions. Top: save, share |
| **M5** | **Your order** `/mechanics/order` | Shop. Car (**Change** → M6). Services with prices, each with ✕. The problem (**Change** → M2). When: the first free time, already picked (**Change** → M7). Name and phone. Total, or "J$8,000 + price after a look". Lines: "Pay at the shop" and "They'll answer by 10:30 am". Bottom: **Send order**. Not signed in: sign in, then this page is back, filled |
| **M6** | **Which car?** (sheet) | My car, if saved. **Another car**: make, model, year, size (3 pictures), plate (optional) |
| **M7** | **When?** (sheet) | Days along the top (closed days greyed), hours as buttons, in the shop's clock. The first free one is picked. Full hours are grey |
| **M8** | **One order** `/me/orders/:id` | A big state sign with one line. A 4-stop line like a route: **Accepted → At the shop → Working → Ready**. The main button changes with the state, below. Then shop, car, jobs with prices, the problem and photos, order number, history. **Call, WhatsApp, Directions**. ⋯: Change time, Cancel order, I have my car back, Something's wrong |
| **M9** | **Check the prices** `/me/orders/:id/prices` | "Tick what you want done." Unsafe first. Each job: words, photos (tap = full), price (parts and work when split), New/Used/Rebuilt, urgency chip, tick. A changed price shows both. Already agreed, folded. Bottom, always in view: total to pay if ticked, **Agree to J$24,500** or **No to all** |
| **M10** | **My orders** `/me/orders` | Way in: Me, and the alert. Open first, then past, 20 at a time |
| **M11** | **Cancel order?** (sheet) | Shop and time, **Cancel order**, **Keep it** |
| **M12** | **Something's wrong** (sheet) | 6 reasons, words, what Roam will see, **Send to Roam**. After: "Roam is looking at it" on M8 |

**M8's main button:** asked → none, the clock · offered → **Take 2:00 pm**, **No** · accepted → **Directions**; when the shop offers a new time: **Take 11:00 am**, **Keep 9:00 am** · at the shop or working → none, or **I have my car back** when we ask · prices waiting → **Check the prices** · ready → the bill, "Pay at the shop" and **I have my car back** · no, no answer, no reply, shop cancelled, shop left → **Try another shop** · done → the bill, and **See it in your car's history** only for the saved car.

**Changed in Plug:** Home's Mechanic button opens M1. While an order is open, **a card on Home** shows its state (one tap to M8; "Your OK is needed" in yellow). A due service (`Service.tsx`): "Find a mechanic" becomes **Book this**, M1 with it picked. Vehicle: **Book a service**. Me: **My orders**. Help keeps its mechanic button as it is (help now, by phone). Services in the history say "From your order".

### 9.2 Partners (phone and desktop)

**Menu by section. Auto parts only: exactly as today.**

| | Mechanics only | Both |
|---|---|---|
| Phone bar | Home · Jobs · Services · More | Home · Jobs · **Sell** · Stock · More (Moves and Services move into More) |
| Desktop rail | Home, Jobs, Services, Roam Plug + the business links | Home, Jobs, Services, then today's parts links |

| # | Screen | On it |
|---|---|---|
| **P1** | **What do you do?** (Join, new step 1) | Two big cards to tick: **Auto parts**, **Mechanic or tyre shop**. One or both. Facilities and Online: Coming soon. Then Business, Shop, **Finish**. The old step 3 goes |
| **P2** | **You're in** (changed) | Next steps fit what they picked: **Set your services**, **Load a stock list** |
| **P3** | **Sections** (changed) | Each: On, Off, Roam is checking, or **Not approved** with the reason and **Ask again**. **Turn on / Turn off** (owner), with a check first |
| **P4** | **Home** for a mechanic | The R3 checklist until complete. Then: New (yellow, with the clock), Coming today, At the shop, Waiting for their OK, Ready. Each opens Jobs there. With both sections: this on top, the stock gauges under it |
| **P5** | **Jobs** `/jobs` | Desktop: 4 lanes, **New · Coming · At the shop · Ready**. Phone: the same as a switch with counts. A card: car, services or problem area, time, minutes left or what it waits for. Search by order number, or by plate once they said yes. **Done** (list, 20 at a time, by day; managers see totals for This week, This month, dates). Empty: "No jobs yet" |
| **P6** | **One job** `/jobs/:id` | Car first (make, model, year, size, plate after a yes), then services, problem and photos, time, agreed total, history. Contact after a yes: Call, WhatsApp. The bottom button changes, below. ⋯: Another time, Didn't come, Cancel job |
| **P7** | **Another time** (sheet) | As M7. **Offer it** |
| **P8** | **Can't take it?** (sheet) | The 4 reasons as buttons. One tap sends |
| **P9** | **Car is here** (sheet) | Order number and plate to check against the car. Odometer (optional). **Check in** |
| **P10** | **Prices** `/jobs/:id/prices` | The agreed jobs, folded. **Add a job** (P11). Each with edit and remove. Total. Kept on the device until sent. Bottom: **Send to customer**. Sent: "Waiting for their OK", **Take back** |
| **P11** | **Add a job** (sheet; full page on a phone) | Kind (tiles, search), what you'll do (already filled), **price**. Behind **More**: split into parts and work, part condition, urgency, photos. "Instead of" an agreed job, if picked. **Add**, **Add and another** |
| **P12** | **Ready?** (sheet) | Each agreed job: **Done** (on) or Not done + reason. Lower a price (optional). Fee line, with why it's on or off. The bill. **Car is ready** |
| **P13** | **Paid and collected** (sheet) | The bill. Cash · Card · Transfer · Not paid. One tap finishes |
| **P14** | **Cancel this job?** (sheet) | 4 reasons |
| **P15** | **Services** `/services` | One shop at a time. On top: **Taking orders** switch, or the checklist. **Something's wrong**: on/off, fee, "take the fee off if we fix it". **Cars an hour** and **Closed days**. Then Roam's list: each off, "J$8,000", "from J$8,000" or "Look first". Tap = P16. Staff: look only |
| **P16** | **One service** (sheet) | Off · Set price · Look first. Same price for all sizes, or 3 boxes. Parts included, bring, none. Note. **Save** |
| **P17** | **New order bar** | As today's "Asking to hold": slides over the top of any page, moves nothing. **See it** |

**P6's bottom button:** New → **Yes, Tue 9:00 am** · **No** · **Another time** · Offered → waiting · Coming → **Car is here**; when the customer offers a new time: **Yes, 11:00 am**, **Keep 9:00 am** · At the shop → **Send prices** and, if anything is agreed, **Start work**; nothing agreed and nothing waiting → **Ready** · Working → **Car is ready**, **Add prices** · Ready → **Paid and collected**, ⋯ **Not ready yet** · Done → the bill.

### 9.3 Roam Plug Admin (phone and desktop)

| # | Screen | On it |
|---|---|---|
| **A1** | **Orders** | Numbers for 7 / 30 days: sent, yes, no answer, done, cancelled, complaints; shops that miss the most; shops with orders off (**Turn on**). List with state filters, no personal details |
| **A2** | **One order** | States and times, car, jobs, prices, bill. "Personal details show only with a complaint" |
| **A3** | **Complaints** | Open first. One: reason, words, the order, photos, Call the customer, Call the shop, notes, **Turn orders off**, **Suspend business**, **Close the order**, **Close** with an outcome |
| **A4** | **Business** (changed) | "What they do": Mechanics with **Approve** or **Refuse** (reason). New tab **Services**, look only |
| **A5** | **Businesses, Check shops** (changed) | A "Mechanics to check" filter. A garage's check offers mechanics already on the map nearby, not parts stores |
| **A6** | **Settings** (changed) | A Mechanics switch. **Overview**: complaints and mechanics to check. **Health**: the new timer job |

### 9.4 Every screen's states
Loading, couldn't load + Try again, empty, offline (the last copy with its time; ordering, ticking and every shop button need a connection and say so), signed out halfway (back to the same place, filled in), no access, suspended, section switched off, changed by someone else meanwhile (says who did what, then shows the new state), and an old alert opening an order that has moved on.

**News on open pages:** M8, M9, P4, P5, P6 ask every 20 seconds while something is waiting for an answer, every 60 otherwise, and at once when the app comes back to the front. A page open behind never asks.

**Kept on the phone:** an order being filled in, for 24 hours. **It stays through signing in**, for someone new and for someone whose sign-in ran out. It goes when it's sent, when they tap Sign out, or when a different person signs in. Photos stay on the open page and are sent after signing in; if the app restarted, the page asks for them again. Also kept: a price list being made (until sent, by person and business).

### 9.5 Removed, merged and why

| What | Why |
|---|---|
| Join's "Your sections" step | Only said "Coming soon". P1 asks the real question |
| "Find a mechanic" on a due service | Becomes "Book this". The map is one tap away on M1 |
| Separate pages for set price and look first | One order holds both |
| An "inspection" screen, as in ark-core | A price list with urgency and photos does the same job |

## 10. Edge cases

| Case | What happens |
|---|---|
| The customer cancels as the shop says yes | The order row is locked: one wins, the other is told |
| Two mechanics answer, or send prices, at once | First counts. Second sees who did it |
| The customer ticks while the shop takes the list back | One wins. The other sees the new list |
| Signal drops after Send | Same key again: the same order comes back |
| The price changes while M5 is open | `price_changed`, both shown |
| The shop changes its hours or closes a day with orders | Orders stay. Partners warns: "3 jobs on that day" |
| Midnight, and shops in another country | All days and hours by `partners.tz`. No country in code |
| The wrong car arrives, or another size | The shop sends a price list with "instead of" |
| The customer can't be reached and a price list waits | Two reminders. The shop can Ready it with what was agreed, or the fee. That ends the list |
| The shop goes quiet with the car inside | R27b: reminders, **I have my car back**, a complaint, Roam closes it |
| Two people want the last free place at 9:00 | The shop is locked: first gets it, second gets `time_gone` with the next free time |
| Shop suspended with cars inside | Orders whose car isn't there yet end as `shop_left`, and people are told. For cars inside it can only do: ready, paid, take a list back. Cars must go home |
| A phone used by two people | Drafts and orders are kept by person |
| The customer's own shop | Refused, `own_business` |
| A price of 0 | Allowed for a service ("Free") and for the fee |
| Dominion turns off a make or model | The order kept the words, not only the id |
| The timer runs twice or late | Nothing is said twice; states come from the clock |
| Same person orders at two shops for one car | Allowed: 3 open at most |

## 11. Done tests

A = server and database, P = phone, D = desktop, on the test copy.

1. A new business that ticks only Mechanic gets no Stock, Sell or Moves anywhere. (P D A)
2. A parts-only business looks and works exactly as before: every existing Partners check passes. (all)
3. An approved parts store turns Mechanics on: nothing shows in Plug until Roam approves it. (A D)
4. Each missing thing in R3 keeps the shop from taking orders, and the checklist names it. (A P)
5. Garage only: on the map as Mechanic. Both: found under Mechanic and Parts store. An older Roam Plug shows a plain page with Call. (A P)
6. Oil change, saved car, from Home to sent in 6 taps or fewer. (P)
7. The whole set-price road: order, yes, arrived, start, ready, paid, in the car's history once. (P D A)
8. The whole look-first road, with photos: prices, 2 of 4 ticked, bill = the 2, fee off. (P D A)
9. More work found while working: new list, yes and no each. (P D A)
10. "Instead of": yes gives the new price; no leaves the old. (A P)
11. No to everything: the bill is the fee, or 0. (A P)
12. The database refuses a bill above agreed, a done job nobody agreed to, a changed price on an answered job, and a staff member's tick. (A)
13. 30 minutes of opening time: while open, 10 minutes before closing, closed, closed tomorrow, past midnight. (A)
14. No with each reason; Try another shop keeps the order and leaves that shop out. (P D A)
15. Another time: yes, no, no reply; and changing time after a yes, from each side. (P D A)
16. Every pair in §10's races, 50 times each: one winner, no half state. (A)
17. The same tap sent twice: one order, one price list, one answer, one service in the history. (A)
18. Each limit in R20, and each 409 shows a clear way on. (A P)
19. Before a yes the shop's answers hold no last name, phone or plate. (A)
20. Name, phone, plate, words or photos in no alert, email, log, address, download by the shop, Admin (without a complaint) or Dominion. (A)
21. Erased on time after each ending; kept with an open complaint. Photo files are gone too. (A)
22. Delete account: refused with a car at a shop; otherwise clean. Download my data has the orders. (P A)
23. Another person's order, another business's order: 404 on every call. (A)
24. Phone alerts reach every member; a removed member gets none; an alert failing changes nothing. (A P)
25. Three unanswered: orders go off, the owner is told, on again works. (P D A)
26. Didn't come, by hand and by itself. Ready for 30 days closes quietly and adds nothing to history or totals. (A)
27. A lower or silly odometer: the service is saved, the reading isn't. (A)
28. Complaint: Admin sees details from then on, the look is logged, it closes, the customer is told. (P D A)
29. Mechanics switched off: no new orders; a car at a shop goes on to paid. (P D A)
30. Suspended person, suspended business: as in §4 and §10. (P D A)
31. A shop in a second country: its own money, clock and phone rule, also in the car's history, and not added into the person's own totals. (A P)
32. The new functions can't be called with a customer's sign-in or none. (A)
33. A photo with a place in it: the place is gone. A file that isn't a picture is refused. (A)
34. 500 shops, 100,000 orders: shop list, board, and one order each under 300 ms. (A)
35. Offline on each screen, and coming back. Sign out halfway and back. (P D)
36. Long names, big text, small phone, tablet, light and dark; 48 px buttons. (P D)
37. A car left at a shop: reminders on days 3 and 7, "I have my car back" from each state, 60 days closes it, and the account can be deleted after. (P A)
38. "No to all" with an oil change half done: the order stays Working, the oil change is billed. (P D A)
39. Ready with a price list still open: the list ends, a late tick is refused, the bill doesn't move. (P A)
40. The database refuses a bill that isn't exactly the done jobs plus the fee, also one below agreed. (A)
41. First-time person, and one whose sign-in ran out: the order is still filled in after signing in. Sign out: gone. (P)
42. The biggest order there can be (5 services, 3 lists of 12, repeats): paid, one history row, every code in it. (A)
43. The migration on an approved parts store: Auto parts approved, Mechanics not. (A)
44. Mechanics refused: the reason shows, Ask again works, a mechanic-only business loses nothing. (P D A)
45. An older Partners app gets no order alert, but the email goes. (A)
46. Details are gone from the shop's next look after a cancel, with the timer switched off. (A)
47. A new order's alert leaves within 5 seconds. Failing ones stop after the 5th try and show on Health. (A)
48. Cars an hour: the last place, 50 at once, one winner. Closed days give no times and don't use up the 30 minutes. (A P)
49. A shop closes and 12 months pass: the customer still sees their order; the shop's details are gone. (A)
50. A typed car twice at one shop is refused. Two orders never share a number in a business. A plate finds nothing before a yes. (A)
51. Photo limits: the 41st try in an hour and the 13th waiting photo are refused. (A)
52. The rest of the rules, one check each: R5, R10, R12, R18, R26 reasons, R29 to R31, R37, R38, R42, R50, R53. (A)
53. Delete account with an open complaint: it says so first, then closes it as Withdrawn. (P A)
54. Every earlier Roam Plug, Partners, Plug Admin and Dominion check passes. The migrations run from empty. (all)

## 11b. Results (31 Dec 2026, test copy slot a)

| Checks | Result |
|---|---|
| Partners screens, phone, tablet and desktop | 636 of 636 |
| Roam Plug screens | 575 of 575 |
| Roam Plug Admin screens | 147 of 147 |
| Older Roam Plug journeys, map, removing a vehicle | 88 of 88 |
| Website pages | 88 of 88 |
| A shop in a second country, both apps | 2 of 2 |
| Server scripts (partners, admin, messages, people, holds, results, buses, transport authority) | 2,111 of 2,111 |
| Database files | 33 of 33 |
| Races, 50 times each (`scripts/partners-mechanics-races.mjs`) | 12 of 12 |
| Speed: 500 shops, 100,000 orders | every answer under 60 ms |

Couldn't run here: the roads and bus screens in Dominion (Dominion wasn't running in this slot; its server checks pass), a real phone, a real email and a real phone alert. They need the go-live builds.

Speed needs the small tables measured once (`analyze` at the end of the last migration): without it the shop list took 700 ms instead of 50.

## 12. Problems found, each with one fix

| # | Problem | Fix |
|---|---|---|
| 1 | Joining always makes a parts store | P1 asks; `join_business` takes `sections`. Without it (older Partners app) = Auto parts, as today |
| 2 | The map kind is fixed as `parts_store` in two functions | R4 |
| 3 | `partnerShop` means "has stock" to old apps | Only set when Auto parts is on |
| 4 | Asks to hold tell the shop by email only | The new phone alert sender takes them too, in slice 3 |
| 5 | The morning email and alert would tell a garage about stock it doesn't have | Skip a business without Auto parts |
| 6 | `partners.clean_business` lists its tables by hand | The new tables are added, and a test fails if a `partners` table with a `business_id` isn't in the list |
| 7 | Home's Mechanic button leads to an empty map | M1 says so plainly and still lets people look at the map |
| 8 | The Partners app and the website say Mechanics is coming soon | Changed on go-live day, with the website's wording |

## 12b. DSH's second opinion (31 Dec 2026)

28 problems: 22 fixed as DSH said, 5 real but fixed another way, 1 wrong.

| # | Verdict | Where, and why when it differs |
|---|---|---|
| M1 car stuck at a shop | True, other fix | R27b. DSH closed it after 24 hours. A real repair can wait weeks for a part, so the customer gets the button and the clock is 60 days |
| M2 offered times | True | R22, R25, M8, P6 |
| M3 "No to all" | True | R35 |
| M4 open list at Ready | True | R32 |
| M5 draft lost at sign-in | True | §9.4 |
| M6 more than 12 codes | True | R51 |
| M7 Mechanics approved by the migration | True, and serious | §7.3 |
| M8 mechanic refused | True, other fix | R2. No new business status: "waiting" with a reason and Ask again does it |
| M9 not under Parts store | True | R4, §7.3 |
| M10 alert opens a missing page | True, other fix | R41. DSH also wanted a message on the old app's Home; an old app can't show a new message, so the email does it |
| M11 "at once" | True | R44 |
| M12 bill formula | True | R36, §7.2 |
| S1 alerts wait for the timer | True | R43 |
| S2 fee wording | True, other fix | R11. The words change, not the rule: an oil change shouldn't cancel the pay for finding a brake problem |
| S3 other country's money | True | R51 |
| S4 orders vanish with the shop | True | R48 |
| S5 typed car twice | True | R20, `car_key` |
| S6 same order number | True | §7.2 |
| S7 plate search | True | §8, P5 |
| S8 no limit for an hour | True, one more thing | R16b, plus Closed days |
| S9 photo limit | True | §8 |
| S10 history button | True | M8 |
| S11 delete with a complaint | True, other fix | R47. Refusing would keep someone's account from being deleted for as long as Roam takes. It's closed as Withdrawn, and they're told first |
| S12 "not done" reasons | True | R36 |
| L1 six taps | True | R16, M5 |
| L2 timer before the server | **Wrong** | The database only calls the server when an alert is waiting, and there are none before the new apps are out. Written into §7.3 |
| L3 no code | True | §7.1 |
| L4 "words" | True | R44, R45 |

Its answers to the nine questions also gave: prices in 15 seconds (R29), a body type we don't know (R14), nobody with alerts on (R41), and tests 37 to 53. It said asking to hold a part isn't live. It is: the table is on live, with no asks yet.

## 13. Build order

| Slice | What | Proves |
|---|---|---|
| **1. Garages can join** | Sections, join, map kind, Admin approval, menus by section | Tests 1 to 5, 43, 44 |
| **2. Services and shops** | Roam's list, a shop's services and prices, checklist, cars an hour, closed days; Plug M1, M3, M4 | 4, 34 |
| **3. Set-price orders** | Order, answers, times, alerts, board, arrived → paid, history, erasing | 6, 7, 13 to 27, 31, 37, 40 to 42, 45 to 50 |
| **4. Look first** | Problem, photos, price lists, ticking, more work, "instead of" | 8 to 12, 33, 38, 39, 51 |
| **5. Roam's side** | Admin orders, complaints, switch, health | 28, 29, 53 |
| **6. Whole check** | Every test again, code review, privacy page and terms, website words | all |

**All of it goes live together, after slice 6.** People get Roam Plug only from the app stores, so half a loop would sit in an app nobody can finish an order with.

**Go-live order:** privacy page and terms → migrations → `partners`, `explorer`, `platform-catalog` → Partners web and Roam Plug Admin → new Partners and Roam Plug phone builds → website words. Each step works with the older one after it still running.

**The privacy page and terms must say:** a shop you order from sees your car and problem, and after its yes your name, number and plate; how long; that Roam sees them only if you complain; that the shop does the work and you pay the shop, not Roam.

## 14. Drawings

- **Roam Plug, phone: 13.** M1 to M12, with M8 twice (waiting, ready with the bill).
- **Partners, phone: 16** and **desktop: 13.** Phone: P1, P3, P4, P4 (first day, the checklist), P5, P6 (new), P6 (at the shop), P7, P8, P9, P10, P11, P12, P13, P15, P16. Desktop: P1, P3, P4, P4 (first day), P5, P6 (new), P6 (at the shop), P10, P11, P12, P13, P15, P16.
- **Roam Plug Admin, phone: 4** and **desktop: 4.** A1, A2, A3, A4.
- **From parts already drawn, no new drawing:** P2, P14, P17, A5, A6, the Home card, every shared state.
- **50 in all.** Prompts: `docs/stitch/plug-mechanics-{roam-plug-phone,partners-phone,partners-web,admin-phone,admin-web}-prompt.txt`.

### 14a. Drawings in, and what the build corrects

**31 Dec: all 50 in, all match the prompts, none to redraw.** Copies: `docs/stitch/plug-mechanics/{roam-plug-phone,partners-phone,partners-web,admin-phone,admin-web}/`. `order_482_113_1` = M8 waiting, `order_482_113_2` = M8 ready. The layout comes from the drawing; these come from the prompt and the app instead:

Every set
- Roam Plug and Admin: things (services, cars, shops) use the apps' own full-colour pictures, one per thing. Stitch drew most as line icons. Partners keeps outline icons.
- Colours come from the app: waiting is amber, not peach; "Done" and the finished checks are green.
- Text is never cut off: "They answer by 2:40 PM today", "14 Caledonia Road", the dates in My orders, car and shop names.

Roam Plug
- Behind every sheet (M6, M7, M11, M12) is the real order page. Ignore the made-up one ("$48.00", "Subaru Outback", "Evergreen Ave").
- M4: Brakes keeps the red stop sign, never a hand.
- M7: Sunday shows "Closed" at the end of the day row.
- M1: cards in a row are the same height.

Roam Plug Admin
- A1 desktop: the Bill column needs room; the drawing hides the amounts behind the chip, and rows without a bill show "–".
- A3 desktop: the four buttons stay on one line each, with "Close complaint" apart at the right.
- A4: only finished steps get a check. "Business" and "Mechanics" waiting get a clock, "Orders on" an empty ring.

Partners, both sizes
- One icon per service, everywhere: brakes = a brake disc, suspension = a spring, wheel balancing = a scale, a noise = a loudspeaker. Stitch changed them from screen to screen (brakes shows a tyre on phone P6, an ear stands for a noise on desktop P5).
- Finished, ready and on are green (Ready count and lane, "On", "Done", "Off, you fixed it", "Checking fee off", the finished steps on the first day). Stitch drew several in cyan.
- "Soon" and "Can wait" are both quiet, so only "Unsafe to drive" stands out.
- Behind every sheet and dialog is the real page. Ignore the made-up ones.
- The time ring shrinks as the minutes run out.

Partners, phone
- P5: "At the shop" shows in full; the pills size to their words. The Jobs icon in the bottom bar is the clipboard, as on desktop.
- P10, P12: job names wrap onto two lines, never cut ("Front brake pads", "Smooth the brake discs").
- P8: "Can't do this job" = a crossed-out wrench, "Don't work on this car" = a crossed-out car (drawn with a check).
- P12: the pencil is a 48 px button.
- P15: "J$2,000 to check, off if you fix it" shows in full.

Partners, desktop
- One top bar on every page: search, business, shop, then "Roam Plug Partners" and the round avatar. Stitch moved them around. No label under the logo.
- P4: no empty gap inside "New"; two bookings close together on "Today's times" sit on two levels, never on top of each other.
- P4 first day: "Roam is checking" sits beside its step, not on the line.
- P5: the job that needs prices has the amber edge, as on the phone.
- P10: "Add a job" is a clear dashed button the width of the table.
- P15: table headings are normal case, not capitals.

## 15. Biggest risks

1. **The shop doesn't notice an order.** Phone alerts to every member, a second at 10 minutes left, email, and orders turning off by themselves after 3 missed.
2. **A bad mechanic.** Roam's own check, a checked shop photo, no bill above what was agreed, complaints, and a fast off switch. Reviews are the first thing in P1.
3. **Shops and customers agree on the side to save time.** The app has to be quicker than a call: one tap for the shop, and the car's history fills itself for the customer. This matters most once Roam takes a cut.
4. **Changing shared Partners functions breaks parts stores.** Test 2 runs after every slice.
