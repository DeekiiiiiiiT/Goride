-- Roam Plug Partners: hold a part for a customer.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.14, rules P1-54 to P1-67.
-- Everything new is extra, so the live app and server keep working until theirs are out.
-- Undo: put the replaced functions back (their earlier text is in 20261222150509 (record_sale, counts_json), 20261222234943 (transfer,
-- archive_item, item_json) and 20261223004755 (count_parts, home_tiles, close_shop, clean_up)), then drop the new functions and the table.

-- 1. The table ------------------------------------------------------------------------------------
-- Parts kept aside. The count doesn't change: free to sell = on_hand - held. A customer's name and phone are here only while it's held.
create table partners.hold (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  stock_item_id uuid not null,
  qty integer not null check (qty between 1 and 1000000),
  price_jmd numeric(12, 2) check (price_jmd >= 0),
  customer_name text check (length(btrim(customer_name)) between 1 and 80),
  customer_phone text check (length(btrim(customer_phone)) between 1 and 40),
  until timestamptz not null,
  status text not null default 'held' check (status in ('held', 'sold', 'let_go', 'ran_out')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  ended_by uuid,
  ended_at timestamptz,
  foreign key (stock_item_id, location_id, business_id) references partners.stock_item (id, location_id, business_id),
  constraint hold_customer_only_while_held check (case when status = 'held' then customer_name is not null and ended_at is null
    else customer_name is null and customer_phone is null and ended_at is not null end)
);
create index hold_item_idx on partners.hold (stock_item_id) where status = 'held';
create index hold_list_idx on partners.hold (business_id, until) where status = 'held';
create index hold_ended_idx on partners.hold (ended_at) where status <> 'held';
alter table partners.hold enable row level security;
-- Not even the server reads it directly: only the functions below.
revoke all on partners.hold from public, anon, authenticated, service_role;

-- 2. Reading --------------------------------------------------------------------------------------
-- How many of a part are held now. One that ran out stops counting at that moment.
create function partners.held_qty(p_item uuid) returns integer language sql stable set search_path = '' as $$
  select coalesce(sum(h.qty), 0)::integer from partners.hold h where h.stock_item_id = p_item and h.status = 'held' and h.until > clock_timestamp();
$$;

create function partners.hold_totals(p_business uuid, p_shop uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('held', count(*) filter (where h.until > now()), 'ranOut', count(*) filter (where h.until <= now()),
    'missing', count(*) filter (where h.until > now() and partners.held_qty(h.stock_item_id) > i.on_hand))
  from partners.hold h join partners.stock_item i on i.id = h.stock_item_id
  where h.business_id = p_business and (p_shop is null or h.location_id = p_shop) and h.status = 'held' and h.until > now() - interval '24 hours';
$$;

-- Every hold, the soonest to end first, and those that ran out in the last 24 hours.
create function partners.list_holds(p_actor uuid, p_business uuid, p_shop uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return jsonb_build_object('holds', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'itemId', i.id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
      'shopId', h.location_id, 'qty', h.qty, 'price', h.price_jmd, 'customer', h.customer_name, 'phone', h.customer_phone, 'until', h.until, 'ranOut', h.until <= now(),
      'at', h.created_at, 'who', partners.person_name(h.created_by), 'onHand', i.on_hand, 'held', partners.held_qty(i.id)) order by h.until, h.created_at, h.id), '[]')
    from partners.hold h join partners.stock_item i on i.id = h.stock_item_id
    where h.business_id = p_business and (p_shop is null or h.location_id = p_shop) and (p_item is null or h.stock_item_id = p_item)
      and h.status = 'held' and h.until > now() - interval '24 hours'));
end $$;

