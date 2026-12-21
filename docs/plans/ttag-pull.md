# Pull from T-Tag: plan

Rev 1, 20 Dec 2026. Written by Claude after a live look at the T-Tag website (owner signed in) and a second opinion from DSH. Plan only; nothing built.

## 1. Goal

A fleet presses **Pull from T-Tag** on Tag Inventory once a week, signs in to T-Tag, and every toll, top-up and balance for its Roam tags lands in Roam Fleet with nothing typed or uploaded.

- **Who:** fleet owners and managers on Roam Fleet (roamfleet.co), on a computer.
- **Problem it removes:** today tolls come from a tag CSV someone must download in time. Weeks go missing or half-filled (30 Nov 2026 had nothing), and week recon can't be trusted.
- **Success signals:** (1) weeks closed with a complete T-Tag record; (2) the time from the start of a pull to the summary for a normal week is under 2 minutes.

## 2. Today

- **The T-Tag website** is `https://atopup.h2k-jio.com`, run by JIO for TransJamaican Highway. It's plain server-built pages (Laravel + jQuery) with no data API. TransJam was phoned and offers no fleet export, no API and no feed.
  - **Sign-in** has a Google reCAPTCHA tick box, and the site logs out when idle.
  - **`/etc-tag`** lists every tag on the account: name, status, **balance**, "last updated" and the product account number.
  - **Passage History** is at `/transaction-history?trp=2&page=N&pno=<encrypted tag id>&date=YYYY-MM-DD`. With no date it shows about 10 days. With a date it still returns old tolls (30 Nov, 5 Oct and 17 Aug 2026 were checked). Each row has plaza, lane, tag, date and time, and amount (shown as `JMD -390.00`). There is **no transaction ID**.
  - **"My T tag Transactions"** (`/transaction-history-mytag`) lists top-ups with a transaction ID and a status (Success/Failure).
  - The encrypted tag id (`pno`) is the value of each option in the tag picker on the history page. It changes on each page load, so it must be read fresh every pull.
- **Roam today:**
  - [TagInventory.tsx](../../apps/fleet/src/pages/TagInventory.tsx) handles the list, search, add, import and retire. On phones its actions sit in a More sheet.
  - [tagStatement.ts](../../packages/toll-core/src/v2/adapters/tagStatement.ts) reads the tag CSV:
    - toll key `tag:<tag>|<plaza>|<lane>|<minute>|<amount>#n`, with a repeat number for genuine repeat taps
    - **a positive amount is treated as a top-up**
    - top-up key `tagtopup:<tag>|<minute>|<amount>#n`
  - The import core ([toll_v2_import_core.sql](../../supabase/migrations/20261113001948_toll_v2_import_core.sql)) and [toll_v2_import_controller.ts](../../supabase/functions/_fleet-server/toll_v2_import_controller.ts) already de-duplicate, review cross-source duplicates, set late rows aside (`after_seal`) and match tolls to trips.
  - [ReconTagAccountStep.tsx](../../apps/fleet/src/components/fleet-financials/recon/ReconTagAccountStep.tsx) already works out opening + top-ups − usage = closing, and shows the difference.
  - `TollTag.providerBalance` and `providerBalanceDate` ([vehicle.ts](../../packages/types/src/vehicle.ts)) already hold a typed-in "balance from the provider".
  - **Toll weeks** start Monday 00:00 Jamaica (`ledger.jamaica_week_start`). The driver work week starts Monday 04:00 (`WEEK_START_HOUR_JAMAICA`).
  - **Roles:** fleet_owner, fleet_manager, fleet_accountant, fleet_viewer ([permissions.ts](../../packages/auth-client/src/permissions.ts)). `fleet_admin` is Roam staff, not a customer role.
  - Fleet Admin toll settings live in [toll_platform_admin_routes.ts](../../supabase/functions/_fleet-server/toll_platform_admin_routes.ts).

