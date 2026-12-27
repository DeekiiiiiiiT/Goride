# Roam Plug Admin: second opinion

**Verdict: not ready.** Read-only review of the plan and code, 26 Dec 2026.

The three biggest reasons:

1. The same-address sign-in cannot stay separate with the existing Plug auth client: Google and recovery return to `/`, the Plug router sends `/admin` to Nearby, and ordinary sign-out is global for the whole account, not just this browser.
2. Suspension is put in the wrong place: putting it in `/join` or `requireExplorer` locks out the read-only access and account deletion the plan promises, while two public `platform-catalog` writes never tell the server who is signed in.
3. Staff authority and messages are not buildable as written: a Viewer can still match the current “not `platform_analyst`” write checks, there is no invite acceptance path, country is not stored on an account, and Stop has no link from a message to its Alerts.

Good in the plan: the People data whitelist, fixed suspension reasons, separate product staff table in principle, and “test first” are the right foundations.

## Must fix before building

### M1 — Admin cannot yet be a separate sign-in on roamplug.app
**Checked.**

**What is wrong:** The plan says Admin has its own sign-in, but there is no separate client/storage key, return path or router boundary. Plug's client always returns Google and password-recovery links to the site root, not `/admin`; Plug's hash router currently turns `/admin` into `/nearby`. Both UIs call `signOut()` with its default global scope, which ends every session of that account, including the other UI and other browsers. The stated test that Admin sign-out leaves Plug signed in cannot pass.

**Proof:** `docs/plans/plug-admin.md:52,146,210`; `apps/plug/src/authClient.ts:11,32-39,49-52,92-100`; `apps/plug/src/App.tsx:72`; `apps/plug/src/auth.tsx:200-203`; installed `@supabase/auth-js/src/GoTrueClient.ts:3750-3783` (default scope is `global`). Partners already shows the separate-key/local-sign-out pattern at `apps/partners/src/lib/auth.ts:16-21` and `apps/partners/src/lib/session.tsx:46`.

**What would happen:** Google or Forgot password on Admin returns to Plug; `/admin` opens Nearby; pressing ordinary Sign out in either UI signs out the same person's other session. Scenario 5 fails.

**Fix:** Add a separate Admin entry and auth client with its own `storageKey` and `/admin` redirect/return handler, dispatch `/admin` before loading Plug's router, and use `{ scope: 'local' }` for every ordinary sign-out in both UIs. Only the explicit “Sign out everywhere” action may call the global server revocation.

### M2 — The suspension guard would lock out read-only, export, delete and possibly Dominion
**Checked.**

**What is wrong:** “One place every signed-in `explorer` call passes” does not exist today: routes call `requireExplorer`, and Dominion routes use separate guards. `requireExplorer` also guards reads and the allowed “turn alerts off” write. `/join` is not wrapped in it at all, but `/join` is the call that opens Plug; a refusal sets `joinError`, and the shell renders no inner screens. A blanket check there would remove looking around, Download my data and Delete my account. A truly global gate would also see Dominion `/admin/*` and job calls in the same function.

**Proof:** `docs/plans/plug-admin.md:82-84,134`; `supabase/functions/explorer/index.ts:108-114,225-234,733-745,938-954`; `supabase/functions/explorer/my_account.ts:75-80`; `apps/plug/src/auth.tsx:125-141`; `apps/plug/src/app/Shell.tsx:47-56`.

**What would happen:** A suspended person who reloads cannot reach Privacy to download or delete, and cannot look around. A global middleware would risk refusing a Roam staff member's Dominion calls in `explorer`; the plan itself says this must not happen but the chosen placement causes it.

**Fix:** Leave the common auth helpers and Dominion guards alone. Add one `canChangePlug(caller, action)` guard called only by the account-mutation handlers that should be refused. `/join` must succeed for a suspended profile and return its suspended state and reason; exempt reads, export, `DELETE /me`, the account-delete path and alert-settings off. Never put it on `/admin/*`, `/jobs/*` or outside `explorer`.

### M3 — Two signed-in-app writes are anonymous and cannot be stopped by suspension
**Checked.**

