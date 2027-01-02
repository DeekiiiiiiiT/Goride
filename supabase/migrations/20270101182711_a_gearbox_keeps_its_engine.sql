-- A gearbox or drive the book prints for another engine never makes a car.
--
-- The Acura Integra book prints "1.5 L engine model, CVT" on one line and a bare "CVT" on the next. Dominion has the
-- 2.0 L Integra only, so the bare word added a "2.0 L CVT" Integra, a car nobody built. The book's own lines name the
-- engine that gearbox goes with; when none of the book's cars has that engine, the word proves no car and waits.

CREATE OR REPLACE FUNCTION private.mm_word_is_other_engines(p_manual_id uuid, p_token text, p_cars uuid[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH printed AS (
    -- Every size in the words ("1.5L/2.0L CVT"), in litres or in cc.
    SELECT DISTINCT CASE WHEN z.size[1] IS NOT NULL THEN z.size[1]::numeric
                         ELSE round(replace(z.size[2], ',', '')::numeric / 1000, 1) END AS litres
    FROM public.maintenance_manual_spec_row s
    CROSS JOIN LATERAL regexp_matches(normalize(s.applies_to, NFKC),
      '(?<![0-9.,])(?:([0-9]\.[0-9]) *(?:L|l|リッター|リットル)|([0-9],?[0-9]{3}|[0-9]{3}) *(?:cc|CC|cm3))', 'g') AS z(size)
    WHERE s.manual_id = p_manual_id
      AND s.applies_to ~ '[0-9０-９]'
      -- "CVT, except 1.5 L engine model" names the engine it is NOT for.
      AND s.applies_to !~* 'except|excluding|other than|without|除く|以外'
      AND p_token = ANY (string_to_array(private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value), '+'))
  ), ours AS (
    SELECT round(COALESCE(NULLIF(vc.engine_displacement_cc, 0) / 1000.0, vc.engine_displacement_l)::numeric, 1) AS litres
    FROM public.vehicle_catalog vc WHERE vc.id = ANY (p_cars)
  )
  -- A car with no size on record may be the one: nothing is proved against it.
  SELECT EXISTS (SELECT 1 FROM printed WHERE litres IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM ours WHERE ours.litres IS NULL OR ours.litres IN (SELECT p.litres FROM printed p WHERE p.litres IS NOT NULL));
$function$;
REVOKE ALL ON FUNCTION private.mm_word_is_other_engines(uuid, text, uuid[]) FROM PUBLIC, anon, authenticated;

DO $patch$
DECLARE
  v_fn regprocedure := 'public.mm_add_missing_cars_from_book(uuid, uuid, integer)'::regprocedure;
  v_def text := replace(pg_get_functiondef(v_fn), E'\r', '');
  v_old text := replace($old$      IF v_over IS NOT NULL AND v_tok IN ('drive_4wd', 'drive_2wd', 'gearbox_manual', 'gearbox_automatic') THEN
        IF v_ver_engine IS NOT NULL THEN$old$, E'\r', '');
  v_new text := replace($new$      -- The book prints this gearbox or drive with an engine size none of its cars has: it is that other engine's.
      CONTINUE WHEN v_over IS NOT NULL AND v_ver_engine IS NULL
                AND v_tok IN ('drive_4wd', 'drive_2wd', 'gearbox_manual', 'gearbox_automatic')
                AND private.mm_word_is_other_engines(p_manual_id, v_tok, v_templates);

      IF v_over IS NOT NULL AND v_tok IN ('drive_4wd', 'drive_2wd', 'gearbox_manual', 'gearbox_automatic') THEN
        IF v_ver_engine IS NOT NULL THEN$new$, E'\r', '');
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) THEN
    RAISE EXCEPTION 'the line to change in % is not there exactly once', v_fn;
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;
