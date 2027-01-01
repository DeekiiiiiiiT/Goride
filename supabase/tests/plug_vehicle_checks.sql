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
  foreach t in array array['explorer.paper_read', 'explorer.app_setting', 'explorer.user_vehicle', 'explorer.reminder', 'explorer.service_log', 'explorer.fuel_log', 'explorer.car_cost'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
  end loop;
end $$;

insert into auth.users (id, email) values ('00000000-0000-4000-9000-00000000000a', 'zva@local.test'), ('00000000-0000-4000-9000-00000000000b', 'zvb@local.test'), ('00000000-0000-4000-9000-00000000000c', 'zvc@local.test');
insert into explorer.profile (user_id) values ('00000000-0000-4000-9000-00000000000a'), ('00000000-0000-4000-9000-00000000000b'), ('00000000-0000-4000-9000-00000000000c') on conflict do nothing;
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, production_end_year) values ('00000000-0000-4000-9000-0000000000c1', 'Daihatsu', 'Roomy', 'ZQ900A', 2016, 2020), ('00000000-0000-4000-9000-0000000000c2', 'Daihatsu', 'Roomy', 'ZQ900A', 2020, null),
  ('00000000-0000-4000-9000-0000000000c3', 'Daihatsu', 'Tank', 'ZQ900', 2016, null), ('00000000-0000-4000-9000-0000000000c4', 'Zvnis', 'Leaf', null, 2015, 2020), ('00000000-0000-4000-9000-0000000000c5', 'Zvold', 'Gone', 'ZQ900A', 2016, null);
update public.vehicle_catalog set retired_at = now() where id = '00000000-0000-4000-9000-0000000000c5';

-- 2. Which car a chassis is (docs/plans/plug-vehicle-verify.md §4). One car or none, never a list. The codes here are made up, shaped like the real ones.
create function pg_temp.cars(a text, b text, c text, d int, e int default null, f text default null) returns text language sql as $$ select coalesce(string_agg(right(id::text, 2), ',' order by right(id::text, 2)), '') from explorer.match_cars(a, b, c, d, e, f) $$;
select pg_temp.is(pg_temp.cars('ZQ900A-0412207', 'DAIHATSU', 'ROOMY', 2018), 'c1', 'chassis and year');
select pg_temp.is(pg_temp.cars('zq900a-0412207', 'Daihatsu', 'Roomy', 2020), '', 'two that could differ: nobody is asked to choose');
select pg_temp.is(pg_temp.cars('ZQ900A0412207', 'Daihatsu', 'Roomy', 2018), 'c1', 'no dash');
select pg_temp.is(pg_temp.cars('ZQ900AO4I2207', 'Daihatsu', 'Roomy', 2018), 'c1', 'O and I in the digits are 0 and 1');
select pg_temp.is(pg_temp.cars('XX11-0412207', 'Daihatsu', 'Roomy', 2018), '', 'another chassis never becomes a car with the same name');
select pg_temp.is(pg_temp.cars('ZE1-0412207', 'zvnis', 'leaf', 2018), '', 'no code in the list: never a guess from the name');
select pg_temp.is(pg_temp.cars('ZQ900A-0412207', 'Daihatsu', 'Roomy', 1999), '', 'before it was ever made');
select pg_temp.is(pg_temp.cars('ZQ900A-0412207', 'Toyota', 'Roomy', 2018) || pg_temp.cars('ZQ900A-0412207', 'Daihatsu', 'Move', 2018) || pg_temp.cars('ZQ900A-0412207', null, null, 2018), '', 'the maker and model must agree');
select pg_temp.is(pg_temp.cars(null, null, null, null) || pg_temp.cars('', '', '', null) || pg_temp.cars('JTNZQ90A001234567', 'Daihatsu', 'Roomy', 2018), '', 'nothing read, or a 17-character number');

