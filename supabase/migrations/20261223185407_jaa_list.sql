-- JAA list: stations and prices published by the Jamaica Automobile Association, kept in their own
-- tables (docs/plans/dominion-jaa.md). Nothing here writes to a Roam station or a Roam price: the only
-- way in is places.jaa_add_station, run by a person, which creates one new verified station.

-- 1. Tables ---------------------------------------------------------------------------------------
create table places.jaa_batch (
  batch_id text primary key,
  uploaded_at timestamptz,
  read_at timestamptz not null default now(),
  row_count int not null,
  site_count int not null,
  oldest_price_date date,
  newest_price_date date
);

create table places.jaa_run (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  started_by text not null,
  outcome text not null default 'running' check (outcome in ('running', 'new_upload', 'nothing_new', 'failed')),
  blocked boolean not null default false,
  message text,
  batch_id text references places.jaa_batch(batch_id)
);
create unique index jaa_run_one_running on places.jaa_run ((true)) where outcome = 'running';
create index jaa_run_started on places.jaa_run (started_at desc);

create table places.jaa_site (
  id uuid primary key default gen_random_uuid(),
  site_key text not null unique,
  company text not null,
  station_name text not null,
  address text,
  parish text,
  parish_key text,
  street_no text,
  street text,
  first_batch_id text not null references places.jaa_batch(batch_id),
  last_batch_id text not null references places.jaa_batch(batch_id),
  place_id text references places.place(id) on delete set null,
  place_was_added boolean not null default false,
  skipped_reason text check (skipped_reason in ('duplicate_listing', 'closed', 'not_a_station', 'other')),
  skipped_note text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (place_id is null or skipped_reason is null),
  check (skipped_reason is distinct from 'other' or nullif(btrim(skipped_note), '') is not null)
);
-- One JAA station for one of ours (Rule 3).
create unique index jaa_site_one_per_place on places.jaa_site (place_id) where place_id is not null;
create index jaa_site_last_batch on places.jaa_site (last_batch_id);
create index jaa_site_first_batch on places.jaa_site (first_batch_id);
create index jaa_site_address on places.jaa_site (parish_key, street, street_no);

create table places.jaa_price (
  batch_id text not null references places.jaa_batch(batch_id) on delete cascade,
  jaa_row_id text not null,
  site_id uuid not null references places.jaa_site(id) on delete cascade,
  fuel_label text not null,
  grade text check (grade in ('e10_87', 'e10_90', 'diesel', 'ulsd')),
  price_per_litre numeric(8, 2) not null check (price_per_litre > 0),
  price_date date not null,
  primary key (batch_id, jaa_row_id)
);
create index jaa_price_site on places.jaa_price (site_id, batch_id);

-- Only a decision is worth a line in the change log, not every daily reading.
create trigger jaa_site_master_change
  after update on places.jaa_site
  for each row
  when (old.place_id is distinct from new.place_id or old.skipped_reason is distinct from new.skipped_reason)
  execute function fleet.log_master_change();

-- 2. Tidying --------------------------------------------------------------------------------------
-- "77A OLD HARBOUR RD." and "77 Old Harbour Road" become the same words. Used only to suggest.
create function places.jaa_tidy(p text)
returns text
language sql
immutable
set search_path to ''
as $$
  select btrim(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      -- 1. capitals, no half numbers, no apostrophes, "22 - 24" = "22-24"
      regexp_replace(regexp_replace(regexp_replace(upper(coalesce(p, '')), '\s\d\s*/\s*\d\M', ' ', 'g'), '[''’`]', '', 'g'), '(\d)\s*[-–&]\s*(\d)', '\1-\2', 'g'),
      -- 2. short words in full; "ST" is Street unless a saint follows
      '\mST\M(?!\.?\s*(ANN|ANDREW|MARY|JAMES|THOMAS|CATHERINE|ELIZABETH|JOHN|LUCIA|MARGARET|GEORGE)S?\M)', 'STREET', 'g'),
      '\mRD\M', 'ROAD', 'g'), '\mAVE?\M', 'AVENUE', 'g'), '\mBLVD\M', 'BOULEVARD', 'g'), '\mDR\M', 'DRIVE', 'g'),
      '\mLN\M', 'LANE', 'g'), '\mPKWY\M', 'PARKWAY', 'g'), '\mHWY\M', 'HIGHWAY', 'g'), '\mPL\M', 'PLACE', 'g'),
      '\mE\M', 'EAST', 'g'), '\mW\M', 'WEST', 'g'),
    '[^A-Z0-9-]+', ' ', 'g'))
