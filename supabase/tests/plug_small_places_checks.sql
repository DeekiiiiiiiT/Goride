-- Small places a taxi goes to (docs/plans/transport-authority-updates.md, "The missing places"). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;

insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values
  ('JM97', 1, null, 'Spq Parish', 'spq-p', null, null), ('JM9701', 2, 'JM97', 'Spq Mid', 'spq-m', null, null),
  ('JM970101', 3, 'JM9701', 'Spq Town', 'spq-t', 18.1, -77.3), ('JM97P001', 4, 'JM970101', 'Spq Pen', 'spq-pen', 18.12, -77.31);
insert into geo.town_name (country, area, spelling, key, pcode) values ('JM', 'spqparish', 'Spq Penn', 'spqpenn', 'JM97P001');

do $$
declare j jsonb;
begin
  j := geo.plug_town('JM97P001'); perform pg_temp.is(j ->> 'area', 'Spq Parish', 'its parish, two levels up');
  perform pg_temp.is(geo.plug_towns('JM', 'spq pen') -> 0 ->> 'id', 'JM97P001', 'found by its name'); perform pg_temp.is(geo.plug_towns('JM', 'spq penn') -> 0 ->> 'id', 'JM97P001', 'and as the Authority writes it');
  perform pg_temp.is((select count(*)::int from jsonb_array_elements(places.route_book('JM') -> 'towns') t where t ->> 0 = 'JM97P001'), 1, 'the check on the website knows it');
  perform pg_temp.is((select count(*)::int from jsonb_array_elements(places.stand_kit('JM') -> 'towns') t where t ->> 'id' = 'JM97P001'), 1, 'Pin a stand knows it');
  perform pg_temp.is(places.plug_go('JM', null, 18.12, -77.31) -> 'near' ->> 'id', 'JM97P001', 'standing in it');
  perform pg_temp.is((select count(*)::int from jsonb_array_elements(geo.search_areas('Spq Pen')) s where s ->> 'parent_name' = 'Spq Town'), 1, 'found in the map pages, with the area it is in');
  insert into places.route (country, type, town_a, town_b) select 'JM', slug, 'JM97P001', 'JM970101' from places.transport_type where country = 'JM' limit 1;
  begin insert into geo.boundaries (pcode, admin_level, name, slug) values ('JM97P9', 5, 'x', 'x'); raise exception 'level 5 was allowed'; exception when check_violation then null; end;
end $$;

-- What was loaded: every one has a point in Jamaica and a parish; every other spelling leads to a place.
select pg_temp.is((select count(*)::int from geo.boundaries b where b.admin_level = 4 and (b.center_lat not between 17.6 and 18.6 or b.center_lng not between -78.5 and -76.1 or geo.first_area(b.pcode) is null)), 0, 'a place without a point or a parish');
rollback;
