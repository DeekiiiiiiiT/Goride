-- Roam Plug Partners, slice 1 (plan: docs/plans/plug-partners-auto-parts.md §5, §8, §11).
-- Run on a test copy: docker exec -i supabase_db_Goride_c psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own businesses. Everything is rolled back. Two-people-at-once cases: scripts/partners-race-checks.mjs
begin;

-- Runs a statement that must be refused with this status and code.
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('c4ec0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.item(p_loc int, p_sku text) returns uuid language sql as $$ select id from partners.stock_item where location_id = pg_temp.id(p_loc) and sku = p_sku $$;
create function pg_temp.n(p_loc int, p_sku text) returns text language sql as $$ select on_hand || '/' || faulty_on_hand from partners.stock_item where location_id = pg_temp.id(p_loc) and sku = p_sku $$;
create function pg_temp.move(p_item uuid, p_kind text) returns uuid language sql as $$ select id from partners.stock_move where stock_item_id = p_item and kind = p_kind order by seq desc limit 1 $$;

-- 1. Access: nobody but the server, and the server only through the checked functions --------------
do $$
declare r record; t text;
begin
  for r in select c.oid, c.relname, c.relrowsecurity from pg_class c where c.relnamespace = 'partners'::regnamespace and c.relkind = 'r' loop
    if not r.relrowsecurity then raise exception 'RLS off on %', r.relname; end if;
    foreach t in array array['anon', 'authenticated'] loop
      if has_table_privilege(t, r.oid, 'select, insert, update, delete') then raise exception '% reaches %', t, r.relname; end if;
    end loop;
  end loop;
  if has_schema_privilege('anon', 'partners', 'usage') or has_schema_privilege('authenticated', 'partners', 'usage') then raise exception 'schema open'; end if;
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
  end loop;
  if has_function_privilege('service_role', 'partners.post_move(partners.stock_move)', 'execute') then raise exception 'server can post raw moves'; end if;
  for r in select c.oid, c.relname from pg_class c where c.relnamespace = 'partners'::regnamespace and c.relkind = 'r' loop
    if has_table_privilege('service_role', r.oid, 'insert, update, delete, truncate') or has_any_column_privilege('service_role', r.oid, 'insert, update') then
      raise exception 'server can write % directly', r.relname;
    end if;
  end loop;
  -- Everything the server can run is a definer function with a fixed search path.
  for r in select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'partners'::regnamespace and has_function_privilege('service_role', p.oid, 'execute') loop
    if not r.prosecdef or not coalesce(r.proconfig @> array['search_path=""'], false) then raise exception '% is open but not safe', r.proname; end if;
  end loop;
end $$;

-- 2. Setup: business A (2 shops: 11, 12) and business B (shop 21) ---------------------------------
insert into auth.users (instance_id, id, aud, role, email)
  select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'partners-check-' || n || '@local.test' from generate_series(1, 6) n;
insert into partners.business (id, name, parish, status, created_by) values
  (pg_temp.id(10), 'Check A', 'Kingston', 'approved', pg_temp.id(1)), (pg_temp.id(20), 'Check B', 'St Ann', 'waiting', pg_temp.id(4));
insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in (pg_temp.id(10), pg_temp.id(20));
insert into partners.member (business_id, user_id, role, created_by) values
  (pg_temp.id(10), pg_temp.id(1), 'owner', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(2), 'manager', pg_temp.id(1)),
  (pg_temp.id(10), pg_temp.id(3), 'staff', pg_temp.id(1)), (pg_temp.id(20), pg_temp.id(4), 'owner', pg_temp.id(4));
insert into partners.location (id, business_id, name, parish, created_by) values
  (pg_temp.id(11), pg_temp.id(10), 'One', 'Kingston', pg_temp.id(1)), (pg_temp.id(12), pg_temp.id(10), 'Two', 'Kingston', pg_temp.id(1)),
  (pg_temp.id(21), pg_temp.id(20), 'B', 'St Ann', pg_temp.id(4));


-- 3. Add items; the first count is a received move; duplicates open the existing one --------------
do $$
declare v jsonb; a uuid := pg_temp.id(10); l uuid := pg_temp.id(11); mgr uuid := pg_temp.id(2); s text;
begin
  v := partners.create_item(mgr, a, l, '{"name":"Pads","sku":"PAD","barcode":"111","price":4500,"cost":3000,"shelfSpot":"Aisle 3, Bin 12","partType":"genuine","lowStockAt":2}', 4, 'key-item-1');
  perform pg_temp.is(v ->> 'onHand', '4', 'first count');
  perform pg_temp.is(partners.create_item(mgr, a, l, '{"name":"Pads","sku":"PAD"}', 4, 'key-item-1'), v, 'same key gives the first answer');
  perform partners.create_item(mgr, a, l, '{"name":"Oil","sku":"OIL","price":7000}', 10, 'key-item-2');
  perform partners.create_item(mgr, a, l, '{"name":"Filter","sku":"FIL","price":500,"cost":300}', 5, 'key-item-3');
  v := partners.create_item(mgr, a, l, '{"name":"No sku"}', 0, 'key-item-4');
  select sku into s from partners.stock_item where id = (v ->> 'itemId')::uuid;
  if s !~ '^P-\d{6}$' then raise exception 'made-up SKU wrong: %', s; end if;
  perform pg_temp.is((select count(*) from partners.stock_move where stock_item_id = (v ->> 'itemId')::uuid), 0::bigint, 'no move for a count of 0');
  perform pg_temp.refused(format('select partners.create_item(%L,%L,%L,''{"name":"X","sku":"pad"}'',1,''key-dup-01'')', mgr, a, l), 'PT409', 'duplicate_item', 'same SKU, other capitals');
  perform pg_temp.refused(format('select partners.create_item(%L,%L,%L,''{"name":"X","barcode":"111"}'',1,''key-dup-02'')', mgr, a, l), 'PT409', 'duplicate_item', 'same barcode');
  perform partners.create_item(mgr, a, pg_temp.id(12), '{"name":"Oil two","sku":"OIL","condition":"used"}', 1, 'key-item-5');
  perform pg_temp.refused(format('select partners.create_item(%L,%L,%L,''{"name":"X"}'',1,''key-staff-1'')', pg_temp.id(3), a, l), 'PT403', 'not_allowed', 'staff add an item');
  perform pg_temp.refused(format('select partners.create_item(%L,%L,%L,''{"name":"X"}'',1,''key-other-1'')', pg_temp.id(4), a, l), 'PT404', 'not_found', 'another business adds here');
  perform pg_temp.refused(format('select partners.create_item(%L,%L,%L,''{"name":"X"}'',1,''key-other-2'')', mgr, a, pg_temp.id(21)), 'PT404', 'not_found', 'another business''s shop');
end $$;

-- 4. Sales: one and many parts, all or nothing, no repeats ----------------------------------------
do $$
declare v jsonb; v2 jsonb; a uuid := pg_temp.id(10); l uuid := pg_temp.id(11); st uuid := pg_temp.id(3); mgr uuid := pg_temp.id(2);
  pad uuid := pg_temp.item(11, 'PAD'); oil uuid := pg_temp.item(11, 'OIL'); fil uuid := pg_temp.item(11, 'FIL'); lines jsonb; m text; n bigint;
begin
  v := partners.record_sale(st, a, l, jsonb_build_array(jsonb_build_object('itemId', pad, 'qty', 1)), null, 'key-sale-1');
  perform pg_temp.is(pg_temp.n(11, 'PAD'), '3/0', 'one sold');
  perform pg_temp.is((select unit_price_jmd || '/' || unit_cost_jmd from partners.stock_move where sale_id = (v ->> 'saleId')::uuid), '4500.00/3000.00', 'price and cost saved');
  v2 := partners.record_sale(st, a, l, jsonb_build_array(jsonb_build_object('itemId', pad, 'qty', 1)), null, 'key-sale-1');
  perform pg_temp.is(v2, v, 'same sale twice'); perform pg_temp.is(pg_temp.n(11, 'PAD'), '3/0', 'sold once');
  m := pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''key-sale-2'')', st, a, l, jsonb_build_array(jsonb_build_object('itemId', pad, 'qty', 4))), 'PT409', 'below_zero', 'sell 4 of 3');
  if m not like 'Only 3 in stock%' then raise exception 'wrong words: %', m; end if;
  lines := jsonb_build_array(jsonb_build_object('itemId', pad, 'qty', 1), jsonb_build_object('itemId', oil, 'qty', 2, 'price', 6500), jsonb_build_object('itemId', fil, 'qty', 9));
  select count(*) into n from partners.stock_move;
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''key-sale-3'')', st, a, l, lines), 'PT409', 'below_zero', 'one part short');
  perform pg_temp.is((select count(*) from partners.stock_move), n, 'nothing sold when one is short');
  lines := jsonb_set(lines, '{2,qty}', '2');
  v := partners.record_sale(st, a, l, lines, 'Mr Brown', 'key-sale-3');  -- the refused try freed its key
  perform pg_temp.is((v ->> 'total')::numeric, 18500.00, '3-part total');
  perform pg_temp.is(pg_temp.n(11, 'PAD') || ' ' || pg_temp.n(11, 'OIL') || ' ' || pg_temp.n(11, 'FIL'), '2/0 8/0 3/0', 'all three dropped');
  if v::text ~* 'cost' then raise exception 'a sale answer carries cost'; end if;
  perform pg_temp.is((select unit_cost_jmd from partners.stock_move where sale_id = (v ->> 'saleId')::uuid and stock_item_id = oil), null::numeric, 'no cost stays empty');
  update partners.stock_item set cost_jmd = 9999 where id = pad;
  perform pg_temp.is((select unit_cost_jmd from partners.stock_move where sale_id = (v ->> 'saleId')::uuid and stock_item_id = pad), 3000.00, 'old sale keeps its cost');
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''key-sale-4'')', st, a, l, '[]'), 'PT422', 'lines', 'empty sale');
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''key-sale-5'')', st, a, l, jsonb_build_array(lines -> 0, lines -> 0)), 'PT422', 'lines', 'same part twice');
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''key-sale-6'')', st, a, pg_temp.id(12), jsonb_build_array(lines -> 0)), 'PT422', 'other_shop', 'part from another shop');

  -- Undo one part, then the whole sale: the rest comes back, the first isn't added twice.
  perform pg_temp.refused(format('select partners.undo_sale(%L,%L,%L,''x'',''key-undo-0'')', st, a, v ->> 'saleId'), 'PT403', 'not_allowed', 'staff undo');
  perform partners.undo_move(mgr, a, (select id from partners.stock_move where sale_id = (v ->> 'saleId')::uuid and stock_item_id = pad), 'Wrong part', 'key-undo-1');
  perform partners.undo_sale(mgr, a, (v ->> 'saleId')::uuid, 'Changed mind', 'key-undo-2');
  perform pg_temp.is(pg_temp.n(11, 'PAD') || ' ' || pg_temp.n(11, 'OIL') || ' ' || pg_temp.n(11, 'FIL'), '3/0 10/0 5/0', 'sale undone once');
  perform pg_temp.refused(format('select partners.undo_sale(%L,%L,%L,''x'',''key-undo-3'')', mgr, a, v ->> 'saleId'), 'PT409', 'already_undone', 'undo a sale twice');
  perform pg_temp.refused(format('select partners.undo_move(%L,%L,%L,''x'',''key-undo-4'')', mgr, a, pg_temp.move(pad, 'undo')), 'PT409', 'is_an_undo', 'undo an undo');
