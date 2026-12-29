-- Dominion parts organised like the maker's own catalogue (docs/plans/parts-catalogue-layout.md §6).
--
-- Sections belong to a maker; each car keeps which sections it has and which drawing goes with each. Where a part sits
-- is worked out on read (its evidence link and the pages read for the car), so only the owner's own choices are stored.
-- Server only: deny-all row security, service_role grants. Never sent to Roam Fleet or Roam Plug.
-- Additive only. The logbook line lives in the SQL pasted on production, never in this file.

CREATE TABLE IF NOT EXISTS public.catalogue_section (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  maker_norm text NOT NULL CHECK (maker_norm = lower(btrim(maker_norm)) AND maker_norm <> ''),
  -- The maker's own section number ("4803"). Empty for a section only a site without numbers lists.
  number text CHECK (number IS NULL OR number ~ '^[A-Za-z0-9_-]{2,20}$'),
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  name_key text NOT NULL CHECK (name_key <> ''),
  chapter text NOT NULL CHECK (chapter IN ('engine', 'chassis', 'body', 'electrical')),
  sort_order numeric NOT NULL DEFAULT 0,
  -- A name that matched nothing: the owner says "Same as…" or "Keep as its own".
  needs_answer boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS catalogue_section_maker_number
  ON public.catalogue_section (maker_norm, number) WHERE number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS catalogue_section_maker_name_no_number
  ON public.catalogue_section (maker_norm, name_key) WHERE number IS NULL;
CREATE INDEX IF NOT EXISTS catalogue_section_maker_name ON public.catalogue_section (maker_norm, name_key);

-- Another site's name for a numbered section. By number, so it can be known before the maker's list is loaded.
CREATE TABLE IF NOT EXISTS public.catalogue_section_alias (
  maker_norm text NOT NULL,
  name_key text NOT NULL,
  number text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (maker_norm, name_key)
);
INSERT INTO public.catalogue_section_alias (maker_norm, name_key, number)
VALUES ('toyota', 'rear monitor display and camera', '8606')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.car_catalogue_page (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_catalog_id uuid NOT NULL REFERENCES public.vehicle_catalog (id) ON DELETE CASCADE,
  site text NOT NULL,
  grade text NOT NULL,
  source_url text NOT NULL,
  fingerprint text NOT NULL,
  -- The page is made for this exact car, so a section missing from it is "Not listed for this version".
  exact_frame boolean NOT NULL DEFAULT false,
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vehicle_catalog_id, site, grade)
);

CREATE TABLE IF NOT EXISTS public.catalogue_drawing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sha256 text NOT NULL UNIQUE CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  r2_key text NOT NULL,
  content_type text NOT NULL,
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  site text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.car_catalogue_section (
  page_id uuid NOT NULL REFERENCES public.car_catalogue_page (id) ON DELETE CASCADE,
  section_id uuid NOT NULL REFERENCES public.catalogue_section (id) ON DELETE CASCADE,
  vehicle_catalog_id uuid NOT NULL REFERENCES public.vehicle_catalog (id) ON DELETE CASCADE,
  source_url text,
  sort_order integer NOT NULL DEFAULT 0,
  -- The drawing the page wires to this section, and the one saved. Different (or no drawing yet) = still to send.
  drawing_ref text,
  saved_ref text,
  drawing_id uuid REFERENCES public.catalogue_drawing (id) ON DELETE SET NULL,
  PRIMARY KEY (page_id, section_id)
);
CREATE INDEX IF NOT EXISTS car_catalogue_section_car ON public.car_catalogue_section (vehicle_catalog_id, section_id);
CREATE INDEX IF NOT EXISTS car_catalogue_section_section ON public.car_catalogue_section (section_id);
CREATE INDEX IF NOT EXISTS car_catalogue_section_drawing ON public.car_catalogue_section (drawing_id);

