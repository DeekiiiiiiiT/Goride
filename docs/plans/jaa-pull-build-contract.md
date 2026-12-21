# Pull from Advance Fleet Card: build contract

The fixed names the build (Claude) and the Playwright scenarios (DSH) both use, so the two can be written at the same time. Plan: [jaa-pull.md](jaa-pull.md) Rev 2. If a name here has to change, change it here first and say so.

## 1. Who writes what

| Part | Who | Files |
|---|---|---|
| Migration, server engine, routes, admin page, staff extension | Claude | worktree `C:/Roam/goride-jaa-pull`, branch `jaa-pull` |
| Fake JAA site, CSV fixtures, Playwright scenarios 1–49 | DSH | worktree `C:/Roam/goride-jaa-pull-tests`, branch `jaa-pull-tests` (from `jaa-pull`): **only** `apps/roam-staff-extension/test-site/**`, `e2e/jaaPull*.ts`, `playwright.jaa-pull.config.ts`, `package.json` script `check:jaa-pull` |

Neither side edits the other's files. Claude merges `jaa-pull-tests` into `jaa-pull` when both halves are done.

## 2. Addresses (local only)

| What | Where |
|---|---|
| Fleet Admin page | `http://127.0.0.1:5181/admin/gas-cards` (test copy). Signed in as the Fleet Admin test login (`testdominion-owner` / the `admin` state in `e2e/ttagPullScenarios.spec.ts`). |
| Local functions | `http://127.0.0.1:54321/functions/v1` |
| Fake JAA site | `http://127.0.0.1:5186` (`node apps/roam-staff-extension/test-site/server.mjs`) |
| Dev extension build | `apps/roam-staff-extension/dist/dev` (allows 127.0.0.1:5181 and 127.0.0.1:5186) |
| Test copy DB container | `supabase_db_Goride` (same `sql()` helper as the T-Tag spec) |

## 3. The real site, as the fake must copy it (proved 21 Dec)

