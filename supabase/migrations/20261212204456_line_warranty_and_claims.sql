-- Owner 12 Dec: warranty on a saved job can be set or changed from Service history (no void, no re-post, no money
-- change), and a warranty claim can be logged against any saved job (not only catalogue parts with a part id).

-- 1. Claims: a line-based claim needs no catalogue part.
ALTER TABLE public.part_warranty_claim ALTER COLUMN part_id DROP NOT NULL;
ALTER TABLE public.part_warranty_claim
  ADD COLUMN IF NOT EXISTS original_line_id uuid REFERENCES public.maintenance_work_order_lines(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS replacement_line_id uuid REFERENCES public.maintenance_work_order_lines(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_on date,
  ADD COLUMN IF NOT EXISTS outcome text,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'part_warranty_claim_outcome_check') THEN
    ALTER TABLE public.part_warranty_claim
      ADD CONSTRAINT part_warranty_claim_outcome_check
      CHECK (outcome IS NULL OR outcome IN ('waiting', 'replaced_free', 'refunded', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'part_warranty_claim_part_or_line_check') THEN
    ALTER TABLE public.part_warranty_claim
      ADD CONSTRAINT part_warranty_claim_part_or_line_check
      CHECK (part_id IS NOT NULL OR original_line_id IS NOT NULL);
  END IF;
END $$;

-- One claim per claimed job (a second "Log a claim" updates it).
CREATE UNIQUE INDEX IF NOT EXISTS part_warranty_claim_original_line_uq
  ON public.part_warranty_claim (original_line_id) WHERE original_line_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS part_warranty_claim_replacement_line_idx
  ON public.part_warranty_claim (replacement_line_id) WHERE replacement_line_id IS NOT NULL;

-- 2. Set / change / remove the warranty on one saved job. Only the warranty keys and the warranty flag change.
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

  SELECT l.id, l.values_json, coalesce(wo.performed_at_date, wo.closed_at::date, wo.created_at::date) AS service_date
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

-- 3. Log (or update) a claim on a saved job. The replacement job is optional (a refund has none).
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
    claimed_on, outcome, status, notes, created_by
  ) VALUES (
    p_organization_id, v_orig.vehicle_id, v_orig.part_id, p_original_line_id, p_original_line_id, p_replacement_line_id,
    coalesce(p_claimed_on, current_date), p_outcome, v_status, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_actor_id
  )
  ON CONFLICT (original_line_id) WHERE original_line_id IS NOT NULL DO UPDATE
  SET replacement_line_id = coalesce(EXCLUDED.replacement_line_id, c.replacement_line_id),
      claimed_on = EXCLUDED.claimed_on,
      outcome = EXCLUDED.outcome,
      status = EXCLUDED.status,
      notes = EXCLUDED.notes,
      updated_at = now()
  RETURNING c.id INTO v_id;

  RETURN jsonb_build_object('claimId', v_id, 'status', v_status, 'outcome', p_outcome);
END;
$function$;

REVOKE ALL ON FUNCTION public.fleet_log_line_warranty_claim(text, uuid, uuid, uuid, date, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_log_line_warranty_claim(text, uuid, uuid, uuid, date, text, text) TO service_role;

-- 4. A job saved as "This is a warranty replacement" (values_json.warranty_claim_of = the claimed job's line id)
--    logs the claim itself, so it never depends on the screen finding the new line's id. Edit service (void +
--    re-post) inserts the line again: the claim then points at the new line.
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
  IF v_new IS NULL OR v_old IS NULL
     OR v_old.organization_id IS DISTINCT FROM v_new.organization_id
     OR v_old.vehicle_id IS DISTINCT FROM v_new.vehicle_id THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.part_warranty_claim AS c (
    organization_id, vehicle_id, part_id, work_order_line_id, original_line_id, replacement_line_id,
    claimed_on, outcome, status, created_by
  ) VALUES (
    v_new.organization_id, v_new.vehicle_id, v_old.part_id, v_orig, v_orig, NEW.id,
    v_new.on_date, 'replaced_free', 'credited', NEW.updated_by
  )
  ON CONFLICT (original_line_id) WHERE original_line_id IS NOT NULL DO UPDATE
  SET replacement_line_id = EXCLUDED.replacement_line_id,
      updated_at = now();

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_line_warranty_claim_from_values() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS maintenance_line_warranty_claim_from_values ON public.maintenance_work_order_lines;
CREATE TRIGGER maintenance_line_warranty_claim_from_values
  AFTER INSERT OR UPDATE OF values_json ON public.maintenance_work_order_lines
  FOR EACH ROW
  WHEN (NEW.values_json ? 'warranty_claim_of')
  EXECUTE FUNCTION public.maintenance_line_warranty_claim_from_values();
