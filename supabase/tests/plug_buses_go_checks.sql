-- JUTC's buses, step 2: publishing, and buses in Go (docs/plans/jutc-buses.md §10).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own company, towns, stops and person. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server can look or change anything.
do $$
declare r record; t text; who text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and (p.proname like 'bus\_%' or p.proname in ('plug_bus', 'plug_buses', 'plug_go_all', 'plug_ways_all', 'plug_destinations_all', 'plug_all_routes', 'keep_bus_stop')) or n.nspname = 'explorer' and p.proname in ('saved_buses', 'send_bus_report', 'save_item', 'my_reports', 'plug_person') loop
      if has_function_privilege(who, r.oid, 'execute') then raise exception '% can run %', who, r.proname; end if;
    end loop;
    foreach t in array array['places.bus_line', 'places.bus_now', 'places.live_bus', 'places.bus_hop', 'explorer.bus_report'] loop
      if has_table_privilege(who, t, 'select, insert, update, delete') then raise exception '% is open to %', t, who; end if;
    end loop;
  end loop;
end $$;

-- Five towns in a row out at sea, a stop near each middle. E has no stop in it: its middle is 700 m from D's second stop.
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM970001', 1, null, 'Bug Parish', 'bug-p', null, null), ('JM97000101', 2, 'JM970001', 'Bug mid', 'bug-m', null, null),
  ('JM9700010101', 3, 'JM97000101', 'Bug A', 'bug-a', 17.65, -76.1), ('JM9700010102', 3, 'JM97000101', 'Bug B', 'bug-b', 17.65, -76.2), ('JM9700010103', 3, 'JM97000101', 'Bug C', 'bug-c', 17.65, -76.3), ('JM9700010104', 3, 'JM97000101', 'Bug D', 'bug-d', 17.65, -76.4), ('JM9700010105', 3, 'JM97000101', 'Bug E', 'bug-e', 17.65, -76.42);
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000d1', 'bug1@local.test');
insert into explorer.profile (user_id) values ('00000000-0000-4000-9000-0000000000d1') on conflict do nothing;
insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at, pcode) select 'bug-' || k, 'bus_stop', 'Bug ' || upper(k), la, ln, 'JM', 'verified', 'confirmed', now(), t
  from (values ('a', 17.65, -76.1, 'JM9700010101'), ('a2', 17.655, -76.105, 'JM9700010101'), ('b', 17.65, -76.2, 'JM9700010102'), ('c', 17.65, -76.3, 'JM9700010103'), ('d', 17.65, -76.4, 'JM9700010104'), ('d2', 17.65, -76.4135, 'JM9700010104')) v (k, la, ln, t);
insert into places.bus_source (id, country, name, currency, path) values ('bug', 'JM', 'Bug Co', 'JMD', '/x');
insert into places.bus_stop (source, key, name, lat, lng, place_id, own) select 'bug', substr(id, 5), 'Page ' || name, lat, lng, id, true from places.place where id like 'bug-%';
insert into places.bus_stop (source, key, name) values ('bug', 'x', 'Bug Unchecked');
create function pg_temp.bus(num text, p_kind text, stops text[], p_cash numeric, p_card numeric) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into places.bus_route (source, number, name, kind) values ('bug', num, num, p_kind) returning id into v;
  insert into places.bus_route_stop (route_id, n, stop_id) select v, s.n, b.id from unnest(stops) with ordinality s (k, n) join places.bus_stop b on b.source = 'bug' and b.key = s.k;
  insert into places.bus_fare (route_id, kind, amount, currency, came_from) select v, f.k, f.a, 'JMD', 'page' from (values ('cash', p_cash), ('card', p_card), ('c1', 11.00), ('c2', 22.00)) f (k, a) where f.a is not null;
  return v;
