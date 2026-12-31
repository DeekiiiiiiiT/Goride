-- Roam Plug mechanics: the rules with no check elsewhere (docs/plans/plug-mechanics.md section 11: test 52). Rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.refused(p_sql text, p_state text, p_code text, p_label text) returns text language plpgsql as $$
declare d text; m text;
begin
  begin
    execute p_sql;
    set constraints all immediate;
    set constraints all deferred;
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('6a7a7f06-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 1 owner, 2 manager, 3 staff, 4 a second garage's owner; 11 to 20 customers.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'mech6-check-' || n || '@local.test' from generate_series(1, 20) n;
insert into explorer.profile (user_id, display_name, country) select pg_temp.id(n), 'Person ' || n, 'JM' from generate_series(11, 20) n on conflict (user_id) do nothing;
insert into platform.roles (name, display_name, level) values ('platform_owner', 'Platform owner', 90), ('platform_analyst', 'Platform analyst', 40) on conflict (name) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(9), r.id, 'global', 'active' from platform.roles r where r.name = 'platform_owner';
update partners.location set orders_on = false where orders_on;
create temp table made (who text primary key, b uuid, l uuid);
create function pg_temp.b(p text) returns uuid language sql as $$ select b from made where who = p $$;
create function pg_temp.l(p text) returns uuid language sql as $$ select l from made where who = p $$;
create function pg_temp.loc(p text) returns partners.location language sql as $$ select x from partners.location x where x.id = pg_temp.l(p) $$;
create function pg_temp.place(p text) returns text language sql as $$ select place_id from partners.location where id = pg_temp.l(p) $$;
create function pg_temp.garage(p text, p_user int, p_lat float) returns void language plpgsql as $$
declare v jsonb; v_photo uuid := pg_temp.id(500 + p_user);
begin
  v := partners.join_business(pg_temp.id(p_user), jsonb_build_object('business', jsonb_build_object('name', 'Mech6 ' || p, 'phone', '876-555-0100', 'email', 'm@local.test', 'parish', 'Kingston'),
    'shop', jsonb_build_object('name', 'Garage ' || p, 'parish', 'Kingston', 'lat', p_lat, 'lng', -76.5, 'address', p_user || ' Check Road', 'phone', '876-555-0101', 'hours', (select jsonb_object_agg(d, '["00:00","24:00"]'::jsonb) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d)),
    'sections', '["mechanics"]'::jsonb), 'mech6-join-' || p);
  insert into made values (p, (v ->> 'businessId')::uuid, (v ->> 'shopId')::uuid);
  insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
    select v_photo, pg_temp.b(p), 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '.jpg', 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '-s.jpg', 9, 9, 9, 'mech6-' || p, 'x', pg_temp.id(1), now(), 'yes', now();
  insert into partners.shop_photo (location_id, business_id, photo_id) values (pg_temp.l(p), pg_temp.b(p), v_photo);
  perform partners.save_services(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"services":[{"service":"oil_filter","on":true,"mode":"set","car":8000,"suv":9500,"parts":"included","note":"4 litres"},{"service":"tyre_repair","on":true,"mode":"set","car":1500.55,"parts":"none"},{"service":"brakes","on":true,"mode":"look"}]}', 'mech6-serve-' || p);
  perform partners.set_orders(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"on":true,"problems":true,"fee":2500,"feeOff":true,"carsAnHour":20}', 'mech6-on-' || p);
end $$;
do $$ begin perform pg_temp.garage('A', 1, 17.985); perform pg_temp.garage('B', 4, 17.995); end $$;
do $$
declare p text;
begin
  foreach p in array array['A', 'B'] loop
    perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(p), 'approve', null, 'mech6-approve-' || p);
    perform partners.admin_check_shop(pg_temp.id(9), pg_temp.l(p), 'ok', null, partners.plug_print(pg_temp.loc(p)), null, 'mech6-check-' || p);
    if not exists (select 1 from partners.on_plug_orders o where o.shop_id = pg_temp.l(p)) then raise exception 'garage % takes no orders: %', p, partners.garage_checklist(pg_temp.loc(p)); end if;
  end loop;
