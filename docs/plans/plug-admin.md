# Roam Plug Admin: the plan

## Where we stopped

- **START HERE (26 Dec 2026): first draft. Nothing built.** The owner said yes to one admin for Roam Plug and Partners. Waiting on: the theme (§11). Then the drawing prompts are written, and the store stock slice 3 server work starts while the owner draws (§12).
- The apps are still being built. There are no real stores or customers, and nothing here waits for one.
- Size: **Full** (sign-in, permissions, personal data).

## 1. Goal

**Roam's staff run Roam Plug from one place: its people, its businesses, its messages and its settings.**

- **Who it's for:** the owner today; support staff later.
- **What it removes:** no way to help or stop a user, news nobody can send, section switches with no screen, and "nobody had it" searches nobody can read.
- **How we know it worked:**
  - Anything waiting for staff is on Overview, one tap from being handled.
  - A misusing account is stopped in under a minute, with a reason on record.
  - No staff page or call ever returns a person's car, fuel, papers, location or saved places.

## 2. Who owns what

**Dominion keeps the shared facts. Plug Admin runs the app.** If a fact is used by more than one Roam app, it's Dominion's.

| Thing | Dominion | Plug Admin |
|---|---|---|
| Places, stands, routes, fares, countries, maps | all of it | – |
| Checking what people send about those facts (new places, wrong fares, "Something's wrong") | stays: it corrects the facts | shows a person's count of used and not used only |
| Cars, parts, service schedules, fuel prices | all of it | – |
| Switching a country on or off | stays | – |
| Roam Plug accounts | – | People |
| Businesses, shops, shop photos, stock, linking stock to parts | – | Businesses |
| Searches no shop could answer | – | Wanted |
| News to users and businesses | – | Messages |
| Section switches, support contacts, paper-scan limit | the scan limit **moves out** | Settings |
| Who can open Plug Admin | platform staff only | Staff |

## 3. Today (checked 26 Dec 2026: code, and live read-only)

| # | Found | The fix |
|---|---|---|
| 1 | Partners Admin (`apps/partners/src/admin`, 5 files) has Businesses, Find stock, Not linked and Log, in the Partners look | Rebuilt in the new look inside Plug Admin; the old one is deleted |
| 2 | Its server calls (`partners` `/admin/*`) check the role and the second sign-in step on every call | Kept as they are. The new calls use the same rule |
| 3 | `explorer.profile` holds accounts. No screen lists them. Nothing can suspend one | People, and a suspended mark the server checks (§7) |
| 4 | Seven switches exist (`platform_feature_flags`), and only an unused server call changes them. Six work; `plug.tolls` does nothing. Go, Help and Shops have none | Settings → Sections. Drop `plug.tolls`; add Go. **Help never gets a switch** |
| 5 | The switches only hide pages in the app. The server still answers | The matching saves are refused too, with "Paused for now". What a person saved can still be read |
| 6 | Support WhatsApp and email are typed in the code (`Me.tsx`), and are placeholders | Kept in the database, per country, edited in Settings. A missing one hides its button |
| 7 | People can turn news alerts on or off, but nothing sends news, except "Roam Plug is in {country}" | Messages |
| 8 | `places.demand_search` keeps searches no shop could answer, for 12 months. Nothing reads it | Wanted |
| 9 | Nine background jobs serve Plug and Partners. A failure shows nowhere | Health |
| 10 | Two logs: `partners.admin_action` and `platform.admin_audit_log` (used by Fleet Admin, has a `product` column) | One Log page reads both. New actions go to `platform.admin_audit_log` with product `plug`. Fleet Admin's list leaves out only `enterprise` today, so `plug` is added to that rule (`fleet_admin_audit_page`) |
| 11 | Only platform roles exist for Plug. A role kept on the login once locked people out of other Roam apps | Plug staff are rows in their own table, never a login role. The shared `platform.user_roles` isn't used: its rows are tied to the login, and its separation rule may refuse some mixes |
| 12 | On the web, roamplug.app is a phone-layout app that finds its pages after a `#` | Admin is a separate part at `/admin`, loaded only there, with its own sign-in kept apart. It's never in the phone app |