$$;

-- The street number (first digits only: "77A" and "77-79" are both 77) and the street, or nulls.
create function places.jaa_street(p text)
returns table (street_no text, street text)
language sql
immutable
set search_path to ''
as $$
  with t as (select places.jaa_tidy(p) as v),
  kinds as (select 'ROAD|AVENUE|STREET|DRIVE|LANE|BOULEVARD|PARKWAY|TERRACE|PLACE|CRESCENT|HIGHWAY|CLOSE|WAY' as k),
  numbered as (
    select regexp_match(t.v, '\m(\d+)[A-Z]?(?:-\d+[A-Z]?)*\s+((?:[A-Z]+\s+){1,3}(?:' || kinds.k || '))\M') as m from t, kinds
  ),
  plain as (
    select regexp_match(t.v, '\m((?:[A-Z]+\s+){1,3}(?:' || kinds.k || '))\M') as m from t, kinds
  )
  select numbered.m[1], coalesce(numbered.m[2], plain.m[1]) from numbered, plain
$$;

-- JAA writes "Kingston & St. Andrew"; Roam keeps two parishes. Both sides use one word for them.
create function places.jaa_parish_key(p text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
    when v is null or v = '' then null
    when v in ('KINGSTON', 'SAINT ANDREW', 'KINGSTON SAINT ANDREW', 'KINGSTON AND SAINT ANDREW') then 'KINGSTON SAINT ANDREW'
    else v end
  from (select btrim(regexp_replace(regexp_replace(upper(coalesce(p, '')), '\mST\M\.?', 'SAINT', 'g'), '[^A-Z]+', ' ', 'g')) as v) x
$$;

-- Rule 8. Anything not listed (INDEPENDENT, BOOT, EPPING, REGENCY…) has no brand: a person picks it.
create function places.jaa_brand_slug(p_company text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case upper(btrim(p_company))
    when 'TOTAL JAMAICA' then 'totalenergies'
    when 'TEXACO' then 'texaco'
    when 'RUBIS' then 'rubis'
    when 'COOL OASIS' then 'cool_oasis'
    when 'FESCO' then 'fesco'
    when 'JOHNSONS PETROLEUM' then 'johnsons'
    when 'PETCOM' then 'petcom'
    when 'UNIPET' then 'unipet'
    when 'JAMGAS' then 'jamgas'
  end
$$;

-- Rule 12: an exact list. places.map_fuel_grade must not be used here (it turns 93 into 90).
create function places.jaa_grade(p_label text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case regexp_replace(upper(coalesce(p_label, '')), '[^A-Z0-9]', '', 'g')
    when 'E1087' then 'e10_87'
    when 'E1090' then 'e10_90'
    when 'DIESEL' then 'diesel'
    when 'ULSD' then 'ulsd'
  end
$$;

-- 3. Checking JAA ---------------------------------------------------------------------------------
-- Starts a check. Null: another one is running, or (daily job only) JAA blocked us in the last 3 days.
create function places.jaa_start_run(p_by text)
returns uuid
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_id uuid;
begin
  update places.jaa_run set outcome = 'failed', finished_at = now(), message = 'The check stopped before it finished.'
  where outcome = 'running' and started_at < now() - interval '5 minutes';
  if p_by = 'schedule' and exists (
    select 1 from (select blocked, started_at from places.jaa_run order by started_at desc limit 1) r
    where r.blocked and r.started_at > now() - interval '71 hours'
  ) then
    return null;
  end if;
  insert into places.jaa_run (started_by) values (coalesce(nullif(p_by, ''), 'unknown'))
  on conflict do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create function places.jaa_finish_run(p_run uuid, p_outcome text, p_message text default null, p_blocked boolean default false)
returns void
language sql
security definer
set search_path to 'places', 'public'
as $$
  update places.jaa_run set outcome = p_outcome, finished_at = now(), message = left(p_message, 300), blocked = coalesce(p_blocked, false),
    batch_id = coalesce(batch_id, case when p_outcome = 'nothing_new' then (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1) end)
  where id = p_run and outcome = 'running';
$$;

-- Saves one whole upload or nothing. The same upload twice adds nothing.
create function places.jaa_save_upload(p_run uuid, p_batch_id text, p_uploaded_at timestamptz, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_last places.jaa_batch;
  v_sites int;
  v_rows int;
  v_new int;
  v_unknown text[];
  v_missing text;
begin
  if nullif(btrim(p_batch_id), '') is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'JAA sent nothing to save.';
  end if;
  if not exists (select 1 from places.jaa_run where id = p_run and outcome = 'running' for update) then
    raise exception 'This check is no longer running.';
  end if;
  if exists (select 1 from places.jaa_batch where batch_id = p_batch_id) then
    perform places.jaa_finish_run(p_run, 'nothing_new');
    return jsonb_build_object('outcome', 'nothing_new', 'new_sites', 0, 'prices', 0);
  end if;

  create temp table jaa_in on commit drop as
  select
    r->>'id' as jaa_row_id,
    btrim(regexp_replace(r->>'company', '\s+', ' ', 'g')) as company,
    btrim(regexp_replace(r->>'station', '\s+', ' ', 'g')) as station_name,
    nullif(btrim(regexp_replace(regexp_replace(coalesce(r->>'address', ''), '\s+', ' ', 'g'), '\s+,', ',', 'g'), ' ,'), '') as address,
    nullif(btrim(r->>'parish'), '') as parish,
    btrim(r->>'fuel') as fuel_label,
    (r->>'price')::numeric(8, 2) as price,
    (r->>'price_date')::date as price_date,
    regexp_replace(upper(r->>'company'), '[^A-Z0-9]', '', 'g') || '|' || regexp_replace(upper(r->>'station'), '[^A-Z0-9]', '', 'g')
      || '|' || regexp_replace(upper(coalesce(r->>'address', '')), '[^A-Z0-9]', '', 'g') || '|' || coalesce(places.jaa_parish_key(r->>'parish'), '') as site_key
  from jsonb_array_elements(p_rows) r;

  if exists (select 1 from jaa_in where nullif(jaa_row_id, '') is null or coalesce(company, '') = '' or coalesce(station_name, '') = ''
      or coalesce(fuel_label, '') = '' or price is null or price <= 0 or price_date is null) then
    raise exception 'JAA sent a row with a missing or wrong value.';
  end if;

  select count(distinct site_key), count(*) into v_sites, v_rows from jaa_in;
  select * into v_last from places.jaa_batch order by read_at desc limit 1;
  if v_last.batch_id is not null and v_sites < v_last.site_count * 0.7 then
    raise exception 'JAA sent only % stations; the last upload had %.', v_sites, v_last.site_count;
  end if;

  -- A fuel Roam uses that was there last time and is gone now: JAA renamed it or the read missed it.
  select string_agg(distinct x.fuel_label, ', ') into v_missing from places.jaa_price x
  where x.batch_id = v_last.batch_id and x.grade is not null and not exists (select 1 from jaa_in i where places.jaa_grade(i.fuel_label) = x.grade);
  if v_missing is not null then
    raise exception 'JAA sent no prices for %. Nothing was saved.', v_missing;
  end if;

  insert into places.jaa_batch (batch_id, uploaded_at, row_count, site_count, oldest_price_date, newest_price_date)
  select p_batch_id, p_uploaded_at, v_rows, v_sites, min(price_date), max(price_date) from jaa_in;

  with ins as (
    insert into places.jaa_site (site_key, company, station_name, address, parish, parish_key, street_no, street, first_batch_id, last_batch_id)
    select distinct on (i.site_key) i.site_key, i.company, i.station_name, i.address, i.parish, places.jaa_parish_key(i.parish),
      s.street_no, s.street, p_batch_id, p_batch_id
    from jaa_in i left join lateral places.jaa_street(i.address) s on true
    order by i.site_key, i.jaa_row_id
    on conflict (site_key) do update set last_batch_id = excluded.last_batch_id, updated_at = now()
    returning first_batch_id = p_batch_id as is_new
  )
  select count(*) filter (where is_new) into v_new from ins;

  insert into places.jaa_price (batch_id, jaa_row_id, site_id, fuel_label, grade, price_per_litre, price_date)
  select p_batch_id, i.jaa_row_id, s.id, i.fuel_label, places.jaa_grade(i.fuel_label), i.price, i.price_date
  from jaa_in i join places.jaa_site s on s.site_key = i.site_key;

  select array_agg(distinct fuel_label) into v_unknown from jaa_in
  where places.jaa_grade(fuel_label) is null and regexp_replace(upper(fuel_label), '[^A-Z0-9]', '', 'g') <> 'OCTANE93';

  update places.jaa_run set outcome = 'new_upload', finished_at = now(), batch_id = p_batch_id,
    message = case when v_unknown is not null then 'New fuel names from JAA: ' || array_to_string(v_unknown, ', ') end
  where id = p_run;
  drop table jaa_in;
  return jsonb_build_object('outcome', 'new_upload', 'new_sites', v_new, 'prices', v_rows, 'unknown_fuels', to_jsonb(v_unknown));
end;
$$;

-- 4. Reading --------------------------------------------------------------------------------------
-- Which of our verified stations each unanswered JAA station might be. Suggestions only (Rule 2).
create function places.jaa_matches(p_site uuid default null)
returns table (site_id uuid, place_id text, strong boolean, reason text, taken_by text)
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with ours as (
    select p.id, p.brand_id, places.jaa_parish_key(p.parish) as parish_key, s.street_no, s.street,
      places.jaa_tidy(p.name) as name_t, places.jaa_tidy(coalesce(p.address, '') || ' ' || p.name) as all_t
    from places.place p left join lateral places.jaa_street(p.address) s on true
    where p.place_type = 'gas_station' and p.status = 'verified' and p.duplicate_of is null
  ),
  theirs as (
    select s.*, b.id as brand_id, places.jaa_tidy(s.station_name) as name_t
    from places.jaa_site s left join places.brand b on b.slug = places.jaa_brand_slug(s.company)
    where (p_site is null and s.place_id is null and s.skipped_reason is null) or s.id = p_site
  ),
  pairs as (
    select t.id as site_id, o.id as place_id,
      t.street_no is not null and t.street_no = o.street_no and t.street = o.street as same_door,
      t.street is not null and (o.street = t.street or position(t.street in o.all_t) > 0) as same_street,
      o.street is not null and position(o.street in t.name_t) > 0 as street_in_name,
      length(o.name_t) >= 6 and (position(o.name_t in t.name_t) > 0 or position(t.name_t in o.name_t) > 0) as same_name,
      t.brand_id is not null and o.brand_id is not null and t.brand_id = o.brand_id as same_brand,
      t.brand_id is not null and o.brand_id is not null and t.brand_id <> o.brand_id as other_brand,
      t.brand_id is not null and exists (
        -- "TOTAL JAMAICA GILMOUR DRIVE" and "TotalEnergies Gilmour Drive": the same street in both names
        select 1 from places.jaa_street(o.name_t) x where x.street is not null and position(
          regexp_replace(x.street, '^(TOTALENERGIES|TEXACO|RUBIS|FESCO|PETCOM|UNIPET|JAMGAS|COOL OASIS)\s+', '') in t.name_t || ' ' || coalesce(t.street, '')) > 0
      ) as street_in_both_names,
      t.brand_id is not null and t.brand_id = o.brand_id and exists (
        -- "FESCO Braeton" and "FESCO SERVICE STATION BRAETON PKWY": the same place word in both
        select 1 from regexp_split_to_table(o.name_t, '[^A-Z]+') w
        where length(w) >= 5 and w not in ('SERVICE', 'STATION', 'PETROLEUM', 'LIMITED', 'STREET', 'AVENUE', 'DRIVE', 'BOULEVARD', 'HIGHWAY', 'TERRACE',
            'TOTAL', 'TOTALENERGIES', 'JAMAICA', 'TEXACO', 'RUBIS', 'FESCO', 'PETCOM', 'UNIPET', 'JAMGAS', 'JOHNSONS', 'OASIS',
            'SPANISH', 'HARBOUR', 'KINGSTON', 'SPRING', 'CONSTANT', 'HILLS')
          and position(' ' || w || ' ' in ' ' || t.name_t || ' ' || places.jaa_tidy(t.address) || ' ') > 0
      ) as same_area
    from theirs t join ours o on o.parish_key = t.parish_key
  )
  select p.site_id, p.place_id, p.same_door and not p.other_brand,
    case
      when p.same_door and p.other_brand then 'Same street number, street and parish. Different brand'
      when p.same_door then 'Same street number, street and parish'
      when p.same_name then 'Same name and parish'
      when p.same_street or p.street_in_name or p.street_in_both_names then 'Same brand, street and parish'
      else 'Same brand and area' end,
    (select x.station_name from places.jaa_site x where x.place_id = p.place_id and x.id <> p.site_id)
  from pairs p
  where p.same_door or (p.same_name and not p.other_brand) or (p.same_brand and (p.same_street or p.street_in_name or p.street_in_both_names)) or p.same_area
$$;

-- One row for each JAA station still worth showing, with its status and badge.
create function places.jaa_site_rows()
returns table (id uuid, status text, badge text, listed boolean)
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with latest as (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1),
  m as (
    select x.site_id, count(*) as n, count(*) filter (where x.strong and x.taken_by is null) as strong
    from places.jaa_matches() x group by x.site_id
  ),
  shared as (
    select s.parish_key, s.street_no, s.street from places.jaa_site s
    where s.street_no is not null and s.street is not null and s.last_batch_id = (select batch_id from latest)
      and s.skipped_reason is distinct from 'duplicate_listing'
    group by 1, 2, 3 having count(*) > 1
  )
  select s.id,
    case when s.place_id is not null then case when s.place_was_added then 'added' else 'have' end
         when s.skipped_reason is not null then 'skipped' else 'todo' end,
    case when s.last_batch_id is distinct from l.batch_id then 'gone'
         when s.place_id is not null or s.skipped_reason is not null then null
         when sh.street is not null then 'shared'
         when m.strong = 1 then 'yours'
         when m.n > 0 then 'maybe'
         else 'new' end,
    s.last_batch_id is not distinct from l.batch_id
  from places.jaa_site s
  cross join latest l
  left join m on m.site_id = s.id
  left join shared sh on sh.parish_key is not distinct from s.parish_key and sh.street_no = s.street_no and sh.street = s.street
  -- Gone and never answered: nothing left to answer.
  where s.last_batch_id is not distinct from l.batch_id or s.place_id is not null or s.skipped_reason is not null
$$;

-- Every current JAA price and what it is used for. The ONLY place Rule 9 is decided.
create function places.jaa_price_state(p_place_ids text[] default null)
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
      -- Gone from JAA and never answered: nothing to show (same as jaa_site_rows).
      and (s.place_id is not null or s.last_batch_id = (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1))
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

-- For Roam Plug: only what fills a gap now. {"<place>": {"e10_90": {"price": 218.60, "price_date": "2026-12-18"}}}
create function places.jaa_gap_prices(p_place_ids text[])
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select coalesce(jsonb_object_agg(x.place_id, x.prices), '{}'::jsonb) from (
    select s.place_id, jsonb_object_agg(s.grade, jsonb_build_object('price', s.price, 'price_date', s.price_date)) as prices
    from places.jaa_price_state(coalesce(p_place_ids, '{}'::text[])) s where s.state = 'filling' group by s.place_id
  ) x
$$;

create function places.jaa_overview()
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
    'batch', (select to_jsonb(b) - 'batch_id' from places.jaa_batch b order by b.read_at desc limit 1),
    'last_run', (select jsonb_build_object('outcome', r.outcome, 'at', coalesce(r.finished_at, r.started_at), 'message', r.message, 'blocked', r.blocked)
      from places.jaa_run r order by r.started_at desc limit 1),
    'last_good_at', (select max(r.finished_at) from places.jaa_run r where r.outcome in ('new_upload', 'nothing_new'))
  )
$$;

create function places.jaa_site_list(
  p_status text default 'todo', p_badge text default null, p_q text default null, p_parish text default null,
  p_company text default null, p_sort text default 'match', p_limit int default 50, p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with rows as materialized (select * from places.jaa_site_rows()),
  hit as materialized (
    select s.id, s.station_name, s.company, s.address, s.parish, r.status, r.badge, r.listed,
      row_number() over (order by
        case when p_sort = 'match' then case r.badge when 'yours' then 0 when 'maybe' then 1 when 'shared' then 2 when 'new' then 3 else 4 end end,
        case when p_sort = 'parish' then s.parish end,
        case when p_sort = 'name' then null else s.parish end nulls last,
        s.station_name, s.id) as n
    from places.jaa_site s join rows r on r.id = s.id
    where (coalesce(p_status, '') = '' or r.status = p_status)
      and (coalesce(p_badge, '') = '' or r.badge = p_badge)
      and (coalesce(p_parish, '') = '' or s.parish = p_parish)
      and (coalesce(p_company, '') = '' or s.company = p_company)
      and (coalesce(btrim(p_q), '') = '' or position(places.jaa_tidy(p_q) in places.jaa_tidy(s.station_name || ' ' || s.company || ' ' || coalesce(s.address, ''))) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from hit),
    'ids', coalesce((select jsonb_agg(h.id order by h.n) from hit h), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(h) - 'n' || jsonb_build_object('fuels', (
        select coalesce(jsonb_agg(distinct f.label), '[]'::jsonb) from (
          select coalesce(x.grade, x.fuel_label) as label from places.jaa_price x join places.jaa_site z on z.id = x.site_id and z.last_batch_id = x.batch_id where x.site_id = h.id) f)) order by h.n)
      from hit h where h.n > greatest(p_offset, 0) and h.n <= greatest(p_offset, 0) + least(greatest(p_limit, 1), 200)), '[]'::jsonb),
    'parishes', coalesce((select jsonb_agg(distinct s.parish) from places.jaa_site s join rows r on r.id = s.id where s.parish is not null), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(distinct s.company) from places.jaa_site s join rows r on r.id = s.id), '[]'::jsonb)
  )
$$;

create function places.jaa_site_get(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select jsonb_build_object(
    'id', s.id, 'station_name', s.station_name, 'company', s.company, 'address', s.address, 'parish', s.parish, 'has_number', s.street_no is not null,
    'brand', (select jsonb_build_object('id', b.id, 'name', b.name) from places.brand b where b.slug = places.jaa_brand_slug(s.company)),
    'street', s.street,
    'status', r.status, 'badge', r.badge, 'listed', r.listed,
    'uploaded_at', (select b.uploaded_at from places.jaa_batch b where b.batch_id = s.last_batch_id),
    'prices', coalesce((select jsonb_agg(jsonb_build_object('fuel', x.fuel_label, 'grade', x.grade, 'price', x.price_per_litre, 'date', x.price_date)
        order by array_position(array['e10_87','e10_90','diesel','ulsd'], x.grade) nulls last)
      from places.jaa_price x where x.site_id = s.id and x.batch_id = s.last_batch_id), '[]'::jsonb),
    'matches', case when r.status = 'todo' then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'address', p.address, 'parish', p.parish, 'brand', b.name,
        'strong', m.strong, 'reason', m.reason, 'taken_by', m.taken_by) order by m.taken_by is not null, m.strong desc, p.name)
      from (select * from places.jaa_matches(s.id) q order by q.taken_by is not null, q.strong desc limit 3) m
      join places.place p on p.id = m.place_id left join places.brand b on b.id = p.brand_id), '[]'::jsonb) else '[]'::jsonb end,
    'shared_with', case when r.badge = 'shared' then coalesce((
      select jsonb_agg(o.station_name order by o.station_name) from places.jaa_site o
      where o.id <> s.id and o.last_batch_id = s.last_batch_id and o.parish_key is not distinct from s.parish_key
        and o.street_no = s.street_no and o.street = s.street), '[]'::jsonb) else '[]'::jsonb end,
    -- JAA renamed it or fixed its address: exactly one answered station that has left the list still fits.
    'was', case when r.status = 'todo' then (
      select case when count(*) = 1 then jsonb_build_object('id', min(o.id::text), 'station_name', min(o.station_name), 'address', min(o.address)) end
      from places.jaa_site o
      where o.last_batch_id <> s.last_batch_id and (o.place_id is not null or o.skipped_reason is not null)
        and o.company = s.company and o.parish_key is not distinct from s.parish_key
        and (places.jaa_tidy(o.station_name) = places.jaa_tidy(s.station_name)
          or (o.address is not null and places.jaa_tidy(o.address) = places.jaa_tidy(s.address)))) end,
    'place', (select jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status) from places.place p where p.id = s.place_id),
    'skipped_reason', s.skipped_reason, 'skipped_note', s.skipped_note, 'decided_by', s.decided_by, 'decided_at', s.decided_at
  )
  from places.jaa_site s join places.jaa_site_rows() r on r.id = s.id
  where s.id = p_id
