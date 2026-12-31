# Roam Plug Mechanics: second opinion

Reviewed read-only on 31 Dec 2026. I read the whole plan, the required plans and the current migrations, server files and app routes. No code, database, test copy or plan was changed.

## 1. Verdict

**Not ready to build.**

The three biggest reasons:

1. **An order can stop forever once the car is at the shop.** The state table has no ending from `at_shop` or `working`, and no timer or admin action can finish it. That breaks “every order ends” and can also block the customer from deleting their account (M1).
2. **The customer’s agreement can be recorded at the wrong time.** “No to all” can move unfinished work into Ready (M3), an open price list can still be answered after the bill is frozen (M4), and the database check is only `bill <= agreed`, not the R36 bill formula (M12).
3. **Valid orders can fail or leak the wrong data.** A valid order can exceed the existing 12-code car-history limit (M6); existing mechanics rows would be pre-approved by the migration (M7); and an old Partners build is sent to a jobs page it does not have (M10).

## 2. Must fix

### M1. Orders never end once the car is at the shop

- **What is wrong:** `at_shop` and `working` only go forward to `working` or `ready`. There is no ending, no timeout, no customer cancellation once the car is at the shop, and no Roam action that closes the order. The only 30-day timeout is for `ready`.
- **Steps:** The shop taps “Car is here”, then “Start work”. The shop stops using Partners, is abandoned, or becomes unresponsive. The customer cannot cancel (R26 stops before the car arrives). Admin can write notes, turn orders off, suspend or handle a complaint, but cannot end the order. R39 only closes orders already in `ready`.
- **Proof:** Plan §5, lines 100–110 and 117–121; R26 line 159; R39 line 184; R50 lines 204–205; R48 line 201. Compare existing hold endings, which use a clock and a cleanup job (`20261227032207_plug_hold_asks.sql:409-419`).
- **Person sees:** “They’re working on it” forever. The shop has the car, the customer cannot complete anything, and account deletion is refused because the car is still “at a shop” (R47).
- **Fix:** Add an explicit ending for a car that remains at a shop without shop action: warn the shop, tell the customer, then let Roam close it as `shop_unresponsive` with no extra bill and a clear “collect your car” notice; allow it after 24 hours or sooner if the shop is suspended.

### M2. The two ways of answering an offered time are not defined

- **What is wrong:** The customer’s “No” to the shop’s alternate time has no ending in §5. R22 only defines “no reply”. Separately, R25 lets either side offer a new time after acceptance, but M8 still shows only “Directions” in `accepted`, and P6 says an incoming offer is merely “waiting”. There is also no deadline for a post-acceptance offer.
- **Steps:** (a) Shop offers 2:00 pm. Customer taps “No” on M8. No transition is listed for that choice. (b) Shop and customer accept 9:00 am. Customer offers 11:00 am. The shop opens P6 and sees “waiting”; the customer sees no accept/decline control. If the customer offers, the shop cannot answer except by another offer or cancelling.
- **Proof:** Plan §5 line 103 (no “customer declined” ending); R22 line 155; R25 line 158; R26 line 159; M8 line 340; P6 line 373; API line 290.
- **Person sees:** Tapping “No” does nothing or ends in an unexplained state. A time-change offer sits with no way to answer, while the old time “stands”.
- **Fix:** Use one offer record for both cases. An initial offer’s “No” immediately ends the order as `cancelled` and tells the shop. A post-acceptance “No” rejects only the offer and keeps the old time. Give every offer the same deadline as R22, add Accept/No buttons to M8 and P6, and refuse answers after the deadline by the clock.

### M3. “No to all” puts unfinished work into Ready

