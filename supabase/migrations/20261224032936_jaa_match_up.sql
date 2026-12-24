-- JAA Match up (docs/plans/dominion-jaa.md §18): starts from OUR verified stations and puts JAA's station
-- beside each one. Two new tables hold only the "no" answers. Nothing here writes to a Roam station or price.

-- 1. The "no" answers -----------------------------------------------------------------------------
create table places.jaa_not_match (
  place_id text not null references places.place(id) on delete cascade,
  site_id uuid not null references places.jaa_site(id) on delete cascade,
  decided_by text,
  decided_at timestamptz not null default now(),
  primary key (place_id, site_id)
);
create index jaa_not_match_site on places.jaa_not_match (site_id);
create table places.jaa_not_listed (
  place_id text primary key references places.place(id) on delete cascade,
  decided_by text,
  decided_at timestamptz not null default now()
);

-- Matching a station by any road (here, the JAA list, Add this station) clears the "no" answers it replaces.
create function places.jaa_clear_no()
returns trigger
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
begin
  delete from places.jaa_not_listed where place_id = new.place_id;
  delete from places.jaa_not_match where place_id = new.place_id and site_id = new.id;
  return null;
end;
$$;
create trigger jaa_site_clear_no
  after update of place_id on places.jaa_site
  for each row
  when (new.place_id is not null and old.place_id is distinct from new.place_id)
  execute function places.jaa_clear_no();

