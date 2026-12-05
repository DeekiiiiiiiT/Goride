# Manuals step 3 - the decide step (G1 + G7)

Built 3 Dec 2026 (UTC). This is the report for `docs/manuals-self-running-audit.md` step 3. It covers what was built,
the normal ranges and how they were checked against live data, today's dry-run numbers, 15 sample rows to check
against the PDFs, what was run, and the order to apply it.

## 1. What the rule is

A waiting value is approved by rule ONLY when all three hold:

**(a) Placed and proved.** The value is a draft, its confidence is `likely`, it proves at least one car the book really
covers (`mm_manual_covers_car` is NULL), its `draft_note` does not say a person must choose, and its kind is `fluid`,
`fuel`, `battery` or `tyre`. Bulbs are always out: bulb positions are still free text (CR-05).

**(b) No clash.**
- No other draft or active row from the SAME book gives one of its cars a different value for the same key (compared
  by core, S3). Tyres are exempt, exactly as `maintenance_manual_spec_approve` exempts them: one position legitimately
  holds a standard size and an optional size.
- No newer edition already gives the figure for one of its cars (`mm_newer_edition_value`).
- No OTHER book gives one of its cars a different value. A cross-book disagreement makes the value wait, and the
  reason names both books. That is G8: this step only makes it wait; it does not build G8.

**(c) Backed up, by at least one of:**
1. another book gives the same car the same value (by core);
2. the car already holds the same value in the catalogue (`vehicle_catalog` column, `catalog_spec_value`, or
   `vehicle_tyre`);
3. the value is inside the normal range for its key AND a second read of the same page agrees (G7).

A range alone never approves anything. A key with no range can only pass by (c)1 or (c)2.

**G7 second read.** Only for rows that pass (a) and (b) but not (c)1 or (c)2. The row's page is read with the OTHER
reader (the one `maintenance_manual_page_job.reader` says did not make the row), with the same prompt and the same
provider guards. Same key + same value by core on the same page = agrees. The answer is stored on the row
(`second_read`), so a page is never paid for twice. Second reads are capped per run (6 in the worker, 4 in an admin
call). A paused provider stops the step and approves nothing that needed the read.

**Where the decision lives.** One read-only SQL definition:

- `public.mm_decide_classify(p_manual_id, p_spec_id, p_after, p_limit)` - the decision for a book, one value, or the
  whole library in batches, with the verdict, the test that passed and the reason code;
- `public.mm_decide_spec_row(p_spec_id)` - the same for one value plus the plain sentence a person reads;
- `public.mm_decide_reasons(p_spec_ids)` - the same for a batch (what a runner stamps on an approval);
- `public.mm_decide_other_book(p_spec_ids)` - the agreeing book's title, for "second book <title>".

The dry run, the worker and the "run on everything waiting" button all ask these; there is no second copy of the rule.

## 2. How it writes, and how it is undone

- Every approval goes through the existing `public.maintenance_manual_spec_approve` - same refusals, same per-car
  refused list, same history. It gains two OPTIONAL arguments (`p_rule_reason`, `p_rule_run`); an approval with the
  reason set is stamped `approved_by_rule = true`, `approval_reason`, `approval_run_id`. A person's approval leaves
  them false/null.
- The reason is one of the owner's three, verbatim: `second book <title>`, `catalogue already holds it`,
  `range + second read`. The check screen and the model page show `Approved by Roam: <reason>`.
- Every run writes a `public.mm_decide_run` row (source, book, counts, stopped reason, `undone_at`).
- `public.mm_decide_undo(run_id)` walks the values the run approved, puts each one back to the value the existing
  `mm_spec_history` line recorded before it (a catalogue column, `catalog_spec_value`, `vehicle_tyre` or
  `vehicle_bulb`), and returns the value rows to `draft` with the rule stamp cleared. A run cannot be undone twice.

## 3. The switch

