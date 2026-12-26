# Driver bank payments — second-opinion review

**Verdict: not ready.** The plan is strong on the basic ledger rule and on several small fixes, but it can pay an approved transfer twice, leave a multi-week transfer half-applied, auto-link the wrong person, and its two privacy fixes do not close the routes they target. **10 High, 8 Medium, 2 Low.**

## 1. What I read, and what I could not check

I read `CLAUDE.md`, `docs/app-pack/app.md`, `docs/app-pack/runbook.md`, the plan, the bank-card sorter and routes, the settlement command controller, period/cash calculations, close and period-lock checks, the driver/roster responses, the driver-profile and offline-save paths, the approval queue, and the relevant migrations. I also ran four small read-only catalog queries on the live project for the current RLS policies and `fleet.can_read_org`; no business rows, balances or ledger sums were read.

I could not check a running build, a screen, a phone, a test copy, any of the proposed tests, a real driver's token, or real bank wording: none of this feature is built. I did not log in as a driver, so the RLS attacks are proved from the policy text plus the JWT claim the code already sets, not from a live driver session. No data was changed; this review is the only file written.

I did not verify the plan's live counts and balances; they are unnecessary for these findings.

## 2. Findings, most serious first

### R-01 — F-04 would let an approved bank payout be paid again. **High**
**Plan:** §12 F-04, and rules 5 and 14.

Today approval marks both the movement and the dual-write transaction as paid (`settlement_commands_controller.tsx:1650-1683`). "Paid" is then calculated only from cleared payout transactions (`packages/finance-core/src/periodShareCash.ts:270-274`, `driverCashPayment.ts:35-41`). The pay path compares the new request only with that paid figure and the residual, with no reservation for an approved payout that is waiting for the bank (`settlement_commands_controller.tsx:626-644`). Once F-04 stops approval counting as paid, the same residual is still on offer and a second payout can be approved. The plan does not name a committed-amount calculation or reserve.

**Fix:** Introduce one database figure for "committed payouts" = cleared payouts plus approved-but-not-yet-cleared payouts, and use it in the residual, pay cap, pay form, close check and F-14 matching. Only clearing moves it into `settlement_paid`; rejection or reversal releases it.

### R-02 — A notice does not stop the same money being logged by hand. **High**
**Plan:** rules 3, 25 and 26; F11–F13.

An unanswered notice is not a close blocker and is not consumed by Collect. The only protection is that Collect opens the notice first (`driver-bank-payments.md:117-118`), but the same screens explicitly offer "Log something else" (`:177`) and "payments already logged → log it now" (`:155`). Logging the bank collect (or cash) does not touch the notice until a later week close, and only if it is a bank collect. The notice stays waiting; accepting it then logs the money again. This is the notice + Collect path the plan says it prevents.

**Fix:** Make posting any collect for a driver consume the matching waiting notice in the same transaction (mark it Received and link it to the resulting transfer), and have the notice acceptance re-check that no collect was posted for it. Closing must not be the first place this is noticed.

### R-03 — A multi-week transfer can be left half-applied and cannot be repaired if a week locks. **High**
**Plan:** §9, "How a transfer over several weeks is saved safely" (`:260-264`), and rule 8.

The plan deliberately commits one part at a time and says finished parts stay. Each collect takes its own week lock and refuses a closed week (`settlement_commands_controller.tsx:364-392`, `settlement_period_freeze.ts:95-135`). If the second week is closed between parts, or a retry hits a locked/frozen week, the first week is already reduced, the payment is incomplete, and "Finish logging" can never finish it because rule 8 forbids the remaining part. There is no cancel/reverse-the-unfinished-transfer path. Reversing one part later creates the same broken state: the group still exists, the notice stays Received, and only the line is released. The shared line-release helper also swallows a failed release and lets the reversal succeed (`bank_line_release.ts:51-54`).

**Fix:** Post the whole transfer, its parts and its bank-line link in one database transaction that locks every target week first; if any week refuses, nothing is posted, and make the KV projection replayable after commit. Treat reversal of any part as reversal/invalidation of the whole transfer, with a recorded reason and a fresh transfer to re-split it.

### R-04 — One transfer can still be linked both as a group and as one of its parts. **High**
**Plan:** §8 item 7 (`:230`).

