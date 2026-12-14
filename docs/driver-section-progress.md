# Driver section redesign: progress (14 Dec 2026)

**66 of 111 Stitch screens match** (checked side by side with each screen.png). Phone re-port with phone parts: **49 of 49** phone screens checked; tablet **8 of 8** checked; desktop re-checked, see below.
The full row-by-row list is in [driver-section-stitch-checklist.md](driver-section-stitch-checklist.md). That list is the truth.

- **Where it is:** copy `C:/Roam/goride-driver-redesign`, branch `driver-redesign`. Nothing is committed or live yet.
- **See it:** http://localhost:3002/drivers (sign in once on that port).
- **Checks:** all 1,535 tests pass. The type-error count is unchanged (203, the same number that was there before).

## Phone re-port with phone parts (14 Dec, after the owner's feedback)

The owner said the phone views looked like a squeezed desktop. Phone screens now use phone parts: bottom sheets, one main button with the rest behind ⋯, a filter button that opens a sheet, short summary cards, tap-to-open cards, no page numbers. Tablet and desktop are unchanged. Checked at iPhone 16 size (393 × 852).

**Done on phone (all 49 phone screens checked at iPhone 16 size)**
- **App bottom bar:** Dashboard, Drivers, Vehicles and More (More opens the full menu). This bar shows on every Fleet phone screen.
- **Drivers list:**
  - Drivers / Couriers switch at the top, then one main button (Add driver, or Invite courier on the Couriers tab), with the rest behind ⋯;
  - the four numbers are in one small card; the alerts card is removed everywhere;
  - search plus a filter sheet (status, tier, performance, follow-ups, can't take trips, saved views), with chips showing which filters are on;
  - short driver cards that open with a tap; Select mode has a bottom bar;
  - a "Show more" button replaces page numbers.
- **Assign car:** a tap on the car opens the sheet. Unassign is inside it. The in-app check replaces the browser pop-up.
- **Driver page:**
  - Back, then the week picker and one filter button (Platform and Time are in a sheet);
  - the ⋮ menu is a bottom sheet holding every action and the copy-ID buttons;
  - Add note moved into it.
- **Overview:** short cards. A tap or › opens the detail; the extra sentences sit behind ⓘ. The cash table fits the phone width.
- **Service quality:** short cards. Platform splits are one line ("Uber 83% · Roam 100%").
- **Activity:** the seven numbers are in one small card. Filters are in a sheet. Download is an icon. Rows are cleaner.
- **Financials:** Expenses, Settlement and Payout each show their three numbers as one card with rows.
- **Cash wallet:**
  - the weeks come first, then Collect cash and Pay driver;
  - on each week, the main button is full width and the rest sit two to a row.
- **Period earnings breakdown:** the footer is on one row.

**Second pass (the other 27):**
- Already right: list loading / failed / empty / no match; save view, the bulk Set inactive confirm, and saved views (now in the filter sheet); driver not found; the inactive and licence-expired header; invite driver and pending invites; settlement and payout detail; log cash; write off; add note; remove from fleet; check trips; update licence; and the "couldn't load" box with Try again on every tab.
- Changed: the document preview is now a bottom sheet on phone (Open in new tab above Close). The undo/delete confirms have no icon on phone and two equal buttons. The cash pop-up table fits the width. The breakdown footer is on one row.
- Not tried on screen: add driver steps 2 and 3 (they need a real licence photo), and pay driver (it can't be opened for the test driver). Both use the same bottom sheet and sticky buttons as step 1.
- Seen while checking: the test driver's licence picture doesn't load ("Couldn't load this document"). This is a file-storage problem, not the screen.

## Tablet pass (14 Dec, iPad Air 820 × 1180)

All 8 Stitch tablet screens were checked side by side. Tablets use the same calm frame as phones.

- **App frame (all Fleet screens under 1024px wide):**
  - a title bar with ☰, plus the floating bottom bar (Dashboard, Drivers, Vehicles, More);
  - the full menu opens from More or ☰;
  - the desktop top menu was cut off at this size ("Ve…"). It and the dark status strip now show from 1024px up only.
- **Drivers list:**
  - the four numbers are one small card in a row, instead of four big tiles;
  - each row shows only ⋯ (tapping the row opens the driver; every action is in ⋯);
  - the money/trips line under each name is removed, as on phone (desktop keeps those columns).
- **Activity:** the 7 number tiles sit 4 across, as in Stitch, so none is left alone on its own row.
- **Cash wallet:** each week's main button (Log cash or Pay driver) sits on the right, with the rest on the left, as in Stitch.
- **Profile documents:** no separate Type column. The type sits under the document name, as in Stitch.
- **Already matching:** the driver page header and toolbar, Overview, Service quality, Financials (Settlement table) and the Cash wallet totals. Pop-ups show as centred cards on tablet, as in Stitch's web file.

## Desktop pass (14 Dec, 1440 × 900)

Checked side by side with Stitch's desktop screens: the list, the driver header and toolbar, Overview, Activity, Service quality, Financials, Cash wallet and Profile.

- **Activity:** "Download list" now sits at the right end of the filter row, as in Stitch. It was on a row of its own. Tablet keeps it under the filters.
- **Cash wallet:** on desktop, each week's main button stays next to Details, as in Stitch. Only tablet moves it to the right.
- **Everything else already matched.** The list keeps the 4 number tiles and the eye / note / ⋯ row buttons, as in Stitch. The "needs you" card stays removed, as you asked.
- **App frame:** the desktop top menu and dark status strip stay as they are. Stitch shows a left side menu instead. That is the whole-app frame, not the Driver section, so it was left for the Fleet new-look work.

## Fixed this round

**Phone**
- Financials and Cash Wallet tiles: the amount now sits beside its label, as in Stitch. On tablet it stays underneath.
- Service Quality: the number sits on the card title line. A duplicate "86% of trips completed" line is gone.
- Profile: "Update licence" is a full-width button on phone and tablet.
- Tab rows: the chosen tab scrolls into view (before, "Payout" or "Profile" could sit off the right edge).
- Payments log:
  - no more inner scroll box: the newest 12 weeks show first, with a "Show older weeks" button;
  - the week headings wrap tidily.

**Pop-ups**
- Wider, to Stitch size: Check trips, Document preview, Settlement detail and Payout detail.
- One calendar icon instead of two in the date boxes of Update licence, Log cash, Pay driver and Write off.
- A licence photo that won't load shows a placeholder, not a broken image.

**Tablet**
- Profile: the Home and Licence cards sit side by side.
- Overview: the cards are in Stitch's 2-column layout.
- Drivers list: the Driver column no longer gets squeezed.
- Cash Wallet: the side cards sit under the weeks.

**Earlier the same day**
- Acceptance read as 0.001 turned active drivers into "Needs attention". Fixed: Kenny now shows Active.
- Drivers list:
  - "Some numbers didn't load — Try again" line when part of the data fails;
  - round loading avatars.
- Cash Wallet:
  - weeks with no cash say "Nothing to collect yet" instead of loading forever;
  - neutral "No cash yet" chip;
  - the newest week in the Payments log opens by itself.
- Reconciliation opens on "This week".
- Notes: "Assign to" is a people picker, not an ID box.
- Driver pop-ups have Stitch's blurred background.

## Known problems not fixed

- **Total trips disagree.** The driver page shows 2,999 (saved pay weeks). The Drivers list shows 4,230 (it also counts cancelled trips). The fix is on the server (`_fleet-server/drivers_roster.ts`), so it is not done.
- ~~Overview and Cash Wallet have no "couldn't load" state.~~ Checked 14 Dec: both show the "couldn't load" box with Try again (DriverDetailTabs loadErrors).
- **Acceptance and offers numbers** aren't in the imported data, so those cards show "—".
- **Pay driver** matches Stitch in the code but couldn't be opened on screen. Kenny has no week where money is owed.

## Still to compare (45)

**Web (14)**
- activity: failed / partly failed / not recorded
- add driver: step 1 check the details, step 2 details, step 3 proof of address and home
- assign car
- loading / failed / empty states: cash wallet, financials, overview
- driver header: inactive and licence-expired variants
- financials settlement (tablet): fix built, not yet re-checked
- pay driver: steps 1 and 2
- undo and delete confirms
- shared states reference sheet (reference only)

**Phone (31)**
- Drivers list: loading, failed, empty fleet and no match, saved views menu, save view, bulk select with set inactive
- Driver page:
  - header inactive / licence expired
  - driver not found
  - cash wallet settlements
  - loading / failed / empty for overview, financials, cash wallet and activity
- Sheets and pop-ups:
  - add driver steps 1–3, assign car, invite driver, pending invites
  - cash collected detail, cash detail, period earnings breakdown, how this is worked out
  - settlement detail, payout detail, settlement week picker
  - pay driver steps 1 and 2, write off cash
  - remove from fleet, undo and delete confirms, document preview
- shared states reference sheet (reference only)

## After all screens match

Only when the owner says so: save to GitHub, run a code review, put it live, then update the main folder.

## 14 Dec — follow-ups ("do all of it")

1. **Couriers list** in the new look: cards on phone, table on tablet/desktop, loading / couldn't load / empty / no match states. Drivers/Couriers switch now shows which side is picked.
2. **Total trips** now means completed trips on both the list and the driver page (Kenny: 3,529 completed; the list said 4,230 because it counted 697 cancelled + 4 processing). Server file `_fleet-server/drivers_roster.ts` changed; **fleet-core deployed 14 Dec (owner yes) from this branch with latest main merged — deployed but NOT on main**. List and driver page both show 3,529.
3. **Licence picture:** the files were lost in the August bulk import (they never reached the new file store; see `docs/cloudflare-r2-storage-migration-audit.md` "Dead links"). Can't be recovered. The pop-up now says "This picture is missing" with **Upload again** (opens Update licence).
4. **Pay driver:** greyed out correctly when the fleet owes nothing (Kenny holds J$5,800 cash). Added a line saying why.
5. **Desktop left menu** (Stitch frame): floating left menu from the same menu list on 1024px+; top bar keeps only alerts, theme, account and fleet name. Ctrl+B can't hide it. Phone/tablet drawer unchanged.
6. **Code review:** 4 findings, 2 fixed (Ctrl+B, fleet name); skipped: today's trips still counts cancelled (needs a DB function change), PDF missing-file state (pre-existing).

Checks: tsc 203 (unchanged), vitest 12 files / 41 tests pass, build OK. Branch `driver-redesign` has latest main merged; commits are local only.
