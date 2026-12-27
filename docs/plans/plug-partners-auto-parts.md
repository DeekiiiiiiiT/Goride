# Roam Plug Partners — Auto Parts: plan

## Where we stopped

- **START HERE (26 Dec 2026): the revamp is live. We're still building: nothing waits for a real store. Partners Admin becomes part of one Roam Plug Admin. What comes next is in [plug-admin.md](plug-admin.md) §12, which replaces the "Next, in this order" below.**
- **25 Dec 2026: auto parts is built and live. Waiting for two things: the owner's Roam Plug revamp (another session), then the first real store.**

  | Part | State |
  |---|---|
  | Partners, slices 1 to 11 | All built and live at https://partners.roamplug.app, except putting the phone app in the store |
  | Store stock in Roam Plug, slices 1 and 2 (find it in a shop; photos and results) | Live, 24 and 25 Dec 2026 (DeekiiiiiiiT/Goride#209, #213) |
  | Store stock slice 3 (ask a shop to hold a part) | Planned in [plug-store-stock.md](plug-store-stock.md) §16, not built. Must be fitted to the revamp first: §16.9 there |
  | Phone app in the Play Store | Paused by the owner. Don't raise it until they do |
  | Real stores | None approved on live, no stock |
  | Mechanics, Facilities, Online vehicle services | "Coming soon" in the app. Not planned |
  | Customers paying in the app | Not planned |

  **Next, in this order:** 1) check that the revamp didn't break what stores and customers use here (shops on the map, the part's and shop's pages, photos, Call, WhatsApp, Directions, the weekly counts, "nobody had it"); 2) the first real store: sign up, approve, load its stock, check its shop and photos; 3) try it on a real phone with that store: Call, WhatsApp, "near me", scanning, photos; 4) slice 3, on the owner's yes.

  **Every day once a store is in:** someone at Roam checks new photos at partners.roamplug.app/admin.
- **Earlier note (24 Dec 2026): the owner paused the Play Store. Do not bring it up again until they do; it picks up at §16.25, step 1. The Android file stays in the release folder, not uploaded. Slice 11 (swaps and the 12-month clean-up) and store stock in Roam Plug ([plug-store-stock.md](plug-store-stock.md)) are LIVE since 24 Dec 2026 (DeekiiiiiiiT/Goride#209). Roam Plug fixes went LIVE after that (#210, #212). For what comes next, start at the top of [plug-store-stock.md](plug-store-stock.md).** Slices 1 to 11 are live except the Android app itself.
- **22 Dec 2026: LIVE at https://partners.roamplug.app (PRs 179 and 180).** The owner tested Google sign-in, joining, a real invite email, accepting it and the password reset on live: all work. The invite page signs people in directly since PR 183 (A4). Test Store is closed. What was built is in §14; the calls as built are in §9.
- **P1 slice 1, Scan and receipt: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and what's left are in §16.5. No database or server change.
- **P1 slice 2, Sales report and downloads: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and go-live steps are in §16.7. It adds one database file (`20261222230038_partners_sales_report.sql`) and changes the `partners` server function.
- **P1 slice 3, Time to reorder: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and go-live steps are in §16.9. It adds one database file (`20261222234943_partners_reorder.sql`) and changes the `partners` server function.
- **P1 slice 4, Labels and shelf count: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and go-live steps are in §16.11. It adds one database file (`20261223004755_partners_labels_count.sql`) and changes the `partners` server function.
- **P1 slice 5, Bulk price change: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and go-live steps are in §16.13. It adds one database file (`20261223014354_partners_bulk_prices.sql`) and changes the `partners` server function.
- **P1 slice 6, Hold a part: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and go-live steps are in §16.15. It adds one database file (`20261223022544_partners_holds.sql`) and changes the `partners` server function.
- **P1 slice 7, Item photos: built 22 Dec 2026, LIVE 23 Dec 2026 (PR 189).** Results and go-live steps are in §16.17. It adds one database file (`20261223030735_partners_photos.sql`) and changes the `partners` server function.
- **P1 slices 8 (Offline sales) and 9 (Ask Roam): LIVE 23 Dec 2026 (PR 189).** 
- **P1 slice 10, Android app and push: built 23 Dec 2026. Database, server, website and privacy page LIVE 23 Dec 2026 (PRs 190 and 191); the Android app is not in the Play Store yet (§16.25).** It runs on a real phone, real alerts included. Plan in §16.23, results and what is left in §16.24. Slice 11 is in §16.26 and §16.27.
- **Drawings (checked 22 Dec 2026).** Phone 76 of 76 drawn, desktop 68 of 68 (slice 11's two, with Dominion's two, in §16.26, slice 1's four are in §16.3, slice 2's four in §16.6, slice 3's six in §16.8, slice 4's eight in §16.10, slice 5's four in §16.12, slice 6's four in §16.14, slice 7's three in §16.16, slice 9's five in §16.18 with Dominion's two, slice 8's four in §16.20; before them, web Screen 35 "Join, step 2: Your shop" drawn and built 22 Dec: Stitch project 9179282005204682940, screen 4de89a179ebf4e32a25e2dcf3d7c9fbf). The checklist with every fix is in §15. The theme file itself is in the factory repo (libraries/design/themes/holo-parts-vault.json + README row), also uncommitted.

- **22 Dec 2026, Rev 3:** checked the feature lists of InvenTree, AutoTraQ and Odoo (its stock, buying and shop-counter sections only) against this plan. The owner said to add what was missing.
  - **5 added to P0:** shelf spot, several parts in one sale, cost price, faulty parts kept apart, genuine or aftermarket.
  - **8 added to P1** (§3).
  - Two new screens, D13 and D14. Both, and the new Sell list, are built from parts already drawn (§15.3): no new drawings needed.
- **22 Dec 2026, Rev 2:**
  - DSH second opinion ([plug-partners-auto-parts-review.md](plug-partners-auto-parts-review.md)): 26 findings. Claude re-checked the key ones on live data and in code.
  - 23 were taken as written, 3 were taken in part. They're listed at the end of §11.
- **Rev 1 (22 Dec):** first plan.
- Size: **Full** (a new app with sign-in, permissions and business data).
- **Theme chosen (22 Dec):** Holo Parts Vault (futuristic parts vault, cyan + violet on deep navy, an icon per part type). Recorded in the app pack Look. Theme check passed.
- **Design prompts written (22 Dec):** [web](../stitch/plug-partners-auto-parts-web-prompt.txt) 60 screens, [phone](../stitch/plug-partners-auto-parts-phone-prompt.txt) 63 screens (phone adds the More menu and a Suspend sheet).
- **Next:**
  1. Slice 1 goes live on the owner's yes, then done tests 9 and 10 (a real Android phone and a real iPhone).
  2. Slice 2 goes live on the owner's yes, in the order in §16.7.
  3. Slices 3 to 9 are built too and go live the same way: orders in §16.9, §16.11, §16.13, §16.15, §16.17, §16.18 and §16.20. Left to build: 10 Android app and push, 11 Swaps and cleanup.
- Read this section first after any break. Never work from a chat summary.

---

## 1. Goal

**A parts store owner puts their whole stock into Roam and keeps the counts right with one tap per sale or delivery.**

- **Who it's for:** owners and counter staff of auto parts stores in Jamaica, plus Roam staff who check the stores and see all stock in one place.
- **What it removes:** stores keep stock in their heads, on paper or in old stock lists, so nobody (the store, Roam, or later the customer) knows what is on the shelf.
- **How we know it worked:**
  - A test store loads 500 items from its stock list in under 10 minutes.
  - Selling one item found by search takes 3 taps from Home.
  - Roam Plug Admin answers "who has front brake pads for a Toyota Roomy?" in one search.

**The big picture** (from the ecosystem diagram): Roam Plug Partners is **one app with one login per business**. Each business turns on the sections it needs. This plan builds the shared partner base plus **Auto Parts**. The other sections (**Mechanics, Facilities, Online motor vehicle services**) are shown as **Coming soon**.

**Not touched by this plan:** Roam Plug, Roam Fleet, Driver, and Dominion's screens. Connecting stock to Roam Plug (customers see and buy) is the **next** plan.

## 2. Today

- **No partner app exists.** Nothing in `apps/` serves businesses that sell to Roam users.
- **What we reuse (checked live, read-only, 22 Dec):**

| What | Where | Used for |
|---|---|---|
| **The parts catalogue.** A part is a `part_master` row (174 rows: **49 confirmed**, 125 pending), with name, manufacturer, factory part number (`oem_part_number`, `oem_part_number_norm`) and `catalog_decision`. Parts that swap for each other share a `part_interchange_group` (172 groups). Extra factory numbers are in `part_oe_reference`. | `public.part_master`, `public.part_interchange_group`, `public.part_oe_reference` | A store item links to **one exact `part_master` row**. Its name, brand and number come from that row. |
| **Which cars a part fits.** Fitment covers **63 car versions** out of 3,180. | `public.part_listing` (+ `part_listing_exclusion`), read through `public.parts_for_vehicle(p_catalog_id, p_component_id, p_vehicle_year)` (latest: `20261106121400_parts_for_vehicle_audit_gaps.sql`) | "Fits these cars" and "Pick a car → part". The older `interchange_fitment_rule` table is not used. |
| Car list (make → model → year → version) | `public.vehicle_catalog` | The car picker, limited to versions that have listed parts |
| Places on the Plug map: 218 places, 230 attached facilities; a `parts_store` place type exists | `places.place`, `places.place_facility`, `places.place_type` | **Next plan.** Each store location becomes a `parts_store` place. This plan only saves the pin. |
| One sign-in for all Roam apps | Supabase auth, `packages/auth-client` | Partner accounts |
| Roam staff roles: `platform_owner`, `superadmin`, `platform_support`, `platform_analyst` | `packages/auth-client/src/dominionPermissions.ts`, `productAdminRoles.ts` | Who opens Roam Plug Admin |
| Staff second sign-in step (MFA) | `apps/admin/src/components/auth/StaffMfaStep.tsx`, used by `AdminPortal.tsx` (holds until `aal2`) | The same step guards Roam Plug Admin |
| Plug's own sign-in module (PKCE, email + password, Google, Apple behind a switch) | `apps/plug/src/authClient.ts`, `signInOrder.ts` | The pattern for the Partners app's sign-in |
| Account deletion | `platform.account_deletion_check`, `platform.delete_own_account` (`20261215112915_delete_own_account.sql`) | Extended to know about partner memberships |
| Direct email sender (Resend / SMTP) | `supabase/functions/delivery/admin/merchantAdminShared.ts` → `sendNotificationEmail` | Mirrored into the `partners` function for invite emails |
| Plug's sign-in lesson | Memory: Plug Rev 26 | Access comes from a **membership row**, never from a user role. Accounts that already use other Roam apps got locked out by a role check. |
| File storage | Cloudflare R2 | Item photos (P1) |

- **Not reused, on purpose:** Fleet inventory (`fleet.*` kit and stock tables) is a fleet's own car kit, with Fleet's company rules and FIFO costs. Store stock for sale is a different job with different owners.
- **Ideas borrowed (no code), from the 22 Dec repo review:**
  - From InvenTree: every change is a recorded move; stock per location; low-stock levels; barcodes; where a part sits; cost price; faulty stock kept out of the count for sale.
  - From AutoTraQ: part condition (new / used / rebuilt); genuine or aftermarket; cost price.
  - From Odoo's shop counter: several parts in one sale.
  - Not wanted: assembly tools, courier links, restaurant features, staff asking permission to take parts, sign-in by barcode.

## 3. Scope

**Core loop:** the store adds an item (linked to a catalogue part when one exists) → receives stock → sells over the counter → the count is always right → Roam staff can see it.

| | What |
|---|---|
| **P0 (this build)** | Account and sign-up. Business, locations and staff, including owner hand-over. Sections page: Auto Parts on, the other 3 Coming soon. Stock items, linked to confirmed catalogue parts where possible. Receive, sell, customer return, transfer between locations, correct and undo, all as recorded moves. **Several parts in one sale. Shelf spot, genuine or aftermarket, and cost price (owners and managers only) on each item. Faulty returns kept apart from stock for sale.** Low and out-of-stock filters. Spreadsheet upload. Barcode lookup by typing or a USB scanner. Roam Plug Admin with the MFA step: approve, suspend and reopen businesses, search stock across all stores, link unlinked items, action log. Every loading, empty, error, offline, pending, suspended and closed state. Desktop and phone layouts. |
| **P1 (planned in §16)** | Phone-camera barcode scan and printable labels. Item photos. Moves export (CSV). Bulk price change (phone Select mode). Low-stock push or email. Offline queue for sales. "Ask Roam to add this part" sent to Dominion's part-request queue, without the store's name. Data cleanup 12 months after a business closes. Android store build. **Added in Rev 3:** (1) sales and profit reports, best sellers, parts that aren't selling; (2) full shelf count, part by part; (3) "Time to reorder" list; (4) supplier list, and who each part came from; (5) hold a part for a customer; (6) printed or WhatsApp receipt; (7) "This one fits too" swaps, only after each fitment group is checked (sharing a group doesn't prove two parts can replace each other); (8) download the full stock list. |
| **Later (own plans)** | Roam Plug shows "in stock near you" and customers buy (orders, payments, commission, payouts). Roam Fleet buys from stores. Mechanics. Facilities. Online motor vehicle services. **Catalogue growth** in Dominion (today 63 car versions and 49 confirmed parts). Links to stores' own till systems. If stores ask: supplier orders, quotes, customer credit, discounts, warranty and serial numbers, selling by the litre or pair. |

**Out of scope (this build will not):**
- Take money. There are no payments, Roam commission or payouts. A store's counter sale is the store's own money and never Roam income.
- Show anything to customers.
- Change Roam Plug, Roam Fleet, Driver, or Dominion's screens or catalogue data.
- Purchase orders to suppliers, supplier lists (P1), profit reports (P1; this build only saves the cost), accounting, or stock "in transit".

## 4. Users and permissions

**Who:**
- **Partner owner:** a business can have several owners.
- **Partner manager.**
- **Partner staff:** counter.
- **Roam staff** (`platform_owner`, `superadmin`, `platform_support`): full Roam Plug Admin.
- **Roam analyst** (`platform_analyst`): Roam Plug Admin, read-only.
- **Signed out:** anyone else.

**How access works:**
- A person belongs to a business through a **membership** row, never a user role.
- One account can be in several businesses and can also use other Roam apps.
- Every Roam Plug Admin screen and call requires the **second sign-in step** (`aal2`). Without it, the server answers 403 "MFA required".

**Access matrix** (enforced in the server function; the tables have no direct access at all):

| Action | Signed out | Other business | Staff | Manager | Owner | Roam staff | Roam analyst |
|---|---|---|---|---|---|---|---|
| See own stock and moves | no | no | yes | yes | yes | yes, **without partner names or emails** | same as Roam staff |
| Sell, receive, customer return | no | no | yes | yes | yes | no | no |
| Transfer between locations | no | no | no | yes | yes | no | no |
| Add or edit item, price, low-stock level; archive | no | no | no | yes | yes | no | no |
| Correct a count; undo a move or a sale; sort out faulty parts | no | no | no | yes | yes | no | no |
| See or enter a cost price | no | no | no | yes | yes | no | no |
| Spreadsheet upload | no | no | no | yes | yes | no | no |
| Locations: add, edit, close | no | no | no | no | yes | no | no |
| Staff: invite, change role (incl. make owner), remove | no | no | no | no | yes | no | no |
| Business details; close the business | no | no | no | no | yes | no | no |
| Approve, suspend, reopen a business | no | no | no | no | no | yes | no |
| Link an item to a catalogue part | no | no | no | yes | yes | yes | no |
| Stock search across all stores; action log | no | no | no | no | no | yes | yes |

- Every refusal is checked on the server. A hidden button alone is not enough.
- **Cost price is private to the business's owners and managers.** For staff and for Roam, the server leaves it out of every answer. The screen doesn't just hide it.
- **Another business's ids return 404**, so nobody learns the record exists.

## 5. Rules

1. **Counts only change through moves.**
   - The kinds of move are: received, sold, returned (by a customer), transfer out / transfer in, correction, faulty out, faulty fixed, and undo.
   - A move is never edited or deleted.
   - A mistake is fixed with an **undo**: a new move that reverses the old one and points at it, with a reason.
   - A move can be undone once.
   - **An undo can't be undone.** Record the right move instead.
   - **A transfer is undone as a pair** (both sides together). So is a "faulty fixed" move.
   - **A sold line with a return against it can't be undone** until that return is undone. Otherwise the part would be put back twice.
2. **No negative stock.** A sale, transfer or undo that would take a count below 0 is refused with: "Only 2 in stock. Record the delivery first, or correct the count."
3. **Correct count:**
   - It asks for the real count on the shelf plus a reason (Counted the shelf / Damaged / Lost / Other + note).
   - The sheet sends the count it showed. If the stock changed meanwhile (for example a sale), nothing is saved and the person sees "Stock changed. It's now 4. Check the shelf again."
   - Otherwise one correction move records the difference.
4. **Transfer:**
   - Pick the item, the shop it leaves, the shop it goes to, and the quantity.
   - One action writes a paired transfer-out and transfer-in, linked together.
   - If the receiving shop has no matching item (same catalogue part or SKU, and same condition), the item is created there with the same details, price, cost and type.
5. **Price:**
   - The selling price is in J$ (two decimals, shown as J$4,500).
   - A sale saves the price it was sold at. Its default is the item's price, and staff can change it for that sale.
   - A customer return uses the price of the sale it came from, or the item's price.
   - Returns against one sold line can't add up to more than was sold on it: "Only 2 were sold. 1 is already returned."
   - Changing an item's price never changes past moves.
6. **Linking to the catalogue:**
   - An item links to one exact **confirmed** catalogue part (`part_master`, `catalog_decision = 'confirmed'`), or to none ("Not linked to cars yet").
   - Name, brand and part number are filled in from the part and can be edited.
   - "Fits these cars" is read live through `parts_for_vehicle`.
   - The car picker lists only car versions with listed parts. Others show "No parts listed for this car yet. Search by name or number."
   - If a part is removed from the catalogue or stops being confirmed, the item stays and becomes unlinked. Store stock is never deleted or changed by catalogue work.
7. **Nothing is added twice.**
   - Within one location, the store's SKU is unique, and so is a barcode. Adding a duplicate opens the existing item.
   - Every create, send and state-changing action carries a request key, so a retry returns the first result (§9).
8. **Low stock:** each item can have a low-stock level. "Low" means 0 < count ≤ level. "Out" means count = 0.
9. **Business status:**
   - **Waiting for check** (after sign-up): the whole app works. A banner says "Roam is checking your business."
   - **Approved:** works normally.
   - **Suspended:** read-only, with a banner showing Roam's reason. The server refuses writes (423). **Except:** owners can still remove people, change roles and revoke or resend invites, so a bad account can be cut off.
   - **Closed** (by an owner, after typing the name): partner members can't open it. Roam staff can still view it, and can reopen it with a reason. Data is kept (P1 adds cleanup after 12 months).
10. **Sections:** Auto Parts is on for every new business. Mechanics, Facilities and Online motor vehicle services show as **Coming soon** and can't be turned on.
11. **Staff:**
    - An invite is an email link that works for 7 days.
    - It can only be accepted by a signed-in account whose **verified** email matches the invite email (ignoring capitals).
    - Owners can make another active member an owner.
    - Every business keeps at least one owner. The last owner can't be removed, demoted, or delete their account.
    - Removing a person ends their access on their next action.
12. **Upload:**
    - The same file loaded twice **at the same location** adds nothing the second time. Another location is a new upload.
    - Rows with errors are skipped and listed; good rows still load.
    - Loading is one database transaction: all good rows or nothing.
13. **Time:** all dates are shown in America/Jamaica time, like "Sat 19 Dec 2026, 3:40 pm". "This week" means Mon 00:00 – Sun 23:59.
14. **One sale, many parts:**
    - A sale has 1 to 50 parts, all from one shop. Adding a part already in the list raises its quantity.
    - All or nothing: if one part is short, nothing is sold, and each short part says "Only 2 in stock".
    - The total is the sum of quantity × price, worked out from the sold moves and never stored.
    - A manager can undo one part of a sale or the whole sale. Undoing the whole sale skips parts already undone, and is refused while any part has a return against it.
15. **Cost price** (optional, J$, what the store paid for one):
    - Each item keeps its latest cost. Owners and managers set it on the item, in the upload, or when receiving. A new cost replaces the old one; it isn't averaged.
    - Every move saves the item's cost at that moment. A customer return uses the cost saved on its sale. No cost → left empty, never 0.
    - Changing the cost never changes past moves.
    - Staff can still receive stock; they just don't see the cost box.
16. **Faulty parts:**
    - Each item has two counts: **for sale** and **faulty**. Only "for sale" can be sold or transferred, and only it counts for Low, Out and Find stock.
    - A customer return asks "Can it be sold again?" Yes → for sale. No → faulty. The reason "Faulty" starts on No.
    - A manager sorts out faulty parts: **Sent back to supplier**, **Thrown away** (both take them out), or **Fixed, sell it again** (moves them to "for sale").
    - Faulty can't go below 0 either.
17. **Shelf spot and type:**
    - Shelf spot is optional free text, up to 40 letters ("Aisle 3, Bin 12"). A transfer never copies it, because the other shop has its own shelves.
    - Type is Genuine, Aftermarket, or not set. The app never guesses it.
18. **Words:** plain words, no codes on screen except the store's own SKU and part numbers. Money is always **J$**.

## 6. Screens

**Devices:** desktop 1440 and phone 390, each with its own layout. Tablets use the desktop layout. On phone the app uses phone parts:
- bottom bar: Home, Stock, Sell, Moves, More;
- one main button, with the rest behind ⋯;
- search plus a filter sheet;
- cards instead of tables;
- bottom sheets for actions;
- full-screen form steps with a sticky bottom button.

**Shared states** (one set for the whole app, drawn once per device):
- S1 Loading;
- S2 Empty;
- S3 Couldn't load (Try again);
- S4 No match (Clear search);
- S5 Offline ("You're offline. Sales and changes need a connection." All save buttons off.);
- S6 No access ("This page is for owners" / "Roam staff only");
- banners: B1 Waiting for check; B2 Suspended (Roam's reason); B3 Closed ("This business is closed").

### A. Account

| # | Screen | Every field, button and state |
|---|---|---|
| A1 | **Sign in** | The device's own option first: Google on Android/Windows, Apple on iPhone (behind its switch), both on Mac. The others sit under "More ways to sign in" (the owner's Plug rule; this includes the "This email signs in with Google" hint, kept on purpose to avoid duplicate accounts). Email + password. **One failure message: "Email or password is wrong."** "Forgot password" opens A3. "Create an account" opens A2. |
| A2 | **Create account** | Name, email, password (rules shown), Create. Or Google / Apple. Then B1, or A4 when they came from an invite link. |
| A3 | **Reset password** | Email → always "If that email has an account, we sent a link." The link opens a new-password page → signed in. |
| A4 | **Accept invite** (from the email link) | "<Business> invited <email> as Staff". **Accept** works only when the signed-in account's verified email matches; otherwise "Sign in as <email> to accept", with **Switch account**. Signed out, it offers **Continue with Google** (the invited email suggested), **Use a password** and **Create an account** (changed 22 Dec after the owner's live test). Decline → back to where they were. Expired or used invite → "Ask the owner for a new invite". |
| A5 | **My account** (More) | Name (edit), email, sign-in method, **Sign out**, **Delete my account** (confirm). Refused while the person is the last owner of a business: "Make someone else owner first, or close the business". |
| A6 | **Businesses** sheet (top of More; always available) | The person's businesses with role and status. Tap switches; the current one is ticked. **Add a business** opens B1. |

### B. Join (first sign-up or "Add a business"), full-screen steps with a sticky button; the draft is kept until Finish

| # | Screen | Every field and button |
|---|---|---|
| B1 | **Your business** | Business name, phone, email (prefilled), parish (list). Next. |
| B2 | **Your shop** (first location) | Location name (prefilled "Main shop"), address, parish, phone, opening hours (Mon–Sun, open/closed/times; "Same every weekday" switch), map pin ("Use my location" or drag the pin). Back, Next. |
| B3 | **Your sections** | **Auto parts** card (on). Mechanics, Facilities, Online motor vehicle services: **Coming soon** cards, nothing to tick. Back, **Finish**. |
| B4 | **You're in** | "Roam is checking your business. You can set up your stock now." **Load a stock list**, **Add your first item**. Then Home with banner B1. |

### C. Home (Auto Parts)

| # | Screen | Content and buttons |
|---|---|---|
| C1 | **Home** | Location picker (when 2+ locations). 4 tiles that open Stock with that filter: Items, Low stock, Out of stock, Not linked to cars. Search box (name, part number, SKU or barcode; a USB scanner types into it): **each result has a Sell button** (opens D6 with that item, qty 1); tapping the row opens D2; an exact barcode/SKU match opens D2 straight away. Quick actions: **Sell** (main), **Receive**, **Add item**, ⋯ → Return, Transfer, Upload. "Recent moves" (last 10; tap → item). Empty: S2 "No stock yet" with Upload / Add item. |

### D. Stock

