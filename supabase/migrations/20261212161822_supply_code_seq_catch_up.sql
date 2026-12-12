-- The job list fill (20261212153421) gave its new supply the next SUP code by hand, so the code counter fell
-- one behind and the next supply added in Dominion clashed on maintenance_supply_code_key. Move the counter up
-- to the highest SUP code in use (never down).
select setval(
  'public.maintenance_supply_code_seq',
  greatest(
    (select last_value from public.maintenance_supply_code_seq),
    coalesce((select max(substring(code from 5)::int) from public.maintenance_supply where code ~ '^SUP-[0-9]+$'), 1)
  )
);
