-- Manuals Step 8 item 3 (4 Dec 2026), R8-02: the Honda Fit GE6 row's production end is wrong.
--
-- The catalogue ends the GE6 Fit (1,339 cc petrol, L13A) in Sep 2010 — the month the GP1 Fit Hybrid went on sale. But
-- the GE car was sold beside the hybrid until the GK arrived. The owner's own books prove it: 30TF06400 was made in
-- Aug 2012 and every GE book prints 排気量 1,339. With the end left at Sep 2010 that book falls inside no GE6 year, and
-- the only Fit family whose years still hold Aug 2012 is the 1,339 cc HYBRID GP1, which the book's own petrol figure
-- rules out — so Roam would answer "not in your catalogue" and add a car the catalogue already has (R8-02 measured
-- this on the file dates of all 21 Fit books).
--
-- The GE Fit was built until Aug 2013 (the GK went on sale in Sep 2013). Only the end changes: the row's start
-- (2007-10), its engine, its market and its platform stay as they are. No rule change and no whole-book decide is
-- needed — the matcher reads these years at identify time.
--
-- Paste copy, with the logbook line: docs/manuals_step8_honda_match_LIVE_apply.sql.

UPDATE public.vehicle_catalog
   SET production_end_year = 2013,
       production_end_month = 8
 WHERE make = 'Honda'
   AND model = 'Fit'
   AND upper(chassis_code) = 'GE6'
   AND production_start_year = 2007
   AND production_start_month = 10;
