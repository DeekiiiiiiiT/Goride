-- Roam Plug mechanics, slice 3: orders from sent to paid (docs/plans/plug-mechanics.md section 11: tests 7, 12 to 27, 31, 37, 40, 42, 45, 46, 49, 50). Rolled back.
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('6a7a7f00-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 1 owner, 2 manager, 3 staff, 4 a second garage's owner; 11 to 20 customers.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'mech3-check-' || n || '@local.test' from generate_series(1, 20) n;
insert into explorer.profile (user_id, display_name, country) select pg_temp.id(n), 'Person ' || n, 'JM' from generate_series(11, 20) n on conflict (user_id) do nothing;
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
  v := partners.join_business(pg_temp.id(p_user), jsonb_build_object('business', jsonb_build_object('name', 'Mech3 ' || p, 'phone', '876-555-0100', 'email', 'm@local.test', 'parish', 'Kingston'),
    'shop', jsonb_build_object('name', 'Garage ' || p, 'parish', 'Kingston', 'lat', p_lat, 'lng', -76.5, 'address', p_user || ' Check Road', 'phone', '876-555-0101', 'hours', (select jsonb_object_agg(d, '["00:00","24:00"]'::jsonb) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d)),
    'sections', '["mechanics"]'::jsonb), 'mech3-join-' || p);
  insert into made values (p, (v ->> 'businessId')::uuid, (v ->> 'shopId')::uuid);
  insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
    select v_photo, pg_temp.b(p), 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '.jpg', 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '-s.jpg', 9, 9, 9, 'mech3-' || p, 'x', pg_temp.id(1), now(), 'yes', now();
  insert into partners.shop_photo (location_id, business_id, photo_id) values (pg_temp.l(p), pg_temp.b(p), v_photo);
  perform partners.save_services(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"services":[{"service":"oil_filter","on":true,"mode":"set","car":8000,"suv":9500,"parts":"included","note":"4 litres"},{"service":"tyre_repair","on":true,"mode":"set","car":1500.55,"parts":"none"},{"service":"brakes","on":true,"mode":"look"}]}', 'mech3-serve-' || p);
  perform partners.set_orders(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"on":true,"problems":true,"fee":2500,"feeOff":true,"carsAnHour":20}', 'mech3-on-' || p);
end $$;
do $$ begin perform pg_temp.garage('A', 1, 17.985); perform pg_temp.garage('B', 4, 17.995); end $$;
do $$
declare p text;
begin
  foreach p in array array['A', 'B'] loop
    perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(p), 'approve', null, 'mech3-approve-' || p);
    perform partners.admin_check_shop(pg_temp.id(9), pg_temp.l(p), 'ok', null, partners.plug_print(pg_temp.loc(p)), null, 'mech3-check-' || p);
    if not exists (select 1 from partners.on_plug_orders o where o.shop_id = pg_temp.l(p)) then raise exception 'garage % takes no orders: %', p, partners.garage_checklist(pg_temp.loc(p)); end if;
  end loop;
end $$;
insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.b('A'), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.b('A'), pg_temp.id(3), 'staff', pg_temp.id(1));
update auth.users set raw_user_meta_data = '{"full_name":"Sam Staff","name":"Sam Staff"}' where id = pg_temp.id(3);

-- The hour n hours from now, on the hour.
create function pg_temp.hour(n int) returns timestamptz language sql as $$ select date_trunc('hour', now()) + make_interval(hours => n) $$;
create function pg_temp.order(p_user int, p_shop text, d jsonb, k text) returns uuid language sql as $$
  select (partners.plug_place_order(pg_temp.id(p_user), jsonb_build_object('place', pg_temp.place(p_shop), 'size', 'car', 'services', '[{"service":"oil_filter","price":8000}]'::jsonb, 'at', pg_temp.hour(6), 'name', 'Kerry Blackstock', 'phone', '876-555-0177',
    'car', jsonb_build_object('make', 'Toyota', 'model', 'Axio', 'year', 2015, 'plate', '12' || p_user || ' QX')) || d, 'mech3-order-' || k) ->> 'id')::uuid $$;
create function pg_temp.shop(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.shop_order_step(pg_temp.id(p_user), pg_temp.b('A'), p_order, p_step, d, 'mech3-' || gen_random_uuid()) $$;
create function pg_temp.mine(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.plug_order_step(pg_temp.id(p_user), p_order, p_step, d, 'mech3-' || gen_random_uuid()) $$;
create function pg_temp.o(p_order uuid) returns partners.job_order language sql as $$ select x from partners.job_order x where x.id = p_order $$;
create function pg_temp.state(p_order uuid) returns text language sql as $$ select state from partners.job_order where id = p_order $$;
create function pg_temp.told(p_order uuid, p_channel text) returns text language sql as $$ select string_agg(kind, ',' order by created_at, kind) from (select distinct on (kind) kind, created_at from partners.job_notice where order_id = p_order and channel = p_channel) x $$;
create function pg_temp.all_done(p_order uuid) returns jsonb language sql as $$ select jsonb_build_object('jobs', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'done', true)), '[]')) from partners.job_line x where x.order_id = p_order and x.answer = 'yes' $$;
-- Moves every time of an order back.
create function pg_temp.ago(p_order uuid, p interval) returns void language sql as $$ update partners.job_order set asked_at = asked_at - p, answer_by = answer_by - p, come_at = come_at - p, offer_until = offer_until - p, answered_at = answered_at - p, accepted_at = accepted_at - p,
  arrived_at = arrived_at - p, ready_at = ready_at - p, moved_at = moved_at - p, ended_at = ended_at - p where id = p_order $$;

