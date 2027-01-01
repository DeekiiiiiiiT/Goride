# Second opinion: Roam Fleet Rental plan

Reviewed 31 Dec 2026 against `docs/plans/fleet-rental.md` at code `b22ea7f8b`. Code and migration reads only. I did not query live data, so I could not verify “3 companies, 6 drivers and 2 cars”; the database claims below are verified from schema and code only.

Each problem has one fix. “Must fix before building” means the plan cannot be built as written without creating wrong money, a dead end, or a security hole.

## 1. Facts and findings that are wrong or incomplete

### P01 — F1 is not fixed by telling the person to try again
**Level:** must fix before building

**What happens:** The login is marked as a provisioned fleet owner before the company save; a retry hits the “already provisioned” path and returns success without retrying the company save. The company stays as rideshare and the person is not told.

**Steps:** Sign up as Rental; let `ensureCustomerOrganization` or the following `organizations.update` fail; the `catch` only logs; sign in again and retry; `isFleetOwnerProvisioned` returns true at line 148.

**Proof:** `supabase/functions/_fleet-server/fleet_owner_provision.ts:148`, `:238`, `:250-275`; plan `docs/plans/fleet-rental.md:440`.

**Fix:** Make provisioning one transactional/idempotent server operation: create or update the company and its lines before writing the owner app metadata, and on retry repair the existing company instead of returning early.

### P02 — There is no second permission list to add to
**Level:** fix during building

**What happens:** The plan says to add permissions to “both lists” and test that they match. The server does not keep a role-permission list: it imports `hasPermission` from the client catalog. Adding a second server list recreates the drift the plan says it is preventing.

**Proof:** `supabase/functions/_fleet-server/rbac_middleware.ts:18`, `:354-355`; plan `:26`.

**Fix:** Add permissions and role grants only in `packages/auth-client/src/permissions.ts`; in the server extend the `Permission` type and keep one test that every route permission exists in the catalog.

### P03 — Section 9.6 misses these places
**Level:** must fix before building

**What happens:** Rental-only and mixed companies still get rideshare defaults, dropped service lines, missing menus, staff roles, or rideshare money. The list in the plan is not complete.

**Missed server files:** `recon_close_workflow.ts:161,223`; `week_close_recon.ts:60,75,80,212`; `week_close_lock.ts:22,42,92`; `week_close.ts:1627,2713`; `recon_indrive_logged_days.ts:34`; `late_rows_forward.ts:243`; `workforce_invite_routes.ts:62,106-110,227,243`; `workforce_lifecycle_routes.ts:192,221,253,346`; `workforce_link.ts:40-44`; `fleet_tag_routes.ts:327`; `access_resolution.ts:207`; `earnings_week_seal.ts:55`; `fuel_period_routes.ts:315,548`; `fuel_week_prepare.ts:573`; `business_finance_week_read.ts:224`; `register_residual_monolith_routes.tsx:9687` (`alsoDrive` default); `_shared/transportKinds.ts:19` (rental still closed); `rush_rollout_admin.ts:116-126` (`parseServiceLinesInput` filters rental; `primaryBusinessTypeFromServiceLines` returns rideshare for every non-rush line).

**Missed client files:** `apps/fleet/src/services/weekCloseApi.ts:209,281,328`; `apps/fleet/src/components/auth/signup/FleetOwnerSignupComplete.tsx:197` (hard-codes `businessType: 'rideshare'`); `apps/fleet/src/components/auth/FeatureFlagContext.tsx:36,57`; `apps/fleet/src/contexts/ServiceLineScopeContext.tsx:35-36`; `packages/platform-ops-ui/src/contexts/ServiceLineScopeContext.tsx:12-50`; `apps/fleet/src/components/layout/sidebarGating.ts:15-20`; `fleetNavModel.ts:114,143`; `apps/fleet/src/components/settings/ServiceLinesSettingsCard.tsx:35`; `apps/fleet/src/components/settings/FleetSetupChecklistCard.tsx:56-57`; `apps/fleet/src/components/vehicles/add-vehicle/AddVehicleFlow.tsx:977-984`; `apps/fleet/src/App.tsx:170` (rental falls to enterprise); `apps/fleet/src/utils/vocabulary.ts:213`; `apps/fleet/src/services/data-export.ts:163`; `apps/fleet/src/services/api.ts:713,2136`; `packages/types/src/vehicle.ts:163`; `packages/finance-core/src/reconSources.ts:10,61,71,77`.

