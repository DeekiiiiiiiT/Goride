-- Fleet's waiting cars: the request, its card in Dominion and the answer (docs/plans/dominion-pending-catalog.md, step 1).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own cars. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then return; end; raise exception '%: was allowed', p_label; end $$;
create function pg_temp.send(p_car text, p_year int default 2020, p_org text default 'zq-org') returns uuid language sql as $$
  insert into public.vehicle_catalog_pending_requests (organization_id, fleet_vehicle_id, proposed_make, proposed_model, proposed_year, status, source, proposed_facts)
  values (p_org, p_car, 'Toyota', 'Zqfleet', p_year, 'pending', 'manual', '{"frame":"ZQ900A"}') returning id $$;
create function pg_temp.card(p_request uuid) returns text language sql as $$ select string_agg(state || '/' || origin || '/' || browser_check_allowed, ',') from public.catalog_research_job where pending_request_id = p_request $$;
create temp table r (k text primary key, id uuid);

-- 1. Only the server can answer.
do $$ declare f record; begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.proname in ('add_fleet_car_version', 'keep_fleet_car_card', 'fleet_car_card') loop
    if has_function_privilege('anon', f.oid, 'execute') or has_function_privilege('authenticated', f.oid, 'execute') then raise exception 'public can run %', f.proname; end if;
  end loop;
end $$;

-- 2. A request makes one card that waits for a person. It says the car, never the company or the plate.
insert into r values ('a', pg_temp.send('ZQ PLATE 1')), ('b', pg_temp.send('ZQ PLATE 2', 2020, 'zq-org-2')), ('c', pg_temp.send('ZQ PLATE 3', null));
select pg_temp.is(pg_temp.card(id), 'needs_review/fleet/false', 'card ' || k) from r;
select pg_temp.is((select count(*)::int from public.catalog_research_job j join r on r.id = j.pending_request_id where j.group_key ilike '%zq-org%' or j.group_key ilike '%plate%'), 0, 'whose car it is');
select pg_temp.is((select count(*)::int from pgmq.q_catalog_research q join public.catalog_research_job j on j.id::text = q.message ->> 'jobId' join r on r.id = j.pending_request_id), 0, 'paid research asked for');
select pg_temp.refused(format('update public.catalog_research_job set state = %L where pending_request_id = %L', s, (select id from r where k = 'a')), 'research on a waiting car: ' || s) from unnest(array['queued', 'researching', 'checking', 'browser_check']) s;
select pg_temp.refused($q$ select pg_temp.send('ZQ PLATE 1') $q$, 'two open requests for one car');
select pg_temp.refused($q$ update public.vehicle_catalog_pending_requests set proposed_facts = '[]' where organization_id = 'zq-org' $q$, 'facts that are a list');

-- 3. The card follows the request.
update public.vehicle_catalog_pending_requests set proposed_year = 2021 where id = (select id from r where k = 'c');
select pg_temp.is((select group_key like 'vehicle:Toyota:Zqfleet:2021:%' from public.catalog_research_job where pending_request_id = (select id from r where k = 'c')), true, 'new year on the card');
update public.vehicle_catalog_pending_requests set status = 'rejected' where id = (select id from r where k = 'c'); select pg_temp.is(pg_temp.card(id), 'not_found/fleet/false', 'sent back') from r where k = 'c';
update public.vehicle_catalog_pending_requests set status = 'pending' where id = (select id from r where k = 'c'); select pg_temp.is(pg_temp.card(id), 'needs_review/fleet/false', 'open again') from r where k = 'c';
create temp table gone as select id from public.catalog_research_job where pending_request_id = (select id from r where k = 'c');
delete from public.vehicle_catalog_pending_requests where id = (select id from r where k = 'c'); select pg_temp.is((select state from public.catalog_research_job where id = (select id from gone)), 'not_found', 'its request was deleted');

-- 4. New version: the car and the answer together, once.
create function pg_temp.add(p_k text, p_more jsonb default '{}') returns jsonb language sql as $$
  select public.add_fleet_car_version((select id from r where k = p_k), '{"make":"Toyota","model":"Zqfleet","chassis_code":"ZQ900A","from_year":2016,"to_year":2024,"engine_code":"1KR-FE","cc":996,"fuel":"Petrol","trim":"G"}'::jsonb || p_more, null) $$;
select pg_temp.is(pg_temp.add('a') ? 'id', true, 'added'); select pg_temp.is(pg_temp.card(id), 'added/fleet/false', 'answered') from r where k = 'a';
select pg_temp.is((select v.powertrain_status || '/' || v.status || '/' || v.vehicle_class from public.vehicle_catalog v join public.vehicle_catalog_pending_requests q on q.resolved_vehicle_catalog_id = v.id where q.id = (select id from r where k = 'a')), 'needs_check/active/car', 'the new car');
select pg_temp.is(pg_temp.add('a') ->> 'refused', 'answered', 'answered twice');
select pg_temp.is(pg_temp.add('b') ->> 'refused', 'twin', 'the same car twice'); select pg_temp.is(pg_temp.add('b', '{"make":"TOYOTA","chassis_code":"zq-900a","engine_code":"","from_year":2020,"to_year":null}') ->> 'refused', 'twin', 'the same car written another way');
select pg_temp.is(pg_temp.card(id), 'needs_review/fleet/false', 'a refused one still waits') from r where k = 'b';
select pg_temp.is(public.add_fleet_car_version(gen_random_uuid(), '{}', null) ->> 'refused', 'missing', 'no request');
select pg_temp.is(pg_temp.add('b', '{"trim":"X"}') ? 'id', true, 'another trim is another car');
rollback;
