-- Fuel week totals: the Tank and Check filters match the cards and row chips (phone fills keep
-- full-tank and check status in metadata; isFlagged also means needs a look).

create or replace function fleet.fuel_entries_week_totals(
  p_org text,
  p_from date,
  p_to date,
  p_payment text default null,
  p_mode text default null,
  p_type text default null,
  p_audit text default null,
  p_driver text default null,
  p_vehicle text default null,
  p_search text default null,
  p_shared boolean default false
)
returns table (
  fills bigint,
  amount numeric,
  liters numeric,
  full_tanks bigint,
  top_ups bigint,
  needs_look bigint,
  gas_card numeric,
  driver_cash numeric,
  company_paid numeric,
  own_money numeric
)
language sql
stable
security definer
set search_path = fleet, public
as $$
  select
    count(*)::bigint,
    coalesce(sum(abs(f.amount)), 0),
    coalesce(sum(f.liters), 0),
    count(*) filter (
      where f.entry_mode = 'Anchor'
         or (f.entry_mode is null and f.payload_json->'metadata'->>'isFullTank' = 'true')
    )::bigint,
    count(*) filter (
      where f.entry_mode = 'Floating'
         or (f.entry_mode is null and f.payload_json->'metadata'->>'isFullTank' = 'false')
    )::bigint,
    count(*) filter (
      where coalesce(f.payload_json->>'auditStatus', f.payload_json->'metadata'->>'auditStatus') = 'Flagged'
         or f.payload_json->>'isFlagged' = 'true'
    )::bigint,
    coalesce(sum(abs(f.amount)) filter (where f.payment_source = 'Gas_Card'), 0),
    coalesce(sum(abs(f.amount)) filter (where f.payment_source = 'RideShare_Cash'), 0),
    coalesce(sum(abs(f.amount)) filter (where f.payment_source = 'Petty_Cash'), 0),
    coalesce(sum(abs(f.amount)) filter (where f.payment_source = 'Personal'), 0)
  from fleet.fuel_entries f
  where (
    f.organization_id = p_org
    or (p_shared and (f.organization_id is null or f.organization_id = 'roam-default-org'))
  )
    and f.date >= p_from
    and f.date < p_to + 1
    and (nullif(p_payment, '') is null or f.payment_source = p_payment)
    and (nullif(p_mode, '') is null or f.entry_mode = p_mode
         or (f.entry_mode is null and p_mode = 'Anchor' and f.payload_json->'metadata'->>'isFullTank' = 'true')
         or (f.entry_mode is null and p_mode = 'Floating' and f.payload_json->'metadata'->>'isFullTank' = 'false'))
    and (nullif(p_type, '') is null or f.type = p_type)
    and (nullif(p_audit, '') is null
         or coalesce(f.payload_json->>'auditStatus', f.payload_json->'metadata'->>'auditStatus') = p_audit
         or (p_audit = 'Flagged' and f.payload_json->>'isFlagged' = 'true'))
    and (nullif(p_driver, '') is null or f.driver_id = p_driver)
    and (nullif(p_vehicle, '') is null or f.vehicle_id = p_vehicle)
    and (
      nullif(p_search, '') is null
      or f.vehicle_id ilike '%' || p_search || '%'
      or f.driver_id ilike '%' || p_search || '%'
      or f.id ilike '%' || p_search || '%'
      or coalesce(f.payload_json->>'location', '') ilike '%' || p_search || '%'
      or coalesce(f.payload_json->>'stationAddress', '') ilike '%' || p_search || '%'
    );
$$;

