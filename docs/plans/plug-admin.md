# Roam Plug Admin: the plan

## Where we stopped

- **START HERE (27 Dec 2026): Admin A, B and C are LIVE at roamplug.app/admin (DeekiiiiiiiT/Goride#232), with asking a shop to hold a part. The owner signed in and saved the real support contacts the same day.** The second round (§12) is done too, on 27 Dec. C = Messages, Settings, the notice on Partners Home, the scan limit out of Dominion (migration `20261227133147_plug_admin_messages_settings.sql`; server `plug_messages.ts` and `switched_off.ts` in `explorer`). B = Overview, People, Holds, Wanted, Health (migration `20261227130435_plug_admin_people_health.sql`). A = frame, sign-in with the second step, Staff, Log, Businesses, Check shops, Check photos, Find stock, Not linked. Code: `apps/plug/src/admin`. Partners Admin is deleted; `partners.roamplug.app/admin` sends people to `roamplug.app/admin`. Slice 3 (holds) is also built and not live ([plug-store-stock.md](plug-store-stock.md) §16.8 has its go-live order).
- **Checks after A:** admin screens 58 of 58 (phone, small phone, tablet, desktop; `playwright.plugadmin.config.ts`), admin server 108 of 108, Partners server 1,105 of 1,105, holds 66 of 66, results 118 of 118, Roam Plug's phone screens and the Partners app all pass. The phone app holds no Admin files.
- **Checks after B:** all admin screens 88 of 88 (30 of them new), People, Wanted, Health and Holds server 196 of 196 (`scripts/plug-admin-people-checks.mjs`), admin server 108, Partners server 1,105, holds 66, results 118, six database tests, Roam Plug's holds and shops screens 98: all pass. Scenarios 4, 6, 7, 8, 16, 17 and 24 done for B. Can't be tried on the test copy: a real password email (it sends none; the link itself is tested).
- **Checks after C:** Messages and Settings screens 20 of 20 (phone and desktop), their server 238 of 238 (`scripts/plug-admin-messages-checks.mjs`), 50,000 people in 250 groups in 10 seconds with one alert each. Rerun after C: admin 108, people 197, Partners server 1,105, holds 66, results 118, all database tests, Partners app 502, Roam Plug's screens 305. Can't be tried on the test copy: a real email or phone alert (it has no keys for them); the sender is covered by unit tests.
- **Owner to do in Settings once live:** the real support WhatsApp and email. They start empty, and an empty one hides its button in Roam Plug.
- **People have news off unless they turned it on**, so a message to people reaches few at first. Admin shows the count before sending.
- **Go-live order matters:** the database first. The new `explorer` reads the suspended mark before every save, so without the new columns every save in Roam Plug is refused.
- **Built differently from the plan, on purpose:** "Last here" says "Last sign-in", because that's what it is. The suspended check runs before every call in `explorer`, not inside `requireExplorer`, so no call can miss it. Health reads the timer's list through a small job (`plug-job-watch`, every 5 minutes) so the disk isn't read for every look.
- **Run the server checks one at a time.** Side by side they trip over each other ("busy").
- **Known, not ours to fix:** typing the second-step code ends that same person's sign-in in every other Roam app (the sign-in service does this; Dominion does too). Use a separate email for staff work.
- **Don't run hold checks near midnight in Jamaica, or around 13:00 UTC** (midnight for the pretend second country).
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
| 5 | Switches are half enforced: the server refuses fuel fills, new places and adding a car. Papers and the rest only hide in the app | One list of which saves belong to which switch (§8), checked in one way |
| 6 | Support WhatsApp and email are typed in the code (`Me.tsx`), and are placeholders | Kept in the database, per country, edited in Settings. A missing one hides its button |
| 7 | People can turn news alerts on or off, but nothing sends news, except "Roam Plug is in {country}" | Messages |
| 8 | `places.demand_search` keeps searches no shop could answer, for 12 months. Stores already see a cleaned version (`partners.plug_results`); Roam's staff see nothing | Wanted, built from the same cleaned words, never the raw ones |
| 9 | Nine background jobs serve Plug and Partners. A failure shows nowhere | Health |
| 10 | Two logs: `partners.admin_action` and `platform.admin_audit_log` (used by Fleet Admin, has a `product` column) | One Log page reads both. New actions go to `platform.admin_audit_log` with product `plug`. Fleet Admin's list leaves out only `enterprise` today, so `plug` is added to that rule (`fleet_admin_audit_page`) |
| 11 | Only platform roles exist for Plug. A role kept on the login once locked people out of other Roam apps | Plug staff are rows in their own table, never a login role. The shared `platform.user_roles` isn't used: its rows are tied to the login, and its separation rule may refuse some mixes |
| 12 | roamplug.app finds its pages after a `#` and turns `/admin` into Nearby. Google and password emails come back to `/`, and signing out ends every session of the account | A split made before the app starts (§8, Sign-in). Admin is never in the phone app |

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
- The last Owner can't be removed, can't delete their account, and nobody can change their own access. The database checks this under one lock, so two Owners can't remove each other at once.
- **One database function decides access:** `explorer.staff_access(user)`. An active platform role wins; if there is none, the active `explorer.staff` row counts. It never reads the role inside a login. It answers in the words the store calls already check (`platform_owner`, `platform_support`, `platform_analyst`), so a Viewer is refused everywhere. `partners.roam_role` calls it.

## 5. What's in

**First build (P0):** sign-in, Overview, People, Businesses with everything Partners Admin does now, Wanted, Messages, Settings, Health, Staff, Log.
**With store stock slice 3:** Holds.
**Later:** Mechanics, Facilities and Online services as new kinds of business; messages sent at a set time; reviews; payments.
**Not doing:** seeing a person's car, fuel, papers or place; signing in as someone; editing a store's stock; an in-app support inbox (support is WhatsApp and email).

## 6. Rules

1. **People shows only:** name, email, joined, last sign-in, state, how many places and reports they sent and how many were used, and any business they belong to. Never car, fuel, papers, saved places, searches or location.
2. **Looking is logged:** each search of People (who, the words, how many came back) and each person opened. A search needs 3 or more letters.
3. **Suspending a person stops what they save and send with their account:** places, reports, saved items, vehicle, fuel, service, papers, asks. They can still look around, download their data, turn alerts off, take back what they sent and delete their account. Other Roam apps and their business are untouched. A reason is needed, picked from a list, and they see it. The two counts sent without a name (a shop was looked at, nobody had it) carry on: we don't know who sent them.
4. **"Sign out everywhere" signs them out of every Roam app,** and the button's question says so.
5. **Roam staff can't be suspended here.**
6. **A message has** a title (60 letters), words (160), who gets it, and an optional page to open, picked from a list. No web addresses.
7. **Who gets it:** everyone on Roam Plug in a country, or the owners and managers of every approved business. The list is fixed at the moment of sending. People who turned news off don't get it, and the count on screen leaves them out. A person gets it in Alerts, and on the phone if alerts are set up. A business gets it as a notice on its Partners Home and by email.
8. **A message is sent to yourself first.** Changing it after that means testing again. Then it goes to everyone, after a question that shows the count. One a day for each group and country, held by the database.
9. **Sending is kept in a list and goes in small groups,** so a retry never sends twice. **Stop** ends what's left and takes unread ones out of Alerts and Partners. It can't take back a phone alert or an email.
10. **Turning a section off asks first,** needs a reason, and says what stops. Waiting fills on phones stay there and send later.
11. **Wanted counts searches, never people.** It shows only parts Roam knows and words from the catalogue, by the same filter stores have. Anything else typed is never shown. The make and model show only when 5 or more searches asked for that part on that car; never the exact version. A part asked for less than 5 times says "fewer than 5".
12. **A store's staff names, cost prices and customers are never shown.** Same as today.
13. **Every change is logged** with who, what, when and why. The log can't be edited.
14. **Limits:** password emails 3 an hour for a person and 20 an hour for a staff member; invites 20 a day; tests 10 an hour.
15. **Two people on one item:** the second is told what was already decided.

## 7. Data

Added first, taken away later: the first migration only adds. Removing waits for a second one, once every app has stopped using the old way. All new tables: row security on, no direct access, server only.

| Change | Detail |
|---|---|
| **New `explorer.staff`** | `user_id` (key), `access` (owner, support, viewer), `added_by`, `created_at`, `removed_at` |
| **New `explorer.staff_invite`** | `id`, `email`, `access`, `token_hash`, `expires_at` (7 days), `accepted_at`, `cancelled_at`, `created_by`. One open invite per email (unique index, small letters) |
| `explorer.profile` | gains `suspended_at`, `suspended_by`, `suspended_reason` (all three or none), and `country`, saved when a signed-in person chooses one. Today's accounts get Jamaica, the only live country. The privacy page says so |
| **New `explorer.message`** | `title`, `body`, `link`, `audience` (people, businesses), `country`, `status` (draft, sending, sent, stopped), `created_by`, `tested_print` (what was tested), `sent_on`, `total`, `sent`, `gave_up`, `request_key` (unique). One for each audience, country and day (unique) |
| **New `explorer.message_send`** | one row for each person and message (unique), written when it's sent: `state`, `tries`, `next_try_at`, `taken_until`. Emptied after 30 days; the totals stay on the message |
| `explorer.notification` | gains `message_id`, so Stop finds them |
| **New `explorer.contact`** | `country` (key), `whatsapp`, `email`. WhatsApp follows the country's phone format |
| `platform_feature_flags` | `plug.go` added. `plug.tolls` goes in the second migration |
| `explorer.app_setting` | unchanged; edited here instead of in Dominion |
| **New job `plug-messages`** | every minute, does nothing when there's nothing to send. Takes up to 200 at a time with a lock, so two runs never take the same one; waits longer after each failure; gives up after 5. Several groups a run, so 50,000 people take about an hour at most. Made with `private.invoke_plug_messages()`, the way that keeps the test copy's jobs at home, and checked there |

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
| `GET /wanted?days&after` · `GET /wanted/:id` | all | grouped by part, or by known words; how often; make and model by rule 11 |
| `GET/POST /messages` · `PUT /messages/:id` | all / owner | list, write, change a draft |
| `POST /messages/:id/test` · `/send` · `/stop` | owner | rules 8 and 9. 409 `test_first`, `one_a_day` |
| `GET /settings` · `PUT /settings/sections/:name` · `/contacts/:country` · `/scan-limit` | all / owner | – |
| `GET /health` | all | each job's last run, emails and alerts that gave up, paper scans today against the limit |
| `GET /staff` · `POST /staff/invite` · `PATCH/DELETE /staff/:id` · `DELETE /staff/invites/:id` | all / owner | – |
| `POST /staff/accept` | the invited person | needs a sign-in whose confirmed email is the invited one, and the second step. The only call open to someone who isn't staff yet |
| `GET /log?who&kind&days&after` | all | both logs as one list |

- Every change carries a key, so a repeat does it once. Errors have a code and plain words.
- **Suspended:** the check sits in `requireExplorer`, which Dominion's `/admin/*` and the jobs don't use. It refuses every change unless the call is on a short list that stays open (rule 3). A new call is refused until someone adds it, so none is forgotten. `POST /join` isn't refused: it answers that the person is suspended, and why. The alert sender skips them.
- **Sign-in:** the page address is read before Roam Plug starts. `/admin` loads Admin, with its own saved sign-in and normal addresses with no `#`. Google, password and invite links come back to `/admin`. Signing out ends this browser's sign-in only, in Admin **and in Roam Plug, where it ends all of them today.**
- **Switches:** Explore: none (looking is never refused) · Map it: new places, services on a place · Fuel: fills · Garage: vehicle, odometer, service · Papers: papers and their reminders · Parts: asks · Go: fare reports, suggested routes. Never behind a switch: name, consent, alert settings, saved items, place reports, taking back, deleting, download, delete my account.
- **The Log has its own query:** `partners.admin_action`, and `platform.admin_audit_log` where the product is `plug`. Nothing from another app.
- **Checking a shop** still puts it on the map when it's approved, as today. The writing moves into one function in `places`, with the same checks as Dominion's, so a place is only ever written one way.
- Dominion's `/admin/scan-limit` calls are gone (second round, 27 Dec).
- `partners.roamplug.app/admin` sends people to `roamplug.app/admin`. A store signed in there goes to its own Home.

## 9. Screens

**Menu, desktop:** Overview · People · Businesses · Find stock · Not linked · Holds · Wanted · Messages · Health · Log · Staff · Settings. Holds shows once slice 3 is live.
**Phone:** Overview, People, Businesses, Wanted, and **More** for the rest.
Search at the top finds people, businesses and parts. A bell opens "Needs you".

| # | Screen | What's on it |
|---|---|---|
| **A1** | Sign in | Email and password, Google, Forgot password |
| **A2** | Set up the second step | Picture to scan, the code, **Turn on** |
| **A3** | Enter your code | 6 boxes |
| **A4** | No access | "This page is for Roam staff." **Use another account** · **Open Roam Plug** |
| **A5** | Set a new password | From the email. New password, **Save** |
| **A6** | Accept an invite | "You're invited as Support." **Accept**. Expired, cancelled, used, or for another email: each says so |
| **B1** | Overview | **Needs you:** businesses to approve, shops to check, photos to check, parts not linked, anything unhealthy. Then people, new this week, businesses, parts in stock, top 3 wanted |
| **C1** | People | Search; All, Suspended; name, email, joined, state |
| **C2** | One person | Rule 1's facts. **Suspend** or **Reopen**; behind ⋯: Send password email, Sign out everywhere |
| **C3** | Suspend (sheet) | Reasons: Fake places · Rude or harmful · Too many wrong reports · Asked us to. **Suspend** |
| **D1** | Businesses | Waiting, Approved, Suspended, Closed, with counts; search; kind and area. A closed one says when it will be deleted, or that deleting didn't finish |
| **D2** | Business: About | Details, staff count, sections, the deleting date. **Approve**, **Suspend**, **Reopen**. **The tabs come from the sections the business has on:** Stock shows only for Auto parts. About, Shops, Photos and History are for every kind |
| **D3** | Business: Shops | Each shop, its map pin, hours, whether it's on Roam Plug and takes asks |
| **D4** | Business: Stock | In stock, low, out, not linked. **See its stock** |
| **D5** | Business: Photos | Checked and refused photos |
| **D6** | Business: History | What Roam's staff did to it |
| **D7** | Approve, suspend or reopen (sheet) | What will happen, the reason, the button |
| **D8** | Check a shop | Its pin on a map with stores within 60 metres. **Same shop**, **Different shop**, **Refuse** |
| **D9** | Photos to check | Grid; tap to see big. **Good**, **Refuse**, and Select for many |
| **D10** | Refuse a shop or a photo (sheet) | The reasons as buttons, and for a shop also your own words. The store sees it |
| **D11** | Find stock | By name or number, or by car. Part, shop, area, price, fresh |
| **D12** | Filters (sheet, phone) | Area; new, used or rebuilt; genuine or not; in stock only |
| **D13** | Not linked | Parts no car can find. **Link** |
| **D14** | Link to a part | Pick the part, tick the matching items, **Link 4 items** |
| **E1** | Holds *(with slice 3)* | Asked, yes, no, not answered, by shop. Shops with asking off. No customers |
| **E2** | Turn asking on (sheet) *(with slice 3)* | What happened, **Turn on** |
| **F1** | Wanted | 7, 30 or 90 days. Part or words, times asked, make and model when enough asked (rule 11) |
| **F2** | One wanted part | Makes and models, by week, **Find stock** |
| **G1** | Messages | Drafts, sending, sent, stopped, with how many got it and how many couldn't. **Stop** while sending |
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

**Screens: 43 on the phone, 41 on desktop** (no D12 or K1), the shared states counted as one. **Drawings: 36 on the phone, 34 on desktop.** A5, D6, D7, D10, E2, H4 and J3 are built from a drawing that looks the same; the prompts say which. Partners also gets a notice card on Home, from parts it already has. E1 and E2 are drawn now, so the look matches.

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
| 5 | Signing out of Admin leaves Roam Plug signed in, in the same browser and on another phone, and the other way round. Google, password email and invite each come back to the right side | P D |
| 6 | Suspend a person: every save and send is refused, one by one from the list of calls; a waiting fill says why. Looking, download, alerts off, taking back and delete work after a reload. Roam Fleet, Partners and Dominion still work. Reopen | P D A |
| 7 | No people call returns car, fuel, papers, place or saved items: checked field by field | A |
| 8 | Searching People and opening a person each write one log line | A |
| 9 | Everything Partners Admin does today, in the new screens, checked against a list made from the old code first: approve, suspend, reopen, check and refuse a shop, check photos, find stock (rebuilt too), link, deleting dates | P D |
| 10 | Two staff decide the same shop, photo or business | A |
| 11 | A message to people and one to businesses: test, change it (must test again), send. One has news off, one has two phones, one has no phone alerts, one deletes their account halfway, one joins halfway | P D A |
| 12 | The sender stops halfway, and two run at once: nobody gets it twice. Stop in the middle of a group: nothing more goes, unread ones leave Alerts. 50,000 made-up people finish in time | A |
| 13 | A second message the same day is refused, also when two are sent at the same moment. Every limit in rule 14 | D A |
| 14 | Each section off and on: the page says "Paused for now", its saves are refused, a waiting fill survives. Help stays | P D A |
| 15 | Support contacts change in the app without a new version; a missing one hides its button | P |
| 16 | Wanted: a known part appears; a name, address, plate or email never does; 4 searches show no car, 5 do | D A |
| 17 | A failed job, a failed email and a full scan limit show on Health and Overview | D A |
| 18 | Invite: accept, expired, cancelled, wrong email, unconfirmed email, used twice, no second step | P D A |
| 19 | The last Owner can't be removed or delete their account; two Owners remove each other at once; nobody changes their own access; someone removed or made Viewer is stopped at once, with their old sign-in still open | A |
| 20 | The log shows old and new actions in order, and nothing from another app. Fleet Admin's log shows none of these | D A |
| 21 | The old Partners Admin address opens the new one | D |
| 22 | The phone app and roamplug.app download nothing of Admin | A |
| 23 | During the switch-over: today's Dominion, Roam Plug and Partners all work with the new server | D A |
| 24 | Every page: loading, empty, couldn't load, no match, offline, Back, Refresh, light and dark, four sizes | P D |

## 11. The look

**Waiting for the owner's choice.** It must look like none of the others: Fleet Admin is teal to sky, Dominion is violet glass, Dominion Fuel is petrol and orange, Partners is navy and cyan, Roam Plug is white and signal blue. All three are designed in light and dark, with an icon for every menu item and status.

| Idea | What it is | Overview | Lists | Forms |
|---|---|---|---|---|
| **1. Control Tower** (chosen 26 Dec 2026) | The control room behind Roam Plug's transit signs. Deep indigo wall, signal yellow, each section a coloured line | A live line map: each section a station, lit green, amber or red | Departure boards | Tickets |
| **2. Night Roads** | A city from above after dark. Black asphalt, amber street light, lime for go | The city, with what needs you glowing | Lanes | Dashboard panels |
| **3. Road Atlas** | A beautiful printed road map. Warm paper, forest green, coral pins | A map page with pins | Index pages | Folded map panels |

**Why 1:** it belongs to Roam Plug's own look but is clearly the staff side, and its lights show what needs doing at a glance.

## 12. Build order

| Step | What | Who |
|---|---|---|
| 1 | Theme chosen; theme file made and checked; prompts written: `docs/stitch/plug-admin-web-prompt.txt` and `-phone-prompt.txt` | owner chooses, Claude writes |
| 2 | Drawings | owner |
| 3 | While drawing: store stock slice 3's data and server, fitted to the revamp. **Built and tested on the test copy 26 Dec, not live** ([plug-store-stock.md](plug-store-stock.md) §16.11) | Claude |
| 4 | Admin drawings checked 26 Dec, all 70 there (§15). Slice 3's 8 drawings: `docs/stitch/plug-holds-roam-plug-prompt.txt` (3) and `plug-holds-partners-prompt.txt` (5). Then its screens, live on the owner's word | owner draws, Claude builds |
| 5 | Admin A: frame, sign-in, Staff, Log, Businesses. Partners Admin deleted. **LIVE 27 Dec** | Claude |
| 6 | Admin B: Overview, People, Wanted, Health, Holds. **LIVE 27 Dec** | Claude |
| 7 | Admin C: Messages, Settings. The scan limit leaves Dominion. **LIVE 27 Dec** | Claude |
| 8 | Review, all scenarios, live on the owner's word | Claude |

**Go-live, first round (only adds):** the privacy page, the migration, `explorer`, `partners` and `platform-catalog`, Roam Plug's web, then Partners (the redirect) and Dominion (no scan limit).
**Second round, done 27 Dec at the owner's word (no real users yet):** the old scan-limit and switch calls and `plug.tolls` are removed. `plug.explore` does nothing either, but older phone apps ask for it, so it stays until the next phone release. The one account that got past the switches (`explorer.flag_allowlist`) was removed the same day. That table is empty and nothing writes to it.

## 13. Biggest risks

1. **Suspending in the wrong place** could lock a driver out of Roam Fleet. That's why it's a Roam Plug mark, never a block on the login.
2. **A message to everyone can't be fully taken back.** Hence test first, one a day, owner only.
3. **`explorer` also serves Dominion.** The suspended check must not touch its `/admin/*` calls.
4. **Every deploy sends all server functions.** Go live when no other session has server work waiting.

## 14. The second opinion, answered (DSH, 26 Dec 2026)

21 findings, checked against the code. 15 taken as written, 6 in part, none refused.

| # | Finding | Answer |
|---|---|---|
| M1 | Sign-ins can't stay apart | Taken: §8 Sign-in. It also fixes Roam Plug, where signing out ends every phone's session |
| M2 | The suspended check would lock out reading and deleting | In part. It stays in `requireExplorer` but only refuses changes, with a short open list. Adding it call by call, as suggested, would miss the next new call |
| M3 | Two sends carry no name | Taken: rule 3 says so |
| M4 | A Viewer could slip past the store checks | Taken: one function decides, §4 |
| M5 | No way to accept an invite | Taken: A6, `/staff/accept` |
| M6 | The last Owner could delete their account | Taken: §4 |
| M7 | Wanted shows raw words and tiny counts | In part. Known words only, and no car under 5. A known part with a small count stays, as "fewer than 5": "brake pads" says nothing about a person |
| M8 | The Log could show other apps | Taken: §8 |
| M9 | Who gets a message can't be worked out | Taken: country on the account, a fixed list, a Partners notice and email |
| M10 | Test and Stop aren't tied to the message | Taken: rules 8 and 9 |
| S1 | Three of today's controls missing | In part. Deleting dates and Rebuilt added. The refuse sheet was there (D10), now with own words |
| S2 | Switches half enforced | Taken: the list in §8 |
| S3 | Searching People isn't logged | Taken: rule 2 |
| S4 | The sending list needs locks and retries | Taken: §7 |
| S5 | No limits on new calls | Taken: rule 14 |
| S6 | Old calls removed too soon | Taken: two rounds, §12 |
| S7 | Checking a shop writes to Dominion's places | In part. Roam's staff still approve once, here. The writing moves into one function in `places` |
| S8 | Later kinds of business | In part. A business already has sections, and one can have several, so no new "kind". The tabs follow the sections |
| T1 | Screen count | In part. Two screens added. A2 and A3 stay apart: they look different |
| T2 | The test copy's job list | Taken: §7 |
| T3 | One migration can't also remove | Taken: §7 |

Its last note, that Holds wasn't in the menu, is fixed too.

## 15. The drawings, checked 26 Dec 2026

Phone 36 of 36: `C:/Users/deeki/Downloads/stitch_roam_plug_admin_app/stitch_roam_plug_admin_app`. Web 34 of 34: `C:/Users/deeki/Downloads/stitch_roam_plug_admin_dashboard/stitch_roam_plug_admin_dashboard`. No people. Nothing needs drawing again.

Put right while building, never copied:

| Where | In the drawing | Built as |
|---|---|---|
| Web: Business About, Holds, Health, Invite staff | The side menu covers the left of the page | The page starts beside the menu. The full content is in the drawing's `code.html` |
| Web, every page | The menu, logo, search words and user's title change from page to page ("Dispatcher", "Operator") | One frame, from Overview: "Search people, businesses and parts", the name only, no job title. Health, Log, Staff and Settings on the same line as the rest |
| Web: Suspend | A different font | Barlow and Public Sans |
| Web: Businesses | The date breaks over three lines | One line |
| Web: Check a shop | A picture of a street map, and a label under a pin | The app's own live map; labels never overlap |
| Phone, several pages | Title sometimes centred, sometimes left; page colour changes | Title at the left everywhere, one canvas colour |
| Phone: Check a shop | Refuse is solid red beside Approve | Refuse outlined; solid only in its own sheet |
| Phone: Photos to check | An empty gap above the photo | The photo starts under the top bar |
| Pages behind pop-ups | Made-up names, places and words | The real page |
| Both | Some pictures are one-colour icons | The pictures in the brand block, the same one everywhere |
| Both: codes | "6-digit security code", "2FA Setup" | "Type the 6 numbers"; no "2FA" |
