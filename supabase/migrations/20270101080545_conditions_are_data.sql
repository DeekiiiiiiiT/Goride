-- What a printed service line depends on ("CVT only", "3-electrode plug") is data, compared with each car by one rule.
-- Until now every wording had its own test in maintenance_rule_fits_car, and wording no test knew was ignored, so the
-- line reached every car in the book. Now: a wording is explained once (condition_phrase), a car's facts are kept once
-- (the catalogue, or car_fact), and a line whose wording or car fact is not known waits. docs/plans/manual-conditions.md

-- The kinds of fact a line may depend on. A new kind is a new row, never a new column.
CREATE TABLE public.car_fact_kind (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  question text NOT NULL CHECK (btrim(question) <> ''),
  -- [{"value":"yes","label":"Yes"}]. Empty: the values are open (an engine code).
  answers jsonb NOT NULL DEFAULT '[{"value":"yes","label":"Yes"},{"value":"no","label":"No"}]' CHECK (jsonb_typeof(answers) = 'array'),
  -- The fact is "does the car have this part", and the part's own record already answers it.
  part_code text,
  source text NOT NULL DEFAULT 'roam' CHECK (source IN ('roam', 'book', 'owner')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One car's answer, kept only when the catalogue's own columns do not hold it. An answer that changes ends; it is not lost.
CREATE TABLE public.car_fact (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_catalog_id uuid NOT NULL REFERENCES public.vehicle_catalog (id) ON DELETE CASCADE,
  fact_key text NOT NULL REFERENCES public.car_fact_kind (key) ON UPDATE CASCADE ON DELETE RESTRICT,
  value text NOT NULL CHECK (btrim(value) <> ''),
  source text NOT NULL CHECK (source IN ('owner', 'manual')),
  manual_id uuid REFERENCES public.maintenance_manual (id) ON DELETE SET NULL,
  evidence_page integer CHECK (evidence_page >= 1),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid
);
CREATE UNIQUE INDEX car_fact_one_answer ON public.car_fact (vehicle_catalog_id, fact_key) WHERE ended_at IS NULL;
CREATE INDEX car_fact_manual ON public.car_fact (manual_id) WHERE manual_id IS NOT NULL;

-- Each printed wording, explained once. checks: [{"fact":"gearbox","is":["cvt"]}]; every one must be true.
CREATE TABLE public.condition_phrase (
  key text PRIMARY KEY CHECK (btrim(key) <> ''),
  printed text NOT NULL,
  -- car: which cars the line is for. part: which kind of the part ("iridium plug"). words: neither ("LLC").
  about text NOT NULL CHECK (about IN ('car', 'part', 'words')),
  checks jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(checks) = 'array'),
  source text NOT NULL CHECK (source IN ('roam', 'book', 'owner')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((about = 'words') = (jsonb_array_length(checks) = 0))
);

ALTER TABLE public.car_fact_kind ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_fact ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.condition_phrase ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.car_fact_kind, public.car_fact, public.condition_phrase FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.car_fact_kind, public.car_fact, public.condition_phrase TO service_role;

-- The words that carry the meaning: "Vehicles equipped with CVT" and "CVT vehicles" are one wording, and so are "plug"
-- and "plugs".
CREATE FUNCTION private.mm_phrase_key(p_text text)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT btrim(regexp_replace(regexp_replace(
    regexp_replace(
      regexp_replace( -- "AT車のみ" and "AT車" say the same
        regexp_replace(lower(regexp_replace(normalize(COALESCE(p_text, ''), NFKC), '車?(のみ)?\s*$', '')), '\m([am])/t\M', '\1t', 'g'),
        '[^[:alnum:]]+', ' ', 'g'),
      -- "wet type" is wet, but "type A" names a type
      '\m(vehicles?|cars?|models?|equipped|fitted|installed|with|for|the|an|of|system|only|type(?!\s+[[:alnum:]]\M)|a(?=\s+[[:alnum:]]{2}))\M', ' ', 'g'),
    '\s+', ' ', 'g'), '([a-z]{2}[a-rt-z])s\M', '\1', 'g'));
$function$;

-- One wording on its own. An engine name is read, not listed: "3NR-VE", "GD engine", "GD原動機搭載車".
CREATE FUNCTION private.mm_phrase_known(p_text text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE
  v_out jsonb;
  v_text text := btrim(normalize(COALESCE(p_text, ''), NFKC));
  v_engine text;
  v_gears text[];
BEGIN
  SELECT COALESCE(jsonb_agg(x || jsonb_build_object('part', p.about = 'part')) FILTER (WHERE x IS NOT NULL), '[]'::jsonb) INTO v_out
  FROM public.condition_phrase p LEFT JOIN LATERAL jsonb_array_elements(p.checks) x ON true
  WHERE p.key = private.mm_phrase_key(v_text) GROUP BY p.key;
  IF FOUND THEN RETURN v_out; END IF;
  -- A gearbox with its number of gears: "5MT", "6-speed automatic". The number only matters when the book prints
  -- another line for that part, so it is a "part" check.
  v_gears := regexp_match(v_text, '^([0-9]{1,2})[- ]?(?:speed )?(AT|MT|DCT|automatic|manual)(?: transmission| gearbox)?(?: vehicles?)?$', 'i');
  IF v_gears IS NOT NULL THEN
    v_out := jsonb_build_array(jsonb_build_object('fact', 'gearbox', 'part', false, 'is',
      jsonb_build_array(CASE WHEN v_gears[1]::int = 1 THEN 'single' WHEN v_gears[2] ~* '^m' THEN 'manual' WHEN v_gears[2] ~* '^d' THEN 'dct' ELSE 'geared' END)));
    RETURN CASE WHEN v_gears[1]::int = 1 THEN v_out
      ELSE v_out || jsonb_build_array(jsonb_build_object('fact', 'gears', 'part', true, 'is', jsonb_build_array(v_gears[1]::int::text))) END;
  END IF;
  v_engine := substring(v_text FROM '^((?:[0-9]{0,2}[A-Z]{1,3}|[A-Z][0-9]{2}[A-Z]?)(?:-[A-Z]{2,5})?)(?: engines?| engine vehicles?| engine cars?| equipped vehicles?|原動機搭載車|原動機搭載車のみ|エンジン搭載車)?$');
  -- A short code alone ("15X") can be a grade: only a full engine code, or one called an engine, is an engine.
  IF v_engine IS NULL OR (v_engine !~ '-' AND v_text !~* 'engine|原動機|エンジン') THEN RETURN NULL; END IF;
  RETURN jsonb_build_array(jsonb_build_object('fact', 'engine', 'starts', jsonb_build_array(regexp_replace(lower(v_engine), '[^a-z0-9]', '', 'g')), 'part', false));
END;
$function$;

-- The checks a printed wording means. NULL: nobody has explained it yet. A wording made of known pieces needs no entry of
-- its own: pieces on different facts must all be true ("CVT, except turbo"), pieces on one fact widen it ("iridium,
-- platinum"), and an exception or a bracket narrows it ("automatic, except CVT", "automatic (CVT)"). Words that say nothing
-- by themselves ("Type A") or break off ("4WD with") are not explained: nothing printed is ever dropped. Neither is a list
-- that reads two ways: "Except CVT and turbo" (is turbo left out too?), "4WD or turbo" (one is enough), "MT, 5AT".
CREATE FUNCTION private.mm_phrase_checks(p_text text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE
  v_piece text;
  v_known jsonb := private.mm_phrase_known(p_text);
  v_out jsonb := '[]'::jsonb;
  v_list text;
  c jsonb;
  v_at int;
  v_new jsonb;
  v_inside boolean := false;
  v_except boolean;
  v_carry boolean := false; -- an exception was opened, and the next piece may belong to it
  v_plain boolean := false; -- the piece before had no exception word: "CVT車、ターボ車を除く"
  v_either boolean;
  v_before jsonb;
BEGIN
  IF COALESCE(p_text, '') !~ '[[:alnum:]]' THEN RETURN '[]'::jsonb; END IF;
  IF private.mm_phrase_key(p_text) = '' OR p_text ~* '\m(with|without|for|of|except|and|or)\s*$' THEN RETURN NULL; END IF;
  IF v_known IS NOT NULL THEN RETURN v_known; END IF;
  -- M/T and A/T are words, not two pieces.
  -- A piece that starts with | was joined by "or" or "/".
  FOREACH v_piece IN ARRAY regexp_split_to_array(regexp_replace(replace(replace(regexp_replace(normalize(p_text, NFKC), '\m([AaMm])/([Tt])\M', '\1\2', 'g'), '(', ',('), ')', ',)'),
      '\s+or\s+|/|または|又は|若しくは', ',|', 'gi'), '[,;、・]|\s+and\s+') LOOP
    IF v_piece LIKE '(%' THEN v_inside := true; v_plain := false; ELSIF v_piece LIKE ')%' THEN v_inside := false; v_carry := false; v_plain := false; END IF;
    CONTINUE WHEN v_piece !~ '[[:alnum:]]';
    v_either := v_piece LIKE '|%';
    v_piece := btrim(v_piece, '()| ');
    v_known := private.mm_phrase_known(v_piece);
    IF v_known IS NULL THEN RETURN NULL; END IF;
    v_except := v_piece ~* '^(except|excluding|without|not|non|no|other than)\M|除く|以外';
    IF (v_carry AND NOT v_except AND v_piece !~* '^with\M') OR (v_plain AND v_piece ~ '除く|以外') THEN RETURN NULL; END IF;
    v_carry := v_piece ~* '^(except|excluding|without|not|other than)\M';
    v_plain := NOT v_except;
    -- "Either" can only be kept as one check, so both sides must be about the same facts and differ on one of them.
    IF v_either AND (v_before IS NULL
        OR (SELECT array_agg(x ->> 'fact' ORDER BY x ->> 'fact') FROM jsonb_array_elements(v_before) x) IS DISTINCT FROM (SELECT array_agg(x ->> 'fact' ORDER BY x ->> 'fact') FROM jsonb_array_elements(v_known) x)
        OR (SELECT count(*) FROM jsonb_array_elements(v_known) x WHERE x ->> 'fact' <> 'gears' AND NOT v_before @> jsonb_build_array(x)) > 1) THEN
      RETURN NULL;
    END IF;
    v_before := v_known;
    FOR c IN SELECT * FROM jsonb_array_elements(v_known) LOOP
      v_list := CASE WHEN c ? 'starts' THEN 'starts' ELSE 'is' END;
      v_at := (SELECT (o.n - 1)::int FROM jsonb_array_elements(v_out) WITH ORDINALITY o(x, n) WHERE o.x ->> 'fact' = c ->> 'fact' AND o.x ? v_list LIMIT 1);
      IF v_at IS NULL THEN
        v_out := v_out || jsonb_build_array(c);
        CONTINUE;
      END IF;
      IF v_except THEN
        SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_new FROM jsonb_array_elements(v_out -> v_at -> v_list) x WHERE (c -> v_list) @> jsonb_build_array(x);
        IF v_new = '[]'::jsonb THEN RETURN NULL; END IF;
      ELSE
        v_new := '[]'::jsonb;
        IF v_inside THEN
          SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_new FROM jsonb_array_elements(v_out -> v_at -> v_list) x WHERE (c -> v_list) @> jsonb_build_array(x);
        END IF;
        IF v_new = '[]'::jsonb THEN
          -- "MT, 5AT": one side counts its gears and the other does not.
          IF c ->> 'fact' = 'gearbox' AND (v_known @> '[{"fact":"gears"}]') <> (v_out @> '[{"fact":"gears"}]') THEN RETURN NULL; END IF;
          SELECT jsonb_agg(DISTINCT x) INTO v_new FROM jsonb_array_elements((v_out -> v_at -> v_list) || (c -> v_list)) x;
        END IF;
      END IF;
      v_out := jsonb_set(v_out, ARRAY[v_at::text, v_list], v_new);
    END LOOP;
  END LOOP;
  RETURN v_out;
END;
$function$;

-- What one service line depends on: its remark, and the gearbox its own name gives ("Manual transmission oil") when the
-- remark does not speak about that fact.
CREATE FUNCTION private.mm_line_checks(p_task_name text, p_applies_to text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE
  v_remark text := COALESCE(NULLIF(btrim(p_applies_to), ''), substring(p_task_name FROM '\((.*)\)\s*$'), '');
  v_name text := ' ' || private.mm_phrase_key(regexp_replace(p_task_name, '\(.*\)\s*$', '')) || ' ';
  v_out jsonb := private.mm_phrase_checks(v_remark);
BEGIN
  IF v_out IS NULL THEN RETURN NULL; END IF;
  RETURN v_out || COALESCE((
    SELECT jsonb_agg(x || '{"part": false}')
    FROM (SELECT p.checks FROM public.condition_phrase p
          WHERE p.about = 'car' AND v_name LIKE '% ' || p.key || ' %' AND p.key IN (SELECT n.key FROM private.mm_name_words n)
          ORDER BY length(p.key) DESC LIMIT 1) best, jsonb_array_elements(best.checks) x
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_out) o WHERE o ->> 'fact' = x ->> 'fact')), '[]'::jsonb);
END;
$function$;
-- The wordings that also count inside a job's own name.
CREATE TABLE private.mm_name_words (key text PRIMARY KEY);
REVOKE ALL ON private.mm_name_words FROM PUBLIC, anon, authenticated;
INSERT INTO private.mm_name_words VALUES ('cvt'), ('manual transmission'), ('manual gearbox'), ('automatic transmission'), ('automatic gearbox');

-- Everything this car may be for one fact. One value: known. Several: the record names more than one. NULL: not known.
-- An answer given for the car wins; then the one place the catalogue keeps it.
CREATE FUNCTION private.car_fact_values(p_car_id uuid, p_fact text)
 RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  c public.vehicle_catalog%ROWTYPE;
  v text;
  v_out text[] := '{}';
  v_part text;
BEGIN
  SELECT f.value INTO v FROM public.car_fact f WHERE f.vehicle_catalog_id = p_car_id AND f.fact_key = p_fact AND f.ended_at IS NULL;
  IF FOUND THEN RETURN ARRAY[v]; END IF;
  SELECT * INTO c FROM public.vehicle_catalog WHERE id = p_car_id;

  IF p_fact = 'gearbox' THEN
    FOREACH v IN ARRAY regexp_split_to_array(regexp_replace(upper(COALESCE(c.transmission, '')), '\m([AM])/T\M', '\1T', 'g'), '/') LOOP
      v := btrim(v);
      v_out := v_out || CASE
        WHEN v ~ 'CVT|MULTI[- ]?MATIC' THEN ARRAY['cvt']
        WHEN v ~ 'DCT|DSG' THEN ARRAY['dct']
        WHEN v ~ 'AMT' THEN ARRAY['amt']
        WHEN v ~ '^1AT$|SINGLE|DHT' THEN ARRAY['single']
        WHEN v ~ '^[0-9]*MT$|MANUAL' THEN ARRAY['manual']
        WHEN v ~ '^[0-9]+[- ]?(SPEED )?H?(AT$|AUTOMATIC)' THEN ARRAY['geared']
        WHEN v ~ '^AT$|AUTOMATIC' THEN ARRAY['geared', 'cvt', 'dct', 'amt', 'single']
        ELSE ARRAY[NULL::text] END;
    END LOOP;
  ELSIF p_fact = 'gears' THEN
    FOREACH v IN ARRAY regexp_split_to_array(regexp_replace(upper(COALESCE(c.transmission, '')), '\m([AM])/T\M', '\1T', 'g'), '/') LOOP
      CONTINUE WHEN v ~ 'CVT|MULTI[- ]?MATIC|SINGLE|DHT'; -- no gears to count
      v_out := v_out || substring(v FROM '([0-9]+)[- ]?(?:SPEED )?H?(?:AT|MT|DCT|DSG|AMT|AUTOMATIC|MANUAL)');
    END LOOP;
  ELSIF p_fact = 'drive' THEN
    FOREACH v IN ARRAY string_to_array(upper(COALESCE(c.drivetrain, '')), '/') LOOP
      v := btrim(v);
      v_out := v_out || CASE
        WHEN v IN ('4WD', 'AWD', '4X4', '6X6') THEN ARRAY['4wd']
        WHEN v IN ('FWD', 'FF') THEN ARRAY['front']
        WHEN v IN ('RWD', 'FR', 'RR', 'MR', '6X4', '6X2', '8X4') THEN ARRAY['rear']
        WHEN v IN ('2WD', '4X2') THEN ARRAY['front', 'rear']
        ELSE ARRAY[NULL::text] END;
    END LOOP;
  ELSIF p_fact = 'induction' THEN
    v := COALESCE(c.engine_type, '');
    v_out := CASE WHEN v ~* 'turbo' THEN ARRAY['turbo'] WHEN v ~* 'super' THEN ARRAY['supercharger']
      WHEN v ~* '^(petrol|hybrid|hybrid *\(.*\)|electric|ev|bev|pmsm|dual pmsm|fuel cell)$' THEN ARRAY['none'] ELSE ARRAY[NULL::text] END;
  ELSIF p_fact = 'fuel' THEN
    v := COALESCE(c.fuel_type, '');
    v_out := CASE WHEN v ~* 'diesel' THEN ARRAY['diesel'] WHEN v ~* 'petrol' THEN ARRAY['gasoline'] WHEN v ~* '^electric$' THEN ARRAY['electric']
      WHEN v ~* 'hydrogen' THEN ARRAY['hydrogen'] WHEN v ~* '^cng$' THEN ARRAY['cng'] WHEN v ~* '^lpg$' THEN ARRAY['lpg'] ELSE ARRAY[NULL::text] END;
  ELSIF p_fact = 'powertrain' THEN
    v_out := ARRAY[NULLIF(btrim(c.powertrain), '')];
  ELSIF p_fact = 'engine' THEN
    SELECT array_agg(NULLIF(regexp_replace(lower(x), '[^a-z0-9]', '', 'g'), '')) INTO v_out
    FROM regexp_split_to_table(COALESCE(c.engine_code, ''), '[/,+]') x;
  ELSIF p_fact = 'oil_monitor' THEN
    v_out := ARRAY[CASE private.mm_car_oil_monitor(p_car_id) WHEN true THEN 'yes' WHEN false THEN 'no' END];
  ELSE
    SELECT k.part_code INTO v_part FROM public.car_fact_kind k WHERE k.key = p_fact;
    IF v_part IS NOT NULL THEN
      SELECT ARRAY[CASE WHEN a.applicable THEN 'yes' ELSE 'no' END] INTO v_out
      FROM public.catalog_component_applicability a
      JOIN public.maintenance_service_categories s ON s.id = a.component_id AND s.code = v_part
      LEFT JOIN public.vehicle_platform p ON p.id = c.platform_id
      WHERE (a.scope = 'variant' AND a.vehicle_catalog_id = c.id)
         OR (a.scope = 'platform' AND a.platform_id IN (c.platform_id, p.parent_id))
         OR (a.scope = 'engine_family' AND a.engine_family_id = c.engine_family_id)
      ORDER BY CASE a.scope WHEN 'variant' THEN 1 WHEN 'platform' THEN 2 ELSE 3 END LIMIT 1;
    END IF;
  END IF;
  IF v_out IS NULL OR cardinality(v_out) = 0 OR array_position(v_out, NULL) IS NOT NULL THEN RETURN NULL; END IF;
  RETURN v_out;
END;
$function$;

-- One check against one car: true, false, or NULL when the record cannot say.
CREATE FUNCTION private.mm_check_car(p_check jsonb, p_car_id uuid)
 RETURNS boolean LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE
  v text[] := private.car_fact_values(p_car_id, p_check ->> 'fact');
  v_hits int;
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  SELECT count(*) INTO v_hits FROM unnest(v) x WHERE
    (p_check -> 'is') ? x
    -- "starts": an engine family. "GD engine" is the 1GD and the 2GD.
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_check -> 'starts') s WHERE x LIKE s || '%' OR ltrim(x, '0123456789') LIKE s || '%');
  RETURN CASE WHEN v_hits = cardinality(v) THEN true WHEN v_hits = 0 THEN false END;
END;
$function$;

-- Is line B printed for fewer cars than line A? Everything A asks, B asks too or asks more narrowly, and they differ.
CREATE FUNCTION private.mm_narrower(p_b jsonb, p_a jsonb)
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT (SELECT bool_and(EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_b) b WHERE b.value ->> 'fact' = a.value ->> 'fact'
        AND ((a.value ? 'is' AND b.value ? 'is' AND (b.value -> 'is') <@ (a.value -> 'is'))
          OR (a.value ? 'starts' AND b.value -> 'starts' = a.value -> 'starts'))))
      FROM jsonb_array_elements(p_a) a) IS NOT FALSE
    AND NOT COALESCE((SELECT bool_and(EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_a) a WHERE a.value ->> 'fact' = b.value ->> 'fact'
        AND ((a.value ? 'is' AND b.value ? 'is' AND (a.value -> 'is') <@ (b.value -> 'is'))
          OR (b.value ? 'starts' AND b.value -> 'starts' = a.value -> 'starts'))))
      FROM jsonb_array_elements(p_b) b), true);
