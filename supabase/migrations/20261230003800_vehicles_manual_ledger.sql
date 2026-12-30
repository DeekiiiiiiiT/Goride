-- Vehicles on one ledger, steps 2, 3 and 5: which cars a manual backs, placeholders give way, and the job that keeps it so.
-- docs/plans/vehicles-one-ledger.md
-- Undo: unschedule 'catalog-sync', drop the triggers, view and tables below, then set placeholder cars back
--   (status = split_part(status_reason, ':', 2) where status_reason like 'placeholder_hidden:%').
SET lock_timeout = '5s';

-- ---------------------------------------------------------------- 1. which cars a manual row covers
CREATE TABLE IF NOT EXISTS public.maintenance_manual_spec_row_car (
  spec_row_id uuid NOT NULL REFERENCES public.maintenance_manual_spec_row(id) ON DELETE CASCADE,
  vehicle_catalog_id uuid NOT NULL REFERENCES public.vehicle_catalog(id) ON DELETE RESTRICT,
  PRIMARY KEY (spec_row_id, vehicle_catalog_id)
);
CREATE INDEX IF NOT EXISTS maintenance_manual_spec_row_car_car_idx
  ON public.maintenance_manual_spec_row_car (vehicle_catalog_id);
ALTER TABLE public.maintenance_manual_spec_row_car ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maintenance_manual_spec_row_car FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.maintenance_manual_spec_row_car TO service_role;
COMMENT ON TABLE public.maintenance_manual_spec_row_car IS
  'Manual row to car, as real links. Kept in step with maintenance_manual_spec_row.version_ids by a trigger; never written by hand.';

CREATE OR REPLACE FUNCTION private.mm_spec_row_cars_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  DELETE FROM public.maintenance_manual_spec_row_car c
  WHERE c.spec_row_id = NEW.id
    AND NOT (c.vehicle_catalog_id = ANY (coalesce(NEW.version_ids, '{}'::uuid[])));
  INSERT INTO public.maintenance_manual_spec_row_car (spec_row_id, vehicle_catalog_id)
  SELECT NEW.id, v.id
  FROM public.vehicle_catalog v
  WHERE v.id = ANY (coalesce(NEW.version_ids, '{}'::uuid[]))
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.mm_spec_row_cars_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mm_spec_row_cars_sync ON public.maintenance_manual_spec_row;
CREATE TRIGGER mm_spec_row_cars_sync
  AFTER INSERT OR UPDATE OF version_ids ON public.maintenance_manual_spec_row
  FOR EACH ROW EXECUTE FUNCTION private.mm_spec_row_cars_sync();

INSERT INTO public.maintenance_manual_spec_row_car (spec_row_id, vehicle_catalog_id)
SELECT DISTINCT s.id, v.id
FROM public.maintenance_manual_spec_row s
CROSS JOIN LATERAL unnest(s.version_ids) AS x(id)
JOIN public.vehicle_catalog v ON v.id = x.id
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- 2. the badge, always worked out
CREATE OR REPLACE VIEW public.vehicle_manual_status
WITH (security_invoker = true) AS
WITH backed AS (
  SELECT c.vehicle_catalog_id AS id
  FROM public.maintenance_manual_spec_row_car c
  JOIN public.maintenance_manual_spec_row s ON s.id = c.spec_row_id AND s.status = 'active'
  JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status = 'checked'
  UNION
  SELECT v.id
  FROM public.vehicle_catalog v
  JOIN public.maintenance_manual m ON m.id = v.added_from_manual_id AND m.status = 'checked'
)
SELECT v.id AS vehicle_catalog_id, v.make, v.model,
       CASE
         WHEN b.id IS NOT NULL THEN 'verified'
         WHEN v.status_reason IN ('no_manual_for_years', 'placeholder_in_use') THEN 'other_years'
         ELSE 'none'
       END AS manual_status
FROM public.vehicle_catalog_live v
LEFT JOIN backed b ON b.id = v.id;
REVOKE ALL ON public.vehicle_manual_status FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vehicle_manual_status TO service_role;
COMMENT ON VIEW public.vehicle_manual_status IS
  'Verified by manual, worked out from checked manuals: verified, other_years (a manual exists for the model, not for these years) or none.';