-- 2. Suggestions ----------------------------------------------------------------------------------
-- The same rules and answers as before, but the words are tidied once a station, not once a pair
-- (it took 2 seconds for 226 × 62 stations).
create or replace function places.jaa_matches(p_site uuid default null)
returns table (site_id uuid, place_id text, strong boolean, reason text, taken_by text)
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with ours as materialized (
    select p.id, p.brand_id, places.jaa_parish_key(p.parish) as parish_key, s.street_no, s.street, n.name_t,
      places.jaa_tidy(coalesce(p.address, '') || ' ' || p.name) as all_t,
      -- "TotalEnergies Gilmour Drive": the street in our own name, without the brand
      (select regexp_replace(x.street, '^(TOTALENERGIES|TEXACO|RUBIS|FESCO|PETCOM|UNIPET|JAMGAS|COOL OASIS)\s+', '') from places.jaa_street(n.name_t) x) as name_street,
      -- the place words in our own name ("BRAETON")
      array(select w from regexp_split_to_table(n.name_t, '[^A-Z]+') w
        where length(w) >= 5 and w not in ('SERVICE', 'STATION', 'PETROLEUM', 'LIMITED', 'STREET', 'AVENUE', 'DRIVE', 'BOULEVARD', 'HIGHWAY', 'TERRACE',
          'TOTAL', 'TOTALENERGIES', 'JAMAICA', 'TEXACO', 'RUBIS', 'FESCO', 'PETCOM', 'UNIPET', 'JAMGAS', 'JOHNSONS', 'OASIS',
          'SPANISH', 'HARBOUR', 'KINGSTON', 'SPRING', 'CONSTANT', 'HILLS')) as words
    from places.place p
    left join lateral places.jaa_street(p.address) s on true
    cross join lateral (select places.jaa_tidy(p.name) as name_t offset 0) n
    where p.place_type = 'gas_station' and p.status = 'verified' and p.duplicate_of is null
  ),
  theirs as materialized (
    select s.id, s.parish_key, s.street_no, s.street, b.id as brand_id, n.name_t, ' ' || n.name_t || ' ' || places.jaa_tidy(s.address) || ' ' as hay
    from places.jaa_site s
    left join places.brand b on b.slug = places.jaa_brand_slug(s.company)
    cross join lateral (select places.jaa_tidy(s.station_name) as name_t offset 0) n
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
      t.brand_id is not null and o.name_street is not null and position(o.name_street in t.name_t || ' ' || coalesce(t.street, '')) > 0 as street_in_both_names,
      t.brand_id is not null and t.brand_id = o.brand_id
        and exists (select 1 from unnest(o.words) w where position(' ' || w || ' ' in t.hay) > 0) as same_area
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

-- JAA's newest file.
create function places.jaa_latest()
returns text language sql stable security definer set search_path to 'places', 'public'
as $$ select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1 $$;

-- One JAA station as it is shown beside one of ours. same_*: true, false, or null when there is nothing to compare.
create function places.jaa_match_card(p_place text, p_site uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select jsonb_build_object(
    'id', s.id, 'station_name', s.station_name, 'address', s.address, 'parish', s.parish, 'street_no', s.street_no, 'street', s.street,
    'brand', coalesce(b.name, s.company),
    -- JAA's INDEPENDENT is our brand Independent, or no brand at all.
    'same_brand', case when b.id is null and p.brand_id is null then null when s.company = 'INDEPENDENT' and ob.slug = 'independent' then true else b.id is not distinct from p.brand_id end,
    'same_number', case when s.street_no is null or o.nums is null then null else s.street_no = any (o.nums) end,
    'same_street', case
      when s.street is null then null
      when position(s.street in o.all_t) > 0 or position(o.street in places.jaa_tidy(s.station_name || ' ' || coalesce(s.address, ''))) > 0 then true
      when o.street is null then null
      else false end,
    'same_parish', case when s.parish_key is null or nullif(p.parish, '') is null then null else s.parish_key = places.jaa_parish_key(p.parish) end,
    'prices', coalesce((select jsonb_agg(jsonb_build_object('fuel', x.fuel_label, 'grade', x.grade, 'price', x.price_per_litre, 'date', x.price_date)
        order by array_position(array['e10_87','e10_90','diesel','ulsd'], x.grade) nulls last)
      from places.jaa_price x where x.site_id = s.id and x.batch_id = s.last_batch_id and not places.jaa_fuel_left_out(x.fuel_label)), '[]'::jsonb)
  )
  from places.jaa_site s
  left join places.brand b on b.slug = places.jaa_brand_slug(s.company)
  join places.place p on p.id = p_place
  left join places.brand ob on ob.id = p.brand_id
  cross join lateral (
    -- Every number in our address, but not the ones inside a plus code ("X448+96W").
    select (select array_agg(m[1]) from regexp_matches(places.jaa_tidy(regexp_replace(coalesce(p.address, ''), '\S*\+\S*', ' ', 'g')), '(\d+)', 'g') m) as nums,
      places.jaa_tidy(coalesce(p.address, '') || ' ' || p.name) as all_t,
      (select x.street from places.jaa_street(p.address) x) as street
  ) o
  where s.id = p_site
$$;

-- 3. Our stations, each in one group: same (one firm match both ways), maybe, none, done ----------
create function places.jaa_match_list()
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with latest as materialized (select places.jaa_latest() as id),
  mine as materialized (
    select p.id, p.name, p.address, p.parish, p.lat, p.lng, p.brand_id, b.name as brand, b.slug
    from places.place p left join places.brand b on b.id = p.brand_id
    where p.place_type = 'gas_station' and p.status = 'verified' and p.duplicate_of is null
  ),
  -- A merged station's link follows it to the kept station, as in jaa_price_state.
  link as materialized (
    select distinct on (k.id) k.id as place_id, s.id as site_id, s.station_name, s.address, s.place_was_added, s.decided_by, s.decided_at,
      s.last_batch_id = (select id from latest) as listed
    from places.jaa_site s join places.place p on p.id = s.place_id join places.place k on k.id = coalesce(p.duplicate_of, p.id)
    order by k.id, (s.last_batch_id = (select id from latest)) desc, (s.place_id = k.id) desc, s.id
  ),
  hint as materialized (
    select m.site_id, m.place_id, m.strong, m.reason, s.created_at
    from places.jaa_matches() m join places.jaa_site s on s.id = m.site_id
    where s.last_batch_id = (select id from latest) and not places.jaa_left_out(s.company, s.parish)
      and not exists (select 1 from places.jaa_not_match n where n.place_id = m.place_id and n.site_id = m.site_id)
      and not exists (select 1 from link l where l.place_id = m.place_id and l.listed)
  ),
  -- "Not on JAA" stands until JAA lists a new station that could be this one.
  closed as materialized (
    select n.* from places.jaa_not_listed n
    where not exists (select 1 from hint h where h.place_id = n.place_id and h.created_at > n.decided_at)
      and not exists (select 1 from link l where l.place_id = n.place_id and l.listed)
  ),
  pair as materialized (
    select h.*, h.strong and count(*) filter (where h.strong) over (partition by h.site_id) = 1
        and count(*) filter (where h.strong) over (partition by h.place_id) = 1 as sure
    from hint h where not exists (select 1 from closed c where c.place_id = h.place_id)
  ),
  -- A JAA station that is surely one of ours is not offered for another.
  offer as materialized (
    select p.*, row_number() over (partition by p.place_id order by p.sure desc, p.strong desc, p.reason like '%Different brand', p.site_id) as n
    from pair p where p.sure or not exists (select 1 from pair o where o.site_id = p.site_id and o.sure)
  ),
  rows as (
    select m.*,
      case when l.listed or c.place_id is not null then 'done'
           when exists (select 1 from offer o where o.place_id = m.id and o.sure) then 'same'
           when exists (select 1 from offer o where o.place_id = m.id) then 'maybe'
           else 'none' end as grp,
      l.site_id, l.listed, l.station_name as link_name, l.address as link_address, l.place_was_added,
      case when l.listed then l.decided_by else c.decided_by end as decided_by,
      case when l.listed then l.decided_at else c.decided_at end as decided_at
    from mine m left join link l on l.place_id = m.id left join closed c on c.place_id = m.id
  )
  select jsonb_build_object(
    'read', (select id from latest) is not null,
    'others', (select count(*) from places.jaa_site s where s.last_batch_id = (select id from latest) and s.place_id is null and s.skipped_reason is null
      and not places.jaa_left_out(s.company, s.parish)),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'brand', r.brand, 'address', r.address, 'parish', r.parish, 'lat', r.lat, 'lng', r.lng, 'group', r.grp,
        'offers', case when r.grp = 'done' then '[]'::jsonb else coalesce((
          select jsonb_agg(places.jaa_match_card(r.id, o.site_id) || jsonb_build_object('reason', o.reason, 'sure', o.sure) order by o.n)
          from offer o where o.place_id = r.id and case when r.grp = 'same' then o.sure else o.n <= 5 end), '[]'::jsonb) end,
        'said_no', (select count(*) from places.jaa_not_match n join places.jaa_site s on s.id = n.site_id
          where n.place_id = r.id and s.last_batch_id = (select id from latest) and s.place_id is null and s.skipped_reason is null),
        -- Matched earlier to a station JAA no longer lists: it has to be answered again.
        'was', case when r.grp <> 'done' then r.link_name end,
        'answer', case when r.grp = 'done' then jsonb_build_object('matched', coalesce(r.listed, false), 'site_name', case when r.listed then r.link_name end,
          'site_address', case when r.listed then r.link_address end, 'added', coalesce(r.listed and r.place_was_added, false), 'by', r.decided_by, 'at', r.decided_at) end
      ) order by r.name, r.id) from rows r), '[]'::jsonb)
  )
