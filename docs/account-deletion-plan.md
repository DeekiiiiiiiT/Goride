# Delete my account (Roam Fleet, Roam Driver, Roam Plug)

Rev 1, 15 Dec 2026.

## 1. Goal
Anyone who signed up in Roam Fleet, Roam Driver or Roam Plug can delete their own account from inside the app, so the iPhone apps pass Apple rule 5.1.1(v).

Who: every signed-in person in the 3 apps. Problem: there is no way to do it today in Fleet or Driver, and Plug's half-built one is unsafe (see Findings).

## 2. Today
- Roam Plug: a "Delete My Account and Data" button exists (`apps/plug/src/screens/generated/PrivacyDataScreen.tsx:300`), and a server route `DELETE /explorer/me` (`supabase/functions/explorer/index.ts:786`) hard-deletes the sign-in.
- Roam Fleet: only "Log out" in the account menu (`apps/fleet/src/components/layout/AppTopNav.tsx:350`).
- Roam Driver: Settings page has only "Navigation" (`apps/driver/src/components/settings/DriverSettingsPage.tsx`).
- One sign-in is shared by all Roam apps. The same person can be a Plug customer and a Fleet owner.

## 3. Users and permissions
- Each person can delete only their own account. Nobody can delete someone else's from these screens.
- The server checks the sign-in itself; the screen never deletes anything.

## 4. Screens
Same 3-step flow in all 3 apps (phone: full-screen steps with the main button stuck to the bottom; desktop/tablet: a centred dialog).

**Where the button lives**
- Fleet: account menu (top-right picture) → **Delete my account**, just above Log out; on phone/tablet the same item sits above Log out in the side drawer (`AppSidebar.tsx`). Every role sees it (owner, manager, any staff). Settings is not used because some roles can't open it.
- Driver: Settings → new **Account** section → **Delete my account** row.
- Plug: Account → Privacy & data → **Delete my account and data** (already there; it is rewired to the shared flow).

**Step 1 — What happens** (opens at once, checks with the server)
- Loading: "Checking your account…"
- Title: "Delete your account?"
- "What goes": your sign-in, your name, phone, email and photo, your saved settings and notifications. (Plug adds: your cars, fuel and service logs, reminders.) (Driver adds: your licence and address photos.)
- "What stays": trips, pay, fuel, tolls and money records your company must keep by law. They stay with the company with your name kept on them only where the company needs it for its records. You can't see them any more.
- "This can't be undone. You can sign up again later with the same email or phone, as a new account."
- Buttons: **Continue** (red outline), **Keep my account** (main).
- Error: "We couldn't check your account. Try again." + **Try again**.

**Step 1 when blocked — Fleet company owner with other people**
- Title: "Hand over your company first"
- "You own <Company>. It has <N> other people. Before you delete your account, hand the company to another staff member, or contact us to close it."
- Buttons: **Hand over ownership** (goes to Team → hand over, which already exists), **Contact us** (opens the support email), **Close**.

**Step 2 — Confirm**
- "Type DELETE to confirm" box. **Delete my account** button stays off until the word matches (any case).
- Apple sign-in users (only once Apple sign-in is switched on): one extra tap, **Confirm with Apple**, so we can also cancel Apple's link to Roam.
- While deleting: button shows "Deleting…", can't be pressed twice, Back is off.
- Error: "Your account wasn't deleted. Try again." The account is untouched or half-done steps finish on the retry.

**Step 3 — Done**
- The app signs out and shows the welcome/sign-in screen with a banner: "Your account is deleted."

Screens that stay as they are: every sign-in, sign-up, Team and Settings screen apart from the one new row/menu item.