-- 3. Hold, change, let go -------------------------------------------------------------------------
-- p_hold null = a new one. d: { itemId, qty, name, phone, hours or day }; when changing, only what's in d changes.
-- The answer is kept with the request, so it never holds the customer.
create function partners.save_hold(p_actor uuid, p_business uuid, p_hold uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item; h partners.hold; v_item uuid; v_until timestamptz; v_qty integer; v_own integer; v_free integer; v_today date := (now() at time zone 'America/Jamaica')::date; v_day date := (d ->> 'day')::date;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'save_hold');
  if v is not null then return v; end if;
  if p_hold is null then v_item := (d ->> 'itemId')::uuid;
  else select x.stock_item_id into v_item from partners.hold x where x.id = p_hold and x.business_id = p_business; end if;
  if p_hold is not null and v_item is null then perform partners.fail('404', 'not_found', 'We couldn''t find that hold.'); end if;
  perform partners.need_open_location(p_business, x.location_id) from partners.stock_item x where x.id = v_item and x.business_id = p_business;
  i := partners.lock_item(p_business, v_item);
  if p_hold is not null then
    select * into h from partners.hold x where x.id = p_hold for update;
    if h.status <> 'held' or h.until <= clock_timestamp() - interval '24 hours' then perform partners.fail('409', 'hold_ended', 'This hold has ended.', jsonb_build_object('holdId', h.id)); end if;
  elsif (select count(*) from partners.hold x where x.business_id = p_business and x.status = 'held' and x.until > now()) >= 500 then
    perform partners.fail('409', 'too_many_holds', '500 holds at a time. Let some go first.');
  end if;
  v_qty := coalesce((d ->> 'qty')::integer, h.qty);
  perform partners.need_qty(v_qty);
  if v_day is not null and v_day not between v_today and v_today + 30 then perform partners.fail('422', 'until', 'Pick a day from today to 30 days away.'); end if;
  v_until := case when v_day is not null then (v_day + 1)::timestamp at time zone 'America/Jamaica'
    when d ? 'hours' then clock_timestamp() + make_interval(hours => (d ->> 'hours')::integer) else h.until end;
  if v_until is null then perform partners.fail('422', 'until', 'Pick until when.'); end if;
  if p_hold is null and nullif(btrim(d ->> 'name'), '') is null then perform partners.fail('422', 'name', 'Enter the customer''s name.'); end if;
  -- Only free parts can be held. One that isn't growing stays as it is, even when a count came up short.
  v_own := case when h.until > clock_timestamp() then h.qty else 0 end;
  v_free := greatest(0, i.on_hand - (partners.held_qty(i.id) - v_own));
  if v_until > clock_timestamp() and v_qty > v_own and v_qty > v_free then
    perform partners.fail('409', 'not_free', case when v_free = 0 then 'None are free to hold.' else format('Only %s free to hold.', v_free) end,
      jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'free', v_free));
  end if;
  if p_hold is null then
    insert into partners.hold (business_id, location_id, stock_item_id, qty, price_jmd, customer_name, customer_phone, until, created_by)
      values (p_business, i.location_id, i.id, v_qty, i.price_jmd, btrim(d ->> 'name'), nullif(btrim(d ->> 'phone'), ''), v_until, p_actor) returning * into h;
  else
    update partners.hold x set qty = v_qty, until = v_until, customer_name = coalesce(nullif(btrim(d ->> 'name'), ''), x.customer_name),
      customer_phone = case when d ? 'phone' then nullif(btrim(d ->> 'phone'), '') else x.customer_phone end, changed_at = clock_timestamp() where x.id = h.id;
  end if;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('holdId', h.id));
end $$;

create function partners.let_go_hold(p_actor uuid, p_business uuid, p_hold uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; h partners.hold;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'let_go_hold');
  if v is not null then return v; end if;
  select * into h from partners.hold x where x.id = p_hold and x.business_id = p_business;
  if h.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that hold.'); end if;
  -- The part first, then its hold, as everywhere else.
  perform 1 from partners.stock_item i where i.id = h.stock_item_id for update;
  select * into h from partners.hold x where x.id = p_hold for update;
  if h.id is null or h.status <> 'held' then perform partners.fail('409', 'hold_ended', 'This hold has ended.', jsonb_build_object('holdId', p_hold)); end if;
  update partners.hold set status = 'let_go', customer_name = null, customer_phone = null, ended_by = p_actor, ended_at = clock_timestamp() where id = h.id;
  return partners.finish_request(p_actor, p_key, partners.counts_json(h.stock_item_id) || jsonb_build_object('holdId', h.id));
end $$;

