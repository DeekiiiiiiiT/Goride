-- Dominion Fuel revamp S2: one live-price rule, one station count, a real merge,
-- and "pin checked or moved" in the verify gate.
-- (docs/plans/dominion-fuel-revamp.md §6 Rules 4, 5 and 6; §11 findings 7, 9 and 10; §14 S2.)

-- 1. One "live price" rule: valid_until is in the future AND the price is not flagged outdated.
--    Every page that asks "is this price live?" calls this function and nothing else decides it.
create or replace function places.price_is_live(p_valid_until timestamptz, p_outdated boolean)
returns boolean
language sql
stable
as $$
  select coalesce(p_valid_until > now(), false) and coalesce(p_outdated, false) = false;
$$;

revoke all on function places.price_is_live(timestamptz, boolean) from public, anon, authenticated;
grant execute on function places.price_is_live(timestamptz, boolean) to service_role;

-- 2. Station list: the E10-87 price it shows is only the live one, and "outdated" is the
--    other side of the same rule. Keep every column name, type and order.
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

-- 3. Price Engine health: "outdated share" is the share of prices that are not live.
create or replace view places.price_engine_health as
select
  (select count(*) from places.price_report_check where status = 'review')::int as review_count,
  (select min(checked_at) from places.price_report_check where status = 'review') as oldest_review_at,
  case
    when (select count(*) from places.price_current) = 0 then 0
    else (
      select count(*) filter (where not places.price_is_live(valid_until, outdated)) from places.price_current
    )::numeric / (select count(*) from places.price_current)
  end as outdated_share,
  (select percentile_cont(0.5) within group (order by report_count) from places.price_current) as median_report_count,
  case
    when (select count(*) from places.price_report_check) = 0 then 0
    else (
      select count(*) from places.price_report_check where 'UNUSUAL_FOR_STATION' = any (reasons)
    )::numeric / (select count(*) from places.price_report_check)
  end as unusual_share,
  case
    when coalesce((select sum(reports) from places.price_reporter), 0) = 0 then 0
    else (
      select coalesce(sum(reports), 0)::numeric
      from (
        select reports from places.price_reporter order by reports desc limit 10
      ) top_reporters
    ) / (select sum(reports) from places.price_reporter)
  end as top_reporter_share;

revoke all on places.price_engine_health from public, anon, authenticated;
grant select on places.price_engine_health to service_role;

-- 4. Fuel home: one station total (from station_list_row), one live-price rule.
create or replace function places.fuel_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = places, fuel, fleet, geo, public
as $$
declare
  v_total int;
  v_verified int;
  v_pending int;
  v_score int;
  v_failing int;
  v_checked timestamptz;
  v_pin_pass int;
  v_pin_fail int;
  v_brand_pass int;
  v_brand_fail int;
  v_parish_pass int;
  v_parish_fail int;
  v_live int;
  v_priced int;
  v_coverage int;
  v_review int;
  v_oldest_review timestamptz;
  v_top_share numeric;
  v_outdated_share numeric;
  v_reports_7d int;
  v_last_report timestamptz;
  v_last_publish timestamptz;
  v_bench_slug text;
  v_bench_name text;
  v_refineries int;
  v_week date;
  v_expected date;
  v_late int;
  v_freshness text;
  v_bench_price numeric;
  v_last_run timestamptz;
  v_programs int;
  v_station_edit timestamptz;
  v_grades jsonb;
  v_activity jsonb;
