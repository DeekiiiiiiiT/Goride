-- Step 4b follow-up (R4b-03), Claude, 3 Dec 2026.
-- The trigger vehicle_bulb_to_specs copies a car's headlamp bulbs into catalog_spec_value (headlight_low_bulb /
-- headlight_high_bulb). It told low from high beam by the words "low beam" / "high beam" with a space. Since Step 4b a
-- car row's position is a code (headlamp_low_beam, headlamp_high_beam, headlamp_low_high), so an underscore stood
-- between the words: every headlamp fell to "both beams" and a low-beam bulb would have overwritten the high-beam
-- value (and the other way round). On 3 Dec all 22 live headlamp rows were headlamp_low_high (one bulb, both beams),
-- so nothing wrong was written; this closes it before the walk approves separate low/high bulbs.
-- Copied from the live function; only change: [\s_]* instead of \s* in the three patterns, and the note shows the
-- lamp's name from public.bulb_position instead of the code.

CREATE OR REPLACE FUNCTION public.mm_manual_bulb_tyre_to_specs(p_vehicle_catalog_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_written integer := 0;
  b record;
  v_keys text[];
  v_key text;
  v_tyre record;
  v_tyres integer;
  v_value text;
  v_note text;
BEGIN
  IF p_vehicle_catalog_id IS NULL THEN RETURN 0; END IF;

  -- Headlamp bulbs read from a manual. R4b-03: positions are codes now (headlamp_low_beam), so _ counts as a space.
  FOR b IN
    SELECT vb.*
    FROM public.vehicle_bulb vb
    WHERE vb.vehicle_catalog_id = p_vehicle_catalog_id
      AND vb.manual_id IS NOT NULL
      AND NOT vb.is_led
      AND vb.position ~* '^\s*head[\s_]*(lamp|light)'
      AND btrim(vb.bulb_ref) <> ''
      AND vb.bulb_ref !~* '^\s*(unknown|led|n/?a|-)\s*$'
    ORDER BY vb.position
  LOOP
    v_keys := CASE
      WHEN b.position ~* 'low[\s_]*beam' AND b.position !~* 'high[\s_]*beam' THEN ARRAY['headlight_low_bulb']
      WHEN b.position ~* 'high[\s_]*beam' AND b.position !~* 'low[\s_]*beam' THEN ARRAY['headlight_high_bulb']
      ELSE ARRAY['headlight_low_bulb', 'headlight_high_bulb']
    END;
    v_value := btrim(b.bulb_ref);
    v_note := concat_ws(' · ', 'Owner''s manual', 'page ' || b.evidence_page,
                        COALESCE((SELECT bp.name FROM public.bulb_position bp WHERE bp.code = b.position), b.position),
                        CASE WHEN b.wattage_w IS NOT NULL THEN b.wattage_w || ' W' END);
    FOREACH v_key IN ARRAY v_keys LOOP
      INSERT INTO public.catalog_spec_value (
        spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_at, trust, trust_route, trust_set_by,
        evidence_read_ids, source_note
      ) VALUES (
        v_key, 'variant', p_vehicle_catalog_id, v_value, b.evidence_url, now(), 'confirmed', 'maker_document', 'auto',
        '{}', v_note
      )
      ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
      SET value = EXCLUDED.value,
          evidence_url = EXCLUDED.evidence_url,
          verified_at = now(),
          trust = 'confirmed',
          trust_route = 'maker_document',
          trust_set_by = 'auto',
          source_note = EXCLUDED.source_note
      WHERE public.catalog_spec_value.trust <> 'confirmed'
         OR public.catalog_spec_value.trust_route = 'maker_document';
      v_written := v_written + 1;
    END LOOP;
  END LOOP;

  -- The standard front tyre read from a manual (exactly one size, optional sizes left out).
  SELECT count(DISTINCT upper(btrim(t.size))) INTO v_tyres
  FROM public.vehicle_tyre t
  WHERE t.vehicle_catalog_id = p_vehicle_catalog_id AND t.manual_id IS NOT NULL
    AND t.position = 'front' AND NOT t.is_optional;
  IF v_tyres = 1 THEN
    SELECT t.* INTO v_tyre
    FROM public.vehicle_tyre t
    WHERE t.vehicle_catalog_id = p_vehicle_catalog_id AND t.manual_id IS NOT NULL
      AND t.position = 'front' AND NOT t.is_optional
    ORDER BY t.updated_at DESC
    LIMIT 1;
    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_at, trust, trust_route, trust_set_by,
      evidence_read_ids, source_note
    ) VALUES (
      'tire_size', 'variant', p_vehicle_catalog_id, btrim(v_tyre.size), v_tyre.evidence_url, now(), 'confirmed',
      'maker_document', 'auto', '{}',
      concat_ws(' · ', 'Owner''s manual', 'page ' || v_tyre.evidence_page, 'standard front tyre')
    )
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value,
        evidence_url = EXCLUDED.evidence_url,
        verified_at = now(),
        trust = 'confirmed',
        trust_route = 'maker_document',
        trust_set_by = 'auto',
        source_note = EXCLUDED.source_note
    WHERE public.catalog_spec_value.trust <> 'confirmed'
       OR public.catalog_spec_value.trust_route = 'maker_document';
    v_written := v_written + 1;
  END IF;

  RETURN v_written;
END;
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203184630', 'mm_bulb_specs_reads_codes') ON CONFLICT (version) DO NOTHING;

SELECT 'R4b-03 applied' AS result;