end $$;
create function pg_temp.b(num text) returns places.bus_route language sql as $$ select * from places.bus_route where source = 'bug' and number = num $$;
create function pg_temp.missing(num text) returns text language sql as $$ select array_to_string(missing, ',') from places.bus_now where source = 'bug' and number = num $$;
-- What Go offers from one town to another: "number fare from-stop>to-stop way".
create function pg_temp.trips(f text, t text, la double precision default null, ln double precision default null) returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', x ->> 'number', coalesce(x ->> 'fare', '-'), (x -> 'on' ->> 'name') || '>' || (x -> 'off' ->> 'name'), right(x ->> 'id', 2)), ' | '), '') from jsonb_array_elements(places.plug_buses('JM97000101' || f, 'JM97000101' || t, la, ln)) x $$;
create function pg_temp.out(num text) returns void language sql as $$ select places.bus_publish('bug', (pg_temp.b(num)).id, (pg_temp.b(num)).updated_at, '00000000-0000-4000-9000-0000000000d1') $$;
select pg_temp.bus('10', 'city', array['a', 'x', 'b', 'c'], 100, 80), pg_temp.bus('14', 'city', array['a', 'b', 'c', 'a'], 90, 70), pg_temp.bus('700', 'country', array['a', 'b', 'd'], 550, 500), pg_temp.bus('500', 'premium', array['a', 'd2'], null, 300), pg_temp.bus('20', 'city', array['x', 'b'], 100, 80), pg_temp.bus('21', 'city', array['b', 'c'], null, null), pg_temp.bus('22', 'city', array['a', 'a'], 100, 80);

-- 2. What each still needs. Nothing is public before it is published (test 1, 5).
select pg_temp.is(pg_temp.missing('10'), '', 'an unchecked stop in the middle doesn''t hold it'), pg_temp.is(pg_temp.missing('20'), 'start', 'its first stop'), pg_temp.is(pg_temp.missing('21'), 'fare', 'a fare'), pg_temp.is(pg_temp.missing('22'), 'same', 'it goes nowhere');
select pg_temp.is(pg_temp.trips('01', '02'), '', 'nothing yet'), pg_temp.is(places.plug_bus((pg_temp.b('10')).id::text), null::jsonb, 'no page yet');
select pg_temp.is((places.bus_home('bug') ->> 'ready')::int, 4, 'four are ready'), pg_temp.is((places.bus_list('bug', 'waiting', '', '', 0) ->> 'total')::int, 3, 'three need something');
do $$
declare v uuid := (pg_temp.b('500')).id;
begin
  update places.bus_fare set kind = 'cash' where route_id = v and kind = 'card'; perform pg_temp.is(pg_temp.missing('500'), 'fare', 'a cash fare is no use on a bus that takes the card only');
  update places.bus_fare set kind = 'card' where route_id = v and kind = 'cash'; perform pg_temp.is(pg_temp.missing('500'), '', 'its card fare is');
end $$;

-- 3. Publishing: only what the owner saw, only when it is ready.
do $$
declare v_old timestamptz := (pg_temp.b('10')).updated_at; v_mark text; v uuid := '00000000-0000-4000-9000-0000000000d1';
begin
  perform pg_temp.refused($q$select pg_temp.out('20')$q$, 'PT409', 'not ready');
  update places.bus_route set updated_at = clock_timestamp() where id = (pg_temp.b('10')).id;
  perform pg_temp.refused(format('select places.bus_publish(''bug'', %L, %L, %L)', (pg_temp.b('10')).id, v_old, v), 'PT409', 'it changed');
  perform pg_temp.out('10'); perform pg_temp.refused($q$select pg_temp.out('10')$q$, 'PT409', 'twice');
  perform pg_temp.is((select count(*)::int from places.bus_fare where route_id = (pg_temp.b('10')).id and checked_on is not null), 2, 'its fares were checked today');
  v_mark := places.bus_home('bug') ->> 'ready_mark'; update places.bus_route set updated_at = clock_timestamp() where id = (pg_temp.b('14')).id;
  perform pg_temp.refused(format('select places.bus_publish_all(''bug'', %L, %L)', v_mark, v), 'PT409', 'the list changed'); perform pg_temp.refused(format('select places.bus_publish_all(''bug'', null, %L)', v), 'PT409', 'no list');
  perform pg_temp.is((places.bus_publish_all('bug', places.bus_home('bug') ->> 'ready_mark', v) ->> 'published')::int, 3, 'the other three');
  perform pg_temp.is((places.bus_home('bug') ->> 'live')::int, 4, 'four are out');
end $$;

