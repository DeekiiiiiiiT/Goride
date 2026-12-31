-- One job per car: which cars have one, its steps, what a person can close and take back (docs/plans/dominion-pending-catalog.md, step 2).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own cars. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('c4a90000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.steps(n int) returns text language sql as $$
  select concat_ws(' ', s ->> 'car', s ->> 'manual', s ->> 'schedule', s ->> 'page', s ->> 'parts') from (select public.car_job(pg_temp.u(n)) -> 'steps' as s) x $$;
create function pg_temp.next(n int) returns text language sql as $$ select public.car_job(pg_temp.u(n)) ->> 'next' $$;
create function pg_temp.part(n int, p text) returns text language sql as $$ select x ->> 'state' from jsonb_array_elements(public.car_job(pg_temp.u(n)) -> 'parts') x where x ->> 'code' = p $$;
create function pg_temp.listed(n int, p_list text) returns bigint language sql as $$ select count(*) from jsonb_array_elements(public.car_jobs(p_list) -> 'items') x where x ->> 'id' = pg_temp.u(n)::text $$;

-- The part types this copy may lack.
insert into public.maintenance_service_categories (id, code, name, kind, icon_key, sort_order) values (pg_temp.u(1), 'cj-area', 'Car jobs', 'system', 'wrench', 990);
insert into public.maintenance_service_categories (id, code, name, kind, op_code, parent_id, icon_key, sort_order, is_part, part_type_status, position_scheme)
select pg_temp.u(10 + k.sort_order), 'cj-' || lower(k.op_code), k.label, 'component', k.op_code, pg_temp.u(1), 'wrench', 991, true, 'active', 'none'
from public.key_part k where not exists (select 1 from public.maintenance_service_categories c where c.op_code = k.op_code);
create function pg_temp.kind_of(p text) returns uuid language sql stable as $$ select id from public.maintenance_service_categories where op_code = p order by id limit 1 $$;
insert into public.vehicle_platform (id, code, label) values (pg_temp.u(2), 'CJ-1', 'Car jobs one'), (pg_temp.u(3), 'CJ-2', 'Car jobs two'), (pg_temp.u(4), 'CJ-3', 'Car jobs three');

-- 201 petrol, 202 hybrid, 203 electric, 204 motorbike, 205 we don't know, 206 petrol nobody has, 207 a copy of 206, 208 diesel.
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, production_start_month, production_end_year, production_end_month, platform_id, powertrain, fuel, market, vehicle_class, powertrain_status) values
  (pg_temp.u(201), 'Zqmake', 'Petrol', 'ZQ1', 2016, 11, 2020, 8, pg_temp.u(2), 'ice', 'petrol', 'JP', 'car', 'confirmed'), (pg_temp.u(202), 'Zqmake', 'Hybrid', 'ZQ2', 2016, 12, 2019, 9, pg_temp.u(3), 'hev', 'petrol', 'JP', 'car', 'confirmed'),
  (pg_temp.u(203), 'Zqmake', 'Electric', 'ZQ3', 2018, 1, 2020, 12, null, 'bev', 'electric', 'JP', 'car', 'confirmed'), (pg_temp.u(204), 'Zqmake', 'Bike', 'ZQ4', 2018, 1, 2020, 12, null, 'ice', 'petrol', 'JP', 'motorcycle', 'confirmed'),
  (pg_temp.u(205), 'Zqmake', 'Unknown', 'ZQ5', 2018, 1, 2020, 12, null, null, null, 'JP', 'car', 'needs_check'), (pg_temp.u(206), 'Zqmake', 'Nobody', 'ZQ6', 2018, 1, 2020, 12, null, 'ice', 'petrol', 'JP', 'car', 'confirmed'),
  (pg_temp.u(207), 'Zqmake', 'Nobody', 'ZQ6', 2017, 1, 2020, 12, null, 'ice', 'petrol', 'JP', 'car', 'confirmed'), (pg_temp.u(208), 'Zqmake', 'Diesel', 'ZQ8', 2018, 1, 2020, 12, null, 'ice', 'diesel', 'JP', 'car', 'confirmed');
