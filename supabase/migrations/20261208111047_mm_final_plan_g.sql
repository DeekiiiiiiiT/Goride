-- Plan G (8 Dec 2026) — what Plan F left. docs/manuals-self-running-audit.md §0 "Plan G".
--
-- G1: the final checker's pass over a book's waiting service-schedule rules (maintenance_task_templates). 185 draft
--     rules kept 61 books "waiting" after every value was settled. Same switch words as Plan F: kv
--     maintenance_manual:settings -> final_rules = off | dry | on.
-- G2: versions a book prints that Dominion's car catalogue lacks are added from the book (owner rule 5 Dec: Roam adds
--     missing versions from the book itself). Switch final_cars = off | dry | on.
-- G3: two writer bugs that closed good values: (a) the tyre-size copy into catalog_spec_value picked an old tyre row
--     with no evidence link, so the whole approval failed on catalog_spec_value_evidence_needed (13 values: Coaster
--     bulbs, Probox tyres); (b) a "wide body" figure (rear differential 3.25 / 3.55 L on HiAce / Regius Ace) clashed
--     with the standard body's figure because "wide" was not a label.
--
-- Every action is logged in public.mm_final_log; mm_final_rule_undo / mm_final_car_undo put a run back.

-- ---------------------------------------------------------------------------------------------------------------
-- G3a: the car's own tyre size is copied from a tyre row that carries its evidence (a book row always does).
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_manual_bulb_tyre_to_specs(p_vehicle_catalog_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public, pg_temp'
AS $function$
DECLARE
  v_front public.vehicle_tyre%ROWTYPE;
  v_rear public.vehicle_tyre%ROWTYPE;
  v_rows integer := 0;
  v_n integer;
BEGIN
  SELECT t.* INTO v_front
  FROM public.vehicle_tyre t
  WHERE t.vehicle_catalog_id = p_vehicle_catalog_id
    AND t.position = 'front'
    AND t.condition_code IS NULL
    -- Step C (W-04): only the tyre with no label is the car's own size; a trim's or a load's figure is that figure.
    AND t.label IS NULL
    -- Plan G3 (8 Dec 2026): a tyre row with no evidence (31 old rows from before the books) can never be copied:
    -- catalog_spec_value_evidence_needed refuses it, and the approval that fired this trigger failed with it.
    AND btrim(COALESCE(t.evidence_url, '')) <> ''
  ORDER BY t.is_optional, t.size
  LIMIT 1;
  SELECT t.* INTO v_rear
  FROM public.vehicle_tyre t
  WHERE t.vehicle_catalog_id = p_vehicle_catalog_id
    AND t.position = 'rear'
    AND t.condition_code IS NULL
    AND t.label IS NULL
    AND btrim(COALESCE(t.evidence_url, '')) <> ''
  ORDER BY t.is_optional, t.size
  LIMIT 1;

  IF v_front.id IS NOT NULL THEN
    INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, trust, trust_route, source_note)
    VALUES ('front_tire_size', 'variant', p_vehicle_catalog_id, v_front.size, v_front.evidence_url, 'confirmed', 'maker_document',
            concat_ws(' ', 'From the tyre table.', v_front.source_note))
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value, evidence_url = EXCLUDED.evidence_url, source_note = EXCLUDED.source_note
    WHERE public.catalog_spec_value.value IS DISTINCT FROM EXCLUDED.value;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_rows := v_rows + v_n;
  END IF;
  IF v_rear.id IS NOT NULL THEN
    INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, trust, trust_route, source_note)
    VALUES ('rear_tire_size', 'variant', p_vehicle_catalog_id, v_rear.size, v_rear.evidence_url, 'confirmed', 'maker_document',
            concat_ws(' ', 'From the tyre table.', v_rear.source_note))
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value, evidence_url = EXCLUDED.evidence_url, source_note = EXCLUDED.source_note
    WHERE public.catalog_spec_value.value IS DISTINCT FROM EXCLUDED.value;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_rows := v_rows + v_n;
  END IF;
  RETURN v_rows;
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------
-- G3b: "wide" / "wide body" (ワイド) is the figure's label: the wide body's figure is not the standard body's.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mm_spec_label_for(p_kind text, p_key text, p_applies_to text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_remark text;
  v_cond text;
  v_parts text[];
  v_last text;
  v_size text;
  v_drain text;
  v_body text;