-- The maker's own habit decides the frame code. These are real codes.
create function pg_temp.codes(a text, b text) returns text language sql as $$ select coalesce(string_agg(code_type || ' ' || code || ' ' || serial_min || '-' || serial_max, ', ' order by code_type), '') from private.car_frame_codes(a, b) $$;
select pg_temp.is(pg_temp.codes('Toyota', 'ZRR80G'), 'frame ZRR80 7-7, type ZRR80G 7-7', 'Toyota drops the body letter');
select pg_temp.is(pg_temp.codes('Toyota', 'TRH200V'), 'frame TRH200 7-7, type TRH200V 7-7', 'Hiace');
select pg_temp.is(pg_temp.codes('Lexus', 'AYH30W'), 'frame AYH30 7-7, type AYH30W 7-7', 'Lexus drops it too');
select pg_temp.is(pg_temp.codes('Toyota', 'ZYX10'), 'frame ZYX10 7-7', 'no letter to drop');
select pg_temp.is(pg_temp.codes('Toyota', x), 'frame ' || x || ' 7-7', 'Daihatsu built it: ' || x) from unnest(array['M900A', 'M700A', 'A200A', 'J210E', 'S402M']) x;
select pg_temp.is(pg_temp.codes('Honda', 'GP5') || ' ' || pg_temp.codes('Nissan', 'E12'), 'frame GP5 7-7 frame E12 6-6', 'short codes count');
select pg_temp.is(pg_temp.codes('Suzuki', 'ZC33S') || ' ' || pg_temp.codes('Mazda', 'DJ5FS') || ' ' || pg_temp.codes('Subaru', 'ZC6') || ' ' || pg_temp.codes('Mitsubishi', 'B33W'), 'frame ZC33S 6-6 frame DJ5FS 6-6 frame ZC6 6-6 frame B33W 6-7', 'the others keep every letter');
select pg_temp.is(pg_temp.codes('Kia', 'JF5') || pg_temp.codes('Honda', 'CF') || pg_temp.codes('Toyota', null) || pg_temp.codes('Toyota', ''), '', 'no frame number, no code');

insert into public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year, production_end_year, catalog_trim) values
  ('00000000-0000-4000-9000-0000000000d1', 'Toyota', 'Zqrolla', 'ZQE141', '1NZ-FE', 1497, 'Petrol', '4AT', 'FWD', 'Sedan', 2006, 2013, null),
  ('00000000-0000-4000-9000-0000000000d2', 'Toyota', 'Zqrolla Axio', 'ZQE141', '1NZ-FE', 1496, 'Petrol', 'CVT', 'FF', 'Sedan', 2008, 2012, 'X'),
  ('00000000-0000-4000-9000-0000000000d3', 'Toyota', 'Zqrolla Fielder', 'ZQE141G', '1NZ-FE', 1496, 'Petrol', 'CVT', 'FF', 'Station Wagon', 2008, 2012, 'X'),
  ('00000000-0000-4000-9000-0000000000d4', 'Toyota', 'Zq Noah', 'ZQR70G', '3ZR-FE', 1986, 'Petrol', 'CVT', '2WD', 'Minivan', 2007, 2010, 'G'),
  ('00000000-0000-4000-9000-0000000000d5', 'Toyota', 'Zq Noah', 'ZQR70G', '3ZR-FAE', null, 'Petrol', 'CVT', '2WD', 'Minivan', 2007, null, null),
  ('00000000-0000-4000-9000-0000000000d6', 'Honda', 'Zqfit', 'ZQ5', 'LEB', 1496, 'Hybrid(petrol)', '7DCT', '2WD', 'Hatchback', 2013, 2020, 'F'),
  ('00000000-0000-4000-9000-0000000000d7', 'Nissan', 'Zqnote', 'ZQ12', 'HR12DE', 1198, 'Petrol', 'CVT', '2WD', 'Hatchback', 2012, 2016, 'X'),
  ('00000000-0000-4000-9000-0000000000d8', 'Nissan', 'Zqnote', 'ZQ12', 'HR12DE', 1198, 'Petrol', 'CVT', '2WD', 'Hatchback', 2016, 2020, 'X'),
  ('00000000-0000-4000-9000-0000000000d9', 'Toyota', 'ZQ-HR', 'ZQX10', '2ZR-FXE', 1798, 'Hybrid(petrol)', 'eCVT', 'FF', 'SUV', 2016, 2019, 'G-T'),
  ('00000000-0000-4000-9000-0000000000da', 'Toyota', 'ZQ-HR', 'ZQX10', '2ZR-FXE', 1798, 'Petrol', 'eCVT', 'FF', 'SUV', 2018, 2019, null),
  ('00000000-0000-4000-9000-0000000000db', 'Mazda', 'Zqmio', 'ZQ5FS', 'P5', 1298, 'Petrol', '6AT', '2WD', 'Hatchback', 2014, 2019, null),
  ('00000000-0000-4000-9000-0000000000dc', 'Mazda', 'Zqmio', 'ZQ5FS', 'S5', 1498, 'Diesel', '6AT', '2WD', 'Hatchback', 2014, 2019, null);
