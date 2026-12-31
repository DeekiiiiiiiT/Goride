-- Store stock in Roam Plug, slice 1 (docs/plans/plug-store-stock.md §9).
-- Run on a test copy: docker exec -i supabase_db_Goride_b psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own businesses, parts and places. Everything is rolled back.
begin;
create function pg_temp.refused(p_sql text, p_state text, p_code text, p_label text) returns void language plpgsql as $$
declare d text; m text;
begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics d = pg_exception_detail, m = message_text;
    if sqlstate <> p_state or (p_code is not null and coalesce(nullif(d, ''), '{}')::jsonb ->> 'code' is distinct from p_code) then raise exception '%: wrong refusal % / % / %', p_label, sqlstate, m, d; end if;
    return;
  end;
  raise exception '%: was allowed', p_label;
end $$;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('51060000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 1. Doors ----------------------------------------------------------------------------------------
do $$
declare r record; t text;
  v_open text[] := array['plug_part', 'plug_car_stock', 'plug_part_shops', 'plug_find', 'plug_sure_parts', 'plug_shop', 'plug_nobody_had', 'set_shop_plug', 'admin_shops_to_check', 'admin_check_shop'];
  v_shut text[] := array['plug_print', 'plug_json', 'guard_place', 'sync_place', 'drop_place', 'shop_changed', 'stock_days', 'car_parts', 'plug_row', 'places_near'];
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname = any (v_open || v_shut) loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
    if has_function_privilege('service_role', r.oid, 'execute') <> (r.proname = any (v_open)) then raise exception '% has the wrong door for the server', r.proname; end if;
  end loop;
  foreach t in array array['partners.on_plug_shop', 'partners.on_plug_item'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select') or has_table_privilege('service_role', t, 'select') then raise exception '% is open', t; end if;
  end loop;
end $$;

-- 2. Setup ----------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'plug-stock-check-' || n || '@local.test' from generate_series(1, 9) n;
-- The roles come from the starter data, which GitHub's database doesn't have.
insert into platform.roles (name, display_name, level) values ('platform_owner', 'Platform owner', 90), ('platform_analyst', 'Platform analyst', 40) on conflict (name) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(x.n), r.id, 'global', 'active' from (values (9, 'platform_owner'), (8, 'platform_analyst')) x (n, role) join platform.roles r on r.name = x.role;
insert into partners.business (id, name, parish, status, created_by, approved_at) values
  (pg_temp.id(10), 'Chk Auto', 'Kingston', 'approved', pg_temp.id(1), now()), (pg_temp.id(20), 'Chk Spares', 'St Ann', 'approved', pg_temp.id(4), now());
insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in (pg_temp.id(10), pg_temp.id(20));
insert into partners.member (business_id, user_id, role, created_by) values
  (pg_temp.id(10), pg_temp.id(1), 'owner', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(3), 'staff', pg_temp.id(1)), (pg_temp.id(20), pg_temp.id(4), 'owner', pg_temp.id(4));
insert into partners.location (id, business_id, name, parish, address, phone, lat, lng, created_by) values
  (pg_temp.id(11), pg_temp.id(10), 'Chk shop one', 'Kingston', '1 Chk Rd', '876-555-0111', 17.9001, -77.3001, pg_temp.id(1)), (pg_temp.id(12), pg_temp.id(10), 'Chk shop two', 'Kingston', null, null, null, null, pg_temp.id(1)),
  (pg_temp.id(21), pg_temp.id(20), '<b>Chk</b> & shop', 'St Ann', null, null, 17.9002, -77.3001, pg_temp.id(4));
insert into public.part_interchange_group (id, code, fit_scope) values (pg_temp.id(30), 'PSS-CHK-1', 'body');
insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id)
  select pg_temp.id(40 + n), (select id from public.part_category limit 1), 'Chkzq pads', 'PSS-CHK-' || n, 'ChkMaker' || n, 'https://example.test/x', case when n = 4 then 'pending' else 'confirmed' end, pg_temp.id(30) from generate_series(1, 4) n;
insert into public.vehicle_catalog (id, make, model, production_start_year, production_end_year) values (pg_temp.id(50), 'Chkota', 'Chkmy', 2012, 2022);
insert into public.part_listing (interchange_group_id, vehicle_catalog_id, year_from, year_to, evidence_url) values (pg_temp.id(30), pg_temp.id(50), 2016, 2018, 'https://example.test/x');

create function pg_temp.item(p_owner int, p_business int, p_shop int, p_item jsonb, p_count int, p_key text) returns uuid language sql as $$
  select (partners.create_item(pg_temp.id(p_owner), pg_temp.id(p_business), pg_temp.id(p_shop), p_item, p_count, p_key) ->> 'itemId')::uuid $$;
create temp table made (k text primary key, id uuid);
insert into made values
  ('pads', pg_temp.item(1, 10, 11, '{"name":"Chkzq front pads","brand":"ChkMaker1","partNumber":"PSS-CHK-1","price":5000,"cost":3111,"shelfSpot":"SecretSpot","sku":"SecretSku","barcode":"SecretBar","condition":"new","partType":"genuine"}', 2, 'pss-item-01')),
  ('used', pg_temp.item(4, 20, 21, '{"name":"Chkzq 100% used pads","condition":"used","partType":"aftermarket"}', 3, 'pss-item-02')),
  ('none', pg_temp.item(1, 10, 11, '{"name":"Chkzq none left","price":100}', 0, 'pss-item-03')),
  ('nopin', pg_temp.item(1, 10, 12, '{"name":"Chkzq in the shop with no pin","price":100}', 5, 'pss-item-04'));
update partners.stock_item set part_master_id = pg_temp.id(41) where id = (select id from made where k = 'pads');
update partners.stock_item set part_master_id = pg_temp.id(42) where id = (select id from made where k = 'used');

create function pg_temp.find(q text, p_place text default null) returns text language sql as $$ select coalesce(string_agg(r ->> 'name', ', ' order by n), '') from jsonb_array_elements(partners.plug_find(p_place, q, null, null, null) -> 'rows') with ordinality x (r, n) $$;
create function pg_temp.plug(p_shop int) returns jsonb language sql as $$ select partners.plug_json(l) from partners.location l where l.id = pg_temp.id(p_shop) $$;
create function pg_temp.place(p_shop int) returns text language sql as $$ select l.place_id from partners.location l where l.id = pg_temp.id(p_shop) $$;
create function pg_temp.seen(p_shop int) returns text language sql as $$ select partners.plug_print(l) from partners.location l where l.id = pg_temp.id(p_shop) $$;
create function pg_temp.waiting() returns text language sql as $$ select coalesce(string_agg(r ->> 'name', ', ' order by r ->> 'name'), '') from jsonb_array_elements(partners.admin_shops_to_check(pg_temp.id(9), pg_temp.id(10)) || partners.admin_shops_to_check(pg_temp.id(9), pg_temp.id(20))) r $$;
create function pg_temp.map(p_shop int) returns text language sql as $$ select p.name || '|' || p.lat from places.public_place p where p.id = pg_temp.place(p_shop) $$;

-- 3. Roam checks a shop ---------------------------------------------------------------------------
do $$
declare v jsonb; v_near text; v_far text; v_one text; s text; roam uuid := pg_temp.id(9);
begin
  perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'waiting', 'a new shop waits'); perform pg_temp.is(pg_temp.plug(12) ->> 'state', 'no_pin', 'no pin'); perform pg_temp.is((pg_temp.plug(11) ->> 'on')::boolean, true, 'on from the start');
  perform pg_temp.is(pg_temp.find('chkzq'), '', 'nothing shows before the check'); perform pg_temp.is(pg_temp.waiting(), '<b>Chk</b> & shop, Chk shop one', 'both wait, the one with no pin does not');
  -- A parts store already there (11 m), one too far (about 110 m), and a gas station right on it.
  insert into places.place (place_type, name, brand_id, lat, lng, status, origin_app, phone) values ('parts_store', 'Old map store', null, 17.9002, -77.3001, 'verified', 'manual', '1') returning id into v_near;
  insert into places.place (place_type, name, lat, lng, status, origin_app) values ('parts_store', 'Far store', 17.9012, -77.3001, 'verified', 'manual') returning id into v_far;
  insert into places.place (place_type, name, lat, lng, status, origin_app) values ('gas_station', 'Chk gas', 17.9001, -77.3001, 'verified', 'manual');
  select r -> 'near' into v from jsonb_array_elements(partners.admin_shops_to_check(roam, pg_temp.id(10))) r where r ->> 'shopId' = pg_temp.id(11)::text;
  perform pg_temp.is(jsonb_array_length(v), 1, 'one store near'); perform pg_temp.is(v -> 0 ->> 'place', v_near, 'the near one');
  -- Who may.
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''ok'',null,%L,null,''pss-chk-001'')', pg_temp.id(1), pg_temp.id(11), pg_temp.seen(11)), 'PT403', 'not_roam_staff', 'a store owner checks');
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''ok'',null,%L,null,''pss-chk-002'')', pg_temp.id(8), pg_temp.id(11), pg_temp.seen(11)), 'PT403', 'not_allowed', 'an analyst checks');
  perform partners.admin_shops_to_check(pg_temp.id(8));
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''ok'',null,''old'',null,''pss-chk-003'')', roam, pg_temp.id(11)), 'PT409', 'changed', 'the shop changed meanwhile');
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''no'',null,%L,'' '',''pss-chk-004'')', roam, pg_temp.id(11), pg_temp.seen(11)), 'PT422', 'reason', 'no without why');
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''same'',%L,%L,null,''pss-chk-005'')', roam, pg_temp.id(11), v_far, pg_temp.seen(11)), 'PT409', 'place_taken', 'same as a far place');
  -- Shop one is the store on the map already; shop B is a different one.
  v := partners.admin_check_shop(roam, pg_temp.id(11), 'same', v_near, pg_temp.seen(11), null, 'pss-chk-006');
  perform pg_temp.is(partners.admin_check_shop(roam, pg_temp.id(11), 'same', v_near, pg_temp.seen(11), null, 'pss-chk-006'), v, 'same key, first answer');
  perform pg_temp.is(pg_temp.place(11), v_near, 'took the place'); perform pg_temp.is(pg_temp.map(11), 'Chk shop one|17.9001', 'the map has the shop''s name and pin');
  perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'showing', 'showing');
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''ok'',null,%L,null,''pss-chk-007'')', roam, pg_temp.id(11), pg_temp.seen(11)), 'PT409', 'already_checked', 'checked twice');
  perform pg_temp.refused(format('select partners.admin_check_shop(%L,%L,''same'',%L,%L,null,''pss-chk-008'')', roam, pg_temp.id(21), v_near, pg_temp.seen(21)), 'PT409', 'place_taken', 'two shops, one place');
  perform partners.admin_check_shop(roam, pg_temp.id(21), 'ok', null, pg_temp.seen(21), null, 'pss-chk-009');
  if pg_temp.place(21) = v_near then raise exception 'shop B got the other shop''s place'; end if;
  begin update partners.location set place_id = v_near where id = pg_temp.id(21); raise exception 'one place for two shops'; exception when unique_violation then null; end;
  perform pg_temp.is(pg_temp.waiting(), '', 'nobody waits'); perform pg_temp.is(pg_temp.find('chkzq'), 'Chkzq 100% used pads, Chkzq front pads', 'both show; none left and no pin do not');
  -- A new name: the old one shows until it's checked, then a no with why, then the owner puts it back.
  v := partners.save_shop(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), '{"name":"Best Shop Ever","phone":"876-555-0222"}', 'pss-shop-01');
  perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'waiting', 'a new name waits'); perform pg_temp.is(pg_temp.plug(11) ->> 'shownAs', 'Chk shop one', 'shown as before');
  v := partners.plug_shop(pg_temp.place(11)); perform pg_temp.is(v ->> 'name', 'Chk shop one', 'customers see the old name'); perform pg_temp.is(v ->> 'phone', '876-555-0222', 'and the new phone');
  perform partners.admin_check_shop(roam, pg_temp.id(11), 'no', null, pg_temp.seen(11), 'Not its name', 'pss-chk-010');
  perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'no', 'refused'); perform pg_temp.is(pg_temp.plug(11) ->> 'why', 'Not its name', 'why'); perform pg_temp.is(pg_temp.waiting(), '', 'a refused one does not wait');
  perform pg_temp.is(pg_temp.map(11), 'Chk shop one|17.9001', 'the map keeps the old one');
  perform partners.save_shop(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), '{"name":"Chk shop one"}', 'pss-shop-02'); perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'showing', 'the old name needs no new check');
  -- A new pin waits too, then moves.
  perform partners.save_shop(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), '{"lat":17.95,"lng":-77.3}', 'pss-shop-03'); perform pg_temp.is(pg_temp.map(11), 'Chk shop one|17.9001', 'the old pin shows');
  perform partners.admin_check_shop(roam, pg_temp.id(11), 'ok', null, pg_temp.seen(11), null, 'pss-chk-011'); perform pg_temp.is(pg_temp.map(11), 'Chk shop one|17.95', 'the new pin');
  -- A new business name waits as well.
  perform partners.edit_business(pg_temp.id(1), pg_temp.id(10), '{"name":"Chk Auto Two"}', 'pss-edit-01'); perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'waiting', 'a new business name waits'); perform pg_temp.is(partners.plug_shop(pg_temp.place(11)) ->> 'business', 'Chk Auto', 'the old one shows');
  perform partners.admin_check_shop(roam, pg_temp.id(11), 'ok', null, pg_temp.seen(11), null, 'pss-chk-012'); perform pg_temp.is(partners.plug_shop(pg_temp.place(11)) ->> 'business', 'Chk Auto Two', 'then the new one');
  if (select count(*) from partners.admin_action a where a.action in ('shop_ok', 'shop_no') and a.business_id in (pg_temp.id(10), pg_temp.id(20))) <> 5 then raise exception 'the log misses a check'; end if;
  -- Dominion and the rest can't change these places, only read them.
  v_one := pg_temp.place(11);
  foreach s in array array['name = ''x''', 'lat = 18', 'phone = ''1''', 'status = ''closed''', 'address = ''x''', 'origin_app = ''manual'''] loop perform pg_temp.refused(format('update places.place set %s where id = %L', s, v_one), 'PT409', null, 'someone else changes ' || s); end loop;
  perform pg_temp.refused(format('delete from places.place where id = %L', v_one), 'PT409', null, 'someone else deletes it');
  update places.place set name = 'Far store 2' where id = v_far;