BEGIN
  -- W-06: a bulb's label is the words that say which bulb or which version of that lamp it is. A bulb never carries a
  -- condition of its own, so this is the only thing that tells "Halogen headlamp" from "LED headlamp" on one lamp.
  IF p_kind = 'bulb' THEN
    -- The words after the lamp's own name: "Headlamp — LED headlamp, low beam" is a label, the grade note beside it
    -- ("12V (gasoline, LPG)") is not — two readings of ONE lamp that differ only in that note are the same figure.
    v_remark := COALESCE(
      NULLIF(btrim(COALESCE(p_value ->> 'printed_name', '')), ''),
      p_key);
    RETURN private.mm_label_text(private.mm_lamp_fitting_words(v_remark, p_applies_to));
  END IF;

  -- D-6: on a row that is not a tyre, a tyre size printed in the remark is the figure's LABEL (one size's figure is
  -- not another size's figure), never a car version.
  IF p_kind IS DISTINCT FROM 'tyre' THEN
    v_size := private.mm_tyre_size_text(p_applies_to);
    IF v_size IS NOT NULL THEN
      RETURN private.mm_label_text(v_size);
    END IF;
  END IF;

  -- D-6: "at change" / "drain" / "refill" are different figures of one part, so they are its labels, never conditions.
  v_drain := (regexp_match(COALESCE(p_applies_to, ''), '\m(at change|drain(?:ed|age)?|refill)\M|交換時|ドレン|補充時', 'i'))[1];
  IF v_drain IS NOT NULL THEN
    RETURN private.mm_label_text(v_drain);
  END IF;

  -- Plan G3 (8 Dec 2026): a wide body's figure (HiAce / Regius Ace rear differential 3.25 L beside the standard
  -- body's 3.1 L) is that body's figure, not a second value for the same car. Tyres keep their own rules.
  IF p_kind IS DISTINCT FROM 'tyre' THEN
    v_body := (regexp_match(COALESCE(p_applies_to, ''), '(\mwide(?:[- ]body)?\M|ワイド)', 'i'))[1];
    IF v_body IS NOT NULL THEN
      RETURN private.mm_label_text('wide body');
    END IF;
  END IF;

  v_remark := private.mm_condition_remark(p_kind, p_applies_to, p_value);
  IF COALESCE(v_remark, '') = '' THEN
    RETURN NULL;
  END IF;
  v_cond := private.mm_spec_condition_for(p_kind, p_key, p_applies_to, p_value);
  IF v_cond IS NULL OR left(v_cond, 1) IN ('?', '~') THEN
    RETURN NULL;
  END IF;
  v_parts := regexp_split_to_array(v_cond, '\+');
  v_last := v_parts[cardinality(v_parts)];
  -- "without / except X" ('!lsd') and a narrow word ('drive_2wd') are the car's PLAIN figure, never an option: only a
  -- word from the option family of public.spec_condition makes this figure one option of the item.
  IF left(v_last, 1) = '!' THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.spec_condition sc
    WHERE sc.code = v_last AND sc.family = 'option'
  ) THEN
    RETURN NULL;
  END IF;
  -- W-10: the position word the item already carries is not part of the label either.
  RETURN private.mm_label_text(private.mm_without_tyre_position(p_kind, p_key, v_remark));
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------
-- The log takes two new actions: a version added from the book, and a book looked at for versions.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE public.mm_final_log DROP CONSTRAINT IF EXISTS mm_final_log_action_check;
ALTER TABLE public.mm_final_log ADD CONSTRAINT mm_final_log_action_check
  CHECK (action IN ('approve', 'merge', 'fix', 'close', 'judge', 'tried', 'refused', 'add_car', 'looked'));
CREATE INDEX IF NOT EXISTS mm_final_log_manual_idx ON public.mm_final_log (manual_id, mode, rule);

-- ---------------------------------------------------------------------------------------------------------------
-- G1: service-schedule rules.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE public.maintenance_task_templates ADD COLUMN IF NOT EXISTS final_tries integer NOT NULL DEFAULT 0;

