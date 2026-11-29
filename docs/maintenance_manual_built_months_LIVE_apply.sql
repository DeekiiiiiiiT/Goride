-- A manual speaks for cars BUILT in a run of months, not only model years (owner, 28 Nov 2026). The Japanese
-- Roomy book's first edition is 1 Nov 2018 and the catalogue's 2016 Roomy ends Aug 2020, so the book is for cars
-- built Nov 2018 – Aug 2020, never the Sep 2020 updated Roomy that shares the year 2020.
--
-- year_from / year_to stay as they are; these two add the month on each end. Null = month not known (year only).

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS month_from smallint,
  ADD COLUMN IF NOT EXISTS month_to smallint;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'maintenance_manual_month_from_range') THEN
    ALTER TABLE public.maintenance_manual
      ADD CONSTRAINT maintenance_manual_month_from_range CHECK (month_from IS NULL OR month_from BETWEEN 1 AND 12);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'maintenance_manual_month_to_range') THEN
    ALTER TABLE public.maintenance_manual
      ADD CONSTRAINT maintenance_manual_month_to_range CHECK (month_to IS NULL OR month_to BETWEEN 1 AND 12);
  END IF;
END $$;

COMMENT ON COLUMN public.maintenance_manual.month_from IS
  'Month of year_from the document''s cars were first built (from its first-edition date and the catalogue). Null = year only.';
COMMENT ON COLUMN public.maintenance_manual.month_to IS
  'Month of year_to the last cars it speaks for were built (end of the catalogue version). Null = year only or still made.';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128143143', 'mm_manual_built_months') ON CONFLICT (version) DO NOTHING;
