-- Roam Plug's ID label and the papers' other details (docs/plans/plug-vehicle-verify.md §5, §6 and §8).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own people and cars. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server.
do $$ declare r record; begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('explorer', 'private') and p.proname in ('keep_label_photo', 'match_label', 'look_at_label', 'give_label', 'label_later', 'labels_to_tell', 'mark_label_told', 'ask_clearer_label', 'waiting_photo', 'waiting_cars', 'waiting_choices', 'cars_ready', 'answer_waiting', 'add_waiting_version', 'add_vehicle', 'start_paper_read', 'health', 'remove_vehicle', 'label_kind', 'flat', 'label_photo_gone', 'drop_label_photo') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
  end loop;
  if has_table_privilege('anon', 'explorer.label_photo', 'select') or has_table_privilege('authenticated', 'explorer.label_photo', 'select') then raise exception 'label photos are open'; end if;
end $$;

create function pg_temp.u(k int) returns uuid language sql as $$ select ('00000000-0000-4000-9400-0000000000' || lpad(k::text, 2, '0'))::uuid $$;
create function pg_temp.c(k int) returns uuid language sql as $$ select ('00000000-0000-4000-9500-0000000000' || lpad(k::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(k), 'zl' || k || '@local.test' from generate_series(1, 20) k;
insert into explorer.profile (user_id) select pg_temp.u(k) from generate_series(1, 20) k on conflict do nothing;
update explorer.app_setting set paper_reads_a_day = 100000;
-- Three versions of one car, one of another, and one that is sold with a 17-character VIN.
insert into public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year, catalog_trim) values
  (pg_temp.c(1), 'Toyota', 'Zqroomy', 'Z910A', '1KR-FE', 996, 'Petrol', 'CVT', '2WD', 'Hatchback', 2016, 'X'), (pg_temp.c(2), 'Toyota', 'Zqroomy', 'Z910A', '1KR-FE', 996, 'Petrol', 'CVT', '2WD', 'Hatchback', 2016, 'G'),
  (pg_temp.c(3), 'Toyota', 'Zqroomy', 'Z900A', '1KR-VET', 996, 'Petrol', 'CVT', '2WD', 'Hatchback', 2016, 'G-T'), (pg_temp.c(4), 'Zqkia', 'Zqrio', null, 'G4', 1591, 'Petrol', 'AT', 'FWD', 'Sedan', 2010, 'EX');
create function pg_temp.scan(k int, p_paper text, p_fields jsonb default '{}') returns uuid language plpgsql as $$
declare j jsonb := explorer.start_paper_read(pg_temp.u(k), p_paper); begin update explorer.paper_read set fields = p_fields where id = (j ->> 'id')::uuid; return (j ->> 'id')::uuid; end $$;
create function pg_temp.add(k int, p_chassis text, p_label jsonb default null, p_more jsonb default '{}', p_vehicle uuid default null, p_make text default 'TOYOTA', p_model text default 'ZQROOMY') returns jsonb language plpgsql as $$
declare f uuid := pg_temp.scan(k, 'fitness'); r uuid := pg_temp.scan(k, 'registration'); v_car jsonb := jsonb_build_object('make', p_make, 'model', p_model, 'year', 2018, 'plate', 'ZQ 1', 'chassis', p_chassis, 'engine', 'E', 'color', 'White', 'fuel', 'Gas', 'cc', 996) || p_more; v_found uuid;
begin
  if v_car -> 'source' ->> 'chassis' is distinct from 'typed' then select id into v_found from explorer.match_cars(p_chassis, p_make, p_model, 2018, (v_car ->> 'cc')::int, 'Gas'); end if;
  update explorer.paper_read set shown = v_found where id = r;
  return explorer.add_vehicle(pg_temp.u(k), gen_random_uuid(), f, r, v_car, v_found, 1000, null, p_vehicle, p_label); end $$;
create function pg_temp.mine(k int) returns explorer.user_vehicle language sql as $$ select * from explorer.user_vehicle where user_id = pg_temp.u(k) and removed_at is null $$;
create function pg_temp.label(p_frame text, p_code text, p_engine text default '1KR-FE', p_cc int default 996) returns jsonb language sql as $$ select jsonb_build_object('frame', p_frame, 'code', p_code, 'engine', p_engine, 'cc', p_cc, 'gearbox', 'B1', 'colour', 'W09', 'trim', 'FA10') $$;
create function pg_temp.says(k int) returns text language sql as $$ select concat_ws(' ', (pg_temp.mine(k)).label_state, coalesce((select v.catalog_trim from public.vehicle_catalog v where v.id = (pg_temp.mine(k)).catalog_variant_id), '-'), coalesce((pg_temp.mine(k)).known_by, '-')) $$;
create function pg_temp.job(p_code text) returns uuid language sql as $$ select job from explorer.waiting_cars() where label_code = p_code $$;

-- 2. What a label is, against the papers.
select pg_temp.is((select string_agg(private.label_kind(m, ch, fr, co), ' ' order by o) from (values
  (1, 'Toyota', 'M910A0412207', 'M910A-0412207', 'DBA-M910A-GBME'), (2, 'Toyota', 'ZYX101234567', 'ZYX10-1234567', 'DAA-ZYX10-AHXNB-A'), (3, 'Toyota', 'M910AO4I22O7', 'M910A-0412207', 'M910AGBME'),
  (4, 'Toyota', 'M910A0412207', 'M910A-0412999', 'DBA-M910A-GBME'), (5, 'Toyota', 'M910A0412207', 'M910A-0412208', 'DBA-M910A-GBME'), (6, 'Toyota', 'M910A0412207', '', 'DBA-M910A-GBME'),
  (7, 'Toyota', 'M910A0412207', 'M910A-0412207', ''), (8, 'Toyota', 'M910A0412207', 'M910A-0412207', 'DBA-NZE141-AEMNK'), (9, 'Honda', 'GP51234567', 'GP5-1234567', 'DAA-GP5'), (10, 'Toyota', 'ZRR801234567', 'ZRR80-1234567', 'DBA-ZRR80W'),
  (11, 'Zqkia', 'KNAZW812AB6123456', 'KNAZW812AB6123456', ''), (12, 'Zqkia', 'KNAZW812AB6123456', 'KNAZW812AB6123456', 'Optima'), (13, 'Toyota', 'JTDZW812AB6123456', 'JTDZW812AB6123456', 'ZRE172L-DEPGKC'), (14, 'Zqkia', 'KNAZW812AB6123456', 'KNAZW812AB6123456', 'KNAZW812AB6123456'),
  -- The car's own number where its model code should be, read right and read one digit wrong.
  (15, 'Toyota', 'M910A0412207', 'M910A-0412207', 'M910A-0412207'), (16, 'Toyota', 'M910A0412207', 'M910A-0412207', 'M910A-0412208'), (17, 'Zqkia', 'KNAZW812AB6123456', 'KNAZW812AB6123456', 'KNAZW812AB6123457'), (18, 'Toyota', 'M910A0412207', 'M910A-0412207', 'DBA-M910A-GBME 0412207')
  ) t(o, m, ch, fr, co)), 'full full full other_car unreadable unreadable unreadable unreadable none none none none full none unreadable unreadable none unreadable', 'what each label is');

-- 3. Do it later: the car goes in, two alerts at most, then only the row.
select pg_temp.is(pg_temp.add(1, 'Z910A0000001', '{"why":"later"}') ? 'id', true, 'added with the label for later');
select pg_temp.is(pg_temp.says(1), 'later X papers', 'the papers know the car, not the version');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now()) where user_id = pg_temp.u(1)), 0, 'not the same minute');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now() + interval '13 hours') where user_id = pg_temp.u(1)), 1, 'the next morning');
select pg_temp.is(explorer.mark_label_told((pg_temp.mine(1)).id, 0::smallint), true, 'told once'); select pg_temp.is(explorer.mark_label_told((pg_temp.mine(1)).id, 0::smallint), false, 'a second run finds it done');
select pg_temp.is(explorer.label_later(pg_temp.u(1), (pg_temp.mine(1)).id, 'later'), true, 'pressed again');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now() + interval '6 days') where user_id = pg_temp.u(1)), 0, 'nothing for a week');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now() + interval '7 days') where user_id = pg_temp.u(1)), 1, 'then once more');
select explorer.mark_label_told((pg_temp.mine(1)).id, 1::smallint); select explorer.label_later(pg_temp.u(1), (pg_temp.mine(1)).id, 'later');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now() + interval '90 days') where user_id = pg_temp.u(1)), 0, 'never a third');
select pg_temp.add(2, 'Z910A0000002', '{"why":"not_found"}');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now() + interval '90 days') where user_id = pg_temp.u(2)), 0, 'can''t find it: no alerts');
select pg_temp.is(explorer.label_later(pg_temp.u(2), (pg_temp.mine(1)).id, 'later'), false, 'someone else''s car');
select pg_temp.is(pg_temp.add(3, 'Z910A0000003') ? 'id', true, 'an older app says nothing'); select pg_temp.is(pg_temp.says(3), 'not_asked X papers', 'and its car is only not asked');