end $$;
insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.b('A'), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.b('A'), pg_temp.id(3), 'staff', pg_temp.id(1));
update auth.users set raw_user_meta_data = '{"full_name":"Sam Staff","name":"Sam Staff"}' where id = pg_temp.id(3);

-- The hour n hours from now, on the hour.
create function pg_temp.hour(n int) returns timestamptz language sql as $$ select date_trunc('hour', now()) + make_interval(hours => n) $$;
create function pg_temp.order(p_user int, p_shop text, d jsonb, k text) returns uuid language sql as $$
  select (partners.plug_place_order(pg_temp.id(p_user), jsonb_build_object('place', pg_temp.place(p_shop), 'size', 'car', 'services', '[{"service":"oil_filter","price":8000}]'::jsonb, 'at', pg_temp.hour(6), 'name', 'Kerry Blackstock', 'phone', '876-555-0177',
    'car', jsonb_build_object('make', 'Toyota', 'model', 'Axio', 'year', 2015, 'plate', '12' || p_user || ' QX')) || d, 'mech6-order-' || k) ->> 'id')::uuid $$;
create function pg_temp.shop(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.shop_order_step(pg_temp.id(p_user), pg_temp.b('A'), p_order, p_step, d, 'mech6-' || gen_random_uuid()) $$;
create function pg_temp.mine(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.plug_order_step(pg_temp.id(p_user), p_order, p_step, d, 'mech6-' || gen_random_uuid()) $$;
create function pg_temp.o(p_order uuid) returns partners.job_order language sql as $$ select x from partners.job_order x where x.id = p_order $$;
create function pg_temp.state(p_order uuid) returns text language sql as $$ select state from partners.job_order where id = p_order $$;
create function pg_temp.told(p_order uuid, p_channel text) returns text language sql as $$ select string_agg(kind, ',' order by created_at, kind) from (select distinct on (kind) kind, created_at from partners.job_notice where order_id = p_order and channel = p_channel) x $$;
create function pg_temp.all_done(p_order uuid) returns jsonb language sql as $$ select jsonb_build_object('jobs', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'done', true)), '[]')) from partners.job_line x where x.order_id = p_order and x.answer = 'yes' $$;
-- Moves every time of an order back.
create function pg_temp.ago(p_order uuid, p interval) returns void language sql as $$ update partners.job_order set asked_at = asked_at - p, answer_by = answer_by - p, come_at = come_at - p, offer_until = offer_until - p, answered_at = answered_at - p, accepted_at = accepted_at - p,
  arrived_at = arrived_at - p, ready_at = ready_at - p, moved_at = moved_at - p, ended_at = ended_at - p where id = p_order $$;

-- Prices belong to the order (12): a changed price never touches one already sent, and an old price is never sent on (18).
do $$
declare o uuid; q uuid;
begin
  o := pg_temp.order(11, 'A', '{}', 'r12'); perform pg_temp.shop(2, o, 'yes');
  perform partners.save_services(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"services":[{"service":"oil_filter","on":true,"mode":"set","car":8800,"parts":"included"}]}', 'mech6-dearer');
  perform pg_temp.is((pg_temp.o(o)).agreed_jmd, 8000::numeric, 'the price they agreed to'); perform pg_temp.is((select total_jmd from partners.job_line where order_id = o), 8000::numeric, 'and its line');
  perform pg_temp.refused(format('select pg_temp.order(12, ''A'', ''{}'', ''r18'')'), 'PT409', 'price_changed', 'the old price'); perform pg_temp.is((select count(*) from partners.job_order where user_id = pg_temp.id(12)), 0::bigint, 'nothing was sent');
  perform pg_temp.is((pg_temp.o(pg_temp.order(12, 'A', '{"services":[{"service":"oil_filter","price":8800}]}', 'r18b'))).agreed_jmd, 8800::numeric, 'the new one goes');
  -- Mechanics stays on while there's an order (5).
  perform pg_temp.refused(format('select partners.set_section(%L, %L, ''mechanics'', false, ''mech6-off'')', pg_temp.id(1), pg_temp.b('A')), 'PT409', null, 'mechanics off with an order open');
  -- Paid: only the four ways, and once (38). Then the service is theirs to change; the order isn't (53).
  perform pg_temp.shop(3, o, 'arrived'); perform pg_temp.shop(3, o, 'ready', pg_temp.all_done(o));
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, ''paid'', ''{"how":"bitcoin"}'')', o), '23514', null, 'a way that isn''t one'); perform pg_temp.refused(format('select pg_temp.shop(3, %L, ''paid'')', o), '23514', null, 'no way said');
  perform pg_temp.is(pg_temp.state(o), 'ready', 'still ready'); perform pg_temp.shop(3, o, 'paid', '{"how":"transfer"}'); perform pg_temp.refused(format('select pg_temp.shop(3, %L, ''not_ready'')', o), 'PT409', null, 'not ready after paid (37)');
