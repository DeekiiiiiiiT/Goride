-- 6 Dec 2026 — Batch B step B4: "Choose the right figure" (docs/stitch/manuals-choose-figure-dominion-prompt.txt).
--
-- A person settles one unclear table of a book in one go: each waiting figure gets its cars, or is set aside as not
-- for our cars. The server route (maintenance_manual_tables.ts) has already checked the choice with the worker's own
-- clash rule; this function only writes it, in one transaction:
--   * a figure given cars is written by the ONE writer, public.maintenance_manual_spec_approve, inside a decide run of
--     its own (source 'manual'), so labelled figures become options of the car exactly as the decide step writes them,
--     and the run's undo (public.mm_decide_undo) can take every value back;
--   * a figure not for our cars is set aside by public.maintenance_manual_spec_reject (kind 'other') — never deleted;
--   * private.mm_table_decision keeps how every row looked before, so public.mm_table_decide_undo puts the table back
--     exactly as it was (its figures waiting again with their old notes).

CREATE TABLE IF NOT EXISTS private.mm_table_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manual_id uuid NOT NULL REFERENCES public.maintenance_manual(id) ON DELETE CASCADE,
  run_id uuid REFERENCES public.mm_decide_run(id) ON DELETE SET NULL,
  kind text NOT NULL,
  spec_key text NOT NULL,
  rows_before jsonb NOT NULL,
  choices jsonb NOT NULL DEFAULT '[]'::jsonb,
  set_aside uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  decided_by uuid,
  decided_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz,
  undone_by uuid
);
CREATE INDEX IF NOT EXISTS mm_table_decision_manual_idx ON private.mm_table_decision (manual_id, decided_at DESC);
REVOKE ALL ON TABLE private.mm_table_decision FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mm_table_decide(
  p_manual_id uuid,
  p_kind text,
  p_spec_key text,
  p_choices jsonb,
  p_set_aside uuid[],
  p_actor uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_ids uuid[];
  v_found integer;
  v_before jsonb;
  v_run uuid;
  v_decision uuid;
  c record;
  w record;
  v_written integer;
  v_refused jsonb;
  v_figures jsonb := '[]'::jsonb;
  v_approved integer := 0;
  v_aside integer := 0;
  v_id uuid;
BEGIN
  SELECT array_agg(x.id) INTO v_ids
  FROM (
    SELECT (e ->> 'row_id')::uuid AS id FROM jsonb_array_elements(COALESCE(p_choices, '[]'::jsonb)) e
    UNION ALL
    SELECT unnest(COALESCE(p_set_aside, ARRAY[]::uuid[]))
  ) x;
  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'Give each figure its cars, or mark it not for our cars.';
  END IF;
  IF (SELECT count(DISTINCT u) FROM unnest(v_ids) u) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'A figure was given cars and set aside at once.';
  END IF;

  -- Every named figure is a draft of this book under this item, locked until the table is written.
  PERFORM 1 FROM public.maintenance_manual_spec_row s WHERE s.id = ANY (v_ids) FOR UPDATE;
  SELECT count(*),
         jsonb_agg(jsonb_build_object(
           'id', s.id, 'version_ids', COALESCE(s.version_ids, ARRAY[]::uuid[]), 'confidence', s.confidence,
           'draft_note', s.draft_note, 'set_aside_kind', s.set_aside_kind) ORDER BY s.id)
    INTO v_found, v_before
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = ANY (v_ids)
    AND s.manual_id = p_manual_id
    AND s.status = 'draft'
    AND s.kind = p_kind
    AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) = p_spec_key;
  IF v_found <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'This table changed since it was opened. Open it again.';
  END IF;

  v_run := public.mm_decide_run_start('apply', 'manual', p_manual_id, p_actor);

  FOR c IN
    SELECT (e ->> 'row_id')::uuid AS id,
           ARRAY(SELECT DISTINCT t::uuid FROM jsonb_array_elements_text(COALESCE(e -> 'car_ids', '[]'::jsonb)) t) AS cars
    FROM jsonb_array_elements(COALESCE(p_choices, '[]'::jsonb)) e
  LOOP
    IF cardinality(c.cars) = 0 THEN
      RAISE EXCEPTION 'Give each figure its cars, or mark it not for our cars.';
    END IF;
    UPDATE public.maintenance_manual_spec_row s
    SET version_ids = c.cars,
        confidence = 'confirmed',
        draft_note = 'A person chose the cars for this figure on the book''s page.',
        updated_at = now()
    WHERE s.id = c.id;

    v_written := 0;
    v_refused := '[]'::jsonb;
    FOR w IN
      SELECT * FROM public.maintenance_manual_spec_approve(c.id, c.cars, p_actor, 'A person chose the cars on the book''s page', v_run)
    LOOP
      IF w.refused_reason IS NULL THEN
        v_written := v_written + 1;
      ELSE
        v_refused := v_refused || jsonb_build_object('car_id', w.written_version_id, 'reason', w.refused_reason);
      END IF;
    END LOOP;
    IF v_written > 0 THEN
      v_approved := v_approved + 1;
    END IF;
    v_figures := v_figures || jsonb_build_object('row_id', c.id, 'cars', to_jsonb(c.cars), 'written', v_written, 'refused', v_refused);
  END LOOP;

  FOREACH v_id IN ARRAY COALESCE(p_set_aside, ARRAY[]::uuid[]) LOOP
    PERFORM public.maintenance_manual_spec_reject(v_id, 'A person said this figure is not for our cars (table page).', p_actor);
    UPDATE public.maintenance_manual_spec_row s SET set_aside_kind = 'other' WHERE s.id = v_id AND s.status = 'rejected';
    v_aside := v_aside + 1;
  END LOOP;

  PERFORM public.mm_decide_run_finish(v_run, v_approved, 0, 0, 0, NULL, v_aside);

  INSERT INTO private.mm_table_decision (manual_id, run_id, kind, spec_key, rows_before, choices, set_aside, decided_by)
  VALUES (p_manual_id, v_run, p_kind, p_spec_key, v_before, COALESCE(p_choices, '[]'::jsonb),
          COALESCE(p_set_aside, ARRAY[]::uuid[]), p_actor)
  RETURNING id INTO v_decision;

  RETURN jsonb_build_object(
    'decision_id', v_decision,
    'run_id', v_run,
    'figures', v_figures,
    'set_aside', v_aside,
    'decided_at', now());
