-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration):
-- the Toyota Roomy 2021 owner's manual was uploaded before books kept months, so its dates read "2020 – now" and
-- reached the Roomy built until August 2020. It is the book for the Roomy built from September 2020 (the
-- catalogue's 2020 Roomy versions start then; the June 2021 maintenance list got the same fix). The 2 values it
-- had ticked on the older Roomy are the same as the 2019 book's, so no car value changes.
UPDATE public.maintenance_manual
SET month_from = 9, updated_at = now()
WHERE title ILIKE '%roomy 2021 owner%' AND year_from = 2020 AND month_from IS NULL;

UPDATE public.maintenance_manual_spec_row s
SET version_ids = ARRAY(
      SELECT v FROM unnest(s.version_ids) AS v
      JOIN public.vehicle_catalog vc ON vc.id = v
      JOIN public.maintenance_manual m ON m.id = s.manual_id
      WHERE m.year_from IS NULL OR (
        (COALESCE(vc.production_start_year, 0) * 12 + COALESCE(vc.production_start_month, 1)) <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
        AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12)) >= (m.year_from * 12 + COALESCE(m.month_from, 1)))),
    updated_at = now()
WHERE s.manual_id IN (SELECT id FROM public.maintenance_manual WHERE title ILIKE '%roomy 2021 owner%')
  AND EXISTS (
    SELECT 1 FROM unnest(s.version_ids) AS v JOIN public.vehicle_catalog vc ON vc.id = v JOIN public.maintenance_manual m ON m.id = s.manual_id
    WHERE NOT (
      (COALESCE(vc.production_start_year, 0) * 12 + COALESCE(vc.production_start_month, 1)) <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
      AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12)) >= (m.year_from * 12 + COALESCE(m.month_from, 1))));
