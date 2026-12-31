-- Roam Plug mechanics, slice 2: services, prices, orders on, the clock, finding a shop (docs/plans/plug-mechanics.md section 11, tests 4 and 34 and R7 to R17). Rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.refused(p_sql text, p_state text, p_code text, p_label text) returns text language plpgsql as $$
declare d text; m text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics d = pg_exception_detail, m = message_text;
    if sqlstate <> p_state or (p_code is not null and (d is null or d = '' or d::jsonb ->> 'code' is distinct from p_code)) then
      raise exception '%: wrong refusal % / % / %', p_label, sqlstate, m, d;
    end if;
    return m;
  end;
  raise exception '%: was allowed', p_label;
end $$;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('6a7a7e00-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'mech2-check-' || n || '@local.test' from generate_series(1, 9) n;
insert into platform.roles (name, display_name, level) values ('platform_owner', 'Platform owner', 90), ('platform_analyst', 'Platform analyst', 40) on conflict (name) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(9), r.id, 'global', 'active' from platform.roles r where r.name = 'platform_owner';
-- Shops other checks left on the test copy are put away for this one.
update partners.location set orders_on = false where orders_on;
create temp table made (who text primary key, b uuid, l uuid);
create function pg_temp.b(p text) returns uuid language sql as $$ select b from made where who = p $$;
create function pg_temp.l(p text) returns uuid language sql as $$ select l from made where who = p $$;
create function pg_temp.loc(p text) returns partners.location language sql as $$ select x from partners.location x where x.id = pg_temp.l(p) $$;
create function pg_temp.place(p text) returns text language sql as $$ select place_id from partners.location where id = pg_temp.l(p) $$;
create function pg_temp.step(p text, p_step text) returns text language sql as $$ select x ->> 'state' from jsonb_array_elements(partners.garage_checklist(pg_temp.loc(p))) x where x ->> 'key' = p_step $$;
create function pg_temp.taking(p text) returns text language sql as $$ select exists (select 1 from partners.on_plug_orders o where o.shop_id = pg_temp.l(p))::text $$;
create function pg_temp.photo(p text, p_n int) returns void language sql as $$
  insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
    select pg_temp.id(p_n), pg_temp.b(p), 'partner-parts/' || pg_temp.b(p) || '/' || pg_temp.id(p_n) || '.jpg', 'partner-parts/' || pg_temp.b(p) || '/' || pg_temp.id(p_n) || '-s.jpg', 9, 9, 9, 'mech2-' || p_n, 'x', pg_temp.id(1), now(), 'yes', now();
  insert into partners.shop_photo (location_id, business_id, photo_id) select pg_temp.l(p), pg_temp.b(p), pg_temp.id(p_n) $$;
create function pg_temp.garage(p text, p_user int, p_lat float, p_hours jsonb) returns void language plpgsql as $$
declare v jsonb;
begin
  v := partners.join_business(pg_temp.id(p_user), jsonb_build_object('business', jsonb_build_object('name', 'Mech2 ' || p, 'phone', '876-555-0100', 'email', 'm@local.test', 'parish', 'Kingston'),
    'shop', jsonb_build_object('name', 'Garage ' || p, 'parish', 'Kingston', 'lat', p_lat, 'lng', -76.5, 'address', p_user || ' Check Road', 'phone', '876-555-0101', 'hours', p_hours), 'sections', '["mechanics"]'::jsonb), 'mech2-join-' || p);
  insert into made values (p, (v ->> 'businessId')::uuid, (v ->> 'shopId')::uuid);
end $$;
create function pg_temp.save(p text, p_user int, d jsonb, k text) returns jsonb language sql as $$ select partners.save_services(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), jsonb_build_object('services', d), 'mech2-' || p || k) $$;
create function pg_temp.orders(p text, p_user int, d jsonb, k text) returns jsonb language sql as $$ select partners.set_orders(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), d, 'mech2o-' || p || k) $$;
create function pg_temp.find(p jsonb) returns jsonb language sql as $$ select partners.plug_garages('{"country":"JM","services":[],"size":"car"}'::jsonb || p) $$;
create function pg_temp.names(p jsonb) returns text language sql as $$ select string_agg(replace(r ->> 'name', 'Garage ', '') || coalesce(' ' || (r ->> 'total'), ' -') || case when (r ->> 'look')::boolean then '+' else '' end, ', ' order by n) from jsonb_array_elements(pg_temp.find(p) -> 'rows') with ordinality x (r, n) $$;