- **What is wrong:** R35 says saying no to everything moves the order to Ready “with the checking fee and whatever was agreed before”. But the order may also contain set-price work that has not been done yet. Ready is the state in which the bill is frozen and the car is declared ready.
- **Steps:** Customer orders a set-price oil change and adds “Something’s wrong” at the same shop. At the shop, the shop starts the oil change and sends a price list for brakes. The customer taps “No to all”. R35 moves the whole order to Ready although the oil change is not finished. R36 then says only jobs marked done are billed, which the shop never got to mark.
- **Proof:** R35 lines 169–170; R36 lines 171–181; P6 line 373; P12 line 366; §5 line 107.
- **Person sees:** The car is marked ready before the agreed oil change is done; either the bill includes work not done or the bill ignores agreed work. The shop’s later “Not ready yet” is a workaround, not the rule.
- **Fix:** “No to all” only closes that price list. The order stays in its current working state; the shop still confirms each agreed job Done or Not done before tapping “Car is ready”.

### M4. Ready does not close an unanswered price list

- **What is wrong:** R31 says only one open list at a time and R33 allows lists “before Ready”, but nothing says Ready closes an open list. The answer call only checks `list_changed` and `answered`. The plan explicitly allows the shop to mark Ready while a list is unanswered (§10), so a customer can later tick that list.
- **Steps:** Shop sends a price list and waits. The customer goes silent. The shop taps Ready with what was already agreed (allowed by §10). The bill freezes. The customer later opens M9 and taps “Agree”. R32 only refuses an answer to a list the shop *took back*; this list was never taken back.
- **Proof:** Plan R31–R33 lines 166–168; R36–R37 lines 171–183; R39 line 184; §10 line 414; `job_line`/`job_quote` rules at lines 241–242 do not require Ready to close a quote.
- **Person sees:** The bill changes after it was frozen, or the customer gets a contradictory “agree” error after being shown an active price list.
- **Fix:** In the same transaction that marks Ready, set every open quote to `closed_at_ready` and refuse later price answers and new lists until the shop taps “Not ready yet”. M9 shows “This price list ended when the car was marked ready”.

### M5. Signing in deletes the order the customer just filled in

- **What is wrong:** M5 promises that a signed-out person signs in and returns to the same page “filled”. The storage rule says the order draft is gone “when … signed out”. Those conflict for first-time and expired-session users, who are signed out when they begin.
- **Steps:** A signed-out person opens M5, fills the car, problem, photos and time, and presses “Send order”. The app asks them to sign in. Following the storage rule, the draft is cleared; following M5, it is restored.
- **Proof:** Plan M5 line 331; every-screen states line 387; kept-on-phone rule line 391; R21 line 152.
- **Person sees:** After signing in, the form is empty or the page is missing. Their work and selected shop are lost at the exact moment the app asked them to sign in.
- **Fix:** Keep an “unclaimed” draft through an authentication interruption. Clear it on an explicit sign-out, or when a different account signs in; keep it for the same account returning after session expiry.

### M6. A valid large order cannot fit in car history

- **What is wrong:** R51 puts every job code in one `explorer.service_log` row. That column has a hard limit of 12 codes. R13 allows five services (some map to two codes each), R29 allows up to 12 jobs in one price list, and R33 allows any number of later lists.
- **Steps:** Customer orders five services, including oil/filter (two codes) and lights/wipers (two codes), plus a 12-job price list. The shop marks the work done and Paid. R51 tries to insert more than 12 codes into one `service_log.jobs` entry. The insert fails or a code is dropped.
- **Proof:** Plan R51 line 208; R13 line 144; R29 line 164; R33 line 168; R36 line 180; existing constraint `20261225220926_plug_me_and_vehicle.sql:157-166` (`cardinality(jobs) <= 12`).
- **Person sees:** Paid may fail with an error, or the car history is missing service codes, after the shop has already taken the car and money.
- **Fix:** Raise the history limit to cover the maximum legal order (five services plus every agreed job, de-duplicated) and write the history row in the same transaction as `done`. Add a test with a maximum order and repeated jobs.

### M7. The migration would pre-approve Mechanics for every approved parts store