end $$;

-- 5. Returns, faulty parts ------------------------------------------------------------------------
do $$
declare v jsonb; a uuid := pg_temp.id(10); l uuid := pg_temp.id(11); st uuid := pg_temp.id(3); mgr uuid := pg_temp.id(2); oil uuid := pg_temp.item(11, 'OIL'); sold uuid; m text;
begin
  v := partners.record_sale(st, a, l, jsonb_build_array(jsonb_build_object('itemId', oil, 'qty', 2, 'price', 6000)), null, 'key-ret-s1');
  sold := pg_temp.move(oil, 'sold');
  perform partners.record_move(st, a, oil, 'returned', 1, 'key-ret-01', p_price => 1, p_reason => 'Not needed', p_returns_move => sold);
  perform pg_temp.is(pg_temp.n(11, 'OIL'), '9/0', 'good return');
  perform pg_temp.is((select unit_price_jmd from partners.stock_move where id = pg_temp.move(oil, 'returned')), 6000.00, 'return uses the sale''s price');
  m := pg_temp.refused(format('select partners.record_move(%L,%L,%L,''returned'',2,''key-ret-02'',p_reason=>''Faulty'',p_returns_move=>%L)', st, a, oil, sold), 'PT409', 'more_than_sold', 'return more than sold');
  perform pg_temp.is(m, 'Only 2 were sold. 1 is already returned.', 'words');
  perform pg_temp.refused(format('select partners.undo_move(%L,%L,%L,''x'',''key-ret-03'')', mgr, a, sold), 'PT409', 'has_return', 'undo a returned sale line');
  perform pg_temp.refused(format('select partners.undo_sale(%L,%L,%L,''x'',''key-ret-04'')', mgr, a, v ->> 'saleId'), 'PT409', 'has_return', 'undo a returned sale');
  perform partners.undo_move(mgr, a, pg_temp.move(oil, 'returned'), 'Mistake', 'key-ret-05');
  perform partners.record_move(st, a, oil, 'returned', 2, 'key-ret-06', p_reason => 'Faulty', p_sellable => false, p_returns_move => sold);
  perform pg_temp.is(pg_temp.n(11, 'OIL'), '8/2', 'faulty kept apart');
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''key-ret-07'')', st, a, l, jsonb_build_array(jsonb_build_object('itemId', oil, 'qty', 9))), 'PT409', 'below_zero', 'sell a faulty one');
  perform pg_temp.refused(format('select partners.sort_faulty(%L,%L,%L,1,''fixed'',null,''key-flt-00'')', st, a, oil), 'PT403', 'not_allowed', 'staff sort faulty');
  perform pg_temp.refused(format('select partners.sort_faulty(%L,%L,%L,3,''fixed'',null,''key-flt-01'')', mgr, a, oil), 'PT409', 'below_zero_faulty', 'more than are faulty');
  perform partners.sort_faulty(mgr, a, oil, 1, 'fixed', null, 'key-flt-02');
  perform pg_temp.is(pg_temp.n(11, 'OIL'), '9/1', 'fixed');
  perform partners.undo_move(mgr, a, pg_temp.move(oil, 'faulty_fixed'), 'Not fixed', 'key-flt-03');
  perform pg_temp.is(pg_temp.n(11, 'OIL'), '8/2', 'fixed undone as a pair');
  perform partners.sort_faulty(mgr, a, oil, 1, 'sent_back', null, 'key-flt-04');
  perform partners.sort_faulty(mgr, a, oil, 1, 'thrown_away', null, 'key-flt-05');
  perform pg_temp.is(pg_temp.n(11, 'OIL'), '8/0', 'sent back and thrown away');
  perform pg_temp.refused(format('select partners.undo_move(%L,%L,%L,''x'',''key-flt-06'')', mgr, a, pg_temp.move(oil, 'returned')), 'PT409', 'below_zero_faulty', 'undo a faulty return already sent back');
end $$;

-- 6. Receive with cost, correct count, transfer ---------------------------------------------------
do $$
declare v jsonb; a uuid := pg_temp.id(10); st uuid := pg_temp.id(3); mgr uuid := pg_temp.id(2); fil uuid := pg_temp.item(11, 'FIL'); oil uuid := pg_temp.item(11, 'OIL'); m text; n bigint;
begin
  perform partners.record_move(st, a, fil, 'received', 1, 'key-rcv-01');
  perform pg_temp.refused(format('select partners.record_move(%L,%L,%L,''received'',1,''key-rcv-02'',p_cost=>5)', st, a, fil), 'PT403', 'not_allowed', 'staff enter a cost');
  v := partners.record_move(mgr, a, fil, 'received', 1, 'key-rcv-03', p_cost => 350);
  perform pg_temp.is((select cost_jmd from partners.stock_item where id = fil), 350.00, 'latest cost kept');
  if exists (select 1 from partners.request_log where result::text ~* 'cost') then raise exception 'cost in the request log'; end if;
  perform pg_temp.refused(format('select partners.record_move(%L,%L,%L,''received'',0,''key-rcv-04'')', st, a, fil), 'PT422', 'quantity', 'receive 0');
  perform pg_temp.refused(format('select partners.record_move(%L,%L,%L,''sold'',1,''key-rcv-05'')', mgr, a, fil), 'PT422', 'kind', 'sell outside a sale');

  m := pg_temp.refused(format('select partners.record_move(%L,%L,%L,''correction'',5,''key-cor-01'',p_reason=>''Lost'',p_expected=>6)', mgr, a, fil), 'PT409', 'stock_changed', 'old count on screen');
  perform pg_temp.is(m, 'Stock changed. It''s now 7. Check the shelf again.', 'words');
  perform pg_temp.refused(format('select partners.record_move(%L,%L,%L,''correction'',5,''key-cor-02'',p_reason=>''Lost'',p_expected=>7)', st, a, fil), 'PT403', 'not_allowed', 'staff correct');
  perform partners.record_move(mgr, a, fil, 'correction', 5, 'key-cor-03', p_reason => 'Lost', p_expected => 7);
  perform pg_temp.is((select qty_change from partners.stock_move where id = pg_temp.move(fil, 'correction')), -2, 'correction is the difference');
  select count(*) into n from partners.stock_move;
  perform partners.record_move(mgr, a, fil, 'correction', 5, 'key-cor-04', p_reason => 'Counted the shelf', p_expected => 5);
  perform pg_temp.is((select count(*) from partners.stock_move), n, 'same count adds no move');

  v := partners.transfer(mgr, a, fil, pg_temp.id(12), 2, 'key-trn-01');
  perform pg_temp.is(pg_temp.n(11, 'FIL') || ' ' || pg_temp.n(12, 'FIL'), '3/0 2/0', 'transfer, item made there');
  perform pg_temp.is((select coalesce(shelf_spot, 'none') || price_jmd || cost_jmd from partners.stock_item where id = pg_temp.item(12, 'FIL')), 'none500.00350.00', 'price and cost copied, shelf spot not');
  perform partners.undo_move(mgr, a, pg_temp.move(pg_temp.item(12, 'FIL'), 'transfer_in'), 'Wrong shop', 'key-trn-02');
  perform pg_temp.is(pg_temp.n(11, 'FIL') || ' ' || pg_temp.n(12, 'FIL'), '5/0 0/0', 'transfer undone as a pair');
  perform pg_temp.refused(format('select partners.undo_move(%L,%L,%L,''x'',''key-trn-03'')', mgr, a, pg_temp.move(fil, 'transfer_out')), 'PT409', 'already_undone', 'undo the other side');
  perform pg_temp.refused(format('select partners.transfer(%L,%L,%L,%L,6,''key-trn-04'')', mgr, a, fil, pg_temp.id(12)), 'PT409', 'below_zero', 'move more than there is');
  perform pg_temp.refused(format('select partners.transfer(%L,%L,%L,%L,1,''key-trn-05'')', st, a, fil, pg_temp.id(12)), 'PT403', 'not_allowed', 'staff transfer');
  -- Same SKU there but used, not new: a new item with its own SKU.
  v := partners.transfer(mgr, a, oil, pg_temp.id(12), 1, 'key-trn-06');
  if v -> 'to' ->> 'itemId' = pg_temp.item(12, 'OIL')::text then raise exception 'new and used mixed'; end if;
  perform pg_temp.is(pg_temp.n(12, 'OIL'), '1/0', 'used one untouched');
end $$;

-- 7. Archive, close a shop, suspend, close the business -------------------------------------------
do $$
declare a uuid := pg_temp.id(10); mgr uuid := pg_temp.id(2); pad uuid := pg_temp.item(11, 'PAD'); f2 uuid := pg_temp.item(12, 'FIL'); q text;
begin
  perform pg_temp.refused(format('update partners.stock_item set archived_at = now() where id = %L', pad), '23514', null, 'archive with stock');
  update partners.stock_item set archived_at = now() where id = f2;
  perform pg_temp.refused(format('select partners.record_move(%L,%L,%L,''received'',1,''key-arc-01'')', mgr, a, f2), 'PT409', 'archived', 'receive an archived part');
  perform partners.transfer(mgr, a, pg_temp.item(11, 'FIL'), pg_temp.id(12), 1, 'key-arc-02');
  perform pg_temp.is((select archived_at is null and on_hand = 1 from partners.stock_item where id = f2), true, 'a transfer brings it back');
  perform pg_temp.refused(format('update partners.location set status = ''closed'' where id = %L', pg_temp.id(12)), 'PT409', 'location_has_stock', 'close a shop with stock');
  q := format('select partners.record_move(%L,%L,%L,''received'',1,''key-sus-01'')', mgr, a, pad);
  perform pg_temp.refused(format('update partners.business set status = ''suspended'' where id = %L', a), '23514', null, 'suspend without a reason');
  update partners.business set status = 'suspended', status_reason = 'Check' where id = a;
  perform pg_temp.refused(q, 'PT423', 'suspended', 'write while suspended');
  update partners.business set status = 'closed', status_reason = null, closed_at = now(), closed_by = pg_temp.id(1) where id = a;
  perform pg_temp.refused(q, 'PT423', 'closed', 'write while closed');
  update partners.business set status = 'approved' where id = a;
  update partners.member set status = 'removed', removed_at = now() where business_id = a and user_id = mgr;
  perform pg_temp.refused(q, 'PT403', 'removed', 'removed person');
  update partners.member set status = 'active', removed_at = null where business_id = a and user_id = mgr;
  perform partners.record_move(mgr, a, pad, 'received', 1, 'key-sus-01');
  perform pg_temp.refused(format('insert into partners.business_section (business_id, section, is_on, created_by) values (%L, ''facilities'', true, %L)', a, mgr), '23514', null, 'turn on a coming-soon section');
end $$;