## 4. Who can do what

| Action | Owner | Support | Viewer |
|---|---|---|---|
| Look at every page | yes | yes | yes |
| Approve or refuse shops and photos, link parts | yes | yes | no |
| Suspend and reopen a business or a person | yes | yes | no |
| Send a password email, sign someone out | yes | yes | no |
| Turn asking back on for a shop | yes | yes | no |
| Send a message | yes | no | no |
| Change settings | yes | no | no |
| Add, change or remove staff | yes | no | no |

- `platform_owner` and `superadmin` are Owners here. `platform_support` is Support, `platform_analyst` is Viewer. They're shown in Staff but changed only in Dominion.
- Everyone needs the second sign-in step. The server checks both on every call.
- The last Owner can't be removed, and nobody can change their own access.

## 5. What's in

**First build (P0):** sign-in, Overview, People, Businesses with everything Partners Admin does now, Wanted, Messages, Settings, Health, Staff, Log.
**With store stock slice 3:** Holds.
**Later:** Mechanics, Facilities and Online services as new kinds of business; messages sent at a set time; showing Wanted parts to stores; reviews; payments.
**Not doing:** seeing a person's car, fuel, papers or place; signing in as someone; editing a store's stock; an in-app support inbox (support is WhatsApp and email).

## 6. Rules

1. **People shows only:** name, email, joined, last sign-in, state, how many places and reports they sent and how many were used, and any business they belong to. Never car, fuel, papers, saved places, searches or location.
2. **Opening a person is logged:** who looked, whom, when. Searching needs 3 or more letters.
3. **Suspending a person stops saving, sending, asking and alerts in Roam Plug.** They can still look around, download their data and delete their account. Other Roam apps and their business are untouched. A reason is needed, picked from a list, and they see it.
4. **"Sign out everywhere" signs them out of every Roam app,** and the button's question says so.
5. **Roam staff can't be suspended here.**
6. **A message has** a title (60 letters), words (160), who gets it, and an optional page to open, picked from a list. No web addresses.
7. **Who gets it:** everyone on Roam Plug in a country, or every open business. People who turned news off don't get it, and the count on screen leaves them out.
8. **A message is sent to yourself first.** Only then can it go to everyone, after a question that shows the count. One a day for each group.
9. **Sending is kept in a list and goes in small groups,** so a retry never sends twice. **Stop** ends what's left and takes it out of people's Alerts. It can't take back one already shown on a phone.
10. **Turning a section off asks first,** needs a reason, and says what stops. Waiting fills on phones stay there and send later.
11. **Wanted counts searches, never people,** and never says who. Typed words with an email or a long number in them are left out.
12. **A store's staff names, cost prices and customers are never shown.** Same as today.
13. **Every change is logged** with who, what, when and why. The log can't be edited.
14. **Two people on one item:** the second is told what was already decided.

## 7. Data

One migration, added to in safe order. All new tables: row security on, no direct access, server only.

| Change | Detail |
|---|---|
| **New `explorer.staff`** | `user_id` (key), `access` (owner, support, viewer), `added_by`, `created_at`, `removed_at` |
| **New `explorer.staff_invite`** | `email`, `access`, `token_hash`, `expires_at` (7 days), `accepted_at`, `cancelled_at`, `created_by`. One open invite per email |
| `explorer.profile` | gains `suspended_at`, `suspended_by`, `suspended_reason`. All three or none |
| **New `explorer.message`** | `title`, `body`, `link`, `audience` (people, businesses), `country`, `status` (draft, sending, sent, stopped), `created_by`, `tested_at`, `sent_at`, `request_key` (unique) |
| **New `explorer.message_send`** | one row for each person and message (unique), `state`, `tries`. Emptied 30 days after sending; the totals stay on the message |
| **New `explorer.contact`** | `country` (key), `whatsapp`, `email`. WhatsApp follows the country's phone format |
| `platform_feature_flags` | `plug.go` added; `plug.tolls` removed after the app stops reading it |
| `explorer.app_setting` | unchanged; edited here instead of in Dominion |
| **New job `plug-messages`** | every minute, does nothing when there's nothing to send. Added to `scripts/lib/testcopyJobs.mjs`, so the test copy never calls live |