$$;

-- JAA stations nobody has answered yet, to find the one Roam didn't suggest.
create function places.jaa_match_search(p_place text, p_q text default null, p_brand boolean default false, p_parish boolean default false)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with me as (select p.id, places.jaa_parish_key(p.parish) as parish_key, b.slug from places.place p left join places.brand b on b.id = p.brand_id where p.id = p_place),
  hit as materialized (
    select s.id, row_number() over (order by s.station_name, s.id) as n
    from places.jaa_site s cross join me
    left join places.brand jb on jb.slug = places.jaa_brand_slug(s.company)
    -- JAA's words, and the brand as the card spells it (JAA writes TOTAL, the card says TotalEnergies).
    cross join lateral (select places.jaa_tidy(s.station_name || ' ' || s.company || ' ' || coalesce(jb.name, '') || ' ' || coalesce(s.address, '') || ' ' || coalesce(s.parish, '')) as hay offset 0) h
    where s.last_batch_id = places.jaa_latest() and s.place_id is null and s.skipped_reason is null and not places.jaa_left_out(s.company, s.parish)
      and (not p_brand or places.jaa_brand_slug(s.company) = me.slug or (s.company = 'INDEPENDENT' and me.slug = 'independent'))
      and (not p_parish or s.parish_key = me.parish_key)
      -- Every word, in any order.
      and not exists (select 1 from regexp_split_to_table(places.jaa_tidy(coalesce(p_q, '')), '\s+') w
        where position(w in h.hay) = 0)
  )
  select jsonb_build_object('total', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(places.jaa_match_card(p_place, h.id) order by h.n) from hit h where h.n <= 30), '[]'::jsonb))
$$;

-- 4. Answering ------------------------------------------------------------------------------------
create function places.jaa_match_mine(p_place text)
returns void
language plpgsql
stable
security definer
set search_path to 'places', 'public'
as $$
begin
  if not exists (select 1 from places.place where id = p_place and place_type = 'gas_station' and status = 'verified' and duplicate_of is null) then
    raise exception 'That station isn''t in your verified stations any more. Refresh the page.' using errcode = 'P0409';
  end if;