-- Only the server calls these.
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname in ('open_after', 'open_now', 'hour_taken', 'order_hours', 'first_hour', 'service_json', 'says_contact', 'need_garage_shop', 'front_photo', 'size_price',
      'shop_services', 'save_services', 'set_orders', 'plug_services', 'plug_garage', 'plug_garages', 'plug_times') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception '% is open', r.proname; end if;
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute')::text, (r.proname in ('shop_services', 'save_services', 'set_orders', 'plug_services', 'plug_garage', 'plug_garages', 'plug_times'))::text, r.proname || ' for the server');
  end loop;
  for r in select unnest(array['service_kind', 'shop_service', 'on_plug_orders']) as t loop perform pg_temp.is(has_table_privilege('service_role', 'partners.' || r.t, 'select')::text, 'false', r.t); end loop;
  perform pg_temp.is((select count(*)::int from partners.service_kind where can_set_price), 20, 'the list'); perform pg_temp.is((select count(*)::int from partners.service_kind where not can_set_price), 6, 'only for price lists');
end $$;

-- Each missing thing keeps the shop from taking orders, and the list names it (4).
do $$
declare v_week jsonb := (select jsonb_object_agg(d, '["08:00","18:00"]'::jsonb) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d); a text := 'A';
begin
  perform pg_temp.garage(a, 1, 17.98, v_week);
  perform pg_temp.is(pg_temp.step(a, 'services') || pg_temp.step(a, 'orders'), 'todotodo', 'a new garage');
  perform pg_temp.save(a, 1, '[{"service":"oil_filter","on":true,"mode":"set","car":8000,"suv":9500,"parts":"included","note":"4 litres, 5W-30"},{"service":"brakes","on":true,"mode":"look"}]', '1');
  perform pg_temp.is(pg_temp.step(a, 'services'), 'done', 'a service is on');
  perform pg_temp.orders(a, 1, '{"on":true}', '1'); perform pg_temp.is(pg_temp.step(a, 'orders'), 'done', 'orders on');
  perform pg_temp.is(pg_temp.taking(a), 'false', 'not approved');
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(a), 'approve', null, 'mech2-ok-a'); perform pg_temp.is(pg_temp.taking(a), 'false', 'the shop is not checked');
  perform partners.admin_check_shop(pg_temp.id(9), pg_temp.l(a), 'ok', null, partners.plug_print(pg_temp.loc(a)), null, 'mech2-shop-a'); perform pg_temp.is(pg_temp.taking(a), 'false', 'no photo');
  perform pg_temp.photo(a, 501); perform pg_temp.is(pg_temp.taking(a), 'true', 'everything is there');
  update partners.photo set plug_answer = null, plug_answered_at = null where id = pg_temp.id(501); perform pg_temp.is(pg_temp.taking(a), 'false', 'the photo waits'); update partners.photo set plug_answer = 'yes', plug_answered_at = now() where id = pg_temp.id(501);
  update partners.location set phone = ' ' where id = pg_temp.l(a); perform pg_temp.is(pg_temp.taking(a), 'false', 'no phone'); update partners.location set phone = '876-555-0101' where id = pg_temp.l(a);
  update partners.location set hours = '{"mon":null}' where id = pg_temp.l(a); perform pg_temp.is(pg_temp.taking(a), 'false', 'no hours'); update partners.location set hours = v_week where id = pg_temp.l(a);
  perform pg_temp.orders(a, 1, '{"on":false}', '2'); perform pg_temp.is(pg_temp.taking(a), 'false', 'orders off'); perform pg_temp.orders(a, 1, '{"on":true}', '3');
  update partners.shop_service set is_on = false where location_id = pg_temp.l(a); perform pg_temp.is(pg_temp.taking(a), 'false', 'nothing on'); update partners.shop_service set is_on = true where location_id = pg_temp.l(a);
  update partners.location set on_plug = false where id = pg_temp.l(a); perform pg_temp.is(pg_temp.taking(a), 'false', 'off Roam Plug'); update partners.location set on_plug = true where id = pg_temp.l(a);
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(a), 'suspend', 'x', 'mech2-stop-a'); perform pg_temp.is(pg_temp.taking(a), 'false', 'suspended'); perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(a), 'reopen', 'x', 'mech2-open-a');
  perform pg_temp.is(pg_temp.taking(a), 'true', 'and back');