**Missed SQL defaults/constraints:** `public.try_claim_week_close` and `release_week_close_lock` default to rideshare (`20260320000000_baseline_prod_schema.sql:12498,15032`); `fleet.trips.service_line` default/check (`:3109-3113`); `fleet.vehicles.service_lines` default (`:21650,21662`); `fleet.workforce_invites` and `workforce_memberships` checks (`:21683,21711`); `fleet.join_requests` check (`:21149`); `organizations.service_lines` default (`:25707`); fuel reconciliation, toll reconciliation, external-source and week-run service-line checks (`:27075,30256,30584,30717,30765`).

**Proof:** paths and lines above; plan `:357-361`.

**Fix:** Add all of these to the foundation change list, and make `rental` an explicit value in every service-line type, default and check that is used by a company that can rent cars; leave driver-week tables without rental rows only by explicitly skipping them, not by falling through to rideshare.

### P04 — F4 targets the wrong Balance Sheet
**Level:** must fix before building

**What happens:** The Balance Sheet does not read `ledger.accounts.account_class`. It is built from Set-up assets/loans and `svc_fs_balance_extras`. Changing `_infer_account_meta` for `rental_deposits` will not put deposits on the Balance Sheet at all, and the new rental lines have no data path into the sheet.

**Proof:** `supabase/functions/_fleet-server/statements_reports.ts:158-172`, `:256-289`; `packages/finance-core/src/statements/balanceSheet.ts:41-60`, `:136-160`; plan `:443`.

**Fix:** Extend `svc_fs_balance_extras` and `BalanceSheetInput` with rental cash not banked, renter debt, deposits held and paid ahead, and add them as explicit short-term asset/liability lines on the Balance Sheet.

### P05 — Profit & Loss and Cash Flow have no rental income
**Level:** must fix before building

**What happens:** `business_finance_totals` has no `rental_income` key and sums only `other_income`; the P&L line keys are a fixed list and contain no Rental line; the Cash Flow labels have no `rental_money` entry so matched rental lines fall to “Other money in” or “Other costs paid”. The Rental scope is also discarded by `loadBusinessFinanceSummary` because it accepts only rideshare/rush. Adding `rental` to the service-line case (F3) does not create any of these lines.

**Proof:** `supabase/migrations/20261230173422_uber_corrections_count.sql:120-165`; `packages/finance-core/src/statements/profitLoss.ts:44-60`, `:245-251`; `packages/finance-core/src/statements/cashFlow.ts:71-90`; `supabase/functions/_fleet-server/business_finance_week_read.ts:224`; plan `:264-266`, `:441-442`.

**Fix:** Add an explicit rental income/deferred income contract to `business_finance_totals` (signed by direction), a `rental` P&L line and its totals, a `rental_money` Cash Flow label, and accept `rental` in the scope normalizer.

### P06 — The ledger has no revenue or expense account for rental
**Level:** must fix before building

**What happens:** The only rental accounts listed are `rental_owed`, `rental_income`, `rental_deposits` and `rental_clearing`, and the plan says never use shared `platform:` accounts. `_infer_account_meta` classifies every `org:*` account as an asset, so `rental_income` is an asset; an `operating_expense` write-off has no expense account. An “opposite record” that only flips a direction field, without swapping debit and credit, does not reverse the ledger.

**Proof:** plan `:242`, `:317`; `supabase/migrations/20260320000000_baseline_prod_schema.sql:6133-6170`; `ledger.entry_direction` at `:6380-6404`.

**Fix:** Add `org:<id>:rental_income` as revenue, `org:<id>:rental_writeoff` as expense and an explicit unearned/paid-ahead liability; every rental entry must name both debit and credit accounts, and an undo must swap those accounts as well as reverse the direction.

### P07 — F8 and F9 do not attribute rental toll and fuel costs
**Level:** must fix before building

**What happens:** `loadTollFleetCost` ignores service line once allowed and sums all company tolls; the ledger toll cost has no rental service-line tag, so a Rental view either returns 0 (F8 as written) or includes rideshare tolls. Fuel is still taken from driver weeks, and a rental-only company has no driver weeks. Adding a “fleet pays” allocation does not put either cost in the Rental view.

**Proof:** `supabase/functions/_fleet-server/business_finance_week_read.ts:242-303`; `supabase/migrations/20261212170254_toll_fleet_cost_refund_once.sql:13-80`; plan `:448-449`.

**Fix:** Stamp every toll entry and every no-driver fuel entry with an organisation-owned service line (`rental` or `rideshare`) at the source, and make the cost queries filter by that stamp, excluding those rows from the rideshare view.

### P08 — F7's 14-day claim is false for the existing licence upload, and the reader is not gated
**Level:** must fix before building

**What happens:** The existing driver licence upload calls `api.uploadFile` with no evidence metadata; `/upload` defaults `retentionClass` to `permanent`. Reusing it would keep a renter's licence photos forever, not remove them after 14 days. The existing `parse-document` route requires only sign-in (no `rentals.licence`, no company check) and sends the photos to OpenAI.

