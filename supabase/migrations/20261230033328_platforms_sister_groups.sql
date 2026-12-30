-- Platforms page (docs/plans/platforms-redesign.md): the list of sister groups, one group's page, and safer family changes.
-- Nothing is dropped and no car is changed. The rule against saving one shared part twice, either way round,
-- already exists (platform_component_link_natural).

-- ---- the list: every group with a live car, in one answer (one value, so the 1,000-row cap cannot cut it)
CREATE OR REPLACE FUNCTION public.admin_sister_groups()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH body AS (
    SELECT p.id, p.code, p.maker, coalesce(p.parent_id, p.id) AS gid FROM public.vehicle_platform p
  ), car AS (
    SELECT c.id, b.gid, b.id AS body_id, btrim(c.make) AS make, btrim(c.model) AS model,
      c.production_start_year AS y1, c.production_end_year AS y2
    FROM public.vehicle_catalog_live c JOIN body b ON b.id = c.platform_id
  ), model AS (
    SELECT gid, make, model, count(*) OVER (PARTITION BY gid, make) AS of_make
    FROM (SELECT DISTINCT gid, make, model FROM car) d
  ), models AS (
    SELECT gid, count(*) AS n, jsonb_agg(jsonb_build_object('make', make, 'model', model) ORDER BY of_make DESC, make, model) AS list
    FROM model GROUP BY gid
  ), body_model AS (
    SELECT body_id, jsonb_agg(jsonb_build_object('make', make, 'model', model) ORDER BY make, model) AS list
    FROM (SELECT DISTINCT body_id, make, model FROM car) d GROUP BY body_id
  ), body_car AS (
    SELECT body_id, count(*) AS n, min(y1) AS y1, CASE WHEN bool_or(y2 IS NULL AND y1 IS NOT NULL) THEN NULL ELSE max(y2) END AS y2 FROM car GROUP BY body_id
  ), total AS (
    SELECT gid, count(*) AS cars, min(y1) AS y1, CASE WHEN bool_or(y2 IS NULL AND y1 IS NOT NULL) THEN NULL ELSE max(y2) END AS y2 FROM car GROUP BY gid
  ), part AS (
    SELECT c.gid, count(DISTINCT l.interchange_group_id) AS n
    FROM public.part_listing l JOIN car c ON c.id = l.vehicle_catalog_id GROUP BY c.gid
  ), link AS (
    SELECT e.gid, count(DISTINCT e.id) AS n FROM (
      SELECT l.id, b.gid FROM public.platform_component_link l JOIN body b ON b.id IN (l.platform_a_id, l.platform_b_id)
    ) e GROUP BY e.gid
  ), bodies AS (
    SELECT b.gid, jsonb_agg(jsonb_build_object(
      'id', b.id, 'code', b.code, 'maker', b.maker, 'models', coalesce(m.list, '[]'::jsonb),
      'cars', coalesce(n.n, 0), 'yearFrom', n.y1, 'yearTo', n.y2
    ) ORDER BY b.maker, b.code) AS list
    FROM body b LEFT JOIN body_model m ON m.body_id = b.id LEFT JOIN body_car n ON n.body_id = b.id
    WHERE b.id <> b.gid OR n.n > 0
    GROUP BY b.gid
  )
  SELECT jsonb_build_object('groups', coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'kind', CASE WHEN p.maker = 'family' THEN 'family' ELSE 'platform' END,
    'name', CASE WHEN p.maker = 'family' THEN coalesce(p.label, p.code) END,
    'sisters', p.maker = 'family' OR m.n > 1,
    'models', m.list,
    'bodies', b.list,
    'yearFrom', t.y1, 'yearTo', t.y2,
    'cars', t.cars, 'parts', coalesce(part.n, 0), 'shared', coalesce(link.n, 0)
  ) ORDER BY (p.maker = 'family') DESC, t.cars DESC, m.list ->> 0, p.id), '[]'::jsonb))
  FROM total t
  JOIN public.vehicle_platform p ON p.id = t.gid
  JOIN models m ON m.gid = t.gid
  JOIN bodies b ON b.gid = t.gid
  LEFT JOIN part ON part.gid = t.gid
  LEFT JOIN link ON link.gid = t.gid
