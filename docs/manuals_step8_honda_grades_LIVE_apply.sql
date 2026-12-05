-- Manuals Step 8 (4 Dec 2026), R8-05: the engine size each specifications page is for, and the one car a Honda book
-- added without it.
--
-- Owner's paste copy. Run this whole file once in the Supabase SQL editor (project csfllzzastacofsvcdsc). It is the
-- migration file's own SQL plus the logbook line the editor does not add by itself. The committed migration
-- (supabase/migrations/20261204211347_mm_step8_honda_grades.sql) must never hold that line: `supabase db start` records
-- the version itself, and a second row makes CI's replay fail on the schema_migrations primary key.
--
-- 1. `page_engine_cc` — `{ pdf page → cc }`, filled by the browser at identify time from each specifications page's own
--    `仕様：<grade>` header (`仕様：13G` prints 排気量 1,317; `仕様：15X` / `RS` print 1,496). A page's figures then go only
--    on the car of that engine size. Null = the book has no such page (every Toyota book, and every book already
--    stored), so nothing about those books changes.
-- 2. The car the owner added from a Honda book at 20:25 (`5a7b0680…`) holds make + model only, because the book prints
--    no 型式 table for the add-car form to read. Its own book (30TZA6210) prints 排気量 1,496 and unleaded petrol, so
--    the car takes 1,496 cc / 1.5 L / Petrol. `engine_displacement_cc IS NULL` means a car already given a size is left
--    exactly as it is.
--
-- Read-only check before the paste:
--   select id, make, model, engine_displacement_cc, engine_displacement_l, engine_type, fuel_type
--     from public.vehicle_catalog where id = '5a7b0680-98b4-4459-9190-72a78733ba50';
-- and after it, expect 1496 / 1.5 / Petrol / Petrol. No rule-change row and no whole-book decide is needed: the map is
-- read when a book is placed, and the next decide of each book uses it.
--
-- Order: this SQL FIRST, then the server deploy. Every manual route selects `page_engine_cc` once the new fleet-ops is
-- live, so deploying before the column exists would fail every manual read.

alter table public.maintenance_manual add column if not exists page_engine_cc jsonb;

UPDATE public.vehicle_catalog
   SET engine_displacement_cc = 1496,
       engine_displacement_l = 1.5,
       engine_type = 'Petrol',
       fuel_type = 'Petrol'
 WHERE id = '5a7b0680-98b4-4459-9190-72a78733ba50'
   AND engine_displacement_cc IS NULL;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204211347', 'mm_step8_honda_grades') ON CONFLICT (version) DO NOTHING;
