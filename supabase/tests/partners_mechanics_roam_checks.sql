-- Roam Plug mechanics, slice 5: something's wrong, and Roam's side of orders (docs/plans/plug-mechanics.md section 11: tests 20, 21, 28, 30, 32, 53). Rolled back.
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('6b7b8f00-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 1 owner, 2 manager, 3 staff, 4 a second garage's owner; 11 to 20 customers.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'mech5-check-' || n || '@local.test' from generate_series(1, 20) n;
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
  v := partners.join_business(pg_temp.id(p_user), jsonb_build_object('business', jsonb_build_object('name', 'Mech5 ' || p, 'phone', '876-555-0100', 'email', 'm@local.test', 'parish', 'Kingston'),
    'shop', jsonb_build_object('name', 'Garage ' || p, 'parish', 'Kingston', 'lat', p_lat, 'lng', -76.5, 'address', p_user || ' Check Road', 'phone', '876-555-0101', 'hours', (select jsonb_object_agg(d, '["00:00","24:00"]'::jsonb) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d)),
    'sections', '["mechanics"]'::jsonb), 'mech5-join-' || p);
  insert into made values (p, (v ->> 'businessId')::uuid, (v ->> 'shopId')::uuid);
  insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
    select v_photo, pg_temp.b(p), 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '.jpg', 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '-s.jpg', 9, 9, 9, 'mech5-' || p, 'x', pg_temp.id(1), now(), 'yes', now();
  insert into partners.shop_photo (location_id, business_id, photo_id) values (pg_temp.l(p), pg_temp.b(p), v_photo);
  perform partners.save_services(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"services":[{"service":"oil_filter","on":true,"mode":"set","car":8000,"suv":9500,"parts":"included","note":"4 litres"},{"service":"tyre_repair","on":true,"mode":"set","car":1500.55,"parts":"none"},{"service":"brakes","on":true,"mode":"look"}]}', 'mech5-serve-' || p);
  perform partners.set_orders(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"on":true,"problems":true,"fee":2500,"feeOff":true,"carsAnHour":20}', 'mech5-on-' || p);
end $$;
do $$ begin perform pg_temp.garage('A', 1, 17.985); perform pg_temp.garage('B', 4, 17.995); end $$;
do $$
declare p text;
begin
  foreach p in array array['A', 'B'] loop
    perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(p), 'approve', null, 'mech5-approve-' || p);
    perform partners.admin_check_shop(pg_temp.id(9), pg_temp.l(p), 'ok', null, partners.plug_print(pg_temp.loc(p)), null, 'mech5-check-' || p);
    if not exists (select 1 from partners.on_plug_orders o where o.shop_id = pg_temp.l(p)) then raise exception 'garage % takes no orders: %', p, partners.garage_checklist(pg_temp.loc(p)); end if;
  end loop;
end $$;
insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.b('A'), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.b('A'), pg_temp.id(3), 'staff', pg_temp.id(1));
update auth.users set raw_user_meta_data = '{"full_name":"Sam Staff","name":"Sam Staff"}' where id = pg_temp.id(3);

-- The hour n hours from now, on the hour.
create function pg_temp.hour(n int) returns timestamptz language sql as $$ select date_trunc('hour', now()) + make_interval(hours => n) $$;
create function pg_temp.order(p_user int, p_shop text, d jsonb, k text) returns uuid language sql as $$
  select (partners.plug_place_order(pg_temp.id(p_user), jsonb_build_object('place', pg_temp.place(p_shop), 'size', 'car', 'services', '[{"service":"oil_filter","price":8000}]'::jsonb, 'at', pg_temp.hour(6), 'name', 'Kerry Blackstock', 'phone', '876-555-0177',
    'car', jsonb_build_object('make', 'Toyota', 'model', 'Axio', 'year', 2015, 'plate', '12' || p_user || ' QX')) || d, 'mech5-order-' || k) ->> 'id')::uuid $$;