end;
$$;

-- Lets go of a link to a station JAA no longer lists, so ours can be matched again. A current link is refused.
create function places.jaa_match_free(p_place text, p_actor text)
returns void
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  r record;
begin
  for r in select s.id, s.station_name, s.last_batch_id is not distinct from places.jaa_latest() as listed from places.jaa_site s
    join places.place p on p.id = s.place_id where coalesce(p.duplicate_of, p.id) = p_place order by s.id for update of s
  loop
    if r.listed then
      raise exception 'That station is already matched to %. Undo that first.', r.station_name using errcode = 'P0409';
    end if;
    perform places.jaa_decide(r.id, 'undo', null, null, null, p_actor);
  end loop;
end;
$$;

-- One pair or many. Each is checked again; one that can't be saved never stops the others.
create function places.jaa_match_save(p_pairs jsonb, p_same_address boolean, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  r record;
  v_done int := 0;
  v_failed jsonb := '[]'::jsonb;
begin
  for r in select x.place, x.site from jsonb_to_recordset(p_pairs) as x(place text, site uuid) order by x.site loop
    begin
      perform places.jaa_match_mine(r.place);
      if not exists (select 1 from places.jaa_site s where s.id = r.site and s.last_batch_id = places.jaa_latest()) then
        raise exception 'JAA no longer lists that station. Refresh the page.' using errcode = 'P0409';
      end if;
      -- Ticked together because the address is the same: it still has to be.
      if p_same_address and not exists (select 1 from places.jaa_matches(r.site) m where m.place_id = r.place and m.strong) then
        raise exception 'The address isn''t the same any more. Compare them.' using errcode = 'P0409';
      end if;
      perform places.jaa_match_free(r.place, p_actor);
      perform places.jaa_decide(r.site, 'link', r.place, null, null, p_actor);
      v_done := v_done + 1;
    exception
      when raise_exception or sqlstate 'P0409' then v_failed := v_failed || jsonb_build_object('place', r.place, 'message', sqlerrm);
      when unique_violation then v_failed := v_failed || jsonb_build_object('place', r.place, 'message', 'Someone just matched that station.');
    end;
  end loop;
  return jsonb_build_object('matched', v_done, 'failed', v_failed);
end;
$$;

create function places.jaa_match_act(p_place text, p_action text, p_sites uuid[], p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_id uuid;
  v_n int := 0;
begin
  perform places.jaa_match_mine(p_place);
  if p_action = 'no' then
    insert into places.jaa_not_match (place_id, site_id, decided_by)
    select p_place, s.id, p_actor from places.jaa_site s where s.id = any (p_sites) and s.place_id is distinct from p_place
    on conflict do nothing;
  elsif p_action = 'again' then
    delete from places.jaa_not_match where place_id = p_place;
  elsif p_action = 'not_listed' then
    perform places.jaa_match_free(p_place, p_actor);
    insert into places.jaa_not_listed (place_id, decided_by) values (p_place, p_actor)
    on conflict (place_id) do update set decided_by = excluded.decided_by, decided_at = now();
  elsif p_action = 'undo' then
    for v_id in select s.id from places.jaa_site s join places.place p on p.id = s.place_id where coalesce(p.duplicate_of, p.id) = p_place loop
      perform places.jaa_decide(v_id, 'undo', null, null, null, p_actor);
      v_n := v_n + 1;
    end loop;
    delete from places.jaa_not_listed where place_id = p_place;
    if v_n = 0 and not found then raise exception 'There is nothing to undo.' using errcode = 'P0409'; end if;
  else
    raise exception 'Unknown action.';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 5. Only the server reaches any of this ----------------------------------------------------------
do $$
declare
  t text;
  f record;
begin
  foreach t in array array['jaa_not_match', 'jaa_not_listed'] loop
    execute format('alter table places.%I enable row level security', t);
    execute format('revoke all on table places.%I from public, anon, authenticated, service_role', t);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'places' and (p.proname like 'jaa\_match%' or p.proname in ('jaa_latest', 'jaa_clear_no')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end;
$$;
grant execute on function places.jaa_matches(uuid), places.jaa_match_list(), places.jaa_match_search(text, text, boolean, boolean),
  places.jaa_match_save(jsonb, boolean, text), places.jaa_match_act(text, text, uuid[], text) to service_role;

notify pgrst, 'reload schema';
