-- Roam Plug's Me and Vehicle (docs/plans/roam-plug-revamp.md §9 rules 16 and 17, §11, §12, §14).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own people, cars and papers. Everything is rolled back.
begin;
-- These ATMs only stand for a place: no bank is asked here.
update places.place_type set needs_brand = false where slug = 'atm';
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server can look or ask.
do $$
declare r record; t text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'explorer' and p.proname in ('start_paper_read', 'match_cars', 'add_vehicle', 'papers_to_tell', 'change_fuel', 'drop_fuel', 'my_reports', 'remove_vehicle', 'clean_paper_reads') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
    if not has_function_privilege('service_role', r.oid, 'execute') then raise exception 'the server cannot run %', r.proname; end if;
  end loop;
  foreach t in array array['explorer.paper_read', 'explorer.app_setting', 'explorer.user_vehicle', 'explorer.reminder', 'explorer.service_log', 'explorer.fuel_log'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
  end loop;
end $$;

insert into auth.users (id, email) values ('00000000-0000-4000-9000-00000000000a', 'zva@local.test'), ('00000000-0000-4000-9000-00000000000b', 'zvb@local.test'), ('00000000-0000-4000-9000-00000000000c', 'zvc@local.test');
insert into explorer.profile (user_id) values ('00000000-0000-4000-9000-00000000000a'), ('00000000-0000-4000-9000-00000000000b'), ('00000000-0000-4000-9000-00000000000c') on conflict do nothing;
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, production_end_year) values ('00000000-0000-4000-9000-0000000000c1', 'Zvtoy', 'Roomy', 'ZQ900A', 2016, 2020), ('00000000-0000-4000-9000-0000000000c2', 'Zvtoy', 'Roomy', 'ZQ900A', 2020, null),
  ('00000000-0000-4000-9000-0000000000c3', 'Zvtoy', 'Tank', 'ZQ900', 2016, null), ('00000000-0000-4000-9000-0000000000c4', 'Zvnis', 'Leaf', null, 2015, 2020), ('00000000-0000-4000-9000-0000000000c5', 'Zvold', 'Gone', 'ZQ900A', 2016, null);
update public.vehicle_catalog set retired_at = now() where id = '00000000-0000-4000-9000-0000000000c5';

-- 2. Which car a chassis is.
create function pg_temp.cars(a text, b text, c text, d int) returns text language sql as $$ select coalesce(string_agg(right(id::text, 2), ',' order by right(id::text, 2)), '') from explorer.match_cars(a, b, c, d) $$;
select pg_temp.is(pg_temp.cars('ZQ900A-0412207', 'ZVTOY', 'ROOMY', 2018), 'c1', 'chassis and year');
select pg_temp.is(pg_temp.cars('zq900a-0412207', null, null, 2020), 'c1,c2', 'a year both were made in: they tap the right one');
select pg_temp.is(pg_temp.cars('ZQ900A0412207', 'Zvtoy', 'Roomy', 2018), 'c1', 'no dash: the longest code wins');
select pg_temp.is(pg_temp.cars('XX11-0412207', 'Zvtoy', 'Roomy', 2018), '', 'another chassis never becomes a car with the same name');
select pg_temp.is(pg_temp.cars('ZE1-0412207', 'zvnis', 'leaf', 2018), 'c4', 'no code in the list: make, model and year');
select pg_temp.is(pg_temp.cars('ZQ900A-0412207', 'Zvtoy', 'Roomy', 1999), '', 'a year it was never made in');
select pg_temp.is(pg_temp.cars(null, null, null, null), '', 'nothing read');