create function pg_temp.shop(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.shop_order_step(pg_temp.id(p_user), pg_temp.b('A'), p_order, p_step, d, 'mech5-' || gen_random_uuid()) $$;
create function pg_temp.mine(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.plug_order_step(pg_temp.id(p_user), p_order, p_step, d, 'mech5-' || gen_random_uuid()) $$;
create function pg_temp.o(p_order uuid) returns partners.job_order language sql as $$ select x from partners.job_order x where x.id = p_order $$;
create function pg_temp.state(p_order uuid) returns text language sql as $$ select state from partners.job_order where id = p_order $$;
create function pg_temp.told(p_order uuid, p_channel text) returns text language sql as $$ select string_agg(kind, ',' order by created_at, kind) from (select distinct on (kind) kind, created_at from partners.job_notice where order_id = p_order and channel = p_channel) x $$;
create function pg_temp.all_done(p_order uuid) returns jsonb language sql as $$ select jsonb_build_object('jobs', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'done', true)), '[]')) from partners.job_line x where x.order_id = p_order and x.answer = 'yes' and not exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and n.answer = 'yes') $$;
-- Moves every time of an order back.
create function pg_temp.ago(p_order uuid, p interval) returns void language sql as $$ update partners.job_order set asked_at = asked_at - p, answer_by = answer_by - p, come_at = come_at - p, offer_until = offer_until - p, answered_at = answered_at - p, accepted_at = accepted_at - p,
  arrived_at = arrived_at - p, ready_at = ready_at - p, moved_at = moved_at - p, ended_at = ended_at - p where id = p_order $$;

create function pg_temp.photo(p_user int, p_order uuid, k text) returns uuid language plpgsql as $$
declare v jsonb := partners.start_job_photo(pg_temp.id(p_user), case when p_order is not null then pg_temp.b('A') end, p_order, '{"big":"webp","small":"webp","width":900,"height":600,"bytes":5000}', 'mech5-photo-' || k || '|x');
begin
  return (partners.finish_job_photo(pg_temp.id(p_user), (v ->> 'photoId')::uuid) ->> 'id')::uuid;
end $$;
create function pg_temp.send(p_user int, p_order uuid, p_jobs jsonb) returns uuid language sql as $$ select (partners.shop_send_prices(pg_temp.id(p_user), pg_temp.b('A'), p_order, jsonb_build_object('jobs', p_jobs), 'mech5-' || gen_random_uuid()) ->> 'listId')::uuid $$;
create function pg_temp.back(p_user int, p_order uuid, p_list uuid) returns jsonb language sql as $$ select partners.shop_take_back(pg_temp.id(p_user), pg_temp.b('A'), p_order, p_list, 'mech5-' || gen_random_uuid()) $$;
create function pg_temp.tick(p_user int, p_order uuid, p_list uuid, p_yes uuid[], p_total numeric) returns jsonb language sql as $$ select partners.plug_answer_prices(pg_temp.id(p_user), p_order, p_list, jsonb_build_object('yes', to_jsonb(p_yes), 'total', p_total), 'mech5-' || gen_random_uuid()) $$;
create function pg_temp.line(p_list uuid, p_words text) returns uuid language sql as $$ select id from partners.job_line where quote_id = p_list and words = p_words $$;
create function pg_temp.adds_up() returns void language plpgsql as $$ begin set constraints all immediate; set constraints all deferred; end $$;

insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(8), r.id, 'global', 'active' from platform.roles r where r.name = 'platform_analyst';
create function pg_temp.report(p_user int, p_order uuid, p_reason text, p_words text, k text default gen_random_uuid()::text) returns uuid language sql as $$ select (partners.plug_report_order(pg_temp.id(p_user), p_order, jsonb_build_object('reason', p_reason, 'words', p_words), 'mech5-say-' || k) ->> 'report')::uuid $$;
create function pg_temp.step(p_actor int, p_report uuid, p_step text, d jsonb default '{}', k text default gen_random_uuid()::text) returns jsonb language sql as $$ select explorer.plug_complaint_step(pg_temp.id(p_actor), p_report, p_step, d, 'mech5-step-' || k) $$;
create function pg_temp.looks(p_order uuid, p_action text) returns bigint language sql as $$ select count(*) from platform.admin_audit_log x where x.product = 'plug' and x.kind = 'order' and x.action = p_action and x.target_id = p_order::text $$;
create function pg_temp.r(p_report uuid) returns partners.job_report language sql as $$ select x from partners.job_report x where x.id = p_report $$;
create temp table kept (what text primary key, id uuid);
create function pg_temp.k(p text) returns uuid language sql as $$ select id from kept where what = p $$;
-- Who ordered, their words, their plate and every photo.
create function pg_temp.hides(v jsonb, p_label text) returns void language plpgsql as $$ begin if v::text ~* 'Kerry|Blackstock|0177|QX|squeals|jobs/' then raise exception '% says who it was: %', p_label, v; end if; end $$;

