-- Batch C3 (paste after the C1 and C2 files, all of it, once).
-- A figure with two option words becomes one labelled option instead of waiting.

-- 6 Dec 2026 — Batch C3: the book's words always travel with the figure.
--
-- A figure whose remark names TWO option words ("Super long frame, without rear heater, cold-climate vehicle with power
-- heater") used to return '?cold_climate+rear_heater': the value waited for the owner. The book printed the words, so
-- the figure is ONE option the page prints by name: `printed_option`, labelled with the book's own words
-- (private.mm_spec_label_for already labels a printed_option with the remark), on the cars the rest of the remark places.
-- Same change as packages/vehicle-catalog-core/src/specCondition.ts `conditionOf`.
--
-- Like 20261206132216, this takes the function's CURRENT definition, swaps one line, checks it landed exactly once.
DO $mig$
DECLARE
  v_old constant text := $q$RETURN '?' || array_to_string(ARRAY(SELECT ltrim(x, '!') FROM unnest(v_options) AS x), '+');$q$;
  v_new constant text := $q$-- Batch C3: two option words are ONE option the page prints by name, labelled with its words.
    v_options := ARRAY['printed_option'];$q$;
  v_def text;
BEGIN
  v_def := pg_get_functiondef('private.mm_spec_condition_for(text,text,text)'::regprocedure);
  IF position('Batch C3: two option words' IN v_def) > 0 THEN
    RAISE NOTICE 'mm_spec_condition_for already has the Batch C3 rule';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'mm_spec_condition_for: the two-option-words line was not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$mig$;

-- The books holding such waiting values are decided again by the worker (one book a minute).
INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
SELECT DISTINCT ON (s.manual_id) s.manual_id, clock_timestamp(), 'Batch C3: two option words are one labelled option now'
FROM public.maintenance_manual_spec_row s
WHERE s.status = 'draft'
  AND COALESCE(cardinality(s.version_ids), 0) = 0
  AND s.set_aside_kind IS NULL
  AND (s.draft_note LIKE '%Choose the right one.%' OR s.draft_note LIKE '%Choose the cars.%')
  AND s.applies_to IS NOT NULL
  AND private.mm_spec_condition_for(s.kind, s.key, s.applies_to) LIKE '%printed_option%'
ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206172950', 'mm_two_option_words_printed') ON CONFLICT (version) DO NOTHING;