begin
  select count(*)::int,
         count(*) filter (where status = 'verified')::int
    into v_total, v_verified
  from places.station_list_row;

  select count(*)::int into v_pending
  from places.station_list_row
  where status = 'pending';

  select q.score, q.failing, q.checked_at
    into v_score, v_failing, v_checked
  from fleet.dataset_quality q
  where q.dataset = 'stations';

  select
    count(*) filter (where p.pin_state is not null and p.pin_state <> 'unchecked')::int,
    count(*) filter (where p.pin_state is null or p.pin_state = 'unchecked')::int,
    count(*) filter (where p.brand_id is not null)::int,
    count(*) filter (where p.brand_id is null)::int,
    count(*) filter (where
      p.parish is null
      or exists (
        select 1
        from geo.boundaries b
        where b.admin_level = 1
          and b.pcode = left(p.pcode, 4)
          and places.parish_text_key(b.name) = places.parish_text_key(p.parish)
      )
    )::int,
    count(*) filter (where
      p.parish is not null
      and not exists (
        select 1
        from geo.boundaries b
        where b.admin_level = 1
          and b.pcode = left(p.pcode, 4)
          and places.parish_text_key(b.name) = places.parish_text_key(p.parish)
      )
    )::int
  into v_pin_pass, v_pin_fail, v_brand_pass, v_brand_fail, v_parish_pass, v_parish_fail
  from places.place p
  where p.place_type = 'gas_station';

  select
    count(distinct place_id) filter (where places.price_is_live(valid_until, outdated))::int,
    count(distinct place_id) filter (where places.price_is_live(valid_until, outdated))::int
  into v_live, v_priced
  from places.price_current;

  v_coverage := case
    when coalesce(v_total, 0) = 0 then 0
    else round(v_priced * 100.0 / v_total)::int
  end;

  select count(*)::int, min(checked_at)
    into v_review, v_oldest_review
  from places.price_report_check
  where status = 'review';

  select case
    when coalesce(sum(reports), 0) = 0 then 0
    else round(max(reports)::numeric / sum(reports), 4)
  end
  into v_top_share
  from places.price_reporter;

  select case
    when count(*) = 0 then 0
    else round(count(*) filter (where not places.price_is_live(valid_until, outdated))::numeric / count(*), 4)
  end
  into v_outdated_share
  from places.price_current;

  select count(*)::int into v_reports_7d
  from places.price_report
  where reported_at > now() - interval '7 days';

  select max(reported_at) into v_last_report from places.price_report;
  select max(published_at) into v_last_publish from places.published_fuel_price;

  select r.slug, r.name
    into v_bench_slug, v_bench_name
  from fuel.refinery r
  where r.is_benchmark
  order by r.country
  limit 1;

  select count(*)::int into v_refineries from fuel.refinery;

  v_week := places.latest_petrojam_date();
  v_expected := current_date - ((extract(dow from current_date)::int + 3) % 7);
  v_late := case when v_week is null then null else (v_expected - v_week) end;
  v_freshness := case
    when v_week is null then 'stale'
    when v_late <= 0 then 'current'
    when v_late <= 7 then 'due'
    else 'stale'
  end;

  v_bench_price := places.wholesale_on('e10_87', current_date);

  select max(finished_at) into v_last_run
  from fuel.refinery_sync_run;

  select count(*)::int into v_programs
  from public.kv_store_37f42386
  where key like 'jaa_program:%'
    and value->>'mode' in ('roam_managed', 'self_serve');

  select max(updated_at) into v_station_edit
  from places.place
  where place_type = 'gas_station';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'grade', pr.engine_grade,
      'label', pr.label,
      'live', coalesce(live.live, 0),
      'avg_pump', live.avg_pump,
      'benchmark', bench.price,
      'diff', case
        when live.avg_pump is null or bench.price is null then null
        else round(live.avg_pump - bench.price, 2)
      end,
      'diff_pct', case
        when live.avg_pump is null or bench.price is null or bench.price = 0 then null
        else round((live.avg_pump - bench.price) / bench.price * 100, 1)
      end
    )
    order by pr.sort
  ), '[]'::jsonb)
  into v_grades
  from fuel.refinery_product pr
  left join lateral (
    select
      count(*)::int as live,
      round(avg(pc.price_per_litre), 2) as avg_pump
    from places.price_current pc
    where pc.grade = pr.engine_grade
      and places.price_is_live(pc.valid_until, pc.outdated)
  ) live on true
  left join lateral (
    select round(places.wholesale_on(pr.engine_grade, current_date), 2) as price
  ) bench on true
  where pr.board_group = 'motor'
    and pr.engine_grade is not null;

  v_activity := jsonb_build_array(
    jsonb_build_object('kind', 'report', 'at', v_last_report),
    jsonb_build_object('kind', 'publish', 'at', v_last_publish),
    jsonb_build_object('kind', 'refinery_week', 'at', v_week),
    jsonb_build_object('kind', 'station_edit', 'at', v_station_edit)
  );

  return jsonb_build_object(
    'generated_at', now(),
    'stations', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'verified', coalesce(v_verified, 0),
      'pending', coalesce(v_pending, 0)
    ),
    'quality', jsonb_build_object(
      'score', v_score,
      'failing', coalesce(v_failing, 0),
      'rules', jsonb_build_array(
        jsonb_build_object('key', 'pin_checked', 'label', 'Pin checked', 'pass', coalesce(v_pin_pass, 0), 'fail', coalesce(v_pin_fail, 0)),
        jsonb_build_object('key', 'brand_set', 'label', 'Brand set', 'pass', coalesce(v_brand_pass, 0), 'fail', coalesce(v_brand_fail, 0)),
        jsonb_build_object('key', 'parish_match', 'label', 'Parish matches map', 'pass', coalesce(v_parish_pass, 0), 'fail', coalesce(v_parish_fail, 0))
      ),
      'checked_at', v_checked
    ),
    'prices', jsonb_build_object(
      'live', coalesce(v_live, 0),
      'priced_stations', coalesce(v_priced, 0),
      'coverage_pct', coalesce(v_coverage, 0),
      'by_grade', v_grades,
      'review_waiting', coalesce(v_review, 0),
      'oldest_review_at', v_oldest_review,
      'top_reporter_share', coalesce(v_top_share, 0),
      'outdated_share', coalesce(v_outdated_share, 0),
      'reports_7d', coalesce(v_reports_7d, 0),
      'last_report_at', v_last_report,
      'last_published_at', v_last_publish
    ),
    'benchmark', jsonb_build_object(
      'slug', v_bench_slug,
      'name', v_bench_name,
      'refineries', coalesce(v_refineries, 0),
      'latest_week', v_week,
      'freshness', v_freshness,
      'headline', jsonb_build_object(
        'product', 'gasolene_87',
        'label', 'Gasolene 87',
        'price', case when v_bench_price is null then null else round(v_bench_price, 2) end
      ),
      'last_run_at', v_last_run
    ),
    'gas_cards', jsonb_build_object('programs', coalesce(v_programs, 0)),
    'activity', v_activity
  );