-- Only the server calls these, and nobody reads the tables.
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname in ('order_agreed', 'order_bill', 'tell_orderer', 'tell_garage', 'end_order', 'erase_order', 'end_late_orders', 'lock_order', 'offer_time', 'answer_time', 'order_json', 'shop_order_json', 'run_orders', 'let_go_of_orders',
      'take_job_notices', 'finish_job_notice', 'plug_place_order', 'plug_order_step', 'shop_order_step', 'plug_my_orders', 'shop_order', 'shop_orders', 'shop_order_times', 'shop_order_totals', 'new_orders', 'home_tiles', 'clean_business') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception '% is open', r.proname; end if;
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute')::text, (r.proname in ('take_job_notices', 'finish_job_notice', 'plug_place_order', 'plug_order_step', 'shop_order_step', 'plug_my_orders', 'shop_order', 'shop_orders', 'shop_order_times', 'shop_order_totals', 'new_orders', 'home_tiles'))::text, r.proname || ' for the server');
  end loop;
  for r in select unnest(array['job_order', 'job_quote', 'job_line', 'job_event', 'job_notice']) as t loop
    perform pg_temp.is((has_table_privilege('service_role', 'partners.' || r.t, 'select') or has_table_privilege('authenticated', 'partners.' || r.t, 'select') or has_table_privilege('anon', 'partners.' || r.t, 'select'))::text, 'false', r.t);
  end loop;
end $$;

