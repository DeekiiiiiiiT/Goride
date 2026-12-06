-- Batch C4 T/M (applied by Claude on the owner's word, 6 Dec). Paste copy kept for the record.
-- 6 Dec 2026 — Batch C4 (T/M): a cut-off gearbox word is read again, never guessed.
--
-- The first reader sometimes writes "T/M" or "T車" for the book's A/T車 / M/T車 (Pixis Van 2012 / 2015 / 2011 p.258,
-- 264: 9 coolant values). The rule cannot tell which gearbox that is, so the value waited for the owner.
--   1. private.mm_cut_gearbox(text): true when the words hold a cut-off gearbox word. Same as CUT_GEARBOX in
--      supabase/functions/_fleet-server/maintenance_manual_unsure.ts.
--   2. public.mm_unsure_pages also lists those values (once: not after their words were fixed, at most 3 tries).
--   3. public.mm_spec_words_fix(spec, reader, words): the second reader printed the same figure for the same item with
--      the gearbox in full; the value takes those words (the old ones are kept in second_read) and its book is placed
--      again. Refused unless the value's own words are cut off and the new ones are not.

CREATE OR REPLACE FUNCTION private.mm_cut_gearbox(p_words text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT COALESCE(p_words, '') ~* '(^|[^A-Za-zＡ-Ｚａ-ｚ/／])T\s*[/／]\s*M([^A-Za-z]|$)'
      OR COALESCE(p_words, '') ~ '(^|[^AMＡＭ/／])T車';
$function$;

CREATE OR REPLACE FUNCTION public.mm_unsure_pages(p_limit integer DEFAULT 2)
 RETURNS TABLE(manual_id uuid, evidence_page integer, spec_ids uuid[], pages_left bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH due AS (
    SELECT s.manual_id,
           s.evidence_page,
           array_agg(s.id ORDER BY s.id) AS ids
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id
    LEFT JOIN public.mm_unsure_try t ON t.spec_row_id = s.id
    WHERE s.status = 'draft'
      AND s.evidence_page IS NOT NULL
      AND COALESCE(t.tries, 0) < 3
      AND m.status IN ('waiting_check', 'checked')
      AND (
        (s.confidence = 'uncertain'
         AND s.second_read IS NULL
         AND s.draft_note LIKE '%The page was hard to read - check this value.%')
        -- Batch C4 (T/M): a cut-off gearbox word on a value no car holds yet, until its words are fixed.
        OR (s.set_aside_kind IS NULL
            AND COALESCE(cardinality(s.version_ids), 0) = 0
            AND private.mm_cut_gearbox(s.applies_to)
            AND NOT COALESCE(s.second_read ? 'words_fixed', false))
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_page_job j
        WHERE j.manual_id = s.manual_id AND j.status IN ('queued', 'reading')
      )
    GROUP BY s.manual_id, s.evidence_page
  )
  SELECT d.manual_id, d.evidence_page, d.ids, (SELECT count(*) FROM due)
  FROM due d
  ORDER BY d.manual_id, d.evidence_page
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 2), 10));
$function$;

CREATE OR REPLACE FUNCTION public.mm_spec_words_fix(p_spec_id uuid, p_reader text, p_applies_to text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_words text := left(btrim(COALESCE(p_applies_to, '')), 200);
  v_manual uuid;
BEGIN
  IF v_words = '' OR private.mm_cut_gearbox(v_words) THEN
    RETURN false;
  END IF;
  UPDATE public.maintenance_manual_spec_row s
  SET second_read = COALESCE(s.second_read, '{}'::jsonb) || jsonb_build_object(
        'words_fixed', true, 'words_was', s.applies_to, 'words_reader', p_reader, 'words_at', now()),
      applies_to = v_words,
      confidence = 'likely',
      draft_note = NULL,
      updated_at = now()
  WHERE s.id = p_spec_id
    AND s.status = 'draft'
    AND COALESCE(cardinality(s.version_ids), 0) = 0
    AND private.mm_cut_gearbox(s.applies_to)
  RETURNING s.manual_id INTO v_manual;
  IF v_manual IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO public.mm_replace_book_todo (manual_id, wanted_at, reason)
  VALUES (v_manual, clock_timestamp(), 'a second reader printed the full gearbox word')
  ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason, tries = 0;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION private.mm_cut_gearbox(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_spec_words_fix(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_spec_words_fix(uuid, text, text) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206180248', 'mm_cut_gearbox_words') ON CONFLICT (version) DO NOTHING;
