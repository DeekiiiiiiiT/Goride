-- Batch B (B2 + B3) — paste into the Supabase SQL editor. Run 6 Dec 2026 by Claude.

-- 6 Dec 2026 — Batch B step B3: a load class or a tyre size is never an engine code.
--
-- `100kg or more load` and `185/55R16` (split at the slash into `55R16`) were read as engine codes, so ~29 waiting
-- values asked for a "100KG" / "55R16" car the catalogue can never have. The placement rule (TypeScript,
-- packages/vehicle-catalog-core/src/manualPlacement.ts `NOT_ENGINE_SIZE`) no longer reads them as engines; this is the
-- same change in its SQL twin, private.mm_spec_condition_for(text, text, text), so the decide step agrees.
--
-- The function is ~11 KB. Rather than retype it, this takes its CURRENT definition, adds one condition after the
-- seat/door/speed line, checks the change landed exactly once, and saves it. Grants are unchanged (CREATE OR REPLACE).
DO $mig$
DECLARE
  v_old constant text := $q$AND v_clean !~* '^[0-9]+[- ]?(speed|seater|seat|door|doors|wd|person|persons|passenger|passengers)$'$q$;
  v_new constant text := $q$AND v_clean !~* '^[0-9]+[- ]?(speed|seater|seat|door|doors|wd|person|persons|passenger|passengers)$'
           AND v_comp !~ '^([0-9]+(kg|kgs|lb|lbs)|[0-9]{2,3}z?r[0-9]{2}c?)$'$q$;
  v_def text;
BEGIN
  v_def := pg_get_functiondef('private.mm_spec_condition_for(text,text,text)'::regprocedure);
  IF position($q$v_comp !~ '^([0-9]+(kg|kgs|lb|lbs)$q$ IN v_def) > 0 THEN
    RAISE NOTICE 'mm_spec_condition_for already has the size rule';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'mm_spec_condition_for: the engine-word line was not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$mig$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206132216', 'mm_size_words_not_engines') ON CONFLICT (version) DO NOTHING;