end;
$$;

revoke all on function places.fuel_overview() from public, anon, authenticated;
grant execute on function places.fuel_overview() to service_role;

-- 5. Prices overview: verified station count from station_list_row; live/outdated by the one rule.
create or replace function places.price_engine_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = places, public
as $$
declare
  week date := places.latest_petrojam_date();
  health jsonb;
  daily_ok boolean := false;
begin
  select to_jsonb(h) into health from places.price_engine_health h;
  begin
    execute $q$
      select exists (
        select 1
        from cron.job_run_details d
        join cron.job j on j.jobid = d.jobid
        where j.jobname = 'places-price-engine-daily'
          and d.status = 'succeeded'
          and d.start_time > now() - interval '2 days'
      )
    $q$ into daily_ok;
  exception when undefined_table or invalid_schema_name then
    daily_ok := false;
  end;
  return jsonb_build_object(
    'petrojamWeek', week,
    'verifiedStations', (select count(*) from places.station_list_row where status = 'verified'),
    'livePrices', (select count(distinct place_id) from places.price_current where places.price_is_live(valid_until, outdated)),
    'outdatedPrices', (select count(distinct place_id) from places.price_current where not places.price_is_live(valid_until, outdated)),
    'reviewCount', (select count(*) from places.price_report_check where status = 'review'),
    'oldestReviewAt', (select min(checked_at) from places.price_report_check where status = 'review'),
    'reportsThisWeek', (select count(*) from places.price_report where week is null or reported_at >= week::timestamptz),
    'fleetThisWeek', (select count(*) from places.fleet_price_report where week is null or reported_at >= week::timestamptz),
    'plugThisWeek', (select count(*) from places.plug_price_report where week is null or reported_at >= week::timestamptz),
    'medianReports', health->'median_report_count',
    'reasons', coalesce((
      select jsonb_object_agg(reason, n) from (
        select reason, count(*) as n
        from places.price_report_check, unnest(reasons) as reason
        where checked_at > now() - interval '30 days'
        group by reason
      ) q
    ), '{}'::jsonb),
    'parishes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'parish', coalesce(parish, 'Unknown'),
        'stations', stations,
        'live', live,
        'outdated', outdated
      ) order by parish)
      from (
        select sl.parish_text as parish,
          count(distinct sl.id) as stations,
          count(distinct sl.id) filter (where pc.place_id is not null and places.price_is_live(pc.valid_until, pc.outdated)) as live,
          count(distinct sl.id) filter (where pc.place_id is not null and not places.price_is_live(pc.valid_until, pc.outdated)) as outdated
        from places.station_list_row sl
        left join places.price_current pc on pc.place_id = sl.id
        where sl.status = 'verified'
        group by sl.parish_text
      ) rows
    ), '[]'::jsonb),
    'health', health,
    'dailyJobOk', daily_ok,
    'settings', (select to_jsonb(s) from places.price_engine_settings s where id = 1)
  );
end;
$$;

revoke all on function places.price_engine_overview() from public, anon, authenticated;
grant execute on function places.price_engine_overview() to service_role;

