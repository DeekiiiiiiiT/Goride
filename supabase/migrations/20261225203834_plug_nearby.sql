-- Roam Plug's new Nearby, Search and Place screens (docs/plans/roam-plug-revamp.md §7, §11).
-- New kinds of place, the nearest places in one country, one search, towns to choose, and what a person saves or reports.
-- Only the server calls any of this. Where a phone is, is asked about and never stored.

-- 1. Kinds of place people look for on foot.
insert into places.facility_type (slug, category_code, label, icon) values ('shelter', '5.3', 'Shelter', 'tent') on conflict (slug) do nothing;
insert into places.place_type (slug, category_code, label, icon, default_geofence_m, search_as_facility) values
  ('taxi_stand', '5.3', 'Taxi stand', 'taxi', 50, 'taxi_stand'),
  ('bus_stop', '5.3', 'Bus stop', 'bus-stop', 30, null),
  ('parking', '5.3', 'Parking', 'p-button', 80, 'parking'),
  ('restaurant', '2.2', 'Restaurant', 'fork-and-knife-with-plate', 40, 'restaurant'),
  ('atm', '4.2', 'ATM', 'atm-sign', 25, 'atm'),
  ('shop', '3.3', 'Shop', 'shopping-bags', 40, null),
  ('other_place', '4.3', 'Something else', 'round-pushpin', 40, null)
on conflict (slug) do nothing;

-- 2. One place, the way Roam Plug shows it. Hours come from the shop itself when it's on Roam Plug Partners.
create function places.plug_row(v places.public_place) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', v.id, 'name', v.name, 'type', v.place_type, 'lat', v.lat, 'lng', v.lng, 'address', v.address,
    'area', p.parish, 'country', p.country, 'phone', coalesce(p.phone, v.details ->> 'phone'),
    'shop', coalesce((v.details ->> 'partnerShop')::boolean, false),
    'hours', coalesce((select s.hours from partners.on_plug_shop s where s.place_id = v.id), case when jsonb_typeof(v.details -> 'opening') = 'object' then v.details -> 'opening' end),
    'has', to_jsonb(v.facility_types), 'prices', coalesce(v.prices, '{}'::jsonb), 'price_updated_at', v.price_updated_at)
  from places.place p where p.id = v.id;
$$;

-- 3. The nearest places. The phone sends a point rounded to about 1 km and works out the exact distance itself.
create function places.plug_nearby(p_country text, p_lat double precision, p_lng double precision, p_types text[], p_has text[], p_must text[], p_metres integer, p_limit integer default 200)
returns jsonb language sql stable security definer set search_path = '' as $$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at),
  found as (
    select v as place, public.st_distance(v.geog, here.at) as metres, v.name, v.id
    from places.public_place v join places.place p on p.id = v.id cross join here
    where p.country = p_country and public.st_dwithin(v.geog, here.at, least(greatest(p_metres, 100), 60000))
      and (coalesce(cardinality(p_types), 0) + coalesce(cardinality(p_has), 0) = 0 or v.place_type = any (p_types) or v.facility_types && p_has)
      and (coalesce(cardinality(p_must), 0) = 0 or v.facility_types @> p_must)
    order by 2, 3, 4 limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(places.plug_row(place) order by metres, name, id), '[]'::jsonb) from found;
$$;

-- 4. Towns, for "Choose a town" and Search. A town is the country's smallest area with a middle point.
create function geo.plug_towns(p_country text, p_words text, p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select lower(btrim(coalesce(p_words, ''))) as q),
  found as (
    select distinct on (lower(b.name), a.name) b.pcode, b.name, a.name as area, b.center_lat, b.center_lng, w.q
    from geo.boundaries b left join geo.boundaries a on a.pcode = geo.first_area(b.pcode) cross join w
    where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null
      and left(b.pcode, 2) = p_country and (w.q = '' or strpos(lower(b.name), w.q) > 0)
    order by lower(b.name), a.name, b.pcode
  ),
  best as (select * from found order by (strpos(lower(name), q) <> 1), name, area limit least(greatest(p_limit, 1), 50))
  select coalesce(jsonb_agg(jsonb_build_object('id', pcode, 'name', name, 'area', area, 'lat', center_lat, 'lng', center_lng) order by (strpos(lower(name), q) <> 1), name, area), '[]'::jsonb) from best;