-- The whole set-price road, with the saved car: into its history once (7, 17, 19).
do $$
declare v_car uuid := pg_temp.id(700); o uuid; j jsonb; v_log explorer.service_log; v_key text := 'mech3-twice-1';
begin
  insert into explorer.user_vehicle (id, user_id, make, model, year, plate, starting_odometer) values (v_car, pg_temp.id(11), 'Toyota', 'Axio', 2015, '1234 AB', 50000);
  insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (pg_temp.id(11), v_car, 50000, 'start', now() - interval '40 days');
  o := (partners.plug_place_order(pg_temp.id(11), jsonb_build_object('place', pg_temp.place('A'), 'size', 'car', 'services', '[{"service":"oil_filter","price":8000},{"service":"tyre_repair","price":1500.55}]'::jsonb, 'at', pg_temp.hour(6), 'name', 'Kerry Blackstock', 'phone', '876-555-0177', 'car', jsonb_build_object('vehicleId', v_car)), v_key) ->> 'id')::uuid;
  perform pg_temp.is((partners.plug_place_order(pg_temp.id(11), '{}', v_key) ->> 'id')::uuid, o, 'the same tap again');
  perform pg_temp.is((pg_temp.o(o)).agreed_jmd, 9500.55, 'agreed');
  j := partners.shop_order(pg_temp.id(3), pg_temp.b('A'), o) -> 'order';
  perform pg_temp.is(j ->> 'customer', 'Kerry', 'the first name only');
  if j ->> 'phone' is not null or j ->> 'plate' is not null or j::text like '%Blackstock%' or j::text like '%0177%' or j::text like '%1234%' then raise exception 'too much before a yes: %', j; end if;
  perform pg_temp.is(jsonb_array_length(partners.shop_orders(pg_temp.id(3), pg_temp.b('A'), null, 'open', '1234 ab', null, null) -> 'orders'), 0, 'a plate finds nothing before a yes');
  perform pg_temp.is(jsonb_array_length(partners.shop_orders(pg_temp.id(3), pg_temp.b('A'), null, 'open', (pg_temp.o(o)).code, null, null) -> 'orders'), 1, 'its number does');
  perform pg_temp.shop(3, o, 'yes');
  j := partners.shop_order(pg_temp.id(3), pg_temp.b('A'), o) -> 'order';
  perform pg_temp.is(j ->> 'customer', 'Kerry Blackstock', 'the full name after a yes'); perform pg_temp.is(j ->> 'plate', '1234 AB', 'the plate after a yes');
  perform pg_temp.is(jsonb_array_length(partners.shop_orders(pg_temp.id(3), pg_temp.b('A'), null, 'open', '1234 ab', null, null) -> 'orders'), 1, 'and now the plate finds it');
  perform pg_temp.is(pg_temp.refused(format('select pg_temp.shop(2, %L, %L)', o, 'yes'), 'PT409', 'moved', 'a second yes'), 'Sam Staff already said yes.', 'says who');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L)', o, 'start'), 'PT409', 'moved', 'start before it is there');
  perform pg_temp.shop(3, o, 'arrived', '{"odometer":52000}');
  perform pg_temp.refused(format('select pg_temp.mine(11, %L, %L)', o, 'cancel'), 'PT409', 'too_late', 'cancel at the shop');
  perform pg_temp.shop(3, o, 'start'); perform pg_temp.shop(2, o, 'ready', pg_temp.all_done(o));
  perform pg_temp.is((pg_temp.o(o)).bill_jmd, 9500.55, 'the bill');
  perform pg_temp.shop(3, o, 'not_ready'); perform pg_temp.is((pg_temp.o(o)).bill_jmd, null::numeric, 'no bill again'); perform pg_temp.is((select count(*)::int from partners.job_line where order_id = o and done is not null), 0, 'and nothing done');
  perform pg_temp.shop(2, o, 'ready', pg_temp.all_done(o)); perform pg_temp.shop(3, o, 'paid', '{"how":"cash"}');
  set constraints all immediate; set constraints all deferred;
  select * into v_log from explorer.service_log where order_id = o;
  perform pg_temp.is(v_log.jobs, array['oil', 'oil_filter', 'puncture_repair'], 'codes in the history'); perform pg_temp.is(v_log.cost, 9500.55, 'its cost'); perform pg_temp.is(v_log.odometer, 52000::numeric, 'its odometer'); perform pg_temp.is(v_log.money, null::text, 'their own money');
  perform partners.order_to_history(o); perform pg_temp.is((select count(*)::int from explorer.service_log where user_id = pg_temp.id(11)), 1, 'once');
  perform pg_temp.is((select count(*)::int from explorer.odometer_reading where vehicle_id = v_car), 2, 'one reading more');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L)', o, 'not_ready'), 'PT409', 'moved', 'after it is paid');
  perform pg_temp.is(pg_temp.told(o, 'plug'), 'yes,arrived,ready', 'what the customer heard');
  perform pg_temp.is((select count(*)::int from explorer.notification where user_id = pg_temp.id(11) and kind = 'orders'), 4, 'their alerts, ready twice');
  j := partners.shop_order_totals(pg_temp.id(2), pg_temp.b('A'), null, partners.today(pg_temp.b('A')), partners.today(pg_temp.b('A')));
  perform pg_temp.is(j ->> 'jobs' || '/' || (j ->> 'bills'), '1/9500.55', 'the totals');
  perform pg_temp.refused(format('select partners.shop_order_totals(%L, %L, null, current_date, current_date)', pg_temp.id(3), pg_temp.b('A')), 'PT403', 'not_allowed', 'totals for staff');
  perform pg_temp.is((partners.plug_my_orders(pg_temp.id(11), o) -> 0 -> 'bill')::numeric, 9500.55, 'the customer sees it');
  perform pg_temp.is(partners.plug_my_orders(pg_temp.id(12), o), '[]'::jsonb, 'another person does not');
  perform pg_temp.refused(format('select partners.shop_order(%L, %L, %L)', pg_temp.id(4), pg_temp.b('B'), o), 'PT404', 'not_found', 'nor another business');
  perform pg_temp.refused(format('select partners.shop_order(%L, %L, %L)', pg_temp.id(4), pg_temp.b('A'), o), 'PT404', 'not_found', 'nor its people');
  perform pg_temp.refused(format('select partners.shop_order_step(%L, %L, %L, %L, %L, %L)', pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-other-b'), 'PT404', 'not_found', 'nor change it');
  perform pg_temp.refused(format('select pg_temp.mine(12, %L, %L)', o, 'cancel'), 'PT404', 'not_found', 'nor cancel');
end $$;

-- What nobody may be told (20), an older app (45), and who hears it (24).
do $$
declare o uuid; v text; s uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); s3 uuid := gen_random_uuid(); j jsonb;
begin
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s, pg_temp.id(3), now(), now()), (s2, pg_temp.id(2), now(), now()), (s3, pg_temp.id(1), now(), now());
  perform partners.save_phone(pg_temp.id(3), s, repeat('a', 60), partners.jobs_app()); perform partners.save_phone(pg_temp.id(2), s2, repeat('b', 60), partners.jobs_app() - 1);
  o := pg_temp.order(12, 'A', '{"services":[{"service":"oil_filter","price":8000},{"service":"brakes","price":null}],"fee":2500,"problem":{"area":"brakes","words":"Grinding secret noise","canDrive":true}}', 'heard');
  perform pg_temp.is((select string_agg(channel || right(user_id::text, 1), ',' order by channel, user_id) from partners.job_notice where order_id = o), 'email1,email2,phone3', 'owner and manager by email, the new app on the phone');
  select string_agg(title || ' ' || words || ' ' || link, ' ') into v from partners.job_notice where order_id = o;
  if v ~ '(Kerry|Blackstock|0177|QX|secret|Grinding)' then raise exception 'an alert says too much: %', v; end if;
  if v !~ 'Something''s wrong and 2 more, ' then raise exception 'an alert says what: %', v; end if;
  update partners.job_notice set next_try_at = now() + interval '1 day' where order_id is distinct from o and done_at is null;
  j := partners.take_job_notices(25);
  perform pg_temp.is(jsonb_array_length(j), 3, 'three to send'); if j::text ~ '(Kerry|Blackstock|0177|QX)' then raise exception 'sent too much: %', j; end if;
  perform pg_temp.is(partners.take_job_notices(25), '[]'::jsonb, 'not taken twice');
  -- Tried 5 times, then left as failed.
  for n in 1..4 loop update partners.job_notice set next_try_at = now() where order_id = o; perform pg_temp.is(jsonb_array_length(partners.take_job_notices(25)), 3, 'try ' || n + 1); end loop;
  update partners.job_notice set next_try_at = now() where order_id = o; perform pg_temp.is(partners.take_job_notices(25), '[]'::jsonb, 'no sixth');
  -- Moved on: what's no longer true isn't sent.
  update partners.job_notice set tries = 0, next_try_at = now() where order_id = o; perform pg_temp.mine(12, o, 'cancel'); perform pg_temp.is((select string_agg(distinct x ->> 'kind', ',') from jsonb_array_elements(partners.take_job_notices(25)) x), 'cancelled', 'only the cancel');
  -- A cancelled order is empty at once, with the timer off (46).
  j := partners.shop_order(pg_temp.id(1), pg_temp.b('A'), o) -> 'order'; if j::text ~ '(Kerry|Blackstock|0177|QX|secret)' then raise exception 'left behind: %', j; end if;
  perform pg_temp.is((pg_temp.o(o)).problem_area, 'brakes', 'where it was stays');
  -- Someone taken off the team hears nothing.
  update partners.member set status = 'removed', removed_at = now() where user_id = pg_temp.id(3) and business_id = pg_temp.b('A');
  o := pg_temp.order(13, 'A', '{}', 'heard2'); perform pg_temp.is((select count(*)::int from partners.job_notice where order_id = o and channel = 'phone'), 0, 'a removed member');
  update partners.member set status = 'active', removed_at = null where user_id = pg_temp.id(3) and business_id = pg_temp.b('A');
  perform pg_temp.mine(13, o, 'cancel');
