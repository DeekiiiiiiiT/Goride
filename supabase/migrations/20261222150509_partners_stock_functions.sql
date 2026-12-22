-- Roam Plug Partners, slice 1: every way a count can change. Plan §5 and §8.
-- Each function is one transaction: it checks the person, the business and the shop, locks the items
-- (always in id order, so two people can't block each other), then writes the moves and the counts together.
-- Refusals use SQLSTATE PTxxx (the HTTP status) with { code, ... } in DETAIL. Cost is never in an answer.
-- Undo: drop the functions below; no data is changed by this file.

-- Helpers -------------------------------------------------------------------------------------
create function partners.fail(p_status text, p_code text, p_message text, p_extra jsonb default '{}'::jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'PT' || p_status, message = p_message,
    detail = (jsonb_build_object('code', p_code) || coalesce(p_extra, '{}'::jsonb))::text;
end $$;

create function partners.need_member(p_actor uuid, p_business uuid, p_min_role text, p_while_suspended boolean default false)
returns text language plpgsql set search_path = '' as $$
declare v_role text; v_status text; v_member text; v_rank jsonb := '{"staff":1,"manager":2,"owner":3}';
begin
  -- FOR SHARE: a suspension or removal waits for this change, or this change sees it.
  select b.status into v_status from partners.business b where b.id = p_business for share;
  select m.role, m.status into v_role, v_member from partners.member m
    where m.business_id = p_business and m.user_id = p_actor for share;
  if v_role is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if v_member <> 'active' then perform partners.fail('403', 'removed', 'You no longer have access to this business.'); end if;
  if v_status = 'suspended' and not p_while_suspended then perform partners.fail('423', 'suspended', 'This business is suspended. You can look, but not change anything.'); end if;
  if v_status = 'closed' then perform partners.fail('423', 'closed', 'This business is closed.'); end if;
  if (v_rank ->> v_role)::int < (v_rank ->> p_min_role)::int then
    perform partners.fail('403', 'not_allowed', case p_min_role when 'owner' then 'Only owners can do this.' else 'Only owners and managers can do this.' end);
  end if;
  return v_role;
end $$;

create function partners.need_open_location(p_business uuid, p_location uuid)
returns void language plpgsql set search_path = '' as $$
declare v_status text;
begin
  select l.status into v_status from partners.location l where l.id = p_location and l.business_id = p_business for share;
  if v_status is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  if v_status = 'closed' then perform partners.fail('409', 'location_closed', 'This shop is closed.'); end if;
end $$;

-- First call with a key: null. A repeat: the first answer (it waits if the first is still running).
-- The server sends 'key|fingerprint of what was asked': the same key with something else in it is refused, never
-- answered as if it was done.
create function partners.claim_request(p_actor uuid, p_key text, p_action text)
returns jsonb language plpgsql set search_path = '' as $$
declare r partners.request_log; v_key text := split_part(p_key, '|', 1); v_print text := split_part(p_key, '|', 2);
begin
  if p_actor is null or p_key is null or length(v_key) not between 8 and 100 then
    perform partners.fail('422', 'request_key', 'Something went wrong. Close this and try again.');
  end if;
  insert into partners.request_log (scope, request_key, action) values ('user:' || p_actor, v_key, p_action || '|' || v_print)
    on conflict do nothing;
  if found then return null; end if;
  select * into r from partners.request_log where scope = 'user:' || p_actor and request_key = v_key;
  if split_part(r.action, '|', 1) <> p_action then
    perform partners.fail('409', 'request_key_reused', 'Something went wrong. Close this and try again.');
  end if;
  if split_part(r.action, '|', 2) <> v_print then
    perform partners.fail('409', 'request_changed', 'Your last try did save. Check it before you save again.');
  end if;
  return coalesce(r.result, '{}'::jsonb);
end $$;

create function partners.finish_request(p_actor uuid, p_key text, p_result jsonb)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update partners.request_log set result = p_result where scope = 'user:' || p_actor and request_key = split_part(p_key, '|', 1);
  return p_result;
end $$;

create function partners.need_qty(p_qty integer) returns void language plpgsql set search_path = '' as $$
begin
  if p_qty is null or p_qty not between 1 and 1000000 then
    perform partners.fail('422', 'quantity', 'Enter a quantity of 1 or more.');
  end if;
end $$;

-- Lock one item of this business; refuses archived ones.
create function partners.lock_item(p_business uuid, p_item uuid)
returns partners.stock_item language plpgsql set search_path = '' as $$
declare i partners.stock_item;
begin
  select * into i from partners.stock_item where id = p_item and business_id = p_business for update;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  if i.archived_at is not null then
    perform partners.fail('409', 'archived', 'This part is archived. Restore it first.', jsonb_build_object('itemId', i.id));
  end if;
  return i;
end $$;

-- The only place a count changes: one move plus the matching count. The caller holds the item lock.
create function partners.post_move(m partners.stock_move)
returns partners.stock_move language plpgsql set search_path = '' as $$
declare r partners.stock_move; i partners.stock_item;
begin
  select * into i from partners.stock_item where id = m.stock_item_id for update;
  if m.bucket = 'for_sale' and i.on_hand + m.qty_change < 0 then
    perform partners.fail('409', 'below_zero',
      format('Only %s in stock. Record the delivery first, or correct the count.', i.on_hand),
      jsonb_build_object('itemId', i.id, 'onHand', i.on_hand));
  elsif m.bucket = 'faulty' and i.faulty_on_hand + m.qty_change < 0 then
    perform partners.fail('409', 'below_zero_faulty', format('Only %s faulty.', i.faulty_on_hand),
      jsonb_build_object('itemId', i.id, 'faulty', i.faulty_on_hand));
  end if;
  insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, unit_price_jmd,
    unit_cost_jmd, reason, note, sale_id, pair_id, returns_move_id, undoes_move_id, upload_batch_id, created_by)
  values (i.business_id, i.location_id, i.id, m.kind, m.bucket, m.qty_change, m.unit_price_jmd,
    m.unit_cost_jmd, nullif(btrim(m.reason), ''), nullif(btrim(m.note), ''), m.sale_id, m.pair_id, m.returns_move_id,
    m.undoes_move_id, m.upload_batch_id, m.created_by)
  returning * into r;
  update partners.stock_item set
    on_hand = on_hand + case when m.bucket = 'for_sale' then m.qty_change else 0 end,
    faulty_on_hand = faulty_on_hand + case when m.bucket = 'faulty' then m.qty_change else 0 end
  where id = i.id;
  return r;
end $$;

create function partners.counts_json(p_item uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand)
  from partners.stock_item i where i.id = p_item;
$$;

create function partners.new_sku(p_location uuid) returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  loop
    v := 'P-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from partners.stock_item where location_id = p_location and upper(sku) = v);
  end loop;
  return v;
end $$;

-- One at a time per shop for anything that can add items (add, transfer in, upload).
create function partners.lock_new_items(p_location uuid) returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('partners.new_items:' || p_location::text, 0));
$$;