The existing one-record rule is a unique index on `(organization_id, link_type, link_id)` (`20261214173933_bank_cards_matching.sql:4-6`). A group link uses `driver_transfer` + `driver_payments.id`; a single-part link uses `driver_payment` + a settlement-movement id. Those are different tuples, so the index allows both. They are also two different statement lines, so "under the line claim" does not serialise them. The plan says an SQL check proves it but specifies no key, exclusion or lock that ties a group to its parts. Two lines can therefore prove the same transfer.

**Fix:** Give every driver transfer one canonical group, including a single-week collect, always link a line to `driver_payments.id`, migrate the old `driver_payment` links into that shape, and put the one-line-per-group rule on a unique foreign key from the statement line.

### R-05 — After a week closes, money the bank proves can no longer be recorded. **High**
**Plan:** rules 4, 8 and 25 (`:70`, `:74`, `:117`).

Closing does not wait, which is right, but the plan then says closed weeks take no money. A notice can still be waiting when its week closes (rule 25 says it stays for the owner to answer). When the owner later taps Money received, or a bank line arrives for a driver who had no notice, the week is frozen and the existing collect gate refuses it (`settlement_period_freeze.ts:119`; current collect path `settlement_commands_controller.tsx:546-548`). There is no late-correction route: the notice becomes either a false "Not received" or a dead button, and the real money stays outside the books. This breaks the promise that the statement can prove the money later.

**Fix:** Add one explicit late-receipt correction: when the original week is closed, post a dated receipt in the first later non-closed week for that driver (create its receipt row if needed), visibly tied to the closed week, link the statement line to it, and leave the frozen week untouched. Do not reopen or make closing wait.

### R-06 — "Strong sign" is not unique, so the matcher can auto-link the wrong driver. **High**
**Plan:** rules 11, 12, 17 and 31 (`:79-83`, `:107`, `:125`).

A full name is not an identity: another person with the same first and last name making a same-amount transfer near a logged collect is auto-linked. The learned-name route makes that worse: "sender's name words" are undefined, so common bank words or a name of a relative who paid once can be taught permanently. The reference code is also not unique: if two active drivers share a first name, the rule adds only the last initial, so two drivers with the same first name and last initial receive the same code. A line containing that code is then a "strong sign" for both; with one posted collect it auto-links to that driver even if the other sent it. There is no done-test for either collision.

**Fix:** Auto-link only on a reference owned by exactly one driver across the company (a generated, collision-proof per-driver token, with a unique constraint). Never auto-link on a person's name or a taught name; make both suggestions only. A token resolving to more than one driver must never auto-link.

### R-07 — Earlier matchers still win, so rule 19 can link the wrong kind of record. **High**
**Plan:** rule 19 (`:109`).

The plan puts driver matching after platform payouts and card payments. The current sorter returns as soon as one platform week matches or a transfer rule matches (`packages/finance-core/src/bankStatementSort.ts:196-209`, `:212-229`). A bank payout to a driver on the same amount/date window as one confirmed platform payout is therefore taken by the platform week and marked paid; the driver payout stays waiting. A saved transfer rule can likewise swallow a driver payout. Showing fuel, toll or bill alternatives later does not help once an earlier branch has already returned.

**Fix:** Collect candidates from every family — platform weeks, card pairs, saved rules, driver transfers, driver payouts, fuel, toll, bill — before deciding. Auto-link only when exactly one record in the whole pool fits; otherwise make one suggestion showing every fit.

### R-08 — A common combined bank transfer is not matched to several existing collects, and is offered as a new log. **High**
**Plan:** rule 12 (`:88`) and F5 (`:155`).

A driver with two open weeks commonly pays both in one transfer; the current Collect flow logs one movement per week. The plan's candidate rule compares the line with "one posted bank collect"; `loadDriverPayments` loads exact movement amounts (`bank_cards_routes.ts:671-681`), so two weekly collects whose total equals the line do not match. F5's "payments already logged" therefore does not show them, while the "Log it for …" suggestion can create another set of collects. The new `driver_payments` group only exists for the new notice/line flows; it does not represent existing hand-logged collects.

**Fix:** Build transfer candidates by grouping unlinked posted collects for the same driver whose total equals the line (within the matching window), and show that set as a suggestion. Do not offer "Log it now" while any such plausible existing set is unresolved.

### R-09 — One person can redirect all drivers' payments to a new company account. **High**
**Plan:** rules 27–33 (`:121-128`), F2 (`:139-144`), `PUT .../details` (`:245`).

