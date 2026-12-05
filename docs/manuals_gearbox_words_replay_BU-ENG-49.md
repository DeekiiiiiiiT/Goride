# BU-ENG-49 — replay over every live value (1 Dec 2026, project csfllzzastacofsvcdsc)

Read-only replay of the new placement rule (`packages/vehicle-catalog-core/src/manualPlacement.ts`) over **all 15,630
live values in 472 books**, against the cars of each book's own scope (`loadVersions` + `versionsInYears`, exactly as the
car-match worker builds them) and the book's prove/answers. The old rule replayed here is the deployed copy
`C:/Roam/Goride-bu25-deploy/supabase/functions/_fleet-server/manual_placement.ts` (worker v39), byte-identical to the
mirror below its first line — the file was copied aside before the change, so the differences are exactly BU-ENG-49.

## Summary

| Measure | Values |
|---|---:|
| live values replayed (all makes, every book) | 15,630 |
| approved (`status = 'active'`) values | 245 |
| **approved values whose cars change** | **0** |
| **values that gain a car** | **0** |
| **values that lose a car** | **0** |
| **values that stop ticking** | **0** |
| values that start ticking | **0** |
| values whose rule answer differs from the `version_ids` stored today (stale ticks — the harness reads real data) | 200 |

**Per make / model: no value changes anywhere.** The emptied rows are the whole table: Toyota C-HR, Camry, Corolla,
Corolla Axio, Corolla Fielder, Corolla Sport, Corolla Touring, Crown, GR Corolla, Harrier, HiAce, Highlander, Hilux,
Prius, Probox, Succeed, Vitz, Pixis Van (BEV), Harrier Hybrid — 0 gain, 0 lose, 0 stop, 0 start in each.

## Why nothing changes, and what the two English wordings do today

1. **The Japanese part names are not in any live remark.** The 67 live remarks written in Japanese hold none of
   `オートマチックトランスミッション` / `ハイブリッドトランスミッション` (the Raize books are not uploaded yet — 0 Raize
   books, 0 Raize values), so translating them cannot move a live value. Their effect is proved by the unit tests with
   the real page text and the three cars the books print (A201A / A202A / A210A): `Automatic transmission` (and the
   book's `オートマチックトランスミッション`) → A201A + A210A, `CVT` → A201A + A210A, `Hybrid transaxle` (and
   `ハイブリッドトランスミッション`) → A202A only.
2. **`Automatic transmission` never sits on an e-CVT car live.** 237 live values name the automatic gearbox; **0** of
   them sit on an e-CVT car and **0** on any hybrid car. The ones that do tick are the books' own petrol CVT / AT cars:
   C-HR (3 cars), Hiace (1–2), Probox (2), Corolla Axio (NRE161, NZE164), Corolla Fielder, Corolla Sport (NRE210H),
   Crown ARS220 (8AT), Hilux — every one keeps exactly the cars it had.
3. **`Hybrid transmission` (the reader's own English for the book's hybrid part) still waits**, and for a reason that is
   not the remark: those 8 values sit on the Camry 2026-10, Prius 2009-5 / 2010-4 / 2010-10 and Highlander 2026-5 books,
   whose cars have **no proven market** (`ask: car-market`) or no car in scope at all (`none-in-scope`); the 8
   `Hybrid transaxle` values keep their one car each (Harrier MHU38W, Harrier AVU65W). The new alias changes neither
   today — it makes the two wordings one part, proved by the unit test, so the rows place as soon as the market is
   answered.
4. **The petrol CVT fluid cannot reach a hybrid through the automatic branch anymore** (`automaticCars` never returns an
   e-CVT car when the scope holds a car with another gearbox), and a scope of nothing but e-CVT hybrids keeps its cars
   (there the book's only non-manual gearbox is the hybrid's own) — 0 live values sit in either state, so 0 changes.

## The live rows whose remark names the automatic gearbox (all unchanged)

| Book | Cars the value is on | Note |
|---|---|---|
| Toyota C-HR (2018, 2 rejected rows) | 3 (petrol CVT cars) | the book's `Automatic transmission` + `Toyota Genuine CVT Fluid FE`; the value's own name says CVT |
| Toyota Probox 2010–2024 | 2 each (`1NZ-FE, A/T`) | engine-named, unchanged |
| Toyota Hiace 2010–2024 | 1–2 each (`Automatic transmission, Diesel, FR` …) | AT cars only |
| Toyota Corolla Axio / Fielder / Sport | 1–3 each | petrol CVT / 6MT cars |
| Toyota Crown 2018–2021 | 1 (ARS220 8AT) | a real automatic |
| Toyota Hilux, GR Corolla | 0 | waiting for a car (their own reasons; not this rule) |

## What this replay does not cover (new finding, BU-ENG-52)

**512 transmission-fluid values carry no remark at all** (the reader dropped the book's part heading). 322 of them sit
on a hybrid car, 201 of those on an e-CVT hybrid. A fluid *name* that says CVT is rescued by the rule (`Multidrive`),
but a capacity figure (`{unit: L, value: 3.7}`) and an `ATF WS` row name no version and still take the whole book — so
on a mixed book (Noah 56, Voxy 52, Aqua 30, Harrier 28, Prius 28, Sienta 26, Crown 24 …) the petrol and the hybrid
figures can land on both kinds of car. That is a reader/question problem, not the placement rule's own; it is written up
as BU-ENG-52 in `docs/manuals-bulk-upload-audit.md` with its one fix.

## How it was run

A throwaway vitest in `packages/vehicle-catalog-core` (deleted after the run) imported the package rule as the new rule
and the deploy copy as the old one, fetched the live books / values / cars read-only through the project's REST API
(service key, `Range` paging, no writes), rebuilt every book's scope with the worker's own `loadVersions` +
`versionsInYears` filter, and compared each value's old and new ticks. The full per-book table is not kept: it is empty.
