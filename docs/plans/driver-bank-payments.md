# Driver bank payments: in and out, matched to the bank

Size: **Full** (money + bank details). Apps: Roam Fleet, Roam Driver, shared server and database.

## Where we stopped (26 Dec 2026)
**LIVE on 26 Dec 2026** (PR #225): all six database files, the server and the web, together with the week calculator fix and the calculator lock. Left: the owner uploads Roam Driver 42 (1.0.41) to Play, sets the account drivers pay into, and a new Roam Fleet phone version is still to be built. The go-live order below is kept as the record.

- **Database files:** `20261226024347_driver_bank_payments.sql` (slices 1 and 2) and `20261226105822_driver_own_bank_account.sql` (slice 3), then `20261226115411_bank_payments_not_seen.sql` (slice 4, read only), `20261226124232_week_calc_change_during_calculation.sql` and `20261226131531_recon_functions_server_only.sql` go first. Live order: those five, then server, then web, then a Driver phone release (D1 to D5 are only in the Driver app). **`20261226105823_remove_old_driver_bank_copies.sql` goes last**, once the server and web are live.
- **Decided in slice 3:** the first account a driver ever adds also needs "I checked this with the driver"; accounts copied from the old records don't. The server refuses a bank payout to an account nobody checked, for one driver, for several at once and from Log cash. Fleet drivers lose the old Bank tab (its save was always refused for them); independent drivers keep it.
- **Decided in slice 4:** a payment with no method saved is never listed (nobody said it went by bank); cards need no statement; a line someone marked "not business" is offered by Find it too, with **Open**, because that is often why a payment looks missing; a whole transfer over several weeks is one row. On a phone the 30/60/90 filter shows only when more than 5 are listed.
- **Joined on 26 Dec:** this branch also carries the week calculator fix (`week-calc-race`, its SQL must run before the server code) and the calculator lock (`recon-queue-lockdown`). They go live together from here.
- **Checked on live, read only, 26 Dec:** no waiting payouts and no bank line linked twice, so the new unique indexes will build. Look again on the day.
- **Real phone, 26 Dec:** the Play-style build of Roam Driver opens and D1 to D5 work on an Android 15 phone (again on the joined version; taking and sending a photo not tried).
- **Before the SQL goes live:** merge the latest main, and look read-only for two waiting payouts on one driver and week (the new unique index would stop the SQL).
- **Added while building slice 2:** the receipt is saved as a storage key (`receipt_key`), not a link; "I sent it" carries the total the driver saw, and is refused if what they owe changed; `/driver-pay-info/seen` clears the driver's bell on every phone; a waiting message is asked about before the same money can be logged a second time.
- **Checks:** `pnpm check:driver-bank:api` (on freshly reset data, with the week calculator off), `pnpm check:driver-bank`, `pnpm check:driver-pay-account`, `pnpm check:driver-not-seen` (on its own: the list is the whole company's), and `playwright.driver-offline.config.ts pay-fleet`. Run the sets that pay the same drivers one after the other: two saves for one driver at once are refused on purpose.
- **Fixed by the joined calculator work:** if the week calculator is working on a week when a payment is saved, that week is worked out once more, so the balance no longer keeps the old amount.

This repository is public: no real names, account numbers or balances in this file, in tests or in reports.

---

## 1. Goal
**A driver can send what they owe to the company's bank account, the fleet can pay a driver by transfer, and the bank statement proves both without hand searching.**

- **For:** the fleet owner and manager (Fleet), fleet drivers (Driver).
- **Problem removed:** drivers have no account to send to; the owner has to remember who sent what; an uploaded statement never looks for driver money.
- **Works when:** in one month's statement, every driver transfer in or out is linked or suggested with the right driver, none is counted twice, and no week waited for a statement to close.

## 2. Today
| What | How it works now | Where |
|---|---|---|
| Money in from a driver | Open the line → "A driver paid me" → pick a logged payment of the same amount, or log one now for one week | `apps/fleet/src/components/business-finance/bank-cards/DriverPaidDialog.tsx`; server `bank_cards_routes.ts` (`/lines/:id/driver-payments`, `/driver-payment`) |
| Automatic sorting on upload | Payouts, fuel, toll and gas card top-ups, bills, rules, bank fees. **Driver money is not looked for, in or out** | `packages/finance-core/src/bankStatementSort.ts` |
| Paying a driver by bank | Saved as waiting; "Awaiting bank" until someone marks it cleared by hand. Not connected to the statement | `settlement_commands_controller.tsx` `/pay`, `/verify` |
| Collecting by bank | Counts at once, with an optional reference | same file, `/collect`; Week step 7 `ReconSettlementStep.tsx` |
| Company account | Bank name, nickname, last 4 digits only | `fleet.money_accounts` |
| Driver's own account | Fleet shows it. The only form is in the independent driver's profile, so a fleet driver has nowhere to enter it | `DriverProfileTab.tsx`, `IndependentProfilePage.tsx` |
| Driver sees what they owe | Fleet Settlement → Cash settlement, per week | `apps/driver/src/components/fleet/FleetSettlementPage.tsx` |

**Live data, read only, 25 Dec 2026** (since Nov 2025):
- 1 bank account. Statement lines run up to 30 Nov 2026.
- 14 posted collects, all cash. No collect by bank has ever been logged.
- 47 posted pays: 38 cash, 8 with no method, 1 bank transfer (no reference).
- 88 money-out and 55 money-in lines are marked "not business".
- One driver's name is on 20 money-out lines that are **not** driver pay. A name by itself proves nothing.
- `fleet.driver_maintenance_notifications` is empty, and nothing in the Driver app shows it. The Driver app has no phone push.

## 3. Users and permissions
| | Company account number | "I sent it" notices | Log / clear / match driver money | Driver's own account |
|---|---|---|---|---|
| Fleet owner | see, change (`settings.edit`) | see, answer | yes | full number |
| Manager | see | see, answer | yes (`settlements.*` or `transactions.edit`, as today) | full number |
| Accountant | last 4 only | see | no | last 4 only |
| Viewer | nothing | nothing | no | nothing |
| Fleet driver | the one "drivers pay here" account of **their own** company | own only | no | own only |
| Independent driver, signed out, another company | nothing | nothing | no | nothing |

The server takes the driver and company from the sign-in, never from the request.

## 4. Scope
**Core loop:** driver owes → sees the account → sends → says so → fleet confirms → balance clears → statement proves it.

| P0 | P1 | Later |
|---|---|---|
| Statement matching, in and out | "Not seen in the bank" list | Reading the amount off the receipt photo by itself |
| Company account details, shown to own drivers | | Phone push alerts |
| "I sent it" and the fleet's answer | | Paying through a bank connection; learning the name each driver's bank prints |
| One transfer covering several weeks | | |
| Driver's own bank account, for being paid | | |
| Privacy, payout and date fixes (F-01 to F-10) | | |

P1 is the last slice.

**Reused, not rebuilt:** the collect, pay, verify and reverse steps; "A driver paid me"; the suggestion panel with "others that also match"; the one-line-per-record database rule; the private photo upload; both bells; the Week step 7 overlays.

## 5. Rules
### Money
1. **Counted once.** A driver payment is one logged collect. The bank line only links to it. It is never also income.
2. **A driver payout is never also an expense.** A money-out line linked to a payout can't be recorded as a bill, and the panel doesn't offer it.
3. **"I sent it" changes no balance.** Only the fleet's "Money received", or a bank line, does.
4. **A week never waits for a statement.** The owner checks the bank app, taps Money received, and closes. The statement comes later and only proves it.
5. **Oldest week first.** A transfer fills the oldest open week that owes, then the next. Shown before saving; the owner can change the split. Example: owes J$2,000.00 (7 Dec) and J$2,450.75 (14 Dec), sends J$3,000.00 → J$2,000.00 to 7 Dec and J$1,000.00 to 14 Dec; J$1,450.75 is still owed.
6. **Money no open week can take is kept, never forced onto a week.** Too much sent, or money that arrives after its week closed: the extra is saved as **"Kept for the next week"**, seen by the fleet and the driver. When the driver next owes, step 7 offers **Use J$… already received**. It can also be given back (F6). It never blocks a close, and a closed week is never touched. (Putting extra on a week can trip the "cash returned is more than the driver held" close blocker, which Pay and Collect can't clear.)
7. **Too little sent:** log what came; the rest stays owed.
8. **Closed weeks take no money.** See rule 6.
9. All amounts are whole cents. Weeks + kept + given back = the transfer, exactly. The database refuses anything else.
10. **One payout at a time.** While a payout for a driver's week waits for the bank or for approval, no second one can be saved for that week. The server and the database both refuse it.
10a. The payment's day is the **bank day** when it comes from a line, the **sent day** when it comes from a notice, otherwise today in Jamaica.

### Matching
11. **Signs a line belongs to a driver:**
    - **Code:** that driver's reference code (rule 31). It belongs to one driver only.
    - **Full name:** first **and** last name, as whole words, and no other driver in the company has the same two names.
    A first name or last name alone never counts.
12. **Money in**

| Found | Roam does |
|---|---|
| Same amount as **one** logged bank payment, code or full name in the line, bank day within 5 days, and no other line or record fits | Links it by itself. No money changes: the driver was already credited |
| Several logged payments of **one** driver, none linked yet, that add up to the line | Suggests the set. "Log it now" is not offered while such a set fits |
| Same amount as one or more logged bank payments, no sign or further apart (45 days before to 30 after) | Suggests; the owner picks |
| No logged payment, but a waiting "I sent it" of the same amount | Suggests "Driver says they sent this". Accepting = Money received + link |
| No notice, code or full name, and the driver owes on an open week | Suggests "Log it for …", with the split |
| No notice, no sign, exactly one driver owes exactly this amount (one week or all their open weeks) | Suggests, marked "Only the amount matches" |
| Two or more fit | Suggests the nearest, lists the others |
| None | To review, as today |

13. **Money out**

| Found | Roam does |
|---|---|
| Same amount as **one** payout **already cleared**, its reference or the driver's full name in the line, bank day 2 days before to 10 after | Links it by itself |
| Same amount as **one** payout **still waiting**, and its **reference** is in the line | Links it and marks it cleared |
| Same amount, waiting, only the name fits | Suggests "Link and mark cleared". A name alone never moves money: the same person can also get private transfers |
| Same amount and no sign, or more than one record **or line** fits | Suggests; the owner picks |
| A payout to a driver near the day, up to J$1,000 or 5% apart (the smaller) | Listed in F6 with the gap; linking needs a reason, as today |
| No payout near that amount | **Nothing.** A driver's name alone never makes a suggestion |

14. A payout **already cleared by hand** is matched the same way; only the link is added. This is the common case, because a week can't close while a payout waits.
15. A payout **waiting for approval** or rejected is never matched or cleared.
16. **Cash collects are never auto-linked.** They stay pickable in "A driver paid me" (a driver may pay cash in at the bank counter).
18. **Saved rules** (not business, transfer, record). If a rule and a driver match both fit, the line is **suggested** with both, never hidden by the rule and never auto-linked.
19. **All matches are gathered before deciding.** For a line that isn't a platform payout or a card payment by its own words, driver money, fuel, tolls, gas card, bills and rules are looked up together. A driver match links by itself only when nothing else fits; otherwise one suggestion lists them all.
20. **Late logging.** Matching also runs again for waiting lines of that amount when a collect, pay, clear or notice answer is saved. No button needed.
21. Same data, same result: re-uploading adds nothing and changes no link.

### Notices ("I sent it")
22. The amount is **not typed**: it is what the driver owes (one week, or all open weeks). If they sent another amount, they attach the bank receipt and the fleet enters the amount from it. (House rule: drivers never type a number a photo can give.)
23. States: **Sent** → **Received** or **Not received**. A driver can't delete or edit one. "Not received" needs a reason, which the driver sees; they can then send a new one.
24. Up to 3 can wait per driver. A second one for the same weeks while one waits is refused: "You already told your fleet about this."
25. A waiting notice blocks nothing, and is not a close blocker. If its week closes first, it can still be answered: the money is kept for the next week (rule 6).
26. **While a notice waits, no driver payment can be logged without answering it.** Every way in (Collect, several at once, Log cash, bank line) is refused with "NOTICE_WAITING" until the person says: **This is that money** (the notice becomes Received, in the same save) or **This is other money** (the notice stays). Answering a notice also refuses if what the driver owes changed since the screen opened, and shows the new figure.

### Company account
27. Only the **owner** can change where drivers pay. One account per company is "Drivers pay into this account". It must be an active bank account (not a card) with name, bank, branch, number and type filled.
28. Changing a detail **or moving the switch to another account** needs: the full number typed twice, a sign-in no older than 15 minutes (else "Sign in again"), and two-step sign-in where the company requires it. It is written to the activity log (who, when, last 4 before and after; never the full number), and every owner and manager gets it in the bell. (A second approver isn't required: many fleets have one owner, who would be locked out.)
29. For 14 days after any change **or switch**, the driver's Pay page says "Account changed on Sat 26 Dec. Use this one." and the bell shows it once.
30. The number is never saved on the phone. No signal → the page says it needs signal. An old saved number could send money to the wrong place.
31. **Reference code:** one fixed code per driver: first name + 2 digits, e.g. `ANDRE47`. Made by Roam, unique in the company (the database refuses a repeat), never reused for another driver. Banks may cut it off, so it helps matching but is never required.

### Driver's own account
32. The driver types it twice. Fleet sees "Changed on …" on Pay for 14 days, and must tick "I checked this with the driver" before the first transfer after a change. (Changed bank details are the usual payout fraud.)
33. Pay by bank with no account saved is still allowed: "No bank account on file".

## 6. Screens: Roam Fleet
Desktop and phone. Look: the existing Bank & Cards and Week Recon look. The desktop top menu is not touched. Every state below also has: loading, failed with Try again, no permission.

**F1. Accounts tab (changed).** Each bank account card gains:
- a "Drivers pay here" chip on the chosen one;
- **Payment details** button → F2.
- If no account is chosen and the company has drivers: one line at the top, "Drivers can't see where to send money yet", with **Add payment details**.

**F2. Payment details (new; full page on phone, pop-up on desktop).**
- Fields: Name on account, Bank (filled, read only), Branch, Account number, Account number again, Type (Savings / Chequing), switch "Drivers pay into this account".
- Buttons: **Save**, **Cancel**. Leaving with changes asks first (in-app).
- Errors by the field: numbers don't match; only digits, 5 to 20; the full number is missing. The account's last 4 is updated from it in the same save, so the two can't differ. (Not compared with the old last 4: a new account has new ones.)
- A manager sees the page without the number fields' edit, with "Only the owner can change this".
- Turning the switch on when another account has it: "This replaces <nickname>". Turning it off: "Drivers will no longer see an account".
- Shows a preview of what a driver sees.

**F3. Payment panel: suggestion (changed).** New suggestion kinds, using today's panel:
- "Payment from <driver>": weeks and split, the reasons ("Same amount", "Name on the transfer", "Driver said they sent it on Mon 21 Dec", "Only the amount matches").
- "Payout to <driver>": week, amount, logged day, "Waiting for the bank" or "Already cleared".
- Buttons: **Confirm** (log and link, link, or link and clear), **Change weeks** → F5, **Not this one**, and **Link this** on each other match.

**F4. Payment panel: To review (changed).**
- Money in: "A driver paid me" stays, opens F5.
- Money out: new button **I paid a driver** → F6. "Record expense" and "Not business" stay.

**F5. "A driver paid me" (changed).** Order: notices waiting for this amount → payments already logged → log it now.
- Log it now: pick the driver → the weeks fill oldest first → each week has an editable amount → "Left over J$…" must be J$0.00.
- **Kept for the next week** line: anything the weeks can't take.
- Payments already logged that together make this amount are shown as one set with **Link these**; then "Log it now" is hidden.
- Button: **Log it and link**. Disabled with the reason until it adds up.
- Replaces today's "This is more than owed; split it in the cash wallet" dead end.

**F6. "I paid a driver" (new, same shape as F5).** Lists bank payouts near this day, waiting and cleared, 45 days before to 30 after: same amount first, then near amounts with the gap shown ("J$50.00 less") and a reason needed. Also lists money kept for a driver: **Given back**. **Link** on each. Only when nothing at all is near: "No payout is logged near Mon 21 Dec. Log it from the week first, then come back." with **Open Driver Settlements**. It never creates a payout: paying has its own limits and approval.

**F7. Settled view (changed).** Heading "Driver payment" or "Driver payout"; one row per week; **Open week**; **Unlink**.
- Unlink text: "The payment goes back to To review. The logged payment stays; reverse it in Driver Settlements if it was wrong." A cleared payout stays cleared.

**F8. Transactions tab (changed).**
- The To review and Suggested counts include the new kinds.
- "Accept picked" skips suggestions that would log new money: "Open these one by one: they log a driver payment."
- **Not seen in the bank (n)** button, only when n > 0 → F9.

**F9. Not seen in the bank (new sheet).** Bank collects and payouts that a full statement should show but doesn't: driver, week, amount, day, days waiting (chips at 30, 60, 90).
- Row button: **Find it** (that amount's unlinked lines ±45 days) → link. Second button: **Open week**.
- Listed only when saved statements of **every** active bank account cover the payment day + 10 days without a gap (the longest time a match can take). Otherwise it is not "missing" yet.

**F10. Upload result (changed).** Adds "Driver payments: n linked, n to confirm" to the summary.

**F11. Week step 7 (changed).**
- A driver with a waiting notice shows "Says they sent J$… on Mon 21 Dec". Main button becomes **Check payment** → F12. Collect moves behind it as "Log something else".
- A driver who owes and has kept money: **Use J$… already received**.
- Pay is refused by the server, not only hidden, while a payout waits.

**F11a. "They said they sent money" (new small step, inside Collect and Log cash).** The waiting notice, then **This is that money** or **This is other money** (rule 26).

**F12. Check payment (new overlay over the week, or over Driver Settlements).**
- Amount, sent day, weeks and split, reference, receipt photo if any. If the driver said the amount differs: an empty amount field, "Type the amount on the receipt".
- "Look in your bank app first."
- Buttons: **Money received**, **Not received** → reason (required) → **Tell the driver**. Close with ✕.
- Someone else already answered: shows their answer, no buttons.

**F13. Driver Settlements (changed).** Collect side gains a "Drivers say they sent (n)" group using F12. "Awaiting bank" rows say "The statement clears this too". A "Kept for drivers (n)" group: driver, amount, day received; **Use it** when they owe, **Given back in cash** with a reason. It is money the company holds for the driver, never income.

**F14. Pay form (changed: Week step 7 and Driver Settlements).** When Bank transfer is picked, shows the driver's account with **Copy** on the number, or "No bank account on file". The "changed" tick from rule 32.

**F15. Driver profile → Bank account (changed, slice 1).** Same card, reading the new private table; full number only for people who can edit drivers; "Changed on …". Read only: the driver owns it.

**F16. Bell (changed).** "<Driver> says they sent J$…" → F12. One row per notice, gone when answered. Viewer and accountant roles don't get it.

## 7. Screens: Roam Driver
Phone only, Cockpit look, light and dark. Fleet drivers only.

**D1. Fleet Settlement (changed).** When they owe on open weeks: **Pay J$…** button on the newest card (total of all open weeks) and in the breakdown sheet of a week (that week only). Weeks with a waiting notice show the chip "Sent, waiting". Not shown when they owe under J$1.00. When the fleet has no pay-here account it still opens D2, which says so: "Your fleet hasn't added its account yet. Ask them to." Kept money shows as "J$… kept for next week".

**D2. Pay your fleet (new page).**
- Amount to send; which weeks, when more than one.
- Account: Name, Bank, Branch, Account number, Type, Reference. **Copy** on number, name and reference (says "Copied").
- Main button **I sent it** → D3.
- States: loading; no signal ("You need signal to see the account"); failed + Try again; no account set ("Your fleet hasn't added its account yet"); nothing owed any more; account changed note.

**D3. I sent it (new sheet).** Day sent (Today, Yesterday, or pick; up to 14 days back, never ahead) · "Did you send J$…?" **Yes** / **A different amount** · receipt photo (optional for Yes, required for a different amount).
- Button **Tell my fleet**. While sending it is disabled; a second tap does nothing. No signal: the button says it needs signal and what was filled stays.
- After: "Sent. Your fleet will check their bank." → D1.

**D4. Payment notices (in D1's breakdown sheet, new rows).** Sent day, amount, state: Waiting, Received on …, Not received: "<reason>" with **Send again**.

**D5. My bank account (new, Profile).** Row "Bank account: ••1234" or "Add, so your fleet can pay you". Form: Name on account, Bank, Branch, Account number twice, Type. **Save**. After saving: masked, **Change**. Needs signal; not saved on the phone.

**D6. Bell (changed).** "Your fleet didn't get your payment" (until opened), "Payment received" (once), "Your fleet's account changed" (once). Worked out from the server answer, like the other bell rows. No amounts on the lock screen, because there is no push.

**New or changed:** Fleet 17, Driver 6.

## 8. Data
New tables in `fleet`, **service role only** (row security on, no policies, all rights revoked from `anon` and `authenticated`), reached through definer functions or `public.fleet_*` views granted to `service_role` only. All have `organization_id`.

1. **`money_account_details`**: `account_id` (key, → `money_accounts`, delete with it), `account_name`, `branch`, `account_number`, `account_type` (savings, chequing), `drivers_pay_here`, `details_changed_at`, `version`, `updated_by`, timestamps. **One `drivers_pay_here = true` per company** (unique index). Kept apart from `money_accounts` so no existing list can leak the number. `version` goes up by 1 on every change or switch.
2. **`driver_bank_accounts`**: `(organization_id, driver_id)` key, same detail columns, `details_changed_at`, `checked_by`, `checked_at`.
   - Slice 1: copy from the drivers' `payload_json.bankInfo` where the driver has a company. Nothing is deleted yet.
   - Slice 3, once Fleet web and the Fleet phone app both read the new table: remove `bankInfo` from those records. Independent drivers' records are left alone.
3. **`driver_payment_notices`**: `id` (key), `driver_id`, `weeks` (jsonb: week + owed amount, as shown when sent), `amount_minor` (null = different amount), `sent_on`, `reference_code`, `receipt_url`, `client_key`, `status` (sent, received, not_received), `reason`, `payment_id` (→ `driver_payments`, unique), `answered_by`, `answered_at`, `driver_seen_at`, `created_at`.
   - Unique `(organization_id, driver_id, client_key)`. Index `(organization_id, status, created_at)`. Received needs a `payment_id`; Not received needs a reason.
4. **`driver_payments`**: one transfer. `id` (key), `driver_id`, `amount_minor` (> 0), `kept_minor` (≥ 0), `returned_minor` (≥ 0), `paid_on`, `source` (line, notice, existing), `source_id`, `status` (posted, reversed), `reversed_reason`, `created_by`, `created_at`. Unique `(organization_id, source, source_id)` while posted.
5. **`driver_payment_parts`**: key `(payment_id, week_start)`; `payment_id` → `driver_payments` (no delete), `movement_id` → `ledger.settlement_movements` (**unique while the transfer is posted**), `amount_minor` (> 0).
   - A check at commit refuses a posted transfer unless parts + kept + returned = amount.
6. **`driver_reference_codes`**: `(organization_id, driver_id)` key, `code`. Unique `(organization_id, code)`. Rows are never deleted.
6a. **`driver_account_seen`**: `(organization_id, driver_id)` key, `version`. For the "account changed" bell.

Driver ids in Fleet are text and older records can carry a second id, so there is no foreign key to `fleet.drivers`; the posting function checks the driver is in the company, and an SQL check looks for strays.

7. `statement_lines.link_type` also allows **`driver_transfer`** (→ `driver_payments.id`), **`driver_payout`** (→ the pay movement) and **`driver_return`** (→ `driver_payments.id`, kept money given back). Unlinking keeps the transfer, except one made only to group payments already logged (`existing`): that group ends and its payments can match again. **`driver_payment` is removed**: every driver payment, one week or many, logged before or now, is linked through a transfer. No live line uses the old kind (checked 25 Dec 2026), so nothing needs moving; the migration stops if it finds one. Because a collect can be in one posted transfer only, and a transfer on one line only, the database itself makes double linking impossible.
8. New read `fleet.bank_driver_match_pool(p_org, p_from, p_to)` (max 200 days): posted bank collects not reversed and not in a transfer, **posted transfers with no line yet** (a notice the fleet accepted before the statement came), bank payouts not reversed, not awaiting approval and not linked, waiting notices, codes, active drivers' names. Fixed order.
9. New read `fleet.bank_payments_not_seen(p_org)` for F9.

9a. New rule on `ledger.settlement_movements`: one `pay` with status `pending` per company, driver and week (unique index). None is pending on live today.

Settlement movements stay in `ledger.settlement_movements`; no new column. `paidOn` and `driverPaymentId` go in its `metadata`.

Life of records: notices, payments and parts are never deleted. A daily database job (at most 100 rows a run) deletes the bank account row of a driver who left the company 90 days ago, when nothing is owed either way, no money is kept and no notice waits. Receipts follow the existing file rules. Account deletion removes the bank row at once.

## 9. Server
Shared money steps move out of `settlement_commands_controller.tsx` into **`settlement_money_actions.ts`** so `fleet-pay` and `fleet-ops` run the same code: `recordCollect`, `recordPayout`, `clearPayout`. Same checks, same results; existing tests must pass unchanged.

| Call | Who | Does | Retry safety |
|---|---|---|---|
| `GET /bank-cards/accounts` | view | as today + `driversPayHere`, `detailsSet`. Never the number | read |
| `GET /bank-cards/accounts/:id/details` | owner, manager | full details | read |
| `PUT /bank-cards/accounts/:id/details` | owner (`settings.edit`) | rule 28 checks, saves, logs last 4 | same input = same result; stale `updatedAt` → 409 |
| `POST /bank-cards/statements` | edit | sorting now includes the driver pool. Clears matched waiting payouts after lines are saved | file and line fingerprints, as today |
| `GET /bank-cards/lines/:id/driver-options` | edit | everything F5 and F6 list, plus who owes | read |
| `POST /bank-cards/lines/:id/driver-transfer` | edit + collect right | F3 / F5: logs or groups the weeks, links | one save; `source = line` |
| `POST /bank-cards/lines/:id/driver-payout` | edit + pay right | links, clears if waiting | key `bank-clear:<movement id>` |
| `POST /bank-cards/lines/:id/driver-return` | edit + pay right | kept money given back | one save; refuses more than kept |
| `POST /driver-payments/:id/given-back` | pay right | kept money handed back in cash, with a reason | one save; refuses more than kept |
| `POST /driver-payments/:id/use-kept` | collect right | puts kept money on an open week that owes | one save; refuses more than kept or owed |
| `POST /driver-payments/:id/reverse` | `settlements.reverse` | takes the whole transfer back, with a reason | repeat = same |
| `GET /bank-cards/not-seen` | view | F9 | read |
| `GET /driver-payment-notices` | view | waiting ones, for F11, F13, F16 | read |
| `POST /driver-payment-notices/:id/received` | collect right | logs the weeks, marks received, re-matches | one save; `source = notice` |
| `POST /driver-payment-notices/:id/not-received` | collect right | reason 3 to 200 letters | only from Sent, else 409 with the answer |
| `GET /driver-pay-info` | driver | owes per open week, account, code, changed date, own notices | read; `no-store` |
| `POST /driver-pay-info/sent` | driver | saves a notice; amounts worked out on the server | `client_key` |
| `GET` / `PUT /driver-bank-account` | driver | own only; answer is masked after saving | stale → 409 |
| `GET /drivers/:id/bank-account` | `drivers.view`; full number needs `drivers.edit` | F14, F15 | read |
| `POST /drivers/:id/bank-account/checked` | pay right | rule 32 tick | repeat = same |

**A transfer is saved all at once, or not at all.** One database function, `fleet.post_driver_transfer`:
1. Locks every week in the transfer, oldest first, then the line and the notice.
2. Refuses the whole thing if any week is closed or locked, if what is owed changed, if the line or notice is already used, or if a collect is already in a transfer.
3. Writes the collects, the transfer, its weeks, the line's link and the notice's answer together.

The server runs the same freeze, lock and close-hash checks as today first. The wallet record (`transaction:` row) and the week's recalculation follow straight after the save. If that second part fails, the money is safe and the week is marked "still updating"; the next read, payment or close for that driver and week finishes it first. It uses the collect's own id, so finishing it twice changes nothing.

**Clearing from the bank:** link and clear are also one save. If the clear is refused, nothing is linked and the line becomes a suggestion with "Couldn't clear it: <why>".

**Reversing:** a collect that belongs to a transfer can't be reversed alone. **Reverse** takes back the whole transfer in one save: every week, the kept money, the line (back to To review with the reason) and the notice (back to Sent, with the reason). If one of its weeks is closed, it is refused: "Reopen that week first". A new split is a new transfer. A failed line release fails the whole reverse; it is no longer swallowed.

**Every way to log a driver payment goes through these steps:** `/collect`, `/runs` (several at once), Log cash (`POST /transactions`), the bank line and the notice.

**No-store:** every answer that can hold a full account number is sent `Cache-Control: no-store` and is never prefetched or saved on the device: the company details, the driver's own account, `/drivers/:id/bank-account` and `/driver-pay-info`.

Never logged: account numbers, receipt links, names with amounts. Driver calls are limited to 10 notices a day per driver.

Disk IO: no ledger reads added. All reads carry company + dates or a fixed limit.

## 10. Stories and done-tests
Each is a script or SQL check. Fake names and accounts only.

**Statement, money in**
1. A bank collect of J$2,450.75 logged on 21 Dec; the statement has J$2,450.75 on 22 Dec with first and last name → linked by Roam; driver balance unchanged; no income added.
2. Same, with only the last name in the line → suggested, not linked.
3. Two drivers each logged J$5,000.00 → suggested with both listed.
4. Nothing logged, a notice waits for that amount → suggested; Confirm logs once, links, and the notice says Received.
5. Nothing logged, the code is in the line, the driver owes two weeks → oldest first, parts add up to the cent.
6. J$3,000.00 against J$2,000.00 + J$2,450.75 → J$1,450.75 left on the newer week.
7. More than owed → the open weeks go to J$0.00 and the extra shows as "Kept for the next week"; no week goes over and no close blocker appears. Next time the driver owes, **Use** takes it off; it can't be used twice or beyond what is kept.
8. A collect is logged **after** the upload → the waiting line becomes linked or suggested without a button.
9. The week closed before the money was found → the closed week's figures and close record are unchanged; the money is kept and the line is linked.
10. The second of two weeks is closed or changed just before saving → nothing at all is saved. The save works but the week's recalculation is made to fail → the next read finishes it, once.
11. Confirm pressed twice, or from two browsers → one payment, one link.
12. A cash collect of the same amount → never auto-linked.

**Statement, money out**
13. A waiting bank payout with its reference in the line → linked, cleared, week residual 0. The same with only the name → suggested, not cleared.
14. A payout cleared by hand, then the statement → linked; nothing else changes, even with the week closed.
15. A payout waiting for approval → not matched, not cleared.
16. A line with a driver's first and last name but no payout of that amount → no suggestion at all.
17. A "not business" rule fits and so does a payout → suggested.
18. A linked payout can't be recorded as an expense.
19. A fuel fill and a payout of the same amount on the same day → suggestion with both.

**Undo, repeat, not seen**
20. Unlink, then upload the same file → nothing changes.
21. Reverse a two-week transfer → both weeks owe again, the line is in To review with the reason, the notice is back to Sent, and a new split can be saved. Reversing one of its weeks alone is refused. If the line can't be released, nothing is reversed.
22. Two drivers with the same first and last name → never linked by name. Every driver's code is different, and a saved repeat is refused by the database.
23. A logged bank payment with statements covering it + 10 days and no line → in Not seen. On day 9, with a gap in statements, or with a second account without a statement → not listed.

**Company account and notices**
24. A driver sees only their own company's account. Another company's driver, an independent driver and a signed-out person get nothing.
25. Viewer and accountant never receive the full number in any answer (checked in the raw response).
26. Turning on a second pay-here account turns the first off; there are never two. A switch shows drivers the changed note, asks for the full number and a fresh sign-in, and is refused for a manager.
27. Changing the number: the driver sees the changed note; the log has last 4 only.
28. No signal: Pay shows no number; nothing about it is in the phone's storage.
29. "I sent it" twice quickly → one notice. The balance does not change.
30. A different amount without a photo → can't be sent.
31. Money received → balance drops, chip gone, bell says received. Two staff at once → the second sees the first one's answer.
32. Not received → the driver sees the reason and can send again.
33. The driver changes week amounts in the request → the server uses its own numbers.
34. The week closes normally with a notice still waiting.

**Driver's own account**
34a. A notice waits and someone uses Collect, several at once, Log cash or a bank line → refused until they answer; "This is that money" leaves one payment and one answered notice.
34b. A notice is accepted after its week closed → kept, week unchanged. A notice is accepted, then the statement comes → the line links to that same payment.

**Payouts and undo safety (new)**
34c. An approved bank payout still waits for the bank. A second Pay for that week, from any screen, two at once or in a batch, is refused. Reject or reverse frees it.
34d. Mark cleared on a closed week → an error, and the payout and wallet record are byte-for-byte unchanged. On a payout waiting for approval → refused.
34e. At 8 pm Jamaica time a payment is saved on today's date, and is found by its payment day.
34f. One payout and one platform payout, or one saved rule, fit the same line → one suggestion with both.
34g. Two logged payments of one driver add up to the line → offered as a set, "Log it now" hidden; after linking, neither can be linked alone (tried straight in the database too).
34h. A payout J$50.00 above the line → listed with the gap; linking needs a reason.
34i. The 90-day job deletes only the bank account it should; one with money kept, owed or a waiting notice stays.

35. The driver saves it; Fleet's Pay form shows it with the "changed" tick; after the tick it doesn't ask again.
36. As a driver, viewer and manager: `/drivers` and `/drivers/roster` carry no bank details; saving a company driver can't put them back; the independent driver's own profile still works. A driver login gets no row straight from the database for drivers, driver weeks, payments, or payment runs.

**Regression**
37. Existing Bank & Cards, settlement, Week step 7 and close tests pass. Uploading an old statement on the test copy gives the same links as before for everything that isn't driver money.

**Screens**
38. Every screen and state in §6 and §7 passes the screen checker at 393 × 852, 820 × 1180 and 1440 × 900 (Driver: phone only, light and dark).

**Can't run on the test copy:** a real bank transfer with a real bank's wording; copy and photo on a real phone (short real-phone list before the Play upload).

## 11. Edge cases settled
- **A relative or friend sends it:** the name won't match; the notice or the amount still suggests it.
- **Cash paid in at the bank counter:** no name; amount-only suggestion.
- **The same amount every week:** the day window decides; two in the window → suggestion.
- **Transfer lands days later or over a holiday:** 5 days for auto, 30 for suggestions.
- **The bank sends it back:** the money-out line is matched to nothing; the owner reverses the collect, which releases the first line.
- **A bank fee on a payout:** its own line, a bank fee as today. A payout short by a fee: linked from F6 with a difference reason.
- **A credit card statement:** driver matching runs on bank accounts only.
- **Balance changes between Pay and "I sent it":** the notice keeps what was shown; the fleet's screen shows both.
- **Driver leaves the company while a notice waits:** the fleet can still answer it.
- **Jamaica time:** all days are America/Jamaica; bank days are used as printed.

## 12. Findings (each with one fix)
- **F-01 High, privacy. Any signed-in member of the company can receive every driver's bank details.** `GET /drivers` (`register_residual_monolith_routes.tsx:2401`) and `/drivers/roster` (`drivers_roster.ts:443, 495`) check only sign-in and company, and return `bankInfo`. The database itself is not open: `fleet.drivers` can be read directly only by the company's owner and platform staff (`fleet.can_read_org`, checked live). **Fix:** copy company drivers' details into `driver_bank_accounts`; take `bankInfo` out of both answers and out of every company driver save; Fleet's read-only card uses the new route. All in slice 1. An old Fleet phone app shows "Not set" until it updates; that is accepted, because leaving the leak open is worse. The old copies are deleted in slice 3.
- **F-02 High, money. "Mark cleared" changes the payout before it checks the week lock.** `/verify` (`settlement_commands_controller.tsx`, from 1192) saves "Verified" and `posted`, then runs the frozen and locked checks. On a closed week it answers with an error after changing the record. **Fix:** in `clearPayout`, run every check and take the week lock first.
- **F-03 High, money. "Mark cleared" doesn't look at approval.** A payout waiting for approval can be cleared by `/verify`, skipping the approver. **Fix:** `clearPayout` refuses anything but a posted-able bank payout with approval `none` or `approved`, and any kind other than pay.
- **F-04 Medium, money. An approved bank payout counts as paid at once.** Approve sets `posted` and "Completed" even for a transfer, while smaller ones wait for the bank. **Fix:** approving a non-cash payout leaves it waiting for the bank; the statement or "Mark cleared" finishes it. Goes in **together with F-10**, never before it.
- **F-05 Medium, dates. The payment day uses world time.** `buildDualWriteTx` takes today in UTC, so after 7 pm in Jamaica it saves tomorrow. **Fix:** rule 10a.
- **F-06 Medium. Logged payments are searched by when they were typed**, not when paid (`loadDriverPayments` filters `created_at`). **Fix:** use the payment day, falling back to the Jamaica day of `created_at`.
- **F-07 Medium. A saved "not business" rule runs before every match**, so it can hide a real payout to someone whose name is also on private transfers. **Fix:** rule 18.
- **F-08 Low. Reversing only releases bank lines for collects.** **Fix:** release the new kinds too, and fail the reverse when the release fails (`bank_line_release.ts` swallows it today).
- **F-09 Low, privacy. A loose database rule that isn't reachable today.** The row rules on `ledger.settlement_movements`, `driver_financial_periods`, `settlement_runs` and `settlement_run_rows` would let anyone whose sign-in carries the company id see every row. It is not open now: the sign-in roles have no right to read those tables, and a trial read as a signed-in member was refused (live, 25 Dec 2026). One careless grant would open it. **Fix:** in one migration, drop the company-id part from all four rules and take the unused rights off their public views.
- **F-10 High, money. A waiting payout doesn't stop a second one.** Pay (`settlement_commands_controller.tsx`, about 626) and several-at-once `/runs` (about 1450) compare only with money already cleared. A bank payout that waits leaves the full amount on offer. `/runs` also never checks the approval limit. **Fix:** rule 10 in `recordPayout`, used by both, with the database rule in §8 9a; `/runs` uses the same approval check.

**Outside focus:** the independent driver's bank form saves through `POST /drivers`, which needs `drivers.create`; the driver role doesn't have it, so it likely fails. Not fixed here.

## 13. Removed, merged, improved
| What | Change | Why |
|---|---|---|
| "More than owed; split it in the cash wallet" | Removed | F5 splits it there |
| `bankInfo` inside company drivers' records | Moved to its own table | one place, right people only |
| `/lines/:id/driver-payments` | Replaced by `driver-options` | one call for notices, logged payments and who owes |
| Two copies of "clear a payout" | One shared step | same checks from the week and from the bank |

**Improved:** a mistaken link is undone in one place; "Awaiting bank" clears itself.

## 14. Build order
Each slice works on its own and is proven before the next.

1. **Slice 1: safe base + statement matching.** F-01 to F-10; tables 2 and 4 to 6; `link_type`; matching rules; F3 to F8, F10, F15, kept money in F11 and F13. No phone update needed. Tests 1–3, 5–22, 34c–34h, 36, 37.
2. **Slice 2: company account and "I sent it".** Tables 1 and 3; F1, F2, F11 to F13, F11a, F16; D1 to D4, D6. Tests 4, 24–34b.
3. **Slice 3: driver's own account.** F14; D5; the 90-day job; delete the old `bankInfo` copies. Tests 34i, 35. Goes in the same Driver version as slice 2.
4. **Slice 4: "Not seen in the bank".** F9. Test 23.

Inside each: data → server → screens → tests.

**Drawings needed** (Stitch; new file per app and device; existing looks):
- Fleet desktop, 7: F2, F3 (money in), F3 (money out), F5, F9, F12, F14.
- Fleet phone, 7: the same.
- Driver phone, 5: D1, D2, D3, D4, D5.
- Total 19. Loading, empty, error and no-signal use the apps' shared states. F1, F4, F6, F7, F8, F10, F11, F11a, F13, F15, F16 and D6 are small changes in the present look.

**Drawings done (25 Dec 2026), 19 of 19 looked at.** Stitch account: deeki. Look = drawing, facts = this plan.
- Fleet desktop, project `9439665510045070840`: F2 `1d33e267f274448fa06c9e8abc661682`, F3 in `1f6a28477d4345ceafed395a859ded79`, F3 out `472524aa5dc747598bde2f62b32746a3`, F5 `5e273c126392465b9a38c2496919a012`, F9 `a7b1bfb888f14aecbf5903e3e50962c1`, F12 `4c84ab72356940cf871f8b98a973c72a`, F14 `4a653940b68340a4904227d3433d818b`.
- Fleet phone, project `5497851751453727102`: F2 `cc3040777b5247488367fcdc62771c83`, F3 in `3b5a205a5f4a452495c40b5189205eff`, F3 out `06b9c5e0d7734f798394ae93b5e524ee`, F5 `0e57e3681fca4dab8af4bfc0ca16f041`, F9 `b3157eb71abd40f280b94cf76ac4850b`, F12 `3d7ac160b312472bb649f0a049522606`, F14 `c590f3192fbb495b938d10c512f94910`. (F3, F5, F9 and F14 are corrected versions; ignore the older copy of each.)
- Driver phone, project `3902373168435352371`: D1 `563fbd99b88a41e9a99d5cf4b54e727e`, D2 `bd16a86ac2324f738c74437eae3c3ec4`, D3 `77fe2217fd5044edbd8690ba9378c713`, D4 `e984a8e102e6452ab5d4acfe93a5b889`, D5 `c49363bafe1048ceb4283f2ed90013f6`.
- Put right while building, do not copy: the top menu behind the desktop pop-ups (keep the real menu; Bank & Cards sits under Business Finance); the doubled down arrow on the select in desktop F14 and D5 (one arrow); buttons shorter than 44px on desktop or 48px on phone; amber, not peach, for waiting chips on desktop.

Skills when building: backend-engineer, be-domain, be-validation, acct-reconcile, acct-payouts, acct-ledger, sec-access, sec-privacy, ops-migrations; then frontend-engineer, ui-designer, ux-*; then qa-tester, code-reviewer.

**Other work touching the same files:** none known on 25 Dec 2026. Check again before slice 1 (`bank_cards_routes.ts`, `settlement_commands_controller.tsx`, `bankStatementSort.ts`).

## 15. Out of scope
Moving money through a bank connection; mobile money and cheque matching; delivery couriers; independent drivers; reminders to drivers who owe; phone push; reading the receipt photo by itself; changing how settlements are worked out.

## 16. Biggest risks
1. **Wrong driver, or money counted twice.** Held by: automatic links never log new money, all-at-once saves, one transfer per line in the database, tests 1–12 and 34a–34g.
2. **Bank details reaching the wrong person, or being swapped by a thief.** Held by: separate service-only tables, F-01, typed twice, changed notes, tests 24–28 and 35.
3. **Moving collect and clear into shared code breaks week closing.** Held by: existing tests unchanged, test 37.

## 17. Second opinion (DSH, 25 Dec 2026): each finding checked against the code
| Finding | Result |
|---|---|
| R-01 second payout possible | **Right, and wider:** it can happen today with any waiting bank payout. F-10. Solved by "one payout at a time" instead of a new reserved figure |
| R-02 notice + Collect | Right. Rule 26, F11a |
| R-03 transfer half saved | Right. One database save; whole-transfer reverse |
| R-04 linked twice | Right. One link kind for all driver payments |
| R-05 money after a week closes | Right. Kept for the next week, instead of forcing it onto a later week that may owe nothing |
| R-06 wrong driver by name | Partly. Codes are now unique, shared names never count, learned names dropped. A full name still links money already logged, because no balance changes; it can no longer clear a payout |
| R-07 earlier matches win | Right. Rule 19 |
| R-08 two payments, one transfer | Right. Offered as a set |
| R-09 swapped company account | Partly. Owner only, fresh sign-in, bell to owner and managers. No second approver: a one-owner fleet would be locked out |
| R-10 other tables readable | **Not reachable today;** a trial read was refused. Loose rule tidied as F-09, now Low |
| R-11 missing keys | Right. Added; the driver link is checked by the save, since driver ids are text with older second ids |
| R-12 bank details gone too early | Right. F15 moves to slice 1, old copies deleted in slice 3 |
| R-13 new number refused | Right. F2 |
| R-14 payout short by a fee | Right. F6 |
| R-15 "not seen" too early | Right. 10 days for both ways, so there is one rule |
| R-16 no-store | Right. §9 |
| R-17 missing tests | Right. 34a to 34i added, 7 to 26 tightened |
| R-18 90-day job | Right. §8, slice 3 |
| R-19 no button | Right. D1 |
| R-20 bell repeats | Right. `driver_account_seen` |
| Plan's F-01, direct database reading | DSH was right that this part of my finding was wrong. Corrected |