-- Add an item with its first count -------------------------------------------------------------
create function partners.create_item(p_actor uuid, p_business uuid, p_location uuid, p_item jsonb, p_count integer, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_id uuid; v_dup uuid; v_sku text; v_barcode text; m partners.stock_move;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'create_item');
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, p_location);
  if p_count is null or p_count not between 0 and 1000000 then
    perform partners.fail('422', 'quantity', 'Enter how many you have. 0 is fine.');
  end if;
  perform partners.lock_new_items(p_location);
  v_sku := nullif(btrim(p_item ->> 'sku'), '');
  v_barcode := nullif(btrim(p_item ->> 'barcode'), '');
  select i.id into v_dup from partners.stock_item i
    where i.location_id = p_location and (upper(i.sku) = upper(v_sku) or i.barcode = v_barcode) limit 1;
  if v_dup is not null then
    perform partners.fail('409', 'duplicate_item', 'Already in your stock.', jsonb_build_object('itemId', v_dup));
  end if;
  insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, condition, part_type,
    price_jmd, cost_jmd, shelf_spot, sku, barcode, low_stock_at, created_by)
  values (p_business, p_location, nullif(p_item ->> 'partMasterId', '')::uuid, btrim(p_item ->> 'name'),
    nullif(btrim(p_item ->> 'brand'), ''), nullif(btrim(p_item ->> 'partNumber'), ''),
    coalesce(nullif(p_item ->> 'condition', ''), 'new'), nullif(p_item ->> 'partType', ''),
    round((p_item ->> 'price')::numeric, 2), round((p_item ->> 'cost')::numeric, 2),
    nullif(btrim(p_item ->> 'shelfSpot'), ''), coalesce(v_sku, partners.new_sku(p_location)), v_barcode,
    (p_item ->> 'lowStockAt')::integer, p_actor)
  returning id into v_id;
  if p_count > 0 then
    m.stock_item_id := v_id; m.kind := 'received'; m.bucket := 'for_sale'; m.qty_change := p_count;
    m.unit_cost_jmd := round((p_item ->> 'cost')::numeric, 2); m.reason := 'First count'; m.created_by := p_actor;
    perform partners.post_move(m);
  end if;
  return partners.finish_request(p_actor, p_key, partners.counts_json(v_id));
