-- Paste into the Supabase SQL editor (GoRide, csfllzzastacofsvcdsc). One block: all or nothing. Switch OFF first.
begin;

-- R3-10 (3 Dec): the walk timed out (30 s statement limit) after 12 books. mm_decide_newer_edition took ~110 ms per
-- value and car: Postgres planned it from the books side, walking every book of the market (561 JP) and running
-- mm_manual_covers_car on each. Now it finds the few values that print this kind + key for this car FIRST (new index
-- on version_ids), then checks only their books. Same answers: compared with the old function on 273 live
-- value/car pairs (23 set aside), 0 differences. ~10x faster before the index.

CREATE INDEX IF NOT EXISTS mm_spec_row_version_ids_gin
  ON public.maintenance_manual_spec_row USING gin (version_ids);

CREATE OR REPLACE FUNCTION public.mm_decide_newer_edition(p_spec_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH r0 AS MATERIALIZED (
    SELECT r.id, r.kind, r.value, m.id AS mid, m.market, m.uploaded_at,
           public.mm_spec_key_for(r.key, r.applies_to) AS rkey,
           public.mm_edition_date(m.id) AS red
    FROM public.maintenance_manual_spec_row r
    JOIN public.maintenance_manual m ON m.id = r.manual_id
    WHERE r.id = p_spec_id
  ),
  -- The few values that print this kind + key for this car (index on version_ids), found FIRST. Planning from the
  -- books side made Postgres walk every book of the market and run mm_manual_covers_car on each (~110 ms a pair, R3-10).
  cand AS MATERIALIZED (
    SELECT a.manual_id
    FROM r0
    JOIN public.maintenance_manual_spec_row a
      ON a.version_ids @> ARRAY[p_car_id]
     AND a.id <> r0.id
     AND a.manual_id <> r0.mid
     AND a.status IN ('draft', 'active')
     AND a.kind = r0.kind
     -- A resolved key comes from the same raw key, or from coolant_capacity_l (mm_spec_key_for only splits that one).
     AND a.key IN (r0.rkey, 'coolant_capacity_l')
     -- Claude R3-07: the RESOLVED key (engine coolant, power-unit coolant and intercooler coolant share the raw key
     -- coolant_capacity_l; comparing raw keys made C-HR 2020's engine 6.5 L "disagree" with C-HR 2019's intercooler 1.9 L).
     AND public.mm_spec_key_for(a.key, a.applies_to) = r0.rkey
    WHERE CASE
      WHEN r0.kind = 'tyre' THEN
        upper(regexp_replace(COALESCE(r0.value ->> 'size', ''), '\s+', '', 'g'))
          = upper(regexp_replace(COALESCE(a.value ->> 'size', ''), '\s+', '', 'g'))
        AND NULLIF(regexp_replace(COALESCE(r0.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
            IS DISTINCT FROM
            NULLIF(regexp_replace(COALESCE(a.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
      ELSE
        private.mm_spec_value_core(private.mm_spec_value_text(r0.kind, r0.value))
          <> private.mm_spec_value_core(private.mm_spec_value_text(a.kind, a.value))
    END
  )
  SELECT o.title
  FROM r0
  JOIN (SELECT DISTINCT c.manual_id FROM cand c) a ON true
  JOIN public.maintenance_manual o
    ON o.id = a.manual_id
   AND o.status <> 'rejected'
   AND o.market = r0.market
  WHERE public.mm_manual_covers_car(o.id, p_car_id) IS NULL
    AND (public.mm_edition_date(o.id), o.uploaded_at) > (r0.red, r0.uploaded_at)
    -- R3-03: a copy of this book (same edition date and page count) is not a newer edition.
    AND NOT public.mm_decide_same_edition(o.id, r0.mid)
    -- Claude R3-08: the newer book does not ALSO print this same value for the car. A book can print two pressures
    -- for one tyre size (HiAce rear 195/80R15: 350 and 425 kPa by load); each of the older book's pressures is then
    -- printed by the newer book too, so neither is overruled.
    AND NOT EXISTS (
      SELECT 1
      FROM public.maintenance_manual_spec_row b
      WHERE b.manual_id = o.id
        AND b.status IN ('draft', 'active')
        AND b.kind = r0.kind
        AND b.key IN (r0.rkey, 'coolant_capacity_l')
        AND public.mm_spec_key_for(b.key, b.applies_to) = r0.rkey
        AND b.version_ids @> ARRAY[p_car_id]
        AND CASE
          WHEN r0.kind = 'tyre' THEN
            upper(regexp_replace(COALESCE(r0.value ->> 'size', ''), '\s+', '', 'g'))
              = upper(regexp_replace(COALESCE(b.value ->> 'size', ''), '\s+', '', 'g'))
            AND NULLIF(regexp_replace(COALESCE(r0.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
                IS NOT DISTINCT FROM
                NULLIF(regexp_replace(COALESCE(b.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
          ELSE
            private.mm_spec_value_core(private.mm_spec_value_text(r0.kind, r0.value))
              = private.mm_spec_value_core(private.mm_spec_value_text(b.kind, b.value))
        END
    )
  ORDER BY public.mm_edition_date(o.id) DESC, o.uploaded_at DESC
  LIMIT 1;
$fn$;

COMMENT ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) IS
  'G8-3: the newer edition (same market, covers the car, draft or active) that prints a DIFFERENT value for this kind+key, or NULL. A tyre only differs at the same size with another pressure (G8-1).';

REVOKE ALL ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203155206', 'mm_newer_edition_fast') ON CONFLICT (version) DO NOTHING;

commit;

-- Check: one heavy book decided read-only, with its time (should be well under 2 seconds).
select count(*) as rows_decided, round(extract(epoch from clock_timestamp() - now()) * 1000) as ms
from public.mm_decide_classify('0948c294-9a13-44d6-b54d-79e278c58b1c'::uuid, null, null, null);
