-- Repairs and parts are sold through Roam's own partners: nobody is sent to another mechanic or parts store.
-- Left out in here, before the limits, so they never push a pharmacy or a partner off a list.
create or replace function places.plug_sold() returns text[] language sql immutable set search_path = '' as $$ select array['mechanic_garage', 'tyre_shop', 'roadside_assistance', 'parts_store'] $$;
revoke all on function places.plug_sold() from public, anon, authenticated;
grant execute on function places.plug_sold() to service_role;

-- As it was, with only partners for those kinds.
CREATE OR REPLACE FUNCTION places.plug_nearby(p_country text, p_lat double precision, p_lng double precision, p_types text[], p_has text[], p_must text[], p_metres integer, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at),
  found as (
    select v as place, public.st_distance(v.geog, here.at) as metres, v.name, v.id
    from places.public_place v join places.place p on p.id = v.id cross join here
    where p.country = p_country and public.st_dwithin(v.geog, here.at, least(greatest(p_metres, 100), 60000))
      and (coalesce(cardinality(p_types), 0) + coalesce(cardinality(p_has), 0) = 0 or v.place_type = any (p_types) or v.facility_types && p_has)
      and (v.place_type <> all (places.plug_sold()) or v.details ->> 'partnerShop' = 'true' or v.details ->> 'partnerGarage' = 'true')
      and (coalesce(cardinality(p_must), 0) = 0 or v.facility_types @> p_must or not exists (
        select 1 from unnest(p_must) m where m <> all (v.facility_types) and not exists (
          select 1 from places.facility_type f join places.public_place c on c.place_type = f.own_type join places.place_link l on l.child_id = c.id and l.host_id = v.id and l.state = 'confirmed' where f.slug = m)))
    order by 2, 3, 4 limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(places.plug_row(place) order by metres, name, id), '[]'::jsonb) from found;
$function$;