-- 4. A label we don't hold goes to Dominion, for a car we already know too. Nobody's digits or plate go with it.
select pg_temp.is(explorer.give_label(pg_temp.u(2), (pg_temp.mine(1)).id, pg_temp.label('Z910A-0000001', 'DBA-Z910A-GBME')) ->> 'answer', 'missing', 'someone else''s car');
select pg_temp.is(explorer.give_label(pg_temp.u(1), (pg_temp.mine(1)).id, pg_temp.label('Z910A-0999999', 'DBA-Z910A-GBME')) ->> 'answer', 'other_car', 'a label from another car');
select pg_temp.is(pg_temp.says(1) || coalesce((pg_temp.mine(1)).label_code, ''), 'later X papers', 'nothing of it is kept');
select pg_temp.is(explorer.give_label(pg_temp.u(1), (pg_temp.mine(1)).id, pg_temp.label('Z910A-0000001', 'DBA-Z910A-GBME')), '{"keep": true, "answer": "waiting"}'::jsonb, 'a code nobody checked');
select pg_temp.is(explorer.give_label(pg_temp.u(2), (pg_temp.mine(2)).id, pg_temp.label('Z910A-0000002', 'DBAZ910AGBME')) ->> 'answer', 'waiting', 'the same code without dashes');
select pg_temp.is((select concat_ws(' ', make, starts_with, cc, label_code, label_engine, label_gearbox, label_colour, label_trim, waiting, has_photo) from explorer.waiting_cars() where label_code is not null), 'TOYOTA Z910A 996 DBA-Z910A-GBME 1KR-FE B1 W09 FA10 2 f', 'one question, two people');
select pg_temp.is((select count(*)::int from public.catalog_research_job where origin = 'plug' and group_key ~ '000000|ZQ 1'), 0, 'nobody''s own digits or plate');
select pg_temp.is(pg_temp.says(1), 'waiting X papers', 'the car stays known meanwhile');
select pg_temp.is(explorer.give_label(pg_temp.u(1), (pg_temp.mine(1)).id, pg_temp.label('Z910A-0000001', 'DBA-Z910A-OTHER')), '{"keep": false, "answer": "waiting"}'::jsonb, 'sent twice: the first stands');

