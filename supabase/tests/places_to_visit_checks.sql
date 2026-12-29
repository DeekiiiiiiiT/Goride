-- Lists from outside (docs/plans/places-architecture.md, step 4). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_like text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> 'PT409' or sqlerrm not like p_like then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;
do $$
declare list jsonb := '[{"place_type":"atm","name":"Ptv one","address":"1 Main St","lat":18.1,"lng":-77.1},{"place_type":"atm","name":"Ptv two","address":"2 Main St"},{"place_type":"atm","name":"Ptv ONE","address":"1 main st","lat":18.1,"lng":-77.1}]';
  got jsonb; one uuid; v_places int := (select count(*) from places.place); made text := '00000000-0000-4000-9000-000000007301';
begin
  perform pg_temp.is(has_table_privilege('anon', 'places.lead', 'select') or has_table_privilege('authenticated', 'places.lead', 'select') or has_table_privilege('authenticated', 'places.source', 'select'), false, 'nobody else reads them');
  perform pg_temp.is(has_table_privilege('service_role', 'places.lead', 'insert'), false, 'one way in');
  perform pg_temp.refused(format('select places.add_leads(%L, %L, %L)', '{"name":"Ptv list"}', list, 'x'), '%may use this list%', 'no permission');
  perform pg_temp.refused(format('select places.add_leads(%L, %L, %L)', '{"permission":"They said yes"}', list, 'x'), '%came from%', 'no source');
  got := places.add_leads('{"name":"Ptv list","permission":"Email from them, 1 Dec"}', list, 'staff');
  perform pg_temp.is((got ->> 'saved') || '/' || (got ->> 'had'), '2/1', 'each row once');
  got := places.add_leads('{"name":" PTV List ","permission":"Email from them, 1 Dec"}', list, 'staff');
  perform pg_temp.is((got ->> 'saved')::int, 0, 'the same list again adds nothing');
  perform pg_temp.is((select count(*)::int from places.place), v_places, 'no place was made');
  perform pg_temp.is((select country from places.lead where name = 'Ptv one'), 'JM', 'its country, from the pin'); perform pg_temp.is((select country from places.lead where name = 'Ptv two'), null, 'or not known');

  -- Somebody is there: a place from what they saw, and the lead points to it.
  select id into one from places.lead where name = 'Ptv one';
  perform places.add_place(made, jsonb_build_object('place_type', 'atm', 'name', 'NCB ATM', 'lat', 18.1002, 'lng', -77.1), null, jsonb_build_object('lead', one), 'staff', 'Created');
  perform pg_temp.is((select state || place_id from places.lead where id = one), 'done' || made, 'answered');
  perform pg_temp.is((select coalesce(address, '-') || coalesce(source_id::text, '-') from places.place where id = made), '--', 'nothing copied: it is Roam''s own');
  perform pg_temp.refused(format('select places.add_place(%L, %L, null, %L, %L, %L)', '00000000-0000-4000-9000-000000007302', '{"place_type":"atm","name":"Again","lat":18.1,"lng":-77.1}', jsonb_build_object('lead', one), 'x', 'x'), '%already answered%', 'two people at once');
  perform pg_temp.is((select count(*)::int from places.place where id like '%7302'), 0, 'and no second place');
  perform pg_temp.refused(format('select places.set_lead(%L, %L, %L)', one, 'not_here', 'x'), '%already added%', 'a made place stays made');

  select id into one from places.lead where name = 'Ptv two';
  perform places.set_lead(one, 'not_here', 'staff'); perform pg_temp.is((select state from places.lead where id = one), 'not_here', 'not here');
  got := places.add_leads('{"name":"Ptv list","permission":"Email from them, 1 Dec"}', list, 'staff'); perform pg_temp.is((select state from places.lead where id = one), 'not_here', 'and the list doesn''t bring it back');
  perform places.set_lead(one, 'to_visit', 'staff'); perform pg_temp.is((select state || coalesce(decided_at::text, '-') from places.lead where id = one), 'to_visit-', 'undone');
end $$;
rollback;
\echo places_to_visit_checks: passed
