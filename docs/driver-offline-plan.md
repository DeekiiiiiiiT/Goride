# Roam Driver — offline plan

**Goal:** A driver with no usable signal can open Roam Driver, see the last saved copy of his information, log the work he actually did, and trust that each saved item reaches Fleet once and only once.

This is one plan: one shared offline base first, then each feature on that base. It covers the Roam Driver app only. Shared code changes are limited to what the Driver app uses. This document makes the choices; there are no open “decide” or “approve” items.

Read the plain-language paragraphs and tables first. Code names, file paths and table/column names are the technical notes for the builders under each section; they do not change the plain meaning.

**Plan date:** 17 December 2026

---

## 0. Progress — start here (updated 18 Dec 2026)

### Where we stopped (18 Dec) — read this first in a new chat

**In one line:** all of P0 and P1.1–P1.6 are built and checked on the test copy, the P1.7 week of journeys passes there (5 of 5), L1 (saved Home / Earnings / Fleet Settlement) is done there (11 of 11), L2 (saved Trip history / Expense list) is done there (10 of 10), L3 (saved Toll disputes / My Vehicle / Documents) is done there (9 of 9), L4 (saved car kit / My reports / service papers / work order) is done there (7 of 7), L5 (saved Profile / Fleet invites / announcement / active ride / Tax Center / Insurance) is done there (8 of 8), and L6 (storage limits) is done there (3 of 3, simulated full phone). Left: the real-phone checklist (P1.7, now 18 checks incl. a full phone), then the whole-branch code review. Nothing is pushed or live.

**Real-phone checklist (18 Dec, Redmi 23053RN02L, Roam Driver TEST over USB): 17 of 18 pass.** 1–14 (opening with no signal, fuel photo + app kill, cash toll, Start Trip trip + app kill, phone restart, everything sent once, hand-over + app kill, service papers 2 pages + app kill, papers sent once), 15 (Personal Information: Request Change greyed, bank line, no Save), 16 (sign-out warning; toll kept and sent once after signing back in — the "other driver sees nothing" half is covered by Playwright, not redone on the phone), 17 (Android backup answers "Backup is not allowed"). **18 (phone nearly full) not run on the real phone:** filling this phone's storage to under 25 MB over USB is impractical; the simulated full phone passes in Playwright (L6). Lesson: airplane mode does not cut the USB link — always cut the relay too ("signal off").