-- 6. Station analytics: the stations in scope come from station_list_row (the same set as the other
--    pages); a "live" price is one that passes price_is_live.
create or replace function places.station_analytics(
  p_grade text,
  p_week date default null,
  p_pcode text default null,
  p_brand uuid default null,
  p_unbranded boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = places, public, geo
as $$
declare
  v_week date := p_week;
  v_prev date;
  v_latest date;
  result jsonb;
begin
  if v_week is null then
    v_week := places.latest_petrojam_date();
  end if;
  v_latest := places.latest_petrojam_date();
  if v_week is not null then
    select max(price_date) into v_prev
    from fuel.petrojam_prices
    where price_date < v_week;
  end if;

  with scope as (
    select
      s.id,
      s.name,
      s.address,
      s.brand_id,
      case when s.brand_id is null then 'No brand set' else s.brand_name end as brand_name,
      s.status,
      s.pin_state,
      s.parish_text,
      p.lat,
      p.lng,
      s.pcode1 as pcode,
      s.parish_name,
      (
        s.parish_name is not null
        and s.parish_text is not null
        and places.parish_text_key(s.parish_text) is distinct from places.parish_text_key(s.parish_name)
      ) as parish_mismatch
    from places.station_list_row s
    join places.place p on p.id = s.id
    where (p_pcode is null or s.pcode1 = p_pcode)
      and (
        (p_brand is null and coalesce(p_unbranded, false) = false)
        or (p_brand is null and coalesce(p_unbranded, false) and s.brand_id is null)
        or (p_brand is not null and s.brand_id = p_brand)
      )
  ),
  live as (
    select
      pc.place_id,
      pc.price_per_litre,
      pc.report_count,
      pc.fleet_count,
      pc.plug_count,
      pc.confidence,
      pc.petrojam_week,
      pc.outdated,
      pc.last_report_at
    from places.price_current pc
    join scope s on s.id = pc.place_id
    where pc.grade = p_grade
      and places.price_is_live(pc.valid_until, pc.outdated)
  ),
  current_prices as (
    select * from live where petrojam_week = v_week
  ),
  reports as (
    select
      r.place_id,
      r.source,
      r.reporter_key,
      r.reported_at,
      places.effective_report_price(r.source, r.id, r.price_per_litre) as price,
      c.status,
      c.weight,
      (
        select max(pp.price_date)
        from fuel.petrojam_prices pp
        where pp.price_date <= r.reported_at::date
      ) as week
    from places.price_report r
    join places.price_report_check c on c.source = r.source and c.report_id = r.id
    join scope s on s.id = r.place_id
    where r.grade = p_grade
  ),
  accepted as (
    select *
    from reports
    where status in ('accepted', 'approved')
      and weight > 0
      and week is not null
  ),
  weeks as (
    select price_date as week
    from fuel.petrojam_prices
    where v_week is not null
      and price_date <= v_week
    order by price_date desc
    limit 260
  ),
  trend as (
    select
      w.week,
      places.wholesale_on(p_grade, w.week) as petrojam,
      percentile_cont(0.5) within group (order by a.price) as pump_median,
      min(a.price) as pump_min,
      max(a.price) as pump_max,
      count(a.price)::int as reports,
      count(distinct a.place_id)::int as stations
    from weeks w
    left join accepted a on a.week = w.week
    group by w.week
  ),
  parish_median as (
    select s.pcode, percentile_cont(0.5) within group (order by cp.price_per_litre) as median
    from current_prices cp
    join scope s on s.id = cp.place_id
    where s.pcode is not null
    group by s.pcode
  ),
  kpi as (
    select
      percentile_cont(0.5) within group (order by price_per_litre) as pump_median,
      coalesce(sum(report_count), 0)::int as n_reports,
      count(*)::int as n_stations
    from current_prices
  ),
  prev_kpi as (
    select
      percentile_cont(0.5) within group (order by price) as pump_median,
      count(distinct place_id)::int as stations
    from accepted
    where week = v_prev
  )
  select jsonb_build_object(
    'meta', jsonb_build_object(
      'grade', p_grade,
      'week', v_week,
      'prevWeek', v_prev,
      'petrojam', places.wholesale_on(p_grade, v_week),
      'petrojamPrev', places.wholesale_on(p_grade, v_prev),
      'petrojamYearAgo', places.wholesale_on(p_grade, v_week - 364),
      'latestPetrojamDate', v_latest,
      'lastReportAt', (select max(reported_at) from reports),
      'generatedAt', now(),
      'grades', coalesce((
        select jsonb_agg(g order by g)
        from unnest(array['diesel', 'e10_87', 'e10_90', 'ulsd']) g
        where places.wholesale_on(g, coalesce(v_latest, v_week, current_date)) is not null
      ), '[]'::jsonb),
      'availableWeeks', coalesce((
        select jsonb_agg(to_jsonb(price_date) order by price_date desc)
        from (
          select price_date
          from fuel.petrojam_prices
          where v_week is null or price_date <= v_latest
          order by price_date desc
          limit 52
        ) w
      ), '[]'::jsonb)
    ),
    'kpis', jsonb_build_object(
      'pumpMedian', (select pump_median from kpi),
      'pumpMedianPrev', (select pump_median from prev_kpi),
      'nStations', coalesce((select n_stations from kpi), 0),
      'nReports', coalesce((select n_reports from kpi), 0),
      'min', (
        select jsonb_build_object('placeId', s.id, 'name', s.name, 'price', cp.price_per_litre)
        from current_prices cp
        join scope s on s.id = cp.place_id
        order by cp.price_per_litre asc, s.name
        limit 1
      ),
      'max', (
        select jsonb_build_object('placeId', s.id, 'name', s.name, 'price', cp.price_per_litre)
        from current_prices cp
        join scope s on s.id = cp.place_id
        order by cp.price_per_litre desc, s.name
        limit 1
      ),
      'stationsPriced', (select count(distinct place_id)::int from live),
      'stationsInScope', (select count(*)::int from scope),
      'stationsPricedPrev', coalesce((select stations from prev_kpi), 0),
      'verified', (select count(*)::int from scope where status = 'verified')
    ),
    'trust', jsonb_build_object(
      'reporters', (select count(distinct reporter_key)::int from accepted where week = v_week),
      'topReporterShare', coalesce((
        select max(n)::numeric / nullif(sum(n), 0)
        from (
          select count(*)::numeric as n
          from accepted
          where week = v_week
          group by reporter_key
        ) shares
      ), 0),
      'fleet', (select count(*)::int from reports where source = 'fleet'),
      'plug', (select count(*)::int from reports where source = 'plug'),
      'accepted', (select count(*)::int from reports where week = v_week and status in ('accepted', 'approved')),
      'duplicate', (select count(*)::int from reports where week = v_week and status = 'duplicate'),
      'rejected', (select count(*)::int from reports where week = v_week and status = 'rejected'),
      'review', (select count(*)::int from reports where week = v_week and status in ('review', 'waiting_place')),
      'outdated', (
        select count(*)::int from live
        where coalesce(outdated, false)
           or (petrojam_week is not null and v_week is not null and petrojam_week < v_week)
      ),
      'live', (select count(*)::int from live),
      'outdatedShare', coalesce((
        select count(*) filter (
          where coalesce(outdated, false)
             or (petrojam_week is not null and v_week is not null and petrojam_week < v_week)
        )::numeric / nullif(count(*), 0)
        from live
      ), 0)
    ),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week', t.week,
        'petrojam', t.petrojam,
        'pumpMedian', t.pump_median,
        'pumpMin', t.pump_min,
        'pumpMax', t.pump_max,
        'reports', t.reports,
        'stations', t.stations
      ) order by t.week)
      from trend t
    ), '[]'::jsonb),
    'parishes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'pcode', b.pcode,
        'name', b.name,
        'stations', coalesce(agg.stations, 0),
        'verified', coalesce(agg.verified, 0),
        'priced', coalesce(agg.priced, 0),
        'median', pm.median,
        'gap', case when pm.median is null then null else pm.median - places.wholesale_on(p_grade, v_week) end,
        'vsNational', case
          when pm.median is null or (select pump_median from kpi) is null then null
          else pm.median - (select pump_median from kpi)
        end
      ) order by b.name)
      from geo.boundaries b
      left join (
        select
          s.pcode,
          count(*)::int as stations,
          count(*) filter (where s.status = 'verified')::int as verified,
          count(*) filter (where lv.place_id is not null)::int as priced
        from scope s
        left join live lv on lv.place_id = s.id
        group by s.pcode
      ) agg on agg.pcode = b.pcode
      left join parish_median pm on pm.pcode = b.pcode
      where b.admin_level = 1
        and b.pcode ~ '^JM[0-9]{2}$'
    ), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object(
        'brandId', grp.brand_id,
        'name', grp.brand_name,
        'stations', grp.stations,
        'priced', grp.priced,
        'median', grp.median
      ) order by grp.brand_name)
      from (
        select
          s.brand_id,
          s.brand_name,
          count(*)::int as stations,
          count(*) filter (where lv.place_id is not null)::int as priced,
          percentile_cont(0.5) within group (order by cp.price_per_litre) as median
        from scope s
        left join live lv on lv.place_id = s.id
        left join current_prices cp on cp.place_id = s.id
        group by s.brand_id, s.brand_name
      ) grp
    ), '[]'::jsonb),
    'stations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'placeId', s.id,
        'name', s.name,
        'address', s.address,
        'brand', s.brand_name,
        'brandId', s.brand_id,
        'pcode', s.pcode,
        'parish', s.parish_name,
        'status', s.status,
        'price', lv.price_per_litre,
        'gap', case
          when lv.price_per_litre is null then null
          else lv.price_per_litre - places.wholesale_on(p_grade, v_week)
        end,
        'vsParish', case
          when lv.price_per_litre is null or pm.median is null then null
          else lv.price_per_litre - pm.median
        end,
        'reportCount', lv.report_count,
        'reporterCount', coalesce(rc.reporters, 0),
        'confidence', lv.confidence,
        'lastReportAt', lv.last_report_at,
        'outdated', case
          when lv.place_id is null then null
          else coalesce(lv.outdated, false)
            or (lv.petrojam_week is not null and v_week is not null and lv.petrojam_week < v_week)
        end,
        'pinState', s.pin_state,
        'parishTextMismatch', s.parish_mismatch,
        'lat', s.lat,
        'lng', s.lng
      ) order by lv.price_per_litre nulls last, s.name)
      from scope s
      left join live lv on lv.place_id = s.id
      left join parish_median pm on pm.pcode = s.pcode
      left join (
        select place_id, count(distinct reporter_key)::int as reporters
        from accepted
        group by place_id
      ) rc on rc.place_id = s.id
    ), '[]'::jsonb),
    'quality', jsonb_build_object(
      'parishMismatch', (
        select count(*)::int
        from places.place p
        join geo.boundaries g on g.admin_level = 1 and g.pcode = left(p.pcode, 4)
        where p.place_type = 'gas_station'
          and p.duplicate_of is null
          and p.parish is not null
          and places.parish_text_key(p.parish) is distinct from places.parish_text_key(g.name)
      ),
      'noBrand', (
        select count(*)::int
        from places.place p
        where p.place_type = 'gas_station'
          and p.duplicate_of is null
          and p.brand_id is null
      ),
      'pinUnchecked', (
        select count(*)::int
        from places.place p
        where p.place_type = 'gas_station'
          and p.duplicate_of is null
          and p.pin_state = 'unchecked'
      ),
      'verifiedNoDate', (
        select count(*)::int
        from places.place p
        where p.place_type = 'gas_station'
          and p.duplicate_of is null
          and p.status = 'verified'
          and p.verified_at is null
      ),
      'inReview', (
        select count(*)::int
        from places.price_report_check
        where status in ('review', 'waiting_place')
      )
    )
  ) into result;

  return result;
