-- Roam Plug, step 1 of "any country" (docs/plans/roam-plug-revamp.md §3, §10): the list of countries,
-- and every place knowing which one it is in.
--
-- Nothing changes for Jamaica. The country is worked out from the pin by the database, so Dominion,
-- Roam Fleet, Partners, the station checks and the JAA list add places exactly as before.

-- 1. The countries -----------------------------------------------------------------------------
create table geo.country (
  code text primary key check (code ~ '^[A-Z]{2}$'),
  name text not null check (length(btrim(name)) between 2 and 80),
  status text not null default 'building' check (status in ('building', 'live', 'off')),
  -- The box around it. Enough by itself for an island with no neighbour inside the box.
  min_lat double precision not null, max_lat double precision not null,
  min_lng double precision not null, max_lng double precision not null,
  -- A country with neighbours: a pin must also be on its own land, or within about 2 km of it.
  has_land_border boolean not null default true,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  money_sign text not null check (length(money_sign) between 1 and 6),
  time_zone text not null,
  -- 1 = Monday … 7 = Sunday, for the shops' weekly numbers.
  week_starts_on smallint not null default 1 check (week_starts_on between 1 and 7),
  distance_unit text not null default 'km' check (distance_unit in ('km', 'mi')),
  area_name text not null,
  area_name_plural text not null,
  -- Phone numbers: what goes in front, what a number looks like without it, and the short local form.
  dial_code text not null check (dial_code ~ '^[1-9][0-9]{0,2}$'),
  phone_pattern text not null,
  phone_example text not null,
  local_area_code text,
  updated_at timestamptz not null default now(),
  check (min_lat < max_lat and min_lng < max_lng and min_lat >= -90 and max_lat <= 90 and min_lng >= -180 and max_lng <= 180)
);
comment on table geo.country is 'The country pack: everything that changes from country to country.';

alter table geo.country enable row level security;
revoke all on geo.country from public, anon, authenticated;
grant select on geo.country to service_role;

-- A wrong time zone or phone rule is refused here, not later when a shop's week is worked out.
create function geo.check_country() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.time_zone;
  if regexp_replace(new.phone_example, '[^0-9]', '', 'g') !~ new.phone_pattern then
    raise exception 'The example phone number does not fit the phone rule.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function geo.check_country() from public, anon, authenticated;
create trigger check_country before insert or update on geo.country for each row execute function geo.check_country();

insert into geo.country (code, name, status, min_lat, max_lat, min_lng, max_lng, has_land_border, currency, money_sign,
  time_zone, week_starts_on, distance_unit, area_name, area_name_plural, dial_code, phone_pattern, phone_example, local_area_code)
values ('JM', 'Jamaica', 'live', 17.6, 18.6, -78.5, -76.0, false, 'JMD', 'J$',
  'America/Jamaica', 1, 'km', 'Parish', 'Parishes', '1', '^(876|658)[0-9]{7}$', '876-555-0100', '876');

-- 2. Which country is this pin in? ---------------------------------------------------------------
create function geo.country_at(p_lat double precision, p_lng double precision) returns text
language sql stable security definer set search_path = '' as $$
  select c.code
  from geo.country c
  left join geo.boundaries b on b.pcode = c.code and b.admin_level = 0 and b.status = 'active'
  left join geo.boundary_versions v on v.id = b.current_version_id
  cross join lateral (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326) as at) pin
  where p_lat between c.min_lat and c.max_lat
    and p_lng between c.min_lng and c.max_lng
    and (not c.has_land_border or public.st_dwithin(v.geom, pin.at, 0.02))
  -- Near a border: the country whose land it stands on (distance 0), then the nearer one.
  order by coalesce(public.st_distance(v.geom, pin.at), 1), c.code
  limit 1;
$$;

-- The parish, state or county above any area, however its code is written.
create function geo.first_area(p_pcode text) returns text
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select b.pcode, b.parent_pcode, b.admin_level from geo.boundaries b where b.pcode = p_pcode
    union
    select b.pcode, b.parent_pcode, b.admin_level from geo.boundaries b join up on b.pcode = up.parent_pcode where up.admin_level > 1
  )
  select pcode from up where admin_level = 1 limit 1;
$$;
revoke all on function geo.country_at(double precision, double precision), geo.first_area(text) from public, anon, authenticated;
grant execute on function geo.country_at(double precision, double precision), geo.first_area(text) to service_role;

-- 3. Every place knows its country ----------------------------------------------------------------
alter table places.place add column country text references geo.country (code);
comment on column places.place.country is 'Worked out from the pin on every save. Whatever a caller sends is ignored.';

create or replace function places.fill_place_pcode() returns trigger
language plpgsql security definer set search_path to 'places', 'geo', 'public' as $function$
declare
  parish_code text;
  parish_name text;
begin
  new.country := geo.country_at(new.lat, new.lng);

  -- Moved to another country: its old area can't be right any more.
  if tg_op = 'UPDATE' and new.country is distinct from old.country and new.pcode is not distinct from old.pcode then
    new.pcode := null;
  end if;

  if new.pcode is null or btrim(new.pcode) = '' then
    new.pcode := places.parish_pcode(new.lat, new.lng);
  end if;

  parish_code := coalesce(geo.first_area(btrim(new.pcode)), places.parish_pcode(new.lat, new.lng));
  if parish_code is not null then
    select g.name into parish_name from geo.boundaries g where g.admin_level = 1 and g.pcode = parish_code limit 1;
    if parish_name is not null then
      new.parish := parish_name;
    end if;
  end if;
  return new;
