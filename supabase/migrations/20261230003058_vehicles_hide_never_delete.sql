-- Vehicles on one ledger, step 1: a car is hidden, never lost.
-- docs/plans/vehicles-one-ledger.md
--   1. vehicle_catalog_live: the one list of cars to show. Lists, pickers and counts read it; one car by ID reads the table.
--   2. A car that anything still names cannot be deleted.
--   3. mm_remove_book_cars hides instead of deleting.
--   4. fleet.vehicles and fleet_parts_notices get a real link to the car.
-- Undo: drop the view, trigger, generated column and link; the old function bodies are in 20261202215954 and earlier files.
SET lock_timeout = '5s';

-- ---------------------------------------------------------------- 1. the cars to show
-- Lists its columns once: a new vehicle_catalog column needs this view made again.
CREATE OR REPLACE VIEW public.vehicle_catalog_live
WITH (security_invoker = true) AS
SELECT *
FROM public.vehicle_catalog
WHERE coalesce(status, 'active') <> 'retired'
  AND merged_into_id IS NULL;

REVOKE ALL ON public.vehicle_catalog_live FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vehicle_catalog_live TO service_role;
COMMENT ON VIEW public.vehicle_catalog_live IS
  'Cars to show. Every list, picker and count reads this; hidden and merged cars are left out.';

-- Functions that list, search or count cars read the view. Functions that open one car by ID keep the table.
DO $swap$
DECLARE
  v_name text;
  v_fn record;
  v_new text;
  v_names text[] := ARRAY[
    'admin_body_families', 'admin_catalog_master_part', 'admin_catalog_master_search', 'admin_parts_overview',
    'admin_platform', 'admin_platforms', 'assert_group_fit_allowed', 'catalog_blast_radius', 'catalog_coverage_matrix',
    'catalog_note_rule_counts', 'catalog_research_screen_summary', 'find_parts_car_lines', 'guided_fit_rows',
    'job_fit_count', 'job_fit_models', 'list_self_serve_engine_families', 'maintenance_manual_refresh_progress',
    'maintenance_rule_fits_family', 'maintenance_rules_share_a_car', 'mm_superseded_cars',
    'part_match_catalog_completeness', 'part_match_health', 'parts_catalog_coverage', 'rules_reach',
    'self_serve_engine_family_detail', 'self_serve_part_add_preview', 'self_serve_part_lookup',
    'self_serve_recent_row_enrichment', 'self_serve_sister_vehicles'
  ];
BEGIN
  FOREACH v_name IN ARRAY v_names LOOP
    FOR v_fn IN
      SELECT p.oid, pg_get_functiondef(p.oid) AS def
      FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proname = v_name
    LOOP
      v_new := regexp_replace(
        v_fn.def,
        '((?:from|join)\s+public\.vehicle_catalog)(?![a-z_])',
        '\1_live',
        'gi'
      );
      IF v_new <> v_fn.def THEN
        EXECUTE v_new;
      END IF;
    END LOOP;
  END LOOP;
END
$swap$;

-- ---------------------------------------------------------------- 2. no car is lost by a delete
CREATE OR REPLACE FUNCTION private.vehicle_catalog_keep_used()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM fleet.vehicles x WHERE x.vehicle_catalog_id = OLD.id::text)
     OR EXISTS (SELECT 1 FROM public.part_listing x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.part_fitment x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.vehicle_oe_number x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.catalog_spec_value x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.catalog_spec_value_option x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.vehicle_tyre x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.vehicle_bulb x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.maintenance_task_templates x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.car_catalogue_page x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.car_catalogue_section x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.research_saved_page x WHERE x.vehicle_catalog_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.maintenance_manual_spec_row x WHERE x.version_ids @> ARRAY[OLD.id])
  THEN
    RAISE EXCEPTION 'This car still has records. Hide it instead of deleting it.'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION private.vehicle_catalog_keep_used() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS vehicle_catalog_keep_used ON public.vehicle_catalog;
CREATE TRIGGER vehicle_catalog_keep_used
  BEFORE DELETE ON public.vehicle_catalog
  FOR EACH ROW EXECUTE FUNCTION private.vehicle_catalog_keep_used();