select pg_temp.is(pg_temp.cars('ZQE1411234567', 'TOYOTA', 'ZQROLLA', 2010, 1496, 'GAS'), '', 'a family name alone never picks the sedan');
select pg_temp.is(pg_temp.cars('ZQE141-1234567', 'TOYOTA', 'ZQROLLA AXIO', 2010), 'd2', 'the Axio');
select pg_temp.is(pg_temp.cars('ZQE1411234567', 'TOYOTA', 'ZQROLLA FIELDER', 2010), 'd3', 'the Fielder: its saved code has a letter the paper leaves out');
select pg_temp.is(pg_temp.cars('ZQE141G-1234567', 'TOYOTA', 'ZQROLLA', 2010), 'd3', 'a paper that does print the letter');
select pg_temp.is(pg_temp.cars('ZQR70-0123456', 'Toyota', 'Zq Noah', 2010, 1986), '', 'a blank engine size is not a no');
select pg_temp.is(pg_temp.cars('ZQ51000012', 'HONDA', 'ZQFIT HYBRID', 2015), 'd6', 'three letters, no dash, and the word Hybrid');
select pg_temp.is(pg_temp.cars('ZQ5123456', 'Honda', 'Zqfit', 2015), '', 'one digit short');
select pg_temp.is(pg_temp.cars('ZQ12000101', 'Nissan', 'Zqnote', 2015), 'd7', 'the same car in two spans counts once');
select pg_temp.is(pg_temp.cars('ZQ12-000101', 'Nissan', 'Zqnote', 2022), 'd8', 'registered after it stopped being made');
select pg_temp.is(pg_temp.cars('ZQX100123456', 'TOYOTA', 'ZQHR HYBRID', 2018, 1790), 'd9', 'the same car entered twice is one car, and the one marked hybrid');
select pg_temp.is(pg_temp.cars('ZQ5FS-100044', 'Mazda', 'Zqmio', 2015), '', 'two engines');
select pg_temp.is(pg_temp.cars('ZQ5FS-100044', 'Mazda', 'Zqmio', 2015, 1490), 'dc', 'the engine size settles it');
select pg_temp.is(pg_temp.cars('ZQ5FS-100044', 'Mazda', 'Zqmio', 2015, 0, 'Diesel') || pg_temp.cars('ZQ5FS-100044', 'Mazda', 'Zqmio', 2015, null, 'GAS'), 'dcdb', 'the fuel settles it');
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year) values
  ('00000000-0000-4000-9000-0000000000e1', 'Mitsubishi', 'Zqlancer', 'ZQ4', 2005), ('00000000-0000-4000-9000-0000000000e2', 'Mitsubishi', 'Zqlancer', 'ZQ41', 2005);