end;
$$;

revoke all on function places.station_analytics(text, date, text, uuid, boolean) from public, anon, authenticated;
grant execute on function places.station_analytics(text, date, text, uuid, boolean) to service_role;

-- 7. Verify gate: "pin checked or moved" (Rule 4). Same name, arguments and missing-item words;
--    only the pin line now accepts 'offset' as well as 'confirmed'.
create or replace function places.station_verify_missing(p_place_id text)
returns text[]
language plpgsql
stable
security definer
set search_path to 'places', 'geo', 'public'
as $$
declare
  p places.place;
  missing text[] := array[]::text[];
begin
  select * into p from places.place where id = p_place_id;
  if p.id is null then
    return array['Station not found'];
  end if;
  if nullif(btrim(p.name), '') is null then missing := array_append(missing, 'Name'::text); end if;
  if p.brand_id is null then missing := array_append(missing, 'Brand'::text); end if;
  -- The parish map decides; a database without the map (test copy) falls back to Jamaica's box.
  if places.parish_name_at(p.lat, p.lng) is null and (
    exists (select 1 from geo.boundaries where admin_level = 1)
    or not (p.lat between 17.6 and 18.6 and p.lng between -78.45 and -76.15)
  ) then
    missing := array_append(missing, 'Pin inside Jamaica'::text);
  end if;
  if p.pin_state not in ('confirmed', 'offset') then missing := array_append(missing, 'Pin checked'::text); end if;
  if exists (
    select 1 from places.place o
    where o.id <> p.id
      and o.place_type = p.place_type
      and o.status in ('pending','learnt','verified')
      and o.duplicate_of is null
      and public.st_dwithin(o.geog, p.geog, 50)
  ) then
    missing := array_append(missing, 'No duplicate nearby'::text);
  end if;
  return missing;