**What is wrong:** While signed in to Plug, the phone sends store counts and “nobody had” searches through `publicPost`, which sends no `Authorization` header. `platform-catalog` handles both as public writes, so there is no account for any `explorer` check to suspend. The app's `SyncOffline` and other `explorer` routes are not the only send path.

**Proof:** `docs/plans/plug-admin.md:82,134`; `apps/plug/src/api.ts:25-28`; `apps/plug/src/live/count.ts:22,28-30`; `supabase/functions/platform-catalog/stockRoutes.ts:109-123,148-154`.

**What would happen:** A suspended person still adds “nobody had” demand and shop counts. The promise “suspending stops sending” is false. Making these calls require sign-in would break the deliberate no-account look-around.

**Fix:** Narrow the rule to “suspension stops account-owned saves and sends”; treat `/nobody-had` and `/shops/:place/count` as anonymous catalog telemetry, outside that promise and outside Wanted's staff-visible raw data.

### M4 — Two sources of staff role leave a fail-open path for Viewers and stale access
**Checked (code), with the plan's mapping ambiguity noted.**

**What is wrong:** The plan keeps platform roles as Owners/Support/Viewer and also adds `explorer.staff`. `partners.roam_role` reads only `platform.user_roles` today. Both its server and database write checks refuse exactly the string `platform_analyst`; a new `viewer` value would pass them. A platform-role user also keeps the higher platform role regardless of a new staff row, and removing the staff row would not remove their platform access. The token hook only adds role names to `app_metadata`, never removes them; shared role lookup can fall back to stale JWT claims. So “Remove” can remove the wrong record from the effective decision.

**Proof:** `docs/plans/plug-admin.md:67,101-102,116,130`; `supabase/migrations/20261222155044_partners_server_functions.sql:29-40`; `supabase/functions/partners/app.ts:585-590`; `supabase/functions/custom-access-token/index.ts:108-115`; `supabase/functions/_shared/rbacQuery.ts:184-192`; `supabase/migrations/20260320000000_baseline_prod_schema.sql:7763-7768`.

**What would happen:** A Viewer can change a business, shop, photo or stock link through `partners`; a person removed in Plug Admin can still pass because Dominion's platform role remains; a user who was demoted in Dominion can keep the old role in a live JWT used by another app.

**Fix:** Make one database function `explorer.effective_staff_access(user_id)` the only source for both Admin APIs and `partners`: an active non-expired platform role takes precedence and is shown read-only in Plug Staff (changed only in Dominion); otherwise use the active, non-removed `explorer.staff` row. Return existing canonical role values (`platform_owner`, `platform_support`, `platform_analyst`) so both current “`platform_analyst` only” checks remain safe, or change both checks to the same canonical function. Never read authorisation roles from JWT claims.

### M5 — Staff invitation has no usable completion path
**Checked.**

**What is wrong:** The plan adds an invite table but no `id`, no acceptance endpoint and no acceptance screen. It also does not say the accepting account's verified email must equal the invited email or that a staff-only guard must not run before acceptance. “One open invite per email” is not a constraint in the proposed columns.

**Proof:** `docs/plans/plug-admin.md:102,130,146-184,223-224`; the only staff routes listed at `130` are list/invite/change/delete/cancel. Current `partners.invite` shows the pattern the plan needs at `supabase/migrations/20261222150508_partners_tables.sql:89-95` (id and normalised email).

**What would happen:** An invited person cannot accept; a token link can be accepted by the wrong account unless email equality is checked; two invites can be opened concurrently; the server cannot enforce expiry at acceptance because there is no acceptance operation.

**Fix:** Add a UUID primary key and a partial unique index on `lower(trim(email))` for open invites, plus a `POST /plug-admin/staff/invites/accept` operation outside the existing-staff guard. It must require a signed-in session whose verified email matches, an unexpired uncancelled token hash, and the second step; add an Accept invitation screen and test it before any staff row is created.

### M6 — Last-Owner protection does not cover account deletion
**Checked.**

