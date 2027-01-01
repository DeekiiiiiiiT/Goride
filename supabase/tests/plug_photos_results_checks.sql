-- Photos and results in Roam Plug, slice 2 (docs/plans/plug-store-stock.md §15.7).
-- Run on a test copy: docker exec -i supabase_db_Goride_b psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own businesses, parts, photos and searches. Everything is rolled back.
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('51080000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 1. Doors (31) -----------------------------------------------------------------------------------
do $$
declare r record; t text; n int := 0;
  v_open text[] := array['start_shop_photo', 'finish_shop_photo', 'delete_shop_photo', 'plug_item_photos', 'plug_count', 'plug_nobody_had_part', 'plug_results', 'admin_photos_to_check', 'admin_check_photos',
    'start_photo', 'get_item', 'list_shops', 'take_unused_photos', 'drop_photos', 'plug_find', 'plug_shop'];
  v_shut text[] := array['claim_photo', 'photo_json', 'photos_json', 'shop_photo_json', 'lock_shop', 'photo_used', 'plug_photo', 'plug_row', 'week_start', 'word_key', 'number_like', 'known_words', 'photo_about'];
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname = any (v_open || v_shut) loop
    n := n + 1;
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
    if has_function_privilege('service_role', r.oid, 'execute') <> (r.proname = any (v_open)) then raise exception '% has the wrong door for the server', r.proname; end if;
  end loop;
  perform pg_temp.is(n, 29, 'every function is there');
  foreach t in array array['partners.shop_photo', 'partners.plug_week'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select') or has_table_privilege('service_role', t, 'select') then raise exception '% is open', t; end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = t::regclass) then raise exception '% has no row security', t; end if;
  end loop;
end $$;

-- 2. Setup ----------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'plug-photo-check-' || n || '@local.test' from generate_series(1, 9) n;
insert into platform.roles (name, display_name, level) values ('platform_owner', 'Platform owner', 90), ('platform_analyst', 'Platform analyst', 40) on conflict (name) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(x.n), r.id, 'global', 'active' from (values (9, 'platform_owner'), (7, 'platform_owner'), (8, 'platform_analyst')) x (n, role) join platform.roles r on r.name = x.role;
insert into partners.business (id, name, parish, status, created_by, approved_at) values
  (pg_temp.id(10), 'Php Auto', 'Kingston', 'approved', pg_temp.id(1), now()), (pg_temp.id(20), 'Php Spares', 'St Ann', 'approved', pg_temp.id(4), now());
insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in (pg_temp.id(10), pg_temp.id(20));
insert into partners.member (business_id, user_id, role, created_by) values
  (pg_temp.id(10), pg_temp.id(1), 'owner', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(3), 'staff', pg_temp.id(1)), (pg_temp.id(20), pg_temp.id(4), 'owner', pg_temp.id(4));
insert into partners.location (id, business_id, name, parish, lat, lng, created_by) values
  (pg_temp.id(11), pg_temp.id(10), 'Php shop one', 'Kingston', 17.8101, -77.2101, pg_temp.id(1)), (pg_temp.id(12), pg_temp.id(10), 'Php shop two', 'Kingston', 17.8201, -77.2201, pg_temp.id(1)),
  (pg_temp.id(21), pg_temp.id(20), 'Php other', 'St Ann', 17.8301, -77.2301, pg_temp.id(4));
do $$ declare s int; begin foreach s in array array[11, 12, 21] loop
  perform partners.admin_check_shop(pg_temp.id(9), pg_temp.id(s), 'ok', null, (select partners.plug_print(l) from partners.location l where l.id = pg_temp.id(s)), null, 'php-shop-' || s);
end loop; end $$;
insert into public.part_interchange_group (id, code, fit_scope) values (pg_temp.id(30), 'PHP-CHK-1', 'body');
insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id)
  select pg_temp.id(40 + n), (select id from public.part_category limit 1), 'Phpzq pad set', 'PHP-CHK-' || n, 'PhpMaker', 'https://example.test/x', case when n = 2 then 'pending' else 'confirmed' end, pg_temp.id(30) from generate_series(1, 2) n;
insert into public.vehicle_catalog (id, make, model) values (pg_temp.id(50), 'Phpota', 'X-Phpmy');
create temp table made (k text primary key, id uuid);
insert into made select x.k, (partners.create_item(pg_temp.id(x.o), pg_temp.id(x.b), pg_temp.id(x.s), x.d::jsonb, x.c, 'php-item-' || x.k) ->> 'itemId')::uuid from (values
  ('pads', 1, 10, 11, '{"name":"Phpzq front pads","price":5000,"cost":3111,"shelfSpot":"SecretSpot"}', 2),
  ('filter', 1, 10, 11, '{"name":"Phpzq filter","price":900}', 3),
  ('other', 4, 20, 21, '{"name":"Phpzq other pads","price":10}', 1)) x (k, o, b, s, d, c);
create function pg_temp.item(p text) returns uuid language sql as $$ select id from made where k = p $$;
create function pg_temp.place(p_shop int) returns text language sql as $$ select l.place_id from partners.location l where l.id = pg_temp.id(p_shop) $$;
create temp table shot (k text primary key, id uuid);
create function pg_temp.shoot(p_name text, p_item text, p_age interval default '0') returns void language plpgsql as $$
declare v jsonb; o int := case when p_item = 'other' then 4 else 1 end; b int := case when p_item = 'other' then 20 else 10 end;
begin
  v := partners.start_photo(pg_temp.id(o), pg_temp.id(b), pg_temp.item(p_item), '{"big":"webp","small":"webp","width":800,"height":600,"bytes":9000}', 'php-shot-' || p_name || '|x');
  perform partners.finish_photo(pg_temp.id(o), pg_temp.id(b), pg_temp.item(p_item), (v ->> 'photoId')::uuid);
  update partners.photo set created_at = now() - p_age where id = (v ->> 'photoId')::uuid;
  insert into shot values (p_name, (v ->> 'photoId')::uuid);
end $$;
create function pg_temp.front(p_name text, p_shop int, p_actor int default 1) returns void language plpgsql as $$
declare v jsonb;
begin
  v := partners.start_shop_photo(pg_temp.id(p_actor), pg_temp.id(10), pg_temp.id(p_shop), '{"big":"jpg","small":"jpg","width":800,"height":600,"bytes":9000}', 'php-shot-' || p_name || '|x');
  perform partners.finish_shop_photo(pg_temp.id(p_actor), pg_temp.id(10), pg_temp.id(p_shop), (v ->> 'photoId')::uuid);
  insert into shot values (p_name, (v ->> 'photoId')::uuid);
end $$;
create function pg_temp.shot(p text) returns uuid language sql as $$ select id from shot where k = p $$;
create sequence pg_temp.tap;
create function pg_temp.answer(p_name text, p_yes boolean, p_why text default null, p_was text default null, p_who int default 9) returns text language sql as $$
  select r ->> 'saved' || '/' || (r ->> 'gone') || '/' || (r ->> 'already') from partners.admin_check_photos(pg_temp.id(p_who),
    jsonb_build_array(jsonb_build_object('id', pg_temp.shot(p_name), 'yes', p_yes, 'why', p_why, 'was', p_was)), 'php-answer-' || nextval('pg_temp.tap')) r $$;
-- The photo names waiting, of this check only.
create function pg_temp.waiting() returns text language sql as $$
  select coalesce(string_agg(s.k, ',' order by s.k), '') from partners.photo p cross join lateral partners.photo_about(p.id) a join shot s on s.id = p.id where p.plug_answer is null and a.could_show $$;
create function pg_temp.main(p_item text) returns text language sql as $$ select s.k from shot s join partners.photo x on x.id = s.id where x.small_key = partners.plug_photo(pg_temp.item(p_item)) $$;

-- 3. Adding, checking, taking back (1 to 9) -------------------------------------------------------
do $$
declare v jsonb; roam uuid := pg_temp.id(9); r record; v_seen int := 0;
begin
  perform pg_temp.shoot('one', 'pads', '3 hours'); perform pg_temp.shoot('two', 'pads', '2 hours'); perform pg_temp.shoot('far', 'other', '1 hour');
  perform pg_temp.is(pg_temp.main('pads'), null, 'not shown before the check'); perform pg_temp.is(pg_temp.waiting(), 'far,one,two', 'all three wait');
  perform pg_temp.is(partners.plug_item_photos(pg_temp.place(11), pg_temp.item('pads')), '[]'::jsonb, 'the photo call holds none');
  -- What Roam's page shows: no cost, no shelf spot, no person.
  v := partners.admin_photos_to_check(roam, pg_temp.id(10), null, null);
  perform pg_temp.is((v ->> 'waiting')::int, 2, 'two wait here'); perform pg_temp.is(v #>> '{photos,0,id}', pg_temp.shot('one')::text, 'the oldest first'); perform pg_temp.is(v #>> '{photos,0,name}', 'Phpzq front pads', 'the part');
  perform pg_temp.is((select string_agg(k, ',' order by k) from jsonb_object_keys(v #> '{photos,0}') k), 'brand,business,businessId,condition,height,id,item_id,key,name,number,plug,shop,small,why,width', 'only these fields');
  -- Who may (9), and a no needs why (8).
  perform pg_temp.refused(format('select partners.admin_photos_to_check(%L,null,null,null)', pg_temp.id(1)), 'PT403', 'not_roam_staff', 'a store owner looks');
  perform partners.admin_photos_to_check(pg_temp.id(8), null, null, null);
  perform pg_temp.refused($q$select pg_temp.answer('one', true, null, null, 8)$q$, 'PT403', 'not_allowed', 'an analyst answers'); perform pg_temp.refused($q$select pg_temp.answer('one', true, null, null, 1)$q$, 'PT403', 'not_roam_staff', 'a store owner answers');
  perform pg_temp.refused($q$select pg_temp.answer('one', false, ' ')$q$, 'PT422', 'reason', 'no without why');
  -- Main refused, second checked: the second is the main one (3).
  perform pg_temp.is(pg_temp.answer('one', false, 'Too dark or blurry'), '1/0/0', 'no'); perform pg_temp.is(pg_temp.answer('two', true), '1/0/0', 'yes');
  perform pg_temp.is(pg_temp.main('pads'), 'two', 'the first checked one shows'); perform pg_temp.is(pg_temp.waiting(), 'far', 'one left');
  -- Someone else answers later: the first stays (7).
  perform pg_temp.is(pg_temp.answer('two', false, 'Not this part', null, 7), '0/0/1', 'a second answer'); perform pg_temp.is(pg_temp.main('pads'), 'two', 'still there');
  -- The same save sent twice.
  v := partners.admin_check_photos(roam, jsonb_build_array(jsonb_build_object('id', pg_temp.shot('far'), 'yes', true)), 'php-same-save|a');
  perform pg_temp.is(partners.admin_check_photos(roam, jsonb_build_array(jsonb_build_object('id', pg_temp.shot('far'), 'yes', true)), 'php-same-save|a'), v, 'the same answer again');
  -- A yes taken back, a no turned round, both in the log (5).
  perform pg_temp.is(pg_temp.answer('two', false, 'A person or a face', 'yes'), '1/0/0', 'taken back'); perform pg_temp.is(pg_temp.main('pads'), null, 'gone');
  perform pg_temp.is(pg_temp.answer('one', true, null, 'no'), '1/0/0', 'turned round'); perform pg_temp.is(pg_temp.main('pads'), 'one', 'now the first');
  perform pg_temp.is((select string_agg(a.action || ':' || coalesce(a.reason, '-'), ' ' order by a.action, a.reason) from partners.admin_action a where a.business_id = pg_temp.id(10) and a.action like 'photo%'),
    'photo_no:A person or a face photo_no:Too dark or blurry photo_ok:- photo_ok:-', 'every answer is in the log');
  -- The store sees why; counter staff don't (R25).
  perform pg_temp.is(partners.get_item(pg_temp.id(2), pg_temp.id(10), pg_temp.item('pads')) #>> '{photos,1,why}', 'A person or a face', 'a manager sees why');
  perform pg_temp.is((partners.get_item(pg_temp.id(3), pg_temp.id(10), pg_temp.item('pads')) #> '{photos,1}') ?| array['why', 'plug'], false, 'counter staff do not');
  -- Order, a new name and another shop: no new check (4).
  perform partners.order_photos(pg_temp.id(1), pg_temp.id(10), pg_temp.item('pads'), array[pg_temp.shot('two'), pg_temp.shot('one')], 'php-order-1');
  perform partners.edit_item(pg_temp.id(1), pg_temp.id(10), pg_temp.item('pads'), '{"name":"Phpzq pads new name"}', 'php-rename-1');
  perform partners.transfer(pg_temp.id(1), pg_temp.id(10), pg_temp.item('pads'), pg_temp.id(12), 1, 'php-move-1');
  perform pg_temp.is(pg_temp.waiting(), '', 'nothing waits again'); perform pg_temp.is(pg_temp.main('pads'), 'one', 'still shown');
  perform pg_temp.is((select count(*)::int from partners.on_plug_item i where i.place_id = pg_temp.place(12) and partners.plug_photo(i.id) is not null), 1, 'and in the other shop');
  -- What waits follows the shop, the business and the part (6).
  perform pg_temp.shoot('late', 'filter');
  for r in select * from (values
      ('switch off', 'update partners.location set on_plug = false where id = pg_temp.id(11)', 'update partners.location set on_plug = true where id = pg_temp.id(11)'),
      ('suspended', 'update partners.business set status = ''suspended'', status_reason = ''x'' where id = pg_temp.id(10)', 'update partners.business set status = ''approved'' where id = pg_temp.id(10)'),
      ('waiting', 'update partners.business set status = ''waiting'' where id = pg_temp.id(10)', 'update partners.business set status = ''approved'' where id = pg_temp.id(10)'),
      ('archived', 'update partners.stock_item set on_hand = 0, archived_at = now() where id = pg_temp.item(''filter'')', 'update partners.stock_item set on_hand = 3, archived_at = null where id = pg_temp.item(''filter'')')) x (label, off, back) loop
    execute r.off; perform pg_temp.is(pg_temp.waiting(), '', r.label || ': not in the list'); execute r.back; perform pg_temp.is(pg_temp.waiting(), 'late', r.label || ' over: back');
    v_seen := v_seen + 1;
  end loop;
  perform pg_temp.is(v_seen, 4, 'all four tried');
  -- Deleted meanwhile (7).
  perform partners.delete_photo(pg_temp.id(1), pg_temp.id(10), pg_temp.item('filter'), pg_temp.shot('late'), 'php-del-1'); perform pg_temp.is(pg_temp.answer('late', true), '0/1/0', 'it was deleted');
end $$;

-- 4. The shop's front (10, 11) --------------------------------------------------------------------
do $$
declare v jsonb; p text := pg_temp.place(11);
begin
  perform pg_temp.refused($q$select pg_temp.front('mine', 11, 2)$q$, 'PT403', null, 'a manager adds a front'); perform pg_temp.refused($q$select pg_temp.front('mine', 21)$q$, 'PT404', 'not_found', 'another store''s shop');
  perform pg_temp.front('front1', 11);
  perform pg_temp.is(partners.plug_shop(p) -> 'photo', 'null'::jsonb, 'waits'); perform pg_temp.is(pg_temp.waiting(), 'front1', 'in Roam''s list');
  perform pg_temp.is(pg_temp.answer('front1', true), '1/0/0', 'front yes'); perform pg_temp.is(partners.plug_shop(p) #>> '{photo,big}', (select big_key from partners.photo where id = pg_temp.shot('front1')), 'customers see it');
  perform pg_temp.is(partners.list_shops(pg_temp.id(1), pg_temp.id(10)) #>> '{0,front,plug}', 'yes', 'the owner sees its state'); perform pg_temp.is(partners.list_shops(pg_temp.id(3), pg_temp.id(10)) #> '{0,front}', 'null'::jsonb, 'counter staff do not');
  -- The night clean-up leaves the front in use alone, and takes the replaced one.
  update partners.photo set created_at = now() - interval '3 days' where business_id = pg_temp.id(10);
  v := partners.take_unused_photos(1000);
  if v::text like '%' || pg_temp.shot('front1') || '%' then raise exception 'the clean-up takes a front in use'; end if;
  perform pg_temp.is(partners.drop_photos(array[pg_temp.shot('front1')]), 0, 'a front in use cannot be dropped');
  perform pg_temp.front('front2', 11);
  perform pg_temp.is(partners.plug_shop(p) -> 'photo', 'null'::jsonb, 'the new one waits, the old one is gone at once');
  v := partners.take_unused_photos(1000);
  if v::text not like '%' || pg_temp.shot('front1') || '%' then raise exception 'the replaced front stays'; end if;
  if v::text like '%' || pg_temp.shot('front2') || '%' then raise exception 'the new front goes'; end if;
  perform pg_temp.is(partners.drop_photos(array[pg_temp.shot('front1'), pg_temp.shot('front2')]), 1, 'only the replaced one is dropped');
  perform partners.delete_shop_photo(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), 'php-front-del'); perform pg_temp.is((select count(*)::int from partners.shop_photo where location_id = pg_temp.id(11)), 0, 'deleted');
  perform pg_temp.refused($q$select partners.delete_shop_photo(pg_temp.id(2), pg_temp.id(10), pg_temp.id(12), 'php-front-del2')$q$, 'PT403', null, 'a manager deletes a front');
end $$;

-- 5. What a customer gets (12, 13) ----------------------------------------------------------------
do $$
declare v jsonb; p text := pg_temp.place(11); t text;
begin
  perform pg_temp.front('front3', 11);
  v := partners.plug_find(p, 'phpzq pads', null, null, null) -> 'rows' -> 0;
  perform pg_temp.is((select string_agg(k, ',' order by k) from jsonb_object_keys(v) k), 'brand,condition,fits,id,name,number,partId,photo,price,shop,type', 'a row''s fields');
  perform pg_temp.is((select string_agg(k, ',' order by k) from jsonb_object_keys(partners.plug_shop(p)) k), 'address,asks,business,days,hours,lat,lng,name,parish,phone,photo,place,whatsapp', 'a shop''s fields');
  perform pg_temp.is((select string_agg(k, ',' order by k) from jsonb_object_keys(partners.plug_item_photos(p, pg_temp.item('pads')) -> 0) k), 'big,height,small,width', 'a photo''s fields');
  perform pg_temp.is(jsonb_array_length(partners.plug_item_photos(p, pg_temp.item('pads'))), 1, 'only the checked one');
  t := partners.plug_find(null, 'phpzq', null, null, null)::text || partners.plug_shop(p)::text || partners.plug_item_photos(p, pg_temp.item('pads'))::text;
  if t like '%' || pg_temp.shot('two') || '%' or t like '%' || pg_temp.shot('front3') || '%' or t ~* 'face|answer|SecretSpot|3111' then raise exception 'a customer sees too much: %', t; end if;
  perform pg_temp.is(partners.plug_item_photos(p, pg_temp.item('other')), null, 'another shop''s part'); perform pg_temp.is(partners.plug_item_photos('nowhere', pg_temp.item('pads')), null, 'a made-up shop');
  update partners.stock_item set on_hand = 0 where id = pg_temp.item('pads'); perform pg_temp.is(partners.plug_item_photos(p, pg_temp.item('pads')), null, 'sold out: gone');
  update partners.stock_item set on_hand = 1 where id = pg_temp.item('pads');
end $$;

-- 6. Counting (14, 15, 17 to 21) ------------------------------------------------------------------
do $$
declare p text := pg_temp.place(11); v jsonb; n int;
begin
  perform partners.plug_count(p, 'look', 'phone-a'); perform partners.plug_count(p, 'look', 'phone-b'); perform partners.plug_count(p, 'call', 'phone-a2');
  perform partners.plug_count(p, 'nonsense', 'phone-a'); perform partners.plug_count('nowhere', 'look', 'phone-a');
  for n in 1..15 loop perform partners.plug_count(p, 'whatsapp', 'busy'); end loop;
  v := partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false);
  perform pg_temp.is(v -> 'counts', '{"look":2,"call":1,"whatsapp":10,"directions":0}'::jsonb, 'the counts, 10 at most from one connection'); perform pg_temp.is(v ->> 'place', p, 'the place to share');
  perform pg_temp.is(extract(isodow from (v ->> 'from')::date)::int, 1, 'from Monday'); perform pg_temp.is((v ->> 'to')::date - (v ->> 'from')::date, 6, 'to Sunday');
  update partners.location set on_plug = false where id = pg_temp.id(11); perform partners.plug_count(p, 'directions', 'phone-a3'); update partners.location set on_plug = true where id = pg_temp.id(11);
  perform pg_temp.is((select count(*)::int from partners.plug_week where location_id = pg_temp.id(11) and kind = 'directions'), 0, 'a shop that is off is not counted');
  -- Sunday 11:59 pm and Monday 12:01 am in Jamaica.
  perform pg_temp.is(partners.week_start('2026-12-28 04:59+00', pg_temp.id(10)), date '2026-12-21', 'Sunday night'); perform pg_temp.is(partners.week_start('2026-12-28 05:01+00', pg_temp.id(10)), date '2026-12-28', 'Monday morning');
  insert into partners.plug_week values (pg_temp.id(12), pg_temp.id(10), partners.week_start(now(), pg_temp.id(10)) - 7, 'look', 9);
  update partners.stock_item set on_hand = 0 where location_id = pg_temp.id(12); perform pg_temp.front('closed', 12); perform pg_temp.is(position('closed' in pg_temp.waiting()) > 0, true, 'a front waits');
  update partners.location set status = 'closed' where id = pg_temp.id(12); perform pg_temp.is(position('closed' in pg_temp.waiting()), 0, 'a closed shop''s front does not wait');
  perform pg_temp.is(partners.plug_results(pg_temp.id(2), pg_temp.id(10), pg_temp.id(12), true) #>> '{counts,look}', '9', 'a manager, a closed shop, last week');
  update partners.location set status = 'open' where id = pg_temp.id(12);
  perform pg_temp.refused($q$select partners.plug_results(pg_temp.id(3), pg_temp.id(10), pg_temp.id(11), false)$q$, 'PT403', 'not_allowed', 'counter staff see the numbers');
  perform pg_temp.refused($q$select partners.plug_results(pg_temp.id(4), pg_temp.id(10), pg_temp.id(11), false)$q$, 'PT404', 'not_found', 'another business');
  perform pg_temp.refused($q$select partners.plug_results(pg_temp.id(4), pg_temp.id(20), pg_temp.id(11), false)$q$, 'PT404', 'not_found', 'another business''s shop');
  -- The refused one, with why, on the store's page.
  perform pg_temp.is(v #>> '{refused,0,why}', 'A person or a face', 'why'); perform pg_temp.is(jsonb_array_length(v -> 'refused'), 1, 'one refused'); perform pg_temp.is(v ->> 'waiting', '1', 'the front waits');
end $$;

-- 7. Wanted, but no shop had it (22 to 25) --------------------------------------------------------
do $$
declare v jsonb; car uuid := pg_temp.id(50); q text;
begin
  delete from places.demand_search;
  perform partners.plug_nobody_had('Phpzq Pads', car); perform partners.plug_nobody_had('phpzq  pad', car); perform partners.plug_nobody_had('phpzq pads 2018', car); perform partners.plug_nobody_had('phpzq pads', null);
  perform partners.plug_nobody_had('04465-B1010', null); perform partners.plug_nobody_had('04465B1010', null); perform partners.plug_nobody_had('04465 b1010', null);
  perform partners.plug_nobody_had('x phpmy phpzq pad', null); perform partners.plug_nobody_had('X-Phpmy Phpzq pad', null);
  perform partners.plug_nobody_had_part(pg_temp.id(41), car); perform partners.plug_nobody_had_part(pg_temp.id(42), car);
  -- Nobody may ever read these (24).
  foreach q in array array['John Brown', 'John Brown 12 King Street', 'phpzq pad for John Brown', 'asshole', '8765551234', '876 555 1234', '5551234', 'call 876-555-1234', 'a@b.com', '<b>phpzq</b> pad', 'phpzq pad"><script>', '123456789', '1234 AB', '1234AB', 'JTDBR32E720012345', 'john1985', 'for the', '2018'] loop
    insert into places.demand_search (query) values (q);
  end loop;
  v := partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false) -> 'wanted';
  perform pg_temp.is((select string_agg(concat_ws('/', r ->> 'name', r ->> 'number', r ->> 'make', r ->> 'model', r ->> 'count'), ' ; ' order by (r ->> 'count')::int desc, r ->> 'name') from jsonb_array_elements(v) r),
    '04465-B1010/3 ; Phpzq pads/Phpota/X-Phpmy/3 ; X phpmy phpzq pad/2 ; Phpzq pad set/PHP-CHK-1/Phpota/X-Phpmy/1 ; Phpzq pads/1', 'the list');
  -- "You have this" follows the shelves, in all its shops, and never says who else.
  perform pg_temp.is((select bool_and((r ->> 'have')::boolean) from jsonb_array_elements(v) r where r ->> 'name' = 'Phpzq pads'), true, 'have it'); perform pg_temp.is((select (r ->> 'have')::boolean from jsonb_array_elements(v) r where r ->> 'number' = 'PHP-CHK-1'), false, 'not linked yet');
  update partners.stock_item set part_master_id = pg_temp.id(41) where id = pg_temp.item('filter');
  perform pg_temp.is((select (r ->> 'have')::boolean from jsonb_array_elements(partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false) -> 'wanted') r where r ->> 'number' = 'PHP-CHK-1'), true, 'linked: have it');
  -- A number that ends in S keeps it, and a maker typed with the number still finds the part on the shelf.
  delete from places.demand_search; foreach q in array array['PHQ-915S', 'phq915s', 'PHQ-915', 'phpzq PHQ-915S'] loop perform partners.plug_nobody_had(q, null); end loop;
  update partners.stock_item set part_number = 'PHQ-915S', brand = 'Phpzq' where id = pg_temp.item('filter');
  perform pg_temp.is((select string_agg(concat_ws('/', r ->> 'name', r ->> 'count', r ->> 'have'), ' ; ' order by r ->> 'name' collate "C") from jsonb_array_elements(partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false) -> 'wanted') r),
    'PHQ-915/1/false ; PHQ-915S/2/true ; Phpzq PHQ-915S/1/true', 'numbers');
  update partners.stock_item set on_hand = 0 where business_id = pg_temp.id(10);
  perform pg_temp.is((select bool_or((r ->> 'have')::boolean) from jsonb_array_elements(partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false) -> 'wanted') r), false, 'all sold');
  update places.demand_search set created_at = now() - interval '31 days'; perform pg_temp.is(partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false) -> 'wanted', '[]'::jsonb, 'after 30 days');
  -- Real part numbers, and things that only look like them.
  perform pg_temp.is((select string_agg(x, ' ') from unnest(array['90915-YZZF2', '48810-02130', '15400-PLM-A02', '0446502220', 'MR992134', '3055551234', '1234AB', '18765551234', '123', 'brake', 'smith77']) x where partners.number_like(x)), '90915-YZZF2 48810-02130 15400-PLM-A02 0446502220 MR992134', 'part numbers');
end $$;

-- 8. Kept 12 months, and a deleted business (27) ---------------------------------------------------
do $$
declare v_week date := partners.week_start(now(), pg_temp.id(10));
begin
  delete from places.demand_search;
  insert into places.demand_search (query, created_at) values ('old', now() - interval '13 months'), ('new', now() - interval '11 months');
  insert into partners.plug_week values (pg_temp.id(21), pg_temp.id(20), v_week - 7 * 60, 'look', 1), (pg_temp.id(21), pg_temp.id(20), v_week - 7 * 40, 'look', 1);
  insert into partners.rate_count values ('plug-week:php', now() - interval '5 days', 1), ('plug-week:php-old', now() - interval '9 days', 1), ('php-other', now() - interval '3 days', 1);
  perform partners.clean_up();
  perform pg_temp.is((select string_agg(query, ',') from places.demand_search), 'new', 'old searches go'); perform pg_temp.is((select count(*)::int from partners.plug_week where location_id = pg_temp.id(21)), 1, 'old weeks go');
  perform pg_temp.is((select string_agg(key, ',') from partners.rate_count where key like '%php%'), 'plug-week:php', 'the week''s limit lasts its week, others 2 days');
  update partners.business set status = 'closed', closed_at = now() - interval '13 months', cleanup_started_at = now() where id = pg_temp.id(10);
  perform partners.clean_business(pg_temp.id(10), 100000);
  perform pg_temp.is((select count(*)::int from partners.plug_week where business_id = pg_temp.id(10)) + (select count(*)::int from partners.shop_photo where business_id = pg_temp.id(10)) + (select count(*)::int from partners.location where business_id = pg_temp.id(10)), 0, 'numbers, fronts and shops are gone');
end $$;
rollback;
\echo Photos and results: every check passed