- Every list is paged by its last row, never by skipping rows. Counts come from the database.
- Deleting an account also deletes its staff row, its sends and its invites. An Owner who is the last one can't delete theirs until there's another.

## 8. Server

New calls live in the `explorer` function, under `/plug-admin/*`. The business calls stay in `partners` under `/admin/*`; `partners.roam_role` also accepts Plug staff, mapped as in §4.

| Call | Who | Does |
|---|---|---|
| `GET /me` | any staff | name, access, whether the second step is done |
| `GET /overview` | all | what's waiting, and the numbers |
| `GET /people?q&state&after` · `GET /people/:id` | all | list; one person (logged) |
| `POST /people/:id/suspend` · `/reopen` | support | `{ reason }` |
| `POST /people/:id/password-email` · `/sign-out` | support | the email link goes back to Roam Plug |
| `GET /wanted?days&after` · `GET /wanted/:id` | all | grouped by part, or by words; cars asked for; how often |
| `GET/POST /messages` · `PUT /messages/:id` | all / owner | list, write, change a draft |
| `POST /messages/:id/test` · `/send` · `/stop` | owner | rules 8 and 9. 409 `test_first`, `one_a_day` |
| `GET /settings` · `PUT /settings/sections/:name` · `/contacts/:country` · `/scan-limit` | all / owner | – |
| `GET /health` | all | each job's last run, emails and alerts that gave up, paper scans today against the limit |
| `GET /staff` · `POST /staff/invite` · `PATCH/DELETE /staff/:id` · `DELETE /staff/invites/:id` | all / owner | – |
| `GET /log?who&kind&days&after` | all | both logs as one list |

- Every change carries a key, so a repeat does it once. Errors have a code and plain words.
- The suspended check sits in the one place every signed-in `explorer` call passes, and refuses changes only: reading, download, delete my account and turning alerts off still work. It also covers logins let in by role. `POST /join`, the hold asks and the alert sender check it too.
- Dominion's `/admin/scan-limit` calls and its button go once this is live.
- `partners.roamplug.app/admin` sends people to `roamplug.app/admin`. A store signed in there goes to its own Home.

## 9. Screens

**Menu, desktop:** Overview · People · Businesses · Find stock · Not linked · Wanted · Messages · Health · Log · Staff · Settings.
**Phone:** Overview, People, Businesses, Wanted, and **More** for the rest.
Search at the top finds people, businesses and parts. A bell opens "Needs you".