**What is wrong:** The plan says the last Owner cannot delete their account, but the existing shared account-deletion RPC only knows Fleet ownership and “last Partner business owner”. It deletes `explorer.profile`; adding a staff row tied to that profile would remove the last admin with no blocker. A trigger that counts owners only on `DELETE /staff/:id` does not cover this second removal path.

**Proof:** `docs/plans/plug-admin.md:69,112`; `supabase/functions/_shared/accountDeletion.ts:23-24,59-68`; latest shared RPC `supabase/migrations/20261226105822_driver_own_bank_account.sql:204-234`; profile deletion at `supabase/migrations/20261215112915_delete_own_account.sql:223-225`.

**What would happen:** The only Owner deletes their account from Plug and leaves staff, messages, settings and staff invitations with nobody able to manage them. A race between two Owners removing each other can do the same unless the check and write share one transaction lock.

**Fix:** Enforce the last-owner invariant inside the database operations that change or delete staff access, including `platform.account_deletion_check`/`delete_own_account`, with one row/advisory lock and an explicit blocker for the shared account-deletion UI.

### M7 — Wanted exposes free search text and very small slices
**Checked (data path); the re-identification judgement is my opinion.**

**What is wrong:** `places.demand_search` stores the exact words a person typed with an exact timestamp and optional vehicle variant/part. The current “nobody had” filter rejects an email or a phone-shaped number only; words such as a name, address, plate, medical detail or “my 1998 Corolla” remain. The plan's only new filter is again “email or a long number”. Wanted then groups by part or words and shows cars and times asked. A count of one or two reveals a rare search and a specific person's car/part need to staff, even without a user ID. The plan also says nothing reads this table; a store-facing report already reads it with a much stronger catalogue-word allowlist.

**Proof:** `docs/plans/plug-admin.md:48,90,125,169-171,221`; `supabase/migrations/20260320000000_baseline_prod_schema.sql:24076-24081`; insertion filter at `supabase/migrations/20261225201404_plug_shops_country.sql:374-386`; stronger allowlist at `supabase/migrations/20261225133219_plug_photos_results.sql:315-346`; existing reader at `supabase/migrations/20261225201404_plug_shops_country.sql:389-432` and `supabase/functions/partners/app.ts:396`.

**What would happen:** Staff see a user's typed personal information or a near-unique car/part combination. The claimed privacy rule “never says who” is not enough when the content itself says who or the cohort is one.

**Fix:** Build Wanted only from `partners.known_words`/confirmed part IDs, never select raw `query` or `variant_id` for staff display, group cars only to make/model, and suppress any group or car row with fewer than five searches in its chosen period. Show “fewer than five” rather than an exact 1 or 2. Reuse that same filtered view for stores.

### M8 — The Log can read other products' audit data
**Checked for the existing audit query; plan scope is my opinion from its wording.**

**What is wrong:** The plan says the new Log reads `platform.admin_audit_log` and only changes Fleet Admin's existing rule to hide `plug`. The existing rule hides only `enterprise`: its default is every other product, its rows include actor names, target emails, org IDs and details. That is appropriate for Fleet's own screen, not for Plug Viewers.

**Proof:** `docs/plans/plug-admin.md:50,131,225`; `supabase/migrations/20261210101219_fleet_admin_audit_and_staff.sql:105-108`; `supabase/functions/_fleet-server/audit_log.ts:120-145` (default omits only Enterprise).

**What would happen:** Plug Support or a Viewer can read Fleet/roam audit entries and personal data unrelated to Plug.

**Fix:** Give Plug Admin its own query that takes only `partners.admin_action` and platform rows with `product = 'plug'`; do not expose the Fleet Admin helper or `p_all_products` switch to Plug staff.

### M9 — The message audience cannot be computed or frozen
**Checked.**

**What is wrong:** “Everyone on Roam Plug in a country” needs a country on the account, but `explorer.profile` has none and the app stores the chosen country only on the phone. The data plan does not add one. “Every open business” has no target people or delivery surface: `notifyPlugUser` writes only the Plug `explorer.notification` and Plug web-push subscriptions, while Partners has no inbox. “One a day for each group” has no group key or unique rule, and no audience snapshot exists to stop membership, opt-in changes or joins during a multi-hour send from changing who gets it. Phone alerts not set up also fall back to no phone push at all (the inbox insert happens before the push check).

