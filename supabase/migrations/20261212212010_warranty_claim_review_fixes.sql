-- Owner 12 Dec, review fixes on warranty + claims.
--  1. A service with no known date gets no warranty end date (it used to fall back to the day it was logged).
--  2. Claims know where they came from: 'log_service' (the "This is a warranty replacement" answer) or 'history'
--     (Log a claim). When the replacement job is voided (Edit service re-posts, or the service is deleted), a
--     Log service claim goes away with it and comes back only if the re-posted job still says so; a claim logged
--     by hand just loses its link to the voided job.
--  3. Linking a free replacement to a claim that was "Waiting on the shop" marks it "Replaced free".

ALTER TABLE public.part_warranty_claim ADD COLUMN IF NOT EXISTS source text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'part_warranty_claim_source_check') THEN
    ALTER TABLE public.part_warranty_claim
      ADD CONSTRAINT part_warranty_claim_source_check
      CHECK (source IS NULL OR source IN ('log_service', 'history'));
  END IF;
END $$;

-- 1. Warranty start = the service date only.
CREATE OR REPLACE FUNCTION public.fleet_set_line_warranty(
  p_organization_id text,
  p_actor_id uuid,
  p_line_id uuid,
  p_months integer,
  p_from text DEFAULT NULL,
  p_terms text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_line record;
  v_start date;
  v_until date;
  v_values jsonb;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'actor_required';
  END IF;

  SELECT l.id, l.values_json,
         CASE WHEN coalesce(wo.payload_json ->> 'dateUnknown', '') = 'true' THEN NULL ELSE wo.performed_at_date END
           AS service_date
  INTO v_line
  FROM public.maintenance_work_order_lines l
  JOIN public.maintenance_work_orders wo ON wo.id = l.work_order_id
  WHERE l.id = p_line_id
    AND wo.organization_id = p_organization_id
    AND l.voided_at IS NULL
    AND wo.voided_at IS NULL
  FOR UPDATE OF l;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'line_not_found';
  END IF;

  IF p_months IS NOT NULL AND (p_months < 1 OR p_months > 240) THEN
    RAISE EXCEPTION 'warranty_invalid' USING HINT = 'The warranty must be from 1 month to 20 years.';
  END IF;

  v_values := coalesce(v_line.values_json, '{}'::jsonb)
    - ARRAY['warranty_months', 'warranty_until', 'warranty_from', 'warranty_terms'];

  IF p_months IS NOT NULL THEN
    v_start := v_line.service_date;
    v_until := CASE WHEN v_start IS NULL THEN NULL ELSE (v_start + make_interval(months => p_months))::date END;
    v_values := v_values
      || jsonb_build_object('warranty_months', p_months)
      || CASE WHEN v_until IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('warranty_until', to_char(v_until, 'YYYY-MM-DD')) END
      || CASE WHEN nullif(trim(coalesce(p_from, '')), '') IS NULL THEN '{}'::jsonb
              ELSE jsonb_build_object('warranty_from', left(trim(p_from), 120)) END
      || CASE WHEN nullif(trim(coalesce(p_terms, '')), '') IS NULL THEN '{}'::jsonb
              ELSE jsonb_build_object('warranty_terms', left(trim(p_terms), 300)) END;
  END IF;

  UPDATE public.maintenance_work_order_lines
  SET values_json = v_values,
      warranty = (p_months IS NOT NULL),
      updated_at = now(),
      updated_by = p_actor_id
  WHERE id = p_line_id;

  RETURN jsonb_build_object(
    'lineId', p_line_id,
    'warrantyMonths', p_months,
    'warrantyUntil', CASE WHEN v_until IS NULL THEN NULL ELSE to_char(v_until, 'YYYY-MM-DD') END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.fleet_set_line_warranty(text, uuid, uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_set_line_warranty(text, uuid, uuid, integer, text, text) TO service_role;

-- 2. A claim logged or changed from Service history is the user's own ('history').
CREATE OR REPLACE FUNCTION public.fleet_log_line_warranty_claim(
  p_organization_id text,
  p_actor_id uuid,
  p_original_line_id uuid,
  p_replacement_line_id uuid,
  p_claimed_on date,
  p_outcome text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_orig record;
  v_repl record;
  v_status text;
  v_id uuid;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'actor_required';
  END IF;
  IF p_outcome IS NULL OR p_outcome NOT IN ('waiting', 'replaced_free', 'refunded', 'rejected') THEN
    RAISE EXCEPTION 'claim_invalid' USING HINT = 'Pick what happened with the claim.';
  END IF;

  SELECT l.id, l.component_id, l.part_id, wo.vehicle_id
  INTO v_orig
  FROM public.maintenance_work_order_lines l
  JOIN public.maintenance_work_orders wo ON wo.id = l.work_order_id
  WHERE l.id = p_original_line_id
    AND wo.organization_id = p_organization_id
    AND l.voided_at IS NULL
    AND wo.voided_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'line_not_found';
  END IF;

  IF p_replacement_line_id IS NOT NULL THEN
    SELECT l.id, wo.vehicle_id
    INTO v_repl
    FROM public.maintenance_work_order_lines l
    JOIN public.maintenance_work_orders wo ON wo.id = l.work_order_id
    WHERE l.id = p_replacement_line_id
      AND wo.organization_id = p_organization_id
      AND l.voided_at IS NULL
      AND wo.voided_at IS NULL;
    IF NOT FOUND OR v_repl.vehicle_id IS DISTINCT FROM v_orig.vehicle_id OR p_replacement_line_id = p_original_line_id THEN
      RAISE EXCEPTION 'claim_invalid' USING HINT = 'The replacement must be another job on the same car.';
    END IF;
  END IF;

  v_status := CASE p_outcome
    WHEN 'waiting' THEN 'open'
    WHEN 'rejected' THEN 'rejected'
    ELSE 'credited'
  END;

  INSERT INTO public.part_warranty_claim AS c (
    organization_id, vehicle_id, part_id, work_order_line_id, original_line_id, replacement_line_id,
    claimed_on, outcome, status, notes, created_by, source
  ) VALUES (
    p_organization_id, v_orig.vehicle_id, v_orig.part_id, p_original_line_id, p_original_line_id, p_replacement_line_id,
    coalesce(p_claimed_on, current_date), p_outcome, v_status, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_actor_id,
    'history'
  )
  ON CONFLICT (original_line_id) WHERE original_line_id IS NOT NULL DO UPDATE
  SET replacement_line_id = coalesce(EXCLUDED.replacement_line_id, c.replacement_line_id),
      claimed_on = EXCLUDED.claimed_on,
      outcome = EXCLUDED.outcome,
      status = EXCLUDED.status,
      notes = EXCLUDED.notes,
      source = 'history',
      updated_at = now()
  RETURNING c.id INTO v_id;

  RETURN jsonb_build_object('claimId', v_id, 'status', v_status, 'outcome', p_outcome);
END;
$function$;

REVOKE ALL ON FUNCTION public.fleet_log_line_warranty_claim(text, uuid, uuid, uuid, date, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_log_line_warranty_claim(text, uuid, uuid, uuid, date, text, text) TO service_role;

-- 2 + 3. The "warranty replacement" answer writes a 'log_service' claim; a "Waiting" claim becomes "Replaced free".
CREATE OR REPLACE FUNCTION public.maintenance_line_warranty_claim_from_values()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_orig_text text;
  v_orig uuid;
  v_new record;
  v_old record;
BEGIN
  IF NEW.voided_at IS NOT NULL OR NEW.declined IS TRUE THEN
    RETURN NEW;
  END IF;
  v_orig_text := NEW.values_json ->> 'warranty_claim_of';
  IF v_orig_text IS NULL OR v_orig_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NEW;
  END IF;
  v_orig := v_orig_text::uuid;
  IF v_orig = NEW.id THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT wo.organization_id, wo.vehicle_id, coalesce(wo.performed_at_date, current_date) AS on_date
    INTO v_new
    FROM public.maintenance_work_orders wo
    WHERE wo.id = NEW.work_order_id;

    SELECT l.part_id, wo.organization_id, wo.vehicle_id
    INTO v_old
    FROM public.maintenance_work_order_lines l
    JOIN public.maintenance_work_orders wo ON wo.id = l.work_order_id
    WHERE l.id = v_orig;

    -- Only a job on the same car in the same company can be claimed.
    IF v_new.organization_id IS NULL OR v_old.organization_id IS NULL
       OR v_old.organization_id IS DISTINCT FROM v_new.organization_id
       OR v_old.vehicle_id IS DISTINCT FROM v_new.vehicle_id THEN
      RETURN NEW;
    END IF;

    INSERT INTO public.part_warranty_claim AS c (
      organization_id, vehicle_id, part_id, work_order_line_id, original_line_id, replacement_line_id,
      claimed_on, outcome, status, created_by, source
    ) VALUES (
      v_new.organization_id, v_new.vehicle_id, v_old.part_id, v_orig, v_orig, NEW.id,
      v_new.on_date, 'replaced_free', 'credited', NEW.updated_by, 'log_service'
    )
    ON CONFLICT (original_line_id) WHERE original_line_id IS NOT NULL DO UPDATE
    SET replacement_line_id = EXCLUDED.replacement_line_id,
        outcome = CASE WHEN c.outcome IS NULL OR c.outcome = 'waiting' THEN 'replaced_free' ELSE c.outcome END,
        status = CASE WHEN c.outcome IS NULL OR c.outcome = 'waiting' THEN 'credited' ELSE c.status END,
        updated_at = now();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'warranty claim from job % not written: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_line_warranty_claim_from_values() FROM PUBLIC, anon, authenticated;

-- 2. The replacement job is voided (one job, or the whole service): undo its link.
CREATE OR REPLACE FUNCTION public.maintenance_warranty_claim_unlink_lines(p_line_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_line_ids IS NULL OR cardinality(p_line_ids) = 0 THEN
    RETURN;
  END IF;
  DELETE FROM public.part_warranty_claim
  WHERE replacement_line_id = ANY (p_line_ids) AND source = 'log_service';
  UPDATE public.part_warranty_claim
  SET replacement_line_id = NULL, updated_at = now()
  WHERE replacement_line_id = ANY (p_line_ids);
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_warranty_claim_unlink_lines(uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.maintenance_line_void_unlinks_warranty_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    PERFORM public.maintenance_warranty_claim_unlink_lines(ARRAY[NEW.id]);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'warranty claim link for job % not undone: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_line_void_unlinks_warranty_claim() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS maintenance_line_void_unlinks_warranty_claim ON public.maintenance_work_order_lines;
CREATE TRIGGER maintenance_line_void_unlinks_warranty_claim
  AFTER UPDATE OF voided_at ON public.maintenance_work_order_lines
  FOR EACH ROW
  WHEN (OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL)
  EXECUTE FUNCTION public.maintenance_line_void_unlinks_warranty_claim();

CREATE OR REPLACE FUNCTION public.maintenance_wo_void_unlinks_warranty_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    PERFORM public.maintenance_warranty_claim_unlink_lines(
      ARRAY(SELECT l.id FROM public.maintenance_work_order_lines l WHERE l.work_order_id = NEW.id)
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'warranty claim links for service % not undone: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_wo_void_unlinks_warranty_claim() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS maintenance_wo_void_unlinks_warranty_claim ON public.maintenance_work_orders;
CREATE TRIGGER maintenance_wo_void_unlinks_warranty_claim
  AFTER UPDATE OF voided_at ON public.maintenance_work_orders
  FOR EACH ROW
  WHEN (OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL)
  EXECUTE FUNCTION public.maintenance_wo_void_unlinks_warranty_claim();
