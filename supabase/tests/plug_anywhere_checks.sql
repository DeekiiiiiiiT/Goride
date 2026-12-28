-- A community with no stand: taxis pick people up anywhere in it (docs/plans/plug-transport-centres.md).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.seen(p uuid) returns timestamptz language sql as $$ select updated_at from places.route where id = p $$;
insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values ('JM9800010101', 3, 'Atq Palms', 'atq-a', 17.62, -76.10), ('JM9800010102', 3, 'Atq Town', 'atq-b', 17.62, -76.30);
insert into places.place (id, place_type, name, lat, lng, country, status) values ('at-a', 'taxi_stand', 'Atq A', 17.621, -76.10, 'JM', 'verified');
insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id = 'at-a' on conflict (id) do nothing;
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000d1', 'atq1@local.test');
do $$
declare me uuid := '00000000-0000-4000-9000-0000000000d1'; r uuid; j jsonb; f text;
begin
  foreach f in array array['geo.town_border(text)', 'places.plug_route(text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute') then raise exception 'wrong rights on %', f; end if;
  end loop;
  r := (places.add_route('JM', 'route_taxi', 'JM9800010101', 'JM9800010102', null, 250, me) ->> 'id')::uuid;
  perform pg_temp.is(places.way_missing(r, 'ab'), array['stand'], 'needs a stand');
  -- Anywhere counts as one, and only on the end it was said for.
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, false, '{"anywhere": true, "ready": true, "back": true, "back_fare": 250}');
  perform pg_temp.is(cardinality(places.way_missing(r, 'ab')), 0, 'nothing missing'); perform pg_temp.is(places.way_missing(r, 'ba'), array['stand'], 'the town still needs its stand');
  perform pg_temp.is(places.desk_route(r) #>> '{ways,ab,anywhere}', 'true', 'the desk knows');
  perform pg_temp.is((select now from places.route_change where route_id = r and what = 'stand'), 'anywhere in Atq Palms', 'in the history');
  perform pg_temp.is(places.publish_route(r, pg_temp.seen(r), me), 1, 'published');
  j := places.plug_route(r || '.ab');
  perform pg_temp.is((j #>> '{legs,0,anywhere}') || ' ' || (j #>> '{legs,0,stands}') || ' ' || (j ->> 'border' is null), 'true [] true', 'people see the community, no stand, and no border when there is none');
  perform pg_temp.is(j ? 'border', true, 'said, not left out'); perform pg_temp.is(places.plug_trip(r || '.ab') ? 'border', false, 'never in a list');
  perform pg_temp.is(jsonb_array_length(places.plug_ways('JM', 'JM9800010101', 'JM9800010102', null, null) -> 'ways'), 1, 'found'); perform pg_temp.is(places.plug_route('nonsense'), null::jsonb, 'nonsense');
  -- Its border, once somebody draws one.
  insert into geo.boundary_versions (pcode, version, geom, source, status) values ('JM9800010101', 1, public.st_multi(public.st_makeenvelope(-76.11, 17.61, -76.09, 17.63, 4326)), 'test', 'published');
  update geo.boundaries set current_version_id = (select id from geo.boundary_versions where pcode = 'JM9800010101') where pcode = 'JM9800010101';
  perform pg_temp.is(places.plug_route(r || '.ab') #>> '{border,type}', 'MultiPolygon', 'the border');
  -- People see it: it can't be left with nowhere to get the taxi.
  begin perform places.save_way(r, 'ab', pg_temp.seen(r), me, true, '{"anywhere": false}'); raise exception 'left with nowhere'; exception when sqlstate 'PT409' then null; end;
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, true, '{"fare": 260}'); perform pg_temp.is(places.desk_route(r) #>> '{ways,ab,anywhere}', 'true', 'another change leaves it alone');
  -- A stand takes over, and anywhere takes it off again.
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, true, '{"stands": ["at-a"]}');
  j := places.plug_route(r || '.ab'); perform pg_temp.is((j #>> '{legs,0,anywhere}') || ' ' || (j #>> '{legs,0,stands,0,name}') || ' ' || (j ? 'border'), 'false Atq A false', 'a known spot');
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, true, '{"anywhere": true}'); perform pg_temp.is((select count(*)::integer from places.route_stand where route_id = r), 0, 'never both');
  perform pg_temp.is((select was || ' > ' || now from places.route_change where route_id = r and what = 'stand' order by id desc limit 1), 'Atq A > anywhere in Atq Palms', 'who changed what');
end $$;
rollback;
\echo plug anywhere checks passed