## 3. The chosen way: a Roam browser extension

**The call:** a small Roam extension for Chrome and Edge does the reading inside the fleet's own browser. It replaces the earlier idea of a hosted browser with a saved password.

- **Why the hosted browser was dropped:**
  - The saved password would have to be unlocked and typed into a third party's browser.
  - Hosted browser services record sessions, and they solve CAPTCHAs by default, which breaks the rule that a person ticks the box.
  - Toll times and places are personal data, and sending them through a foreign service adds a cross-border step under Jamaica's Data Protection Act 2020.
  - It costs money per browser-hour.
  - It runs from a data-centre address, which is more likely to be blocked.
- **The owner's wish not to type the password every week is still met.** Chrome and Edge already offer to remember the T-Tag password, so the fleet just ticks the robot box. **Roam never sees, stores or wipes a T-Tag password,** so the 30-day wipe isn't needed.
- **Less risk of being blocked:** the pages are read from the fleet's own computer and internet, with its own normal sign-in, a few pages at a time.
- **Trade-off:** desktop Chrome or Edge only. On a phone the button explains this (see Screen 7).

## 4. Users and permissions

| Who | Can |
|---|---|
| fleet_owner | Pull, see results, change nothing else |
| fleet_manager | Pull, see results (already has toll management) |
| fleet_accountant, fleet_viewer | See "Pulled up to …", balances and past pull results; no Pull button |
| Roam staff in Fleet Admin (roamfleet.co/admin) | Turn the feature on/off for everyone, set the limits and the weekly opening time, see the pull log for all fleets |
| Drivers | Nothing |

- A pull only ever reads tags that belong to the signed-in fleet and are **active in Roam**.
- Rows are saved only to that fleet.

## 5. Screens

Stitch drawings are needed for Screens 1–8 (desktop + phone, no tablet), made with ui-designer before any build. Existing parts of Tag Inventory (Alert settings, the 5 count cards, the list, Export CSV, Import tags, Add tag, row actions) **stay as they are**.

### Screen 1: Tag Inventory, desktop (changed)

- **New button "Pull from T-Tag"** next to Import tags, in the same secondary style. Add tag stays the only primary button.
  - It's hidden for accountant and viewer.
  - It's greyed out, with the reason under it, when a limit is hit ("Next pull available at 2:40 PM"), when a pull is already running for this fleet ("Pull running, started by Dee at 6:12 AM"), or when the feature is switched off ("T-Tag pulls are paused").
- **New status strip** under the page heading. It shows one line plus an (i) tip:
  - "T-Tag pulled up to Sun 14 Dec. **Last week is ready to pull.**" From Monday 6:00 AM until last week is pulled.
  - "T-Tag pulled up to Sun 21 Dec." When up to date.
  - "Never pulled from T-Tag." Before the first pull.
  - (i) tip: "Roam reads your tolls, top-ups and balance from your T-Tag account. Only tags added here are read."
- **Inventory list, two new columns:**
  - **T-Tag balance**, e.g. "J$2,179 · 20 Dec 11:41". "—" if never pulled.
  - **Pulled up to**, e.g. "Sun 14 Dec". "—" if never.
  - The Export CSV file gets both columns too.
- **Low balance and Unknown balance cards:** a tag with a T-Tag balance no longer counts as "Unknown". Low balance compares the T-Tag balance to the alert amount when the T-Tag balance is newer than the last ledger change.
- **States:**
  - **Loading:** strip shows a grey bar.
  - **Error loading status:** strip says "Couldn't load T-Tag status" with a **Try again** button.
  - **No T-Tag tags in Roam:** the Pull button is greyed out with "Add a T-Tag tag first."

### Screen 2: "Get the Roam extension" (first time, in-app overlay)

Shown when Pull is pressed and the extension isn't found.