| # | Screen | Content and buttons |
|---|---|---|
| D1 | **Stock list** | Search; filters (sheet on phone): Low, Out, Not linked, Faulty, Condition, Genuine / Aftermarket, Location, Archived; sort (Name, Count, Recently changed). Desktop table: name, part number, condition, shelf spot, count, price, fits (car count). Phone cards show the shelf spot under the name. Phone cards. Row tap → D2. **Add item**. States S1–S5. |
| D2 | **Item** | Name, brand, part number, SKU, barcode, condition, genuine or aftermarket, price J$, cost J$ (manager+), count for sale (big), **shelf spot** (next to the count), low-stock level, location. When any are faulty: "2 faulty" + **Sort out** (manager+, opens D13). **Fits these cars** (grouped make → model → years) or "Not linked to cars yet" + **Link to a part** (manager+). **Moves** for this item (newest first, paged). Buttons: **Sell** (main), **Receive**, ⋯ → Return, Transfer (manager+), Correct count (manager+), Edit (manager+), Archive / Restore (manager+). |
| D3 | **Add / edit item**: step 1 **Which part is it?** | Search confirmed catalogue parts by name or part number, or **Pick a car** (make → model → year → version; only versions with listed parts) → part area → part. Results show plain name, maker, part number. **Not in the list** → continue unlinked. Edit mode can change or remove the link. |
| D4 | Step 2 **Details** | Name, brand, part number (prefilled from the part, editable), condition (New / Used / Rebuilt), price J$, genuine or aftermarket (two chips, neither picked at first), cost J$ (optional, (i): "Only owners and managers see this"), shelf spot (optional), SKU (blank → made for you), barcode (type or USB scanner), low-stock level. Duplicate SKU or barcode → "Already in your stock" + **Open it**. |
| D5 | Step 3 **How many do you have?** (add only) | Count now (0 allowed) → saved as the first "received" move. **Save** → D2. |
| D6 | **Sell** sheet | A list of parts. Each line: name, shelf spot, quantity (stepper, starts at 1), price each (prefilled), line total, Remove. **Add another part** (search or scan; when opened from the Sell button it starts on the search). Sale total, note (optional). **Record sale** → one part: "Sold 2 · 5 left"; more: "Sold 3 parts · J$14,500". A short part shows "Only 2 in stock" on its own line and nothing is sold (rule 14). Closing keeps the list; **Clear list** empties it. |
| D7 | **Receive** sheet | Item search (from Home), quantity, cost each (manager+, prefilled with the latest cost), note (supplier / invoice). Shows the shelf spot, so staff know where it goes. **Record delivery**. |
| D8 | **Correct count** sheet (manager+) | Current count shown, real count, reason (list + note). **Save count**. Stock changed meanwhile → the rule 3 message with the new count; nothing saved. |
| D9 | **Undo this move** confirm (manager+, from a move row ⋯) | Shows the move (a transfer shows both sides); reason required; **Undo move** (red outline). Not offered on undo rows; an undone move shows "Undone on …" with no button. |
| D10 | **Archive item** confirm | "It leaves your stock list. History is kept." Refused while anything is left, for sale or faulty: "Sell, correct or move the stock first." Restore from the Archived filter. |
| D11 | **Customer return** sheet | Item, quantity, the sale it came from (optional list of this item's recent sales; sets the price), reason (Wrong part / Not needed / Faulty / Other), **Can it be sold again?** (Yes / No; Faulty starts on No). **Record return** → "Back in stock · 5 for sale" or "Kept apart as faulty". |
| D12 | **Transfer** sheet (manager+, needs 2+ locations) | Item, from shop (current), to shop, quantity (max = count). **Move stock** → "Moved 3 to Spanish Town". |
| D13 | **Sort out faulty parts** sheet (manager+) | "2 faulty", quantity (max = faulty count), what happened (Sent back to supplier / Thrown away / Fixed, sell it again), note (optional). **Save**. |
| D14 | **Sale** sheet (from a sold row in Moves or on an item) | When, who, shop, note, each part with quantity, price and line total, sale total. Parts undone or returned say so. **Undo sale** (manager+, red outline, asks for a reason); not offered when rule 14 refuses it, with the reason shown. |

### E. Moves

| # | Screen | Content and buttons |
|---|---|---|
| E1 | **Moves** | All moves for the business. Filters: kind, date range (default this week), person, location, item search. Row: when, item, kind, ±qty, price (sales and returns), who, location (transfers show from → to). A sold row that belongs to a bigger sale says "1 of 3 parts". Tapping a sold row opens D14. ⋯ → **See sale** (sold rows), Undo (manager+, rule 1; one part only). Load more. |

### F. Upload (manager+)

The file is read **on the device**. Only its rows go to the server, in pages of 500 (§9).

| # | Screen | Content and buttons |
|---|---|---|
| F1 | **Load a stock list** | Location; **Download our template** (CSV: name, brand, part number, condition, price, count, SKU, barcode, low-stock level, shelf spot, genuine or aftermarket, cost); choose file (CSV or Excel, at most 5,000 rows). (i) tip: "Check that Excel didn't change numbers into dates." |
| F2 | **Match your columns** | Each of our fields → a dropdown of the file's columns, guessed from the header name. Name and count are required. An empty cell never wipes what the item already has. The draft is kept. Back, Next. |
| F3 | **Check before loading** | Progress while rows are sent and checked ("Checking 2,000 of 4,800"). Then counts: new items, updates to existing items (same SKU or barcode), rows with problems (row number + reason, e.g. "Price isn't a number", "Looks like a date"), items matched to confirmed catalogue parts by maker + part number (untick any). Back, **Load N items**. |
| F4 | **Done** | "Loaded 480 items. 20 rows skipped." **Download skipped rows**; **Go to stock**. Failure → "Nothing was loaded. Try again." with **Try again**. |
| F5 | **Past uploads** | When, location, file name, who, loaded/skipped. The same file at the same location → "You already loaded this file here on Sat 19 Dec". |

### G. Business (More menu)

| # | Screen | Content and buttons |
|---|---|---|
| G1 | **Business** (owners edit; others view) | Name, phone, email, parish, status badge (Waiting for check / Approved / Suspended with reason). **Save**. ⋯ → **Close business** (type the name to confirm). |
| G2 | **Locations** | Name, parish, item count. **Add location** (owner). Tap → G3. |
| G3 | **Location** form | Same fields as B2. Save. ⋯ → Close location (refused while any stock, for sale or faulty, is left). |
| G4 | **Staff** | Name, email, role, status (Invited / Active). **Invite** (owner). Row ⋯ → Change role, Remove, Resend / Revoke invite. |
| G5 | **Invite** sheet | Email, role (Manager / Staff, (i) explains each). **Send invite**. |
| G6 | **Change role / Remove** sheet | Owner / Manager / Staff. Choosing **Owner** asks "Make <name> an owner? They can do everything you can." Remove (confirm). The last owner is protected (rule 11). |
| G7 | **Sections** | Auto Parts: On. Mechanics / Facilities / Online motor vehicle services: **Coming soon** cards. |

### H. Roam Plug Admin (Roam staff and analysts, route `/admin`, desktop-first with phone layouts)

| # | Screen | Content and buttons |
|---|---|---|
| H0 | **Second sign-in step** | The existing `StaffMfaStep` (set up or enter the code). Shown until the session is `aal2`. |
| H1 | **Businesses** | Tabs: Waiting for check, Approved, Suspended, Closed (with counts). Search by name or parish. Row: name, parish, locations, items, signed-up date. → H2. |
| H2 | **Business** | Details, locations (with map pin), staff count (no names), sections, stock summary (items, low, out, not linked). Buttons (Roam staff only): **Approve** (Waiting), **Suspend** (reason required, shown to the business), **Reopen** (Suspended or Closed, reason required), **View stock** (H3 filtered). Every action goes into H5. |
| H3 | **Find stock** (all stores) | Search by part name or number, or pick a car (make → model → year → version) to see the parts that fit and who stocks them. Rows: part, genuine or aftermarket, store, location, parish, count for sale, price, last changed. Filters: parish, condition, genuine / aftermarket, in stock only. No partner staff names, no cost prices. |
| H4 | **Not linked to cars** | Unlinked items across stores (store, name, brand, part number). **Link to a part** (Roam staff): pick one exact confirmed catalogue part → preview the matching items **in that one business** (same maker + part number) with ticks → **Link N items**. Each link is logged separately. |
| H5 | **Action log** | Who (Roam staff), what (approve, suspend, reopen, link), which business or item, when, reason. Filter by person and date. |

**Count:** 44 screens (A6, B4, C1, D14, E1, F5, G7, H6) + 9 shared states and banners = **53 per device**. The drawings cover the first 51; D13 and D14 are built from drawn parts (§15.3).

## 7. State (what the screens keep)

- **One query cache**, keyed by business, location, item, filters and page.
- **After every write**, the server answers with the new count. The app then refreshes: Home summary, stock list, that item, moves, upload lists, and (for Roam staff) H1–H4.
- **Switching business, signing out, or losing membership** (a 403 "no longer a member") clears the whole cache and any drafts for that business.
- **Drafts kept on the device, per person,** until success or Cancel:
  - Join (B1–B3);
  - add item (D3–D5);
  - column matching (F2);
  - the Sell list (D6), one per shop, so changing shop never mixes parts.
- **Each form makes its request key when it opens** and reuses it on every retry until it succeeds.
- **Offline:** lists already loaded stay visible; nothing is queued (P1).

## 8. Data

New schema **`partners`**. All reads and writes go through the `partners` server function. The schema is on the API's list, like `places`, because that is how server functions reach the database here (finding 17). `anon` and `authenticated` have no access to the schema, its tables or its functions.
- Money is `numeric(12,2)` in J$. Times are `timestamptz`.
- Every table has `created_at`, `updated_at` (kept by a trigger) and `created_by`.

```mermaid
erDiagram
  business ||--o{ member : has
  business ||--o{ business_section : has
  business ||--o{ location : has
  business ||--o{ invite : sends
  location ||--o{ stock_item : holds
  stock_item ||--o{ stock_move : changes
  location ||--o{ sale : makes
  sale ||--|{ stock_move : "sold lines"
  stock_item }o--o| part_master : "linked to (confirmed part)"
  location ||--o{ upload_batch : loads
  upload_batch ||--o{ upload_row : has
```

| Table | Columns (key ones) | Rules in the database |
|---|---|---|
| `business` | id, name, phone, email, parish, status (`waiting`/`approved`/`suspended`/`closed`), status_reason, approved_at/by, closed_at/by | status CHECK; status_reason NOT NULL when suspended; closed_at NOT NULL when closed |
| `business_section` | business_id, section (`auto_parts`/`mechanics`/`facilities`/`online_services`), on | PK (business_id, section); the server refuses turning on anything but auto_parts |
| `member` | id, business_id, user_id, role (`owner`/`manager`/`staff`), status (`active`/`removed`), removed_at | UNIQUE (business_id, user_id); a trigger refuses removing or demoting the last active owner |
| `invite` | id, business_id, email, email_norm, role (`manager`/`staff`), token_hash, expires_at (7 days), accepted_at, accepted_by, revoked_at | one open invite per (business, email_norm) |
| `location` | id, business_id, name, address, parish, phone, hours jsonb, lat, lng, status (`open`/`closed`), **place_id text null → places.place** (filled by the next plan) | lat/lng inside Jamaica CHECK; closing refused while any stock, for sale or faulty, is left |
| `stock_item` | id, business_id, location_id, **part_master_id null → public.part_master ON DELETE SET NULL**, name, brand, part_number, part_number_norm, condition (`new`/`used`/`rebuilt`), part_type null (`genuine`/`aftermarket`), price_jmd, cost_jmd null, shelf_spot null, sku, barcode, low_stock_at, **on_hand** (for sale), **faulty_on_hand** (default 0), archived_at | UNIQUE (location_id, sku); UNIQUE (location_id, barcode) where barcode not null; on_hand ≥ 0; faulty_on_hand ≥ 0; price ≥ 0; cost ≥ 0 or null; shelf_spot at most 40 letters; business matches the location's |
| `sale` | id, business_id, location_id, note, created_by, created_at | append-only; no total column (worked out from its moves); business matches the location's |
| `stock_move` | id, business_id, location_id, stock_item_id, kind (`received`/`sold`/`returned`/`transfer_out`/`transfer_in`/`correction`/`faulty_out`/`faulty_fixed`/`undo`), **bucket** (`for_sale`/`faulty`, default `for_sale`), qty_change ≠ 0, unit_price_jmd, unit_cost_jmd null, reason, note, **sale_id**, pair_id, returns_move_id, undoes_move_id, upload_batch_id, created_by, created_at | append-only (a trigger refuses UPDATE/DELETE); sold → qty < 0, price NOT NULL, bucket `for_sale` and sale_id NOT NULL; sale_id only on sold rows, UNIQUE (sale_id, stock_item_id); faulty_out → bucket `faulty`, qty < 0; undo → undoes_move_id NOT NULL, **the target is not an undo** (trigger), UNIQUE (undoes_move_id); transfer and faulty_fixed rows come in pairs with one pair_id |
| `upload_batch` | id, business_id, location_id, file_name, file_fingerprint, status (`receiving`/`checked`/`loaded`/`failed`), rows_total, rows_loaded, rows_skipped, created_by | **UNIQUE (location_id, file_fingerprint) where status = 'loaded'** |
| `upload_row` | batch_id, row_no, raw jsonb, result (`new`/`updated`/`skipped`), problem, part_master_id, stock_item_id | PK (batch_id, row_no) |
| `request_log` | scope (`user:<id>` / `business:<id>` / `staff:<id>`), request_key, action, result jsonb, created_at | PK (scope, request_key); kept 7 days |
| `rate_count` | key, window_start, count | the shared limiter's counters (§9) |
| `admin_action` | id, actor_id, action, business_id, stock_item_id, part_master_id, reason, created_at | append-only |

**One fact, one place:** `stock_item.on_hand` and `faulty_on_hand` are kept copies for fast lists. The **moves win** (summed by bucket).
- They change only inside `partners.record_move()` / `record_sale()` / `sort_faulty()` / `undo_move()` / `undo_sale()` / `transfer()` / `load_upload()`, in the same transaction as the move.
- `partners.check_on_hand()` compares both with the sum of the moves, per business. It runs as a test, and as a nightly job in the next plan.

**Database functions** (called only by the server function):
- `record_move(item, kind, qty, price, reason, bucket, cost?, returns_move?, expected_on_hand?)` (received, returned, correction):
  - locks the item row;
  - applies rules 2 and 3 (expected count must match for corrections);
  - refuses returns above what was sold (rule 5);
  - inserts the move with the cost (rule 15) and updates the right count.
- `record_sale(location, lines[], note)`: one transaction. Locks the items in id order, so two sales can't block each other; checks every line; then writes the sale and one sold move per line, or nothing. A refusal lists every short line.
- `sort_faulty(item, qty, outcome, note)`: one `faulty_out` move, or a `faulty_fixed` pair (faulty down, for sale up).
- `undo_sale(sale, reason)`: undoes every line not yet undone, in one transaction (rule 14).
- `transfer(item, to_location, qty)`: one transaction, a paired move, creates the target item if needed (rule 4).
- `undo_move(move, reason)`: refuses undo targets and already-undone moves, and sold lines with a live return; reverses a pair together, in the same bucket.
- `load_upload(batch)`: one transaction over all accepted rows. 5,000 rows is well inside a single database call.
- `stock_summary(business, location)`: the Home tiles.
- `find_stock(query | car, filters, after, limit)`: H3, filtered and paged in the database.

**Indexes:**
- stock_item (business_id, location_id, archived_at), (part_master_id), (part_number_norm), (barcode);
- stock_move (business_id, created_at desc), (stock_item_id, created_at desc), (pair_id), (sale_id), (returns_move_id);
- sale (business_id, created_at desc);
- member (user_id);
- invite (email_norm).

**Account deletion:** extend `platform.account_deletion_check` to block while the person is the last active owner of any business. Extend `platform.delete_own_account` to:
- end the person's memberships and revoke their invites;
- blank their name and email where partner rows copy them;
- keep moves and admin actions (their `created_by` is then a deleted account's id);
- never delete a business or its moves.

**Test copy:** extend the seed with:
- 2 fake stores. One is approved, with 2 locations and about 40 items (some with a shelf spot, a cost and a type; one with 2 faulty; one sale of 3 parts), some linked to the confirmed fake Roomy parts in `testcopy_parts.sql`. The other is waiting.
- Logins `testpartner-owner`, `testpartner-manager`, `testpartner-staff`, `testpartner-other` (owner of the second store).
- Roam staff use `testdominion-owner` (with its test MFA). An analyst login is added: `testdominion-analyst`.

## 9. Server

One new edge function: **`partners`**.
- On every call it works out the caller from their token, then their membership and role. It never trusts a business id alone.
- `/admin/*` calls also require `aal2` and a Roam role. Analysts may only call GETs.
- Input is checked strictly; unknown fields are refused.
- Errors use one shape, `{ code, message, fieldErrors? }`, with status 400, 401, 403, 404, 409, 422, 423 (business suspended or closed) or 429 (with `Retry-After`).
- **Cost price is added to an answer only for an active owner or manager of that business.** It's never written to `request_log`, so a repeated request can't leak it.
- Lists are paged with a cursor (default 50, max 100).
- **Every create, send and state-changing call needs a `request_key`.** A repeat with the same key returns the first answer (`request_log`).

**As built (slice 2). Where this differs from the table below, this list wins:**
- Everything about one business is under `/partners/b/:business/…`. Locations are called `shops` and members `people`.
- The request key is the `Idempotency-Key` header. Three calls don't need one, because sending them again changes nothing more: a page of upload rows, checking an upload, and looking at an invite.
- `POST invites/look` was added: the invite page shows the business and the email before sign-in. The invite link is `https://partners.roamplug.app/invite#<token>` (`PARTNERS_APP_URL` changes the start of it).
- Uploads: `POST uploads` → `POST uploads/:id/rows` → `POST uploads/:id/check` → `GET uploads/:id` (preview, by result) → `POST uploads/:id/load`, with the row numbers whose suggested part was unticked. If a file repeats a part, the first row is used and the others are skipped with a reason, with or without SKUs.
- `GET home` gives the tiles. `GET stock/:id/fits` gives the cars separately, so the item page opens at once. It checks 80 cars at most and says when there are more. The stock list shows linked or not linked, not a car count.
- While suspended, removing people, changing roles, and resending or cancelling invites work. **New** invites are refused.
- A removed person gets 403 "You no longer have access to this business." Someone who was never in it gets 404.
- A closed business with no owner left can't be reopened (409).
- When the sign-in service doesn't answer, the server says 503 "Try again", not "signed out".
- An invite whose email didn't go out is still saved, and the answer says `emailSent: false`: the Staff screen must show "Not sent" and Resend.
- The server has no direct write access to any table: every change goes through a database function that checks who is asking.

| Call | Who | Does | Main errors |
|---|---|---|---|
| `GET me` | signed in | memberships, roles, business statuses, Roam role, MFA level | 401 |
| `POST join` | signed in | business + owner membership + first location + sections in one transaction | 422, 429 |
| `POST invites` / `POST invites/:id/resend` / `DELETE invites/:id` | owner | send / resend / revoke (also allowed while suspended) | 409, 429 |
| `POST invites/accept` | signed in | token valid + verified email matches → membership | 403 wrong email, 409 used/expired |
| `PATCH members/:id` / `DELETE members/:id` | owner | change role (incl. owner), remove (also allowed while suspended) | 409 last owner |
| `GET/POST/PATCH locations` | read: member; write: owner | | 409 stock > 0 on close |
| `PATCH business` / `POST business/close` | owner | | 423 |
| `GET stock` / `GET stock/:id` | member | item with fits (via `parts_for_vehicle` data) and a moves page | 404 |
| `POST stock` / `PATCH stock/:id` / `POST stock/:id/archive` / `restore` | manager+ | | 409 duplicate SKU/barcode (returns the existing id) |
| `POST sales` (1–50 lines) | staff+ | `record_sale` | 409 with every short line; 422; 423 |
| `GET sales/:id` / `POST sales/:id/undo` | read: member; undo: manager+ | the sale and its lines / `undo_sale` | 404; 409 already undone / has a return; 423 |
| `POST moves` (receive, return, correct) | staff+ (correct: manager+; a cost from staff is refused, 403) | `record_move` | 409 below zero / stock changed / more than was sold; 423 |
| `POST stock/:id/faulty` | manager+ | `sort_faulty` | 409 more than the faulty count; 423 |
| `POST transfers` | manager+ | `transfer` | 409 below zero; 423 |
| `POST moves/:id/undo` | manager+ | `undo_move` | 409 already undone / is an undo |
| `GET moves` | member | filters + cursor | |
| `GET catalogue/search`, `GET catalogue/cars…` | member | confirmed parts only; cars with listed parts only | |
| `POST uploads` → `POST uploads/:id/rows` (pages of 500) → `GET uploads/:id/preview` → `POST uploads/:id/load` / `GET uploads` | manager+ | rows checked per page; load = `load_upload` | 409 same file here; 413 over 5,000 rows |
| `GET admin/businesses`, `GET admin/businesses/:id`, `GET admin/stock`, `GET admin/unlinked`, `GET admin/log` | Roam staff + analyst, aal2 | no partner names or emails in any answer | 403 MFA required / not staff |
| `POST admin/businesses/:id/approve|suspend|reopen`, `POST admin/link` (one part, chosen items in one business) | Roam staff, aal2 | each writes `admin_action` | 403 |

**Limits** (one shared limiter, stored counts, 429 + `Retry-After`):

| What | Limit |
|---|---|
| Joins | 3 an hour per account |
| Invites | 10 an hour and 30 a day per business |
| Upload starts | 10 an hour and 30 a day per person |
| Other writes | 120 a minute per person |
| Cross-store searches (H3) | 60 a minute per staff member |
| Invite emails | 500 a day across the app |

**Email:** invites are sent directly by the `partners` function through a mirrored copy of the existing Resend/SMTP sender (`sendNotificationEmail`). The link carries the invite token; only its hash is stored. Supabase's own invite email is not used.

## 10. Edge cases

- **Two staff sell the last item at once:** the row lock lets one through; the other gets 409 "Only 0 in stock".
- **A manager's Correct count sheet is open while a sale happens:** 409 "Stock changed. It's now 4."
- **One part in a 3-part sale runs out while the list is open:** nothing is sold; that line shows "Only 0 in stock". Remove it and record the rest.
- **A part in a kept Sell list is archived or its price changes:** an archived part is marked "No longer in stock list" and must be removed. The price typed or shown in the list stays, and a new price is noted beside it.
- **A sale is undone after one of its parts came back:** refused, "Undo the return first."
- **A faulty return is undone after the part was sent back:** refused, because faulty would go below 0.
- **A manager becomes staff while signed in:** the next answer has no cost prices, and the app clears its saved copy.
- **Double tap or a retry after a timeout,** on any create or move: the same request key returns the first answer.
- **The same stock list loaded twice at one location:** "Already loaded here on …". At another location it loads normally.
- **An edited stock list loaded again:** rows update items by SKU or barcode. Count changes go through correction moves with the reason "Spreadsheet upload".
- **Dates where part numbers should be** (e.g. "1-Mar"): the row is flagged "Looks like a date" and skipped.
- **Upload interrupted partway through sending rows:** the batch stays `receiving`. Starting again with the same file reuses it; nothing is loaded until **Load**.
- **Invite forwarded to someone else:** they can't accept; "Sign in as <email> to accept".
- **Person removed while signed in:** their next call returns 403; the app clears that business and says "You no longer have access to <business>".
- **Business suspended mid-shift:** the next write returns 423, the banner appears, and the app is read-only (owners can still manage people).
- **Last owner tries to delete their account:** refused (A5).
- **Catalogue part removed, or no longer confirmed:** the item becomes unlinked and shows in H4.
- **Another business's item id in the address bar:** 404.
- **Roam staff session without the second step:** every admin call returns 403 "MFA required".
- **Large stores (10,000+ items):** paged lists; search runs in the database.

## 11. Done tests

Run on the test copy with the test logins. Never on live data.

1. A new person signs up (B1–B4) and lands on Home with the "Roam is checking" banner. The business, owner membership, location and Auto Parts section exist. Done again with an account that already has other Roam roles.
2. Mechanics, Facilities and Online services show "Coming soon" on B3 and G7, and the server refuses to turn them on.
3. The owner adds an item through Pick a car (Roomy → front brake pads → one exact confirmed part) with count 4. The item shows that part's maker and number and "Fits" the Roomy versions, and one "received +4" move exists.
4. A pending (not confirmed) catalogue part can't be found in D3. An item saved through "Not in the list" shows "Not linked to cars yet" and appears in H4.
5. Staff type a part name in Home search and tap **Sell** on the result, then **Record sale**: one sale of 1 is recorded in 3 taps, and the count goes 4 → 3 with the price saved.
6. Selling 4 when 3 are left is refused with "Only 3 in stock", and nothing changes.
7. The same sale sent twice with one request key makes one move.
8. With the Correct count sheet showing 3, another session sells 1. Saving 3 is refused with "Stock changed. It's now 2", and nothing changes.
9. The manager corrects the count to 5 with a reason, and one correction move of the difference exists.
10. The manager undoes the correction. Undoing it again is refused. Undoing the undo row is refused (no button, and the server says 409).
11. A customer return of 1 against the earlier sale adds 1 at the sale's price.
12. A transfer of 2 to the second shop writes a linked pair: the first shop goes down 2, the second goes up 2 (the item is created there if missing). Undoing it reverses both. A transfer above the count is refused.
13. Staff can't see Correct, Transfer, Edit, Archive, Upload, Staff or Locations, and the server refuses each one (403).
14. Typing a barcode or SKU into Home search (as a USB scanner does) opens that item.
15. A 500-row upload with 20 bad rows loads 480 items, lists the 20 with reasons, and offers the skipped-rows download.
16. Loading the same file again at the same location adds nothing and says when. Loading it at the second location works.
17. Re-uploading with changed counts updates items by SKU through correction moves.
18. A 5,000-row file sends, checks and loads without a timeout.
19. Low and Out filters and the Home tiles match the items' counts and levels.
20. The owner invites a manager. The link works once for the invited email; a different signed-in email can't accept; an expired or used link shows the right message.
21. The owner makes the manager an owner. The first owner can then leave. The last owner can't be removed, demoted, or delete their account.
22. A removed person's next action shows "You no longer have access", and their cached data is gone.
23. While suspended, every stock, item, location, upload and business write returns 423, but the owner can still remove a person and revoke an invite.
24. `testpartner-other` can't read or change the first store's items, moves, staff or uploads by any call or id (404).
25. A non-Roam account opening `/admin` gets S6, and every admin call returns 403. A Roam staff session without the second step gets H0, and the calls return 403 "MFA required".
26. The analyst can open H1–H5, but approve, suspend, reopen and link all return 403.
27. Roam staff approve the waiting store. The banner disappears for the store, and H5 shows the action.
28. Roam staff suspend with a reason (the store sees it) and reopen. A closed business can be viewed in H2 and reopened with a reason.
29. Find stock (H3) for Roomy front brake pads lists both stores' matching items with counts and prices. No partner staff name or email appears in any admin answer.
30. H4: linking one exact part to the previewed items in one business links only the ticked items, each logged separately.
31. Setting a catalogue part to pending, or deleting it, in the test copy leaves the store item in place, unlinked.
32. `check_on_hand()` reports 0 differences after tests 3–18.
33. Updating or deleting any `stock_move` row directly in SQL is refused.
34. Deleting a non-owner partner account ends their membership and keeps their past moves. The business and its moves remain.
35. Rate limits: the 11th invite in an hour and the 4th join in an hour return 429 with `Retry-After`.
36. Sign-in: wrong password and unknown email show the same message. Password reset gives the same answer for any email.
37. Every screen passes the look check at phone 393×852, tablet 820×1180 and desktop 1440×900: 48px touch targets on phone, no side-scroll, no link-looking buttons, every amount in J$.
38. Offline: S5 shows, save buttons are off, and lists already loaded stay.
39. Coming back: sign out, reopen, already signed in, Join closed halfway (reopens with fields kept), column matching closed halfway (kept), and switching business clears the old business's data.
40. A sale of 3 different parts records one sale with 3 sold moves. The three counts drop, and D14 shows the right total.
41. In a 3-part sale where one part is short, nothing is sold, and only that line says "Only N in stock".
42. Two people selling the same two parts in opposite order at the same moment both get an answer, with no lock error and no count below 0.
43. The manager undoes one part of a 3-part sale, then the whole sale: the other two go back and the first isn't added twice.
44. A sold line with a return can't be undone until the return is undone. Returning more than was sold is refused.
45. A return marked "can't be sold again" raises Faulty, not the count for sale. It can't be sold or transferred, and Find stock doesn't count it.
46. The manager sorts out faulty parts all three ways: sent back and thrown away lower Faulty; fixed moves one to the count for sale. Staff are refused (403).
47. Cost price: the manager sees and edits it. No answer to staff, Roam staff or the analyst contains it, including a repeated request key (checked in the raw server answers).
48. A sale saves the cost of that moment. Changing the item's cost later leaves that sale's cost as it was. An item with no cost saves an empty cost, not 0.
49. Shelf spot shows in the stock list, item page, Sell and Receive. A transfer to a shop without the item creates it with an empty shelf spot.
50. Genuine and Aftermarket filters work in Stock and Find stock; an item with neither shows no label.
51. An upload with shelf spot, type and cost saves them. Loading again with those cells empty keeps the old values.
52. A Sell list with 2 parts survives closing the sheet and reopening the app. Changing shop shows that shop's own list.
53. `check_on_hand()` reports 0 differences for both counts after tests 40–51.

## 12. Findings

Each finding has one fix.

1. **A new app needs addresses, sign-in links and test-copy slots.** Fix:
   - Folder `apps/partners`, served at `partners.roamplug.app`.
   - Test-copy ports 5184 / 5194 / 5204 for slots a / b / c, added to the testcopy scripts.
   - Its origins appended to `auth.additional_redirect_urls` and `docs/auth/SUPABASE_REDIRECT_CHECKLIST.md` (append only, per CLAUDE.md).
2. **New edge function folders are not deployed automatically** (fixed list in `.github/workflows/deploy-supabase-edge.yml`). Fix: add `partners` to the list in the same change that creates it.
3. **Plug's role-based gate locked out existing Roam accounts** (Plug Rev 26). Fix: access comes only from `partners.member`. Done test 1 runs with an account that has other roles.
4. **The catalogue is small: 63 car versions with parts, 49 confirmed parts** (DSH R-02, checked live). Most store items will start unlinked. Fix:
   - Unlinked items are normal (rule 6).
   - The upload suggests links by maker + part number.
   - Roam staff link from H4.
   - Stores never see wording about Roam's database coverage.
   - Catalogue growth is its own Dominion plan.
5. **Rev 1 linked items to the interchange group, which is not a part** (DSH R-01, checked live: groups have no maker or number; 3 groups hold several parts; Toyota and Daihatsu both use 04465-B1190). Fix: link to `part_master` with ON DELETE SET NULL, confirmed parts only.
6. **CLAUDE.md and the app pack list only 4 focus apps, and say real data lives only in Fleet, Driver and Dominion.** Fix: when `apps/partners` is created, add it to the focus-apps table in CLAUDE.md and the app pack, and add Partners to "Real data lives in".
7. **The Dominion parts revamp job** (`goride-dominion-parts-revamp`) is changing the catalogue screens. Fix: this plan only reads `part_master`, `part_listing` and `parts_for_vehicle`. Before the data layer, re-read their latest migrations on main.
8. **`partners.roamplug.app` needs its DNS and Vercel project** before going live. Fix: create them in Phase 10 with the release steps; until then previews run on the agreed local port.
9. **Roam staff would see every store without the second sign-in step** (DSH R-07, checked: Dominion holds until `aal2`). Fix: H0 + `aal2` on every admin call.
10. **Account deletion can't see partner tables** (DSH R-09, checked: no partner references in `20261215112915_delete_own_account.sql`). Fix: §8 "Account deletion".
11. **Supabase's own invite email can't carry our 7-day invite token** (DSH R-10). Fix: mirror `sendNotificationEmail` into `partners` (§9 Email).
12. **Live email-confirmation and captcha settings are not visible from the repo** (`config.toml` is the local copy: `enable_confirmations = false`). Fix: invite acceptance checks a verified email itself (rule 11), so it doesn't depend on that setting. Check the live Auth settings read-only in Phase 10.
13. **One 5 MB Excel parse plus a 5,000-row load would not fit an edge request's 2-second CPU budget** (DSH R-13). Fix: the file is read on the device; rows go to the server in pages of 500; the load is one database function (§8). This replaces DSH's background-worker fix: it's simpler and avoids a job runner.

14. **Rev 2 put faulty returns back into stock for sale** (found in the Rev 3 feature check). Fix: rule 16, two counts per item.
15. **Rev 2 let a returned sale also be undone, which would add the part twice, and had no limit on returns** (Rev 3). Fix: rules 1 and 5.
16. **Cost can't be filled in for past sales** (Rev 3). Fix: save it on every move from day one, even though profit reports come in P1.
17. **Server functions here reach the database only through its API, which can't see a schema that isn't on its list** (found building slice 1). Fix: the first migration adds `partners` to the list on the database's `authenticator` role (that list, not `supabase/config.toml`, is the one in force, on live too). Only the server can use it. No manual step at go-live.
18. **A stock list with no SKUs, edited and loaded again, would have added every part twice** (slice 1). Fix: with no SKU or barcode, a row matches an item with the same part number (or name, when neither has a number), brand and condition.
19. **A 5,000-row load took over 7 seconds on a connection used earlier for a small store** (slice 1). Fix: the load always uses the indexes. It now takes about 2 seconds.
20. **Slice 2 code review, 8 findings, all fixed:** repeated parts without SKUs loading twice; codes such as DECAL-100 taken for dates; a long profile name used as a message in invite emails; reopening a business with no owner; Dominion's full delete stopping half way; Find stock listing fits not checked yet; one long cell blocking a whole file; a sign-in outage shown as signed out.

**DSH review, Rev 2 decisions:**
- **Taken as written:** R-01–R-12 (High), R-14–R-17, R-19–R-23, R-25, R-26.
- **Taken in part:**
  - **R-13:** device-side parsing instead of a worker (finding 13).
  - **R-18:** one failure message and the same reset answer are taken, but the device-first order and the "signs in with Google" hint stay. That is the owner's Plug decision, made to avoid duplicate accounts.
  - **R-24:** `closed_at` and `closed_by` are added now; the 12-month cleanup moves to P1, because no business will be closed for months.

## 13. Redundancy pass

**Removed, merged and why:**

| Item | What happened | Why |
|---|---|---|
| A separate admin app | merged into the Partners app as `/admin` | one app to build; same sign-in and data |
| Dominion screens for store stock | not built | Dominion is master data only |
| Fleet inventory tables | not reused | different owner and rules |
| "We also do this" ticks for the other sections (Rev 1) | removed | nothing uses them yet; the Mechanics and Facilities plans will ask |
| Cross-store "link all with this part number" (Rev 1) | replaced by a one-business preview | part numbers repeat across makers |
| Group-level catalogue link (Rev 1) | replaced by an exact part link | the group is not a part |
| Camera scanning, labels, purchase orders, supplier lists | moved to P1 or out of scope | the core loop works without them; a USB scanner works today |

**Improved (Rev 3):**
- One sale for several parts.
- Faulty parts can't be sold by mistake.
- Shelf spot, type and cost on every item.

**Improved (Rev 2):**
- Transfers and customer returns added to P0.
- Stale-count protection on corrections.
- Retry safety on every write.
- Owner hand-over.
- "Add a business" entry point.
- 3-tap sale from Home search.

## 14. Build order (Phase 7, after the design is approved)

Each layer is finished and checked before the next.

1. **Data: DONE 22 Dec 2026** (test copy only, nothing live, not committed).
   - Migrations: `20261222150508_partners_tables.sql`, `20261222150509_partners_stock_functions.sql`, `20261222150511_partners_account_deletion.sql`.
   - Fake stores: `supabase/seeds/testcopy_partners.sql`. Logins added to `scripts/lib/testcopyLocal.mjs`.
   - Checks: `supabase/tests/partners_checks.sql` (13 groups, also in the Parts SQL checks on GitHub) and `scripts/partners-race-checks.mjs --slot=c` (10 checks with people acting at the same moment).
   - Every stock change checks the person, the business status and the request key inside the database function. Refusals carry the HTTP status (SQLSTATE `PT409` and so on) and `{ code }`.
   - Left for slice 2, because they belong to its calls: the database functions for Join, invites, people, shops, business details, editing an item and Roam's actions; and the "last owner" wording in `_shared/accountDeletion.ts` and `packages/ui/src/delete-account.tsx` (the database already refuses).
2. **Server: DONE 22 Dec 2026** (test copy only, nothing live, not committed).
   - Database functions: `20261222155044_partners_server_functions.sql`. Server: `supabase/functions/partners/` (`app.ts` calls, `input.ts` input rules, `stockList.ts` row cleaning, `email.ts` invite email).
   - Account deletion says "Make someone else an owner first, or close the business" in Fleet, Driver and Plug. Dominion's full delete stops before removing anything when the person is a store's only owner.
   - Checks: `partners.test.ts` (Deno, in CI) and `scripts/partners-api-checks.mjs --slot=c` (every call for real: roles, two businesses, analyst, limits, repeats, cost never leaked), plus slice 1's checks.
   - Not checked: a real invite email (the test copy has no mail settings) and the "can't delete" wording on a screen. Both belong to slice 4.
   - Go-live: the deploy list already has `partners`; the 4 migrations must be on live first. The live mail settings are the ones Rush uses.
3. **Screens: DONE 22 Dec 2026** (test copy only, nothing live, not committed). App: `apps/partners`, port 5204 on slot C.
   - Checks: `pnpm check:partners` (`e2e/partners-*.spec.ts`, 43 scenarios). Desktop 43 of 43 and tablet 43 of 43 pass. Phone 42 of 42 pass; the last one is about the admin top search, which phones don't have.
   - Every save carries a fingerprint of what was asked. A repeat with something else in it is refused (`request_changed`), never answered as if it was done.
   - A new shop has no pin until someone puts one down; Next and Save ask for it.
   - Counter staff can open Shops to look at the address and hours. They can't change anything there, and the server refuses it too.
   - Not checked: Google sign-in and a real email link (invite, reset).
   - What it covers:
   - app shell and sign-in;
   - Join;
   - Home and Stock;
   - Sell (with its list and D14), Receive, Return, Transfer, Correct, Undo and Sort out faulty;
   - Upload;
   - Business, Locations and Staff;
   - Admin with H0;
   - all states.
4. **Tests:** the scenarios above are written with the screens. Left: a real invite email, Google sign-in. The owner's own try-out: done 22 Dec, happy with it.

## 15. Build checklist

Filled 22 Dec 2026 from the exports. Every drawing was read (words) and looked at (picture).

**Exports used (outside the repo, don't move them):**
- Phone: `C:/Users/deeki/Downloads/stitch_roam_plug_auto_parts/stitch_roam_plug_auto_parts` (Stitch project 11502744826090261108, account livewareint)
- Desktop: `C:/Users/deeki/Downloads/stitch_roam_auto_parts_vault/stitch_roam_auto_parts_vault` (Stitch project 9179282005204682940, account deeki)

**Count (P0; slice 1's four more are in §16.3):** phone 51 of 51. Desktop **50 of 50** (Screen 35, "Join, step 2: Your shop", was drawn last, on 22 Dec 2026). Its white boxes are a Stitch slip: the app keeps dark ones. Its top row (logo, steps, close) is used on all three Join steps.

### 15.1 Fixes that apply to every screen

Each drawing sets the layout; these win over what it shows.

| # | Slip in the drawings | Fix in code |
|---|---|---|
| X1 | The desktop frame changes from screen to screen: logo tile (bolt, "RP", robot arm, cube, hub), top-bar order, "Auto Parts" chip, "⌘K" | One frame, copied from web Home / Stock list: bolt tile, business chip, shop chip, wide search, avatar |
| X2 | Stitch moved the colours (canvas `#0c1322`, danger pink `#ffb4ab`, "in stock" in cyan) | Use the theme tokens: canvas `#050b1a`, danger as in the theme, in stock = green |
| X3 | Dimmed pages behind dialogs hold invented facts ("$1,850 JMD", "$18.50", bays, aisles, "Print label", "Ocho Rios Depot") | The real page sits behind every dialog |
| X4 | Text that looks like a link: Forgot password, Create an account, I have an account, Back to sign in, More ways to sign in, Change (admin Find stock), Businesses (admin back) | Secondary buttons with a border |
| X5 | Invented wording under titles ("operational vaults", "bay telemetry", "technician dispatch") | Drop. Titles only |
| X6 | Buttons and ⋯ too small in places (desktop Moves ⋯ is almost invisible) | 48 px on phone, 44 px elsewhere |
| X7 | Brake icon is a disc with "!", the wiper is a cloud, a car or a broom | One icon map per part type, used everywhere |
| X8 | Step bars drawn five different ways, some with the number twice ("1 1 File") | One step bar per device: phone = "Match your columns", desktop = "Check before loading", number once |
| X9 | Some phone screens drawn as a floating card, or in a serif font (Empty, Suspend) | Full-width pages in the theme fonts |
| X10 | Drawn in dark only | Light mode comes from the theme tokens, same parts |

### 15.2 One row per drawing

Status for every row: **To build**. "OK" means keep it as drawn, with 15.1 applied. Code files are filled in when `apps/partners` is created.

| Page | Phone drawing | Desktop drawing | Drop / change | Add |
|---|---|---|---|---|
| C1 Home | home | home_half_way_tree_shop | Phone: the wide Sell bar sits behind the round Sell button and does the same thing; keep only the round one, with the cart icon | "Needs restocking" is desktop only; on phone the Low and Out rings cover it. Sell button on each search result |
| D1 Stock | stock | stock_list_half_way_tree_shop | OK | Price on phone cards; phone filter sheet; shelf spot; Faulty and Genuine / Aftermarket filters |
| D2 Item | item_front_brake_pads_toyota | item_front_brake_pads_toyota_half_way_tree_shop | "both" → the two date ranges | Unlinked state with Link to a part; ⋯ menu; shelf spot, type, cost (manager+), "2 faulty" + Sort out |
| D6 Sell | sell_sheet | sell_dialog_front_brake_pads_toyota | Phone fields are white with unreadable text → dark fields | Item search when opened from the Sell button; "Only N in stock" error; the drawn part becomes one line in a list, with Add another part and a sale total |
| D7 Receive | receive_sheet | receive_dialog_spark_plug_ngk | OK | Part search before one is chosen; cost each (manager+); shelf spot |
| D11 Return | customer_return_sheet | customer_return_dialog_headlight_bulb_h4_philips | OK | "Can it be sold again?" Yes / No |
| D12 Transfer | transfer_sheet | transfer_dialog_front_brake_pads_toyota | OK | |
| D8 Correct | correct_count_sheet | correct_count_dialog_engine_oil_5w_30_castrol | Amber notice only when the stock changed | |
| D9 Undo | undo_a_move_sheet | undo_a_move_dialog_front_brake_pads_toyota | OK | |
| D10 Archive | archive_item_sheet | archive_item_dialog_wiper_blade_16_in_bosch | OK | |
| D3 Search | add_item_which_part_is_it_search | add_item_step_1_which_part_is_it_search | OK | "fits N car versions" on every phone result |
| D3 Pick a car | add_item_which_part_is_it_pick_a_car | add_item_step_1_pick_a_car | Phone: a tick on every part → only on the chosen one; car name is cut off → wrap | Make → model → year → version pickers |
| D4 Details | add_item_details | add_item_step_2_details | Phone fields white and unreadable → dark; title "Add item", not "Add inventory" | Duplicate notice with Open it; type chips, cost, shelf spot |
| D5 How many | add_item_how_many_do_you_have | add_item_step_3_how_many_do_you_have | "Add inventory" → "Add item" | Back on phone |
| E1 Moves | moves | moves_half_way_tree_shop | Return = cyan, correction = grey (the theme's move colours) | ⋯ on phone cards; person and shop in the phone filter sheet; "1 of 3 parts" and See sale |
| F1 Load | load_a_stock_list | load_a_stock_list_half_way_tree_shop | The Excel tip shows twice → keep the (i) only; invented shops in the list | |
| F2 Columns | match_your_columns | match_your_columns_half_way_tree_shop | OK | |
| F3 Check | check_before_loading | check_before_loading_half_way_tree_shop | OK | Untick a match; progress while checking; Back on phone |
| F4 Done | upload_done | upload_done_half_way_tree_shop | "Import Complete" chip, "Mapped", "Validated" | Failure state with Try again |
| F5 Past uploads | past_uploads | past_uploads_half_way_tree_shop | File names look like links → plain text; the repeat notice belongs on F1, only after picking a repeated file | |
| G1 Business | business | business_half_way_tree_auto_supplies | OK | **Desktop: a "Shops" button.** The left rail has no way to reach Shops |
| G2 Shops | shops | shops_half_way_tree_auto_supplies | OK | Desktop: back to Business |
| G3 Shop form | shop_form | spanish_town_shop_half_way_tree_auto_supplies | Coordinates on the map; seven day rows while "Same every weekday" is on → Mon–Fri, Sat, Sun | Open/closed switches on phone |
| G4 Staff | staff | staff_half_way_tree_auto_supplies | "Pending invitation" (said twice) | |
| G5 Invite | invite_sheet | invite_dialog_half_way_tree_auto_supplies | OK | (i) on phone |
| G6 Change role | change_role_sheet | change_role_dialog_andre_campbell | Wrong facts: "billing", "assigned shops", managers managing staff → use §4; owner notice only when Owner is picked | |
| G7 Sections | sections | sections_half_way_tree_auto_supplies | "Vault sealed", "Module locked", "Vault" chip; Open vault → "Open stock" | |
| A1 Sign in | sign_in | sign_in_roam_plug_partners | **"Sign in with Store PIN" and "SSO" don't exist**; error goes above Sign in | Apple, by device rule |
| A2 Create account | create_account | create_account_roam_plug_partners | OK | |
| A3 Reset | reset_password | reset_password_roam_plug_partners | Explaining sentence on phone | New-password page: password field and rule ticks from A2 |
| A4 Accept invite | accept_invite | accept_invite_roam_plug_partners | Show one card, not both: right account or wrong account | Expired / used state |
| A5 My account | my_account | my_account_roam_plug_partners | Last-owner notice only when it applies | Save for the name; name editable on phone |
| A6 Businesses | businesses_sheet | businesses_switcher_roam_plug_partners | OK | |
| B1 Your business | join_your_business | join_step_1_your_business_roam_plug_partners | "Step 1 of 3" repeats the step bar; two arrows on phone Parish | |
| B2 Your shop | join_your_shop | screen 4de89a17… (not in the export folder) | Map picture → the real map | Open/closed switches |
| B3 Your sections | join_your_sections | join_step_3_your_sections_roam_plug_partners | Invented lines under each section (they also contradict G7) | |
| B4 You're in | you_re_in | join_done_you_re_in_roam_plug_partners | Lines under the two cards on phone | |
| H0 Second step | admin_second_sign_in_step | roam_plug_admin_second_sign_in_step | "Holo Parts Vault" is the theme's name, not the app's | First-time set-up, from `StaffMfaStep` |
| H1 Businesses | admin_businesses | admin_businesses_roam_plug_partners | OK | |
| H2 Business | admin_business | admin_business_mobay_spares_centre | "ID #RP-8421", "Live sync"; map picture → the real map | Reopen with a reason (same parts as Suspend) |
| H2 Suspend | admin_suspend_sheet | (panel inside admin_business_mobay_spares_centre) | **Owner's name and staff details behind the sheet: Roam staff never see them (§4)**; danger colour | |
| H3 Find stock | admin_find_stock | admin_find_stock_roam_plug_partners | Stray signal icon on the rail | Last changed on phone cards; genuine / aftermarket label and filter |
| H4 Not linked | admin_not_linked_to_cars | admin_not_linked_to_cars_roam_plug_partners | Part names cut off on phone → wrap; stray icon on the rail | Part search before the preview |
| H5 Action log | admin_action_log | admin_action_log_roam_plug_partners | "Live" dot | |
| S1 Loading | loading | loading_half_way_tree_shop | Desktop shows four rings that Stock doesn't have; phone Sell loses its round button | |
| S2 Empty | empty | empty_half_way_tree_shop | OK | |
| S3 Couldn't load | couldn_t_load | couldn_t_load_half_way_tree_shop | OK | |
| S4 No match | no_match | no_match_half_way_tree_shop | Filters differ from Stock → use Stock's own | |
| S5 Offline | offline | offline_half_way_tree_shop | "Sold today 41" / "Moves today 41" → Not linked 41; invented moves, bays, alerts | The real Home, dimmed buttons, "Last updated" time |
| S6 No access + banners | no_access_and_status_banners | no_access_half_way_tree_shop + status_banners_half_way_tree_shop | One banner at a time; invented percentages | |
| More (phone only) | more | none needed | OK | |

### 15.3 Not drawn, built from drawn parts

- Phone filter sheets (Stock, Moves): the drawn bottom sheet plus the drawn chips.
- ⋯ menus: a small card with the More page's icon rows.
- Remove person, Close business, Close shop, Delete account, Revoke invite: the Archive / Undo dialogs.
- Edit item: the Details step, opened on its own.
- Add shop: the Shop form, empty.
- D13 Sort out faulty parts: the Correct count sheet.
- D14 Sale: the Transfer sheet's frame with the Sell list's lines, read-only.

### 15.4 Still open before Gate 5

Nothing. Web Screen 35 was drawn and built on 22 Dec.

---

## 16. P1: the second round (planned 22 Dec 2026)

**Goal:** make each day in the shop quicker, then tell the owner what the sales mean.

**Where things stand (live, read-only, 22 Dec):** no open store, no stock and no moves on live yet. So the first slices must help a store from its first day. Features that need weeks of sales come after.

**Same rules as P0:** §4 (who can do what), §5 (rules) and the shared states S1–S6 still hold. New phone screens also follow the owner's six phone rules: alerts never push the page, one job per screen, title in the top bar, nothing behind the bottom bar, main things on the first view, and a fixed top.

### 16.1 What we can reuse and what is missing

| Item | Already there | Missing |
|---|---|---|
| Camera scan | `PickItem`, `StockSearch` and `useScan` (`ui/search.tsx`) turn a typed or USB-scanned code into its part (`exactId`) | A camera and a code reader. No app in the repo has one. |
| Receipts | `GET sales/:id` has the shop, time, parts, prices, returns and undos. `GET shops` has address and phone. `POST sales` already answers with `saleId`. | The receipt itself, Print and WhatsApp |
| Sales and profit reports | Every move keeps its price, cost, person, shop and time. There is an index by business and time. | One database function that adds up. No new table. |
| Downloads | `saveCsv` (`lib/stockFile.ts`), and the upload's column names | A larger page size: `list_stock` and `list_moves` stop at 100 rows a call |
| Time to reorder, low-stock alerts | Low-stock level, Low and Out filters, "Needs restocking" on the desktop Home, the email sender (`email.ts`) | A suggested amount, a phone screen, a daily job, an on/off switch per person |
| Suppliers | Only a free-text note on Receive | A supplier table, and a supplier on each received move |
| Labels | `qrcode.react` is installed; every item has an SKU | A barcode drawer and print sizes |
| Full shelf count | Corrections refuse when the stock changed meanwhile (rule 3) | A saved count that can be paused and resumed, by shelf spot |
| Bulk price change | `PATCH stock/:id`, one item at a time | An all-or-nothing database function, Select mode, and a price history (none is kept today) |
| Hold a part | Row locks in the sale functions | A hold table, and "free to sell = count − held" in every function that takes stock out |
| Item photos | R2 storage helpers (`_shared/objectStorage/`, `_shared/fileMagic.ts`) | A storage purpose for partner photos, and a photo on the item |
| Offline sales | The kept Sell list and its request key | A queue on the phone, a "sold at" time, and a list of sales that didn't fit the stock. Request keys are kept only 7 days. |
| Ask Roam to add this part | Two part queues in `public` | Neither fits: `parts_sourcing_requests` needs a fleet and a vehicle, and `part_type_request` stores who asked. A nameless request is needed. |
| Part swaps | Parts share a `part_interchange_group` | A "checked" mark per group. Only **3** groups have 2 or more confirmed parts today. |
| 12-month cleanup | `business.closed_at` | The cleanup job. Nothing can be due before December 2027. |
| Android app, push | The Driver and Plug Android builds, `_shared/fcmSend.ts` | The Partners Android project and phone tokens |

### 16.2 The slices, in order

Each slice goes live alone. Value to the store decides the order; a slice moves later when it needs sales history or another slice first.

| # | Slice | What the store gets | Why here | Data and server | Drawings (phone + desktop) |
|---|---|---|---|---|---|
| **1** | **Scan and receipt** | Scan any barcode with the phone's camera; give a receipt by WhatsApp or print | Useful from the first sale, with no scanner to buy. Nothing changes in the database, so it carries the least risk. | None | 3 + 1 |
| 2 | **Sales report and downloads** | Sales, profit, best sellers, parts not selling; download stock and moves | The owner's main question once sales exist. The data is already saved. | 1 report function, 2 download calls | 2 + 2 |
| 3 | **Time to reorder** | What to buy, how many and from whom; a daily low-stock email | Uses slice 2's sales speed for the suggested amount | Supplier table, supplier on parts and deliveries, an Ordered mark, morning email job | 3 + 3 |
| 4 | **Labels and shelf count** | Print labels for parts without a barcode; count the shop shelf by shelf. Full spec: §16.10 | Uses slice 1's camera to count | 2 count tables, count and label functions | 4 + 4 |
| 5 | **Bulk price change** | Raise or lower many prices together, seeing old and new first. Full spec: §16.12 | Needed when costs rise; less often than the jobs above | Price history table, 1 all-or-nothing function | 2 + 2 |
| 6 | **Hold a part** | Keep a part aside for a customer until a set time | Touches every function that takes stock out, so it needs its own careful round | Hold table, changes to sale, transfer, correction and faulty functions; customer details cleaned up. Full spec: §16.14 | 2 + 2 |
| 7 | **Item photos** | A photo on each part | Helps most with used parts, and when Roam Plug shows stock | Photo tables, nightly file clean-up. Full spec: §16.16 | 2 + 1 |
| 8 | **Offline sales** | Keep selling when the internet drops | Largest and riskiest: two phones can sell the same last part. Safer after the counts have proved right in real shops. Full spec: §16.20 | "Sold at" time, longer-lived sale keys, a "needs attention" list | 3 + 1 |
| 9 | **Ask Roam to add this part** | Send a missing part to Roam | Built before slice 8: Offline sales is safer once real shops have proved the counts. Full spec: §16.18 | Own request table; a nameless copy for Dominion | 3 + 2 |
| 10 | **Android app and push** | The app from the Play Store, with low-stock alerts on the phone | The website already works on phones. Push needs this app. | Phone table, a morning alert job, the shared push sender. Full spec: §16.23 | 1 + 0 |
| 11 | **Swaps and 12-month cleanup** | "This one fits too"; old closed stores are cleaned up | Swaps wait for checked groups in Dominion; the first cleanup can't be due before December 2027 | Checked mark on groups, cleanup job | 1 + 1 |

**Drawings for the whole round: 45** (26 phone, 19 desktop), drawn slice by slice. Slices 2–11 get their full spec here just before they are built.

**Facts each later slice must keep:**
- **2:** a sold part with no saved cost is never counted as free: the report says "Cost missing on 6 parts" and leaves them out of profit. Undone sales count as nothing. Returns lower sales and profit. Staff never see cost or profit. The stock download uses the upload's column names, so it can be loaded again. Only owners and managers can download. Text starting with `=`, `+`, `-` or `@` is made safe for Excel. Full spec: §16.6.
- **3:** the daily email job must be added to `scripts/lib/testcopyJobs.mjs`, so the test copy never calls live.
- **6:** a customer's name and phone are private. They are removed after the hold ends.
- **8:** an offline sale that no longer fits the stock is never dropped and never makes a count go below 0. It waits under "needs attention".
- **9:** the store's name, id and staff never reach Dominion.
- **11:** sharing a group doesn't prove two parts can replace each other.

### 16.3 Slice 1: Scan and receipt

**Goal:** a counter person with only a phone scans a part, sells it, and gives the customer a receipt.

**How we know it worked:**
- Two parts are scanned and sold from Home in under 20 seconds.
- A receipt is ready in WhatsApp 2 taps after the sale.

**In this slice:** camera scan everywhere the app asks for a part, and in the Barcode box; receipt on screen, by WhatsApp and printed.

**Not in this slice:**
- Printing labels (slice 4), offline sales (slice 8), and a camera button inside the Stock list's own search.
- Receipt numbers, tax invoices or GCT, a PDF file, the store's logo, and saving a customer's phone number. The app holds none of these. A receipt is found again by its date in Moves.
- Reading codes from a saved picture.

**Who can use it**

| | Staff | Manager | Owner | Business suspended |
|---|---|---|---|---|
| Scan to find a part | Yes | Yes | Yes | Yes |
| Scan into Sell, Receive, Return | Yes | Yes | Yes | No (read-only) |
| Scan into Transfer; scan into the Barcode box; "Add item" after no match | No | Yes | Yes | No |
| Receipt | Yes | Yes | Yes | Yes |

A closed business can't be opened, so it has neither.

#### Rules

- **P1-1. Exact match only.** The camera opens or adds a part only when the server returns `exactId`. A close match is never picked by itself, even when it is the only result.
- **P1-2. Same code, other spellings.** A 12-digit UPC code can be read as 13 digits with a 0 in front. If the first search finds no exact part, the app tries the other spelling once: 13 digits starting with 0 → without it; 12 digits → with a 0 in front. A small pack prints only 8 digits (UPC-E) but reads as the long code, so the 8 digits are tried last. A label with bracketed parts (GS1) is read without the brackets, as a USB scanner types it. When both spellings belong to different parts, the one read as scanned wins.
- **P1-3. One look, one count.** In Sell the camera stays open for the next part. The same code counts again only after it has been out of view for 2 seconds.
- **P1-4. The camera is off unless it's on screen.** It stops on close, Back, sign-out, a hidden tab or a locked phone. No picture or video is saved or sent. Codes are read on the phone.
- **P1-5. The camera button** shows only on touch devices with a camera. Computers keep typing and USB scanners.
- **P1-6. A receipt shows what the customer kept.** Undone parts are left off. Returned parts are listed under "Returned" and taken off the total. A fully undone sale has no receipt.
- **P1-7. A receipt never shows** cost, staff names, the sale's note, the SKU or the shelf spot.
- **P1-8. WhatsApp opens with the message written;** the person picks the chat and sends it. Roam sends nothing and doesn't ask for a number.

#### Data and server

- **No table, migration, function or edge change.** Calls used, all existing:

| Call | Used for | Problems it can answer with |
|---|---|---|
| `GET /b/:business/stock?q=&shop=&limit=8` | Find the scanned part; `exactId` decides | 401 sign in again; 403 no access; 429 slow down; no connection |
| `POST /b/:business/sales` | As today. The app starts using the `saleId` it already returns. | As today (§9) |
| `GET /b/:business/sales/:id` | The receipt's lines | 404 "We couldn't find that sale." |
| `GET /b/:business/shops` | The shop's name, address and phone on the receipt | As today |

- **Code reader:** the `zxing-wasm` package (MIT licence), its reader part only, on every device. iPhone's browser has no reader of its own, and one reader means one behaviour to test. It is loaded the first time the camera opens, not with the app. Its `.wasm` file is **served from our own site**: left alone, the package fetches it from an outside address.
- **Codes read:** EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF, QR and Data Matrix. A code longer than 80 characters is treated as no match, because the Barcode box holds 80.

#### State

- The camera is a layer on top of the page or sheet, with its own step in the browser's history. Back closes only the camera, and the Sell list under it stays.
- Lookups use the existing `['b', business, 'find', shop, code]` key and always ask the server again. The receipt uses `['b', business, 'sale', id]` and `['b', business, 'shops']`. Nothing new is saved on the device.
- After a sale the app already refreshes everything under `['b', business]`; nothing changes there. Scanning and receipts write nothing, so they refresh nothing.
- "Add item" after no match passes the code to the form. An item already being added is kept: its Barcode is filled only if empty. **Start over** then starts with the scanned code.

#### Screens

**C2. Camera (new)**

| | Layout |
|---|---|
| **Phone** (393) | Full screen. Top bar: Close, title "Scan a barcode", light button. Camera picture with a wide frame in the middle. Below it: the result, then the sticky button. |
| **Tablet** (820) | A centred 520px dialog with the same parts. Built from the phone drawing. |
| **Desktop** (1440) | None (P1-5). |

| Opened from | When a part is found | Camera then |
|---|---|---|
| Search on Home (phone) or the top bar (tablet) | Opens the item | Closes |
| Sell, Add another part | Adds 1, or raises its quantity by 1. Shows "Front brake pads added · 2 in this sale". | Stays open; **Done** goes back to the list |
| Receive, Customer return, Transfer | Chooses the part | Closes |
| The Barcode box (add or edit item) | Fills the box; nothing is looked up. Save still catches duplicates. | Closes |

Every state:

| State | What shows |
|---|---|
| Starting | "Starting the camera…" |
| Asking | The phone's own camera question; ours says "Allow the camera to scan" |
| Looking | The frame, "Point at the barcode" |
| Checking | The frame stays; a small spinner |
| Found | A short buzz (where the phone allows) and the result above |
| Out of stock, in Sell or Transfer | "Front brake pads: none in stock". Not added. Camera stays open. |
| Sell list already has 50 parts | "This sale is full (50 parts)". A part already in the list can still go up. |
| More than the count, in Sell | Added; the list shows today's "Only 2 in stock" |
| **No match** | "No match for 4902…" with **Scan again** (main), **Search stock** (puts the code in the search) and, for managers on Home, **Add item** |
| Camera not allowed | "The camera is blocked. Allow it in your phone's settings for this site." with **Type the code** |
| No camera, or in use by another app | "We couldn't start the camera." with **Try again** and **Type the code** |
| Reader couldn't load | "The scanner didn't load." with **Try again** and **Type the code** |
| Offline | "You're offline. Scanning needs a connection." The Barcode box still works if the reader is already loaded. |
| Search failed | The server's message with **Try again**; the code is kept |
| Light | Shown only when the phone's camera offers one; on/off |

**Type the code** closes the camera and puts the cursor in the box it came from.

**Camera button (changed screens):** a 48px round button at the right end of the Home and top-bar search, `PickItem` and the Barcode box, labelled "Scan with the camera". In the search boxes it changes to Clear while there is text. The small scanner picture on the left stays as decoration.

**D15. Receipt (new)**

Opened from **Receipt** on the message after a sale, and from **Receipt** on the Sale sheet (D14).

| | Layout |
|---|---|
| **Phone** | Bottom sheet, title "Receipt". The receipt as a white paper card. Sticky buttons: **WhatsApp** (main) and **Print**. Close in the top corner. |
| **Tablet, desktop** | Centred 520px dialog, same card. **Print** is the main button on desktop, **WhatsApp** on tablet. |

On the receipt, top to bottom:
1. Business name; shop name; address and parish; phone.
2. Date and time of the sale, Jamaica time.
3. Each part: name, part number if there is one, "2 × J$4,500", line total.
4. **Total.** With returns: "Returned" lines, then **Total after returns**.
5. "Not a tax invoice."

| State | What shows |
|---|---|
| Loading | S1 inside the sheet |
| Couldn't load, or offline and not loaded before | S3 with **Try again** |
| Sale fully undone meanwhile | "This sale was undone." No WhatsApp or Print |
| Shop closed since | The receipt still shows that shop's details |

- **WhatsApp** opens `https://wa.me/?text=…` with the receipt as plain text. The message lists the first 25 parts, then "and 5 more parts"; its total always covers all of them.
- **Print** opens the device's own print window with only the receipt on the page: black on white, one narrow column (72mm) that suits a till-roll printer and plain paper. All parts print.

**Message after a sale (changed):** "Sold 2 · 5 left" gains a **Receipt** button and stays 8 seconds. It floats over the page and pushes nothing.

**D14 Sale (changed):** footer gains **Receipt** as the main button. For managers, **Undo sale** moves behind ⋯ in the sheet, so the footer stays at two buttons: Close, Receipt.

#### Edge cases

- **Two codes in view:** the one nearest the middle of the frame is used.
- **A worn or bent label:** the camera keeps looking. After 10 seconds the hint becomes "Hold still, move closer, or type the code".
- **The part is in another shop only:** no match, because the search is for this shop. **Search stock** opens this shop's list, where the shop can be changed.
- **An archived part:** no match.
- **One part's SKU equals another part's barcode:** the server returns no `exactId`, so it's no match and **Search stock** lists both.
- **A web link in a QR code:** treated as a code. It is never opened.
- **Closing the camera while the search runs:** the late answer is ignored.
- **The phone locks during a scan:** the camera stops and starts again on return; the Sell list is kept.
- **A person is removed or the business suspended while scanning:** the next call answers as in §10.
- **The shop's address changes after a sale:** the receipt shows today's address.
- **A part is renamed after a sale:** the receipt shows today's name, as D14 does. Quantities and prices never change.

#### Scenario list

Run each at the sizes shown: **P** phone 393×852, **T** tablet 820×1180, **D** desktop 1440×900.

| # | Scenario | Sizes |
|---|---|---|
| 1 | Home search: scan a known barcode → the item opens | P T |
| 2 | Home search: scan a known SKU label (Code 128) → the item opens | P T |
| 3 | Sell: scan two different parts, Done, Record sale | P T |
| 4 | Sell: hold one code in view for 5 seconds → quantity 1; look away 2 seconds, scan again → 2 | P |
| 5 | Sell: scan an out-of-stock part → not added, camera stays | P |
| 6 | Sell: the 51st part is refused; a listed one still goes up | P |
| 7 | Sell: scan more than the count → "Only N in stock" on the line | P |
| 8 | Receive, Customer return and Transfer each choose the scanned part | P T |
| 9 | Barcode box: scan fills it in Add item and Edit item; a duplicate is caught on Save | P T |
| 10 | No match → Scan again; → Search stock; → Add item with the code filled in | P T |
| 11 | No match as staff → no Add item button | P |
| 12 | No match, Add item, with an item already being added → kept; Start over uses the new code | P |
| 13 | A close match that isn't exact → no match | P |
| 14 | 13-digit read finds a stored 12-digit code, and the other way round | P |
| 15 | Camera refused → message, Type the code lands in the right box | P T |
| 16 | No camera; camera busy → message, Try again | P |
| 17 | Reader file fails to load → message, Try again works | P |
| 18 | Offline before and during a scan; back online → works | P |
| 19 | Search fails (500, 429) → message, Try again with the same code | P |
| 20 | Back closes only the camera; the Sell list is still there | P T |
| 21 | Close, Back, hidden tab, sign-out → the camera is off | P |
| 22 | Reload with the camera open → the page returns without an error, and the kept Sell list is there | P |
| 23 | Computer without touch → no camera button; typing and a USB scanner still work | D |
| 24 | Suspended: scan to find works; Sell, Receive and Return are off | P |
| 25 | Receipt from the message after a sale: one part, three parts | P T D |
| 26 | Receipt from the Sale sheet, days later, as staff and as manager | P T D |
| 27 | Receipt after one part is undone; after one is returned; after all are undone | P D |
| 28 | WhatsApp: text is right for 1 part, 3 parts and 30 parts; names with &, #, + and new lines stay whole | P D |
| 29 | Print: only the receipt is on the page, black on white, in dark and light mode; 50 parts run over pages without a cut line | P D |
| 30 | Receipt: loading, couldn't load, offline, sale not found | P D |
| 31 | Receipt shows no cost, staff name, note, SKU or shelf spot, for all three roles | D |
| 32 | Undo sale still works from ⋯, and staff don't see it | P D |
| 33 | Another store's sale id → "We couldn't find that sale." | D |
| 34 | Coming back: sign out and in, reopen, already signed in, switch business → no camera left on, no old receipt | P |
| 35 | Look check on every new and changed screen, dark and light | P T D |

**Can't run on the test copy:** a real camera with a real box, a real print, and WhatsApp itself opening (the check reads the link instead).

#### Done tests

Test copy only, with the test logins.

1. Scenarios 1–35 pass at their sizes in `pnpm check:partners`. The camera ones use a made-up camera picture: Chrome's fake camera plays a generated barcode video, one browser start per video, in `e2e/partners-scan.spec.ts`. Receipt ones are in `e2e/partners-receipt.spec.ts`.
2. All earlier partners checks still pass, including `pnpm check:partners:api`.
3. While a scan runs, the browser contacts only the app's own address and its server. No outside address is called for the reader.
4. Opening Home without touching the camera downloads no part of the reader.
5. After the camera closes, every video track is ended.
6. Unit tests pass for: the two code spellings (P1-2), the 2-second rule (P1-3), and the receipt's lines and totals with undone and returned parts (P1-6).
7. For a sale of 2 × J$4,500 and 1 × J$1,250.50 with 1 of the first returned, the receipt says Total J$10,250.50, Returned J$4,500, Total after returns J$5,750.50.
8. No migration and no file under `supabase/` changed.
9. **Real Android phone:** 10 real part boxes, at least 9 read within 3 seconds each. It can open the test copy through a USB cable.
10. **Real iPhone:** the same 10 boxes, one WhatsApp receipt and one print. A phone browser allows the camera only on a secure address, so this runs on the live site straight after release, with a test store that is closed afterwards.

#### New drawings for slice 1

Four, added to the existing prompt files, `plug-partners-auto-parts-phone-prompt.txt` and `-web-prompt.txt`:

| Prompt | Screen | Shows |
|---|---|---|
| Phone 52 | Camera | Scanning from Sell, with "Front brake pads added · 2 in this sale" and Done |
| Phone 53 | Camera, no match | Message with Scan again, Search stock, Add item |
| Phone 54 | Receipt | Paper card with 3 parts and a total; WhatsApp and Print |
| Desktop 51 | Receipt | The same card in a dialog; Print and WhatsApp |

All four drawn on 22 Dec 2026 and compared with the prompts. Phone project 11502744826090261108: 52 `b655e1691c2c4ef081763f48e9f85896`, 53 `0ca97dc8fed24224a4385f4ec86a346e`, 54 `9e4d1276e0864cfa945b45f4c4d270d4`. Desktop project 9179282005204682940: 51 `d7845764b44a413da9c9b06c04e8726c`.

Built from drawn parts, no drawing needed: the tablet camera, the camera button, the message with a button, the changed Sale sheet, and the blocked or failed camera (the S3 card).

### 16.4 Findings from this check

| # | Problem | Fix |
|---|---|---|
| P1-F1 | `useScan` opens the only search result even when it isn't an exact match. With a camera, a misread could sell the wrong part. | The camera path uses `exactId` only (P1-1). Typing keeps today's behaviour. |
| P1-F2 | A code stored as 12 digits isn't found when read as 13, or the other way round: the server compares barcodes letter for letter. | The app tries the other spelling once (P1-2). |
| P1-F3 | The reader package loads its file from an outside address unless told otherwise. | Serve it from our own site; done test 3 proves it. |
| P1-F4 | `record_sale` returns `saleId`, but the app throws it away, so there is no way to a receipt after a sale. | Keep it for the Receipt button. |
| P1-F5 | Item price changes leave no history. | Slice 5 adds it before bulk changes exist. |
| P1-F6 | Sharing a fitment group is not proof of a swap, and only 3 groups have 2 or more confirmed parts. | Swaps stay last (slice 11), behind a checked mark. |

### 16.5 Slice 1 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- Screen checks (`pnpm check:partners`, old and new): 186 pass (80 phone, 106 tablet and desktop). 60 are skipped: nearly all are checks not meant for that size. Two failed in the full run and passed when run again: one check needed updating for the Scan again change below, one hit a test-server restart.
- Server checks: 313 of 313. Unit tests: 9 of 9.
- No file under `supabase/` changed.
- **Code review:** 5 problems found and fixed: a part counted twice after a failed search, a dead Back step after turning the phone, GS1 labels read with brackets, 8-digit UPC-E codes never matching, and Scan again going straight back to No match. After Scan again, the code that did not match counts again only once it has been out of view for 2 seconds.
- **Not run yet:** a real phone camera on real boxes, a real print, and WhatsApp itself opening (done tests 9 and 10).

### 16.6 Slice 2: Sales report and downloads (built 22 Dec 2026, results in §16.7)

**Goal:** the owner sees what the shop sold, what it made, and what is sitting on the shelf.

**How we know it worked:**
- The owner answers "how much did we make this month?" in 2 taps from Home.
- A downloaded stock file loads back in with no changes and no problems.

**In this slice:** a Sales page, a Not selling page, and downloads of stock and moves.

**Not in this slice:** sales by person, sales by payment type (never recorded), GCT, rent, wages and other bills, changing the cost on a past sale, a PDF, scheduled reports by email, and graphs of single parts.

**Who can use it:** owners and managers, also while the business is suspended. Staff never see the pages, the menu rows or the downloads, and the server refuses them.

#### Rules

- **P1-9. Sales** = price × quantity of parts sold, less parts returned. A sale counts on the day it was made. A return counts on the day the part came back, so it can lower a later week.
- **P1-10. Undone counts as nothing,** on the day of the original move. This covers undone sales, undone single parts and undone returns.
- **P1-11. Profit on parts** = sales less what those parts cost, using the cost saved with each sale. A return takes back the same price and cost as its sale. The (i) says: "Sales less what the parts cost you. Rent, wages, faulty and lost stock aren't taken off."
- **P1-12. A missing cost is never 0.** Those parts are in Sales but left out of Profit, and the page says "Cost missing on 6 parts". If every part lacks a cost, Profit is "—". A cost saved as 0 is a real 0.
- **P1-13. Compared with before.** This week and This month compare with the same days of the week or month before. Last month compares with the whole month before it. Today compares with yesterday. Other dates compare with the same number of days just before. Nothing is shown when the earlier sales were 0 or less.
- **P1-14. Days are Jamaica days.** Weeks start on Monday, as on Moves.
- **P1-15. Not selling** = in stock now, was already in stock when the period began, and nothing sold since (undone sales don't count). So a part that just came back in is not listed. Biggest cost on the shelf first, parts with no cost last.
- **P1-16. The server adds up.** The screen never sums rows.
- **P1-17. Downloads are Excel files.** Every text cell is saved as text. That keeps the 0 at the start of a barcode, and a name starting with `=`, `+`, `-` or `@` is never run as a formula.

#### Data and server

One new migration: three functions, no new table and no change to any existing one. All three are read-only, start with `partners.read_role`, refuse staff with 403 "Only owners and managers can do this.", and can be run only by the server role, like the rest of `partners`.

| Call | Takes | Gives back |
|---|---|---|
| `GET /b/:business/reports/sales` → `partners.sales_report` | `from`, `to` (required, 366 days at most), `beforeFrom`, `beforeTo` (both or neither), `shop` | `totals` and `before`: `{ sales, profit (null if no costs), parts, saleCount, returnedParts, returnedMoney, noCostParts, noCostMoney }`; `bars`: `[{ from, to, sales }]`; `bestByMoney` and `bestByCount`: 10 each, `{ itemId, name, brand, shopId, parts, sales, profit, archived }`; `noCostItems`: first 20, `{ itemId, name }` |
| `GET /b/:business/reports/not-selling` → `partners.not_selling` | `days` (30, 60 or 90), `shop`, `afterKey`, `afterId`, `limit` (100 at most) | `items`: `{ itemId, name, brand, shopId, onHand, tiedUp (null if no cost), lastSoldAt }`, `next`; `totals`: `{ items, tiedUp, noCostItems }` |
| `GET /b/:business/download` → `partners.download_rows` | `what` (stock or moves), `shop`, the Moves filters, `after`, `upTo`, `limit` (1,000 at most) | `rows`, `next`, `upTo` |

- **Bars:** one a day up to 31 days, one a week up to 92 days, then one a month. Days with no sales are sent as 0.
- **Totals:** parts sold is after returns. A sale with every part undone isn't counted in `saleCount`.
- **Money** is added up in the database as exact decimals, 2 places.
- **Speed:** every read starts from the business and its dates (`stock_move_business_idx`). "Was it undone" uses the unique index on `undoes_move_id`. Checked with 50,000 moves on the test copy: each answer in under 1 second.
- **Limit:** 60 report and download calls a minute per person, then 429 "You're going very fast. Wait a minute."
- **Downloads** come 1,000 rows at a time. `upTo` is fixed by the first call, so moves made meanwhile don't shift the pages. Moves stop at 50,000 rows: "Too many moves for one file. Pick fewer dates."
- **Errors:** 401, 403, 404, 423 (closed) and 429 as in §9; 422 for wrong dates.

**State:** the dates and shop sit in the page address, so Back and reload keep them. Keys are `['b', business, 'report', …]`, so every save refreshes them as it does everything else. Nothing is kept on the device. Downloads are never cached.

#### Screens

**R1. Sales (new)**

| | Layout |
|---|---|
| **Way in** | Phone: **Sales** is the first row in More. Tablet and desktop: **Sales** on the left rail, under Moves. |
| **Phone** | Title in the top bar. Dates chip, and a shop chip with 2 or more shops. Four figures in a 2 × 2 grid: Sales, Profit on parts, Parts sold, Sales made. Bars. Best sellers. Then a **Not selling** row. |
| **Tablet, desktop** | The same chips; four figures in a row; bars across the page; under them Best sellers (wide) and a Not selling card with its first 4 parts. |

- **Dates:** Today, This week, This month (the one it opens on), Last month, Last 30 days, Pick dates.
- **Bars:** tapping one shows its date and amount. A day with more returned than sold has no bar, and its amount shows with a minus. Each bar's date and amount can be read by a screen reader.
- **Best sellers:** switch **By money** or **By count**. A row opens the part. An archived part opens too. Same part in two shops: two rows, each with its shop.
- **Cost missing:** an amber row under the figures, "Cost missing on 6 parts", opens a sheet with those parts. Each opens Edit item. The sheet says "Costs you add count from the next sale."

**R2. Not selling (new)**

Chips **30 days**, **60 days** (chosen), **90 days**, and the shop chip. At the top "5 parts · J$125,400 on the shelf". Rows: icon, name, brand, count, cost on the shelf, "Last sold 12 Aug 2026" or "Never sold". A row opens the part. **Load more** after 50.

**Downloads (changed screens):** Stock and Moves gain ⋯ in the top bar with **Download**. Stock saves the shop on screen; Moves saves what the filters show.

| File | Columns |
|---|---|
| `stock-half-way-tree-shop-2026-12-22.xlsx` | The upload's 12 columns with the same names and words. Archived parts are left out. |
| `moves-2026-12-01-to-2026-12-22.xlsx` | Date, Time, Move, Part, Part number, SKU, Quantity, Price each, Total, Cost each, Shop, To or from shop, Person, Reason, Note, Undone |

While it runs: "Getting your file… 3,000 of 12,400" with **Cancel**. Leaving the page also stops it.

**Every state**

| State | What shows |
|---|---|
| Loading | S1. After changing dates the old figures stay, dimmed |
| Couldn't load | S3 with **Try again** |
| Offline | The last figures seen in this visit with the offline banner; otherwise S5. Downloads are off |
| Nothing sold | "No sales in these dates" with **See last 30 days** |
| Only returns | Sales below 0 with a minus sign, never red text alone |
| Nothing to list in R2 | "Nothing has sat for 60 days" (changed while building: a part that arrived last week hasn't sold, so "Everything has sold" could be untrue) |
| No stock at all | R2: "No parts in stock" |
| Download stopped half way | "We couldn't finish your file." with **Try again**. No half file is ever saved |
| Nothing to download | "Nothing to download" |
| Role lowered to staff while open | S6, as for Uploads |

#### Edge cases

- **An undo made today of a sale from last month** changes last month's figures. That is right: the sale never happened.
- **A return with no sale picked** uses the price typed and the part's cost at that time.
- **A closed shop** stays in the shop list and in All shops.
- **A part moved between shops** isn't a sale. In each shop the period-start rule looks at that shop's own count.
- **A part renamed since** shows today's name.
- **Sale at 11:59 pm** Jamaica time counts on that day, whatever the device's clock says.
- **Custom dates backwards or over 366 days:** the sheet says so before asking the server.
- **A sale recorded while the page is open:** the figures refresh, as other pages do.
- **Loading the stock file back:** count, price and codes stay as they were, including barcodes starting with 0.

#### Scenario list

**P** phone 393×852, **T** tablet 820×1180, **D** desktop 1440×900. **A** = server check.

| # | Scenario | Sizes |
|---|---|---|
| 1 | Open Sales from More or the rail; This month is chosen | P T D |
| 2 | Each date choice shows the right days and the right comparison | P D A |
| 3 | Pick dates: right, backwards, over 366 days, one day | P D A |
| 4 | The worked example in done test 1 | D A |
| 5 | A return in a later week lowers that week, not the sale's week | A |
| 6 | Undone sale, undone part, undone return | A |
| 7 | Some costs missing; all missing; a cost of 0 | P D A |
| 8 | Cost missing sheet → Edit item → Back returns to the report | P D |
| 9 | Comparison hidden when the earlier sales were 0 | P A |
| 10 | Bars by day, week and month; days without sales; a day below 0 | P D A |
| 11 | Best sellers by money and by count; ties; archived part; same part in two shops | P D A |
| 12 | One shop: no shop chip. Two shops: each, and all | P D A |
| 13 | A closed shop's sales still count | A |
| 14 | Sales just before and after midnight, Jamaica time | A |
| 15 | No sales yet; no sales in the dates; only returns | P D |
| 16 | Not selling: 30, 60, 90; never sold; last sold date | P D A |
| 17 | Not selling leaves out: out of stock, archived, just came back in, sold in the period | A |
| 18 | Not selling keeps a part whose only sale was undone | A |
| 19 | Not selling: more than 50 parts, Load more, no part twice | P A |
| 20 | Staff: no row, no rail button, typed address shows No access, server says 403 | P D A |
| 21 | Another business's id, and a removed person → refused | A |
| 22 | Suspended: report and downloads work. Closed: refused | P A |
| 23 | Download stock, load it back: nothing changes, no problem rows | D |
| 24 | Stock file: 0 in front of a barcode, names starting with = + - @, commas, quotes, new lines | D |
| 25 | Download moves with filters; file matches the screen | P D |
| 26 | Moves made during a download don't repeat or drop a row | A |
| 27 | Over 50,000 moves → message | A |
| 28 | Cancel, leave the page, or lose the connection half way → no file | P |
| 29 | Loading, couldn't load, offline, Try again | P D |
| 30 | Back, reload and a shared address keep dates and shop | P D |
| 31 | Switch business, sign out and in: no figures from before | P |
| 32 | A sale or undo refreshes the open report | D |
| 33 | 61st call in a minute → 429 message | A |
| 34 | 50,000 moves: each answer under 1 second | A |
| 35 | Look check, dark and light, long names and amounts in the millions | P T D |

#### Done tests

1. Monday: 2 × J$4,500 (cost J$3,000 each) and 1 × J$1,250.50 with no cost, in one sale. Tuesday: 1 of the first comes back. The week says Sales **J$5,750.50**, Profit on parts **J$1,500**, Parts sold **2**, Sales made **1**, "Cost missing on 1 part". Monday's bar is J$10,250.50 and Tuesday's is −J$4,500.
2. Scenarios 1–35 pass in `pnpm check:partners` (new `e2e/partners-sales.spec.ts`) and `pnpm check:partners:api`.
3. All earlier partners checks still pass.
4. The migration replays from empty on the test copy.
5. Figures on the page equal the same dates added up by hand from a downloaded moves file.

#### New drawings for slice 2

| Prompt | Screen | Shows |
|---|---|---|
| Phone 55 | R1 Sales | This month, four figures, bars, best sellers |
| Phone 56 | R2 Not selling | 60 days, 5 parts |
| Desktop 52 | R1 Sales | The same, with the Not selling card |
| Desktop 53 | R2 Not selling | The same list as a table |

Built from drawn parts, no drawing needed: the dates menu and Pick dates (Moves), the shop chip, the Cost missing sheet, ⋯ Download and its progress message.

All four drawn on 22 Dec 2026 and compared with the prompts. Phone project 11502744826090261108: 55 `664ddf689d2e405e87e60a46acf78f68`, 56 `7ab9f82bbff14a6d8bf0e2c01c473652`. Desktop project 9179282005204682940: 52 `e342996cf6dc498894f42487b1f63ca0`, 53 `cd45fe2948aa46f3b400f0c8d031bcf9`.

Slips to fix in code (15.1 also applies):
- Both phone pages have a back arrow, so they have no bottom bar, like the app's other inner pages. Phone 56 also lights up Stock by mistake.
- Rises are green and falls are amber, each with ▲ or ▼, on every size. Desktop 52 draws them in cyan.
- Desktop: part name on one line and brand under it, as on Stock. Desktop 52 puts them on one line.
- The Not selling rows on Desktop 52 get their part icons.

### 16.7 Slice 2 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- Screen checks (`pnpm check:partners`, old and new): 214 pass, 74 skipped because they aren't meant for that size.
- Server checks: 384 of 384. 50,000 moves answer in under 1 second. Database checks: all pass. Server unit tests: 10 of 10. App unit tests: 15 of 15.
- The whole database was rebuilt from empty with the new file, and every check above except the server unit tests ran on that fresh copy.
- All 35 scenarios and all 5 done tests in §16.6 pass.
- **Review:** 3 problems found and fixed: amounts in the millions broke over two lines on a tablet; an undone sale still had a Total in the moves file, so the column didn't add up to the Sales page; an impossible date such as 31 February gave a server error instead of a clear refusal.
- **Choices made while building:** the bars card is hidden when no day in the dates sold more than came back. The stock file holds every part in the shop on screen, whatever the filters say; with All shops chosen it has one more column, Shop. A stock file over 5,000 rows must be split before it can be loaded back.
- **Not run:** opening the files in Excel itself, and saving a file on a real phone.

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` server function; 3) the app. The new pages need 1 and 2 first; the live app keeps working in between.

### 16.8 Slice 3: Time to reorder (built 22 Dec 2026, results in §16.9)

**Goal:** the owner knows each morning what to buy, how many and from whom, and sends the list in under a minute.

**How we know it worked:**
- From Home, the owner sends a supplier a finished list in 4 taps.
- A part that is already ordered isn't suggested again.
- Nobody gets a morning email that says the same as yesterday's.

**In this slice:** a Reorder page, a list to send by WhatsApp or copy, an Ordered mark, suppliers, a supplier on each delivery, and a morning email.

**Not in this slice:** numbered purchase orders, prices agreed with a supplier, paying suppliers, ordering inside the app, delivery dates, a Supplier column in the stock upload, a Supplier filter on Stock, suggesting a move from another shop, and push alerts (slice 10).

**Added while planning: the Ordered mark and "Don't reorder".** Without the first, a part would be suggested every day until it arrives, and could be bought twice. Without the second, a part the shop has stopped selling would stay on the list for good.

**Who can use it:**

| | Owner, manager | Staff |
|---|---|---|
| Reorder page, Suppliers page, supplier phones, morning email | yes | no (server says 403) |
| Pick a supplier when receiving; see the supplier's name on a part or move | yes | yes, name only |
| While suspended | look only | look only |

#### Rules

- **P1-18. A part is on the list when** it isn't archived, ordered or marked "Don't reorder", and one of these is true:
  1. **Out:** the count is 0, and it has a low-stock level above 0 or sold at least once in the last 180 days.
  2. **Low:** the count is above 0 and at or under its low-stock level (rule 8).
  3. **Running out:** at its sales speed, what's left lasts 14 days or less, and at least 2 were sold in the days counted.

  A part shows only the first that fits.
- **P1-19. Sales speed** = parts sold, less parts returned, a day, over the last 90 days. A part first stocked later counts from that day, but never over fewer than 14 days. For a part that is out, the 90 days end on the day it ran out, so empty shelves don't make it look slow. Undone moves count as nothing. Speed is never below 0. "Sold in 90 days" on the page is the same number, and days left are rounded down.
- **P1-20. Suggested amount** = speed × days to cover, rounded up, + low-stock level − count, and at least 1. Worked out as sold × cover ÷ days, so 1/3 a day never rounds up one too many. Days to cover: 2 weeks (14), **1 month (30, chosen)** or 2 months (60).
- **P1-21. The suggestion is only a start.** The person can change any amount from 0 to 100,000. 0 leaves the part off the list being sent.
- **P1-22. Order of the list:** supplier groups by name, "No supplier yet" last. Inside a group: out first, then the fewest days left, then name.
- **P1-23. A part's supplier** is the one on its latest delivery, or the one picked by hand if that was later. Undoing a delivery doesn't change it back.
- **P1-24. A supplier belongs to one business.** Roam staff and Dominion never see suppliers. Two active suppliers can't share a name (capitals and outer spaces ignored). Removing one hides it from choices and takes it off parts; old deliveries keep its name.
- **P1-25. The app never says a list was sent.** It opens WhatsApp or copies the text, then asks. Only **Mark as ordered** marks the parts.
- **P1-26. Ordered** keeps the amount and the day. A delivery takes its amount off; at 0 the mark goes. **Not coming** removes the mark. Undoing a delivery doesn't bring the mark back. A correction, return or transfer never changes it. After 30 days it shows "Ordered 30 days ago" in amber, and it stays until someone acts.
- **P1-27. The morning email** goes out from 7:00 am Jamaica time, one for each business, only when a part is newly on the list or ran out since the day before. It goes to owners unless they turn it off, and to managers who turn it on. It never holds costs, prices, supplier phones or staff names.
- **P1-28. A missing cost is never 0.** The total says "about J$194,800" and, when some lack a cost, "2 with no cost".

#### Data

One new migration.

| Change | Detail |
|---|---|
| **New table `partners.supplier`** | `id`, `business_id`, `name` (1–80), `phone` (40 at most, can be empty), `note` (300 at most), `removed_at`, `created_by`, `created_at`, `updated_at`. Unique `(id, business_id)`. Unique `(business_id, lower(btrim(name)))` while not removed. |
| `partners.stock_item` | + `supplier_id` with a key to `(supplier.id, business_id)`; `reorder_off boolean not null default false`; `ordered_qty integer` (1–100,000) and `ordered_at`, both filled or both empty |
| `partners.stock_move` | + `supplier_id`, same key, only allowed on `received`. The table still can't be edited or deleted from. |
| `partners.member` | + `morning_email boolean`. Empty means the default for the role: on for owners, off for managers. Staff never get it. |
| **New table `partners.reorder_seen`** | `stock_item_id` (key), `state` (out, low, running_out), `since`. What the last morning run saw. |
| **New table `partners.morning_email`** | `id`, `business_id`, `member_id`, `day`, `new_items`, `status` (waiting, sending, sent, failed), `attempts`, `next_try_at`, `sent_at`. Unique `(member_id, day)`. Holds no address and no text. Rows go after 30 days (`partners.clean_up`). |

- Indexes: `supplier (business_id)`, `stock_item (supplier_id)` where filled, `morning_email (next_try_at)` where waiting.
- All new columns can be empty or have a default, so the live app keeps working before the new one is out.
- The new tables follow the rest of `partners`: row security on, no direct access for anyone, functions only for the server role.
- Supplier names and phones may be a person's own. They are removed with the business in the 12-month cleanup (slice 11), and never logged.
- Account deletion: a deleted person's `morning_email` rows go with their membership; suppliers stay with the business.

#### Server

| Call | Who | Does |
|---|---|---|
| `GET /b/:business/reorder` | manager+ | Takes `cover` (14, 30, 60), `shop`. Gives `items`: `{ itemId, name, brand, partNumber, shopId, supplierId, onHand, lowStockAt, state, daysLeft (empty if no sales), sold, suggest, cost }`, most urgent 200; `total` (all that match); `ordered`: how many |
| `GET /b/:business/reorder/ordered` | manager+ | Parts marked ordered: `{ itemId, name, brand, shopId, supplierId, onHand, qty, at }`, oldest first, 50 a page |
| `POST /b/:business/reorder/ordered` | manager+ | `{ items: [{ itemId, qty }] }`, 1–200, all or nothing. 409 lists parts archived or already ordered meanwhile |
| `DELETE /b/:business/reorder/ordered/:item` | manager+ | Not coming |
| `GET /b/:business/suppliers` | member | Staff: `id`, `name`. Manager+: also `phone`, `note`, `parts`, `lastDelivery` |
| `POST /b/:business/suppliers`, `PATCH …/:id`, `DELETE …/:id` | manager+ | Add, change, remove. Same name: 409 "You already have this supplier." with its id. 300 active suppliers at most |
| `GET` and `PATCH /b/:business/morning-email` | manager+, own setting only | On or off. Works while suspended |
| `POST /jobs/morning-email` | the database's timer only | See below |

**Changed calls:** receiving takes `supplierId`; adding and editing an item take `supplierId` and `reorder`; an item and a move give back `supplier: { id, name }`. An old app that sends none of these works as before.

- Every write needs a request key, checks the role in the database, and counts in the 120 writes a minute.
- `record_move` gets one more argument with a default. The old version is dropped in the same migration, so two versions never exist side by side.
- A supplier id from another business: 422 "Pick a supplier from the list."
- **Speed:** with 10,000 parts and 50,000 moves, the list answers in under 1 second. It shares the 60-a-minute report limit.

**The morning email job**
1. `partners.prepare_morning_emails()` runs in the database at 7:00 am Jamaica time (12:00 UTC). It builds each business's list with P1-18, compares it with `reorder_seen`, updates `reorder_seen`, and adds one waiting row for each person who should get an email. Suspended and closed businesses are skipped. Running it twice in a day adds nothing.
2. `private.invoke_partners_morning_email()` runs every 5 minutes. It calls the server only when a row is waiting, with the timer's secret in a header, compared in constant time. A wrong or missing secret: 403.
3. The server takes 25 rows at a time, marks each `sending` before it sends, and `sent` after. A clear refusal is tried again after 10 minutes and after 1 hour, then `failed`. A row left at `sending` by a crash is never sent again: a missed email is better than two.
4. Before each send it checks again that the person is still active, still allowed and still wants it.
5. At most 500 of these a day across the app; the rest wait for the next morning, and it is logged.
- The address comes from the sign-in account at sending time. Logs hold counts and ids only.
- `scripts/lib/testcopyJobs.mjs` already turns any `invoke_` job to the test copy. A new check in `pnpm testcopy:check` proves this one is covered. The test copy has no mail settings, so nothing can leave it.

**The email**

> **Subject:** 3 parts to reorder at Half Way Tree Auto Supplies
>
> **New today:** Car battery 55B24L (Yuasa): out of stock · Spark plug (NGK): 4 left · Engine oil 5W-30, 4 L (Castrol): 2 left
>
> 5 parts to reorder in all.
>
> **[See the list]**
>
> You get this because you're an owner of Half Way Tree Auto Supplies. Turn it off in Reorder.

A manager's last line says "because you turned it on". With 2 or more shops each part also names its shop. At most 10 parts are listed, then "and 6 more". The button opens `/reorder`. The turn-off link opens the switch, after sign-in.

**State:** cover, shop and tab sit in the page address. Changed amounts are kept on the device for that person and business, like the Sell list. They go when the parts are marked ordered, after 24 hours, or on sign-out. Keys start `['b', business, 'reorder' | 'suppliers', …]`, so every save refreshes them.

#### Screens

**O1. Reorder (new)**

| | Layout |
|---|---|
| **Way in** | Phone: a row on Home under the four tiles, "Time to reorder · 5 parts" (hidden at 0), and **Reorder** in More under Sales. Tablet and desktop: **Reorder** on the left rail under Stock, and **See all** on Home's "Needs restocking" card. The email's button. |
| **Top** | Two tabs with counts: **To order 5** and **Ordered 3**. Chips: **Enough for 1 month ▾**, and the shop chip with 2 or more shops. |
| **Total** | "5 parts · about J$194,800" with (i): "Based on what you sold in the last 90 days, plus your low-stock level. Change any amount." |
| **Groups** | One card for each supplier: name, "2 parts · J$69,700", and **Send list**. Rows: part icon, name, brand, "3 left · about 6 days" (amber) or "Out of stock" (red), the amount with − and +, and ⋯. |
| **No supplier yet** | The same card, last, with **Pick supplier** instead of Send list. |
| **Row ⋯** | Open part · Mark as ordered · Change supplier · Don't reorder this part |
| **Ordered tab** | Rows: name, "17 ordered 19 Dec · Kingston Auto Imports", **Receive** (opens Receive with that amount and supplier filled in), ⋯ → **Not coming**. |
| **Page ⋯** | Suppliers · Morning email (a sheet with one switch) |

Tablet and desktop show each group as a table: Part, In stock, Lasts, Sold in 90 days, Order, Cost.

**O2. Send list (new; a sheet on phone, a dialog on desktop)**

- Title "Send list", the supplier's name and phone, and the message as it will be sent:

  > Hi Kingston Auto Imports, Half Way Tree Auto Supplies would like to order:
  > 17 × Front brake pads, Toyota, 04465-52260
  > 34 × Spark plug, NGK, BKR6E
  > Deliver to: Half Way Tree shop
- **Open WhatsApp** (main) and **Copy**. With no phone saved WhatsApp asks who to send it to, and the sheet offers **Add phone**. Parts from two shops: the list is split by shop.
- After either button: "Did you send it?" with **Mark 2 parts as ordered** (main) and **Not yet**. It is still there after coming back from WhatsApp, and after a reload.
- Costs are never in the message.

**O3. Suppliers (new)**

A list: name, phone, "8 parts · last delivery 14 Dec". **Add supplier** at the top. A row opens the sheet: Name, Phone (WhatsApp), Note, **Save**, and ⋯ → **Remove supplier** (says what happens first).

**Changed screens**

| Screen | Change |
|---|---|
| Receive | A **Supplier** list after the quantity, filled with the part's supplier, with "No supplier" and, for managers, "Add supplier". The Note's hint becomes "Invoice number". |
| Item | "Supplier" and, when ordered, "17 ordered 19 Dec". |
| Add and edit item | **Supplier**, and a switch **Remind me to reorder** (on). |
| Moves | A delivery shows its supplier. The moves download gets one more column at the end, Supplier. |
| Home, desktop | "Needs restocking" uses the Reorder list for owners and managers, so the two never disagree. Staff keep today's card. |

**Every state**

| State | What shows |
|---|---|
| Loading, couldn't load, offline | S1, S3, and the last list seen with the offline banner. Sending and marking are off when offline |
| Nothing to order | "Nothing to reorder" with "Parts show here when they run low." |
| No sales yet and no low-stock levels | "Nothing to reorder yet" with **Set low-stock levels** (opens Stock) |
| Ordered tab empty | "Nothing on order" |
| More than 200 | "Showing the 200 most urgent of 312". The J$ total and the group totals count only the parts shown |
| No suppliers | O3: "No suppliers yet" with **Add supplier** |
| All amounts at 0 in a group | Send list is off |
| Someone else ordered it first | "2 parts were already ordered by someone else." and the list refreshes |
| Role lowered to staff while open | S6 |

#### Edge cases

- **Sold more than was counted, then corrected:** corrections aren't sales, so they don't change the speed.
- **Returned more than sold in the 90 days:** speed 0; the part is listed only if it is out or low.
- **Low-stock level 0:** the same as none. At a count of 0 the part is listed only if it sold in the last 180 days.
- **Same part in two shops:** two rows, each with its own speed and amount.
- **A part-delivery:** 10 of 17 arrive, "7 ordered" stays.
- **More arrives than was ordered:** the mark goes, nothing below 0.
- **Two managers mark the same part at once:** the second gets 409.
- **A supplier is removed while another person has the Receive sheet open:** 422, "Pick a supplier from the list."
- **A phone typed as 876-555-0142, (876) 555 0142 or +1 876…** opens the same WhatsApp chat. A number that can't be a real phone is refused when saved.
- **A long list:** WhatsApp links stop working when very long. Over 40 parts or 3,000 characters the sheet offers only **Copy** and says why.
- **A name with &, #, % or an emoji** arrives in WhatsApp unchanged. A supplier or part name can't add a line break to an email subject.
- **An owner of two businesses** gets one email for each.
- **First morning after go-live:** each business with parts to order gets one email with everything as new.
- **An owner who never opens the app** still gets at most one email a day, and only when something changed.

#### Scenario list

**P** phone 393×852, **T** tablet 820×1180, **D** desktop 1440×900. **A** = server check.

| # | Scenario | Sizes |
|---|---|---|
| 1 | Open Reorder from Home, More, the rail and the email's link | P T D |
| 2 | The worked example in done test 1 | D A |
| 3 | Out, low and running out: each at, just inside and just outside its limit | A |
| 4 | Left out: archived, ordered, Don't reorder, out with no level and no sale in 180 days | A |
| 5 | Speed: new part (3 days old), part out for 60 days, returns, undone sale, no sales | A |
| 6 | 2 weeks, 1 month, 2 months; reload and Back keep the choice | P D A |
| 7 | Change amounts with − + and by typing; 0; leave and come back | P D |
| 8 | Send list by WhatsApp: right number, right text, symbols; no phone | P D |
| 9 | Copy; copy refused by the browser | P D |
| 10 | "Did you send it?" after coming back and after reload; Not yet | P |
| 11 | Mark as ordered: moves to the Ordered tab; the same tap twice; ordered by someone else first | P D A |
| 12 | Receive from Ordered: all, part, more than ordered; undo the delivery | P D A |
| 13 | Not coming; ordered 30 days ago | P A |
| 14 | Don't reorder, and turning it back on in Edit item | P D A |
| 15 | Suppliers: add, same name, change, remove, 300 at most | P D A |
| 16 | Pick a supplier for a part; for all of "No supplier yet" | P D |
| 17 | Receive with a supplier, with a new one, with none; staff receive | P D A |
| 18 | A removed supplier still shows on old deliveries | A |
| 19 | One shop and two shops; the list split by shop | P D A |
| 20 | Staff: no row, no rail button, typed address, server 403, no phone or cost in any answer | P D A |
| 21 | Another business's part, supplier or id | A |
| 22 | Suspended: look only. Closed: refused | P A |
| 23 | Empty, loading, couldn't load, offline, over 200 | P D |
| 24 | Morning email: new part, same list as yesterday, low to out, nothing | A |
| 25 | Morning email: owner off, manager on, removed, made staff, suspended, two businesses | A |
| 26 | The job: run twice, crash while sending, refusal and retry, wrong secret, 500 limit | A |
| 27 | Email text: 1 part, 10, 16, two shops, symbols; no cost, price or phone | A |
| 28 | The morning email switch: on, off, after reload | P D |
| 29 | Moves and the moves file show the supplier; the stock file still loads back | D |
| 30 | The old app's calls (no supplier) still work with the new server | A |
| 31 | Switch business and sign out: no list or amounts from before | P |
| 32 | 10,000 parts and 50,000 moves: under 1 second | A |
| 33 | Look check, dark and light, long names, large amounts | P T D |

#### Done tests

1. Five parts, 90 days of sales, 1 month chosen:

| Part | Sold | Left | Level | Shows | Order | Cost each | Cost |
|---|---|---|---|---|---|---|---|
| Front brake pads | 45 | 3 | 5 | 3 left · about 6 days | 17 | J$3,000 | J$51,000 |
| Spark plug | 90 | 4 | 8 | 4 left · about 4 days | 34 | J$550 | J$18,700 |
| Car battery | 9 | 0 | 2 | Out of stock | 5 | J$13,600 | J$68,000 |
| Engine oil | 27 | 2 | 4 | 2 left · about 6 days | 11 | J$4,700 | J$51,700 |
| Wiper blade | 18 | 0 | none | Out of stock | 6 | J$900 | J$5,400 |

   The page says **5 parts · about J$194,800**.
2. Scenarios 1–33 pass in `pnpm check:partners` (new `e2e/partners-reorder.spec.ts`), `pnpm check:partners:api` and the server unit tests.
3. All earlier partners checks still pass.
4. The migration replays from empty on the test copy.
5. After go-live: one real morning email arrives and its button opens the list; a real WhatsApp chat opens with the list in it.

**Going live, in this order:** database file, server function, app. Until the server is out, waiting emails just stay waiting.

#### New drawings for slice 3

| Prompt | Screen | Shows |
|---|---|---|
| Phone 57 | O1 Reorder | To order, three groups, 5 parts |
| Phone 58 | O2 Send list | The sheet with the message |
| Phone 59 | O3 Suppliers | Three suppliers |
| Desktop 54 | O1 Reorder | The same, as tables |
| Desktop 55 | O2 Send list | The dialog over Reorder |
| Desktop 56 | O3 Suppliers | The list as a table |

Built from drawn parts, no drawing needed: the Ordered tab, the supplier sheet, the supplier list in Receive and Edit item, the morning email switch, Home's row, and the email itself (same look as the invite email).

All six drawn on 22 Dec 2026 and compared with the prompts. Phone project 11502744826090261108: 57 `fbed7094070d469eaab786473443ef70`, 58 `46e51d3a7530422e9f85c05343b22a56`, 59 `f6486cbddc1e4ccc89715b1951df63a0`. Desktop project 9179282005204682940: 54 `08e3b1bfafd84da98b1d9ff22ba557a2`, 55 `7d6650d6d39e4aa4bbdda7093c8879c2`, 56 `f77a638f22024bbf8ef309a591ae8214`.

Slips to fix in code (15.1 also applies):
- **Phone 57:** the −, +, ⋯, Send list and Pick supplier buttons and the chips are too small: 48px. That leaves too little room beside the name, and "Car battery 55B24L" is already cut off, so the amount and ⋯ go on a second line under the name.
- **Phone 57 and 59:** the title sits in the middle on one and on the left on the other: use the app's own top bar.
- **Phone 58:** two message lines are cyan and look like links: all plain text.
- **Phone 57 and desktop 54:** the wiper icon is a brush on one and a drop on the other: the app's own wiper icon.
- **Desktop 54:** the columns don't line up from card to card: fixed widths. − and + are too small: 44px. Brand goes under the part name, as on Stock.
- **Desktop 55:** the page behind is a different Reorder page: use 54.
- **Desktop 56:** the rail's Reorder and Sales icons differ from 54: use 54's.

### 16.9 Slice 3 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The whole database was rebuilt from empty with the new file; the checks below ran on that fresh copy.
- Database checks and race checks: all pass. Server checks: 543 of 543. Server unit tests: 13 of 13. App unit tests: 20 of 20.
- Screen checks, old and new, at three sizes: 242 pass and 1 failed; 87 skipped because they aren't meant for that size. The one was an older Sales test that reopened a menu faster than a person can. It now waits, passed 45 times in a row, and the Sales and Reorder checks were run again: 57 of 57.
- Speed: 10,000 parts and 50,000 moves list in about 0.3 seconds. The morning run over every business took about 0.6 seconds.
- **Review:** 5 problems found and fixed: a changed amount could come back after its part was marked as ordered; the email's "Turn it off" link could close its own switch; reloading with Pick supplier open said every part had a supplier; the Ordered rows had no cards; on a phone the Send list buttons were side by side, not stacked as drawn.
- **Added while building:** one call that sets the supplier of up to 200 parts at once (`POST /reorder/supplier`), for Pick supplier. The email's links name the business, so someone with two lands in the right one. Pick supplier lets you untick parts.
- **Not run:** a real morning email (the test copy has no mail settings), a real WhatsApp chat, a real phone.

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` server function; 3) the app. Slice 2's database file goes first. The first morning after, every business with parts to order gets one email listing all of them as new.

### 16.10 Slice 4: Labels and shelf count (built 22 Dec 2026, results in §16.11)

**Goal:** every part can be scanned, and the shop can check its shelves against the app without closing.

**How we know it worked:**
- A part with no barcode gets a printed label that the phone's camera reads the first time.
- A shop counts one shelf at a time over several days, keeps selling, and the numbers still come out right.
- Finishing a count changes only the parts that were different.

**In this slice:** a Print labels page with two label sizes, and a shelf count that can be paused, shared by several people, checked and finished.

**Not in this slice:** other label sizes, a shop logo or colours on labels, the shop's name on labels, printing straight to a Bluetooth label printer, making up new barcodes, counting faulty parts, changing a shelf spot while counting, planned or repeating counts, undoing a whole count with one tap, counting without internet, and a file of the results (the moves download has them).

**Made simpler while planning: no "whole shop or some shelves?" question.** A count belongs to one shop. Count as many shelves as you like, then finish. Parts nobody counted stay as they are. So one kind of count covers both a ten-minute shelf and a whole-shop count.

**Who can use it:**

| | Owner, manager | Staff |
|---|---|---|
| Print labels | yes | yes |
| Count parts in a running count | yes | yes |
| Start, check, finish or throw away a count; see differences and J$ | yes | no (server says 403) |
| While suspended | look only; labels still print | look only; labels still print |

#### Rules

**Labels**
- **P1-29. What a label holds:** the part's name (2 lines at most), its brand and part number, the bars, and the code in letters under them. The price is off unless switched on, because a printed price goes out of date. Never the cost.
- **P1-30. The code on the label** is the part's own barcode. A part without one uses its store code (SKU), such as P-204118. Printing changes nothing on the part. If another part in the same shop answers to that code, the other of the two is used. If both clash, the part gets no label and says why.
- **P1-31. Bars or square:** Code 128 bars when they fit at a width printers and scanners handle: the narrowest bar is at least 0.19 mm on the sheet and 0.25 mm on the roll, with clear space at both ends. A code that is too long for that, or has letters bars can't hold, is printed as a square QR code. The page then says "Long codes print as a square. Some hand scanners can't read those."
- **P1-32. Two sizes:**
  - **Sheet of 30** (chosen): letter paper, 3 across and 10 down, each 2⅝ × 1 in, the common "5160" layout. It starts 0.5 in from the top and 0.1875 in from the side, with 0.125 in between columns. **Start at label** (1–30) uses up a part-used sheet.
  - **Label roll:** 2 × 1 in, one label a page.
- **P1-33. At most 500 labels at a time.** Each part starts at 1 label.

**Counting**
- **P1-34. One running count for each shop.** It stays open until someone finishes it or throws it away. It never closes by itself.
- **P1-35. The person counting isn't shown the app's number.** They count what they see. The differences show on the check page.
- **P1-36. A difference is held against the count at that moment.** Difference = counted − what the app had when that number was saved. Finishing adds the difference to what the app has *then*. So sales, deliveries, returns and transfers in between are kept. A number that waited for a connection says how long ago it was counted; if that part's stock moved since, the app asks to count it again.
- **P1-37. Adding to a number already counted** is for the same part on a second shelf. If that part's stock moved in between, the app can't know which ones were counted, so it asks to count all of them again.
- **P1-38. "Count again"** marks a part when, after it was counted, its count was corrected or one of its moves was undone, or when the difference would take it below 0. Finishing leaves those parts as they are.
- **P1-39. Not counted is never 0.** 0 is only saved when someone says so: by typing 0, or with **None left** for the uncounted parts of one shelf.
- **P1-40. Finishing** is all or nothing. It writes one correction, "Shelf count", for each part that was different. A part that matched gets no move. Each correction can be undone by itself, as today.
- **P1-41. Money on the check page** uses each part's cost now: "Missing 8 · about J$10,000", "Extra 1 · about J$800", and "2 with no cost" when some lack one. A missing cost is never 0. Staff never get these numbers.
- **P1-42. A finished or thrown-away count can't be changed or opened again.** A thrown-away count changed nothing.

#### Data

One new migration.

| Change | Detail |
|---|---|
| **New table `partners.stock_count`** | `id`, `business_id`, `location_id` (key to `(location.id, business_id)`), `status` (counting, finished, thrown_away), `started_by`, `started_at`, `ended_by`, `ended_at` (both filled exactly when it isn't counting). Unique `(location_id)` while counting. Unique `(id, location_id, business_id)`. |
| **New table `partners.stock_count_line`** | `count_id`, `stock_item_id` (together the key), `location_id`, `business_id` with keys to the count and the item in the same shop; `qty` (0–10,000,000), `expected` (what the app had), `after_seq` (the part's newest move at that moment), `counted_by`, `counted_at` |
| `partners.stock_move` | + `count_id`, with the same-shop key. Only allowed on `correction`. Unique `(count_id, stock_item_id)`. The table still can't be edited or deleted from. |

- **Why a new table:** a running count is a draft. Moves can't be edited, so it can't live there.
- **Why `after_seq`:** it says exactly which moves came after the number was saved. A clock can't: two things can happen in the same instant.
- Totals, shelves done and differences are worked out from the lines, never stored. A finished count shows what it changed from its moves.
- Indexes: `stock_count (business_id, location_id, started_at desc)`, `stock_count_line (stock_item_id)`.
- A shelf is the part's shelf spot, ignoring capitals and extra spaces: "Aisle 1, Bin 2" and "aisle 1,  bin 2" are one shelf. Nothing new is stored for it.
- The new tables follow the rest of `partners`: row security on, no direct access for anyone, functions only for the server role.
- **How long it stays:** lines of a thrown-away count go after 30 days (`partners.clean_up`). Finished counts stay with the business, up to its 12-month cleanup (slice 11).
- A person who deletes their account is shown as "Removed person" on old counts, as on moves.
- Everything new is extra, so the live app keeps working before the new one is out.

#### Server

| Call | Who | Does |
|---|---|---|
| `GET /b/:business/labels` | member | Takes `shop` and one of `ids` (100 at most), `shelf`, or `noBarcode`; 100 a page. Gives `{ itemId, name, brand, partNumber, price, onHand, code }`, `total`, `next`. `code` is empty when it clashes (P1-30) |
| `GET /b/:business/shelves` | member | Takes `shop`. Gives `{ shelf, parts }`, 2,000 at most, "No shelf spot" last. "Bin 2" comes before "Bin 10" |
| `GET /b/:business/counts` | member | Takes `shop`. Gives `running` (id, who, when, parts, counted) and the finished and thrown-away ones, newest first, 20 a page. Managers also get how many were different |
| `POST /b/:business/counts` | manager+ | `{ shopId }`. 409 with its id if one is running |
| `GET /b/:business/counts/:id` | member | The count and its shelves: `{ shelf, parts, counted }` |
| `GET /b/:business/counts/:id/parts` | member | Takes `shelf`, `left` (only not counted). Gives `{ itemId, name, brand, partNumber, faulty, qty, by, at }`, 100 a page, not counted first. Never the app's own number |
| `PUT /b/:business/counts/:id/parts/:item` | member | `{ set: n }` or `{ add: n }`, and `was` (the number the screen showed, or empty) |
| `DELETE /b/:business/counts/:id/parts/:item` | member | Back to not counted |
| `POST /b/:business/counts/:id/none` | member | `{ items }`, 1–200: sets 0 for those still not counted, skips the rest and says how many |
| `GET /b/:business/counts/:id/check` | manager+ | `same`, `different`, `again`, `notCounted`, `missing` and `extra` (parts, cost, no cost), and one list (`different`, `again` or `notCounted`), largest J$ first, 50 a page |
| `POST /b/:business/counts/:id/finish` | manager+ | `{ asOf }`: the newest count time the check page saw. 409 if someone counted since |
| `DELETE /b/:business/counts/:id` | manager+ | Throw away |

**Refusals**

| When | Says |
|---|---|
| The number changed since the screen showed it (409) | "Someone counted this one already: 12." with **Use 12** and **Replace with 10** |
| Adding, but the part's stock moved since (409) | "This part's stock changed since you counted it. Count all of them again." |
| The count ended meanwhile (409) | "This count is finished." or "This count was thrown away." |
| Finish, but someone counted since (409) | "Someone counted more parts. Check again." and the page refreshes |
| Finish with nothing counted (422) | "Count at least one part first." |
| Part archived, or in another shop (404, 409) | As today |

- Every write needs a request key, checks the role in the database, and counts in the 120 writes a minute.
- **Locks, always in this order:** shop, count, parts by id. Saving a number shares the count; finishing takes it alone, so no number can slip in while it finishes. Parts are locked in the same order as sales and uploads.
- `post_move` stays the only place a count changes.
- `list_stock` is not changed. `close_shop` also throws away a running count, and its message says so.
- **Speed:** 10,000 parts, all counted, 2,000 different: the check page answers in under 1 second and finishing in under 10 (one transaction, like loading a stock list). The page says "Finishing…" and asks to stay.

**State:** keys start `['b', business, 'counts' | 'labels', …]`, so every save refreshes them, and finishing also refreshes stock, item, moves, Home and Reorder. A running count is asked for again every 20 seconds while it's on screen, so people see each other's work. The label list, size, price switch and start label are kept on the device for that person, business and shop, like the Sell list: they go after 24 hours or on sign-out. The last label size stays. Shelf and tab are in the page address.

#### Screens

**L1. Print labels (new, `/labels`)**

| | Layout |
|---|---|
| **Way in** | Item ⋯ → **Print label** (that part, 1 label). Stock ⋯ → **Print labels**. More, under Stock, on phone. |
| **Top** | Title "Print labels". The scan-or-search box: each part found is added. **Add many** opens a sheet: **Parts with no barcode · 42**, or a shelf from the list. |
| **List** | Part icon, name, its code, − amount + and ✕. ⋯ on the page: **One for each in stock**, **Clear the list**. |
| **How it prints** | Two choices: **Sheet of 30** and **Label roll**. A switch **Show the price**. On a sheet: **Start at label** 1. |
| **Preview** | The first label at a readable size. On desktop the whole first sheet. |
| **Bottom** | "24 labels · 1 sheet" and **Print** (main). (i): "Pick your label paper and 100% size in the print window." |

Print opens the browser's own print window. The list stays afterwards: the app can't know if it printed.

**C1. Shelf count (new, `/counts`)**

| | Layout |
|---|---|
| **Way in** | Phone: More, under Stock. Tablet and desktop: **Shelf count** in Stock's ⋯. While a count runs, one row on Home, "Shelf count · 26 of 48 parts" (phone under the tiles, desktop as a slim card). |
| **No count running** | "No count running", "Count one shelf or the whole shop. Keep selling while you count." **Start a count** (manager+). (i): "Put away deliveries and record every sale before you start." Below it, earlier counts: date, who, "43 counted · 4 different". |
| **Running** | A ring with 26 of 48, "Started Mon 21 Dec by Marcia". Then the shelves: name, "5 of 8", a thin bar; done shelves get a green tick. **Scan a part** counts from anywhere. **Check and finish** (manager+). ⋯ → **Throw away this count** (danger sheet: "26 counted parts will be lost. Your stock won't change."). |

**C2. Count a shelf (new, `/counts/:id/shelf`)**

- Title is the shelf, with "5 of 8 counted". Two groups: **To count 3**, then **Counted 5** with the number, who and when.
- Tap a part: a sheet with − number +, **Save**. For one already counted: **Add more** or **Change it**. A part with faulty ones says "1 faulty. Don't count it."
- **Scan a part** (main, camera): the camera stays open. The first scan of a part says 1, each more scan adds 1, or tap the number to type it. It saves on the next part, on Done, on closing, or after 2 seconds.
- A scanned part from another shelf is counted too, and says "Kept on Aisle 2, Bin 1".
- A code that matches nothing: **Search** and, for managers, **Add this part**. After adding, Back returns to the count.
- **None left: 3 parts** at the end of To count. It asks first and names them: "Set these 3 to 0?"
- When all are counted: "Shelf done" and **Next shelf**.

**C3. Check and finish (new, `/counts/:id/check`; also shows a finished count, look only)**

- Two figures: **Missing** "8 · about J$10,000" and **Extra** "1 · about J$800". A line: "38 the same · 5 not counted".
- Tabs with counts: **Different 4**, **Count again 1**, **Not counted 5**.
- A row: name, brand, "14 → 12", and −2 in red or +1 in cyan, with the J$. "1 sold since. Will be 11." shows when stock moved after counting. Tapping it opens the number sheet to count it again.
- **Finish count** (main) asks once: "Change 4 counts? 1 part to count again and 5 not counted stay as they are." Then "Count finished · 4 changed", and the page becomes look-only.

**Changed screens**

| Screen | Change |
|---|---|
| Stock ⋯ | **Print labels** and **Shelf count** for everyone; Download stays manager+ |
| Item ⋯ | **Print label** |
| Moves | A correction from a count says "Shelf count" and opens it (manager+) |
| Correct count | Not changed. During a count it says "This shop is being counted." |
| Close shop | "The count that's running will be thrown away." when there is one |

**Every state**

| State | What shows |
|---|---|
| Loading, couldn't load, offline | S1, S3, and the last list seen with the offline banner. Labels already on the list still print offline |
| A number can't be saved (connection drops) | It stays on the phone with "Not saved yet" and is sent when back online. If someone counted that part meanwhile, it asks (see Refusals) |
| Label list empty | "Scan or search for a part" with **Add many** |
| Every part has a barcode | "Every part has a barcode" |
| Over 500 labels | "500 at a time" and Print is off until it's lower; **Add many** adds the first ones that fit and says how many are left |
| Shop with no stock | "No stock to count" |
| No shelf spots at all | One shelf, "All parts" |
| Count with no differences | "Everything matches" and **Finish count** |
| Finished or thrown away while open | The refusal, then the shelf count page |
| Role lowered, removed, suspended | S6 and the usual banners |

#### Edge cases

- **Sold while counting:** app 14, counted 12, then 1 sold (app 13). Finish: 13 − 2 = 11.
- **Delivery while counting:** app 5, counted 5, then 10 received. Finish: nothing to change, 15 stays.
- **Sale recorded late:** the part left before it was counted, the sale was typed after. The count takes it off twice. The (i) on the start page warns about this; counting that part again fixes it.
- **Corrected by hand after it was counted:** Count again, so it's never fixed twice.
- **Two people count the same part:** the second is told and picks. Never added together silently.
- **The same tap twice, or a retry:** the request key gives the first answer. `add` never adds twice.
- **Two people finish at once:** one wins, the other sees "This count is finished."
- **Someone sells while it is finishing:** one waits for the other; both are right after.
- **A part added, moved to another shelf, or transferred in during the count:** it shows on its shelf as not counted, or keeps its number.
- **A part archived after it was counted:** its count is 0 already, so it is left out.
- **A typed 1,000 for 100:** differences of more than 100 parts or J$100,000 are first in the list, with an amber mark.
- **A barcode with 13 digits, or 12 with a 0 in front:** the label prints what is saved, and the camera finds both spellings.
- **Very long names, accents, &, < and quotes** print as typed. A name can't break out of its label.
- **A store code from an upload with 60 letters or an accent** prints as a square.
- **iPhone, Android and desktop print windows** differ. Each part of a label stays inside its label with 2 mm to spare, so a small shift still reads.

#### Scenario list

**P** phone 393×852, **T** tablet 820×1180, **D** desktop 1440×900. **A** = server check.

| # | Scenario | Sizes |
|---|---|---|
| 1 | Open Print labels from an item, Stock and More | P T D |
| 2 | Add parts by scan, search, no barcode, and a shelf; the same part twice; remove one | P D |
| 3 | Amounts by − + and typing; one for each in stock; 0; over 500 | P D |
| 4 | Sheet of 30: 1, 30 and 31 labels; start at label 7 | D |
| 5 | Label roll: one label a page | D |
| 6 | Price on and off; part with no price; cost never on paper | P D |
| 7 | Every printed code read back by our own camera reader: barcode, SKU, long code as a square | D |
| 8 | A code that clashes with another part; both clash | D A |
| 9 | Long names, symbols, no brand, no number | D |
| 10 | The label list after reload, another shop, another business, sign-out | P |
| 11 | Start a count; a second one in the same shop; one in each of two shops | P D A |
| 12 | Open the count from Home, More and Stock ⋯ | P T D |
| 13 | Shelves: order, capitals and spaces, none at all, no shelf spot | P A |
| 14 | Count a shelf by tapping; 0; change; back to not counted | P D A |
| 15 | Count by scanning: same part three times, next part, part from another shelf, unknown code | P |
| 16 | Add to a counted part; the same after a sale | P A |
| 17 | None left: asks, sets 0, skips one counted meanwhile | P D A |
| 18 | Two people on the same part and on the same shelf | P A |
| 19 | Leave and come back the next day: everything kept | P |
| 20 | Connection drops while saving; comes back | P |
| 21 | Check page: the worked example in done test 1 | P D A |
| 22 | Sale, delivery, return, transfer and faulty return after counting | A |
| 23 | Correction and undo after counting; would go below 0 | P A |
| 24 | Finish: only differences change; not counted stay; moves and their total agree | P D A |
| 25 | Finish twice, two at once, a number saved while finishing, a sale while finishing | A |
| 26 | Someone counts after the check page opened | D A |
| 27 | Undo one correction from a finished count | D A |
| 28 | Throw away: asks, nothing changes | P D A |
| 29 | A finished count opened later; from a move | P D |
| 30 | Staff: can count and print; no start, check or finish button; typed address; server 403; no app number, difference or cost in any answer | P D A |
| 31 | Another business's or shop's count, part or id | A |
| 32 | Suspended, closed business, closing a shop with a count running | P A |
| 33 | Missing costs: "2 with no cost" | D A |
| 34 | Empty, loading, couldn't load, offline | P D |
| 35 | The old app's calls still work with the new server | A |
| 36 | 10,000 parts, 2,000 different: check under 1 second, finish under 10 | A |
| 37 | Look check, dark and light, long names, large amounts | P T D |

#### Done tests

1. A shop with 48 parts, 43 counted:

| Part | App had | Counted | Since | Shows | After finishing | Cost each | J$ |
|---|---|---|---|---|---|---|---|
| Front brake pads | 14 | 12 | 1 sold | −2 | 11 | J$3,000 | 6,000 missing |
| Spark plug | 44 | 40 | none | −4 | 40 | J$550 | 2,200 missing |
| Wiper blade | 2 | 0 | none | −2 | 0 | J$900 | 1,800 missing |
| Headlight bulb | 5 | 6 | none | +1 | 6 | J$800 | 800 extra |
| Oil filter | 9 | 8 | corrected to 8 | Count again | 8 | J$700 | not counted in |

   The page says **Missing 8 · about J$10,000**, **Extra 1 · about J$800**, **38 the same · 5 not counted**. Finishing writes exactly 4 moves.
2. Scenarios 1–37 pass in `pnpm check:partners` (new `e2e/partners-labels.spec.ts` and `e2e/partners-count.spec.ts`), `pnpm check:partners:api`, the race checks and the unit tests.
3. After every count test, `partners.check_on_hand()` finds nothing: counts and moves agree.
4. All earlier partners checks still pass. The migration replays from empty on the test copy.
5. After go-live, on real paper: one sheet of 30 and, if the shop has one, a label roll. Labels sit inside their stickers, and an Android phone, an iPhone and a USB scanner read them.

**Going live, in this order:** database file, server function, app. Slices 2 and 3 go first.

#### New drawings for slice 4

| Prompt | Screen | Shows |
|---|---|---|
| Phone 60 | L1 Print labels | 4 parts, 24 labels |
| Phone 61 | C1 Shelf count | Running, 26 of 48 |
| Phone 62 | C2 Count a shelf | Aisle 1, Bin 2: 5 of 8 |
| Phone 63 | C3 Check and finish | 4 different |
| Desktop 57 | L1 Print labels | List and the sheet preview |
| Desktop 58 | C1 Shelf count | The same, with shelves as a table |
| Desktop 59 | C2 Count a shelf | The same, as a table |
| Desktop 60 | C3 Check and finish | The same, as a table |

Built from drawn parts, no drawing needed: the number sheet (Correct the count), the camera's own messages, Add many, the throw-away sheet, Finish's question, Home's row, no count running, and a finished count.

All eight drawn on 22 Dec 2026 and compared with the prompts: every name, number and total is right. Phone project 11502744826090261108: 60 `4e9bffee13a34881908ac6f1fc32e1bb`, 61 `6ed180e5aaea43da9292c676c062e819`, 62 `cec5dffacd5548bb92777f02656cf342`, 63 `493388927e464d8999cb72d722fb724f`. Desktop project 9179282005204682940: 57 `91457f45d1cb44d6adabb5e87ea1f165`, 58 `d7efb0421926479db1b8900bd692400a`, 59 `bedb81c9b0f640259121e46e147e6440`, 60 `f4fc81cb0df3461ebfe6ac44b78513aa`.

Slips to fix in code (15.1 also applies):
- **Phone 60–63:** the title sits in the middle on three and on the left on one: use the app's own top bar.
- **Phone 60 and 62, desktop 57 and 59:** the numbers and dashes sit off centre in their boxes: centre them.
- **Phone 62:** the ticks are pale cyan: green, as on 61.
- **Phone 62 and 63, desktop 59 and 60:** the wiper is a brush or a cloud: the app's own wiper icon. The unknown-part cube is a box on phone 60: the cube.
- **Desktop 57, 59 and 60:** names are written "Front brake pads / Toyota": brand goes under the name, as on Stock.
- **Desktop 58–60:** the rail has no Reorder or Sales: use the app's own rail. Desktop 57's Sales icon is a till: the app's bar chart.
- **Desktop 57:** the preview paper is lilac and leaves out the part number: white, with exactly what prints.
- **Desktop 58:** the shelves have no icon tile, and "Scan a part" has teal text: add the tile as on phone 61, dark ink text.
- **Desktop 59:** the pencil has no button around it: use 60's.
- **Desktop 59, how it works:** the number box is typed in directly and saves on Enter or when leaving it; the next box is one Tab away. No sheet is needed there.

### 16.11 Slice 4 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The database was rebuilt from empty with the new file; the database, server and race checks ran on that fresh copy. Database and race checks: all pass. Server checks: 653 of 653. Server unit tests: 14 of 14. App unit tests: 30 of 30.
- Screen checks at three sizes: 48 new ones and 243 older ones pass. Three checks were corrected on the way, not the app: staff now have a ⋯ menu on Stock (Print labels, Shelf count, no Download), one search matched a fake part's name, and one relied on random business names. The corrected ones were run again on their own.
- Speed with 10,000 parts: check page 60 ms, shelves 52 ms, labels 25 ms, finishing 421 ms.
- **Review:** 9 problems found and fixed. The biggest two: a number counted without a connection and sent after a sale put the stock wrong, and "Replace with" after Add more offered only the added amount. Also: numbers lost silently when a count ended, None left above 200 parts, the wrong words after finishing from Not counted, a refused scan nobody saw, a rescan starting from a refused number, the buzz on single scans, and a receipt printing as labels.
- **Decided while building:** numbers not sent yet stay on the device through a business switch or sign-out, and go only when access is lost or the count ends (which says so). Shelf count and Check and finish name the numbers that were refused, with a button to sort each out.
- **Not run:** real label paper, a real label printer, a real phone. Print one sheet and one roll label and scan them before relying on them.

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` server function; 3) the app. Slices 2 and 3's database files go first.

### 16.12 Slice 5: Bulk price change (planned 22 Dec 2026)

**Goal:** when costs rise, the owner changes many prices in about a minute, sees each old and new price first, and can put them back.

**How we know it worked:**
- From Stock, raising every price from one supplier by 8% takes 5 taps and one number.
- Nothing is saved that wasn't on screen first.
- A mistake is put back with one tap, without touching prices changed since.

**In this slice:** picking many parts on Stock, a Supplier filter on Stock, the Change prices page, past changes with Undo, and a price history for each part.

**Not in this slice:** prices set from cost plus a percentage, planned or timed changes, sale prices that end by themselves, different prices for different customers, changing costs in bulk.

**Added while planning:** the Supplier filter (costs usually rise one supplier at a time), Undo, and **Print labels** after a change (a shelf label with a price on it is now wrong).

**Who can use it:** owners and managers. Staff see today's price only: no button, no history, and the server says 403. While suspended: past changes and history only.

#### Rules

- **P1-43. How a price is worked out.** Raise or lower by a percent (0.01 to 500 up, 0.01 to 99 down, 2 decimals at most) or by J$, then to the nearest J$1, J$10 (chosen), J$50 or J$100. Exactly half goes up.
- **P1-44. Rounding never turns a change around.** If a raise would end at or under the old price, or a cut at or above it, the part stays as it is and says "No change".
- **P1-45. A cut never ends at J$0 or below.** That part stays as it is and says "Too low to cut".
- **P1-46. A part with no price** stays without one and says "No price", until someone types one.
- **P1-47. Any new price can be typed by hand.** A typed price stays when the percent or rounding changes, isn't rounded, and can be reset. 0 is allowed when typed, as in Edit item.
- **P1-48. Below cost is a warning, never a stop.** Shown when the new price is under the saved cost. No saved cost: no warning.
- **P1-49. What's saved is what was on screen.** The app sends each part's old and new price. If a price was changed by someone else meanwhile, or a part was archived, nothing is saved, the list shows today's prices and says how many moved.
- **P1-50. All or nothing.** Up to 5,000 parts in one change, from one shop or several.
- **P1-51. Every price change is kept from now on:** by hand in Edit item, by a stock list, by a bulk change or by its Undo. Old price, new price, who, when. The first price of a new part isn't a change. These records can't be edited or deleted.
- **P1-52. Undo** puts back the old price of every part whose price is still the one this change set. A part changed since keeps its price and is counted: "44 put back, 2 changed since". A change is undone once. An undo can't be undone.
- **P1-53. Sales already made keep their price.** A Sell list that is open keeps what it shows and notes the new price (as today).

#### Data

One new migration.

| Change | Detail |
|---|---|
| **New table `partners.price_change`** | `id`, `business_id`, `how` (raise, lower, typed, undo), `by_percent`, `by_amount`, `round_to`, `parts`, `undoes_id` (unique), `created_by`, `created_at` |
| **New table `partners.price_log`** | `id` (number), `business_id`, `location_id`, `stock_item_id`, `old_jmd`, `new_jmd` (each can be empty), `source` (edit, upload, bulk, undo), `change_id`, `created_by`, `created_at`. Unique `(change_id, stock_item_id)`. No edits or deletes. |

- Row security on, no direct access, functions only for the server role, as in the rest of `partners`.
- `edit_item` and `load_upload` are replaced so they write to `price_log`. Nothing else about them changes.

#### Server

| Call | Who | Does |
|---|---|---|
| `GET /b/:business/stock` | member | Takes `supplier` too, and `openOnly` (not the parts of closed shops) |
| `GET /b/:business/labels` | member | Takes `change` too: the parts of one price change |
| `POST /b/:business/prices/parts` | manager+ | Reads only. `{ ids }` (1–5,000) or `{ filter }` (the same as Stock's). By ids it gives `parts`: `{ id, name, brand, partNumber, shopId, price, cost }`; by filter it gives only their `ids`, at most 5,000 by name. Both with `total`. Archived parts and closed shops are left out |
| `POST /b/:business/prices` | manager+ | `{ how, percent, amount, round, items: [{ id, was, price }] }`. 409 `prices_moved` with how many. 2 MB at most |
| `GET /b/:business/prices` | manager+ | Past changes, newest first, 50 a page |
| `GET /b/:business/prices/:id` | manager+ | One change and its parts, 100 a page: old, new, today's price |
| `POST /b/:business/prices/:id/undo` | manager+ | `{ back, kept }` |
| `GET /b/:business/stock/:item/prices` | manager+ | That part's history, newest first, 50 a page |

- Prices are worked out in the app, in cents and whole numbers, so 8% of J$850 is never a cent off. The server checks each new price is allowed and different from the old one.
- **Locks:** shops, then parts by id, as everywhere else, so a sale and a price change never wait on each other in a circle.
- **Speed:** 5,000 prices save in under 3 seconds.

**State:** the picked parts, the percent, the rounding and typed prices are kept on the device for that person and business, for a day. They go when the change is saved, on Clear, or on sign-out. Picking is in the address (`/stock?pick=prices`), so Back leaves it.

#### Screens

**N1. Stock, picking parts (changed)**

| | Layout |
|---|---|
| **Way in** | Stock ⋯ → **Change prices**.. |
| **Top** | Title "Pick parts", a round ✕ to leave. Search, chips and filters stay and work as before; picked parts stay picked. |
| **Under the chips** | **Pick all 48** (all that match, not only those loaded). When all are picked: **Unpick all**. |
| **Rows** | A tick box first; tapping anywhere on the row ticks it. Price at the right. |
| **Bottom, always there** | "6 picked" and **Change prices** |

**N2. Change prices (new)**

| | Layout |
|---|---|
| **Top** | Back to picking; ⋯ → **Past changes**, **Clear the list** |
| **The change** | Switch **Raise / Lower**; a number box with **% / J$** beside it; "Round to" J$1 · J$10 · J$50 · J$100 |
| **Total** | "5 go up · 1 stays the same" |
| **List** | Chips when there's something in them: **All 6** · **Below cost 1** · **Not changing 1**. Rows: part icon, name, brand, old price crossed out, new price bold. Amber "Below cost J$980". A tap opens **New price** (cost, price now, a box, Use J$4,860 to reset, Take off the list). |
| **Bottom** | **Change 5 prices** |

Tablet and desktop: a table (Part, Cost, Now, New as a box, Change, ✕) on the left and the change on the right, as on Print labels.

**N3. A saved change (built from drawn parts)**

"Raised 8%" · "22 Dec, 3:15 pm · Olive Owner · to the nearest J$10". Rows with old and new. **Undo** and **Print labels**. After an undo: "Put back 22 Dec by Olive Owner" and no Undo. **Past changes** is a plain list of these.

**N4. Price history (built from drawn parts)**

A sheet from the item's ⋯: "J$4,500 → J$4,860 · 22 Dec · Olive Owner · With 4 others".

**Every state**

| State | What shows |
|---|---|
| Nothing picked | N2: "Pick the parts first" with **Pick parts** |
| No number yet | Rows show today's price; the button is off |
| Nothing would change | "Nothing would change" and the button is off |
| Over 5,000 match | "5,000 at a time. Use a filter to pick fewer." |
| Someone changed prices meanwhile | "2 prices changed since you opened this. Check the list." and those rows are marked |
| Part archived or shop closed meanwhile | It leaves the list: "1 part is no longer in stock" |
| Offline | The list stays; the button is off |
| Save's answer was lost | The same request is sent again and saves once |
| No past changes | "No price changes yet" |
| Every price was changed since | Undo says "All of these were changed since." and does nothing |
| Made staff while open | S6 |

#### Drawings (Stitch, 22 Dec 2026)

| Screen | Phone (project 11502744826090261108) | Desktop (project 9179282005204682940) |
|---|---|---|
| **N1 Pick parts** | 64 `9b3ebec8adbf4c64bb868819065f07c5` | 61 `9208a1c448644f4a9a13101c9bd4c8b6` |
| **N2 Change prices** | 65 `cff1322c64b947788fafe1d080c45a6d` | 62 `00749f00514a47eab38d55f9e497bac5` |

**Slips in the drawings; the app keeps its own way:** centred titles on the phone, chips and buttons under the smallest size, "Front brake pads / Toyota" on one line, the wiper drawn as a brush, other brake, Reorder, Sales and logo icons, the % / J$ switch falling outside its card, chips coloured by status, and a top bar that stops short.

#### Decided while building

- **Undo asks once** in a small sheet, because an undo can't be undone.
- **Suspended:** Stock ⋯ says "Price changes" and opens Past changes.
- **Print labels after a change** turns "Show the price" on. With parts in several shops, it asks which shop. Over 500 labels, the next ones come the next time.
- **A lost answer, then a different list:** Past changes opens with "Your last price change was already saved."
- **A part changed since the page opened** says "Was J$850".
- **Pick all couldn't be counted:** "Couldn't count these parts" and **Try again**.

#### Scenario list

**P** phone, **T** tablet, **D** desktop, **A** server check.

| # | Scenario | Sizes |
|---|---|---|
| 1 | Stock ⋯ → pick → change → saved, the worked example | P T D A |
| 2 | Pick by row, by Pick all with a filter, by supplier; search keeps what was picked; unpick | P D |
| 3 | Pick all with more than are loaded; over 5,000 | P A |
| 4 | Leave picking with ✕ and Back; reload while picking and on N2 | P |
| 5 | Raise and lower, % and J$, each rounding; half; cents | P D + unit |
| 6 | No change by rounding, too low to cut, no price | P + unit |
| 7 | Type a price, change the percent, reset, take off the list; 0; 3 decimals; letters | P D |
| 8 | Below cost: chip, warning, still saves; no cost | P D |
| 9 | Someone changed a price; archived a part; closed the shop | P A |
| 10 | Double tap, lost answer, the same key with other prices | P A |
| 11 | Undo all; undo with some changed since; twice; undo of an undo; two people at once | P D A |
| 12 | Past changes, open one, 100+ parts | P D A |
| 13 | History: by hand, stock list, bulk, undo; none; a new part | P A |
| 14 | Print labels after a change; two shops | P D |
| 15 | Two shops in one change | D A |
| 16 | Staff: no button, typed address, 403; made staff while open | P A |
| 17 | Suspended: look only. Closed: refused | P A |
| 18 | Another business's part, supplier or change | A |
| 19 | Empty, loading, couldn't load, offline | P D |
| 20 | A sale while prices change; Sell list keeps its price; old sales unchanged | A |
| 21 | Switch business, sign out: nothing left over | P |
| 22 | 5,000 prices under 3 seconds; the page stays quick | A D |
| 23 | The old app's calls still work | A |
| 24 | Look check, long names, big amounts, light and dark | P T D |

#### Done tests

1. Six parts, raise 8%, nearest J$10:

| Part | Cost | Now | New | Shows |
|---|---|---|---|---|
| Front brake pads | J$3,000 | J$4,500 | J$4,860 | +J$360 |
| Spark plug | J$550 | J$850 | J$920 | +J$70 |
| Car battery | J$13,600 | J$17,000 | J$18,360 | +J$1,360 |
| Engine oil | J$4,700 | J$6,200 | J$6,700 | +J$500 |
| Wiper blade | J$980 | J$900 | J$970 | Below cost |
| Fuse 10A | J$25 | J$40 | J$40 | No change |

   "5 go up · 1 stays the same", **Change 5 prices**. Undo puts all five back.
2. Scenarios 1–24 pass (new `e2e/partners-prices.spec.ts`, server checks, unit tests), and all earlier partners checks still pass.
3. The migration replays from empty.

### 16.13 Slice 5 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The database was rebuilt from empty with the new file; the database, server and race checks ran on that fresh copy. Database and race checks: all pass. Server checks: 728 of 728. Server unit tests: 15 of 15. App unit tests: 37 of 37.
- Screen checks at three sizes: 27 new ones and 291 older ones pass. Three checks were corrected on the way, not the app: each looked for a name that also shows elsewhere on the page, or didn't wait for a label to be added. They were run again and pass.
- All 24 scenarios in §16.12 are covered by these checks.
- Speed with 5,000 prices: list 95 ms, save 558 ms, undo 402 ms.
- **Review:** 6 problems found and fixed: slow typing with a big list, an old save's key wiping a new list, labels past the first 500 out of reach, labels after a change without the price, Pick all disappearing when it couldn't load, and a closed shop's parts offered for picking.
- **Not run:** a real phone, and real label paper (as in §16.11).

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` server function; 3) the app. Slices 2, 3 and 4's database files go first.

### 16.14 Slice 6: Hold a part (built 22 Dec 2026, results in §16.15)

**Goal:** a customer calls, the counter puts the part aside in under 20 seconds, and nobody sells it to someone else by mistake.

**How we know it worked:**
- From the part's page, a hold takes 2 taps, a name and Save.
- A held part can't be sold to someone else unless the hold is let go.
- A hold that runs out frees the part by itself, with nobody doing anything.
- A day or two after a hold runs out, nothing about the customer is left.

**In this slice:** holding a part, the Holds page, selling a held part, changing or ending a hold, Call and WhatsApp, a warning when held parts are missing.

**Not in this slice:** deposits or part payments, a customer list, orders for parts that aren't in stock, automatic reminders to the customer, holding online from Roam Plug.

**Who can use it:** owners, managers and staff (it's a counter job). While suspended: look only. Roam's own people never see a customer's name or phone.

#### Rules

- **P1-54. A hold doesn't change the count.** The parts are still in the shop. **Free to sell = in stock − held.**
- **P1-55. What a hold has:** the part, how many, the customer's name (1–80 letters), a phone if given, when it ends, and today's price. The price is kept, because that's what the customer was told.
- **P1-56. When it ends:** 2 hours, Today, Tomorrow (chosen), 3 days, or a day up to 30 days away. A day means the end of that day, Jamaica time.
- **P1-57. Only free parts can be held.** The same for making a hold bigger or holding again after it ran out.
- **P1-58. Sales and moves to another shop can't take held parts.** "1 free to sell. 2 are held."
- **P1-59. Selling a held part** uses that hold: its number, its price. It ends the hold. If the customer takes fewer, the rest are free again. If they take more, the extra must be free.
- **P1-60. A count is never refused because of a hold.** Correct the count, a shelf count, a stock list and Undo say what's really there. If that leaves fewer than are held, those holds say "Only 1 in stock" on Holds and Home, so someone can call the customer.
- **P1-61. A hold that runs out** frees the parts at that moment. It stays on Holds as "Ran out" for one day, so it can be held again or sold.
- **P1-62. The customer's details** are erased at once when a hold is sold or let go. After it runs out they stop showing after 24 hours and are erased by the next night's tidy-up. What stays for 90 days: the part, how many, when, and who did it.
- **P1-63. The customer's details never go** into a web address, a log, an email, a download, a receipt, a move, a saved answer or Dominion.
- **P1-64. Low stock and Time to reorder** still go by what's in stock, not by what's free. The sale lowers the count as always.
- **P1-65. At most 500 holds at once** in a business, so the page always has them all.
- **P1-66. Undoing a sale** made from a hold puts the parts back as free. The hold doesn't come back.
- **P1-67. A part with a hold can't be archived.** Let it go first.

#### Data

One new migration.

| Change | Detail |
|---|---|
| **New table `partners.hold`** | `id`, `business_id`, `location_id`, `stock_item_id`, `qty`, `price_jmd`, `customer_name`, `customer_phone`, `until`, `status` (held, sold, let_go, ran_out), `created_by`, `created_at`, `changed_at`, `ended_by`, `ended_at`. A name is there only while the status is held. |

- Row security on, no direct access. Even the server role reads it only through the functions.
- "Ran out" is worked out from the time, so no timer is needed for the part to be free.
- `record_sale`, `transfer`, `archive_item`, `item_json`, `counts_json`, `home_tiles`, `count_parts` and `clean_up` are replaced. Nothing else about them changes.

#### Server

| Call | Who | Does |
|---|---|---|
| `GET /b/:business/holds` | member | `shop` or `item`. Every hold, the soonest to end first, and those that ran out in the last 24 hours |
| `POST /b/:business/holds` | member | `{ itemId, qty, name, phone, hours or day }`. 409 `not_free` with how many are free |
| `PATCH /b/:business/holds/:id` | member | Any of `{ qty, name, phone, hours or day }`. The new number must be free |
| `DELETE /b/:business/holds/:id` | member | Let it go |
| `POST /b/:business/sales` | member | Each line can have a `holdId`. 409 `hold_ended` when someone sold it or let it go |

- **Locks:** the part first, then its holds, as in every other stock function. Two people can't hold or sell the same last part.
- Answers give ids and counts only, because they are saved for 7 days so that a repeat is safe.
- Searching by customer happens on the device, so a name is never in an address.
- Every part in a list now has `held`.

#### Screens

**H1. Hold a part (new sheet)**

| | Layout |
|---|---|
| **Way in** | The part's page ⋯ → **Hold for a customer** (desktop: a button too); Holds → **Hold a part**, which asks for the part first |
| **Top** | The part, "3 in stock · 1 held · 2 free" |
| **Fields** | **How many** (stepper, up to what's free); **Customer's name**; **Phone** (optional); **Until** chips: 2 hours · Today · Tomorrow · 3 days · Pick a date; under them, the day in words: "Until the end of Wed 23 Dec" |
| **Bottom** | Cancel · **Hold 1** |

**H2. Holds (new page)**

| | Layout |
|---|---|
| **Way in** | Home: a row "Held for customers · 3"; Stock ⋯ → **Holds**; the part's page |
| **Top** | Back; title "Holds"; **Hold a part** |
| **Search** | "Customer or part", when there are more than 5 |
| **List** | Groups when there's something in them: **Missing**, **Ends today**, **Later**, **Ran out**. Each: part icon, part name, "2 for Andre Brown", when it ends. The shop when All shops is on. |
| **A tap** | Opens the hold: price, phone with **Call** and **WhatsApp**, who made it and when; **Sell**; ⋯ → **Change**, **Let it go** |

Tablet and desktop: a table (Part, Customer, Phone, How many, Price, Until) with **Sell** and ⋯ on each row.

**H3. Changed screens (built from drawn parts)**

| Screen | Change |
|---|---|
| Part's page | Under the ring "1 held". A card "1 held for customers" with **See holds**. The Sell button is off when nothing is free and nothing is held. |
| Stock | "1 held" in small text on the row |
| Sell | When a part has holds, **Take from**: "Free (2)" or "Andre Brown · 1". Selling from a hold starts with it picked. |
| Move to another shop | Up to what's free |
| Correct the count, Count a part | "2 are held. Count them too." Saving fewer than are held is allowed, with a warning first |
| Home | A row with how many, red "1 missing" when there is one |

**Every state**

| State | What shows |
|---|---|
| No holds | "Nothing is on hold" with **Hold a part** |
| None free | "None free to hold" and the button is off |
| Someone took the last one meanwhile | "Only 1 is free now" and the number can be changed |
| Hold sold or let go by someone else | "This hold has ended" and it leaves the list |
| Ran out while selling | Still sells if the part is free |
| Missing | "Only 1 in stock" in red |
| Offline | The last list stays; buttons are off |
| Loading, couldn't load | S1, S3 |

#### Drawings (Stitch, 22 Dec 2026)

| Screen | Phone (project 11502744826090261108) | Desktop (project 9179282005204682940) |
|---|---|---|
| H1 Hold a part | 66 `3bb05cd26b074e349a347ff40e959107` | 63 `e6e1477f1169482f922b42e562188e2c` |
| H2 Holds | 67 `4c2b7d8dae7e44c1b892f033894963e6` | 64 `5354f30b1567408980e5fd6b43e410be` |

**Slips in the drawings; the app keeps its own way:** a search box with only 5 holds (the rule is more than 5), chips and buttons under the smallest size, "Car battery / Yuasa" on one line, other part and logo icons, a round Hold icon tile in the sheet's title, a menu without Reorder and Sales.

#### Scenario list

| # | Scenario | Sizes |
|---|---|---|
| 1 | Hold from the part's page → Home, Stock and Holds show it → sell it, the worked example | P T D A |
| 2 | Every "until" choice; past midnight; 30 days; yesterday and 31 days refused | P A |
| 3 | No name; spaces only; long name; good and bad phone; no phone | P A |
| 4 | Hold more than are free; the last one taken meanwhile | P A |
| 5 | Sell to someone else: refused, then allowed after letting go | P D A |
| 6 | Sell a hold: all, fewer, more; the price kept after a price change | P D A |
| 7 | Take from: free or a hold; two holds on one part; a sale with held and free parts | P D A |
| 8 | Hold ran out: free at once; hold again; sell it; gone after 24 hours | P A |
| 9 | Change number, name, phone and end | P D A |
| 10 | Let it go; twice; someone else did it | P A |
| 11 | Move to another shop with holds | P A |
| 12 | Count lower than held: by hand, shelf count, stock list, Undo; Missing shows; selling one of two | P D A |
| 13 | Call and WhatsApp | P D |
| 14 | Search by customer, phone, part | P D |
| 15 | All shops and one shop; two shops | D A |
| 16 | Archive refused | A |
| 17 | Undo a sale from a hold | A |
| 18 | Staff can do all of it; suspended looks only; closed refused | P A |
| 19 | Another business's part or hold; not signed in | A |
| 20 | The customer's details: gone after sold, let go and ran out; not in moves, sales, downloads, Roam's pages, saved answers | A |
| 21 | Double tap, lost answer, the same key with another body | P A |
| 22 | Two people at once: hold and hold, hold and sell, sell and let go | A |
| 23 | Empty, loading, couldn't load, offline | P D |
| 24 | Low stock and Time to reorder don't change with a hold | A |
| 25 | The old app's calls still work; 500 holds; Stock stays quick with 10,000 parts | A |
| 26 | Look check, long names, big amounts, light and dark | P T D |

#### Done tests

1. Front brake pads: 3 in stock, J$4,500. Hold 2 for Andre Brown until tomorrow: "3 in stock · 2 held · 1 free". Selling 2 to someone else says "1 free to sell. 2 are held." The price goes to J$4,860. Selling the hold records 2 at J$4,500, leaves 1 in stock, 0 held, and Andre Brown is nowhere in the database.
2. Scenarios 1–26 pass (new `e2e/partners-holds.spec.ts`, server and race checks), and all earlier partners checks still pass.
3. The migration replays from empty.

### 16.15 Slice 6 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The database was rebuilt from empty with the new file; the database, server and race checks ran on that fresh copy. Database and race checks: all pass. Server checks: 829 of 829. Server unit tests: 16 of 16. App unit tests: 42 of 42.
- Screen checks at three sizes: 24 new ones and 318 older ones pass. One older check was updated because the Stock menu now has Holds in it.
- All 26 scenarios in §16.14 are covered by these checks.
- Speed: 500 holds 23 ms, Stock 31 ms, Home 12 ms.
- Compared with the four drawings at phone and desktop size. The slips the app doesn't copy are listed in §16.14.
- **Found and fixed in the review:** a price typed in a sale from a hold was lost after a reload; a hold kept without a price didn't use the part's price; an old error stayed after the number was changed; the Sell button broke over two lines on a tablet; the day's box opened below the edge of the sheet on a phone.
- **A check that could fail by chance (fixed):** the morning email check looked for a phone's digits in random ids too.
- **Not run:** a real phone, and a real WhatsApp message or call.

**Decided while building:**
- The device keeps only a hold's number in the unfinished sale, never the customer's name.
- A WhatsApp message to the customer has no name in it, because the message travels in a web address.
- Closing a shop lets its holds go. Closing the business erases the customers' details in the next night's tidy-up.

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` server function; 3) the app. Slices 2 to 5's database files go first.

### 16.16 Slice 7: Item photos (planned 22 Dec 2026)

**Goal:** anyone in the shop can see what a part looks like, so they pick the right one and can judge a used one without walking to the shelf.

**How we know it worked:**
- From the part's page, a photo is on the part in 3 taps and under 10 seconds on a normal phone connection.
- Stock, Sell, Shelf count and Holds show the picture where the icon was, and open as fast as before.
- A deleted photo is gone from the app at once and from storage within two days.

**In this slice:** up to 4 photos for each part, taking or choosing them, a full-screen look at them, choosing the main one, deleting, Roam's own picture when the shop has none, and a "No photo" filter.

**Not in this slice:** photos shown to customers in Roam Plug, sending a photo to a customer, video, drawing on photos, cleaning the background, photos in a stock list upload, photos on receipts and labels, photos of a fault.

**Added while planning:**
- **Roam's catalogue pictures.** Roam already has pictures of 70 parts (live, read-only, 22 Dec), all made by AI from diagrams. A linked part shows its picture with no work from the shop, always marked **Example**, because it isn't the part on the shelf.
- **The "No photo" filter,** so a shop can walk the shelves and fill the gaps.

**Who can use it:** everyone in the business sees photos. Owners and managers add, reorder and delete them, as with the rest of a part's details. While suspended: look only. Roam's own people don't see them in Roam Plug Admin.

#### Rules

- **P1-68. Up to 4 photos for a part.** The first is the main one: it's the one in lists.
- **P1-69. What shows, in order:** the shop's main photo; else Roam's ready catalogue picture for the linked part, marked "Example" on the part's page; else the part icon, as today. A hidden or failed catalogue picture never shows.
- **P1-70. A catalogue picture is never copied** into the shop's photos and doesn't count as one of the 4. The first real photo replaces it. The "No photo" filter still finds that part.
- **P1-71. Photos are made small on the phone before they're sent:** 1,600 px on the longest side for looking, and a 320 px square for lists. Both are drawn again from the picture, never the original file.
- **P1-72. Where a photo was taken is never sent or kept.** Drawing it again drops the place, time and phone model. The server refuses a file that still has them.
- **P1-73. JPG, PNG and WebP.** The server looks inside the file, not at its name, and refuses anything else, anything over 1.5 MB for both sizes together, and pictures over 1,600 px. A picture the phone or computer can't open says so before anything is sent.
- **P1-74. A photo is on the part only when both sizes are stored.** If the connection drops, nothing half-done shows, and Try again never adds it twice.
- **P1-75. Delete** takes the photo off the part at once; the next one becomes the main one. It can't be undone, so the app asks first.
- **P1-76. Moving parts to another shop:** if the move makes a new part there, or the part there has no photos, it gets the same photos. The file is deleted only when no part uses it.
- **P1-77. Archived parts keep their photos** and can't get new ones.
- **P1-78. Photos change nothing else:** not the count, the price, the moves or the "last changed" order in Stock.

**Privacy**
- The files sit in Roam's public picture storage, like shop logos and car pictures, so lists open fast. The address is long and random, isn't listed anywhere, and holds no shop or part name. Someone who already has the full address could open it without signing in. That's acceptable for pictures of parts; the screen says **"Photograph the part only"** the first time.
- A deleted photo's address can keep working for up to a day in caches. It leaves the app at once.
- When Roam Plug later shows stock to customers, that plan must add a check of these photos by Roam staff first.

#### Data

One new migration.

| Change | Detail |
|---|---|
| **New table `partners.photo`** | One row per stored picture: `id`, `business_id`, `big_key`, `small_key`, `width`, `height`, `bytes`, `created_by`, `created_at`, `stored_at` (empty until both files are in). |
| **New table `partners.item_photo`** | `stock_item_id`, `photo_id`, `business_id`, `place` (1–4). Unique `(stock_item_id, photo_id)` and `(stock_item_id, place)`, the second checked at the end of the change so they can swap. |
| `list_stock`, `price_parts` | Take `noPhoto`. Their conditions must stay the same as each other |
| `item_json`, `list_holds`, `count_parts` | Add `photo`: the small picture's key, or the catalogue one with `example: true` |
| `get_item` | Adds `photos`, every one in order |
| `transfer` | Copies the photo rows (P1-76) |

- Row security on, no direct access, functions only for the server role, as in the rest of `partners`.
- The database keeps file names only, never an address. The app builds the address (`mediaPublicUrl`).
- `partners` reads `public.part_picture` through one small function that gives a ready picture's key for a part, and nothing else from that table.
- **Index:** `item_photo (stock_item_id, place)` serves every list; `item_photo (photo_id)` serves the clean-up.

#### Server

| Call | Who | Does |
|---|---|---|
| `POST /b/:business/stock/:item/photos` | manager+ | The two pictures in one request. Answers with the part's photos. 409 `too_many_photos` when there are 4 |
| `PATCH /b/:business/stock/:item/photos` | manager+ | `{ order: [ids] }`, the whole list. 409 `photos_changed` when someone else changed them |
| `DELETE /b/:business/stock/:item/photos/:photo` | manager+ | Takes it off the part |
| `POST /jobs/photo-clean-up` | the database's timer | Deletes stored files that no part uses |

- **Through our server, not straight to storage.** After P1-71 the pair is about 0.3 MB, so one request can check, store and attach it. Sending straight to storage would need three requests and a new address on the live storage settings. The other purposes' direct path stays as it is.
- **Order of work:** 1) the database checks the person, part and room, and writes the `photo` row under an id made from the request key; 2) the server stores both files under names built from that id; 3) the database marks it stored and puts it on the part, with the part locked. A repeat finds the same id and gets the same answer. Two people adding the 4th photo: one gets 409.
- **The request fingerprint** in `app.ts` reads every body as text. This call must use the raw bytes instead, and has its own 2 MB limit; the 64 KB limit stays for all others.
- **File rules:** in `partners/photos.ts` (JPG/PNG/WebP, looked at from the inside). No row in the shared `purposes.ts`: that list is for files sent straight to storage. Names: `partner-parts/<business>/<photo>.webp` and `<photo>-s.webp`. Kept in caches for 1 day, not a year, because these can be deleted.
- **Limits:** 60 photos per person in 10 minutes. That's quicker than a person can take them, and stops a script.
- **Storage not answering:** 503 "Photos can't be saved right now." Everything else keeps working. Storage keys missing: the same.
- **Clean-up:** once a night. It takes photos with no part, older than 24 hours, 200 at a time, deletes both files, then the row. A file that fails is tried again the next night.
- **Logs:** ids and sizes only, never a file name from a phone.

**Cost:** 10,000 parts with 4 photos each is about 12 GB, around US$0.18 a month at the storage price in the storage plan. Showing them is free.

#### App

- **Taking one:** **Take photo** opens the phone's own camera; **Choose photos** opens its pictures, several at once, up to the room left. No camera code of ours, so no camera permission to ask for. On a computer: one **Add photo** button, and dropping files on the box.
- **While it sends:** the new photo shows at once, faded, with a small spinner. More than one goes one after the other. Leaving the part's page asks nothing; what hasn't been sent is lost, and what was sent is kept.
- **`PartTile` takes an optional picture.** It has a fixed size, loads only when near the screen, and falls back to the icon if the picture doesn't load, so lists never jump.
- **Where the picture shows:** Stock, the part's page, search results, Sell, Receive, Hold, Holds, Move, Return and Shelf count. Sales reports, Reorder, Labels, Change prices and Moves keep the icon in this slice.
- Shelf count shows the picture but still hides the count.

#### Screens

**F1. The part's page, with photos (changed)**

| | Layout |
|---|---|
| **Phone** | In the top card the icon tile becomes the main photo, an 88 px rounded square, with a small "3" in its corner when there is more than one. A tap opens F2. The count ring, name, price and buttons stay where they are, all on the first view. |
| **No photo** | The icon tile with a small **Add photo** button under it (owners and managers only) |
| **Example** | The catalogue picture with a small "Example" badge, and **Add photo** |
| **Tablet and desktop** | A 160 px main photo at the left of the top card, the other photos as small squares under it, and **Add photo** as the last square |

**F2. Photos (new)**

| | Layout |
|---|---|
| **Phone** | Full screen. Top bar: ✕, "2 of 3", ⋯ → **Make main**, **Delete**. The photo fits the screen; swipe for the next, pinch to look closer. Under it a row of small squares, the main one marked **Main**. Sticky at the bottom: **Add photo**. |
| **Tablet and desktop** | A dialog: the photo large, arrows at its sides, small squares below, **Make main**, **Delete** and **Add photo** as buttons. Arrow keys and Esc work. |

**F3. Add a photo (built from drawn parts)**

A small bottom sheet on a phone: **Take photo**, **Choose photos**, and the line "Photograph the part only".

**F4. Other changed screens (built from drawn parts)**

| Screen | Change |
|---|---|
| Stock filters | A **No photo** switch in the phone's filter sheet; a chip on tablet and desktop |
| Lists in "Where the picture shows" | The picture in place of the icon, same size |
| After **Add item** | The new part's page opens as today, with **Add photo** in view |

**Every state**

| State | What shows |
|---|---|
| No photo, staff | The icon, no button |
| 4 photos | **Add photo** is off: "4 photos at most" |
| Sending | Faded photo with a spinner; the page still works |
| Didn't send | The photo stays with **Try again** and ✕ |
| Can't be opened (an iPhone HEIC picture on a computer) | "This picture can't be opened here. Use a JPG or PNG." |
| Too big after shrinking | "This picture is too big." |
| Someone else changed them | "The photos changed just now", and the new list shows |
| The picture doesn't load | The icon in lists; in F2 the "Couldn't load" state with **Try again** |
| Offline | Photos already seen may show; Add, Make main and Delete are off |
| Suspended, or archived part | Look only |

#### Drawings (3 to make at the start of the build)

| Screen | Phone (project 11502744826090261108) | Desktop (project 9179282005204682940) |
|---|---|---|
| F1 The part's page with photos | 68 ✔ `c8ccd2e82ce943a293d423f298df3390` | 65 (with the small squares) ✔ `33179d517890438988a28a9304ce37b5` |
| F2 Photos | 69 ✔ `1225050736b74afe805f03e73151ef8d` | not drawn: built from F2 phone and the drawn dialog |

The prompts are in the two files in `docs/stitch/`. Drawings use a plain grey picture box, never a made-up photo.

#### Test copy

- The live storage keys stay off in the test copy, so it needs somewhere of its own to keep files. A small file server is started with the test copy, on this computer only, and speaks the few storage calls we use (store, look, delete, show). As built, the setting is `PARTNERS_LOCAL_FILES` and only the `partners` function reads it; it's accepted only for this computer. The shared storage code wasn't touched, so no other app's server changes. On live the setting doesn't exist.
- This touches `scripts/testcopy.mjs`, which every session uses: the change is only added to, and slots without the setting work as before.

#### Scenario list

| # | Scenario | Sizes |
|---|---|---|
| 1 | Take a photo; it shows on the page, in Stock and in Sell | P D |
| 2 | Choose 3 at once; choose 6 when there's room for 2 | P D |
| 3 | A 5th photo: button off, and refused by the server | P A |
| 4 | Look at them: swipe, arrows, keys, pinch, Back closes only the photos | P T D |
| 5 | Make main: lists change | P D A |
| 6 | Delete the main one, the last one; Cancel | P D A |
| 7 | Linked part with a catalogue picture: Example; a real photo replaces it; it comes back after delete; hidden ones never show | P D A |
| 8 | Neither: the icon, and lists don't jump | P D |
| 9 | Not a picture, a renamed file, HEIC on a computer, an empty file, too big | P D A |
| 10 | A photo with a place in it: nothing of it in what's sent or stored; a raw one sent straight to the server is refused | P A |
| 11 | A tall, a wide and a sideways phone photo: the right way up, square in lists | P D |
| 12 | Connection drops while sending; Try again; the same request twice: one photo | P A |
| 13 | Storage down: the message, and the rest of the app works | P A |
| 14 | Two people add the 4th; one deletes while the other makes it main | A |
| 15 | Move to another shop: new part, part without photos, part with its own; deleting in one shop keeps it in the other | P A |
| 16 | Archive and restore | D A |
| 17 | No photo filter: alone, with other filters, and with Change prices picking | P D A |
| 18 | Shelf count and Holds show the picture; the count stays hidden | P |
| 19 | Staff look only; suspended look only; closed refused | P A |
| 20 | Another business's part or photo; not signed in | A |
| 21 | Night clean-up: unused files go, used ones stay, a failed one is tried again; only the timer can call it | A |
| 22 | More than 60 in 10 minutes | A |
| 23 | The old app's calls still work; the database keeps file names only | A |
| 24 | Stock with 10,000 parts and photos stays under half a second on the server | A |
| 25 | Sending, didn't send, couldn't load, offline | P D |
| 26 | Look check, long names, light and dark, no people in any picture | P T D |

#### Done tests

1. Front brake pads show the icon. Add 2 photos: Stock shows the first. Make the second main: Stock shows that one. Delete both: the icon is back, and after the clean-up the storage holds none of the 4 files.
2. Scenarios 1–26 pass (new `e2e/partners-photos.spec.ts`, server and race checks), and all earlier partners checks still pass.
3. The migration replays from empty.
4. After go-live: the owner adds and deletes one photo on a real phone. This is the only proof of the real storage, because the test copy never uses it.

**Go-live order:** 1) the database file; 2) the `partners` server function; 3) the app. No new keys: the live server functions already have the storage keys. Slices 2 to 6's database files go first.

### 16.17 Slice 7 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The database was rebuilt from empty with the new file; the database, server and race checks ran on that fresh copy. Database and race checks: all pass. Server checks: 912 of 912. Server unit tests: 22 of 22. App unit tests: 46 of 46.
- Screen checks at three sizes: 36 new ones and 342 older ones pass.
- All 26 scenarios in §16.16 are covered by these checks. Done test 1 (the storage holds none of the 4 files afterwards) ran on the test copy's own storage.
- Speed with 10,000 parts and 9,000 photos: Stock and the No photo filter 40 ms each on the server.
- Compared with the three drawings at phone and desktop size.
- **Found and fixed in the review:** turning the phone sideways dropped photos still waiting to be sent; a message at the top could cover ✕ for 8 seconds (a tap now puts any message away); a part in a closed shop could still get photos; after a lost answer the page didn't look again. From slice 5: on Change prices, ⋯ shut by itself when opened while the prices were loading.
- **Not run:** a real phone's camera, an iPhone, and the real storage.

**Decided while building:**
- Both sizes travel in one request as plain bytes, so a repeat of the same request is recognised.
- iPhones write a small note block in every JPG they make. The app removes it before sending; the server refuses a file that still has one.
- A file over 2 MB is refused without being read. The app never sends one.
- The test copy now starts a small file store for each slot (ports 5189, 5199, 5209).

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` server function (the live storage keys are already there); 3) the app. Slices 2 to 6's database files go first. Then the owner adds and deletes one photo on a real phone.

### 16.18 Slice 9: Ask Roam to add this part (built 22 Dec 2026, results in §16.19)

**Goal:** a shop that sells a part Roam doesn't know yet can ask for it in seconds, and link it to its cars as soon as Roam has it.

**How we know it worked:**
- From the part's page, the request is sent in 2 taps when the maker and number are already on the part.
- Roam's staff see each missing part once, with how many shops want it, and never which shops.
- When Roam adds the part, the shop links it in one tap without searching.

**In this slice:** asking, correcting and taking back a request; the shop's list of what it asked for; Roam's list in Dominion; "added" worked out by itself; reasons when a part can't be added.

**Not in this slice:** photos with a request, messages between a shop and Roam, an email when it's added, asking for many parts at once, asking for a part the shop doesn't stock.

**Why before slice 8:** Offline sales is safest once the counts have proved right in real shops, and no shop is open yet.

**Who can use it:** owners and managers. Staff see nothing of it. While suspended: look only. In Dominion, every staff role can look; only the roles that can change the parts list can answer.

#### Rules

- **P1-79. Only the part goes to Roam:** its name, maker, part number and cars. Never the shop, the person, the price, the count or when it was asked. The sheet says "Roam doesn't see your shop's name."
- **P1-80. Nothing typed can give the shop away.** The shop's or business's name, an email, a web address or a full phone number in any box is refused: "Leave out your shop's name and phone." A name that is also a maker (a shop called Toyota) is allowed. 150-2009 is an oil filter, so a short number is never taken for a phone.
- **P1-81. Part, maker and part number are needed;** the car is optional. The number needs at least 3 letters or digits, one of them a digit.
- **P1-82. The same maker and number is one request,** whatever the capitals, spaces and dashes. Roam sees how many businesses asked. Two parts in one business count once.
- **P1-83. Each shop sees its own words.** Roam sees the first shop's. Only a shop that is alone in asking can correct what Roam sees.
- **P1-84. "Added" is worked out, not typed:** the parts list has a confirmed part with that maker and number, or Roam picked one with the same number under another maker's name. If that part is later taken out of the list, the request is waiting again.
- **P1-85. Three reasons it can't be added:** Number not found, Not a car part, Wrong maker. A refused number is remembered, so the next shop hears at once. Roam can put it back.
- **P1-86. A request ends** when the shop takes it back or links the part. A number nobody asks for any more is deleted, unless it was refused.
- **P1-87. Archived parts and closed businesses don't count.** Restoring the part brings its request back.
- **P1-88. 60 requests a day for one business.**

#### Data

One new migration, `20261223034711_partners_ask_roam.sql`.

| Change | Detail |
|---|---|
| **New table `public.shop_part_request`** | What Dominion reads: part name, maker, part number, the tidied maker and number (unique together), the part Roam picked, the reason, who at Roam answered and when. Nothing about a shop, and no asking time |
| **New table `partners.part_request`** | Who asked: the stock item, its business, the request, the shop's own name for it, the car |
| `get_item` | Adds `ask` for owners and managers when the part isn't linked |
| `home_tiles` | Adds `added`, the number ready to link |

Both tables are closed to everyone; functions only, for the server role only.

#### Server

| Call | Who | Does |
|---|---|---|
| `GET /b/:business/asks` | manager+ | The shop's open requests |
| `POST /b/:business/stock/:item/ask` | manager+ | `{ name, maker, partNumber, car }`. Asks, or corrects. 422 with the box, 409 `already_linked`, 409 `archived`, 429 |
| `DELETE /b/:business/stock/:item/ask` | manager+ | Takes it back |
| `GET admin/catalog/shop-part-requests?state=` | Roam staff | Waiting, added or no, 100 at a time, most wanted first |
| `POST admin/catalog/shop-part-requests/:id/answer` | parts list editors | `{ partId }`, `{ reason }`, or neither to put it back |

#### Screens

| Screen | Layout |
|---|---|
| **K1. Ask Roam (sheet)** | Opens from the part's page under "Fits these cars" when the part isn't linked. Part, Maker, Part number and Car, filled in from the part. **Ask Roam** at the bottom |
| **The part's page (changed)** | After asking: "Asked Roam" with the maker and number, and ⋯ → Change, Take it back. When added: **Link**. When refused: the reason |
| **K2. Asked Roam (new page `/asked`)** | From ⋯ in Stock, and from Home when Roam has added something. Phone: cards, with Added first. Desktop: a table with All, Waiting, Added and Can't be added |
| **Home (changed)** | "Roam added 2 parts you asked for", only when there are some |
| **K3. Parts shops asked for (Dominion → Parts → Add parts)** | Waiting, Added, Can't be added. A row shows the part, cars and "3 shops". **Add this part** opens the usual one-part steps with the maker and number filled in. **Use this one** when the number is on file under another maker's name. **Check it** when it's on file but not confirmed. **Can't add** asks for the reason |

**Every state**

| State | What shows |
|---|---|
| Roam already has it | "Roam already has it. Link it now." |
| A number Roam refused before | "Can't be added: Number not found" |
| Nothing asked for | "Nothing asked for" |
| The part was taken out while Link is pressed | The message in the page; the list looks again |
| Linked by someone else meanwhile | "This part is already linked." |
| The request is taken back while Roam answers | Dominion: "That request is gone. Look again." |
| Couldn't load, offline, suspended | As on every other page; Take it back is off |

#### Drawings (5 made)

| Screen | Phone | Desktop |
|---|---|---|
| K1 Ask Roam | 70 ✔ `ae9bd5643f404369a6a394739ebf9856` | built from the phone drawing and the drawn dialog |
| K2 Asked Roam | 71 ✔ `a978f8550c034e61b1d2d2c7752ea6ee` | 66 ✔ `e52115e653d248d99eabd7d69c24cfb5` |
| K3 Parts shops asked for | ✔ `36a3b7bd11f24915b433df22f2e3f376` (project 3475915974199919733) | ✔ `82fc91c55896430ea16aae7108566e38` (project 8758200262670439434) |

In K3 the real Dominion frame, menu and colours win over the drawing.

#### Scenario list

| # | Scenario | Sizes |
|---|---|---|
| 1 | Ask from the part's page, filled in; shown on the part and in the list | P T D A |
| 2 | Empty boxes, a number with no digits, too long | P D A |
| 3 | The shop's name, an email, a web address, a phone in each box | P D A |
| 4 | Two shops, one request; one shop's two parts count once; own words | D A |
| 5 | Change the words; change the number: it moves, the old one goes | P T D A |
| 6 | Take back; the same request twice | P T D A |
| 7 | Added by itself: Home, one-tap link, gone from the list | P T D A |
| 8 | On file but not confirmed: still waiting | P D A |
| 9 | Under another maker's name: Use this one | P D A |
| 10 | Can't be added, each reason; ask again; put back | P T D A |
| 11 | Linked another way: gone from the list, and asking is refused | P D A |
| 12 | Archive hides it; restore brings it back | P A |
| 13 | Staff, suspended, closed, another business | P D A |
| 14 | Nothing about the shop, person or time in the table or any Dominion answer | P D A |
| 15 | Dominion list: tabs, empty, couldn't load, long words, Add this part and back | P D |
| 16 | Dominion: a viewer can look but not answer; others refused | A |
| 17 | The 61st in a day | A |
| 18 | Same number at once; ask against take back | A |
| 19 | Lost answer, couldn't load, offline, long words, light and dark | P T D |
| 20 | A part taken out of the list after "added": waiting again | P D A |

#### Done tests

1. Ask for front brake pads with a maker and number. Dominion shows them once with "1 shop" and no name. Ask from a second business: "2 shops". Confirm the part in Dominion: both shops see "Roam added it", and one tap links it.
2. Scenarios 1–20 pass, and all earlier partners and Dominion parts checks still pass.
3. The migration replays from empty.

**Go-live order:** 1) the database file, after slices 2 to 7's, with its logbook line only in the pasted SQL; 2) the `partners` and `fleet-core` server functions; 3) Dominion and the Partners app.

### 16.19 Slice 9 results (22 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The database was rebuilt from empty with the new file. Database and two-at-once checks: all pass. Server checks: 953 of 953. Server unit tests: 23 of 23 for Partners and 13 of 13 for Dominion's route. App unit tests: 49 of 49.
- Partners screen checks at three sizes: 394 of 397 in the full run. The 3 that failed (the same phone file, one after the other, in checks from before this slice) then passed 3 runs out of 3; the cause of the first failure wasn't found.
- Dominion parts checks: 88 of 88, 12 of them new. One older check was corrected: a maker is listed twice there on purpose.
- All 20 scenarios in §16.18 are covered by these checks.
- Compared with the five drawings at phone and desktop size, and Dominion in light and dark.
- **Found and fixed:** a part number like 150-2009 was refused as a phone number; long words pushed the tablet table off its card.
- **Not run:** saving a new part all the way from a request through Dominion's one-part steps. The checks open those steps with the maker and number filled in, and add the part straight to the list instead.
- The packed Dominion server file isn't in git. A test copy that already has one needs `node scripts/build-edge-bundle.mjs fleet-core` after a change to those calls; the live deploy builds its own.

### 16.20 Slice 8: Offline sales (built 23 Dec 2026, results in §16.21)

**Goal:** a shop keeps selling when the internet drops, and no sale is lost, doubled or guessed.

**How we know it worked:**
- With the connection off, a person finds or scans a part and sells it as fast as with it on.
- Every sale made offline ends up either in the books at the time it was made, or on a list a manager can clear in one tap. Never nowhere.
- A count never goes below 0.

**In this slice:** opening the app without a connection, finding and scanning parts from a list kept on the device, selling, the receipt, sending by itself, "Needs attention".

**Not in this slice:** any other change while offline (deliveries, corrections, holds, prices), selling from a hold offline, other pages offline, photos offline. A shelf count already keeps its numbers (§16.10).

**Who can use it:** everyone who can sell, staff included. Only owners and managers clear "Needs attention". Suspended: no selling, as when connected.

#### Rules

- **P1-89. A sale made offline is saved on the device first,** and leaves it only when the server has it. Nobody can delete a waiting one. A mistake is undone afterwards, like any sale.
- **P1-90. The device keeps a list of the open shops' parts:** name, maker, number, code, price, shelf spot, count and how many are held. Never a cost, a supplier, a customer or a photo. It refreshes on opening, when the connection is back, after a save and every 5 minutes, and asks only for what changed.
- **P1-91. A kept list works for 7 days.** Older than that, the app asks to connect first.
- **P1-92. A sale is dated when it was made,** not when it was sent. Reports, moves, reorder and the receipt use that time. The sale also says when it was sent. The device sends how long ago it was, so a wrong clock doesn't matter.
- **P1-93. The same sale never counts twice,** however many times it's sent and however long after: its key is kept with the sale, not in the 7-day log. A sale whose answer was lost is kept and sent the same way.
- **P1-94. A sale that doesn't fit is never dropped and never makes a count go below 0.** It waits under "Needs attention": too few in stock, held for a customer, archived, or the shop closed.
- **P1-95. "Record sale" clears it in one tap** (manager+). What the count was missing is added first, as a correction tied to the sale, and then the sale is recorded. If a delivery was recorded meanwhile, nothing needs adding. "Not a sale" takes it off the list with a reason.
- **P1-96. A part counted after the sale was made already misses it.** The sale is recorded and the count stays as counted. A count still running is corrected the same way.
- **P1-97. Undoing the sale undoes its correction too.** The correction can't be undone alone.
- **P1-98. The phone's count is a guide, not a gate.** Offline, a part that shows 0 can still be sold: it's in the person's hand.
- **P1-99. Signing out keeps waiting sales on the device** and says so. They're sent when that person signs in again there. The parts list goes at once on signing out or losing access.
- **P1-100. A shop can't close while a sale in it needs attention.**

#### Data

One new migration, `partners_offline_sales`.

| Change | Detail |
|---|---|
| `sale` | `sent_at` (empty = sold with a connection) and `request_key`, unique per person |
| `stock_move` | `late_sale_id`: the offline sale a correction belongs to. A move can now be given the time it happened |
| **New table `late_sale`** | A sale waiting for a manager: shop, lines, note, when it was made, sent and by whom, how it ended |
| `record_sale` | One more optional value: how many seconds ago it was made. The live server's calls keep working |
| `undo_sale`, `undo_move`, `count_rows`, `home_tiles`, `close_shop`, `get_sale`, `move_json` | Know about it |

The new table is closed to everyone; functions only, for the server role only.

#### Server

| Call | Who | Does |
|---|---|---|
| `POST /b/:business/sales?ago=` | staff+ | As today; with `ago` it answers `{ saleId }` or `{ lateId }` |
| `GET /b/:business/kept-parts?since=&after=` | staff+ | The list for the device, 1,000 at a time, or what changed since |
| `GET /b/:business/late-sales` | staff+ | What needs attention, as things are now |
| `POST /b/:business/late-sales/:id/record` | manager+ | Records it. 409 `location_closed`, `late_done` |
| `POST /b/:business/late-sales/:id/remove` | manager+ | `{ reason }` |

**On the device:** a small file (`sw.js`) keeps the app itself, its letters and icons and the code reader. It never keeps an answer from the server. Pages still come from the internet first, so a new version is never held back.

#### Screens

| Screen | Layout |
|---|---|
| **Home offline** | "You're offline", "You can still sell.", the search box, **Sell**, and how many sales are waiting. Search results sell at once |
| **Sell (changed)** | The same sheet. Offline, "Save sale" keeps it on the device; the message has **Receipt** |
| **Offline sales (new page `/offline-sales`)** | From Home when there are any. "Needs attention" first, then "To send". Phone: cards. Desktop: a table |
| **Needs attention (sheet)** | The parts sold against what's in stock, who and when, what recording will do in one line, **Not a sale** and **Record sale** |

**Every state**

| State | What shows |
|---|---|
| Offline, no kept list yet, or older than 7 days | "You're offline. Connect to sell." Sell is off |
| Connected but nothing answers | After 12 seconds the sale is kept on the device, as offline. A phone on Wi-Fi with no internet behind it counts as offline: a small call checks, then again every 5 seconds |
| The device has no room | "This device is full. The sale wasn't saved." The list stays |
| Sent | "3 sales sent". With a problem: "2 sent, 1 needs attention" and **Look** |
| Refused for another reason | Stays under "To send" with the reason and **Try again** |
| Suspended | Waiting sales stay, and go when the business is open again |
| Nothing there | "Nothing is waiting" |
| Cleared by someone else meanwhile | "Someone already sorted this out." |

#### Drawings (4)

| Screen | Phone | Desktop |
|---|---|---|
| Q1 Home offline | 72 ✔ `d711f1d39fe0488c84625f591530ece8` | built from the phone drawing |
| Q2 Offline sales | 73 ✔ `3af76dedfcd04a3985cb0fc575a98400` | 67 ✔ `125ec56e0d514514bdcbda8e7d40b37a` |
| Q3 Needs attention sheet | 74 ✔ `6c42b01a9efc4f138b1c4cd8111cd209` | built from the phone drawing and the drawn dialog |

#### Scenario list

| # | Scenario | Sizes |
|---|---|---|
| 1 | Sell offline by typing, then connect: sent by itself, dated when it was made, count right | P T D A |
| 2 | Scan the code offline; a code that isn't known | P D |
| 3 | Open the app with no connection, sell, close it, open it again: still there | P T D |
| 4 | Several parts, own price, a note; receipt offline, then the real one | P D A |
| 5 | A page reload, a business switch and signing out all keep waiting sales | P D |
| 6 | Connection lost while saving: saved once | P T D A |
| 7 | The same sale sent twice, at once and 8 days later: one sale | A |
| 8 | Two phones sell the last one: the second needs attention, count 0 | P T D A |
| 9 | Record sale: the missing one is added and sold, count 0 | P T D A |
| 10 | Deliver first, then Record sale: nothing is added | P D A |
| 11 | Not a sale: needs a reason, leaves the list, nothing changes | P T D A |
| 12 | Held for a customer: needs attention; recording it shows the hold as missing | P D A |
| 13 | Archived meanwhile: recorded, stays archived with 0 | D A |
| 14 | The shop closed meanwhile: only Not a sale; a shop with one can't close | P D A |
| 15 | Counted after the sale (finished count, corrected by hand, count still running): the count stays right | P D A |
| 16 | Undo an offline sale: its correction goes too; the correction alone can't be undone | P D A |
| 17 | Sales report, moves and receipt show the day it was made | D A |
| 18 | Staff see the list without the buttons; another business gets nothing | P D A |
| 19 | Suspended or removed meanwhile: the sale stays on the device | P D A |
| 20 | No kept list, a list 8 days old, a full device | P D |
| 21 | The kept list has no cost, supplier or customer; only changes are asked for; gone after signing out | D A |
| 22 | Two sales of the last part at the same moment; record against remove | A |
| 23 | Empty, couldn't load, long words, light and dark | P T D |
| 24 | A new version of the app reaches a device that has the old one kept | D |

#### Done tests

1. On a phone, open the app, switch the connection off, reopen the app and sell the last oil filter. On a computer sell the same one. Switch the phone's connection on: the computer's Home says 1 needs attention. Record it. The count is 0 and both sales are in the report on the right day.
2. Scenarios 1–24 pass, and all earlier partners checks still pass.
3. The migration replays from empty.
4. When live: once each on a real Android phone and a real iPhone in flight mode.

**Go-live order:** 1) the database file, after slices 2 to 7's and 9's, with its logbook line only in the pasted SQL; 2) the `partners` server function; 3) the Partners app.

### 16.21 Slice 8 results (23 Dec 2026)

Run on test copy slot B with fake data. Nothing is pushed or live.

- The database was rebuilt from empty with the new file. Database and two-at-once checks: all pass. Server checks: 1,023 of 1,023. Server unit tests: 24 of 24. App unit tests: 62 of 62, 13 of them new.
- Partners screen checks at three sizes: 432 of 433 in the full run. The 1 that failed was a slip in the check itself (it took the newest sale to be first, which isn't so just after midnight). It was corrected and passes, and the report and offline files were then run again in full with one new check: 66 of 66.
- Dominion parts checks: 88 of 88.
- All 24 scenarios in §16.20 are covered by these checks.
- Compared with the four drawings at phone, tablet and desktop size.
- **Found and fixed:** the app could go on saying "You're offline" for up to 10 seconds after the connection was back; the icon letters weren't kept for opening offline; a saved sale could stay stuck when an earlier try with other parts had been saved.
- **Older checks changed on purpose:** a sale whose answer is lost is now kept and sent by itself, so those checks expect that instead of "Roam didn't answer".
- **Not run:** a real phone in flight mode, Android and iPhone (done test 4, when live). The checks switch off the browser's connection instead.

### 16.22 Where we stopped (23 Dec 2026)

- **State:** slices 1 to 9 are LIVE since 23 Dec 2026 (PR 189): the 8 database files, the server, the Partners app and Dominion. Both live apps open without errors and carry the new code.
- **Checked before going live (slot B):** server checks 1,023 of 1,023; database and two-at-once checks; unit tests 99; Partners screens 435 (five failed on the first run and passed on repeats, three of those tests were corrected); Dominion parts 88 of 88.
- **Fixed on the way:** closing the count camera while it says Checking no longer counts the part; an empty answer for the shop requests count no longer takes Dominion's Add parts screen down.
- **Known, not fixed:** on a tablet, tapping the top scanner while Edit item is still loading closes the camera once the page has loaded. Tapping again works.
- **To test on live, by the owner:** a sale in flight mode on a real Android phone and a real iPhone; add and delete one photo on a real phone; labels on real sticker paper; the first real morning email (7 am).
- **Next, whichever the owner picks:**
  1. **Slice 10, Android app and push:** built; what is left is in §16.25.
  2. **Slice 11, Swaps and 12-month cleanup:** the last one; swaps wait for checked groups in Dominion.
- **To test:** free slot B or claim another (`pnpm testcopy:slots`), then `pnpm testcopy --slot=b --built --only=partners`. Dominion's checks also need `admin` in that list.

### 16.23 Slice 10: Android app and push (planned and built 23 Dec 2026)

**Goal:** a store owner installs Roam Plug Partners from the Play Store, and their phone tells them in the morning what is running out.

**How we know it worked:**
- Everything a person can do on the website from a phone works in the app, offline sales, printing and downloads included.
- An owner who turned alerts on gets one message from 7:00 am when something new needs buying, and tapping it opens that business's Reorder list.
- No alert ever reaches a phone whose person signed out, was removed or deleted their account.

**In this slice:** the Android app (same screens as the website), sign-in inside it, printing, saving files, the Back button, links that open the app, the morning alert and its switch, the Play Store release.

**Not in this slice:** an iPhone app; any other kind of alert (sales, holds, offline sales, invites); alerts in a web browser; Roam's own admin pages inside the app (they stay on the website).

**Who can use it:** everyone uses the app. Alerts are for owners and managers, like the morning email. Staff never see them.

#### What we found

| # | Found in the code | Fix in this slice |
|---|---|---|
| 1 | Live already has the key that sends phone messages (`FCM_SERVICE_ACCOUNT_JSON`), used by two other apps with the Firebase project `roam-rush` | Add the Partners app to that same Firebase project. No new server key |
| 2 | Letters and icons come from Google's servers. A phone app opened the first time without a connection would show words in place of icons | The phone build carries its own letters and icons |
| 3 | `window.print()` does nothing inside an Android app | A small print add-on of our own opens Android's print window |
| 4 | The Excel and CSV downloads do nothing inside an Android app | The file is made on the phone and Android's share window opens: save it, WhatsApp it or email it |
| 5 | Google refuses sign-in inside an app's own window | Google's and Apple's pages open in a browser window over the app, then return to it, as in Roam Plug |
| 6 | Newer Android phones draw the app behind the clock and the bottom buttons | The same bar handling as Roam Driver (`MainActivity.java`) |
| 7 | Sheets don't use the browser's history, so Android's Back would leave the page and keep the sheet | Back closes the top sheet or camera first |
| 8 | The website updates by itself; an installed app doesn't | A lowest allowed version, checked when the app opens |
| 9 | The offline helper file (`sw.js`) isn't needed in an app: the files are already on the phone. The camera's code reader waits for it when offline | It's off in the app, and the reader loads from the phone |
| 10 | An app that asks for alerts without its Firebase file crashes | The release build refuses to run when that file is missing |

#### Rules

- **P1-101. One app, one set of screens.** The app is the website's own screens packed for Android. Everything that differs on a phone (sign-in window, print, files, Back, alerts) goes through one file, `lib/phone.ts`. The website doesn't change.
- **P1-102. The app opens without a connection from the first day,** letters and icons included. Selling offline needs the parts list, so it works after the first sign-in.
- **P1-103. One message a morning, for each business.** From 7:00 am Jamaica time, only when something new is on the Reorder list since yesterday: the same list and the same moment as the morning email. Nothing is sent after 10:00 am.
- **P1-104. The message says how many, never which.** Title "Time to reorder", text "5 new parts on your list". The business name is added only when the person is in more than one. No part, price or customer on the lock screen.
- **P1-105. We never ask cold.** The app explains first, on Reorder, when an owner or manager opens it with something on the list. Android's own question comes only after **Turn on**. "Not now" is never asked again on that phone; the switch stays in Morning alerts.
- **P1-106. The switch belongs to the person and the business.** Off until turned on. It applies to every phone where that person is signed in and has allowed notifications. The email has its own switch and doesn't change.
- **P1-107. An alert goes only to a phone still signed in.** Each phone is saved with its person and its sign-in. Signing out, signing out from elsewhere, a new password, removal from the business or deleting the account stops it. Signing out without a connection is told to the server as soon as there is one.
- **P1-108. A phone has one person.** When someone else signs in on it, it moves to them.
- **P1-109. Trying again never shows two.** A resend replaces the message already on the phone. A phone Google no longer knows is removed. One not opened for 90 days is removed too.
- **P1-110. Tapping opens the right list,** with the app closed, open or signed out (after signing in). Someone who lost access sees the usual message, never another store's data.
- **P1-111. Android Back:** closes the camera, sheet or menu; then goes to the previous page; on Home it leaves the app. A form with typed text behaves as when its ✕ is tapped.
- **P1-112. An app that is too old asks to be updated** and can't be used until then. Sales waiting on the phone stay there and are sent after updating.
- **P1-113. Nothing leaves the phone in a backup.** Android's backup is off for this app, so a sign-in or a waiting sale is never copied to another phone.
- **P1-114. The app asks only for the camera and notifications,** each when it's first needed. No location, contacts or access to files.

#### Data

One new migration, `partners_phone_alerts`.

| Change | Detail |
|---|---|
| **New table `phone`** | A phone that can get alerts: `id`, `user_id`, `session_id`, `token` (unique), `app_version`, `seen_at`, `created_at`. Goes with the account |
| `member` | `morning_push`, true or false, false at the start |
| **New table `morning_push`** | One row for each phone, business and morning: `id`, `member_id`, `phone_id`, `day`, `status` (`waiting`, `sending`, `sent`, `failed`), `attempts`, `next_try_at`, `taken_at`, `ends_at` (10:00 am that day). Unique on member, phone and day. Kept 30 days |
| `prepare_morning_emails` | Also adds the phone rows, for the same new parts. The email part doesn't change. It also removes phones not seen for 90 days and rows older than 30 days |
| New `take_morning_pushes`, `finish_morning_push` | As for the email: everyone is checked again just before sending (active owner or manager, switch on, business not suspended or closed, phone's sign-in still alive, something new still to buy). A row left at `sending` for 10 minutes is taken again. After 3 tries, or at 10:00 am, it ends |
| New `save_phone`, `forget_phone`, `my_phone`, `get_morning_alerts`, `set_morning_push` | Called by the server calls below. A person keeps at most 10 phones |
| The account deletion function | One more line: the person's phones are deleted |
| New job `partners-morning-push` | Every 5 minutes, wakes the server only when a message is waiting. The test copy already turns such jobs to itself (`testcopyJobs.mjs`), so nothing to add there |

Both tables are closed to everyone; functions only, for the server role only. A phone's token is never shown, logged or sent back.

#### Server

| Call | Who | Does |
|---|---|---|
| `POST /phones` | signed in | `{ token, version }`. Saves this phone for this person and sign-in, or moves it to them |
| `POST /phones/forget` | anyone holding the token | `{ token }`. Removes it. Always answers the same, 60 tries an hour from one address. No sign-in needed: the sign-in may be gone already |
| `POST /phones/test` | signed in, owner or manager somewhere | `{ token }`, one of their own phones. Sends "Alerts work on this phone". 5 an hour |
| `GET /b/:business/morning-alerts` | manager+ | `{ email, push, phones }`: both switches and how many phones |
| `PATCH /b/:business/morning-alerts` | manager+ | `{ push }`. Works while suspended, like the email's switch. The email keeps its own call |
| `GET /me?app=<version>` | signed in | As today, plus `update: true` when that version is too old |
| `POST /jobs/morning-push` | the timer only | Sends up to 100 at a time, 10 together. Logs say how many, never who |

**The sender (`_shared/fcmSend.ts`)** gets one optional setting: channel, replace key, normal priority, 3 hours to live and a 10-second limit. The two other callers (`merchant-push`, `notifications`) send exactly what they send today.

**What Google answers:** sent → `sent`. Phone unknown → the phone is removed. Anything else, no answer included → tried again after 5 and 15 minutes.

#### The Android project (`apps/partners/android`)

| Part | Value |
|---|---|
| App id | `co.roam.plug.partners` (final: Play never lets it change) |
| Name on the phone | Plug Partners |
| Play Store name | Roam Plug Partners |
| Android versions | 7 and up, built for 16, like Roam Plug |
| Too-old web part of Android | A plain page: "Update Android System WebView, then open this again." |
| Sign-in return | `co.roam.plug.partners://login`, added to `supabase/config.toml`, the redirect checklist and the live allow list |
| Links that open the app | `https://partners.roamplug.app/invite` and `/reorder` (the invite email and the morning email). Proved by `/.well-known/assetlinks.json` on the website, with Play's signing print. Every other address stays in the browser |
| Add-ons | app, browser, share, filesystem, push notifications, splash screen, status bar, open phone settings; our own print add-on |
| Icon | From `public/icons/icon.svg`: launcher, round, one-colour (themed) and a white notification icon. Start screen in the app's navy |
| Notification channel | "Reorder alerts", normal importance |
| Shrinking | On, with the keep rules from Roam Driver (without them build 33 crashed on opening) |
| Error reports | The same Sentry project, marked "android" with the version |
| Commands | `cap:partners:sync`, `cap:partners:release`, `cap:partners:aab`, as for Roam Plug |
| Firebase file | `google-services.json`, kept out of the repository. The release build stops when it's missing |
| Real-phone test build | "Plug Partners TEST" beside the real app, talking only to the test copy, made the way "Roam Driver TEST" is |

**Printing:** receipts print on Letter (or the paper the printer is set to) with a 72 mm wide column, labels use the paper picked on the page (Letter, or 2 × 1 in). The add-on hands Android that paper size, since Android ignores the size written in the page.

#### Screens

| Screen | Layout |
|---|---|
| **P1 Alerts on your phone (sheet, new)** | Opens over Reorder once (P1-105). An example of the message, one line "At 7:00 am, only when there's something new.", **Not now** and **Turn on** |
| **P2 Morning alerts (sheet, was Morning email)** | Reorder ⋯ → **Morning alerts**. Two rows with a switch: "Alert my phone" and "Email me what to reorder". In the app, when the phone switch is on: **Send a test** |
| **P3 Update the app (full page, new)** | "Update to keep going", **Update** opens the Play Store. With sales waiting: "3 sales are still on this phone. They're sent after you update." |
| **My account (changed, app only)** | One more row: the app's version |
| **More (changed, website on an Android phone only)** | **Get the app**, opens the Play Store. Appears after the public release |
| **Camera blocked (changed, app only)** | "Allow the camera in your phone's settings." and **Open settings** |

**Every state**

| State | What shows |
|---|---|
| Phone switch, notifications never asked | Switching on asks Android, then turns on |
| Android refused | The switch stays off: "Notifications are off for this app." and **Open settings**. Coming back with them allowed turns it on |
| Notifications turned off later in the phone's settings | The same line, next time the sheet opens |
| Website, no phone signed in | The phone row says "Sign in on the Android app to use this." and has no switch |
| Website, a phone signed in | The switch works from the computer too |
| Saving, no connection | The switch waits; offline it's off to touch, as today |
| Google gives this phone no token (no Play services, or offline) | "Alerts don't work on this phone." or, offline, "Connect to turn this on." |
| Test sent | "Sent. It should arrive in a few seconds." Too many: "You sent 5 tests. Try again in N minutes." |
| Alert arrives with the app open | It still shows at the top, and the Reorder list refreshes |
| Opening Reorder | Clears the messages from the phone's list |
| Sign-in window closed halfway | Back on the sign-in page, nothing lost |
| A password or confirm email was asked for in the app | The "Check your email" page adds: "Open the link on this phone." On any other device the link can't open the app |
| Print window closed, share window closed | Nothing changes, no error |
| File couldn't be made (phone full) | "This phone is full. The file wasn't saved." |

#### Drawings (1)

| Screen | Phone | Desktop |
|---|---|---|
| P1 Alerts on your phone | 75 ✔ (Stitch project 11502744826090261108, screen f030fe394cd540e9b480d478fe177d6e) | not needed (app only) |

P2 is the drawn Morning email sheet with a second row; P3 uses the drawn "Couldn't load" page.

#### Links

| Link | Opens | App not installed | Signed out |
|---|---|---|---|
| Invite email | The invite in the app | The website, as today | Sign in on the invite page, as today |
| Morning email, "See the list" | That business's Reorder | The website | Sign in, then Reorder |
| Morning alert | That business's Reorder | can't happen | Sign in, then Reorder |
| Google or Apple return | The app, signed in | can't happen | - |
| Password or confirm email asked for in the app | The app on that phone | The browser says it can't open it. That's why the app says to use this phone | - |

An address inside a message or link is used only when it's one of our own pages, never as it came.

#### Play Store

| Item | What goes in |
|---|---|
| Account needed? | Yes. A reviewer login on Test Store (closed today, reopened for this) with parts, sales and a Reorder list, all made up. The owner creates it and types the password into Play |
| Personal details declared | Name, email, phone number typed for a business or a hold, photos of parts, sales, the phone's message token, error reports. Used only to run the app, sent encrypted, not sold |
| Deleting an account | In the app: My account → Delete my account. The web address Play asks for: the privacy page, which must say how to ask for deletion without the app |
| Privacy page | `https://roamenterprise.co/privacy`, checked first that it covers stores, staff, customers' hold details, photos and phone alerts |
| Permissions | Camera: scan codes and photograph parts. Notifications: morning alerts |
| Pictures | 6 phone and 2 tablet pictures of the real app with the fake store, a 512 icon and a 1024 × 500 banner. No people |
| Release | Testers first, then everyone in steps: 10 %, 50 %, 100 %, one or two days apart. Play may ask for a longer test with a group of people before it allows everyone; its console says so once the app is created |
| If it goes wrong | Stop the rollout, fix, send a higher version. Alerts can be stopped at once by switching off the job; the website is untouched |

**Only the owner can do these** (one at a time, guided when we get there):
1. Add the Android app `co.roam.plug.partners` to the Firebase project and download its file.
2. Make the signing key and keep it safe. It is never shared in chat or put in the repository.
3. Create the app in Play Console, upload the file, fill in the forms from the table above.
4. Create the reviewer login.
5. Test on their own phone.

#### Scenario list

Sizes: **P** phone 393 × 852 and **T** tablet 820 × 1180 with a stand-in for the phone's parts, **D** desktop, **A** database and server, **R** a real Android phone with the TEST app.

| # | Scenario | Where |
|---|---|---|
| 1 | First opening with no connection: letters, icons and the sign-in page are right | P R |
| 2 | Sign in with email, Google and Apple; close the window halfway; wrong password | P R |
| 3 | Sign out, close, reopen; already signed in; opened again after a phone restart | P R |
| 4 | Create an account, confirm by email, reset the password: each link returns to the app | P R |
| 5 | Invite email opens the invite in the app: signed out, signed in, wrong person, already used | P R |
| 6 | Bars: nothing sits under the clock or the bottom buttons; the keyboard doesn't cover a field; both button styles | P T R |
| 7 | Back: camera, sheet, sheet on a sheet, menu, form with typed text, page, Home | P T R |
| 8 | Scan: allow, refuse, refuse for good then Open settings, the light, offline | P R |
| 9 | Take and pick a part photo | P R |
| 10 | Print a receipt; print labels on Letter and on 2 × 1 in; size is right on paper | R |
| 11 | Stock, sales and moves files: share, save, cancel, phone full; they open in Excel | P R |
| 12 | WhatsApp receipt and order, Call a customer, email links open the right app | P R |
| 13 | Every page, light and dark, opened in the app build: nothing missing next to the website | P T |
| 14 | Sell in flight mode, close the app, reopen, connect: sent once | P R |
| 15 | Reorder first opened as owner and as manager with a list: the sheet shows once; Not now; never again | P |
| 16 | The sheet never shows to staff, with an empty list, on the website, or when alerts are already on | P D |
| 17 | Turn on: allowed, refused, refused earlier, turned off in the phone's settings, allowed again | P R |
| 18 | Morning alerts on the website with no phone and with one; change from the computer, seen on the phone | P D |
| 19 | Send a test: arrives; the sixth in an hour is refused; another person's token is refused | P A R |
| 20 | 7:00 am with something new: one message a phone, right number and words; nothing new: none | A R |
| 21 | One part, many parts, two businesses (name added), two phones | A |
| 22 | The job run twice, two at once, or stopped halfway: one message on the phone | A |
| 23 | Google says unknown phone, busy, or nothing: removed, tried again, ends after 3 tries or at 10:00 am | A |
| 24 | Between 7:00 and sending: switched off, bought in, removed, now staff, suspended, closed, account deleted: nothing sent | A |
| 25 | Signed out, signed out offline then connected, signed out elsewhere, new password: nothing sent to that phone | P A R |
| 26 | Another person signs in on the same phone: only they get theirs | A R |
| 27 | Tap the message: app closed, open, on another business, signed out, access lost | P R |
| 28 | A made-up link or address in a message opens Home, never another site | P A |
| 29 | Both switches: each works alone; the morning email is unchanged | P D A |
| 30 | Too-old app: the update page, waiting sales kept and then sent; the website never sees it | P A |
| 31 | Delete my account in the app: signed out, phones gone | P A |
| 32 | Everyone else's messages (Rush apps) are sent exactly as before | A |
| 33 | Nobody but the server can read or call the new tables and functions; no token in logs or answers | A |
| 34 | The website after the change: every earlier Partners check still passes, still opens offline | P T D |
| 35 | The shrunk release build opens and passes 2, 8, 10, 11, 17 and 27 | R |
| 36 | Update from an older version of the app over the top: still signed in, waiting sales kept | R |

#### Done tests

1. On a real Android phone, install the app, sign in with Google, scan a part, sell it, print the receipt and share the stock file.
2. Turn alerts on and tap **Send a test**: it arrives. Close the app and tap it: Reorder opens.
3. The next morning something new is low: one message comes from 7:00 am, and the email still comes for those who have it on.
4. Sign out: no message the morning after.
5. Scenarios 1–36 pass, and all earlier Partners checks still pass.
6. The migration replays from empty.

**Build order:** 1) the app with the screens as they are, and sign-in; 2) bars, Back, camera, printing and files; 3) the database, server and sender; 4) the alert screens; 5) links; 6) the TEST app on a real phone; 7) the release file and the store texts and pictures.