-- 8. The last owner ---------------------------------------------------------------------------------
do $$
declare a uuid := pg_temp.id(10);
begin
  perform pg_temp.refused(format('update partners.member set role = ''staff'' where business_id = %L and user_id = %L', a, pg_temp.id(1)), 'PT409', 'last_owner', 'demote the last owner');
  perform pg_temp.refused(format('update partners.member set status = ''removed'', removed_at = now() where business_id = %L and user_id = %L', a, pg_temp.id(1)), 'PT409', 'last_owner', 'remove the last owner');
  update partners.member set role = 'owner' where business_id = a and user_id = pg_temp.id(2);
  update partners.member set role = 'manager' where business_id = a and user_id = pg_temp.id(1);
  update partners.member set role = 'owner' where business_id = a and user_id = pg_temp.id(1);
end $$;

-- 9. Upload -----------------------------------------------------------------------------------------
do $$
declare v jsonb; a uuid := pg_temp.id(10); l uuid := pg_temp.id(11); mgr uuid := pg_temp.id(2); b uuid; b2 uuid; t timestamptz; n int;
begin
  insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, status, rows_total, created_by)
    values (a, l, 'stock.csv', repeat('a', 64), 'checked', 7, mgr) returning id into b;
  insert into partners.upload_row (batch_id, row_no, raw, data, result, problem) values
    (b, 1, '{}', '{"name":"Pads","sku":"pad","count":20}', 'updated', null),
    (b, 2, '{}', '{"name":"New one","sku":"NEW1","count":3,"price":10,"cost":5,"shelfSpot":"Z","partType":"aftermarket"}', 'new', null),
    (b, 3, '{}', '{"name":"Bad"}', 'skipped', 'Count isn''t a number'),
    (b, 4, '{}', '{"name":"Again","sku":"new1","count":9}', 'new', null),
    (b, 5, '{}', '{"name":"Hose","brand":"Gates","partNumber":"RH-22","count":2}', 'new', null),
    (b, 6, '{}', '{"name":"Zero","sku":"ZERO","count":0}', 'new', null),
    (b, 7, '{}', '{"name":"Clash","sku":"PAD","barcode":"none","count":1}', 'new', null);
  v := partners.load_upload(mgr, a, b, 'key-upl-01');
  perform pg_temp.is(v - 'batchId', '{"loaded":4,"skipped":3}'::jsonb, 'good rows load, bad and repeated ones don''t');
  perform pg_temp.is(pg_temp.n(11, 'PAD') || ' ' || pg_temp.n(11, 'NEW1'), '20/0 3/0', 'counts from the file');
  perform pg_temp.is((select kind || reason from partners.stock_move where upload_batch_id = b and stock_item_id = pg_temp.item(11, 'PAD')), 'correctionSpreadsheet upload', 'count change is a correction');
  perform pg_temp.is((select shelf_spot || part_type || price_jmd || barcode from partners.stock_item where id = pg_temp.item(11, 'PAD')), 'Aisle 3, Bin 12genuine4500.00111', 'empty cells wipe nothing');
  insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, status, created_by) values (a, l, 'stock.csv', repeat('a', 64), 'checked', mgr) returning id into b2;
  perform pg_temp.refused(format('select partners.load_upload(%L,%L,%L,''key-upl-02'')', mgr, a, b2), 'PT409', 'already_loaded', 'same file, same shop');
  update partners.upload_batch set location_id = pg_temp.id(12) where id = b2;
  perform partners.load_upload(mgr, a, b2, 'key-upl-03');
  -- An edited list with no SKU updates the same part instead of adding it again.
  insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, status, created_by) values (a, l, 'v2.csv', repeat('b', 64), 'checked', mgr) returning id into b2;
  insert into partners.upload_row (batch_id, row_no, raw, data) values (b2, 1, '{}', '{"name":"Hose","brand":"gates","partNumber":"RH 22","count":7}');
  perform partners.load_upload(mgr, a, b2, 'key-upl-04');
  perform pg_temp.is((select count(*) || '/' || sum(on_hand) from partners.stock_item where location_id = l and part_number_norm = 'RH22'), '1/7', 'no duplicate without a SKU');
  -- 5,000 rows.
  insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, status, created_by) values (a, l, 'big.csv', repeat('c', 64), 'checked', mgr) returning id into b2;
  insert into partners.upload_row (batch_id, row_no, raw, data) select b2, g, '{}', jsonb_build_object('name', 'Big ' || g, 'partNumber', 'BIG-' || g, 'count', g % 9) from generate_series(1, 5000) g;
  t := clock_timestamp();
  v := partners.load_upload(mgr, a, b2, 'key-upl-05');
  perform pg_temp.is((v ->> 'loaded')::int, 5000, 'big file');
  raise notice '5,000 rows loaded in % s', round(extract(epoch from clock_timestamp() - t)::numeric, 1);
  if clock_timestamp() - t > interval '7 seconds' then raise exception 'the big file takes too long'; end if;
end $$;

-- 10. Tiles, Find stock, counts equal moves, limiter --------------------------------------------------
do $$
declare v jsonb; r record; n int;
begin
  v := partners.stock_summary(pg_temp.id(20));
  perform pg_temp.is(v, '{"items":0,"low":0,"out":0,"notLinked":0,"faulty":0}'::jsonb, 'empty store');
  perform partners.create_item(pg_temp.id(4), pg_temp.id(20), pg_temp.id(21), '{"name":"Zed_50% bulb","partNumber":"ZZ-9","price":5,"cost":1,"lowStockAt":3,"partType":"genuine"}', 3, 'key-b-0001');
  perform partners.create_item(pg_temp.id(4), pg_temp.id(20), pg_temp.id(21), '{"name":"Zed out"}', 0, 'key-b-0002');
  perform pg_temp.is(partners.stock_summary(pg_temp.id(20), pg_temp.id(21)), '{"items":2,"low":1,"out":1,"notLinked":2,"faulty":0}'::jsonb, 'tiles');
  select count(*) into n from partners.find_stock('zed_50%'); perform pg_temp.is(n, 1, 'search words are plain text');
  select count(*) into n from partners.find_stock('zz9', p_in_stock => true, p_part_type => 'genuine', p_parish => 'St Ann'); perform pg_temp.is(n, 1, 'search by number and filters');
  select * into r from partners.find_stock('zed', p_limit => 1);
  select count(*) into n from partners.find_stock('zed', p_after_name => r.name, p_after_id => r.item_id); perform pg_temp.is(n, 1, 'next page');
  if to_jsonb(r)::text ~* 'cost|shelf' then raise exception 'find stock shows cost or shelf'; end if;
  select count(*) into n from partners.check_on_hand() c join partners.stock_item i on i.id = c.item_id where i.business_id in (pg_temp.id(10), pg_temp.id(20)); perform pg_temp.is(n, 0, 'counts equal moves');
  perform pg_temp.is(partners.take_token('check', 2, 3600), null::int, 'token 1'); perform pg_temp.is(partners.take_token('check', 2, 3600), null::int, 'token 2');
  if coalesce(partners.take_token('check', 2, 3600), 0) not between 1 and 3600 then raise exception 'third token allowed'; end if;
end $$;

-- 11. History can't be rewritten, even by hand ----------------------------------------------------------
do $$
begin
  perform pg_temp.refused('update partners.stock_move set note = ''x''', 'PT409', null, 'edit a move');
  perform pg_temp.refused('delete from partners.stock_move', 'PT409', null, 'delete a move');
  perform pg_temp.refused('delete from partners.sale', 'PT409', null, 'delete a sale');
  perform pg_temp.refused('truncate partners.stock_move cascade', 'PT409', null, 'empty the moves');
end $$;

-- 12. Catalogue link: confirmed only; dropped when no longer confirmed or deleted --------------------------
do $$
declare p uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); pad uuid := pg_temp.item(11, 'PAD'); c uuid;
begin
  insert into public.part_category (slug, label) values ('partners-check', 'Partners check') returning id into c;
  insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) values (p, c, 'Chk', 'CHK-1', 'Chk', 'https://example.test/x', 'pending'), (p2, c, 'Chk2', 'CHK-2', 'Chk', 'https://example.test/x', 'confirmed');
  perform pg_temp.refused(format('update partners.stock_item set part_master_id = %L where id = %L', p, pad), 'PT422', 'part_not_confirmed', 'link a pending part');
  update partners.stock_item set part_master_id = p2 where id = pad;
  update public.part_master set catalog_decision = 'pending' where id = p2;
  perform pg_temp.is((select part_master_id from partners.stock_item where id = pad), null::uuid, 'unlinked when not confirmed');
  update public.part_master set catalog_decision = 'confirmed' where id = p2;
  update partners.stock_item set part_master_id = p2 where id = pad;
  delete from public.part_master where id = p2;
  perform pg_temp.is((select part_master_id is null and on_hand = 20 from partners.stock_item where id = pad), true, 'unlinked when deleted, stock kept');
end $$;

-- 12b. Reorder: a supplier stays in its business and only on deliveries; ordered needs both halves ----------
do $$
declare mine uuid := gen_random_uuid(); theirs uuid := gen_random_uuid(); pad uuid := pg_temp.item(11, 'PAD'); m uuid;
begin
  insert into partners.supplier (id, business_id, name, created_by) values (mine, pg_temp.id(10), 'Check supplier', pg_temp.id(1)), (theirs, pg_temp.id(20), 'Check supplier', pg_temp.id(4));
  begin update partners.stock_item set supplier_id = theirs where id = pad; raise exception 'another business''s supplier was let in'; exception when foreign_key_violation then null; end;
  begin insert into partners.supplier (business_id, name, created_by) values (pg_temp.id(10), ' CHECK supplier ', pg_temp.id(1)); raise exception 'the same supplier twice'; exception when unique_violation then null; end;
  begin update partners.stock_item set ordered_qty = 5 where id = pad; raise exception 'ordered without a day'; exception when check_violation then null; end;
  begin insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, reason, supplier_id, created_by) values (pg_temp.id(10), pg_temp.id(11), pad, 'correction', 'for_sale', 1, 'x', mine, pg_temp.id(1)); raise exception 'a supplier on a correction'; exception when check_violation then null; end;
  perform pg_temp.is((select count(*) from cron.job where jobname in ('partners-morning-list', 'partners-morning-email', 'partners-morning-push') and active), 3::bigint, 'the three morning timers are on');
  update partners.supplier set removed_at = now() where id = mine;
  insert into partners.supplier (business_id, name, created_by) values (pg_temp.id(10), 'Check supplier', pg_temp.id(1));
end $$;

