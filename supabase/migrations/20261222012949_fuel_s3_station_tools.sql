-- Dominion Fuel revamp S3: station tools (docs/plans/dominion-fuel-revamp.md §5.2, §5.4, §14 S3).
-- "Not a duplicate" is remembered, each station's fills by week, and the Independent brand.

-- 1. "Not a duplicate": one row per pair (ordered ids), so the pair stops showing as a possible duplicate.
create table if not exists places.place_not_duplicate (
  place_a text not null references places.place(id) on delete cascade,
  place_b text not null references places.place(id) on delete cascade,
  reason text not null check (nullif(btrim(reason), '') is not null),
  actor text,
  created_at timestamptz not null default now(),
  primary key (place_a, place_b),
  -- Plain byte order (collate "C"), the same order the server sorts the pair in.
  check (place_a collate "C" < place_b collate "C")
);

alter table places.place_not_duplicate enable row level security;
revoke all on places.place_not_duplicate from public, anon, authenticated;
grant select, insert, delete on places.place_not_duplicate to service_role;

-- 2. Station list: a remembered pair is no longer a possible duplicate. Every column name, type and order kept.
create or replace view places.station_list_row with (security_invoker = true) as
select
  base.id,
  base.name,
  base.address,
  base.status,
  base.pin_state,
  base.geofence_m,
  base.plus_code,
  base.origin_app,
  base.updated_at,
  base.verified_at,
  base.brand_id,
  base.brand_name,
  base.pcode1,
  base.parish_name,
  base.parish_text,
  base.parish_text_mismatch,
  base.source,
  base.possible_duplicate_ids,
  base.company_style_name,
  base.price_e10_87,
  base.price_outdated,
  (
    (case when cardinality(base.possible_duplicate_ids) > 0 then 1 else 0 end)
    + (case when base.brand_id is null then 1 else 0 end)
    + (case when base.parish_text_mismatch then 1 else 0 end)
    + (case when base.pin_state = 'unchecked' then 1 else 0 end)
    + (case when base.company_style_name then 1 else 0 end)
    + (case when base.status is distinct from 'verified' then 1 else 0 end)
  )::int as issue_count,
  cardinality(base.possible_duplicate_ids) > 0 as possible_duplicate,
  base.brand_id is null as no_brand,
  base.pin_state = 'unchecked' as pin_unchecked,
  base.status is distinct from 'verified' as not_verified
from (
  select
    p.id,
    p.name,
    p.address,
    p.status,
    p.pin_state,
    p.geofence_m,
    p.plus_code,
    p.origin_app,
    p.updated_at,
    p.verified_at,
    p.brand_id,
    b.name as brand_name,
    left(p.pcode, 4) as pcode1,
    g.name as parish_name,
    p.parish as parish_text,
    (
      g.name is not null
      and p.parish is not null
      and places.parish_text_key(regexp_replace(btrim(p.parish), '\s+parish$', '', 'i'))
        is distinct from places.parish_text_key(g.name)
    ) as parish_text_mismatch,
    case
      when coalesce(p.legacy_payload->>'dataSource', '') = 'import' then 'import'
      when p.origin_app = 'roam_fleet' then 'fleet'
      when p.origin_app = 'roam_plug' then 'plug'
      else 'manual'
    end as source,
    coalesce((
      select array_agg(o.id order by o.name)
      from places.place o
      where o.id <> p.id
        and o.place_type = 'gas_station'
        and o.status in ('pending', 'verified', 'learnt')
        and not exists (
          select 1
          from places.place_not_duplicate nd
          where (nd.place_a = p.id and nd.place_b = o.id)
             or (nd.place_a = o.id and nd.place_b = p.id)
        )
        and (
          public.st_dwithin(p.geog, o.geog, 60)
          or (
            places.station_name_key(p.name) = places.station_name_key(o.name)
            and places.station_name_key(p.name) is not null
            and public.st_dwithin(p.geog, o.geog, 2000)
          )
        )
    ), '{}'::text[]) as possible_duplicate_ids,
    (p.name ~ '\m(LTD|LIMITED|T/A|SRL|CO\.)\M') as company_style_name,
    (
      select pc.price_per_litre
      from places.price_current pc
      where pc.place_id = p.id
        and pc.grade = 'e10_87'
        and places.price_is_live(pc.valid_until, pc.outdated)
      limit 1
    ) as price_e10_87,
    coalesce((
      select not places.price_is_live(pc.valid_until, pc.outdated)
      from places.price_current pc
      where pc.place_id = p.id and pc.grade = 'e10_87'
      limit 1
    ), false) as price_outdated
  from places.place p
  left join places.brand b on b.id = p.brand_id
  left join geo.boundaries g
    on g.admin_level = 1
   and g.pcode = left(p.pcode, 4)
  where p.place_type = 'gas_station'
) base;