-- 5. The photo: one each, only while it waits, and gone for every reason.
create function pg_temp.gone(p text) returns boolean language sql as $$ select exists (select 1 from explorer.file_to_delete where path = 'explorer/label/' || p) and not exists (select 1 from explorer.label_photo where path = 'explorer/label/' || p) $$;
select pg_temp.is(explorer.keep_label_photo('explorer/label/zl1.jpg', (pg_temp.mine(1)).id) and explorer.keep_label_photo('explorer/label/zl1b.jpg', (pg_temp.mine(1)).id), true, 'kept'); select pg_temp.is(pg_temp.gone('zl1.jpg'), true, 'a newer one takes its place');
select pg_temp.is(explorer.keep_label_photo('explorer/label/zl3.jpg', (pg_temp.mine(3)).id), false, 'a car Dominion doesn''t look at');
select pg_temp.refused($q$insert into explorer.label_photo (path, vehicle_id) values ('explorer/00000000-0000-4000-9400-000000000001/x.jpg', (pg_temp.mine(1)).id)$q$, 'an address with a person in it');
select pg_temp.is(explorer.waiting_photo(pg_temp.job('DBA-Z910A-GBME')), 'explorer/label/zl1b.jpg', 'what Dominion opens');
select explorer.keep_label_photo('explorer/label/zl2.jpg', (pg_temp.mine(2)).id);
update explorer.label_photo set created_at = now() - interval '30 days' where path like '%zl2.jpg'; select explorer.clean_paper_reads(); select pg_temp.is(pg_temp.gone('zl2.jpg'), true, 'after 30 days'); select pg_temp.is(pg_temp.says(2), 'waiting X papers', 'the question stays');