-- 12c. Shelf count: one running count a shop, everything in it from that shop, and its moves are corrections --------
do $$
declare c uuid; c2 uuid; pad uuid := pg_temp.item(11, 'PAD'); mine text := format('%L, %L', pg_temp.id(10), pg_temp.id(11)); v jsonb;
begin
  insert into partners.stock_count (business_id, location_id, started_by) values (pg_temp.id(10), pg_temp.id(11), pg_temp.id(1)) returning id into c;
  insert into partners.stock_count (business_id, location_id, started_by) values (pg_temp.id(10), pg_temp.id(12), pg_temp.id(1)) returning id into c2;
  begin insert into partners.stock_count (business_id, location_id, started_by) values (pg_temp.id(10), pg_temp.id(11), pg_temp.id(1)); raise exception 'two running counts'; exception when unique_violation then null; end;
  begin insert into partners.stock_count (business_id, location_id, started_by, status, ended_by, ended_at) values (pg_temp.id(20), pg_temp.id(11), pg_temp.id(1), 'finished', pg_temp.id(1), now()); raise exception 'a count in another business''s shop'; exception when foreign_key_violation then null; end;
  begin update partners.stock_count set status = 'finished' where id = c; raise exception 'finished by nobody'; exception when check_violation then null; end;
  begin insert into partners.stock_count_line (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by) values (c2, pad, pg_temp.id(12), pg_temp.id(10), 1, 1, 1, pg_temp.id(1)); raise exception 'a part from another shop'; exception when foreign_key_violation then null; end;
  begin insert into partners.stock_count_line (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by) values (c, pad, pg_temp.id(11), pg_temp.id(10), -1, 1, 1, pg_temp.id(1)); raise exception 'counted below 0'; exception when check_violation then null; end;
  begin insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, count_id, created_by) values (pg_temp.id(10), pg_temp.id(11), pad, 'received', 'for_sale', 1, c, pg_temp.id(1)); raise exception 'a delivery from a count'; exception when check_violation then null; end;
  begin insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, reason, count_id, created_by) values (pg_temp.id(10), pg_temp.id(11), pad, 'correction', 'for_sale', 1, 'x', c2, pg_temp.id(1)); raise exception 'another shop''s count'; exception when foreign_key_violation then null; end;
  perform partners.save_count(pg_temp.id(1), pg_temp.id(10), c, pad, (select on_hand + 2 from partners.stock_item where id = pad), null, null, 'check-count-1');
  -- It waited an hour for a connection, and the part's stock moved in that hour: counted again, never held against the wrong stock.
  begin perform partners.save_count(pg_temp.id(1), pg_temp.id(10), c, pad, 1, null, (select l.qty from partners.stock_count_line l where l.count_id = c and l.stock_item_id = pad), 'check-count-late', 3600); raise exception 'a late number was taken'; exception when others then if sqlerrm !~ 'changed since you counted' then raise; end if; end;
  v := partners.check_count(pg_temp.id(1), pg_temp.id(10), c, 'different', null);
  perform pg_temp.is((v -> 'extra' ->> 'parts')::int, 2, 'two extra');
  perform partners.finish_count(pg_temp.id(1), pg_temp.id(10), c, v ->> 'asOf', 'check-count-2');
  perform pg_temp.is((select count(*) from partners.stock_move where count_id = c and qty_change = 2 and kind = 'correction'), 1::bigint, 'one correction');
  perform pg_temp.is((select count(*) from partners.check_on_hand(pg_temp.id(10))), 0::bigint, 'count equals moves after a shelf count');
  insert into partners.stock_count (business_id, location_id, started_by) values (pg_temp.id(10), pg_temp.id(11), pg_temp.id(1)); -- the last one is finished, so a new one can start
  update partners.stock_count set status = 'thrown_away', ended_by = pg_temp.id(1), ended_at = now() where status = 'counting';
end $$;

-- 12d. Prices: every change is kept, all or nothing, put back once ----------------------------------------------------
do $$
declare a uuid := pg_temp.id(10); own uuid := pg_temp.id(1); x uuid; y uuid; v jsonb; c uuid; u uuid;
begin
  x := (partners.create_item(own, a, pg_temp.id(11), '{"name": "Price check X", "sku": "PRC-X", "price": 100}', 0, 'check-price-0') ->> 'itemId')::uuid;
  y := (partners.create_item(own, a, pg_temp.id(12), '{"name": "Price check Y", "sku": "PRC-Y"}', 0, 'check-price-1') ->> 'itemId')::uuid;
  perform pg_temp.is((select count(*) from partners.price_log where stock_item_id in (x, y)), 0::bigint, 'a first price is not a change');
  perform partners.edit_item(own, a, x, '{"price": 100}', 'check-price-2');
  perform partners.edit_item(own, a, x, '{"cost": 5}', 'check-price-3');
  perform pg_temp.is((select count(*) from partners.price_log where stock_item_id = x), 0::bigint, 'the same price, or only a cost, is not a change');
  perform partners.edit_item(own, a, x, '{"price": 120.5}', 'check-price-4');
  perform partners.edit_item(own, a, x, '{"price": null}', 'check-price-5');
  perform pg_temp.is((select string_agg(coalesce(old_jmd::text, '-') || '>' || coalesce(new_jmd::text, '-') || ' ' || source, ',' order by id) from partners.price_log where stock_item_id = x), '100.00>120.50 edit,120.50>- edit', 'by hand');
  v := partners.change_prices(own, a, jsonb_build_object('how', 'raise', 'percent', 8, 'amount', null, 'round', 10, 'items', jsonb_build_array(
    jsonb_build_object('id', x, 'was', null, 'price', 50), jsonb_build_object('id', y, 'was', null, 'price', 0))), 'check-price-6');
  c := (v ->> 'id')::uuid;
  perform pg_temp.is((select string_agg(coalesce(price_jmd::text, '-'), ',' order by name) from partners.stock_item where id in (x, y)), '50.00,0.00', 'two shops, one change');
  begin insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, change_id, created_by) values (a, pg_temp.id(11), x, 1, 2, 'bulk', c, own); raise exception 'the same part twice in a change'; exception when unique_violation then null; end;
  begin insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, created_by) values (a, pg_temp.id(11), x, 2, 2, 'edit', own); raise exception 'a change that is not one'; exception when check_violation then null; end;
  begin insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, created_by) values (a, pg_temp.id(12), x, 2, 3, 'edit', own); raise exception 'a part of another shop'; exception when foreign_key_violation then null; end;
  begin insert into partners.price_change (business_id, how, by_percent, by_amount, round_to, parts, created_by) values (a, 'raise', 1, 1, 10, 1, own); raise exception 'percent and amount'; exception when check_violation then null; end;
  begin insert into partners.price_change (business_id, how, parts, undoes_id, created_by) values (pg_temp.id(20), 'undo', 1, c, own); raise exception 'undid another business''s change'; exception when foreign_key_violation then null; end;
  begin update partners.price_log set new_jmd = 1 where change_id = c; raise exception 'a price record was edited'; exception when sqlstate 'PT409' then null; end;
  begin delete from partners.price_change where id = c; raise exception 'a price change was deleted'; exception when sqlstate 'PT409' then null; end;
  update partners.stock_item set price_jmd = 7 where id = y;
  v := partners.undo_prices(own, a, c, 'check-price-7'); u := (v ->> 'id')::uuid;
  perform pg_temp.is(v ->> 'back' || '/' || (v ->> 'kept'), '1/1', 'one put back, one kept');
  perform pg_temp.is((select coalesce(price_jmd::text, '-') from partners.stock_item where id = x), '-', 'back to no price');
  perform pg_temp.is((select price_jmd from partners.stock_item where id = y), 7.00, 'the newer price stays');
  perform pg_temp.refused(format('select partners.undo_prices(%L,%L,%L,''check-price-8'')', own, a, c), 'PT409', 'already_undone', 'undone twice');
  perform pg_temp.refused(format('select partners.undo_prices(%L,%L,%L,''check-price-9'')', own, a, u), 'PT409', 'is_an_undo', 'undo of an undo');
  perform pg_temp.is((select count(*) from partners.price_log l where l.old_jmd is not distinct from l.new_jmd), 0::bigint, 'only real changes');
end $$;

-- 12e. Holds: free = in stock - held; the customer is only there while it's held -------------------------------------
do $$
declare a uuid := pg_temp.id(10); own uuid := pg_temp.id(1); s uuid := pg_temp.id(11); x uuid; h uuid; g uuid; v jsonb;
begin
  x := (partners.create_item(own, a, s, '{"name": "Hold check", "sku": "HLD-X", "price": 4500}', 3, 'check-hold-0') ->> 'itemId')::uuid;
  v := partners.save_hold(own, a, null, jsonb_build_object('itemId', x, 'qty', 2, 'name', ' Andre Brown ', 'phone', '876 555 0142', 'day', partners.today() + 1), 'check-hold-1'); h := (v ->> 'holdId')::uuid;
  perform pg_temp.is((v ->> 'onHand') || '/' || (v ->> 'held'), '3/2', 'held, and the count is the same');
  perform pg_temp.is(position('Andre' in v::text), 0, 'the answer has no customer');
  perform pg_temp.is((select customer_name || '|' || price_jmd from partners.hold where id = h), 'Andre Brown|4500.00', 'name tidied, price kept');
  perform pg_temp.is((select until from partners.hold where id = h), partners.day_start(partners.today() + 2), 'the end of that day in Jamaica');
  perform pg_temp.is((select count(*) from partners.stock_move where stock_item_id = x), 1::bigint, 'a hold is not a move');
  perform pg_temp.refused(format('select partners.save_hold(%L,%L,null,%L,''check-hold-2'')', own, a, jsonb_build_object('itemId', x, 'qty', 2, 'name', 'B', 'hours', 2)), 'PT409', 'not_free', 'more than free');
  perform pg_temp.is(pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''check-hold-3'')', own, a, s, jsonb_build_array(jsonb_build_object('itemId', x, 'qty', 2))), 'PT409', 'below_zero', 'held parts sold'), '1 free to sell. 2 held for customers.', 'says why');
  perform pg_temp.refused(format('select partners.transfer(%L,%L,%L,%L,2,''check-hold-4'')', own, a, x, pg_temp.id(12)), 'PT409', 'held', 'held parts moved');
  perform partners.edit_item(own, a, x, '{"price": 4860}', 'check-hold-6');
  v := partners.record_sale(own, a, s, jsonb_build_array(jsonb_build_object('itemId', x, 'qty', 2, 'holdId', h)), null, 'check-hold-7');
  perform pg_temp.is((v ->> 'total') || '/' || (v -> 'items' -> 0 ->> 'onHand') || '/' || (v -> 'items' -> 0 ->> 'held'), '9000.00/1/0', 'sold at the price kept');
  perform pg_temp.is((select status || coalesce(customer_name, '') || coalesce(customer_phone, '') from partners.hold where id = h), 'sold', 'the customer is gone');
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''check-hold-8'')', own, a, s, jsonb_build_array(jsonb_build_object('itemId', x, 'qty', 1, 'holdId', h))), 'PT409', 'hold_ended', 'sold twice');
  begin update partners.hold set customer_name = 'Andre' where id = h; raise exception 'a name on an ended hold'; exception when check_violation then null; end;
  begin insert into partners.hold (business_id, location_id, stock_item_id, qty, customer_name, until, created_by) values (a, pg_temp.id(12), x, 1, 'x', now(), own); raise exception 'a hold in another shop'; exception when foreign_key_violation then null; end;
  -- Ran out: free again at that moment, gone from the page after a day, erased by the tidy-up.
  g := (partners.save_hold(own, a, null, jsonb_build_object('itemId', x, 'qty', 1, 'name', 'Paul Reid', 'phone', null, 'hours', 2), 'check-hold-9') ->> 'holdId')::uuid;
  update partners.hold set until = now() - interval '1 hour' where id = g;
  perform pg_temp.is(partners.held_qty(x), 0, 'ran out: free'); perform partners.clean_up();
  perform pg_temp.is((select status || customer_name from partners.hold where id = g), 'heldPaul Reid', 'kept a day');
  update partners.hold set until = now() - interval '25 hours' where id = g;
  perform pg_temp.is(partners.list_holds(own, a, null, x) -> 'holds', '[]'::jsonb, 'not shown after a day');
  perform pg_temp.refused(format('select partners.save_hold(%L,%L,%L,''{"hours": 2}'',''check-hold-10'')', own, a, g), 'PT409', 'hold_ended', 'held again too late');
  perform partners.clean_up(); perform pg_temp.is((select status || coalesce(customer_name, '') from partners.hold where id = g), 'ran_out', 'erased');
  update partners.hold set ended_at = now() - interval '91 days' where id = g; perform partners.clean_up();
  perform pg_temp.is((select count(*) from partners.hold where id = g), 0::bigint, 'gone after 90 days');
  perform pg_temp.is((select count(*) from partners.request_log where result::text ~ 'Andre|Paul Reid|555 0142'), 0::bigint, 'no customer in a saved answer');