-- 4. Trips. Straight ones both ways, a loop one way and past its end, a country fare for the whole way only, cheapest first (tests 6, 7, 8, 10).
select pg_temp.is(pg_temp.trips('01', '02'), '14 90.00 Bug A>Bug B ab | 10 100.00 Bug A>Bug B ab | 700 - Bug A>Bug B ab', 'A to B'), pg_temp.is(pg_temp.trips('02', '01'), '14 90.00 Bug B>Bug A ab | 10 100.00 Bug B>Bug A ba | 700 - Bug B>Bug A ba', 'B to A: the loop goes round');
select pg_temp.is(pg_temp.trips('03', '02'), '14 90.00 Bug C>Bug B ab | 10 100.00 Bug C>Bug B ba', 'C to B: round, past the start'), pg_temp.is(pg_temp.trips('01', '04'), '500 300.00 Bug A>Bug D2 ab | 700 550.00 Bug A>Bug D ab', 'the whole way has its fare, and a card bus its card fare');
select pg_temp.is(pg_temp.trips('01', '05'), '500 300.00 Bug A>Bug D2 ab', 'a stop within 1 km of the town''s middle'), pg_temp.is(pg_temp.trips('03', '04'), '', 'no bus');
select pg_temp.is((places.plug_buses('JM9700010103', 'JM9700010102', null, null) -> 0 ->> 'stops')::int, 2, 'two stops round');
-- Standing near a stop in the next town counts. Standing far away changes nothing.
select pg_temp.is(pg_temp.trips('02', '03', 17.65, -76.2), '14 90.00 Bug B>Bug C ab | 10 100.00 Bug B>Bug C ab', 'where I am'), pg_temp.is(pg_temp.trips('02', '03', 17.65, -76.1), pg_temp.trips('02', '03'), 'planning from somewhere else');

-- 5. Go's own answers: the older app's are the same as ever, the new ones have buses beside them (test 9).
do $$
declare a jsonb; b jsonb;
begin
  a := places.plug_go('JM', 'JM9700010101', null, null); b := places.plug_go_all('JM', 'JM9700010101', null, null);
  perform pg_temp.is(a ? 'buses', false, 'nothing new in the old answer'); perform pg_temp.is(b - 'buses', a, 'the taxi part is the same');
  perform pg_temp.is((select string_agg((x ->> 'name') || coalesce(x ->> 'fare', '-') || (x ->> 'number'), ',' order by x ->> 'name') from jsonb_array_elements(b -> 'buses') x), 'Bug B90.0014,Bug C90.0014,Bug D300.00500,Bug E300.00500', 'the cheapest to each');
  perform pg_temp.is(places.plug_go('JM', null, 17.65, -76.43) -> 'from' ->> 'id', 'JM9700010105', 'no taxi near: the nearest town'); perform pg_temp.is(places.plug_go_all('JM', null, 17.65, -76.43) -> 'from' ->> 'id', 'JM9700010104', 'but a bus leaves from the next one');
  a := places.plug_ways('JM', 'JM9700010101', 'JM9700010102', null, null); b := places.plug_ways_all('JM', 'JM9700010101', 'JM9700010102', null, null); perform pg_temp.is(b - 'buses', a, 'ways are the same'); perform pg_temp.is(jsonb_array_length(b -> 'buses'), 3, 'with three buses');
  perform pg_temp.is(places.plug_ways_all('JM', 'JM9700010101', 'nowhere', null, null) - 'buses', places.plug_ways('JM', 'JM9700010101', 'nowhere', null, null), 'a town that isn''t there');
  perform pg_temp.is(jsonb_array_length(places.plug_destinations_all('JM', '', 'JM9700010101')), 4, 'where to from A'); perform pg_temp.is(places.plug_destinations_all('JM', 'Bug D', 'JM9700010101') -> 0 ->> 'fare', '300.00', 'and by name');
end $$;