-- Roam Plug's search finds places by name only within 10 km of the phone. Towns, taxis, tolls and plus codes as before.
create or replace function places.plug_search(p_country text, p_words text, p_lat double precision, p_lng double precision, p_limit integer default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select lower(btrim(p_words)) as q),
  found as (
    select v as place, (strpos(lower(v.name), w.q) <> 1) as later,
      case when p_lat is null or p_lng is null then null else public.st_distance(v.geog, public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography) end as metres, v.name, v.id
    from places.public_place v join places.place p on p.id = v.id cross join w
    where p.country = p_country and length(w.q) >= 2
      and (v.place_type <> all (places.plug_sold()) or v.details ->> 'partnerShop' = 'true' or v.details ->> 'partnerGarage' = 'true')
      -- Only what is near them: nobody goes through the whole list. 10 km, and the phone's point can be 900 m off.
      and (p.name ilike '%' || replace(replace(replace(w.q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
          -- Tolls are for everyone to know, so they are found anywhere.
          and (v.place_type = 'toll_plaza' or public.st_dwithin(v.geog, public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography, 10900))
        -- A plus code is one exact spot, so it is found anywhere.
        -- "X3W6+H7", "77CXX3W6+H7J" or "X3W6+H7 Spanish Town": the code, short or whole.
        or (w.q ~ '^[23456789cfghjmpqrvwx]{4,8}\+[23456789cfghjmpqrvwx]{2,3}(\s|,|$)' and v.plus_code like '%' || upper(substring(w.q from '^\S*\+[23456789cfghjmpqrvwx]{2,3}')) || '%'))
    order by 2, 3 nulls last, 4, 5 limit least(greatest(p_limit, 1), 20)
  )
  select coalesce(jsonb_agg(places.plug_row(place) order by later, metres nulls last, name, id), '[]'::jsonb) from found;
$$;

-- Every toll in a country with what it charges, from Dominion's Toll Info: the prices in force today.
create or replace function places.plug_tolls(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with card as (
    select v.value as j from public.kv_store_37f42386 k, jsonb_array_elements(case when jsonb_typeof(k.value -> 'versions') = 'array' then k.value -> 'versions' else '[]'::jsonb end) v (value)
    where k.key = 'toll:rate_schedule' and v.value ->> 'effectiveFrom' <= to_char(now() at time zone 'America/Jamaica', 'YYYY-MM-DD')
    order by v.value ->> 'effectiveFrom' desc limit 1
  ),
  classes as (select c.value ->> 'id' as id, c.value, c.ordinality as n from card, jsonb_array_elements(card.j -> 'vehicleClasses') with ordinality c),
  tolls as (select min(v.id) as id, v.name from places.public_place v join places.place p on p.id = v.id where p.country = p_country and v.place_type = 'toll_plaza' group by v.name),
  -- Matched by its id; by its name only where Toll Info has no id for it.
  legs as (
    select s.value as j, coalesce(nullif(s.value ->> 'fromPlazaId', ''), (select t.id from tolls t where lower(t.name) = lower(s.value ->> 'fromPlazaName'))) as from_id,
      coalesce(nullif(s.value ->> 'toPlazaId', ''), (select t.id from tolls t where lower(t.name) = lower(s.value ->> 'toPlazaName'))) as to_id
    from card, jsonb_array_elements(coalesce(card.j -> 'routeRateGroups', '[]'::jsonb)) g, jsonb_array_elements(coalesce(g.value -> 'segments', '[]'::jsonb)) s
  ),
  found as (
    select v as place, v.id, v.name,
      (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.value ->> 'label', 'who', c.value ->> 'examples', 'about', c.value ->> 'description', 'tag', r.tag, 'cash', r.cash) order by c.n), '[]'::jsonb)
        from card, jsonb_array_elements(card.j -> 'plazas') p, classes c, lateral (select nullif((p.value -> 'rates' -> c.id ->> 'withTag')::numeric, 0) as tag, nullif((p.value -> 'rates' -> c.id ->> 'withoutTag')::numeric, 0) as cash) r
        where (p.value ->> 'plazaId' = v.id or (coalesce(p.value ->> 'plazaId', '') = '' and lower(p.value ->> 'plazaName') = lower(v.name))) and (r.tag is not null or r.cash is not null)) as prices,
      (select coalesce(jsonb_agg(jsonb_build_object('to', o.name, 'class', c.id, 'label', c.value ->> 'label', 'who', c.value ->> 'examples', 'price', (l.j -> 'rates' ->> c.id)::numeric) order by o.name, c.n), '[]'::jsonb)
        from legs l join places.public_place o on o.id = case when l.from_id = v.id then l.to_id else l.from_id end, classes c
        where v.id in (l.from_id, l.to_id) and l.from_id <> l.to_id and (l.j -> 'rates' ->> c.id)::numeric > 0) as trips
    from places.public_place v join places.place p on p.id = v.id where p.country = p_country and v.place_type = 'toll_plaza'
  )
  select coalesce(jsonb_agg(places.plug_row(place) || jsonb_build_object('toll', jsonb_build_object('prices', prices, 'trips', trips)) order by name, id), '[]'::jsonb) from found;
$$;
-- Help: tow trucks, tyre repair and mechanics are only Roam's partners, as far as they come. The rest stop at 10 km, or the nearest one.
create or replace function places.plug_help(p_country text, p_lat double precision, p_lng double precision) returns jsonb
language sql stable security definer set search_path = '' as $$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at),
  kind (id, types, has) as (values
    ('hospital', '{hospital}'::text[], '{emergency_dept}'::text[]), ('police', '{police_station}', '{}'), ('pharmacy', '{pharmacy}', '{pharmacy,prescription}'),
    ('tow', '{roadside_assistance}', '{}'), ('tyre', '{tyre_shop}', '{}'), ('mechanic', '{mechanic_garage}', '{diagnostics,battery_service}'), ('fuel', '{gas_station}', '{fuel_pump}'))
  select jsonb_object_agg(kind.id, coalesce(near.rows, '[]'::jsonb)) from kind cross join here cross join lateral (
    select jsonb_agg(places.plug_row(f.place) order by f.metres, f.id) as rows from (
      select v as place, v.id, public.st_distance(v.geog, here.at) as metres, row_number() over (order by public.st_distance(v.geog, here.at), v.id) as n from places.public_place v join places.place p on p.id = v.id
      where p.country = p_country and public.st_dwithin(v.geog, here.at, 50000) and (v.place_type = any (kind.types) or v.facility_types && kind.has)
        -- Roam's own partners come for these. Kept in here, so ten others nearer never push one off the list.
        and (kind.id not in ('tow', 'tyre', 'mechanic') or v.details ->> 'partnerShop' = 'true' or v.details ->> 'partnerGarage' = 'true')
      order by 3, 2 limit 10) f where f.n = 1 or f.metres <= 10900 or kind.id in ('tow', 'tyre', 'mechanic')) near;
$$;

revoke all on function places.plug_tolls(text) from public, anon, authenticated;
grant execute on function places.plug_tolls(text) to service_role;