-- 3. Scans: 10 an hour, 20 a day, and the whole app's limit.
create function pg_temp.scan(p_user text, p_paper text, p_fields jsonb default '{}') returns uuid language plpgsql as $$
declare j jsonb; begin j := explorer.start_paper_read(p_user::uuid, p_paper); if j ? 'refused' then raise exception 'scan refused: %', j; end if; update explorer.paper_read set fields = p_fields where id = (j ->> 'id')::uuid; return (j ->> 'id')::uuid; end $$;
do $$ begin for n in 1..10 loop perform pg_temp.scan('00000000-0000-4000-9000-00000000000c', 'fitness'); end loop; end $$;
select pg_temp.is(explorer.start_paper_read('00000000-0000-4000-9000-00000000000c', 'fitness') ->> 'refused', 'hour', 'the 11th in an hour');
update explorer.paper_read set created_at = now() - interval '2 hours' where user_id = '00000000-0000-4000-9000-00000000000c';
do $$ begin for n in 1..10 loop perform pg_temp.scan('00000000-0000-4000-9000-00000000000c', 'fitness'); end loop; end $$;
update explorer.paper_read set created_at = now() - interval '3 hours' where user_id = '00000000-0000-4000-9000-00000000000c';
select pg_temp.is(explorer.start_paper_read('00000000-0000-4000-9000-00000000000c', 'fitness') ->> 'refused', 'day', 'the 21st in a day');
update explorer.app_setting set paper_reads_a_day = 0;
select pg_temp.is(explorer.start_paper_read('00000000-0000-4000-9000-00000000000a', 'fitness') ->> 'refused', 'app', 'the whole app is full');
update explorer.app_setting set paper_reads_a_day = 100000;

-- 4. Adding: both papers, their own, once, within a day; one vehicle each.
create temp table s (k text primary key, id uuid);
insert into s values ('af', pg_temp.scan('00000000-0000-4000-9000-00000000000a', 'fitness', '{"plate":"1"}')), ('ar', pg_temp.scan('00000000-0000-4000-9000-00000000000a', 'registration')), ('af2', pg_temp.scan('00000000-0000-4000-9000-00000000000a', 'fitness')), ('ar2', pg_temp.scan('00000000-0000-4000-9000-00000000000a', 'registration')),
  ('bf', pg_temp.scan('00000000-0000-4000-9000-00000000000b', 'fitness')), ('br', pg_temp.scan('00000000-0000-4000-9000-00000000000b', 'registration'));
create function pg_temp.add(p_who text, p_key text, f text, r text, p_cat text default '00000000-0000-4000-9000-0000000000c1', p_vehicle uuid default null) returns jsonb language sql as $$
  select explorer.add_vehicle(('00000000-0000-4000-9000-00000000000' || p_who)::uuid, ('00000000-0000-4000-9000-0000000001' || p_key)::uuid, (select id from s where k = f), (select id from s where k = r),
    '{"make":"Zvtoy","model":"Roomy","year":2018,"plate":"1234 AB","chassis":"ZQ900A-0412207","engine":"1KR","color":"white","fuel":"Gas","fitness_ends":"2027-08-06","registration_ends":"2027-02-27"}', p_cat::uuid, 48210, ' Blue ', p_vehicle) $$;
