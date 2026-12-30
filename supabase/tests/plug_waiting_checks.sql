-- Roam Plug's waiting cars: to Dominion and back (docs/plans/plug-vehicle-verify.md §7).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own people and cars. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server.
do $$ declare r record; begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('explorer', 'private') and p.proname in ('wait_for_car', 'settle_waiting', 'answer_waiting', 'add_waiting_version', 'turn_down_code', 'waiting_cars', 'waiting_choices', 'cars_ready', 'add_vehicle', 'chassis_start', 'kept_car', 'waiting_vin', 'stop_waiting', 'finish_waiting_job') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
  end loop;
  if has_table_privilege('anon', 'explorer.waiting_vehicle', 'select') or has_table_privilege('authenticated', 'explorer.waiting_vehicle', 'select') then raise exception 'who is waiting is open'; end if;
end $$;

create function pg_temp.u(k text) returns uuid language sql as $$ select ('00000000-0000-4000-9100-00000000000' || k)::uuid $$;
create function pg_temp.c(k text) returns uuid language sql as $$ select ('00000000-0000-4000-9200-00000000000' || k)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(k), 'zw' || k || '@local.test' from unnest(array['1', '2', '3', '4', '5', '6']) k;
insert into explorer.profile (user_id) select pg_temp.u(k) from unnest(array['1', '2', '3', '4', '5', '6']) k on conflict do nothing;
insert into public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year) values
  (pg_temp.c('1'), 'Honda', 'Zqwait', null, 'L15B', 1496, 'Petrol', 'CVT', '2WD', 'Hatchback', 2013), (pg_temp.c('2'), 'Honda', 'Zqwait', null, 'L13B', 1317, 'Petrol', 'CVT', '2WD', 'Hatchback', 2013),
  (pg_temp.c('3'), 'Honda', 'Zqwait', null, null, 1496, 'Petrol', null, null, null, 2030);
-- Someone adds a vehicle from their papers, the way the app does.
create function pg_temp.add(k text, p_chassis text, p_cc int, p_year int default 2015, p_cat uuid default null, p_vehicle uuid default null, p_shown uuid default null) returns jsonb language plpgsql as $$
declare f uuid := (explorer.start_paper_read(pg_temp.u(k), 'fitness') ->> 'id')::uuid; r uuid := (explorer.start_paper_read(pg_temp.u(k), 'registration') ->> 'id')::uuid;
begin update explorer.paper_read set shown = p_shown where id = r; return explorer.add_vehicle(pg_temp.u(k), gen_random_uuid(), f, r, jsonb_build_object('make', 'HONDA', 'model', 'Zqwait', 'year', p_year, 'plate', 'ZQ 1', 'chassis', p_chassis, 'engine', 'E', 'color', 'white', 'fuel', 'GAS', 'cc', p_cc), p_cat, 1000, null, p_vehicle); end $$;
create function pg_temp.mine(k text) returns explorer.user_vehicle language sql as $$ select * from explorer.user_vehicle where user_id = pg_temp.u(k) and removed_at is null $$;
create function pg_temp.job(p_cc int) returns uuid language sql as $$ select job from explorer.waiting_cars() where model = 'ZQWAIT' and cc is not distinct from p_cc $$;

-- 2. Two people with the same car share one job; another engine is another job.
select pg_temp.is(pg_temp.add('1', 'ZQ91234567', 1496) ? 'id', true, 'a car we do not know still goes in');
select pg_temp.add('2', 'ZQ9-7654321', 1496, 2018); select pg_temp.add('3', 'ZQ91234568', 1317);
select pg_temp.is((select string_agg(concat_ws(' ', make, model, starts_with, cc, fuel, from_year, to_year, waiting), ', ' order by cc) from explorer.waiting_cars() where model = 'ZQWAIT'), 'HONDA ZQWAIT ZQ9 1317 petrol 2015 2015 1, HONDA ZQWAIT ZQ9 1496 petrol 2015 2018 2', 'one job for each different car');
select pg_temp.is((select count(*)::int from public.catalog_research_job where origin = 'plug' and (group_key ~ '1234567|7654321|ZQ 1' or browser_check_allowed or state <> 'needs_review')), 0, 'nobody''s own digits or plate, and no research');
select pg_temp.is((select count(*)::int from explorer.pending_catalog_request where user_id in (pg_temp.u('1'), pg_temp.u('2'))), 0, 'the old list is not written to');
select pg_temp.refused($q$update public.catalog_research_job set state = 'queued' where origin = 'plug'$q$, 'sending one to paid research');
select pg_temp.is((select string_agg(right(id::text, 1), ',' order by id) from explorer.waiting_choices(pg_temp.job(1496)) where model = 'Zqwait'), '1,2,3', 'the cars it could be');