end $$;

-- Who may change them, and what is refused (R8 to R11, R16b).
do $$
declare v jsonb; a text := 'A';
begin
  insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.b(a), pg_temp.id(5), 'manager', pg_temp.id(1)), (pg_temp.b(a), pg_temp.id(6), 'staff', pg_temp.id(1));
  perform pg_temp.refused('select pg_temp.save(''A'', 6, ''[]'', ''s1'')', 'PT403', 'not_allowed', 'staff'); perform pg_temp.refused('select pg_temp.orders(''A'', 6, ''{"on":false}'', ''s2'')', 'PT403', 'not_allowed', 'staff and orders');
  perform pg_temp.refused('select pg_temp.save(''A'', 7, ''[]'', ''s3'')', 'PT404', 'not_found', 'a stranger'); perform pg_temp.refused('select partners.shop_services(pg_temp.id(7), pg_temp.b(''A''), pg_temp.l(''A''))', 'PT404', 'not_found', 'a stranger looks');
  v := partners.shop_services(pg_temp.id(6), pg_temp.b(a), pg_temp.l(a));
  perform pg_temp.is(jsonb_array_length(v -> 'services'), 20, 'staff see the list'); perform pg_temp.is(v -> 'orders' ->> 'taking', 'true', 'and that it takes orders');
  perform pg_temp.is(v -> 'services' -> 0 ->> 'suv', '9500.00', 'prices'); perform pg_temp.is(v -> 'services' -> 0 ->> 'pickup', null, 'a size they don''t do');
  perform pg_temp.save(a, 5, '[{"service":"battery","on":true,"mode":"set","car":0,"parts":"bring"}]', 'm1');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"engine","on":true,"mode":"look"}]'', ''r1'')', 'PT404', 'service_gone', 'only for price lists');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"belts","on":true,"mode":"set","parts":"none"}]'', ''r2'')', '23514', null, 'a set price with none');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"belts","on":true,"mode":"look","car":5}]'', ''r3'')', '23514', null, 'look first with a price');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"belts","on":true,"mode":"set","car":-1,"parts":"none"}]'', ''r4'')', '23514', null, 'below 0');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"belts","on":true,"mode":"look","note":"Call 876-555-0199"}]'', ''r5'')', 'PT422', 'note', 'a number in the note');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"belts","on":true,"mode":"look","note":"see hilltop.com"}]'', ''r6'')', 'PT422', 'note', 'a link in the note');
  perform pg_temp.refused('select pg_temp.save(''A'', 1, ''[{"service":"belts","on":true,"mode":"look","note":"555 0199"}]'', ''r7'')', 'PT422', 'note', 'a short number');
  perform pg_temp.save(a, 1, '[{"service":"oil_filter","on":false}]', 'off'); v := partners.shop_services(pg_temp.id(1), pg_temp.b(a), pg_temp.l(a)) -> 'services' -> 0;
  perform pg_temp.is(concat(v ->> 'on', v ->> 'car', v ->> 'note'), 'false8000.004 litres, 5W-30', 'off keeps what was set');
  perform pg_temp.save(a, 1, '[{"service":"oil_filter","on":true,"mode":"set","car":8000,"suv":9500,"parts":"included","note":"4 litres, 5W-30"}]', 'on2');
  perform pg_temp.refused('select pg_temp.orders(''A'', 1, ''{"problems":true}'', ''r8'')', 'PT422', 'fee', 'no fee'); perform pg_temp.orders(a, 1, '{"problems":true,"fee":2000,"feeOff":true,"carsAnHour":3}', 'p1');
  perform pg_temp.refused('select pg_temp.orders(''A'', 1, ''{"carsAnHour":21}'', ''r9'')', '23514', null, '21 cars');
  perform pg_temp.refused('select pg_temp.orders(''A'', 1, jsonb_build_object(''closedDays'', jsonb_build_array(current_date + 500)), ''r10'')', 'PT422', 'closedDays', 'too far');
  -- The same tap twice.
  perform pg_temp.is(pg_temp.orders(a, 1, '{"on":false}', 'p1x'), pg_temp.orders(a, 1, '{"on":false}', 'p1x'), 'twice'); perform pg_temp.orders(a, 1, '{"on":true}', 'p2');
  -- Mechanics off: nothing to set.
  perform partners.set_section(pg_temp.id(1), pg_temp.b(a), 'auto_parts', true, 'mech2-sec1'); perform partners.set_section(pg_temp.id(1), pg_temp.b(a), 'mechanics', false, 'mech2-sec2');
  perform pg_temp.refused('select pg_temp.orders(''A'', 1, ''{"on":true}'', ''r11'')', 'PT409', 'section_off', 'the section is off'); perform pg_temp.is(pg_temp.taking(a), 'false', 'no orders');
  perform partners.set_section(pg_temp.id(1), pg_temp.b(a), 'mechanics', true, 'mech2-sec3'); update partners.business_section set approved_at = now() where business_id = pg_temp.b(a) and section = 'mechanics';