end $$;

-- Receive, customer return, correct count ------------------------------------------------------
-- p_qty: how many came in or back; for a correction, the real count on the shelf.
create function partners.record_move(p_actor uuid, p_business uuid, p_item uuid, p_kind text, p_qty integer,
  p_key text, p_price numeric default null, p_cost numeric default null, p_reason text default null, p_note text default null,
  p_sellable boolean default true, p_returns_move uuid default null, p_expected integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_role text; i partners.stock_item; m partners.stock_move; s partners.stock_move; r partners.stock_move; v_back integer;
begin
  if p_kind is null or p_kind not in ('received', 'returned', 'correction') then
    perform partners.fail('422', 'kind', 'Something went wrong. Close this and try again.');
  end if;
  v_role := partners.need_member(p_actor, p_business, case when p_kind = 'correction' then 'manager' else 'staff' end);
  if p_cost is not null and v_role = 'staff' then
    perform partners.fail('403', 'not_allowed', 'Only owners and managers can enter a cost.');
  end if;
  v := partners.claim_request(p_actor, p_key, 'move:' || p_kind);
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, x.location_id) from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  i := partners.lock_item(p_business, p_item);
  m.stock_item_id := i.id; m.kind := p_kind; m.bucket := 'for_sale'; m.reason := p_reason; m.note := p_note; m.created_by := p_actor;
  m.unit_cost_jmd := i.cost_jmd;

  if p_kind = 'received' then
    perform partners.need_qty(p_qty);
    m.qty_change := p_qty;
    if p_cost is not null then
      if p_cost < 0 then perform partners.fail('422', 'cost', 'The cost can''t be below 0.'); end if;
      update partners.stock_item set cost_jmd = round(p_cost, 2) where id = i.id;
      m.unit_cost_jmd := round(p_cost, 2);
    end if;
  elsif p_kind = 'returned' then
    perform partners.need_qty(p_qty);
    if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Pick a reason.'); end if;
    m.qty_change := p_qty;
    m.bucket := case when coalesce(p_sellable, true) then 'for_sale' else 'faulty' end;
    m.unit_price_jmd := coalesce(round(p_price, 2), i.price_jmd);
    if p_returns_move is not null then
      select * into s from partners.stock_move where id = p_returns_move and stock_item_id = i.id and kind = 'sold';
      if s.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that sale.'); end if;
      if exists (select 1 from partners.stock_move u where u.undoes_move_id = s.id) then
        perform partners.fail('409', 'sale_undone', 'That sale was undone.');
      end if;
      select coalesce(sum(b.qty_change), 0) into v_back from partners.stock_move b
        where b.returns_move_id = s.id and not exists (select 1 from partners.stock_move u where u.undoes_move_id = b.id);
      if v_back + p_qty > -s.qty_change then
        perform partners.fail('409', 'more_than_sold', format('Only %s %s sold. %s already returned.',
          -s.qty_change, case when s.qty_change = -1 then 'was' else 'were' end, v_back || case when v_back = 1 then ' is' else ' are' end));
      end if;
      m.returns_move_id := s.id; m.unit_price_jmd := s.unit_price_jmd; m.unit_cost_jmd := s.unit_cost_jmd;
    end if;
  else
    if p_qty is null or p_qty not between 0 and 1000000 then perform partners.fail('422', 'quantity', 'Enter the real count. 0 is fine.'); end if;
    if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Pick a reason.'); end if;
    if p_expected is null or p_expected <> i.on_hand then
      perform partners.fail('409', 'stock_changed', format('Stock changed. It''s now %s. Check the shelf again.', i.on_hand),
        jsonb_build_object('itemId', i.id, 'onHand', i.on_hand));
    end if;
    m.qty_change := p_qty - i.on_hand;
    if m.qty_change = 0 then
      return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || '{"moveId":null}');
    end if;
  end if;
  r := partners.post_move(m);
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('moveId', r.id));
end $$;