$$;

create function places.jaa_price_list(
  p_fuel text default 'e10_87', p_state text default null, p_q text default null, p_parish text default null, p_limit int default 50, p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with a as materialized (
    select * from places.jaa_price_state() s where coalesce(s.grade, 'octane_93') = p_fuel
  ),
  hit as materialized (
    select a.*, row_number() over (order by array_position(array['filling','real','check','old','unused','not_linked'], a.state), coalesce(a.place_name, a.station_name), a.site_id) as n
    from a
    where (coalesce(p_state, '') = '' or a.state = p_state)
      and (coalesce(p_parish, '') = '' or a.jaa_parish = p_parish)
      and (coalesce(btrim(p_q), '') = '' or position(places.jaa_tidy(p_q) in places.jaa_tidy(coalesce(a.place_name, '') || ' ' || a.station_name)) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from hit),
    'counts', (select jsonb_build_object('filling', count(*) filter (where state = 'filling'), 'real', count(*) filter (where state = 'real'),
      'old', count(*) filter (where state = 'old'), 'unused', count(*) filter (where state = 'unused'), 'check', count(*) filter (where state = 'check'), 'not_linked', count(*) filter (where state = 'not_linked')) from a),
    'parishes', coalesce((select jsonb_agg(distinct jaa_parish) from a where jaa_parish is not null), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(h) - 'n' order by h.n) from hit h
      where h.n > greatest(p_offset, 0) and h.n <= greatest(p_offset, 0) + least(greatest(p_limit, 1), 1000)), '[]'::jsonb)
  )