## 5. Rules
1. A person can always delete their own account, except a Fleet company owner whose company still has other people (staff seats, drivers or crew). They must hand over first or ask us to close the company.
2. A Fleet owner whose company has nobody else (a one-person company, e.g. the Apple reviewer's test company): deleting the account also switches the company off (status "deactivated"). Its records stay.
3. A driver or staff member who deletes: their place in every company ends ("account deleted"). The company keeps their trips and money records; the driver's name stays on those records; their phone, email, licence and address photos are removed.
4. Money and business records (trips, ledger, settlements, fuel, tolls, cash, statements) are never deleted.
5. Personal app data is deleted: Plug cars and logs, notifications, push links, saved places, profile details.
6. The sign-in is removed so the email/phone can't sign in any more, every open session is ended, and the email/phone can be used to sign up again as a brand-new account.
7. Every deletion leaves one log line (who, when, "account deleted"), with no personal details in it.
8. Doing it twice is safe: a second press or a retry after a dropped connection finishes the job, never errors on half-done work.

## 6. Data
No new tables. One new database function, `platform.delete_own_account(user_id)`, run only by the server (service role), all in one transaction:
- Blocks (returns "owns company") when rule 1 applies, changing nothing.
- One-person companies owned → `status = 'deactivated'`; pending ownership hand-overs from/to the person → cancelled.
- `fleet.workforce_memberships` → ended, reason "account_deleted"; `platform.user_roles` for the person → removed.
- `fleet.drivers` rows linked to the person → `user_id` cleared, phone/email/licence/address links cleared, status inactive; name kept.
- `public.driver_profiles` → personal columns cleared (names, phone, date of birth, gender), status deactivated, reason "account_deleted".
- `platform.identities` → email, phone, display name cleared.
- `explorer.*` (Plug) rows of the person → deleted (profile, cars, logs, reminders, notifications, pin receipts, push links); Plug price reports and place evidence by the person's hash → deleted (as today).
- Web-push links (`explorer.push_subscription`) → deleted. (Fleet/Driver keep no push tokens today.)
- Staff alert phones (`platform.staff_alert_phones`) of the person → deleted.
- One row in `platform.permission_audit_log` ("account_deleted").

Done by the server around the database function:
- Fleet driver memberships are ended inside `platform.delete_own_account` (reason `worker_left`, ended by the person), which also switches the driver profile to independent, clears the `driver:<id>` cache entry and writes one `account_deleted` audit line. Offboarding warnings (car assigned, money owed) do **not** block an account deletion; the company sees the driver as left and settles from its records.
- Sign-in details: name and avatar in the sign-in record cleared before the soft delete (staff lists read the name from there; they will show "Deleted user").
- Files: every file the person's records point to (Fleet licence and address photos, Plug price-report photos) is deleted with the existing `removeStoredFiles` helper. The file store cannot list a folder, so a file nothing points to any more is not found; those are already unreachable.

Then the sign-in itself is **soft-deleted** (Supabase's built-in soft delete): it can't sign in, its email/phone are freed and its Google/Apple links removed, but the id stays so the company's records don't break. A hard delete is never used: it would wipe the owner's whole company (see Finding F1).

## 7. Server
`identity` edge function (already deployed by CI) gets two routes:
- `GET /identity/account/deletion-check` → `{ canDelete, blocker: null | "owns_company", company: { name, otherPeople } | null, usesApple }`.
- `POST /identity/account/delete` body `{ confirm: "DELETE", appleAuthorizationCode?: string }` → `200 { deleted: true }`; `409 { code: "owns_company", message }`; `400` wrong confirm word; `401` not signed in. `410 { code: "already_deleted" }` when a retry's token belongs to an account that is already gone (the app then finishes; a plain 401 is never shown as "deleted").
  Order: check sign-in → run `platform.delete_own_account` → revoke Apple (if an Apple code was given and the Apple keys are set) → end all sessions → soft-delete the sign-in. Each step is safe to repeat.
- Plug's `DELETE /explorer/me` calls the same shared code (no more hard delete).
- No personal details in logs (user id only). No extra rate limit: the route needs a signed-in session and the word DELETE, and a second try after success gets "signed out".

## 8. Edge cases
- Owner with others: blocked with a plain message (rule 1). Owner of several companies: blocked if any one has other people.
- Pending hand-over that the person sent or received: cancelled.
- Connection drops mid-delete: retry finishes; if the sign-in was already gone the app just shows "deleted" and signs out.
- Signed in on another phone: that session ends; next open shows sign-in.
- Same person in Plug and Fleet: one account, so deleting in either app deletes it for all Roam apps. Step 1 says: "This deletes your Roam account in every Roam app."
- Apple sign-in is off today, so there are no Apple accounts yet; the Apple step only appears for Apple accounts. Cancelling Apple's link needs the Apple key on the server: 4 server secrets (`APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` = the .p8 file, `APPLE_CLIENT_IDS` = the allowed app ids, comma separated). They are added to the Apple setup docs as one extra step when Apple is switched on. Without them the account is still deleted and Apple's link is left for the person to remove in their Apple settings.
- Test copy: deletion tests use fresh sign-ups and extra test people, never the 15 seeded logins, so `testcopy:check` keeps passing for other sessions.

## 9. Done tests (run on the test copy)
1. Plug customer deletes → signed out, "Your account is deleted"; cannot sign in again; Plug data rows gone.
2. Plug: signing up again with the same email works and shows an empty garage.
3. Driver (fleet driver) deletes → signed out; company still shows their trips/pay under their name; their phone/email/licence links are empty; they are no longer in the company's list of active drivers.
4. Independent driver deletes → same as 3, no company involved.
5. Fleet manager deletes → seat removed; company unaffected.
6. Fleet owner with drivers/staff → blocked with "Hand over your company first"; nothing changed.
7. Fleet owner of a one-person company deletes → company deactivated, records kept, signed out.
8. Wrong confirm word → button stays off; server refuses `confirm` other than DELETE.
9. Keep my account / Close / Back → nothing changes.
10. Pressing Delete twice / retry after failure → one deletion, no error.
11. Server down at step 1 → "We couldn't check your account" + Try again.
12. Another open session of the same person is signed out.
13. Calling the delete route without sign-in → 401; nobody can delete another person's account.
14. Phone (393×852), tablet (820×1180) and desktop (1440×900) layouts for each app.
15. Log line written with no personal details.

## 10. Out of scope
- Admin-side deletion of other people (Dominion).
- Closing a whole company with other people from the app (we do it on request).
- Downloading your data in Fleet/Driver (Plug already has it).
- Deleting old uploaded files from storage in bulk (links are cleared now; the files are removed by a later cleanup job).

## 11. Findings
- F1 (High): `public.organizations.owner_id` is set to cascade when a sign-in is hard-deleted, and the company's settlement, week-close and statement tables cascade from the company. Plug's current `DELETE /explorer/me` hard-deletes, so a Plug user who also owns a Fleet company would wipe that company. Fix: Plug uses the shared soft-delete flow (section 7).
- F2 (Medium): Plug's delete button text "Delete My Account and Data" may not match the click rule `/delete account/` in `apps/plug/src/shell/actions.ts:706`, so the button may do nothing. Fix: match it by its `data-act="delete-my-account-and-data"` and route it to the new flow.
- F4 (High): Dominion's "full delete user" (`_fleet-server/register_residual_monolith_routes.tsx:12782`) also hard-deletes, so using it on a company owner wipes the company. Fix: it calls the same shared delete flow. (Separate small change after this one.)
- F3 (Medium): several older tables block a hard delete ("no action"/"restrict" to the sign-in, e.g. `rides.ride_requests`). Soft delete avoids them; no change needed.