- `GET /login.aspx`: a form with user name, password, "Remember me", a **Log In** button. No captcha. A successful post sets a session cookie and redirects to `/default.aspx`.
- `GET /reports/myreports.aspx?report=Company+Transactions`: the report page. If signed out, it redirects to `/login.aspx`.
  - Selects: `#ctl00_MainContent_ddlReports`, `#ctl00_MainContent_companyUids` (option `DIGITAL GOODYS [00002920 ]` = `21136`), `#ctl00_MainContent_departmentId` (`[All]` = `0`), `#ctl00_MainContent_ApprCpnyTransOnly` (`All` = `0`, `Approved only` = `1`).
  - Two date text boxes `#ctl00_MainContent_fromDate` / `#ctl00_MainContent_toDate` (names `ctl00$MainContent$fromDate` / `…$toDate`), as `MM/DD/YYYY`.
  - A **Run Report** submit button `#ctl00_MainContent_btnRunReport` (name `ctl00$MainContent$btnRunReport`).
  - Hidden ASP.NET fields (`__VIEWSTATE`, `__EVENTVALIDATION`, `__EVENTTARGET`, …) that the post sends back.
  - Pressing **Run Report** (a full page post) draws the report. The page HTML contains a JSON fragment `"ExportUrlBase":"/Reserved.ReportViewerWebControl.axd?ReportSession=<id>&…&ReportStack=1&…&OpType=Export&FileName=Company+Transactions&ContentDisposition=OnlyHtmlInline&Format="` (with `\u0026` for `&`). **That export is the wrong file**: its header is JAA's text-box names (`textbox39,COMPANY_NAME,textbox92,…`), not the Raw header.
  - The drawn report has two links: **Switch to raw view** (a report-viewer "Drillthrough" `774:0`) and **Switch to raw view with header** (`777:0`). Clicking **Switch to raw view** updates the page in place (an ASP.NET async postback, no reload) and adds a new `"ExportUrlBase"` with `ReportStack=2&…&FileName=Company+Transactions+-+Raw`. Only that one gives the Raw header below. "Raw with Hdr" swaps `FUEL_TYPE` and `DISPLAY_FUEL_AMOUNT` in its header, so it is not used. (Proved 21 Dec evening on the live site; the first live pull failed `site_changed` because the reader took the report's own export.)
  - Copying the postbacks with `fetch` did not work reliably (the report session got out of step), so the reader drives the real page: it sets the fields, presses Run Report, and clicks Switch to raw view, like a person.
  - A range with no fills still shows both links; the Raw export is then the header line only.
- `GET <ExportUrlBase>CSV` (the Raw one): `200`, `text/csv; charset=us-ascii`, `attachment; filename="Company Transactions %2D Raw.csv"`. The body is the CSV of the view on screen in that session, with no BOM and CRLF line ends.
- **CSV header, exactly:**
  `COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE`
- **Row shapes** (made-up values; the real ones are never copied):
  - **Approved fuel:** `00002920,DIGITAL GOODYS,UNKNOWN,00002920RN2783,5179KZ,2019 TOYOTA ROOMY,ZZ0029443309,5000.0000,12/15/2026 08:55,0,E10-90,5000.0000,22.34,0,0,0.0000,0.0000,0.0000,0.0000,0,<STATION>,00000259,<DRIVER>,APPR-NEAR GAS BUDGET LIMIT`
  - **Declined:** the same, but `DISPLAY_FUEL_AMOUNT` and `DISPLAY_FUEL_QUANTITY` are 0 and `RESPONSE` is `COMPANY LIMIT EXCEEDED`.
  - **Card fee:** `RECEIPT_NUMBER` = `20261200000700002920RN2783`, `TRANS_DATE` = `12/01/2026 00:00`, `FUEL_TYPE` = `(None)`, `VENDOR_NAME` = `CARD SERVICE FEE`, `RESPONSE` = `APPROVAL`.

### Fake-site switches (DSH adds them; the tests use them)
`GET http://127.0.0.1:5186/__ctl?<switch>` sets the next behaviour, and `?reset=1` clears it:
- `fixture=<name>`: which CSV the export returns (fixtures in `test-site/fixtures/*.csv`).
- `export=down`: the export returns 503.
- `export=html`: the export returns an HTML error page.
- `export=truncated`: the CSV is cut mid-row.
- `columns=changed`: one header renamed.
- `signout=after-run`: the session ends after the report runs, so the export redirects to login.
- `company=other`: the company select shows `OTHER CO [00009999 ]` and rows use `00009999`.
- `departments=2`: the department select has `[All]` plus two departments.
- `delayMs=<n>`: slow answers.

## 4. Server routes

All are under `fleet-fuel` (`/functions/v1/fleet-fuel`).

| Route | Who | Body / reply |
|---|---|---|
| `POST /jaa-pull/start` | staff guard | `{extensionVersion, fromDate?}` → `{runId, ticket, companyCodes:["00002920"], fromDate, toDate, rowCap:200}`. Errors: 409 `JAA_PULL_RUNNING`, 429 `JAA_PULL_LIMIT` `{nextAllowedAt}`, 423 `JAA_PULL_PAUSED`, 426 `JAA_EXTENSION_TOO_OLD` |
| `GET /jaa-pull/status` | staff guard | `{settings, running?, pulledUpTo, nextAllowedAt, pullsToday, lastRun, lastUploadAt}` |
| `POST /jaa-pull/:runId/stop` | staff guard | `{ok}` |
| `POST /jaa-pull/rows` | header `X-JAA-Pull-Ticket` | `{runId, part, csv}` (raw CSV text, header + ≤200 rows, ≤1 MB) → `{ok, new}`. Refused: 401 `JAA_TICKET_INVALID`, 413 too big, 422 `JAA_PART_REFUSED {reason: site_changed / wrong_account / export_incomplete / out_of_range}`, 423 paused |
| `POST /jaa-pull/finish` | ticket | `{runId, status:"done"\|"cancelled"\|"failed", reason?}` → `{ok, status, stopReason}`; the summary comes from the import |
| `POST /jaa-import/preview` | staff guard | `{kind:"raw_csv"\|"statement_details"\|"statement_summary", fileText\|fileBase64}` → the preview (saves nothing) |
| `POST /jaa-import` | staff guard | the same plus `{skipKeys:[…], statementWeek?}` → `{batchId, …summary}` |
| `DELETE /jaa-import/:batchId` | staff guard | `{entriesDeleted, unmatchedDeleted, keysReleased}` |
| `POST /jaa-pull/:runId/import` | staff guard | imports the staged text one part per call → `{done, ok?, partsLeft?, savedEntries, result}`; the page calls it until `done` after the extension's RESULT (or on load when a run is `read`) |
| `POST /jaa-import/unmatched/:id/resolve` | staff guard | Add card / Retry → `{saved, duplicate?}`; 409 `JAA_CARD_STILL_MISSING` |
| `PUT /jaa-pull/settings` (422 `{fieldErrors}`), `GET /jaa-pull/log?before=` (`{rows, nextCursor}`) | `fleet-fuel`, staff guard (moved from fleet-core, 21 Dec) | settings / log; settings live in `GET /jaa-pull/status` |

- **Staff guard:** `platform_owner` and `superadmin` with a two-step (aal2) login. Everyone else, `fleet_admin` included, gets 403 (`JAA_STAFF_ONLY`, or the platform-staff refusal). Rev 2 listed `fleet_admin`, but that role has no fuel rights and the statement routes it reuses are platform-staff only.
- **Run statuses:** `waiting_sign_in` → `reading` → `read` (all text staged; the ticket can't do more) → `importing` → `done`, or `stopped` / `failed` with a stop reason (`import_failed` added). Ticket routes only stage text; nothing reaches a fleet until a staff member's page imports it.
- **Stop reasons:** `signin_timeout`, `cancelled`, `signed_out`, `site_changed`, `site_down`, `export_unreadable`, `export_incomplete`, `wrong_account`, `paused`, `idle_timeout`.

## 5. Extension ⇄ page messages

Same-origin `window.postMessage`, `channel: "roam-staff"`:
- Page → extension: `ROAM_STAFF_PING`, `ROAM_STAFF_JAA_START {payload:{runId, ticket, apiBase, publicKey, fromDate, toDate, companyCodes, jaaOrigin?}}`, `ROAM_STAFF_JAA_CANCEL`, `ROAM_STAFF_JAA_OPEN`.
- Extension → page: `ROAM_STAFF_READY`, `ROAM_STAFF_PONG {version, busy, stale}`, `ROAM_STAFF_RESPONSE {requestId, response}` (reply to START: `{ok, started, runId}` or `{ok:false, code, message}`), `ROAM_STAFF_EVENT {phase:"sign_in_done"|"reading"|"saving", label, step, steps, runId}`, `ROAM_STAFF_RESULT {summary, status, reason, runId}` (`summary` = the finish reply). After RESULT with `status:"done"` the page calls `POST /jaa-pull/:runId/import` until `done`.
- `apiBase` is the functions base (`…/functions/v1`); the bridge only POSTs to `<apiBase>/fleet-fuel/jaa-pull/rows|finish`. Parts are numbered from 1.
- `jaaOrigin` is accepted only by the dev build, and only as `http://127.0.0.1:5186`.
- The bridge sets `document.documentElement.dataset.roamStaffExtension = <version>`.

## 6. Page test ids (`/admin/gas-cards`)

| Test id | What |
|---|---|
| `jaa-status` | status card; text "Pulled up to …" / "Never pulled. Last statement upload: …" |
| `jaa-pull-button` | Pull from Advance Fleet Card |
| `jaa-pull-reason` | reason under a greyed button |
| `jaa-upload-button` | Upload statement instead |
| `jaa-extension-missing` | the "Add the Roam staff reader" panel |
| `jaa-progress` | the in-progress panel; steps `jaa-step-signin`, `jaa-step-reading`, `jaa-step-saving`; buttons `jaa-open-again`, `jaa-cancel` |
| `jaa-summary` | the summary; `jaa-summary-fleet` (one per fleet), `jaa-summary-fees`, `jaa-summary-late`, `jaa-summary-weeks`, `jaa-done` |
| `jaa-problem` | problem message, with `data-reason=<stop reason>`; button `jaa-problem-action` |
| `jaa-unmatched` | unmatched list; rows `jaa-unmatched-row` with `jaa-add-card` and `jaa-retry` |
| `jaa-imports` | batches; rows `jaa-import-row` with `jaa-remove-import`; confirm `jaa-remove-confirm` |
| `jaa-upload-preview` | upload review; `jaa-upload-kind`, `jaa-upload-row` (checkbox per unmatched row), `jaa-upload-save` |
| `jaa-settings` | settings card; inputs `jaa-set-enabled`, `jaa-set-gap`, `jaa-set-per-day`, `jaa-set-max-days`, `jaa-set-min-version`; `jaa-settings-save` |
| `jaa-log` | pull log; rows `jaa-log-row`; `jaa-log-more` |
| `jaa-phone-computer-only` | phone note "Needs Chrome or Edge on a computer." |

## 7. Exact words the tests check

- "Never pulled. Last statement upload: Sun 6 Dec." (fake data: the last `jaa_csv_import` date in the seed)
- "Add the Roam staff reader"
- "Sign in to Advance Fleet Card in the tab we opened"
- "Next pull at "
- "Pulls from Advance Fleet Card are paused."
- "Signed in to a different JAA account."
- "Advance Fleet Card has changed its website. Use Upload statement instead."
- "Advance Fleet Card isn't answering. Try again later."
- "Advance Fleet Card signed you out. Saved lines are kept."
- "The export wasn't complete, so nothing was saved."
- "Update the Roam staff reader to keep pulling."
- "Needs Chrome or Edge on a computer."
- "waiting in week recon"

## 8. Test data

- The test copy's fake fleet company `a7e50000-0000-4000-8000-000000000001` gets a Roam-managed JAA program `00002920` and two fake cards, `00002920RN0001` (car A) and `00002920RN0002` (car B). Add a second fake fleet only if the seed already has one (check `supabase/seeds/testcopy_fleet_company.sql`). Otherwise test scenario 12 with a second org created in the test and removed afterwards.
- Card RN0001 changes driver at Tue 15 Dec 2026 00:00 Jamaica (for scenario 37).
- Fixtures use only made-up stations, drivers and plates (Jamaican-style).
- Every test puts back what it changed. Never reset, rebuild or restart the test copy.