-- Sell 1 to 50 parts together. p_lines: [{ itemId, qty, price? }] ------------------------------
create function partners.record_sale(p_actor uuid, p_business uuid, p_location uuid, p_lines jsonb, p_note text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l record; i partners.stock_item; m partners.stock_move; v_sale uuid; v_short jsonb := '[]'; v_total numeric := 0; v_items jsonb := '[]'; v_n int;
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
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty, (x ->> 'price')::numeric as price
           from jsonb_array_elements(p_lines) x order by 1 loop
    perform partners.need_qty(l.qty);
    i := partners.lock_item(p_business, l.item);
    if i.location_id <> p_location then perform partners.fail('422', 'other_shop', format('%s is in another shop.', i.name), jsonb_build_object('itemId', i.id)); end if;
    if coalesce(l.price, i.price_jmd) is null then perform partners.fail('422', 'price', format('Enter a price for %s.', i.name), jsonb_build_object('itemId', i.id)); end if;
    if l.price < 0 then perform partners.fail('422', 'price', 'The price can''t be below 0.', jsonb_build_object('itemId', i.id)); end if;
    if l.qty > i.on_hand then v_short := v_short || jsonb_build_object('itemId', i.id, 'onHand', i.on_hand); end if;
  end loop;
  if jsonb_array_length(v_short) > 0 then
    perform partners.fail('409', 'below_zero', case when v_n = 1
      then format('Only %s in stock. Record the delivery first, or correct the count.', v_short -> 0 ->> 'onHand')
      else 'Some parts are short. Nothing was sold.' end, jsonb_build_object('lines', v_short));
  end if;
  insert into partners.sale (business_id, location_id, note, created_by)
    values (p_business, p_location, nullif(btrim(p_note), ''), p_actor) returning id into v_sale;
  -- Moves follow the order on screen; every item is already locked.
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty, (x ->> 'price')::numeric as price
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

-- Move stock to another shop -------------------------------------------------------------------
create function partners.transfer(p_actor uuid, p_business uuid, p_item uuid, p_to_location uuid, p_qty integer, p_key text)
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
      price_jmd, cost_jmd, sku, barcode, low_stock_at, created_by)
    values (p_business, p_to_location, f.part_master_id, f.name, f.brand, f.part_number, f.condition, f.part_type,
      f.price_jmd, f.cost_jmd,
      case when exists (select 1 from partners.stock_item x where x.location_id = p_to_location and upper(x.sku) = upper(f.sku))
        then partners.new_sku(p_to_location) else f.sku end,
      case when exists (select 1 from partners.stock_item x where x.location_id = p_to_location and x.barcode = f.barcode)
        then null else f.barcode end,
      f.low_stock_at, p_actor)
    returning id into v_target;
  end if;
  for v_id in select x from unnest(array[f.id, v_target]) x order by x loop
    perform 1 from partners.stock_item where id = v_id for update;
  end loop;
  f := partners.lock_item(p_business, f.id);
  update partners.stock_item set archived_at = null where id = v_target and archived_at is not null;
  m.stock_item_id := f.id; m.kind := 'transfer_out'; m.bucket := 'for_sale'; m.qty_change := -p_qty; m.pair_id := v_pair;
  m.unit_cost_jmd := f.cost_jmd; m.created_by := p_actor;
  perform partners.post_move(m);
  m.stock_item_id := v_target; m.kind := 'transfer_in'; m.qty_change := p_qty;
  perform partners.post_move(m);
  return partners.finish_request(p_actor, p_key,
    jsonb_build_object('from', partners.counts_json(f.id), 'to', partners.counts_json(v_target), 'pairId', v_pair));
end $$;

-- Sort out faulty parts ------------------------------------------------------------------------
create function partners.sort_faulty(p_actor uuid, p_business uuid, p_item uuid, p_qty integer, p_outcome text, p_note text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item; m partners.stock_move;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'sort_faulty');
  if v is not null then return v; end if;
  perform partners.need_qty(p_qty);
  if p_outcome is null or p_outcome not in ('sent_back', 'thrown_away', 'fixed') then perform partners.fail('422', 'outcome', 'Pick what happened.'); end if;
  perform partners.need_open_location(p_business, x.location_id) from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  i := partners.lock_item(p_business, p_item);
  m.stock_item_id := i.id; m.bucket := 'faulty'; m.qty_change := -p_qty; m.unit_cost_jmd := i.cost_jmd; m.note := p_note; m.created_by := p_actor;
  m.kind := case when p_outcome = 'fixed' then 'faulty_fixed' else 'faulty_out' end;
  m.reason := case p_outcome when 'sent_back' then 'Sent back to supplier' when 'thrown_away' then 'Thrown away' else 'Fixed, sell it again' end;
  if p_outcome = 'fixed' then m.pair_id := gen_random_uuid(); end if;
  perform partners.post_move(m);
  if p_outcome = 'fixed' then
    m.bucket := 'for_sale'; m.qty_change := p_qty;
    perform partners.post_move(m);
  end if;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id));
end $$;

