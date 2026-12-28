-- Roam Plug fills: Roam names the station only when it is sure, and one person's price is never public.
-- docs/plans/plug-fuel-station.md
-- 1. explorer.fuel_gps: a fill's location readings, kept apart from it. Server only, gone after 30 days.
-- 2. A Plug price counts only when a second person's price agrees with it.

alter table explorer.fuel_log add column if not exists station_from text check (station_from in ('roam', 'person'));
comment on column explorer.fuel_log.station_from is 'roam: the server was sure. person: they picked it themself; a note on their own log only.';

create table if not exists explorer.fuel_gps (
  fuel_log_id uuid primary key references explorer.fuel_log (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  accuracy_m double precision,
  why text,
  readings jsonb,
  created_at timestamptz not null default now()
);
create index if not exists fuel_gps_user_idx on explorer.fuel_gps (user_id);
create index if not exists fuel_gps_created_idx on explorer.fuel_gps (created_at);
alter table explorer.fuel_gps enable row level security;
revoke all on table explorer.fuel_gps from public, anon, authenticated;
grant select, insert, delete on table explorer.fuel_gps to service_role;
comment on table explorer.fuel_gps is 'Location readings of a Plug fill. Server only. Deleted after 30 days.';

create or replace function explorer.fuel_gps_tidy()
returns int
language sql
security definer
set search_path = ''
as $$
  with gone as (delete from explorer.fuel_gps where created_at < now() - interval '30 days' returning 1)
  select count(*)::int from gone;
$$;
revoke all on function explorer.fuel_gps_tidy() from public, anon, authenticated;
grant execute on function explorer.fuel_gps_tidy() to service_role;
select cron.schedule('plug-fuel-gps-tidy', '22 8 * * *', 'select explorer.fuel_gps_tidy()');

-- Someone who also drives for a company can log the same fill in both apps. That is one person, not
-- two. Only yes or no is kept: the report still doesn't say who sent it.
create or replace function explorer.drives_for_fleet(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from fleet.drivers d where d.id = p_user::text or d.user_id = p_user::text);
$$;
revoke all on function explorer.drives_for_fleet(uuid) from public, anon, authenticated;
grant execute on function explorer.drives_for_fleet(uuid) to service_role;

alter table places.plug_price_report add column if not exists also_fleet boolean not null default false;

-- Does this report count toward the public price? Fleet reports and ones staff approved do. A Plug one
-- needs another person's price for the same station and grade within 3%, in the same price window.
create or replace function places.price_report_counts(p_source text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_source = 'fleet'
    or exists (select 1 from places.price_report_check c where c.source = p_source and c.report_id = p_id and c.status = 'approved')
    or exists (
      select 1
      from places.plug_price_report me
      join places.price_report o
        on o.place_id = me.place_id and o.grade = me.grade and o.reporter_key <> 'plug:' || me.reporter_hash
      join places.price_report_check oc on oc.source = o.source and oc.report_id = o.id
      cross join lateral (
        select places.effective_report_price('plug', me.id, me.price_per_litre) as mine,
               places.effective_report_price(o.source, o.id, o.price_per_litre) as theirs
      ) x
      where p_source = 'plug' and me.id = p_id
        and oc.status in ('accepted', 'approved') and oc.weight > 0
        and not ('DUPLICATE' = any (coalesce(oc.reasons, '{}'::text[])))
        and not (o.source = 'fleet' and me.also_fleet)
        and abs(extract(epoch from (o.reported_at - me.reported_at)))
            <= 86400 * (select s.window_days from places.price_engine_settings s where s.id = 1)
        and abs(x.mine - x.theirs) <= 0.03 * greatest(x.mine, x.theirs)
    );
$$;
revoke all on function places.price_report_counts(text, uuid) from public, anon, authenticated;
grant execute on function places.price_report_counts(text, uuid) to service_role;

-- As before (20261029180000), with one more rule on every report it reads: price_report_counts.
-- And when no report counts any more, a price the engine made stops being live at once.
create or replace function places.price_engine_publish(p_place_id text, p_grade text)
returns void
language plpgsql
security definer
set search_path = places, public
as $$
declare
  settings places.price_engine_settings%rowtype;
  week date;
  window_start timestamptz;
  published numeric;
  spread numeric;
  n int;
  fleet_n int;
  plug_n int;
  confidence text;
  history_id uuid;
  current_price numeric;
  stale boolean := false;
  fallback_at timestamptz;
  last_seen timestamptz;
begin
  if p_place_id is null or p_grade is null or p_grade = 'unknown' then
    return;
  end if;
  select * into settings from places.price_engine_settings where id = 1;
  week := places.latest_petrojam_date();
  if week is null then
    return;
  end if;
  window_start := greatest(week::timestamptz, now() - make_interval(days => settings.window_days));

  with rows as (
    select places.effective_report_price(r.source, r.id, r.price_per_litre) as price, c.weight, r.source
    from places.price_report r
    join places.price_report_check c on c.source = r.source and c.report_id = r.id
    where r.place_id = p_place_id
      and r.grade = p_grade
      and c.status in ('accepted', 'approved')
      and c.weight > 0
      and not ('DUPLICATE' = any (c.reasons))
      and places.price_report_counts(r.source, r.id)
      and r.reported_at >= window_start
  ),
  ordered as (
    select
      price,
      sum(weight) over (order by price) as cum,
      sum(weight) over () as total,
      count(*) over () as row_n,
      count(*) filter (where source = 'fleet') over () as row_fleet,
      count(*) filter (where source = 'plug') over () as row_plug,
      max(price) over () as max_price,
      min(price) over () as min_price
    from rows
  )
  select price, row_n::int, row_fleet::int, row_plug::int,
         case when price > 0 then (max_price - min_price) / price else null end
    into published, n, fleet_n, plug_n, spread
  from ordered
  where cum >= total / 2
  order by price
  limit 1;

  if published is null then
    select places.effective_report_price(r.source, r.id, r.price_per_litre), 1,
           case when r.source = 'fleet' then 1 else 0 end,
           case when r.source = 'plug' then 1 else 0 end,
           0,
           r.reported_at
      into published, n, fleet_n, plug_n, spread, fallback_at
    from places.price_report r
    join places.price_report_check c on c.source = r.source and c.report_id = r.id
    where r.place_id = p_place_id
      and r.grade = p_grade
      and c.status in ('accepted', 'approved')
      and c.weight > 0
      and not ('DUPLICATE' = any (c.reasons))
      and places.price_report_counts(r.source, r.id)
    order by r.reported_at desc
    limit 1;
    if published is not null then
      select max(price_date) into week
      from fuel.petrojam_prices
      where price_date <= fallback_at::date;
    end if;
    if published is null or week is null then
      update places.price_current
      set outdated = true
      where place_id = p_place_id
        and grade = p_grade
        and (
          valid_until < now()
          or (published is null and published_id is not null)
          or (week is not null and petrojam_week is not null and petrojam_week < week)
        );
      perform places.refresh_public_place(p_place_id);
      return;
    end if;
    stale := true;
  end if;

  if n >= 3 and spread is not null and spread <= 0.02 then
    confidence := 'high';
  elsif n >= 2 or fleet_n >= 1 then
    confidence := 'medium';
  else
    confidence := 'low';
  end if;

  select max(r.reported_at)
    into last_seen
  from places.price_report r
  join places.price_report_check c on c.source = r.source and c.report_id = r.id
  where r.place_id = p_place_id
    and r.grade = p_grade
    and c.status in ('accepted', 'approved')
    and c.weight > 0
    and not ('DUPLICATE' = any (coalesce(c.reasons, '{}'::text[])))
      and places.price_report_counts(r.source, r.id)
    and (
      (stale and r.reported_at = fallback_at)
      or (not stale and r.reported_at >= window_start)
    );
  if last_seen is null then
    last_seen := fallback_at;
  end if;

  select price_per_litre into current_price
  from places.price_current
  where place_id = p_place_id and grade = p_grade
  limit 1;

  if current_price is null or round(current_price, 4) is distinct from round(published, 4) then
    insert into places.published_fuel_price (
      place_id, grade, price_per_litre, report_count, fleet_count, plug_count,
      spread_pct, confidence, petrojam_week, window_start, window_end, valid_until,
      last_report_at
    ) values (
      p_place_id, p_grade, published, n, fleet_n, plug_n,
      spread, confidence, week, window_start, now(), (week + 8)::timestamptz,
      last_seen
    )
    returning id into history_id;
  else
    select published_id into history_id
    from places.price_current
    where place_id = p_place_id and grade = p_grade
    limit 1;
  end if;

  perform places.upsert_price_current(
    p_place_id, p_grade, published, confidence, n, fleet_n, plug_n,
    week, (week + 8)::timestamptz, history_id
  );

  update places.price_current
  set last_report_at = last_seen
  where place_id = p_place_id and grade = p_grade;

  if history_id is not null then
    update places.published_fuel_price
    set last_report_at = last_seen
    where id = history_id;
  end if;

  update places.price_reporter rep
  set trust_weight = least(3.0, greatest(0.1, rep.trust_weight + delta.change)),
      accepted = rep.accepted + delta.n,
      updated_at = now()
  from (
    select reporter_key, coalesce(sum(change), 0) as change, count(*)::int as n
    from (
      select r.reporter_key,
        case
          when published = 0 then 0
          when abs(places.effective_report_price(r.source, r.id, r.price_per_litre) - published) / published <= 0.03 then 0.05
          when abs(places.effective_report_price(r.source, r.id, r.price_per_litre) - published) / published > 0.10 then -0.10
          else 0
        end as change
      from places.price_report r
      join places.price_report_check c on c.source = r.source and c.report_id = r.id
      where r.place_id = p_place_id
        and r.grade = p_grade
        and c.status in ('accepted', 'approved')
        and c.trust_applied = false
        and r.reported_at >= window_start
    ) raw
    group by reporter_key
  ) delta
  where rep.reporter_key = delta.reporter_key;

  update places.price_report_check c
  set trust_applied = true
  from places.price_report r
  where c.source = r.source
    and c.report_id = r.id
    and r.place_id = p_place_id
    and r.grade = p_grade
    and c.status in ('accepted', 'approved')
    and c.trust_applied = false
    and r.reported_at >= window_start;

  if stale or week < places.latest_petrojam_date() then
    update places.price_current
    set outdated = true
    where place_id = p_place_id and grade = p_grade;
  end if;
  perform places.refresh_public_place(p_place_id);
end;
$$;

notify pgrst, 'reload schema';