| # | Screen | What's on it |
|---|---|---|
| **A1** | Sign in | Email and password, Google, Forgot password |
| **A2** | Set up the second step | Picture to scan, the code, **Turn on** |
| **A3** | Enter your code | 6 boxes |
| **A4** | No access | "This page is for Roam staff." **Use another account** · **Open Roam Plug** |
| **B1** | Overview | **Needs you:** businesses to approve, shops to check, photos to check, parts not linked, anything unhealthy. Then people, new this week, businesses, parts in stock, top 3 wanted |
| **C1** | People | Search; All, Suspended; name, email, joined, state |
| **C2** | One person | Rule 1's facts. **Suspend** or **Reopen**; behind ⋯: Send password email, Sign out everywhere |
| **C3** | Suspend (sheet) | Reasons: Fake places · Rude or harmful · Too many wrong reports · Asked us to. **Suspend** |
| **D1** | Businesses | Waiting, Approved, Suspended, Closed, with counts; search; kind and area |
| **D2** | Business: About | Details, staff count, sections. **Approve**, **Suspend**, **Reopen** |
| **D3** | Business: Shops | Each shop, its map pin, hours, whether it's on Roam Plug and takes asks |
| **D4** | Business: Stock | In stock, low, out, not linked. **See its stock** |
| **D5** | Business: Photos | Checked and refused photos |
| **D6** | Business: History | What Roam's staff did to it |
| **D7** | Approve, suspend or reopen (sheet) | What will happen, the reason, the button |
| **D8** | Check a shop | Its pin on a map with stores within 60 metres. **Same shop**, **Different shop**, **Refuse** |
| **D9** | Photos to check | Grid; tap to see big. **Good**, **Refuse**, and Select for many |
| **D10** | Refuse (sheet) | The reasons as buttons |
| **D11** | Find stock | By name or number, or by car. Part, shop, area, price, fresh |
| **D12** | Filters (sheet, phone) | Area, new or used, genuine or not, in stock only |
| **D13** | Not linked | Parts no car can find. **Link** |
| **D14** | Link to a part | Pick the part, tick the matching items, **Link 4 items** |
| **E1** | Holds *(with slice 3)* | Asked, yes, no, not answered, by shop. Shops with asking off. No customers |
| **E2** | Turn asking on (sheet) *(with slice 3)* | What happened, **Turn on** |
| **F1** | Wanted | 7, 30 or 90 days. Part or words, times asked, cars |
| **F2** | One wanted part | Which cars, by week, **Find stock** |
| **G1** | Messages | Drafts, sending, sent, stopped, with how many got it |
| **G2** | Write a message | Who, title, words, page to open, and how it will look on a phone |
| **G3** | Send (sheet) | "Send to 214 people?" after the test. **Send to me first**, then **Send** |
| **H1** | Settings: Sections | A switch for each, with what it covers |
| **H2** | Settings: Support | WhatsApp and email by country, **Try it** |
| **H3** | Settings: Limits | Paper scans a day, today's use |
| **H4** | Turn off a section (sheet) | What stops, the reason, **Turn off** |
| **I1** | Health | Jobs, emails, alerts, paper scans: fine or not, and since when |
| **J1** | Staff | Name, access, second step, last sign-in; open invites |
| **J2** | Invite (sheet) | Email, access |
| **J3** | Change or remove (sheet) | Access choices, **Remove** |
| **J4** | Log | Filters by person, kind and dates; **Download** |
| **J5** | My account | Name, light or dark, Sign out |
| **K1** | More (phone) | The rest of the menu |
| **S** | Shared states | Loading, nothing here, couldn't load, no match, offline, no longer staff |

**Drawings: 41 on the phone, 39 on desktop** (no D12 or K1). E1 and E2 are drawn now, so the look matches.

### Removed, merged and why

| What | Why |
|---|---|
| Partners Admin's own look, menu and My account | One admin |
| The scan limit in Dominion's Countries page | It's a Roam Plug setting |
| `plug.tolls` | Switches nothing |
| `POST /admin/flags` in `explorer`, and its list of people who get a section early | Replaced; features go live for everyone |
| "Shops to check" and "Photos to check" as separate notices | Rows in "Needs you" |

## 10. Scenarios (done tests)

P = phone, D = desktop, A = server checks. All on the test copy.