select pg_temp.is(pg_temp.cars('ZQ41234567', 'Mitsubishi', 'Zqlancer', 2010), '', 'the number splits two ways');
update public.vehicle_catalog set retired_at = now() where id = '00000000-0000-4000-9000-0000000000e2';
select pg_temp.is(pg_temp.cars('ZQ41234567', 'Mitsubishi', 'Zqlancer', 2010), 'e1', 'a hidden car never gets in the way');
update public.vehicle_catalog set retired_at = null, status = 'retired' where id = '00000000-0000-4000-9000-0000000000e2';
select pg_temp.is(pg_temp.cars('ZQ41234567', 'Mitsubishi', 'Zqlancer', 2010), 'e1', 'hidden with no date is still hidden');
insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status, serial_min, serial_max) values ('00000000-0000-4000-9000-0000000000e2', 'frame', 'ZQ8', 'Mitsubishi', 'manual', 'confirmed', 6, 7);
update public.vehicle_catalog set merged_into_id = '00000000-0000-4000-9000-0000000000e1' where id = '00000000-0000-4000-9000-0000000000e2';
select pg_temp.is(pg_temp.cars('ZQ8123456', 'Mitsubishi', 'Zqlancer', 2010), 'e1', 'a code checked on a joined copy finds the kept car');
insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status, serial_min, serial_max) values ('00000000-0000-4000-9000-0000000000e1', 'frame', 'ZQ8', 'Mitsubishi', 'manual', 'rejected', 6, 7);
select pg_temp.is(pg_temp.cars('ZQ8123456', 'Mitsubishi', 'Zqlancer', 2010), '', 'unless it was turned down there');
select pg_temp.is((select trim_name from explorer.match_cars('ZQ51000012', 'Honda', 'Zqfit', 2015)), null::text, 'the trim is never said');

insert into public.vehicle_catalog (id, make, model, chassis_code, fuel_type, production_start_year) values
  ('00000000-0000-4000-9000-0000000000e3', 'Toyota', 'Zqris', 'ZQE151', 'Petrol', 2006), ('00000000-0000-4000-9000-0000000000e4', 'Toyota', 'Zqrolla Rumion', 'ZQE151', 'Petrol', 2007);
select pg_temp.is(pg_temp.cars('ZQE1511234567', 'Toyota', 'Zqrolla', 2010) || pg_temp.cars('ZQE1511234567', 'Toyota', 'Zqrolla Rumion', 2010), 'e4', 'a family name never picks one when the code has another model');
select pg_temp.is(pg_temp.cars('ZQE1511234567', 'Toyota', 'Zqris', 2010, null, 'ELECTRIC') || pg_temp.cars('ZQE1511234567', 'Toyota', 'Zqris', 2010, null, 'GASOLINE'), 'e3', 'an electric paper is not a petrol car');