-- 6. Dominion's answer: only the code is saved, both are ready, the photo goes, and the next label needs nobody.
create temp table before as select to_jsonb(v) as v from public.vehicle_catalog v where id = pg_temp.c(2);
select pg_temp.is(explorer.answer_waiting(pg_temp.job('DBA-Z910A-GBME'), pg_temp.c(3), null, '{"kind":"manual"}') ->> 'refused', 'no_fit', 'a car with another engine');
select pg_temp.is(explorer.answer_waiting(pg_temp.job('DBA-Z910A-GBME'), pg_temp.c(2), null) ->> 'refused', 'source', 'what was it checked against?');
-- Only their own label says so: kept to be checked, and nobody's car is settled by it.
select pg_temp.is(explorer.answer_waiting(pg_temp.job('DBA-Z910A-GBME'), pg_temp.c(2), null, '{"kind":"owner_label"}'), '{"left": 2, "ready": 0, "checking": true}'::jsonb, 'one label is not proof'); select pg_temp.is(pg_temp.says(1), 'waiting X papers', 'still waiting');
select pg_temp.is((select code_status from explorer.waiting_choices(pg_temp.job('DBA-Z910A-GBME')) where id = pg_temp.c(2)), 'needs_check', 'and the list says so');
-- Find another car: every word, of that make only.
select pg_temp.is((select count(*) > 0 and bool_and(make = (select make from public.vehicle_catalog where id = pg_temp.c(2))) from explorer.waiting_choices(pg_temp.job('DBA-Z910A-GBME'), (select model from public.vehicle_catalog where id = pg_temp.c(2)))), true, 'found by its name'); select pg_temp.is((select count(*) from explorer.waiting_choices(pg_temp.job('DBA-Z910A-GBME'), 'nothing like this'))::int, 0, 'no such car');
select pg_temp.is(explorer.answer_waiting(pg_temp.job('DBA-Z910A-GBME'), pg_temp.c(2), pg_temp.u(20), '{"kind":"parts_catalogue","note":"page 14"}') - 'code', '{"left": 0, "ready": 2}'::jsonb, 'it''s the G');
select pg_temp.is(pg_temp.says(1) || ', ' || pg_temp.says(2), 'confirmed G label, confirmed G label', 'both have the version');
select pg_temp.is(pg_temp.gone('zl1b.jpg'), true, 'the photo goes at the decision');
select pg_temp.is((select string_agg(concat_ws(' ', code_type, code, source_kind, source_note, status), ',') from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c(2) and code_type = 'full_model'), 'full_model DBAZ910AGBME parts_catalogue page 14 confirmed', 'where it was checked');
select pg_temp.is((select to_jsonb(v) from public.vehicle_catalog v where id = pg_temp.c(2)), (select v from before), 'nothing else about the car changed');
select pg_temp.is((select string_agg(distinct why, ',') || count(*) from explorer.cars_ready() where user_id in (pg_temp.u(1), pg_temp.u(2))), 'ready2', 'both are told');
select pg_temp.is(explorer.give_label(pg_temp.u(3), (pg_temp.mine(3)).id, pg_temp.label('Z910A-0000003', 'DBA-Z910A-GBME')), '{"keep": false, "answer": "matched"}'::jsonb, 'the next one matches by itself');
select pg_temp.is(pg_temp.says(3), 'confirmed G label', 'and has its version');
select pg_temp.refused($q$insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, source_kind, status) values (pg_temp.c(1), 'full_model', 'DBAZ910AGBME', 'TOYOTA', 'manual', 'confirmed')$q$, 'one checked code on two cars');
select pg_temp.is(explorer.match_label('Honda', 'DBA-Z910A-GBME'), null::uuid, 'another maker'); select pg_temp.is(explorer.match_label('Toyota', 'DBA-Z910A-GBME', 1329), null::uuid, 'another engine size');
select pg_temp.is(explorer.match_label('Toyota', 'DBA-Z910A-GBME', 996, '1NR-FE'), null::uuid, 'another engine');

