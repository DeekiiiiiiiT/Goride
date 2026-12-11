# Roam Fleet — Reports dashboard (review)

**Goal:** replace the old Reports page, where Export makes no file and the email switches save nothing, with report dashboards you read on screen. They cover any week, month, quarter or year and are built from checked numbers only. PDF/CSV export and scheduled emails come on top.

- Stitch prompt: [docs/stitch/reports-dashboard-fleet-prompt.txt](stitch/reports-dashboard-fleet-prompt.txt). Its "FOR CLAUDE" section holds the components, server notes and removed behaviour.
- Stitch screens: [docs/stitch/reports-dashboard/](stitch/reports-dashboard/) (16 screens + DESIGN.md).
- App: Roam Fleet only (`apps/fleet`, fleet-ops server).

## 1. Round 2: screens vs plan (Keep / Drop / Add)

All 16 screens came back. The layout is right on every one, so no Stitch remake is needed. The problems are mixed colours and a few made-up numbers and words, and they are fixed in the build.

**Applies to every screen:**
- **Frame:** build inside the real Roam Fleet top bar and dark bar. Stitch drew several different nav rows, made-up search text ("Search vehicles, drivers…") and Schedule/Export buttons inside the nav. Drop them all.
- **Report header:** one layout everywhere, Screen 1's: a calendar pill showing the period and its dates, a chevron, separate round "‹" "›" buttons, "Schedule emails", then "Export". Screens 3–6 and 13–14 put the arrows inside the pill; Screen 5 put them on both sides.
- **Draft chip and "not closed" chips are always amber.** Stitch drew them red (1, 2, 3, 7, 8, 16), teal (6) or blue (13).
- **Hero number cards look the same on every tab,** like Screen 1: tinted icon circle, number, change chip, "vs" line, sparkline. Tabs 2–7 dropped the icon, the sparkline and the "vs" lines.
- **Change chips:** green = better, red = worse. Costs going up are red (the PDF drew amber; the phone drew slate).
- **Waiting is amber:** "Owes cash" (3), "Due Sat 19 Dec" / "Due in 600 km" (6). Stitch drew red or teal.
- **Car plates always sit in the plate box,** including the Fuel by car table (4) and the PDF Cars table (15).
- **Column labels are sentence case,** not CAPITALS (Tolls by car, 5).
- **Dialog and panel backgrounds:** behind screens 8–12, Stitch drew made-up pages ("Gross Revenue J$4,820,500", "Driver Remittances", "Fleet Utilization 91.4%", "Weekly Remittance Summary", 14 cars, other drivers). In the build, the real Reports page sits behind every dialog. Drop all of that.
- **Font:** Inter everywhere. Screen 11 came out in a serif font.

| # | Screen | Keep | Drop | Add / Fix |
|---|---|---|---|---|
| 1 | Business tab | all cards, order, charts, donuts, best/worst car, "Open Cars report" | red attention strip | amber strip (soft #fffbeb + amber edge); "Drivers" part of the split bar in blue #2563eb; Profit chip on one line |
| 2 | Cars tab | profit-by-car bars, Every car list with View, cost-per-km lines, red "Off the road" chip | — | hero cards per the rule above; car name on one line ("Toyota C-HR 2019"), not wrapped |
| 3 | Drivers tab | ranking, Pay and cash list with "Open settlement", by-week bars + "Not closed" chip | red "Owes cash" | amber "Owes cash"; money written on top of each bar; Not closed chip amber |
| 4 | Fuel tab | as drawn, incl. "Higher is better", amber 9182HW bar, "Fuel to look at" box | "Of total operating expenses"; "3 active vehicles" | "of money out"; plate boxes in the table |
| 5 | Tolls tab | as drawn | CAPITAL column labels | sentence-case labels; totals on each stacked bar |
| 6 | Maintenance tab | as drawn, incl. "6 completed jobs", "3 scheduled items", "4 categories" | teal Draft and Due chips | amber chips |
| 7 | Year end tab | as drawn: info box + "Export for accountant", 12 bars with striped "So far", statement | — | hero cards per the rule above |
| 8 | Period picker | the picker card exactly as drawn | the made-up page behind; red status chips | amber "In progress" / "1 week not closed" |
| 9 | Export dialog | as drawn | made-up page behind | — |
| 10 | Scheduled emails | as drawn; switch, Edit, red Delete | made-up page behind | Delete opens the in-app confirm dialog |
| 11 | New schedule | fields and layout as drawn | serif font; made-up page behind | Inter |
| 12 | Car side panel | as drawn | made-up page behind | — |
| 13 | Loading + failed card | per-card shimmer; failed "Where the money went" with Try again | blue Draft chip; Schedule/Export inside the nav | header per the rule; hero cards keep their chips and sparklines |
| 14 | Empty state | the card, illustration, both buttons, faded Export | — | header per the rule |
| 15 | PDF page | layout, amber DRAFT band, number boxes, tables, footer | wrong chart numbers (J$181,400 / 176,900 / 194,200 / 204,100); "Pending remittance"; "% of profit" column (adds up to 102.7% because J$6,200 isn't tied to a car) | real figures from the report (J$181,000 / 176,500 / 192,900 / 204,800); "2 drivers"; plate box + car name; red Money out chip |
| 16 | Phone | 2 × 2 cards, scrollable tab pills, sticky Schedule / Export bar | donut "Total 100%" and wrong shares (42/24/16/9/6/3); "Pending remittance"; "JMD" label; link-style "Open Week Reconciliation" | centre "J$171,900"; real shares (64/18/9/5/3/1); "2 drivers"; a full-width bordered secondary button; amber chip; red Money out chip |

None of the screens needs data the plan doesn't already have. This closes the plan.

## 2. Build order (each round: build → its tests → local check)

1. **Server (fleet-ops):** one route per tab, `GET /reports/:tab?from&to&compareFrom&compareTo&serviceLine`, plus `GET /reports/periods` (the picker list with its check status). The database adds everything up, filtered by org and date range, with no raw ledger rows sent to the screen. It reuses the existing summaries (business-finance week read, ledger fleet/drivers/statement summary, expense-hub, fuel log summary, maintenance fleet summary, settlements, toll week data). Money figures must match Business Finance Overview for the same dates.
2. **Screens:** a new `apps/fleet/src/components/reports/` (header, period picker, 7 tabs, car panel, loading / error / empty states, phone layout), built to the Stitch look with the fixes above. Every card loads on its own.
3. **Export:** the server makes the PDF from the same report data (DRAFT band when a week in the period isn't closed) and the CSV with the same numbers. A real file downloads.
4. **Scheduled emails:** a new table plus a cron that makes the PDF and sends it (America/Jamaica time), with the panel and dialog. The migration is dated with the current UTC time; its logbook line goes only in the SQL that gets pasted.
5. **Remove:** the old `ReportsPage.tsx` content, `utils/ReportGenerator.ts` and the unused `ReportGeneratorModal.tsx`. The trips `ReportGenerator.tsx` is a separate feature and stays.

**Done test:** a Playwright sweep on the local test copy. It opens every tab, steps the period with ‹ › and the picker, clicks every button (Open …, View, Open settlement, Try again, Export, Schedule emails, New schedule, Edit, Delete), checks that a PDF and a CSV actually download, and checks that a saved schedule is still there after a reload.