-- Undo -----------------------------------------------------------------------------------------
-- Reverses the given moves. The caller has checked who may do it.
create function partners.reverse_moves(p_actor uuid, p_business uuid, p_moves uuid[], p_reason text)
returns jsonb language plpgsql set search_path = '' as $$
declare v_item uuid; o partners.stock_move; m partners.stock_move; v_items jsonb := '[]'; v_pair uuid; v_l uuid;
begin
  for v_l in select distinct x.location_id from partners.stock_move x where x.id = any (p_moves) order by 1 loop
    perform partners.need_open_location(p_business, v_l);
  end loop;
  for v_item in select distinct x.stock_item_id from partners.stock_move x where x.id = any (p_moves) order by 1 loop
    perform partners.lock_item(p_business, v_item);
  end loop;
  -- Checked after the locks, so two undos at once can't both pass.
  if exists (select 1 from partners.stock_move u where u.undoes_move_id = any (p_moves)) then
    perform partners.fail('409', 'already_undone', 'This was already undone.');
  end if;
  if exists (select 1 from partners.stock_move b where b.returns_move_id = any (p_moves)
             and not exists (select 1 from partners.stock_move u where u.undoes_move_id = b.id)) then
    perform partners.fail('409', 'has_return', 'Undo the return first.');
  end if;
  if (select count(distinct x.pair_id) from partners.stock_move x where x.id = any (p_moves)) > 0 then v_pair := gen_random_uuid(); end if;
  -- Take stock out before putting it back, so a pair never passes through a wrong count.
  for o in select * from partners.stock_move x where x.id = any (p_moves) order by x.qty_change desc, x.seq loop
    m := null;
    m.stock_item_id := o.stock_item_id; m.kind := 'undo'; m.bucket := o.bucket; m.qty_change := -o.qty_change;
    m.unit_price_jmd := o.unit_price_jmd; m.unit_cost_jmd := o.unit_cost_jmd; m.reason := p_reason;
    m.pair_id := v_pair; m.undoes_move_id := o.id; m.created_by := p_actor;
    perform partners.post_move(m);
  end loop;
  select jsonb_agg(partners.counts_json(q.stock_item_id)) into v_items
    from (select distinct x.stock_item_id from partners.stock_move x where x.id = any (p_moves)) q;
  return jsonb_build_object('items', v_items);
end $$;

create function partners.undo_move(p_actor uuid, p_business uuid, p_move uuid, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.stock_move; v_ids uuid[];
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'undo_move');
  if v is not null then return v; end if;
  if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  select * into o from partners.stock_move where id = p_move and business_id = p_business;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if o.kind = 'undo' then perform partners.fail('409', 'is_an_undo', 'An undo can''t be undone. Record the right move instead.'); end if;
  if o.pair_id is null then v_ids := array[o.id];
  else select array_agg(x.id) into v_ids from partners.stock_move x where x.pair_id = o.pair_id; end if;
  return partners.finish_request(p_actor, p_key, partners.reverse_moves(p_actor, p_business, v_ids, p_reason));
end $$;

create function partners.undo_sale(p_actor uuid, p_business uuid, p_sale uuid, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_ids uuid[];
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'undo_sale');
  if v is not null then return v; end if;
  if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  if not exists (select 1 from partners.sale s where s.id = p_sale and s.business_id = p_business) then
    perform partners.fail('404', 'not_found', 'We couldn''t find that sale.');
  end if;
  -- Lock the parts first, then see which lines are still standing.
  perform 1 from partners.stock_item i where i.id in (select x.stock_item_id from partners.stock_move x where x.sale_id = p_sale) order by i.id for update;
  select array_agg(x.id) into v_ids from partners.stock_move x where x.sale_id = p_sale
    and not exists (select 1 from partners.stock_move u where u.undoes_move_id = x.id);
  if v_ids is null then perform partners.fail('409', 'already_undone', 'This was already undone.'); end if;
  return partners.finish_request(p_actor, p_key, partners.reverse_moves(p_actor, p_business, v_ids, p_reason));
end $$;

