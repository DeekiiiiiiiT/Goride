-- Batch C4 (paste after the C1, C2 and C3 files, all of it, once).
-- Oil grade 0W-8 is read as a grade; headlamp H11 + HB3 pairs become low and high beam.

-- 6 Dec 2026 — Batch C4: reading slips the owner was asked about.
--
-- An oil grade with a one-digit second number ("0W-8", Aqua / Crown / Crown Estate) was not read as a grade, so
-- "0W-8" and "JASO GLV-1 0W-8" counted as two different oils for one car. private.mm_spec_value_core now reads 1–2
-- digits, the same change as specValueCore in packages/vehicle-catalog-core/src/manualPlacement.ts.
--
-- Like 20261206132216, this takes the function's CURRENT definition, swaps the grade pattern (it appears twice), checks
-- both landed, and saves it. Grants are unchanged.
DO $mig$
DECLARE
  v_old constant text := $q$'(\d{1,2})\s*w\s*-\s*(\d{2})'$q$;
  v_new constant text := $q$'(\d{1,2})\s*w\s*-\s*(\d{1,2})(?![0-9])'$q$;
  v_def text;
BEGIN
  v_def := pg_get_functiondef('private.mm_spec_value_core(text)'::regprocedure);
  IF position($q$(\d{1,2})(?![0-9])$q$ IN v_def) > 0 THEN
    RAISE NOTICE 'mm_spec_value_core already reads one-digit grades';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 THEN
    RAISE EXCEPTION 'mm_spec_value_core: the grade pattern was not found exactly twice';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$mig$;

-- Headlamps the book printed twice with no beam word, once with a low-beam bulb (H11 / HB4 / 9006 / H7) and once with
-- a high-beam bulb (HB3 / 9005 / H9) on the SAME page: each waiting row gets its beam in its lamp words, so it is filed
-- as its own lamp. Only waiting rows; a page with only one of the two is left as printed.
WITH w AS (
  SELECT s.id, s.manual_id, s.evidence_page, s.key,
         upper(regexp_replace(COALESCE(s.value ->> 'bulb_ref', ''), '[^A-Za-z0-9]', '', 'g')) AS ref
  FROM public.maintenance_manual_spec_row s
  WHERE s.status = 'draft'
    AND s.kind = 'bulb'
    AND COALESCE(cardinality(s.version_ids), 0) = 0
    AND s.set_aside_kind IS NULL
    AND s.draft_note LIKE '%Choose the right one.%'
    AND private.mm_bulb_position_for(s.key, s.applies_to) = 'headlamp_low_high'
), b AS (
  SELECT w.*, CASE WHEN ref IN ('H11', 'HB4', '9006', 'H7') THEN 'low' WHEN ref IN ('HB3', '9005', 'H9') THEN 'high' END AS beam
  FROM w
), pages AS (
  SELECT manual_id, evidence_page FROM b GROUP BY 1, 2
  HAVING bool_or(beam = 'low') AND bool_or(beam = 'high')
), fixed AS (
  UPDATE public.maintenance_manual_spec_row s
  SET key = s.key || ', ' || b.beam || ' beam',
      draft_note = NULL,
      updated_at = now()
  FROM b JOIN pages p USING (manual_id, evidence_page)
  WHERE s.id = b.id AND b.beam IS NOT NULL
  RETURNING s.manual_id
)
INSERT INTO public.mm_replace_book_todo (manual_id, wanted_at, reason)
SELECT DISTINCT ON (manual_id) manual_id, clock_timestamp(), 'Batch C4: headlamp low / high beam read from the bulbs'
FROM fixed
ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason, tries = 0;

-- The books with waiting oil grades are placed again with the new grade reading (and the brand-only / no-figure rule).
INSERT INTO public.mm_replace_book_todo (manual_id, wanted_at, reason)
SELECT DISTINCT ON (s.manual_id) s.manual_id, clock_timestamp(), 'Batch C4: oil grades and lines with no figure'
FROM public.maintenance_manual_spec_row s
WHERE s.status = 'draft'
  AND COALESCE(cardinality(s.version_ids), 0) = 0
  AND s.set_aside_kind IS NULL
  AND s.draft_note LIKE '%Choose the right one.%'
ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason, tries = 0;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206173415', 'mm_reading_slips') ON CONFLICT (version) DO NOTHING;
