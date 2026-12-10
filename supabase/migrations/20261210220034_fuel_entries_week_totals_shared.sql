-- Ledgers › Fuel totals: count the same fills as the list. For company callers the list also shows
-- rows with no company or the shared 'roam-default-org' (orOrg), so the totals take p_shared to match.

drop function if exists public.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text);
drop function if exists fleet.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text);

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
    count(*) filter (where f.entry_mode = 'Anchor')::bigint,
    count(*) filter (where f.entry_mode = 'Floating')::bigint,
    count(*) filter (
      where f.payload_json->>'auditStatus' = 'Flagged' or f.payload_json->>'isFlagged' = 'true'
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
    and (nullif(p_mode, '') is null or f.entry_mode = p_mode)
    and (nullif(p_type, '') is null or f.type = p_type)
    and (nullif(p_audit, '') is null or f.payload_json->>'auditStatus' = p_audit)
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

revoke all on function fleet.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text, boolean) from public;
revoke all on function fleet.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text, boolean) from anon, authenticated;
grant execute on function fleet.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text, boolean) to service_role;

create or replace function public.fuel_entries_week_totals(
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
set search_path = ''
as $$
  select * from fleet.fuel_entries_week_totals(p_org, p_from, p_to, p_payment, p_mode, p_type, p_audit, p_driver, p_vehicle, p_search, p_shared);
$$;

revoke all on function public.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text, boolean) from public;
revoke all on function public.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text, boolean) from anon, authenticated;
grant execute on function public.fuel_entries_week_totals(text, date, date, text, text, text, text, text, text, text, boolean) to service_role;