-- Only the server calls these.
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p where (p.pronamespace = 'partners'::regnamespace and p.proname in ('can_report', 'plug_report_order', 'roam_order', 'roam_number', 'admin_businesses'))
      or (p.pronamespace = 'explorer'::regnamespace and p.proname in ('note_order_look', 'plug_orders', 'plug_order_list', 'plug_order', 'plug_complaints', 'plug_complaint', 'plug_complaint_step', 'plug_orders_on')) loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception '% is open', r.proname; end if;
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute'), r.proname not in ('can_report', 'roam_order', 'roam_number', 'note_order_look'), r.proname || ' for the server');
  end loop;
  if has_table_privilege('service_role', 'partners.job_report', 'select') or has_table_privilege('anon', 'partners.job_report', 'select') then raise exception 'job_report is open'; end if;
  -- Nobody but Roam, and a viewer only looks.
  perform pg_temp.refused(format('select explorer.plug_orders(%L, 7)', pg_temp.id(1)), 'PT403', 'not_roam_staff', 'a shop owner'); perform pg_temp.refused(format('select explorer.plug_order_list(%L, null, null, null, null, null)', pg_temp.id(11)), 'PT403', 'not_roam_staff', 'a customer');
  perform pg_temp.refused(format('select explorer.plug_order(%L, %L)', pg_temp.id(1), pg_temp.id(1)), 'PT403', 'not_roam_staff', 'one order'); perform pg_temp.refused(format('select explorer.plug_complaints(%L, true, null, null, null)', pg_temp.id(1)), 'PT403', 'not_roam_staff', 'complaints');
  perform pg_temp.refused(format('select explorer.plug_complaint(%L, %L)', pg_temp.id(1), pg_temp.id(1)), 'PT403', 'not_roam_staff', 'one complaint'); perform pg_temp.refused(format('select pg_temp.step(1, %L, %L)', pg_temp.id(1), 'note'), 'PT403', 'not_roam_staff', 'a step');
  perform pg_temp.refused(format('select pg_temp.step(8, %L, %L)', pg_temp.id(1), 'note'), 'PT403', 'not_allowed', 'a viewer'); perform pg_temp.refused(format('select explorer.plug_orders_on(%L, %L, %L)', pg_temp.id(8), pg_temp.l('A'), 'mech5-viewer'), 'PT403', 'not_allowed', 'a viewer turns on');
end $$;