-- 6. The bus page. The lower fares and an unchecked stop never show (test 12).
do $$
declare p jsonb; v uuid := (pg_temp.b('10')).id;
begin
  p := places.plug_bus(v || '.ba');
  perform pg_temp.is((p ->> 'from') || '>' || (p ->> 'to') || ' ' || (select string_agg(x ->> 'name', ',' order by n) from jsonb_array_elements(p -> 'stops') with ordinality s (x, n)), 'Bug C>Bug A Bug C,Bug B,Bug A', 'the other way, checked stops only');
  perform pg_temp.is(p ->> 'back', v || '.ab', 'and back'); perform pg_temp.is(places.plug_bus((pg_temp.b('14')).id || '.ba') ->> 'id', (pg_temp.b('14')).id || '.ab', 'a loop has one way'); perform pg_temp.is(places.plug_bus((pg_temp.b('14')).id::text) ->> 'back', null, 'and no other');
  perform pg_temp.is((p || places.plug_go_all('JM', 'JM9700010101', null, null) || places.plug_ways_all('JM', 'JM9700010101', 'JM9700010102', null, null))::text ~ '11\.00|22\.00|"c1"|Unchecked', false, 'no lower fare anywhere');
  perform pg_temp.is(places.plug_bus('x; drop'), null::jsonb, 'nonsense');
  -- A new number keeps its page.
  update places.bus_route set number = '10X' where id = v; perform pg_temp.is(places.plug_bus(v || '.ab') ->> 'number', '10X', 'same page'); update places.bus_route set number = '10' where id = v;
end $$;

-- 7. What people keep and send (tests 19, 20).
do $$
declare v uuid := '00000000-0000-4000-9000-0000000000d1'; r uuid := gen_random_uuid(); v_bus text := (pg_temp.b('10')).id || '.ab';
begin
  perform pg_temp.is(explorer.save_item(v, 'bus', v_bus), 'ok', 'kept'); perform pg_temp.is(explorer.save_item(v, 'bus', (pg_temp.b('20')).id::text), 'missing', 'not one nobody sees'); perform pg_temp.is(explorer.saved_buses(v) -> 0 ->> 'number', '10', 'in the list');
  perform pg_temp.is(explorer.send_bus_report(v, r, v_bus, 'fare', null, 120, null), 'ok', 'sent'); perform pg_temp.is(explorer.send_bus_report(v, r, v_bus, 'fare', null, 120, null), 'ok', 'sent again'); perform pg_temp.is((select count(*)::int from explorer.bus_report where user_id = v), 1, 'once');
  perform pg_temp.is(explorer.send_bus_report(v, gen_random_uuid(), v_bus, 'stop', 'bug-d', null, null), 'stop', 'not its stop'); perform pg_temp.is(explorer.send_bus_report(v, gen_random_uuid(), v_bus, 'stop', 'bug-b', null, 'moved'), 'ok', 'its stop');
  perform pg_temp.is(explorer.send_bus_report(v, gen_random_uuid(), (pg_temp.b('20')).id::text, 'other', null, null, null), 'missing', 'not one nobody sees');
  perform pg_temp.is((select string_agg((x ->> 'title') || (x ->> 'what') || (x ->> 'state'), ',' order by x ->> 'what') from jsonb_array_elements(explorer.my_reports(v)) x), 'Bus 10farewaiting,Bus 10stopwaiting', 'in what I sent'); perform pg_temp.is(jsonb_array_length(places.bus_desk('bug', (pg_temp.b('10')).id) -> 'reports'), 2, 'the owner sees both');
  perform pg_temp.is(places.plug_bus(v_bus) ->> 'cash', '100.00', 'and it changed nothing');
  insert into explorer.bus_report (id, user_id, route_id, what) select gen_random_uuid(), v, (pg_temp.b('10')).id, 'other' from generate_series(1, 8); perform pg_temp.is(explorer.send_bus_report(v, gen_random_uuid(), v_bus, 'other', null, null, null), 'full', 'ten a day');
end $$;

-- 8. A fare typed for a blank one: with where from and a day. Never over the page's own.
do $$
declare f text := 'select places.bus_type_fare(''bug'', %L, %L, %L, 700, ''asked the driver'', %L, null)';
begin
  perform pg_temp.refused(format(f, (pg_temp.b('10')).id, (pg_temp.b('10')).updated_at, 'cash', places.bus_today('bug')), 'PT409', 'the page has one'); perform pg_temp.refused(format(f, (pg_temp.b('21')).id, (pg_temp.b('21')).updated_at, 'cash', places.bus_today('bug') + 1), 'PT400', 'tomorrow');
  perform pg_temp.refused(format(f, (pg_temp.b('500')).id, (pg_temp.b('500')).updated_at, 'cash', places.bus_today('bug')), 'PT400', 'the card only');
  execute format(f, (pg_temp.b('21')).id, (pg_temp.b('21')).updated_at, 'cash', places.bus_today('bug') - 3); perform pg_temp.is(pg_temp.missing('21'), '', 'ready now'); perform pg_temp.out('21'); perform pg_temp.is(places.plug_bus((pg_temp.b('21')).id::text) ->> 'checked', (places.bus_today('bug') - 3)::text, 'its own day stays');
