# Store stock in Roam Plug: plan

## Where we stopped

- **Slice 3, ask a shop to hold a part, is LIVE since 27 Dec 2026 (DeekiiiiiiiT/Goride#232), together with Roam Plug Admin ([plug-admin.md](plug-admin.md)).** Results: §16.12. No shop is approved on live yet, so nobody sees **Ask to hold**.

- **Slice 1, "Find it in a shop", is LIVE since 24 Dec 2026 (DeekiiiiiiiT/Goride#209), together with Partners slice 11 (swaps and the 12-month clean-up).** Results in §13. No shop shows yet: live has no approved store with stock. When the first real store is ready: try Call, WhatsApp and "near me" on a real phone before its shop is checked.
- **Slice 2, photos and results, is LIVE since 25 Dec 2026 (DeekiiiiiiiT/Goride#213).** Results and go-live notes in §15.11. No store is approved on live yet, so there are no photos to check.
- **Roam Plug fixes: LIVE 24 Dec 2026, Jamaica time (DeekiiiiiiiT/Goride#210 and #212).** What changed and what is left is in §14.

## 1. Goal

**A car owner opens a part in Roam Plug and sees which shops near them have it now, the price, and how to call or get there.**

- **Who it's for:** car owners using Roam Plug, signed in or not. And approved parts stores, who get customers.
- **What it removes:** calling shop after shop to ask "you have this?"
- **How we know it worked:**
  - From the part's page to calling a shop that has it: 2 taps.
  - When a shop sells its last one, Roam Plug stops showing it within a minute.
  - No screen ever shows a count, a cost, a customer, a staff name or another store's private facts.

## 2. Today (checked 24 Dec 2026: live data read-only, and the code)

| # | Fact | What it means here |
|---|---|---|
| 1 | **Live has no stock at all.** One business (Test Store, closed), one shop, 0 items | Nothing shows to customers until a real store is approved and loads its stock |
| 2 | 49 confirmed parts of 174. 63 car versions have listed parts. No cars in anyone's Roam Plug garage | "Fits your car" covers little today. Search by name or number must work without it |
| 3 | The map has 62 gas stations and 12 toll plazas. **No parts stores.** The `parts_store` type and its "Parts stores" button exist already | Approved shops will be the first ones on it |
| 4 | Roam Plug's part page already has a box: "No sellers listed yet. A store shows here only after it is approved and lists this part." | This plan fills that box |
| 5 | `partners.location.place_id` exists and nothing uses it | The link between a shop and its map place |
| 6 | The map reads `places.public_place`, which a trigger fills from `places.place` when a place is `verified` | We write the place; the map copy follows |
| 7 | `places.place.origin_app` allows only `roam_fleet`, `roam_plug`, `manual` | Needs one more value |
| 8 | **Roam Plug asks for a car's parts without the car's year,** though the database can use it | A part for other years of that model can show as fitting. Fixed in slice 1 |
| 9 | The part page finds its part only in the open car's list | Opened from a search or a shared link, it says "This part isn't listed yet". It needs its own call |
| 10 | Public answers are kept for 60 seconds, and an old one may show for 5 minutes more | Too old for stock. Stock gets its own shorter time |
| 11 | `places.demand_search` and `POST /demand` exist; the app never calls them | Ready for "searched, nobody had it" |
| 12 | The privacy page tells stores we use their data "only to run the app for your store", seen by them and Roam | Must change **before** the first shop shows |
| 13 | Roam Plug has one layout, made for phones. On a computer it's the same layout | No desktop drawings for Roam Plug here |
| 14 | The 12-month cleanup doesn't know about map places | It must also remove the shop's place |

## 3. Scope

**Core loop:** the shop's stock is right → the car owner finds the part → sees who has it → calls, messages or drives there → the shop sells it → it stops showing.

| Slice | What | Drawings |
|---|---|---|
| **1. Find it in a shop (P0)** | Approved shops on the map with their own page. Shops that have a part, on the part's page. In-stock marks on the parts list. Search all shops by part name or number. The store's switch. Roam's check of the pin. The year fix | 6 |
| **2. Photos and results (P1)** | Shops' own photos, each checked by Roam first. For the store: how many people looked, called, messaged or asked for directions this week, and what people searched for that nobody had | 10, planned in §15 |
| **3. Ask the shop to hold it (P1)** | A signed-in customer asks; the shop says yes or no; a yes becomes a normal hold | 8, planned in §16 |
| **Later (own plans)** | Paying in Roam Plug, commission and payouts. Delivery. Reviews. Roam Fleet buying from stores | |

**Out of scope for slice 1:** taking money; holding online; any message sent by Roam; shop photos; ratings; comparing stores beyond price and distance; showing exact counts; shops choosing item by item what shows; new catalogue parts.

## 4. Who can do what

| Action | Signed out | Car owner | Counter staff | Manager | Store owner | Roam staff | Roam analyst |
|---|---|---|---|---|---|---|---|
| See shops, prices and what's in stock | yes | yes | yes | yes | yes | yes | yes |
| Turn a shop on or off in Roam Plug, set its WhatsApp number | no | no | no | no | yes | no | no |
| See whether a shop is showing | no | no | yes | yes | yes | yes | yes |
| Check a shop's name and pin | no | no | no | no | no | yes | no |

The server decides all of this. Roam's own part needs the second sign-in step, as today.

## 5. Rules

**What shows**
- **R1.** A part shows only when all of these are true: the business is approved, the shop is open for business in the app, its switch is on, Roam has checked its name and pin, the part isn't archived, and at least one is free. Free = for sale minus held. Faulty ones never count.
- **R2. Never the count.** Customers see **In stock**. The count is the store's secret, and competitors read Roam Plug too.
- **R3. What a customer can see of a part:** name, brand, part number, new / used / rebuilt, genuine or aftermarket, price, the shop, and Roam's own picture marked "Example". Never cost, shelf spot, barcode, the store's own code, supplier, holds, sales, low-stock level or staff.
- **R4. No price set:** "Ask for the price". Never J$0.
- **R5. "Fits your car" is only said for a part linked to a confirmed catalogue part that's listed for that car and year.** Anything else says "Ask the shop if it fits".
- **R6. Checked swaps** (Partners slice 11) show under their own heading, **These fit in its place**. A swap nobody at Roam checked never shows.
- **R7. Order:** nearest first when the phone knows where it is; otherwise cheapest first, with no price last. A part's shops come in one answer (200 at most), so the phone can sort them all. Search and a shop's own parts go by name, a page at a time. Nobody can pay to be higher.

**How fresh**
- **R8.** A stock answer is kept for 30 seconds at most, never longer when old.
- **R9.** Each shop shows when its stock last changed: "Updated today". After **14 days** with no sale, delivery or count: "Call first". After **60 days** its parts stop showing; the shop stays on the map.
- **R10.** Every shop row says "Call before you drive" once, on the page, not on each row.

**The store's choice**
- **R11. Each shop has a switch, on from the start.** Joining says so in plain words before the store finishes, and Shops shows it afterwards. Off means its parts and its page are gone from Roam Plug within a minute.
- **R12. The shop's own phone shows to everyone.** WhatsApp shows only when the owner types a number for it.
- **R13. Roam checks the name and pin** when it approves the business. A later change to either waits for Roam; the old ones show until then. Address, phone, hours and WhatsApp change straight away.
- **R14. One shop, one place.** If the map already has a parts store within 60 metres, Roam's staff choose: same shop, or a different one.
- **R15. Partners is the source for these places.** Dominion shows them, but their name, pin, phone, address and hours are changed only in Partners. Dominion still can't see stock.

**Stopping**
- **R16.** Suspended or closed: gone within a minute. Reopened: back, if the switch is on.
- **R17.** The 12-month cleanup removes the shop's map place too.

**Private and safe**
- **R18. The customer's location never leaves the phone.** The server sends the shops with their pins; the phone works out the distance.
- **R19. Nothing about who looked is kept.** "Searched, nobody had it" keeps the words, the car version and the time. Words that look like a phone number or an email aren't kept.
- **R20. Limits.** Stock calls: 30 a minute for each connection, 50 rows a page, 200 rows for each search or part. Enough for a person, slow for someone copying every store's prices.
- **R21.** Store text is shown as plain text, never as page code.

## 6. Data

One new migration, `plug_store_stock` (dated when it's made).

| Change | Detail |
|---|---|
| `partners.location` | Adds `on_plug` (yes from the start), `whatsapp` (Jamaican number, 10 digits, may be empty), `plug_checked_at`, `plug_checked_by`, `stock_changed_at` (set by every sale, delivery, return, transfer and count). `place_id` becomes one shop per place |
| `places.place` | `origin_app` also allows `plug_partners`. One place for each checked shop: `parts_store`, `verified`; suspended, closed or switched off = `closed` |
| **New function `partners.sync_place(shop)`** | The only writer of those places. Called when Roam checks, and when a shop, its switch or the business's state changes. Same transaction, so the two never disagree |
| **New view-like function `partners.on_plug_items`** | R1 written once. Every public answer reads through it |
| Public functions | `plug_part_shops`, `plug_car_stock`, `plug_find`, `plug_shop`, `plug_shop_parts`. Each returns named fields only (R3). Only the server's own role may call them |
| Indexes | Free parts by catalogue part; name and number search across shops |
| `partners.clean_old_businesses()` | Also deletes the shop's place; if something else points at it, empties its name, phone and address and leaves it closed |

No stock is copied into the map tables. Stock lives in one place, and Roam Plug asks for it.

## 7. Server

Public calls live in `platform-catalog`, where Roam Plug already reads the map and parts. Stock is limited apart from the other calls (R20). When building, check which address Supabase really vouches for: today's limit trusts the first one in a header that a caller can write.

| Call | Gives |
|---|---|
| `GET /v1/parts?variant=&year=` | As today, now with the year |
| `GET /v1/parts/:id` | One confirmed part, without a car |
| `GET /v1/car-stock?variant=&year=` | For each part that fits: how many shops have it, and the lowest price |
| `GET /v1/parts/:id/shops` | Shops that have it, then checked swaps, each with price, condition, pin, phone, WhatsApp, hours, last change |
| `GET /v1/find-parts?q=&after=` | Search across shops: 3 letters or more; starts of part numbers match without dashes or spaces |
| `GET /v1/shops/:place` | The shop's page. 404 when it isn't showing |
| `GET /v1/shops/:place/parts?q=&after=` | What it has in stock |
| `PUT partners /b/:business/shops/:shop/plug` | Owner: switch and WhatsApp number |
| `GET` and `POST partners /admin/shops-to-check` | Roam staff: the waiting names and pins; `same` place, `new` place, or `no` with a reason |

Errors: 400 for a bad question, 404 for not found or not showing (never says which), 429 for too many, one plain sentence each. A failed stock call never breaks the part's page.

## 8. Screens

**Roam Plug (its present look; phone layout everywhere)**

| Screen | Layout |
|---|---|
| **K1. Part page (changed)** | The "No sellers listed yet" box becomes **Shops that have it**: shop, distance, price, condition, "Updated today". Tap a row for the shop. **Call** on each row; WhatsApp and directions on the shop's page. Then **These fit in its place** |
| **K2. Parts list (changed)** | A part that's in a shop shows "In 3 shops · from J$8,200". A switch: **In stock only** |
| **K3. Find a part (new; from Search and from Parts)** | One box: name or part number. Rows as K1, with the part's name first. Works without a car |
| **K4. Shop page (changed)** | Name, open or closed now, hours, address. **Call** (main), **WhatsApp**, **Directions**. Below: search its parts, with "Fits your car" first when a car is open |
| **Map (changed)** | The shops' pins, under "Parts stores". No new drawing |

**Partners**

| Screen | Layout |
|---|---|
| **K5. On Roam Plug (inside the shop's form; phone and desktop)** | The switch, the WhatsApp number, a line on what customers see, and the state: Showing / Waiting for Roam's check / Off / Roam said no, with why |
| Join, step 2 (changed) | One line: "Customers see this shop, its prices and what's in stock on Roam Plug. You can turn it off." |
| **Roam Plug Admin → business (changed)** | Approve also shows the pin on a map, with any parts store within 60 metres: **Same shop** or **Different shop**. Later changes wait in **Shops to check**. Built from drawn parts |

**Every state**

| State | What shows |
|---|---|
| Nobody has it | "No shop has this right now", and **Search other parts**. The search is counted (R19) |
| No stores in Roam Plug yet | Same as above. Never a made-up shop |
| Loading | The part shows first; the shops box has a quiet placeholder, and nothing jumps |
| Couldn't load, or offline | "Couldn't load shops" with **Try again**. No old stock is ever shown offline |
| Location off or refused | Cheapest first, the parish instead of a distance |
| No car chosen | Parts show without "Fits your car"; **Add your car** |
| Sold out while the page is open | Leaves the list on the next look; the shop's page says "Just sold out" when opened from an old row |
| Shop has no phone | No Call button; Directions becomes the main one |
| Shop closed now | "Closed. Opens Mon 8:30 am", still listed |
| A shared link to a shop that's off | "This shop isn't on Roam Plug" and **See parts stores** |
| Too many searches | "Wait a minute, then try again" |

**Drawings (6, at the start of the build):** K1 to K4 for the phone in the Roam Plug project; K5 for phone and desktop in the Partners projects.

## 9. Scenarios

P phone, D desktop, T tablet, A server or database.

| # | Scenario | Where |
|---|---|---|
| 1 | Car chosen, part in 3 shops: list, order, call | P A |
| 2 | Last one sold: gone within a minute; returned: back | P A |
| 3 | All held: not shown; hold ends: shown | A |
| 4 | Faulty only, archived, no stock | A |
| 5 | Waiting, suspended, closed, reopened business | P A |
| 6 | Shop switched off and on; shop closed | P D A |
| 7 | Name or pin changed: old one shows until checked; refused with a reason | P D A |
| 8 | A place already within 60 m: same shop, different shop | D A |
| 9 | Two people check one shop at once; two shops can't take one place | A |
| 10 | No price; used and rebuilt; genuine and aftermarket | P A |
| 11 | Year: a part for 2016–2018 doesn't show for a 2020 car | P A |
| 12 | Checked swap shows under its own heading; unchecked never | P A |
| 13 | Not linked to the catalogue: found by name, "Ask the shop if it fits" | P A |
| 14 | Search: number with and without dashes, 2 letters, `%` and `_`, nothing found | P A |
| 15 | Part page from a search or a shared link, no car | P |
| 16 | Location on, refused, far away, wrong country | P |
| 17 | The location is in no call the app makes | P A |
| 18 | **No answer holds a count, cost, shelf spot, code, supplier, staff name or customer.** Every field of every call is checked against the allowed list | A |
| 19 | The new functions can't be called with a customer's sign-in or none, only by the server | A |
| 20 | Counter staff and managers can't move the switch; another business gets 404 | D A |
| 21 | 13, 14, 15, 60 and 61 days without a change | P A |
| 22 | Loading, failed, offline, back online | P |
| 23 | Shop page: open now, closed now, closed on holidays not claimed, no hours, no phone, no WhatsApp | P |
| 24 | WhatsApp and Call open with the right number, 876 and 658 | P |
| 25 | Shared link to a shop that's off, deleted or never existed | P A |
| 26 | Limits: the 31st call in a minute; more than 200 rows; nearest of 120 shops comes first; a faked address in the header | A |
| 27 | Shop name with page code in it shows as plain words, on the map too | P A |
| 28 | 200 shops and 100,000 parts: each stock call under 300 ms | A |
| 29 | Dominion: the place shows, its shop fields can't be changed, no stock is visible | D A |
| 30 | 12-month cleanup removes the place; one that something else points at is emptied | A |
| 31 | Signed out and signed in see the same shops | P |
| 32 | Long names, big text, small phone, 48 px buttons | P T D |
| 33 | Gas stations, tolls and all earlier Roam Plug, Partners and Dominion checks still pass | all |

## 10. Done tests

1. On the test copy: sell the last Akebono pads in Partners. Within a minute Roam Plug no longer shows them there, and shows the Toyota pads under "These fit in its place".
2. Turn a shop off: its page, pin and parts are gone within a minute. Turn it on: back.
3. Scenario 18's allowed list passes for every public call.
4. Scenarios 1–33 pass, and the migration replays from empty.

## 11. Build and go-live

**Build order:** 1) latest main; 2) drawings; 3) database file and its checks; 4) server; 5) Partners and its admin; 6) Roam Plug; 7) scenarios and code review.

