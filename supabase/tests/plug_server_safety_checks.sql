-- Roam Plug server safety (migration plug_server_safety). Rolls back. Run after migrations:
-- docker exec -i <database container> psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'explorer' and p.proname in ('hit_limit', 'change_fuel', 'papers_due', 'mark_paper_told', 'photo_reading_open', 'photos_of_nobody')) or (n.nspname = 'public' and p.proname = 'log_api_usage') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'an app can run %', r.proname; end if;
    if not has_function_privilege('service_role', r.oid, 'execute') then raise exception 'the server cannot run %', r.proname; end if;
  end loop;
  if has_table_privilege('authenticated', 'explorer.file_to_delete', 'select') then raise exception 'the files list is open'; end if;
end $$;
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000005a1', 'pss@local.test');
insert into explorer.profile (user_id) values ('00000000-0000-4000-9000-0000000005a1') on conflict do nothing;

-- 1. The hourly limit stops at its number, and a refused try isn't counted.
select pg_temp.is((select string_agg(explorer.hit_limit('00000000-0000-4000-9000-0000000005a1', 'zz', 2)::text, ',') from generate_series(1, 4)), 'true,true,false,false', 'two an hour');
select pg_temp.is((select hits from explorer.write_window where user_id = '00000000-0000-4000-9000-0000000005a1' and action = 'zz'), 2, 'what was counted');
select pg_temp.is(explorer.hit_limit('00000000-0000-4000-9000-0000000005a1', 'zero', 0), false, 'none allowed');

-- 2. A changed price is checked again.
insert into places.place (id, place_type, name, lat, lng, status, pin_state) values ('pss-st', 'gas_station', 'PSS Station', 18.4, -77.9, 'verified', 'confirmed');
-- One price week, from five days ago: both fills are in it.
delete from fuel.refinery_price where effective_date > current_date - 5;
insert into fuel.refinery_price (refinery_id, product_code, effective_date, price_jmd, source)
  select r.id, 'gasolene_87', current_date - 5, 180, 'manual' from fuel.refinery r where r.is_benchmark on conflict do nothing;
insert into explorer.user_vehicle (id, user_id, year, make, model) values ('00000000-0000-4000-9000-0000000005c1', '00000000-0000-4000-9000-0000000005a1', 2020, 'Toyota', 'Roomy');
create function pg_temp.fill(p_id uuid, p_price numeric, p_days int) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into explorer.fuel_log (id, user_id, vehicle_id, litres, amount, price_per_litre, odometer, client_id) values (p_id, '00000000-0000-4000-9000-0000000005a1', '00000000-0000-4000-9000-0000000005c1', 10, p_price * 10, p_price, 100, p_id::text);
  insert into places.plug_price_report (fuel_log_id, reporter_hash, place_id, grade, grade_source, litres, amount, station_match, reported_at) values (p_id, 'pss', 'pss-st', 'e10_87', 'vehicle_locked', 10, p_price * 10, 'auto', now() - make_interval(days => p_days)) returning id into v;
  update places.price_report_check set status = 'review' where source = 'plug' and report_id = v;
  perform places.price_engine_review('plug', v, 'approved', 'good', null);
  return v;
end $$;
create function pg_temp.price() returns numeric language sql as $$ select round(price_per_litre, 2) from places.price_current where place_id = 'pss-st' and grade = 'e10_87' $$;
create function pg_temp.shown() returns numeric language sql as $$ select round((prices ->> 'e10_87')::numeric, 2) from places.public_place where id = 'pss-st' $$;
create function pg_temp.state(p uuid) returns text language sql as $$ select c.status from places.price_report_check c join places.plug_price_report r on r.id = c.report_id where c.source = 'plug' and r.fuel_log_id = p $$;
create function pg_temp.change(p_id uuid, p_litres numeric, p_amount numeric) returns text language sql as $$ select explorer.change_fuel('00000000-0000-4000-9000-0000000005a1', p_id, p_litres, p_amount, 101) $$;
select pg_temp.fill('00000000-0000-4000-9000-0000000005f1', 200, 3);
select pg_temp.is(pg_temp.price(), 200.00, 'the first approved price');
select pg_temp.fill('00000000-0000-4000-9000-0000000005f2', 210, 0);
select pg_temp.is(pg_temp.state('00000000-0000-4000-9000-0000000005f2'), 'approved', 'the second one is approved');
select pg_temp.is(pg_temp.change('00000000-0000-4000-9000-0000000005f2', 10, 2100), 'ok', 'only the odometer changed');
select pg_temp.is(pg_temp.state('00000000-0000-4000-9000-0000000005f2'), 'approved', 'nothing about the price changed: still approved');
select pg_temp.is(pg_temp.change('00000000-0000-4000-9000-0000000005f2', 20, 4200), 'ok', 'twice the fuel at the same price');
select pg_temp.is(pg_temp.state('00000000-0000-4000-9000-0000000005f2'), 'approved', 'the same price a litre: still approved');
select pg_temp.is(pg_temp.change('00000000-0000-4000-9000-0000000005f2', 20, 9000), 'ok', 'a very different price');
select pg_temp.is(pg_temp.state('00000000-0000-4000-9000-0000000005f2') <> 'approved', true, 'it is checked again');
select pg_temp.is(pg_temp.price(), 200.00, 'the public price goes back to the approved one before it');
select pg_temp.is(pg_temp.shown(), 200.00, 'and that is what people see');
-- With nothing before it, the last approved price stays, marked as old. Never the new one, never a blank.
select explorer.drop_fuel('00000000-0000-4000-9000-0000000005a1', '00000000-0000-4000-9000-0000000005f2');
select pg_temp.change('00000000-0000-4000-9000-0000000005f1', 10, 2600);
select pg_temp.is(pg_temp.state('00000000-0000-4000-9000-0000000005f1') <> 'approved', true, 'the only one is checked again');
select pg_temp.is(pg_temp.shown(), 200.00, 'the last approved price is still there');
select pg_temp.is((select places.price_is_live(valid_until, outdated) from places.price_current where place_id = 'pss-st' and grade = 'e10_87'), false, 'and it says it may be old');
-- Staff put a number in: typing that same number later changes nothing they didn't approve.
select places.price_engine_fix_and_approve('plug', (select id from places.plug_price_report where fuel_log_id = '00000000-0000-4000-9000-0000000005f1'), 10, 2050, null, 'read from the photo');
select pg_temp.change('00000000-0000-4000-9000-0000000005f1', 10, 2050);
select pg_temp.is(pg_temp.state('00000000-0000-4000-9000-0000000005f1'), 'approved', 'the number staff approved');
select pg_temp.change('00000000-0000-4000-9000-0000000005f1', 10, 2700);
select pg_temp.is((select c.status <> 'approved' and not (c.detail ? 'corrected') from places.price_report_check c join places.plug_price_report r on r.id = c.report_id where r.fuel_log_id = '00000000-0000-4000-9000-0000000005f1'), true, 'another number: their correction goes too');