`auto_approve` in the existing `maintenance_manual:settings` kv object, read the same way as `manual_reader`
(`loadManualSettings`). Default OFF; only the literal `true` turns it on. The Manuals tab has a visible switch
(owner permission, `catalog.govern`), and the dry run works whether it is on or off.

## 4. When it runs

- **A book's last page finishes:** the worker's run that finished the last page calls
  `mm_decide_books_ready` (finished books no COMPLETE decide run has covered since their last page) and decides up to
  2 books inside a 20 s budget. A run that stopped early (paused provider, second-read cap) leaves the book ready for
  the next minute's run.
- **Run on everything waiting:** a visible button in the Manuals tab. It walks the books that still hold waiting
  values, 20 books a call, with the same `mm_draft_books` cursor as "Re-check every book's cars"; each book is
  decided as a whole, and the progress is shown in place. No pop-ups. A book whose second-read cap was reached stays
  "ready", so the worker's decide step finishes it on the next minute run.
- **Dry run:** a visible button too. It walks the same decision in batches, writes nothing and pays for no second
  read. It returns the approve counts by test, the wait counts by reason, and the number of second reads it would
  need.

## 5. The normal ranges (and how they were checked)

The table is `public.mm_spec_range`, one row per key (min, max, unit). The numbers are what makes physical sense for
cars and light trucks. Checked against every live `likely` draft + active value: **7,962 numbers, 14 outside**.

| Key | Min | Max | Unit | Numbers checked | Below | Above |
|---|---|---|---|---|---|---|
| engine_oil_capacity_l | 2.0 | 10.0 | L | 789 | 0 | 0 |
| engine_oil_capacity_with_filter_l | 2.0 | 10.5 | L | 788 | 0 | 0 |
| coolant_capacity_l | 3.0 | 20.0 | L | 527 | 0 | 0 |
| hybrid_coolant_capacity_l | 0.8 | 4.0 | L | 217 | 0 | 5 |
| intercooler_coolant_capacity_l | 0.8 | 6.0 | L | 30 | 0 | 0 |
| fc_stack_coolant_capacity_l | 8.0 | 20.0 | L | 3 | 0 | 0 |
| transmission_fluid_capacity_l | 1.0 | 15.0 | L | 700 | 0 | 0 |
| transfer_oil_capacity_l | 0.3 | 3.0 | L | 275 | 0 | 0 |
| differential_oil_capacity_l | 0.3 | 5.0 | L | 373 | 0 | 3 |
| washer_capacity_l | 0.5 | 8.0 | L | 364 | 4 | 0 |
| fuel_tank_capacity | 20 | 160 | L | 694 | 0 | 0 |
| tyre_pressure_kpa | 150 | 700 | kPa | 3,202 | 2 | 0 |

The 14 that fall outside are the ones worth a person's eye:

- hybrid coolant 5.2 L (Crown 2022/2024, Crown Crossover 2025/2026) - a power-control-unit circuit is 0.8-2.5 L, so
  5.2 L is very likely the engine coolant under the hybrid key. It waits.
- washer 0.25 L (Corolla Sport 2021/2023) - a washer tank is 1-5 L; 0.25 L is another figure or a misread.
- differential 2 above 5 L; tyre pressure 2 below 150 kPa.

The first draft of the ranges used engine coolant max 16 L and differential min 0.4 L; the live check showed 11 more
outliers that are genuinely physical (HiAce/Coaster/Land Cruiser coolant 16.2-18 L, the Raize front differential
0.36 L), so those two ranges were widened. The numbers in the migration are the checked ones.

## 6. Today's dry-run numbers (3 Dec, after the step-1 and step-2 work)

Draft values: **18,071**. Of those, **15,512 are likely**.

- Rule scope (likely fluid/fuel/battery/tyre): **11,588**
- Proved (a) and therefore evaluated for (b)/(c): **11,455**
- Bulb values, never approved (CR-05): **3,924**
- Would be approved today: **6,837**
  - second book agrees: **6,834**
  - catalogue already holds it: **3**
  - range + second read: **0 today** (no second read has been paid for yet)
