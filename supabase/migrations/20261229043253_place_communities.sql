-- Every place gets its community from its pin, not only its parish.
-- Before: only the bus screens set a community, so gas stations, toll plazas and stands stopped at the parish,
-- a moved pin kept its old area, and publishing a parish border wiped the communities inside it.

-- The community a pin sits in, but only when it belongs to the parish the place is in.
create or replace function geo.community_in(p_lat double precision, p_lng double precision, p_parish text)
returns text
language sql
stable security definer
set search_path to ''
as $$
  select t.pcode from (select geo.town_at(p_lat, p_lng) as pcode) t where geo.first_area(t.pcode) = p_parish;
$$;
revoke all on function geo.community_in(double precision, double precision, text) from public, anon, authenticated;
grant execute on function geo.community_in(double precision, double precision, text) to service_role;

create or replace function places.fill_place_pcode()
returns trigger
language plpgsql
security definer
set search_path to 'places', 'geo', 'public'
as $function$
declare
  parish_code text;
  parish_name text;
begin
  new.country := geo.country_at(new.lat, new.lng);

  -- Moved to another country: its old area can't be right any more.
  if tg_op = 'UPDATE' and new.country is distinct from old.country and new.pcode is not distinct from old.pcode then
    new.pcode := null;
  end if;

  -- Moved pin: find its area again. The bus screens pick the community themselves, so theirs is kept.
  if tg_op = 'UPDATE' and new.place_type <> 'bus_stop' and new.pcode is not distinct from old.pcode
     and (new.lat is distinct from old.lat or new.lng is distinct from old.lng) then
    new.pcode := coalesce(places.parish_pcode(new.lat, new.lng), new.pcode);
  end if;

  if new.pcode is null or btrim(new.pcode) = '' then
    new.pcode := places.parish_pcode(new.lat, new.lng);
  end if;

  parish_code := coalesce(geo.first_area(btrim(new.pcode)), places.parish_pcode(new.lat, new.lng));

  -- Only a parish so far: go down to the community when the pin is inside one.
  if parish_code is not null and btrim(new.pcode) = parish_code then
    new.pcode := coalesce(geo.community_in(new.lat, new.lng, parish_code), new.pcode);
  end if;

  if parish_code is not null then
    select g.name into parish_name from geo.boundaries g where g.admin_level = 1 and g.pcode = parish_code limit 1;
    if parish_name is not null then
      new.parish := parish_name;
    end if;
  end if;
  return new;
end;
$function$;

-- A new parish border only touches places whose parish really changes.
create or replace function geo.refill_place_pcodes(p_old geometry, p_new geometry, p_override_pcode text, p_override_geom geometry)
returns void
language plpgsql
security definer
set search_path to 'geo', 'places', 'public'
as $function$
declare
  was text := coalesce(current_setting('partners.place_write', true), '');
begin
  perform set_config('partners.place_write', 'on', true);
  update places.place as p
  set pcode = next.pcode
  from (
    select place.id, geo.parish_pcode_at(place.lat, place.lng, p_override_pcode, p_override_geom) as pcode
    from places.place as place
    where place.lat is not null and place.lng is not null
      and ((p_old is not null and st_covers(p_old, st_setsrid(st_makepoint(place.lng, place.lat), 4326)))
        or (p_new is not null and st_covers(p_new, st_setsrid(st_makepoint(place.lng, place.lat), 4326))))
  ) as next
  where p.id = next.id and next.pcode is not null
    and next.pcode is distinct from coalesce(geo.first_area(p.pcode), p.pcode);
  perform set_config('partners.place_write', was, true);
end $function$;

-- The "places that will move" preview counts the same way.
create or replace function geo.preview_places_moving(p_pcode text, p_version_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'geo', 'places', 'public'
as $function$
declare
  level int;
  old_geom geometry;
  new_geom geometry;
  names jsonb;
  total int;
begin
  select admin_level into level from geo.boundaries where pcode = p_pcode;
  if level is distinct from 1 then
    return jsonb_build_object('count', 0, 'sample', '[]'::jsonb);
  end if;

  select v.geom into old_geom
  from geo.boundaries b
  join geo.boundary_versions v on v.id = b.current_version_id
  where b.pcode = p_pcode;

  select geom into new_geom from geo.boundary_versions where id = p_version_id and pcode = p_pcode;

  with moving as (
    select p.name
    from places.place p
    where p.lat is not null
      and p.lng is not null
      and (
        (old_geom is not null and st_covers(old_geom, st_setsrid(st_makepoint(p.lng, p.lat), 4326)))
        or (new_geom is not null and st_covers(new_geom, st_setsrid(st_makepoint(p.lng, p.lat), 4326)))
      )
      and geo.parish_pcode_at(p.lat, p.lng, p_pcode, new_geom) is distinct from coalesce(geo.first_area(p.pcode), p.pcode)
  )
  select (select count(*)::int from moving),
         (select jsonb_agg(s.name) from (select name from moving order by name limit 10) s)
  into total, names;

  return jsonb_build_object('count', coalesce(total, 0), 'sample', coalesce(names, '[]'::jsonb));
end;
$function$;

-- Fill in the places that only have a parish. The trigger above keeps them right from here on.
do $$
declare
  was text := coalesce(current_setting('partners.place_write', true), '');
begin
  perform set_config('partners.place_write', 'on', true);
  perform set_config('app.reason', 'Community filled in from the pin', true);
  update places.place p
  set pcode = c.pcode
  from (
    select q.id, geo.community_in(q.lat, q.lng, q.pcode) as pcode
    from places.place q
    join geo.boundaries b on b.pcode = q.pcode and b.admin_level = 1
    where q.lat is not null and q.lng is not null
  ) c
  where p.id = c.id and c.pcode is not null;
  perform set_config('app.reason', '', true);
  perform set_config('partners.place_write', was, true);
end $$;