- **What is wrong:** Every business already has a row for each of the four sections, including a Mechanics row with `is_on = false`. The plan says “Rows of approved businesses get their business’s date” when adding `approved_at`. Read literally, the existing Mechanics rows get approved too, so an approved parts store could turn Mechanics on without Roam’s yes.
- **Steps:** Run the migration on a database with an approved parts-only business. Its Mechanics row gets `approved_at` from the business’s old approval date. The owner taps “Turn on Mechanics”; R2’s required Roam approval is already present.
- **Proof:** Plan §7.3 line 254; current `partners.join_business` inserts all four sections at `20261222155044_partners_server_functions.sql:122-123`; current rule at `20261222150508_partners_tables.sql:42-51`.
- **Person sees:** A garage listing appears without Roam having approved it; the approval queue is bypassed.
- **Fix:** Backfill `approved_at/by` only on existing `auto_parts` rows (and only where they were on). Leave every existing `mechanics` row unapproved, and add a migration test for an approved parts store.

### M8. Refusing a mechanic-only applicant leaves no legal section or path

- **What is wrong:** R1 requires at least one section to stay on. A mechanic-only applicant has only Mechanics. A4 lets Roam “Refuse (reason)”, but the plan never says what the business becomes, what the owner sees, or how the customer-facing row is closed.
- **Steps:** A mechanic shop ticks only “Mechanic or tyre shop”, completes setup, and Roam staff tap Refuse with a reason. Mechanics must be off or unapproved. Auto parts was never on. There is no legal on-section left.
- **Proof:** Plan R1 line 126; R2 line 127; A4 line 382; P1 line 355; P3 line 357.
- **Person sees:** A business that cannot be approved, cannot turn anything on, and has no status that explains the refusal or lets them apply again.
- **Fix:** A refusal of the only section ends the application as `not_approved` with the reason shown to the owner; keep the business data for re-application, but no section is “on” and nothing is public.

### M9. A shop that does both parts and mechanics will not show under Parts store

- **What is wrong:** R4 says a both-section shop is a `mechanic_garage` that also has `auto_parts`, and must be found under both filters. The plan changes only `places.place.attributes` to add `partnerShop` and `partnerGarage`. Existing Roam Plug filters Parts store by place type or `facility_types` containing `auto_parts`; attributes are not searched.
- **Steps:** A business has both sections on. Its place type becomes `mechanic_garage` with `attributes.auto_parts = true`, but no `place_facility` row of type `auto_parts`. The user opens Nearby → Parts store. The filter searches `place_type = 'parts_store'` or a facility of type `auto_parts`; neither matches.
- **Proof:** Plan R4 line 129 and §7.3 line 258; current filters `apps/plug/src/app/kinds.ts:23-24`; current search `supabase/migrations/20261229125553_places_unchecked_and_plus_codes.sql:783`; `facility_types` comes from `places.place_facility`, not attributes.
- **Person sees:** The shop appears under Mechanic but not Parts store, so its parts stock is invisible from the Parts filter.
- **Fix:** Keep a real `places.place_facility` row of type `auto_parts` while Auto parts is on (remove it when off), and test both filters with the same place.

### M10. An old Partners build receives an order alert that opens a missing page

- **What is wrong:** R41 sends an order phone alert to every active member with the app. The current Partners app has no `/jobs` route; it is a single-page app whose catch-all renders “Not found”. `partners.phone` stores `app_version`, but the plan never says to gate order alerts on a build that has Jobs. I am not sure which URL the new sender will use; the natural route is `/jobs/:id` from P6.
- **Steps:** A member has an older Partners phone build signed in with phone alerts registered. A new order arrives. The server sends the alert to that phone. The alert opens `/jobs/<id>`, which the old router does not know.
- **Proof:** Plan R41 line 188; P6 line 360 with `/jobs/:id`; current routes `apps/partners/src/app.tsx:135-150`; current phone version field `20261223151720_partners_phone_alerts.sql:15-17`; invariant 8 line 32.
- **Person sees:** “We couldn’t find that page” when they tap the new-order alert; the order waits and may count as a miss.
- **Fix:** Store a minimum build for order alerts and send them only to phones whose `app_version` supports `/jobs`. Older builds get an email and a Home message saying to update, not a dead link.

### M11. “At once” erasure waits for a five-minute timer