insert into fleet.vehicles (id, legacy_kv_id, organization_id, vehicle_catalog_id, status, created_at)
select 'zq-' || v.k, 'zq-' || v.k, 'zq-company-' || v.k, pg_temp.u(v.n)::text, v.s, now() - interval '1 day' * v.k
from (values (1, 201, 'Active'), (2, 201, 'Inactive'), (3, 202, 'Active'), (4, 203, 'Active'), (5, 204, 'Active'), (6, 205, 'Active'), (7, 206, 'Sold')) v(k, n, s);
insert into auth.users (id, email) values (pg_temp.u(9), 'car-jobs@local.test'); insert into explorer.profile (user_id) values (pg_temp.u(9)) on conflict do nothing;
insert into explorer.user_vehicle (user_id, catalog_variant_id) values (pg_temp.u(9), pg_temp.u(202));

-- Two copies can't be added, but a correction can make them.
update public.vehicle_catalog set production_start_year = 2018, front_tire_size = '205/60R16' where id = pg_temp.u(207);

-- 1. Only the server asks.
do $$ declare f record; t text; begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
    and (p.proname like 'car\_job%' or p.proname in ('start_car_job', 'close_car_job_gap', 'open_car_job_gap', 'set_part_not_on_car', 'unset_part_not_on_car', 'move_car_job', 'give_back_car_job', 'key_part_kind', 'car_part_state', 'car_build', 'month_pairs')) loop
    if has_function_privilege('anon', f.oid, 'execute') or has_function_privilege('authenticated', f.oid, 'execute') then raise exception 'public can run %', f.proname; end if;
  end loop;
  foreach t in array array['key_part', 'car_job', 'car_job_gap', 'book_search_words'] loop
    if has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'select') then raise exception 'public can read %', t; end if;
  end loop;
end $$;

-- 2. One card a car, however many have it. A car taken out of the fleet has none.
select pg_temp.is(pg_temp.listed(201, 'needs'), 1::bigint, 'two of one car'); select pg_temp.is(pg_temp.listed(202, 'needs'), 1::bigint, 'one in each app');
select pg_temp.is(pg_temp.listed(206, 'needs'), 0::bigint, 'sold'); select pg_temp.is(public.car_job(pg_temp.u(206)) ->> 'job', 'false', 'a car with no job can be looked at');
select pg_temp.is(public.car_jobs('needs')::text ~ 'zq-company|zq-1|user_id|organization', false, 'whose car it is'); select pg_temp.is(public.car_job(pg_temp.u(201))::text ~ 'zq-company|zq-1|user_id|organization', false, 'whose car it is, in full');
select pg_temp.is(public.car_jobs_waiting(), ((public.car_jobs('needs') ->> 'needs')::int + (public.car_jobs('needs') ->> 'other')::int), 'one count');
select pg_temp.is(jsonb_array_length(public.car_jobs('needs', 'zqmake pet') -> 'items'), 1, 'search'); select pg_temp.is(jsonb_array_length(public.car_jobs('needs', 'zq2') -> 'items'), 1, 'search by frame'); select pg_temp.is(jsonb_array_length(public.car_jobs('needs', '100%_') -> 'items'), 0, 'search with odd signs');

-- 3. Each kind asks for its own parts.
create function pg_temp.codes(n int) returns text language sql as $$ select string_agg(x ->> 'code', ' ') from jsonb_array_elements(public.car_job(pg_temp.u(n)) -> 'parts') x $$;
select pg_temp.is(pg_temp.codes(201), 'ENG-OIL FILT-OF FILT-AIR HVAC-CABIN ENG-SPARK BELT-SERP ENG-THERM BRK-PADS BRK-ROTOR SUS-SHOCK LGT-WIPER', 'petrol'); select pg_temp.is(pg_temp.codes(202) ~ 'BELT', false, 'a hybrid has no drive belt');
select pg_temp.is(pg_temp.codes(203), 'HVAC-CABIN BRK-PADS BRK-ROTOR SUS-SHOCK LGT-WIPER', 'electric'); select pg_temp.is(pg_temp.codes(204), 'ENG-OIL FILT-OF FILT-AIR ENG-SPARK BRK-PADS', 'motorbike');
select pg_temp.is(pg_temp.codes(208) ~ 'FILT-FUELFILT EXH-GLOW' and pg_temp.codes(208) !~ 'SPARK', true, 'diesel'); select pg_temp.is(pg_temp.next(205), 'kind', 'ask what it runs on first'); select pg_temp.is(pg_temp.codes(205), null, 'and no parts till then');