**Proof:** `docs/plans/plug-admin.md:86-88,104-105`; `explorer.profile` columns at `supabase/migrations/20260320000000_baseline_prod_schema.sql:20296-20303`; phone-only country at `apps/plug/src/app/store.ts:6,27-33`; Plug-only notify at `supabase/functions/explorer/index.ts:167-192`; push fallback at `167-177`; no Partners inbox is present in `apps/partners/src/`.

**What would happen:** The country send has no denominator and can target everyone or nobody; business owners who never opened Plug get nothing; a new member can receive a message sent before they joined or a business can receive it twice with two request keys.

**Fix:** At the moment `/messages/:id/send` is confirmed, write one frozen recipient snapshot per recipient with `message_id`, `user_id`, `audience_kind`, `country` and delivery channel; add nullable `explorer.profile.country` captured server-side when the country is chosen, define business recipients as active owners/managers of approved businesses and add a Partners in-app notice surface for that channel. Put a unique `(group_key, sent_on)` constraint on messages, with group key composed from audience, kind/country or business, checked inside the send transaction. Inbox delivery must still be written when push has no subscription or keys, and the UI must say so.

### M10 — Tested content is not tied to what is sent, and Stop cannot clear Alerts
**Checked.**

**What is wrong:** A draft has one `tested_at` timestamp and can still be edited by `PUT /messages/:id`; nothing ties the test to the text, link, audience or count the Owner saw. For Stop, the plan has no `message_id` on `explorer.notification` and the existing sender always inserts a generic notification. “Stop takes it out of people's Alerts” therefore cannot identify which rows to remove. With the job running every minute, rows in a chunk can be inserted after Stop commits unless the status check and insertion are one atomic operation.

**Proof:** `docs/plans/plug-admin.md:85-88,104-105,126-127`; `explorer.notification` columns at `supabase/migrations/20260320000000_baseline_prod_schema.sql:20241-20248`, later only kind/link added at `supabase/migrations/20261225220926_plug_me_and_vehicle.sql:193-195`; sender insert at `supabase/functions/explorer/index.ts:167-185`.

**What would happen:** An Owner can test one text and send an edited one; Stop leaves inbox entries or a race delivers after Stop; deleted account or second send cannot be tied back to the message's notification.

**Fix:** Make message content/version immutable once tested (`content_hash`, `tested_by`, `tested_at`, `tested_version`; Send refuses if the current draft hash differs), and add `explorer.notification.message_id` with an atomic “insert only while message is `sending`” rule; Stop changes status and deletes/withdraws only unread rows with that message_id. Already-delivered push is outside the promise.

## Should fix

### S1 — Three working Partners Admin controls are omitted
**Checked.**

**What is wrong:** (a) D8 has no place to enter the refusal reason, although the server requires one for “no”; (b) Closed business rows lose the existing deletion/cleanup date and “deleting didn't finish” state; (c) the rebuilt condition can no longer be filtered even though the data and current UI support it.

**Proof:** `docs/plans/plug-admin.md:154-166`; `apps/partners/src/admin/shopCheck.tsx:44-47`; `supabase/migrations/20261224230122_plug_store_stock.sql:280-282`; `apps/partners/src/admin/admin.tsx:73-77,93,104-115`; `apps/partners/src/admin/admin.tsx:145,160,174` and `supabase/migrations/20261222150508_partners_tables.sql` for stock conditions.

**What would happen:** Refusing a shop is rejected by the server from the new sheet; staff cannot see stuck cleanups; rebuilt stock cannot be filtered.

**Fix:** Add the refusal reason field and the existing cleanup/deletion states and Rebuilt filter to D8/D1/D2/D12, and include them in scenario 9's parity check.

### S2 — Section switches have no route contract and are not uniformly enforced
**Checked.**