-- One answer for every screen: the verified cars, the cars whose years have no manual, and each model's totals.
CREATE OR REPLACE FUNCTION public.catalog_manual_index()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH s AS MATERIALIZED (SELECT * FROM public.vehicle_manual_status)
  SELECT jsonb_build_object(
    'verified', coalesce((SELECT jsonb_agg(vehicle_catalog_id) FROM s WHERE manual_status = 'verified'), '[]'::jsonb),
    'other_years', coalesce((SELECT jsonb_agg(vehicle_catalog_id) FROM s WHERE manual_status = 'other_years'), '[]'::jsonb),
    'models', coalesce((
      SELECT jsonb_object_agg(k, jsonb_build_array(verified, total))
      FROM (
        SELECT lower(btrim(make)) || '|' || lower(btrim(model)) AS k,
               count(*) FILTER (WHERE manual_status = 'verified') AS verified,
               count(*) AS total
        FROM s GROUP BY 1
      ) g WHERE verified > 0
    ), '{}'::jsonb)
  );
$function$;
REVOKE ALL ON FUNCTION public.catalog_manual_index() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_manual_index() TO service_role;

-- The car page and the totals say the same as the badge.
DO $agree$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT replace(pg_get_functiondef('public.catalog_verification(uuid[])'::regprocedure), chr(13), '') INTO v_def;
  v_new := replace(v_def, 'm.status <> ''rejected''', 'm.status = ''checked''');
  v_new := regexp_replace(
    v_new,
    'WHEN EXISTS \(SELECT 1 FROM vals v WHERE v\.car_id = c\.id\) THEN ''partly''\s+WHEN c\.added_from_manual_id IS NOT NULL THEN ''added_from_manual''',
    'WHEN EXISTS (SELECT 1 FROM vals v WHERE v.car_id = c.id) THEN ''partly''
      WHEN EXISTS (SELECT 1 FROM added a WHERE a.car_id = c.id) THEN ''added_from_manual''
      WHEN EXISTS (SELECT 1 FROM public.vehicle_manual_status ms WHERE ms.vehicle_catalog_id = c.id AND ms.manual_status = ''verified'') THEN ''partly'''
  );
  IF v_new NOT LIKE '%vehicle_manual_status%' THEN
    RAISE EXCEPTION 'catalog_verification was not changed: its status lines have moved';
  END IF;
  EXECUTE v_new;

  SELECT replace(pg_get_functiondef('public.catalog_verification_summary()'::regprocedure), chr(13), '') INTO v_def;
  v_new := regexp_replace(
    v_def,
    'WITH proven AS \(.*?\), noted AS \(',
    'WITH proven AS (
    -- The same answer as the badge on every screen.
    SELECT ms.vehicle_catalog_id AS id FROM public.vehicle_manual_status ms WHERE ms.manual_status = ''verified''
  ), noted AS ('
  );
  v_new := replace(v_new, 'FROM public.vehicle_catalog vc', 'FROM public.vehicle_catalog_live vc');
  IF v_new NOT LIKE '%vehicle_manual_status%' THEN
    RAISE EXCEPTION 'catalog_verification_summary was not changed: its first part has moved';
  END IF;
  EXECUTE v_new;
END
$agree$;

-- ---------------------------------------------------------------- 3. placeholders give way to the manual
CREATE OR REPLACE FUNCTION private.frame_code_key(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  -- KDJ150 and KDJ150W are the same frame code; the wagon W is optional.
  SELECT nullif(regexp_replace(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'W$', ''), '');
$function$;

/*
  What each car of a make should be, worked out from the checked manuals. Safe to run again at any time.
  Only a car whose own model has a checked manual is judged:
    keep   a manual backs or covers it
    years  a manual of the make prints its frame code, so the car is real, but no manual is for its years
    person it has parts, schedules or a Fleet or Plug car: a person decides, never this function
    hide   none of the above: placeholder data
  A placeholder it hid comes back when a manual covers it, or when its model no longer has a checked manual.
*/
CREATE OR REPLACE FUNCTION private.car_twin_key(v public.vehicle_catalog)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  -- What makes two versions the same car. Tyres, brakes and fuel grade are facts about a car, not which car it is.
  -- An engine code settles the fuel; without one, petrol and hybrid stay two cars.
  SELECT concat_ws('|',
    lower(btrim(v.make)), lower(btrim(v.model)), coalesce(private.frame_code_key(v.chassis_code), ''),
    coalesce(lower(nullif(btrim(v.engine_code), '')), 'fuel:' || lower(coalesce(v.fuel_type, ''))),
    lower(btrim(coalesce(v.engine_type, ''))), lower(btrim(coalesce(v.drivetrain, ''))), lower(btrim(coalesce(v.transmission, ''))),
    lower(btrim(coalesce(v.body_type, ''))), lower(btrim(coalesce(v.trim_series, ''))), lower(btrim(coalesce(v.catalog_trim, ''))),
    lower(btrim(coalesce(v.full_model_code, ''))), lower(btrim(coalesce(v.emissions_prefix, ''))), lower(btrim(coalesce(v.trim_suffix_code, ''))),
    lower(coalesce(v.vehicle_class, 'car')), coalesce(v.market, ''), lower(coalesce(v.final_drive, '')), lower(coalesce(v.starter_type, '')),
    coalesce(v.production_start_year, 0) * 12 + coalesce(v.production_start_month, 1),
    coalesce(v.production_end_year, 9999) * 12 + coalesce(v.production_end_month, 12));
$function$;

REVOKE ALL ON FUNCTION private.car_twin_key(public.vehicle_catalog) FROM PUBLIC, anon, authenticated;

-- The same car, live, under another id.
CREATE OR REPLACE FUNCTION private.vehicle_live_twin(p_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT v.id FROM public.vehicle_catalog c
  JOIN public.vehicle_catalog v ON lower(btrim(v.make)) = lower(btrim(c.make)) AND lower(btrim(v.model)) = lower(btrim(c.model))
  WHERE c.id = p_id AND v.id <> c.id AND v.status <> 'retired' AND v.merged_into_id IS NULL
    AND private.car_twin_key(v) = private.car_twin_key(c)
  LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION private.vehicle_live_twin(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.catalog_placeholder_pass(p_make text DEFAULT NULL, p_apply boolean DEFAULT false)
RETURNS TABLE (vehicle_catalog_id uuid, car text, decision text, changed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_status text;
  v_reason text;
BEGIN
  FOR r IN
    WITH books AS MATERIALIZED (
      SELECT m.id, m.model, m.models, m.model_codes, lower(btrim(m.make)) AS mk
      FROM public.maintenance_manual m
      WHERE m.status = 'checked' AND m.make IS NOT NULL
        AND (p_make IS NULL OR lower(btrim(m.make)) = lower(btrim(p_make)))
    ), cars AS MATERIALIZED (
      SELECT v.id, v.make, v.model, v.chassis_code, v.production_start_year, v.status, v.status_reason,
             lower(btrim(v.make)) AS mk, private.frame_code_key(v.chassis_code) AS frame
      FROM public.vehicle_catalog v
      LEFT JOIN public.vehicle_manual_status ms ON ms.vehicle_catalog_id = v.id
      WHERE v.merged_into_id IS NULL
        AND (p_make IS NULL OR lower(btrim(v.make)) = lower(btrim(p_make)))
        AND (v.status <> 'retired' OR v.status_reason LIKE 'placeholder_hidden:%')
        AND (ms.manual_status IS DISTINCT FROM 'verified' OR v.status_reason IS NOT NULL)
    ), judged AS MATERIALIZED (
      SELECT c.*,
             EXISTS (SELECT 1 FROM books b WHERE b.mk = c.mk AND private.mm_same_book_model(b.model, b.models, c.model)) AS has_book,
             EXISTS (
               SELECT 1 FROM public.maintenance_manual_spec_row_car sc
               JOIN public.maintenance_manual_spec_row s ON s.id = sc.spec_row_id AND s.status = 'active'
               JOIN books b ON b.id = s.manual_id
               WHERE sc.vehicle_catalog_id = c.id
             ) OR EXISTS (
               SELECT 1 FROM public.vehicle_catalog v JOIN books b ON b.id = v.added_from_manual_id WHERE v.id = c.id
             ) AS backed
      FROM cars c
    )
    SELECT j.id, j.status, j.status_reason,
           concat_ws(' ', j.make, j.model, j.chassis_code, j.production_start_year) AS car,
           CASE
             WHEN NOT j.has_book THEN 'no_book'
             -- A book still being read or waiting for its check covers the car: it must stay in sight for that book.
             WHEN EXISTS (
               SELECT 1 FROM public.maintenance_manual m
               WHERE m.status IN ('reading', 'waiting_check') AND lower(btrim(m.make)) = j.mk
                 AND private.mm_same_book_model(m.model, m.models, j.model)
                 AND public.mm_manual_covers_car(m.id, j.id) IS NULL
             ) THEN 'keep'
             WHEN j.backed OR EXISTS (
               SELECT 1 FROM books b
               WHERE b.mk = j.mk AND private.mm_same_book_model(b.model, b.models, j.model)
                 AND public.mm_manual_covers_car(b.id, j.id) IS NULL
             ) THEN 'keep'
             WHEN j.frame IS NOT NULL AND EXISTS (
               SELECT 1 FROM books b CROSS JOIN LATERAL unnest(b.model_codes) AS x(code)
               WHERE b.mk = j.mk AND private.frame_code_key(x.code) = j.frame
             ) THEN 'years'
             WHEN private.vehicle_catalog_in_use(j.id) THEN 'person'
             ELSE 'hide'
           END AS decision
    FROM judged j
    ORDER BY j.make, j.model, j.production_start_year, j.id
  LOOP
    IF r.decision = 'hide' THEN
      v_status := 'retired';
      v_reason := CASE WHEN r.status = 'retired' THEN r.status_reason ELSE 'placeholder_hidden:' || r.status END;
    ELSE
      v_status := CASE
        WHEN r.status = 'retired' THEN coalesce(nullif(split_part(r.status_reason, ':', 2), ''), 'active')
        ELSE r.status END;
      v_reason := CASE r.decision
        WHEN 'years' THEN 'no_manual_for_years'
        WHEN 'person' THEN 'placeholder_in_use'
        ELSE CASE
          WHEN r.status_reason LIKE 'placeholder_hidden:%' OR r.status_reason IN ('no_manual_for_years', 'placeholder_in_use') THEN NULL
          ELSE r.status_reason END
        END;
    END IF;

    vehicle_catalog_id := r.id;
    car := r.car;
    decision := r.decision;
    changed := v_status IS DISTINCT FROM r.status OR v_reason IS DISTINCT FROM r.status_reason;
    -- It was added again while this copy was hidden: this copy stays hidden.
    IF changed AND r.status = 'retired' AND v_status <> 'retired' AND private.vehicle_live_twin(r.id) IS NOT NULL THEN
      changed := false;
    END IF;
    IF changed AND p_apply THEN
      BEGIN
        UPDATE public.vehicle_catalog v
        SET status = v_status,
            status_reason = v_reason,
            retired_at = CASE WHEN v_status = 'retired' THEN coalesce(v.retired_at, now()) END,
            updated_at = now()
        WHERE v.id = r.id;
        IF r.status = 'retired' AND v_status <> 'retired' AND r.decision = 'keep' THEN
          -- The books were read while it was hidden: match it to them now.
          INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id) VALUES (r.id)
          ON CONFLICT ON CONSTRAINT maintenance_manual_car_match_pkey DO UPDATE SET queued_at = now(), attempts = 0, last_error = NULL;
        END IF;
      EXCEPTION WHEN unique_violation THEN
        -- The same car was added again while this copy was hidden: the copy stays hidden.
        changed := false;
      END;
    END IF;
    IF changed OR r.decision IN ('years', 'person', 'hide') THEN
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION private.vehicle_catalog_in_use(p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM fleet.vehicles x WHERE x.vehicle_catalog_uuid = p_id)
      OR EXISTS (SELECT 1 FROM explorer.user_vehicle x WHERE x.catalog_variant_id = p_id AND x.removed_at IS NULL)
      OR EXISTS (SELECT 1 FROM public.fleet_parts_notices x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.parts_sourcing_requests x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.part_listing x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.part_fitment x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.vehicle_oe_number x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.maintenance_task_templates x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.car_catalogue_page x WHERE x.vehicle_catalog_id = p_id)
      OR EXISTS (SELECT 1 FROM public.research_saved_page x WHERE x.vehicle_catalog_id = p_id);
$function$;
REVOKE ALL ON FUNCTION public.catalog_placeholder_pass(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_placeholder_pass(text, boolean) TO service_role;
REVOKE ALL ON FUNCTION private.vehicle_catalog_in_use(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- 4. a manual changes, everything follows
CREATE TABLE IF NOT EXISTS public.catalog_sync_job (
  make_key text PRIMARY KEY,
  why text NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now(),
  run_after timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  last_done_at timestamptz,
  waiting boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS catalog_sync_job_waiting_idx ON public.catalog_sync_job (run_after) WHERE waiting;
ALTER TABLE public.catalog_sync_job ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_sync_job FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.catalog_sync_job TO service_role;
COMMENT ON TABLE public.catalog_sync_job IS
  'One row per maker whose manuals changed. The worker works the cars out again from the manuals; running it twice changes nothing.';

CREATE OR REPLACE FUNCTION private.catalog_sync_queue(p_make text, p_why text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  INSERT INTO public.catalog_sync_job AS j (make_key, why)
  SELECT lower(btrim(p_make)), p_why
  WHERE nullif(btrim(p_make), '') IS NOT NULL
  ON CONFLICT (make_key) DO UPDATE
  SET why = excluded.why, queued_at = now(), run_after = now(), attempts = 0, last_error = NULL, waiting = true;
$function$;

CREATE OR REPLACE FUNCTION private.catalog_sync_on_manual()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  -- Each page read saves the book again with nothing new in it: no work for that.
  IF TG_OP = 'UPDATE' AND (OLD.status, OLD.make, OLD.model, OLD.models, OLD.model_codes, OLD.engine_codes, OLD.powertrain, OLD.market,
      OLD.year_from, OLD.year_to, OLD.month_from, OLD.month_to, OLD.platform_id, OLD.extra_platform_ids)
    IS NOT DISTINCT FROM (NEW.status, NEW.make, NEW.model, NEW.models, NEW.model_codes, NEW.engine_codes, NEW.powertrain, NEW.market,
      NEW.year_from, NEW.year_to, NEW.month_from, NEW.month_to, NEW.platform_id, NEW.extra_platform_ids) THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    PERFORM private.catalog_sync_queue(OLD.make, 'manual changed');
  END IF;
  -- A book still being read counts too: a hidden car it covers comes back into sight for it.
  IF TG_OP <> 'DELETE' THEN
    PERFORM private.catalog_sync_queue(NEW.make, CASE WHEN NEW.status = 'checked' THEN 'manual approved' ELSE 'manual added' END);
  END IF;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS catalog_sync_on_manual ON public.maintenance_manual;
CREATE TRIGGER catalog_sync_on_manual
  AFTER INSERT OR DELETE OR UPDATE OF status, make, model, models, model_codes, engine_codes, powertrain, market,
    year_from, year_to, month_from, month_to, platform_id, extra_platform_ids
  ON public.maintenance_manual
  FOR EACH ROW EXECUTE FUNCTION private.catalog_sync_on_manual();

-- A spreadsheet that adds a car to a model with a manual is judged too. A car a person types in is not hidden from them.
CREATE OR REPLACE FUNCTION private.catalog_sync_on_csv_car()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.maintenance_manual m
    WHERE m.status = 'checked' AND lower(btrim(m.make)) = lower(btrim(NEW.make))
      AND private.mm_same_book_model(m.model, m.models, NEW.model)
  ) THEN
    PERFORM private.catalog_sync_queue(NEW.make, 'cars uploaded');
  END IF;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS catalog_sync_on_csv_car ON public.vehicle_catalog;
CREATE TRIGGER catalog_sync_on_csv_car
  AFTER INSERT ON public.vehicle_catalog
  FOR EACH ROW WHEN (NEW.source = 'csv_import') EXECUTE FUNCTION private.catalog_sync_on_csv_car();

CREATE OR REPLACE FUNCTION public.catalog_sync_run(p_limit integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_done integer := 0;
  v_results jsonb := '[]'::jsonb;
BEGIN
  -- One run at a time. The job rows are not held while the cars are worked out: a manual being saved must not wait.
  IF NOT pg_try_advisory_xact_lock(hashtext('catalog_sync_run')) THEN
    RETURN 0;
  END IF;
  FOR r IN
    SELECT j.make_key, j.attempts, j.queued_at
    FROM public.catalog_sync_job j
    WHERE j.waiting AND j.run_after <= now()
    ORDER BY j.run_after
    LIMIT greatest(1, least(coalesce(p_limit, 3), 20))
  LOOP
    -- A car still being matched to its books may be about to be backed: wait for it, up to an hour.
    IF r.queued_at > now() - interval '1 hour' AND EXISTS (
      SELECT 1 FROM public.maintenance_manual_car_match q
      JOIN public.vehicle_catalog v ON v.id = q.vehicle_catalog_id
      WHERE lower(btrim(v.make)) = r.make_key AND q.last_error IS NULL
    ) THEN
      v_results := v_results || jsonb_build_object('make', r.make_key, 'queued', r.queued_at, 'how', 'wait');
      CONTINUE;
    END IF;
    BEGIN
      PERFORM count(*) FROM public.catalog_placeholder_pass(r.make_key, true);
      v_results := v_results || jsonb_build_object('make', r.make_key, 'queued', r.queued_at, 'how', 'done');
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      -- Nothing half done: this maker's changes are undone together and tried again later.
      v_results := v_results || jsonb_build_object('make', r.make_key, 'queued', r.queued_at, 'how', 'failed', 'error', left(SQLERRM, 500));
    END;
  END LOOP;

  -- A maker queued again meanwhile keeps its new turn. A row someone holds is being queued again right now: it is left
  -- waiting, never waited for (that manual may be waiting for a car this run holds).
  UPDATE public.catalog_sync_job j
  SET waiting = x.how <> 'done',
      last_done_at = CASE WHEN x.how = 'done' THEN now() ELSE j.last_done_at END,
      attempts = CASE x.how WHEN 'done' THEN 0 WHEN 'failed' THEN j.attempts + 1 ELSE j.attempts END,
      last_error = CASE x.how WHEN 'done' THEN NULL WHEN 'failed' THEN x.error ELSE j.last_error END,
      run_after = CASE x.how
        WHEN 'wait' THEN now() + interval '2 minutes'
        WHEN 'failed' THEN now() + make_interval(mins => least(60, (2 ^ least(j.attempts, 6))::integer))
        ELSE j.run_after END
  FROM jsonb_to_recordset(v_results) AS x(make text, queued timestamptz, how text, error text)
  CROSS JOIN LATERAL (
    SELECT k.make_key FROM public.catalog_sync_job k
    WHERE k.make_key = x.make AND k.queued_at = x.queued
    FOR UPDATE SKIP LOCKED
  ) free
  WHERE j.make_key = free.make_key;
  RETURN v_done;
END;
$function$;
REVOKE ALL ON FUNCTION private.catalog_sync_queue(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.catalog_sync_on_manual() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.catalog_sync_on_csv_car() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.catalog_sync_run(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_sync_run(integer) TO service_role;

-- Every maker with a checked manual is worked out once now, by the worker.
INSERT INTO public.catalog_sync_job (make_key, why)
SELECT DISTINCT lower(btrim(m.make)), 'first run'
FROM public.maintenance_manual m
WHERE m.status = 'checked' AND nullif(btrim(m.make), '') IS NOT NULL
ON CONFLICT (make_key) DO NOTHING;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('catalog-sync', '*/2 * * * *', 'select public.catalog_sync_run()');
  END IF;
END
$cron$;

NOTIFY pgrst, 'reload schema';
