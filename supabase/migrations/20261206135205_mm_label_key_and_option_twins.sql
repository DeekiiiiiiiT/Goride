-- 6 Dec 2026 — Batch B step B1.
--
-- 1. private.mm_label_key(text): the SQL twin of specLabelKey (supabase/functions/_fleet-server/maintenance_manual_item.ts).
--    One printed option's identity, for COMPARING only: NFKC, lower case, the drain words (交換時 / ドレン / 補充時 /
--    "at change" / drained / drainage / refill) are one word, filler words dropped, words de-duplicated and sorted.
--    Letters of every script are kept, so a Japanese label never becomes empty.
-- 2. mm_health gets two lines: option pairs on one car that differ only by spelling ('option_spelling_twins'), and a
--    figure held twice on one car, once with no words and once with the book's words ('option_bare_twins'). Both
--    should stay 0; the decide step is NOT rewritten for a problem with no live cases.
-- 3. private.mm_removed_option keeps a copy of any option row removed by hand, so it can be put back.
--
-- mm_health is changed from its LIVE definition: one line is added after 'car_match_stalled', checked to land once.

CREATE OR REPLACE FUNCTION private.mm_label_key(p_label text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path TO ''
AS $fn$
  SELECT NULLIF(string_agg(x.w, ' ' ORDER BY x.w COLLATE "C"), '')
  FROM (
    SELECT DISTINCT CASE WHEN t.w IN ('drain', 'drained', 'drainage', 'refill') THEN 'drain' ELSE t.w END AS w
    FROM regexp_split_to_table(
           regexp_replace(
             regexp_replace(lower(normalize(COALESCE(p_label, ''), NFKC)), '交換時|ドレン|補充時', ' drain ', 'g'),
             '\mat\s+change\M', ' drain ', 'g'),
           '[^[:alnum:]]+') AS t(w)
    WHERE t.w <> ''
  ) x
  WHERE x.w NOT IN ('with', 'the', 'a', 'an', 'vehicle', 'vehicles', 'specification', 'specifications', 'model', 'models');
$fn$;

REVOKE ALL ON FUNCTION private.mm_label_key(text) FROM PUBLIC;

CREATE TABLE IF NOT EXISTS private.mm_removed_option (
  id uuid PRIMARY KEY,
  removed_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  row_data jsonb NOT NULL
);
REVOKE ALL ON TABLE private.mm_removed_option FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE
  v_old constant text := $q$'car_match_stalled', COALESCE((SELECT s.n FROM stalled s), 0),$q$;
  v_new constant text := $q$'car_match_stalled', COALESCE((SELECT s.n FROM stalled s), 0),
    'option_spelling_twins', (
      SELECT count(*) FROM (
        SELECT 1
        FROM public.catalog_spec_value_option o
        WHERE COALESCE(btrim(o.label), '') <> ''
        GROUP BY o.vehicle_catalog_id, o.spec_key, o.condition_code, private.mm_label_key(o.label)
        HAVING count(*) > 1
      ) t),
    'option_bare_twins', (
      SELECT count(*)
      FROM public.catalog_spec_value_option b
      WHERE COALESCE(btrim(b.label), '') = ''
        AND EXISTS (
          SELECT 1 FROM public.catalog_spec_value_option l
          WHERE l.vehicle_catalog_id = b.vehicle_catalog_id AND l.spec_key = b.spec_key
            AND l.condition_code IS NOT DISTINCT FROM b.condition_code
            AND lower(btrim(l.value)) = lower(btrim(b.value))
            AND COALESCE(btrim(l.label), '') <> '' AND l.id <> b.id)),$q$;
  v_def text;
BEGIN
  v_def := pg_get_functiondef('public.mm_health()'::regprocedure);
  IF position('option_bare_twins' IN v_def) > 0 THEN
    RAISE NOTICE 'mm_health already has the option twin lines';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'mm_health: the car_match_stalled line was not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$mig$;