**Proof:** `apps/fleet/src/components/drivers/AddDriverModal.tsx:258-263`; `supabase/functions/_fleet-server/register_residual_monolith_routes.tsx:5271`, `:5410-5435`; plan `:321-324`, `:446`.

**Fix:** Create the two new private purposes with an explicit licence deletion date and scheduled file+row deletion, and add a rental-specific reader route that checks `rentals.licence`, company scope and redacted logging before calling the reading service.

### P09 — “All tolls have a driver” is not true of the schema, and the no-driver path is a guess
**Level:** must fix before building

**What happens:** `toll.charges.driver_id` is nullable, and a rental car is deliberately unassigned. “Fleet pays” on a charge with no driver is admitted as untested; every rental toll will use it. Toll matching, sealed-week behaviour and the allocation path may assume a driver.

**Proof:** `supabase/migrations/20261112183806_toll_v2_foundations.sql:50-72` (`driver_id text`, nullable); plan `:456`.

**Fix:** Make the no-driver, fleet-bear path a first-class tested case in the toll command, matcher and sealed-week guard before rental uses it, and add a database check that a rental-attached toll has no driver bearer.

### P10 — A rental-only owner is made a driver
**Level:** must fix before building

**What happens:** Provisioning defaults `alsoDrive` to true and creates a driver role and driver profile. A rental-only company therefore starts with a driver week and driver screens, and the plan's “rental-only has no driver weeks” is false.

**Proof:** `supabase/functions/_fleet-server/fleet_owner_provision.ts:140`, `:220`, `:304-345`; `supabase/functions/_fleet-server/register_residual_monolith_routes.tsx:9687`; plan `:361`, `:432`.

**Fix:** Set `alsoDrive` to false for any company whose service lines contain only `rental`, on every sign-up door, and add a test that no driver profile, role or week is created.

### P11 — The rental-only shell hides Rentals and keeps rideshare
**Level:** must fix before building

**What happens:** `hasSharedOps` is true only when rideshare or rush is visible, so a rental-only company has no Fleet Ops menu and cannot see the new Rentals item. The feature-flag context and service-line scope default to rideshare; `FleetOwnerSignupComplete` writes `businessType: 'rideshare'`; the vehicle picker offers only rideshare and rush, so rental cars default to rideshare or drop out of `fleet_domains`. This is a menu and data-attribution failure, not a cosmetic one.

**Proof:** `apps/fleet/src/components/layout/sidebarGating.ts:15-20`; `fleetNavModel.ts:114,143`; `FeatureFlagContext.tsx:36,57`; `apps/fleet/src/contexts/ServiceLineScopeContext.tsx:35-36`; `packages/platform-ops-ui/src/contexts/ServiceLineScopeContext.tsx:12-50`; `FleetOwnerSignupComplete.tsx:197`; `AddVehicleFlow.tsx:977-984`; `fleet_domains.ts:172-175`; plan `:67`, `:138-144`.

**Fix:** Make `rental` a first-class service line in the shell type, scope, feature flags, sign-up completion, sidebar gate and vehicle picker, and render Fleet Ops with the Rentals item when the company has `rental`.

### P12 — A rental-only company cannot add staff
**Level:** must fix before building

**What happens:** Staff invites and memberships accept only `rideshare` and `rush_delivery`; the route rejects anything else and the two database checks enforce the same list. The owner cannot invite a manager, accountant or viewer to a rental-only company, and a mixed company cannot add a rental-only staff seat.

**Proof:** `supabase/functions/_fleet-server/workforce_invite_routes.ts:62`, `:106-110`; `workforce_lifecycle_routes.ts:192,221,253`; `workforce_link.ts:40-44`; `20260320000000_baseline_prod_schema.sql:21149,21683,21711`.

**Fix:** Add `rental` to the workforce service-line checks, invite/lifecycle routes and access resolution, and explicitly refuse driver-week creation for a rental-only membership.

## 2. The 12 musts: ways they fail

### P13 — An overdue car's hold expires, so it can be booked again
**Level:** must fix before building

**What happens:** The old hold ends at `due_at + hours`, and only bookings starting within 24 hours are refused. After 24 hours overdue, a new booking can be saved for a car that is still out. The exclusion constraint sees no overlap because the old hold was not extended.

**Steps:** Hand over a car due Monday; it is not returned; on Wednesday save a booking starting Thursday. The old hold ended Monday, the 24-hour rule no longer applies, and the new hold is accepted.

**Proof:** plan `:224-229`; `rental_holds` described at `:296`; existing `btree_gist` at `20260320000000_baseline_prod_schema.sql:162` is not enough without an open-ended hold.

