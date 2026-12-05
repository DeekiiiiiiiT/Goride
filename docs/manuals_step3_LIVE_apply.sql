-- ============================================================================
-- Step 3 / 74-38 (3 Dec 2026) - PASTE THIS into the Supabase SQL editor of project csfllzzastacofsvcdsc.
-- Source: supabase/migrations/20261203070119_mm_step3_decide.sql (the block below is that file, unchanged), then
-- read-only verification reads, then this paste's logbook line (which the committed file must not carry), then commit.
--
-- What it changes (schema and functions only - no data):
--   1. The decide step's stamp on a value: approved_by_rule, approval_reason ("second book <title>" / "catalogue
--      already holds it" / "range + second read"), approval_run_id, and second_read (G7's stored answer).
--   2. public.mm_spec_range - the normal range of each key (min, max, unit), checked against every live likely +
--      active value before it was written (docs/manuals_step3_decide.md).
--   3. public.mm_decide_run - one row per decide run, so "Undo Roam's approvals from this run" finds exactly what it
--      wrote. public.mm_decide_undo puts the old values back from mm_spec_history and returns the rows to draft.
--   4. The decision itself, read-only, in one place: mm_decide_classify (a whole library in batches),
--      mm_decide_spec_row (one value + its plain sentence), mm_decide_reasons (a batch), mm_decide_other_book (the
--      agreeing book's title for the reason). Nothing here writes a catalogue value.
--   5. maintenance_manual_spec_approve gains two OPTIONAL arguments (the rule's test and the run) and keeps the old
--      named-spec value in the history it already wrote. Every refusal, every branch and the per-car refused list are
--      unchanged: it is still the only writer.
--
-- The switch (`auto_approve` in maintenance_manual:settings) is OFF and stays off until the owner turns it on in the
-- Manuals tab or with the SQL below. Deploy order: THIS PASTE FIRST, then deploy maintenance-manual-worker + fleet-ops
-- (the old worker still works against this schema; the new worker and the routes call the new functions).
-- ============================================================================

begin;
-- 74-38 / step 3 (3 Dec 2026) - docs/manuals-self-running-audit.md: the decide step (G1 + G7).
--
-- Roam puts a waiting value live by itself ONLY when the value is proved:
--   (a) placed and proved: the row is a draft, its confidence is 'likely', it proves at least one car the book really
--       covers, no draft_note says a person must choose, and its kind is fluid, fuel, battery or tyre. Bulbs are
--       always out (CR-05: bulb positions are still free text).
--   (b) no clash: no other draft or active row from the SAME book gives one of its cars a different value for the same
--       key (compared by core, S3); no newer edition already gives the figure for one of its cars; and no OTHER book
--       gives one of its cars a different value (a cross-book disagreement waits with both books named - that is G8,
--       which this migration only makes wait; it does not build G8).
--   (c) backed up by at least one of: another book gives the same car the same value (by core); the catalogue already
--       holds the same value for the car (a catalogue column, catalog_spec_value, or vehicle_tyre); or the value sits
--       inside the normal range for its key AND a second read of the same page agrees (G7). A range alone is never
--       enough. A key with no range can only pass by the first or second test.
--
-- The decision is read-only and lives in ONE place: public.mm_decide_classify. public.mm_decide_spec_row is the same
-- answer for one row, with the plain sentence a person reads. Neither writes anything; the only writer of a catalogue
-- value is still public.maintenance_manual_spec_approve (same refusals, same per-car refused list), which gains two
-- optional arguments so a rule approval can record WHO (rule) and WHY (which test passed) and which run.
--
-- The switch is `auto_approve` in maintenance_manual:settings (default off) and is read in TypeScript by
-- loadManualSettings, like `manual_reader`. Nothing in this migration runs by itself: the dry run never writes, and a
-- rule approval only happens when the switch is on and the worker / the admin route calls approve.
--
-- Undo: public.mm_decide_undo(p_run_id) puts each value the run wrote back to the value mm_spec_history recorded
-- before it (a catalogue column, catalog_spec_value, vehicle_tyre or vehicle_bulb) and returns the rows to draft.

-- ---------------------------------------------------------------------------
-- 1. How a value is printed when two values are compared ("4.6 L" is the figure 4.6)
-- ---------------------------------------------------------------------------
-- A tyre's comparison text is its size AND its printed pressure: two tyres at one position are two sizes, and the
-- pressure is part of the value. A bulb compares by its bulb number. Everything else by its printed value.
CREATE OR REPLACE FUNCTION private.mm_spec_value_text(p_kind text, p_value jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT CASE
    WHEN p_kind = 'tyre' THEN concat_ws(' ', NULLIF(btrim(COALESCE(p_value ->> 'size', '')), ''), NULLIF(btrim(COALESCE(p_value ->> 'pressure_kpa', '')), ''))
    WHEN p_kind = 'bulb' THEN COALESCE(p_value ->> 'bulb_ref', '')
    ELSE COALESCE(p_value ->> 'value', '')
  END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_value_text(text, jsonb) IS
  'The text two values are compared by: a tyre is size + printed pressure, a bulb is its bulb number, everything else its printed value. Compare it with private.mm_spec_value_core.';

-- The number a range test can use. NULL when the printed value is not a plain number (a grade, a fuel name, a size).
CREATE OR REPLACE FUNCTION private.mm_spec_number(p_kind text, p_value jsonb)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT CASE
    WHEN p_kind = 'tyre' THEN
      NULLIF(regexp_replace(COALESCE(p_value ->> 'pressure_kpa', ''), '[^0-9.]', '', 'g'), '')::numeric
    WHEN btrim(COALESCE(p_value ->> 'value', '')) ~ '^[0-9]+(\.[0-9]+)?$' THEN
      btrim(p_value ->> 'value')::numeric
    ELSE NULL
  END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_number(text, jsonb) IS
  'The plain number a value prints (a tyre: its pressure in kPa), for the normal-range test. NULL when the value is words (a grade, a fuel) or not a plain number.';

-- ---------------------------------------------------------------------------
-- 2. The normal ranges - one row per key, for the closed fluid/fuel/battery keys and tyre pressure
-- ---------------------------------------------------------------------------
-- The numbers are what makes physical sense for cars and light trucks (see docs/manuals_step3_decide.md, where they
-- were checked against every live likely + active value: 29 of 7,962 fell outside, and the ones that did are the
-- figures worth a person's eye). A key with no row here can only pass the decide step by a second book or the
-- catalogue; a range on its own never approves anything.
CREATE TABLE IF NOT EXISTS public.mm_spec_range (
  key text PRIMARY KEY,
  min_value numeric NOT NULL,
  max_value numeric NOT NULL,
  unit text NOT NULL,
  note text,
  CONSTRAINT mm_spec_range_check CHECK (min_value < max_value)
);

COMMENT ON TABLE public.mm_spec_range IS
  'The normal range of one spec key (G7). A value inside it still needs a second read that agrees before it is approved.';

ALTER TABLE public.mm_spec_range ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_spec_range FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mm_spec_range TO service_role;

INSERT INTO public.mm_spec_range (key, min_value, max_value, unit, note) VALUES
  ('engine_oil_capacity_l', 2.0, 10.0, 'L', 'Engine oil, without the filter: a kei car ~2.8 L, a large diesel ~9.5 L.'),
  ('engine_oil_capacity_with_filter_l', 2.0, 10.5, 'L', 'The same figure with the filter changed: never smaller than the engine oil, a little larger.'),
  ('coolant_capacity_l', 3.0, 20.0, 'L', 'Engine coolant: a small car ~4 L, a HiAce/Coaster/Land Cruiser diesel 16-18 L.'),
  ('hybrid_coolant_capacity_l', 0.8, 4.0, 'L', 'The power control unit / inverter circuit only: usually 1.5-2.5 L. A figure above 4 L is very often the engine coolant under the wrong key, so it waits.'),
  ('intercooler_coolant_capacity_l', 0.8, 6.0, 'L', 'The intercooler / charge-air circuit only.'),
  ('fc_stack_coolant_capacity_l', 8.0, 20.0, 'L', 'The fuel-cell stack circuit of a fuel-cell car (a Mirai ~16 L).'),
  ('transmission_fluid_capacity_l', 1.0, 15.0, 'L', 'A drain (refill) or total capacity of an automatic/CVT/DCT: 3-8 L typical, a large truck box up to ~15 L.'),
  ('transfer_oil_capacity_l', 0.3, 3.0, 'L', 'A transfer case holds 0.7-1.5 L; a big one up to ~2.5 L.'),
  ('differential_oil_capacity_l', 0.3, 5.0, 'L', 'A front differential ~0.4-1.3 L, a rear ~1.3-3.5 L, a large one ~4 L.'),
  ('washer_capacity_l', 0.5, 8.0, 'L', 'A washer tank is 1-5 L; below 0.5 L is usually another figure or a misread.'),
  ('fuel_tank_capacity', 20, 160, 'L', 'A passenger car 30-70 L, a light truck up to ~130 L with a sub-tank.'),
  ('tyre_pressure_kpa', 150, 700, 'kPa', 'A car 200-260 kPa, a light truck/van 350-550 kPa, a space-saver 420 kPa.')
ON CONFLICT (key) DO UPDATE
SET min_value = EXCLUDED.min_value,
    max_value = EXCLUDED.max_value,
    unit = EXCLUDED.unit,
    note = EXCLUDED.note;

-- ---------------------------------------------------------------------------
-- 3. The run record, so approvals can be found and undone by the run that made them
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mm_decide_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL DEFAULT 'apply',
  source text NOT NULL DEFAULT 'manual',
  manual_id uuid REFERENCES public.maintenance_manual (id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  approved integer NOT NULL DEFAULT 0,
  waited integer NOT NULL DEFAULT 0,
  second_reads integer NOT NULL DEFAULT 0,
  second_reads_needed integer NOT NULL DEFAULT 0,
  stopped text,
  undone_at timestamptz,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  CONSTRAINT mm_decide_run_mode_check CHECK (mode IN ('apply', 'dry_run')),
  CONSTRAINT mm_decide_run_source_check CHECK (source IN ('worker', 'bulk', 'manual'))
);

COMMENT ON TABLE public.mm_decide_run IS
  'One decide step: who ran it, how many values it approved / left waiting / re-read, and why it stopped. An undone run keeps its row with undone_at set.';

CREATE INDEX IF NOT EXISTS mm_decide_run_manual_idx ON public.mm_decide_run (manual_id, finished_at DESC);

ALTER TABLE public.mm_decide_run ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_decide_run FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mm_decide_run TO service_role;

-- ---------------------------------------------------------------------------
-- 4. What a rule approval leaves on the row
-- ---------------------------------------------------------------------------
ALTER TABLE public.maintenance_manual_spec_row
  ADD COLUMN IF NOT EXISTS approved_by_rule boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_reason text,
  ADD COLUMN IF NOT EXISTS approval_run_id uuid,
  ADD COLUMN IF NOT EXISTS second_read jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'maintenance_manual_spec_row_approval_run_fk'
  ) THEN
    ALTER TABLE public.maintenance_manual_spec_row
      ADD CONSTRAINT maintenance_manual_spec_row_approval_run_fk
      FOREIGN KEY (approval_run_id) REFERENCES public.mm_decide_run (id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS maintenance_manual_spec_row_approval_run_idx
  ON public.maintenance_manual_spec_row (approval_run_id)
  WHERE approval_run_id IS NOT NULL;

COMMENT ON COLUMN public.maintenance_manual_spec_row.approved_by_rule IS
  'True when the decide step approved this value on its own (WHO = rule). A person''s approval leaves it false.';
COMMENT ON COLUMN public.maintenance_manual_spec_row.approval_reason IS
  'Which test passed, in the owner''s words: "second book <title>", "catalogue already holds it" or "range + second read".';
COMMENT ON COLUMN public.maintenance_manual_spec_row.approval_run_id IS
  'The mm_decide_run that approved it, so "Undo Roam''s approvals from this run" finds exactly what it wrote.';
COMMENT ON COLUMN public.maintenance_manual_spec_row.second_read IS
  'G7: the other reader''s answer for this value on the same page - {"reader","value","unit","agrees","at"}. Stored so a page is never paid for twice.';

-- ---------------------------------------------------------------------------
-- 5. The decision, read-only, in one place
-- ---------------------------------------------------------------------------
-- One row per draft spec row. p_spec_id = one row; p_manual_id = one book; both NULL = every waiting value (the dry
-- run / the whole-library walk). p_after + p_limit walk the rows in id order.
--
-- verdict: 'approve' | 'wait' | 'second_read'
-- test:    which backup passed, for an approve ('second_book' | 'catalogue' | 'range_second_read')
-- code:    the reason, for a wait or a second read (the plain sentence is built by mm_decide_spec_row)
DROP FUNCTION IF EXISTS public.mm_decide_classify(uuid, uuid, uuid, integer);

CREATE FUNCTION public.mm_decide_classify(
  p_manual_id uuid DEFAULT NULL::uuid,
  p_spec_id uuid DEFAULT NULL::uuid,
  p_after uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT NULL::integer
)
RETURNS TABLE (
  spec_row_id uuid,
  manual_id uuid,
  kind text,
  spec_key text,
  value_text text,
  evidence_page integer,
  verdict text,
  test text,
  code text,
  needs_second_read boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH rows AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           s.key,
           s.value,
           s.applies_to,
           s.evidence_page,
           s.version_ids,
           s.confidence,
           s.draft_note,
           s.second_read,
           public.mm_spec_key_for(s.key, s.applies_to) AS spec_key,
           private.mm_spec_value_text(s.kind, s.value) AS value_text,
           private.mm_spec_number(s.kind, s.value) AS num,
           CASE WHEN s.kind = 'tyre' THEN COALESCE((s.value ->> 'is_optional')::boolean, false) ELSE false END AS grp
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND (p_spec_id IS NULL OR s.id = p_spec_id)
      AND (p_manual_id IS NULL OR s.manual_id = p_manual_id)
      AND (p_after IS NULL OR s.id > p_after)
    ORDER BY s.id
    LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, p_limit) END
  ),
  -- (a) proved: every single one of these must hold. The wait code says which one did not.
  checked AS (
    SELECT r.*,
           (r.kind <> 'bulb') AS ok_kind,
           (r.confidence = 'likely') AS ok_confidence,
           (cardinality(r.version_ids) > 0) AS ok_car,
           (COALESCE(r.draft_note, '') !~* 'no car is ticked|choose the cars|left out|cannot tell|hard to read|waiting') AS ok_note,
           (r.kind <> 'tyre' OR r.key IN ('front', 'rear', 'spare')) AS ok_key,
           EXISTS (
             SELECT 1 FROM unnest(r.version_ids) AS c
             WHERE public.mm_manual_covers_car(r.manual_id, c) IS NULL
           ) AS ok_covered
    FROM rows r
  ),
  proved AS (
    SELECT c.*,
           (c.ok_kind AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved
    FROM checked c
  ),
  -- The (kind, key, car) triples being decided: the only rows another book could clash with.
  scope AS (
    SELECT DISTINCT p.kind, p.spec_key, car
    FROM proved p, unnest(p.version_ids) AS car
  ),
  -- Every draft or active value that claims one of those cars under the same kind and key, from ANY book.
  claims AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           public.mm_spec_key_for(s.key, s.applies_to) AS spec_key,
           CASE WHEN s.kind = 'tyre' THEN COALESCE((s.value ->> 'is_optional')::boolean, false) ELSE false END AS grp,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           car
    FROM public.maintenance_manual_spec_row s
    JOIN unnest(s.version_ids) AS car ON true
    WHERE s.status IN ('draft', 'active')
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre')
      AND EXISTS (
        SELECT 1 FROM scope sc
        WHERE sc.car = car
          AND sc.kind = s.kind
          AND sc.spec_key = public.mm_spec_key_for(s.key, s.applies_to)
      )
  ),
  -- (b) and (c) run only for a row that passed (a); the lateral is skipped for every other row, so a bulb or an
  -- unsure value costs nothing.
  flags AS (
    SELECT p.*, f.*
    FROM proved p
    LEFT JOIN LATERAL (
      SELECT
        (p.kind <> 'tyre' AND EXISTS (
          SELECT 1 FROM claims x
          WHERE x.id <> p.id
            AND x.manual_id = p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND x.core <> private.mm_spec_value_core(p.value_text)
        )) AS clash_same_book,
        EXISTS (
          SELECT 1 FROM unnest(p.version_ids) AS c
          WHERE public.mm_newer_edition_value(p.id, c) IS NOT NULL
        ) AS newer_edition,
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.grp = p.grp
            AND x.car = ANY (p.version_ids)
            AND x.core <> private.mm_spec_value_core(p.value_text)
        ) AS clash_other_book,
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.grp = p.grp
            AND x.car = ANY (p.version_ids)
            AND x.core = private.mm_spec_value_core(p.value_text)
        ) AS agrees_other_book,
        EXISTS (
          SELECT 1
          FROM unnest(p.version_ids) AS c
          WHERE CASE
            WHEN p.spec_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
              private.mm_spec_value_core(COALESCE((
                SELECT CASE p.spec_key
                  WHEN 'engine_oil_capacity_l' THEN vc.engine_oil_capacity_l::text
                  WHEN 'coolant_capacity_l' THEN vc.coolant_capacity_l::text
                  ELSE vc.fuel_tank_capacity::text
                END
                FROM public.vehicle_catalog vc WHERE vc.id = c
              ), '')) = private.mm_spec_value_core(p.value_text)
            WHEN p.kind = 'tyre' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_tyre t
                WHERE t.vehicle_catalog_id = c
                  AND t.position = p.key
                  AND private.mm_spec_value_core(concat_ws(' ', t.size, t.pressure_kpa::text)) = private.mm_spec_value_core(p.value_text)
              )
            ELSE
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value s
                WHERE s.scope = 'variant'
                  AND s.spec_key = p.spec_key
                  AND s.vehicle_catalog_id = c
                  AND private.mm_spec_value_core(s.value) = private.mm_spec_value_core(p.value_text)
              )
          END
        ) AS agrees_catalogue,
        (g.key IS NOT NULL) AS has_range,
        (g.key IS NOT NULL AND p.num IS NOT NULL AND p.num BETWEEN g.min_value AND g.max_value) AS in_range,
        CASE
          WHEN p.second_read IS NULL THEN NULL
          WHEN COALESCE((p.second_read ->> 'agrees')::boolean, false) THEN true
          ELSE false
        END AS second_read_agrees
      FROM (SELECT 1) AS one
      LEFT JOIN public.mm_spec_range g
        ON g.key = CASE WHEN p.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE p.spec_key END
      WHERE p.proved
    ) f ON true
  ),
  decided AS (
    SELECT f.*,
      CASE
        WHEN NOT f.ok_kind THEN 'bulb'
        WHEN NOT f.ok_confidence THEN 'not_sure'
        WHEN NOT f.ok_car THEN 'no_car'
        WHEN NOT f.ok_note THEN 'waits_note'
        WHEN NOT f.ok_key THEN 'bad_key'
        WHEN NOT f.ok_covered THEN 'not_covered'
        WHEN f.clash_same_book THEN 'same_book'
        WHEN f.newer_edition THEN 'newer_edition'
        WHEN f.clash_other_book THEN 'cross_book'
        WHEN f.agrees_other_book THEN NULL
        WHEN f.agrees_catalogue THEN NULL
        WHEN f.in_range AND f.second_read_agrees IS TRUE THEN NULL
        WHEN f.in_range AND f.second_read_agrees IS FALSE THEN 'second_read_disagrees'
        WHEN f.in_range THEN 'needs_second_read'
        WHEN NOT f.has_range THEN 'no_range'
        WHEN f.num IS NULL THEN 'no_number'
        ELSE 'out_of_range'
      END AS code
    FROM flags f
  )
  SELECT d.id,
         d.manual_id,
         d.kind,
         d.spec_key,
         d.value_text,
         d.evidence_page,
         CASE
           WHEN d.code IS NULL THEN 'approve'
           WHEN d.code = 'needs_second_read' THEN 'second_read'
           ELSE 'wait'
         END AS verdict,
         CASE
           WHEN d.code IS NULL AND d.agrees_other_book THEN 'second_book'
           WHEN d.code IS NULL AND d.agrees_catalogue THEN 'catalogue'
           WHEN d.code IS NULL AND d.in_range AND d.second_read_agrees IS TRUE THEN 'range_second_read'
           ELSE NULL
         END AS test,
         d.code,
         (d.code = 'needs_second_read') AS needs_second_read
  FROM decided d
  ORDER BY d.id;
