# Fake Advance Fleet Card (JAA) site — local checks only

`node apps/roam-staff-extension/test-site/server.mjs` → `http://127.0.0.1:5186`.
It copies the shape of the real site in `docs/plans/jaa-pull-build-contract.md` §3. Nothing here talks to
`advancefleetcard.com`; every station, plate, driver and account in the fixtures is made up.

| Route | What it does |
|---|---|
| `GET /login.aspx` | Log In form: `#username`, `#password`, `Remember me`, **Log In** button. No captcha. |
| `POST /login.aspx` | Any non-empty user name + password sets the session cookie and redirects to `/default.aspx`. |
| `GET /reports/myreports.aspx?report=Company+Transactions` | Signed out → `/login.aspx`. Signed in → the report form with the real field ids. |
| `POST /reports/myreports.aspx` | Runs the report for the posted dates, re-renders with the report's own `"ExportUrlBase"` (`FileName=Company+Transactions`, `ReportStack=1`) and the **Switch to raw view** / **…with header** links. |
| `POST /reports/myreports.aspx` with `__ASYNCPOST=true` | What the **Switch to raw view** link sends (page code `fakeDrill`): swaps the session to the Raw view and answers the Raw `"ExportUrlBase"` (`ReportStack=2`), which the page adds to `<head>`. |
| `GET /Reserved.ReportViewerWebControl.axd?...&Format=CSV` | The CSV of the view on screen (`text/csv; charset=us-ascii`, CRLF, no BOM). Only the Raw view gives the Raw header; the report's own export has `textbox39,…,textbox92` like the real site, and "with header" swaps two columns. |
| `GET /__ctl?<switch>` | Sets switches; `?reset=1` clears them. `GET /__ctl` returns the state + counters (reportRuns, exportHits, loginHits). |

## Switches (`/__ctl?...`)

| Switch | Effect |
|---|---|
| `fixture=<name>` | Which CSV (`fixtures/<name>.csv`) the export returns. |
| `export=down` | The export answers 503. |
| `export=html` | The export answers an HTML error page (200). |
| `export=truncated` | The CSV is cut mid-row. |
| `columns=changed` | `AMOUNT` header renamed to `AMT`. |
| `signout=after-run` | The session ends after the report runs, so the export lands on `/login.aspx`. |
| `signout=after-export` | The session ends once one export was served (signed out partway). |
| `company=other` | Company select shows `OTHER CO [00009999 ]` and rows use `00009999`. |
| `departments=2` | Department select has `[All]` plus `Operations` and `Fuel`. |
| `delayMs=<n>` | Slow answers (report POST and export GET). |
| `blank=card\|department\|receipt\|date` | Blanks that cell on the first returned row (for the incomplete-export check). |
| `rawlink=missing` | The drawn report has no **Switch to raw view** link (the reader must stop `site_changed`). |

## Fixtures (regenerate with `node .../fixtures/make-fixtures.mjs`)

| Fixture | Rows | Used for |
|---|---|---|
| `basic` | 8 | The main 7–20 Dec pull: 5 approved fills (J$20,100) on RN0001/RN0002, 1 declined, 1 fee, 1 card not in Roam (RN7777). |
| `week1only` | 2 | Fills only in the week of 7 Dec → the empty week of 14 Dec is still received. |
| `many` | 450 | 21 Sep – 20 Dec: 92-day export read in 3 report chunks and saved in 3 parts. |
| `secondfleet` | 2 | RN9001 (another fleet's card, added by the test) + one Harbour fill. |
| `edge` | 4 | BOM, CRLF, quoted commas, `J$5,000.00`, `4,200.00`, ISO date, receipt `0`, fee. |
| `dupes` | 8 | Receipt `0`, two fees on one card/day, the same receipt on two cards, a repeated row. |
| `departments` | 2 | One fill in Operations, one in Fuel. |
| `empty` | 0 | Header only. |

The contract's company `00002920 DIGITAL GOODYS` and the two seeded cards `00002920RN0001` / `RN0002` are
the only pre-existing data the fixtures use; any other card is created inside a test and removed again.

## Running the checks

`pnpm check:jaa-pull` (root) builds the dev extension into `apps/roam-staff-extension/dist/dev`, then runs
`playwright.jaa-pull.config.ts` (`e2e/jaaPullScenarios.spec.ts`) against the already-running test copy
(5181 + local functions 54321). Playwright starts this fake site itself if port 5186 is free.

Note: the test copy's build has no `VITE_JAA_TEST_ORIGIN`, so the page posts `ROAM_STAFF_JAA_START` without
`jaaOrigin`. The tests add `http://127.0.0.1:5186` to that message at the page boundary (see
`addFakeJaaOrigin` in `e2e/jaaPullHelpers.ts`) so the dev extension opens the fake site, never the real one.