$function$;

-- The one matching rule. verdict: fits, no, or ask; needs: the facts (or "phrase:<wording>") that would settle it.
CREATE FUNCTION private.mm_rule_verdict(p_task_name text, p_manual_id uuid, p_car_id uuid, OUT verdict text, OUT needs text[])
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_remark text;
  v_part uuid;
  v_figures text;
  v_checks jsonb;
  v_ok boolean;
  c jsonb;
  s record;
  v_sib_ok boolean;
  v_sib_needs text[];
BEGIN
  verdict := 'fits'; needs := '{}';
  IF p_manual_id IS NULL OR p_car_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.vehicle_catalog WHERE id = p_car_id)
     OR NOT EXISTS (SELECT 1 FROM public.maintenance_manual WHERE id = p_manual_id) THEN
    RETURN;
  END IF;
  -- The one gate: the book's model, its dates and (once answered) its engine.
  IF public.mm_manual_covers_car(p_manual_id, p_car_id) IS NOT NULL THEN verdict := 'no'; RETURN; END IF;

  SELECT t.applies_to, t.component_id, private.mm_line_figures(t) INTO v_remark, v_part, v_figures
  FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id AND t.task_name = p_task_name
  ORDER BY (t.archived_at IS NULL) DESC, (t.applies_to IS NOT NULL) DESC LIMIT 1;

  v_checks := private.mm_line_checks(p_task_name, v_remark);
  IF v_checks IS NULL THEN
    verdict := 'ask';
    needs := ARRAY['phrase:' || COALESCE(NULLIF(btrim(v_remark), ''), substring(p_task_name FROM '\((.*)\)\s*$'))];
    RETURN;
  END IF;

  FOR c IN SELECT * FROM jsonb_array_elements(v_checks) LOOP
    -- A kind of the part ("iridium plug") is only a choice when the book prints another line for that part.
    CONTINUE WHEN (c ->> 'part')::boolean AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_task_templates t
      WHERE t.manual_id = p_manual_id AND t.component_id = v_part AND t.task_name <> p_task_name AND private.mm_line_figures(t) <> v_figures
        AND NOT COALESCE(private.mm_line_checks(t.task_name, t.applies_to) @> jsonb_build_array(c), false));
    v_ok := private.mm_check_car(c, p_car_id);
    IF v_ok IS FALSE THEN verdict := 'no'; needs := '{}'; RETURN; END IF;
    IF v_ok IS NULL THEN needs := needs || (c ->> 'fact'); END IF;
  END LOOP;

  -- The book prints a narrower line for the same part with other figures: that line is the car's when it fits.
  -- A closed line still counts: the page still prints it.
  FOR s IN
    SELECT DISTINCT k.checks, CASE WHEN k.checks IS NULL THEN COALESCE(NULLIF(btrim(t.applies_to), ''), substring(t.task_name FROM '\((.*)\)\s*$')) END AS words
    FROM public.maintenance_task_templates t CROSS JOIN LATERAL (SELECT private.mm_line_checks(t.task_name, t.applies_to) AS checks) k
    WHERE t.manual_id = p_manual_id AND t.component_id = v_part AND t.task_name <> p_task_name AND private.mm_line_figures(t) <> v_figures
      AND (k.checks IS NOT NULL OR (t.archived_at IS NULL AND t.status IN ('active', 'draft', 'needs_checking')))
  LOOP
    -- Nobody knows which cars that line is for, so it may be this car's.
    IF s.checks IS NULL THEN needs := needs || ('phrase:' || s.words); CONTINUE; END IF;
    CONTINUE WHEN NOT private.mm_narrower(s.checks, v_checks);
    v_sib_ok := true; v_sib_needs := '{}';
    FOR c IN SELECT * FROM jsonb_array_elements(s.checks) LOOP
      v_ok := private.mm_check_car(c, p_car_id);
      IF v_ok IS FALSE THEN v_sib_ok := false; EXIT; END IF;
      IF v_ok IS NULL THEN v_sib_needs := v_sib_needs || (c ->> 'fact'); END IF;
    END LOOP;
    CONTINUE WHEN NOT v_sib_ok;
    IF cardinality(v_sib_needs) = 0 THEN verdict := 'no'; needs := '{}'; RETURN; END IF;
    needs := needs || v_sib_needs;
  END LOOP;

  IF cardinality(needs) > 0 THEN
    verdict := 'ask';
    SELECT array_agg(DISTINCT x ORDER BY x) INTO needs FROM unnest(needs) x;
  END IF;