end $$;

-- What the database never saves (12, 40).
do $$
declare o uuid; q uuid := pg_temp.id(800); a uuid := pg_temp.id(801); w uuid := pg_temp.id(802);
begin
  o := pg_temp.order(14, 'A', '{}', 'sums'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived');
  perform pg_temp.refused(format('update partners.job_order set agreed_jmd = 1 where id = %L', o), '23514', null, 'agreed made up');
  perform pg_temp.refused(format('update partners.job_line set total_jmd = 9000 where order_id = %L', o), '23514', null, 'an agreed price changed');
  insert into partners.job_quote (id, order_id, no, sent_by) values (q, o, 1, pg_temp.id(3));
  insert into partners.job_line (id, order_id, quote_id, kind, words, total_jmd, urgency) values (a, o, q, 'brakes', 'New front pads', 6000, 'unsafe'), (w, o, q, 'steering', 'Steering rack', 40000, 'soon');
  perform pg_temp.refused(format('update partners.job_line set answer = %L where id = %L', 'yes', a), '23514', null, 'a tick by the shop');
  perform pg_temp.refused(format('update partners.job_line set done = %L, billed_jmd = 6000 where id = %L', 'yes', a), '23514', null, 'done, never agreed');
  update partners.job_quote set state = 'answered', answered_at = now(), answered_by = pg_temp.id(14) where id = q; update partners.job_line set answer = case id when a then 'yes' else 'no' end where quote_id = q;
  perform pg_temp.refused('select 1', '23514', null, 'agreed must follow');
  raise exception 'undo this one';
  exception when others then if sqlerrm <> 'undo this one' then raise; end if;
end $$;
do $$
declare o uuid; q uuid := pg_temp.id(810); a uuid := pg_temp.id(811);
begin
  o := pg_temp.order(14, 'A', '{"fee":2500,"problem":{"area":"brakes","words":"It squeals a lot","canDrive":true}}', 'sums2'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived');
  insert into partners.job_quote (id, order_id, no) values (q, o, 1); insert into partners.job_line (id, order_id, quote_id, kind, words, total_jmd, urgency) values (a, o, q, 'brakes', 'New front pads', 6000, 'unsafe');
  update partners.job_quote set state = 'answered', answered_at = now(), answered_by = pg_temp.id(14) where id = q; update partners.job_line set answer = 'yes' where id = a; update partners.job_order set agreed_jmd = partners.order_agreed(id) where id = o;
  set constraints all immediate; set constraints all deferred;
  perform pg_temp.is((pg_temp.o(o)).agreed_jmd, 16500::numeric, 'agreed with the fee');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'ready', '{"jobs":[]}'), 'PT409', 'jobs_changed', 'jobs left out');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'ready', (select jsonb_build_object('jobs', jsonb_agg(jsonb_build_object('id', id, 'done', true, 'price', total_jmd + 1))) from partners.job_line where order_id = o)), 'PT422', null, 'more than agreed');
  -- The fixed problem takes the fee off; the oil change was lowered.
  perform pg_temp.shop(3, o, 'ready', (select jsonb_build_object('jobs', jsonb_agg(jsonb_build_object('id', id, 'done', true, 'price', case when id = a then 6000 else 7000 end))) from partners.job_line where order_id = o));
  set constraints all immediate; set constraints all deferred;
  perform pg_temp.is((pg_temp.o(o)).bill_jmd, 13000::numeric, 'the fee is off');
  perform pg_temp.refused(format('update partners.job_order set bill_jmd = 12999 where id = %L', o), '23514', null, 'a bill below the sum'); perform pg_temp.refused(format('update partners.job_order set bill_jmd = 16500 where id = %L', o), '23514', null, 'a bill above it');
  perform pg_temp.shop(3, o, 'not_ready');
  -- Not done: the fee is back. An oil change doesn't take it off.
  perform pg_temp.shop(3, o, 'ready', (select jsonb_build_object('jobs', jsonb_agg(jsonb_build_object('id', id, 'done', id <> a, 'why', case when id = a then 'no_part' end))) from partners.job_line where order_id = o));
  set constraints all immediate; set constraints all deferred;
  perform pg_temp.is((pg_temp.o(o)).bill_jmd, 10500::numeric, 'the fee is back');
  -- The customer finishes it themself (R27b).
  perform pg_temp.mine(14, o, 'have_car'); perform pg_temp.is(pg_temp.state(o) || (pg_temp.o(o)).paid_how, 'donenot_said', 'I have my car back');
end $$;