end $$;

-- 9. An end stop is lost: the bus is hidden. A middle one: only that stop. Both come back by themselves (tests 11, 14).
do $$
begin
  update places.place set status = 'closed' where id = 'bug-b'; perform pg_temp.is(pg_temp.trips('01', '03'), '14 90.00 Bug A>Bug C ab | 10 100.00 Bug A>Bug C ab', 'without the middle'); perform pg_temp.is(pg_temp.trips('02', '03'), '', 'nobody gets on there'); perform pg_temp.is((places.bus_home('bug') ->> 'hidden')::int, 1, 'the bus that starts there is hidden');
  update places.place set status = 'verified' where id = 'bug-b'; perform pg_temp.is((places.bus_home('bug') ->> 'hidden')::int, 0, 'and back');
  perform pg_temp.refused($q$update places.place set lat = 17.66 where id = 'bug-b'$q$, 'PT409', 'moved from another page'); perform pg_temp.refused($q$update places.place set status = 'duplicate', duplicate_of = 'bug-d' where id = 'bug-b'$q$, 'PT409', 'or joined to one somewhere else'); update places.place set name = 'Bug B2' where id = 'bug-b'; update places.place set lat = 17.651 where id = 'bug-a2';
  perform places.bus_save('bug', s.id, s.updated_at, '{"lat": 17.651, "lng": -76.2, "town": "JM9700010102"}', null, true) from places.bus_stop s where source = 'bug' and key = 'b'; perform pg_temp.is((select lat from places.place where id = 'bug-b'), 17.651::double precision, 'the owner moves it from the Buses page');
  perform pg_temp.refused($q$update places.place set lat = 17.66 where id = 'bug-b'$q$, 'PT409', 'and only from there');
end $$;

-- 10. Taken down, and put back.
do $$
declare r places.bus_route := pg_temp.b('10');
begin
  perform places.bus_down('bug', r.id, r.updated_at, true); perform pg_temp.is(places.plug_bus(r.id::text), null::jsonb, 'gone at once'); perform pg_temp.is(explorer.saved_buses('00000000-0000-4000-9000-0000000000d1'), '[]'::jsonb, 'also from Saved');
  perform pg_temp.refused(format('select places.bus_down(''bug'', %L, %L, true)', r.id, (pg_temp.b('10')).updated_at), 'PT409', 'twice');
  perform places.bus_down('bug', r.id, (pg_temp.b('10')).updated_at, false); perform pg_temp.is((pg_temp.b('10')).state, 'to_check', 'back, but not out');
end $$;
select pg_temp.is((places.bus_list('bug', 'all', 'country', '', 0) ->> 'total')::int, 1, 'by kind'), pg_temp.is((places.bus_list('bug', 'all', '', 'bug d2', 0) -> 'rows' -> 0 ->> 'number'), '500', 'by place'), pg_temp.is((places.bus_list('bug', 'all', '', '1', 0) ->> 'total')::int, 2, 'by number');
-- The website's list: every bus people can see, once, with its fare and its stops in order; nothing that isn't published.
do $$
declare v jsonb := places.plug_all_routes('JM');
begin
  perform pg_temp.is((select string_agg(x ->> 'id', ',' order by x ->> 'id') from jsonb_array_elements(v -> 'buses') x), (select string_agg(id || '.ab', ',' order by id || '.ab') from places.live_bus where country = 'JM'), 'website: the published buses');
  perform pg_temp.is((select count(*) from jsonb_array_elements(v -> 'buses') x join places.live_bus b on b.id || '.ab' = x ->> 'id' where (x ->> 'fare')::numeric is distinct from case when b.kind = 'premium' then b.card else coalesce(b.cash, b.card) end or jsonb_array_length(x -> 'line') < 2), 0::bigint, 'website: fares and lines');
  perform pg_temp.is(places.plug_all_routes('GB'), '{"buses": [], "taxis": []}'::jsonb, 'website: only that country');
end $$;
rollback;
\echo 'plug_buses_go_checks: ok'