END;
$function$;

-- Ranges. "5 to 7 years as a guide" keeps both ends and says it is a guide; the due date uses the earlier end.
ALTER TABLE public.maintenance_task_templates
  ADD COLUMN interval_months_max integer,
  ADD COLUMN severe_interval_months_max integer,
  ADD COLUMN interval_is_guide boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT mtt_months_max_after_min CHECK (interval_months_max IS NULL OR (interval_months IS NOT NULL AND interval_months_max > interval_months)),
  ADD CONSTRAINT mtt_severe_months_max_after_min CHECK (severe_interval_months_max IS NULL OR (severe_interval_months IS NOT NULL AND severe_interval_months_max > severe_interval_months));

-- The later end goes with its earlier end: whoever changes the figure past it, from any screen, drops it.
CREATE FUNCTION private.mm_drop_stale_range_end()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF NEW.interval_km IS DISTINCT FROM OLD.interval_km AND NOT COALESCE(NEW.interval_km_max > NEW.interval_km, false) THEN NEW.interval_km_max := NULL; END IF;
  IF NEW.interval_months IS DISTINCT FROM OLD.interval_months AND NOT COALESCE(NEW.interval_months_max > NEW.interval_months, false) THEN NEW.interval_months_max := NULL; END IF;
  IF NEW.severe_interval_km IS DISTINCT FROM OLD.severe_interval_km AND NOT COALESCE(NEW.severe_interval_km_max > NEW.severe_interval_km, false) THEN NEW.severe_interval_km_max := NULL; END IF;
  IF NEW.severe_interval_months IS DISTINCT FROM OLD.severe_interval_months AND NOT COALESCE(NEW.severe_interval_months_max > NEW.severe_interval_months, false) THEN NEW.severe_interval_months_max := NULL; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER mtt_drop_stale_range_end BEFORE UPDATE ON public.maintenance_task_templates
  FOR EACH ROW EXECUTE FUNCTION private.mm_drop_stale_range_end();