-- No, with each reason; another time and changing it, from each side (14, 15).
do $$
declare o uuid; r text; j jsonb;
begin
  foreach r in array array['fully_booked', 'no_part', 'cant_do', 'not_this_car'] loop
    o := pg_temp.order(15 + (r in ('cant_do', 'not_this_car'))::int, 'A', '{}', 'no-' || r); perform pg_temp.shop(3, o, 'no', jsonb_build_object('reason', r)); perform pg_temp.is(pg_temp.state(o) || (pg_temp.o(o)).reason, 'refused' || r, 'no');
  end loop;
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', pg_temp.order(15, 'A', '{}', 'no-bad'), 'no', '{"reason":"because"}'), '23514', null, 'a made-up reason');
  o := (select id from partners.job_order where user_id = pg_temp.id(15) and ended_at is null);
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'time', jsonb_build_object('at', pg_temp.hour(6))), 'PT422', null, 'the same time');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'time', jsonb_build_object('at', pg_temp.hour(0))), 'PT409', 'time_gone', 'too soon');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'time', jsonb_build_object('at', pg_temp.hour(8) + interval '7 minutes')), 'PT409', 'time_gone', 'not on the hour');
  perform pg_temp.shop(3, o, 'time', jsonb_build_object('at', pg_temp.hour(8))); perform pg_temp.is(pg_temp.state(o), 'offered', 'another time');
  perform pg_temp.is((pg_temp.o(o)).offer_until, pg_temp.hour(6), '2 hours before it');
  perform pg_temp.refused(format('select pg_temp.mine(15, %L, %L, %L)', o, 'time', jsonb_build_object('yes', true, 'offer', pg_temp.hour(9))), 'PT409', 'offer_gone', 'a yes to another time than the one offered');
  perform pg_temp.mine(15, o, 'time', jsonb_build_object('yes', true, 'offer', pg_temp.hour(8))); perform pg_temp.is(pg_temp.state(o), 'accepted', 'taken'); perform pg_temp.is((pg_temp.o(o)).come_at, pg_temp.hour(8), 'at the new time');
  -- After the yes: the shop's new time, no: the old one stands.
  perform pg_temp.shop(3, o, 'time', jsonb_build_object('at', pg_temp.hour(10))); perform pg_temp.refused(format('select pg_temp.mine(15, %L, %L, %L)', o, 'time', jsonb_build_object('at', pg_temp.hour(11))), 'PT409', 'offer_open', 'one at a time');
  perform pg_temp.mine(15, o, 'time', jsonb_build_object('yes', false, 'offer', pg_temp.hour(10))); perform pg_temp.is(pg_temp.state(o), 'accepted', 'still on'); perform pg_temp.is((pg_temp.o(o)).come_at, pg_temp.hour(8), 'at the old time');
  -- The customer's, yes by the shop.
  perform pg_temp.mine(15, o, 'time', jsonb_build_object('at', pg_temp.hour(12))); perform pg_temp.is((partners.job_counts(pg_temp.b('A'), null) ->> 'newTime')::int, 1, 'it waits for the shop'); perform pg_temp.shop(3, o, 'time', jsonb_build_object('yes', true, 'offer', pg_temp.hour(12)));
  perform pg_temp.is((pg_temp.o(o)).come_at, pg_temp.hour(12), 'the shop agreed');
  -- Nobody answers: only the offer goes.
  perform pg_temp.mine(15, o, 'time', jsonb_build_object('at', pg_temp.hour(14))); update partners.job_order set offer_until = now() - interval '1 minute' where id = o; perform partners.run_orders();
  perform pg_temp.is(pg_temp.state(o) || coalesce((pg_temp.o(o)).offer_by, '-'), 'accepted-', 'the old time stands');
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'cancel', '{"reason":"mechanic_out"}'), 'PT403', 'not_allowed', 'cancel by staff'); perform pg_temp.shop(2, o, 'cancel', '{"reason":"mechanic_out"}'); perform pg_temp.is(pg_temp.state(o), 'shop_cancelled', 'cancelled by the manager');
  -- No to an offer ends it; no reply too.
  o := pg_temp.order(17, 'A', '{}', 'offer-no'); perform pg_temp.shop(3, o, 'time', jsonb_build_object('at', pg_temp.hour(8))); perform pg_temp.mine(17, o, 'time', jsonb_build_object('yes', false, 'offer', pg_temp.hour(8))); perform pg_temp.is(pg_temp.state(o) || (pg_temp.o(o)).reason, 'cancelledtime_no', 'no to it');
  o := pg_temp.order(17, 'A', '{}', 'offer-late'); perform pg_temp.shop(3, o, 'time', jsonb_build_object('at', pg_temp.hour(8))); update partners.job_order set offer_until = now() - interval '1 minute' where id = o;
  perform pg_temp.is(partners.plug_my_orders(pg_temp.id(17), o) -> 0 ->> 'state', 'no_reply', 'late by the clock, before the timer'); perform partners.run_orders(); perform pg_temp.is(pg_temp.state(o), 'no_reply', 'and after it');
end $$;