**Go-live order:**
1. Partners slice 11, if it isn't live yet.
2. **The privacy page**, before any shop can show: customers see an approved shop's name, address, phone, hours, prices and what's in stock; the owner can turn it off.
3. The database file (logbook line only in the pasted SQL).
4. `partners`, `explorer`, then `platform-catalog`. Then check on live that `cf-connecting-ip` reaches `platform-catalog`: the 30-a-minute limit counts by it.
5. The Partners app and Dominion, then Roam Plug on the web.
6. Check that every number on the map and in the parts list is the same as before for gas stations and tolls.

The Roam Plug phone app gets it only when its next version goes to the store.

**What makes it useful after that isn't code:** one real store with its stock loaded, and more confirmed parts. With today's data, customers would see "No shop has this right now" everywhere.

## 12. Choices made in this plan

| Choice | Why |
|---|---|
| Shops show from the start, with a switch to turn it off | Customers are the reason a store joins. An "ask to turn on" step would leave Roam Plug empty |
| "In stock", never how many | Competitors can read it |
| Call and WhatsApp first, no paying | Proves people use it before we handle anyone's money |
| Search works without a car | Only 63 car versions have listed parts |
| Roam's staff check the name and pin | A wrong pin sends people to the wrong street |
| Shop photos wait for slice 2 | They must be checked by a person before the public sees them |