end $$;

-- 30 minutes of opening time (13), a closed day, and the hours (R16).
do $$
declare l partners.location := pg_temp.loc('A'); z text := partners.tz(pg_temp.b('A')); d date := partners.today(pg_temp.b('A')) + 1; v timestamptz[];
begin
  perform pg_temp.is(partners.open_after(l, (d + time '10:00') at time zone z, 30), (d + time '10:30') at time zone z, 'while open');
  perform pg_temp.is(partners.open_after(l, (d + time '17:50') at time zone z, 30), (d + 1 + time '08:20') at time zone z, '10 minutes before closing');
  perform pg_temp.is(partners.open_after(l, (d + time '21:00') at time zone z, 30), (d + 1 + time '08:30') at time zone z, 'closed'); perform pg_temp.is(partners.open_after(l, (d + time '00:30') at time zone z, 30), (d + time '08:30') at time zone z, 'past midnight');
  l.closed_days := array[d + 1]; perform pg_temp.is(partners.open_after(l, (d + time '17:50') at time zone z, 30), (d + 2 + time '08:20') at time zone z, 'closed tomorrow');
  perform pg_temp.is(partners.shop_day(l, d + 1) is null, true, 'a closed day is closed'); perform pg_temp.is((select count(*)::int from partners.order_hours(l, d + 1, now())), 0, 'and has no hours');
  l.closed_days := '{}';
  v := array(select at from partners.order_hours(l, d, now())); perform pg_temp.is(cardinality(v), 10, 'eight to five'); perform pg_temp.is(v[1], (d + time '08:00') at time zone z, 'the first'); perform pg_temp.is(v[10], (d + time '17:00') at time zone z, 'the last is an hour before closing');
  v := array(select at from partners.order_hours(l, d, (d + time '08:20') at time zone z)); perform pg_temp.is(v[1], (d + time '09:00') at time zone z, 'never before they must answer');
  l.hours := jsonb_build_object(to_char(d, 'dy'), '["08:30","17:30"]'::jsonb); v := array(select at from partners.order_hours(l, d, now()));
  perform pg_temp.is(v[1], (d + time '09:00') at time zone z, 'half past opens at nine'); perform pg_temp.is(v[cardinality(v)], (d + time '16:00') at time zone z, 'and ends at four');
  l := pg_temp.loc('A'); perform pg_temp.is((select count(*)::int from partners.order_hours(l, d + 13, now())), 10, 'day 14'); perform pg_temp.is((select count(*)::int from partners.order_hours(l, d + 14, now())), 0, 'day 15');
  l.hours := '{}'; perform pg_temp.is(partners.open_after(l, now(), 30) is null and partners.first_hour(l) is null and partners.open_now(l) is null, true, 'no hours at all');
end $$;

