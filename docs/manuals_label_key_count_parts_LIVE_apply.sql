-- 7 Dec 2026 (round 2): private.mm_label_key, the SQL twin of specLabelKey
-- (supabase/functions/_fleet-server/maintenance_manual_item.ts), counts a word once per part of the label but again
-- when another part prints it again. "With heater, cold-climate vehicle with power heater" (heater ×2) and "Cold-climate
-- vehicle with power heater" (heater ×1) are two printed options: the Coaster coolant table prints 23 L and 22 L under them.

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
  v_own text[];
  v_words text[] := ARRAY[]::text[];
BEGIN
  v_text := regexp_replace(
              regexp_replace(lower(normalize(COALESCE(p_label, ''), NFKC)), '交換時|ドレン|補充時', ' drain ', 'g'),
              '\mat\s+change\M', ' drain ', 'g');
  FOR v_part IN SELECT p FROM regexp_split_to_table(v_text, '[,;:()\[\]、，]+') AS p LOOP
    v_neg := false;
    v_own := ARRAY[]::text[];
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
      v_word := CASE WHEN v_neg THEN '!' ELSE '' END || v_word;
      IF NOT v_word = ANY (v_own) THEN
        v_own := v_own || v_word;
      END IF;
    END LOOP;
    v_words := v_words || v_own;
  END LOOP;
  RETURN NULLIF((SELECT string_agg(x, ' ' ORDER BY x COLLATE "C") FROM unnest(v_words) x), '');
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_label_key(text) FROM PUBLIC;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207124814', 'mm_label_key_count_parts') ON CONFLICT (version) DO NOTHING;