## 13. Slice 1: results (24 Dec 2026)

**Built as planned, except:**

| Planned | Built |
|---|---|
| A "stock changed" date kept on the shop | Read from the shop's last move or finished count (`partners.stock_days`) |
| Two parts searches | One function, `plug_find`, for every shop or one |
| "Nobody had it" sent with the search | Its own call, once the person has stopped typing for 2.5 seconds |
| A new name or pin waits for Roam | A new business name waits too |
| "Example" on a part's picture | No picture at all, only an icon |
| Places kept as long as before | `/places` and `/places/:id` are kept 30 seconds, so a switched-off shop's pin goes within a minute |
| Opening a shop from a part | It opens on that part, and says "Just sold out" if it went |
| Dominion shows the shop's fields read-only | The whole drawer is read-only for a Partners shop. A change from anywhere else is refused in the database |

**Found by the checks and fixed:** a part whose fit is still being checked said "No shop has it" when one did; an unchecked part said "Fits your car"; searching too fast showed "rate_limited"; pages opened scrolled down; a nearby store's pin was missing on Roam's check map.

**Checks:** 33 of 33 scenarios pass on test copy slot B. New Roam Plug screens 29 (small phone, phone, tablet, desktop); Partners 506; Dominion parts and partner shops 98; earlier Roam Plug 15; Partners API 1,105 and the two-at-once checks; database, server and unit checks; the migrations replay from empty. With 200 shops and 100,000 parts the slowest stock call took 296 ms, close to the 300 ms limit. Not checked: a real phone, and live. For the test copy, reset with the same Supabase tool it was started with, or sign-in renewal breaks.

**Where:** server `supabase/functions/platform-catalog/stockRoutes.ts`; database `supabase/migrations/20261224230122_plug_store_stock.sql`; Roam Plug `apps/plug/src/live/stock.ts`, `stockParts.tsx`, `screens/{PartScreen,PartsListScreen,FindPartScreen,ShopScreen}.tsx`; Partners `ui/plug.tsx`, `admin/shopCheck.tsx`. Checks: `supabase/tests/plug_store_stock_{checks,speed}.sql`, `e2e/{plugstock-shops,partners-plug,dominion-partner-shops}.spec.ts`.

**Go-live, 24 Dec 2026 (evening, Jamaica time):** privacy page, then both database files, then the server and the three sites. On live: 62 gas stations and 12 tolls as before, the search limit holds against faked addresses, and nothing new can be read by outsiders. The go-live check left one row in `places.demand_search` ("brake pads"). The Enterprise website still runs its 28 Nov version plus the privacy page only.

## 14. Roam Plug fixes (24 Dec 2026, live)

