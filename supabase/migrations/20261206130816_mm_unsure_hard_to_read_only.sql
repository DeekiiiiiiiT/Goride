-- 6 Dec 2026 — Batch A step A5: the unsure pass reads only pages that were genuinely hard to read.
--
-- Review Round 2 (docs/manuals-car-matching-second-opinion.md): of 940 'uncertain' waiting values only 32 were unsure
-- because the reader found the page hard to read; the rest were unsure because Roam could not place them (no car),
-- which a second read can never fix. And a confirmed value kept its "hard to read" sentence, which the decide step
-- (ok_note) treats as a reason to wait, so a confirmation could never go live.
-- Now:
--   * mm_unsure_pages picks only values whose note says the page was hard to read;
--   * mm_unsure_confirm also removes that sentence, so the decide step can put the value live through its usual tests
--     (it still needs a car, no clash, and every other gate).

CREATE OR REPLACE FUNCTION public.mm_unsure_pages(p_limit integer DEFAULT 2)
RETURNS TABLE(manual_id uuid, evidence_page integer, spec_ids uuid[], pages_left bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH due AS (
    SELECT s.manual_id,
           s.evidence_page,
           array_agg(s.id ORDER BY s.id) AS ids
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id
    LEFT JOIN public.mm_unsure_try t ON t.spec_row_id = s.id
    WHERE s.status = 'draft'
      AND s.confidence = 'uncertain'
      AND s.second_read IS NULL
      AND s.evidence_page IS NOT NULL
      -- 6 Dec A5: only a page the reader itself found hard to read.
      AND s.draft_note LIKE '%The page was hard to read - check this value.%'
      AND COALESCE(t.tries, 0) < 3
      AND m.status IN ('waiting_check', 'checked')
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
$fn$;

COMMENT ON FUNCTION public.mm_unsure_pages(integer) IS
  '6 Dec A5: the next pages whose values the reader found hard to read and that have no second read yet (at most 10, normally 2), with how many pages are left.';

-- The pause of 6 Dec (EXECUTE revoked from service_role) is kept: CREATE OR REPLACE keeps the grants as they are.
REVOKE ALL ON FUNCTION public.mm_unsure_pages(integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mm_unsure_confirm(
  p_spec_id uuid,
  p_reader text,
  p_value text,
  p_unit text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_manual uuid;
BEGIN
  -- Only a value that is still waiting AND still unsure is touched; a second call changes nothing.
  PERFORM 1
  FROM public.maintenance_manual_spec_row
  WHERE id = p_spec_id AND status = 'draft' AND confidence = 'uncertain'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The agreeing answer is saved exactly as any second read is (same function, same checks).
  PERFORM public.mm_second_read_save(p_spec_id, p_reader, p_value, p_unit, true);

  UPDATE public.maintenance_manual_spec_row
  SET confidence = 'likely',
      second_read = second_read || jsonb_build_object('confirmed_unsure', true),
      -- 6 Dec A5: the page is no longer in doubt, so its "hard to read" sentence goes (every other sentence stays).
      draft_note = NULLIF(
        btrim(regexp_replace(replace(COALESCE(draft_note, ''), 'The page was hard to read - check this value.', ''), '\s{2,}', ' ', 'g')),
        ''
      ),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft'
    AND confidence = 'uncertain'
  RETURNING manual_id INTO v_manual;

  IF v_manual IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  VALUES (v_manual, clock_timestamp(), 'a second reader confirmed an unsure value; decide the book again')
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) IS
  '6 Dec A5: a second reader printed the same figure for a hard-to-read value: saves the agreeing second read, marks the value likely, removes the "hard to read" sentence and asks for its book to be decided again.';

REVOKE ALL ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) TO service_role;