-- A car's schedule says both ends and whether the book calls the figure a guide.
DROP FUNCTION public.mm_car_schedule(uuid);
CREATE FUNCTION public.mm_car_schedule(p_catalog_id uuid)
 RETURNS TABLE(component_id uuid, component_name text, component_code text, area_id uuid, area_name text, area_code text, rule_id uuid, template_scope text, status text, interval_km integer, interval_months integer, hard_km integer, hard_months integer, hard_use text, source_type text, confidence text, evidence_url text, manual_id uuid, manual_title text, evidence_page integer, printed_page integer, only_for text, everyone_km integer, everyone_months integer, not_on_car_reason text, interval_km_max integer, interval_months_max integer, hard_km_max integer, hard_months_max integer, interval_is_guide boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH car AS (
    SELECT vc.id, vc.platform_id, p.parent_id AS family_id, vc.engine_family_id,
           lower(btrim(COALESCE(vc.vehicle_class, 'car'))) AS vehicle_class,
           vc.production_start_year AS vehicle_year
    FROM public.vehicle_catalog vc
    LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id
    WHERE vc.id = p_catalog_id
  ),
  parts AS (
    SELECT c.id, c.name, c.code, a.id AS area_id, a.name AS area_name, a.code AS area_code,
           c.sort_order, a.sort_order AS area_order
    FROM public.maintenance_service_categories c
    LEFT JOIN public.maintenance_service_categories a ON a.id = c.parent_id
    WHERE c.kind = 'component' AND c.status = 'active'
  ),
  off_car AS (
    SELECT DISTINCT ON (x.component_id) x.component_id,
           COALESCE(NULLIF(btrim(x.reason), ''), 'Not on this car') AS reason
    FROM public.catalog_component_applicability x
    CROSS JOIN car
    WHERE x.applicable IS FALSE
      AND ((x.scope = 'variant' AND x.vehicle_catalog_id = car.id)
        OR (x.scope = 'platform' AND x.platform_id IN (car.platform_id, car.family_id))
        OR (x.scope = 'engine_family' AND x.engine_family_id = car.engine_family_id))
    ORDER BY x.component_id, x.scope
  ),
  scheduled AS (
    SELECT DISTINCT t.component_id
    FROM public.maintenance_task_templates t
    WHERE t.component_id IS NOT NULL
      AND t.archived_at IS NULL
      AND t.status IN ('active', 'needs_checking')
      AND COALESCE(t.frequency_kind, 'recurring') <> 'manual_only'
  ),
  candidates AS MATERIALIZED ( -- worked out once per part, not once per column
    SELECT parts.id AS part_id,
      public.mm_pick_part_rule(parts.id, car.id, car.platform_id, car.family_id, car.engine_family_id,
        car.vehicle_class, car.vehicle_year, ARRAY['active']::text[]) AS live,
      public.mm_pick_part_rule(parts.id, car.id, car.platform_id, car.family_id, car.engine_family_id,
        car.vehicle_class, car.vehicle_year, ARRAY['needs_checking']::text[]) AS chk
    FROM parts
    JOIN scheduled ON scheduled.component_id = parts.id
    CROSS JOIN car
  ),
  chosen AS MATERIALIZED (
    -- Same order as schedule_rule_for_part: a live one wins, unless it is only everyone's and a more
    -- specific one is waiting to be checked.
    SELECT cd.part_id,
      CASE
        WHEN (cd.live).id IS NULL
          OR ((cd.chk).id IS NOT NULL AND (cd.live).template_scope = 'global' AND (cd.chk).template_scope <> 'global')
        THEN cd.chk ELSE cd.live
      END AS r
    FROM candidates cd
  )
  SELECT
    parts.id, parts.name, parts.code, parts.area_id, parts.area_name, parts.area_code,
    (ch.r).id, (ch.r).template_scope, (ch.r).status,
    (ch.r).interval_km, (ch.r).interval_months,
    CASE WHEN h.sooner THEN COALESCE((ch.r).severe_interval_km, (ch.r).interval_km) ELSE (ch.r).interval_km END,
    CASE WHEN h.sooner THEN COALESCE((ch.r).severe_interval_months, (ch.r).interval_months) ELSE (ch.r).interval_months END,
    CASE WHEN (ch.r).id IS NULL THEN NULL
         WHEN h.sooner AND (ch.r).interval_km IS NULL AND (ch.r).interval_months IS NULL THEN 'only'
         WHEN h.sooner THEN 'sooner' ELSE 'same' END,
    (ch.r).source_type, (ch.r).confidence, (ch.r).evidence_url,
    (ch.r).manual_id, m.title, (ch.r).evidence_page,
    (ch.r).evidence_page - COALESCE(m.page_offset, 0),
    COALESCE(NULLIF(btrim((ch.r).applies_to), ''), substring((ch.r).task_name FROM '\(([^)]*)\)\s*$')),
    g.interval_km, g.interval_months,
    off_car.reason,
    (ch.r).interval_km_max, (ch.r).interval_months_max,
    CASE WHEN h.sooner AND (ch.r).severe_interval_km IS NOT NULL THEN (ch.r).severe_interval_km_max ELSE (ch.r).interval_km_max END,
    CASE WHEN h.sooner AND (ch.r).severe_interval_months IS NOT NULL THEN (ch.r).severe_interval_months_max ELSE (ch.r).interval_months_max END,
    COALESCE((ch.r).interval_is_guide, false)
  FROM parts
  LEFT JOIN off_car ON off_car.component_id = parts.id
  LEFT JOIN chosen ch ON ch.part_id = parts.id AND off_car.component_id IS NULL
  LEFT JOIN public.maintenance_manual m ON m.id = (ch.r).manual_id
  LEFT JOIN LATERAL (
    SELECT NOT COALESCE((ch.r).severe_same_as_normal, false)
       AND ((ch.r).severe_interval_km IS NOT NULL OR (ch.r).severe_interval_months IS NOT NULL) AS sooner
  ) h ON true
  LEFT JOIN LATERAL (
    SELECT t.interval_km, t.interval_months
    FROM public.maintenance_task_templates t
    WHERE t.component_id = parts.id AND t.template_scope = 'global' AND t.status = 'active'
      AND t.archived_at IS NULL AND COALESCE(t.frequency_kind, 'recurring') <> 'manual_only'
      AND (ch.r).template_scope <> 'global'
    ORDER BY t.updated_at DESC, t.id
    LIMIT 1
  ) g ON true
  WHERE (ch.r).id IS NOT NULL OR off_car.component_id IS NOT NULL
  ORDER BY parts.area_order NULLS LAST, parts.sort_order NULLS LAST, parts.name;
$function$;
REVOKE ALL ON FUNCTION public.mm_car_schedule(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_car_schedule(uuid) TO service_role;

CREATE FUNCTION private.mm_line_figures(t public.maintenance_task_templates)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT concat_ws('|', COALESCE(t.interval_km::text, '-'), COALESCE(t.interval_km_max::text, '-'), COALESCE(t.interval_months::text, '-'), COALESCE(t.interval_months_max::text, '-'),
    COALESCE(t.severe_interval_km::text, '-'), COALESCE(t.severe_interval_months::text, '-'), COALESCE(t.first_interval_km::text, '-'), COALESCE(t.first_interval_months::text, '-'));
$function$;

-- Same name, same callers: a line that waits reaches no car and no app.
CREATE OR REPLACE FUNCTION public.maintenance_rule_fits_car(p_task_name text, p_manual_id uuid, p_catalog_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT v.verdict = 'fits' FROM private.mm_rule_verdict(p_task_name, p_manual_id, p_catalog_id) v;
$function$;
REVOKE ALL ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) TO service_role;

-- Can two lines both be right for one car, whatever the missing answers turn out to be? Wording nobody has explained is
-- only comparable with the same wording.
CREATE FUNCTION private.mm_lines_may_meet(p_task_a text, p_manual_a uuid, p_task_b text, p_manual_b uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH l AS (
    SELECT i.n, private.mm_line_checks(i.task, r.applies_to) AS checks, private.mm_phrase_key(COALESCE(NULLIF(btrim(r.applies_to), ''), substring(i.task FROM '\((.*)\)\s*$'))) AS words
    FROM (VALUES (1, p_task_a, p_manual_a), (2, p_task_b, p_manual_b)) i(n, task, manual)
    LEFT JOIN LATERAL (SELECT t.applies_to FROM public.maintenance_task_templates t WHERE t.manual_id = i.manual AND t.task_name = i.task
                       ORDER BY (t.archived_at IS NULL) DESC, (t.applies_to IS NOT NULL) DESC LIMIT 1) r ON true
  )
  SELECT CASE WHEN a.checks IS NULL OR b.checks IS NULL THEN a.words = b.words
    ELSE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(a.checks) x JOIN jsonb_array_elements(b.checks) y ON y.value ->> 'fact' = x.value ->> 'fact'
      WHERE x.value ? 'is' AND y.value ? 'is' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(x.value -> 'is') v WHERE (y.value -> 'is') @> jsonb_build_array(v.value))) END
  FROM l a, l b WHERE a.n = 1 AND b.n = 2;
$function$;

-- The guard that keeps two live rules off one car asks this. Two books whose lines both still wait for an answer clash
-- now, not silently on the day the answer comes. Lines of one book are told apart by their own words, so they wait.
CREATE OR REPLACE FUNCTION public.maintenance_rules_share_a_car(p_task_a text, p_manual_a uuid, p_task_b text, p_manual_b uuid, p_platform_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_manual_a IS NULL OR p_manual_b IS NULL OR p_platform_id IS NULL THEN true
    ELSE EXISTS (
      SELECT 1
      FROM (SELECT p_manual_a <> p_manual_b AND private.mm_lines_may_meet(p_task_a, p_manual_a, p_task_b, p_manual_b) AS ok) meet
      CROSS JOIN public.vehicle_catalog_live vc
      JOIN public.vehicle_platform p ON p.id = vc.platform_id
      CROSS JOIN LATERAL private.mm_rule_verdict(p_task_a, p_manual_a, vc.id) a
      CROSS JOIN LATERAL private.mm_rule_verdict(p_task_b, p_manual_b, vc.id) b
      WHERE (p.id = p_platform_id OR p.parent_id = p_platform_id)
        AND a.verdict <> 'no' AND b.verdict <> 'no'
        AND ((a.verdict = 'fits' AND b.verdict = 'fits') OR meet.ok)
    )
  END;
$function$;

-- Can this line reach a car of this family, now or once a missing fact is known? A line that waits keeps its place.
CREATE FUNCTION private.mm_rule_may_reach_family(p_task_name text, p_manual_id uuid, p_family uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id
    CROSS JOIN LATERAL private.mm_rule_verdict(p_task_name, p_manual_id, vc.id) v
    WHERE COALESCE(vp.parent_id, vp.id) = p_family AND v.verdict <> 'no');
$function$;

CREATE OR REPLACE FUNCTION public.maintenance_manual_share_rules(p_manual_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_rule public.maintenance_task_templates%ROWTYPE;
  v_family uuid;
  v_added integer := 0;
  v_rows integer;
  v_placed boolean;
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND OR cardinality(v_manual.extra_platform_ids) = 0 THEN
    RETURN 0;
  END IF;

  FOR v_rule IN
    SELECT * FROM public.maintenance_task_templates t
    WHERE t.manual_id = p_manual_id
      AND t.platform_id = v_manual.platform_id
      AND t.status = 'active'
      AND t.archived_at IS NULL
  LOOP
    v_placed := false;
    FOREACH v_family IN ARRAY v_manual.extra_platform_ids LOOP
      -- At least one car of that family passes the full gate, or may once a missing fact is known.
      CONTINUE WHEN NOT private.mm_rule_may_reach_family(v_rule.task_name, v_rule.manual_id, v_family);
      CONTINUE WHEN v_manual.make IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id
        WHERE COALESCE(vp.parent_id, vp.id) = v_family
          AND lower(btrim(vc.make)) = lower(btrim(v_manual.make)) AND private.mm_same_book_model(v_manual.model, v_manual.models, vc.model));
      IF EXISTS (
        SELECT 1 FROM public.maintenance_task_templates e
        WHERE e.platform_id = v_family AND e.task_code = v_rule.task_code AND e.archived_at IS NULL
      ) THEN
        v_placed := true;
        CONTINUE;
      END IF;
      INSERT INTO public.maintenance_task_templates (
        task_name, description, interval_km, interval_months, priority, sort_order, frequency_kind, frequency_label,
        template_scope, task_code, interval_km_max, icon_key, due_kind, applicable_vehicle_classes, component_id,
        platform_id, engine_family_id, is_mandatory, status, confidence, source_type, evidence_url, verified_by,
        verified_at, created_by, updated_by, year_from, year_to, severe_interval_km, severe_interval_km_max,
        severe_interval_months, manual_id, evidence_page, market, severe_same_as_normal, first_interval_km,
        first_interval_months, draft_note, applies_to, interval_months_max, severe_interval_months_max, interval_is_guide
      ) VALUES (
        v_rule.task_name, v_rule.description, v_rule.interval_km, v_rule.interval_months, v_rule.priority,
        v_rule.sort_order, v_rule.frequency_kind, v_rule.frequency_label, 'platform', v_rule.task_code,
        v_rule.interval_km_max, v_rule.icon_key, v_rule.due_kind, v_rule.applicable_vehicle_classes,
        v_rule.component_id, v_family, v_rule.engine_family_id, v_rule.is_mandatory, 'active', v_rule.confidence,
        v_rule.source_type, v_rule.evidence_url, v_rule.verified_by, v_rule.verified_at, v_rule.created_by,
        v_rule.updated_by, v_rule.year_from, v_rule.year_to, v_rule.severe_interval_km, v_rule.severe_interval_km_max,
        v_rule.severe_interval_months, v_rule.manual_id, v_rule.evidence_page, v_rule.market,
        v_rule.severe_same_as_normal, v_rule.first_interval_km, v_rule.first_interval_months, v_rule.draft_note,
        v_rule.applies_to, v_rule.interval_months_max, v_rule.severe_interval_months_max, v_rule.interval_is_guide
      )
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_added := v_added + v_rows;
      v_placed := v_placed OR v_rows > 0;
    END LOOP;

    IF v_placed AND NOT private.mm_rule_may_reach_family(v_rule.task_name, v_rule.manual_id, v_manual.platform_id)
       AND EXISTS (SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id
                   WHERE COALESCE(vp.parent_id, vp.id) = v_manual.platform_id AND public.mm_manual_covers_car(p_manual_id, vc.id) IS NULL) THEN
      UPDATE public.maintenance_task_templates
      SET archived_at = now(),
          updated_at = now(),
          draft_note = NULLIF(btrim(concat_ws(' ', draft_note,
            'Moved: the book prints this for cars of another family it covers.')), '')
      WHERE id = v_rule.id;
    END IF;
  END LOOP;

  RETURN v_added;
END;
$function$;
DROP FUNCTION public.maintenance_rule_fits_family(text, uuid);

-- A fix may carry a range too.
CREATE OR REPLACE FUNCTION public.mm_final_rule_fix(p_rule_id uuid, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  t public.maintenance_task_templates%ROWTYPE;
  v_component uuid;
BEGIN
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'a rule fix must be an object';
  END IF;
  SELECT * INTO t FROM public.maintenance_task_templates r
  WHERE r.id = p_rule_id AND r.status IN ('draft', 'needs_checking') AND r.archived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF p_patch ? 'component_id' THEN
    v_component := NULLIF(p_patch ->> 'component_id', '')::uuid;
    IF v_component IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.maintenance_service_categories c WHERE c.id = v_component AND c.kind = 'component'
    ) THEN
      RAISE EXCEPTION 'that part type was not found';
    END IF;
  END IF;

  UPDATE public.maintenance_task_templates r SET
    interval_km = CASE WHEN p_patch ? 'interval_km' THEN NULLIF(p_patch ->> 'interval_km', '')::integer ELSE r.interval_km END,
    interval_months = CASE WHEN p_patch ? 'interval_months' THEN NULLIF(p_patch ->> 'interval_months', '')::integer ELSE r.interval_months END,
    severe_interval_km = CASE WHEN p_patch ? 'severe_interval_km' THEN NULLIF(p_patch ->> 'severe_interval_km', '')::integer ELSE r.severe_interval_km END,
    severe_interval_months = CASE WHEN p_patch ? 'severe_interval_months' THEN NULLIF(p_patch ->> 'severe_interval_months', '')::integer ELSE r.severe_interval_months END,
    first_interval_km = CASE WHEN p_patch ? 'first_interval_km' THEN NULLIF(p_patch ->> 'first_interval_km', '')::integer ELSE r.first_interval_km END,
    first_interval_months = CASE WHEN p_patch ? 'first_interval_months' THEN NULLIF(p_patch ->> 'first_interval_months', '')::integer ELSE r.first_interval_months END,
    interval_km_max = CASE WHEN p_patch ? 'interval_km_max' THEN NULLIF(p_patch ->> 'interval_km_max', '')::integer ELSE r.interval_km_max END,
    interval_months_max = CASE WHEN p_patch ? 'interval_months_max' THEN NULLIF(p_patch ->> 'interval_months_max', '')::integer ELSE r.interval_months_max END,
    severe_interval_km_max = CASE WHEN p_patch ? 'severe_interval_km_max' THEN NULLIF(p_patch ->> 'severe_interval_km_max', '')::integer ELSE r.severe_interval_km_max END,
    severe_interval_months_max = CASE WHEN p_patch ? 'severe_interval_months_max' THEN NULLIF(p_patch ->> 'severe_interval_months_max', '')::integer ELSE r.severe_interval_months_max END,
    interval_is_guide = CASE WHEN p_patch ? 'interval_is_guide' THEN COALESCE((p_patch ->> 'interval_is_guide')::boolean, false) ELSE r.interval_is_guide END,
    component_id = CASE WHEN p_patch ? 'component_id' THEN v_component ELSE r.component_id END,
    -- The part-type question is answered, so its note goes (other notes stay for the log only).
    draft_note = CASE WHEN p_patch ? 'component_id' THEN NULL ELSE r.draft_note END,
    updated_at = now()
  WHERE r.id = p_rule_id;

  RETURN jsonb_build_object(
    'interval_km', t.interval_km, 'interval_months', t.interval_months,
    'severe_interval_km', t.severe_interval_km, 'severe_interval_months', t.severe_interval_months,
    'first_interval_km', t.first_interval_km, 'first_interval_months', t.first_interval_months,
    'interval_km_max', t.interval_km_max, 'interval_months_max', t.interval_months_max,
    'severe_interval_km_max', t.severe_interval_km_max, 'severe_interval_months_max', t.severe_interval_months_max, 'interval_is_guide', t.interval_is_guide,
    'component_id', t.component_id, 'draft_note', t.draft_note);
END;
$function$;

-- Undoing a run puts the whole range back.
CREATE OR REPLACE FUNCTION public.mm_final_rule_undo(p_run_id uuid)
 RETURNS TABLE(approvals_undone integer, reopened integer, fixes_restored integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  l record;
  v_code text;
  v_a integer := 0;
  v_r integer := 0;
  v_f integer := 0;
  v_books uuid[] := ARRAY[]::uuid[];
  v_b uuid;
BEGIN
  FOR l IN
    SELECT x.* FROM public.mm_final_log x
    WHERE x.run_id = p_run_id AND x.mode = 'on' AND x.rule LIKE 'rule%'
    ORDER BY x.id DESC
  LOOP
    v_books := v_books || l.manual_id;
    IF l.action = 'approve' THEN
      SELECT t.task_code INTO v_code FROM public.maintenance_task_templates t WHERE t.id = l.spec_id;
      UPDATE public.maintenance_task_templates t
      SET status = 'draft', confidence = COALESCE(l.before ->> 'confidence', 'likely'), verified_by = NULL,
          verified_at = NULL, archived_at = NULL, updated_at = now()
      WHERE t.id = l.spec_id AND t.status = 'active';
      IF FOUND THEN
        v_a := v_a + 1;
      END IF;
      UPDATE public.maintenance_task_templates c
      SET status = 'retired', archived_at = now(), updated_at = now(),
          draft_note = NULLIF(btrim(concat_ws(' ', c.draft_note, 'Undone with the final check''s run.')), '')
      WHERE c.manual_id = l.manual_id AND c.id <> l.spec_id AND c.status = 'active' AND c.archived_at IS NULL
        AND c.task_code IS NOT DISTINCT FROM v_code
        AND c.created_at BETWEEN l.created_at - interval '10 minutes' AND l.created_at + interval '1 minute';
      PERFORM public.recompute_component_schedules_for_rule(l.spec_id);
    ELSIF l.action = 'close' THEN
      UPDATE public.maintenance_task_templates t
      SET archived_at = NULL, draft_note = l.before ->> 'draft_note', final_tries = 0, updated_at = now()
      WHERE t.id = l.spec_id AND t.archived_at IS NOT NULL;
      IF FOUND THEN
        v_r := v_r + 1;
      END IF;
    ELSIF l.action = 'fix' AND jsonb_typeof(l.before) = 'object' THEN
      UPDATE public.maintenance_task_templates t SET
        interval_km = CASE WHEN l.before ? 'interval_km' THEN (l.before ->> 'interval_km')::integer ELSE t.interval_km END,
        interval_months = CASE WHEN l.before ? 'interval_months' THEN (l.before ->> 'interval_months')::integer ELSE t.interval_months END,
        severe_interval_km = CASE WHEN l.before ? 'severe_interval_km' THEN (l.before ->> 'severe_interval_km')::integer ELSE t.severe_interval_km END,
        severe_interval_months = CASE WHEN l.before ? 'severe_interval_months' THEN (l.before ->> 'severe_interval_months')::integer ELSE t.severe_interval_months END,
        first_interval_km = CASE WHEN l.before ? 'first_interval_km' THEN (l.before ->> 'first_interval_km')::integer ELSE t.first_interval_km END,
        first_interval_months = CASE WHEN l.before ? 'first_interval_months' THEN (l.before ->> 'first_interval_months')::integer ELSE t.first_interval_months END,
        interval_km_max = CASE WHEN l.before ? 'interval_km_max' THEN (l.before ->> 'interval_km_max')::integer ELSE t.interval_km_max END,
        interval_months_max = CASE WHEN l.before ? 'interval_months_max' THEN (l.before ->> 'interval_months_max')::integer ELSE t.interval_months_max END,
        severe_interval_km_max = CASE WHEN l.before ? 'severe_interval_km_max' THEN (l.before ->> 'severe_interval_km_max')::integer ELSE t.severe_interval_km_max END,
        severe_interval_months_max = CASE WHEN l.before ? 'severe_interval_months_max' THEN (l.before ->> 'severe_interval_months_max')::integer ELSE t.severe_interval_months_max END,
        interval_is_guide = CASE WHEN l.before ? 'interval_is_guide' THEN (l.before ->> 'interval_is_guide')::boolean ELSE t.interval_is_guide END,
        component_id = CASE WHEN l.before ? 'component_id' THEN (l.before ->> 'component_id')::uuid ELSE t.component_id END,
        draft_note = CASE WHEN l.before ? 'draft_note' THEN l.before ->> 'draft_note' ELSE t.draft_note END,
        updated_at = now()
      WHERE t.id = l.spec_id;
      v_f := v_f + 1;
    END IF;
  END LOOP;

  FOREACH v_b IN ARRAY (SELECT array_agg(DISTINCT b) FROM unnest(v_books) b) LOOP
    PERFORM private.mm_book_status_refresh(v_b);
  END LOOP;

  approvals_undone := v_a;
  reopened := v_r;
  fixes_restored := v_f;
  RETURN NEXT;
END;
$function$;

-- A rule copied to other years keeps its range and what it depends on.
CREATE OR REPLACE FUNCTION public.mm_manual_bind_years(p_manual_id uuid, p_year_from integer, p_year_to integer DEFAULT NULL::integer, p_copy_from integer DEFAULT NULL::integer, p_copy_to integer DEFAULT NULL::integer, p_copy_note text DEFAULT NULL::text)
 RETURNS TABLE(action text, rule_id uuid, task_code text, task_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_new uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.maintenance_manual m WHERE m.id = p_manual_id) THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  IF p_year_from IS NULL THEN
    RAISE EXCEPTION 'a document needs a first year';
  END IF;

  UPDATE public.maintenance_manual
  SET year_from = p_year_from,
      year_to = p_year_to,
      updated_at = now()
  WHERE id = p_manual_id;

  action := 'manual_bound';
  rule_id := NULL;
  task_code := NULL;
  task_name := (SELECT m.title FROM public.maintenance_manual m WHERE m.id = p_manual_id);
  RETURN NEXT;

  BEGIN
    EXECUTE 'ALTER TABLE public.maintenance_task_templates DISABLE TRIGGER mm_mtt_overlap_guard_before';
    EXECUTE 'ALTER TABLE public.maintenance_task_templates DISABLE TRIGGER mm_mtt_overlap_guard_after';

    FOR r IN
      SELECT t.id, t.task_code, t.task_name
      FROM public.maintenance_task_templates t
      WHERE t.manual_id = p_manual_id
        AND t.status = 'active'
        AND t.archived_at IS NULL
      ORDER BY t.task_name
    LOOP
      UPDATE public.maintenance_task_templates
      SET year_from = p_year_from,
          year_to = p_year_to,
          updated_at = now()
      WHERE id = r.id;

      action := 'rule_bound';
      rule_id := r.id;
      task_code := r.task_code;
      task_name := r.task_name;
      RETURN NEXT;
    END LOOP;

    IF p_copy_from IS NOT NULL AND p_copy_to IS NOT NULL THEN
      FOR r IN
        SELECT t.*
        FROM public.maintenance_task_templates t
        WHERE t.manual_id = p_manual_id
          AND t.status = 'active'
          AND t.archived_at IS NULL
        ORDER BY t.task_name
      LOOP
        CONTINUE WHEN EXISTS (
          SELECT 1
          FROM public.maintenance_task_templates d
          WHERE d.platform_id = r.platform_id
            AND d.task_code = left(r.task_code || '-' || p_copy_from || '-' || p_copy_to, 120)
        );

        INSERT INTO public.maintenance_task_templates (
          vehicle_catalog_id, task_name, description, interval_km, interval_months, priority, sort_order,
          frequency_kind, frequency_label, template_scope, task_code, interval_km_max, icon_key, due_kind,
          applicable_vehicle_classes, component_id, platform_id, engine_family_id, is_mandatory, status,
          confidence, source_type, evidence_url, year_from, year_to, severe_interval_km, severe_interval_km_max,
          severe_interval_months, manual_id, evidence_page, market, severe_same_as_normal,
          first_interval_km, first_interval_months, applies_to, interval_months_max, severe_interval_months_max,
          interval_is_guide, draft_note, created_at, updated_at
        ) VALUES (
          r.vehicle_catalog_id, r.task_name, r.description, r.interval_km, r.interval_months, r.priority,
          r.sort_order, r.frequency_kind, r.frequency_label, r.template_scope,
          left(r.task_code || '-' || p_copy_from || '-' || p_copy_to, 120), r.interval_km_max, r.icon_key,
          r.due_kind, r.applicable_vehicle_classes, r.component_id, r.platform_id, r.engine_family_id,
          r.is_mandatory, 'draft', 'likely', r.source_type, r.evidence_url, p_copy_from, p_copy_to,
          r.severe_interval_km, r.severe_interval_km_max, r.severe_interval_months, r.manual_id,
          r.evidence_page, r.market, r.severe_same_as_normal, r.first_interval_km, r.first_interval_months,
          r.applies_to, r.interval_months_max, r.severe_interval_months_max, r.interval_is_guide,
          COALESCE(NULLIF(btrim(p_copy_note), ''), 'Read from the dated sheet. Confirm against a document for these years.'),
          now(), now()
        )
        RETURNING id INTO v_new;

        action := 'copy_created';
        rule_id := v_new;
        task_code := left(r.task_code || '-' || p_copy_from || '-' || p_copy_to, 120);
        task_name := r.task_name;
        RETURN NEXT;
      END LOOP;
    END IF;
    EXECUTE 'ALTER TABLE public.maintenance_task_templates ENABLE TRIGGER mm_mtt_overlap_guard_before';
    EXECUTE 'ALTER TABLE public.maintenance_task_templates ENABLE TRIGGER mm_mtt_overlap_guard_after';
  EXCEPTION WHEN OTHERS THEN
    -- Leaving the guard off for the rest of the migration would hide a real conflict, so put it back.
    EXECUTE 'ALTER TABLE public.maintenance_task_templates ENABLE TRIGGER mm_mtt_overlap_guard_before';
    EXECUTE 'ALTER TABLE public.maintenance_task_templates ENABLE TRIGGER mm_mtt_overlap_guard_after';
    RAISE;
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_final_rule_live_twin(p_rule_id uuid)
 RETURNS TABLE(twin_id uuid, twin_manual_id uuid, twin_title text, same boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT o.id, o.manual_id, mo.title,
    (o.interval_km IS NOT DISTINCT FROM n.interval_km
      AND o.interval_months IS NOT DISTINCT FROM n.interval_months
      AND o.severe_interval_km IS NOT DISTINCT FROM n.severe_interval_km
      AND o.severe_interval_months IS NOT DISTINCT FROM n.severe_interval_months
      AND o.first_interval_km IS NOT DISTINCT FROM n.first_interval_km
      AND o.first_interval_months IS NOT DISTINCT FROM n.first_interval_months
      AND o.interval_km_max IS NOT DISTINCT FROM n.interval_km_max
      AND o.interval_months_max IS NOT DISTINCT FROM n.interval_months_max
      AND o.interval_is_guide = n.interval_is_guide)
  FROM public.maintenance_task_templates n
  JOIN LATERAL (
    SELECT t.*
    FROM public.maintenance_task_templates t
    WHERE t.id <> n.id
      AND t.component_id = n.component_id
      AND t.template_scope = n.template_scope
      AND t.status = 'active'
      AND t.archived_at IS NULL
      AND public.mm_rule_target_key(t.template_scope, t.vehicle_catalog_id, t.platform_id, t.engine_family_id)
        = public.mm_rule_target_key(n.template_scope, n.vehicle_catalog_id, n.platform_id, n.engine_family_id)
      AND NOT (t.market IS NOT NULL AND n.market IS NOT NULL AND t.market <> n.market)
      AND int4range(COALESCE(t.year_from, 0), COALESCE(t.year_to, 9999), '[]')
        && int4range(COALESCE(n.year_from, 0), COALESCE(n.year_to, 9999), '[]')
      AND public.mm_classes_overlap(t.applicable_vehicle_classes, n.applicable_vehicle_classes)
      AND public.maintenance_rules_share_a_car(t.task_name, t.manual_id, n.task_name, n.manual_id, COALESCE(n.platform_id, t.platform_id))
    ORDER BY t.verified_at NULLS LAST
    LIMIT 1
  ) o ON true
  LEFT JOIN public.maintenance_manual mo ON mo.id = o.manual_id
  WHERE n.id = p_rule_id AND n.component_id IS NOT NULL;
$function$;

-- A page's drafts keep both ends of a range.
CREATE OR REPLACE FUNCTION public.maintenance_manual_replace_page_drafts(p_manual_id uuid, p_page_no integer, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_inserted integer := 0;
  v_stamp text := to_char(clock_timestamp(), 'YYYYMMDDHH24MISS');
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  IF NOT (p_page_no = ANY (v_manual.pages)) THEN
    RAISE EXCEPTION 'page % outside %', p_page_no, array_to_string(v_manual.pages, ',');
  END IF;

  -- Only this page's drafts. An approved (active) rule is never touched, and neither is
  -- another page's draft.
  DELETE FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id
    AND t.evidence_page = p_page_no
    AND t.status = 'draft';

  WITH input AS (
    SELECT *
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(
      component_id uuid,
      task_name text,
      task_code text,
      interval_km integer,
      interval_months integer,
      severe_interval_km integer,
      severe_interval_months integer,
      severe_same_as_normal boolean,
      first_interval_km integer,
      first_interval_months integer,
      confidence text,
      draft_note text,
      applies_to text,
      interval_km_max integer,
      interval_months_max integer,
      severe_interval_km_max integer,
      severe_interval_months_max integer,
      interval_is_guide boolean
    )
  ), matched AS (
    -- The rule this row already is (same family, same code, not retired), if any.
    SELECT
      i.*,
      e.id AS existing_id,
      (
        e.id IS NOT NULL
        AND e.interval_km IS NOT DISTINCT FROM i.interval_km
        AND e.interval_months IS NOT DISTINCT FROM i.interval_months
        AND e.severe_interval_km IS NOT DISTINCT FROM i.severe_interval_km
        AND e.severe_interval_months IS NOT DISTINCT FROM i.severe_interval_months
        AND COALESCE(e.severe_same_as_normal, false) = COALESCE(i.severe_same_as_normal, false)
        AND e.first_interval_km IS NOT DISTINCT FROM i.first_interval_km
        AND e.first_interval_months IS NOT DISTINCT FROM i.first_interval_months
        AND e.interval_km_max IS NOT DISTINCT FROM i.interval_km_max
        AND e.interval_months_max IS NOT DISTINCT FROM i.interval_months_max
        AND e.severe_interval_km_max IS NOT DISTINCT FROM i.severe_interval_km_max
        AND e.severe_interval_months_max IS NOT DISTINCT FROM i.severe_interval_months_max
        AND e.interval_is_guide = COALESCE(i.interval_is_guide, false)
      ) AS same_numbers,
      CASE
        WHEN e.id IS NULL THEN NULL
        ELSE concat_ws(
          ' or ',
          CASE WHEN e.interval_km IS NOT NULL THEN e.interval_km::text || ' km' END,
          CASE WHEN e.interval_months IS NOT NULL THEN e.interval_months::text || ' months' END
        )
      END AS existing_every
    FROM input i
    LEFT JOIN public.maintenance_task_templates e
      ON e.template_scope = 'platform'
     AND e.platform_id = v_manual.platform_id
     AND e.task_code = NULLIF(btrim(i.task_code), '')
     AND e.archived_at IS NULL
     AND e.status <> 'draft'
  ), inserted AS (
    INSERT INTO public.maintenance_task_templates (
      task_name,
      task_code,
      template_scope,
      platform_id,
      component_id,
      interval_km,
      interval_months,
      severe_interval_km,
      severe_interval_months,
      severe_same_as_normal,
      first_interval_km,
      first_interval_months,
      status,
      source_type,
      confidence,
      manual_id,
      evidence_page,
      -- A car-maker part rule must name where it came from (step 1's evidence check). The readable
      -- address is the manual row plus the page; this column names the stored file itself.
      evidence_url,
      applicable_vehicle_classes,
      -- DOC-05: a rule made from a dated document carries that document's years.
      year_from,
      year_to,
      draft_note,
      -- 10.6: the remark the page printed, so it is never parsed back out of the name.
      applies_to,
      interval_km_max,
      interval_months_max,
      severe_interval_km_max,
      severe_interval_months_max,
      interval_is_guide
    )
    SELECT
      left(COALESCE(NULLIF(btrim(m.task_name), ''), 'Manual row'), 120),
      -- A row that differs from its approved rule gets its own code, so both can stand until the owner decides.
      CASE
        WHEN m.existing_id IS NULL THEN NULLIF(btrim(m.task_code), '')
        ELSE btrim(m.task_code) || '-r' || v_stamp
      END,
      'platform',
      v_manual.platform_id,
      m.component_id,
      m.interval_km,
      m.interval_months,
      m.severe_interval_km,
      m.severe_interval_months,
      COALESCE(m.severe_same_as_normal, false),
      m.first_interval_km,
      m.first_interval_months,
      'draft',
      'maker_manual',
      CASE WHEN m.confidence IN ('likely', 'uncertain', 'confirmed') THEN m.confidence ELSE 'uncertain' END,
      p_manual_id,
      p_page_no,
      'r2:private/' || v_manual.file_key,
      ARRAY['car']::text[],
      v_manual.year_from,
      v_manual.year_to,
      NULLIF(btrim(concat_ws(
        ' ',
        NULLIF(btrim(m.draft_note), ''),
        CASE
          WHEN m.existing_id IS NOT NULL
            THEN 'Read again: this differs from the rule you approved before'
              || CASE WHEN m.existing_every <> '' THEN ' (every ' || m.existing_every || ')' ELSE '' END
              || '. Approve it to use the new figure.'
        END
      )), ''),
      NULLIF(btrim(m.applies_to), ''),
      m.interval_km_max,
      m.interval_months_max,
      m.severe_interval_km_max,
      m.severe_interval_months_max,
      COALESCE(m.interval_is_guide, false)
    FROM matched m
    -- Already approved with the same numbers: nothing new, the approved rule stays in use.
    WHERE NOT m.same_numbers
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$function$;

-- The reason a wording is worth asking about: every waiting line, with the cars it waits for. Worked out, never stored.
CREATE FUNCTION public.mm_waiting_lines()
 RETURNS TABLE (need text, rule_id uuid, manual_id uuid, manual_title text, job text, remark text, interval_km integer, interval_months integer, evidence_page integer,
   vehicle_catalog_id uuid, make text, model text, chassis_code text, engine_code text, transmission text, drivetrain text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH lines AS MATERIALIZED (
    -- One row per printed line: a booklet for many families holds a copy for each.
    SELECT DISTINCT ON (t.manual_id, t.task_name) t.id, t.manual_id, t.task_name, t.component_id, t.applies_to, t.interval_km, t.interval_months, t.evidence_page,
      m.title, m.make, m.model, m.models
    FROM public.maintenance_task_templates t JOIN public.maintenance_manual m ON m.id = t.manual_id
    WHERE t.archived_at IS NULL AND t.status IN ('active', 'draft', 'needs_checking') AND m.make IS NOT NULL
      AND COALESCE(t.frequency_kind, 'recurring') <> 'manual_only'
    ORDER BY t.manual_id, t.task_name, (t.status = 'active') DESC, t.id
  ), may_ask AS MATERIALIZED (
    -- A line with no condition only waits when a narrower line stands beside it.
    SELECT l.* FROM lines l
    WHERE private.mm_line_checks(l.task_name, l.applies_to) IS DISTINCT FROM '[]'::jsonb
      OR EXISTS (SELECT 1 FROM lines o WHERE o.manual_id = l.manual_id AND o.component_id = l.component_id AND o.task_name <> l.task_name)
  )
  SELECT n.need, l.id, l.manual_id, l.title, btrim(regexp_replace(l.task_name, '\(.*\)\s*$', '')),
    COALESCE(NULLIF(btrim(l.applies_to), ''), substring(l.task_name FROM '\((.*)\)\s*$')), l.interval_km, l.interval_months, l.evidence_page,
    vc.id, vc.make, vc.model, vc.chassis_code, vc.engine_code, vc.transmission, vc.drivetrain
  FROM may_ask l
  JOIN public.vehicle_catalog_live vc ON lower(btrim(vc.make)) = lower(btrim(l.make)) AND private.mm_same_book_model(l.model, l.models, vc.model)
  CROSS JOIN LATERAL private.mm_rule_verdict(l.task_name, l.manual_id, vc.id) v
  CROSS JOIN LATERAL unnest(v.needs) n(need)
  WHERE v.verdict = 'ask';
$function$;

-- The cars in use whose due dates follow these catalogue cars.
CREATE FUNCTION private.mm_recompute_cars(p_cars uuid[])
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN SELECT v.organization_id, v.id FROM fleet.vehicles v WHERE v.vehicle_catalog_uuid = ANY (p_cars) LOOP
    PERFORM public.recompute_component_schedules_for_car(r.organization_id, r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$function$;

-- Live rules whose cars changed are checked against each other again (the newest gives way), then the cars are worked out.
CREATE FUNCTION private.mm_rules_changed(p_rules uuid[])
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_rule uuid;
  v_car record;
BEGIN
  FOR v_rule IN SELECT t.id FROM public.maintenance_task_templates t WHERE t.id = ANY (p_rules) ORDER BY t.verified_at DESC NULLS LAST, t.id LOOP
    UPDATE public.maintenance_task_templates SET status = status WHERE id = v_rule AND status = 'active';
  END LOOP;
  FOR v_car IN SELECT DISTINCT c.organization_id, c.vehicle_id FROM unnest(p_rules) r(id) CROSS JOIN LATERAL public.maintenance_rule_impact_cars(r.id) c LOOP
    PERFORM public.recompute_component_schedules_for_car(v_car.organization_id, v_car.vehicle_id);
  END LOOP;
END;
$function$;

-- The live rules a wording speaks about: the lines that print it, and the lines beside them for the same part.
CREATE FUNCTION private.mm_rules_with_wording(p_key text)
 RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT array_agg(DISTINCT t.id)
  FROM public.maintenance_task_templates o
  JOIN public.maintenance_task_templates t ON t.manual_id = o.manual_id AND (t.id = o.id OR t.component_id = o.component_id)
  WHERE o.manual_id IS NOT NULL AND t.status = 'active' AND t.archived_at IS NULL
    AND position(p_key IN private.mm_phrase_key(COALESCE(NULLIF(btrim(o.applies_to), ''), substring(o.task_name FROM '\((.*)\)\s*$')))) > 0;
$function$;

-- Answer one fact for some cars, or take the answer back (value NULL). Every line that waited on it is sorted at once.
CREATE FUNCTION public.car_fact_set(p_cars uuid[], p_fact text, p_value text, p_actor uuid DEFAULT NULL, p_manual_id uuid DEFAULT NULL, p_page integer DEFAULT NULL)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  k public.car_fact_kind%ROWTYPE;
  v_value text := NULLIF(lower(btrim(p_value)), '');
  v_cars uuid[];
  v_changed boolean;
BEGIN
  SELECT * INTO k FROM public.car_fact_kind WHERE key = p_fact;
  IF k.key IS NULL THEN RAISE EXCEPTION 'That question is not in the list' USING ERRCODE = 'P0001'; END IF;
  IF v_value IS NOT NULL AND jsonb_array_length(k.answers) > 0
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.answers) a WHERE a ->> 'value' = v_value) THEN
    RAISE EXCEPTION 'Choose one of the answers in the list' USING ERRCODE = 'P0001';
  END IF;
  -- An open answer (an engine code) is kept the way it is compared: "1KR-FE" is 1krfe.
  IF v_value IS NOT NULL AND jsonb_array_length(k.answers) = 0 THEN
    v_value := regexp_replace(v_value, '[^a-z0-9]', '', 'g');
    IF v_value = '' OR length(v_value) > 40 THEN RAISE EXCEPTION 'Write the answer in letters and numbers' USING ERRCODE = 'P0001'; END IF;
  END IF;
  SELECT array_agg(id ORDER BY id) INTO v_cars FROM (SELECT id FROM public.vehicle_catalog WHERE id = ANY (p_cars) ORDER BY id FOR UPDATE) c;
  IF v_cars IS NULL OR cardinality(v_cars) <> (SELECT count(DISTINCT x) FROM unnest(p_cars) x) THEN
    RAISE EXCEPTION 'One of these cars is no longer in the catalogue' USING ERRCODE = 'P0001';
  END IF;
  -- What a manual says never replaces what the owner said.
  IF p_manual_id IS NOT NULL THEN
    SELECT array_agg(x) INTO v_cars FROM unnest(v_cars) x
    WHERE NOT EXISTS (SELECT 1 FROM public.car_fact f WHERE f.vehicle_catalog_id = x AND f.fact_key = p_fact AND f.ended_at IS NULL AND f.source = 'owner');
    IF v_cars IS NULL THEN RETURN 0; END IF;
  END IF;
  UPDATE public.car_fact SET ended_at = now(), ended_by = p_actor WHERE vehicle_catalog_id = ANY (v_cars) AND fact_key = p_fact AND ended_at IS NULL;
  v_changed := FOUND;
  IF v_value IS NOT NULL THEN
    INSERT INTO public.car_fact (vehicle_catalog_id, fact_key, value, source, manual_id, evidence_page, created_by)
    SELECT x, p_fact, v_value, CASE WHEN p_manual_id IS NULL THEN 'owner' ELSE 'manual' END, p_manual_id, p_page, p_actor FROM unnest(v_cars) x;
  END IF;
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'car_fact_set', 'car_fact', p_fact, NULL, jsonb_build_object('cars', to_jsonb(v_cars), 'value', v_value, 'manual_id', p_manual_id, 'page', p_page));
  -- A first answer only takes lines away from a car. A changed one can bring a line back beside another that took its place.
  IF v_changed THEN
    PERFORM private.mm_rules_changed((
      SELECT array_agg(t.id) FROM public.maintenance_task_templates t
      WHERE t.manual_id IS NOT NULL AND t.status = 'active' AND t.archived_at IS NULL
        AND t.platform_id IN (SELECT x FROM public.vehicle_catalog vc JOIN public.vehicle_platform p ON p.id = vc.platform_id, unnest(ARRAY[p.id, p.parent_id]) x WHERE vc.id = ANY (v_cars))
        AND private.mm_line_checks(t.task_name, t.applies_to) @> jsonb_build_array(jsonb_build_object('fact', p_fact))));
  END IF;
  PERFORM private.mm_recompute_cars(v_cars);
  RETURN cardinality(v_cars);
END;
$function$;

-- Explain one printed wording. p_new_fact adds a kind of fact nobody asked about before.
CREATE FUNCTION public.condition_phrase_set(p_printed text, p_about text, p_checks jsonb, p_source text, p_actor uuid DEFAULT NULL, p_new_fact jsonb DEFAULT NULL)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_key text := private.mm_phrase_key(p_printed);
  v_checks jsonb := CASE WHEN p_about = 'words' THEN '[]'::jsonb ELSE COALESCE(p_checks, '[]'::jsonb) END;
  v_before jsonb;
  c jsonb;
BEGIN
  IF v_key = '' THEN RAISE EXCEPTION 'There is no wording to explain' USING ERRCODE = 'P0001'; END IF;
  IF p_about IS NULL OR p_about NOT IN ('car', 'part', 'words') OR (p_about <> 'words' AND jsonb_array_length(v_checks) = 0) THEN
    RAISE EXCEPTION 'Say what the wording is about' USING ERRCODE = 'P0001';
  END IF;
  IF p_new_fact IS NOT NULL THEN
    INSERT INTO public.car_fact_kind (key, name, question, answers, source)
    VALUES (p_new_fact ->> 'key', p_new_fact ->> 'name', p_new_fact ->> 'question',
      COALESCE(p_new_fact -> 'answers', '[{"value":"yes","label":"Yes"},{"value":"no","label":"No"}]'), p_source)
    ON CONFLICT (key) DO NOTHING;
  END IF;
  FOR c IN SELECT * FROM jsonb_array_elements(v_checks) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.car_fact_kind k WHERE k.key = c ->> 'fact' AND (
         (jsonb_array_length(k.answers) = 0 AND jsonb_typeof(COALESCE(c -> 'starts', c -> 'is')) = 'array' AND jsonb_array_length(COALESCE(c -> 'starts', c -> 'is')) > 0)
         OR (jsonb_array_length(k.answers) > 0 AND jsonb_typeof(c -> 'is') = 'array' AND jsonb_array_length(c -> 'is') > 0
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(c -> 'is') x WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.answers) a WHERE a ->> 'value' = x))))) THEN
      RAISE EXCEPTION 'That answer is not in the list' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT to_jsonb(p) INTO v_before FROM public.condition_phrase p WHERE p.key = v_key FOR UPDATE;
  -- Roam's own reading never replaces what the owner said.
  IF p_source <> 'owner' AND v_before ->> 'source' = 'owner' THEN RETURN v_key; END IF;
  INSERT INTO public.condition_phrase (key, printed, about, checks, source, created_by)
  VALUES (v_key, left(btrim(p_printed), 200), p_about, v_checks, p_source, p_actor)
  ON CONFLICT (key) DO UPDATE SET about = excluded.about, checks = excluded.checks, source = excluded.source, created_by = excluded.created_by, updated_at = now();
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'condition_phrase_set', 'condition_phrase', v_key, v_before, jsonb_build_object('about', p_about, 'checks', v_checks));
  PERFORM private.mm_rules_changed(private.mm_rules_with_wording(v_key));
  RETURN v_key;
END;
$function$;

-- What Roam's own two reads said about a wording they could not settle: it is asked again once, then it is the owner's.
CREATE TABLE public.condition_phrase_try (
  key text PRIMARY KEY,
  tries integer NOT NULL DEFAULT 1,
  said jsonb,
  last_at timestamptz NOT NULL DEFAULT now(),
  not_before timestamptz -- a reader was down: nobody is paid to read it again before this
);
ALTER TABLE public.condition_phrase_try ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.condition_phrase_try FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.condition_phrase_try TO service_role;

-- p_busy: a reader was down or out of credit. That is no try, but the wording is left alone for an hour.
CREATE FUNCTION public.condition_phrase_tried(p_printed text, p_said jsonb, p_busy boolean DEFAULT false)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  INSERT INTO public.condition_phrase_try AS t (key, tries, said, not_before)
  VALUES (private.mm_phrase_key(p_printed), CASE WHEN p_busy THEN 0 ELSE 1 END, p_said, CASE WHEN p_busy THEN now() + interval '1 hour' END)
  ON CONFLICT (key) DO UPDATE SET tries = t.tries + excluded.tries, said = CASE WHEN p_busy THEN t.said ELSE excluded.said END,
    last_at = now(), not_before = excluded.not_before;
$function$;

-- Take an explanation back: the wording waits again, and is asked. Roam's own readers do not get another go at it.
CREATE FUNCTION public.condition_phrase_clear(p_key text, p_actor uuid DEFAULT NULL)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  p public.condition_phrase%ROWTYPE;
BEGIN
  DELETE FROM public.condition_phrase WHERE key = p_key AND source <> 'roam' RETURNING * INTO p;
  IF p.key IS NULL THEN RAISE EXCEPTION 'That wording is already waiting for an answer' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.condition_phrase_try (key, tries, said) VALUES (p_key, 1000, NULL)
  ON CONFLICT (key) DO UPDATE SET tries = 1000, said = NULL, last_at = now();
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'condition_phrase_clear', 'condition_phrase', p_key, to_jsonb(p), NULL);
  PERFORM private.mm_rules_changed(private.mm_rules_with_wording(p_key));
  RETURN p.printed;