**Fix:** Keep the Out rental's hold open until the actual return, then shrink it to `back_at` in the same transaction as take-back; refuse every new hold on a car with an open Out rental.

### P14 — A shop job in the way never becomes a hold
**Level:** must fix before building

**What happens:** The plan says a shop job makes a hold only if dates are free, and otherwise is saved without one. A booking that overlaps the shop dates stays live, and another new booking can later be saved into the same shop dates because there is no shop hold.

**Proof:** plan `:230`, `:296`; `rental_holds` overlap rule is the only integrity rule.

**Fix:** Always create the shop hold in the same transaction as the job; when existing bookings overlap, mark and release those booking holds in that transaction so the jobs and booking both show the conflict.

### P15 — “Change car” after pickup has no legal status or hold transition
**Level:** must fix before building

**What happens:** The status table allows Booked→Out and Out→Returned only. “The first is taken back, the second handed over, same rental” would go Out→Returned→Out, which the database refuses; the first car's hold is released and the second acquires none under the stated rules.

**Proof:** plan `:157-170`, `:191`, `:383`; `rental_holds` at `:296`.

**Fix:** Add an exchange action that keeps the rental in Out, closes the first car's handover and hold and opens the second car's handover and hold atomically, with a separate per-car km/fuel record.

### P16 — Take-back and the nightly job both write missing days
**Level:** must fix before building

**What happens:** Take-back writes “whatever is left” as a row dated the return day; the nightly job fills every missing day for the rental. If the job does not exclude Returned/Closed rentals, the same unpaid days are written twice. There is no unique `(rental_id, day)` key on the daily income rows.

**Steps:** Return a 5-day rental on day 3; take-back writes days 3–5 as one return-day row; nightly job sees missing days 4 and 5 and writes them again.

**Proof:** plan `:255-259`, `:351-352`; no daily-row uniqueness in section 8.1 (`:289-301`).

**Fix:** Give every income row a unique `(organization_id, rental_id, day_or_remainder)` key, let take-back write only the days not already written and mark the remainder once, and restrict the nightly fill to rentals still Out.

### P17 — Cancelled and Not picked up rentals cannot be closed
**Level:** must fix before building

**What happens:** Status has no transition from Cancelled or Not picked up to Closed. Any deposit or payment taken before a cancellation or no-show stays held, the rental stays open, the car cannot be freed for the company to stop renting, and the operator has no screen to return or keep the money.

**Proof:** plan `:157-170`, `:115`, `:380`, `:423`.

**Fix:** Add a “Settle cancellation/no-show” action from Cancelled and Not picked up to Closed that returns or keeps the deposit, records the retention as income, and releases the hold.

### P18 — The cancellation fee cap has no agreed fee to cap
**Level:** must fix before building

**What happens:** The rule caps a cancelled/missed-pickup fee “up to what was agreed on the booking”, but S3 has no cancellation/no-show fee field and the bookings table has no field for it. Staff cannot know the cap or prove the renter agreed.

**Proof:** plan `:44-45`, `:202`, `:380`; table `rentals` at `:294`.

**Fix:** Add cancellation and no-show fee terms to the booking, show them in S3 and the agreement, and make the server cap the fee at the saved term.

### P19 — A deposit can be paid out twice, and “Pay ahead” has no storage
**Level:** must fix before building

**What happens:** `rental_refund` is not tied to a payment purpose, so staff can return a deposit through “money back” and then through “Return deposit”; only `rental_deposit_out` is checked against held. `Pay ahead` is in the rule but has no field in `rental_payments`, no entry type and no control in S8. A payment can therefore be recorded as a deposit, a rental payment, or an overpayment with no single rule.

**Proof:** plan `:249-251`, `:259-261`, `:300`, `:118-119`.

**Fix:** Link every refund/return to an original payment and purpose, derive held and overpaid from those links, refuse any payout above the unreturned amount of that purpose, and add a `paid_ahead` payment purpose and S8 toggle.

### P20 — Writing off debt can create an expense for rent never earned
**Level:** must fix before building

**What happens:** Owed includes the full agreed price, but P&L counts only days used. Cancelling a 30-day rental after one day and writing off the full Owed books an expense for 29 unearned days, while income has only one day. There is also no expense account in the stated ledger list.

**Proof:** plan `:259`, `:251`, `:317`; P&L daily rule `:255`.

**Fix:** On cancellation or write-off, first cancel the unearned future days (no income and no receivable), then write off only earned charges to the new `rental_writeoff` expense account.

### P21 — Extra charges and late tolls land in the wrong period
**Level:** must fix before building