-- The same SKU or barcode twice in one file, or (with neither) the same part: the first row wins.
-- "Same part" is what match_upload_row uses: part number (or, with none, the name), brand and condition.
create function partners.skip_repeated_rows(p_batch uuid) returns void language sql set search_path = '' as $$
  update partners.upload_row u set result = 'skipped', problem = q.problem
  from (
    select row_no, case when sku is not null and row_number() over (partition by sku order by row_no) > 1 then 'This SKU is in the file twice'
                        when barcode is not null and row_number() over (partition by barcode order by row_no) > 1 then 'This barcode is in the file twice'
                        when sku is null and barcode is null and row_number() over (partition by sku, barcode, part order by row_no) > 1 then 'This part is in the file twice' end as problem
    from (select row_no, upper(nullif(btrim(data ->> 'sku'), '')) sku, nullif(btrim(data ->> 'barcode'), '') barcode,
            jsonb_build_array(nullif(upper(regexp_replace(coalesce(data ->> 'partNumber', ''), '[^A-Za-z0-9]', '', 'g')), ''),
              case when nullif(regexp_replace(coalesce(data ->> 'partNumber', ''), '[^A-Za-z0-9]', '', 'g'), '') is null then lower(btrim(data ->> 'name')) end,
              lower(coalesce(btrim(data ->> 'brand'), '')), coalesce(nullif(data ->> 'condition', ''), 'new')) part
          from partners.upload_row where batch_id = p_batch and result <> 'skipped') k
  ) q
  where u.batch_id = p_batch and u.row_no = q.row_no and q.problem is not null;
$$;

-- The items at this shop that an uploaded row means: by SKU or barcode; with neither, by part number (or, with
-- none, the name), brand and condition. Items this very file just added don't count.
-- enable_seqscan off: a shared connection may hold a plan made while the store was nearly empty; reading the
-- whole table once per row would make a 5,000-row file too slow. Two plain lookups (not one OR), so each uses its index.
create function partners.match_upload_row(p_location uuid, p_batch uuid, d jsonb)
returns uuid[] language plpgsql stable set search_path = '' set enable_seqscan = off as $$
declare v_ids uuid[]; v_pn text := nullif(upper(regexp_replace(coalesce(d ->> 'partNumber', ''), '[^A-Za-z0-9]', '', 'g')), '');
begin
  if nullif(btrim(d ->> 'sku'), '') is not null or nullif(btrim(d ->> 'barcode'), '') is not null then
    select array_agg(x.id) into v_ids from partners.stock_item x where x.location_id = p_location
      and (upper(x.sku) = upper(btrim(d ->> 'sku')) or x.barcode = btrim(d ->> 'barcode'));
  else
    select array_agg(x.id) into v_ids from (
      select y.* from partners.stock_item y where v_pn is not null and y.location_id = p_location and y.part_number_norm = v_pn
      union all
      select y.* from partners.stock_item y where v_pn is null and y.location_id = p_location
        and lower(y.name) = lower(btrim(d ->> 'name')) and y.part_number_norm is null
    ) x where x.condition = coalesce(nullif(d ->> 'condition', ''), 'new')
      and lower(coalesce(x.brand, '')) = lower(coalesce(btrim(d ->> 'brand'), ''))
      and not exists (select 1 from partners.upload_row o where o.batch_id = p_batch and o.stock_item_id = x.id);
  end if;
  return v_ids;
end $$;