END;
$function$;

-- Wordings on file that nobody has explained, each with one page that prints it. p_max_tries: leave out what was tried that often.
CREATE FUNCTION public.condition_phrases_unknown(p_limit integer DEFAULT 20, p_max_tries integer DEFAULT NULL)
 RETURNS TABLE (printed text, job text, lines integer, beside text[], manual_id uuid, manual_title text, market text, file_key text, evidence_page integer, said jsonb)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH r AS (
    SELECT t.manual_id, t.component_id, t.task_name, t.evidence_page, btrim(regexp_replace(t.task_name, '\(.*\)\s*$', '')) AS job,
      COALESCE(NULLIF(btrim(t.applies_to), ''), substring(t.task_name FROM '\((.*)\)\s*$')) AS remark
    FROM public.maintenance_task_templates t
    WHERE t.manual_id IS NOT NULL AND t.archived_at IS NULL AND t.status IN ('active', 'draft', 'needs_checking')
  ), u AS (
    SELECT r.*, private.mm_phrase_key(r.remark) AS key, count(*) OVER (PARTITION BY private.mm_phrase_key(r.remark)) AS n
    FROM r WHERE r.remark IS NOT NULL AND private.mm_phrase_checks(r.remark) IS NULL
  )
  SELECT DISTINCT ON (u.n, u.key) u.remark, u.job, u.n::integer,
    (SELECT (array_agg(DISTINCT o.task_name))[1:6] FROM public.maintenance_task_templates o
     WHERE o.manual_id = u.manual_id AND o.component_id = u.component_id AND o.task_name <> u.task_name AND o.archived_at IS NULL),
    u.manual_id, m.title, m.market, m.file_key, u.evidence_page, y.said
  FROM u JOIN public.maintenance_manual m ON m.id = u.manual_id
  LEFT JOIN public.condition_phrase_try y ON y.key = u.key
  WHERE p_max_tries IS NULL OR (COALESCE(y.tries, 0) < p_max_tries AND COALESCE(y.not_before <= now(), true))
  ORDER BY u.n DESC, u.key, u.evidence_page NULLS LAST
  LIMIT greatest(1, least(COALESCE(p_limit, 20), 100));
