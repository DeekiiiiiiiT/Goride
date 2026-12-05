-- ============================================================================
-- Step 4a / G8 PASTE - docs/manuals-self-running-audit.md. Paste this WHOLE file into the GoRide SQL editor
-- (project csfllzzastacofsvcdsc) as one transaction, AFTER the R3-06 paste. It is the committed migration
-- supabase/migrations/20261203145157_mm_step4a_g8.sql, unchanged, plus the read-only checks and the logbook line.
-- Nothing in it deletes or overwrites a live catalogue value.
-- ============================================================================

begin;
-- Step 4a / G8 (3 Dec 2026, 14:51 UTC) - docs/manuals-self-running-audit.md "Step 4a - two books disagree".
--
-- Live 3 Dec: 3,852 values waited as "another book disagrees". Of those, ~59% were tyres (73% of those differed only
-- because the other book prints ANOTHER SIZE at that position), the fluid names were the same maker code written with
-- different wrapper words ("ATF WS" / "Auto Fluid WS"), and most of the rest were an older vs a newer edition of the
-- SAME market - and the newer-edition test only looked at ACTIVE values, so two drafts blocked each other.
--
-- Four fixes, one each:
--   G8-1 Tyres: another book's tyre clashes only when it is the SAME size at the same position with a DIFFERENT
--        pressure. Another size is never a clash; it goes on the car as one more allowed size (vehicle_tyre already
--        holds one row per position + size, so nothing new is stored).
--   G8-2 Fluid names: private.mm_spec_value_core compares a fluid by the maker's code - "Auto Fluid" is "ATF", the
--        wrapper words ("Toyota Genuine", "Type") never decide a clash. The two TypeScript copies are changed with it.
--   G8-3 Newer edition wins: for one car + key, when two books of the SAME market cover that car and differ, the newer
--        edition (mm_edition_date, then uploaded_at) decides, whether its value is draft or ACTIVE. The older value is
--        set aside for that car (set_aside_kind = 'newer_edition', kept, still on the check screen with both books
--        named) when a newer edition covers every car it claims. Different markets never decide for each other.
--        The newer value still has to pass the rest of the rule (proved, range, backup) before it goes live.
--   G8-4 Already live from the old book: where an older value is live and a newer edition prints a different figure,
--        the newer draft is approved by the SAME writer (maintenance_manual_spec_approve): history kept, mm_decide_undo
--        works. Nothing overwrites a catalogue value outside that writer.
--
-- The rule is still ONE read-only function, public.mm_decide_classify; the only catalogue writer is still
-- public.maintenance_manual_spec_approve. The apply functions gain only the "set aside" marker on the older row.