-- An order nobody complained about: numbers, car and bill, never who (20).
do $$
declare o uuid; f uuid := pg_temp.photo(11, null, 'a'); s uuid; q uuid; v jsonb; w jsonb; n0 jsonb := explorer.plug_orders(pg_temp.id(8), 7);
begin
  o := pg_temp.order(11, 'A', jsonb_build_object('fee', 2500, 'problem', jsonb_build_object('area', 'brakes', 'words', 'It squeals a lot', 'canDrive', true, 'photos', to_jsonb(array[f]))), 'one');
  insert into kept values ('one', o);
  perform pg_temp.refused(format('select pg_temp.report(11, %L, %L, null)', o, 'rude'), 'PT409', 'not_there', 'before the car is there');
  perform pg_temp.shop(3, o, 'yes');
  perform pg_temp.is(partners.plug_my_orders(pg_temp.id(11), o) -> 0 ->> 'canReport', 'false', 'not yet');
  perform pg_temp.shop(3, o, 'arrived'); s := pg_temp.photo(3, o, 's1');
  q := pg_temp.send(3, o, jsonb_build_array(jsonb_build_object('kind', 'brakes', 'words', 'Front pads', 'price', 6000, 'urgency', 'unsafe', 'photos', to_jsonb(array[s])))); perform pg_temp.tick(11, o, q, array[pg_temp.line(q, 'Front pads')], 14000);
  perform pg_temp.shop(3, o, 'start'); perform pg_temp.shop(3, o, 'ready', pg_temp.all_done(o)); perform pg_temp.adds_up();
  v := explorer.plug_order(pg_temp.id(8), o); perform pg_temp.hides(v, 'one order'); perform pg_temp.is(v ->> 'customer', null, 'no customer'); perform pg_temp.is((v ->> 'bill')::numeric, 14000::numeric, 'the bill'); perform pg_temp.is(v -> 'lists' -> 0 -> 'jobs' -> 0 ->> 'words', 'Front pads', 'the shop''s own words stay');
  perform pg_temp.is(v -> 'problem' ->> 'area', 'brakes', 'what it was about'); perform pg_temp.is(v -> 'shop' ->> 'name', 'Garage A', 'the shop'); perform pg_temp.is(pg_temp.looks(o, 'order_open'), 0::bigint, 'nothing personal, nothing to log');
  w := explorer.plug_order_list(pg_temp.id(8), null, (pg_temp.o(o)).code, null, null, null); perform pg_temp.hides(w, 'the list'); perform pg_temp.is(w -> 'orders' -> 0 ->> 'id', o::text, 'found by its number'); perform pg_temp.is(w -> 'orders' -> 0 ->> 'state', 'ready', 'its state');
  perform pg_temp.is((select count(*) from jsonb_array_elements(explorer.plug_order_list(pg_temp.id(8), 'at_shop', null, null, null, 100) -> 'orders') x where x ->> 'id' = o::text), 1::bigint, 'at the shop'); perform pg_temp.is((select count(*) from jsonb_array_elements(explorer.plug_order_list(pg_temp.id(8), 'waiting', null, null, null, 100) -> 'orders') x where x ->> 'id' = o::text), 0::bigint, 'not waiting');
  v := explorer.plug_orders(pg_temp.id(8), 7); perform pg_temp.hides(v, 'the numbers'); perform pg_temp.is((v ->> 'sent')::int, (n0 ->> 'sent')::int + 1, 'one more sent'); perform pg_temp.is((v ->> 'yes')::int, (n0 ->> 'yes')::int + 1, 'one more yes');
end $$;