**What happens:** Late charges are dated the day they are added, not the day of the late return/damage; a December rental charged in January moves December income and cost into January. The plan claims a finished month never changes, but it has no month lock and explicitly reopens Closed rentals for late charges. For tolls it also knowingly splits the cost (old date) and renter income (new date) across months.

**Proof:** plan `:258-259`, `:166`, `:239`; existing lock is week-based (`finance_period_lock.ts:1-30`).

**Fix:** Date each extra charge and its income on the event date (late return, offence or damage date), and on a closed period post a dated correction in the open period while keeping the closed period unchanged.

### P22 — Toll import charges the driver before the rental attach runs
**Level:** must fix before building

**What happens:** The tariff import immediately runs the toll matcher; the plan's rental toll attach is in the 00:25 nightly job. A toll on a rental car can be allocated to a driver before the rental job sees it, and the later “skip until decision” rule cannot undo that.

**Proof:** `supabase/functions/_fleet-server/toll_v2_import_controller.ts:108`; `toll_v2_matcher_run.ts:46-91`; plan `:351-352`.

**Fix:** Add the rental-out check to the matcher's allocation eligibility and block any driver allocation for a charge whose car was on rental at `occurred_at`, before the matcher can store a decision.

### P23 — A closed toll week or a driver already charged leaves the renter toll on the driver
**Level:** must fix before building

**What happens:** When the week is sealed or the driver has already been charged, the plan says the toll “is not moved” and is merely listed under Needs a look. That violates the stated rule that a renter's toll never lands on a driver and never changes a closed week; there is no correction path and the renter may never be charged.

**Proof:** plan `:237-239`; `20261118000711_toll_sealed_week_guard.sql:1-105`.

**Fix:** Add a correction command that posts a reversing driver allocation in an open correction week and a fleet/renter allocation that does not touch the sealed week, with an audit link to the original charge.

### P24 — Date-only tolls, Needs a look and moving a toll have no screen
**Level:** must fix before building

**What happens:** The plan says staff pick a renter for a date-only toll and can move a toll to another car, but no screen, list, button or API contract is specified; there is no list of “Needs a look” items, no way to see which tolls wait, and no way to resolve the ones not attached. The rental view also has no toll cost line.

**Proof:** plan `:234-238`, `:93`, `:384`; section 9.2 has no toll-pick or move call (`:332-343`).

**Fix:** Add one Tolls-to-check screen on S4 and a daily list with pick-renter, move-to-car and resolve actions, each calling a command that re-runs the allocation rules and shows the result.

### P25 — Bank matching cannot represent one line to several payments as specified
**Level:** must fix before building

**What happens:** `fleet.statement_lines` has one `link_type` and one `link_id` per line and a unique index on `(organization_id, link_type, link_id)`. There is no group table or group id. The plan says one line can cover several payments and stores `bank_line_id` on each payment, but never defines what `link_id` holds; adding only `rental_money` to the check will not make the existing hard-coded `bank_cards_routes` link/unlink branches handle it. Bank amounts are `numeric(14,2)` dollars while rental payments are `_minor` cents.

**Proof:** `20261210140623_bank_and_cards.sql:70,75`; `20261214173933_bank_cards_matching.sql:4-5`; `20261228135901_driver_transfer_results.sql:28-35`; `bank_cards_routes.ts:405-456`, `:1399-1415`; plan `:268-270`, `:300`, `:314`.

**Fix:** Add a `rental_bank_links` header table keyed by the statement line with child payment ids (one line, many payments, each payment one line), add the `rental_money` link type and type-specific link/unlink branches, and compare cents after converting the bank line amount.

### P26 — Cross-company references are not checked on the new foreign keys
**Level:** must fix before building

**What happens:** `toll_charge_id`, `bank_line_id`, renter ids, handover ids and work-order ids are foreign keys but not company-scoped. The plan only requires checking `vehicles.organization_id = org::text`. A caller can pass another company's toll charge or bank line id, and a lookup by licence number can open another company's renter if the lookup is not org-filtered. `rental_charges.source_key` is “unique” without a company scope.

**Proof:** plan `:304-306`, `:299`; `rental_holds`/`rental_charges` fields `:296-301`; plan section 8.3.

**Fix:** Make every cross-reference a composite `(organization_id, id)` foreign key, make every lookup include the caller's organization, and make `source_key` unique as `(organization_id, source_key)`.

### P27 — A do-not-rent renter is bypassed by a new or mistyped renter record
**Level:** must fix before building

**What happens:** “If the licence number is already on file, opens that renter” depends on exact typed matching. A renewal changes the number, a space or case difference creates a second record, and a family phone only warns. The blocked record's mark is not attached to the new record, so the booking proceeds. The same lookup also needs org scoping.