- Need a second read: **335** (each one page read with the other reader; a page can answer several values)
- Wait for a person: **4,283**
  - another book disagrees (G8): **3,852**
  - a newer edition covers the car: **278**
  - no second book, nothing in the catalogue, no range / outside the range / not a plain number: **153**

So the first "Run on everything waiting" should put about 6,837 values live and leave about 4,283 on the check
screen, plus the 335 that get a second read (some of those pass, some then wait with both numbers). The 3,924 bulb
values stay waiting until CR-05.

## 7. Fifteen sample rows the rule would approve (check these against the PDFs)

Printed page is the page number in the book (`evidence_page - page_offset`).

### Second book agrees (5)

| Book | Printed page | Key | Value | Car(s) | Agreeing book(s) |
|---|---|---|---|---|---|
| Toyota Noah 2019 owner's manual | 429 | tyre spare | T135/80D16, 420 kPa | Noah ZWR80G | Noah 2015 / 2017 / 2020 |
| Toyota Corolla Fielder 2019 owner's manual | 391 | hybrid_coolant_capacity_l | 1.6 L | Corolla Fielder NKE165G | Fielder 2017 / 2019 / 2021 / 2022 / 2024, Fielder Hybrid 2014 |
| Toyota Harrier 2014 owner's manual | 403 | transfer_oil_grade | Toyota Genuine Differential Gear Oil LT (API GL-5 SAE 75W-85) | Harrier ZSU65W | Harrier 2017 / 2018 |
| Toyota Probox owner's manual | 404 | fuel_grade | Regular unleaded | Probox NHP160V | Probox 2020 / 2021 / 2024 |
| Toyota Raize 2021 owner's manual | 500 | differential_oil_grade | Toyota Genuine Hypoid Gear Oil SX (API GL-5 SAE 85W-90) | Raize A210A | Raize 2022 / 2023 / 2024 / 2025 / 2026 |

### Catalogue already holds it (3 today, plus 2 where the catalogue also holds it but a second book is checked first)

| Book | Printed page | Key | Value | Car(s) |
|---|---|---|---|---|
| Toyota Corolla Cross 2022 owner's manual | 312 | fuel_tank_capacity | 47 L | Corolla Cross ZSG10 |
| Toyota Vitz 2010 owner's manual | 425 | fuel_tank_capacity | 42 L | Vitz KSP90 |
| Toyota Corolla Cross 2024 owner's manual | 356 | fuel_tank_capacity | 47 L | Corolla Cross MXGA10 |
| Toyota Aqua 2019 owner's manual | 432 | fuel_tank_capacity | 36 L | Aqua NHP10 |
| Toyota Aqua 2024 owner's manual | 408 | fuel_tank_capacity | 36 L | Aqua MXPK16, MXPK11 |

Only 3 values today are approved by the catalogue test alone; the last two show the catalogue holds the value but a
second book agrees too, and the second-book test is checked first.

### Range + second read (5 that would be approved if the other reader agrees)

| Book | Printed page | Key | Value | Car(s) | Range |
|---|---|---|---|---|---|
| Toyota Coaster 2018 owner's manual | 372 | tyre front | 215/70R17.5, 600 kPa | Coaster XZB70, XZB60V, XZB60, XZB70V | 150-700 kPa |
| Toyota RAV4 2026 owner's manual | 621 | tyre front | 235/50R20, 260 kPa | RAV4 AXAP64 | 150-700 kPa |
| Toyota Harrier Hybrid 2012 owner's manual | 513 | tyre front | 225/65R17, 220 kPa | Harrier MHU38W | 150-700 kPa |
| Toyota Yaris 2026 owner's manual | 423 | tyre front | 185/60R15, 230 kPa | Yaris MXPH14, MXPH17 | 150-700 kPa |
| Toyota Crown Sport 2024 owner's manual | 502 | differential_oil_capacity_l | 1.7 L | Crown Sport AZSH36W | 0.3-5.0 L |