**Fixes after the phone checklist (owner, 18 Dec) — all 4 done 18 Dec, Playwright 98 of 98 (4 new checks), server tests 48/48, driver unit 228/228:**
- Toll: no amount box. The review shows the amount read from the photo, or "Read from the receipt photo after it sends". The server reads a toll sent without an amount (toll_receipt_reader.ts, OpenAI, 12 s); unread → held `AMOUNT_NOT_READ` in Fleet "Driver cash tolls needing review", where Fleet types the amount from the photo and taps Add (any Add of a toll without an amount needs Fleet's amount). The two unreleased migrations (driver_offline_receipts, driver_work_review) now allow `AMOUNT_NOT_READ`. Fuel already had no driver number box. Maintenance / Other (fleet drivers): no typed amount either (owner, 18 Dec) — read from the receipt photo on the phone; unread → Fleet types it in Drivers > "Driver work needing review" (Playwright 2 of 2). Independent drivers left as they are (owner: not in scope). Review of the 18 Dec fixes: one fix — the toll reader only fetches this company's own uploaded photo (evidence/<org>/…), not any web address.
- Icons: the icon font ships in the app (apps/driver/public/fonts, src/icons.css); Google icon links removed. Text fonts still come from Google (system font offline).
- The "N items still on this phone…" pop-up is gone.
- Try again (No connection / Open once with signal) trusts one good check at once; the sign-in screen re-checks every 4 s while it says "Needs signal".

**Original list:**
1. **No amount boxes for the driver** — cash toll amount and any fuel number box go; the photo is read later (server / Fleet). Trip fare stays typed (no receipt).
2. **Icons with no signal** — the icon font loads from Google; on an offline start icons show as words ("phonelink_ring", "cloud_off"). Ship the font inside the app.
3. **Remove the "1 item still on this phone. It sends by itself when you have signal." pop-up** — it keeps coming back; the owner doesn't want it at all (the Offline chip and the waiting cards already say it).
4. **"Try again" / "Needs signal to sign in" is too slow to clear** — after signal comes back, the No connection screen and the greyed Sign in button wait for 2 good checks 5 s apart, checked only every 15 s (up to ~35 s). Tapping Try again looked like it did nothing (owner had to close the app). Fix: Try again (and the sign-in screen) trust one good check at once and move on; show "Checking…" while it looks.

**Where the work is**
- Folder `C:/Roam/goride-driver-offline`, branch `driver-offline`. Work only here (never in `C:/Roam/Goride`).
- 9 local commits on top of main, newest first: `466be01f1` P1.6 · `8c03ffe94` P1.5 · `a2a23e92a` Playwright checks + trip car fix · `945e84fbb` P1.4 · `bb0565b94` P1.3 · `0304e30c2` P1.2 · `44214fbce` P1.1 · `9cf2da525` P0 · `705038d24` plan + designs. Not pushed, no PR.
- Only `deno.lock` is changed and not committed. Leave it out of commits.

**Done and checked**
| Step | What | Checks |
|---|---|---|
| P0.1–P0.5 | Phone store, sign-out sheet, real signal state, opening with no signal, one waiting list, fuel at the pump (all 3 ways to pay) | test copy, 21/21 (P0.6 first half) |
| P1.1 | Cash toll saved on the phone; car not his → held for Fleet | 13/13 |
| P1.2 | Hand-over + kit check saved on the phone; Fleet "Driver work needing review" | 15/15 |
| P1.3 | Start Trip trips saved on the phone, booked once | 14/14 |
| P1.4 | Reports (car problem, kit report, updates) saved on the phone | 7/7 |
| P1.5 | Service papers saved on the phone; pages back after an app kill; Fleet flag for a car he didn't have | 6/6 automatic |
| P1.6 | "Needs signal" for every online-only button; 8-second limit; delete account sends saved work first | 8/8 automatic |

- **Automatic checks (Playwright): 94 of 94 pass** (whole run with L6, 18 Dec, 11.8 min: 2 sign-ins + P0.2–P1.7 + L1–L6). One L1 check (hung read then offline) failed once because a read started before the test removed the copy saved a new one just after; the test now stops reads and reloads first, and passed 4 runs in a row. Driver unit tests: the driver app alone 224 of 224 (L6 added 8).
- How to run them: start the test copy from this folder (`pnpm testcopy --built --only=fleet,driver`, wait until it says ready), then `pnpm test:e2e:driver-offline`. Pictures of every step: `playwright-report-driver-offline/` (or `playwright-report/`).
- After changing Driver code, rebuild the test-copy app: in `apps/driver` run `pnpm exec vite build --mode testcopy --outDir build-testcopy --emptyOutDir`. Server code in `supabase/functions/_fleet-server`: rebuild with `node scripts/build-edge-bundle.mjs fleet-ops` (or `fleet-core`).

**P1.7 test-copy half done (17 Dec):** `e2e/driver-offline/p1-7-week.spec.ts` — a working week, 5 whole days, **5 of 5 pass**: Monday (opened with no signal; hand-over, Start Trip with the app closed mid-trip, toll, fuel; every first reply lost → each booked once, trip before its toll); Tuesday (weak signal all day: Slow label, saves don't wait on the signal, hung sends stay waiting, then each once); Wednesday (signal back at another place: fuel place and trip end stay where captured — done test 23); Thursday (shop day: car problem + 2-page paper with the app closed mid-scan, lost replies → one of each); Friday (5 items over 4 app closes, sent in one go, each sent once). No app bug found. `Net.clearTrouble()` added to the test helpers. Seen on the screenshots, left for L1: Home "Today's earnings $0.00" after a J$1,800 Start Trip trip was booked.

**L1 done on the test copy (18 Dec):** Home numbers, Earnings and Fleet Settlement keep their own saved copy (plan G2-01, G2-03, G2-04).
- One shared piece, `hooks/useSavedBlock.ts`:
  - the saved copy shows at once and the server read runs behind it, replacing the block whole;
  - a failed read keeps the copy;
  - with no signal nothing waits on the network, and a read that is still hanging is dropped;
  - it reads again when the signal comes back.
- Copies are keyed by owner + fleet + screen; "today" by the Jamaica day and "work week" by its Monday, so yesterday's copy is never shown as today's.
- How long a copy lasts: Home 48 h; Earnings, wallets and Settlement 7 days.
- `components/offline/SavedCopyNote.tsx` shows **Last updated …** (hidden when it repeats the top line), **Couldn't update. Showing the saved copy.**, **Updating…**, **No saved copy on this phone. Connect to see this.** + Try again, and **This saved copy is too old. Connect to see the latest.**
- A block with no figures shows "—", never 0.00. No raw server errors on Earnings any more.
- Online Time says **Offline** with no signal.
- Cash in hand offline is the server's own total; the trip-list top-up is added only to a fresh answer.
- Settlement saves both tabs exactly as built (cash week cards + earnings weeks), so nothing is added up again offline. A failed read is no longer shown as "No cash settlement weeks yet."
- The Offline pill is now warm amber (light #fff7ec / dark #2a1d0c), never red.
- Fixed from the P1.7 notes: the endless spinner when signal drops right after sign-in, and the reddish pill.
- Checks:
  - `e2e/driver-offline/l1-saved-copies.spec.ts`, **11 of 11**: Home with a copy / no copy / hung read then offline / too old / server fails / signal back; Earnings with a copy / no copy; Settlement with a copy (+ Details) / no copy; pill colour.
  - Unit tests `hooks/savedBlockKeys.test.ts`, 3 of 3.
- Not in L1:
  - the other Home cards (car banner, invites, tolls to dispute) point into lists saved in L3/L5;
  - "Refresh earnings" doesn't exist on the Earnings screen, so there is nothing to grey.
- Product note: "Today's Earnings" counts Roam ride-dispatch trips only, so a Start Trip trip doesn't move it. That's how the server counts it, not an offline fault.

**L2 done on the test copy (18 Dec):** Trip history and the Expense list keep their own saved copy (plan G2-05, G2-06), with the same `useSavedBlock` + `SavedCopyNote`.
- Trip history (`useSavedTrips` in `hooks/useIndependentTrips.ts`): one read of up to 100 trips (the server's own page limit, which is what "View all history" used to fetch), trimmed to the last 8 weeks, kept 7 days. The saved trip has no route line, no live driver position and never the ride PIN. Search and the date filter work on the phone. "View all history" is gone: the screen already holds everything the server would give it.
- Trip Details offline: everything comes from the saved trip; the map area says **Map needs signal**; **Enter cash received** is greyed with **Needs signal**, and tapping a trip waiting for cash opens it read-only instead of the cash screen.
- Expense list (`DriverExpenses.tsx`): this period's whole list (fuel + tolls, max 200 rows) is one block, kept 7 days, keyed by the period's Monday. If any of its server reads fails, the saved copy stays (a part-list would look whole). Tolls still on the phone are added on top at once. Empty words are now **No fuel logs this period.** / **No tolls this period.**, shown only for a real empty list; the old "Couldn't load this period's …" line is replaced by the shared note.
- Checks: `e2e/driver-offline/l2-saved-lists.spec.ts`, **10 of 10**: trips with a copy (+ what is kept, search, no-results) / Trip Details offline (map, cash trip) / no copy / too old / server fails then signal back; expenses with a copy (same totals + rows) / no copy / toll logged offline next to the saved rows.
- Not in L2: the list keeps only the current period (the screen has no older periods to show yet).

**L3 done on the test copy (18 Dec):** Toll disputes, My Vehicle and Profile documents keep their own saved copy (plan G2-07, G2-08, G2-09).
- Toll disputes (`components/tolls/driverTollDisputes.ts`): `useDriverTollDisputes` is now a saved block (7 days) shared by the menu entry, the Home card and the page; the three still share one server read through React Query. On a saved copy the phone counts the days left again from the saved deadline (`disputesAsOfNow`); a deadline that has passed by the phone's clock says **Window ended — connect to confirm** and is no longer counted "to send". **Time is up** only comes from the server. Copy text / Open Uber App / Mark as sent were already greyed with **Needs signal** (P1.6). With no copy at all the menu entry and Home card stay hidden, as before (the company switch isn't known).
- My Vehicle and Documents (`hooks/useDriverProfileExtras.ts`): the car + driver metrics are one saved block (30 days, no car photo) used by My Vehicle, Documents, Profile and Insurance. No signal no longer turns into **No vehicle on file** or **Missing**. Mileage has its own small saved copy per car.
- Documents: names, status and dates from the saved copies; car papers with no saved car say **Needs signal** (new grey "unknown" status, not counted as "needs attention"); **Background Check** says **Needs signal** offline instead of the hard-coded "Valid".
- Bug found by the checks and fixed: offline, Driver's License said **Missing** because the phone's saved driver record (P0.6) didn't keep the licence date. It now keeps `licenseExpiry` (the date only).
- Checks: `e2e/driver-offline/l3-saved-car-tolls.spec.ts`, **9 of 9**: disputes with a copy + one toll's actions / window ended / no copy; My Vehicle with a copy (same text, no photo saved) / no copy / too old / signal back; Documents with a copy / no saved car. Unit tests `components/tolls/disputesAsOfNow.test.ts`, 4 of 4.
- ~~Left for L5: the Profile screen's own documents summary still shows Background Check as Valid offline.~~ Done in L5.

**L4 done on the test copy (18 Dec):** My car kit, My reports, service papers and the work order keep their own saved copy, 14 days each (plan G2-10 to G2-13), plus the car's service card on My car kit.
- `useSavedBlock` got a `toSave` option: what goes on the phone can leave out photo links while the screen still shows the whole answer.
- Car kit (`useCarKitFlow.ts`): the kit list and My reports (last 8 weeks, max 50) are saved blocks. With no kit on the phone, the screen shows the shared **No saved copy …** words instead of the kit's "couldn't load" state. The P1.2 kit list for no-signal checks is still saved as before.
- My reports: opening the list with no signal never calls mark-seen; it runs as soon as the signal is back while the list is open (checked).
- Service card ("Service coming up"), work order and papers (`components/car-kit/service/savedServiceCopies.ts`): each a saved block. With no copy the service card says **No saved copy …**, never **Nothing due right now**. Saved papers have no page photo link; a saved work order keeps its quote pages as plain "Page N" tiles, no photos. A paper still on the phone still shows on top of the list. The 30-second work-order check skips while offline.
- Already greyed from P1.6, checked again offline: **Fix what I paid**, **Money received**, **It's not in my account yet**, **I'm at the shop**.
- Checks: `e2e/driver-offline/l4-saved-kit-service.spec.ts`, **7 of 7**: kit + service card same as last time / no copy / too old; My reports saved + no mark-seen offline, marked once signal is back; papers saved without photos + Fix what I paid / no copy; work order saved, money buttons need signal, no photos. Unit tests `savedServiceCopies.test.ts`, 3 of 3.
- Test lesson (also in L1): a check that deletes a saved copy must go offline and reload first, or a read still running saves it again.

**L5 done on the test copy (18 Dec):** Profile, Fleet invites, the announcement banner, the active ride, Tax Center and Insurance (plan G2-14 to G2-19).
- Profile (`IndependentProfilePage.tsx`): Roam Tag is a saved block (30 days). No saved tag and no signal → **Connect to see your Roam Tag.** and the box is read-only. The saved driver record now also keeps status, email, phone, rating and the insurance name + date (never bank, birth date or licence number; unit-tested). Personal Information offline says **Bank details are not saved on this phone. Connect to see or change them.**, **Request Change** needs signal. The documents line says **Needs signal to check every document** instead of "All documents up to date" when a document can't be checked.
- Fleet invites (`useSavedProfileBits.ts`): one saved list (14 days, max 20) shared by Fleet invites, Profile's count and Home's banner. No copy → the shared **No saved copy …** words, never **No pending invites**. Accept / Decline / Leave stay greyed (P1.6).
- Announcement (`AnnouncementBanner.tsx`): the last message is kept 2 days; offline its label starts **Offline —**; dismiss still works on the phone.
- Active ride (`services/offline/rideSavedCopy.ts`): every ride the app learns with signal is also saved on the phone for 12 hours (no PIN, route line, live position or chat). After the app is closed, with no server answer, that ride shows again, read-only. Every ride screen shows **Offline — this ride is the saved copy.**, **Last updated …**, **Needs signal to change or settle this ride.** and all its buttons are greyed (`RideOfflineNote.tsx`). The dispatch hook also refuses any move, cancel or cash settlement with no signal, and the waiting cash-settlement retry waits for signal. A copy older than 12 hours is not shown.
- Tax Center: one saved year summary (30 days), never the transaction list. Amounts in the server's currency; JMD shows as **J$** (was printed as US$ before). No copy → a dash, never J$0.00.
- Insurance: from the saved car copy + saved driver record; no answer and no copy → a dash, never **No policy on file**.
- Fixed on the way: for an independent driver the fleet server refuses the car, metrics and transaction reads (403). That refusal now counts as "nothing on file" again (as before L3); only a lost connection keeps the saved copy (`isServerRefusal` in `signalState.ts`). Without this, independents saw "No saved copy" on Insurance and My Vehicle even with signal.
- Checks: `e2e/driver-offline/l5-saved-profile-ride.spec.ts`, **8 of 8** (the independent driver signs in inside the check). Unit tests: `rideSavedCopy.test.ts`, `useSavedProfileBits.test.ts`, `isServerRefusal`.
- Two older P1.6 checks changed with it: Fleet invites with no saved list now expects **No saved copy …** (was "Needs signal to load your invites"), and bank details offline expect the "not saved on this phone" sentence (was a greyed Save).
- Not changed, worth knowing: offline, the ride screen also shows the old "Could not register your location. Retrying…" pop-up; the ride screen's **Safety** button is greyed offline too (today it only says "coming soon" — when it becomes real, keep it working with no signal).

**L6 — storage limits (done on the test copy, 18 Dec)** — plan 4.6, 4.7, test 27.
- Saved copies (8 MB per driver): when full, copies already past their age go first, then the oldest; always whole blocks. Copies more than 30 days past their age are deleted when the items list is read (until then they still say "too old"). If the phone itself runs out of room while saving a copy, the app keeps at most 4 MB of copies and tries once more.
- Photos: before keeping a photo the app asks the phone how much room is left; under 25 MB free it refuses with **Phone storage for waiting photos is full. Connect to send, or free space in the phone settings.** (`checkPhoneSpace`). A new whole-phone cap keeps every driver's photos + 8 MB copies + 8 MB for items under 40 MB. A "storage full" error in the middle of a photo save also shows those words; nothing is half saved. Items with no photo still save on a full phone. Never: a waiting item, its photo or a draft dropped to make room.
- The words now show in every photo flow: fuel and toll had them; service-paper pages and the hand-over photo were silent before (the hand-over now stays on the photo step).
- Checks: `e2e/driver-offline/l6-storage-limits.spec.ts`, **3 of 3** (toll refused + first toll kept + saves with room again; hand-over refused; 8.25 MB of old copies → oldest dropped whole, newest kept, toll kept). Unit: `storageLimits.test.ts` (8).
- The real low-storage phone run is check 18 in `docs/driver-offline-phone-checklist.md`. Check 15 there was updated for L5 (bank details are not saved offline).

**Whole-branch code review (18 Dec)** — 6 findings, all fixed on the test copy:
1. A server outage or an expired sign-in (401/5xx) counted as "nothing on file" for Tax / My Vehicle / Insurance and replaced the good saved copy with zeros. Now only 403/404 means "nothing on file" (`httpError` in `api.ts`, `isServerRefusal`); Tax also never does this for a fleet driver.
2. A read still running at Sign Out could put that driver's saved copy back after the wipe. `useSavedBlock` now saves only if the same driver is still signed in.
3. Every saved-copy save read all saved copies (up to 8 MB) to add up sizes, and the active ride was saved on every ride update. Sizes are now kept in memory (`snapSizes`), and an unchanged ride is written at most once a minute.
4. A phone trip's car check did not check the company (tolls did). Another company's car is now held for Fleet.
5. The "photo storage is full" words could show on non-photo writes (e.g. marking an item sent). Now only photo saves use them.
6. Sign Out now also clears the "car kit is on" flag.

**What's next, in order**
1. **P1.7 phone half** — `docs/driver-offline-phone-checklist.md` (17 checks, also covers the open P0.6 phone half). Needs the owner's phone by USB. **Phone build ready (17 Dec):** `node scripts/driver-phone-build.mjs` makes **Roam Driver TEST** (`co.roamenterprise.driver.testcopy`, debug, own sign-in link `co.roamenterprise.driver.testcopy://login`) at `%USERPROFILE%\.roam-testcopy\roam-driver-test.apk` and installs it + `adb reverse tcp:54398` when one phone is plugged in (`--install` = install only). It talks only to `scripts/driver-phone-relay.mjs` (port 54398 → test copy 54321): answers photo uploads, `/__ctl?signal=off|on` is "no signal" (airplane mode doesn't cut USB), `/__ctl?loseReplies=N`. The switch is `-ProamTestcopy` in `app/build.gradle` + `CAP_TESTCOPY=1` in `capacitor.config.ts` (http scheme, cleartext on); a normal release manifest was checked unchanged. `build-android-aab.mjs` refuses to bundle while the test-copy web files are in the Android project. Checked: APK name/id/link/cleartext; its web files point only at the relay; the same web build in a phone-size browser signed in through the relay, signal off → Offline, on → back. **Not checked:** on a real phone (none plugged in). Seen, left for L1: Home earnings tiles keep spinning when signal drops right after sign-in; the Offline pill looks reddish (build note 1 says amber). Outside this work: `cap sync` adds the apple-sign-in plugin to `capacitor.build.gradle` / `capacitor.settings.gradle` (main is missing it; left uncommitted here).
2. **Before anything goes live:** the owner's go-ahead (code review done 18 Dec, see above). The 6 database files below go on live first.

**Database changes still to paste on live (test copy only so far)** — 6 files, in this order. The SQL pasted on live gets the logbook line at the end; the files in the repo never do.
1. `20261217210421_driver_offline_receipts.sql`
2. `20261217212326_fuel_split_intakes.sql`
3. `20261217230859_driver_work_review.sql`
4. `20261217233242_driver_kit_checks.sql`
5. `20261218002505_driver_report_update_keys.sql`
6. `20261218022022_service_paper_offline.sql`
Server code (fleet-core, fleet-ops) also changed and goes live with them, after the review.

**Not checked yet (needs something the test copy doesn't have)**
- Ride screens (test driver isn't on the rides pilot); toll dispute buttons and work-order money buttons (no such rows in the test data); Fleet "Open" → car picker tap for papers; real phone for everything (camera, GPS, Android killing the app).

**Open notes to deal with later**
- Only one test copy for all sessions — written up with 3 fixes in `CLAUDE.md` (this folder), "Known gap, to fix later (18 Dec)".
- The test copy was started from this folder in the last chat; it may still be running or may need starting again. Don't restart it if another session is using it.

---


**Where we are:** planning and screen designs are finished. **P0.1 to P0.5 are built and committed locally (17 Dec)**; **P1.1 cash toll built + 13/13 on the test copy**; **P1.2 hand-over + kit check built + 15/15 on the test copy**; **P1.3 Start Trip trip built + 14/14 on the test copy**; **P1.4 reports built + 7/7 on the test copy**; **P1.5 service papers built + 6/6 automatic checks (18 Dec)**; **P1.6 Needs-signal gate built + 8/8 automatic checks (18 Dec)**; **P0.6 test-copy half done (17 Dec): 21 of 21 scenarios pass**; the cheap Android phone half is still to do.

**P0.1 built (17 Dec) — in the worktree, NOT committed, nothing pushed**
- New phone store `apps/driver/src/services/offline/driverOfflineDb.ts` (`roam_driver_offline_v1`: outbox, blobs, snapshots, drafts, meta), owner-locked; atomic `saveOutboxItem` (item + photos in one transaction); 60 photo / 24 MB per driver (`PhotoStorageFullError`), 8 MB copies (oldest whole block dropped), 7-day drafts. L6 added the whole-phone 40 MB check (all drivers' photos + 8 MB copies + 8 MB for items) and the phone free-space check.
- `offlineOwner.ts` (owner key + tiny hint), `legacyMigration.ts` (old `roam_offline_queue` + `roam_offline_blobs` copied once on first sign-in; "done" mark in the same transaction; old copies removed after a check), `signOutWipe.ts` (wipes copies, drafts, draft photos, Sent receipts, trip/fare, theme/navigation/disclosure keys, sessionStorage, React Query; keeps waiting + Needs-a-look items and photos, records `lockedOwners`).
- `offlineStorage` / `offlineBlobStore` now sit on the new store; `addToQueue`/`getQueue`/`updateAction`/`removeFromQueue` are async and every caller awaits them (fuel, toll, split, gas card, trip form, report update, service papers). A photo of a waiting item can no longer be removed as a draft; it goes only with server confirmation.
- `AuthContext.signOut` runs the wipe first. Android: `allowBackup="false"`, `fullBackupContent="false"`, new `res/xml/data_extraction_rules.xml` excludes everything.
- Checks: 14 new store tests + all 124 Driver tests pass; `vite build` passes; `tsc` shows only old errors in lines not touched. On the test copy (my build on 5182, test DB only, edge functions were not running): an old-style waiting toll + photo moved into the new store on sign-in (header showed 1); Sign Out kept item + photo locked, wiped theme and owner hint, kept device id; the independent test driver then signed in and saw none of it.
- **Sign-out sheet built (17 Dec, uncommitted):** `components/offline/SignOutSavedWorkSheet.tsx` (+ `signOutSavedWorkText.ts`, `signOutSavedWork.css`, on the `.ro` emerald kit `Sheet`, light + dark). `useSignOutWithSavedWork()` is the one sign-out path for the side-menu Sign Out (`DriverShell`, which now closes the menu first) and the setup screens' Sign out (`DriverSetupFlow`). Nothing saved → signs out at once as before. Saved work → "Sign out?" sheet with Waiting / Needs a look / signal chips; "Send them first" only with signal (sends, then signs out by itself if everything went, else the sheet updates); "Sign out" sends the Fleet phone report first (max 3 s wait) and keeps the work; X / Escape / "Stay signed in" close it. No signal → no send button, warm amber "No signal" chip. Never a remove choice. `offlineStorage.counts()` and `reportOutboxNow` on the offline context are new.
- Scenarios on the test copy (393 × 852): **14 of 17 pass** — nothing saved signs out at once; 1 item singular words; 3 items (2 waiting + 1 Needs a look) match Stitch; Stay signed in; X; Escape; light; dark; Send them first failing keeps all 3 and updates the sheet; no signal; Sign out keeps 3 items + photo; same driver back sees 3; other driver sees none; menu closes behind the sheet. **Not run:** Send them first succeeding → auto sign-out, and the Fleet report on sign-out (test edge functions were not running); setup-screen Sign out with saved work (no test account in setup state).
- **Left for P0.1:** the theme stays in memory until the next app open (fuel draft moved to `drafts` in P0.5). Forced local sign-outs in `AuthContext` init are untouched (P0.3 replaces them).
- Worktree needs `apps/*/.env.local` and `.env.testcopy` copied from the main folder (done here; git-ignored).

**Done**
- Sentry checked 17 Dec: 14 open issues, all already fixed or from local testing; all resolved. Driver crash ROAM-DRIVER-8 was build 1.0.32 (R8), fixed in 1.0.33+.
- Root cause of "app loads forever at the pump" found: the opening waits on the server (profile, company, active ride, 2 s splash) before any screen shows; a failed sign-in check signs the driver out; a failed profile shows new-driver setup; weak signal counts as "online". Details in section 2.
- This plan written by DSH (product-manager + pm/arch/ux/qa/sec experts), checked against the code by Claude, then revised three times:
  1. Sign-out never deletes saved work; unsent items stay hidden and locked to that driver (4.10). Delete account refused until everything is sent.
  2. Business refusals (closed week, wrong car, feature off, report closed) go to Fleet review; the phone shows "Sent — your fleet will check it" (4.4). "Needs a look" only for lost photos / key reused.
  3. An expired sign-in still lets the driver save; only sending waits (4.2).
  4. Fleet actions on held work added (4.11): Add to the open week / Add to the car he used / Add anyway / Reopen the report, or Don't add with a reason. Nothing deleted.
- Stitch prompts written and fixed: `docs/stitch/driver-offline-driver-phone-prompt.txt` (34), `driver-offline-fleet-web-prompt.txt` (9), `driver-offline-fleet-phone-prompt.txt` (9).
- Owner made all 52 Stitch screens; checked: every screen present, no Delete/Remove buttons, no people. Exports saved in `docs/stitch/driver-offline-driver-phone/`, `driver-offline-fleet-web/`, `driver-offline-fleet-phone/` (the `roam_driver` / `roam_fleet` folders hold the Stitch DESIGN.md).

**P0.2 built (17 Dec, uncommitted):**
- `services/offline/signalState.ts`: the 4.3 rules as pure code (`online`/`slow`/`offline`, limits, two-probe recovery ≥5 s apart, one shared label text, `withSignalBudget` = 8 s limit → "Needs signal — nothing was changed…"). `signalMonitor.ts` runs them: one `window.fetch` wrapper watches the app's own GET reads (database, sign-in and server functions; never photo storage), a read past 4 s → Offline, 2.5–4 s → Slow; probe `GET /fleet-core/ping` 2 s limit, every 15 s offline / 30 s online in front; phone `online` only starts a probe. Reads that span the app being in the background are not timed (they said nothing about signal and caused false Offline). From Slow, a quick ping does not end Slow (it reads no database); a quick real read does. `signal.ts` = the one monitor + `useSignalStatus()`; `startSignal.ts` is imported first in `main.tsx` so supabase-js reads are watched.
- `useNetworkStatus()` (so `OfflineProvider.isOnline`, the header icon, car kit) now means "server answers in time"; Slow counts as not online. Opening screens use the same state (No connection screen; Try again probes). New `components/offline/SignalChip.tsx` (Stitch home_opened_with_no_signal / shared_state_slow_signal) shows **Offline** or **Slow signal — showing the saved copy** at the top of every signed-in page; the trip banner says Slow vs Offline.
- **SERVER CHANGE (not live):** `_shared/edgeKernel.ts` adds `GET /fleet-core/ping` → 204, no database, no body, `no-store`, outside the maintenance gate; only on fleet-core. Until it is deployed the old server answers 404, which the app counts as "reachable", so the app works either way.
- Checks: 31 new signal tests + all 144 Driver tests pass; 7/7 edge kernel Deno tests (`--node-modules-dir=none`). Browser at 393 × 852 on my build through a local relay in front of the test copy (relay made pings/reads slow or fail; the shared test copy was not restarted): **13 of 17 pass** — good signal stays clear 30 s; 3 s read → Slow; quick ping keeps Slow; quick read ends it; failed pings → Offline; two pings 5 s apart → back online; hanging read → Offline at 4.0 s; phone offline → Offline at once; phone online alone stays Offline until 2 pings; light; dark; sign out while offline → No connection; signal back → sign-in screen by itself. **Not run in the browser:** background pause (unit test only), the 8 s action limit (unit test only — no screen uses `withSignalBudget` yet; each Group-3 button adopts it with its feature), trip banner Slow text (test driver has no car/trip), and the real ping on the test copy (its server functions are down). Not tried on a real phone.

**P0.3 built (17 Dec, uncommitted):**
- Opening reads the phone first, no server waits: `services/offline/savedIdentity.ts` keeps an owner-locked copy of who the driver is (user basics, profile, fleet; **no tokens**) in `snapshots`, 30 days. `AuthContext` shows the kept sign-in (or, after a refused sign-in, the saved copy) at once, then checks with the server in the background. The 2 s splash is gone. `DriverContext` shows the saved profile/fleet first and refreshes in the background; a failed refresh keeps the copy; setup shows only when the server really says "no profile". `ActiveRideRecoveryContext` shows the saved trip at once.
- No saved profile + no signal → new "Open once with signal" screen (Stitch); signal back opens the app by itself.
- Sending lock: only a real refusal (4xx / "refresh token not found") locks; no signal or 5xx never does. Locked = everything still saves, nothing sends; amber card "Sign in again to send…" with "N items are saved on this phone." + Sign in again / Not now. Sign in again opens the sign-in form with the email filled in and a Back to the app. A 401 while sending stops the round without counting a try. "Use another account" locks the first driver's waiting items to him (kept, hidden); he gets them back when he signs in.
- "Last updated Today, 2:05 PM" (Jamaica time, last good server read) under the Offline chip.
- **Fix found in testing:** Sign Out with no signal left the sign-in on the phone (the database client waits on its lock, which a stuck offline refresh holds), so the next open signed the driver back in. Sign Out now removes the kept sign-in at once, then tells the server in the background; a late refresh can't sign him back in.
- Checks: 8 new tests, all 152 Driver tests pass; build passes. Browser at 393 × 852 on my build through the local relay (test copy not restarted): **15 of 20 scenarios pass** — sign-in saves the copy (no token); airplane reopen → Home in ~0.4 s with Offline + Last updated; no copy + offline → Open once with signal; signal back → opens by itself; refused sign-in → app stays, card shows, nothing sent; reopen while locked → card + "1 item is saved", no sends; Not now; Sign in again form + Back; other driver signs in → first driver's item kept + locked + hidden; first driver back → item his again and sent; same driver via the card → unlocked; Sign Out offline → signed out at once and stays out on reopen (failed first, fixed); Sign Out with signal; back online → Offline clears, copy re-saved. **Not run:** card in light theme; saved active trip (test driver has no trip); real new driver → setup (needs a new account); 401 in the middle of sending (no working server functions on the test copy); real phone. The relay doesn't log sign-in traffic, so the server-side sign-out call isn't confirmed there.
- Home figures still show $0.00 offline — saved copies for Group-2 screens come later.

**P0.4 built (17 Dec, uncommitted):**
- Server receipts: new migration `supabase/migrations/20261217210421_driver_offline_receipts.sql` — `fleet.driver_offline_receipts` (UNIQUE user + item key, server-only, 90-day clean-up at 03:17 daily) + `public.fleet_driver_offline_receipts` view + `driver_offline_receipt_put`. **Not applied anywhere yet.** `_fleet-server/driver_offline_receipts.ts` is the shared receipt check (`Idempotency-Key` header): same key + same content → the first answer again, nothing booked twice; same key + changed content → 409 KEY_REUSED; receipt can't be read or stored → 503 (the phone tries again; the fill id + capture id still stop a double). Fleet-review answers (`acceptedForReview` + reason) are stored too. Cash fuel (`POST /transactions`, Fuel categories) uses it. 9 Deno tests pass. Cash fuel has no refusal path today, so "Sent — your fleet will check it" only shows if the server ever answers that way.
- Phone: one list of items (waiting / needs_look / sent / review); one key per item, made before the first try and kept; tries at 1 / 5 / 15 / 60 min then hourly, plus up to 30 s spread (every try counts, a Send now tap too); a trip child waits for its parent; old item types kept with all fields. Sent rows stay 24 h read-only, then go; photos leave the phone once sent. Two phone-fix cases only: photo missing (take it again → back to waiting) and changed after first send (save as a new item; the old row says "Saved again as a new item").
- Screen: "Items on this phone" (Stitch) replaces the old pop-over list (`OfflineSyncManager` deleted). Send now is the only action on waiting rows (no Delete / Clear all); "Sending…"; "Safe to close the app"; never says "failed" for no signal; screen-reader announcements; Escape/back closes. **Fix found in testing:** the list opened as a strip under the header (the header's blur trapped it); it is now shown at page level.
- Checks: all 161 Driver tests pass, build passes. Browser at 393 × 852 on my build through the local relay with a fake server answer (test copy not restarted): **17 of 17 scenarios pass** — list opens full screen; waiting rows + words; Send now → Sent + toast, key header sent; reply lost → resent with the same key, booked once; photos gone after sent; server error → stays waiting "will try again", next try ~75 s; Fleet review → chip + toast; missing photo → Needs a look screen; retake → sends both photos, photos cleaned; changed after send → 409 → Needs a look screen; Save as a new item → new key + new fill id, old row "Saved again as a new item"; offline Send now → "Sending…" then "No signal — will try again", no "failed"; signal back → sends; sent row older than 24 h gone; only Needs a look items → no Send now; Escape closes + badge clears; empty state in light theme. **Not run:** the real server receipt path (test copy server functions down; migration not applied); real phone camera (a file stood in); spoken screen-reader output; trip child after parent and sign-out with a Needs a look item (unit tests only).

**P0.5 built (17 Dec, uncommitted):**
- Server: new migration `supabase/migrations/20261217212326_fuel_split_intakes.sql` — `fleet.fuel_split_intakes` (id = the fill's capture id, UNIQUE user + id, server-only) + explicit-column view + `fuel_split_intake_put` / `fuel_split_intake_finish` (service_role only). **Not applied anywhere yet.** A Gas Card + Cash fill sent with no pump numbers is stored as a waiting split; the existing photo reader (`split:<id>` jobs, every 10 min) reads total + litres, then makes both halves with `persistSplitFill` as the driver who sent it. The waiting split shows at once as one J$0 cash-part row under the cash part's own id (`splitWaitingForRead`, `photoReadStatus: waiting`, waits for the card statement so approve refuses it): driver's fuel list "Gas Card + Cash · reading photo", Fleet "1 fill is being read". The split save later writes the real cash part over it; a failed save puts it back. Unreadable after 3 tries (10 / 30 / 120 min), no pump photo, or a refused save → the same row turns Needs a look (driver sees "Gas Card + Cash · fleet will check", never red). Fleet's card says Gas Card + Cash, has no Approve, and "Save numbers and make the fill" makes both halves through the same split save as the driver who sent it (`finishSplitWithNumbers`); a refusal keeps the card with the reason. Fleet rejecting a waiting row stops the reader. The driver's "new pump photo" route refuses split rows (409). `fuel_split_intake.ts` + 10 Deno tests. Gas Card (`POST /fuel-entries`) and split (`POST /fuel/split-fill`) now use the P0.4 receipt check (operations `fuel_gas_card`, `fuel_split`). 19 + 41 existing fuel Deno tests pass.
- Deviation from 8.2: the intake keeps the split body (`split_body`, ≤ 32 KB) so the halves can be made later. Gap: the two halves are written through the KV `persistSplitFill`, not one SQL transaction (a crash midway is repaired by the next try — same ids, idempotent marker).
- Phone: the fuel draft moved to the phone store (`drafts`, 7 days, this driver only; the old localStorage draft moves in once). Save makes the item with id = capture id and drops the draft in the same step (app kill = item or draft, never neither); two quick taps make one item. Gas Card + Cash saves with only the pump photo ("We'll read the total and litres when you have signal."). New `services/offline/fuelSavedCopies.ts`: split answer, verified stations, last odometer per car, Gas Card id — saved per driver, 30 days, used when the server can't answer. Never-answered split → shown greyed "Needs signal to check split payment". Gas Card and split now send with the item key; "Sent — your fleet will check it" for acceptedForReview / needsLook / gateHeld / held. Save as a new item gives Gas Card and split fills new ids too.
- Checks: 172 Driver tests pass (11 new), build passes, `tsc` only old errors. Browser at 393 × 852 on my build through the local relay faking the fuel server (test copy not restarted): **17 of 17 scenarios pass** — fill comes back after the page closes, with its photo; saved split answer used offline after reopening; split offline saves with the pump photo only + right words; double-tap Save = one item, id = capture id, draft gone; reply lost → resent with the same key, booked once, split sent as "read it from the photo"; photos gone after Sent; Gas Card offline; Cash offline; Fleet review → "Sent — your fleet will check it" on Cash + Gas Card; never-answered split → "Needs signal…"; Cancel this fill removes draft + photos; inside a saved station offline → matched from the captured location; near two saved stations → "Where did you fuel?" lists them; picked station kept and sent; split turned off → hidden and remembered; dark; light. **Not run:** the real server path (both migrations unapplied, test-copy functions down — the split photo read and Review Queue rows are Deno tests only); Save as a new item for Gas Card / split (code only); last odometer from the saved copy (test driver has no car); real phone (camera kill, real GPS).

- Gap fix checks (17 Dec): 68 + 27 Deno tests pass (7 new), 172 Driver + 139 Fleet fuel tests pass (5 new, incl. a render test of the Fleet card). Driver list checked on screen at 393 × 852, light + dark, with the relay serving a waiting and a needs-a-look split. **Not run:** the Fleet Review Queue screen itself (Fleet sign-in needs the test copy's server functions, which are down) — covered by the render test only. **Found, not fixed:** (1) the driver's expense list reads date-only fills as UTC midnight, so every such fill shows a day early in Jamaica (older code, `DriverExpenses` `new Date(t.date)`);
- Older S9 refused-split rows fixed too (17 Dec): a `refused-fill-<id>` row with `refusedKind: split` gets the same Fleet card (no Approve; approve refuses it with SPLIT_WAITING). "Save numbers and make the fill" makes both halves from the split it was kept with (`finishRefusedSplitWithNumbers`, saved as the fill's own company and driver); the kept row then goes Void, linked to the made fill (`madeAsSplit`), and leaves the driver's list. A refusal keeps the card with the reason. Tests: 69 Deno, 143 Fleet fuel, 172 Driver pass.

**P0.6 on the test copy (17 Dec) — 21 of 21 pass.** Real local server through a signal relay (scratchpad `signal-relay.mjs`, port 54398: no signal / slow / lost reply / fake photo upload).
- Pass: open with no signal (Home clean, items kept); all 3 payment choices offline; Cash, Gas Card, Gas Card + Cash saved offline; Send now; auto-send 11–17 s after signal returns with no tries counted; lost reply → re-sent, server kept one; offline list ("—" totals, "Couldn't load…", fill "On this phone"); reader 3 fails → Needs a look; Fleet split card (Gas Card + Cash, car, odometer box, no Approve); Fleet "Save numbers and make the fill" made both parts with the typed odometer (cash J$0 waits for the statement, card part linked); 401 while sending (lock, "Sign in again to send", item kept, sent after sign-in); sign out with a waiting fill (dialog, item + photo kept, signed-out screen shows nothing, saved copies cleared); same driver back → sent; Slow signal label; phone + desktop sizes; light + dark.
- Fixed during P0.6: no-signal sends no longer count as tries; Log expenses reopens after a save; Home no "Waiting for a vehicle" / raw "Failed to fetch" offline; list reloads when the outbox empties or signal returns; Gas Card shows "amount from statement"; **the driver's car + name are saved on the phone**, so a fill logged after opening with no signal carries them (it had the email and no car); Fleet split card: "Gas Card + Cash" top line, no "approve or reject" line, Fleet can type the odometer (sent with Save numbers, put on both parts only when the photo gave none); waiting card says "Sign in again to send it" while locked.
- Test-copy gaps (not app bugs): no R2, so uploads are faked by the relay and photos show broken; `pnpm testcopy` now writes a local cron secret so the reader route runs. Old test fills from before the car fix (d7cea82d) still have no car.
- **Still to do:** the cheap Android phone (airplane mode at a pump, app killed, phone restarted) — now in docs/driver-offline-phone-checklist.md; then commit + review before anything goes live. Both migrations are on the test copy only.

**P1.1 Cash toll built + checked on the test copy (17 Dec) — 13 of 13 pass. Committed locally, nothing pushed.**
- Server: new migration `20261217230859_driver_work_review.sql` (**test copy only**): `fleet.driver_work_review` + actions table (plan 8.4), views, `driver_work_review_hold` / `driver_work_review_resolve`, and `toll_sys_driver_cash_tolls` (driver's own cash tolls, company + driver + Jamaica dates, 200 max). `POST /toll/v2/driver-cash` takes the item key (operation `cash_toll`) plus the captured car and time. Tolls off / car not his at that time / closed week → held for Fleet (`MODULE_DISABLED`, `VEHICLE_NOT_YOURS_AT_CAPTURE`, `CLOSED_WEEK`), never refused; an old app with no car still gets the old answers. New `GET /toll/v2/driver-cash-review` + `POST …/:id/actions` (toll.manage, needs a key) and `GET /toll/v2/driver-cash/mine`.
- Phone: the toll review opens at once (photo, date, time, amount, plaza), works with no signal; the reader only fills empty boxes; honest words when it can't read ("No signal…" / "We couldn't read this receipt…"). Save = one outbox item with the captured car + time. Tolls list now shows the driver's cash tolls: On this phone / Logged / Added / Fleet will check / Not added + reason; Not added is left out of the total.
- Fleet: "Driver cash tolls needing review" card on Week Reconciliation (hidden when empty): Add to the car he used / Add to the open week (booked this week, the old date kept in the record) / Add anyway / Don't add (reason required). Nothing deleted.
- Pass: offline review opens at once; offline words; saved offline with car + time + "On this phone" row; sent when signal came back, booked once on the captured car; lost reply → sent twice, booked once; car not his → held; tolls off → held; Fleet card desktop + phone; Add to the car he used; Add to the open week; Don't add needs a reason, nothing posted; driver list states + total; online unreadable receipt words.
- Test-copy gap fixed: the rebuilt Week Reconciliation switch (`feature_flag:recon_v2`) is on for everyone on live, was missing on the test copy → added to `supabase/seeds/testcopy_fleet_company.sql`.
- Not run: a real closed week (held row made directly in the DB; the closed-week path is a Deno test); real phone. Tests: 26 toll Deno, 173 Driver, 245 Fleet recon pass.

**P1.2 Vehicle hand-over + kit check built + checked on the test copy (17 Dec) — 15 of 15 pass. Committed locally, nothing pushed.**
- Server: new migration `20261217233242_driver_kit_checks.sql` (**test copy only**): `fleet.driver_kit_checks` (plan 8.3) + `driver_kit_check_put` (one row per key; a missing item makes one "missing" report). `POST /check-ins` takes a phone hand-over (item key = check-in id, captured car + time, kit inside, odometer "to follow"); car not his at that time → held (`VEHICLE_NOT_YOURS_AT_CAPTURE`). `POST /inventory/driver/kit-check` takes a phone kit check the same way. `POST /check-ins/review` needs the typed km when the number is to follow. New `GET/POST /driver-work-review` (drivers.view / drivers.edit). `GET /check-ins?odometerPending=1`.
- Phone: hand-over saves on the phone (photo, no typing, kit step from the saved kit list, draft survives an app kill, "Saved on this phone"); the number is read when it is sent, else Fleet types it. My Vehicle "Vehicle hand-over" row (Due now / Saved on this phone / Waiting to send / Sent — your fleet will check it). My car kit "Check my kit" (question, tick items + note, saved, "Needs signal to load your kit"). The last hand-over answer, kit list and car-kit switch are kept on the phone.
- Fleet: "Driver work needing review" card on Drivers (hidden when empty): type the km from the photo; Add to the car he used / Add anyway / Don't add (reason required). Adding to a car no longer his keeps a record only; custody moves only if Fleet handed that car to him.
- Pass: hand-over asked; offline photo saved with no typing; kit list offline; app killed → back at the kit step with ticks; saved screen; My Vehicle row; sent when signal came back, lost reply → once, photo time kept, kit check + "missing" report, custody done; Fleet typed km → odometer log at the photo time; car not his → held; Check my kit offline; kit check lost reply → held once; Fleet card phone + desktop, details, Add to the car he used; Don't add needs a reason, nothing posted; "Needs signal to load your kit".
- Fixed during the run: offline words said "couldn't read" (now "we'll read it when you have signal"); My car kit button vanished offline (switch now kept); Save kit check button was under the bottom bar; row said "Waiting to send" after it was sent for review; the old Fleet hand-over log/review screens are not linked anywhere, so typing the km lives on the new Drivers card.
- Not run: real phone; a photo the reader can read at send time (the test copy has no reader, so every send was "number to follow"). Known gap for L-steps: My Vehicle shows "No vehicle on file" offline (no saved car copy yet). Tests: 181 Driver, 16 Deno, 75 Fleet (drivers/hooks).

**P1.3 Start Trip trip + fare built + checked on the test copy (17 Dec) — 14 of 14 pass. Committed locally, nothing pushed.**
- Server (no new migration): POST /trips knows a phone trip (one trip, id = the item key, start time sent). Sent again → the same trip, booked once (a closed week since then keeps the first booking). Car not his at the start time → held for Fleet (`manual_trip`, VEHICLE_NOT_YOURS_AT_CAPTURE); new trip in a closed pay week → held (CLOSED_WEEK); nothing booked. Fleet "Add to the car he used" / "Add to the open week" books the trip, its fare entry and the pay week once ("open week" = booked today, real start kept as `capturedDate`). New `driver_manual_trip.ts` + 3 Deno tests; trip summary on the review row.
- Phone: trip id (UUID) and car fixed at Start and kept in the running-trip save, so an app kill comes back to the same trip; an old trip (24 h+) is never thrown away — "This trip is old. Finish or cancel it before starting another."; route save still capped at 300 points; no-signal start point shows "Start point (GPS)". Save trip puts one item on the phone ("Saved on this phone") and the outbox sends it with that id; Items on this phone shows Trip + fare. The fare form's car never replaces the car the trip started with. Browser pop-up "Discard this trip?" replaced by an in-app sheet (Keep the trip / Discard trip).
- Trip before toll: a cash toll saved during a running trip, or while its fare isn't saved, or within 3 h of an unsent trip names that trip; it waits until the trip has gone, then goes in the same run. A trip held for Fleet no longer keeps its toll waiting.
- Fleet: the review card shows "Trip · driver · start time · car · J$ fare · from …" with the right buttons.
- Pass: start offline (id + car fixed); app reload keeps the same trip; fare saved offline → "Saved on this phone"; signal back with the reply lost → 1 trip, 1 fare entry, start time + car kept; car not his → held, driver sees "Sent — your fleet will check it", not booked; Fleet card shows it; Add to the car he used → booked once on that car; 24 h-old trip warning; closed-week trip held; Add to the open week → booked this week, real start kept; unsaved fare comes back after reload; Discard sheet — Keep, Discard; toll during a running trip waits (signal on, trip running → toll not sent); trip then toll in the same run.
- Fixed during the run: the fare form put today's car over the trip's car; the discard sheet sat behind the fare sheet; Fleet card fare lost its "$"; a freed toll waited a minute for the next run.
- Not run: real phone. Driver's Trips list while offline still shows only what the server sent (saved-copy step L).

**P1.4 Reports built + checked on the test copy (18 Dec) — 7 of 7 pass. Committed locally, nothing pushed.**
- Server: new migration `20261218002505_driver_report_update_keys.sql` (**test copy only**): kit-report updates get a `client_key` (one per phone item) and `driver_report_update_put` (update row + report note/photos/status in one transaction; a retry returns the first update); kit reports get `review_reason`. New kit report from the phone: id key + captured car/time; a lost reply returns the same report; car not his at that time → kept with `review_reason` and the phone told "your fleet will check it". New car-problem report (maintenance request): id = the item key, date = save time; a retry returns the first request and its one work order; car not his → kept with `heldReason`, no work order. Update on a closed report → held (`report_update`, REPORT_CLOSED); Fleet "Reopen the report" reopens it and adds the update, "Keep closed" keeps it. An update to a report saved on the same phone finds it by that report's key. New `driver_reports_offline.ts` + 4 Deno tests.
- Phone: Report a car problem, kit report and Update my report all save on the phone first (one item, one key, the photo with it) and the outbox sends them; button "Save on this phone" when there's no signal; done screens say "Saved on this phone" (no "Delivered"/"officially logged" before it is). Kit report has a real photo now (the old tick box is gone). A kit report not sent yet shows in My reports as "On this phone" and can be updated; the update waits for it. Plain no-signal words on the update sheet. New `syncReports.ts` + 5 tests.
- Fleet: "Kit report update · driver · RP-… · Still missing" on the Driver work needing review card (Reopen the report / Keep closed). Inventory "Needs action" and Maintenance → Requests show "Check this: saved on the driver's phone for a car that wasn't theirs then".
- Pass: car problem offline with photo → saved, then reply lost → 1 request, 1 work order, photo kept; kit report offline with photo → "Saved on this phone" screen; update to that unsent report → report sent first, 2 lost replies → 1 report, update applied; fleet closes a report while an update waits → held, Fleet card, Reopen → report open + update added; car problem for a car not his → kept for checking, no work order, Fleet badge; same for a kit report, Fleet badge; Items on this phone shows Car problem / Kit report / Update rows.
- Different from 4.4: the closed-report update shows on Drivers → Driver work needing review (with the other held work), not a new list inside the report detail.
- Not run: "Keep closed" by tap (same code as P1.2's "Don't add", unit-tested); lost photo → Needs a look (unit-tested); real phone.

**P1.5 Service papers built + checked on the test copy (18 Dec) — 6 of 6 automatic checks pass. Committed locally, nothing pushed.**
- Server: new migration `20261218022022_service_paper_offline.sql` (**test copy only**): papers keep the scan time (`captured_at`); `service_paper_put` writes the paper and its pages in one step; a re-send of the same paper is the same paper, and a paper an older send left with no pages gets its pages then. POST /service-papers takes the scan time; the car must have been the driver's at that time, else the paper is still kept but flagged "Scanned for a car the driver didn't have then" (no work-order link) and the phone is told "your fleet will check it". Add a page: a re-send of the same page (same file key) adds nothing. Fleet's car pick clears the flag. 3 more Deno tests.
- Phone: the scan screen keeps every photo and answer on the phone from the first photo; an app kill brings them back ("We kept the pages you took before"); Cancel clears them. Send always goes through the phone's waiting list (it sends at once with signal), with the car and the time the screen was opened; done screen says "Saved on this phone" with no signal. My service papers shows papers still on the phone even when the list can't load. "Add another page" (My service papers and the work order) saves the page on the phone first, numbered after any page still waiting. "Fix what I paid" is greyed with "Needs signal" offline. New `syncServicePapers.ts`, `servicePaperDraftStore.ts`, `queuePaperPage.ts` + 6 tests. The old direct send code is gone.
- Fleet: Papers to check shows the red reason; Open asks which car first (same as "Not this driver's car").
- Pass (scripted): 3 pages + mileage + "I paid part" offline → saved, shown in My service papers with no signal, reply lost → 1 paper, 3 page rows + 1 mileage row, car + scan time kept; app closed mid-scan → pages back, Cancel clears; pageless paper → pages added on the next send; car not his → flagged, Fleet shows it on 4102TC; add page offline + reply lost → one page row, Fix what I paid "Needs signal"; Items on this phone shows "Service paper · 2 pages", no delete.
- Not run: Fleet "Open" → car picker tap (same code as "Not this driver's car"); work-order "Add another page" offline (same helper as My service papers); lost photo → Needs a look (unit-tested); real phone (camera, Android killing the app).

**P1.6 Needs-signal gate built + checked on the test copy (18 Dec) — 8 of 8 automatic checks pass. Committed locally, nothing pushed.**
- One gate for the whole app (`services/offline/actionGate.ts`, inside the network watcher): every write the app makes straight to the server — not the phone's waiting list (item key, or sent while the list is sending), photo uploads, photo/document reading, or sign-in upkeep — is refused at once with no signal, and stopped after 8 s otherwise, with **"Needs signal — nothing was changed. Your details are still here. Try again."** Nothing is kept to send later; such a request is never tried again behind the driver's back. 7 tests.
- Greyed with **Needs signal** when Offline (weak signal still lets the driver try, 8 s): Tolls to dispute (Copy / Open Uber / Mark as sent); Fleet invites (Accept / Decline / Leave fleet / Confirm leave); work order I'm at the shop / Money received / It's not in my account yet; Roam Tag and bank details; Maintenance and Other expenses (Fuel and Tolls still save on the phone); fleet-asked fuel retake; go online for rides; Delete my account; Sign in and Send reset link; web links ("Needs signal to open this page").
- Delete my account first sends everything on the phone; if anything is left (or needs a look) it refuses with the count and a "See items on this phone" button, and the delete box never opens.
- Fake states replaced: Fleet invites shows "Needs signal to load your invites" / "Couldn't load your invites" instead of "No pending invites" when the list didn't load; Accept/Leave no longer stick on "Working…" when the call fails. Sign-in: losing signal on the form keeps what was typed (the full-screen "No connection" page is only for an app opened with no signal). Ride screen banner no longer says "we'll sync" (ride taps are never kept).
- Also fixed: bank-detail labels linked to their boxes (screen readers); the saved driver copy's type (removed ~40 type errors from the 18 Dec car fix).
- Pass (scripted): expenses offline; invites opened offline (no fake empty, Leave greyed); bank Save offline (nothing queued); weak signal → message at 8 s, one request, button back; Delete offline greyed; Delete with a toll still waiting → refused, box never opens; theme + menu offline; sign-in drop keeps the typed email, button greyed, back on with signal.
- Not run: ride screens (test driver isn't on the rides pilot — the gate covers their saves, the banner wording changed); toll dispute buttons and work-order money buttons (no such rows in the test data; same pieces as the checked screens); real phone.

**Automatic checks (Playwright, 18 Dec) — 41 of 41 pass in about 8 minutes** (27 for P0.2–P1.4 + 6 for P1.5 + 8 for P1.6). They replace the hand clicking for P0.2–P1.4 on the test copy.
- Run: start the test copy (`pnpm testcopy --built --only=fleet,driver`), then `pnpm test:e2e:driver-offline`. Report: `playwright-report-driver-offline/` (screenshots of every step). One worker only; nothing reaches a hosted server (any non-local address is blocked).
- How: a phone-size browser (393 × 852) signs in once as the test driver and test fleet owner (passwords read from the private logins file at run time). "No signal", "slow signal", "reply lost" (the server saves, the phone never hears back) and "sign-in refused" are made by the script; photos are made by the script; the database is checked directly for "booked once".
- Covered: P0.2 Slow signal → back; P0.3 opening with no signal (Home in under 3 s, Offline + Last updated), never-opened phone ("open once with signal"), refused sign-in while sending (lock card, items kept, still saves, sent after signing in); P0.4 Send now with no signal, lost reply → booked once, missing photo → Needs a look; P0.5 double-tap Save = one item, Gas Card offline, split greyed when never asked, split offline from the pump photo, fill draft after a reload; P1.1 toll offline + lost reply → once, car not his → held; P1.2 hand-over offline + lost reply → once with kit check + custody, car not his → held → Fleet "Add to the car he used"; P1.3 trip offline + reload + lost reply → 1 trip, car not his → held → Fleet adds it, Discard sheet, toll after an unsent trip waits for it; P1.4 all 7; P1.5 all 6; P1.6 all 8.
- Not scripted: P0.1 sign-out (Sign Out ends the driver's sign-in everywhere, which would sign out the other checks); "Check my kit" on its own; Fleet screens beyond the held-work card and badges; how screens look (the screenshots are in the report to look at); anything needing a real phone (camera, GPS, app killed by Android).
- Found by the scripts and fixed: a trip started when the signal dropped in the first seconds after opening was saved with no car — the app now uses the car saved on the phone until the server answers, and never saves a car-less copy over it when the car couldn't be read (`useCurrentDriver`).

**Next step:** P1.7 — P1 field proof (see "Where we stopped" at the top of this section). The P0.6 phone half can be done in the same phone sitting.
- First step of any screen work: make the Stitch checklist (list every exported folder → code file → status), per project rules.
- Done = the P0 done tests in section 12 pass on the test copy (`pnpm testcopy --built --only=driver,fleet`, Driver port 5182), then on a real phone.

**Build notes from the Stitch check (fix in code, no Stitch redo)**
1. "Offline" pill: one colour everywhere, warm amber/neutral, never red (Home drew it red).
2. Fuel/toll/form screens show only the Offline pill, not "Last updated …" (that line is for saved-copy screens).
3. Two Stitch-invented photos (Driver "Couldn't save" state, Fleet phone "Don't add" sheet) → plain grey boxes.
4. Home earnings amount touches its card edge; give it room.
5. Fleet desktop: keep the existing top bar (Stitch drew two bells). Port page content only.
6. Fleet "Oldest N days" box is computed from data (Stitch sample said 13 Dec, list had 12 Dec).
7. New Driver screens use the new emerald look; the existing fuel screens are still the old style until they're redone.

**Traps**
- P0 touches the Driver app, edge functions and the database (new tables `fleet.driver_offline_receipts`, `fleet.fuel_split_intakes`). Migrations: real current UTC name; the logbook line goes only in the SQL pasted on production, never in the committed file.
- New edge function folders are not auto-deployed (fixed list); a merge redeploys all edge functions from main.
- Drivers only get it after a new Play Store build; check Play's last version code before building.
- Never test on live data; use the test copy and its test accounts.

**Where the work lives:** worktree `C:/Roam/goride-driver-offline`, branch `driver-offline` (from origin/main 6f529b9b3). Nothing pushed.

---

## 1. Goal, users and scope

### 1.1 The problem

Roam Driver is used by fleet drivers and independent drivers on Android phones, often a cheap phone on a weak mobile connection. A driver at a fuel pump, a toll booth, a hand-over or a repair shop cannot wait for the server. Today the app puts the server in front of the screen: the app can stay on “Loading Roam Driver…” for a minute or more, and a failed profile request can send a real driver to new-driver setup. The driver then cannot get to the fuel screen that already knows how to save on the phone.

This is one problem with three faces: the app cannot open, saved work is incomplete, and the screen does not tell the truth about weak signal.

### 1.2 Who this is for

- Fleet drivers, who log fuel, cash tolls, hand-overs, manual trips, kit checks, car problems and service papers for their fleet’s vehicle.
- Independent drivers, who use the same app for profile, documents, tax, insurance and their Roam trips.
- Fleet staff who receive the work, and drivers on shared phones who must never see the previous driver’s saved data.

Every saved copy belongs to the signed-in driver and, for a fleet driver, that driver’s fleet. Changing an ID in a request is never enough to read another driver’s or fleet’s data.

### 1.3 The one core loop

**Open the app offline → do the job (photos and GPS work) → save on this phone → see “Waiting to send” → signal returns → send once → see “Sent”.**

P0 is this loop working end to end for fuel at the pump. The same base then carries every other group-1 job, and the read-only saved copies make the rest of the app useful without signal.

### 1.4 How we will know it worked

1. A returning signed-in driver reaches the app shell in under 2 seconds with the radio off, and sees either the last saved copy or a calm “No saved copy on this phone”, never a spinner that never ends.
2. A fuel fill saved with no signal is in the waiting list before the driver leaves the pump, survives an app kill, and appears once in Fleet after signal returns.
3. In a test week, no driver who is offline is shown new-driver setup, an empty “all clear” or a zero money figure because a request failed.

### 1.5 Scope split

| Work | Priority | Why |
|---|---|---|
| Shared phone store, one outbox, one retry key, storage caps and the sign-out split wipe | **P0** | Nothing else is safe without it: saved work stays locked, while read-only copies and unsaved drafts go. |
| Local opening from the signed-in driver’s saved profile and car; real session-expired lock | **P0** | The opening must stop depending on the network. |
| Weak-signal state, short limits and the “Needs signal” gate | **P0** | “Online” must mean a request actually works. |
| Fuel at the pump: Cash, Gas Card, Gas Card + Cash; waiting list; resume after camera/app kill | **P0** | The first complete core loop. |
| Cash toll, hand-over and kit check, manual trip, car problems/report updates, service papers | **P1** | The rest of group 1, one feature at a time on the same base. |
| Read-only saved copies for Home, money, trips, expenses, disputes, car, kit, papers, profile, tax and insurance | **Later** | Valuable, but safe only after the base, opening and writes are proven. |
| Passenger rides, offers, chat, cash settlement, sign-in/setup, join/leave fleet, account deletion | **Needs signal — no offline write** | Another person’s live ride, money movement, identity or membership cannot be guessed or queued. The app says “Needs signal” calmly and never spins. |

### 1.6 Reused pieces

This plan does not start over. It extends what the app already has:

- The existing waiting-list action types and sender in [`OfflineProvider.tsx`](../apps/driver/src/components/providers/OfflineProvider.tsx), [`offlineStorage.ts`](../apps/driver/src/services/offlineStorage.ts), [`offlineBlobStore.ts`](../apps/driver/src/services/offlineBlobStore.ts) and [`types/offline.ts`](../apps/driver/src/types/offline.ts).
- The retry timing and time-limit helpers in [`phoneOutbox.ts`](../packages/fuel-core/src/phoneOutbox.ts).
- The photo-first fuel flow, draft store, stable `captureId`, fixed photo keys and the existing server replay checks for cash fuel, Gas Card fuel, split fuel and cash toll.
- The active-ride snapshot already written by [`driverActiveRideSession.ts`](../apps/driver/src/utils/driverActiveRideSession.ts).
- The camera process-death restore in [`nativePhotoCapture.ts`](../apps/driver/src/utils/nativePhotoCapture.ts).
- Existing server idempotency for inventory reports, cash toll and service-paper capture IDs. Where that idempotency is not enforced, this plan says so and fixes the server.

### 1.7 Out of scope

- Offline passenger dispatch, offers, chat, live ride progress, PIN verification, ride cash settlement or ride payments. Those need signal. The driver sees the last saved ride screen only as read-only information.
- Reading numbers from photos without signal. The photo is kept; reading waits for signal.
- Offline sign-in, sign-up, password reset, account deletion, joining/leaving a fleet, changing bank details or changing server settings.
- Offline logging of maintenance or “other” expenses outside the agreed group 1. The existing typed flow remains online-only.
- Offline settlement, payment, approval, refund, cash hand-in or any action that moves money. Entering the amount of a fill, toll, trip fare or what was paid at a shop is allowed because it records work that already happened; confirming a payment or changing who owes whom is not.
- Saving document photos, profile photos, car photos or route maps as read-only copies. Those are private or large; the copy keeps names, status and money figures only.
- A background service that sends while the app is fully closed. Sending runs while the app is open, when it returns to the front, and when signal/probe returns. Nothing is lost while it is closed.
- iOS-specific behavior. The plan targets Android first and the shared web app for the local test copy.

---

## 2. Today: what the code actually does

The brief was checked against the current code. Most of it is right. Several details are different and change the fix.

| Claim to check | What the code shows | Effect |
|---|---|---|
| `getSession` then `ensureDriverSurface` calls the server on every open | `getSession` reads the local session and only goes to the network when it needs to refresh. `ensureDriverSurface` returns immediately once `user_metadata.surface === 'driver'`; it calls the server only on an early/unknown surface or when it has to clear OAuth metadata. See [`AuthContext.tsx`](../apps/driver/src/contexts/AuthContext.tsx#L45-L75), [`ensureDriverSurface.ts`](../apps/driver/src/utils/ensureDriverSurface.ts#L38-L61), [`oauthRoleGuard.ts`](../packages/auth-client/src/oauthRoleGuard.ts#L59-L67). | Not every open does those calls. The real unavoidable waits are the profile, organisation, active-ride call and the 2-second splash. The fix still removes all of them from the opening path. |
| None of the opening waits are cached | The active-ride **snapshot is already saved** and is put on screen before the server call. But [`App.tsx`](../apps/driver/src/App.tsx#L50-L63) hides the whole shell until the server call ends, so the saved snapshot does not rescue the opening. The gas-card ID is also kept in local storage. | The correction is not “there is no cache”; it is “the gate ignores the cache”. |
| A failed profile makes the profile null and shows setup | On a cold open the profile starts null. A failed `fetchProfile` returns before setting a profile, leaves `loading` false, and [`App.tsx`](../apps/driver/src/App.tsx#L58-L61) sends the driver to `DriverSetupFlow`. If a previous profile was already in memory, a later refresh failure keeps it. There is no saved profile across launches. See [`DriverContext.tsx`](../apps/driver/src/contexts/DriverContext.tsx#L91-L161). | A network failure must never be treated as “no profile”. |
| A network error makes `AuthContext` sign the driver out | Yes: both the `getSession` error branch and the outer catch call `supabase.auth.signOut({ scope: 'local' })`. See [`AuthContext.tsx`](../apps/driver/src/contexts/AuthContext.tsx#L45-L63). | This must be limited to an explicit server refusal of the session, not any error or timeout. |
| The 15-second client timeout makes the chain a minute or more | The shared Supabase client has a 15-second abort for every request. Other calls have their own 15–90 second deadlines, and some retry. See [`supabase.ts`](../packages/auth-client/src/supabase.ts#L5-L12), [`useWeeklyCheckIn.ts`](../apps/driver/src/hooks/useWeeklyCheckIn.ts#L7-L10), [`FuelPhotoFlow.tsx`](../apps/driver/src/components/fleet/fuel-photo/FuelPhotoFlow.tsx#L50-L55). | True, and in some flows the worst case is longer than a minute. |
| Online is judged only by phone online/offline events | Yes: [`useNetworkStatus.ts`](../apps/driver/src/hooks/useNetworkStatus.ts#L8-L43) reads `navigator.onLine` and listens for `online`/`offline`. `useBrowserOnline` in [`App.tsx`](../apps/driver/src/App.tsx#L35-L48) does the same. A connected phone with no working data still counts as online. | Replace with an actual short probe and request outcomes. Keep the phone event only as an immediate “offline” hint. |
| The queue covers all the listed feature types | The seven action types exist. They are not equally usable: cash fuel and Gas Card save; **split fuel cannot save offline** until OCR provides total and litres; **cash toll cannot reach review offline** because OCR is always required; **Start Trip on Home never queues** (`ManualTripForm` queues, but `FleetStartTripLauncher` calls the server directly); check-in and kit check have no queue; service-paper initial send queues but its list hides the queued rows when the list request fails; report updates have a queue but the server ignores its key. See sections 2.1–2.5 below. | The queue is the right foundation, but its coverage was overstated. |
| Weekly check-in is a weekly job | The component is called `WeeklyCheckInModal`, but the trigger is vehicle custody `handed_over` — a one-time hand-over proof while the fleet has marked the vehicle handed over, not a Monday job. A failed eligibility request sets `needsCheckIn` to **false**, hiding the forced hand-over. See [`useWeeklyCheckIn.ts`](../apps/driver/src/hooks/useWeeklyCheckIn.ts#L50-L98), [`vehicle_custody_routes.ts`](../supabase/functions/_fleet-server/vehicle_custody_routes.ts#L182-L190). | Keep the name the driver knows, but cache the requirement and never let a network failure cancel it. |
| Sending a new toll dispute is a Group 3 action | There is no “new dispute” button in Driver. The server supplies disputes; the screen can copy the text, open Uber and **Mark as sent**. That last write changes who bears the toll. See [`TollDisputesPage.tsx`](../apps/driver/src/components/tolls/TollDisputesPage.tsx#L146-L314). | The Group 3 item is “send the dispute in Uber / mark it sent”, not creating one in Roam. |

### 2.1 What happens at opening now

1. `AppContent` shows the loading screen until the 2-second splash timer has passed.
2. `AuthProvider` calls `getSession`; a refresh can go to the network. If that throws, it signs the session out locally.
3. `DriverProvider` reads `driver_profiles`, then `organizations`; the second call waits on the first. No profile is written to the phone.
4. `ActiveRideRecoveryProvider` puts a saved snapshot on state, but then waits for `ridesDriverActiveRide`; `recoveryLoaded` becomes true only after that call settles.
5. `AuthenticatedDriverRouteInner` keeps the loading screen while profile loading or `recoveryLoaded` is true. A failure that returns early leaves `profile` null and shows setup.

The screen cannot show before step 4 finishes. Caching one of the calls would not fix that; the gate itself must move.

### 2.2 The queue today

- Queue metadata is in `localStorage["roam_offline_queue"]`; photos are in a separate IndexedDB (`roam_offline_blobs`). `addToQueue` and the blob put are separate commits. See [`offlineStorage.ts`](../apps/driver/src/services/offlineStorage.ts#L18-L74), [`offlineBlobStore.ts`](../apps/driver/src/services/offlineBlobStore.ts#L28-L63).
- One item is claimed by a ref while the screen is open; it sends one at a time and removes only after the server call resolves. It retries at 1, 5, 15, 60 minutes, then hourly. A 90-second send limit exists.
- Cash fuel, Gas Card fuel and split each have server replay by `captureId`/`fillGroupId`; cash toll has `submission_id`; inventory report create has a server key; service-paper create has a capture ID. **Update-report, trip, check-in, kit-check and maintenance-request do not have a reliable enforced key today.** Details in section 2.5.
- On success the item is removed at once. There is no “Sent” state to see. Failures show “Last try …” but the same auto-retry path is used for permanent refusals.
- Sign-out does not clear the queue, the photos, the saved copy or drafts today. The new rule keeps waiting and Needs-a-look work and its photos hidden and locked to that driver; sign-out wipes only read-only copies, unsaved drafts, the active-trip session, preferences and memory.

### 2.3 What blocks a real offline save now

| Feature | Block today | Where |
|---|---|---|
| Split fuel | Save is disabled unless the **already-read** pump total and litres are positive. The server’s split route also rejects `splitPumpTotal <= 0`. | [`fuelPhotoFill.ts`](../apps/driver/src/components/fleet/fuel-photo/fuelPhotoFill.ts#L143-L152), [`fuel_split_fill.ts`](../supabase/functions/_fleet-server/fuel_split_fill.ts#L152-L165) |
| Cash toll | After the photo the app always calls the receipt reader. On failure it clears the photo and returns to scan, so the queue path is never reached offline. | [`DriverExpenses.tsx`](../apps/driver/src/components/fleet/DriverExpenses.tsx#L796-L871) |
| Manual trip on Home | The live `TripTimer` saves through `FleetStartTripLauncher` → `api.saveTrips`; it never calls `addToQueue`. The separately mounted `ManualTripForm` has a queue, but it is not the Home path. | [`FleetStartTripLauncher.tsx`](../apps/driver/src/components/home/FleetStartTripLauncher.tsx#L153-L184) |
| Weekly check-in | No queue. Eligibility failure sets the requirement to false, so the forced modal is hidden. | [`useWeeklyCheckIn.ts`](../apps/driver/src/hooks/useWeeklyCheckIn.ts#L50-L98) |
| Kit check | No queue; the route only bumps `last_inspected_at` and discards `allPresent`/missing items. | [`inventory_driver_portal.ts`](../supabase/functions/_fleet-server/inventory_driver_portal.ts#L442-L464) |
| Report a problem (service) | No queue; every retry creates another maintenance request and may create another draft work order. | [`ReportProblemSheet.tsx`](../apps/driver/src/components/car-kit/service/ReportProblemSheet.tsx#L45-L58) |
| Update a kit report | Phone queues with a stable offline key, but the server handler never reads the idempotency key. A lost response and retry adds another update and applies it twice. | [`inventory_driver_portal.ts`](../supabase/functions/_fleet-server/inventory_driver_portal.ts#L475-L570) |
| Service papers | Initial send queues, but the list screen shows an error instead of the queued rows when `/mine` fails. Add-page and fix-paid are online-only; the queued send sends `vehicleId: null`, so the server attaches the **current** car. | [`MyServicePapers.tsx`](../apps/driver/src/components/car-kit/service/MyServicePapers.tsx#L60-L133), [`OfflineProvider.tsx`](../apps/driver/src/components/providers/OfflineProvider.tsx#L174-L188) |

### 2.4 Existing good news to keep

- Cash fuel, Gas Card fuel and split already have stable entity IDs and fixed photo keys, so replay can be made safe without changing the visible flow.
- Cash toll already uses a unique `submission_id` on a unique `(organization_id, command_id)` and returns the stored response on replay.
- The inventory report create route already looks up `(organization_id, client_key)` and has a unique index. The service-paper create route has a unique `capture_id`.
- The app already stores photos immediately on capture for fuel and has a camera-restore path.
- The active-ride snapshot and cash-settlement pending amount are already persisted. They are not used to fake a ride action that needs signal.

### 2.5 Server replay: what is real and what is not

| Write | Existing protection | Verdict |
|---|---|---|
| Cash fuel `POST /transactions` | `metadata.captureId`; returns the stored fill at any age; fixed photo key | **Safe, reuse.** |
| Gas Card fuel `POST /fuel-entries` | Same `captureId`/ID check; returns the stored row | **Safe, reuse.** |
| Split fuel `POST /fuel/split-fill` | `fuel_split:{fillGroupId}` marker; both rows returned; cash compensated if the card write fails | **Mostly safe, but marker is read-then-write and the route requires a positive total.** Add an atomic pending intake. |
| Cash toll `POST /toll/v2/driver-cash` | Unique `submission_id` → `toll.decisions` unique `(org, command_id)`; replay flag | **Safe, reuse.** |
| Inventory kit issue report `POST /inventory/driver/reports` | Server looks up `(org, client_key)`, unique index | **Safe, but the client key must move into the queue and the photo toggle must become a real photo.** |
| Inventory report update | Header accepted but ignored; every retry inserts a new update row | **Not safe. Fix server before offline queue is trusted.** |
| Manual trip `POST /trips` | No stable id: `createManualTrip` makes a new ID per attempt. A heuristic drops “same driver + amount + pickup + start” | **Not safe. Use a client trip ID and stop relying on the heuristic for queued trips.** |
| Weekly check-in `POST /check-ins` | Server stores by `checkin:{id}`, but client makes a new UUID per call; blind set, side effects not atomic | **Not safe. Stable operation ID and one transaction.** |
| Kit check `POST /inventory/driver/kit-check` | Key required but handler does not read it; result fields discarded | **Not safe and does not keep the check. Fix server and make a durable check record.** |
| Maintenance request `POST /maintenance-requests` | None; retry creates another record/work order | **Not safe. Add idempotency and atomic insert/draft work order.** |
| Service paper initial send | Unique `capture_id`; existing paper returned on replay; fixed page file keys | **Safe, reuse.** |
| Service paper add page / fix paid | Direct calls, no queue key | **Add page can queue; fix-paid is a money attribution change and stays “Needs signal”.** |

---

## 3. Complete feature map: every screen, button and dialog

The map below has **57 feature rows: 19 in Group 1, 19 in Group 2 and 19 in Group 3**. A “feature” is one user-visible job or one distinct read-only screen/dialog, not every Back or X button. Navigation chrome, Back/Close, tabs, filters and the chosen theme are local and work with no signal; they are included in G1-19 so no control is omitted. Where one row covers several buttons, they are named in the row.

### 3.1 Group 1 — works fully offline, saves on the phone, sends later

| ID | Feature and the controls it covers | Why it is Group 1 |
|---|---|---|
| G1-01 | **Log fuel — Cash.** Odometer screen (Take a photo / Retake / Next), How did you pay? (Cash), Pump or receipt (Take a photo / Retake / Back / Save / Cancel this fill), Where did you fuel? (station rows / Somewhere else / Done / Skip), resume draft. | Photos, GPS and the payment choice are enough to save; the total and litres can be read later. |
| G1-02 | **Log fuel — Gas Card.** Odometer, How did you pay? (Gas Card), Gas Card fill (Save / Change how I paid / Cancel), station question. | Odometer photo is enough; the card statement supplies the amount. |
| G1-03 | **Log fuel — Gas Card + Cash.** Odometer, How did you pay? (Gas Card + Cash), pump photo, Save, station question. | Same pump stop, two halves. A saved intent can wait for the server to read the photo and derive the cash part. |
| G1-04 | **Log cash toll.** Take a photo of the toll receipt, editable Date / Time / Amount / Plaza (and the extra receipt fields), Accept & Save, Re-scan, Cancel. | A photo and the amount the driver can read from the paper are enough; OCR is optional later. |
| G1-05 | **Weekly vehicle hand-over / check-in.** Vehicle Handover dialog: Take Photo / Open Camera, Confirm AI (“Yes, Confirm” / “No, it’s wrong”), manual entry (Odometer / Reason / Retake Photo / Submit for Review), kit step, Cancel/close when not forced. | The hand-over proof is the photo; the reading may wait. It must not disappear because eligibility could not be fetched. |
| G1-06 | **Car kit check.** “Yes, it’s all there” / “No — something’s missing or broken”, item checklist, “Report Selected Items”, plus a **new “Check my kit”** entry on My car kit using the same check. | A 30-second inspection is a fact the driver knows at the car; it must save without the server. |
| G1-07 | **Manual trip — start, stop and record the route.** Start Trip / Trip in progress launcher, START TRIP, Cancel current trip? (confirm/cancel), stop/wait controls, Resume Trip, Complete, Enter fare. | GPS works without data; the timer and route must continue through an app kill. |
| G1-08 | **Manual trip — fare and save.** Enter fare received (Fare amount / Cancel / Save trip); if the fleet must check it, **Sent — your fleet will check it**. | The fare is work already done and the owner put manual trips in group 1. |
| G1-09 | **Report a car problem (service/maintenance report).** Report a car problem sheet: category, urgency, description, Add a photo / Change photo, Send to the fleet, close. | A problem at the car must be recordable at the car; the fleet can triage later. |
| G1-10 | **Report a kit item missing or damaged.** Report something else, item selection, Damaged / Missing / Not working, note, photo, Send report, close. | This is the kit report the owner put in group 1; the current photo tick is not a real photo and must become one. |
| G1-11 | **Update my report.** I found it / I got a replacement / Still missing, note, “Where did you get it?”, required replacement photo, Add photo / Retake, Send update to fleet. | The driver knows the outcome at the car; the update can wait and must not duplicate. |
| G1-12 | **Scan service papers.** Take a photo of a page / Add another page / Retake / Remove, Photo of the mileage, note, Who paid the shop? (fleet / all / part / unsure; amount; cash/card/transfer), Send to the fleet, Cancel; work-order “Send the prices” / “Send the final bill” and “Did you pay the shop?”. | Pages, who paid and the note are captured at the shop; reading the paper is a server job. |
| G1-13 | **Add another page to a sent service paper.** Add another page from My service papers or a work-order request. | A missing page is common at the shop; it is a document addition, not a payment change. |
| G1-14 | **Waiting to send list.** Header offline indicator, “Items on this phone”, per-item state, “Send now”, “Safe to close the app”, “Sent” confirmation, **Sent — your fleet will check it**, and the two phone-fix **Needs a look** reasons. | One visible home for every queued job; the driver must see what is safe on the phone. |
| G1-15 | **Resume unfinished work.** The camera-process-death message “We saved your draft after the camera closed.”, “Finish your fill from …” / Continue / Cancel this fill, and the re-opened check-in/expense step. | Work already photographed must survive the phone killing the app. |
| G1-16 | **Preferred navigation app.** Settings → Navigation sheet → Google Maps / Waze. | Local preference; no server is needed. |
| G1-17 | **Theme.** Header/opening light/dark toggle. | Local preference; no server is needed. |
| G1-18 | **Location disclosure and permission prompts.** “Location required” dialog (Continue / Not now), permission Allow controls, background-location disclosure acceptance. | The phone can ask for permission and record the local disclosure without data. Going online still needs signal. |
| G1-19 | **Local shell controls.** Home / Earnings / Trips / Profile tabs, menu open/close, My Vehicle / Manage expenses / Fleet Settlement / Tolls to dispute / Tax Center / Insurance / Settings rows, Back/Close, filters/search over a saved list, Copy Roam Tag, dismiss announcement, and placeholder controls (Notifications, Call, Safety, “I had an issue with this trip”). | These change nothing on the server; they must keep working from the saved shell. Placeholder controls keep their current local message and are not made worse offline. |

### 3.2 Group 2 — show the last saved copy, with “Offline” and “Last updated …”; read-only

| ID | Screen and controls shown read-only | What is kept / why it is Group 2 |
|---|---|---|
| G2-01 | **Home numbers.** Today / Work week toggle, Today’s or Work Week Earnings, Accepted, Rating, cash/receipt status and last saved available figure. | A saved snapshot replaces the whole block; no arithmetic from a trimmed trip list. Online Time is not a saved money figure: offline it says “Offline”, not an old number. |
| G2-02 | **Home saved cards.** Vehicle assigned / waiting-for-hand-over / waiting-for-assignment banner, pending-invite banner, “N tolls to dispute” card and its Start button. | Read-only pointers into the saved copies. Start only opens the saved list. |
| G2-03 | **Earnings.** Total earnings / Roam trip earnings, Cash / Digital / Debt chips, Cash in hand, Card trips, Activity / This week / N trips completed, Refresh earnings. | All totals are server totals saved as a summary; the refresh button says “Needs signal” offline. |
| G2-04 | **Fleet Settlement.** Cash Settlement / Earnings tabs, outstanding/cash received/cash returned/paid to you, Earned / Deductions / Net, week rows, Details dialog, Close. | The settlement is read-only by design already; keep the last whole snapshot, never recompute from a partial page. |
| G2-05 | **Trip history and Trip Details.** Search trips, Filter by date / Clear filter, View all history, trip cards, Trip Details sheet, fare breakdown, status chips, map area. | Up to the last 8 weeks of trip summaries; no route tiles and no cash-settlement action offline. |
| G2-06 | **Expense list.** Expenses → Fuel / Tolls totals, row cards, status chips (“Pending”, “Approved”, “Rejected”, fuel “Sent / Read / Fleet is checking / Amount coming”), current period. | Last saved list for the current and previous 8 weeks; only read. The fleet-review sheet opens read-only; its retake is Group 3. |
| G2-07 | **Toll disputes list and one toll.** “N to send · J$… still owed”, Sent and waiting on Uber, status chips, days-left labels, detail, Copy text / Open Uber App / Mark as sent, “Did you send it in Uber?” sheet. | List and detail are saved, but actions are not. Offline the three actions are disabled with “Needs signal”; the deadline is recalculated locally and says “Window ended — connect to confirm” when it has passed. |
| G2-08 | **My Vehicle.** Year/make/model, plate, Color, Mileage, My car kit, no-vehicle state. | Name, plate, colour, mileage and the car-kit entry; no vehicle photo. |
| G2-09 | **Profile documents.** Driver’s License, Vehicle Insurance, Vehicle Inspection (Fitness), Vehicle Registration, status and expiry. | Names, status and dates only. No document image. Background Check is hard-coded “Valid” today, so it is **not saved**; offline it says “Needs signal”. |
| G2-10 | **My car kit list.** Required Inventory, Also in this car, item status (present/missing/reported/linked), report/update entry points, “Weekly check-in completed …”, “N reports fixed by the fleet”. | The kit list is a reference copy; report and update actions are Group 1. No part photos. |
| G2-11 | **My reports and one report.** All / Open / Resolved, report cards, status, fleet reply, fixed date, photo presence indicator. | Last 8 weeks / 50 reports; no photo files. Opening the list offline must not mark reports seen. |
| G2-12 | **My service papers and one paper.** Waiting for signal, Sent, Fleet is checking, Logged, Needs another page, Not accepted, Same bill as one already sent; What the fleet found, Date, Shop, Jobs, Total. | The driver’s own paper list and status, up to 8 weeks; no pages or photos. A queued paper stays in this list even when the server list fails. |
| G2-13 | **Work order status.** “Your work order”, At the shop, Waiting for the fleet, Approved, Final bill sent, Service done, Cancelled; jobs, totals, payback/return-money notice. | Read-only status and the same labels. Sending a price/final bill is Group 1; money confirmations are Group 3. |
| G2-14 | **Profile.** Name, status, rating, Roam Tag, fleet, documents/vehicle entry, Personal Information sheet’s name/email/phone/driver ID. | Basics only. Bank account fields are **not** saved and are absent from the offline copy; edit/save controls say “Needs signal”. |
| G2-15 | **Tax Center.** Current-year summary, Roam trip income, expenses logged, Fuel / Tolls / Maintenance / Other, “Not tax advice”. | One summary, not the full transaction history. Use the server’s currency; do not convert JMD to USD. |
| G2-16 | **Insurance.** Insurance Status, provider, expiry on file, no-policy state, contact-support line. | One small summary; no policy document. |
| G2-17 | **Fleet invites list.** Pending invite cards, fleet name, “No pending invites”, Leave fleet card. | The list can be read; Accept / Decline / Leave fleet / Confirm leave are disabled with “Needs signal”. |
| G2-18 | **Announcement banner.** Info / warning / critical message, dismiss. | Last message received and its time; dismiss is local. A banner is not money data. |
| G2-19 | **Active ride snapshot.** The last saved active-ride screen, status, addresses, fare, timeline, cash/digital result receipt. | Read-only so the driver knows a ride exists. Every action that changes or settles a ride says “Needs signal”. |

### 3.3 Group 3 — needs signal; say “Needs signal” calmly, never spin

| ID | Screen and controls | Why it cannot be queued |
|---|---|---|
| G3-01 | **First sign-in and account sign-up.** Welcome, Sign in, email/password, Google/Apple/phone, “Become a driver”, email sign-up, confirm-email / Resend email, phone OTP dialog, legal links. | Identity and session must come from the server. | 
| G3-02 | **Password reset.** Forgot password, Send reset link, Check your email / Open inbox / Use a different email, “Set a new password”, Update password, expired link / Send a new link. | Account security, one-time links. |
| G3-03 | **New-driver setup and joining a fleet from setup.** About you (names, DOB sheet, gender, confirm), Your phone number (country sheet), How do you drive?, On my own, I own or run a fleet / Skip, Join a fleet (Invite code / Fleet Tag), Request sent, Continue, Sign out. | Creates the driver record and fleet membership; another side must agree. |
| G3-04 | **Fleet invitations and leaving.** Accept / Decline invite, Leave fleet, offboarding check, type-name confirmation, Confirm leave. | Membership and money blockers must be checked live. |
| G3-05 | **Go online / offline.** Online gauge slider, “Waiting for nearby passengers”, location-required state, go-online failure. | Presence and GPS availability are live dispatch. |
| G3-06 | **Receive ride offers.** New request overlay, fare/surge, countdown, pickup/dropoff, passenger, service, queue hint. | An offer expires in seconds and belongs to a live rider. |
| G3-07 | **Accept / decline an offer.** Accept, Decline, expired disabled. | Live assignment for another person. |
| G3-08 | **Ride progress.** I’ve arrived, Swipe to start, Complete trip / Collect payment, Cancel ride / confirm / reason, Active ride panel; external Navigate and Call placeholder. | Changes a live rider’s trip and can lock a fare. |
| G3-09 | **Rider PIN.** 4-digit entry, Verify PIN & start trip. | Server-verified secret; cannot be guessed offline. |
| G3-10 | **Ride chat.** Message, chat host, Send. | Chat is live and another person expects it now. |
| G3-11 | **Ride cash settlement.** Total cash received, Full fare received / No cash received, Confirm payment, pending retry, cash result sheet, Digital trip complete / Continue. | Money movement and debt; no offline confirmation. Existing pending amount is kept, but no offline success is claimed. |
| G3-12 | **Send the toll dispute.** Copy the message, Open Uber App, Mark as sent, “Did you send it in Uber?” / Yes, I sent it / Not yet. | The external dispute and the “who bears the toll” result need signal. |
| G3-13 | **Read numbers from photos.** Odometer reading, pump total and litres, toll receipt fields, “Reading the total and litres…”. | The reading service is server-side. The photo stays; the number is filled later, never guessed. |
| G3-14 | **Fuel photo retake requested by Fleet.** Retake pump photo from the fleet-review sheet (“Fleet asked for a new photo”). | Sends a new photo to the reader; no offline value. |
| G3-15 | **Log maintenance or other expense.** Existing typed expense form (category Maintenance / Other, fields, receipt uploader, Save Expense). | Not in the agreed group 1; keep online-only so no second expense path is built. |
| G3-16 | **Profile writes.** Save Roam Tag, Save Bank Information, Request Change, bank-account fields, password-protected account actions. | Server settings and money/identity details. Bank details are never cached. |
| G3-17 | **Work-order money/state confirmations.** I’m at the shop, Money received, It’s not in my account yet. | Tells the fleet money moved and changes payback state. |
| G3-18 | **Delete my account.** Delete account dialog, confirm, Apple confirmation if used, success. Before it runs, the app sends every waiting and Needs-a-look item. If any item cannot be sent, delete is refused with a plain reason. | Irreversible server and file deletion; it cannot run while saved work for that driver is still unsent. It wipes the phone only after all saved work has arrived. |
| G3-19 | **External help and legal links.** Help, Privacy, Terms, Open Uber App and support mail links. | The target page/app needs its own connection. The app opens it when available and says “Needs signal” when not. |

### 3.4 What the map deliberately does not count as new features

The following existing controls are local chrome or placeholders, not new jobs: Back/X, tab/menu selection, dialog open/close, search/filter on a saved list, sort, the theme toggle, and toast-only “coming soon” messages. They are covered by G1-19. The legacy `TripLogsPage` / `ManualTripForm` admin path is not mounted in the Driver shell today; its controls are not a separate driver feature. Its `SUBMIT_TRIP` queue is the same action type the Home Start Trip path must use.

---

## 4. The shared offline base

Every group-1 feature uses this one base. It has six parts: a phone store, a local opening, a real signal state, one outbox, a reference cache, and one split-wipe rule for sign-out. The old queue is moved into it; it is not run beside it.

### 4.1 What is saved, and where

One IndexedDB database, `roam_driver_offline_v1`, in the app’s private WebView storage:

| Store | Contents | Key / scope | Life |
|---|---|---|---|
| `outbox` | one waiting/sent/held item: operation, captured time, payload, blob keys, dependency IDs, local references, attempts, next try, last error, server result | item UUID; also indexed by owner and state | Until confirmed or accepted for Fleet review; a “Sent” receipt is kept 24 hours, then only the receipt text is removed. Never auto-deleted while waiting or Needs a look. |
| `blobs` | compressed draft and waiting photos, by content key | blob key; fixed keys for fuel/toll/service paper pages | Waiting/Needs-a-look photos stay hidden and locked to the driver through sign-out and go only when the server confirms the item arrived. Draft photos go on cancel or the sign-out draft wipe. |
| `snapshots` | complete read-only blocks (Home, trips, money, documents, etc.) and their `updatedAt`, `expiresAt`, byte size | owner + organisation + screen + parameters | Replaced whole on success; pruned at its age limit or when the 8 MB copy budget is full. Never photos. |
| `drafts` | unfinished fill, toll, hand-over, trip, report, service-paper draft | owner + flow + record/capture ID | Cancel deletes it and its photos. An unfinished draft expires after 7 days; a saved outbox item never does. |
| `meta` | schema version, owner marker, locked-owner keys for any saved work, budgets, last successful refresh, outbox counters | fixed names | Read-copy/draft state is wiped on sign-out. The owner key and saved-work lock stay while waiting/Needs-a-look work exists. |

There is one tiny `localStorage` hint: the last owner key and schema version, so the opening can choose the right store before IndexedDB opens. No money, profile, address, document, photo or token is put in that hint.

**Owner key.** The owner is the signed-in `user_id`. Fleet/independent organisation is stored beside every snapshot and every outbox item as the organisation that was true when it was captured. A driver who joins or leaves a fleet keeps his queue because it is still his work; old-company snapshots never appear in the new company. A new driver on the same phone has a different owner key and sees none of the old driver’s saved work. The key builder is one function: `owner + org + screen + date/filter/page`. No screen types a key by hand.

**No other copies.** The queue is removed from `localStorage`; no app state or React Query cache is used as a saved copy. React Query may keep its normal in-memory cache for speed, but it is not the offline source. A screen reads the snapshot only when the network read is not ready or has failed.

### 4.2 Opening with no signal

The returning-driver opening is now local-first:

1. Read the local session and the owner hint. If this is a returning signed-in driver, open the shell immediately from the saved profile, fleet and current-car snapshot. Do not wait for `getSession` refresh, `ensureDriverSurface`, `driver_profiles`, `organizations`, the active-ride server call or the 2-second splash.
2. Show the saved shell with an **Offline** label and **Last updated Today, 2:05 PM**. The Home numbers and other blocks either come from their saved copy or say **No saved copy on this phone. Connect to see this.** No zero, no spinner and no setup screen.
3. In the background, verify the session, refresh the profile/fleet/car and the active-ride snapshot, and refresh the blocks on the current screen. A refresh replaces the snapshot when it succeeds; a failure leaves the saved copy alone.
4. `ensureDriverSurface` runs only after a successful online verification and never blocks the shell. It keeps its local early return for a driver whose surface is already `driver`.
5. If the driver is genuinely new and the server successfully returns “no profile”, only then show new-driver setup. A timeout, offline error, 5xx or missing response never means “new driver”.
6. If there is no saved profile on this phone and there is no working connection, show a calm page: **Needs signal — open once with signal to save your account on this phone.** This is not `DriverSetupFlow` and not “No connection” with a sign-in attempt that cannot work.
7. If the phone is physically offline, the app always opens the shell for a stored signed-in owner. If the OS has removed the WebView data, the app honestly has no copy and behaves as a fresh install.

**When the session really expired.** A timeout or a failed refresh is “cannot check”, not “expired”. Only a real server refusal of the refresh (for example an invalid/expired grant) starts the re-auth lock. It locks sending, not saving:

- Keep every saved copy, waiting item, photo and draft. The driver stays in the same shell under the same owner.
- Show **Sign in again to send. You can still save — your items stay on this phone.** with the item count. There are no send buttons in this state; every Group-1 Save still works and writes on the phone.
- After the same user signs in again, unlock and send with the same keys, including anything saved while locked.
- **Use another account** simply signs in the other driver. It never deletes or shows the first driver’s saved work. The first driver’s waiting and Needs-a-look items stay hidden and locked to his owner key; the second driver sees none of them and cannot send them. When the first driver signs in again, his work unlocks.

The saved identity is data about the driver, not an offline credential. The app never trusts a cached “signed in” flag to authorize a server write. Queued writes are sent only after a real session is available. The screen can be viewed offline from the owner-scoped copy; the server remains the authority for every write and every fresh read.

### 4.3 Real signal state and short limits

The state is `online`, `slow` or `offline`, based on whether a request actually completes, not only on `navigator.onLine`.

| State | Enters when | What the app does |
|---|---|---|
| `offline` | The phone fires `offline`, a request exceeds 4 seconds, two probes fail, or the first probe after a `slow` state fails | Show the saved copy and **Offline**. Group-1 Save still saves locally. Group-3 controls show **Needs signal**. Probe every 15 seconds with a 2-second limit; do not spin in a button. |
| `slow` | One online request takes more than 2.5 seconds but less than 4 seconds | Show **Slow signal — showing the saved copy**. Group-1 saves locally at once. Group-2 keeps the snapshot. Group-3 keeps the request alive only up to 8 seconds. Start a probe now. |
| `online` | Two probes succeed at least 5 seconds apart after being offline, or a normal read completes within 2.5 seconds while online | Refresh the current screen and start due outbox items. |

The first probe after any failure is gentle: a no-database `GET /fleet-core/ping` with a 2-second limit. It returns 204 and carries no user data. It is the only new unauthenticated endpoint; it does not read the database. While online, the same probe runs every 30 seconds only while the app is in the foreground, and two consecutive failures put the app offline. A phone’s `online` event only starts an immediate probe; it does not by itself turn the app online.

Request limits:

- Probe: 2 seconds.
- A normal screen read: 4 seconds; a quiet background refresh: 6 seconds.
- A group-3 action the driver just tapped: 8 seconds total, then **Needs signal — nothing was changed. Your details are still here. Try again.** The button has a busy state, can be tapped once, and returns to normal.
- One outbox attempt: 20 seconds for a single request, 20 seconds per photo upload, 60 seconds overall including all photos. There is no 90-second wait in front of the driver any more.
- No repeated automatic retry while a request is still inside its own limit. A network failure pauses all remaining sends in that run until the next probe succeeds. A business refusal does not stop unrelated items.

When `slow` changes to `offline`, nothing on screen resets: the current saved copy stays, typed values stay, and the Offline label updates in place. Returning online refreshes the profile/car/reference blocks **before** sending queued work, then refreshes every affected block after a successful send.

### 4.4 One waiting-to-send list

One item is one job the driver saved. It has one UUID made when the driver first saves it. That same UUID travels on every retry as `Idempotency-Key` (and as `submission_id` where cash toll already expects it). It is never regenerated. The entity ID inside the job is also fixed (fuel `captureId`, toll submission, trip client ID, check-in ID, report client key, service-paper capture ID).

An item is immutable once a send starts. A change made after that point is a new item with a new key. A driver can still choose a station while the fill is waiting before its first attempt; after the attempt begins, no part of the item changes.

**Order.** Send one at a time, never in parallel:

1. Any item another item is waiting for comes first.
2. Otherwise the oldest **captured** time first (photo time / trip start / hand-over time), not the time the phone came back online.
3. A dependent item names its parent by a local reference (`local:trip:<id>`, `local:report:<id>`). It has a placeholder in its payload. After the parent is confirmed, the phone replaces the placeholder with the parent’s server ID from the saved result and sends the child. If the parent is held for fleet review, the child is also held with it for review, never posted as an orphan. If the parent is a phone-fix **Needs a look**, the child stays **Waiting to send — waiting for the trip above**; the child itself has nothing for the driver to fix.
4. A toll attached to a manual trip is the example: trip first, then toll. A report update for a report created offline is another. Ordinary fuel, toll and service-paper items have no dependency.
5. After each success, refresh the affected snapshot keys (the same keys a successful online save refreshes). After the whole run, report the outbox count to Fleet once.

**Retries.** Network error, timeout, 408, 429 and 5xx keep the item in **Waiting to send** and retry after 1 minute, 5 minutes, 15 minutes, 1 hour, then hourly. Automatic retries get up to 30 seconds of random offset so many phones do not hit the server on the same second. `Send now` skips the wait and starts a probe; it does not bypass a phone-fix failure. A success or an accepted-for-review result is recorded before the result is shown. If the app is killed after the server saved it but before the phone recorded the result, the retry presents the same key and gets the saved result back; it is not sent a second time.

**A business refusal goes to Fleet, not back to the driver.** Closed pay week, car not the driver’s at capture, report already closed, or feature/company turned off is not an error for the driver to solve. The server **stores the item for review** in the fleet place for that type and returns an accepted-for-review result. The phone item leaves the waiting list only after that confirmation; it shows **Sent — your fleet will check it** for 24 hours. It is not `Needs a look`, it is not retried, and the driver is not asked to reopen a week, change the car or start over.

| Logged work | Where Fleet sees the held item |
|---|---|
| Fuel — Cash, Gas Card or Gas Card + Cash | Fuel Management → **Review Queue** (the existing place for phone fills that need review) |
| Cash toll | Fleet → **Toll Reconciliation** → “Driver cash tolls needing review” (existing screen; add the review list) |
| Manual trip | New Fleet → Drivers → **Driver work needing review** list, “Saved trips” group |
| Vehicle hand-over | The same **Driver work needing review** list, “Hand-overs” group |
| Kit check | The same **Driver work needing review** list, “Kit checks” group |
| Kit report | Fleet → Vehicle Operations → Inventory → **Driver reports** |
| Service report (maintenance request) | Fleet → Maintenance Hub → **Requests** |
| Report update on a closed report | Fleet → the existing report/request detail → **Updates needing review** (new filter/list in the existing detail) |
| Service paper / work-order bill | Fleet → Maintenance Hub → **Papers to check** |

The new **Driver work needing review** list is the one new Fleet screen. It is needed because manual trip, hand-over and kit check have no review place today. The other destinations already exist; the cash-toll and closed-report-update lists are added inside their existing screens. The server backing record for those refused items is the shared `fleet.driver_work_review` described in section 8.

**When only the driver can fix it.** `Needs a look` on the phone now has exactly two causes:

| Cause | What the driver sees | What can be done |
|---|---|---|
| A photo is lost from this phone | **Needs a look — The photo is missing from this phone. Take it again.** | Retake/replace the missing photo on the same item; the non-photo details stay. |
| The same key is reused with different content | **Needs a look — This saved item changed after it was first sent. It was not sent twice.** | Save the changed job as a new item with a new key. The original is safe; this item is not sent. |

`Needs a look` is never deleted. It stays through sign-out, hidden and locked to that driver, just like a waiting item. If a server returns an unexpected validation error that is not one of the known fleet-review reasons, the phone does not invent a driver message or silently mark it `Needs a look`; the item stays **Waiting to send**, the technical code is logged for support, and the server handler is fixed to store it for review.

**What the driver sees.**

- In the header: a phone/cloud icon, the number of unsent items, and **Offline** when not online. Tapping opens the one list.
- The list title is **Items on this phone**. Each row has **Waiting to send**, **Sent**, **Sent — your fleet will check it**, or the two phone-fix **Needs a look** cases, with “on this phone”, the captured date/time, what it is, the amount if known, and the last try time/reason. “Sent” rows show **Sent at 2:10 PM** and are read-only for 24 hours.
- **Send now** is the only action on a waiting row; there is no Delete or Clear all. While one attempt is running the button says **Sending…** and cannot be tapped twice. “Safe to close the app” is always shown for waiting items.
- A temporary failure never uses the words “failed” or “Needs a look” on the main row; it says **Waiting to send** and **No signal — will try again**.
- On success the row moves to **Sent**; when Fleet has taken it for review it moves to **Sent — your fleet will check it**. A toast says “Sent — Fuel…” or “Sent — your fleet will check it”; the item disappears from the waiting count. A screen reader announces “Saved on this phone”, “Sent”, “Sent — your fleet will check it”, or “Needs a look”.

### 4.5 Server stop-sending-twice key

**SERVER CHANGE.** Add one shared receipt table, `fleet.driver_offline_receipts`:

| Column | Type / rule | Meaning |
|---|---|---|
| `id` | uuid PK default `gen_random_uuid()` | receipt row |
| `user_id` | uuid NOT NULL, FK auth user, no delete cascade | the signed-in driver |
| `organization_id` | text NULL | company at capture; null only for genuinely independent work |
| `client_item_id` | uuid NOT NULL | the one outbox UUID |
| `operation` | text NOT NULL CHECK in the group-1 operation list | `fuel_cash`, `fuel_gas_card`, `fuel_split`, `cash_toll`, `trip`, `check_in`, `kit_check`, `report_new`, `report_update`, `service_paper`, `service_paper_page`, `maintenance_request` |
| `request_hash` | text NOT NULL | SHA-256 of the stable request fields (not photo bytes); detects a reused key with different content |
| `status` | text NOT NULL CHECK (`done`, `accepted_review`) | a stored outcome: posted or held for Fleet review |
| `review_reason` | text NULL | internal reason (`CLOSED_WEEK`, `VEHICLE_NOT_YOURS_AT_CAPTURE`, `REPORT_CLOSED`, `MODULE_DISABLED`) when accepted for review |
| `result` | jsonb NOT NULL DEFAULT `{}` | only the server IDs/state the retry needs; no full personal payload |
| `created_at` / `finished_at` | timestamptz | life |

Constraints and access: `UNIQUE (user_id, client_item_id)`; index `(organization_id, created_at)`; RLS enabled; no `anon`/`authenticated` grants; `service_role` only. Receipts are kept 90 days, while the real record remains the permanent truth. A key may be reused only by the same user; a different user with the same UUID is a different key. A repeated key with a different `request_hash` returns 409 `KEY_REUSED` and changes nothing.

Every group-1 endpoint accepts `Idempotency-Key` (the UUID) and:

1. checks the receipt; if `done`, returns the same posted result without doing the write again;
2. if `accepted_review`, returns the same review ID/result; the phone shows **Sent — your fleet will check it** and does not auto-retry;
3. claims/records the key and the real row in the **same database transaction** where the write is a database RPC; where the existing storage is KV-based, the operation uses the same stable entity ID and a unique constraint, and its remaining side effects are put in a retryable/durable job rather than being “best effort”. A half-completed first attempt must be completed by the replay, not skipped;
4. stores the result before replying; a lost reply replays the stored result.

The server still applies its normal permission, company, custody-at-capture, closed-week, catalog and module checks on a first attempt. A business refusal is stored for Fleet review as in 4.4, not thrown back to the driver. The receipt is not an authorization bypass. A `KEY_REUSED` response and a missing-photo check happen before a receipt is stored; those are the only phone-fix cases.

### 4.6 Saved copies: size, age and replacement

The server is the only truth. A successful read replaces the whole snapshot block at one time. A failed or partial read never mixes new rows with old totals. If the list is trimmed to fit, totals are kept as the server’s saved totals, not recalculated from the trimmed rows.

| Block | Kept | Max age before it is too old | Size guard |
|---|---|---|---|
| Home numbers | one summary for today and work week, plus rating/status | 48 hours | < 30 KB |
| Earnings / Fleet Settlement | current open period + closed weeks for 8 weeks; per-week totals and details | open period 7 days; closed week stays final | one summary + 8 week rows; < 80 KB |
| Trip history / details | last 8 weeks, max 100 trips, no GPS route/map | last refresh 7 days; rows 8 weeks | < 250 KB |
| Expense list | last 8 weeks, max 200 fuel/toll rows | last refresh 7 days; rows 8 weeks | < 180 KB |
| Toll disputes | all current disputes, max 50, no message beyond what the row shows | last refresh 7 days; rows 8 weeks | < 80 KB |
| My Vehicle + documents | one car and document status list | 30 days | < 30 KB |
| Car kit + my reports | one kit, max 50 reports, 8 weeks | last refresh 14 days | < 120 KB |
| My service papers / work order | max 50 papers, one open work order; no pages or files | last refresh 14 days | < 120 KB |
| Profile / insurance | name, status, rating, Roam Tag, fleet, contact fields, provider/expiry | 30 days | < 20 KB |
| Tax Center | current-year summary only (four categories + two totals), never all transactions | 30 days | < 20 KB |
| Invite list / announcement | max 20 invites, last announcement | 14 days / 2 days | < 10 KB |
| Active ride | one ride snapshot and last result | 12 hours | < 30 KB |

Total saved copies: **8 MB per owner**. When over budget, drop the oldest whole blocks first; never drop an outbox item or a draft to make room for a read copy. If a block is past its age, show its title, **Offline**, **Last updated …**, and **This saved copy is too old. Connect to see the latest.** No numbers, no “0”, no “No items”.

The exact common labels are:

- Pill: **Offline**
- Line: **Last updated Today, 2:05 PM** (same day) or **Last updated 12 Dec, 2:05 PM**
- No copy: **No saved copy on this phone. Connect to see this.**
- Too old: **This saved copy is too old. Connect to see the latest.**
- Slow signal: **Slow signal — showing the saved copy**
- Online-only action: **Needs signal**
- Waiting row: **Waiting to send**
- Confirmed row: **Sent**
- Held for Fleet: **Sent — your fleet will check it**
- Only-driver-can-fix row: **Needs a look**

Times are the phone’s local time in Jamaica; the label says “Today” only when the saved time is on the same local day. The date/time used is the last successful **server read**, not the date of an old trip or a time the phone merely tried.

### 4.7 Photo storage and cleanup

- Camera photos go through the Capacitor camera and are shrunk before the app receives them. The plan tightens this to a **longest side of 1600 px and a target of at most 400 KB per photo**; if quality 0.6 still exceeds 400 KB, reduce the long side to 1280 px. Service-paper pages keep enough resolution to read the print; if a page still cannot be read after that, the existing sharpness warning tells the driver to retake it. It never blocks a save.
- A photo is copied into the app’s `blobs` store **before** the driver sees “saved”. A camera temp file is deleted after the copy or after a cancel. The queue holds a blob key, never base64 image text.
- Fuel and cash toll use fixed blob keys derived from the capture ID and photo kind, so a retry overwrites the same object. Service-paper pages use the fixed `pageN`/`mileage` keys.
- **Budget:** at most **60 photos / 24 MB** across drafts and waiting items per owner, compressed per the rule above. The whole offline area is capped at about **40 MB** including the 8 MB read-copy budget. The app checks its own usage before accepting a photo. It never waits for Android to fill the whole phone.
- When the photo budget is full: **Phone storage for waiting photos is full. Connect to send, or free space in the phone settings.** Existing waiting items are not deleted. The driver can open the waiting list and use **Send now**. If they sign out, the waiting items and photos stay hidden and locked; finding more room does not remove them.
- On Android the WebView’s data lives in the app’s private storage. Android does not promise a small fixed WebView limit; it can be a large share of free disk. That is why the app enforces its own 40 MB office. The app asks the browser for persistent storage once, best-effort. OS “clear storage” or uninstall still removes the copy, and the app must say “No saved copy” rather than pretend it has one.
- The manifest currently sets `android:allowBackup="true"`. **Change it to false** (and add Android 12+ data-extraction rules excluding WebView storage) so offline money, addresses, photos and saved work do not go into a device/cloud backup outside the app’s owner lock.

### 4.8 Reference data needed offline

Each queued item carries the minimum context it needs at capture time. It does not have to read today’s reference cache to send.

| Reference | Who uses it | When refreshed | If it is missing offline |
|---|---|---|---|
| Signed-in driver, name, mode, fleet, status, permissions, onboarding-complete | opening, all screens, every write | after sign-in and on every online open; again after a fleet change | Use the saved profile. If none, no shell; do not show setup. |
| Current car, plate and custody-at-capture | fuel, toll, kit, hand-over, trip, report, paper | online open, foreground return, after a hand-over/vehicle change | Use the saved car. If none, ask the driver to connect once; never attach to an unknown car. |
| Gas card assigned to the car/driver | fuel Gas Card and split | fuel screen open and at most once every 12 hours; server also attaches the active card | Save without a card ID; the server attaches the correct active card at send. |
| Verified stations and geofence | fuel station question | fuel screen open when online; at most once a day | No station question. Keep the captured GPS point; server matches later. |
| Last odometer and last fill | fuel “Last fill” comparison | after each successful fuel/hand-over; fuel screen open | Omit the comparison. It never blocks a save. |
| Toll plazas and enabled toll list | toll labels and cash toll review | online open and at most once a day | Driver can type the plaza or leave it blank; the server resolves the name. No invented plaza. |
| Car-kit items and last check | hand-over step, kit check, report a kit issue | kit/check-in open, after report/update, at most each time | If no saved kit, show **Needs signal to load your kit**; do not show an empty kit or let a check pretend all items are present. |
| Open work order, my reports, my service papers | report/paper screens and writes | on open/focus and after a send; at most every 30 seconds while a work-order screen is open | Use the saved list; sending a paper does not require the work-order screen to reload. A captured work-order ID is kept with the item. |
| Split-payment entitlement | fuel “Gas Card + Cash” option | cache the last successful module answer; refresh on online open | Keep the last answer; if never known, hide split and say “Needs signal to check split payment”. Do not silently turn a paid option off because the phone is offline. |

References are saved as plain server snapshots with their fetch time and owner/org key. A successful refresh replaces that reference whole. A new car's data replaces the old car’s assigned reference; it does not merge.

### 4.9 Conflicts: the driver saved offline, the server changed

The snapshot rule is always the same: **replace, never merge**. For queued work the server decides using the facts at **capture time**, not the car or week that happens to be current at send time.

| Change online | What the server does | What the driver sees |
|---|---|---|
| Car reassigned or custody ended | Checks the captured car was the driver’s at the captured time (capability/assignment history). Accepts on that historical basis; otherwise stores it for Fleet review for the captured car, with reason `VEHICLE_NOT_YOURS_AT_CAPTURE`. It does not attach to the new car and does not post into money. | **Sent — your fleet will check it.** |
| Pay week closed | Closed weeks are never posted into. Stores the item for Fleet review with reason `CLOSED_WEEK`; no ledger or pay-period entry. | **Sent — your fleet will check it.** No reopen request. |
| Report already closed | The report stays closed. Stores the update as a Fleet review follow-up in the existing report/request detail. | **Sent — your fleet will check it.** |
| The driver no longer has the company/module | No live write; stores it for Fleet review in the place for that type. | **Sent — your fleet will check it.** |
| The same key already succeeded but the reply was lost | Returns the stored result. | **Sent**, once. |
| Another phone already created a different report/paper for the same thing | Both have different keys, so both are stored; the server may flag a possible twin, never joins it by guesswork. The driver sees their own item Sent. | No automatic merge. |
| The saved copy is older than the server | The next successful read replaces the block whole. | **Last updated …** then the fresh data; no flicker, no mixed old/new totals. |
| A driver saved for the previous car, and a new car is now assigned before they reconnect | The old item stays for the old car and may send if it was truly theirs at capture; otherwise it is stored for review for the old car, not retargeted. | **Sent — your fleet will check it** if held. A new item defaults to the current car. |

### 4.10 Sign-out, another driver, app updates

**Sign-out never deletes saved work.** A driver never removes, deletes or clears anything he has saved; an item leaves the phone only when the server confirms it arrived. Signing out does not change that.

The sign-out dialog changes when there are waiting or Needs-a-look items:

> “N items are saved on this phone. They stay on this phone and will send the next time you sign in. If you have signal, you can send them first.”

The choices are **Send them first** (shown when there is signal; it sends what it can and leaves anything not confirmed on the phone), **Sign out**, and **Stay signed in**. There is no “remove items” choice. If the driver signs out with work left, the items, photos and keys stay under his owner key, hidden. They will send when the same driver signs in again on this phone. The dialog’s **Sign out** may be used at any time.

Before the sign-out, when there is signal, the phone sends its outbox report to Fleet: driver ID/name, device ID, waiting count, Needs-a-look count, oldest item time and last error category. It never sends the item content. If there is no signal, Fleet keeps the last successful report and can still see the waiting count for that driver’s phone.

What sign-out wipes: all read-only saved copies, unsaved drafts and draft photos, the active-trip session and pending fare, saved active ride and cash-settlement pending retry, 24-hour Sent receipts, notification/permission acceptance, navigation and theme preferences, and in-memory query/dispatch state. It cancels timers and subscriptions. The next driver sees the normal login, not the previous person’s Home, car, money, saved copies or drafts.

What sign-out keeps: the **Waiting to send** and **Needs a look** items, their photos, their original keys and the owner lock for that driver. They are hidden from every other driver and cannot be sent by them. The same driver signing in again unlocks the list and sends with the original keys.

**A different driver on the same phone.** A different sign-in never loads or wipes another driver’s waiting or Needs-a-look items. He sees none of them and cannot send them. Those items remain locked under the first driver’s owner key until that driver signs in again. There is no “Use another account” deletion path. The server never receives the first driver’s key from the second driver.

**Delete my account** is different: it needs signal anyway. Before account deletion starts, the app asks the server to send every waiting and Needs-a-look item for that driver. If any item cannot be sent, the delete is refused with a plain reason and nothing is deleted. Only when every saved item has arrived may account deletion proceed and then wipe this phone.

**App updates while items wait.** The phone store is versioned. An update opens the existing database and runs ordered, forward-only migrations; it never “starts clean” and never clears the outbox, blobs or drafts. Old item type names and keys stay supported. An item the new version does not recognise is left untouched and shown as **Waiting to send — this update needs to catch up**; it is not deleted. All retries reuse the same UUID and entity ID, so an update in the middle of a retry cannot create a second fill or toll. The legacy `roam_offline_queue` and `roam_offline_blobs` are copied into the new database once, verified, and only then removed; IDs, capture IDs and blob keys are preserved. A store downgrade is not supported.

### 4.11 What Fleet can do with held work

Fleet staff open a held item from the list in 4.4. The detail shows the driver, captured car, captured date, the reason, the original fields and the photo spots. The actions depend on the reason:

| Reason | Fleet’s choices | What happens |
|---|---|---|
| **Closed pay week** | **Add to the open week** · **Don’t add** | **Add to the open week** posts the work into the current open pay week. The row keeps its original captured date and gets a note such as “Late item from the week of 30 Nov, added by Marcia on 17 Dec.” The closed week is not changed. **Don’t add** needs a reason. |
| **Car not his at capture** | **Add to the car he used** · **Don’t add** | **Add to the car he used** is available only if the captured car is in this company; it posts the work to that car, never to the current car. If the car is outside the company, the button is disabled with **That car is not in this company**. **Don’t add** needs a reason. |
| **Feature turned off** | **Add anyway** · **Don’t add** | **Add anyway** applies this one item despite the company switch and writes that override in the history. **Don’t add** needs a reason. |
| **Report already closed** | **Reopen the report with this update** · **Keep closed** | **Reopen the report with this update** reopens the one report and applies the stored update. **Keep closed** needs a reason; the report and its history stay closed. |

Every action needs signal. Each action sends its own stop-sending-twice key; a second tap or a lost reply does the work once and returns the first result. **Nothing is ever deleted:** **Don’t add** / **Keep closed** keeps the item, its photos and the reason in the Fleet history. The driver sees the outcome in his own existing list when he is next online (for example a fuel row marked **Added** or **Not added — [reason]**); no new driver screen is added for this. The actions and the server contract are in 8.4.

---

## 5. Group 1, feature by feature

All Group-1 features use the same rule: **Save writes the job to the phone, then returns.** The app tries to send in the background, online or not. A regular successful online save is therefore also one outbox item; it is not a second code path. The button never says “sent” until the server confirms.

### 5.1 Log fuel — Cash, Gas Card and Gas Card + Cash

**What the driver sees offline, step by step**

1. Home → menu → Manage expenses → Log expenses → Fuel. The old typed fuel form remains unreachable; `useFuelPhotoFirstEnabled()` is always on.
2. **Odometer.** The driver takes the odometer photo. The photo is stored at once. The reading area says **We’ll read the kilometres from the photo when you’re back online.** Next is enabled by the photo, not the reading.
3. **How did you pay?** Cash, Gas Card, or Gas Card + Cash if that is allowed for this company. The last known split entitlement is used when offline; if it has never been loaded, split is shown with **Needs signal to check split payment** rather than disappearing. Cash and Gas Card always remain available.
4. **Cash / split pump step.** The driver photographs the pump screen or receipt and taps **Save**. If the reading is not back, the boxes say **From the photo**; the Save button is enabled because the photo exists. The helper says **We’ll read the total and litres when you have signal.** There is no typed fuel number and no waiting.
5. **Gas Card.** No pump photo is required. The screen says the amount comes from the card statement. **Save** saves the odometer photo.
6. **After Save.** **Saved on this phone** appears. If the captured GPS is outside a known station and a saved station list is available, the existing **Where did you fuel?** step shows the nearest saved stations; the driver can tap one, **Somewhere else**, **Done** or **Skip**. The list and distances are from the captured location, never a new location after the driver has moved.
7. **Later.** The item is in **Waiting to send**. When signal returns it uploads the fixed-key photos, sends the fill, then shows **Sent**. If Fleet must check it, the phone shows **Sent — your fleet will check it**. The server may later read the photo; the driver sees **Amount coming** / **Sent** / **Read** / **Fleet is checking** in the expense list, but the fill in the phone’s queue is already Sent.

**What is saved**

- Draft: capture ID, capture time, step, payment choice, station claim, captured GPS point, photo blob flags; odometer/pump blobs at once. A draft with an odometer photo is offered again for 7 days after the app closes or the camera kills it.
- Waiting item: the draft facts plus fixed photo keys, driver/org/car at capture, and the stable capture ID. The outbox item UUID is the capture ID for new fuel. The server gets `Idempotency-Key` with the same UUID.
- Photos are never held in checkboxes or base64 text. They are compressed and stored before the step advances.

**When it sends**

- Cash: uploads odometer and pump photos to the fixed `captureId-odometer` / `captureId-pump` keys, then creates the pending fuel transaction. With no total/litres the server stores `photoReadStatus = waiting` and the reader fills them. A later refusal-for-good is stored by Fleet for review, not put back on the driver as a duplicate.
- Gas Card: uploads odometer, creates the anchor. If no card ID is known offline, the server attaches the active card for the car then driver. The card statement supplies the amount.
- Split: uploads odometer and pump photos and creates a **pending split intake** with the fixed `fillGroupId`. The server photo reader obtains total and litres, then creates the cash and card halves. The driver does not supply those numbers and the two halves cannot be created separately by a retry.

**Server changes — marked clearly**

- **SERVER:** accept one `Idempotency-Key` receipt for each fuel variant, with `request_hash`, and return the same result. Cash/Gas Card already have capture-ID replay; wire them through the one receipt and make the post-write ledger/odometer/expense work replayable rather than skipped.
- **SERVER:** change the split route to accept an incomplete split intent (capture ID, photos, car, split choice, captured time) with total/litres absent. Store it as waiting for the reader. Only after the reader has total + litres may it create the two rows and the marker, in one transaction. Remove the requirement `splitPumpTotal > 0` from the intake step. Use a unique `fillGroupId` constraint, not a read-then-write marker.
- **SERVER:** for all three, make the row and its side effects complete atomically (or through a durable retry job) so a re-send after a half-finished first attempt repairs the rest instead of returning early with missing ledger/odometer effects.
- **CLIENT:** the online fuel path and its offline fallback must use one capture/capture ID from the first tap; never generate a new one on fallback.

Fuel numbers are never typed by the driver. **Reading the numbers remains Group 3.** The fill is saved; the reading waits.

### 5.2 Log a cash toll

**What the driver sees offline**

1. Manage expenses → Log expenses → Tolls. The camera opens with **Take a Photo of Toll Receipt**.
2. After the photo, the review is **editable**. Date and time default to the captured time. The driver must enter the **Amount (J$)** they can read from the receipt. Plaza is optional; lane, collector, receipt number and notes stay optional.
3. If signal is present, receipt reading runs in the background and fills empty fields. It never overwrites a field the driver has already typed. If the reader is unavailable, the fields simply stay as the driver entered them, with **We’ll read the rest when you have signal**.
4. **Accept & Save** writes one waiting item. **Toll saved on this phone** appears. **Re-scan** replaces the photo only before Save.

**What is saved**

- Receipt photo (compressed app blob, fixed key), capture time, occurred date/time, amount in cents, plaza name, optional extra fields, car at capture.
- If the driver is in or has just finished a manual trip that is not yet sent, the toll item names that local trip and `dependsOn` it. Otherwise the toll has no dependency.

**When it sends**

- Upload the receipt; send `submission_id` = the item UUID, with the captured vehicle ID and captured occurred time. The existing toll v2 route stores one `toll.decisions` row for that command and one charge. A lost response returns the stored result.

**Server changes — marked clearly**

- **SERVER:** the existing `submission_id` dedupe is kept. Add the shared receipt lookup and the `request_hash` check so the same key cannot replay different content.
- **SERVER:** use the vehicle sent at capture and confirm the driver had that vehicle at the captured time. Do not look up “the driver’s car now” and post the toll against a new car. If the historical check fails, closed week or module off, store the toll in `driver_work_review` for Toll Reconciliation and return accepted-for-review; no charge is posted.
- **CLIENT:** OCR is no longer required to reach review. Offline Save does not call the reader first. The old `if scan fails, clear receipt` path is removed.

### 5.3 Weekly vehicle hand-over / check-in and the kit step

**What the driver sees offline**

1. The hand-over requirement is part of the saved driver/car snapshot. A failed eligibility call no longer turns it off. The forced **Vehicle Handover** dialog still opens from the saved `needsCheckIn` value. My Vehicle also gets a **Vehicle hand-over** row so a fleet driver can start it when the phone has never had a successful eligibility answer; the server still verifies custody at send.
2. **Take Photo / Open Camera**. The dashboard/odometer photo is stored at once. Offline there is no “Analyzing Image” spinner: the screen says **Photo saved. We’ll read the odometer when you have signal.** The driver is not asked to type a reading and cannot be blocked by OCR. Online, the existing read/confirm path remains, but Save does not depend on it.
3. **Kit step.** The saved kit list is used. **Yes, it’s all there** or **No — something’s missing or broken** → select the items, optional note. A missing kit list shows **Needs signal to load your kit** and does not pretend it is empty.
4. **Finish hand-over.** Save stores one combined **Vehicle hand-over** item and shows **Saved on this phone**. The captured date/time is fixed at the photo, not at send.

**What is saved**

- One check-in ID made at the start (not per attempt), driver, org, captured vehicle, captured time, odometer photo blob, optional online reading, kit result (all present or the selected item IDs/notes).
- The hand-over is not split into two independent queue items. A hand-over that says the kit was checked cannot be saved without the kit result, and a kit result cannot be lost while the hand-over succeeds.

**When it sends**

- Upload the odometer photo to its fixed key; send one check-in request with the stable ID and the kit result. The server creates the hand-over, kit check/check-in record and odometer projection, and promotes custody (`handed_over → in_custody`) **in one transaction**. An odometer missing at send is allowed: the server stores the photo and queues its reader; the hand-over is pending review with the number filled later.
- Retry with the same key returns the existing hand-over and does not promote custody twice. If custody is no longer valid at the captured time, the server stores it for Fleet review and returns accepted-for-review; the phone shows **Sent — your fleet will check it**. No custody is promoted.

**Server changes — marked clearly**

- **SERVER:** accept the stable check-in/operation ID, return the existing row on replay, add a unique constraint on the operation key (and, for this hand-over purpose, one record per org/driver/week only where that is the business rule), and wrap check-in insert + kit result + odometer projection + custody move in one transaction. A closed week, wrong-at-capture car or turned-off feature stores the hand-over in Fleet’s review place from 4.4 and moves no custody.
- **SERVER:** accept a hand-over with no odometer number and a queued photo-reader job. The existing check-in read can fill it later and move it to fleet review; it must not reject the hand-over for the missing number.
- **CLIENT:** cache and honour `needsCheckIn` across an eligibility failure; do not clear it to false. Use one ID for all retries.

The driver-facing name stays **Vehicle Handover**. It is the custody hand-over the app already triggers; it is not a new weekly check-in job.

### 5.4 Car kit check

**What the driver sees offline**

- Inside the hand-over: the kit step in 5.3.
- On **My car kit**, a new **Check my kit** button opens the same list. The driver sees **Is everything in your kit?** and chooses **Yes, it’s all there** or **No — something’s missing or broken**. The “No” path lets them tick the items and add a short note. **Save check** writes one **Kit check** item; **Saved on this phone** appears. Reporting a single item with a photo is the separate G1-10 flow.

**What is saved**

- Check ID, captured vehicle, captured time, all-present flag, selected missing/broken item IDs and notes. No photos are required for the check itself. The saved kit list is the reference; if no kit list has ever been saved, the screen says **Needs signal to load your kit**.

**When it sends**

- A standalone check posts the stable check ID and result. The server records a real inspection/check row (not only a timestamp), updates `last_inspected_at`, and creates the item reports for any missing/broken items in the same transaction. A hand-over check is the same result inside the hand-over transaction in 5.3. If the week is closed, the car was not the driver’s at capture, or the feature is off, the server stores the check for Fleet review; the phone shows **Sent — your fleet will check it**.

**Server changes — marked clearly**

- **SERVER:** add a durable `driver kit check` record keyed by the operation UUID: organisation, vehicle, driver, user, captured/checked time, all-present, missing item IDs, notes, optional hand-over ID, server created time. Unique `(organization_id, client_key)`; return the existing row on retry. Today the route validates the header and then throws the result away.
- **SERVER:** validate the vehicle belongs to the driver at the check time, and apply the check plus item reports plus `last_inspected_at` atomically. Do not claim the whole kit is present when only the timestamp was written.

### 5.5 Start/stop a manual trip and enter the fare

**What the driver sees offline**

1. On Home, fleet driver taps **Start Trip**. The timer starts with the saved car and the phone’s GPS. No server call is required. The map may say **Map needs signal**; the timer, GPS route, stops and wait time continue without it. If the start address cannot be looked up, the label is **Start point (GPS)** and can be renamed by the driver.
2. **Trip in progress** stays on Home and the timer survives the app being killed, the phone restarting or the battery dying. The current trip session is saved locally with a capped route (last 300 points) and a 24-hour recovery window. A trip older than that is not silently thrown away: it opens with **This trip is old. Finish or cancel it before starting another.** 
3. **Complete** stops the timer and opens **Enter fare received**. The driver enters the fare and taps **Save trip**. The trip is written as one waiting item; **Saved on this phone** appears. **Cancel current trip?** affects only the local unfinished trip and, before Save, deletes only that draft after its own confirm.
4. If the driver then logs a cash toll, the toll names this trip as its parent and waits for it.

**What is saved**

- A trip ID fixed at **start**, driver/org, captured vehicle, start/end timestamps, start/end labels and GPS points, route, stops, wait time, distance, fare, platform/payment (Roam/Cash for this flow), and the local parent/reference IDs. No photos.
- Durable draft before fare save. Once Save is tapped, the trip in the outbox is immutable.

**When it sends**

- The server receives the pre-made trip ID (and the same UUID in `Idempotency-Key`). It creates exactly one trip row, canonical ledger fare entry and pay-period effect, or completes any side effect left unfinished by an earlier crash. It returns the server trip ID used by the waiting toll.
- The fuzzy “same driver + amount + pickup + start” dedupe remains for old non-queued callers, but it is not the idempotency contract for this queue.
- A closed week is never posted into. The server stores the trip for Fleet review (`CLOSED_WEEK`); the phone shows **Sent — your fleet will check it** and does not ask the driver to reopen the week. The same applies to a car that was not the driver’s at capture and a turned-off feature.

**Server changes — marked clearly**

- **SERVER:** accept a client-generated trip ID and an idempotency receipt; create-once and return the stored result. Make trip row + ledger + pay-period rebuild one database transaction (or a durable retry job that completes the first attempt). Do not create a new ID on retry.
- **SERVER:** validate the captured vehicle/custody at the captured start time. A trip for a car the driver no longer has must not be moved to the current car. For a business refusal, store the full trip in `fleet.driver_work_review` and return accepted-for-review; do not return a driver-facing refusal and do not post a ledger/pay-period entry.
- **CLIENT:** Home’s `FleetStartTripLauncher` uses the outbox; the old `ManualTripForm` queue path is not used by the Driver shell. One stable ID is made at start, not inside the sender on each try.

### 5.6 Report a car problem, report a kit item, update a report

**What the driver sees offline**

- **Report a car problem** (service sheet): choose Brakes / Tires / Engine or warning light / Lights / Noise / Air conditioning / Something else; Can wait / Soon / Can’t drive it; optional description; **Add a photo / Change photo**; **Send to the fleet**. Offline the photo is stored on the phone and the button says **Save on this phone**. The sheet closes with **Saved on this phone**.
- **Report a kit item**: on My car kit, **Report something else** or an item’s **Report a problem**; choose Damaged / Missing / Not working, optional note, **Add photo** (a real photo now, not the old tick box), **Send report**. It saves to the queue.
- **Update my report**: open My reports or the item; choose I found it / I got a replacement / Still missing; add the optional note or “Where did you get it?”; a replacement requires a photo. **Send update to fleet** saves one item. If the report itself was created offline and is still waiting, this update is a child of that report.

**What is saved**

- Report ID or new report client ID, captured vehicle, category/urgency, note, photo blobs, report kind/status, captured time, parent local report ID when needed.
- A new report has one client key made at Save. An update has one operation key. Both stay with the item until the server confirms it or accepts it for Fleet review.

**When it sends**

- **Service report:** upload the photo to a fixed capture key, send `POST /maintenance-requests` with `Idempotency-Key` = item UUID, captured vehicle and odometer. The server creates the maintenance record and its draft work order once. A retry returns the original request.
- **Kit report:** upload its real photo, send the existing inventory report route with `client_key` = the item UUID. The server already looks up `(org, client_key)`; it must also catch a concurrent unique race and return the existing report.
- **Update:** upload the replacement photo, send the existing update route with the stable key. The server now actually stores/looks up that key, returns the existing update on replay, and applies the report patch and update row once.

**Server changes — marked clearly**

- **SERVER — update report:** add a client-key/idempotency column and unique `(organization_id, report_id, client_key)`, look it up before insert, return the existing update/report on replay, and wrap the update row + report note/photo/status patch in one transaction. This is required because today the header is ignored and every retry duplicates the update.
- **SERVER — new service report:** accept idempotency on `/maintenance-requests`, store it with a unique constraint, return the existing record on replay, and make maintenance-record insert + draft work-order creation one transaction.
- **SERVER — kit report:** keep the existing client-key dedupe; catch the unique-violation race and return the existing report; allocate the report number atomically.
- **SERVER:** both report types validate the captured vehicle/custody at capture time. A closed report stays closed; the update is stored as a Fleet review follow-up in the existing report/request detail. The phone shows **Sent — your fleet will check it**. A car not the driver’s at capture or a turned-off feature is stored for review in the same place for that type, never retargeted or posted. The driver does not get **Start a new report** for a closed report.

### 5.7 Scan service papers, finish the work order, add a page

**What the driver sees offline**

1. My Vehicle → My car kit → Service → **Scan service papers** (or **Send the prices** / **Send the final bill** from an open work order).
2. **Take a photo of a page**. Each page is compressed and written to the durable draft immediately. Filled tiles have page number, **Retake** and **Remove** before Send. **Add another page**; optional **Photo of the mileage**; note.
3. **Who paid the shop?** — The fleet paid / I paid all / I paid part / I’m not sure; if paid, amount and Cash / My own card / Bank transfer. For a work-order final bill, the existing “Did you pay the shop J$X?” question appears. This is the initial record the owner included in group 1. **This is not a later “fix what I paid” change**: changing who paid after the paper was sent is a money attribution change and stays **Needs signal** (G3).
4. **Send to the fleet.** Offline it becomes **Waiting for signal** in My service papers; the item is **Waiting to send**. **Cancel** before Send deletes that draft and its photos. After Send, nothing is removed.
5. **Add another page** on a sent paper (or a paper awaiting a page request) queues a page item; it does not change who paid. Before the original paper is sent, the extra page is added to the same draft and the same capture ID.

**What is saved**

- One capture ID made when the scan screen opens; draft fields and fixed page/mileage blob keys after every photo; the captured vehicle/org/work-order ID/role, driver, note, answer, amount/method.
- Page item: the original paper/server ID, page number, fixed file key, captured vehicle. No page is overwritten by a later page number.

**When it sends**

- Initial send uploads every page to its fixed key and calls `POST /service-papers` with the same capture ID. The paper and pages must be one transaction. The server checks the captured vehicle at the captured time (never “current car”).
- Add-page sends one page with a client key, and the server refuses/returns existing when the same paper/page/client key is replayed. It inserts exactly one `(paper_id, page_no)` row and links the work order once.

**Server changes — marked clearly**

- **SERVER:** make paper insert + page inserts + work-order link + read-queue enqueue one transaction. On a replay where the paper exists but has zero pages, insert the submitted pages and repair it; today the early “resent” return leaves a pageless paper.
- **SERVER:** accept the captured vehicle ID and validate it against the driver’s assignment at capture time. Do not silently use the current car.
- **SERVER:** add an idempotency/client-page key to add-page; treat a replay of the same page number/file key as the existing page. `UNIQUE(paper_id, page_no)` is the backstop.
- **CLIENT:** send the captured vehicle, not `null`; keep queued papers visible in My service papers even when `/mine` fails; make the page/mileage draft durable before Send.
- **NOT offline:** **Fix what I paid** changes who owes whom; it stays in Group 3 and says **Needs signal**.

### 5.8 Waiting list, resume and local controls

These are already specified in 4.4 and 4.5. The screen-level details are:

- **Waiting list:** header indicator → **Items on this phone** → each row’s state → **Send now**. There is no per-item delete or clear-all. **Safe to close the app**. A **Sent** row is a receipt, not an editable job; a held row says **Sent — your fleet will check it**. A **Needs a look** row is only a missing phone photo or a reused key with different content, and offers only the action in 4.4.
- **Resume:** fuel auto-opens the resume card “Finish your fill from …”; check-in/expense camera resume reopens the correct step; service papers and reports resume from their durable draft, not from memory. The camera message exactly stays **We saved your draft after the camera closed.**
- **Local controls:** theme, navigation choice, disclosure/permission acceptance, filters over a saved list, copy text and back/close work without a server. Navigation/theme/disclosure preferences are reset by the sign-out wipe.

---

## 6. Group 2: the read-only saved copy, screen by screen

Every screen below uses the common **Offline** pill, **Last updated …** line and the fallback words from 4.6. “Read-only” means no field, tick, upload, mark-seen, approval, delete or money button acts on the server. The screen may still have local navigation, filters and Copy. The screen’s normal **Last updated** is the last successful read, not a trip’s date. A failed refresh never changes a real zero into an error or an error into a zero.

| Screen | What is saved / how much | How old it can get | Exact on-screen labels and what is disabled |
|---|---|---|---|
| **G2-01 Home numbers** | One summary for Today and Work week: earnings total/currency, completed trip count, rating. The server’s total is stored, not added from trip rows. | 48 hours | **Offline** · **Last updated Today, 2:05 PM** · **Today’s Earnings** / **Work Week Earnings** · **Accepted** · **Rating** · **No saved copy on this phone. Connect to see this.** · **This saved copy is too old. Connect to see the latest.** Online Time is live dispatch, so offline it shows **Offline**, not an old duration. |
| **G2-02 Home cards** | Vehicle status/custody banner, number of pending invites, tolls-to-dispute count and amount. No invite list body in this block. | 14 days | **Vehicle assigned — waiting for hand-over** · **Waiting for a vehicle assignment** · **N fleet invites waiting** · **N tolls to dispute with Uber** · **Start** (opens the saved list). The card is a pointer; it never accepts an invite or pays a toll. |
| **G2-03 Earnings** | Total earnings, cash/digital/debt, cash in hand, card trips, week trip count and amount; currency as returned by the server. | Open current figure 7 days; closed week final; summary max 8 weeks | **Total earnings** / **Roam trip earnings** · **Cash** · **Digital** · **Debt** · **Cash in hand** · **Card trips** · **Activity** · **This week** · **N trips completed** · **+J$…** · **Refresh earnings** disabled with **Needs signal**. No recomputation from a trimmed trip list. |
| **G2-04 Fleet Settlement** | Cash Settlement and Earnings week rows for 8 weeks; outstanding, received, returned, paid, earned, deductions, net and the detail-breakdown rows. | Open week 7 days; closed weeks final; 8 weeks | **Fleet Settlement** · **Cash Settlement** · **Earnings** · **Outstanding** · **Cash Received** · **Cash returned** · **Paid To You** · **Earned** · **Deductions** · **Net** · **Details** · **Close**. Details modal is read-only. |
| **G2-05 Trip history** | Last 8 weeks, max 100 trip summaries: date/time, pickup/drop-off text, status, fare, trip ID, duration, vehicle. No map tiles or GPS route. | Last refresh 7 days; rows 8 weeks | **Trip history** · **Showing last 30 days** (filtered locally from the saved window) · **Search trips...** · **Filter by date** · **Clear filter** · **View all history** disabled with **Needs signal** · **No trips found for this period.** only when the saved list really has none · **Trip Details** · **PICKUP** · **DROPOFF** · **Rider** · **Fare Breakdown** · **Total Earnings** · **Vehicle** · **Trip ID** · **Date** · **Duration** · map area **Map needs signal**. **Enter cash received** / **Collect cash** is disabled with **Needs signal**. |
| **G2-06 Expense list** | Current period plus 8 weeks, max 200 rows: fuel/toll description, date, amount, status, litres, odometer, station, fleet-review reason. | Last refresh 7 days; rows/periods 8 weeks | **Expenses** · **Current Period** · **Fuel** · **Tolls** · **No fuel logs this period.** / **No tolls this period.** only for a real empty saved list · **Pending** · **Approved** · **Rejected** · **Sent** · **Read** · **Fleet is checking** · **Amount coming** · **Offline**. The list is read-only. **Retake pump photo** is disabled with **Needs signal**. **Log expenses** stays usable for the Group-1 fuel and cash-toll choices; Maintenance and Other say **Needs signal**. |
| **G2-07 Toll disputes** | All current disputes, max 50: plaza/place, plate, toll/paid/owed, state, deadline, days-left input. No full external message is needed offline because Copy/Open are disabled. | Last refresh 7 days; rows 8 weeks | **Tolls to dispute** · **N to send · J$… still owed** · **Sent and waiting on Uber** · **Not sent yet** · **Sent · waiting on Uber** · **Time is up** only when the saved deadline has really passed · **Window ended — connect to confirm** when the phone calculates the deadline has passed without a fresh server answer · **Copy text**, **Open Uber App**, **Mark as sent** disabled with **Needs signal** · **Did you send it in Uber?** not shown. |
| **G2-08 My Vehicle** | One car: year/make/model, plate, colour, mileage, car-kit entry. No car photo. | 30 days | **My Vehicle** · **Color** · **Mileage** · **My car kit** · **No vehicle on file** / **When a vehicle is assigned to your account, it will show up here.** Car avatar becomes the icon/initials, not a downloaded photo. |
| **G2-09 Profile documents** | Names and status/expiry for Driver’s License, Vehicle Insurance, Vehicle Inspection (Fitness), Vehicle Registration; one row each. No document images. Background Check is **not saved**. | 30 days | **Documents** · **Driver’s License** · **Vehicle Insurance** · **Vehicle Inspection (Fitness)** · **Vehicle Registration** · **Missing** · **Expired … days ago** · **Expires in … days** · **Expires Mon YYYY** · **Valid** (for saved, server-verified rows) · **Background Check — Needs signal** (not “Valid”). No upload/open/viewer control. |
| **G2-10 My car kit** | One kit list: up to 100 items, statuses present/missing/reported/linked, last check date, open/fixed report counts, vehicle label. No item images. | 14 days | **My car kit** · **Required Inventory** · **Also in this car** · **Weekly check-in completed …** · **N reports fixed by the fleet** · **Report something else** · **Report a problem** · **Update status**. The last two open Group-1 sheets; the list itself is read-only. |
| **G2-11 My reports** | Last 8 weeks, max 50 reports: item, issue, note, status, fleet reply, created/fixed date, whether a photo exists. No photo files. | 14 days | **My reports** · **All** · **Open** · **Resolved** · **No reports yet** only for a true empty saved list · **Pending** · **Seen by fleet** · **Reported** · **Fixed** · **Update your report**. Offline opening My reports **does not** call mark-seen; that server write waits until a successful online open. |
| **G2-12 My service papers** | Last 8 weeks, max 50 papers: status, date, shop, total, page count, fleet findings, add-page/paid flags. No page photos. | 14 days | **My service papers** · **What you sent and where it got to.** · **Nothing sent yet. Scan a bill from My car kit.** only for a true empty list · **Waiting for signal** · **Sent** · **Fleet is checking** · **Logged** · **Needs another page** · **Not accepted** · **Same bill as one already sent** · **Add another page** (Group 1) · **Fix what I paid** disabled with **Needs signal**. A local queued paper stays visible even if the server list fails. |
| **G2-13 Work order status** | One open work order: role, status, jobs, total, paid/approved flags, payback/return-money notice. Max one. | 14 days | **Your work order** · **At the shop** · **Waiting for the fleet** · **Approved** · **Final bill sent** · **Service done** · **Work order cancelled** · **Jobs for the mechanic** · **Total**. **Send the prices / Send the new prices / Send the final bill / Add a page** open Group-1 flows. **I’m at the shop**, **Money received**, **It’s not in my account yet** say **Needs signal**. |
| **G2-14 Profile** | Display name, status, rating, Roam Tag, fleet name/mode, email, phone, driver ID, entry counts. No DOB, gender, bank account, bank branch, account number, licence number or document data. | 30 days | **Roam Tag** · **Fleet** · **Fleet invites** · **Documents** · **Vehicle** · **Settings** · **Personal Information** · **Full Name** · **Email Address** · **Phone Number** · **Driver ID** · **Copy Roam Tag**. The tag shows as read-only when saved; **Save Roam Tag** is disabled with **Needs signal**. The Personal Information sheet says **Bank details are not saved on this phone. Connect to see or change them.**; **Save Bank Information** / **Request Change** say **Needs signal**. |
| **G2-15 Tax Center** | Current calendar-year summary: income total, four expense category totals, year, currency. Never the full transaction list. | 30 days | **Tax Center** · **{year} Tax Summary** · **Records helper — not a tax filing** · **Roam trip income** · **All-time in Roam** · **{year} expenses logged** · **Expense categories ({year})** · **Fuel** · **Tolls** · **Maintenance** · **Other** · **Not tax advice**. Use the server’s currency code/symbol; do not print a JMD amount as US$ or convert it. |
| **G2-16 Insurance** | Provider, expiry, computed status, “no policy” flag. No policy file. | 30 days | **Insurance** · **Insurance Status** · **No policy on file** · **Expiry on file: …** · **Contact support to update insurance on your account.** |
| **G2-17 Fleet invites list** | Pending invite cards, max 20: fleet name, tag, role, date; current fleet label. | 14 days | **Fleet invites** · **No pending invites** only for a true empty saved list · **You’re in a fleet** · **Leave fleet** · **Accept** / **Decline** / **Confirm leave** disabled with **Needs signal**. |
| **G2-18 Announcement** | Last info/warning/critical message and received time. No history. | 2 days | The banner text itself, with **Offline** in its accessible label; dismiss X still works locally. After 2 days it is not shown. |
| **G2-19 Active ride snapshot** | One ride/result snapshot: id, status, addresses, fare, timestamps, payment method, last known result. No chat or route map. | 12 hours | **Active ride** and the saved status/address/fare · **Offline** · **Last updated …** · **Needs signal** on every action that would arrive/start/complete/cancel/collect/confirm. The app never turns an old “awaiting cash settlement” snapshot into a paid one. |

### 6.1 How a Group-2 screen behaves on failure

- **First load with a copy:** content is shown immediately (saved copy); a small quiet refresh runs. No full-page spinner replaces it.
- **Refresh succeeds:** the whole block is swapped in one render. **Last updated** changes; **Offline** disappears only if the app is online and the refresh succeeded.
- **Refresh fails:** the saved block and its time remain. A small line says **Couldn’t update. Showing the saved copy.** No page reset.
- **No copy and request fails:** the block says **No saved copy on this phone. Connect to see this.** with a **Try again** button. It never shows `0`, `J$0.00`, “No trips”, “All clear” or a blank list as if it were truth.
- **Partly failed:** each block owns its own snapshot/error. For example, Home earnings may be old while the custody card refreshes; neither blanks the other.
- **Local filters:** search/date/category filters run only over the saved rows and say **Showing saved rows**; they do not query a partial server page.

### 6.2 Data that is deliberately left out

- No photos: profile, car, document, report, kit, fuel, toll, service-paper and chat images are never downloadable read-only copies. The screen uses the icon/initials and the status text. “View/open” controls say **Needs signal**.
- No bank details, date of birth, gender, ID/licence number or tax identifier in the read-only copy. The profile block keeps only what is needed to know whose app it is and what to do next.
- No route history, precise trip GPS trail or map tiles; only the trip summary. Active-trip GPS is a queued/draft need, not a read-only history copy.
- Background Check is not shown as valid offline because the current screen hard-codes it; it needs signal to know. This is one example of “show less rather than show a false status”.

---

## 7. Journeys with interruptions

### J1 Fuel at the pump (fleet or independent driver, Android phone)

**Ways in:** Home → Manage expenses → Log expenses → Fuel; the resume card after a close; the camera-resume message; a deep return from the phone’s recent-app list.

1. The app opens from the saved profile. Home shows **Offline** or **Slow signal** and a last-saved copy, not a loader. **Start Trip** is not required for fuel.
2. The driver takes the odometer photo. The photo is stored immediately. The number area says **We’ll read the kilometres from the photo when you’re back online.**
3. The driver chooses Cash / Gas Card / Gas Card + Cash. With split, the last allowed setting is shown; no OCR is required.
4. The driver takes the pump/receipt photo when needed and taps **Save**. The draft and photo become one waiting item; **Saved on this phone** appears. The station question, if any, uses the captured GPS and saved stations.
5. **Signal lost mid-step:** the step stays, typed choices and photos stay, the state changes to **Offline**, and Save still works. The app does not restart the flow or blank the form.
6. **App killed after the photo but before Save:** the durable draft is reopened on next launch with **Continue** and **Cancel this fill**. The picture is not lost.
7. **App killed at Save:** the one IndexedDB transaction either has both item and photos (so it is in the waiting list) or neither (so the draft is still there). There is no “item without its photo” state.
8. **Phone restarted or battery dies:** the signed-in owner, draft or waiting item, photo, captured time and car are still there. Opening does not require the network. The queue resumes when the app is open again and signal is proven.
9. **Back online at a different station:** the phone never takes a new GPS point for the saved fill. The station on the item is the one captured at the pump, or none if the driver skipped. The vehicle is the one captured, not the current assignment. Sending after moving does not change the fact.

**Exits**

- **Done:** the server confirms; the item moves to **Sent**, then disappears after 24 hours. If Fleet must check it, the row says **Sent — your fleet will check it**. The fuel list shows **Sent / Read / Fleet is checking / Amount coming** from the server later.
- **Stopped, not lost:** signal is still absent; the row says **Waiting to send** and **Safe to close the app**.
- **Stopped for Fleet:** the server stores the item for review and confirms; the row is **Sent — your fleet will check it**, not a driver error. The photo and text remain on the phone only until that confirmation.
- **Cancelled before Save:** **Cancel this fill** removes that draft and its photos after its own check. Nothing was sent.

**Hand-off:** Fleet gets the fill, the fixed-key photos and the captured facts; the existing Review Queue / fuel read flow shows it. The driver sees the same status in the expense list when signal returns.

### J2 Vehicle hand-over and kit check (fleet driver)

**Ways in:** the forced Vehicle Handover overlay when cached custody requires it; My Vehicle → Vehicle hand-over; camera-resume after the camera closed; My car kit → Check my kit.

1. The saved hand-over requirement opens the modal even with no network. If it was never fetched, My Vehicle still has the hand-over entry; the server will check custody on send.
2. The odometer photo is stored. Offline there is no “Analyzing Image” spin. The screen says the reading will be done when signal returns. The driver completes the kit step from the saved kit list (or gets **Needs signal to load your kit**).
3. **Save** stores one hand-over item (or one standalone kit-check item). The date/time is the capture time. The item shows **Saved on this phone** / **Waiting to send**.
4. **App killed during the kit checklist:** the selected item IDs and note are kept in the draft; reopening continues at the kit step. **Battery dies/phone restarts:** the same. The requirement does not flip to “not needed” because a later eligibility call failed.
5. **Back online after the fleet has moved the car or closed the week:** the server uses the captured car/time. If custody was truly handed over to this driver at capture, it accepts once; otherwise it stores the hand-over for Fleet review. The phone shows **Sent — your fleet will check it**. It never promotes custody for the wrong car.

**Exits:** **Sent** when the server stores the hand-over/kit check; **Sent — your fleet will check it** when it is held for review; **Needs a look** only for a missing phone photo or a reused key with different content; **Waiting to send** when signal is missing. The driver can start a new check only after the current item leaves the waiting list. No duplicate check-in can be created by a retry.

### J3 Manual trip (fleet driver on Home)

**Ways in:** Home → Start Trip; Home → **Trip in progress** after recovery; Complete → **Enter fare received**.

1. **START TRIP** writes the local active session, not a server row. The GPS route, stop/wait state and timer run locally. If the map tiles are missing, the map says **Map needs signal**; tracking continues.
2. The driver stops at a stop, resumes, completes, enters the fare. **Save trip** writes one immutable trip item; **Saved on this phone** appears.
3. **Signal lost during the route:** nothing stops. **App killed during the route:** the active session with the last 300 GPS points is restored on launch; the timer catches up from the saved start time.
4. **Phone restarted or battery dies:** the same restoration. If the battery died after Complete but before fare, the pending fare remains. If it died at Save, the outbox transaction has the whole trip or the pending fare draft remains.
5. **Back online at a different place:** the route ends where the driver actually completed it, not where the phone is when signal returns. The captured car and timestamps are used.
6. If a cash toll is added while this trip is still waiting, the toll row says it is waiting for the trip. The trip sends first; the toll sends after the server returns its ID. If the trip is held for Fleet review, the toll is held with it for review and is never posted as an orphan. If the trip is a phone-fix **Needs a look**, the toll stays **Waiting to send — waiting for the trip above**.

**Exits:** **Sent** with the fare recorded once; **Sent — your fleet will check it** if Fleet must check the closed week, car or feature; **Needs a look** only for a missing phone photo or a reused key with different content; **Cancelled** only before Save for that local trip, after the “This discards route, duration, and stops. It cannot be undone.” confirmation. Cancelling the phone timer does not delete a saved outbox trip.

### J4 Report a problem, update it, or scan service papers (fleet driver at a shop)

**Ways in:** My car kit → Report something else / item’s Report a problem; Service → Report a car problem; My reports → open a report → update; My car kit → Scan service papers; work order → Send the prices / Send the final bill / Add another page.

1. The driver fills the sheet or takes page photos. Each photo is compressed and stored when taken. A failed network read does not clear the photo or reset the sheet.
2. Save writes one report/update/paper item. If the report or paper was created offline, a later update/page is a child item and waits for the parent’s server ID.
3. **Signal lost mid-page:** the tile stays; the driver can retake/remove before Send. **App killed before Send:** the durable page draft resumes with the same capture ID.
4. **App killed at Save:** the item and its photos are atomic. A lost response on retry returns the first server object; the update/page cannot be inserted twice. A service paper whose first send reached the paper row but not its pages is repaired on retry, not left blank.
5. **Back online at a different station/shop:** the captured vehicle, work-order ID and paper pages are used. A new current car never absorbs the old work. If the report was closed or the week/custody changed, the server stores the item for Fleet review; the phone shows **Sent — your fleet will check it** and the old record is untouched.

**Exits:** **Sent** when the server stores the report/update/paper; **Sent — your fleet will check it** when it is held for Fleet review; **Needs a look** only if a photo is missing from this phone or the key was reused with different content; **Waiting to send** otherwise. **Fix what I paid** is not on this offline path: it says **Needs signal** because it changes who owes whom.

### J5 Opening and reading with no signal (any driver)

**Ways in:** tap the app icon; return from recent apps; phone restarts.

1. The saved owner opens the shell from the saved profile/car. The upper chrome and bottom tabs are usable. Home numbers or a saved-copy notice appear within the local-load time; no server spinner.
2. The driver opens Earnings, Trips, Expenses, Tolls to dispute, My Vehicle, Documents, My car kit, My reports, My service papers, Profile, Tax or Insurance. Each shows its own saved block with **Offline** and **Last updated …**. Filters/search run over the saved rows.
3. A refresh that fails leaves the copy; a real empty server answer stays empty; no failure is shown as `0`, “No trips” or “All clear”. A **Refresh earnings** button or **View all history** that needs a new read says **Needs signal**.
4. If the app has no saved copy, that block says so. If the driver has no saved profile, the app does not show setup or a sign-in attempt that cannot work; it says to open once with signal.
5. **Expired session:** the app shows **Sign in again to send. You can still save — your items stay on this phone.** The shell and every Group-1 Save still work; only sending stops. The queue is not deleted. Same user signs in again and sends; a different user sees none of it and leaves it locked for the first driver.

**Exits:** online and refreshed → **Last updated** changes to now and the Offline label clears. Still offline → the same saved copy stays. Signed out explicitly → read copies, drafts, preferences and memory are wiped; waiting and Needs-a-look work stays hidden and locked for that driver.

### 7.1 Interruption answer table

| Situation | What is kept | What the driver sees | What is never allowed |
|---|---|---|---|
| Signal drops at any step | Current draft, typed fields, photos, captured time; saved copy on other screens | **Offline** / **Slow signal — showing the saved copy**; form does not reset | A spinner that keeps going, or a form cleared by a failed refresh |
| App killed by Android after a photo | Photo in the durable draft and its draft record | **We saved your draft after the camera closed.**, then **Continue** | A blank form or a new capture ID |
| App killed during Save | Either the complete outbox item + photos, or the draft. The IndexedDB transaction is atomic | **Waiting to send** or the resume card | An item with missing photos, or a “saved” message before the commit |
| App killed after the server saved but before the reply | The item and its key remain in the outbox | **Waiting to send**, later **Sent** | A second fill/toll/trip/report because the reply was lost |
| Phone restarted | Owner, snapshots, outbox, blobs, drafts, active trip session, pending fare | The same shell and states | Needing a sign-in or losing the draft just because the phone restarted |
| Battery dies | Same as killed/restarted; timestamps are stored, not recalculated from wake time | Same as above | Replacing the captured time with the send time |
| Back online at a different station/place | Captured GPS, station, car, route end, occurred time | **Sent** or **Sent — your fleet will check it** | Using the new location or current car to change what was captured |
| Session expires mid-form | Draft, photos and outbox under the same owner; the form can still be saved | **Sign in again to send. You can still save — your items stay on this phone.** | Wiping on a timeout or a failed refresh; sending as another user |
| Submit twice | One item because the button is busy during the atomic save and one UUID is made once | One row, one **Sent** | Two items with different keys |
| Record changed online | Server truth; held for Fleet review; original online record untouched | **Sent — your fleet will check it** | Merging by guesswork or moving the item to another car/week |
| Very large list / old phone storage | Only the capped 8-week summary and fixed 40 MB local office | Older pages not downloaded; photo budget message when full | Filling the phone; deleting a waiting item to make room |
| Opens an expired or cancelled deep link / old toast | Goes to Home; no record loaded | No saved record shown; a plain “That record is no longer available.” | A blank screen or another driver’s record |

---

## 8. Data and server changes

This is a design for the builders. No database change, migration or settings change has been made by this plan.

### 8.1 New shared receipt: `fleet.driver_offline_receipts`

The columns, uniqueness, access and 90-day life are in 4.5. It is the one place that says “this phone’s item already arrived”. It holds only the IDs/result needed for replay, never the full note, photo, address, amount or phone content. `user_id` and `organization_id` are stored; access is service-role only. A receipt may be read only by the server handler that owns the operation.

Relationship with the real records: a receipt points by result IDs to the real row; it does not replace the row. The real row is the permanent truth. Deleting a receipt after 90 days does not delete the trip/fill/toll/report/paper.

### 8.2 Pending split intake: `fleet.fuel_split_intakes`

A split fill cannot create its cash and card rows until the server has read total and litres. The phone still needs somewhere on the server to say “this split was captured; the photos are here; wait for the reader”. That is a real intake record, not a receipt containing the whole payload.

| Column | Type / rule |
|---|---|
| `id` | uuid PK = the outbox/fill `captureId`; `fillGroupId` uses the same value |
| `organization_id`, `user_id`, `driver_id`, `vehicle_id` | NOT NULL; the captured driver/car/company, server-validated at capture |
| `captured_at` | timestamptz NOT NULL, from the phone |
| `odometer_file_url`, `pump_file_url` | text, the fixed-key private photos |
| `status` | text CHECK (`waiting_photo_read`, `needs_look`, `created`, `refused`) |
| `read_amount`, `read_liters` | numeric NULL, filled by the reader |
| `read_error` | text NULL, short plain reason |
| `created_transaction_id`, `created_fuel_entry_id` | text NULL, filled in the same transaction as the two rows |
| `created_at`, `updated_at`, `completed_at` | timestamptz |

Constraints: primary key `id`, unique `(user_id, id)`, indexes `(organization_id, status, created_at)`. Access: service-role only; driver sees its outcome through the existing fuel/expense list, not by reading the intake table. Life: once both real rows exist and the marker is set, the intake is `created` and kept with the fill; a refused/needs-look intake follows the existing phones-to-review life. The reader transaction is the only creator of the two halves: it reads the numbers, inserts the cash transaction and card fuel entry with the pre-made IDs and the split marker, and sets the intake to `created`, all in one transaction. A retry of the initial phone send reads this intake; it never creates the halves again. The local phone photos may be deleted when the intake is accepted; the server now has its own copy.

### 8.3 New durable kit check: `fleet.driver_kit_checks`

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | PK default `gen_random_uuid()` |
| `organization_id` | text | NOT NULL, FK organisation |
| `vehicle_id` | text | NOT NULL, FK vehicle; must be the driver’s vehicle at `checked_at` |
| `driver_id` | text | NOT NULL, the driver record |
| `user_id` | uuid | NOT NULL, sign-in user |
| `client_key` | uuid | NOT NULL, the outbox UUID |
| `handover_id` | text | NULL, links to `fleet.checkins` when this was the hand-over step |
| `checked_at` | timestamptz | NOT NULL, captured time, not arrival |
| `all_present` | boolean | NOT NULL |
| `missing_item_ids` | text[] | NOT NULL DEFAULT `{}`; only items on the vehicle’s kit |
| `note` | text | NULL, max 500 |
| `created_at` | timestamptz | NOT NULL default now() |

Constraints: `UNIQUE (user_id, client_key)` and `UNIQUE (organization_id, client_key)`; index `(organization_id, vehicle_id, checked_at desc)` and `(organization_id, driver_id, checked_at desc)`. `CHECK (all_present OR cardinality(missing_item_ids) > 0)` so a “No” cannot save with no item. Access: RLS on, no anon/authenticated table grants; driver reads own checks through the existing driver endpoint, server writes service role. Life: kept with the vehicle’s service history; it is a record, not an ephemeral cache. A kit check may create item reports in the same transaction; those reports keep their own lives.

### 8.4 Driver work held for Fleet review: `fleet.driver_work_review`

A business refusal must still be a stored item, not a lost error. Where the normal record can safely exist without posting money or moving a car/week (a pending fuel fill, a new report, a new paper), the server writes that normal row in a `needs_review` state with a `review_reason`. Where writing the normal row would post into a closed week, move the work to another car, touch a closed report, or use a turned-off module, the server writes a holding row in `fleet.driver_work_review`. That is the one shared review backing for the Fleet places named in 4.4.

| Column | Type / rule |
|---|---|
| `id` | uuid PK default `gen_random_uuid()` |
| `organization_id` | text NULL; captured fleet; null/independent goes to Roam Driver support review, never another fleet |
| `user_id`, `driver_id` | NOT NULL; captured driver |
| `client_item_id` | uuid NOT NULL; unique with `user_id` |
| `work_type` | text CHECK: `cash_toll`, `manual_trip`, `handover`, `kit_check`, `report_update` |
| `vehicle_id` | text NULL, captured car; never replaced with the current car |
| `captured_at` | timestamptz NOT NULL |
| `reason_code` | text: `CLOSED_WEEK`, `VEHICLE_NOT_YOURS_AT_CAPTURE`, `REPORT_CLOSED`, `MODULE_DISABLED` |
| `destination` | text: `toll_reconciliation`, `driver_work_review`; report update links to the existing report/request |
| `existing_record_type`, `existing_record_id` | text NULL; where the type’s normal record holds the item |
| `payload_json` | jsonb NOT NULL; the captured item, same fields and photo references, for Fleet to review |
| `status` | text CHECK (`needs_review`, `resolved`) |
| `resolution_action` | text NULL CHECK (`add_to_open_week`, `add_to_captured_car`, `add_anyway`, `dont_add`, `reopen_report`, `keep_closed`) |
| `resolution_reason` | text NULL; required for `dont_add`, `keep_closed`, and any action the server does not allow |
| `resolved_by`, `resolved_at` | uuid / timestamptz NULL |
| `result_record_type`, `result_record_id` | text NULL; the row that was posted or updated |
| `created_at`, `updated_at` | timestamptz |

Constraints: unique `(user_id, client_item_id)`; index `(organization_id, destination, status, captured_at)` and `(organization_id, driver_id, captured_at desc)`. Access: RLS on, service-role only for writes; Fleet staff read through a server route scoped to their organisation and permission. No driver table grant. Life: kept while `needs_review`; after resolution the row, its photos and the action history follow normal Fleet audit retention. Nothing is deleted by a “Don’t add” / “Keep closed” action. Photos stay in private storage via the existing file references. Fuel keeps its existing Review Queue record; reports/papers use their existing row with `review_state='needs_review'` and `review_reason` (new nullable columns) and may link here by record ID. No second money row is created.

**Fleet actions — SERVER.** Add an append-only `fleet.driver_work_review_actions` history (`id`, `review_id`, `action`, `reason`, `actor_user_id`, `idempotency_key uuid`, `result_record_type/id`, `created_at`; unique `(actor_user_id, idempotency_key)`; index `(review_id, created_at)`; service-role only). Fleet posts one action at `POST /fleet-core/driver-work-review/:id/actions` with an `Idempotency-Key` made per action. The server:

1. checks the review is still `needs_review` and the action is allowed for its reason; a repeated key returns the first result, while a repeated action with a new key returns a conflict and changes nothing;
2. for **Add to the open week**, posts the stored payload into the current open pay week, keeps the original captured date on the resulting row, adds the note naming the original week and actor, and leaves the closed week untouched;
3. for **Add to the car he used**, checks that captured car is in the acting company and posts to that car, never the driver’s current car; otherwise the choice is disabled/refused;
4. for **Add anyway**, applies the item despite the module off and records that this one item was overridden;
5. for **Reopen the report with this update**, reopens that one report and applies the stored update; for **Keep closed** or **Don’t add**, reads a required reason, posts nothing, and keeps the item, photos and reason in history;
6. records the actor, action, reason, time and result row in both the review row and the action history in the same transaction as the posted row. A lost reply repeats the same result. No Fleet action is queued offline.

The driver never gets a new screen: on his next online open the existing fuel/toll/trip/report/paper/hand-over list shows **Added** (optionally with the note) or **Not added — [plain reason]** / **Kept closed — [plain reason]**. The Fleet detail uses **Add to the open week**, **Add to the car he used**, **Add anyway**, **Reopen the report with this update**, **Don’t add** and **Keep closed** as written in 4.11. **Don’t add** / **Keep closed** open a reason sheet with a required note and a confirm button; nothing is deleted.

### 8.5 Changes to existing tables

| Table | Change | Backfill / safe steps |
|---|---|---|
| `fleet.inv_driver_report_update` | Add `client_key uuid NULL`, `client_item_id uuid NULL`; partial unique `(organization_id, report_id, client_key) WHERE client_key IS NOT NULL`. The server looks it up and returns the existing update/report. | Add nullable columns first; old rows stay null; no backfill. Add the constraint after checking no duplicates exist. Old code keeps working. |
| `fleet.maintenance_records` | Add `client_item_id uuid NULL`; unique `(organization_id, client_item_id) WHERE client_item_id IS NOT NULL`. Store the outbox UUID. | Nullable first; no backfill. Use the same key to make the maintenance request and draft work order atomic. |
| `fleet.trips` | Use the client-generated trip ID as the trip’s primary ID for queued trips; no new column is required because `id` is text. The receipt also stores it. | Existing IDs remain valid; new queued trips use the fixed ID. The old fuzzy signature remains only for old callers. |
| `fleet.checkins` | Use the client-generated stable check-in ID. Keep the existing text PK; no second row on replay. | Existing rows untouched. Add the receipt and an explicit duplicate check inside the transaction. |
| `fleet.service_papers` | No new key: `capture_id` unique is already the client key. On replay, if the paper exists without pages, repair the submitted pages. | No backfill. Wrap insert/page/link/enqueue in a transaction. |
| `fleet.service_paper_pages` | No new uniqueness: `(paper_id, page_no)` already exists. Add client-key handling at the route/handler. | Replaying the same page number returns the existing page. No backfill. |
| `fleet.driver_phone_outbox` / view | Add `driver_display_name text NULL`, `needs_look_count int NOT NULL DEFAULT 0` and `waiting_count int NOT NULL DEFAULT 0`; make `pending_count` the sum, keep the existing field for old Fleet readers. The report includes the driver and counts, never the payload. | Add columns with defaults; update the explicit view columns and function signature in a later compatible migration; old callers still report pending count and existing `driver_id`. Fleet’s phone-outbox card and chip show the driver name, device, counts and oldest item time, so the fleet can chase him after sign-out. |
| `fleet.inv_driver_report`, `fleet.maintenance_records`, `fleet.service_papers` | Add `review_state text NULL` and `review_reason text NULL` for the types that can safely keep an unposted row; link the item in `driver_work_review` when extra holding is needed. | Add nullable columns; old rows remain normal; no backfill. |

No existing data is rewritten, merged or deleted. Every change is add-first, nullable, with partial unique indexes for new keys only; old records without a key remain valid. No table is dropped.

### 8.6 Server behaviour by operation

| Operation | Server change (marked) | Idempotency / atomicity |
|---|---|---|
| **Fuel cash** `POST /transactions` | **SERVER:** accept the receipt/outbox key; return the existing fill for the same key/hash; do not return early without completing ledger/period effects; accept no total/litres as waiting for photo read. | Existing `captureId` dedupe + fixed photo key, now behind one receipt and a durable side-effect job. |
| **Fuel Gas Card** `POST /fuel-entries` | **SERVER:** same receipt; attach active card server-side as today; complete odometer/expense effects on replay. | Existing capture/ID check. |
| **Split fuel** `POST /fuel/split-fill` | **SERVER:** accept a pending split intent with no total/litres. Queue the reader; once numbers exist, create both rows + marker in one transaction. | Unique `fillGroupId`; no read-then-write marker. Receipt covers retry. |
| **Cash toll** `POST /toll/v2/driver-cash` | **SERVER:** receipt plus range/hash check; accept and validate captured vehicle/time. If the car was not the driver’s at capture, closed week or module off, store it in `driver_work_review` for Toll Reconciliation, make no charge/decision that posts money, and return accepted-for-review. | Existing `submission_id` → unique decision; keep replay response. |
| **Trip** `POST /trips` | **SERVER:** stable trip ID/header; create-once; transaction trip + canonical fare + pay-period only when it posts; if closed week/wrong car/module off, store it in `driver_work_review` and return accepted-for-review. A dependent cash toll is held with the reviewed trip and never posted as an orphan. Captured vehicle check. | Stop using the old fuzzy signature for queued writes. |
| **Weekly hand-over** `POST /check-ins` | **SERVER:** stable check-in/operation ID; accept photo with null odometer and queue reading; insert check-in + kit result + odometer projection + custody move atomically only when it posts; if closed week/wrong car/module off, store it in `driver_work_review` and return accepted-for-review. | Unique operation key and receipt. |
| **Kit check** `POST /inventory/driver/kit-check` | **SERVER:** persist `fleet.driver_kit_checks`; validate driver/vehicle; update `last_inspected_at` in same transaction; create item reports atomically. Business refusal goes to the Fleet review list without a false “all present”. | Unique client key; return existing check. |
| **Kit report create** `POST /inventory/driver/reports` | **SERVER:** accept the fixed key from queue; catch unique race; allocate report number atomically; accept real photo keys. If closed week/car-not-his/module off, keep a `needs_review` report for Driver reports. | Existing `(org, client_key)` unique + receipt. |
| **Report update** `POST /inventory/driver/reports/:id/updates` | **SERVER:** actually read/store the key; lookup before insert; transaction update row + report patch when open; return existing on replay. If the report is closed, keep it closed and store the update in `driver_work_review` for the report’s Updates needing review list; return accepted-for-review. | New partial unique + receipt. |
| **Service report create** `POST /maintenance-requests` | **SERVER:** accept key; unique on maintenance record; create maintenance record + draft work order in one transaction; captured vehicle check. Business refusal is stored as a `needs_review` request for Maintenance Hub → Requests. | New column + receipt. |
| **Service paper initial** `POST /service-papers` | **SERVER:** transaction paper + pages + work-order link + read queue; repair existing pageless paper on replay; use captured vehicle/time. If closed week/wrong car/module off, put it in `needs_review` for Papers to check. | Existing capture ID unique + receipt. |
| **Service paper add page** `POST /service-papers/:id/pages` | **SERVER:** idempotency key/client page key; duplicate page number returns existing; insert page/link once. | Existing `(paper_id,page_no)` + receipt. |
| **Upload** `/upload` | No new upload protocol. Keep fixed key for `captureId` + `photoKind`, private R2 storage, permission/organisation checks. | Overwrite same object; no second file for retry. |
| **Connection probe** | **SERVER:** add `GET /fleet-core/ping` returning 204 with no database read and no personal data. | No auth required so an expired session can be distinguished from no signal. |

All handlers return the existing one standard error shape for real technical errors. `VEHICLE_NOT_YOURS_AT_CAPTURE`, `CLOSED_WEEK`, `REPORT_CLOSED` and `MODULE_DISABLED` are **internal review reasons**, not driver-facing errors: the handler stores the item and returns 200 accepted-for-review with its review ID. `KEY_REUSED` is a phone-fix result (same key, different content). `AUTH_REQUIRED` starts the sign-in-again sending lock while saves continue. `VALIDATION_FAILED` for a known logged-work reason is also stored for review; only an unexpected contract error remains retryable and is logged for support.

### 8.7 Access, tenancy and retention

- The server always derives the user from the session, not from the payload. Organisation and vehicle come from the user/assignment; a payload ID is checked against the allowed set, never trusted as authority.
- Every read/write is scoped to the driver and organisation. A different driver cannot see a receipt, kit check, report, paper or saved copy. The receipt table is service-role only.
- Photos stay in the private bucket with the existing signed-link rules. Fixed keys are under the capture ID; no public URL is stored in the offline cache.
- The phone’s cached JSON is app-private and excluded from Android backup. Sign-out wipes read-only copies, unsaved drafts, preferences and memory but keeps waiting/Needs-a-look work and photos locked to the driver until the server confirms it arrived. Account deletion first sends every waiting/Needs-a-look item; if any cannot be sent, deletion is refused and nothing is deleted.
- Server receipts: 90 days. Kit checks: with the vehicle service history. Normal trips/fills/tolls/reports/papers keep their existing business retention. No real data was read or copied while writing this plan.

---

## 9. Privacy, safety and what the driver is told

### 9.1 Data map for the offline area

| Personal data | Why it is on the phone | Where it is kept | Who can see it | Third parties | Kept | Sign-out / account deletion | Export? |
|---|---|---|---|---|---|---|---|---|
| Name, email, phone, driver ID, status, rating, fleet, mode | Open the shell and show the right saved screen | IndexedDB `snapshots`, owner-scoped; saved-work payload is owner-locked | The driver; app support only through normal server access | None new | Age in 4.6; read copies wiped on sign-out | Copy yes; locked saved-work payload stays until sent | Covered by existing account export, not a new export |
| Earnings, settlement, tax, wallet/debt, cash amounts | Read-only saved copy | IndexedDB `snapshots`, max 8 MB total | The driver | None new | Ages in 4.6 | Yes | Existing export |
| Trip addresses, trip summaries, toll dispute status | Read-only saved copy | IndexedDB `snapshots`, no route/map | The driver | None new | 8 weeks / ages above | Yes | Existing export |
| Car plate, make/model/colour, mileage, kit item status, document status | Reference and read-only copy | IndexedDB `snapshots` / reference | The driver | None new | 30 days or reference refresh | Yes | Existing export |
| Photos: odometer, pump, receipt, toll, pages, report photos; GPS point and route | Prove the saved job; send later | IndexedDB `blobs` / `drafts` / active session | The driver; after send, Fleet through existing private storage | Existing photo reader/OCR provider only after upload, same as today | Waiting until confirmed; draft 7 days; active trip 24 h | Draft/active-trip photos yes on sign-out; saved-work photos stay hidden and locked until sent; account deletion only after sent | Existing export where applicable |
| Bank details, ID/licence number, DOB, gender, document images | **Not needed for offline use** | **Not stored in offline data** | — | — | — | — | Not applicable |
| Auth session/tokens | Sign in / background refresh | Supabase’s existing local session storage, not copied into our offline DB | The driver’s app | Supabase Auth | Existing session rules | Sign-out clears | Existing auth controls |
| Driver ID/name, device ID and outbox counts | Tell Fleet how many items wait for that driver’s phone and how to chase him, not what the items contain | `localStorage` device id / server `driver_phone_outbox` | Fleet staff through the existing server route | None new | Until install data cleared; counts current | Counts and driver remain on the server after sign-out so Fleet can chase; queue stays hidden/locked; read copies wiped | Not personal content |

No new third party is introduced. The offline store holds the same kinds of data the app already sends to Roam; it is not a new collection purpose.

### 9.2 Rules the builder must keep

1. **Least data on the phone.** No bank account, DOB, gender, licence number, ID number, document photo, profile photo, car photo or full GPS route history in the read-only copies. The profile shows what the driver needs; it does not turn the phone into a copy of the HR file.
2. **No secrets in logs.** Sentry/console/analytics must not receive queue payloads, names, phone numbers, emails, addresses, amounts, note text, document/image contents, tokens or full server bodies. Log the item type, opaque item UUID, state, stable error code and duration only. This includes `reportFuelStep`, sync errors and offline cache failures.
3. **No personal data in notification text or toast.** A toast names the item type (“Fuel”, “Toll”), not the plate/address/amount unless the driver is on that screen. Lock-screen notifications, if added later, use generic wording.
4. **Phone permissions.** Camera and location prompts keep the existing plain reason. The permission is asked when the driver starts the relevant task, not at launch. The local disclosure remains available offline; it does not grant a server write.
5. **Backups.** Android backup of the WebView store is off/excluded. The app-private store is protected by the phone’s app sandbox and device encryption; the plan does not claim app-level encryption it does not build. Signing out leaves saved work hidden under the driver’s lock; a lost phone is handled by the normal account deletion route only after its saved work has been sent.
6. **Audit trail.** The server receipt records user, time, operation, hash and result IDs; it is not editable by the driver. Sensitive account deletion, payout assignments and permission changes stay with their existing server audit. The offline queue is not a new audit authority.
7. **Data export and account deletion.** Existing export should include the outbox if the driver requests their data while items wait; at minimum the item list and photo references must be included. Account deletion first sends every waiting and Needs-a-look item. If any cannot be sent, deletion is refused with a plain reason and nothing is deleted. Only after all saved work has arrived may deletion clear the phone store and ask the server to delete/anonymise the same data it already does, including any receipt. No legal retention decision is made here; that remains with the owner’s existing policy.
8. **Store labels.** No new data type is collected or shared; local-only storage of photos/location/money is still the same data the app already collects. Recheck the Play Data safety form only to confirm the wording about on-device storage and backup; do not add a new third-party recipient.

### 9.3 Two privacy corrections to today’s code

- **Backup is on** (`android:allowBackup="true"`). That lets the OS include localStorage/IndexedDB in a backup. Making it false/restricted is part of the shared base, not a later nice-to-have.
- **Bank details currently appear in the Profile sheet.** They are not part of the job this plan saves and can be money-sensitive. They disappear from the offline copy; online they remain visible only when the driver opens the sheet with signal. *Request Change* remains a support message, never a queued write.

---

## 10. Calm screens: loading, slow signal, failure and accessibility

### 10.1 One set of states for every data block

Every block that shows saved data has **Ready**, **Loading with no previous copy**, **Empty (a true empty server answer)**, **Partly failed**, and **Failed**. The local store makes the common case different: a returning screen with a copy shows **Ready from saved copy** immediately; the background refresh is a small **Updating…** sign, never a full-page placeholder.

- **No previous copy, request in flight:** show the real header and a fixed-size placeholder for the block. Wait about 150 ms before showing it, and keep it at least about 300 ms so it does not flash. A placeholder says what is loading to a screen reader.
- **Request takes more than 3 seconds:** keep the placeholder, add **Still trying…** and a small progress line; do not add a second spinner. At 8 seconds the block stops and says **Needs signal** / **Try again**.
- **Saved copy appears immediately:** no skeleton on top of it. The old content stays until the new whole block is ready. No layout jump from an Offline banner: the label is in the existing header/status row, not inserted above the content.
- **Empty:** show the real empty words only when the server successfully returned an empty result. Otherwise show the failed/saved-copy state.
- **Partly failed:** only the failed block gets a small inline error. Home numbers can be old while custody refreshes; the page does not blank.
- **Toast and live region:** “Saved on this phone” and “Sent — your fleet will check it” are visible and announced politely; “Needs a look” is announced assertively only when the driver is on the waiting list. A haptic tick, if present, only accompanies the visible result.

### 10.2 Saving and online-only actions

- Group-1 Save is local first. The button goes busy immediately, is disabled until the one atomic write finishes, then shows **Saved on this phone**. It never waits for upload or OCR. A second tap during the busy moment does nothing; after the write the draft is gone and the same button cannot make a second item.
- A failed local write (quota, IndexedDB unavailable) leaves the form and photo in place, shows **Couldn’t save on this phone. Your photo is still here. Try again.**, and re-enables the button. It does not pretend it saved.
- Group-3 Save/Continue waits for the server only up to 8 seconds. While waiting the button is busy and cannot be tapped twice. On timeout: **Needs signal — nothing was changed. Your details are still here. Try again.** Focus stays on the message, not stolen to an unrelated field.
- No money action is shown as complete until the server says so. No optimistic cash settlement, payment, deletion, invite acceptance or account change.
- A group-2 refresh is never a modal. **Try again** re-runs only that block and recovers without a page reload.

### 10.3 Words that stay the same

The plan uses these exact words everywhere: **Offline**, **Slow signal — showing the saved copy**, **Last updated Today, 2:05 PM**, **No saved copy on this phone. Connect to see this.**, **This saved copy is too old. Connect to see the latest.**, **Waiting to send**, **Sent**, **Sent — your fleet will check it**, **Needs a look**, **Needs signal**, **Saved on this phone**, **Safe to close the app**, **We saved your draft after the camera closed.**

No screen says “sync failed” for no signal, “all clear” when a read failed, “0” when it could not load, or a raw SQL error. The existing Earnings message that tells a driver to run a SQL file is replaced by a plain support message and is not saved in any copy.

### 10.4 Screen readers, touch and motion

- Every status pill is text as well as colour; **Offline** and **Needs a look** are not colour-only.
- Saved-copy labels are in the reading order after the page title. `aria-busy` is on a block only while its first load is in flight; a background refresh says **Updating…** politely once, not on every tick.
- Placeholder shapes are hidden from the reading order; spinner/placeholder has a text label (“Loading trips”).
- Touch targets stay at least 44 px. No hover-only close/action. Focus is not moved by a background refresh; an error gets focus only when the driver just tapped the failed action.
- Motion: existing fades only, no layout-moving shimmer. With reduce-motion, no sweep; a still or gentle opacity is used. Haptics are rare and always paired with text.

---

## 11. Build order

Each item below is a small build with its own done tests. Nothing in P1 or Later starts until the P0 base is proven. A feature is not “done” because it is coded; its feature tests must pass.

### P0 — the base, the opening and fuel at the pump

1. **P0.1 — Phone store and the sign-out split wipe.** Create `roam_driver_offline_v1` (`outbox`, `blobs`, `snapshots`, `drafts`, `meta`), the atomic write API, owner/org keys, the 8 MB / 24 MB / 60-photo / 40 MB caps, the migration from the old queue/blobs, and sign-out that wipes read copies, unsaved drafts, active trip, preferences and memory but keeps waiting/Needs-a-look work and photos hidden and locked to that driver. Turn off Android backup of the WebView store. Test: old queue item + photo survives migration; app kill leaves no half item; sign-out keeps saved work and hides it from the next driver.
2. **P0.2 — Real signal state and limits.** Add probe, time budgets, `online/slow/offline`, the two-probe recovery and the one shared **Offline** label. Test: throttled 3 s response becomes Slow; two probe successes recover; a request ends in 8 s with a message.
3. **P0.3 — Local opening and sending lock.** Read local identity/profile/car/active ride first; remove the 2 s gate and server waits from the opening; move profile, fleet, car and active-ride refresh to the background. Show setup only on a successful “no profile”. Keep data on failed refresh; a real 401 stops sending and says **Sign in again to send. You can still save — your items stay on this phone.** while every Group-1 Save continues. Test: airplane-mode reopen, saving while locked, and same-driver unlock.
4. **P0.4 — One outbox and server receipts.** Add the receipt table, the Fleet-review receipt path and shared header; make one real operation (cash fuel) use the full receipt/retry path; build the single list with **Waiting to send / Sent / Sent — your fleet will check it / Needs a look (two phone-fix cases only)**, dependencies-ready fields, 1/5/15/60-minute + hourly retries and the status labels. Migrate the existing fuel/other action types into the new item shape without dropping fields.
5. **P0.5 — Fuel at the pump, all payment choices.** Move Cash, Gas Card and Gas Card + Cash to the phone-first flow; cache split entitlement, gas card, stations, last odometer and car; add the pending split intake and shared receipt on the server; make photo numbers appear later; use the saved station/captured location. Test all three offline, app-kill and retry cases.
6. **P0.6 — P0 field proof.** Run the P0 set on the local test copy, then one cheap Android phone with airplane mode and the camera. No P1 starts until a fuel fill logs at the pump with no signal and comes back once.

### P1 — the rest of Group 1, one feature at a time

1. **P1.1 — Cash toll.** Editable offline review without OCR; captured car/time; receipt/vehicle validation; the one dependency field for a waiting manual trip.
2. **P1.2 — Vehicle hand-over and kit check.** Cache eligibility; add the My Vehicle entry; save the photo without an odometer reading; durable kit check; new `fleet.driver_kit_checks`; atomic check-in + kit + custody; reader later.
3. **P1.3 — Manual trip and fare.** Make Home Start Trip use the outbox; stable trip ID; active route recovery; captured vehicle/time; ledger/period transaction; trip-before-toll dependency.
4. **P1.4 — Reports.** Queue service reports, real kit-report photos, stable update keys; server idempotency/transactions; closed-report/car-change/module-off work stored for Fleet review; child update for an offline-created report.
5. **P1.5 — Service papers.** Durable page draft; queued initial send; captured vehicle; atomic paper+pages; add-page idempotency; show local waiting rows even when the server list fails; closed week/wrong car/module-off goes to Papers to check. Keep fix-paid in Group 3.
6. **P1.6 — Group-3 “Needs signal” gate and local controls.** Put the 8-second gate in front of every Group-3 action, replace the fake empty/zero failure states, and keep theme/navigation/disclosure local. No Group-3 write is queued.
7. **P1.7 — P1 field proof.** One week of local test-copy journeys and a real Android phone for camera kill/restart on hand-over and trip. Only then start read copies.

### Later — Group 2 saved copies, one block at a time

1. **L1 — Home, Earnings, Fleet Settlement.** Save the summary totals, no page-of-rows arithmetic. Add **Offline / Last updated** and real empty/old-copy states.
2. **L2 — Trip history and Expense list.** Eight-week/100/200 row caps, local search/filter, no maps/routes, no cash-settlement actions.
3. **L3 — Toll disputes, My Vehicle and Profile documents.** Cached statuses and deadlines; read-only actions; no document photos; no unverified Background Check.
4. **L4 — Car kit, My reports, service papers and work-order status.** 14-day read copies; no photo files; opening My reports offline does not mark seen; queued local rows stay visible.
5. **L5 — Profile, Tax Center, Insurance, Fleet invites, Announcement and active ride snapshot.** Redacted profile, no bank/DOB; server currency in Tax; read-only invite/ride actions.
6. **L6 — Final pruning and field proof.** Exercise the 8 MB/24 MB/40 MB office on a low-storage phone; prove old copies drop whole and waiting items are never dropped. Re-run all P0/P1 tests after each Later block.

---

## 12. Done tests

The work is done only when every test below passes. **Local** means on the local test copy (port 5182) with fake accounts and fake data, using browser/network/IndexedDB controls and mocks; it must never use live data. **Android** means a real inexpensive Android phone with the app installed; **Both** means run the local version first and repeat the OS-level part on Android. Never reset or restart the shared test copy; if it is broken, stop and say so.

| # | Done test — the behaviour that must be true | Where |
|---|---|---|
| 1 | A returning signed-in driver with a saved profile opens the app with the network off, sees the shell in under 2 seconds, sees **Offline** and **Last updated Today, …**, and never sees `DriverLoadingScreen` or `DriverSetupFlow`. | Local + Android |
| 2 | A signed-in driver with no saved profile opens offline and sees **Needs signal — open once with signal to save your account on this phone**, not setup, not “0”, not an endless spinner. | Local |
| 3 | A genuinely new driver whose successful server answer is “no profile” reaches setup; the same driver with a timeout/500 sees the saved profile or the calm no-copy message, never setup. | Local (mock) |
| 4 | When the server really refuses the session, the app shows **Sign in again to send. You can still save — your items stay on this phone.** It keeps 2 waiting items and photos, a further Group-1 Save still succeeds under the same owner, sending waits, and after the same user signs in again both items send once with their original keys. | Local + Android |
| 5 | Signing in as a different driver on the same phone does not delete the first driver’s waiting or Needs-a-look items or photos, but shows none of his Home, car, money, queue or drafts and cannot send his work. When the first driver signs in again, the hidden work unlocks and sends with its original keys. | Local + Android |
| 6 | A 3-second response sets **Slow signal — showing the saved copy**, typed form values and photos stay, and Save still creates one local item without a spinner. | Local (throttle) |
| 7 | With the phone’s online event stuck “online” but requests failing, the app goes **Offline** after the probe failures and only returns online after two successful probes at least 5 seconds apart. | Local |
| 8 | A Group-3 action on a dead connection ends within 8 seconds with **Needs signal — nothing was changed**, keeps typed input, re-enables the button, and sends no write. The same action succeeds after signal returns. | Local + Android |
| 9 | Two quick taps on fuel Save, toll Save, check-in Save, trip Save, report Send and service-paper Send each produce exactly one outbox item and, after sync, exactly one server row. | Local |
| 10 | Killing the app between the photo and Save reopens the draft with the photo and **Continue**. Killing it during Save leaves either the whole waiting item + photos or the draft—never an item with a missing photo. | Both |
| 11 | The server stores an item but the reply is lost; on retry with the same key it returns the same trip/fill/toll/report/paper ID, and the database has one row and one ledger/toll effect. | Local + local DB checks; Android |
| 12 | Cash fuel and Gas Card fuel save with no signal, upload the fixed photos later, and appear once in Fleet; Gas Card without a known card ID still attaches the active card server-side. | Local + Android |
| 13 | Gas Card + Cash saves offline with a pump photo and no total/litres; the server accepts the pending intent, later reads the numbers, creates both halves atomically, and never creates a lone cash or card half. | Local + test DB |
| 14 | A cash toll is saved offline after a photo with a typed amount, without any OCR call; it sends later with the captured car/time and appears as one toll charge. A lost response does not create a second charge. | Local + Android |
| 15 | A fleet driver with a saved hand-over requirement still gets the modal offline; the photo saves with no odometer reading and the kit result; after sync there is one check-in, one kit check, one custody promotion, and the server later fills the reading or sends it to review. | Local + test DB; Android camera |
| 16 | With no kit list saved, the kit screen says **Needs signal to load your kit** and does not let a check save “all present”. With a saved list, a “No” check with 2 item IDs is stored as 2 missing IDs, not only a changed timestamp. | Local |
| 17 | Start Trip offline, kill the app, reopen, finish the trip and enter the fare: the timer/route end at the captured points, one trip is saved, and restarts do not reset the start time. A battery death after Complete leaves the fare draft. | Local + Android |
| 18 | A cash toll attached to a waiting manual trip waits for the trip. If the trip succeeds, the toll gets the trip’s server ID and sends. If the trip is held for Fleet review, the toll is held with it for review and never posted as an orphan. If the trip is a phone-fix **Needs a look**, the toll stays **Waiting to send — waiting for the trip above**. | Local + DB |
| 19 | A service report saved offline with a photo creates exactly one maintenance request and one draft work order after retry; a kit report creates one report; a lost reply and a reinstall/restart do not duplicate either. | Local + DB |
| 20 | A kit-report update that loses its reply is retried with the same key: one update row, one status/note/photo patch. A closed report stays closed; the update is stored for Fleet review, the phone shows **Sent — your fleet will check it**, and the existing report is unchanged. | Local + DB |
| 21 | A 3-page service paper with mileage and “I paid part” is saved offline, survives an app kill before Send, sends once, and leaves one paper with 3 page rows + 1 mileage row. A 3-page paper whose first attempt saved only the paper is repaired on retry, not left pageless. | Local + DB; Android camera |
| 22 | Add another page offline to a sent paper creates one page on retry, even with the same page number. If the car has changed online, the paper stays on the captured car and is stored for Fleet review; the phone shows **Sent — your fleet will check it**. It never silently moves to the current car. | Local + DB |
| 23 | After the driver saves at station A and returns online at station B, the fuel station claim, toll car/time, trip end and paper car are the facts from capture; no current GPS point overwrites them. | Local (mock) |
| 24 | A fuel fill/trip/toll/report created for a car that is reassigned before sync is not retargeted to the new car. If the car was not the driver’s at capture, the server stores the work for Fleet review, posts no money, and the phone shows **Sent — your fleet will check it**; the old record is untouched. | Local test copy |
| 25 | A trip/hand-over for a pay week closed before sync is never posted. The server stores it for Fleet review, the phone shows **Sent — your fleet will check it**, and the driver is not asked to reopen the week. A closed report gets a stored Fleet review follow-up and the report stays closed. | Local test copy |
| 26 | Sign Out with 2 waiting items shows **“They stay on this phone and will send the next time you sign in.”** Sign Out leaves both items and photos hidden under the first driver’s lock; it wipes read copies, unsaved drafts, active ride, navigation/theme and memory. A second driver sees none of it. The first driver signs in again, unlocks both and sends once. Fleet’s phone report shows the driver name, waiting count and oldest time. | Local + Android |
| 27 | On a storage-limited phone, the app stops accepting waiting photos at 60 photos / 24 MB with **Phone storage for waiting photos is full…**, keeps every waiting item and draft, and never fills the phone. Old read copies drop whole at 8 MB, oldest first. | Local (simulated) + Android low-storage |
| 28 | Updating the app over a database with waiting items and photos opens the same store, preserves all items/keys/photos and sends once; an unknown new item type is retained, not deleted. | Local migration + Android install upgrade |
| 29 | Every Group-2 screen has a saved copy/age/total check and shows **Offline**, the exact **Last updated …**, and no photo/bank/DOB/document image. A failed read never becomes `0`, “No trips”, “No reports yet” or “All clear”; a truly empty saved list does show its empty words. | Local (every screen) |
| 30 | At least one Group-3 control per category (sign-in, offer accept, chat send, cash settlement, mark toll sent, delete account) on a dead connection shows **Needs signal** and does not spin. Delete account with an unsent waiting or Needs-a-look item is refused with a plain reason and deletes nothing; after all items send, deletion proceeds. | Local + Android |
| 31 | With the app in airplane mode on a real phone: take photos with the camera, turn the phone off and on, reopen, finish the job, turn airplane mode off, and see **Sent** once in the app and once in Fleet. | Android |
| 32 | Android Auto Backup / device-transfer inspection shows no WebView offline database, photos, money or queue in a backup; a fresh install with signal starts at login and shows no old driver. | Android, file/inspection evidence only |
| 33 | Fleet opens a held item for a closed pay week and uses **Add to the open week**. It posts once into the current open week, the row keeps its original captured date and gains the late-item note, the closed week is unchanged, and a retried action with the same key does not post a second row. | Local test copy + DB checks |
| 34 | Fleet uses **Add to the car he used** for an in-company captured car and the item posts to that car, never the driver’s current car. For a car outside the company the choice is disabled with **That car is not in this company**; **Don’t add** requires a reason and keeps the item, photos and reason. | Local test copy + DB checks |
| 35 | For a turned-off feature, **Add anyway** applies that one item and records the override; **Don’t add** needs a reason. For a closed report, **Reopen the report with this update** reopens it and applies the update, while **Keep closed** needs a reason and changes nothing. Every choice keeps a complete history and nothing is deleted. | Local test copy + DB checks |
| 36 | Every Fleet review action requires signal, has its own retry key and records the actor and result once. After the action, the driver sees the outcome in his existing list on the next online open (**Added** or **Not added — [plain reason]** / **Kept closed — [plain reason]**); no new driver screen is added. | Local + DB checks |

Tests 1, 4, 6, 7, 8, 11, 12, 14, 15, 17, 21 and 31 need a real phone for at least their camera/OS stage; the rest can be run on the local test copy. Unit-level pure checks for key generation, key-reuse hash, dependency order, retry timers, 8 MB/24 MB caps and whole-block replacement are required alongside these UI/DB tests.

---

## 13. Findings and chosen fixes

Each finding has one chosen fix. This is the working list for the builder; it is not an invitation to choose another route.

| ID | Finding | Chosen fix |
|---|---|---|
| F-01 | The opening waits on the splash, profile, organisation and active ride, and hides the already-saved active-ride snapshot | Open from the saved owner/profile/car first; move all refresh after the shell; remove the 2 s returning-driver gate |
| F-02 | A failed profile request looks like “no profile” and shows new-driver setup | Only a successful server “no profile” shows setup; a failure keeps the saved profile or shows the no-copy message |
| F-03 | Any `getSession` error signs the driver out locally | Only an explicit sign-out or a real server session refusal changes the sign-in state; a timeout/failed refresh is offline, not sign-out. Real expiry locks sending only, keeps every Group-1 Save working under the same owner, and unlocks on the same driver’s sign-in. |
| F-04 | Weak signal is invisible because only `online/offline` events are used | Add a real probe and `online/slow/offline`, with 2 s probe / 4 s read / 8 s action / 60 s send limits |
| F-05 | Queue metadata and photos live in two separate stores and can split on an app kill | One IndexedDB DB and one atomic transaction for item + photos; save nothing as “saved” before commit |
| F-06 | Fuel Cash/Gas Card use a new ID on the online-to-offline fallback; split needs OCR and the server rejects missing total | Always queue-first with one ID from first tap; accept a pending split intent and let the reader create both halves atomically |
| F-07 | Cash toll cannot be saved offline because OCR is required before review | Editable offline review with a typed amount; OCR runs later and never overwrites typed fields |
| F-08 | The queue has no dependency order; a toll can send without its trip | Save a local parent reference and server-ID placeholder; topological send; child is held with a reviewed parent or waits behind a phone-fix parent, never an orphan |
| F-09 | Permanent refusals are retried hourly and look like ordinary waiting items | Network errors stay Waiting; real business refusals are stored for Fleet review and show **Sent — your fleet will check it**. **Needs a look** remains only for a missing phone photo or a reused key with different content. |
| F-10 | There is no single enforced stop-sending-twice key; update-report and several writes duplicate on retry | Add `fleet.driver_offline_receipts` and use one UUID per item; make update-report, trip, check-in, kit-check and maintenance-request actually dedupe; make the related writes atomic |
| F-11 | Sign-out currently leaves queue, photos, snapshots and drafts on a shared phone, and deleting them would lose saved work | Split sign-out: remove read copies, unsaved drafts, active trip, preferences and memory; keep waiting/Needs-a-look items and photos hidden and locked to that driver. Offer **Send them first** when online; the same driver unlocks later, another driver sees nothing. Fleet’s phone report includes the driver name and counts. |
| F-12 | The phone store is unbounded and `allowBackup` is on | Fixed 8 MB copy / 24 MB photo / 60 photo / 40 MB office, whole-block pruning, no deleting waiting work; disable/exclude Android backup |
| F-13 | Eligibility failure sets `needsCheckIn` false and suppresses the forced hand-over | Cache the requirement; a failed fetch does not clear it; add the My Vehicle hand-over entry; stable check-in ID |
| F-14 | The Home Start Trip path never queues, and retry makes a new trip ID; server relies on a fuzzy signature | Use the outbox from Home; generate one trip ID at start; create once on the server; keep the signature only for old callers |
| F-15 | Kit check discards its result and only changes `last_inspected_at` | Persist a durable `driver_kit_checks` row with all-present and missing IDs; atomic with `last_inspected_at` and item reports |
| F-16 | Update-report sends a stable key that the server ignores, duplicating rows | Add the key column/unique and lookup/return; transaction the update row + report patch |
| F-17 | New service reports have no idempotency, so retry duplicates the request and draft work order | Accept the receipt key, unique `client_item_id`, transaction the maintenance record and draft work order |
| F-18 | Kit report create is mostly safe but the client key is memory-only; the old photo “tick” sends no photo | Hold the client key in the outbox; make the photo a real compressed blob; catch unique races and return existing |
| F-19 | Service papers send `vehicleId: null`, hide queued rows on a failed list, and can be left pageless after a partial first attempt | Send captured vehicle, show local queued rows regardless of list failure, atomic paper+pages+link+enqueue, repair pages on replay, idempotent add-page |
| F-20 | Group-2 failure paths currently show zeros/empties: Tax catches to `[]`, toll disputes treat errors as disabled/empty, kit reports catch to `[]`, My service papers errors hide queued rows | Keep the saved block; no copy → **No saved copy…**; never show a failed read as an empty/zero truth; lift local queued rows above the server-read error |
| F-21 | Read copies would otherwise include too much: bank details, document/vehicle/profile photos, DOB, and a hard-coded “Background Check valid” | Redact the saved map; no photos/IDs; Background Check says **Needs signal**; bank details absent; no route/map cache |
| F-22 | Tax Center formats JMD amounts as US$; Earnings shows a SQL instruction on failure | Preserve the server currency code/symbol in the summary (no conversion) and replace raw technical errors with the calm saved-copy/no-copy message; never save the SQL text |
| F-23 | Android backup is on and no storage estimate/persist is requested | `allowBackup=false` + extraction rules; request persistent storage best-effort; keep the app’s own caps as the real guarantee |

### 13.1 Corrections to “what was already found” (not all findings; the brief’s own claims)

1. `ensureDriverSurface` is **not** a server call on every open once the driver’s metadata already says `surface: 'driver'`; `getSession` is **not** always a network call either. The opening is still too slow because of the profile/organisation/active-ride calls, the 2 s splash and the gate, not because every one of those two always hits the network.
2. “None of these waits are cached” is **not strictly true**: the active-ride snapshot is saved, but the shell gate ignores it until the server answers; the gas-card ID is also cached. The effect is still wrong, but the right fix is “open from the saved snapshot and stop gating on the call”, not “add a cache everywhere”.
3. The queue exists, but **not every listed type is usable offline**: Cash toll cannot reach review without OCR, split fuel cannot save without OCR, the Home Start Trip path never queues, check-in/kit check have no queue, and report update duplicates on the server. The queue is the base to extend, not a solved feature.
4. The “weekly” check-in is actually the **custody hand-over proof**; a failed eligibility request currently sets the requirement false. It needs caching, not a weekly timer.
5. There is **no new-dispute button** in Driver. The Group-3 action is sending the dispute in Uber and **Mark as sent** (which changes who bears the toll), not creating a dispute in Roam.
6. The 15-second Supabase client limit is real, but some flows have longer limits (15/30/45/90 s) and retries, so the worst case can be longer than one minute.

---

## 14. Out of scope

This section restates the cuts so nobody builds them by accident:

- No offline passenger dispatch, offer acceptance/decline, ride progress, PIN, chat, ride cash settlement, payment, payout, approval or refund.
- No offline sign-in, signup, password reset, account deletion, bank-detail change, fleet join/leave/accept/decline, server setting change or delete-account flow.
- No offline OCR. The photo waits; the reading does not.
- No offline maintenance/other expense entry (existing online-only form is untouched).
- No offline “fix what I paid”, “money received”, “it’s not in my account”, “at the shop” or other work-order money/state confirmation.
- No saving document/photos/vehicle/profile images or route history/map tiles as read-only copies.
- No background service that sends while the app is fully closed; no iOS-specific delivery in this plan.