| # | Scenario | Where |
|---|---|---|
| 1 | Sign in, set up the second step, come back later with only the code | P D |
| 2 | A customer, a store and a removed staff member open `/admin`: no access, and every call refused | P D A |
| 3 | Without the second step, every call is refused | A |
| 4 | Viewer opens every page; every change is refused by the server. Support can't message, set or add staff | D A |
| 5 | Signing out of Admin leaves the same browser's Roam Plug signed in, and the other way round | D |
| 6 | Suspend a person: saving, sending and alerts stop; looking, download and delete work; Roam Fleet still works; reopen | P D A |
| 7 | No people call returns car, fuel, papers, place or saved items: checked field by field | A |
| 8 | Opening a person writes one log line | A |
| 9 | Everything Partners Admin does today, in the new screens: approve, suspend, reopen, check a shop, check photos, find stock, link | P D |
| 10 | Two staff decide the same shop, photo or business | A |
| 11 | A message: test, send, one person has news off, one has two phones, one deletes their account halfway | P D A |
| 12 | The sender stops halfway and starts again: nobody gets it twice. Stop works | A |
| 13 | A second message the same day is refused | D A |
| 14 | Each section off and on: the page says "Paused for now", its saves are refused, a waiting fill survives. Help stays | P D A |
| 15 | Support contacts change in the app without a new version; a missing one hides its button | P |
| 16 | Wanted: a search with no shop appears; one with an email in it doesn't | D A |
| 17 | A failed job, a failed email and a full scan limit show on Health and Overview | D A |
| 18 | Invite: accept, expired, cancelled, wrong account, used twice | P D A |
| 19 | The last Owner can't be removed; nobody changes their own access | A |
| 20 | The log shows old and new actions in one list, in order. Fleet Admin's log shows none of them | D A |
| 21 | The old Partners Admin address opens the new one | D |
| 22 | The phone app and roamplug.app download nothing of Admin | A |
| 23 | Every page: loading, empty, couldn't load, no match, offline, Back, Refresh, light and dark, four sizes | P D |

## 11. The look

**Waiting for the owner's choice.** It must look like none of the others: Fleet Admin is teal to sky, Dominion is violet glass, Dominion Fuel is petrol and orange, Partners is navy and cyan, Roam Plug is white and signal blue. All three are designed in light and dark, with an icon for every menu item and status.

| Idea | What it is | Overview | Lists | Forms |
|---|---|---|---|---|
| **1. Control Tower** (recommended) | The control room behind Roam Plug's transit signs. Deep indigo wall, signal yellow, each section a coloured line | A live line map: each section a station, lit green, amber or red | Departure boards | Tickets |
| **2. Night Roads** | A city from above after dark. Black asphalt, amber street light, lime for go | The city, with what needs you glowing | Lanes | Dashboard panels |
| **3. Road Atlas** | A beautiful printed road map. Warm paper, forest green, coral pins | A map page with pins | Index pages | Folded map panels |

**Why 1:** it belongs to Roam Plug's own look but is clearly the staff side, and its lights show what needs doing at a glance.

## 12. Build order

| Step | What | Who |
|---|---|---|
| 1 | Theme chosen; theme file made and checked; prompts written: `docs/stitch/plug-admin-web-prompt.txt` and `-phone-prompt.txt` | owner chooses, Claude writes |
| 2 | Drawings | owner |
| 3 | While drawing: store stock slice 3's data and server, fitted to the revamp ([plug-store-stock.md](plug-store-stock.md) §16.9) | Claude |
| 4 | Drawings checked; slice 3's screens, then live on the owner's word | Claude |
| 5 | Admin A: frame, sign-in, Staff, Log, Businesses. Partners Admin deleted | Claude |
| 6 | Admin B: Overview, People, Wanted, Health, Holds | Claude |
| 7 | Admin C: Messages, Settings. The scan limit leaves Dominion | Claude |
| 8 | Review, all scenarios, live on the owner's word | Claude |

**Go-live order:** the migration, then `explorer` and `partners`, then Roam Plug's web, then Partners (the redirect), then Dominion. The privacy page first says that Roam's staff can see a name, email and account state.

## 13. Biggest risks

1. **Suspending in the wrong place** could lock a driver out of Roam Fleet. That's why it's a Roam Plug mark, never a block on the login.
2. **A message to everyone can't be fully taken back.** Hence test first, one a day, owner only.
3. **`explorer` also serves Dominion.** The suspended check must not touch its `/admin/*` calls.
4. **Every deploy sends all server functions.** Go live when no other session has server work waiting.
