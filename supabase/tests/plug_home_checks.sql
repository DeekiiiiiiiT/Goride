-- Roam Plug: each person's own Home, and the getting-started counts (docs/plans/plug-home-and-signup.md §6).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_state text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then if sqlstate <> p_state then raise exception '%: wrong refusal % %', p_label, sqlstate, sqlerrm; end if; return; end;
  raise exception '%: was allowed', p_label;
end $$;
create function pg_temp.home(p_ids text[], p_at numeric) returns jsonb language sql as $$ select jsonb_build_object('started', 'foot', 'ids', to_jsonb(p_ids), 'trip', true, 'car', false, 'changed', true, 'at', p_at) $$;

-- 1. Doors
do $$ declare r record; who text; begin
  foreach who in array array['anon', 'authenticated'] loop
    if has_table_privilege(who, 'explorer.use_count', 'select, insert, update, delete') then raise exception '% can touch the counts', who; end if;
    for r in select oid, proname from pg_proc where pronamespace = 'explorer'::regnamespace and proname in ('home_ok', 'save_home', 'count_use', 'tidy_use_counts') loop
      if has_function_privilege(who, r.oid, 'execute') then raise exception '% can run %', who, r.proname; end if;
    end loop;
  end loop;
  if has_table_privilege('service_role', 'explorer.use_count', 'insert, update, delete') then raise exception 'the server can write counts by hand'; end if;
  if not (select relrowsecurity from pg_class where oid = 'explorer.use_count'::regclass) then raise exception 'the counts have no row security'; end if;
end $$;

-- 2. A Home
insert into auth.users (instance_id, id, aud, role, email) values ('00000000-0000-0000-0000-000000000000', '51070000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'plug-home-check@local.test');
insert into explorer.profile (user_id) values ('51070000-0000-4000-8000-000000000001') on conflict do nothing;
select pg_temp.is(explorer.save_home('51070000-0000-4000-8000-000000000001', pg_temp.home(array['taxi', 'atm'], 1000)) -> 'ids', '["taxi", "atm"]'::jsonb, 'saved');
select pg_temp.is(explorer.save_home('51070000-0000-4000-8000-000000000001', pg_temp.home(array['food'], 900)) -> 'ids', '["taxi", "atm"]'::jsonb, 'an older one is ignored');
select pg_temp.is(explorer.save_home('51070000-0000-4000-8000-000000000001', pg_temp.home(array['food'], 1001) || '{"note": "x"}') ? 'note', false, 'nothing extra is kept');
select pg_temp.is((explorer.save_home('51070000-0000-4000-8000-000000000001', pg_temp.home(array['bus'], 9e15)) ->> 'at')::numeric <= extract(epoch from clock_timestamp()) * 1000, true, 'never later than now');
select pg_temp.is(explorer.save_home('51070000-0000-4000-8000-000000000099', pg_temp.home(array['bus'], 1)), null::jsonb, 'nobody');
select pg_temp.refused(format('select explorer.save_home(%L, %L)', '51070000-0000-4000-8000-000000000001', pg_temp.home(x, 5)), '22023', 'buttons ' || x::text) from (values ('{}'::text[]), ('{a,a}'), ('{a,b,c,d,e,f,g,h}'), ('{"a b"}')) v (x);
select pg_temp.refused($q$update explorer.profile set home = '{"started": "foot"}' where user_id = '51070000-0000-4000-8000-000000000001'$q$, '23514', 'half a Home');

-- 3. Counts
delete from explorer.use_count;
select explorer.count_use('open', 'foot', null, null), explorer.count_use('open', 'foot', 'ZZ', null), explorer.count_use('open', 'drive', null, null);
select pg_temp.is((select count from explorer.use_count where way = 'foot' and country = ''), 2, 'the same thing adds up, an unknown country is unknown');
select pg_temp.is((select count(*)::int from explorer.use_count), 2, 'one row for each');
select explorer.count_use('back_week_2', 'foot', null, (now() at time zone 'UTC')::date - 9), explorer.count_use('back_week_2', 'foot', null, '2020-01-01'), explorer.count_use('back_week_2', 'foot', null, null);
select pg_temp.is((select count(*)::int from explorer.use_count where what = 'back_week_2'), 1, 'came back: only a week that can be right');
select pg_temp.refused($q$select explorer.count_use('nope', 'foot', null, null)$q$, '23514', 'an unknown word');
insert into explorer.use_count (day, way, what) values (current_date - 401, 'foot', 'open'), (current_date - 399, 'foot', 'open');
select explorer.tidy_use_counts();
select pg_temp.is((select count(*)::int from explorer.use_count where day < current_date - 100), 1, 'gone after 400 days');
rollback;
\echo 'Roam Plug Home checks passed'