end $$;

-- 4. What shows, and when it stops ----------------------------------------------------------------
do $$
declare v jsonb; pads uuid := (select id from made where k = 'pads'); used uuid := (select id from made where k = 'used'); hold uuid; one uuid := pg_temp.id(11); a uuid := pg_temp.id(10); me uuid := pg_temp.id(1); s text; v_both text := 'Chkzq 100% used pads, Chkzq front pads'; b text := 'Chkzq 100% used pads';
begin
  -- All held, then the hold ends.
  v := partners.save_hold(me, a, null, jsonb_build_object('itemId', pads, 'name', 'SecretCustomer', 'phone', '876-555-0999', 'qty', 2, 'hours', 2), 'pss-hold-01');
  perform pg_temp.is(pg_temp.find('chkzq'), b, 'all held'); update partners.hold set until = now() - interval '1 minute' where stock_item_id = pads; perform pg_temp.is(pg_temp.find('chkzq'), v_both, 'the hold ended');
  -- Faulty only, archived, none left.
  update partners.stock_item set on_hand = 0, faulty_on_hand = 2 where id = pads; perform pg_temp.is(pg_temp.find('chkzq'), b, 'faulty only'); update partners.stock_item set on_hand = 2, faulty_on_hand = 0 where id = pads;
  update partners.stock_item set archived_at = now(), on_hand = 0 where id = pads; perform pg_temp.is(pg_temp.find('chkzq'), b, 'archived'); update partners.stock_item set archived_at = null, on_hand = 2 where id = pads;
  -- The switch: only an owner, only their own shop.
  perform pg_temp.refused(format('select partners.set_shop_plug(%L,%L,%L,''{"on":false}'',''pss-plug-01'')', pg_temp.id(2), a, one), 'PT403', 'not_allowed', 'a manager');
  perform pg_temp.refused(format('select partners.set_shop_plug(%L,%L,%L,''{"on":false}'',''pss-plug-02'')', pg_temp.id(3), a, one), 'PT403', 'not_allowed', 'counter staff');
  perform pg_temp.refused(format('select partners.set_shop_plug(%L,%L,%L,''{"on":false}'',''pss-plug-03'')', pg_temp.id(4), a, one), 'PT404', 'not_found', 'another business');
  perform pg_temp.refused(format('select partners.set_shop_plug(%L,%L,%L,''{"on":false}'',''pss-plug-04'')', pg_temp.id(4), pg_temp.id(20), one), 'PT404', 'not_found', 'another business''s shop');
  perform partners.set_shop_plug(me, a, one, '{"on":false,"whatsapp":"8765550333"}', 'pss-plug-05');
  perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'off', 'off'); perform pg_temp.is(pg_temp.find('chkzq'), b, 'off: no parts'); perform pg_temp.is(pg_temp.map(11), null, 'off: no pin'); perform pg_temp.is(partners.plug_shop(pg_temp.place(11)), null, 'off: no page'); perform pg_temp.is(partners.plug_find(pg_temp.place(11), null, null, null, null), null, 'off: no list');
  perform partners.set_shop_plug(me, a, one, '{"on":true}', 'pss-plug-06'); perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'showing', 'on again, no new check'); perform pg_temp.is(pg_temp.map(11), 'Chk shop one|17.95', 'the pin is back'); perform pg_temp.is(partners.plug_shop(pg_temp.place(11)) ->> 'whatsapp', '8765550333', 'WhatsApp kept');
  -- Suspended, waiting, reopened.
  perform partners.admin_set_status(pg_temp.id(9), a, 'suspend', 'Check', 'pss-stat-01'); perform pg_temp.is(pg_temp.find('chkzq'), b, 'suspended'); perform pg_temp.is(pg_temp.map(11), null, 'suspended: no pin'); perform pg_temp.is(pg_temp.plug(11) ->> 'state', 'paused', 'paused');
  perform partners.admin_set_status(pg_temp.id(9), a, 'reopen', 'Check', 'pss-stat-02'); perform pg_temp.is(pg_temp.find('chkzq'), v_both, 'reopened');
  update partners.business set status = 'waiting' where id = a; perform pg_temp.is(pg_temp.find('chkzq'), b, 'waiting'); update partners.business set status = 'approved' where id = a;
  -- Days since the last change: 13, 60, 61. The shop stays on the map.
  alter table partners.stock_move disable trigger user;
  foreach s in array array['13', '14', '15', '60', '61'] loop
    update partners.stock_move set created_at = now() - make_interval(days => s::int) where location_id = one;
    perform pg_temp.is(partners.plug_shop(pg_temp.place(11)) ->> 'days', s, s || ' days'); perform pg_temp.is(pg_temp.find('chkzq'), case when s = '61' then b else v_both end, 'parts at ' || s || ' days');
  end loop;
  perform pg_temp.is(pg_temp.map(11), 'Chk shop one|17.95', 'an old shop stays on the map'); update partners.stock_move set created_at = now() where location_id = one;
  alter table partners.stock_move enable trigger user;