-- Books with waiting rules the final checker may settle. Small table (hundreds of manual rules), no index needed.
CREATE OR REPLACE FUNCTION public.mm_final_rule_books_next(p_limit integer DEFAULT 3, p_mode text DEFAULT 'on')
RETURNS TABLE(manual_id uuid, title text, market text, file_key text, page_offset integer, rules_ready integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT t.manual_id, m.title, m.market, m.file_key, COALESCE(m.page_offset, 0), count(*)::integer
  FROM public.maintenance_task_templates t
  JOIN public.maintenance_manual m ON m.id = t.manual_id
  WHERE t.manual_id IS NOT NULL
    AND t.status IN ('draft', 'needs_checking')
    AND t.archived_at IS NULL
    AND t.final_tries < 2
    AND m.status IN ('waiting_check', 'checked')
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = t.manual_id AND j.status IN ('queued', 'reading')
    )
    AND (
      COALESCE(p_mode, 'on') <> 'dry'
      OR NOT EXISTS (SELECT 1 FROM public.mm_final_log l WHERE l.spec_id = t.id AND l.mode = 'dry')
    )
  GROUP BY t.manual_id, m.title, m.market, m.file_key, m.page_offset
  ORDER BY t.manual_id
  LIMIT greatest(1, least(COALESCE(p_limit, 3), 20));
$fn$;

