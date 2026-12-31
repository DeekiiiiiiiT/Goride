# Roam Nexus website (roamnexus.app)

## Where we stopped
30 Dec 2026: the owner approved the moving sample of "The Knot". A Stitch test was rejected, so our own 3D stays; the vehicles and bags were rebuilt in Blender. **The pages are planned below, not built.** Nothing is live. Next: slice A (§9).

- See it: `node apps/nexus/site/preview.mjs 3050 C:/Roam/Goride/apps/plug/node_modules/three`, then http://localhost:3050
- Check it: `PLAYWRIGHT_FROM=C:/Roam/Goride/package.json node apps/nexus/site/check-site.mjs http://localhost:3050/ smooth` (also `use`, `plain`)
- Every object alone: http://localhost:3050/bench.html (add `?back` for the other side, `?new=van&turn=.65` for one up close)
- Rebuild an object: `blender -b --factory-startup -P apps/nexus/models/build.py -- <full path>/apps/nexus/site/models van` (Blender 5.3). Look for `CUT FAILED` in what it prints.

## The one idea
You are at the place where Roam's roads are tied together, and when you scroll, the knot loosens and hands you one product at a time, then ties itself back up into the logo. "Nexus" comes from the Latin for "to bind or tie".

## The look
- Six strands, each a different road: Fleet asphalt, Rides violet night road, Driver dashboard glass, Rush woven ribbon, Rush Courier bike lane, Plug transit line.
- The weave is a true alternating knot (`strands.js`): each strand goes over, then under. `WAVE` keeps every crossing clear.
- Traffic keeps left. No people.
- Dark graphite, one warm light at the centre.

## Claims
Fleet, Driver and Plug are shown as ready. Rides, Rush and Rush Courier say "Coming soon": they have no real customers or shops yet. The link shown between products (Driver into Fleet) works today.

## Before the real site
- The real site needs three.js's Draco unpacker (`examples/jsm/libs/draco/gltf`) served next to it.
- Try it on a real phone.
- Make the logo's small version (app icon, browser tab). At small sizes six strands may be too fine.
- Pages: planned in the next part.
- roamenterprise.co stays paid; roamdriver.co can go after §7.

# The pages (planned 30 Dec 2026)

**Size:** Full (it takes over the privacy page every store listing points to, and moves sign-in links).

## 1. Goal
**A stranger who opens roamnexus.app knows within five seconds that Roam makes apps for moving people and things, and is one tap from the right one.**
- For: drivers, fleet owners, people on the road, shops; and anyone checking who is behind an app (Google, Apple, a bank, a partner).
- Works when: store visits and Fleet sign-ups arrive marked as coming from this site, and a new person can say what Roam does after one look.

## 2. What is true today (checked 30 Dec 2026)
| Claim | Where a person does it | Checked |
|---|---|---|
| Roam Fleet: open an account | roamfleet.co/signup | Sign-up is set to "open" on live |
| Roam Fleet on Android | Google Play | Page is up |
| Fleet: vehicles, drivers, trips, fuel, tolls, driver pay, bank and cards, reports | Roam Fleet | Pages exist in the live app. Each line is tried on live again before its words are final |
| Fleet: see a vehicle on the map | Roam Fleet, vehicle page | Works, but needs a tracker fitted. The site says so |
| Roam Driver: record trips, fuel and tolls from a photo, see pay | Google Play | Page is up. Phone only |
| Roam Plug: buses, taxis, gas stations, help, your vehicle | Google Play, roamplug.app | Page is up; claims table in `plug-website.md` §3 |
| Roam Plug Partners: auto parts stores | partners.roamplug.app | Up. Not on Google Play |
| Roam Rides | | **Not on Google Play.** Coming soon |
| Roam Rush, Roam Rush Courier | | On Google Play since October, but no real shops yet. **Coming soon, no store button**, or people install an empty app |
| iPhone | | Driver, Fleet and Plug not found in Apple's store. "iPhone app coming soon" on Driver and Plug. Fleet works in the iPhone's browser |

The site never shows: numbers of users, reviews, partner names, prices, "Limited", Roam Dominion, a team page or people.

## 3. The shape
Same top bar on every page: logo (Home), **Products**, **For business**, **Help**, and the main button **Find your app**. On a phone: logo, Find your app, menu button. No "Sign in" in the top bar: each product signs in at its own place, and its page has the button.

