-- Roam Plug mechanics, slice 4: photos, price lists and the customer's answer (docs/plans/plug-mechanics.md section 11: tests 8 to 12, 16, 17, 21, 33, 38, 39, 51). Rolled back.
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('6b7b7f00-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 1 owner, 2 manager, 3 staff, 4 a second garage's owner; 11 to 20 customers.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'mech4-check-' || n || '@local.test' from generate_series(1, 20) n;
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
  v := partners.join_business(pg_temp.id(p_user), jsonb_build_object('business', jsonb_build_object('name', 'Mech4 ' || p, 'phone', '876-555-0100', 'email', 'm@local.test', 'parish', 'Kingston'),
    'shop', jsonb_build_object('name', 'Garage ' || p, 'parish', 'Kingston', 'lat', p_lat, 'lng', -76.5, 'address', p_user || ' Check Road', 'phone', '876-555-0101', 'hours', (select jsonb_object_agg(d, '["00:00","24:00"]'::jsonb) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d)),
    'sections', '["mechanics"]'::jsonb), 'mech4-join-' || p);
  insert into made values (p, (v ->> 'businessId')::uuid, (v ->> 'shopId')::uuid);
  insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
    select v_photo, pg_temp.b(p), 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '.jpg', 'partner-parts/' || pg_temp.b(p) || '/' || v_photo || '-s.jpg', 9, 9, 9, 'mech4-' || p, 'x', pg_temp.id(1), now(), 'yes', now();
  insert into partners.shop_photo (location_id, business_id, photo_id) values (pg_temp.l(p), pg_temp.b(p), v_photo);
  perform partners.save_services(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"services":[{"service":"oil_filter","on":true,"mode":"set","car":8000,"suv":9500,"parts":"included","note":"4 litres"},{"service":"tyre_repair","on":true,"mode":"set","car":1500.55,"parts":"none"},{"service":"brakes","on":true,"mode":"look"}]}', 'mech4-serve-' || p);
  perform partners.set_orders(pg_temp.id(p_user), pg_temp.b(p), pg_temp.l(p), '{"on":true,"problems":true,"fee":2500,"feeOff":true,"carsAnHour":20}', 'mech4-on-' || p);
end $$;
do $$ begin perform pg_temp.garage('A', 1, 17.985); perform pg_temp.garage('B', 4, 17.995); end $$;
do $$
declare p text;
begin
  foreach p in array array['A', 'B'] loop
    perform partners.admin_set_status(pg_temp.id(9), pg_temp.b(p), 'approve', null, 'mech4-approve-' || p);
    perform partners.admin_check_shop(pg_temp.id(9), pg_temp.l(p), 'ok', null, partners.plug_print(pg_temp.loc(p)), null, 'mech4-check-' || p);
    if not exists (select 1 from partners.on_plug_orders o where o.shop_id = pg_temp.l(p)) then raise exception 'garage % takes no orders: %', p, partners.garage_checklist(pg_temp.loc(p)); end if;
  end loop;
end $$;
insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.b('A'), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.b('A'), pg_temp.id(3), 'staff', pg_temp.id(1));
update auth.users set raw_user_meta_data = '{"full_name":"Sam Staff","name":"Sam Staff"}' where id = pg_temp.id(3);

-- The hour n hours from now, on the hour.
create function pg_temp.hour(n int) returns timestamptz language sql as $$ select date_trunc('hour', now()) + make_interval(hours => n) $$;
create function pg_temp.order(p_user int, p_shop text, d jsonb, k text) returns uuid language sql as $$
  select (partners.plug_place_order(pg_temp.id(p_user), jsonb_build_object('place', pg_temp.place(p_shop), 'size', 'car', 'services', '[{"service":"oil_filter","price":8000}]'::jsonb, 'at', pg_temp.hour(6), 'name', 'Kerry Blackstock', 'phone', '876-555-0177',
    'car', jsonb_build_object('make', 'Toyota', 'model', 'Axio', 'year', 2015, 'plate', '12' || p_user || ' QX')) || d, 'mech4-order-' || k) ->> 'id')::uuid $$;