-- ---------------------------------------------------------------------------
-- G8-2: a fluid is compared by the maker's code
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mm_spec_value_core(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  WITH v AS (
    SELECT lower(regexp_replace(btrim(COALESCE(p_value, '')), '\s+', ' ', 'g')) AS t
  ), g AS (
    SELECT (regexp_match((SELECT t FROM v), '(\d{1,2})\s*w\s*-\s*(\d{2})'))[1] AS a,
           (regexp_match((SELECT t FROM v), '(\d{1,2})\s*w\s*-\s*(\d{2})'))[2] AS b
  )
  SELECT CASE
    WHEN (SELECT t FROM v) = '' THEN ''
    -- a number is its number: 4.6 and 4.60 are one figure
    WHEN (SELECT t FROM v) ~ '^\d+(\.\d+)?$' THEN trim_scale((SELECT t FROM v)::numeric)::text
    -- a viscosity grade is the grade, whatever the brand printed beside it
    WHEN (SELECT a FROM g) IS NOT NULL THEN (SELECT a FROM g) || 'w-' || (SELECT b FROM g)
    -- a fuel is its own words
    WHEN (SELECT t FROM v) ~ '\m(regular|premium|unleaded|leaded|diesel|electric|hybrid|lpg|e85|e100|cng)\M' THEN
      'fuel:' || array_to_string(ARRAY(
        SELECT w FROM unnest(ARRAY['regular', 'premium', 'unleaded', 'leaded', 'diesel', 'electric', 'hybrid', 'lpg', 'e85', 'e100', 'cng']) AS w
        WHERE (SELECT t FROM v) ~ ('\m' || w || '\M')
      ), ' ')
    ELSE btrim(regexp_replace(
      -- G8-2: the wrapper words go ("Toyota Genuine", "Type", "or equivalent"), then "auto" is read as ATF:
      -- "Toyota Genuine Auto Fluid WS" becomes "atf ws", the same code as "Toyota Genuine ATF WS".
      regexp_replace(
        regexp_replace((SELECT t FROM v), '\m(toyota|genuine|castle|motor oil|engine oil|gear oil|oil|fluid|type|or equivalent)\M', ' ', 'g'),
        '\mauto\M', 'atf', 'g'),
      '[^a-z0-9]+', ' ', 'g'))
  END
$fn$;

COMMENT ON FUNCTION private.mm_spec_value_core(text) IS
  'The maker code two values are compared by (S3 + G8-2): a number its number, a grade its grade, a fuel its fuel, a fluid its code ("Auto Fluid" = ATF). Used only to compare, never to store. Keep in step with specValueCore in packages/vehicle-catalog-core/src/manualPlacement.ts and supabase/functions/_fleet-server/manual_placement.ts.';

-- ---------------------------------------------------------------------------
-- G8-1 / G8-3: is the other book older (same market)? Is it a newer edition that differs?
-- ---------------------------------------------------------------------------
-- True only when both books are the same market and p_older is the older edition (mm_edition_date, then uploaded_at).
-- An unknown or different market is never "older": those books keep waiting for a person.
CREATE OR REPLACE FUNCTION public.mm_decide_older_same_market(p_older uuid, p_newer uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM public.maintenance_manual a
    JOIN public.maintenance_manual b ON b.id = p_newer
    WHERE a.id = p_older
      AND a.market IS NOT NULL
      AND b.market IS NOT NULL
      AND upper(btrim(a.market)) = upper(btrim(b.market))
      AND (public.mm_edition_date(a.id), a.uploaded_at) < (public.mm_edition_date(b.id), b.uploaded_at)
      -- R3-03: a re-upload of the SAME edition (same edition date and page count) is a copy, not a newer edition.
      AND NOT public.mm_decide_same_edition(a.id, b.id)
  );
$fn$;

COMMENT ON FUNCTION public.mm_decide_older_same_market(uuid, uuid) IS
  'G8-3: true when the first book is an older edition of the SAME market as the second. Such a book never decides for the newer one.';

REVOKE ALL ON FUNCTION public.mm_decide_older_same_market(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_older_same_market(uuid, uuid) TO service_role;

-- The title of a NEWER edition (same market, covers the car) that prints a DIFFERENT value for this kind + key, from a
-- draft OR active row. NULL when no newer edition disagrees. For a tyre, "different" is the same size at the same
-- position with another pressure (G8-1); another size is never a disagreement.
CREATE OR REPLACE FUNCTION public.mm_decide_newer_edition(p_spec_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT o.title
  FROM public.maintenance_manual_spec_row r
  JOIN public.maintenance_manual m ON m.id = r.manual_id
  JOIN public.maintenance_manual_spec_row a
    ON a.id <> r.id
   AND a.status IN ('draft', 'active')
   AND a.kind = r.kind
   -- Claude R3-07: the RESOLVED key (engine coolant, power-unit coolant and intercooler coolant share the raw key
   -- coolant_capacity_l; comparing raw keys made C-HR 2020's engine 6.5 L "disagree" with C-HR 2019's intercooler 1.9 L).
   AND public.mm_spec_key_for(a.key, a.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
   AND p_car_id = ANY (a.version_ids)
  JOIN public.maintenance_manual o
    ON o.id = a.manual_id
   AND o.status <> 'rejected'
   AND o.market = m.market
  WHERE r.id = p_spec_id
    AND public.mm_manual_covers_car(o.id, p_car_id) IS NULL
    AND (public.mm_edition_date(o.id), o.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
    -- R3-03: a copy of this book (same edition date and page count) is not a newer edition.
    AND NOT public.mm_decide_same_edition(o.id, m.id)
    -- Claude R3-08: the newer book does not ALSO print this same value for the car. A book can print two pressures
    -- for one tyre size (HiAce rear 195/80R15: 350 and 425 kPa by load); each of the older book's pressures is then
    -- printed by the newer book too, so neither is overruled.
    AND NOT EXISTS (
      SELECT 1
      FROM public.maintenance_manual_spec_row b
      WHERE b.manual_id = o.id
        AND b.status IN ('draft', 'active')
        AND b.kind = r.kind
        AND public.mm_spec_key_for(b.key, b.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
        AND p_car_id = ANY (b.version_ids)
        AND CASE
          WHEN r.kind = 'tyre' THEN
            upper(regexp_replace(COALESCE(r.value ->> 'size', ''), '\s+', '', 'g'))
              = upper(regexp_replace(COALESCE(b.value ->> 'size', ''), '\s+', '', 'g'))
            AND NULLIF(regexp_replace(COALESCE(r.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
                IS NOT DISTINCT FROM
                NULLIF(regexp_replace(COALESCE(b.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
          ELSE
            private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
              = private.mm_spec_value_core(private.mm_spec_value_text(b.kind, b.value))
        END
    )
    AND CASE
      WHEN r.kind = 'tyre' THEN
        upper(regexp_replace(COALESCE(r.value ->> 'size', ''), '\s+', '', 'g'))
          = upper(regexp_replace(COALESCE(a.value ->> 'size', ''), '\s+', '', 'g'))
        AND NULLIF(regexp_replace(COALESCE(r.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
            IS DISTINCT FROM
            NULLIF(regexp_replace(COALESCE(a.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
      ELSE
        private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
          <> private.mm_spec_value_core(private.mm_spec_value_text(a.kind, a.value))
    END
  ORDER BY public.mm_edition_date(o.id) DESC, o.uploaded_at DESC
  LIMIT 1;
$fn$;

COMMENT ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) IS
  'G8-3: the newer edition (same market, covers the car, draft or active) that prints a DIFFERENT value for this kind+key, or NULL. A tyre only differs at the same size with another pressure (G8-1).';

REVOKE ALL ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- The decision: G8-1 + G8-3 in the one read-only function
-- ---------------------------------------------------------------------------
-- The return columns change (set_aside added), so the old function must go first. Its only callers,
-- mm_decide_spec_row and private.mm_decide_apply_book, are re-created below in this same transaction.
DROP FUNCTION IF EXISTS public.mm_decide_classify(uuid, uuid, uuid, integer);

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
  needs_second_read boolean,
  set_aside boolean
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
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           private.mm_spec_number(s.kind, s.value) AS num,
           -- G8-1: a tyre is compared by the SIZE at its position and then by the pressure.
           CASE WHEN s.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN s.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(s.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND (p_spec_id IS NULL OR s.id = p_spec_id)
      AND (p_manual_id IS NULL OR s.manual_id = p_manual_id)
      AND (p_after IS NULL OR s.id > p_after)
    ORDER BY s.id
    LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, p_limit) END
  ),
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
  scope AS (
    SELECT DISTINCT p.kind, p.spec_key, car
    FROM proved p, unnest(p.version_ids) AS car
  ),
  claims AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           public.mm_spec_key_for(s.key, s.applies_to) AS spec_key,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           CASE WHEN s.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN s.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(s.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure,
           vc AS car
    FROM public.maintenance_manual_spec_row s
    JOIN unnest(s.version_ids) AS vc ON true
    WHERE s.status IN ('draft', 'active')
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre')
      AND EXISTS (
        SELECT 1 FROM scope sc
        WHERE sc.car = vc
          AND sc.kind = s.kind
          AND sc.spec_key = public.mm_spec_key_for(s.key, s.applies_to)
      )
  ),
  -- G8-3: for each proved value + car, does a NEWER edition of the same market print a different value?
  proved_cars AS (
    SELECT p.id, p.version_ids, p.kind, p.spec_key, p.manual_id, p.core, p.tyre_size, p.tyre_pressure, c AS car
    FROM proved p, unnest(p.version_ids) AS c
    WHERE p.proved
  ),
  newer AS (
    SELECT pc.id AS row_id,
           bool_or(ne.title IS NOT NULL) AS newer_edition,
           COALESCE(bool_and(ne.title IS NOT NULL), false) AS set_aside
    FROM proved_cars pc
    CROSS JOIN LATERAL (SELECT public.mm_decide_newer_edition(pc.id, pc.car) AS title) ne
    GROUP BY pc.id
  ),
  flags AS (
    SELECT p.*,
           COALESCE(n.newer_edition, false) AS newer_edition,
           COALESCE(n.set_aside, false) AS set_aside,
           f.*
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        (p.kind <> 'tyre' AND EXISTS (
          SELECT 1 FROM claims x
          WHERE x.id <> p.id
            AND x.manual_id = p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND x.core <> p.core
        )) AS clash_same_book,
        -- G8-1: a tyre clashes only at the SAME size with a DIFFERENT pressure; another size never clashes.
        -- G8-3: an OLDER edition of the same market never decides for this book, so it is not a clash.
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND CASE
              WHEN p.kind = 'tyre' THEN
                x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
              ELSE x.core <> p.core
            END
            AND NOT public.mm_decide_older_same_market(x.manual_id, p.manual_id)
        ) AS clash_other_book,
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND CASE
              WHEN p.kind = 'tyre' THEN
                x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                AND x.tyre_pressure IS NOT DISTINCT FROM p.tyre_pressure
              ELSE x.core = p.core
            END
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
              ), '')) = p.core
            WHEN p.kind = 'tyre' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_tyre t
                WHERE t.vehicle_catalog_id = c
                  AND t.position = p.key
                  AND upper(regexp_replace(t.size, '\s+', '', 'g')) IS NOT DISTINCT FROM p.tyre_size
                  AND t.pressure_kpa IS NOT DISTINCT FROM p.tyre_pressure
              )
            ELSE
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value s
                WHERE s.scope = 'variant'
                  AND s.spec_key = p.spec_key
                  AND s.vehicle_catalog_id = c
                  AND private.mm_spec_value_core(s.value) = p.core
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
         (d.code = 'needs_second_read') AS needs_second_read,
         (d.code = 'newer_edition' AND d.set_aside) AS set_aside
  FROM decided d
  ORDER BY d.id;
$fn$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide step (G1/G7/G8), read-only: per draft value, approve with the test that passed, wait with its reason, or second_read; set_aside says the whole value was set aside because a newer edition decides for every car it claims.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- The plain sentence for a value a newer edition decides (both books named)
-- ---------------------------------------------------------------------------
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

  IF c.verdict = 'approve' THEN
    IF c.test = 'second_book' THEN
      SELECT mm2.title INTO v_book
      FROM public.maintenance_manual_spec_row o
      JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
      WHERE o.manual_id <> r.manual_id
        AND o.status IN ('draft', 'active')
        AND o.kind = r.kind
        AND public.mm_spec_key_for(o.key, o.applies_to) = c.spec_key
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
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM unnest(r.version_ids) AS car
    JOIN public.maintenance_manual_spec_row o
      ON o.status IN ('draft', 'active')
     AND o.kind = r.kind
     AND public.mm_spec_key_for(o.key, o.applies_to) = c.spec_key
     AND o.manual_id <> r.manual_id
     AND car = ANY (o.version_ids)
     AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
         <> private.mm_spec_value_core(c.value_text)
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id AND mm2.status <> 'rejected'
    JOIN public.maintenance_manual m ON m.id = r.manual_id AND m.market = mm2.market
    WHERE public.mm_manual_covers_car(mm2.id, car) IS NULL
      AND (public.mm_edition_date(mm2.id), mm2.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
      AND NOT public.mm_decide_same_edition(mm2.id, m.id)
      AND mm2.title = public.mm_decide_newer_edition(r.id, car)
    ORDER BY public.mm_edition_date(mm2.id) DESC, mm2.uploaded_at DESC
    LIMIT 1;
    reason := format(
      'The newer edition %s gives %s for this car, so it decides there; this value is set aside for that car and kept here, with both books named.',
      COALESCE(v_book, 'of this book'),
      COALESCE(NULLIF(v_other_value, ''), 'another value'));
  ELSIF c.code = 'cross_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id <> r.manual_id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND public.mm_spec_key_for(o.key, o.applies_to) = c.spec_key
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
    ORDER BY mm2.title
    LIMIT 1;
    reason := format('Another book disagrees: %s gives %s for %s, this book gives %s. Different markets never decide for each other, so it waits for a person.',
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

-- ---------------------------------------------------------------------------
-- G8-3: the apply marks the older value "set aside for a newer edition" (kept, still on the check screen)
-- ---------------------------------------------------------------------------
-- Body is R3-06's (20261203144523) with one addition: a value the rule sets aside because a newer edition covers
-- EVERY car it claims gets set_aside_kind = 'newer_edition'. Nothing else changes, and the only catalogue writer is
-- still maintenance_manual_spec_approve.
CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (approved integer, waited integer, second_reads_needed integer, truncated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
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
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
BEGIN
  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside
    FROM public.mm_decide_classify(p_manual_id, NULL, NULL, v_limit) c
    ORDER BY c.spec_row_id
  LOOP
    v_seen := v_seen + 1;

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

      IF v_row.test = 'second_book' THEN
        SELECT o.title INTO v_title
        FROM public.mm_decide_other_book(ARRAY[v_row.spec_row_id]) o
        LIMIT 1;
        v_reason := 'second book ' || COALESCE(v_title, 'another book');
      ELSIF v_row.test = 'catalogue' THEN
        v_reason := 'catalogue already holds it';
      ELSE
        v_reason := 'range + second read';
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

    ELSIF v_row.verdict = 'second_read' THEN
      v_needed := v_needed + 1;
    ELSE
      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.code = 'newer_edition' AND COALESCE(v_row.set_aside, false) THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      END IF;
      v_waited := v_waited + 1;
    END IF;
  END LOOP;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := (v_seen >= v_limit);
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claude R3-07 / R3-08: approve's own per-car refusal, same two fixes
-- ---------------------------------------------------------------------------
-- The live mm_newer_edition_value compared RAW keys and refused on ANY newer active value, even an equal one, so with
-- step 3's live values it held back correct figures (C-HR 2019 intercooler 1.9 L refused because C-HR 2020's engine
-- coolant is live). It now refuses only when a newer edition gives this car a DIFFERENT value under the same resolved
-- key and does not also print this one; it answers exactly what public.mm_decide_newer_edition answers.
CREATE OR REPLACE FUNCTION public.mm_newer_edition_value(p_spec_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT public.mm_decide_newer_edition(p_spec_id, p_car_id);
$fn$;

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- Read-only checks: every line must be true.
-- ----------------------------------------------------------------------------
select
  private.mm_spec_value_core('Toyota Genuine ATF WS') = private.mm_spec_value_core('Toyota Genuine Auto Fluid WS') as atf_ws_is_auto_fluid_ws,
  private.mm_spec_value_core('ATF Type T-IV') = private.mm_spec_value_core('Auto Fluid T-IV') as atf_tiv_is_auto_fluid_tiv,
  private.mm_spec_value_core('CVT Fluid FE') <> private.mm_spec_value_core('Toyota CVT Fluid TC') as cvt_fe_is_not_tc,
  to_regprocedure('public.mm_decide_newer_edition(uuid,uuid)') is not null as newer_edition_helper,
  to_regprocedure('public.mm_decide_older_same_market(uuid,uuid)') is not null as older_same_market_helper,
  pg_get_functiondef('public.mm_decide_classify(uuid,uuid,uuid,integer)'::regprocedure) like '%set_aside boolean%' as classify_has_set_aside;

-- Logbook: record the version (the committed migration must NOT contain this line).
insert into supabase_migrations.schema_migrations (version, name) values ('20261203145157', 'mm_step4a_g8') on conflict (version) do nothing;

commit;