-- Something's wrong: Roam sees the details from then on, each look is logged, it closes, the customer is told (28).
do $$
declare o uuid := pg_temp.k('one'); a uuid; v jsonb; w jsonb; n int := (partners.admin_needs(pg_temp.id(9)) ->> 'complaints')::int; k int := (explorer.plug_orders(pg_temp.id(9), 7) ->> 'complaints')::int;
begin
  perform pg_temp.is(partners.plug_my_orders(pg_temp.id(11), o) -> 0 ->> 'canReport', 'true', 'now they can');
  perform pg_temp.refused(format('select pg_temp.report(12, %L, %L, null)', o, 'rude'), 'PT404', null, 'someone else''s order'); perform pg_temp.refused(format('select pg_temp.report(11, %L, %L, null)', o, 'other'), 'PT422', null, 'something else, and not what'); perform pg_temp.refused(format('select pg_temp.report(11, %L, %L, null)', o, 'silly'), '23514', null, 'no such reason');
  a := pg_temp.report(11, o, 'damaged', 'New scratch on the left door', 'x'); perform pg_temp.is(pg_temp.report(11, o, 'damaged', 'New scratch on the left door', 'x'), a, 'the same tap twice is one'); insert into kept values ('a', a);
  perform pg_temp.refused(format('select pg_temp.report(11, %L, %L, null)', o, 'rude'), 'PT409', 'already_open', 'two at once');
  perform pg_temp.is((partners.admin_needs(pg_temp.id(9)) ->> 'complaints')::int, n + 1, 'waits for Roam'); perform pg_temp.is((explorer.plug_orders(pg_temp.id(9), 7) ->> 'complaints')::int, k + 1, 'counted');
  -- The shop isn't told, and its own page says nothing about it.
  if partners.shop_order(pg_temp.id(1), pg_temp.b('A'), o)::text ~* 'scratch|report|damaged' then raise exception 'the shop sees the complaint'; end if;
  w := explorer.plug_complaints(pg_temp.id(8), true, null, null, 100); perform pg_temp.hides(w, 'the list of complaints'); perform pg_temp.is(w::text ~ 'scratch', false, 'no words in the list'); perform pg_temp.is((select count(*) from jsonb_array_elements(w -> 'complaints') x where x ->> 'id' = a::text), 1::bigint, 'in the list');
  v := explorer.plug_complaint(pg_temp.id(8), a); perform pg_temp.is(v ->> 'words', 'New scratch on the left door', 'their words'); perform pg_temp.is(v -> 'order' -> 'customer' ->> 'name', 'Kerry Blackstock', 'who'); perform pg_temp.is(v -> 'order' -> 'customer' ->> 'phone' like '%0177', true, 'their number');
  perform pg_temp.is(jsonb_array_length(v -> 'order' -> 'photos'), 1, 'their photo'); perform pg_temp.is(jsonb_array_length(v -> 'order' -> 'lists' -> 0 -> 'jobs' -> 0 -> 'photos'), 1, 'the shop''s photo'); perform pg_temp.is(v -> 'shop' ->> 'businessId', pg_temp.b('A')::text, 'the shop');
  perform pg_temp.is(pg_temp.looks(o, 'complaint_open'), 1::bigint, 'the look is logged'); perform explorer.plug_complaint(pg_temp.id(8), a); perform pg_temp.is(pg_temp.looks(o, 'complaint_open'), 1::bigint, 'again straight after is one look'); perform explorer.plug_complaint(pg_temp.id(9), a); perform pg_temp.is(pg_temp.looks(o, 'complaint_open'), 2::bigint, 'someone else''s look');
  v := explorer.plug_order(pg_temp.id(9), o); perform pg_temp.is(v -> 'customer' ->> 'name', 'Kerry Blackstock', 'the order says who now'); perform pg_temp.is(v ->> 'complaintId', a::text, 'and leads back'); perform pg_temp.is(pg_temp.looks(o, 'order_open'), 1::bigint, 'that look too');
  -- No personal details in the log.
  perform pg_temp.hides((select jsonb_agg(to_jsonb(x)) from platform.admin_audit_log x where x.target_id = o::text), 'the log'); if explorer.plug_log(pg_temp.id(9), pg_temp.id(9), 'order', null, null, null, null, null, 200)::text !~ 'complaint_open' then raise exception 'the log page misses it'; end if;
  perform pg_temp.step(9, a, 'note', '{"note":"  Shop says it was there before  "}'); perform pg_temp.is((pg_temp.r(a)).note, 'Shop says it was there before', 'a note');
  if partners.plug_my_orders(pg_temp.id(11), o)::text ~ 'there before' then raise exception 'they see Roam''s note'; end if;
  perform pg_temp.refused(format('select pg_temp.step(9, %L, %L, %L)', a, 'close', '{"outcome":"refund"}'), '23514', null, 'an outcome Roam does not have'); perform pg_temp.refused(format('select pg_temp.step(9, %L, %L)', pg_temp.id(1), 'close'), 'PT404', null, 'no such complaint'); perform pg_temp.refused(format('select pg_temp.step(9, %L, %L)', a, 'refund'), 'PT404', null, 'no such step');
  perform pg_temp.step(9, a, 'close', '{"outcome":"sorted"}', 'c'); perform pg_temp.is(pg_temp.step(9, a, 'close', '{"outcome":"sorted"}', 'c') ->> 'id', a::text, 'the same tap twice');
  perform pg_temp.is((pg_temp.r(a)).outcome || (pg_temp.r(a)).closed_by, 'sorted' || pg_temp.id(9), 'closed, and by whom'); perform pg_temp.is((pg_temp.r(a)).note, 'Shop says it was there before', 'the note stays');
  perform pg_temp.is(pg_temp.told(o, 'plug') like '%looked', true, 'told'); perform pg_temp.is((select title from explorer.notification where user_id = pg_temp.id(11) order by created_at desc, id desc limit 1) is not null, true, 'in their Alerts'); perform pg_temp.is(pg_temp.told(o, 'email') ~ 'looked', false, 'the shop is not');
  perform pg_temp.is(partners.plug_my_orders(pg_temp.id(11), o) -> 0 -> 'report' ->> 'outcome', 'sorted', 'they see it was looked at');
  perform pg_temp.refused(format('select pg_temp.step(9, %L, %L)', a, 'close_order'), 'PT409', 'already_closed', 'after closing'); perform pg_temp.is((select count(*) from jsonb_array_elements(explorer.plug_complaints(pg_temp.id(8), false, null, null, 100) -> 'complaints') x where x ->> 'id' = a::text), 1::bigint, 'under closed');
  -- The alert still goes out when the order moved on in between.
  perform pg_temp.shop(3, o, 'paid', '{"how":"cash"}'); perform partners.take_job_notices(100); perform pg_temp.is((select tries from partners.job_notice where order_id = o and kind = 'looked'), 1, 'sent');