-- 4. Books. A manual or schedule ticks only when the books together cover the whole build.
create function pg_temp.book(n int, p_type text, p_model text, p_from int, p_fm int, p_to int, p_tm int, p_status text default 'checked') returns void language sql as $$
  insert into public.maintenance_manual (id, platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages, status, doc_type, make, model, models, year_from, month_from, year_to, month_to)
  values (pg_temp.u(n), case when p_model = 'Hybrid' then pg_temp.u(3) else pg_temp.u(2) end, 'JP', 'Book ' || n, 'cj/' || n, lpad(to_hex(n), 64, '0'), 10, 1, 10, (select array_agg(i) from generate_series(1, 10) i), p_status, p_type, 'Zqmake', p_model, array[p_model], p_from, p_fm, p_to, p_tm) $$;
create function pg_temp.rule(p_book int, p_part text, p_platform int, p_status text default 'active') returns void language sql as $$
  insert into public.maintenance_task_templates (task_name, template_scope, platform_id, component_id, manual_id, evidence_page, evidence_url, source_type, interval_km, status, confidence)
  values ('Change ' || p_part || ' ' || p_book, 'platform', pg_temp.u(p_platform), pg_temp.kind_of(p_part), pg_temp.u(p_book), 1, 'https://example.com/b', 'maker_manual', 10000, p_status, 'confirmed') $$;