-- 4. Functions that now know about holds ----------------------------------------------------------
-- Selling and moving to another shop can't take held parts. A count is never refused: it says what's really there.
create or replace function partners.record_sale(p_actor uuid, p_business uuid, p_location uuid, p_lines jsonb, p_note text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l record; i partners.stock_item; m partners.stock_move; v_sale uuid; v_short jsonb := '[]'; v_total numeric := 0; v_items jsonb := '[]'; v_n int; h partners.hold; v_held integer; v_own integer; v_free integer;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'sale');
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, p_location);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then perform partners.fail('422', 'lines', 'Add a part first.'); end if;
  v_n := jsonb_array_length(p_lines);
  if v_n = 0 then perform partners.fail('422', 'lines', 'Add a part first.'); end if;
  if v_n > 50 then perform partners.fail('422', 'lines', 'A sale can have 50 parts at most.'); end if;
  if (select count(distinct x ->> 'itemId') from jsonb_array_elements(p_lines) x) <> v_n then
    perform partners.fail('422', 'lines', 'The same part is in the list twice.');
  end if;
  -- Lock and check every line first, in id order.
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty, (x ->> 'price')::numeric as price, nullif(x ->> 'holdId', '')::uuid as hold
           from jsonb_array_elements(p_lines) x order by 1 loop
    perform partners.need_qty(l.qty);
    i := partners.lock_item(p_business, l.item);
    if i.location_id <> p_location then perform partners.fail('422', 'other_shop', format('%s is in another shop.', i.name), jsonb_build_object('itemId', i.id)); end if;
    if l.price < 0 then perform partners.fail('422', 'price', 'The price can''t be below 0.', jsonb_build_object('itemId', i.id)); end if;
    -- A sale from a hold may take what that hold keeps. Everything else must be free.
    h := null;
    if l.hold is not null then
      select * into h from partners.hold x where x.id = l.hold and x.business_id = p_business and x.stock_item_id = i.id for update;
      if h.id is null or h.status <> 'held' then perform partners.fail('409', 'hold_ended', 'This hold has ended.', jsonb_build_object('itemId', i.id, 'holdId', l.hold)); end if;
    end if;
    if coalesce(l.price, h.price_jmd, i.price_jmd) is null then perform partners.fail('422', 'price', format('Enter a price for %s.', i.name), jsonb_build_object('itemId', i.id)); end if;
    v_own := case when h.until > clock_timestamp() then h.qty else 0 end;
    v_held := partners.held_qty(i.id) - v_own;
    v_free := least(i.on_hand, greatest(0, i.on_hand - v_held - v_own) + v_own);
    if l.qty > v_free then v_short := v_short || jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'held', v_held, 'free', v_free); end if;
  end loop;
  if jsonb_array_length(v_short) > 0 then
    perform partners.fail('409', 'below_zero', case when v_n = 1 and (v_short -> 0 ->> 'free')::int < (v_short -> 0 ->> 'onHand')::int then format('%s free to sell. %s held for customers.', v_short -> 0 ->> 'free', v_short -> 0 ->> 'held')
      when v_n = 1 then format('Only %s in stock. Record the delivery first, or correct the count.', v_short -> 0 ->> 'onHand')
      else 'Some parts are short. Nothing was sold.' end, jsonb_build_object('lines', v_short));
  end if;
  insert into partners.sale (business_id, location_id, note, created_by)
    values (p_business, p_location, nullif(btrim(p_note), ''), p_actor) returning id into v_sale;
  update partners.hold set status = 'sold', customer_name = null, customer_phone = null, ended_by = p_actor, ended_at = clock_timestamp()
    where id in (select nullif(x ->> 'holdId', '')::uuid from jsonb_array_elements(p_lines) x);
  -- Moves follow the order on screen; every item is already locked.
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty, coalesce((x ->> 'price')::numeric, (select o.price_jmd from partners.hold o where o.id = nullif(x ->> 'holdId', '')::uuid)) as price
           from jsonb_array_elements(p_lines) with ordinality t(x, n) order by n loop
    select * into i from partners.stock_item where id = l.item;
    m := null;
    m.stock_item_id := i.id; m.kind := 'sold'; m.bucket := 'for_sale'; m.qty_change := -l.qty; m.sale_id := v_sale;
    m.unit_price_jmd := round(coalesce(l.price, i.price_jmd), 2); m.unit_cost_jmd := i.cost_jmd; m.created_by := p_actor;
    m := partners.post_move(m);
    v_total := v_total + l.qty * m.unit_price_jmd;
    v_items := v_items || (partners.counts_json(i.id) || jsonb_build_object('moveId', m.id));
  end loop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('saleId', v_sale, 'total', v_total, 'items', v_items));
end $$;

