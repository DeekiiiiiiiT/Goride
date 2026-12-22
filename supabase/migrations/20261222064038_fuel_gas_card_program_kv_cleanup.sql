-- Gas-card programs moved to places.gas_card_program (migration 20261222063712_fuel_gas_card_program_table.sql).
-- Remove the old KV copies. On production this runs after Roam Fleet's server that reads the table is deployed.

-- 1. A Fleet save made on the old server after the copy (KV newer than the table) is carried over first.
update places.gas_card_program p
set display_name = left(coalesce(nullif(btrim(k.value->>'displayName'), ''), p.code), 80),
    card_fee_to_fleet = case when jsonb_typeof(k.value->'cardFeeToFleet') = 'number' and (k.value->>'cardFeeToFleet')::numeric >= 0
                             then round((k.value->>'cardFeeToFleet')::numeric, 2) else p.card_fee_to_fleet end,
    updated_at = (k.value->>'updatedAt')::timestamptz
from public.kv_store_37f42386 k
where k.key = 'jaa_program:' || p.id
  and (k.value->>'updatedAt') is not null
  and (k.value->>'updatedAt')::timestamptz > p.updated_at;

-- 2. Delete the KV copies that are in the table. One that never reached it (bad code, self-serve with
--    no company) is kept, so nothing is lost.
delete from public.kv_store_37f42386 k
where k.key like 'jaa_program:%'
  and exists (
    select 1 from places.gas_card_program p
    where p.id = coalesce(nullif(k.value->>'id', ''), substr(k.key, 13))
  );