-- Finding a shop.
do $$
declare v jsonb; w text; n int := 0; v_week jsonb := (select jsonb_object_agg(d, '["08:00","18:00"]'::jsonb) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d);
begin
  foreach w in array array['B', 'C'] loop
    n := n + 1; perform pg_temp.garage(w, 1 + n, 17.98 + n * 0.01, v_week); perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(w), 'approve', null, 'mech2-ok-' || w);
    perform partners.admin_check_shop(pg_temp.id(9), pg_temp.l(w), 'ok', null, partners.plug_print(pg_temp.loc(w)), null, 'mech2-shop-' || w); perform pg_temp.photo(w, 510 + n);
  end loop;
  perform pg_temp.save('B', 2, '[{"service":"oil_filter","on":true,"mode":"set","car":7500,"parts":"included"},{"service":"brakes","on":true,"mode":"set","car":4000,"parts":"none"}]', '1'); perform pg_temp.orders('B', 2, '{"on":true,"problems":true,"fee":0}', '1');
  perform pg_temp.save('C', 3, '[{"service":"oil_filter","on":true,"mode":"look"}]', '1'); perform pg_temp.orders('C', 3, '{"on":true}', '1');
  perform pg_temp.is(pg_temp.names('{"services":["oil_filter"],"lat":17.981,"lng":-76.5}'), 'A 8000.00, B 7500.00, C -+', 'near'); perform pg_temp.is(pg_temp.names('{"services":["oil_filter"],"lat":17.981,"lng":-76.5,"sort":"price"}'), 'B 7500.00, A 8000.00, C -+', 'price, look first last');
  perform pg_temp.is(pg_temp.names('{"services":["oil_filter","brakes"],"lat":17.98,"lng":-76.5}'), 'A 8000.00+, B 11500.00', 'does all of it'); perform pg_temp.is(pg_temp.names('{"services":["oil_filter"],"size":"suv"}'), 'A 9500.00, C -+', 'only who does that size');
  perform pg_temp.is(pg_temp.names('{"services":["oil_filter"],"problem":true,"sort":"price"}'), 'B 7500.00+, A 10000.00+', 'with the checking fee'); perform pg_temp.is(pg_temp.names('{"problem":true,"sort":"price"}'), 'B 0.00+, A 2000.00+', 'only a problem');
  perform pg_temp.is(pg_temp.find('{"services":["oil_filter","belts"]}') ->> 'missing', '["belts"]', 'which one nobody does'); perform pg_temp.is(pg_temp.find('{"services":["oil_filter"],"size":"pickup"}') #>> '{rows,0,name}', 'Garage C', 'pickup: only the look');
  perform pg_temp.is(pg_temp.names(jsonb_build_object('services', '["oil_filter"]'::jsonb, 'sort', 'price', 'not', pg_temp.place('B'))), 'A 8000.00, C -+', 'leaves one out'); perform pg_temp.is(pg_temp.names('{"services":["oil_filter"],"country":"TT"}'), null, 'another country');
  v := partners.plug_services('JM'); perform pg_temp.is(v ->> 'problems', 'true', 'somebody takes problems'); perform pg_temp.is((select string_agg(x ->> 'code', ',') from jsonb_array_elements(v -> 'services') x), 'oil_filter,brakes,battery', 'only what someone does');
  v := partners.plug_garage(pg_temp.place('A')); perform pg_temp.is(concat_ws(' ', v ->> 'taking', v ->> 'fee', v ->> 'feeOff', jsonb_array_length(v -> 'services')), 'true 2000.00 true 3', 'its page'); perform pg_temp.is(v ->> 'first' is not null and v ->> 'answerBy' is not null, true, 'and its first hour');
  perform pg_temp.orders('A', 1, '{"on":false}', 'z1'); v := partners.plug_garage(pg_temp.place('A')); perform pg_temp.is(concat_ws(' ', v ->> 'taking', v ->> 'problems', v ->> 'first'), 'false false', 'not taking orders: still its page'); perform pg_temp.is(partners.plug_times(pg_temp.place('A'), null) is null, true, 'and no times');
  v := partners.plug_times(pg_temp.place('B'), null); perform pg_temp.is(jsonb_array_length(v -> 'days'), 15, 'the days'); perform pg_temp.is(jsonb_array_length(v -> 'times') > 0, true, 'and the first day with room');
end $$;

-- A business gone for good takes its services with it.
do $$
begin
  update partners.business set status = 'closed', closed_at = now(), closed_by = pg_temp.id(3), cleanup_started_at = now() where id = pg_temp.b('C');
  perform partners.clean_business(pg_temp.b('C'), 1000);
  perform pg_temp.is((select count(*)::int from partners.shop_service where business_id = pg_temp.b('C')), 0, 'services are gone'); perform pg_temp.is((select count(*)::int from partners.location where business_id = pg_temp.b('C')), 0, 'and the shop');
end $$;
select 'partners_mechanics_services: all checks pass' as result;
rollback;