- **What is wrong:** R44 says name, phone, plate, words and photos are erased “at once” when an order ends before the car reaches the shop. §7.3 says the new five-minute timer job does the erasing. Nothing says the cancel/refuse/no-answer transaction itself clears those fields.
- **Steps:** A customer cancels an asked or accepted order. The server only changes `state`. The shop opens the job before the next timer run and still sees the name, phone, plate, words and photos.
- **Proof:** Plan R44 lines 193–197; timer detail line 265; R26 line 159; R41 line 188.
- **Person sees:** They cancelled, but the shop can still see their details for up to five minutes. The privacy promise says “at once”.
- **Fix:** Clear the personal columns and revoke photo access in the same transaction that ends the order. Keep the timer only as a backstop for missed rows.

### M12. The database does not check the bill formula, only `bill <= agreed`

- **What is wrong:** R36 defines the bill as the total of jobs marked done (with their lowered billed amounts) plus the applicable checking fee. The only stated database guard is `bill <= agreed`. That prevents over-agreement, but not a bill equal to the full agreed amount while jobs are marked not done or lowered. The plan stores both `agreed_jmd` and `bill_jmd` alongside lines without stating a single computed rule.
- **Steps:** A Ready call writes `bill_jmd = agreed_jmd` and leaves one agreed job marked `done = no`, or lowers a job but does not lower the bill. The constraint passes because `bill <= agreed`; the customer is charged for work not done or above the lowered amount.
- **Proof:** Plan R36 lines 171–181; R37 line 182; `job_order` rule line 240 (`bill <= agreed`); `job_line` rules line 242 (`billed <= total`); no `bill = sum(done billed) + fee` rule.
- **Person sees:** A bill that is not higher than the original agreement but is higher than the work actually marked done.
- **Fix:** Compute the bill from the done lines and applicable fee in the same transaction and add a database check/trigger that rejects any stored bill that differs from that calculation.

## 3. Should fix

### S1. Order alerts depend on a five-minute timer, with no defined reliable queue

- **What is wrong:** The plan makes the five-minute `partners-orders` job the thing that wakes the sender. It gives no immediate database-trigger wake-up, no batch size, no claim/lock against overlap, no retry cap/dead-letter, and no alert when a notice gives up. R43 only says “tried again”.
- **Steps:** A new order is placed while the shop is open. If the timer just ran, the shop waits up to five minutes before the phone alert or email. With a backlog, an unbounded run can overlap another or a notice can exhaust retries without anyone seeing it.
- **Proof:** Plan R41/R43 lines 188–190; timer line 265; `/jobs/orders` line 311; existing successful pattern uses a database trigger to wake immediately (`20261227032207_plug_hold_asks.sql:184-194`) and `for update skip locked` batches (`:196-215`).
- **Person sees:** The shop loses part of its 30-minute answer window, or a failed alert disappears quietly and the order becomes a miss.
- **Fix:** Insert notices and immediately invoke `/jobs/orders` from an after-insert trigger; keep the five-minute timer as retry. Give the job a bounded batch, `for update skip locked`, backoff with a dead state, and show dead notices on Health/A6.

### S2. “Take the fee off if we do the work” does not match the rule

- **What is wrong:** The switch the customer sees says the checking fee comes off “if we do the work”. R36 only removes it when at least one job from a price list was done. A completed set-price service would not remove it.
- **Steps:** Customer orders a set-price oil change and adds “Something’s wrong”, turning on “Take the fee off if we do the work”. The shop does the oil change, finds no extra work, and taps Ready. The bill still includes the checking fee.
- **Proof:** Plan R11 line 140; R36 lines 173–176; P15 line 369.
- **Person sees:** They see the fee kept after the shop did work, because the displayed promise is broader than the billing rule.
- **Fix:** Make the rule match the promise: remove the fee when any agreed job on the order is done, including a set-price job.

### S3. A second-country shop’s bill shows in the customer’s own currency in car history