- Text: "To read your T-Tag account, add the free Roam extension to Chrome or Edge. Your T-Tag password stays in your browser; Roam never sees it."
- **Add to Chrome** (primary) opens the Chrome Web Store listing in a new tab.
- **I've added it** checks again. If found, it goes to Screen 3. If not: "Still not found. Refresh this page after adding it."
- **Close.**
- Other browsers (Safari, Firefox): text says "Use Chrome or Edge on a computer for this." Only Close is shown.

### Screen 3: Pull in progress (in-app overlay on Tag Inventory)

Shown on the Roam tab while the pull runs. It shows three steps with ticks:

1. "Sign in to T-Tag in the tab we opened." This has a **Open T-Tag again** button in case they closed it. The extension opens `https://atopup.h2k-jio.com/sign-in` in a new tab (a normal browser tab, not a pop-up window).
2. "Reading your tags": "5179KZ: day 3 of 8". This has a progress bar.
3. "Saving to Roam."

Buttons and limits:
- **Cancel** (secondary) stops reading. Rows already saved stay saved, and finished days stay finished.
- If nobody signs in within **10 minutes**, it stops with "Pull stopped: T-Tag sign-in wasn't finished." This counts as a clean failure (see Rules).
- Phone: not reachable (Screen 7).

### Screen 4: On the T-Tag tab (shown by the extension)

- A slim Roam bar at the top of the T-Tag page:
  - **Before sign-in:** "Roam is waiting for you to sign in."
  - **During the pull:** "Roam is reading 5179KZ… please keep this tab open."
  - **When done:** "Done. You can close this tab." The extension then brings the Roam tab back to the front.
- The bar has a **Stop** button (same as Cancel).
- The extension never clicks anything on T-Tag, never fills the password and never ticks the box.

### Screen 5: Pull summary (in-app overlay, then the strip updates)

- **One block per tag pulled:** "5179KZ (••••6450): 23 new tolls · 1 top-up · 4 already in Roam · balance J$2,179." If T-Tag shows a tag name, it's added, e.g. "(Toyota Roomy)".
- **"On your T-Tag account but not in Roam"**: e.g. "••••6430, Toyota CHR 2018". Each has an **Add** button, which opens the existing Add tag form filled with provider T-Tag and the tag number. Nothing is read for these tags.
- **"In Roam but not on this T-Tag account"**: e.g. "••••1234". The note reads "Signed in to a different T-Tag account? Pull again with that account."
- **Days not finished** (when it stopped early): "Not finished: 15–16 Dec. Pull again to finish." The days that were finished are kept.
- **Late tolls:** "2 tolls belong to weeks already closed. They're waiting in week recon." This links to that week.
- **Buttons:**
  - **Go to week recon** (primary): opens the week just pulled.
  - **Done** closes the overlay.
- **Empty pull:** "No new tolls since Sun 14 Dec. Balance J$2,179." Shown with Done only.

### Screen 6: Pull problems (same overlay, error state)

Each problem has a plain message and one next step:

| Problem | Message | Button |
|---|---|---|
| T-Tag pages look different from expected | "T-Tag has changed its website, so Roam can't read it right now. Use Import tags / statement CSV for now." | Close |
| Signed out partway | "T-Tag signed you out. Finished days are saved." | Pull again |
| T-Tag not answering | "T-Tag isn't answering. Try again later." | Close |
| Extension too old | "Update the Roam extension to keep pulling." | Update (opens the store) |
| Feature paused by Roam | "T-Tag pulls are paused right now." | Close |
| Over a limit | "You've used today's 3 pulls. Next pull: tomorrow 12:00 AM." | Close |

### Screen 7: Phone (Tag Inventory phone layout)

- **⋯ (More sheet) → Pull from T-Tag** opens a bottom sheet:
  - "Pulling from T-Tag needs Chrome or Edge on a computer."
  - Then the same status line as Screen 1 and each tag's balance and pulled-up-to date.
  - One button: **OK**.
- The phone tag cards show "T-Tag J$2,179 · pulled up to Sun 14 Dec".

