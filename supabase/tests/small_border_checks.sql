-- Borders for the small communities (docs/plans/small-community-borders.md). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.box(w float8, s float8, e float8, n float8) returns jsonb language sql as $$ select public.st_asgeojson(public.st_makeenvelope(w, s, e, n, 4326))::jsonb $$;
create function pg_temp.refused(q text, p_why text) returns void language plpgsql as $$ begin execute q; raise exception 'not refused: %', q; exception when raise_exception then if sqlerrm not like p_why || '%' then raise; end if; end $$;
-- Everything a small border must never touch, as one fingerprint.
create function pg_temp.world() returns text language sql as $$
  select md5(concat_ws('|', (select string_agg(md5(b::text), '' order by b.pcode) from geo.boundaries b), (select string_agg(md5(v::text), '' order by v.id) from geo.boundary_versions v),
    (select string_agg(md5(r::text), '' order by r.id) from geo.import_runs r), (select string_agg(md5(l::text), '' order by l.id) from geo.publish_log l),
    (select string_agg(md5(p::text), '' order by p.id) from delivery.service_parishes p), (select string_agg(md5(z::text), '' order by z.id) from delivery.service_zone_polygons z),
    (select count(*) || coalesce(max(generation), 0)::text from delivery.coverage_cells), (select string_agg(c::text, '') from delivery.coverage_state c), (select string_agg(md5(m::text), '' order by m.id) from delivery.merchants m),
    (select string_agg(p.id || coalesce(p.pcode, ''), '' order by p.id) from places.place p), (select string_agg(p.id || coalesce(p.pcode, ''), '' order by p.id) from geo.places p),
    (select string_agg(md5(w::text), '' order by w.route_id, w.way) from places.route_way w),
    (geo.map_summary())::text, (places.places_overview() -> 'map')::text, geo.town_at(18.12, -77.31), geo.list_shapes(null)::text)) $$;

insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values
  ('JM97', 1, null, 'Sbq Parish', 'sbq-p', null, null), ('JM9701', 2, 'JM97', 'Sbq Mid', 'sbq-m', null, null), ('JM970101', 3, 'JM9701', 'Sbq Town', 'sbq-t', 18.12, -77.31),
  ('JM97P001', 4, 'JM970101', 'Sbq Pen', 'sbq-pen', 18.12, -77.31), ('JM97P002', 4, 'JM970101', 'Sbq Park', 'sbq-park', 18.13, -77.31);
insert into geo.boundary_versions (pcode, version, geom, source, status) values ('JM970101', 1, public.st_multi(public.st_makeenvelope(-77.33, 18.10, -77.30, 18.14, 4326)), 'test', 'published');
update geo.boundaries set current_version_id = (select id from geo.boundary_versions where pcode = 'JM970101') where pcode = 'JM970101';

