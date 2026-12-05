-- ============================================================================
-- R3-03 + R3-04 (3 Dec 2026) - PASTE THIS into the Supabase SQL editor of project csfllzzastacofsvcdsc.
-- Source: supabase/migrations/20261203134752_mm_step3_range_and_copies.sql (unchanged below), then read-only checks,
-- then the logbook line, then commit. Read-only functions only: no data changes, the switch is untouched.
-- ============================================================================

begin;
-- R3-03 + R3-04 (3 Dec 2026, Claude's live check of step 3) - docs/manuals-self-running-audit.md.
--
-- R3-03: the "second book agrees" test counted a copy of the SAME edition (same edition date, same page count:
--        Passo / Passo 2018, Voxy 2022 / 2023, Roomy x2) as a second book. A copy is now not a second book, for the
--        decision, for the reason's book title and for mm_decide_other_book.
-- R3-04: a second book skipped the normal-range test, so two editions repeating one misread passed (Corolla Sport
--        2021 + 2023 washer 0.25 L). A plain number outside its key's normal range now always waits.
--
-- Read-only functions only; nothing is written. The bodies are step 3's (20261203070119) with only these lines added.

CREATE OR REPLACE FUNCTION public.mm_decide_same_edition(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT COALESCE((
    SELECT public.mm_edition_date(a.id) IS NOT DISTINCT FROM public.mm_edition_date(b.id)
       AND a.page_count = b.page_count
    FROM public.maintenance_manual a, public.maintenance_manual b
    WHERE a.id = p_a AND b.id = p_b
  ), false);
$fn$;

COMMENT ON FUNCTION public.mm_decide_same_edition(uuid, uuid) IS
  'True when two books are copies of one edition (same edition date and page count): such a copy never counts as a second book.';

REVOKE ALL ON FUNCTION public.mm_decide_same_edition(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_same_edition(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mm_decide_classify(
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
            -- R3-03: a copy of the same edition is the same book, not a second one.
            AND NOT public.mm_decide_same_edition(x.manual_id, p.manual_id)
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
        -- R3-04: a figure outside the normal range always waits, even when another book prints it (two editions of
        -- one book repeat the same misread: Corolla Sport washer 0.25 L).
        WHEN f.has_range AND f.num IS NOT NULL AND NOT f.in_range THEN 'out_of_range'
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
        AND NOT public.mm_decide_same_edition(o.manual_id, r.manual_id)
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
      reason := format('%s is outside the normal range for %s (%s-%s %s), so it waits for a person even if another book prints it.',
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
   AND NOT public.mm_decide_same_edition(c.manual_id, w.manual_id)
  JOIN public.maintenance_manual m ON m.id = c.manual_id
  ORDER BY w.id, m.title;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_other_book(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_other_book(uuid[]) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- READ-ONLY CHECKS
-- ============================================================================

-- 1. Corolla Sport washer 0.25 L now waits (expect 0 rows with verdict approve).
select c.verdict, c.code, c.value_text, m.title
from public.maintenance_manual_spec_row s
join public.maintenance_manual m on m.id = s.manual_id
cross join lateral public.mm_decide_classify(null, s.id, null, null) c
where s.status = 'draft' and s.kind = 'fluid' and s.value ->> 'value' = '0.25'
  and public.mm_spec_key_for(s.key, s.applies_to) = 'washer_capacity_l';

-- 2. In the first 3,000 waiting values: no approval outside its range, no approval backed only by a copy (expect 0, 0).
with a as (
  select c.*, s.value from public.mm_decide_classify(null, null, null, 3000) c
  join public.maintenance_manual_spec_row s on s.id = c.spec_row_id
  where c.verdict = 'approve'
)
select
  (select count(*) from a join public.mm_spec_range g on g.key = case when a.kind = 'tyre' then 'tyre_pressure_kpa' else a.spec_key end
    where private.mm_spec_number(a.kind, a.value) not between g.min_value and g.max_value) as approved_out_of_range,
  (select count(*) from a join public.mm_decide_other_book((select array_agg(spec_row_id) from a where test = 'second_book')) o
     on o.spec_row_id = a.spec_row_id
    where public.mm_decide_same_edition(o.manual_id, a.manual_id)) as approved_by_a_copy,
  (select count(*) from a) as would_approve_in_first_3000;

INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261203134752', 'mm_step3_range_and_copies')
ON CONFLICT (version) DO NOTHING;

commit;