Same footer: six products; For business, Become a partner; About, Help; Privacy, Terms. "Roam Nexus" and the year.

| # | Address | Heading | Main button |
|---|---|---|---|
| 1 | `/` | Where everything that moves meets. | Find your app |
| 2 | `/apps` | What do you want to do? | one per answer |
| 3 | `/fleet` | Run your vehicles from one place | Open an account |
| 4 | `/driver` | Your driving day, on your phone | Get Roam Driver |
| 5 | `/plug` | Find your way on any road | Get Roam Plug |
| 6 | `/rides` | Get a ride | Find your app (Coming soon) |
| 7 | `/rush` | Order from shops near you | Find your app (Coming soon) |
| 8 | `/rush-courier` | Deliver orders and get paid | Find your app (Coming soon) |
| 9 | `/business` | Put your business on Roam | one per kind |
| 10 | `/about` | Nexus means tied together | Find your app |
| 11 | `/help` | Help | one per product |
| 12 | `/privacy` | Privacy | none |
| 13 | `/terms` | Terms | none |
| 14 | anything else (404) | This strand doesn't lead anywhere | Go to Home |

"Products" in the menu opens the six products in a panel (desktop) or inside the menu (phone). It is a list of pages, not a page of its own.

## 4. Each page
**1. Home.** The approved knot. Each of its stops gets one button that opens that product's page ("See Roam Fleet"). The main button changes from "See what we make" to "Find your app"; scrolling still goes through the knot. A person who never scrolls can still reach everything from the top bar.

**2. Find your app.** The quickest page on the site. Six large answers, each with its strand and object: Run vehicles → Fleet; Drive for work → Driver; Get around, on foot or driving → Plug; Get a ride → Rides (Coming soon); Order food and goods → Rush (Coming soon); Deliver orders → Rush Courier (Coming soon). Ready ones first. Each opens that product's page.

**3 to 5. A ready product (one template).**
1. First view: its own strand, close up and moving with its own vehicles; name, heading, one line, main button.
2. Three or four things you can do. Each: a few words, one line, a picture taken from the real app with made-up data.
3. **Tied to:** the products it works with today, each a button to that page. This is the "nexus" idea on every page. Only working links: Driver and Fleet.
4. The main button again, and on a computer a code to scan for the phone apps.

| | What you can do | Buttons |
|---|---|---|
| **Fleet** | Know every car and driver · Fuel and tolls checked for you · Pay drivers the right amount · See what the business really makes. Then one line, **Coming to Fleet:** delivery, taxi, rental, trucking, shipping | **Open an account** (roamfleet.co/signup), **Sign in** (roamfleet.co), Google Play badge |
| **Driver** | Record a trip · Snap the pump, the receipt is done · See what you earned. One line: works with your company (a driver on their own has no Start Trip yet, seen 30 Dec) | Google Play badge. iPhone: "iPhone app coming soon" |
| **Plug** | Buses, stops and fares · Gas stations and places near you · Help when you need it · Your vehicle's papers and service | Google Play badge, **Visit roamplug.app**. Kept short: roamplug.app is its real site |

**6 to 8. A product still coming (one template).** First view as above with a "Coming soon" chip, three lines on what it will do, and "Tied to" in plain words. No date, no sign-up form, no store badge.

**9. For business.** Fleet owners → Roam Fleet. Auto parts stores → **Become a partner** (partners.roamplug.app). Restaurants and shops → Roam Rush Partner, Coming soon.

**10. About.** What nexus means, with the knot tying itself; what Roam makes, in three lines; "Made in Jamaica". No people, no team, no registration claims.

**11. Help.** Pick a product, then its common questions open in place. Plug → roamplug.app/help. Fleet and Driver → 5 or 6 questions each, taken from how the apps really work, always including "I forgot my password" and "Delete my account". Contact buttons come from the settings already used by the apps; with none set they don't show.

**12. Privacy, 13. Terms.** Plain light reading pages, no 3D. See §6.

**States.** Pages are words and pictures, so no loading or empty state. With no 3D, scripts off, or "reduce motion" on: the still picture, all words, all buttons. With no internet after loading: nothing breaks.