end $$;

-- Roam turns the shop's orders off: the shop can't turn them on, Roam can. And Roam closes an order (50).
do $$
declare o uuid; r uuid; v jsonb;
begin
  o := pg_temp.order(12, 'A', '{}', 'two'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived'); r := pg_temp.report(12, o, 'charged_more', null); insert into kept values ('two', o), ('r2', r);
  perform pg_temp.step(9, r, 'orders_off'); perform pg_temp.is(((pg_temp.loc('A')).orders_on)::text || (pg_temp.loc('A')).orders_off_by_roam, 'falsetrue', 'off'); perform pg_temp.is(pg_temp.told(o, 'email') like '%orders_off_roam', true, 'the owner is told');
  perform pg_temp.is((select count(*) from partners.job_notice where order_id = o and kind = 'orders_off_roam' and channel = 'email'), 1::bigint, 'only the owner'); perform pg_temp.is(exists (select 1 from partners.on_plug_orders x where x.shop_id = pg_temp.l('A')), false, 'takes no orders');
  perform pg_temp.refused(format('select pg_temp.step(9, %L, %L)', r, 'orders_off'), 'PT409', 'already_checked', 'twice'); perform pg_temp.refused(format('select partners.set_orders(%L, %L, %L, %L, %L)', pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"on":true}', 'mech5-back-on'), 'PT409', 'held', 'the shop turns them on');
  perform partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"on":false,"fee":3000}', 'mech5-still-off'); perform pg_temp.is((pg_temp.loc('A')).orders_off_by_roam, true, 'saving the rest keeps it off'); perform pg_temp.is(partners.shop_services(pg_temp.id(3), pg_temp.b('A'), pg_temp.l('A')) -> 'orders' ->> 'byRoam', 'true', 'the shop sees who');
  perform pg_temp.is((select x ->> 'why' from jsonb_array_elements(partners.garage_checklist(pg_temp.loc('A'))) x where x ->> 'key' = 'orders'), 'Roam turned orders off', 'and why');
  v := explorer.plug_orders(pg_temp.id(9), 7); perform pg_temp.is((select x ->> 'byRoam' from jsonb_array_elements(v -> 'off') x where x ->> 'id' = pg_temp.l('A')::text), 'true', 'in Roam''s list');
  perform explorer.plug_orders_on(pg_temp.id(9), pg_temp.l('A'), 'mech5-roam-on'); perform pg_temp.is(((pg_temp.loc('A')).orders_on)::text || (pg_temp.loc('A')).orders_off_by_roam, 'truefalse', 'on again'); perform pg_temp.refused(format('select explorer.plug_orders_on(%L, %L, %L)', pg_temp.id(9), pg_temp.l('A'), 'mech5-roam-on-2'), 'PT409', 'already_checked', 'on twice');
  perform partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"on":false}', 'mech5-own-off'); perform pg_temp.refused(format('select explorer.plug_orders_on(%L, %L, %L)', pg_temp.id(9), pg_temp.l('A'), 'mech5-roam-on-3'), 'PT409', 'already_checked', 'a shop that turned off itself'); perform partners.set_orders(pg_temp.id(1), pg_temp.b('A'), pg_temp.l('A'), '{"on":true}', 'mech5-own-on');
  perform pg_temp.is((select count(*) from partners.admin_action where business_id = pg_temp.b('A') and action in ('orders_off', 'orders_on')), 2::bigint, 'both in the log');
  perform pg_temp.step(9, r, 'close_order'); perform pg_temp.adds_up(); perform pg_temp.is(pg_temp.state(o), 'closed_quietly', 'closed'); perform pg_temp.is((select who from partners.job_event where order_id = o order by id desc limit 1), 'roam', 'by Roam'); perform pg_temp.is((pg_temp.r(r)).closed_at, null, 'the complaint is still open');
  perform pg_temp.is(pg_temp.told(o, 'plug') like '%roam_closed', true, 'the customer is told'); perform pg_temp.is(pg_temp.told(o, 'email') like '%roam_closed', true, 'the shop is told'); perform pg_temp.refused(format('select pg_temp.step(9, %L, %L)', r, 'close_order'), 'PT409', 'moved', 'closed twice');