### Screen 8: Week recon, Tag account step (changed)

- **Line above the step:** "T-Tag pulled up to Sun 14 Dec." When the week isn't fully pulled yet, a **Pull from T-Tag** button opens the same overlay (Screens 2–6) over recon.
- **Closing balance:** uses the newest T-Tag balance taken **at or after the week's end**, shown as "T-Tag says J$2,179 (20 Dec 11:41)".
  - If there is none, the closing stays as typed today.
  - The step's own sums and difference are unchanged.

### Screen 9: Fleet Admin (roamfleet.co/admin), toll settings (changed)

A new card, **T-Tag pulls**:

- **On / off** switch for every fleet.
- **Weekly pull opens:** day + time, default Monday 06:00 Jamaica.
- **Limits per fleet:**
  - gap between pulls: 60 min
  - per day: 3
  - per week: 10
  - per month: 25
  - pages per pull: 120
- **Limits across all fleets:**
  - pull starts per hour: 10
  - running at once: 3
- **Earliest extension version allowed.**
- **Save:** it's checked (all numbers whole and above 0; per-day ≤ per-week ≤ per-month) and written to the existing admin audit trail.
- **Pull log:** the last 100 pulls across fleets, showing fleet, who, started, finished, result, pages, new rows. It's paged.

## 6. Rules

1. **Only Roam tags.** A pull reads only active T-Tag tags in this fleet's Roam inventory, matched by tag number (the T-Tag "Product A/C No"). Other tags on the account are listed (Screen 5), never read.
2. **A person always signs in.** Roam and the extension never type, store or send the T-Tag password, never tick or solve the robot box, and never keep T-Tag cookies. The fleet's own browser may remember the password; that is the browser's feature, not Roam's.
3. **What is read, per tag:**
   - the `/etc-tag` balance and "last updated"
   - Passage History **for each day that isn't finished yet**, following every page of that day
   - "My T tag Transactions" top-ups (Success only; Failure rows are skipped)
4. **Which days.**
   - **First pull:** from the day after the newest toll already in Roam for that tag, or 30 days back if none, up to yesterday.
   - **Later pulls:** every day not finished yet, up to yesterday, **plus a 2-day overlap** re-read so late-posted tolls are caught. Duplicates are dropped by the key in Rule 7.
   - **Today is never marked finished.**
5. **A finished day** is one whose passage pages were all read while signed in (the page had the expected table headings and the pager reached its last page), and whose rows were saved by Roam. "Pulled up to" = the last day finished for **every** tag in the pull, with no gaps before it.
6. **Size of a pull.** At most the Fleet Admin page cap (default 120 pages) per pull. A longer backfill stops at the cap with "Not finished" days and continues on the next pull.
7. **Same key as the CSV.** Each toll gets `tag:<tag>|<plaza>|<lane>|<minute>|<amount>#n` and each top-up `tagtopup:<tag>|<minute>|<amount>#n`, built by the **same code** as the CSV reader. The existing per-source unique key was not enough across `tag_statement` and `ttag_portal`, so a tag-source unique index on `(organization_id, source_ref)` (where source is either tag source) and a cross-source lookup make a later CSV upload of the same week add nothing. The existing duplicate review handles anything odd. Each row is marked toll or top-up by the page it came from, never by the sign of the amount.
8. **Week.**
   - A toll belongs to the week of its own time, using the existing toll week (Monday 00:00 Jamaica, `ledger.jamaica_week_start`).
   - Matching a toll to a trip links them but does not move the toll's week (same as CSV today).
   - Tolls in a closed week go to the existing `after_seal` late list, never into the closed totals.