$$;

-- 5. Answering ------------------------------------------------------------------------------------
create function places.jaa_decide(p_id uuid, p_action text, p_place text, p_reason text, p_note text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  s places.jaa_site;
  o places.jaa_site;
  v_taken text;
begin
  select * into s from places.jaa_site where id = p_id for update;
  if s.id is null then raise exception 'This JAA station is gone. Refresh the list.'; end if;
  perform set_config('app.actor', coalesce(p_actor, ''), true);

  if p_action = 'undo' then
    if s.place_id is null and s.skipped_reason is null then raise exception 'There is nothing to undo.'; end if;
    perform set_config('app.reason', 'JAA list: undone', true);
    update places.jaa_site set place_id = null, place_was_added = false, skipped_reason = null, skipped_note = null,
      decided_by = null, decided_at = null, updated_at = now() where id = p_id;
    return jsonb_build_object('ok', true);
  end if;

  if s.place_id is not null or s.skipped_reason is not null then
    raise exception 'Someone already answered this station.' using errcode = 'P0409';
  end if;

  if p_action = 'link' then
    if not exists (select 1 from places.place where id = p_place and place_type = 'gas_station' and status = 'verified' and duplicate_of is null) then
      raise exception 'That station isn''t verified yet. Verify it in Stations first.';
    end if;
    select station_name into v_taken from places.jaa_site where place_id = p_place;
    if v_taken is not null then
      raise exception 'That station is already linked to %. Skip this one as listed twice.', v_taken using errcode = 'P0409';
    end if;
    perform set_config('app.reason', 'JAA list: already have it', true);
    update places.jaa_site set place_id = p_place, place_was_added = false, decided_by = p_actor, decided_at = now(), updated_at = now() where id = p_id;
  elsif p_action = 'skip' then
    if p_reason is null or p_reason not in ('duplicate_listing', 'closed', 'not_a_station', 'other') then raise exception 'Pick a reason.'; end if;
    if p_reason = 'other' and nullif(btrim(p_note), '') is null then raise exception 'Say why.'; end if;
    perform set_config('app.reason', 'JAA list: skipped (' || p_reason || ')', true);
    update places.jaa_site set skipped_reason = p_reason, skipped_note = nullif(btrim(p_note), ''),
      decided_by = p_actor, decided_at = now(), updated_at = now() where id = p_id;
  elsif p_action = 'same_as' then
    select * into o from places.jaa_site where id::text = p_place for update;
    if o.id is null or (o.place_id is null and o.skipped_reason is null) then raise exception 'That earlier station has no answer to move.'; end if;
    perform set_config('app.reason', 'JAA list: JAA changed its details', true);
    update places.jaa_site set place_id = null, place_was_added = false, skipped_reason = null, skipped_note = null,
      decided_by = null, decided_at = null, updated_at = now() where id = o.id;
    update places.jaa_site set place_id = o.place_id, place_was_added = o.place_was_added, skipped_reason = o.skipped_reason,
      skipped_note = o.skipped_note, decided_by = p_actor, decided_at = now(), updated_at = now() where id = p_id;
  else
    raise exception 'Unknown action.';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- One new verified station and its link, or nothing at all (Rule 5: never a pending one).
create function places.jaa_add_station(
  p_id uuid, p_name text, p_brand uuid, p_address text, p_parish text, p_lat double precision, p_lng double precision, p_reason text, p_actor text
)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  s places.jaa_site;
  v_place text;
  v_result jsonb;
begin
  if nullif(btrim(p_reason), '') is null then raise exception 'Say why this station is right'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Name the station'; end if;
  if p_lat is null or p_lng is null then raise exception 'Put the station on the map'; end if;
  select * into s from places.jaa_site where id = p_id for update;
  if s.id is null then raise exception 'This JAA station is gone. Refresh the list.'; end if;
  if s.place_id is not null or s.skipped_reason is not null then
    raise exception 'Someone already answered this station.' using errcode = 'P0409';
  end if;
  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', btrim(p_reason), true);
  insert into places.place (place_type, name, brand_id, address, parish, lat, lng, status, pin_state, origin_app)
  values ('gas_station', btrim(p_name), p_brand, nullif(btrim(p_address), ''),
    coalesce(places.parish_name_at(p_lat, p_lng), nullif(btrim(p_parish), '')), p_lat, p_lng, 'pending', 'confirmed', 'manual')
  returning id into v_place;
  insert into places.place_facility (place_id, facility_type, source) values (v_place, 'fuel_pump', 'admin');
  v_result := places.verify_station(v_place, p_actor, btrim(p_reason));
  if not (v_result->>'ok')::boolean then
    raise exception 'Not ready. Missing: %', (select string_agg(x, ', ') from jsonb_array_elements_text(v_result->'missing') x);
  end if;
  update places.jaa_site set place_id = v_place, place_was_added = true, decided_by = p_actor, decided_at = now(), updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'place_id', v_place);
end;
$$;

-- 6. Once a day, 6:20 am in Jamaica ---------------------------------------------------------------
create or replace function private.invoke_jaa_check()
returns bigint
language plpgsql
security definer
set search_path to 'public', 'extensions', 'net', 'private'
as $$
declare
  secret text;
  req_id bigint;
begin
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then
    raise exception 'fleet_cron_secret missing';
  end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/explorer/jobs/jaa-check',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end;
$$;
alter function private.invoke_jaa_check() owner to postgres;
revoke all on function private.invoke_jaa_check() from public, anon, authenticated, service_role;
grant execute on function private.invoke_jaa_check() to postgres;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; jaa-check not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'jaa-check';
  perform cron.schedule('jaa-check', '20 11 * * *', $cron$select private.invoke_jaa_check()$cron$);
end;
$$;

-- 7. Only the server reaches any of this ----------------------------------------------------------
do $$
declare
  t text;
  f record;
begin
  foreach t in array array['jaa_batch', 'jaa_run', 'jaa_site', 'jaa_price'] loop
    execute format('alter table places.%I enable row level security', t);
    execute format('revoke all on table places.%I from public, anon, authenticated', t);
    execute format('grant all on table places.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'places' and p.proname like 'jaa\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