end $$;

-- Details stay while Roam looks, and 30 days after (21). Then the complaint's words go too.
do $$
declare o uuid := pg_temp.k('two'); r uuid := pg_temp.k('r2'); a uuid;
begin
  update partners.job_report set words = 'They took more', note = 'Rang twice' where id = r;
  perform pg_temp.ago(o, interval '40 days'); perform partners.run_orders(); perform pg_temp.is((pg_temp.o(o)).customer_name, 'Kerry Blackstock', 'kept while it is open');
  perform pg_temp.step(9, r, 'close', '{"outcome":"cant_tell","note":""}'); perform pg_temp.is((pg_temp.r(r)).note, null, 'the note taken out'); update partners.job_report set note = 'Rang twice' where id = r;
  update partners.job_report set closed_at = now() - interval '29 days' where id = r; perform partners.run_orders(); perform pg_temp.is((pg_temp.o(o)).customer_name, 'Kerry Blackstock', 'kept for 30 days after');
  perform pg_temp.refused(format('select pg_temp.report(12, %L, %L, null)', o, 'rude'), 'PT409', 'too_late', 'said too late');
  update partners.job_report set closed_at = now() - interval '31 days' where id = r; perform partners.run_orders(); perform pg_temp.is((pg_temp.o(o)).customer_name, null, 'then forgotten'); perform pg_temp.is(coalesce((pg_temp.r(r)).words, '') || coalesce((pg_temp.r(r)).note, '') || (pg_temp.r(r)).outcome, 'cant_tell', 'the words go, the outcome stays');
  perform pg_temp.hides(explorer.plug_complaint(pg_temp.id(9), r), 'a forgotten one'); perform pg_temp.is(explorer.plug_order(pg_temp.id(9), o) ->> 'customer', null, 'nothing left to see'); perform pg_temp.is(pg_temp.looks(o, 'complaint_open'), 0::bigint, 'and nothing to log');
end $$;