9. **Weekly opening time.** From Monday 06:00 Jamaica (Fleet Admin setting), the strip says last week is ready to pull. Pulls are allowed at any time within limits; 6:00 AM only drives the reminder. Six AM is after both the toll week end (Mon 00:00) and the driver work week end (Mon 04:00), with 2 hours spare for platforms ending around 4:30.
10. **Balance.** The T-Tag balance is saved as a dated snapshot ("T-Tag says") in the existing `providerBalance` / `providerBalanceDate`. It is never written as a money movement.
11. **Limits** (all from Fleet Admin):
    - One pull running per fleet at a time.
    - Per fleet: 60 min gap, 3 per day, 10 per week, 25 per month (Jamaica days; weeks start Monday 00:00).
    - Across all fleets: 10 starts per hour, 3 running at once.
    - **Every start counts** towards the gap and the all-fleets limits.
    - A pull that fails **without saving anything** because of T-Tag (site down, changed, signed out before any day finished, sign-in not done in 10 min) gives back its day/week/month count **once per day per fleet**.
    - Cancel by the person counts as used.
12. **Politeness.** One page at a time, at least 1.5 seconds between pages. Stop at the first unexpected page.
13. **Stop switch.** If Fleet Admin switches pulls off, running pulls stop after the current page and new ones can't start.
14. **Release.** When built and checked, on for every fleet (app pack rule), with the Fleet Admin switch as the off button.

## 7. Data

All in the fleet schema, with access rules so each fleet sees only its own rows.

- **`ttag_pull_runs`** (new): id, organization_id, started_by (user), started_at, finished_at, status (`waiting_sign_in` | `reading` | `done` | `stopped` | `failed`), stop_reason (fixed list: `cancelled`, `sign_in_timeout`, `site_changed`, `signed_out`, `site_down`, `page_cap`, `paused`, `idle_timeout`, `ticket_expired`), pages_read, tolls_new, topups_new, duplicates, quota_refunded (yes/no), extension_version. The 15-minute idle close uses `idle_timeout`; a 30-minute ticket expiry uses `ticket_expired`.
  - Index: (organization_id, started_at desc).
- **`ttag_pull_days`** (new): organization_id, toll_tag_id, day (date, Jamaica), finished_at, run_id, rows_seen.
  - Unique (toll_tag_id, day).
  - "Pulled up to" is read from here.
- **`toll_tags`** (existing): write `providerBalance` + `providerBalanceDate` from the pull. No new column.
- **Fleet Admin settings** live in the new one-row `toll.ttag_pull_settings` table (there is no existing singleton toll settings store): on/off, weekly open day + time, the limit numbers, and earliest extension version.
- **Tolls and top-ups** go into the existing toll v2 import tables through the import core, with source `ttag_portal` and the shared keys from Rule 7. No new toll table.
- **Plaza names** use the existing plaza name lookup. An unknown plaza becomes a "Plaza not known" problem in the summary, exactly as in the CSV import.
- No backfill: nothing old needs changing.
- New `fleet.*` columns or tables that are exposed through explicit-column views must be added to those views.

## 8. Server

All in the existing fleet server (`supabase/functions/_fleet-server`), next to the toll import routes. Each call checks sign-in, fleet membership and role (owner or manager for writes).

1. **Start pull.**
   - Checks: feature on; extension version allowed; every limit in Rule 11 (in the database, so it works across server copies); no running pull for this fleet.
   - Creates a run.
   - Returns: run id, a **pull ticket** (random, single-use per run, valid 30 minutes, tied to this fleet, run and tag list), and per tag: tag number + the days to read.
   - Over a limit: `429` with the time of the next allowed pull.