select pg_temp.is(pg_temp.steps(201), 'done open open open open', 'nothing yet'); select pg_temp.is(pg_temp.next(201), 'manual', 'manual first');
select pg_temp.book(301, 'owners_manual', 'Petrol', 2016, 11, 2017, 12);
select pg_temp.is(pg_temp.steps(201), 'done open open open open', 'half a manual'); select pg_temp.is(public.car_job(pg_temp.u(201)) #> '{manual,missing}', jsonb_build_array(jsonb_build_array(2018 * 12 + 1, 2020 * 12 + 8)), 'the years it still needs');
select pg_temp.book(302, 'owners_manual', 'Petrol', 2018, 1, null, null);
select pg_temp.is(pg_temp.steps(201), 'done done open open open', 'two halves'); select pg_temp.is(pg_temp.next(201), 'schedule', 'then the schedule');
select pg_temp.book(303, 'schedule', 'Petrol', 2020, 9, null, null); select pg_temp.rule(303, 'ENG-OIL', 2); select pg_temp.rule(303, 'FILT-OF', 2);
select pg_temp.is(pg_temp.steps(201), 'done done open open open', 'a schedule for later cars'); select pg_temp.is(public.car_job_book(pg_temp.u(201), pg_temp.u(303)) ->> 'why' is not null, true, 'and why'); select pg_temp.is((public.car_job_book(pg_temp.u(201), pg_temp.u(303)) ->> 'from')::int, 2020 * 12 + 9, 'what it covers');
update public.maintenance_manual set status = 'rejected', reject_reason = 'another test book' where id = pg_temp.u(303); update public.maintenance_task_templates set status = 'retired', archived_at = now() where manual_id = pg_temp.u(303);
select pg_temp.book(304, 'schedule', 'Petrol', 2016, 11, 2020, 8); select pg_temp.rule(304, 'FILT-OF', 2); select pg_temp.is(pg_temp.steps(201), 'done done open open open', 'one rule');
select pg_temp.rule(304, 'FILT-AIR', 2); select pg_temp.is(pg_temp.steps(201), 'done done open open open', 'two rules, no engine oil');
select pg_temp.rule(304, 'ENG-OIL', 2, 'needs_checking'); select pg_temp.is(pg_temp.steps(201), 'done done open open open', 'oil still to check'); select pg_temp.is((select x ->> 'toCheck' from jsonb_array_elements(public.car_job(pg_temp.u(201)) -> 'books') x where x ->> 'id' = pg_temp.u(304)::text), '1', 'and it says so');
update public.maintenance_task_templates set status = 'active' where manual_id = pg_temp.u(304); select pg_temp.is(pg_temp.steps(201), 'done done done open open', 'a schedule that covers it'); select pg_temp.is(pg_temp.next(201), 'page', 'then the page');
-- One book with both inside ticks both, and one that isn't read yet ticks nothing.
select pg_temp.book(305, 'owners_manual', 'Hybrid', 2016, 12, 2019, 9, 'waiting_check'); select pg_temp.rule(305, 'ENG-OIL', 3); select pg_temp.rule(305, 'FILT-OF', 3); select pg_temp.is(pg_temp.steps(202), 'done open open open open', 'not checked yet');
update public.maintenance_manual set status = 'checked' where id = pg_temp.u(305); select pg_temp.is(pg_temp.steps(202), 'done done done open open', 'both in one book');
update public.maintenance_manual set status = 'rejected', reject_reason = 'wrong book for the car' where id = pg_temp.u(305); update public.maintenance_task_templates set status = 'retired', archived_at = now() where manual_id = pg_temp.u(305); select pg_temp.is(pg_temp.steps(202), 'done open open open open', 'taken away');
-- Electric: two rules are enough, no engine oil.
select pg_temp.book(306, 'owners_manual', 'Electric', 2018, 1, 2020, 12); update public.vehicle_catalog set platform_id = pg_temp.u(4) where id = pg_temp.u(203); select pg_temp.rule(306, 'HVAC-CABIN', 4); select pg_temp.rule(306, 'LGT-WIPER', 4);
select pg_temp.is(pg_temp.steps(203), 'done done done open open', 'electric');

-- 5. A main page.
insert into public.car_catalogue_page (id, vehicle_catalog_id, site, grade, source_url, fingerprint, exact_frame, uploaded_by) values (pg_temp.u(401), pg_temp.u(201), 'amayama.com', 'ZQ1-A', 'https://example.com/p', 'cj', true, pg_temp.u(9));
select pg_temp.is(pg_temp.steps(201), 'done done done done open', 'page'); select pg_temp.is(pg_temp.next(201), 'parts', 'then the parts');

-- 6. Parts: a confirmed number, a question, one to check, not on this car.
insert into public.part_category (id, slug, label) values (pg_temp.u(30), 'cj', 'Car jobs');
insert into public.part_interchange_group (id, code, fit_scope) values (pg_temp.u(41), 'CJ-G1', 'body'), (pg_temp.u(42), 'CJ-G2', 'body');
insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind, interchange_group_id, maintenance_component_id, catalog_decision, evidence_url) values
  (pg_temp.u(51), pg_temp.u(30), 'Oil filter', 'CJ-OILF', 'Toyota', 'oem', pg_temp.u(41), pg_temp.kind_of('FILT-OF'), 'confirmed', 'https://example.com/a'), (pg_temp.u(52), pg_temp.u(30), 'Pads', 'CJ-PADS', 'Toyota', 'oem', pg_temp.u(42), pg_temp.kind_of('BRK-PADS'), 'pending', 'https://example.com/b');