end;
$$;

revoke all on function places.station_verify_missing(text) from public, anon, authenticated;
grant execute on function places.station_verify_missing(text) to service_role;

-- 8. Merge moves everything (Rule 5), in the caller's transaction.
--    Keeps the same signature and answers as before: errors 'Choose two different places',
--    'A reason is required', 'Place not found'.
create or replace function places.merge_place(p_keep text, p_drop text, p_reason text, p_actor text)
returns void
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_fill_ids text[];
  v_fill_id text;
  v_payload jsonb;
  v_new jsonb;
  v_win_ctid tid;
  g text;
  v_drop_check places.station_check;
  v_keep_check places.station_check;
begin
  if p_keep is null or p_drop is null or p_keep = p_drop then
    raise exception 'Choose two different places';
  end if;
  if v_reason = '' then
    raise exception 'A reason is required';
  end if;
  if not exists (select 1 from places.place where id = p_keep for update) then
    raise exception 'Place not found';
  end if;
  if not exists (select 1 from places.place where id = p_drop for update) then
    raise exception 'Place not found';
  end if;

  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', v_reason, true);

  -- 8a. Fill links whose check belongs to the dropped station. The ids come from the
  --     station_check_item rows (indexed by check_id / source+ref_id), then each transaction is
  --     read and written by its primary key: no scan of the whole transactions table.
  select coalesce(array_agg(distinct i.ref_id), '{}'::text[])
    into v_fill_ids
  from places.station_check_item i
  join places.station_check c on c.id = i.check_id
  where i.source = 'fleet_fill'
    and (c.place_id = p_drop or c.resolved_place_id = p_drop);

  -- 8b. Aliases and facilities (same as before).
  insert into places.place_alias (place_id, kind, raw_value, normalized_value, lat, lng, source)
  select p_keep, a.kind, a.raw_value, a.normalized_value, a.lat, a.lng, 'import'
  from places.place_alias a
  where a.place_id = p_drop
    and not exists (
      select 1
      from places.place_alias kept
      where kept.place_id = p_keep
        and kept.kind is not distinct from a.kind
        and kept.normalized_value is not distinct from a.normalized_value
    );

  insert into places.place_facility (place_id, facility_type, label, attributes, source)
  select p_keep, f.facility_type, f.label, f.attributes, 'admin'
  from places.place_facility f
  where f.place_id = p_drop
    and not exists (
      select 1
      from places.place_facility kept
      where kept.place_id = p_keep
        and kept.facility_type = f.facility_type
        and kept.label is not distinct from f.label
    );

  -- 8c. Every other places table that points at a place id (fleet_price_report +
  --     plug_price_report are what the places.price_report view reads; price_current is below).
  update places.fleet_price_report set place_id = p_keep where place_id = p_drop;
  update places.plug_price_report set place_id = p_keep where place_id = p_drop;
  update places.price_observation
     set place_id = case when place_id = p_drop then p_keep else place_id end,
         station_id = case when station_id = p_drop then p_keep else station_id end
   where place_id = p_drop or station_id = p_drop;
  update places.published_fuel_price set place_id = p_keep where place_id = p_drop;
  update places.place_capability
     set place_id = case when place_id = p_drop then p_keep else place_id end,
         station_id = case when station_id = p_drop then p_keep else station_id end
   where place_id = p_drop or station_id = p_drop;
  update places.place_change_proposal set place_id = p_keep where place_id = p_drop;
  update places.place_evidence set place_id = p_keep where place_id = p_drop;
  update places.place set duplicate_of = p_keep, updated_at = now()
   where duplicate_of = p_drop and id <> p_keep;

  -- 8d. Current prices: one row per grade on the kept station, the newest observation wins.
  for g in
    select distinct pc.grade
    from places.price_current pc
    where pc.place_id in (p_keep, p_drop) or pc.station_id in (p_keep, p_drop)
  loop
    select pc.ctid into v_win_ctid
    from places.price_current pc
    where pc.grade = g
      and (pc.place_id in (p_keep, p_drop) or pc.station_id in (p_keep, p_drop))
    order by pc.observed_at desc nulls last, pc.last_report_at desc nulls last,
             pc.valid_until desc nulls last, pc.station_id
    limit 1;

    delete from places.price_current pc
    where pc.grade = g
      and pc.ctid <> v_win_ctid
      and (pc.place_id in (p_keep, p_drop) or pc.station_id in (p_keep, p_drop));

    update places.price_current pc
       set place_id = p_keep, station_id = p_keep
     where pc.ctid = v_win_ctid;
  end loop;

  -- 8e. Station checks. One open check per station: when the kept station already has one, move
  --     the dropped check's items into it and close the dropped one as linked, with the reason.
  select * into v_drop_check
  from places.station_check
  where status = 'open' and place_id = p_drop
  for update;

  if v_drop_check.id is not null then
    select * into v_keep_check
    from places.station_check
    where status = 'open' and place_id = p_keep
    for update;

    if v_keep_check.id is null then
      update places.station_check set place_id = p_keep where id = v_drop_check.id;
    else
      update places.station_check_item set check_id = v_keep_check.id
       where check_id = v_drop_check.id;
      update places.station_check set
        status = 'closed',
        resolution = 'linked',
        resolved_place_id = p_keep,
        resolved_by = p_actor,
        resolved_at = now(),
        reason = v_reason
      where id = v_drop_check.id;
    end if;
  end if;

  -- The rest of the checks (closed history, and the one just closed) also point at the survivor.
  update places.station_check set place_id = p_keep where place_id = p_drop;
  update places.station_check set resolved_place_id = p_keep where resolved_place_id = p_drop;

  -- 8f. Move the station link in the fills found in 8a. Only the station id keys change;
  --     amount, litres and odometer (and every other field) stay exactly as they were.
  foreach v_fill_id in array v_fill_ids
  loop
    select t.payload_json into v_payload
    from fleet.transactions t
    where t.id = v_fill_id
    for update;
    if v_payload is null then
      continue;
    end if;
    v_new := v_payload;
    if v_new->>'matchedStationId' = p_drop then
      v_new := jsonb_set(v_new, '{matchedStationId}', to_jsonb(p_keep), false);
    end if;
    if v_new->'metadata'->>'matchedStationId' = p_drop then
      v_new := jsonb_set(v_new, '{metadata,matchedStationId}', to_jsonb(p_keep), false);
    end if;
    if v_new->'metadata'->'stationResolution'->>'stationId' = p_drop then
      v_new := jsonb_set(v_new, '{metadata,stationResolution,stationId}', to_jsonb(p_keep), false);
    end if;
    if v_new is distinct from v_payload then
      update fleet.transactions
         set payload_json = v_new, updated_at = now()
       where id = v_fill_id;
    end if;
  end loop;

  -- 8g. Mark the dropped station as a duplicate of the survivor.
  update places.place
  set status = 'duplicate',
      duplicate_of = p_keep,
      updated_at = now()
  where id = p_drop;

  perform places.refresh_public_place(p_keep);
  perform places.refresh_public_place(p_drop);