-- Load a checked stock list: all good rows, or nothing -----------------------------------------
-- upload_row.data (cleaned by the server): name, count, and any of brand, partNumber, condition, partType, price, cost,
-- shelfSpot, sku, barcode, lowStockAt. A missing value never wipes what the item has.
-- p_no_links: row numbers whose suggested catalogue part the person unticked.
create function partners.load_upload(p_actor uuid, p_business uuid, p_batch uuid, p_key text, p_no_links integer[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' set enable_seqscan = off as $$
declare v jsonb; b partners.upload_batch; r partners.upload_row; d jsonb; i partners.stock_item; m partners.stock_move;
  v_ids uuid[]; v_loaded int := 0; v_skipped int := 0; v_count int; v_cost numeric;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'load_upload');
  if v is not null then return v; end if;
  select * into b from partners.upload_batch where id = p_batch and business_id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that file.'); end if;
  perform partners.need_open_location(p_business, b.location_id);
  perform partners.lock_new_items(b.location_id);
  if b.status = 'loaded' or exists (select 1 from partners.upload_batch x
      where x.location_id = b.location_id and x.file_fingerprint = b.file_fingerprint and x.status = 'loaded') then
    perform partners.fail('409', 'already_loaded', 'You already loaded this file here.');
  end if;
  if b.status <> 'checked' then perform partners.fail('409', 'not_checked', 'This file isn''t checked yet.'); end if;

  update partners.upload_row set part_master_id = null where batch_id = b.id and row_no = any (coalesce(p_no_links, '{}'));
  perform partners.skip_repeated_rows(b.id);

  perform 1 from partners.stock_item x where x.location_id = b.location_id order by x.id for update;

  for r in select * from partners.upload_row where batch_id = b.id and result <> 'skipped' order by row_no loop
    d := r.data;
    v_count := (d ->> 'count')::integer;
    v_cost := round((d ->> 'cost')::numeric, 2);
    v_ids := partners.match_upload_row(b.location_id, b.id, d);
    if cardinality(v_ids) > 1 then
      update partners.upload_row set result = 'skipped', problem = 'This matches more than one of your parts' where batch_id = b.id and row_no = r.row_no;
      continue;
    end if;
    if v_ids is null then
      insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, condition, part_type,
        price_jmd, cost_jmd, shelf_spot, sku, barcode, low_stock_at, created_by)
      values (p_business, b.location_id, (select p.id from public.part_master p where p.id = r.part_master_id and p.catalog_decision = 'confirmed'),
        btrim(d ->> 'name'), nullif(btrim(d ->> 'brand'), ''), nullif(btrim(d ->> 'partNumber'), ''),
        coalesce(nullif(d ->> 'condition', ''), 'new'), nullif(d ->> 'partType', ''), round((d ->> 'price')::numeric, 2), v_cost,
        nullif(btrim(d ->> 'shelfSpot'), ''), coalesce(nullif(btrim(d ->> 'sku'), ''), partners.new_sku(b.location_id)),
        nullif(btrim(d ->> 'barcode'), ''), (d ->> 'lowStockAt')::integer, p_actor)
      returning * into i;
    else
      update partners.stock_item x set
        part_master_id = coalesce(x.part_master_id, (select p.id from public.part_master p where p.id = r.part_master_id and p.catalog_decision = 'confirmed')),
        name = coalesce(nullif(btrim(d ->> 'name'), ''), x.name), brand = coalesce(nullif(btrim(d ->> 'brand'), ''), x.brand),
        part_number = coalesce(nullif(btrim(d ->> 'partNumber'), ''), x.part_number), condition = coalesce(nullif(d ->> 'condition', ''), x.condition),
        part_type = coalesce(nullif(d ->> 'partType', ''), x.part_type), price_jmd = coalesce(round((d ->> 'price')::numeric, 2), x.price_jmd),
        cost_jmd = coalesce(v_cost, x.cost_jmd), shelf_spot = coalesce(nullif(btrim(d ->> 'shelfSpot'), ''), x.shelf_spot),
        barcode = coalesce(nullif(btrim(d ->> 'barcode'), ''), x.barcode),
        low_stock_at = coalesce((d ->> 'lowStockAt')::integer, x.low_stock_at), archived_at = null
      where x.id = v_ids[1] returning * into i;
    end if;
    if v_count <> i.on_hand then
      m := null;
      m.stock_item_id := i.id; m.bucket := 'for_sale'; m.qty_change := v_count - i.on_hand; m.unit_cost_jmd := i.cost_jmd;
      m.kind := case when v_ids is null then 'received' else 'correction' end;
      m.reason := 'Spreadsheet upload'; m.upload_batch_id := b.id; m.created_by := p_actor;
      perform partners.post_move(m);
    end if;
    update partners.upload_row set stock_item_id = i.id, result = case when v_ids is null then 'new' else 'updated' end
      where batch_id = b.id and row_no = r.row_no;
    v_loaded := v_loaded + 1;
  end loop;
  select count(*) into v_skipped from partners.upload_row where batch_id = b.id and result = 'skipped';
  update partners.upload_batch set status = 'loaded', loaded_at = now(), rows_total = v_loaded + v_skipped,
    rows_loaded = v_loaded, rows_skipped = v_skipped where id = b.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('batchId', b.id, 'loaded', v_loaded, 'skipped', v_skipped));
end $$;

-- Reads ----------------------------------------------------------------------------------------
create function partners.stock_summary(p_business uuid, p_location uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'items', count(*),
    'low', count(*) filter (where i.on_hand > 0 and i.on_hand <= i.low_stock_at),
    'out', count(*) filter (where i.on_hand = 0),
    'notLinked', count(*) filter (where i.part_master_id is null),
    'faulty', count(*) filter (where i.faulty_on_hand > 0))
  from partners.stock_item i
  where i.business_id = p_business and (p_location is null or i.location_id = p_location) and i.archived_at is null;
$$;

-- Roam Plug Admin "Find stock", across stores. No cost, no shelf spot, no people.
create function partners.find_stock(p_query text default null, p_catalog uuid default null, p_component uuid default null,
  p_year integer default null, p_parish text default null, p_condition text default null, p_part_type text default null,
  p_in_stock boolean default false, p_business uuid default null, p_after_name text default null, p_after_id uuid default null,
  p_limit integer default 50)