$function$;

-- A wording waiting for the two readers wakes the worker, like its other work. Same filter as runConditionsPass:
-- two tries, a known page, and only with Roam's rule switched on. CASE keeps it from being worked out when it is off.
DO $$
DECLARE
  v_src text := replace(pg_get_functiondef('private.invoke_maintenance_manual_worker()'::regprocedure), E'\r', '');
  -- Production's copy has no comments, so the place is found by what it does: the 9-minute heartbeat.
  v_at text := (regexp_match(v_src, E'  \\) AND NOT EXISTS \\(\n(?:    --[^\n]*\n)*    SELECT 1 FROM public\\.mm_worker_heartbeat h'))[1];
BEGIN
  IF v_at IS NULL OR array_length(string_to_array(v_src, v_at), 1) <> 2 THEN
    RAISE EXCEPTION 'private.invoke_maintenance_manual_worker is not the version this file knows';
  END IF;
  EXECUTE replace(v_src, v_at, $w$  ) AND NOT (
    CASE WHEN COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    THEN EXISTS (SELECT 1 FROM public.condition_phrases_unknown(100, 2) u WHERE u.evidence_page IS NOT NULL) ELSE false END
$w$ || v_at);
END;
$$;

-- Two copies of a car joined into one: what was known of the dropped copy is known of the kept one.
CREATE FUNCTION private.car_facts_follow_join()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.car_fact (vehicle_catalog_id, fact_key, value, source, manual_id, evidence_page, created_by)
  SELECT NEW.merged_into_id, f.fact_key, f.value, f.source, f.manual_id, f.evidence_page, f.created_by
  FROM public.car_fact f WHERE f.vehicle_catalog_id = NEW.id AND f.ended_at IS NULL
  ON CONFLICT (vehicle_catalog_id, fact_key) WHERE ended_at IS NULL DO NOTHING;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER car_facts_follow_join AFTER UPDATE OF merged_into_id ON public.vehicle_catalog
  FOR EACH ROW WHEN (NEW.merged_into_id IS NOT NULL AND OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id)
  EXECUTE FUNCTION private.car_facts_follow_join();