create function pg_temp.shop(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.shop_order_step(pg_temp.id(p_user), pg_temp.b('A'), p_order, p_step, d, 'mech4-' || gen_random_uuid()) $$;
create function pg_temp.mine(p_user int, p_order uuid, p_step text, d jsonb default '{}') returns jsonb language sql as $$ select partners.plug_order_step(pg_temp.id(p_user), p_order, p_step, d, 'mech4-' || gen_random_uuid()) $$;
create function pg_temp.o(p_order uuid) returns partners.job_order language sql as $$ select x from partners.job_order x where x.id = p_order $$;
create function pg_temp.state(p_order uuid) returns text language sql as $$ select state from partners.job_order where id = p_order $$;
create function pg_temp.told(p_order uuid, p_channel text) returns text language sql as $$ select string_agg(kind, ',' order by created_at, kind) from (select distinct on (kind) kind, created_at from partners.job_notice where order_id = p_order and channel = p_channel) x $$;
create function pg_temp.all_done(p_order uuid) returns jsonb language sql as $$ select jsonb_build_object('jobs', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'done', true)), '[]')) from partners.job_line x where x.order_id = p_order and x.answer = 'yes' and not exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and n.answer = 'yes') $$;
-- Moves every time of an order back.
create function pg_temp.ago(p_order uuid, p interval) returns void language sql as $$ update partners.job_order set asked_at = asked_at - p, answer_by = answer_by - p, come_at = come_at - p, offer_until = offer_until - p, answered_at = answered_at - p, accepted_at = accepted_at - p,
  arrived_at = arrived_at - p, ready_at = ready_at - p, moved_at = moved_at - p, ended_at = ended_at - p where id = p_order $$;

create function pg_temp.photo(p_user int, p_order uuid, k text) returns uuid language plpgsql as $$
declare v jsonb := partners.start_job_photo(pg_temp.id(p_user), case when p_order is not null then pg_temp.b('A') end, p_order, '{"big":"webp","small":"webp","width":900,"height":600,"bytes":5000}', 'mech4-photo-' || k || '|x');
begin
  return (partners.finish_job_photo(pg_temp.id(p_user), (v ->> 'photoId')::uuid) ->> 'id')::uuid;
end $$;
create function pg_temp.send(p_user int, p_order uuid, p_jobs jsonb) returns uuid language sql as $$ select (partners.shop_send_prices(pg_temp.id(p_user), pg_temp.b('A'), p_order, jsonb_build_object('jobs', p_jobs), 'mech4-' || gen_random_uuid()) ->> 'listId')::uuid $$;
create function pg_temp.back(p_user int, p_order uuid, p_list uuid) returns jsonb language sql as $$ select partners.shop_take_back(pg_temp.id(p_user), pg_temp.b('A'), p_order, p_list, 'mech4-' || gen_random_uuid()) $$;
create function pg_temp.tick(p_user int, p_order uuid, p_list uuid, p_yes uuid[], p_total numeric) returns jsonb language sql as $$ select partners.plug_answer_prices(pg_temp.id(p_user), p_order, p_list, jsonb_build_object('yes', to_jsonb(p_yes), 'total', p_total), 'mech4-' || gen_random_uuid()) $$;
create function pg_temp.line(p_list uuid, p_words text) returns uuid language sql as $$ select id from partners.job_line where quote_id = p_list and words = p_words $$;
create function pg_temp.adds_up() returns void language plpgsql as $$ begin set constraints all immediate; set constraints all deferred; end $$;