-- 3. Papers stay on the list until they're marked, and an alert is one row.
insert into explorer.reminder (id, user_id, kind, due_on, remind_days) values ('00000000-0000-4000-9000-0000000005d1', '00000000-0000-4000-9000-0000000005a1', 'licence', '2031-01-31', '{30,7,0}');
create function pg_temp.due(p_today date) returns text language sql as $$ select string_agg(day::text, ',') from explorer.papers_due(p_today) where id = '00000000-0000-4000-9000-0000000005d1' $$;
select pg_temp.is(pg_temp.due('2030-12-31'), null, '31 days before');
select pg_temp.is(pg_temp.due('2031-01-01') || pg_temp.due('2031-01-01'), '3030', 'looking marks nothing');
select explorer.mark_paper_told('00000000-0000-4000-9000-0000000005d1', '2031-02-01', 30);
select pg_temp.is(pg_temp.due('2031-01-01'), '30', 'the date changed while it was sent: not marked');
select explorer.mark_paper_told('00000000-0000-4000-9000-0000000005d1', '2031-01-31', 30);
select pg_temp.is(pg_temp.due('2031-01-02'), null, 'told');
select pg_temp.is(pg_temp.due('2031-01-25'), '7', 'the next one');
insert into explorer.notification (user_id, title, body, once) values ('00000000-0000-4000-9000-0000000005a1', 'a', 'b', 'papers:1');
do $$ begin
  begin insert into explorer.notification (user_id, title, body, once) values ('00000000-0000-4000-9000-0000000005a1', 'a', 'b', 'papers:1'); exception when unique_violation then return; end;
  raise exception 'the same alert was kept twice';
end $$;

-- 4. Plug's money is its own.
create temp table was as select coalesce(sum(cost_usd), 0) as c from private.api_usage_totals where provider = 'gemini' and period = to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ':customer';
update explorer.app_setting set ai_usd_a_day = 1 + coalesce((select sum(cost_usd) from private.api_usage_totals where period = to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ':plug'), 0), ai_usd_a_month = 100000;
select public.log_api_usage('gemini', 't', 't', 'm', 'success', 200, 1, 1, 1, 1, 1, 500, null, null, 'zz-f', 'zz-o', now(), 'fleet');
select pg_temp.is(explorer.photo_reading_open(), true, 'Fleet spending never stops Plug');
select public.log_api_usage('openai', 't', 't', 'm', 'success', 200, 1, 1, 1, 1, 1, 0.6, null, null, '00000000-0000-4000-9000-0000000005a1', null, now(), 'plug');
select pg_temp.is(explorer.photo_reading_open(), true, 'under its limit');
select public.log_api_usage('gemini', 't', 't', 'm', 'success', 200, 1, 1, 1, 1, 1, 0.6, null, null, '00000000-0000-4000-9000-0000000005a1', null, now(), 'plug');
select pg_temp.is(explorer.photo_reading_open(), false, 'both services together are over it');
select pg_temp.is((select sum(cost_usd) from private.api_usage_totals where provider = 'gemini' and period = to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ':customer') - (select c from was), 500::numeric, 'Plug spending never touches Fleet''s');
update explorer.app_setting set ai_usd_a_day = 100000, ai_usd_a_month = 0;
select pg_temp.is(explorer.photo_reading_open(), false, 'the month''s limit');

-- 5. Only a gone account's photos, and only when nothing points to them.
insert into explorer.service_log (user_id, vehicle_id, op_code, done_on, receipt_path) values ('00000000-0000-4000-9000-0000000005a1', '00000000-0000-4000-9000-0000000005c1', 'oil', current_date, 'explorer/00000000-0000-4000-9000-0000000005ff/kept.jpg');
select pg_temp.is((select string_agg(path, ',') from explorer.photos_of_nobody(array['explorer/00000000-0000-4000-9000-0000000005ff/gone.jpg', 'explorer/00000000-0000-4000-9000-0000000005ff/kept.jpg', 'explorer/00000000-0000-4000-9000-0000000005a1/mine.jpg', 'explorer/no-user/x.jpg', 'evidence/x/y.jpg'])), 'explorer/00000000-0000-4000-9000-0000000005ff/gone.jpg', 'whose photos may go');
rollback;
select 'plug server safety checks passed' as result;