Website only: no database or server change (#210, then #212).

| Fixed | Where |
|---|---|
| "Screen 42" and "Screen 44" in two titles | `ChooseTypeScreen`, `PlaceDetailsScreen` |
| 9 icons that showed as letters (Inbox, Roadside help and others) | `apps/plug/public/fonts/material-symbols-outlined.woff2` |
| Three pictures that didn't load are now icons | the empty garage, Inbox and map pages |
| The old bottom bar on the empty Inbox and the loading page | `EmptyInboxScreen`, `ExploreLoadingScreen` |
| The garage and Inbox say "Couldn't load" with Try again, not "empty" | `screens/gates.tsx` |
| Opening signed in with no signal says "No connection", keeps the sign-in, and offers the saved stations | `auth.tsx`, `shell/provider.tsx` |
| A fuel log saved offline is sent once | `App.tsx` |

**Good to know:** the icon file is a cut-down set. A name that isn't in it shows as letters. `e2e/plug-icons.spec.ts` checks the names in the code and in the database files. To add one, rebuild it from Driver's full file (`apps/driver/public/fonts`) with the `subset-font` tool, and keep the filled versions.

**Checks:** Roam Plug 48 passed (1 always skipped), unit 18. On live, signed out: Welcome, Explore, Garage, Inbox, Map It and Find a part look right.

**Not checked:** signed-in pages on live, and a real phone.

**Known and left alone:**
- Four rarely seen pages still draw the old bottom bar: empty search, place approved, fuel save error, and the empty map (nothing opens that one).
- With an old sign-in, and bars but no working internet, the "No connection" page can take about 13 seconds to appear.
- The Roam Plug phone app gets these fixes only with its next store version.

## 15. Slice 2: Photos and results (live 25 Dec 2026)

**Goal:** a car owner sees the real part before driving there, and a store sees what Roam Plug brings it and what to stock next.

**How we know it worked:**
- A photo added in Partners is in Roam Plug within a minute of Roam's yes. No unchecked photo ever is.
- Roam's staff check 24 photos in under a minute.
- An owner sees this week's numbers in 2 taps from Home.

**In this slice:** the photos stores already take of their parts, shown to customers; one photo of each shop's front; Roam's check of both; the store's numbers for the week; what people looked for that no shop had.

**Not in this slice:** photos from customers; Roam's own example pictures in Roam Plug; an automatic (AI) check; numbers for each part or each search; alerts or emails about any of this; charts; holding a part (slice 3).

### 15.1 What we found (25 Dec 2026: the code, and live read-only)

| # | Fact | What it means |
|---|---|---|
| 1 | Live: 1 business (closed), 0 approved, 0 parts, 0 photos, 1 kept search (our own test) | Nothing old to check or move. The first real store starts clean |
| 2 | Partners already keeps up to 4 photos a part, small, with the place and time removed (Partners §16.16). A photo's file never changes once stored | No new way to add part photos. One yes from Roam lasts as long as the photo |
| 3 | The night clean-up deletes every photo that no part uses | It must learn about shop front photos first, or it deletes them |
| 4 | Only Find a part tells us "nobody had it". A part's own page that says "No shop has this right now" doesn't, though §8 planned it | Add it. It's the best signal: we know exactly which part |
| 5 | An older open call, `POST /demand` on `explorer`, writes any words into the same list, with no limit and no check for phone numbers. No app uses it | Remove it, before any store reads that list |
| 6 | Kept searches are never deleted | Delete after 12 months |
| 7 | The biggest stock call takes 296 ms of the 300 allowed | Photos are looked up only for the rows being sent, never for the whole search. Measure again |
| 8 | The privacy page lists what customers see of a store. Photos aren't on it | Change it first |
| 9 | Partners §16.16 says Roam's people don't see store photos | That changes here: they see the ones waiting for a check |
| 10 | The kept limits hold a scrambled address for 2 days | Enough to stop one connection pushing a number up; nothing new is kept |

### 15.2 Who can do what

| Action | Car owner, signed in or not | Counter staff | Manager | Store owner | Roam staff | Roam analyst |
|---|---|---|---|---|---|---|
| See checked photos | yes | yes | yes | yes | yes | yes |
| Add or delete part photos | no | no | yes | yes | no | no |
| Add or delete the shop's front photo | no | no | no | yes | no | no |
| See why Roam said no | no | no | yes | yes | yes | yes |
| Check photos | no | no | no | no | yes | no |
| See the shop's numbers and the wanted list | no | no | yes | yes | no | no |

### 15.3 Rules

**Photos**
- **R22. A photo shows to customers only after a person at Roam says yes.** Until then the store sees it as now, and customers see the icon.
- **R23. Roam checks only photos that could show:** the business is approved, the shop is open and its switch is on, and the part isn't archived. Oldest first. Out-of-stock parts count too, so a photo is ready when the part is back.
- **R24. Yes or no is for one photo, for good.** The same photo on a part in two shops is checked once. A new photo starts again. Changing the order doesn't.
- **R25. A no has a reason,** picked from: Not this part · A person or a face · A phone number, price or advert · Too dark or blurry · Not the shop's own photo · Something else (typed). The store's own page still shows the photo, with the reason. To fix it: delete it and add another.
- **R26. Roam can take back a yes.** The photo is gone from Roam Plug within a minute. The store keeps it, with the reason. A no can be changed to a yes as well. Every answer goes in Roam's log.
- **R27. The first checked photo is the main one for customers,** in the store's own order.
- **R28. One front photo a shop.** A new one replaces the old one at once, so customers see the icon until it's checked. Its hint: "The shop front only. No people."
- **R29. A sold part's photos go with it,** as the part does.
- **R30. No Roam example pictures.** In Roam Plug a photo always means "this is the shop's own".

**The store's numbers**
- **R31. Four numbers for each shop and week, Monday to Sunday in Jamaica:**

| Shown as | Counted when |
|---|---|
| Looked at your shop | The shop's page opens in Roam Plug |
| Tapped Call | Call is tapped, on the shop's page or on a part's row |
| Tapped WhatsApp | WhatsApp is tapped |
| Tapped Directions | Directions is tapped |

- **R32. Each phone counts once a week for each number.** The phone itself remembers what it already sent. We never keep who, which phone, or where from. So it's phones, not exact people, and the (i) says so: "Each phone counts once a week. We can't see if the call went through."
- **R33. Hard to fake.** The server takes at most 10 a week from one connection for the same shop and number. Many phones in Jamaica share one connection, so fewer would drop real people. That means a rival can add 10, not 1,000.
- **R34. A lost count is fine.** Counting never slows, blocks or fails a call, a message or directions. Without a signal it isn't sent later.
- **R35. Only the store sees its numbers.** Never another store, never a customer, never used to put a shop higher (R7).

**Wanted, but no shop had it**
- **R36. Two sources:** a search in Find a part with no result, and a part's page with no shop and no swap. Each phone counts once a week for the same words or part.
- **R37. Stores see words only when every word is a known one:** part names, everyday names for parts, makers, car makes and models in Roam's catalogue, or a part number of 5 characters or more with a number in it, that isn't a phone number. Everything else stays unseen, because people type names, addresses and worse into search boxes.
- **R38. All stores see the same list,** for all of Jamaica: we don't know where anyone was. Capital letters, spaces and dashes don't make two lines out of one. The car's make and model show when known, never the year or version.
- **R39. Most wanted first, 50 at most.** The last 30 days. "You have this" shows when the store has it on its shelves now.
- **R40. Kept 12 months, then deleted:** the numbers and the searches.

### 15.4 Data

One new migration, `plug_photos_results` (dated when it's made).

| Change | Detail |
|---|---|
| `partners.photo` | Adds `plug_answer` (empty, `yes`, `no`), `plug_why` (200 letters at most), `plug_answered_at`, `plug_answered_by`. An index on the ones still waiting |
| **New table `partners.shop_photo`** | One row a shop: `location_id` (key), `photo_id`, `business_id`. The picture itself is a `partners.photo` row, stored as today |
| `take_unused_photos`, `drop_photos`, the clean-up's own "is there anything" check, `clean_business` | All four learn about `shop_photo`. **Goes in the same file as the table** |
| **New table `partners.plug_week`** | `location_id`, `business_id`, `week` (its Monday), `kind` (`look`, `call`, `whatsapp`, `directions`), `count`. Key: shop, week, kind. Totals only |
| `places.demand_search` | Adds `part_id` (empty for typed words), an index on the date |
| **New function `partners.known_words(text)`** | R37, written once |
| `partners.plug_row` | Adds `photo`: the small picture's file name, or empty. Used only on rows already picked (15.1, 7) |
| `partners.plug_shop` | Adds `photo`: the front, big and small |
| New functions | `plug_item_photos`, `plug_count`, `set_shop_photo` (start and finish, as for parts), `delete_shop_photo`, `plug_results`, `admin_photos_to_check`, `admin_check_photos` |
| `partners.clean_business` | Also deletes `shop_photo` and `plug_week` |
| `partners.clean_up()` (nightly) | Also deletes numbers and searches older than 12 months |

- Same locks as every `partners` table: row security on, no direct access, functions only for the server's own role.
- `admin_action` gets `photo_ok` and `photo_no`.
- A checked photo's address holds the business's random id, as today. It opens nothing by itself, and the shop's page already names the business.
- Undo: drop what this file makes and put the replaced functions back.

### 15.5 Server

| Call | Who | Does |
|---|---|---|
| The stock calls of §7 | anyone | As today, with `photo` on each row |
| `GET platform-catalog /v1/shops/:place/parts/:item/photos` | anyone | The checked photos of one part that shows, big size. 404 when it isn't showing |
| `POST platform-catalog /v1/shops/:place/count` | anyone | `{ kind }`. Always the same answer, counted or not. Its own limit: 30 a minute, so it never uses up someone's searches |
| `POST platform-catalog /v1/nobody-had` | anyone | Also takes `{ partId }` in place of words. The server looks again before it counts |
| `POST` and `DELETE partners /b/:business/shops/:shop/photo` | owner | The front photo. Same picture checks and limits as part photos |
| `GET partners /b/:business/roam-plug?shop=&week=` | manager+ | This week or last week, the wanted list, how many photos wait, and the ones refused with why |
| `GET partners /admin/photos-to-check` | Roam staff, analyst | 24 at a time: picture, part name, brand, number, condition, shop |
| `POST partners /admin/photos-to-check` | Roam staff | `{ answers: [{ id, yes, why }] }`, 24 at most, in one go. One deleted meanwhile is skipped. One someone else just answered keeps the first answer, and the page says so |
| `POST explorer /demand` | | **Removed** |

Logs hold ids and totals only. The person's words are never logged.

### 15.6 Screens

**Partners (its present look)**

| Screen | Layout |
|---|---|
| **L1. Roam Plug (new page; phone and desktop; owner and manager)** | Opened from More on a phone and from the left bar on a computer. Top: **This week / Last week**, and the shop when there's more than one. Four number cards: Looked, Call, WhatsApp, Directions. Then, only when there are any, one row: **3 photos need another picture**. Then **Wanted, but no shop had it**: part, car, how many, "You have this" |
| **L2. A part's photos (changed)** | Under each photo: **Showing to customers**, **Waiting for Roam's check**, or **Roam said no** with why. In the lists nothing changes |
| **L3. The shop's form, On Roam Plug (changed)** | The front photo with **Add photo**, or **Replace** and **Delete**, and its state. "Customers see" gets a line: "Photos Roam checked" |
| Add photo sheet (changed) | "Photograph the part only. Customers see it after Roam checks it." |
| Photos that need another picture | Opens from L1's row. The refused ones with why; a tap opens the part's photos. Built from drawn parts |

**Roam Plug Admin**

| Screen | Layout |
|---|---|
| **L4. Photos to check (new; desktop and phone)** | A new button beside Shops to check, with how many. Big pictures in a grid, each with the part's name, maker and shop. All start as yes. Tap a bad one: it turns red and asks for the reason. A tap on the magnifier opens it large. One sticky button: **Save 24: 22 yes, 2 no**. Then the next 24 |
| Business page (changed) | **Photos on Roam Plug**: the shown ones, with **Take down** and its reason. Built from drawn parts |

**Roam Plug (its present look, phone layout everywhere)**

| Screen | Layout |
|---|---|
| **L5. Shop page (changed)** | The front photo across the top of the shop's card; no photo, no gap. Each part with a photo shows it at the left, 56 px, and a tap opens L6 |
| **L6. Photos (new)** | Full screen: ✕, "2 of 3", swipe, pinch. Below: the part's name, price, and **Call** |
| Part page, swaps, Find a part (changed) | The photo takes the icon's place in each row, same size. The tap goes to the shop, as now |

**Every state**

| State | What shows |
|---|---|
| No visits yet | The four cards say 0. "Share your shop to get the first visits", with **Share** |
| Shop is off, waiting or refused | L1 says so first, with **Open shop**. Old weeks still show |
| Nothing wanted in 30 days | "Nothing yet" |
| Photo doesn't load in Roam Plug | The icon, same size. Nothing jumps |
| No signal | L1: "No connection" and **Try again**. L6: "Couldn't load" and **Try again** |
| Photo refused while a customer has it open | It stays until they look again |
| No photos to check | "No photos to check" |
| Two of Roam's staff at once | "3 were already answered", and the next ones load |
| Suspended store | Looks only, as today |

**Drawings (10, at the start of the build):** L1 phone and desktop, L2 phone, L3 phone, L4 phone and desktop, L5 phone, L6 phone, and one shared "nothing yet" for L1 phone and desktop. Grey picture boxes: no made-up photos, no people.

### 15.7 Scenarios

| # | Scenario | Where |
|---|---|---|
| 1 | Add a photo; customers see the icon; Roam says yes; within a minute it's in Find a part, the part's page and the shop's page | P D A |
| 2 | Roam says no with each reason; the store sees why; deletes and adds another; that one waits | P D A |
| 3 | Main photo refused, second one checked: customers see the second | P A |
| 4 | Change the order, rename the part, move it to another shop: no new check | A |
| 5 | Take back a yes; turn a no into a yes; both in the log | D A |
| 6 | What waits: shop off, closed, business waiting, suspended, part archived: not in the list; on again: in the list | D A |
| 7 | Two of Roam's staff answer the same 24; a photo is deleted meanwhile; the same save sent twice | D A |
| 8 | "Something else" without words: refused | D A |
| 9 | Analyst looks but can't answer; store staff can't open it; no second sign-in step: refused | D A |
| 10 | Front photo: add, replace, delete; a manager can't; a file that isn't a picture; one that still holds its place | P D A |
| 11 | **Night clean-up keeps front photos in use** and deletes replaced ones | A |
| 12 | Part sells out: its photos are gone, and their call answers 404; another shop's part id with this shop: 404 | P A |
| 13 | **No answer to a customer holds an unchecked photo, its state, the reason or who checked it.** Every field against the allowed list | A |
| 14 | Open a shop 5 times in a week: 1. Next week: 1 more. Two phones: 2 | P A |
| 15 | Call from a part's row and from the shop's page: 1. WhatsApp and Directions, each their own | P A |
| 16 | The count call is slow, fails or is offline: Call, WhatsApp and Directions open just as fast | P |
| 17 | The 11th from one connection isn't counted and the answer is the same; a faked address in the header; counting doesn't use up searches | A |
| 18 | Sunday 11:59 pm and Monday 12:01 am in Jamaica fall in different weeks | A |
| 19 | A shop that's off, closed or made up isn't counted | A |
| 20 | Manager and owner see the numbers; counter staff and another business don't | P D A |
| 21 | One shop, two shops, a closed shop's old weeks | P D |
| 22 | Search nobody has, twice on one phone: 1. "Brake Pads" and "brake pads": one line. 04465-B1010 and 04465B1010: one line | P A |
| 23 | A part's page with no shop: counted. With only a swap: not. Someone has it by the time the server looks: not | P A |
| 24 | A name, an address, a rude word, a phone number, an email, page code: no store sees them | A |
| 25 | "You have this" on and off as the stock changes; the line says nothing about other stores | P A |
| 26 | The old `POST /demand` answers 404 | A |
| 27 | Older than 12 months: numbers and searches are deleted. A deleted business: its numbers and front photo go too | A |
| 28 | L6: swipe, pinch, Android's Back closes only the photos, one photo, four photos | P T D |
| 29 | Photos don't load, slow pictures, 50 rows with photos: nothing jumps | P |
| 30 | 200 shops, 100,000 parts, 100,000 photos: each stock call still under 300 ms; the check list and L1 under 500 ms | A |
| 31 | The new functions can't be called with a customer's sign-in or none | A |
| 32 | Every state in 15.6, light and dark in Partners, long names, big text, 48 px buttons, no people in any picture | P T D |
| 33 | All earlier Roam Plug, Partners and Dominion checks still pass; the migration replays from empty | all |

### 15.8 Done tests

1. On the test copy: photograph the Akebono pads. Roam Plug shows the icon. Roam says yes: within a minute the photo is there. Roam takes it back: gone within a minute.
2. Open the shop on two phones and tap Call on one. The store sees Looked 2, Call 1.
3. Search "catalytic converter" and "John Brown 12 King Street" when nobody has either. The store sees only the first.
4. The night clean-up runs and the front photo is still there.
5. Scenarios 1–33 pass.

For test 3, the test copy's catalogue needs "catalytic converter" in it: add it to the fake data if it's missing.

### 15.9 Build and go-live

**Build order:** 1) latest main; 2) drawings; 3) database file and its checks; 4) server; 5) Partners and its admin; 6) Roam Plug; 7) scenarios and code review.