-- 3. An answer that doesn't fit saves nothing.
select pg_temp.is(explorer.answer_waiting(pg_temp.job(1496), pg_temp.c('2'), null) ->> 'refused', 'no_fit', 'another engine');
select pg_temp.is(explorer.answer_waiting(pg_temp.job(1496), pg_temp.c('3'), null) ->> 'refused', 'no_fit', 'a car made later');
select pg_temp.is(explorer.answer_waiting(pg_temp.job(1496), gen_random_uuid(), null) ->> 'refused', 'no_car', 'no such car');
select pg_temp.is(explorer.answer_waiting(gen_random_uuid(), pg_temp.c('1'), null) ->> 'refused', 'missing', 'no such job');
select pg_temp.is((select count(*)::int from public.vehicle_catalog_code where vehicle_catalog_id in (pg_temp.c('1'), pg_temp.c('2'), pg_temp.c('3'))), 0, 'no code was kept');

-- 4. One answer, both people ready, the other engine still waiting.
create temp table j as select pg_temp.job(1496) as id;
select pg_temp.is(explorer.answer_waiting((select id from j), pg_temp.c('1'), pg_temp.u('6')) - 'code', '{"left": 0, "ready": 2}'::jsonb, 'it''s this car');
select pg_temp.is((pg_temp.mine('1')).catalog_variant_id = pg_temp.c('1') and (pg_temp.mine('2')).catalog_variant_id = pg_temp.c('1') and (pg_temp.mine('3')).catalog_variant_id is null, true, 'both have it, the other engine does not');
select pg_temp.is((select string_agg(concat_ws(' ', code, source_kind, status, serial_min, by_rule, decided_by = pg_temp.u('6')), ',') from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c('1')), 'ZQ9 manual confirmed 7 f t', 'the code is kept, with who said so');
select pg_temp.is((select chassis_code from public.vehicle_catalog where id = pg_temp.c('1')), null::text, 'and nothing else about the car');
select pg_temp.is((select state from public.catalog_research_job where id = (select id from j)), 'added', 'the job is finished');
select pg_temp.is(explorer.answer_waiting((select id from j), pg_temp.c('1'), null) ->> 'refused', 'answered', 'answered twice');
select pg_temp.is((select string_agg(name, ',') from explorer.cars_ready() where user_id in (pg_temp.u('1'), pg_temp.u('2'), pg_temp.u('3'))), 'Honda Zqwait,Honda Zqwait', 'both are told');
update explorer.waiting_vehicle set told_at = now() where closed_why = 'ready';
select pg_temp.is((select count(*)::int from explorer.cars_ready()), 0, 'once');
select pg_temp.is((select count(*)::int from explorer.match_cars('ZQ91112223', 'Honda', 'Zqwait', 2016, 1496)), 1, 'the next person gets it straight away');

-- 5. A new version goes in with its answer, or not at all.
select pg_temp.is(explorer.add_waiting_version(pg_temp.job(1317), '{"make":"Honda","model":"Zqwait","chassis_code":"ZQ9","from_year":2020}', null) ->> 'refused', 'no_fit', 'a version made after their car');
select pg_temp.is((select count(*)::int from public.vehicle_catalog where model = 'Zqwait'), 3, 'and it was not added');
select pg_temp.is(explorer.add_waiting_version(pg_temp.job(1317), '{"make":"Honda","model":"Zqwait","chassis_code":"ZQ5","from_year":2014,"cc":1339,"fuel":"Petrol"}', null) ->> 'refused', 'code', 'a chassis code typed wrong');
create temp table n as select explorer.add_waiting_version(pg_temp.job(1317), '{"make":"Honda","model":"Zqwait","chassis_code":"ZQ9","from_year":2014,"cc":1339,"engine_code":"L13Z","fuel":"Petrol"}', null) as a;
select pg_temp.is((select a ->> 'ready' from n), '1', 'a new version');
select pg_temp.is((select powertrain_status || ' ' || source from public.vehicle_catalog where id = (select (a ->> 'id')::uuid from n)), 'needs_check pending_approve', 'its details wait to be checked');
select pg_temp.is((pg_temp.mine('3')).catalog_variant_id, (select (a ->> 'id')::uuid from n), 'and its owner has it');