select pg_temp.is(pg_temp.add('a', '01', 'af', 'bf') ->> 'refused', 'papers', 'someone else''s scan');
select pg_temp.is(pg_temp.add('a', '01', 'ar', 'af') ->> 'refused', 'papers', 'the papers the wrong way round');
select pg_temp.is(pg_temp.add('a', '01', 'af', 'zz') ->> 'refused', 'papers', 'only one paper');
update explorer.paper_read set created_at = now() - interval '25 hours' where id = (select id from s where k = 'af');
select pg_temp.is(pg_temp.add('a', '01', 'af', 'ar') ->> 'refused', 'papers', 'a scan from yesterday');
update explorer.paper_read set created_at = now() where id = (select id from s where k = 'af');
select pg_temp.is(pg_temp.add('a', '01', 'af', 'ar', '00000000-0000-4000-9000-0000000000c4') ->> 'refused', 'car', 'a car the chassis can''t be');
create temp table made as select (pg_temp.add('a', '01', 'af', 'ar') ->> 'id')::uuid as id;
select pg_temp.is((select nickname || ' ' || plate || ' ' || year || ' ' || starting_odometer from explorer.user_vehicle where id = (select id from made)), 'Blue 1234 AB 2018 48210', 'what was kept');
select pg_temp.is((pg_temp.add('a', '01', 'af', 'ar') ->> 'id')::uuid, (select id from made), 'the same press twice');
select pg_temp.is(pg_temp.add('a', '02', 'af2', 'ar2') ->> 'refused', 'one', 'a second vehicle');
select pg_temp.refused($q$insert into explorer.user_vehicle (user_id) values ('00000000-0000-4000-9000-00000000000a')$q$, 'a second vehicle straight into the table');
select pg_temp.is((select count(*)::int from explorer.paper_read where fields is null and used_at is not null and id in (select id from s where k in ('af', 'ar'))), 2, 'used scans keep nothing');
select pg_temp.is((select string_agg(kind || ' ' || due_on, ', ' order by kind) from explorer.reminder where vehicle_id = (select id from made)), 'fitness 2027-08-06, registration 2027-02-27', 'the papers are there with their dates');
select pg_temp.is(pg_temp.add('b', '01', 'bf', 'br') ? 'id', true, 'two people may add the same car');
select pg_temp.is(pg_temp.add('b', '03', 'af2', 'ar2', null, (select id from made)) ->> 'refused', 'missing', 'scanning papers onto someone else''s vehicle');
select pg_temp.is((pg_temp.add('a', '04', 'af2', 'ar2', null, (select id from made)) ->> 'id')::uuid, (select id from made), 'papers scanned again for the same vehicle');
select pg_temp.is((select catalog_variant_id from explorer.user_vehicle where id = (select id from made)), '00000000-0000-4000-9000-0000000000c1'::uuid, 'the car we knew stays');

-- 5. Papers: one of each, and each reminder told once.
select pg_temp.refused($q$insert into explorer.reminder (user_id, vehicle_id, kind) select '00000000-0000-4000-9000-00000000000a', id, 'fitness' from made$q$, 'two fitness papers');
insert into explorer.reminder (user_id, kind, due_on, remind_days) values ('00000000-0000-4000-9000-00000000000a', 'licence', '2030-01-31', '{30,7,0}');
select pg_temp.refused($q$insert into explorer.reminder (user_id, kind) values ('00000000-0000-4000-9000-00000000000a', 'licence')$q$, 'two licences');
select pg_temp.is((select count(*)::int from explorer.papers_to_tell('2029-12-31') where user_id = '00000000-0000-4000-9000-00000000000a'), 0, '31 days before');
select pg_temp.is((select days from explorer.papers_to_tell('2030-01-02') where kind = 'licence'), 29, 'the 30-day one, a day late');
select pg_temp.is((select count(*)::int from explorer.papers_to_tell('2030-01-02') where kind = 'licence'), 0, 'not twice');
select pg_temp.is((select days from explorer.papers_to_tell('2030-01-31') where kind = 'licence'), 0, 'the day itself, and the missed week with it');
select pg_temp.is((select count(*)::int from explorer.papers_to_tell('2030-02-01') where kind = 'licence'), 0, 'not after');

