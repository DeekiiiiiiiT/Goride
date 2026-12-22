# Roam Plug Partners — Auto Parts: second-opinion review

**Verdict:** the plan is not ready for design or build while the High findings below are open.

**Basis:** I read the plan, `CLAUDE.md`, the app pack, the latest catalogue and places migrations, the auth role helpers, the existing account-deletion and email code, and the deploy/test-copy configuration. I ran read-only queries against live project `csfllzzastacofsvcdsc` through the Supabase REST API (including one read-only RPC call). I made no writes and did not touch the test-copy slots. Nothing is built yet, so this is a plan review, not a screen walk. I could not read the live Supabase Auth SMTP/captcha dashboard or check DNS for `partners.roamplug.app`.

## Findings

### High

**R-01 — Store items are linked to the wrong catalogue record. High.**
- **Plan:** §7 Data (`stock_item.part_group_id`), §6 D3–D4, §11 finding 5 ([plan:191–192, 264, 383](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L191-L192>)).
- **Problem:** `part_interchange_group` is the fitment group, not the part. It has a code, label and fit scope; it has no brand, manufacturer part number or part name. Linking a store item only to that group cannot fill D4 truthfully, cannot search the store item against the part number, and shows every listing in the group as “fits”. Some groups mix left and right parts.
- **Evidence:** live read-only query: 172 groups, 174 `part_master` rows; 3 groups have more than one master part (one has 7), 7 groups have no master part, and 8 groups have both left and right listings. The current fitment function joins `part_master` to the group and filters listings ([20261106121400_parts_for_vehicle_audit_gaps.sql:80–105, 158–193](<C:/Roam/Goride/supabase/migrations/20261106121400_parts_for_vehicle_audit_gaps.sql#L80-L105>)). `part_master` carries `name`, `manufacturer`, `oem_part_number`, `oem_part_number_norm` and `catalog_decision`.
- **Fix:** replace `stock_item.part_group_id` with `part_master_id` referencing `public.part_master(id)` with `ON DELETE SET NULL`; take the item name, brand and part number from that master row, and take “fits these cars” through the current `parts_for_vehicle` / `part_listing` path. Treat a master row whose `catalog_decision` is `rejected` as unlinked.

**R-02 — The catalogue coverage is 63 car versions, not 3,178, and most parts are unconfirmed. High.**
- **Plan:** §2 Today, §1 success signal, §11 finding 4 ([plan:23–25, 38–39, 378–382](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L23-L25>)).
- **Problem:** The plan promises “Pick a car → part” over the whole catalogue. In reality only 63 of 3,178 `vehicle_catalog` rows have any fitment listing. The remaining 3,115 versions show no parts. Also, of 174 master parts only 49 are confirmed; 125 are pending, and only 44 of 172 groups have at least one confirmed part. The current function uses `part_listing`, not the legacy `interchange_fitment_rule`.
- **Evidence:** live read-only query: `vehicle_catalog` = 3,178; `part_listing` = 382 rows with 63 distinct `vehicle_catalog_id`; `interchange_fitment_rule` = 369 rows, also only 63 distinct vehicles; 174 `part_master` rows (49 confirmed, 125 pending). `parts_for_vehicle` reads `part_listing` ([20261106121400_parts_for_vehicle_audit_gaps.sql:80–105](<C:/Roam/Goride/supabase/migrations/20261106121400_parts_for_vehicle_audit_gaps.sql#L80-L105>)) and only rejects `catalog_decision = 'rejected'`, not pending ([same file:190–193](<C:/Roam/Goride/supabase/migrations/20261106121400_parts_for_vehicle_audit_gaps.sql#L190-L193>)). The app pack says parts are “Confirmed” only from trusted sources ([app.md:90](<C:/Roam/Goride/docs/app-pack/app.md#L90>)).
- **Fix:** rewrite the scope and success signal around a 63-version picker and 49 confirmed parts, gate store/admin catalogue search to `catalog_decision = 'confirmed'`, and show “No parts listed for this car — search by name or number” for the other versions. Put catalogue expansion in its own later plan.

**R-03 — “Correct count” can silently overwrite a sale made while the sheet was open. High.**
- **Plan:** §5 rule 3, §6 D8, §7 `record_move`, §9 concurrency ([plan:107, 196, 273, 319](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L107>)).
- **Problem:** The manager opens Correct count showing 5, then staff sell 1, then the manager saves 5. The row lock only makes writes take turns; it does not detect that the count changed. The correction records “5” and erases the sale from `on_hand`.
- **Evidence:** D8 sends only “real count”; rule 3 defines the correction as the difference; the edge case covers two sales, not a stale count sheet ([plan:319](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L319>)); `record_move` is the only writer ([plan:273](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L273>)).
- **Fix:** send `expected_on_hand` from the sheet; inside `partners.record_move` compare it under the item row lock and return 409 with the new count (“Stock changed — it is now 4. Check the shelf again.”) instead of recording. Add a done test for this exact race.

**R-04 — A two-branch store has no recorded stock transfer in P0. High.**
- **Plan:** §3 P0/P1, §5 rule 1, §6 D2/D7 ([plan:58–59, 102, 190, 195](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L58-L59>)).
- **Problem:** Locations and per-location stock are P0, but moving stock between the shops is P1. A real two-branch counter must “correct down” one shop and “receive” the other, which loses the transfer trail and makes in-transit stock ambiguous.
- **Evidence:** P1 explicitly parks “move stock between a business's locations” ([plan:59](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L59>)); P0 has only received, sold, returned, correction and undo ([plan:58, 102](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L58>)).
- **Fix:** add a P0 **Transfer** move: choose item, from-location, to-location and quantity; one transaction writes a paired out and in move linked by a transfer id, refuses negative source stock, and shows the transfer with both locations in Moves and item history. No in-transit state.

**R-05 — Retry safety covers inventory moves only. High.**
- **Plan:** §8 calls and limits, §5 rule 11, §9 retries ([plan:292, 297, 303–308, 320](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L292>)).
- **Problem:** A timeout followed by a retry can create a second business and owner membership, a second item (when no SKU is supplied), a second upload load, a second admin link action or a second invite email. Only `POST moves` has `request_key`; the UI rule for keeping a key through a retry is absent.
- **Evidence:** the call table gives `request_key` only to moves ([plan:304](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L304>)); `POST join` and `POST stock` have no idempotency field ([plan:297, 303](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L297>)); the retry edge case only describes the move key ([plan:320](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L320>)).
- **Fix:** make every create, send and state-changing call accept a required `request_key`; store it uniquely with its scope (`join` by user, business calls by business, admin calls by staff user), return the first result for a repeat, and have each form create the key when it opens and reuse it until success.

**R-06 — An invite link is not tied to the invited email, and email confirmation is off. High.**
- **Plan:** §6 A4, §5 rule 10 ([plan:130–131, 166](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L130-L131>)).
- **Problem:** A forwarded invite, or a person already signed in to a different email account, can accept the invite for the wrong account. The config also allows sign-up without email confirmation.
- **Evidence:** A4 only shows “Accept → Home” and “Decline”; it never compares the signed-in email with the invite email ([plan:166](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L166>)). `enable_confirmations = false` and `otp_expiry = 3600` in [config.toml:251–259](<C:/Roam/Goride/supabase/config.toml#L251-L259>).
- **Fix:** accept only when the invite token is valid and the signed-in account has a verified email equal to the invite email (case-insensitive); otherwise show “Sign in as the invited email” without creating a membership. Decline returns to the previous screen instead of signing the person out.

**R-07 — Roam Plug Admin bypasses the MFA that Dominion requires. High.**
- **Plan:** §6 H, §8 admin calls ([plan:228, 293, 309](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L228>)).
- **Problem:** The plan protects `/admin` only with a Roam staff role. A stolen Roam staff password or session can read every store's stock and approve, suspend or link records without the second factor that the existing Dominion admin makes staff pass.
- **Evidence:** Dominion holds the admin UI until `aal2` ([AdminPortal.tsx:96–151, 178–184](<C:/Roam/Goride/apps/admin/src/components/admin/AdminPortal.tsx#L96-L151>), [StaffMfaStep.tsx:56–163](<C:/Roam/Goride/apps/admin/src/components/auth/StaffMfaStep.tsx#L56-L163>)); the Partners plan has no MFA screen or condition ([plan:228–236, 293–311](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L228-L236>)).
- **Fix:** reuse `StaffMfaStep` for `/admin` and require `aal2` on every admin server call; an `aal1` session gets 403 `MFA required` from the server, not just a hidden page.

**R-08 — Suspending a business also prevents removing a compromised staff member. High.**
- **Plan:** §5 rule 8, §4 access matrix ([plan:83–96, 123](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L83-L96>)).
- **Problem:** “Suspended: everything is read-only; the server refuses every write” includes staff removal, role changes and invite revocation. A suspended store cannot cut off a staff account that should lose access.
- **Evidence:** the suspension rule explicitly says every write is refused ([plan:123](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L123>)); staff management is in the same write matrix ([plan:91](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L91>)).
- **Fix:** when suspended, allow the owner only to remove members, change roles and revoke/resend invites; keep all stock, item, location, upload, business and section writes at 423.

**R-09 — Account deletion does not cover the new partner tables. High.**
- **Plan:** §6 A5, §5 rule 10 ([plan:131, 167](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L131>)).
- **Problem:** The existing delete-account functions know organizations, workforce memberships, drivers and identities only. If A5 calls them unchanged, a non-last-owner partner can be deleted while their partner membership and personal details remain; a sole owner can be deleted and leave an orphan business. A hard auth delete can also break or erase move history.
- **Evidence:** `platform.account_deletion_check` and `platform.delete_own_account` contain no partner tables ([20261215112915_delete_own_account.sql:12–49, 83–148](<C:/Roam/Goride/supabase/migrations/20261215112915_delete_own_account.sql#L12-L49>)). A5 only states the last-owner refusal ([plan:167](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L167>)).
- **Fix:** extend the existing blocker and delete routine: block while the person is the last active owner, otherwise end their partner memberships, revoke their invites, clear their name/email from membership and upload rows, keep stock/move/admin history with anonymous actor ids, and never cascade-delete a business or its moves.

**R-10 — The invite sender described in the plan does not exist for a custom 7-day token. High.**
- **Plan:** §8 Email ([plan:315](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L315>)).
- **Problem:** “The project's existing auth email sender” sends Supabase Auth's invite template with Supabase's own link and expiry; it cannot send the plan's `partners.invite` token. The repo's auth SMTP block is commented, while the project has a separate SMTP/Resend helper used by delivery.
- **Evidence:** repo auth settings set `otp_expiry = 3600` and leave `[auth.email.smtp]` and the invite template commented ([config.toml:259–274](<C:/Roam/Goride/supabase/config.toml#L259-L274>)); existing staff invites use `auth.admin.inviteUserByEmail` ([team_staff_service.ts:225–239](<C:/Roam/Goride/supabase/functions/_fleet-server/team_staff_service.ts#L225-L239>)); direct mail goes through `sendNotificationEmail` and Resend/SMTP ([merchantAdminShared.ts:110–173](<C:/Roam/Goride/supabase/functions/delivery/admin/merchantAdminShared.ts#L110-L173>)).
- **Fix:** extract the existing SMTP/Resend helper for the `partners` function and send the partner invite URL (with the stored token hash and seven-day expiry) directly; do not depend on `auth.admin.inviteUserByEmail` for this invite.

**R-11 — One 120-a-minute limit for every write is not enough for email or parsing abuse. High.**
- **Plan:** §8 Limits ([plan:313](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L313>)).
- **Problem:** An owner can trigger 120 invite emails a minute, and an authenticated user can send 120 five-megabyte spreadsheet parses a minute. There is no per-business cap, no per-IP cap on sign-up/join, no daily email budget and no bot check. The public auth settings also allow requests every second and have captcha commented out.
- **Evidence:** the plan states only “120 a minute per person” ([plan:313](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L313>)); `[auth.captcha]` is commented ([config.toml:239–243](<C:/Roam/Goride/supabase/config.toml#L239-L243>)) and `max_frequency = "1s"` ([config.toml:254–255](<C:/Roam/Goride/supabase/config.toml#L254-L255>)).
- **Fix:** add one shared server-side limiter with stricter, stored limits: 10 invites an hour and 30 a day per business, 10 uploads an hour and 30 a day per user, 5 joins an hour per IP, a global daily send budget, and a 429 with `Retry-After`; apply the same limiter to reads that search across all stores.

**R-12 — “Link every item with this part number, across stores” can attach the wrong part to many stores. High.**
- **Plan:** §6 H4, §10 done test 24 ([plan:235, 360](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L235>)).
- **Problem:** A part number is not a unique catalogue identity. The same number appears under different brands, and one group can hold OEM and aftermarket parts. Applying a link to every store with that text match can give unrelated stock the wrong car fitment, with no preview or undo.
- **Evidence:** live `part_master` has 174 rows; one front-brake-pad group has 7 parts, including Toyota and Daihatsu rows both numbered `04465-B1190`. The plan says one link can apply to “all items with this part number” across stores ([plan:235](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L235>)).
- **Fix:** remove the cross-store bulk-by-part-number action. Let Roam staff pick one exact `part_master` row, preview all matching items inside one chosen business where normalized brand/manufacturer and part number both match, then apply and log each item separately.

### Medium

**R-13 — A 5,000-row / 5 MB upload is handled inside one edge request with no job. Medium.**
- **Plan:** §6 F1–F4, §8 uploads and limits ([plan:208–214, 308, 313](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L208-L214>)).
- **Problem:** Parsing an Excel file and loading 5,000 rows in one database transaction inside the edge request will hit the project's 150-second gateway limit and 2-second CPU budget before a large store finishes. There is no progress, queued state or worker; the existing Dominion importer already uses background jobs for this size.
- **Evidence:** the project records the 150-second limit and 2-second CPU limit ([maintenance-enterprise-rebuild-review.md:394](<C:/Roam/Goride/docs/maintenance-enterprise-rebuild-review.md#L394>), [review-round-1.md:78](<C:/Roam/Goride/docs/part-pictures-build/review-round-1.md#L78>)); the existing importer handles 5,000 rows/5 MB through background checking ([dominion-parts-revamp-inventory.md:302–305](<C:/Roam/Goride/docs/plans/dominion-parts-revamp-inventory.md#L302-L305>)).
- **Fix:** make an upload a queued job: `upload_batch.status` moves through queued, parsing, preview_ready, loading, done or failed; a worker parses/validates and a single SQL transaction loads the accepted rows; the screen shows progress and retry. Keep 5,000 rows/5 MB as the job cap.

**R-14 — The “same file” rule uses a business-wide fingerprint, so the second branch cannot load the same supplier file. Medium.**
- **Plan:** §7 `upload_batch`, §6 F1, §9 upload edge ([plan:210, 266, 321](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L210>)).
- **Problem:** The upload starts with a chosen location, but the unique key is `(business_id, file_fingerprint)`. Loading the same file at Branch B after Branch A is rejected as “already loaded”, even though it is a different stock location.
- **Evidence:** F1 has a location picker ([plan:210](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L210>)); the table says `UNIQUE (business_id, file_fingerprint)` ([plan:266](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L266>)).
- **Fix:** make the unique key `(location_id, file_fingerprint)` and scope “already loaded” messages and lookup to that location. A repeat in the same location stays a duplicate; another location is a new upload.

**R-15 — An undo move can itself be undone, which reapplies the original move. Medium.**
- **Plan:** §5 rules 1–2, §7 `stock_move`, §6 D9, §10 test 9 ([plan:102–106, 197, 265, 345](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L102-L106>)).
- **Problem:** `undo` is a move kind and the UI offers Undo from move rows. Nothing forbids undoing an undo row; that reverses the reversal and brings the original quantity back. The unique `undoes_move_id` only prevents two undos of the same original.
- **Evidence:** the move kinds include `undo` and `undoes_move_id` is unique ([plan:102–105, 265](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L102-L105>)); D9 does not exclude undo rows ([plan:197](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L197>)); test 9 only checks a second undo of the sale.
- **Fix:** enforce in the database and server that only non-undo moves can be targeted by `undo_move`; hide the action on undo rows and add a refused “undo an undo” test.

**R-16 — The plan never explicitly gives the owner a way to make another owner. Medium.**
- **Plan:** §6 G5–G6, A5, §5 rule 10 ([plan:131, 167, 223–225](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L131>)).
- **Problem:** A5 tells a sole owner to “make someone else owner first”, but Invite offers only Manager/Staff and Change role never lists Owner. The owner succession path required by the last-owner rule is therefore not specified.
- **Evidence:** G5 roles are “Manager / Staff” ([plan:224](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L224>)); G6 only says “Role choice” ([plan:225](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L225>)); A5 requires making someone else owner ([plan:167](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L167>)).
- **Fix:** add an explicit “Make owner” choice on G6 for an active member, with a confirmation naming the person and the last-owner guard; keep invitations to Manager/Staff.

**R-17 — Closing a business is a permanent dead end and contradicts the admin Closed tab. Medium.**
- **Plan:** §5 rule 8, §6 H1–H2 ([plan:124, 232–233](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L124>)).
- **Problem:** The owner can close the business after typing its name, but neither the owner nor Roam staff has a Reopen action for Closed. At the same time, H1 has a Closed tab and H2 says “Reopen (Suspended)” only. “Nobody can open it” also conflicts with staff being able to open Closed businesses.
- **Evidence:** the closed rule says “nobody can open it” ([plan:124](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L124>)); H2 lists Reopen only for Suspended ([plan:233](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L233>)).
- **Fix:** define Closed as partner-member access off; Roam staff can still open H2 read-only, and H2 gets “Reopen closed business” with a required reason written to H5. An owner reopening from their own Closed screen is not added.

**R-18 — Sign-in messages reveal whether an email has an account and which provider it uses. Medium.**
- **Plan:** §6 A1–A3 ([plan:163–165](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L163-L165>)).
- **Problem:** “No account”, “wrong password” and “This email signs in with Google” let anyone test emails and learn who has a Partner account and how they sign in.
- **Evidence:** A1 explicitly lists those errors and the provider hint ([plan:163](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L163>)).
- **Fix:** show the enabled sign-in choices to everyone, use one failure message (“Email or password is wrong”), and give the same “Check your email” answer to every reset request.

**R-19 — The three-tap sale from Home cannot happen with the screen flow the plan describes. Medium.**
- **Plan:** §1 success signal, §6 C1 and D6, §10 test 5 and test 11 ([plan:24, 183, 194, 341, 347](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L24>)).
- **Problem:** C1 search opens the item, while Sell from Home opens D6 and asks for an item search. Selling two therefore needs Sell → search/select item → quantity + → Record sale: at least four taps. Done test 5 asks for three from Home.
- **Evidence:** C1 and D6 ([plan:183, 194](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L183-L194>)); test 11 says Home search opens the item ([plan:347](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L347>)); test 5 says two from Home in three taps ([plan:341](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L341>)).
- **Fix:** put a one-tap “Sell” action on every Home item search result; it opens D6 with that item and quantity 1 already filled. Then + and Record sale are the third tap for two units. Rewrite test 5 around that exact path.

**R-20 — The plan has no state contract, so the Home tiles, Stock, Item and Moves can disagree after a write. Medium.**
- **Plan:** §6 shared states, §9 offline and removed-person edge, §10 test 30 ([plan:150–157, 324, 329, 366](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L150-L157>)).
- **Problem:** It never says where server lists live, which cache keys each write refreshes, or what is cleared on business switch, sign-out, removal or suspension. A sale on D6 can leave Home's tiles and D1's list using the old count; test 30 promises join fields survive a reload with no draft rule behind it.
- **Evidence:** shared states cover only appearance and offline ([plan:150–157](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L150-L157>)); offline says already-loaded lists stay ([plan:329](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L329>)); test 30 mentions fields kept but there is no State section or storage key.
- **Fix:** add a State section with one query cache keyed by business, location, item, filters and page; every write refreshes Home summary, stock list, item, moves and upload lists, and admin stock; sign-out, business switch or membership removal clears it. Persist the Join and column-mapping draft per user until success.

**R-21 — A person in two businesses has no “Add a business” entry point. Medium.**
- **Plan:** §4 access, §6 A6 and More/Business ([plan:79, 168, 216–226](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L79>)).
- **Problem:** The rules and `POST join` allow adding another business, and A6 lists them only when there are already two. No screen has the button that starts a second Join.
- **Evidence:** A6 only switches between existing businesses ([plan:168](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L168>)); `POST join` is also “adding another” ([plan:297](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L297>)); the More and Business screens have no Add business action ([plan:216–226](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L216-L226>)).
- **Fix:** add “Add a business” to the A6 sheet (and show A6 for a signed-in person even with one business), opening B1 for the new business.

**R-22 — The existing read-only `platform_analyst` role is left out of the admin access design. Medium.**
- **Plan:** §4 roles and admin calls ([plan:74, 83–96, 293, 309](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L74>)).
- **Problem:** The plan names three Roam roles as “Roam staff”. The shared auth code has a fourth platform role, `platform_analyst`, and treats platform roles as product-admin roles. If generic role checks are reused, analysts either get write access or are silently denied the read-only access their role implies.
- **Evidence:** platform roles include `platform_analyst` ([dominionPermissions.ts:36–43](<C:/Roam/Goride/packages/auth-client/src/dominionPermissions.ts#L36-L43>), [productAdminRoles.ts:7–12](<C:/Roam/Goride/packages/auth-client/src/productAdminRoles.ts#L7-L12>)); the plan lists only the other three ([plan:74](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L74>)).
- **Fix:** give `platform_analyst` read-only access to all `/admin` GETs (H1–H5), with 403 from every approve, suspend, reopen and link call.

**R-23 — Roam staff should not receive partner staff names or emails to do stock administration. Medium.**
- **Plan:** §4 access matrix, §6 E1 and H ([plan:85, 96, 204, 233–236](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L85>)).
- **Problem:** The matrix grants Roam staff read access to moves. A move row shows “who”, which is a partner employee's identity. That identity is not needed to answer who has stock, approve a business or link an item, and H2 already limits the admin view to a staff count.
- **Evidence:** Roam staff “see stock and moves” ([plan:85](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L85>)); E1 shows the person ([plan:204](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L204>)); H2 only needs a count ([plan:233](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L233>)).
- **Fix:** remove partner-member identity from every Roam staff response and admin screen: return store, location, item, quantity, price and time without member name or email; keep the Roam actor only in the staff action log.

**R-24 — A closed business keeps personal data with no end date or cleanup. Medium.**
- **Plan:** §5 rule 8, §6 A5, §7 business ([plan:124, 167, 259](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L124>)).
- **Problem:** Closed keeps “data” indefinitely; the table has no `closed_at`/`closed_by`, and neither account deletion nor any job clears the owner's phone/email, location phones/addresses, or former staff and invite emails.
- **Evidence:** the closed rule says data is kept ([plan:124](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L124>)); the business columns have status and approval fields only ([plan:259](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L259>)); A5 only deletes one account ([plan:167](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L167>)).
- **Fix:** add `closed_at` and `closed_by`; give the owner a CSV export at close, then after 12 months clear the business phone/email, location addresses/phones and all partner names/emails/invites, keeping stock counts and move facts under the business id. Add the cleanup job to the build.

### Low

**R-25 — “We also do this” ticks are P0 data collection with no user yet. Low.**
- **Plan:** §3 P0, §6 B3 and G7 ([plan:58, 128, 176, 226](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L58>)).
- **Problem:** Saving interest ticks for Mechanics, Facilities and Online services adds fields, validation and screens for section plans that are not built and have no consumer in this build.
- **Evidence:** B3/G7 collect and edit the ticks ([plan:176, 226](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L176-L226>)); P0 includes them ([plan:58](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L58>)).
- **Fix:** remove the ticks and `business.also_does` from this build; show the three Coming soon cards with no editable interest field. Add the interest question in the Mechanics/Facilities plan that will use it.

**R-26 — The screen count is 39, not 37. Low.**
- **Plan:** §6 count ([plan:238](<C:/Roam/goride-plug-partners-plan/docs/plans/plug-partners-auto-parts.md#L238>)).
- **Problem:** The stated count understates the design work and does not match the IDs listed in the same section.
- **Evidence:** A1–A6 (6), B1–B4 (4), C1 (1), D1–D10 (10), E1 (1), F1–F5 (5), G1–G7 (7), H1–H5 (5) = 39 screens; with 7 shared states that is 46 per device, not 37 + 7 = 44.
- **Fix:** correct the count to 39 screens plus 7 shared states (46 per device, about 92 drawings).

## Checked and fine

- The catalogue facts are real: `public.part_interchange_group` = 172, `public.part_master` = 174, `public.part_listing` = 382, `public.interchange_fitment_rule` = 369, `public.part_oe_reference` = 19, `public.vehicle_catalog` = 3,178, `public.part_listing_exclusion` = 0.
- “Search by name or part number” can be built, but from `part_master.name`, `part_master.oem_part_number` / `oem_part_number_norm`, `part_master.manufacturer`, and `part_oe_reference.oe_number_norm` joined on `part_oe_reference.part_id = part_master.id`; not from the group label.
- “Pick a car → part” can be built for the versions that have listings: `vehicle_catalog.id`, `make`, `model`, `production_start_year`, `production_end_year`, `chassis_code`, `engine_code`, `platform_id`, `engine_family_id`, then `parts_for_vehicle(p_catalog_id, p_component_id, p_vehicle_year)`. I called it read-only for one of the six Toyota Roomy versions and got real parts, including front brake pad sets. The coverage limit is R-02.
- `parts_for_vehicle` already applies `part_listing_exclusion_blocks`, reads `part_listing` with `year_from`/`year_to`, and filters `catalog_decision = 'rejected'`; the current function is the source to follow, not the older rule table ([20261106121400_parts_for_vehicle_audit_gaps.sql:80–105, 190–193](<C:/Roam/Goride/supabase/migrations/20261106121400_parts_for_vehicle_audit_gaps.sql#L80-L105>)).
- Places matches the plan's link type: `places.place.id` is `text`, `lat`/`lng` are `double precision`, and `places.place_type` has an active `parts_store` row. Live counts today are 218 places, 230 place facilities and 17 place types; the plan's 217/228 were already stale.
- The catalogue tables are not for direct authenticated use: `part_listing` has RLS and its grants to `anon`/`authenticated` were revoked ([20261030193000_part_listings.sql:43–55](<C:/Roam/Goride/supabase/migrations/20261030193000_part_listings.sql#L43-L55>)); the `partners` schema with one server entry point is the right shape.
- Access by membership, not by a user role, is consistent with the existing auth helper: roles come from `app_metadata`, never client-writable `user_metadata` ([jwtRole.ts:17–50](<C:/Roam/Goride/packages/auth-client/src/jwtRole.ts#L17-L50>)).
- Plan finding 2 is real: the GitHub deploy workflow has a fixed function list and no `partners` entry ([deploy-supabase-edge.yml:91–126](<C:/Roam/Goride/.github/workflows/deploy-supabase-edge.yml#L91-L126>)).
- Plan finding 1 is real for the repo configuration: `partners.roamplug.app` is not in the current redirect list, and 5184/5194/5204 are not in the test-copy slot definitions.
- The plan's existing `platform.delete_own_account` hole is real: the function exists and handles existing apps, but it cannot see the new partner tables (R-09).

## Outside my area

- Visual hierarchy, colour contrast, target sizing and dark mode: for `ux-layout` / `ux-accessibility`.
- Legal retention periods and privacy-policy wording for Jamaican law: for the owner's lawyer.
- Whether DNS for `partners.roamplug.app` and the Vercel project exist: for `release-manager`; I did not check them.
- Live Supabase Auth SMTP, captcha and other dashboard settings: for `ops-env`; I checked the repo config only.
- The existing RLS and security state of unrelated project tables: for `supabase-auditor`.