-- The links themselves refuse too, so no later code can wipe a car's records by deleting the car.
DO $links$
DECLARE
  v_table text;
  v_name text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'catalog_spec_value', 'catalog_spec_value_option', 'vehicle_tyre', 'vehicle_bulb', 'vehicle_oe_number',
    'part_listing', 'part_fitment', 'maintenance_task_templates', 'car_catalogue_page', 'car_catalogue_section',
    'car_part_place', 'research_saved_page'
  ] LOOP
    v_name := v_table || '_vehicle_catalog_id_fkey';
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_table, v_name);
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (vehicle_catalog_id) REFERENCES public.vehicle_catalog(id) ON DELETE RESTRICT NOT VALID', v_table, v_name);
    EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', v_table, v_name);
  END LOOP;
END
$links$;

-- A hidden car never blocks the same car from being added again.
DO $identity$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_indexdef('public.idx_vehicle_catalog_variant_identity'::regclass) INTO v_def;
  IF v_def NOT ILIKE '% WHERE %' THEN
    DROP INDEX public.idx_vehicle_catalog_variant_identity;
    EXECUTE v_def || ' WHERE (status <> ''retired''::text AND merged_into_id IS NULL)';
  END IF;
END
$identity$;

-- ---------------------------------------------------------------- 3. the books' own clean-up hides
DO $hide$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT replace(pg_get_functiondef(p.oid), chr(13), '') INTO v_def
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'mm_remove_book_cars';

  IF v_def !~* 'delete from public\.vehicle_catalog' THEN
    RETURN;
  END IF;
  -- The branch for a car nobody uses: from its BEGIN to its END, becomes "hide it".
  v_new := regexp_replace(
    v_def,
    'ELSE\s+BEGIN\s+UPDATE public\.maintenance_manual_spec_row SET version_ids.*?v_how := ''hidden'';\s+END;\s+END IF;',
    -- Its own reason, not "placeholder_hidden": a person removed it, so the automatic pass never brings it back.
    'ELSE
      UPDATE public.maintenance_manual_spec_row SET version_ids = array_remove(version_ids, v_id) WHERE v_id = ANY (version_ids);
      UPDATE public.vehicle_catalog
         SET status = ''retired'', status_reason = ''removed_by_person:'' || v_car.status,
             retired_at = now(), updated_at = now()
       WHERE id = v_id;
      v_how := ''hidden'';
    END IF;'
  );
  IF v_new = v_def OR v_new ~* 'delete from public\.vehicle_catalog' THEN
    RAISE EXCEPTION 'mm_remove_book_cars was not changed: its delete branch has moved';
  END IF;
  EXECUTE v_new;
END
$hide$;

-- ---------------------------------------------------------------- 4. real links
-- The text column stays for the apps that write it. The database reads it into a UUID and checks that car exists.
ALTER TABLE fleet.vehicles
  ADD COLUMN IF NOT EXISTS vehicle_catalog_uuid uuid
  GENERATED ALWAYS AS (
    CASE WHEN vehicle_catalog_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN vehicle_catalog_id::uuid END
  ) STORED;

ALTER TABLE fleet.vehicles DROP CONSTRAINT IF EXISTS fleet_vehicles_vehicle_catalog_fkey;
ALTER TABLE fleet.vehicles
  ADD CONSTRAINT fleet_vehicles_vehicle_catalog_fkey
  FOREIGN KEY (vehicle_catalog_uuid) REFERENCES public.vehicle_catalog(id) ON DELETE RESTRICT NOT VALID;
CREATE INDEX IF NOT EXISTS fleet_vehicles_vehicle_catalog_uuid_idx ON fleet.vehicles (vehicle_catalog_uuid);

ALTER TABLE public.fleet_parts_notices DROP CONSTRAINT IF EXISTS fleet_parts_notices_vehicle_catalog_fkey;
ALTER TABLE public.fleet_parts_notices
  ADD CONSTRAINT fleet_parts_notices_vehicle_catalog_fkey
  FOREIGN KEY (vehicle_catalog_id) REFERENCES public.vehicle_catalog(id) ON DELETE RESTRICT NOT VALID;

ALTER TABLE fleet.vehicles VALIDATE CONSTRAINT fleet_vehicles_vehicle_catalog_fkey;
ALTER TABLE public.fleet_parts_notices VALIDATE CONSTRAINT fleet_parts_notices_vehicle_catalog_fkey;

NOTIFY pgrst, 'reload schema';