revoke all on places.station_list_row from public, anon, authenticated;
grant select on places.station_list_row to service_role;

-- 3. One station's fills by week (Monday weeks, the last p_weeks including empty ones). Counts only:
--    no company, driver, car or amount leaves this function.
create or replace function fleet.station_fill_weeks(p_station text, p_weeks int default 12)
returns table (week date, fills int)
language sql
stable
security definer
set search_path to 'fleet', 'public'
as $$
  with fills as (
    select date_trunc('week', (nullif(payload_json->>'date', ''))::date)::date as week
    from fleet.fuel_entries
    where coalesce(
        nullif(payload_json->>'matchedStationId', ''),
        nullif(payload_json->'metadata'->>'matchedStationId', ''),
        nullif(payload_json->'metadata'->>'bridgedStationId', '')
      ) = p_station
      and nullif(payload_json->>'date', '') ~ '^\d{4}-\d{2}-\d{2}'
  ),
  weeks as (
    select generate_series(
      date_trunc('week', current_date)::date - (greatest(1, least(coalesce(p_weeks, 12), 104)) - 1) * 7,
      date_trunc('week', current_date)::date,
      interval '7 days'
    )::date as week
  )
  select w.week, count(f.week)::int as fills
  from weeks w
  left join fills f on f.week = w.week
  group by w.week
  order by w.week;
$$;

revoke all on function fleet.station_fill_weeks(text, int) from public, anon, authenticated;
grant execute on function fleet.station_fill_weeks(text, int) to service_role;

-- 4. Independent: the brand for stations that truly have none (plan R6.3).
insert into places.brand (slug, name, active, sort, place_types)
values ('independent', 'Independent', true, 0, array['gas_station'])
on conflict (slug) do nothing;

notify pgrst, 'reload schema';

-- The data API never exposes the fleet schema (pgrst.db_schemas on authenticator). The explorer server reaches
-- fleet data only through these public wrappers, which only service_role may run (same pattern as
-- public.fleet_station_fill_summary).
create or replace function public.fleet_station_fill_weeks(p_station text, p_weeks int default 12)
returns table (week date, fills int)
language sql
stable
security definer
set search_path = ''
as $$
  select w.week, w.fills from fleet.station_fill_weeks(p_station, p_weeks) w;
$$;
revoke all on function public.fleet_station_fill_weeks(text, int) from public, anon, authenticated;
grant execute on function public.fleet_station_fill_weeks(text, int) to service_role;

-- One station's change history (Station sheet → History).
create or replace function public.fleet_place_changes(p_record text, p_limit int default 20)
returns table (action text, reason text, actor text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.action::text, l.reason::text, l.actor::text, l.created_at
  from fleet.master_change_log l
  where l.dataset = 'place' and l.record_id = p_record
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;
revoke all on function public.fleet_place_changes(text, int) from public, anon, authenticated;
grant execute on function public.fleet_place_changes(text, int) to service_role;

-- Recent gas-station changes for Fuel home → Recent activity (newest first, at most 50).
create or replace function public.fleet_recent_station_changes(p_limit int default 30)
returns table (action text, before_json jsonb, after_json jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.action::text, l.before_json::jsonb, l.after_json::jsonb, l.created_at
  from fleet.master_change_log l
  where l.dataset = 'place'
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
$$;
revoke all on function public.fleet_recent_station_changes(int) from public, anon, authenticated;
grant execute on function public.fleet_recent_station_changes(int) to service_role;