-- Only the server calls these.
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname in ('job_photo_over', 'job_photos_json', 'erased_order_photos', 'forget_order_photos', 'start_job_photo', 'finish_job_photo', 'take_unused_job_photos', 'drop_job_photos', 'order_if_done', 'order_lists', 'job_kinds', 'shop_send_prices', 'shop_take_back', 'plug_answer_prices', 'plug_place_order', 'plug_my_orders', 'shop_order') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception '% is open', r.proname; end if;
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute')::text, (r.proname not in ('job_photo_over', 'job_photos_json', 'erased_order_photos', 'forget_order_photos', 'order_if_done', 'order_lists'))::text, r.proname || ' for the server');
  end loop;
  if has_table_privilege('service_role', 'partners.job_photo', 'select') or has_table_privilege('anon', 'partners.job_photo', 'select') then raise exception 'job_photo is open'; end if;
  perform pg_temp.is(jsonb_array_length(partners.job_kinds(pg_temp.id(3), pg_temp.b('A'))), 26, 'everything can have a price');
end $$;

-- The whole look-first road with photos: 2 of 4 ticked, the bill is the 2, the fee is off (8). More work found (9), "instead of" (10), no to everything (11, 38).
do $$
declare o uuid; f uuid[]; s uuid; q uuid; q2 uuid; v jsonb; oil uuid; k text := 'mech4-again-key'; n int;
begin
  f := array[pg_temp.photo(11, null, 'a'), pg_temp.photo(11, null, 'b')];
  perform pg_temp.is((partners.start_job_photo(pg_temp.id(11), null, null, '{"big":"webp","small":"webp","width":900,"height":600,"bytes":5000}', 'mech4-photo-a|x') ->> 'done')::boolean, true, 'the same photo twice is one');
  perform pg_temp.refused(format('select partners.start_job_photo(%L, null, null, %L, %L)', pg_temp.id(11), '{"big":"webp","small":"webp","width":900,"height":600,"bytes":5000}', 'mech4-photo-a|other'), 'PT409', 'request_key_reused', 'another photo with that key');
  perform pg_temp.refused(format('select pg_temp.order(12, %L, %L, %L)', 'A', jsonb_build_object('fee', 2500, 'problem', jsonb_build_object('area', 'brakes', 'words', 'It squeals a lot', 'canDrive', true, 'photos', to_jsonb(f))), 'steal'), 'PT409', 'photo_gone', 'someone else''s photo');
  o := pg_temp.order(11, 'A', jsonb_build_object('fee', 2500, 'problem', jsonb_build_object('area', 'brakes', 'words', 'It squeals a lot', 'canDrive', true, 'photos', to_jsonb(array[f[2], f[1]]))), 'look');
  v := partners.shop_order(pg_temp.id(3), pg_temp.b('A'), o) -> 'order'; perform pg_temp.is(v -> 'photos' -> 0 ->> 'id', f[2]::text, 'the shop sees them, in their order'); perform pg_temp.is(jsonb_array_length(v -> 'photos'), 2, 'both');
  perform pg_temp.is(partners.shop_orders(pg_temp.id(3), pg_temp.b('A'), null, 'open', null, null, null)::text ~ 'jobs/', false, 'no photos on the board');
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, '[{"kind":"brakes","words":"Front pads","price":6000}]'), 'PT409', 'moved', 'the car is not there yet');
  perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived');
  s := pg_temp.photo(3, o, 's1');
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, jsonb_build_array(jsonb_build_object('kind', 'brakes', 'words', 'Front pads', 'price', 6000, 'photos', to_jsonb(array[f[1]])))), 'PT409', 'photo_gone', 'the customer''s photo on a job');
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, '[]'), 'PT422', null, 'nothing to send'); perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, (select jsonb_agg(jsonb_build_object('kind', 'other', 'words', 'Job ' || g, 'price', 1)) from generate_series(1, 13) g)), 'PT422', null, '13 jobs');
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, '[{"kind":"brakes","words":"Front pads","price":6000,"partsPrice":4000,"workPrice":1000}]'), '23514', null, 'a split that does not add up'); perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, '[{"kind":"nope","words":"Front pads","price":6000}]'), 'PT422', null, 'a kind Roam does not have');
  q := pg_temp.send(3, o, jsonb_build_array('{"kind":"other","words":"Wiper blades","price":2500,"urgency":"wait","condition":"new"}'::jsonb, jsonb_build_object('kind', 'brakes', 'words', 'Front pads', 'price', 9500.50, 'partsPrice', 6000, 'workPrice', 3500.50, 'urgency', 'unsafe', 'photos', to_jsonb(array[s])), '{"kind":"brakes","words":"Smooth the discs","price":4000}'::jsonb, '{"kind":"brake_fluid","words":"Change brake fluid","price":3500}'::jsonb));
  perform pg_temp.adds_up();
  v := partners.plug_my_orders(pg_temp.id(11), o) -> 0; perform pg_temp.is(v ->> 'pricesOpen', 'true', 'waiting'); perform pg_temp.is((select string_agg(x ->> 'words', ',') from jsonb_array_elements(v -> 'lists' -> 0 -> 'jobs') x), 'Front pads,Smooth the discs,Change brake fluid,Wiper blades', 'unsafe first, can wait last');
  perform pg_temp.is(v -> 'lists' -> 0 -> 'jobs' -> 0 -> 'photos' -> 0 ->> 'id', s::text, 'with its photo'); if v::text ~ 'Sam|"by"' then raise exception 'who sent it is the shop''s own'; end if; perform pg_temp.is((v ->> 'agreed')::numeric, 10500::numeric, 'nothing ticked yet');
  perform pg_temp.is(partners.shop_order(pg_temp.id(3), pg_temp.b('A'), o) -> 'order' -> 'lists' -> 0 ->> 'by', 'Sam Staff', 'the shop sees who');
  perform pg_temp.is(pg_temp.told(o, 'plug') like '%prices', true, 'told'); perform pg_temp.is((select link from partners.job_notice where order_id = o and kind = 'prices' and channel = 'plug'), '/me/orders/' || o || '/prices', 'opens the prices');
  perform pg_temp.refused(format('select pg_temp.send(1, %L, %L)', o, '[{"kind":"brakes","words":"Front pads","price":1}]'), 'PT409', 'list_open', 'two at once');
  -- Not theirs, half a list, the wrong total.
  perform pg_temp.refused(format('select pg_temp.tick(12, %L, %L, %L, 1)', o, q, '{}'), 'PT404', null, 'someone else''s order'); perform pg_temp.refused(format('select pg_temp.tick(11, %L, %L, %L, 1)', o, q, array[pg_temp.id(1)]), 'PT409', 'list_changed', 'a job not on it');
  perform pg_temp.refused(format('select pg_temp.tick(11, %L, %L, %L, 24000.50)', o, q, array[pg_temp.line(q, 'Front pads'), pg_temp.line(q, 'Change brake fluid')]), 'PT409', 'total_wrong', 'another total'); perform pg_temp.is((select state from partners.job_quote where id = q), 'open', 'nothing saved');
  perform pg_temp.tick(11, o, q, array[pg_temp.line(q, 'Front pads'), pg_temp.line(q, 'Change brake fluid')], 21000.50); perform pg_temp.adds_up();
  perform pg_temp.is((pg_temp.o(o)).agreed_jmd, 23500.50, 'agreed, with the fee until it is fixed'); perform pg_temp.is(pg_temp.state(o), 'at_shop', 'the order stays where it is'); perform pg_temp.is(pg_temp.told(o, 'email') like '%prices_yes', true, 'the shop hears');
  perform pg_temp.refused(format('select pg_temp.tick(11, %L, %L, %L, 10500)', o, q, '{}'), 'PT409', 'answered', 'twice'); perform pg_temp.refused(format('select pg_temp.back(3, %L, %L)', o, q), 'PT409', 'answered', 'taken back after');
  perform pg_temp.refused(format('update partners.job_line set total_jmd = 1, parts_jmd = null, labour_jmd = null where id = %L', pg_temp.line(q, 'Front pads')), '23514', null, 'an answered price changed');
  -- More found while working, and another price for the oil.
  perform pg_temp.shop(3, o, 'start'); select id into oil from partners.job_line where order_id = o and quote_id is null;
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, jsonb_build_array(jsonb_build_object('kind', 'oil_filter', 'words', 'Better oil', 'price', 9500, 'instead', oil), jsonb_build_object('kind', 'oil_filter', 'words', 'Best oil', 'price', 9900, 'instead', oil))), 'PT409', 'jobs_changed', 'instead of the same twice');
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, jsonb_build_array(jsonb_build_object('kind', 'brakes', 'words', 'Discs again', 'price', 9500, 'instead', pg_temp.line(q, 'Smooth the discs')))), 'PT409', 'jobs_changed', 'instead of one they said no to');
  q := pg_temp.send(3, o, jsonb_build_array(jsonb_build_object('kind', 'oil_filter', 'words', 'Better oil', 'price', 9500, 'instead', oil))); perform pg_temp.tick(11, o, q, '{}', 21000.50); perform pg_temp.adds_up();
  perform pg_temp.is((pg_temp.o(o)).agreed_jmd, 23500.50, 'no: the old price stands'); perform pg_temp.is(pg_temp.told(o, 'email') like '%prices_no', true, 'the shop hears the no');
  q := pg_temp.send(3, o, jsonb_build_array(jsonb_build_object('kind', 'oil_filter', 'words', 'Better oil', 'price', 9500, 'instead', oil))); perform pg_temp.tick(11, o, q, array[pg_temp.line(q, 'Better oil')], 22500.50); perform pg_temp.adds_up();
  perform pg_temp.is((pg_temp.o(o)).agreed_jmd, 25000.50, 'yes: the new price'); perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, jsonb_build_array(jsonb_build_object('kind', 'oil_filter', 'words', 'Best oil', 'price', 9900, 'instead', oil))), 'PT409', 'jobs_changed', 'instead of one already swapped');
  -- A list taken back: a late tick is refused, and its photo can go on the next one.
  s := pg_temp.photo(3, o, 's2'); q := pg_temp.send(3, o, jsonb_build_array(jsonb_build_object('kind', 'other', 'words', 'New horn', 'price', 900, 'photos', to_jsonb(array[s]))));
  perform pg_temp.refused(format('select pg_temp.back(4, %L, %L)', o, q), 'PT404', null, 'another business'); perform pg_temp.back(2, o, q); perform pg_temp.refused(format('select pg_temp.tick(11, %L, %L, %L, 23400.50)', o, q, array[pg_temp.line(q, 'New horn')]), 'PT409', 'list_changed', 'ticked after it was taken back');
  perform pg_temp.is(jsonb_array_length(partners.plug_my_orders(pg_temp.id(11), o) -> 0 -> 'lists'), 3, 'one taken back is not shown');
  q2 := pg_temp.send(3, o, jsonb_build_array(jsonb_build_object('kind', 'other', 'words', 'New horn', 'price', 800, 'photos', to_jsonb(array[s])))); perform pg_temp.is((select line_id from partners.job_photo where id = s), pg_temp.line(q2, 'New horn'), 'the photo moved with it');
  -- Ready with it still open: the list ends, a late tick is refused, the bill does not move (39, 51).
  perform pg_temp.shop(3, o, 'ready', pg_temp.all_done(o)); perform pg_temp.adds_up(); perform pg_temp.is((pg_temp.o(o)).bill_jmd, 22500.50, 'the bill: what was ticked, the fee off');
  perform pg_temp.is(position('marked ready' in pg_temp.refused(format('select pg_temp.tick(11, %L, %L, %L, 23300.50)', o, q2, array[pg_temp.line(q2, 'New horn')]), 'PT409', 'list_ended', 'a late tick')) > 0, true, 'says why'); perform pg_temp.is((pg_temp.o(o)).bill_jmd, 22500.50, 'the bill stands');
  perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, '[{"kind":"brakes","words":"One more","price":1}]'), 'PT409', 'moved', 'prices after ready');
  perform pg_temp.shop(3, o, 'not_ready'); q := pg_temp.send(3, o, '[{"kind":"brakes","words":"One more","price":1}]'); perform pg_temp.is((select no::int from partners.job_quote where id = q), 6, 'the sixth list'); perform pg_temp.tick(11, o, q, '{}', 22500.50);
  perform pg_temp.shop(3, o, 'ready', pg_temp.all_done(o)); perform pg_temp.shop(3, o, 'paid', '{"how":"cash"}'); perform pg_temp.adds_up();
  perform pg_temp.is((select cost from explorer.service_log where order_id = o), null::numeric, 'a typed car has no history');
  -- 30 days after: photos can't be opened, and their files go that night (21).
  perform pg_temp.ago(o, interval '31 days'); perform partners.run_orders(); perform pg_temp.is(partners.plug_my_orders(pg_temp.id(11), o) -> 0 -> 'photos', '[]'::jsonb, 'gone'); perform pg_temp.is((select count(*)::int from partners.job_photo where order_id = o and gone_at is null), 0, 'every one');
  v := partners.take_unused_job_photos(200); perform pg_temp.is((select count(*)::int from jsonb_array_elements(v) x where (x ->> 'id')::uuid = any (f || s)), 3, 'the night takes them'); perform pg_temp.is((select count(*)::int from jsonb_array_elements(partners.take_unused_job_photos(200)) x where (x ->> 'id')::uuid = any (f)), 0, 'not twice in a night');
  n := partners.drop_job_photos(f); perform pg_temp.is(n, 2, 'dropped');
