# Roam Fleet sign-up: pick what you run

**Where we stopped:** built, reviewed and tested 30 Dec 2026 on `claude/fleet-signup-products-b04c89`. Not pushed, not live. Next: the owner tries it, then server and website go live (either order), then a new Fleet phone build.

**Go live soon:** sign-up by email is broken in the code that is live today (Findings 1).

## The job
A new fleet owner says what they run before they make an account. Rideshare can be picked. Delivery, Taxi, Rental, Trucking and Shipping are shown as "Coming soon" and can't be picked.

- **Who:** someone who runs vehicles and is setting up Roam Fleet.
- **Worked if:** every new company has a real choice stored, and nobody can make a company for something that isn't built.
- **Not in this job:** a waiting list or email capture, the delivery screens, naming the company in the email sign-up, Roam Enterprise's own sign-up.

## What exists today
- **The choice is already stored:** `organizations.service_lines` (a list, `{rideshare}` by default), with a copy in the owner's preferences and profile. `rideshare` and `rush_delivery` are the only values used.
- **Two different things:** product line (`fleet` or `enterprise`: which product) and service lines (what the company runs). This job uses service lines only.
- **Live:** one Fleet company, with both lines. No Deliveries purchase was ever made.
- **Google and Apple** come back to `/signup` and run the setup steps. Step 3 there asks "What does your fleet do?" with Rideshare and Deliveries (a paid add-on).
- **Email** is meant to make the account and the company in one server call (`POST /signup`) and go to the dashboard. It never sees the choice, and it fails today (Findings 1).
- **No email waits to be confirmed** in Fleet's own sign-up: the server confirms it.

## Problems and the one fix for each
1. Email sign-up never reaches the choice. **Fix:** the choice becomes the first screen of `/signup`, before Google, Apple or email.
2. Someone who runs trucks makes an account before finding out. **Fix:** same as 1.
3. Google and Apple leave the page. **Fix:** Continue saves the pick on the device for 1 hour (localStorage, because the phone app can be closed while Google is open). The setup steps read it and start at the next step. If it's missing or old, the setup steps ask, so nobody is ever put into a kind they didn't see.
4. A new person can tap Google on the Sign in page, or come back another day. **Fix:** the same choice is step 1 of the setup steps.
5. Deliveries can be bought and picked today. **Fix:** the server refuses it at all three doors (below); the setup steps lose the Deliveries questions and the WiPay step.
6. The server quietly drops kinds it doesn't know and uses rideshare. **Fix:** it refuses them.
7. An unused shortcut (`FLEET_OAUTH_INTENT_KEY` in `AuthContext`) makes a bare company with no choice. Only the unused `FleetGoogleSignupButton` sets it. **Fix:** remove both.