-- The owner's own choice of section. Keyed by the part number and brand, not by listing or part group, so undoing an
-- import or joining two parts never loses it.
CREATE TABLE IF NOT EXISTS public.car_part_place (
  vehicle_catalog_id uuid NOT NULL REFERENCES public.vehicle_catalog (id) ON DELETE CASCADE,
  number_norm text NOT NULL,
  brand_norm text NOT NULL DEFAULT '',
  position text NOT NULL DEFAULT '',
  side text NOT NULL DEFAULT '',
  section_id uuid NOT NULL REFERENCES public.catalogue_section (id) ON DELETE CASCADE,
  placed_by uuid NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vehicle_catalog_id, number_norm, brand_norm, position, side)
);
CREATE INDEX IF NOT EXISTS car_part_place_section ON public.car_part_place (section_id);

-- The grade each section page was read for, and each kept drawing's fingerprint (the same drawing is stored once).
ALTER TABLE public.research_saved_page ADD COLUMN IF NOT EXISTS grade text;
ALTER TABLE public.research_saved_page_diagram ADD COLUMN IF NOT EXISTS sha256 text;
CREATE INDEX IF NOT EXISTS research_saved_page_diagram_sha
  ON public.research_saved_page_diagram (sha256) WHERE sha256 IS NOT NULL;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['catalogue_section', 'catalogue_section_alias', 'car_catalogue_page', 'catalogue_drawing',
    'car_catalogue_section', 'car_part_place'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_deny_all', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', t || '_deny_all', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$$;

COMMENT ON TABLE public.catalogue_section IS 'One numbered section of a car maker''s own parts catalogue (Dominion only).';
COMMENT ON TABLE public.catalogue_section_alias IS 'Another catalogue site''s name for one of the maker''s sections.';
COMMENT ON TABLE public.car_catalogue_page IS 'A catalogue main page the owner added for a car: which site and which grade.';
COMMENT ON TABLE public.car_catalogue_section IS 'Which sections a car''s main page lists, and the drawing on each. Never says a part fits.';
COMMENT ON TABLE public.catalogue_drawing IS 'Catalogue drawings from main pages, one copy each. Private: Dominion staff only.';
COMMENT ON TABLE public.car_part_place IS 'The section the owner put a part number in, for one car.';

-- ---------------------------------------------------------------------------
-- Save one main page: the page, the maker's sections and the car's links to them. One transaction.
-- p_sections, in page order: [{number, name, nameKey, chapter, sort, url, drawingRef}]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.catalogue_save_main_page(
  p_car uuid, p_maker text, p_site text, p_grade text, p_url text, p_fingerprint text,
  p_exact boolean, p_sections jsonb, p_actor uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  v_page uuid;
  s jsonb;
  v_id uuid;
  v_order integer := 0;
  v_chapter text := 'engine';
  v_sort numeric := 0;
  v_new integer := 0;
  v_added boolean;
BEGIN
  -- Two tabs saving at once: one after the other, so names never double.
  PERFORM pg_advisory_xact_lock(hashtext('catalogue_section:' || p_maker));

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_sections) e WHERE e->>'number' IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.catalogue_section c WHERE c.maker_norm = p_maker AND c.number IS NOT NULL) THEN
    RETURN jsonb_build_object('code', 'needs_numbers');
  END IF;

  INSERT INTO public.car_catalogue_page AS p (vehicle_catalog_id, site, grade, source_url, fingerprint, uploaded_by)
  VALUES (p_car, p_site, p_grade, p_url, p_fingerprint, p_actor)
  ON CONFLICT (vehicle_catalog_id, site, grade) DO UPDATE
    SET source_url = EXCLUDED.source_url, fingerprint = EXCLUDED.fingerprint, updated_at = now()
  RETURNING p.id INTO v_page;

  FOR s IN SELECT value FROM jsonb_array_elements(p_sections) WITH ORDINALITY AS e(value, n) ORDER BY n LOOP
    v_order := v_order + 1;
    v_id := NULL;
    IF s->>'number' IS NOT NULL THEN
      INSERT INTO public.catalogue_section AS c (maker_norm, number, name, name_key, chapter, sort_order)
      VALUES (p_maker, s->>'number', s->>'name', s->>'nameKey', s->>'chapter', (s->>'sort')::numeric)
      ON CONFLICT (maker_norm, number) WHERE number IS NOT NULL DO UPDATE
        SET name = EXCLUDED.name, name_key = EXCLUDED.name_key, chapter = EXCLUDED.chapter, sort_order = EXCLUDED.sort_order
      RETURNING c.id INTO v_id;
    ELSE
      -- Same name (this car's own sections first), then a known other name, then one kept earlier.
      SELECT c.id INTO v_id
      FROM public.catalogue_section c
      LEFT JOIN public.catalogue_section_alias a ON a.maker_norm = c.maker_norm AND a.name_key = s->>'nameKey'
      WHERE c.maker_norm = p_maker AND (c.name_key = s->>'nameKey' OR c.number = a.number)
      ORDER BY (c.number IS NOT DISTINCT FROM a.number AND a.number IS NOT NULL) DESC,
               (c.number IS NOT NULL) DESC,
               EXISTS (SELECT 1 FROM public.car_catalogue_section x WHERE x.section_id = c.id AND x.vehicle_catalog_id = p_car) DESC,
               c.sort_order
      LIMIT 1;
      IF v_id IS NULL THEN
        INSERT INTO public.catalogue_section AS c (maker_norm, number, name, name_key, chapter, sort_order, needs_answer)
        VALUES (p_maker, NULL, s->>'name', s->>'nameKey', v_chapter, v_sort + 0.01, true)
        RETURNING c.id INTO v_id;
      END IF;
    END IF;
    SELECT c.chapter, c.sort_order INTO v_chapter, v_sort FROM public.catalogue_section c WHERE c.id = v_id;

    INSERT INTO public.car_catalogue_section AS l (page_id, section_id, vehicle_catalog_id, source_url, sort_order, drawing_ref)
    VALUES (v_page, v_id, p_car, s->>'url', v_order, s->>'drawingRef')
    ON CONFLICT (page_id, section_id) DO UPDATE
      SET source_url = EXCLUDED.source_url, sort_order = EXCLUDED.sort_order,
          -- A copy saved without its pictures never takes a drawing away.
          drawing_ref = COALESCE(EXCLUDED.drawing_ref, l.drawing_ref)
    RETURNING (l.xmax = 0) INTO v_added;
    IF v_added THEN v_new := v_new + 1; END IF;
  END LOOP;

  -- Only a whole page can say what is not listed: one saved while filtered to a chapter cannot.
  UPDATE public.car_catalogue_page p
  SET exact_frame = p_exact AND (
    SELECT count(DISTINCT c.chapter) = 4
    FROM public.car_catalogue_section l JOIN public.catalogue_section c ON c.id = l.section_id WHERE l.page_id = v_page
  )
  WHERE p.id = v_page;

  RETURN jsonb_build_object('pageId', v_page, 'added', v_new);
END;
$$;

-- One drawing saved: kept once, and put on every section of the page that uses it.
CREATE OR REPLACE FUNCTION public.catalogue_link_drawing(
  p_page uuid, p_ref text, p_sha text, p_key text, p_type text, p_width integer, p_height integer
)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  v_id uuid;
  v_done integer;
BEGIN
  INSERT INTO public.catalogue_drawing (sha256, r2_key, content_type, width, height, site)
  SELECT p_sha, p_key, p_type, p_width, p_height, p.site FROM public.car_catalogue_page p WHERE p.id = p_page
  ON CONFLICT (sha256) DO NOTHING;
  SELECT d.id INTO v_id FROM public.catalogue_drawing d WHERE d.sha256 = p_sha;
  UPDATE public.car_catalogue_section l SET drawing_id = v_id, saved_ref = p_ref
  WHERE l.page_id = p_page AND l.drawing_ref = p_ref;
  GET DIAGNOSTICS v_done = ROW_COUNT;
  RETURN v_done;
END;
$$;

-- "Same as 8606" / "Keep as its own" for a section that had no match.
CREATE OR REPLACE FUNCTION public.catalogue_answer_name(p_section uuid, p_same_as uuid)
RETURNS boolean
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  v_from public.catalogue_section;
  v_to public.catalogue_section;
BEGIN
  SELECT * INTO v_from FROM public.catalogue_section WHERE id = p_section AND number IS NULL FOR UPDATE;
  IF v_from.id IS NULL THEN RETURN false; END IF;
  IF p_same_as IS NULL THEN
    UPDATE public.catalogue_section SET needs_answer = false WHERE id = p_section;
    RETURN true;
  END IF;
  SELECT * INTO v_to FROM public.catalogue_section
  WHERE id = p_same_as AND maker_norm = v_from.maker_norm AND number IS NOT NULL;
  IF v_to.id IS NULL THEN RETURN false; END IF;

  INSERT INTO public.catalogue_section_alias (maker_norm, name_key, number)
  VALUES (v_from.maker_norm, v_from.name_key, v_to.number)
  ON CONFLICT (maker_norm, name_key) DO UPDATE SET number = EXCLUDED.number;
  UPDATE public.car_catalogue_section l SET section_id = v_to.id
  WHERE l.section_id = p_section
    AND NOT EXISTS (SELECT 1 FROM public.car_catalogue_section x WHERE x.page_id = l.page_id AND x.section_id = v_to.id);
  UPDATE public.car_part_place SET section_id = v_to.id WHERE section_id = p_section;
  DELETE FROM public.catalogue_section WHERE id = p_section;
  RETURN true;
END;
$$;

-- Every part number the car page counts: today's answer, plus this car's own listings for later build years, which
-- parts_for_vehicle leaves out because it checks the first build year only (F-08). Entries with no number are left out.
CREATE OR REPLACE FUNCTION public.catalogue_car_parts(p_car uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  WITH seen AS (
    SELECT v.part_id, v.part_name, v.oem_part_number, v.manufacturer, v.part_kind, v.tier, v.position, v.side,
           v.maintenance_component_id, v.evidence_url, v.match_status, v.fit_source, v.via, v.interchange_group_id
    FROM public.parts_for_vehicle(p_car, NULL::uuid, NULL::integer) v
  ),
  later AS (
    SELECT pm.id, pm.name, pm.oem_part_number, pm.manufacturer, pm.part_kind,
           CASE WHEN pm.part_kind IN ('oe_supplier', 'aftermarket', 'reman', 'used') THEN 4 ELSE 1 END, pl.position, pl.side,
           pm.maintenance_component_id, pl.evidence_url, 'live'::text,
           CASE WHEN pl.origin = 'auto_match_kept' THEN 'kept' ELSE 'listed' END, 'direct'::text, pl.interchange_group_id
    FROM public.vehicle_catalog car
    JOIN public.part_listing pl ON pl.vehicle_catalog_id = car.id
    JOIN public.part_master pm ON pm.interchange_group_id = pl.interchange_group_id
    WHERE car.id = p_car
      AND pm.catalog_decision IS DISTINCT FROM 'rejected'
      AND pl.year_from > car.production_start_year
      AND (car.production_end_year IS NULL OR pl.year_from <= car.production_end_year)
      AND NOT public.part_listing_exclusion_blocks(pl.interchange_group_id, car.id, pl.position, pl.side, pl.year_from)
      AND NOT EXISTS (
        SELECT 1 FROM seen s WHERE s.part_id = pm.id
          AND s.position IS NOT DISTINCT FROM pl.position AND s.side IS NOT DISTINCT FROM pl.side)
      AND NOT EXISTS (
        SELECT 1 FROM public.catalog_component_applicability a
        WHERE a.applicable = false AND a.component_id = pm.maintenance_component_id
          AND ((a.scope = 'variant' AND a.vehicle_catalog_id = car.id)
            OR (a.scope = 'platform' AND a.platform_id = car.platform_id)
            OR (a.scope = 'engine_family' AND a.engine_family_id = car.engine_family_id)))
  ),
  every AS (SELECT * FROM seen UNION ALL SELECT * FROM later),
  rows AS (
    SELECT e.*, pm.catalog_decision, pt.plain_label,
           own.year_from, own.year_to
    FROM every e
    LEFT JOIN public.part_master pm ON pm.id = e.part_id -- by-size parts (oil, battery, wipers) are not in part_master
    LEFT JOIN LATERAL (
      SELECT c.name AS plain_label FROM public.maintenance_service_categories c WHERE c.id = e.maintenance_component_id
    ) pt ON true
    LEFT JOIN LATERAL (
      SELECT min(l.year_from) AS year_from, max(l.year_to) AS year_to
      FROM public.part_listing l
      WHERE l.vehicle_catalog_id = p_car AND l.interchange_group_id = e.interchange_group_id
        AND l.position IS NOT DISTINCT FROM e.position AND l.side IS NOT DISTINCT FROM e.side
    ) own ON true
    WHERE btrim(COALESCE(e.oem_part_number, '')) <> ''
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'partId', r.part_id, 'name', COALESCE(r.plain_label, r.part_name), 'number', r.oem_part_number, 'brand', r.manufacturer,
    'kind', r.part_kind, 'tier', r.tier, 'position', r.position, 'side', r.side, 'componentId', r.maintenance_component_id,
    'evidenceUrl', r.evidence_url, 'matchStatus', r.match_status, 'decision', r.catalog_decision, 'fitSource', r.fit_source,
    'via', r.via, 'groupId', r.interchange_group_id, 'yearFrom', r.year_from, 'yearTo', r.year_to
  )), '[]'::jsonb) FROM rows r;
