-- Dominion Fuel revamp S4: Prices (docs/plans/dominion-fuel-revamp.md §5.5, §8.2).
-- Every list is filtered and paged here, in the database. Nothing returns an amount, litres,
-- driver, company or car. The reporter key leaves only so the server can turn it into a short code.

-- 1. Reset trust: who reset whom, from what, to what, and why.
create table if not exists places.price_reporter_reset (
  id uuid primary key default gen_random_uuid(),
  reporter_key text not null,
  old_weight numeric not null,
  new_weight numeric not null,
  reason text not null check (length(btrim(reason)) > 0),
  actor uuid,
  created_at timestamptz not null default now()
);
alter table places.price_reporter_reset enable row level security;
revoke all on places.price_reporter_reset from public, anon, authenticated;
grant select, insert on places.price_reporter_reset to service_role;

-- 2. The station facts every price list shows: name, brand, parish, road.
create or replace view places.price_station as
select
  p.id as place_id,
  p.name as place_name,
  p.status as place_status,
  p.address,
  b.name as brand_name,
  left(p.pcode, 4) as pcode1,
  g.name as parish_name
from places.place p
left join places.brand b on b.id = p.brand_id
left join geo.boundaries g on g.admin_level = 1 and g.pcode = left(p.pcode, 4);
revoke all on places.price_station from public, anon, authenticated;
grant select on places.price_station to service_role;

create or replace function places.price_like(p_q text)
returns text
language sql
immutable
as $$
  select case when nullif(btrim(coalesce(p_q, '')), '') is null then null
    else '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
$$;
revoke all on function places.price_like(text) from public, anon, authenticated;
grant execute on function places.price_like(text) to service_role;

-- 3. Board: average live price per grade, today's benchmark per grade, tab counts.
create or replace function places.price_board()
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  select jsonb_build_object(
    'avg_live', coalesce((
      select jsonb_object_agg(grade, avg_price)
      from (
        select grade, round(avg(price_per_litre), 2) as avg_price
        from places.price_current
        where places.price_is_live(valid_until, outdated) and grade <> 'unknown'
        group by grade
      ) a
    ), '{}'::jsonb),
    'live', (select count(*) from places.price_current where places.price_is_live(valid_until, outdated)),
    'benchmark', jsonb_build_object(
      'e10_87', places.wholesale_on('e10_87', current_date),
      'e10_90', places.wholesale_on('e10_90', current_date),
      'diesel', places.wholesale_on('diesel', current_date),
      'ulsd', places.wholesale_on('ulsd', current_date)
    ),
    'counts', jsonb_build_object(
      'review', (select count(*) from places.price_report_check where status = 'review'),
      'waiting', (select count(*) from places.price_report_check where status = 'waiting_place')
    )
  );
$$;

-- 4. To review: filters and pages on the server. Oldest first.
create or replace function places.price_review_list(
  p_source text default null,
  p_reason text default null,
  p_grade text default null,
  p_parish text default null,
  p_q text default null,
  p_limit int default 25,
  p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  with base as (
    select
      c.source, c.report_id, c.reasons, c.checked_at,
      r.place_id, r.grade, r.price_per_litre, r.reported_at, r.reporter_key,
      s.place_name, s.place_status, s.brand_name, s.parish_name, s.pcode1, s.address,
      case when c.source = 'fleet' then f.pump_photo_path end as photo
    from places.price_report_check c
    join places.price_report r on r.source = c.source and r.id = c.report_id
    left join places.fleet_price_report f on c.source = 'fleet' and f.id = c.report_id
    left join places.price_station s on s.place_id = r.place_id
    where c.status = 'review'
  ),
  hit as (
    select * from base
    where (p_source is null or source = p_source)
      and (p_reason is null or p_reason = any (reasons)
           or (p_reason = 'GRADE_UNKNOWN' and 'UNKNOWN_GRADE' = any (reasons))
           or (p_reason = 'UNUSUAL_FOR_STATION' and 'MAD_OUTLIER' = any (reasons)))
      and (p_grade is null or grade = p_grade)
      and (p_parish is null or pcode1 = p_parish)
      and (places.price_like(p_q) is null
           or place_name ilike places.price_like(p_q)
           or brand_name ilike places.price_like(p_q)
           or address ilike places.price_like(p_q))
  ),
  page as (
    select
      h.source, h.report_id, h.reasons, h.checked_at, h.place_id, h.grade, h.price_per_litre,
      h.reported_at, h.reporter_key, h.place_name, h.place_status, h.brand_name, h.parish_name, h.photo,
      places.wholesale_on(h.grade, h.reported_at::date) as benchmark,
      (select pc.price_per_litre from places.price_current pc
        where pc.place_id = h.place_id and pc.grade = h.grade
        order by pc.observed_at desc nulls last limit 1) as last_published,
      rep.trust_weight as trust,
      rep.reports as reporter_reports
    from hit h
    left join places.price_reporter rep on rep.reporter_key = h.reporter_key
    order by h.checked_at, h.report_id
    limit greatest(1, least(coalesce(p_limit, 25), 100))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from hit),
    'parishes', coalesce((
      select jsonb_agg(jsonb_build_object('pcode', x.pcode1, 'name', x.parish_name) order by x.parish_name)
      from (select distinct pcode1, parish_name from base where pcode1 is not null and parish_name is not null) x
    ), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) order by pg.checked_at, pg.report_id) from page pg), '[]'::jsonb)
  );