-- 7. While adding: the label comes with the car.
create temp table r as select pg_temp.scan(4, 'label', pg_temp.label('Z910A-0000004', 'DBA-Z910A-GBME')) as a, pg_temp.scan(5, 'label', pg_temp.label('Z910A-0000005', 'DBA-Z910A-NEWX')) as b, pg_temp.scan(6, 'label', pg_temp.label('Z910A-0999999', 'DBA-Z910A-GBME')) as c;
select pg_temp.is(explorer.look_at_label('TOYOTA', 'Z910A0000004', 996, pg_temp.label('Z910A-0000004', 'DBA-Z910A-GBME')), jsonb_build_object('kind', 'full', 'car', pg_temp.c(2)), 'what it would say');
select explorer.keep_label_photo('explorer/label/zl5.jpg', null, (select b from r)), explorer.keep_label_photo('explorer/label/zl4.jpg', null, (select a from r));
select pg_temp.add(4, 'Z910A0000004', jsonb_build_object('read', (select a from r))); select pg_temp.add(5, 'Z910A0000005', jsonb_build_object('read', (select b from r))); select pg_temp.add(6, 'Z910A0000006', jsonb_build_object('read', (select c from r)));
select pg_temp.is(concat_ws(', ', pg_temp.says(4), pg_temp.says(5), pg_temp.says(6)), 'confirmed G label, waiting X papers, later X papers', 'known, waiting, and one whose papers were changed after');
select pg_temp.is((select vehicle_id from explorer.label_photo where path like '%zl5.jpg'), (pg_temp.mine(5)).id, 'its photo goes with the car'); select pg_temp.is(pg_temp.gone('zl4.jpg'), true, 'not needed any more');
select pg_temp.is((select count(*)::int from explorer.paper_read where id in (select a from r union select b from r) and (fields is not null or used_at is null)), 0, 'used scans keep nothing');
select pg_temp.is(pg_temp.add(7, 'Z910A0000007', jsonb_build_object('read', (select a from r))) ? 'id', true, 'someone else''s scan is no label'); select pg_temp.is(pg_temp.says(7), 'later X papers', 'the car still goes in');

