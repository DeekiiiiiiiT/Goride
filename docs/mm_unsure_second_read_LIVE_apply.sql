-- 6 Dec 2026 — "unsure" values settle themselves with a second read.
--
-- About 1,030 waiting values were marked "uncertain" by the reader that first read the page. Under the owner's rule
-- (the maker's book is the truth; a value waits only when the page may have been read wrong), an unsure reading is a
-- real reason to wait — until a second reader reads the same page. So the minute worker now reads each unsure value's
-- page again with the OTHER reader, a few pages a minute:
--   * the second reader prints the same figure  -> the value is no longer unsure (confidence 'likely') and its book is
--     decided again by the worker's own rule (it then goes live through the usual tests: second read agrees, no clash);
--   * it prints a different figure or nothing   -> the answer is saved on the row (second_read) and the value keeps
--     waiting for a person, who sees both readings.
-- The try is counted BEFORE the page is read (a crashed run still counts), and a value is tried at most 3 times.
-- Nothing here changes the decide rule itself, and nothing reads the whole library at once.

-- ---------------------------------------------------------------------------
-- 1. Tries, counted before the read
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mm_unsure_try (
  spec_row_id uuid PRIMARY KEY REFERENCES public.maintenance_manual_spec_row (id) ON DELETE CASCADE,
  tries integer NOT NULL DEFAULT 0,
  last_try_at timestamptz NOT NULL DEFAULT now(),
  last_note text
);

COMMENT ON TABLE public.mm_unsure_try IS
  '6 Dec: how many times the worker tried the second read of an unsure value (counted before the read). After 3 the value is left for a person.';

ALTER TABLE public.mm_unsure_try ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_unsure_try FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mm_unsure_try TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The next pages to read again (a few at a time, never the library)
-- ---------------------------------------------------------------------------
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
      AND COALESCE(t.tries, 0) < 3
      AND m.status IN ('waiting_check', 'checked')
      -- A book still being read is reached after its pages.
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
  '6 Dec: the next pages whose unsure values have no second read yet (at most 10, normally 2), with how many pages are left.';

REVOKE ALL ON FUNCTION public.mm_unsure_pages(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_unsure_pages(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Count one try of a page's unsure values (before the read)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_unsure_try_add(p_spec_ids uuid[], p_note text DEFAULT NULL)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH up AS (
    INSERT INTO public.mm_unsure_try (spec_row_id, tries, last_try_at, last_note)
    SELECT s.id, 1, now(), p_note
    FROM public.maintenance_manual_spec_row s
    WHERE s.id = ANY (COALESCE(p_spec_ids, ARRAY[]::uuid[]))
    ON CONFLICT (spec_row_id) DO UPDATE
    SET tries = public.mm_unsure_try.tries + 1,
        last_try_at = now(),
        last_note = COALESCE(EXCLUDED.last_note, public.mm_unsure_try.last_note)
    RETURNING 1
  )
  SELECT count(*)::integer FROM up;
$fn$;

COMMENT ON FUNCTION public.mm_unsure_try_add(uuid[], text) IS
  '6 Dec: counts one try of each unsure value of a page BEFORE the page is read, so a run that dies still counts.';

REVOKE ALL ON FUNCTION public.mm_unsure_try_add(uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_unsure_try_add(uuid[], text) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. The second reader printed the same figure: the value is no longer unsure
-- ---------------------------------------------------------------------------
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
      -- Kept on the row so a person can always see that this figure was first read as unsure and a second reader
      -- confirmed it.
      second_read = second_read || jsonb_build_object('confirmed_unsure', true),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft'
    AND confidence = 'uncertain'
  RETURNING manual_id INTO v_manual;

  IF v_manual IS NULL THEN
    RETURN false;
  END IF;

  -- The book is decided again by the worker's own rule (it picks marked books itself, a few a minute).
  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  VALUES (v_manual, clock_timestamp(), 'a second reader confirmed an unsure value; decide the book again')
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) IS
  '6 Dec: a second reader printed the same figure for an unsure value: saves the agreeing second read, marks the value likely (second_read.confirmed_unsure = true) and asks for its book to be decided again.';

REVOKE ALL ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) TO service_role;

-- Logbook line (paste only, never in the committed migration file).
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206115357', 'mm_unsure_second_read') ON CONFLICT (version) DO NOTHING;