**What is wrong:** The plan generalises “the switches only hide pages; the server still answers” but the server already refuses fuel logging, map pins and garage vehicle writes; document saving is not checked under its own flag. There is no table of which mutation belongs to which switch. “Matching saves” could include saved items, reports, consent or account settings, which must not be blocked with the section.

**Proof:** `docs/plans/plug-admin.md:44-45,89,128,219`; `supabase/functions/explorer/index.ts:368,586`; `supabase/functions/explorer/my_vehicle.ts:172,224`; `apps/plug/src/app/Shell.tsx:14-22` (only page hiding); `supabase/functions/explorer/plug_things.ts:128-207`.

**What would happen:** Implementation will either block account/consent writes when a section is off or leave reports/saved items writing while the page says the section is paused. Scenario 14 cannot be completed consistently.

**Fix:** Add an explicit section-to-endpoint mapping (including Go and documents) and call one shared section-enable check from every mapped mutation; keep consent, profile/name, alert settings, export/delete and account recovery outside all sections.

### S3 — People search/list is not audited
**Checked.**

**What is wrong:** Only “opening a person” is logged, but the list/search returns name and email and searches need only three letters. A staff member can enumerate the customer directory in 3-letter slices without ever opening a person detail, leaving no trace.

**Proof:** `docs/plans/plug-admin.md:80-81,122,151`; People response fields at `80`.

**What would happen:** A Viewer can harvest a useful list of names and emails with no audit line. The stated “opening a person is logged” control is bypassed by using the list endpoint.

**Fix:** Write one audit row for every non-empty People search/list view with actor, normalised query, filters and result count (not the results); keep the detail-open log as well.

### S4 — The send queue has no lease, retry timing or durable totals
**Checked.**

**What is wrong:** `message_send` has only `state` and `tries`, while the job runs every minute and may overlap. There is no claimed row/lease, `next_try_at`, error or claim ownership, no per-run cap and no backoff. The plan says totals stay on `message` after sends are emptied, but the `message` columns have no total/gave-up counts. One execution trying to serve 50,000 people would also hit function/time limits without a per-invocation limit.

**Proof:** `docs/plans/plug-admin.md:105,109,127,217`; current queue jobs use small bounded batches at `supabase/functions/partners/app.ts:170-225`; current notification sender loops each push sequentially at `supabase/functions/explorer/index.ts:174-191`.

**What would happen:** Overlapping jobs can duplicate pushes (the unique person/message row does not prevent double delivery from two workers), failures retry every minute forever, and sent totals disappear after 30-day cleanup. At 50,000 recipients one job times out or makes partial progress with no resume contract.

**Fix:** Add claim columns and a `FOR UPDATE SKIP LOCKED` claim RPC with a fixed batch ceiling per invocation, a short lease, `next_try_at` with capped backoff, and a per-message processing flag; increment totals/gave-up counters transactionally before clearing `message_send` at 30 days. The scenario must state the maximum batch and finish time for 50,000.

### S5 — New sending/admin doors have no abuse limits
**Checked (limits absent); exact thresholds are my opinion.**

**What is wrong:** New routes for password emails, staff invites, test sends and the one-a-day send have no per-staff/per-target rate limit or email cost cap. “One a day for each group” is a product rule, not a rate limit against repeated test/password emails, and nothing stops two concurrent send requests for the same group.

**Proof:** `docs/plans/plug-admin.md:118-132`; existing sender has rate limits for public/partner writes at `supabase/functions/partners/app.ts:115-118,262`, but no corresponding limit is listed for these new Admin routes; current password-email flow does not exist in `explorer`.

**What would happen:** A compromised or careless Support account can flood a user's inbox with reset emails; an Owner can spam test pushes or retry the same daily send via different keys.

**Fix:** Enforce DB-backed per-actor and per-target limits in a shared helper (for example password email 5/hour/target, invites 20/hour/actor, tests 10/hour/message, send 1/day/group), return 429 with Retry-After, and count/test sends in the limit.

### S6 — Go-live order removes old endpoints before the old client can be retired
**Checked.**