**Proof:** plan `:124`, `:127`, `:385`; `renters` fields `:293`.

**Fix:** Key do-not-rent on a normalised, keyed identity fingerprint (licence + name/date of birth, with phone as an extra signal), check every driver on the booking, and make creating a second renter with the same fingerprint open the existing record.

### P28 — Licence numbers and photos outlive their stated lifetime
**Level:** must fix before building

**What happens:** Only the photos are given a 12-month clock; the coded licence number, fingerprint and last three stay indefinitely. A renter with no closed rental (cancelled booking, blocked renter, never rented) has no “last rental closes” date, so the photos have no expiry. The 7-year 12-month deletion is not in the nightly job for handover photos, agreements, charges or payments either.

**Proof:** plan `:320-323`, `:351-352`; `renters` fields `:293`.

**Fix:** Give every renter a computed licence-purge date from the last closed rental or from record creation, delete the coded number/fingerprint/last-three and the files on that date, and run a second seven-year scheduled deletion for agreements, handover photos and money records.

### P29 — Undo hand-over destroys a signed agreement and its photos
**Level:** must fix before building

**What happens:** Within one hour and with no payment/deposit, the plan allows hand-over to be undone. The hand-over row, its six photos and the renter's signed agreement are the same records; undoing them contradicts the rule that a signed agreement and its photos cannot change or disappear early.

**Proof:** plan `:170`, `:297-298`; signed-agreement done test `:414`.

**Fix:** Refuse undo once a signature or any photo/agreement is saved; for a pre-signature mistake, keep the hand-over row and append an “undone” event, never delete the signed snapshot or photos.

### P30 — The signed agreement/PDF can expose the licence, and “Remove personal details” can delete it
**Level:** must fix before building

**What happens:** The agreement snapshot and the final-bill PDF are downloadable with `view` only, while the full licence needs `rentals.licence`. The plan does not exclude the full licence number from either document. Separately, “Remove personal details” clears “contact, licence and photos”, which includes the signed agreement and handover photos that must be kept seven years and not disappear early.

**Proof:** plan `:31-34`, `:127`, `:323`, `:343`, `:322`.

**Fix:** Store and render agreement/PDF copies without the full licence number, and make removal clear only contact and licence data; exempt the signed agreement and handover photos from removal, keeping them under a pseudonymous renter reference for seven years.

### P31 — Every counter clerk must be a manager
**Level:** must fix before building

**What happens:** Only Owner and Manager have `rentals.manage`, and both also have `rentals.money`, `rentals.override` and `rentals.settings`. Accountant has money but no manage, Viewer has view only. A small rental company cannot let a counter clerk hand over, take back or take payments without also letting them change prices, write off debts and lift do-not-rent marks. The front-desk role is deferred to P1.

**Proof:** plan `:28-35`, `:44`.

**Fix:** Add a rental staff role for day one with `rentals.view`, `rentals.manage` and `rentals.money` but without `rentals.override` or `rentals.settings`, and add its server permission tests.

### P32 — GCT and a tax invoice cannot wait for P1
**Level:** must fix before building

**What happens:** P1 puts GCT “on the agreement”; P0 prices are “the full amount the renter pays” with no tax rate, tax line or tax invoice. If a rental company is GCT-registered, day-one prices, the final bill and P&L are wrong, and the renter is not given a valid invoice. The plan only asks for an accountant's word before the first real renter, after the build.

**Proof:** plan `:44`, `:388-389`, `:459-462`.

**Fix:** Add a per-company GCT rate and registration number to Settings in P0, store tax-inclusive price, split output tax on each income row, show GCT on the agreement/bill, and refuse rental setup for a GCT-registered company until it is configured.

### P33 — The Balance Sheet has no opening asset or cash for the rental cars
**Level:** must fix before building

**What happens:** The plan's first-day journey goes from Settings to Prices and Calendar. The Balance Sheet only includes cars entered in Set-up assets (price, bought date, loan), plus opening cash. A new rental company can rent cars and earn income while the sheet says “Add car prices” and omits the cars and any opening balances.

**Proof:** `packages/finance-core/src/statements/balanceSheet.ts:98-105`, `:136-160`; plan `:364`, `:129-135`.

**Fix:** Add rental car asset cost, bought date, loan and opening cash to the first-day setup and make S11/S13 refuse “Offer for rent” until those balance-sheet inputs exist.

### P34 — Rental kilometres never reach Fleet maintenance
**Level:** fix during building

**What happens:** S5/S6 store km on the handover, but the plan lists “odometer history” as reused without saying that rental km creates an odometer entry or service reminder. Renters drive many km; the Fleet car page and maintenance schedule will not see them.