$$;

-- 5. Places by name. Best match first, then the nearest.
create function places.plug_search(p_country text, p_words text, p_lat double precision, p_lng double precision, p_limit integer default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select lower(btrim(p_words)) as q),
  found as (
    select v as place, (strpos(lower(v.name), w.q) <> 1) as later,
      case when p_lat is null or p_lng is null then null else public.st_distance(v.geog, public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography) end as metres, v.name, v.id
    from places.public_place v join places.place p on p.id = v.id cross join w
    where p.country = p_country and length(w.q) >= 2
      and p.name ilike '%' || replace(replace(replace(w.q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    order by 2, 3 nulls last, 4, 5 limit least(greatest(p_limit, 1), 20)
  )
  select coalesce(jsonb_agg(places.plug_row(place) order by later, metres nulls last, name, id), '[]'::jsonb) from found;
$$;

create function places.plug_place(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$ select places.plug_row(v) from places.public_place v where v.id = p_id; $$;

-- 6. What a person keeps or sends. Each goes with the account.
create table explorer.saved_item (
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  kind text not null check (kind in ('place', 'route')),
  item_id text not null check (length(item_id) between 1 and 80),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, item_id)
);
create table explorer.place_report (
  id uuid primary key,
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  place_id text not null references places.place (id) on delete cascade,
  what text not null check (what in ('closed', 'moved', 'hours', 'price', 'not_here', 'other')),
  grade text check (length(grade) <= 20),
  price numeric(12, 2) check (price > 0),
  note text check (length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'used', 'not_used')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index place_report_waiting on explorer.place_report (created_at) where status = 'pending';
create index place_report_user on explorer.place_report (user_id, created_at desc);
create index place_report_place on explorer.place_report (place_id);
comment on table explorer.place_report is 'What someone says is wrong with a place. It changes nothing by itself: staff check it.';
create table explorer.country_interest (
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, country)
);
comment on table explorer.country_interest is 'People who asked to be told when a country opens. Deleted once told.';

-- The same place sent twice from one phone counts once.
alter table explorer.pin_receipt add column sent_key uuid;
create unique index pin_receipt_sent_key on explorer.pin_receipt (user_id, sent_key) where sent_key is not null;

-- 200 saved things for each person, also when two arrive together.
create function explorer.save_item(p_user uuid, p_kind text, p_item text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'place' and not exists (select 1 from places.public_place where id = p_item) then return 'missing'; end if;
  perform 1 from explorer.profile where user_id = p_user for update;
  if exists (select 1 from explorer.saved_item where user_id = p_user and kind = p_kind and item_id = p_item) then return 'ok'; end if;
  if (select count(*) from explorer.saved_item where user_id = p_user) >= 200 then return 'full'; end if;
  insert into explorer.saved_item (user_id, kind, item_id) values (p_user, p_kind, p_item);
  return 'ok';
end $$;
create function explorer.saved_places(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(places.plug_row(v) order by s.created_at desc), '[]'::jsonb)
  from explorer.saved_item s join places.public_place v on v.id = s.item_id where s.user_id = p_user and s.kind = 'place';
$$;

alter table explorer.saved_item enable row level security;
alter table explorer.place_report enable row level security;
alter table explorer.country_interest enable row level security;
revoke all on explorer.saved_item, explorer.place_report, explorer.country_interest from public, anon, authenticated;
grant select, insert, update, delete on explorer.saved_item, explorer.place_report, explorer.country_interest to service_role;
do $$
declare f regprocedure;
begin
  foreach f in array array['places.plug_row(places.public_place)', 'places.plug_nearby(text, double precision, double precision, text[], text[], text[], integer, integer)', 'geo.plug_towns(text, text, integer)',
    'places.plug_search(text, text, double precision, double precision, integer)', 'places.plug_place(text)', 'explorer.save_item(uuid, text, text)', 'explorer.saved_places(uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