**What is wrong:** The order puts the new `explorer` live before the new Plug web and Dominion web. Removing `/admin/scan-limit` in that deploy breaks the current Dominion Countries page until its later deployment; removing `plug.tolls` in the same “one migration” is explicitly meant to happen only after the app stops reading it. `explorer` is also shared with Dominion and every edge-function deploy ships the whole folder set.

**Proof:** `docs/plans/plug-admin.md:97,107,135,255`; current Dominion calls at `apps/admin/src/components/admin/countries/CountriesPage.tsx:65,67`; current handler at `supabase/functions/explorer/countries_admin.ts:143-154`; `supabase/config.toml:13` exposes `platform, explorer`; `docs/app-pack/runbook.md:75`.

**What would happen:** After the first merge, Dominion shows failed scan-limit requests, and deleting the flag row can race an old cached app bundle. A rollback would need to restore a moved endpoint.

**Fix:** Keep old endpoints and both flag branches during the first release (expand), deploy clients that stopped calling/reading, then remove old routes/flags in a second release after every client is live. Do not put removal in the initial “one migration”.

### S7 — A shared place is still written from Plug Admin's shop check
**Checked.**

**What is wrong:** The owner's split gives places to Dominion, but current `partners.admin_check_shop` inserts/updates `places.place`, sets the pin, operator, verification and syncs it to the store map from Plug Admin. Keeping D8 as designed makes Plug Admin a second write owner of a shared fact.

**Proof:** `docs/plans/plug-admin.md:22-35,161`; `supabase/migrations/20261224230122_plug_store_stock.sql:283-301`.

**What would happen:** Two teams/screens can change the same place with different checks, and the “Dominion owns places” rule is already untrue; later routing and map changes can diverge.

**Fix:** Plug Admin records only the shop verdict; on acceptance it sends the chosen shop/place to one Dominion-owned place-intake operation that performs create/link/verify and syncs back. Do not write `places.place` directly from the Plug Admin path.

### S8 — Later business kinds will need a UI/schema rebuild unless the base is factored now
**Checked.**

**What is wrong:** The foundation already allows `mechanics`, `facilities` and `online_services` as sections, but the current schema says only `auto_parts` can be on, and the planned Business tabs treat Stock as universal. `parish` is still a hard-coded Jamaica list. A generic business page now will make Stock/Find stock/Not linked always look like the main job; a fix later means changing the Business detail contract and several shared components.

**Proof:** `docs/plans/plug-admin.md:155-168,74`; `supabase/migrations/20261222150508_partners_tables.sql:21-52`.

**What would happen:** Adding a mechanic/facility/online business later requires new conditional tabs and another migration of existing page assumptions; it will not “just work”.

**Fix:** Add a stable `business.kind` or service catalogue now and make D2/D3/D4 render tabs from the business's on sections; keep stock, link and price controls only for `auto_parts` and give other kinds their own future tables behind the same generic identity/approval/locations shell.

## Small

### T1 — The screen total counts states and misses two destinations
**My opinion, with the list arithmetic checked.**

**What is wrong:** The 41/39 arithmetic adds `S` (shared states) as a screen and counts K1 More/D12 as phone-only “screens”, while A2 setup and A3 enter code are two states of one second-step screen. It also has no Accept-invitation screen (M5) and no Set-a-new-password screen for the Admin's “Forgot password”.

**Proof:** `docs/plans/plug-admin.md:146-188,210`.

**What would happen:** Designers will draw a nonexistent “S screen”, duplicate the TOTP screen, and invite/password-recovery users will have no destination.

**Fix:** Call 41/39 drawings/states, not screens; merge A2+A3; add an Accept invitation and Set new password screen (keeping `S` shared states outside the screen count).

### T2 — The test-copy job instruction points at a file that has no job list
**Checked.**

**What is wrong:** The plan says to add `plug-messages` to `scripts/lib/testcopyJobs.mjs`, but that file has no per-job allowlist; it generically remaps all `invoke_*` functions/URLs and `net.http_request_queue` calls to the local slot. A manual edit is unnecessary and could give false confidence that a job was not remapped.

**Proof:** `docs/plans/plug-admin.md:109`; `scripts/lib/testcopyJobs.mjs:25-70`.