-- 6. "Not my car": the one we found is never given back by itself, but Dominion can still say it is.
select pg_temp.add('4', 'ZQ91234569', 1496, p_shown => pg_temp.c('1'));
select pg_temp.is((select not_ours from explorer.waiting_cars(pg_temp.job(1496))), 1, 'they said it isn''t');
select pg_temp.is((select said_not from explorer.waiting_choices(pg_temp.job(1496)) where id = pg_temp.c('1')), true, 'Dominion sees which');
select pg_temp.is(explorer.settle_waiting(), 0, 'the morning check leaves it alone');
select pg_temp.is(explorer.answer_waiting(pg_temp.job(1496), pg_temp.c('1'), null) ->> 'ready', '1', 'Dominion says it is');

-- 7. Nobody waiting: the job is finished. Papers scanned again with another engine size move the vehicle to its new job.
select pg_temp.add('5', 'ZQ71234567', 1496); create temp table j5 as select job as id from explorer.waiting_cars() where starts_with = 'ZQ7';
select pg_temp.is(pg_temp.add('5', 'ZQ81234567', 1496, 2015, null, (pg_temp.mine('5')).id) ->> 'refused', 'other', 'papers of another car');
select pg_temp.add('5', 'ZQ7-1234567', 1200, 2015, null, (pg_temp.mine('5')).id);
select pg_temp.is((select state from public.catalog_research_job where id = (select id from j5)), 'not_found', 'nobody waits on the first any more');
select pg_temp.is((select count(*)::int from explorer.waiting_vehicle where vehicle_id = (pg_temp.mine('5')).id and closed_at is null), 1, 'waiting once');
select explorer.remove_vehicle(pg_temp.u('5'), (pg_temp.mine('5')).id);
select pg_temp.is((select count(*)::int from explorer.waiting_cars() where starts_with = 'ZQ7'), 0, 'a removed vehicle stops waiting');
select pg_temp.add('6', 'ZQ61234567', 1496); create temp table j6 as select job as id from explorer.waiting_cars() where starts_with = 'ZQ6';
delete from explorer.profile where user_id = pg_temp.u('6');
select pg_temp.is((select state from public.catalog_research_job where id = (select id from j6)), 'not_found', 'an account that is gone stops waiting');

-- 8. A code that was a mistake: hidden, and everyone it settled is checked again.
select pg_temp.is(explorer.turn_down_code((select id from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c('1') and code = 'ZQ9'), null), 3, 'three vehicles had it');
select pg_temp.is((pg_temp.mine('1')).catalog_variant_id is null and (pg_temp.mine('2')).catalog_variant_id is null, true, 'they wait again');
select pg_temp.is((select waiting || ' ' || not_ours from explorer.waiting_cars(pg_temp.job(1496))), '3 3', 'and that car is not given back by itself');
select pg_temp.is((select status from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c('1') and code = 'ZQ9'), 'rejected', 'hidden, not deleted');

-- 9. What a chassis number starts with, and never the person's own digits.
select pg_temp.is((select string_agg(private.chassis_start(m, c), ' ' order by o) from (values (1, 'Mitsubishi', 'CU2W0123456'), (2, 'Mitsubishi', 'CU2W-0123456'), (3, 'Subaru', 'GP7123456'), (4, 'Nissan', 'E12123456'), (5, 'Honda', 'ZQ91234567-'), (6, 'Honda', 'ZQ9123-4567'), (7, 'Toyota', 'm910a 0612345'), (8, 'Kia', 'KNAZW812AB6123456')) t(o, m, c)),
  'CU2W CU2W GP7 E12 ZQ9 ZQ9 M910A KNAZW812', 'the start of each');

-- 10. A 17-character VIN: Dominion says which car its first 8 are, and after that the engine size must agree.
insert into public.vehicle_catalog (id, make, model, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year) values
  (pg_temp.c('8'), 'Zq-Benz', 'Zqvin', 'G4', 1591, 'Petrol', 'AT', 'FWD', 'Sedan', 2010), (pg_temp.c('9'), 'Zq-Benz', 'Zqvin', 'G5', 1999, 'Petrol', 'AT', 'FWD', 'Sedan', 2010);
