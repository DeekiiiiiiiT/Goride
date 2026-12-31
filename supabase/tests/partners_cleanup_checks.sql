-- Roam Plug Partners, slice 11: swaps and the 12-month cleanup (plan §16.26).
-- Run on a test copy: docker exec -i supabase_db_Goride_b psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own businesses and parts. Everything is rolled back.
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
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('c1ea0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Every table that says whose row it is, with this business's rows. A new table shows up here by itself.
create function pg_temp.rows_of(p_business uuid) returns jsonb language plpgsql as $$
declare r record; n bigint; v jsonb := '{}';
begin
  for r in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'business_id' and not a.attisdropped where c.relnamespace = 'partners'::regnamespace and c.relkind = 'r' loop
    execute format('select count(*) from partners.%I where business_id = $1', r.relname) into n using p_business; v := v || jsonb_build_object(r.relname, n);
  end loop;
  return v;
end $$;
create function pg_temp.everything_but(p_business uuid) returns jsonb language plpgsql as $$
declare r record; t text; v jsonb := '{}';
begin
  for r in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'business_id' and not a.attisdropped where c.relnamespace = 'partners'::regnamespace and c.relkind = 'r' loop
    execute format('select md5(coalesce(string_agg((to_jsonb(x) - ''clean_tried_at'')::text, ''|'' order by (to_jsonb(x) - ''clean_tried_at'')::text), '''')) from partners.%I x where business_id <> $1', r.relname) into t using p_business; v := v || jsonb_build_object(r.relname, t);
  end loop;
  return v || jsonb_build_object('business', (select md5(string_agg(b::text, '|' order by b.id)) from partners.business b where b.id <> p_business));
end $$;

-- 1. Doors ----------------------------------------------------------------------------------------
do $$
declare t text; f text;
begin
  foreach t in array array['public.part_swap_group', 'public.part_swap_check', 'partners.cleanup_notice'] loop
    if has_table_privilege('anon', t, 'select, insert, update, delete') or has_table_privilege('authenticated', t, 'select, insert, update, delete') or has_table_privilege('service_role', t, 'select, insert, update, delete') then raise exception '% is open', t; end if;
  end loop;
  foreach f in array array['partners.clean_old_businesses(integer)', 'partners.clean_business(uuid,integer)', 'partners.queue_closing_notices()', 'public.part_swaps(uuid)'] loop
    if has_function_privilege('service_role', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then raise exception '% is open', f; end if;
  end loop;
  foreach f in array array['public.swap_groups(text,integer)', 'public.set_part_swap_check(uuid,uuid,uuid[],text,text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute') then raise exception '% has the wrong doors', f; end if;
  end loop;
  -- A table that doesn't say whose it is must be one we thought about.
  select string_agg(c.relname, ',') into t from pg_class c where c.relnamespace = 'partners'::regnamespace and c.relkind = 'r' and c.relname not in ('business', 'phone', 'morning_push', 'rate_count', 'request_log', 'reorder_seen', 'upload_row', 'ask_notice', 'service_kind', 'job_quote', 'job_line', 'job_event', 'job_notice', 'job_photo', 'job_report')
    and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'business_id' and not a.attisdropped);
  perform pg_temp.is(t, null, 'does the cleanup know this table?');
end $$;

-- 2. Setup ----------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'cleanup-check-' || n || '@local.test' from generate_series(1, 9) n;
-- The roles come from the starter data, which GitHub's database doesn't have.
insert into platform.roles (name, display_name, level) values ('platform_owner', 'Platform owner', 90) on conflict (name) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(9), r.id, 'global', 'active' from platform.roles r where r.name = 'platform_owner';
insert into partners.business (id, name, phone, email, parish, status, created_by, approved_at) values
  (pg_temp.id(10), 'Old Store', '876-555-0100', 'old@local.test', 'Kingston', 'approved', pg_temp.id(1), now()), (pg_temp.id(20), 'Next Door', null, null, 'St Ann', 'approved', pg_temp.id(4), now());
insert into partners.member (id, business_id, user_id, role, created_by) values (pg_temp.id(101), pg_temp.id(10), pg_temp.id(1), 'owner', pg_temp.id(1)), (pg_temp.id(102), pg_temp.id(10), pg_temp.id(2), 'owner', pg_temp.id(1)),
  (pg_temp.id(103), pg_temp.id(10), pg_temp.id(3), 'staff', pg_temp.id(1)), (pg_temp.id(104), pg_temp.id(20), pg_temp.id(4), 'owner', pg_temp.id(4));
insert into partners.location (id, business_id, name, parish, created_by) values (pg_temp.id(11), pg_temp.id(10), 'One', 'Kingston', pg_temp.id(1)), (pg_temp.id(12), pg_temp.id(10), 'Two', 'Kingston', pg_temp.id(1)), (pg_temp.id(21), pg_temp.id(20), 'B', 'St Ann', pg_temp.id(4));
insert into public.part_interchange_group (id, code, fit_scope) values (pg_temp.id(30), 'CLN-CHK-1', 'body'), (pg_temp.id(31), 'CLN-CHK-2', 'body');
insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id)
  select pg_temp.id(40 + n), (select id from public.part_category limit 1), 'Chk pads', 'CLN-CHK-' || n, 'ChkMaker' || n, 'https://example.test/x', case when n = 4 then 'pending' else 'confirmed' end, pg_temp.id(30) from generate_series(1, 4) n;

-- 3. Swaps: only what a person checked, only these exact parts -------------------------------------
create function pg_temp.fits(n int) returns text language sql as $$ select coalesce(string_agg(right(x::text, 2), ',' order by x), '') from public.part_swaps(pg_temp.id(n)) x $$;
create function pg_temp.grp(p_state text) returns jsonb language sql as $$ select e from jsonb_array_elements(public.swap_groups(p_state, 200) -> 'items') e where e ->> 'id' = pg_temp.id(30)::text $$;
create function pg_temp.mark(p_fit int[], p_how text default 'Same maker drawing') returns jsonb language sql as $$ select public.set_part_swap_check(pg_temp.id(9), pg_temp.id(30), (select array_agg(pg_temp.id(n)) from unnest(p_fit) n), p_how, public.swap_group_version(pg_temp.id(30))) $$;
do $$
declare v text; g uuid := pg_temp.id(30);
begin
  perform pg_temp.is(pg_temp.fits(41), '', 'one group proves nothing'); perform pg_temp.is(jsonb_array_length(pg_temp.grp('check') -> 'parts'), 3, 'to check: the 3 confirmed ones');
  v := pg_temp.grp('check') ->> 'version';
  perform pg_temp.refused(format('select public.set_part_swap_check(%L,%L,%L,''why'',''old'')', pg_temp.id(9), g, array[pg_temp.id(41), pg_temp.id(42)]), 'PT409', 'changed', 'an old page');
  perform pg_temp.refused(format('select public.set_part_swap_check(%L,%L,%L,''why'',%L)', pg_temp.id(9), g, array[pg_temp.id(41), pg_temp.id(44)], v), 'PT409', 'changed', 'one that is not confirmed');
  perform pg_temp.refused(format('select public.set_part_swap_check(%L,%L,%L,''why'',%L)', pg_temp.id(9), g, array[pg_temp.id(41)], v), 'PT422', 'parts', 'one part alone');
  perform pg_temp.refused(format('select public.set_part_swap_check(%L,%L,%L,''  '',%L)', pg_temp.id(9), g, array[pg_temp.id(41), pg_temp.id(42)], v), 'PT422', 'how', 'no reason');
  perform pg_temp.mark(array[41, 42]);
  perform pg_temp.is(pg_temp.fits(41), '42', 'checked'); perform pg_temp.is(pg_temp.fits(42), '41', 'both ways'); perform pg_temp.is(pg_temp.fits(43), '', 'looked at, does not fit');
  perform pg_temp.is(pg_temp.grp('checked') ->> 'how', 'Same maker drawing', 'on the checked list'); perform pg_temp.is(pg_temp.grp('checked') ->> 'checkedBy', 'cleanup-check-9@local.test', 'says who');
  perform pg_temp.refused(format('select public.set_part_swap_check(%L,%L,%L,''why'',%L)', pg_temp.id(9), g, array[pg_temp.id(41), pg_temp.id(42)], v), 'PT409', 'changed', 'someone answered first');
  -- A part that joins later isn't covered.
  update public.part_master set catalog_decision = 'confirmed' where id = pg_temp.id(44); perform pg_temp.is(pg_temp.fits(41), '42', 'the new one is not in'); perform pg_temp.is(pg_temp.grp('changed') ->> 'id', g::text, 'changed since');
  perform pg_temp.mark(array[41, 42, 43, 44]); perform pg_temp.is(pg_temp.fits(41), '42,43,44', 'checked again');
  -- Each kind of change drops that part, and changing it back doesn't bring it back.
  update public.part_master set oem_part_number = 'CLN-CHK-2X' where id = pg_temp.id(42); perform pg_temp.is(pg_temp.fits(41), '43,44', 'new number'); update public.part_master set oem_part_number = 'CLN-CHK-2' where id = pg_temp.id(42); perform pg_temp.is(pg_temp.fits(41), '43,44', 'not by itself');
  perform pg_temp.is(pg_temp.grp('changed') ->> 'id', g::text, 'back on the list'); perform pg_temp.mark(array[41, 42, 43, 44]);
  update public.part_master set manufacturer = 'Other' where id = pg_temp.id(42); perform pg_temp.is(pg_temp.fits(41), '43,44', 'new maker'); perform pg_temp.mark(array[41, 42, 43, 44]);
  update public.part_master set catalog_decision = 'pending' where id = pg_temp.id(43); perform pg_temp.is(pg_temp.fits(41), '42,44', 'not confirmed'); perform pg_temp.is(pg_temp.grp('changed') ->> 'id', g::text, 'one left: look again');
  update public.part_master set interchange_group_id = pg_temp.id(31) where id = pg_temp.id(44); perform pg_temp.is(pg_temp.fits(41), '42', 'moved to another group'); perform pg_temp.is(pg_temp.fits(44), '', 'and fits nothing there');
  update public.part_master set updated_at = now(), description = 'x', oem_part_number = oem_part_number where id = pg_temp.id(42); perform pg_temp.is(pg_temp.fits(41), '42', 'other edits leave it alone');
  -- None fit, and taking it back.
  perform public.set_part_swap_check(pg_temp.id(9), g, '{}', 'Different shapes', public.swap_group_version(g)); perform pg_temp.is(pg_temp.fits(41), '', 'none fit'); perform pg_temp.is(pg_temp.grp('checked') ->> 'id', g::text, 'but it was checked');
  perform public.set_part_swap_check(pg_temp.id(9), g, null, null, public.swap_group_version(g)); perform pg_temp.is(pg_temp.grp('check') ->> 'id', g::text, 'taken back');
  update public.part_master set catalog_decision = 'confirmed' where id = pg_temp.id(43); perform pg_temp.mark(array[41, 42, 43]);
end $$;

-- 4. What a shop sees -----------------------------------------------------------------------------
insert into partners.stock_item (id, business_id, location_id, part_master_id, name, sku, condition, price_jmd, cost_jmd, on_hand, created_by) values
  (pg_temp.id(51), pg_temp.id(10), pg_temp.id(11), pg_temp.id(41), 'Out', 'A1', 'new', 10, 5, 0, pg_temp.id(1)), (pg_temp.id(52), pg_temp.id(10), pg_temp.id(11), pg_temp.id(42), 'Swap here', 'A2', 'new', 10, 5, 3, pg_temp.id(1)),
  (pg_temp.id(53), pg_temp.id(10), pg_temp.id(12), pg_temp.id(43), 'Swap there', 'A3', 'new', 10, 5, 9, pg_temp.id(1)), (pg_temp.id(54), pg_temp.id(10), pg_temp.id(11), pg_temp.id(41), 'Used one', 'A4', 'used', 10, 5, 1, pg_temp.id(1)),
  (pg_temp.id(55), pg_temp.id(10), pg_temp.id(11), pg_temp.id(43), 'Swap out', 'A5', 'new', 10, 5, 0, pg_temp.id(1)), (pg_temp.id(56), pg_temp.id(10), pg_temp.id(11), null, 'Not linked', 'A6', 'new', 10, 5, 4, pg_temp.id(1)),
  (pg_temp.id(61), pg_temp.id(20), pg_temp.id(21), pg_temp.id(42), 'Theirs', 'B1', 'new', 10, 5, 8, pg_temp.id(4));
create function pg_temp.shown(p_item int, p_who int default 3) returns text language sql as $$ select coalesce(string_agg(e ->> 'name', ',' order by n), '') from jsonb_array_elements(partners.item_swaps(pg_temp.id(p_who), pg_temp.id(10), pg_temp.id(p_item)) -> 'swaps') with ordinality x(e, n) $$;
do $$
declare v jsonb;
begin
  perform pg_temp.is(pg_temp.shown(51), 'Swap here,Used one,Swap there,Swap out', 'free here, free there, then out');
  v := partners.item_swaps(pg_temp.id(1), pg_temp.id(10), pg_temp.id(51)); perform pg_temp.is(v::text like '%"cost"%', false, 'never the cost'); perform pg_temp.is(v::text like '%Theirs%', false, 'never another business');
  perform pg_temp.is(pg_temp.shown(56), '', 'not linked: nothing'); perform pg_temp.is(partners.get_item(pg_temp.id(3), pg_temp.id(10), pg_temp.id(51)) ->> 'othersFit', '3', 'says how many are free'); perform pg_temp.is(partners.get_item(pg_temp.id(3), pg_temp.id(10), pg_temp.id(52)) ? 'othersFit', false, 'only when out');
  insert into partners.hold (id, business_id, location_id, stock_item_id, qty, price_jmd, customer_name, customer_phone, until, created_by) values (pg_temp.id(71), pg_temp.id(10), pg_temp.id(11), pg_temp.id(52), 3, 10, 'Someone', '876-555-0111', now() + interval '1 day', pg_temp.id(1));
  insert into partners.hold_ask (id, business_id, location_id, stock_item_id, user_id, qty, customer_name, customer_phone, come_on, answer_by) values (pg_temp.id(72), pg_temp.id(10), pg_temp.id(11), pg_temp.id(52), pg_temp.id(1), 1, 'Someone', '8765550111', current_date, now() + interval '20 minutes');
  perform pg_temp.is(pg_temp.shown(51), 'Used one,Swap there,Swap here,Swap out', 'held is not free'); perform pg_temp.is(partners.get_item(pg_temp.id(3), pg_temp.id(10), pg_temp.id(52)) ->> 'othersFit', '2', 'all held counts as out');
  update partners.stock_item set on_hand = 0, archived_at = now() where id = pg_temp.id(54); perform pg_temp.is(pg_temp.shown(51), 'Swap there,Swap here,Swap out', 'archived is left out'); update partners.stock_item set on_hand = 1, archived_at = null where id = pg_temp.id(54);
  update partners.stock_item set on_hand = 0 where id = pg_temp.id(53); update partners.location set status = 'closed' where id = pg_temp.id(12); perform pg_temp.is(pg_temp.shown(51), 'Used one,Swap here,Swap out', 'closed shop is left out'); update partners.location set status = 'open' where id = pg_temp.id(12); update partners.stock_item set on_hand = 9 where id = pg_temp.id(53);
  perform pg_temp.refused(format('select partners.item_swaps(%L,%L,%L)', pg_temp.id(4), pg_temp.id(10), pg_temp.id(51)), 'PT404', null, 'not a member'); perform pg_temp.refused(format('select partners.item_swaps(%L,%L,%L)', pg_temp.id(1), pg_temp.id(10), pg_temp.id(61)), 'PT404', null, 'their part in my business');
  insert into partners.stock_item (business_id, location_id, part_master_id, name, sku, on_hand, created_by) select pg_temp.id(10), pg_temp.id(12), pg_temp.id(42), 'Many', 'M' || n, 1, pg_temp.id(1) from generate_series(1, 12) n;
  perform pg_temp.is(jsonb_array_length(partners.item_swaps(pg_temp.id(1), pg_temp.id(10), pg_temp.id(51)) -> 'swaps'), 10, '10 at most');
end $$;

-- 5. One of everything in the old store ------------------------------------------------------------
do $$
declare b uuid; l uuid; i uuid; o uuid; c uuid; s uuid; m uuid; p uuid; u uuid; k int;
begin
  for k in 1..2 loop
    b := pg_temp.id(k * 10); l := pg_temp.id(k * 10 + 1); i := pg_temp.id(case k when 1 then 52 else 61 end); o := pg_temp.id(case k when 1 then 1 else 4 end);
    insert into partners.business_section (business_id, section, is_on, created_by, approved_at) values (b, 'auto_parts', true, o, now());
    insert into partners.supplier (id, business_id, name, phone, created_by) values (pg_temp.id(200 + k), b, 'Supplier', '876-555-0122', o); update partners.stock_item set supplier_id = pg_temp.id(200 + k) where id = i;
    insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, status, created_by) values (b, l, 'x.csv', repeat('f', 20) || k, 'loaded', o) returning id into u;
    insert into partners.upload_row (batch_id, row_no, raw, stock_item_id) values (u, 1, '{}', i);
    insert into partners.stock_count (business_id, location_id, status, started_by, ended_by, ended_at) values (b, l, 'thrown_away', o, o, now()) returning id into c; insert into partners.stock_count_line (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by) values (c, i, l, b, 1, 1, 0, o);
    insert into partners.sale (business_id, location_id, created_by, request_key) values (b, l, o, 'clean-sale-' || k) returning id into s;
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, qty_change, supplier_id, upload_batch_id, count_id, created_by) values (b, l, i, 'received', 5, pg_temp.id(200 + k), u, null, o);
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, qty_change, unit_price_jmd, sale_id, created_by) values (b, l, i, 'sold', -1, 10, s, o) returning id into m;
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, qty_change, returns_move_id, created_by) values (b, l, i, 'returned', 1, m, o) returning id into m;
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, qty_change, undoes_move_id, created_by) values (b, l, i, 'undo', -1, m, o);
    insert into partners.price_change (business_id, how, by_percent, round_to, parts, created_by) values (b, 'raise', 5, 10, 1, o) returning id into p;
    insert into partners.price_change (business_id, how, parts, undoes_id, created_by, created_at) values (b, 'undo', 1, p, o, now() + interval '1 minute');
    insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, change_id, created_by) select b, l, i, 10, 11, 'bulk', p, o;
    insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, created_at, stored_at) values (pg_temp.id(300 + k), b, 'partner-parts/' || b || '/' || pg_temp.id(300 + k) || '.jpg', 'partner-parts/' || b || '/' || pg_temp.id(300 + k) || '-s.jpg', 9, 9, 9, 'clean-photo', 'x', o, now() - interval '3 days', now());
    insert into partners.item_photo (stock_item_id, photo_id, business_id, place) values (i, pg_temp.id(300 + k), b, 1);
    insert into partners.shop_photo (location_id, photo_id, business_id) values (l, pg_temp.id(300 + k), b); insert into partners.plug_week values (l, b, partners.week_start(now(), b), 'look', 3);
    insert into partners.reorder_seen (stock_item_id, state) values (i, 'low'); insert into partners.invite (business_id, email, role, token_hash, created_by, revoked_at) values (b, 'gone@local.test', 'staff', 'clean-h' || k, o, now());
    insert into partners.morning_email (business_id, member_id, day, new_items) values (b, pg_temp.id(case k when 1 then 101 else 104 end), current_date, 1);
    insert into partners.late_sale (business_id, location_id, lines, sold_at, created_by, request_key, status) values (b, l, '[]', now(), o, 'clean-late', 'waiting');
    insert into partners.admin_action (actor_id, action, business_id, stock_item_id, reason) values (pg_temp.id(9), 'suspend', b, i, 'Private words');
    insert into partners.shop_service (location_id, business_id, service, is_on, mode, car_jmd, parts) values (l, b, 'battery', true, 'set', 5, 'none');
    -- One order a customer can still see, and one whose person is gone.
    insert into partners.job_order (business_id, location_id, code, shop_name, country, user_id, state, car_make, car_model, car_size, car_key, come_at, answer_by, ended_at, details_erased_at) select b, l, '10000' || n, 'Old Store', 'JM', case n when 1 then pg_temp.id(5) end, 'no_answer', 'Toyota', 'Axio', 'car', 'gone:' || n, now(), now(), now(), now() from generate_series(1, 2) n;
  end loop;
  -- One number both asked for, one only the old store did.
  insert into public.shop_part_request (id, part_name, maker, part_number, number_norm) values (pg_temp.id(401), 'Both', 'CLNM', 'CLN777', 'CLN777'), (pg_temp.id(402), 'Only', 'CLNM', 'CLN778', 'CLN778');
  insert into partners.part_request (stock_item_id, business_id, request_id, part_name, created_by) values (pg_temp.id(56), pg_temp.id(10), pg_temp.id(402), 'Only', pg_temp.id(1)), (pg_temp.id(55), pg_temp.id(10), pg_temp.id(401), 'Both', pg_temp.id(1)), (pg_temp.id(61), pg_temp.id(20), pg_temp.id(401), 'Both', pg_temp.id(4));
  if exists (select 1 from jsonb_each_text(pg_temp.rows_of(pg_temp.id(10))) e where e.value = '0' and e.key <> 'cleanup_notice') then raise exception 'the setup misses a table: %', pg_temp.rows_of(pg_temp.id(10)); end if;
end $$;

-- 6. Nobody else can delete history, and nothing goes too early -------------------------------------
create temp table before_it as select pg_temp.everything_but(pg_temp.id(10)) as print;
create function pg_temp.closed(p_ago interval) returns void language sql as $$ update partners.business set status = 'closed', closed_at = now() - p_ago where id = pg_temp.id(10) $$;
create function pg_temp.told(p_ago interval) returns void language sql as $$ update partners.cleanup_notice set sent_at = now() - p_ago, gave_up_at = null where business_id = pg_temp.id(10) $$;
do $$
declare v jsonb; t text; b uuid := pg_temp.id(10);
begin
  foreach t in array array['stock_move', 'sale', 'price_change', 'price_log', 'admin_action'] loop
    perform pg_temp.refused(format('delete from partners.%I where business_id = %L', t, b), 'PT409', null, t || ' of an open store'); perform pg_temp.refused(format('truncate partners.%I cascade', t), 'PT409', null, t || ' truncate');
  end loop;
  perform pg_temp.refused(format('update partners.business set cleanup_started_at = now() where id = %L', b), '23514', null, 'an open store can not be marked');
  -- However old, only a closed one.
  update partners.business set created_at = now() - interval '5 years', status = 'suspended', status_reason = 'x' where id = b; v := partners.clean_old_businesses(); perform pg_temp.is((select cleanup_started_at from partners.business where id = b), null, 'suspended stays');
  perform pg_temp.closed('10 months'); perform partners.clean_old_businesses(); perform pg_temp.is((select count(*) from partners.cleanup_notice where business_id = b), 0::bigint, '10 months: quiet');
  perform pg_temp.closed('11 months 5 days'); perform partners.clean_old_businesses(); perform partners.clean_old_businesses(); perform pg_temp.is((select count(*) from partners.cleanup_notice where business_id = b), 2::bigint, 'one for each owner, once');
  foreach t in array array['stock_move', 'sale'] loop perform pg_temp.refused(format('delete from partners.%I where business_id = %L', t, b), 'PT409', null, t || ' of a closed store, before it starts'); end loop;
  -- Taking them: once, with the right days, and never at night.
  perform pg_temp.is((select bool_and(next_try_at >= now() and next_try_at <= greatest(now(), date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '14 hours')) from partners.cleanup_notice where business_id = b), true, 'from 9 in the morning');
  update partners.cleanup_notice set next_try_at = now() where business_id = b;
  v := (select jsonb_agg(e) from jsonb_array_elements(partners.take_closing_notices(100)) e where e ->> 'business' = 'Old Store'); perform pg_temp.is(jsonb_array_length(v), 2, 'both taken');
  perform pg_temp.is((v -> 0 ->> 'deletesOn')::date >= ((now() + interval '30 days') at time zone 'America/Jamaica')::date, true, 'never less than 30 days');
  perform pg_temp.is((select count(*) from jsonb_array_elements(partners.take_closing_notices(100)) e where e ->> 'business' = 'Old Store'), 0::bigint, 'not taken twice');
  perform partners.finish_closing_notice((v -> 0 ->> 'id')::uuid, true); perform partners.finish_closing_notice((v -> 0 ->> 'id')::uuid, false); perform pg_temp.is((select sent_at is not null and gave_up_at is null from partners.cleanup_notice where id = (v -> 0 ->> 'id')::uuid), true, 'sent stays sent');
  perform pg_temp.is((select next_try_at < now() + interval '23 hours 1 minute' from partners.cleanup_notice where id = (v -> 1 ->> 'id')::uuid), true, 'the next try is inside the 24 hours');
  -- Failing five times counts as told; an answer that never came too.
  for k in 1..4 loop perform partners.finish_closing_notice((v -> 1 ->> 'id')::uuid, false); update partners.cleanup_notice set next_try_at = now() where id = (v -> 1 ->> 'id')::uuid; perform partners.take_closing_notices(100); end loop;
  perform pg_temp.is((select tries || ':' || (gave_up_at is null) from partners.cleanup_notice where id = (v -> 1 ->> 'id')::uuid), '5:true', 'the fifth try is out'); update partners.cleanup_notice set next_try_at = now() where id = (v -> 1 ->> 'id')::uuid; perform partners.take_closing_notices(100);
  perform pg_temp.is((select tries || ':' || (gave_up_at is not null) from partners.cleanup_notice where id = (v -> 1 ->> 'id')::uuid), '5:true', 'then it stops');
  -- 12 months, but told only 10 days ago.
  perform pg_temp.closed('12 months 1 day'); perform pg_temp.told('10 days'); perform partners.clean_old_businesses(); perform pg_temp.is((select cleanup_started_at from partners.business where id = b), null, 'told too recently');
  perform pg_temp.is((partners.admin_business(pg_temp.id(9), b) -> 'cleanup' ->> 'deletesOn')::timestamptz, now() + interval '20 days', 'Roam sees the real day');
  -- Reopened: the clock and the emails go.
  perform partners.admin_set_status(pg_temp.id(9), b, 'reopen', 'They asked', 'clean-reopen-1'); perform pg_temp.is((select count(*) from partners.cleanup_notice where business_id = b), 0::bigint, 'reopened: notices gone');
  perform pg_temp.closed('1 day'); perform partners.clean_old_businesses(); perform pg_temp.is((select count(*) from partners.cleanup_notice where business_id = b), 0::bigint, 'a new year');
  perform pg_temp.is((select string_agg(e.key, ',') from jsonb_each(pg_temp.everything_but(b)) e, before_it p where e.value <> p.print -> e.key), null, 'nobody else changed');
end $$;

-- 7. It goes, a bite at a time ----------------------------------------------------------------------
do $$
declare v jsonb; b uuid := pg_temp.id(10); n int; k int := 0; t text;
begin
  perform pg_temp.closed('12 months 1 day'); perform partners.clean_old_businesses(); perform pg_temp.told('31 days');
  v := partners.clean_old_businesses(7); perform pg_temp.is(v ->> 'started', '1', 'it starts'); perform pg_temp.is((v ->> 'deletedRows')::int <= 7, true, 'a small bite');
  perform pg_temp.refused(format('select partners.admin_set_status(%L,%L,''reopen'',''x'',''clean-reopen-2'')', pg_temp.id(9), b), 'PT409', 'deleted', 'too late to reopen');
  foreach t in array array['stock_move', 'sale', 'price_change', 'price_log'] loop perform pg_temp.refused(format('update partners.%I set created_at = now() where business_id = %L', t, b), 'PT409', null, t || ' can still not be changed'); end loop;
  perform pg_temp.refused(format('update partners.admin_action set action = ''approve'' where business_id = %L', b), 'PT409', null, 'what Roam did stays'); perform pg_temp.refused(format('delete from partners.admin_action where business_id = %L', b), 'PT409', null, 'and is not deleted');
  perform pg_temp.refused(format('delete from partners.stock_move where business_id = %L', pg_temp.id(20)), 'PT409', null, 'the store next door');
  loop v := partners.clean_old_businesses(7); k := k + 1; exit when (v ->> 'deletedRows')::int < 7 or k > 50; end loop;
  perform pg_temp.is((select cleaned_at from partners.business where id = b), null, 'waits for the photo'); perform pg_temp.is(pg_temp.rows_of(b) ->> 'photo', '1', 'the photo row is still there');
  perform pg_temp.is((select count(*) from jsonb_array_elements(partners.take_unused_photos(100)) e where e ->> 'id' = pg_temp.id(301)::text), 1::bigint, 'the photo clean-up takes it'); perform partners.drop_photos(array[pg_temp.id(301)]);
  update partners.business set cleanup_started_at = now() - interval '8 days' where id = b; perform pg_temp.is(partners.admin_business(pg_temp.id(9), b) -> 'cleanup' ->> 'stuck', 'true', 'stuck is seen');
  v := partners.clean_old_businesses(); perform pg_temp.is(v ->> 'finished', '1', 'finished'); v := partners.clean_old_businesses(); perform pg_temp.is(v ->> 'finished', '0', 'running again does nothing');
  select string_agg(e.key, ',') into t from jsonb_each_text(pg_temp.rows_of(b)) e where e.value <> '0'; perform pg_temp.is(t, 'admin_action', 'every table is empty for it');
  select concat_ws('|', name, phone, email, status, status_reason, created_by, closed_by, approved_by, parish) into t from partners.business where id = b; perform pg_temp.is(t, 'Deleted business|closed|Kingston', 'one line, nobody''s name');
  perform pg_temp.is((select count(*) from partners.admin_action where business_id = b and (reason <> 'Removed' or stock_item_id is not null)), 0::bigint, 'Roam''s words are gone'); perform pg_temp.is((select count(*) from partners.admin_action where business_id = b) >= 2, true, 'Roam''s actions stay');
  perform pg_temp.is((select count(*) from public.shop_part_request where id = pg_temp.id(402)), 0::bigint, 'only they asked: gone'); perform pg_temp.is((select count(*) from public.shop_part_request where id = pg_temp.id(401)), 1::bigint, 'someone else asks: stays');
  perform pg_temp.is((select string_agg(e.key, ',') from jsonb_each(pg_temp.everything_but(b)) e, before_it p where e.value <> p.print -> e.key), null, 'not one row of anyone else changed'); perform pg_temp.is((select count(*) from auth.users where id in (pg_temp.id(1), pg_temp.id(2), pg_temp.id(3))), 3::bigint, 'sign-ins stay');
  v := partners.admin_business(pg_temp.id(9), b); perform pg_temp.is(v -> 'cleanup' ->> 'deletedAt' is not null and v -> 'cleanup' ->> 'stuck' = 'false', true, 'Roam sees deleted');
  perform pg_temp.refused(format('select partners.admin_set_status(%L,%L,''reopen'',''x'',''clean-reopen-3'')', pg_temp.id(9), b), 'PT409', 'deleted', 'gone is gone');
  -- Nobody left to tell: no email, straight at 12 months.
  update partners.business set status = 'closed', closed_at = now() - interval '12 months 1 day' where id = pg_temp.id(20); delete from partners.member where business_id = pg_temp.id(20);
  v := partners.clean_old_businesses(); perform pg_temp.is(v ->> 'started', '1', 'no owner left');
end $$;
rollback;
\echo 'partners_cleanup_checks: all passed'
