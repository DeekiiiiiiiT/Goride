-- The Transport Authority's routes and fares (docs/plans/transport-authority-updates.md §10).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own towns, routes and people. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server can look or change anything (test 20).
do $$
declare r record; t text; who text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname like 'ta\_%' or n.nspname = 'private' and p.proname in ('invoke_plug_ta_check', 'ta_origin') loop
      if has_function_privilege(who, r.oid, 'execute') then raise exception '% can run %', who, r.proname; end if;
    end loop;
    foreach t in array array['places.ta_source', 'places.ta_row', 'places.ta_run', 'places.ta_item'] loop
      if has_table_privilege(who, t, 'select, insert, update, delete') then raise exception '% is open to %', t, who; end if;
    end loop;
  end loop;
end $$;

-- A clean start, inside this check only.
delete from places.ta_item; delete from places.ta_run; delete from places.ta_source where what = 'notice';
update places.ta_source set seen_at = null, read_at = null, state = 'new', next_at = now(), tries = 0, failing_since = null, last_error = null, mark = null, rows = 0;
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM970001', 1, null, 'Taq Parish', 'taq-p', null, null), ('JM97000101', 2, 'JM970001', 'Taq mid', 'taq-m', null, null),
  ('JM9700010101', 3, 'JM97000101', 'Taq Alpha', 'taq-a', 17.62, -76.10), ('JM9700010102', 3, 'JM97000101', 'Taq Beta', 'taq-b', 17.62, -76.30), ('JM9700010103', 3, 'JM97000101', 'Taq Gamma', 'taq-c', 17.62, -76.50);
insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at) values ('taq-stand', 'taxi_stand', 'Taq Stand', 17.621, -76.10, 'JM', 'verified', 'confirmed', now());
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000e1', 'taq1@local.test');