insert into explorer.user_vehicle (user_id, make, model, chassis, year, cc, fuel) values (pg_temp.u('5'), 'ZQ BENZ', 'ZQVIN', 'KNAZW812AB6123456', 2012, 1591, 'Petrol');
select explorer.wait_for_car((pg_temp.mine('5')).id);
create temp table j10 as select job as id from explorer.waiting_cars() where model = 'ZQVIN';
select pg_temp.is((select count(*)::int from explorer.waiting_choices((select id from j10))), 2, 'the maker written another way');
select pg_temp.is(explorer.answer_waiting((select id from j10), pg_temp.c('9'), null) ->> 'refused', 'no_fit', 'another engine');
select pg_temp.is(explorer.answer_waiting((select id from j10), pg_temp.c('8'), null) ->> 'ready', '1', 'a VIN is answered');
select pg_temp.is((select string_agg(coalesce((select right(id::text, 1) from explorer.match_cars(ch, 'Zq Benz', 'Zqvin', 2012, cc)), '-'), ' ' order by o) from (values (1, 'KNAZW812AB6999999', 1591), (2, 'KNAZW812AB6999999', null), (3, 'KNAZW812AB6999999', 1999), (4, 'KNAZW813AB6999999', 1591)) t(o, ch, cc)), '8 - - -', 'the next one, no engine size, another engine, another start');

-- 11. Joined cars: a refused car stays refused, and turning down a code reaches the kept car.
insert into auth.users (id, email) select ('00000000-0000-4000-9100-0000000000' || k)::uuid, 'zw' || k || '@local.test' from unnest(array['21', '22', '23']) k;
insert into explorer.profile (user_id) select ('00000000-0000-4000-9100-0000000000' || k)::uuid from unnest(array['21', '22', '23']) k on conflict do nothing;
insert into public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year, production_end_year) values
  (pg_temp.c('a'), 'Honda', 'Zqjoin', 'ZQ30', 'J1', 1496, 'Petrol', 'CVT', '2WD', 'Sedan', 2010, 2016), (pg_temp.c('b'), 'Honda', 'Zqjoin', 'ZQ30', 'J1', 1496, 'Petrol', 'CVT', '2WD', 'Sedan', 2012, 2020);
insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status, serial_min, serial_max) values (pg_temp.c('b'), 'frame', 'ZQ31', 'Honda', 'manual', 'confirmed', 7, 7);
insert into explorer.user_vehicle (id, user_id, make, model, chassis, year, cc, fuel, catalog_variant_id) values
  ('00000000-0000-4000-9300-000000000021', '00000000-0000-4000-9100-000000000021', 'Honda', 'Zqjoin', 'ZQ311234567', 2015, 1496, 'Petrol', pg_temp.c('b')),
  ('00000000-0000-4000-9300-000000000022', '00000000-0000-4000-9100-000000000022', 'Honda', 'Zqjoin', 'ZQ301234567', 2015, 1496, 'Petrol', null);
select explorer.wait_for_car('00000000-0000-4000-9300-000000000022', pg_temp.c('b'));
-- What joining does to them (public.catalog_join_cars).
update public.vehicle_catalog set merged_into_id = pg_temp.c('a'), status = 'retired', retired_at = now() where id = pg_temp.c('b');
update explorer.user_vehicle set catalog_variant_id = pg_temp.c('a') where catalog_variant_id = pg_temp.c('b');
select explorer.settle_waiting();
select pg_temp.is((select catalog_variant_id from explorer.user_vehicle where id = '00000000-0000-4000-9300-000000000022'), null::uuid, 'the car they refused, under its new name');
select pg_temp.is(explorer.turn_down_code((select id from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c('b') and code = 'ZQ31'), null), 1, 'the vehicle that moved with the join');
select pg_temp.is((select catalog_variant_id from explorer.user_vehicle where id = '00000000-0000-4000-9300-000000000021'), null::uuid, 'and it waits again');

-- 12. Answered between looking and adding: they never said no, so it's theirs straight away.
select pg_temp.is((select count(*)::int from explorer.match_cars('ZQ301112223', 'Honda', 'Zqjoin', 2015, 1496)), 1, 'there is one now');
update explorer.user_vehicle set removed_at = now() where user_id in (pg_temp.u('4'), pg_temp.u('5'));
insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status, serial_min, serial_max) values (pg_temp.c('1'), 'frame', 'ZQ32', 'Honda', 'manual', 'confirmed', 7, 7);
select pg_temp.add('4', 'ZQ321234569', 1496); select pg_temp.add('5', 'ZQ321234561', 1496, p_shown => pg_temp.c('1'));
select pg_temp.is(((pg_temp.mine('4')).catalog_variant_id = pg_temp.c('1'))::text || coalesce((pg_temp.mine('5')).catalog_variant_id::text, ' waits'), 'true waits', 'never shown gets it, said no does not');

select 'plug waiting checks passed' as result;
rollback;