insert into public.part_listing (interchange_group_id, vehicle_catalog_id, evidence_url, trust) values (pg_temp.u(41), pg_temp.u(201), 'https://example.com/l', 'confirmed'), (pg_temp.u(42), pg_temp.u(201), 'https://example.com/l', 'needs_checking');
select pg_temp.is(pg_temp.part(201, 'FILT-OF'), 'ready', 'the tile is ready at once'); select pg_temp.is(pg_temp.part(201, 'BRK-PADS'), 'checking', 'to check'); select pg_temp.is(pg_temp.part(201, 'FILT-AIR'), 'missing', 'missing');
insert into public.catalog_research_job (job_type, group_key, vehicle_catalog_id, maintenance_component_id, state, origin) values ('part', 'cj:1', pg_temp.u(201), pg_temp.kind_of('BRK-PADS'), 'needs_review', 'owner_fill');
select pg_temp.is(pg_temp.part(201, 'BRK-PADS'), 'question', 'a question'); select pg_temp.is(pg_temp.next(201), 'answer', 'answer first');
insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, evidence_url) values ('engine_oil_grade', 'variant', pg_temp.u(201), '0W-20', 'confirmed', 'https://example.com/s'); select pg_temp.is(pg_temp.part(201, 'ENG-OIL'), 'missing', 'a grade is half of it');
insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, evidence_url) values ('engine_oil_capacity_with_filter_l', 'variant', pg_temp.u(201), '3.1', 'confirmed', 'https://example.com/s'); select pg_temp.is(pg_temp.part(201, 'ENG-OIL'), 'ready', 'grade and amount');
select pg_temp.is(public.set_part_not_on_car(pg_temp.u(201), 'FILT-OF', 'Checked', null) ->> 'refused', 'listed', 'a confirmed part is listed'); select pg_temp.is(public.set_part_not_on_car(pg_temp.u(201), 'HVAC-CABIN', ' ', null) ->> 'refused', 'reason', 'no reason');
select pg_temp.is(public.set_part_not_on_car(pg_temp.u(201), 'ENG-OIL', 'x', null) ->> 'refused', 'what', 'engine oil'); select pg_temp.is(public.set_part_not_on_car(pg_temp.u(202), 'BELT-SERP', 'x', null) ->> 'refused', 'what', 'a part it never had'); select pg_temp.is(public.set_part_not_on_car(gen_random_uuid(), 'HVAC-CABIN', 'x', null) ->> 'refused', 'no_car', 'no car');
select pg_temp.is(public.set_part_not_on_car(pg_temp.u(201), 'HVAC-CABIN', 'Checked the car', null) ->> 'ok', 'true', 'not on it'); select pg_temp.is(pg_temp.part(201, 'HVAC-CABIN'), 'not_on_car', 'and it says so');
select pg_temp.is(public.unset_part_not_on_car(pg_temp.u(201), 'HVAC-CABIN', false, null) ->> 'ok', 'true', 'back'); select pg_temp.is(pg_temp.part(201, 'HVAC-CABIN'), 'missing', 'it is back');
insert into public.catalog_component_applicability (scope, platform_id, component_id, applicable, reason) values ('platform', pg_temp.u(2), pg_temp.kind_of('HVAC-CABIN'), false, 'whole body');
select pg_temp.is(public.unset_part_not_on_car(pg_temp.u(201), 'HVAC-CABIN', false, null) ->> 'refused', 'wider', 'set for every car of the body'); select pg_temp.is(public.unset_part_not_on_car(pg_temp.u(201), 'HVAC-CABIN', true, null) ->> 'ok', 'true', 'taken back for all of them'); select pg_temp.is(pg_temp.part(201, 'HVAC-CABIN'), 'missing', 'back for all');