end $$;

-- No to everything: the bill is the fee, or 0 with a free check. The order stays Working with an oil change half done (11, 38).
do $$
declare o uuid; q uuid;
begin
  o := pg_temp.order(12, 'A', '{"services":[],"fee":2500,"problem":{"area":"noise","words":"A knock in front","canDrive":true}}', 'fee'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived');
  q := pg_temp.send(3, o, '[{"kind":"suspension","words":"New bushings","price":9000}]'); perform pg_temp.tick(12, o, q, '{}', 2500); perform pg_temp.refused(format('select pg_temp.shop(3, %L, %L)', o, 'start'), 'PT409', 'nothing_agreed', 'nothing to start');
  perform pg_temp.shop(3, o, 'ready', '{"jobs":[]}'); perform pg_temp.adds_up(); perform pg_temp.is((pg_temp.o(o)).bill_jmd, 2500::numeric, 'only the fee'); perform pg_temp.shop(3, o, 'paid', '{"how":"card"}');
  o := pg_temp.order(13, 'A', '{}', 'half'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived'); perform pg_temp.shop(3, o, 'start'); q := pg_temp.send(3, o, '[{"kind":"belts","words":"Fan belt","price":7000}]'); perform pg_temp.tick(13, o, q, '{}', 8000);
  perform pg_temp.is(pg_temp.state(o), 'working', 'still working'); perform pg_temp.shop(3, o, 'ready', pg_temp.all_done(o)); perform pg_temp.is((pg_temp.o(o)).bill_jmd, 8000::numeric, 'the oil change is billed'); perform pg_temp.shop(3, o, 'paid', '{"how":"cash"}'); perform pg_temp.adds_up();
end $$;

-- Reminders, the same tap twice (17), a shop Roam paused, limits, and an order that never started.
do $$
declare o uuid; q uuid; v jsonb; k text := 'mech4-once-key-1'; n int;
begin
  o := pg_temp.order(14, 'A', '{}', 'once'); perform pg_temp.shop(3, o, 'yes'); perform pg_temp.shop(3, o, 'arrived');
  v := partners.shop_send_prices(pg_temp.id(3), pg_temp.b('A'), o, '{"jobs":[{"kind":"belts","words":"Fan belt","price":7000}]}', k || '|p'); perform pg_temp.is(partners.shop_send_prices(pg_temp.id(3), pg_temp.b('A'), o, '{"jobs":[{"kind":"belts","words":"Fan belt","price":7000}]}', k || '|p'), v, 'sent twice is one'); q := (v ->> 'listId')::uuid; perform pg_temp.is((select count(*)::int from partners.job_quote where order_id = o), 1, 'one list');
  update partners.job_quote set sent_at = now() - interval '61 minutes' where id = q; perform partners.run_orders(); perform partners.run_orders(); perform pg_temp.is((select count(*)::int from partners.job_notice where order_id = o and kind = 'prices_soon' and channel = 'plug'), 1, 'reminded once');
  update partners.job_quote set sent_at = now() - interval '2 days' where id = q; perform partners.run_orders(); perform partners.run_orders(); perform pg_temp.is((select count(*)::int from partners.job_notice where order_id = o and kind = 'prices_soon' and channel = 'plug'), 2, 'and the next morning, then no more');
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b('A'), 'suspend', 'Check', 'mech4-pause'); perform pg_temp.back(3, o, q); perform pg_temp.refused(format('select pg_temp.send(3, %L, %L)', o, '[{"kind":"belts","words":"Fan belt","price":7000}]'), 'PT423', null, 'a paused shop asks for nothing new'); perform partners.admin_set_status(pg_temp.id(9), pg_temp.b('A'), 'reopen', 'Fine now', 'mech4-again');
  q := pg_temp.send(3, o, '[{"kind":"belts","words":"Fan belt","price":7000}]'); v := partners.plug_answer_prices(pg_temp.id(14), o, q, jsonb_build_object('yes', jsonb_build_array(pg_temp.line(q, 'Fan belt')), 'total', 15000), k || '|t'); perform pg_temp.is(partners.plug_answer_prices(pg_temp.id(14), o, q, jsonb_build_object('yes', jsonb_build_array(pg_temp.line(q, 'Fan belt')), 'total', 15000), k || '|t'), v, 'ticked twice is one'); perform pg_temp.adds_up();
  -- 12 photos waiting, not 13. Those not sent in a day go.
  for n in 1..12 loop perform pg_temp.photo(15, null, 'many' || n); end loop; perform pg_temp.refused($q$select pg_temp.photo(15, null, 'many13')$q$, 'PT409', 'too_many_photos', 'the 13th');
  update partners.job_photo set created_at = now() - interval '25 hours' where by_user = pg_temp.id(15); perform pg_temp.is((select count(*)::int from jsonb_array_elements(partners.take_unused_job_photos(200)) x join partners.job_photo p on p.id = (x ->> 'id')::uuid and p.by_user = pg_temp.id(15)), 12, 'never sent');
  -- Said no: its photos can't be opened from that moment.
  o := pg_temp.order(16, 'A', jsonb_build_object('fee', 2500, 'problem', jsonb_build_object('area', 'leak', 'words', 'Water under it', 'canDrive', false, 'photos', jsonb_build_array(pg_temp.photo(16, null, 'z')))), 'nope'); perform pg_temp.shop(3, o, 'no', '{"reason":"cant_do"}'); perform pg_temp.is(partners.shop_order(pg_temp.id(1), pg_temp.b('A'), o) -> 'order' -> 'photos', '[]'::jsonb, 'gone with the no');
  -- An account that goes takes its loose photos too.
  perform pg_temp.photo(17, null, 'bye'); delete from explorer.profile where user_id = pg_temp.id(17); perform pg_temp.is((select count(*)::int from partners.job_photo where by_user = pg_temp.id(17) and gone_at is null), 0, 'gone with the account');
end $$;
rollback;
\echo mechanics prices ok