$$;

-- 5. Waiting on station: every waiting_place report, grouped by the station check that holds it.
create or replace function places.price_waiting_list()
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  with w as (
    select
      r.source, r.id as report_id, r.place_id, r.grade, r.price_per_litre, r.reported_at,
      coalesce(
        (select i.check_id from places.station_check_item i
          join places.station_check sc on sc.id = i.check_id and sc.status = 'open'
          where i.source = 'price_report' and i.withdrawn_at is null
            and i.ref_id in (r.id::text, r.source || ':' || r.id::text)
          limit 1),
        (select sc.id from places.station_check sc
          where sc.status = 'open' and sc.place_id = r.place_id
          limit 1)
      ) as check_id
    from places.price_report_check k
    join places.price_report r on r.source = k.source and r.id = k.report_id
    where k.status = 'waiting_place'
  ),
  grp as (
    select
      coalesce(w.check_id::text, w.place_id, 'none') as key,
      (array_agg(w.check_id) filter (where w.check_id is not null))[1] as check_id,
      (array_agg(w.place_id) filter (where w.place_id is not null))[1] as place_id,
      max(w.reported_at) as newest,
      jsonb_agg(jsonb_build_object(
        'source', w.source, 'report_id', w.report_id, 'grade', w.grade,
        'price_per_litre', w.price_per_litre, 'reported_at', w.reported_at
      ) order by w.grade, w.reported_at desc) as reports
    from w
    group by 1
  )
  select jsonb_build_object(
    'total', (select count(*) from w),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', g.key,
        'check_id', g.check_id,
        'why', sc.why,
        'place_id', coalesce(g.place_id, sc.place_id),
        'place_status', s.place_status,
        'name', coalesce(s.place_name,
          (select 'Near ' || n.name from places.place n
            where sc.lat is not null and n.place_type = 'gas_station' and n.status in ('verified', 'pending')
              and public.st_dwithin(n.geog, public.st_setsrid(public.st_makepoint(sc.lng, sc.lat), 4326)::public.geography, 2000)
            order by public.st_distance(n.geog, public.st_setsrid(public.st_makepoint(sc.lng, sc.lat), 4326)::public.geography)
            limit 1),
          'No station yet'),
        'reports', g.reports
      ) order by g.newest desc)
      from grp g
      left join places.station_check sc on sc.id = g.check_id
      left join places.price_station s on s.place_id = coalesce(g.place_id, sc.place_id)
    ), '[]'::jsonb)
  );
$$;

-- 6. Published: filters and pages on the server. Live first, then by station.
create or replace function places.price_published_list(
  p_grade text default null,
  p_confidence text default null,
  p_show_outdated boolean default true,
  p_q text default null,
  p_limit int default 25,
  p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  with base as (
    select
      pc.place_id, pc.grade, pc.price_per_litre, pc.confidence, pc.report_count,
      pc.fleet_count, pc.plug_count, pc.valid_until, pc.observed_at, pc.outdated,
      places.price_is_live(pc.valid_until, pc.outdated) as live,
      s.place_name, s.brand_name, s.parish_name, s.address
    from places.price_current pc
    join places.price_station s on s.place_id = pc.place_id
  ),
  hit as (
    select * from base
    where (p_grade is null or grade = p_grade)
      and (p_confidence is null or confidence = p_confidence)
      and (coalesce(p_show_outdated, true) or live)
      and (places.price_like(p_q) is null
           or place_name ilike places.price_like(p_q)
           or brand_name ilike places.price_like(p_q)
           or address ilike places.price_like(p_q))
  ),
  page as (
    select * from hit
    order by live desc, place_name, grade
    limit greatest(1, least(coalesce(p_limit, 25), 2000))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(to_jsonb(pg) - 'address' order by pg.live desc, pg.place_name, pg.grade) from page pg), '[]'::jsonb)
  );
