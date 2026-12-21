# Pull from Advance Fleet Card (JAA): plan

Rev 2, 21 Dec 2026. Rev 1 came from a read-only look at the Advance Fleet Card site (owner signed in) and a read of the code. Rev 2 adds all 17 findings from DSH's second opinion (`Documents/dsh-jaa-pull-plan-review.md`, PM-01 to PM-17). Each was checked against the code and live data before being added. Plan only; nothing built.

## 1. Goal

Roam staff press **Pull from Advance Fleet Card** in Fleet Admin and sign in to the JAA site. Every gas-card line for every fleet Roam supplies cards to then lands in that fleet's fuel data. Nobody downloads or uploads a file.

- **Who:** Roam staff in Fleet Admin, on a computer. Fleets never pull. They see the result in their fuel screens and week recon.
- **Problem it removes:** the staff upload screen was lost in the Fleet Admin revamp (commit `9453f877e`, 10 Dec). The last statement import was **6 Dec 2026**, so no week since then has gas-card lines.
- **Success:** each finished week's gas-card lines are in Roam by Monday, with nothing typed. A normal pull takes under 2 minutes.

## 2. What exists today

### The JAA site (seen 21 Dec, signed in)
- `https://www.advancefleetcard.com`, an old ASP.NET site with a Microsoft report viewer. **No robot tick box at sign-in.**
- Roam's single login belongs to the JAA company **DIGITAL GOODYS [00002920]**. Every card Roam gives a fleet sits under it. A card shows as company code + card code, e.g. `00002920RN2783`.
- **Reports → Company Transactions** (`/reports/myreports.aspx?report=Company+Transactions`):
  - takes From/To dates, a company and a department (default "[All]");
  - has a built-in export (CSV and others).
- Each line has: company, card, plate, vehicle, the **JAA transaction number** (`ZZ0029417487`), amount, date and time, mileage, fuel type, litres, station, driver, and the response (approved, declined, or "CARD SERVICE FEE").
- **Proved 21 Dec (build step 1, read-only):** an in-page `fetch` of the report viewer's `ExportUrlBase` + `CSV` returns the whole **"Company Transactions – Raw.csv"** as text (200, `text/csv`). No download is needed.
  - The header is `COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE`.
  - `RECEIPT_NUMBER` **is** the ZZ transaction number. Fee lines carry their own long number (e.g. `20261200000700002920RN2783`). There's no separate short receipt.
  - Dates are `MM/DD/YYYY HH:mm` (Jamaica clock).
  - The export reflects the last report run, so the extension first runs the report for the date range by posting the page's own report form (dates, company, Department "[All]", Generate for "All"). This is reading only: it never touches the sign-in form.

### Roam
- **One import engine exists, but only in the browser**, inside a screen no longer shown: `GasCardsOrgView.tsx`, `JaaCsvImportWizard.tsx`, `jaaRawFuelCsvParser.ts`, `jaaStatementDetailsXls.ts` (in `packages/platform-ops-ui/src/fleet-customer/`).
  - **Upload kinds:** Raw CSV, Statement Details (.xls), Statement Summary (.xls, saved through `/jaa-statements` to the Roam card account).
  - **Duplicate key:** the parser column `RECEIPT_NUMBER`. In the old Raw CSV that column held the **JAA transaction number**: all 57 lines imported so far are keyed `ZZ…` (checked live, 21 Dec). The check is a browser list; nothing in the database stops a double.
  - **Matching:** card number → the Roam card → company from the card, car from the card's *current* car, driver from who held the card at that moment. Lines whose card isn't in Roam go to an unmatched list.
  - **After saving:**
    - fee lines become Roam's own cost (`/jaa-card-fees`);
    - fuel lines become the fleet's gas-card lines (declined ones archived);
    - they're matched to drivers' fuel logs (closed weeks skipped);
    - each week is marked "Roam statement received" for every card-holding fleet;
    - an upload history allows removing a wrong file.
- **Live today:** one Roam-managed JAA program (company 00002920) and one card in Roam (`00002920RN2783`, 5179KZ).
- **The T-Tag pull** (live 21 Dec) is the pattern to copy: a run ticket, the extension reading the signed-in site in the person's own browser, saves in small parts, a pull log, limits in Fleet Admin, and nothing stored in the extension.

## 3. Decisions

### 3.1 A separate staff-only extension
Make a **"Roam staff reader"** extension (`apps/roam-staff-extension`), not a second site inside the customer extension.
- Fleets are never asked for permission to read a JAA site they don't use.
- It's loaded unpacked on Roam's own computer only, so it doesn't need the Chrome Web Store or Google's trader check.
- A JAA change never forces every fleet to update.
- It reuses T-Tag's bridge, keep-alive and safe-stop code; it doesn't copy it.