end $$;
do $$
declare h text; o uuid; n int := 12;
begin
  foreach h in array array['cash', 'card', 'transfer', 'not_paid'] loop
    n := n + 1; o := pg_temp.order(n, 'B', '{}', 'how-' || h);
    perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, s, case s when 'ready' then pg_temp.all_done(o) when 'paid' then jsonb_build_object('how', h) else '{}' end, 'mech6-' || h || s) from unnest(array['yes', 'arrived', 'ready', 'paid']) s;
    perform pg_temp.is((pg_temp.o(o)).paid_how, h, 'paid: ' || h);
  end loop;
end $$;
-- Their car's history is their own (53).
do $$
declare v_car uuid := pg_temp.id(700); o uuid;
begin
  insert into explorer.user_vehicle (id, user_id, make, model, year, plate, starting_odometer) values (v_car, pg_temp.id(17), 'Toyota', 'Axio', 2015, '1234 AB', 50000);
  o := pg_temp.order(17, 'B', jsonb_build_object('car', jsonb_build_object('vehicleId', v_car)), 'r53');
  perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, s, case s when 'ready' then pg_temp.all_done(o) when 'paid' then '{"how":"cash"}' else '{}' end, 'mech6-r53' || s) from unnest(array['yes', 'arrived', 'ready', 'paid']) s;
  update explorer.service_log set cost = 1 where order_id = o; perform pg_temp.is((pg_temp.o(o)).bill_jmd, 8000::numeric, 'the bill stays'); delete from explorer.service_log where order_id = o;
  perform partners.run_orders(); perform pg_temp.is((select count(*) from explorer.service_log where order_id = o), 0::bigint, 'it doesn''t come back'); perform pg_temp.is(pg_temp.state(o), 'done', 'the order is still there');
end $$;
-- The shop calls it off: four reasons, manager or owner (26).
do $$
declare r text; o uuid; n int := 0;
begin
  foreach r in array array['part_didnt_come', 'mechanic_out', 'closed_that_day', 'something_else'] loop
    n := n + 1; o := pg_temp.order(17 + (n + 1) / 2, 'A', jsonb_build_object('services', '[{"service":"tyre_repair","price":1500.55}]'::jsonb, 'at', pg_temp.hour(6 + n)), 'r26-' || r); perform pg_temp.shop(3, o, 'yes');
    perform pg_temp.refused(format('select pg_temp.shop(3, %L, ''cancel'', %L)', o, jsonb_build_object('reason', r)), 'PT403', 'not_allowed', 'staff'); perform pg_temp.shop(2, o, 'cancel', jsonb_build_object('reason', r));
    perform pg_temp.is(pg_temp.state(o), 'shop_cancelled', r); perform pg_temp.is((pg_temp.o(o)).reason, r, 'the reason'); if (select words || title from partners.job_notice where order_id = o and channel = 'plug' and kind = 'shop_cancelled') is null then raise exception '% wasn''t told', r; end if;
  end loop;
  perform pg_temp.refused(format('select pg_temp.shop(2, %L, ''cancel'', ''{"reason":"bored"}'')', (select id from partners.job_order x where x.state = 'asked' and x.location_id = pg_temp.l('A') limit 1)), 'PT409', null, 'before a yes');
end $$;
set constraints all immediate;
rollback;
\echo mechanics rules ok