-- 8. A typed chassis number picks nothing by itself. The label proves it.
select pg_temp.add(8, 'Z910A0000008', '{"why":"later"}', '{"source":{"chassis":"typed","plate":"read"}}');
select pg_temp.is(pg_temp.says(8), 'later - -', 'being set up'); select pg_temp.is(explorer.settle_waiting(), 0, 'the morning check leaves it');
select pg_temp.is(explorer.give_label(pg_temp.u(8), (pg_temp.mine(8)).id, pg_temp.label('Z910A-0000008', 'DBA-Z910A-ZZZZ')) ->> 'answer', 'waiting', 'a label with a new code');
select pg_temp.is(pg_temp.says(8) || ' ' || (pg_temp.mine(8)).field_source::text, 'waiting X papers {"plate": "read", "chassis": "label"}', 'but now the car is known');
select pg_temp.add(9, 'Z910A0000009', null, '{"source":{"chassis":"typed"},"cc":1100}');
select pg_temp.is(explorer.settle_waiting(), 0, 'nothing by itself');

-- 9. "Ask for a clearer photo": thrown away, asked once, and a car we know stays known.
select pg_temp.is(explorer.ask_clearer_label((select w.job_id from explorer.waiting_vehicle w where w.vehicle_id = (pg_temp.mine(9)).id and closed_at is null), null) ->> 'refused', 'no_label', 'a car with no label');
select explorer.keep_label_photo('explorer/label/zl8.jpg', (pg_temp.mine(8)).id); create temp table jc as select pg_temp.job('DBA-Z910A-ZZZZ') as id;
select pg_temp.is(explorer.ask_clearer_label((select id from jc), pg_temp.u(20)), '{"asked": 1}'::jsonb, 'asked');
select pg_temp.is(pg_temp.says(8) || coalesce((pg_temp.mine(8)).label_code, ''), 'unreadable X papers', 'the label is wiped'); select pg_temp.is(pg_temp.gone('zl8.jpg'), true, 'and its photo');
select pg_temp.is((select state from public.catalog_research_job where id = (select id from jc)), 'not_found', 'the question is closed'); select pg_temp.is((select why from explorer.cars_ready() where user_id = pg_temp.u(8)), 'clearer', 'they are told');
select pg_temp.is(explorer.ask_clearer_label((select id from jc), null) ->> 'refused', 'answered', 'asked twice');
select pg_temp.is(explorer.give_label(pg_temp.u(8), (pg_temp.mine(8)).id, pg_temp.label('Z910A-0000008', 'DBA-Z910A-GBME')) ->> 'answer', 'matched', 'the clearer one matches');
select pg_temp.is((select count(*)::int from explorer.cars_ready() where user_id = pg_temp.u(8)), 0, 'nothing more to say');

-- 10. A car we don't know: its label joins it to the label's question, and a new version answers it.
select pg_temp.add(10, 'Z930A0000010', null, '{"cc":1200}'); create temp table jp as select job_id as id from explorer.waiting_vehicle where vehicle_id = (pg_temp.mine(10)).id and closed_at is null;
select explorer.give_label(pg_temp.u(10), (pg_temp.mine(10)).id, pg_temp.label('Z930A-0000010', '5BA-Z930A-GBVE', '2KR', 1200));
select pg_temp.is((select state from public.catalog_research_job where id = (select id from jp)), 'not_found', 'the first question is closed');
create temp table nv as select explorer.add_waiting_version(pg_temp.job('5BA-Z930A-GBVE'), '{"make":"Toyota","model":"Zqroomy","chassis_code":"Z930A","from_year":2017,"cc":1200,"engine_code":"2KR","full_model_code":"TYPED-WRONG"}', null) as a;
select pg_temp.is((select a ->> 'ready' from nv), '1', 'a new version'); select pg_temp.is((select full_model_code from public.vehicle_catalog where id = (select (a ->> 'id')::uuid from nv)), '5BA-Z930A-GBVE', 'with the label''s own code');
select pg_temp.is((select string_agg(status || ' ' || source_kind, ',') from public.vehicle_catalog_code where vehicle_catalog_id = (select (a ->> 'id')::uuid from nv) and code_type = 'full_model'), 'confirmed owner_label', 'which is trusted now');
select pg_temp.is((pg_temp.mine(10)).label_state, 'confirmed', 'and they have it');