end $$;

-- 5. Fits, swaps, search --------------------------------------------------------------------------
create function pg_temp.fits(p_year int, p_part text, p_label boolean default true) returns text language sql as $$ select coalesce((select r ->> 'fits' from jsonb_array_elements(partners.plug_find(null, 'chkzq', pg_temp.id(50), p_year, null, p_label) -> 'rows') r where r ->> 'partId' = p_part), 'no word') $$;
do $$
declare v jsonb; p text; q text; pads text := 'Chkzq front pads'; one text := pg_temp.place(11); part uuid := pg_temp.id(41);
begin
  perform pg_temp.is(pg_temp.fits(2017, part::text), 'true', 'fits a 2017'); perform pg_temp.is(pg_temp.fits(2020, part::text), 'no word', 'a 2020: nothing is said, never "does not fit"');
  -- Without the ID label only what every version takes is said to fit. One version on the list proves nothing.
  perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'no word', 'no label, one version listed'); perform pg_temp.is(pg_temp.fits(2017, part::text, null), 'no word', 'not said'); perform pg_temp.is(partners.plug_sure_parts(pg_temp.id(50), 2017), '{}'::uuid[], 'nothing is sure');
  insert into public.vehicle_catalog (id, make, model, production_start_year, production_end_year, catalog_trim) values (pg_temp.id(51), 'Chkota', 'Chkmy', 2012, 2022, 'Sport');
  perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'no word', 'another version without it'); perform pg_temp.is(pg_temp.fits(2017, part::text), 'true', 'with the label the other version doesn''t matter');
  perform pg_temp.is((select count(*)::int from public.parts_for_vehicle(pg_temp.id(51), null, 2017) f where f.part_id = part and f.match_status = 'live'), 1, 'the shared list lends it to the other version');
  perform pg_temp.is(part = any (partners.plug_sure_parts(pg_temp.id(51), 2017, true)), false, 'lent from another version is never a sure fit, even with the label');
  insert into public.part_listing (interchange_group_id, vehicle_catalog_id, year_from, year_to, evidence_url) values (pg_temp.id(30), pg_temp.id(51), 2016, 2018, 'https://example.test/y');
  perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'true', 'the same on every version');
  insert into public.vehicle_catalog (id, make, model, production_start_year, production_end_year, catalog_trim, engine_displacement_cc) values (pg_temp.id(52), 'Chkota', 'Chkmy', 2019, 2022, 'Late', null), (pg_temp.id(53), 'Chkota', 'Chkmy Plus', 2012, 2022, 'Other', null);
  perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'true', 'one made later, and another model, are not this car');
  update public.vehicle_catalog set production_start_year = 2015 where id = pg_temp.id(52); perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'no word', 'a third version without it');
  update public.vehicle_catalog set status = 'retired', retired_at = now() where id = pg_temp.id(52); perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'true', 'one taken out doesn''t count');
  update public.vehicle_catalog set catalog_trim = null, production_start_year = 2013 where id = pg_temp.id(51); perform pg_temp.is(pg_temp.fits(2017, part::text, false), 'no word', 'the same version listed twice is still one');
  perform pg_temp.is(partners.plug_car_stock(pg_temp.id(50), 2020), '[]'::jsonb, 'nothing for a 2020');
  select jsonb_agg(r order by r ->> 'partId') into v from jsonb_array_elements(partners.plug_car_stock(pg_temp.id(50), 2017)) r;
  perform pg_temp.is(v, jsonb_build_array(jsonb_build_object('partId', part, 'shops', 1, 'price', 5000.00), jsonb_build_object('partId', pg_temp.id(42), 'shops', 1, 'price', null)), 'shops and the lowest price');
  -- On the car's list, its fit still being checked: the shops count, "fits" isn't said.
  insert into public.platform_feature_flags (name, enabled) values ('parts_auto_match_enabled', true) on conflict (name) do update set enabled = true;
  insert into public.part_fit_derived (interchange_group_id, vehicle_catalog_id, year_from, year_to, rule, reason_code, status) values (pg_temp.id(30), pg_temp.id(50), 2021, 2021, 'oe_number', 'oe_number', 'needs_checking');
  perform pg_temp.is(jsonb_array_length(partners.plug_car_stock(pg_temp.id(50), 2021)), 2, 'a fit being checked: the shops still count'); perform pg_temp.is(pg_temp.fits(2021, part::text), 'no word', 'a fit being checked is never said');
  -- Swaps: only what Roam checked.
  v := partners.plug_part_shops(part, null, null); perform pg_temp.is(jsonb_array_length(v -> 'shops'), 1, 'one shop'); perform pg_temp.is(jsonb_array_length(v -> 'swaps'), 0, 'an unchecked group is no swap');
  perform public.set_part_swap_check(pg_temp.id(9), pg_temp.id(30), array[part, pg_temp.id(42)], 'Same maker drawing', public.swap_group_version(pg_temp.id(30)));
  v := partners.plug_part_shops(part, null, null); perform pg_temp.is(v -> 'swaps' -> 0 ->> 'name', 'Chkzq 100% used pads', 'the checked swap'); perform pg_temp.is(v -> 'swaps' -> 0 -> 'price', 'null'::jsonb, 'no price is null, never 0');
  perform pg_temp.is(partners.plug_part_shops(pg_temp.id(44), null, null), null, 'a part that isn''t confirmed'); perform pg_temp.is(partners.plug_part(pg_temp.id(44)), null, 'nor its page'); perform pg_temp.is(partners.plug_part(part) ->> 'part_name', 'Chkzq pads', 'a part without a car');
  -- Search.
  foreach q in array array['PSS-CHK-1', 'psschk1', 'pss chk-1', 'chkzq front', 'FRONT  chkzq', 'chkmaker1'] loop perform pg_temp.is(pg_temp.find(q), pads, 'search ' || q); end loop;
  foreach q in array array['', 'ch', '%%%', '___', '100_ used', 'chkzq zzz', 'SecretSku', 'SecretSpot', 'SecretBar'] loop perform pg_temp.is(pg_temp.find(q), '', 'search ' || q); end loop;
  perform pg_temp.is(pg_temp.find('chkzq 100%'), 'Chkzq 100% used pads', 'a real %'); perform pg_temp.is(pg_temp.find('', one), pads, 'one shop''s parts'); perform pg_temp.is(pg_temp.find('ch', one), pads, 'two letters in one shop'); perform pg_temp.is(pg_temp.find('used', one), '', 'another shop''s part');
  -- More than 200.
  insert into partners.stock_item (business_id, location_id, name, sku, on_hand, created_by) select pg_temp.id(10), pg_temp.id(11), 'Manyq ' || lpad(n::text, 3, '0'), 'MANYQ' || n, 1, pg_temp.id(1) from generate_series(1, 230) n;
  v := partners.plug_find(null, 'manyq', null, null, null); perform pg_temp.is(jsonb_array_length(v -> 'rows'), 50, 'a page'); perform pg_temp.is(v ->> 'next', '50', 'next');
  v := partners.plug_find(null, 'manyq', null, null, 50); perform pg_temp.is(v -> 'rows' -> 0 ->> 'name', 'Manyq 051', 'page two');
  v := partners.plug_find(null, 'manyq', null, null, 150); perform pg_temp.is(v -> 'rows' -> 49 ->> 'name', 'Manyq 200', 'the 200th'); perform pg_temp.is(v ->> 'next', null, 'and no more'); perform pg_temp.is(jsonb_array_length(partners.plug_find(null, 'manyq', null, null, 999) -> 'rows'), 0, 'nothing past 200');