- **What is wrong:** R51 copies the bill into `explorer.service_log.cost`, which has no currency or country. The existing history screen formats cost with the user’s pack currency. A customer using a Jamaican account who orders at a shop in another country would see the shop’s amount with the wrong sign.
- **Steps:** A test customer with a Jamaica pack orders from a shop in the test second country. The order bill is in the shop’s country money. When it lands in car history, History formats `s.cost` with the customer’s pack.
- **Proof:** Plan R51 line 208; §7.2 line 248; done test 31 line 457; current service columns `supabase/functions/explorer/my_vehicle.ts:55,129`; display `apps/plug/src/app/History.tsx:60`; service save has no currency field (`20261225220926_plug_me_and_vehicle.sql:157-164`).
- **Person sees:** The history shows the right number with the wrong currency, or a total that looks wrong next to other history.
- **Fix:** Store the shop country/currency on the order and the history row, and format that row with the shop’s currency; test a cross-country order.

### S4. R45 and R48 contradict each other on keeping a customer’s orders

- **What is wrong:** R45 promises the customer sees their own orders “for as long as they have the account”. R48 says the 12-month clean-up deletes a closed business’s orders. A closed shop’s orders would vanish from the customer’s My orders, and the order reference in car history remains but the order detail is gone.
- **Steps:** Customer completes an order. The shop closes and 12 months pass. R48 cleanup deletes the shop’s order. The customer opens My orders and the order is gone, contrary to R45.
- **Proof:** Plan R45 line 198; R48 line 201; §7.3 line 256; My orders M10 line 336.
- **Person sees:** Their order history silently disappears because a business they used closed.
- **Fix:** The clean-up removes the shop’s identifying/business data but keeps the customer’s anonymised order and bill record until the customer deletes the account; only delete shop-service rows.

### S5. “One open order for the same car at the same shop” is not enforced for a typed car

- **What is wrong:** The claimed partial unique index on `(user_id, vehicle_id, shop)` cannot prevent duplicates for “Another car”, because that car is stored only on the order and `vehicle_id` is null. PostgreSQL unique indexes treat nulls as distinct. The same typed car, or a typed version of the saved car, can be ordered twice at the same shop.
- **Steps:** Customer chooses “Another car”, enters make/model/year/plate, and sends an open order. They send another order with the same car at the same shop. Both have `vehicle_id = null`; the unique index accepts both.
- **Proof:** Plan R14 line 145 (`Another car` kept with order only), R20 line 151, `job_order` line 240; no non-null car key listed.
- **Person sees:** Duplicate jobs at the same shop for the same car, defeating the R20 limit.
- **Fix:** Add a non-null normalised `car_key` (saved vehicle id, or a hash of normalised make/model/year/plate) and make the partial unique index use that key.

### S6. Six-digit order codes can collide, and the plan does not require uniqueness

- **What is wrong:** The order code is six digits and is shown/searched as the order number. The table list names the column but no unique constraint, sequence, or collision retry. A shop searching by the number could get two orders.
- **Steps:** Two orders in the same shop receive the same six-digit code (likely with 100,000 orders if randomly generated). P5 search for that number returns two jobs. A staff member can pick the wrong car/job.
- **Proof:** Plan `job_order` line 240; P5 line 359 (search by order number); done test 34 line 460 (100,000 orders); no unique key stated.
- **Person sees:** Two orders with the same number or search results that cannot be told apart.
- **Fix:** Make the code unique per business with a database sequence/unique constraint, and add a retry test for a collision.

### S7. Searching by plate before “Yes” exposes a plate the shop should not see

- **What is wrong:** R19 and P6 hide plate until the shop says yes. P5 tells the shop to search by order number or plate, without saying this is restricted to accepted/arrived orders. A search over new orders can use hidden plate data.
- **Steps:** A new order is waiting with a hidden plate. The shop types the plate into P5 search. If the search matches it, the shop learns the car is that plate before saying yes, or can filter to it.
- **Proof:** Plan R19 line 150; P6 line 360; P5 line 359; R40/R41 lines 187–188.
- **Person sees:** The shop can see or infer the plate before accepting, contrary to the privacy promise.
- **Fix:** Before a yes, search New orders by order number, service, time and problem area only. Enable plate search only from `accepted` onward and have the server reject plate queries for pre-yes rows.

### S8. There is no per-hour or per-day arrival capacity

