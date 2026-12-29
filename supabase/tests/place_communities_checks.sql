-- Places get their community from the pin (place_communities). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.box(w float8, s float8, e float8, n float8) returns geometry language sql as $$ select public.st_multi(public.st_makeenvelope(w, s, e, n, 4326)) $$;
create function pg_temp.at(p text) returns text language sql as $$ select pcode || ' ' || parish from places.place where id = p $$;

-- Two parishes side by side out at sea, away from the real ones. Pcq One has a community, and a gap with none.
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values
  ('JM95', 1, null, 'Pcq One', 'pcq-1', 16.05, -79.95), ('JM96', 1, null, 'Pcq Two', 'pcq-2', 16.05, -79.85),
  ('JM9501', 2, 'JM95', 'Pcq Mid', 'pcq-m1', 16.05, -79.95), ('JM9601', 2, 'JM96', 'Pcq Mid Two', 'pcq-m2', 16.05, -79.85),
  ('JM950101', 3, 'JM9501', 'Pcq Town', 'pcq-t1', 16.02, -79.98), ('JM950102', 3, 'JM9501', 'Pcq Hill', 'pcq-t3', 16.02, -79.94), ('JM960101', 3, 'JM9601', 'Pcq Bay', 'pcq-t2', 16.02, -79.88);
insert into geo.boundary_versions (pcode, version, geom, source, status) values
  ('JM95', 1, pg_temp.box(-80.0, 16.0, -79.9, 16.1), 'test', 'published'), ('JM96', 1, pg_temp.box(-79.9, 16.0, -79.8, 16.1), 'test', 'published'),
  ('JM950101', 1, pg_temp.box(-80.0, 16.0, -79.96, 16.04), 'test', 'published'), ('JM950102', 1, pg_temp.box(-79.96, 16.0, -79.92, 16.04), 'test', 'published'),
  ('JM960101', 1, pg_temp.box(-79.9, 16.0, -79.86, 16.04), 'test', 'published'), ('JM95', 2, pg_temp.box(-80.0, 16.0, -79.89, 16.1), 'test', 'draft');
update geo.boundaries b set current_version_id = v.id from geo.boundary_versions v where v.pcode = b.pcode and v.version = 1 and b.pcode in ('JM95', 'JM96', 'JM950101', 'JM950102', 'JM960101');

do $$
declare f text; v2 uuid := (select id from geo.boundary_versions where pcode = 'JM95' and version = 2); j jsonb;
begin
  foreach f in array array['geo.community_in(double precision,double precision,text)', 'places.fill_place_pcode()', 'geo.refill_place_pcodes(geometry,geometry,text,geometry)', 'geo.preview_places_moving(text,uuid)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute') then raise exception 'wrong rights on %', f; end if;
  end loop;

  insert into places.place (id, place_type, name, lat, lng, pcode, status) values
    ('pcq-new', 'gas_station', 'Pcq new', 16.02, -79.98, null, 'verified'), ('pcq-parish', 'gas_station', 'Pcq parish', 16.02, -79.98, 'JM95', 'verified'),
    ('pcq-gap', 'gas_station', 'Pcq gap', 16.08, -79.98, null, 'verified'), ('pcq-other', 'gas_station', 'Pcq other', 16.02, -79.98, 'JM96', 'verified'),
    ('pcq-given', 'taxi_stand', 'Pcq given', 16.02, -79.98, 'JM950102', 'verified'), ('pcq-bus', 'bus_stop', 'Pcq bus', 16.02, -79.98, 'JM950102', 'verified'),
    ('pcq-edge', 'gas_station', 'Pcq edge', 16.02, -79.895, null, 'verified');
  perform pg_temp.is(pg_temp.at('pcq-new'), 'JM950101 Pcq One', 'a new place'); perform pg_temp.is(pg_temp.at('pcq-parish'), 'JM950101 Pcq One', 'one saved with only its parish');
  perform pg_temp.is(pg_temp.at('pcq-gap'), 'JM95 Pcq One', 'no community there'); perform pg_temp.is(pg_temp.at('pcq-other'), 'JM96 Pcq Two', 'a parish somebody chose is kept');
  perform pg_temp.is(pg_temp.at('pcq-given'), 'JM950102 Pcq One', 'a community somebody chose is kept'); perform pg_temp.is(pg_temp.at('pcq-edge'), 'JM960101 Pcq Two', 'near the edge');

  -- Saved again without moving: nothing changes.
  update places.place set name = 'Pcq given again' where id = 'pcq-given'; perform pg_temp.is(pg_temp.at('pcq-given'), 'JM950102 Pcq One', 'a new name keeps the area');

  -- Moved: next community, next parish, out of every community, and the bus screens' own choice.
  update places.place set lng = -79.94 where id = 'pcq-new'; perform pg_temp.is(pg_temp.at('pcq-new'), 'JM950102 Pcq One', 'moved next door');
  update places.place set lng = -79.88 where id = 'pcq-new'; perform pg_temp.is(pg_temp.at('pcq-new'), 'JM960101 Pcq Two', 'moved to another parish');
  update places.place set lat = 16.08 where id = 'pcq-new'; perform pg_temp.is(pg_temp.at('pcq-new'), 'JM96 Pcq Two', 'moved to where there is none');
  update places.place set lng = -79.975 where id = 'pcq-bus'; perform pg_temp.is(pg_temp.at('pcq-bus'), 'JM950102 Pcq One', 'a bus stop keeps the one picked for it');
  update places.place set lng = -79.98, pcode = 'JM950101' where id = 'pcq-given'; perform pg_temp.is(pg_temp.at('pcq-given'), 'JM950101 Pcq One', 'picked while saving');

  -- A new parish border: only the place that changes parish moves; communities inside stay.
  j := geo.preview_places_moving('JM95', v2);
  perform pg_temp.is(j ->> 'count', '2', 'two will move'); perform pg_temp.is(j -> 'sample', '["Pcq edge", "Pcq other"]'::jsonb, 'and which');
  perform geo.refill_place_pcodes(pg_temp.box(-80.0, 16.0, -79.9, 16.1), pg_temp.box(-80.0, 16.0, -79.89, 16.1), 'JM95', pg_temp.box(-80.0, 16.0, -79.89, 16.1));
  perform pg_temp.is(pg_temp.at('pcq-parish'), 'JM950101 Pcq One', 'its community is not wiped'); perform pg_temp.is(pg_temp.at('pcq-bus'), 'JM950102 Pcq One', 'nor a bus stop''s');
  perform pg_temp.is(pg_temp.at('pcq-edge'), 'JM95 Pcq One', 'this one changed parish'); perform pg_temp.is(pg_temp.at('pcq-other'), 'JM950101 Pcq One', 'and this one, with its community');
end $$;
rollback;
\echo ALL PLACE COMMUNITY CHECKS PASS