**What would happen:** Builders may edit documentation code instead of adding the new job with the same `private.invoke_*` pattern; no test falls out of the missing edit, but the plan's stated safeguard is not the real one.

**Fix:** Replace the sentence with “create the job through `private.invoke_plug_messages()` with a hosted URL so `keepJobsLocal` remaps it, and include a test-copy job check that its target is local”.

### T3 — “One migration” conflicts with removing a flag after the app stops reading it
**Checked.**

**What is wrong:** The data section says one migration and in the next row says `plug.tolls` is removed after the app stops reading it. Those cannot both be true in one deploy.

**Proof:** `docs/plans/plug-admin.md:97,107`; current app's flag list includes `plug.tolls` at `packages/plug-core/src/index.ts:271-279`.

**What would happen:** Removing the row in the first migration races old cached JS that still requests the flag list or assumes seven values.

**Fix:** Add `plug.go` and keep `plug.tolls` in release one; remove `plug.tolls` only in the clean-up migration after the newer app build is live.

## Answers to the 12 questions

| # | Answer |
|---|---|
| 1 | Most rows are right in code, but rows 5, 8 and the second half of 12 are overstated, and rows 6's “placeholders” is not provable from the repo. Row-by-row check below. |
| 2 | Today's Admin covers cleanup state for closed businesses, a required shop-refusal reason, and the Rebuilt stock filter that the new screens omit; nothing exposes account suspension, Wanted or messages. The parity gaps are S1; staff invitation is M5. |
| 3 | Places are still written by Plug Admin's shop check (S7). Support contacts and the scan limit are Plug-specific, so moving their controls to Settings is right. `demand_search` is Plug activity stored in `places`; keep its staff view behind Plug's own API and the safe catalogue filter. |
| 4 | Account mutations live across `explorer` and two public `platform-catalog` endpoints. The proposed check catches only routes calling an `explorer` helper; it misses `/join` as an entry gate, the public writes, workers, consent/alert exceptions and all `partners` calls. A blanket gate can block Dominion `/admin/*`; see M2/M3. It cannot affect Fleet, Driver or Partners if the mark stays on `explorer.profile`; “Sign out everywhere” intentionally does. |
| 5 | A Plug-specific table is the right direction because platform roles feed global JWT claims and `enforce_identity_separation` blocks mixed product roles. It is unsafe as a second overlapping role store: Viewer fails open, removal is ambiguous, stale JWT claims exist, and acceptance/last-owner are unfinished. See M4–M6. |
| 6 | They can stay apart only after a real split: distinct storage key/client and redirect `/admin`, path dispatch before the HashRouter, and local sign-out. Today OAuth/recovery returns to `/`, `/admin` goes to Nearby, and sign-out is global. Second step/AAL2 is per session, so a separate client preserves isolation. See M1 and T1. |
| 7 | People can be kept to the whitelist, but Wanted shows raw typed words, exact car variants and counts as low as 1; the Log can also read other products with emails. Both leak. Wanted must use the existing catalogue-word allowlist and a minimum cohort of five. See M7/M8. |
| 8 | No as specified: a draft can change after test, country is not on the profile, business messages have no inbox/channel, Stop has no message link, same-day uniqueness and queue leases/backoff are absent, and 50,000 would exceed one run without bounded claims. Inbox works without phone push if the shared sender is used. See M9/M10/S4. |
| 9 | Mostly reusable for identity/approval, but stock-first screens and the schema's auto-parts-only rule will force a rebuild for mechanics/facilities/online. Add a business kind/section-driven shell in this build; see S8. |
| 10 | The arithmetic gives 41/39 only by counting shared `S` and phone-only More as screens; A2/A3 are one screen, and Accept invitation and Set new password are missing. The real page count is lower; see T1. Holds also has no entry in the stated menu (see note below). |
| 11 | Building the slice-3 hold server before this Admin is safe: asking/answering does not depend on E1/E2. Do not remove slices of `explorer`/flags before old Dominion/web stopped calling them; S6 and T3 give the expand/contract order. A global `explorer` suspension gate is the live deployment risk (M2). |
| 12 | Add tests for: invite wrong account/expired/already used; role downgrade/removal with old JWT; last Owner account deletion; sign-out local vs global and OAuth/recovery callback; `/join` and public catalog writes while suspended; all allowed read/export/delete/alert-settings paths and Dominion `/admin/*`; all section-to-endpoint switches; edit-after-test; concurrent sends/job overlap; Stop mid-chunk and inbox withdrawal; no push keys; 50k bounded batch; low-count/raw-word Wanted; Log excludes non-Plug rows; old Dominion scan-limit during rollout. |

