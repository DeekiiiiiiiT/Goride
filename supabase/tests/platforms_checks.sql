-- Platforms (sister cars): the list, one group, families, shared parts. Runs in one transaction and rolls back.
BEGIN;
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION pg_temp.ok(p_good boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_good IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_what; END IF;
  RAISE NOTICE 'ok  %', p_what;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.body(p_maker text, p_code text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.vehicle_platform (code, maker, label) VALUES (p_code, p_maker, p_maker || ' ' || p_code) RETURNING id
$$;
CREATE OR REPLACE FUNCTION pg_temp.car(p_body uuid, p_make text, p_model text, p_from int, p_to int) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, production_start_year, production_end_year, source, market, status, platform_id)
  VALUES (p_make, p_model, 'ZZ' || left(gen_random_uuid()::text, 6), 'zz1', p_from, p_to, 'csv_import', 'JP', 'active', p_body) RETURNING id
$$;
-- The reason a save was refused, or NULL when it went through.
CREATE OR REPLACE FUNCTION pg_temp.refused(p jsonb) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM public.admin_save_body_family(p); RETURN NULL; EXCEPTION WHEN raise_exception THEN RETURN SQLERRM; END $$;
CREATE OR REPLACE FUNCTION pg_temp.grp(p_id uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT g FROM jsonb_array_elements(public.admin_sister_groups() -> 'groups') g WHERE g ->> 'id' = p_id::text
$$;

DO $$
DECLARE
  a uuid; b uuid; c uuid; d uuid; e uuid; empty_body uuid; twin uuid; fam uuid; fam2 uuid; fam3 uuid; r jsonb; before jsonb; n int; groups int; txt text;
  part uuid; link uuid; src text := 'https://example.com/sisters'; hidden uuid;
BEGIN
  SELECT jsonb_object_agg(id, parent_id) INTO before FROM public.vehicle_platform WHERE parent_id IS NOT NULL;
  a := pg_temp.body('Zzone', 'ZA1'); b := pg_temp.body('Zztwo', 'ZB1'); c := pg_temp.body('Zzthree', 'ZC1');
  d := pg_temp.body('Zzfour', 'ZD1'); e := pg_temp.body('Zzfive', 'ZE1'); empty_body := pg_temp.body('Zzsix', 'ZF1'); twin := pg_temp.body('Zzseven', 'ZG1');
  PERFORM pg_temp.car(a, 'Zzone', 'Wagon', 2012, 2017), pg_temp.car(a, 'Zzone', 'Wagon', 2014, 2017), pg_temp.car(b, 'Zztwo', 'Flair', 2012, 2017),
    pg_temp.car(c, 'Zzthree', 'Solio', 2010, NULL), pg_temp.car(d, 'Zzfour', 'Delica', 2011, 2015), pg_temp.car(e, 'Zzfive', 'Extra', 2011, 2015),
    pg_temp.car(twin, 'Zzseven', 'Noah', 2010, 2014), pg_temp.car(twin, 'Zzseven', 'Voxy', 2010, 2016);

  -- ---- the list
  r := public.admin_sister_groups() -> 'groups'; groups := jsonb_array_length(r);
  SELECT count(DISTINCT coalesce(p.parent_id, p.id)) INTO n FROM public.vehicle_catalog_live v JOIN public.vehicle_platform p ON p.id = v.platform_id;
  PERFORM pg_temp.ok(groups = n, 'the list has every group with a live car, once');
  SELECT sum((g ->> 'cars')::int) INTO n FROM jsonb_array_elements(r) g;
  PERFORM pg_temp.ok(n = (SELECT count(platform_id) FROM public.vehicle_catalog_live), 'every live car with a platform is counted once');
  PERFORM pg_temp.ok(pg_temp.grp(empty_body) IS NULL, 'a platform with no car is not listed');
  PERFORM pg_temp.ok((pg_temp.grp(twin) ->> 'sisters')::boolean AND NOT (pg_temp.grp(a) ->> 'sisters')::boolean, 'two models on one body are sisters, one model is not');
  PERFORM pg_temp.ok((pg_temp.grp(a) ->> 'cars')::int = 2 AND (pg_temp.grp(a) ->> 'yearFrom')::int = 2012 AND (pg_temp.grp(a) ->> 'yearTo')::int = 2017, 'cars and years are the real ones');
  PERFORM pg_temp.ok((pg_temp.grp(c) ->> 'yearTo') IS NULL, 'a car still being built leaves the end year open');

  -- ---- making a family
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('label', 'Wagon / Flair', 'platformIds', jsonb_build_array(a, b))) LIKE '%needs a source link%', 'no source is refused');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('label', 'Wagon / Flair', 'platformIds', jsonb_build_array(a, b), 'evidenceUrl', 'trust me')) LIKE '%web link%', 'a source that is not a web link is refused');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('label', 'x', 'platformIds', jsonb_build_array(a), 'evidenceUrl', src)) LIKE '%at least 2%', 'one car is not a family');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('label', 'x', 'platformIds', jsonb_build_array(a, a), 'evidenceUrl', src)) LIKE '%at least 2%', 'the same car twice is not a family');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('platformIds', jsonb_build_array(a, b), 'evidenceUrl', src)) LIKE 'Name%', 'a family needs a name');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('label', 'x', 'platformIds', jsonb_build_array(a, gen_random_uuid()), 'evidenceUrl', src)) LIKE '%is gone%', 'a car that no longer exists is refused');
  r := public.admin_save_body_family(jsonb_build_object('label', 'Wagon / Flair', 'platformIds', jsonb_build_array(a, b), 'evidenceUrl', src, 'dryRun', true));
  PERFORM pg_temp.ok((r ->> 'dryRun')::boolean AND (SELECT parent_id IS NULL FROM public.vehicle_platform WHERE id = a), 'a preview changes nothing');
  r := public.admin_save_body_family(jsonb_build_object('label', 'Wagon / Flair', 'platformIds', jsonb_build_array(a, b), 'evidenceUrl', src));
  fam := (r ->> 'familyId')::uuid;
  PERFORM pg_temp.ok((SELECT count(*) = 2 FROM public.vehicle_platform WHERE parent_id = fam AND family_evidence_url = src), 'the family holds both cars and the source');
  PERFORM pg_temp.ok(jsonb_array_length(public.admin_sister_groups() -> 'groups') = groups - 1 AND pg_temp.grp(a) IS NULL AND (pg_temp.grp(fam) ->> 'cars')::int = 3, 'two groups became one');
  r := public.admin_save_body_family(jsonb_build_object('label', 'Wagon / Flair', 'platformIds', jsonb_build_array(b, a), 'evidenceUrl', src));
  PERFORM pg_temp.ok((r ->> 'familyId')::uuid = fam AND (SELECT count(*) = 1 FROM public.vehicle_platform WHERE label = 'Wagon / Flair'), 'saving the same family twice makes one family');
  r := public.admin_sister_group(b);
  PERFORM pg_temp.ok((r ->> 'id')::uuid = fam AND (r ->> 'asked')::uuid = b AND jsonb_array_length(r -> 'bodies') = 2, 'an old link to one body opens its family');
  PERFORM pg_temp.ok(public.admin_sister_group(gen_random_uuid()) IS NULL, 'a platform that does not exist answers nothing');
  PERFORM pg_temp.ok(jsonb_array_length(public.admin_sister_group(empty_body) -> 'bodies') = 1, 'a platform with no car still opens');

  -- ---- a hidden car is never counted
  hidden := pg_temp.car(a, 'Zzone', 'Wagon', 2012, 2017); n := (pg_temp.grp(fam) ->> 'cars')::int;
  UPDATE public.vehicle_catalog SET status = 'retired' WHERE id = hidden;
  PERFORM pg_temp.ok((pg_temp.grp(fam) ->> 'cars')::int = n - 1, 'a hidden car is not counted');

  -- ---- moving, adding, renaming
  fam2 := (public.admin_save_body_family(jsonb_build_object('label', 'Wagon / Flair', 'platformIds', jsonb_build_array(c, d, e), 'evidenceUrl', src)) ->> 'familyId')::uuid;
  PERFORM pg_temp.ok(fam2 <> fam, 'another family may carry the same name');
  txt := pg_temp.refused(jsonb_build_object('familyId', fam, 'platformIds', jsonb_build_array(e), 'evidenceUrl', src));
  PERFORM pg_temp.ok(txt LIKE 'That body leaves Wagon / Flair%', 'moving a car out of another family asks first');
  r := public.admin_save_body_family(jsonb_build_object('familyId', fam, 'platformIds', jsonb_build_array(e), 'evidenceUrl', src, 'dryRun', true));
  PERFORM pg_temp.ok(r #>> '{leaves,0,label}' = 'Wagon / Flair' AND NOT (r #>> '{leaves,0,ends}')::boolean, 'the preview names the family it leaves');
  PERFORM public.admin_save_body_family(jsonb_build_object('familyId', fam, 'label', 'Wagon trio', 'platformIds', jsonb_build_array(e), 'evidenceUrl', 'https://example.com/other', 'move', true));
  PERFORM pg_temp.ok((SELECT parent_id = fam AND family_evidence_url = 'https://example.com/other' FROM public.vehicle_platform WHERE id = e)
    AND (SELECT label = 'Wagon trio' AND family_evidence_url = src FROM public.vehicle_platform WHERE id = fam), 'the car moved with its own source; the family kept its own');
  PERFORM public.admin_save_body_family(jsonb_build_object('familyId', fam, 'action', 'rename', 'label', 'Wagon R and friends'));
  PERFORM pg_temp.ok((SELECT label = 'Wagon R and friends' FROM public.vehicle_platform WHERE id = fam) AND pg_temp.refused(jsonb_build_object('familyId', fam, 'action', 'rename', 'label', ' ')) LIKE 'Name%', 'a family can be renamed, never to nothing');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('label', 'x', 'platformIds', jsonb_build_array(fam, c), 'evidenceUrl', src, 'move', true)) LIKE '%cannot be a member%', 'a family is never put in a family');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('familyId', c, 'platformIds', jsonb_build_array(a), 'evidenceUrl', src, 'move', true)) LIKE '%family is gone%', 'a plain platform is not taken for a family');

  PERFORM public.admin_save_body_family(jsonb_build_object('familyId', fam, 'action', 'rename', 'label', 'Never', 'dryRun', true));
  PERFORM pg_temp.ok((SELECT label = 'Wagon R and friends' FROM public.vehicle_platform WHERE id = fam), 'a rename that is only a try saves nothing');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('familyId', fam, 'action', 'remove', 'platformIds', jsonb_build_array(c))) LIKE '%not in this family any more%', 'a car that already left is not reported as taken out');

  -- ---- taking out; a family with one car left ends
  r := public.admin_save_body_family(jsonb_build_object('familyId', fam, 'action', 'remove', 'platformIds', jsonb_build_array(e)));
  PERFORM pg_temp.ok(NOT (r ->> 'ended')::boolean AND (SELECT parent_id IS NULL AND family_evidence_url IS NULL FROM public.vehicle_platform WHERE id = e), 'taken out, two are left, the family stays');
  INSERT INTO public.maintenance_manual (title, make, model, model_codes, market, year_from, year_to, status, platform_id, doc_type, file_sha256, file_key, page_count, page_from, page_to)
  VALUES ('Zz book', 'Zzone', 'Wagon', ARRAY['ZA1'], 'JP', 2012, 2017, 'checked', fam, 'owners_manual', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 'x/' || gen_random_uuid(), 10, 1, 10);
  r := public.admin_save_body_family(jsonb_build_object('familyId', fam, 'action', 'remove', 'platformIds', jsonb_build_array(b), 'dryRun', true));
  PERFORM pg_temp.ok((r ->> 'ended')::boolean AND r ->> 'blocked' LIKE '%1 manual', 'the preview says it ends, and what blocks it');
  PERFORM pg_temp.ok(pg_temp.refused(jsonb_build_object('familyId', fam, 'action', 'remove', 'platformIds', jsonb_build_array(b))) LIKE '%still used by 1 manual%'
    AND (SELECT parent_id = fam FROM public.vehicle_platform WHERE id = b), 'a family a manual points at never ends, and nothing moved');
  DELETE FROM public.maintenance_manual WHERE title = 'Zz book';
  r := public.admin_save_body_family(jsonb_build_object('familyId', fam, 'action', 'remove', 'platformIds', jsonb_build_array(b)));
  PERFORM pg_temp.ok((r ->> 'ended')::boolean AND NOT EXISTS (SELECT 1 FROM public.vehicle_platform WHERE id = fam) AND (SELECT parent_id IS NULL FROM public.vehicle_platform WHERE id = a), 'the last pair ends the family and frees both');
  fam3 := (public.admin_save_body_family(jsonb_build_object('label', 'Taker', 'platformIds', jsonb_build_array(a, c), 'evidenceUrl', src, 'move', true)) ->> 'familyId')::uuid;
  PERFORM pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.vehicle_platform WHERE id = fam2) AND (SELECT parent_id IS NULL FROM public.vehicle_platform WHERE id = d) AND (SELECT parent_id = fam3 FROM public.vehicle_platform WHERE id = c), 'a move that leaves one car behind ends that family');

  -- ---- shared parts
  SELECT id INTO part FROM public.maintenance_service_categories WHERE is_part LIMIT 1;
  INSERT INTO public.platform_component_link (platform_a_id, platform_b_id, scope, maintenance_component_id, position, platform_a_year_from, platform_b_year_from, evidence_url, note)
  VALUES (twin, a, 'component', part, 'front', 2010, 2012, src, 'same caliper') RETURNING id INTO link;
  r := public.admin_sister_group(a) #> '{shared,0}';
  PERFORM pg_temp.ok((r ->> 'hereId')::uuid = a AND (r ->> 'otherId')::uuid = twin AND (r ->> 'hereFrom')::int = 2012 AND (r ->> 'otherFrom')::int = 2010 AND r ->> 'note' = 'same caliper' AND r ->> 'status' = 'confirmed', 'a shared part reads the right way round from either car');
  PERFORM pg_temp.ok((pg_temp.grp(fam3) ->> 'shared')::int = 1 AND (pg_temp.grp(twin) ->> 'shared')::int = 1, 'both groups count it');
  BEGIN
    INSERT INTO public.platform_component_link (platform_a_id, platform_b_id, scope, maintenance_component_id, position, evidence_url) VALUES (a, twin, 'component', part, 'front', src);
    RAISE EXCEPTION 'FAILED: the same shared part the other way round was saved';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ok  the same shared part, the other way round, is refused'; END;
  INSERT INTO public.part_match_conflict (conflict_type, platform_component_link_id) VALUES ('system_link', link);
  PERFORM pg_temp.ok(public.admin_sister_group(a) #>> '{shared,0,status}' = 'confirmed', 'a conflict about the whole system says nothing about a link for one part');
  UPDATE public.platform_component_link SET scope = 'system' WHERE id = link;
  PERFORM pg_temp.ok(public.admin_sister_group(a) #>> '{shared,0,status}' = 'needs_checking', 'an open conflict shows as needs checking');

  -- ---- nobody else's family moved; only the server may call these
  PERFORM pg_temp.ok(NOT EXISTS (SELECT 1 FROM jsonb_each_text(coalesce(before, '{}')) x JOIN public.vehicle_platform p ON p.id = x.key::uuid WHERE p.parent_id::text IS DISTINCT FROM x.value), 'families that were there before are exactly as they were');
  PERFORM pg_temp.ok((SELECT bool_and(NOT has_function_privilege('anon', f, 'execute') AND NOT has_function_privilege('authenticated', f, 'execute') AND has_function_privilege('service_role', f, 'execute'))
    FROM unnest(ARRAY['public.admin_sister_groups()', 'public.admin_sister_group(uuid)', 'public.sister_family_in_use(uuid)', 'public.admin_save_body_family(jsonb)']) f), 'only the server can call them');
END $$;
ROLLBACK;