create function pg_temp.item(p_key text, p_kind text, p_route uuid, p_way text, p_was numeric, p_amount numeric, p_start date, p_why text default null, p_facts jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('key', p_key, 'kind', p_kind, 'why', p_why, 'print', p_amount || '|' || coalesce(p_start::text, ''), 'route_id', p_route, 'way', p_way, 'type', 'route_taxi', 'area', 'Taq', 'from_name', 'Taq Alpha', 'to_name', p_key, 'town_a', 'JM9700010101', 'town_b', 'JM9700010103', 'was', p_was, 'amount', p_amount, 'start', p_start, 'facts', p_facts) $$;
create function pg_temp.sync(p_items jsonb, p_seen uuid[] default '{}', p_whole boolean default false) returns jsonb language plpgsql as $$
declare v uuid; j jsonb;
begin
  v := (places.ta_start(null, false) ->> 'run')::uuid; j := places.ta_sync(v, p_items, '[]', p_seen, p_whole, '[]'); perform places.ta_end(v, 'same', null, '{}'); return j;
end $$;
create function pg_temp.says(p_key text) returns text language sql as $$ select state from places.ta_item where key = p_key $$;

do $$
declare me uuid := '00000000-0000-4000-9000-0000000000e1'; a text := 'JM9700010101'; b text := 'JM9700010102'; c text := 'JM9700010103'; v_run uuid; r uuid; q uuid; j jsonb; w places.route_way; s uuid; n integer; v_seen text; d date := places.ta_today(); i integer; t timestamptz;
begin
  -- 2. One check at a time (test 11). A claim ten minutes old no longer counts.
  v_run := (places.ta_start(null, false) ->> 'run')::uuid;
  perform pg_temp.refused('select places.ta_start(null, false)', 'PT409', 'two at once'); perform pg_temp.refused('select places.ta_start(null, true)', 'PT409', 'two at once, by hand');
  update places.ta_run set until = now() - interval '1 second' where id = v_run;
  perform places.ta_end((places.ta_start(null, false) ->> 'run')::uuid, 'same', null, '{}');
  perform pg_temp.is((select outcome from places.ta_run where id = v_run), 'failed', 'a stuck one is closed'); perform pg_temp.refused(format('select places.ta_save(%L, (select id from places.ta_source limit 1), ''{}'', null)', v_run), 'PT409', 'a closed one can save');

  -- 3. Tries: 10 minutes, 1, 3 and 6 hours, then tomorrow at 6:20 (test 29).
  select id into s from places.ta_source where what = 'fares_page';
  for i in 1..4 loop
    perform places.ta_failed(s, 'No answer'); select next_at into t from places.ta_source where id = s;
    perform pg_temp.is(t - now(), (array[interval '10 minutes', '1 hour', '3 hours', '6 hours'])[i], 'try ' || i); perform pg_temp.is((select failing_since is null from places.ta_source where id = s), true, 'still trying');
  end loop;
  perform places.ta_failed(s, 'No answer'); perform pg_temp.is((select failing_since is not null and next_at = places.ta_next() and tries = 0 from places.ta_source where id = s), true, 'says so, starts fresh in the morning');
  perform pg_temp.is((places.ta_next() at time zone 'America/Jamaica')::time, '06:20'::time, 'the hour'); perform pg_temp.is(places.ta_next() > now() and places.ta_next() <= now() + interval '1 day', true, 'the next one');

  -- 4. Reading a page twice keeps one set; held rows wait beside the old ones, and a yes swaps them (test 9).
  v_run := (places.ta_start(null, false) ->> 'run')::uuid;
  j := '[{"n":0,"area":"Taq","from_name":"Taq Alpha","to_name":"Taq Beta","amount":160},{"n":1,"area":"Taq","from_name":"Taq Alpha","to_name":"Taq Gamma","amount":190}]';
  perform places.ta_save(v_run, s, '{"state":"read","mark":"m1"}', j); perform places.ta_save(v_run, s, '{"state":"read","mark":"m1"}', j);
  perform pg_temp.is((select count(*)::integer from places.ta_row where source_id = s), 2, 'twice'); perform pg_temp.is((select failing_since is null and last_error is null and rows = 2 from places.ta_source where id = s), true, 'good again');
  perform places.ta_save(v_run, s, jsonb_build_object('state', 'held', 'why', 'Half gone', 'mark', 'm2', 'held', '[{"n":0,"from_name":"X","to_name":"Y","amount":10}]'::jsonb), null);
  perform pg_temp.is((select count(*)::integer from places.ta_row where source_id = s), 2, 'the old rows stay');
  perform places.ta_save(v_run, s, '{}', null); perform pg_temp.is((select state from places.ta_source where id = s), 'held', 'still held when nothing moved');
  perform places.ta_held(me, s, true); perform pg_temp.is((select state || rows || allowed || (held is null)::text from places.ta_source where id = s), 'read1m2true', 'used anyway'); perform pg_temp.refused(format('select places.ta_held(%L, %L, true)', me, s), 'PT409', 'twice');
  perform places.ta_notices(v_run, '[{"title":"One","path":"/media/taq1.pdf","day":"2026-07-01","kind":"route_taxi"},{"title":"No file","path":null,"day":null,"kind":"route_taxi"}]');
  perform pg_temp.is((select string_agg(state || (next_at is not null)::text, ' ' order by title) from places.ta_source where what = 'notice'), 'no_filefalse newtrue', 'notices');
  perform places.ta_notices(v_run, '[{"title":"One","path":"/media/taq1.pdf","day":"2026-07-01","kind":"route_taxi"}]'); perform pg_temp.is((select count(*)::integer from places.ta_source where what = 'notice' and listed), 1, 'one taken off the site');
  perform places.ta_end(v_run, 'same', null, '{}');

  -- 5. Two routes: one people see, one waiting. Each way on its own (tests 13, 24).
  r := gen_random_uuid(); q := gen_random_uuid();
  insert into places.route (id, country, type, type_sure, town_a, town_b) values (r, 'JM', 'route_taxi', true, a, b), (q, 'JM', 'route_taxi', true, a, c);
  insert into places.route_way (route_id, way, state, checked_at, published_at) values (r, 'ab', 'published', now(), now()), (r, 'ba', 'to_check', null, null), (q, 'ab', 'to_check', null, null), (q, 'ba', 'unknown', null, null);
  update places.route_way set fare_next = 999, fare_from = 'staff' where route_id = r and way = 'ba';
  insert into places.route_stand (route_id, route_end, place_id) values (r, 'a', 'taq-stand');
  insert into places.route_fare (route_id, way, amount, currency, checked_on) values (r, 'ab', 140, 'JMD', current_date);
  update places.route_way set fare_next = 140, fare_from = 'file' where route_id = q and way = 'ab';
  j := pg_temp.sync(jsonb_build_array(pg_temp.item('p1', 'price', r, 'ab', 140, 170, '2026-07-01'), pg_temp.item('p2', 'price', q, 'ab', 140, 180, '2026-07-01')));
  perform pg_temp.is(j, '{"new": 2, "waiting": 2}'::jsonb, 'two to review'); perform pg_temp.is(pg_temp.sync(jsonb_build_array(pg_temp.item('p1', 'price', r, 'ab', 140, 170, '2026-07-01'), pg_temp.item('p2', 'price', q, 'ab', 140, 180, '2026-07-01'))) ->> 'new', '0', 'nothing new the second time');
  j := places.ta_list('prices', '', '', 0); perform pg_temp.is((j ->> 'total') || (j ->> 'live'), '21', 'the list'); v_seen := j ->> 'seen';
  perform pg_temp.is(places.ta_list('prices', '', 'p2', 0) ->> 'total', '1', 'search'); perform pg_temp.is(places.ta_list('prices', 'Elsewhere', '', 0) ->> 'total', '0', 'parish'); perform pg_temp.is(jsonb_array_length(places.ta_list('prices', '', '', 1) -> 'rows'), 1, 'from the second');
  -- Staff: people still see the old one.
  perform pg_temp.is(places.ta_use(me, false, array['p1'], null, null, null, null), '{"live": 0, "used": 1, "waiting": 1}'::jsonb, 'staff'); select * into w from places.route_way where route_id = r and way = 'ab';
  perform pg_temp.is(w.fare_next || w.fare_from || w.state, '170.00officialpublished', 'waits'); perform pg_temp.is((select amount from places.live_way where route_id = r and way = 'ab'), 140.00, 'people see the old one'); perform pg_temp.is((select source is null from places.live_way where route_id = r), true, 'no credit yet');
  perform pg_temp.refused(format('select places.ta_use(%L, true, array[''p1''], null, null, null, null)', me), 'PT409', 'twice');
  perform pg_temp.refused(format('select places.ta_use(%L, true, null, ''prices'', '''', '''', %L)', me, v_seen), 'PT409', 'all, but it changed'); perform pg_temp.is(pg_temp.says('p2'), 'waiting', 'all or nothing');
  perform pg_temp.refused(format('select places.ta_use(%L, true, null, ''look'', '''', '''', '''')', me), 'PT400', 'all of Needs a look');
  -- The owner: live at once, with where it came from; the way back keeps its own waiting fare.
  update places.ta_item set state = 'waiting' where key = 'p1';
  perform pg_temp.is(places.ta_use(me, true, array['p1'], null, null, null, null), '{"live": 1, "used": 1, "waiting": 0}'::jsonb, 'owner'); perform pg_temp.is((select amount || source || source_start from places.live_way where route_id = r and way = 'ab'), '170.00official2026-07-01', 'live');
  perform pg_temp.is((select fare_next || state from places.route_way where route_id = r and way = 'ba'), '999.00to_check', 'the way back is left alone'); perform pg_temp.is((select count(*)::integer from places.route_change where route_id = r and what = 'official'), 2, 'history');
  -- Everything, as seen.
  perform pg_temp.is(places.ta_use(me, true, null, 'prices', '', '', places.ta_seen('prices', '', '')) ->> 'used', '1', 'all'); perform pg_temp.is((select fare_next || fare_from || fare_start || state from places.route_way where route_id = q and way = 'ab'), '180.00official2026-07-01to_check', 'still needs its stand');

  -- 6. Odd ones and stand fares are used by themselves only; the stand's fare stays (tests 14, 26).
  update places.route_way set stand_fare = 200, stand_fare_at = now(), stand_fare_by = me where route_id = q and way = 'ab';
  perform pg_temp.sync(jsonb_build_array(pg_temp.item('p3', 'price', q, 'ab', 180, 190, '2026-07-01', 'stand'), pg_temp.item('p4', 'price', r, 'ab', 170, 180, '2026-07-01', 'odd'), pg_temp.item('p5', 'price', r, 'ba', 999, 170, '2026-07-01')));
  perform pg_temp.is(places.ta_list('prices', '', '', 0) ->> 'total', '1', 'not under Prices'); perform pg_temp.is(places.ta_list('look', '', '', 0) ->> 'total', '2', 'under Needs a look'); perform pg_temp.refused(format('select places.ta_use(%L, true, array[''p3'', ''p5''], null, null, null, null)', me), 'PT400', 'an odd one in a group');
  perform places.ta_use(me, true, array['p3'], null, null, null, null); perform pg_temp.is((select fare_next || ' ' || stand_fare from places.route_way where route_id = q and way = 'ab'), '190.00 200.00', 'both kept');

  -- 7. Not now, until the value moves (test 15). What is no longer true is overtaken.
  perform places.ta_not_now(me, array['p5']); perform pg_temp.sync(jsonb_build_array(pg_temp.item('p5', 'price', r, 'ba', 999, 170, '2026-07-01'))); perform pg_temp.is(pg_temp.says('p5') || pg_temp.says('p4'), 'not_nowovertaken', 'stays away');
  perform pg_temp.sync(jsonb_build_array(pg_temp.item('p5', 'price', r, 'ba', 999, 180, '2026-07-01'))); perform pg_temp.is(pg_temp.says('p5'), 'waiting', 'comes back'); perform pg_temp.refused(format('select places.ta_not_now(%L, array[''p5'', ''gone''])', me), 'PT409', 'one that isn''t there');

  -- 8. A later price: yes today, live on its day (tests 5, 25).
  perform pg_temp.sync(jsonb_build_array(pg_temp.item('l1', 'later', r, 'ab', 170, 210, d + 1))); perform pg_temp.is(places.ta_use(me, true, array['l1'], null, null, null, null), '{"live": 0, "used": 1, "waiting": 0}'::jsonb, 'yes early');
  perform pg_temp.is(pg_temp.says('l1'), 'approved', 'waits for its day'); perform places.ta_begin(); perform pg_temp.is((select amount from places.live_way where route_id = r and way = 'ab'), 170.00, 'the day before'); perform pg_temp.is((select fare_next is null from places.route_way where route_id = r and way = 'ab'), true, 'not on the route, so publishing can''t reach it');
  perform pg_temp.refused(format('select places.ta_put(%L, ''ab'', 210, %L, %L, true)', r, d + 1, me), 'PT409', 'put early'); perform pg_temp.sync(jsonb_build_array(pg_temp.item('l1', 'later', r, 'ab', 170, 210, d + 1))); perform pg_temp.is(pg_temp.says('l1'), 'approved', 'the yes is kept');
  update places.ta_item set start = d where key = 'l1'; perform pg_temp.is(places.ta_begin(), 1, 'its day'); perform pg_temp.is((select amount from places.live_way where route_id = r and way = 'ab'), 210.00, 'live'); perform pg_temp.is(pg_temp.says('l1') || places.ta_begin(), 'used0', 'once');

  -- 9. New routes: one way, to check, never the way back. The same one again is not a second route.
  delete from places.route where id = q; j := pg_temp.item('n1', 'new_route', null, null, null, 190, '2026-07-01');
  perform pg_temp.sync(jsonb_build_array(j)); perform places.ta_use(me, false, array['n1'], null, null, null, null); select id into q from places.route where town_a = a and town_b = c;
  perform pg_temp.is((select string_agg(state || coalesce(fare_next::text, '-'), ' ' order by way) from places.route_way where route_id = q), 'to_check190.00 unknown-', 'added');
  update places.ta_item set state = 'waiting' where key = 'n1'; perform places.ta_use(me, false, array['n1'], null, null, null, null); perform pg_temp.is((select count(*)::integer from places.route where a in (town_a, town_b) and c in (town_a, town_b)), 1, 'no second one');

  -- 10. Missing for 3 whole looks, one a day (test 16). Never taken down by itself.
  update places.route set official_seen_at = now(), official_missed = 0 where id in (r, q);
  for i in 1..3 loop update places.ta_run set counted = false; perform pg_temp.sync('[]', array[q], true); perform pg_temp.sync('[]', array[q], true); perform pg_temp.is((select official_missed::integer from places.route where id = r), i, 'missed ' || i); end loop;
  perform pg_temp.is(pg_temp.says('gone|' || r) || (select state from places.route_way where route_id = r and way = 'ab'), 'waitingpublished', 'asked about, still up'); perform pg_temp.is(pg_temp.says('gone|' || q), null, 'the other isn''t');
  update places.ta_run set counted = false; perform pg_temp.sync('[]', array[r, q], true); perform pg_temp.is(pg_temp.says('gone|' || r), 'overtaken', 'back again');

  -- 11. A town chosen once (test 17).
  perform pg_temp.sync(jsonb_build_array(jsonb_build_object('key', 'place|taq|zed', 'kind', 'place', 'print', 'place', 'from_name', 'Zed', 'rows', 3, 'facts', '{"area":"taq","name":"zed"}'::jsonb)));
  perform pg_temp.refused(format('select places.ta_town(%L, ''place|taq|zed'', ''nowhere'')', me), 'PT400', 'no such town'); perform places.ta_town(me, 'place|taq|zed', b); perform pg_temp.is((select pcode from geo.town_name where country = 'JM' and area = 'taq' and key = 'zed'), b, 'remembered');

  -- 12. A fare edit in the office is not a stand fare; "I asked at the stand" is.
  update places.route_way set stand_fare = null, stand_fare_at = null where route_id = r and way = 'ba';
  perform places.save_way(r, 'ba', (select updated_at from places.route where id = r), me, false, jsonb_build_object('fare', 175)); perform pg_temp.is((select stand_fare is null from places.route_way where route_id = r and way = 'ba'), true, 'an office edit');
  perform places.save_way(r, 'ba', (select updated_at from places.route where id = r), me, false, jsonb_build_object('fare', 185, 'asked', true)); perform pg_temp.is((select stand_fare from places.route_way where route_id = r and way = 'ba'), 185.00, 'asked at the stand');
  perform pg_temp.is(places.desk_route(r) -> 'ways' -> 'ab' ? 'official', true, 'the route page');

  -- 13. Clean-up: only what is finished and over a year old (test 30).
  insert into places.ta_run (ended_at, outcome) values (now() - interval '13 months', 'same'), (now() - interval '11 months', 'same');
  update places.ta_item set at = now() - interval '13 months'; perform pg_temp.sync(jsonb_build_array(pg_temp.item('p9', 'price', r, 'ba', 185, 170, '2026-07-01'))); update places.ta_item set at = now() - interval '13 months' where key = 'p9'; select count(*) into n from places.ta_source;
  perform places.ta_tidy(); perform pg_temp.is((select count(*)::integer from places.ta_run where ended_at < now() - interval '10 months'), 1, 'old runs'); perform pg_temp.is(pg_temp.says('p9'), 'waiting', 'still waiting'); perform pg_temp.is(pg_temp.says('p1'), null, 'finished, gone'); perform pg_temp.is((select count(*)::integer from places.ta_source), n, 'notices stay');
end $$;

-- 14. Known to Health.
do $$ begin perform pg_temp.is((select count(*)::integer from explorer.plug_jobs() where job in ('plug-ta-check', 'plug-ta-clean')), 2, 'health'); perform pg_temp.is((select count(*)::integer from cron.job where jobname in ('plug-ta-check', 'plug-ta-clean')), 2, 'timers'); end $$;
rollback;
\echo 'transport authority checks passed'