$$;

-- The section pages read for this car, newest first: each row's number and code, and the kept drawings.
CREATE OR REPLACE FUNCTION public.catalogue_car_pages_read(p_car uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id, 'url', p.source_url, 'site', p.domain, 'at', p.created_at,
    'grade', COALESCE(p.grade, v.version_code),
    'rows', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'number', r->>'number', 'line', r->>'groupLine', 'lineNo', (r->>'lineNo')::integer, 'group', r->>'group',
        'reason', r->>'reason', 'dates', r->>'dates', 'partType', r->>'partType', 'place', r->>'place'
      )), '[]'::jsonb)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p.result->'rows') = 'array' THEN p.result->'rows' ELSE '[]'::jsonb END) r
      WHERE COALESCE(r->>'number', '') <> ''
    ),
    'drawings', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', d.id, 'key', d.r2_key, 'width', d.width, 'height', d.height)
        ORDER BY d.created_at, d.id), '[]'::jsonb)
      FROM public.research_saved_page_diagram d
      WHERE d.saved_page_id = p.id AND d.deleted_at IS NULL AND (d.width >= 300 AND d.height >= 300 OR d.map_box IS NOT NULL)
    )
  ) ORDER BY p.created_at DESC), '[]'::jsonb)
  FROM public.research_saved_page p
  LEFT JOIN public.research_car_site_version v ON v.vehicle_catalog_id = p.vehicle_catalog_id AND v.domain = p.domain
  WHERE p.vehicle_catalog_id = p_car AND p.status = 'done';
$$;

REVOKE ALL ON FUNCTION public.catalogue_save_main_page(uuid, text, text, text, text, text, boolean, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogue_save_main_page(uuid, text, text, text, text, text, boolean, jsonb, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.catalogue_link_drawing(uuid, text, text, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogue_link_drawing(uuid, text, text, text, text, integer, integer) TO service_role;
REVOKE ALL ON FUNCTION public.catalogue_answer_name(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogue_answer_name(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.catalogue_car_parts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogue_car_parts(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.catalogue_car_pages_read(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogue_car_pages_read(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
