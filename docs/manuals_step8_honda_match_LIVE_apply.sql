-- Manuals Step 8 item 3 (4 Dec 2026), R8-02: the Honda Fit GE6 row's production end is wrong.
--
-- Owner's paste copy. Run this whole file once in the Supabase SQL editor (project csfllzzastacofsvcdsc). It is the
-- migration file's own SQL plus the logbook line the editor does not add by itself. The committed migration
-- (supabase/migrations/20261204200249_mm_step8_honda_match.sql) must never hold that line: `supabase db start` records
-- the version itself, and a second row makes CI's replay fail on the schema_migrations primary key.
--
-- What it fixes: the catalogue ends the GE6 Fit (1,339 cc petrol, L13A) in Sep 2010, the month the GP1 Fit Hybrid went
-- on sale — but the GE car was sold beside the hybrid until the GK arrived. The owner's own books prove it: 30TF06400
-- was made in Aug 2012, and every GE book prints 排気量 1,339. With the end left at Sep 2010 that book falls inside no
-- GE6 year, and the only Fit family whose years still hold Aug 2012 is the 1,339 cc HYBRID GP1, which the book's own
-- petrol figure rules out — so Roam would answer "not in your catalogue" and add a car it already has.
--
-- The GE Fit was built until Aug 2013 (the GK went on sale in Sep 2013). Only the end changes: the row's start
-- (2007-10), its engine, its market and its platform stay as they are. Read-only check before the paste:
--   select id, chassis_code, engine_displacement_cc, engine_type, production_start_year, production_start_month,
--          production_end_year, production_end_month
--     from public.vehicle_catalog
--    where make = 'Honda' and model = 'Fit' and upper(chassis_code) = 'GE6';
-- and after it, expect 2013 / 8. No rule-change row and no whole-book decide is needed: the matcher reads these years
-- at identify time.

UPDATE public.vehicle_catalog
   SET production_end_year = 2013,
       production_end_month = 8
 WHERE make = 'Honda'
   AND model = 'Fit'
   AND upper(chassis_code) = 'GE6'
   AND production_start_year = 2007
   AND production_start_month = 10;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204200249', 'mm_step8_honda_match') ON CONFLICT (version) DO NOTHING;