- **What is wrong:** R16 allows any customer to choose any open hour, and the shop can only accept or offer a different time. One tap “Yes” accepts every customer who chose 9:00. Opening hours alone are treated as unlimited capacity; there is no blocked day, slot count, or service duration.
- **Steps:** Five customers order an oil change for 9:00 am at one busy garage. The shop taps Yes on all five in one minute. All five arrive at 9:00. Nothing in the plan prevents it.
- **Proof:** Plan R16–R17 lines 147–148; R22 line 155; P5 line 359; R20 only limits *waiting* orders to 50 (line 151).
- **Person sees:** A queue of cars with appointments all at the same hour; customers wait and the shop falls back to phone calls to sort out timing.
- **Fix:** Add a per-shop, per-hour arrival cap set by the manager, count accepted/offered orders in that hour, and remove full hours from M7. Start with a simple cap of one or two; the shop can raise it.

### S9. Order photo uploads have no separate abuse limit

- **What is wrong:** `POST /order-photos` takes authenticated uploads and stores them for 24 hours if not attached. The plan caps photos per problem (4) and per quote line (3), but sets no request rate, size/bandwidth cap, or per-user orphan-photo limit. The per-order limits only apply after a valid order exists.
- **Steps:** A signed-in account calls the photo endpoint repeatedly without placing an order. Every upload is cleaned and stored; no order limit is reached. Storage and processing cost grow, and the account can hold many unattached photos for 24 hours.
- **Proof:** Plan §8 `POST /order-photos` line 286; §7.2 `job_photo` 24-hour cleanup line 243; R20 limits only orders (line 151); R43 is only about failed notices.
- **Person sees:** Not directly visible, but storage costs and upload capacity can be consumed by one account; legitimate users may be slowed.
- **Fix:** Add a per-user hourly upload cap and total unattached-media cap with one shared 429 response, enforce the existing byte limit at the server as well as the phone, and count failed uploads.

### S10. “See it in your car’s history” leads nowhere for a typed car

- **What is wrong:** M8’s Done button always offers “See it in your car’s history”. R51 only adds history for the saved car, and a typed “Another car” is never saved. The button is offered when there is no history row to open.
- **Steps:** Customer uses “Another car”, sends the order, and it is marked Paid. On M8 Done, the main button says “See it in your car’s history”. Tapping it goes to history with no row for the order, or to a non-existent car.
- **Proof:** Plan M8 line 340; R14 line 145; R51 line 208; M10 line 336; current history is keyed by vehicle (`20261225220926_plug_me_and_vehicle.sql:167`).
- **Person sees:** A button that promises a history entry that does not exist.
- **Fix:** For a typed car, replace that button with “View this order” or a plain note that only saved cars go into history.

### S11. Deleting an account during an open complaint erases the evidence

- **What is wrong:** R44 says an open complaint keeps the details until 30 days after it closes. R47 says account deletion erases everything in R44 and leaves the order without a person, with no exception for an open complaint.
- **Steps:** Customer has a completed order and opens a complaint. While the complaint is open, they delete their account. R47 deletes the name, phone, words and photos needed to handle the complaint.
- **Proof:** Plan R44 line 197; R47 line 200; R49 line 204; deletion trigger note line 262.
- **Person sees:** Roam can no longer contact them or verify the complaint, but the complaint remains open with its evidence gone.
- **Fix:** Refuse account deletion while a complaint is open, with the message “Let Roam finish looking at your complaint first”; the customer can still delete once it is closed and the retention period has run.

### S12. The “Not done” reasons are never listed

- **What is wrong:** R36 and P12 require the shop to mark an agreed job “not done” with a reason from a list, but no list is given in the rules, data, server, or screen. The builder would have to invent it, and the customer-facing/history wording is unspecified.
- **Steps:** Shop opens P12 for a job it did not do. They need to pick a reason, but the plan provides no allowed values; the server cannot validate or return them consistently.
- **Proof:** Plan R36 line 178; P12 line 366; `job_line.not_done_why` line 242 but no enum/list.
- **Person sees:** Either free text where the plan promised a list, or no usable way to explain why an agreed job was not done.
- **Fix:** Define the four reasons in the plan and database: “Not needed after checking · Customer said not to do it · Part could not be obtained · Ran out of time”, and show the chosen reason to the customer with the final bill.