Typing a number twice only catches a typo. A taken-over manager session with `transactions.edit` can change the account name/number/branch, and every driver's next Pay page then points at the attacker's account with only a "Use this one" note. There is no second approver, re-authentication or cooling-off step. The switch is also weaker than a detail change: moving the "Drivers pay here" flag from an old account to another already-saved account need not change that new account's details, so rule 29's 14-day warning may not appear and rule 28's retype may not run. The driver-side tick is a single staff acknowledgement and cannot prove the driver confirmed a swap.

**Fix:** Put both an account-number change and a change of which account is "pay this one" behind one two-person, MFA-protected change; require re-entry and a fresh driver-facing notice on every switch, including a switch between existing accounts.

### R-10 — The F-09 fix closes one table and leaves three sibling tables exposing other drivers' money. **High**
**Plan:** F-09 (`:352`).

The live policies on all four ledger tables contain the same `jwt_org_id()` branch: `settlement_movements`, `driver_financial_periods`, `settlement_runs` and `settlement_run_rows` (live `pg_policies`; baseline definitions at `20260320000000_baseline_prod_schema.sql:43839`, `:43725`, `:43867`, `:43852`). All four have `security_invoker` public views, and those views are granted to `authenticated` (`:56615`, `:57743-57750`). A driver whose JWT carries the company id can therefore still read other drivers' periods, earnings, balances, settlement runs and run rows after only `settlement_movements` is fixed.

**Fix:** In one migration replace the `jwt_org_id` limb on all four policies with owner/platform access only (the apps use service-role server calls), and add a done-test that a driver login gets no row from any of the four public views.

### R-11 — The new money tables have no declared keys, relationships or per-week uniqueness. **Medium**
**Plan:** §8 items 3–6 (`:223-227`).

The plan lists ids but declares no primary key for notices, payments or parts, no foreign keys from driver, payment, movement or notice, and no unique `(payment_id, week_start)`. Only movement-id uniqueness and `amount_minor > 0` are stated. The database can therefore store two parts for the same payment and week (different movement ids), orphan a part, or accept parts that do not total the payment. "The parts must add up" is left to the server. The new `driver_bank_accounts` also declares no foreign key to the driver or its on-delete action.

**Fix:** Declare the primary keys and foreign keys, a unique `(payment_id, week_start)`, a unique notice-payment link, and a deferred constraint/trigger that refuses completing a payment unless its positive parts total `amount_minor`; give the driver-bank key its deliberate on-delete rule.

### R-12 — Bank details are deleted before the replacement Fleet screen exists, and old Fleet builds lose the details. **Medium**
**Plan:** §12 F-01 and §14 slice 1 (`:344`, `:369-371`).

F-01 and the move are in slice 1; F-14 and F-15 — the Pay form and profile bank-account card — are in slice 3. Until slice 3 the current Fleet screen reads only `driver.bankInfo` (`DriverProfileTab.tsx:457-466`), so after the move the people paying drivers see "Not set" and cannot copy the account. An installed Fleet phone build is not rebuilt by a web deploy. This is a removal before the replacement read path is live, not a safe expand→switch→contract move.

**Fix:** In slice 1 add the secure read endpoint and move the read-only F-14/F-15 display to the new table; keep the old writers writing nothing new, strip output, backfill, verify, then remove `bankInfo` in a later step after both web and phone clients read the new endpoint.

### R-13 — The payment-details form blocks changing the account number. **Medium**
**Plan:** F2 (`:142`) against rules 28–29 (`:122-123`).

F2 says the entered number fails when "last 4 differ from the account's saved last 4". A new account number normally has a different last four; that check makes the promised number change impossible on the same account. If the last four are updated first in another screen, the two entries are no longer checking the same saved record.

**Fix:** On a number change, verify only that the two new entries match and that the person re-entered the complete number; update the account's last-four atomically with it. Use the saved-last-four check only when the number is unchanged.

### R-14 — A payout short by a bank fee is shown as "no payout", with advice that would create a second one. **Medium**
**Plan:** F6 (`:160`) and §11 (`:337`).

F6 lists payouts "of this amount" and, finding none, tells the owner to log a payout from the week and come back. Rule 13 also starts from the same amount. A payout net of a fee differs by the fee; the plan's own edge case says it can be linked by hand with a difference reason, but no screen lists it or lets the owner choose it. Following the empty-state advice would create a second payout for one transfer.