## 8. Files

- Migration: `supabase/migrations/20261203070119_mm_step3_decide.sql`
- Rollback-safe check: `supabase/tests/mm_step3_decide_CHECK.sql`
- Live paste: `docs/manuals_step3_LIVE_apply.sql`
- Decision + runner: `supabase/functions/_fleet-server/maintenance_manual_decide.ts`
- Routes: `supabase/functions/_fleet-server/maintenance_manual_routes.ts` (section 16)
- Worker decide step: `supabase/functions/maintenance-manual-worker/index.ts`
- Settings switch: `supabase/functions/_fleet-server/maintenance_manual_settings.ts`
- Admin: `manualsApi.ts`, `ManualsTab.tsx` (panel), `CheckSpecsView.tsx`, `library/ModelSpecsPanel.tsx`
- Tests: `maintenance_manual_decide.test.ts`, `maintenance_manual_decide_routes.test.ts`,
  `maintenance_manual_settings.test.ts`

## 9. What was run (3 Dec 2026)

| Check | Result |
|---|---|
| Manuals Deno tests (specs, worker, worker specs, settings, the four route suites, decide, decide routes, placement, drift) | **139 passed, 0 failed** |
| `vehicle-catalog-core` vitest (from `C:`) | **155 passed, 0 failed** (2 files) |
| Admin manuals vitest | **425 passed, 0 failed** (38 files) |
| Admin typecheck (`scripts/admin-typecheck-baseline.mjs`) | **0 errors** (baseline 20) |
| `scripts/validate-migration-sql.mjs` | **OK** (trip_id, unique prefixes, dates) |
| `scripts/edge-route-manifest.mjs --all --check` | **ok** for all 6 bundles (fleet-ops 205 routes) |
| `scripts/check-edge-manifest-overlap.mjs` | **ok**, 0 live collisions |

The Deno tests that need a fake database use the same route harness the other manuals route tests use; the two new
files are `maintenance_manual_decide.test.ts` (10 tests) and `maintenance_manual_decide_routes.test.ts` (7 tests).
The SQL check file is run by the owner after the paste; it cannot be run from here without writing to the live
database.

## 10. Order to apply

1. Paste `docs/manuals_step3_LIVE_apply.sql` (SQL first: the new worker and routes call the new functions; the old
   worker still works on the new schema).
2. Deploy `maintenance-manual-worker` and `fleet-ops`.
3. Paste `supabase/tests/mm_step3_decide_CHECK.sql` and confirm every PASS line (it rolls back; nothing is kept).
4. Leave the switch OFF. Look at the dry-run panel on the Manuals tab, then turn the switch on (or run the bulk
   button with the switch on).

Turn the switch on/off without the UI (owner SQL; the panel writes the same object):

```sql
update public.kv_store_37f42386
set value = value || '{"auto_approve": true}'::jsonb
where key = 'maintenance_manual:settings';
```

## 11. Risks and limits

- A cross-book disagreement keeps a value waiting even when another book agrees; today that is 3,852 values. That is
  the owner's rule (G8 is what turns those into a decision).
- Tyre values are exempt from the same-book clash (the catalogue stores one row per position and size), so a book
  that prints two unmarked sizes for one position can approve both. The cross-book and catalogue tests still apply.
- The undo restores the VALUE from history. The `verified_by` / `verified_at` / `trust` fields set by the approval are
  not rewound (the value is what a person sees; the row returns to draft with no rule stamp). For the catalogue-column
  branch, the named `catalog_spec_value` the same write corrected is now recorded in the history and is restored too.
- The dry run over the whole library takes tens of seconds (it decides every waiting value in batches); the panel
  shows it is counting. Nothing is written while it runs.