-- Limits, each with its own code (18, 50).
do $$
declare o uuid; j jsonb; n int;
begin
  o := pg_temp.order(18, 'A', '{}', 'lim1');
  perform pg_temp.refused('select pg_temp.order(18, ''A'', ''{}'', ''lim2'')', 'PT409', 'already_open', 'the same plate again');
  perform pg_temp.refused('select pg_temp.order(18, ''A'', ''{"car":{"make":"Honda","model":"Fit","plate":"1218QX"}}'', ''lim3'')', 'PT409', 'already_open', 'typed another way');
  perform pg_temp.order(18, 'A', '{"car":{"make":"Honda","model":"Fit","year":2012}}', 'lim4'); perform pg_temp.refused('select pg_temp.order(18, ''A'', ''{"car":{"make":"honda","model":"FIT","year":2012}}'', ''lim5'')', 'PT409', 'already_open', 'without a plate');
  perform pg_temp.order(18, 'B', '{}', 'lim6'); perform pg_temp.refused('select pg_temp.order(18, ''B'', ''{"car":{"make":"Kia","model":"Rio"}}'', ''lim7'')', 'PT409', 'too_many_open', 'a fourth');
  for o in select id from partners.job_order where user_id = pg_temp.id(18) and ended_at is null loop perform pg_temp.mine(18, o, 'cancel'); end loop;
  perform pg_temp.order(18, 'A', '{}', 'lim8'); perform pg_temp.order(18, 'B', '{}', 'lim9'); perform pg_temp.refused('select pg_temp.order(18, ''B'', ''{"car":{"make":"Kia","model":"Rio"}}'', ''lim10'')', 'PT409', 'too_many_today', 'a sixth today');
  perform pg_temp.refused('select pg_temp.order(1, ''A'', ''{}'', ''lim11'')', 'PT409', 'own_business', 'my own shop');
  perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{"services":[{"service":"oil_filter","price":7000}]}'', ''lim12'')', 'PT409', 'price_changed', 'an old price');
  perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{"services":[{"service":"tyre_repair","price":1500.55}],"size":"suv"}'', ''lim13'')', 'PT409', 'service_gone', 'not for this size');
  perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{"services":[{"service":"battery","price":1}]}'', ''lim14'')', 'PT409', 'service_gone', 'not done here');
  perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{"fee":1000,"problem":{"area":"brakes","words":"It squeals","canDrive":true}}'', ''lim15'')', 'PT409', 'price_changed', 'an old fee');
  perform pg_temp.refused(format('select pg_temp.order(19, ''A'', %L, ''lim16'')', jsonb_build_object('at', pg_temp.hour(400))), 'PT409', 'time_gone', 'too far away'); perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{"phone":"12345"}'', ''lim17'')', 'PT422', null, 'a bad phone');
  perform partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"carsAnHour":1}', 'mech3-one'); perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{}'', ''lim18'')', 'PT409', 'time_gone', 'a full hour');
  o := pg_temp.order(19, 'A', jsonb_build_object('at', pg_temp.hour(9)), 'lim19'); perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L, %L)', o, 'time', jsonb_build_object('at', pg_temp.hour(6))), 'PT409', 'hour_full', 'the shop is asked first'); perform pg_temp.shop(3, o, 'time', jsonb_build_object('at', pg_temp.hour(6), 'over', true)); perform pg_temp.mine(19, o, 'cancel');
  perform partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"carsAnHour":20,"on":false}', 'mech3-off'); perform pg_temp.refused('select pg_temp.order(19, ''A'', ''{}'', ''lim20'')', 'PT409', 'not_taking', 'orders off');
  j := partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), jsonb_build_object('on', true, 'closedDays', jsonb_build_array((pg_temp.hour(6) at time zone 'America/Jamaica')::date)), 'mech3-on2'); if (j ->> 'jobsThatDay')::int < 1 then raise exception 'jobs on a day just closed: %', j; end if;
  perform partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"closedDays":[]}', 'mech3-on3');
  for o in select id from partners.job_order where user_id = pg_temp.id(18) and ended_at is null loop perform pg_temp.mine(18, o, 'cancel'); end loop;
  perform pg_temp.refused(format('insert into partners.job_order (business_id, location_id, code, shop_name, country, user_id, car_make, car_model, car_size, car_key, come_at, answer_by, customer_name, customer_phone) select business_id, location_id, code, shop_name, country, %L, car_make, car_model, car_size, %L, come_at, answer_by, %L, %L from partners.job_order where business_id = %L limit 1', pg_temp.id(20), 'x', 'A B', '8765550123', pg_temp.b('A')), '23505', null, 'a number twice in one business');
end $$;