create or replace function partners.transfer(p_actor uuid, p_business uuid, p_item uuid, p_to_location uuid, p_qty integer, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; f partners.stock_item; t partners.stock_item; m partners.stock_move; v_target uuid; v_pair uuid := gen_random_uuid(); v_l uuid; v_id uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'transfer');
  if v is not null then return v; end if;
  perform partners.need_qty(p_qty);
  select * into f from partners.stock_item where id = p_item and business_id = p_business;
  if f.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  if p_to_location is null or f.location_id = p_to_location then perform partners.fail('422', 'same_shop', 'Pick a different shop.'); end if;
  for v_l in select x from unnest(array[f.location_id, p_to_location]) x order by x loop
    perform partners.need_open_location(p_business, v_l);
  end loop;
  perform partners.lock_new_items(p_to_location);
  -- The same part there: same SKU first, then the same catalogue part; always the same condition.
  select i.id into v_target from partners.stock_item i
    where i.location_id = p_to_location and i.condition = f.condition
      and (upper(i.sku) = upper(f.sku) or i.part_master_id = f.part_master_id)
    order by (upper(i.sku) = upper(f.sku)) desc, i.archived_at is not null, i.created_at, i.id limit 1;
  if v_target is null then
    insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, condition, part_type,
      price_jmd, cost_jmd, sku, barcode, low_stock_at, supplier_id, created_by)
    values (p_business, p_to_location, f.part_master_id, f.name, f.brand, f.part_number, f.condition, f.part_type,
      f.price_jmd, f.cost_jmd,
      case when exists (select 1 from partners.stock_item x where x.location_id = p_to_location and upper(x.sku) = upper(f.sku))
        then partners.new_sku(p_to_location) else f.sku end,
      case when exists (select 1 from partners.stock_item x where x.location_id = p_to_location and x.barcode = f.barcode)
        then null else f.barcode end,
      f.low_stock_at, f.supplier_id, p_actor)
    returning id into v_target;
  end if;
  for v_id in select x from unnest(array[f.id, v_target]) x order by x loop
    perform 1 from partners.stock_item where id = v_id for update;
  end loop;
  f := partners.lock_item(p_business, f.id);
  if p_qty <= f.on_hand and p_qty > f.on_hand - partners.held_qty(f.id) then
    perform partners.fail('409', 'held', format('%s free to move. %s held for customers.', greatest(0, f.on_hand - partners.held_qty(f.id)), partners.held_qty(f.id)),
      jsonb_build_object('itemId', f.id, 'onHand', f.on_hand, 'held', partners.held_qty(f.id)));
  end if;
  update partners.stock_item set archived_at = null where id = v_target and archived_at is not null;
  m.stock_item_id := f.id; m.kind := 'transfer_out'; m.bucket := 'for_sale'; m.qty_change := -p_qty; m.pair_id := v_pair;
  m.unit_cost_jmd := f.cost_jmd; m.created_by := p_actor;
  perform partners.post_move(m);
  m.stock_item_id := v_target; m.kind := 'transfer_in'; m.qty_change := p_qty;
  perform partners.post_move(m);
  return partners.finish_request(p_actor, p_key,
    jsonb_build_object('from', partners.counts_json(f.id), 'to', partners.counts_json(v_target), 'pairId', v_pair));
end $$;

create or replace function partners.archive_item(p_actor uuid, p_business uuid, p_item uuid, p_archive boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, case when p_archive then 'archive_item' else 'restore_item' end);
  if v is not null then return v; end if;
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  perform partners.need_open_location(p_business, i.location_id);
  select * into i from partners.stock_item x where x.id = p_item for update;
  if p_archive and (i.on_hand > 0 or i.faulty_on_hand > 0) then
    perform partners.fail('409', 'has_stock', 'Sell, correct or move the stock first.', jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand));
  end if;
  if p_archive and partners.held_qty(i.id) > 0 then perform partners.fail('409', 'has_holds', 'This part is on hold for a customer. Let it go first.', jsonb_build_object('itemId', i.id)); end if;
  update partners.stock_item set archived_at = case when p_archive then coalesce(archived_at, now()) end,
    ordered_qty = case when not p_archive then ordered_qty end, ordered_at = case when not p_archive then ordered_at end where id = i.id;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('archived', p_archive));
end $$;

create or replace function partners.item_json(i partners.stock_item, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'shopId', i.location_id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
    'condition', i.condition, 'partType', i.part_type, 'price', i.price_jmd, 'shelfSpot', i.shelf_spot, 'sku', i.sku, 'barcode', i.barcode,
    'lowStockAt', i.low_stock_at, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand, 'held', partners.held_qty(i.id), 'linked', i.part_master_id is not null,
    'archived', i.archived_at is not null, 'updatedAt', i.updated_at,
    'supplier', (select jsonb_build_object('id', s.id, 'name', s.name) from partners.supplier s where s.id = i.supplier_id), 'reorder', not i.reorder_off,
    'ordered', case when i.ordered_qty is not null then jsonb_build_object('qty', i.ordered_qty, 'at', i.ordered_at) end)
    || case when p_cost then jsonb_build_object('cost', i.cost_jmd) else '{}' end;