END;
$fn$;

COMMENT ON FUNCTION public.mm_table_decide(uuid, text, text, jsonb, uuid[], uuid) IS
  'B4: one table of a book settled by a person: each figure written to its cars by maintenance_manual_spec_approve inside a decide run of its own, or set aside (not for our cars). The route checks the choice with the worker''s clash rule first.';

CREATE OR REPLACE FUNCTION public.mm_table_decide_undo(p_decision_id uuid, p_actor uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  d private.mm_table_decision%ROWTYPE;
  u record;
  v_rows integer := 0;
  v_vals integer := 0;
BEGIN
  SELECT * INTO d FROM private.mm_table_decision t WHERE t.id = p_decision_id FOR UPDATE;
  IF NOT FOUND OR d.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'That decision was not found or has already been undone.';
  END IF;

  -- The values written to the cars go back first (the decide run's own undo restores every catalogue row).
  IF d.run_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.mm_decide_run r WHERE r.id = d.run_id AND r.undone_at IS NULL) THEN
    SELECT * INTO u FROM public.mm_decide_undo(d.run_id, p_actor);
    v_vals := COALESCE(u.values_restored, 0);
  END IF;

  -- Then every figure of the table waits again exactly as it did (its old note and ticks); a figure set aside comes back.
  UPDATE public.maintenance_manual_spec_row s
  SET status = 'draft',
      reject_reason = NULL,
      verified_by = NULL,
      verified_at = NULL,
      version_ids = b.version_ids,
      confidence = b.confidence,
      draft_note = b.draft_note,
      set_aside_kind = b.set_aside_kind,
      updated_at = now()
  FROM jsonb_to_recordset(d.rows_before) AS b(id uuid, version_ids uuid[], confidence text, draft_note text, set_aside_kind text)
  WHERE s.id = b.id
    AND s.status IN ('draft', 'rejected');
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  PERFORM private.mm_book_status_refresh(d.manual_id);

  UPDATE private.mm_table_decision t SET undone_at = now(), undone_by = p_actor WHERE t.id = d.id;

  RETURN jsonb_build_object('rows_returned', v_rows, 'values_restored', v_vals);
END;
$fn$;

COMMENT ON FUNCTION public.mm_table_decide_undo(uuid, uuid) IS
  'B4: undo one table decision: the decide run''s values come off the cars (mm_decide_undo) and every figure of the table waits again as it was.';

REVOKE ALL ON FUNCTION public.mm_table_decide(uuid, text, text, jsonb, uuid[], uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_table_decide_undo(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_table_decide(uuid, text, text, jsonb, uuid[], uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_table_decide_undo(uuid, uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206153920', 'mm_table_decide') ON CONFLICT (version) DO NOTHING;