end $$;

-- 12f. Photos: on a part only when stored, 4 at most, shared by a move, and the unused ones cleaned up --------------
do $$
declare a uuid := pg_temp.id(10); own uuid := pg_temp.id(1); s uuid := pg_temp.id(11); x uuid; y uuid; z uuid; c uuid; g uuid; pm uuid := gen_random_uuid(); v jsonb; ph uuid[] := '{}'; o text; t timestamptz;
begin
  x := (partners.create_item(own, a, s, '{"name": "Photo check", "sku": "PHO-X", "price": 100}', 3, 'check-photo-0') ->> 'itemId')::uuid;
  select updated_at into t from partners.stock_item where id = x;
  for n in 1..4 loop
    v := partners.start_photo(own, a, x, '{"big": "webp", "small": "jpg", "width": 1600, "height": 1200, "bytes": 1000}', 'check-photo-a' || n || '|p' || n);
    perform pg_temp.is(v ->> 'done', 'false', 'a new one'); perform pg_temp.is(jsonb_array_length(partners.photos_json(x)), n - 1, 'not on the part before the files are in');
    perform pg_temp.is(v ->> 'small', format('partner-parts/%s/%s-s.jpg', a, v ->> 'photoId'), 'its name');
    ph := ph || (v ->> 'photoId')::uuid; v := partners.finish_photo(own, a, x, ph[n]); perform pg_temp.is(jsonb_array_length(v -> 'photos'), n, 'then it is');
    perform partners.finish_photo(own, a, x, ph[n]); perform pg_temp.is(jsonb_array_length(partners.photos_json(x)), n, 'once');
  end loop;
  perform pg_temp.is(partners.start_photo(own, a, x, '{}', 'check-photo-a4|p4') ->> 'done', 'true', 'the same tap again');
  perform pg_temp.refused(format('select partners.start_photo(%L,%L,%L,''{}'',''check-photo-a4|other'')', own, a, x), 'PT409', 'request_key_reused', 'the same tap, another picture');
  perform pg_temp.refused(format('select partners.start_photo(%L,%L,%L,''{}'',''check-photo-a5|p5'')', own, a, x), 'PT409', 'too_many_photos', 'a fifth');
  perform pg_temp.refused(format('select partners.finish_photo(%L,%L,%L,%L)', own, a, x, gen_random_uuid()), 'PT404', 'not_found', 'a made-up one');
  v := partners.order_photos(own, a, x, array[ph[3], ph[1], ph[2], ph[4]], 'check-photo-o1'); perform pg_temp.is(v -> 'photos' -> 0 ->> 'id', ph[3]::text, 'the main one'); set constraints all immediate; set constraints all deferred;
  perform pg_temp.is(partners.item_picture(x, null) ->> 'key', format('partner-parts/%s/%s-s.jpg', a, ph[3]), 'is the one in lists');
  perform pg_temp.refused(format('select partners.order_photos(%L,%L,%L,%L,''check-photo-o2'')', own, a, x, array[ph[1], ph[2], ph[3]]), 'PT409', 'photos_changed', 'one left out');
  perform pg_temp.refused(format('select partners.order_photos(%L,%L,%L,%L,''check-photo-o3'')', own, a, x, array[ph[1], ph[2], ph[3], ph[3]]), 'PT409', 'photos_changed', 'one twice');
  v := partners.delete_photo(own, a, x, ph[3], 'check-photo-d1'); perform pg_temp.is((v -> 'photos' -> 0 ->> 'id') || jsonb_array_length(v -> 'photos'), ph[1] || '3', 'the next one is the main one'); perform pg_temp.is((select string_agg(place::text, '' order by place) from partners.item_photo where stock_item_id = x), '123', 'no gaps');
  perform pg_temp.refused(format('select partners.delete_photo(%L,%L,%L,%L,''check-photo-d2'')', own, a, x, ph[3]), 'PT409', 'photos_changed', 'deleted twice');
  perform pg_temp.is((select updated_at from partners.stock_item where id = x), t, 'photos don''t change the order in Stock'); perform pg_temp.is((select count(*) from partners.stock_move where stock_item_id = x), 1::bigint, 'nor the moves');
  -- Moving some to another shop takes the photos along, unless the part there has its own.
  y := (partners.transfer(own, a, x, pg_temp.id(12), 1, 'check-photo-t1') -> 'to' ->> 'itemId')::uuid; perform pg_temp.is(partners.photos_json(y), partners.photos_json(x), 'the same photos there');
  perform partners.delete_photo(own, a, y, ph[1], 'check-photo-d3'); perform partners.transfer(own, a, x, pg_temp.id(12), 1, 'check-photo-t2'); perform pg_temp.is(jsonb_array_length(partners.photos_json(y)), 2, 'its own stay'); perform pg_temp.is(jsonb_array_length(partners.photos_json(x)), 3, 'deleted there only');
  -- Catalogue picture: only a ready one, only when the shop has none.
  insert into public.part_interchange_group (code, label, fit_scope) values ('partners-check', 'Partners check', 'chassis') returning id into g; insert into public.part_category (slug, label) values ('partners-check-photo', 'x') returning id into c;
  insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) values (pm, c, 'Chk', 'CHK-P', 'Chk', 'https://example.test/x', 'confirmed', g);
  insert into public.part_picture (interchange_group_id, manufacturer, part_number, part_name, status, r2_key, made_at) values (g, 'Chk', 'CHK-P', 'Chk', 'ready', 'part-pictures/check.webp', now());
  perform pg_temp.is(partners.item_picture(gen_random_uuid(), pm), '{"key": "part-pictures/check.webp", "example": true}'::jsonb, 'Roam''s picture'); perform pg_temp.is(partners.item_picture(x, pm) ->> 'example', 'false', 'its own first');
  foreach o in array array['hidden', 'failed', 'queued', 'making'] loop update public.part_picture set status = o where interchange_group_id = g; perform pg_temp.is(partners.item_picture(gen_random_uuid(), pm), null::jsonb, o || ' never shows'); end loop;
  -- Clean-up: a day old, on no part.
  update partners.photo set clean_tried_at = now() where business_id <> a; -- left over from other work on this copy
  perform pg_temp.is(partners.take_unused_photos(200), '[]'::jsonb, 'too new'); update partners.photo set created_at = now() - interval '25 hours' where business_id = a;
  v := partners.take_unused_photos(200); perform pg_temp.is(v, jsonb_build_array(jsonb_build_object('id', ph[3], 'keys', (select jsonb_build_array(big_key, small_key) from partners.photo where id = ph[3]))), 'only the one no part uses');
  perform pg_temp.is(partners.take_unused_photos(200), '[]'::jsonb, 'not twice in a night'); update partners.photo set clean_tried_at = now() - interval '23 hours' where id = ph[3]; perform pg_temp.is(jsonb_array_length(partners.take_unused_photos(200)), 1, 'tried again the next night');
  perform pg_temp.is(partners.drop_photos(ph), 1, 'a used one is never dropped'); perform pg_temp.is((select count(*) from partners.photo where business_id = a), 3::bigint, 'three left');
  -- Archived: they stay, no new ones.
  z := (partners.create_item(own, a, s, '{"name": "Photo old", "sku": "PHO-Z", "price": 100}', 0, 'check-photo-z') ->> 'itemId')::uuid; v := partners.start_photo(own, a, z, '{"big": "png", "small": "png", "width": 1, "height": 1, "bytes": 10}', 'check-photo-z1|p'); update partners.stock_item set archived_at = now() where id = z;
  perform pg_temp.refused(format('select partners.finish_photo(%L,%L,%L,%L)', own, a, z, v ->> 'photoId'), 'PT409', null, 'archived while it was sent');
  perform pg_temp.is((select count(*) from cron.job where jobname = 'partners-photo-clean-up' and schedule = '20 8 * * *'), 1::bigint, 'the timer');
end $$;

