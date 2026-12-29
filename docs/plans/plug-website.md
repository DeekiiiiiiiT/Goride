# Roam Plug website

**Size:** Full (it closes the browser version of the app and changes where links and emails go). Worktree `C:/Roam/goride-plug-website`, branch `plug-website`.

## Where we stopped
**29 Dec 2026, later: every page is built and tested on this copy. Nothing is live.** Home, Partners, Get the app, Help, Routes, one page for each route, shared links, new password, not found. The owner looks at http://localhost:3002, then says when to go live.

**Going live, in this order, on the owner's word:** 1. the database: `20261229155931_plug_all_routes.sql` and `20261229163849_plug_phone_alerts.sql` (each with its logbook line in the pasted SQL only). 2. The server (`platform-catalog`, `explorer`, `partners`). 3. A new Play version that opens `/open/…` links, and `assetlinks.json` with Google Play's signing print, so links open the app without asking. 4. The website and the privacy page, the same day. The two settings the route pages need are already in the Vercel project.

**Going live, 29 Dec 2026 (the owner said "Go live"):**
- Step 1 done: both database files are on production with their logbook lines, and match these files exactly (154 buses come back).
- Step 2: the server goes to main in its own pull request (#267), because merging this branch publishes the website at once. `plug_admin.ts` stays here: its password email opens `/password`, which only the new website has.
- Step 3: Play 5 (1.0.4) after the server is live. `/.well-known/assetlinks.json` is now part of the website, with Google Play's print read from the Play version on a phone. Phones on Android 17 or newer may need a second print from Play Console.
- Step 4: this branch to main (website, privacy page, `plug_admin.ts`), once Google has approved Play 5. The privacy page's app (Enterprise) never deploys by itself: deploy it by hand.

**Not proven yet:** how smooth the drive is on a real phone. **Phone alerts work on a real phone (29 Dec, `e2e/plugphone-alerts.spec.ts`):** Roam Plug and its test app are in the Firebase project `roam-rush`; `google-services.json` is in `apps/plug/android/app/` of this copy only (gitignored). Play version 5 (1.0.4) is built. The shrunk test app (`plug-phone-build.mjs --shrunk`) passes too: alerts 2 of 2, older scenarios 11 of 11. Left: going live. Version 5 goes to Play only after the database and server are live.

Earlier the same day: the owner asked for a futuristic road theme (roads, vehicle care and travel together, full 3D and movement). It replaces the calmer line idea. **A moving 3D sample of Home is built** in `apps/plug/site/` and passes its checks (§6). The app is untouched. **The owner approved the look on 29 Dec 2026 (round 2 below).** The other 13 screens are drawn (below). Next: the owner looks at them, then round 2 of the plan (§13).

**Round 2 of the sample (same day):** the owner said the first one looked fake and rushed ("the buildings are literally floating boxes"). Rebuilt object by object: `kit.js` (buildings), `surfaces.js` (walls, glass with rooms), `vehicles.js`, `city.js` (streets). `bench.html?thing=shop` shows any object alone. Rule from now on: every object must be recognisable alone on a plain floor, and the town with its road hidden.

**Owner's rule, 29 Dec 2026: Roam Plug is used only through the app stores.** No browser version, no "Open in browser" anywhere. Only Roam Plug Partners works on the web and as an app. The earlier idea of moving the app to `/app` is dropped (§8).

**The 13 screens are drawn in Stitch by Claude, as the owner asked** (29 Dec 2026, account "deeki"). Each was looked at against the prompts. Use only the ids below: corrected drawings were saved as new screens, so older versions of some may sit beside them.

| Screen | Desktop, project `2544127492117774170` | Phone, project `1149490557970223946` |
|---|---|---|
| 1 Partners | `d40e4ba00b07445fa77b8342812365d1` | `28f82fdcfd0e49f39c721802b5fe5a01` |
| 2 Get the app | `da83c638ab234ab9bc8a114d5dd9faf8` | `116404a8d04b4d0ca61777498d907c8c` |
| 3 Help | `0aa8a679d28b407c82e0004db6dd0d35` | `b20a12986ee44f3394337b69a1c3086f` |
| 4 Routes | `01e17fb07543479b92be7a7de37eff39` | `02ce455e9f1e4e4ba57a3e7f6f027dfa` |
| 5 One route | `b6a0afec715b4195a78495d41ba5259e` | `03da3540a73a4856a2348c1e57b683ac` |
| 6 Page not found | `e206712d96c8447fa658313de097f058` | `2eaf6d809f3440f1a1e5de5ae3000c7f` |
| 7 Menu open | | `1877788634ab437e9825365d0eded0fd` |

The code settles these, not the drawings: every scene comes from our own 3D town; bus, taxi and business pictures are the full-colour ones (Routes drew plain bus icons); the scan code is a real one; the store button becomes Google's official badge; the logo is the real one (some drawings show another plug); the desktop columns line up on one 1200px column; the ticket is pure white; the line in the phone menu joins its stops.

See it: `node apps/plug/site/sample-server.mjs 3002`, then http://localhost:3002

## 1. Goal
**A stranger who opens roamplug.app knows what Roam Plug is within five seconds and gets the app in one tap.**
- For: people on foot, drivers, and businesses that could join.
- Works when: store visits that came from the site show up in Play Console (the store button carries the site's name), and a new person can say what the app does after one look.

## 2. Today
- roamplug.app is the phone app itself (`apps/plug/index.html`). On a computer it is a 480px strip in the middle of an empty page.
- The page has no words until the app loads, so search engines and link previews get nothing.
- Every address answers "found", even wrong ones (`apps/plug/vercel.json` sends everything to the app). `robots.txt` and `sitemap.xml` return the app's page.
- App pages live behind `/#/…`, so no page can be found by a search engine.
- Google Play: live (`co.roam.plug`). Apple: no Roam Plug found for that app id in the US or Jamaica stores.

## 3. What is really live (read-only check, 29 Dec 2026)
| Claim on the site | Where a person does it | Live today |
|---|---|---|
| Buses, their numbers and fares | Go | **Yes, strongest.** e.g. 21 Spanish Town to Half Way Tree J$100, 512 Mandeville to Kingston J$600 |
| Taxi routes and usual fares | Go | **One route from Spanish Town.** Seen in 3 towns checked; the owner adds more over time |
| Gas stations | Nearby | **Yes**, 59 answered around Spanish Town |
| Food, ATMs, pharmacies, restrooms | Nearby | Around Spanish Town the answer held none. Counted again for the whole country before going live |
| Emergency numbers, nearest help, share where I am | Help | Yes: numbers are country-wide |
| Vehicle papers from a photo, service plan, fuel | Vehicle | Yes, with an account |
| Find a part in a shop, ask to hold it | Vehicle, Parts | Feature is live; no shops yet |
| Auto parts stores can join | partners.roamplug.app | Yes |
| Mechanics, Facilities, Online motor vehicle services | | "Coming soon", as the Partners app says |

**So the order is:** buses and taxis, gas stations and places, help, your vehicle, partners. The site never says how many routes, places or shops there are.

## 4. Who sees what
Everyone sees the whole site, no sign-in. The app, Roam Plug Admin and Partners keep their own sign-in.

## 5. Pages
Same top bar on all: logo (Home), **Partners**, **Help**, and the blue **Get the app** button. On a phone: logo, Get the app, menu button. Same footer on all: Home, Get the app, Partners, Become a partner, Help, Privacy. A menu item opens a page; every other action is a button.

| Address | Heading | Parts and buttons |
|---|---|---|
| `/` | Find your way on any road | See §6 |
| `/get` | Get Roam Plug | **Android:** Play badge. **iPhone:** "iPhone app coming soon". **Computer:** code to scan, Play badge |
| `/open/…` | See it in Roam Plug | Where shared links land when the app isn't installed. **Android:** Open in Roam Plug, Play badge. **iPhone:** "iPhone app coming soon" |
| `/password` | Choose a new password | From the password email. The one job left on the web: new password, Save, then Open in Roam Plug |
| `/partners` | Bring your business to Roam Plug | Four kinds of partner; what a parts store gets; three steps to join; **Become a partner** opens partners.roamplug.app |
| `/help` | Help | Questions that open and close, WhatsApp and Email buttons |
| anything else | This page isn't on the map | Go to Home, Get the app. Answers 404 |
| `/routes`, `/routes/<name>` | Routes; "Spanish Town to Half Way Tree" | **Slice 4.** Published routes only, each its own page |

States: the site is words and pictures, so there is no loading or empty state except: **Help** contacts couldn't load → the buttons stay hidden and the questions still work; **Routes** search with no match → "No route found" and Clear.

## 6. Home, stop by stop
**The idea (theme "Open Road", 29 Dec 2026): "You are on a road of light at night, and when you scroll, it drives you to sunrise."** One 3D road, one unbroken drive. Its edges change colour at each stop. The three subjects each get a scene: getting around (city, bus and taxi, places), vehicle care (a service bay that sees through the car), travel (the bridge over the sea at sunrise).

| Stop | Heading | Shows | Button |
|---|---|---|---|
| 1 Start | Find your way on any road | "Buses, taxis, gas stations and help, on foot or driving. Free." over the city, with routes as lines of light | Play badge. Computer: code to scan |
| 2 Go | Know the bus, the stop and the fare | A bus ticket and a taxi ticket; a bus and a taxi pull in at a stop | |
| 3 Nearby | See what's around you | Glowing place signs beside the road | |
| 4 Help | Help when you need it | Police, ambulance, fire; three lit signs | |
| 5 Vehicle | Your vehicle, looked after | Papers' end dates, service, fuel; a ring of light passes over a car and shows inside it | |
| 6 Partners | Our partners | Four kinds; Auto parts "Joining now", three "Coming soon"; four shops, one lit | Become a partner |
| 7 Phone | Take it with you | The road runs into a giant phone at sunrise | Get the app |

**Rules of the drive**
- Words and buttons are ordinary page text, there before the 3D loads and without it (no scripts, no 3D, graphics lost: all pass).
- It rests 20 seconds after the last movement, and lowers its own quality when a machine is slow. If it is still too slow, it switches itself off and the plain night-to-sunrise background shows.
- Reduce motion: the same scenes as still pictures.
- Checked by script 29 Dec on this PC: 60 frames a second at 1440 x 900 and at phone size; fits 360 x 640, 393 x 852, 820 x 1180, 1180 x 820, 1440 x 900, 1024 x 600 and a phone held sideways. **Not yet checked: a real mid-range phone.**
- To do when built for real: Google's official badge (the sample has a stand-in), three.js added to the Plug app and loaded in its own file, a menu on phones, contrast measured on the brightest scene, a picture for link previews.

Driver and pedestrian are equal: neither comes first in words or pictures.

## 7. Rules
1. Store badges: official artwork, one pair per page at most, only stores we're live in. Apple's badge goes in the day the iPhone app is live: one setting, no redesign.
2. The site never says "checked", "not confirmed", "database" or what Roam lacks.
3. No people, no other company's logos, no flags. Money is J$.
4. App pictures come from the real app through a script, with live data or plainly made-up names, never mixed in one picture. No fares in a picture unless they are the live ones.
5. The support WhatsApp and email come from the country settings the app already uses, fetched when the Help page opens, so they aren't printed in the page.
6. The website is always dark: a road at night that ends in sunrise. The app keeps its own light and dark.
7. No tracking cookies.

## 8. Old links (nothing may break)
The app itself leaves the web. `/admin` stays: it is the team's tool, not Roam Plug.

| What | Now | After |
|---|---|---|
| New shared links | `share.ts` makes `roamplug.app/#/places/…` | `roamplug.app/open/places/…`. With the app installed it opens there; without it, the `/open` page |
| Shared links already sent, and from older phone apps | `roamplug.app/#/…` | Home's first script sends them to `/open/…` |
| "See on Roam Plug" in Partners | `/#/places/…` | `/open/places/…` |
| Password email | `roamplug.app/#reset=…`, handled by the web app | `/password#reset=…`; the old form is forwarded |
| Google, Apple and email sign-in in the phone app | comes back to `co.roam.plug://login` | unchanged |
| Web alerts | need the web app | end with it (finding 7) |
| Installed copy on a home screen | opens the web app | opens the website; its offline copy is removed so nobody is stuck on an old one |
| Phone apps | carry their own pages | same, plus opening `/open/…` links (needs a new Play version) |
| "Roam Plug is in your country" email, Play's website link | `roamplug.app` | the website, which is right |
| Deleting an account without the app | "sign in at roamplug.app" on the privacy page | the privacy email; the privacy page's words change the same day |

## 9. How it's built
- **Pages:** `apps/plug/site/pages.mjs` holds every word and layout as plain text, and gives plain HTML. No React, no app code. `vite.web.config.ts` writes the fixed pages when the site is built.
- **Route pages:** `apps/plug/api/routes.mjs` runs on the host and makes `/routes`, `/routes/<name>` and `/sitemap.xml` from what is published now. The host keeps each answer ten minutes; if our server is down the last good list is used.
- **Database and server:** one new read-only function, `places.plug_all_routes`, behind `GET /v1/all-routes` (30 asks a minute). It gives only what Roam Plug already shows.
- **The drive:** `road.js` and the pieces beside it, fetched on Home only, after the words are on screen. A machine that is too slow, or has no 3D, keeps the plain night-to-sunrise background.
- **Scenes on the other pages** are pictures of the same 3D town: `node site/take-pictures.mjs`. The app picture and share pictures: `node site/take-app-picture.mjs app|share`.
- **Host rules** are in `apps/plug/vercel.json`; the local preview reads the same file.
- **Run it:** `pnpm --filter @roam/plug build:web`, then `preview:web --port 3002`. Set `PLUG_ROUTES_FILE` to a saved answer until the server has the new address.
- **Checks:** `playwright.website.config.ts` (stand-in answers; `WEBSITE_LIVE=1` for the test copy), `site/site.test.ts`, `src/links.test.ts`. All but the test-copy ones run in CI.

## 10. Slices
1. **Links:** `/open`, `/password` and the phone app opening shared links, all of §8 tested on the test copy.
2. **Kit and Home,** with the moving line shown to the owner as a working sample first.
3. **Get the app, Partners, Help, Not found.** Then live, on the owner's word: the website replaces the browser version in one go, after the new phone app is in Play.
4. **Route pages,** built from published routes, refreshed daily. Bus routes are enough to begin.

## 11. Done tests
1. On a phone, tablet and computer, Home's first view shows the name, what it does and how to get it, without scrolling.
2. With scripts off, every page shows its words and working links.
3. Each row of §8 passes in a fresh browser and in one that used the browser version before.
4. No page of roamplug.app except `/admin` opens Roam Plug itself, and no button offers it.
5. Android opens Play from Get the app; iPhone sees "coming soon" and no dead button; a computer shows a code that opens `/get`. A shared link opens the installed app.
6. No Apple badge anywhere while the app isn't in the App Store.
7. A wrong address answers 404 and offers Home.
8. The phone build contains no website page and opens the app.
9. Every claim in §3 is checked on live the day it goes live; a claim that fails is taken out.
10. Reduce motion on: the whole page is there and still.
11. Main heading within 2.5s on a mid-range phone; under 500 KB before scrolling.
12. Support details aren't in the page's HTML; the buttons still work.
13. Become a partner opens the Partners app.
14. Light and dark both readable; keyboard reaches everything; the phone menu closes with Back and Escape.
15. A link sent in WhatsApp shows the site's picture and title.
16. All of today's Roam Plug tests still pass.

**Results, 29 Dec 2026:** website scenarios 82 of 82 on small phone, phone, tablet and desktop sizes with stand-in answers; 4 of 4 against the test copy (contacts, a real password change, routes appearing and disappearing); 81 unit checks; Roam Plug's own journeys 49 of 49; Partners results 18 of 18; the database checks pass. Home on a phone slowed four times on 4G: heading at 0.7 s, 127 KB for the page, 457 KB with the whole drive. Not run: a real phone (smoothness, a shared link opening the installed app), 9 (live claims, on the day), 15 (a real WhatsApp message).

## 12. Out of scope
The app's own screens; the iPhone release; a blog; prices for partners; live taxi counts.

## 13. Round 2, after the drawings
All 7 phone and 6 desktop drawings are built. What differs from them, and why:

| Drawing | Built | Why |
|---|---|---|
| Menu: three links | Four, with Routes | The route pages had no way in from the menu |
| Shared link and New password pages | Built without a drawing | They reuse the drawn parts |
| Route page: map | The route's own shape on a plain grid | A made-up map would be fake |
| Email and WhatsApp on Help | Come from the country's settings | They aren't printed in the page |

## 14. Findings, one fix each
1. **Strangers see the app.** Fix: this website.
2. **Wrong addresses answer "found".** Fix: real 404s (slice 1).
3. **The manifest says "for Jamaican drivers" and has the old cream colours.** Fix: new words and Transit signs colours, same `id` (slice 1).
4. **The factory's design rules would fail any website** (no scrolling, bottom bar). Fix: done, factory 0.7, skill `website-builder`.
5. **The factory has no automatic checker for website pages.** Fix: built in slice 2, once there are pages to prove it on.
6. **The taxi story is thin on live.** Fix: buses lead; taxis share the section.

7. **Roam Plug alerts work only in the browser version** (`canPush` in `apps/plug/src/app/Me.tsx` is off in the phone app). Closing the browser version ends them. Fix: phone alerts in the app, as Partners has, in the same new Play version. Built 29 Dec 2026 (§17).
8. **iPhone users lose Roam Plug until the iPhone app is out**: the browser was their only way in. `/get` says "iPhone app coming soon".

## 15. Removed, merged and why
| What | Why |
|---|---|
| Roam Plug in the browser | Owner: only through the app stores |
| Catch-all host rule | Hid wrong addresses |
| Terms link (left out) | The live terms page is about freight and doesn't mention Roam Plug |

## 16. Factory scorecard
| Step | Helped | Got in the way or missing |
|---|---|---|
| Phase 0–2 | One copy per job, "look at live data first" caught the thin taxi routes | Nothing on websites: 0.7 adds it |
| Phase 3 | Theme colours came straight from the file | Prompt format assumed one screen = one page; long pages are now drawn in pieces |
| Showpiece rule "show a moving sample first" | Right call: the road, not a drawing, sold the idea. It also cut the owner's drawings from 19 to 13 | The prompts were written before the look was settled, so they were written twice. Settle the look first |
| Phase 4, drawing | Claude drew all 13 in one sitting through the Stitch tools; none skipped | 8 corrections over 6 screens. Pictures added by a correction came out broken; emoji characters worked. Listing screens returns nothing, so keep each id as it is made |
| Judging the look | The owner did it, not the factory | Speed and fit checks passed a scene of boxes. Factory 0.7.1 adds a bench page and a name test for every object |
| Scripted checks on the sample | Caught a sideways overflow, cut-off words on a sideways phone, and slow machines never stepping down | |
| Build and scripted checks | Caught bugs a look would miss: the drive could stop for good, the menu's Close button wasn't reachable by keyboard | Six windows drawing 3D at once tested the computer, not the page: block the 3D except in its own test |
| Looking at real sizes | Tablet pages had words over the signs and an uneven footer; every script had passed | Always look at the tablet too, not only phone and desktop |
| Code review | Found that the host would have refused the settings file, which the local preview accepted | A preview "like the host" isn't the host: test the settings file by the host's own rules |
| Outside sources | | None gave rules we lacked. Better Design keeps its rules behind its own service. The most useful were four real app websites |

## 17. Phone alerts in the Android app (built 29 Dec 2026, not live)
**What people get:** the same alerts as the list in the app (service due, papers ending, places and reports, news, a shop's answer about a part), on the phone. The switches in Alert settings decide which. A shop's answer always comes.

| Rule | How |
|---|---|
| Never asked cold | A card with "Turn on" where it helps: while a shop is being asked, in Alerts, in Alert settings. Android's question comes only after the tap |
| No is no | Someone who said no, or pressed X, sees the card only in Alert settings, with a button to the phone's settings |
| One phone, one person | `explorer.phone`: the phone's address, the person, the sign-in. Someone else signs in: it moves to them. The sign-in ends anywhere: nothing more is sent |
| Signing out | The phone is forgotten, and alerts already on it are cleared. With no signal it's told when there is one |
| Clean-up | Gone when Google says so, after 90 days without opening, with the account, and past ten phones |
| Tapping it | Opens its page, also when the app was closed. Only our own `/open/…` links are followed |
| Lock screen | Says what the alert is about, never a person's name, a plate or a phone number |
| Two kinds on Android | "Parts you asked for" wakes the phone, for an hour. "Vehicle, reports and news" waits until it's picked up, for a day |
| Never twice | The same alert sent again replaces the first |
| No Firebase file | That build never asks (asking would close the app) and can't be released |

**Where:** `supabase/functions/explorer/phones.ts`, `_shared/plugPush.ts`, `apps/plug/src/phoneAlerts.ts`, `src/app/PhoneAlerts.tsx`, `PhoneBarsPlugin.java`.

**Checks:** `e2e/plugapp-alerts.spec.ts` p1 to p12 (files first: `node scripts/plug-app-check-files.mjs --slot=b`), `supabase/tests/plug_phone_alerts_checks.sql`, `explorer/phones.test.ts`. On a real phone: the app opens, and the button opens the phone's alert settings. **Not run: an alert arriving on a real phone**, which needs the Firebase file.

**Found and fixed on the way:** pressing Sign out with no signal did nothing; the person stayed signed in. Now it signs them out on the phone.