$fn$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide step (G1/G7), read-only: per draft value, approve with the test that passed, wait with its reason, or second_read. One definition for the dry run, the worker and the bulk walk.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- The same answer for one row, plus the plain sentence a person reads (this is what the screens and the runner use).
CREATE OR REPLACE FUNCTION public.mm_decide_spec_row(p_spec_id uuid)
RETURNS TABLE (
  verdict text,
  test text,
  code text,
  reason text,
  needs_second_read boolean,
  spec_key text,
  value_text text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  c record;
  v_book text;
  v_other_value text;
  v_range public.mm_spec_range%ROWTYPE;
  v_has_range boolean;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  IF r.status <> 'draft' THEN
    verdict := 'wait';
    test := NULL;
    code := 'not_draft';
    reason := format('This value is already %s.', r.status);
    needs_second_read := false;
    spec_key := public.mm_spec_key_for(r.key, r.applies_to);
    value_text := private.mm_spec_value_text(r.kind, r.value);
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO c FROM public.mm_decide_classify(NULL, p_spec_id, NULL, NULL);
  IF NOT FOUND THEN
    verdict := 'wait';
    test := NULL;
    code := 'not_found';
    reason := 'This value is no longer waiting.';
    needs_second_read := false;
    spec_key := public.mm_spec_key_for(r.key, r.applies_to);
    value_text := private.mm_spec_value_text(r.kind, r.value);
    RETURN NEXT;
    RETURN;
  END IF;

  verdict := c.verdict;
  test := c.test;
  code := c.code;
  needs_second_read := c.needs_second_read;
  spec_key := c.spec_key;
  value_text := c.value_text;

  -- The plain sentence. A wait names the other figure and the other book where there is one; an approval names the
  -- test that passed in the owner's own terms.
  IF c.verdict = 'approve' THEN
    IF c.test = 'second_book' THEN
      SELECT mm2.title INTO v_book
      FROM public.maintenance_manual_spec_row o
      JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
      WHERE o.manual_id <> r.manual_id
        AND o.status IN ('draft', 'active')
        AND o.kind = r.kind
        AND public.mm_spec_key_for(o.key, o.applies_to) = c.spec_key
        AND CASE WHEN r.kind = 'tyre'
                 THEN COALESCE((o.value ->> 'is_optional')::boolean, false) = COALESCE((r.value ->> 'is_optional')::boolean, false)
                 ELSE true END
        AND o.version_ids && r.version_ids
        AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
            = private.mm_spec_value_core(c.value_text)
      ORDER BY mm2.title
      LIMIT 1;
      reason := format('second book %s', COALESCE(v_book, 'another book'));
    ELSIF c.test = 'catalogue' THEN
      reason := 'catalogue already holds it';
    ELSE
      reason := 'range + second read';
    END IF;
    RETURN NEXT;
    RETURN;
  END IF;

  IF c.code = 'bulb' THEN
    reason := 'Bulb positions are still free text (CR-05), so a bulb value always waits for a person.';
  ELSIF c.code = 'not_sure' THEN
    reason := 'This value was stored as unsure, so it waits for a person.';
  ELSIF c.code = 'no_car' THEN
    reason := 'No car is proved for this value.';
  ELSIF c.code = 'waits_note' THEN
    reason := format('The note on this value says a person must choose its cars: %s', left(COALESCE(r.draft_note, ''), 200));
  ELSIF c.code = 'bad_key' THEN
    reason := 'This tyre value has no valid position (front / rear / spare).';
  ELSIF c.code = 'not_covered' THEN
    reason := 'This book does not cover any of the cars ticked for this value.';
  ELSIF c.code = 'same_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id = r.manual_id
      AND o.id <> r.id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND public.mm_spec_key_for(o.key, o.applies_to) = c.spec_key
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
    ORDER BY o.id
    LIMIT 1;
    reason := format('This book also prints %s for %s, so one car would get two figures; this value is %s.',
                     COALESCE(NULLIF(v_other_value, ''), 'another value'), c.spec_key, COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'newer_edition' THEN
    SELECT mm2.title INTO v_book
    FROM unnest(r.version_ids) AS car
    JOIN public.maintenance_manual_spec_row a
      ON a.status = 'active' AND a.kind = r.kind AND a.key = r.key AND a.manual_id <> r.manual_id
     AND car = ANY (a.version_ids)
    JOIN public.maintenance_manual mm2 ON mm2.id = a.manual_id AND mm2.status <> 'rejected'
    JOIN public.maintenance_manual m ON m.id = r.manual_id AND m.market = mm2.market
    WHERE public.mm_manual_covers_car(mm2.id, car) IS NULL
      AND (public.mm_edition_date(mm2.id), mm2.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
    ORDER BY public.mm_edition_date(mm2.id) DESC
    LIMIT 1;
    reason := format('The newer edition %s already gives this figure for one of these cars.', COALESCE(v_book, 'of this book'));
  ELSIF c.code = 'cross_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id <> r.manual_id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND public.mm_spec_key_for(o.key, o.applies_to) = c.spec_key
      AND CASE WHEN r.kind = 'tyre'
               THEN COALESCE((o.value ->> 'is_optional')::boolean, false) = COALESCE((r.value ->> 'is_optional')::boolean, false)
               ELSE true END
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
    ORDER BY mm2.title
    LIMIT 1;
    reason := format('Another book disagrees: %s gives %s for %s, this book gives %s. It waits until the editions are sorted out (G8).',
                     COALESCE(v_book, 'another book'),
                     COALESCE(NULLIF(v_other_value, ''), 'another value'),
                     c.spec_key,
                     COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code IN ('no_range', 'out_of_range', 'no_number') THEN
    SELECT * INTO v_range FROM public.mm_spec_range gd
    WHERE gd.key = CASE WHEN r.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE c.spec_key END;
    v_has_range := FOUND;
    IF c.code = 'no_range' THEN
      reason := format('No second book agrees, the catalogue does not hold it, and %s has no normal range to check it against.', c.spec_key);
    ELSIF c.code = 'no_number' THEN
      reason := format('No second book agrees, the catalogue does not hold it, and "%s" is not a plain number, so no range can check it.', c.value_text);
    ELSE
      reason := format('No second book agrees, the catalogue does not hold it, and %s is outside the normal range for %s (%s-%s %s).',
                       c.value_text, c.spec_key, v_range.min_value, v_range.max_value, v_range.unit);
    END IF;
  ELSIF c.code = 'needs_second_read' THEN
    SELECT * INTO v_range FROM public.mm_spec_range gd
    WHERE gd.key = CASE WHEN r.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE c.spec_key END;
    v_has_range := FOUND;
    reason := format('%s is inside the normal range for %s (%s-%s %s), but no second book agrees and the catalogue does not hold it, so the other reader must read the page again.',
                     c.value_text, c.spec_key,
                     COALESCE(v_range.min_value::text, '?'), COALESCE(v_range.max_value::text, '?'), COALESCE(v_range.unit, ''));
  ELSIF c.code = 'second_read_disagrees' THEN
    reason := format('The other reader read %s on the same page; this value is %s.',
                     COALESCE(NULLIF(r.second_read ->> 'value', ''), 'nothing'), c.value_text);
  ELSE
    reason := format('This value waits for a person (%s).', COALESCE(c.code, 'unknown'));
  END IF;

  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_spec_row(uuid) IS
  'The decide step for one value: approve with the test that passed, wait with a plain reason, or second_read. Read-only; the catalogue is written only by maintenance_manual_spec_approve.';

REVOKE ALL ON FUNCTION public.mm_decide_spec_row(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_spec_row(uuid) TO service_role;

-- The same answer for a batch of rows in ONE call: what a runner needs before it writes (the reason it stamps on an
-- approval). It is the one-row function, so there is no second copy of the decision.
CREATE OR REPLACE FUNCTION public.mm_decide_reasons(p_spec_ids uuid[])
RETURNS TABLE (
  spec_row_id uuid,
  verdict text,
  test text,
  code text,
  reason text,
  needs_second_read boolean,
  spec_key text,
  value_text text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT s.id, d.verdict, d.test, d.code, d.reason, d.needs_second_read, d.spec_key, d.value_text
  FROM unnest(COALESCE(p_spec_ids, ARRAY[]::uuid[])) AS s(id)
  JOIN LATERAL public.mm_decide_spec_row(s.id) d ON true
  ORDER BY s.id;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_reasons(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_reasons(uuid[]) TO service_role;

-- The book that agrees with each of these values, for the "second book <title>" reason. One call per batch, so a
-- runner never asks the database once per approved row.
CREATE OR REPLACE FUNCTION public.mm_decide_other_book(p_spec_ids uuid[])
RETURNS TABLE (spec_row_id uuid, manual_id uuid, title text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH wanted AS (
    SELECT r.id,
           r.manual_id,
           r.kind,
           public.mm_spec_key_for(r.key, r.applies_to) AS spec_key,
           CASE WHEN r.kind = 'tyre' THEN COALESCE((r.value ->> 'is_optional')::boolean, false) ELSE false END AS grp,
           private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value)) AS core,
           r.version_ids
    FROM public.maintenance_manual_spec_row r
    WHERE r.id = ANY (COALESCE(p_spec_ids, ARRAY[]::uuid[]))
  ),
  claims AS (
    SELECT o.manual_id,
           o.kind,
           public.mm_spec_key_for(o.key, o.applies_to) AS spec_key,
           CASE WHEN o.kind = 'tyre' THEN COALESCE((o.value ->> 'is_optional')::boolean, false) ELSE false END AS grp,
           private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value)) AS core,
           car
    FROM public.maintenance_manual_spec_row o
    JOIN unnest(o.version_ids) car ON true
    WHERE o.status IN ('draft', 'active')
      AND EXISTS (
        SELECT 1 FROM wanted w
        WHERE w.kind = o.kind
          AND w.spec_key = public.mm_spec_key_for(o.key, o.applies_to)
          AND car = ANY (w.version_ids)
      )
  )
  SELECT DISTINCT ON (w.id) w.id, c.manual_id, m.title
  FROM wanted w
  JOIN claims c
    ON c.kind = w.kind
   AND c.spec_key = w.spec_key
   AND c.grp = w.grp
   AND c.core = w.core
   AND c.car = ANY (w.version_ids)
   AND c.manual_id <> w.manual_id
  JOIN public.maintenance_manual m ON m.id = c.manual_id
  ORDER BY w.id, m.title;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_other_book(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_other_book(uuid[]) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. G7: store the other reader's answer on the row (so a page is never paid for twice)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_second_read_save(
  p_spec_id uuid,
  p_reader text,
  p_value text,
  p_unit text DEFAULT NULL::text,
  p_agrees boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_reader text := lower(btrim(COALESCE(p_reader, '')));
BEGIN
  IF v_reader NOT IN ('deepseek', 'gemini') THEN
    RAISE EXCEPTION 'the second read must come from deepseek or gemini, not %', COALESCE(NULLIF(v_reader, ''), 'nobody');
  END IF;

  UPDATE public.maintenance_manual_spec_row
  SET second_read = jsonb_build_object(
        'reader', v_reader,
        'value', NULLIF(btrim(COALESCE(p_value, '')), ''),
        'unit', NULLIF(btrim(COALESCE(p_unit, '')), ''),
        'agrees', COALESCE(p_agrees, false),
        'at', now()
      ),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'only a waiting value can take a second read';
  END IF;
END;
$fn$;

COMMENT ON FUNCTION public.mm_second_read_save(uuid, text, text, text, boolean) IS
  'G7: records what the other reader read for this value on the same page, so the read is never paid for again.';

REVOKE ALL ON FUNCTION public.mm_second_read_save(uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_second_read_save(uuid, text, text, text, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Run bookkeeping
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_decide_run_start(
  p_mode text DEFAULT 'apply',
  p_source text DEFAULT 'manual',
  p_manual_id uuid DEFAULT NULL::uuid,
  p_created_by uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  IF lower(btrim(COALESCE(p_mode, ''))) NOT IN ('apply', 'dry_run') THEN
    RAISE EXCEPTION 'a decide run is apply or dry_run';
  END IF;
  IF lower(btrim(COALESCE(p_source, ''))) NOT IN ('worker', 'bulk', 'manual') THEN
    RAISE EXCEPTION 'a decide run comes from the worker, the bulk walk or an admin';
  END IF;

  INSERT INTO public.mm_decide_run (mode, source, manual_id, created_by)
  VALUES (lower(btrim(p_mode)), lower(btrim(p_source)), p_manual_id, p_created_by)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_run_start(text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_run_start(text, text, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mm_decide_run_finish(
  p_run_id uuid,
  p_approved integer DEFAULT 0,
  p_waited integer DEFAULT 0,
  p_second_reads integer DEFAULT 0,
  p_second_reads_needed integer DEFAULT 0,
  p_stopped text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
BEGIN
  UPDATE public.mm_decide_run
  SET finished_at = now(),
      approved = GREATEST(0, COALESCE(p_approved, 0)),
      waited = GREATEST(0, COALESCE(p_waited, 0)),
      second_reads = GREATEST(0, COALESCE(p_second_reads, 0)),
      second_reads_needed = GREATEST(0, COALESCE(p_second_reads_needed, 0)),
      stopped = NULLIF(btrim(COALESCE(p_stopped, '')), '')
  WHERE id = p_run_id
    AND finished_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that decide run was not found or is already finished';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_run_finish(uuid, integer, integer, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_run_finish(uuid, integer, integer, integer, integer, text) TO service_role;

-- "Run on everything waiting" is ONE run across many calls (one undo for the whole walk): each call adds its counts,
-- and the last call (nothing left) finishes it. A run that is already finished or undone takes nothing more.
CREATE OR REPLACE FUNCTION public.mm_decide_run_add(
  p_run_id uuid,
  p_approved integer DEFAULT 0,
  p_waited integer DEFAULT 0,
  p_second_reads integer DEFAULT 0,
  p_second_reads_needed integer DEFAULT 0,
  p_stopped text DEFAULT NULL::text,
  p_finish boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
BEGIN
  UPDATE public.mm_decide_run
  SET approved = approved + GREATEST(0, COALESCE(p_approved, 0)),
      waited = waited + GREATEST(0, COALESCE(p_waited, 0)),
      second_reads = second_reads + GREATEST(0, COALESCE(p_second_reads, 0)),
      second_reads_needed = second_reads_needed + GREATEST(0, COALESCE(p_second_reads_needed, 0)),
      stopped = COALESCE(NULLIF(btrim(COALESCE(p_stopped, '')), ''), stopped),
      finished_at = CASE WHEN COALESCE(p_finish, false) THEN now() ELSE finished_at END
  WHERE id = p_run_id
    AND finished_at IS NULL
    AND undone_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that decide run was not found, is finished or was undone';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_run_add(uuid, integer, integer, integer, integer, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_run_add(uuid, integer, integer, integer, integer, text, boolean) TO service_role;

-- A book whose pages have all finished, which no COMPLETE decide run has covered since its last page. A run that
-- stopped early (a paused provider, the second-read cap) leaves the book here, so the next run carries on.
CREATE OR REPLACE FUNCTION public.mm_decide_books_ready(p_limit integer DEFAULT 3)
RETURNS TABLE (manual_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT m.id
  FROM public.maintenance_manual m
  WHERE EXISTS (SELECT 1 FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = m.id AND j.status IN ('queued', 'reading')
    )
    AND EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row s
      WHERE s.manual_id = m.id AND s.status = 'draft'
    )
    AND COALESCE(
          (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
          '-infinity'::timestamptz
        ) > COALESCE(
          (SELECT max(d.finished_at) FROM public.mm_decide_run d
           WHERE d.manual_id = m.id AND d.mode = 'apply' AND d.stopped IS NULL),
          '-infinity'::timestamptz
        )
  ORDER BY COALESCE(
             (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
             '-infinity'::timestamptz
           ), m.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 3), 20));
$fn$;

COMMENT ON FUNCTION public.mm_decide_books_ready(integer) IS
  'Finished books the decide step has not COMPLETELY walked since their last page - what the worker decides next.';

REVOKE ALL ON FUNCTION public.mm_decide_books_ready(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_books_ready(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. Undo: put back the values mm_spec_history recorded, and return the rows to draft
-- ---------------------------------------------------------------------------
-- Undo only puts a value back where the catalogue still holds what THIS approval wrote. A value a person (or a later
-- book) has written since is kept and counted in values_kept, so an undo days later never wipes a newer correction.
CREATE INDEX IF NOT EXISTS dominion_audit_log_spec_row_idx
  ON public.dominion_audit_log ((after ->> 'spec_row_id'))
  WHERE action = 'spec_approve';

DROP FUNCTION IF EXISTS public.mm_decide_undo(uuid, uuid);

CREATE FUNCTION public.mm_decide_undo(
  p_run_id uuid,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (rows_returned integer, values_restored integer, values_kept integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  r record;
  h record;
  v_rows integer := 0;
  v_vals integer := 0;
  v_kept integer := 0;
  v_now text;
  v_n integer;
  v_before text;
  v_after_value text;
  v_car uuid;
  v_pos text;
  v_size text;
  v_pressure integer;
  v_ref text;
  v_watts text;
  v_parts text[];
BEGIN
  PERFORM 1 FROM public.mm_decide_run d
  WHERE d.id = p_run_id AND d.mode = 'apply' AND d.undone_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'that run was not found or has already been undone';
  END IF;

  FOR r IN
    SELECT s.id, s.manual_id
    FROM public.maintenance_manual_spec_row s
    WHERE s.approval_run_id = p_run_id
      AND s.approved_by_rule
      AND s.status = 'active'
    ORDER BY s.id
  LOOP
    FOR h IN
      SELECT a.table_name, a.before, a.after
      FROM public.dominion_audit_log a
      WHERE a.action = 'spec_approve'
        AND a.after ->> 'spec_row_id' = r.id::text
        AND a.after ->> 'manual_id' = r.manual_id::text
      ORDER BY a.id DESC
    LOOP
      v_before := h.before ->> 'value';
      v_car := NULLIF(h.after ->> 'vehicle_catalog_id', '')::uuid;
      v_pos := h.after ->> 'position';

      IF h.table_name = 'vehicle_catalog' THEN
        -- A catalogue column (oil / coolant / fuel tank). NULL means the car had nothing there.
        IF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
            INTO v_now USING v_car;
        END IF;
        IF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL
           AND v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
          v_kept := v_kept + 1;
        ELSIF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          IF v_before IS NULL THEN
            EXECUTE format('UPDATE public.vehicle_catalog SET %I = NULL WHERE id = $1', h.before ->> 'column')
              USING v_car;
          ELSE
            EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', h.before ->> 'column')
              USING v_before, v_car;
          END IF;
          v_vals := v_vals + 1;
        END IF;
        -- The named spec the same write also corrected (an older import), restored to what it held before.
        IF (h.before ->> 'spec_value') IS NOT NULL AND v_car IS NOT NULL THEN
          UPDATE public.catalog_spec_value s
          SET value = h.before ->> 'spec_value'
          WHERE s.scope = 'variant'
            AND s.spec_key = h.before ->> 'column'
            AND s.vehicle_catalog_id = v_car
            AND s.value = h.after ->> 'value';
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        END IF;

      ELSIF h.table_name = 'catalog_spec_value' THEN
        IF v_car IS NOT NULL AND (h.before ->> 'spec_key') IS NOT NULL THEN
          IF v_before IS NULL THEN
            -- The approval created the row: taking the value back means removing it.
            DELETE FROM public.catalog_spec_value s
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.value = h.after ->> 'value';
          ELSE
            UPDATE public.catalog_spec_value s
            SET value = v_before
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.value = h.after ->> 'value';
          END IF;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        END IF;

      ELSIF h.table_name = 'vehicle_tyre' THEN
        v_size := h.after ->> 'size';
        IF v_car IS NOT NULL AND v_pos IS NOT NULL AND v_size IS NOT NULL THEN
          -- The row this approval wrote (that exact size at that position) comes out; then the old size and pressure
          -- the history recorded go back. This is safe whether the write was an insert or an update of the same row,
          -- and it can never leave two rows on one position with one size.
          -- Only the row this book still owns: a size another book or a person has written since stays.
          DELETE FROM public.vehicle_tyre t
          WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
            AND t.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND t.evidence_page IS NOT DISTINCT FROM NULLIF(h.after ->> 'pdf_page', '')::integer;
          GET DIAGNOSTICS v_n = ROW_COUNT;

          IF v_n = 0 THEN
            v_kept := v_kept + 1;
          ELSIF v_before IS NOT NULL THEN
            v_parts := regexp_match(v_before, '^(.*?)\s+(\d+)\s+kPa$');
            IF v_parts IS NULL THEN
              v_size := btrim(v_before);
              v_pressure := NULL;
            ELSE
              v_size := btrim(v_parts[1]);
              v_pressure := v_parts[2]::integer;
            END IF;
            IF v_size <> '' THEN
              INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa)
              VALUES (v_car, v_pos, v_size, v_pressure)
              ON CONFLICT (vehicle_catalog_id, position, size) DO UPDATE
              SET pressure_kpa = EXCLUDED.pressure_kpa;
            END IF;
          END IF;
          IF v_n > 0 THEN v_vals := v_vals + 1; END IF;
        END IF;

      ELSIF h.table_name = 'vehicle_bulb' THEN
        IF v_car IS NOT NULL AND v_pos IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.vehicle_bulb b
          WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos
            AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
        ) THEN
          v_kept := v_kept + 1;
        ELSIF v_car IS NOT NULL AND v_pos IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.vehicle_bulb b
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos;
          ELSE
            v_ref := v_before;
            v_watts := NULL;
            IF v_before ~ '\s+\d+(\.\d+)?\s+W$' THEN
              v_watts := (regexp_match(v_before, '(\d+(?:\.\d+)?)\s+W$'))[1];
              v_ref := btrim(regexp_replace(v_before, '\s*\d+(?:\.\d+)?\s+W$', ''));
            END IF;
            UPDATE public.vehicle_bulb b
            SET bulb_ref = COALESCE(v_ref, ''),
                wattage_w = v_watts
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos;
          END IF;
          v_vals := v_vals + 1;
        END IF;
      END IF;
    END LOOP;

    UPDATE public.maintenance_manual_spec_row s
    SET status = 'draft',
        confidence = 'likely',
        verified_by = NULL,
        verified_at = NULL,
        approved_by_rule = false,
        approval_reason = NULL,
        approval_run_id = NULL,
        updated_at = now()
    WHERE s.id = r.id;

    v_rows := v_rows + 1;
  END LOOP;

  UPDATE public.mm_decide_run d
  SET undone_at = now(),
      finished_at = COALESCE(d.finished_at, now())
  WHERE d.id = p_run_id;

  rows_returned := v_rows;
  values_restored := v_vals;
  values_kept := v_kept;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_undo(uuid, uuid) IS
  'Undo Roam''s approvals from one run: every value the run wrote goes back to what mm_spec_history recorded before it (only where the catalogue still holds what the run wrote; a newer value is kept and counted), and the rows return to draft.';

REVOKE ALL ON FUNCTION public.mm_decide_undo(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_undo(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 9. The one writer gains the rule's stamp (same refusals, same per-car refused list, no second write path)
-- ---------------------------------------------------------------------------
-- Body is the live one (version 20261203060759) with three additions: the two optional arguments, the old named spec
-- value kept in `before` (so undo can put it back) and the rule stamp on the row. Every refusal, every branch and the
-- per-car refused_reason are unchanged.
DROP FUNCTION IF EXISTS public.maintenance_manual_spec_approve(uuid, uuid[], uuid);

CREATE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid,
  p_rule_reason text DEFAULT NULL::text,
  p_rule_run uuid DEFAULT NULL::uuid
)
RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean, refused_reason text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_watts text;
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_ids uuid[];
  v_id uuid;
  v_printed integer;
  v_text text;
  v_old text;
  v_target text;
  v_note text;
  v_before jsonb;
  v_after jsonb;
  v_reason text;
  v_newer text;
  v_key text;
  v_new_value text;
  v_written uuid[] := ARRAY[]::uuid[];
  v_other_id uuid;
  v_other_value text;
  v_also text;
  v_spec_old text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', r.manual_id;
  END IF;

  IF r.status <> 'draft' THEN
    RAISE EXCEPTION 'this value is already %', r.status
      USING HINT = 'Only a draft can be approved.';
  END IF;

  v_ids := COALESCE(NULLIF(p_version_ids, ARRAY[]::uuid[]), r.version_ids);
  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'choose at least one version for this value'
      USING HINT = 'A value is written to catalogue versions, never to the whole model.';
  END IF;

  -- Which figure this coolant line is: the engine's, the power control unit's, the intercooler's or the fuel-cell
  -- stack's (BU-ENG-41). Each keeps its own key, so none is ever written over the car's main coolant.
  v_key := public.mm_spec_key_for(r.key, r.applies_to);
  v_new_value := COALESCE(r.value ->> 'value', r.value ->> 'size', r.value ->> 'bulb_ref', '');

  -- L2 (CR-04): the other grades the maker allows. `value` stays one grade; the rest is kept in the note, in the order
  -- the page printed them, without repeating the main grade. NULL when the page printed none.
  IF jsonb_typeof(r.value -> 'also') = 'array' THEN
    SELECT string_agg(btrim(e), ', ' ORDER BY ord)
      INTO v_also
    FROM jsonb_array_elements_text(r.value -> 'also') WITH ORDINALITY AS t(e, ord)
    WHERE btrim(e) <> ''
      AND lower(btrim(e)) <> lower(btrim(v_new_value));
    IF v_also IS NOT NULL THEN
      v_also := 'Also allowed: ' || v_also;
    END IF;
  END IF;

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );

  FOREACH v_id IN ARRAY v_ids LOOP
    -- --- CR-06: a refused car is skipped and reported; it never loses the value for the other cars ------
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := v_reason;
      RETURN NEXT;
      CONTINUE;
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format('a newer edition already gives this figure for that car: %s', v_newer);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- S4 (a): one book, one value per car and key ----------------------------------------------------
    -- A car that already holds a DIFFERENT active value from this same book is refused for THIS car only: writing this
    -- one would silently replace the figure the book itself printed (the 1,843-pair defect), and refusing the whole
    -- value would lose every other car of it. Tyres are exempt: two sizes at one position are two vehicle_tyre rows,
    -- which is the catalogue's own shape.
    IF r.kind <> 'tyre' THEN
      v_other_id := NULL;
      v_other_value := NULL;
      SELECT a.id, COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref', '')
        INTO v_other_id, v_other_value
      FROM public.maintenance_manual_spec_row a
      WHERE a.manual_id = r.manual_id
        AND a.status = 'active'
        AND a.kind = r.kind
        AND a.id <> r.id
        AND public.mm_spec_key_for(a.key, a.applies_to) = v_key
        AND v_id = ANY (a.version_ids)
        AND private.mm_spec_value_core(COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref', ''))
            <> private.mm_spec_value_core(v_new_value)
      LIMIT 1;
      IF v_other_id IS NOT NULL THEN
        -- CR-06, S4: a refused car, exactly like a car the book does not cover. The other cars are still written.
        written_version_id := v_id;
        target_table := NULL;
        old_value := NULL;
        new_value := NULL;
        changed := false;
        refused_reason := format(
          'this book already gives this car %s for %s; this value is %s',
          COALESCE(NULLIF(v_other_value, ''), 'an empty value'),
          v_key,
          COALESCE(NULLIF(v_new_value, ''), 'an empty value')
        );
        RETURN NEXT;
        CONTINUE;
      END IF;
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;
    v_spec_old := NULL;
    refused_reason := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    IF r.kind IN ('fluid', 'fuel')
       AND v_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
      v_target := 'vehicle_catalog';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', r.key;
      END IF;

      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', r.key)
        INTO v_old USING v_id;
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', r.key)
        USING v_text, v_id;

      -- The named spec the same write corrects (an older import), kept so undo can put it back.
      SELECT s.value INTO v_spec_old
      FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;

      v_before := jsonb_build_object('column', r.key, 'value', v_old, 'spec_value', v_spec_old);
      v_after := jsonb_build_object(
        'column', r.key, 'value', v_text, 'spec_key', r.key,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text, v_before, v_after);

      -- The same value kept as a named spec on this version (an older import) takes the maker's number too.
      UPDATE public.catalog_spec_value s
      SET value = v_text,
          evidence_url = 'r2:private/' || m.file_key,
          verified_by = p_actor,
          verified_at = now(),
          trust = 'confirmed',
          trust_route = 'maker_document',
          -- L2: the other allowed grades stay with it ("Also allowed: 5W-30").
          source_note = concat_ws(' ', v_note, v_also)
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- tyres: one row per position and size -------------------------------------------------------
    IF r.kind = 'tyre' THEN
      v_target := 'vehicle_tyre';
      v_text := btrim(COALESCE(r.value ->> 'size', ''));
      IF v_text = '' OR r.key NOT IN ('front', 'rear', 'spare') THEN
        RAISE EXCEPTION 'a tyre value needs a position (front/rear/spare) and a size';
      END IF;

      SELECT concat_ws(' ', t.size, t.pressure_kpa || ' kPa')
        INTO v_old
      FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = v_id
        AND t.position = r.key
      ORDER BY (t.is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false)) DESC, t.size
      LIMIT 1;

      INSERT INTO public.vehicle_tyre (
        vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
        source_note, evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
        NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
        NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
        COALESCE((r.value ->> 'is_optional')::boolean, false),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position, size) DO UPDATE
      SET load_speed_index = EXCLUDED.load_speed_index,
          wheel_size = EXCLUDED.wheel_size,
          pressure_kpa = EXCLUDED.pressure_kpa,
          is_optional = EXCLUDED.is_optional,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'size', v_text,
        'pressure_kpa', r.value ->> 'pressure_kpa',
        'is_optional', COALESCE((r.value ->> 'is_optional')::boolean, false),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := concat_ws(' ', v_text, COALESCE(r.value ->> 'pressure_kpa', '') || ' kPa');
      changed := true;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position -----------------------------------------------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      -- 74-32: the word Unknown is not a bulb; a lamp table that prints only watts is stored as its watts (BU-ENG-57).
      IF v_text ~* '^[[:space:]]*unknown[[:space:]]*$' THEN
        v_text := '';
      END IF;
      v_watts := btrim(regexp_replace(COALESCE(r.value ->> 'wattage_w', r.value ->> 'watts', ''), '[[:space:]]*W$', '', 'i'));
      IF v_text = '' AND v_watts = '' AND NOT COALESCE((r.value ->> 'is_led')::boolean, false) THEN
        RAISE EXCEPTION 'a bulb value needs the bulb or the wattage the page prints';
      END IF;

      SELECT NULLIF(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W'), '') INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = r.key;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(v_watts, ''),
        COALESCE((r.value ->> 'is_led')::boolean, false),
        NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position) DO UPDATE
      SET bulb_ref = EXCLUDED.bulb_ref,
          wattage_w = EXCLUDED.wattage_w,
          is_led = EXCLUDED.is_led,
          grade_note = EXCLUDED.grade_note,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'bulb_ref', v_text,
        'wattage_w', NULLIF(v_watts, ''),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := NULLIF(concat_ws(' ', NULLIF(v_text, ''), NULLIF(v_watts, '') || ' W'), '');
      changed := v_old IS DISTINCT FROM new_value;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- everything else is a named spec value on the version ---------------------------------------
    v_target := 'catalog_spec_value';
    v_text := btrim(COALESCE(r.value ->> 'value', ''));
    IF v_text = '' THEN
      RAISE EXCEPTION 'the value for % is empty', v_key;
    END IF;

    SELECT s.value INTO v_old
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.spec_key = v_key AND s.vehicle_catalog_id = v_id;

    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    ) VALUES (
      v_key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
      'confirmed', 'maker_document',
      -- L2: the page's own note, then the maker's other allowed grades.
      v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
    )
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value,
        evidence_url = EXCLUDED.evidence_url,
        verified_by = EXCLUDED.verified_by,
        verified_at = EXCLUDED.verified_at,
        trust = EXCLUDED.trust,
        trust_route = EXCLUDED.trust_route,
        source_note = EXCLUDED.source_note;

    v_after := jsonb_build_object(
      'spec_key', v_key, 'value', v_text,
      'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
      'printed_page', v_printed, 'spec_row_id', r.id
    );
    written_version_id := v_id;
    target_table := v_target;
    old_value := v_old;
    new_value := v_text;
    changed := v_old IS DISTINCT FROM v_text;
    PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
      jsonb_build_object('spec_key', v_key, 'value', v_old), v_after);
    v_written := v_written || v_id;
    RETURN NEXT;
  END LOOP;

  -- The row goes live for the cars actually written. Every car refused (or a value that wrote nothing) leaves it a
  -- draft, so it stays on the check screen with its reasons instead of disappearing as an approved value.
  IF cardinality(v_written) > 0 THEN
    UPDATE public.maintenance_manual_spec_row
    SET status = 'active',
        confidence = 'confirmed',
        version_ids = v_written,
        verified_by = p_actor,
        verified_at = now(),
        -- WHO = rule: the decide step leaves its test and its run here; a person's approval clears them.
        approved_by_rule = p_rule_reason IS NOT NULL,
        approval_reason = p_rule_reason,
        approval_run_id = p_rule_run,
        updated_at = now()
    WHERE id = p_spec_id;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';


-- ============================================================================
-- READ-ONLY VERIFICATION (safe to run again; nothing here writes)
-- ============================================================================

-- 1. The decide step's stamp and the second read are on the value row.
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'maintenance_manual_spec_row'
  and column_name in ('approved_by_rule', 'approval_reason', 'approval_run_id', 'second_read')
order by column_name;

-- 2. The normal ranges, one row per key.
select key, min_value, max_value, unit from public.mm_spec_range order by key;
select count(*) as ranges from public.mm_spec_range;

-- 3. The decision functions exist with the expected arguments.
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('mm_decide_classify', 'mm_decide_spec_row', 'mm_decide_reasons', 'mm_decide_other_book',
                    'mm_second_read_save', 'mm_decide_run_start', 'mm_decide_run_finish', 'mm_decide_books_ready',
                    'mm_decide_undo', 'mm_decide_run_add', 'maintenance_manual_spec_approve')
order by p.proname;

-- 4. Every new function is service_role only (no anon, no authenticated).
select p.proname, r.rolname as granted_to
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(p.proacl) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public'
  and p.proname in ('mm_decide_classify', 'mm_decide_spec_row', 'mm_decide_reasons', 'mm_decide_other_book',
                    'mm_second_read_save', 'mm_decide_run_start', 'mm_decide_run_finish', 'mm_decide_books_ready',
                    'mm_decide_undo', 'mm_decide_run_add', 'maintenance_manual_spec_approve')
order by p.proname, r.rolname;

-- 5. The switch is off today (a missing key = off; the panel turns it on).
select key, value from public.kv_store_37f42386 where key = 'maintenance_manual:settings';

-- 6. A first, read-only read of the decision over the first 500 waiting values: what it would do.
select verdict, test, coalesce(code, '-') as code, count(*) as values
from public.mm_decide_classify(null, null, null, 500)
group by 1, 2, coalesce(code, '-')
order by 1, 2, 3;

-- 7. The same, in the owner's numbers: how many it would approve, how many wait, how many need a second read.
select
  count(*) filter (where verdict = 'approve') as would_approve,
  count(*) filter (where verdict = 'wait') as would_wait,
  count(*) filter (where needs_second_read) as need_a_second_read
from public.mm_decide_classify(null, null, null, 500);

-- 8. The run table and the undo are there.
select to_regclass('public.mm_decide_run') is not null as run_table,
       to_regprocedure('public.mm_decide_undo(uuid,uuid)') is not null as undo_function;

-- The logbook line (the owner's paste is never recorded by the editor; this is what makes CI's version list match):
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261203070119', 'mm_step3_decide')
ON CONFLICT (version) DO NOTHING;

commit;