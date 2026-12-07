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
