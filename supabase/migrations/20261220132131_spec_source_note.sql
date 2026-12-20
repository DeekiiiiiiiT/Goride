-- Dominion › Vehicles › Add / edit a spec: "Where did you find it?" (Owner's manual / Maker's catalogue / Other)
-- is now kept. It goes into the existing catalog_spec_value.source_note column (no new column).
-- Both functions are the same as before except for sourceNote; an empty sourceNote leaves the old note as it is.

CREATE OR REPLACE FUNCTION public.save_catalog_spec(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_variant uuid := NULLIF(p_input->>'variantId', '')::uuid;
  v_key text := NULLIF(btrim(coalesce(p_input->>'specKey', '')), '');
  v_value text := NULLIF(btrim(coalesce(p_input->>'value', '')), '');
  v_scope text := COALESCE(NULLIF(p_input->>'scope', ''), 'variant');
  v_evidence text := NULLIF(btrim(coalesce(p_input->>'evidenceUrl', '')), '');
  v_note text := NULLIF(left(btrim(coalesce(p_input->>'sourceNote', '')), 200), '');
  v_src public.vehicle_catalog%ROWTYPE;
  v_platform uuid;
  v_engine uuid;
  v_id uuid;
BEGIN
  IF v_key IS NULL OR v_value IS NULL THEN
    RAISE EXCEPTION 'Enter the spec and its value';
  END IF;
  IF v_evidence IS NULL THEN
    RAISE EXCEPTION 'A verified spec needs a source link';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.spec_key WHERE key = v_key) THEN
    RAISE EXCEPTION 'That spec is not on the list';
  END IF;
  SELECT * INTO v_src FROM public.vehicle_catalog WHERE id = v_variant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That vehicle is not in the catalog';
  END IF;
  IF v_scope = 'platform' THEN
    SELECT COALESCE(p.parent_id, p.id) INTO v_platform FROM public.vehicle_platform p WHERE p.id = v_src.platform_id;
    IF v_platform IS NULL THEN
      RAISE EXCEPTION 'This vehicle has no body on file';
    END IF;
  ELSIF v_scope = 'engine_family' THEN
    v_engine := v_src.engine_family_id;
    IF v_engine IS NULL THEN
      RAISE EXCEPTION 'This vehicle has no engine on file';
    END IF;
  ELSIF v_scope <> 'variant' THEN
    RAISE EXCEPTION 'Choose this vehicle, this body, or this engine';
  END IF;
  IF v_scope = 'engine_family' AND v_key NOT LIKE 'engine_oil_%' THEN
    RAISE EXCEPTION 'Engine reach is only for oil specs';
  END IF;

  IF v_scope = 'variant' THEN
    SELECT id INTO v_id FROM public.catalog_spec_value
    WHERE spec_key = v_key AND scope = 'variant' AND vehicle_catalog_id = v_variant;
  ELSIF v_scope = 'platform' THEN
    SELECT id INTO v_id FROM public.catalog_spec_value
    WHERE spec_key = v_key AND scope = 'platform' AND platform_id = v_platform;
  ELSE
    SELECT id INTO v_id FROM public.catalog_spec_value
    WHERE spec_key = v_key AND scope = 'engine_family' AND engine_family_id = v_engine;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, platform_id, engine_family_id,
      value, year_from, year_to, evidence_url, verified_by, source_note
    ) VALUES (
      v_key, v_scope,
      CASE WHEN v_scope = 'variant' THEN v_variant END,
      CASE WHEN v_scope = 'platform' THEN v_platform END,
      CASE WHEN v_scope = 'engine_family' THEN v_engine END,
      v_value,
      NULLIF(p_input->>'yearFrom', '')::integer,
      NULLIF(p_input->>'yearTo', '')::integer,
      v_evidence,
      NULLIF(p_input->>'verifiedBy', '')::uuid,
      v_note
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.catalog_spec_value
    SET value = v_value,
        year_from = COALESCE(NULLIF(p_input->>'yearFrom', '')::integer, year_from),
        year_to = COALESCE(NULLIF(p_input->>'yearTo', '')::integer, year_to),
        evidence_url = v_evidence,
        verified_by = COALESCE(NULLIF(p_input->>'verifiedBy', '')::uuid, verified_by),
        verified_at = now(),
        source_note = COALESCE(v_note, source_note)
    WHERE id = v_id;
  END IF;
  PERFORM public.refresh_variant_parts_readiness();
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_catalog_specs_bulk(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $bulk$
DECLARE
  v_key text := NULLIF(btrim(coalesce(p_input->>'specKey', '')), '');
  v_value text := NULLIF(btrim(coalesce(p_input->>'value', '')), '');
  v_evidence text := NULLIF(btrim(coalesce(p_input->>'evidenceUrl', '')), '');
  v_note text := NULLIF(btrim(coalesce(p_input->>'sourceNote', '')), '');
  v_verified_by uuid := NULLIF(p_input->>'verifiedBy', '')::uuid;
  v_vid uuid;
  v_saved int := 0;
BEGIN
  IF v_key IS NULL OR v_value IS NULL THEN
    RAISE EXCEPTION 'Enter the spec and its value';
  END IF;
  IF v_evidence IS NULL THEN
    RAISE EXCEPTION 'A verified spec needs a source link';
  END IF;
  IF p_input->'vehicleIds' IS NULL OR jsonb_array_length(p_input->'vehicleIds') = 0 THEN
    RAISE EXCEPTION 'Pick at least one car';
  END IF;

  FOR v_vid IN
    SELECT (jsonb_array_elements_text(p_input->'vehicleIds'))::uuid
  LOOP
    PERFORM public.save_catalog_spec(jsonb_build_object(
      'variantId', v_vid::text,
      'specKey', v_key,
      'value', v_value,
      'scope', 'variant',
      'evidenceUrl', v_evidence,
      'verifiedBy', v_verified_by::text,
      'sourceNote', v_note
    ));
    v_saved := v_saved + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'savedCount', v_saved);
END;
$bulk$;

REVOKE ALL ON FUNCTION public.save_catalog_specs_bulk(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_catalog_specs_bulk(jsonb) TO service_role;