do $$
declare me uuid := gen_random_uuid(); a uuid; b uuid; c uuid; j jsonb; f text; before text; run uuid; n integer; shape text;
begin
  -- Closed to everybody but the server.
  for f in select oid::regprocedure::text from pg_proc where pronamespace = 'geo'::regnamespace and proname in ('save_small_border', 'discard_small_border', 'publish_small_border', 'remove_small_border', 'small_live', 'small_shape', 'small_shapes', 'list_small_communities', 'small_summary', 'town_border') loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute') then raise exception 'wrong rights on %', f; end if;
  end loop;
  foreach f in array array['geo.small_border', 'geo.small_border_log'] loop
    if has_table_privilege('anon', f, 'select') or has_table_privilege('authenticated', f, 'select') or has_table_privilege('service_role', f, 'insert') then raise exception 'wrong rights on %', f; end if;
  end loop;
  before := pg_temp.world();

  -- Shapes that are stopped.
  perform pg_temp.refused(format('select geo.save_small_border(''JM97P001'', %L, null, null)', '{"type":"Polygon","coordinates":[[[-77.31,18.12],[-77.30,18.13],[-77.30,18.12],[-77.31,18.13],[-77.31,18.12]]]}'), 'invalid_shape');
  perform pg_temp.refused(format('select geo.save_small_border(''JM97P001'', %L, null, null)', '{"type":"Point","coordinates":[-77.31,18.12]}'), 'invalid_shape');
  perform pg_temp.refused(format('select geo.save_small_border(''JM97P001'', %L, null, null)', '{"type":"Polygon","coordinates":[]}'), 'invalid_shape');
  perform pg_temp.refused('select geo.save_small_border(''JM97P001'', ''{}'', null, null)', 'invalid_shape'); perform pg_temp.refused('select geo.save_small_border(''JM97P001'', null, null, null)', 'invalid_shape');
  perform pg_temp.refused(format('select geo.save_small_border(''JM97P001'', %L, null, null)', pg_temp.box(-3, 51, -2.9, 51.1)), 'outside_country');
  perform pg_temp.refused(format('select geo.save_small_border(''JM970101'', %L, null, null)', pg_temp.box(-77.32, 18.11, -77.31, 18.12)), 'place_not_found');
  perform pg_temp.is((select count(*)::int from geo.small_border where pcode like 'JM97%'), 0, 'nothing kept');

  -- A good one: draft, then live.
  a := geo.save_small_border('JM97P001', pg_temp.box(-77.315, 18.115, -77.305, 18.125), 'test', me);
  j := (select checks from geo.small_border where id = a);
  perform pg_temp.is(j -> 'warnings', '[]'::jsonb, 'no warnings'); perform pg_temp.is(j -> 'area_change_pct', 'null'::jsonb, 'nothing to compare with'); perform pg_temp.is(j ->> 'outside_parent_name', 'Sbq Town', 'its area');
  perform pg_temp.is(geo.town_border('JM97P001'), null::jsonb, 'a draft is not shown');
  perform pg_temp.is((select r ->> 'has_draft' || ' ' || coalesce(r ->> 'version', 'none') || ' ' || (r ->> 'parent_name') || ' ' || (r ->> 'parish_pcode') from jsonb_array_elements(geo.list_small_communities()) r where r ->> 'pcode' = 'JM97P001'), 'true none Sbq Town › Sbq Parish JM97', 'in the list');
  perform pg_temp.is(geo.small_summary() #>> '{draft_list,0,pcode}', 'JM97P001', 'waiting');
  perform pg_temp.is(geo.publish_small_border('JM97P001', a, false, me) ->> 'unchanged', 'false', 'published'); perform pg_temp.is(geo.publish_small_border('JM97P001', a, false, me) ->> 'unchanged', 'true', 'twice is once');
  perform pg_temp.is((select count(*)::int from geo.small_border_log where pcode = 'JM97P001'), 1, 'written down once');
  shape := geo.town_border('JM97P001')::text; perform pg_temp.is(geo.town_border('JM97P001') ->> 'type', 'MultiPolygon', 'Roam Plug has it');
  perform pg_temp.is(geo.small_live('JM97P001') ->> 'version', '1', 'live facts'); perform pg_temp.is(jsonb_array_length(geo.small_shape('JM97P001', a) -> 'parts'), 1, 'its shape'); perform pg_temp.is(geo.small_shape('JM97P002', a), null::jsonb, 'not under another name');
  perform pg_temp.is(jsonb_array_length(geo.small_shapes(array[-77.32, 18.11, -77.30, 18.13])), 1, 'a guide line'); perform pg_temp.is(jsonb_array_length(geo.small_shapes(array[-76.2, 18.0, -76.1, 18.1])), 0, 'not far away');
  perform pg_temp.is(pg_temp.world(), before, 'nothing else changed by publishing');

  -- Warnings: outside its area, over a neighbour, away from its own point. All together, then ticked.
  b := geo.save_small_border('JM97P002', pg_temp.box(-77.310, 18.112, -77.290, 18.122), null, me);
  j := (select checks from geo.small_border where id = b);
  perform pg_temp.is(j -> 'warnings', '["outside_parent", "sibling_overlap", "away_from_point"]'::jsonb, 'three warnings'); perform pg_temp.is(j ->> 'overlap_with', 'Sbq Pen', 'over whom'); perform pg_temp.is((j ->> 'outside_parent_pct')::numeric, 50.0, 'half outside');
  perform pg_temp.is((j ->> 'away_from_point_m')::int between 850 and 920, true, 'how far');
  perform pg_temp.refused(format('select geo.publish_small_border(''JM97P002'', %L, false, null)', b), 'warnings_not_accepted'); perform pg_temp.refused(format('select geo.publish_small_border(''JM97P002'', %L, null, null)', b), 'warnings_not_accepted');
  perform geo.publish_small_border('JM97P002', b, true, me);

  -- A second version, back to the first, then no border, then the first again.
  c := geo.save_small_border('JM97P001', pg_temp.box(-77.313, 18.118, -77.306, 18.124), null, me);
  perform pg_temp.is((select (checks ->> 'area_change_pct')::numeric > 50 from geo.small_border where id = c), true, 'how much it changed');
  perform geo.publish_small_border('JM97P001', c, true, me); perform pg_temp.is((select string_agg(status, ' ' order by version) from geo.small_border where pcode = 'JM97P001'), 'retired published', 'one live');
  perform geo.publish_small_border('JM97P001', a, true, me); perform pg_temp.is(geo.town_border('JM97P001')::text, shape, 'exactly the old shape');
  perform pg_temp.refused(format('select geo.remove_small_border(''JM97P001'', %L, null)', c), 'not_live');
  perform geo.remove_small_border('JM97P001', a, me);
  perform pg_temp.is(geo.town_border('JM97P001'), null::jsonb, 'back to the circle'); perform pg_temp.is(geo.small_live('JM97P001'), null::jsonb, 'none live'); perform pg_temp.is((select count(*)::int from geo.small_border where pcode = 'JM97P001'), 2, 'both kept');
  perform pg_temp.refused(format('select geo.remove_small_border(''JM97P001'', %L, null)', a), 'not_live');
  perform geo.publish_small_border('JM97P001', a, true, me); perform pg_temp.is(geo.town_border('JM97P001')::text, shape, 'and brought back');
  perform pg_temp.is((select string_agg(action, ' ' order by id) from geo.small_border_log where pcode = 'JM97P001'), 'published published restored removed restored', 'the whole story');
  perform pg_temp.is((select count(*)::int from geo.small_border_log where pcode like 'JM97%' and actor_id is distinct from me), 0, 'with who did it');

  -- Throwing away: a draft only, and it never comes back.
  c := geo.save_small_border('JM97P001', pg_temp.box(-77.313, 18.118, -77.306, 18.124), null, me);
  perform pg_temp.refused(format('select geo.discard_small_border(''JM97P001'', %L)', a), 'not_a_draft'); perform pg_temp.refused(format('select geo.discard_small_border(''JM97P002'', %L)', c), 'version_not_found');
  perform geo.discard_small_border('JM97P001', c); perform pg_temp.refused(format('select geo.publish_small_border(''JM97P001'', %L, true, null)', c), 'version_not_found');
  begin insert into geo.small_border (pcode, version, geom, geom_display, area_sqkm, status) select pcode, 99, geom, geom_display, area_sqkm, 'published' from geo.small_border where id = a; raise exception 'two live'; exception when unique_violation then null; end;
  perform pg_temp.is(pg_temp.world(), before, 'nothing else changed by any of it');

  -- The big map's own borders never take one, and a map file with one still saves the others.
  perform pg_temp.refused(format('select geo.save_draft_border(''JM97P001'', %L, null, null)', pg_temp.box(-77.315, 18.115, -77.305, 18.125)), 'small_community');
  insert into geo.import_runs (kind, file_name, counts, features, dry_run) values ('boundaries', 'sbq.geojson', '{"matched": 1, "broken": 0}', jsonb_build_array(
    jsonb_build_object('pcode', 'JM97P001', 'geometry', pg_temp.box(-77.315, 18.115, -77.305, 18.125)), jsonb_build_object('pcode', 'JM970101', 'geometry', pg_temp.box(-77.33, 18.10, -77.30, 18.14))), true) returning id into run;
  j := geo.save_import_drafts(run, me); perform pg_temp.is(jsonb_array_length(j) || ' ' || (j #>> '{0,pcode}'), '1 JM970101', 'only the normal one');
  -- A normal community's border still reaches Roam Plug, and it is still the one that says where a pin is.
  perform pg_temp.is(geo.town_border('JM970101') ->> 'type', 'MultiPolygon', 'a normal border'); perform pg_temp.is(geo.town_at(18.12, -77.31), 'JM970101', 'the area of a pin');
  -- Found, and counted apart.
  perform pg_temp.is((select r ->> 'parent_name' from jsonb_array_elements(geo.search_areas('sbq pen')) r), 'Sbq Town', 'found by its name');
  n := (select count(*) from geo.boundaries where admin_level = 3); perform pg_temp.is((places.places_overview() #>> '{map,areas,community}')::int, n, 'Home counts communities only');
  perform pg_temp.is((places.places_overview() #>> '{map,borders_total}')::int, (select count(*)::int from geo.boundaries where admin_level < 4), 'and their borders only');
end $$;
rollback;
\echo small border checks passed