end;
$function$;

-- Fill in what is there, with the triggers off so nothing is logged as changed or sent out again.
alter table places.place disable trigger user;
update places.place set country = geo.country_at(lat, lng);
alter table places.place enable trigger user;

do $$
declare v_left integer;
begin
  select count(*) into v_left from places.place where country is null;
  if v_left > 0 then raise warning '% places are in no country: fix their pins in Dominion', v_left; end if;
end $$;

create index place_country_type_status_ix on places.place (country, place_type, status);

-- Map pins (town centres, landmarks) follow the same rule.
create or replace function geo.places_fill_pcode() returns trigger
language plpgsql security definer set search_path to 'geo', 'public' as $function$
declare
  found text;
begin
  if new.lat is null or new.lng is null then
    return new;
  end if;
  if geo.country_at(new.lat, new.lng) is null then
    raise exception 'That point isn''t in a country Roam covers.';
  end if;
  select b.pcode into found
  from geo.boundaries b
  join geo.boundary_versions v on v.id = b.current_version_id
  where b.status = 'active'
    and b.admin_level between 1 and 3
    and st_covers(v.geom, st_setsrid(st_makepoint(new.lng, new.lat), 4326))
  order by b.admin_level desc
  limit 1;
  if found is not null then
    new.pcode := found;
  end if;
  return new;
end;
$function$;

-- 4. Dominion's list of places: the parish is found by going up the areas, and "outside" now means in no country.
-- (That column keeps its name until Dominion's screens change.)
create or replace view places.place_list_row with (security_invoker = true) as
SELECT p.id,
    p.name,
    p.place_type,
    pt.label AS type_label,
    pt.match_profile,
    pt.category_code,
    c.group_code,
    pt.default_geofence_m,
    p.address,
    p.plus_code,
    p.status,
    p.pin_state,
    p.geofence_m,
    (p.geofence_m IS NOT NULL) AS geofence_override,
    COALESCE(p.geofence_m, pt.default_geofence_m) AS geofence_display,
    p.phone,
    ((p.phone IS NULL) OR (btrim(p.phone) = ''::text)) AS no_phone,
    p.origin_app,
    p.updated_at,
    p.verified_at,
    p.lat,
    p.lng,
    p.brand_id,
    b.name AS brand_name,
    (p.brand_id IS NULL) AS no_brand,
    parish.pcode AS pcode1,
    parish.name AS parish_name,
    town_boundary.name AS town_name,
    p.parish AS parish_text,
    ((parish.name IS NOT NULL) AND (p.parish IS NOT NULL) AND (places.parish_text_key(regexp_replace(btrim(p.parish), '\s+parish$'::text, ''::text, 'i'::text)) IS DISTINCT FROM places.parish_text_key(parish.name))) AS parish_text_mismatch,
    (p.country IS NULL) AS outside_jamaica,
    (p.pin_state = 'unchecked'::text) AS pin_unchecked,
        CASE
            WHEN (COALESCE((p.legacy_payload ->> 'dataSource'::text), ''::text) = 'import'::text) THEN 'import'::text
            WHEN (p.origin_app = 'roam_fleet'::text) THEN 'fleet'::text
            WHEN (p.origin_app = 'roam_plug'::text) THEN 'plug'::text
            ELSE 'manual'::text
        END AS source,
    ( SELECT (count(*))::integer AS count
           FROM places.place_facility f
          WHERE (f.place_id = p.id)) AS facility_count,
    ((p.status = 'verified'::text) AND (p.pin_state = 'unchecked'::text)) AS verified_pin_unchecked,
    (COALESCE((loc.admin_level)::integer, 1) <= 1) AS area_parish_only,
    p.country
   FROM ((((((places.place p
     LEFT JOIN places.place_type pt ON ((pt.slug = p.place_type)))
     LEFT JOIN places.category c ON ((c.code = pt.category_code)))
     LEFT JOIN places.brand b ON ((b.id = p.brand_id)))
     LEFT JOIN geo.boundaries loc ON ((loc.pcode = p.pcode)))
     LEFT JOIN geo.boundaries town_boundary ON ((town_boundary.pcode =
        CASE
            WHEN (loc.admin_level = 2) THEN loc.pcode
            WHEN (loc.admin_level = 3) THEN loc.parent_pcode
            ELSE NULL::text
        END)))
     LEFT JOIN geo.boundaries parish ON (((parish.admin_level = 1) AND (parish.pcode =
        CASE loc.admin_level
            WHEN 1 THEN loc.pcode
            WHEN 2 THEN loc.parent_pcode
            WHEN 3 THEN town_boundary.parent_pcode
            ELSE NULL::text
        END))));
revoke all on places.place_list_row from public, anon, authenticated;
grant select on places.place_list_row to service_role;

notify pgrst, 'reload schema';