**Proof:** plan `:23`, `:97-99`, `:107-108`; `odometer_ledger.ts` exists but is not called from any rental step in the plan.

**Fix:** On each finished handover (and take-back) write the km to the existing odometer ledger with source rental/handover id and show the next service due.

## 3. Screens, state, jobs and day-one gaps

### P35 — There is no state section for cache, drafts or URL filters
**Level:** fix during building

**What happens:** No cache key/refresh rule is given for a save of a payment, charge, deposit, status or settings. Calendar, Bookings, S4 header, Dashboard and Statements can show old money after a save. S3, S9, S11 and S12 are multi-step/long forms with no draft survival rule; filters and tabs are not in the URL.

**Proof:** plan `:69`, `:84-88`, `:121-135`; no State section in the plan.

**Fix:** Add a state table listing every server query key, the keys each save refreshes, the draft storage for S3/S9/S11/S12, and URL-backed filters for S1/S2.

### P36 — A hand-over cannot be finished without signal
**Level:** must fix before building

**What happens:** The plan promises “finished steps are kept; Try again sends only what is missing”, but only says the steps are saved server-side. At a roadside pickup with no signal there is no local draft for photos/signature, no visible waiting-to-send state and no queue; the person loses the hand-over or cannot finish.

**Proof:** plan `:95`, `:102`, `:376`; Fleet runs as a phone app per app pack.

**Fix:** Save S5/S6 step drafts locally with photo blobs and an idempotency key, show “waiting to send”, and replay only after the server confirms each step.

### P37 — The Renters tab has no list screen
**Level:** fix during building

**What happens:** The four tabs include Renters, but no screen lists renters, lets staff search by name/phone/licence tail, shows do-not-rent marks or opens S10. The only way to a renter is through a booking search.

**Proof:** plan `:67`, `:126-127`.

**Fix:** Add a Renters list screen with search, blocked filter, last rental, money owed and an empty state, linked to S10.

### P38 — “Add a rental car” leads to a prices screen with no add-car form
**Level:** must fix before building

**What happens:** S1's empty state says **Add a rental car** → S11. S11 is “one row per car” with prices and an Offer switch; it has no make/model/plate form. A new rental-only company with no cars cannot follow its first-day journey.

**Proof:** plan `:76`, `:129-131`, `:364`.

**Fix:** Make S1's empty action open the existing vehicle-add flow in rental mode, and return to S11 when the car is saved.

### P39 — There is no refund/money-back screen or cancellation settlement screen
**Level:** fix during building

**What happens:** S8 only takes payments; S7 returns a deposit; S4 has Cancel. A cancellation after payment needs a screen to choose keep fee/refund and to record the money-back record; the plan has no button, fields or confirmation. A “Pay ahead” choice has no toggle.

**Proof:** plan `:115-119`, `:380`.

**Fix:** Add a settlement sheet for cancelling/no-show (return/keep breakdown, method, reference, reason) and a Refund action beside every payment; add the Pay ahead toggle to S8.

### P40 — Ticket, cost-to-come, off-road and pickup-reason controls are missing
**Level:** fix during building

**What happens:** “Add ticket” has no ticket-number/offence-time/photo form; “Cost to come” blocks close but has no follow-up list or action to enter the final cost; there is no way to create an off-road hold; “pickup typed in the past up to 7 days with a reason” has no reason field; change-car has no form.
**Proof:** plan `:201`, `:199`, `:377`, `:382`, `:109`, `:92`, `:191`.

**Fix:** Add one form/sheet/action for each of these and a returned-rental follow-up list for costs to come; put the controls on S4/S6.

### P41 — “Where is it now” assumes a tracker
**Level:** fix during building

**What happens:** S4 offers Where is it now, but the plan never requires a tracker on a rental car. For a car without one or with an offline tracker the screen has no specified “no tracker / last seen” state.

**Proof:** plan `:92`, `:23`, `:325`.

**Fix:** Add a tracker requirement at car setup and a “no tracker / last position at …” state on S4; block nothing else when it is absent.

### P42 — Foreign licences and visitors have no path
**Level:** fix during building

**What happens:** The reusing licence reader is Jamaican; there is no licence country/issuing-authority field, no passport/visitor ID fallback, and the stops compare a foreign expiry against a Jamaican class. A small rental company near an airport cannot enter a visitor's licence safely.

**Proof:** plan `:123-124`, `:91`; reader prompt is Jamaican (`register_residual_monolith_routes.tsx:5440-5470`).

**Fix:** Add licence country, issuing authority and a manual foreign-licence path (with passport/ID and photo), and have the stops use the entered expiry and country-specific validity rules.