**Holds entry point:** the desktop menu at `docs/plans/plug-admin.md:140` and phone "More" at `141,185` do not include Holds (E1/E2). Add Holds to the menu when slice 3 is enabled, or put it under Businesses with a visible count; otherwise staff cannot find the screen that turns asking back on.

## Section 3, row by row

| # | Verdict | Proof / correction |
|---|---|---|
| 1 | Right | Five files exist under `apps/partners/src/admin/`; Businesses/Find stock/Not linked/Log (plus My account and MFA) are in `admin.tsx:24-35`, using Partners' kit. |
| 2 | Right | `supabase/functions/partners/app.ts:585-590` runs role and `aal2` checks on `/admin/*`; each admin handler calls the database. |
| 3 | Right | `explorer.profile` columns are at `supabase/migrations/20260320000000_baseline_prod_schema.sql:20296-20304`; no suspension columns and no admin list use in code. |
| 4 | Right | Seven flags at `packages/plug-core/src/index.ts:271-279`; `Shell.tsx:14-22` maps six, not `plug.tolls`; UI caller only `auth.tsx:179`. `/admin/flags` exists at `explorer/index.ts:971` but no app calls it. |
| 5 | Wrong as written | Server rejects off fuel (`explorer/index.ts:368`), pins (`586`) and garage writes (`my_vehicle.ts:172,224`). `plug.documents` has no separate write check; several other writes are ungated. Correct to “partial and inconsistent” (S2). |
| 6 | Right, partly | Hard-coded in `apps/plug/src/app/Me.tsx:189,224`; both buttons are unconditional. “Placeholders” is not provable from repo. |
| 7 | Right | Only news notification found is `countries_admin.ts:90`; `notifyPlugUser` at `explorer/index.ts:171` bypasses the news-off check when `asked:true`, so that country alert ignores the opt-out. New messages must not use that flag. |
| 8 | Partly wrong | 12-month cleanup at `plug_photos_results.sql:203` is real; “nothing reads it” is false: stores read it through `partners.plug_results` (`partners/app.ts:396`; `plug_shops_country.sql:389-432`) with `known_words` filtering. |
| 9 | Right | The nine plug/partners scheduled jobs exist (paper-read cleanup, daily alerts, partners cleanup, morning list/email/push, photo cleanup, old-business cleanup, closing notices) and no Admin UI reads their run health. |
| 10 | Right | `partners.admin_action` (`20261222150508_partners_tables.sql:338-350`) and `platform.admin_audit_log` (`20261210101219...:9-21`) exist; `fleet_admin_audit_page` excludes only `enterprise` by default (`:107`). |
| 11 | Half right / unproven | `partners.roam_role` reads only platform roles (`20261222155044...:29-33`), so the current state is true. The historical lock-out claim cannot be proved from these files; the token hook does keep stale roles in claims. A new table is sensible but needs M4–M6. |
| 12 | Half right / plan only | HashRouter/phone layout and `#` pages are real (`apps/plug/src/App.tsx:1,72,83-135`). The separate Admin part/auth is not built; current `/admin` maps to Nearby and Plug OAuth returns to `/`, so the proposed half cannot be assumed (M1). |

## What I could not check

No database, test copy, server, browser or live app was used, as required. I did not open `.env*`, `keystore.properties` or any `logins*.json`. I did not run tests, inspect live rows, redirect settings, cron run history, email deliverability or TOTP enrollment. The theme ideas in section 11 were not reviewed. I used the owner's decisions (one admin, Dominion facts, still building, no chosen theme) as given.
