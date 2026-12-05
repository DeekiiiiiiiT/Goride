-- Step 4b speed fix (R4b-02), Claude, 3 Dec 2026.
-- After the 4b paste, classifying one bulb book took more than 25 s (the walk budget is 10 s a call):
--   1. private.mm_spec_key_of carried SET search_path, so Postgres could not fold it into the caller and re-planned
--      private.mm_bulb_position_for on EVERY call (1.46 ms a call instead of 0.12 ms, measured on live).
--      Recreated without the SET clause, so it is inlined. Every name in it is schema-qualified and = is
--      pg_catalog's, so the search path cannot change what it does.
--   2. mm_decide_classify's "claims" read every draft/active value in the library (36,023 value-cars) on every call.
--      It now reads only values whose cars overlap this run's cars (GIN index). Biggest bulb book: 90 ms.
-- Nothing else changes: same tests, same verdicts.

CREATE OR REPLACE FUNCTION private.mm_spec_key_of(p_kind text, p_key text, p_applies_to text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT CASE
    WHEN p_kind OPERATOR(pg_catalog.=) 'bulb' THEN COALESCE(private.mm_bulb_position_for(p_key, p_applies_to), p_key)
    ELSE public.mm_spec_key_for(p_key, p_applies_to)
  END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_key_of(text, text, text) IS
  'The key a value is grouped and compared by: for a bulb its position code (or the printed name when Roam does not know the lamp), otherwise public.mm_spec_key_for. No SET search_path on purpose (R4b-02): it must be inlined, or each call re-plans mm_bulb_position_for.';

REVOKE ALL ON FUNCTION private.mm_spec_key_of(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_spec_key_of(text, text, text) TO service_role;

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
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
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
           -- G9-4: a bulb is no longer refused for being a bulb. It needs a position code to be placed; without one
           -- the value waits with `unknown_lamp`, and the sentence names the printed lamp.
           (r.kind <> 'bulb' OR private.mm_bulb_position_for(r.key, r.applies_to) IS NOT NULL) AS ok_position,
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
           (c.ok_position AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved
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
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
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
      -- G9-4: bulbs are in, so a second book can agree with this one lamp for lamp and bulb for bulb.
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
      -- R4b-02: only values for the cars this run is about (GIN mm_spec_row_version_ids_gin), never the whole library.
      AND s.version_ids && (SELECT array_agg(DISTINCT sc.car) FROM scope sc)
      AND EXISTS (
        SELECT 1 FROM scope sc
        WHERE sc.car = vc
          AND sc.kind = s.kind
          AND sc.spec_key = private.mm_spec_key_of(s.kind, s.key, s.applies_to)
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
            -- G9-4: the car already holds this very bulb under the position code (one row per car and lamp).
            WHEN p.kind = 'bulb' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_bulb vb
                WHERE vb.vehicle_catalog_id = c
                  AND vb.position = p.spec_key
                  AND private.mm_spec_value_core(private.mm_bulb_value_text(vb.bulb_ref, vb.wattage_w)) = p.core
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
        -- G9-4: a bulb with no position code waits here, and says which lamp it could not place.
        WHEN NOT f.ok_position THEN 'unknown_lamp'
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
  'The decide step (G1/G7/G8/G9), read-only: per draft value, approve with the test that passed, wait with its reason, or second_read; set_aside says the whole value was set aside because a newer edition decides for every car it claims. A bulb with no position code waits with unknown_lamp.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203183925', 'mm_step4b_speed') ON CONFLICT (version) DO NOTHING;

SELECT 'R4b-02 applied' AS result;
