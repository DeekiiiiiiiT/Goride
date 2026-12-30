-- Roam Plug: pump photos and the fuel reminder (docs/plans/plug-home-and-signup.md §6, rules 17 to 19).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_state text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then if sqlstate <> p_state then raise exception '%: wrong refusal % %', p_label, sqlstate, sqlerrm; end if; return; end;
  raise exception '%: was allowed', p_label;
end $$;

-- 1. Doors
do $$ declare r record; who text; begin
  foreach who in array array['anon', 'authenticated'] loop
    if has_table_privilege(who, 'explorer.pump_read', 'select, insert, update, delete') then raise exception '% can touch pump_read', who; end if;
    for r in select oid, proname from pg_proc where pronamespace = 'explorer'::regnamespace and proname in ('start_pump_read', 'fuel_to_tell', 'mark_fuel_told', 'clean_paper_reads') loop
      if has_function_privilege(who, r.oid, 'execute') then raise exception '% can run %', who, r.proname; end if;
    end loop;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'explorer.pump_read'::regclass) then raise exception 'pump_read has no row security'; end if;
end $$;

-- 2. What a litre costs: both or neither, the right way round
select pg_temp.is((select fuel_low || '-' || fuel_high from geo.country where code = 'JM'), '150.00-300.00', 'Jamaica');
select pg_temp.refused($q$ update geo.country set fuel_low = null where code = 'JM' $q$, '23514', 'only one price');
select pg_temp.refused($q$ update geo.country set fuel_low = 400 where code = 'JM' $q$, '23514', 'the wrong way round');

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000f0001', 'pump-one@local.test'), ('00000000-0000-4000-8000-0000000f0002', 'pump-two@local.test');
insert into explorer.profile (user_id, display_name) values ('00000000-0000-4000-8000-0000000f0001', 'One'), ('00000000-0000-4000-8000-0000000f0002', 'Two') on conflict (user_id) do nothing;

-- 3. Ten a day and forty a month, each person on their own
do $$ declare n int := 0; got jsonb; one uuid := '00000000-0000-4000-8000-0000000f0001'; begin
  for i in 1..10 loop got := explorer.start_pump_read(one); if got ->> 'id' is null then raise exception 'photo % was refused', i; end if; end loop;
  perform pg_temp.is(explorer.start_pump_read(one) ->> 'refused', 'day', 'the 11th in a day');
  delete from explorer.pump_read where id = (got ->> 'id')::uuid;
  perform pg_temp.is(explorer.start_pump_read(one) ? 'id', true, 'one given back can be used again');
  perform pg_temp.is(explorer.start_pump_read('00000000-0000-4000-8000-0000000f0002') ? 'id', true, 'someone else still can');
  update explorer.pump_read set created_at = now() - interval '2 days' where user_id = one;
  insert into explorer.pump_read (user_id, created_at) select one, now() - interval '5 days' from generate_series(1, 30);
  perform pg_temp.is(explorer.start_pump_read(one) ->> 'refused', 'month', 'the 41st in a month');
  update explorer.pump_read set created_at = now() - interval '59 days' where user_id = one;
  perform explorer.clean_paper_reads(); select count(*) into n from explorer.pump_read where user_id = one; perform pg_temp.is(n, 40, 'kept to 60 days');
  update explorer.pump_read set created_at = now() - interval '61 days' where user_id = one;
  perform explorer.clean_paper_reads(); select count(*) into n from explorer.pump_read where user_id = one; perform pg_temp.is(n, 0, 'gone after 60 days');
end $$;

-- 4. The reminder: a fill every 4 days, so it comes 5 days after the last one
insert into explorer.user_vehicle (id, user_id, make, model, starting_odometer) values ('00000000-0000-4000-8000-0000000fc001', '00000000-0000-4000-8000-0000000f0001', 'Toyota', 'Roomy', 1000);
create function pg_temp.fill(p_at timestamptz) returns void language sql as $$
  insert into explorer.fuel_log (user_id, vehicle_id, litres, amount, price_per_litre, odometer, client_id, created_at) values ('00000000-0000-4000-8000-0000000f0001', '00000000-0000-4000-8000-0000000fc001', 30, 6000, 200, 2000, gen_random_uuid()::text, p_at) $$;
create function pg_temp.told(p_now timestamptz) returns integer language sql as $$ select count(*)::int from explorer.fuel_to_tell(p_now) where vehicle_id = '00000000-0000-4000-8000-0000000fc001' $$;
select pg_temp.fill('2026-12-01 12:00Z'), pg_temp.fill('2026-12-05 12:00Z');
select pg_temp.is(pg_temp.told('2027-02-01Z'), 0, 'two fills are too few');
select pg_temp.fill('2026-12-09 12:00Z');
select pg_temp.is(pg_temp.told('2026-12-14 11:59Z'), 0, 'not yet');
select pg_temp.is(pg_temp.told('2026-12-14 12:00Z'), 1, 'a gap and a quarter later');
select pg_temp.is((select filled_on::text from explorer.fuel_to_tell('2026-12-15Z') where vehicle_id = '00000000-0000-4000-8000-0000000fc001'), '2026-12-09', 'about the last fill');
select pg_temp.is(explorer.mark_fuel_told('00000000-0000-4000-8000-0000000fc001', '2026-12-09') || '/' || explorer.mark_fuel_told('00000000-0000-4000-8000-0000000fc001', '2026-12-09'), 'true/false', 'only one run gets to send it');
select pg_temp.is(pg_temp.told('2027-02-01Z'), 0, 'once for each fill');
-- The middle gap of the last five: one long holiday doesn't move it.
select pg_temp.fill('2027-01-20 12:00Z'), pg_temp.fill('2027-01-24 12:00Z');
select pg_temp.is(pg_temp.told('2027-01-29 11:00Z') || '/' || pg_temp.told('2027-01-29 13:00Z'), '0/1', 'the middle gap is still 4 days');
update explorer.profile set alert_fuel = false where user_id = '00000000-0000-4000-8000-0000000f0001';
select pg_temp.is(pg_temp.told('2027-02-01Z'), 0, 'switched off');
update explorer.profile set alert_fuel = true where user_id = '00000000-0000-4000-8000-0000000f0001';
update explorer.user_vehicle set removed_at = now() where id = '00000000-0000-4000-8000-0000000fc001';
select pg_temp.is(pg_temp.told('2027-02-01Z'), 0, 'a removed vehicle');
insert into explorer.notification (user_id, title, body, kind) values ('00000000-0000-4000-8000-0000000f0001', 'Filled up lately?', 'x', 'fuel');

-- 5. It goes with the account
insert into explorer.pump_read (user_id) values ('00000000-0000-4000-8000-0000000f0001');
delete from explorer.profile where user_id = '00000000-0000-4000-8000-0000000f0001';
select pg_temp.is((select count(*)::int from explorer.pump_read where user_id = '00000000-0000-4000-8000-0000000f0001'), 0, 'gone with the account');
rollback;