-- They delete their account: told first, then the complaint is withdrawn (53). The car has to be back.
do $$
declare o uuid; r uuid; v jsonb;
begin
  o := pg_temp.order(13, 'A', '{}', 'three'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived'); r := pg_temp.report(13, o, 'not_safe', 'The wheel shakes');
  perform pg_temp.is(platform.account_deletion_check(pg_temp.id(13)) ->> 'blocker', 'car_at_shop', 'the car first'); perform pg_temp.mine(13, o, 'have_car');
  v := platform.account_deletion_check(pg_temp.id(13)); perform pg_temp.is(v ->> 'canDelete', 'true', 'they may'); perform pg_temp.is(v -> 'complaint' ->> 'shop', 'Garage A', 'and it says what closes'); perform pg_temp.is(platform.account_deletion_check(pg_temp.id(14)) ->> 'complaint', null, 'nothing to say to others');
  delete from explorer.profile where user_id = pg_temp.id(13);
  perform pg_temp.is((pg_temp.r(r)).outcome, 'withdrawn', 'withdrawn'); perform pg_temp.is((pg_temp.r(r)).closed_by, null, 'by nobody at Roam'); perform pg_temp.is((pg_temp.r(r)).words, null, 'no words left'); perform pg_temp.refused(format('select pg_temp.step(9, %L, %L)', r, 'note'), 'PT409', 'already_closed', 'and it stays closed');
end $$;

-- Suspended (30): the person can still say it, and Roam suspending the business ends what hasn't come. The switch: no new orders, the rest goes on (29).
do $$
declare o uuid; o2 uuid; v jsonb;
begin
  o := pg_temp.order(14, 'A', '{}', 'four'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived'); o2 := pg_temp.order(15, 'A', '{}', 'five');
  update explorer.profile set suspended_reason = 'rude', suspended_at = now(), suspended_by = pg_temp.id(9) where user_id = pg_temp.id(14);
  perform pg_temp.report(14, o, 'other', 'They lost my spare wheel');
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b('A'), 'suspend', 'Complaints', 'mech5-suspend'); perform pg_temp.is(pg_temp.state(o2), 'shop_left', 'the car that never came'); perform pg_temp.is(pg_temp.state(o), 'at_shop', 'the one inside stays');
  perform pg_temp.shop(3, o, 'ready', pg_temp.all_done(o)); perform pg_temp.adds_up(); perform pg_temp.shop(3, o, 'paid', '{"how":"card"}'); perform pg_temp.is(pg_temp.state(o), 'done', 'goes home'); perform pg_temp.is(pg_temp.told(o, 'plug') like '%collect%', true, 'told to collect it');
  perform pg_temp.refused(format('select explorer.plug_set_section(%L, %L, false, null, %L)', pg_temp.id(9), 'plug.mechanics', 'mech5-switch'), 'PT422', 'reason', 'off without why'); perform explorer.plug_set_section(pg_temp.id(9), 'plug.mechanics', false, 'Checking something', 'mech5-switch-off');
  perform pg_temp.is((select x ->> 'on' from jsonb_array_elements(explorer.plug_settings(pg_temp.id(9)) -> 'sections') x where x ->> 'name' = 'plug.mechanics'), 'false', 'off in Settings');
end $$;

-- What a business page and the lists say.
do $$
declare v jsonb; c uuid; n int := (partners.admin_needs(pg_temp.id(9)) ->> 'mechanics')::int;
begin
  v := partners.admin_business(pg_temp.id(8), pg_temp.b('B')) -> 'shops' -> 0 -> 'work'; perform pg_temp.is(jsonb_array_length(v -> 'services'), 3, 'its services'); perform pg_temp.is((v ->> 'fee')::numeric, 2500::numeric, 'and its fee');
  perform partners.join_business(pg_temp.id(5), '{"business":{"name":"Mech5 C","phone":"876-555-0100","email":"m@local.test","parish":"Kingston"},"shop":{"name":"C","parish":"Kingston"},"sections":["mechanics"]}', 'mech5-join-C');
  perform pg_temp.is((partners.admin_needs(pg_temp.id(9)) ->> 'mechanics')::int, n + 1, 'one more to check'); perform pg_temp.is((select count(*) from jsonb_array_elements(partners.admin_businesses(pg_temp.id(8), null, 'Mech5', null, null, 100, null, false, 'mechanics') -> 'businesses')), 1::bigint, 'only the one asking'); perform pg_temp.is((select count(*) from jsonb_array_elements(partners.admin_businesses(pg_temp.id(8), null, 'Mech5', null, null, 100) -> 'businesses')), 3::bigint, 'everyone as before');
end $$;

-- An alert that failed 5 times shows on Health. One dropped before it was tried says nothing.
do $$
declare v jsonb; o uuid := pg_temp.k('one');
begin
  update partners.job_notice set created_at = now() - interval '2 days'; v := explorer.health();
  insert into partners.job_notice (order_id, user_id, channel, kind, title, words, link, once, tries) values (o, pg_temp.id(11), 'plug', 'ready', 't', 'w', '/x', 'mech5-bad-1', 5), (o, pg_temp.id(1), 'email', 'asked', 't', 'w', '/x', 'mech5-bad-2', 5);
  insert into partners.job_notice (order_id, user_id, channel, kind, title, words, link, once, tries, done_at) values (o, pg_temp.id(11), 'plug', 'ready', 't', 'w', '/x', 'mech5-dropped', 0, now());
  perform pg_temp.is((explorer.health() -> 'alerts' ->> 'count')::int, (v -> 'alerts' ->> 'count')::int + 1, 'an alert'); perform pg_temp.is((explorer.health() -> 'emails' ->> 'count')::int, (v -> 'emails' ->> 'count')::int + 1, 'an email');
end $$;

rollback;
\echo mechanics roam ok