-- The codes follow the car, and a code somebody checked stays.
insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status) values ('00000000-0000-4000-9000-0000000000d6', 'full_model', 'DAAZQ5', 'Honda', 'owner_label', 'confirmed');
update public.vehicle_catalog set chassis_code = 'ZQ6' where id = '00000000-0000-4000-9000-0000000000d6';
select pg_temp.is((select string_agg(code_type || ' ' || code, ', ' order by code_type) from public.vehicle_catalog_code where vehicle_catalog_id = '00000000-0000-4000-9000-0000000000d6'), 'frame ZQ6, full_model DAAZQ5', 'a corrected chassis code');
update public.vehicle_catalog set make = 'Suzuki', full_model_code = 'zq-9 x' where id = '00000000-0000-4000-9000-0000000000d6';
select pg_temp.is((select string_agg(concat_ws(' ', code, make, serial_max, status), ', ' order by code) from public.vehicle_catalog_code where vehicle_catalog_id = '00000000-0000-4000-9000-0000000000d6'), 'DAAZQ5 Suzuki confirmed, ZQ6 Suzuki 6 confirmed, ZQ9X Suzuki needs_check', 'another maker counts digits its own way, and a label code typed later is kept');
update public.vehicle_catalog set make = 'Honda' where id = '00000000-0000-4000-9000-0000000000d6';
update public.vehicle_catalog_code set status = 'rejected' where vehicle_catalog_id = '00000000-0000-4000-9000-0000000000d6' and code_type = 'frame';
select pg_temp.is(pg_temp.cars('ZQ61000012', 'Honda', 'Zqfit', 2015), '', 'a code turned down finds nothing');
update public.vehicle_catalog set chassis_code = 'ZQ7' where id = '00000000-0000-4000-9000-0000000000d6';
update public.vehicle_catalog set chassis_code = 'ZQ6' where id = '00000000-0000-4000-9000-0000000000d6';
select pg_temp.is(pg_temp.cars('ZQ61000012', 'Honda', 'Zqfit', 2015), '', 'and stays turned down');
select pg_temp.refused($q$insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status) values ('00000000-0000-4000-9000-0000000000d6', 'frame', 'ZQ7', 'Honda', 'manual', 'confirmed')$q$, 'a frame code with no digit count');
do $$ begin if has_table_privilege('anon', 'public.vehicle_catalog_code', 'select') or has_table_privilege('authenticated', 'public.vehicle_catalog_code', 'select') then raise exception 'the codes are open'; end if; end $$;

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
    '{"make":"Daihatsu","model":"Roomy","year":2018,"plate":"1234 AB","chassis":"ZQ900A-0412207","engine":"1KR","color":"white","fuel":"Gas","fitness_ends":"2027-08-06","registration_ends":"2027-02-27"}', p_cat::uuid, 48210, ' Blue ', p_vehicle) $$;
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

-- 6b. Other costs: one for each hold and each press of Save, and they stay when the car is taken off.
insert into explorer.car_cost (user_id, vehicle_id, kind, name, paid_on, amount, hold_ask_id, sent_key) values ('00000000-0000-4000-9000-00000000000a', (select id from made), 'part', 'Zv pads', current_date, 3800, '00000000-0000-4000-9000-0000000000e1', '00000000-0000-4000-9000-0000000000e2');
do $$
declare bad text; n int := 0;
begin
  foreach bad in array array['''part'', 5, ''00000000-0000-4000-9000-0000000000e1'', null', '''part'', 5, null, ''00000000-0000-4000-9000-0000000000e2''', '''fuel'', 5, null, null', '''wash'', 0, null, null'] loop
    begin execute 'insert into explorer.car_cost (user_id, vehicle_id, paid_on, kind, amount, hold_ask_id, sent_key) select ''00000000-0000-4000-9000-00000000000a'', id, current_date, ' || bad || ' from made';
    exception when unique_violation or check_violation then n := n + 1; end;
  end loop;
  if n <> 4 then raise exception 'a wrong cost got in, only % of 4 refused', n; end if;
end $$;

-- 7. Removing wipes what the papers said, stops the car's reminders, and lets them add another.
select pg_temp.is(explorer.remove_vehicle('00000000-0000-4000-9000-00000000000b', (select id from made)), false, 'someone else removing it');
select pg_temp.is(explorer.remove_vehicle('00000000-0000-4000-9000-00000000000a', (select id from made)), true, 'removing it');
select pg_temp.is((select num_nonnulls(plate, chassis, engine_number) from explorer.user_vehicle where id = (select id from made)), 0, 'plate, chassis and engine number are gone');
select pg_temp.is((select count(*)::int from explorer.car_cost where user_id = '00000000-0000-4000-9000-00000000000a'), 1, 'what was paid stays');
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
select pg_temp.is((select count(*)::int from explorer.car_cost where user_id = '00000000-0000-4000-9000-00000000000a'), 0, 'costs go with the account');
rollback;
select 'plug vehicle checks passed' as result;