**Go-live order:** 1) the return link on the live allow list; 2) the database file, with its logbook line only in the pasted SQL; 3) the server function, plus the two that share the sender; 4) the website; 5) the app to testers; 6) `assetlinks.json` with Play's signing print, once Play has made it; 7) the app to everyone; 8) **Get the app** on the website.

### 16.24 Slice 10: results and what is left (23 Dec 2026)

**State:** database, server, website, privacy page and the app's return link are LIVE (23 Dec 2026, DeekiiiiiiiT/Goride#190 and #191). The Android app is not in the Play Store yet.

**Checked on slot B**

| Check | Result |
|---|---|
| The app's own files with a stand-in phone (`e2e/partners-app.spec.ts`, phone and tablet) | 30 of 30 |
| Every Partners screen check, website included | 464 passed, 0 failed (226 are for another screen size) |
| Server checks on a freshly reset slot | 1,087 of 1,087. On a slot the screen checks have used, 3 fail on the fake rows those leave: reset first |
| Database checks; the new file replays from empty | pass |
| Server unit tests, app unit tests | 30 and 63 |
| Real phone (Xiaomi, Android 15), the shrunk Play-style build: `scripts/partners-real-phone.check.ts` | 14 of 14: first opening offline, sign in and out, Google's window opens and closes, invite link, bars and keyboard, Back, camera, print window, share window, offline sale killed right after "Saved", update over an older app, alerts refused then allowed in the settings, **a real alert through Google** (2 s; a second replaces the first; tapping opens Reorder with the app open or closed), forgotten after signing out |