-- 11. A label with no version on it: done, never asked again, and the car is what the papers say.
select pg_temp.add(11, 'KNAZW812AB6123456', null, '{"cc":1591}', null, 'ZQKIA', 'ZQRIO');
select pg_temp.is(explorer.give_label(pg_temp.u(11), (pg_temp.mine(11)).id, pg_temp.label('KNAZW812AB6123456', '', '', null)) ->> 'answer', 'waiting', 'no version printed'); select pg_temp.is(pg_temp.says(11), 'no_code - -', 'still being set up');
select pg_temp.is(explorer.answer_waiting((select job_id from explorer.waiting_vehicle where vehicle_id = (pg_temp.mine(11)).id and closed_at is null), pg_temp.c(4), null) ->> 'ready', '1', 'Dominion says which car'); select pg_temp.is(pg_temp.says(11), 'no_code EX dominion', 'car known');

-- 12. A label code that was a mistake: hidden, and everyone it settled is checked again.
select pg_temp.is(explorer.turn_down_code((select id from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c(2) and code = 'DBAZ910AGBME'), null), 5, 'five had it');
select pg_temp.is(pg_temp.says(1), 'waiting X papers', 'back to what the papers say'); select pg_temp.is((select waiting from explorer.waiting_cars(pg_temp.job('DBA-Z910A-GBME'))), 5, 'and Dominion is asked again');
select pg_temp.is(explorer.answer_waiting(pg_temp.job('DBA-Z910A-GBME'), pg_temp.c(1), null, '{"kind":"manual"}') ->> 'ready', '5', 'it was the X'); select pg_temp.is(pg_temp.says(1), 'confirmed X label', 'put right');
select pg_temp.is(explorer.turn_down_code((select id from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c(1) and code_type = 'frame'), null) > 0, true, 'its chassis start turned down');
select pg_temp.is(pg_temp.says(1), 'confirmed X label', 'a car its label proved is not touched');
-- A joined copy's checked code speaks for the car it was joined into.
update public.vehicle_catalog set merged_into_id = pg_temp.c(2), status = 'retired', retired_at = now() where id = pg_temp.c(1);
select pg_temp.is(explorer.match_label('Toyota', 'DBA-Z910A-GBME', 996), null::uuid, 'not when it was turned down there');
delete from public.vehicle_catalog_code where vehicle_catalog_id = pg_temp.c(2) and status = 'rejected';
select pg_temp.is(explorer.match_label('Toyota', 'DBA-Z910A-GBME', 996), pg_temp.c(2), 'the kept car');

-- 13. New papers for the same car keep its label. Another chassis number is another car.
select pg_temp.is(pg_temp.add(4, 'Z910A-9999999', null, '{}', (pg_temp.mine(4)).id) ->> 'refused', 'other', 'another car''s papers');
select pg_temp.is((pg_temp.add(4, 'Z910A0000004', null, '{"plate":"NEW 1","source":{"chassis":"read","plate":"read"}}', (pg_temp.mine(4)).id) ->> 'id')::uuid, (pg_temp.mine(4)).id, 'renewed');
select pg_temp.is(concat_ws(' ', (pg_temp.mine(4)).plate, (pg_temp.mine(4)).label_state, (pg_temp.mine(4)).field_source ->> 'chassis'), 'NEW 1 confirmed label', 'the plate is new, the label stays');