REVOKE ALL ON FUNCTION private.mm_phrase_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_phrase_key(text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_phrase_known(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_phrase_known(text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_phrase_checks(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_phrase_checks(text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_line_checks(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_line_checks(text,text) TO service_role;
REVOKE ALL ON FUNCTION private.car_fact_values(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.car_fact_values(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_check_car(jsonb,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_check_car(jsonb,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_narrower(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_narrower(jsonb,jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.mm_rule_verdict(text,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_rule_verdict(text,uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_line_figures(public.maintenance_task_templates) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_line_figures(public.maintenance_task_templates) TO service_role;
REVOKE ALL ON FUNCTION private.mm_rule_may_reach_family(text,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_rule_may_reach_family(text,uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_recompute_cars(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_recompute_cars(uuid[]) TO service_role;
REVOKE ALL ON FUNCTION private.car_facts_follow_join() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.car_facts_follow_join() TO service_role;
REVOKE ALL ON FUNCTION public.mm_waiting_lines() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_waiting_lines() TO service_role;
REVOKE ALL ON FUNCTION public.car_fact_set(uuid[],text,text,uuid,uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.car_fact_set(uuid[],text,text,uuid,uuid,integer) TO service_role;
REVOKE ALL ON FUNCTION public.condition_phrase_set(text,text,jsonb,text,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.condition_phrase_set(text,text,jsonb,text,uuid,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.condition_phrases_unknown(integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.condition_phrases_unknown(integer,integer) TO service_role;
REVOKE ALL ON FUNCTION public.condition_phrase_tried(text,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.condition_phrase_tried(text,jsonb,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.condition_phrase_clear(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.condition_phrase_clear(text,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_lines_may_meet(text,uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_lines_may_meet(text,uuid,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_rules_changed(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_rules_changed(uuid[]) TO service_role;
REVOKE ALL ON FUNCTION private.mm_rules_with_wording(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_rules_with_wording(text) TO service_role;

INSERT INTO public.car_fact_kind (key, name, question, answers, part_code) VALUES
  ('gearbox', 'Gearbox', 'Which gearbox does it have?', '[{"value":"manual","label":"Manual"},{"value":"cvt","label":"CVT"},{"value":"geared","label":"Automatic with gears"},{"value":"dct","label":"Dual clutch"},{"value":"amt","label":"Automated manual"},{"value":"single","label":"Single speed"}]', NULL),
  ('gears', 'Number of gears', 'How many gears does it have?', '[{"value":"3","label":"3"},{"value":"4","label":"4"},{"value":"5","label":"5"},{"value":"6","label":"6"},{"value":"7","label":"7"},{"value":"8","label":"8"},{"value":"9","label":"9"},{"value":"10","label":"10"},{"value":"12","label":"12"},{"value":"16","label":"16"}]', NULL),
  ('drive', 'Drive', 'Which wheels drive it?', '[{"value":"4wd","label":"4WD"},{"value":"front","label":"Front wheels"},{"value":"rear","label":"Rear wheels"}]', NULL),
  ('induction', 'Turbo', 'Does it have a turbo?', '[{"value":"turbo","label":"Turbo"},{"value":"supercharger","label":"Supercharger"},{"value":"none","label":"Neither"}]', NULL),
  ('fuel', 'Fuel', 'What fuel does it use?', '[{"value":"gasoline","label":"Petrol"},{"value":"diesel","label":"Diesel"},{"value":"lpg","label":"LPG"},{"value":"cng","label":"Natural gas"},{"value":"hydrogen","label":"Hydrogen"},{"value":"electric","label":"Electric only"}]', NULL),
  ('powertrain', 'Engine or hybrid', 'Is it a hybrid?', '[{"value":"ice","label":"Engine only"},{"value":"mhev","label":"Mild hybrid"},{"value":"hev","label":"Hybrid"},{"value":"phev","label":"Plug-in hybrid"},{"value":"erev","label":"Electric with an engine"},{"value":"bev","label":"Electric"},{"value":"fcev","label":"Fuel cell"}]', NULL),
  ('engine', 'Engine code', 'What is its engine code?', '[]', NULL),
  ('oil_monitor', 'Oil monitor', 'Does it have an oil monitor?', DEFAULT, NULL),
  ('timing_belt', 'Timing belt', 'Does its engine have a timing belt?', DEFAULT, 'timing_belt'),
  ('viscous_4wd', 'Viscous 4WD', 'Does its 4WD use a viscous coupling?', DEFAULT, NULL),
  ('lsd', 'Limited slip differential', 'Does it have a limited slip differential?', DEFAULT, NULL),
  ('drum_brakes', 'Drum brakes', 'Does it have drum brakes?', DEFAULT, NULL),
  ('disc_brakes', 'Disc brakes', 'Does it have disc brakes?', DEFAULT, NULL),
  ('spark_plug', 'Spark plug', 'Which spark plugs does it use?', '[{"value":"iridium_platinum","label":"Iridium or platinum"},{"value":"three_electrode","label":"3-electrode"},{"value":"standard","label":"Standard"}]', NULL),
  ('air_filter', 'Air filter', 'Which air filter does it use?', '[{"value":"wet","label":"Wet"},{"value":"dry","label":"Dry"}]', NULL),
  ('use', 'How it is used', 'How is it registered?', '[{"value":"private","label":"Private"},{"value":"business","label":"Business"},{"value":"rental","label":"Rental"}]', NULL);

INSERT INTO public.condition_phrase (key, printed, about, checks, source)
SELECT DISTINCT ON (private.mm_phrase_key(w)) private.mm_phrase_key(w), w, v.about, v.checks::jsonb, 'roam'
FROM (VALUES
  ('car', '[{"fact":"gearbox","is":["dct"]}]', ARRAY['DCT', 'Dual clutch transmission']),
  ('car', '[{"fact":"gearbox","is":["amt"]}]', ARRAY['AMT', 'Automated manual transmission']),
  ('car', '[{"fact":"gearbox","is":["cvt"]}]', ARRAY['CVT', 'CVT fluid', 'Multi Matic', 'Multimatic', 'Honda Multi Matic', 'Continuously variable transmission', 'CVT transmission', '無段変速機付車', '無段自動変速機付車', '無段変速車', 'CVT車', 'マルチマチック車']),
  ('car', '[{"fact":"gearbox","is":["geared","cvt","dct","amt","single"]}]', ARRAY['Automatic', 'Automatic transmission', 'Automatic gearbox', 'AT', 'Except manual transmission', 'Except MT', '自動変速機付車', 'オートマチック車', 'AT車']),
  ('car', '[{"fact":"gearbox","is":["manual"]}]', ARRAY['Manual', 'Manual transmission', 'Manual gearbox', 'MT', '手動変速機付車', 'マニュアル車', 'MT車']),
  ('car', '[{"fact":"gearbox","is":["manual","geared","dct","amt","single"]}]', ARRAY['Except CVT', 'Non-CVT', 'Without CVT', 'Not CVT', 'CVT車を除く']),
  ('car', '[{"fact":"drive","is":["4wd"]}]', ARRAY['4WD', 'AWD', '4x4', 'Four-wheel drive', 'All-wheel drive', '4WD vehicle, REALTIME AWD vehicle', '4WD, REAL TIME AWD', 'E-Four', '4WD車', '総輪駆動車', '四輪駆動車']),
  ('car', '[{"fact":"drive","is":["front","rear"]}]', ARRAY['2WD', 'Two-wheel drive', 'Except 4WD', 'Without 4WD', 'Except AWD', '2WD車', '4WD車を除く']),
  ('car', '[{"fact":"drive","is":["front"]}]', ARRAY['FWD', 'FF', 'Front-wheel drive', 'FF車']),
  ('car', '[{"fact":"drive","is":["rear"]}]', ARRAY['RWD', 'FR', 'Rear-wheel drive', 'FR車']),
  ('car', '[{"fact":"drive","is":["4wd"]},{"fact":"viscous_4wd","is":["yes"]}]', ARRAY['Viscous', 'Viscous differential', 'Viscous coupling', 'Viscous 4WD', 'ビスカス式デフ', 'ビスカスカップリング', 'ビスカス式デフ搭載車']),
  ('car', '[{"fact":"drive","is":["4wd"]},{"fact":"viscous_4wd","is":["no"]}]', ARRAY['REAL TIME AWD', 'REALTIME AWD', 'Real time 4WD', 'リアルタイムAWD', 'リアルタイムAWD車', 'Except viscous', 'Without viscous coupling']),
  ('car', '[{"fact":"induction","is":["turbo"]}]', ARRAY['Turbo', 'Turbocharged', 'Turbo engine', 'With turbocharger', 'ターボ車', 'ターボ車のみ']),
  ('car', '[{"fact":"induction","is":["none","supercharger"]}]', ARRAY['Except turbo', 'Non-turbo', 'Without turbo', 'Excluding turbo', 'Not turbo', 'Except turbocharged', 'ターボ車を除く']),
  ('car', '[{"fact":"induction","is":["turbo","supercharger"]}]', ARRAY['Supercharged or turbocharged', 'With forced induction', '過給器付', '過給機付', '過給機付車', '過給器付車']),
  ('car', '[{"fact":"induction","is":["none"]}]', ARRAY['Naturally aspirated', 'NA', '自然吸気車']),
  ('car', '[{"fact":"fuel","is":["diesel"]}]', ARRAY['Diesel', 'Diesel engine', 'ディーゼル車', 'ディーゼル車のみ']),
  ('car', '[{"fact":"fuel","is":["gasoline","lpg","cng","hydrogen","electric"]}]', ARRAY['Except diesel', 'Excluding diesel', 'Non-diesel', 'ディーゼル車を除く']),
  ('car', '[{"fact":"fuel","is":["gasoline"]}]', ARRAY['Gasoline', 'Petrol', 'Gasoline engine', 'Petrol engine', 'ガソリン車']),
  ('car', '[{"fact":"fuel","is":["lpg"]}]', ARRAY['LPG', 'LPG車']),
  ('car', '[{"fact":"fuel","is":["cng"]}]', ARRAY['CNG', 'CNG車']),
  ('car', '[{"fact":"fuel","is":["gasoline","diesel","lpg","hydrogen","electric"]}]', ARRAY['Except CNG', 'CNG車は除く']),
  ('car', '[{"fact":"powertrain","is":["hev","phev"]}]', ARRAY['Hybrid', 'HEV', 'Hybrid electric', 'ハイブリッド車']),
  ('car', '[{"fact":"powertrain","is":["phev"]}]', ARRAY['Plug-in hybrid', 'PHEV', 'PHV', 'プラグインハイブリッド車']),
  ('car', '[{"fact":"powertrain","is":["ice","mhev","erev","bev","fcev"]}]', ARRAY['Except hybrid', 'Non-hybrid', 'Excluding hybrid', 'ハイブリッド車を除く']),
  ('car', '[{"fact":"powertrain","is":["fcev"]}]', ARRAY['Fuel cell', 'Fuel cell electric', 'FCEV', '燃料電池車']),
  ('car', '[{"fact":"powertrain","is":["bev"]}]', ARRAY['Electric', 'EV', 'BEV', 'Battery electric', '電気自動車']),
  ('car', '[{"fact":"oil_monitor","is":["yes"]}]', ARRAY['With oil monitor', 'With oil monitor system', 'Oil monitor equipped', 'オイルモニターシステム搭載車']),
  ('car', '[{"fact":"oil_monitor","is":["no"]}]', ARRAY['Without oil monitor', 'Not equipped with oil monitor', 'Except oil monitor', 'No oil monitor', 'Non oil monitor', 'オイルモニターシステム非搭載車']),
  ('car', '[{"fact":"timing_belt","is":["yes"]}]', ARRAY['Timing belt', 'Timing belt equipped vehicles', 'Timing belt engine', 'タイミングベルト装着車']),
  ('car', '[{"fact":"timing_belt","is":["no"]}]', ARRAY['Without timing belt', 'Timing chain', 'Except timing belt']),
  ('car', '[{"fact":"lsd","is":["yes"]}]', ARRAY['LSD', 'With LSD', 'Limited slip differential', 'LSD equipped', 'LSD付車']),
  ('car', '[{"fact":"lsd","is":["no"]}]', ARRAY['Without LSD', 'Except LSD', 'Non LSD', 'No LSD', 'Without limited slip differential', 'LSD無車']),
  ('car', '[{"fact":"drum_brakes","is":["yes"]}]', ARRAY['Drum brakes', 'Drum brake', 'With drum brake', 'ドラムブレーキ付', 'ドラムブレーキ付車']),
  ('car', '[{"fact":"disc_brakes","is":["yes"]}]', ARRAY['Disc brakes', 'Disc brake', 'With disc brake', 'ディスクブレーキ付車']),
  ('car', '[{"fact":"use","is":["private"]}]', ARRAY['Private', 'Private use', 'Private car', 'Passenger car private use', '自家用', '自家用乗用車']),
  ('car', '[{"fact":"use","is":["business"]}]', ARRAY['Business', 'Business use', 'Commercial use', '事業用', '事業用自動車']),
  ('car', '[{"fact":"use","is":["rental"]}]', ARRAY['Rental', 'Rental car', 'Rent-a-car', 'レンタカー']),
  ('part', '[{"fact":"spark_plug","is":["iridium_platinum"]}]', ARRAY['Iridium', 'Iridium plug', 'Iridium spark plug', 'Platinum', 'Platinum plug', 'Platinum/iridium', 'イリジウムプラグ', '白金プラグ']),
  ('part', '[{"fact":"spark_plug","is":["three_electrode"]}]', ARRAY['3-electrode plug', '3-electrode', 'Three-electrode plug', '3-pole plug', '3極プラグ']),
  ('part', '[{"fact":"spark_plug","is":["iridium_platinum","standard"]}]', ARRAY['Except 3-electrode plug', 'Except 3-electrode', 'Other than 3-electrode plug', 'Except three-electrode plug', 'Excluding 3-electrode plug', '3極プラグ以外', '3極プラグを除く']),
  ('part', '[{"fact":"air_filter","is":["wet"]}]', ARRAY['Wet type', 'Wet', '湿式', '湿式タイプ']),
  ('part', '[{"fact":"air_filter","is":["dry"]}]', ARRAY['Dry type', 'Dry', '乾式', '乾式タイプ']),
  ('words', '[]', ARRAY['LLC', 'Long life coolant', 'LLC filled', 'LLC-filled', 'Vehicles filled with LLC', 'LLC注入車', 'Super LLC', 'Oil cleaner', 'High pressure', 'High pressure hose', 'Low pressure', 'Low pressure hose', '高圧ホース', '低圧ホース'])
) AS v(about, checks, words), unnest(v.words) w
WHERE private.mm_phrase_key(w) <> ''
ORDER BY private.mm_phrase_key(w);