### 3.2 Read the whole export, in memory (PM-07, PM-10)
- In the signed-in JAA tab, the extension makes the same request the report's own CSV export makes:
  - Company Transactions;
  - the approved company;
  - **every department**;
  - the date range.
- It reads the full answer as text. No file is downloaded and no `downloads` permission is used.
- **First build step:** prove this works on the real site, with the owner signed in and read-only. Also check the CSV's columns.
- **If the full export can't be read, the pull stops with nothing saved** and offers "Upload statement instead". It never reads the table on screen instead, because that can miss lines.
- The extension sends the **raw CSV text** to the server. It never sorts or reads lines itself.

### 3.3 One engine, on the server (PM-06, PM-12, PM-13, PM-16, PM-02)
- **Preview:** one pure "preview" function. It parses, sorts (fuel / fee / declined), and finds the card and company. It saves nothing.
- **Save:** one "save" function. **Both** the pull and the restored upload use these two; the browser parser is retired.
- **Upload keeps all three kinds:**
  - Raw CSV;
  - Statement Details;
  - Statement Summary (still saved through `/jaa-statements`).
- The upload also keeps the statement-week choice, and the review where staff can leave out unmatched lines.
- **Today's rules are kept exactly:**
  - company from the card;
  - car from the card's **current** car;
  - driver from who held the card at that moment;
  - fees are Roam's cost, never queued as unmatched;
  - declined lines archived and kept out of money;
  - driver-log matching unchanged, with closed weeks skipped and flagged.
- **Jamaica time (PM-02):** JAA dates and times are read as Jamaica clock time before working out the driver. The server runs on UTC, so a fill just after a driver change would otherwise go to the wrong driver.
- **Batches (PM-13):** every pull and upload is one batch. **Remove import** undoes exactly one batch, in one server step:
  - it deletes that batch's lines and unmatched lines;
  - cards are kept;
  - it un-marks only the weeks no other batch covers.
- **Small reads only:** the engine never loads the whole fuel history (no 5,000-row lookups). It finds duplicates through the database key below.

