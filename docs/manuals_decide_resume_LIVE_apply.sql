-- 7 Dec 2026: the worker's self-decide was stuck on ONE book for 10+ hours (HiAce 2018, 18:31 UTC 6 Dec onward).
--
-- private.mm_decide_apply_book stops at 20 s into the statement and returns truncated = true, so the caller does not
-- record the book and tries it again next minute. Every call started the book from its FIRST waiting value again. When
-- none of the values it reached were approved (nothing leaves the draft list), the next call reached the same values,
-- stopped at the same place, and the book never finished. The whole decide queue (189 books) waited behind it.
--
-- Fix: a book that is stopped part way keeps a resume point (the last value it decided, and the second reads it already
-- counted). The next call carries on after that value and skips the Step B / Step C car passes, which the first call of
-- the pass already ran. When the pass reaches the end of the book the resume point is removed and the book is finished
-- as before, with the second-read count of the whole pass. A resume point older than an hour is ignored (the book is
-- decided from the start again), so a book changed in the meantime is never half-skipped for long.

CREATE TABLE IF NOT EXISTS private.mm_decide_book_cursor (
  manual_id uuid PRIMARY KEY REFERENCES public.maintenance_manual(id) ON DELETE CASCADE,
  after_id uuid NOT NULL,
  needed integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE private.mm_decide_book_cursor IS
  'Where a book''s decide stopped (20 s cut or row cap): the next call carries on after after_id. Removed when the pass finishes the book.';

REVOKE ALL ON private.mm_decide_book_cursor FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(p_run_id uuid, p_manual_id uuid, p_max_rows integer DEFAULT 500, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(approved integer, waited integer, second_reads_needed integer, truncated boolean, set_aside integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_row record;
  v_approval record;
  v_ids uuid[];
  v_title text;
  v_reason text;
  v_ok boolean;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_set_aside integer := 0;
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
  v_cut boolean := false;
  -- 7 Dec: the resume point of a book an earlier call stopped inside.
  v_after uuid;
  v_needed_before integer := 0;
  v_last uuid;
BEGIN
  SELECT c.after_id, c.needed INTO v_after, v_needed_before
  FROM private.mm_decide_book_cursor c
  WHERE c.manual_id = p_manual_id
    AND c.updated_at > now() - interval '1 hour';
  v_needed_before := COALESCE(v_needed_before, 0);

  -- The car passes run once per pass: the call that starts the book. A call that carries on skips them.
  IF v_after IS NULL THEN
    -- Step B (W-03, W-02, W-15). Cars first, then the words: a car the book proves a blank field for (its own 型式 row),
    -- the versions the book prints and the catalogue lacks, and the cars a value claims that the book does not cover.
    BEGIN
      PERFORM public.mm_fill_car_fields_from_book(p_manual_id, p_actor);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Step B car fields pass failed for book %: %', p_manual_id, SQLERRM;
    END;
    BEGIN
      PERFORM public.mm_add_missing_cars_from_book(p_manual_id, p_actor);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Step B missing cars pass failed for book %: %', p_manual_id, SQLERRM;
    END;
    BEGIN
      PERFORM private.mm_untick_uncovered_cars(p_manual_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Step B untick pass failed for book %: %', p_manual_id, SQLERRM;
    END;
    -- Step C (W-07 / W-10): a figure the page filed under the wrong item (power steering, the rear-motor transaxle, a
    -- front / rear washer tank) is re-keyed first, so this decide places it under its own item. A few books a call is the
    -- walk's own pace; the one-time pass over the library is public.mm_rekey_wrong_item_rows_books.
    BEGIN
      PERFORM public.mm_rekey_wrong_item_rows(p_manual_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Step C re-key pass failed for book %: %', p_manual_id, SQLERRM;
    END;
  END IF;

  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside, c.set_aside_kind, c.newer_edition_car_ids
    FROM public.mm_decide_classify(p_manual_id, NULL, v_after, v_limit) c
    ORDER BY c.spec_row_id
  LOOP
    -- R3-11: stop at 20 s into the statement (limit 30 s) after at least one value; the caller carries on with this
    -- book next time, AFTER the last value decided here (7 Dec resume point), so the book always moves forward.
    IF v_seen > 0 AND clock_timestamp() - now() > interval '20 seconds' THEN
      v_cut := true;
      EXIT;
    END IF;
    v_seen := v_seen + 1;
    v_last := v_row.spec_row_id;

    -- Step 5c item 3: the cars a newer edition decides for are kept on the row as evidence, never written. Written
    -- only when it changes, so a book of 500 waiting values costs no more than before.
    UPDATE public.maintenance_manual_spec_row s
    SET newer_edition_car_ids = v_row.newer_edition_car_ids,
        updated_at = now()
    WHERE s.id = v_row.spec_row_id
      AND s.status = 'draft'
      AND s.newer_edition_car_ids IS DISTINCT FROM v_row.newer_edition_car_ids;

    -- Step 5c item 2: the mark follows the facts. When nothing sets this value aside any more (the newer value was
    -- rejected, undone, or now agrees) the mark is cleared — whatever the verdict below is. Only a draft is touched,
    -- and only when a mark is really there, so a book of 500 waiting values costs no more than before.
    IF v_row.set_aside_kind IS NULL THEN
      UPDATE public.maintenance_manual_spec_row s
      SET set_aside_kind = NULL,
          updated_at = now()
      WHERE s.id = v_row.spec_row_id
        AND s.status = 'draft'
        AND s.set_aside_kind IN ('newer_edition', 'duplicate');
    END IF;

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

      -- Step 5c item 3: only the cars this value is still decided on are offered to the one writer.
      IF COALESCE(cardinality(v_row.newer_edition_car_ids), 0) > 0 THEN
        SELECT array_agg(c ORDER BY c) INTO v_ids
        FROM unnest(v_ids) AS c
        WHERE NOT (c = ANY (v_row.newer_edition_car_ids));
      END IF;

      IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
        v_waited := v_waited + 1;
        CONTINUE;
      END IF;

      IF v_row.test = 'second_book' THEN
        SELECT o.title INTO v_title
        FROM public.mm_decide_other_book(ARRAY[v_row.spec_row_id]) o
        LIMIT 1;
        v_reason := 'second book ' || COALESCE(v_title, 'another book');
      ELSIF v_row.test = 'catalogue' THEN
        v_reason := 'catalogue already holds it';
      ELSIF v_row.test = 'third_read' THEN
        -- Step D (D-3): the third read of the page printed this row's own value, so two of three reads agree.
        v_reason := 'third read';
      ELSE
        -- Step 4e: the other reader read the same page the same way. (Was "range + second read": the range no
        -- longer takes part.)
        v_reason := 'second read';
      END IF;

      v_ok := false;
      FOR v_approval IN
        SELECT * FROM public.maintenance_manual_spec_approve(
          v_row.spec_row_id, v_ids, p_actor, v_reason, p_run_id
        )
      LOOP
        IF v_approval.refused_reason IS NULL THEN v_ok := true; END IF;
      END LOOP;

      IF v_ok THEN v_approved := v_approved + 1; ELSE v_waited := v_waited + 1; END IF;

    ELSIF v_row.verdict IN ('second_read', 'third_read') THEN
      -- Step D (D-3): a value whose third read is still owed is the same kind of wait as a second read, and both go
      -- through the same paced "Do the second reads" path and its spend guards.
      v_needed := v_needed + 1;
    ELSE
      -- Step 5c item 1: a value set aside is decided, not waiting: it is counted on its own line by the screens and
      -- never in "wait". G8-3 (an older edition) and 5b item 2 (the same lamp printed twice) are the two kinds.
      IF COALESCE(v_row.set_aside, false) THEN
        v_set_aside := v_set_aside + 1;
      ELSE
        v_waited := v_waited + 1;
      END IF;

      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.set_aside_kind = 'newer_edition' THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      ELSIF v_row.set_aside_kind = 'duplicate' THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'duplicate',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'duplicate';
      END IF;
    END IF;
  END LOOP;

  IF v_cut OR v_seen >= v_limit THEN
    -- 7 Dec: stopped inside the book. Keep where it stopped and the second reads counted so far; the next call carries on.
    INSERT INTO private.mm_decide_book_cursor (manual_id, after_id, needed, updated_at)
    VALUES (p_manual_id, v_last, v_needed_before + v_needed, now())
    ON CONFLICT (manual_id) DO UPDATE
    SET after_id = EXCLUDED.after_id,
        needed = EXCLUDED.needed,
        updated_at = EXCLUDED.updated_at;
  ELSE
    -- The pass reached the end of the book: the second reads of the WHOLE pass count, and the resume point goes.
    v_needed := v_needed + v_needed_before;
    DELETE FROM private.mm_decide_book_cursor c WHERE c.manual_id = p_manual_id;

    -- Step 4e: this is the one place a book is decided, so it is also the one place that remembers which books still
    -- hold a value waiting for its second read. The walk, the worker and the "Do the second reads" button all read that
    -- list, so about 500 stored values stop being invisible. A truncated book is left as it is: this call did not see
    -- all of it.
    IF v_needed > 0 THEN
      INSERT INTO public.mm_second_read_book (manual_id, needed, decided_at, updated_at)
      VALUES (p_manual_id, v_needed, now(), now())
      ON CONFLICT (manual_id) DO UPDATE
      SET needed = EXCLUDED.needed,
          decided_at = EXCLUDED.decided_at,
          updated_at = EXCLUDED.updated_at;
    ELSE
      DELETE FROM public.mm_second_read_book q WHERE q.manual_id = p_manual_id;
    END IF;

    -- Step 5c item 1: set-aside values are not waiting, so a book whose only drafts are set aside is checked, and a
    -- book whose mark was just cleared comes back in front of a person.
    PERFORM private.mm_book_status_refresh(p_manual_id);
  END IF;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := v_cut OR (v_seen >= v_limit);
  set_aside := v_set_aside;
  RETURN NEXT;
END;
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207051256', 'mm_decide_resume_book') ON CONFLICT (version) DO NOTHING;