$$;

create or replace function partners.counts_json(p_item uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand, 'held', partners.held_qty(i.id))
  from partners.stock_item i where i.id = p_item;
$$;

create or replace function partners.count_parts(p_actor uuid, p_business uuid, p_count uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c partners.stock_count; v_rows jsonb; v_n bigint; v_left bigint; v_after int := coalesce((f ->> 'after')::int, 0);
  v_shelf text := case when coalesce((f ->> 'noShelf')::boolean, false) then '' when f ? 'shelf' then partners.shelf_key(f ->> 'shelf') end;
begin
  perform partners.read_role(p_actor, p_business);
  select * into c from partners.stock_count x where x.id = p_count and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that count.'); end if;
  with hit as (
    select i.id, i.name, i.brand, i.part_number, i.faulty_on_hand, i.shelf_spot, l.qty, l.counted_by, l.counted_at,
      row_number() over (order by l.qty is not null, l.counted_at, lower(i.name), i.id) as n
    from partners.stock_item i left join partners.stock_count_line l on l.count_id = c.id and l.stock_item_id = i.id
    where i.location_id = c.location_id and i.business_id = p_business and i.archived_at is null
      and (v_shelf is null or partners.shelf_key(i.shelf_spot) = v_shelf) and (f ->> 'item' is null or i.id = (f ->> 'item')::uuid)
      and (not coalesce((f ->> 'left')::boolean, false) or l.qty is null))
  select coalesce(jsonb_agg(jsonb_build_object('itemId', h.id, 'name', h.name, 'brand', h.brand, 'partNumber', h.part_number, 'faulty', h.faulty_on_hand, 'held', partners.held_qty(h.id),
      'shelf', nullif(btrim(h.shelf_spot), ''), 'qty', h.qty, 'by', case when h.qty is not null then partners.person_name(h.counted_by) end, 'at', h.counted_at) order by h.n)
      filter (where h.n > v_after and h.n <= v_after + 100), '[]'), count(*), count(*) filter (where h.qty is null)
    into v_rows, v_n, v_left from hit h;
  return jsonb_build_object('status', c.status, 'items', v_rows, 'parts', v_n, 'left', v_left, 'next', case when v_n > v_after + 100 then v_after + 100 end);
end $$;

create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop), 'holds', partners.hold_totals(p_business, p_shop));
end $$;

create or replace function partners.close_shop(p_actor uuid, p_business uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'close_shop');
  if v is not null then return v; end if;
  -- Waits for any stock change in this shop, then the table's own rule refuses if stock is left.
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
  update partners.location set status = 'closed' where id = p_shop;
  update partners.stock_count set status = 'thrown_away', ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'counting';
  update partners.hold set status = 'let_go', customer_name = null, customer_phone = null, ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'held';
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

create or replace function partners.clean_up() returns void language sql security definer set search_path = '' as $$
  delete from partners.request_log where created_at < now() - interval '7 days';
  delete from partners.rate_count where window_start < now() - interval '2 days';
  delete from partners.morning_email where created_at < now() - interval '30 days';
  -- Files that were checked but never loaded.
  delete from partners.upload_row r using partners.upload_batch b
    where b.id = r.batch_id and b.status in ('receiving', 'checked') and b.updated_at < now() - interval '7 days';
  update partners.upload_batch set status = 'failed' where status in ('receiving', 'checked') and updated_at < now() - interval '7 days';
  -- The numbers of a count that was thrown away.
  delete from partners.stock_count_line l using partners.stock_count c where c.id = l.count_id and c.status = 'thrown_away' and c.ended_at < now() - interval '30 days';
  -- A customer's name and phone go once their hold is over; what was held stays 90 days.
  update partners.hold h set status = 'ran_out', customer_name = null, customer_phone = null, ended_at = now()
    where h.status = 'held' and (h.until < now() - interval '24 hours' or exists (select 1 from partners.business b where b.id = h.business_id and b.status = 'closed'));
  delete from partners.hold where status <> 'held' and ended_at < now() - interval '90 days';
$$;

-- 5. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.held_qty(uuid), partners.hold_totals(uuid, uuid), partners.list_holds(uuid, uuid, uuid, uuid),
  partners.save_hold(uuid, uuid, uuid, jsonb, text), partners.let_go_hold(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function partners.list_holds(uuid, uuid, uuid, uuid), partners.save_hold(uuid, uuid, uuid, jsonb, text), partners.let_go_hold(uuid, uuid, uuid, text) to service_role;
notify pgrst, 'reload schema';