-- Three unanswered turn orders off; on again starts a new count (25). 10 minutes left is said once.
do $$
declare o uuid;
begin
  update partners.location set orders_since = now() - interval '5 hours' where id = pg_temp.l('B');
  for n in 1..2 loop o := pg_temp.order(19, 'B', '{}', 'miss' || n); perform pg_temp.ago(o, make_interval(hours => 5 - n)); perform partners.run_orders(); perform pg_temp.is(pg_temp.state(o), 'no_answer', 'missed'); end loop;
  perform pg_temp.is((pg_temp.loc('B')).orders_on::text, 'true', 'two is fine');
  o := pg_temp.order(20, 'B', '{}', 'miss3'); update partners.job_order set answer_by = now() + interval '8 minutes' where id = o; perform partners.run_orders(); perform partners.run_orders(); perform pg_temp.is((select count(*)::int from partners.job_notice where order_id = o and kind = 'answer_soon' and channel = 'email'), 1, 'soon, once');
  perform pg_temp.ago(o, interval '1 hour'); perform pg_temp.is(partners.plug_my_orders(pg_temp.id(20), o) -> 0 ->> 'state', 'no_answer', 'by the clock');
  perform pg_temp.refused(format('select partners.shop_order_step(%L, %L, %L, %L, %L, %L)', pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-late-yes'), 'PT409', 'moved', 'a yes too late');
  perform partners.run_orders(); perform pg_temp.is((pg_temp.loc('B')).orders_on::text, 'false', 'three turns it off'); perform pg_temp.is((select count(*)::int from partners.job_notice where order_id = o and kind = 'orders_off'), 1, 'the owner is told');
  perform partners.set_orders(pg_temp.id(4), pg_temp.b('B'), pg_temp.l('B'), '{"on":true}', 'mech3-again'); perform partners.run_orders(); perform pg_temp.is((pg_temp.loc('B')).orders_on::text, 'true', 'on stays on');
end $$;

-- Didn't come, by hand and by itself (26). A car left there (37). Ready for 30 days.
do $$
declare o uuid; s text;
begin
  delete from partners.job_order where user_id in (pg_temp.id(19), pg_temp.id(20));
  o := pg_temp.order(19, 'B', '{}', 'gone1'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-gone1');
  update partners.job_order set come_at = now() + interval '90 minutes' where id = o; perform partners.run_orders(); perform partners.run_orders(); perform pg_temp.is(pg_temp.told(o, 'plug'), 'yes,soon', '2 hours before, once');
  perform pg_temp.refused(format('select partners.shop_order_step(%L, %L, %L, %L, %L, %L)', pg_temp.id(4), pg_temp.b('B'), o, 'didnt_come', '{}', 'mech3-gone2'), 'PT409', 'too_soon', 'not yet');
  perform pg_temp.ago(o, interval '3 hours'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'didnt_come', '{}', 'mech3-gone3'); perform pg_temp.is(pg_temp.state(o), 'no_show', 'by hand');
  o := pg_temp.order(19, 'B', '{}', 'gone4'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-gone4'); perform pg_temp.ago(o, interval '20 hours'); perform partners.run_orders(); perform pg_temp.is(pg_temp.state(o), 'accepted', 'not before their next day is over');
  perform pg_temp.ago(o, interval '40 hours'); perform partners.run_orders(); perform pg_temp.is(pg_temp.state(o), 'no_show', 'by itself');
  o := pg_temp.order(20, 'B', '{}', 'left1'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-left1'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'arrived', '{}', 'mech3-left2');
  perform pg_temp.is(platform.account_deletion_check(pg_temp.id(20)) ->> 'blocker', 'car_at_shop', 'the account can''t go');
  perform pg_temp.refused(format('select partners.close_business(%L, %L, %L, %L)', pg_temp.id(4), pg_temp.b('B'), 'Mech3 B', 'mech3-close-b'), 'PT409', 'cars_here', 'nor the business'); perform pg_temp.refused(format('select partners.close_shop(%L, %L, %L, %L)', pg_temp.id(4), pg_temp.b('B'), pg_temp.l('B'), 'mech3-close-s'), 'PT409', 'cars_here', 'nor the shop');
  perform pg_temp.refused(format('select partners.set_section(%L, %L, %L, false, %L)', pg_temp.id(4), pg_temp.b('B'), 'mechanics', 'mech3-sec-b'), 'PT409', null, 'nor Mechanics go off');
  perform pg_temp.ago(o, interval '3 days 1 hour'); perform partners.run_orders(); perform partners.run_orders(); perform pg_temp.is((pg_temp.o(o)).shop_nudges || '/' || (pg_temp.o(o)).customer_nudges, '1/0', 'day 3: the shop');
  perform pg_temp.ago(o, interval '4 days'); perform partners.run_orders(); perform pg_temp.is((pg_temp.o(o)).shop_nudges || '/' || (pg_temp.o(o)).customer_nudges, '1/1', 'day 7: the customer'); perform pg_temp.is(partners.plug_my_orders(pg_temp.id(20), o) -> 0 ->> 'asking', 'true', 'the page asks too');
  perform pg_temp.ago(o, interval '53 days'); perform partners.run_orders(); perform pg_temp.is(pg_temp.state(o), 'closed_quietly', 'day 60'); perform pg_temp.is(platform.account_deletion_check(pg_temp.id(20)) ->> 'canDelete', 'true', 'and now it can');
  o := pg_temp.order(20, 'B', '{}', 'ready1'); foreach s in array array['yes', 'arrived', 'start'] loop perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, s, '{}', 'mech3-r-' || s); end loop; perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'ready', pg_temp.all_done(o), 'mech3-r-ready');
  perform pg_temp.ago(o, interval '7 days 1 hour'); perform partners.run_orders(); perform pg_temp.is((pg_temp.o(o)).shop_nudges || '/' || (pg_temp.o(o)).customer_nudges, '2/1', 'ready, day 7'); perform pg_temp.ago(o, interval '23 days'); perform partners.run_orders(); perform pg_temp.is(pg_temp.state(o), 'closed_quietly', 'ready for 30 days');
  perform pg_temp.is((select count(*)::int from explorer.service_log where order_id = o), 0, 'nothing in the history'); perform pg_temp.is(partners.shop_order_totals(pg_temp.id(4), pg_temp.b('B'), null, current_date - 60, current_date + 1) ->> 'jobs', '0', 'nor in the totals');
  -- Erased 30 days after (21).
  if (pg_temp.o(o)).customer_name is null then raise exception 'erased too soon'; end if; perform pg_temp.ago(o, interval '31 days'); perform partners.run_orders(); if (pg_temp.o(o)).customer_name is not null or (pg_temp.o(o)).plate is not null then raise exception 'not erased'; end if;
end $$;

-- A lower or silly odometer (27), money of another country (31), and the biggest order (42).
do $$
declare v_car uuid := pg_temp.id(700); o uuid; q uuid; v_log explorer.service_log; n int; k int := 0;
begin
  foreach n in array array[1000, 900000] loop
    o := pg_temp.order(11, 'B', jsonb_build_object('car', jsonb_build_object('vehicleId', v_car)), 'odo' || n);
    perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-odo1' || n); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'arrived', jsonb_build_object('odometer', n), 'mech3-odo2' || n); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'ready', pg_temp.all_done(o), 'mech3-odo3' || n);
    if n > 1000 then update explorer.profile set country = 'US' where user_id = pg_temp.id(11) and exists (select 1 from geo.country where code = 'US' and currency is not null); end if;
    perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'paid', '{"how":"card"}', 'mech3-odo4' || n); select * into v_log from explorer.service_log where order_id = o;
    perform pg_temp.is(v_log.cost, 8000::numeric, 'the service is there'); perform pg_temp.is(v_log.odometer, null::numeric, 'without ' || n);
    if n > 1000 and exists (select 1 from geo.country where code = 'US' and currency is not null) and v_log.money is null then raise exception 'other money isn''t said'; end if;
  end loop;
  update explorer.profile set country = 'JM' where user_id = pg_temp.id(11);
  o := pg_temp.order(11, 'B', jsonb_build_object('car', jsonb_build_object('vehicleId', v_car)), 'big'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'yes', '{}', 'mech3-big1'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'arrived', '{}', 'mech3-big2');
  for n in 1..3 loop
    insert into partners.job_quote (order_id, no) values (o, n) returning id into q;
    insert into partners.job_line (order_id, quote_id, sort, kind, words, total_jmd, urgency) select o, q, x.s, x.code, 'Work ' || x.s || ' ' || repeat('w', 60), 100, 'soon' from (select code, row_number() over (order by (sort * n * 7) % 29, code) as s from partners.service_kind) x where x.s <= 12;
    update partners.job_quote set state = 'answered', answered_at = now(), answered_by = pg_temp.id(11) where id = q; update partners.job_line set answer = 'yes' where quote_id = q;
  end loop;
  update partners.job_order set agreed_jmd = partners.order_agreed(id) where id = o; perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'ready', pg_temp.all_done(o), 'mech3-big3'); perform partners.shop_order_step(pg_temp.id(4), pg_temp.b('B'), o, 'paid', '{"how":"transfer"}', 'mech3-big4');
  set constraints all immediate; set constraints all deferred;
  select * into v_log from explorer.service_log where order_id = o; perform pg_temp.is(v_log.cost, 11600::numeric, 'every job billed'); perform pg_temp.is(cardinality(v_log.jobs), (select count(distinct c)::int from partners.job_line x join partners.service_kind y on y.code = x.kind, unnest(y.log_codes) c where x.order_id = o), 'every code');
end $$;

-- A shop leaves Roam Plug, a business is suspended (30), an account goes (22), a business closes and a year passes (49).
do $$
declare a uuid; c uuid; h uuid;
begin
  delete from partners.job_order where business_id = pg_temp.b('A') and ended_at is null;
  a := pg_temp.order(16, 'A', '{}', 'off1'); c := pg_temp.order(17, 'A', '{}', 'off2'); perform pg_temp.shop(3, c, 'yes');
  update partners.location set on_plug = false where id = pg_temp.l('A'); perform pg_temp.is(pg_temp.state(a) || pg_temp.state(c), 'shop_leftaccepted', 'off Roam Plug: only what had no yes'); update partners.location set on_plug = true where id = pg_temp.l('A');
  h := pg_temp.order(14, 'A', '{}', 'off3'); perform pg_temp.shop(3, h, 'yes'); perform pg_temp.shop(3, h, 'arrived');
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b('A'), 'suspend', 'A check', 'mech3-suspend'); perform pg_temp.is(pg_temp.state(c) || pg_temp.state(h), 'shop_leftat_shop', 'suspended'); if pg_temp.told(h, 'plug') not like '%collect%' then raise exception 'not told to collect'; end if;
  perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L)', h, 'start'), 'PT423', 'suspended', 'no new work'); perform pg_temp.shop(3, h, 'ready', pg_temp.all_done(h)); perform pg_temp.shop(3, h, 'paid', '{"how":"cash"}'); perform pg_temp.is(pg_temp.state(h), 'done', 'the car goes home');
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b('A'), 'reopen', 'All good', 'mech3-reopen');
  -- The account goes: open orders end, the rest stays without a person.
  a := pg_temp.order(14, 'A', '{}', 'acc1'); delete from explorer.profile where user_id = pg_temp.id(14); perform pg_temp.is(pg_temp.state(a), 'cancelled', 'cancelled first');
  if exists (select 1 from partners.job_order o where o.id in (a, h) and (o.user_id is not null or o.customer_name is not null or o.plate is not null or o.problem_words is not null)) then raise exception 'left behind after the account'; end if; perform pg_temp.is((pg_temp.o(h)).bill_jmd, 8000::numeric, 'the shop keeps its bill');
  -- The business closes; a year later only the customer's own order is left, with its name.
  a := pg_temp.order(16, 'A', '{}', 'end1'); perform partners.close_business(pg_temp.id(1), pg_temp.b('A'), 'Mech3 A', 'mech3-close-a'); perform pg_temp.is(pg_temp.state(a), 'shop_left', 'closed');
  update partners.business set cleanup_started_at = now() where id = pg_temp.b('A');
  for n in 1..200 loop exit when partners.clean_business(pg_temp.b('A'), 50) = 0; end loop;
  if exists (select 1 from partners.job_order where business_id = pg_temp.b('A')) or exists (select 1 from partners.location where business_id = pg_temp.b('A')) or exists (select 1 from partners.job_order where id = h) then raise exception 'the clean-up left something'; end if;
  perform pg_temp.is(partners.plug_my_orders(pg_temp.id(16), a) -> 0 -> 'shop', '{"name":"Garage A"}'::jsonb, 'the name and nothing else');
end $$;
set constraints all immediate;
rollback;
\echo mechanics orders ok