## 4. Small

### L1. The six-tap goal is not supported by the time step

- **What is wrong:** The success goal is six taps or fewer with a saved car. M5 has no pre-selected time; it says “Pick a time → M7”, and M7 says “Earliest picks the first”, which implies an extra tap. The minimum flow is then seven taps. **Proof:** Plan goal line 20; M5 line 331; M7 line 333; R16 line 147. **Person sees:** The goal is missed by one unnecessary step. **Fix:** Pre-select the earliest valid arrival time on M5, and let M7’s “Earliest” be the same default.

### L2. The new timer is scheduled before its server route exists

- **What is wrong:** The go-live order puts migrations first and server functions later, while the migration installs `partners-orders` every five minutes. For that interval, the database calls `/jobs/orders` before the new `partners` server exists. **Proof:** Plan §7.3 line 265; §8 line 311; go-live order line 491. **Person sees:** Health shows a failing new job during rollout; no user data is lost, but the stated “each step works with the older one” is not true. **Fix:** Create the cron schedule in a later migration after the new server is deployed, or make the route exist in the old server first.

### L3. A service with no history code contradicts R51’s “one service is added”

- **What is wrong:** R51 says a done order with a saved car adds one service. §7.1 says “A service with no history code adds nothing to the car.” For “Check a car before you buy”, which maps to no code, the plan does not say whether a history row is added with no codes or no row at all. **Proof:** Plan R51 line 208; §7.1 lines 229 and 233. **Person sees:** Either a blank service entry they did not expect or a missing record of a paid job. **Fix:** Keep one history row with the service name and no job codes; it still records the visit and bill, and adds no icons.

### L4. “Words” means two different things in R44 and R45

- **What is wrong:** R44 erases “words”; R45 keeps “the jobs”. Both the customer’s problem text and the shop’s job description are called words in the plan. A builder can erase the agreed job descriptions (breaking the bill) or keep the customer’s problem text (breaking privacy). **Proof:** Plan R44 line 193; R45 line 198; `job_order.problem.words` line 240; `job_line.words` line 242. **Person sees:** A missing job description on an old bill or the customer’s private complaint still readable after erasure. **Fix:** Name the fields explicitly: erase the customer’s problem words and free complaint text; keep the shop’s job descriptions as part of the order/bill, unless they contain personal data, in which case redact them.

## 5. The plan’s facts

| # | Verdict | Proof |
|---|---|---|
| 1 | True | `20261222150508_partners_tables.sql:42-51`; `apps/partners/src/screens/join.tsx:14-16,59-60` |
| 2 | True | `20261222155044_partners_server_functions.sql:112-124`; `join.tsx:49-51` |
| 3 | True | `20261224230122_plug_store_stock.sql:244-249`; `:293-295` |
| 4 | True | `20261224230122_plug_store_stock.sql:66-76`; `apps/plug/src/app/Place.tsx:59-66`; `Shop.tsx:39-41` |
| 5 | True on the test copy; not live | `20261227032207_plug_hold_asks.sql:18-49`; `supabase/functions/explorer/holds.ts:71-100`; `docs/plans/plug-store-stock.md:760-805` |
| 6 | Partly wrong: there is a morning-alert sender, but it is not yet an all-member order sender | `partners/app.ts:212-225`; `20261223151720_partners_phone_alerts.sql:86-88` limits it to opted-in owners/managers and the current push uses a `reorder` channel (`partners/index.ts:28-31`) |
| 7 | True | `docs/service-work-orders-plan.md:5,51` |
| 8 | True | `20261225220926_plug_me_and_vehicle.sql:157-166` |
| 9 | Code true; live count couldn’t check | `apps/plug/src/app/Home.tsx:51`; `Service.tsx:41`; `Help.tsx:21`; no live query run |
| 10 | True | `20261225220926_plug_me_and_vehicle.sql:16-24`; `explorer/my_vehicle.ts:92-124` |
| 11 | True | `explorer/suspended.ts:8-15`; `explorer/switched_off.ts:6-16` |
| 12 | True | `explorer/clean_photo.ts:105-108`; `explorer/explorer_photo_storage.ts:25,77-81` |
| 13 | True | `apps/plug/src/admin/pages/business.tsx:24`; `admin/lib/format.ts:41` |
| 14 | True | `apps/partners/src/screens/join.tsx:59-60`; `docs/plans/plug-website.md:63,96` |
| 15 | Couldn’t check | Live counts were not queried in this read-only review |

