# Store stock in Roam Plug: plan

## Where we stopped

- **START HERE: slice 1, "Find it in a shop", is LIVE since 24 Dec 2026 (DeekiiiiiiiT/Goride#209), together with Partners slice 11 (swaps and the 12-month clean-up).** Results in §13. No shop shows yet: live has no approved store with stock. When the first real store is ready: try Call, WhatsApp and "near me" on a real phone before its shop is checked. Next to plan: slice 2 (shop photos, and results for the store). Nothing else is waiting to go live.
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
| **2. Photos and results (P1)** | Shops' own photos, each checked by Roam first. For the store: how many people looked, called, messaged or asked for directions this week, and what people searched for that nobody had | Planned just before it's built |
| **3. Ask the shop to hold it (P1)** | A signed-in customer asks; the shop says yes or no; a yes becomes a normal hold | Planned just before it's built |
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