-- 6. Fuel put right, by its owner only.
insert into explorer.fuel_log (id, user_id, vehicle_id, litres, amount, price_per_litre, odometer, client_id) select '00000000-0000-4000-9000-0000000000f1', user_id, id, 30, 6000, 200, 48700, 'zv1' from explorer.user_vehicle where id = (select id from made);
insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, reference_id) select user_id, id, 48700, 'fuel', '00000000-0000-4000-9000-0000000000f1' from explorer.user_vehicle where id = (select id from made);
select pg_temp.is(explorer.change_fuel('00000000-0000-4000-9000-00000000000b', '00000000-0000-4000-9000-0000000000f1', 1, 1, 1), 'missing', 'someone else changing it');
select pg_temp.is(explorer.change_fuel('00000000-0000-4000-9000-00000000000a', '00000000-0000-4000-9000-0000000000f1', 32, 5709, 48707), 'ok', 'changing it');
select pg_temp.is((select round(price_per_litre, 2) || ' ' || (select reading from explorer.odometer_reading where reference_id = f.id) from explorer.fuel_log f where id = '00000000-0000-4000-9000-0000000000f1'), '178.41 48707', 'the price and the reading follow');
select pg_temp.is(explorer.drop_fuel('00000000-0000-4000-9000-00000000000b', '00000000-0000-4000-9000-0000000000f1'), 'missing', 'someone else deleting it');
select pg_temp.is(explorer.drop_fuel('00000000-0000-4000-9000-00000000000a', '00000000-0000-4000-9000-0000000000f1'), 'ok', 'deleting it');
select pg_temp.is((select count(*)::int from explorer.odometer_reading where reference_id = '00000000-0000-4000-9000-0000000000f1'), 0, 'its reading goes too');

-- 7. Removing wipes what the papers said, stops the car's reminders, and lets them add another.
select pg_temp.is(explorer.remove_vehicle('00000000-0000-4000-9000-00000000000b', (select id from made)), false, 'someone else removing it');
select pg_temp.is(explorer.remove_vehicle('00000000-0000-4000-9000-00000000000a', (select id from made)), true, 'removing it');
select pg_temp.is((select num_nonnulls(plate, chassis, engine_number) from explorer.user_vehicle where id = (select id from made)), 0, 'plate, chassis and engine number are gone');
select pg_temp.is((select string_agg(kind, ',') from explorer.reminder where user_id = '00000000-0000-4000-9000-00000000000a'), 'licence', 'a licence is the person''s and stays');
insert into explorer.user_vehicle (user_id) values ('00000000-0000-4000-9000-00000000000a');

-- 8. Scans don't stay.
update explorer.paper_read set created_at = now() - interval '25 hours', fields = '{"plate":"1"}' where id = (select id from s where k = 'bf');
select explorer.clean_paper_reads();
select pg_temp.is((select count(*)::int from explorer.paper_read where fields is not null and created_at < now() - interval '24 hours'), 0, 'yesterday''s scans keep nothing');

-- 9. What someone sent, and why it wasn't used.
insert into places.place (id, place_type, name, lat, lng, country, status) values ('zv-p', 'atm', 'Zv Machine', 17.62, -76.10, 'JM', 'rejected'), ('zv-q', 'atm', 'Zv Other', 17.63, -76.10, 'JM', 'verified');
insert into explorer.pin_receipt (user_id, place_id) values ('00000000-0000-4000-9000-00000000000a', 'zv-p');
insert into places.place_change_proposal (place_id, kind, status, decided_at, reason) values ('zv-p', 'new', 'rejected', now(), 'We found nothing there');
insert into explorer.place_report (id, user_id, place_id, what) values (gen_random_uuid(), '00000000-0000-4000-9000-00000000000a', 'zv-q', 'closed');
select pg_temp.is((select string_agg((x ->> 'kind') || ' ' || (x ->> 'state') || ' ' || coalesce(x ->> 'reason', '-'), ', ' order by x ->> 'kind') from jsonb_array_elements(explorer.my_reports('00000000-0000-4000-9000-00000000000a')) x), 'place not_used We found nothing there, report waiting -', 'my reports');
select pg_temp.is(explorer.my_reports('00000000-0000-4000-9000-00000000000b'), '[]'::jsonb, 'nobody else''s');
-- 10. The account goes, and everything with it.
delete from explorer.profile where user_id = '00000000-0000-4000-9000-00000000000a';
select pg_temp.is((select count(*)::int from explorer.paper_read where user_id = '00000000-0000-4000-9000-00000000000a'), 0, 'scans go with the account');
rollback;
select 'plug vehicle checks passed' as result;