**Go-live order, on the owner's word:**
1. **The privacy page:** customers can see the photos Roam checked; Roam's staff look at them first; we count visits and taps for each shop without keeping who; and what people search for, when no shop has it, is shown to stores without who.
2. The database file (logbook line only in the pasted SQL).
3. `partners`, `platform-catalog`, then `explorer` (without `/demand`).
4. The Partners app, then Roam Plug on the web.
5. On live: the gas station and toll numbers are the same as before, and our own test search ("brake pads") is deleted.

**Needs a person every day:** once real stores add photos, someone at Roam must check them. A new store with 500 photos is 21 pages of 24, about 20 minutes.

### 15.10 Choices made in this plan

| Choice | Why |
|---|---|
| Customers see part photos and one shop front | "Shop photos" can mean either. Parts matter most, above all used ones; the front helps people find the door |
| All start as yes, and staff tap the bad ones | Most are fine. One tap for each good photo would be 500 taps for a new store |
| No AI check | It costs money for each photo and still needs a person. Look again when there are more than 200 a day |
| Weeks, not days | A phone can then count once without us keeping who it was. Small shops have too few visits a day to mean anything |
| "Tapped Call", not "Called" | We can't know if anyone answered |
| Stores see only words the catalogue knows | A search box collects private things. Some real wants are missed; the catalogue grows |
| No alert when a photo is refused | One row on the store's Roam Plug page is enough to start with |

### 15.11 Built: what was decided on the way, and the results

