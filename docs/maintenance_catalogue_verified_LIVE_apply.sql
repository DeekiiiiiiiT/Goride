-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. Migration 20261128203353_mm_catalogue_verified_by_manual; last line = logbook.

-- Verified vs unverified catalogue (owner, 28 Nov 2026).
--
-- "My catalogue is rough data from AI … the vehicles in the catalogue should be seen as unverified until the
-- corresponding manual actually verifies it." Nothing changes for the apps; inside Dominion every car and every
-- figure says whether a maker's manual stands behind it.
--
-- A car is
--   added_from_manual  when it was created from a manual (the manual described a version the catalogue lacked),
--   verified           when an approved value of a manual that is not rejected is on it,
--   unverified         otherwise (the AI placeholder catalogue).
-- A figure is verified when an approved manual value wrote it (the same rows, so nothing is copied).

ALTER TABLE public.vehicle_catalog
  ADD COLUMN IF NOT EXISTS added_from_manual_id uuid REFERENCES public.maintenance_manual(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.vehicle_catalog.added_from_manual_id IS
  'The manual this version was created from (the manual described it and the catalogue lacked it). Verified from the start.';

-- The one car added from a manual before this column existed: the 2018–2020 Roomy 1KR-VET turbo (2019 Roomy book).
UPDATE public.vehicle_catalog vc
SET added_from_manual_id = m.id
FROM public.maintenance_manual m
WHERE vc.added_from_manual_id IS NULL
  AND vc.make = 'Toyota' AND vc.model = 'Roomy' AND vc.engine_code = '1KR-VET'
  AND vc.production_start_year = 2018 AND vc.production_start_month = 11
  AND m.title ILIKE '%roomy 2019%' AND m.status <> 'rejected';

-- Per car: its status, the manuals behind it and the figures they wrote. Null ids → every car with a manual value.
CREATE OR REPLACE FUNCTION public.catalog_verification(p_ids uuid[])
RETURNS TABLE (vehicle_catalog_id uuid, status text, manuals jsonb, fields jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH cars AS (
    SELECT vc.id, vc.added_from_manual_id
    FROM public.vehicle_catalog vc
    WHERE vc.id = ANY (p_ids)
  ), vals AS (
    SELECT c.id AS car_id, m.id AS manual_id, m.title, m.checked_at, s.kind, s.key,
           s.evidence_page - COALESCE(m.page_offset, 0) AS printed_page
    FROM cars c
    JOIN public.maintenance_manual_spec_row s ON s.status = 'active' AND c.id = ANY (s.version_ids)
    JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status <> 'rejected'
  )
  SELECT
    c.id,
    CASE
      WHEN c.added_from_manual_id IS NOT NULL THEN 'added_from_manual'
      WHEN EXISTS (SELECT 1 FROM vals v WHERE v.car_id = c.id) THEN 'verified'
      ELSE 'unverified'
    END,
    COALESCE((
      SELECT jsonb_agg(DISTINCT jsonb_build_object('id', v.manual_id, 'title', v.title, 'checked_at', v.checked_at))
      FROM vals v WHERE v.car_id = c.id
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind', v.kind, 'key', v.key, 'manual_id', v.manual_id, 'title', v.title, 'printed_page', v.printed_page)
                       ORDER BY v.kind, v.key)
      FROM vals v WHERE v.car_id = c.id
    ), '[]'::jsonb)
  FROM cars c;
$$;

-- The whole catalogue at a glance: models and versions verified by a manual.
CREATE OR REPLACE FUNCTION public.catalog_verification_summary()
RETURNS TABLE (models_total integer, models_verified integer, versions_total integer, versions_verified integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH proven AS (
    SELECT DISTINCT v AS id
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status <> 'rejected'
    CROSS JOIN LATERAL unnest(s.version_ids) AS v
    WHERE s.status = 'active'
    UNION
    SELECT id FROM public.vehicle_catalog WHERE added_from_manual_id IS NOT NULL
  ), cars AS (
    SELECT vc.id, lower(btrim(vc.make)) || '|' || lower(btrim(vc.model)) AS model_key, (p.id IS NOT NULL) AS ok
    FROM public.vehicle_catalog vc
    LEFT JOIN proven p ON p.id = vc.id
    WHERE vc.make IS NOT NULL AND vc.model IS NOT NULL
  )
  SELECT
    count(DISTINCT model_key)::integer,
    count(DISTINCT model_key) FILTER (WHERE ok)::integer,
    count(*)::integer,
    count(*) FILTER (WHERE ok)::integer
  FROM cars;
$$;

REVOKE ALL ON FUNCTION public.catalog_verification(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.catalog_verification_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_verification(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.catalog_verification_summary() TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128203353', 'mm_catalogue_verified_by_manual') ON CONFLICT (version) DO NOTHING;