-- 14. The papers' other details are kept, and wiped with the car.
select pg_temp.add(12, 'Z910A0000012', '{"why":"later"}', '{"more":{"seats":5,"body":"Station Wagon","fitness_issued":"2026-08-07","registration_issued":"2026-09-01","certificate":"C1","control":"K1","mvid":"M1","la":"L1"},"source":{"plate":"typed"}}');
select pg_temp.is((select concat_ws(' ', seats, body, fitness_issued, registration_issued, certificate_number, control_number, mvid, la_number, field_source) from explorer.user_vehicle where user_id = pg_temp.u(12)), '5 Station Wagon 2026-08-07 2026-09-01 C1 K1 M1 L1 {"plate": "typed"}', 'what was kept');
create temp table gone as select (pg_temp.mine(12)).id as id, (pg_temp.mine(5)).id as five; select explorer.remove_vehicle(pg_temp.u(12), (select id from gone)), explorer.remove_vehicle(pg_temp.u(5), (select five from gone));
select pg_temp.is((select sum(num_nonnulls(seats, body, fitness_issued, registration_issued, certificate_number, control_number, mvid, la_number, plate, chassis, engine_number, label_code, label_engine, label_gearbox, label_colour, label_trim, next_label_alert_at, known_by))::int from explorer.user_vehicle where id in (select id from gone union select five from gone)), 0, 'nothing is left');
select pg_temp.is((select count(*)::int from explorer.user_vehicle where id in (select id from gone union select five from gone) and (field_source <> '{}' or label_state <> 'not_asked')), 0, 'nor how it was given'); select pg_temp.is(pg_temp.gone('zl5.jpg'), true, 'nor the photo');
select pg_temp.is((select count(*)::int from explorer.labels_to_tell(now() + interval '90 days') where user_id = pg_temp.u(12)), 0, 'nor an alert');
-- An account that goes takes a photo that was never used with it.
create temp table lone as select pg_temp.scan(13, 'label', '{"code":"X"}') as id; select explorer.keep_label_photo('explorer/label/zl13.jpg', null, (select id from lone)); delete from explorer.profile where user_id = pg_temp.u(13);
select pg_temp.is(pg_temp.gone('zl13.jpg'), true, 'the photo goes with the account');

-- 15. Limits: 5 labels an hour and 10 a day, apart from their papers, inside the limit for everyone.
do $$ begin for n in 1..5 loop perform pg_temp.scan(14, 'label'); end loop; end $$;
select pg_temp.is(explorer.start_paper_read(pg_temp.u(14), 'label') ->> 'refused', 'hour', 'the 6th in an hour'); select pg_temp.is(explorer.start_paper_read(pg_temp.u(14), 'fitness') ? 'id', true, 'their papers still scan');
update explorer.paper_read set created_at = now() - interval '2 hours' where user_id = pg_temp.u(14); do $$ begin for n in 1..5 loop perform pg_temp.scan(14, 'label'); end loop; end $$; update explorer.paper_read set created_at = now() - interval '3 hours' where user_id = pg_temp.u(14);
select pg_temp.is(explorer.start_paper_read(pg_temp.u(14), 'label') ->> 'refused', 'day', 'the 11th in a day');
create temp table used as select count(*)::int as n from explorer.paper_read where created_at > now() - interval '24 hours';
update explorer.app_setting set paper_reads_a_day = (select n * 2 from used); select pg_temp.is(explorer.health() -> 'scans' ->> 'state', 'fine', 'half used');
update explorer.app_setting set paper_reads_a_day = (select ceil(n / 0.71) from used); select pg_temp.is(explorer.health() -> 'scans' ->> 'state', 'near', 'over 70%: warned');
update explorer.app_setting set paper_reads_a_day = (select n from used); select pg_temp.is(explorer.health() -> 'scans' ->> 'state', 'full', 'none left'); select pg_temp.is(explorer.start_paper_read(pg_temp.u(15), 'label') ->> 'refused', 'app', 'refused');

select 'plug label checks passed' as result;
rollback;
