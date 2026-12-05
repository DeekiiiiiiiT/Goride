-- BU-ENG-74 74-16 (2 Dec): a car whose 型式 code any book of its make has saved is never removed.
--
-- The library splits one model's books across cards (Crown / Crown Sedan / Crown Crossover …). A card reads only its
-- own books, but its remove list names every catalogue car of that model, so the Crown card offered to remove AZSH21,
-- AZSH35 and AZSH34 — printed by the Crown books of the other cards (~230 values on them). The server now skips such a
-- car ("a book prints this 型式"), whatever the browser sent. Same function otherwise as 20261202153858.

CREATE OR REPLACE FUNCTION public.mm_remove_book_cars(p_lines jsonb, p_actor uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
  v_line jsonb;
  v_expect jsonb;
  v_id uuid;
  v_into_id uuid;
  v_car public.vehicle_catalog%ROWTYPE;
  v_into public.vehicle_catalog%ROWTYPE;
  v_used boolean;
  v_how text;
  v_removed jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(COALESCE(p_lines, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'lines must be a list';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) LOOP
    v_id := NULLIF(v_line ->> 'car_id', '')::uuid;
    v_into_id := NULLIF(v_line ->> 'into_id', '')::uuid;
    v_expect := COALESCE(v_line -> 'expect', '{}'::jsonb);

    SELECT * INTO v_car FROM public.vehicle_catalog WHERE id = v_id FOR UPDATE;
    IF NOT FOUND OR v_car.merged_into_id IS NOT NULL OR v_car.status IS DISTINCT FROM 'active' THEN
      v_skipped := v_skipped || jsonb_build_object('car_id', v_id, 'why', 'the car is no longer in the catalogue');
      CONTINUE;
    END IF;
    IF NULLIF(btrim(v_car.model), '') IS DISTINCT FROM NULLIF(btrim(v_expect ->> 'model'), '')
       OR NULLIF(btrim(v_car.chassis_code), '') IS DISTINCT FROM NULLIF(btrim(v_expect ->> 'chassis_code'), '')
       OR NULLIF(btrim(v_car.engine_code), '') IS DISTINCT FROM NULLIF(btrim(v_expect ->> 'engine_code'), '') THEN
      v_skipped := v_skipped || jsonb_build_object('car_id', v_id, 'why', 'the car changed since the books were read');
      CONTINUE;
    END IF;

    -- 74-16: a book of this make has this 型式 saved (with or without the wagon W): the car is printed, keep it.
    IF NULLIF(btrim(v_car.chassis_code), '') IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.maintenance_manual m, unnest(COALESCE(m.model_codes, '{}'::text[])) AS code
       WHERE lower(btrim(m.make)) = lower(btrim(v_car.make))
         AND regexp_replace(upper(btrim(code)), 'W$', '') = regexp_replace(upper(btrim(v_car.chassis_code)), 'W$', '')
    ) THEN
      v_skipped := v_skipped || jsonb_build_object('car_id', v_id, 'why', 'a book of this make prints this 型式');
      CONTINUE;
    END IF;

    -- The car to move people's records to: live, same make and model, never the car itself.
    IF v_into_id IS NOT NULL THEN
      SELECT * INTO v_into FROM public.vehicle_catalog WHERE id = v_into_id FOR UPDATE;
      IF NOT FOUND OR v_into_id = v_id OR v_into.merged_into_id IS NOT NULL OR v_into.status IS DISTINCT FROM 'active'
         OR lower(btrim(v_into.make)) IS DISTINCT FROM lower(btrim(v_car.make))
         OR lower(btrim(v_into.model)) IS DISTINCT FROM lower(btrim(v_car.model)) THEN
        v_into_id := NULL;
      END IF;
    END IF;

    v_used := EXISTS (SELECT 1 FROM fleet.vehicles x WHERE x.vehicle_catalog_id = v_id::text)
      OR EXISTS (SELECT 1 FROM public.parts_sourcing_requests x WHERE x.vehicle_catalog_id = v_id)
      OR EXISTS (SELECT 1 FROM public.fleet_parts_notices x WHERE x.vehicle_catalog_id = v_id)
      OR EXISTS (SELECT 1 FROM public.vehicle_catalog_pending_requests x WHERE x.resolved_vehicle_catalog_id = v_id)
      OR EXISTS (SELECT 1 FROM public.catalog_vehicle_proposal x WHERE x.existing_vehicle_catalog_id = v_id)
      OR EXISTS (SELECT 1 FROM public.part_fit_feedback x WHERE x.vehicle_catalog_id = v_id)
      OR EXISTS (SELECT 1 FROM public.part_rule_review x WHERE x.vehicle_catalog_id = v_id)
      OR EXISTS (SELECT 1 FROM public.vehicle_catalog x WHERE x.merged_into_id = v_id);

    IF v_used AND v_into_id IS NOT NULL THEN
      UPDATE fleet.vehicles SET vehicle_catalog_id = v_into_id::text WHERE vehicle_catalog_id = v_id::text;
      UPDATE public.parts_sourcing_requests SET vehicle_catalog_id = v_into_id WHERE vehicle_catalog_id = v_id;
      UPDATE public.fleet_parts_notices SET vehicle_catalog_id = v_into_id WHERE vehicle_catalog_id = v_id;
      UPDATE public.vehicle_catalog_pending_requests SET resolved_vehicle_catalog_id = v_into_id WHERE resolved_vehicle_catalog_id = v_id;
      UPDATE public.catalog_vehicle_proposal SET existing_vehicle_catalog_id = v_into_id WHERE existing_vehicle_catalog_id = v_id;
      UPDATE public.part_fit_feedback SET vehicle_catalog_id = v_into_id WHERE vehicle_catalog_id = v_id;
      UPDATE public.part_rule_review SET vehicle_catalog_id = v_into_id WHERE vehicle_catalog_id = v_id;
      UPDATE public.vehicle_catalog SET merged_into_id = v_into_id, updated_at = now() WHERE merged_into_id = v_id;
      UPDATE public.vehicle_catalog SET merged_into_id = v_into_id, status = 'retired', updated_at = now() WHERE id = v_id;
      v_how := 'merged';
    ELSIF v_used THEN
      UPDATE public.vehicle_catalog SET status = 'retired', updated_at = now() WHERE id = v_id;
      v_how := 'hidden';
    ELSE
      BEGIN
        UPDATE public.maintenance_manual_spec_row SET version_ids = array_remove(version_ids, v_id) WHERE v_id = ANY (version_ids);
        DELETE FROM public.vehicle_catalog WHERE id = v_id;
        v_how := 'deleted';
      EXCEPTION WHEN foreign_key_violation THEN
        -- A table that keeps its rows (a task, an import row, an interchange rule) still names the car: retire it.
        UPDATE public.vehicle_catalog SET status = 'retired', updated_at = now() WHERE id = v_id;
        v_how := 'hidden';
      END;
    END IF;

    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    VALUES (p_actor, 'mm_book_cars_remove', 'vehicle_catalog', v_id::text, to_jsonb(v_car),
            jsonb_build_object('_how', v_how, '_into', v_into_id, '_evidence', v_line ->> 'evidence', '_why', NULLIF(v_reason, '')));
    v_removed := v_removed || jsonb_build_object('car_id', v_id, 'how', v_how);
  END LOOP;

  RETURN jsonb_build_object('removed', v_removed, 'skipped', v_skipped);
END;
$function$;

REVOKE ALL ON FUNCTION public.mm_remove_book_cars(jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_remove_book_cars(jsonb, uuid, text) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261202215954', 'mm_remove_book_cars_printed_guard') ON CONFLICT (version) DO NOTHING;
