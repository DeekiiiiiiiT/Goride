-- Find parts home car list — database checks (find_parts_car_lines, 20 Dec 2026).
-- Live failed when the list was built car by car; this proves the database answer stays one complete, fast
-- answer at 10x live's size with every car having parts. One transaction, rolled back; made-up makers only.
BEGIN;

CREATE TEMP TABLE _find_parts_car_lines_checks (
  check_name text PRIMARY KEY,
  ok boolean NOT NULL
);

-- Locked to the server: the app's own sign-ins can't call it.
INSERT INTO _find_parts_car_lines_checks (check_name, ok) VALUES
  ('car_lines_not_callable_by_anon', NOT has_function_privilege('anon', 'public.find_parts_car_lines()', 'EXECUTE')),
  ('car_lines_not_callable_by_authenticated', NOT has_function_privilege('authenticated', 'public.find_parts_car_lines()', 'EXECUTE')),
  ('car_lines_callable_by_service_role', has_function_privilege('service_role', 'public.find_parts_car_lines()', 'EXECUTE'));

-- 30,000 made-up cars over 900 models, every one with parts.
INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, production_start_year, production_end_year, powertrain_status)
SELECT 'ZZCheckMake' || (g % 60), 'ZZCheckModel' || (g % 900), 'ZZF' || (g % 7), 'ZZCHECK-' || g,
       1995 + (g % 25), CASE WHEN g % 5 = 0 THEN NULL ELSE 2021 END, 'needs_check'
FROM generate_series(1, 30000) g;

INSERT INTO public.variant_parts_readiness (variant_id, components_ready, ready, cells)
SELECT id, 5, false, '{}'::jsonb FROM public.vehicle_catalog WHERE make LIKE 'ZZCheckMake%'
ON CONFLICT (variant_id) DO UPDATE SET components_ready = 5;

DO $$
DECLARE
  v_t0 timestamptz := clock_timestamp();
  v_lines jsonb;
  v_ms numeric;
  v_mine jsonb;
  v_one jsonb;
BEGIN
  v_lines := public.find_parts_car_lines();
  v_ms := extract(epoch FROM clock_timestamp() - v_t0) * 1000;
  SELECT jsonb_agg(e) INTO v_mine FROM jsonb_array_elements(v_lines) e WHERE e->>'make' LIKE 'ZZCheckMake%';
  SELECT e INTO v_one FROM jsonb_array_elements(v_mine) e WHERE e->>'make' = 'ZZCheckMake1' AND e->>'model' = 'ZZCheckModel1';

  INSERT INTO _find_parts_car_lines_checks (check_name, ok) VALUES
    -- One json answer, so the API's 1,000-row cap can never cut the list.
    ('car_lines_is_one_json_array', jsonb_typeof(v_lines) = 'array'),
    ('car_lines_one_line_per_model', jsonb_array_length(v_mine) = 900),
    ('car_lines_every_model_has_parts', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_mine) e WHERE NOT (e->>'has_parts')::boolean)),
    ('car_lines_versions_counted', (v_one->>'versions')::int = 34),
    ('car_lines_frames_listed_once', jsonb_array_length(v_one->'frames') BETWEEN 1 AND 7),
    -- Generous for a shared CI machine; locally this is well under 200 ms.
    ('car_lines_fast_at_30000_cars', v_ms < 3000);
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM _find_parts_car_lines_checks WHERE NOT ok) THEN
    RAISE EXCEPTION 'find_parts_car_lines_checks failed: %',
      (SELECT string_agg(check_name, ', ' ORDER BY check_name) FROM _find_parts_car_lines_checks WHERE NOT ok);
  END IF;
END $$;

ROLLBACK;