$$;

-- 7. One published price: the current price, 12 weeks of history next to the benchmark, recent reports.
create or replace function places.price_history(p_place text, p_grade text)
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  with wk as (
    select generate_series(
      date_trunc('week', now()) - interval '11 weeks',
      date_trunc('week', now()),
      interval '1 week'
    ) as week_start
  )
  select jsonb_build_object(
    'place_id', s.place_id,
    'place_name', s.place_name,
    'parish_name', s.parish_name,
    'grade', p_grade,
    'current', (
      select jsonb_build_object(
        'price_per_litre', pc.price_per_litre, 'confidence', pc.confidence, 'report_count', pc.report_count,
        'valid_until', pc.valid_until, 'outdated', pc.outdated,
        'live', places.price_is_live(pc.valid_until, pc.outdated))
      from places.price_current pc
      where pc.place_id = p_place and pc.grade = p_grade
      order by pc.observed_at desc nulls last limit 1
    ),
    'weeks', (
      select jsonb_agg(jsonb_build_object(
        'week', wk.week_start::date,
        'price', (select pf.price_per_litre from places.published_fuel_price pf
                   where pf.place_id = p_place and pf.grade = p_grade
                     and pf.published_at >= wk.week_start and pf.published_at < wk.week_start + interval '1 week'
                   order by pf.published_at desc limit 1),
        'benchmark', places.wholesale_on(p_grade, (wk.week_start + interval '6 days')::date)
      ) order by wk.week_start)
      from wk
    ),
    'reports', coalesce((
      select jsonb_agg(x order by x.reported_at desc)
      from (
        select r.reported_at, r.price_per_litre, r.source, k.status
        from places.price_report r
        left join places.price_report_check k on k.source = r.source and k.report_id = r.id
        where r.place_id = p_place and r.grade = p_grade
        order by r.reported_at desc
        limit 5
      ) x
    ), '[]'::jsonb)
  )
  from places.price_station s
  where s.place_id = p_place;
$$;

-- 8. Reset trust (owner, with a reason): back to the starting weight for its source.
create or replace function places.price_reporter_reset_trust(p_key text, p_reason text, p_actor uuid)
returns numeric
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_old numeric;
  v_new numeric;
  v_source text;
begin
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Say why you are resetting trust';
  end if;
  select trust_weight, source into v_old, v_source
  from places.price_reporter where reporter_key = p_key for update;
  if not found then
    raise exception 'Reporter not found';
  end if;
  select case when v_source = 'fleet' then fleet_weight else plug_weight end into v_new
  from places.price_engine_settings where id = 1;
  v_new := least(3.0, greatest(0.1, coalesce(v_new, 1.0)));
  update places.price_reporter set trust_weight = v_new, updated_at = now() where reporter_key = p_key;
  insert into places.price_reporter_reset (reporter_key, old_weight, new_weight, reason, actor)
  values (p_key, v_old, v_new, btrim(p_reason), p_actor);
  return v_new;
end;
$$;

revoke all on function places.price_board() from public, anon, authenticated;
revoke all on function places.price_review_list(text, text, text, text, text, int, int) from public, anon, authenticated;
revoke all on function places.price_waiting_list() from public, anon, authenticated;
revoke all on function places.price_published_list(text, text, boolean, text, int, int) from public, anon, authenticated;
revoke all on function places.price_history(text, text) from public, anon, authenticated;
revoke all on function places.price_reporter_reset_trust(text, text, uuid) from public, anon, authenticated;
grant execute on function places.price_board() to service_role;
grant execute on function places.price_review_list(text, text, text, text, text, int, int) to service_role;
grant execute on function places.price_waiting_list() to service_role;
grant execute on function places.price_published_list(text, text, boolean, text, int, int) to service_role;
grant execute on function places.price_history(text, text) to service_role;
grant execute on function places.price_reporter_reset_trust(text, text, uuid) to service_role;