**How to run the app checks:** `node apps/partners/scripts/build-phone-web.mjs --testcopy=b --with-alerts`, then `TESTCOPY_SLOT=b pnpm check:partners partners-app`. `partners-phone-build.mjs` writes the same folder without alerts, so build again after it.

**Found on the real phone and fixed:** Android writes ordinary app storage about a second late, so an offline sale could vanish if the phone died right after "Saved". Waiting sales now have a second copy (`lib/safeCopy.ts`), and "Saved" shows only once it is on the disk. The website has it too; its 151 sale, offline, scan, receipt and app checks were run again and pass.

Also fixed there: after allowing alerts in the phone's settings, the first sheet didn't turn them on by itself, and the app didn't notice it was back (it now uses Android's own sign, `onBackHere`).

**Found and fixed by these checks:** the app stayed on its start picture (an add-on was handed out of an async function and never answered); on a tablet the top bar and side menu sat under the phone's clock and buttons.

**Not proved yet:** a whole Google sign-in (the test copy has none), size on real paper (10), the camera light and a real barcode (8), WhatsApp and Call (12), and the server itself sending the alert: the test copy has no Google key, so the check sends the same message with the owner's gcloud sign-in. **Send a test** on live proves that part. Each new install asks "Install via USB" on the Xiaomi's own screen.

