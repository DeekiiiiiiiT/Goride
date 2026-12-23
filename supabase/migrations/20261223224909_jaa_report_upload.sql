-- JAA prices now come from the Fuel Prices file staff download after signing in to JAA. JAA's public page ran
-- weeks behind, so everything that read it goes (docs/plans/dominion-jaa.md §15). Stations and answers stay.

-- 1. The public page read is gone -----------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'jaa-check';
  end if;
end;
$$;
drop function if exists private.invoke_jaa_check();
drop function if exists places.jaa_save_upload(uuid, text, timestamptz, jsonb);
drop function if exists places.jaa_finish_run(uuid, text, text, boolean);
drop function if exists places.jaa_start_run(text);
drop table if exists places.jaa_run;
-- Its prices were all dated 10 November 2026 or earlier; none was ever used.
delete from places.jaa_price;

alter table places.jaa_batch add column uploaded_by text, add column file_name text;
comment on column places.jaa_batch.uploaded_at is 'When staff uploaded the file. The age of a price is always its own price_date.';

-- 2. Checking and saving a file -------------------------------------------------------------------
-- p_save false: the same checks and the same figures, and nothing is written. Saves a whole file or nothing.
create function places.jaa_import_report(p_rows jsonb, p_file text, p_actor text, p_save boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_today date := (now() at time zone 'America/Jamaica')::date;
  v_last places.jaa_batch;
  v_batch text;
  v_newest date;
  v_missing text;
  v_older int;
  v_newer int;
  v_result jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'There are no prices in this file.';
  end if;
  -- Two people saving at once: the second waits, then is checked against what the first one saved.
  if p_save then perform pg_advisory_xact_lock(hashtext('places.jaa_import_report')); end if;

  drop table if exists pg_temp.jaa_in;
  create temp table jaa_in on commit drop as
  select distinct on (site_key, fuel_label) * from (
    select
      btrim(regexp_replace(r->>'company', '\s+', ' ', 'g')) as company,
      btrim(regexp_replace(r->>'station', '\s+', ' ', 'g')) as station_name,
      nullif(btrim(regexp_replace(regexp_replace(coalesce(r->>'address', ''), '\s+', ' ', 'g'), '\s+,', ',', 'g'), ' ,'), '') as address,
      nullif(btrim(r->>'parish'), '') as parish,
      btrim(r->>'fuel') as fuel_label,
      (r->>'price')::numeric(8, 2) as price,
      (r->>'price_date')::date as price_date,
      regexp_replace(upper(r->>'company'), '[^A-Z0-9]', '', 'g') || '|' || regexp_replace(upper(r->>'station'), '[^A-Z0-9]', '', 'g')
        || '|' || regexp_replace(upper(coalesce(r->>'address', '')), '[^A-Z0-9]', '', 'g') || '|' || coalesce(places.jaa_parish_key(r->>'parish'), '') as site_key
    from jsonb_array_elements(p_rows) r
  ) x
  -- A station listed twice for one fuel: its newest price; a date still to come is a mistake and goes last.
  order by site_key, fuel_label, price_date > v_today nulls first, price_date desc nulls first, price desc nulls first;

  if exists (select 1 from jaa_in where coalesce(company, '') = '' or coalesce(station_name, '') = '' or coalesce(fuel_label, '') = ''
      or price is null or price <= 0 or price_date is null) then
    raise exception 'A row in this file has a missing or wrong value.';
  end if;

  select string_agg(w.label, ', ' order by w.n) into v_missing
  from (values (1, 'e10_87', 'E10 - 87'), (2, 'e10_90', 'E10 - 90'), (3, 'diesel', 'Diesel'), (4, 'ulsd', 'ULSD')) w(n, grade, label)
  where not exists (select 1 from jaa_in i where places.jaa_grade(i.fuel_label) = w.grade);
  if v_missing is not null then
    raise exception 'This file has no prices for %. Download the full report, with every fuel.', v_missing;
  end if;

  -- A wrong date from JAA (next year) must not make every later file look old.
  select max(price_date) into v_newest from jaa_in where price_date <= v_today;
  if v_newest is null then raise exception 'Every price in this file is dated in the future.'; end if;

  -- The same prices make the same id, whatever the file is called and whatever order its rows are in.
  select 'file-' || md5(string_agg(concat_ws('|', site_key, fuel_label, price, price_date), E'\n' order by site_key, fuel_label)) into v_batch from jaa_in;
  select * into v_last from places.jaa_batch order by read_at desc limit 1;
  if exists (select 1 from places.jaa_batch where batch_id = v_batch) then
    drop table jaa_in;
    return jsonb_build_object('outcome', case when v_last.batch_id = v_batch then 'same' else 'used_before' end);
  end if;

  if v_last.batch_id is not null then
    if (select count(distinct site_key) from jaa_in) < v_last.site_count * 0.7 then
      raise exception 'This file has only % stations; the last one had %. Download the full report, with no filters.',
        (select count(distinct site_key) from jaa_in), v_last.site_count;
    end if;
    select count(*) filter (where i.price_date < x.price_date), count(*) filter (where i.price_date > x.price_date) into v_older, v_newer
    from jaa_in i join places.jaa_site s on s.site_key = i.site_key
    join places.jaa_price x on x.site_id = s.id and x.batch_id = v_last.batch_id and x.fuel_label = i.fuel_label;
    if v_newest < v_last.newest_price_date or (v_newest = v_last.newest_price_date and v_older > v_newer) then
      raise exception 'This file is older than the one you have. Download a new one from JAA.';
    end if;
  end if;

  select jsonb_build_object(
    'outcome', case when p_save then 'saved' else 'ready' end,
    'stations', count(distinct i.site_key), 'prices', count(*),
    'newest_price_date', v_newest,
    'this_week', count(*) filter (where i.price_date >= places.latest_petrojam_date() and i.price_date <= v_today),
    'new_stations', coalesce((select jsonb_agg(n.station_name order by n.station_name) from (
      select distinct on (j.site_key) j.site_key, j.station_name from jaa_in j
      where not exists (select 1 from places.jaa_site s where s.site_key = j.site_key) order by j.site_key) n), '[]'::jsonb),
    'gone_stations', coalesce((select jsonb_agg(s.station_name order by s.station_name) from places.jaa_site s
      where s.last_batch_id = v_last.batch_id and not exists (select 1 from jaa_in j where j.site_key = s.site_key)), '[]'::jsonb),
    'unknown_fuels', coalesce((select jsonb_agg(distinct j.fuel_label) from jaa_in j
      where places.jaa_grade(j.fuel_label) is null and regexp_replace(upper(j.fuel_label), '[^A-Z0-9]', '', 'g') <> 'OCTANE93'), '[]'::jsonb)
  ) into v_result from jaa_in i;

  if p_save then
    insert into places.jaa_batch (batch_id, uploaded_at, read_at, uploaded_by, file_name, row_count, site_count, oldest_price_date, newest_price_date)
    select v_batch, now(), clock_timestamp(), p_actor, left(nullif(btrim(p_file), ''), 200), count(*), count(distinct site_key), min(price_date), v_newest from jaa_in;

    insert into places.jaa_site (site_key, company, station_name, address, parish, parish_key, street_no, street, first_batch_id, last_batch_id)
    select distinct on (i.site_key) i.site_key, i.company, i.station_name, i.address, i.parish, places.jaa_parish_key(i.parish), s.street_no, s.street, v_batch, v_batch
    from jaa_in i left join lateral places.jaa_street(i.address) s on true
    order by i.site_key, i.fuel_label
    on conflict (site_key) do update set last_batch_id = excluded.last_batch_id, updated_at = now();

    insert into places.jaa_price (batch_id, jaa_row_id, site_id, fuel_label, grade, price_per_litre, price_date)
    select v_batch, row_number() over (order by i.site_key, i.fuel_label)::text, s.id, i.fuel_label, places.jaa_grade(i.fuel_label), i.price, i.price_date
    from jaa_in i join places.jaa_site s on s.site_key = i.site_key;
  end if;
  drop table jaa_in;
  return v_result;
end;
$$;

-- 3. Reading --------------------------------------------------------------------------------------
-- The newest JAA price is from before this Petrojam week: time for a new file.
create function places.jaa_file_due()
returns boolean
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select not exists (select 1 from places.jaa_batch)
    or coalesce((select b.newest_price_date from places.jaa_batch b order by b.read_at desc limit 1) < places.latest_petrojam_date(), false)
$$;

create or replace function places.jaa_overview()
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select jsonb_build_object(
    'counts', (select jsonb_build_object(
      'todo', count(*) filter (where status = 'todo'), 'have', count(*) filter (where status = 'have'),
      'added', count(*) filter (where status = 'added'), 'skipped', count(*) filter (where status = 'skipped')) from places.jaa_site_rows()),
    'batch', (select jsonb_build_object('uploaded_at', b.uploaded_at, 'newest_price_date', b.newest_price_date, 'row_count', b.row_count, 'site_count', b.site_count)
      from places.jaa_batch b order by b.read_at desc limit 1),
    'due', places.jaa_file_due()
  )
$$;

-- A station that isn't in the newest file has no JAA price now, whatever an earlier file said.
create or replace function places.jaa_price_state(p_place_ids text[] default null)
returns table (
  site_id uuid, station_name text, jaa_parish text, place_id text, place_name text, place_parish text,
  fuel_label text, grade text, price numeric, price_date date, state text, why text,
  our_price numeric, our_live boolean, our_date timestamptz
)
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with today as (select (now() at time zone 'America/Jamaica')::date as d, places.latest_petrojam_date() as week),
  sites as (
    select s.id, s.station_name, s.parish, s.last_batch_id, k.id as place_id, k.name as place_name, k.parish as place_parish,
      case when k.id is null then 0 else count(*) over (partition by k.id) end as same_place
    from places.jaa_site s
    left join places.place p on p.id = s.place_id
    -- A merged station's link follows it to the kept station.
    left join places.place k on k.id = coalesce(p.duplicate_of, p.id) and k.status = 'verified' and k.duplicate_of is null
    where s.skipped_reason is null
      and s.last_batch_id = (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1)
  ),
  latest as (
    select distinct on (s.id, x.fuel_label) s.*, x.fuel_label, x.grade, x.price_per_litre, x.price_date,
      (select max(y.price_per_litre) from places.jaa_price y where y.site_id = s.id and y.batch_id = s.last_batch_id and y.grade = 'e10_90') as price_90
    from sites s join places.jaa_price x on x.site_id = s.id and x.batch_id = s.last_batch_id
    where p_place_ids is null or s.place_id = any (p_place_ids)
    order by s.id, x.fuel_label, x.price_date desc, x.jaa_row_id
  ),
  mine as (
    select l.*, c.price_per_litre as our_price, coalesce(places.price_is_live(c.valid_until, c.outdated), false) as our_live,
      coalesce(c.last_report_at, c.observed_at) as our_date,
      case
        when l.price_per_litre < 100 or l.price_per_litre > 600 then 'The price looks wrong'
        when l.price_date > t.d then 'The price date is in the future'
        when l.grade = 'e10_87' and l.price_90 is not null and l.price_per_litre > l.price_90 then '87 costs more than 90 here'
        when l.same_place > 1 then 'Two JAA stations are linked to this one'
      end as odd,
      t.d as today, t.week
    from latest l cross join today t
    left join lateral (
      select pc.* from places.price_current pc
      where l.place_id is not null and l.grade is not null and pc.grade = l.grade and coalesce(pc.place_id, pc.station_id) = l.place_id
      order by pc.observed_at desc nulls last limit 1
    ) c on true
  )
  select m.id, m.station_name, m.parish, m.place_id, m.place_name, m.place_parish, m.fuel_label, m.grade, m.price_per_litre, m.price_date,
    case
      when m.place_id is null then 'not_linked'
      when m.our_live then 'real'
      when m.odd is not null then 'check'
      when m.week is null or m.price_date < m.week or m.today - m.price_date > 7 then 'old'
      when m.our_date is not null and m.price_date < (m.our_date at time zone 'America/Jamaica')::date then 'old'
      when m.grade is null then 'unused'
      else 'filling'
    end,
    m.odd, m.our_price, m.our_live, m.our_date
  from mine m
$$;

-- 4. Only the server reaches the new functions ----------------------------------------------------
revoke all on function places.jaa_import_report(jsonb, text, text, boolean) from public, anon, authenticated;
revoke all on function places.jaa_file_due() from public, anon, authenticated;
grant execute on function places.jaa_import_report(jsonb, text, text, boolean) to service_role;
grant execute on function places.jaa_file_due() to service_role;

notify pgrst, 'reload schema';