**Fix:** Let F6 list same-driver payouts near the date regardless of a small difference, show the gap, and require a difference reason before linking; never send the owner to create a payout when a plausible one exists.

### R-15 — "Not seen" declares an outbound payout missing after five days, while matching allows ten. **Medium**
**Plan:** F9 (`:170-172`) against rule 13 (`:100`).

A payout can legitimately arrive up to ten days after the payout day under rule 13, but F9 calls it absent once statements cover payout day + five days. It will raise a false "not seen" alert and invite a second payment while the first is still inside its matching window.

**Fix:** Use each direction's full matching window before listing a payment as missing: five days for money in, ten days for money out.

### R-16 — Full account numbers have no stated no-store rule on the Fleet responses. **Medium**
**Plan:** §9 (`:243-257`).

Only `GET /driver-pay-info` is marked `no-store`. The Fleet details read, the driver's own bank-account read, the driver-bank-account read and the account form all return a full number, and none says it must not be cached by the browser or phone WebView. Rule 30's promise is about the Driver app only, and a React memory cache does not prevent the HTTP cache.

**Fix:** Mark every response that contains a full account number `Cache-Control: no-store`; never include one in a prefetched, server-rendered or persisted cache. Keep masked responses everywhere else.

### R-17 — The tests do not exercise the fixes that matter most, and several can pass on the broken paths. **Medium**
**Plan:** §10 (`:277-329`).

There is no test for F-02 (clearing a payout on a closed week changes nothing), F-03 (clearing an approval-pending payout is refused), F-04 (approval leaves the payout unpaid and reserves it against a second pay), F-05 (the Jamaica date boundary), or F-06 (search by payment day). Test 21 only checks that a reversed part returns the line; it does not check the payment/notice/group or re-link, so it passes on the broken state in R-03. Test 19 covers fuel, not the platform/transfer-rule conflicts in R-07. Test 10 cannot pass a week lock mid-retry. Tests 29/31 do not cover a notice plus a manual collect or a notice split across a closing week. No test covers the reference-code collision in R-06.

**Fix:** Add these named transactions as done-tests and assert the opposite side too: no second pay exists, no collect is posted, no other driver's row is visible, and the group has one canonical link.

### R-18 — The 90-day bank-detail deletion has no scheduled job. **Medium**
**Plan:** §8, "Life of records" (`:236`).

The rule says a departed driver's bank row is deleted after 90 days when nothing is owed, but §9 lists no job, no trigger and no owner for that cleanup. "Account deletion removes at once" covers only one route; an ordinary departure will retain the account indefinitely unless someone remembers.

**Fix:** Add a daily database job that deletes only `driver_bank_accounts` rows for drivers with no company, no open balance and no pending notice after 90 days, with a capped batch and a test.

### R-19 — A driver who owes but whose fleet has no pay account gets no button and no explanation. **Low**
**Plan:** D1 (`:197`) and D2 (`:203`).

D1 hides Pay when the company has no pay-here account, so the "Your fleet hasn't added its account yet" state in D2 can never be reached from the only place that offers Pay. The driver sees an amount owed and no next step.

**Fix:** Keep the Pay entry visible in this case and open D2 directly on its no-account state, with a plain "Ask your fleet to add payment details" message.

### R-20 — "The fleet changed its account" bell cannot show once without a per-driver seen marker. **Low**
**Plan:** rule 29, D6 (`:123`, `:213`), and §8 item 1 (`:220`).

The only change data is `details_changed_at` on the account. There is no per-driver record of which account change a driver has already seen. A bell computed from that date alone either repeats every visit, is lost on a new phone, or cannot tell one change from the next.

**Fix:** Store the change id/version and each driver's last-seen change (a small per-company "account version" plus driver seen version is enough); show the bell only when the seen version is older.

## 3. F-01 to F-09