**Firebase (done 23 Dec 2026, with the owner's yes):** both Android apps, `co.roam.plug.partners` and `…testcopy`, are in the project `roam-rush`; their file is `apps/partners/android/app/google-services.json` on this PC only. Lost it? Firebase → Project settings → Your apps, or the Firebase API with gcloud.

**Code review (23 Dec 2026):** whole slice read. One fault, fixed: "Use my location" could never work in the app, which has no location permission; it's hidden there and the map is tapped (check a26). The website keeps it.

**Privacy page:** the approved words are section 5 of `apps/enterprise/src/pages/PrivacyPage.tsx`, live since 23 Dec 2026. The owner approved the exact location wording and the contact address `ROAM_LEGAL.privacyContactEmail` on 23 Dec 2026 (none of the Roam domains checked has a mail server).

**Left**
1. Upload key made by the owner 23 Dec 2026 (`make-upload-key.ps1`). Play file 1.0.0 (code 1) built from `21d74e632`, checked and in the release folder, not uploaded. It has not been opened on a phone itself; the TEST app, shrunk the same way, was. The owner says the key is backed up. Steps from here: §16.25.
2. On the real app: **Send a test**, Google sign-in, a printed label, a real barcode, WhatsApp and Call.
3. `assetlinks.json` with Play's signing print, the app to everyone, then **Get the app** on the website.

**Privacy page:** the Enterprise website ran code from 28 Nov and never deploys by itself. It was deployed as that same version (`c9978494d`) with only `PrivacyPage.tsx` changed, so 25 days of other changes did not go out. Undo: promote `roam-enterprise-8v0iqcxpo` again in Vercel.

Store texts, form answers and pictures: `docs/store/plug-partners/`.

### 16.25 Play Store: where we stopped (23 Dec 2026)

**Done:** the upload key (made and backed up by the owner) and the signed file.
- File: `C:/Roam/Goride/apps/partners/android/app/release/app-release.aab`, version 1.0.0, code 1, built from `21d74e632`. Not uploaded.
- Checked: signed with the owner's key, live address, no test leftovers, alert settings inside, no location permission. This exact file has not been opened on a phone.

**Paused by the owner 24 Dec 2026,** before step 1: the app is not created in Play Console as far as we know. Pick up at step 1 when they say so.

| Step | Who | What |
|---|---|---|
| 1 | Owner | Play Console → Create app: Roam Plug Partners, package `co.roam.plug.partners` (if asked), App, Free. The owner ticks Google's declarations |
| 2 | Owner | Upload the file to internal testing, add testers' emails, install it from the test link |
| 3 | Both | On the real app: it opens, Google sign-in returns to it, Reorder → ⋯ → Morning alerts → **Send a test**, a printed label, a real barcode, WhatsApp, Call |
| 4 | Owner | Store page and forms. Words, answers and pictures: `docs/store/plug-partners/`. The reviewer's sign-in is made on Test Store and its password typed into Play by the owner only |
| 5 | Claude | `assetlinks.json` with the signing print from Play Console (Google's, not the upload key's), so links open the app |
| 6 | Owner | Look up in Play Console whether this account must run a closed test before production, then release |
| 7 | Claude | **Get the app** on the website, on the owner's yes |

**Also open**
- The owner opens **Reorder → ⋯ → Morning alerts** once on the live website, signed in. Nobody has looked at it there yet.
- From slices 1 to 9, on real phones and paper: flight mode, a photo, label size.
- Then slice 11, Swaps and 12-month cleanup (§16.2): plan it, then wait for the owner's yes.

**This copy:** `C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6`, branch `claude/vigorous-kapitsa-55c4c6`. Commits after PR 191 are saved here only, not pushed: the key script and notes. `google-services.json`, `keystore.properties` and `apps/partners/.env.production` are in this copy and never in git; the first is nowhere else, so copy it before this folder is ever removed. Never open or print `keystore.properties`: it holds the owner's password.

**Test copy:** slot B was freed and another session now uses it. Run `pnpm testcopy:slots` and take a free one. The TEST app on the phone only talks to slot B.

**A new file for Play:** `pnpm cap:partners:release` (raises the number, since Play refuses one twice, and packs the live files), then `pnpm cap:partners:aab`, and copy the file to the release folder above.

### 16.26 Slice 11: Swaps and 12-month cleanup (planned and built 24 Dec 2026, LIVE the same day, #209; results in §16.27)

**Goal:** when a part is out, the counter sees at once what else on the shelf fits; and a store that closed a year ago leaves nothing of its data behind.

**How we know it worked:**
- An out-of-stock part shows its swaps on its own page and in Sell, without a new search.
- No swap ever shows that Roam's staff didn't check.
- A closed store's data is gone within a few nights of its 12 months, the owners were told 30 days before, and no other store lost a row.

**In this slice:** the checked mark in Dominion; swaps on the part's page and in Sell; the warning email; the nightly cleanup; what Roam's staff see about it.

**Not in this slice:** swaps the shop doesn't stock, swaps on Reorder, swaps while offline, shops marking their own swaps, a store asking to be deleted sooner, swaps in Roam Plug (the next plan can use the same mark).

#### What we found (24 Dec 2026, live, read-only)

| # | Fact | What it means here |
|---|---|---|
| 1 | 172 groups, 174 parts, 49 confirmed. Only 3 groups hold 2 or more confirmed parts, 8 parts in all: front brake pads (NiBK PN5562, SB Nagamochi BP25562, Brembo P 16 013; 62 cars), oil filter (Toyota 04152-40060, MANN HU 6006 z; 1 car), rear brake shoes (Toyota 04495-B1310 and 04495-B2400, Blue Print ADT34155; 2 cars) | There is little to show on day one. It grows as parts are confirmed |
| 2 | The cars a group fits, and the cars it's kept off, are saved for the whole group, never for one part | Two parts of one group always claim the same cars. The person checking has to see that this is right |
| 3 | Updating a group's row raises its revision and writes a history line | The mark gets its own table |
| 4 | Sales, moves, price changes and Roam's own actions refuse to be deleted or changed, by a trigger | The cleanup needs one narrow way through |
| 5 | Photos no part uses are already deleted every night, files first and then the row | The cleanup unhooks the photos and that job does the rest |
| 6 | One business on live: Test Store, closed 22 Dec 2026, no stock | First warning 22 Nov 2027, first cleanup 22 Dec 2027 |
| 7 | A closed store can't be opened by its people. Only Roam can reopen it, and only if an owner is left | The email says to ask Roam to open it again |

#### Rules: swaps

- **P1-115. Only a checked swap is shown.** Being in one group proves nothing. A person at Roam says these parts fit in place of each other, and writes how they know.
- **P1-116. The mark belongs to the exact parts that were checked,** not to the group. A part that joins later isn't covered until someone checks again.
- **P1-117. The mark falls away by itself** for a part that stops being confirmed, moves to another group, or whose maker or number changes. Nobody has to remember. It comes back only by checking again.
- **P1-118. A shop sees only what it stocks:** other parts of its own business that are a checked swap, or the same part in another condition. Never another business's stock. Archived parts and closed shops are left out.
- **P1-119. Order:** this shop first, then its other shops; free to sell first, then the rest. Held parts don't count as free. 10 at most.
- **P1-120. Staff see swaps too,** with the price and never the cost.
- **P1-121. Nothing to show means nothing there:** no empty box on the part's page.
- **P1-122. The app never swaps by itself.** The person picks the other part, and the sale records the part that really left the shelf.

#### Rules: cleanup

- **P1-123. 12 months after closing, everything of the business is deleted:** shops, people's memberships, invites, stock, sales, moves, prices, counts, holds, suppliers, photos, uploads, requests and emails. People's own Roam sign-ins stay.
- **P1-124. One line stays,** so Roam can still answer "what happened to that store?": the business id, parish, when it signed up, closed and was deleted. The name becomes "Deleted business"; phone, email and who opened or closed it are emptied. Roam's own actions stay with their dates, and their written reasons are emptied.
- **P1-125. The owners are told 30 days before,** by email to each owner still there. Nothing is deleted until 30 full days after that email went out. An address that fails 5 times, once a day, counts as told. No owner left: nobody to tell, and it goes at 12 months.
- **P1-126. Reopening stops it.** The clock starts again only if it closes again, with a new email. Once the deleting has started it can't be reopened: "This business was deleted."
- **P1-127. Only a closed business, ever.** Waiting, approved and suspended stores are never touched, however old.
- **P1-128. Small bites.** One business a run, 5,000 rows a night, carrying on the next night where it stopped. Running twice is harmless; two runs never overlap.
- **P1-129. The "never deleted" rule stays for everyone else.** The trigger lets a row go only when its own business carries the mark that its deleting has started, and only this job sets that mark.
- **P1-130. Closing says so.** The Close sheet says when the data will be deleted, and offers the stock and moves downloads first (sales are in the moves).
- **P1-131. A stuck cleanup is seen.** Started more than 7 days ago and not finished: Roam's business list says so.

#### Data

One new migration, `partners_swaps_and_cleanup` (dated when it's made).

| Change | Detail |
|---|---|
| **New tables `public.part_swap_group` and `public.part_swap_check`** | One row for each group a person looked at: `how` (3 to 300 letters), how many parts, `checked_by`, `checked_at`. One row for each part they looked at: does it fit in place of the others, yes or no. Closed to everyone; functions only. (Built as two tables so "looked at, doesn't swap" isn't asked again.) |
| `public.part_swaps(part)` | The other parts with a mark that still holds: both confirmed. A trigger drops the mark when the part's state, group, maker or number changes |
| `public.swap_groups(state)` | For Dominion: groups with 2 or more confirmed parts, as To check, Checked or Changed since |
| `public.set_part_swap_check(actor, group, parts, how, version)` | Marks 2 or more confirmed parts of one group, replacing that group's marks. An empty list = none of them swap. Null = take the check back. Refuses when the group changed since the page was opened |
| `partners.item_swaps(actor, business, item)` | The list for the shop (P1-118 to P1-120) |
| `partners.business` | Adds `cleanup_started_at` and `cleaned_at`, both only allowed on a closed business. `created_by` may be empty once `cleaned_at` is set (today it can never be empty) |
| **New table `partners.cleanup_notice`** | One per owner: business, member, tries, `sent_at`, next try. Deleted on reopening |
| `partners.refuse_change()` | Lets a delete through (and, for Roam's actions, emptying the reason) only under P1-129. Truncate stays refused |
| `partners.clean_old_businesses()` | The nightly work: queue notices, then the oldest due business. Order: notices, holds, requests and photo hooks; counts' lines, price lines, moves newest first; late sales, sales, price changes, counts; uploads; stock, suppliers, invites, members, sections, shops; last the business line, once no photo is left |
| `admin_set_status`, `admin_business`, `admin_businesses` | Reopen refuses after the start (409 `deleted`). They add the delete date, deleted and stuck |

A request nobody asks for any more goes with the last shop that asked, as in P1-86.

#### Jobs

| Job | When | Does |
|---|---|---|
| `partners-old-businesses` | 3:40 am Jamaica, after the photo clean-up | `partners.clean_old_businesses()` in the database |
| `partners-closing-notice` | Every hour, but only calls when one is due. New ones are due from 9:00 am Jamaica; a retry comes 22 and a half hours later, while the mail service still drops a repeat | Wakes `POST /jobs/closing-notice`, 25 emails at a time, one key per notice so a repeat never sends two |

`scripts/lib/testcopyJobs.mjs` already turns any new `private.invoke_…` call to the slot itself; the build checks that it did.

#### Server

| Call | Who | Does |
|---|---|---|
| `GET /b/:business/stock/:item/swaps` | staff+ | The swaps this business stocks |
| `POST /jobs/closing-notice` | the timer's secret only | Sends the waiting emails |
| `GET admin/catalog/swap-groups?state=` | Roam staff | The three lists, with counts |
| `POST admin/catalog/swap-groups/:id/check` | parts list editors | `{ partIds, how, version }`; empty `partIds`: none swap; null takes the check back. 422 `how`, 409 `changed` |

#### Screens

| Screen | Layout |
|---|---|
| **S1. Part's page (changed)** | **This one fits too**, above "Fits these cars", and first under the count when the part is out. A row: picture, maker and number, condition, price, shelf spot, how many are free, and the shop's name when it's another one. Tap opens that part |
| **S2. Sell (changed)** | A result that is out shows a button **2 others fit**. It opens a sheet with the same rows and **Add** on those free in the shop being sold from. Another shop's rows say where they are and can't be added |
| **S3. Swaps to check (Dominion → Parts → Add parts)** | To check, Checked, Changed since. A row: the part type, its makers and numbers, how many cars. **Check** opens a sheet: a tick for each part with maker, number, genuine or aftermarket and its page, the cars, "How do you know?", and **They fit in place of each other**. Checked rows: who, when and how, with **Take it back** behind ⋯ |
| **Close business (changed)** | "Everything is deleted on 24 Dec 2027. Download what you need first." with **Download stock** and **Download moves**, the two files the app already makes |
| **Roam's business page (changed)** | Closed: "Will be deleted 24 Dec 2027". After: "Deleted 24 Dec 2027" and nothing to open. Stuck: "Deleting didn't finish" |
| **The email** | "*Store* closed on 24 Dec 2026. Its stock, sales and photos will be deleted on 24 Dec 2027. This can't be undone. Want it back? Ask Roam to open it again before then." (The emails go out from an address nobody reads, so not "reply".) |

**Every state**

| State | What shows |
|---|---|
| No checked swap, or none stocked | Nothing extra on the page or in Sell |
| All swaps are out too | The rows, each with Out |
| Loading | The page shows first; the rows join without moving the main button |
| Couldn't load, or offline | Nothing on Sell; on the part's page a quiet "Couldn't load" with Try again |
| A swap sold out while the sheet is open | The usual "Only 0 left" message; the row changes to Out |
| Suspended | Can look, can't add |
| Dominion: nothing to check | "Nothing to check" |
| Dominion: someone changed the group meanwhile | "This group changed. Look again." |
| Reopen pressed after deleting started | "This business was deleted." |

#### Drawings (4, all made 24 Dec 2026)

| Screen | Phone | Desktop |
|---|---|---|
| S1 This one fits too | 76: project 11502744826090261108, screen bf56b6d6d740431db9cee924fc5d96b9 | 68: project 9179282005204682940, screen 75bf755177d247a980c193eceddd2618 |
| S3 Swaps to check | Dominion phone 56: project 3475915974199919733, screen d56cfefefae048df8f51053591b15925 | Dominion desktop 56: project 8758200262670439434, screen e92d178231674a5da3ed22b82337c091 |

S2 and the check sheet are built from the drawn sheet and dialog. The Close sheet and Roam's page only change words and buttons.

#### Test copy

As built, the checks make their own groups, stock and closed stores, so the shared fake data stays as it was. The plan was: the seed gets a checked group with stock in two shops and in a second business, a group to check, one changed since, and closed businesses at 10, 11 and 12 months with every kind of row. Closing dates are set back in the database; the clock isn't changed.

#### Scenario list

P phone, T tablet, D desktop, A server or database.

| # | Scenario | Sizes |
|---|---|---|
| 1 | Out part with a checked swap in this shop: on its page, tap, sell it | P T D A |
| 2 | In Sell: "others fit", Add, the sale records the part that was added | P T D A |
| 3 | Swap only in another shop: named, can't be added here | P T D A |
| 4 | Same part, used instead of new | P D A |
| 5 | Group not checked: nothing shows | P D A |
| 6 | A part joins the group after the check: not shown until checked again | P D A |
| 7 | Unconfirmed, moved to another group, new number, new maker: each drops out | A |
| 8 | All held, all out, archived, closed shop | P D A |
| 9 | Another business's stock never shows; staff see no cost | P D A |
| 10 | Not linked, no swaps, more than 10 | P D A |
| 11 | Loading, couldn't load, offline, suspended, long words, light and dark | P T D |
| 12 | Dominion: check, changed since, check again, take it back | P D A |
| 13 | Dominion: one part ticked, no reason, group changed meanwhile, two people at once | P D A |
| 14 | Dominion: a viewer looks but can't check; others refused | P D A |
| 15 | 11 months: email queued once for each owner, sent once, even when the answer is lost | A |
| 16 | Email fails 5 times; no owner left; two owners | A |
| 17 | 12 months but told only 10 days ago: not yet | A |
| 18 | 12 months and told: every table is empty for it, the one line stays with no name, phone or reason | A |
| 19 | Every row of the other businesses is the same before and after | A |
| 20 | More than 5,000 rows: finishes over several nights; stopped halfway, carries on | A |
| 21 | Two runs at once; a run again after it finished | A |
| 22 | Photos: files go first, then the rows, then the business line | A |
| 23 | Reopened at 11 months: the notices go; closed again: a new year and a new email | D A |
| 24 | Reopen against the start of deleting, at the same moment | A |
| 25 | Waiting, approved and suspended for 2 years: untouched | A |
| 26 | Deleting a sale, move, price change or Roam action of any other business is still refused, by the server's role too | A |
| 27 | Close sheet: the date, both downloads, then close | P T D |
| 28 | Roam's page: will be deleted, deleted, didn't finish | P D |
| 29 | A former member signs in after: the business is simply not there | P D A |
| 30 | A test fails if a new partners table is added that the cleanup doesn't know | A |

#### Done tests

1. Check the front brake pads in Dominion. In a shop with Brembo out and NiBK on the shelf, open Brembo, see NiBK, and sell it. Add a fourth pad set to the group: it doesn't show.
2. On the test copy, a store closed 12 months ago with 12,000 rows is gone after three nightly runs, and a count of every other store's rows is the same as before.
3. Scenarios 1–30 pass, and all earlier partners and Dominion parts checks still pass.
4. The migration replays from empty.

**Build order:** 1) bring in the latest main (this copy is behind it); 2) drawings; 3) database file and its checks; 4) server; 5) the two apps; 6) scenarios and code review.