## 5. Look and speed
- One world: every product page is the same knot, seen from that strand. Its still picture is taken from the same camera spot as Home's stop, so opening it feels like stepping closer.
- Each page loads only its own objects (Fleet: van, truck, car; Plug: bus, taxi). Words and picture first, 3D after, under 500 KB before scrolling.
- Always dark, except Privacy and Terms.
- No Stitch: the owner turned it down for this site. The pages are built straight from the approved look, and **the owner sees Fleet first**; the other products copy it only after a yes.
- Phone 393, tablet 820, desktop 1440.

## 6. Privacy and Terms (must come before the old domains go)
Every store listing and app points to roamenterprise.co/privacy.

- **Privacy, one page:** a short general part, then one section per product, each with its own address (`/privacy#driver`). Plug, Plug Partners and T-Tag Reader sections move over word for word.
- **New: Roam Driver, Roam Fleet, Rush, Rush Courier.** Written from what the code really collects. Roam Driver must name location recorded during a trip with the screen locked.
- **Deleting an account** is told inside each product's section (`#plug` is already Plug's delete address at Google). `#plug`, `#plug-partners` and `#ttag-reader` keep their exact names.
- Store listings change to the new address when each is next updated; until then the forward covers them. That includes Google's separate delete-account field.
- **Terms, rewritten:** today's promise "99.9% uptime", "global supply chain visibility" and API keys. New ones say only what the products do. A lawyer should read both; the site can go live before that because it replaces worse words.
- Rush apps can read their legal links from saved settings: check the live values.
- Who runs it: the same operator line the store listings use, changed only when the owner says so.

## 7. The two old domains (a separate job, after the site is live)
The website does not wait for this, and nothing here is needed to go live.

**roamenterprise.co stays paid.** Its sign-in, staff invites, delivery links and two sub-sites all depend on that exact name, and every installed app and store listing opens its privacy page. Moving it to a temporary address would be risky work thrown away when Enterprise becomes part of Fleet. Only two of its pages change now: **/privacy and /terms forward to roamnexus.app**, by page, never the whole domain. It can go once Enterprise is inside Fleet and no phone still runs a version that points at it. There is no forced update today, so that date can't be promised.

**roamdriver.co can go, in this order.** It holds only the Driver staff pages, password links for the web, and password links that staff send to drivers. Those move to **driver.roamnexus.app** (same project, not linked from the website).
1. Server first: `OUR_SITES` (`dominion_gates.ts`), the host checks (`product_line.ts`, `platform_settings.ts`, `org_scope.ts`, `register_residual_monolith_routes.tsx`) and the allowed-website list learn the exact address `driver.roamnexus.app`, never all of roamnexus.app. With tests.
2. Sign-in allow list: live, `supabase/config.toml` and `SUPABASE_REDIRECT_CHECKLIST.md` together.
3. The address is attached and has its certificate. A staff sign-in and a reset work there.
4. Code: both recovery lists, `driverAuthRedirect.ts`, links in Dominion and Fleet Admin, tests. A driver reset sent by staff is tried again.
5. Old `/admin` forwards (temporary, 307). Old `/reset-password` keeps working until the last old email has expired, then says "Ask for a new link". The old home page stays last: a browser there may still hold a trip that was never sent.
6. The old address clears what it saved in browsers (`Clear-Site-Data`), removes its service worker, and staff sessions from it are signed out.
7. It comes off all three lists: sign-in, `OUR_SITES`, and the live `CORS_ALLOWED_ORIGINS` setting. Tested: the old address is refused.
8. Only then does the owner stop paying.

Undo: steps 1 to 5 are additions, so undo is taking the forward away. Step 7 is undone by putting the three entries back. Staff sign in once more at the new address.

## 8. Old links
Run on the copy and again on live.
- With the website: roamenterprise.co/privacy, `#plug`, `#plug-partners`, `#ttag-reader`, /terms. The part after # must survive the forward. roamenterprise.co /, /admin, /reset-password, /pod/… must be unchanged.
- With §7: roamdriver.co /, /admin, /reset-password, a reset asked for before the move, and one sent by staff.