-- A rule the book does not support is retired with its reason (never deleted). mm_final_rule_undo brings it back.
CREATE OR REPLACE FUNCTION public.mm_final_rule_close(p_rule_id uuid, p_reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_manual uuid;
BEGIN
  UPDATE public.maintenance_task_templates t
  SET archived_at = now(),
      draft_note = left('Closed by the final check: ' || COALESCE(NULLIF(btrim(p_reason), ''), 'the book does not support it.'), 300),
      updated_at = now()
  WHERE t.id = p_rule_id
    AND t.status IN ('draft', 'needs_checking')
    AND t.archived_at IS NULL
  RETURNING t.manual_id INTO v_manual;
  IF v_manual IS NULL THEN
    RETURN false;
  END IF;
  PERFORM private.mm_book_status_refresh(v_manual);
  RETURN true;
END;
$fn$;

-- A rule's figures or part type, set to what the book prints. Returns the fields as they were (for the log).
CREATE OR REPLACE FUNCTION public.mm_final_rule_fix(p_rule_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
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
    component_id = CASE WHEN p_patch ? 'component_id' THEN v_component ELSE r.component_id END,
    -- The part-type question is answered, so its note goes (other notes stay for the log only).
    draft_note = CASE WHEN p_patch ? 'component_id' THEN NULL ELSE r.draft_note END,
    updated_at = now()
  WHERE r.id = p_rule_id;

  RETURN jsonb_build_object(
    'interval_km', t.interval_km, 'interval_months', t.interval_months,
    'severe_interval_km', t.severe_interval_km, 'severe_interval_months', t.severe_interval_months,
    'first_interval_km', t.first_interval_km, 'first_interval_months', t.first_interval_months,
    'component_id', t.component_id, 'draft_note', t.draft_note);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.mm_final_rule_tried(p_ids uuid[])
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH u AS (
    UPDATE public.maintenance_task_templates t
    SET final_tries = t.final_tries + 1
    WHERE t.id = ANY (p_ids) AND t.status IN ('draft', 'needs_checking') AND t.archived_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::integer FROM u;
$fn$;

-- Puts one rules run back: approved rules wait again (their copies on the book's other families are retired and the
-- cars' schedules recomputed), closed rules come back, fixed figures return to what was read.
CREATE OR REPLACE FUNCTION public.mm_final_rule_undo(p_run_id uuid)
RETURNS TABLE(approvals_undone integer, reopened integer, fixes_restored integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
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
      -- The copies maintenance_manual_share_rules made for the book's other families in this run.
      UPDATE public.maintenance_task_templates c
      SET archived_at = now(), updated_at = now(),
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
      -- Only the fields this fix changed are in its "before" (an interval fix, or a part-type fix).
      UPDATE public.maintenance_task_templates t SET
        interval_km = CASE WHEN l.before ? 'interval_km' THEN (l.before ->> 'interval_km')::integer ELSE t.interval_km END,
        interval_months = CASE WHEN l.before ? 'interval_months' THEN (l.before ->> 'interval_months')::integer ELSE t.interval_months END,
        severe_interval_km = CASE WHEN l.before ? 'severe_interval_km' THEN (l.before ->> 'severe_interval_km')::integer ELSE t.severe_interval_km END,
        severe_interval_months = CASE WHEN l.before ? 'severe_interval_months' THEN (l.before ->> 'severe_interval_months')::integer ELSE t.severe_interval_months END,
        first_interval_km = CASE WHEN l.before ? 'first_interval_km' THEN (l.before ->> 'first_interval_km')::integer ELSE t.first_interval_km END,
        first_interval_months = CASE WHEN l.before ? 'first_interval_months' THEN (l.before ->> 'first_interval_months')::integer ELSE t.first_interval_months END,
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
$fn$;

-- ---------------------------------------------------------------------------------------------------------------
-- G2: versions the book prints that Dominion's car catalogue lacks.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE public.maintenance_manual ADD COLUMN IF NOT EXISTS final_cars_checked_at timestamptz;

-- Japanese books (the catalogue's market) with values set aside as "no car in Dominion's catalogue" that have not
-- been looked at since they were set aside.
CREATE OR REPLACE FUNCTION public.mm_final_car_books_next(p_limit integer DEFAULT 1, p_mode text DEFAULT 'on')
RETURNS TABLE(manual_id uuid, title text, no_car integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT m.id, m.title, count(*)::integer
  FROM public.maintenance_manual m
  JOIN public.maintenance_manual_spec_row s ON s.manual_id = m.id
  WHERE s.status = 'rejected'
    AND s.set_aside_kind = 'no_car'
    AND m.status IN ('waiting_check', 'checked')
    AND upper(COALESCE(m.market, '')) = 'JP'
    AND (m.final_cars_checked_at IS NULL OR s.updated_at > m.final_cars_checked_at)
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = m.id AND j.status IN ('queued', 'reading')
    )
    AND (
      COALESCE(p_mode, 'on') <> 'dry'
      OR NOT EXISTS (SELECT 1 FROM public.mm_final_log l WHERE l.manual_id = m.id AND l.mode = 'dry' AND l.rule = 'car_check')
    )
  GROUP BY m.id, m.title
  ORDER BY m.id
  LIMIT greatest(1, least(COALESCE(p_limit, 1), 10));
$fn$;

CREATE OR REPLACE FUNCTION public.mm_final_car_book_done(p_manual_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  UPDATE public.maintenance_manual SET final_cars_checked_at = now() WHERE id = p_manual_id;
$fn$;

-- The set-aside values a version added from the book is for: back to waiting, so the final checker places them.
CREATE OR REPLACE FUNCTION public.mm_final_reopen_no_car(p_ids uuid[])
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH u AS (
    UPDATE public.maintenance_manual_spec_row s
    SET status = 'draft', set_aside_kind = NULL, reject_reason = NULL, approval_run_id = NULL, final_tries = 0,
        updated_at = now()
    WHERE s.id = ANY (p_ids) AND s.status = 'rejected' AND s.set_aside_kind = 'no_car'
    RETURNING 1
  )
  SELECT count(*)::integer FROM u;
$fn$;

-- Puts one cars run back: each version it added is retired (never deleted: other tables may point at it) and taken off
-- the waiting values it was ticked on.
CREATE OR REPLACE FUNCTION public.mm_final_car_undo(p_run_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  l record;
  v_car uuid;
  v_n integer := 0;
BEGIN
  FOR l IN
    SELECT x.* FROM public.mm_final_log x
    WHERE x.run_id = p_run_id AND x.mode = 'on' AND x.action = 'add_car'
  LOOP
    v_car := NULLIF(l.after ->> 'vehicle_id', '')::uuid;
    CONTINUE WHEN v_car IS NULL;
    UPDATE public.vehicle_catalog
    SET status = 'retired', retired_at = now(),
        status_reason = 'Undone: added from the book by the final check (Plan G2).', updated_at = now()
    WHERE id = v_car AND status IS DISTINCT FROM 'retired';
    UPDATE public.maintenance_manual_spec_row s
    SET version_ids = array_remove(s.version_ids, v_car), updated_at = now()
    WHERE s.manual_id = l.manual_id AND s.status = 'draft' AND v_car = ANY (s.version_ids);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_final_rule_books_next(integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_rule_close(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_rule_fix(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_rule_tried(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_rule_undo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_car_books_next(integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_car_book_done(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_reopen_no_car(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_car_undo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_final_rule_books_next(integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_rule_close(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_rule_fix(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_rule_tried(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_rule_undo(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_car_books_next(integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_car_book_done(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_reopen_no_car(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_car_undo(uuid) TO service_role;