- **F-01 — partly right.** `/drivers` returns raw `payload_json` and `/drivers/roster` adds `bankInfo` with no permission check beyond auth/company (`register_residual_monolith_routes.tsx:2401-2462`, `drivers_roster.ts:443-495`); that is a real leak to any company member, including a driver. The direct-database claim is wrong: `fleet.can_read_org` is only platform staff or the organisation's owner (live function definition), so a non-owner manager or driver gets no rows from `fleet.drivers`. The move to a separate table is the right fix; R-12 covers the unsafe slice order.
- **F-02 — confirmed.** `/verify` saves the KV transaction and movement first, then checks the week lock and freeze (`settlement_commands_controller.tsx:1248-1317`). The fix direction is right; R-01/R-03 cover the remaining shared-clear problems.
- **F-03 — confirmed.** `/verify` never checks `kind`, `approval_state` or that a payout is still pending; it can post an approval-pending payout (`settlement_commands_controller.tsx:1266-1278`, `:1584-1666`). The check must stay, including the new approved-but-uncleared state from R-01.
- **F-04 — confirmed, and the fix is incomplete.** Approval sets `status='posted'` and the KV transaction to Completed for every kind (`settlement_commands_controller.tsx:1650-1683`), including a non-cash transfer. Leaving it pending is right only with the committed-payout change in R-01, otherwise the same week can be paid again.
- **F-05 — confirmed.** `buildDualWriteTx` uses `new Date().toISOString().slice(0,10)` (`settlement_commands_controller.tsx:261`), which is the UTC day, not Jamaica's. Rule 10 is the right correction.
- **F-06 — confirmed.** `loadDriverPayments` filters and slices `created_at` (`bank_cards_routes.ts:680-704`), not the payment day. Use the stored Jamaica payment day and the existing fallback for old rows.
- **F-07 — confirmed.** Saved "ignore" and "transfer" rules return before any other matcher (`packages/finance-core/src/bankStatementSort.ts:196-209`). Rule 18 fixes ignore rules, but transfer rules still need the all-candidate rule in R-07.
- **F-08 — confirmed; fix incomplete.** Reversal calls `releaseBankLinks` only when the original kind is `collect` (`settlement_commands_controller.tsx:1168-1177`). Adding payout/transfer types is not enough: one reversed part needs the whole group handled (R-03), and the release helper currently swallows a failed release (`bank_line_release.ts:51-54`).
- **F-09 — confirmed; fix incomplete.** The live `settlement_movements_org_select` policy has the `jwt_org_id()` branch; driver creation sets the same company id in app metadata (`register_residual_monolith_routes.tsx:2486-2488`). The same branch exists on three sibling financial tables (R-10), so fixing one policy leaves other drivers' money readable.

## 4. What the plan gets right and must not change

- The core rule: a logged driver payment is recorded once, a bank line only links to it, and a payout linked to the bank is never also an expense.
- A bank line never creates a payout; paying keeps its limits and approval. A notice is not money and blocks nothing.
- Ambiguity must become a suggestion, never an automatic link. The one-line-per-record idea and the unlink-with-a-reason flow are right; the database key and group model need the fixes above.
- No auto-link for cash collects, and no auto-link to a payout waiting for approval or rejected.
- A missing statement must not delay closing. Keep that rule, and add the late-receipt correction in R-05 rather than making close wait.
- J$ amounts kept in whole cents, oldest open week first, an editable split before saving, and the owner's "Not this one"/"Unlink" choices.
- A driver's "I sent it" never changes a balance. Showing a changed-account note, checking a changed driver account before the first transfer, masking to last four for read-only roles, logging changes with last four only, and keeping the bank details away from existing list rows are all correct.
- No new ledger reads or screen-side money sums. Keep the existing database calculation and make the new payment/parts tables feed it, not a second arithmetic.

**Cut or move for the first slice:** learned payer names and "Not seen in the bank" are P1 and add the most uncertain matching/RPC surface; move them out of slice 1. Move F-14/F-15's read-only account display into slice 1 with F-01 (R-12). Keep F-02, F-03, F-04 and their tests in the first slice; do not trade those fixes for drawings or the later driver-owned-account form. Driver's own account can stay in slice 3, but only after the safe read path exists.

## 5. Three biggest worries

1. **A payout approved is not the same as a payout reserved.** The current system treats approval as payment; F-04 removes that without adding a committed amount, so the same week can be paid twice. The same weak "one record" identity and partial transfer logic make the second pay look legitimate.
2. **The matcher's "proof" is mostly a name and an amount.** A shared reference code, a common full name, a learned word or a platform payout of the same amount can auto-link the wrong record. Ambiguity only works if every matcher and every existing record is in the same decision; the plan's ordered returns are not.
3. **The plan fixes the first table it found, not the whole exposure.** The RLS branch still exposes periods and runs, the replacement bank-details UI arrives two slices late, and a single taken-over account can change where all drivers are told to send money.