| Decided while building | Why |
|---|---|
| Roam's check shows the small picture in the corner of the big one | The store's phone sends both. Without this, a store could send a good big one and something else as the small one, which is what customers see in lists |
| A photo that doesn't load can get a no, never a yes | The list always starts with the oldest 24. Broken ones would hold up everyone else's |
| The "10 a week from one connection" count is kept 8 days, not 2 | It has to last its week. What's kept is scrambled together with the shop and the button, so it can't show that one connection looked at two shops |
| The same want from one connection is counted 5 times a day at most | So nobody can push a part up the stores' list |
| A last S is dropped from words, never from part numbers | 90915S and 90915 are two numbers |
| The line of explanation under the small pictures in drawing 80 was left out | Each picture already says its state when it's opened |

**Known limits:** a shared connection with many phones is counted 10 times a week for each shop and button, so a busy shop's numbers can be a little low. The pinch and swipe were tried with a computer playing the fingers, not on a real phone.

**Checks: 33 of 33 scenarios pass on test copy slot B, with fake data.**

| What | Result |
|---|---|
| New calls against the test server (`node scripts/plug-results-api-checks.mjs --slot=b`) | 118 of 118 |
| Roam Plug stock and photo screens (small phone, phone, tablet, desktop) | 38 of 38 |
| Partners and its admin, every screen check | 530 of 530 |
| Dominion parts and partner shops | 98 of 98 |
| Earlier Roam Plug checks | 48 of 48 |
| Earlier Partners server checks, and two people at once | 1,105 of 1,105; all pass |
| All 694 database files from empty; the four database check files | pass |
| 200 shops, 100,000 parts, 100,000 photos | slowest stock call 224 ms (limit 300), Roam's list 37 ms, the store's results 337 ms (limit 500) |

**Before running them again:** run the server checks before the screen checks. The screen checks type stock straight into the database, and then "every count equals its moves" fails. Run `vacuum analyze` before the speed check. After `testcopy:reset`, start the slot again: the reset drops its job secret. The earlier Roam Plug checks need a built app here, because the development server can't run in a worktree.

**Code review (25 Dec 2026): 5 found, 5 fixed:** the small picture staff never saw; broken photos holding up the list; part numbers ending in S; "You have this" for a maker typed with a number; two quick taps on Close.

