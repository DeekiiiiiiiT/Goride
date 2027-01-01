-- A maker's booklet prints one row per kind of gearbox ("Automatic transmission vehicle" / "Multi Matic or CVT
-- vehicle") and rows for equipment only some cars have ("Timing belt equipped vehicles"). Each car gets only the row
-- printed for it; a row whose condition Roam cannot tell for a car is left off that car, never guessed.

-- The gearboxes a car's record names: manual ("5MT", "M/T"), cvt ("CVT", "eCVT"), geared ("6AT": an automatic with
-- gears), other (anything else on file, "AT" and "1AT" included: they do not say which kind). Nothing on file: empty.
CREATE OR REPLACE FUNCTION private.mm_gearbox_kinds(p_transmission text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN btrim(COALESCE(p_transmission, '')) = '' THEN ARRAY[]::text[]
    WHEN cardinality(k.kinds) = 0 THEN ARRAY['other']
    ELSE k.kinds
  END
  FROM (SELECT array_remove(ARRAY[
    CASE WHEN p_transmission ~* 'manual|(^|[^a-z])m/?t($|[^a-z])' THEN 'manual' END,
    CASE WHEN p_transmission ~* 'cvt|multi[- ]?matic' THEN 'cvt' END,
    CASE WHEN p_transmission ~* '(^|[^0-9])([2-9]|[1-9][0-9])[- ]?(speed )?h?(a/?t($|[^a-z])|automatic)' THEN 'geared' END,
    CASE WHEN p_transmission ~* '(^|[^a-z0-9])1?a/?t($|[^a-z])|(^|/) *automatic|dct|dsg|dht|amt' THEN 'other' END
  ], NULL) AS kinds) k;
$function$;
REVOKE ALL ON FUNCTION private.mm_gearbox_kinds(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_gearbox_kinds(text) TO service_role;

-- The gearboxes one printed row is for: its remark first, then its name ("Manual transmission oil"). Empty: any gearbox.
CREATE OR REPLACE FUNCTION private.mm_rule_gearboxes(p_name text, p_remark text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_remark ~* 'except cvt|non[- ]?cvt' THEN ARRAY[]::text[]
    WHEN cardinality(r.kinds) > 0 THEN r.kinds
    ELSE n.kinds
  END
  FROM (SELECT array_remove(ARRAY[
    CASE WHEN p_remark ~* '\mcvt\M|multi[- ]?matic' THEN 'cvt' END,
    CASE WHEN p_remark ~* '\mmanual\M.*(transmission|gearbox)|\mm/t\M' THEN 'manual' END,
    CASE WHEN p_remark ~* '\mautomatic\M.*(transmission|gearbox)|\ma/t\M' THEN 'automatic' END
  ], NULL) AS kinds) r,
  (SELECT CASE
    WHEN p_name ~* '\mcvt\M' THEN ARRAY['cvt']
    WHEN p_name ~* 'manual (transmission|gearbox)' THEN ARRAY['manual']
    WHEN p_name ~* 'automatic (transmission|gearbox)' THEN ARRAY['automatic']
    ELSE ARRAY[]::text[]
  END AS kinds) n;
$function$;
REVOKE ALL ON FUNCTION private.mm_rule_gearboxes(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_rule_gearboxes(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.maintenance_rule_fits_car(p_task_name text, p_manual_id uuid, p_catalog_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  c public.vehicle_catalog%ROWTYPE;
  v_remark text;
  v_codes text[];
  v_gearbox text[];
  v_kinds text[];
  v_part uuid;
  v_others text[];
BEGIN
  IF p_manual_id IS NULL OR p_catalog_id IS NULL THEN
    RETURN true;
  END IF;
  SELECT * INTO c FROM public.vehicle_catalog WHERE id = p_catalog_id;
  IF c.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.maintenance_manual WHERE id = p_manual_id) THEN
    RETURN true;
  END IF;

  -- The one gate: the book's model, its dates and (once answered) its engine.
  IF public.mm_manual_covers_car(p_manual_id, p_catalog_id) IS NOT NULL THEN
    RETURN false;
  END IF;

  -- The remark the page printed: its own column; rules saved before 29 Nov keep it in brackets in the name.
  SELECT lower(t.applies_to) INTO v_remark
  FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id AND t.task_name = p_task_name AND t.applies_to IS NOT NULL
  LIMIT 1;
  v_remark := COALESCE(v_remark, lower(COALESCE(substring(p_task_name FROM '\(([^)]*)\)\s*$'), '')));
  v_gearbox := private.mm_rule_gearboxes(p_task_name, v_remark);
  IF v_remark = '' AND cardinality(v_gearbox) = 0 THEN
    RETURN true;
  END IF;

  IF v_remark ~ 'except turbo|non[- ]?turbo|without turbo' THEN
    IF COALESCE(c.engine_type, '') ~* 'turbo' THEN RETURN false; END IF;
  ELSIF v_remark ~ '\mturbo\M' THEN
    IF COALESCE(c.engine_type, '') !~* 'turbo' THEN RETURN false; END IF;
  END IF;

  IF v_remark ~ '\m(4wd|awd)\M|four[- ]wheel' THEN
    IF COALESCE(c.drivetrain, '') !~* '4wd|awd|four' THEN RETURN false; END IF;
  ELSIF v_remark ~ '\m(2wd|fwd|ff)\M|front[- ]wheel' THEN
    IF COALESCE(c.drivetrain, '') !~* '2wd|fwd|front' THEN RETURN false; END IF;
  END IF;

  IF v_remark ~ 'except cvt|non[- ]?cvt' THEN
    IF COALESCE(c.transmission, '') ~* 'cvt' THEN RETURN false; END IF;
  END IF;

  -- The row printed for one kind of gearbox goes only to cars with that gearbox.
  IF cardinality(v_gearbox) > 0 THEN
    v_kinds := private.mm_gearbox_kinds(c.transmission);
    -- Which other gearboxes does this book print this part for? A closed row still counts: the page still prints it.
    SELECT t.component_id INTO v_part
    FROM public.maintenance_task_templates t
    WHERE t.manual_id = p_manual_id AND t.task_name = p_task_name AND t.component_id IS NOT NULL
    LIMIT 1;
    SELECT COALESCE(array_agg(DISTINCT x.g), ARRAY[]::text[]) INTO v_others
    FROM public.maintenance_task_templates t
    CROSS JOIN LATERAL unnest(private.mm_rule_gearboxes(t.task_name,
      COALESCE(t.applies_to, substring(t.task_name FROM '\(([^)]*)\)\s*$'), ''))) AS x(g)
    WHERE t.manual_id = p_manual_id AND t.component_id = v_part AND NOT x.g = ANY (v_gearbox);

    IF cardinality(v_kinds) = 0 THEN
      -- No gearbox on file: ruled out only when this book makes the gearbox the choice between rows.
      IF (v_gearbox = ARRAY['manual'] AND cardinality(v_others) > 0)
        OR ('cvt' = ANY (v_gearbox) AND 'automatic' = ANY (v_others))
        OR ('automatic' = ANY (v_gearbox) AND 'cvt' = ANY (v_others)) THEN
        RETURN false;
      END IF;
    ELSIF NOT (
      ('manual' = ANY (v_gearbox) AND 'manual' = ANY (v_kinds))
      OR ('cvt' = ANY (v_gearbox) AND 'cvt' = ANY (v_kinds))
      OR ('automatic' = ANY (v_gearbox) AND CASE
        -- "Automatic" beside a CVT row means an automatic with gears.
        WHEN 'cvt' = ANY (v_others) THEN 'geared' = ANY (v_kinds)
        ELSE v_kinds <> ARRAY['manual'] END)
    ) THEN
      RETURN false;
    END IF;
  END IF;

  -- Equipment only some cars have. A timing belt: only a car recorded as having that part. An oil monitor or a viscous
  -- 4WD coupling is not on any car's record, so those rows go to no car (the row without it is the one that is used).
  IF v_remark ~ '(oil monitor|viscous)' AND v_remark !~ '\m(not|non|without|except|no)\M[^,;]*(oil monitor|viscous)' THEN
    RETURN false;
  END IF;
  IF v_remark ~ 'timing (belt|chain)[- ]*(equipped|fitted|type|vehicle|car|engine|model)|(equipped|fitted) with (a )?timing (belt|chain)'
    AND v_remark !~ '\m(not|non|without|except|no)\M[^,;]*timing (belt|chain)'
    AND NOT EXISTS (
      SELECT 1
      FROM public.maintenance_task_templates t
      JOIN public.catalog_component_applicability a ON a.component_id = t.component_id AND a.applicable
      LEFT JOIN public.vehicle_platform p ON p.id = c.platform_id
      WHERE t.manual_id = p_manual_id AND t.task_name = p_task_name
        AND ((a.scope = 'variant' AND a.vehicle_catalog_id = c.id)
          OR (a.scope = 'platform' AND a.platform_id IN (c.platform_id, p.parent_id))
          OR (a.scope = 'engine_family' AND a.engine_family_id = c.engine_family_id))) THEN
    RETURN false;
  END IF;

  SELECT array_agg(regexp_replace(x[1], '[^a-z0-9]', '', 'g'))
    INTO v_codes
  FROM regexp_matches(v_remark, '\m([0-9][a-z]{1,3}-[a-z]{2,4})\M', 'g') AS x;
  IF v_codes IS NOT NULL AND NOT (lower(regexp_replace(COALESCE(c.engine_code, ''), '[^A-Za-z0-9]', '', 'g')) = ANY (v_codes)) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) TO service_role;