2. **Save rows** (called by the extension, many times per run).
   - Authorised **only** by the pull ticket (the extension never holds the person's Roam sign-in).
   - Takes one finished day of one tag (or the balance/top-ups block) at a time, at most 200 rows.
   - Checks: ticket valid and not expired; tag in the ticket's list; day in the ticket's range; amounts between J$1 and J$10,000; times within that day.
   - Builds keys with the shared code and sends rows through the existing import core. Marks the day finished. Same call repeated = no change.
3. **Finish / stop pull.** Records the status and reason, applies the quota give-back rule, and returns the summary for Screen 5. A run with no call for 15 minutes is closed by the server as `stopped` with `stop_reason = idle_timeout`; a run whose 30-minute ticket expires is closed as `stopped` with `stop_reason = ticket_expired`.
4. **Pull status** (for Screen 1, 7 and 8): pulled-up-to per tag and for the fleet, the last run, whether last week is ready, the next allowed pull time, and the button state. Totals come from the server.
5. **Fleet Admin:** read/save settings (staff only, audit trail) and read the paged pull log.

**The extension** (new, `apps/ttag-extension`, Chrome Manifest V3, also runs in Edge):
- Permissions: the store build has only `https://atopup.h2k-jio.com/*` and `https://roamfleet.co/*` (www included). The separate dev build adds localhost/127.0.0.1 preview ports and the fake T-Tag test site/content script. Tests use the dev build.
- It reads pages with the T-Tag tab's own session. It never reads, copies or sends cookies.
- It sends only parsed rows and balances to "Save rows", and one idempotent page key to page-progress immediately after each page is read, so interrupted runs count every page already seen.
- **A single reader checks expected headings** ("Plaza Name", "Plaza Lane ID", "Date & Time"; the `/etc-tag` "Balance" and "Product A/C No"). On anything else it stops with `site_changed`.
- It keeps nothing after a run ends.

## 9. Edge cases

| Situation | What happens |
|---|---|
| Same pull pressed twice / two managers at once | Second gets "Pull running, started by … at …" |
| CSV uploaded for a week already pulled (or the other way round) | Same keys → nothing added twice; odd cases go to the existing duplicate review |
| Two genuine taps, same plaza, lane, minute and amount | Kept as #1 and #2, same as CSV |
| Toll posted late by T-Tag | Caught by the 2-day overlap; if its week is closed it goes to the late list |
| Busy day with several pages | Every page of the day is read before the day is finished |
| Signed out halfway | Finished days kept; summary lists unfinished days; next pull carries on |
| Fleet signs in to the wrong T-Tag account | Screen 5 lists "In Roam but not on this account"; nothing is read for missing tags |
| Tag retired in Roam | Not read |
| T-Tag shows a tag Roam has for another fleet | Only this fleet's tags are ever read or saved |
| Browser closed mid-pull | Server closes the run after 15 min idle; finished days kept |
| Toll at Monday 02:00 | Goes in the new toll week (Mon 00:00 rule), same as CSV today (see F-02) |
| Unknown plaza name | Listed as "Plaza not known" in the summary; the rest saves |
| T-Tag changes its pages | Stops with "site changed"; Roam staff can pause pulls for everyone |
| Phone | Explains it needs a computer; shows status only |
| Time zone | All days and limits use America/Jamaica |

## 10. Done tests

Run on the test copy with a **fake T-Tag website** served locally (pages shaped like the real ones, made-up tags and rows, a fake tick box). The extension is loaded in Playwright pointing at it. Never the real T-Tag.

1. Pull button shows for testfleet-owner and testfleet-manager; hidden for the accountant and viewer.
2. Without the extension, Pull opens Screen 2; Safari/Firefox see the "use Chrome or Edge" text.
3. With the extension, Pull opens the fake T-Tag sign-in tab and Screen 3 step 1.
4. The extension never types into the sign-in form and never ticks the box (checked by watching the fake page).
5. After sign-in, only Roam's tags are read: a fake account with 3 tags, 2 in Roam, never loads a history page for the third.
6. Screen 5 lists the third tag under "not in Roam"; its **Add** opens Add tag filled with T-Tag + that number.
7. A day with 3 pages of passages saves every row of all 3 pages.
8. Toll amounts shown as `JMD -390.00` are saved as J$390 tolls; top-ups are saved as top-ups; Failure top-ups are skipped.
9. Pulling the same week twice adds nothing the second time.
10. Uploading the same week's tag CSV after a pull adds nothing.
11. Two identical taps in the same minute are kept as two tolls.
12. A toll at Monday 00:30 goes in the new toll week; one at Sunday 23:50 in the old week.
13. A late toll in a closed week shows in that week's late list, not its totals, and in the summary.
14. The balance shows on the row, in the phone card and as the recon closing "T-Tag says …".
15. "Pulled up to" stops at the last day with no gaps; a day cut off by a sign-out isn't finished.
16. Signing out halfway: finished days kept, summary lists the unfinished days, next pull finishes only those (plus the 2-day overlap).
17. A fake page with a changed heading stops the pull with the "T-Tag has changed its website" message and saves nothing from that page.
18. The 10-minute sign-in timeout stops the run and gives the count back once.
19. Limits: a second pull within 60 minutes is refused with the next time; the 4th pull in a day is refused; the counts match Fleet Admin numbers after changing them.
20. All-fleets limits: a 4th fleet starting while 3 run is refused with a plain message.
21. A clean failure gives the day count back once; a second clean failure the same day does not.
22. Fleet Admin off switch: new pulls refused, a running pull stops after its page.
23. "Save rows" with an expired, reused or other-fleet ticket is refused (403) and saves nothing.
24. "Save rows" with a tag or day outside the ticket is refused.
25. Phone (393 × 852): ⋯ → Pull from T-Tag shows the "needs a computer" sheet and status; cards show balance and pulled-up-to.
26. Monday 05:59 the strip says up to date; Monday 06:00 it says last week is ready (fake clock).
27. Fleet Admin settings save, refuse per-day > per-week, and appear in the audit trail.
28. Nothing in the extension's storage, the database or logs holds a T-Tag password or cookie after a run.

Every scenario is also screenshotted and checked against the Stitch drawing (desktop 1440 × 900, phone 393 × 852).

## 11. Out of scope

- A written note to JIO/TransJam (owner, 20 Dec: not needed now).
- Storing T-Tag passwords anywhere in Roam (replaced by the browser's own password saving).
- Pulls without a person (nightly, scheduled), and any hosted browser.
- Phone pulling.
- JRC or any other toll provider.
- Changing the toll week to the driver work week (see F-02).
- Topping up, changing tag details or anything else that writes to T-Tag.

## 12. Before the build

1. **Chrome Web Store developer account** (one-time US$5) in the business's name. Owner creates it; the extension is listed as unlisted.
2. **Roam Fleet privacy notice:** add that, at the fleet's request, Roam reads that fleet's T-Tag toll history (place, time, amount) from its own signed-in browser and keeps only those rows.
3. **Stitch drawings** for Screens 1–9 (desktop + phone) via ui-designer.

## 13. Findings

- **F-01 Wrong provider label.** [AddTollTagModal.tsx:143](../../apps/fleet/src/components/toll-tags/AddTollTagModal.tsx) says "T-Tag (NROCC)". T-Tag is issued by JIO for TransJamaican Highway. **Fix:** label it "T-Tag (TransJam Highways)".
- **F-02 Tolls and trips use different week starts.** Tolls use Monday 00:00 and the driver work week uses Monday 04:00. So a Monday 02:00 toll and its trip land in different weeks, already true for CSV today. **Fix:** handled by the Financial Integrity plan's single week rule (Phase 3, one `periodKeyFor`). This plan keeps the existing toll week so pulled and uploaded tolls always agree.
- **F-03 The CSV reader decides top-up vs toll by sign.** In [tagStatement.ts](../../packages/toll-core/src/v2/adapters/tagStatement.ts), a positive amount = top-up. **Fix:** move the key building into shared helpers used by both readers; the T-Tag reader passes the row kind explicitly (Rule 7).
- **F-04 Role name trap.** `fleet_admin` is Roam staff with no customer rights. **Fix:** gate pulls on fleet_owner and fleet_manager only (Section 4).