**Not checked:** a real phone (swipe, pinch, Android's Back, taking a photo with the camera).

**Go-live, 25 Dec 2026 (morning, Jamaica time):** privacy page, database file, then the server and both sites. On live: 62 gas stations and 12 tolls as before; outsiders can't call the new functions or read the new tables; the open `/demand` call answers 404; staff and store calls ask for sign-in; the sites open without errors. Our own test search ("brake pads", from 24 Dec) was deleted the same day, on the owner's yes. The Enterprise website still runs its 28 Nov version plus the privacy page only. The Roam Plug phone app gets this only with its next store version.

## 16. Slice 3: Ask the shop to hold it (planned 25 Dec 2026, fitted to the revamped Roam Plug and built 26 Dec 2026, not live)

**Goal:** a customer asks a shop to put a part aside, and knows the answer before driving there.

**How we know it worked:**
- From the part's page, asking takes 2 taps once the name and phone are filled in.
- A shop answers in one tap, and nobody can sell the part to someone else after a yes.
- A customer is never left wondering: every ask ends in yes, no, or "the shop didn't answer".

**In this slice:** asking, the shop's answer, the customer's list of holds, alerts to both sides, a switch for the shop.

**Not in this slice:** paying or deposits; chat; asking for a part nobody has in stock; asking several shops at once; marks against customers who don't come; blocking one customer.

### 16.1 What we found (25 Dec 2026: the code, and live read-only)

| # | Fact | What it means |
|---|---|---|
| 1 | Holds already work at the counter (Partners §16.14): a held part can't be sold to someone else, a hold ends by itself, the customer's details are erased | A yes makes one of these. No second kind of hold |
| 2 | A shop's part leaves Roam Plug when every one is held | A yes hides the last one by itself |
| 3 | Roam Plug already has sign-in, an inbox and web alerts (`notifyPlugUser` in `explorer`) | The answer uses them |
| 4 | Partners' phone alerts need its Android app, and the Play Store is paused | **The biggest risk: the shop doesn't notice.** So: an email at once, and a live list while Partners is open |
| 5 | An alert already has a `kind` and a `link` that opens the right screen. The kinds are service, papers, reports and news, each with a switch in Alert settings | A new kind, `holds`. They asked for it, so it's always sent and has no switch |
| 6 | The Holds page asks for news every 60 seconds | Every 20 seconds while an ask is waiting |
| 7 | The app is still being built: no real stores yet | Built and proven on the test copy. It waits for no store |
| 8 | The revamp is live. A part's page lists the shops that have it; tapping one opens the shop's page on that part, with Call, WhatsApp and Directions at the bottom. Me has no My holds | See §16.9 for what changed |
| 9 | A store now has a country, and `partners.tz`, `partners.today` and the country's own phone rule and money sign come from it. `save_hold` already uses them | Slice 3 uses the same ones. Nothing says Jamaica |

### 16.2 Who can do what

| Action | No account | Signed-in customer | Counter staff, manager, owner | Roam staff |
|---|---|---|---|---|
| Ask | asks to sign in, then finishes the ask | yes | – | – |
| See, cancel an ask | – | own only | – | no |
| See asks, answer yes or no | – | – | own business | **no** |
| Turn asks on or off for a shop | – | – | owner only, as for the Roam Plug switch | can turn it back on, never off |
| See the customer's name and phone | – | own | own business, while the ask or the hold is open | **no** |
| See how asks went, by shop (numbers only); turn asking back on | – | – | owner, for own shops | Roam Plug Admin: all see, Owner and Support turn on |

A suspended store: looks, can't answer. Its open asks end.
A person suspended in Roam Plug can't ask, but still sees and can cancel their own. Their waiting asks end; holds already given stay.

### 16.3 Rules

- **R41. An ask holds nothing.** Only the shop's yes does. The sheet says so: "The shop will tell you if it's held."
- **R42. An ask has:** the part, the shop, how many (1 to 10), the price on screen, the customer's name and phone, and when they'll come: **Today** or **Tomorrow**, by the shop's clock. The name comes filled in from the account. The phone is checked by the rule of the shop's country, and kept on the person's phone for next time, never in the account.
- **R43. Asking works only while the shop is open** by its own hours, with 30 minutes or more left. A shop open round the clock never closes at midnight (2 Jan 2027); an ask for today made after 11:30 PM is for the day that then starts. Otherwise the button isn't there, and it says "Ask to hold: from 8:00 am". A shop with no hours can't be asked. Tomorrow is offered only if the shop opens tomorrow.
- **R44. The shop has 30 minutes.** After that: "The shop didn't answer", with Call and WhatsApp. The clock decides, to the second. A small job every 5 minutes does the rest: erases the details, tells the customer and counts it for R52.
- **R45. A yes makes a normal hold,** by the same rules (Partners P1-54 to P1-67): only free parts, the part locked first, then the hold. It ends at the end of the day the customer picked. The shop can change that after, as with any hold.
- **R46. The price:** if it changed since the ask, the shop sees both and picks. The customer sees the held price with the yes.
- **R47. A no has a reason from a list:** Just sold · Not that many · Can't hold it · Not sure it's the right part. No free words, so nothing rude or private gets through.
- **R48. The customer can cancel** a waiting ask or a hold. Cancelling a hold frees the part at once and tells the shop.
- **R49. The customer is told** when: yes, no, no answer, the shop lets the hold go, the shop changes the day or the price, and 2 hours before it ends. Not when it was picked up. It comes in Alerts, behind the bell, and as a phone alert if they allowed those. It names the part and the shop, and a tap opens the hold.
- **R50. The shop is told** by an email at once to the owner and the managers, by the list in Partners, and by a phone alert once the Android app is out. The email names the part and the shop, never the customer.
- **R51. Limits for one customer:** one open ask for the same part, 3 open asks and holds together, 10 asks a day. For one shop: 50 waiting.
- **R52. Three asks in a row without an answer turn asking off for that shop,** and the owner gets an email with how to turn it on again. A yes or a no starts the count again.
- **R53. No answer says how many the shop has.** "Not that many" is the shop's own choice to say.
- **R54. The customer's name and phone** are erased the moment an ask ends without a hold. With a hold they follow the hold: gone at pickup or when let go, and by the night after it runs out. They never go into an email, a web address, a log, a download or Dominion.
- **R55. What stays for 90 days:** the part, how many, when, how it ended. The customer's list shows the last 90 days.
- **R56. If the shop leaves Roam Plug,** closes or is suspended: waiting asks end and the customer is told. Holds already given stay.
- **R57. Deleting a Roam Plug account** ends its asks and lets its holds go, before the account goes. "Download my data" includes them.

### 16.4 Data

One new migration.

| Change | Detail |
|---|---|
| **New table `partners.hold_ask`** | `id`, `business_id`, `location_id`, `stock_item_id`, `user_id`, `qty`, `price_jmd`, `customer_name`, `customer_phone`, `come_on` (date), `answer_by`, `status` (asked, yes, no, cancelled, ended), `reason`, `hold_id` (unique), `answered_by`, `answered_at`, `created_at` |
| Rules in the table | A name and phone only while `asked`; a hold only with `yes`; a reason only with `no`; one open ask for a customer and a part (unique index) |
| `partners.location` | `asks_on` (starts on), `asks_missed` |
| `explorer.notification` | `kind` also takes `holds`. `link` is already there |
| Replaced | `let_go_hold`, `save_hold`, `clean_up`, `clean_business`, `plug_shop`, `plug_find`, `list_holds`, `home_tiles` |

- Days and times come from `partners.today` and `partners.tz`; the phone rule from `geo.country`. No country is typed in.
- `let_go_hold`, `save_hold`, `clean_up`, `clean_business`, `plug_shop`, `plug_find`, `list_holds` and `home_tiles` are copied from their newest version on live, not from the first file that made them.
- "Didn't answer" is worked out from `answer_by`. From that moment no call returns the details; the job erases them within 5 minutes.
- **New job `partners-hold-asks`, every 5 minutes:** ended asks and the 2-hour reminder. It does nothing when none is due. It must be added to `scripts/lib/testcopyJobs.mjs`, so the test copy never calls live.
- What a hold came to (picked up, let go, ran out) is read from the hold, never copied.
- Row security on, no direct access, as for every Partners table.

### 16.5 Server

| Call | Function | Who | Does |
|---|---|---|---|
| `POST /holds` | `explorer` | customer | `{ place, item, qty, price, name, phone, day }`. 409 `not_now`, `gone`, `already_asked`, `too_many` |
| `GET /holds`, `GET /holds/:id` | `explorer` | customer | Own only, last 90 days. Someone else's: 404 |
| `POST /holds/:id/cancel` | `explorer` | customer | Cancels the ask or lets the hold go |
| `GET /b/:business/holds` | `partners` | member | Also gives the waiting asks, the soonest to end first |
| `POST /b/:business/asks/:id/yes` | `partners` | member | `{ price }`. Makes the hold. 409 `not_free`, `ask_ended` |
| `POST /b/:business/asks/:id/no` | `partners` | member | `{ reason }` |
| `PUT /b/:business/shops/:id/plug` (exists) | `partners` | owner | Also takes `asksOn` |
| `POST /jobs/hold-asks` | `partners` | the job only | Ends, tells, reminds |

- Every change carries a key, so a repeat does it once.
- Two people answering at once: the first counts; the second sees what was answered.
- Yes against cancel, and yes against a counter sale of the last one: the part is locked first, so only one wins.
- An alert or email that fails never undoes the answer. The list shows the truth.
- `partners` calls the alert sender too, so it moves from `explorer` to `_shared`. For `holds` it doesn't look for a switch. A change there redeploys every server function, so go live when no other session has server work waiting.

### 16.6 Screens

**Roam Plug (customer)**

| | Layout |
|---|---|
| **K1. Ask to hold (sheet)** | Way in: **Ask to hold** on each part in the shop's page. A shop tapped on the Part page opens there, with that part on top. The Part page itself keeps its Call button and gets nothing new. Part, shop, price; how many; Today or Tomorrow; name; phone; one line: "The shop sees your name and number." Bottom: **Ask** |
| **K2. One hold (page)** | A big state: **Waiting** with minutes left · **Held until Fri 26 Dec** with the price · **They said no** with the reason · **The shop didn't answer** · **Cancelled** · **Picked up** · **Ran out**. Call, WhatsApp, Directions. **Cancel** behind a check. After a no: **Other shops that have it** |
| **K3. My holds (list)** | Way in: Me → **My holds**, with or without a vehicle, and the alert. Open ones first, then past ones |

**Partners (shop)**

| | Layout |
|---|---|
| **K4. Asking (group at the top of Holds)** | Each: part, "2 for Andre Brown", coming today, minutes left, **Yes** and **No** as buttons. A tap opens it: price, free now, phone with Call and WhatsApp |
| **K5. Say no (sheet)** | The four reasons as buttons. One tap sends |
| Home | "1 asking to hold" at the top, in the warning colour |
| Everywhere in Partners | A small bar slides over the top when an ask comes in: **See it**. It never moves the page |
| Roam Plug page | A row under the shop's switch: **Customers can ask to hold**, on or off. This week: asked, said yes, not answered |

**Every state:** loading, couldn't load, offline (the last list and its age; asking and answering need a connection and say so), signed out halfway (sign in, then the filled sheet is back), sold while the sheet is open, price changed, limit reached, nothing asked yet.

**Drawings: 8.** Phone 5 (K1 to K5), desktop 3 (K4, K5, the Roam Plug page's row). No people in any picture. K1 to K3 in Roam Plug's look (Transit signs), K4 and K5 in Partners' look (Holo parts vault). Roam Plug Admin's two Holds screens are in its own prompts ([plug-admin.md](plug-admin.md) E1 and E2).

### 16.7 Scenarios

P = phone, T = tablet, D = desktop, A = server and database checks.

| # | Scenario | Where |
|---|---|---|
| 1 | Ask, yes, the customer sees it, sold from the hold, "Picked up" | P D A |
| 2 | Ask, no with each reason | P D A |
| 3 | Nobody answers for 30 minutes: ended for both, details gone from every call at once | P A |
| 4 | Cancel while waiting; cancel a hold: the part is free at once | P A |
| 5 | Two staff answer at once; yes against cancel; yes against a sale of the last one | A |
| 6 | The same ask sent twice: one | P A |
| 7 | Asked for 3, 2 free: yes refused; "Not that many" works | P D A |
| 8 | Price changed between ask and yes: each choice | P A |
| 9 | Shop closed, closing in 20 minutes, no hours, closed tomorrow, closing after midnight | P A |
| 10 | Signed out: sign in, come back to the filled sheet | P |
| 11 | Limits: same part, 4th open, 11th today, the shop's 51st | P A |
| 12 | Three without an answer: asking goes off, one email; on again; a yes starts the count again | P D A |
| 13 | Shop switched off, closed, suspended, part archived, part sold: with an ask waiting, and with a hold | P D A |
| 14 | The shop lets a hold go, changes the day, changes the price: the customer is told once | P A |
| 15 | 2 hours before the end: told once, and not if it was picked up. The job runs twice or late: nobody is told twice | A |
| 16 | Another customer's hold, another business's ask: 404 | A |
| 17 | **Name and phone** in no email, address, log, download, saved answer, Dominion or Roam staff call | A |
| 18 | Name and phone erased after each ending | A |
| 19 | Delete the account with an ask and a hold open; download my data | P A |
| 20 | No answer to a customer says how many the shop has, or who answered | A |
| 21 | Email or alert fails, slow or refused: the answer still counts | A |
| 22 | The alert opens the right hold, signed in and signed out | P |
| 23 | Counter staff can answer but not turn asking off | P D A |
| 24 | Offline: ask, answer, lists | P D |
| 25 | An ask comes in during a sale, a count and an upload: nothing on screen moves or is lost | P D |
| 26 | Holds made at the counter work as before, and never tell a customer | P D A |
| 27 | Offline sale of a part that was held for an ask meanwhile | P A |
| 28 | A store deleted after 12 months: its asks go too | A |
| 29 | The new functions can't be called with a customer's sign-in or none, only by the server | A |
| 30 | Long names, big text, small phone, light and dark in Partners, 48 px buttons | P T D |
| 31 | 200 shops, 100,000 parts, 10,000 asks: stock calls still under 300 ms, the list under 300 ms | A |
| 32 | A person suspended in Roam Plug: can't ask, sees and cancels their own; a waiting ask ends | P A |
| 33 | A shop in a second country (test data): its own clock, phone rule and money, in the app and the server | P A |
| 34 | Parts turned off in Settings: no Ask to hold; My holds still opens, and holds already given still end properly | P A |
| 35 | All earlier Roam Plug, Partners and Dominion checks still pass; the migration replays from empty | all |

### 16.8 Go-live order

1. The privacy page: a customer who asks shares a name and phone with that shop, for how long, and that Roam's staff don't see them.
2. The database file.
3. The server functions.
4. Partners, then Roam Plug on the web.

It waits for no store: with none approved, nobody sees **Ask to hold**.

### 16.9 When to build it, and what changed on 26 Dec 2026

**Now.** The data and the server first, while the Roam Plug Admin drawings are made. Then K1 to K5 from their own drawings.

| Was | Now | Why |
|---|---|---|
| Wait for a real store | Build it now | The whole app is still being built |
| **Ask to hold** on the part's page and the shop's page | On each part in the shop's page | The new Part page lists shops; tapping one opens the shop on that part |
| My holds under the account page | Me → My holds, also without a vehicle | The new Me works for people on foot |
| A new place to keep an alert's link | Uses the one there | The revamp added it |
| Jamaica's time, phone numbers and money | The shop's own country | Roam Plug is built for any country |
| Drawings in no set look | Transit signs for customers | The look chosen on 25 Dec |
| Nobody at Roam sees how asking goes | Holds in Roam Plug Admin: numbers by shop, never a customer | A shop that never answers must be seen |
| – | Suspended people can't ask | New with Roam Plug Admin |

**Until Roam Plug Admin is built** the suspended mark isn't there, so scenario 32 is run with it. The Holds screens (E1, E2) are built with the admin; their server calls are made there too.

**Same as before:** the shop's side in Partners, 30 minutes to answer, the four reasons, the limits and the privacy rules.

### 16.10 Choices made in this plan

| Choice | Why |
|---|---|
| The shop answers; Roam Plug never holds by itself | Counts can be wrong, and a held part is a promise |
| 30 minutes, only in opening hours | Long enough at a busy counter, short enough to wait for |
| Today or Tomorrow only | Longer holds lock up stock for people who may not come. The shop can make it longer |
| A phone number is needed | The shop must be able to call if something's wrong |
| Email now, phone alert later | It works without the Play Store |
| Asking turns itself off when nobody answers | A shop that never answers makes Roam Plug look broken |
| No deposits | Taking money needs its own plan |

### 16.11 Built: the data and the server (26 Dec 2026, test copy only)

Files: `supabase/migrations/20261227032207_plug_hold_asks.sql`, `supabase/functions/explorer/holds.ts`, `supabase/functions/_shared/plugPush.ts`, and the ask calls in `supabase/functions/partners`. Where this differs from §16.4 and §16.5, this is what's true.

| Planned | Built | Why |
|---|---|---|
| Send an alert or email right after an answer | Who must be told is saved with the answer (`partners.ask_notice`). The server is woken at once, and the timer tries again after 2, 4, 8 and 16 minutes | An alert can't get lost between saving and sending |
| An `asks_missed` counter | Counted from the shop's last three asks since asking was last turned on (`asks_since`) | A counter can drift |
| Change `save_hold`, `let_go_hold` and closing a shop | One database trigger on the hold | Every way a hold changes tells the other side, today's and later ones |
| Change the account deletion | A trigger when the Roam Plug profile goes | Works however the account is deleted |
| Reminder 2 hours before the hold ends | 2 hours before the shop closes for the last time while it's held | Holds end at midnight; 10 PM is too late to collect |
| A phone number by the shop's country | Also a visitor's own, typed with + and its country code | People travel |
| – | 60 tries an hour for one person | Refused asks don't count towards 10 a day |
| `plug_find`, `home_tiles` replaced | Not needed. `home_tiles` gets its number from `hold_totals` | |

**For the screens:** the shop's page gets `asks`: `{ now, tomorrow, from }`, or null when there is no button. A hold's `state` is one of waiting, held, no, no_answer, shop_left, cancelled, let_go, picked_up, ran_out. Refusals of an ask: gone, not_asking, not_now (with `from`), closed_tomorrow, price_changed (with `price`), already_asked (with `id`), too_many_open, too_many_today, too_many, shop_busy, off, no_account. A shop's answer: not_free (with `free`), price_changed (with `asked` and `now`), answered, cancelled, ask_ended. Alerts link to `/me/holds/<id>`.

**Results on the test copy**

| Check | Result |
|---|---|
| Database: `supabase/tests/plug_hold_asks_checks.sql` | all pass, and the 10 earlier Partners and Plug files |
| Server: `pnpm check:plug:holds --slot=b` | 66 of 66 |
| Earlier Partners server checks | 1,105 of 1,105 |
| Unit tests | 185 of 185 |
| The whole database built again from nothing | works |
| 10,000 asks in one store | the shop's list 10 ms, the week's numbers 15 ms, the timer 2 ms |

**Not tested yet:** everything marked P, T or D (no screens yet); 32 (the suspended mark comes with Roam Plug Admin); a real email or phone alert (the test copy sends none); 27 through the app; 31 with 100,000 parts.

**When it goes live:** the database file first, then the server functions. Until it's in, "Download my data" would fail with the new server.

### 16.12 Built: the screens (26 Dec 2026, test copy only)

Roam Plug: `apps/plug/src/app/Holds.tsx` (K1 to K3), `src/live/holds.ts` (the rules), the button in `src/app/Shop.tsx`. Partners: `apps/partners/src/sheets/holdAsks.tsx` (K4, K5 and one ask opened), `src/shell/askBar.tsx` (the bar), `src/screens/holds.tsx`, `home.tsx` and `plug.tsx`. Looks: the owner's phone drawings. The three desktop drawings never came, so desktop follows the phone ones and the desktop look Partners has.

**Decided while building**

- The time to be there by is when the shop closes ("Held until 5 PM today"), not midnight when the hold ends.
- An open Partners app asks the server every 30 seconds only while one of its shops can be asked, else every 5 minutes.
- The list the shop gets has `askable`; a customer's hold has its shop's `country`, for the right money and phone rule.
- Alerts about a hold can't be switched off in Alert settings: they answer something the person asked.
- Parts turned off in Settings: no **Ask to hold**; My holds still works.
- The shop's hours must close later the same day than they open. A shop open past midnight can't be asked after midnight.

**Scenarios (§16.7): 33 of 35 pass.** Not run in full: 31 (tried with 10,000 parts and 10,000 asks, not 100,000 parts) and 32 (the suspended mark comes with Roam Plug Admin). A real email and a real phone alert can't be sent from the test copy.

| Check | Result |
|---|---|
| Hold screens on a phone: `e2e/plugstock-holds.spec.ts` | 37 of 37 (s34 on its own, with `HOLDS_ALONE=1`) |
| Hold screens on a small phone, tablet and desktop | 20 of 20 |
| Hold server checks: `pnpm check:plug:holds --slot=b` | 66 of 66 |
| Partners server checks, and two people at once | 1,105 of 1,105; all pass |
| Hold database checks | all pass |
| Roam Plug's other phone screens, repeated after the review | 72 of 72 |
| Partners' Home, Holds, Sales and offline screens, repeated after the review | 121 of 121 |

**The review found 9 faults, all fixed.** The main ones: a yes in the last seconds could show as "The shop didn't answer"; Ask to hold still showed with Parts turned off; a shop computer with a wrong clock hid asks; with two shops, an ask at the other one wasn't announced.

**When running the checks:** hold checks that set their own hours can fail from 11:30 PM to midnight in Jamaica, because asking stops 30 minutes before a shop closes.