### P43 — Card payments have no reference data and receipts are not issued
**Level:** fix during building

**What happens:** S8 records “card machine” with an optional reference and a receipt photo. Without card type/last four/auth code/batch, bank matching is guesswork; the renter only gets a final bill, never a payment receipt.

**Proof:** plan `:119-120`, `:116`.

**Fix:** Add card last four, auth code and terminal/batch reference to card payments, and generate a numbered payment receipt for every payment from the same ledger row.

## 4. Tests, contradictions and build order

### P44 — The build order puts hold protection after booking
**Level:** must fix before building

**What happens:** Slice 2 builds booking/calendar; shop holds and driver-assignment protection arrive in slice 5. Slices 2–4 can book a car into shop dates and hand it over while a driver is assigned. Slice 3 builds daily income before the nightly job in slice 5, so “each slice works by itself” is false. Slice 6 opens rental-only sign-up after slice 5 says Rental can be picked, but the rental-only shell is built in slice 6.

**Proof:** plan `:425-435`.

**Fix:** Move shop/off-road holds, driver-assignment guards, the nightly income/toll job and the rental-only shell into slice 1–2, and enable Rental only after slice 6 is complete.

### P45 — Done test 20 contradicts the stop table
**Level:** fix during building

**What happens:** Test 20 says every stop in 7.4 is refused by the server. Section 7.4 marks several checks “warn” (renter owes money, car has driver, insurance missing at booking). A test that expects refusal from warns cannot pass honestly; a builder may turn warnings into hard stops to make it pass.

**Proof:** plan `:206-220`, `:411`.

**Fix:** Change test 20 to assert a hard refusal for every “stop” row and an explicit warning with an override path for every “warn” row.

### P46 — The done tests can pass while the money is broken
**Level:** fix during building

**What happens:** Test 10 passes if rental lines are omitted because the sheet still balances. Test 15 passes while the driver is left charged and the renter never pays. Test 31 passes while the rental stays stuck with a deposit. There are no tests for extension, early return, change car, bank-line multi-payment, no-show, write-off of unearned days, multi-company toll/bank ids, or a licence number in the PDF. Test 25 can pass on an empty rideshare company; test 29 only tests one date.

**Proof:** plan `:391-423`.

**Fix:** Add assertions with non-zero rental lines tied across P&L/BS/CF/bank for each status, a correction test for the closed toll week, a close path for cancelled/no-show, and tests for every missing scenario above; assert exact minor-unit sums and negative cross-company cases.

### P47 — Contradictions left in the plan
**Level:** small

**What happens:** Story 8 says the waiting days pass before returning the deposit and closing, while S7 closes when nothing is owed and no deposit is held, with no waiting-date gate. “Records are only ever added” is contradicted by `rental_payments.bank_line_id` being mutable for matching and unmatching. §7.5 says every shop visit is one hold, then exempts a shop job with a booking in the way.

**Proof:** plan `:60`, `:115`, `:242`, `:300`, `:225-230`.

**Fix:** Make the close rule explicit (either gate Close until the toll window ends or always reopen it without changing closed periods), store bank links in an append-only link table, and make every shop job create a hold.

### P48 — Unlabelled guesses
**Level:** fix during building

**What happens:** The plan treats these as facts without listing them as guesses: every rental car has a working tracker; every target company is not GCT-registered; card-machine payments can be matched from an optional reference; every rental car already has insurance/registration/fitness papers, an asset price and a fuel tank size in Fleet; rental cars have no driver assigned and no driver weeks; a no-show/cancellation can be settled outside a close path; the existing OpenAI licence reader is acceptable for renters with no privacy-policy change; one agreement wording works for every company and foreign licence.

**Proof:** plan `:23`, `:325`, `:119`, `:129-135`, `:456-462`; reader call `register_residual_monolith_routes.tsx:5410`.

**Fix:** Add each to “Guesses this plan makes”, add a pre-rental checklist item for the ones that are data-dependent, and make the screens show “not set up” for a missing tracker, paper date, tank size or asset price rather than assuming it.

## Checked without a separate finding

- Normal same-car overlap: `btree_gist` is installed (`20260320000000_baseline_prod_schema.sql:162`); the plan's exclusion rule is the right wall once the open-ended Out hold is added.
- Existing driver hand-over does require an assigned driver (`vehicle_custody_routes.ts:68-71`); F6 is correct.
- `fleet.can_read_org` is owner/platform only (`20260320000000_baseline_prod_schema.sql:2759`); server-only tables are the right answer for managers.
- Existing toll sealed-week guard exists (`20261118000711_toll_sealed_week_guard.sql`), so the issue is the missing correction path, not a missing lock.
- Live company/driver/car counts were not checked; no live query was run.
