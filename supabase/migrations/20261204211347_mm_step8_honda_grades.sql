-- Manuals Step 8 (4 Dec 2026), R8-05 (docs/manuals-self-running-audit.md §4 "R8-05 planned"): a Honda book names its
-- engine on each specifications page, and one catalogue car was added from a book without the facts that book prints.
--
-- 1. `page_engine_cc` — the engine size each specifications page is for, `{ pdf page → cc }`. A Honda Fit book heads
--    every specifications page with its grade (`仕様：13G`, `仕様：15X`, `仕様：RS`, `仕様：Hybrid RS`) and one page of
--    that grade prints its 排気量 (`仕様：13G` 1,317, `仕様：15X` / `RS` 1,496). The browser reads the map at identify time
--    (identifyFile.ts), the upload keeps it here, and the placement rule puts a page's figure only on the car of that
--    engine size — the 13G's tyres are not the RS's. Null (every book stored before this, and every Toyota book, whose
--    pages print no 仕様：<grade> header) means no page narrows by size, so every older tick is unchanged.
--    Jsonb, because the keys are PDF page numbers and the values engine sizes; no query reads inside it.
--
-- 2. The car the owner added from a Honda book at 20:25 (`5a7b0680…`, "Add car to catalogue") carries make + model only:
--    the book prints no 型式 table, so nothing filled its engine size, engine type or fuel. Its own book (30TZA6210,
--    the newer 1.5 petrol Fit) prints `排気量 1,496` and unleaded petrol, so the car takes 1,496 cc / 1.5 L / Petrol.
--    `engine_displacement_cc IS NULL` keeps the row untouched if a book or the owner has since filled it.
--
-- Paste copy, with the logbook line: docs/manuals_step8_honda_grades_LIVE_apply.sql.

alter table public.maintenance_manual add column if not exists page_engine_cc jsonb;

UPDATE public.vehicle_catalog
   SET engine_displacement_cc = 1496,
       engine_displacement_l = 1.5,
       engine_type = 'Petrol',
       fuel_type = 'Petrol'
 WHERE id = '5a7b0680-98b4-4459-9190-72a78733ba50'
   AND engine_displacement_cc IS NULL;