-- 12g. Ask Roam: the part goes to Roam, the shop never does; added when Roam's list has it ------------------------
do $$
declare a uuid := pg_temp.id(10); b uuid := pg_temp.id(20); s uuid := pg_temp.id(11); own uuid := pg_temp.id(1); own2 uuid := pg_temp.id(4); staff uuid := pg_temp.id(3); v jsonb; x uuid; y uuid; w uuid; r uuid; r2 uuid; c uuid; pm uuid := gen_random_uuid(); pm2 uuid := gen_random_uuid(); t record; k text; d jsonb := '{"name": "Fan belt", "maker": " Chkask ", "partNumber": "AK-890 x", "car": "Nissan AD 2012"}';
begin
  update partners.business set status = 'approved', status_reason = null, closed_at = null where id in (a, b);
  -- Nothing in the table Dominion reads can point at a shop, a person or a moment of asking.
  perform pg_temp.is((select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'shop_part_request'),
    'id,part_name,maker,part_number,maker_norm,number_norm,part_master_id,reason,answered_by,answered_at', 'only the part');
  perform pg_temp.is((select count(*) from pg_constraint where conrelid = 'public.shop_part_request'::regclass and contype = 'f' and confrelid <> 'public.part_master'::regclass), 0::bigint, 'and only a link to the parts list');
  foreach k in array array['anon', 'authenticated', 'service_role'] loop
    perform pg_temp.is(has_table_privilege(k, 'public.shop_part_request', 'select,insert,update,delete') or has_table_privilege(k, 'partners.part_request', 'select,insert,update,delete'), false, k || ' never reads the tables');
    perform pg_temp.is(has_function_privilege(k, 'public.shop_part_requests(text,integer)', 'execute') and has_function_privilege(k, 'public.answer_shop_part_request(uuid,uuid,text,uuid)', 'execute'), k = 'service_role', k || ' and the two calls');
    perform pg_temp.is(has_function_privilege(k, 'partners.asks_json(uuid,uuid)', 'execute') or has_function_privilege(k, 'partners.drop_lonely_request(uuid)', 'execute'), false, k || ' nor the inside ones');
  end loop;
  insert into partners.stock_item (business_id, location_id, created_by, name, sku, price_jmd) values (a, s, own, 'Belt', 'ASK-1', 1) returning id into x;
  insert into partners.stock_item (business_id, location_id, created_by, name, sku, price_jmd) values (a, s, own, 'Belt too', 'ASK-2', 1) returning id into y;
  insert into partners.stock_item (business_id, location_id, created_by, name, sku, price_jmd) values (b, pg_temp.id(21), own2, 'Belt', 'ASK-3', 1) returning id into w;
  v := partners.ask_roam(own, a, x, d, 'check-ask-1') -> 'ask'; perform pg_temp.is(v ->> 'state', 'waiting', 'waiting'); perform pg_temp.is(v ->> 'maker', 'Chkask', 'trimmed');
  select request_id into r from partners.part_request where stock_item_id = x;
  perform partners.ask_roam(own, a, y, d || '{"maker": "CHKASK", "partNumber": "ak890X", "name": "Other words"}', 'check-ask-2');
  perform pg_temp.is((select count(*) from public.shop_part_request where maker_norm = 'CHKASK'), 1::bigint, 'the same part once'); perform pg_temp.is((select request_id from partners.part_request where stock_item_id = y), r, 'the same request');
  perform partners.ask_roam(own2, b, w, d || '{"name": "Second shop words", "car": "Toyota Axio 2015"}', 'check-ask-3');
  select e into v from jsonb_array_elements(public.shop_part_requests('waiting') -> 'items') e where e ->> 'id' = r::text;
  perform pg_temp.is(v ->> 'shops', '2', 'two shops, not three parts'); perform pg_temp.is(v -> 'cars', '["Nissan AD 2012", "Toyota Axio 2015"]'::jsonb, 'the cars of both');
  perform pg_temp.is((select string_agg(q, ',' order by q) from jsonb_object_keys(v) q), 'cars,id,maker,name,onFile,part,partNumber,picked,reason,shops', 'nothing else in the answer');
  perform pg_temp.is(partners.asks_json(b, w) -> 0 ->> 'name', 'Second shop words', 'each shop sees its own words'); perform pg_temp.is(v ->> 'name', 'Other words', 'another shop''s words don''t replace the first');
  -- The shop's name, an email, a site or a phone never goes along.
  foreach k in array array['name', 'maker', 'partNumber', 'car'] loop
    perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, x, d || jsonb_build_object(k, 'For check a 12'), 'check-ask-n' || k), 'PT422', k, 'the shop''s name in ' || k);
    perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, x, d || jsonb_build_object(k, 'x1@y.com 123'), 'check-ask-e' || k), 'PT422', k, 'an email in ' || k);
    perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, x, d || jsonb_build_object(k, 'call 876-555-0142'), 'check-ask-p' || k), 'PT422', k, 'a phone in ' || k);
  end loop;
  perform pg_temp.is(partners.says_who(a, '90915-10003', true) or partners.says_who(a, '555-0142', true) or partners.says_who(a, '4PK890', true) or partners.says_who(a, 'Toyota Axio 2012-2015', false) or partners.says_who(a, 'Brake pads 0986494', false) or partners.says_who(a, 'Oil filter 150-2009', false) or partners.says_who(a, '8765550142', true), false, 'numbers and years are fine');
  perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, x, d || '{"partNumber": "none"}', 'check-ask-x1'), 'PT422', 'partNumber', 'no digits'); perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, x, d || '{"partNumber": "#1-"}', 'check-ask-x2'), 'PT422', 'partNumber', 'too short');
  perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, w, d, 'check-ask-x3'), 'PT404', null, 'another shop''s part'); perform pg_temp.refused(format('select partners.list_asks(%L,%L)', own2, a), 'PT404', null, 'another shop''s list');
  -- A new number moves the request; the old one goes when nobody asks for it, and stays when someone does.
  perform partners.ask_roam(own, a, y, d || '{"partNumber": "AK-891"}', 'check-ask-4'); select request_id into r2 from partners.part_request where stock_item_id = y; perform pg_temp.is(r2 <> r, true, 'its own request now');
  perform partners.ask_roam(own, a, y, d || '{"partNumber": "AK-892", "name": "Mine alone"}', 'check-ask-5'); perform pg_temp.is((select count(*) from public.shop_part_request where id = r2), 0::bigint, 'the old number is gone'); select request_id into r2 from partners.part_request where stock_item_id = y;
  perform partners.ask_roam(own, a, y, d || '{"partNumber": "AK 892", "name": "Mine, corrected"}', 'check-ask-6'); perform pg_temp.is((select part_name || '/' || part_number from public.shop_part_request where id = r2), 'Mine, corrected/AK 892', 'the only shop can correct it');
  -- Answers: a reason, back to waiting, a part with this number only.
  perform pg_temp.is(public.answer_shop_part_request(r2, null, 'number_not_found', own) ->> 'state', 'no', 'refused'); perform pg_temp.is(partners.asks_json(a, y) -> 0 ->> 'reason', 'number_not_found', 'the shop hears why');
  perform partners.stop_asking(own, a, y, 'check-ask-7'); perform pg_temp.is((select count(*) from public.shop_part_request where id = r2), 1::bigint, 'a refused number is remembered'); perform pg_temp.is(partners.ask_roam(own, a, y, d || '{"partNumber": "AK892"}', 'check-ask-8') -> 'ask' ->> 'state', 'no', 'so the next one hears at once');
  perform pg_temp.is(public.answer_shop_part_request(r2, null, null, own) ->> 'state', 'waiting', 'back to waiting'); perform pg_temp.is((select answered_by is null and answered_at is null from public.shop_part_request where id = r2), true, 'and no answer kept');
  perform pg_temp.refused(format('select public.answer_shop_part_request(%L,%L,%L,null)', r2, null, 'rude'), '22023', null, 'a reason not in the list'); perform pg_temp.refused(format('select public.answer_shop_part_request(%L,%L,null,null)', r2, pm), '22023', null, 'a part that isn''t there'); perform pg_temp.refused(format('select public.answer_shop_part_request(%L,null,null,null)', pm), 'P0002', null, 'a request that''s gone');
  -- Added: only once confirmed, by itself with the same maker, by hand with another maker's name.
  insert into public.part_category (slug, label) values ('partners-check-ask', 'x') returning id into c;
  insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) values (pm, c, 'Belt', 'AK890X', 'ChkAsk', 'https://example.test/x', 'pending'), (pm2, c, 'Belt', 'AK-892', 'Chkask Chemical', 'https://example.test/x', 'confirmed');
  perform pg_temp.is(partners.asks_json(a, x) -> 0 ->> 'state', 'waiting', 'not confirmed: still waiting'); select e into v from jsonb_array_elements(public.shop_part_requests('waiting') -> 'items') e where e ->> 'id' = r::text; perform pg_temp.is(v -> 'onFile' ->> 'confirmed', 'false', 'Roam sees it needs checking');
  perform pg_temp.refused(format('select public.answer_shop_part_request(%L,%L,null,null)', r, pm), '22023', null, 'not with an unchecked part'); perform pg_temp.refused(format('select public.answer_shop_part_request(%L,%L,null,null)', r, pm2), '22023', null, 'nor with another number');
  update public.part_master set catalog_decision = 'confirmed' where id = pm; perform pg_temp.is(partners.asks_json(a, x) -> 0 -> 'part' ->> 'id', pm::text, 'added by itself'); perform pg_temp.is(partners.home_tiles(own, a, s) ->> 'added', '1', 'Home says so'); perform pg_temp.is(partners.home_tiles(staff, a, s) ? 'added', false, 'not to staff'); perform pg_temp.is(partners.get_item(staff, a, x) ? 'ask', false, 'nor on the part');
  perform pg_temp.is(partners.asks_json(a, y) -> 0 ->> 'state', 'waiting', 'another maker''s name: Roam decides'); perform pg_temp.is(public.answer_shop_part_request(r2, pm2, null, own) ->> 'state', 'added', 'picked by hand'); perform pg_temp.is(partners.asks_json(a, y) -> 0 -> 'part' ->> 'id', pm2::text, 'that one');
  perform partners.edit_item(own, a, x, jsonb_build_object('partMasterId', pm), 'check-ask-9'); perform pg_temp.is(partners.asks_json(a, x), '[]'::jsonb, 'linked: nothing left to do'); perform pg_temp.refused(format('select partners.ask_roam(%L,%L,%L,%L,%L)', own, a, x, d, 'check-ask-l'), 'PT409', 'already_linked', 'linked already');
  update public.part_master set catalog_decision = 'rejected' where id in (pm, pm2); perform pg_temp.is(partners.asks_json(a, x) -> 0 ->> 'state', 'waiting', 'taken out of the list: asked for again'); perform pg_temp.is(partners.asks_json(a, y) -> 0 ->> 'state', 'waiting', 'the picked one too');
  -- Archived, or a closed shop: nobody is asking.
  update partners.stock_item set archived_at = now() where id = y; perform pg_temp.is(partners.asks_json(a, y), '[]'::jsonb, 'archived: not shown'); perform pg_temp.is(exists (select 1 from jsonb_array_elements(public.shop_part_requests('waiting') -> 'items') e where e ->> 'id' = r2::text), false, 'nor at Roam');
  update partners.business set status = 'closed', closed_at = now() where id = b; select e into v from jsonb_array_elements(public.shop_part_requests('waiting') -> 'items') e where e ->> 'id' = r::text; perform pg_temp.is(v ->> 'shops', '1', 'a closed shop isn''t counted'); update partners.business set status = 'approved', closed_at = null where id = b;
  perform partners.stop_asking(own2, b, w, 'check-ask-10'); perform partners.stop_asking(own, a, x, 'check-ask-11'); perform pg_temp.is((select count(*) from public.shop_part_request where id = r), 0::bigint, 'nobody asks: gone'); perform partners.stop_asking(own, a, x, 'check-ask-12');
end $$;

-- 12h. Offline sales: dated when sold, never twice, never below 0, and what doesn't fit waits for a manager -------------
create function pg_temp.late(p_who int, p_items jsonb, p_key text, p_ago double precision default 3600) returns jsonb language sql as $$
  select partners.record_sale(pg_temp.id(p_who), pg_temp.id(10), pg_temp.id(11), p_items, null, p_key, p_ago) $$;
create function pg_temp.one(p_item uuid, p_qty int, p_price numeric default 100) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('itemId', p_item, 'qty', p_qty, 'price', p_price)) $$;
create function pg_temp.part(p_sku text, p_count int) returns uuid language sql as $$
  select (partners.create_item(pg_temp.id(2), pg_temp.id(10), pg_temp.id(11), jsonb_build_object('name', 'Late ' || p_sku, 'sku', p_sku, 'price', 100, 'cost', 40), p_count, 'late-new-' || p_sku) ->> 'itemId')::uuid $$;