returns table (item_id uuid, business_id uuid, business_name text, location_name text, parish text, name text, brand text,
  part_number text, condition text, part_type text, price_jmd numeric, on_hand integer, part_master_id uuid, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with q as (
    select '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' as words,
           nullif(upper(regexp_replace(p_query, '[^A-Za-z0-9]', '', 'g')), '') as norm
  ), fits as (
    select distinct f.part_id from public.parts_for_vehicle(p_catalog, p_component, p_year) f
      where p_catalog is not null and f.match_status = 'live'
  )
  select i.id, b.id, b.name, l.name, l.parish, i.name, i.brand, i.part_number, i.condition, i.part_type, i.price_jmd, i.on_hand,
         i.part_master_id, i.updated_at
  from partners.stock_item i
  join partners.business b on b.id = i.business_id and b.status <> 'closed'
  join partners.location l on l.id = i.location_id and l.status = 'open'
  cross join q
  where i.archived_at is null
    and (nullif(btrim(p_query), '') is null or i.name ilike q.words or i.part_number_norm like q.norm || '%')
    and (p_catalog is null or i.part_master_id in (select part_id from fits))
    and (p_parish is null or l.parish = p_parish)
    and (p_condition is null or i.condition = p_condition)
    and (p_part_type is null or i.part_type = p_part_type)
    and (p_business is null or i.business_id = p_business)
    and (not coalesce(p_in_stock, false) or i.on_hand > 0)
    and (p_after_id is null or (lower(i.name), i.id) > (lower(p_after_name), p_after_id))
  order by lower(i.name), i.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- Items whose counts don't equal their moves. Always empty.
create function partners.check_on_hand(p_business uuid default null)
returns table (item_id uuid, on_hand integer, moves_say bigint, faulty integer, faulty_moves_say bigint)
language sql stable security definer set search_path = '' as $$
  select * from (
    select i.id, i.on_hand, coalesce(sum(m.qty_change) filter (where m.bucket = 'for_sale'), 0) a,
           i.faulty_on_hand, coalesce(sum(m.qty_change) filter (where m.bucket = 'faulty'), 0) c
    from partners.stock_item i left join partners.stock_move m on m.stock_item_id = i.id
    where p_business is null or i.business_id = p_business
    group by i.id) x
  where x.on_hand <> x.a or x.faulty_on_hand <> x.c;
$$;

-- Shared limiter: null when allowed, else seconds to wait.
create function partners.take_token(p_key text, p_max integer, p_window_seconds integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds); v_count integer;
begin
  insert into partners.rate_count as c (key, window_start, count) values (p_key || ':' || p_window_seconds, v_start, 1)
    on conflict (key, window_start) do update set count = c.count + 1 returning count into v_count;
  if v_count <= p_max then return null; end if;
  return greatest(1, ceil(extract(epoch from v_start + make_interval(secs => p_window_seconds) - now()))::integer);
end $$;

create function partners.clean_up() returns void language sql security definer set search_path = '' as $$
  delete from partners.request_log where created_at < now() - interval '7 days';
  delete from partners.rate_count where window_start < now() - interval '2 days';
  -- Files that were checked but never loaded.
  delete from partners.upload_row r using partners.upload_batch b
    where b.id = r.batch_id and b.status in ('receiving', 'checked') and b.updated_at < now() - interval '7 days';
  update partners.upload_batch set status = 'failed' where status in ('receiving', 'checked') and updated_at < now() - interval '7 days';
$$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('partners-clean-up', '23 8 * * *', 'select partners.clean_up()');
  end if;
end $$;

-- Only the entry points are callable, and only by the server.
revoke all on all functions in schema partners from public, anon, authenticated, service_role;
grant execute on function
  partners.create_item(uuid, uuid, uuid, jsonb, integer, text),
  partners.record_move(uuid, uuid, uuid, text, integer, text, numeric, numeric, text, text, boolean, uuid, integer),
  partners.record_sale(uuid, uuid, uuid, jsonb, text, text),
  partners.transfer(uuid, uuid, uuid, uuid, integer, text),
  partners.sort_faulty(uuid, uuid, uuid, integer, text, text, text),
  partners.undo_move(uuid, uuid, uuid, text, text),
  partners.undo_sale(uuid, uuid, uuid, text, text),
  partners.load_upload(uuid, uuid, uuid, text, integer[]),
  partners.stock_summary(uuid, uuid),
  partners.find_stock(text, uuid, uuid, integer, text, text, text, boolean, uuid, text, uuid, integer),
  partners.check_on_hand(uuid),
  partners.take_token(text, integer, integer)
to service_role;
