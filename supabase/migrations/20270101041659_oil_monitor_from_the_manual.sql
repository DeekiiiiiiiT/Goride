-- A booklet prints one engine oil row for cars with an oil monitor and one for cars without. Which kind a car is comes
-- from its own owner's manual: the manual gives the monitor a chapter of its own, or never names it. Roam keeps that
-- answer and its page on the manual, so the car's answer always follows the manuals it has.

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS oil_monitor text CHECK (oil_monitor IN ('every_car', 'some_cars', 'none')),
  ADD COLUMN IF NOT EXISTS oil_monitor_page integer CHECK (oil_monitor_page >= 1);
COMMENT ON COLUMN public.maintenance_manual.oil_monitor IS
  'Owner''s manuals: do the book''s cars have an oil monitor? every_car, some_cars (only some versions) or none. NULL = the book does not say.';
COMMENT ON COLUMN public.maintenance_manual.oil_monitor_page IS
  'The PDF page where the book''s oil monitor chapter starts: the proof.';

-- The Honda manuals already in the library, read from every page of the same files (found by the file's fingerprint).
UPDATE public.maintenance_manual m SET oil_monitor = v.says, oil_monitor_page = v.page
FROM (VALUES
  ('0d2006056650fa9c', 'some_cars', 301),
  ('639ecb0ba99a786e', 'every_car', 389),
  ('6b68d8b15a9c2ac2', 'every_car', 298),
  ('7e52a2060bd37ee5', 'every_car', 400),
  ('82eb74312ecd2021', 'every_car', 415),
  ('8e72a4bc508812cc', 'every_car', 380),
  ('8f10ff775c961e3f', 'every_car', 417),
  ('ce6fbcf4729e8d9b', 'every_car', 352),
  ('d65ca93fb59b4680', 'every_car', 389),
  ('de7623b21cddc603', 'every_car', 400),
  ('eb3b982f6253308b', 'every_car', 356),
  ('ec992a9a474cd7ad', 'every_car', 284),
  ('fa8e098185885737', 'every_car', 392)
) AS v(sha, says, page)
WHERE m.doc_type = 'owners_manual' AND left(m.file_sha256, 16) = v.sha;

UPDATE public.maintenance_manual SET oil_monitor = 'none'
WHERE doc_type = 'owners_manual' AND left(file_sha256, 16) IN (
  '027930f8090e6052', '047e11299097792e', '061b9f4e9ebb1a8a', '06aada9df9cdbd3f', '0c6cedaa5fdf58f9', '11ea240b687d4333',
  '15a10ccb35138835', '16afff2eab459879', '170e2053cb76bf91', '174fb8b6c06a44a8', '240f654210491f0f', '281e4aac3cd9807e',
  '2e80542d13a15cc4', '300dc84099ce5fb3', '353f55c82f001741', '3a8907a97bbd28ea', '3dcc3bf1a9bbc89c', '42cdf4570e5ca413',
  '45cd45255fe32283', '46f2db61a2e7af27', '47946c40e60b013f', '47c95674be7a7dad', '48241d0cce6bd58a', '4e1e8cd0207d1e2a',
  '5246d07ddf2a5186', '56a15b7329433926', '573e205244e569bc', '5a273ca009f78f90', '639a93812034e3c3', '66cacc8d43e12d8c',
  '6a245fb95b4b3659', '6b57bbd8e6223aff', '6ce966d7bf14ab9a', '6daa79a8d482431b', '731c1b19a8e98b66', '75d53befd2437135',
  '78a60c254f1e243e', '7bb67e9b17b18cdd', '7c9340b4a23229bd', '8039fc39b31c63fc', '80b3432b7a377688', '8151dd69312d4059',
  '82aafd707a415938', '8432e83b2bf5fff6', '852d8f3ba7d2e4d3', '859f841b4d7aa600', '88098dd08bc8bf5d', '886c6f35e9562f19',
  '8924ce374c0138cc', '8b59b16b71b67f62', '8bd747a457f03df0', '8fbb47aa65fcf317', '91b8763492f20406', '934688905901b577',
  '94651cd9e4ac2852', '968d701f461eca15', '9923b602958e80b1', '9971fb8ee79afd93', '9e73eb9a0675fea5', '9f2f08fe9bb0ed36',
  '9fb7f79e739b9bd4', '9fe0977fd1a2e996', 'a375967a48c6d9ac', 'a4b8e2b7b427ef8d', 'a4cc7be298ef2f38', 'a67dd114a616e067',
  'a903f9ede1dbbc0d', 'aca5d7f2b5e05b2c', 'ad4a9deb02565ad6', 'ae90bbfecaf36826', 'ae90cef4cd7d71d8', 'b301402ebca0eca2',
  'b38a2969c3a645d8', 'b63a710d0d882bea', 'b651b1915d976080', 'b77a1fe85c44ff90', 'bffaa3bf9b0a3324', 'c101995c1fe9b749',
  'c1b1470ef789d0ac', 'c487730771c6f38c', 'c681401cab2f5982', 'd2e444fa34c1f770', 'd2e8de20c9c65e22', 'd3dfa41ce2fa6986',
  'd413cfe9eab8d374', 'd624ec8faffded7e', 'd7038e9c8f37e7af', 'da46feb5bceef14a', 'db1969f3fa664c0c', 'db3d16748a1a01b7',
  'df47a9fbfd98d45c', 'e09b9683402dbc8c', 'e71d3620c0fc9bb5', 'e84c0d56a87b6f83', 'e97ea5496fec3bbb', 'ece45a20fcbd8001',
  'eea7da06566cf546', 'f6183b7f3da37d49', 'fffa84ecf68138ca', 'fffd948064cd944d'
);

-- Does this car have an oil monitor? Yes or no only when every checked owner's manual that covers it agrees. NULL: no checked
-- manual, a manual that says only some versions have one, or manuals that differ.
CREATE OR REPLACE FUNCTION private.mm_car_oil_monitor(p_car_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN bool_and(m.oil_monitor = 'every_car') THEN true WHEN bool_and(m.oil_monitor = 'none') THEN false END
  FROM public.vehicle_catalog vc
  JOIN public.maintenance_manual m ON lower(btrim(m.make)) = lower(btrim(vc.make))
  WHERE vc.id = p_car_id
    AND m.doc_type = 'owners_manual'
    AND m.status = 'checked'
    AND m.oil_monitor IS NOT NULL
    AND private.mm_same_book_model(m.model, m.models, vc.model)
    AND public.mm_manual_covers_car(m.id, vc.id) IS NULL;
$function$;
REVOKE ALL ON FUNCTION private.mm_car_oil_monitor(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_car_oil_monitor(uuid) TO service_role;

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
  v_monitor boolean;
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

  -- Equipment only some cars have. An oil monitor: the car's own manuals say whether it has one; when they do not, the
  -- car gets neither row. A timing belt: only a car recorded as having that part. A viscous 4WD coupling is not on any
  -- car's record, so that row goes to no car (the row without it is the one that is used).
  IF v_remark ~ 'oil monitor' THEN
    v_monitor := private.mm_car_oil_monitor(p_catalog_id);
    IF v_monitor IS NULL OR v_monitor = (v_remark ~ '\m(not|non|without|except|no)\M[^,;]*oil monitor') THEN
      RETURN false;
    END IF;
  END IF;
  IF v_remark ~ 'viscous' AND v_remark !~ '\m(not|non|without|except|no)\M[^,;]*viscous' THEN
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

-- A booklet for many models shares each row with the families that have a car for it. An owner's manual that arrives
-- later, or whose own cars or dates are changed, can settle a car the booklet had to leave out, so the booklet's oil
-- monitor rows are shared again.
CREATE OR REPLACE FUNCTION private.mm_oil_monitor_share_again()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.maintenance_manual_share_rules(b.id)
  FROM public.maintenance_manual b
  WHERE b.doc_type = 'schedule'
    AND lower(btrim(b.make)) = lower(btrim(NEW.make))
    AND cardinality(b.extra_platform_ids) > 0
    AND EXISTS (SELECT 1 FROM public.maintenance_task_templates t
                WHERE t.manual_id = b.id AND t.status = 'active' AND t.archived_at IS NULL AND t.applies_to ~* 'oil monitor');
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.mm_oil_monitor_share_again() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mm_oil_monitor_share_again ON public.maintenance_manual;
CREATE TRIGGER mm_oil_monitor_share_again
  AFTER INSERT OR UPDATE OF oil_monitor, status, doc_type, make, model, models, model_codes, engine_codes, powertrain,
    market, year_from, year_to, month_from, month_to, platform_id, extra_platform_ids, car_scope ON public.maintenance_manual
  FOR EACH ROW WHEN (NEW.doc_type = 'owners_manual' AND NEW.oil_monitor IS NOT NULL)
  EXECUTE FUNCTION private.mm_oil_monitor_share_again();

NOTIFY pgrst, 'reload schema';