create function pg_temp.waiting(p_id text) returns jsonb language sql as $$ select e from jsonb_array_elements(partners.list_late_sales(pg_temp.id(3), pg_temp.id(10)) -> 'sales') e where e ->> 'id' = p_id $$;
do $$
declare a uuid := pg_temp.id(10); s uuid := pg_temp.id(11); own uuid := pg_temp.id(1); mgr uuid := pg_temp.id(2); staff uuid := pg_temp.id(3); v jsonb; w jsonb; x uuid; y uuid; m partners.stock_move; k text; c uuid; n bigint; h uuid;
begin
  foreach k in array array['anon', 'authenticated', 'service_role'] loop
    perform pg_temp.is(has_table_privilege(k, 'partners.late_sale', 'select,insert,update,delete'), false, k || ' never reads the table');
    perform pg_temp.is(has_function_privilege(k, 'partners.post_sale(uuid,uuid,uuid,uuid,jsonb,text,timestamptz,timestamptz,boolean,text)', 'execute'), false, k || ' nor sells around the checks');
  end loop;
  -- Fits: dated when it was sold, in the report of that day, and once however often it's sent.
  x := pg_temp.part('L1', 5);
  v := pg_temp.late(3, pg_temp.one(x, 2, 150), 'late-sale-01', 3 * 86400);
  perform pg_temp.is(v ->> 'saleId' is not null and not v ? 'lateId', true, 'recorded'); perform pg_temp.is(pg_temp.n(11, 'L1'), '3/0', 'taken out');
  perform pg_temp.is((select (z.created_at = now() - interval '3 days') and z.sent_at = now() and z.created_by = staff from partners.sale z where z.id = (v ->> 'saleId')::uuid), true, 'dated when sold, sent now, by who sold it');
  select * into m from partners.stock_move where sale_id = (v ->> 'saleId')::uuid; perform pg_temp.is(m.created_at, now() - interval '3 days', 'the move too'); perform pg_temp.is(m.unit_price_jmd, 150.00, 'the price it was sold for');
  perform pg_temp.is(pg_temp.late(3, pg_temp.one(x, 2, 150), 'late-sale-01', 3 * 86400 + 60), v, 'sent twice'); 
  delete from partners.request_log where request_key = 'late-sale-01';
  perform pg_temp.is(pg_temp.late(3, pg_temp.one(x, 2, 150), 'late-sale-01', 9 * 86400) ->> 'saleId', v ->> 'saleId', 'sent again after the log is cleared'); perform pg_temp.is(pg_temp.n(11, 'L1'), '3/0', 'still once');
  perform pg_temp.is(partners.get_sale(staff, a, (v ->> 'saleId')::uuid) ->> 'sentAt' is not null, true, 'says when it was sent');
  v := partners.record_sale(staff, a, s, pg_temp.one(x, 1), null, 'late-live-01'); perform pg_temp.is(partners.get_sale(staff, a, (v ->> 'saleId')::uuid) -> 'sentAt', 'null'::jsonb, 'a sale with a connection has none');
  delete from partners.request_log where request_key = 'late-live-01'; perform pg_temp.is(pg_temp.late(3, pg_temp.one(x, 1), 'late-live-01', 60) ->> 'saleId', v ->> 'saleId', 'its answer was lost: the same sale'); perform pg_temp.is(pg_temp.n(11, 'L1'), '2/0', 'not again');
  -- Wrong things are still refused, and leave nothing.
  perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''late-bad-1'',5)', staff, a, s, '[]'), 'PT422', 'lines', 'nothing in it'); perform pg_temp.refused(format('select partners.record_sale(%L,%L,%L,%L,null,''late-bad-2'',5)', pg_temp.id(4), a, s, pg_temp.one(x, 1)), 'PT404', null, 'another business');
  -- Too few: waits, nothing changes, sending again gives the same answer.
  v := pg_temp.late(3, pg_temp.one(x, 3), 'late-sale-02'); perform pg_temp.is(v -> 'saleId', 'null'::jsonb, 'not recorded'); perform pg_temp.is(pg_temp.n(11, 'L1'), '2/0', 'nothing taken'); perform pg_temp.is(pg_temp.late(3, pg_temp.one(x, 3), 'late-sale-02', 4000), v, 'sent twice, waits once');
  delete from partners.request_log where request_key = 'late-sale-02'; perform pg_temp.is(pg_temp.late(3, pg_temp.one(x, 3), 'late-sale-02', 9 * 86400) ->> 'lateId', v ->> 'lateId', 'also much later');
  w := pg_temp.waiting(v ->> 'lateId'); perform pg_temp.is(w -> 'lines' -> 0 ->> 'missing', '1', '1 is missing'); perform pg_temp.is(w ->> 'total', '300', 'its total'); perform pg_temp.is(w -> 'lines' -> 0 ? 'cost', false, 'no cost');
  perform pg_temp.is(partners.home_tiles(staff, a, s) ->> 'late', '1', 'Home counts it'); perform pg_temp.is(partners.home_tiles(staff, a, pg_temp.id(12)) ->> 'late', '0', 'not in the other shop'); perform pg_temp.is(partners.home_tiles(staff, a, null) ->> 'late', '1', 'in all shops');
  -- Record sale: a manager; the missing one is added first, then all are sold.
  perform pg_temp.refused(format('select partners.record_late_sale(%L,%L,%L,''late-rec-0'')', staff, a, v ->> 'lateId'), 'PT403', 'not_allowed', 'staff can''t'); perform pg_temp.refused(format('select partners.record_late_sale(%L,%L,%L,''late-rec-0'')', pg_temp.id(4), pg_temp.id(20), v ->> 'lateId'), 'PT404', null, 'another business can''t');
  w := partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-1'); perform pg_temp.is(pg_temp.n(11, 'L1'), '0/0', 'none left'); perform pg_temp.is(partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-1'), w, 'pressed twice');
  select * into m from partners.stock_move where late_sale_id = (w ->> 'saleId')::uuid; perform pg_temp.is(m.qty_change || m.reason, '1Missing from the count', 'one added'); perform pg_temp.is(m.created_by, mgr, 'by the manager'); perform pg_temp.is(m.created_at, now() - interval '1 hour', 'at the time of the sale');
  perform pg_temp.is((select created_by = staff and created_at = now() - interval '1 hour' from partners.sale where id = (w ->> 'saleId')::uuid), true, 'sold by staff, an hour ago'); perform pg_temp.is(pg_temp.waiting(v ->> 'lateId'), null::jsonb, 'off the list');
  perform pg_temp.refused(format('select partners.record_late_sale(%L,%L,%L,''late-rec-2'')', mgr, a, v ->> 'lateId'), 'PT409', 'late_done', 'already recorded'); perform pg_temp.refused(format('select partners.remove_late_sale(%L,%L,%L,''x'',''late-rem-2'')', mgr, a, v ->> 'lateId'), 'PT409', 'late_done', 'nor removed');
  delete from partners.request_log where request_key = 'late-sale-02'; perform pg_temp.is(pg_temp.late(3, pg_temp.one(x, 3), 'late-sale-02', 9 * 86400) ->> 'saleId', w ->> 'saleId', 'the device hears it is recorded');
  -- Undo: the correction can't go alone; with the sale both go and the count is what it was.
  perform pg_temp.refused(format('select partners.undo_move(%L,%L,%L,''x'',''late-und-0'')', mgr, a, m.id), 'PT409', 'with_sale', 'the correction alone');
  perform partners.undo_sale(mgr, a, (w ->> 'saleId')::uuid, 'Mistake', 'late-und-1'); perform pg_temp.is(pg_temp.n(11, 'L1'), '2/0', 'as before the sale'); perform pg_temp.is((select count(*) from partners.stock_move u join partners.stock_move o on o.id = u.undoes_move_id where o.sale_id = (w ->> 'saleId')::uuid or o.late_sale_id = (w ->> 'saleId')::uuid), 2::bigint, 'both undone');
  perform pg_temp.refused(format('select partners.undo_sale(%L,%L,%L,''x'',''late-und-2'')', mgr, a, w ->> 'saleId'), 'PT409', 'already_undone', 'once');
  v := pg_temp.late(3, pg_temp.one(x, 4), 'late-sale-03'); w := partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-3'); perform pg_temp.is(pg_temp.n(11, 'L1'), '0/0', '2 added, 4 sold');
  perform partners.undo_move(mgr, a, (select id from partners.stock_move where sale_id = (w ->> 'saleId')::uuid), 'x', 'late-und-3'); perform pg_temp.is(pg_temp.n(11, 'L1'), '2/0', 'undone from the move: both too');
  -- Delivered meanwhile: nothing to add.
  v := pg_temp.late(3, pg_temp.one(x, 5), 'late-sale-04'); perform partners.record_move(mgr, a, x, 'received', 10, 'late-del-1'); perform pg_temp.is(pg_temp.waiting(v ->> 'lateId') -> 'lines' -> 0 ->> 'missing', '0', 'nothing missing now');
  w := partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-4'); perform pg_temp.is(pg_temp.n(11, 'L1'), '7/0', '12 - 5'); perform pg_temp.is(exists (select 1 from partners.stock_move where late_sale_id = (w ->> 'saleId')::uuid), false, 'nothing added');
  -- Not a sale.
  v := pg_temp.late(3, pg_temp.one(x, 50), 'late-sale-05'); perform pg_temp.refused(format('select partners.remove_late_sale(%L,%L,%L,'' '',''late-rem-0'')', mgr, a, v ->> 'lateId'), 'PT422', 'reason', 'needs a reason'); perform pg_temp.refused(format('select partners.remove_late_sale(%L,%L,%L,''x'',''late-rem-0'')', staff, a, v ->> 'lateId'), 'PT403', 'not_allowed', 'staff can''t remove');
  perform partners.remove_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'Typed 50 by mistake', 'late-rem-1'); perform pg_temp.is(pg_temp.n(11, 'L1'), '7/0', 'nothing changed'); perform pg_temp.is(pg_temp.waiting(v ->> 'lateId'), null::jsonb, 'off the list'); perform pg_temp.refused(format('select partners.record_late_sale(%L,%L,%L,''late-rec-5'')', mgr, a, v ->> 'lateId'), 'PT409', 'late_done', 'can''t be recorded now');
  -- Held for a customer: waits; recording it leaves the hold short, never a count below 0.
  x := pg_temp.part('L2', 2); h := (partners.save_hold(staff, a, null, jsonb_build_object('itemId', x, 'qty', 2, 'name', 'Kim', 'hours', 5), 'late-hold-1') ->> 'holdId')::uuid;
  v := pg_temp.late(3, pg_temp.one(x, 1), 'late-sale-06'); perform pg_temp.is(pg_temp.waiting(v ->> 'lateId') -> 'lines' -> 0 ->> 'held', '2', 'both are held'); perform partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-6'); perform pg_temp.is(pg_temp.n(11, 'L2'), '1/0', 'sold'); perform pg_temp.is(partners.home_tiles(staff, a, s) -> 'holds' ->> 'missing', '1', 'the hold shows as missing');
  -- Sold from a hold: with the hold still there it's used, with one that ended the sale still counts.
  v := pg_temp.late(3, jsonb_build_array(jsonb_build_object('itemId', x, 'qty', 1, 'price', 90, 'holdId', h)), 'late-sale-07'); perform pg_temp.is(v ->> 'saleId' is not null, true, 'from its hold'); perform pg_temp.is((select status || (customer_name is null) from partners.hold where id = h), 'soldtrue', 'the hold is over');
  perform partners.record_move(mgr, a, x, 'received', 1, 'late-del-2'); perform pg_temp.is(pg_temp.late(3, jsonb_build_array(jsonb_build_object('itemId', x, 'qty', 1, 'price', 90, 'holdId', h)), 'late-sale-08') ->> 'saleId' is not null, true, 'its hold had ended');
  -- Archived meanwhile: recorded and stays archived at 0; two parts, one of them fine.
  y := pg_temp.part('L3', 4); perform partners.archive_item(mgr, a, x, true, 'late-arc-1'); v := pg_temp.late(3, pg_temp.one(x, 1) || pg_temp.one(y, 1), 'late-sale-09'); perform pg_temp.is(pg_temp.waiting(v ->> 'lateId') -> 'lines' -> 0 ->> 'archived', 'true', 'one is archived'); perform pg_temp.is(pg_temp.n(11, 'L3'), '4/0', 'all or nothing');
  perform partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-9'); perform pg_temp.is((select on_hand || '/' || (archived_at is not null) from partners.stock_item where id = x), '0/true', 'still archived, still 0'); perform pg_temp.is(pg_temp.n(11, 'L3'), '3/0', 'the other sold');
  -- Counted after the sale: the count already misses it.
  x := pg_temp.part('L4', 10); perform partners.record_move(mgr, a, x, 'correction', 9, 'late-cor-1', p_reason => 'One gone', p_expected => 10); v := pg_temp.late(3, pg_temp.one(x, 1), 'late-sale-10', 60); perform pg_temp.is(pg_temp.n(11, 'L4'), '9/0', 'corrected by hand: stays 9'); select * into m from partners.stock_move where late_sale_id = (v ->> 'saleId')::uuid; perform pg_temp.is(m.reason, 'Counted after this sale', 'and says why');
  perform partners.undo_sale(mgr, a, (v ->> 'saleId')::uuid, 'x', 'late-und-4'); perform pg_temp.is(pg_temp.n(11, 'L4'), '9/0', 'undone: still as counted');
  perform partners.undo_move(mgr, a, (select id from partners.stock_move where stock_item_id = x and kind = 'correction' and late_sale_id is null), 'x', 'late-und-5'); perform pg_temp.late(3, pg_temp.one(x, 1), 'late-sale-11', 60); perform pg_temp.is(pg_temp.n(11, 'L4'), '9/0', 'that correction was undone: the sale takes one');
  -- A count still running: 9 on the shelf, the app says 10, the sale from before arrives. And one sold after its number was typed.
  x := pg_temp.part('L5', 10); y := pg_temp.part('L6', 1); c := (partners.start_count(mgr, a, s, 'late-cnt-1') ->> 'countId')::uuid;
  perform partners.save_count(staff, a, c, x, 9, null, null, 'late-cnt-2', 0); perform partners.save_count(staff, a, c, y, 0, null, null, 'late-cnt-3', 0);
  perform pg_temp.late(3, pg_temp.one(x, 1), 'late-sale-12', 60); perform pg_temp.is(pg_temp.n(11, 'L5'), '9/0', 'sold'); perform pg_temp.is((select will_be || '/' || diff || '/' || again || coalesce(since::text, '') from partners.count_rows(c) where item_id = x), '9/0/false', 'the count agrees, nothing sold since');
  perform partners.record_sale(staff, a, s, pg_temp.one(y, 1), null, 'late-live-2'); v := pg_temp.late(3, pg_temp.one(y, 1), 'late-sale-13', 60); perform pg_temp.is(v ->> 'lateId' is not null, true, 'the 1 there was sold twice: waits'); perform partners.record_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'late-rec-13'); perform pg_temp.is(pg_temp.n(11, 'L6'), '0/0', 'never below 0');
  -- The app had 0, the shelf had 0, 5 came in: a sale from before that count takes none of the 5.
  y := pg_temp.part('L9', 0); perform partners.save_count(staff, a, c, y, 0, null, null, 'late-cnt-7', 0); perform partners.record_move(mgr, a, y, 'received', 5, 'late-del-3'); perform pg_temp.late(3, pg_temp.one(y, 1), 'late-sale-20', 60); perform pg_temp.is(pg_temp.n(11, 'L9'), '5/0', 'the 5 are still there');
  perform partners.finish_count(mgr, a, c, partners.count_stamp(c), 'late-cnt-4'); perform pg_temp.is(pg_temp.n(11, 'L5'), '9/0', 'finished: 9');
  perform pg_temp.late(3, pg_temp.one(x, 2), 'late-sale-14', 60); perform pg_temp.is(pg_temp.n(11, 'L5'), '9/0', 'another from before that count: stays 9'); update partners.stock_count_line set counted_at = now() - interval '30 seconds' where count_id = c; perform pg_temp.late(3, pg_temp.one(x, 2), 'late-sale-15', 0); perform pg_temp.is(pg_temp.n(11, 'L5'), '7/0', 'one from after it: taken out');
  -- A number counted offline before the sale was made is older than the sale, whenever it's sent.
  x := pg_temp.part('L7', 10); c := (partners.start_count(mgr, a, s, 'late-cnt-5') ->> 'countId')::uuid; insert into partners.stock_count_line (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by, counted_at) values (c, x, s, a, 10, 10, (select max(seq) from partners.stock_move where stock_item_id = x), staff, now() - interval '2 hours');
  perform pg_temp.late(3, pg_temp.one(x, 1), 'late-sale-16', 3600); perform pg_temp.is((select will_be || '/' || expected from partners.count_rows(c) where item_id = x), '9/10', 'counted 10, sold 1 later: 9');
  perform partners.throw_away_count(mgr, a, c, 'late-cnt-6');
  -- The device's list: nothing private, changes only, 1,000 at a time.
  v := partners.kept_parts(staff, a, null, null); perform pg_temp.is(jsonb_array_length(v -> 'parts'), 1000, '1,000 at a time'); y := (v ->> 'next')::uuid; w := v -> 'parts';
  while y is not null loop v := partners.kept_parts(staff, a, null, y); w := w || (v -> 'parts'); y := (v ->> 'next')::uuid; end loop; v := jsonb_build_object('parts', w);
  perform pg_temp.is((select count(distinct e ->> 'id') from jsonb_array_elements(w) e), (select count(*) from partners.stock_item i join partners.location o on o.id = i.location_id and o.status = 'open' where i.business_id = a and i.archived_at is null), 'every part once'); select e into w from jsonb_array_elements(v -> 'parts') e where e ->> 'id' = x::text;
  perform pg_temp.is((select string_agg(q, ',' order by q) from jsonb_object_keys(w) q), 'barcode,brand,condition,held,id,name,onHand,partNumber,price,shelfSpot,shopId,sku', 'only what selling needs'); perform pg_temp.is((select count(*) from jsonb_array_elements(v -> 'parts') e where e ? 'gone'), 0::bigint, 'archived ones aren''t in the first list');
  perform pg_temp.is(jsonb_array_length(partners.kept_parts(staff, a, now() + interval '10 minutes', null) -> 'parts'), 0, 'nothing changed: nothing sent'); perform pg_temp.is((select string_agg(q, ',' order by q) from jsonb_array_elements(partners.kept_parts(staff, a, now(), (select max(i.id::text)::uuid from partners.stock_item i where i.id < pg_temp.item(11, 'L2'))) -> 'parts') e, jsonb_object_keys(e) q where e ->> 'id' = pg_temp.item(11, 'L2')::text), 'gone,id', 'archived: gone');
  perform pg_temp.refused(format('select partners.kept_parts(%L,%L,null,null)', pg_temp.id(4), a), 'PT404', null, 'not another business');
  -- A shop with one can't close; one that arrives for a closed shop can only be taken off.
  insert into partners.location (id, business_id, name, parish, created_by) values (pg_temp.id(13), a, 'Three', 'Kingston', own); insert into partners.stock_item (business_id, location_id, created_by, name, sku) values (a, pg_temp.id(13), own, 'Last', 'L8') returning id into x;
  v := partners.record_sale(staff, a, pg_temp.id(13), pg_temp.one(x, 1), null, 'late-sale-17', 60); perform pg_temp.refused(format('select partners.close_shop(%L,%L,%L,''late-cls-1'')', own, a, pg_temp.id(13)), 'PT409', 'late_sales', 'one is waiting');
  perform partners.remove_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'x', 'late-rem-3'); perform partners.close_shop(own, a, pg_temp.id(13), 'late-cls-2'); v := partners.record_sale(staff, a, pg_temp.id(13), pg_temp.one(x, 1), null, 'late-sale-18', 60); perform pg_temp.is(pg_temp.waiting(v ->> 'lateId') ->> 'shopClosed', 'true', 'the shop had closed');
  perform pg_temp.refused(format('select partners.record_late_sale(%L,%L,%L,''late-rec-18'')', mgr, a, v ->> 'lateId'), 'PT409', 'location_closed', 'can''t be recorded'); perform partners.remove_late_sale(mgr, a, (v ->> 'lateId')::uuid, 'x', 'late-rem-4');
  -- Suspended: refused, so it stays on the device.
  update partners.business set status = 'suspended', status_reason = 'Check' where id = a; perform pg_temp.refused(format('select pg_temp.late(3,%L,''late-sale-19'')', pg_temp.one(y, 1)), 'PT423', 'suspended', 'suspended'); update partners.business set status = 'approved', status_reason = null where id = a;
  select count(*) into n from partners.stock_item i where i.on_hand <> (select coalesce(sum(q.qty_change), 0) from partners.stock_move q where q.stock_item_id = i.id and q.bucket = 'for_sale') and i.business_id = a; perform pg_temp.is(n, 0::bigint, 'every count equals its moves');