## 6. What I tried to break and couldn’t

On the written plan and current code, I found no new break in these:

- **Customer-only ticking (R28):** the role matrix and every server call leave tick to the signed-in customer; staff calls cannot set an answer. The plan’s database rule `done = yes` only with `answer = yes` is the right wall.
- **Wrong-person/wrong-business reads:** the plan keeps 404 for wrong ids, no direct table access not even `service_role`, and server-side record checks. Existing holds code already uses the same pattern.
- **Double taps and retries:** mandatory request keys, one-open partial indexes and `sent_key` cover the normal double-submit cases. I found no ordinary double-submit gap outside the typed-car uniqueness problem in S5.
- **Photo metadata:** the existing cleaner removes JPEG/PNG/WebP/HEIC location/XMP metadata, and the storage links are ten minutes; reusing it does not add a metadata leak.
- **Money arithmetic:** `numeric(12,2)` plus server-side addition is consistent with the project rules; no floating-point sum is proposed.
- **Lock order:** business → shop → order → price list → line has no cycle I can find, and it matches the existing Partners order for shop changes.
- **Parts-only when no mechanic section is turned on:** the map and stock changes are scoped to the new flags; with mechanics off, the existing `partnerShop` path remains. I found no parts-only regression in the plan itself.

## 7. The nine questions

1. **Section 2 facts:** Table above. #6 is overstated as a general order sender, and the live-only counts (#9, #15) couldn’t be checked. The rest are true in the current code.
2. **Section 5 states:** missing endings for customer decline of an offer, post-acceptance time offer expiry, Ready while a quote is open, and any ending for `at_shop`/`working` that does not reach `ready` (M1–M4).
3. **Rules, tables and calls:** the main gaps are the bill formula behind R36 (M12), the history code cap behind R51 (M6), pre-approval in the section backfill (M7), typed-car uniqueness behind R20 (S5), and order code uniqueness (S6). R19’s “last order on that phone” has no named storage field or clear/delete rule either.
4. **Section 9 screens:** a customer cannot answer a post-yes time change; “No” to an initial offer has no clear result; “See it in your car’s history” leads nowhere for a typed car (M2, S10); the P5 plate search leaks hidden data (S7); and P12’s Not done reasons are not defined (S12).
5. **Too much / P1 day one:** nothing obvious in P1 is needed on day one. The bigger scope problem is missing P0 work: an exit for a car left at a shop, per-hour capacity, and a clear closed-quote rule. “Who is working on which job” can stay P1, but with every member allowed to act, the first-wins rule needs to be visible.
6. **Busy garage:** the plan is slower than a phone call at the counter. Every price needs typed lines, photos and urgency; arrival hours have no capacity cap, so a 9:00 am slot can be sold many times; the shop has no quick “block this hour” control. The five-minute alert path can also eat the start of the 30-minute answer window.
7. **Section 11 tests with no rule test:** no direct done test for R5, R10, R12, R18, R29–R31, R37–R38, R42–R43, R46, R48, R50 or R53, and only partial coverage for R51 (saved car only) and R26 (cancel reasons). Test 37 re-runs old checks, not these new rules.
8. **Build order:** the general order (database → server → web/admin → phone → website wording) is right, but the migration that schedules the new timer before its route exists is not (L2), and the older Partners build is not protected from new job alerts (M10). The plan needs a concrete compatibility test for `partners` responses used by the older build, not only the older Roam Plug page.
9. **Unsaid guesses:** that body type on the papers always maps to Car/SUV-or-van/Pickup-or-bus and is available for unmatched/pending cars; that every active member has a registered, alert-enabled phone; that six-digit codes won’t collide; that car history can display a second-country amount; and that Ready automatically ends an open quote. All of these need to be stated and tested.