## 9. Build checklist
- [x] **0.** Roam Driver section on the live privacy page (finding 1). Live 31 Dec 2026 on roamnexus.app/privacy, which the old address forwards to
- [x] **A.** (built 30 Dec 2026: `node apps/nexus/site/preview.mjs`, checks in `check-site.mjs`; pages not built yet show a stand-in) Frame (top bar, footer, menu, 404), Home with its new buttons, **Fleet page**. → owner looks
- [x] **B.** Driver, Plug, Rides, Rush, Rush Courier and Find your app (built 30 Dec 2026, local only)
- [x] **C.** For business, About, Help (built 30 Dec 2026, local only). Help has no contact button: no support address is set for this site
- [x] **D.** Privacy and Terms (built 30 Dec 2026, local only; a lawyer should read both; roamenterprise.co forwards here only when the site goes live)
- [x] **E.** Small logo (three strands: six are too fine), browser tab picture, share picture for each page (built 30 Dec 2026, local only)
- [x] **F.** Every scenario, real phone, code review. Done 30 Dec 2026: the build that goes live (`pnpm --filter @roam/nexus build` → `apps/nexus/dist`, settings in `apps/nexus/vercel.json`), all scenarios on it, code review (5 found, 5 fixed). The owner tried it on their phone: looks good
- [x] **Going live**, done 31 Dec 2026: Fleet sign-up #307, website #308, GoDaddy A record `@` = 216.198.79.1, forwards in `apps/enterprise/vercel.json`. That site's automatic deploy is paused: build it by hand with `vercel deploy --prod --skip-domain --archive=tgz`, test, then `vercel promote`. The steps were (only on the owner's word, in this order): 1. the new Fleet sign-up is live. 2. This branch on main. 3. A Vercel project `roam-nexus`, root folder `apps/nexus`, linked to the repo; the build runs. 4. roamnexus.app and www point to it at GoDaddy (www forwards); certificate. 5. `check-site.mjs` and the website checker on the live address; a missing file under /s/ must not be kept for a year. 6. roamenterprise.co/privacy and /terms forward here. Undo: turn the forwards off; the old pages are still there
- [ ] **G.** §7 for roamdriver.co, its own job

Pages are plain files made by a small script (as roamplug.app), in `apps/nexus`, with its own Vercel project.

## 10. Done-tests
1. On a phone, the first view of every page shows name, what it does and the main button.
2. From Home, any product is two taps away at most.
3. A phone goes to its own store; a computer sees a code to scan; an iPhone never sees a dead button.
4. No store badge on Rides, Rush or Rush Courier.
5. Scripts off, reduce motion, no 3D, and 3D files blocked: every word and button is still there on every page.
6. Wrong address answers 404 with a way home.
7. `tools/check-website.mjs` passes at all sizes; every old link in §8 lands right.
8. Each claim in §2 was done once by a person's path on live before the words were final.
9. Privacy: every kind of data each app asks for in its store form is named in its section.
10. After §7: a staff reset, and a reset staff send to a driver, both work at the new address; the old address is refused by all three lists.
11. The words "Limited", "Dominion", people, reviews and user counts appear nowhere.
12. Smooth on a real mid-range phone.

## 11. Out of scope
Prices, blog, careers, waiting lists, visitor tracking, other languages, moving roamplug.app or roamfleet.co, joining Enterprise into Fleet, roam-s.co and roamhaul.co.

## 12. Findings
1. **Roam Driver is missing from the live privacy page.** Drivers' trip location is recorded with the screen locked, but the page never says so; the store checklist (`docs/store/driver/background-location.md`) wrongly says it does. Fix: write the Roam Driver section now, on the current page, ahead of the website.
2. The old company site shows made-up driver quotes. Fix: take the quotes off when /privacy starts forwarding; nothing from that site is reused.
3. The addresses printed on the old site (`@roamenterprise.co`) can't receive email: the domain has no mail set up. Fix: new pages use only the settings address.
4. Terms promise things no product does. Fix: §6.
5. **Attacked 30 Dec 2026 by a fresh checker: 18 problems.** The worst were checked in the code and are true. Moving the Enterprise sub-sites under new names would have made sign-in impossible (`productDoor.ts`), a third trust list was missed (`OUR_SITES`), old password emails would have failed, and a buyer of a lapsed domain could read sign-ins left in a browser. Fixed by not moving Enterprise at all and rewriting the roamdriver.co steps.
6. Accepted: Fleet's "Coming to" line is a public promise. It is the owner's decision of 30 Dec 2026, with no dates.
7. To check before §7: whether Google's sign-in screen or a map key names roamdriver.co.
