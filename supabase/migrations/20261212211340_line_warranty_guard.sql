-- Owner 12 Dec: a finished job's warranty can be set, changed or removed from Service history.
-- The finished-job guard allows that one change only: the warranty flag and the warranty keys in values_json
-- (warranty_months, warranty_until, warranty_from, warranty_terms). Money, part, dates and every other field stay
-- locked, as before.
CREATE OR REPLACE FUNCTION fleet.guard_completed_maintenance_wo_line()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_status text;
  v_voided timestamptz;
BEGIN
  IF current_setting('fleet.legacy_repair', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT status, voided_at INTO v_status, v_voided
  FROM public.maintenance_work_orders
  WHERE id = COALESCE(NEW.work_order_id, OLD.work_order_id);

  IF v_status = 'completed' AND v_voided IS NULL THEN
    IF TG_OP = 'UPDATE' THEN
      IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL
         AND (to_jsonb(NEW) - ARRAY['voided_at', 'void_reason', 'updated_at', 'updated_by'])
           = (to_jsonb(OLD) - ARRAY['voided_at', 'void_reason', 'updated_at', 'updated_by']) THEN
        RETURN NEW;
      END IF;
      IF OLD.recommended = true
         AND OLD.declined = false AND NEW.declined = true
         AND OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL AND NEW.closed_reason IS NOT NULL
         AND (to_jsonb(NEW) - ARRAY['declined', 'closed_at', 'closed_reason', 'closed_by', 'updated_at', 'updated_by'])
           = (to_jsonb(OLD) - ARRAY['declined', 'closed_at', 'closed_reason', 'closed_by', 'updated_at', 'updated_by']) THEN
        RETURN NEW;
      END IF;
      -- LC-17: an open found job's quote + note only.
      IF OLD.recommended = true AND OLD.declined = false AND OLD.closed_at IS NULL AND OLD.voided_at IS NULL
         AND (to_jsonb(NEW) - ARRAY['values_json', 'notes', 'updated_at', 'updated_by'])
           = (to_jsonb(OLD) - ARRAY['values_json', 'notes', 'updated_at', 'updated_by'])
         AND (coalesce(NEW.values_json, '{}'::jsonb) - ARRAY['quote', 'quote_amount'])
           = (coalesce(OLD.values_json, '{}'::jsonb) - ARRAY['quote', 'quote_amount']) THEN
        RETURN NEW;
      END IF;
      -- Owner 12 Dec: a live job's warranty only (fleet_set_line_warranty).
      IF OLD.voided_at IS NULL AND NEW.voided_at IS NULL
         AND (to_jsonb(NEW) - ARRAY['values_json', 'warranty', 'updated_at', 'updated_by'])
           = (to_jsonb(OLD) - ARRAY['values_json', 'warranty', 'updated_at', 'updated_by'])
         AND (coalesce(NEW.values_json, '{}'::jsonb)
               - ARRAY['warranty_months', 'warranty_until', 'warranty_from', 'warranty_terms'])
           = (coalesce(OLD.values_json, '{}'::jsonb)
               - ARRAY['warranty_months', 'warranty_until', 'warranty_from', 'warranty_terms']) THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'completed work order lines cannot be edited';
    ELSIF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'completed work order lines cannot be deleted';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

-- The claim written from a "warranty replacement" job must never stop the service itself from saving.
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
      claimed_on, outcome, status, created_by
    ) VALUES (
      v_new.organization_id, v_new.vehicle_id, v_old.part_id, v_orig, v_orig, NEW.id,
      v_new.on_date, 'replaced_free', 'credited', NEW.updated_by
    )
    ON CONFLICT (original_line_id) WHERE original_line_id IS NOT NULL DO UPDATE
    SET replacement_line_id = EXCLUDED.replacement_line_id,
        updated_at = now();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'warranty claim from job % not written: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_line_warranty_claim_from_values() FROM PUBLIC, anon, authenticated;