### 3.4 Duplicate key: the JAA transaction number (PM-01, PM-11)
- **Every line's key is the JAA transaction number (`ZZ…`):** fuel, fee, declined and unmatched.
- **One unique database key** per JAA company + transaction number, on fuel lines, card fees and unmatched lines.
- Old lines whose `jaaReceiptNumber` starts with `ZZ` count as the same key, so the 57 lines already in Roam never double.
- In the export, the key is the `RECEIPT_NUMBER` column, which holds the ZZ number (or a fee line's own long number). A line with a blank key is refused as "export incomplete", never saved without a key.
- **Unmatched lines store their transaction number.** Retry and Add card send it back, so they import each line once.
- **Only statement lines count as duplicates.** A driver's fuel log that was matched to a line never blocks a re-import.

### 3.5 Only Roam's JAA company (PM-04)
- At start, the server gives the run only the JAA company codes of active Roam-managed programs (today `00002920`).
- Any line from another JAA company is refused and never saved or queued. The summary says "Signed in to a different JAA account."
- Each fuel line goes to the company of its Roam card. Nothing in the request can choose the company.

### 3.6 Run ticket and limits (PM-05, PM-15)
- **Ticket:** the same model as T-Tag.
  - A random ticket is given once, and only its hash is kept.
  - It's good for that one run until it expires. It can be reused safely for that run's saves and finish.
  - It's refused after the run ends.
  - It's tied to the run, the approved company, the date range and the size limits.
- **Size limits:** each save is at most 200 lines and 1 MB.
- **Pausing:** turning pulls off stops a running pull before its next save. Lines already saved stay, and the log says "Paused".
- **One pull or upload save at a time:** there's a single lock for the whole of Roam.

### 3.7 Dates and "statement received" (PM-08, PM-09)
- **Normal pull:** from 3 days before "pulled up to", until yesterday.
- **First pull:** from 7 Dec 2026.
- Staff can pick an earlier start, up to 92 days back. "Pulled up to" never moves backward.
- **"Pulled up to" moves only when a run finishes completely.** A cancelled, failed or timed-out run leaves it where it was, so the next pull re-reads the whole gap.
- **"Roam statement received" is set only for full Monday–Sunday weeks that are over**, for every fleet holding a Roam card, including a week with no fills. Never for the current week, and never for a partial run.

### 3.8 Who can do what (PM-03, PM-14)
- **One named staff guard** for everything here: `platform_owner` and `superadmin`, with the staff two-step sign-in. (Build note: `fleet_admin` was dropped. It has no fuel rights, and the statement routes the engine reuses are platform-staff only.) It isn't the general platform-staff check alone, which would also let in support and analyst staff.
- **Admin audit line** for each pull start, stop, timeout, finish, settings save, unmatched fix and Remove import. It records who, the run, the dates, the counts and the companies, never passwords, cookies or file contents.

| Who | Can |
|---|---|
| platform_owner, superadmin | Pull, upload, fix unmatched lines, remove an import, see the log, change limits |
| Other Roam staff, fleet customers, drivers | Nothing new. Fleets see their lines and recon as before. Drivers still never type fuel numbers. |

## 4. Screens

**New Fleet Admin page "Gas cards"**, in the side menu under FLEET SETUP. It uses the Fleet Admin revamp look. A Stitch drawing (desktop + phone) is made and approved first.

1. **Status card**
   - "Pulled up to Sun 20 Dec · last pull Mon 21 Dec 6:12 AM by Deeki." Before the first pull: "Never pulled. Last statement upload: Sun 6 Dec."
   - **Pull from Advance Fleet Card** (primary). It's greyed out with the reason when: the staff extension is missing ("Add the Roam staff reader"), a pull is running, a limit is hit ("Next pull at 2:40 PM"), or pulls are paused.
   - **Upload statement instead** (secondary): pick the file, see a server preview, untick unmatched lines, then Save.
2. **Pull in progress** (panel on the page):
   1. "Sign in to Advance Fleet Card in the tab we opened", with **Open it again**.
   2. "Reading 7–20 Dec".
   3. "Saving".
   - **Cancel** button. The pull stops after 10 minutes with no sign-in.
3. **Summary**
   - A line per fleet: "Kenny's Fleet: 14 new fills · J$62,400 · 2 declined · 1 already in Roam."
   - Card fees (Roam's cost).
   - **Cards not in Roam**, each with **Add card**.
   - Fills in closed weeks: "waiting in week recon".
   - Weeks marked received.
   - **Done.**
4. **Problems** (one message and one button each):
   - wrong JAA account;
   - export couldn't be read ("Use Upload statement instead");
   - signed out partway;
   - site not answering;
   - extension too old;
   - paused;
   - over a limit;
   - export incomplete.
5. **Unmatched lines:** Add card / Retry.
6. **Imports:** every pull and upload as a batch, with **Remove import** (in-app confirm, says what's removed).
7. **Settings + pull log** (same shape as the T-Tag cards):
   - Settings: on/off, gap between pulls (60 min), pulls per day (4), most days per pull (92), minimum extension version.
   - Log: when, who, dates, counts, companies, result.
8. **Phone:** status, last summary, unmatched list and Upload. The Pull button says "Needs Chrome or Edge on a computer."

**Unchanged:** fleet screens show the lines exactly as an upload did. Dominion's gas-card page text ("upload is in Fleet Admin → Gas cards") becomes true again.

## 5. Server and data
- **Migration:**
  - `fleet.jaa_pull_settings`;
  - `fleet.jaa_pull_runs` (ticket hash, status, stop reason, date range, covered-to date, counts, extension version);
  - `fleet.jaa_import_batches`;
  - the unique transaction keys on fuel lines, card fees and unmatched lines, with a backfill from the old `ZZ` receipts;
  - the lock;
  - staff-only security-definer functions (`ttag_pull_*` pattern).
- **Routes in `fleet-fuel`** (staff guard): `POST /jaa-pull/start`, `GET /jaa-pull/status`, `POST /jaa-pull/:id/stop`, `POST /jaa-import/preview`, `POST /jaa-import`, `DELETE /jaa-import/:batchId`.
- **Ticket only:** `POST /jaa-pull/rows` (raw CSV, up to 200 lines / 1 MB) and `POST /jaa-pull/finish`.
- **Settings + log:** in `fleet-core`, next to T-Tag's.
- **Extension:**
  - It can only touch `www.advancefleetcard.com` and roamfleet.co (plus localhost in the dev copy).
  - Permissions: tabs, storage, alarms. No downloads, cookies or webRequest.
  - It never fills the password or clicks Log In, and keeps nothing after a run.

## 6. Out of scope
- Scheduled or unattended pulls.
- Storing the JAA password.
- Fleets pulling their own JAA accounts.
- Paying or topping up on JAA.
- The other JAA reports.

## 7. Scenarios (Playwright on the test copy with a fake JAA site)

### Pull
1. No extension → "Add the Roam staff reader".
2. Extension found → Pull on; "Never pulled… last upload 6 Dec".
3. Pull → JAA sign-in tab opens; panel waits at step 1.
4. No sign-in for 10 min → stopped, nothing saved, quota given back.
5. Sign in → reads 7–20 Dec → summary per fleet, fees, unmatched.
6. Pull again straight away → greyed "Next pull at …".
7. Pull again after the gap → 0 new, all already in Roam.
8. Card not in Roam → listed; Add card → line goes to the chosen fleet once.
9. Declined line → archived, not in money.
10. Card fee → Roam cost, never on a fleet, never unmatched.
11. Fill in a closed week → flagged "waiting in week recon".
12. Two fleets' cards in one pull → each fleet sees only its own lines.
13. Driver fuel log → matched as before.
14. Week recon → "Roam statement received" for the finished weeks.
15. Cancel mid-pull → stops; saved lines kept; log "Cancelled".
16. Signed out partway → message; next pull finishes the gap.
17. Export changed (missing column) → "site changed", nothing saved, Upload offered.
18. Site down → "not answering".
19. Old extension → "Update the Roam staff reader".
20. Paused → button greyed.
21. Fleet owner / manager / driver calling the routes → refused.
22. Wrong or expired ticket → refused.
23. Upload Raw CSV and Statement Details → same result as the pull, no doubles.
24. Settings save → audit line; bad values show errors.
25. Pull log paging.
26. Phone: status, summary, unmatched, Upload work; Pull says "computer only".
27. Sign out, reopen, already signed in → correct state; a running pull shows its progress after a reload.

### Staff, ownership and keys
28. Staff role matrix: owner / superadmin allowed; fleet_admin, support, analyst, admin viewer, customers and drivers refused; a staff login without the two-step check refused.
29. Wrong JAA account → wrong-account message; nothing saved, queued or marked.
30. A forged company, fleet or fee destination in the request is ignored; lines land with their card's company.
31. Duplicate matrix:
    - old `ZZ` lines don't double;
    - fee / declined lines with blank, 0 or repeated receipts import once each;
    - two fees on one card and day stay two;
    - two cards with the same receipt stay two;
    - a matched driver log doesn't block a re-import.
32. Two identical saves at once, or a pull during an upload → one line per transaction; finish twice → same summary; two starts → one run.
33. Ticket limits: expired, ended or other-run tickets refused; lines outside the dates or company, over 200 lines or over 1 MB refused with nothing saved.

### Dates and coverage
34. Cancel, tab closed, signed out, timeout or crash after some saves → "pulled up to" unchanged; next pull fills the gap without doubles.
35. Received only for full finished weeks (an empty week too), for every Roam-card fleet; never the current week or a partial run.
36. Window: first pull from 7 Dec; earlier start only within 92 days; future end refused; "pulled up to" never moves back; a line posted 2 days late is caught.
37. A 00:30 Jamaica fill on the day of a driver change goes to the right driver with the server on UTC; the shown date is the Jamaica date; a card moved to another car uses its current car.

### Upload, unmatched, undo
38. Add card and Retry import each line once, using its stored transaction number; a later pull adds nothing.
39. All three upload kinds work; Summary updates the JAA card account; the statement-week choice works; the preview matches today's parser.
40. Preview saves nothing; unticked unmatched lines are left out; the same file twice adds nothing.
41. Export read in memory with no download; quoted commas, BOM / CRLF, money and date formats and receipt 0 parse right; if it can't be read the pull stops and offers Upload.
42. More than one department → all are read; a missing card or department → "export incomplete", nothing marked.
43. A 92-day export goes through in parts, within the size limits, with no timeout; the range is marked complete only at the end.
44. Pause during a run → stops before the next save; log "Paused".
45. Audit line for start, stop, timeout, finish, settings, unmatched fix and Remove import.
46. Remove import → removes exactly that batch's lines and unmatched lines, keeps cards, un-marks only weeks no other batch covers, writes the audit.
47. Extension privacy:
    - no password fill or Log In click;
    - no cookie, token or password in storage or logs;
    - no calls outside Roam and JAA;
    - storage empty after finish, cancel or reload;
    - the manifest has no downloads, cookies or webRequest.
48. Firefox / Safari → "use Chrome or Edge on a computer".
49. Truncated CSV, missing column, or a line count that doesn't match the report → stops before any save; nothing marked.

## 8. Build order
1. On the real site, owner signed in, read-only: prove the full CSV export can be read in memory, and record its columns and department options.
2. Migration: tables, unique transaction keys with the `ZZ` backfill, lock, functions. Test it on the test copy.
3. Server engine (preview + save + remove), with tests that it gives today's results on past file shapes, plus the Jamaica-time and duplicate tests.
4. Pull routes, staff guard, audit, admin settings and log.
5. Staff extension, a fake JAA site, extension tests.
6. Stitch drawing (desktop + phone) → owner OK → Gas cards page.
7. Scenarios 1–49 on the test copy, code review, fixes, then hand over on port 3002.
8. Live only when the owner says so:
   - first the runbook checks: every worktree checked for deployed work not yet on main, and the pre-merge checks;
   - then the owner pastes the migration SQL;
   - then merge.