-- 7. I can't find it, and what opens it again.
select pg_temp.is(public.close_car_job_gap(pg_temp.u(201), 'manual', null) ->> 'refused', 'have', 'it is on file'); select pg_temp.is(public.close_car_job_gap(pg_temp.u(201), 'BRK-PADS', null) ->> 'refused', 'answer', 'it only needs an answer'); select pg_temp.is(public.close_car_job_gap(pg_temp.u(201), 'nonsense', null) ->> 'refused', 'what', 'not a thing');
select public.close_car_job_gap(pg_temp.u(203), w, null) from unnest(array['main_page', 'HVAC-CABIN', 'BRK-PADS', 'BRK-ROTOR', 'SUS-SHOCK', 'LGT-WIPER']) w;
select pg_temp.is(pg_temp.steps(203), 'done done done closed closed', 'an electric car with gaps'); select pg_temp.is(pg_temp.listed(203, 'needs'), 0::bigint, 'off the list'); select pg_temp.is(pg_temp.listed(203, 'history'), 1::bigint, 'in History');
select public.open_car_job_gap(pg_temp.u(203), 'LGT-WIPER', null); select pg_temp.is(pg_temp.listed(203, 'needs'), 1::bigint, 'undo'); select public.close_car_job_gap(pg_temp.u(203), 'LGT-WIPER', null);
insert into public.car_catalogue_page (vehicle_catalog_id, site, grade, source_url, fingerprint, exact_frame, uploaded_by) values (pg_temp.u(203), 'amayama.com', 'ZQ3-A', 'https://example.com/q', 'cj', true, pg_temp.u(9));
select pg_temp.is(pg_temp.steps(203), 'done done done done open', 'a new page opens the parts nobody could find');
select public.close_car_job_gap(pg_temp.u(202), 'schedule', null); select pg_temp.is(pg_temp.steps(202), 'done open closed open open', 'no schedule to be found');
select pg_temp.book(307, 'schedule', 'Hybrid', 2016, 12, 2017, 12); select pg_temp.rule(307, 'ENG-OIL', 3); select pg_temp.rule(307, 'FILT-OF', 3);
select pg_temp.is(pg_temp.steps(202), 'done open open open open', 'half of one turns up, so look again');
-- An electric car can be Ready.
insert into public.part_interchange_group (id, code, fit_scope) select pg_temp.u(500 + k.sort_order), 'CJ-E' || k.sort_order, 'body' from public.key_part k where 'electric' = any (k.kinds);
insert into public.part_master (category_id, name, oem_part_number, manufacturer, part_kind, interchange_group_id, maintenance_component_id, catalog_decision, evidence_url) select pg_temp.u(30), k.label, 'CJ-E' || k.sort_order, 'Nissan', 'oem', pg_temp.u(500 + k.sort_order), pg_temp.kind_of(k.op_code), 'confirmed', 'https://example.com/e' from public.key_part k where 'electric' = any (k.kinds);
insert into public.part_listing (interchange_group_id, vehicle_catalog_id, evidence_url, trust) select pg_temp.u(500 + k.sort_order), pg_temp.u(203), 'https://example.com/l', 'confirmed' from public.key_part k where 'electric' = any (k.kinds);
select pg_temp.is(pg_temp.steps(203), 'done done done done done', 'ready'); select pg_temp.is(pg_temp.next(203), null, 'nothing left');

-- 8. A car the owner starts, and joining two copies of it.
select pg_temp.is(public.start_car_job(pg_temp.u(207), null) ->> 'already', 'false', 'started'); select pg_temp.is(public.start_car_job(pg_temp.u(207), null) ->> 'already', 'true', 'twice adds nothing'); select pg_temp.is(public.start_car_job(gen_random_uuid(), null) ->> 'refused', 'no_car', 'no such car');
select pg_temp.is(pg_temp.listed(207, 'needs'), 1::bigint, 'it has a card'); select public.close_car_job_gap(pg_temp.u(207), 'manual', null); select public.close_car_job_gap(pg_temp.u(206), 'manual', null); select public.close_car_job_gap(pg_temp.u(207), 'schedule', null); select public.set_part_not_on_car(pg_temp.u(207), 'HVAC-CABIN', 'Checked the car', null);
create temp table before_join as select closed_at from public.car_job_gap where vehicle_catalog_id = pg_temp.u(206) and what = 'manual';
select public.catalog_join_cars(pg_temp.u(206), pg_temp.u(207), null);
select pg_temp.is((select count(*) from public.car_job where vehicle_catalog_id = pg_temp.u(206)), 1::bigint, 'the job moved'); select pg_temp.is((select string_agg(what, ' ' order by what) from public.car_job_gap where vehicle_catalog_id = pg_temp.u(206)), 'manual schedule', 'gaps moved'); select pg_temp.is(pg_temp.part(206, 'HVAC-CABIN'), 'not_on_car', 'the mark moved'); select pg_temp.is(public.car_job(pg_temp.u(207)) ->> 'movedTo', pg_temp.u(206)::text, 'an old link finds it');
select public.catalog_unjoin_car(pg_temp.u(207), null);
select pg_temp.is((select count(*) from public.car_job where vehicle_catalog_id = pg_temp.u(207)), 1::bigint, 'the job went back'); select pg_temp.is((select string_agg(vehicle_catalog_id::text || what, ' ' order by vehicle_catalog_id, what) from public.car_job_gap where vehicle_catalog_id in (pg_temp.u(206), pg_temp.u(207))), concat_ws(' ', pg_temp.u(206) || 'manual', pg_temp.u(207) || 'manual', pg_temp.u(207) || 'schedule'), 'gaps went back'); select pg_temp.is(pg_temp.part(206, 'HVAC-CABIN'), 'missing', 'the mark went back');