$$;

-- ---- one group: a family or a platform. A body that is in a family answers with its family.
CREATE OR REPLACE FUNCTION public.admin_sister_group(p_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH g AS (
    SELECT root.* FROM public.vehicle_platform asked
    JOIN public.vehicle_platform root ON root.id = coalesce(asked.parent_id, asked.id)
    WHERE asked.id = p_id
  ), body AS (
    SELECT p.* FROM public.vehicle_platform p JOIN g ON p.id = g.id OR p.parent_id = g.id
  ), car AS (
    SELECT c.*, b.id AS body_id FROM public.vehicle_catalog_live c JOIN body b ON b.id = c.platform_id
  ), car_part AS (
    SELECT l.vehicle_catalog_id, count(DISTINCT l.interchange_group_id) AS n
    FROM public.part_listing l JOIN car ON car.id = l.vehicle_catalog_id GROUP BY 1
  ), link AS (
    SELECT l.*, l.platform_a_id IN (SELECT id FROM body) AS a_here
    FROM public.platform_component_link l
    WHERE l.platform_a_id IN (SELECT id FROM body) OR l.platform_b_id IN (SELECT id FROM body)
  )
  SELECT jsonb_build_object(
    'id', g.id,
    'asked', p_id,
    'kind', CASE WHEN g.maker = 'family' THEN 'family' ELSE 'platform' END,
    'name', CASE WHEN g.maker = 'family' THEN coalesce(g.label, g.code) END,
    'source', g.family_evidence_url,
    'parts', (SELECT count(DISTINCT l.interchange_group_id) FROM public.part_listing l JOIN car ON car.id = l.vehicle_catalog_id),
    'bodies', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', b.id, 'code', b.code, 'maker', b.maker, 'source', b.family_evidence_url,
        'cars', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', c.id, 'make', btrim(c.make), 'model', btrim(c.model), 'chassis', c.chassis_code, 'trim', c.catalog_trim,
            'engine', c.engine_code, 'litres', c.engine_displacement_l, 'fuel', c.fuel_type, 'engineType', c.engine_type, 'drive', c.drivetrain, 'yearFrom', c.production_start_year, 'yearTo', c.production_end_year,
            'parts', coalesce(cp.n, 0)
          ) ORDER BY c.make, c.model, c.production_start_year DESC NULLS LAST, c.chassis_code, c.drivetrain, c.id)
          FROM car c LEFT JOIN car_part cp ON cp.vehicle_catalog_id = c.id WHERE c.body_id = b.id
        ), '[]'::jsonb)
      ) ORDER BY b.maker, b.code)
      FROM body b
      WHERE b.maker <> 'family' OR EXISTS (SELECT 1 FROM car c WHERE c.body_id = b.id)
    ), '[]'::jsonb),
    'shared', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'scope', l.scope, 'position', l.position, 'side', l.side,
        'partTypeId', l.maintenance_component_id, 'partType', coalesce(k.plain_name, k.name),
        'hereId', h.id, 'hereCode', h.code, 'hereMaker', h.maker,
        'otherId', o.id, 'otherCode', o.code, 'otherMaker', o.maker,
        'hereModels', (SELECT jsonb_agg(DISTINCT btrim(c.model)) FROM public.vehicle_catalog_live c WHERE c.platform_id = h.id),
        'otherModels', (SELECT jsonb_agg(DISTINCT btrim(c.model)) FROM public.vehicle_catalog_live c WHERE c.platform_id = o.id),
        'hereFrom', CASE WHEN l.a_here THEN l.platform_a_year_from ELSE l.platform_b_year_from END,
        'hereTo', CASE WHEN l.a_here THEN l.platform_a_year_to ELSE l.platform_b_year_to END,
        'otherFrom', CASE WHEN l.a_here THEN l.platform_b_year_from ELSE l.platform_a_year_from END,
        'otherTo', CASE WHEN l.a_here THEN l.platform_b_year_to ELSE l.platform_a_year_to END,
        'source', l.evidence_url, 'note', l.note,
        'status', CASE
          WHEN EXISTS (
            SELECT 1 FROM public.part_match_conflict x
            WHERE x.platform_component_link_id = l.id AND x.status = 'open' AND x.conflict_type = 'system_link'
              -- Only about the link as it is now: one opened before the link was changed no longer counts.
              AND l.scope = 'system' AND (x.matched_key IS NULL OR x.matched_key = l.scope || ':' || l.maintenance_component_id::text)
          ) THEN 'needs_checking'
          WHEN l.evidence_url ~* '^https?://\S+$' THEN 'confirmed'
          ELSE 'needs_source' END
      ) ORDER BY coalesce(k.plain_name, k.name), l.created_at, l.id)
      FROM link l
      JOIN public.vehicle_platform h ON h.id = CASE WHEN l.a_here THEN l.platform_a_id ELSE l.platform_b_id END
      JOIN public.vehicle_platform o ON o.id = CASE WHEN l.a_here THEN l.platform_b_id ELSE l.platform_a_id END
      JOIN public.maintenance_service_categories k ON k.id = l.maintenance_component_id
    ), '[]'::jsonb)
  )
  FROM g