**Go-live order:** 1) the database file, with its logbook line only in the pasted SQL; 2) the `partners` and `fleet-core` server functions; 3) Dominion and the Partners app; 4) one sentence on the privacy page: "A business you close is deleted 12 months later, with its sales and stock records. We email its owners 30 days before."; 5) check the 3 groups in Dominion. This changes nothing for the paused Android app except that its file must be built again before it is ever uploaded.

### 16.27 Slice 11: results and what is left (24 Dec 2026)

**Built, reviewed and checked on test copy slot b. Saved on this PC only: nothing is pushed or live.**

| Check | Result |
|---|---|
| Scenarios 1 to 30 of §16.26 | 30 of 30 pass. On screen: `e2e/partners-swaps.spec.ts` and `e2e/dominion-swaps.spec.ts`. Database and server ones: `supabase/tests/partners_cleanup_checks.sql`, `scripts/partners-api-checks.mjs` (part 10j), `scripts/partners-race-checks.mjs`, `partners.test.ts` |
| All Partners screens, 3 sizes | 491 pass, 0 fail (235 don't apply to a size) |
| Dominion parts screens | 96 of 96 |
| API | 1,105 of 1,105 |
| Races, both database files, server tests (33), app unit tests | All pass |
| The migration from empty | Replays; the slot was rebuilt from nothing |

**Found and fixed on the way**
- "Back to the sale" could open another shop's sale.
- The count of others that fit read the whole stock for each part that is out. It now uses an index: 1,000 such parts take 1.3 seconds, was 2.4 and growing with the store.
- The Reopen sheet could stay open over a business that is already deleted.
- One older API check had been broken since slice 10 (a word renamed in one place only).

**Can't be tested here:** a real closing email arriving (the test copy has no mail settings).

**Good to know**
- The closing email says "Ask Roam to open it again", but no Roam address or number is written anywhere in the app or the emails. The owner may want to pick one.
- The API and race checks need a freshly rebuilt slot, run before the screen checks: those leave thousands of made-up parts. After `testcopy:reset` the slot's timer key is gone until the next `pnpm testcopy`.
- The first real deletion can't happen before 22 Dec 2027 (Test Store).

**What is left:** nothing. LIVE 24 Dec 2026 (#209).