-- 9. Waiting cars come first, with no company or plate.
insert into public.vehicle_catalog_pending_requests (organization_id, fleet_vehicle_id, proposed_make, proposed_model, proposed_year, status, source, proposed_facts) values ('zq-org', 'ZQ PLATE', 'Zqmake', 'Waiting', 2020, 'pending', 'manual', '{"frame":"ZQ9"}');
select pg_temp.is((select x ->> 'app' from jsonb_array_elements(public.car_jobs('needs') -> 'items') with ordinality t(x, n) order by n limit 1) in ('fleet', 'plug'), true, 'waiting first'); select pg_temp.is(public.car_jobs('needs')::text ~* 'zq-org|zq plate', false, 'whose it is');
-- A question about a car nobody has is counted apart.
create temp table other as select (public.car_jobs('needs') ->> 'other')::int as n;
insert into public.catalog_research_job (job_type, group_key, vehicle_catalog_id, maintenance_component_id, state, origin) values ('part', 'cj:2', pg_temp.u(208), pg_temp.kind_of('BRK-PADS'), 'needs_review', 'owner_fill');
select pg_temp.is((public.car_jobs('needs') ->> 'other')::int, (select n + 1 from other), 'other questions');

-- 10. The kept counts agree with the live ones, and 200 cars answer in under two seconds.
select public.refresh_variant_parts_readiness_if_dirty();
select pg_temp.is((select components_ready || '/' || components_needed from public.variant_parts_readiness where variant_id = pg_temp.u(203)), '5/5', 'the ring');
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, production_end_year, platform_id, powertrain, fuel, market, powertrain_status) select pg_temp.u(1000 + n), 'Zqmake', case when n % 2 = 0 then 'Petrol' else 'Many ' || n end, 'ZM' || n, 2016, 2020, pg_temp.u(2), 'ice', 'petrol', 'JP', 'confirmed' from generate_series(1, 200) n;
insert into public.car_job (vehicle_catalog_id) select pg_temp.u(1000 + n) from generate_series(1, 200) n;
insert into public.maintenance_manual (platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages, status, doc_type, make, model, models, year_from, year_to)
select pg_temp.u(2), 'JP', 'Many ' || n, 'cj/m' || n, lpad(to_hex(100000 + n), 64, '0'), 10, 1, 10, array[1,2,3,4,5,6,7,8,9,10], 'checked', 'owners_manual', 'Zqmake', 'Other ' || n, array['Other ' || n], 2016, 2020 from generate_series(1, 600) n;
select public.refresh_variant_parts_readiness_if_dirty();
analyze public.vehicle_catalog; analyze public.maintenance_manual; analyze public.car_job; analyze public.variant_parts_readiness;
do $$ declare t timestamptz := clock_timestamp(); v int; begin
  perform public.car_jobs('needs'); v := extract(milliseconds from clock_timestamp() - t); raise notice '200 cars: % ms', v;
  if clock_timestamp() - t > interval '2 seconds' then raise exception '200 cars took % ms', v; end if;
  t := clock_timestamp(); perform public.car_job(pg_temp.u(201)); raise notice 'one car: % ms', extract(milliseconds from clock_timestamp() - t)::int;
end $$;
rollback;