end;
$$;

revoke all on function places.merge_place(text, text, text, text) from public, anon, authenticated;
grant execute on function places.merge_place(text, text, text, text) to service_role;

-- 9. Public place projection: the "outdated" flag beside each public price is the same live rule,
--    so an expired price is shown as outdated even before the daily job flags it.
create or replace function places.refresh_public_place(p_place_id text)
returns void
language plpgsql
security definer
set search_path = places, public
as $$
declare
  place places.place%rowtype;
  next_brand text;
  next_kind text;
  next_category text;
  next_group text;
  next_facilities jsonb;
  next_types text[];
  next_categories text[];
  next_prices jsonb;
  next_price_at timestamptz;
begin
  select * into place from places.place where id = p_place_id;
  if not found or place.status <> 'verified' or place.pin_state = 'offset' then
    delete from places.public_place where id = p_place_id;
    return;
  end if;

  select b.name into next_brand from places.brand b where b.id = place.brand_id;
  if next_brand is null then
    next_brand := 'Independent';
  end if;
  next_kind := places.plug_kind(place.place_type);

  select t.category_code, c.group_code
    into next_category, next_group
  from places.place_type t
  join places.category c on c.code = t.category_code
  where t.slug = place.place_type;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id,
      'type', f.facility_type,
      'category', ft.category_code,
      'label', coalesce(f.label, ft.label),
      'attributes', f.attributes
    ) order by ft.label), '[]'::jsonb),
    coalesce(array_agg(distinct f.facility_type), '{}'),
    coalesce(array_agg(distinct ft.category_code), '{}')
  into next_facilities, next_types, next_categories
  from places.place_facility f
  join places.facility_type ft on ft.slug = f.facility_type
  where f.place_id = place.id;

  select
    case
      when count(pc.grade) = 0 then null
      else coalesce(jsonb_object_agg(pc.grade, to_jsonb(pc.price_per_litre)), '{}'::jsonb)
        || coalesce(jsonb_object_agg(
          pc.grade || '_card',
          jsonb_build_object(
            'price', pc.price_per_litre,
            'confidence', pc.confidence,
            'reports', pc.report_count,
            'petrojam_week', pc.petrojam_week,
            'observed_at', pc.observed_at,
            'outdated', not places.price_is_live(pc.valid_until, pc.outdated)
          )
        ), '{}'::jsonb)
    end,
    max(pc.observed_at)
    into next_prices, next_price_at
  from places.price_current pc
  where pc.place_id = place.id or pc.station_id = place.id;

  if next_prices is null then
    begin
      execute 'select prices, price_updated_at from saved_station_prices where id = $1'
        into next_prices, next_price_at
        using place.id;
    exception when undefined_table then
      next_prices := null;
    end;
  end if;
  if next_prices is null then
    select prices, price_updated_at into next_prices, next_price_at
    from places.public_place
    where id = place.id;
  end if;
  next_prices := coalesce(next_prices, '{}'::jsonb);

  insert into places.public_place (
    id, name, brand, kind, place_type, category_code, group_code,
    lat, lng, pcode, plus_code, address, details,
    facilities, facility_types, facility_categories,
    prices, price_updated_at, updated_at
  ) values (
    place.id, place.name, next_brand, next_kind, place.place_type,
    next_category, next_group, place.lat, place.lng, place.pcode, place.plus_code,
    place.address, place.attributes,
    coalesce(next_facilities, '[]'::jsonb),
    coalesce(next_types, '{}'),
    coalesce(next_categories, '{}'),
    next_prices, next_price_at, now()
  )
  on conflict (id) do update set
    name = excluded.name,
    brand = excluded.brand,
    kind = excluded.kind,
    place_type = excluded.place_type,
    category_code = excluded.category_code,
    group_code = excluded.group_code,
    lat = excluded.lat,
    lng = excluded.lng,
    pcode = excluded.pcode,
    plus_code = excluded.plus_code,
    address = excluded.address,
    details = excluded.details,
    facilities = excluded.facilities,
    facility_types = excluded.facility_types,
    facility_categories = excluded.facility_categories,
    prices = excluded.prices,
    price_updated_at = excluded.price_updated_at,
    updated_at = now();
end;
$$;

-- 10. Daily job: the expired-price flag uses the same live rule (equivalent to valid_until < now()).
create or replace function places.price_engine_daily()
returns void
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  target text;
begin
  update places.price_reporter r
  set trust_weight = least(3.0, greatest(0.1,
        r.trust_weight + 0.05 * (
          case when r.source = 'fleet' then s.fleet_weight else s.plug_weight end - r.trust_weight
        )
      )),
      updated_at = now()
  from places.price_engine_settings s
  where s.id = 1
    and r.last_report_at < now() - interval '30 days'
    and r.updated_at < now() - interval '7 days';

  update places.price_current
  set outdated = true
  where valid_until is not null
    and outdated = false
    and not places.price_is_live(valid_until, outdated);

  for target in
    select distinct place_id from places.price_current
    where outdated and place_id is not null
  loop
    perform places.refresh_public_place(target);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