$$;

-- ---- what still points at a family record itself. NULL = nothing, so the family can end.
CREATE OR REPLACE FUNCTION public.sister_family_in_use(p_family uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT string_agg(n || ' ' || CASE WHEN n = 1 THEN one ELSE many END, ', ' ORDER BY many)
  FROM (
    SELECT count(*) AS n, 'car' AS one, 'cars' AS many FROM public.vehicle_catalog WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'manual', 'manuals' FROM public.maintenance_manual WHERE platform_id = p_family OR p_family = ANY (extra_platform_ids)
    UNION ALL SELECT count(*), 'schedule row', 'schedule rows' FROM public.maintenance_task_templates WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'spec', 'specs' FROM public.catalog_spec_value WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'fit rule', 'fit rules' FROM public.interchange_fitment_rule WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'part rule', 'part rules' FROM public.catalog_component_applicability WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'suggested rule', 'suggested rules' FROM public.part_rule_proposal WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'part request', 'part requests' FROM public.parts_sourcing_requests WHERE platform_id = p_family
    UNION ALL SELECT count(*), 'shared part', 'shared parts' FROM public.platform_component_link WHERE p_family IN (platform_a_id, platform_b_id)
  ) used WHERE n > 0
$$;

-- ---- make, add to, take out of, or rename a family
CREATE OR REPLACE FUNCTION public.admin_save_body_family(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_label text := NULLIF(btrim(coalesce(p_input ->> 'label', '')), '');
  v_evidence text := NULLIF(btrim(coalesce(p_input ->> 'evidenceUrl', '')), '');
  v_reason text := NULLIF(btrim(coalesce(p_input ->> 'reason', '')), '');
  v_family uuid := NULLIF(p_input ->> 'familyId', '')::uuid;
  v_action text := coalesce(NULLIF(lower(btrim(coalesce(p_input ->> 'action', ''))), ''), 'add');
  v_dry boolean := coalesce((p_input ->> 'dryRun')::boolean, false);
  v_move boolean := coalesce((p_input ->> 'move')::boolean, false);
  v_ids uuid[];
  v_after uuid[];
  v_donors uuid[] := '{}';
  v_ending uuid[] := '{}';
  v_leaves jsonb := '[]'::jsonb;
  v_names text;
  v_used text;
  v_code text;
  v_same uuid;
  v_row record;
BEGIN
  IF v_action NOT IN ('add', 'remove', 'rename') THEN RAISE EXCEPTION 'Choose add, remove or rename'; END IF;
  -- One family change at a time: two presses, or two people, can never make two families or half a move.
  PERFORM pg_advisory_xact_lock(hashtext('sister_family'));

  IF v_family IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.vehicle_platform WHERE id = v_family AND maker = 'family') THEN
    RAISE EXCEPTION 'This family is gone. Go back to Platforms and try again.';
  END IF;
  IF v_family IS NULL AND v_action <> 'add' THEN RAISE EXCEPTION 'Choose the sister family'; END IF;
  IF v_label IS NULL AND (v_action = 'rename' OR (v_action = 'add' AND v_family IS NULL)) THEN RAISE EXCEPTION 'Name the sister family'; END IF;
  IF length(v_label) > 80 THEN RAISE EXCEPTION 'That name is too long (80 letters at most)'; END IF;

  IF v_action = 'rename' THEN
    IF v_dry THEN RETURN jsonb_build_object('familyId', v_family, 'dryRun', true, 'ended', false, 'leaves', v_leaves); END IF;
    UPDATE public.vehicle_platform SET label = v_label WHERE id = v_family AND label IS DISTINCT FROM v_label;
    RETURN jsonb_build_object('familyId', v_family, 'dryRun', false, 'ended', false, 'leaves', v_leaves);
  END IF;

  IF v_action = 'add' THEN
    IF v_evidence IS NULL THEN RAISE EXCEPTION 'A sister family needs a source link'; END IF;
    IF v_evidence !~* '^https?://[^\s/]+\.[^\s]+$' THEN RAISE EXCEPTION 'The source must be a web link, like https://…'; END IF;
  END IF;

  SELECT coalesce(array_agg(DISTINCT value::uuid), '{}') INTO v_ids
  FROM jsonb_array_elements_text(coalesce(p_input -> 'platformIds', '[]'::jsonb)) AS value;
  IF cardinality(v_ids) = 0 THEN RAISE EXCEPTION 'Pick a car first'; END IF;
  IF (SELECT count(*) FROM public.vehicle_platform WHERE id = ANY (v_ids)) < cardinality(v_ids) THEN
    RAISE EXCEPTION 'One of these cars is gone. Go back and pick again.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.vehicle_platform p WHERE p.id = ANY (v_ids)
      AND (p.maker = 'family' OR EXISTS (SELECT 1 FROM public.vehicle_platform child WHERE child.parent_id = p.id))
  ) THEN RAISE EXCEPTION 'A family cannot be a member of a family'; END IF;

  IF v_action = 'remove' THEN
    IF NOT EXISTS (SELECT 1 FROM public.vehicle_platform WHERE parent_id = v_family AND id = ANY (v_ids)) THEN RAISE EXCEPTION 'That car is not in this family any more'; END IF;
    SELECT coalesce(array_agg(id), '{}') INTO v_after FROM public.vehicle_platform WHERE parent_id = v_family AND NOT id = ANY (v_ids);
    IF cardinality(v_after) < 2 THEN v_ending := ARRAY[v_family]; END IF;
  ELSE
    IF v_family IS NULL THEN
      -- The same name and the same cars again: it is already saved.
      SELECT f.id INTO v_same FROM public.vehicle_platform f
      WHERE f.maker = 'family' AND f.label = v_label
        AND (SELECT array_agg(m.id ORDER BY m.id) FROM public.vehicle_platform m WHERE m.parent_id = f.id)
          = (SELECT array_agg(x ORDER BY x) FROM unnest(v_ids) x)
      LIMIT 1;
      v_family := v_same;
    END IF;
    SELECT array_agg(DISTINCT id) INTO v_after FROM public.vehicle_platform WHERE id = ANY (v_ids) OR parent_id = v_family;
    IF cardinality(v_after) < 2 THEN RAISE EXCEPTION 'A family needs at least 2 cars'; END IF;

    FOR v_row IN
      SELECT f.id, coalesce(f.label, f.code) AS label,
        (SELECT count(*) FROM public.vehicle_platform m WHERE m.parent_id = f.id AND NOT m.id = ANY (v_ids)) AS left_over,
        jsonb_agg(p.id) AS bodies
      FROM public.vehicle_platform p JOIN public.vehicle_platform f ON f.id = p.parent_id
      WHERE p.id = ANY (v_ids) AND p.parent_id IS DISTINCT FROM v_family
      GROUP BY f.id, f.label, f.code ORDER BY 2
    LOOP
      v_donors := v_donors || v_row.id;
      IF v_row.left_over < 2 THEN v_ending := v_ending || v_row.id; END IF;
      v_names := concat_ws(', ', v_names, v_row.label);
      v_leaves := v_leaves || jsonb_build_array(jsonb_build_object('id', v_row.id, 'label', v_row.label, 'bodies', v_row.bodies, 'ends', v_row.left_over < 2));
    END LOOP;
    IF cardinality(v_donors) > 0 AND NOT v_move AND NOT v_dry THEN RAISE EXCEPTION 'That body leaves %', v_names; END IF;
  END IF;

  -- A family with one car left ends, but never while something still points at it.
  SELECT string_agg(coalesce(f.label, f.code) || ' is still used by ' || u.used, '; ') INTO v_used
  FROM unnest(v_ending) e(id) JOIN public.vehicle_platform f ON f.id = e.id
  CROSS JOIN LATERAL (SELECT public.sister_family_in_use(e.id) AS used) u WHERE u.used IS NOT NULL;

  IF v_dry THEN
    RETURN jsonb_build_object('familyId', v_family, 'dryRun', true, 'ended', v_action = 'remove' AND cardinality(v_ending) > 0,
      'blocked', v_used, 'leaves', v_leaves, 'bodyIds', to_jsonb(v_after));
  END IF;
  IF v_used IS NOT NULL THEN RAISE EXCEPTION '%, so it cannot end yet.', v_used; END IF;

  IF v_action = 'remove' THEN
    UPDATE public.vehicle_platform SET parent_id = NULL, family_evidence_url = NULL WHERE id = ANY (v_ids) AND parent_id = v_family;
  ELSE
    IF v_family IS NULL THEN
      v_code := coalesce(NULLIF(btrim(left(regexp_replace(upper(v_label), '[^A-Z0-9]+', '-', 'g'), 40), '-'), ''), 'SISTER') || '-FAMILY';
      IF EXISTS (SELECT 1 FROM public.vehicle_platform WHERE maker = 'family' AND code = v_code) THEN
        v_code := v_code || '-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 6));
      END IF;
      INSERT INTO public.vehicle_platform (code, label, maker, notes, family_evidence_url)
      VALUES (v_code, v_label, 'family', coalesce(v_reason, 'Sister family'), v_evidence) RETURNING id INTO v_family;
    ELSE
      UPDATE public.vehicle_platform SET label = coalesce(v_label, label), notes = coalesce(v_reason, notes)
      WHERE id = v_family AND (label IS DISTINCT FROM coalesce(v_label, label) OR notes IS DISTINCT FROM coalesce(v_reason, notes));
    END IF;
    UPDATE public.vehicle_platform SET parent_id = v_family, family_evidence_url = v_evidence
    WHERE id = ANY (v_ids) AND parent_id IS DISTINCT FROM v_family;
  END IF;

  IF cardinality(v_ending) > 0 THEN
    UPDATE public.vehicle_platform SET parent_id = NULL, family_evidence_url = NULL WHERE parent_id = ANY (v_ending);
    DELETE FROM public.vehicle_platform WHERE id = ANY (v_ending) AND maker = 'family';
  END IF;
  RETURN jsonb_build_object('familyId', v_family, 'dryRun', false, 'ended', v_family = ANY (v_ending), 'leaves', v_leaves, 'bodyIds', to_jsonb(v_after));
END;
$$;

-- admin_platforms, admin_platform, admin_platform_export and admin_body_families stay until the new page is live everywhere.
REVOKE ALL ON FUNCTION public.admin_sister_groups() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_sister_group(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sister_family_in_use(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_save_body_family(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_sister_groups() TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_sister_group(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.sister_family_in_use(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_body_family(jsonb) TO service_role;