8. In the phone app, a new person who taps Google on the Sign in page (or whose app was closed meanwhile) comes back to `/`, which shows the Sign in page again although they are signed in. **Fix:** at `/`, someone signed in to Roam Fleet with no company and no invite gets the setup steps, but only once the server has answered that they have none (a failed check keeps today's page, so staff never see it by mistake).

## Data
No database change. The stored value stays `{rideshare}`. What the coming-soon kinds will be stored as is decided when each is built.

## Server
One list, `supabase/functions/_shared/transportKinds.ts`: rideshare is open; delivery, taxi, rental, trucking and shipping are not. `rush_delivery` counts as delivery. `checkSignupKinds(value)`:

| Sent | Answer |
|---|---|
| nothing | rideshare (phone apps already installed send nothing by email) |
| only open kinds | those |
| any coming-soon kind, even beside rideshare | 403 `coming_soon`, "Delivery is coming soon. Pick Rideshare for now." |
| anything else (unknown word, empty list, not a list) | 400 `unknown_kind` |

| Door | Where it's checked |
|---|---|
| `POST /signup` (email), Fleet owners only | before the account is made, so a refusal leaves nothing behind |
| `POST /fleet-owner/provision` (Google, Apple) | after "already has a company", before any role or company is written |
| `POST /fleet/module-checkout` (Deliveries add-on) | first thing; nothing is bought. The payment provider's own callback stays |

Unchanged: driver sign-up, Enterprise sign-up, Fleet Admin changing a company's lines, invite-only and allowed-domain rules, the before-user-created hook.

## Screens
Same list in `apps/fleet/src/config/transportKinds.ts`; a test fails if the two lists differ.

**A. What do you run?** (first screen of `/signup`, and step 1 of the setup steps)
- Rideshare: the big card used today, already picked, since it's the only one.
- The other five: smaller rows with icon, name and a "Coming soon" chip. Real radio buttons, switched off.
- **Continue:** saves the pick, goes on.
- On `/signup` only: **Sign in** for people who already have a fleet.
- In the setup steps only: "Signed in as …", **Not you?**

**B. Create your fleet:** as now, plus **Back** to A.
**C. Sign up with email:** as now; sends the pick.
**D. Setup steps:** 1 what you run, 2 company, 3 details, 4 about the fleet, 5 about you. With a saved pick it opens at 2, with **Back** to 1.
**E. Invite only:** as now, shown in place of A.

Links: `?from=roamdriver` keeps its wording. `?line=rideshare` picks Rideshare. `?line=rush_delivery` (from Rush Courier) or any unknown word shows A with Rideshare picked; it can't pick a closed kind.

The saved pick is cleared when the company is made and on "Not you?".

## Removed and why
| Removed | Why |
|---|---|
| Setup step "What does your fleet do?" | replaced by A |
| Deliveries questions, WiPay step, `startFleetModuleCheckout` | Deliveries can't be picked |
| `FleetGoogleSignupButton`, the quick-create effect and its flag | unused; made a company with no choice |
| `signupLineParam.ts` | one list decides what's open |

## What must stay true
1. No door makes a new Fleet company for a kind that isn't open.
2. A refused email sign-up leaves no account behind.
3. The pick survives Google and Apple, on the web and in the phone app; if it's lost, the person is asked.
4. Existing companies are never asked, and keep both their lines.
5. Staff invites, drivers, riders and Enterprise accounts go where they go now.
6. Phone apps already installed can still sign up for Rideshare.
7. The server and the website can go live in either order.

## Scenarios (done-tests)
Phone 393×852, tablet 820×1180, desktop 1440×900 for looks; behaviour once each.

**Result, 30 Dec 2026, test copy slot B: 34 of 34 pass** (37 checks, `pnpm check:fleet-signup`). Google and Apple are played by the check, because neither is switched on for the test copy: the leaving, the coming back and the sign-in itself are real. Not run here: the real Google and Apple pages, a real phone, and the server's own invite-only refusal in 23 (that code is unchanged).

1. `/signup` opens on A: Rideshare picked, five "Coming soon".
2. A coming-soon row can't be picked by click or keyboard.
3. Continue → B; Back → A with the pick kept.
4. Email sign-up makes one company with `{rideshare}` and lands on the dashboard.
5. Email already used: clear message, nothing made.
6. Email with no signal: clear message, form kept.
7. Google: pick → leave → come back new → step 2 of 5 → finish → company stored with name and `{rideshare}`.
8. Apple: same.
9. Google from the Sign in page (no pick): step 1 of 5 asks.
10. Google cancelled: on the web back on A (the page really left), in the phone app still on B; buttons work.
11. Phone app: leave to Google, come back by the app link → step 2.
12. Phone app closed while Google was open: pick still there. 12b: Google from the Sign in page there asks.
13. Saved pick over 1 hour old, or tampered with: asked again.
14. Reload in the setup steps: pick kept.
15. `?from=roamdriver`: its wording, choice and pick kept.
16. `?line=rush_delivery`, `?line=taxi`, `?line=junk`: A, Rideshare picked.
17. Device storage blocked: still works, asked again after Google.
18. Existing owner signs in: dashboard, not asked.
19. Existing owner opens `/signup`: dashboard.
20. Existing owner with both lines calls provision again: lines unchanged. 20b: after a handover the new owner is not asked and the old one cannot take the company back.
21. Staff invite pending: sees the invite, not A. 21b: the company check failed, never asked by mistake. 21c: no signal during the setup steps, what was typed stays.
22. Not you?: signed out, back to A.
23. Invite only: E, no choice; server refuses.
24. Server, email door: each of the five and `rush_delivery` refused, no account left.
25. Server, Google door: same, no role or company written.
26. Server: rideshare + taxi, unknown word, empty list, text instead of a list: refused.
27. Server: nothing sent → rideshare (old phone app).
28. Server: Deliveries checkout refused, nothing bought.
29. Driver sign-up through the same address is not asked, and makes no company.
30. Looks right in light and dark, three sizes; phone fits without scrolling; no console errors.
31. Setup steps: Back and Edit keep what was typed; summary says "Runs: Rideshare".
32. A driver in a fleet: told so at `/` and `/signup`, never asked; the server refuses (409 `in_another_fleet`) and they stay in their fleet. Out of that fleet, they can start one.
33. Office staff who were paused: told so at `/` and `/signup`, never asked.
34. A new owner is let into their company the moment it is made.

## Findings
Attacked by a fresh checker on 30 Dec 2026: 12 problems.

1. **Email sign-up fails today** and leaves a dead account (proved on the test copy with the old code): the server takes a new person for a Roam Enterprise one. Fixed: a new person belongs to no product yet, and if the company can't be made the account is taken away again.
2. Google only works because the setup steps first write the kind of business on the login. Kept for older servers; a failed write is now shown, and the new server doesn't need it.
3. Phone app comes back to Sign in. Fixed (problem 8 above).
4. The kept pick belongs to the device, not the person. Fixed: cleared on sign-out and when someone starts from Sign in; `/signup` always opens on the choice.
5. A new owner after a handover would be asked. Fixed.
6. The old owner could take the company back. Fixed: refused (409).
7. The Enterprise header on `/signup` makes an Enterprise company. Outside this job; can't make a Fleet company of a closed kind.
8. An older staff route, outside this job. Handed over separately.
9. Staff with their own login can also become owners. As before, allowed.
10. A failed write of the company itself is only logged. **Must be fixed before a second kind opens.**
11. "Nothing sent" can't be told from a real pick. Accepted for phone apps already installed; the checks make sure ours sends it.
12. The Deliveries payment answer is unchanged. No purchase exists, and none can be started now.

Found while testing: the driver sign-up at the same address (old Fleet driver page, no longer shown anywhere) answers an error, because a driver with no company can't be saved. This change doesn't touch it.

Code review, 30 Dec 2026: fixed a lost connection during the setup steps throwing away what was typed (21c), and an older phone sign-in check that needed the new step.

Second code review, 30 Dec 2026, both fixed:
- A driver already in a fleet, or paused office staff, was asked "What do you run?". Finishing would have moved a driver out of their fleet. They now see `AlreadyInFleet`, and the server refuses a driver of another fleet.
- The server remembered "no company" for a minute, so a new owner could open an empty dashboard. That answer is no longer remembered (`canRememberAccess`), on any copy of the server.

Test-copy gap: live makes a company by itself when an owner login is added (`auto_create_org_on_fleet_owner_signup` on `auth.users`); the test copy has the function but not the trigger. It was added by hand on slot B for these checks. A reset removes it.
