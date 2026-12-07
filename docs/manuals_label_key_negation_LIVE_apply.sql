-- 7 Dec 2026: private.mm_label_key, the SQL twin of specLabelKey (supabase/functions/_fleet-server/maintenance_manual_item.ts),
-- keeps what a "without / except / no / not / non" turns around.
--
-- Before, the key was the label's words de-duplicated and sorted with "with" dropped and the negation word kept once.
-- "Long frame, with heater, cold-climate vehicle without power heater" and "Long frame, without heater, cold-climate
-- vehicle with power heater" were one key, so the placement step called the Coaster cold-climate coolant table (and
-- every table like it) "two figures for one car" and the values waited for the owner.
--
-- Now a word after a negation word, inside the same part of the label (parts end at , ; : and brackets), is kept as
-- "!word". "4WD, wide body" still equals "Wide-body 4WD"; "with heater" and "without heater" differ.

CREATE OR REPLACE FUNCTION private.mm_label_key(p_label text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path TO ''
AS $fn$
DECLARE
  v_text text;
  v_part text;
  v_word text;
  v_neg boolean;
  v_words text[] := ARRAY[]::text[];
BEGIN
  v_text := regexp_replace(
              regexp_replace(lower(normalize(COALESCE(p_label, ''), NFKC)), '交換時|ドレン|補充時', ' drain ', 'g'),
              '\mat\s+change\M', ' drain ', 'g');
  FOR v_part IN SELECT p FROM regexp_split_to_table(v_text, '[,;:()\[\]、，]+') AS p LOOP
    v_neg := false;
    FOR v_word IN SELECT w FROM regexp_split_to_table(v_part, '[^[:alnum:]]+') AS w LOOP
      CONTINUE WHEN v_word = '';
      IF v_word IN ('without', 'except', 'no', 'not', 'non') THEN
        v_neg := true;
        CONTINUE;
      END IF;
      IF v_word IN ('drain', 'drained', 'drainage', 'refill') THEN
        v_word := 'drain';
      END IF;
      CONTINUE WHEN v_word IN ('with', 'the', 'a', 'an', 'vehicle', 'vehicles', 'specification', 'specifications', 'model', 'models');
      v_words := v_words || (CASE WHEN v_neg THEN '!' ELSE '' END || v_word);
    END LOOP;
  END LOOP;
  RETURN NULLIF((SELECT string_agg(d.w, ' ' ORDER BY d.w COLLATE "C") FROM (SELECT DISTINCT x AS w FROM unnest(v_words) x) d), '');
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_label_key(text) FROM PUBLIC;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207054552', 'mm_label_key_negation') ON CONFLICT (version) DO NOTHING;

-- After the worker + fleet-ops deploy: every book with a two-figure wait is placed again with the new key.
INSERT INTO public.mm_replace_book_todo (manual_id, wanted_at, reason)
SELECT DISTINCT ON (s.manual_id) s.manual_id, clock_timestamp(), '7 Dec: label key keeps "without": two-figure waits placed again'
FROM public.maintenance_manual_spec_row s
WHERE s.status = 'draft' AND COALESCE(cardinality(s.version_ids), 0) = 0 AND s.set_aside_kind IS NULL
  AND (s.draft_note LIKE '%Choose the right one.%' OR s.draft_note LIKE '%Choose the cars.%')
ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason, tries = 0;