end $$;

-- 6. Every field of every answer is on the list (R3) ----------------------------------------------
create function pg_temp.keys(j jsonb) returns text language sql as $$
  with recursive w (v) as (select j union all select x.v from w cross join lateral (
    select e.value as v from jsonb_each(case when jsonb_typeof(w.v) = 'object' then w.v end) e union all select a.value from jsonb_array_elements(case when jsonb_typeof(w.v) = 'array' then w.v end) a) x)
  select string_agg(distinct k, ',' order by k) from w, jsonb_object_keys(case when jsonb_typeof(w.v) = 'object' then w.v end) k $$;
do $$
declare v_row text := 'address,brand,condition,days,fits,hours,id,lat,lng,name,number,parish,partId,phone,photo,place,price,shop,type,whatsapp'; v_all jsonb; one text := pg_temp.place(11); s text;
begin
  perform pg_temp.is(pg_temp.keys(partners.plug_find(null, 'chkzq', null, null, null) -> 'rows'), v_row, 'search fields');
  perform pg_temp.is(pg_temp.keys(partners.plug_part_shops(pg_temp.id(41), null, null)), replace(v_row, 'shop,', 'shop,shops,swaps,'), 'part fields');
  perform pg_temp.is(pg_temp.keys(partners.plug_shop(one)), 'address,asks,business,days,hours,lat,lng,name,parish,phone,photo,place,whatsapp', 'shop fields');
  perform pg_temp.is(pg_temp.keys(partners.plug_car_stock(pg_temp.id(50), 2017)), 'partId,price,shops', 'car fields');
  perform pg_temp.is(pg_temp.keys(partners.plug_part(pg_temp.id(41))), 'description,manufacturer,oem_part_number,part_id,part_name', 'catalogue fields');
  v_all := jsonb_build_array(partners.plug_find(null, 'chkzq', null, null, null), partners.plug_find(one, null, null, null, null), partners.plug_part_shops(pg_temp.id(41), pg_temp.id(50), 2017), partners.plug_shop(one), partners.plug_car_stock(pg_temp.id(50), 2017), (select to_jsonb(p) from places.public_place p where p.id = one));
  foreach s in array array['secret', '3111', 'sku', 'local.test', pg_temp.id(1)::text, pg_temp.id(11)::text, pg_temp.id(10)::text] loop if v_all::text ilike '%' || s || '%' then raise exception 'an answer holds %', s; end if; end loop;