end $$;

-- 13. Delete my account --------------------------------------------------------------------------------------
do $$
declare v jsonb; n bigint;
begin
  update partners.member set role = 'manager' where business_id = pg_temp.id(10) and user_id = pg_temp.id(2);
  v := platform.delete_own_account(pg_temp.id(1));
  perform pg_temp.is(v ->> 'blocker', 'last_partner_owner', 'last owner blocked');
  perform pg_temp.is(v -> 'company' ->> 'name', 'Check A', 'says which business');
  insert into partners.invite (business_id, email, role, token_hash, created_by, accepted_at, accepted_by) values (pg_temp.id(10), 'Partners-Check-3@local.test', 'staff', 'h1', pg_temp.id(1), now(), pg_temp.id(3));
  insert into partners.invite (business_id, email, role, token_hash, created_by) values (pg_temp.id(20), 'partners-check-3@local.test ', 'staff', 'h2', pg_temp.id(4));
  select count(*) into n from partners.stock_move where created_by = pg_temp.id(3);
  v := platform.delete_own_account(pg_temp.id(3));
  perform pg_temp.is(v ->> 'deleted', 'true', 'staff can delete');
  perform pg_temp.is((select status from partners.member where user_id = pg_temp.id(3)), 'removed', 'membership ended');
  perform pg_temp.is((select count(*) from partners.stock_move where created_by = pg_temp.id(3)), n, 'their moves stay');
  perform pg_temp.is((select count(*) from partners.invite where business_id in (pg_temp.id(10), pg_temp.id(20)) and (email is not null or (accepted_at is null and revoked_at is null))), 0::bigint, 'invites ended, email gone');
  update partners.business set status = 'closed', closed_at = now() where id = pg_temp.id(20);
  perform pg_temp.is(platform.delete_own_account(pg_temp.id(4)) ->> 'deleted', 'true', 'owner of a closed business can delete');
end $$;

rollback;
\echo 'partners_checks: all passed'