end $$;

-- 7. Searched, nobody had it: never who -----------------------------------------------------------
do $$
declare q text; n bigint := (select count(*) from places.demand_search);
begin
  foreach q in array array['', '  ', 'me@x.com', '876-555-0100', '+1 876 555 0100', '(876) 555-0100', '555-0100', '5550100', 'call 1 876 5550100', 'pads 876 555 0100'] loop perform partners.plug_nobody_had(q, null); end loop;
  perform pg_temp.is((select count(*) from places.demand_search), n, 'phones and emails are not kept');
  foreach q in array array['  Akebono   pads ', '04465-B1010', '90915-YZZE1', '15400-PLM-A02'] loop perform partners.plug_nobody_had(q, null); end loop;
  perform pg_temp.is((select count(*) from places.demand_search), n + 4, 'words and part numbers are');
  perform pg_temp.is((select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'places.demand_search'::regclass and attnum > 0 and not attisdropped), 'id,variant_id,query,created_at,part_id', 'nothing about who');
end $$;

-- 8. Closing, and the 12-month clean-up -----------------------------------------------------------
do $$
declare one text := pg_temp.place(11); two text := pg_temp.place(21); r places.place;
begin
  -- Closing the business.
  perform partners.close_business(pg_temp.id(4), pg_temp.id(20), 'Chk Spares', 'pss-close-1'); perform pg_temp.is(pg_temp.map(21), null, 'closed: no pin'); perform pg_temp.is(pg_temp.find('chkzq'), 'Chkzq front pads', 'closed: no parts');
  insert into places.place_evidence (place_id, user_hash) values (one, 'chk');
  -- The clean-up deletes the shop's row; the place follows it.
  alter table partners.stock_item disable trigger user; alter table partners.stock_move disable trigger user; alter table partners.location disable trigger location_close_when_empty;
  delete from partners.hold where business_id in (pg_temp.id(10), pg_temp.id(20)); delete from partners.stock_move where business_id in (pg_temp.id(10), pg_temp.id(20)); delete from partners.stock_item where business_id in (pg_temp.id(10), pg_temp.id(20));
  delete from partners.location where id in (pg_temp.id(11), pg_temp.id(21));
  perform pg_temp.is((select count(*) from places.place where id = two), 0::bigint, 'nothing points at it: gone');
  -- A person sent something about the other one: it stays, empty.
  select * into r from places.place where id = one;
  perform pg_temp.is(concat_ws('|', r.name, r.status, r.phone, r.address, r.operator), 'Deleted shop|closed', 'kept, but empty');
  perform pg_temp.is((select count(*) from places.public_place where id in (one, two)), 0::bigint, 'not on the map');
  perform pg_temp.is((select count(*) from fleet.master_change_log where record_id in (one, two)), 0::bigint, 'the change log forgot them');
end $$;
rollback;
\echo 'plug_store_stock_checks: ok'
